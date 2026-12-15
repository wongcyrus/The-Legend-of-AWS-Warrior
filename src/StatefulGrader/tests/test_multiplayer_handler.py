"""Unit tests for multiplayer_handler control plane."""
from __future__ import annotations

import base64
from datetime import datetime, timezone
import hashlib
import hmac
import json
from pathlib import Path
import subprocess
import sys
from typing import Any, Dict

from botocore.exceptions import ClientError

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from multiplayer_handler.app import derive_player_id, handle_event, is_within_active_hours, normalize_ws_url


class FakeTable:
    def __init__(self, initial: Dict[str, Dict[str, Any]] | None = None, key_name: str = "roomId"):
        self.key_name = key_name
        self.items: Dict[str, Dict[str, Any]] = dict(initial or {})

    def get_item(self, Key: Dict[str, Any]) -> Dict[str, Any]:
        k = Key[self.key_name]
        item = self.items.get(k)
        return {"Item": dict(item)} if item is not None else {}

    def put_item(self, Item: Dict[str, Any]) -> Dict[str, Any]:
        self.items[Item[self.key_name]] = dict(Item)
        return {}

    def scan(self, **kwargs) -> Dict[str, Any]:
        return {"Items": [dict(v) for v in self.items.values()]}

    def update_item(
        self,
        Key: Dict[str, Any],
        UpdateExpression: str,
        ConditionExpression: str | None = None,
        ExpressionAttributeValues: Dict[str, Any] | None = None,
    ) -> Dict[str, Any]:
        k = Key[self.key_name]
        existing = dict(self.items.get(k) or {self.key_name: k})
        vals = ExpressionAttributeValues or {}
        if ConditionExpression and "creatingLockUntil" in ConditionExpression:
            cur_lock = existing.get("creatingLockUntil")
            now_val = vals.get(":nowSec", 0)
            if cur_lock is not None and int(cur_lock) >= int(now_val):
                raise ClientError(
                    {"Error": {"Code": "ConditionalCheckFailedException", "Message": "Locked"}},
                    "UpdateItem",
                )
        if UpdateExpression.startswith("REMOVE "):
            field = UpdateExpression.split(" ", 1)[1].strip()
            existing.pop(field, None)
        else:
            if ":lockUntil" in vals:
                existing["creatingLockUntil"] = vals[":lockUntil"]
            if ":ep" in vals:
                existing["endpoint"] = vals[":ep"]
            if ":nowSec" in vals:
                existing["updatedAt"] = vals[":nowSec"]
            if ":ttl" in vals:
                existing["expiresAt"] = vals[":ttl"]
        self.items[k] = existing
        return {}


class FakeDdb:
    def __init__(
        self,
        lookup_items: Dict[str, Dict[str, Any]] | None = None,
        room_items: Dict[str, Dict[str, Any]] | None = None,
        session_items: Dict[str, Dict[str, Any]] | None = None,
    ):
        self.lookup = FakeTable(lookup_items, key_name="ApiKey")
        self.rooms = FakeTable(room_items, key_name="roomId")
        self.sessions = FakeTable(session_items, key_name="scope_key")

    def Table(self, name: str) -> FakeTable:
        if "Lookup" in name:
            return self.lookup
        if "Session" in name or "Throttle" in name:
            return self.sessions
        return self.rooms


