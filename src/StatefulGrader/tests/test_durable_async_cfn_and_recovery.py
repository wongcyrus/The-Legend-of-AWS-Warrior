"""Tests for durable async CFN setup, fire-and-forget cleanup, reset rotation, and deadlock recovery."""
import json
from pathlib import Path
import time
from typing import Any, Dict, List

from botocore.exceptions import ClientError
import pytest

from common.aws_credentials import StudentAwsCredentials
from common.models.task_state import TaskState, TaskStatus
from common.services.task_service import TaskService
from common.status import TestResult
from game_command_handler import app as cmd_app
from game_ws_handler.app import handle_event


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
        self.passes: List[Dict[str, Any]] = []

    def record_pass_once(self, **kwargs):
        self.passes.append(kwargs)


class _MemoryFailedRepo:
    def __init__(self):
        self.failures: List[Dict[str, Any]] = []

    def record_failure(self, **kwargs):
        self.failures.append(kwargs)


class _MemoryGameSourceRepo:
    def get(self, _game: str):
        return None


class _MemoryAccountRepo:
    def __init__(self, creds: StudentAwsCredentials):
        self.creds = creds

    def get_credentials(self, _email: str) -> StudentAwsCredentials:
        return self.creds


class _FakeCfnClient:
    """Stateful fake CloudFormation client with scripted status transitions."""

    def __init__(self, status_sequences: Dict[str, List[str | None]], events: Dict[str, List[Dict[str, Any]]] | None = None):
        self.status_sequences = {k: list(v) for k, v in status_sequences.items()}
        self.events = events or {}
        self.created: List[Dict[str, Any]] = []
        self.deleted: List[str] = []

    def _current_status(self, stack_name: str) -> str | None:
        seq = self.status_sequences.get(stack_name)
        if not seq:
            return None
        if len(seq) > 1:
            return seq.pop(0)
        return seq[0]

    def describe_stacks(self, StackName: str):
        st = self._current_status(StackName)
        if st is None:
            raise ClientError(
                {"Error": {"Code": "ValidationError", "Message": f"Stack with id {StackName} does not exist"}},
                "DescribeStacks",
            )
        return {"Stacks": [{"StackName": StackName, "StackStatus": st}]}

    def describe_stack_events(self, StackName: str):
        return {"StackEvents": self.events.get(StackName, [])}

    def create_stack(self, **kwargs):
        self.created.append(kwargs)
        name = kwargs["StackName"]
        if name not in self.status_sequences:
            self.status_sequences[name] = ["CREATE_IN_PROGRESS", "CREATE_COMPLETE"]
        return {"StackId": f"arn:aws:cloudformation:us-east-1:123456789012:stack/{name}/1"}

    def delete_stack(self, StackName: str):
        self.deleted.append(StackName)
        if StackName in self.status_sequences and self.status_sequences[StackName][-1] == "ROLLBACK_COMPLETE":
            self.status_sequences[StackName] = ["DELETE_IN_PROGRESS", None]
        return {}


def _create_cfn_task(tmp_path: Path, game: str = "sample", task_id: str = "101_rds") -> Path:
    task_dir = tmp_path / game / "tests" / game / task_id
    task_dir.mkdir(parents=True)
    (task_dir / "session.json").write_text(
        json.dumps(
            {
                "stack_name": "aws-game-{{student_id()}}-101-setup",
                "answer_stack_name": "aws-game-{{student_id()}}-101-answer",
                "db_name": "db-{{random_number(100, 999)}}",
            }
        ),
        encoding="utf-8",
    )
    (task_dir / "instruction.md").write_text("Configure database {{db_name}}", encoding="utf-8")
    (task_dir / "setup.cfn.yaml").write_text(
        "AWSTemplateFormatVersion: '2010-09-09'\nResources:\n  Q:\n    Type: AWS::SQS::Queue\n",
        encoding="utf-8",
    )
    (task_dir / "answer.cfn.yaml").write_text(
        "AWSTemplateFormatVersion: '2010-09-09'\nResources:\n  Q2:\n    Type: AWS::SQS::Queue\n",
        encoding="utf-8",
    )
    for fname in ("test_01_setup.py", "test_02_ready.py", "test_03_answer.py", "test_05_check.py", "test_06_cleanup.py"):
        (task_dir / fname).write_text("def test_ok(): pass\n", encoding="utf-8")
    return task_dir


