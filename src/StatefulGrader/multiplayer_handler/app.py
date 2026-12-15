"""Control plane Lambda for AWS Warrior V2 Co-op Multiplayer (Lambda MicroVMs)."""
from __future__ import annotations

import base64
from datetime import datetime, timedelta, timezone
from decimal import Decimal
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import time
from typing import Any, Callable, Dict, List, Optional, Tuple
import unicodedata
from urllib.parse import urlparse

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)

_DEFAULT_DYNAMODB_RESOURCE: Any = None
_DEFAULT_MICROVM_CLIENT: Any = None
_DEFAULT_BEDROCK_RUNTIME_CLIENT: Any = None

DEFAULT_ROOM_ID = "cloudlands"
RUNTIME_CONFIG_ROOM_ID = "__config__"
PROFILE_ROOM_PREFIX = "__profile__#"
DEFAULT_NAME_MAX_CHANGES_PER_DAY = 5
DEFAULT_RESERVED_NAME_TERMS = (
    "admin",
    "administrator",
    "instructor",
    "teacher",
    "professor",
    "lecturer",
    "tutor",
    "staff",
    "moderator",
    "mod",
    "system",
    "root",
    "superuser",
    "official",
    "examiner",
    "grader",
    "awsadmin",
    "awsstaff",
)
DEFAULT_PROFANITY_NAME_TERMS = (
    "fuck",
    "shit",
    "bitch",
    "cunt",
    "dick",
    "cock",
    "pussy",
    "whore",
    "slut",
    "bastard",
    "nigger",
    "nigga",
    "faggot",
    "retard",
    "nazi",
    "hitler",
    "porn",
    "rape",
    "suicide",
    "diu",
    "on9",
    "pk",
    "pokgai",
    "hamkachan",
    "lanjiao",
    "dllm",
    "dklm",
    "仆街",
    "屌",
    "撚",
    "柒",
    "鳩",
    "屄",
    "操你",
    "媽逼",
    "肏",
)
DEFAULT_MICROVM_PORT = 8080
TICKET_TTL_SECONDS = 3600
PROXY_TOKEN_MINUTES = 60
ROOM_RECORD_TTL_SECONDS = 36000
DEFAULT_MAX_IDLE_SECONDS = 600
DEFAULT_SUSPENDED_SECONDS = 1800
DEFAULT_MAX_DURATION_SECONDS = 14400
ACTIVE_MICROVM_STATES = ("PENDING", "RUNNING", "SUSPENDED", "SUSPENDING")
LOCK_TTL_SECONDS = 25
FULL_ROOM_HINT_SECONDS = 45
POLL_TIMEOUT_SECONDS = 20.0
POLL_INTERVAL_SECONDS = 0.5

_ROOM_ID_RE = re.compile(r"^[a-z0-9-]{2,24}$")
_SESSION_ID_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
_LEET_MAP = str.maketrans({"0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b"})
_AWS_KEY_SHAPE_RE = re.compile(r"^(?:akia|asia)[0-9a-z]{16}$", re.IGNORECASE)
_RISKY_SYNTAX_TOKENS = frozenset(
    {
        "http",
        "https",
        "www",
        "javascript",
        "vbscript",
        "onerror",
        "onload",
        "onclick",
        "onmouseover",
        "script",
        "iframe",
        "eval",
        "document",
        "cookie",
    }
)
_FORBIDDEN_UNICODE_CATEGORIES = frozenset({"Cc", "Cf", "Cs", "Co", "Cn", "Mn", "Me", "Mc"})
_ACTIVE_HOURS_RE = re.compile(r"^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})(?:([Zz])|([+-])(\d{2}):?(\d{2}))?$")


class RoomCapacityError(RuntimeError):
    """Raised when launching another room would exceed MP_MAX_ACTIVE_MICROVMS."""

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


def _get_bedrock_runtime_client(bedrock_client: Any = None) -> Any:
    if bedrock_client is not None:
        return bedrock_client
    global _DEFAULT_BEDROCK_RUNTIME_CLIENT
    if _DEFAULT_BEDROCK_RUNTIME_CLIENT is None:
        _DEFAULT_BEDROCK_RUNTIME_CLIENT = boto3.client(
            "bedrock-runtime",
            config=Config(
                connect_timeout=3,
                read_timeout=5,
                retries={"max_attempts": 2, "mode": "standard"},
            ),
        )
    return _DEFAULT_BEDROCK_RUNTIME_CLIENT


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


def _session_table_name() -> str:
    return os.getenv("GAME_SESSION_TABLE", "").strip()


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


def _int_env(
    name: str,
    default: int,
    *,
    min_value: int,
    max_value: Optional[int] = None,
) -> int:
    raw = os.getenv(name)
    value = default
    if raw is not None and raw.strip():
        try:
            value = int(raw.strip())
        except ValueError:
            logger.warning("Invalid integer env %s=%r; using %d", name, raw, default)
            value = default
    value = max(min_value, value)
    if max_value is not None:
        value = min(max_value, value)
    return value


