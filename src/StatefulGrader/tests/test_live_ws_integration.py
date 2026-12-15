"""Live end-to-end integration test against a deployed WarriorStack (--stateful).

Skipped automatically during offline unit test runs unless STATEFUL_STACK_NAME
is set in the environment. Never prints Cognito passwords or ID tokens.
"""
from __future__ import annotations

import asyncio
import json
import os
from pathlib import Path
import secrets
import time
from typing import Any, Dict, List
import urllib.parse

import boto3
import pytest
import requests

_STACK_NAME = os.getenv("STATEFUL_STACK_NAME", "").strip()
_GAME = os.getenv("STATEFUL_GAME", "sample").strip() or "sample"
_RULE_REPO = Path(
    os.getenv(
        "STATEFUL_RULE_REPO",
        "/home/developer/Documents/aws-game-rule-sample",
    )
)
_AWS_TEST_CONFIG = os.getenv(
    "AWS_TEST_CONFIG_PATH",
    "/home/developer/Documents/aws-game-rule-builder/awsTestConfig.json",
)
_TEST_EMAIL = (os.getenv("STATEFUL_TEST_EMAIL", "stateful-e2e@example.com").strip() or "stateful-e2e@example.com").lower()
_TEACHER_EMAIL = (
    os.getenv("STATEFUL_TEACHER_EMAIL", "stateful-e2e-teacher@example.edu").strip()
    or "stateful-e2e-teacher@example.edu"
).lower()
_REGION = os.getenv("AWS_REGION", os.getenv("AWS_DEFAULT_REGION", "us-east-1"))

pytestmark = pytest.mark.skipif(
    not _STACK_NAME,
    reason="Set STATEFUL_STACK_NAME=<stack> (e.g. AwsWarriorDev) to run live WS integration tests.",
)

_TOKEN_CACHE: Dict[str, str] = {}
_CREATED_COGNITO_USERS: set[str] = set()


def _get_stack_outputs(stack_name: str, region: str) -> Dict[str, str]:
    cfn = boto3.client("cloudformation", region_name=region)
    stacks = cfn.describe_stacks(StackName=stack_name).get("Stacks", [])
    assert stacks, f"CloudFormation stack '{stack_name}' not found"
    return {o["OutputKey"]: o["OutputValue"] for o in stacks[0].get("Outputs", [])}


def _load_account_b_config() -> Dict[str, str]:
    path = Path(_AWS_TEST_CONFIG)
    if not path.exists():
        pytest.skip(f"Missing Account B credentials file: {path}")
    data = json.loads(path.read_text(encoding="utf-8"))
    for key in ("AccessKeyId", "SecretAccessKey", "SessionToken"):
        if not data.get(key):
            pytest.skip(f"Missing {key} in {path}")
    # Verify Account B 4-hour Academy session is still active; skip cleanly if expired.
    try:
        sts = boto3.client(
            "sts",
            aws_access_key_id=data["AccessKeyId"],
            aws_secret_access_key=data["SecretAccessKey"],
            aws_session_token=data["SessionToken"],
            region_name=data.get("Region") or "us-east-1",
        )
        sts.get_caller_identity()
    except Exception as exc:
        pytest.skip(f"Account B 4-hour AWS Academy session token is expired/invalid ({exc}); refresh to run Account B E2E.")
    return data


async def _ws_command(
    ws_url: str,
    payload: Dict[str, Any],
    *,
    timeout_seconds: float = 180.0,
) -> tuple[Dict[str, Any], List[Dict[str, Any]]]:
    import websockets

    req_id = f"it-{int(time.time() * 1000)}"
    frame = {**payload, "requestId": req_id}
    running_frames: List[Dict[str, Any]] = []

    async with websockets.connect(ws_url, open_timeout=20, ping_interval=20) as ws:
        await ws.send(json.dumps(frame))
        deadline = time.monotonic() + timeout_seconds
        while time.monotonic() < deadline:
            remaining = max(1.0, deadline - time.monotonic())
            raw = await asyncio.wait_for(ws.recv(), timeout=remaining)
            msg = json.loads(raw)
            if msg.get("status") == "ERROR" and msg.get("message"):
                raise AssertionError(f"WS gateway error: {msg}")
            if msg.get("type") != "game_status":
                continue
            if msg.get("request_id") and msg["request_id"] != req_id:
                continue
            data = msg.get("data") or {}
            if data.get("status") == "RUNNING":
                running_frames.append(data)
                continue
            return data, running_frames
    raise TimeoutError(f"Timed out waiting for terminal game_status for action={payload.get('action')}")


def _list_account_b_game_stacks(acct_b: Dict[str, str]) -> List[str]:
    region = acct_b.get("Region") or "us-east-1"
    sess = boto3.Session(
        aws_access_key_id=acct_b["AccessKeyId"],
        aws_secret_access_key=acct_b["SecretAccessKey"],
        aws_session_token=acct_b["SessionToken"],
        region_name=region,
    )
    cfn = sess.client("cloudformation", region_name=region)
    resp = cfn.list_stacks(
        StackStatusFilter=[
            "CREATE_IN_PROGRESS",
            "CREATE_COMPLETE",
            "UPDATE_IN_PROGRESS",
            "UPDATE_COMPLETE",
            "ROLLBACK_IN_PROGRESS",
            "ROLLBACK_COMPLETE",
            "ROLLBACK_FAILED",
            "DELETE_IN_PROGRESS",
            "DELETE_FAILED",
        ]
    )
    return [
        s["StackName"]
        for s in resp.get("StackSummaries", [])
        if str(s.get("StackName", "")).startswith("aws-game-")
    ]


def _read_answer_template(task_id: str, source_bucket: str) -> str:
    """Load answer.cfn.yaml from local rule repo if present, else from the deployed S3 source zip."""
    import io
    import zipfile

    local_answer = _RULE_REPO / "tests" / _GAME / task_id / "answer.cfn.yaml"
    if local_answer.exists():
        return local_answer.read_text(encoding="utf-8")

    s3 = boto3.client("s3", region_name=_REGION)
    buf = io.BytesIO()
    s3.download_fileobj(source_bucket, f"sources/{_GAME}.zip", buf)
    buf.seek(0)
    with zipfile.ZipFile(buf) as zf:
        member = f"tests/{_GAME}/{task_id}/answer.cfn.yaml"
        assert member in zf.namelist(), f"Missing {member} in s3://{source_bucket}/sources/{_GAME}.zip"
        return zf.read(member).decode("utf-8")


def _deploy_student_answer_in_account_b(
    *,
    task_id: str,
    session_data: Dict[str, Any],
    acct_b: Dict[str, str],
    source_bucket: str,
) -> str:
    """Simulate a student solving the task by deploying answer.cfn.yaml in Account B."""
    import re
    from jinja2 import Template

    region = str(session_data.get("aws_region") or acct_b.get("Region") or "us-east-1")
    stack_name = str(session_data["answer_stack_name"])
    lab_role_arn = str(session_data["lab_role_arn"])

    raw = _read_answer_template(task_id, source_bucket)
    rendered = Template(raw).render(**session_data)
    rendered = re.sub(r":!(Ref|GetAtt|Sub|Join|If|Select|Split|Base64)\b", r": !\1", rendered)

    sess = boto3.Session(
        aws_access_key_id=acct_b["AccessKeyId"],
        aws_secret_access_key=acct_b["SecretAccessKey"],
        aws_session_token=acct_b["SessionToken"],
        region_name=region,
    )
    cfn = sess.client("cloudformation", region_name=region)
    kwargs: Dict[str, Any] = {"StackName": stack_name, "TemplateBody": rendered}
    if "LabRoleArn" in rendered:
        kwargs["Parameters"] = [{"ParameterKey": "LabRoleArn", "ParameterValue": lab_role_arn}]

    cfn.create_stack(**kwargs)
    waiter = cfn.get_waiter("stack_create_complete")
    waiter.wait(StackName=stack_name, WaiterConfig={"Delay": 5, "MaxAttempts": 60})
    return stack_name


def _delete_stack_if_exists(stack_name: str, acct_b: Dict[str, str]) -> None:
    region = acct_b.get("Region") or "us-east-1"
    sess = boto3.Session(
        aws_access_key_id=acct_b["AccessKeyId"],
        aws_secret_access_key=acct_b["SecretAccessKey"],
        aws_session_token=acct_b["SessionToken"],
        region_name=region,
    )
    cfn = sess.client("cloudformation", region_name=region)
    try:
        cfn.delete_stack(StackName=stack_name)
        cfn.get_waiter("stack_delete_complete").wait(
            StackName=stack_name, WaiterConfig={"Delay": 5, "MaxAttempts": 60}
        )
    except Exception:
        try:
            cfn.delete_stack(StackName=stack_name, DeletionMode="FORCE_DELETE_STACK")
            cfn.get_waiter("stack_delete_complete").wait(
                StackName=stack_name, WaiterConfig={"Delay": 5, "MaxAttempts": 60}
            )
        except Exception:
            pass


def _bearer_headers(token: str, *, json_body: bool = False) -> Dict[str, str]:
    headers = {"Authorization": f"Bearer {token}"}
    if json_body:
        headers["Content-Type"] = "application/json"
    return headers


def _create_ephemeral_cognito_user(
    cognito: Any,
    *,
    pool_id: str,
    client_id: str,
    email: str,
    groups: List[str],
) -> str:
    """Create (or reset) a confirmed temporary Cognito user and return a real ID token via SRP."""
    from botocore.exceptions import ClientError
    from pycognito.aws_srp import AWSSRP

    email_norm = email.strip().lower()
    password = f"SfIt!9aZ{secrets.token_hex(6)}"
    try:
        cognito.admin_create_user(
            UserPoolId=pool_id,
            Username=email_norm,
            UserAttributes=[
                {"Name": "email", "Value": email_norm},
                {"Name": "email_verified", "Value": "true"},
            ],
            MessageAction="SUPPRESS",
        )
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") != "UsernameExistsException":
            raise
    cognito.admin_set_user_password(
        UserPoolId=pool_id,
        Username=email_norm,
        Password=password,
        Permanent=True,
    )
    for group in groups:
        cognito.admin_add_user_to_group(
            UserPoolId=pool_id,
            Username=email_norm,
            GroupName=group,
        )
    srp = AWSSRP(
        username=email_norm,
        password=password,
        pool_id=pool_id,
        client_id=client_id,
        client=cognito,
    )
    auth = srp.authenticate_user()
    return str(auth["AuthenticationResult"]["IdToken"])


def _get_student_token(outputs: Dict[str, str]) -> str:
    if "student" not in _TOKEN_CACHE:
        cognito = boto3.client("cognito-idp", region_name=_REGION)
        _TOKEN_CACHE["student"] = _create_ephemeral_cognito_user(
            cognito,
            pool_id=outputs["CognitoUserPoolId"],
            client_id=outputs["CognitoClientId"],
            email=_TEST_EMAIL,
            groups=["students"],
        )
        _CREATED_COGNITO_USERS.add(_TEST_EMAIL)
    return _TOKEN_CACHE["student"]