def test_durable_async_setup_polls_without_blocking_and_cleans_up_fire_and_forget(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))
    _create_cfn_task(tmp_path)

    setup_stack = "aws-game-alice-101-setup"
    answer_stack = "aws-game-alice-101-answer"
    fake_cfn = _FakeCfnClient(
        status_sequences={
            # First describe in start_setup_stack_async -> absent (triggers create_stack),
            # then poll 1 -> CREATE_IN_PROGRESS, poll 2 -> CREATE_COMPLETE,
            # then fire_delete_stacks_async -> CREATE_COMPLETE (triggers delete_stack once!)
            setup_stack: [None, "CREATE_IN_PROGRESS", "CREATE_COMPLETE", "CREATE_COMPLETE"],
            answer_stack: ["CREATE_COMPLETE"],
        },
        events={
            setup_stack: [
                {
                    "ResourceType": "AWS::SQS::Queue",
                    "LogicalResourceId": "Q",
                    "ResourceStatus": "CREATE_IN_PROGRESS",
                }
            ]
        },
    )
    ran_phases: List[str] = []

    class FakeRunner:
        def run_phase(self, *, phase_id, **_kwargs):
            ran_phases.append(phase_id)
            return TestResult.OK, ""

    task_repo = _MemoryTaskRepo()
    passed_repo = _MemoryPassedRepo()
    svc = TaskService(
        task_repo=task_repo,
        game_source_repo=_MemoryGameSourceRepo(),
        passed_repo=passed_repo,
        failed_repo=_MemoryFailedRepo(),
        test_runner=FakeRunner(),
        cfn_client=fake_cfn,
    )
    creds = StudentAwsCredentials("alice@example.com", "123456789012", "AK", "SK", "TOK", "us-east-1")
    accts = _MemoryAccountRepo(creds)
    pushed: List[Dict[str, Any]] = []

    def send_ws(_ep, _cid, payload):
        pushed.append(payload)

    # Step 1: start_setup_stack_async fires create_stack and returns wait handle immediately (no pytest setup sleep!)
    ctrl = cmd_app.execute_game_command_with_control(
        action="talk",
        email="alice@example.com",
        game="sample",
        npc="warrior",
        endpoint="https://ws",
        connection_id="c1",
        allow_async_cfn_wait=True,
        task_service=svc,
        account_repo=accts,
        verify_creds_fn=lambda c: c,
        send_ws=send_ws,
    )
    assert ctrl["done"] is False
    assert ctrl["wait"]["stack_name"] == setup_stack
    assert len(fake_cfn.created) == 1
    assert ran_phases == []  # Never ran blocking test_01_setup.py!

    # Poll 1: still CREATE_IN_PROGRESS -> streams live event over WS, returns done=False for next context.wait()
    poll1 = cmd_app.poll_async_cfn_setup(
        action="talk",
        email="alice@example.com",
        game="sample",
        endpoint="https://ws",
        connection_id="c1",
        request_id="r1",
        wait_info=ctrl["wait"],
        task_service=svc,
        account_repo=accts,
        verify_creds_fn=lambda c: c,
        send_ws=send_ws,
    )
    assert poll1["done"] is False
    assert any("CREATE_IN_PROGRESS" in str(m["data"].get("message", "")) for m in pushed)

    # Poll 2: CREATE_COMPLETE -> runs ready, skips answer, returns OK at check!
    poll2 = cmd_app.poll_async_cfn_setup(
        action="talk",
        email="alice@example.com",
        game="sample",
        endpoint="https://ws",
        connection_id="c1",
        request_id="r1",
        wait_info=poll1["wait"],
        task_service=svc,
        account_repo=accts,
        verify_creds_fn=lambda c: c,
        send_ws=send_ws,
    )
    assert poll2["done"] is True
    assert poll2["payload"]["status"] == "OK"
    assert poll2["payload"]["current_phase"] == "check"
    assert ran_phases == ["ready"]

    # Turn 2: check passes -> fires async delete_stack on BOTH answer & setup without waiting -> COMPLETED + marks!
    turn2 = cmd_app.execute_game_command_with_control(
        action="talk",
        email="alice@example.com",
        game="sample",
        npc="warrior",
        endpoint="https://ws",
        connection_id="c1",
        allow_async_cfn_wait=True,
        task_service=svc,
        account_repo=accts,
        verify_creds_fn=lambda c: c,
        send_ws=send_ws,
    )
    assert turn2["done"] is True
    assert turn2["payload"]["status"] == "COMPLETED"
    assert fake_cfn.deleted == [answer_stack, setup_stack]
    assert "background" in turn2["payload"]["message"].lower()
    assert len(passed_repo.passes) == 1
    assert ran_phases == ["ready", "check"]  # Never ran blocking test_06_cleanup.py!


