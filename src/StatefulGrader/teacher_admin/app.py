"""Teacher Admin API Lambda handler covering all 6 classroom operations tabs."""
from __future__ import annotations

import base64
from datetime import datetime, timedelta, timezone
from decimal import Decimal
import hashlib
import hmac
import io
import json
import logging
import os
from pathlib import Path
import re
import secrets
from statistics import median
import tempfile
import time
from typing import Any, Callable, Dict, Iterable, List, Optional, Tuple
from urllib.parse import unquote, urlparse
import zipfile

import boto3
from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

from auth.jwt_verify import AuthError, extract_verified_user, is_teacher
from common.database.repositories import (
    DEFAULT_TARGET_ENVIRONMENT,
    ExecutionGuardRepository,
    GameSourceRepository,
    GraderConfigRepository,
    TaskStateRepository,
    VoiceWalletRewardRepository,
    normalize_target_environment,
)
from common.s3 import refresh_report_url
from multiplayer_handler import app as mp_app
from platform_api import app as platform_app
from teacher_admin.auth import (
    extract_client_ip_hash,
    header_value,
    list_audit,
    list_student_aws_account_history,
    require_csrf_header,
    write_audit,
    write_aws_account_history,
)
from teacher_admin.excel_export import XLSX_MIME_TYPE, build_xlsx_workbook

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)

_DEFAULT_DDB: Any = None
_DEFAULT_S3: Any = None
_DEFAULT_COGNITO: Any = None
_DEFAULT_MICROVM: Any = None
_DEFAULT_BEDROCK: Any = None

_EMAIL_RE = re.compile(r"^[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+$")
_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{1,100}$")
_GAME_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,40}$")
_CONCEPT_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{1,60}$")
_PLAYER_ID_RE = re.compile(r"^[a-f0-9]{12}$")

_VALID_VOICE_STATUSES = frozenset({"draft", "approved", "retired"})
_VALID_VOICE_LANGS = frozenset({"en-US", "zh-HK", "zh-CN"})
_VALID_SOURCE_HOSTS = frozenset({"docs.aws.amazon.com", "aws.amazon.com"})
_REQUIRED_TIMING_KEYS = (
    "setup_seconds_estimate",
    "check_seconds_estimate",
    "check_fail_seconds_estimate",
    "cleanup_seconds_estimate",
)
_MAX_UPLOAD_ZIP_BYTES = 50 * 1024 * 1024
_ACADEMY_TTL_SECONDS = 4 * 3600
_EXPIRING_SOON_SECONDS = 30 * 60

_BASE_HEADERS = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Type": "application/json",
}


def _ddb(resource: Any = None) -> Any:
    if resource is not None:
        return resource
    global _DEFAULT_DDB
    if _DEFAULT_DDB is None:
        _DEFAULT_DDB = boto3.resource("dynamodb")
    return _DEFAULT_DDB


def _s3(client: Any = None) -> Any:
    if client is not None:
        return client
    global _DEFAULT_S3
    if _DEFAULT_S3 is None:
        _DEFAULT_S3 = boto3.client("s3")
    return _DEFAULT_S3


def _cognito(client: Any = None) -> Any:
    if client is not None:
        return client
    global _DEFAULT_COGNITO
    if _DEFAULT_COGNITO is None:
        _DEFAULT_COGNITO = boto3.client("cognito-idp")
    return _DEFAULT_COGNITO


def _microvm(client: Any = None) -> Any:
    if client is not None:
        return client
    global _DEFAULT_MICROVM
    if _DEFAULT_MICROVM is None:
        _DEFAULT_MICROVM = boto3.client("lambda-microvms")
    return _DEFAULT_MICROVM


def _to_plain(value: Any) -> Any:
    if isinstance(value, Decimal):
        return int(value) if value % 1 == 0 else float(value)
    if isinstance(value, list):
        return [_to_plain(v) for v in value]
    if isinstance(value, dict):
        return {str(k): _to_plain(v) for k, v in value.items()}
    return value


