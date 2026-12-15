"""End-to-end mocked tests for WebSocket ingress handler and 2-turn command handler."""
import json
from pathlib import Path
from typing import Any, Dict, List

from auth.jwt_verify import AuthError
from common.aws_credentials import StudentAwsCredentials
from common.models.task_state import TaskState, TaskStatus
from common.services.task_service import TaskService
from common.status import TestResult
from game_command_handler.app import execute_game_command
from game_ws_handler.app import handle_event


def _make_token_verifier(mapping):
    def _verify(token: str) -> Dict[str, Any]:
        if token not in mapping:
            raise AuthError("Invalid token")
        return {"email": mapping[token], "groups": ["students"]}

    return _verify


class _MemoryThrottleRepo:
    def __init__(self, allow=True):
        self.allow = allow
        self.calls = []

    def claim_request(self, scope_key, **kwargs):
        self.calls.append((scope_key, kwargs))
        return self.allow


class _MemoryGuardRepo:
    def __init__(self, allow=True):
        self.allow = allow
        self.acquired = []
        self.released = []

    def acquire(self, scope_key, **kwargs):
        self.acquired.append((scope_key, kwargs))
        return self.allow

    def release(self, scope_key):
        self.released.append(scope_key)


def test_ws_handler_auth_throttle_guard_and_async_queue():
    pushed: List[Any] = []
    invoked: List[Any] = []

    def fake_send_ws(endpoint, cid, payload):
        pushed.append((endpoint, cid, payload))

    def fake_invoke(arn, payload):
        invoked.append((arn, payload))
        return "req-123"

    base_event = {
        "requestContext": {
            "routeKey": "$default",
            "connectionId": "conn-1",
            "domainName": "ws.example.com",
            "stage": "ws",
        },
        "body": json.dumps({"action": "talk", "token": "tok-valid", "game": "game01"}),
    }

    res = handle_event(
        base_event,
        token_verifier=_make_token_verifier({"tok-valid": "alice@example.com"}),
        throttle_repo=_MemoryThrottleRepo(True),
        guard_repo=_MemoryGuardRepo(True),
        invoker=fake_invoke,
        send_ws=fake_send_ws,
        command_function_arn="arn:aws:lambda:us-east-1:111111111111:function:cmd:live",
    )
    assert res["statusCode"] == 200
    assert json.loads(res["body"])["status"] == "QUEUED"
    assert len(invoked) == 1
    assert invoked[0][1]["email"] == "alice@example.com"
    assert "SecretAccessKey" not in json.dumps(invoked[0][1])

    # Guard conflict returns 409 and pushes inline error to WS connection.
    conflict = handle_event(
        base_event,
        token_verifier=_make_token_verifier({"tok-valid": "alice@example.com"}),
        throttle_repo=_MemoryThrottleRepo(True),
        guard_repo=_MemoryGuardRepo(False),
        invoker=fake_invoke,
        send_ws=fake_send_ws,
        command_function_arn="arn:aws:lambda:us-east-1:111111111111:function:cmd:live",
    )
    assert conflict["statusCode"] == 409
    assert pushed[-1][2]["data"]["status"] == "ERROR"


class _MemoryTaskRepo:
    def __init__(self):
        self.items: Dict[tuple[str, str], TaskState] = {}
        self.hints: Dict[tuple[str, str], str] = {}

    def get(self, email, game, task_id):
        return self.items.get((email, f"{game}#{task_id}"))

    def save(self, state: TaskState):
        self.items[(state.email, state.sk)] = state

    def delete(self, email, game, task_id):
        self.items.pop((email, f"{game}#{task_id}"), None)

    def list_by_game(self, email, game):
        return [v for (e, sk), v in self.items.items() if e == email and sk.startswith(f"{game}#")]

    def mark_hint_used(self, email, game, task_id, unlocked_at=None):
        ts = unlocked_at or "2026-12-12T00:00:00+00:00"
        self.hints[(email, f"{game}#{task_id}")] = ts
        return ts

    def get_hint_used_at(self, email, game, task_id):
        return self.hints.get((email, f"{game}#{task_id}"))


class _MemoryPassedRepo:
    def __init__(self):
        self.passes = []

    def record_pass_once(self, **kwargs):
        self.passes.append(kwargs)


class _MemoryFailedRepo:
    def __init__(self):
        self.failures = []

    def record_failure(self, **kwargs):
        self.failures.append(kwargs)


class _MemoryWalletRepo:
    is_configured = True

    def __init__(self):
        self.credits = []

    def credit_mission_mp(self, *, email: str, game: str, task_id: str, amount: int = 20) -> int:
        key = (email, game, task_id)
        if key in self.credits:
            return 0
        self.credits.append(key)
        return amount