def test_cleanup_delete_failed_never_blocks_marks_or_skip_and_reset_rotates_stack_suffix(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))
    _create_cfn_task(tmp_path)

    setup_stack = "aws-game-bob-101-setup"
    fake_cfn = _FakeCfnClient(
        status_sequences={setup_stack: ["DELETE_FAILED"]},
        events={
            setup_stack: [
                {
                    "ResourceType": "AWS::S3::Bucket",
                    "LogicalResourceId": "DataBucket",
                    "ResourceStatus": "DELETE_FAILED",
                    "ResourceStatusReason": "The bucket you tried to delete is not empty",
                }
            ]
        },
    )

    class AlwaysFailRunner:
        def run_phase(self, *, phase_id, **_kwargs):
            return TestResult.TESTS_FAILED, "https://s3/fail.html"

    task_repo = _MemoryTaskRepo()
    passed_repo = _MemoryPassedRepo()
    svc = TaskService(
        task_repo=task_repo,
        game_source_repo=_MemoryGameSourceRepo(),
        passed_repo=passed_repo,
        failed_repo=_MemoryFailedRepo(),
        test_runner=AlwaysFailRunner(),
        cfn_client=fake_cfn,
    )
    creds = StudentAwsCredentials("bob@example.com", "123456789012", "AK", "SK", "TOK", "us-east-1")
    accts = _MemoryAccountRepo(creds)

    # Start task -> stack_name attempt 1
    st1, _ = svc.start_task(email="bob@example.com", game="sample", task_id="101_rds", npc="warrior", creds=creds)
    assert st1.session_data["stack_name"] == setup_stack

    # Reset even while old stack is DELETE_FAILED -> never blocks, increments reset_count -> next start rotates -r2!
    reset_res = cmd_app.execute_game_command(
        action="reset",
        email="bob@example.com",
        game="sample",
        npc="warrior",
        endpoint="https://ws",
        connection_id="c1",
        task_id="101_rds",
        task_service=svc,
        account_repo=accts,
        verify_creds_fn=lambda c: c,
        send_ws=lambda *_a: None,
    )
    assert reset_res["status"] == "RESET"
    assert "DELETE_FAILED" in reset_res["message"]
    assert "not empty" in reset_res["message"]

    st2, _ = svc.start_task(email="bob@example.com", game="sample", task_id="101_rds", npc="warrior", creds=creds)
    assert st2.session_data["stack_name"].endswith("-r2")
    assert st2.session_data["answer_stack_name"].endswith("-r2")

    # Skip even when load_manifest raises -> NEVER blocks skipping!
    def broken_manifest(*_args, **_kwargs):
        raise FileNotFoundError("removed from zip")

    monkeypatch.setattr(svc, "load_manifest", broken_manifest)
    skipped_state, _note = svc.skip_task(email="bob@example.com", game="sample", task_id="101_rds", creds=creds)
    assert skipped_state.status == TaskStatus.COMPLETED
    assert skipped_state.skipped is True


def test_playground_unlimited_retries_and_retrying_skipped_task(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))
    task_dir = tmp_path / "sample" / "tests" / "sample" / "101_sqs"
    task_dir.mkdir(parents=True)
    (task_dir / "session.json").write_text(json.dumps({"q": "q-{{student_id()}}"}), encoding="utf-8")
    (task_dir / "instruction.md").write_text("Create {{q}}", encoding="utf-8")
    for fname in ("test_01_setup.py", "test_02_ready.py", "test_03_answer.py", "test_05_check.py", "test_06_cleanup.py"):
        (task_dir / fname).write_text("def test_ok(): pass\n", encoding="utf-8")

    check_count = 0

    class FlakyRunner:
        def run_phase(self, *, phase_id, **_kwargs):
            nonlocal check_count
            if phase_id == "check":
                check_count += 1
                return (TestResult.TESTS_FAILED, "https://s3/fail.html") if check_count <= 4 else (TestResult.OK, "")
            return TestResult.OK, ""

    svc = TaskService(
        task_repo=_MemoryTaskRepo(),
        game_source_repo=_MemoryGameSourceRepo(),
        passed_repo=_MemoryPassedRepo(),
        failed_repo=_MemoryFailedRepo(),
        test_runner=FlakyRunner(),
    )
    creds = StudentAwsCredentials("carol@example.com", "123456789012", "AK", "SK", "TOK", "us-east-1")
    accts = _MemoryAccountRepo(creds)

    # Advance through setup & ready in accessible-run
    for _ in range(2):
        r = cmd_app.execute_game_command(
            action="accessible-run", email="carol@example.com", game="sample", npc="accessible-exercise",
            task_id="101_sqs", endpoint="https://ws", connection_id="c1",
            task_service=svc, account_repo=accts, verify_creds_fn=lambda c: c, send_ws=lambda *_a: None,
        )
        assert r["status"] == "OK"

    # Fail check 4 times (> default max_attempts=3) -> must NOT lock out!
    for _ in range(4):
        r = cmd_app.execute_game_command(
            action="accessible-run", email="carol@example.com", game="sample", npc="accessible-exercise",
            task_id="101_sqs", endpoint="https://ws", connection_id="c1",
            task_service=svc, account_repo=accts, verify_creds_fn=lambda c: c, send_ws=lambda *_a: None,
        )
        assert r["status"] == "FAILED"

    # Skip the task, then re-run it via accessible-run -> resets cleanly and succeeds on retry!
    svc.skip_task(email="carol@example.com", game="sample", task_id="101_sqs", creds=creds)
    r_retry = cmd_app.execute_game_command(
        action="accessible-run", email="carol@example.com", game="sample", npc="accessible-exercise",
        task_id="101_sqs", endpoint="https://ws", connection_id="c1",
        task_service=svc, account_repo=accts, verify_creds_fn=lambda c: c, send_ws=lambda *_a: None,
    )
    assert r_retry["status"] == "OK"  # Started fresh instead of crashing with "Task already completed"