def _get_teacher_token(outputs: Dict[str, str]) -> str:
    if "teacher" not in _TOKEN_CACHE:
        cognito = boto3.client("cognito-idp", region_name=_REGION)
        _TOKEN_CACHE["teacher"] = _create_ephemeral_cognito_user(
            cognito,
            pool_id=outputs["CognitoUserPoolId"],
            client_id=outputs["CognitoClientId"],
            email=_TEACHER_EMAIL,
            groups=["teachers", "students"],
        )
        _CREATED_COGNITO_USERS.add(_TEACHER_EMAIL)
    return _TOKEN_CACHE["teacher"]


def _delete_ddb_partition(ddb: Any, table_name: str, pk_name: str, pk_val: str, sk_name: str) -> None:
    if not table_name:
        return
    table = ddb.Table(table_name)
    kwargs: Dict[str, Any] = {
        "KeyConditionExpression": boto3.dynamodb.conditions.Key(pk_name).eq(pk_val)
    }
    while True:
        resp = table.query(**kwargs)
        for item in resp.get("Items") or []:
            if sk_name in item:
                table.delete_item(Key={pk_name: pk_val, sk_name: item[sk_name]})
        last_key = resp.get("LastEvaluatedKey")
        if not last_key:
            break
        kwargs["ExclusiveStartKey"] = last_key


def _scan_all_ddb(table: Any) -> List[Dict[str, Any]]:
    items: List[Dict[str, Any]] = []
    kwargs: Dict[str, Any] = {}
    while True:
        resp = table.scan(**kwargs)
        items.extend(resp.get("Items") or [])
        last_key = resp.get("LastEvaluatedKey")
        if not last_key:
            break
        kwargs["ExclusiveStartKey"] = last_key
    return items


def _register_account_b(website_url: str, token: str, acct_b: Dict[str, str]) -> requests.Response:
    resp = requests.post(
        f"{website_url}/Prod/awsaccount",
        headers=_bearer_headers(token, json_body=True),
        json={
            "aws_access_key": acct_b["AccessKeyId"],
            "aws_secret_access_key": acct_b["SecretAccessKey"],
            "aws_session_token": acct_b["SessionToken"],
        },
        timeout=30,
    )
    assert resp.status_code == 200, f"POST /Prod/awsaccount failed: {resp.status_code} {resp.text}"
    body_lower = resp.text.lower()
    assert "expired" not in body_lower, f"Account B credentials rejected: {resp.text}"
    assert "not allowed" not in body_lower, f"Account B binding blocked: {resp.text}"
    return resp


def _cleanup_test_user_identity(stack_name: str, region: str) -> None:
    """Tear down ephemeral Cognito student/teacher users, marks, TaskStateTable, and AwsAccountTable rows."""
    import hashlib

    outputs = _get_stack_outputs(stack_name, region)
    website_url = outputs["WebsiteUrl"].rstrip("/")
    pool_id = outputs["CognitoUserPoolId"]
    passed_table = outputs.get("PassedTestTable", "")
    failed_table = outputs.get("FailedTestTable", "")
    task_state_table = outputs.get("TaskStateTableName", "")
    voice_table = outputs.get("VoicePracticeTableName", "")

    cognito = boto3.client("cognito-idp", region_name=region)
    ddb = boto3.resource("dynamodb", region_name=region)
    cfn = boto3.client("cloudformation", region_name=region)

    student_token = _TOKEN_CACHE.get("student")
    if student_token:
        try:
            requests.post(
                f"{website_url}/Prod/resetmarks",
                headers=_bearer_headers(student_token),
                timeout=20,
            )
        except Exception:
            pass

    emails_to_clean = set(_CREATED_COGNITO_USERS) | {_TEST_EMAIL, _TEACHER_EMAIL}
    aws_acct_table_name = ""
    try:
        res = cfn.describe_stack_resource(StackName=stack_name, LogicalResourceId="AwsAccountTable")
        aws_acct_table_name = res["StackResourceDetail"]["PhysicalResourceId"]
    except Exception:
        pass

    for email in emails_to_clean:
        for tbl_name, pk_n, sk_n in (
            (passed_table, "User", "Test"),
            (failed_table, "User", "TestTime"),
            (task_state_table, "email", "gameTask"),
        ):
            try:
                _delete_ddb_partition(ddb, tbl_name, pk_n, email, sk_n)
            except Exception:
                pass
        if voice_table:
            try:
                owner_hash = hashlib.sha256(email.encode("utf-8")).hexdigest()
                _delete_ddb_partition(ddb, voice_table, "PK", f"PLAYER#{owner_hash}", "SK")
            except Exception:
                pass
        if aws_acct_table_name:
            try:
                acct_tbl = ddb.Table(aws_acct_table_name)
                existing = acct_tbl.get_item(Key={"User": email}).get("Item") or {}
                acct_num = str(existing.get("AwsAccountNumber") or "").strip()
                acct_tbl.delete_item(Key={"User": email})
                if acct_num:
                    lock_item = acct_tbl.get_item(Key={"User": f"ACCOUNT#{acct_num}"}).get("Item") or {}
                    if str(lock_item.get("OwnerEmail") or "").strip().lower() == email:
                        acct_tbl.delete_item(Key={"User": f"ACCOUNT#{acct_num}"})
            except Exception:
                pass

    for email in list(_CREATED_COGNITO_USERS):
        try:
            cognito.admin_delete_user(UserPoolId=pool_id, Username=email)
        except Exception:
            pass

    _TOKEN_CACHE.clear()
    _CREATED_COGNITO_USERS.clear()


@pytest.fixture(scope="module", autouse=True)
def _cleanup_ephemeral_test_identity():
    """Ensure live integration tests clean up ephemeral Cognito users and DynamoDB rows after the module runs."""
    yield
    if _STACK_NAME and (_CREATED_COGNITO_USERS or _TOKEN_CACHE):
        _cleanup_test_user_identity(_STACK_NAME, _REGION)


def test_live_account_a_ws_skip_reset_and_resetmarks_sync():
    """Account-A-only live smoke test (no Account B 4-hour Academy token required)."""
    outputs = _get_stack_outputs(_STACK_NAME, _REGION)
    website_url = outputs["WebsiteUrl"].rstrip("/")
    cf_ws_url = f"wss://{outputs['WebAppDomain']}/ws"
    task_state_table_name = outputs["TaskStateTableName"]

    student_token = _get_student_token(outputs)
    auth_headers = _bearer_headers(student_token)
    owner_email = _TEST_EMAIL

    # 1. /Prod/grader-options rejects unauthenticated callers (401) and exposes Python backend without leaking s3:// URIs.
    unauth_opts = requests.get(f"{website_url}/Prod/grader-options", timeout=30)
    assert unauth_opts.status_code == 401, f"Expected 401 without Bearer token, got {unauth_opts.status_code}"

    opts_resp = requests.get(f"{website_url}/Prod/grader-options", headers=auth_headers, timeout=30)
    assert opts_resp.status_code == 200, opts_resp.text
    assert "s3://" not in opts_resp.text
    assert [b["id"] for b in opts_resp.json().get("backends", [])] == ["python"]

    # 2. CloudFront WebSocket accessible-list lists all 3 sample tasks.
    lst, _ = asyncio.run(
        _ws_command(cf_ws_url, {"action": "accessible-list", "token": student_token, "game": _GAME}, timeout_seconds=60)
    )
    assert lst["status"] == "TASK_LIST"
    task_ids = [t["task_id"] for t in lst.get("tasks", [])]
    assert "001_sqs_queue_basic" in task_ids

    # 3. WS skip succeeds immediately even without valid Account B credentials.
    sk, _ = asyncio.run(
        _ws_command(
            cf_ws_url,
            {"action": "skip", "token": student_token, "game": _GAME, "task_id": "001_sqs_queue_basic"},
            timeout_seconds=60,
        )
    )
    assert sk["status"] == "OK"
    assert "001_sqs_queue_basic" in sk.get("skipped_tasks", [])

    # 4. WS reset clears the skipped task and increments reset_count.
    rst, _ = asyncio.run(
        _ws_command(
            cf_ws_url,
            {"action": "reset", "token": student_token, "game": _GAME, "task_id": "001_sqs_queue_basic"},
            timeout_seconds=60,
        )
    )
    assert rst["status"] == "RESET"

    # 5. POST /Prod/resetmarks resets TaskStateTable rows in-place (preserving reset_count & HINT_USED#).
    rm = requests.post(f"{website_url}/Prod/resetmarks", headers=auth_headers, timeout=30)
    assert rm.status_code == 200, rm.text
    ddb = boto3.resource("dynamodb", region_name=_REGION)
    rows = ddb.Table(task_state_table_name).query(
        KeyConditionExpression=boto3.dynamodb.conditions.Key("email").eq(owner_email)
    ).get("Items", [])
    non_hint_rows = [r for r in rows if not str(r.get("gameTask", "")).startswith("HINT_USED#")]
    assert all(
        r.get("status") == "not_started"
        and not r.get("skipped")
        and int(r.get("total_points", 0)) == 0
        and not r.get("phase_states")
        and not r.get("session_data")
        for r in non_hint_rows
    ), f"Expected TaskStateTable rows reset by /Prod/resetmarks, found: {non_hint_rows}"


