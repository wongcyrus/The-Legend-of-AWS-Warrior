"""REST endpoint for student grader discovery authenticated via Amazon Cognito."""
from __future__ import annotations

import json
import os
from typing import Any, Callable, Dict, Optional

from auth.jwt_verify import AuthError, extract_verified_user
from common.database.repositories import (
    GameSourceRepository,
    GraderConfigRepository,
)

CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,X-Amz-Date,Authorization,X-Amz-Security-Token",
    "Access-Control-Allow-Methods": "GET,OPTIONS",
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
}


def _json_response(status_code: int, body: Any) -> Dict[str, Any]:
    headers = dict(CORS_HEADERS)
    headers["Access-Control-Allow-Origin"] = os.getenv("ALLOWED_ORIGIN", "*").strip() or "*"
    return {
        "statusCode": status_code,
        "headers": headers,
        "body": json.dumps(body),
    }


def handle_request(
    event: Dict[str, Any],
    *,
    config_repo: Optional[GraderConfigRepository] = None,
    game_source_repo: Optional[GameSourceRepository] = None,
    verify_jwt: Optional[Callable[[str], Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    method = str(
        event.get("httpMethod")
        or event.get("requestContext", {}).get("http", {}).get("method")
        or "GET"
    ).upper()
    path = str(event.get("path") or event.get("rawPath") or "").rstrip("/")

    if method == "OPTIONS":
        return _json_response(200, {"status": "OK"})

    if path.endswith("/grader-options"):
        try:
            user = extract_verified_user(event, verify_jwt=verify_jwt)
        except AuthError as err:
            return _json_response(401, {"message": str(err) or "Authentication required"})

        email = user["email"]
        cfg = config_repo or GraderConfigRepository()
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
