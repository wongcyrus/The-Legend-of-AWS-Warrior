"""Authentication, session management, rate limiting, and audit logging for Teacher Admin."""
from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
import hashlib
import hmac
import json
import os
import secrets
import time
from typing import Any, Dict, List, Optional, Tuple
import uuid

MIN_ADMIN_PASSWORD_LEN = 12
SESSION_TTL_SECONDS = 2 * 3600
LOCKOUT_MAX_FAILURES = 5
LOCKOUT_WINDOW_SECONDS = 15 * 60
AUDIT_TTL_SECONDS = 365 * 86400
COOKIE_NAME = "aws_warrior_admin"
CSRF_HEADER_NAME = "x-requested-with"
CSRF_HEADER_VALUE = "AWSWarriorAdmin"


def _to_plain(value: Any) -> Any:
    if isinstance(value, Decimal):
        return int(value) if value % 1 == 0 else float(value)
    if isinstance(value, list):
        return [_to_plain(v) for v in value]
    if isinstance(value, dict):
        return {str(k): _to_plain(v) for k, v in value.items()}
    return value


def is_admin_configured(admin_password: Optional[str] = None) -> bool:
    """Return True only when an AdminPassword of at least 12 characters is configured."""
    raw = admin_password if admin_password is not None else os.getenv("ADMIN_PASSWORD", "")
    return isinstance(raw, str) and len(raw.strip()) >= MIN_ADMIN_PASSWORD_LEN


def verify_passphrase(candidate: str, expected: Optional[str] = None) -> bool:
    """Constant-time passphrase check against configured ADMIN_PASSWORD (never SecretHash)."""
    target = expected if expected is not None else os.getenv("ADMIN_PASSWORD", "")
    clean_expected = str(target or "").strip()
    if len(clean_expected) < MIN_ADMIN_PASSWORD_LEN:
        return False
    clean_candidate = str(candidate or "").strip()
    if not clean_candidate:
        return False
    return hmac.compare_digest(
        clean_candidate.encode("utf-8"),
        clean_expected.encode("utf-8"),
    )


def header_value(event: Dict[str, Any], name: str) -> str:
    """Read a header case-insensitively from an API Gateway event."""
    headers = event.get("headers") or {}
    target = name.lower()
    for key, val in headers.items():
        if str(key).lower() == target:
            return str(val or "")
    return ""


def require_csrf_header(event: Dict[str, Any], method: str) -> bool:
    """Require X-Requested-With: AWSWarriorAdmin on mutating requests."""
    if method.upper() in ("GET", "HEAD", "OPTIONS"):
        return True
    return header_value(event, CSRF_HEADER_NAME).strip() == CSRF_HEADER_VALUE


def extract_client_ip_hash(event: Dict[str, Any]) -> str:
    """Return a short non-reversible SHA-256 hash of the caller IP for throttling and audits."""
    identity = (event.get("requestContext") or {}).get("identity") or {}
    source_ip = str(identity.get("sourceIp") or "").strip()
    if not source_ip:
        xff = header_value(event, "x-forwarded-for")
        source_ip = xff.split(",")[0].strip() if xff else ""
    if not source_ip:
        http_ctx = (event.get("requestContext") or {}).get("http") or {}
        source_ip = str(http_ctx.get("sourceIp") or "unknown").strip()
    return hashlib.sha256(source_ip.encode("utf-8")).hexdigest()[:24]