def test_live_stateful_ws_end_to_end():
    outputs = _get_stack_outputs(_STACK_NAME, _REGION)
    acct_b = _load_account_b_config()

    website_url = outputs["WebsiteUrl"].rstrip("/")
    cf_domain = outputs["WebAppDomain"]
    direct_ws_url = outputs["GameWebSocketUrl"]
    cf_ws_url = f"wss://{cf_domain}/ws"
    task_state_table_name = outputs["TaskStateTableName"]
    passed_table_name = outputs["PassedTestTable"]
    failed_table_name = outputs["FailedTestTable"]
    source_bucket = outputs["GameSourceBucketName"]

    # 1. Authenticate ephemeral Cognito student via SRP.
    student_token = _get_student_token(outputs)
    auth_headers = _bearer_headers(student_token)
    owner_email = _TEST_EMAIL

    # 2. Register Account B 4-hour AWS Academy credentials via CloudFront -> REST POST /Prod/awsaccount.
    _register_account_b(website_url, student_token, acct_b)

    # Clear any prior marks for a deterministic mark assertion.
    reset_marks_resp = requests.post(
        f"{website_url}/Prod/resetmarks",
        headers=auth_headers,
        timeout=30,
    )
    assert reset_marks_resp.status_code == 200

    # 3. Verify direct API Gateway WebSocket AND CloudFront /ws WebSocket proxy.
    direct_sub, _ = asyncio.run(
        _ws_command(direct_ws_url, {"action": "subscribe", "token": student_token, "game": _GAME}, timeout_seconds=30)
    )
    assert direct_sub["status"] == "SUBSCRIBED"

    cf_sub, _ = asyncio.run(
        _ws_command(cf_ws_url, {"action": "subscribe", "token": student_token, "game": _GAME}, timeout_seconds=30)
    )
    assert cf_sub["status"] == "SUBSCRIBED"

    # 4. Reset any prior state & list tasks over CloudFront WebSocket.
    reset_all, _ = asyncio.run(
        _ws_command(cf_ws_url, {"action": "reset-all", "token": student_token, "game": _GAME}, timeout_seconds=120)
    )
    assert reset_all["status"] == "RESET_ALL"

    task_list, _ = asyncio.run(
        _ws_command(cf_ws_url, {"action": "accessible-list", "token": student_token, "game": _GAME}, timeout_seconds=60)
    )
    assert task_list["status"] == "TASK_LIST"
    task_ids = [t["task_id"] for t in task_list.get("tasks", [])]
    assert "001_sqs_queue_basic" in task_ids
    assert "002_sqs_fix_visibility_timeout" in task_ids
    assert "003_lambda_dynamodb_debug" in task_ids

    # 5. Turn 1: talk -> setup + ready (skip answer) -> OK at check with rendered instructions.
    turn1, running1 = asyncio.run(
        _ws_command(
            cf_ws_url,
            {"action": "talk", "token": student_token, "game": _GAME, "npc": "warrior"},
            timeout_seconds=300,
        )
    )
    assert turn1["status"] == "OK", f"Turn 1 failed: {turn1}"
    assert turn1["current_phase"] == "check"
    task_id = turn1["task_id"]
    assert task_id in task_ids
    assert turn1.get("task_description"), "Expected rendered task_description"
    assert len(running1) >= 1, "Expected at least one RUNNING progress frame on Turn 1"

    # Verify DynamoDB TaskStateTable stores zero AWS secret keys or session tokens.
    ddb = boto3.resource("dynamodb", region_name=_REGION)
    st_item = ddb.Table(task_state_table_name).get_item(
        Key={"email": owner_email, "gameTask": f"{_GAME}#{task_id}"}
    ).get("Item")
    assert st_item is not None, "TaskStateTable missing item after Turn 1"
    st_dump = json.dumps(st_item, default=str)
    assert acct_b["SecretAccessKey"] not in st_dump
    assert acct_b["SessionToken"] not in st_dump
    session_data = st_item["session_data"]

    deployed_answer_stack = ""
    try:
        # 6. Turn 2a (negative path, fresh WebSocket simulating reconnect):
        # Without student deploying resources, check must FAIL and return a valid S3 HTML report URL.
        time.sleep(3)  # respect talk cooldown
        turn2_fail, running2_fail = asyncio.run(
            _ws_command(
                cf_ws_url,
                {"action": "talk", "token": student_token, "game": _GAME, "npc": "warrior"},
                timeout_seconds=180,
            )
        )
        assert turn2_fail["status"] == "FAILED", f"Expected FAILED without answer, got: {turn2_fail}"
        assert turn2_fail.get("test_result") == "TESTS_FAILED"
        assert len(running2_fail) >= 1
        report_url = turn2_fail.get("report_url", "")
        assert report_url.startswith("https://"), f"Expected presigned report_url, got: {report_url}"
        report_http = requests.get(report_url, timeout=30)
        assert report_http.status_code == 200
        assert "<html" in report_http.text.lower()

        # Verify FailedTestTable captured the failure.
        failed_items = ddb.Table(failed_table_name).query(
            KeyConditionExpression=boto3.dynamodb.conditions.Key("User").eq(owner_email),
            ScanIndexForward=False,
            Limit=1,
        ).get("Items", [])
        assert failed_items, "Expected FailedTestTable record after Turn 2 failure"
        assert failed_items[0]["Test"] == f"stateful:{_GAME}:{task_id}"

        # 7. Turn 2b (positive PASS + earn marks path):
        # Deploy the student's passing CloudFormation solution into Account B, then talk again.
        deployed_answer_stack = _deploy_student_answer_in_account_b(
            task_id=task_id,
            session_data=session_data,
            acct_b=acct_b,
            source_bucket=source_bucket,
        )

        time.sleep(3)  # respect talk cooldown
        turn2_pass, running2_pass = asyncio.run(
            _ws_command(
                cf_ws_url,
                {"action": "talk", "token": student_token, "game": _GAME, "npc": "warrior"},
                timeout_seconds=360,
            )
        )
        assert turn2_pass["status"] == "COMPLETED", f"Expected COMPLETED after solving, got: {turn2_pass}"
        assert len(running2_pass) >= 1
        assert int(turn2_pass.get("points_earned", 0)) > 0
        assert int(turn2_pass.get("total_score", 0)) > 0
        assert task_id in turn2_pass.get("completed_tasks", [])

        # Verify PassedTestTable recorded the stateful mark.
        expected_test_key = f"stateful:{_GAME}:{task_id}"
        passed_item = ddb.Table(passed_table_name).get_item(
            Key={"User": owner_email, "Test": expected_test_key}
        ).get("Item")
        assert passed_item is not None, f"PassedTestTable missing {expected_test_key}"
        assert int(passed_item["Marks"]) > 0

        # Verify REST endpoint GET /Prod/getpassedtest returns the earned stateful mark.
        marks_resp = requests.get(
            f"{website_url}/Prod/getpassedtest",
            headers=auth_headers,
            timeout=30,
        )
        assert marks_resp.status_code == 200, f"/Prod/getpassedtest failed: {marks_resp.status_code} {marks_resp.text}"
        marks_list = marks_resp.json()
        matched = [row for row in marks_list if row.get("test") == expected_test_key]
        assert matched, f"Expected {expected_test_key} in /Prod/getpassedtest, got: {marks_list}"
        assert int(matched[0]["mark"]) == int(passed_item["Marks"])

        # Fire-and-forget async cleanup was triggered in complete_task(); wait briefly for Account B stacks to drain.
        for _ in range(24):
            remaining = _list_account_b_game_stacks(acct_b)
            if not remaining:
                break
            time.sleep(5)
        assert remaining == [], f"Lingering game stacks in Account B after async cleanup: {remaining}"
        deployed_answer_stack = ""
    finally:
        if deployed_answer_stack:
            _delete_stack_if_exists(deployed_answer_stack, acct_b)
        requests.post(
            f"{website_url}/Prod/resetmarks",
            headers=auth_headers,
            timeout=30,
        )
        asyncio.run(
            _ws_command(cf_ws_url, {"action": "reset-all", "token": student_token, "game": _GAME}, timeout_seconds=120)
        )

    assert _list_account_b_game_stacks(acct_b) == []


