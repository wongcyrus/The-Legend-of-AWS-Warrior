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
    assert by_id["ready"].points == 0
    assert by_id["check"].points == 20
    assert manifest.marks == 20
    assert manifest.has_detailed_instruction is False
    assert manifest.total_possible_points == 20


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


def test_task_manifest_challenge_md_and_difficulty_marks(tmp_path: Path, monkeypatch):
    import json

    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))
    task_dir = tmp_path / "game01" / "tests" / "game01" / "201_adv_vpc"
    task_dir.mkdir(parents=True)
    (task_dir / "challenge.md").write_text("# Challenge\nBuild {{vpc_cidr}}.\n", encoding="utf-8")
    (task_dir / "instruction.md").write_text("# Detailed Guide\nStep 1: click Console.\n", encoding="utf-8")
    (task_dir / "metadata.json").write_text(
        json.dumps({"title": "Advanced VPC", "difficulty": "advanced", "marks": 60}),
        encoding="utf-8",
    )
    for fname in ("test_01_setup.py", "test_02_ready.py", "test_04_challenge.py", "test_05_check.py"):
        (task_dir / fname).write_text("def test_ok(): pass\n", encoding="utf-8")

    manifest = TaskManifest.load("game01", "201_adv_vpc", game_source_repo=_EmptySourceRepo())
    by_id = {p.id: p for p in manifest.phases}
    assert by_id["setup"].points == 0
    assert by_id["ready"].points == 0
    assert by_id["challenge"].points == 0
    assert by_id["check"].points == 60
    assert manifest.marks == 60
    assert manifest.has_detailed_instruction is True
    assert manifest.default_prompt_template.startswith("# Challenge")
    assert manifest.effective_marks(detailed_instruction_unlocked=False) == 60
    assert manifest.effective_marks(detailed_instruction_unlocked=True) == 30

    # Difficulty fallback when marks absent (intermediate -> 40)
    inter_dir = tmp_path / "game01" / "tests" / "game01" / "202_inter_sqs"
    inter_dir.mkdir(parents=True)
    (inter_dir / "instruction.md").write_text("Create queue.\n", encoding="utf-8")
    (inter_dir / "metadata.json").write_text(json.dumps({"difficulty": "intermediate"}), encoding="utf-8")
    (inter_dir / "test_05_check.py").write_text("def test_ok(): pass\n", encoding="utf-8")
    m_inter = TaskManifest.load("game01", "202_inter_sqs", game_source_repo=_EmptySourceRepo())
    assert m_inter.marks == 40
    assert m_inter.has_detailed_instruction is False
    assert m_inter.effective_marks(detailed_instruction_unlocked=True) == 40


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
                "check_seconds_estimate": 35,
                "check_fail_seconds_estimate": 33,
                "cleanup_seconds_estimate": 72,
                "services": ["efs", "ec2", "vpc"],
                "skills": ["EFS security groups"],
                "tags": ["debug", "efs", "intermediate"],
                "provenance": {
                    "setup_seconds_estimate": "live_pytest_junit",
                    "check_seconds_estimate": "live_pytest_junit",
                    "check_fail_seconds_estimate": "live_pytest_junit",
                    "cleanup_seconds_estimate": "live_pytest_junit",
                },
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
    assert manifest.check_seconds_estimate == 35
    assert manifest.check_fail_seconds_estimate == 33
    assert manifest.cleanup_seconds_estimate == 72
    assert manifest.expected_seconds_for_phase("setup") == 60
    assert manifest.expected_seconds_for_phase("ready") == 60
    assert manifest.expected_seconds_for_phase("challenge") == 35
    assert manifest.expected_seconds_for_phase("check") == 35
    assert manifest.expected_seconds_for_phase("cleanup") == 72
    assert manifest.expected_seconds_for_phase(None) == 0
    assert manifest.services == ["efs", "ec2", "vpc"]
    assert manifest.skills == ["EFS security groups"]
    assert manifest.provenance["setup_seconds_estimate"] == "live_pytest_junit"
    assert manifest.provenance["cleanup_seconds_estimate"] == "live_pytest_junit"


