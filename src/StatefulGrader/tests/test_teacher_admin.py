"""Comprehensive offline unit tests for Cognito-authenticated Teacher Admin backend (`teacher_admin`)."""
from __future__ import annotations

import base64
from datetime import datetime, timezone
import io
import json
from typing import Any, Dict, List, Optional
import xml.etree.ElementTree as ET
import zipfile

from botocore.exceptions import ClientError

from auth.jwt_verify import AuthError
from common.database.repositories import GraderConfigRepository
from teacher_admin import app as admin_app


class _FakeTable:
    def __init__(self, key_fields: tuple[str, ...]) -> None:
        self.key_fields = key_fields
        self.items: Dict[tuple[Any, ...], Dict[str, Any]] = {}

    def _key(self, item_or_key: Dict[str, Any]) -> tuple[Any, ...]:
        return tuple(item_or_key[k] for k in self.key_fields)

    def put_item(
        self,
        *,
        Item: Dict[str, Any],
        ConditionExpression: str = "",
        ExpressionAttributeValues: Optional[Dict[str, Any]] = None,
    ) -> None:
        key = self._key(Item)
        existing = self.items.get(key)
        if ConditionExpression == "attribute_not_exists(PK)" and existing is not None:
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "PutItem")
        if ConditionExpression == "revision = :rev" and ExpressionAttributeValues:
            if not existing or existing.get("revision") != ExpressionAttributeValues[":rev"]:
                raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "PutItem")
        if "attribute_not_exists(#user)" in ConditionExpression and existing is not None:
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "PutItem")
        self.items[key] = dict(Item)

    def get_item(self, *, Key: Dict[str, Any], **_kw: Any) -> Dict[str, Any]:
        item = self.items.get(self._key(Key))
        return {"Item": dict(item)} if item else {}

    def delete_item(self, *, Key: Dict[str, Any], **_kw: Any) -> None:
        self.items.pop(self._key(Key), None)

    def update_item(
        self,
        *,
        Key: Dict[str, Any],
        UpdateExpression: str = "",
        ExpressionAttributeValues: Optional[Dict[str, Any]] = None,
    ) -> None:
        key = self._key(Key)
        item = dict(self.items.get(key) or Key)
        if "REMOVE lastPassedAt" in UpdateExpression:
            item.pop("lastPassedAt", None)
        if "completedAt = :zero" in UpdateExpression and ExpressionAttributeValues:
            item["completedAt"] = ExpressionAttributeValues[":zero"]
        self.items[key] = item

    def scan(self, **kwargs: Any) -> Dict[str, Any]:
        proj = kwargs.get("ProjectionExpression") or ""
        names = kwargs.get("ExpressionAttributeNames") or {}
        if proj:
            allowed = []
            for raw in proj.split(","):
                tok = raw.strip()
                allowed.append(names.get(tok, tok))
            out = [{k: v for k, v in it.items() if k in allowed} for it in self.items.values()]
            return {"Items": out}
        return {"Items": [dict(i) for i in self.items.values()]}

    def query(
        self,
        *,
        KeyConditionExpression: Any = None,
        ScanIndexForward: bool = True,
        Limit: Optional[int] = None,
        **_kw: Any,
    ) -> Dict[str, Any]:
        items = list(self.items.values())
        if KeyConditionExpression is not None:
            pk_val, sk_prefix = _extract_key_filter(KeyConditionExpression)
            if pk_val is not None:
                pk_name = self.key_fields[0]
                items = [it for it in items if it.get(pk_name) == pk_val]
            if sk_prefix is not None and len(self.key_fields) > 1:
                sk_name = self.key_fields[1]
                items = [it for it in items if str(it.get(sk_name) or "").startswith(sk_prefix)]
        if len(self.key_fields) > 1:
            sk_name = self.key_fields[1]
            items.sort(key=lambda i: str(i.get(sk_name) or ""), reverse=not ScanIndexForward)
        if Limit is not None:
            items = items[:Limit]
        return {"Items": [dict(i) for i in items]}


def _extract_key_filter(expr: Any) -> tuple[Optional[Any], Optional[str]]:
    vals = getattr(expr, "_values", None)
    op = getattr(expr, "expression_operator", None)
    if op == "AND" and isinstance(vals, tuple) and len(vals) == 2:
        pk_val, _ = _extract_key_filter(vals[0])
        _, sk_prefix = _extract_key_filter(vals[1])
        return pk_val, sk_prefix
    if op == "=" and isinstance(vals, tuple) and len(vals) == 2:
        return vals[1], None
    if op == "begins_with" and isinstance(vals, tuple) and len(vals) == 2:
        return None, str(vals[1])
    return None, None


class _FakeDdb:
    def __init__(self) -> None:
        self.tables: Dict[str, _FakeTable] = {
            "AdminAuditTable": _FakeTable(("pk", "sk")),
            "AuthWhitelistTable": _FakeTable(("scope_key",)),
            "AwsAccountTable": _FakeTable(("User",)),
            "PassedTestTable": _FakeTable(("User", "Test")),
            "FailedTestTable": _FakeTable(("User", "TestTime")),
            "TaskStateTable": _FakeTable(("email", "gameTask")),
            "GameSourceTable": _FakeTable(("game",)),
            "GraderConfigTable": _FakeTable(("kind", "id")),
            "WebSocketThrottleTable": _FakeTable(("scope_key",)),
            "WebSocketExecutionGuardTable": _FakeTable(("scope_key",)),
            "VoicePracticeTable": _FakeTable(("PK", "SK")),
            "MultiplayerRoomTable": _FakeTable(("roomId",)),
        }

    def Table(self, name: str) -> _FakeTable:
        return self.tables[name]