def _max_idle_seconds() -> int:
    return _int_env("MP_MAX_IDLE_SECONDS", DEFAULT_MAX_IDLE_SECONDS, min_value=60)


def _suspended_seconds() -> int:
    return _int_env("MP_SUSPENDED_SECONDS", DEFAULT_SUSPENDED_SECONDS, min_value=0)


def _max_duration_seconds() -> int:
    return _int_env(
        "MP_MAX_DURATION_SECONDS",
        DEFAULT_MAX_DURATION_SECONDS,
        min_value=60,
        max_value=28800,
    )


def parse_allowed_rooms(raw: Optional[str] = None) -> Tuple[str, List[str]]:
    source = os.getenv("MP_ALLOWED_ROOMS", DEFAULT_ROOM_ID) if raw is None else raw
    text = str(source or "").strip()
    if text == "*":
        return ("open", [DEFAULT_ROOM_ID])
    rooms: List[str] = []
    seen = set()
    for part in text.split(","):
        candidate = part.strip().lower()
        if candidate and _ROOM_ID_RE.match(candidate) and candidate not in seen:
            seen.add(candidate)
            rooms.append(candidate)
    if not rooms:
        rooms = [DEFAULT_ROOM_ID]
    mode = "locked" if len(rooms) == 1 else "picker"
    return (mode, rooms)


def resolve_requested_room(
    raw_room: Any,
    *,
    allowed_rooms_override: Optional[str] = None,
) -> Tuple[str, bool, str, List[str]]:
    mode, allowed_rooms = parse_allowed_rooms(allowed_rooms_override)
    if mode == "open":
        return (sanitize_room_id(raw_room), False, mode, allowed_rooms)
    candidate = str(raw_room or "").strip().lower()
    if candidate in allowed_rooms:
        return (candidate, False, mode, allowed_rooms)
    return (allowed_rooms[0], bool(candidate), mode, allowed_rooms)


def _max_active_microvms(
    mode: str,
    allowed_rooms: List[str],
    *,
    max_override: Optional[int] = None,
) -> int:
    if max_override is not None and int(max_override) >= 1:
        return int(max_override)
    default = len(allowed_rooms) if mode in ("locked", "picker") else 1
    return _int_env("MP_MAX_ACTIVE_MICROVMS", default, min_value=1)


def build_overflow_room_pool(
    mode: str,
    allowed_rooms: List[str],
    max_vms: int,
    *,
    preferred_room: str = "",
) -> List[str]:
    """Return ordered fill-first room candidates up to max_vms for automatic overflow bin-packing."""
    pool: List[str] = []
    seen = set()

    def add_room(rid: str) -> None:
        clean = str(rid or "").strip().lower()
        if clean and _ROOM_ID_RE.match(clean) and clean not in seen:
            seen.add(clean)
            pool.append(clean)

    if mode == "open" and preferred_room:
        add_room(preferred_room)
    for rid in allowed_rooms:
        add_room(rid)

    base = pool[0] if pool else DEFAULT_ROOM_ID
    suffix = 2
    while len(pool) < max(1, int(max_vms)):
        cand = f"{base}-{suffix}"
        if len(cand) > 24:
            cand = f"{base[:20]}-{suffix}"
        add_room(cand)
        suffix += 1
    return pool


def _mark_rooms_full(room_table: Any, room_ids: List[str], now_sec: int) -> None:
    if room_table is None or not room_ids:
        return
    full_until = int(now_sec) + FULL_ROOM_HINT_SECONDS
    ttl = int(now_sec) + ROOM_RECORD_TTL_SECONDS
    for rid in room_ids:
        if not rid or rid == RUNTIME_CONFIG_ROOM_ID or rid.startswith(PROFILE_ROOM_PREFIX):
            continue
        try:
            room_table.update_item(
                Key={"roomId": rid},
                UpdateExpression="SET fullUntil = :fu, updatedAt = :nowSec, expiresAt = if_not_exists(expiresAt, :ttl)",
                ExpressionAttributeValues={
                    ":fu": full_until,
                    ":nowSec": int(now_sec),
                    ":ttl": ttl,
                },
            )
        except Exception as exc:
            logger.warning("Failed marking fullUntil on room=%s: %s", rid, type(exc).__name__)


def _select_bin_packed_room(
    room_table: Any,
    *,
    preferred_room: str,
    pool: List[str],
    avoid_rooms: List[str],
    now_sec: int,
) -> Tuple[Optional[str], Optional[str]]:
    """Pick preferred_room if available, otherwise first non-full room in pool.

    Returns (selected_room_id, overflowed_from_room_id). Returns (None, preferred_room)
    when every room in the pool is currently marked full or avoided.
    """
    avoid_set = {str(r or "").strip().lower() for r in avoid_rooms if str(r or "").strip()}
    ordered: List[str] = []
    if preferred_room:
        ordered.append(preferred_room)
    for rid in pool:
        if rid not in ordered:
            ordered.append(rid)

    for rid in ordered:
        if rid in avoid_set:
            continue
        full_until = 0
        if room_table is not None:
            try:
                rec = room_table.get_item(Key={"roomId": rid}).get("Item") or {}
                full_until = _to_int(rec.get("fullUntil"), 0)
            except Exception:
                full_until = 0
        if full_until > int(now_sec):
            continue
        overflowed_from = preferred_room if rid != preferred_room else None
        return (rid, overflowed_from)

    return (None, preferred_room or (ordered[0] if ordered else DEFAULT_ROOM_ID))


