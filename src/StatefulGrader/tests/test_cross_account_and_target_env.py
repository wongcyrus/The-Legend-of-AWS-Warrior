"""Unit tests for tokenless AKIA keys, Cross-Account IAM Role AssumeRole, and pack targetEnvironment."""
from __future__ import annotations

import io
import json
from pathlib import Path
from typing import Any, Dict, List
import zipfile

import pytest

from common.aws_credentials import (
    AUTH_MODE_CROSS_ACCOUNT_ROLE,
    AUTH_MODE_IAM_KEY,
    AUTH_MODE_STS_TEMP,
    IncompatibleAwsEnvironmentError,
    StudentAwsCredentials,
    assume_student_role_credentials,
    build_isolated_pytest_env,
    check_pack_environment_compatibility,
    derive_student_external_id,
    is_aws_academy_caller_arn,
    validate_cross_account_role_arn,
)
from common.database.repositories import (
    AwsAccountRepository,
    DEFAULT_TARGET_ENVIRONMENT,
    GraderConfigRepository,
    normalize_target_environment,
)
from game_command_handler.app import execute_game_command_with_control
from platform_api import app as platform_app
from scripts.upload_game_source import build_game_source_zip, read_pack_target_environment
from teacher_admin import app as admin_app


class _FakeTable:
    def __init__(self, key_names=("User",)) -> None:
        self.key_names = key_names
        self.items: Dict[tuple, Dict[str, Any]] = {}

    def _k(self, item_or_key: Dict[str, Any]) -> tuple:
        return tuple(item_or_key[k] for k in self.key_names)

    def get_item(self, Key: Dict[str, Any], **_kw):
        it = self.items.get(self._k(Key))
        return {"Item": dict(it)} if it else {}

    def put_item(self, Item: Dict[str, Any], **_kw):
        self.items[self._k(Item)] = dict(Item)
        return {}

    def delete_item(self, Key: Dict[str, Any], **_kw):
        self.items.pop(self._k(Key), None)
        return {}

    def scan(self, **_kw):
        return {"Items": [dict(v) for v in self.items.values()]}

    def query(self, **kw):
        items = [dict(v) for v in self.items.values()]
        kce = kw.get("KeyConditionExpression")
        if kce is not None and hasattr(kce, "_values"):
            try:
                attr, val = kce._values
                attr_name = getattr(attr, "name", "")
                if attr_name:
                    items = [it for it in items if it.get(attr_name) == val]
            except Exception:
                pass
        if kw.get("ScanIndexForward") is False and len(self.key_names) >= 2:
            sk_name = self.key_names[1]
            items.sort(key=lambda it: str(it.get(sk_name) or ""), reverse=True)
        return {"Items": items}


class _FakeDdb:
    def __init__(self, tables: Dict[str, _FakeTable]) -> None:
        self.tables = tables

    def Table(self, name: str) -> _FakeTable:
        return self.tables[name]


def _verify_user(email: str):
    return lambda _tok: {"email": email, "groups": ["students"]}


