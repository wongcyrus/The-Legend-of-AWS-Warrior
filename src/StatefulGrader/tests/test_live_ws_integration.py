"""Live end-to-end integration test against a deployed WarriorStack (--stateful).

Skipped automatically during offline unit test runs unless both
STATEFUL_STACK_NAME and STATEFUL_SECRET_HASH are set in the environment.
"""
import asyncio
import json
import os
from pathlib import Path
import time
from typing import Any, Dict, List
import urllib.parse

import boto3
import pytest
import requests

_STACK_NAME = os.getenv("STATEFUL_STACK_NAME", "").strip()
_SECRET_HASH = os.getenv("STATEFUL_SECRET_HASH", "").strip()
_API_KEY = os.getenv("STATEFUL_API_KEY", "").strip()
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
_TEST_EMAIL = os.getenv("STATEFUL_TEST_EMAIL", "stateful-e2e@example.com")
_REGION = os.getenv("AWS_REGION", os.getenv("AWS_DEFAULT_REGION", "us-east-1"))

pytestmark = pytest.mark.skipif(
    not (_STACK_NAME and (_SECRET_HASH or _API_KEY)),
    reason="Set STATEFUL_STACK_NAME and STATEFUL_SECRET_HASH (or STATEFUL_API_KEY) to run live WS integration tests.",
)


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
            "DELETE_IN_PROGRESS",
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
        pass


def test_live_account_a_ws_skip_reset_and_resetmarks_sync():
    """Account-A-only live smoke test (no Account B 4-hour Academy token required)."""
    outputs = _get_stack_outputs(_STACK_NAME, _REGION)
    website_url = outputs["WebsiteUrl"].rstrip("/")
    cf_ws_url = f"wss://{outputs['WebAppDomain']}/ws"
    keygen_url = outputs["KeygenApiEndpoint"]
    task_state_table_name = outputs["TaskStateTableName"]

    if _API_KEY:
        api_key = _API_KEY
    else:
        kg = requests.get(keygen_url, params={"hash": _SECRET_HASH, "email": _TEST_EMAIL}, timeout=30)
        assert kg.status_code == 200
        api_key = kg.text.strip().strip('"')

    # 1. /Prod/grader-options exposes enabled backends without leaking s3:// URIs.
    opts_resp = requests.get(f"{website_url}/Prod/grader-options", headers={"x-api-key": api_key}, timeout=30)
    assert opts_resp.status_code == 200, opts_resp.text
    assert "s3://" not in opts_resp.text

    # 2. CloudFront WebSocket accessible-list lists all 3 sample tasks.
    lst, _ = asyncio.run(
        _ws_command(cf_ws_url, {"action": "accessible-list", "apiKey": api_key, "game": _GAME}, timeout_seconds=60)
    )
    assert lst["status"] == "TASK_LIST"
    task_ids = [t["task_id"] for t in lst.get("tasks", [])]
    assert "001_sqs_queue_basic" in task_ids

    # 3. WS skip succeeds immediately even without valid Account B credentials.
    sk, _ = asyncio.run(
        _ws_command(
            cf_ws_url,
            {"action": "skip", "apiKey": api_key, "game": _GAME, "task_id": "001_sqs_queue_basic"},
            timeout_seconds=60,
        )
    )
    assert sk["status"] == "OK"
    assert "001_sqs_queue_basic" in sk.get("skipped_tasks", [])

    # 4. WS reset clears the skipped task and increments reset_count.
    rst, _ = asyncio.run(
        _ws_command(
            cf_ws_url,
            {"action": "reset", "apiKey": api_key, "game": _GAME, "task_id": "001_sqs_queue_basic"},
            timeout_seconds=60,
        )
    )
    assert rst["status"] == "RESET"

    # 5. POST /Prod/resetmarks clears TaskStateTable for this student too.
    rm = requests.post(f"{website_url}/Prod/resetmarks", headers={"x-api-key": api_key}, timeout=30)
    assert rm.status_code == 200, rm.text
    ddb = boto3.resource("dynamodb", region_name=_REGION)
    key_lookup_table = outputs["ApiKeyLookupTable"]
    lookup = ddb.Table(key_lookup_table).get_item(Key={"ApiKey": api_key}).get("Item") or {}
    owner_email = lookup.get("Email") or _TEST_EMAIL
    rows = ddb.Table(task_state_table_name).query(
        KeyConditionExpression=boto3.dynamodb.conditions.Key("email").eq(owner_email)
    ).get("Items", [])
    assert rows == [], f"Expected TaskStateTable cleared by /Prod/resetmarks, found: {rows}"