class _FakeS3:
    def __init__(self) -> None:
        self.objects: Dict[tuple[str, str], bytes] = {}

    def put_object(self, Bucket: str, Key: str, Body: bytes) -> None:
        self.objects[(Bucket, Key)] = Body

    def get_object(self, Bucket: str, Key: str) -> Dict[str, Any]:
        return {"Body": io.BytesIO(self.objects[(Bucket, Key)])}

    def copy_object(self, Bucket: str, CopySource: Dict[str, str], Key: str) -> None:
        self.objects[(Bucket, Key)] = self.objects[(CopySource["Bucket"], CopySource["Key"])]

    def generate_presigned_url(self, op: str, Params: Dict[str, Any], ExpiresIn: int = 600) -> str:
        return f"https://{Params['Bucket']}.s3.amazonaws.com/{Params['Key']}?op={op}&exp={ExpiresIn}"


class _FakeCognito:
    def __init__(self) -> None:
        self.users: Dict[str, Dict[str, Any]] = {}
        self.groups: Dict[str, set[str]] = {"teachers": set(), "students": set()}
        self.signed_out: List[str] = []
        self.passwords: Dict[str, Dict[str, Any]] = {}
        self.create_calls: List[Dict[str, Any]] = []

    def add_user(
        self,
        email: str,
        *,
        username: Optional[str] = None,
        is_teacher: bool = False,
        enabled: bool = True,
        status: str = "CONFIRMED",
    ) -> Dict[str, Any]:
        uname = username or email
        rec = {
            "Username": uname,
            "Attributes": [
                {"Name": "email", "Value": email},
                {"Name": "email_verified", "Value": "true"},
            ],
            "UserStatus": status,
            "Enabled": enabled,
            "UserCreateDate": datetime(2026, 12, 15, 1, 0, 0, tzinfo=timezone.utc),
            "UserLastModifiedDate": datetime(2026, 12, 15, 2, 0, 0, tzinfo=timezone.utc),
        }
        self.users[uname] = rec
        self.groups["students"].add(uname)
        if is_teacher:
            self.groups["teachers"].add(uname)
        return rec

    def list_users_in_group(self, UserPoolId: str, GroupName: str, **_kw: Any) -> Dict[str, Any]:
        members = self.groups.get(GroupName, set())
        return {"Users": [dict(self.users[u]) for u in sorted(members) if u in self.users]}

    def list_users(self, UserPoolId: str, **_kw: Any) -> Dict[str, Any]:
        return {"Users": [dict(self.users[u]) for u in sorted(self.users)]}

    def admin_create_user(
        self,
        UserPoolId: str,
        Username: str,
        UserAttributes: List[Dict[str, str]],
        DesiredDeliveryMediums: Optional[List[str]] = None,
        TemporaryPassword: Optional[str] = None,
        MessageAction: Optional[str] = None,
    ) -> Dict[str, Any]:
        if Username in self.users:
            raise ClientError(
                {"Error": {"Code": "UsernameExistsException", "Message": "User already exists"}},
                "AdminCreateUser",
            )
        self.create_calls.append(
            {
                "Username": Username,
                "MessageAction": MessageAction,
                "TemporaryPassword": TemporaryPassword,
                "DesiredDeliveryMediums": DesiredDeliveryMediums,
            }
        )
        rec = {
            "Username": Username,
            "Attributes": list(UserAttributes),
            "UserStatus": "FORCE_CHANGE_PASSWORD",
            "Enabled": True,
            "UserCreateDate": datetime(2026, 12, 15, 6, 0, 0, tzinfo=timezone.utc),
            "UserLastModifiedDate": datetime(2026, 12, 15, 6, 0, 0, tzinfo=timezone.utc),
        }
        self.users[Username] = rec
        if TemporaryPassword:
            self.passwords[Username] = {"password": TemporaryPassword, "permanent": False}
        return {"User": dict(rec)}

    def admin_set_user_password(
        self,
        UserPoolId: str,
        Username: str,
        Password: str,
        Permanent: bool = False,
    ) -> Dict[str, Any]:
        if Username not in self.users:
            raise ClientError(
                {"Error": {"Code": "UserNotFoundException", "Message": "User does not exist"}},
                "AdminSetUserPassword",
            )
        self.passwords[Username] = {"password": Password, "permanent": Permanent}
        self.users[Username]["UserStatus"] = "CONFIRMED" if Permanent else "FORCE_CHANGE_PASSWORD"
        return {}

    def admin_add_user_to_group(self, UserPoolId: str, Username: str, GroupName: str) -> Dict[str, Any]:
        self.groups.setdefault(GroupName, set()).add(Username)
        return {}

    def admin_remove_user_from_group(self, UserPoolId: str, Username: str, GroupName: str) -> Dict[str, Any]:
        self.groups.setdefault(GroupName, set()).discard(Username)
        return {}

    def admin_disable_user(self, UserPoolId: str, Username: str) -> Dict[str, Any]:
        if Username in self.users:
            self.users[Username]["Enabled"] = False
        return {}

    def admin_enable_user(self, UserPoolId: str, Username: str) -> Dict[str, Any]:
        if Username in self.users:
            self.users[Username]["Enabled"] = True
        return {}

    def admin_user_global_sign_out(self, UserPoolId: str, Username: str) -> Dict[str, Any]:
        self.signed_out.append(Username)
        return {}

    def admin_delete_user(self, UserPoolId: str, Username: str) -> Dict[str, Any]:
        self.users.pop(Username, None)
        for members in self.groups.values():
            members.discard(Username)
        return {}