def _load_runtime_config(room_table: Any) -> Dict[str, Any]:
    if room_table is None:
        return {}
    try:
        item = room_table.get_item(Key={"roomId": RUNTIME_CONFIG_ROOM_ID}).get("Item") or {}
        return dict(item) if isinstance(item, dict) else {}
    except Exception as exc:
        logger.warning("Failed reading runtime co-op config: %s", type(exc).__name__)
        return {}


def _runtime_settings(room_table: Any) -> Dict[str, Any]:
    cfg = _load_runtime_config(room_table)
    allowed_raw = cfg.get("allowedRooms")
    allowed_override = (
        str(allowed_raw).strip()
        if allowed_raw is not None and str(allowed_raw).strip()
        else None
    )
    raw_max = _to_int(cfg.get("maxActiveMicrovms"), 0)
    max_override = raw_max if raw_max >= 1 else None
    active_hours_spec = (
        str(cfg["activeHours"])
        if "activeHours" in cfg and cfg["activeHours"] is not None
        else os.getenv("MP_ACTIVE_HOURS", "")
    )
    return {
        "disabled": cfg.get("enabled") is False,
        "notice": str(cfg.get("notice") or "").strip(),
        "allowed_override": allowed_override,
        "max_override": max_override,
        "active_hours_spec": active_hours_spec,
        "raw_config": cfg,
    }


def is_within_active_hours(spec: Optional[str], now_sec: float) -> Tuple[bool, str]:
    text = str(spec or "").strip()
    if not text:
        return (True, "")
    match = _ACTIVE_HOURS_RE.match(text)
    if not match:
        logger.warning("Ignoring malformed MP_ACTIVE_HOURS=%r", text)
        return (True, "")
    sh, sm, eh, em = (int(match.group(i)) for i in range(1, 5))
    if sh > 23 or sm > 59 or eh > 23 or em > 59:
        logger.warning("Out-of-range hour/minute in MP_ACTIVE_HOURS=%r", text)
        return (True, "")
    z_flag = match.group(5)
    sign = match.group(6)
    oh_s = match.group(7)
    om_s = match.group(8)
    if z_flag or not sign:
        tz = timezone.utc
        tz_label = "UTC"
    else:
        oh, om = int(oh_s), int(om_s)
        if oh > 23 or om > 59:
            logger.warning("Out-of-range timezone offset in MP_ACTIVE_HOURS=%r", text)
            return (True, "")
        offset_min = (oh * 60 + om) * (-1 if sign == "-" else 1)
        tz = timezone(timedelta(minutes=offset_min))
        tz_label = "UTC" if offset_min == 0 else f"UTC{sign}{oh:02d}:{om:02d}"
    dt = datetime.fromtimestamp(float(now_sec), tz=tz)
    cur = dt.hour * 60 + dt.minute
    start = sh * 60 + sm
    end = eh * 60 + em
    label = f"{sh:02d}:{sm:02d}-{eh:02d}:{em:02d} {tz_label}"
    if start == end:
        return (True, label)
    if start < end:
        return (start <= cur < end, label)
    return (cur >= start or cur < end, label)


def sanitize_room_id(raw_room: Any) -> str:
    candidate = str(raw_room or "").strip().lower()
    return candidate if _ROOM_ID_RE.match(candidate) else DEFAULT_ROOM_ID


def default_display_name(player_id: str) -> str:
    return f"Warrior-{player_id[:4].upper()}"


def profile_record_id(player_id: str) -> str:
    return f"{PROFILE_ROOM_PREFIX}{player_id}"


def _is_cjk_char(ch: str) -> bool:
    code = ord(ch)
    return (
        (0x3400 <= code <= 0x4DBF)
        or (0x4E00 <= code <= 0x9FFF)
        or (0xF900 <= code <= 0xFAFF)
    )


def _is_allowed_display_char(ch: str) -> bool:
    code = ord(ch)
    return (
        (0x41 <= code <= 0x5A)
        or (0x61 <= code <= 0x7A)
        or (0x30 <= code <= 0x39)
        or ch in (" ", "-", "_")
        or _is_cjk_char(ch)
    )


def sanitize_display_name(raw_name: Any, player_id: str) -> str:
    text = unicodedata.normalize("NFC", str(raw_name or ""))
    filtered = "".join(
        ch
        for ch in text
        if unicodedata.category(ch) not in _FORBIDDEN_UNICODE_CATEGORIES and _is_allowed_display_char(ch)
    )
    cleaned = " ".join(filtered.split())[:20].strip()
    if cleaned:
        return cleaned
    return default_display_name(player_id)


