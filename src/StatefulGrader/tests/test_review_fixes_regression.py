"""Regression tests for 2026-12-12 StatefulGrader backend code review fixes (#150, #152#7, #155)."""
from __future__ import annotations

import json
from pathlib import Path
import stat
from typing import Any, Dict, List
import zipfile

from botocore.exceptions import ClientError
import pytest

from common.aws_credentials import StudentAwsCredentials
from common.database import repositories as repos
from common.models.task_manifest import TaskManifest
from common.models.task_state import PhaseStatus, TaskState, TaskStatus
from common.pytest_runner import _safe_extract_zip, get_root_path, validate_identifier
from common.services.task_service import TaskService
from common.status import TestResult
from game_command_handler import app as cmd_app
from game_ws_handler.app import handle_event
from platform_api.app import (
    handle_aws_account,
    handle_get_last_failed_test,
    handle_get_passed_test,
    handle_reset_marks,
)
from scripts import clear_hint_used


class _FakeTaskRepo:
    def __init__(self) -> None:
        self.items: Dict[tuple[str, str], TaskState] = {}
        self.hints: Dict[tuple[str, str], str] = {}

    def get(self, email: str, game: str, task_id: str):
        st = self.items.get((email, f"{game}#{task_id}"))
        return TaskState.from_dict(st.to_dict()) if st else None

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

    def mark_hint_used(self, email: str, game: str, task_id: str, unlocked_at=None) -> str:
        key = (email, f"{game}#{task_id}")
        if key not in self.hints:
            self.hints[key] = unlocked_at or "2026-12-12T10:00:00+00:00"
        return self.hints[key]

    def get_hint_used_at(self, email: str, game: str, task_id: str):
        return self.hints.get((email, f"{game}#{task_id}"))

    def set_detailed_instruction_unlocked(self, email: str, game: str, task_id: str, unlocked_at: str) -> bool:
        st = self.items.get((email, f"{game}#{task_id}"))
        if not st or st.status != TaskStatus.IN_PROGRESS:
            return False
        st.detailed_instruction_unlocked = True
        st.detailed_instruction_unlocked_at = st.detailed_instruction_unlocked_at or unlocked_at
        return True


class _FakePassedRepo:
    def __init__(self) -> None:
        self.records: Dict[tuple[str, str], Dict[str, Any]] = {}

    def record_pass_once(self, *, email: str, test_name: str, marks: int, log_url: str = "", full_marks=None, hint_used: bool = False):
        self.records.setdefault(
            (email, test_name),
            {"marks": marks, "full_marks": full_marks, "hint_used": hint_used, "log_url": log_url},
        )


class _FakeFailedRepo:
    def __init__(self) -> None:
        self.records: List[Dict[str, Any]] = []

    def record_failure(self, **kwargs: Any) -> None:
        self.records.append(kwargs)


class _NoopSourceRepo:
    def get(self, _game: str):
        return None


class _FakeAcctRepo:
    def __init__(self, creds: StudentAwsCredentials) -> None:
        self.creds = creds

    def get_credentials(self, _email: str) -> StudentAwsCredentials:
        return self.creds


def _make_task(
    tmp_path: Path,
    game: str,
    task_id: str,
    *,
    with_setup_resources: bool = True,
    cleanup_code: str = "def test_cleanup(): pass\n",
    marks: int = 20,
) -> Path:
    tdir = tmp_path / game / "tests" / game / task_id
    tdir.mkdir(parents=True, exist_ok=True)
    (tdir / "session.json").write_text(
        json.dumps(
            {
                "bucket_name": f"bkt-{task_id}-{{{{random_number(100,999)}}}}",
                "stack_name": f"aws-game-{task_id}-setup",
                "answer_stack_name": f"aws-game-{task_id}-answer",
            }
        ),
        encoding="utf-8",
    )
    (tdir / "challenge.md").write_text(f"Challenge for {task_id}: {{{{bucket_name}}}}", encoding="utf-8")
    (tdir / "instruction.md").write_text(f"SECRET_STEPS for {task_id}: {{{{bucket_name}}}}", encoding="utf-8")
    (tdir / "metadata.json").write_text(json.dumps({"marks": marks, "difficulty": "beginner"}), encoding="utf-8")
    if with_setup_resources:
        (tdir / "setup.cfn.yaml").write_text(
            "AWSTemplateFormatVersion: '2010-09-09'\nResources:\n  B:\n    Type: AWS::S3::Bucket\n",
            encoding="utf-8",
        )
    else:
        (tdir / "setup.cfn.yaml").write_text("AWSTemplateFormatVersion: '2010-09-09'\nResources: {}\n", encoding="utf-8")
    for fname in ("test_01_setup.py", "test_05_check.py"):
        (tdir / fname).write_text("def test_ok(): pass\n", encoding="utf-8")
    (tdir / "test_06_cleanup.py").write_text(cleanup_code, encoding="utf-8")
    return tdir