class FakeMicrovmClient:
    def __init__(self):
        self.vms: Dict[str, Dict[str, Any]] = {}
        self.run_calls: list[dict] = []
        self.resume_calls: list[str] = []
        self.terminate_calls: list[str] = []
        self.token_calls: list[dict] = []
        self._seq = 0

    def run_microvm(self, **kwargs) -> Dict[str, Any]:
        self._seq += 1
        vm_id = f"mvm-{self._seq}"
        vm = {
            "microvmId": vm_id,
            "state": "RUNNING",
            "endpoint": f"https://{vm_id}.microvms.us-east-1.amazonaws.com",
        }
        self.vms[vm_id] = vm
        self.run_calls.append(kwargs)
        return dict(vm)

    def get_microvm(self, microvmIdentifier: str) -> Dict[str, Any]:
        vm = self.vms.get(microvmIdentifier)
        if not vm:
            raise ClientError(
                {"Error": {"Code": "ResourceNotFoundException", "Message": "Not found"}},
                "GetMicrovm",
            )
        return dict(vm)

    def list_microvms(self, **kwargs) -> Dict[str, Any]:
        return {"items": [dict(v) for v in self.vms.values()]}

    def terminate_microvm(self, microvmIdentifier: str) -> Dict[str, Any]:
        self.terminate_calls.append(microvmIdentifier)
        if microvmIdentifier in self.vms:
            self.vms[microvmIdentifier]["state"] = "TERMINATED"
        return {}

    def resume_microvm(self, microvmIdentifier: str) -> Dict[str, Any]:
        self.resume_calls.append(microvmIdentifier)
        if microvmIdentifier in self.vms:
            self.vms[microvmIdentifier]["state"] = "RUNNING"
        return {}

    def create_microvm_auth_token(self, **kwargs) -> Dict[str, Any]:
        self.token_calls.append(kwargs)
        return {"authToken": {"X-aws-proxy-auth": "jwe-proxy-token-secret-xyz"}}


def _set_mp_env(monkeypatch, *, exam: str = "false", enabled: str = "true") -> None:
    monkeypatch.setenv("EXAM_MODE", exam)
    monkeypatch.setenv("MP_ENABLED", enabled)
    monkeypatch.setenv("ApiKeyLookupTable", "ApiKeyLookupTable")
    monkeypatch.setenv("MP_ROOM_TABLE", "MultiplayerRoomTable")
    monkeypatch.setenv("MP_MICROVM_IMAGE_ARN", "arn:aws:lambda:us-east-1:111111111111:microvm-image:test-mp")
    monkeypatch.setenv("MP_MICROVM_IMAGE_VERSION", "1")
    monkeypatch.setenv("MP_MICROVM_EXEC_ROLE_ARN", "arn:aws:iam::111111111111:role/MpExecRole")
    monkeypatch.setenv("MP_RUNTIME_LOG_GROUP", "/aws/lambda/microvms/test-mp")


def test_mp_disabled_or_exam_mode_returns_403(monkeypatch):
    _set_mp_env(monkeypatch, exam="true", enabled="true")
    res = handle_event(
        {"httpMethod": "POST", "path": "/Prod/mp/join", "headers": {"x-api-key": "k1"}, "body": "{}"},
        dynamodb=FakeDdb({"k1": {"ApiKey": "k1", "Email": "stu@example.com"}}),
        microvm_client=FakeMicrovmClient(),
    )
    assert res["statusCode"] == 403

    _set_mp_env(monkeypatch, exam="false", enabled="false")
    res2 = handle_event(
        {"httpMethod": "POST", "path": "/Prod/mp/join", "headers": {"x-api-key": "k1"}, "body": "{}"},
        dynamodb=FakeDdb({"k1": {"ApiKey": "k1", "Email": "stu@example.com"}}),
        microvm_client=FakeMicrovmClient(),
    )
    assert res2["statusCode"] == 403


def test_mp_invalid_api_key_returns_401(monkeypatch):
    _set_mp_env(monkeypatch)
    res = handle_event(
        {"httpMethod": "POST", "path": "/Prod/mp/join", "headers": {"x-api-key": "bad-key"}, "body": "{}"},
        dynamodb=FakeDdb({}),
        microvm_client=FakeMicrovmClient(),
    )
    assert res["statusCode"] == 401