def test_live_stateful_ws_end_to_end():
    outputs = _get_stack_outputs(_STACK_NAME, _REGION)
    acct_b = _load_account_b_config()

    keygen_url = outputs["KeygenApiEndpoint"]
    website_url = outputs["WebsiteUrl"].rstrip("/")
    cf_domain = outputs["WebAppDomain"]
    direct_ws_url = outputs["GameWebSocketUrl"]
    cf_ws_url = f"wss://{cf_domain}/ws"
    task_state_table_name = outputs["TaskStateTableName"]
    passed_table_name = outputs["PassedTestTable"]
    failed_table_name = outputs["FailedTestTable"]
    source_bucket = outputs["GameSourceBucketName"]

    # 1. Mint student API key via KeyGen REST endpoint (or use supplied STATEFUL_API_KEY).
    if _SECRET_HASH:
        keygen_resp = requests.get(
            keygen_url,
            params={"hash": _SECRET_HASH, "email": _TEST_EMAIL},
            timeout=30,
        )
        assert keygen_resp.status_code == 200, f"Keygen failed: {keygen_resp.status_code} {keygen_resp.text}"
        api_key = keygen_resp.text.strip().strip('"')
        assert api_key, "Empty API key returned from /keygen"
    else:
        api_key = _API_KEY

    # 2. Register Account B 4-hour AWS Academy credentials via CloudFront -> REST /Prod/awsaccount.
    # Retry handles first-time API Gateway UsagePlan key propagation (~30-60s).
    acct_resp = None
    for _ in range(15):
        acct_resp = requests.get(
            f"{website_url}/Prod/awsaccount",
            params={
                "aws_access_key": acct_b["AccessKeyId"],
                "aws_secret_access_key": acct_b["SecretAccessKey"],
                "aws_session_token": acct_b["SessionToken"],
            },
            headers={"x-api-key": api_key},
            timeout=30,
        )
        if acct_resp.status_code == 200:
            break
        time.sleep(5)
    assert acct_resp is not None and acct_resp.status_code == 200, (
        f"/Prod/awsaccount failed: {acct_resp.status_code if acct_resp is not None else None} "
        f"{acct_resp.text if acct_resp is not None else ''}"
    )
    assert "expired" not in acct_resp.text.lower(), f"Account B credentials rejected: {acct_resp.text}"

    # Clear any prior marks for a deterministic mark assertion.
    reset_marks_resp = requests.post(
        f"{website_url}/Prod/resetmarks",
        headers={"x-api-key": api_key},
        timeout=30,
    )
    assert reset_marks_resp.status_code == 200

    # 3. Verify direct API Gateway WebSocket AND CloudFront /ws WebSocket proxy.
    direct_sub, _ = asyncio.run(
        _ws_command(direct_ws_url, {"action": "subscribe", "apiKey": api_key, "game": _GAME}, timeout_seconds=30)
    )
    assert direct_sub["status"] == "SUBSCRIBED"

    cf_sub, _ = asyncio.run(
        _ws_command(cf_ws_url, {"action": "subscribe", "apiKey": api_key, "game": _GAME}, timeout_seconds=30)
    )
    assert cf_sub["status"] == "SUBSCRIBED"

    # 4. Reset any prior state & list tasks over CloudFront WebSocket.
    reset_all, _ = asyncio.run(
        _ws_command(cf_ws_url, {"action": "reset-all", "apiKey": api_key, "game": _GAME}, timeout_seconds=120)
    )
    assert reset_all["status"] == "RESET_ALL"

    task_list, _ = asyncio.run(
        _ws_command(cf_ws_url, {"action": "accessible-list", "apiKey": api_key, "game": _GAME}, timeout_seconds=60)
    )
    assert task_list["status"] == "TASK_LIST"
    task_ids = [t["task_id"] for t in task_list.get("tasks", [])]
    assert "001_sqs_queue_basic" in task_ids
    assert "101_cloudwatch_alarms_beginner" in task_ids
    assert "104_secretsmanager_beginner" in task_ids

    # 5. Turn 1: talk -> setup + ready (skip answer) -> OK at check with rendered instructions.
    turn1, running1 = asyncio.run(
        _ws_command(
            cf_ws_url,
            {"action": "talk", "apiKey": api_key, "game": _GAME, "npc": "warrior"},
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
        Key={"email": _TEST_EMAIL, "gameTask": f"{_GAME}#{task_id}"}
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
                {"action": "talk", "apiKey": api_key, "game": _GAME, "npc": "warrior"},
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
            KeyConditionExpression=boto3.dynamodb.conditions.Key("User").eq(_TEST_EMAIL),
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
                {"action": "talk", "apiKey": api_key, "game": _GAME, "npc": "warrior"},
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
            Key={"User": _TEST_EMAIL, "Test": expected_test_key}
        ).get("Item")
        assert passed_item is not None, f"PassedTestTable missing {expected_test_key}"
        assert int(passed_item["Marks"]) > 0

        # Verify Warrior's C# REST endpoint GET /Prod/getpassedtest returns the earned stateful mark.
        marks_resp = requests.get(
            f"{website_url}/Prod/getpassedtest",
            headers={"x-api-key": api_key},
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
            headers={"x-api-key": api_key},
            timeout=30,
        )
        asyncio.run(
            _ws_command(cf_ws_url, {"action": "reset-all", "apiKey": api_key, "game": _GAME}, timeout_seconds=120)
        )

    assert _list_account_b_game_stacks(acct_b) == []


def test_live_multi_backend_and_source_toggles():
    if not _SECRET_HASH:
        pytest.skip("STATEFUL_SECRET_HASH is required to test admin backend/source toggles")

    outputs = _get_stack_outputs(_STACK_NAME, _REGION)
    website_url = outputs["WebsiteUrl"].rstrip("/")
    cf_ws_url = f"wss://{outputs['WebAppDomain']}/ws"
    admin_url = outputs["AdminGraderConfigEndpoint"]
    keygen_url = outputs["KeygenApiEndpoint"]
    source_bucket = outputs["GameSourceBucketName"]
    admin_headers = {"x-admin-secret": _SECRET_HASH, "Content-Type": "application/json"}

    # Ensure we have a valid API key for _TEST_EMAIL
    if _API_KEY:
        api_key = _API_KEY
    else:
        kg = requests.get(keygen_url, params={"hash": _SECRET_HASH, "email": _TEST_EMAIL}, timeout=30)
        assert kg.status_code == 200
        api_key = kg.text.strip().strip('"')

    # 1. Wrong admin secret must be rejected (403)
    bad = requests.get(admin_url, headers={"x-admin-secret": "wrong-secret"}, timeout=30)
    assert bad.status_code == 403

    def _admin_post(payload: Dict[str, Any]) -> Dict[str, Any]:
        r = requests.post(admin_url, headers=admin_headers, json=payload, timeout=30)
        assert r.status_code == 200, f"Admin POST failed: {r.status_code} {r.text}"
        return r.json()

    try:
        # 2. Configure both backends enabled + game01 enabled + game02 restricted by allowedEmails
        _admin_post({"kind": "BACKEND", "id": "csharp", "enabled": True})
        _admin_post({"kind": "BACKEND", "id": "python", "enabled": True})
        _admin_post(
            {
                "kind": "PYTHON_SOURCE",
                "id": "game01",
                "enabled": True,
                "source": f"s3://{source_bucket}/sources/game01.zip",
                "label": "AWS Fundamentals (game01)",
                "order": 10,
                "startsAt": "",
                "endsAt": "",
                "allowedEmails": [],
            }
        )
        _admin_post(
            {
                "kind": "PYTHON_SOURCE",
                "id": "game02",
                "enabled": True,
                "source": f"s3://{source_bucket}/sources/game02.zip",
                "label": "Restricted Pack (game02)",
                "order": 20,
                "startsAt": "2020-01-01T00:00:00Z",
                "endsAt": "2035-01-01T00:00:00Z",
                "allowedEmails": ["someone-else@example.com"],
            }
        )

        # Student /Prod/grader-options sees both csharp & python, includes game01 (not restricted game02), no s3://
        opt_resp = requests.get(
            f"{website_url}/Prod/grader-options",
            headers={"x-api-key": api_key},
            timeout=30,
        )
        assert opt_resp.status_code == 200, f"/grader-options failed: {opt_resp.status_code} {opt_resp.text}"
        opts = opt_resp.json()
        assert "s3://" not in opt_resp.text
        assert [b["id"] for b in opts["backends"]] == ["csharp", "python"]
        py_sources = [s["id"] for s in opts["backends"][1]["sources"]]
        assert "game01" in py_sources
        assert "game02" not in py_sources

        # 3. Independently disable C# -> C# /Prod/game returns 403 while Python WS still works
        _admin_post({"kind": "BACKEND", "id": "csharp", "enabled": False})
        cs_disabled = requests.get(
            f"{website_url}/Prod/game",
            headers={"x-api-key": api_key},
            timeout=30,
        )
        assert cs_disabled.status_code == 403, f"Expected 403 when C# disabled, got {cs_disabled.status_code} {cs_disabled.text}"
        assert "disabled" in cs_disabled.text.lower()

        py_list, _ = asyncio.run(
            _ws_command(cf_ws_url, {"action": "accessible-list", "apiKey": api_key, "game": "game01"}, timeout_seconds=60)
        )
        assert py_list["status"] == "TASK_LIST"

        # 4. Re-enable C# -> /Prod/game returns 200 again
        _admin_post({"kind": "BACKEND", "id": "csharp", "enabled": True})
        cs_ok = requests.get(
            f"{website_url}/Prod/game",
            headers={"x-api-key": api_key},
            timeout=30,
        )
        assert cs_ok.status_code == 200, f"Expected 200 when C# re-enabled, got {cs_ok.status_code} {cs_ok.text}"

        # 5. Independently disable game01 -> WS talk blocked (ERROR), but reset-all still succeeds for cleanup
        _admin_post({"kind": "PYTHON_SOURCE", "id": "game01", "enabled": False})
        talk_blocked, _ = asyncio.run(
            _ws_command(cf_ws_url, {"action": "talk", "apiKey": api_key, "game": "game01", "npc": "warrior"}, timeout_seconds=30)
        )
        assert talk_blocked["status"] == "ERROR"
        assert "disabled" in talk_blocked["message"].lower()

        reset_ok, _ = asyncio.run(
            _ws_command(cf_ws_url, {"action": "reset-all", "apiKey": api_key, "game": "game01"}, timeout_seconds=60)
        )
        assert reset_ok["status"] == "RESET_ALL"

        # 6. Allow _TEST_EMAIL on game02 -> appears in /Prod/grader-options and works on WS accessible-list
        _admin_post({"kind": "PYTHON_SOURCE", "id": "game02", "allowedEmails": [_TEST_EMAIL]})
        opt2 = requests.get(f"{website_url}/Prod/grader-options", headers={"x-api-key": api_key}, timeout=30).json()
        py2 = next(b for b in opt2["backends"] if b["id"] == "python")
        py2_sources = [s["id"] for s in py2["sources"]]
        assert "game02" in py2_sources
        assert "game01" not in py2_sources

        # 7. Independently disable Python master toggle -> /grader-options shows only csharp & WS talk blocked
        _admin_post({"kind": "BACKEND", "id": "python", "enabled": False})
        opt3 = requests.get(f"{website_url}/Prod/grader-options", headers={"x-api-key": api_key}, timeout=30).json()
        assert [b["id"] for b in opt3["backends"]] == ["csharp"]
        py_blocked, _ = asyncio.run(
            _ws_command(cf_ws_url, {"action": "talk", "apiKey": api_key, "game": "game02", "npc": "warrior"}, timeout_seconds=30)
        )
        assert py_blocked["status"] == "ERROR"
        assert "disabled" in py_blocked["message"].lower()
    finally:
        # Restore both backends enabled and game01 enabled cleanly
        _admin_post({"kind": "BACKEND", "id": "csharp", "enabled": True})
        _admin_post({"kind": "BACKEND", "id": "python", "enabled": True})
        _admin_post({"kind": "PYTHON_SOURCE", "id": "game01", "enabled": True})
        _admin_post({"kind": "PYTHON_SOURCE", "id": "game02", "enabled": False, "allowedEmails": []})