# ---------------------------------------------------------------------------
# Finding #1 (Critical) & #152 item 7: Path traversal & zip extraction safety
# ---------------------------------------------------------------------------


def test_path_traversal_blocked_across_ws_command_manifest_and_runner(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))
    _make_task(tmp_path, "sample", "001_ok")
    _make_task(tmp_path, "exam_secret", "999_secret")

    with pytest.raises(ValueError):
        validate_identifier("../outside", "game")
    with pytest.raises(ValueError):
        get_root_path("../outside")
    with pytest.raises(ValueError):
        TaskManifest.load("sample", "../../../exam_secret/tests/exam_secret/999_secret", game_source_repo=_NoopSourceRepo())

    # WS handler rejects path-traversal task_id and game with 400
    class _KeyRepo:
        def get_email(self, _k: str) -> str:
            return "alice@example.com"

    bad_tid = handle_event(
        {
            "requestContext": {"routeKey": "$default", "connectionId": "c1", "domainName": "ws.x", "stage": "ws"},
            "body": json.dumps(
                {
                    "action": "accessible-start",
                    "apiKey": "k",
                    "game": "sample",
                    "task_id": "../../../exam_secret/tests/exam_secret/999_secret",
                }
            ),
        },
        api_key_repo=_KeyRepo(),
        send_ws=lambda *_: None,
    )
    assert bad_tid["statusCode"] == 400

    bad_game = handle_event(
        {
            "requestContext": {"routeKey": "$default", "connectionId": "c1", "domainName": "ws.x", "stage": "ws"},
            "body": json.dumps({"action": "talk", "apiKey": "k", "game": "../exam_secret"}),
        },
        api_key_repo=_KeyRepo(),
        send_ws=lambda *_: None,
    )
    assert bad_game["statusCode"] == 400

    # Command handler also rejects unknown/traversing task_id directly
    creds = StudentAwsCredentials("alice@example.com", "123456789012", "AK", "SK", "ST", "us-east-1")
    svc = TaskService(task_repo=_FakeTaskRepo(), game_source_repo=_NoopSourceRepo())
    err = cmd_app.execute_game_command(
        action="accessible-start",
        email="alice@example.com",
        game="sample",
        npc="warrior",
        task_id="../../../exam_secret/tests/exam_secret/999_secret",
        endpoint="https://ws",
        connection_id="c1",
        task_service=svc,
        account_repo=_FakeAcctRepo(creds),
        verify_creds_fn=lambda c: c,
        send_ws=lambda *_: None,
    )
    assert err["status"] == "ERROR"