def test_mp_join_launches_microvm_reuses_and_resumes_without_leaking_pii(monkeypatch):
    _set_mp_env(monkeypatch)
    student_email = "Secret.Student@Example.edu"
    ddb = FakeDdb({"key-123": {"ApiKey": "key-123", "Email": student_email}})
    vm = FakeMicrovmClient()
    clock = [1_800_000_000.0]

    # 1. Fresh launch for default room.
    res1 = handle_event(
        {
            "httpMethod": "POST",
            "path": "/Prod/mp/join",
            "headers": {"x-api-key": "key-123"},
            "body": json.dumps({"roomId": "Room One!!", "displayName": "<script>Alice</script>"}),
        },
        dynamodb=ddb,
        microvm_client=vm,
        now_fn=lambda: clock[0],
        sleep_fn=lambda _: None,
    )
    assert res1["statusCode"] == 200
    body1 = json.loads(res1["body"])
    assert body1["roomId"] == "cloudlands"
    assert body1["displayName"] == "scriptAlice/script"
    assert body1["playerId"] == derive_player_id(student_email)
    assert student_email.lower() not in res1["body"].lower()
    assert "roomSecret" not in res1["body"]
    assert body1["wsUrl"] == "wss://mvm-1.microvms.us-east-1.amazonaws.com/mp"
    assert body1["protocols"] == [
        "lambda-microvms",
        "lambda-microvms.authentication.jwe-proxy-token-secret-xyz",
        "lambda-microvms.port.8080",
    ]
    assert len(vm.run_calls) == 1
    run_payload = json.loads(vm.run_calls[0]["runHookPayload"])
    assert run_payload["roomId"] == "cloudlands"
    room_secret = run_payload["roomSecret"]

    # Verify Python-signed joinTicket passes Node auth.mjs verifyJoinTicket directly.
    auth_mjs = Path(__file__).resolve().parents[2] / "MultiplayerServer" / "auth.mjs"
    verify_out = subprocess.run(
        [
            "node",
            "-e",
            f'import {{ verifyJoinTicket }} from {json.dumps(auth_mjs.as_uri())}; '
            'const v = verifyJoinTicket(process.argv[1], process.argv[2], 1800000010, "cloudlands"); '
            'if (!v || v.playerId !== process.argv[3]) process.exit(2);',
            body1["joinTicket"],
            room_secret,
            body1["playerId"],
        ],
        capture_output=True,
        text=True,
    )
    assert verify_out.returncode == 0, verify_out.stderr

    # 2. Second join reuses RUNNING MicroVM.
    res2 = handle_event(
        {
            "httpMethod": "POST",
            "path": "/Prod/mp/join",
            "headers": {"x-api-key": "key-123"},
            "body": json.dumps({"roomId": "cloudlands", "displayName": "Bob"}),
        },
        dynamodb=ddb,
        microvm_client=vm,
        now_fn=lambda: clock[0] + 10,
        sleep_fn=lambda _: None,
    )
    assert res2["statusCode"] == 200
    assert len(vm.run_calls) == 1
    assert json.loads(res2["body"])["microvmId"] == "mvm-1"

    # 3. Suspended MicroVM triggers resume_microvm and reuses roomSecret.
    vm.vms["mvm-1"]["state"] = "SUSPENDED"
    res3 = handle_event(
        {
            "httpMethod": "POST",
            "path": "/Prod/mp/join",
            "headers": {"x-api-key": "key-123"},
            "body": json.dumps({"roomId": "cloudlands"}),
        },
        dynamodb=ddb,
        microvm_client=vm,
        now_fn=lambda: clock[0] + 20,
        sleep_fn=lambda _: None,
    )
    assert res3["statusCode"] == 200
    assert vm.resume_calls == ["mvm-1"]
    assert len(vm.run_calls) == 1

    # 4. Terminated MicroVM launches fresh mvm-2.
    vm.vms["mvm-1"]["state"] = "TERMINATED"
    res4 = handle_event(
        {
            "httpMethod": "POST",
            "path": "/Prod/mp/join",
            "headers": {"x-api-key": "key-123"},
            "body": json.dumps({"roomId": "cloudlands"}),
        },
        dynamodb=ddb,
        microvm_client=vm,
        now_fn=lambda: clock[0] + 30,
        sleep_fn=lambda _: None,
    )
    assert res4["statusCode"] == 200
    assert json.loads(res4["body"])["microvmId"] == "mvm-2"
    assert len(vm.run_calls) == 2

    # 5. GET /mp/status returns sanitized room state without secrets or tokens.
    status_res = handle_event(
        {
            "httpMethod": "GET",
            "path": "/Prod/mp/status",
            "headers": {"x-api-key": "key-123"},
            "queryStringParameters": {"roomId": "cloudlands"},
        },
        dynamodb=ddb,
        microvm_client=vm,
    )
    assert status_res["statusCode"] == 200
    status_body = json.loads(status_res["body"])
    assert status_body == {
        "enabled": True,
        "standalone": False,
        "open": True,
        "notice": "",
        "activeHours": "",
        "roomId": "cloudlands",
        "defaultRoom": "cloudlands",
        "allowedRooms": ["cloudlands"],
        "roomSelectionMode": "locked",
        "maxActiveMicrovms": 1,
        "state": "RUNNING",
        "active": True,
        "rooms": [{"roomId": "cloudlands", "state": "RUNNING", "active": True}],
    }