def test_tokenless_akia_key_supported_end_to_end_without_breaking_asia_requirement(monkeypatch):
    monkeypatch.setenv("GRADER_ACCOUNT_ID", "111122223333")
    monkeypatch.setenv("ACCOUNT_B_TEMPLATE_URL", "https://cdn.example/resources/templates/account-b-role.cfn.yaml")

    acct_tbl = _FakeTable(("User",))
    ddb = _FakeDdb({"AwsAccountTable": acct_tbl})

    # 1. ASIA key without session token is still rejected (400)
    bad_asia = platform_app.handle_aws_account(
        {
            "httpMethod": "POST",
            "headers": {"Authorization": "Bearer tok"},
            "body": json.dumps({"aws_access_key": "ASIA1234567890EXAMPLE", "aws_secret_access_key": "secret"}),
        },
        dynamodb=ddb,
        get_account_number=lambda *_a: "444455556666",
        aws_account_table_name="AwsAccountTable",
        verify_jwt=_verify_user("alice@example.org"),
    )
    assert bad_asia["statusCode"] == 400

    # 2. Permanent AKIA key without session token succeeds and saves AuthMode=iam_key
    ok_akia = platform_app.handle_aws_account(
        {
            "httpMethod": "POST",
            "headers": {"Authorization": "Bearer tok"},
            "body": json.dumps({"aws_access_key": "AKIA1234567890EXAMPLE", "aws_secret_access_key": "secret"}),
        },
        dynamodb=ddb,
        get_account_number=lambda ak, sk, st: "444455556666" if (ak.startswith("AKIA") and st == "") else "",
        aws_account_table_name="AwsAccountTable",
        verify_jwt=_verify_user("alice@example.org"),
    )
    assert ok_akia["statusCode"] == 200
    assert "newly registered" in json.loads(ok_akia["body"])
    stored = acct_tbl.items[("alice@example.org",)]
    assert stored["AuthMode"] == AUTH_MODE_IAM_KEY
    assert stored["SessionToken"] == ""

    # 3. GET /awsaccount?action=status reports valid, isTemporary=False, authMode=iam_key + quickCreateUrl
    st_resp = platform_app.handle_aws_account(
        {
            "httpMethod": "GET",
            "queryStringParameters": {"action": "status"},
            "headers": {"Authorization": "Bearer tok"},
        },
        dynamodb=ddb,
        get_account_number=lambda *_a: "444455556666",
        aws_account_table_name="AwsAccountTable",
        verify_jwt=_verify_user("alice@example.org"),
    )
    st_body = json.loads(st_resp["body"])
    assert st_body["status"] == "valid"
    assert st_body["authMode"] == AUTH_MODE_IAM_KEY
    assert st_body["isTemporary"] is False
    assert st_body["estimatedRemainingSeconds"] is None
    assert st_body["externalId"].startswith("awswarrior-")
    assert "param_GraderAccountId=111122223333" in st_body["quickCreateUrl"]

    # 4. AwsAccountRepository + build_isolated_pytest_env strips AWS_SESSION_TOKEN cleanly
    repo = AwsAccountRepository("AwsAccountTable", dynamodb=ddb)
    creds = repo.get_credentials("alice@example.org")
    assert creds.auth_mode == AUTH_MODE_IAM_KEY
    assert creds.session_token == ""
    env = build_isolated_pytest_env(
        creds,
        session_json_path="/tmp/session.json",
        base_env={"AWS_SESSION_TOKEN": "LEAKED_LAMBDA_TOKEN"},
    )
    assert env["AWS_ACCESS_KEY_ID"] == "AKIA1234567890EXAMPLE"
    assert "AWS_SESSION_TOKEN" not in env


