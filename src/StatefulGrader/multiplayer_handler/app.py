"""Control plane Lambda for AWS Warrior V2 Co-op Multiplayer (Lambda MicroVMs)."""
from __future__ import annotations

import base64
from decimal import Decimal
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import time
from typing import Any, Callable, Dict, Optional
from urllib.parse import urlparse

import boto3
from botocore.exceptions import ClientError

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)

_DEFAULT_DYNAMODB_RESOURCE: Any = None
_DEFAULT_MICROVM_CLIENT: Any = None

DEFAULT_ROOM_ID = "cloudlands"
DEFAULT_MICROVM_PORT = 8080
TICKET_TTL_SECONDS = 3600
PROXY_TOKEN_MINUTES = 60
ROOM_RECORD_TTL_SECONDS = 36000
LOCK_TTL_SECONDS = 25
POLL_TIMEOUT_SECONDS = 20.0
POLL_INTERVAL_SECONDS = 0.5

_ROOM_ID_RE = re.compile(r"^[a-z0-9-]{2,24}$")
_UNSAFE_DISPLAY_RE = re.compile(r"[\x00-\x1f\x7f<>`\"'\\]")

CORS_HEADERS: Dict[str, str] = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "*",
    "Access-Control-Allow-Headers": "*",
}


def _get_dynamodb_resource(dynamodb: Any = None) -> Any:
    if dynamodb is not None:
        return dynamodb
    global _DEFAULT_DYNAMODB_RESOURCE
    if _DEFAULT_DYNAMODB_RESOURCE is None:
        _DEFAULT_DYNAMODB_RESOURCE = boto3.resource("dynamodb")
    return _DEFAULT_DYNAMODB_RESOURCE


def _get_microvm_client(microvm_client: Any = None) -> Any:
    if microvm_client is not None:
        return microvm_client
    global _DEFAULT_MICROVM_CLIENT
    if _DEFAULT_MICROVM_CLIENT is None:
        _DEFAULT_MICROVM_CLIENT = boto3.client("lambda-microvms")
    return _DEFAULT_MICROVM_CLIENT


def _json_response(status_code: int, body: Any) -> Dict[str, Any]:
    return {
        "statusCode": int(status_code),
        "headers": dict(CORS_HEADERS),
        "body": json.dumps(body),
    }


def _header(event: Dict[str, Any], name: str) -> str:
    headers = event.get("headers") or {}
    target = name.lower()
    for key, val in headers.items():
        if str(key).lower() == target:
            return str(val or "")
    return ""


def _query(event: Dict[str, Any], name: str) -> str:
    qs = event.get("queryStringParameters") or {}
    val = qs.get(name)
    return "" if val is None else str(val)


def _method(event: Dict[str, Any]) -> str:
    return str(
        event.get("httpMethod")
        or (event.get("requestContext") or {}).get("http", {}).get("method")
        or "GET"
    ).upper()


def _path(event: Dict[str, Any]) -> str:
    raw = str(
        event.get("path")
        or event.get("rawPath")
        or (event.get("requestContext") or {}).get("resourcePath")
        or ""
    ).strip()
    return raw.rstrip("/") or "/"


def _env_flag(name: str, default: bool = False) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


def _lookup_table_name() -> str:
    return os.getenv("ApiKeyLookupTable") or os.getenv("API_KEY_LOOKUP_TABLE") or "ApiKeyLookupTable"


def _room_table_name() -> str:
    return os.getenv("MP_ROOM_TABLE") or "MultiplayerRoomTable"


def _to_int(value: Any, default: int = 0) -> int:
    if isinstance(value, Decimal):
        return int(value)
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def derive_player_id(email: str) -> str:
    canonical = f"{email.strip().lower()}:aws-warrior-mp"
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:12]


def sanitize_room_id(raw_room: Any) -> str:
    candidate = str(raw_room or "").strip().lower()
    return candidate if _ROOM_ID_RE.match(candidate) else DEFAULT_ROOM_ID


def sanitize_display_name(raw_name: Any, player_id: str) -> str:
    cleaned = _UNSAFE_DISPLAY_RE.sub("", str(raw_name or "")).strip()
    cleaned = " ".join(cleaned.split())[:20].strip()
    if cleaned:
        return cleaned
    return f"Warrior-{player_id[:4].upper()}"


def normalize_ws_url(endpoint: str) -> str:
    text = str(endpoint or "").strip()
    if not text:
        return ""
    if "://" in text:
        parsed = urlparse(text)
        host = parsed.netloc
    else:
        host = text.split("/", 1)[0]
    return f"wss://{host}/mp" if host else ""