def test_safe_extract_zip_rejects_absolute_paths_symlinks_and_zip_bombs(tmp_path: Path):
    # 1. Single-entry absolute path must be rejected (not silently stripped to relative!)
    abs_zip = tmp_path / "abs.zip"
    with zipfile.ZipFile(abs_zip, "w") as zf:
        zf.writestr("/tmp/pwn_abs.txt", "evil")
    with pytest.raises(ValueError, match="Unsafe zip path"):
        _safe_extract_zip(abs_zip, tmp_path / "out_abs")

    # 2. Unix symlink entry must be rejected
    sym_zip = tmp_path / "sym.zip"
    with zipfile.ZipFile(sym_zip, "w") as zf:
        zi = zipfile.ZipInfo("repo/link.txt")
        zi.external_attr = (stat.S_IFLNK | 0o777) << 16
        zf.writestr(zi, "/etc/passwd")
    with pytest.raises(ValueError, match="Unsafe zip symlink"):
        _safe_extract_zip(sym_zip, tmp_path / "out_sym")

    # 3. File count cap and uncompressed size cap
    many_zip = tmp_path / "many.zip"
    with zipfile.ZipFile(many_zip, "w") as zf:
        for i in range(5):
            zf.writestr(f"f{i}.txt", "hello")
    with pytest.raises(ValueError, match="maximum file count"):
        _safe_extract_zip(many_zip, tmp_path / "out_many", max_files=3)

    big_zip = tmp_path / "big.zip"
    with zipfile.ZipFile(big_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("big.txt", "A" * 4096)
    with pytest.raises(ValueError, match="maximum uncompressed size"):
        _safe_extract_zip(big_zip, tmp_path / "out_big", max_uncompressed_bytes=1024)


# ---------------------------------------------------------------------------
# Finding #2 (Critical): Concurrent unlock_instruction vs execute_phase race
# ---------------------------------------------------------------------------


def test_concurrent_unlock_during_execute_phase_never_awards_full_marks(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))
    _make_task(tmp_path, "sample", "001_race", marks=20)
    creds = StudentAwsCredentials("alice@example.com", "123456789012", "AK", "SK", "ST", "us-east-1")
    repo = _FakeTaskRepo()
    passed = _FakePassedRepo()

    class _RacingRunner:
        def __init__(self) -> None:
            self.calls = 0

        def run_phase(self, *, email, game, task_id, phase_id, **_kwargs):
            self.calls += 1
            if phase_id == "check" and self.calls == 1:
                # Student unlocks detailed guide WHILE check #1 is in flight
                svc.unlock_detailed_instruction(email=email, game=game, task_id=task_id)
                return TestResult.TESTS_FAILED, ""
            return TestResult.OK, ""

    class _FakeCfn:
        def describe_stacks(self, StackName: str):
            return {"Stacks": [{"StackStatus": "CREATE_COMPLETE"}]}

        def delete_stack(self, StackName: str):
            return {}

    svc = TaskService(
        task_repo=repo,
        game_source_repo=_NoopSourceRepo(),
        passed_repo=passed,
        failed_repo=_FakeFailedRepo(),
        test_runner=_RacingRunner(),
        cfn_client=_FakeCfn(),
    )
    svc.start_task(email="alice@example.com", game="sample", task_id="001_race", npc="warrior", creds=creds)
    svc.record_phase_outcome(
        email="alice@example.com", game="sample", task_id="001_race", phase_id="setup", result_code=TestResult.OK
    )

    # Check #1 fails after mid-run unlock -> state must retain detailed_instruction_unlocked=True
    svc.execute_phase(email="alice@example.com", game="sample", task_id="001_race", creds=creds)
    st_after_fail = repo.get("alice@example.com", "sample", "001_race")
    assert st_after_fail is not None and st_after_fail.detailed_instruction_unlocked is True

    # Check #2 passes -> must award 50% marks (10/20) and record HintUsed=True
    res2 = svc.execute_phase(email="alice@example.com", game="sample", task_id="001_race", creds=creds)
    comp = svc.complete_task(
        email="alice@example.com",
        game="sample",
        task_id="001_race",
        state=res2["state"],
        manifest=res2["manifest"],
        creds=creds,
    )
    assert comp["points_earned"] == 10
    assert comp["full_marks"] == 20
    assert comp["hint_used"] is True
    assert passed.records[("alice@example.com", "stateful:sample:001_race")]["marks"] == 10
    assert passed.records[("alice@example.com", "stateful:sample:001_race")]["hint_used"] is True


# ---------------------------------------------------------------------------
# Finding #4 (High): run_cleanup executes test_06_cleanup.py when boto3 is used
# ---------------------------------------------------------------------------


def test_run_cleanup_runs_custom_boto3_cleanup_on_modify_tasks(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))
    _make_task(
        tmp_path,
        "sample",
        "209_s3_modify",
        with_setup_resources=True,
        cleanup_code="import boto3\ndef test_cleanup(json_input):\n    boto3.client('s3')\n",
    )
    creds = StudentAwsCredentials("alice@example.com", "123456789012", "AK", "SK", "ST", "us-east-1")
    ran_phases: List[str] = []

    class _SpyRunner:
        def run_phase(self, *, phase_id: str, **_kwargs):
            ran_phases.append(phase_id)
            return TestResult.OK, ""

    class _SpyCfn:
        def __init__(self) -> None:
            self.deleted: List[str] = []

        def describe_stacks(self, StackName: str):
            return {"Stacks": [{"StackStatus": "CREATE_COMPLETE"}]}

        def delete_stack(self, StackName: str):
            self.deleted.append(StackName)
            return {}

    cfn = _SpyCfn()
    svc = TaskService(
        task_repo=_FakeTaskRepo(),
        game_source_repo=_NoopSourceRepo(),
        passed_repo=_FakePassedRepo(),
        failed_repo=_FakeFailedRepo(),
        test_runner=_SpyRunner(),
        cfn_client=cfn,
    )
    st, mf = svc.start_task(email="alice@example.com", game="sample", task_id="209_s3_modify", npc="warrior", creds=creds)
    ok, _note = svc.run_cleanup(
        email="alice@example.com", game="sample", task_id="209_s3_modify", state=st, manifest=mf, creds=creds
    )
    assert ok is True
    assert ran_phases == ["cleanup"]
    assert cfn.deleted == []


