"""High-level orchestration for starting, running, completing, and resetting stateful tasks."""
import ast
from dataclasses import dataclass
from datetime import datetime, timezone
import logging
import os
from pathlib import Path
import time
from typing import Any, Dict, Optional, Tuple

from common.aws_credentials import StudentAwsCredentials
from common.cfn_monitor import fire_delete_stacks_async, render_setup_cfn
from common.database.repositories import (
    FailedTestRepository,
    GameSourceRepository,
    PassedTestRepository,
    TaskStateRepository,
    VoiceWalletRewardRepository,
)
from common.models.task_manifest import TaskManifest
from common.models.task_state import PhaseStatus, TaskState, TaskStatus
from common.pytest_runner import get_tasks, get_test_base_path, get_tests, validate_identifier
from common.services.test_runner import TestRunner
from common.session import generate_session
from common.state_machine.task_state_machine import TaskStateMachine
from common.status import TestResult

logger = logging.getLogger(__name__)


KNOWN_GUIDE_NPCS: tuple[str, ...] = (
    "village:Village keeper",
    "village:Forest watcher",
    "village:Lake guardian",
    "village:Ruins scholar",
    "mountains:Mountain ranger",
    "mountains:Glacier architect",
    "mountains:Frostpeak sage",
    "desert:Desert wayfinder",
    "desert:Oasis cartographer",
    "desert:Sunspire oracle",
    "dungeon:Vault scholar",
    "dungeon:Archive sentinel",
    "dungeon:Sanctum keeper",
)
KNOWN_GUIDE_NPC_SET: frozenset[str] = frozenset(KNOWN_GUIDE_NPCS)
NPC_COOLDOWN_SECONDS: int = int(os.getenv("NPC_COOLDOWN_SECONDS", "1800"))


