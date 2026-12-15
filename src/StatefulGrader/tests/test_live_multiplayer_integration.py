"""Live AWS Lambda MicroVMs Co-op Multiplayer integration tests.

Skipped automatically during offline runs unless MP_STACK_NAME=<stack> (for example
AwsWarriorDev) is set. Never prints Cognito passwords, ID tokens, joinTickets, or JWE proxyTokens.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
import secrets
import subprocess
import time
import urllib.error
import urllib.request
from typing import Any, Dict, List

import boto3
import pytest
from botocore.exceptions import ClientError
from pycognito.aws_srp import AWSSRP

STACK_NAME = os.getenv("MP_STACK_NAME", "").strip()
REGION = os.getenv("AWS_REGION", "us-east-1").strip() or "us-east-1"

pytestmark = pytest.mark.skipif(
    not STACK_NAME,
    reason="Set MP_STACK_NAME=<stack> (e.g. AwsWarriorDev) to run live Lambda MicroVMs E2E tests.",
)


def _http_request(url: str, *, method: str = "GET", headers: Dict[str, str] | None = None, body: bytes | None = None) -> tuple[int, str]:
    req = urllib.request.Request(url, data=body, headers=headers or {}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return int(resp.status), resp.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as exc:
        return int(exc.code), exc.read().decode("utf-8", errors="replace")


def _invoke_mp_lambda(lambda_client: Any, fn_name: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    resp = lambda_client.invoke(
        FunctionName=fn_name,
        Payload=json.dumps(payload).encode("utf-8"),
    )
    assert "FunctionError" not in resp, f"Lambda unhandled FunctionError: {resp.get('FunctionError')}"
    return json.loads(resp["Payload"].read().decode("utf-8"))


def _poll_microvm_state(vm_client: Any, microvm_id: str, target_state: str, timeout_s: float = 90.0) -> Dict[str, Any]:
    deadline = time.time() + timeout_s
    last_state = "UNKNOWN"
    while time.time() < deadline:
        info = vm_client.get_microvm(microvmIdentifier=microvm_id)
        last_state = str(info.get("state") or "")
        if last_state == target_state:
            return info
        time.sleep(2.0)
    raise AssertionError(f"Timed out waiting for microvm {microvm_id} -> {target_state} (last={last_state})")


def _run_node_ws_coop_roundtrip(join1: Dict[str, Any], join2: Dict[str, Any]) -> Dict[str, Any]:
    """Run live TLS wss:// 2-player Co-op checks via Node ws, passing secrets via stdin only."""
    repo_root = Path(__file__).resolve().parents[3]
    ws_wrapper = (repo_root / "src" / "MultiplayerServer" / "node_modules" / "ws" / "wrapper.mjs").resolve()
    assert ws_wrapper.exists(), f"Missing ws package at {ws_wrapper}; run npm ci in src/MultiplayerServer."

    script = f"""
import fs from "node:fs";
import {{ WebSocket }} from {json.dumps(ws_wrapper.as_uri())};

const cfg = JSON.parse(fs.readFileSync(0, "utf8"));

function nextMsg(ws, pred, timeoutMs = 15000) {{
  return new Promise((resolve, reject) => {{
    const timer = setTimeout(() => {{
      ws.off("message", onMsg);
      reject(new Error("Timed out waiting for live MicroVM WS message"));
    }}, timeoutMs);
    function onMsg(raw) {{
      const msg = JSON.parse(raw.toString("utf8"));
      if (pred(msg)) {{
        clearTimeout(timer);
        ws.off("message", onMsg);
        resolve(msg);
      }}
    }}
    ws.on("message", onMsg);
  }});
}}

function openWs(url, protocols) {{
  return new Promise((resolve, reject) => {{
    const ws = new WebSocket(url, protocols);
    const timer = setTimeout(() => reject(new Error("Timed out opening live WSS socket")), 15000);
    ws.once("open", () => {{
      clearTimeout(timer);
      resolve(ws);
    }});
    ws.once("error", err => {{
      clearTimeout(timer);
      reject(err);
    }});
  }});
}}

const ws1 = await openWs(cfg.join1.wsUrl, cfg.join1.protocols);
const w1P = nextMsg(ws1, m => m.type === "welcome");
ws1.send(JSON.stringify({{ type: "hello", joinTicket: cfg.join1.joinTicket, mapId: "village", hero: "daodun", x: -90, z: -64 }}));
const w1 = await w1P;

const joinNoticeP = nextMsg(ws1, m => m.type === "player_join" && m.player?.id === cfg.join2.playerId);
const ws2 = await openWs(cfg.join2.wsUrl, cfg.join2.protocols);
const w2P = nextMsg(ws2, m => m.type === "welcome");
ws2.send(JSON.stringify({{ type: "hello", joinTicket: cfg.join2.joinTicket, mapId: "village", hero: "fox", x: -91, z: -65 }}));
const [w2] = await Promise.all([w2P, joinNoticeP]);

// Ensure target monster is alive (in case a shared dev room was reused mid-cooldown).
const target = (w2.monsters || []).find(m => m.alive) || (w1.monsters || [])[0];
if (!target) throw new Error("No monsters found in welcome payload");
const mx = Number(target.x) || 0;
const mz = Number(target.z) || 0;

ws1.send(JSON.stringify({{ type: "state", mapId: "village", x: mx, z: mz + 1, yaw: 0, hero: "daodun", hp: 100 }}));
ws2.send(JSON.stringify({{ type: "state", mapId: "village", x: mx - 1, z: mz, yaw: 1.5, hero: "fox", hp: 100 }}));
await nextMsg(ws1, m => m.type === "snapshot" && (m.players || []).length >= 2);

const emoteP = nextMsg(ws2, m => m.type === "player_emote" && m.playerId === cfg.join1.playerId);
ws1.send(JSON.stringify({{ type: "emote", emote: "gg" }}));
const emoteEvt = await emoteP;

const passP = nextMsg(ws2, m => m.type === "mission_pass" && m.playerId === cfg.join1.playerId);
ws1.send(JSON.stringify({{ type: "mission_pass", taskTitle: "Live VPC Lab" }}));
const passEvt = await passP;

const partialDmg = Math.max(1, Math.min(45, Math.floor((target.hp || 80) / 2)));
const dmgP = nextMsg(ws2, m => m.type === "monster_damaged" && m.monsterId === target.id);
ws1.send(JSON.stringify({{ type: "monster_hit", mapId: "village", monsterId: target.id, damage: partialDmg, kind: "melee" }}));
const dmgEvt = await dmgP;

const kill1P = nextMsg(ws1, m => m.type === "monster_killed" && m.monsterId === target.id);
const kill2P = nextMsg(ws2, m => m.type === "monster_killed" && m.monsterId === target.id);
ws2.send(JSON.stringify({{ type: "monster_hit", mapId: "village", monsterId: target.id, damage: (target.maxHp || 100) + 100, kind: "magic" }}));
const [kill1, kill2] = await Promise.all([kill1P, kill2P]);

const leaveP = nextMsg(ws1, m => m.type === "player_leave" && m.playerId === cfg.join2.playerId);
const syncP = nextMsg(ws2, m => m.type === "map_sync" && m.mapId === "mountains");
ws2.send(JSON.stringify({{ type: "map_change", mapId: "mountains", x: 0, z: 180 }}));
const [, mapSync] = await Promise.all([leaveP, syncP]);

ws1.close();
ws2.close();
console.log(JSON.stringify({{
  welcomePlayers: (w2.players || []).length,
  emote: emoteEvt.emote,
  missionPassTitle: passEvt.taskTitle,
  damagedHp: dmgEvt.hp,
  killContributors: (kill1.contributors || []).slice().sort(),
  killerId: kill2.killerId,
  mountainsMonsterCount: (mapSync.monsters || []).length,
}}));
"""
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", script],
        input=json.dumps({"join1": join1, "join2": join2}),
        capture_output=True,
        text=True,
        timeout=45,
    )
    assert proc.returncode == 0, f"Node WSS Co-op script failed: stderr={proc.stderr!r}"
    return json.loads(proc.stdout.strip())


