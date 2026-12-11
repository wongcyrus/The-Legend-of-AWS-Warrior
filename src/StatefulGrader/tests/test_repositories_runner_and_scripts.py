"""Unit tests for DynamoDB repositories, S3/zip pytest runner, durable invoker, and admin CLIs."""
from datetime import datetime, timezone
from decimal import Decimal
import json
from pathlib import Path
import subprocess
from typing import Any, Dict, List
import zipfile

from botocore.exceptions import ClientError
import pytest

from common.aws_credentials import MissingAwsAccountError, StudentAwsCredentials
from common.database import repositories as repos
from common.durable_invoker import invoke_async_command
from common.models.task_state import TaskState, TaskStatus
from common.pytest_runner import (
    _parse_s3_uri,
    _safe_extract_zip,
    build_source_fingerprint,
    get_tasks,
    get_tests,
    run_phase_pytest,
)
from common.s3 import sanitize_email_key, upload_test_report
from common.services.test_runner import TestRunner
from common.status import GamePhrase, TestResult
from scripts import manage_grader_config, upload_game_source


class _MemoryTable:
    def __init__(self, key_fields: tuple[str, ...]) -> None:
        self.key_fields = key_fields
        self.items: Dict[tuple, Dict[str, Any]] = {}
        self.fail_next: Exception | None = None
        self.conditional_fail_on_existing: bool = False

    def _k(self, d: Dict[str, Any]) -> tuple:
        return tuple(d[f] for f in self.key_fields)

    def get_item(self, Key: Dict[str, Any]) -> Dict[str, Any]:
        if self.fail_next:
            exc, self.fail_next = self.fail_next, None
            raise exc
        item = self.items.get(self._k(Key))
        return {"Item": dict(item)} if item is not None else {}

    def put_item(self, Item: Dict[str, Any], **kwargs: Any) -> Dict[str, Any]:
        if self.fail_next:
            exc, self.fail_next = self.fail_next, None
            raise exc
        key = self._k(Item)
        if self.conditional_fail_on_existing and key in self.items:
            raise ClientError(
                {"Error": {"Code": "ConditionalCheckFailedException", "Message": "exists"}},
                "PutItem",
            )
        self.items[key] = dict(Item)
        return {}

    def delete_item(self, Key: Dict[str, Any]) -> Dict[str, Any]:
        if self.fail_next:
            exc, self.fail_next = self.fail_next, None
            raise exc
        self.items.pop(self._k(Key), None)
        return {}

    def query(self, **kwargs: Any) -> Dict[str, Any]:
        if self.fail_next:
            exc, self.fail_next = self.fail_next, None
            raise exc
        items = [dict(v) for v in self.items.values()]
        kce = kwargs.get("KeyConditionExpression")
        if kce is not None and hasattr(kce, "_values"):
            vals = kce._values
            if len(vals) == 2 and hasattr(vals[0], "name"):
                items = [i for i in items if i.get(vals[0].name) == vals[1]]
        return {"Items": items}


class _MemoryDdb:
    def __init__(self, tables: Dict[str, _MemoryTable]) -> None:
        self._tables = tables

    def Table(self, name: str) -> _MemoryTable:
        return self._tables[name]