class _MemoryGameSourceRepo:
    def get(self, _game: str):
        return None


class _MemoryAccountRepo:
    def __init__(self, creds: StudentAwsCredentials):
        self.creds = creds

    def get_credentials(self, email: str) -> StudentAwsCredentials:
        return self.creds


def test_two_turn_rpg_talk_setup_check_fail_then_pass(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))
    task_dir = tmp_path / "game01" / "tests" / "game01" / "101_vpc"
    task_dir.mkdir(parents=True)
    (task_dir / "session.json").write_text(json.dumps({"bucket_name": "b-{{student_id()}}"}), encoding="utf-8")
    (task_dir / "instruction.md").write_text("Create bucket {{bucket_name}}", encoding="utf-8")
    for fname in (
        "test_01_setup.py",
        "test_02_ready.py",
        "test_03_answer.py",
        "test_05_check.py",
        "test_06_cleanup.py",
    ):
        (task_dir / fname).write_text("def test_x(): pass\n", encoding="utf-8")

    # Configure fake TestRunner outcome per phase
    outcomes = {
        "setup": [(TestResult.OK, "")],
        "ready": [(TestResult.OK, "")],
        "check": [
            (TestResult.TESTS_FAILED, "https://s3/fail.html"),
            (TestResult.OK, ""),
        ],
        "cleanup": [(TestResult.OK, "")],
    }
    executed_phases = []

    class FakeRunner:
        def run_phase(self, *, phase_id, **_kwargs):
            executed_phases.append(phase_id)
            return outcomes[phase_id].pop(0)

    passed_repo = _MemoryPassedRepo()
    failed_repo = _MemoryFailedRepo()
    wallet_repo = _MemoryWalletRepo()
    svc = TaskService(
        task_repo=_MemoryTaskRepo(),
        game_source_repo=_MemoryGameSourceRepo(),
        passed_repo=passed_repo,
        failed_repo=failed_repo,
        wallet_repo=wallet_repo,
        test_runner=FakeRunner(),
    )
    creds = StudentAwsCredentials("alice@example.com", "123456789012", "AK", "SK", "TOK", "us-east-1")
    accts = _MemoryAccountRepo(creds)
    pushed: List[Any] = []

    def send_ws(_ep, _cid, payload):
        pushed.append(payload)

    # Turn 1: runs setup -> ready, skips answer, returns OK with instruction at check.
    turn1 = execute_game_command(
        action="talk",
        email="alice@example.com",
        game="game01",
        npc="warrior",
        endpoint="https://ws",
        connection_id="c1",
        task_service=svc,
        account_repo=accts,
        verify_creds_fn=lambda c: c,
        send_ws=send_ws,
    )
    assert turn1["status"] == "OK"
    assert turn1["current_phase"] == "check"
    assert turn1["filter"] == "stateful:game01:101_vpc"
    assert "Create bucket b-alice" in turn1["task_description"]
    assert executed_phases == ["setup", "ready"]  # answer NEVER run!

    # Turn 2a: check fails -> FAILED with report_url, setup stack remains intact.
    turn2_fail = execute_game_command(
        action="talk",
        email="alice@example.com",
        game="game01",
        npc="warrior",
        endpoint="https://ws",
        connection_id="c1",
        task_service=svc,
        account_repo=accts,
        verify_creds_fn=lambda c: c,
        send_ws=send_ws,
    )
    assert turn2_fail["status"] == "FAILED"
    assert turn2_fail["report_url"] == "https://s3/fail.html"
    assert len(failed_repo.failures) == 1
    assert executed_phases == ["setup", "ready", "check"]

    # Turn 2b: student fixes resource and retries -> check passes -> cleanup runs -> COMPLETED.
    turn2_pass = execute_game_command(
        action="talk",
        email="alice@example.com",
        game="game01",
        npc="warrior",
        endpoint="https://ws",
        connection_id="c1",
        task_service=svc,
        account_repo=accts,
        verify_creds_fn=lambda c: c,
        send_ws=send_ws,
    )
    assert turn2_pass["status"] == "COMPLETED"
    assert turn2_pass["mp_rewarded"] == 20
    assert executed_phases == ["setup", "ready", "check", "check", "cleanup"]
    assert len(passed_repo.passes) == 1
    assert passed_repo.passes[0]["test_name"] == "stateful:game01:101_vpc"
    assert wallet_repo.credits == [("alice@example.com", "game01", "101_vpc")]