def test_task_manifest_falls_back_to_catalog_json_and_emits_running_estimates(tmp_path: Path, monkeypatch):
    import json
    from game_command_handler.app import _base_payload, _phase_estimate_fields

    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))
    game_dir = tmp_path / "game01" / "tests" / "game01"
    task_dir = game_dir / "209_s3_events"
    task_dir.mkdir(parents=True)
    (task_dir / "instruction.md").write_text("# S3 Events\nFix trigger.\n", encoding="utf-8")
    (task_dir / "test_01_setup.py").write_text("def test_setup(): pass\n", encoding="utf-8")
    (task_dir / "test_05_check.py").write_text("def test_check(): pass\n", encoding="utf-8")
    (task_dir / "test_06_cleanup.py").write_text("def test_cleanup(): pass\n", encoding="utf-8")
    (game_dir / "catalog.json").write_text(
        json.dumps(
            {
                "tasks": [
                    {
                        "task_id": "209_s3_events",
                        "title": "S3 Events",
                        "setup_seconds_estimate": 32,
                        "check_seconds_estimate": 17,
                        "check_fail_seconds_estimate": 18,
                        "cleanup_seconds_estimate": 17,
                    }
                ]
            }
        ),
        encoding="utf-8",
    )

    manifest = TaskManifest.load("game01", "209_s3_events", game_source_repo=_EmptySourceRepo())
    assert manifest.setup_seconds_estimate == 32
    assert manifest.check_seconds_estimate == 17
    assert manifest.check_fail_seconds_estimate == 18
    assert manifest.cleanup_seconds_estimate == 17

    state = TaskState(
        email="student@example.com",
        game="game01",
        task_id="209_s3_events",
        npc="village:Elder",
        current_phase_id="setup",
        status=TaskStatus.IN_PROGRESS,
    )
    setup_running = _base_payload(state, manifest, status="RUNNING", message="Deploying...")
    assert setup_running["expected_seconds"] == 32
    assert setup_running["setup_seconds_estimate"] == 32
    assert setup_running["check_seconds_estimate"] == 17
    assert setup_running["check_fail_seconds_estimate"] == 18
    assert setup_running["cleanup_seconds_estimate"] == 17

    state.current_phase_id = "check"
    check_running = _base_payload(state, manifest, status="RUNNING", message="Checking...")
    assert check_running["expected_seconds"] == 17

    cleanup_running = _base_payload(
        state, manifest, status="RUNNING", message="Cleaning up...", phase_override="cleanup"
    )
    assert cleanup_running["current_phase"] == "cleanup"
    assert cleanup_running["expected_seconds"] == 17

    fields = _phase_estimate_fields(manifest, phase_id="cleanup", include_expected=True)
    assert fields == {
        "setup_seconds_estimate": 32,
        "check_seconds_estimate": 17,
        "check_fail_seconds_estimate": 18,
        "cleanup_seconds_estimate": 17,
        "expected_seconds": 17,
    }


def test_exercise_mode_allows_unlimited_retries_for_all_v2_guide_npcs_and_exam_mode_enforces_cap(monkeypatch):
    from common.models.phase_config import PhaseConfig
    import game_command_handler.app as cmd_app

    manifest = TaskManifest(
        task_id="001_sqs_queue_basic",
        title="Create SQS",
        description="desc",
        difficulty="beginner",
        estimated_minutes=10,
        phases=[
            PhaseConfig(id="setup", name="Setup", description="s", test_file="test_01_setup.py", points=0, count_attempts=False),
            PhaseConfig(id="check", name="Check", description="c", test_file="test_05_check.py", points=20, max_attempts=3),
        ],
        prerequisites=[],
        tags=[],
        hints=[],
    )

    # 1. Exercise mode with V2 guide NPC ("dungeon:Vault scholar") must never lock out after 3 failures.
    ex_state = TaskState(
        email="student1-dev@example.org",
        game="sample",
        task_id="001_sqs_queue_basic",
        npc="dungeon:Vault scholar",
        mode="exercise",
        status=TaskStatus.IN_PROGRESS,
        current_phase_id="check",
    )
    ex_state.get_or_create_phase_state("setup").mark_passed("", 0)
    # Even if a legacy DynamoDB row already accumulated attempts=3, exercise mode must still allow check.
    ex_check = ex_state.get_or_create_phase_state("check")
    ex_check.attempts = 3
    ex_sm = TaskStateMachine(manifest, ex_state)
    for _ in range(5):
        assert ex_sm.can_execute_phase("check") == (True, None)
        ok, _ = ex_sm.execute_phase("check", TestResult.TESTS_FAILED, "https://s3/fail.html")
        assert ok is False
    assert ex_sm.execute_phase("check", TestResult.OK, "https://s3/pass.html") == (True, None)
    assert ex_state.current_phase_id is None

    # 2. Exam mode still enforces max_attempts=3.
    exam_state = TaskState(
        email="student1-dev@example.org",
        game="sample",
        task_id="001_sqs_queue_basic",
        npc="dungeon:Vault scholar",
        mode="exam",
        status=TaskStatus.IN_PROGRESS,
        current_phase_id="check",
    )
    exam_state.get_or_create_phase_state("setup").mark_passed("", 0)
    exam_sm = TaskStateMachine(manifest, exam_state)
    for _ in range(3):
        ok, _ = exam_sm.execute_phase("check", TestResult.TESTS_FAILED, "https://s3/fail.html")
        assert ok is False
    can_exec, err = exam_sm.can_execute_phase("check")
    assert can_exec is False
    assert "Maximum attempts (3)" in (err or "")

    # 3. Deterministic ValueError in execute_game_command_step returns ERROR payload instead of raising for durable retry.
    monkeypatch.setattr(
        cmd_app,
        "execute_game_command_with_control",
        lambda **_kw: (_ for _ in ()).throw(ValueError("Maximum attempts (3) reached for phase 'check'")),
    )
    step_out = cmd_app.execute_game_command_step({"action": "talk", "email": "student@example.com"})(None)
    assert step_out == {
        "done": True,
        "payload": {"status": "ERROR", "message": "Maximum attempts (3) reached for phase 'check'"},
    }
