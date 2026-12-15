"""True durable-execution replay + full stage-transition & fault-injection test matrix ($0 offline)."""
import json
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from botocore.exceptions import ClientError

from common.aws_credentials import StudentAwsCredentials
from common.models.task_state import TaskState, TaskStatus
from common.services.task_service import TaskService
from common.status import TestResult
from game_command_handler import app as cmd_app
from game_ws_handler.app import handle_event


class _InMemoryTaskRepo:
    def __init__(self) -> None:
        self.items: Dict[tuple[str, str], TaskState] = {}

    def get(self, email: str, game: str, task_id: str) -> Optional[TaskState]:
        item = self.items.get((email, f"{game}#{task_id}"))
        return TaskState.from_dict(item.to_dict()) if item else None

    def save(self, state: TaskState) -> None:
        self.items[(state.email, state.sk)] = TaskState.from_dict(state.to_dict())

    def delete(self, email: str, game: str, task_id: str) -> None:
        self.items.pop((email, f"{game}#{task_id}"), None)

    def list_by_game(self, email: str, game: str) -> List[TaskState]:
        return [
            TaskState.from_dict(v.to_dict())
            for (e, sk), v in self.items.items()
            if e == email and sk.startswith(f"{game}#")
        ]


class _InMemoryGuardRepo:
    def __init__(self) -> None:
        self.locks: Dict[str, Dict[str, Any]] = {}
        self.release_calls: List[str] = []

    def get_active(self, scope_key: str) -> Optional[Dict[str, Any]]:
        return self.locks.get(scope_key)

    def acquire(
        self,
        scope_key: str,
        *,
        email: str,
        channel: str,
        action: str,
        ttl_seconds: int,
        task_id: str = "",
        force_stale_seconds: Optional[int] = None,
    ) -> bool:
        existing = self.locks.get(scope_key)
        if existing is not None:
            if force_stale_seconds is None or force_stale_seconds > 0:
                return False
        self.locks[scope_key] = {
            "scope_key": scope_key,
            "email": email,
            "channel": channel,
            "action": action,
            "task_id": task_id,
            "started_epoch": 1700000000,
        }
        return True

    def release(self, scope_key: str) -> None:
        self.release_calls.append(scope_key)
        self.locks.pop(scope_key, None)


class _ScriptedCfnClient:
    def __init__(
        self,
        status_sequences: Dict[str, List[Optional[str]]],
        events: Optional[Dict[str, List[Dict[str, Any]]]] = None,
    ) -> None:
        self.status_sequences = {k: list(v) for k, v in status_sequences.items()}
        self.events = events or {}
        self.created: List[str] = []
        self.deleted: List[str] = []

    def _next_status(self, stack_name: str) -> Optional[str]:
        seq = self.status_sequences.get(stack_name)
        if not seq:
            return None
        if len(seq) > 1:
            return seq.pop(0)
        return seq[0]

    def describe_stacks(self, StackName: str) -> Dict[str, Any]:
        st = self._next_status(StackName)
        if st is None:
            raise ClientError(
                {"Error": {"Code": "ValidationError", "Message": f"Stack with id {StackName} does not exist"}},
                "DescribeStacks",
            )
        return {"Stacks": [{"StackName": StackName, "StackStatus": st}]}

    def describe_stack_events(self, StackName: str) -> Dict[str, Any]:
        return {"StackEvents": self.events.get(StackName, [])}

    def create_stack(self, **kwargs: Any) -> Dict[str, Any]:
        name = str(kwargs["StackName"])
        self.created.append(name)
        if name not in self.status_sequences or self.status_sequences[name] == [None]:
            self.status_sequences[name] = ["CREATE_IN_PROGRESS", "CREATE_COMPLETE"]
        return {"StackId": f"arn:aws:cloudformation:us-east-1:123456789012:stack/{name}/1"}

    def delete_stack(self, StackName: str) -> Dict[str, Any]:
        self.deleted.append(StackName)
        return {}


