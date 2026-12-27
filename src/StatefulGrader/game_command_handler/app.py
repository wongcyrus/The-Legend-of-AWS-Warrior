"""Async durable command handler orchestrating 2-turn AWS stateful grading with $0-wait durable CFN polling."""
from decimal import Decimal
import json
import logging
import os
import time
from typing import Any, Callable, Dict, Optional

import boto3
from jinja2 import Undefined
from jinja2.sandbox import SandboxedEnvironment

try:
    from aws_durable_execution_sdk_python import DurableContext, durable_execution, durable_step
    from aws_durable_execution_sdk_python.config import Duration
    from aws_durable_execution_sdk_python.exceptions import SuspendExecution
except ImportError:  # Offline test fallback when SDK is not installed locally
    DurableContext = Any  # type: ignore[misc,assignment]

    class SuspendExecution(BaseException):
        pass

    class Duration:  # type: ignore[no-redef]
        def __init__(self, seconds: int) -> None:
            self.seconds = seconds

        @classmethod
        def from_seconds(cls, seconds: int) -> "Duration":
            return cls(seconds)

    def durable_step(fn):
        def wrapper(*args, **kwargs):
            return lambda _ctx=None: fn(None, *args, **kwargs)
        return wrapper

    def durable_execution(fn):
        class _LocalContext:
            def __init__(self) -> None:
                self.waits: list[tuple[int, Optional[str]]] = []

            def step(self, callable_or_val):
                return callable_or_val(self) if callable(callable_or_val) else callable_or_val

            def wait(self, duration: Duration, name: Optional[str] = None) -> None:
                self.waits.append((getattr(duration, "seconds", 0), name))

        def wrapper(event, context=None):
            return fn(event, context or _LocalContext())
        return wrapper

from common.aws_credentials import (
    ExpiredAwsSessionError,
    IncompatibleAwsEnvironmentError,
    MissingAwsAccountError,
    StudentAwsCredentials,
    check_pack_environment_compatibility,
    verify_student_aws_credentials,
)
from common.cfn_monitor import (
    FAILURE_STATUSES,
    adaptive_poll_interval_seconds,
    cfn_console_url,
    format_elapsed,
    poll_setup_stack_once,
    start_setup_stack_async,
)
from common.database.repositories import (
    AwsAccountRepository,
    DEFAULT_TARGET_ENVIRONMENT,
    ExecutionGuardRepository,
    GraderConfigRepository,
    normalize_target_environment,
)
from common.fault_injection import active_fault_context, maybe_inject_fault
from common.models.task_manifest import TaskManifest
from common.models.task_state import PhaseStatus, TaskState, TaskStatus
from common.pytest_runner import validate_identifier
from common.s3 import refresh_report_url
from common.services.task_service import KNOWN_GUIDE_NPC_SET, TaskService, stateful_test_key
from common.state_machine.task_state_machine import TaskStateMachine
from common.status import TestResult

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)

MAX_CFN_DURABLE_POLLS = int(os.getenv("MAX_CFN_DURABLE_POLLS", "120"))


class DecimalEncoder(json.JSONEncoder):
    def default(self, obj: Any) -> Any:
        if isinstance(obj, Decimal):
            return int(obj) if obj % 1 == 0 else float(obj)
        return super().default(obj)


def _default_send_ws(endpoint: str, connection_id: str, payload: Dict[str, Any]) -> None:
    client = boto3.client("apigatewaymanagementapi", endpoint_url=endpoint)
    data = json.dumps(payload, cls=DecimalEncoder).encode("utf-8")
    try:
        if maybe_inject_fault("ws_disconnect"):
            raise RuntimeError("GoneException (injected WebSocket disconnect fault)")
        client.post_to_connection(ConnectionId=connection_id, Data=data)
    except Exception as exc:
        logger.info("WebSocket push skipped/gone for %s: %s", connection_id, exc)


class _PreservePlaceholderUndefined(Undefined):
    """Keep {{var}} visible instead of collapsing to empty string before session variables exist."""

    def __str__(self) -> str:
        return f"{{{{{self._undefined_name}}}}}"


def _render_text(
    template_str: Optional[str],
    session_data: Dict[str, Any],
    *,
    preserve_missing: bool = False,
) -> str:
    if not template_str:
        return ""
    try:
        env = (
            SandboxedEnvironment(undefined=_PreservePlaceholderUndefined)
            if preserve_missing
            else SandboxedEnvironment()
        )
        return env.from_string(template_str).render(**session_data)
    except Exception:
        return template_str


def _phase_hint(phase_id: Optional[str]) -> str:
    return phase_id.upper() if phase_id else ""


def _phase_estimate_fields(
    manifest: Optional[TaskManifest],
    *,
    phase_id: Optional[str] = None,
    expected_seconds: Optional[int] = None,
    include_expected: bool = False,
) -> Dict[str, Any]:
    setup_est = manifest.setup_seconds_estimate if manifest else 0
    check_est = manifest.check_seconds_estimate if manifest else 0
    check_fail_est = manifest.check_fail_seconds_estimate if manifest else 0
    cleanup_est = manifest.cleanup_seconds_estimate if manifest else 0
    fields: Dict[str, Any] = {
        "setup_seconds_estimate": setup_est,
        "check_seconds_estimate": check_est,
        "check_fail_seconds_estimate": check_fail_est,
        "cleanup_seconds_estimate": cleanup_est,
    }
    if include_expected or expected_seconds is not None:
        resolved = (
            max(0, int(expected_seconds))
            if expected_seconds is not None
            else (manifest.expected_seconds_for_phase(phase_id) if manifest else 0)
        )
        if resolved > 0:
            fields["expected_seconds"] = resolved
    return fields


def _safe_load_manifest(svc: TaskService, game: str, task_id: Optional[str]) -> Optional[TaskManifest]:
    if not task_id:
        return None
    try:
        return svc.load_manifest(game, task_id)
    except Exception:
        return None


