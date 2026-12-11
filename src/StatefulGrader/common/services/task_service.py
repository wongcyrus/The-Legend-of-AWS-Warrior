"""High-level orchestration for starting, running, completing, and resetting stateful tasks."""
from dataclasses import dataclass
import logging
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

from common.aws_credentials import StudentAwsCredentials
from common.cfn_monitor import fire_delete_stacks_async
from common.database.repositories import (
    FailedTestRepository,
    GameSourceRepository,
    PassedTestRepository,
    TaskStateRepository,
    VoiceWalletRewardRepository,
)
from common.models.task_manifest import TaskManifest
from common.models.task_state import PhaseStatus, TaskState, TaskStatus
from common.pytest_runner import get_tasks, get_test_base_path, get_tests
from common.services.test_runner import TestRunner
from common.session import generate_session
from common.state_machine.task_state_machine import TaskStateMachine
from common.status import TestResult

logger = logging.getLogger(__name__)


def stateful_test_key(game: str, task_id: str) -> str:
    return f"stateful:{game}:{task_id}"


@dataclass
class GameProgress:
    task_ids: list[str]
    states: list[TaskState]

    @property
    def states_by_task(self) -> dict[str, TaskState]:
        return {state.task_id: state for state in self.states}

    @property
    def current_task(self) -> Optional[str]:
        completed = {
            state.task_id for state in self.states if state.status == TaskStatus.COMPLETED
        }
        return next((task_id for task_id in self.task_ids if task_id not in completed), None)

    @property
    def completed_tasks(self) -> list[str]:
        states = self.states_by_task
        return [
            task_id
            for task_id in self.task_ids
            if task_id in states
            and states[task_id].status == TaskStatus.COMPLETED
            and not states[task_id].skipped
        ]

    @property
    def skipped_tasks(self) -> list[str]:
        states = self.states_by_task
        return [
            task_id
            for task_id in self.task_ids
            if task_id in states
            and states[task_id].status == TaskStatus.COMPLETED
            and states[task_id].skipped
        ]

    @property
    def total_score(self) -> int:
        return sum(int(state.total_points or 0) for state in self.states)


