"""Unit tests for Python platform REST handlers authenticated via Amazon Cognito."""
from decimal import Decimal
import json
from typing import Any, Dict, List

from botocore.exceptions import ClientError

from auth.jwt_verify import AuthError
import platform_api.app as platform_app_mod
from platform_api.app import (
    handle_auth_me,
    handle_auth_session,
    handle_aws_account,
    handle_game_session,
    handle_get_last_failed_test,
    handle_get_passed_test,
    handle_reset_marks,
)


class _MemoryTable:
    def __init__(self, items: List[Dict[str, Any]] | None = None, *, pk: str = "User", sk: str | None = None):
        self.items: List[Dict[str, Any]] = list(items or [])
        self.pk = pk
        self.sk = sk
        self.fail_on_put = False

    def get_item(self, *, Key: Dict[str, Any]) -> Dict[str, Any]:
        for item in self.items:
            if all(item.get(k) == v for k, v in Key.items()):
                return {"Item": dict(item)}
        return {}

    def put_item(self, *, Item: Dict[str, Any]) -> Dict[str, Any]:
        if self.fail_on_put:
            raise RuntimeError("DynamoDB put failed")
        self.items = [
            it
            for it in self.items
            if not (
                it.get(self.pk) == Item.get(self.pk)
                and (self.sk is None or it.get(self.sk) == Item.get(self.sk))
            )
        ]
        self.items.append(dict(Item))
        return {}

    def delete_item(self, *, Key: Dict[str, Any], **kwargs: Any) -> Dict[str, Any]:
        cond = kwargs.get("ConditionExpression") or ""
        vals = kwargs.get("ExpressionAttributeValues") or {}
        if "sessionId = :sid" in cond:
            current = self.get_item(Key=Key).get("Item") or {}
            if str(current.get("sessionId") or "") != str(vals.get(":sid") or ""):
                raise ClientError(
                    {"Error": {"Code": "ConditionalCheckFailedException", "Message": "Mismatch"}},
                    "DeleteItem",
                )
        self.items = [
            it for it in self.items if not all(it.get(k) == v for k, v in Key.items())
        ]
        return {}

    def query(self, **kwargs: Any) -> Dict[str, Any]:
        idx = kwargs.get("IndexName")
        cond = kwargs.get("KeyConditionExpression")
        # Extract target value from boto3 Key(...).eq(val)
        attr = cond._values[0].name
        val = cond._values[1]
        matched = [dict(it) for it in self.items if it.get(attr) == val]
        if idx is None and self.sk:
            reverse = kwargs.get("ScanIndexForward") is False
            matched.sort(key=lambda r: str(r.get(self.sk, "")), reverse=reverse)
        limit = kwargs.get("Limit")
        if limit is not None:
            matched = matched[:limit]
        return {"Items": matched}


class _MemoryDynamo:
    def __init__(self, tables: Dict[str, _MemoryTable]):
        self.tables = tables

    def Table(self, name: str) -> _MemoryTable:
        return self.tables[name]


def _cognito_event(
    email: str,
    *,
    groups: List[str] | None = None,
    method: str = "GET",
    path: str = "/",
    headers: Dict[str, str] | None = None,
    query: Dict[str, str] | None = None,
    body: str | None = None,
) -> Dict[str, Any]:
    ev: Dict[str, Any] = {
        "httpMethod": method,
        "path": path,
        "headers": dict(headers or {}),
        "requestContext": {
            "authorizer": {
                "claims": {
                    "email": email,
                    "email_verified": "true",
                    "sub": f"sub-{email}",
                    "cognito:groups": list(groups if groups is not None else ["students"]),
                }
            }
        },
    }
    if query is not None:
        ev["queryStringParameters"] = query
    if body is not None:
        ev["body"] = body
    return ev


def _make_verify_jwt(mapping: Dict[str, Dict[str, Any]]):
    def _verify(token: str) -> Dict[str, Any]:
        if token not in mapping:
            raise AuthError("Invalid JWT")
        return dict(mapping[token])

    return _verify