def _run_node_ws_single_welcome(join_data: Dict[str, Any]) -> Dict[str, Any]:
    """Connect one WebSocket after MicroVM resume to prove live resumed socket works."""
    repo_root = Path(__file__).resolve().parents[3]
    ws_wrapper = (repo_root / "src" / "MultiplayerServer" / "node_modules" / "ws" / "wrapper.mjs").resolve()
    script = f"""
import fs from "node:fs";
import {{ WebSocket }} from {json.dumps(ws_wrapper.as_uri())};

const cfg = JSON.parse(fs.readFileSync(0, "utf8"));
const ws = new WebSocket(cfg.wsUrl, cfg.protocols);
const welcome = await new Promise((resolve, reject) => {{
  const timer = setTimeout(() => reject(new Error("Timed out after resume waiting for welcome")), 15000);
  ws.once("open", () => {{
    ws.send(JSON.stringify({{ type: "hello", joinTicket: cfg.joinTicket, mapId: "village", hero: "daodun" }}));
  }});
  ws.on("message", raw => {{
    const msg = JSON.parse(raw.toString("utf8"));
    if (msg.type === "welcome") {{
      clearTimeout(timer);
      resolve(msg);
    }}
  }});
  ws.once("error", err => {{
    clearTimeout(timer);
    reject(err);
  }});
}});
ws.close();
console.log(JSON.stringify({{ playerId: welcome.playerId, roomId: welcome.roomId, monsters: (welcome.monsters || []).length }}));
"""
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", script],
        input=json.dumps(join_data),
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert proc.returncode == 0, f"Post-resume Node WSS check failed: stderr={proc.stderr!r}"
    return json.loads(proc.stdout.strip())


