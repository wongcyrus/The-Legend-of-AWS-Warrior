"""Task manifest loader with AWS CloudFormation-appropriate phase timeouts."""
from dataclasses import dataclass
import json
import os
from typing import Any, Dict, List, Optional

from .phase_config import PhaseConfig

DEFAULT_PHASE_TIMEOUTS = {
    "setup": 300,
    "ready": 120,
    "answer": 300,
    "challenge": 120,
    "check": 120,
    "cleanup": 300,
}


@dataclass
class TaskManifest:
    """Complete task configuration loaded from manifest.json or auto-generated from test files."""

    task_id: str
    title: str
    description: str
    difficulty: str
    estimated_minutes: int
    phases: List[PhaseConfig]
    prerequisites: List[str]
    tags: List[str]
    hints: List[str]

    @classmethod
    def load(cls, game: str, task_id: str, *, game_source_repo: Any = None) -> "TaskManifest":
        from common.pytest_runner import get_test_base_path, get_tests

        get_tests(game, game_source_repo=game_source_repo)
        task_dir = os.path.join(get_test_base_path(game), game, task_id)
        manifest_path = os.path.join(task_dir, "manifest.json")
        if os.path.exists(manifest_path):
            with open(manifest_path, "r", encoding="utf-8") as fh:
                return cls.from_dict(json.load(fh))
        return cls._auto_generate(game, task_id)

    @classmethod
    def _auto_generate(cls, game: str, task_id: str) -> "TaskManifest":
        from common.pytest_runner import get_test_base_path

        task_dir = os.path.join(get_test_base_path(game), game, task_id)
        instruction_path = os.path.join(task_dir, "instruction.md")
        if not os.path.exists(instruction_path):
            raise FileNotFoundError(
                f"instruction.md is required but not found in {task_dir}."
            )
        with open(instruction_path, "r", encoding="utf-8") as fh:
            task_instruction = fh.read().strip()
        if not task_instruction:
            raise ValueError(f"instruction.md in {task_dir} is empty.")

        override_timeout = os.getenv("DEFAULT_PHASE_TIMEOUT_SECONDS")
        default_max_attempts = int(os.getenv("DEFAULT_PHASE_MAX_ATTEMPTS", "3"))

        phase_mapping = {
            "test_01_setup.py": ("setup", "Setup", "Deploy prerequisite AWS resources", 0),
            "test_02_ready.py": ("ready", "Ready", "Verify prerequisite AWS resources", 5),
            "test_03_answer.py": ("answer", "Answer", task_instruction, 0),
            "test_04_challenge.py": ("challenge", "Challenge", task_instruction, 15),
            "test_05_check.py": ("check", "Check", task_instruction, 20),
            "test_06_cleanup.py": ("cleanup", "Cleanup", "Clean up CloudFormation stacks", 0),
        }

        phases: List[PhaseConfig] = []
        for test_file, (phase_id, phase_name, description, points) in phase_mapping.items():
            test_path = os.path.join(task_dir, test_file)
            if os.path.exists(test_path):
                timeout_sec = (
                    int(override_timeout)
                    if override_timeout
                    else DEFAULT_PHASE_TIMEOUTS.get(phase_id, 120)
                )
                phases.append(
                    PhaseConfig(
                        id=phase_id,
                        name=phase_name,
                        description=description,
                        test_file=test_file,
                        required=(phase_id != "cleanup"),
                        auto_run=(phase_id == "cleanup"),
                        count_attempts=(phase_id in {"check", "challenge"}),
                        timeout_seconds=timeout_sec,
                        max_attempts=default_max_attempts,
                        points=points,
                    )
                )

        if not phases:
            raise FileNotFoundError(f"No test files found in {task_dir}")

        return cls(
            task_id=task_id,
            title=task_id.replace("_", " ").title(),
            description=task_instruction,
            difficulty="beginner",
            estimated_minutes=15,
            phases=phases,
            prerequisites=[],
            tags=["stateful", "aws", "cfn"],
            hints=[],
        )

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "TaskManifest":
        return cls(
            task_id=data["task_id"],
            title=data["title"],
            description=data["description"],
            difficulty=data.get("difficulty", "beginner"),
            estimated_minutes=int(data.get("estimated_minutes", 15)),
            phases=[PhaseConfig.from_dict(p) for p in data["phases"]],
            prerequisites=data.get("prerequisites", []),
            tags=data.get("tags", []),
            hints=data.get("hints", []),
        )

    def get_phase(self, phase_id: str) -> Optional[PhaseConfig]:
        return next((p for p in self.phases if p.id == phase_id), None)

    def get_next_phase(self, current_phase_id: str) -> Optional[PhaseConfig]:
        for idx, phase in enumerate(self.phases):
            if phase.id == current_phase_id:
                for nxt in self.phases[idx + 1 :]:
                    if nxt.required and not nxt.auto_run:
                        return nxt
                return None
        return None

    def get_first_phase(self) -> PhaseConfig:
        for phase in self.phases:
            if phase.required and not phase.auto_run:
                return phase
        return self.phases[0]

    @property
    def total_possible_points(self) -> int:
        return sum(p.points for p in self.phases if p.required and not p.auto_run)