def test_auth_me_and_auth_session_cognito_verification():
    assert not hasattr(platform_app_mod, "handle_keygen")
    assert not hasattr(platform_app_mod, "handle_keytest")

    verifier = _make_verify_jwt(
        {
            "tok-student": {"email": "alice@example.com", "sub": "sub-1", "groups": ["students"]},
            "tok-teacher": {"email": "prof@example.edu", "sub": "sub-2", "groups": ["teachers", "students"]},
        }
    )

    # Unauthenticated request returns 401
    unauth = handle_auth_me({"httpMethod": "GET", "path": "/Prod/auth/me", "headers": {}}, verify_jwt=verifier)
    assert unauth["statusCode"] == 401

    # Invalid Bearer token returns 401
    bad = handle_auth_me(
        {"httpMethod": "GET", "path": "/Prod/auth/me", "headers": {"Authorization": "Bearer wrong"}},
        verify_jwt=verifier,
    )
    assert bad["statusCode"] == 401

    # Student via API Gateway authorizer claims
    stu = handle_auth_session(_cognito_event("Alice@Example.com", path="/Prod/auth/me"))
    assert stu["statusCode"] == 200
    assert json.loads(stu["body"]) == {
        "authenticated": True,
        "email": "alice@example.com",
        "sub": "sub-Alice@Example.com",
        "groups": ["students"],
        "isTeacher": False,
    }

    # Teacher via Bearer token + verify_jwt hook
    tch = handle_auth_session(
        {"httpMethod": "GET", "path": "/Prod/auth/me", "headers": {"Authorization": "Bearer tok-teacher"}},
        verify_jwt=verifier,
    )
    assert tch["statusCode"] == 200
    tch_body = json.loads(tch["body"])
    assert tch_body["authenticated"] is True
    assert tch_body["email"] == "prof@example.edu"
    assert tch_body["isTeacher"] is True


def test_auth_me_and_aws_account_registration_rules():
    accounts = _MemoryTable(pk="User")
    ddb = _MemoryDynamo({"AwsAccountTable": accounts})

    me_ok = handle_auth_me(_cognito_event("alice@example.com", path="/Prod/auth/me"))
    assert me_ok["statusCode"] == 200
    assert json.loads(me_ok["body"])["email"] == "alice@example.com"

    # Credential-carrying GET is rejected with 400 (must use POST JSON body)
    r_get_creds = handle_aws_account(
        _cognito_event(
            "alice@example.com",
            method="GET",
            query={"aws_access_key": "AK", "aws_secret_access_key": "SK", "aws_session_token": "ST"},
        ),
        dynamodb=ddb,
        get_account_number=lambda *_: "111122223333",
        aws_account_table_name="AwsAccountTable",
    )
    assert r_get_creds["statusCode"] == 400

    # Expired STS credentials (via POST JSON body)
    def _expired(_ak, _sk, _st):
        raise ClientError({"Error": {"Code": "ExpiredToken", "Message": "expired"}}, "GetCallerIdentity")

    r_exp = handle_aws_account(
        _cognito_event(
            "alice@example.com",
            method="POST",
            headers={"content-type": "application/json"},
            body=json.dumps({"aws_access_key": "AK", "aws_secret_access_key": "SK", "aws_session_token": "ST"}),
        ),
        dynamodb=ddb,
        get_account_number=_expired,
        aws_account_table_name="AwsAccountTable",
    )
    assert r_exp["statusCode"] == 200
    assert json.loads(r_exp["body"]) == "The AWS credentials are expired"

    # Non-expiry invalid/truncated STS credentials distinguish exact STS code
    def _invalid_token(_ak, _sk, _st):
        raise ClientError({"Error": {"Code": "InvalidClientTokenId", "Message": "bad token"}}, "GetCallerIdentity")

    r_inv = handle_aws_account(
        _cognito_event(
            "alice@example.com",
            method="POST",
            headers={"content-type": "application/json"},
            body=json.dumps({"aws_access_key": "AK", "aws_secret_access_key": "SK", "aws_session_token": "ST"}),
        ),
        dynamodb=ddb,
        get_account_number=_invalid_token,
        aws_account_table_name="AwsAccountTable",
    )
    assert r_inv["statusCode"] == 200
    assert json.loads(r_inv["body"]).startswith("The AWS credentials are invalid (InvalidClientTokenId).")

    # Newly registered
    r_new = handle_aws_account(
        _cognito_event(
            "alice@example.com",
            method="POST",
            headers={"content-type": "application/json"},
            body=json.dumps({"aws_access_key": "AK1", "aws_secret_access_key": "SK1", "aws_session_token": "ST1"}),
        ),
        dynamodb=ddb,
        get_account_number=lambda *_: "111122223333",
        aws_account_table_name="AwsAccountTable",
    )
    assert json.loads(r_new["body"]) == "Your AWS account is 111122223333 and newly registered."

    # Same account updates credentials
    r_upd = handle_aws_account(
        _cognito_event(
            "alice@example.com",
            method="POST",
            headers={"content-type": "application/json"},
            body=json.dumps({"aws_access_key": "AK2", "aws_secret_access_key": "SK2", "aws_session_token": "ST2"}),
        ),
        dynamodb=ddb,
        get_account_number=lambda *_: "111122223333",
        aws_account_table_name="AwsAccountTable",
    )
    assert json.loads(r_upd["body"]) == "Your AWS account is 111122223333 and updated your key."

    # Different account for same user blocked
    r_chg = handle_aws_account(
        _cognito_event(
            "alice@example.com",
            method="POST",
            headers={"content-type": "application/json"},
            body=json.dumps({"aws_access_key": "AK3", "aws_secret_access_key": "SK3", "aws_session_token": "ST3"}),
        ),
        dynamodb=ddb,
        get_account_number=lambda *_: "999988887777",
        aws_account_table_name="AwsAccountTable",
    )
    assert json.loads(r_chg["body"]) == "Your AWS account is 999988887777 and not allowed change aws account."

    # Sharing AWS account with another student blocked
    r_share = handle_aws_account(
        _cognito_event(
            "bob@example.com",
            method="POST",
            headers={"content-type": "application/json"},
            body=json.dumps({"aws_access_key": "AK4", "aws_secret_access_key": "SK4", "aws_session_token": "ST4"}),
        ),
        dynamodb=ddb,
        get_account_number=lambda *_: "111122223333",
        aws_account_table_name="AwsAccountTable",
    )
    assert json.loads(r_share["body"]) == "Your AWS account is 111122223333 and not allowed to share aws account."