def test_cross_account_iam_role_registration_validation_and_transparent_assume_role(monkeypatch):
    monkeypatch.setenv("GRADER_ACCOUNT_ID", "111122223333")
    acct_tbl = _FakeTable(("User",))
    ddb = _FakeDdb({"AwsAccountTable": acct_tbl})

    # Reject non-prefixed role ARN (prevents assuming arbitrary unrelated roles)
    with pytest.raises(ValueError, match="AwsWarriorGraderRole"):
        validate_cross_account_role_arn("arn:aws:iam::999988887777:role/AdminRole")

    class _FakeSts:
        def __init__(self) -> None:
            self.calls: List[Dict[str, Any]] = []

        def assume_role(self, **kwargs):
            self.calls.append(kwargs)
            return {
                "Credentials": {
                    "AccessKeyId": "ASIAASSUMEDKEY123456",
                    "SecretAccessKey": "assumed-secret",
                    "SessionToken": "assumed-token",
                },
                "AssumedRoleUser": {
                    "Arn": "arn:aws:sts::999988887777:assumed-role/AwsWarriorGraderRole/awswarrior-bob",
                },
            }

    fake_sts = _FakeSts()
    role_arn = "arn:aws:iam::999988887777:role/AwsWarriorGraderRole"
    ext_id = derive_student_external_id("bob@example.org")

    def _assume_fn(**kw):
        return assume_student_role_credentials(**kw, sts_client=fake_sts)

    res = platform_app.handle_aws_account(
        {
            "httpMethod": "POST",
            "headers": {"Authorization": "Bearer tok"},
            "body": json.dumps({"role_arn": role_arn}),
        },
        dynamodb=ddb,
        assume_role_fn=_assume_fn,
        aws_account_table_name="AwsAccountTable",
        verify_jwt=_verify_user("bob@example.org"),
    )
    assert res["statusCode"] == 200
    assert "999988887777" in json.loads(res["body"])
    assert fake_sts.calls[0]["ExternalId"] == ext_id
    assert fake_sts.calls[0]["DurationSeconds"] == 3600

    # DynamoDB row stores ZERO static keys
    stored = acct_tbl.items[("bob@example.org",)]
    assert stored["AuthMode"] == AUTH_MODE_CROSS_ACCOUNT_ROLE
    assert stored["RoleArn"] == role_arn
    assert stored["ExternalId"] == ext_id
    assert "AccessKeyId" not in stored
    assert "SecretAccessKey" not in stored

    # GET /awsaccount?action=status confirms valid cross-account role
    st = platform_app.handle_aws_account(
        {
            "httpMethod": "GET",
            "queryStringParameters": {"action": "status"},
            "headers": {"Authorization": "Bearer tok"},
        },
        dynamodb=ddb,
        assume_role_fn=_assume_fn,
        aws_account_table_name="AwsAccountTable",
        verify_jwt=_verify_user("bob@example.org"),
    )
    body = json.loads(st["body"])
    assert body["status"] == "valid"
    assert body["authMode"] == AUTH_MODE_CROSS_ACCOUNT_ROLE
    assert body["isTemporary"] is False
    assert body["roleArn"] == role_arn

    # AwsAccountRepository.get_credentials transparently calls STS AssumeRole
    monkeypatch.setattr("common.database.repositories.assume_student_role_credentials", _assume_fn)
    repo = AwsAccountRepository("AwsAccountTable", dynamodb=ddb)
    minted = repo.get_credentials("bob@example.org")
    assert minted.access_key_id == "ASIAASSUMEDKEY123456"
    assert minted.session_token == "assumed-token"
    assert minted.account_id == "999988887777"
    assert minted.auth_mode == AUTH_MODE_CROSS_ACCOUNT_ROLE