def _make_pack_zip(game: str = "lab02", *, zip_slip: bool = False) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        if zip_slip:
            zf.writestr("../evil.txt", "bad")
        zf.writestr("conftest.py", "import pytest\n")
        zf.writestr(f"tests/{game}/01_vpc/challenge.md", "# Build a VPC\n")
        zf.writestr(
            f"tests/{game}/01_vpc/metadata.json",
            json.dumps(
                {
                    "title": "Build a VPC",
                    "difficulty": "beginner",
                    "estimated_minutes": 10,
                    "marks": 20,
                    "setup_seconds_estimate": 5,
                    "check_seconds_estimate": 10,
                    "check_fail_seconds_estimate": 5,
                    "cleanup_seconds_estimate": 5,
                }
            ),
        )
    return buf.getvalue()


def _base_deps(ddb: _FakeDdb, s3: _FakeS3, cognito: _FakeCognito) -> Dict[str, Any]:
    return {
        "dynamodb": ddb,
        "s3_client": s3,
        "cognito_client": cognito,
        "cognito_user_pool_id": "us-east-1_TestPool",
        "cognito_client_id": "client-123",
        "auth_whitelist_table_name": "AuthWhitelistTable",
        "auth_registration_mode": "hybrid",
        "auth_student_domains": "stu.example.edu",
        "auth_teacher_domains": "example.edu",
        "auth_bootstrap_teachers": "teacher@example.edu",
        "auth_auto_teacher_domains": "false",
        "stack_name": "AwsWarriorTest",
        "rest_api_id": "rest123",
        "audit_table_name": "AdminAuditTable",
        "aws_account_table_name": "AwsAccountTable",
        "passed_table_name": "PassedTestTable",
        "failed_table_name": "FailedTestTable",
        "task_state_table_name": "TaskStateTable",
        "game_source_table_name": "GameSourceTable",
        "game_source_bucket": "game-source-bkt",
        "grader_config_table_name": "GraderConfigTable",
        "report_bucket": "report-bkt",
        "session_table_name": "WebSocketThrottleTable",
        "guard_table_name": "WebSocketExecutionGuardTable",
        "voice_table_name": "VoicePracticeTable",
        "mp_room_table_name": "MultiplayerRoomTable",
        "mp_image_arn": "",
        "mp_guardrail_id": "gr123",
        "mp_guardrail_version": "1",
        "mp_allowed_rooms": "cloudlands",
        "mp_blocklist_env": "envbad",
        "now_fn": lambda: datetime(2026, 12, 15, 6, 0, 0, tzinfo=timezone.utc),
    }