def test_live_multi_backend_and_source_toggles():
    outputs = _get_stack_outputs(_STACK_NAME, _REGION)
    website_url = outputs["WebsiteUrl"].rstrip("/")
    cf_ws_url = f"wss://{outputs['WebAppDomain']}/ws"
    admin_url = f"{website_url}/Admin/grader-config"
    source_bucket = outputs["GameSourceBucketName"]
    grader_config_table_name = outputs["GraderConfigTableName"]

    student_token = _get_student_token(outputs)
    teacher_token = _get_teacher_token(outputs)
    student_headers = _bearer_headers(student_token)
    teacher_get_headers = {
        "Authorization": f"Bearer {teacher_token}",
        "Origin": website_url,
    }
    teacher_post_headers = {
        "Authorization": f"Bearer {teacher_token}",
        "X-Requested-With": "AWSWarriorAdmin",
        "Origin": website_url,
        "Content-Type": "application/json",
    }

    # 1. Auth & CSRF boundary checks on /Admin/grader-config:
    # - Unauthenticated caller -> 401
    unauth = requests.get(admin_url, timeout=30)
    assert unauth.status_code == 401, f"Expected 401 unauthenticated, got {unauth.status_code}: {unauth.text}"

    # - Student Cognito token -> 403 (must belong to Cognito 'teachers' group)
    student_get = requests.get(
        admin_url,
        headers={"Authorization": f"Bearer {student_token}", "Origin": website_url},
        timeout=30,
    )
    assert student_get.status_code == 403, f"Expected 403 for student GET, got {student_get.status_code}: {student_get.text}"

    student_post = requests.post(
        admin_url,
        headers={
            "Authorization": f"Bearer {student_token}",
            "X-Requested-With": "AWSWarriorAdmin",
            "Origin": website_url,
            "Content-Type": "application/json",
        },
        json={"kind": "BACKEND", "id": "python", "enabled": True},
        timeout=30,
    )
    assert student_post.status_code == 403, f"Expected 403 for student POST, got {student_post.status_code}: {student_post.text}"

    # - Teacher POST missing X-Requested-With CSRF header -> 403
    missing_csrf = requests.post(
        admin_url,
        headers={"Authorization": f"Bearer {teacher_token}", "Origin": website_url, "Content-Type": "application/json"},
        json={"kind": "BACKEND", "id": "python", "enabled": True},
        timeout=30,
    )
    assert missing_csrf.status_code == 403, f"Expected 403 without CSRF header, got {missing_csrf.status_code}: {missing_csrf.text}"

    # - Teacher GET succeeds (200) and exposes backends + sources
    teacher_get = requests.get(admin_url, headers=teacher_get_headers, timeout=30)
    assert teacher_get.status_code == 200, f"Teacher GET /Admin/grader-config failed: {teacher_get.status_code} {teacher_get.text}"
    cfg_payload = teacher_get.json()
    assert "backends" in cfg_payload and "sources" in cfg_payload

    def _admin_post(payload: Dict[str, Any]) -> Dict[str, Any]:
        r = requests.post(admin_url, headers=teacher_post_headers, json=payload, timeout=30)
        assert r.status_code == 200, f"Admin POST failed: {r.status_code} {r.text}"
        return r.json()

    # Snapshot exact prior GraderConfigTable items so finally restores them verbatim.
    ddb = boto3.resource("dynamodb", region_name=_REGION)
    grader_cfg_tbl = ddb.Table(grader_config_table_name)
    original_items = _scan_all_ddb(grader_cfg_tbl)
    original_keys = {(item["kind"], item["id"]) for item in original_items}

    primary_game = _GAME
    restricted_game = "e2e_restricted"
    primary_source_uri = f"s3://{source_bucket}/sources/{primary_game}.zip"

    try:
        # 2. Configure Python backend enabled + primary pack enabled + restricted pack filtered by allowedEmails
        _admin_post({"kind": "BACKEND", "id": "python", "enabled": True})
        _admin_post(
            {
                "kind": "PYTHON_SOURCE",
                "id": primary_game,
                "enabled": True,
                "source": primary_source_uri,
                "label": f"Primary Pack ({primary_game})",
                "order": 10,
                "startsAt": "",
                "endsAt": "",
                "allowedEmails": [],
            }
        )
        _admin_post(
            {
                "kind": "PYTHON_SOURCE",
                "id": restricted_game,
                "enabled": True,
                "source": primary_source_uri,
                "label": f"Restricted Pack ({restricted_game})",
                "order": 20,
                "startsAt": "2020-01-01T00:00:00Z",
                "endsAt": "2035-01-01T00:00:00Z",
                "allowedEmails": ["someone-else@example.com"],
            }
        )

        # Student /Prod/grader-options sees Python backend only, includes primary pack (not restricted pack), no s3://
        opt_resp = requests.get(
            f"{website_url}/Prod/grader-options",
            headers=student_headers,
            timeout=30,
        )
        assert opt_resp.status_code == 200, f"/grader-options failed: {opt_resp.status_code} {opt_resp.text}"
        opts = opt_resp.json()
        assert "s3://" not in opt_resp.text
        assert [b["id"] for b in opts["backends"]] == ["python"]
        py_sources = [s["id"] for s in opts["backends"][0]["sources"]]
        assert primary_game in py_sources
        assert restricted_game not in py_sources

        # 3. Python WS accessible-list works on primary pack
        time.sleep(2)  # respect accessible-list cooldown from earlier smoke test
        py_list, _ = asyncio.run(
            _ws_command(cf_ws_url, {"action": "accessible-list", "token": student_token, "game": primary_game}, timeout_seconds=60)
        )
        assert py_list["status"] == "TASK_LIST"

        # 4. Independently disable primary pack -> WS talk blocked (ERROR), but reset-all still succeeds for cleanup
        _admin_post({"kind": "PYTHON_SOURCE", "id": primary_game, "enabled": False})
        talk_blocked, _ = asyncio.run(
            _ws_command(
                cf_ws_url,
                {"action": "talk", "token": student_token, "game": primary_game, "npc": "warrior"},
                timeout_seconds=30,
            )
        )
        assert talk_blocked["status"] == "ERROR"
        assert "disabled" in talk_blocked["message"].lower()

        reset_ok, _ = asyncio.run(
            _ws_command(cf_ws_url, {"action": "reset-all", "token": student_token, "game": primary_game}, timeout_seconds=60)
        )
        assert reset_ok["status"] == "RESET_ALL"

        # 5. Allow _TEST_EMAIL on restricted pack -> appears in /Prod/grader-options and hides disabled primary pack
        _admin_post({"kind": "PYTHON_SOURCE", "id": restricted_game, "allowedEmails": [_TEST_EMAIL]})
        opt2 = requests.get(f"{website_url}/Prod/grader-options", headers=student_headers, timeout=30).json()
        py2 = next(b for b in opt2["backends"] if b["id"] == "python")
        py2_sources = [s["id"] for s in py2["sources"]]
        assert restricted_game in py2_sources
        assert primary_game not in py2_sources

        # 6. Independently disable Python master toggle -> /grader-options returns [] & WS talk blocked
        _admin_post({"kind": "BACKEND", "id": "python", "enabled": False})
        opt3 = requests.get(f"{website_url}/Prod/grader-options", headers=student_headers, timeout=30).json()
        assert opt3["backends"] == []
        py_blocked, _ = asyncio.run(
            _ws_command(
                cf_ws_url,
                {"action": "talk", "token": student_token, "game": restricted_game, "npc": "warrior"},
                timeout_seconds=30,
            )
        )
        assert py_blocked["status"] == "ERROR"
        assert "disabled" in py_blocked["message"].lower()
    finally:
        # Restore exact prior GraderConfigTable snapshot verbatim.
        current_items = _scan_all_ddb(grader_cfg_tbl)
        for cur in current_items:
            key = (cur["kind"], cur["id"])
            if key not in original_keys:
                grader_cfg_tbl.delete_item(Key={"kind": cur["kind"], "id": cur["id"]})
        for orig in original_items:
            grader_cfg_tbl.put_item(Item=orig)


def _upload_temp_livecheck_pack(
    *,
    source_bucket: str,
    game_source_table: str,
    grader_config_table: str,
    game: str = "livecheck",
) -> str:
    """Create and upload a tiny real-resource CFN pack (S3 setup + SQS answer) for live durable tests."""
    import io
    import zipfile

    sample_repo = Path("/home/developer/Documents/aws-game-rule-sample")
    conftest_src = (sample_repo / "conftest.py").read_text(encoding="utf-8")
    helper_init = (sample_repo / "helper" / "__init__.py").read_text(encoding="utf-8")
    helper_cfn = (sample_repo / "helper" / "aws_cfn_helper.py").read_text(encoding="utf-8")

    t1_session = json.dumps(
        {
            "stack_name": "aws-game-{{student_id()}}-lc01-setup",
            "answer_stack_name": "aws-game-{{student_id()}}-lc01-answer",
            "setup_bucket_name": "aws-game-lc01-{{student_id()}}-{{random_number(10000, 99999)}}",
            "queue_name": "aws-game-lc01-q-{{student_id()}}-{{random_number(1000, 9999)}}",
        },
        indent=2,
    )
    t1_setup_cfn = (
        "AWSTemplateFormatVersion: '2010-09-09'\n"
        "Description: Live durable wait test setup stack with real S3 bucket\n"
        "Resources:\n"
        "  PrereqBucket:\n"
        "    Type: AWS::S3::Bucket\n"
        "    Properties:\n"
        "      BucketName: '{{setup_bucket_name}}'\n"
    )
    t1_answer_cfn = (
        "AWSTemplateFormatVersion: '2010-09-09'\n"
        "Description: Live durable wait test answer stack with real SQS queue\n"
        "Resources:\n"
        "  StudentQueue:\n"
        "    Type: AWS::SQS::Queue\n"
        "    Properties:\n"
        "      QueueName: '{{queue_name}}'\n"
    )
    t1_check = (
        "import boto3\n\n"
        "def test_check_queue(json_input):\n"
        "    sqs = boto3.client('sqs', region_name=json_input['aws_region'])\n"
        "    url = sqs.get_queue_url(QueueName=json_input['queue_name'])['QueueUrl']\n"
        "    assert json_input['queue_name'] in url\n"
    )

    t2_session = json.dumps(
        {
            "stack_name": "aws-game-{{student_id()}}-lc02-setup",
            "answer_stack_name": "aws-game-{{student_id()}}-lc02-answer",
            "setup_queue_name": "aws-game-lc02-pre-{{student_id()}}-{{random_number(1000, 9999)}}",
            "queue_name": "aws-game-lc02-ans-{{student_id()}}-{{random_number(1000, 9999)}}",
        },
        indent=2,
    )
    t2_setup_cfn = (
        "AWSTemplateFormatVersion: '2010-09-09'\n"
        "Description: Live second task with real SQS setup stack\n"
        "Resources:\n"
        "  SetupQueue:\n"
        "    Type: AWS::SQS::Queue\n"
        "    Properties:\n"
        "      QueueName: '{{setup_queue_name}}'\n"
    )
    t2_answer_cfn = (
        "AWSTemplateFormatVersion: '2010-09-09'\n"
        "Resources:\n"
        "  AnsQueue:\n"
        "    Type: AWS::SQS::Queue\n"
        "    Properties:\n"
        "      QueueName: '{{queue_name}}'\n"
    )

    files: Dict[str, str] = {
        "conftest.py": conftest_src,
        "helper/__init__.py": helper_init,
        "helper/aws_cfn_helper.py": helper_cfn,
        f"tests/{game}/010_s3_prereq_live/__init__.py": "",
        f"tests/{game}/010_s3_prereq_live/session.json": t1_session,
        f"tests/{game}/010_s3_prereq_live/instruction.md": "Create SQS queue `{{queue_name}}` alongside setup bucket `{{setup_bucket_name}}`.",
        f"tests/{game}/010_s3_prereq_live/concept.md": "S3 + SQS durable live check.",
        f"tests/{game}/010_s3_prereq_live/setup.cfn.yaml": t1_setup_cfn,
        f"tests/{game}/010_s3_prereq_live/answer.cfn.yaml": t1_answer_cfn,
        f"tests/{game}/010_s3_prereq_live/test_01_setup.py": "from helper.aws_cfn_helper import deploy_setup\ndef test_setup(json_input):\n    deploy_setup(json_input)\n",
        f"tests/{game}/010_s3_prereq_live/test_02_ready.py": "from helper.aws_cfn_helper import wait_setup_ready\ndef test_ready(json_input):\n    wait_setup_ready(json_input)\n",
        f"tests/{game}/010_s3_prereq_live/test_03_answer.py": "from helper.aws_cfn_helper import deploy_answer\ndef test_answer(json_input):\n    deploy_answer(json_input)\n",
        f"tests/{game}/010_s3_prereq_live/test_05_check.py": t1_check,
        f"tests/{game}/010_s3_prereq_live/test_06_cleanup.py": "from helper.aws_cfn_helper import delete_task_stacks\ndef test_cleanup(json_input):\n    delete_task_stacks(json_input)\n",
        f"tests/{game}/020_sqs_second_live/__init__.py": "",
        f"tests/{game}/020_sqs_second_live/session.json": t2_session,
        f"tests/{game}/020_sqs_second_live/instruction.md": "Create SQS queue `{{queue_name}}`.",
        f"tests/{game}/020_sqs_second_live/concept.md": "SQS live check.",
        f"tests/{game}/020_sqs_second_live/setup.cfn.yaml": t2_setup_cfn,
        f"tests/{game}/020_sqs_second_live/answer.cfn.yaml": t2_answer_cfn,
        f"tests/{game}/020_sqs_second_live/test_01_setup.py": "from helper.aws_cfn_helper import deploy_setup\ndef test_setup(json_input):\n    deploy_setup(json_input)\n",
        f"tests/{game}/020_sqs_second_live/test_02_ready.py": "from helper.aws_cfn_helper import wait_setup_ready\ndef test_ready(json_input):\n    wait_setup_ready(json_input)\n",
        f"tests/{game}/020_sqs_second_live/test_03_answer.py": "from helper.aws_cfn_helper import deploy_answer\ndef test_answer(json_input):\n    deploy_answer(json_input)\n",
        f"tests/{game}/020_sqs_second_live/test_05_check.py": t1_check,
        f"tests/{game}/020_sqs_second_live/test_06_cleanup.py": "from helper.aws_cfn_helper import delete_task_stacks\ndef test_cleanup(json_input):\n    delete_task_stacks(json_input)\n",
    }

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for path, content in files.items():
            zf.writestr(path, content)
    buf.seek(0)

    key = f"sources/{game}.zip"
    boto3.client("s3", region_name=_REGION).put_object(Bucket=source_bucket, Key=key, Body=buf.getvalue())
    s3_uri = f"s3://{source_bucket}/{key}"

    ddb = boto3.resource("dynamodb", region_name=_REGION)
    ddb.Table(game_source_table).put_item(Item={"game": game, "source": s3_uri})
    ddb.Table(grader_config_table).put_item(
        Item={
            "kind": "PYTHON_SOURCE",
            "id": game,
            "enabled": True,
            "source": s3_uri,
            "label": "Live Durable Check Pack",
            "description": "Temporary integration test pack",
            "order": 99,
            "startsAt": "",
            "endsAt": "",
            "allowedEmails": [],
        }
    )
    return s3_uri


