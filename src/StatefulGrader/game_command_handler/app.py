"""Async durable command handler orchestrating 2-turn AWS stateful grading."""
from decimal import Decimal
import json
import logging
import os
from typing import Any, Callable, Dict, Optional

import boto3
from jinja2 import Environment

try:
    from aws_durable_execution_sdk_python import DurableContext, durable_execution, durable_step
except ImportError:  # Offline test fallback when SDK is not installed locally
    DurableContext = Any  # type: ignore[misc,assignment]

    def durable_step(fn):
        def wrapper(*args, **kwargs):
            return lambda _ctx=None: fn(None, *args, **kwargs)
        return wrapper

    def durable_execution(fn):
        class _LocalContext:
            def step(self, callable_or_val):
                return callable_or_val(self) if callable(callable_or_val) else callable_or_val

        def wrapper(event, context=None):
            return fn(event, context or _LocalContext())
        return wrapper

from common.aws_credentials import (
    ExpiredAwsSessionError,
    MissingAwsAccountError,
    StudentAwsCredentials,
    verify_student_aws_credentials,
)
from common.database.repositories import AwsAccountRepository, ExecutionGuardRepository
from common.models.task_manifest import TaskManifest
from common.models.task_state import PhaseStatus, TaskState, TaskStatus
from common.services.task_service import TaskService, stateful_test_key
from common.state_machine.task_state_machine import TaskStateMachine

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)


class DecimalEncoder(json.JSONEncoder):
    def default(self, obj: Any) -> Any:
        if isinstance(obj, Decimal):
            return int(obj) if obj % 1 == 0 else float(obj)
        return super().default(obj)


def _default_send_ws(endpoint: str, connection_id: str, payload: Dict[str, Any]) -> None:
    client = boto3.client("apigatewaymanagementapi", endpoint_url=endpoint)
    data = json.dumps(payload, cls=DecimalEncoder).encode("utf-8")
    try:
        client.post_to_connection(ConnectionId=connection_id, Data=data)
    except Exception as exc:
        logger.info("WebSocket push skipped/gone for %s: %s", connection_id, exc)


def _render_text(template_str: Optional[str], session_data: Dict[str, Any]) -> str:
    if not template_str:
        return ""
    try:
        return Environment().from_string(template_str).render(**session_data)
    except Exception:
        return template_str


def _phase_hint(phase_id: Optional[str]) -> str:
    return phase_id.upper() if phase_id else ""


def _base_payload(
    state: TaskState,
    manifest: TaskManifest,
    *,
    status: str,
    message: str,
    report_url: str = "",
) -> Dict[str, Any]:
    phase = manifest.get_phase(state.current_phase_id) if state.current_phase_id else None
    desc = manifest.description or message
    payload: Dict[str, Any] = {
        "status": status,
        "game": state.game,
        "task_id": state.task_id,
        "filter": stateful_test_key(state.game, state.task_id),
        "current_phase": state.current_phase_id,
        "phase_name": phase.name if phase else "",
        "message": _render_text(message, state.session_data),
        "task_description": _render_text(desc, state.session_data),
        "progress": state.calculate_progress(manifest),
        "total_points": state.total_points,
        "next_game_phrase": _phase_hint(state.current_phase_id),
    }
    if report_url:
        payload["report_url"] = report_url
    return payload


def _advance_answer_phase(task_service: TaskService, state: TaskState, manifest: TaskManifest) -> bool:
    """Skip test_03_answer.py (CI/reference solution only) and advance to challenge or check."""
    if state.current_phase_id != "answer":
        return False
    ans_state = state.get_or_create_phase_state("answer")
    if ans_state.status != PhaseStatus.PASSED:
        ans_state.mark_passed("", 0)
    challenge = manifest.get_phase("challenge")
    challenge_state = state.get_phase_state("challenge") if challenge else None
    if challenge and (not challenge_state or challenge_state.status != PhaseStatus.PASSED):
        state.current_phase_id = challenge.id
    else:
        nxt = manifest.get_next_phase("answer")
        state.current_phase_id = nxt.id if nxt else None
    task_service.task_repo.save(state)
    return True


def _load_verified_creds(
    email: str,
    account_repo: AwsAccountRepository,
    verify_fn: Callable[[StudentAwsCredentials], StudentAwsCredentials],
) -> StudentAwsCredentials:
    creds = account_repo.get_credentials(email)
    return verify_fn(creds)


