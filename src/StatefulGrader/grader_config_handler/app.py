"""REST endpoints for student grader discovery and SecretHash-protected admin config."""
import hmac
import json
import os
from typing import Any, Dict, Optional

from common.database.repositories import (
    ApiKeyLookupRepository,
    GameSourceRepository,
    GraderConfigRepository,
)

CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,X-Amz-Date,Authorization,X-Api-Key,X-Amz-Security-Token,x-api-key,x-admin-secret",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Content-Type": "application/json",
}


def _json_response(status_code: int, body: Any) -> Dict[str, Any]:
    return {
        "statusCode": status_code,
        "headers": CORS_HEADERS,
        "body": json.dumps(body),
    }


def _header(event: Dict[str, Any], name: str) -> str:
    headers = event.get("headers") or {}
    target = name.lower()
    for k, v in headers.items():
        if str(k).lower() == target:
            return str(v or "").strip()
    return ""


def _query(event: Dict[str, Any], name: str) -> str:
    qs = event.get("queryStringParameters") or {}
    return str(qs.get(name) or "").strip()


def _verify_admin_secret(event: Dict[str, Any], expected_secret: str) -> bool:
    if not expected_secret:
        return False
    supplied = _header(event, "x-admin-secret") or _header(event, "x-secret-hash") or _query(event, "hash")
    if not supplied:
        return False
    return hmac.compare_digest(supplied, expected_secret)


def handle_request(
    event: Dict[str, Any],
    *,
    config_repo: Optional[GraderConfigRepository] = None,
    api_key_repo: Optional[ApiKeyLookupRepository] = None,
    game_source_repo: Optional[GameSourceRepository] = None,
    secret_hash: Optional[str] = None,
) -> Dict[str, Any]:
    method = str(event.get("httpMethod") or event.get("requestContext", {}).get("http", {}).get("method") or "GET").upper()
    path = str(event.get("path") or event.get("rawPath") or "").rstrip("/")

    if method == "OPTIONS":
        return _json_response(200, {"status": "OK"})

    cfg = config_repo or GraderConfigRepository()

    # Protected Admin routes: GET/POST /admin/grader-config
    if path.endswith("/admin/grader-config"):
        expected = secret_hash if secret_hash is not None else os.getenv("SecretHash", "")
        if not _verify_admin_secret(event, expected):
            return _json_response(403, {"message": "Forbidden: invalid admin secret"})

        if method == "GET":
            return _json_response(
                200,
                {
                    "backends": cfg.list_backends(),
                    "sources": cfg.list_sources(),
                },
            )

        if method == "POST":
            try:
                body = json.loads(event.get("body") or "{}")
            except json.JSONDecodeError:
                return _json_response(400, {"message": "Invalid JSON body"})

            kind = str(body.get("kind") or "").strip().upper()
            item_id = str(body.get("id") or "").strip()
            try:
                if kind == GraderConfigRepository.KIND_BACKEND:
                    if "enabled" not in body:
                        return _json_response(400, {"message": "'enabled' boolean is required for BACKEND"})
                    saved = cfg.set_backend(
                        item_id,
                        enabled=bool(body["enabled"]),
                        label=body.get("label"),
                        description=body.get("description"),
                        order=body.get("order"),
                    )
                    return _json_response(200, {"status": "UPDATED", "item": saved})

                if kind == GraderConfigRepository.KIND_PYTHON_SOURCE:
                    saved = cfg.set_source(
                        item_id,
                        enabled=body.get("enabled"),
                        source=body.get("source"),
                        label=body.get("label"),
                        description=body.get("description"),
                        order=body.get("order"),
                        starts_at=body.get("startsAt"),
                        ends_at=body.get("endsAt"),
                        allowed_emails=body.get("allowedEmails"),
                    )
                    return _json_response(200, {"status": "UPDATED", "item": saved})

                return _json_response(400, {"message": "kind must be 'BACKEND' or 'PYTHON_SOURCE'"})
            except ValueError as err:
                return _json_response(400, {"message": str(err)})

        return _json_response(405, {"message": f"Method {method} not allowed"})

    # Student discovery route: GET /grader-options
    if path.endswith("/grader-options"):
        email = ""
        api_key = _header(event, "x-api-key")
        if api_key:
            try:
                lookup = api_key_repo or ApiKeyLookupRepository()
                email = lookup.get_email(api_key)
            except ValueError:
                return _json_response(403, {"message": "Invalid API key"})

        preloaded_sources = cfg.list_sources()
        fallback_sources = []
        if not preloaded_sources:
            try:
                src_repo = game_source_repo or GameSourceRepository()
                if src_repo.get("game01"):
                    fallback_sources.append("game01")
            except Exception:
                pass

        options = cfg.list_available_options(
            email=email,
            ws_path="/ws",
            fallback_sources=fallback_sources,
            preloaded_sources=preloaded_sources,
        )
        return _json_response(200, options)

    return _json_response(404, {"message": f"Unknown route: {path}"})


def lambda_handler(event: Dict[str, Any], _context: Any) -> Dict[str, Any]:
    return handle_request(event)
