"""Edge-case unit tests for cfn_monitor, WS/command/config handlers, and PhaseConfig."""
import json
from pathlib import Path
from typing import Any, Dict, List

from botocore.exceptions import ClientError
import pytest

from common.aws_credentials import ExpiredAwsSessionError, StudentAwsCredentials
from common.cfn_monitor import (
    _matching_parameters,
    adaptive_poll_interval_seconds,
    collect_stack_failure_summary,
    describe_latest_event,
    describe_stack_status,
    fire_delete_stacks_async,
    format_elapsed,
    render_setup_cfn,
    start_setup_stack_async,
)
from common.models.phase_config import PhaseConfig
from common.models.task_manifest import TaskManifest
from common.models.task_state import TaskState, TaskStatus
from common.services.task_service import TaskService
from common.status import TestResult
from game_command_handler import app as cmd_app
from game_ws_handler import app as ws_app
from grader_config_handler import app as cfg_app


def _creds() -> StudentAwsCredentials:
    return StudentAwsCredentials(
        email="std@example.com",
        account_id="123456789012",
        access_key_id="ASIAFAKE1234567890",
        secret_access_key="fake-secret",
        session_token="fake-token",
        region="us-east-1",
    )


def test_cfn_monitor_helpers_and_all_stack_states(tmp_path: Path):
    assert format_elapsed(-5) == "0:00"
    assert format_elapsed(125) == "2:05"
    assert adaptive_poll_interval_seconds(1) == 10
    assert adaptive_poll_interval_seconds(6) == 20
    assert adaptive_poll_interval_seconds(15) == 30

    # render_setup_cfn edge cases
    assert render_setup_cfn(tmp_path, {}) is None
    (tmp_path / "setup.cfn.yaml").write_text("   \n", encoding="utf-8")
    assert render_setup_cfn(tmp_path, {}) is None
    (tmp_path / "setup.cfn.yaml").write_text("AWSTemplateFormatVersion: '2010-09-09'\nResources: {}\n", encoding="utf-8")
    assert render_setup_cfn(tmp_path, {}) is None
    (tmp_path / "setup.cfn.yaml").write_text("not: [valid: yaml", encoding="utf-8")
    assert render_setup_cfn(tmp_path, {}) == "not: [valid: yaml"

    tpl = (
        "AWSTemplateFormatVersion: '2010-09-09'\n"
        "Parameters:\n"
        "  LabRoleArn:\n"
        "    Type: String\n"
        "Resources:\n"
        "  Q:\n"
        "    Type: AWS::SQS::Queue\n"
        "    Properties:\n"
        "      QueueName: '{{q}}'\n"
    )
    (tmp_path / "setup.cfn.yaml").write_text(tpl, encoding="utf-8")
    rendered = render_setup_cfn(tmp_path, {"q": "my-q"})
    assert rendered and "my-q" in rendered
    assert _matching_parameters(rendered, {"LabRoleArn": "arn:role", "Unused": "x"}) == [
        {"ParameterKey": "LabRoleArn", "ParameterValue": "arn:role"}
    ]
    assert _matching_parameters("invalid: [yaml", {"LabRoleArn": "arn"}) == []

    # describe_stack_status & events & failure summary
    class _StubCfn:
        def __init__(self, status: str | None = None, *, err_code: str = "", delete_err: Exception | None = None, create_err: Exception | None = None):
            self.status = status
            self.err_code = err_code
            self.delete_err = delete_err
            self.create_err = create_err
            self.created: List[Dict[str, Any]] = []
            self.deleted: List[str] = []

        def describe_stacks(self, StackName: str):
            if self.err_code:
                raise ClientError({"Error": {"Code": self.err_code, "Message": self.err_code}}, "DescribeStacks")
            if self.status is None:
                raise ClientError({"Error": {"Code": "ValidationError", "Message": f"Stack with id {StackName} does not exist"}}, "DescribeStacks")
            return {"Stacks": [{"StackStatus": self.status}]}

        def describe_stack_events(self, StackName: str):
            if self.err_code == "EventsFail":
                raise RuntimeError("events failed")
            return {
                "StackEvents": [
                    {"ResourceType": "AWS::S3::Bucket", "LogicalResourceId": "B1", "ResourceStatus": "DELETE_FAILED", "ResourceStatusReason": "Bucket not empty"},
                    {"ResourceType": "AWS::S3::Bucket", "LogicalResourceId": "B1", "ResourceStatus": "DELETE_FAILED", "ResourceStatusReason": "Bucket not empty"},
                    {"ResourceType": "AWS::SQS::Queue", "LogicalResourceId": "Q1", "ResourceStatus": "CREATE_FAILED", "ResourceStatusReason": "Resource creation Cancelled"},
                    {"ResourceType": "AWS::SQS::Queue", "LogicalResourceId": "Q2", "ResourceStatus": "CREATE_FAILED", "ResourceStatusReason": "Bad prop"},
                ]
            }

        def delete_stack(self, StackName: str):
            if self.delete_err:
                raise self.delete_err
            self.deleted.append(StackName)

        def create_stack(self, **kwargs: Any):
            if self.create_err:
                raise self.create_err
            self.created.append(kwargs)

    assert describe_stack_status(_StubCfn(), "") is None
    assert describe_stack_status(_StubCfn(None), "s1") is None
    with pytest.raises(ClientError):
        describe_stack_status(_StubCfn(err_code="AccessDenied"), "s1")
    assert describe_latest_event(_StubCfn(), "") is None
    assert describe_latest_event(_StubCfn(err_code="EventsFail"), "s1") is None
    summary = collect_stack_failure_summary(_StubCfn(), "s1", max_events=2)
    assert "Bucket not empty" in summary and "Cancelled" not in summary and "Bad prop" in summary

    # start_setup_stack_async states
    creds = _creds()
    assert start_setup_stack_async(creds, task_dir=tmp_path / "nope", session_data={"stack_name": "s1"})["state"] == "NO_TEMPLATE"
    assert start_setup_stack_async(creds, task_dir=tmp_path, session_data={})["state"] == "NO_TEMPLATE"
    assert start_setup_stack_async(creds, task_dir=tmp_path, session_data={"stack_name": "s1", "q": "q1"}, cfn_client=_StubCfn("CREATE_COMPLETE"))["state"] == "CREATE_COMPLETE"
    df = start_setup_stack_async(creds, task_dir=tmp_path, session_data={"stack_name": "s1", "q": "q1"}, cfn_client=_StubCfn("DELETE_FAILED"))
    assert df["state"] == "FAILED" and "DELETE_FAILED" in df["message"]
    rb_err = start_setup_stack_async(creds, task_dir=tmp_path, session_data={"stack_name": "s1", "q": "q1"}, cfn_client=_StubCfn("ROLLBACK_FAILED", delete_err=RuntimeError("cant del")))
    assert rb_err["state"] == "FAILED" and "delete_stack failed" in rb_err["message"]
    inprog = start_setup_stack_async(creds, task_dir=tmp_path, session_data={"stack_name": "s1", "q": "q1"}, cfn_client=_StubCfn("DELETE_IN_PROGRESS"))
    assert inprog["state"] == "DELETING_PREVIOUS"
    cerr = start_setup_stack_async(
        creds,
        task_dir=tmp_path,
        session_data={"stack_name": "s1", "q": "q1"},
        cfn_client=_StubCfn(None, create_err=ClientError({"Error": {"Code": "LimitExceeded"}}, "CreateStack")),
    )
    assert cerr["state"] == "FAILED" and "CreateStack failed" in cerr["message"]
    ok_cfn = _StubCfn(None)
    ok_start = start_setup_stack_async(creds, task_dir=tmp_path, session_data={"stack_name": "s1", "q": "q1"}, cfn_client=ok_cfn)
    assert ok_start["state"] == "CREATE_IN_PROGRESS"
    assert ok_cfn.created[0]["Parameters"] == [{"ParameterKey": "LabRoleArn", "ParameterValue": creds.lab_role_arn}]

    # fire_delete_stacks_async edge cases
    assert fire_delete_stacks_async(creds, [])["ok"] is True
    assert fire_delete_stacks_async(creds, ["s1"], cfn_client=_StubCfn("DELETE_COMPLETE"))["ok"] is True
    assert fire_delete_stacks_async(creds, ["s1"], cfn_client=_StubCfn("DELETE_IN_PROGRESS"))["initiated"] == ["s1"]
    assert fire_delete_stacks_async(creds, ["s1"], cfn_client=_StubCfn("DELETE_FAILED"))["ok"] is False
    assert fire_delete_stacks_async(creds, ["s1"], cfn_client=_StubCfn(err_code="Boom"))["ok"] is False
    assert fire_delete_stacks_async(
        creds, ["s1"], cfn_client=_StubCfn("CREATE_COMPLETE", delete_err=ClientError({"Error": {"Code": "AccessDenied", "Message": "denied"}}, "DeleteStack"))
    )["ok"] is False
    assert fire_delete_stacks_async(
        creds, ["s1"], cfn_client=_StubCfn("CREATE_COMPLETE", delete_err=RuntimeError("boom"))
    )["ok"] is False