class _ReplayDurableRunner:
    """Simulates AWS Lambda Durable Execution checkpoint + SuspendExecution + full handler replay."""

    def __init__(self) -> None:
        self.step_cache: Dict[int, Any] = {}
        self.completed_waits: set[str] = set()
        self.waits_observed: List[tuple[str, int]] = []
        self.replays: int = 0
        self.step_executions: int = 0

    def run(
        self,
        handler: Callable[[Dict[str, Any], Any], Dict[str, Any]],
        event: Dict[str, Any],
        *,
        on_suspend: Optional[Callable[[str, int], None]] = None,
        max_replays: int = 20,
    ) -> Dict[str, Any]:
        for _ in range(max_replays):
            self.replays += 1
            runner = self
            step_cursor = 0

            class _Ctx:
                def step(self, callable_or_val: Any) -> Any:
                    nonlocal step_cursor
                    idx = step_cursor
                    step_cursor += 1
                    if idx in runner.step_cache:
                        return json.loads(json.dumps(runner.step_cache[idx]))
                    runner.step_executions += 1
                    val = callable_or_val(self) if callable(callable_or_val) else callable_or_val
                    # Enforce JSON round-trip just like real AWS Durable checkpoints!
                    serialized = json.loads(json.dumps(val, cls=cmd_app.DecimalEncoder))
                    runner.step_cache[idx] = serialized
                    return serialized

                def wait(self, duration: Any, name: Optional[str] = None) -> None:
                    wait_name = name or f"wait_{step_cursor}"
                    if wait_name in runner.completed_waits:
                        return
                    secs = int(getattr(duration, "seconds", 0))
                    runner.waits_observed.append((wait_name, secs))
                    runner.completed_waits.add(wait_name)
                    raise cmd_app.SuspendExecution(f"suspend:{wait_name}")

            try:
                return handler(event, _Ctx())
            except cmd_app.SuspendExecution:
                last_wait, last_secs = self.waits_observed[-1]
                if on_suspend:
                    on_suspend(last_wait, last_secs)
                continue
        raise AssertionError("Exceeded max durable replays")


def _setup_two_task_pack(tmp_path: Path) -> None:
    for tid in ("001_sqs", "002_s3"):
        tdir = tmp_path / "sample" / "tests" / "sample" / tid
        tdir.mkdir(parents=True)
        (tdir / "session.json").write_text(
            json.dumps(
                {
                    "stack_name": f"aws-game-{{{{student_id()}}}}-{tid}-setup",
                    "answer_stack_name": f"aws-game-{{{{student_id()}}}}-{tid}-answer",
                }
            ),
            encoding="utf-8",
        )
        (tdir / "instruction.md").write_text(f"Solve {tid} in {{{{aws_region}}}}", encoding="utf-8")
        (tdir / "setup.cfn.yaml").write_text(
            "AWSTemplateFormatVersion: '2010-09-09'\nResources:\n  Q:\n    Type: AWS::SQS::Queue\n",
            encoding="utf-8",
        )
        (tdir / "answer.cfn.yaml").write_text(
            "AWSTemplateFormatVersion: '2010-09-09'\nResources:\n  Q2:\n    Type: AWS::SQS::Queue\n",
            encoding="utf-8",
        )
        for fname in ("test_01_setup.py", "test_02_ready.py", "test_03_answer.py", "test_05_check.py", "test_06_cleanup.py"):
            (tdir / fname).write_text("def test_ok(): pass\n", encoding="utf-8")


def _wire_app(
    monkeypatch,
    *,
    task_repo: _InMemoryTaskRepo,
    guard_repo: _InMemoryGuardRepo,
    cfn_client: _ScriptedCfnClient,
    runner_outcomes: Dict[str, List[tuple[TestResult, str]]],
    pushed: List[Dict[str, Any]],
) -> tuple[TaskService, List[Dict[str, Any]]]:
    passed_records: List[Dict[str, Any]] = []

    class _PassedRepo:
        def record_pass_once(self, **kw: Any) -> None:
            passed_records.append(kw)

    class _FailedRepo:
        def record_failure(self, **_kw: Any) -> None:
            pass

    class _SourceRepo:
        def get(self, _g: str) -> None:
            return None

    class _Runner:
        def run_phase(self, *, phase_id: str, **_kw: Any):
            q = runner_outcomes.get(phase_id) or [(TestResult.OK, "")]
            return q.pop(0) if len(q) > 1 else q[0]

    creds = StudentAwsCredentials("alice@example.com", "123456789012", "AK", "SK", "TOK", "us-east-1")

    class _AcctRepo:
        def get_credentials(self, _email: str) -> StudentAwsCredentials:
            return creds

    svc = TaskService(
        task_repo=task_repo,
        game_source_repo=_SourceRepo(),
        passed_repo=_PassedRepo(),
        failed_repo=_FailedRepo(),
        test_runner=_Runner(),
        cfn_client=cfn_client,
    )

    monkeypatch.setattr(cmd_app, "TaskService", lambda: svc)
    monkeypatch.setattr(cmd_app, "AwsAccountRepository", lambda: _AcctRepo())
    monkeypatch.setattr(cmd_app, "verify_student_aws_credentials", lambda c: c)
    monkeypatch.setattr(cmd_app, "ExecutionGuardRepository", lambda: guard_repo)
    monkeypatch.setattr(cmd_app, "_default_send_ws", lambda _ep, _cid, data: pushed.append(data))
    return svc, passed_records