def _admin_event(
    method: str,
    path: str,
    *,
    email: str = "teacher@example.edu",
    groups: Optional[List[str]] = None,
    body: Optional[Dict[str, Any]] = None,
    csrf: bool = True,
    headers: Optional[Dict[str, str]] = None,
    query: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    hdrs = dict(headers or {})
    if csrf and method.upper() not in ("GET", "HEAD", "OPTIONS"):
        hdrs.setdefault("X-Requested-With", "AWSWarriorAdmin")
    ev: Dict[str, Any] = {
        "httpMethod": method,
        "path": path,
        "headers": hdrs,
        "requestContext": {
            "identity": {"sourceIp": "198.51.100.1"},
            "authorizer": {
                "claims": {
                    "email": email,
                    "email_verified": "true",
                    "cognito:groups": list(groups if groups is not None else ["teachers", "students"]),
                }
            },
        },
    }
    if body is not None:
        ev["body"] = json.dumps(body)
    if query is not None:
        ev["queryStringParameters"] = query
    return ev


def test_admin_cognito_auth_enforces_teachers_group_csrf_and_removed_legacy_routes():
    ddb, s3, cognito = _FakeDdb(), _FakeS3(), _FakeCognito()
    deps = _base_deps(ddb, s3, cognito)

    # Unauthenticated request -> 401
    unauth = admin_app.handle_request({"httpMethod": "GET", "path": "/Admin/auth/me", "headers": {}}, **deps)
    assert unauth["statusCode"] == 401
    assert json.loads(unauth["body"])["authenticated"] is False

    # Invalid Bearer token via verify_jwt -> 401
    bad_tok = admin_app.handle_request(
        {"httpMethod": "GET", "path": "/Admin/auth/me", "headers": {"Authorization": "Bearer bad"}},
        verify_jwt=lambda _t: (_ for _ in ()).throw(AuthError("Invalid JWT")),
        **deps,
    )
    assert bad_tok["statusCode"] == 401

    # Verified student (missing 'teachers' Cognito group) -> 403
    stu_resp = admin_app.handle_request(
        _admin_event("GET", "/Admin/overview", email="student@example.org", groups=["students"]),
        **deps,
    )
    assert stu_resp["statusCode"] == 403
    stu_body = json.loads(stu_resp["body"])
    assert stu_body["authenticated"] is True
    assert stu_body["isTeacher"] is False

    # Verified teacher succeeds on GET /auth/me and GET /session with Cache-Control: no-store
    for ep in ("/Admin/auth/me", "/Admin/session"):
        me = admin_app.handle_request(_admin_event("GET", ep), **deps)
        assert me["statusCode"] == 200
        assert me["headers"]["Cache-Control"] == "no-store"
        body = json.loads(me["body"])
        assert body["authenticated"] is True
        assert body["isTeacher"] is True
        assert body["email"] == "teacher@example.edu"

    # Also accepts Authorization: Bearer <token> via verify_jwt hook
    bearer_me = admin_app.handle_request(
        {"httpMethod": "GET", "path": "/Admin/auth/me", "headers": {"Authorization": "Bearer good-teacher"}},
        verify_jwt=lambda t: {"email": "prof@example.edu", "groups": ["teachers", "students"]} if t == "good-teacher" else (_ for _ in ()).throw(AuthError("bad")),
        **deps,
    )
    assert bearer_me["statusCode"] == 200
    assert json.loads(bearer_me["body"])["email"] == "prof@example.edu"

    # Missing CSRF header on mutating request -> 403
    no_csrf = admin_app.handle_request(
        _admin_event("POST", "/Admin/users/action", body={"action": "signout", "username": "u1"}, csrf=False),
        **deps,
    )
    assert no_csrf["statusCode"] == 403

    # Legacy password/cookie/key routes are completely removed -> 404
    for method, path in (
        ("POST", "/Admin/login"),
        ("POST", "/Admin/logout"),
        ("POST", "/Admin/keys/batch"),
        ("POST", "/Admin/keys/orphans"),
    ):
        resp = admin_app.handle_request(_admin_event(method, path, body={}), **deps)
        assert resp["statusCode"] == 404


def test_overview_gradebook_xlsx_and_student_drilldown_never_leak_aws_creds():
    ddb, s3, cognito = _FakeDdb(), _FakeS3(), _FakeCognito()
    deps = _base_deps(ddb, s3, cognito)

    alice = "alice@stu.example.com"
    cognito.add_user("teacher@example.edu", is_teacher=True)
    cognito.add_user(alice)
    ddb.Table("AwsAccountTable").put_item(
        Item={
            "User": alice,
            "Time": "20261215050000",
            "AwsAccountNumber": "123456789012",
            "AccessKeyId": "ASIASECRET1234567890",
            "SecretAccessKey": "super-secret-value",
            "SessionToken": "session-token-secret",
        }
    )
    ddb.Table("PassedTestTable").put_item(
        Item={
            "User": alice,
            "Test": "stateful:sample:01_vpc",
            "Marks": 10,
            "FullMarks": 20,
            "HintUsed": True,
            "Time": "20261215053000",
            "LogUrl": "https://report-bkt.s3.amazonaws.com/stateful/sample/alice/01_vpc/report.html",
        }
    )
    ddb.Table("TaskStateTable").put_item(
        Item={
            "email": alice,
            "gameTask": "HINT_USED#sample#01_vpc",
            "game": "sample",
            "task_id": "01_vpc",
            "unlocked_at": "2026-12-15T05:10:00Z",
        }
    )
    ddb.Table("WebSocketExecutionGuardTable").put_item(
        Item={
            "scope_key": f"game#{alice}#sample#mutation",
            "email": alice,
            "action": "check",
            "task_id": "01_vpc",
            "expires_at": int(datetime(2026, 12, 15, 7, 0, 0, tzinfo=timezone.utc).timestamp()),
        }
    )

    from common.database.repositories import VoiceWalletRewardRepository

    owner = VoiceWalletRewardRepository.owner_id(alice)
    now_sec = int(datetime(2026, 12, 15, 6, 0, 0, tzinfo=timezone.utc).timestamp())
    ddb.Table("VoicePracticeTable").put_item(Item={"PK": f"PLAYER#{owner}", "SK": "WALLET", "mp": 45})
    ddb.Table("VoicePracticeTable").put_item(
        Item={
            "PK": f"PLAYER#{owner}",
            "SK": "ACTIVITY#qa:fis:q1",
            "serviceId": "fis",
            "completed": True,
            "bestScore": 90,
            "lastPassedAt": now_sec - 60,
        }
    )

    # Overview KPIs + zero secret leakage
    ov = admin_app.handle_request(_admin_event("GET", "/Admin/overview"), **deps)
    assert ov["statusCode"] == 200
    assert "ASIASECRET" not in ov["body"]
    assert "super-secret-value" not in ov["body"]
    ov_json = json.loads(ov["body"])
    assert ov_json["awsCredentials"]["valid"] == 1
    assert ov_json["teachersCount"] == 1
    assert ov_json["selfSignUpEnabled"] is False
    assert ov_json["passkeysEnabled"] is True

    # Formula injection neutralization in Excel export (returns .xlsx)
    evil_user = "=cmd|'/c calc'!a0@example.net"
    cognito.add_user(evil_user)
    xlsx_resp = admin_app.handle_request(_admin_event("GET", "/Admin/gradebook/export"), **deps)
    assert xlsx_resp["statusCode"] == 200
    assert xlsx_resp["isBase64Encoded"] is True
    with zipfile.ZipFile(io.BytesIO(base64.b64decode(xlsx_resp["body"])), "r") as zf:
        sheet1_xml = zf.read("xl/worksheets/sheet1.xml").decode("utf-8")
        assert "'=cmd|'/c calc'!a0@example.net" in sheet1_xml

    # Student drilldown refreshes S3 URL & hides AWS credentials
    detail = admin_app.handle_request(_admin_event("GET", f"/Admin/students/{alice}"), **deps)
    assert detail["statusCode"] == 200
    assert "ASIASECRET" not in detail["body"]
    det_json = json.loads(detail["body"])
    assert det_json["passedTests"][0]["logUrl"].endswith("exp=3600")
    assert det_json["voice"]["activities"][0]["onCooldown"] is True

    # Clear hint, unlock task, reset voice cooldown, reset marks (requires RESET)
    clr = admin_app.handle_request(
        _admin_event("POST", f"/Admin/students/{alice}/clear-hint", body={"game": "sample", "taskId": "01_vpc"}),
        **deps,
    )
    assert json.loads(clr["body"])["count"] == 1

    unlk = admin_app.handle_request(
        _admin_event("POST", f"/Admin/students/{alice}/unlock-task", body={"game": "sample", "taskId": "01_vpc"}),
        **deps,
    )
    assert json.loads(unlk["body"])["unlocked"] is True

    rst_v = admin_app.handle_request(
        _admin_event("POST", f"/Admin/students/{alice}/reset-voice-cooldown", body={"scope": "all"}),
        **deps,
    )
    assert json.loads(rst_v["body"])["cleared"] == 1
    act_after = ddb.Table("VoicePracticeTable").get_item(Key={"PK": f"PLAYER#{owner}", "SK": "ACTIVITY#qa:fis:q1"})["Item"]
    assert act_after["completed"] is True
    assert "lastPassedAt" not in act_after

    bad_reset = admin_app.handle_request(
        _admin_event("POST", f"/Admin/students/{alice}/reset-marks", body={"scope": "all", "confirm": "NOPE"}),
        **deps,
    )
    assert bad_reset["statusCode"] == 400

    ok_reset = admin_app.handle_request(
        _admin_event("POST", f"/Admin/students/{alice}/reset-marks", body={"scope": "all", "confirm": "RESET"}),
        **deps,
    )
    assert json.loads(ok_reset["body"])["deletedPassed"] == 1


def test_users_provision_reset_lab_packs_multiplayer_and_voice_qa_workflows():
    ddb, s3, cognito = _FakeDdb(), _FakeS3(), _FakeCognito()
    deps = _base_deps(ddb, s3, cognito)
    cognito.add_user("teacher@example.edu", is_teacher=True)
    cognito.add_user("existing@example.org")

    # Tab 3: Bulk provision from Student IDs + synthetic domain (MessageAction=SUPPRESS, skips existing safely)
    prov_ids = admin_app.handle_request(
        _admin_event(
            "POST",
            "/Admin/users/provision",
            body={
                "identifiers": ["240123456", "existing@example.org", "newstudent@example.com"],
                "emailDomain": "example.org",
                "role": "student",
                "permanentPassword": False,
            },
        ),
        **deps,
    )
    assert prov_ids["statusCode"] == 200
    prov_data = json.loads(prov_ids["body"])
    assert prov_data["createdCount"] == 2
    assert prov_data["skippedCount"] == 1
    assert prov_data["skippedExisting"] == ["existing@example.org"]
    assert {c["email"] for c in prov_data["credentials"]} == {"240123456@example.org", "newstudent@example.com"}
    assert all(c["temporary"] is True and len(c["password"]) >= 12 for c in prov_data["credentials"])
    assert all(call["MessageAction"] == "SUPPRESS" for call in cognito.create_calls)
    assert "newstudent@example.com" in cognito.users
    assert "newstudent@example.com" in cognito.groups["students"]
    # Generated passwords must NEVER be written to AdminAuditTable!
    audit_dump = json.dumps(ddb.Table("AdminAuditTable").scan().get("Items", []), default=str)
    for c in prov_data["credentials"]:
        assert c["password"] not in audit_dump

    # Tab 3: Quick sequential batch generator
    prov_batch = admin_app.handle_request(
        _admin_event(
            "POST",
            "/Admin/users/provision",
            body={
                "prefix": "stu",
                "startNumber": 1,
                "count": 2,
                "emailDomain": "example.org",
                "role": "student",
                "permanentPassword": True,
            },
        ),
        **deps,
    )
    assert prov_batch["statusCode"] == 200
    batch_data = json.loads(prov_batch["body"])
    assert [c["email"] for c in batch_data["credentials"]] == ["stu001@example.org", "stu002@example.org"]
    assert all(c["temporary"] is False for c in batch_data["credentials"])
    assert cognito.passwords["stu001@example.org"]["permanent"] is True

    # Tab 3: Cognito users list & user actions (reset_password, disable, enable, signout, promote, demote, delete, self-guard)
    users_resp = admin_app.handle_request(_admin_event("GET", "/Admin/users"), **deps)
    assert users_resp["statusCode"] == 200
    users_data = json.loads(users_resp["body"])
    assert users_data["count"] == 6

    # Self-protection: teacher cannot disable/demote/delete/reset_password their own account
    for forbidden_act in ("disable", "demote", "delete", "reset_password"):
        self_res = admin_app.handle_request(
            _admin_event("POST", "/Admin/users/action", body={"action": forbidden_act, "email": "teacher@example.edu", "confirm": "DELETE"}),
            **deps,
        )
        assert self_res["statusCode"] == 400

    # 1-click Reset Password issues a fresh one-time temporary password, signs out user, and never logs password in audit
    rst_pw = admin_app.handle_request(
        _admin_event("POST", "/Admin/users/action", body={"action": "reset_password", "username": "newstudent@example.com"}),
        **deps,
    )
    assert rst_pw["statusCode"] == 200
    rst_data = json.loads(rst_pw["body"])
    assert rst_data["temporary"] is True
    assert len(rst_data["temporaryPassword"]) >= 12
    assert cognito.passwords["newstudent@example.com"]["password"] == rst_data["temporaryPassword"]
    assert cognito.passwords["newstudent@example.com"]["permanent"] is False
    assert "newstudent@example.com" in cognito.signed_out
    audit_dump2 = json.dumps(ddb.Table("AdminAuditTable").scan().get("Items", []), default=str)
    assert rst_data["temporaryPassword"] not in audit_dump2

    assert admin_app.handle_request(
        _admin_event("POST", "/Admin/users/action", body={"action": "disable", "username": "newstudent@example.com"}),
        **deps,
    )["statusCode"] == 200
    assert cognito.users["newstudent@example.com"]["Enabled"] is False

    assert admin_app.handle_request(
        _admin_event("POST", "/Admin/users/action", body={"action": "enable", "username": "newstudent@example.com"}),
        **deps,
    )["statusCode"] == 200
    assert cognito.users["newstudent@example.com"]["Enabled"] is True

    assert admin_app.handle_request(
        _admin_event("POST", "/Admin/users/action", body={"action": "signout", "username": "newstudent@example.com"}),
        **deps,
    )["statusCode"] == 200

    assert admin_app.handle_request(
        _admin_event("POST", "/Admin/users/action", body={"action": "promote", "username": "newstudent@example.com"}),
        **deps,
    )["statusCode"] == 200
    assert "newstudent@example.com" in cognito.groups["teachers"]

    assert admin_app.handle_request(
        _admin_event("POST", "/Admin/users/action", body={"action": "demote", "username": "newstudent@example.com"}),
        **deps,
    )["statusCode"] == 200
    assert "newstudent@example.com" not in cognito.groups["teachers"]

    # Delete requires confirm == "DELETE"
    assert admin_app.handle_request(
        _admin_event("POST", "/Admin/users/action", body={"action": "delete", "username": "newstudent@example.com", "confirm": "NO"}),
        **deps,
    )["statusCode"] == 400
    assert admin_app.handle_request(
        _admin_event("POST", "/Admin/users/action", body={"action": "delete", "username": "newstudent@example.com", "confirm": "DELETE"}),
        **deps,
    )["statusCode"] == 200
    assert "newstudent@example.com" not in cognito.users

    # Removed whitelist endpoints return 404
    assert admin_app.handle_request(_admin_event("GET", "/Admin/whitelist"), **deps)["statusCode"] == 404

    # Lab packs: upload URL + zip-slip rejection + valid pack registration
    up_url = admin_app.handle_request(
        _admin_event("POST", "/Admin/lab-packs/upload-url", body={"game": "lab02"}),
        **deps,
    )
    s3_key = json.loads(up_url["body"])["s3Key"]
    s3.put_object("game-source-bkt", s3_key, _make_pack_zip("lab02", zip_slip=True))
    bad_reg = admin_app.handle_request(
        _admin_event("POST", "/Admin/lab-packs/register", body={"game": "lab02", "s3Key": s3_key}),
        **deps,
    )
    assert bad_reg["statusCode"] == 400

    s3.put_object("game-source-bkt", s3_key, _make_pack_zip("lab02", zip_slip=False))
    ok_reg = admin_app.handle_request(
        _admin_event("POST", "/Admin/lab-packs/register", body={"game": "lab02", "s3Key": s3_key, "label": "Week 4 Lab"}),
        **deps,
    )
    assert ok_reg["statusCode"] == 200
    assert json.loads(ok_reg["body"])["taskCount"] == 1
    assert GraderConfigRepository("GraderConfigTable", dynamodb=ddb).get_source("lab02")["enabled"] is True

    # Multiplayer blocklist + live name tester
    admin_app.handle_request(
        _admin_event(
            "POST",
            "/Admin/multiplayer/blocklist",
            body={"customBlockedNameTerms": "cheater, exact:gm", "replaceDefaultBlocklist": False},
        ),
        **deps,
    )
    tname = admin_app.handle_request(
        _admin_event("POST", "/Admin/multiplayer/test-name", body={"displayName": "cheater99"}),
        **deps,
    )
    assert json.loads(tname["body"])["allowed"] is False
    assert json.loads(tname["body"])["layer"] == "blocklist"

    # Voice Q&A create, concept sum check, optimistic concurrency conflict, approve, audit
    bad_q = admin_app.handle_request(
        _admin_event(
            "PUT",
            "/Admin/voice/questions/s3/q1",
            body={
                "title": "S3 Encryption",
                "status": "draft",
                "version": 1,
                "prompts": {"en-US": "How does SSE-S3 work?"},
                "concepts": [{"id": "c1", "description": "AES256", "weight": 40}],
                "misconceptions": [],
                "acceptableAnswers": [],
                "referenceAnswer": "AES-256 managed keys.",
                "expectedRevision": None,
            },
        ),
        **deps,
    )
    assert bad_q["statusCode"] == 400

    good_q_body = {
        "title": "S3 Encryption",
        "status": "draft",
        "version": 1,
        "prompts": {"en-US": "How does SSE-S3 work?", "zh-HK": "SSE-S3 點運作？"},
        "concepts": [{"id": "c1", "description": "AES256 managed keys", "weight": 100}],
        "misconceptions": ["Requires KMS CMK"],
        "acceptableAnswers": ["AES-256 server-side encryption"],
        "referenceAnswer": "S3 encrypts objects automatically with AES-256.",
        "sources": ["https://docs.aws.amazon.com/AmazonS3/latest/userguide/serv-side-encryption.html"],
        "expectedRevision": None,
    }
    created_q = admin_app.handle_request(
        _admin_event("PUT", "/Admin/voice/questions/s3/q1", body=good_q_body),
        **deps,
    )
    assert created_q["statusCode"] == 200
    assert json.loads(created_q["body"])["question"]["revision"] == 0

    stale_status = admin_app.handle_request(
        _admin_event("POST", "/Admin/voice/questions/s3/q1/status", body={"action": "approve", "expectedRevision": 99}),
        **deps,
    )
    assert stale_status["statusCode"] == 409

    ok_status = admin_app.handle_request(
        _admin_event("POST", "/Admin/voice/questions/s3/q1/status", body={"action": "approve", "expectedRevision": 0}),
        **deps,
    )
    assert ok_status["statusCode"] == 200
    assert json.loads(ok_status["body"])["question"]["status"] == "approved"

    audit = admin_app.handle_request(_admin_event("GET", "/Admin/audit"), **deps)
    actions = {e["action"] for e in json.loads(audit["body"])["entries"]}
    assert {
        "PROVISION_COGNITO_USERS",
        "COGNITO_USER_RESET_PASSWORD",
        "COGNITO_USER_PROMOTE",
        "COGNITO_USER_DELETE",
        "REGISTER_LAB_PACK",
        "UPDATE_MP_BLOCKLIST",
        "SAVE_VOICE_QUESTION",
        "SET_VOICE_QUESTION_STATUS",
    }.issubset(actions)


def test_gradebook_ranking_and_xlsx_export():
    ddb, s3, cognito = _FakeDdb(), _FakeS3(), _FakeCognito()
    deps = _base_deps(ddb, s3, cognito)

    # Seed cohort: fast@example.edu & slow@example.edu tie on totalMarks=30, broken by earlier finish time.
    # Also seed telemetry to trigger ALL integrity detectors + Failure_Logs + Task_Analytics.
    for em in ["slow@example.edu", "fast@example.edu", "scout@example.edu", "follower@example.edu", "=evil@example.edu"]:
        cognito.add_user(em)

    # Shared AWS Account ID across scout@example.edu and follower@example.edu -> SHARED_AWS_ACCOUNT (HIGH)
    ddb.Table("AwsAccountTable").put_item(Item={"User": "scout@example.edu", "AwsAccountNumber": "999988887777", "Time": "2026-12-15T01:00:00Z"})
    ddb.Table("AwsAccountTable").put_item(Item={"User": "follower@example.edu", "AwsAccountNumber": "999988887777", "Time": "2026-12-15T01:05:00Z"})

    ddb.Table("PassedTestTable").put_item(
        Item={
            "User": "fast@example.edu",
            "Test": "stateful:sample:01_sqs",
            "Marks": 20,
            "FullMarks": 20,
            "HintUsed": False,
            "Time": "20261215010000",  # 09:00:00 HKT
        }
    )
    ddb.Table("PassedTestTable").put_item(
        Item={
            "User": "fast@example.edu",
            "Test": "stateful:sample:02_s3",
            "Marks": 10,
            "FullMarks": 20,
            "HintUsed": True,
            "Time": "20261215013000",  # 09:30:00 HKT
        }
    )
    ddb.Table("PassedTestTable").put_item(
        Item={
            "User": "slow@example.edu",
            "Test": "stateful:sample:01_sqs",
            "Marks": 20,
            "FullMarks": 20,
            "HintUsed": False,
            "Time": "20261215020000",  # 10:00:00 HKT
        }
    )
    ddb.Table("PassedTestTable").put_item(
        Item={
            "User": "slow@example.edu",
            "Test": "stateful:sample:02_s3",
            "Marks": 10,
            "FullMarks": 20,
            "HintUsed": True,
            "Time": "20261215021500",  # 10:15:00 HKT
        }
    )

    # Scout unlocks hints on 01_sqs and 02_s3; Follower passes both without hint or fails within 120s!
    # Also follower started 01_sqs 25s before passing -> triggers SCOUT_FOLLOWER_HINT_SHARE + ULTRA_FAST_SOLVE!
    ddb.Table("TaskStateTable").put_item(
        Item={"email": "scout@example.edu", "gameTask": "HINT_USED#sample#01_sqs", "unlocked_at": "2026-12-15T03:00:00Z"}
    )
    ddb.Table("TaskStateTable").put_item(
        Item={"email": "scout@example.edu", "gameTask": "HINT_USED#sample#02_s3", "unlocked_at": "2026-12-15T03:10:00Z"}
    )
    # Slow unlocked hint and also reset 02_s3 -> HINT_RESET_ATTEMPT
    ddb.Table("TaskStateTable").put_item(
        Item={
            "email": "slow@example.edu",
            "gameTask": "sample#02_s3",
            "status": "completed",
            "reset_count": 1,
            "detailed_instruction_unlocked": True,
            "detailed_instruction_unlocked_at": "2026-12-15T02:10:00Z",
            "phase_states": {"ready": {"phase_id": "ready", "status": "passed", "passed_at": "2026-12-15T02:05:00Z"}},
        }
    )
    ddb.Table("TaskStateTable").put_item(
        Item={
            "email": "follower@example.edu",
            "gameTask": "sample#01_sqs",
            "status": "completed",
            "phase_states": {"ready": {"phase_id": "ready", "status": "passed", "passed_at": "2026-12-15T03:00:55Z"}},
        }
    )
    ddb.Table("TaskStateTable").put_item(
        Item={
            "email": "follower@example.edu",
            "gameTask": "sample#02_s3",
            "status": "completed",
            "phase_states": {"ready": {"phase_id": "ready", "status": "passed", "passed_at": "2026-12-15T03:10:40Z"}},
        }
    )
    ddb.Table("PassedTestTable").put_item(
        Item={
            "User": "follower@example.edu",
            "Test": "stateful:sample:01_sqs",
            "Marks": 20,
            "FullMarks": 20,
            "HintUsed": False,
            "Time": "20261215030120",  # +25s solve, +80s after scout hint
        }
    )
    ddb.Table("PassedTestTable").put_item(
        Item={
            "User": "follower@example.edu",
            "Test": "stateful:sample:02_s3",
            "Marks": 20,
            "FullMarks": 20,
            "HintUsed": False,
            "Time": "20261215031110",  # +30s solve, +70s after scout hint
        }
    )
    # Sync pass partner for scout on both 01_sqs and 02_s3 within 60s -> SYNC_PASS_CLUSTER (MEDIUM)
    ddb.Table("PassedTestTable").put_item(
        Item={
            "User": "scout@example.edu",
            "Test": "stateful:sample:01_sqs",
            "Marks": 10,
            "FullMarks": 20,
            "HintUsed": True,
            "Time": "20261215030150",  # 30s after follower
        }
    )
    ddb.Table("PassedTestTable").put_item(
        Item={
            "User": "scout@example.edu",
            "Test": "stateful:sample:02_s3",
            "Marks": 10,
            "FullMarks": 20,
            "HintUsed": True,
            "Time": "20261215031155",  # 45s after follower
        }
    )

    # Seed 3 rapid failure logs for slow@example.edu on 01_sqs within 120s (strip query sig in ReportKey -> FAILURE_SPAM)
    for sec in ("015800", "015830", "015900"):
        ddb.Table("FailedTestTable").put_item(
            Item={
                "User": "slow@example.edu",
                "Test": "stateful:sample:01_sqs",
                "TestTime": f"20261215{sec}",
                "Time": f"20261215{sec}",
                "LogUrl": f"https://report-bkt.s3.amazonaws.com/reports/slow/01_sqs/{sec}.html?X-Amz-Signature=secret",
            }
        )

    gb_resp = admin_app.handle_request(_admin_event("GET", "/Admin/gradebook"), **deps)
    assert gb_resp["statusCode"] == 200
    gb = json.loads(gb_resp["body"])
    students = gb["students"]
    # follower@example.edu has 40 totalMarks (Rank #1); fast@example.edu (30, earlier time) -> #2; slow@example.edu (30, later time) -> #3
    assert [s["email"] for s in students[:3]] == ["follower@example.edu", "fast@example.edu", "slow@example.edu"]
    assert students[0]["rank"] == 1
    assert students[1]["rank"] == 2
    assert students[1]["firstPassTimeUtc"] == "2026-12-15 01:00:00"
    assert students[1]["lastPassTimeUtc"] == "2026-12-15 01:30:00"
    assert students[1]["lastPassTimeHkt"] == "2026-12-15 09:30:00"
    assert students[1]["tasks"]["01_sqs"]["taskTimeRank"] == 1
    assert students[2]["rank"] == 3
    assert students[2]["totalFailEvents"] == 3

    flag_types = {fl["flagType"] for fl in gb["integrityFlags"]}
    assert {
        "SHARED_AWS_ACCOUNT",
        "SCOUT_FOLLOWER_HINT_SHARE",
        "SYNC_PASS_CLUSTER",
        "ULTRA_FAST_SOLVE",
        "HINT_RESET_ATTEMPT",
        "FAILURE_SPAM",
    }.issubset(flag_types)
    assert len(gb["failureLogs"]) == 3
    assert all("X-Amz-Signature" not in fl["reportKey"] for fl in gb["failureLogs"])
    assert len(gb["taskAnalytics"]) == 2

    # Export Excel via BOTH /Admin/gradebook/export and /Admin/gradebook/export.xlsx (no CSV anywhere)
    for req_ev in [
        _admin_event("GET", "/Admin/gradebook/export"),
        _admin_event("GET", "/Admin/gradebook/export.xlsx"),
    ]:
        xlsx_resp = admin_app.handle_request(req_ev, **deps)
        assert xlsx_resp["statusCode"] == 200
        assert xlsx_resp["isBase64Encoded"] is True
        assert xlsx_resp["headers"]["Content-Type"] == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        assert xlsx_resp["headers"]["Content-Disposition"].endswith('.xlsx"')

        raw = base64.b64decode(xlsx_resp["body"])
        assert raw[:4] == b"PK\x03\x04"

        with zipfile.ZipFile(io.BytesIO(raw), "r") as zf:
            names = set(zf.namelist())
            assert {"[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/styles.xml"}.issubset(names)
            for xml_name in names:
                if xml_name.endswith(".xml") or xml_name.endswith(".rels"):
                    ET.fromstring(zf.read(xml_name))

            wb = ET.fromstring(zf.read("xl/workbook.xml"))
            ns = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
            sheet_names = [el.attrib["name"] for el in wb.findall(".//s:sheet", ns)]
            assert sheet_names == [
                "Ranking_Summary",
                "Task_Submissions",
                "Failure_Logs",
                "Integrity_Flags",
                "Task_Analytics",
                "Marks_Matrix",
                "Times_Matrix",
            ]

            sheet1_xml_text = zf.read("xl/worksheets/sheet1.xml").decode("utf-8")
            assert "'=evil@example.edu" in sheet1_xml_text

            # Task_Submissions (sheet2)
            sheet2 = ET.fromstring(zf.read("xl/worksheets/sheet2.xml"))
            rows2 = sheet2.findall(".//s:sheetData/s:row", ns)
            assert len(rows2) == 9  # 1 header + 8 passed submissions
            assert any(c.attrib.get("t") == "n" for c in rows2[1].findall("s:c", ns))

            # Failure_Logs (sheet3)
            sheet3_xml = zf.read("xl/worksheets/sheet3.xml").decode("utf-8")
            assert "reports/slow/01_sqs/015900.html" in sheet3_xml
            assert "X-Amz-Signature" not in sheet3_xml

            # Integrity_Flags (sheet4)
            sheet4_xml = zf.read("xl/worksheets/sheet4.xml").decode("utf-8")
            assert "SHARED_AWS_ACCOUNT" in sheet4_xml
            assert "SCOUT_FOLLOWER_HINT_SHARE" in sheet4_xml

            # Task_Analytics (sheet5)
            sheet5_xml = zf.read("xl/worksheets/sheet5.xml").decode("utf-8")
            assert "01_sqs" in sheet5_xml
            assert "02_s3" in sheet5_xml