def test_aws_account_status_missing_valid_expired_and_unauthenticated():
    from datetime import datetime, timedelta, timezone

    accounts = _MemoryTable(pk="User")
    ddb = _MemoryDynamo({"AwsAccountTable": accounts})
    verifier = _make_verify_jwt({"tok-alice": {"email": "alice@example.com", "groups": ["students"]}})

    # 1. Invalid / missing Bearer token -> 401
    r_bad_tok = handle_aws_account(
        {"headers": {"Authorization": "Bearer unknown"}, "queryStringParameters": {"action": "status"}},
        dynamodb=ddb,
        aws_account_table_name="AwsAccountTable",
        verify_jwt=verifier,
    )
    assert r_bad_tok["statusCode"] == 401

    # 2. Missing stored AWS credentials -> status=missing
    r_missing = handle_aws_account(
        _cognito_event("alice@example.com", query={"action": "status"}),
        dynamodb=ddb,
        aws_account_table_name="AwsAccountTable",
    )
    assert r_missing["statusCode"] == 200
    body_missing = json.loads(r_missing["body"])
    assert body_missing["status"] == "missing"
    assert body_missing["labDurationSeconds"] == 14400

    # 3. Valid temporary ASIA... credentials saved 1 hour ago -> ~3h left
    saved_1h_ago = (datetime.now(timezone.utc) - timedelta(hours=1)).strftime("%Y%m%d%H%M%S")
    accounts.put_item(
        Item={
            "User": "alice@example.com",
            "AwsAccountNumber": "111122223333",
            "AccessKeyId": "ASIAEXAMPLEKEY1234",
            "SecretAccessKey": "SK1",
            "SessionToken": "ST1",
            "Time": saved_1h_ago,
        }
    )
    r_valid = handle_aws_account(
        {"headers": {"Authorization": "Bearer tok-alice"}, "queryStringParameters": {"action": "status"}},
        dynamodb=ddb,
        get_account_number=lambda *_: "111122223333",
        aws_account_table_name="AwsAccountTable",
        verify_jwt=verifier,
    )
    assert r_valid["statusCode"] == 200
    body_valid = json.loads(r_valid["body"])
    assert body_valid["status"] == "valid"
    assert body_valid["accountId"] == "111122223333"
    assert body_valid["isTemporary"] is True
    assert 10700 <= body_valid["estimatedRemainingSeconds"] <= 10850
    assert body_valid["savedAt"].endswith("Z")

    # 4. Expired credentials -> ClientError yields status=expired & 0 remaining
    def _expired(*_):
        raise ClientError({"Error": {"Code": "ExpiredToken", "Message": "security token expired"}}, "GetCallerIdentity")

    r_exp = handle_aws_account(
        _cognito_event("alice@example.com", query={"action": "status"}),
        dynamodb=ddb,
        get_account_number=_expired,
        aws_account_table_name="AwsAccountTable",
    )
    assert r_exp["statusCode"] == 200
    body_exp = json.loads(r_exp["body"])
    assert body_exp["status"] == "expired"
    assert body_exp["estimatedRemainingSeconds"] == 0
    assert body_exp["errorCode"] == "ExpiredToken"