def test_command_handler_actions_and_durable_poll_edge_cases(tmp_path: Path, monkeypatch):
    # Prepare 1-task local pack
    game_dir = tmp_path / "g1" / "tests" / "g1" / "010_demo"
    game_dir.mkdir(parents=True)
    (game_dir / "session.json").write_text('{"stack_name":"aws-game-s1","answer_stack_name":"aws-game-a1"}', encoding="utf-8")
    (game_dir / "instruction.md").write_text("Solve {{stack_name}}", encoding="utf-8")
    (game_dir / "setup.cfn.yaml").write_text("AWSTemplateFormatVersion: '2010-09-09'\nResources:\n  Q:\n    Type: AWS::SQS::Queue\n", encoding="utf-8")
    for fn in ("test_01_setup.py", "test_02_ready.py", "test_05_check.py", "test_06_cleanup.py"):
        (game_dir / fn).write_text("def test_x():\n    assert True\n", encoding="utf-8")
    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))

    class _MemTaskRepo:
        def __init__(self) -> None:
            self.store: Dict[tuple, TaskState] = {}

        def get(self, email: str, game: str, task_id: str):
            return self.store.get((email, game, task_id))

        def save(self, state: TaskState):
            self.store[(state.email, state.game, state.task_id)] = state

        def delete(self, email: str, game: str, task_id: str):
            self.store.pop((email, game, task_id), None)

        def list_by_game(self, email: str, game: str):
            return [v for (e, g, _), v in self.store.items() if e == email and g == game]

    class _FakeRunner:
        def __init__(self) -> None:
            self.next_result = TestResult.OK

        def run_phase(self, **_kwargs: Any):
            return self.next_result, ("https://rep" if self.next_result != TestResult.OK else "")

    class _FakeSourceRepo:
        def get(self, _g: str):
            return None

    class _FakeAcctRepo:
        def get_credentials(self, _email: str):
            return _creds()

    class _NoopPassed:
        def record_pass_once(self, **_k: Any):
            pass

    class _NoopFailed:
        def record_failure(self, **_k: Any):
            pass

    class _FakeCfn:
        def __init__(self, status: str | None = "CREATE_COMPLETE"):
            self.status = status

        def describe_stacks(self, StackName: str):
            if self.status is None:
                raise ClientError({"Error": {"Code": "ValidationError", "Message": "does not exist"}}, "DescribeStacks")
            return {"Stacks": [{"StackStatus": self.status}]}

        def describe_stack_events(self, StackName: str):
            return {"StackEvents": []}

        def delete_stack(self, StackName: str):
            pass

    cfn = _FakeCfn("CREATE_COMPLETE")
    runner = _FakeRunner()
    svc = TaskService(
        task_repo=_MemTaskRepo(),  # type: ignore[arg-type]
        passed_repo=_NoopPassed(),  # type: ignore[arg-type]
        failed_repo=_NoopFailed(),  # type: ignore[arg-type]
        game_source_repo=_FakeSourceRepo(),  # type: ignore[arg-type]
        test_runner=runner,  # type: ignore[arg-type]
        cfn_client=cfn,
    )
    pushed: List[Dict[str, Any]] = []

    def _run(action: str, **extra: Any):
        return cmd_app.execute_game_command(
            action=action,
            email="std@example.com",
            game="g1",
            npc="warrior",
            endpoint="https://ws.example/ws",
            connection_id="c1",
            task_service=svc,
            account_repo=_FakeAcctRepo(),  # type: ignore[arg-type]
            verify_creds_fn=lambda c: c,
            send_ws=lambda _e, _c, p: pushed.append(p),
            **extra,
        )

    # status NOT_STARTED + accessible-list + unsupported action
    assert _run("status")["status"] == "NOT_STARTED"
    assert _run("accessible-list")["tasks"][0]["task_id"] == "010_demo"
    assert _run("bogus_action")["status"] == "ERROR"

    # accessible-start -> status IN_PROGRESS -> reset-all -> skip -> status COMPLETED -> skip again -> talk all completed
    assert _run("accessible-start", task_id="010_demo")["status"] == "STARTED"
    assert _run("status")["status"] == "IN_PROGRESS"
    assert _run("reset-all")["status"] == "RESET_ALL"
    assert _run("skip", task_id="010_demo")["status"] == "OK"
    assert _run("status")["status"] == "COMPLETED"
    assert _run("skip")["status"] == "COMPLETED"
    assert _run("talk")["status"] == "COMPLETED"

    # accessible-start on skipped task resets & starts fresh
    assert _run("accessible-start", task_id="010_demo")["status"] == "STARTED"

    # poll_async_cfn_setup edge cases: THROTTLED, DELETING_PREVIOUS (RUNNING & DELETE_FAILED), ABSENT failure, stale state, expired creds
    st = svc.task_repo.get("std@example.com", "g1", "010_demo")
    assert st is not None
    st.current_phase_id = "setup"
    st.status = TaskStatus.IN_PROGRESS
    svc.task_repo.save(st)

    wait_info = {
        "task_id": "010_demo",
        "stack_name": st.session_data["stack_name"],
        "reset_count": st.reset_count,
        "mode": "CREATE_IN_PROGRESS",
        "started_epoch": 0,
    }
    monkeypatch.setattr(cmd_app, "poll_setup_stack_once", lambda *_a, **_k: {"status": "THROTTLED", "event_summary": "throttled", "failure_summary": ""})
    p_throt = cmd_app.poll_async_cfn_setup(
        action="talk", email="std@example.com", game="g1", endpoint="e", connection_id="c", request_id="r",
        wait_info=wait_info, task_service=svc, account_repo=_FakeAcctRepo(), verify_creds_fn=lambda c: c, send_ws=lambda *_: None,  # type: ignore[arg-type]
    )
    assert p_throt["done"] is False

    del_wait = {**wait_info, "mode": "DELETING_PREVIOUS"}
    monkeypatch.setattr(cmd_app, "poll_setup_stack_once", lambda *_a, **_k: {"status": "DELETE_IN_PROGRESS", "event_summary": "deleting", "failure_summary": ""})
    assert cmd_app.poll_async_cfn_setup(
        action="talk", email="std@example.com", game="g1", endpoint="e", connection_id="c", request_id="r",
        wait_info=del_wait, task_service=svc, account_repo=_FakeAcctRepo(), verify_creds_fn=lambda c: c, send_ws=lambda *_: None,  # type: ignore[arg-type]
    )["done"] is False

    monkeypatch.setattr(cmd_app, "poll_setup_stack_once", lambda *_a, **_k: {"status": "DELETE_FAILED", "event_summary": "", "failure_summary": "bucket not empty"})
    p_df = cmd_app.poll_async_cfn_setup(
        action="talk", email="std@example.com", game="g1", endpoint="e", connection_id="c", request_id="r",
        wait_info=del_wait, task_service=svc, account_repo=_FakeAcctRepo(), verify_creds_fn=lambda c: c, send_ws=lambda *_: None,  # type: ignore[arg-type]
    )
    assert p_df["done"] is True and p_df["payload"]["status"] == "FAILED"

    # Expired creds during poll
    p_exp = cmd_app.poll_async_cfn_setup(
        action="talk", email="std@example.com", game="g1", endpoint="e", connection_id="c", request_id="r",
        wait_info=wait_info, task_service=svc, account_repo=_FakeAcctRepo(),  # type: ignore[arg-type]
        verify_creds_fn=lambda _c: (_ for _ in ()).throw(ExpiredAwsSessionError("expired")),
        send_ws=lambda *_: None,
    )
    assert p_exp["payload"]["status"] == "ERROR"

    # lambda_handler: missing connection details, max poll window exceeded, unhandled exception
    assert cmd_app.lambda_handler({"action": "talk"}, None)["statusCode"] == 400

    sent_final: List[Dict[str, Any]] = []
    released: List[str] = []

    class _FakeGuard:
        def release(self, k: str):
            released.append(k)

    monkeypatch.setattr(cmd_app, "ExecutionGuardRepository", lambda: _FakeGuard())
    monkeypatch.setattr(cmd_app, "_default_send_ws", lambda _e, _c, p: sent_final.append(p))
    monkeypatch.setattr(cmd_app, "MAX_CFN_DURABLE_POLLS", 1)
    monkeypatch.setattr(cmd_app, "execute_game_command_step", lambda ev: lambda _ctx=None: {"done": False, "wait": wait_info})
    monkeypatch.setattr(cmd_app, "poll_cfn_setup_step", lambda ev, wi: lambda _ctx=None: {"done": False, "wait": wi})
    resp_timeout = cmd_app.lambda_handler(
        {"connection_id": "c1", "connection_endpoint": "https://ws/ws", "action": "talk", "execution_guard_key": "gk1"},
        None,
    )
    assert resp_timeout["statusCode"] == 200
    assert sent_final[-1]["data"]["status"] == "FAILED"
    assert released == ["gk1"]

    monkeypatch.setattr(cmd_app, "execute_game_command_step", lambda ev: lambda _ctx=None: (_ for _ in ()).throw(RuntimeError("boom")))
    cmd_app.lambda_handler(
        {"connection_id": "c1", "connection_endpoint": "https://ws/ws", "action": "talk", "execution_guard_key": "gk2"},
        None,
    )
    assert sent_final[-1]["data"]["status"] == "ERROR" and "boom" in sent_final[-1]["data"]["message"]
    assert released == ["gk1", "gk2"]