def test_dynamodb_repositories_full_crud_and_error_paths(monkeypatch):
    tables = {
        "ApiKeyLookupTable": _MemoryTable(("ApiKey",)),
        "AwsAccountTable": _MemoryTable(("User",)),
        "PassedTestTable": _MemoryTable(("User", "Test")),
        "FailedTestTable": _MemoryTable(("User", "TestTime")),
        "TaskStateTable": _MemoryTable(("email", "gameTask")),
        "GameSourceTable": _MemoryTable(("game",)),
        "GraderConfigTable": _MemoryTable(("kind", "id")),
        "WebSocketThrottleTable": _MemoryTable(("scope_key",)),
        "WebSocketExecutionGuardTable": _MemoryTable(("scope_key",)),
    }
    ddb = _MemoryDdb(tables)

    # _to_plain_python Decimal conversions
    assert repos._to_plain_python({"a": Decimal("5"), "b": [Decimal("2.5")]}) == {"a": 5, "b": [2.5]}

    # ApiKeyLookupRepository
    tables["ApiKeyLookupTable"].put_item(Item={"ApiKey": "k-123", "Email": "std@example.com"})
    api_repo = repos.ApiKeyLookupRepository("ApiKeyLookupTable", dynamodb=ddb)
    assert api_repo.get_email("k-123") == "std@example.com"
    with pytest.raises(ValueError, match="Missing API key"):
        api_repo.get_email("  ")
    with pytest.raises(ValueError, match="Invalid API key"):
        api_repo.get_email("wrong")

    # AwsAccountRepository
    acct_repo = repos.AwsAccountRepository("AwsAccountTable", dynamodb=ddb)
    with pytest.raises(MissingAwsAccountError):
        acct_repo.get_credentials("nobody@example.com")
    tables["AwsAccountTable"].put_item(Item={"User": "incomplete@example.com", "AccessKeyId": "ASIA1"})
    with pytest.raises(MissingAwsAccountError, match="Incomplete"):
        acct_repo.get_credentials("incomplete@example.com")
    tables["AwsAccountTable"].put_item(
        Item={
            "User": "std@example.com",
            "AccessKeyId": "ASIA1",
            "SecretAccessKey": "sec",
            "SessionToken": "tok",
            "AwsAccountNumber": "123456789012",
            "Region": "us-west-2",
        }
    )
    creds = acct_repo.get_credentials("std@example.com")
    assert creds.account_id == "123456789012" and creds.region == "us-west-2"

    # PassedTestRepository write-once + non-conditional ClientError propagation
    tables["PassedTestTable"].conditional_fail_on_existing = True
    passed_repo = repos.PassedTestRepository("PassedTestTable", dynamodb=ddb)
    passed_repo.record_pass_once(email="std@example.com", test_name="stateful:g:t1", marks=10, log_url="u1")
    passed_repo.record_pass_once(email="std@example.com", test_name="stateful:g:t1", marks=99, log_url="u2")
    assert tables["PassedTestTable"].items[("std@example.com", "stateful:g:t1")]["Marks"] == 10
    tables["PassedTestTable"].fail_next = ClientError({"Error": {"Code": "InternalServerError"}}, "PutItem")
    with pytest.raises(ClientError):
        passed_repo.record_pass_once(email="std@example.com", test_name="stateful:g:t2", marks=5)

    # FailedTestRepository
    failed_repo = repos.FailedTestRepository("FailedTestTable", dynamodb=ddb)
    failed_repo.record_failure(email="std@example.com", test_name="stateful:g:t1", log_url="https://rep")
    assert len(tables["FailedTestTable"].items) == 1

    # TaskStateRepository
    ts_repo = repos.TaskStateRepository("TaskStateTable", dynamodb=ddb)
    st = TaskState(
        email="std@example.com",
        game="sample",
        task_id="001_sqs",
        npc="warrior",
        current_phase_id="setup",
        status=TaskStatus.IN_PROGRESS,
    )
    ts_repo.save(st)
    loaded = ts_repo.get("std@example.com", "sample", "001_sqs")
    assert loaded is not None and loaded.task_id == "001_sqs"
    assert len(ts_repo.list_by_game("std@example.com", "sample")) == 1
    ts_repo.delete("std@example.com", "sample", "001_sqs")
    assert ts_repo.get("std@example.com", "sample", "001_sqs") is None

    # GameSourceRepository with GraderConfigTable priority + fallback
    monkeypatch.setenv("GraderConfigTable", "GraderConfigTable")
    gs_repo = repos.GameSourceRepository("GameSourceTable", dynamodb=ddb)
    gs_repo.save("sample", "s3://bkt/legacy.zip")
    assert gs_repo.get("sample") == "s3://bkt/legacy.zip"
    cfg_repo = repos.GraderConfigRepository("GraderConfigTable", dynamodb=ddb)
    cfg_repo.set_source("sample", source="s3://bkt/config.zip", enabled=True)
    assert gs_repo.get("sample") == "s3://bkt/config.zip"
    tables["GraderConfigTable"].fail_next = RuntimeError("transient")
    assert gs_repo.get("sample") == "s3://bkt/legacy.zip"

    # RequestThrottleRepository
    tables["WebSocketThrottleTable"].conditional_fail_on_existing = True
    th_repo = repos.RequestThrottleRepository("WebSocketThrottleTable", dynamodb=ddb)
    assert th_repo.claim_request("k1", email="std@example.com", channel="ws", action="talk", cooldown_seconds=5) is True
    assert th_repo.claim_request("k1", email="std@example.com", channel="ws", action="talk", cooldown_seconds=5) is False
    tables["WebSocketThrottleTable"].fail_next = ClientError({"Error": {"Code": "ProvisionedThroughputExceeded"}}, "PutItem")
    assert th_repo.claim_request("k2", email="std@example.com", channel="ws", action="talk", cooldown_seconds=5) is False

    # ExecutionGuardRepository
    tables["WebSocketExecutionGuardTable"].conditional_fail_on_existing = True
    guard_repo = repos.ExecutionGuardRepository("WebSocketExecutionGuardTable", dynamodb=ddb)
    assert guard_repo.get_active("") is None
    assert guard_repo.acquire("g1", email="std@example.com", channel="ws", action="talk", ttl_seconds=60) is True
    assert guard_repo.get_active("g1")["action"] == "talk"
    assert guard_repo.acquire("g1", email="std@example.com", channel="ws", action="talk", ttl_seconds=60) is False
    tables["WebSocketExecutionGuardTable"].fail_next = RuntimeError("get err")
    assert guard_repo.get_active("g1") is None
    tables["WebSocketExecutionGuardTable"].fail_next = ClientError({"Error": {"Code": "InternalError"}}, "PutItem")
    assert guard_repo.acquire("g2", email="std@example.com", channel="ws", action="reset", ttl_seconds=60, force_stale_seconds=0) is False
    guard_repo.release("")
    tables["WebSocketExecutionGuardTable"].fail_next = RuntimeError("del err")
    guard_repo.release("g1")  # swallows warning cleanly
    guard_repo.release("g1")
    assert guard_repo.get_active("g1") is None

    # GraderConfigRepository validation + unconfigured fallback + fallback_sources
    monkeypatch.delenv("GraderConfigTable", raising=False)
    unconfigured = repos.GraderConfigRepository("", dynamodb=ddb)
    assert unconfigured.is_configured is False
    assert unconfigured.get_item("BACKEND", "csharp") is None
    assert unconfigured.list_backends() == []
    assert unconfigured.is_backend_enabled("csharp", default=True) is True
    assert unconfigured.evaluate_source_access("sample")[0] is True

    with pytest.raises(ValueError, match="backend_id"):
        cfg_repo.set_backend("ruby", enabled=True)
    with pytest.raises(ValueError, match="source_id"):
        cfg_repo.set_source("", source="s3://b/k.zip")
    with pytest.raises(ValueError, match="S3 URI"):
        cfg_repo.set_source("brandnew")
    ok_unreg, msg_unreg, _ = cfg_repo.evaluate_source_access("missing", require_registered=True)
    assert ok_unreg is False and "not registered" in msg_unreg

    # fallback_sources when no sources in GraderConfigTable
    empty_cfg_ddb = _MemoryDdb({"EmptyCfg": _MemoryTable(("kind", "id"))})
    empty_cfg = repos.GraderConfigRepository("EmptyCfg", dynamodb=empty_cfg_ddb)
    opts = empty_cfg.list_available_options(fallback_sources=["sample", "game01"])
    py_backend = [b for b in opts["backends"] if b["id"] == "python"][0]
    assert [s["id"] for s in py_backend["sources"]] == ["sample", "game01"]