def test_pack_target_environment_defaults_to_aws_academy_and_enforces_free_plan_packs(tmp_path: Path):
    # 1. Normalization & default backward compatibility
    assert normalize_target_environment(None) == DEFAULT_TARGET_ENVIRONMENT == "aws_academy"
    assert normalize_target_environment("") == "aws_academy"
    assert normalize_target_environment("aws_free_plan") == "aws_free_plan"
    assert normalize_target_environment("any") == "any"
    with pytest.raises(ValueError):
        normalize_target_environment("invalid_env")

    # 2. Build zip with pack.json targetEnvironment=aws_free_plan and inspect via teacher_admin
    repo_dir = tmp_path / "rule_repo"
    task_dir = repo_dir / "tests" / "free_pack" / "001_iam_role"
    task_dir.mkdir(parents=True)
    (repo_dir / "conftest.py").write_text("# conftest\n", encoding="utf-8")
    (repo_dir / "tests" / "free_pack" / "pack.json").write_text(
        json.dumps({"targetEnvironment": "aws_free_plan"}), encoding="utf-8"
    )
    (task_dir / "challenge.md").write_text("# Build least-privilege role\n", encoding="utf-8")
    (task_dir / "metadata.json").write_text(
        json.dumps(
            {
                "title": "Least Privilege Role",
                "difficulty": "beginner",
                "estimated_minutes": 10,
                "marks": 20,
                "setup_seconds_estimate": 0,
                "check_seconds_estimate": 5,
                "check_fail_seconds_estimate": 5,
                "cleanup_seconds_estimate": 0,
            }
        ),
        encoding="utf-8",
    )
    assert read_pack_target_environment(repo_dir, game="free_pack") == "aws_free_plan"

    out_zip = tmp_path / "free_pack.zip"
    build_game_source_zip(repo_dir, out_zip, game="free_pack", require_metadata=True)
    assert admin_app._inspect_pack_environment(out_zip.read_bytes(), "free_pack") == "aws_free_plan"

    # Legacy zip without pack.json defaults cleanly to aws_academy
    legacy_buf = io.BytesIO()
    with zipfile.ZipFile(legacy_buf, "w") as zf:
        zf.writestr("conftest.py", "")
    assert admin_app._inspect_pack_environment(legacy_buf.getvalue(), "legacy_pack") == "aws_academy"

    # 3. GraderConfigRepository persists and exposes targetEnvironment in list_available_options
    cfg_tbl = _FakeTable(("kind", "id"))
    cfg_repo = GraderConfigRepository("GraderConfigTable", dynamodb=_FakeDdb({"GraderConfigTable": cfg_tbl}))
    cfg_repo.set_source("free_pack", source="s3://bkt/free_pack.zip", label="Free Plan Pack", target_environment="aws_free_plan")
    opts = cfg_repo.list_available_options(email="bob@example.org")
    assert opts["backends"][0]["sources"][0]["targetEnvironment"] == "aws_free_plan"

    # 4. Compatibility guard: AWS Academy (voclabs) blocked on aws_free_plan pack, allowed on aws_academy & any
    academy_creds = StudentAwsCredentials(
        email="stu@example.org",
        account_id="123456789012",
        access_key_id="ASIA123",
        secret_access_key="sec",
        session_token="tok",
        auth_mode=AUTH_MODE_STS_TEMP,
        caller_arn="arn:aws:sts::123456789012:assumed-role/voclabs/user123",
    )
    free_plan_creds = StudentAwsCredentials(
        email="stu@example.org",
        account_id="999988887777",
        access_key_id="ASIA999",
        secret_access_key="sec",
        session_token="tok",
        auth_mode=AUTH_MODE_CROSS_ACCOUNT_ROLE,
        caller_arn="arn:aws:sts::999988887777:assumed-role/AwsWarriorGraderRole/awswarrior-stu",
    )
    assert is_aws_academy_caller_arn(academy_creds.caller_arn) is True
    assert is_aws_academy_caller_arn(free_plan_creds.caller_arn) is False

    check_pack_environment_compatibility(academy_creds, "aws_academy")
    check_pack_environment_compatibility(academy_creds, "any")
    check_pack_environment_compatibility(free_plan_creds, "aws_free_plan")
    check_pack_environment_compatibility(free_plan_creds, "aws_academy")
    with pytest.raises(IncompatibleAwsEnvironmentError):
        check_pack_environment_compatibility(academy_creds, "aws_free_plan")

    # 5. game_command_handler returns clean ERROR payload when Academy student opens aws_free_plan pack
    class _FakeAcctRepo:
        def get_credentials(self, _email):
            return academy_creds

    res = execute_game_command_with_control(
        action="talk",
        email="stu@example.org",
        game="free_pack",
        npc="village:Village keeper",
        endpoint="https://ws",
        connection_id="c1",
        account_repo=_FakeAcctRepo(),  # type: ignore[arg-type]
        config_repo=cfg_repo,
        verify_creds_fn=lambda c: c,
        send_ws=lambda *_a: None,
    )
    assert res["done"] is True
    assert res["payload"]["status"] == "ERROR"
    assert "aws_free_plan" in res["payload"]["message"]


