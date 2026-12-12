"""Task state machine for managing stateful AWS game phase transitions."""
import logging
from typing import Optional, Tuple

from common.models.task_state import PhaseStatus, TaskStatus
from common.status import TestResult

logger = logging.getLogger(__name__)


class StateTransitionError(Exception):
    """Raised when an invalid state transition is attempted."""


class TaskStateMachine:
    """Manages task phase ordering, prerequisites, and completion rules."""

    def __init__(self, manifest, state) -> None:
        self.manifest = manifest
        self.state = state

    def _counts_attempts(self, phase) -> bool:
        if not phase.count_attempts:
            return False
        if getattr(self.state, "mode", "exercise") == "exam":
            return True
        return getattr(self.state, "npc", "") not in {
            "warrior",
            "doom",
            "hkzero",
            "accessible-exercise",
        }

    def start_task(self) -> Tuple[bool, Optional[str]]:
        if self.state.status != TaskStatus.NOT_STARTED:
            return False, "Task already started"
        self.state.status = TaskStatus.IN_PROGRESS
        first_phase = self.manifest.get_first_phase()
        self.state.current_phase_id = first_phase.id
        return True, None

    def can_execute_phase(self, phase_id: str) -> Tuple[bool, Optional[str]]:
        phase = self.manifest.get_phase(phase_id)
        if not phase:
            return False, f"Phase '{phase_id}' not found in manifest"
        if self.state.status != TaskStatus.IN_PROGRESS:
            return False, f"Task status is {self.state.status.value}, expected IN_PROGRESS"
        if self.state.current_phase_id != phase_id:
            return (
                False,
                f"Current phase is '{self.state.current_phase_id}', cannot execute '{phase_id}'",
            )
        phase_state = self.state.get_phase_state(phase_id)
        if phase_state and phase_state.status == PhaseStatus.PASSED:
            return False, f"Phase '{phase_id}' already passed"
        if self._counts_attempts(phase) and phase_state and phase_state.attempts >= phase.max_attempts:
            return False, f"Maximum attempts ({phase.max_attempts}) reached for phase '{phase_id}'"
        for prior in self.manifest.phases:
            if prior.id == phase_id:
                break
            if prior.required:
                prior_state = self.state.get_phase_state(prior.id)
                if not prior_state or prior_state.status != PhaseStatus.PASSED:
                    return False, f"Must complete phase '{prior.id}' first"
        return True, None

    def execute_phase(
        self, phase_id: str, test_result: TestResult, report_url: str
    ) -> Tuple[bool, Optional[str]]:
        can_exec, err = self.can_execute_phase(phase_id)
        if not can_exec:
            return False, err

        phase = self.manifest.get_phase(phase_id)
        phase_state = self.state.get_or_create_phase_state(phase_id)

        if test_result in (TestResult.OK, TestResult.NO_TESTS_COLLECTED):
            if test_result == TestResult.OK:
                if phase.id == "check":
                    if hasattr(self.manifest, "effective_marks"):
                        points = self.manifest.effective_marks(
                            detailed_instruction_unlocked=bool(
                                getattr(self.state, "detailed_instruction_unlocked", False)
                            )
                        )
                    else:
                        points = phase.points
                else:
                    points = 0
                phase_state.mark_passed(report_url, points)
                self.state.total_points += points
            else:
                phase_state.mark_passed(report_url, 0)

            next_phase = self.manifest.get_next_phase(phase_id)
            self.state.current_phase_id = next_phase.id if next_phase else None
            return True, None

        phase_state.mark_failed(
            test_result.name,
            report_url,
            count_attempts=self._counts_attempts(phase),
        )
        return False, f"Tests failed: {test_result.name}"

    def can_complete_task(self) -> Tuple[bool, Optional[str]]:
        if self.state.status == TaskStatus.COMPLETED:
            return False, "Task already completed"
        for phase in self.manifest.phases:
            if phase.required and not phase.auto_run:
                phase_state = self.state.get_phase_state(phase.id)
                if not phase_state or phase_state.status != PhaseStatus.PASSED:
                    return False, f"Phase '{phase.id}' not completed"
        return True, None

    def complete_task(self) -> Tuple[bool, Optional[str]]:
        can_complete, err = self.can_complete_task()
        if not can_complete:
            return False, err
        self.state.mark_completed()
        return True, None