def _attach_progress_summary(
    payload: Dict[str, Any],
    task_service: TaskService,
    email: str,
    game: str,
) -> Dict[str, Any]:
    progress = task_service.get_game_progress(email, game)
    payload["total_score"] = progress.total_score
    payload["completed_tasks"] = progress.completed_tasks
    payload["skipped_tasks"] = progress.skipped_tasks
    return payload


def execute_game_command(
    *,
    action: str,
    email: str,
    game: str,
    npc: str,
    endpoint: str,
    connection_id: str,
    task_id: str = "",
    request_id: str = "",
    task_service: Optional[TaskService] = None,
    account_repo: Optional[AwsAccountRepository] = None,
    verify_creds_fn: Optional[Callable[[StudentAwsCredentials], StudentAwsCredentials]] = None,
    send_ws: Optional[Callable[[str, str, Dict[str, Any]], None]] = None,
) -> Dict[str, Any]:
    svc = task_service or TaskService()
    accts = account_repo or AwsAccountRepository()
    verifier = verify_creds_fn or verify_student_aws_credentials
    ws_push = send_ws or _default_send_ws

    def push(data: Dict[str, Any]) -> None:
        ws_push(
            endpoint,
            connection_id,
            {
                "type": "game_status",
                "source_action": action,
                "request_id": request_id,
                "data": data,
            },
        )

    if action == "status":
        progress = svc.get_game_progress(email, game)
        current_id = progress.current_task
        if not current_id:
            return {
                "status": "COMPLETED",
                "message": "You have completed all tasks!",
                "total_score": progress.total_score,
                "completed_tasks": progress.completed_tasks,
                "skipped_tasks": progress.skipped_tasks,
            }
        manifest = svc.load_manifest(game, current_id)
        state = progress.states_by_task.get(current_id)
        if not state:
            return {
                "status": "NOT_STARTED",
                "game": game,
                "task_id": current_id,
                "message": "Talk to your guide to start the next AWS task.",
                "total_score": progress.total_score,
                "completed_tasks": progress.completed_tasks,
                "skipped_tasks": progress.skipped_tasks,
            }
        payload = _base_payload(
            state,
            manifest,
            status="IN_PROGRESS" if state.status == TaskStatus.IN_PROGRESS else state.status.value.upper(),
            message=manifest.description,
        )
        return _attach_progress_summary(payload, svc, email, game)

    if action == "accessible-list":
        progress = svc.get_game_progress(email, game)
        items = []
        completed_set = set(progress.completed_tasks)
        for tid in progress.task_ids:
            if tid in completed_set:
                continue
            manifest = svc.load_manifest(game, tid)
            st = progress.states_by_task.get(tid)
            session_vars = st.session_data if st else {}
            items.append(
                {
                    "task_id": tid,
                    "name": tid,
                    "title": manifest.title,
                    "filter": stateful_test_key(game, tid),
                    "instruction": _render_text(manifest.description, session_vars),
                    "status": st.status.value if st else TaskStatus.NOT_STARTED.value,
                    "current_phase": st.current_phase_id if st else None,
                    "reward": manifest.total_possible_points,
                }
            )
        return {
            "status": "TASK_LIST",
            "game": game,
            "tasks": items,
            "total_score": progress.total_score,
            "completed_tasks": progress.completed_tasks,
            "skipped_tasks": progress.skipped_tasks,
        }

    # Actions below require verified Account B credentials (or best-effort cleanup during reset).
    try:
        creds = _load_verified_creds(email, accts, verifier)
    except (MissingAwsAccountError, ExpiredAwsSessionError) as exc:
        if action not in {"reset", "reset-all", "skip"}:
            return {"status": "ERROR", "message": str(exc)}
        creds = None  # allow resetting DynamoDB state even after session expiry

    if action == "reset":
        progress = svc.get_game_progress(email, game)
        target_task = task_id or progress.current_task
        if target_task:
            svc.reset_task(email=email, game=game, task_id=target_task, creds=creds)
        return {
            "status": "RESET",
            "task_id": target_task,
            "message": f"Task '{target_task}' reset.",
        }

    if action == "reset-all":
        count = svc.reset_game_progress(email=email, game=game, creds=creds)
        return {
            "status": "RESET_ALL",
            "message": f"Reset {count} stateful task(s) for {game}.",
        }

    if action == "skip":
        progress = svc.get_game_progress(email, game)
        target_task = task_id or progress.current_task
        if not target_task:
            return {"status": "COMPLETED", "message": "All tasks are already completed."}
        svc.skip_task(email=email, game=game, task_id=target_task, creds=creds)
        return _attach_progress_summary(
            {
                "status": "OK",
                "task_id": target_task,
                "message": f"Skipped task '{target_task}'. Talk to a guide for the next task.",
            },
            svc,
            email,
            game,
        )

    assert creds is not None

    if action == "accessible-start":
        state, manifest = svc.start_task(email=email, game=game, task_id=task_id, npc="accessible-exercise", creds=creds)
        payload = _base_payload(state, manifest, status="STARTED", message=manifest.description)
        return _attach_progress_summary(payload, svc, email, game)

    if action == "accessible-run":
        state = svc.task_repo.get(email, game, task_id)
        if not state or state.status == TaskStatus.NOT_STARTED:
            state, manifest = svc.start_task(email=email, game=game, task_id=task_id, npc="accessible-exercise", creds=creds)
        else:
            manifest = svc.load_manifest(game, task_id)
        _advance_answer_phase(svc, state, manifest)
        if not state.current_phase_id:
            completion = svc.complete_task(
                email=email, game=game, task_id=task_id, state=state, manifest=manifest, creds=creds
            )
            payload = _base_payload(state, manifest, status="COMPLETED", message="Task completed and cleaned up!")
            payload["points_earned"] = completion["points_earned"]
            return _attach_progress_summary(payload, svc, email, game)

        push(_base_payload(state, manifest, status="RUNNING", message=f"Running phase '{state.current_phase_id}'..."))
        res = svc.execute_phase(email=email, game=game, task_id=task_id, creds=creds)
        state = res["state"]
        manifest = res["manifest"]
        _advance_answer_phase(svc, state, manifest)
        if not res["success"]:
            payload = _base_payload(
                state, manifest, status="FAILED", message=f"Phase '{res['phase_id']}' failed: {res['test_result']}",
                report_url=res["report_url"],
            )
            payload["test_result"] = res["test_result"]
            return _attach_progress_summary(payload, svc, email, game)

        can_complete, _ = TaskStateMachine(manifest, state).can_complete_task()
        if can_complete:
            completion = svc.complete_task(
                email=email, game=game, task_id=task_id, state=state, manifest=manifest, creds=creds,
                report_url=res["report_url"],
            )
            payload = _base_payload(state, manifest, status="COMPLETED", message="Validation passed and stacks cleaned up!")
            payload["points_earned"] = completion["points_earned"]
            return _attach_progress_summary(payload, svc, email, game)

        payload = _base_payload(state, manifest, status="OK", message=manifest.description, report_url=res["report_url"])
        return _attach_progress_summary(payload, svc, email, game)

    if action == "talk":
        progress = svc.get_game_progress(email, game)
        current_task = progress.current_task
        if not current_task:
            return _attach_progress_summary(
                {"status": "COMPLETED", "task_id": None, "message": "You have completed all tasks!"},
                svc,
                email,
                game,
            )

        state = progress.states_by_task.get(current_task)
        if state and state.status == TaskStatus.ABANDONED:
            svc.task_repo.delete(email, game, current_task)
            state = None

        if not state or state.status == TaskStatus.NOT_STARTED:
            push({"status": "RUNNING", "task_id": current_task, "message": f"Starting {current_task}..."})
            state, manifest = svc.start_task(email=email, game=game, task_id=current_task, npc=npc or "warrior", creds=creds)
        else:
            manifest = svc.load_manifest(game, current_task)

        _advance_answer_phase(svc, state, manifest)

        # Turn 1: Execute setup & ready, then pause and hand instructions to student.
        if state.current_phase_id in {"setup", "ready"}:
            last_report = ""
            while state.current_phase_id in {"setup", "ready"}:
                push(
                    _base_payload(
                        state,
                        manifest,
                        status="RUNNING",
                        message=f"Preparing task environment ({state.current_phase_id})...",
                    )
                )
                res = svc.execute_phase(email=email, game=game, task_id=current_task, creds=creds)
                state = res["state"]
                manifest = res["manifest"]
                if not res["success"]:
                    payload = _base_payload(
                        state,
                        manifest,
                        status="FAILED",
                        message=f"Setup phase '{res['phase_id']}' failed ({res['test_result']}).",
                        report_url=res["report_url"],
                    )
                    payload["test_result"] = res["test_result"]
                    return _attach_progress_summary(payload, svc, email, game)
                last_report = res["report_url"]
                _advance_answer_phase(svc, state, manifest)

            if state.current_phase_id is None:
                completion = svc.complete_task(
                    email=email, game=game, task_id=current_task, state=state, manifest=manifest, creds=creds,
                    report_url=last_report,
                )
                payload = _base_payload(state, manifest, status="COMPLETED", message="Task completed!")
                payload["points_earned"] = completion["points_earned"]
                return _attach_progress_summary(payload, svc, email, game)

            return _attach_progress_summary(
                _base_payload(state, manifest, status="OK", message=manifest.description, report_url=last_report),
                svc,
                email,
                game,
            )

        # Turn 2: Student defeated a monster -> run challenge (if present) and check.
        last_report = ""
        while state.current_phase_id in {"challenge", "check"}:
            push(
                _base_payload(
                    state,
                    manifest,
                    status="RUNNING",
                    message=f"Validating your AWS resources ({state.current_phase_id})...",
                )
            )
            res = svc.execute_phase(email=email, game=game, task_id=current_task, creds=creds)
            state = res["state"]
            manifest = res["manifest"]
            last_report = res["report_url"]
            if not res["success"]:
                payload = _base_payload(
                    state,
                    manifest,
                    status="FAILED",
                    message=f"Validation failed in '{res['phase_id']}' ({res['test_result']}). Fix your AWS resources and defeat a monster to retry.",
                    report_url=last_report,
                )
                payload["test_result"] = res["test_result"]
                return _attach_progress_summary(payload, svc, email, game)
            _advance_answer_phase(svc, state, manifest)

        can_complete, _ = TaskStateMachine(manifest, state).can_complete_task()
        if can_complete:
            push(
                _base_payload(
                    state,
                    manifest,
                    status="RUNNING",
                    message="Validation passed! Cleaning up temporary CloudFormation stacks...",
                )
            )
            completion = svc.complete_task(
                email=email,
                game=game,
                task_id=current_task,
                state=state,
                manifest=manifest,
                creds=creds,
                report_url=last_report,
            )
            payload = _base_payload(
                state,
                manifest,
                status="COMPLETED",
                message="Validation passed and temporary stacks cleaned up! Talk to a guide for your next mission.",
            )
            payload["points_earned"] = completion["points_earned"]
            return _attach_progress_summary(payload, svc, email, game)

        return _attach_progress_summary(
            _base_payload(state, manifest, status="OK", message=manifest.description, report_url=last_report),
            svc,
            email,
            game,
        )

    return {"status": "ERROR", "message": f"Unsupported game action: {action}"}