def _parse_iso_epoch(raw: Optional[str]) -> Optional[float]:
    if not raw or not isinstance(raw, str):
        return None
    text = raw.strip()
    if not text:
        return None
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.timestamp()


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

    def visited_npc_cooldowns(
        self,
        *,
        now_epoch: Optional[float] = None,
        cooldown_seconds: Optional[int] = None,
    ) -> dict[str, int]:
        """Return locked NPC IDs mapped to remaining cooldown seconds in the current cycle."""
        completed_with_guide = [
            state
            for state in self.states
            if state.status == TaskStatus.COMPLETED and state.npc in KNOWN_GUIDE_NPC_SET
        ]
        completed_with_guide.sort(
            key=lambda st: (st.completed_at or st.updated_at or st.created_at or "", st.task_id)
        )
        cycle: dict[str, str] = {}
        for st in completed_with_guide:
            ts_str = st.completed_at or st.updated_at or st.created_at or ""
            if st.npc not in cycle:
                cycle[st.npc] = ts_str
            if len(cycle) >= len(KNOWN_GUIDE_NPCS):
                cycle.clear()

        ttl = NPC_COOLDOWN_SECONDS if cooldown_seconds is None else int(cooldown_seconds)
        if ttl <= 0:
            return {}
        now = time.time() if now_epoch is None else float(now_epoch)
        active: dict[str, int] = {}
        for npc_id, ts_str in cycle.items():
            completed_epoch = _parse_iso_epoch(ts_str)
            if completed_epoch is None:
                continue
            remaining = int(ttl - (now - completed_epoch))
            if remaining > 0:
                active[npc_id] = remaining
        return active

    @property
    def visited_npcs(self) -> list[str]:
        """Return NPC IDs currently locked by the 13-guide cycle and 30-min cooldown."""
        return list(self.visited_npc_cooldowns().keys())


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
        safe_game = validate_identifier(game, "game")
        safe_task_id = validate_identifier(task_id, "task_id")
        get_tests(safe_game, game_source_repo=self.game_source_repo, s3_client=self.s3_client)
        game_root = (Path(get_test_base_path(safe_game)) / safe_game).resolve()
        task_dir = (game_root / safe_task_id).resolve()
        if task_dir.parent != game_root:
            raise ValueError(f"Task directory escapes game root: {task_id!r}")
        return task_dir

    @staticmethod
    def _cleanup_has_custom_boto3(task_dir: Path) -> bool:
        """Return True if test_06_cleanup.py imports/uses boto3 (needs pre/post cleanup beyond bare DeleteStack)."""
        cleanup_path = task_dir / "test_06_cleanup.py"
        if not cleanup_path.is_file():
            return False
        try:
            source = cleanup_path.read_text(encoding="utf-8")
            tree = ast.parse(source, filename=str(cleanup_path))
        except Exception:
            return False
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                if any(a.name == "boto3" or a.name.startswith("boto3.") for a in node.names):
                    return True
            elif isinstance(node, ast.ImportFrom):
                if node.module and (node.module == "boto3" or node.module.startswith("boto3.")):
                    return True
        return False

    def reconcile_hint_used(
        self,
        *,
        email: str,
        game: str,
        task_id: str,
        state: Optional[TaskState] = None,
    ) -> bool:
        """Authoritatively reconcile HINT_USED# tombstone with TaskState (single source of truth)."""
        sticky_ts = (
            self.task_repo.get_hint_used_at(email, game, task_id)
            if hasattr(self.task_repo, "get_hint_used_at")
            else None
        )
        used = bool(sticky_ts or (state is not None and state.detailed_instruction_unlocked))
        if used and state is not None and not state.detailed_instruction_unlocked:
            state.detailed_instruction_unlocked = True
            state.detailed_instruction_unlocked_at = sticky_ts or state.detailed_instruction_unlocked_at
        return used

    def has_cfn_templates(self, game: str, task_id: str) -> bool:
        try:
            task_dir = self.get_task_dir(game, task_id)
            return (task_dir / "setup.cfn.yaml").exists() or (task_dir / "answer.cfn.yaml").exists()
        except Exception:
            return False

    def has_setup_cfn_resources(
        self,
        game: str,
        task_id: str,
        session_data: Dict[str, Any],
    ) -> bool:
        try:
            task_dir = self.get_task_dir(game, task_id)
            return render_setup_cfn(task_dir, session_data) is not None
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
        safe_game = validate_identifier(game, "game")
        safe_task_id = validate_identifier(task_id, "task_id")
        manifest = self.load_manifest(safe_game, safe_task_id)
        existing = self.task_repo.get(email, safe_game, safe_task_id)
        sticky_unlocked_at = (
            self.task_repo.get_hint_used_at(email, safe_game, safe_task_id)
            if hasattr(self.task_repo, "get_hint_used_at")
            else None
        )
        if existing and existing.status == TaskStatus.COMPLETED and not existing.skipped:
            return existing, manifest
        if existing and existing.status == TaskStatus.IN_PROGRESS:
            if sticky_unlocked_at and not existing.detailed_instruction_unlocked:
                existing.detailed_instruction_unlocked = True
                existing.detailed_instruction_unlocked_at = sticky_unlocked_at
                self.task_repo.save(existing)
            return existing, manifest

        reset_count = existing.reset_count if existing else 0
        was_unlocked = bool(
            (existing and existing.detailed_instruction_unlocked) or sticky_unlocked_at
        )
        unlocked_at = (
            (existing.detailed_instruction_unlocked_at if existing else None)
            or sticky_unlocked_at
        )
        session_data = generate_session(
            email,
            safe_game,
            safe_task_id,
            account_id=creds.account_id,
            region=creds.region,
            lab_role_arn=creds.lab_role_arn,
            attempt=reset_count + 1,
        )
        state = TaskState(
            email=email,
            game=safe_game,
            task_id=safe_task_id,
            npc=npc,
            mode=mode,
            status=TaskStatus.NOT_STARTED,
            current_phase_id=None,
            session_data=session_data,
            reset_count=reset_count,
            detailed_instruction_unlocked=was_unlocked,
            detailed_instruction_unlocked_at=unlocked_at,
        )
        ok, err = TaskStateMachine(manifest, state).start_task()
        if not ok:
            raise ValueError(err or "Unable to start task")
        self.task_repo.save(state)
        return state, manifest

    def unlock_detailed_instruction(
        self,
        *,
        email: str,
        game: str,
        task_id: str,
    ) -> tuple[TaskState, TaskManifest]:
        """Server-authoritatively unlock detailed instruction.md (50% max marks, sticky across reset/skip)."""
        safe_game = validate_identifier(game, "game")
        safe_task_id = validate_identifier(task_id, "task_id")
        manifest = self.load_manifest(safe_game, safe_task_id)
        state = self.task_repo.get(email, safe_game, safe_task_id)
        if not state or state.status == TaskStatus.NOT_STARTED:
            raise ValueError("Start the AWS task first before unlocking the detailed guide.")
        if state.status == TaskStatus.COMPLETED:
            if state.skipped:
                raise ValueError("Re-start this skipped task before unlocking the detailed guide.")
            raise ValueError("This task is already completed.")
        if state.status != TaskStatus.IN_PROGRESS:
            raise ValueError("Start the AWS task first before unlocking the detailed guide.")

        if manifest.has_detailed_instruction:
            existing_ts = state.detailed_instruction_unlocked_at
            if not existing_ts and hasattr(self.task_repo, "get_hint_used_at"):
                existing_ts = self.task_repo.get_hint_used_at(email, safe_game, safe_task_id)
            ts = existing_ts or datetime.now(timezone.utc).isoformat()
            if hasattr(self.task_repo, "mark_hint_used"):
                ts = self.task_repo.mark_hint_used(email, safe_game, safe_task_id, unlocked_at=ts)
            if not state.detailed_instruction_unlocked or not state.detailed_instruction_unlocked_at:
                state.detailed_instruction_unlocked = True
                state.detailed_instruction_unlocked_at = ts
                if hasattr(self.task_repo, "set_detailed_instruction_unlocked"):
                    self.task_repo.set_detailed_instruction_unlocked(email, safe_game, safe_task_id, ts)
                else:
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
        safe_game = validate_identifier(game, "game")
        safe_task_id = validate_identifier(task_id, "task_id")
        manifest = self.load_manifest(safe_game, safe_task_id)
        state = self.task_repo.get(email, safe_game, safe_task_id)
        if not state:
            raise ValueError(f"Task state not found for {safe_game}/{safe_task_id}")
        self.reconcile_hint_used(email=email, game=safe_game, task_id=safe_task_id, state=state)
        sm = TaskStateMachine(manifest, state)
        passed, message = sm.execute_phase(phase_id, result_code, report_url)
        self.task_repo.save(state)
        if not passed and self.failed_repo is not None:
            try:
                self.failed_repo.record_failure(
                    email=email,
                    test_name=stateful_test_key(safe_game, safe_task_id),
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
        safe_game = validate_identifier(game, "game")
        safe_task_id = validate_identifier(task_id, "task_id")
        manifest = self.load_manifest(safe_game, safe_task_id)
        state = self.task_repo.get(email, safe_game, safe_task_id)
        if not state:
            raise ValueError(f"Task state not found for {safe_game}/{safe_task_id}")
        if not state.current_phase_id:
            raise ValueError(f"Task {safe_game}/{safe_task_id} has no pending phase")

        self.reconcile_hint_used(email=email, game=safe_game, task_id=safe_task_id, state=state)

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
            game=safe_game,
            task_id=safe_task_id,
            phase_id=phase_id,
            session_data=state.session_data,
            creds=creds,
            timeout_seconds=phase.timeout_seconds,
        )

        # Re-read HINT_USED# after pytest finishes so a concurrent unlock_instruction is never lost.
        self.reconcile_hint_used(email=email, game=safe_game, task_id=safe_task_id, state=state)

        passed, message = sm.execute_phase(phase_id, result_code, report_url)
        self.task_repo.save(state)

        if not passed and self.failed_repo is not None:
            try:
                self.failed_repo.record_failure(
                    email=email,
                    test_name=stateful_test_key(safe_game, safe_task_id),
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
        """Run test_06_cleanup.py when create-mode or custom boto3 teardown exists; else async CFN delete."""
        stack_names = [
            str(state.session_data.get(k) or "").strip()
            for k in ("answer_stack_name", "stack_name")
            if state.session_data.get(k)
        ]
        setup_has_resources = self.has_setup_cfn_resources(game, task_id, state.session_data)
        cleanup_phase = manifest.get_phase("cleanup") if manifest else None
        has_custom_boto3 = False
        if cleanup_phase:
            try:
                has_custom_boto3 = self._cleanup_has_custom_boto3(self.get_task_dir(game, task_id))
            except Exception:
                has_custom_boto3 = False

        use_async_cfn = (
            bool(stack_names)
            and not has_custom_boto3
            and (setup_has_resources or (not cleanup_phase and self.has_cfn_templates(game, task_id)))
        )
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
                timeout_seconds=min(cleanup_phase.timeout_seconds, 180),
            )
        except Exception as exc:
            logger.warning("Cleanup runner raised for %s/%s: %s", game, task_id, exc)
            fallback_note = ""
            if stack_names:
                try:
                    fb = fire_delete_stacks_async(creds, stack_names, cfn_client=self.cfn_client)
                    fallback_note = f" {fb.get('note', '')}".rstrip()
                except Exception:
                    pass
            phase_state.mark_failed("CLEANUP_ERROR", "", count_attempts=False)
            return False, f"Cleanup encountered an error ({exc}).{fallback_note}"

        if result_code in (TestResult.OK, TestResult.NO_TESTS_COLLECTED):
            phase_state.mark_passed("", 0)
            return True, ""
        fallback_note = ""
        if stack_names:
            try:
                fb = fire_delete_stacks_async(creds, stack_names, cfn_client=self.cfn_client)
                fallback_note = f" {fb.get('note', '')}".rstrip()
            except Exception:
                pass
        phase_state.mark_failed(result_code.name, "", count_attempts=False)
        return False, f"Cleanup finished with {result_code.name}.{fallback_note}"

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

        # Reconcile HINT_USED# before finalizing marks so concurrent unlocks always halve marks.
        self.reconcile_hint_used(email=email, game=game, task_id=task_id, state=state)
        full_marks = int(manifest.marks or manifest.total_possible_points or 20)
        hint_used = bool(state.detailed_instruction_unlocked and manifest.has_detailed_instruction)
        max_allowed_marks = manifest.effective_marks(detailed_instruction_unlocked=hint_used)
        if state.total_points and state.total_points > max_allowed_marks:
            state.total_points = max_allowed_marks
            chk = state.get_phase_state("check")
            if chk and chk.points_earned > max_allowed_marks:
                chk.points_earned = max_allowed_marks

        sm = TaskStateMachine(manifest, state)
        ok, err = sm.complete_task()
        if not ok:
            raise ValueError(err or "Cannot complete task")
        self.task_repo.save(state)

        marks = int(state.total_points or max_allowed_marks)
        if hint_used and marks > max_allowed_marks:
            marks = max_allowed_marks
        try:
            self.passed_repo.record_pass_once(
                email=email,
                test_name=stateful_test_key(game, task_id),
                marks=marks,
                log_url=report_url,
                full_marks=full_marks,
                hint_used=hint_used,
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
            "full_marks": full_marks,
            "hint_used": hint_used,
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
        safe_game = validate_identifier(game, "game")
        safe_task_id = validate_identifier(task_id, "task_id")
        state = self.task_repo.get(email, safe_game, safe_task_id)
        cleanup_note = ""
        if state and creds is not None and state.status == TaskStatus.IN_PROGRESS:
            try:
                manifest = None
                try:
                    manifest = self.load_manifest(safe_game, safe_task_id)
                except Exception as exc:
                    logger.warning("Could not load manifest during skip for %s/%s: %s", safe_game, safe_task_id, exc)
                _, cleanup_note = self.run_cleanup(
                    email=email,
                    game=safe_game,
                    task_id=safe_task_id,
                    state=state,
                    manifest=manifest,
                    creds=creds,
                )
            except Exception as exc:
                logger.warning("Cleanup during skip failed for %s/%s: %s", safe_game, safe_task_id, exc)
                cleanup_note = f"Cleanup could not be triggered ({exc})."

        if not state:
            state = TaskState(
                email=email,
                game=safe_game,
                task_id=safe_task_id,
                npc="warrior",
                status=TaskStatus.IN_PROGRESS,
                current_phase_id=None,
            )
        if state.detailed_instruction_unlocked and hasattr(self.task_repo, "mark_hint_used"):
            self.task_repo.mark_hint_used(
                email, safe_game, safe_task_id, unlocked_at=state.detailed_instruction_unlocked_at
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
        safe_game = validate_identifier(game, "game")
        safe_task_id = validate_identifier(task_id, "task_id")
        state = self.task_repo.get(email, safe_game, safe_task_id)
        if not state:
            return False, ""
        cleanup_note = ""
        if creds is not None and state.status == TaskStatus.IN_PROGRESS:
            try:
                manifest = None
                try:
                    manifest = self.load_manifest(safe_game, safe_task_id)
                except Exception as exc:
                    logger.warning("Could not load manifest during reset for %s/%s: %s", safe_game, safe_task_id, exc)
                _, cleanup_note = self.run_cleanup(
                    email=email,
                    game=safe_game,
                    task_id=safe_task_id,
                    state=state,
                    manifest=manifest,
                    creds=creds,
                )
            except Exception as exc:
                logger.warning("Cleanup during reset failed for %s/%s: %s", safe_game, safe_task_id, exc)
                cleanup_note = f"Cleanup could not be triggered ({exc})."

        # Preserve incremented reset_count so immediate retry rotates stack suffix (-r2, -r3)
        # and never collides with a background DELETE_IN_PROGRESS / DELETE_FAILED stack.
        # Also keep detailed_instruction_unlocked sticky across reset so resetting cannot restore 100% marks.
        sticky_unlocked_at = (
            self.task_repo.get_hint_used_at(email, safe_game, safe_task_id)
            if hasattr(self.task_repo, "get_hint_used_at")
            else None
        )
        was_unlocked = bool(state.detailed_instruction_unlocked or sticky_unlocked_at)
        unlocked_at = state.detailed_instruction_unlocked_at or sticky_unlocked_at
        if was_unlocked and hasattr(self.task_repo, "mark_hint_used"):
            unlocked_at = self.task_repo.mark_hint_used(email, safe_game, safe_task_id, unlocked_at=unlocked_at)
        next_reset = int(state.reset_count or 0) + 1
        fresh_stub = TaskState(
            email=email,
            game=safe_game,
            task_id=safe_task_id,
            npc="warrior",
            mode=state.mode,
            status=TaskStatus.NOT_STARTED,
            current_phase_id=None,
            reset_count=next_reset,
            detailed_instruction_unlocked=was_unlocked,
            detailed_instruction_unlocked_at=unlocked_at,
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
