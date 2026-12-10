"""Tests for TaskManifest, TaskState, and TaskStateMachine."""
from pathlib import Path

from common.models.task_manifest import TaskManifest
from common.models.task_state import PhaseStatus, TaskState, TaskStatus
from common.state_machine.task_state_machine import TaskStateMachine
from common.status import TestResult


class _EmptySourceRepo:
    def get(self, _game: str):
        return None


def test_task_manifest_autogenerate_and_aws_timeouts(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))
    task_dir = tmp_path / "game01" / "tests" / "game01" / "101_vpc"
    task_dir.mkdir(parents=True)
    (task_dir / "instruction.md").write_text("Create {{vpc_cidr}} VPC", encoding="utf-8")
    for fname in (
        "test_01_setup.py",
        "test_02_ready.py",
        "test_03_answer.py",
        "test_05_check.py",
        "test_06_cleanup.py",
    ):
        (task_dir / fname).write_text("def test_ok(): pass\n", encoding="utf-8")

    manifest = TaskManifest.load("game01", "101_vpc", game_source_repo=_EmptySourceRepo())
    by_id = {p.id: p for p in manifest.phases}
    assert by_id["setup"].timeout_seconds == 300
    assert by_id["cleanup"].timeout_seconds == 300
    assert by_id["cleanup"].auto_run is True
    assert by_id["cleanup"].required is False
    assert by_id["check"].timeout_seconds == 120
    assert manifest.total_possible_points == 25


def test_task_state_machine_enforces_prerequisites_and_filters_secrets():
    state = TaskState(
        email="student@example.com",
        game="game01",
        task_id="101_vpc",
        npc="warrior",
        status=TaskStatus.NOT_STARTED,
        current_phase_id=None,
        session_data={"vpc_cidr": "10.0.0.0/16", "$secret_key": "never-persist"},
    )
    serialized = state.to_dict()
    assert "$secret_key" not in serialized["session_data"]
    assert serialized["session_data"]["vpc_cidr"] == "10.0.0.0/16"

    from common.models.phase_config import PhaseConfig

    manifest = TaskManifest(
        task_id="101_vpc",
        title="VPC",
        description="desc",
        difficulty="beginner",
        estimated_minutes=10,
        phases=[
            PhaseConfig(id="setup", name="Setup", description="s", test_file="test_01_setup.py", points=0),
            PhaseConfig(id="check", name="Check", description="c", test_file="test_05_check.py", points=20),
            PhaseConfig(
                id="cleanup",
                name="Cleanup",
                description="cl",
                test_file="test_06_cleanup.py",
                required=False,
                auto_run=True,
            ),
        ],
        prerequisites=[],
        tags=[],
        hints=[],
    )
    sm = TaskStateMachine(manifest, state)
    assert sm.start_task() == (True, None)
    assert state.current_phase_id == "setup"

    # Cannot jump ahead to check before setup passes.
    assert sm.can_execute_phase("check")[0] is False

    assert sm.execute_phase("setup", TestResult.OK, "") == (True, None)
    assert state.current_phase_id == "check"

    assert sm.execute_phase("check", TestResult.TESTS_FAILED, "https://report") == (
        False,
        "Tests failed: TESTS_FAILED",
    )
    assert state.get_phase_state("check").status == PhaseStatus.FAILED

    assert sm.execute_phase("check", TestResult.OK, "") == (True, None)
    assert state.current_phase_id is None
    assert sm.complete_task() == (True, None)
    assert state.status == TaskStatus.COMPLETED
    assert state.total_points == 20


def test_task_manifest_loads_metadata_json_with_provenance(tmp_path: Path, monkeypatch):
    import json

    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))
    task_dir = tmp_path / "game01" / "tests" / "game01" / "188_efs_debug"
    task_dir.mkdir(parents=True)
    (task_dir / "instruction.md").write_text("# EFS Mount Target Debug\nFix SG.\n", encoding="utf-8")
    (task_dir / "test_01_setup.py").write_text("def test_setup(): pass\n", encoding="utf-8")
    (task_dir / "test_05_check.py").write_text("def test_check(): pass\n", encoding="utf-8")
    (task_dir / "metadata.json").write_text(
        json.dumps(
            {
                "task_id": "188_efs_debug",
                "title": "EFS Mount Target Debug",
                "category": "Storage",
                "task_type": "debug",
                "difficulty": "intermediate",
                "estimated_minutes": 25,
                "setup_seconds_estimate": 60,
                "services": ["efs", "ec2", "vpc"],
                "skills": ["EFS security groups"],
                "tags": ["debug", "efs", "intermediate"],
                "provenance": {"setup_seconds_estimate": "live_pytest_junit"},
            }
        ),
        encoding="utf-8",
    )

    manifest = TaskManifest.load("game01", "188_efs_debug", game_source_repo=_EmptySourceRepo())
    assert manifest.title == "EFS Mount Target Debug"
    assert manifest.category == "Storage"
    assert manifest.task_type == "debug"
    assert manifest.difficulty == "intermediate"
    assert manifest.estimated_minutes == 25
    assert manifest.setup_seconds_estimate == 60
    assert manifest.services == ["efs", "ec2", "vpc"]
    assert manifest.skills == ["EFS security groups"]
    assert manifest.provenance["setup_seconds_estimate"] == "live_pytest_junit"