def test_ws_guard_stale_override_and_suspend_keeps_guard_alive(monkeypatch):
    class _DetailedGuardRepo:
        def __init__(self, allow: bool):
            self.allow = allow
            self.calls: List[Dict[str, Any]] = []
            self.released: List[str] = []

        def acquire(self, scope_key, **kwargs):
            self.calls.append({"scope_key": scope_key, **kwargs})
            return self.allow

        def get_active(self, _scope_key):
            return {"action": "talk", "started_epoch": int(time.time()) - 45}

        def release(self, scope_key):
            self.released.append(scope_key)

    def _verify_tok(_t: str) -> Dict[str, Any]:
        return {"email": "dave@example.com", "groups": ["students"]}

    class _Throttle:
        def claim_request(self, *_a, **_kw):
            return True

    # 1. Reset passes force_stale_seconds=0 so stale locks never block recovery.
    guard_ok = _DetailedGuardRepo(True)
    ev_reset = {
        "requestContext": {"routeKey": "$default", "connectionId": "c1", "domainName": "ws.x", "stage": "ws"},
        "body": json.dumps({"action": "reset", "token": "tok-dave", "game": "sample"}),
    }
    res = handle_event(
        ev_reset,
        token_verifier=_verify_tok,
        throttle_repo=_Throttle(),
        guard_repo=guard_ok,
        invoker=lambda *_a: "inv-1",
        send_ws=lambda *_a: None,
        command_function_arn="arn:aws:lambda:us-east-1:1:function:cmd:live",
    )
    assert res["statusCode"] == 200
    assert guard_ok.calls[0]["force_stale_seconds"] == 0

    # 2. Conflict on talk includes active operation name and elapsed seconds.
    guard_busy = _DetailedGuardRepo(False)
    ev_talk = {
        "requestContext": {"routeKey": "$default", "connectionId": "c1", "domainName": "ws.x", "stage": "ws"},
        "body": json.dumps({"action": "talk", "token": "tok-dave", "game": "sample"}),
    }
    conflict = handle_event(
        ev_talk,
        token_verifier=_verify_tok,
        throttle_repo=_Throttle(),
        guard_repo=guard_busy,
        invoker=lambda *_a: "inv-1",
        send_ws=lambda *_a: None,
        command_function_arn="arn:aws:lambda:us-east-1:1:function:cmd:live",
    )
    assert conflict["statusCode"] == 409
    assert "Active operation: 'talk'" in json.loads(conflict["body"])["message"]

    # 3. SuspendExecution during context.wait() must NOT release the execution guard early!
    released: List[str] = []

    class _FakeGuard:
        def release(self, key):
            released.append(key)

    monkeypatch.setattr(cmd_app, "ExecutionGuardRepository", lambda: _FakeGuard())
    monkeypatch.setattr(
        cmd_app,
        "execute_game_command_step",
        lambda _ev: (lambda _ctx=None: {"done": False, "wait": {"stack_name": "s1", "task_id": "t1"}}),
    )

    class _SuspendingCtx:
        def step(self, fn):
            return fn(self)

        def wait(self, _dur, name=None):
            raise cmd_app.SuspendExecution("suspending")

    with pytest.raises(cmd_app.SuspendExecution):
        cmd_app.lambda_handler(
            {
                "connection_id": "c1",
                "connection_endpoint": "https://ws",
                "action": "talk",
                "execution_guard_key": "game#dave@example.com#sample#mutation",
            },
            _SuspendingCtx(),
        )
    assert released == []