def test_mp_concurrent_lock_waits_for_existing_launch(monkeypatch):
    _set_mp_env(monkeypatch)
    clock = [1_800_000_000.0]
    ddb = FakeDdb(
        {"key-1": {"ApiKey": "key-1", "Email": "peer@example.com"}},
        {"cloudlands": {"roomId": "cloudlands", "creatingLockUntil": int(clock[0]) + 25}},
    )
    vm = FakeMicrovmClient()
    vm.vms["mvm-peer"] = {
        "microvmId": "mvm-peer",
        "state": "RUNNING",
        "endpoint": "https://mvm-peer.microvms.us-east-1.amazonaws.com",
    }
    sleeps = [0]

    def fake_sleep(sec: float) -> None:
        sleeps[0] += 1
        clock[0] += sec
        if sleeps[0] == 2:
            ddb.rooms.put_item(
                {
                    "roomId": "cloudlands",
                    "microvmId": "mvm-peer",
                    "endpoint": "https://mvm-peer.microvms.us-east-1.amazonaws.com",
                    "roomSecret": "shared-secret",
                }
            )

    res = handle_event(
        {"httpMethod": "POST", "path": "/Prod/mp/join", "headers": {"x-api-key": "key-1"}, "body": "{}"},
        dynamodb=ddb,
        microvm_client=vm,
        now_fn=lambda: clock[0],
        sleep_fn=fake_sleep,
    )
    assert res["statusCode"] == 200
    assert json.loads(res["body"])["microvmId"] == "mvm-peer"
    assert len(vm.run_calls) == 0


def test_normalize_ws_url():
    assert normalize_ws_url("https://abc.microvms.us-east-1.amazonaws.com") == "wss://abc.microvms.us-east-1.amazonaws.com/mp"
    assert normalize_ws_url("abc.microvms.us-east-1.amazonaws.com/") == "wss://abc.microvms.us-east-1.amazonaws.com/mp"
    assert normalize_ws_url("") == ""