def test_voice_wallet_reward_repository_idempotent_cap_and_revision():
    class _VoiceTable(_MemoryTable):
        def put_item(self, Item: Dict[str, Any], **kwargs: Any) -> Dict[str, Any]:
            cond = kwargs.get("ConditionExpression", "")
            key = self._k(Item)
            if "attribute_not_exists(PK)" in cond and key in self.items:
                raise ClientError(
                    {"Error": {"Code": "ConditionalCheckFailedException", "Message": "exists"}},
                    "PutItem",
                )
            if "revision = :prev" in cond:
                prev = kwargs.get("ExpressionAttributeValues", {}).get(":prev")
                if self.items.get(key, {}).get("revision") != prev:
                    raise ClientError(
                        {"Error": {"Code": "ConditionalCheckFailedException", "Message": "stale"}},
                        "PutItem",
                    )
            self.items[key] = dict(Item)
            return {}

    vtable = _VoiceTable(("PK", "SK"))
    ddb = _MemoryDdb({"VoicePracticeTable": vtable})

    # Unconfigured repo is a safe no-op
    noop = repos.VoiceWalletRewardRepository("", dynamodb=ddb)
    assert noop.is_configured is False
    assert noop.credit_mission_mp(email="alice@example.com", game="sample", task_id="001") == 0

    wallet_repo = repos.VoiceWalletRewardRepository("VoicePracticeTable", dynamodb=ddb)
    assert wallet_repo.is_configured is True

    # First completion credits +20 MP and initializes wallet (balance=20, max=100, revision=1)
    assert wallet_repo.credit_mission_mp(email="alice@example.com", game="sample", task_id="001") == 20
    # Re-completing the same task is idempotent (0 additional MP)
    assert wallet_repo.credit_mission_mp(email="alice@example.com", game="sample", task_id="001") == 0

    pk = f"PLAYER#{wallet_repo.owner_id('alice@example.com')}"
    wallet = vtable.items[(pk, "WALLET")]
    assert wallet["balance"] == 20
    assert wallet["max"] == 100
    assert wallet["earned"] == 20
    assert wallet["revision"] == 1

    # Credit up to cap of 100 MP
    vtable.items[(pk, "WALLET")]["balance"] = 90
    vtable.items[(pk, "WALLET")]["earned"] = 90
    credited = wallet_repo.credit_mission_mp(email="alice@example.com", game="sample", task_id="002")
    assert credited == 10
    assert vtable.items[(pk, "WALLET")]["balance"] == 100
    assert vtable.items[(pk, "WALLET")]["earned"] == 100
    assert vtable.items[(pk, "WALLET")]["revision"] == 2