def parse_blocklist_terms(raw: Any) -> List[str]:
    if raw is None:
        return []
    entries: List[str] = []
    if isinstance(raw, (list, tuple, set)):
        for item in raw:
            text = str(item or "")
            for line in text.splitlines():
                line = line.strip()
                if not line or line.startswith("#"):
                    continue
                entries.extend(part for part in line.split(","))
    else:
        for line in str(raw).splitlines():
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            entries.extend(part for part in line.split(","))

    terms: List[str] = []
    seen = set()
    for part in entries:
        term = " ".join(unicodedata.normalize("NFC", part).strip().lower().split())
        if not term or term in seen:
            continue
        seen.add(term)
        terms.append(term)
    return terms


def resolve_effective_blocklist(
    runtime_config: Dict[str, Any],
    env_raw: Optional[str] = None,
) -> Dict[str, Any]:
    cfg = runtime_config if isinstance(runtime_config, dict) else {}
    replace_defaults = cfg.get("replaceDefaultBlocklist") is True
    reserved = [] if replace_defaults else parse_blocklist_terms(DEFAULT_RESERVED_NAME_TERMS)
    profanity = [] if replace_defaults else parse_blocklist_terms(DEFAULT_PROFANITY_NAME_TERMS)
    env_source = os.getenv("MP_NAME_BLOCKLIST", "") if env_raw is None else env_raw
    custom: List[str] = []
    seen_custom = set()
    for term in parse_blocklist_terms(env_source) + parse_blocklist_terms(cfg.get("blockedNameTerms")):
        if term not in seen_custom:
            seen_custom.add(term)
            custom.append(term)
    all_terms: List[str] = []
    seen_all = set()
    for term in reserved + profanity + custom:
        if term not in seen_all:
            seen_all.add(term)
            all_terms.append(term)
    return {
        "reserved": reserved,
        "profanity": profanity,
        "custom": custom,
        "replaceDefaults": replace_defaults,
        "allTerms": all_terms,
    }


def validate_display_name_syntax(raw_name: Any) -> Tuple[Optional[str], Optional[str]]:
    if raw_name is None:
        return (None, "Display name must be 2-20 characters.")
    nfc = unicodedata.normalize("NFC", str(raw_name))
    for ch in nfc:
        if unicodedata.category(ch) in _FORBIDDEN_UNICODE_CATEGORIES:
            return (None, "Display name contains disallowed formatting or control characters.")
        if not _is_allowed_display_char(ch):
            return (None, "Use only letters, numbers, CJK, spaces, - or _ (2-20 chars).")
    candidate = " ".join(nfc.split())
    if len(candidate) < 2 or len(candidate) > 20:
        return (None, "Display name must be 2-20 characters.")
    squished = re.sub(r"[\s_-]+", "", candidate)
    if _AWS_KEY_SHAPE_RE.match(squished):
        return (None, "Display name cannot resemble an AWS access key.")
    tokens = [tok for tok in re.split(r"[\s_-]+", candidate.lower()) if tok]
    if any(tok in _RISKY_SYNTAX_TOKENS for tok in tokens):
        return (None, "That display name is not allowed. Please choose another name.")
    return (candidate, None)


def _collapse_repeats(text: str) -> str:
    return re.sub(r"(.)\1+", r"\1", text)


def check_display_name_blocklist(candidate: str, blocklist: Dict[str, Any]) -> Optional[str]:
    lowered = unicodedata.normalize("NFC", str(candidate or "")).strip().lower()
    if not lowered:
        return None
    raw_tokens = [tok for tok in re.split(r"[\s_-]+", lowered) if tok]
    tokens = set(raw_tokens)
    stripped_tokens = {re.sub(r"\d+$", "", tok) for tok in raw_tokens} - {""}
    folded_tokens = {tok.translate(_LEET_MAP) for tok in raw_tokens}
    folded_stripped_tokens = {re.sub(r"\d+$", "", tok) for tok in folded_tokens} - {""}
    collapsed_tokens = {_collapse_repeats(tok) for tok in folded_tokens}
    all_tokens = tokens | stripped_tokens | folded_tokens | folded_stripped_tokens | collapsed_tokens

    squished_raw = re.sub(r"[\s_-]+", "", lowered)
    squished_folded = squished_raw.translate(_LEET_MAP)
    squished_collapsed = _collapse_repeats(squished_folded)
    squished_stripped = re.sub(r"\d+$", "", squished_folded)

    for category in ("reserved", "profanity", "custom"):
        for entry in blocklist.get(category) or []:
            term_text = str(entry or "").strip().lower()
            if not term_text:
                continue
            exact_only = term_text.startswith("exact:")
            raw_term = term_text[6:].strip() if exact_only else term_text
            norm_term = re.sub(r"[\s_-]+", "", raw_term)
            if not norm_term:
                continue
            folded_term = norm_term.translate(_LEET_MAP)
            if category == "reserved" or exact_only:
                if (
                    norm_term in tokens
                    or norm_term in stripped_tokens
                    or folded_term in all_tokens
                    or norm_term in (squished_raw, squished_stripped)
                    or folded_term in (squished_folded, squished_stripped)
                ):
                    return entry
                continue
            has_cjk = any(_is_cjk_char(ch) for ch in norm_term)
            if has_cjk or len(folded_term) >= 4:
                collapsed_term = _collapse_repeats(folded_term)
                if (
                    norm_term in all_tokens
                    or folded_term in all_tokens
                    or norm_term in squished_raw
                    or folded_term in squished_folded
                    or (len(collapsed_term) >= 3 and collapsed_term in squished_collapsed)
                ):
                    return entry
            else:
                if (
                    norm_term in tokens
                    or norm_term in stripped_tokens
                    or folded_term in all_tokens
                    or norm_term == squished_raw
                    or folded_term in (squished_folded, squished_stripped)
                ):
                    return entry
    return None