def test_mp_room_governance_locked_picker_and_capacity_cap(monkeypatch):
    _set_mp_env(monkeypatch)
    monkeypatch.setenv("MP_ALLOWED_ROOMS", "cloudlands")
    ddb = FakeDdb({"k1": {"ApiKey": "k1", "Email": "stu1@example.com"}})
    vm = FakeMicrovmClient()

    # Locked mode coerces unapproved roomId back to cloudlands.
    locked_res = handle_event(
        {
            "httpMethod": "POST",
            "path": "/Prod/mp/join",
            "headers": {"x-api-key": "k1"},
            "body": json.dumps({"roomId": "secret-room"}),
        },
        dynamodb=ddb,
        microvm_client=vm,
        now_fn=lambda: 1_800_000_000.0,
        sleep_fn=lambda _: None,
    )
    assert locked_res["statusCode"] == 200
    locked_body = json.loads(locked_res["body"])
    assert locked_body["roomId"] == "cloudlands"
    assert locked_body["roomCoerced"] is True
    assert locked_body["roomSelectionMode"] == "locked"
    assert locked_body["allowedRooms"] == ["cloudlands"]

    # Picker mode lists approved rooms and enforces MP_MAX_ACTIVE_MICROVMS (ignoring TERMINATED VMs).
    monkeypatch.setenv("MP_ALLOWED_ROOMS", "cloudlands,section-a,section-b")
    monkeypatch.setenv("MP_MAX_ACTIVE_MICROVMS", "2")
    ddb2 = FakeDdb({"k1": {"ApiKey": "k1", "Email": "stu1@example.com"}})
    vm2 = FakeMicrovmClient()

    join_a = handle_event(
        {
            "httpMethod": "POST",
            "path": "/Prod/mp/join",
            "headers": {"x-api-key": "k1"},
            "body": json.dumps({"roomId": "section-a"}),
        },
        dynamodb=ddb2,
        microvm_client=vm2,
        now_fn=lambda: 1_800_000_000.0,
        sleep_fn=lambda _: None,
    )
    assert join_a["statusCode"] == 200
    body_a = json.loads(join_a["body"])
    assert body_a["roomId"] == "section-a"
    assert body_a["roomCoerced"] is False
    assert body_a["roomSelectionMode"] == "picker"
    assert body_a["allowedRooms"] == ["cloudlands", "section-a", "section-b"]

    status_res = handle_event(
        {
            "httpMethod": "GET",
            "path": "/Prod/mp/status",
            "headers": {"x-api-key": "k1"},
            "queryStringParameters": {"roomId": "section-a"},
        },
        dynamodb=ddb2,
        microvm_client=vm2,
    )
    assert status_res["statusCode"] == 200
    status_body = json.loads(status_res["body"])
    assert status_body["rooms"] == [
        {"roomId": "cloudlands", "state": "NONE", "active": False},
        {"roomId": "section-a", "state": "RUNNING", "active": True},
        {"roomId": "section-b", "state": "NONE", "active": False},
    ]

    # Join second room succeeds up to cap=2.
    join_b = handle_event(
        {
            "httpMethod": "POST",
            "path": "/Prod/mp/join",
            "headers": {"x-api-key": "k1"},
            "body": json.dumps({"roomId": "section-b"}),
        },
        dynamodb=ddb2,
        microvm_client=vm2,
        now_fn=lambda: 1_800_000_010.0,
        sleep_fn=lambda _: None,
    )
    assert join_b["statusCode"] == 200

    # Joining a third distinct room exceeds active cap=2 -> 429.
    join_c = handle_event(
        {
            "httpMethod": "POST",
            "path": "/Prod/mp/join",
            "headers": {"x-api-key": "k1"},
            "body": json.dumps({"roomId": "cloudlands"}),
        },
        dynamodb=ddb2,
        microvm_client=vm2,
        now_fn=lambda: 1_800_000_020.0,
        sleep_fn=lambda _: None,
    )
    assert join_c["statusCode"] == 429
    assert json.loads(join_c["body"])["maxActiveMicrovms"] == 2

    # Terminated VMs do not count toward active cap.
    vm2.vms["mvm-1"]["state"] = "TERMINATED"
    join_c2 = handle_event(
        {
            "httpMethod": "POST",
            "path": "/Prod/mp/join",
            "headers": {"x-api-key": "k1"},
            "body": json.dumps({"roomId": "cloudlands"}),
        },
        dynamodb=ddb2,
        microvm_client=vm2,
        now_fn=lambda: 1_800_000_030.0,
        sleep_fn=lambda _: None,
    )
    assert join_c2["statusCode"] == 200


