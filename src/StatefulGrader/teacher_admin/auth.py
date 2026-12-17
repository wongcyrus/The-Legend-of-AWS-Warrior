"""Audit logging and request metadata helpers for Cognito-authenticated Teacher Admin."""
from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
import hashlib
import json
import time
from typing import Any, Dict, List, Optional
import uuid

AUDIT_TTL_SECONDS = 365 * 86400
AWS_ACCOUNT_HISTORY_PK_PREFIX = "AWS_ACCOUNT_HISTORY#"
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
    """Return a short non-reversible SHA-256 hash of the caller IP for audit logs."""
    identity = (event.get("requestContext") or {}).get("identity") or {}
    source_ip = str(identity.get("sourceIp") or "").strip()
    if not source_ip:
        xff = header_value(event, "x-forwarded-for")
        source_ip = xff.split(",")[0].strip() if xff else ""
    if not source_ip:
        http_ctx = (event.get("requestContext") or {}).get("http") or {}
        source_ip = str(http_ctx.get("sourceIp") or "unknown").strip()
    return hashlib.sha256(source_ip.encode("utf-8")).hexdigest()[:24]


def write_audit(
    audit_table: Any,
    *,
    action: str,
    target: str,
    details: Optional[Dict[str, Any]] = None,
    ip_hash: str = "",
    actor: str = "",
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
        "actor": str(actor or ""),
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
            "actor": str(item.get("actor") or ""),
            "details": item.get("details") if isinstance(item.get("details"), dict) else {},
            "ipHash": str(item.get("ipHash") or ""),
            "createdAt": int(item.get("createdAt") or 0),
        }
        for item in items
    ]


def aws_account_history_pk(email: str) -> str:
    return f"{AWS_ACCOUNT_HISTORY_PK_PREFIX}{str(email or '').strip().lower()}"


def write_aws_account_history(
    audit_table: Any,
    *,
    email: str,
    event_type: str,
    account_id: str,
    auth_mode: str = "",
    role_arn: str = "",
    actor: str = "",
    reason: str = "",
    source: str = "",
    details: Optional[Dict[str, Any]] = None,
    now: Optional[int] = None,
) -> Dict[str, Any]:
    """Persist a permanent (no TTL) per-student AWS account bind/unbind history record."""
    now_sec = int(now if now is not None else time.time())
    iso = datetime.fromtimestamp(now_sec, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    sk = f"{iso}#{uuid.uuid4().hex[:8]}"
    safe_details = json.loads(json.dumps(details or {}, default=str))
    entry: Dict[str, Any] = {
        "pk": aws_account_history_pk(email),
        "sk": sk,
        "email": str(email or "").strip().lower(),
        "eventType": str(event_type or "").strip().upper(),
        "accountId": str(account_id or "").strip(),
        "authMode": str(auth_mode or "").strip(),
        "roleArn": str(role_arn or "").strip(),
        "actor": str(actor or "").strip(),
        "reason": str(reason or "").strip()[:300],
        "source": str(source or "").strip(),
        "details": safe_details,
        "createdAt": now_sec,
        "timestamp": iso,
    }
    audit_table.put_item(Item=entry)
    return entry


def list_student_aws_account_history(
    audit_table: Any,
    email: str,
    *,
    limit: int = 50,
) -> List[Dict[str, Any]]:
    """Query per-student AWS account bind/unbind history newest-first."""
    from boto3.dynamodb.conditions import Key

    capped = max(1, min(100, int(limit)))
    try:
        resp = audit_table.query(
            KeyConditionExpression=Key("pk").eq(aws_account_history_pk(email)),
            ScanIndexForward=False,
            Limit=capped,
        )
    except Exception:
        return []
    items = [_to_plain(i) for i in (resp.get("Items") or [])]
    return [
        {
            "timestamp": str(item.get("timestamp") or str(item.get("sk") or "").split("#", 1)[0]),
            "eventType": str(item.get("eventType") or ""),
            "accountId": str(item.get("accountId") or ""),
            "authMode": str(item.get("authMode") or ""),
            "roleArn": str(item.get("roleArn") or ""),
            "actor": str(item.get("actor") or ""),
            "reason": str(item.get("reason") or ""),
            "source": str(item.get("source") or ""),
            "details": item.get("details") if isinstance(item.get("details"), dict) else {},
            "createdAt": int(item.get("createdAt") or 0),
        }
        for item in items
    ]
