"""Open-source configurable hybrid registration whitelist & role resolver.

Zero institutional domains are hardcoded. Deployers configure bootstrap teachers,
optional allowed domains, and exact email invites via CDK parameters and/or live
DynamoDB records (AuthWhitelistTable), failing closed by default when empty.
"""
from __future__ import annotations

import os
import re
from typing import Any, Dict, List, Mapping, Optional, Set

CONFIG_SCOPE_KEY = "__config__"
EMAIL_PREFIX = "EMAIL#"
VALID_MODES = ("hybrid", "invite-only", "domain-whitelist")
VALID_ROLES = ("student", "teacher")

_EMAIL_RE = re.compile(r"^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$")
_DOMAIN_RE = re.compile(r"^[a-z0-9](?:[a-z0-9\-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9\-]*[a-z0-9])?)+$")


def normalize_email(raw: Any) -> str:
    text = str(raw or "").strip().lower()
    return text if _EMAIL_RE.match(text) else ""


def normalize_domain(raw: Any) -> str:
    text = str(raw or "").strip().lower().lstrip("@")
    return text if _DOMAIN_RE.match(text) else ""


def parse_csv_emails(raw: Any) -> List[str]:
    if isinstance(raw, (list, tuple, set)):
        items = raw
    else:
        items = re.split(r"[\s,;]+", str(raw or ""))
    out: List[str] = []
    seen: Set[str] = set()
    for item in items:
        em = normalize_email(item)
        if em and em not in seen:
            seen.add(em)
            out.append(em)
    return out


def parse_csv_domains(raw: Any) -> List[str]:
    if isinstance(raw, (list, tuple, set)):
        items = raw
    else:
        items = re.split(r"[\s,;]+", str(raw or ""))
    out: List[str] = []
    seen: Set[str] = set()
    for item in items:
        dom = normalize_domain(item)
        if dom and dom not in seen:
            seen.add(dom)
            out.append(dom)
    return out


def _bool_env(env: Mapping[str, str], key: str, default: bool = False) -> bool:
    raw = env.get(key)
    if raw is None:
        return default
    return str(raw).strip().lower() in ("1", "true", "yes", "on")


def load_whitelist_config(
    table: Any = None,
    *,
    env: Optional[Mapping[str, str]] = None,
) -> Dict[str, Any]:
    """Load merged whitelist config from DynamoDB (__config__) + CDK env defaults."""
    e = env if env is not None else os.environ
    env_mode = str(e.get("AUTH_REGISTRATION_MODE") or "hybrid").strip().lower()
    if env_mode not in VALID_MODES:
        env_mode = "hybrid"

    env_bootstrap_teachers = parse_csv_emails(e.get("AUTH_BOOTSTRAP_TEACHERS", ""))
    env_student_domains = parse_csv_domains(e.get("AUTH_STUDENT_DOMAINS", ""))
    env_teacher_domains = parse_csv_domains(e.get("AUTH_TEACHER_DOMAINS", ""))
    env_auto_teacher = _bool_env(e, "AUTH_AUTO_TEACHER_DOMAINS", False)

    db_cfg: Dict[str, Any] = {}
    if table is not None:
        item = table.get_item(Key={"scope_key": CONFIG_SCOPE_KEY}).get("Item")
        if isinstance(item, dict):
            db_cfg = dict(item)

    mode = str(db_cfg.get("mode") or env_mode).strip().lower()
    if mode not in VALID_MODES:
        mode = env_mode

    # Runtime DynamoDB domain lists override env defaults once explicitly saved by an instructor.
    student_domains = (
        parse_csv_domains(db_cfg["studentDomains"])
        if "studentDomains" in db_cfg
        else env_student_domains
    )
    teacher_domains = (
        parse_csv_domains(db_cfg["teacherDomains"])
        if "teacherDomains" in db_cfg
        else env_teacher_domains
    )
    auto_teacher = (
        bool(db_cfg["autoApproveTeacherDomains"])
        if "autoApproveTeacherDomains" in db_cfg
        else env_auto_teacher
    )

    return {
        "mode": mode,
        "studentDomains": student_domains,
        "teacherDomains": teacher_domains,
        "autoApproveTeacherDomains": auto_teacher,
        "bootstrapTeachers": env_bootstrap_teachers,
        "updatedAt": str(db_cfg.get("updatedAt") or ""),
        "updatedBy": str(db_cfg.get("updatedBy") or ""),
    }


def evaluate_registration(
    raw_email: Any,
    *,
    table: Any = None,
    env: Optional[Mapping[str, str]] = None,
) -> Dict[str, Any]:
    """Decide whether raw_email is permitted to register and what Cognito role it receives.

    Fails closed when email is invalid or matches neither exact allowlist nor configured domains.
    Teachers require explicit allowlist/bootstrap entry unless autoApproveTeacherDomains is enabled.
    """
    email = normalize_email(raw_email)
    if not email:
        return {"allowed": False, "role": None, "matchedBy": "invalid_email", "reason": "Valid email address required."}

    cfg = load_whitelist_config(table, env=env)
    bootstrap_set = set(cfg["bootstrapTeachers"])

    if email in bootstrap_set:
        return {
            "allowed": True,
            "role": "teacher",
            "matchedBy": "bootstrap_teacher",
            "reason": "Approved bootstrap instructor.",
        }

    # Exact allowlist lookup in DynamoDB (works in all modes: hybrid, invite-only, domain-whitelist).
    if table is not None:
        rec = table.get_item(Key={"scope_key": f"{EMAIL_PREFIX}{email}"}).get("Item")
        if isinstance(rec, dict):
            if rec.get("enabled") is False:
                return {
                    "allowed": False,
                    "role": None,
                    "matchedBy": "disabled_entry",
                    "reason": "Registration for this email has been disabled by your instructor.",
                }
            role = str(rec.get("role") or "student").strip().lower()
            if role not in VALID_ROLES:
                role = "student"
            return {
                "allowed": True,
                "role": role,
                "matchedBy": "exact_email",
                "reason": "Approved via instructor email whitelist.",
            }

    if cfg["mode"] == "invite-only":
        return {
            "allowed": False,
            "role": None,
            "matchedBy": "denied",
            "reason": "Registration is invite-only. Ask your instructor to whitelist your email.",
        }

    domain = email.rsplit("@", 1)[1]
    if domain in set(cfg["teacherDomains"]):
        role = "teacher" if cfg["autoApproveTeacherDomains"] else "student"
        return {
            "allowed": True,
            "role": role,
            "matchedBy": "teacher_domain",
            "reason": "Approved via configured instructor domain.",
        }
    if domain in set(cfg["studentDomains"]):
        return {
            "allowed": True,
            "role": "student",
            "matchedBy": "student_domain",
            "reason": "Approved via configured student domain.",
        }

    return {
        "allowed": False,
        "role": None,
        "matchedBy": "denied",
        "reason": "Registration is restricted to approved course participants.",
    }
