"""Task state persistence models."""
from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
from typing import TYPE_CHECKING, Any, Dict, Optional

if TYPE_CHECKING:
    from .task_manifest import TaskManifest


class TaskStatus(Enum):
    NOT_STARTED = "not_started"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
    ABANDONED = "abandoned"


class PhaseStatus(Enum):
    PENDING = "pending"
    RUNNING = "running"
    PASSED = "passed"
    FAILED = "failed"


@dataclass
class PhaseState:
    phase_id: str
    status: PhaseStatus
    attempts: int = 0
    passed_at: Optional[str] = None
    last_attempt_at: Optional[str] = None
    test_result: Optional[str] = None
    report_url: Optional[str] = None
    points_earned: int = 0

    def mark_passed(self, report_url: str, points: int) -> None:
        self.status = PhaseStatus.PASSED
        self.test_result = "OK"
        self.report_url = report_url
        self.points_earned = points
        now = datetime.now(timezone.utc).isoformat()
        self.passed_at = now
        self.last_attempt_at = now

    def mark_failed(self, test_result: str, report_url: str, count_attempts: bool = True) -> None:
        self.status = PhaseStatus.FAILED
        if count_attempts:
            self.attempts += 1
        self.test_result = test_result
        self.report_url = report_url
        self.last_attempt_at = datetime.now(timezone.utc).isoformat()

    def to_dict(self) -> Dict[str, Any]:
        return {
            "phase_id": self.phase_id,
            "status": self.status.value,
            "attempts": self.attempts,
            "passed_at": self.passed_at,
            "last_attempt_at": self.last_attempt_at,
            "test_result": self.test_result,
            "report_url": self.report_url,
            "points_earned": self.points_earned,
        }

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "PhaseState":
        return cls(
            phase_id=data["phase_id"],
            status=PhaseStatus(data["status"]),
            attempts=int(data.get("attempts", 0)),
            passed_at=data.get("passed_at"),
            last_attempt_at=data.get("last_attempt_at"),
            test_result=data.get("test_result"),
            report_url=data.get("report_url"),
            points_earned=int(data.get("points_earned", 0)),
        )


@dataclass
class TaskState:
    email: str
    game: str
    task_id: str
    npc: str
    status: TaskStatus
    current_phase_id: Optional[str]
    mode: str = "exercise"
    phase_states: Dict[str, PhaseState] = field(default_factory=dict)
    session_data: Dict[str, Any] = field(default_factory=dict)
    total_points: int = 0
    skipped: bool = False
    reset_count: int = 0
    detailed_instruction_unlocked: bool = False
    detailed_instruction_unlocked_at: Optional[str] = None
    created_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    completed_at: Optional[str] = None

    @property
    def pk(self) -> str:
        return self.email

    @property
    def sk(self) -> str:
        return f"{self.game}#{self.task_id}"

    def get_phase_state(self, phase_id: str) -> Optional[PhaseState]:
        return self.phase_states.get(phase_id)

    def get_or_create_phase_state(self, phase_id: str) -> PhaseState:
        if phase_id not in self.phase_states:
            self.phase_states[phase_id] = PhaseState(phase_id, PhaseStatus.PENDING)
        return self.phase_states[phase_id]

    def calculate_progress(self, manifest: "TaskManifest") -> float:
        required_phases = [p for p in manifest.phases if p.required and not p.auto_run]
        if not required_phases:
            return 1.0
        passed = sum(
            1
            for p in required_phases
            if self.phase_states.get(p.id) and self.phase_states[p.id].status == PhaseStatus.PASSED
        )
        return passed / len(required_phases)

    def mark_completed(self) -> None:
        self.status = TaskStatus.COMPLETED
        now = datetime.now(timezone.utc).isoformat()
        self.completed_at = now
        self.updated_at = now

    def to_dict(self) -> Dict[str, Any]:
        return {
            "email": self.email,
            "gameTask": self.sk,
            "game": self.game,
            "task_id": self.task_id,
            "npc": self.npc,
            "mode": self.mode,
            "status": self.status.value,
            "current_phase_id": self.current_phase_id,
            "phase_states": {k: v.to_dict() for k, v in self.phase_states.items()},
            # Store only non-secret session parameters in DynamoDB.
            "session_data": {
                str(k): v for k, v in self.session_data.items() if not str(k).startswith("$secret")
            },
            "total_points": self.total_points,
            "skipped": self.skipped,
            "reset_count": self.reset_count,
            "detailed_instruction_unlocked": bool(self.detailed_instruction_unlocked),
            "detailed_instruction_unlocked_at": self.detailed_instruction_unlocked_at,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
            "completed_at": self.completed_at,
        }

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "TaskState":
        return cls(
            email=data["email"],
            game=data["game"],
            task_id=data["task_id"],
            npc=data.get("npc", "warrior"),
            mode=data.get("mode", "exercise"),
            status=TaskStatus(data["status"]),
            current_phase_id=data.get("current_phase_id"),
            phase_states={
                k: PhaseState.from_dict(v) for k, v in data.get("phase_states", {}).items()
            },
            session_data=dict(data.get("session_data", {})),
            total_points=int(data.get("total_points", 0)),
            skipped=bool(data.get("skipped", False)),
            reset_count=int(data.get("reset_count", 0)),
            detailed_instruction_unlocked=bool(data.get("detailed_instruction_unlocked", False)),
            detailed_instruction_unlocked_at=data.get("detailed_instruction_unlocked_at"),
            created_at=data["created_at"],
            updated_at=data["updated_at"],
            completed_at=data.get("completed_at"),
        )