# ---------------------------------------------------------------------------
# Finding #5 (High): Stale durable CFN poll after reset + fresh talk
# ---------------------------------------------------------------------------


def test_stale_durable_poll_after_reset_and_restart_does_not_corrupt_new_attempt(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))
    _make_task(tmp_path, "sample", "001_rds")
    creds = StudentAwsCredentials("alice@example.com", "123456789012", "AK", "SK", "ST", "us-east-1")

    class _AbsentCfn:
        def describe_stacks(self, StackName: str):
            raise ClientError(
                {"Error": {"Code": "ValidationError", "Message": f"Stack {StackName} does not exist"}},
                "DescribeStacks",
            )

    repo = _FakeTaskRepo()
    failed = _FakeFailedRepo()
    svc = TaskService(
        task_repo=repo,
        game_source_repo=_NoopSourceRepo(),
        passed_repo=_FakePassedRepo(),
        failed_repo=failed,
        cfn_client=_AbsentCfn(),
    )
    st_old, _ = svc.start_task(email="alice@example.com", game="sample", task_id="001_rds", npc="warrior", creds=creds)
    old_stack = st_old.session_data["stack_name"]
    svc.reset_task(email="alice@example.com", game="sample", task_id="001_rds", creds=None)
    st_new, _ = svc.start_task(email="alice@example.com", game="sample", task_id="001_rds", npc="warrior", creds=creds)
    assert st_new.session_data["stack_name"] != old_stack

    res = cmd_app.poll_async_cfn_setup(
        action="talk",
        email="alice@example.com",
        game="sample",
        endpoint="https://ws",
        connection_id="c1",
        request_id="r1",
        wait_info={
            "task_id": "001_rds",
            "stack_name": old_stack,
            "reset_count": 0,
            "mode": "CREATE_IN_PROGRESS",
            "run_ready_after": True,
            "started_epoch": 1,
        },
        task_service=svc,
        account_repo=_FakeAcctRepo(creds),
        verify_creds_fn=lambda c: c,
        send_ws=lambda *_: None,
    )
    assert res["done"] is True
    assert res.get("stale") is True
    st_after = repo.get("alice@example.com", "sample", "001_rds")
    assert st_after is not None
    assert st_after.current_phase_id == "setup"
    assert st_after.phase_states.get("setup") is None or st_after.phase_states["setup"].status != PhaseStatus.FAILED
    assert failed.records == []


# ---------------------------------------------------------------------------
# Finding #6 (High): ExecutionGuardRepository owner-token release & renew
# ---------------------------------------------------------------------------


def test_execution_guard_owner_token_prevents_stale_release_and_supports_renew():
    class _CondGuardTable:
        def __init__(self) -> None:
            self.items: Dict[str, Dict[str, Any]] = {}

        def get_item(self, Key: Dict[str, Any]):
            it = self.items.get(Key["scope_key"])
            return {"Item": dict(it)} if it else {}

        def put_item(self, Item: Dict[str, Any], **kwargs: Any):
            self.items[Item["scope_key"]] = dict(Item)
            return {}

        def update_item(self, Key: Dict[str, Any], **kwargs: Any):
            it = self.items.get(Key["scope_key"])
            vals = kwargs.get("ExpressionAttributeValues") or {}
            if not it or (":lid" in vals and it.get("lease_id") != vals[":lid"]):
                raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")
            it["expires_at"] = vals[":exp"]
            return {}

        def delete_item(self, Key: Dict[str, Any], **kwargs: Any):
            it = self.items.get(Key["scope_key"])
            vals = kwargs.get("ExpressionAttributeValues") or {}
            if ":lid" in vals and (not it or it.get("lease_id") != vals[":lid"]):
                raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "DeleteItem")
            self.items.pop(Key["scope_key"], None)
            return {}

    tbl = _CondGuardTable()

    class _Ddb:
        def Table(self, _name: str):
            return tbl

    guards = repos.ExecutionGuardRepository("GuardTable", dynamodb=_Ddb())
    assert guards.acquire("k1", email="a@b.c", channel="ws", action="talk", ttl_seconds=60, lease_id="lease-A")
    # Preempted by reset (lease-B)
    assert guards.acquire(
        "k1", email="a@b.c", channel="ws", action="reset", ttl_seconds=120, force_stale_seconds=0, lease_id="lease-B"
    )
    # Stale lease-A CANNOT renew or release lease-B's lock
    assert guards.renew("k1", ttl_seconds=600, lease_id="lease-A") is False
    guards.release("k1", lease_id="lease-A")
    active = guards.get_active("k1")
    assert active is not None and active["lease_id"] == "lease-B"

    # Lease-B CAN renew and release its own lock
    assert guards.renew("k1", ttl_seconds=600, lease_id="lease-B") is True
    guards.release("k1", lease_id="lease-B")
    assert guards.get_active("k1") is None