def test_s3_report_upload_and_durable_invoker(tmp_path: Path, monkeypatch):
    assert sanitize_email_key("student+1@example.com") == "student_1_example.com"
    assert sanitize_email_key("   ") == "student"

    monkeypatch.delenv("TestResultBucket", raising=False)
    assert upload_test_report(str(tmp_path / "missing.html"), email="student@example.com", game="g", task_id="t", phase_id="check") == ""

    rep = tmp_path / "rep.html"
    rep.write_text("<html>report</html>", encoding="utf-8")
    uploaded: List[tuple] = []

    class _FakeS3:
        def upload_file(self, path: str, bucket: str, key: str, ExtraArgs: Dict[str, Any]):
            uploaded.append((path, bucket, key, ExtraArgs))

        def generate_presigned_url(self, op: str, Params: Dict[str, Any], ExpiresIn: int) -> str:
            return f"https://s3.example/{Params['Bucket']}/{Params['Key']}?exp={ExpiresIn}"

    url = upload_test_report(
        str(rep),
        email="std@example.com",
        game="sample",
        task_id="001_sqs",
        phase_id="check",
        bucket_name="test-reports",
        s3_client=_FakeS3(),
    )
    assert url.startswith("https://s3.example/test-reports/stateful/sample/std_example.com/001_sqs/")
    assert uploaded[0][3] == {"ContentType": "text/html"}

    # durable_invoker
    with pytest.raises(ValueError, match="not configured"):
        invoke_async_command("", {"action": "talk"})

    calls: List[Dict[str, Any]] = []

    class _DurableLambda:
        def invoke(self, **kwargs: Any):
            calls.append(kwargs)
            return {"ResponseMetadata": {"RequestId": "req-durable-1"}}

    req_id = invoke_async_command(
        "arn:aws:lambda:us-east-1:111111111111:function:cmd:live",
        {"action": "talk"},
        lambda_client=_DurableLambda(),
        execution_name="exec-1",
    )
    assert req_id == "req-durable-1"
    assert calls[0]["DurableExecutionName"] == "exec-1"

    class _LegacyMockLambda:
        def invoke(self, FunctionName: str, InvocationType: str, Payload: bytes):
            return {"ResponseMetadata": {"RequestId": "req-legacy-2"}}

    req_id2 = invoke_async_command(
        "arn:aws:lambda:us-east-1:111111111111:function:cmd:live",
        {"action": "talk"},
        lambda_client=_LegacyMockLambda(),
        execution_name="exec-2",
    )
    assert req_id2 == "req-legacy-2"