def test_ws_handler_forwards_intent_and_start_talk_resumes_check_phase(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))
    invoked: List[Any] = []
    res = handle_event(
        {
            "requestContext": {
                "routeKey": "$default",
                "connectionId": "conn-1",
                "domainName": "ws.example.com",
                "stage": "ws",
            },
            "body": json.dumps({"action": "talk", "token": "tok-valid", "game": "game01", "intent": "start"}),
        },
        token_verifier=_make_token_verifier({"tok-valid": "alice@example.com"}),
        throttle_repo=_MemoryThrottleRepo(True),
        guard_repo=_MemoryGuardRepo(True),
        invoker=lambda arn, payload: invoked.append(payload) or "req-456",
        send_ws=lambda *_args: None,
        command_function_arn="arn:aws:lambda:us-east-1:111111111111:function:cmd:live",
    )
    assert res["statusCode"] == 200
    assert invoked[0]["intent"] == "start"

    task_dir = tmp_path / "game01" / "tests" / "game01" / "101_vpc"
    task_dir.mkdir(parents=True)
    (task_dir / "session.json").write_text(json.dumps({"bucket_name": "b-{{student_id()}}"}), encoding="utf-8")
    (task_dir / "instruction.md").write_text("Create bucket {{bucket_name}}", encoding="utf-8")
    for fname in ("test_01_setup.py", "test_02_ready.py", "test_03_answer.py", "test_05_check.py", "test_06_cleanup.py"):
        (task_dir / fname).write_text("def test_x(): pass\n", encoding="utf-8")

    class FailOnceRunner:
        def __init__(self):
            self.calls = []
        def run_phase(self, *, phase_id, **_kwargs):
            self.calls.append(phase_id)
            if phase_id == "check" and self.calls.count("check") == 1:
                return (TestResult.TESTS_FAILED, "https://s3/fail.html")
            return (TestResult.OK, "")

    runner = FailOnceRunner()
    svc = TaskService(
        task_repo=_MemoryTaskRepo(),
        game_source_repo=_MemoryGameSourceRepo(),
        passed_repo=_MemoryPassedRepo(),
        failed_repo=_MemoryFailedRepo(),
        test_runner=runner,
    )
    accts = _MemoryAccountRepo(StudentAwsCredentials("alice@example.com", "123456789012", "AK", "SK", "TOK", "us-east-1"))

    execute_game_command(action="talk", intent="start", email="alice@example.com", game="game01", npc="warrior",
                         endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
                         verify_creds_fn=lambda c: c, send_ws=lambda *_: None)
    failed_grade = execute_game_command(action="talk", intent="grade", email="alice@example.com", game="game01", npc="warrior",
                                        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
                                        verify_creds_fn=lambda c: c, send_ws=lambda *_: None)
    assert failed_grade["status"] == "FAILED"
    assert runner.calls == ["setup", "ready", "check"]

    resumed = execute_game_command(action="talk", intent="start", email="alice@example.com", game="game01", npc="warrior",
                                   endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
                                   verify_creds_fn=lambda c: c, send_ws=lambda *_: None)
    assert resumed["status"] == "OK"
    assert resumed["current_phase"] == "check"
    assert resumed["report_url"] == "https://s3/fail.html"
    assert "Create bucket b-alice" in resumed["task_description"]
    assert runner.calls == ["setup", "ready", "check"]  # check must NOT re-run on intent='start'!