# ---------------------------------------------------------------------------
# Findings #7 & #8 (Medium): Completed/skipped task guards on accessible-* & unlock
# ---------------------------------------------------------------------------


def test_completed_and_skipped_task_guards_on_accessible_and_unlock(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))
    _make_task(tmp_path, "sample", "001_done", marks=20)
    creds = StudentAwsCredentials("alice@example.com", "123456789012", "AK", "SK", "ST", "us-east-1")
    repo = _FakeTaskRepo()

    class _OkRunner:
        def run_phase(self, **_kwargs):
            return TestResult.OK, ""

    svc = TaskService(
        task_repo=repo,
        game_source_repo=_NoopSourceRepo(),
        passed_repo=_FakePassedRepo(),
        failed_repo=_FakeFailedRepo(),
        test_runner=_OkRunner(),
    )

    # Skip task without starting -> unlock_instruction must be rejected
    svc.skip_task(email="alice@example.com", game="sample", task_id="001_done", creds=None)
    res_unlock_skip = cmd_app.execute_game_command(
        action="unlock_instruction",
        email="alice@example.com",
        game="sample",
        npc="warrior",
        task_id="001_done",
        endpoint="https://ws",
        connection_id="c1",
        task_service=svc,
        account_repo=_FakeAcctRepo(creds),
        verify_creds_fn=lambda c: c,
        send_ws=lambda *_: None,
    )
    assert res_unlock_skip["status"] == "ERROR"
    assert "SECRET_STEPS" not in json.dumps(res_unlock_skip)

    # Restart skipped task and complete it
    cmd_app.execute_game_command(
        action="accessible-start",
        email="alice@example.com",
        game="sample",
        npc="accessible-exercise",
        task_id="001_done",
        endpoint="https://ws",
        connection_id="c1",
        task_service=svc,
        account_repo=_FakeAcctRepo(creds),
        verify_creds_fn=lambda c: c,
        send_ws=lambda *_: None,
    )
    svc.record_phase_outcome(email="alice@example.com", game="sample", task_id="001_done", phase_id="setup", result_code=TestResult.OK)
    r_chk = svc.execute_phase(email="alice@example.com", game="sample", task_id="001_done", creds=creds)
    svc.complete_task(
        email="alice@example.com", game="sample", task_id="001_done", state=r_chk["state"], manifest=r_chk["manifest"], creds=creds
    )

    # accessible-start and accessible-run on COMPLETED task must NOT overwrite or crash
    r_as = cmd_app.execute_game_command(
        action="accessible-start",
        email="alice@example.com",
        game="sample",
        npc="accessible-exercise",
        task_id="001_done",
        endpoint="https://ws",
        connection_id="c1",
        task_service=svc,
        account_repo=_FakeAcctRepo(creds),
        verify_creds_fn=lambda c: c,
        send_ws=lambda *_: None,
    )
    assert r_as["status"] == "COMPLETED"
    r_ar = cmd_app.execute_game_command(
        action="accessible-run",
        email="alice@example.com",
        game="sample",
        npc="accessible-exercise",
        task_id="001_done",
        endpoint="https://ws",
        connection_id="c1",
        task_service=svc,
        account_repo=_FakeAcctRepo(creds),
        verify_creds_fn=lambda c: c,
        send_ws=lambda *_: None,
    )
    assert r_ar["status"] == "COMPLETED"
    st_final = repo.get("alice@example.com", "sample", "001_done")
    assert st_final is not None and st_final.status == TaskStatus.COMPLETED and st_final.total_points == 20

    # unlock_instruction on already-COMPLETED task must be rejected and NOT write HINT_USED#
    r_un = cmd_app.execute_game_command(
        action="unlock_instruction",
        email="alice@example.com",
        game="sample",
        npc="warrior",
        task_id="001_done",
        endpoint="https://ws",
        connection_id="c1",
        task_service=svc,
        account_repo=_FakeAcctRepo(creds),
        verify_creds_fn=lambda c: c,
        send_ws=lambda *_: None,
    )
    assert r_un["status"] == "ERROR"
    assert repo.get_hint_used_at("alice@example.com", "sample", "001_done") is None