def test_marks_and_reset_marks_full_lifecycle():
    passed = _MemoryTable(
        [
            {
                "User": "alice@example.com",
                "Test": "stateful:sample:002_sqs_fix_visibility_timeout",
                "Marks": Decimal("10"),
                "Time": "20261211051020",
                "LogUrl": "https://s3/log2",
                "JsonResultUrl": "https://s3/log2",
                "XmlResultUrl": "https://s3/log2",
            },
            {
                "User": "alice@example.com",
                "Test": "stateful:sample:001_sqs_queue_basic",
                "Marks": Decimal("10"),
                "Time": "20261211050000",
                "LogUrl": "https://s3/log1",
                "JsonResultUrl": "https://s3/log1",
                "XmlResultUrl": "https://s3/log1",
            },
        ],
        pk="User",
        sk="Test",
    )
    failed = _MemoryTable(
        [
            {
                "User": "alice@example.com",
                "TestTime": "20261211051500",
                "Test": "stateful:sample:003_lambda_dynamodb_debug",
                "Time": "20261211051500",
                "LogUrl": "https://s3/fail",
                "JsonResultUrl": "https://s3/fail",
                "XmlResultUrl": "https://s3/fail",
            }
        ],
        pk="User",
        sk="TestTime",
    )
    tasks = _MemoryTable(
        [{"email": "alice@example.com", "gameTask": "sample#001_sqs_queue_basic", "status": "COMPLETED"}],
        pk="email",
        sk="gameTask",
    )
    ddb = _MemoryDynamo(
        {
            "PassedTestTable": passed,
            "FailedTestTable": failed,
            "TaskStateTable": tasks,
        }
    )

    r_pass = handle_get_passed_test(
        _cognito_event("alice@example.com"),
        dynamodb=ddb,
        passed_table_name="PassedTestTable",
    )
    assert r_pass["statusCode"] == 200
    rows = json.loads(r_pass["body"])
    assert [r["test"] for r in rows] == [
        "stateful:sample:001_sqs_queue_basic",
        "stateful:sample:002_sqs_fix_visibility_timeout",
    ]
    assert rows[0]["mark"] == 10
    assert rows[0]["time"] == "2026-12-11T05:00:00"
    assert rows[0]["logUrl"] == "https://s3/log1"

    r_fail = handle_get_last_failed_test(
        _cognito_event("alice@example.com"),
        dynamodb=ddb,
        failed_table_name="FailedTestTable",
    )
    assert r_fail["statusCode"] == 200
    last_fail = json.loads(r_fail["body"])
    assert last_fail["test"] == "stateful:sample:003_lambda_dynamodb_debug"
    assert last_fail["logUrl"] == "https://s3/fail"

    # GET rejected on /resetmarks
    r_bad_method = handle_reset_marks(
        _cognito_event("alice@example.com", method="GET"),
        dynamodb=ddb,
        passed_table_name="PassedTestTable",
        failed_table_name="FailedTestTable",
        task_state_table_name="TaskStateTable",
    )
    assert r_bad_method["statusCode"] == 405

    # POST clears passed & failed, and resets task states to NOT_STARTED preserving incremented reset_count
    r_reset = handle_reset_marks(
        _cognito_event("alice@example.com", method="POST"),
        dynamodb=ddb,
        passed_table_name="PassedTestTable",
        failed_table_name="FailedTestTable",
        task_state_table_name="TaskStateTable",
    )
    assert r_reset["statusCode"] == 200
    assert json.loads(r_reset["body"]) == {"isSuccess": True}
    assert passed.items == []
    assert failed.items == []
    assert len(tasks.items) == 1
    assert tasks.items[0]["status"] == "not_started"
    assert tasks.items[0]["reset_count"] == 1
    assert tasks.items[0]["total_points"] == 0

    # After reset, getthelastfailedtest returns []
    r_fail_after = handle_get_last_failed_test(
        _cognito_event("alice@example.com"),
        dynamodb=ddb,
        failed_table_name="FailedTestTable",
    )
    assert json.loads(r_fail_after["body"]) == []