def test_teacher_unbind_aws_account_and_permanent_history(monkeypatch):
    """Teacher UI unbinding removes AwsAccountTable binding + owned lock and keeps permanent change history."""
    aws_tbl = _FakeTable(("User",))
    audit_tbl = _FakeTable(("pk", "sk"))
    passed_tbl = _FakeTable(("User", "Test"))
    failed_tbl = _FakeTable(("User", "TestTime"))
    state_tbl = _FakeTable(("email", "gameTask"))
    ddb = _FakeDdb(
        {
            "AwsAccountTable": aws_tbl,
            "AdminAuditTable": audit_tbl,
            "PassedTestTable": passed_tbl,
            "FailedTestTable": failed_tbl,
            "TaskStateTable": state_tbl,
        }
    )
    monkeypatch.setenv("ADMIN_AUDIT_TABLE", "AdminAuditTable")
    monkeypatch.setenv("AWS_ACCOUNT_TABLE", "AwsAccountTable")
    monkeypatch.setenv("PASSED_TEST_TABLE", "PassedTestTable")
    monkeypatch.setenv("FAILED_TEST_TABLE", "FailedTestTable")
    monkeypatch.setenv("TASK_STATE_TABLE", "TaskStateTable")
    monkeypatch.setenv("EXECUTION_GUARD_TABLE", "")
    monkeypatch.setenv("VOICE_PRACTICE_TABLE", "")
    monkeypatch.setenv("MP_ROOM_TABLE", "")
    monkeypatch.setenv("REPORT_BUCKET", "reports-bkt")

    student = "alice@example.edu"
    teacher = "prof@example.edu"
    verify_student = lambda _tok: {"email": student, "sub": "sub-a", "groups": []}
    verify_teacher = lambda _tok: {"email": teacher, "sub": "sub-t", "groups": ["teachers"]}

    # 1. Student binds initial AWS Academy account 111122223333 -> logs BOUND history
    bind1 = platform_app.handle_aws_account(
        {
            "httpMethod": "POST",
            "headers": {"Authorization": "Bearer s-jwt"},
            "body": json.dumps(
                {
                    "aws_access_key": "ASIA_TEST_1",
                    "aws_secret_access_key": "sec1",
                    "aws_session_token": "tok1",
                }
            ),
        },
        dynamodb=ddb,
        get_account_number=lambda ak, sk, st: "111122223333",
        aws_account_table_name="AwsAccountTable",
        verify_jwt=verify_student,
    )
    assert bind1["statusCode"] == 200
    assert "newly registered" in json.loads(bind1["body"])
    assert ("alice@example.edu",) in aws_tbl.items
    # Simulate atomic ACCOUNT# reverse lock created by DynamoDB TransactWriteItems in production
    aws_tbl.put_item(Item={"User": "ACCOUNT#111122223333", "OwnerEmail": student})
    assert ("ACCOUNT#111122223333",) in aws_tbl.items

    # 2. Teacher unbind requires typed confirm="UNBIND"
    bad_req = admin_app.handle_request(
        {
            "httpMethod": "POST",
            "path": f"/students/{student}/unbind-aws-account",
            "headers": {"Authorization": "Bearer t-jwt", "X-Requested-With": "AWSWarriorAdmin"},
            "body": json.dumps({"confirm": "NO", "reason": "Used up credits"}),
        },
        dynamodb=ddb,
        verify_jwt=verify_teacher,
    )
    assert bad_req["statusCode"] == 400

    # 3. Teacher unbinds with confirm="UNBIND" -> deletes binding + owned lock, logs permanent UNBOUND + AUDIT
    unbind_res = admin_app.handle_request(
        {
            "httpMethod": "POST",
            "path": f"/students/{student}/unbind-aws-account",
            "headers": {"Authorization": "Bearer t-jwt", "X-Requested-With": "AWSWarriorAdmin"},
            "body": json.dumps({"confirm": "UNBIND", "reason": "Used up AWS credits"}),
        },
        dynamodb=ddb,
        verify_jwt=verify_teacher,
    )
    assert unbind_res["statusCode"] == 200
    unbind_body = json.loads(unbind_res["body"])
    assert unbind_body["ok"] is True
    assert unbind_body["unboundAccountId"] == "111122223333"
    assert unbind_body["removedAccountLock"] is True
    assert ("alice@example.edu",) not in aws_tbl.items
    assert ("ACCOUNT#111122223333",) not in aws_tbl.items

    # Verify permanent history record has NO expiresAt TTL, while global AUDIT entry exists
    hist_records = [v for v in audit_tbl.items.values() if v.get("pk") == f"AWS_ACCOUNT_HISTORY#{student}"]
    audit_records = [v for v in audit_tbl.items.values() if v.get("pk") == "AUDIT"]
    assert len(hist_records) == 2  # BOUND + UNBOUND
    assert all("expiresAt" not in rec for rec in hist_records)
    assert any(a["action"] == "UNBIND_AWS_ACCOUNT" and a["actor"] == teacher for a in audit_records)

    # 4. Calling unbind again when not bound returns 400
    unbind_again = admin_app.handle_request(
        {
            "httpMethod": "POST",
            "path": f"/students/{student}/unbind-aws-account",
            "headers": {"Authorization": "Bearer t-jwt", "X-Requested-With": "AWSWarriorAdmin"},
            "body": json.dumps({"confirm": "UNBIND"}),
        },
        dynamodb=ddb,
        verify_jwt=verify_teacher,
    )
    assert unbind_again["statusCode"] == 400

    # 5. Student re-binds new AWS account 444455556666 via Cross-Account Role -> succeeds & logs 2nd BOUND
    role_arn = "arn:aws:iam::444455556666:role/AwsWarriorGraderRole"
    bind2 = platform_app.handle_aws_account(
        {
            "httpMethod": "POST",
            "headers": {"Authorization": "Bearer s-jwt"},
            "body": json.dumps({"role_arn": role_arn}),
        },
        dynamodb=ddb,
        assume_role_fn=lambda **kw: StudentAwsCredentials(
            email=student,
            account_id="444455556666",
            access_key_id="ASIA_NEW",
            secret_access_key="sec_new",
            session_token="tok_new",
            auth_mode=AUTH_MODE_CROSS_ACCOUNT_ROLE,
            caller_arn=role_arn,
        ),
        aws_account_table_name="AwsAccountTable",
        verify_jwt=verify_student,
    )
    assert bind2["statusCode"] == 200
    assert "newly registered" in json.loads(bind2["body"])

    # 6. GET /students/{email} returns current Cross-Account Role status + full 3-step account change history
    detail_res = admin_app.handle_request(
        {
            "httpMethod": "GET",
            "path": f"/students/{student}",
            "headers": {"Authorization": "Bearer t-jwt"},
        },
        dynamodb=ddb,
        verify_jwt=verify_teacher,
    )
    assert detail_res["statusCode"] == 200
    detail = json.loads(detail_res["body"])
    assert detail["awsSessionStatus"]["status"] == "valid"
    assert detail["awsSessionStatus"]["accountId"] == "444455556666"
    assert detail["awsSessionStatus"]["authMode"] == AUTH_MODE_CROSS_ACCOUNT_ROLE
    history = detail["awsAccountHistory"]
    assert len(history) == 3
    events = [(h["eventType"], h["accountId"], h["reason"]) for h in history]
    assert ("UNBOUND", "111122223333", "Used up AWS credits") in events
    assert ("BOUND", "111122223333", "Student connected AWS account") in events
    assert ("BOUND", "444455556666", "Student connected AWS account") in events

    # 7. Safety check: never delete another student's ACCOUNT# lock
    aws_tbl.put_item(Item={"User": "ACCOUNT#444455556666", "OwnerEmail": "other@example.edu"})
    unbind_other_lock = admin_app.handle_request(
        {
            "httpMethod": "POST",
            "path": f"/students/{student}/unbind-aws-account",
            "headers": {"Authorization": "Bearer t-jwt", "X-Requested-With": "AWSWarriorAdmin"},
            "body": json.dumps({"confirm": "UNBIND", "reason": "Test lock safety"}),
        },
        dynamodb=ddb,
        verify_jwt=verify_teacher,
    )
    assert unbind_other_lock["statusCode"] == 200
    assert json.loads(unbind_other_lock["body"])["removedAccountLock"] is False
    assert ("ACCOUNT#444455556666",) in aws_tbl.items