def _instruction_fields(
    manifest: TaskManifest,
    state: Optional[TaskState],
    session_data: Dict[str, Any],
    *,
    sticky_unlocked: bool = False,
) -> Dict[str, Any]:
    """Build zero-early-leakage Challenge vs Detailed Guide instruction & marks fields."""
    has_detailed = bool(manifest.has_detailed_instruction and manifest.challenge_template)
    unlocked = bool(
        has_detailed and (sticky_unlocked or (state is not None and state.detailed_instruction_unlocked))
    )
    full_marks = int(manifest.marks or manifest.total_possible_points or 20)
    current_max_marks = manifest.effective_marks(detailed_instruction_unlocked=unlocked)
    preserve_missing = not bool(session_data)
    rendered_prompt = _render_text(
        manifest.default_prompt_template,
        session_data,
        preserve_missing=preserve_missing,
    )
    if has_detailed:
        challenge_text = rendered_prompt
        detailed_text = (
            _render_text(manifest.description, session_data, preserve_missing=preserve_missing)
            if unlocked
            else ""
        )
    else:
        challenge_text = ""
        detailed_text = ""
    return {
        "instruction": rendered_prompt,
        "task_description": rendered_prompt,
        "challenge_text": challenge_text,
        "detailed_instruction_text": detailed_text,
        "has_detailed_instruction": has_detailed,
        "detailed_instruction_unlocked": unlocked,
        "full_marks": full_marks,
        "current_max_marks": current_max_marks,
    }


