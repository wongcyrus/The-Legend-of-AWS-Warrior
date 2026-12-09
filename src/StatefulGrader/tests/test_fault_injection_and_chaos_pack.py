"""Tests for staging-only fault injection, resilience hardening, and the admin qa_chaos pack."""
import ast
import json
from pathlib import Path
from typing import Any, Dict, List
import zipfile

from botocore.exceptions import ClientError
import cfnlint.decode.cfn_yaml
from jinja2 import Template
import pytest

from common.aws_credentials import StudentAwsCredentials
from common.cfn_monitor import poll_setup_stack_once
from common.fault_injection import active_fault_context, is_fault_injection_enabled, resolve_fault
from common.models.task_manifest import TaskManifest
from common.models.task_state import TaskState, TaskStatus
from common.services.task_service import TaskService
from common.services.test_runner import TestRunner
from common.status import TestResult
from game_command_handler import app as cmd_app
from game_ws_handler import app as ws_app
from scripts.upload_game_source import build_game_source_zip


class _FakeApiKeyRepo:
    def get_email(self, api_key: str) -> str:
        return "admin@example.com"


class _FakeThrottleRepo:
    def claim_request(self, *_args: Any, **_kwargs: Any) -> bool:
        return True


class _FakeGuardRepo:
    def acquire(self, *_args: Any, **_kwargs: Any) -> bool:
        return True

    def release(self, *_args: Any, **_kwargs: Any) -> None:
        pass


class _FakeConfigRepo:
    is_configured = False


class _FakeAccountRepo:
    def get_credentials(self, _email: str) -> StudentAwsCredentials:
        return StudentAwsCredentials(
            email=_email,
            access_key_id="ASIAFAKEKEY000000000",
            secret_access_key="fake-secret",
            session_token="fake-token",
            region="us-east-1",
            account_id="123456789012",
        )


def test_fault_injection_strictly_disabled_in_production(monkeypatch):
    monkeypatch.delenv("ENABLE_FAULT_INJECTION", raising=False)
    assert is_fault_injection_enabled() is False
    assert resolve_fault("expired_token") is None

    monkeypatch.setenv("ENABLE_FAULT_INJECTION", "false")
    assert is_fault_injection_enabled() is False

    dispatched: List[Dict[str, Any]] = []
    event = {
        "requestContext": {
            "routeKey": "$default",
            "connectionId": "conn-prod-1",
            "domainName": "example.execute-api.us-east-1.amazonaws.com",
            "stage": "ws",
        },
        "body": json.dumps(
            {
                "action": "talk",
                "apiKey": "k-1",
                "game": "sample",
                "inject_fault": "expired_token",
            }
        ),
    }
    resp = ws_app.handle_event(
        event,
        api_key_repo=_FakeApiKeyRepo(),  # type: ignore[arg-type]
        throttle_repo=_FakeThrottleRepo(),  # type: ignore[arg-type]
        guard_repo=_FakeGuardRepo(),  # type: ignore[arg-type]
        config_repo=_FakeConfigRepo(),  # type: ignore[arg-type]
        invoker=lambda _arn, payload: (dispatched.append(payload), "req-1")[1],
        send_ws=lambda *_args: None,
        command_function_arn="arn:aws:lambda:us-east-1:111111111111:function:cmd:live",
    )
    assert resp["statusCode"] == 200
    assert len(dispatched) == 1
    assert "inject_fault" not in dispatched[0]


def test_staging_fault_injection_forwards_and_triggers_expired_token_and_ws_disconnect(monkeypatch):
    monkeypatch.setenv("ENABLE_FAULT_INJECTION", "true")

    dispatched: List[Dict[str, Any]] = []
    event = {
        "requestContext": {
            "routeKey": "$default",
            "connectionId": "conn-stage-1",
            "domainName": "example.execute-api.us-east-1.amazonaws.com",
            "stage": "ws",
        },
        "body": json.dumps(
            {
                "action": "talk",
                "apiKey": "k-1",
                "game": "sample",
                "inject_fault": "expired_token",
            }
        ),
    }
    resp = ws_app.handle_event(
        event,
        api_key_repo=_FakeApiKeyRepo(),  # type: ignore[arg-type]
        throttle_repo=_FakeThrottleRepo(),  # type: ignore[arg-type]
        guard_repo=_FakeGuardRepo(),  # type: ignore[arg-type]
        config_repo=_FakeConfigRepo(),  # type: ignore[arg-type]
        invoker=lambda _arn, payload: (dispatched.append(payload), "req-2")[1],
        send_ws=lambda *_args: None,
        command_function_arn="arn:aws:lambda:us-east-1:111111111111:function:cmd:live",
    )
    assert resp["statusCode"] == 200
    assert dispatched[0]["inject_fault"] == "expired_token"

    # Trigger expired_token fault inside command handler
    with active_fault_context("expired_token"):
        res = cmd_app.execute_game_command_with_control(
            action="talk",
            email="admin@example.com",
            game="sample",
            npc="warrior",
            endpoint="https://ws.example/ws",
            connection_id="conn-stage-1",
            account_repo=_FakeAccountRepo(),  # type: ignore[arg-type]
            verify_creds_fn=lambda c: c,
            send_ws=lambda *_args: None,
        )
    assert res["done"] is True
    assert res["payload"]["status"] == "ERROR"
    assert "expired" in res["payload"]["message"].lower()

    # Trigger ws_disconnect fault inside _default_send_ws -> must swallow cleanly without raising
    monkeypatch.setattr(cmd_app.boto3, "client", lambda *_a, **_k: object())
    with active_fault_context("ws_disconnect"):
        cmd_app._default_send_ws("https://ws.example/ws", "conn-stage-1", {"status": "OK"})