def sign_join_ticket(payload: Dict[str, Any], secret: str) -> str:
    if not secret:
        raise ValueError("roomSecret must not be empty")
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    body_b64 = base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")
    sig = hmac.new(secret.encode("utf-8"), body_b64.encode("ascii"), hashlib.sha256).digest()
    sig_b64 = base64.urlsafe_b64encode(sig).rstrip(b"=").decode("ascii")
    return f"{body_b64}.{sig_b64}"


def _extract_proxy_token(auth_resp: Dict[str, Any]) -> str:
    token_map = auth_resp.get("authToken") or {}
    if isinstance(token_map, dict):
        if token_map.get("X-aws-proxy-auth"):
            return str(token_map["X-aws-proxy-auth"])
        for val in token_map.values():
            if val:
                return str(val)
    return ""


def _resolve_email_readonly(
    api_key: str,
    *,
    dynamodb: Any = None,
    lookup_table_name: Optional[str] = None,
) -> Optional[str]:
    token = (api_key or "").strip()
    if not token:
        return None
    table = _get_dynamodb_resource(dynamodb).Table(lookup_table_name or _lookup_table_name())
    try:
        resp = table.get_item(Key={"ApiKey": token})
        item = resp.get("Item")
        if item and item.get("Email"):
            return str(item["Email"])
    except Exception as exc:
        logger.warning("ApiKeyLookupTable read failed: %s", type(exc).__name__)
    return None


def _poll_microvm_running(
    microvm_client: Any,
    microvm_id: str,
    *,
    sleep_fn: Callable[[float], None],
    now_fn: Callable[[], float],
    timeout_seconds: float = POLL_TIMEOUT_SECONDS,
) -> Optional[Dict[str, str]]:
    deadline = now_fn() + timeout_seconds
    while True:
        try:
            info = microvm_client.get_microvm(microvmIdentifier=microvm_id)
        except ClientError as exc:
            code = exc.response.get("Error", {}).get("Code", "")
            if code in ("ResourceNotFoundException", "NotFoundException"):
                return None
            raise
        state = str(info.get("state") or "")
        endpoint = str(info.get("endpoint") or "")
        if state == "RUNNING" and endpoint:
            return {"microvmId": str(info.get("microvmId") or microvm_id), "endpoint": endpoint}
        if state in ("TERMINATED", "TERMINATING"):
            return None
        if now_fn() >= deadline:
            raise TimeoutError(f"MicroVM did not reach RUNNING in time (state={state})")
        sleep_fn(POLL_INTERVAL_SECONDS)


def _acquire_room_launch_lock(room_table: Any, room_id: str, now_sec: int) -> bool:
    try:
        room_table.update_item(
            Key={"roomId": room_id},
            UpdateExpression="SET creatingLockUntil = :lockUntil, updatedAt = :nowSec, expiresAt = :ttl",
            ConditionExpression="attribute_not_exists(creatingLockUntil) OR creatingLockUntil < :nowSec",
            ExpressionAttributeValues={
                ":lockUntil": now_sec + LOCK_TTL_SECONDS,
                ":nowSec": now_sec,
                ":ttl": now_sec + ROOM_RECORD_TTL_SECONDS,
            },
        )
        return True
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
            return False
        raise


def _release_room_lock(room_table: Any, room_id: str) -> None:
    try:
        room_table.update_item(
            Key={"roomId": room_id},
            UpdateExpression="REMOVE creatingLockUntil",
        )
    except Exception:
        pass