def _to_int(value: Any, default: int = 0) -> int:
    if isinstance(value, Decimal):
        return int(value)
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _json_response(
    status_code: int,
    body: Any,
    *,
    extra_headers: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    headers = dict(_BASE_HEADERS)
    if extra_headers:
        headers.update(extra_headers)
    return {
        "statusCode": int(status_code),
        "headers": headers,
        "body": json.dumps(_to_plain(body), default=str),
    }


def _download_response(
    content: str,
    *,
    content_type: str,
    filename: str,
) -> Dict[str, Any]:
    return {
        "statusCode": 200,
        "headers": {
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Type": content_type,
            "Content-Disposition": f'attachment; filename="{filename}"',
        },
        "body": content,
    }


def _binary_download_response(
    content_bytes: bytes,
    *,
    content_type: str,
    filename: str,
) -> Dict[str, Any]:
    return {
        "statusCode": 200,
        "isBase64Encoded": True,
        "headers": {
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Type": content_type,
            "Content-Disposition": f'attachment; filename="{filename}"',
        },
        "body": base64.b64encode(content_bytes).decode("ascii"),
    }


_HKT_OFFSET = timedelta(hours=8)


def _parse_utc_dt(raw_ts: Any) -> Optional[datetime]:
    """Parse compact yyyyMMddHHmmss or ISO-8601 timestamp into UTC datetime."""
    text = str(raw_ts or "").strip()
    if not text:
        return None
    if len(text) == 14 and text.isdigit():
        try:
            return datetime.strptime(text, "%Y%m%d%H%M%S").replace(tzinfo=timezone.utc)
        except ValueError:
            pass
    normalized = text.replace(" ", "T")
    if normalized.endswith("Z"):
        normalized = normalized[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(normalized)
        return parsed.astimezone(timezone.utc) if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _format_utc_and_hkt(raw_ts: Any) -> Tuple[str, str]:
    """Parse stored Warrior timestamps into sortable UTC and HKT (UTC+8) strings."""
    text = str(raw_ts or "").strip()
    if not text:
        return "", ""
    dt = _parse_utc_dt(text)
    if dt is None:
        return text, ""
    return dt.strftime("%Y-%m-%d %H:%M:%S"), (dt + _HKT_OFFSET).strftime("%Y-%m-%d %H:%M:%S")


def _safe_report_key(log_url: Any) -> str:
    """Strip presigned query tokens from S3 report URLs for clean archival logs."""
    raw = str(log_url or "").strip()
    if not raw:
        return ""
    parsed = urlparse(raw)
    if parsed.scheme and parsed.path:
        return parsed.path.lstrip("/")
    return raw.split("?", 1)[0]


def _method(event: Dict[str, Any]) -> str:
    return str(
        event.get("httpMethod")
        or (event.get("requestContext") or {}).get("http", {}).get("method")
        or "GET"
    ).upper()


def _route_path(event: Dict[str, Any]) -> str:
    raw = str(
        event.get("path")
        or event.get("rawPath")
        or (event.get("requestContext") or {}).get("resourcePath")
        or "/"
    ).strip()
    if raw.startswith("/Admin/"):
        raw = raw[len("/Admin") :]
    elif raw == "/Admin":
        raw = "/"
    return raw.rstrip("/") or "/"


def _query(event: Dict[str, Any], name: str) -> str:
    qs = event.get("queryStringParameters") or {}
    val = qs.get(name)
    return "" if val is None else str(val)


def _json_body(event: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    raw = event.get("body")
    if raw is None or raw == "":
        return {}
    if event.get("isBase64Encoded"):
        try:
            raw = base64.b64decode(raw).decode("utf-8")
        except Exception:
            return None
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, dict) else None
    except (json.JSONDecodeError, TypeError):
        return None


def _scan_all(table: Any, **kwargs: Any) -> List[Dict[str, Any]]:
    items: List[Dict[str, Any]] = []
    params = dict(kwargs)
    while True:
        resp = table.scan(**params)
        items.extend(_to_plain(i) for i in (resp.get("Items") or []))
        last_key = resp.get("LastEvaluatedKey")
        if not last_key:
            break
        params["ExclusiveStartKey"] = last_key
    return items


def _query_all(table: Any, **kwargs: Any) -> List[Dict[str, Any]]:
    items: List[Dict[str, Any]] = []
    params = dict(kwargs)
    while True:
        resp = table.query(**params)
        items.extend(_to_plain(i) for i in (resp.get("Items") or []))
        last_key = resp.get("LastEvaluatedKey")
        if not last_key:
            break
        params["ExclusiveStartKey"] = last_key
    return items


def _parse_test_key(raw_test: str) -> Tuple[str, str]:
    text = str(raw_test or "").strip()
    if text.startswith("stateful:"):
        parts = text.split(":", 2)
        if len(parts) == 3:
            return parts[1], parts[2]
        return "", parts[1]
    return "", text


def csv_cell(value: Any) -> str:
    """Escape CSV field and neutralize Excel/Sheets formula injection."""
    text = "" if value is None else str(value)
    if text and text[0] in ("=", "+", "-", "@", "\t", "\r"):
        text = "'" + text
    if any(ch in text for ch in (",", '"', "\n", "\r")):
        return '"' + text.replace('"', '""') + '"'
    return text


def mask_api_key(api_key: str) -> str:
    """Return a masked display string preserving only outer characters."""
    text = str(api_key or "")
    if len(text) <= 8:
        return "****"
    return f"{text[:4]}...{text[-4:]}"


def _classify_aws_credential(item: Dict[str, Any], now_dt: datetime) -> Dict[str, Any]:
    """Classify an AwsAccountTable metadata projection without reading secret fields."""
    raw_time = str(item.get("Time") or "")
    account_id = str(item.get("AwsAccountNumber") or "")
    auth_mode = str(item.get("AuthMode") or "").strip().lower()
    role_arn = str(item.get("RoleArn") or "").strip()
    if not auth_mode and role_arn:
        auth_mode = "cross_account_role"
    saved_dt = platform_app._parse_saved_time_utc(raw_time)
    saved_iso = saved_dt.isoformat().replace("+00:00", "Z") if saved_dt else None
    if auth_mode in ("cross_account_role", "iam_key"):
        return {
            "status": "valid" if (account_id or role_arn) else "missing",
            "accountId": account_id,
            "authMode": auth_mode,
            "roleArn": role_arn,
            "savedAt": saved_iso,
            "estimatedRemainingSeconds": None,
        }
    if not saved_dt:
        return {
            "status": "unknown" if account_id else "missing",
            "accountId": account_id,
            "authMode": auth_mode or ("sts_temp" if account_id else ""),
            "roleArn": role_arn,
            "savedAt": None,
            "estimatedRemainingSeconds": None,
        }
    age = max(0, int((now_dt - saved_dt).total_seconds()))
    remaining = max(0, _ACADEMY_TTL_SECONDS - age)
    if remaining == 0:
        status = "expired"
    elif remaining <= _EXPIRING_SOON_SECONDS:
        status = "expiringSoon"
    else:
        status = "valid"
    return {
        "status": status,
        "accountId": account_id,
        "authMode": auth_mode or "sts_temp",
        "roleArn": role_arn,
        "savedAt": saved_iso,
        "estimatedRemainingSeconds": remaining,
    }


def _load_voice_services() -> List[Dict[str, str]]:
    here = Path(__file__).resolve().parent
    bundled = here / "voice_services.json"
    if bundled.is_file():
        try:
            data = json.loads(bundled.read_text(encoding="utf-8"))
            if isinstance(data, list):
                return [
                    {"serviceId": str(d["serviceId"]), "label": str(d.get("label") or d["serviceId"])}
                    for d in data
                    if isinstance(d, dict) and d.get("serviceId")
                ]
        except Exception:
            pass
    activities_path = here.parents[1] / "VoicePractice" / "activities.json"
    if activities_path.is_file():
        try:
            activities = json.loads(activities_path.read_text(encoding="utf-8"))
            seen: Dict[str, str] = {}
            for row in activities:
                sid = str(row.get("serviceId") or "").strip()
                if sid and sid not in seen:
                    seen[sid] = str(row.get("label") or sid)
            return [{"serviceId": sid, "label": lbl} for sid, lbl in sorted(seen.items())]
        except Exception:
            pass
    return []


def _cfg(deps: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "stack_name": deps.get("stack_name") or os.getenv("STACK_NAME", "AWSWarrior"),
        "rest_api_id": deps.get("rest_api_id") or os.getenv("REST_API_ID", ""),
        "cognito_user_pool_id": deps.get("cognito_user_pool_id") if deps.get("cognito_user_pool_id") is not None else os.getenv("COGNITO_USER_POOL_ID", ""),
        "cognito_client_id": deps.get("cognito_client_id") if deps.get("cognito_client_id") is not None else os.getenv("COGNITO_CLIENT_ID", ""),
        "audit_table": deps.get("audit_table_name") or os.getenv("ADMIN_AUDIT_TABLE", "AdminAuditTable"),
        "aws_account_table": deps.get("aws_account_table_name") or os.getenv("AWS_ACCOUNT_TABLE", "AwsAccountTable"),
        "passed_table": deps.get("passed_table_name") or os.getenv("PASSED_TEST_TABLE", "PassedTestTable"),
        "failed_table": deps.get("failed_table_name") or os.getenv("FAILED_TEST_TABLE", "FailedTestTable"),
        "task_state_table": deps.get("task_state_table_name") or os.getenv("TASK_STATE_TABLE", "TaskStateTable"),
        "game_source_table": deps.get("game_source_table_name") or os.getenv("GAME_SOURCE_TABLE", "GameSourceTable"),
        "game_source_bucket": deps.get("game_source_bucket") or os.getenv("GAME_SOURCE_BUCKET", ""),
        "grader_config_table": deps.get("grader_config_table_name") or os.getenv("GRADER_CONFIG_TABLE", "GraderConfigTable"),
        "report_bucket": deps.get("report_bucket") or os.getenv("TEST_RESULT_BUCKET", ""),
        "session_table": deps.get("session_table_name") if deps.get("session_table_name") is not None else os.getenv("GAME_SESSION_TABLE", ""),
        "guard_table": deps.get("guard_table_name") if deps.get("guard_table_name") is not None else os.getenv("EXECUTION_GUARD_TABLE", ""),
        "voice_table": deps.get("voice_table_name") if deps.get("voice_table_name") is not None else os.getenv("VOICE_PRACTICE_TABLE", ""),
        "mp_room_table": deps.get("mp_room_table_name") if deps.get("mp_room_table_name") is not None else os.getenv("MP_ROOM_TABLE", ""),
        "mp_image_arn": deps.get("mp_image_arn") if deps.get("mp_image_arn") is not None else os.getenv("MP_MICROVM_IMAGE_ARN", ""),
        "mp_guardrail_id": deps.get("mp_guardrail_id") if deps.get("mp_guardrail_id") is not None else os.getenv("MP_NAME_GUARDRAIL_ID", ""),
        "mp_guardrail_version": deps.get("mp_guardrail_version") if deps.get("mp_guardrail_version") is not None else os.getenv("MP_NAME_GUARDRAIL_VERSION", ""),
        "mp_allowed_rooms": deps.get("mp_allowed_rooms") if deps.get("mp_allowed_rooms") is not None else os.getenv("MP_ALLOWED_ROOMS", "cloudlands"),
        "mp_blocklist_env": deps.get("mp_blocklist_env") if deps.get("mp_blocklist_env") is not None else os.getenv("MP_NAME_BLOCKLIST", ""),
    }


_DOMAIN_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$")
_LOCAL_PART_RE = re.compile(r"^[a-zA-Z0-9._+-]{1,64}$")
_PREFIX_RE = re.compile(r"^[a-zA-Z0-9._-]{1,32}$")
_VALID_ROLES = ("student", "teacher")


def _normalize_email(raw: Any) -> str:
    text = str(raw or "").strip().lower()
    if not text or "@" not in text or not _EMAIL_RE.match(text):
        return ""
    return text


def _normalize_domain(raw: Any, *, default: str) -> str:
    text = str(raw or "").strip().lower().lstrip("@")
    if not text:
        return default
    return text if _DOMAIN_RE.match(text) else ""


def _generate_temp_password(length: int = 14) -> str:
    """Generate a high-entropy password meeting Cognito policy without ambiguous chars."""
    upper = "ABCDEFGHJKLMNPQRSTUVWXYZ"
    lower = "abcdefghijkmnopqrstuvwxyz"
    digits = "23456789"
    symbols = "!@#$%^&*_+"
    body = [
        secrets.choice(upper),
        secrets.choice(lower),
        secrets.choice(lower),
        secrets.choice(digits),
        secrets.choice(digits),
        secrets.choice(symbols),
    ] + [secrets.choice(upper + lower + digits + symbols) for _ in range(max(4, length - 7))]
    secrets.SystemRandom().shuffle(body)
    return secrets.choice(upper) + "".join(body)


def _cognito_attr(user_obj: Dict[str, Any], name: str) -> str:
    for attr in user_obj.get("Attributes") or []:
        if attr.get("Name") == name:
            return str(attr.get("Value") or "").strip()
    return ""


def _list_cognito_users(cognito_client: Any, user_pool_id: str) -> List[Dict[str, Any]]:
    if not user_pool_id:
        return []
    client = _cognito(cognito_client)
    teacher_usernames: set[str] = set()
    try:
        token: Optional[str] = None
        while True:
            kw: Dict[str, Any] = {"UserPoolId": user_pool_id, "GroupName": "teachers", "Limit": 60}
            if token:
                kw["NextToken"] = token
            resp = client.list_users_in_group(**kw)
            for u in resp.get("Users") or []:
                uname = str(u.get("Username") or "").strip()
                if uname:
                    teacher_usernames.add(uname)
            token = resp.get("NextToken")
            if not token:
                break
    except Exception as exc:
        logger.warning("Failed listing Cognito teachers group: %s", type(exc).__name__)

    users: List[Dict[str, Any]] = []
    try:
        token = None
        while True:
            kw = {"UserPoolId": user_pool_id, "Limit": 60}
            if token:
                kw["PaginationToken"] = token
            resp = client.list_users(**kw)
            for u in resp.get("Users") or []:
                uname = str(u.get("Username") or "").strip()
                email = _cognito_attr(u, "email").lower() or (uname.lower() if "@" in uname else "")
                is_t = uname in teacher_usernames
                created = u.get("UserCreateDate")
                created_iso = created.isoformat() if hasattr(created, "isoformat") else str(created or "")
                modified = u.get("UserLastModifiedDate")
                modified_iso = modified.isoformat() if hasattr(modified, "isoformat") else str(modified or "")
                users.append(
                    {
                        "username": uname,
                        "email": email,
                        "emailVerified": _cognito_attr(u, "email_verified").lower() == "true",
                        "status": str(u.get("UserStatus") or ""),
                        "enabled": bool(u.get("Enabled", True)),
                        "isTeacher": is_t,
                        "groups": ["teachers", "students"] if is_t else ["students"],
                        "createdAt": created_iso,
                        "updatedAt": modified_iso,
                    }
                )
            token = resp.get("PaginationToken")
            if not token:
                break
    except Exception as exc:
        logger.warning("Failed listing Cognito users: %s", type(exc).__name__)
    return users


def _scan_aws_account_statuses(ddb: Any, table_name: str, now_dt: datetime) -> Dict[str, Dict[str, Any]]:
    tbl = ddb.Table(table_name)
    # Projection explicitly omits AccessKeyId, SecretAccessKey, and SessionToken.
    items = _scan_all(
        tbl,
        ProjectionExpression="#u, #t, AwsAccountNumber",
        ExpressionAttributeNames={"#u": "User", "#t": "Time"},
    )
    return {
        str(it.get("User") or "").strip().lower(): _classify_aws_credential(it, now_dt)
        for it in items
        if str(it.get("User") or "").strip()
    }


def _voice_player_summary(ddb: Any, voice_table_name: str, owner_to_email: Dict[str, str]) -> Dict[str, Dict[str, Any]]:
    summary: Dict[str, Dict[str, Any]] = {
        email: {"mp": 0, "readingPassed": 0, "qaPassed": 0, "activeCooldowns": 0}
        for email in owner_to_email.values()
    }
    if not voice_table_name:
        return summary
    now_sec = int(time.time())
    cooldown_sec = 7 * 24 * 3600
    tbl = ddb.Table(voice_table_name)
    for owner, email in owner_to_email.items():
        rows = _query_all(tbl, KeyConditionExpression=Key("PK").eq(f"PLAYER#{owner}"))
        for row in rows:
            sk = str(row.get("SK") or "")
            if sk == "WALLET":
                summary[email]["mp"] = _to_int(row.get("mp"), 0)
            elif sk.startswith("ACTIVITY#"):
                act_id = sk[len("ACTIVITY#") :]
                completed = bool(row.get("completed"))
                last_pass = _to_int(row.get("lastPassedAt") or row.get("completedAt"), 0)
                if completed:
                    if act_id.startswith("qa:"):
                        summary[email]["qaPassed"] += 1
                    else:
                        summary[email]["readingPassed"] += 1
                    if last_pass and last_pass + cooldown_sec > now_sec:
                        summary[email]["activeCooldowns"] += 1
    return summary


def _handle_overview(ddb: Any, cognito_client: Any, cfg: Dict[str, Any], vm_client: Any, now_dt: datetime) -> Dict[str, Any]:
    cognito_users = _list_cognito_users(cognito_client, cfg["cognito_user_pool_id"])
    passed_rows = _scan_all(ddb.Table(cfg["passed_table"]))
    failed_rows = _scan_all(ddb.Table(cfg["failed_table"]))
    cred_map = _scan_aws_account_statuses(ddb, cfg["aws_account_table"], now_dt)

    cred_counts = {"valid": 0, "expiringSoon": 0, "expired": 0, "unknown": 0}
    for info in cred_map.values():
        st = info["status"]
        if st in cred_counts:
            cred_counts[st] += 1

    active_students = {str(r.get("User") or "").strip().lower() for r in passed_rows if r.get("User")}
    known_emails = {u["email"] for u in cognito_users if u.get("email")} | active_students | set(cred_map.keys())
    teachers_count = sum(1 for u in cognito_users if u.get("isTeacher"))
    cfg_repo = GraderConfigRepository(table_name=cfg["grader_config_table"], dynamodb=ddb)
    sources = cfg_repo.list_sources() if cfg["grader_config_table"] else []

    mp_info: Dict[str, Any] = {"available": bool(cfg["mp_room_table"])}
    if cfg["mp_room_table"]:
        room_tbl = ddb.Table(cfg["mp_room_table"])
        all_mp = _scan_all(room_tbl)
        runtime_cfg = next((i for i in all_mp if i.get("roomId") == mp_app.RUNTIME_CONFIG_ROOM_ID), {})
        disabled = runtime_cfg.get("enabled") is False
        profiles = [i for i in all_mp if str(i.get("roomId") or "").startswith(mp_app.PROFILE_ROOM_PREFIX)]
        active_vms: List[Dict[str, Any]] = []
        if cfg["mp_image_arn"]:
            try:
                active_vms = mp_app._list_active_microvms(_microvm(vm_client), cfg["mp_image_arn"])
            except Exception:
                active_vms = []
        running_count = sum(1 for vm in active_vms if vm.get("state") == "RUNNING")
        mp_info.update(
            {
                "enabled": not disabled,
                "activeMicrovmCount": len(active_vms),
                "runningMicrovmCount": running_count,
                "savedProfileCount": len(profiles),
                "estimatedHourlyBaselineUsd": round(running_count * 0.063, 3),
            }
        )

    voice_info: Dict[str, Any] = {"available": bool(cfg["voice_table"])}
    if cfg["voice_table"]:
        q_rows = _query_all(ddb.Table(cfg["voice_table"]), KeyConditionExpression=Key("PK").eq("QUESTION_BANK"))
        counts = {"approved": 0, "draft": 0, "retired": 0}
        covered: set[str] = set()
        for q in q_rows:
            st = str(q.get("status") or "draft")
            if st in counts:
                counts[st] += 1
            if st == "approved" and q.get("serviceId"):
                covered.add(str(q["serviceId"]))
        voice_info.update(
            {
                **counts,
                "total": len(q_rows),
                "coveredServices": len(covered),
                "totalServices": len(_load_voice_services()),
            }
        )

    return _json_response(
        200,
        {
            "stackName": cfg["stack_name"],
            "studentsCount": len(known_emails),
            "usersCount": len(cognito_users) if cognito_users else len(known_emails),
            "teachersCount": teachers_count,
            "selfSignUpEnabled": False,
            "passkeysEnabled": True,
            "awsCredentials": cred_counts,
            "missions": {
                "totalPassed": len(passed_rows),
                "totalFailedRows": len(failed_rows),
                "activeStudents": len(active_students),
            },
            "labPacks": {
                "total": len(sources),
                "enabled": sum(1 for s in sources if s.get("enabled", True)),
            },
            "multiplayer": mp_info,
            "voice": voice_info,
        },
    )


def _detect_integrity_flags(
    *,
    rows_by_email: Dict[str, Dict[str, Any]],
    task_ids: Iterable[str],
    failures_by_email_task: Dict[Tuple[str, str], List[Dict[str, Any]]],
    hint_unlocks_by_email_task: Dict[Tuple[str, str], Dict[str, str]],
    resets_by_email_task: Dict[Tuple[str, str], int],
    game_label: str,
) -> List[Dict[str, Any]]:
    """Run deterministic academic-integrity checks over existing DynamoDB grading telemetry."""
    flags: List[Dict[str, Any]] = []
    seen_keys: set[Tuple[str, str, str, str]] = set()

    def add_flag(
        severity: str,
        flag_type: str,
        email: str,
        related_email: str,
        task_id: str,
        evidence: str,
        detected_at_hkt: str,
    ) -> None:
        dedup_key = (flag_type, email.lower(), related_email.lower(), task_id)
        if dedup_key in seen_keys:
            return
        seen_keys.add(dedup_key)
        flags.append(
            {
                "severity": severity,
                "flagType": flag_type,
                "email": email,
                "relatedEmail": related_email,
                "pack": game_label,
                "task": task_id,
                "evidence": evidence,
                "detectedAtHkt": detected_at_hkt,
            }
        )

    # 1. Shared AWS Account ID across multiple distinct students (HIGH)
    acct_to_emails: Dict[str, List[Dict[str, Any]]] = {}
    for entry in rows_by_email.values():
        acct = str(entry.get("awsAccountId") or "").strip()
        if acct:
            acct_to_emails.setdefault(acct, []).append(entry)
    for acct, group in sorted(acct_to_emails.items()):
        if len(group) < 2:
            continue
        sorted_group = sorted(group, key=lambda e: e["email"].lower())
        all_emails = ", ".join(e["email"] for e in sorted_group)
        for entry in sorted_group:
            peers = ", ".join(e["email"] for e in sorted_group if e["email"] != entry["email"])
            add_flag(
                "HIGH",
                "SHARED_AWS_ACCOUNT",
                entry["email"],
                peers,
                "ALL",
                f"AwsAccountNumber {acct} shared among {len(sorted_group)} students ({all_emails})",
                entry.get("lastPassTimeHkt") or "",
            )

    # Collect per-task cohort solve-time distributions for ultra-fast anomaly baseline
    solve_times_by_task: Dict[str, List[int]] = {}
    passed_finishers_by_task: Dict[str, List[Tuple[datetime, Dict[str, Any], Dict[str, Any]]]] = {}
    for entry in rows_by_email.values():
        for tid, cell in entry["tasks"].items():
            if cell.get("status") != "passed":
                continue
            s_sec = cell.get("solveSeconds")
            if isinstance(s_sec, int):
                solve_times_by_task.setdefault(tid, []).append(s_sec)
            p_dt = _parse_utc_dt(cell.get("utcTime"))
            if p_dt is not None:
                passed_finishers_by_task.setdefault(tid, []).append((p_dt, entry, cell))

    # 2. Scout-Follower Hint Sharing (HIGH): A unlocks -50% hint, B passes without hint shortly after
    scout_follower_matches: Dict[Tuple[str, str], List[Tuple[str, int, Optional[int], str]]] = {}
    for tid in sorted(task_ids):
        scouts: List[Tuple[str, str, datetime]] = []
        for (em_l, t_k), info in hint_unlocks_by_email_task.items():
            if t_k != tid:
                continue
            u_dt = _parse_utc_dt(info.get("utc"))
            if u_dt is not None and em_l in rows_by_email:
                scouts.append((em_l, rows_by_email[em_l]["email"], u_dt))
        if not scouts:
            continue
        for p_dt, follower_entry, f_cell in passed_finishers_by_task.get(tid, []):
            if f_cell.get("hintUsed") or _to_int(f_cell.get("failsBeforePass"), 0) != 0:
                continue
            f_em_l = follower_entry["email"].lower()
            for s_em_l, _s_em, u_dt in scouts:
                if s_em_l == f_em_l:
                    continue
                delta = int((p_dt - u_dt).total_seconds())
                if 0 < delta <= 900:
                    scout_follower_matches.setdefault((s_em_l, f_em_l), []).append(
                        (tid, delta, f_cell.get("solveSeconds"), f_cell.get("hktTime") or "")
                    )

    for (s_em_l, f_em_l), matches in sorted(scout_follower_matches.items()):
        scout_email = rows_by_email[s_em_l]["email"]
        follower_email = rows_by_email[f_em_l]["email"]
        strong_single = any(delta <= 120 and (solve_s is not None and solve_s <= 90) for _, delta, solve_s, _ in matches)
        if len(matches) >= 2 or strong_single:
            detail_str = "; ".join(f"{t} (+{d}s after scout hint)" for t, d, _, _ in matches)
            last_hkt = matches[-1][3]
            tasks_str = ", ".join(t for t, _, _, _ in matches)
            add_flag(
                "HIGH",
                "SCOUT_FOLLOWER_HINT_SHARE",
                follower_email,
                scout_email,
                tasks_str if len(matches) == 1 else f"{len(matches)} tasks",
                f"{follower_email} passed clean without hint shortly after {scout_email} unlocked -50% guide: {detail_str}",
                last_hkt,
            )

    # 3. Synchronized Pass Clusters (<= 90s apart on >= 2 tasks)
    pair_sync_events: Dict[Tuple[str, str], List[Tuple[str, int, str]]] = {}
    for tid, finishers in passed_finishers_by_task.items():
        finishers_sorted = sorted(finishers, key=lambda x: (x[0], x[1]["email"].lower()))
        for i in range(len(finishers_sorted)):
            dt_a, ent_a, cell_a = finishers_sorted[i]
            for j in range(i + 1, len(finishers_sorted)):
                dt_b, ent_b, _cell_b = finishers_sorted[j]
                diff = int((dt_b - dt_a).total_seconds())
                if diff > 90:
                    break
                em_a_l, em_b_l = ent_a["email"].lower(), ent_b["email"].lower()
                if em_a_l == em_b_l:
                    continue
                pair = (min(em_a_l, em_b_l), max(em_a_l, em_b_l))
                pair_sync_events.setdefault(pair, []).append((tid, diff, cell_a.get("hktTime") or ""))

    for (em_a_l, em_b_l), events in sorted(pair_sync_events.items()):
        if len(events) < 2:
            continue
        em_a = rows_by_email[em_a_l]["email"]
        em_b = rows_by_email[em_b_l]["email"]
        sev = "HIGH" if len(events) >= 3 else "MEDIUM"
        ev_str = "; ".join(f"{t} ({d}s apart)" for t, d, _ in events)
        add_flag(
            sev,
            "SYNC_PASS_CLUSTER",
            em_a,
            em_b,
            f"{len(events)} tasks",
            f"Passed {len(events)} same task(s) within 90s of each other: {ev_str}",
            events[-1][2],
        )

    # 4. Per-student anomalies (ULTRA_FAST_SOLVE, HINT_RESET_ATTEMPT, FAILURE_SPAM, ZERO_FAIL_CLEAN_SWEEP)
    for em_l, entry in rows_by_email.items():
        email = entry["email"]
        for tid, cell in sorted(entry["tasks"].items()):
            if cell.get("status") == "passed":
                s_sec = cell.get("solveSeconds")
                fails_before = _to_int(cell.get("failsBeforePass"), 0)
                cohort_times = solve_times_by_task.get(tid, [])
                med_t = int(round(median(cohort_times))) if cohort_times else None
                is_fast = False
                if isinstance(s_sec, int) and not cell.get("hintUsed") and fails_before == 0:
                    if s_sec <= 45:
                        is_fast = True
                    elif len(cohort_times) >= 3 and med_t and s_sec <= 90 and s_sec < 0.20 * med_t:
                        is_fast = True
                if is_fast:
                    med_note = f" (cohort median {med_t}s)" if med_t else ""
                    add_flag(
                        "MEDIUM",
                        "ULTRA_FAST_SOLVE",
                        email,
                        "",
                        tid,
                        f"Solved in {s_sec}s with 0 prior fails and no hint{med_note}",
                        cell.get("hktTime") or "",
                    )

            resets_on_task = resets_by_email_task.get((em_l, tid), 0)
            if (em_l, tid) in hint_unlocks_by_email_task and resets_on_task >= 1:
                add_flag(
                    "MEDIUM",
                    "HINT_RESET_ATTEMPT",
                    email,
                    "",
                    tid,
                    f"Unlocked Detailed Guide (-50% penalty) and reset task {resets_on_task} time(s)",
                    hint_unlocks_by_email_task[(em_l, tid)].get("hkt") or cell.get("hktTime") or "",
                )

            task_fails = failures_by_email_task.get((em_l, tid), [])
            if len(task_fails) >= 5:
                add_flag(
                    "LOW",
                    "FAILURE_SPAM",
                    email,
                    "",
                    tid,
                    f"{len(task_fails)} failed grading submissions recorded on {tid}",
                    task_fails[-1].get("timeHkt") or "",
                )
            elif len(task_fails) >= 3:
                dts = [dt for dt in (_parse_utc_dt(f.get("timeUtc")) for f in task_fails) if dt is not None]
                dts.sort()
                burst = any(int((dts[k + 2] - dts[k]).total_seconds()) <= 180 for k in range(len(dts) - 2))
                if burst:
                    add_flag(
                        "LOW",
                        "FAILURE_SPAM",
                        email,
                        "",
                        tid,
                        f"3+ rapid failed submissions within 180s on {tid} ({len(task_fails)} total fails)",
                        task_fails[-1].get("timeHkt") or "",
                    )

        if _to_int(entry.get("totalResets"), 0) >= 3 and not any(
            f["flagType"] == "HINT_RESET_ATTEMPT" and f["email"].lower() == em_l for f in flags
        ):
            add_flag(
                "MEDIUM",
                "HINT_RESET_ATTEMPT",
                email,
                "",
                "ALL",
                f"High task reset count ({entry['totalResets']} resets across pack)",
                entry.get("lastPassTimeHkt") or "",
            )

        if entry["passedCount"] >= 4 and entry["totalFailEvents"] == 0 and entry["guidedCount"] == 0:
            add_flag(
                "LOW",
                "ZERO_FAIL_CLEAN_SWEEP",
                email,
                "",
                "ALL",
                f"{entry['passedCount']} Challenge passes with 0 failed attempts and 0 guides unlocked",
                entry.get("lastPassTimeHkt") or "",
            )

    sev_order = {"HIGH": 0, "MEDIUM": 1, "LOW": 2}
    flags.sort(key=lambda f: (sev_order.get(f["severity"], 9), f["flagType"], f["email"].lower(), f["task"]))
    return flags


def _build_gradebook(ddb: Any, cognito_client: Any, cfg: Dict[str, Any], *, game_filter: str) -> Dict[str, Any]:
    cognito_users = _list_cognito_users(cognito_client, cfg["cognito_user_pool_id"])
    passed_rows = _scan_all(ddb.Table(cfg["passed_table"]))
    failed_rows = _scan_all(ddb.Table(cfg["failed_table"]))
    state_rows = _scan_all(ddb.Table(cfg["task_state_table"]))
    acct_by_email: Dict[str, str] = {}
    if cfg.get("aws_account_table"):
        cred_map = _scan_aws_account_statuses(ddb, cfg["aws_account_table"], datetime.now(timezone.utc))
        for em_l, info in cred_map.items():
            acct_by_email[em_l] = str(info.get("accountId") or "").strip()

    emails: Dict[str, str] = {}
    for u in cognito_users:
        em = str(u.get("email") or "").strip()
        if em:
            emails[em.lower()] = em
    for em_l in acct_by_email:
        if em_l and em_l not in emails:
            emails[em_l] = em_l
    for row in passed_rows + failed_rows:
        em = str(row.get("User") or "").strip()
        if em and em.lower() not in emails:
            emails[em.lower()] = em

    owner_to_email = {
        VoiceWalletRewardRepository.owner_id(em): em_lower
        for em_lower, em in emails.items()
    }
    voice_by_email = _voice_player_summary(ddb, cfg["voice_table"], owner_to_email)

    rows_by_email: Dict[str, Dict[str, Any]] = {
        em_lower: {
            "email": em,
            "awsAccountId": acct_by_email.get(em_lower, ""),
            "passedCount": 0,
            "guidedCount": 0,
            "failedCount": 0,
            "totalFailEvents": 0,
            "totalResets": 0,
            "medianSolveSec": None,
            "integrityFlagCount": 0,
            "highFlagCount": 0,
            "integrityFlagsSummary": "",
            "tasks": {},
            "voice": voice_by_email.get(em_lower, {"mp": 0, "readingPassed": 0, "qaPassed": 0, "activeCooldowns": 0}),
        }
        for em_lower, em in emails.items()
    }
    task_ids: set[str] = set()
    started_by_email_task: Dict[Tuple[str, str], Tuple[str, str]] = {}
    hint_unlocks_by_email_task: Dict[Tuple[str, str], Dict[str, str]] = {}
    resets_by_email_task: Dict[Tuple[str, str], int] = {}

    for row in state_rows:
        em_lower = str(row.get("email") or "").strip().lower()
        if em_lower not in rows_by_email:
            continue
        sk = str(row.get("gameTask") or "")
        if sk.startswith("HINT_USED#"):
            rest = sk[len("HINT_USED#") :]
            if "#" not in rest:
                continue
            pack, task_id = rest.split("#", 1)
            if game_filter and pack != game_filter:
                continue
            task_ids.add(task_id)
            u_utc, u_hkt = _format_utc_and_hkt(str(row.get("unlocked_at") or ""))
            if u_utc:
                hint_unlocks_by_email_task[(em_lower, task_id)] = {"utc": u_utc, "hkt": u_hkt}
            continue
        if "#" not in sk:
            continue
        pack, task_id = sk.split("#", 1)
        if game_filter and pack != game_filter:
            continue
        task_ids.add(task_id)
        resets_val = _to_int(row.get("reset_count"), 0)
        if resets_val:
            resets_by_email_task[(em_lower, task_id)] = max(resets_by_email_task.get((em_lower, task_id), 0), resets_val)

        phase_states = row.get("phase_states") or {}
        ready_at = ""
        if isinstance(phase_states, dict) and isinstance(phase_states.get("ready"), dict):
            ready_at = str(phase_states["ready"].get("passed_at") or "")
        raw_start = ready_at or str(row.get("created_at") or "")
        s_utc, s_hkt = _format_utc_and_hkt(raw_start)
        if s_utc:
            started_by_email_task[(em_lower, task_id)] = (s_utc, s_hkt)

        if row.get("detailed_instruction_unlocked") and (em_lower, task_id) not in hint_unlocks_by_email_task:
            u_utc, u_hkt = _format_utc_and_hkt(str(row.get("detailed_instruction_unlocked_at") or ""))
            if u_utc:
                hint_unlocks_by_email_task[(em_lower, task_id)] = {"utc": u_utc, "hkt": u_hkt}

        status = str(row.get("status") or "")
        if status and status not in ("not_started", "completed"):
            utc_str, hkt_str = _format_utc_and_hkt(str(row.get("updated_at") or ""))
            rows_by_email[em_lower]["tasks"].setdefault(
                task_id,
                {
                    "status": "in_progress",
                    "pack": pack,
                    "stateStatus": status,
                    "hintUsed": bool(row.get("detailed_instruction_unlocked")),
                    "timestamp": str(row.get("updated_at") or ""),
                    "utcTime": utc_str,
                    "hktTime": hkt_str,
                },
            )

    # Collect ALL raw failure events chronologically per (email, task) before summarizing latest fail
    failures_by_email_task: Dict[Tuple[str, str], List[Dict[str, Any]]] = {}
    for row in sorted(failed_rows, key=lambda r: str(r.get("Time") or r.get("TestTime") or "")):
        em_lower = str(row.get("User") or "").strip().lower()
        if em_lower not in rows_by_email:
            continue
        pack, task_id = _parse_test_key(str(row.get("Test") or ""))
        if game_filter and pack and pack != game_filter:
            continue
        task_ids.add(task_id)
        raw_t = str(row.get("Time") or row.get("TestTime") or "")
        utc_str, hkt_str = _format_utc_and_hkt(raw_t)
        failures_by_email_task.setdefault((em_lower, task_id), []).append(
            {
                "email": rows_by_email[em_lower]["email"],
                "pack": pack or (game_filter or "all"),
                "task": task_id,
                "timeUtc": utc_str,
                "timeHkt": hkt_str,
                "awsAccountId": rows_by_email[em_lower]["awsAccountId"],
                "reportKey": _safe_report_key(row.get("LogUrl")),
            }
        )

    for (em_lower, task_id), f_list in failures_by_email_task.items():
        latest_fail = f_list[-1]
        existing = rows_by_email[em_lower]["tasks"].get(task_id)
        if not existing or existing.get("status") == "in_progress":
            rows_by_email[em_lower]["tasks"][task_id] = {
                "status": "failed",
                "pack": latest_fail["pack"],
                "hintUsed": False,
                "hasReport": bool(latest_fail["reportKey"]),
                "timestamp": latest_fail["timeUtc"],
                "utcTime": latest_fail["timeUtc"],
                "hktTime": latest_fail["timeHkt"],
                "failCountOnTask": len(f_list),
            }

    for row in passed_rows:
        em_lower = str(row.get("User") or "").strip().lower()
        if em_lower not in rows_by_email:
            continue
        pack, task_id = _parse_test_key(str(row.get("Test") or ""))
        if game_filter and pack and pack != game_filter:
            continue
        task_ids.add(task_id)
        hint_used = bool(row.get("HintUsed", False))
        marks = _to_int(row.get("Marks"), 0)
        full_marks = _to_int(row.get("FullMarks"), marks)
        raw_t = str(row.get("Time") or "")
        utc_str, hkt_str = _format_utc_and_hkt(raw_t)
        s_utc, s_hkt = started_by_email_task.get((em_lower, task_id), ("", ""))
        h_info = hint_unlocks_by_email_task.get((em_lower, task_id), {})
        solve_sec: Optional[int] = None
        if s_utc and utc_str:
            s_dt = _parse_utc_dt(s_utc)
            p_dt = _parse_utc_dt(utc_str)
            if s_dt and p_dt:
                diff = int((p_dt - s_dt).total_seconds())
                if diff >= 0:
                    solve_sec = diff
        task_fails = failures_by_email_task.get((em_lower, task_id), [])
        p_dt = _parse_utc_dt(utc_str)
        if p_dt is not None:
            fails_before = sum(
                1 for fl in task_fails if (_parse_utc_dt(fl["timeUtc"]) or p_dt) <= p_dt
            )
        else:
            fails_before = len(task_fails)

        rows_by_email[em_lower]["tasks"][task_id] = {
            "status": "passed",
            "pack": pack,
            "hintUsed": hint_used,
            "marks": marks,
            "fullMarks": full_marks,
            "hasReport": bool(row.get("LogUrl")),
            "timestamp": platform_app._format_record_time(raw_t),
            "utcTime": utc_str,
            "hktTime": hkt_str,
            "startedAtUtc": s_utc,
            "startedAtHkt": s_hkt,
            "hintUnlockedAtUtc": h_info.get("utc", ""),
            "hintUnlockedAtHkt": h_info.get("hkt", ""),
            "solveSeconds": solve_sec,
            "failsBeforePass": fails_before,
            "resetsOnTask": resets_by_email_task.get((em_lower, task_id), 0),
        }

    # Build chronological Failure_Logs entries with attempt number & pass resolution
    failure_logs: List[Dict[str, Any]] = []
    for (em_lower, task_id), f_list in failures_by_email_task.items():
        task_cell = rows_by_email[em_lower]["tasks"].get(task_id) or {}
        eventually_passed = task_cell.get("status") == "passed"
        pass_time_hkt = task_cell.get("hktTime", "") if eventually_passed else ""
        prev_dt: Optional[datetime] = None
        for idx, fl in enumerate(f_list, start=1):
            cur_dt = _parse_utc_dt(fl["timeUtc"])
            sec_since_prev: Optional[int] = None
            if prev_dt is not None and cur_dt is not None:
                sec_since_prev = max(0, int((cur_dt - prev_dt).total_seconds()))
            prev_dt = cur_dt or prev_dt
            failure_logs.append(
                {
                    **fl,
                    "attemptNoForTask": idx,
                    "secondsSincePrevFail": sec_since_prev,
                    "eventuallyPassed": eventually_passed,
                    "passTimeHkt": pass_time_hkt,
                }
            )
    failure_logs.sort(key=lambda f: (f["timeUtc"] or "", f["email"].lower(), f["task"]), reverse=True)

    # Compute per-task finish time ranking across all passed students.
    pass_finish_by_task: Dict[str, List[Tuple[str, str]]] = {}
    for em_lower, entry in rows_by_email.items():
        for tid, tinfo in entry["tasks"].items():
            if tinfo.get("status") == "passed":
                pass_finish_by_task.setdefault(tid, []).append((tinfo.get("utcTime") or "9999-99-99 99:99:99", em_lower))

    for tid, finishers in pass_finish_by_task.items():
        finishers.sort(key=lambda item: (item[0], item[1]))
        for t_rank, (_, em_lower) in enumerate(finishers, start=1):
            rows_by_email[em_lower]["tasks"][tid]["taskTimeRank"] = t_rank

    for em_lower, entry in rows_by_email.items():
        tasks_map = entry["tasks"]
        passed_cells = [t for t in tasks_map.values() if t.get("status") == "passed"]
        entry["passedCount"] = len(passed_cells)
        entry["guidedCount"] = sum(1 for t in passed_cells if t.get("hintUsed"))
        entry["failedCount"] = sum(1 for t in tasks_map.values() if t.get("status") == "failed")
        entry["totalFailEvents"] = sum(
            len(f_list) for (f_em, _), f_list in failures_by_email_task.items() if f_em == em_lower
        )
        entry["totalResets"] = sum(
            cnt for (r_em, _), cnt in resets_by_email_task.items() if r_em == em_lower
        )
        solve_secs = [t["solveSeconds"] for t in passed_cells if isinstance(t.get("solveSeconds"), int)]
        entry["medianSolveSec"] = int(round(median(solve_secs))) if solve_secs else None
        entry["totalMarks"] = sum(_to_int(t.get("marks"), 0) for t in passed_cells)
        entry["fullMarksTotal"] = sum(_to_int(t.get("fullMarks"), 0) for t in passed_cells)
        timed = sorted((t.get("utcTime", ""), t.get("hktTime", "")) for t in passed_cells if t.get("utcTime"))
        entry["firstPassTimeUtc"] = timed[0][0] if timed else ""
        entry["firstPassTimeHkt"] = timed[0][1] if timed else ""
        entry["lastPassTimeUtc"] = timed[-1][0] if timed else ""
        entry["lastPassTimeHkt"] = timed[-1][1] if timed else ""

    game_label = game_filter or "all"
    integrity_flags = _detect_integrity_flags(
        rows_by_email=rows_by_email,
        task_ids=task_ids,
        failures_by_email_task=failures_by_email_task,
        hint_unlocks_by_email_task=hint_unlocks_by_email_task,
        resets_by_email_task=resets_by_email_task,
        game_label=game_label,
    )

    flags_by_email: Dict[str, List[Dict[str, Any]]] = {}
    for fl in integrity_flags:
        flags_by_email.setdefault(fl["email"].lower(), []).append(fl)
    for em_lower, entry in rows_by_email.items():
        em_flags = flags_by_email.get(em_lower, [])
        entry["integrityFlagCount"] = len(em_flags)
        entry["highFlagCount"] = sum(1 for fl in em_flags if fl["severity"] == "HIGH")
        unique_types = list(dict.fromkeys(fl["flagType"] for fl in em_flags))
        entry["integrityFlagsSummary"] = ", ".join(unique_types)

    # Sort cohort by TotalMarks desc -> PassedCount desc -> LastPassTime asc -> Email asc.
    sorted_rows = sorted(
        rows_by_email.values(),
        key=lambda r: (
            -r["totalMarks"],
            -r["passedCount"],
            r["lastPassTimeUtc"] or "9999-99-99 99:99:99",
            r["email"].lower(),
        ),
    )

    total_students = len(sorted_rows)
    last_key_tuple: Optional[Tuple[int, int, str]] = None
    current_rank = 0
    for idx, entry in enumerate(sorted_rows, start=1):
        rank_tuple = (entry["totalMarks"], entry["passedCount"], entry["lastPassTimeUtc"])
        if rank_tuple != last_key_tuple:
            current_rank = idx
            last_key_tuple = rank_tuple
        entry["rank"] = current_rank
        if total_students <= 1:
            entry["percentile"] = 100.0
        else:
            entry["percentile"] = round(((total_students - current_rank) / (total_students - 1)) * 100.0, 1)

    submissions: List[Dict[str, Any]] = []
    for entry in sorted_rows:
        for tid, tinfo in entry["tasks"].items():
            if tinfo.get("status") != "passed":
                continue
            submissions.append(
                {
                    "email": entry["email"],
                    "pack": tinfo.get("pack") or game_label,
                    "task": tid,
                    "mark": _to_int(tinfo.get("marks"), 0),
                    "fullMark": _to_int(tinfo.get("fullMarks"), 0),
                    "hintUsed": bool(tinfo.get("hintUsed")),
                    "hintUnlockedAtHkt": tinfo.get("hintUnlockedAtHkt", ""),
                    "startedAtHkt": tinfo.get("startedAtHkt", ""),
                    "timeUtc": tinfo.get("utcTime", ""),
                    "timeHkt": tinfo.get("hktTime", ""),
                    "solveSeconds": tinfo.get("solveSeconds"),
                    "failsBeforePass": _to_int(tinfo.get("failsBeforePass"), 0),
                    "resetsOnTask": _to_int(tinfo.get("resetsOnTask"), 0),
                    "taskTimeRank": _to_int(tinfo.get("taskTimeRank"), 0),
                    "awsAccountId": entry["awsAccountId"],
                    "status": "PASSED",
                }
            )
    submissions.sort(key=lambda s: (s["task"], s["timeUtc"] or "9999-99-99 99:99:99", s["email"].lower()))

    task_analytics: List[Dict[str, Any]] = []
    for tid in sorted(task_ids):
        passed_for_t = [
            (entry, entry["tasks"][tid])
            for entry in rows_by_email.values()
            if (entry["tasks"].get(tid) or {}).get("status") == "passed"
        ]
        fails_for_t = [fl for fl in failure_logs if fl["task"] == tid]
        unique_failers = len({fl["email"].lower() for fl in fails_for_t})
        hint_unlockers = len({em_l for (em_l, t_k) in hint_unlocks_by_email_task if t_k == tid})
        # Count hint_used on passed tasks too in case HINT_USED# row wasn't preserved separately
        hint_used_passes = sum(1 for _, c in passed_for_t if c.get("hintUsed"))
        hint_cnt = max(hint_unlockers, hint_used_passes)
        pass_cnt = len(passed_for_t)
        avg_fails = round(sum(_to_int(c.get("failsBeforePass"), 0) for _, c in passed_for_t) / pass_cnt, 1) if pass_cnt else 0.0
        hint_pct = round((hint_cnt / pass_cnt) * 100.0, 1) if pass_cnt else 0.0
        solve_secs = [c["solveSeconds"] for _, c in passed_for_t if isinstance(c.get("solveSeconds"), int)]
        hkt_times = sorted(c["hktTime"] for _, c in passed_for_t if c.get("hktTime"))
        pack_name = next(
            (c.get("pack") for _, c in passed_for_t if c.get("pack")),
            fails_for_t[0]["pack"] if fails_for_t else game_label,
        )
        task_analytics.append(
            {
                "pack": pack_name,
                "task": tid,
                "passCount": pass_cnt,
                "totalFailEvents": len(fails_for_t),
                "uniqueFailers": unique_failers,
                "avgFailsBeforePass": avg_fails,
                "hintUnlockCount": hint_cnt,
                "hintRatePct": hint_pct,
                "medianSolveSec": int(round(median(solve_secs))) if solve_secs else None,
                "fastestSolveSec": min(solve_secs) if solve_secs else None,
                "firstPassHkt": hkt_times[0] if hkt_times else "",
                "lastPassHkt": hkt_times[-1] if hkt_times else "",
            }
        )

    return {
        "game": game_label,
        "taskIds": sorted(task_ids),
        "students": sorted_rows,
        "submissions": submissions,
        "failureLogs": failure_logs,
        "integrityFlags": integrity_flags,
        "taskAnalytics": task_analytics,
    }


def _handle_gradebook_export(
    ddb: Any,
    cognito_client: Any,
    cfg: Dict[str, Any],
    game_filter: str,
) -> Dict[str, Any]:
    matrix = _build_gradebook(ddb, cognito_client, cfg, game_filter=game_filter)
    safe_pack = re.sub(r"[^A-Za-z0-9_-]+", "_", matrix["game"])
    task_ids = matrix["taskIds"]

    summary_headers = [
        "Rank",
        "Percentile",
        "Email",
        "Pack",
        "TotalMarks",
        "FullMarksTotal",
        "PassedTasks",
        "ChallengePasses",
        "GuidedPasses(-50%)",
        "TotalFailEvents",
        "TasksFailedNotPassed",
        "TotalResets",
        "MedianSolveSec",
        "IntegrityFlagCount",
        "IntegrityFlags",
        "AwsAccountId",
        "FirstPassTime_UTC",
        "LastPassTime_UTC",
        "LastPassTime_HKT",
        "VoiceReadingPassed",
        "VoiceQAPassed",
        "VoiceMP",
    ]
    summary_rows = []
    for st in matrix["students"]:
        challenge_cnt = st["passedCount"] - st["guidedCount"]
        voice = st["voice"]
        summary_rows.append(
            [
                st["rank"],
                st["percentile"],
                st["email"],
                matrix["game"],
                st["totalMarks"],
                st["fullMarksTotal"],
                st["passedCount"],
                challenge_cnt,
                st["guidedCount"],
                st["totalFailEvents"],
                st["failedCount"],
                st["totalResets"],
                st["medianSolveSec"] if st["medianSolveSec"] is not None else "",
                st["integrityFlagCount"],
                st["integrityFlagsSummary"],
                st["awsAccountId"],
                st["firstPassTimeUtc"],
                st["lastPassTimeUtc"],
                st["lastPassTimeHkt"],
                voice["readingPassed"],
                voice["qaPassed"],
                voice["mp"],
            ]
        )

    submissions_headers = [
        "Email",
        "Pack",
        "Task",
        "Mark",
        "FullMark",
        "HintUsed",
        "HintUnlockedAt_HKT",
        "TaskStartedAt_HKT",
        "Time_UTC",
        "Time_HKT",
        "SolveSeconds",
        "FailsBeforePass",
        "ResetsOnTask",
        "TaskTimeRank",
        "AwsAccountId",
        "Status",
    ]
    submissions_rows = [
        [
            s["email"],
            s["pack"],
            s["task"],
            s["mark"],
            s["fullMark"],
            "Yes" if s["hintUsed"] else "No",
            s["hintUnlockedAtHkt"],
            s["startedAtHkt"],
            s["timeUtc"],
            s["timeHkt"],
            s["solveSeconds"] if s["solveSeconds"] is not None else "",
            s["failsBeforePass"],
            s["resetsOnTask"],
            s["taskTimeRank"],
            s["awsAccountId"],
            s["status"],
        ]
        for s in matrix["submissions"]
    ]

    failure_headers = [
        "Email",
        "Pack",
        "Task",
        "Time_UTC",
        "Time_HKT",
        "AttemptNoForTask",
        "SecondsSincePrevFail",
        "EventuallyPassed",
        "PassTime_HKT",
        "AwsAccountId",
        "ReportKey",
    ]
    failure_rows = [
        [
            f["email"],
            f["pack"],
            f["task"],
            f["timeUtc"],
            f["timeHkt"],
            f["attemptNoForTask"],
            f["secondsSincePrevFail"] if f["secondsSincePrevFail"] is not None else "",
            "Yes" if f["eventuallyPassed"] else "No",
            f["passTimeHkt"],
            f["awsAccountId"],
            f["reportKey"],
        ]
        for f in matrix["failureLogs"]
    ]

    flag_headers = [
        "Severity",
        "FlagType",
        "Email",
        "RelatedEmail",
        "Pack",
        "Task",
        "Evidence",
        "DetectedAt_HKT",
    ]
    flag_rows = [
        [
            fl["severity"],
            fl["flagType"],
            fl["email"],
            fl["relatedEmail"],
            fl["pack"],
            fl["task"],
            fl["evidence"],
            fl["detectedAtHkt"],
        ]
        for fl in matrix["integrityFlags"]
    ]

    analytics_headers = [
        "Pack",
        "Task",
        "PassCount",
        "TotalFailEvents",
        "UniqueFailers",
        "AvgFailsBeforePass",
        "HintUnlockCount",
        "HintRatePct",
        "MedianSolveSec",
        "FastestSolveSec",
        "FirstPass_HKT",
        "LastPass_HKT",
    ]
    analytics_rows = [
        [
            ta["pack"],
            ta["task"],
            ta["passCount"],
            ta["totalFailEvents"],
            ta["uniqueFailers"],
            ta["avgFailsBeforePass"],
            ta["hintUnlockCount"],
            ta["hintRatePct"],
            ta["medianSolveSec"] if ta["medianSolveSec"] is not None else "",
            ta["fastestSolveSec"] if ta["fastestSolveSec"] is not None else "",
            ta["firstPassHkt"],
            ta["lastPassHkt"],
        ]
        for ta in matrix["taskAnalytics"]
    ]

    marks_headers = [
        "Rank",
        "Email",
        "TotalMarks",
        "PassedTasks",
        "TotalFailEvents",
        "IntegrityFlagCount",
        "LastPassTime_HKT",
        *task_ids,
    ]
    marks_rows = []
    times_headers = ["Rank", "Email", "TotalMarks", "PassedTasks", *task_ids]
    times_rows = []
    for st in matrix["students"]:
        marks_cells: List[Any] = []
        times_cells: List[Any] = []
        for tid in task_ids:
            cell = st["tasks"].get(tid)
            if cell and cell.get("status") == "passed":
                marks_cells.append(_to_int(cell.get("marks"), 0))
                times_cells.append(cell.get("hktTime") or cell.get("utcTime") or "")
            else:
                marks_cells.append("")
                times_cells.append("")
        marks_rows.append(
            [
                st["rank"],
                st["email"],
                st["totalMarks"],
                st["passedCount"],
                st["totalFailEvents"],
                st["integrityFlagCount"],
                st["lastPassTimeHkt"],
                *marks_cells,
            ]
        )
        times_rows.append([st["rank"], st["email"], st["totalMarks"], st["passedCount"], *times_cells])

    xlsx_bytes = build_xlsx_workbook(
        [
            ("Ranking_Summary", summary_headers, summary_rows),
            ("Task_Submissions", submissions_headers, submissions_rows),
            ("Failure_Logs", failure_headers, failure_rows),
            ("Integrity_Flags", flag_headers, flag_rows),
            ("Task_Analytics", analytics_headers, analytics_rows),
            ("Marks_Matrix", marks_headers, marks_rows),
            ("Times_Matrix", times_headers, times_rows),
        ]
    )
    return _binary_download_response(
        xlsx_bytes,
        content_type=XLSX_MIME_TYPE,
        filename=f"aws-warrior-gradebook-{safe_pack}.xlsx",
    )


def _handle_student_detail(
    ddb: Any,
    s3_client: Any,
    audit_table: Any,
    cfg: Dict[str, Any],
    email: str,
    now_dt: datetime,
) -> Dict[str, Any]:
    s3 = _s3(s3_client)
    bucket = cfg["report_bucket"]
    passed_items = _query_all(ddb.Table(cfg["passed_table"]), KeyConditionExpression=Key("User").eq(email))
    failed_items = _query_all(
        ddb.Table(cfg["failed_table"]),
        KeyConditionExpression=Key("User").eq(email),
        ScanIndexForward=False,
    )
    state_items = _query_all(ddb.Table(cfg["task_state_table"]), KeyConditionExpression=Key("email").eq(email))

    passed = []
    for item in passed_items:
        pack, tid = _parse_test_key(str(item.get("Test") or ""))
        passed.append(
            {
                "test": str(item.get("Test") or ""),
                "game": pack,
                "taskId": tid,
                "marks": _to_int(item.get("Marks"), 0),
                "fullMarks": _to_int(item.get("FullMarks"), _to_int(item.get("Marks"), 0)),
                "hintUsed": bool(item.get("HintUsed", False)),
                "time": platform_app._format_record_time(str(item.get("Time") or "")),
                "logUrl": refresh_report_url(item.get("LogUrl"), s3_client=s3, bucket_name=bucket) if item.get("LogUrl") else "",
            }
        )

    failed = []
    for item in failed_items[:30]:
        pack, tid = _parse_test_key(str(item.get("Test") or ""))
        failed.append(
            {
                "test": str(item.get("Test") or ""),
                "game": pack,
                "taskId": tid,
                "testTime": str(item.get("TestTime") or ""),
                "time": platform_app._format_record_time(str(item.get("Time") or "")),
                "logUrl": refresh_report_url(item.get("LogUrl"), s3_client=s3, bucket_name=bucket) if item.get("LogUrl") else "",
            }
        )

    hint_used = []
    task_states = []
    for item in state_items:
        sk = str(item.get("gameTask") or "")
        if sk.startswith("HINT_USED#"):
            parts = sk.split("#", 2)
            hint_used.append(
                {
                    "gameTask": sk,
                    "game": str(item.get("game") or (parts[1] if len(parts) == 3 else "")),
                    "taskId": str(item.get("task_id") or (parts[2] if len(parts) == 3 else "")),
                    "unlockedAt": str(item.get("unlocked_at") or ""),
                }
            )
        elif sk:
            task_states.append(
                {
                    "gameTask": sk,
                    "game": str(item.get("game") or ""),
                    "taskId": str(item.get("task_id") or ""),
                    "status": str(item.get("status") or ""),
                    "resetCount": _to_int(item.get("reset_count"), 0),
                    "updatedAt": str(item.get("updated_at") or ""),
                }
            )

    cred_resp = ddb.Table(cfg["aws_account_table"]).get_item(
        Key={"User": email},
        ProjectionExpression="#u, #t, AwsAccountNumber, AuthMode, RoleArn",
        ExpressionAttributeNames={"#u": "User", "#t": "Time"},
    )
    cred_item = _to_plain(cred_resp.get("Item") or {})
    aws_status = _classify_aws_credential(cred_item, now_dt) if cred_item else {"status": "missing"}
    aws_account_history = list_student_aws_account_history(audit_table, email, limit=50)

    active_guards: List[Dict[str, Any]] = []
    if cfg["guard_table"]:
        now_sec = int(time.time())
        guard_rows = _scan_all(ddb.Table(cfg["guard_table"]))
        for gr in guard_rows:
            if str(gr.get("email") or "").strip().lower() == email.lower() and _to_int(gr.get("expires_at"), 0) > now_sec:
                active_guards.append(
                    {
                        "scopeKey": str(gr.get("scope_key") or ""),
                        "action": str(gr.get("action") or ""),
                        "taskId": str(gr.get("task_id") or ""),
                        "startedAt": str(gr.get("started_at") or ""),
                        "expiresAt": _to_int(gr.get("expires_at"), 0),
                    }
                )

    voice_detail: Dict[str, Any] = {"available": bool(cfg["voice_table"])}
    if cfg["voice_table"]:
        owner = VoiceWalletRewardRepository.owner_id(email)
        v_rows = _query_all(ddb.Table(cfg["voice_table"]), KeyConditionExpression=Key("PK").eq(f"PLAYER#{owner}"))
        now_sec = int(time.time())
        cooldown_sec = 7 * 24 * 3600
        wallet_mp = 0
        activities = []
        for vr in v_rows:
            sk = str(vr.get("SK") or "")
            if sk == "WALLET":
                wallet_mp = _to_int(vr.get("mp"), 0)
            elif sk.startswith("ACTIVITY#"):
                act_id = sk[len("ACTIVITY#") :]
                completed = bool(vr.get("completed"))
                last_pass = _to_int(vr.get("lastPassedAt") or vr.get("completedAt"), 0)
                available_at = (last_pass + cooldown_sec) if (completed and last_pass) else 0
                activities.append(
                    {
                        "activityId": act_id,
                        "serviceId": str(vr.get("serviceId") or ""),
                        "completed": completed,
                        "bestScore": _to_int(vr.get("bestScore"), 0),
                        "onCooldown": available_at > now_sec,
                        "availableAt": available_at,
                    }
                )
        voice_detail.update({"mp": wallet_mp, "activities": sorted(activities, key=lambda a: a["activityId"])})

    mp_profile: Optional[Dict[str, Any]] = None
    if cfg["mp_room_table"]:
        pid = mp_app.derive_player_id(email)
        p_resp = ddb.Table(cfg["mp_room_table"]).get_item(Key={"roomId": mp_app.profile_record_id(pid)})
        p_item = _to_plain(p_resp.get("Item") or {})
        if p_item:
            mp_profile = {
                "playerId": pid,
                "displayName": str(p_item.get("displayName") or ""),
                "locked": bool(p_item.get("locked")),
                "changesToday": _to_int(p_item.get("changesToday"), 0),
            }

    return _json_response(
        200,
        {
            "email": email,
            "passedTests": sorted(passed, key=lambda r: r["test"]),
            "failedTests": failed,
            "hintUsed": hint_used,
            "taskStates": task_states,
            "activeGuards": active_guards,
            "awsSessionStatus": aws_status,
            "awsAccountHistory": aws_account_history,
            "voice": voice_detail,
            "multiplayerProfile": mp_profile,
        },
    )


def _handle_clear_hint(ddb: Any, audit_table: Any, cfg: Dict[str, Any], email: str, body: Dict[str, Any], ip_hash: str) -> Dict[str, Any]:
    game = str(body.get("game") or "").strip()
    task_id = str(body.get("taskId") or "").strip()
    clear_all = bool(body.get("clearAll"))
    if game and not _GAME_ID_RE.match(game):
        return _json_response(400, {"error": "Invalid game identifier"})
    if task_id and not _ID_RE.match(task_id):
        return _json_response(400, {"error": "Invalid taskId"})
    if not task_id and not clear_all:
        return _json_response(400, {"error": "Specify taskId (with game) or clearAll=true"})
    if task_id and not game:
        return _json_response(400, {"error": "game is required with taskId"})

    repo = TaskStateRepository(table_name=cfg["task_state_table"], dynamodb=ddb)
    cleared: List[Dict[str, str]] = []
    if task_id:
        if repo.delete_hint_used(email, game, task_id):
            cleared.append({"game": game, "taskId": task_id})
    else:
        for rec in repo.list_hint_used(email, game=game or None):
            parts = str(rec.get("gameTask") or "").split("#", 2)
            rec_game = str(rec.get("game") or (parts[1] if len(parts) == 3 else ""))
            rec_task = str(rec.get("task_id") or (parts[2] if len(parts) == 3 else ""))
            if rec_game and rec_task and repo.delete_hint_used(email, rec_game, rec_task):
                cleared.append({"game": rec_game, "taskId": rec_task})

    write_audit(audit_table, action="CLEAR_HINT", target=email, details={"game": game, "taskId": task_id, "count": len(cleared)}, ip_hash=ip_hash)
    return _json_response(200, {"cleared": cleared, "count": len(cleared)})


def _handle_unlock_task(ddb: Any, audit_table: Any, cfg: Dict[str, Any], email: str, body: Dict[str, Any], ip_hash: str) -> Dict[str, Any]:
    game = str(body.get("game") or "").strip()
    task_id = str(body.get("taskId") or "").strip()
    delete_state = bool(body.get("deleteState"))
    if not _GAME_ID_RE.match(game):
        return _json_response(400, {"error": "Valid game identifier is required"})

    released: List[str] = []
    if cfg["guard_table"]:
        guard_repo = ExecutionGuardRepository(table_name=cfg["guard_table"], dynamodb=ddb)
        expected_key = f"game#{email}#{game}#mutation"
        guard_repo.release(expected_key)
        released.append(expected_key)
        for row in _scan_all(ddb.Table(cfg["guard_table"])):
            sk = str(row.get("scope_key") or "")
            if sk and sk != expected_key and str(row.get("email") or "").strip().lower() == email.lower():
                guard_repo.release(sk)
                released.append(sk)

    state_deleted = False
    if delete_state and task_id and _ID_RE.match(task_id):
        TaskStateRepository(table_name=cfg["task_state_table"], dynamodb=ddb).delete(email, game, task_id)
        state_deleted = True

    write_audit(audit_table, action="UNLOCK_TASK", target=email, details={"game": game, "taskId": task_id, "released": released, "stateDeleted": state_deleted}, ip_hash=ip_hash)
    return _json_response(200, {"unlocked": True, "releasedGuards": released, "stateDeleted": state_deleted})


def _handle_reset_marks(ddb: Any, audit_table: Any, cfg: Dict[str, Any], email: str, body: Dict[str, Any], ip_hash: str) -> Dict[str, Any]:
    if str(body.get("confirm") or "").strip() != "RESET":
        return _json_response(400, {"error": "Type RESET to confirm marks reset"})
    scope = str(body.get("scope") or "all").strip().lower()
    game = str(body.get("game") or "").strip()
    task_id = str(body.get("taskId") or "").strip()
    if scope not in ("task", "game", "all"):
        return _json_response(400, {"error": "scope must be task, game, or all"})
    if scope in ("task", "game") and not _GAME_ID_RE.match(game):
        return _json_response(400, {"error": "Valid game is required"})
    if scope == "task" and not _ID_RE.match(task_id):
        return _json_response(400, {"error": "Valid taskId is required"})

    passed_tbl = ddb.Table(cfg["passed_table"])
    failed_tbl = ddb.Table(cfg["failed_table"])
    state_tbl = ddb.Table(cfg["task_state_table"])

    deleted_passed = 0
    for item in _query_all(passed_tbl, KeyConditionExpression=Key("User").eq(email)):
        p_game, p_task = _parse_test_key(str(item.get("Test") or ""))
        match = scope == "all" or (scope == "game" and p_game == game) or (scope == "task" and p_game == game and p_task == task_id)
        if match:
            passed_tbl.delete_item(Key={"User": email, "Test": item["Test"]})
            deleted_passed += 1

    deleted_failed = 0
    for item in _query_all(failed_tbl, KeyConditionExpression=Key("User").eq(email)):
        f_game, f_task = _parse_test_key(str(item.get("Test") or ""))
        match = scope == "all" or (scope == "game" and f_game == game) or (scope == "task" and f_game == game and f_task == task_id)
        if match:
            failed_tbl.delete_item(Key={"User": email, "TestTime": item["TestTime"]})
            deleted_failed += 1

    reset_states = 0
    for item in _query_all(state_tbl, KeyConditionExpression=Key("email").eq(email)):
        sk = str(item.get("gameTask") or "")
        if sk.startswith("HINT_USED#") or "#" not in sk:
            continue
        s_game, s_task = sk.split("#", 1)
        match = scope == "all" or (scope == "game" and s_game == game) or (scope == "task" and s_game == game and s_task == task_id)
        if match:
            state_tbl.delete_item(Key={"email": email, "gameTask": sk})
            reset_states += 1

    write_audit(
        audit_table,
        action="RESET_MARKS",
        target=email,
        details={"scope": scope, "game": game, "taskId": task_id, "deletedPassed": deleted_passed, "deletedFailed": deleted_failed, "deletedStates": reset_states},
        ip_hash=ip_hash,
    )
    return _json_response(
        200,
        {"reset": True, "deletedPassed": deleted_passed, "deletedFailed": deleted_failed, "deletedStates": reset_states},
    )


def _handle_unbind_aws_account(
    ddb: Any,
    audit_table: Any,
    cfg: Dict[str, Any],
    email: str,
    body: Dict[str, Any],
    *,
    actor_email: str,
    ip_hash: str,
) -> Dict[str, Any]:
    """Unbind a student's AWS account (and owned ACCOUNT#<id> lock) while logging permanent change history."""
    if str(body.get("confirm") or "").strip().upper() != "UNBIND":
        return _json_response(400, {"error": "Type UNBIND to confirm unbinding this student's AWS account"})
    reason = str(body.get("reason") or "").strip()[:300]
    if not reason:
        reason = "Teacher unbound AWS account via Admin UI"

    aws_tbl = ddb.Table(cfg["aws_account_table"])
    cred_resp = aws_tbl.get_item(
        Key={"User": email},
        ProjectionExpression="#u, #t, AwsAccountNumber, AuthMode, RoleArn",
        ExpressionAttributeNames={"#u": "User", "#t": "Time"},
    )
    cred_item = _to_plain(cred_resp.get("Item") or {})
    if not cred_item:
        return _json_response(400, {"error": "Student does not currently have a bound AWS account."})

    prev_account = str(cred_item.get("AwsAccountNumber") or "").strip()
    prev_auth_mode = str(cred_item.get("AuthMode") or "").strip().lower()
    prev_role_arn = str(cred_item.get("RoleArn") or "").strip()
    if not prev_auth_mode:
        prev_auth_mode = "cross_account_role" if prev_role_arn else "sts_temp"
    prev_time = str(cred_item.get("Time") or "").strip()

    aws_tbl.delete_item(Key={"User": email})

    removed_lock = False
    if prev_account:
        lock_key = f"ACCOUNT#{prev_account}"
        lock_resp = aws_tbl.get_item(
            Key={"User": lock_key},
            ProjectionExpression="#u, OwnerEmail",
            ExpressionAttributeNames={"#u": "User"},
        )
        lock_item = _to_plain(lock_resp.get("Item") or {})
        if lock_item:
            lock_owner = str(lock_item.get("OwnerEmail") or "").strip()
            if not lock_owner or lock_owner.lower() == email.lower():
                aws_tbl.delete_item(Key={"User": lock_key})
                removed_lock = True

    history_entry = write_aws_account_history(
        audit_table,
        email=email,
        event_type="UNBOUND",
        account_id=prev_account,
        auth_mode=prev_auth_mode,
        role_arn=prev_role_arn,
        actor=actor_email,
        reason=reason,
        source="teacher_admin_ui",
        details={
            "previousBoundAt": prev_time,
            "removedAccountLock": removed_lock,
        },
    )
    write_audit(
        audit_table,
        action="UNBIND_AWS_ACCOUNT",
        target=email,
        actor=actor_email,
        details={
            "previousAccountId": prev_account,
            "previousAuthMode": prev_auth_mode,
            "previousRoleArn": prev_role_arn,
            "previousBoundAt": prev_time,
            "removedAccountLock": removed_lock,
            "reason": reason,
            "source": "teacher_admin_ui",
        },
        ip_hash=ip_hash,
    )
    return _json_response(
        200,
        {
            "ok": True,
            "email": email,
            "unboundAccountId": prev_account,
            "previousAuthMode": prev_auth_mode,
            "removedAccountLock": removed_lock,
            "historyEntry": {
                "timestamp": history_entry.get("timestamp", ""),
                "eventType": history_entry.get("eventType", "UNBOUND"),
                "accountId": prev_account,
                "authMode": prev_auth_mode,
                "roleArn": prev_role_arn,
                "actor": actor_email,
                "reason": reason,
                "source": "teacher_admin_ui",
            },
        },
    )


def _handle_reset_voice_cooldown(ddb: Any, audit_table: Any, cfg: Dict[str, Any], email: str, body: Dict[str, Any], ip_hash: str) -> Dict[str, Any]:
    if not cfg["voice_table"]:
        return _json_response(404, {"error": "Voice practice is not enabled in this stack"})
    scope = str(body.get("scope") or "all").strip().lower()
    activity_id = str(body.get("activityId") or "").strip()
    if scope == "activity" and not activity_id:
        return _json_response(400, {"error": "activityId is required for scope=activity"})

    tbl = ddb.Table(cfg["voice_table"])
    owner = VoiceWalletRewardRepository.owner_id(email)
    pk = f"PLAYER#{owner}"
    rows = (
        [tbl.get_item(Key={"PK": pk, "SK": f"ACTIVITY#{activity_id}"}).get("Item")]
        if scope == "activity"
        else _query_all(tbl, KeyConditionExpression=Key("PK").eq(pk) & Key("SK").begins_with("ACTIVITY#"))
    )
    cleared = 0
    for row in rows:
        plain = _to_plain(row or {})
        if not plain or not plain.get("SK"):
            continue
        tbl.update_item(
            Key={"PK": pk, "SK": plain["SK"]},
            UpdateExpression="SET completedAt = :zero REMOVE lastPassedAt",
            ExpressionAttributeValues={":zero": 0},
        )
        cleared += 1

    write_audit(audit_table, action="RESET_VOICE_COOLDOWN", target=email, details={"scope": scope, "activityId": activity_id, "count": cleared}, ip_hash=ip_hash)
    return _json_response(200, {"cleared": cleared})


def _handle_list_users(ddb: Any, cognito_client: Any, cfg: Dict[str, Any], now_dt: datetime) -> Dict[str, Any]:
    users = _list_cognito_users(cognito_client, cfg["cognito_user_pool_id"])
    sessions_by_email: Dict[str, int] = {}
    if cfg["session_table"]:
        now_sec = int(time.time())
        for item in _scan_all(ddb.Table(cfg["session_table"])):
            sk = str(item.get("scope_key") or "")
            if sk.startswith("GAME_SESSION#") and _to_int(item.get("expires_at"), 0) > now_sec:
                sessions_by_email[sk[len("GAME_SESSION#") :]] = _to_int(item.get("updatedAt"), 0)

    cred_map = _scan_aws_account_statuses(ddb, cfg["aws_account_table"], now_dt) if cfg.get("aws_account_table") else {}
    passed_counts: Dict[str, int] = {}
    for row in _scan_all(ddb.Table(cfg["passed_table"])):
        em = str(row.get("User") or "").strip().lower()
        if em:
            passed_counts[em] = passed_counts.get(em, 0) + 1

    enriched = []
    for u in users:
        em_l = u["email"].lower()
        cred = cred_map.get(em_l) or {"status": "missing", "accountId": ""}
        enriched.append(
            {
                **u,
                "activeSessionAt": sessions_by_email.get(em_l, 0),
                "awsAccountStatus": cred.get("status", "missing"),
                "awsAccountId": cred.get("accountId", ""),
                "passedCount": passed_counts.get(em_l, 0),
            }
        )
    enriched.sort(key=lambda r: (0 if r["isTeacher"] else 1, r["email"]))
    return _json_response(200, {"users": enriched, "count": len(enriched)})


def _handle_user_action(
    cognito_client: Any,
    audit_table: Any,
    cfg: Dict[str, Any],
    body: Dict[str, Any],
    *,
    actor_email: str,
    ip_hash: str,
) -> Dict[str, Any]:
    pool_id = cfg["cognito_user_pool_id"]
    if not pool_id:
        return _json_response(503, {"error": "COGNITO_USER_POOL_ID is not configured"})
    action = str(body.get("action") or "").strip().lower()
    username = str(body.get("username") or "").strip()
    target_email = _normalize_email(body.get("email"))
    if not username and target_email:
        username = target_email
    if not username:
        return _json_response(400, {"error": "username or email is required"})
    if action not in ("disable", "enable", "signout", "promote", "demote", "delete", "reset_password"):
        return _json_response(
            400,
            {"error": "action must be disable, enable, signout, promote, demote, reset_password, or delete"},
        )

    is_self = bool(target_email and target_email == actor_email.lower()) or username.lower() == actor_email.lower()
    if is_self and action in ("disable", "demote", "delete", "reset_password"):
        return _json_response(400, {"error": f"You cannot {action} your own teacher account."})

    client = _cognito(cognito_client)
    response_extra: Dict[str, Any] = {}
    try:
        if action == "disable":
            client.admin_disable_user(UserPoolId=pool_id, Username=username)
            try:
                client.admin_user_global_sign_out(UserPoolId=pool_id, Username=username)
            except Exception:
                pass
        elif action == "enable":
            client.admin_enable_user(UserPoolId=pool_id, Username=username)
        elif action == "signout":
            client.admin_user_global_sign_out(UserPoolId=pool_id, Username=username)
        elif action == "promote":
            client.admin_add_user_to_group(UserPoolId=pool_id, Username=username, GroupName="teachers")
            client.admin_add_user_to_group(UserPoolId=pool_id, Username=username, GroupName="students")
        elif action == "demote":
            client.admin_remove_user_from_group(UserPoolId=pool_id, Username=username, GroupName="teachers")
        elif action == "reset_password":
            permanent = bool(body.get("permanent", False))
            new_pw = _generate_temp_password()
            client.admin_set_user_password(
                UserPoolId=pool_id,
                Username=username,
                Password=new_pw,
                Permanent=permanent,
            )
            try:
                client.admin_user_global_sign_out(UserPoolId=pool_id, Username=username)
            except Exception:
                pass
            response_extra = {
                "email": target_email or username,
                "temporaryPassword": new_pw,
                "temporary": not permanent,
            }
        elif action == "delete":
            if str(body.get("confirm") or "").strip() != "DELETE":
                return _json_response(400, {"error": "Type DELETE in confirm to delete a user"})
            client.admin_delete_user(UserPoolId=pool_id, Username=username)
    except ClientError as exc:
        msg = exc.response.get("Error", {}).get("Message") or str(exc)
        return _json_response(400, {"error": msg})

    write_audit(
        audit_table,
        action=f"COGNITO_USER_{action.upper()}",
        target=target_email or username,
        actor=actor_email,
        details={"username": username, "action": action},
        ip_hash=ip_hash,
    )
    return _json_response(200, {"ok": True, "username": username, "action": action, **response_extra})


def _handle_provision_users(
    cognito_client: Any,
    audit_table: Any,
    cfg: Dict[str, Any],
    body: Dict[str, Any],
    *,
    actor_email: str,
    ip_hash: str,
) -> Dict[str, Any]:
    """Admin-only bulk provisioning with synthetic or custom emails (MessageAction=SUPPRESS, zero outbound email)."""
    pool_id = cfg["cognito_user_pool_id"]
    if not pool_id:
        return _json_response(503, {"error": "COGNITO_USER_POOL_ID is not configured"})

    role = str(body.get("role") or "student").strip().lower()
    if role not in _VALID_ROLES:
        return _json_response(400, {"error": "role must be student or teacher"})

    default_domain = "teacher.invalid" if role == "teacher" else "student.invalid"
    domain = _normalize_domain(body.get("emailDomain"), default=default_domain)
    if not domain:
        return _json_response(400, {"error": "emailDomain must be a valid synthetic or institutional domain (e.g. student.invalid)"})

    permanent = bool(body.get("permanentPassword", False))
    emails: List[str] = []
    seen: set[str] = set()
    invalid_entries: List[str] = []

    raw_ids = body.get("identifiers")
    if raw_ids is None:
        raw_ids = body.get("emails")

    if raw_ids is not None:
        if isinstance(raw_ids, str):
            tokens = [t.strip() for t in re.split(r"[\n,;]+", raw_ids) if t.strip()]
        elif isinstance(raw_ids, list):
            tokens = [str(t or "").strip() for t in raw_ids if str(t or "").strip()]
        else:
            return _json_response(400, {"error": "identifiers must be a list or newline/comma-separated string"})
        for tok in tokens:
            if "@" in tok:
                em = _normalize_email(tok)
            elif _LOCAL_PART_RE.match(tok):
                em = _normalize_email(f"{tok.lower()}@{domain}")
            else:
                em = ""
            if not em:
                invalid_entries.append(tok)
                continue
            if em not in seen:
                seen.add(em)
                emails.append(em)
    else:
        prefix = str(body.get("prefix") or "").strip().lower()
        count = _to_int(body.get("count"), 0)
        start_num = _to_int(body.get("startNumber"), 1)
        if not prefix or not _PREFIX_RE.match(prefix):
            return _json_response(400, {"error": "Provide identifiers or a valid batch prefix (a-z, 0-9, ., _, -)"})
        if count < 1 or count > 200:
            return _json_response(400, {"error": "Batch count must be between 1 and 200"})
        if start_num < 0 or start_num > 999_999:
            return _json_response(400, {"error": "startNumber must be between 0 and 999999"})
        width = max(3, len(str(start_num + count - 1)))
        for idx in range(start_num, start_num + count):
            em = _normalize_email(f"{prefix}{idx:0{width}d}@{domain}")
            if em and em not in seen:
                seen.add(em)
                emails.append(em)

    if invalid_entries:
        return _json_response(
            400,
            {"error": f"Invalid student ID or login format: {', '.join(invalid_entries[:5])}"},
        )
    if not emails:
        return _json_response(400, {"error": "Provide at least one student ID/email or a batch prefix + count"})
    if len(emails) > 200:
        return _json_response(400, {"error": "Maximum 200 accounts per provisioning batch"})

    client = _cognito(cognito_client)
    groups = ["teachers", "students"] if role == "teacher" else ["students"]
    credentials: List[Dict[str, Any]] = []
    skipped_existing: List[str] = []
    failed: List[Dict[str, str]] = []

    for em in emails:
        pw = _generate_temp_password()
        try:
            created = client.admin_create_user(
                UserPoolId=pool_id,
                Username=em,
                TemporaryPassword=pw,
                UserAttributes=[
                    {"Name": "email", "Value": em},
                    {"Name": "email_verified", "Value": "true"},
                ],
                MessageAction="SUPPRESS",
            )
            uname = str((created.get("User") or {}).get("Username") or em)
            if permanent:
                client.admin_set_user_password(
                    UserPoolId=pool_id,
                    Username=uname,
                    Password=pw,
                    Permanent=True,
                )
            for grp in groups:
                client.admin_add_user_to_group(UserPoolId=pool_id, Username=uname, GroupName=grp)
            credentials.append(
                {
                    "email": em,
                    "password": pw,
                    "role": role,
                    "temporary": not permanent,
                }
            )
        except ClientError as exc:
            code = exc.response.get("Error", {}).get("Code", "")
            if code == "UsernameExistsException":
                skipped_existing.append(em)
            else:
                msg = exc.response.get("Error", {}).get("Message") or code or str(exc)
                failed.append({"email": em, "error": msg})

    write_audit(
        audit_table,
        action="PROVISION_COGNITO_USERS",
        target=f"{len(credentials)} {role} account(s)",
        actor=actor_email,
        details={
            "role": role,
            "domain": domain,
            "permanentPassword": permanent,
            "createdCount": len(credentials),
            "skippedCount": len(skipped_existing),
            "failedCount": len(failed),
        },
        ip_hash=ip_hash,
    )
    return _json_response(
        200,
        {
            "createdCount": len(credentials),
            "skippedCount": len(skipped_existing),
            "failedCount": len(failed),
            "credentials": credentials,
            "skippedExisting": skipped_existing,
            "failed": failed,
        },
    )


def _inspect_pack_environment(zip_bytes: bytes, game: str) -> str:
    """Read optional targetEnvironment from tests/<game>/pack.json or root pack.json inside a zip."""
    candidates = (f"tests/{game}/pack.json", "pack.json")
    with zipfile.ZipFile(io.BytesIO(zip_bytes), "r") as zf:
        names = set(zf.namelist())
        for cand in candidates:
            if cand not in names:
                continue
            try:
                raw = json.loads(zf.read(cand).decode("utf-8"))
            except (json.JSONDecodeError, UnicodeDecodeError) as exc:
                raise ValueError(f"Invalid {cand}: {exc}") from exc
            if not isinstance(raw, dict):
                raise ValueError(f"{cand} must be a JSON object")
            val = raw.get("targetEnvironment") or raw.get("target_environment")
            if val is not None and str(val).strip():
                return normalize_target_environment(str(val))
    return DEFAULT_TARGET_ENVIRONMENT


def _inspect_pack_tasks(zip_bytes: bytes, game: str) -> List[Dict[str, Any]]:
    """Inspect a rule pack zip in memory (enforcing zip-slip & size limits) and extract mission summaries."""
    if len(zip_bytes) > _MAX_UPLOAD_ZIP_BYTES:
        raise ValueError("Zip exceeds 50 MiB limit")
    prefix = f"tests/{game}/"
    tasks_by_id: Dict[str, Dict[str, Any]] = {}
    has_conftest = False
    has_challenge: set[str] = set()
    has_meta: set[str] = set()
    total_uncompressed = 0

    with zipfile.ZipFile(io.BytesIO(zip_bytes), "r") as zf:
        for info in zf.infolist():
            name = info.filename
            if not name or name.endswith("/"):
                continue
            if name.startswith("/") or "\\" in name or ".." in Path(name).parts:
                raise ValueError(f"Unsafe zip member path: {name}")
            if (info.external_attr >> 16) & 0o170000 == 0o120000:
                raise ValueError(f"Symlink member not allowed: {name}")
            total_uncompressed += info.file_size
            if total_uncompressed > 2 * _MAX_UPLOAD_ZIP_BYTES:
                raise ValueError("Extracted archive exceeds size limit")
            if name == "conftest.py":
                has_conftest = True
            elif name.startswith(prefix):
                rel = name[len(prefix) :].split("/", 1)
                if len(rel) != 2 or not rel[0] or rel[0].startswith(".") or rel[0].startswith("__") or rel[0] == "99_test_template":
                    continue
                task_id, inner = rel[0], rel[1]
                tasks_by_id.setdefault(task_id, {"taskId": task_id})
                if inner == "challenge.md":
                    if not zf.read(info).decode("utf-8", errors="replace").strip():
                        raise ValueError(f"{task_id}: challenge.md must be non-empty")
                    has_challenge.add(task_id)
                elif inner == "metadata.json":
                    meta = json.loads(zf.read(info).decode("utf-8"))
                    if not isinstance(meta, dict):
                        raise ValueError(f"{task_id}: metadata.json must be a JSON object")
                    for req in _REQUIRED_TIMING_KEYS:
                        val = meta.get(req)
                        if not isinstance(val, int) or isinstance(val, bool) or val < 0:
                            raise ValueError(f"{task_id}: {req} must be an integer >= 0")
                    tasks_by_id[task_id].update(
                        {
                            "title": str(meta.get("title") or task_id),
                            "difficulty": str(meta.get("difficulty") or ""),
                            "marks": _to_int(meta.get("marks"), 0),
                            "estimatedMinutes": _to_int(meta.get("estimated_minutes"), 0),
                        }
                    )
                    has_meta.add(task_id)

    if not has_conftest:
        raise ValueError("Missing conftest.py at zip root")
    if not tasks_by_id:
        raise ValueError(f"No task directories found under {prefix}")
    for tid in tasks_by_id:
        if tid not in has_challenge:
            raise ValueError(f"{tid}: missing challenge.md")
        if tid not in has_meta:
            raise ValueError(f"{tid}: missing metadata.json")
    return [tasks_by_id[tid] for tid in sorted(tasks_by_id)]


def _parse_s3_uri(uri: str) -> Tuple[str, str]:
    parsed = urlparse(uri)
    if parsed.scheme != "s3" or not parsed.netloc:
        return "", ""
    return parsed.netloc, parsed.path.lstrip("/")


def _handle_get_grader_config(ddb: Any, s3_client: Any, cfg: Dict[str, Any]) -> Dict[str, Any]:
    cfg_repo = GraderConfigRepository(table_name=cfg["grader_config_table"], dynamodb=ddb)
    backends = cfg_repo.list_backends() if cfg["grader_config_table"] else []
    sources = cfg_repo.list_sources() if cfg["grader_config_table"] else []
    known_ids = {s["id"] for s in sources}
    for row in _scan_all(ddb.Table(cfg["game_source_table"])):
        gid = str(row.get("game") or "").strip()
        if gid and gid not in known_ids:
            sources.append(
                {
                    "kind": GraderConfigRepository.KIND_PYTHON_SOURCE,
                    "id": gid,
                    "enabled": True,
                    "source": str(row.get("source") or ""),
                    "label": gid,
                    "order": 100,
                }
            )
    s3 = _s3(s3_client)
    enriched_sources = []
    for src in sources:
        item = dict(src)
        item["targetEnvironment"] = normalize_target_environment(item.get("targetEnvironment"))
        bkt, key = _parse_s3_uri(str(item.get("source") or ""))
        if bkt and key:
            try:
                obj = s3.get_object(Bucket=bkt, Key=key)
                tasks = _inspect_pack_tasks(obj["Body"].read(), str(item["id"]))
                item["tasks"] = tasks
            except Exception:
                item["tasks"] = []
        else:
            item["tasks"] = []
        enriched_sources.append(item)
    return _json_response(200, {"backends": backends, "sources": enriched_sources})


def _handle_post_grader_config(ddb: Any, audit_table: Any, cfg: Dict[str, Any], body: Dict[str, Any], ip_hash: str) -> Dict[str, Any]:
    cfg_repo = GraderConfigRepository(table_name=cfg["grader_config_table"], dynamodb=ddb)
    kind = str(body.get("kind") or "").strip().upper()
    item_id = str(body.get("id") or "").strip()
    try:
        if kind == GraderConfigRepository.KIND_BACKEND:
            saved = cfg_repo.set_backend(
                item_id,
                enabled=bool(body.get("enabled", True)),
                label=body.get("label"),
                description=body.get("description"),
                order=body.get("order"),
            )
        elif kind == GraderConfigRepository.KIND_PYTHON_SOURCE:
            saved = cfg_repo.set_source(
                item_id,
                enabled=body.get("enabled"),
                source=body.get("source"),
                label=body.get("label"),
                description=body.get("description"),
                order=body.get("order"),
                starts_at=body.get("startsAt"),
                ends_at=body.get("endsAt"),
                allowed_emails=body.get("allowedEmails"),
                target_environment=body.get("targetEnvironment"),
            )
        else:
            return _json_response(400, {"error": "kind must be BACKEND or PYTHON_SOURCE"})
    except ValueError as exc:
        return _json_response(400, {"error": str(exc)})

    write_audit(audit_table, action="UPDATE_GRADER_CONFIG", target=f"{kind}:{item_id}", details={"enabled": saved.get("enabled")}, ip_hash=ip_hash)
    return _json_response(200, {"item": saved})


def _handle_register_lab_pack(ddb: Any, s3_client: Any, audit_table: Any, cfg: Dict[str, Any], body: Dict[str, Any], ip_hash: str) -> Dict[str, Any]:
    game = str(body.get("game") or "").strip()
    s3_key = str(body.get("s3Key") or "").strip()
    if not _GAME_ID_RE.match(game):
        return _json_response(400, {"error": "Invalid game identifier"})
    if (
        not s3_key.startswith(f"uploads/{game}/")
        or not s3_key.endswith(".zip")
        or ".." in s3_key
        or "\\" in s3_key
    ):
        return _json_response(400, {"error": "Invalid upload S3 key"})
    bucket = cfg["game_source_bucket"]
    if not bucket:
        return _json_response(500, {"error": "GAME_SOURCE_BUCKET not configured"})

    s3 = _s3(s3_client)
    try:
        if hasattr(s3, "head_object"):
            head = s3.head_object(Bucket=bucket, Key=s3_key)
            content_len = int(head.get("ContentLength") or 0)
            if content_len > _MAX_UPLOAD_ZIP_BYTES:
                return _json_response(400, {"error": f"Lab pack zip exceeds maximum size ({_MAX_UPLOAD_ZIP_BYTES} bytes)"})
        body_stream = s3.get_object(Bucket=bucket, Key=s3_key)["Body"]
        try:
            raw_bytes = body_stream.read(_MAX_UPLOAD_ZIP_BYTES + 1)
        except TypeError:
            raw_bytes = body_stream.read()
        if len(raw_bytes) > _MAX_UPLOAD_ZIP_BYTES:
            return _json_response(400, {"error": f"Lab pack zip exceeds maximum size ({_MAX_UPLOAD_ZIP_BYTES} bytes)"})
        tasks = _inspect_pack_tasks(raw_bytes, game)
        zip_target_env = _inspect_pack_environment(raw_bytes, game)
        target_env = normalize_target_environment(body.get("targetEnvironment") or zip_target_env)
    except (ValueError, zipfile.BadZipFile) as exc:
        return _json_response(400, {"error": f"Invalid lab pack zip: {exc}"})

    dest_key = f"{game}.zip"
    s3.copy_object(Bucket=bucket, CopySource={"Bucket": bucket, "Key": s3_key}, Key=dest_key)
    s3_uri = f"s3://{bucket}/{dest_key}"

    GameSourceRepository(table_name=cfg["game_source_table"], dynamodb=ddb).save(game, s3_uri)
    cfg_repo = GraderConfigRepository(table_name=cfg["grader_config_table"], dynamodb=ddb)
    saved = cfg_repo.set_source(
        game,
        enabled=bool(body.get("enabled", True)),
        source=s3_uri,
        label=str(body.get("label") or game).strip(),
        description=str(body.get("description") or "").strip(),
        target_environment=target_env,
    )
    write_audit(
        audit_table,
        action="REGISTER_LAB_PACK",
        target=game,
        details={"s3Uri": s3_uri, "taskCount": len(tasks), "targetEnvironment": target_env},
        ip_hash=ip_hash,
    )
    return _json_response(
        200,
        {
            "game": game,
            "s3Uri": s3_uri,
            "taskCount": len(tasks),
            "targetEnvironment": target_env,
            "tasks": tasks,
            "item": saved,
        },
    )


def _handle_mp_status(ddb: Any, vm_client: Any, cfg: Dict[str, Any]) -> Dict[str, Any]:
    if not cfg["mp_room_table"]:
        return _json_response(200, {"available": False})
    room_tbl = ddb.Table(cfg["mp_room_table"])
    items = _scan_all(room_tbl)
    runtime_cfg = next((i for i in items if i.get("roomId") == mp_app.RUNTIME_CONFIG_ROOM_ID), {})
    rooms = [i for i in items if not str(i.get("roomId") or "").startswith("__")]
    profiles = []
    for it in items:
        rid = str(it.get("roomId") or "")
        if rid.startswith(mp_app.PROFILE_ROOM_PREFIX):
            profiles.append(
                {
                    "playerId": rid[len(mp_app.PROFILE_ROOM_PREFIX) :],
                    "displayName": str(it.get("displayName") or ""),
                    "changesToday": _to_int(it.get("changesToday"), 0),
                    "locked": bool(it.get("locked")),
                    "updatedAt": _to_int(it.get("updatedAt"), 0),
                }
            )
    profiles.sort(key=lambda p: p["playerId"])

    active_vms: List[Dict[str, Any]] = []
    if cfg["mp_image_arn"]:
        try:
            active_vms = mp_app._list_active_microvms(_microvm(vm_client), cfg["mp_image_arn"])
        except Exception:
            active_vms = []
    running = sum(1 for v in active_vms if v.get("state") == "RUNNING")

    prev_env = os.getenv("MP_NAME_BLOCKLIST")
    os.environ["MP_NAME_BLOCKLIST"] = cfg["mp_blocklist_env"]
    try:
        blocklist = mp_app.resolve_effective_blocklist(runtime_cfg)
    finally:
        if prev_env is None:
            os.environ.pop("MP_NAME_BLOCKLIST", None)
        else:
            os.environ["MP_NAME_BLOCKLIST"] = prev_env

    return _json_response(
        200,
        {
            "available": True,
            "effectiveEnabled": runtime_cfg.get("enabled") is not False,
            "runtimeConfig": runtime_cfg,
            "rooms": rooms,
            "activeMicrovms": active_vms,
            "estimatedHourlyBaselineUsd": round(running * 0.063, 3),
            "profiles": profiles,
            "blocklist": {
                "defaultCount": len(mp_app.DEFAULT_RESERVED_NAME_TERMS) + len(mp_app.DEFAULT_PROFANITY_NAME_TERMS),
                "envTerms": sorted(mp_app.parse_blocklist_terms(cfg["mp_blocklist_env"])),
                "customTerms": sorted(mp_app.parse_blocklist_terms(runtime_cfg.get("blockedNameTerms"))),
                "replaceDefaultBlocklist": bool(runtime_cfg.get("replaceDefaultBlocklist")),
                "effectiveCount": len(blocklist.get("allTerms") or []),
            },
            "guardrail": {
                "id": cfg["mp_guardrail_id"],
                "version": cfg["mp_guardrail_version"],
                "enabled": bool(cfg["mp_guardrail_id"] and cfg["mp_guardrail_version"]),
            },
        },
    )


def _handle_mp_config(ddb: Any, audit_table: Any, cfg: Dict[str, Any], body: Dict[str, Any], ip_hash: str) -> Dict[str, Any]:
    if not cfg["mp_room_table"]:
        return _json_response(404, {"error": "Multiplayer is not enabled"})
    room_tbl = ddb.Table(cfg["mp_room_table"])
    existing = _to_plain((room_tbl.get_item(Key={"roomId": mp_app.RUNTIME_CONFIG_ROOM_ID})).get("Item") or {})
    item: Dict[str, Any] = {
        **existing,
        "roomId": mp_app.RUNTIME_CONFIG_ROOM_ID,
        "updatedAt": int(time.time()),
    }
    if "enabled" in body:
        item["enabled"] = bool(body["enabled"])
    if "notice" in body:
        item["notice"] = str(body["notice"] or "").strip()[:300]
    if "allowedRooms" in body:
        item["allowedRooms"] = str(body["allowedRooms"] or "").strip()
    if "maxActiveMicrovms" in body:
        val = body["maxActiveMicrovms"]
        item["maxActiveMicrovms"] = None if val in (None, "") else max(1, min(50, _to_int(val, 1)))
    if "activeHours" in body:
        item["activeHours"] = str(body["activeHours"] or "").strip()
    room_tbl.put_item(Item=item)
    write_audit(audit_table, action="UPDATE_MP_CONFIG", target="multiplayer", details={"enabled": item.get("enabled"), "allowedRooms": item.get("allowedRooms")}, ip_hash=ip_hash)
    return _json_response(200, {"runtimeConfig": item})


def _handle_mp_test_name(ddb: Any, bedrock_client: Any, cfg: Dict[str, Any], body: Dict[str, Any]) -> Dict[str, Any]:
    if not cfg["mp_room_table"]:
        return _json_response(404, {"error": "Multiplayer is not enabled"})
    raw_name = body.get("displayName")
    room_tbl = ddb.Table(cfg["mp_room_table"])
    runtime_cfg = _to_plain((room_tbl.get_item(Key={"roomId": mp_app.RUNTIME_CONFIG_ROOM_ID})).get("Item") or {})

    normalized, err = mp_app.validate_display_name_syntax(raw_name)
    if err or normalized is None:
        return _json_response(200, {"allowed": False, "normalized": "", "layer": "syntax", "reason": err or "Invalid format"})

    prev_env = os.getenv("MP_NAME_BLOCKLIST")
    os.environ["MP_NAME_BLOCKLIST"] = cfg["mp_blocklist_env"]
    try:
        blocklist = mp_app.resolve_effective_blocklist(runtime_cfg)
    finally:
        if prev_env is None:
            os.environ.pop("MP_NAME_BLOCKLIST", None)
        else:
            os.environ["MP_NAME_BLOCKLIST"] = prev_env

    blocked_reason = mp_app.check_display_name_blocklist(normalized, blocklist)
    if blocked_reason:
        return _json_response(200, {"allowed": False, "normalized": normalized, "layer": "blocklist", "reason": blocked_reason})

    prev_gid = os.getenv("MP_NAME_GUARDRAIL_ID")
    prev_gver = os.getenv("MP_NAME_GUARDRAIL_VERSION")
    os.environ["MP_NAME_GUARDRAIL_ID"] = cfg["mp_guardrail_id"]
    os.environ["MP_NAME_GUARDRAIL_VERSION"] = cfg["mp_guardrail_version"]
    try:
        guard_allowed, guard_reason = mp_app._evaluate_bedrock_guardrail(normalized, bedrock_client=bedrock_client)
    finally:
        if prev_gid is None:
            os.environ.pop("MP_NAME_GUARDRAIL_ID", None)
        else:
            os.environ["MP_NAME_GUARDRAIL_ID"] = prev_gid
        if prev_gver is None:
            os.environ.pop("MP_NAME_GUARDRAIL_VERSION", None)
        else:
            os.environ["MP_NAME_GUARDRAIL_VERSION"] = prev_gver

    if not guard_allowed:
        return _json_response(200, {"allowed": False, "normalized": normalized, "layer": "guardrail", "reason": guard_reason or "Blocked by Bedrock Guardrail"})
    return _json_response(200, {"allowed": True, "normalized": normalized, "layer": "pass", "reason": "Allowed"})


def _validate_voice_question(payload: Dict[str, Any], valid_services: set[str]) -> Dict[str, Any]:
    """Validate and normalize a Voice Practice Q&A question matching src/VoicePractice/questions.mjs."""
    qid = str(payload.get("id") or "").strip()
    service_id = str(payload.get("serviceId") or "").strip()
    status = str(payload.get("status") or "draft").strip()
    version = payload.get("version")
    title = str(payload.get("title") or "").strip()

    if not _ID_RE.match(qid) or not _ID_RE.match(service_id):
        raise ValueError("id and serviceId must match ^[a-zA-Z0-9_-]{1,100}$")
    if valid_services and service_id not in valid_services:
        raise ValueError(f"Unknown serviceId '{service_id}'")
    if status not in _VALID_VOICE_STATUSES:
        raise ValueError("status must be draft, approved, or retired")
    if not isinstance(version, int) or isinstance(version, bool) or version < 1:
        raise ValueError("version must be an integer >= 1")
    if not title or len(title) > 150:
        raise ValueError("title must be 1-150 characters")

    prompts = payload.get("prompts")
    if not isinstance(prompts, dict) or not prompts:
        raise ValueError("prompts must be a non-empty object")
    clean_prompts: Dict[str, str] = {}
    for lang, text in prompts.items():
        if lang not in _VALID_VOICE_LANGS or not isinstance(text, str) or not text.strip() or len(text) > 2000:
            raise ValueError(f"Invalid prompt for language '{lang}'")
        clean_prompts[lang] = text.strip()

    concepts = payload.get("concepts")
    if not isinstance(concepts, list) or not (1 <= len(concepts) <= 8):
        raise ValueError("concepts must contain 1-8 items")
    clean_concepts: List[Dict[str, Any]] = []
    seen_ids: set[str] = set()
    weight_sum = 0
    for c in concepts:
        if not isinstance(c, dict):
            raise ValueError("Each concept must be an object")
        cid = str(c.get("id") or "").strip()
        desc = str(c.get("description") or "").strip()
        weight = c.get("weight")
        if not _CONCEPT_ID_RE.match(cid) or cid in seen_ids:
            raise ValueError(f"Duplicate or invalid concept id '{cid}'")
        if not desc or len(desc) > 500:
            raise ValueError(f"Invalid description for concept '{cid}'")
        if not isinstance(weight, int) or isinstance(weight, bool) or not (1 <= weight <= 100):
            raise ValueError(f"Concept weight for '{cid}' must be integer 1-100")
        seen_ids.add(cid)
        weight_sum += weight
        clean_concepts.append({"id": cid, "description": desc, "weight": weight})
    if weight_sum != 100:
        raise ValueError(f"Concept weights must sum to 100 (got {weight_sum})")

    def _clean_list(key: str) -> List[str]:
        val = payload.get(key)
        if not isinstance(val, list) or len(val) > 12:
            raise ValueError(f"{key} must be an array of at most 12 strings")
        out = []
        for entry in val:
            if not isinstance(entry, str) or not entry.strip() or len(entry) > 600:
                raise ValueError(f"Each item in {key} must be 1-600 chars")
            out.append(entry.strip())
        return out

    misconceptions = _clean_list("misconceptions")
    acceptable = _clean_list("acceptableAnswers")
    ref_answer = str(payload.get("referenceAnswer") or "").strip()
    if not ref_answer or len(ref_answer) > 2000:
        raise ValueError("referenceAnswer must be 1-2000 characters")

    clean_sources: List[str] = []
    raw_sources = payload.get("sources")
    if raw_sources is not None:
        if not isinstance(raw_sources, list) or len(raw_sources) > 50:
            raise ValueError("sources must be an array of at most 50 AWS URLs")
        for url in raw_sources:
            u = str(url or "").strip()
            parsed = urlparse(u)
            if (
                not u
                or len(u) > 2000
                or parsed.scheme != "https"
                or parsed.username
                or parsed.password
                or parsed.hostname not in _VALID_SOURCE_HOSTS
            ):
                raise ValueError(f"Invalid AWS source URL: {u}")
            if u not in clean_sources:
                clean_sources.append(u)

    result: Dict[str, Any] = {
        "id": qid,
        "serviceId": service_id,
        "version": version,
        "status": status,
        "title": title,
        "prompts": clean_prompts,
        "concepts": clean_concepts,
        "misconceptions": misconceptions,
        "acceptableAnswers": acceptable,
        "referenceAnswer": ref_answer,
    }
    if clean_sources:
        result["sources"] = clean_sources
    return result


def _handle_voice_list(ddb: Any, cfg: Dict[str, Any], event: Dict[str, Any]) -> Dict[str, Any]:
    if not cfg["voice_table"]:
        return _json_response(200, {"available": False, "questions": [], "coverage": {"services": []}})
    rows = _query_all(ddb.Table(cfg["voice_table"]), KeyConditionExpression=Key("PK").eq("QUESTION_BANK"))
    services_catalog = _load_voice_services()
    counts_by_svc: Dict[str, Dict[str, int]] = {
        s["serviceId"]: {"approved": 0, "draft": 0, "retired": 0} for s in services_catalog
    }
    summary = {"total": len(rows), "approved": 0, "draft": 0, "retired": 0}
    for row in rows:
        st = str(row.get("status") or "draft")
        sid = str(row.get("serviceId") or "")
        if st in summary:
            summary[st] += 1
        if sid:
            counts_by_svc.setdefault(sid, {"approved": 0, "draft": 0, "retired": 0})
            if st in counts_by_svc[sid]:
                counts_by_svc[sid][st] += 1

    status_filter = _query(event, "status").strip().lower()
    svc_filter = _query(event, "serviceId").strip()
    search_q = _query(event, "q").strip().lower()
    filtered = []
    for row in rows:
        if status_filter and str(row.get("status") or "").lower() != status_filter:
            continue
        if svc_filter and str(row.get("serviceId") or "") != svc_filter:
            continue
        if search_q:
            hay = f"{row.get('id', '')} {row.get('serviceId', '')} {row.get('title', '')}".lower()
            if search_q not in hay:
                continue
        filtered.append(row)
    filtered.sort(key=lambda r: (str(r.get("serviceId") or ""), str(r.get("id") or "")))

    cov_list = []
    label_map = {s["serviceId"]: s["label"] for s in services_catalog}
    for sid in sorted(counts_by_svc):
        c = counts_by_svc[sid]
        cov_list.append(
            {
                "serviceId": sid,
                "label": label_map.get(sid, sid),
                "approvedCount": c["approved"],
                "draftCount": c["draft"],
                "retiredCount": c["retired"],
            }
        )
    covered = sum(1 for item in cov_list if item["approvedCount"] > 0)
    return _json_response(
        200,
        {
            "available": True,
            "summary": summary,
            "questions": filtered,
            "coverage": {"totalServices": len(cov_list), "coveredServices": covered, "services": cov_list},
        },
    )


def _handle_voice_save(ddb: Any, audit_table: Any, cfg: Dict[str, Any], service_id: str, qid: str, body: Dict[str, Any], ip_hash: str) -> Dict[str, Any]:
    if not cfg["voice_table"]:
        return _json_response(404, {"error": "Voice practice is not enabled"})
    tbl = ddb.Table(cfg["voice_table"])
    sk = f"SERVICE#{service_id}#QUESTION#{qid}"
    before = _to_plain((tbl.get_item(Key={"PK": "QUESTION_BANK", "SK": sk})).get("Item") or {})
    expected_rev = body.get("expectedRevision")
    before_rev = before.get("revision") if before else None
    if expected_rev != before_rev:
        return _json_response(409, {"error": "Question revision changed; reload before saving"})

    valid_services = {s["serviceId"] for s in _load_voice_services()}
    payload = {**body, "serviceId": service_id, "id": qid}
    if before:
        payload["version"] = max(_to_int(payload.get("version"), 1), _to_int(before.get("version"), 1) + 1)
    try:
        clean = _validate_voice_question(payload, valid_services)
    except ValueError as exc:
        return _json_response(400, {"error": str(exc)})

    now_sec = int(time.time())
    next_rev = 0 if before_rev is None else int(before_rev) + 1
    item = {
        "PK": "QUESTION_BANK",
        "SK": sk,
        **clean,
        "revision": next_rev,
        "updatedAt": now_sec,
    }
    if clean["status"] == "approved":
        item["approvedAt"] = now_sec
    elif before and before.get("approvedAt"):
        item["approvedAt"] = before["approvedAt"]

    try:
        if before_rev is None:
            tbl.put_item(Item=item, ConditionExpression="attribute_not_exists(PK)")
        else:
            tbl.put_item(
                Item=item,
                ConditionExpression="revision = :rev",
                ExpressionAttributeValues={":rev": before_rev},
            )
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
            return _json_response(409, {"error": "Question revision changed concurrently"})
        raise

    write_audit(audit_table, action="SAVE_VOICE_QUESTION", target=f"{service_id}:{qid}", details={"status": item["status"], "version": item["version"], "revision": next_rev}, ip_hash=ip_hash)
    return _json_response(200, {"question": item})


def _handle_voice_status(ddb: Any, audit_table: Any, cfg: Dict[str, Any], service_id: str, qid: str, body: Dict[str, Any], ip_hash: str) -> Dict[str, Any]:
    if not cfg["voice_table"]:
        return _json_response(404, {"error": "Voice practice is not enabled"})
    action = str(body.get("action") or "").strip().lower()
    expected_rev = body.get("expectedRevision")
    status_map = {"approve": "approved", "retire": "retired", "draft": "draft"}
    if action not in status_map or not isinstance(expected_rev, int) or isinstance(expected_rev, bool):
        return _json_response(400, {"error": "action (approve|retire|draft) and expectedRevision integer are required"})

    tbl = ddb.Table(cfg["voice_table"])
    sk = f"SERVICE#{service_id}#QUESTION#{qid}"
    before = _to_plain((tbl.get_item(Key={"PK": "QUESTION_BANK", "SK": sk})).get("Item") or {})
    if not before or before.get("revision") != expected_rev:
        return _json_response(409, {"error": "Question revision changed or missing"})

    now_sec = int(time.time())
    new_status = status_map[action]
    next_rev = expected_rev + 1
    item = {**before, "status": new_status, "revision": next_rev, "updatedAt": now_sec}
    if new_status == "approved":
        item["approvedAt"] = now_sec
    try:
        tbl.put_item(
            Item=item,
            ConditionExpression="revision = :rev",
            ExpressionAttributeValues={":rev": expected_rev},
        )
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
            return _json_response(409, {"error": "Question revision changed concurrently"})
        raise

    write_audit(audit_table, action="SET_VOICE_QUESTION_STATUS", target=f"{service_id}:{qid}", details={"status": new_status, "revision": next_rev}, ip_hash=ip_hash)
    return _json_response(200, {"question": item})


def handle_request(
    event: Dict[str, Any],
    *,
    dynamodb: Any = None,
    s3_client: Any = None,
    cognito_client: Any = None,
    microvm_client: Any = None,
    bedrock_client: Any = None,
    verify_jwt: Optional[Callable[[str], Dict[str, Any]]] = None,
    now_fn: Optional[Callable[[], datetime]] = None,
    **deps: Any,
) -> Dict[str, Any]:
    """Dispatch all /Admin/* Teacher Portal API routes (Cognito teachers group required)."""
    cfg = _cfg(deps)
    method = _method(event)
    if method == "OPTIONS":
        return _json_response(200, {"ok": True})

    try:
        user = extract_verified_user(event, verify_jwt=verify_jwt)
    except AuthError as exc:
        return _json_response(401, {"authenticated": False, "error": str(exc) or "Authentication required"})

    if not is_teacher(user):
        return _json_response(
            403,
            {
                "authenticated": True,
                "isTeacher": False,
                "email": user["email"],
                "error": "Teacher access required (account must belong to the Cognito 'teachers' group).",
            },
        )

    if not require_csrf_header(event, method):
        return _json_response(403, {"error": "Missing or invalid X-Requested-With CSRF header"})

    ddb = _ddb(dynamodb)
    audit_table = ddb.Table(cfg["audit_table"])
    ip_hash = extract_client_ip_hash(event)
    actor_email = user["email"]
    now_dt = now_fn() if now_fn else datetime.now(timezone.utc)
    now_sec = int(now_dt.timestamp())
    path = _route_path(event)

    if method == "GET" and path in ("/auth/me", "/session"):
        return _json_response(
            200,
            {
                "authenticated": True,
                "isTeacher": True,
                "email": actor_email,
                "groups": user.get("groups", []),
                "stackName": cfg["stack_name"],
                "features": {"voice": bool(cfg["voice_table"]), "multiplayer": bool(cfg["mp_room_table"])},
            },
        )

    # Authenticated teacher routes
    if method == "GET" and path == "/overview":
        return _handle_overview(ddb, cognito_client, cfg, microvm_client, now_dt)
    if method == "GET" and path == "/audit":
        return _json_response(200, {"entries": list_audit(audit_table, limit=_to_int(_query(event, "limit"), 100))})

    # Tab 2: Gradebook & Student Drilldown
    if method == "GET" and path == "/gradebook":
        return _json_response(200, _build_gradebook(ddb, cognito_client, cfg, game_filter=_query(event, "game").strip()))
    if method == "GET" and path in ("/gradebook/export", "/gradebook/export.xlsx"):
        return _handle_gradebook_export(ddb, cognito_client, cfg, _query(event, "game").strip())

    m_student = re.match(r"^/students/([^/]+)$", path)
    if m_student and method == "GET":
        email = unquote(m_student.group(1)).strip()
        if not _EMAIL_RE.match(email):
            return _json_response(400, {"error": "Invalid student email"})
        return _handle_student_detail(ddb, s3_client, audit_table, cfg, email, now_dt)

    m_student_act = re.match(r"^/students/([^/]+)/(clear-hint|unlock-task|reset-marks|reset-voice-cooldown|unbind-aws-account)$", path)
    if m_student_act and method == "POST":
        email = unquote(m_student_act.group(1)).strip()
        if not _EMAIL_RE.match(email):
            return _json_response(400, {"error": "Invalid student email"})
        body = _json_body(event)
        if body is None:
            return _json_response(400, {"error": "Invalid JSON body"})
        sub = m_student_act.group(2)
        if sub == "clear-hint":
            return _handle_clear_hint(ddb, audit_table, cfg, email, body, ip_hash)
        if sub == "unlock-task":
            return _handle_unlock_task(ddb, audit_table, cfg, email, body, ip_hash)
        if sub == "reset-marks":
            return _handle_reset_marks(ddb, audit_table, cfg, email, body, ip_hash)
        if sub == "unbind-aws-account":
            return _handle_unbind_aws_account(ddb, audit_table, cfg, email, body, actor_email=actor_email, ip_hash=ip_hash)
        return _handle_reset_voice_cooldown(ddb, audit_table, cfg, email, body, ip_hash)

    # Tab 3: Instructor-Provisioned Cognito User Accounts (no public self-registration)
    if method == "GET" and path == "/users":
        return _handle_list_users(ddb, cognito_client, cfg, now_dt)
    if method == "POST" and path == "/users/provision":
        body = _json_body(event)
        if body is None:
            return _json_response(400, {"error": "Invalid JSON body"})
        return _handle_provision_users(cognito_client, audit_table, cfg, body, actor_email=actor_email, ip_hash=ip_hash)
    if method == "POST" and path == "/users/action":
        body = _json_body(event)
        if body is None:
            return _json_response(400, {"error": "Invalid JSON body"})
        return _handle_user_action(cognito_client, audit_table, cfg, body, actor_email=actor_email, ip_hash=ip_hash)

    # Tab 4: Lab Packs & Grader Configuration
    if method == "GET" and path == "/grader-config":
        return _handle_get_grader_config(ddb, s3_client, cfg)
    if method == "POST" and path == "/grader-config":
        body = _json_body(event)
        if body is None:
            return _json_response(400, {"error": "Invalid JSON body"})
        return _handle_post_grader_config(ddb, audit_table, cfg, body, ip_hash)
    if method == "POST" and path == "/lab-packs/upload-url":
        body = _json_body(event) or {}
        game = str(body.get("game") or "").strip()
        if not _GAME_ID_RE.match(game):
            return _json_response(400, {"error": "Invalid game identifier"})
        if not cfg["game_source_bucket"]:
            return _json_response(500, {"error": "GAME_SOURCE_BUCKET not configured"})
        s3_key = f"uploads/{game}/{now_sec}-{secrets.token_hex(4)}.zip"
        url = _s3(s3_client).generate_presigned_url(
            "put_object",
            Params={"Bucket": cfg["game_source_bucket"], "Key": s3_key, "ContentType": "application/zip"},
            ExpiresIn=600,
        )
        return _json_response(200, {"uploadUrl": url, "s3Key": s3_key, "bucket": cfg["game_source_bucket"], "expiresIn": 600})
    if method == "POST" and path == "/lab-packs/register":
        body = _json_body(event)
        if body is None:
            return _json_response(400, {"error": "Invalid JSON body"})
        return _handle_register_lab_pack(ddb, s3_client, audit_table, cfg, body, ip_hash)

    # Tab 5: Co-op Multiplayer & Name Moderation
    if method == "GET" and path == "/multiplayer/status":
        return _handle_mp_status(ddb, microvm_client, cfg)
    if method == "POST" and path == "/multiplayer/config":
        body = _json_body(event)
        if body is None:
            return _json_response(400, {"error": "Invalid JSON body"})
        return _handle_mp_config(ddb, audit_table, cfg, body, ip_hash)
    if method == "POST" and path == "/multiplayer/sweep":
        if not cfg["mp_room_table"]:
            return _json_response(404, {"error": "Multiplayer is not enabled"})
        body = _json_body(event) or {}
        prev_img = os.getenv("MP_MICROVM_IMAGE_ARN")
        os.environ["MP_MICROVM_IMAGE_ARN"] = cfg["mp_image_arn"]
        try:
            res = mp_app.handle_event(
                {"action": "mp_sweep", "forceTerminate": bool(body.get("forceTerminate", True))},
                dynamodb=ddb,
                microvm_client=microvm_client,
                room_table_name=cfg["mp_room_table"],
            )
        finally:
            if prev_img is None:
                os.environ.pop("MP_MICROVM_IMAGE_ARN", None)
            else:
                os.environ["MP_MICROVM_IMAGE_ARN"] = prev_img
        write_audit(audit_table, action="SWEEP_MP_VMS", target="multiplayer", details=res, ip_hash=ip_hash)
        return _json_response(200, res)
    if method == "POST" and path == "/multiplayer/blocklist":
        if not cfg["mp_room_table"]:
            return _json_response(404, {"error": "Multiplayer is not enabled"})
        body = _json_body(event) or {}
        custom_terms = mp_app.parse_blocklist_terms(body.get("customBlockedNameTerms"))
        replace_default = bool(body.get("replaceDefaultBlocklist"))
        room_tbl = ddb.Table(cfg["mp_room_table"])
        existing = _to_plain((room_tbl.get_item(Key={"roomId": mp_app.RUNTIME_CONFIG_ROOM_ID})).get("Item") or {})
        item = {
            **existing,
            "roomId": mp_app.RUNTIME_CONFIG_ROOM_ID,
            "blockedNameTerms": custom_terms,
            "replaceDefaultBlocklist": replace_default,
            "updatedAt": now_sec,
        }
        room_tbl.put_item(Item=item)
        write_audit(audit_table, action="UPDATE_MP_BLOCKLIST", target="multiplayer", details={"customCount": len(custom_terms), "replaceDefault": replace_default}, ip_hash=ip_hash)
        return _json_response(200, {"customBlockedNameTerms": custom_terms, "replaceDefaultBlocklist": replace_default})
    if method == "POST" and path == "/multiplayer/test-name":
        body = _json_body(event) or {}
        return _handle_mp_test_name(ddb, bedrock_client, cfg, body)
    m_mp_prof = re.match(r"^/multiplayer/profiles/([^/]+)/reset$", path)
    if m_mp_prof and method == "POST":
        if not cfg["mp_room_table"]:
            return _json_response(404, {"error": "Multiplayer is not enabled"})
        pid = unquote(m_mp_prof.group(1)).strip().lower()
        if not _PLAYER_ID_RE.match(pid):
            return _json_response(400, {"error": "Invalid playerId"})
        body = _json_body(event) or {}
        new_name = str(body.get("newName") or "").strip() or mp_app.default_display_name(pid)
        locked = bool(body.get("lock", True))
        room_tbl = ddb.Table(cfg["mp_room_table"])
        rk = mp_app.profile_record_id(pid)
        existing = _to_plain((room_tbl.get_item(Key={"roomId": rk})).get("Item") or {})
        room_tbl.put_item(
            Item={
                **existing,
                "roomId": rk,
                "playerId": pid,
                "displayName": new_name,
                "locked": locked,
                "updatedAt": now_sec,
            }
        )
        write_audit(audit_table, action="RESET_MP_NAME", target=pid, details={"newName": new_name, "locked": locked}, ip_hash=ip_hash)
        return _json_response(200, {"playerId": pid, "displayName": new_name, "locked": locked})

    # Tab 6: Voice Practice Question Bank & Review
    if method == "GET" and path == "/voice/questions":
        return _handle_voice_list(ddb, cfg, event)
    if method == "GET" and path == "/voice/export":
        if not cfg["voice_table"]:
            return _json_response(404, {"error": "Voice practice is not enabled"})
        rows = _query_all(ddb.Table(cfg["voice_table"]), KeyConditionExpression=Key("PK").eq("QUESTION_BANK"))
        rows.sort(key=lambda r: (str(r.get("serviceId") or ""), str(r.get("id") or "")))
        write_audit(audit_table, action="EXPORT_VOICE_QUESTIONS", target="QUESTION_BANK", details={"count": len(rows)}, ip_hash=ip_hash)
        return _download_response(
            json.dumps(_to_plain(rows), indent=2, ensure_ascii=False) + "\n",
            content_type="application/json; charset=utf-8",
            filename="aws-warrior-voice-questions-private.json",
        )
    m_voice_save = re.match(r"^/voice/questions/([^/]+)/([^/]+)$", path)
    if m_voice_save and method == "PUT":
        body = _json_body(event)
        if body is None:
            return _json_response(400, {"error": "Invalid JSON body"})
        return _handle_voice_save(ddb, audit_table, cfg, unquote(m_voice_save.group(1)), unquote(m_voice_save.group(2)), body, ip_hash)
    m_voice_st = re.match(r"^/voice/questions/([^/]+)/([^/]+)/status$", path)
    if m_voice_st and method == "POST":
        body = _json_body(event)
        if body is None:
            return _json_response(400, {"error": "Invalid JSON body"})
        return _handle_voice_status(ddb, audit_table, cfg, unquote(m_voice_st.group(1)), unquote(m_voice_st.group(2)), body, ip_hash)

    return _json_response(404, {"error": f"Unknown route: {method} {path}"})


def lambda_handler(event: Dict[str, Any], _context: Any = None) -> Dict[str, Any]:
    return handle_request(event)