# ---------------------------------------------------------------------------
# Finding #9 (Medium): All report URLs re-signed (jsonResultUrl, xmlResultUrl, talk resume)
# ---------------------------------------------------------------------------


def test_presigned_urls_refreshed_for_json_xml_and_resumed_talk(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path))
    monkeypatch.setenv("TEST_RESULT_BUCKET", "my-reports-bucket")

    class _FakeS3:
        def generate_presigned_url(self, _op: str, Params: Dict[str, Any], ExpiresIn: int) -> str:
            return f"https://fresh.example/{Params['Bucket']}/{Params['Key']}?exp={ExpiresIn}"

    old_url = "https://my-reports-bucket.s3.amazonaws.com/stateful/sample/alice/r.html?X-Amz-Security-Token=OLD"
    from tests.test_platform_api import _FakeApiGw, _MemoryDynamo, _MemoryTable

    lookup = _MemoryTable([{"ApiKey": "k-alice", "Email": "alice@example.com"}], pk="ApiKey")
    passed = _MemoryTable(
        [{"User": "alice@example.com", "Test": "stateful:sample:t1", "Marks": 20, "Time": "20261212000000",
          "LogUrl": old_url, "JsonResultUrl": old_url, "XmlResultUrl": old_url}],
        pk="User", sk="Test",
    )
    failed = _MemoryTable(
        [{"User": "alice@example.com", "TestTime": "20261212000000", "Test": "stateful:sample:t2", "Time": "20261212000000",
          "LogUrl": old_url, "JsonResultUrl": old_url, "XmlResultUrl": old_url}],
        pk="User", sk="TestTime",
    )
    ddb = _MemoryDynamo({"ApiKeyLookupTable": lookup, "PassedTestTable": passed, "FailedTestTable": failed})
    s3 = _FakeS3()

    rp = json.loads(
        handle_get_passed_test(
            {"headers": {"x-api-key": "k-alice"}},
            dynamodb=ddb, apigw_client=_FakeApiGw(), passed_table_name="PassedTestTable",
            lookup_table_name="ApiKeyLookupTable", s3_client=s3, report_bucket_name="my-reports-bucket",
        )["body"]
    )[0]
    assert rp["logUrl"].startswith("https://fresh.example/")
    assert rp["jsonResultUrl"].startswith("https://fresh.example/")
    assert rp["xmlResultUrl"].startswith("https://fresh.example/")

    rf = json.loads(
        handle_get_last_failed_test(
            {"headers": {"x-api-key": "k-alice"}},
            dynamodb=ddb, apigw_client=_FakeApiGw(), failed_table_name="FailedTestTable",
            lookup_table_name="ApiKeyLookupTable", s3_client=s3, report_bucket_name="my-reports-bucket",
        )["body"]
    )
    assert rf["logUrl"].startswith("https://fresh.example/")
    assert rf["jsonResultUrl"].startswith("https://fresh.example/")
    assert rf["xmlResultUrl"].startswith("https://fresh.example/")

    # Resumed talk(intent="start") refreshes stored failed report_url
    _make_task(tmp_path, "sample", "001_fail")
    creds = StudentAwsCredentials("alice@example.com", "123456789012", "AK", "SK", "ST", "us-east-1")
    repo = _FakeTaskRepo()
    svc = TaskService(task_repo=repo, game_source_repo=_NoopSourceRepo(), s3_client=s3)
    svc.start_task(email="alice@example.com", game="sample", task_id="001_fail", npc="warrior", creds=creds)
    svc.record_phase_outcome(email="alice@example.com", game="sample", task_id="001_fail", phase_id="setup", result_code=TestResult.OK)
    svc.record_phase_outcome(
        email="alice@example.com", game="sample", task_id="001_fail", phase_id="check",
        result_code=TestResult.TESTS_FAILED, report_url=old_url,
    )
    resumed = cmd_app.execute_game_command(
        action="talk", intent="start", email="alice@example.com", game="sample", npc="warrior",
        endpoint="https://ws", connection_id="c1", task_service=svc, account_repo=_FakeAcctRepo(creds),
        verify_creds_fn=lambda c: c, send_ws=lambda *_: None,
    )
    assert resumed["report_url"].startswith("https://fresh.example/")


