"""Stateless API Gateway WebSocket entrypoint queuing async game commands."""
import json
import os
import time
from typing import Any, Callable, Dict, Optional
import uuid

import boto3

from auth.jwt_verify import AuthError, verify_cognito_jwt
from common.database.repositories import (
    ExecutionGuardRepository,
    GraderConfigRepository,
    RequestThrottleRepository,
)
from common.durable_invoker import invoke_async_command
from common.fault_injection import resolve_fault
from common.pytest_runner import validate_identifier

ACTION_COOLDOWN_SECONDS = {
    "talk": 2,
    "status": 2,
    "unlock_instruction": 1,
    "reset": 4,
    "reset-all": 8,
    "skip": 4,
    "accessible-list": 2,
    "accessible-start": 3,
    "accessible-run": 3,
}

ACTION_GUARD_TTL_SECONDS = {
    "talk": 600,
    "reset": 120,
    "reset-all": 180,
    "skip": 120,
    "accessible-start": 60,
    "accessible-run": 600,
}

# Recovery actions (reset, reset-all, skip) can always preempt an in-flight mutation lock immediately.
RECOVERY_STALE_LOCK_SECONDS = 0

SUPPORTED_ACTIONS = {
    "talk",
    "status",
    "unlock_instruction",
    "reset",
    "reset-all",
    "skip",
    "accessible-list",
    "accessible-start",
    "accessible-run",
}


def _response(status_code: int, body: Dict[str, Any]) -> Dict[str, Any]:
    return {"statusCode": status_code, "body": json.dumps(body)}


def _error_response(status_code: int, message: str) -> Dict[str, Any]:
    return _response(status_code, {"status": "ERROR", "message": message})


def _ws_endpoint(event: Dict[str, Any]) -> str:
    override = os.getenv("WS_MANAGEMENT_ENDPOINT", "").strip()
    if override:
        return override
    ctx = event.get("requestContext", {})
    domain = ctx.get("domainName", "")
    stage = ctx.get("stage", "")
    return f"https://{domain}/{stage}"


def _default_send_ws(endpoint: str, connection_id: str, payload: Dict[str, Any]) -> None:
    client = boto3.client("apigatewaymanagementapi", endpoint_url=endpoint)
    client.post_to_connection(
        ConnectionId=connection_id,
        Data=json.dumps(payload).encode("utf-8"),
    )


def _push_inline_error(
    send_ws: Callable[[str, str, Dict[str, Any]], None],
    endpoint: str,
    connection_id: str,
    source_action: str,
    message: str,
) -> None:
    try:
        send_ws(
            endpoint,
            connection_id,
            {
                "type": "game_status",
                "source_action": source_action,
                "data": {"status": "ERROR", "message": message},
            },
        )
    except Exception:
        pass


def _acquire_guard(guards: Any, scope_key: str, acquire_kwargs: Dict[str, Any]) -> bool:
    try:
        return bool(guards.acquire(scope_key, **acquire_kwargs))
    except TypeError:
        fallback = {k: v for k, v in acquire_kwargs.items() if k != "lease_id"}
        return bool(guards.acquire(scope_key, **fallback))


def _release_guard(guards: Any, scope_key: str, lease_id: str) -> None:
    if not scope_key:
        return
    try:
        guards.release(scope_key, lease_id=lease_id)
    except TypeError:
        guards.release(scope_key)


