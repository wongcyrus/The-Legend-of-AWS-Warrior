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

    def get_item(self, Key: Dict[str, Any]):
        it = self.items.get(self._k(Key))
        return {"Item": dict(it)} if it else {}

    def put_item(self, Item: Dict[str, Any], **_kw):
        self.items[self._k(Item)] = dict(Item)
        return {}

    def query(self, **_kw):
        # Support AwsAccountNumberIndex or kind query
        return {"Items": [dict(v) for v in self.items.values()]}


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