def _ensure_room_microvm(
    *,
    room_id: str,
    room_table: Any,
    microvm_client: Any,
    sleep_fn: Callable[[float], None],
    now_fn: Callable[[], float],
) -> Dict[str, str]:
    now_sec = int(now_fn())
    existing = room_table.get_item(Key={"roomId": room_id}).get("Item") or {}
    microvm_id = str(existing.get("microvmId") or "")
    room_secret = str(existing.get("roomSecret") or "")

    if microvm_id and room_secret:
        try:
            info = microvm_client.get_microvm(microvmIdentifier=microvm_id)
            state = str(info.get("state") or "")
            endpoint = str(info.get("endpoint") or existing.get("endpoint") or "")
            if state == "RUNNING" and endpoint:
                return {"microvmId": microvm_id, "endpoint": endpoint, "roomSecret": room_secret}
            if state in ("SUSPENDED", "SUSPENDING"):
                if state == "SUSPENDED":
                    microvm_client.resume_microvm(microvmIdentifier=microvm_id)
                resumed = _poll_microvm_running(
                    microvm_client, microvm_id, sleep_fn=sleep_fn, now_fn=now_fn, timeout_seconds=15.0
                )
                if resumed:
                    room_table.update_item(
                        Key={"roomId": room_id},
                        UpdateExpression="SET endpoint = :ep, updatedAt = :nowSec, expiresAt = :ttl",
                        ExpressionAttributeValues={
                            ":ep": resumed["endpoint"],
                            ":nowSec": int(now_fn()),
                            ":ttl": int(now_fn()) + ROOM_RECORD_TTL_SECONDS,
                        },
                    )
                    return {
                        "microvmId": resumed["microvmId"],
                        "endpoint": resumed["endpoint"],
                        "roomSecret": room_secret,
                    }
            elif state == "PENDING":
                ready = _poll_microvm_running(
                    microvm_client, microvm_id, sleep_fn=sleep_fn, now_fn=now_fn, timeout_seconds=15.0
                )
                if ready:
                    return {
                        "microvmId": ready["microvmId"],
                        "endpoint": ready["endpoint"],
                        "roomSecret": room_secret,
                    }
        except ClientError as exc:
            code = exc.response.get("Error", {}).get("Code", "")
            if code not in ("ResourceNotFoundException", "NotFoundException"):
                raise

    if not _acquire_room_launch_lock(room_table, room_id, now_sec):
        deadline = now_fn() + POLL_TIMEOUT_SECONDS
        while now_fn() < deadline:
            sleep_fn(POLL_INTERVAL_SECONDS)
            refreshed = room_table.get_item(Key={"roomId": room_id}).get("Item") or {}
            lock_until = _to_int(refreshed.get("creatingLockUntil"), 0)
            if refreshed.get("microvmId") and refreshed.get("roomSecret") and lock_until == 0:
                info = _poll_microvm_running(
                    microvm_client,
                    str(refreshed["microvmId"]),
                    sleep_fn=sleep_fn,
                    now_fn=now_fn,
                    timeout_seconds=15.0,
                )
                if info:
                    return {
                        "microvmId": info["microvmId"],
                        "endpoint": info["endpoint"],
                        "roomSecret": str(refreshed["roomSecret"]),
                    }
        if not _acquire_room_launch_lock(room_table, room_id, int(now_fn())):
            raise TimeoutError("Timed out waiting for concurrent MicroVM room launch")

    try:
        image_arn = os.getenv("MP_MICROVM_IMAGE_ARN", "").strip()
        image_version = os.getenv("MP_MICROVM_IMAGE_VERSION", "").strip()
        exec_role_arn = os.getenv("MP_MICROVM_EXEC_ROLE_ARN", "").strip()
        ingress_arn = os.getenv(
            "MP_HTTP_INGRESS_ARN",
            "arn:aws:lambda:us-east-1:aws:network-connector:aws-network-connector:HTTP_INGRESS",
        ).strip()
        egress_arn = os.getenv(
            "MP_INTERNET_EGRESS_ARN",
            "arn:aws:lambda:us-east-1:aws:network-connector:aws-network-connector:INTERNET_EGRESS",
        ).strip()
        log_group = os.getenv("MP_RUNTIME_LOG_GROUP", "").strip()
        if not image_arn or not exec_role_arn:
            raise RuntimeError("Missing MP_MICROVM_IMAGE_ARN or MP_MICROVM_EXEC_ROLE_ARN configuration")

        new_secret = secrets.token_hex(32)
        run_kwargs: Dict[str, Any] = {
            "imageIdentifier": image_arn,
            "executionRoleArn": exec_role_arn,
            "ingressNetworkConnectors": [ingress_arn],
            "egressNetworkConnectors": [egress_arn],
            "idlePolicy": {
                "autoResumeEnabled": True,
                "maxIdleDurationSeconds": 900,
                "suspendedDurationSeconds": 3600,
            },
            "maximumDurationInSeconds": 28800,
            "runHookPayload": json.dumps({"roomId": room_id, "roomSecret": new_secret}),
        }
        if image_version:
            run_kwargs["imageVersion"] = image_version
        if log_group:
            run_kwargs["logging"] = {"cloudWatch": {"logGroup": log_group}}

        launched = microvm_client.run_microvm(**run_kwargs)
        launched_id = str(launched["microvmId"])
        endpoint = str(launched.get("endpoint") or "")
        state = str(launched.get("state") or "")
        if state != "RUNNING" or not endpoint:
            ready = _poll_microvm_running(
                microvm_client,
                launched_id,
                sleep_fn=sleep_fn,
                now_fn=now_fn,
                timeout_seconds=POLL_TIMEOUT_SECONDS,
            )
            if not ready:
                raise RuntimeError("Launched MicroVM failed to enter RUNNING state")
            endpoint = ready["endpoint"]

        ts_now = int(now_fn())
        room_table.put_item(
            Item={
                "roomId": room_id,
                "microvmId": launched_id,
                "endpoint": endpoint,
                "roomSecret": new_secret,
                "updatedAt": ts_now,
                "expiresAt": ts_now + ROOM_RECORD_TTL_SECONDS,
            }
        )
        return {"microvmId": launched_id, "endpoint": endpoint, "roomSecret": new_secret}
    except Exception:
        _release_room_lock(room_table, room_id)
        raise