def test_mp_custom_idle_duration_active_hours_and_sweep(monkeypatch):
    _set_mp_env(monkeypatch)
    monkeypatch.setenv("MP_MAX_IDLE_SECONDS", "120")
    monkeypatch.setenv("MP_SUSPENDED_SECONDS", "300")
    monkeypatch.setenv("MP_MAX_DURATION_SECONDS", "7200")
    monkeypatch.setenv("MP_ACTIVE_HOURS", "08:00-22:00+08:00")

    open_ts = datetime(2026, 12, 15, 2, 0, tzinfo=timezone.utc).timestamp()  # 10:00 +08:00
    closed_ts = datetime(2026, 12, 15, 15, 0, tzinfo=timezone.utc).timestamp()  # 23:00 +08:00

    ddb = FakeDdb({"k1": {"ApiKey": "k1", "Email": "stu@example.com"}})
    vm = FakeMicrovmClient()

    res_open = handle_event(
        {"httpMethod": "POST", "path": "/Prod/mp/join", "headers": {"x-api-key": "k1"}, "body": "{}"},
        dynamodb=ddb,
        microvm_client=vm,
        now_fn=lambda: open_ts,
        sleep_fn=lambda _: None,
    )
    assert res_open["statusCode"] == 200
    assert vm.run_calls[0]["idlePolicy"] == {
        "autoResumeEnabled": True,
        "maxIdleDurationSeconds": 120,
        "suspendedDurationSeconds": 300,
    }
    assert vm.run_calls[0]["maximumDurationInSeconds"] == 7200

    # Sweep inside active hours skips without forceTerminate.
    sweep_skip = handle_event(
        {"action": "mp_sweep"},
        dynamodb=ddb,
        microvm_client=vm,
        now_fn=lambda: open_ts,
    )
    assert sweep_skip["skipped"] is True
    assert sweep_skip["swept"] == 0

    # Join outside active hours returns 403 closed; status stays 200 with open=False.
    res_closed = handle_event(
        {"httpMethod": "POST", "path": "/Prod/mp/join", "headers": {"x-api-key": "k1"}, "body": "{}"},
        dynamodb=ddb,
        microvm_client=vm,
        now_fn=lambda: closed_ts,
    )
    assert res_closed["statusCode"] == 403
    closed_body = json.loads(res_closed["body"])
    assert closed_body["closed"] is True
    assert "08:00-22:00 UTC+08:00" in closed_body["error"]

    status_closed = handle_event(
        {"httpMethod": "GET", "path": "/Prod/mp/status", "headers": {"x-api-key": "k1"}},
        dynamodb=ddb,
        microvm_client=vm,
        now_fn=lambda: closed_ts,
    )
    assert status_closed["statusCode"] == 200
    assert json.loads(status_closed["body"])["open"] is False

    # Sweep outside hours terminates active MicroVMs.
    sweep_close = handle_event(
        {"source": "aws.events"},
        dynamodb=ddb,
        microvm_client=vm,
        now_fn=lambda: closed_ts,
    )
    assert sweep_close == {"swept": 1, "terminated": ["mvm-1"]}
    assert vm.vms["mvm-1"]["state"] == "TERMINATED"

    # Overnight window 22:00-06:00Z checks midnight wrap cleanly.
    ts_23z = datetime(2026, 12, 15, 23, 0, tzinfo=timezone.utc).timestamp()
    ts_12z = datetime(2026, 12, 15, 12, 0, tzinfo=timezone.utc).timestamp()
    assert is_within_active_hours("22:00-06:00Z", ts_23z) == (True, "22:00-06:00 UTC")
    assert is_within_active_hours("22:00-06:00Z", ts_12z) == (False, "22:00-06:00 UTC")