def test_durable_replay_multi_wait_setup_then_check_and_fire_and_forget_cleanup(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))
    _setup_two_task_pack(tmp_path)

    setup_stack = "aws-game-alice-001-sqs-setup"
    answer_stack = "aws-game-alice-001-sqs-answer"
    cfn = _ScriptedCfnClient(
        status_sequences={
            # start -> None (create_stack), poll 1 -> CREATE_IN_PROGRESS, poll 2 -> CREATE_IN_PROGRESS,
            # poll 3 -> CREATE_COMPLETE, cleanup -> CREATE_COMPLETE (delete_stack fired once!)
            setup_stack: [None, "CREATE_IN_PROGRESS", "CREATE_IN_PROGRESS", "CREATE_COMPLETE", "CREATE_COMPLETE"],
            answer_stack: ["CREATE_COMPLETE"],
        },
        events={
            setup_stack: [
                {"ResourceType": "AWS::SQS::Queue", "LogicalResourceId": "Q", "ResourceStatus": "CREATE_IN_PROGRESS"}
            ]
        },
    )
    task_repo = _InMemoryTaskRepo()
    guard_repo = _InMemoryGuardRepo()
    pushed: List[Dict[str, Any]] = []
    _svc, passed_records = _wire_app(
        monkeypatch,
        task_repo=task_repo,
        guard_repo=guard_repo,
        cfn_client=cfn,
        runner_outcomes={"ready": [(TestResult.OK, "")], "check": [(TestResult.OK, "")]},
        pushed=pushed,
    )

    guard_key = "game#alice@example.com#sample#mutation"
    assert guard_repo.acquire(guard_key, email="alice@example.com", channel="ws", action="talk", ttl_seconds=600)

    durable = _ReplayDurableRunner()

    def assert_guard_still_held(_wait_name: str, _secs: int) -> None:
        assert guard_key in guard_repo.locks, "Guard must stay locked while suspended in context.wait()!"

    event = {
        "connection_id": "c1",
        "connection_endpoint": "https://ws",
        "action": "talk",
        "email": "alice@example.com",
        "game": "sample",
        "npc": "warrior",
        "request_id": "req-1",
        "execution_guard_key": guard_key,
    }
    res = durable.run(cmd_app.lambda_handler, event, on_suspend=assert_guard_still_held)
    assert res["statusCode"] == 200
    assert durable.replays == 4  # initial + 3 wait resumes
    assert durable.waits_observed == [("cfn_wait_1", 10), ("cfn_wait_2", 10), ("cfn_wait_3", 10)]
    assert len(cfn.created) == 1  # create_stack was checkpointed, NEVER re-called on replay!
    assert guard_key not in guard_repo.locks  # Released cleanly at terminal completion!
    terminal = pushed[-1]["data"]
    assert terminal["status"] == "OK"
    assert terminal["current_phase"] == "check"
    assert any("CREATE_IN_PROGRESS" in str(p["data"].get("message", "")) for p in pushed)

    # Turn 2: check passes -> fire-and-forget cleanup -> 1 replay, 0 waits!
    pushed.clear()
    durable2 = _ReplayDurableRunner()
    res2 = durable2.run(cmd_app.lambda_handler, {**event, "request_id": "req-2"})
    assert res2["statusCode"] == 200
    assert durable2.waits_observed == []
    assert pushed[-1]["data"]["status"] == "COMPLETED"
    assert cfn.deleted == [answer_stack, setup_stack]
    assert len(passed_records) == 1