# ---------------------------------------------------------------------------
# User Decision #1 + Instructor CLI: scripts/clear_hint_used.py
# ---------------------------------------------------------------------------


def test_clear_hint_used_admin_cli_dry_run_single_and_all():
    from tests.test_platform_api import _MemoryDynamo, _MemoryTable

    tasks = _MemoryTable(
        [
            {"email": "alice@example.com", "gameTask": "sample#001_a", "game": "sample", "task_id": "001_a",
             "npc": "warrior", "status": "in_progress", "detailed_instruction_unlocked": True,
             "detailed_instruction_unlocked_at": "2026-12-12T01:00:00+00:00",
             "created_at": "2026-12-12T00:00:00+00:00", "updated_at": "2026-12-12T01:00:00+00:00"},
            {"email": "alice@example.com", "gameTask": "HINT_USED#sample#001_a", "game": "sample", "task_id": "001_a",
             "unlocked_at": "2026-12-12T01:00:00+00:00"},
            {"email": "alice@example.com", "gameTask": "HINT_USED#game01#101_b", "game": "game01", "task_id": "101_b",
             "unlocked_at": "2026-12-12T02:00:00+00:00"},
        ],
        pk="email",
        sk="gameTask",
    )
    # Enhance _MemoryTable.query to honor begins_with on sort key
    orig_query = tasks.query

    def _query_with_begins(**kwargs: Any):
        kce = kwargs.get("KeyConditionExpression")
        if hasattr(kce, "_values") and len(kce._values) == 2 and hasattr(kce._values[0], "_values"):
            email_val = kce._values[0]._values[1]
            prefix = kce._values[1]._values[1]
            return {
                "Items": [
                    dict(it)
                    for it in tasks.items
                    if it.get("email") == email_val and str(it.get("gameTask", "")).startswith(prefix)
                ]
            }
        return orig_query(**kwargs)

    tasks.query = _query_with_begins  # type: ignore[assignment]
    ddb = _MemoryDynamo({"TaskStateTable": tasks})

    # Dry-run does not mutate
    dry = clear_hint_used.clear_hints(
        table_name="TaskStateTable", email="alice@example.com", game="sample", task_id="001_a", dry_run=True, dynamodb=ddb
    )
    assert len(dry) == 1
    assert any(it["gameTask"] == "HINT_USED#sample#001_a" for it in tasks.items)

    # Clear single task removes HINT_USED# and clears flag on matching TaskState
    cleared_one = clear_hint_used.clear_hints(
        table_name="TaskStateTable", email="alice@example.com", game="sample", task_id="001_a", dynamodb=ddb
    )
    assert len(cleared_one) == 1
    assert not any(it["gameTask"] == "HINT_USED#sample#001_a" for it in tasks.items)
    st_row = [it for it in tasks.items if it["gameTask"] == "sample#001_a"][0]
    assert st_row["detailed_instruction_unlocked"] is False
    assert any(it["gameTask"] == "HINT_USED#game01#101_b" for it in tasks.items)

    # Clear --all removes remaining HINT_USED# records
    cleared_all = clear_hint_used.clear_hints(
        table_name="TaskStateTable", email="alice@example.com", clear_all=True, dynamodb=ddb
    )
    assert len(cleared_all) == 1
    assert not any(it["gameTask"].startswith("HINT_USED#") for it in tasks.items)


# ---------------------------------------------------------------------------
# User Decision #2 + Finding #10: POST /awsaccount JSON + transactional lock
# ---------------------------------------------------------------------------