def _base_payload(
    state: TaskState,
    manifest: TaskManifest,
    *,
    status: str,
    message: str,
    report_url: str = "",
    expected_seconds: Optional[int] = None,
    phase_override: Optional[str] = None,
    sticky_unlocked: bool = False,
) -> Dict[str, Any]:
    effective_phase = phase_override if phase_override is not None else state.current_phase_id
    phase = manifest.get_phase(effective_phase) if effective_phase else None
    instr = _instruction_fields(
        manifest,
        state,
        state.session_data,
        sticky_unlocked=sticky_unlocked,
    )
    payload: Dict[str, Any] = {
        "status": status,
        "game": state.game,
        "task_id": state.task_id,
        "npc": state.npc,
        "title": manifest.title,
        "category": manifest.category,
        "task_type": manifest.task_type,
        "difficulty": manifest.difficulty,
        "estimated_minutes": manifest.estimated_minutes,
        **_phase_estimate_fields(
            manifest,
            phase_id=effective_phase,
            expected_seconds=expected_seconds,
            include_expected=(status == "RUNNING"),
        ),
        "services": list(manifest.services),
        "skills": list(manifest.skills),
        "tags": list(manifest.tags),
        "filter": stateful_test_key(state.game, state.task_id),
        "current_phase": effective_phase,
        "phase_name": phase.name if phase else (effective_phase.title() if effective_phase else ""),
        "message": _render_text(message, state.session_data),
        **instr,
        "progress": state.calculate_progress(manifest),
        "total_points": state.total_points,
        "next_game_phrase": _phase_hint(effective_phase),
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


def _rewind_challenge_on_check_failure(
    task_service: TaskService, state: TaskState, manifest: TaskManifest, failed_phase_id: str
) -> bool:
    """Rewind a passed 'challenge' phase to PENDING when 'check' fails so retries re-trigger challenge."""
    if failed_phase_id != "check" or not manifest.get_phase("challenge"):
        return False
    ch_state = state.get_phase_state("challenge")
    if ch_state and ch_state.status == PhaseStatus.PASSED:
        if ch_state.points_earned:
            state.total_points = max(0, state.total_points - ch_state.points_earned)
            ch_state.points_earned = 0
        ch_state.status = PhaseStatus.PENDING
    state.current_phase_id = "challenge"
    task_service.task_repo.save(state)
    return True


def _load_verified_creds(
    email: str,
    account_repo: AwsAccountRepository,
    verify_fn: Callable[[StudentAwsCredentials], StudentAwsCredentials],
) -> StudentAwsCredentials:
    if maybe_inject_fault("expired_token"):
        raise ExpiredAwsSessionError(
            "Your AWS Academy session credentials have expired (injected ExpiredTokenException). "
            "Refresh your 4-hour AWS Academy credentials in Account Settings and try again."
        )
    creds = account_repo.get_credentials(email)
    return verify_fn(creds)


def _attach_progress_summary(
    payload: Dict[str, Any],
    task_service: TaskService,
    email: str,
    game: str,
) -> Dict[str, Any]:
    progress = task_service.get_game_progress(email, game)
    cooldowns = progress.visited_npc_cooldowns()
    payload["total_score"] = progress.total_score
    payload["completed_tasks"] = progress.completed_tasks
    payload["skipped_tasks"] = progress.skipped_tasks
    payload["total_tasks"] = len(progress.task_ids)
    payload["all_completed"] = progress.current_task is None
    payload["visited_npcs"] = list(cooldowns.keys())
    payload["visited_npc_cooldowns"] = cooldowns
    return payload


def _finalize_setup_and_ready(
    *,
    svc: TaskService,
    email: str,
    game: str,
    task_id: str,
    creds: StudentAwsCredentials,
    push: Callable[[Dict[str, Any]], None],
    run_ready_if_present: bool = True,
) -> Dict[str, Any]:
    """Mark setup PASSED, run ready (if present), skip answer, and return Turn 1 terminal payload."""
    res = svc.record_phase_outcome(
        email=email,
        game=game,
        task_id=task_id,
        phase_id="setup",
        result_code=TestResult.OK,
    )
    state = res["state"]
    manifest = res["manifest"]
    _advance_answer_phase(svc, state, manifest)

    last_report = ""
    if run_ready_if_present and state.current_phase_id == "ready":
        push(
            _base_payload(
                state,
                manifest,
                status="RUNNING",
                message="CloudFormation stack is ready! Verifying task environment (ready)...",
            )
        )
        ready_res = svc.execute_phase(email=email, game=game, task_id=task_id, creds=creds)
        state = ready_res["state"]
        manifest = ready_res["manifest"]
        last_report = ready_res["report_url"]
        if not ready_res["success"]:
            payload = _base_payload(
                state,
                manifest,
                status="FAILED",
                message=f"Ready verification failed ({ready_res['test_result']}).",
                report_url=last_report,
            )
            payload["test_result"] = ready_res["test_result"]
            return _attach_progress_summary(payload, svc, email, game)
        _advance_answer_phase(svc, state, manifest)

    if state.current_phase_id is None:
        completion = svc.complete_task(
            email=email,
            game=game,
            task_id=task_id,
            state=state,
            manifest=manifest,
            creds=creds,
            report_url=last_report,
        )
        msg = "Task completed!"
        if completion.get("cleanup_note"):
            msg = f"{msg} {completion['cleanup_note']}"
        payload = _base_payload(state, manifest, status="COMPLETED", message=msg)
        payload["points_earned"] = completion["points_earned"]
        payload["full_marks"] = completion["full_marks"]
        payload["hint_used"] = completion["hint_used"]
        payload["mp_rewarded"] = int(completion.get("mp_rewarded") or 0)
        return _attach_progress_summary(payload, svc, email, game)

    return _attach_progress_summary(
        _base_payload(state, manifest, status="OK", message=manifest.default_prompt_template, report_url=last_report),
        svc,
        email,
        game,
    )


def _try_begin_async_cfn_setup(
    *,
    svc: TaskService,
    email: str,
    game: str,
    task_id: str,
    state: TaskState,
    manifest: TaskManifest,
    creds: StudentAwsCredentials,
    push: Callable[[Dict[str, Any]], None],
    run_ready_after: bool,
) -> Optional[Dict[str, Any]]:
    """If task has setup.cfn.yaml, start async CFN deployment and return a step control dict."""
    task_dir = svc.get_task_dir(game, task_id)
    if not (task_dir / "setup.cfn.yaml").exists():
        return None  # Fall back to legacy test_01_setup.py runner

    cfn_start = start_setup_stack_async(
        creds,
        task_dir=task_dir,
        session_data=state.session_data,
        cfn_client=svc.cfn_client,
    )
    cfn_state = cfn_start["state"]

    if cfn_state == "NO_TEMPLATE":
        return None

    if cfn_state in {"NO_RESOURCES", "CREATE_COMPLETE"}:
        payload = _finalize_setup_and_ready(
            svc=svc,
            email=email,
            game=game,
            task_id=task_id,
            creds=creds,
            push=push,
            run_ready_if_present=run_ready_after,
        )
        return {"done": True, "payload": payload}

    if cfn_state == "FAILED":
        svc.record_phase_outcome(
            email=email,
            game=game,
            task_id=task_id,
            phase_id="setup",
            result_code=TestResult.TESTS_FAILED,
        )
        payload = _base_payload(
            state,
            manifest,
            status="FAILED",
            message=cfn_start.get("message") or "CloudFormation setup failed.",
        )
        payload["test_result"] = TestResult.TESTS_FAILED.name
        return {"done": True, "payload": _attach_progress_summary(payload, svc, email, game)}

    # CREATE_IN_PROGRESS or DELETING_PREVIOUS -> hand back to durable context.wait() loop ($0 Lambda wait cost!)
    push(
        _base_payload(
            state,
            manifest,
            status="RUNNING",
            message=cfn_start.get("message") or f"Deploying stack '{cfn_start.get('stack_name')}'...",
        )
    )
    return {
        "done": False,
        "wait": {
            "task_id": task_id,
            "stack_name": cfn_start["stack_name"],
            "reset_count": int(state.reset_count or 0),
            "mode": cfn_state,
            "run_ready_after": run_ready_after,
            "started_epoch": int(time.time()),
        },
    }


def poll_async_cfn_setup(
    *,
    action: str,
    email: str,
    game: str,
    endpoint: str,
    connection_id: str,
    request_id: str,
    wait_info: Dict[str, Any],
    execution_guard_key: str = "",
    execution_lease_id: str = "",
    task_service: Optional[TaskService] = None,
    account_repo: Optional[AwsAccountRepository] = None,
    guard_repo: Optional[ExecutionGuardRepository] = None,
    verify_creds_fn: Optional[Callable[[StudentAwsCredentials], StudentAwsCredentials]] = None,
    send_ws: Optional[Callable[[str, str, Dict[str, Any]], None]] = None,
) -> Dict[str, Any]:
    """Single fast (~0.5s) durable poll step checking CloudFormation setup progress."""
    svc = task_service or TaskService()
    accts = account_repo or AwsAccountRepository()
    verifier = verify_creds_fn or verify_student_aws_credentials
    ws_push = send_ws or _default_send_ws

    def _renew_guard() -> None:
        if not execution_guard_key:
            return
        repo = guard_repo or ExecutionGuardRepository()
        if hasattr(repo, "renew"):
            repo.renew(execution_guard_key, ttl_seconds=600, lease_id=execution_lease_id)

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

    try:
        creds = _load_verified_creds(email, accts, verifier)
    except (MissingAwsAccountError, ExpiredAwsSessionError) as exc:
        return {"done": True, "payload": {"status": "ERROR", "message": str(exc)}}

    task_id = str(wait_info["task_id"])
    stack_name = str(wait_info["stack_name"])
    expected_reset_count = wait_info.get("reset_count")
    mode = str(wait_info.get("mode") or "CREATE_IN_PROGRESS")
    run_ready_after = bool(wait_info.get("run_ready_after", True))
    started_epoch = int(wait_info.get("started_epoch") or time.time())
    elapsed = format_elapsed(time.time() - started_epoch)

    state = svc.task_repo.get(email, game, task_id)
    manifest = svc.load_manifest(game, task_id)
    current_stack = str((state.session_data or {}).get("stack_name") or "") if state else ""
    reset_mismatch = (
        expected_reset_count is not None
        and state is not None
        and int(state.reset_count or 0) != int(expected_reset_count)
    )
    if (
        not state
        or state.status != TaskStatus.IN_PROGRESS
        or state.current_phase_id != "setup"
        or (current_stack and current_stack != stack_name)
        or reset_mismatch
    ):
        return {
            "done": True,
            "stale": True,
            "payload": _attach_progress_summary(
                {"status": "OK", "task_id": task_id, "message": "Task state changed while waiting on CloudFormation."},
                svc,
                email,
                game,
            ),
        }

    svc.reconcile_hint_used(email=email, game=game, task_id=task_id, state=state)
    _renew_guard()

    poll = poll_setup_stack_once(creds, stack_name, cfn_client=svc.cfn_client)
    status = poll["status"]
    ev_summary = poll["event_summary"]
    failure_summary = poll["failure_summary"]
    console = cfn_console_url(creds.region)

    if status == "THROTTLED":
        push(
            _base_payload(
                state,
                manifest,
                status="RUNNING",
                message=f"[Setup · {elapsed}] Waiting on '{stack_name}': {ev_summary or 'CloudFormation API throttled; retrying...'}",
            )
        )
        return {"done": False, "wait": wait_info}

    if mode == "DELETING_PREVIOUS":
        if status == "ABSENT":
            # Previous dead stack is gone -> immediately fire CreateStack!
            return _try_begin_async_cfn_setup(
                svc=svc,
                email=email,
                game=game,
                task_id=task_id,
                state=state,
                manifest=manifest,
                creds=creds,
                push=push,
                run_ready_after=run_ready_after,
            ) or {"done": True, "payload": {"status": "ERROR", "message": "Missing setup.cfn.yaml"}}
        if status == "DELETE_FAILED":
            detail = f" ({failure_summary})" if failure_summary else ""
            svc.record_phase_outcome(
                email=email,
                game=game,
                task_id=task_id,
                phase_id="setup",
                result_code=TestResult.TESTS_FAILED,
            )
            payload = _base_payload(
                state,
                manifest,
                status="FAILED",
                message=(
                    f"Previous stack '{stack_name}' reached DELETE_FAILED{detail}. "
                    f"Debug in CloudFormation Console ({console}) or click Reset Task to use a fresh stack name."
                ),
            )
            payload["test_result"] = TestResult.TESTS_FAILED.name
            return {"done": True, "payload": _attach_progress_summary(payload, svc, email, game)}

        ev_part = f" — {ev_summary}" if ev_summary else ""
        push(
            _base_payload(
                state,
                manifest,
                status="RUNNING",
                message=f"[Setup · {elapsed}] Removing previous stack '{stack_name}': {status}{ev_part}",
            )
        )
        return {"done": False, "wait": wait_info}

    # mode == "CREATE_IN_PROGRESS"
    if status == "CREATE_COMPLETE":
        payload = _finalize_setup_and_ready(
            svc=svc,
            email=email,
            game=game,
            task_id=task_id,
            creds=creds,
            push=push,
            run_ready_if_present=run_ready_after,
        )
        return {"done": True, "payload": payload}

    if status in FAILURE_STATUSES or status == "ABSENT":
        detail = f" ({failure_summary})" if failure_summary else ""
        svc.record_phase_outcome(
            email=email,
            game=game,
            task_id=task_id,
            phase_id="setup",
            result_code=TestResult.TESTS_FAILED,
        )
        payload = _base_payload(
            state,
            manifest,
            status="FAILED",
            message=(
                f"CloudFormation setup failed for stack '{stack_name}' ({status}){detail}. "
                f"Inspect in CloudFormation Console ({console}) or click Reset Task to retry with a fresh stack name."
            ),
        )
        payload["test_result"] = TestResult.TESTS_FAILED.name
        return {"done": True, "payload": _attach_progress_summary(payload, svc, email, game)}

    ev_part = f" — {ev_summary}" if ev_summary else ""
    push(
        _base_payload(
            state,
            manifest,
            status="RUNNING",
            message=f"[Setup · {elapsed}] Deploying '{stack_name}': {status}{ev_part}",
        )
    )
    return {"done": False, "wait": wait_info}


def execute_game_command_with_control(
    *,
    action: str,
    email: str,
    game: str,
    npc: str,
    endpoint: str,
    connection_id: str,
    task_id: str = "",
    intent: str = "",
    request_id: str = "",
    allow_async_cfn_wait: bool = False,
    task_service: Optional[TaskService] = None,
    account_repo: Optional[AwsAccountRepository] = None,
    config_repo: Optional[GraderConfigRepository] = None,
    verify_creds_fn: Optional[Callable[[StudentAwsCredentials], StudentAwsCredentials]] = None,
    send_ws: Optional[Callable[[str, str, Dict[str, Any]], None]] = None,
) -> Dict[str, Any]:
    """Execute one command step, returning {'done': True, 'payload': ...} or {'done': False, 'wait': ...}."""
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

    def done(payload: Dict[str, Any]) -> Dict[str, Any]:
        return {"done": True, "payload": payload}

    try:
        game = validate_identifier(game, "game")
        if task_id:
            task_id = validate_identifier(task_id, "task_id")
    except ValueError as err:
        return done({"status": "ERROR", "message": str(err)})

    if action == "status":
        progress = svc.get_game_progress(email, game)
        cooldowns = progress.visited_npc_cooldowns()
        current_id = progress.current_task
        if not current_id:
            return done(
                {
                    "status": "COMPLETED",
                    "message": "You have completed all tasks!",
                    "total_score": progress.total_score,
                    "completed_tasks": progress.completed_tasks,
                    "skipped_tasks": progress.skipped_tasks,
                    "total_tasks": len(progress.task_ids),
                    "all_completed": True,
                    "visited_npcs": list(cooldowns.keys()),
                    "visited_npc_cooldowns": cooldowns,
                }
            )
        manifest = svc.load_manifest(game, current_id)
        state = progress.states_by_task.get(current_id)
        if not state or state.status == TaskStatus.NOT_STARTED:
            sticky_unlocked = bool(
                (state and state.detailed_instruction_unlocked)
                or (
                    hasattr(svc.task_repo, "get_hint_used_at")
                    and svc.task_repo.get_hint_used_at(email, game, current_id)
                )
            )
            has_detailed = bool(manifest.has_detailed_instruction and manifest.challenge_template)
            unlocked = has_detailed and sticky_unlocked
            return done(
                {
                    "status": "NOT_STARTED",
                    "game": game,
                    "task_id": current_id,
                    **_phase_estimate_fields(manifest),
                    "has_detailed_instruction": has_detailed,
                    "detailed_instruction_unlocked": unlocked,
                    "full_marks": int(manifest.marks or manifest.total_possible_points or 20),
                    "current_max_marks": manifest.effective_marks(detailed_instruction_unlocked=unlocked),
                    "message": "Talk to your guide to start the next AWS task.",
                    "total_score": progress.total_score,
                    "completed_tasks": progress.completed_tasks,
                    "skipped_tasks": progress.skipped_tasks,
                    "total_tasks": len(progress.task_ids),
                    "all_completed": False,
                    "visited_npcs": list(cooldowns.keys()),
                    "visited_npc_cooldowns": cooldowns,
                }
            )
        sticky_unlocked = svc.reconcile_hint_used(
            email=email, game=game, task_id=current_id, state=state
        )
        payload = _base_payload(
            state,
            manifest,
            status="IN_PROGRESS" if state.status == TaskStatus.IN_PROGRESS else state.status.value.upper(),
            message=manifest.default_prompt_template,
            sticky_unlocked=sticky_unlocked,
        )
        return done(_attach_progress_summary(payload, svc, email, game))

    if action == "unlock_instruction":
        progress = svc.get_game_progress(email, game)
        target_task = task_id or progress.current_task
        if not target_task:
            return done({"status": "ERROR", "message": "No active AWS task to unlock."})
        if target_task not in progress.task_ids:
            return done({"status": "ERROR", "message": f"Unknown task '{target_task}' in lab pack '{game}'."})
        try:
            state, manifest = svc.unlock_detailed_instruction(
                email=email, game=game, task_id=target_task
            )
        except ValueError as err:
            return done({"status": "ERROR", "message": str(err)})
        payload = _base_payload(
            state,
            manifest,
            status="OK",
            message=(
                "Detailed guide unlocked. Maximum marks for this task are now 50%."
                if manifest.has_detailed_instruction
                else "This task already shows its full instructions at 100% marks."
            ),
            sticky_unlocked=bool(manifest.has_detailed_instruction),
        )
        return done(_attach_progress_summary(payload, svc, email, game))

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
            sticky_unlocked = bool(
                (st and st.detailed_instruction_unlocked)
                or (
                    hasattr(svc.task_repo, "get_hint_used_at")
                    and svc.task_repo.get_hint_used_at(email, game, tid)
                )
            )
            instr = _instruction_fields(manifest, st, session_vars, sticky_unlocked=sticky_unlocked)
            items.append(
                {
                    "task_id": tid,
                    "name": tid,
                    "title": manifest.title,
                    "category": manifest.category,
                    "task_type": manifest.task_type,
                    "difficulty": manifest.difficulty,
                    "estimated_minutes": manifest.estimated_minutes,
                    **_phase_estimate_fields(manifest),
                    "services": list(manifest.services),
                    "skills": list(manifest.skills),
                    "tags": list(manifest.tags),
                    "filter": stateful_test_key(game, tid),
                    **instr,
                    "status": (
                        "skipped"
                        if (st and st.skipped)
                        else (st.status.value if st else TaskStatus.NOT_STARTED.value)
                    ),
                    "current_phase": st.current_phase_id if st else None,
                    "reward": instr["current_max_marks"],
                }
            )
        return done(
            {
                "status": "TASK_LIST",
                "game": game,
                "tasks": items,
                "total_score": progress.total_score,
                "completed_tasks": progress.completed_tasks,
                "skipped_tasks": progress.skipped_tasks,
            }
        )

    try:
        creds = _load_verified_creds(email, accts, verifier)
    except (MissingAwsAccountError, ExpiredAwsSessionError) as exc:
        if action not in {"reset", "reset-all", "skip"}:
            return done({"status": "ERROR", "message": str(exc)})
        creds = None

    if creds is not None and action not in {"reset", "reset-all", "skip"}:
        cfg_repo = config_repo or (
            GraderConfigRepository() if os.getenv("GraderConfigTable") else None
        )
        if cfg_repo is not None and getattr(cfg_repo, "is_configured", True):
            try:
                src_meta = cfg_repo.get_source(game) or {}
                pack_target_env = normalize_target_environment(
                    src_meta.get("targetEnvironment"), default=DEFAULT_TARGET_ENVIRONMENT
                )
                check_pack_environment_compatibility(creds, pack_target_env)
            except IncompatibleAwsEnvironmentError as exc:
                return done({"status": "ERROR", "message": str(exc)})
            except Exception:
                # Non-blocking fallback if GraderConfigTable metadata is unavailable.
                pass

    if action == "reset":
        progress = svc.get_game_progress(email, game)
        target_task = task_id or progress.current_task
        if task_id and target_task not in progress.task_ids:
            return done({"status": "ERROR", "message": f"Unknown task '{target_task}' in lab pack '{game}'."})
        target_manifest = _safe_load_manifest(svc, game, target_task)
        note = ""
        if target_task:
            push(
                {
                    "status": "RUNNING",
                    "task_id": target_task,
                    "current_phase": "cleanup",
                    "message": f"Cleaning up AWS resources for '{target_task}'...",
                    **_phase_estimate_fields(target_manifest, phase_id="cleanup", include_expected=True),
                }
            )
            _, note = svc.reset_task(email=email, game=game, task_id=target_task, creds=creds)
        msg = f"Task '{target_task}' reset. Talk to a guide to start fresh."
        if note:
            msg = f"{msg} {note}"
        return done(
            _attach_progress_summary(
                {
                    "status": "RESET",
                    "task_id": target_task,
                    **_phase_estimate_fields(target_manifest),
                    "message": msg,
                },
                svc,
                email,
                game,
            )
        )

    if action == "reset-all":
        count, note = svc.reset_game_progress(email=email, game=game, creds=creds)
        msg = f"Reset {count} stateful task(s) for {game}."
        if note:
            msg = f"{msg} {note}"
        return done({"status": "RESET_ALL", "message": msg, "visited_npcs": [], "visited_npc_cooldowns": {}})

    if action == "skip":
        progress = svc.get_game_progress(email, game)
        target_task = task_id or progress.current_task
        if not target_task:
            return done({"status": "COMPLETED", "message": "All tasks are already completed."})
        if task_id and target_task not in progress.task_ids:
            return done({"status": "ERROR", "message": f"Unknown task '{target_task}' in lab pack '{game}'."})
        target_manifest = _safe_load_manifest(svc, game, target_task)
        push(
            {
                "status": "RUNNING",
                "task_id": target_task,
                "current_phase": "cleanup",
                "message": f"Cleaning up AWS resources before skipping '{target_task}'...",
                **_phase_estimate_fields(target_manifest, phase_id="cleanup", include_expected=True),
            }
        )
        _, note = svc.skip_task(email=email, game=game, task_id=target_task, creds=creds)
        msg = f"Skipped task '{target_task}'. Talk to a guide for the next task."
        if note:
            msg = f"{msg} {note}"
        return done(
            _attach_progress_summary(
                {
                    "status": "OK",
                    "task_id": target_task,
                    "skipped_task_id": target_task,
                    **_phase_estimate_fields(target_manifest),
                    "message": msg,
                },
                svc,
                email,
                game,
            )
        )

    assert creds is not None

    if action == "accessible-start":
        if task_id not in svc.list_tasks(game):
            return done({"status": "ERROR", "message": f"Unknown task '{task_id}' in lab pack '{game}'."})
        existing = svc.task_repo.get(email, game, task_id)
        if existing and existing.status == TaskStatus.COMPLETED and not existing.skipped:
            manifest = svc.load_manifest(game, task_id)
            sticky_unlocked = svc.reconcile_hint_used(
                email=email, game=game, task_id=task_id, state=existing
            )
            payload = _base_payload(
                existing,
                manifest,
                status="COMPLETED",
                message="You have already completed this task.",
                sticky_unlocked=sticky_unlocked,
            )
            return done(_attach_progress_summary(payload, svc, email, game))
        if existing and existing.skipped:
            svc.reset_task(email=email, game=game, task_id=task_id, creds=None)
        state, manifest = svc.start_task(
            email=email, game=game, task_id=task_id, npc="accessible-exercise", creds=creds
        )
        sticky_unlocked = svc.reconcile_hint_used(email=email, game=game, task_id=task_id, state=state)
        payload = _base_payload(
            state,
            manifest,
            status="STARTED",
            message=manifest.default_prompt_template,
            sticky_unlocked=sticky_unlocked,
        )
        return done(_attach_progress_summary(payload, svc, email, game))

    if action == "accessible-run":
        if task_id not in svc.list_tasks(game):
            return done({"status": "ERROR", "message": f"Unknown task '{task_id}' in lab pack '{game}'."})
        state = svc.task_repo.get(email, game, task_id)
        if state and state.status == TaskStatus.COMPLETED and not state.skipped:
            manifest = svc.load_manifest(game, task_id)
            sticky_unlocked = svc.reconcile_hint_used(
                email=email, game=game, task_id=task_id, state=state
            )
            payload = _base_payload(
                state,
                manifest,
                status="COMPLETED",
                message="You have already completed this task.",
                sticky_unlocked=sticky_unlocked,
            )
            return done(_attach_progress_summary(payload, svc, email, game))
        if state and state.skipped:
            # Re-trying a previously skipped task starts cleanly with a rotated stack suffix.
            svc.reset_task(email=email, game=game, task_id=task_id, creds=None)
            state = None
        if not state or state.status == TaskStatus.NOT_STARTED:
            state, manifest = svc.start_task(
                email=email, game=game, task_id=task_id, npc="accessible-exercise", creds=creds
            )
        else:
            manifest = svc.load_manifest(game, task_id)
            svc.reconcile_hint_used(email=email, game=game, task_id=task_id, state=state)
        _advance_answer_phase(svc, state, manifest)
        if not state.current_phase_id:
            completion = svc.complete_task(
                email=email, game=game, task_id=task_id, state=state, manifest=manifest, creds=creds
            )
            msg = "Task completed!"
            if completion.get("cleanup_note"):
                msg = f"{msg} {completion['cleanup_note']}"
            payload = _base_payload(state, manifest, status="COMPLETED", message=msg)
            payload["points_earned"] = completion["points_earned"]
            payload["full_marks"] = completion["full_marks"]
            payload["hint_used"] = completion["hint_used"]
            payload["mp_rewarded"] = int(completion.get("mp_rewarded") or 0)
            payload = _attach_progress_summary(payload, svc, email, game)
            if payload.get("all_completed"):
                base_done = "Validation passed! You have completed all tasks in this lab pack!"
                if completion.get("cleanup_note"):
                    base_done = f"{base_done} {completion['cleanup_note']}"
                payload["message"] = base_done
            return done(payload)

        if allow_async_cfn_wait and state.current_phase_id == "setup":
            async_res = _try_begin_async_cfn_setup(
                svc=svc,
                email=email,
                game=game,
                task_id=task_id,
                state=state,
                manifest=manifest,
                creds=creds,
                push=push,
                run_ready_after=False,
            )
            if async_res is not None:
                return async_res

        push(_base_payload(state, manifest, status="RUNNING", message=f"Running phase '{state.current_phase_id}'..."))
        res = svc.execute_phase(email=email, game=game, task_id=task_id, creds=creds)
        state = res["state"]
        manifest = res["manifest"]
        _advance_answer_phase(svc, state, manifest)
        if not res["success"]:
            _rewind_challenge_on_check_failure(svc, state, manifest, res["phase_id"])
            payload = _base_payload(
                state,
                manifest,
                status="FAILED",
                message=f"Phase '{res['phase_id']}' failed: {res['test_result']}",
                report_url=res["report_url"],
            )
            payload["test_result"] = res["test_result"]
            return done(_attach_progress_summary(payload, svc, email, game))

        can_complete, _ = TaskStateMachine(manifest, state).can_complete_task()
        if can_complete:
            push(
                _base_payload(
                    state,
                    manifest,
                    status="RUNNING",
                    message="Validation passed! Cleaning up AWS lab resources...",
                    phase_override="cleanup",
                )
            )
            completion = svc.complete_task(
                email=email,
                game=game,
                task_id=task_id,
                state=state,
                manifest=manifest,
                creds=creds,
                report_url=res["report_url"],
            )
            msg = "Validation passed!"
            if completion.get("cleanup_note"):
                msg = f"{msg} {completion['cleanup_note']}"
            payload = _base_payload(
                state,
                manifest,
                status="COMPLETED",
                message=msg,
                report_url=res["report_url"],
            )
            payload["points_earned"] = completion["points_earned"]
            payload["full_marks"] = completion["full_marks"]
            payload["hint_used"] = completion["hint_used"]
            payload["mp_rewarded"] = int(completion.get("mp_rewarded") or 0)
            payload = _attach_progress_summary(payload, svc, email, game)
            if payload.get("all_completed"):
                base_done = "Validation passed! You have completed all tasks in this lab pack!"
                if completion.get("cleanup_note"):
                    base_done = f"{base_done} {completion['cleanup_note']}"
                payload["message"] = base_done
            return done(payload)

        payload = _base_payload(state, manifest, status="OK", message=manifest.default_prompt_template, report_url=res["report_url"])
        return done(_attach_progress_summary(payload, svc, email, game))

    if action == "talk":
        progress = svc.get_game_progress(email, game)
        current_task = progress.current_task
        if not current_task:
            return done(
                _attach_progress_summary(
                    {"status": "COMPLETED", "task_id": None, "message": "You have completed all tasks!"},
                    svc,
                    email,
                    game,
                )
            )

        state = progress.states_by_task.get(current_task)
        if state and state.status == TaskStatus.ABANDONED:
            svc.task_repo.delete(email, game, current_task)
            state = None

        if not state or state.status == TaskStatus.NOT_STARTED:
            cooldowns = progress.visited_npc_cooldowns()
            if intent != "grade" and npc in KNOWN_GUIDE_NPC_SET and npc in cooldowns:
                rem_sec = int(cooldowns.get(npc, 0))
                rem_mins = max(1, (rem_sec + 59) // 60)
                guide_label = npc.split(":", 1)[-1]
                return done(
                    _attach_progress_summary(
                        {
                            "status": "NPC_VISITED",
                            "game": game,
                            "npc": npc,
                            "task_id": current_task,
                            "cooldown_remaining_seconds": rem_sec,
                            "message": (
                                f"You already completed or skipped a mission with {guide_label} (~{rem_mins}m cooldown remaining). "
                                "Visit another guide with a golden marker to receive your next AWS mission."
                            ),
                        },
                        svc,
                        email,
                        game,
                    )
                )
            pre_manifest = _safe_load_manifest(svc, game, current_task)
            push(
                {
                    "status": "RUNNING",
                    "task_id": current_task,
                    "current_phase": "setup",
                    "message": f"Starting {current_task}...",
                    **_phase_estimate_fields(pre_manifest, phase_id="setup", include_expected=True),
                }
            )
            state, manifest = svc.start_task(
                email=email, game=game, task_id=current_task, npc=npc or "warrior", creds=creds
            )
        else:
            manifest = svc.load_manifest(game, current_task)
            svc.reconcile_hint_used(email=email, game=game, task_id=current_task, state=state)

        _advance_answer_phase(svc, state, manifest)

        # Turn 1: Execute setup & ready (using zero-wait-cost durable CFN polling when setup.cfn.yaml exists).
        if state.current_phase_id in {"setup", "ready"}:
            if allow_async_cfn_wait and state.current_phase_id == "setup":
                async_res = _try_begin_async_cfn_setup(
                    svc=svc,
                    email=email,
                    game=game,
                    task_id=current_task,
                    state=state,
                    manifest=manifest,
                    creds=creds,
                    push=push,
                    run_ready_after=True,
                )
                if async_res is not None:
                    return async_res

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
                    return done(_attach_progress_summary(payload, svc, email, game))
                last_report = res["report_url"]
                _advance_answer_phase(svc, state, manifest)

            if state.current_phase_id is None:
                completion = svc.complete_task(
                    email=email,
                    game=game,
                    task_id=current_task,
                    state=state,
                    manifest=manifest,
                    creds=creds,
                    report_url=last_report,
                )
                msg = "Task completed!"
                if completion.get("cleanup_note"):
                    msg = f"{msg} {completion['cleanup_note']}"
                payload = _base_payload(state, manifest, status="COMPLETED", message=msg)
                payload["points_earned"] = completion["points_earned"]
                payload["full_marks"] = completion["full_marks"]
                payload["hint_used"] = completion["hint_used"]
                payload["mp_rewarded"] = int(completion.get("mp_rewarded") or 0)
                return done(_attach_progress_summary(payload, svc, email, game))

            return done(
                _attach_progress_summary(
                    _base_payload(state, manifest, status="OK", message=manifest.default_prompt_template, report_url=last_report),
                    svc,
                    email,
                    game,
                )
            )

        # Resuming/viewing an already-set-up task via NPC talk should return its instructions without grading.
        if intent == "start" and state.current_phase_id in {"challenge", "check"}:
            phase_state = state.get_phase_state(state.current_phase_id)
            check_state = state.get_phase_state("check")
            last_fail_report = ""
            for cand in (phase_state, check_state):
                if cand and cand.status == PhaseStatus.FAILED and cand.report_url:
                    last_fail_report = refresh_report_url(
                        cand.report_url, s3_client=svc.s3_client
                    )
                    break
            sticky_unlocked = svc.reconcile_hint_used(
                email=email, game=game, task_id=current_task, state=state
            )
            return done(
                _attach_progress_summary(
                    _base_payload(
                        state,
                        manifest,
                        status="OK",
                        message=manifest.default_prompt_template,
                        report_url=last_fail_report,
                        sticky_unlocked=sticky_unlocked,
                    ),
                    svc,
                    email,
                    game,
                )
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
                _rewind_challenge_on_check_failure(svc, state, manifest, res["phase_id"])
                payload = _base_payload(
                    state,
                    manifest,
                    status="FAILED",
                    message=(
                        f"Validation failed in '{res['phase_id']}' ({res['test_result']}). "
                        f"Fix your AWS resources and defeat a monster to retry."
                    ),
                    report_url=last_report,
                )
                payload["test_result"] = res["test_result"]
                return done(_attach_progress_summary(payload, svc, email, game))
            _advance_answer_phase(svc, state, manifest)

        can_complete, _ = TaskStateMachine(manifest, state).can_complete_task()
        if can_complete:
            push(
                _base_payload(
                    state,
                    manifest,
                    status="RUNNING",
                    message="Validation passed! Cleaning up AWS lab resources...",
                    phase_override="cleanup",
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
            msg = "Validation passed! Talk to a guide for your next mission."
            if completion.get("cleanup_note"):
                msg = f"{msg} {completion['cleanup_note']}"
            payload = _base_payload(
                state,
                manifest,
                status="COMPLETED",
                message=msg,
                report_url=last_report,
            )
            payload["points_earned"] = completion["points_earned"]
            payload["full_marks"] = completion["full_marks"]
            payload["hint_used"] = completion["hint_used"]
            payload["mp_rewarded"] = int(completion.get("mp_rewarded") or 0)
            payload = _attach_progress_summary(payload, svc, email, game)
            if payload.get("all_completed"):
                base_done = "Validation passed! You have completed all tasks in this lab pack!"
                if completion.get("cleanup_note"):
                    base_done = f"{base_done} {completion['cleanup_note']}"
                payload["message"] = base_done
            return done(payload)

        return done(
            _attach_progress_summary(
                _base_payload(state, manifest, status="OK", message=manifest.default_prompt_template, report_url=last_report),
                svc,
                email,
                game,
            )
        )

    return done({"status": "ERROR", "message": f"Unsupported game action: {action}"})


def execute_game_command(
    *,
    action: str,
    email: str,
    game: str,
    npc: str,
    endpoint: str,
    connection_id: str,
    task_id: str = "",
    intent: str = "",
    request_id: str = "",
    task_service: Optional[TaskService] = None,
    account_repo: Optional[AwsAccountRepository] = None,
    config_repo: Optional[GraderConfigRepository] = None,
    verify_creds_fn: Optional[Callable[[StudentAwsCredentials], StudentAwsCredentials]] = None,
    send_ws: Optional[Callable[[str, str, Dict[str, Any]], None]] = None,
) -> Dict[str, Any]:
    """Convenience synchronous wrapper returning the terminal WS payload directly."""
    res = execute_game_command_with_control(
        action=action,
        email=email,
        game=game,
        npc=npc,
        endpoint=endpoint,
        connection_id=connection_id,
        task_id=task_id,
        intent=intent,
        request_id=request_id,
        allow_async_cfn_wait=False,
        task_service=task_service,
        account_repo=account_repo,
        verify_creds_fn=verify_creds_fn,
        send_ws=send_ws,
    )
    return res["payload"]


@durable_step
def execute_game_command_step(
    _step_context: Any,
    event: Dict[str, Any],
) -> Dict[str, Any]:
    try:
        return execute_game_command_with_control(
            action=str(event.get("action", "")),
            email=str(event.get("email", "")),
            game=str(event.get("game", "game01")),
            npc=str(event.get("npc", "warrior")),
            endpoint=str(event.get("connection_endpoint", "")),
            connection_id=str(event.get("connection_id", "")),
            task_id=str(event.get("task_id", "")),
            intent=str(event.get("intent", "")).strip().lower(),
            request_id=str(event.get("request_id", "")),
            allow_async_cfn_wait=True,
        )
    except ValueError as exc:
        logger.warning("Deterministic validation error in stateful game command: %s", exc)
        return {"done": True, "payload": {"status": "ERROR", "message": str(exc)}}


@durable_step
def poll_cfn_setup_step(
    _step_context: Any,
    event: Dict[str, Any],
    wait_info: Dict[str, Any],
) -> Dict[str, Any]:
    return poll_async_cfn_setup(
        action=str(event.get("action", "")),
        email=str(event.get("email", "")),
        game=str(event.get("game", "game01")),
        endpoint=str(event.get("connection_endpoint", "")),
        connection_id=str(event.get("connection_id", "")),
        request_id=str(event.get("request_id", "")),
        wait_info=wait_info,
        execution_guard_key=str(event.get("execution_guard_key", "")),
        execution_lease_id=str(event.get("execution_lease_id", "")),
    )


def _release_guard(guard_repo: Any, scope_key: str, lease_id: str) -> None:
    if not scope_key:
        return
    try:
        guard_repo.release(scope_key, lease_id=lease_id)
    except TypeError:
        guard_repo.release(scope_key)


@durable_execution
def lambda_handler(event: Dict[str, Any], context: DurableContext) -> Dict[str, Any]:
    connection_id = event.get("connection_id", "")
    endpoint = event.get("connection_endpoint", "")
    action = str(event.get("action", "error"))
    request_id = str(event.get("request_id", ""))
    execution_guard_key = str(event.get("execution_guard_key", ""))
    execution_lease_id = str(event.get("execution_lease_id", ""))

    if not connection_id or not endpoint:
        if execution_guard_key:
            _release_guard(ExecutionGuardRepository(), execution_guard_key, execution_lease_id)
        return {
            "statusCode": 400,
            "body": json.dumps({"status": "ERROR", "message": "Missing websocket connection details"}),
        }

    guard_repo = ExecutionGuardRepository()
    suspended = False
    stale = False
    payload: Dict[str, Any]
    with active_fault_context(event.get("inject_fault")):
        try:
            step_result = context.step(execute_game_command_step(event))
            poll_idx = 0
            while not step_result.get("done") and poll_idx < MAX_CFN_DURABLE_POLLS:
                poll_idx += 1
                wait_info = step_result["wait"]
                delay = adaptive_poll_interval_seconds(poll_idx)
                context.wait(Duration.from_seconds(delay), name=f"cfn_wait_{poll_idx}")
                step_result = context.step(poll_cfn_setup_step(event, wait_info))

            if step_result.get("done"):
                stale = bool(step_result.get("stale"))
                payload = step_result["payload"]
            else:
                wait_info = step_result.get("wait") or {}
                stack_name = wait_info.get("stack_name") or "setup-stack"
                payload = {
                    "status": "FAILED",
                    "task_id": wait_info.get("task_id"),
                    "message": (
                        f"CloudFormation stack '{stack_name}' is still deploying after maximum wait window. "
                        f"Check CloudFormation Console and talk again once CREATE_COMPLETE, or click Reset Task."
                    ),
                }
        except SuspendExecution:
            # Lambda is suspending cleanly during context.wait() ($0 compute billed).
            # Keep execution_guard_key active until the durable execution finishes!
            suspended = True
            raise
        except Exception as exc:
            logger.exception("Stateful game command failed")
            payload = {"status": "ERROR", "message": str(exc)}
        finally:
            if execution_guard_key and not suspended:
                _release_guard(guard_repo, execution_guard_key, execution_lease_id)

        if not stale:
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