def _cleanup_temp_livecheck_pack(
    *,
    source_bucket: str,
    game_source_table: str,
    grader_config_table: str,
    game: str = "livecheck",
) -> None:
    try:
        boto3.client("s3", region_name=_REGION).delete_object(Bucket=source_bucket, Key=f"sources/{game}.zip")
    except Exception:
        pass
    ddb = boto3.resource("dynamodb", region_name=_REGION)
    for table, key in (
        (game_source_table, {"game": game}),
        (grader_config_table, {"kind": "PYTHON_SOURCE", "id": game}),
    ):
        try:
            ddb.Table(table).delete_item(Key=key)
        except Exception:
            pass


def _empty_and_delete_account_b_bucket_and_stacks(acct_b: Dict[str, str], bucket_names: List[str]) -> None:
    region = acct_b.get("Region") or "us-east-1"
    sess = boto3.Session(
        aws_access_key_id=acct_b["AccessKeyId"],
        aws_secret_access_key=acct_b["SecretAccessKey"],
        aws_session_token=acct_b["SessionToken"],
        region_name=region,
    )
    s3 = sess.client("s3", region_name=region)
    for bname in bucket_names:
        if not bname:
            continue
        try:
            objs = s3.list_objects_v2(Bucket=bname).get("Contents", [])
            if objs:
                s3.delete_objects(Bucket=bname, Delete={"Objects": [{"Key": o["Key"]} for o in objs]})
        except Exception:
            pass
    for stack_name in _list_account_b_game_stacks(acct_b):
        _delete_stack_if_exists(stack_name, acct_b)


def test_live_durable_wait_reset_r2_delete_failed_and_rollback_healing():
    """Real AWS proof of:
    1. Live AWS Lambda Durable Execution context.wait() suspend/resume with real S3 setup.cfn.yaml
    2. Live reset + immediate -r2 stack rotation while old stack is DELETE_IN_PROGRESS
    3. Live real DELETE_FAILED (non-empty S3 bucket) never blocking marks or completion
    4. Live real ROLLBACK_COMPLETE auto-healing + multi-task Pass -> Skip -> ResetMarks
    """
    outputs = _get_stack_outputs(_STACK_NAME, _REGION)
    acct_b = _load_account_b_config()

    website_url = outputs["WebsiteUrl"].rstrip("/")
    cf_ws_url = f"wss://{outputs['WebAppDomain']}/ws"
    source_bucket = outputs["GameSourceBucketName"]
    game_source_table = outputs["GameSourceTableName"]
    grader_config_table = outputs["GraderConfigTableName"]
    task_state_table = outputs["TaskStateTableName"]
    passed_table = outputs["PassedTestTable"]
    game = "livecheck"

    student_token = _get_student_token(outputs)
    auth_headers = _bearer_headers(student_token)
    owner_email = _TEST_EMAIL
    ddb = boto3.resource("dynamodb", region_name=_REGION)

    # Register fresh Account B credentials via POST /Prod/awsaccount
    _register_account_b(website_url, student_token, acct_b)

    _upload_temp_livecheck_pack(
        source_bucket=source_bucket,
        game_source_table=game_source_table,
        grader_config_table=grader_config_table,
        game=game,
    )

    acct_b_region = acct_b.get("Region") or "us-east-1"
    acct_b_sess = boto3.Session(
        aws_access_key_id=acct_b["AccessKeyId"],
        aws_secret_access_key=acct_b["SecretAccessKey"],
        aws_session_token=acct_b["SessionToken"],
        region_name=acct_b_region,
    )
    s3_b = acct_b_sess.client("s3", region_name=acct_b_region)
    cfn_b = acct_b_sess.client("cloudformation", region_name=acct_b_region)
    created_buckets: List[str] = []

    try:
        requests.post(f"{website_url}/Prod/resetmarks", headers=auth_headers, timeout=30)

        # 1. LIVE DURABLE context.wait() TEST: setup.cfn.yaml creates a real S3 bucket in Account B!
        turn1, running1 = asyncio.run(
            _ws_command(
                cf_ws_url,
                {"action": "talk", "token": student_token, "game": game, "npc": "warrior"},
                timeout_seconds=300,
            )
        )
        assert turn1["status"] == "OK", f"Live durable setup failed: {turn1}"
        assert turn1["task_id"] == "010_s3_prereq_live"
        assert turn1["current_phase"] == "check"
        assert any("CloudFormation" in str(r.get("message", "")) for r in running1), f"Expected live CFN RUNNING frames, got: {running1}"

        st1 = ddb.Table(task_state_table).get_item(
            Key={"email": owner_email, "gameTask": f"{game}#010_s3_prereq_live"}
        ).get("Item")
        assert st1 is not None
        bucket1 = st1["session_data"]["setup_bucket_name"]
        stack1 = st1["session_data"]["stack_name"]
        created_buckets.append(bucket1)
        # Prove real S3 bucket exists in Account B!
        s3_b.head_bucket(Bucket=bucket1)

        # 2. LIVE RESET + IMMEDIATE -r2 ROTATION WHILE stack1 IS DELETING!
        reset_res, _ = asyncio.run(
            _ws_command(
                cf_ws_url,
                {"action": "reset", "token": student_token, "game": game, "task_id": "010_s3_prereq_live"},
                timeout_seconds=60,
            )
        )
        assert reset_res["status"] == "RESET", reset_res

        time.sleep(3)  # respect talk cooldown
        turn1_r2, _running_r2 = asyncio.run(
            _ws_command(
                cf_ws_url,
                {"action": "talk", "token": student_token, "game": game, "npc": "warrior"},
                timeout_seconds=300,
            )
        )
        assert turn1_r2["status"] == "OK", f"Immediate -r2 retry after reset failed: {turn1_r2}"
        st2 = ddb.Table(task_state_table).get_item(
            Key={"email": owner_email, "gameTask": f"{game}#010_s3_prereq_live"}
        ).get("Item")
        assert st2 is not None
        assert int(st2.get("reset_count", 0)) == 1
        stack2 = st2["session_data"]["stack_name"]
        bucket2 = st2["session_data"]["setup_bucket_name"]
        created_buckets.append(bucket2)
        assert stack2.endswith("-r2") and stack2 != stack1
        s3_b.head_bucket(Bucket=bucket2)

        # 3. LIVE REAL DELETE_FAILED TEST: put object in bucket2 so CFN delete fails, deploy answer, pass check!
        s3_b.put_object(Bucket=bucket2, Key="block-delete.txt", Body=b"live-delete-failed-test")

        # Deploy student's SQS answer stack directly in Account B
        ans_stack = st2["session_data"]["answer_stack_name"]
        q_name = st2["session_data"]["queue_name"]
        cfn_b.create_stack(
            StackName=ans_stack,
            TemplateBody=(
                "AWSTemplateFormatVersion: '2010-09-09'\n"
                "Resources:\n"
                "  StudentQueue:\n"
                "    Type: AWS::SQS::Queue\n"
                "    Properties:\n"
                f"      QueueName: '{q_name}'\n"
            ),
        )
        cfn_b.get_waiter("stack_create_complete").wait(StackName=ans_stack, WaiterConfig={"Delay": 5, "MaxAttempts": 60})

        time.sleep(3)
        pass_res, _ = asyncio.run(
            _ws_command(
                cf_ws_url,
                {"action": "talk", "token": student_token, "game": game, "npc": "warrior"},
                timeout_seconds=180,
            )
        )
        # Must COMPLETE and award marks IMMEDIATELY without blocking on DELETE_FAILED!
        assert pass_res["status"] == "COMPLETED", f"Expected COMPLETED despite non-empty bucket: {pass_res}"
        assert int(pass_res.get("points_earned", 0)) > 0
        passed_item = ddb.Table(passed_table).get_item(
            Key={"User": owner_email, "Test": f"stateful:{game}:010_s3_prereq_live"}
        ).get("Item")
        assert passed_item is not None and int(passed_item["Marks"]) > 0

        # Wait briefly and confirm stack2 genuinely hit DELETE_FAILED in Account B (real CFN failure!),
        # proving complete_task never blocked on it!
        saw_delete_failed = False
        for _ in range(12):
            try:
                st_desc = cfn_b.describe_stacks(StackName=stack2)["Stacks"][0]["StackStatus"]
                if st_desc == "DELETE_FAILED":
                    saw_delete_failed = True
                    break
            except Exception:
                break
            time.sleep(5)
        assert saw_delete_failed, f"Expected {stack2} to reach real DELETE_FAILED due to non-empty S3 bucket"

        # 4. LIVE ROLLBACK_COMPLETE SELF-HEALING + MULTI-TASK PROGRESSION (Task 2)!
        # Pre-create Task 2's deterministic setup stack in ROLLBACK_COMPLETE before student talks!
        student_prefix = owner_email.split("@")[0].lower()
        import re as _re
        student_id = _re.sub(r"[^a-zA-Z0-9_-]+", "", student_prefix) or "std01"
        t2_stack = _re.sub(r"[^a-zA-Z0-9-]+", "-", f"aws-game-{student_id}-lc02-setup").strip("-")
        # AWS::IAM::User is denied immediately by AWS Academy SCP -> reaches ROLLBACK_COMPLETE in ~5s!
        cfn_b.create_stack(
            StackName=t2_stack,
            Capabilities=["CAPABILITY_IAM"],
            TemplateBody=(
                "AWSTemplateFormatVersion: '2010-09-09'\n"
                "Resources:\n"
                "  DeniedUser:\n"
                "    Type: AWS::IAM::User\n"
            ),
        )
        for _ in range(24):
            cur = cfn_b.describe_stacks(StackName=t2_stack)["Stacks"][0]["StackStatus"]
            if cur == "ROLLBACK_COMPLETE":
                break
            time.sleep(5)
        assert cfn_b.describe_stacks(StackName=t2_stack)["Stacks"][0]["StackStatus"] == "ROLLBACK_COMPLETE"

        time.sleep(3)
        t2_turn1, t2_running = asyncio.run(
            _ws_command(
                cf_ws_url,
                {"action": "talk", "token": student_token, "game": game, "npc": "warrior"},
                timeout_seconds=300,
            )
        )
        assert t2_turn1["status"] == "OK", f"Expected ROLLBACK_COMPLETE auto-heal to succeed: {t2_turn1}"
        assert t2_turn1["task_id"] == "020_sqs_second_live"
        assert t2_turn1["current_phase"] == "check"
        assert any("ROLLBACK_COMPLETE" in str(r.get("message", "")) or "Deleting" in str(r.get("message", "")) for r in t2_running)

        # Skip Task 2 -> all tasks complete -> POST /Prod/resetmarks resets everything back to Task 1!
        t2_skip, _ = asyncio.run(
            _ws_command(
                cf_ws_url,
                {"action": "skip", "token": student_token, "game": game, "task_id": "020_sqs_second_live"},
                timeout_seconds=60,
            )
        )
        assert t2_skip["status"] == "OK"
        assert "020_sqs_second_live" in t2_skip.get("skipped_tasks", [])

        rm_resp = requests.post(f"{website_url}/Prod/resetmarks", headers=auth_headers, timeout=30)
        assert rm_resp.status_code == 200
        remaining_ts = ddb.Table(task_state_table).query(
            KeyConditionExpression=boto3.dynamodb.conditions.Key("email").eq(owner_email)
        ).get("Items", [])
        non_hint_ts = [r for r in remaining_ts if not str(r.get("gameTask", "")).startswith("HINT_USED#")]
        assert all(
            r.get("status") == "not_started"
            and not r.get("skipped")
            and int(r.get("total_points", 0)) == 0
            for r in non_hint_ts
        ), f"Expected TaskStateTable rows reset by /Prod/resetmarks, found: {non_hint_ts}"
    finally:
        requests.post(f"{website_url}/Prod/resetmarks", headers=auth_headers, timeout=30)
        _empty_and_delete_account_b_bucket_and_stacks(acct_b, created_buckets)
        _cleanup_temp_livecheck_pack(
            source_bucket=source_bucket,
            game_source_table=game_source_table,
            grader_config_table=grader_config_table,
            game=game,
        )

    assert _list_account_b_game_stacks(acct_b) == []