def test_ws_handler_config_handler_and_phase_config_edge_cases():
    # PhaseConfig round-trip
    pc = PhaseConfig.from_dict(
        {"id": "check", "name": "Verify", "test_file": "test_05_check.py", "points": 25, "timeout_seconds": 90}
    )
    assert pc.to_dict()["points"] == 25 and pc.timeout_seconds == 90

    # WS handler routes & error codes
    assert ws_app.handle_event({"requestContext": {"routeKey": "$connect"}})["statusCode"] == 200
    assert ws_app.handle_event({"requestContext": {"routeKey": "$disconnect"}})["statusCode"] == 200
    assert ws_app.handle_event({"requestContext": {"routeKey": "$default"}})["statusCode"] == 400
    assert ws_app.handle_event({"requestContext": {"routeKey": "$default", "connectionId": "c1"}, "body": "{bad"})["statusCode"] == 400

    class _KeyRepo:
        def get_email(self, key: str) -> str:
            if key == "good":
                return "std@example.com"
            raise ValueError("Invalid API key")

    class _AllowThrottle:
        def claim_request(self, *_a: Any, **_k: Any) -> bool:
            return True

    released: List[str] = []

    class _AllowGuard:
        def acquire(self, *_a: Any, **_k: Any) -> bool:
            return True

        def release(self, k: str) -> None:
            released.append(k)

    class _NoCfg:
        is_configured = False

    def _ev(body: Dict[str, Any]) -> Dict[str, Any]:
        return {
            "requestContext": {"routeKey": "$default", "connectionId": "c1", "domainName": "d.example", "stage": "ws"},
            "body": json.dumps(body),
        }

    assert ws_app.handle_event(_ev({"action": "subscribe"}), api_key_repo=_KeyRepo(), send_ws=lambda *_: None)["statusCode"] == 401  # type: ignore[arg-type]
    assert ws_app.handle_event(_ev({"action": "subscribe", "apiKey": "bad"}), api_key_repo=_KeyRepo(), send_ws=lambda *_: None)["statusCode"] == 401  # type: ignore[arg-type]
    assert ws_app.handle_event(_ev({"action": "subscribe", "apiKey": "good"}), api_key_repo=_KeyRepo(), send_ws=lambda *_: None)["statusCode"] == 200  # type: ignore[arg-type]
    assert ws_app.handle_event(_ev({"action": "ping"}), api_key_repo=_KeyRepo(), send_ws=lambda *_: None)["statusCode"] == 200  # type: ignore[arg-type]
    assert ws_app.handle_event(_ev({"action": "talk"}), api_key_repo=_KeyRepo(), send_ws=lambda *_: None)["statusCode"] == 401  # type: ignore[arg-type]
    assert ws_app.handle_event(_ev({"action": "accessible-start", "apiKey": "good"}), api_key_repo=_KeyRepo(), send_ws=lambda *_: None)["statusCode"] == 400  # type: ignore[arg-type]

    # Async invoke failure releases execution guard and returns 500
    r500 = ws_app.handle_event(
        _ev({"action": "talk", "apiKey": "good", "game": "sample"}),
        api_key_repo=_KeyRepo(),  # type: ignore[arg-type]
        throttle_repo=_AllowThrottle(),  # type: ignore[arg-type]
        guard_repo=_AllowGuard(),  # type: ignore[arg-type]
        config_repo=_NoCfg(),  # type: ignore[arg-type]
        invoker=lambda _arn, _p: (_ for _ in ()).throw(RuntimeError("invoke failed")),
        send_ws=lambda *_: None,
        command_function_arn="arn:cmd",
    )
    assert r500["statusCode"] == 500 and len(released) == 1

    # grader_config_handler edge cases
    class _CfgStub:
        def list_backends(self):
            return []

        def list_sources(self):
            return []

        def set_backend(self, backend_id: str, **_k: Any):
            if backend_id == "bad":
                raise ValueError("bad backend")
            return {"id": backend_id}

        def list_available_options(self, **kwargs: Any):
            return {"backends": [], "fallback": kwargs.get("fallback_sources")}

    class _SrcStub:
        def get(self, game: str):
            return "s3://b/k.zip" if game == "game01" else None

    assert cfg_app.handle_request({"httpMethod": "OPTIONS", "path": "/grader-options"}, config_repo=_CfgStub())["statusCode"] == 200  # type: ignore[arg-type]
    assert cfg_app.handle_request({"httpMethod": "GET", "path": "/admin/grader-config"}, config_repo=_CfgStub(), secret_hash="sec")["statusCode"] == 403  # type: ignore[arg-type]
    assert cfg_app.handle_request({"httpMethod": "POST", "path": "/admin/grader-config", "headers": {"x-admin-secret": "sec"}, "body": "{bad"}, config_repo=_CfgStub(), secret_hash="sec")["statusCode"] == 400  # type: ignore[arg-type]
    assert cfg_app.handle_request({"httpMethod": "POST", "path": "/admin/grader-config", "headers": {"x-admin-secret": "sec"}, "body": '{"kind":"BACKEND","id":"csharp"}'}, config_repo=_CfgStub(), secret_hash="sec")["statusCode"] == 400  # type: ignore[arg-type]
    assert cfg_app.handle_request({"httpMethod": "POST", "path": "/admin/grader-config", "headers": {"x-admin-secret": "sec"}, "body": '{"kind":"BACKEND","id":"bad","enabled":true}'}, config_repo=_CfgStub(), secret_hash="sec")["statusCode"] == 400  # type: ignore[arg-type]
    assert cfg_app.handle_request({"httpMethod": "POST", "path": "/admin/grader-config", "headers": {"x-admin-secret": "sec"}, "body": '{"kind":"OTHER","id":"x"}'}, config_repo=_CfgStub(), secret_hash="sec")["statusCode"] == 400  # type: ignore[arg-type]
    assert cfg_app.handle_request({"httpMethod": "DELETE", "path": "/admin/grader-config", "headers": {"x-admin-secret": "sec"}}, config_repo=_CfgStub(), secret_hash="sec")["statusCode"] == 405  # type: ignore[arg-type]
    assert cfg_app.handle_request({"httpMethod": "GET", "path": "/grader-options", "headers": {"x-api-key": "bad"}}, config_repo=_CfgStub(), api_key_repo=_KeyRepo())["statusCode"] == 403  # type: ignore[arg-type]
    r_fb = cfg_app.handle_request({"httpMethod": "GET", "path": "/grader-options"}, config_repo=_CfgStub(), game_source_repo=_SrcStub())  # type: ignore[arg-type]
    assert r_fb["statusCode"] == 200 and json.loads(r_fb["body"])["fallback"] == ["game01"]
    assert cfg_app.handle_request({"httpMethod": "GET", "path": "/unknown"}, config_repo=_CfgStub())["statusCode"] == 404  # type: ignore[arg-type]
