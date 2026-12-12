"""Task manifest loader with AWS CloudFormation-appropriate phase timeouts."""
from dataclasses import dataclass, field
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

DEFAULT_MARKS_BY_DIFFICULTY = {
    "beginner": 20,
    "intermediate": 40,
    "advanced": 60,
}


def _safe_nonneg_int(value: Any) -> int:
    try:
        return max(0, int(value or 0))
    except (TypeError, ValueError):
        return 0


def _resolve_marks(raw_marks: Any, difficulty: str) -> int:
    if isinstance(raw_marks, int) and not isinstance(raw_marks, bool) and raw_marks >= 2 and raw_marks % 2 == 0:
        return raw_marks
    return DEFAULT_MARKS_BY_DIFFICULTY.get(str(difficulty or "beginner").lower(), 20)


def _load_catalog_task_entry(task_dir: str, task_id: str) -> Dict[str, Any]:
    catalog_path = os.path.join(os.path.dirname(task_dir), "catalog.json")
    if not os.path.exists(catalog_path):
        return {}
    try:
        with open(catalog_path, "r", encoding="utf-8") as cfh:
            loaded = json.load(cfh)
    except (json.JSONDecodeError, OSError):
        return {}
    tasks = loaded.get("tasks") if isinstance(loaded, dict) else loaded
    if isinstance(tasks, list):
        for entry in tasks:
            if isinstance(entry, dict) and entry.get("task_id") == task_id:
                return entry
    elif isinstance(tasks, dict) and isinstance(tasks.get(task_id), dict):
        return tasks[task_id]
    return {}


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
    category: str = ""
    task_type: str = "create"
    services: List[str] = field(default_factory=list)
    skills: List[str] = field(default_factory=list)
    setup_seconds_estimate: int = 0
    check_seconds_estimate: int = 0
    check_fail_seconds_estimate: int = 0
    cleanup_seconds_estimate: int = 0
    provenance: Dict[str, Any] = field(default_factory=dict)
    marks: int = 20
    challenge_template: str = ""
    has_detailed_instruction: bool = False

    @classmethod
    def load(cls, game: str, task_id: str, *, game_source_repo: Any = None) -> "TaskManifest":
        from pathlib import Path
        from common.pytest_runner import get_test_base_path, get_tests, validate_identifier

        safe_game = validate_identifier(game, "game")
        safe_task_id = validate_identifier(task_id, "task_id")
        get_tests(safe_game, game_source_repo=game_source_repo)
        game_root = (Path(get_test_base_path(safe_game)) / safe_game).resolve()
        task_dir_path = (game_root / safe_task_id).resolve()
        if task_dir_path.parent != game_root:
            raise ValueError(f"Task directory escapes game root: {task_id!r}")
        task_dir = str(task_dir_path)
        manifest_path = os.path.join(task_dir, "manifest.json")
        if os.path.exists(manifest_path):
            with open(manifest_path, "r", encoding="utf-8") as fh:
                return cls.from_dict(json.load(fh))
        return cls._auto_generate(safe_game, safe_task_id)

    @classmethod
    def _auto_generate(cls, game: str, task_id: str) -> "TaskManifest":
        from pathlib import Path
        from common.pytest_runner import get_test_base_path, validate_identifier

        safe_game = validate_identifier(game, "game")
        safe_task_id = validate_identifier(task_id, "task_id")
        game_root = (Path(get_test_base_path(safe_game)) / safe_game).resolve()
        task_dir_path = (game_root / safe_task_id).resolve()
        if task_dir_path.parent != game_root:
            raise ValueError(f"Task directory escapes game root: {task_id!r}")
        task_dir = str(task_dir_path)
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

        meta: Dict[str, Any] = {}
        meta_path = os.path.join(task_dir, "metadata.json")
        if os.path.exists(meta_path):
            try:
                with open(meta_path, "r", encoding="utf-8") as mfh:
                    loaded = json.load(mfh)
                    if isinstance(loaded, dict):
                        meta = loaded
            except (json.JSONDecodeError, OSError):
                meta = {}
        catalog_entry = _load_catalog_task_entry(task_dir, task_id)
        if catalog_entry:
            merged = dict(catalog_entry)
            merged.update(meta)
            meta = merged

        difficulty = str(meta.get("difficulty") or "beginner").lower()
        marks = _resolve_marks(meta.get("marks"), difficulty)

        challenge_path = os.path.join(task_dir, "challenge.md")
        challenge_template = ""
        if os.path.exists(challenge_path):
            with open(challenge_path, "r", encoding="utf-8") as cfh:
                challenge_template = cfh.read().strip()
        has_detailed_instruction = bool(challenge_template)
        default_prompt = challenge_template if has_detailed_instruction else task_instruction

        phase_mapping = {
            "test_01_setup.py": ("setup", "Setup", "Deploy prerequisite AWS resources", 0),
            "test_02_ready.py": ("ready", "Ready", "Verify prerequisite AWS resources", 0),
            "test_03_answer.py": ("answer", "Answer", default_prompt, 0),
            "test_04_challenge.py": ("challenge", "Challenge", default_prompt, 0),
            "test_05_check.py": ("check", "Check", default_prompt, marks),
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
            title=str(meta.get("title") or task_id.replace("_", " ").title()),
            description=task_instruction,
            difficulty=difficulty,
            estimated_minutes=int(meta.get("estimated_minutes") or 15),
            phases=phases,
            prerequisites=list(meta.get("prerequisites") or []),
            tags=list(meta.get("tags") or ["stateful", "aws", "cfn"]),
            hints=list(meta.get("hints") or []),
            category=str(meta.get("category") or ""),
            task_type=str(meta.get("task_type") or "create").lower(),
            services=[str(s) for s in (meta.get("services") or []) if str(s).strip()],
            skills=[str(s) for s in (meta.get("skills") or []) if str(s).strip()],
            setup_seconds_estimate=_safe_nonneg_int(meta.get("setup_seconds_estimate")),
            check_seconds_estimate=_safe_nonneg_int(meta.get("check_seconds_estimate")),
            check_fail_seconds_estimate=_safe_nonneg_int(meta.get("check_fail_seconds_estimate")),
            cleanup_seconds_estimate=_safe_nonneg_int(meta.get("cleanup_seconds_estimate")),
            provenance=dict(meta.get("provenance") or {}),
            marks=marks,
            challenge_template=challenge_template,
            has_detailed_instruction=has_detailed_instruction,
        )

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "TaskManifest":
        difficulty = str(data.get("difficulty", "beginner")).lower()
        phases = [PhaseConfig.from_dict(p) for p in data["phases"]]
        check_phase = next((p for p in phases if p.id == "check"), None)
        raw_marks = data.get("marks")
        if raw_marks is None and check_phase and check_phase.points >= 2 and check_phase.points % 2 == 0:
            resolved_marks = check_phase.points
        else:
            resolved_marks = _resolve_marks(raw_marks, difficulty)
        challenge_template = str(data.get("challenge_template") or "").strip()
        has_detailed_instruction = bool(
            data.get("has_detailed_instruction") if "has_detailed_instruction" in data else challenge_template
        )
        return cls(
            task_id=data["task_id"],
            title=data["title"],
            description=data["description"],
            difficulty=difficulty,
            estimated_minutes=int(data.get("estimated_minutes", 15)),
            phases=phases,
            prerequisites=data.get("prerequisites", []),
            tags=data.get("tags", []),
            hints=data.get("hints", []),
            category=str(data.get("category") or ""),
            task_type=str(data.get("task_type") or "create").lower(),
            services=[str(s) for s in (data.get("services") or []) if str(s).strip()],
            skills=[str(s) for s in (data.get("skills") or []) if str(s).strip()],
            setup_seconds_estimate=_safe_nonneg_int(data.get("setup_seconds_estimate")),
            check_seconds_estimate=_safe_nonneg_int(data.get("check_seconds_estimate")),
            check_fail_seconds_estimate=_safe_nonneg_int(data.get("check_fail_seconds_estimate")),
            cleanup_seconds_estimate=_safe_nonneg_int(data.get("cleanup_seconds_estimate")),
            provenance=dict(data.get("provenance") or {}),
            marks=resolved_marks,
            challenge_template=challenge_template,
            has_detailed_instruction=has_detailed_instruction,
        )

    def expected_seconds_for_phase(self, phase_id: Optional[str]) -> int:
        if phase_id in {"setup", "ready"}:
            return self.setup_seconds_estimate
        if phase_id in {"challenge", "check"}:
            return self.check_seconds_estimate
        if phase_id == "cleanup":
            return self.cleanup_seconds_estimate
        return 0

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
    def default_prompt_template(self) -> str:
        """Return challenge.md template when present, otherwise instruction.md."""
        if self.has_detailed_instruction and self.challenge_template:
            return self.challenge_template
        return self.description

    def effective_marks(self, *, detailed_instruction_unlocked: bool = False) -> int:
        full = int(self.marks or self.total_possible_points or _resolve_marks(None, self.difficulty))
        if detailed_instruction_unlocked and self.has_detailed_instruction:
            return max(1, full // 2)
        return full

    @property
    def total_possible_points(self) -> int:
        return sum(p.points for p in self.phases if p.required and not p.auto_run)