def test_live_sample_pack_three_archetypes_happy_and_unhappy_paths():
    """Live E2E across all 3 Sample Pack archetypes (create, modify, debug) with happy & unhappy paths."""
    import io
    import zipfile

    outputs = _get_stack_outputs(_STACK_NAME, _REGION)
    acct_b = _load_account_b_config()
    region_b = acct_b.get("Region") or "us-east-1"

    website_url = outputs["WebsiteUrl"].rstrip("/")
    cf_domain = outputs["WebAppDomain"]
    cf_ws_url = f"wss://{cf_domain}/ws"
    task_state_table_name = outputs["TaskStateTableName"]
    passed_table_name = outputs["PassedTestTable"]
    failed_table_name = outputs["FailedTestTable"]

    student_token = _get_student_token(outputs)
    auth_headers = _bearer_headers(student_token)
    owner_email = _TEST_EMAIL
    ddb = boto3.resource("dynamodb", region_name=_REGION)

    _register_account_b(website_url, student_token, acct_b)

    sess_b = boto3.Session(
        aws_access_key_id=acct_b["AccessKeyId"],
        aws_secret_access_key=acct_b["SecretAccessKey"],
        aws_session_token=acct_b["SessionToken"],
        region_name=region_b,
    )
    sqs_b = sess_b.client("sqs", region_name=region_b)
    lam_b = sess_b.client("lambda", region_name=region_b)
    ddb_b = sess_b.client("dynamodb", region_name=region_b)

    def _assert_s3_html_report(url: str) -> str:
        assert url.startswith("https://"), f"Expected S3 presigned URL, got: {url}"
        resp = requests.get(url, timeout=30)
        assert resp.status_code == 200, f"Report download failed ({resp.status_code})"
        assert "<html" in resp.text.lower()
        return resp.text

    def _wait_stacks_clear(target_stacks: List[str] | None = None) -> None:
        remaining: List[str] = []
        for _ in range(30):
            all_active = set(_list_account_b_game_stacks(acct_b))
            remaining = sorted(all_active & set(target_stacks)) if target_stacks is not None else sorted(all_active - pre_existing_stacks)
            if not remaining:
                return
            time.sleep(5)
        raise AssertionError(f"Lingering aws-game-* stacks in Account B: {remaining}")

    pre_existing_stacks = set(_list_account_b_game_stacks(acct_b))
    created_queue_urls: List[str] = []
    created_stacks: List[str] = []
    try:
        assert requests.post(f"{website_url}/Prod/resetmarks", headers=auth_headers, timeout=30).status_code == 200
        rst_init, _ = asyncio.run(
            _ws_command(cf_ws_url, {"action": "reset-all", "token": student_token, "game": _GAME}, timeout_seconds=120)
        )
        assert rst_init["status"] == "RESET_ALL"
        _wait_stacks_clear()

        task_list, _ = asyncio.run(
            _ws_command(cf_ws_url, {"action": "accessible-list", "token": student_token, "game": _GAME}, timeout_seconds=60)
        )
        assert task_list["status"] == "TASK_LIST"
        task_ids = [t["task_id"] for t in task_list.get("tasks", [])]
        assert task_ids[:3] == [
            "001_sqs_queue_basic",
            "002_sqs_fix_visibility_timeout",
            "003_lambda_dynamodb_debug",
        ]

        # === ARCHETYPE 1: create (001_sqs_queue_basic) ===
        t1, _ = asyncio.run(
            _ws_command(cf_ws_url, {"action": "talk", "intent": "start", "token": student_token, "game": _GAME, "npc": "warrior"}, timeout_seconds=180)
        )
        assert t1["status"] == "OK" and t1["task_id"] == "001_sqs_queue_basic"
        assert t1["current_phase"] == "check"
        st1 = ddb.Table(task_state_table_name).get_item(
            Key={"email": owner_email, "gameTask": f"{_GAME}#001_sqs_queue_basic"}
        )["Item"]["session_data"]
        try:
            stale_q = sqs_b.get_queue_url(QueueName=st1["queue_name"])["QueueUrl"]
            sqs_b.delete_queue(QueueUrl=stale_q)
            time.sleep(62)
        except sqs_b.exceptions.QueueDoesNotExist:
            pass

        # Unhappy 1a: missing queue -> FAILED + HTML report + FailedTestTable
        time.sleep(3)
        t1_fail, _ = asyncio.run(
            _ws_command(cf_ws_url, {"action": "talk", "intent": "grade", "token": student_token, "game": _GAME, "npc": "warrior"}, timeout_seconds=180)
        )
        assert t1_fail["status"] == "FAILED" and t1_fail.get("test_result") == "TESTS_FAILED"
        t1_report = t1_fail.get("report_url", "")
        _assert_s3_html_report(t1_report)
        failed_rows = ddb.Table(failed_table_name).query(
            KeyConditionExpression=boto3.dynamodb.conditions.Key("User").eq(owner_email),
            ScanIndexForward=False,
            Limit=1,
        ).get("Items", [])
        assert failed_rows and failed_rows[0]["Test"] == f"stateful:{_GAME}:001_sqs_queue_basic"

        # Unhappy 1b: NPC resume preserves failed report_url without re-running check
        time.sleep(3)
        t1_resume, _ = asyncio.run(
            _ws_command(cf_ws_url, {"action": "talk", "intent": "start", "token": student_token, "game": _GAME, "npc": "warrior"}, timeout_seconds=120)
        )
        assert t1_resume["status"] == "OK" and t1_resume["current_phase"] == "check"
        assert t1_resume.get("report_url") == t1_report

        # Happy 1: create queue directly via boto3 (no CFN stack!)
        q1_url = sqs_b.create_queue(QueueName=st1["queue_name"])["QueueUrl"]
        created_queue_urls.append(q1_url)
        time.sleep(3)
        t1_pass, _ = asyncio.run(
            _ws_command(cf_ws_url, {"action": "talk", "intent": "grade", "token": student_token, "game": _GAME, "npc": "warrior"}, timeout_seconds=180)
        )
        assert t1_pass["status"] == "COMPLETED"
        assert int(t1_pass.get("points_earned", 0)) > 0
        assert ddb.Table(passed_table_name).get_item(
            Key={"User": owner_email, "Test": f"stateful:{_GAME}:001_sqs_queue_basic"}
        ).get("Item") is not None
        sqs_b.delete_queue(QueueUrl=q1_url)
        created_queue_urls.clear()

        # === ARCHETYPE 2: modify (002_sqs_fix_visibility_timeout) ===
        time.sleep(3)
        t2, t2_running = asyncio.run(
            _ws_command(cf_ws_url, {"action": "talk", "intent": "start", "token": student_token, "game": _GAME, "npc": "warrior"}, timeout_seconds=360)
        )
        assert t2["status"] == "OK" and t2["task_id"] == "002_sqs_fix_visibility_timeout"
        assert t2["current_phase"] == "check"
        assert t2_running
        st2 = ddb.Table(task_state_table_name).get_item(
            Key={"email": owner_email, "gameTask": f"{_GAME}#002_sqs_fix_visibility_timeout"}
        )["Item"]["session_data"]
        created_stacks.append(st2["stack_name"])
        q2_url = sqs_b.get_queue_url(QueueName=st2["queue_name"])["QueueUrl"]
        assert sqs_b.get_queue_attributes(QueueUrl=q2_url, AttributeNames=["VisibilityTimeout"])["Attributes"]["VisibilityTimeout"] == "10"

        # Unhappy 2a: unchanged (10s) -> FAILED
        time.sleep(3)
        t2_fail1, _ = asyncio.run(
            _ws_command(cf_ws_url, {"action": "talk", "intent": "grade", "token": student_token, "game": _GAME, "npc": "warrior"}, timeout_seconds=180)
        )
        assert t2_fail1["status"] == "FAILED"
        _assert_s3_html_report(t2_fail1.get("report_url", ""))

        # Unhappy 2b: wrong modification (30s) -> FAILED
        sqs_b.set_queue_attributes(QueueUrl=q2_url, Attributes={"VisibilityTimeout": "30"})
        time.sleep(3)
        t2_fail2, _ = asyncio.run(
            _ws_command(cf_ws_url, {"action": "talk", "intent": "grade", "token": student_token, "game": _GAME, "npc": "warrior"}, timeout_seconds=180)
        )
        assert t2_fail2["status"] == "FAILED"
        _assert_s3_html_report(t2_fail2.get("report_url", ""))

        # Happy 2: correct modification (60s) -> COMPLETED + cleanup
        sqs_b.set_queue_attributes(QueueUrl=q2_url, Attributes={"VisibilityTimeout": "60"})
        time.sleep(3)
        t2_pass, _ = asyncio.run(
            _ws_command(cf_ws_url, {"action": "talk", "intent": "grade", "token": student_token, "game": _GAME, "npc": "warrior"}, timeout_seconds=240)
        )
        assert t2_pass["status"] == "COMPLETED"
        assert ddb.Table(passed_table_name).get_item(
            Key={"User": owner_email, "Test": f"stateful:{_GAME}:002_sqs_fix_visibility_timeout"}
        ).get("Item") is not None
        _wait_stacks_clear([st2["stack_name"]])

        # === ARCHETYPE 3: debug + test_04_challenge (003_lambda_dynamodb_debug) ===
        time.sleep(3)
        t3, t3_running = asyncio.run(
            _ws_command(cf_ws_url, {"action": "talk", "intent": "start", "token": student_token, "game": _GAME, "npc": "warrior"}, timeout_seconds=360)
        )
        assert t3["status"] == "OK" and t3["task_id"] == "003_lambda_dynamodb_debug"
        assert t3["current_phase"] == "challenge"
        assert t3_running
        st3 = ddb.Table(task_state_table_name).get_item(
            Key={"email": owner_email, "gameTask": f"{_GAME}#003_lambda_dynamodb_debug"}
        )["Item"]["session_data"]
        created_stacks.append(st3["stack_name"])
        assert ddb_b.describe_table(TableName=st3["table_name"])["Table"]["TableStatus"] == "ACTIVE"
        fn_cfg = lam_b.get_function_configuration(FunctionName=st3["function_name"])
        assert fn_cfg["Environment"]["Variables"]["TABLE_NAME"] == "wrong-table-name"

        # Unhappy 3a: challenge fails when Lambda still points to wrong-table-name
        time.sleep(3)
        t3_fail_ch, _ = asyncio.run(
            _ws_command(cf_ws_url, {"action": "talk", "intent": "grade", "token": student_token, "game": _GAME, "npc": "warrior"}, timeout_seconds=180)
        )
        assert t3_fail_ch["status"] == "FAILED"
        assert t3_fail_ch["current_phase"] == "challenge"
        _assert_s3_html_report(t3_fail_ch.get("report_url", ""))

        # Unhappy 3b: challenge returns 200 without writing DynamoDB -> check FAILS -> REWINDS to challenge!
        noop_buf = io.BytesIO()
        with zipfile.ZipFile(noop_buf, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr(
                "index.py",
                "def lambda_handler(event, context):\n"
                "    return {'statusCode': 200, 'order_id': str(event.get('order_id', ''))}\n",
            )
        lam_b.update_function_code(FunctionName=st3["function_name"], ZipFile=noop_buf.getvalue())
        lam_b.get_waiter("function_updated_v2").wait(FunctionName=st3["function_name"])

        time.sleep(3)
        t3_fail_chk, _ = asyncio.run(
            _ws_command(cf_ws_url, {"action": "talk", "intent": "grade", "token": student_token, "game": _GAME, "npc": "warrior"}, timeout_seconds=180)
        )
        assert t3_fail_chk["status"] == "FAILED"
        assert t3_fail_chk["current_phase"] == "challenge", f"Expected rewind to challenge, got: {t3_fail_chk}"
        t3_chk_report = t3_fail_chk.get("report_url", "")
        _assert_s3_html_report(t3_chk_report)

        # Resume via NPC after rewind must still surface the failed check S3 report URL
        time.sleep(3)
        t3_resume, _ = asyncio.run(
            _ws_command(cf_ws_url, {"action": "talk", "intent": "start", "token": student_token, "game": _GAME, "npc": "warrior"}, timeout_seconds=120)
        )
        assert t3_resume["status"] == "OK" and t3_resume["current_phase"] == "challenge"
        assert t3_resume.get("report_url") == t3_chk_report

        # Happy 3: restore working Lambda code + set TABLE_NAME -> re-runs challenge -> check -> COMPLETED
        good_buf = io.BytesIO()
        with zipfile.ZipFile(good_buf, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr(
                "index.py",
                "import os\nimport boto3\ndynamodb = boto3.client('dynamodb')\n"
                "def lambda_handler(event, context):\n"
                "    table_name = os.environ['TABLE_NAME']\n"
                "    order_id = str(event['order_id'])\n"
                "    status = str(event.get('status', 'processed'))\n"
                "    dynamodb.put_item(TableName=table_name, Item={'id': {'S': order_id}, 'status': {'S': status}})\n"
                "    return {'statusCode': 200, 'order_id': order_id, 'table': table_name}\n",
            )
        lam_b.update_function_code(FunctionName=st3["function_name"], ZipFile=good_buf.getvalue())
        lam_b.get_waiter("function_updated_v2").wait(FunctionName=st3["function_name"])
        lam_b.update_function_configuration(
            FunctionName=st3["function_name"],
            Environment={"Variables": {"TABLE_NAME": st3["table_name"]}},
        )
        lam_b.get_waiter("function_updated_v2").wait(FunctionName=st3["function_name"])

        time.sleep(3)
        t3_pass, _ = asyncio.run(
            _ws_command(cf_ws_url, {"action": "talk", "intent": "grade", "token": student_token, "game": _GAME, "npc": "warrior"}, timeout_seconds=240)
        )
        assert t3_pass["status"] == "COMPLETED"
        assert int(t3_pass["points_earned"]) == 20
        assert ddb.Table(passed_table_name).get_item(
            Key={"User": owner_email, "Test": f"stateful:{_GAME}:003_lambda_dynamodb_debug"}
        ).get("Item") is not None
        _wait_stacks_clear([st3["stack_name"]])

        # Verify GET /Prod/getpassedtest recorded all 3 tasks
        marks_resp = requests.get(f"{website_url}/Prod/getpassedtest", headers=auth_headers, timeout=30)
        assert marks_resp.status_code == 200
        passed_keys = {r.get("test") for r in marks_resp.json()}
        assert {
            f"stateful:{_GAME}:001_sqs_queue_basic",
            f"stateful:{_GAME}:002_sqs_fix_visibility_timeout",
            f"stateful:{_GAME}:003_lambda_dynamodb_debug",
        } <= passed_keys

        # Unhappy recovery: reset-all -> start 001 -> skip -> reset-all
        asyncio.run(_ws_command(cf_ws_url, {"action": "reset-all", "token": student_token, "game": _GAME}, timeout_seconds=120))
        time.sleep(3)
        asyncio.run(_ws_command(cf_ws_url, {"action": "talk", "intent": "start", "token": student_token, "game": _GAME, "npc": "warrior"}, timeout_seconds=120))
        skip_res, _ = asyncio.run(
            _ws_command(cf_ws_url, {"action": "skip", "token": student_token, "game": _GAME, "task_id": "001_sqs_queue_basic"}, timeout_seconds=60)
        )
        assert skip_res["status"] == "OK" and skip_res.get("skipped_task_id") == "001_sqs_queue_basic"
    finally:
        for q_url in created_queue_urls:
            try:
                sqs_b.delete_queue(QueueUrl=q_url)
            except Exception:
                pass
        try:
            asyncio.run(_ws_command(cf_ws_url, {"action": "reset-all", "token": student_token, "game": _GAME}, timeout_seconds=120))
        except Exception:
            pass
        requests.post(f"{website_url}/Prod/resetmarks", headers=auth_headers, timeout=30)

    _wait_stacks_clear(created_stacks)


def test_live_ws_hint_penalty_persists_across_reset_and_resetmarks():
    """Live E2E verification of the -50% guide penalty lifecycle, POST /awsaccount, reset, resetmarks, and clear_hint_used."""
    import hashlib
    import uuid
    from botocore.exceptions import ClientError
    from scripts import clear_hint_used

    outputs = _get_stack_outputs(_STACK_NAME, _REGION)
    acct_b = _load_account_b_config()
    region_b = acct_b.get("Region") or "us-east-1"

    website_url = outputs["WebsiteUrl"].rstrip("/")
    cf_ws_url = f"wss://{outputs['WebAppDomain']}/ws"
    pool_id = outputs["CognitoUserPoolId"]
    client_id = outputs["CognitoClientId"]
    task_state_table_name = outputs["TaskStateTableName"]
    passed_table_name = outputs["PassedTestTable"]
    failed_table_name = outputs["FailedTestTable"]
    voice_table_name = outputs.get("VoicePracticeTableName", "")

    cfn_a = boto3.client("cloudformation", region_name=_REGION)
    cognito_a = boto3.client("cognito-idp", region_name=_REGION)
    ddb_a = boto3.resource("dynamodb", region_name=_REGION)

    aws_acct_table_name = cfn_a.describe_stack_resource(
        StackName=_STACK_NAME, LogicalResourceId="AwsAccountTable"
    )["StackResourceDetail"]["PhysicalResourceId"]

    sess_b = boto3.Session(
        aws_access_key_id=acct_b["AccessKeyId"],
        aws_secret_access_key=acct_b["SecretAccessKey"],
        aws_session_token=acct_b["SessionToken"],
        region_name=region_b,
    )
    acct_b_id = str(sess_b.client("sts", region_name=region_b).get_caller_identity()["Account"])
    sqs_b = sess_b.client("sqs", region_name=region_b)

    ephemeral_email = f"hint-e2e-{int(time.time())}-{uuid.uuid4().hex[:6]}@example.com"
    game = "sample"
    task_id = "001_sqs_queue_basic"
    hint_sk = f"HINT_USED#{game}#{task_id}"
    expected_test_key = f"stateful:{game}:{task_id}"

    # Temporarily stash any pre-existing Dev AwsAccountTable binding for Account B so we can
    # test POST /Prod/awsaccount cleanly with our ephemeral user and restore it verbatim in finally.
    aws_acct_tbl = ddb_a.Table(aws_acct_table_name)
    stashed_acct_items: List[Dict[str, Any]] = []
    ephemeral_created = False
    created_queue_name = ""
    created_queue_url = ""
    pre_existing_stacks = set(_list_account_b_game_stacks(acct_b))

    try:
        existing_gsi = aws_acct_tbl.query(
            IndexName="AwsAccountNumberIndex",
            KeyConditionExpression=boto3.dynamodb.conditions.Key("AwsAccountNumber").eq(acct_b_id),
        ).get("Items", [])
        existing_lock = aws_acct_tbl.get_item(Key={"User": f"ACCOUNT#{acct_b_id}"}).get("Item")
        for it in existing_gsi:
            if it.get("User") and it["User"] != ephemeral_email:
                stashed_acct_items.append(dict(it))
                aws_acct_tbl.delete_item(Key={"User": it["User"]})
        if existing_lock and existing_lock.get("OwnerEmail") != ephemeral_email:
            stashed_acct_items.append(dict(existing_lock))
            aws_acct_tbl.delete_item(Key={"User": f"ACCOUNT#{acct_b_id}"})
        if stashed_acct_items:
            time.sleep(2)  # allow GSI delete propagation

        # 1. Provision ephemeral confirmed Cognito student user and mint real ID token via SRP
        ephemeral_token = _create_ephemeral_cognito_user(
            cognito_a,
            pool_id=pool_id,
            client_id=client_id,
            email=ephemeral_email,
            groups=["students"],
        )
        ephemeral_created = True
        ephemeral_headers = _bearer_headers(ephemeral_token)

        # Verify GET /Prod/awsaccount?action=status succeeds with Bearer token
        status_resp = requests.get(
            f"{website_url}/Prod/awsaccount",
            params={"action": "status"},
            headers=ephemeral_headers,
            timeout=30,
        )
        assert status_resp.status_code == 200, (
            f"GET /Prod/awsaccount?action=status failed: {status_resp.status_code} {status_resp.text}"
        )

        # Verify credential-carrying GET /Prod/awsaccount is rejected with HTTP 400
        bad_get = requests.get(
            f"{website_url}/Prod/awsaccount",
            params={
                "aws_access_key": "AKIAEXAMPLE",
                "aws_secret_access_key": "secret-example",
                "aws_session_token": "token-example",
            },
            headers=ephemeral_headers,
            timeout=30,
        )
        assert bad_get.status_code == 400, (
            f"Expected 400 for credential-carrying GET /Prod/awsaccount, got {bad_get.status_code}: {bad_get.text}"
        )

        # Register Account B credentials via POST /Prod/awsaccount with JSON body
        _register_account_b(website_url, ephemeral_token, acct_b)

        # 2. Start sample/001_sqs_queue_basic over live WS -> assert zero early leakage
        turn1, _ = asyncio.run(
            _ws_command(
                cf_ws_url,
                {"action": "talk", "intent": "start", "token": ephemeral_token, "game": game, "npc": "warrior"},
                timeout_seconds=180,
            )
        )
        assert turn1["status"] == "OK", f"Turn 1 failed: {turn1}"
        assert turn1["task_id"] == task_id
        assert turn1["current_phase"] == "check"
        assert turn1["has_detailed_instruction"] is True
        assert turn1["detailed_instruction_unlocked"] is False
        assert int(turn1["full_marks"]) == 20
        assert int(turn1["current_max_marks"]) == 20
        assert turn1["detailed_instruction_text"] == ""
        assert str(turn1.get("challenge_text") or "").strip() != ""

        # 3. Unlock detailed guide via live WS -> assert unlocked, 50% marks, and HINT_USED# persisted
        time.sleep(2)
        unlocked, _ = asyncio.run(
            _ws_command(
                cf_ws_url,
                {"action": "unlock_instruction", "token": ephemeral_token, "game": game, "task_id": task_id},
                timeout_seconds=60,
            )
        )
        assert unlocked["status"] == "OK", f"unlock_instruction failed: {unlocked}"
        assert unlocked["detailed_instruction_unlocked"] is True
        assert str(unlocked.get("detailed_instruction_text") or "").strip() != ""
        assert int(unlocked["full_marks"]) == 20
        assert int(unlocked["current_max_marks"]) == 10

        task_tbl = ddb_a.Table(task_state_table_name)
        hint_item = task_tbl.get_item(Key={"email": ephemeral_email, "gameTask": hint_sk}).get("Item")
        assert hint_item is not None, f"Missing {hint_sk} in {task_state_table_name}"

        # 4. Anti-cheat Reset #1: WS reset + restart must keep detailed_instruction_unlocked=True & max 10
        time.sleep(2)
        rst1, _ = asyncio.run(
            _ws_command(
                cf_ws_url,
                {"action": "reset", "token": ephemeral_token, "game": game, "task_id": task_id},
                timeout_seconds=120,
            )
        )
        assert rst1["status"] == "RESET", f"WS reset failed: {rst1}"

        time.sleep(3)
        after_rst1, _ = asyncio.run(
            _ws_command(
                cf_ws_url,
                {"action": "talk", "intent": "start", "token": ephemeral_token, "game": game, "npc": "warrior"},
                timeout_seconds=180,
            )
        )
        assert after_rst1["status"] == "OK" and after_rst1["task_id"] == task_id
        assert after_rst1["detailed_instruction_unlocked"] is True
        assert int(after_rst1["current_max_marks"]) == 10
        assert str(after_rst1.get("detailed_instruction_text") or "").strip() != ""

        # 5. Anti-cheat Reset #2: POST /Prod/resetmarks must preserve HINT_USED# & 50% cap
        rm = requests.post(f"{website_url}/Prod/resetmarks", headers=ephemeral_headers, timeout=30)
        assert rm.status_code == 200 and rm.json().get("isSuccess") is True, f"resetmarks failed: {rm.status_code} {rm.text}"
        hint_after_rm = task_tbl.get_item(Key={"email": ephemeral_email, "gameTask": hint_sk}).get("Item")
        assert hint_after_rm is not None, f"POST /Prod/resetmarks deleted {hint_sk}!"

        time.sleep(3)
        after_rm, _ = asyncio.run(
            _ws_command(
                cf_ws_url,
                {"action": "talk", "intent": "start", "token": ephemeral_token, "game": game, "npc": "warrior"},
                timeout_seconds=180,
            )
        )
        assert after_rm["status"] == "OK" and after_rm["task_id"] == task_id
        assert after_rm["current_phase"] == "check"
        assert after_rm["detailed_instruction_unlocked"] is True
        assert int(after_rm["current_max_marks"]) == 10
        assert str(after_rm.get("detailed_instruction_text") or "").strip() != ""

        # 6. Live 50% Grading: create required SQS queue in Account B, run accessible-run (check + cleanup)
        state_item = task_tbl.get_item(
            Key={"email": ephemeral_email, "gameTask": f"{game}#{task_id}"}
        ).get("Item")
        assert state_item is not None and state_item.get("session_data", {}).get("queue_name")
        created_queue_name = str(state_item["session_data"]["queue_name"])
        created_queue_url = sqs_b.create_queue(QueueName=created_queue_name)["QueueUrl"]

        time.sleep(4)
        graded, _ = asyncio.run(
            _ws_command(
                cf_ws_url,
                {"action": "accessible-run", "token": ephemeral_token, "game": game, "task_id": task_id},
                timeout_seconds=240,
            )
        )
        assert graded["status"] == "COMPLETED", f"Expected COMPLETED from accessible-run, got: {graded}"
        assert int(graded["points_earned"]) == 10
        assert int(graded["full_marks"]) == 20
        assert graded["hint_used"] is True

        # Verify GET /Prod/getpassedtest reports mark=10, full_marks=20, hint_used=True
        marks_resp = requests.get(
            f"{website_url}/Prod/getpassedtest",
            headers=ephemeral_headers,
            timeout=30,
        )
        assert marks_resp.status_code == 200, f"/Prod/getpassedtest failed: {marks_resp.status_code} {marks_resp.text}"
        matched = [r for r in marks_resp.json() if r.get("test") == expected_test_key]
        assert matched, f"Missing {expected_test_key} in /Prod/getpassedtest: {marks_resp.json()}"
        assert int(matched[0]["mark"]) == 10
        assert int(matched[0]["full_marks"]) == 20
        assert matched[0]["hint_used"] is True

        # Confirm test_06_cleanup.py deleted the SQS queue in Account B
        queue_gone = False
        for _ in range(12):
            try:
                sqs_b.get_queue_url(QueueName=created_queue_name)
                time.sleep(3)
            except ClientError as exc:
                if exc.response.get("Error", {}).get("Code") == "AWS.SimpleQueueService.NonExistentQueue":
                    queue_gone = True
                    break
                raise
        assert queue_gone, f"SQS queue '{created_queue_name}' was not cleaned up by test_06_cleanup.py"
        created_queue_url = ""

        # 7a. Exercise instructor clear_hint_used CLI helper and verify HINT_USED# is removed
        cleared = clear_hint_used.clear_hints(
            table_name=task_state_table_name,
            email=ephemeral_email,
            game=game,
            task_id=task_id,
            dynamodb=ddb_a,
        )
        assert len(cleared) == 1
        assert task_tbl.get_item(Key={"email": ephemeral_email, "gameTask": hint_sk}).get("Item") is None
    finally:
        # 7b. Full teardown: SQS queue, clear_hint_used fallback, ephemeral Cognito user, all DDB tables, restore stashed Dev row
        if created_queue_url:
            try:
                sqs_b.delete_queue(QueueUrl=created_queue_url)
            except Exception:
                pass
        elif created_queue_name:
            try:
                q_url = sqs_b.get_queue_url(QueueName=created_queue_name)["QueueUrl"]
                sqs_b.delete_queue(QueueUrl=q_url)
            except Exception:
                pass

        try:
            clear_hint_used.clear_hints(
                table_name=task_state_table_name,
                email=ephemeral_email,
                clear_all=True,
                dynamodb=ddb_a,
            )
        except Exception:
            pass

        if ephemeral_created:
            try:
                cognito_a.admin_delete_user(UserPoolId=pool_id, Username=ephemeral_email)
            except Exception:
                pass

        # Clean PassedTestTable, FailedTestTable, TaskStateTable, VoicePracticeTable
        for tbl_name, pk_n, pk_v, sk_n in (
            (passed_table_name, "User", ephemeral_email, "Test"),
            (failed_table_name, "User", ephemeral_email, "TestTime"),
            (task_state_table_name, "email", ephemeral_email, "gameTask"),
        ):
            try:
                _delete_ddb_partition(ddb_a, tbl_name, pk_n, pk_v, sk_n)
            except Exception:
                pass

        if voice_table_name:
            try:
                owner_hash = hashlib.sha256(ephemeral_email.encode("utf-8")).hexdigest()
                _delete_ddb_partition(ddb_a, voice_table_name, "PK", f"PLAYER#{owner_hash}", "SK")
            except Exception:
                pass

        # Clean ephemeral user & ACCOUNT# lock from AwsAccountTable, then restore any stashed pre-existing item
        try:
            aws_acct_tbl.delete_item(Key={"User": ephemeral_email})
        except Exception:
            pass
        try:
            lock_now = aws_acct_tbl.get_item(Key={"User": f"ACCOUNT#{acct_b_id}"}).get("Item")
            if lock_now and lock_now.get("OwnerEmail") == ephemeral_email:
                aws_acct_tbl.delete_item(Key={"User": f"ACCOUNT#{acct_b_id}"})
        except Exception:
            pass
        for stashed in stashed_acct_items:
            try:
                aws_acct_tbl.put_item(Item=stashed)
            except Exception:
                pass

    # Confirm 0 newly-created leftover stacks in Account B
    leftover_stacks = sorted(set(_list_account_b_game_stacks(acct_b)) - pre_existing_stacks)
    assert leftover_stacks == [], f"Leftover Account B stacks after hint-penalty E2E: {leftover_stacks}"
