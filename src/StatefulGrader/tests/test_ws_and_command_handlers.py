"""End-to-end mocked tests for WebSocket ingress handler and 2-turn command handler."""
import json
from pathlib import Path
from typing import Any, Dict, List

from common.aws_credentials import StudentAwsCredentials
from common.models.task_state import TaskState, TaskStatus
from common.services.task_service import TaskService
from common.status import TestResult
from game_command_handler.app import execute_game_command
from game_ws_handler.app import handle_event


class _MemoryKeyRepo:
    def __init__(self, mapping):
        self.mapping = mapping

    def get_email(self, key: str) -> str:
        if key not in self.mapping:
            raise ValueError("Invalid API key")
        return self.mapping[key]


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
        "body": json.dumps({"action": "talk", "apiKey": "k-valid", "game": "game01"}),
    }

    res = handle_event(
        base_event,
        api_key_repo=_MemoryKeyRepo({"k-valid": "alice@example.com"}),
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
        api_key_repo=_MemoryKeyRepo({"k-valid": "alice@example.com"}),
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

    def get(self, email, game, task_id):
        return self.items.get((email, f"{game}#{task_id}"))

    def save(self, state: TaskState):
        self.items[(state.email, state.sk)] = state

    def delete(self, email, game, task_id):
        self.items.pop((email, f"{game}#{task_id}"), None)

    def list_by_game(self, email, game):
        return [v for (e, sk), v in self.items.items() if e == email and sk.startswith(f"{game}#")]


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
            "body": json.dumps({"action": "talk", "apiKey": "k-valid", "game": "game01", "intent": "start"}),
        },
        api_key_repo=_MemoryKeyRepo({"k-valid": "alice@example.com"}),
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

    # Points for challenge must be rewound until both challenge and check pass cleanly (leaving only ready=5).
    mid_state = task_repo.get("alice@example.com", "game01", "003_lambda_dynamodb_debug")
    assert mid_state.total_points == 5

    resumed = execute_game_command(
        action="talk", intent="start", email="alice@example.com", game="game01", npc="warrior",
        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
        verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    assert resumed["status"] == "OK"
    assert resumed["current_phase"] == "challenge"
    assert resumed["report_url"] == "https://s3/fail-check.html"

    # Retrying after fix must re-execute challenge then check without double-counting points.
    pass_try = execute_game_command(
        action="talk", intent="grade", email="alice@example.com", game="game01", npc="warrior",
        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=accts,
        verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    assert pass_try["status"] == "COMPLETED"
    assert pass_try["points_earned"] == 40  # ready(5) + challenge(15) + check(20)
    assert runner.calls == ["setup", "ready", "challenge", "check", "challenge", "check", "cleanup"]