def test_cfn_throttled_fault_retries_cleanly_on_next_durable_poll(monkeypatch):
    monkeypatch.setenv("ENABLE_FAULT_INJECTION", "true")
    creds = _FakeAccountRepo().get_credentials("admin@example.com")

    class _HealthyCfn:
        def describe_stacks(self, StackName: str):
            return {"Stacks": [{"StackStatus": "CREATE_COMPLETE"}]}

        def describe_stack_events(self, StackName: str):
            return {"StackEvents": []}

    with active_fault_context("cfn_throttled"):
        poll1 = poll_setup_stack_once(creds, "aws-game-throttle-test", cfn_client=_HealthyCfn())
        poll2 = poll_setup_stack_once(creds, "aws-game-throttle-test", cfn_client=_HealthyCfn())

    assert poll1["status"] == "THROTTLED"
    assert poll2["status"] == "CREATE_COMPLETE"

    # Also verify real botocore Throttling ClientError is handled even when fault injection is off
    monkeypatch.setenv("ENABLE_FAULT_INJECTION", "false")

    class _ThrottlingCfn:
        def describe_stacks(self, StackName: str):
            raise ClientError(
                {"Error": {"Code": "Throttling", "Message": "Rate exceeded"}},
                "DescribeStacks",
            )

    poll_real_throttle = poll_setup_stack_once(creds, "aws-game-throttle-real", cfn_client=_ThrottlingCfn())
    assert poll_real_throttle["status"] == "THROTTLED"


def test_report_upload_fail_does_not_crash_failed_check(monkeypatch, tmp_path):
    monkeypatch.setenv("ENABLE_FAULT_INJECTION", "true")
    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))

    def _fake_run_phase_pytest(
        phase_id: str,
        game: str,
        task_id: str,
        *,
        child_env: Dict[str, str],
        timeout_seconds: Any,
        report_path: str,
        game_source_repo: Any,
        s3_client: Any,
    ) -> TestResult:
        Path(report_path).write_text("<html>failed report</html>", encoding="utf-8")
        return TestResult.TESTS_FAILED

    monkeypatch.setattr("common.services.test_runner.run_phase_pytest", _fake_run_phase_pytest)
    monkeypatch.setattr("common.services.test_runner.get_root_path", lambda _g: str(tmp_path))

    runner = TestRunner()
    creds = _FakeAccountRepo().get_credentials("admin@example.com")
    with active_fault_context("report_upload_fail"):
        code, report_url = runner.run_phase(
            email="admin@example.com",
            game="qa_chaos",
            task_id="020_check_fail_report",
            phase_id="check",
            session_data={"queue_name": "q1"},
            creds=creds,
        )

    assert code == TestResult.TESTS_FAILED
    assert report_url == ""


def test_qa_chaos_pack_static_validation_and_packaging(tmp_path):
    pack_root = Path(__file__).resolve().parent.parent / "qa_chaos_pack"
    game_dir = pack_root / "tests" / "qa_chaos"
    expected_tasks = [
        "010_setup_fail_rollback",
        "020_check_fail_report",
        "030_cleanup_delete_failed",
        "040_slow_setup_preempt",
    ]
    assert sorted(p.name for p in game_dir.iterdir() if p.is_dir()) == expected_tasks

    dummy_ctx = {
        "student_id": "adminqa",
        "aws_region": "us-east-1",
        "random_number": lambda a, b: 123,
        "random_name": lambda: "chaos",
        "stack_name": "aws-game-adminqa-setup",
        "answer_stack_name": "aws-game-adminqa-answer",
        "missing_log_group": "aws-game-qa-chaos-missing-lg-adminqa-123",
        "queue_name": "aws-game-adminqa-q-123",
        "setup_bucket_name": "aws-game-adminqa-bkt-12345",
        "setup_queue_name": "aws-game-adminqa-setupq-123",
        "answer_queue_name": "aws-game-adminqa-ansq-123",
    }

    for task_id in expected_tasks:
        tdir = game_dir / task_id
        session_raw = json.loads((tdir / "session.json").read_text(encoding="utf-8"))
        assert "stack_name" in session_raw and "answer_stack_name" in session_raw

        for py_file in tdir.glob("*.py"):
            ast.parse(py_file.read_text(encoding="utf-8"), filename=str(py_file))

        for cfn_name in ("setup.cfn.yaml", "answer.cfn.yaml", "wrong_answer.cfn.yaml"):
            cfn_path = tdir / cfn_name
            if not cfn_path.exists():
                continue
            rendered = Template(cfn_path.read_text(encoding="utf-8")).render(**dummy_ctx)
            parsed = cfnlint.decode.cfn_yaml.loads(rendered)
            assert isinstance(parsed, dict) and "Resources" in parsed

    # Verify task 020 has a distinct near-miss wrong_answer.cfn.yaml
    t020 = game_dir / "020_check_fail_report"
    assert (t020 / "wrong_answer.cfn.yaml").read_text(encoding="utf-8") != (t020 / "answer.cfn.yaml").read_text(
        encoding="utf-8"
    )

    # Verify upload_game_source packaging works cleanly for qa_chaos_pack
    zip_path = tmp_path / "qa_chaos.zip"
    build_game_source_zip(pack_root, zip_path, game="qa_chaos")
    with zipfile.ZipFile(zip_path) as zf:
        names = set(zf.namelist())
    assert "conftest.py" in names
    assert "helper/aws_cfn_helper.py" in names
    assert "tests/qa_chaos/010_setup_fail_rollback/setup.cfn.yaml" in names
    assert "tests/qa_chaos/020_check_fail_report/wrong_answer.cfn.yaml" in names