def test_pytest_runner_zip_cache_safety_and_subprocess_modes(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path / "run_root"))

    assert _parse_s3_uri("s3://my-bucket/sources/sample.zip") == ("my-bucket", "sources/sample.zip")
    with pytest.raises(ValueError, match="Invalid S3"):
        _parse_s3_uri("s3://only-bucket/")

    # Zip-slip path traversal rejection
    bad_zip = tmp_path / "bad.zip"
    with zipfile.ZipFile(bad_zip, "w") as zf:
        zf.writestr("../escape.txt", "boom")
    with pytest.raises(ValueError, match="Unsafe zip path"):
        _safe_extract_zip(bad_zip, tmp_path / "extract_bad")

    # Wrapper-folder zip archive (GitHub/S3 style) with passing + failing + skipped task files
    src_zip = tmp_path / "sample_wrap.zip"
    with zipfile.ZipFile(src_zip, "w") as zf:
        zf.writestr(
            "repo-main/conftest.py",
            "import pytest\n\n"
            "@pytest.fixture\n"
            "def json_input():\n"
            "    return {}\n",
        )
        zf.writestr("repo-main/tests/sample/010_demo/session.json", '{"stack_name":"s","answer_stack_name":"a"}')
        zf.writestr("repo-main/tests/sample/010_demo/instruction.md", "# Demo")
        zf.writestr("repo-main/tests/sample/010_demo/test_05_check.py", "def test_ok():\n    assert True\n")
        zf.writestr("repo-main/tests/sample/010_demo/test_06_cleanup.py", "def test_fail():\n    assert False\n")
        zf.writestr("repo-main/tests/sample/99_test_template/session.json", "{}")
        zf.writestr("repo-main/tests/sample/.hidden/session.json", "{}")

    class _FakeS3:
        def __init__(self) -> None:
            self.downloads = 0

        def head_object(self, Bucket: str, Key: str):
            return {"ETag": '"etag1"', "ContentLength": 123, "LastModified": datetime(2026, 1, 1, tzinfo=timezone.utc)}

        def download_file(self, Bucket: str, Key: str, dest: str):
            self.downloads += 1
            Path(dest).write_bytes(src_zip.read_bytes())

    class _FakeSourceRepo:
        def __init__(self, uri: str | None) -> None:
            self.uri = uri

        def get(self, _game: str) -> str | None:
            return self.uri

    s3 = _FakeS3()
    fp_s3 = build_source_fingerprint("s3://bkt/sources/sample.zip", s3_client=s3)
    assert "etag=etag1" in fp_s3
    assert build_source_fingerprint(str(src_zip)).startswith("local:")
    assert build_source_fingerprint("https://unsupported.example/x.zip") == "https://unsupported.example/x.zip"

    # First call downloads from S3, second call hits cache
    root1 = get_tests("sample", game_source_repo=_FakeSourceRepo("s3://bkt/sources/sample.zip"), s3_client=s3)
    root2 = get_tests("sample", game_source_repo=_FakeSourceRepo("s3://bkt/sources/sample.zip"), s3_client=s3)
    assert root1 == root2 and s3.downloads == 1
    assert get_tasks("sample", game_source_repo=_FakeSourceRepo("s3://bkt/sources/sample.zip"), s3_client=s3) == [
        "010_demo"
    ]

    # Missing source falls back to cached dir; missing source + uncached raises FileNotFoundError
    assert get_tests("sample", game_source_repo=_FakeSourceRepo(None)) == root1
    with pytest.raises(FileNotFoundError):
        get_tests("nonexistent_game", game_source_repo=_FakeSourceRepo(None))
    with pytest.raises(ValueError, match="Unsupported game source URI"):
        get_tests("baduri", game_source_repo=_FakeSourceRepo("ftp://invalid/a.zip"))

    # Local zip source copy path
    local_root = get_tests("sample_local", game_source_repo=_FakeSourceRepo(str(src_zip)))
    assert Path(local_root, "conftest.py").exists()

    # run_phase_pytest: invalid phase, missing test file, OK, TESTS_FAILED, TIME_OUT, INTERNAL_ERROR
    env = dict(**{"PATH": "/usr/bin:/bin"})
    assert run_phase_pytest("not_a_phase", "sample", "010_demo", child_env=env, game_source_repo=_FakeSourceRepo(None)) == TestResult.USAGE_ERROR
    assert run_phase_pytest(GamePhrase.SETUP, "sample", "010_demo", child_env=env, game_source_repo=_FakeSourceRepo(None)) == TestResult.NO_TESTS_COLLECTED
    assert run_phase_pytest(
        "check",
        "sample",
        "010_demo",
        child_env=env,
        report_path=str(tmp_path / "ok.html"),
        game_source_repo=_FakeSourceRepo(None),
    ) == TestResult.OK
    assert run_phase_pytest(
        GamePhrase.CLEANUP,
        "sample",
        "010_demo",
        child_env=env,
        report_path=str(tmp_path / "fail.html"),
        game_source_repo=_FakeSourceRepo(None),
    ) == TestResult.TESTS_FAILED

    monkeypatch.setattr(
        "common.pytest_runner.subprocess.run",
        lambda *_a, **_k: (_ for _ in ()).throw(subprocess.TimeoutExpired(cmd="pytest", timeout=1)),
    )
    assert run_phase_pytest(GamePhrase.CHECK, "sample", "010_demo", child_env=env, game_source_repo=_FakeSourceRepo(None)) == TestResult.TIME_OUT

    monkeypatch.setattr(
        "common.pytest_runner.subprocess.run",
        lambda *_a, **_k: subprocess.CompletedProcess(args=["pytest"], returncode=99, stdout="err", stderr=""),
    )
    assert run_phase_pytest(GamePhrase.CHECK, "sample", "010_demo", child_env=env, game_source_repo=_FakeSourceRepo(None)) == TestResult.INTERNAL_ERROR