@durable_step
def execute_game_command_step(
    _step_context: Any,
    event: Dict[str, Any],
) -> Dict[str, Any]:
    return execute_game_command(
        action=str(event.get("action", "")),
        email=str(event.get("email", "")),
        game=str(event.get("game", "game01")),
        npc=str(event.get("npc", "warrior")),
        endpoint=str(event.get("connection_endpoint", "")),
        connection_id=str(event.get("connection_id", "")),
        task_id=str(event.get("task_id", "")),
        request_id=str(event.get("request_id", "")),
    )


@durable_execution
def lambda_handler(event: Dict[str, Any], context: DurableContext) -> Dict[str, Any]:
    connection_id = event.get("connection_id", "")
    endpoint = event.get("connection_endpoint", "")
    action = str(event.get("action", "error"))
    request_id = str(event.get("request_id", ""))
    execution_guard_key = str(event.get("execution_guard_key", ""))

    if not connection_id or not endpoint:
        return {
            "statusCode": 400,
            "body": json.dumps({"status": "ERROR", "message": "Missing websocket connection details"}),
        }

    guard_repo = ExecutionGuardRepository()
    try:
        payload = context.step(execute_game_command_step(event))
    except Exception as exc:
        logger.exception("Stateful game command failed")
        payload = {"status": "ERROR", "message": str(exc)}
    finally:
        if execution_guard_key:
            guard_repo.release(execution_guard_key)

    _default_send_ws(
        endpoint,
        connection_id,
        {
            "type": "game_status",
            "source_action": action,
            "request_id": request_id,
            "data": payload,
        },
    )
    return {"statusCode": 200, "body": json.dumps({"status": "OK"}, cls=DecimalEncoder)}