def test_marks_handlers_resign_report_urls_on_demand():
    passed = _MemoryTable(
        [
            {
                "User": "alice@example.com",
                "Test": "stateful:sample:001_sqs",
                "Marks": 25,
                "Time": "2026-12-11T05:00:00Z",
                "LogUrl": "https://my-reports-bucket.s3.amazonaws.com/stateful/sample/alice/report_ok.html?AWSAccessKeyId=OLD_STS",
            },
            {
                "User": "alice@example.com",
                "Test": "legacy_non_bucket",
                "Marks": 10,
                "Time": "2026-12-11T05:05:00Z",
                "LogUrl": "https://other.example/keep-as-is.html",
            },
        ],
        pk="User",
        sk="Test",
    )
    failed = _MemoryTable(
        [
            {
                "User": "alice@example.com",
                "TestTime": "2026-12-11T06:00:00Z#stateful:sample:003_lambda",
                "Test": "stateful:sample:003_lambda",
                "Time": "2026-12-11T06:00:00Z",
                "LogUrl": "https://s3.us-east-1.amazonaws.com/my-reports-bucket/stateful/sample/alice/report_fail.html?X-Amz-Security-Token=EXPIRED",
            }
        ],
        pk="User",
        sk="TestTime",
    )
    ddb = _MemoryDynamo({"PassedTestTable": passed, "FailedTestTable": failed})

    signed_calls: List[tuple] = []

    class _FakeS3:
        def generate_presigned_url(self, op: str, Params: Dict[str, Any], ExpiresIn: int) -> str:
            signed_calls.append((op, Params["Bucket"], Params["Key"], ExpiresIn))
            return f"https://resigned.example/{Params['Bucket']}/{Params['Key']}?exp={ExpiresIn}"

    fake_s3 = _FakeS3()
    r_pass = handle_get_passed_test(
        _cognito_event("alice@example.com"),
        dynamodb=ddb,
        passed_table_name="PassedTestTable",
        s3_client=fake_s3,
        report_bucket_name="my-reports-bucket",
    )
    rows = json.loads(r_pass["body"])
    by_test = {r["test"]: r for r in rows}
    assert by_test["stateful:sample:001_sqs"]["logUrl"] == (
        "https://resigned.example/my-reports-bucket/stateful/sample/alice/report_ok.html?exp=3600"
    )
    assert by_test["legacy_non_bucket"]["logUrl"] == "https://other.example/keep-as-is.html"

    r_fail = handle_get_last_failed_test(
        _cognito_event("alice@example.com"),
        dynamodb=ddb,
        failed_table_name="FailedTestTable",
        s3_client=fake_s3,
        report_bucket_name="my-reports-bucket",
    )
    fail_row = json.loads(r_fail["body"])
    assert fail_row["logUrl"] == (
        "https://resigned.example/my-reports-bucket/stateful/sample/alice/report_fail.html?exp=3600"
    )
    assert len(signed_calls) == 2