def test_admin_cli_scripts_manage_config_and_upload_source(tmp_path: Path, monkeypatch, capsys):
    cfg_table = _MemoryTable(("kind", "id"))
    gs_table = _MemoryTable(("game",))
    ddb = _MemoryDdb({"GraderConfigTable": cfg_table, "GameSourceTable": gs_table})
    monkeypatch.setattr(repos, "_default_dynamodb_resource", lambda: ddb)

    # manage_grader_config CLI: set-backend, set-source, list
    assert manage_grader_config.main(["--table", "GraderConfigTable", "set-backend", "csharp", "--disable", "--label", "Classic"]) == 0
    assert json.loads(capsys.readouterr().out)["enabled"] is False

    assert manage_grader_config.main(
        [
            "--table",
            "GraderConfigTable",
            "set-source",
            "qa_chaos",
            "--enable",
            "--source",
            "s3://bkt/sources/qa_chaos.zip",
            "--allowed-emails",
            "admin@example.com, QA@example.com",
            "--starts-at",
            "2026-01-01T00:00:00Z",
        ]
    ) == 0
    src_out = json.loads(capsys.readouterr().out)
    assert src_out["allowedEmails"] == ["admin@example.com", "qa@example.com"]

    assert manage_grader_config.main(["--table", "GraderConfigTable", "list"]) == 0
    listed = json.loads(capsys.readouterr().out)
    assert len(listed["backends"]) == 1 and len(listed["sources"]) == 1

    # upload_game_source CLI + error paths
    with pytest.raises(FileNotFoundError, match="conftest.py"):
        upload_game_source.build_game_source_zip(tmp_path, tmp_path / "x.zip", game="sample")

    pack_root = Path(__file__).resolve().parent.parent / "qa_chaos_pack"
    s3_uploads: List[tuple] = []

    class _MockS3:
        def upload_file(self, src: str, bucket: str, key: str):
            s3_uploads.append((src, bucket, key))

    monkeypatch.setattr(upload_game_source.boto3, "client", lambda _svc: _MockS3())
    rc = upload_game_source.main(
        [
            "--source-repo",
            str(pack_root),
            "--bucket",
            "my-src-bucket",
            "--table",
            "GameSourceTable",
            "--config-table",
            "GraderConfigTable",
            "--game",
            "qa_chaos",
            "--label",
            "QA Chaos",
            "--disable",
            "--allowed-emails",
            "admin@example.com",
        ]
    )
    assert rc == 0
    assert s3_uploads[0][1:] == ("my-src-bucket", "sources/qa_chaos.zip")
    assert gs_table.items[("qa_chaos",)]["source"] == "s3://my-src-bucket/sources/qa_chaos.zip"
    assert cfg_table.items[("PYTHON_SOURCE", "qa_chaos")]["enabled"] is False