def test_aws_account_post_json_and_conditional_uniqueness_lock():
    from tests.test_platform_api import _FakeApiGw, _MemoryDynamo, _MemoryTable

    lookup = _MemoryTable(
        [{"ApiKey": "k-alice", "Email": "alice@example.com"}, {"ApiKey": "k-bob", "Email": "bob@example.com"}],
        pk="ApiKey",
    )
    accounts = _MemoryTable(pk="User")

    # Simulate real DynamoDB meta.client.transact_write_items uniqueness enforcement
    lock_owners: Dict[str, str] = {}

    class _FakeClient:
        def transact_write_items(self, TransactItems: List[Dict[str, Any]]):
            lock_put = TransactItems[0]["Put"]["Item"]
            user_put = TransactItems[1]["Put"]["Item"]
            lock_key = lock_put["User"]["S"]
            owner = lock_put["OwnerEmail"]["S"]
            if lock_key in lock_owners and lock_owners[lock_key] != owner:
                raise ClientError(
                    {"Error": {"Code": "TransactionCanceledException", "Message": "ConditionalCheckFailed"}},
                    "TransactWriteItems",
                )
            lock_owners[lock_key] = owner
            accounts.put_item(
                Item={
                    "User": user_put["User"]["S"],
                    "AwsAccountNumber": user_put["AwsAccountNumber"]["S"],
                    "AccessKeyId": user_put["AccessKeyId"]["S"],
                    "SecretAccessKey": user_put["SecretAccessKey"]["S"],
                    "SessionToken": user_put["SessionToken"]["S"],
                    "Time": user_put["Time"]["S"],
                }
            )
            return {}

    class _Meta:
        client = _FakeClient()

    accounts.meta = _Meta()  # type: ignore[attr-defined]
    ddb = _MemoryDynamo({"ApiKeyLookupTable": lookup, "AwsAccountTable": accounts})
    apigw = _FakeApiGw()

    # Alice binds account 555566667777 via POST JSON (accepting aws_access_key_id alias too)
    r1 = handle_aws_account(
        {
            "httpMethod": "POST",
            "headers": {"x-api-key": "k-alice"},
            "body": json.dumps(
                {"aws_access_key_id": "AK1", "aws_secret_access_key": "SK1", "aws_session_token": "ST1"}
            ),
        },
        dynamodb=ddb,
        apigw_client=apigw,
        get_account_number=lambda *_: "555566667777",
        aws_account_table_name="AwsAccountTable",
        lookup_table_name="ApiKeyLookupTable",
    )
    assert r1["statusCode"] == 200
    assert "newly registered" in json.loads(r1["body"])

    # Even if eventually-consistent GSI returns empty, Bob is blocked by atomic ACCOUNT# lock!
    accounts.query = lambda **_kw: {"Items": []}  # type: ignore[assignment]
    r2 = handle_aws_account(
        {
            "httpMethod": "POST",
            "headers": {"x-api-key": "k-bob"},
            "body": json.dumps(
                {"aws_access_key": "AK2", "aws_secret_access_key": "SK2", "aws_session_token": "ST2"}
            ),
        },
        dynamodb=ddb,
        apigw_client=apigw,
        get_account_number=lambda *_: "555566667777",
        aws_account_table_name="AwsAccountTable",
        lookup_table_name="ApiKeyLookupTable",
    )
    assert r2["statusCode"] == 200
    assert "not allowed to share aws account" in json.loads(r2["body"])

    # Non-GET/POST method rejected with 405
    r_del = handle_aws_account(
        {"httpMethod": "DELETE", "headers": {"x-api-key": "k-alice"}},
        dynamodb=ddb,
        apigw_client=apigw,
        aws_account_table_name="AwsAccountTable",
        lookup_table_name="ApiKeyLookupTable",
    )
    assert r_del["statusCode"] == 405


def test_keygen_accepts_post_json_and_x_secret_hash_header_alongside_query():
    from platform_api.app import handle_keygen
    from tests.test_platform_api import _FakeApiGw, _MemoryDynamo, _MemoryTable

    lookup = _MemoryTable(pk="ApiKey")
    ddb = _MemoryDynamo({"ApiKeyLookupTable": lookup})
    apigw = _FakeApiGw()

    # POST /keygen with JSON body
    r_post = handle_keygen(
        {
            "httpMethod": "POST",
            "body": json.dumps({"email": "student@example.com", "hash": "my-secret-hash"}),
        },
        apigw_client=apigw,
        dynamodb=ddb,
        secret_hash="my-secret-hash",
        rest_api_id="api-1",
        usage_plan_id="plan-1",
        lookup_table_name="ApiKeyLookupTable",
    )
    assert r_post["statusCode"] == 200
    assert r_post["body"]

    # GET /keygen with x-secret-hash header (no ?hash= in URL)
    r_hdr = handle_keygen(
        {
            "httpMethod": "GET",
            "headers": {"x-secret-hash": "my-secret-hash"},
            "queryStringParameters": {"email": "student@example.com"},
        },
        apigw_client=apigw,
        dynamodb=ddb,
        secret_hash="my-secret-hash",
        rest_api_id="api-1",
        usage_plan_id="plan-1",
        lookup_table_name="ApiKeyLookupTable",
    )
    assert r_hdr["statusCode"] == 200
    assert r_hdr["body"] == r_post["body"]