def test_durable_replay_rollback_complete_self_heals_then_creates(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))
    _setup_two_task_pack(tmp_path)

    setup_stack = "aws-game-alice-001-sqs-setup"
    cfn = _ScriptedCfnClient(
        status_sequences={
            # 1) start sees ROLLBACK_COMPLETE -> fires delete_stack -> DELETING_PREVIOUS
            # 2) poll 1 sees DELETE_IN_PROGRESS -> waits
            # 3) poll 2 sees None (ABSENT) -> calls start_setup_stack_async -> describe sees None -> create_stack!
            # 4) poll 3 sees CREATE_COMPLETE -> ready -> OK!
            setup_stack: ["ROLLBACK_COMPLETE", "DELETE_IN_PROGRESS", None, None, "CREATE_COMPLETE"],
        }
    )
    task_repo = _InMemoryTaskRepo()
    guard_repo = _InMemoryGuardRepo()
    pushed: List[Dict[str, Any]] = []
    _wire_app(
        monkeypatch,
        task_repo=task_repo,
        guard_repo=guard_repo,
        cfn_client=cfn,
        runner_outcomes={"ready": [(TestResult.OK, "")]},
        pushed=pushed,
    )

    durable = _ReplayDurableRunner()
    durable.run(
        cmd_app.lambda_handler,
        {
            "connection_id": "c1",
            "connection_endpoint": "https://ws",
            "action": "talk",
            "email": "alice@example.com",
            "game": "sample",
            "npc": "warrior",
            "request_id": "req-rb",
        },
    )
    assert cfn.deleted == [setup_stack]
    assert cfn.created == [setup_stack]
    assert pushed[-1]["data"]["status"] == "OK"
    assert pushed[-1]["data"]["current_phase"] == "check"


def test_mid_setup_reset_preempts_immediately_and_durable_poll_exits_cleanly(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))
    _setup_two_task_pack(tmp_path)

    setup_stack = "aws-game-alice-001-sqs-setup"
    setup_stack_r2 = "aws-game-alice-001-sqs-setup-r2"
    cfn = _ScriptedCfnClient(
        status_sequences={
            setup_stack: [None, "CREATE_IN_PROGRESS", "CREATE_IN_PROGRESS"],
            setup_stack_r2: [None, "CREATE_COMPLETE"],
        }
    )
    task_repo = _InMemoryTaskRepo()
    guard_repo = _InMemoryGuardRepo()
    pushed: List[Dict[str, Any]] = []
    _wire_app(
        monkeypatch,
        task_repo=task_repo,
        guard_repo=guard_repo,
        cfn_client=cfn,
        runner_outcomes={"ready": [(TestResult.OK, "")]},
        pushed=pushed,
    )

    guard_key = "game#alice@example.com#sample#mutation"
    assert guard_repo.acquire(guard_key, email="alice@example.com", channel="ws", action="talk", ttl_seconds=600)

    def student_clicks_reset_mid_setup(wait_name: str, _secs: int) -> None:
        if wait_name != "cfn_wait_1":
            return
        # Goes through real WS ingress handle_event with 0s preemption!
        ws_ev = {
            "requestContext": {"routeKey": "$default", "connectionId": "c2", "domainName": "ws.x", "stage": "ws"},
            "body": json.dumps({"action": "reset", "token": "tok-alice", "game": "sample", "task_id": "001_sqs"}),
        }
        queued_payloads: List[Dict[str, Any]] = []
        resp = handle_event(
            ws_ev,
            token_verifier=lambda _t: {"email": "alice@example.com", "groups": ["students"]},
            throttle_repo=type("T", (), {"claim_request": lambda _s, *_a, **_kw: True})(),
            guard_repo=guard_repo,
            invoker=lambda _arn, pl: (queued_payloads.append(pl) or "inv-reset"),
            send_ws=lambda *_a: None,
            command_function_arn="arn:aws:lambda:us-east-1:1:function:cmd:live",
        )
        assert resp["statusCode"] == 200
        # Execute the queued reset command immediately!
        reset_runner = _ReplayDurableRunner()
        reset_runner.run(cmd_app.lambda_handler, queued_payloads[0])

    durable = _ReplayDurableRunner()
    durable.run(
        cmd_app.lambda_handler,
        {
            "connection_id": "c1",
            "connection_endpoint": "https://ws",
            "action": "talk",
            "email": "alice@example.com",
            "game": "sample",
            "npc": "warrior",
            "request_id": "req-orig",
            "execution_guard_key": guard_key,
        },
        on_suspend=student_clicks_reset_mid_setup,
    )

    # Original durable poll saw state reset to NOT_STARTED and exited without clobbering!
    st = task_repo.get("alice@example.com", "sample", "001_sqs")
    assert st is not None
    assert st.status == TaskStatus.NOT_STARTED
    assert st.reset_count == 1
    assert setup_stack in cfn.deleted

    # Student immediately starts fresh -> uses rotated -r2 stack name and reaches check!
    pushed.clear()
    durable_retry = _ReplayDurableRunner()
    durable_retry.run(
        cmd_app.lambda_handler,
        {
            "connection_id": "c2",
            "connection_endpoint": "https://ws",
            "action": "talk",
            "email": "alice@example.com",
            "game": "sample",
            "npc": "warrior",
            "request_id": "req-r2",
        },
    )
    assert setup_stack_r2 in cfn.created
    assert pushed[-1]["data"]["status"] == "OK"
    assert pushed[-1]["data"]["current_phase"] == "check"