def _load_player_profile(room_table: Any, player_id: str) -> Dict[str, Any]:
    if room_table is None or not player_id:
        return {}
    try:
        item = room_table.get_item(Key={"roomId": profile_record_id(player_id)}).get("Item") or {}
        return dict(item) if isinstance(item, dict) else {}
    except Exception as exc:
        logger.warning("Failed reading player profile: %s", type(exc).__name__)
        return {}


def _save_player_profile(
    room_table: Any,
    player_id: str,
    display_name: str,
    *,
    now_sec: int,
    change_count: int,
    change_day: str,
    locked: bool = False,
) -> Dict[str, Any]:
    # Never store raw student emails or expiresAt TTL on saved profile preferences.
    item: Dict[str, Any] = {
        "roomId": profile_record_id(player_id),
        "playerId": player_id,
        "displayName": display_name,
        "approvedAt": int(now_sec),
        "updatedAt": int(now_sec),
        "changeCount": int(change_count),
        "changeDay": str(change_day),
        "locked": bool(locked),
    }
    room_table.put_item(Item=item)
    return item


def _evaluate_bedrock_guardrail(
    candidate: str,
    *,
    bedrock_client: Any = None,
) -> Tuple[bool, str]:
    guardrail_id = os.getenv("MP_NAME_GUARDRAIL_ID", "").strip()
    guardrail_version = os.getenv("MP_NAME_GUARDRAIL_VERSION", "").strip()
    if not guardrail_id or not guardrail_version:
        return (True, "skipped")
    if guardrail_version.upper() == "DRAFT":
        logger.warning("Refusing mutable DRAFT guardrail version; configure a numbered version.")
        return (True, "draft_disallowed")
    client = _get_bedrock_runtime_client(bedrock_client)
    try:
        resp = client.apply_guardrail(
            guardrailIdentifier=guardrail_id,
            guardrailVersion=guardrail_version,
            source="INPUT",
            content=[{"text": {"text": candidate}}],
            outputScope="INTERVENTIONS",
        )
    except ClientError as exc:
        code = exc.response.get("Error", {}).get("Code", type(exc).__name__)
        logger.warning("Bedrock ApplyGuardrail error (%s)", code)
        if _env_flag("MP_NAME_GUARDRAIL_FAIL_CLOSED", False):
            return (False, "guardrail_unavailable")
        return (True, "guardrail_fallback")
    except Exception as exc:
        logger.warning("Bedrock ApplyGuardrail failure (%s)", type(exc).__name__)
        if _env_flag("MP_NAME_GUARDRAIL_FAIL_CLOSED", False):
            return (False, "guardrail_unavailable")
        return (True, "guardrail_fallback")

    if str(resp.get("action") or "").upper() == "GUARDRAIL_INTERVENED":
        return (False, "guardrail_intervened")
    return (True, "guardrail_allowed")