class TaskService:
    """Orchestrates TaskManifest, TaskStateMachine, TestRunner, and DynamoDB marks tables."""

    def __init__(
        self,
        *,
        task_repo: Optional[TaskStateRepository] = None,
        game_source_repo: Optional[GameSourceRepository] = None,
        passed_repo: Optional[PassedTestRepository] = None,
        failed_repo: Optional[FailedTestRepository] = None,
        wallet_repo: Optional[VoiceWalletRewardRepository] = None,
        test_runner: Optional[TestRunner] = None,
        s3_client: Any = None,
        cfn_client: Any = None,
    ) -> None:
        self.task_repo = task_repo or TaskStateRepository()
        self.game_source_repo = game_source_repo or GameSourceRepository()
        self.passed_repo = passed_repo or PassedTestRepository()
        self.failed_repo = failed_repo or FailedTestRepository()
        self.wallet_repo = wallet_repo or VoiceWalletRewardRepository()
        self.s3_client = s3_client
        self.cfn_client = cfn_client
        self.test_runner = test_runner or TestRunner(
            game_source_repo=self.game_source_repo,
            s3_client=self.s3_client,
        )

    def get_task_dir(self, game: str, task_id: str) -> Path:
        get_tests(game, game_source_repo=self.game_source_repo, s3_client=self.s3_client)
        return Path(get_test_base_path(game)) / game / task_id

    def has_cfn_templates(self, game: str, task_id: str) -> bool:
        try:
            task_dir = self.get_task_dir(game, task_id)
            return (task_dir / "setup.cfn.yaml").exists() or (task_dir / "answer.cfn.yaml").exists()
        except Exception:
            return False

    def list_tasks(self, game: str) -> list[str]:
        return get_tasks(game, game_source_repo=self.game_source_repo, s3_client=self.s3_client)

    def get_game_progress(self, email: str, game: str) -> GameProgress:
        all_tasks = self.list_tasks(game)
        states = self.task_repo.list_by_game(email, game)
        return GameProgress(all_tasks, states)

    def load_manifest(self, game: str, task_id: str) -> TaskManifest:
        return TaskManifest.load(game, task_id, game_source_repo=self.game_source_repo)

    def start_task(
        self,
        *,
        email: str,
        game: str,
        task_id: str,
        npc: str,
        creds: StudentAwsCredentials,
        mode: str = "exercise",
    ) -> tuple[TaskState, TaskManifest]:
        manifest = self.load_manifest(game, task_id)
        existing = self.task_repo.get(email, game, task_id)
        if existing and existing.status == TaskStatus.IN_PROGRESS:
            return existing, manifest

        reset_count = existing.reset_count if existing else 0
        session_data = generate_session(
            email,
            game,
            task_id,
            account_id=creds.account_id,
            region=creds.region,
            lab_role_arn=creds.lab_role_arn,
            attempt=reset_count + 1,
        )
        state = TaskState(
            email=email,
            game=game,
            task_id=task_id,
            npc=npc,
            mode=mode,
            status=TaskStatus.NOT_STARTED,
            current_phase_id=None,
            session_data=session_data,
            reset_count=reset_count,
        )
        ok, err = TaskStateMachine(manifest, state).start_task()
        if not ok:
            raise ValueError(err or "Unable to start task")
        self.task_repo.save(state)
        return state, manifest

    def record_phase_outcome(
        self,
        *,
        email: str,
        game: str,
        task_id: str,
        phase_id: str,
        result_code: TestResult,
        report_url: str = "",
    ) -> Dict[str, Any]:
        """Apply an already-executed phase result (e.g. durable async CFN setup) to TaskState."""
        manifest = self.load_manifest(game, task_id)
        state = self.task_repo.get(email, game, task_id)
        if not state:
            raise ValueError(f"Task state not found for {game}/{task_id}")
        sm = TaskStateMachine(manifest, state)
        passed, message = sm.execute_phase(phase_id, result_code, report_url)
        self.task_repo.save(state)
        if not passed and self.failed_repo is not None:
            try:
                self.failed_repo.record_failure(
                    email=email,
                    test_name=stateful_test_key(game, task_id),
                    log_url=report_url,
                )
            except Exception as exc:
                logger.warning("Failed to record failure in FailedTestTable: %s", exc)
        return {
            "success": passed,
            "phase_id": phase_id,
            "test_result": result_code.name,
            "report_url": report_url,
            "message": message or "OK",
            "state": state,
            "manifest": manifest,
        }

    def execute_phase(
        self,
        *,
        email: str,
        game: str,
        task_id: str,
        creds: StudentAwsCredentials,
    ) -> Dict[str, Any]:
        manifest = self.load_manifest(game, task_id)
        state = self.task_repo.get(email, game, task_id)
        if not state:
            raise ValueError(f"Task state not found for {game}/{task_id}")
        if not state.current_phase_id:
            raise ValueError(f"Task {game}/{task_id} has no pending phase")

        phase_id = state.current_phase_id
        phase = manifest.get_phase(phase_id)
        if not phase:
            raise ValueError(f"Phase '{phase_id}' not found in manifest")

        sm = TaskStateMachine(manifest, state)
        can_exec, err = sm.can_execute_phase(phase_id)
        if not can_exec:
            raise ValueError(err or "Cannot execute phase")

        result_code, report_url = self.test_runner.run_phase(
            email=email,
            game=game,
            task_id=task_id,
            phase_id=phase_id,
            session_data=state.session_data,
            creds=creds,
            timeout_seconds=phase.timeout_seconds,
        )

        passed, message = sm.execute_phase(phase_id, result_code, report_url)
        self.task_repo.save(state)

        if not passed and self.failed_repo is not None:
            try:
                self.failed_repo.record_failure(
                    email=email,
                    test_name=stateful_test_key(game, task_id),
                    log_url=report_url,
                )
            except Exception as exc:
                logger.warning("Failed to record failure in FailedTestTable: %s", exc)

        return {
            "success": passed,
            "phase_id": phase_id,
            "test_result": result_code.name,
            "report_url": report_url,
            "message": message or "OK",
            "state": state,
            "manifest": manifest,
        }

    def run_cleanup(
        self,
        *,
        email: str,
        game: str,
        task_id: str,
        state: TaskState,
        manifest: Optional[TaskManifest],
        creds: StudentAwsCredentials,
    ) -> Tuple[bool, str]:
        """Fire-and-forget async CFN DeleteStack (<1s) or best-effort pytest cleanup for non-CFN tasks."""
        stack_names = [
            str(state.session_data.get(k) or "").strip()
            for k in ("answer_stack_name", "stack_name")
            if state.session_data.get(k)
        ]
        use_async_cfn = bool(stack_names) and self.has_cfn_templates(game, task_id)
        phase_state = state.get_or_create_phase_state("cleanup")

        if use_async_cfn:
            try:
                outcome = fire_delete_stacks_async(
                    creds,
                    stack_names,
                    cfn_client=self.cfn_client,
                )
            except Exception as exc:
                logger.warning("Async CFN cleanup error for %s/%s: %s", game, task_id, exc)
                phase_state.mark_failed("CLEANUP_ERROR", "", count_attempts=False)
                return False, f"Could not trigger CloudFormation cleanup ({exc})."

            if outcome["ok"]:
                phase_state.mark_passed("", 0)
                return True, str(outcome.get("note") or "")
            phase_state.mark_failed("DELETE_FAILED", "", count_attempts=False)
            return False, str(outcome.get("note") or "")

        cleanup_phase = manifest.get_phase("cleanup") if manifest else None
        if not cleanup_phase:
            return True, ""
        try:
            result_code, _ = self.test_runner.run_phase(
                email=email,
                game=game,
                task_id=task_id,
                phase_id="cleanup",
                session_data=state.session_data,
                creds=creds,
                timeout_seconds=min(cleanup_phase.timeout_seconds, 90),
            )
        except Exception as exc:
            logger.warning("Cleanup runner raised for %s/%s: %s", game, task_id, exc)
            phase_state.mark_failed("CLEANUP_ERROR", "", count_attempts=False)
            return False, f"Cleanup encountered an error ({exc})."

        if result_code in (TestResult.OK, TestResult.NO_TESTS_COLLECTED):
            phase_state.mark_passed("", 0)
            return True, ""
        phase_state.mark_failed(result_code.name, "", count_attempts=False)
        return False, f"Cleanup finished with {result_code.name}."

    def complete_task(
        self,
        *,
        email: str,
        game: str,
        task_id: str,
        state: TaskState,
        manifest: TaskManifest,
        creds: StudentAwsCredentials,
        report_url: str = "",
    ) -> Dict[str, Any]:
        cleanup_ok = False
        cleanup_note = ""
        try:
            cleanup_ok, cleanup_note = self.run_cleanup(
                email=email,
                game=game,
                task_id=task_id,
                state=state,
                manifest=manifest,
                creds=creds,
            )
        except Exception as exc:
            logger.warning("Non-fatal cleanup failure during complete_task(%s/%s): %s", game, task_id, exc)
            cleanup_note = f"Cleanup skipped due to error: {exc}."

        sm = TaskStateMachine(manifest, state)
        ok, err = sm.complete_task()
        if not ok:
            raise ValueError(err or "Cannot complete task")
        self.task_repo.save(state)

        marks = int(state.total_points or manifest.total_possible_points or 25)
        try:
            self.passed_repo.record_pass_once(
                email=email,
                test_name=stateful_test_key(game, task_id),
                marks=marks,
                log_url=report_url,
            )
        except Exception as exc:
            logger.warning("Failed to record pass in PassedTestTable: %s", exc)

        mp_rewarded = 0
        if self.wallet_repo is not None and self.wallet_repo.is_configured:
            try:
                mp_rewarded = self.wallet_repo.credit_mission_mp(
                    email=email,
                    game=game,
                    task_id=task_id,
                )
            except Exception as exc:
                logger.warning("Failed to credit mission MP reward in VoicePracticeTable: %s", exc)

        return {
            "state": state,
            "manifest": manifest,
            "cleanup_ok": cleanup_ok,
            "cleanup_note": cleanup_note,
            "points_earned": marks,
            "mp_rewarded": mp_rewarded,
        }

    def skip_task(
        self,
        *,
        email: str,
        game: str,
        task_id: str,
        creds: Optional[StudentAwsCredentials] = None,
    ) -> Tuple[TaskState, str]:
        state = self.task_repo.get(email, game, task_id)
        cleanup_note = ""
        if state and creds is not None and state.status == TaskStatus.IN_PROGRESS:
            try:
                manifest = None
                try:
                    manifest = self.load_manifest(game, task_id)
                except Exception as exc:
                    logger.warning("Could not load manifest during skip for %s/%s: %s", game, task_id, exc)
                _, cleanup_note = self.run_cleanup(
                    email=email,
                    game=game,
                    task_id=task_id,
                    state=state,
                    manifest=manifest,
                    creds=creds,
                )
            except Exception as exc:
                logger.warning("Cleanup during skip failed for %s/%s: %s", game, task_id, exc)
                cleanup_note = f"Cleanup could not be triggered ({exc})."

        if not state:
            state = TaskState(
                email=email,
                game=game,
                task_id=task_id,
                npc="warrior",
                status=TaskStatus.IN_PROGRESS,
                current_phase_id=None,
            )
        state.skipped = True
        state.current_phase_id = None
        state.mark_completed()
        self.task_repo.save(state)
        return state, cleanup_note

    def reset_task(
        self,
        *,
        email: str,
        game: str,
        task_id: str,
        creds: Optional[StudentAwsCredentials] = None,
    ) -> Tuple[bool, str]:
        state = self.task_repo.get(email, game, task_id)
        if not state:
            return False, ""
        cleanup_note = ""
        if creds is not None and state.status == TaskStatus.IN_PROGRESS:
            try:
                manifest = None
                try:
                    manifest = self.load_manifest(game, task_id)
                except Exception as exc:
                    logger.warning("Could not load manifest during reset for %s/%s: %s", game, task_id, exc)
                _, cleanup_note = self.run_cleanup(
                    email=email,
                    game=game,
                    task_id=task_id,
                    state=state,
                    manifest=manifest,
                    creds=creds,
                )
            except Exception as exc:
                logger.warning("Cleanup during reset failed for %s/%s: %s", game, task_id, exc)
                cleanup_note = f"Cleanup could not be triggered ({exc})."

        # Preserve incremented reset_count so immediate retry rotates stack suffix (-r2, -r3)
        # and never collides with a background DELETE_IN_PROGRESS / DELETE_FAILED stack.
        next_reset = int(state.reset_count or 0) + 1
        fresh_stub = TaskState(
            email=email,
            game=game,
            task_id=task_id,
            npc=state.npc,
            mode=state.mode,
            status=TaskStatus.NOT_STARTED,
            current_phase_id=None,
            reset_count=next_reset,
        )
        self.task_repo.save(fresh_stub)
        return True, cleanup_note

    def reset_game_progress(
        self,
        *,
        email: str,
        game: str,
        creds: Optional[StudentAwsCredentials] = None,
    ) -> Tuple[int, str]:
        states = self.task_repo.list_by_game(email, game)
        count = 0
        notes: list[str] = []
        for st in states:
            if st.status == TaskStatus.NOT_STARTED and not st.phase_states:
                continue
            _, note = self.reset_task(email=email, game=game, task_id=st.task_id, creds=creds)
            if note:
                notes.append(note)
            count += 1
        return count, " ".join(notes).strip()