def test_mid_setup_skip_preempts_and_advances_to_next_task(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))
    _setup_two_task_pack(tmp_path)

    setup_stack_1 = "aws-game-alice-001-sqs-setup"
    setup_stack_2 = "aws-game-alice-002-s3-setup"
    cfn = _ScriptedCfnClient(
        status_sequences={
            setup_stack_1: [None, "CREATE_IN_PROGRESS"],
            setup_stack_2: [None, "CREATE_COMPLETE"],
        }
    )
    task_repo = _InMemoryTaskRepo()
    guard_repo = _InMemoryGuardRepo()
    pushed: List[Dict[str, Any]] = []
    _wire_app(
        monkeypatch,
        task_repo=task_repo,
        guard_repo=guard_repo,
        cfn_client=cfn,
        runner_outcomes={"ready": [(TestResult.OK, "")]},
        pushed=pushed,
    )

    def student_skips_mid_setup(wait_name: str, _secs: int) -> None:
        if wait_name != "cfn_wait_1":
            return
        _ReplayDurableRunner().run(
            cmd_app.lambda_handler,
            {
                "connection_id": "c2",
                "connection_endpoint": "https://ws",
                "action": "skip",
                "email": "alice@example.com",
                "game": "sample",
                "task_id": "001_sqs",
                "request_id": "req-skip",
            },
        )

    _ReplayDurableRunner().run(
        cmd_app.lambda_handler,
        {
            "connection_id": "c1",
            "connection_endpoint": "https://ws",
            "action": "talk",
            "email": "alice@example.com",
            "game": "sample",
            "npc": "warrior",
            "request_id": "req-t1",
        },
        on_suspend=student_skips_mid_setup,
    )

    st1 = task_repo.get("alice@example.com", "sample", "001_sqs")
    assert st1 is not None and st1.skipped is True and st1.status == TaskStatus.COMPLETED

    # Next talk immediately starts task 002_s3!
    pushed.clear()
    _ReplayDurableRunner().run(
        cmd_app.lambda_handler,
        {
            "connection_id": "c2",
            "connection_endpoint": "https://ws",
            "action": "talk",
            "email": "alice@example.com",
            "game": "sample",
            "npc": "warrior",
            "request_id": "req-t2",
        },
    )
    assert pushed[-1]["data"]["task_id"] == "002_s3"
    assert pushed[-1]["data"]["status"] == "OK"


def test_durable_setup_create_failed_surfaces_raw_cfn_events_and_console_url(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))
    _setup_two_task_pack(tmp_path)

    setup_stack = "aws-game-alice-001-sqs-setup"
    cfn = _ScriptedCfnClient(
        status_sequences={setup_stack: [None, "CREATE_IN_PROGRESS", "ROLLBACK_COMPLETE"]},
        events={
            setup_stack: [
                {
                    "ResourceType": "AWS::EC2::Instance",
                    "LogicalResourceId": "WebServer",
                    "ResourceStatus": "CREATE_FAILED",
                    "ResourceStatusReason": "VcpuLimitExceeded: You have requested more vCPU capacity than your current vCPU limit of 32",
                }
            ]
        },
    )
    task_repo = _InMemoryTaskRepo()
    guard_repo = _InMemoryGuardRepo()
    pushed: List[Dict[str, Any]] = []
    _wire_app(
        monkeypatch,
        task_repo=task_repo,
        guard_repo=guard_repo,
        cfn_client=cfn,
        runner_outcomes={},
        pushed=pushed,
    )

    _ReplayDurableRunner().run(
        cmd_app.lambda_handler,
        {
            "connection_id": "c1",
            "connection_endpoint": "https://ws",
            "action": "talk",
            "email": "alice@example.com",
            "game": "sample",
            "npc": "warrior",
            "request_id": "req-fail",
        },
    )
    terminal = pushed[-1]["data"]
    assert terminal["status"] == "FAILED"
    assert "ROLLBACK_COMPLETE" in terminal["message"]
    assert "VcpuLimitExceeded" in terminal["message"]
    assert "console.aws.amazon.com/cloudformation" in terminal["message"]