def test_challenge_and_check_fail_rewinds_to_challenge_and_reruns_on_retry(tmp_path, monkeypatch):
    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))
    task_dir = tmp_path / "game01" / "tests" / "game01" / "003_lambda_dynamodb_debug"
    task_dir.mkdir(parents=True)
    (task_dir / "session.json").write_text(json.dumps({"table_name": "t-{{student_id()}}"}), encoding="utf-8")
    (task_dir / "instruction.md").write_text("Fix table {{table_name}}", encoding="utf-8")
    for fname in (
        "test_01_setup.py",
        "test_02_ready.py",
        "test_03_answer.py",
        "test_04_challenge.py",
        "test_05_check.py",
        "test_06_cleanup.py",
    ):
        (task_dir / fname).write_text("def test_x(): pass\n", encoding="utf-8")

    class DebugRetryRunner:
        def __init__(self):
            self.calls = []

        def run_phase(self, *, phase_id, **_kwargs):
            self.calls.append(phase_id)
            if phase_id == "check" and self.calls.count("check") == 1:
                return (TestResult.TESTS_FAILED, "https://s3/fail-check.html")
            return (TestResult.OK, "")

    runner = DebugRetryRunner()
    task_repo = _MemoryTaskRepo()
    passed_repo = _MemoryPassedRepo()
    svc = TaskService(
        task_repo=task_repo,
        game_source_repo=_MemoryGameSourceRepo(),
        passed_repo=passed_repo,
        failed_repo=_MemoryFailedRepo(),
        test_runner=runner,
    )
    accts = _MemoryAccountRepo(StudentAwsCredentials("alice@example.com", "123456789012", "AK", "SK", "TOK", "us-east-1"))

    turn1 = execute_game_command(
        action="talk", intent="start", email="alice@example.com", game="game01", npc="warrior",
        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
        verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    assert turn1["status"] == "OK"
    assert turn1["current_phase"] == "challenge"

    fail_try = execute_game_command(
        action="talk", intent="grade", email="alice@example.com", game="game01", npc="warrior",
        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
        verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    assert fail_try["status"] == "FAILED"
    assert fail_try["current_phase"] == "challenge"
    assert fail_try["report_url"] == "https://s3/fail-check.html"
    assert runner.calls == ["setup", "ready", "challenge", "check"]

    # Check-only scoring: ready and challenge award 0 points until check passes cleanly.
    mid_state = task_repo.get("alice@example.com", "game01", "003_lambda_dynamodb_debug")
    assert mid_state.total_points == 0

    resumed = execute_game_command(
        action="talk", intent="start", email="alice@example.com", game="game01", npc="warrior",
        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
        verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    assert resumed["status"] == "OK"
    assert resumed["current_phase"] == "challenge"
    assert resumed["report_url"] == "https://s3/fail-check.html"

    # Retrying after fix must re-execute challenge then check and award check-only marks (20).
    pass_try = execute_game_command(
        action="talk", intent="grade", email="alice@example.com", game="game01", npc="warrior",
        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
        verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    assert pass_try["status"] == "COMPLETED"
    assert pass_try["points_earned"] == 20  # check-only marks (ready=0, challenge=0, check=20)
    assert runner.calls == ["setup", "ready", "challenge", "check", "challenge", "check", "cleanup"]


def test_db_backed_npc_id_lock_skip_reset_and_13_guide_wrap(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))
    from common.services.task_service import KNOWN_GUIDE_NPCS

    tasks_root = tmp_path / "game01" / "tests" / "game01"
    for idx in range(1, 16):
        tdir = tasks_root / f"{idx:03d}_task"
        tdir.mkdir(parents=True)
        (tdir / "session.json").write_text("{}", encoding="utf-8")
        (tdir / "instruction.md").write_text(f"Task {idx}", encoding="utf-8")
        for fname in ("test_01_setup.py", "test_05_check.py"):
            (tdir / fname).write_text("def test_x(): pass\n", encoding="utf-8")

    class AlwaysOkRunner:
        def run_phase(self, **_kwargs):
            return (TestResult.OK, "")

    task_repo = _MemoryTaskRepo()
    svc = TaskService(
        task_repo=task_repo,
        game_source_repo=_MemoryGameSourceRepo(),
        passed_repo=_MemoryPassedRepo(),
        failed_repo=_MemoryFailedRepo(),
        test_runner=AlwaysOkRunner(),
    )
    accts = _MemoryAccountRepo(StudentAwsCredentials("alice@example.com", "123456789012", "AK", "SK", "TOK", "us-east-1"))

    # Start task 1 via real guide ID and complete it
    t1 = execute_game_command(
        action="talk", intent="start", email="alice@example.com", game="game01", npc=KNOWN_GUIDE_NPCS[0],
        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
        verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    assert t1["status"] == "OK"
    assert t1["npc"] == KNOWN_GUIDE_NPCS[0]
    assert t1["task_id"] == "001_task"

    done1 = execute_game_command(
        action="talk", intent="grade", email="alice@example.com", game="game01", npc=KNOWN_GUIDE_NPCS[0],
        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
        verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    assert done1["status"] == "COMPLETED"
    assert done1["visited_npcs"] == [KNOWN_GUIDE_NPCS[0]]

    # Camping the same NPC for Task 2 must be blocked server-side with NPC_VISITED
    camp = execute_game_command(
        action="talk", intent="start", email="alice@example.com", game="game01", npc=KNOWN_GUIDE_NPCS[0],
        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
        verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    assert camp["status"] == "NPC_VISITED"
    assert camp["npc"] == KNOWN_GUIDE_NPCS[0]
    assert camp["visited_npcs"] == [KNOWN_GUIDE_NPCS[0]]
    assert task_repo.get("alice@example.com", "game01", "002_task") is None

    # Status also returns visited_npcs
    st = execute_game_command(
        action="status", email="alice@example.com", game="game01", npc="warrior",
        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
        verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    assert st["status"] == "NOT_STARTED"
    assert st["visited_npcs"] == [KNOWN_GUIDE_NPCS[0]]

    # Visiting a second guide starts Task 2, and skipping it still locks that guide
    t2 = execute_game_command(
        action="talk", intent="start", email="alice@example.com", game="game01", npc=KNOWN_GUIDE_NPCS[1],
        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
        verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    assert t2["status"] == "OK"
    assert t2["task_id"] == "002_task"

    skipped = execute_game_command(
        action="skip", email="alice@example.com", game="game01", npc="warrior",
        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
        verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    assert skipped["status"] == "OK"
    assert set(skipped["visited_npcs"]) == {KNOWN_GUIDE_NPCS[0], KNOWN_GUIDE_NPCS[1]}

    # Visiting guides 3..13 wraps visited_npcs cleanly back to []
    for idx in range(2, 13):
        execute_game_command(
            action="talk", intent="start", email="alice@example.com", game="game01", npc=KNOWN_GUIDE_NPCS[idx],
            endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
            verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
        )
        res_n = execute_game_command(
            action="talk", intent="grade", email="alice@example.com", game="game01", npc=KNOWN_GUIDE_NPCS[idx],
            endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
            verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
        )
    assert res_n["visited_npcs"] == []

    # After wrap-around, the first guide can issue Task 14
    t14 = execute_game_command(
        action="talk", intent="start", email="alice@example.com", game="game01", npc=KNOWN_GUIDE_NPCS[0],
        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
        verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    assert t14["status"] == "OK"
    assert t14["task_id"] == "014_task"

    # Reset-all clears visited_npcs
    reset_res = execute_game_command(
        action="reset-all", email="alice@example.com", game="game01", npc="warrior",
        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
        verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    assert reset_res["status"] == "RESET_ALL"
    assert reset_res["visited_npcs"] == []
    assert reset_res["visited_npc_cooldowns"] == {}


def test_npc_30_minute_cooldown_locks_then_expires_automatically(tmp_path: Path, monkeypatch):
    from datetime import datetime, timedelta, timezone
    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))
    from common.services.task_service import KNOWN_GUIDE_NPCS

    tasks_root = tmp_path / "game01" / "tests" / "game01"
    for idx in (1, 2, 3):
        tdir = tasks_root / f"{idx:03d}_task"
        tdir.mkdir(parents=True)
        (tdir / "session.json").write_text("{}", encoding="utf-8")
        (tdir / "instruction.md").write_text(f"Task {idx}", encoding="utf-8")
        for fname in ("test_01_setup.py", "test_05_check.py"):
            (tdir / fname).write_text("def test_x(): pass\n", encoding="utf-8")

    class AlwaysOkRunner:
        def run_phase(self, **_kwargs):
            return (TestResult.OK, "")

    task_repo = _MemoryTaskRepo()
    svc = TaskService(
        task_repo=task_repo,
        game_source_repo=_MemoryGameSourceRepo(),
        passed_repo=_MemoryPassedRepo(),
        failed_repo=_MemoryFailedRepo(),
        test_runner=AlwaysOkRunner(),
    )
    accts = _MemoryAccountRepo(StudentAwsCredentials("alice@example.com", "123456789012", "AK", "SK", "TOK", "us-east-1"))

    # Seed Task 1 completed 5 minutes ago by guide 0 -> still within 30m cooldown
    five_min_ago = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
    task_repo.save(
        TaskState(
            email="alice@example.com",
            game="game01",
            task_id="001_task",
            npc=KNOWN_GUIDE_NPCS[0],
            status=TaskStatus.COMPLETED,
            current_phase_id=None,
            completed_at=five_min_ago,
        )
    )
    blocked = execute_game_command(
        action="talk", intent="start", email="alice@example.com", game="game01", npc=KNOWN_GUIDE_NPCS[0],
        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
        verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    assert blocked["status"] == "NPC_VISITED"
    assert 1400 <= blocked["cooldown_remaining_seconds"] <= 1550
    assert "cooldown remaining" in blocked["message"]
    assert KNOWN_GUIDE_NPCS[0] in blocked["visited_npc_cooldowns"]

    # Age Task 1 completion to 31 minutes ago -> cooldown expired, same guide can issue Task 2
    thirty_one_min_ago = (datetime.now(timezone.utc) - timedelta(minutes=31)).isoformat()
    st1 = task_repo.get("alice@example.com", "game01", "001_task")
    st1.completed_at = thirty_one_min_ago
    task_repo.save(st1)

    st_status = execute_game_command(
        action="status", email="alice@example.com", game="game01", npc="warrior",
        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
        verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    assert st_status["visited_npcs"] == []
    assert st_status["visited_npc_cooldowns"] == {}

    allowed = execute_game_command(
        action="talk", intent="start", email="alice@example.com", game="game01", npc=KNOWN_GUIDE_NPCS[0],
        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
        verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    assert allowed["status"] == "OK"
    assert allowed["task_id"] == "002_task"


def test_run_cleanup_uses_pytest_for_create_tasks_and_async_cfn_for_modify_tasks(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))

    # 1. Create task: setup.cfn.yaml has empty Resources: {} -> must run test_06_cleanup.py
    create_dir = tmp_path / "game01" / "tests" / "game01" / "001_create_sqs"
    create_dir.mkdir(parents=True)
    (create_dir / "session.json").write_text(json.dumps({"queue_name": "q-{{random_name()}}"}), encoding="utf-8")
    (create_dir / "instruction.md").write_text("Create queue", encoding="utf-8")
    (create_dir / "setup.cfn.yaml").write_text("AWSTemplateFormatVersion: '2010-09-09'\nResources: {}\n", encoding="utf-8")
    (create_dir / "answer.cfn.yaml").write_text("AWSTemplateFormatVersion: '2010-09-09'\nResources:\n  Q:\n    Type: AWS::SQS::Queue\n", encoding="utf-8")
    for fname in ("test_01_setup.py", "test_05_check.py", "test_06_cleanup.py"):
        (create_dir / fname).write_text("def test_x(): pass\n", encoding="utf-8")

    # 2. Modify task: setup.cfn.yaml has real resource -> must fire async DeleteStack instead of pytest cleanup
    modify_dir = tmp_path / "game01" / "tests" / "game01" / "002_modify_sqs"
    modify_dir.mkdir(parents=True)
    (modify_dir / "session.json").write_text(json.dumps({"queue_name": "q-{{random_name()}}"}), encoding="utf-8")
    (modify_dir / "instruction.md").write_text("Modify queue", encoding="utf-8")
    (modify_dir / "setup.cfn.yaml").write_text("AWSTemplateFormatVersion: '2010-09-09'\nResources:\n  Q:\n    Type: AWS::SQS::Queue\n", encoding="utf-8")
    (modify_dir / "answer.cfn.yaml").write_text("AWSTemplateFormatVersion: '2010-09-09'\nResources:\n  Q:\n    Type: AWS::SQS::Queue\n", encoding="utf-8")
    for fname in ("test_01_setup.py", "test_05_check.py", "test_06_cleanup.py"):
        (modify_dir / fname).write_text("def test_x(): pass\n", encoding="utf-8")

    class RecordingRunner:
        def __init__(self):
            self.calls = []
        def run_phase(self, *, task_id, phase_id, **_kwargs):
            self.calls.append((task_id, phase_id))
            return (TestResult.OK, "")

    class StubCfn:
        def __init__(self):
            self.deleted = []
        def describe_stacks(self, StackName):
            return {"Stacks": [{"StackStatus": "CREATE_COMPLETE"}]}
        def delete_stack(self, StackName):
            self.deleted.append(StackName)

    runner = RecordingRunner()
    cfn = StubCfn()
    svc = TaskService(
        task_repo=_MemoryTaskRepo(),
        game_source_repo=_MemoryGameSourceRepo(),
        passed_repo=_MemoryPassedRepo(),
        failed_repo=_MemoryFailedRepo(),
        test_runner=runner,
        cfn_client=cfn,
    )
    accts = _MemoryAccountRepo(StudentAwsCredentials("alice@example.com", "123456789012", "AK", "SK", "TOK", "us-east-1"))
    creds = accts.get_credentials("alice@example.com")

    st_create, m_create = svc.start_task(email="alice@example.com", game="game01", task_id="001_create_sqs", npc="warrior", creds=creds)
    ok_c, _ = svc.run_cleanup(email="alice@example.com", game="game01", task_id="001_create_sqs", state=st_create, manifest=m_create, creds=creds)
    assert ok_c is True
    assert ("001_create_sqs", "cleanup") in runner.calls
    assert cfn.deleted == []

    st_mod, m_mod = svc.start_task(email="alice@example.com", game="game01", task_id="002_modify_sqs", npc="warrior", creds=creds)
    ok_m, note_m = svc.run_cleanup(email="alice@example.com", game="game01", task_id="002_modify_sqs", state=st_mod, manifest=m_mod, creds=creds)
    assert ok_m is True
    assert ("002_modify_sqs", "cleanup") not in runner.calls
    assert set(cfn.deleted) == {st_mod.session_data["answer_stack_name"], st_mod.session_data["stack_name"]}
    assert "deleting temporary stack" in note_m


def test_final_task_completion_returns_all_completed_and_total_tasks(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))
    from common.services.task_service import KNOWN_GUIDE_NPCS

    tasks_root = tmp_path / "sample" / "tests" / "sample"
    for idx in (1, 2):
        tdir = tasks_root / f"{idx:03d}_task"
        tdir.mkdir(parents=True)
        (tdir / "session.json").write_text("{}", encoding="utf-8")
        (tdir / "instruction.md").write_text(f"Task {idx}", encoding="utf-8")
        for fname in ("test_01_setup.py", "test_05_check.py"):
            (tdir / fname).write_text("def test_x(): pass\n", encoding="utf-8")

    class AlwaysOkRunner:
        def run_phase(self, **_kwargs):
            return (TestResult.OK, "")

    svc = TaskService(
        task_repo=_MemoryTaskRepo(),
        game_source_repo=_MemoryGameSourceRepo(),
        passed_repo=_MemoryPassedRepo(),
        failed_repo=_MemoryFailedRepo(),
        test_runner=AlwaysOkRunner(),
    )
    accts = _MemoryAccountRepo(StudentAwsCredentials("alice@example.com", "123456789012", "AK", "SK", "TOK", "us-east-1"))

    execute_game_command(
        action="talk", intent="start", email="alice@example.com", game="sample", npc=KNOWN_GUIDE_NPCS[0],
        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
        verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    mid = execute_game_command(
        action="talk", intent="grade", email="alice@example.com", game="sample", npc=KNOWN_GUIDE_NPCS[0],
        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
        verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    assert mid["total_tasks"] == 2
    assert mid["all_completed"] is False

    execute_game_command(
        action="talk", intent="start", email="alice@example.com", game="sample", npc=KNOWN_GUIDE_NPCS[1],
        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
        verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    final = execute_game_command(
        action="talk", intent="grade", email="alice@example.com", game="sample", npc=KNOWN_GUIDE_NPCS[1],
        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
        verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    assert final["total_tasks"] == 2
    assert final["all_completed"] is True
    assert "all tasks in this lab pack" in final["message"].lower()

    st = execute_game_command(
        action="status", email="alice@example.com", game="sample", npc="warrior",
        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
        verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    assert st["status"] == "COMPLETED"
    assert st["total_tasks"] == 2
    assert st["all_completed"] is True


def test_challenge_vs_detailed_guide_zero_leakage_sticky_reset_and_half_marks(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))
    task_dir = tmp_path / "sample" / "tests" / "sample" / "003_lambda_debug"
    task_dir.mkdir(parents=True)
    (task_dir / "session.json").write_text(json.dumps({"fn_name": "writer-{{random_suffix}}"}), encoding="utf-8")
    (task_dir / "challenge.md").write_text("# Challenge\nFix Lambda `{{fn_name}}`.\n", encoding="utf-8")
    (task_dir / "instruction.md").write_text(
        "# Detailed Guide\nSECRET_STEP_BY_STEP: open Console and fix `TABLE_NAME` on `{{fn_name}}`.\n",
        encoding="utf-8",
    )
    (task_dir / "metadata.json").write_text(
        json.dumps({"title": "Lambda Debug", "difficulty": "intermediate", "marks": 40}),
        encoding="utf-8",
    )
    for fname in ("test_01_setup.py", "test_05_check.py", "test_06_cleanup.py"):
        (task_dir / fname).write_text("def test_ok(): pass\n", encoding="utf-8")

    # 1. WS ingress accepts unlock_instruction WITHOUT taking an execution guard lease
    guard = _MemoryGuardRepo(allow=False)  # Would block if guard were required!
    invoked: List[Any] = []
    ws_res = handle_event(
        {
            "requestContext": {
                "routeKey": "$default",
                "connectionId": "conn-u",
                "domainName": "ws.example.com",
                "stage": "ws",
            },
            "body": json.dumps({"action": "unlock_instruction", "token": "tok-valid", "game": "sample"}),
        },
        token_verifier=_make_token_verifier({"tok-valid": "alice@example.com"}),
        throttle_repo=_MemoryThrottleRepo(True),
        guard_repo=guard,
        invoker=lambda arn, payload: (invoked.append((arn, payload)), "req-u")[1],
        send_ws=lambda *_: None,
        command_function_arn="arn:aws:lambda:us-east-1:111111111111:function:cmd:live",
    )
    assert ws_res["statusCode"] == 200
    assert guard.acquired == []
    assert invoked[0][1]["action"] == "unlock_instruction"

    # 2. Talk Turn 1 returns ONLY challenge.md (zero leakage of instruction.md)
    class AlwaysOkRunner:
        def run_phase(self, **_kwargs):
            return (TestResult.OK, "https://s3/pass.html")

    task_repo = _MemoryTaskRepo()
    passed_repo = _MemoryPassedRepo()
    wallet_repo = _MemoryWalletRepo()
    svc = TaskService(
        task_repo=task_repo,
        game_source_repo=_MemoryGameSourceRepo(),
        passed_repo=passed_repo,
        failed_repo=_MemoryFailedRepo(),
        wallet_repo=wallet_repo,
        test_runner=AlwaysOkRunner(),
    )
    accts = _MemoryAccountRepo(StudentAwsCredentials("alice@example.com", "123456789012", "AK", "SK", "TOK", "us-east-1"))

    turn1 = execute_game_command(
        action="talk", intent="start", email="alice@example.com", game="sample", npc="warrior",
        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
        verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    assert turn1["status"] == "OK"
    assert turn1["has_detailed_instruction"] is True
    assert turn1["detailed_instruction_unlocked"] is False
    assert turn1["full_marks"] == 40
    assert turn1["current_max_marks"] == 40
    assert "Fix Lambda `writer-" in turn1["instruction"]
    assert turn1["challenge_text"] == turn1["instruction"]
    assert turn1["detailed_instruction_text"] == ""
    assert "SECRET_STEP_BY_STEP" not in json.dumps(turn1)

    # Status while locked must also never leak instruction.md
    st_locked = execute_game_command(
        action="status", email="alice@example.com", game="sample", npc="warrior",
        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
        verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    assert st_locked["detailed_instruction_unlocked"] is False
    assert st_locked["detailed_instruction_text"] == ""
    assert "SECRET_STEP_BY_STEP" not in json.dumps(st_locked)

    # 3. Unlock Detailed Guide -> returns rendered instruction.md and halves max marks (40 -> 20)
    unlocked = execute_game_command(
        action="unlock_instruction", email="alice@example.com", game="sample", npc="warrior",
        task_id="003_lambda_debug", endpoint="https://ws", connection_id="c1",
        task_service=svc, account_repo=accts, verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    assert unlocked["status"] == "OK"
    assert unlocked["detailed_instruction_unlocked"] is True
    assert unlocked["full_marks"] == 40
    assert unlocked["current_max_marks"] == 20
    assert "SECRET_STEP_BY_STEP" in unlocked["detailed_instruction_text"]
    assert "Fix Lambda `writer-" in unlocked["challenge_text"]

    # 4. Single-task reset CANNOT restore 100% marks (sticky anti-cheat!)
    execute_game_command(
        action="reset", email="alice@example.com", game="sample", npc="warrior",
        task_id="003_lambda_debug", endpoint="https://ws", connection_id="c1",
        task_service=svc, account_repo=accts, verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    restarted = execute_game_command(
        action="talk", intent="start", email="alice@example.com", game="sample", npc="warrior",
        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
        verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    assert restarted["detailed_instruction_unlocked"] is True
    assert restarted["current_max_marks"] == 20
    assert "SECRET_STEP_BY_STEP" in restarted["detailed_instruction_text"]

    # 5. Passing check awards 50% marks (20/40) + HintUsed=True, while keeping full +20 MP RPG reward!
    passed = execute_game_command(
        action="talk", intent="grade", email="alice@example.com", game="sample", npc="warrior",
        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
        verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    assert passed["status"] == "COMPLETED"
    assert passed["points_earned"] == 20
    assert passed["full_marks"] == 40
    assert passed["hint_used"] is True
    assert passed["mp_rewarded"] == 20
    assert passed_repo.passes[-1]["marks"] == 20
    assert passed_repo.passes[-1]["full_marks"] == 40
    assert passed_repo.passes[-1]["hint_used"] is True


def test_ws_handler_ping_returns_pong_without_db_or_async_invoke():
    class _FailIfCalled:
        def __getattr__(self, name: str):
            raise AssertionError(f"ping must not touch {name}")

    resp = handle_event(
        {
            "requestContext": {
                "routeKey": "$default",
                "connectionId": "conn-ping-1",
                "domainName": "example.execute-api.us-east-1.amazonaws.com",
                "stage": "ws",
            },
            "body": json.dumps({"action": "ping"}),
        },
        token_verifier=lambda _t: (_ for _ in ()).throw(AssertionError("ping must not verify token")),
        throttle_repo=_FailIfCalled(),
        guard_repo=_FailIfCalled(),
        config_repo=_FailIfCalled(),
        invoker=lambda *_a, **_kw: (_ for _ in ()).throw(AssertionError("ping must not invoke command Lambda")),
        send_ws=lambda *_a, **_kw: (_ for _ in ()).throw(AssertionError("ping must not call Management API")),
    )
    assert resp["statusCode"] == 200
    assert json.loads(resp["body"]) == {"status": "PONG"}