def resolve_and_moderate_display_name(
    raw_name: Any,
    *,
    player_id: str,
    room_table: Any,
    runtime_config: Dict[str, Any],
    now_sec: int,
    bedrock_client: Any = None,
) -> Tuple[int, Optional[Dict[str, Any]], str]:
    fallback = default_display_name(player_id)
    profile = _load_player_profile(room_table, player_id)
    saved_name = str(profile.get("displayName") or "").strip()
    is_locked = bool(profile.get("locked"))
    blocklist = resolve_effective_blocklist(runtime_config)

    saved_valid, _ = validate_display_name_syntax(saved_name) if saved_name else (None, None)
    if saved_valid and check_display_name_blocklist(saved_valid, blocklist) is None:
        current_safe_name = saved_valid
    else:
        current_safe_name = fallback

    raw_text = "" if raw_name is None else str(raw_name)
    if not raw_text.strip():
        return (200, None, current_safe_name)

    candidate, syntax_err = validate_display_name_syntax(raw_text)
    if syntax_err or not candidate:
        return (
            400,
            {"error": syntax_err or "Invalid display name.", "nameRejected": True, "displayName": current_safe_name},
            current_safe_name,
        )

    if is_locked and candidate != current_safe_name:
        return (
            400,
            {
                "error": "Display name changes are locked by your instructor.",
                "nameRejected": True,
                "nameLocked": True,
                "displayName": current_safe_name,
            },
            current_safe_name,
        )

    if check_display_name_blocklist(candidate, blocklist) is not None:
        return (
            400,
            {
                "error": "That display name is not allowed. Please choose another name.",
                "nameRejected": True,
                "displayName": current_safe_name,
            },
            current_safe_name,
        )

    # Fast path: previously approved cached name or deterministic fallback requires 0 Bedrock calls.
    if candidate == current_safe_name or candidate == fallback:
        return (200, None, candidate)

    today_utc = datetime.fromtimestamp(float(now_sec), tz=timezone.utc).strftime("%Y-%m-%d")
    prev_day = str(profile.get("changeDay") or "")
    prev_count = _to_int(profile.get("changeCount"), 0) if prev_day == today_utc else 0
    cfg_max = _to_int((runtime_config or {}).get("maxNameChangesPerDay"), 0)
    max_changes = (
        min(100, cfg_max)
        if cfg_max >= 1
        else _int_env("MP_NAME_MAX_CHANGES_PER_DAY", DEFAULT_NAME_MAX_CHANGES_PER_DAY, min_value=1, max_value=100)
    )
    if prev_count >= max_changes:
        return (
            429,
            {
                "error": f"Display name can only be changed {max_changes} times per day. Try again tomorrow.",
                "nameRejected": True,
                "nameRateLimited": True,
                "displayName": current_safe_name,
            },
            current_safe_name,
        )

    allowed, reason = _evaluate_bedrock_guardrail(candidate, bedrock_client=bedrock_client)
    if not allowed:
        logger.info("Rejected Co-op display name for player=%s reason=%s", player_id, reason)
        error_msg = (
            "Display name verification is temporarily unavailable. Please try again shortly."
            if reason == "guardrail_unavailable"
            else "That display name is not allowed. Please choose another name."
        )
        return (
            400,
            {
                "error": error_msg,
                "nameRejected": True,
                "displayName": current_safe_name,
            },
            current_safe_name,
        )

    _save_player_profile(
        room_table,
        player_id,
        candidate,
        now_sec=now_sec,
        change_count=prev_count + 1,
        change_day=today_utc,
        locked=is_locked,
    )
    logger.info(
        "Approved Co-op display name for player=%s guardrail=%s changesToday=%d",
        player_id,
        reason,
        prev_count + 1,
    )
    return (200, None, candidate)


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


def _list_active_microvms(microvm_client: Any, image_arn: str) -> List[Dict[str, Any]]:
    if not microvm_client or not hasattr(microvm_client, "list_microvms"):
        return []
    active: List[Dict[str, Any]] = []
    next_token: Optional[str] = None
    while True:
        kwargs: Dict[str, Any] = {}
        if image_arn:
            kwargs["imageIdentifier"] = image_arn
        if next_token:
            kwargs["nextToken"] = next_token
        resp = microvm_client.list_microvms(**kwargs)
        for item in resp.get("items") or []:
            if str(item.get("state") or "") in ACTIVE_MICROVM_STATES:
                active.append(item)
        next_token = resp.get("nextToken")
        if not next_token:
            break
    return active


