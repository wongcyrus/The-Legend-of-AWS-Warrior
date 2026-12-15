"""Cognito PreSignUp (fail-closed whitelist) and PostConfirmation (group assignment) triggers."""
from __future__ import annotations

import logging
import os
from typing import Any, Dict, Mapping, Optional

import boto3

from auth.whitelist import evaluate_registration, normalize_email

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)

_DEFAULT_DDB: Any = None
_DEFAULT_COGNITO: Any = None


def _get_ddb(dynamodb: Any = None) -> Any:
    if dynamodb is not None:
        return dynamodb
    global _DEFAULT_DDB
    if _DEFAULT_DDB is None:
        _DEFAULT_DDB = boto3.resource("dynamodb")
    return _DEFAULT_DDB


def _get_cognito(client: Any = None) -> Any:
    if client is not None:
        return client
    global _DEFAULT_COGNITO
    if _DEFAULT_COGNITO is None:
        _DEFAULT_COGNITO = boto3.client("cognito-idp")
    return _DEFAULT_COGNITO


def _whitelist_table(dynamodb: Any, env: Mapping[str, str]) -> Any:
    name = str(env.get("AUTH_WHITELIST_TABLE") or "").strip()
    if not name:
        return None
    return _get_ddb(dynamodb).Table(name)


def pre_signup_handler(
    event: Dict[str, Any],
    _context: Any = None,
    *,
    dynamodb: Any = None,
    env: Optional[Mapping[str, str]] = None,
) -> Dict[str, Any]:
    """Fail-closed Cognito PreSignUp trigger enforcing exact-email + domain hybrid whitelist."""
    e = env if env is not None else os.environ
    trigger_source = str(event.get("triggerSource") or "")

    # Always allow instructor-initiated AdminCreateUser invitations.
    if trigger_source == "PreSignUp_AdminCreateUser":
        return event

    attrs = (event.get("request") or {}).get("userAttributes") or {}
    email = normalize_email(attrs.get("email"))
    if not email:
        raise ValueError("A valid email address is required to register.")

    # Fail closed on any DynamoDB/config error.
    try:
        table = _whitelist_table(dynamodb, e)
        decision = evaluate_registration(email, table=table, env=e)
    except Exception as exc:
        logger.error("PreSignUp whitelist check failed (failing closed): %s", type(exc).__name__)
        raise ValueError("Registration is temporarily unavailable. Please try again later.") from exc

    if not decision.get("allowed"):
        logger.info("PreSignUp denied (%s)", decision.get("matchedBy"))
        raise ValueError(str(decision.get("reason") or "Registration is restricted to approved course participants."))

    # Never auto-verify email in PreSignUp; Cognito must verify email ownership before PostConfirmation.
    resp = event.setdefault("response", {})
    resp["autoConfirmUser"] = False
    resp["autoVerifyEmail"] = False
    resp["autoVerifyPhone"] = False
    return event


def post_confirmation_handler(
    event: Dict[str, Any],
    _context: Any = None,
    *,
    dynamodb: Any = None,
    cognito_client: Any = None,
    env: Optional[Mapping[str, str]] = None,
) -> Dict[str, Any]:
    """Assign verified users to Cognito 'students' or 'teachers' group after email confirmation."""
    e = env if env is not None else os.environ
    trigger_source = str(event.get("triggerSource") or "")
    if trigger_source not in ("PostConfirmation_ConfirmSignUp", ""):
        return event

    user_pool_id = str(event.get("userPoolId") or "").strip()
    username = str(event.get("userName") or "").strip()
    attrs = (event.get("request") or {}).get("userAttributes") or {}
    email = normalize_email(attrs.get("email"))
    if not user_pool_id or not username or not email:
        return event

    table = _whitelist_table(dynamodb, e)
    decision = evaluate_registration(email, table=table, env=e)
    role = decision.get("role") if decision.get("allowed") else "student"

    client = _get_cognito(cognito_client)
    groups = ["teachers", "students"] if role == "teacher" else ["students"]
    for grp in groups:
        client.admin_add_user_to_group(
            UserPoolId=user_pool_id,
            Username=username,
            GroupName=grp,
        )
    return event
