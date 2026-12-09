"""Phase configuration model for stateful AWS tasks."""
from dataclasses import dataclass
from typing import Any, Dict


@dataclass
class PhaseConfig:
    """Configuration for a single phase in a stateful AWS task."""

    id: str
    name: str
    description: str
    test_file: str
    required: bool = True
    auto_run: bool = False
    count_attempts: bool = True
    timeout_seconds: int = 120
    max_attempts: int = 3
    points: int = 0

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "PhaseConfig":
        return cls(
            id=data["id"],
            name=data["name"],
            description=data.get("description", ""),
            test_file=data["test_file"],
            required=data.get("required", True),
            auto_run=data.get("auto_run", False),
            count_attempts=data.get("count_attempts", True),
            timeout_seconds=int(data.get("timeout_seconds", 120)),
            max_attempts=int(data.get("max_attempts", 3)),
            points=int(data.get("points", 0)),
        )

    def to_dict(self) -> Dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "description": self.description,
            "test_file": self.test_file,
            "required": self.required,
            "auto_run": self.auto_run,
            "count_attempts": self.count_attempts,
            "timeout_seconds": self.timeout_seconds,
            "max_attempts": self.max_attempts,
            "points": self.points,
        }