def test_mp_runtime_kill_switch_overrides_and_manage_multiplayer_cli(monkeypatch):
    from scripts.manage_multiplayer import (
        estimate_hourly_rate_usd,
        get_status,
        set_disabled,
        set_enabled,
    )

    _set_mp_env(monkeypatch)
    monkeypatch.setenv("MP_ALLOWED_ROOMS", "cloudlands")
    monkeypatch.setenv("MP_MAX_ACTIVE_MICROVMS", "1")
    ddb = FakeDdb({"k1": {"ApiKey": "k1", "Email": "stu@example.com"}})
    vm = FakeMicrovmClient()

    class FakeLambdaClient:
        def __init__(self):
            self.invocations = []

        def invoke(self, FunctionName: str, Payload: bytes) -> Dict[str, Any]:
            event = json.loads(Payload.decode("utf-8"))
            self.invocations.append((FunctionName, event))
            out = handle_event(event, dynamodb=ddb, microvm_client=vm, now_fn=lambda: 1_800_000_050.0)

            class _Body:
                def __init__(self, data):
                    self._data = data

                def read(self):
                    return json.dumps(self._data).encode("utf-8")

            return {"Payload": _Body(out)}

    lam = FakeLambdaClient()

    # Start one live room first so roomSecret exists in room table.
    j0 = handle_event(
        {"httpMethod": "POST", "path": "/Prod/mp/join", "headers": {"x-api-key": "k1"}, "body": "{}"},
        dynamodb=ddb,
        microvm_client=vm,
        now_fn=lambda: 1_800_000_000.0,
        sleep_fn=lambda _: None,
    )
    assert j0["statusCode"] == 200

    # Admin kill-switch writes __config__ enabled=False and sweeps running VMs.
    dis = set_disabled(
        room_table=ddb.rooms,
        notice="Maintenance pause; play solo.",
        sweep=True,
        lambda_client=lam,
        function_name="mp-fn",
        now_fn=lambda: 1_800_000_010.0,
    )
    assert dis["sweep"] == {"swept": 1, "terminated": ["mvm-1"]}
    assert vm.vms["mvm-1"]["state"] == "TERMINATED"

    # Both /mp/status and /mp/join immediately reflect admin standalone mode without redeploy.
    st_dis = handle_event(
        {"httpMethod": "GET", "path": "/Prod/mp/status", "headers": {"x-api-key": "k1"}},
        dynamodb=ddb,
        microvm_client=vm,
    )
    assert st_dis["statusCode"] == 200
    st_body = json.loads(st_dis["body"])
    assert st_body["enabled"] is False
    assert st_body["standalone"] is True
    assert st_body["notice"] == "Maintenance pause; play solo."

    j_dis = handle_event(
        {"httpMethod": "POST", "path": "/Prod/mp/join", "headers": {"x-api-key": "k1"}, "body": "{}"},
        dynamodb=ddb,
        microvm_client=vm,
    )
    assert j_dis["statusCode"] == 403
    j_dis_body = json.loads(j_dis["body"])
    assert j_dis_body["disabledByAdmin"] is True
    assert j_dis_body["standalone"] is True

    # Re-enable with runtime allowedRooms/maxActiveMicrovms override (overrides env vars).
    set_enabled(
        room_table=ddb.rooms,
        rooms="cloudlands,section-a",
        max_vms=2,
        notice="",
        now_fn=lambda: 1_800_000_020.0,
    )
    j_en = handle_event(
        {
            "httpMethod": "POST",
            "path": "/Prod/mp/join",
            "headers": {"x-api-key": "k1"},
            "body": json.dumps({"roomId": "section-a"}),
        },
        dynamodb=ddb,
        microvm_client=vm,
        now_fn=lambda: 1_800_000_030.0,
        sleep_fn=lambda _: None,
    )
    assert j_en["statusCode"] == 200
    j_en_body = json.loads(j_en["body"])
    assert j_en_body["roomId"] == "section-a"
    assert j_en_body["roomSelectionMode"] == "picker"

    # CLI get_status redacts roomSecret completely and reports active count + hourly cost.
    cli_status = get_status(
        room_table=ddb.rooms,
        microvm_client=vm,
        image_arn="arn:test",
        min_memory_mib=1024,
    )
    assert cli_status["effectiveEnabled"] is True
    assert cli_status["activeMicrovmCount"] == 1
    assert cli_status["estimatedHourlyBaselineUsd"] == 0.063
    assert estimate_hourly_rate_usd(512) == 0.0315
    assert "roomSecret" not in json.dumps(cli_status)

    # Verify CLI argparse accepts flags after OR before subcommand cleanly.
    import scripts.manage_multiplayer as cli_mod

    monkeypatch.setattr(cli_mod.boto3, "resource", lambda *a, **kw: ddb)
    monkeypatch.setattr(cli_mod.boto3, "client", lambda svc, **kw: lam if svc == "lambda" else vm)
    assert cli_mod.main(["disable", "--table", "t", "--function", "f", "--notice", "CLI off"]) == 0
    assert ddb.rooms.get_item(Key={"roomId": "__config__"})["Item"]["enabled"] is False
    assert cli_mod.main(["--table", "t", "--image-arn", "arn:test", "enable", "--clear-overrides"]) == 0
    assert ddb.rooms.get_item(Key={"roomId": "__config__"})["Item"]["enabled"] is True