def _create_ephemeral_cognito_student(
    cognito: Any,
    *,
    pool_id: str,
    client_id: str,
    email: str,
) -> str:
    """Create a confirmed temporary Cognito student user and return a real ID token via SRP."""
    password = f"MpIt!9aZ{secrets.token_hex(6)}"
    cognito.admin_create_user(
        UserPoolId=pool_id,
        Username=email,
        UserAttributes=[
            {"Name": "email", "Value": email},
            {"Name": "email_verified", "Value": "true"},
        ],
        MessageAction="SUPPRESS",
    )
    cognito.admin_set_user_password(
        UserPoolId=pool_id,
        Username=email,
        Password=password,
        Permanent=True,
    )
    cognito.admin_add_user_to_group(
        UserPoolId=pool_id,
        Username=email,
        GroupName="students",
    )
    srp = AWSSRP(
        username=email,
        password=password,
        pool_id=pool_id,
        client_id=client_id,
        client=cognito,
    )
    auth = srp.authenticate_user()
    return str(auth["AuthenticationResult"]["IdToken"])


def test_live_multiplayer_microvm_e2e():
    cfn = boto3.client("cloudformation", region_name=REGION)
    cognito = boto3.client("cognito-idp", region_name=REGION)
    ddb = boto3.resource("dynamodb", region_name=REGION)
    lam = boto3.client("lambda", region_name=REGION)
    vm_client = boto3.client("lambda-microvms", region_name=REGION)

    stack = cfn.describe_stacks(StackName=STACK_NAME)["Stacks"][0]
    outputs = {o["OutputKey"]: o["OutputValue"] for o in stack.get("Outputs", [])}
    website_url = outputs["WebsiteUrl"].rstrip("/")
    pool_id = outputs["CognitoUserPoolId"]
    client_id = outputs["CognitoClientId"]
    room_table = ddb.Table(outputs["MultiplayerRoomTableName"])
    image_arn = outputs["MultiplayerMicrovmImageArn"]

    mp_fn_name = cfn.describe_stack_resource(
        StackName=STACK_NAME,
        LogicalResourceId="MultiplayerControlFunction",
    )["StackResourceDetail"]["PhysicalResourceId"]

    # 1. Verify CloudFront website + /src/constant.js + /src/auth-config.js + unauthenticated 401 boundary.
    home_code, home_html = _http_request(f"{website_url}/")
    assert home_code == 200
    assert 'id="mp-button"' in home_html
    assert 'id="mp-room-select"' in home_html

    const_code, const_js = _http_request(f"{website_url}/src/constant.js")
    assert const_code == 200
    assert "export const multiplayerEnabled = true;" in const_js

    auth_cfg_code, auth_cfg_js = _http_request(f"{website_url}/src/auth-config.js")
    assert auth_cfg_code == 200
    assert pool_id in auth_cfg_js and client_id in auth_cfg_js

    unauth_join_code, _ = _http_request(f"{website_url}/Prod/mp/join", method="POST", body=b"{}")
    assert unauth_join_code == 401
    unauth_status_code, _ = _http_request(f"{website_url}/Prod/mp/status", method="GET")
    assert unauth_status_code == 401

    # 2. Verify MicrovmImage has a healthy active version.
    img_info = vm_client.get_microvm_image(imageIdentifier=image_arn)
    assert img_info.get("latestActiveImageVersion")

    temp_users: List[str] = []
    started_by_test = False
    launched_vm_id = ""
    try:
        email1 = f"mp-it-a-{secrets.token_hex(4)}@example.org"
        email2 = f"mp-it-b-{secrets.token_hex(4)}@example.org"
        temp_users.extend([email1, email2])
        token1 = _create_ephemeral_cognito_student(cognito, pool_id=pool_id, client_id=client_id, email=email1)
        token2 = _create_ephemeral_cognito_student(cognito, pool_id=pool_id, client_id=client_id, email=email2)

        auth1 = {"Authorization": f"Bearer {token1}", "Content-Type": "application/json"}
        auth2 = {"Authorization": f"Bearer {token2}", "Content-Type": "application/json"}

        pre_status_code, pre_status_txt = _http_request(
            f"{website_url}/Prod/mp/status?roomId=cloudlands",
            method="GET",
            headers=auth1,
        )
        assert pre_status_code == 200, pre_status_txt
        pre_status = json.loads(pre_status_txt)
        started_by_test = pre_status.get("state") == "NONE"

        # 3. Player 1 joins default room; Player 2 requests unapproved rogue room -> coerced to same MicroVM.
        j1_code, j1_txt = _http_request(
            f"{website_url}/Prod/mp/join",
            method="POST",
            headers=auth1,
            body=json.dumps({"roomId": "cloudlands", "displayName": "LiveShibaA"}).encode("utf-8"),
        )
        assert j1_code == 200, j1_txt
        join1 = json.loads(j1_txt)
        launched_vm_id = join1["microvmId"]
        assert join1["roomId"] == "cloudlands"
        assert join1["roomSelectionMode"] == "locked"
        assert join1["allowedRooms"] == ["cloudlands"]
        assert join1["wsUrl"].startswith("wss://") and join1["wsUrl"].endswith("/mp")
        assert email1 not in j1_txt and "roomSecret" not in j1_txt

        j2_code, j2_txt = _http_request(
            f"{website_url}/Prod/mp/join",
            method="POST",
            headers=auth2,
            body=json.dumps({"roomId": "rogue-room-it", "displayName": "LiveFoxB"}).encode("utf-8"),
        )
        assert j2_code == 200, j2_txt
        join2 = json.loads(j2_txt)
        assert join2["roomId"] == "cloudlands"
        assert join2["roomCoerced"] is True
        assert join2["microvmId"] == join1["microvmId"]
        assert email2 not in j2_txt and "roomSecret" not in j2_txt

        status_code, status_txt = _http_request(
            f"{website_url}/Prod/mp/status?roomId=cloudlands",
            method="GET",
            headers=auth1,
        )
        assert status_code == 200, status_txt
        status_body = json.loads(status_txt)
        assert status_body["state"] == "RUNNING"
        assert status_body["active"] is True
        assert status_body["roomSelectionMode"] == "locked"
        assert int(status_body["maxActiveMicrovms"]) >= 1

        # 4. Live 2-player TLS WSS Co-op roundtrip through AWS ingress proxy.
        ws_out = _run_node_ws_coop_roundtrip(join1, join2)
        assert ws_out["welcomePlayers"] >= 2
        assert ws_out["emote"] == "gg"
        assert ws_out["missionPassTitle"] == "Live VPC Lab"
        assert ws_out["damagedHp"] > 0
        assert ws_out["killContributors"] == sorted([join1["playerId"], join2["playerId"]])
        assert ws_out["killerId"] == join2["playerId"]
        assert ws_out["mountainsMonsterCount"] == 15

        # 5. Suspend + auto-resume test if this run started the MicroVM cleanly.
        if started_by_test:
            vm_client.suspend_microvm(microvmIdentifier=launched_vm_id)
            _poll_microvm_state(vm_client, launched_vm_id, "SUSPENDED", timeout_s=90.0)

            resumed_code, resumed_txt = _http_request(
                f"{website_url}/Prod/mp/join",
                method="POST",
                headers=auth1,
                body=json.dumps({"roomId": "cloudlands", "displayName": "LiveShibaA"}).encode("utf-8"),
            )
            assert resumed_code == 200, resumed_txt
            resumed_join = json.loads(resumed_txt)
            assert resumed_join["microvmId"] == launched_vm_id
            assert vm_client.get_microvm(microvmIdentifier=launched_vm_id).get("state") == "RUNNING"
            post_resume = _run_node_ws_single_welcome(resumed_join)
            assert post_resume["playerId"] == join1["playerId"]
            assert post_resume["monsters"] == 25
    finally:
        for email in temp_users:
            try:
                cognito.admin_delete_user(UserPoolId=pool_id, Username=email)
            except Exception:
                pass
        if started_by_test:
            try:
                _invoke_mp_lambda(lam, mp_fn_name, {"action": "mp_sweep", "forceTerminate": True})
            except Exception:
                if launched_vm_id:
                    try:
                        vm_client.terminate_microvm(microvmIdentifier=launched_vm_id)
                    except Exception:
                        pass
            if launched_vm_id:
                try:
                    info = vm_client.get_microvm(microvmIdentifier=launched_vm_id)
                    if str(info.get("state") or "") in ("PENDING", "RUNNING", "SUSPENDED", "SUSPENDING"):
                        vm_client.terminate_microvm(microvmIdentifier=launched_vm_id)
                except ClientError:
                    pass
            try:
                room_table.delete_item(Key={"roomId": "cloudlands"})
            except Exception:
                pass