def test_get_passed_test_exposes_full_marks_and_hint_used_and_resetmarks_preserves_sticky_hints():
    passed = _MemoryTable(
        [
            {
                "User": "alice@example.com",
                "Test": "stateful:sample:003_lambda_debug",
                "Marks": Decimal("10"),
                "FullMarks": Decimal("20"),
                "HintUsed": True,
                "Time": "20261212093000",
                "LogUrl": "https://example.edu/report.html",
            },
            {
                "User": "alice@example.com",
                "Test": "stateful:sample:001_sqs_queue_basic",
                "Marks": Decimal("20"),
                "FullMarks": Decimal("20"),
                "HintUsed": False,
                "Time": "20261212091500",
                "LogUrl": "https://example.edu/report1.html",
            },
        ],
        pk="User",
        sk="Test",
    )
    failed = _MemoryTable([], pk="User", sk="TestTime")
    tasks = _MemoryTable(
        [
            {
                "email": "alice@example.com",
                "gameTask": "sample#003_lambda_debug",
                "game": "sample",
                "task_id": "003_lambda_debug",
                "status": "completed",
                "reset_count": 2,
                "detailed_instruction_unlocked": True,
            },
            {
                "email": "alice@example.com",
                "gameTask": "HINT_USED#sample#003_lambda_debug",
                "unlocked_at": "2026-12-12T09:00:00+00:00",
            },
        ],
        pk="email",
        sk="gameTask",
    )
    ddb = _MemoryDynamo(
        {
            "PassedTestTable": passed,
            "FailedTestTable": failed,
            "TaskStateTable": tasks,
        }
    )

    r_pass = handle_get_passed_test(
        _cognito_event("alice@example.com"),
        dynamodb=ddb,
        passed_table_name="PassedTestTable",
    )
    assert r_pass["statusCode"] == 200
    rows = {r["test"]: r for r in json.loads(r_pass["body"])}
    assert rows["stateful:sample:003_lambda_debug"]["mark"] == 10
    assert rows["stateful:sample:003_lambda_debug"]["full_marks"] == 20
    assert rows["stateful:sample:003_lambda_debug"]["hint_used"] is True
    assert rows["stateful:sample:001_sqs_queue_basic"]["mark"] == 20
    assert rows["stateful:sample:001_sqs_queue_basic"]["full_marks"] == 20
    assert rows["stateful:sample:001_sqs_queue_basic"]["hint_used"] is False

    # POST /resetmarks preserves permanent HINT_USED# markers and increments reset_count
    r_reset = handle_reset_marks(
        _cognito_event("alice@example.com", method="POST"),
        dynamodb=ddb,
        passed_table_name="PassedTestTable",
        failed_table_name="FailedTestTable",
        task_state_table_name="TaskStateTable",
    )
    assert r_reset["statusCode"] == 200
    by_sk = {it["gameTask"]: it for it in tasks.items}
    assert "HINT_USED#sample#003_lambda_debug" in by_sk
    assert by_sk["HINT_USED#sample#003_lambda_debug"]["unlocked_at"] == "2026-12-12T09:00:00+00:00"
    reset_state = by_sk["sample#003_lambda_debug"]
    assert reset_state["status"] == "not_started"
    assert reset_state["reset_count"] == 3
    assert reset_state["detailed_instruction_unlocked"] is True
    assert reset_state["total_points"] == 0