def test_mp_join_single_session_id_conflict_and_takeover(monkeypatch):
    _set_mp_env(monkeypatch)
    monkeypatch.setenv("GAME_SESSION_TABLE", "WebSocketThrottleTable")
    ddb = FakeDdb(
        {"k1": {"ApiKey": "k1", "Email": "Stu1@example.com"}},
        session_items={
            "GAME_SESSION#stu1@example.com": {"scope_key": "GAME_SESSION#stu1@example.com", "sessionId": "active-sid-1111"}
        },
    )
    vm = FakeMicrovmClient()

    # Different sessionId without takeOver=True -> 409 sessionReplaced
    conflict = handle_event(
        {
            "httpMethod": "POST",
            "path": "/Prod/mp/join",
            "headers": {"x-api-key": "k1"},
            "body": json.dumps({"roomId": "cloudlands", "sessionId": "other-sid-2222"}),
        },
        dynamodb=ddb,
        microvm_client=vm,
        now_fn=lambda: 1_800_000_000.0,
        sleep_fn=lambda _: None,
    )
    assert conflict["statusCode"] == 409
    assert json.loads(conflict["body"])["sessionReplaced"] is True
    assert len(vm.run_calls) == 0

    # takeOver=True claims session and launches/joins room
    takeover = handle_event(
        {
            "httpMethod": "POST",
            "path": "/Prod/mp/join",
            "headers": {"x-api-key": "k1"},
            "body": json.dumps({"roomId": "cloudlands", "sessionId": "other-sid-2222", "takeOver": True}),
        },
        dynamodb=ddb,
        microvm_client=vm,
        now_fn=lambda: 1_800_000_010.0,
        sleep_fn=lambda _: None,
    )
    assert takeover["statusCode"] == 200
    assert ddb.sessions.get_item(Key={"scope_key": "GAME_SESSION#stu1@example.com"})["Item"]["sessionId"] == "other-sid-2222"

    # Matching sessionId reconnect succeeds cleanly
    rejoin = handle_event(
        {
            "httpMethod": "POST",
            "path": "/Prod/mp/join",
            "headers": {"x-api-key": "k1"},
            "body": json.dumps({"roomId": "cloudlands", "sessionId": "other-sid-2222"}),
        },
        dynamodb=ddb,
        microvm_client=vm,
        now_fn=lambda: 1_800_000_020.0,
        sleep_fn=lambda _: None,
    )
    assert rejoin["statusCode"] == 200