def test_security_hardening_host_account_block_cors_sandbox_and_upload_guards(monkeypatch, tmp_path: Path):
    from common import aws_credentials
    from common.cfn_monitor import render_setup_cfn
    from game_command_handler.app import _render_text

    monkeypatch.setenv("GRADER_ACCOUNT_ID", "111122223333")
    monkeypatch.setenv("ALLOWED_ORIGIN", "https://d12345.cloudfront.net")
    acct_tbl = _FakeTable(("User",))
    ddb = _FakeDdb({"AwsAccountTable": acct_tbl})

    # 1. Host grader account blocked on IAM key bind (403)
    host_key_res = platform_app.handle_aws_account(
        {
            "httpMethod": "POST",
            "headers": {"Authorization": "Bearer tok"},
            "body": json.dumps({"aws_access_key": "AKIA1234567890EXAMPLE", "aws_secret_access_key": "secret"}),
        },
        dynamodb=ddb,
        get_account_number=lambda *_a: "111122223333",
        aws_account_table_name="AwsAccountTable",
        verify_jwt=_verify_user("eve@example.org"),
    )
    assert host_key_res["statusCode"] == 403
    assert host_key_res["headers"]["Access-Control-Allow-Origin"] == "https://d12345.cloudfront.net"
    assert host_key_res["headers"]["X-Content-Type-Options"] == "nosniff"
    assert ("eve@example.org",) not in acct_tbl.items

    # 2. Host grader account blocked on Cross-Account Role ARN before STS AssumeRole
    with pytest.raises(ValueError, match="host grader"):
        assume_student_role_credentials(
            email="eve@example.org",
            role_arn="arn:aws:iam::111122223333:role/AwsWarriorGraderRole",
            external_id="awswarrior-123456789012",
        )

    # 3. Cross-account lab_role_arn mismatch rejected (400)
    bad_lab_role = platform_app.handle_aws_account(
        {
            "httpMethod": "POST",
            "headers": {"Authorization": "Bearer tok"},
            "body": json.dumps({
                "role_arn": "arn:aws:iam::999988887777:role/AwsWarriorGraderRole",
                "lab_role_arn": "arn:aws:iam::222233334444:role/LabRole",
            }),
        },
        dynamodb=ddb,
        aws_account_table_name="AwsAccountTable",
        verify_jwt=_verify_user("eve@example.org"),
    )
    assert bad_lab_role["statusCode"] == 400
    assert "same AWS account" in json.loads(bad_lab_role["body"])

    # 4. EXTERNAL_ID_SECRET_ARN resolves via Secrets Manager and caches
    aws_credentials._EXTERNAL_ID_SECRET_CACHE.clear()
    monkeypatch.delenv("EXTERNAL_ID_SECRET", raising=False)
    monkeypatch.setenv("EXTERNAL_ID_SECRET_ARN", "arn:aws:secretsmanager:us-east-1:111122223333:secret:ext-id")
    calls = {"n": 0}

    class _FakeSm:
        def get_secret_value(self, SecretId: str):
            calls["n"] += 1
            return {"SecretString": "super-high-entropy-secret-value-123456"}

    monkeypatch.setattr(aws_credentials.boto3, "client", lambda svc: _FakeSm())
    ext1 = derive_student_external_id("bob@example.org")
    ext2 = derive_student_external_id("bob@example.org")
    assert ext1 == ext2 and ext1.startswith("awswarrior-")
    assert calls["n"] == 1
    aws_credentials._EXTERNAL_ID_SECRET_CACHE.clear()

    # 5. Jinja2 SandboxedEnvironment blocks SSTI attribute traversal
    ssti_payload = "{{ ''.__class__.__mro__[1].__subclasses__() }}"
    assert _render_text(ssti_payload, {}) == ssti_payload
    task_dir = tmp_path / "ssti_task"
    task_dir.mkdir()
    (task_dir / "setup.cfn.yaml").write_text(f"Resources:\n  R: {ssti_payload}\n", encoding="utf-8")
    with pytest.raises(Exception):
        render_setup_cfn(task_dir, {})

    # 6. Teacher Admin rejects '..' traversal and oversized lab pack zip
    audit_tbl = _FakeTable(("pk", "sk"))
    ddb_admin = _FakeDdb({"AdminAuditTable": audit_tbl})
    bad_key_res = admin_app.handle_request(
        {
            "httpMethod": "POST",
            "path": "/Admin/lab-packs/register",
            "headers": {"Authorization": "Bearer t", "X-Requested-With": "AWSWarriorAdmin"},
            "body": json.dumps({"game": "lab01", "s3Key": "uploads/lab01/../other.zip"}),
        },
        dynamodb=ddb_admin,
        verify_jwt=lambda _tok: {"email": "prof@example.edu", "groups": ["teachers"]},
        game_source_bucket="game-source-bkt",
    )
    assert bad_key_res["statusCode"] == 400

    class _HugeS3:
        def head_object(self, Bucket: str, Key: str):
            return {"ContentLength": admin_app._MAX_UPLOAD_ZIP_BYTES + 10}

    huge_res = admin_app.handle_request(
        {
            "httpMethod": "POST",
            "path": "/Admin/lab-packs/register",
            "headers": {"Authorization": "Bearer t", "X-Requested-With": "AWSWarriorAdmin"},
            "body": json.dumps({"game": "lab01", "s3Key": "uploads/lab01/huge.zip"}),
        },
        dynamodb=ddb_admin,
        s3_client=_HugeS3(),
        verify_jwt=lambda _tok: {"email": "prof@example.edu", "groups": ["teachers"]},
        game_source_bucket="game-source-bkt",
    )
    assert huge_res["statusCode"] == 400
    assert "maximum size" in json.loads(huge_res["body"])["error"]