def test_marks_handlers_reuse_boto3_clients_and_deduplicate_report_urls(monkeypatch):
    import boto3
    from pathlib import Path
    import subprocess
    import sys

    import common.s3 as s3_mod
    import platform_api.app as platform_app

    passed_rows = [
        {
            "User": "alice@example.com",
            "Test": f"stateful:sample:{i:03d}_task",
            "Marks": Decimal("10"),
            "FullMarks": Decimal("10"),
            "Time": f"202612110500{i:02d}",
            "LogUrl": f"https://my-reports-bucket.s3.amazonaws.com/stateful/sample/alice/report_{i}.html?X-Amz-Security-Token=OLD",
            "JsonResultUrl": f"https://my-reports-bucket.s3.amazonaws.com/stateful/sample/alice/report_{i}.html?X-Amz-Security-Token=OLD",
            "XmlResultUrl": f"https://my-reports-bucket.s3.amazonaws.com/stateful/sample/alice/report_{i}.html?X-Amz-Security-Token=OLD",
        }
        for i in range(15)
    ]
    passed_rows.append(
        {
            "User": "alice@example.com",
            "Test": "stateful:sample:099_distinct",
            "Marks": Decimal("20"),
            "FullMarks": Decimal("20"),
            "Time": "20261211050059",
            "LogUrl": "https://my-reports-bucket.s3.amazonaws.com/stateful/sample/alice/report_99_log.html?X-Amz-Security-Token=OLD",
            "JsonResultUrl": "https://my-reports-bucket.s3.amazonaws.com/stateful/sample/alice/report_99.json?X-Amz-Security-Token=OLD",
            "XmlResultUrl": "https://my-reports-bucket.s3.amazonaws.com/stateful/sample/alice/report_99_log.html?X-Amz-Security-Token=OLD",
        }
    )
    passed = _MemoryTable(passed_rows, pk="User", sk="Test")
    failed = _MemoryTable(
        [
            {
                "User": "alice@example.com",
                "TestTime": "20261211051500",
                "Test": "stateful:sample:015_fail",
                "Time": "20261211051500",
                "LogUrl": "https://my-reports-bucket.s3.amazonaws.com/stateful/sample/alice/report_fail.html?X-Amz-Security-Token=OLD",
                "JsonResultUrl": "https://my-reports-bucket.s3.amazonaws.com/stateful/sample/alice/report_fail.html?X-Amz-Security-Token=OLD",
                "XmlResultUrl": "https://my-reports-bucket.s3.amazonaws.com/stateful/sample/alice/report_fail.html?X-Amz-Security-Token=OLD",
            }
        ],
        pk="User",
        sk="TestTime",
    )
    ddb = _MemoryDynamo(
        {
            "PassedTestTable": passed,
            "FailedTestTable": failed,
        }
    )

    signed_calls: List[tuple] = []
    ddb_creations = 0
    s3_creations = 0

    class _FakeS3:
        def generate_presigned_url(self, op: str, Params: Dict[str, Any], ExpiresIn: int) -> str:
            signed_calls.append((op, Params["Bucket"], Params["Key"], ExpiresIn))
            return f"https://resigned.example/{Params['Bucket']}/{Params['Key']}?exp={ExpiresIn}"

    fake_s3 = _FakeS3()

    def _fake_resource(service_name: str, *args: Any, **kwargs: Any):
        nonlocal ddb_creations
        if service_name == "dynamodb":
            ddb_creations += 1
            return ddb
        raise AssertionError(f"Unexpected boto3.resource({service_name!r})")

    def _fake_client(service_name: str, *args: Any, **kwargs: Any):
        nonlocal s3_creations
        if service_name == "s3":
            s3_creations += 1
            return fake_s3
        raise AssertionError(f"Unexpected boto3.client({service_name!r})")

    monkeypatch.setenv("PASSED_TEST_TABLE", "PassedTestTable")
    monkeypatch.setenv("FAILED_TEST_TABLE", "FailedTestTable")
    monkeypatch.setenv("TEST_RESULT_BUCKET", "my-reports-bucket")
    monkeypatch.setattr(boto3, "resource", _fake_resource)
    monkeypatch.setattr(boto3, "client", _fake_client)

    platform_app._DEFAULT_DYNAMODB_RESOURCE = None
    s3_mod._DEFAULT_S3_CLIENT = None
    try:
        r1 = handle_get_passed_test(_cognito_event("alice@example.com"))
        r2 = handle_get_passed_test(_cognito_event("alice@example.com"))
        r_fail = handle_get_last_failed_test(_cognito_event("alice@example.com"))

        assert r1["statusCode"] == 200
        assert r2["statusCode"] == 200
        assert r_fail["statusCode"] == 200
        rows = json.loads(r1["body"])
        assert len(rows) == 16
        assert rows[0]["logUrl"].startswith("https://resigned.example/my-reports-bucket/")
        assert rows[0]["jsonResultUrl"] == rows[0]["logUrl"]
        assert rows[0]["xmlResultUrl"] == rows[0]["logUrl"]
        assert rows[-1]["logUrl"] != rows[-1]["jsonResultUrl"]
        assert rows[-1]["logUrl"] == rows[-1]["xmlResultUrl"]

        # Reused module-level clients across all 3 invocations (1 DynamoDB resource + 1 S3 client).
        assert ddb_creations == 1
        assert s3_creations == 1
        # 17 unique URLs per get_passed_test call (15 shared + 2 distinct) + 1 unique URL for get_last_failed_test.
        assert len(signed_calls) == 17 + 17 + 1
    finally:
        platform_app._DEFAULT_DYNAMODB_RESOURCE = None
        s3_mod._DEFAULT_S3_CLIENT = None

    # Lightweight marks/config Lambdas do not include cryptography from StatefulGraderLayer;
    # verify importing platform_api.app never eagerly imports cryptography.
    stateful_root = str(Path(__file__).resolve().parents[1])
    proc = subprocess.run(
        [
            sys.executable,
            "-c",
            (
                "import sys; "
                f"sys.path.insert(0, {stateful_root!r}); "
                "import platform_api.app; "
                "assert 'cryptography' not in sys.modules, 'cryptography must stay lazy'"
            ),
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, proc.stderr or proc.stdout


def test_handle_game_session_single_active_session_lifecycle():
    sessions = _MemoryTable(pk="scope_key")
    ddb = _MemoryDynamo({"SessionTable": sessions})

    # Unauthenticated -> 401
    unauth = handle_auth_session(
        {"httpMethod": "POST", "path": "/Prod/game-session", "headers": {}, "body": "{}"},
        dynamodb=ddb,
        session_table_name="SessionTable",
    )
    assert unauth["statusCode"] == 401

    # Invalid sessionId -> 400
    bad_sid = handle_game_session(
        _cognito_event(
            "Alice@example.com",
            method="POST",
            path="/Prod/game-session",
            body=json.dumps({"action": "claim", "sessionId": "bad"}),
        ),
        dynamodb=ddb,
        session_table_name="SessionTable",
    )
    assert bad_sid["statusCode"] == 400

    # Session A claims lease via handle_auth_session router
    c1 = handle_auth_session(
        _cognito_event(
            "Alice@example.com",
            method="POST",
            path="/Prod/game-session",
            body=json.dumps({"action": "claim", "sessionId": "session-alpha-1111"}),
        ),
        dynamodb=ddb,
        session_table_name="SessionTable",
        now_fn=lambda: 1_800_000_000.0,
    )
    assert c1["statusCode"] == 200
    assert json.loads(c1["body"]) == {"active": True, "sessionId": "session-alpha-1111", "takenOver": False}

    # Heartbeat for A succeeds
    hb_a1 = handle_auth_session(
        _cognito_event(
            "Alice@example.com",
            method="POST",
            path="/Prod/game-session",
            body=json.dumps({"action": "heartbeat", "sessionId": "session-alpha-1111"}),
        ),
        dynamodb=ddb,
        session_table_name="SessionTable",
        now_fn=lambda: 1_800_000_010.0,
    )
    assert hb_a1["statusCode"] == 200
    assert json.loads(hb_a1["body"]) == {"active": True, "sessionId": "session-alpha-1111"}

    # Session B takes over
    c2 = handle_auth_session(
        _cognito_event(
            "Alice@example.com",
            method="POST",
            path="/Prod/game-session",
            body=json.dumps({"action": "claim", "sessionId": "session-bravo-2222"}),
        ),
        dynamodb=ddb,
        session_table_name="SessionTable",
        now_fn=lambda: 1_800_000_020.0,
    )
    assert c2["statusCode"] == 200
    assert json.loads(c2["body"]) == {"active": True, "sessionId": "session-bravo-2222", "takenOver": True}

    # Session A heartbeat now reports replaced=True
    hb_a2 = handle_auth_session(
        _cognito_event(
            "Alice@example.com",
            method="POST",
            path="/Prod/game-session",
            body=json.dumps({"action": "heartbeat", "sessionId": "session-alpha-1111"}),
        ),
        dynamodb=ddb,
        session_table_name="SessionTable",
        now_fn=lambda: 1_800_000_030.0,
    )
    assert hb_a2["statusCode"] == 200
    assert json.loads(hb_a2["body"]) == {"active": False, "replaced": True}

    # Stale release from A must NOT evict B's active lease
    rel_a = handle_auth_session(
        _cognito_event(
            "Alice@example.com",
            method="POST",
            path="/Prod/game-session",
            body=json.dumps({"action": "release", "sessionId": "session-alpha-1111"}),
        ),
        dynamodb=ddb,
        session_table_name="SessionTable",
    )
    assert rel_a["statusCode"] == 200
    assert sessions.get_item(Key={"scope_key": "GAME_SESSION#alice@example.com"})["Item"]["sessionId"] == "session-bravo-2222"

    # Owner B release clears the lease
    rel_b = handle_auth_session(
        _cognito_event(
            "Alice@example.com",
            method="POST",
            path="/Prod/game-session",
            body=json.dumps({"action": "release", "sessionId": "session-bravo-2222"}),
        ),
        dynamodb=ddb,
        session_table_name="SessionTable",
    )
    assert rel_b["statusCode"] == 200
    assert sessions.get_item(Key={"scope_key": "GAME_SESSION#alice@example.com"}) == {}