def test_test_runner_uploads_passed_check_reports_only_for_check_phase(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STATEFUL_TMP_ROOT", str(tmp_path / "runner_tmp"))
    monkeypatch.setenv("TestResultBucket", "test-reports")
    task_root = tmp_path / "root"
    (task_root / "tests" / "sample" / "001_sqs").mkdir(parents=True)

    uploaded_keys: List[str] = []

    class _FakeS3:
        def upload_file(self, _path: str, _bucket: str, key: str, **_kwargs: Any):
            uploaded_keys.append(key)

        def generate_presigned_url(self, _op: str, Params: Dict[str, Any], ExpiresIn: int) -> str:
            return f"https://{Params['Bucket']}.s3.amazonaws.com/{Params['Key']}?X-Amz-Expires={ExpiresIn}"

    import common.services.test_runner as tr_mod

    monkeypatch.setattr(tr_mod, "get_root_path", lambda _game: str(task_root))

    def _fake_run_phase_pytest(phase_id, _game, _task_id, *, report_path, **_kwargs):
        Path(report_path).write_text(f"<html>{phase_id}</html>", encoding="utf-8")
        return TestResult.OK

    monkeypatch.setattr(tr_mod, "run_phase_pytest", _fake_run_phase_pytest)

    runner = TestRunner(s3_client=_FakeS3())
    creds = StudentAwsCredentials(
        email="std@example.com",
        account_id="111122223333",
        access_key_id="AK",
        secret_access_key="SK",
        session_token="ST",
        region="us-east-1",
    )

    setup_res, setup_url = runner.run_phase(
        email="std@example.com",
        game="sample",
        task_id="001_sqs",
        phase_id="setup",
        session_data={"queue_name": "q1"},
        creds=creds,
    )
    assert setup_res == TestResult.OK
    assert setup_url == ""
    assert uploaded_keys == []

    check_res, check_url = runner.run_phase(
        email="std@example.com",
        game="sample",
        task_id="001_sqs",
        phase_id="check",
        session_data={"queue_name": "q1"},
        creds=creds,
    )
    assert check_res == TestResult.OK
    assert check_url.startswith("https://test-reports.s3.amazonaws.com/stateful/sample/std_example.com/001_sqs/test_report_check_")
    assert len(uploaded_keys) == 1