def handle_event(
    event: Dict[str, Any],
    *,
    token_verifier: Optional[Callable[[str], Dict[str, Any]]] = None,
    throttle_repo: Optional[RequestThrottleRepository] = None,
    guard_repo: Optional[ExecutionGuardRepository] = None,
    config_repo: Optional[GraderConfigRepository] = None,
    invoker: Optional[Callable[[str, Dict[str, Any]], str]] = None,
    send_ws: Optional[Callable[[str, str, Dict[str, Any]], None]] = None,
    command_function_arn: Optional[str] = None,
) -> Dict[str, Any]:
    route_key = event.get("requestContext", {}).get("routeKey")
    if route_key == "$connect":
        return _response(200, {"status": "CONNECTED"})
    if route_key == "$disconnect":
        return _response(200, {"status": "DISCONNECTED"})

    connection_id = event.get("requestContext", {}).get("connectionId")
    if not connection_id:
        return _error_response(400, "Missing WebSocket connectionId")

    try:
        body = json.loads(event.get("body") or "{}")
    except json.JSONDecodeError:
        return _error_response(400, "Invalid JSON payload")

    action = str(body.get("action", "")).strip()
    if action == "ping":
        return _response(200, {"status": "PONG"})
    token = str(body.get("token", "")).strip()
    game = str(body.get("game", "game01")).strip() or "game01"
    npc = str(body.get("npc", "warrior")).strip() or "warrior"
    task_id = str(body.get("task_id", "")).strip()
    intent = str(body.get("intent", "")).strip().lower()
    request_id = str(body.get("requestId", "")).strip()

    ws_sender = send_ws or _default_send_ws
    endpoint = _ws_endpoint(event)
    verify_fn = token_verifier or verify_cognito_jwt

    if action == "subscribe":
        if not token:
            return _error_response(401, "Missing authentication token")
        try:
            verify_fn(token)
        except (AuthError, ValueError) as err:
            _push_inline_error(ws_sender, endpoint, connection_id, action, str(err))
            return _error_response(401, str(err))
        try:
            ws_sender(
                endpoint,
                connection_id,
                {
                    "type": "game_status",
                    "source_action": "subscribe",
                    "request_id": request_id,
                    "data": {"status": "SUBSCRIBED", "game": game},
                },
            )
        except Exception:
            pass
        return _response(200, {"status": "SUBSCRIBED", "game": game})

    if action not in SUPPORTED_ACTIONS:
        return _response(200, {"status": "OK"})

    if not token:
        msg = "Sign in before starting a stateful task."
        _push_inline_error(ws_sender, endpoint, connection_id, action, msg)
        return _error_response(401, msg)

    try:
        verified = verify_fn(token)
        email = str(verified.get("email") or "").strip().lower()
        if not email:
            raise AuthError("Token missing verified email claim.")
    except (AuthError, ValueError) as err:
        _push_inline_error(ws_sender, endpoint, connection_id, action, str(err))
        return _error_response(401, str(err))

    if action in {"accessible-start", "accessible-run"} and not task_id:
        msg = "Select a task before running."
        _push_inline_error(ws_sender, endpoint, connection_id, action, msg)
        return _error_response(400, msg)

    # Strictly validate path-safe game and task_id before any filesystem or config lookup.
    try:
        game = validate_identifier(game, "game")
        if task_id:
            task_id = validate_identifier(task_id, "task_id")
    except ValueError as err:
        msg = str(err)
        _push_inline_error(ws_sender, endpoint, connection_id, action, msg)
        return _error_response(400, msg)

    # Enforce independent Python backend & per-source zip toggles (always allow reset cleanup).
    cfg_repo = config_repo or GraderConfigRepository()
    if cfg_repo.is_configured and action not in {"reset", "reset-all"}:
        if not cfg_repo.is_backend_enabled("python", default=True):
            msg = "Stateful Python grader is currently disabled."
            _push_inline_error(ws_sender, endpoint, connection_id, action, msg)
            return _error_response(403, msg)
        require_registered = bool(cfg_repo.list_sources()) if hasattr(cfg_repo, "list_sources") else False
        allowed, reason, _ = cfg_repo.evaluate_source_access(
            game, email=email, require_registered=require_registered
        )
        if not allowed:
            _push_inline_error(ws_sender, endpoint, connection_id, action, reason)
            return _error_response(403, reason)

    throttles = throttle_repo or RequestThrottleRepository()
    cooldown = ACTION_COOLDOWN_SECONDS.get(action, 0)
    if cooldown > 0:
        if not throttles.claim_request(
            f"game#{email}#{game}#{action}",
            email=email,
            channel="game_ws",
            action=action,
            cooldown_seconds=cooldown,
        ):
            msg = "Action sent too quickly. Please wait a moment and try again."
            _push_inline_error(ws_sender, endpoint, connection_id, action, msg)
            return _error_response(429, msg)

    guards = guard_repo or ExecutionGuardRepository()
    guard_ttl = ACTION_GUARD_TTL_SECONDS.get(action)
    execution_guard_key = ""
    execution_lease_id = ""
    if guard_ttl:
        execution_guard_key = f"game#{email}#{game}#mutation"
        execution_lease_id = str(uuid.uuid4())
        force_stale = RECOVERY_STALE_LOCK_SECONDS if action in {"reset", "reset-all", "skip"} else None
        acquire_kwargs: Dict[str, Any] = {
            "email": email,
            "channel": "game_ws",
            "action": action,
            "ttl_seconds": guard_ttl,
            "lease_id": execution_lease_id,
        }
        if task_id:
            acquire_kwargs["task_id"] = task_id
        if force_stale is not None:
            acquire_kwargs["force_stale_seconds"] = force_stale

        if not _acquire_guard(guards, execution_guard_key, acquire_kwargs):
            active = guards.get_active(execution_guard_key) if hasattr(guards, "get_active") else None
            detail = ""
            if active:
                active_action = active.get("action") or "grading"
                started_epoch = active.get("started_epoch")
                elapsed_part = ""
                if isinstance(started_epoch, (int, float)) and started_epoch > 0:
                    elapsed = max(0, int(time.time() - started_epoch))
                    elapsed_part = f" (started {elapsed}s ago)"
                detail = f" Active operation: '{active_action}'{elapsed_part}."
            msg = (
                f"A grading operation is already running for your account.{detail} "
                f"CloudFormation deployments typically take 1-3 minutes; please wait."
            )
            _push_inline_error(ws_sender, endpoint, connection_id, action, msg)
            return _error_response(409, msg)

    fn_arn = command_function_arn or os.getenv("GameCommandFunctionArn", "")
    async_invoke = invoker or invoke_async_command
    payload = {
        "connection_id": connection_id,
        "connection_endpoint": endpoint,
        "action": action,
        "email": email,
        "game": game,
        "npc": npc,
        "task_id": task_id,
        "request_id": request_id,
        "execution_guard_key": execution_guard_key,
        "execution_lease_id": execution_lease_id,
    }
    if intent:
        payload["intent"] = intent
    # Staging-only opt-in fault injection: resolve_fault() is ALWAYS None in production.
    injected_fault = resolve_fault(body.get("inject_fault"))
    if injected_fault:
        payload["inject_fault"] = injected_fault
    try:
        invoke_id = async_invoke(fn_arn, payload)
    except Exception as exc:
        if execution_guard_key:
            _release_guard(guards, execution_guard_key, execution_lease_id)
        _push_inline_error(ws_sender, endpoint, connection_id, action, str(exc))
        return _error_response(500, str(exc))

    return _response(
        200,
        {
            "status": "QUEUED",
            "action": action,
            "request_id": request_id or invoke_id,
        },
    )


def lambda_handler(event: Dict[str, Any], _context: Any) -> Dict[str, Any]:
    return handle_event(event)