def _ensure_room_microvm(
    *,
    room_id: str,
    room_table: Any,
    microvm_client: Any,
    sleep_fn: Callable[[float], None],
    now_fn: Callable[[], float],
    max_active_microvms: int = 1,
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

        active_vms = _list_active_microvms(microvm_client, image_arn)
        if len(active_vms) >= max(1, int(max_active_microvms)):
            raise RoomCapacityError(
                f"Co-op room limit reached ({len(active_vms)}/{max_active_microvms} active MicroVMs). "
                "Join an active room or wait for an idle room to close."
            )

        idle_seconds = _max_idle_seconds()
        suspended_seconds = _suspended_seconds()
        max_duration_seconds = _max_duration_seconds()
        new_secret = secrets.token_hex(32)
        run_kwargs: Dict[str, Any] = {
            "imageIdentifier": image_arn,
            "executionRoleArn": exec_role_arn,
            "ingressNetworkConnectors": [ingress_arn],
            "egressNetworkConnectors": [egress_arn],
            "idlePolicy": {
                "autoResumeEnabled": True,
                "maxIdleDurationSeconds": idle_seconds,
                "suspendedDurationSeconds": suspended_seconds,
            },
            "maximumDurationInSeconds": max_duration_seconds,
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
        record_ttl = max(ROOM_RECORD_TTL_SECONDS, max_duration_seconds + suspended_seconds + 3600)
        room_table.put_item(
            Item={
                "roomId": room_id,
                "microvmId": launched_id,
                "endpoint": endpoint,
                "roomSecret": new_secret,
                "updatedAt": ts_now,
                "expiresAt": ts_now + record_ttl,
            }
        )
        return {"microvmId": launched_id, "endpoint": endpoint, "roomSecret": new_secret}
    except Exception:
        _release_room_lock(room_table, room_id)
        raise


def _get_room_vm_state(room_table: Any, vm_client: Any, room_id: str) -> str:
    item = room_table.get_item(Key={"roomId": room_id}).get("Item") or {}
    microvm_id = str(item.get("microvmId") or "")
    if not microvm_id:
        return "NONE"
    try:
        vm = vm_client.get_microvm(microvmIdentifier=microvm_id)
        return str(vm.get("state") or "UNKNOWN")
    except ClientError:
        return "NONE"


def handle_event(
    event: Dict[str, Any],
    *,
    dynamodb: Any = None,
    microvm_client: Any = None,
    bedrock_client: Any = None,
    sleep_fn: Callable[[float], None] = time.sleep,
    now_fn: Callable[[], float] = time.time,
    lookup_table_name: Optional[str] = None,
    room_table_name: Optional[str] = None,
    session_table_name: Optional[str] = None,
) -> Dict[str, Any]:
    if event.get("source") == "aws.events" or event.get("action") == "mp_sweep":
        force = bool(event.get("forceTerminate"))
        active_hours_spec = os.getenv("MP_ACTIVE_HOURS", "")
        if not force:
            try:
                ddb_sweep = _get_dynamodb_resource(dynamodb)
                table_sweep = ddb_sweep.Table(room_table_name or _room_table_name())
                active_hours_spec = _runtime_settings(table_sweep)["active_hours_spec"]
            except Exception:
                pass
        is_open, hours_label = is_within_active_hours(active_hours_spec, now_fn())
        if not force and is_open:
            return {
                "swept": 0,
                "skipped": True,
                "reason": "within_active_hours",
                "activeHours": hours_label,
            }
        image_arn = os.getenv("MP_MICROVM_IMAGE_ARN", "").strip()
        vm_client = _get_microvm_client(microvm_client)
        terminated: List[str] = []
        for item in _list_active_microvms(vm_client, image_arn):
            vm_id = str(item.get("microvmId") or "")
            if not vm_id:
                continue
            try:
                vm_client.terminate_microvm(microvmIdentifier=vm_id)
                terminated.append(vm_id)
            except ClientError as exc:
                code = exc.response.get("Error", {}).get("Code", "")
                if code not in ("ResourceNotFoundException", "NotFoundException"):
                    logger.warning("Failed terminating microvm=%s: %s", vm_id, type(exc).__name__)
        return {"swept": len(terminated), "terminated": terminated}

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
    runtime = _runtime_settings(room_table)
    path = _path(event)

    if method == "GET" and path.endswith("/mp/status"):
        room_id, _, mode, allowed_rooms = resolve_requested_room(
            _query(event, "roomId"),
            allowed_rooms_override=runtime["allowed_override"],
        )
        max_vms = _max_active_microvms(mode, allowed_rooms, max_override=runtime["max_override"])
        is_open, hours_label = is_within_active_hours(runtime["active_hours_spec"], now_fn())
        if runtime["disabled"]:
            return _json_response(
                200,
                {
                    "enabled": False,
                    "standalone": True,
                    "open": False,
                    "notice": runtime["notice"] or "Co-op multiplayer is paused by instructor. Playing in standalone solo mode.",
                    "activeHours": hours_label,
                    "roomId": allowed_rooms[0],
                    "defaultRoom": allowed_rooms[0],
                    "allowedRooms": allowed_rooms,
                    "roomSelectionMode": mode,
                    "maxActiveMicrovms": max_vms,
                    "state": "NONE",
                    "active": False,
                    "rooms": [],
                },
            )
        vm_client = _get_microvm_client(microvm_client)
        probe_rooms = [room_id] if mode == "open" else allowed_rooms
        rooms = []
        state_by_room: Dict[str, str] = {}
        for rid in probe_rooms:
            st = _get_room_vm_state(room_table, vm_client, rid)
            state_by_room[rid] = st
            rooms.append({"roomId": rid, "state": st, "active": st in ACTIVE_MICROVM_STATES})
        state = state_by_room.get(room_id, "NONE")
        return _json_response(
            200,
            {
                "enabled": True,
                "standalone": False,
                "open": is_open,
                "notice": runtime["notice"],
                "activeHours": hours_label,
                "roomId": room_id,
                "defaultRoom": allowed_rooms[0],
                "allowedRooms": allowed_rooms,
                "roomSelectionMode": mode,
                "maxActiveMicrovms": max_vms,
                "state": state,
                "active": state in ACTIVE_MICROVM_STATES,
                "rooms": rooms,
            },
        )

    if method == "POST" and path.endswith("/mp/join"):
        if runtime["disabled"]:
            return _json_response(
                403,
                {
                    "error": runtime["notice"] or "Co-op multiplayer is paused by instructor. Playing in standalone solo mode.",
                    "disabledByAdmin": True,
                    "standalone": True,
                },
            )
        try:
            body = json.loads(event.get("body") or "{}")
            if not isinstance(body, dict):
                body = {}
        except json.JSONDecodeError:
            body = {}

        is_open, hours_label = is_within_active_hours(runtime["active_hours_spec"], now_fn())
        if not is_open:
            return _json_response(
                403,
                {
                    "error": f"Co-op multiplayer is open {hours_label}. Playing in solo mode.",
                    "closed": True,
                    "activeHours": hours_label,
                },
            )

        room_id, room_coerced, mode, allowed_rooms = resolve_requested_room(
            body.get("roomId"),
            allowed_rooms_override=runtime["allowed_override"],
        )
        max_vms = _max_active_microvms(mode, allowed_rooms, max_override=runtime["max_override"])
        now_join_sec = int(now_fn())
        raw_overflow = body.get("overflowFrom")
        avoid_rooms: List[str] = []
        if isinstance(raw_overflow, list):
            for item in raw_overflow[:8]:
                clean = str(item or "").strip().lower()
                if clean and _ROOM_ID_RE.match(clean) and clean not in avoid_rooms:
                    avoid_rooms.append(clean)
        elif isinstance(raw_overflow, str):
            clean = raw_overflow.strip().lower()
            if clean and _ROOM_ID_RE.match(clean):
                avoid_rooms.append(clean)

        overflow_pool = build_overflow_room_pool(mode, allowed_rooms, max_vms, preferred_room=room_id)
        if avoid_rooms:
            valid_avoid = [r for r in avoid_rooms if r in overflow_pool]
            _mark_rooms_full(room_table, valid_avoid, now_join_sec)

        overflowed_from: Optional[str] = None
        if len(overflow_pool) > 1 or avoid_rooms:
            selected_room, overflowed_from = _select_bin_packed_room(
                room_table,
                preferred_room=room_id,
                pool=overflow_pool,
                avoid_rooms=avoid_rooms,
                now_sec=now_join_sec,
            )
            if not selected_room:
                return _json_response(
                    429,
                    {
                        "error": (
                            "Co-op room is currently full; playing solo."
                            if len(overflow_pool) <= 1
                            else "All Co-op rooms are currently full; playing solo."
                        ),
                        "allRoomsFull": True,
                        "maxActiveMicrovms": max_vms,
                    },
                )
            room_id = selected_room
        raw_sid = str(body.get("sessionId") or "").strip()
        session_id = raw_sid if _SESSION_ID_RE.match(raw_sid) else ""
        take_over = bool(body.get("takeOver"))
        session_tbl_name = session_table_name if session_table_name is not None else _session_table_name()
        if session_id and session_tbl_name:
            existing_sess = (
                ddb.Table(session_tbl_name)
                .get_item(Key={"scope_key": f"GAME_SESSION#{email.strip().lower()}"})
                .get("Item")
                or {}
            )
            stored_sid = str(existing_sess.get("sessionId") or "")
            if stored_sid and stored_sid != session_id and not take_over:
                return _json_response(
                    409,
                    {
                        "error": "This API key is active in another game session.",
                        "sessionReplaced": True,
                    },
                )
        name_status, name_err_body, display_name = resolve_and_moderate_display_name(
            body.get("displayName"),
            player_id=player_id,
            room_table=room_table,
            runtime_config=runtime.get("raw_config") or {},
            now_sec=int(now_fn()),
            bedrock_client=bedrock_client,
        )
        if name_err_body is not None:
            return _json_response(name_status, name_err_body)
        vm_client = _get_microvm_client(microvm_client)

        try:
            room = _ensure_room_microvm(
                room_id=room_id,
                room_table=room_table,
                microvm_client=vm_client,
                sleep_fn=sleep_fn,
                now_fn=now_fn,
                max_active_microvms=max_vms,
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
        except RoomCapacityError as exc:
            logger.warning("MicroVM capacity reached joining room=%s: %s", room_id, exc)
            return _json_response(429, {"error": str(exc), "maxActiveMicrovms": max_vms})
        except TimeoutError as exc:
            logger.warning("Timed out preparing MicroVM room=%s: %s", room_id, exc)
            return _json_response(503, {"error": "Co-op world is starting up. Retry in a moment."})
        except Exception as exc:
            logger.exception("Failed preparing MicroVM room=%s: %s", room_id, type(exc).__name__)
            return _json_response(500, {"error": "Unable to join co-op room right now."})

        now_sec = int(now_fn())
        if session_id and session_tbl_name:
            ddb.Table(session_tbl_name).put_item(
                Item={
                    "scope_key": f"GAME_SESSION#{email.strip().lower()}",
                    "sessionId": session_id,
                    "roomId": room_id,
                    "updatedAt": now_sec,
                    "expires_at": now_sec + 86400,
                }
            )
        ticket_payload: Dict[str, Any] = {
            "playerId": player_id,
            "displayName": display_name,
            "roomId": room_id,
            "exp": now_sec + TICKET_TTL_SECONDS,
        }
        if session_id:
            ticket_payload["sessionId"] = session_id
        ticket = sign_join_ticket(ticket_payload, room["roomSecret"])
        protocols = [
            "lambda-microvms",
            f"lambda-microvms.authentication.{proxy_token}",
            f"lambda-microvms.port.{port}",
        ]
        return _json_response(
            200,
            {
                "roomId": room_id,
                "roomCoerced": room_coerced,
                **({"overflowedFrom": overflowed_from} if overflowed_from else {}),
                "allowedRooms": allowed_rooms,
                "roomSelectionMode": mode,
                "maxActiveMicrovms": max_vms,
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