def handle_event(
    event: Dict[str, Any],
    *,
    dynamodb: Any = None,
    microvm_client: Any = None,
    sleep_fn: Callable[[float], None] = time.sleep,
    now_fn: Callable[[], float] = time.time,
    lookup_table_name: Optional[str] = None,
    room_table_name: Optional[str] = None,
) -> Dict[str, Any]:
    method = _method(event)
    if method == "OPTIONS":
        return _json_response(200, {"ok": True})

    if _env_flag("EXAM_MODE", False) or not _env_flag("MP_ENABLED", False):
        return _json_response(403, {"error": "Multiplayer is disabled in this environment."})

    api_key = _header(event, "x-api-key")
    email = _resolve_email_readonly(
        api_key,
        dynamodb=dynamodb,
        lookup_table_name=lookup_table_name,
    )
    if not email:
        return _json_response(401, {"error": "Invalid or missing API key."})

    player_id = derive_player_id(email)
    ddb = _get_dynamodb_resource(dynamodb)
    room_table = ddb.Table(room_table_name or _room_table_name())
    path = _path(event)

    if method == "GET" and path.endswith("/mp/status"):
        room_id = sanitize_room_id(_query(event, "roomId"))
        item = room_table.get_item(Key={"roomId": room_id}).get("Item") or {}
        state = "NONE"
        microvm_id = str(item.get("microvmId") or "")
        if microvm_id:
            try:
                vm = _get_microvm_client(microvm_client).get_microvm(microvmIdentifier=microvm_id)
                state = str(vm.get("state") or "UNKNOWN")
            except ClientError:
                state = "NONE"
        return _json_response(
            200,
            {
                "enabled": True,
                "roomId": room_id,
                "defaultRoom": DEFAULT_ROOM_ID,
                "state": state,
                "active": state in ("RUNNING", "PENDING", "SUSPENDED", "SUSPENDING"),
            },
        )

    if method == "POST" and path.endswith("/mp/join"):
        try:
            body = json.loads(event.get("body") or "{}")
            if not isinstance(body, dict):
                body = {}
        except json.JSONDecodeError:
            body = {}

        room_id = sanitize_room_id(body.get("roomId"))
        display_name = sanitize_display_name(body.get("displayName"), player_id)
        vm_client = _get_microvm_client(microvm_client)

        try:
            room = _ensure_room_microvm(
                room_id=room_id,
                room_table=room_table,
                microvm_client=vm_client,
                sleep_fn=sleep_fn,
                now_fn=now_fn,
            )
            ws_url = normalize_ws_url(room["endpoint"])
            if not ws_url:
                raise RuntimeError("MicroVM endpoint URL is empty")
            port = _to_int(os.getenv("MP_MICROVM_PORT"), DEFAULT_MICROVM_PORT)
            auth_resp = vm_client.create_microvm_auth_token(
                microvmIdentifier=room["microvmId"],
                expirationInMinutes=PROXY_TOKEN_MINUTES,
                allowedPorts=[{"port": port}],
            )
            proxy_token = _extract_proxy_token(auth_resp)
            if not proxy_token:
                raise RuntimeError("CreateMicrovmAuthToken returned an empty token")
        except TimeoutError as exc:
            logger.warning("Timed out preparing MicroVM room=%s: %s", room_id, exc)
            return _json_response(503, {"error": "Co-op world is starting up. Retry in a moment."})
        except Exception as exc:
            logger.exception("Failed preparing MicroVM room=%s: %s", room_id, type(exc).__name__)
            return _json_response(500, {"error": "Unable to join co-op room right now."})

        now_sec = int(now_fn())
        ticket = sign_join_ticket(
            {
                "playerId": player_id,
                "displayName": display_name,
                "roomId": room_id,
                "exp": now_sec + TICKET_TTL_SECONDS,
            },
            room["roomSecret"],
        )
        protocols = [
            "lambda-microvms",
            f"lambda-microvms.authentication.{proxy_token}",
            f"lambda-microvms.port.{port}",
        ]
        return _json_response(
            200,
            {
                "roomId": room_id,
                "microvmId": room["microvmId"],
                "wsUrl": ws_url,
                "protocols": protocols,
                "joinTicket": ticket,
                "playerId": player_id,
                "displayName": display_name,
                "expiresInSeconds": TICKET_TTL_SECONDS,
            },
        )

    return _json_response(404, {"error": "Not found"})


def lambda_handler(event: Dict[str, Any], _context: Any = None) -> Dict[str, Any]:
    return handle_event(event)