def hash_token(token: str) -> str:
    """Return SHA-256 hex digest of a raw session token."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def extract_session_token(event: Dict[str, Any]) -> str:
    """Extract session token from the aws_warrior_admin Cookie (or Bearer fallback)."""
    cookie_header = header_value(event, "cookie")
    if cookie_header:
        for chunk in cookie_header.split(";"):
            part = chunk.strip()
            if "=" not in part:
                continue
            name, val = part.split("=", 1)
            if name.strip() == COOKIE_NAME and val.strip():
                return val.strip()
    auth = header_value(event, "authorization").strip()
    if auth.lower().startswith("bearer "):
        return auth[7:].strip()
    return ""


def build_session_cookie(token: str, *, max_age: int = SESSION_TTL_SECONDS) -> str:
    """Construct a strict SameSite=Strict HttpOnly Secure cookie scoped to /Admin."""
    return (
        f"{COOKIE_NAME}={token}; HttpOnly; Secure; SameSite=Strict; "
        f"Path=/Admin; Max-Age={max(0, int(max_age))}"
    )


def check_rate_limit(audit_table: Any, ip_hash: str, *, now: Optional[int] = None) -> Tuple[bool, int]:
    """Return (allowed, retry_after_seconds) for login attempts from this hashed IP."""
    now_sec = int(now if now is not None else time.time())
    resp = audit_table.get_item(Key={"pk": f"LOGIN_RATE#{ip_hash}", "sk": "META"})
    item = _to_plain(resp.get("Item") or {})
    locked_until = int(item.get("lockedUntil") or 0)
    if locked_until > now_sec:
        return False, max(1, locked_until - now_sec)
    return True, 0


def record_login_failure(audit_table: Any, ip_hash: str, *, now: Optional[int] = None) -> Tuple[int, int]:
    """Increment failed login attempts for this IP hash and lock out on threshold."""
    now_sec = int(now if now is not None else time.time())
    pk = f"LOGIN_RATE#{ip_hash}"
    resp = audit_table.get_item(Key={"pk": pk, "sk": "META"})
    item = _to_plain(resp.get("Item") or {})
    window_start = int(item.get("windowStart") or 0)
    failures = int(item.get("failures") or 0)
    if not window_start or now_sec - window_start > LOCKOUT_WINDOW_SECONDS:
        failures = 1
        window_start = now_sec
    else:
        failures += 1

    locked_until = 0
    if failures >= LOCKOUT_MAX_FAILURES:
        locked_until = now_sec + LOCKOUT_WINDOW_SECONDS

    audit_table.put_item(
        Item={
            "pk": pk,
            "sk": "META",
            "failures": failures,
            "windowStart": window_start,
            "lockedUntil": locked_until,
            "expiresAt": now_sec + LOCKOUT_WINDOW_SECONDS + 300,
        }
    )
    retry_after = max(0, locked_until - now_sec) if locked_until else 0
    return failures, retry_after


def clear_login_failures(audit_table: Any, ip_hash: str) -> None:
    """Clear login failure counter after successful authentication."""
    audit_table.delete_item(Key={"pk": f"LOGIN_RATE#{ip_hash}", "sk": "META"})


def create_session(audit_table: Any, ip_hash: str, *, now: Optional[int] = None) -> Tuple[str, int]:
    """Create a revocable server-side admin session and return (raw_token, expires_at)."""
    now_sec = int(now if now is not None else time.time())
    expires_at = now_sec + SESSION_TTL_SECONDS
    token = secrets.token_urlsafe(32)
    audit_table.put_item(
        Item={
            "pk": f"SESSION#{hash_token(token)}",
            "sk": "META",
            "ipHash": ip_hash,
            "createdAt": now_sec,
            "expiresAt": expires_at,
        }
    )
    return token, expires_at


def validate_session(audit_table: Any, token: str, *, now: Optional[int] = None) -> Optional[Dict[str, Any]]:
    """Return session metadata if token exists and is unexpired, else None."""
    clean = str(token or "").strip()
    if not clean:
        return None
    now_sec = int(now if now is not None else time.time())
    resp = audit_table.get_item(Key={"pk": f"SESSION#{hash_token(clean)}", "sk": "META"})
    item = _to_plain(resp.get("Item") or {})
    if not item or int(item.get("expiresAt") or 0) <= now_sec:
        return None
    return item


def revoke_session(audit_table: Any, token: str) -> None:
    """Delete an active admin session record immediately."""
    clean = str(token or "").strip()
    if not clean:
        return
    audit_table.delete_item(Key={"pk": f"SESSION#{hash_token(clean)}", "sk": "META"})


def write_audit(
    audit_table: Any,
    *,
    action: str,
    target: str,
    details: Optional[Dict[str, Any]] = None,
    ip_hash: str = "",
    now: Optional[int] = None,
) -> Dict[str, Any]:
    """Persist an administrative audit event with 1-year TTL."""
    now_sec = int(now if now is not None else time.time())
    iso = datetime.fromtimestamp(now_sec, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    sk = f"{iso}#{uuid.uuid4().hex[:8]}"
    safe_details = json.loads(json.dumps(details or {}, default=str))
    entry: Dict[str, Any] = {
        "pk": "AUDIT",
        "sk": sk,
        "action": str(action),
        "target": str(target),
        "details": safe_details,
        "ipHash": ip_hash,
        "createdAt": now_sec,
        "timestamp": iso,
        "expiresAt": now_sec + AUDIT_TTL_SECONDS,
    }
    audit_table.put_item(Item=entry)
    return entry


def list_audit(audit_table: Any, *, limit: int = 100) -> List[Dict[str, Any]]:
    """Query recent admin audit log items newest-first."""
    from boto3.dynamodb.conditions import Key

    capped = max(1, min(200, int(limit)))
    resp = audit_table.query(
        KeyConditionExpression=Key("pk").eq("AUDIT"),
        ScanIndexForward=False,
        Limit=capped,
    )
    items = [_to_plain(i) for i in (resp.get("Items") or [])]
    return [
        {
            "timestamp": str(item.get("timestamp") or str(item.get("sk") or "").split("#", 1)[0]),
            "action": str(item.get("action") or ""),
            "target": str(item.get("target") or ""),
            "details": item.get("details") if isinstance(item.get("details"), dict) else {},
            "ipHash": str(item.get("ipHash") or ""),
            "createdAt": int(item.get("createdAt") or 0),
        }
        for item in items
    ]
