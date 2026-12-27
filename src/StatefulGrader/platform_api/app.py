"""Python Lambda handlers for AuthSession, AwsAccount, Marks, and ResetMarks."""
from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
import json
import logging
import os
import re
import time
from typing import Any, Callable, Dict, List, Optional, Tuple

import boto3
from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

from auth.jwt_verify import AuthError, extract_verified_user, is_teacher
from common.aws_credentials import (
    AUTH_MODE_CROSS_ACCOUNT_ROLE,
    AUTH_MODE_IAM_KEY,
    AUTH_MODE_STS_TEMP,
    ExpiredAwsSessionError,
    LAB_ROLE_ARN_RE,
    assume_student_role_credentials,
    derive_student_external_id,
    infer_auth_mode,
    is_aws_academy_caller_arn,
    reject_host_grader_account,
    validate_cross_account_role_arn,
)
from common.s3 import refresh_report_url as _shared_refresh_report_url

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)
_DEFAULT_DYNAMODB_RESOURCE: Any = None


def _get_dynamodb_resource(dynamodb: Any = None) -> Any:
    if dynamodb is not None:
        return dynamodb
    global _DEFAULT_DYNAMODB_RESOURCE
    if _DEFAULT_DYNAMODB_RESOURCE is None:
        _DEFAULT_DYNAMODB_RESOURCE = boto3.resource("dynamodb")
    return _DEFAULT_DYNAMODB_RESOURCE

_EMAIL_RE = re.compile(r"^[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+$")

def _cors_headers() -> Dict[str, str]:
    allowed_origin = os.getenv("ALLOWED_ORIGIN", "*").strip() or "*"
    return {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Access-Control-Allow-Origin": allowed_origin,
        "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type,X-Amz-Date,Authorization,X-Amz-Security-Token",
    }


CORS_HEADERS: Dict[str, str] = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,X-Amz-Date,Authorization,X-Amz-Security-Token",
}


def _json_response(
    status_code: int,
    body: Any,
    *,
    extra_headers: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    headers = _cors_headers()
    if extra_headers:
        headers.update(extra_headers)
    return {
        "statusCode": int(status_code),
        "headers": headers,
        "body": json.dumps(body),
    }


def _header(event: Dict[str, Any], name: str) -> str:
    headers = event.get("headers") or {}
    target = name.lower()
    for k, v in headers.items():
        if str(k).lower() == target:
            return str(v or "")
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


def _is_valid_email(email: Optional[str]) -> bool:
    return bool(email and _EMAIL_RE.match(email))


AWS_ACADEMY_SESSION_SECONDS = 4 * 3600


def _parse_saved_time_utc(raw_time: str) -> Optional[datetime]:
    """Parse stored compact UTC timestamp (`yyyyMMddHHmmss`) or ISO-8601 into UTC datetime."""
    text = str(raw_time or "").strip()
    if len(text) == 14 and text.isdigit():
        try:
            return datetime.strptime(text, "%Y%m%d%H%M%S").replace(tzinfo=timezone.utc)
        except ValueError:
            return None
    if text:
        try:
            parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
            return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
        except ValueError:
            return None
    return None


def _format_record_time(raw_time: str) -> str:
    """Convert compact yyyyMMddHHmmss timestamp into ISO-8601 string matching C# DateTime JSON."""
    text = str(raw_time or "").strip()
    if len(text) == 14 and text.isdigit():
        try:
            return datetime.strptime(text, "%Y%m%d%H%M%S").strftime("%Y-%m-%dT%H:%M:%S")
        except ValueError:
            pass
    return text


def _to_int(value: Any, default: int = 0) -> int:
    if isinstance(value, Decimal):
        return int(value)
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _require_verified_user(
    event: Dict[str, Any],
    *,
    verify_jwt: Optional[Callable[[str], Dict[str, Any]]] = None,
) -> Tuple[Optional[Dict[str, Any]], Optional[Dict[str, Any]]]:
    try:
        user = extract_verified_user(event, verify_jwt=verify_jwt)
        return user, None
    except AuthError as exc:
        return None, _json_response(401, {"error": str(exc) or "Authentication required"})


def handle_auth_me(
    event: Dict[str, Any],
    *,
    verify_jwt: Optional[Callable[[str], Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """GET /auth/me -> return verified Cognito email, groups, and teacher flag."""
    if _method(event) == "OPTIONS":
        return _json_response(200, {"ok": True})
    user, err = _require_verified_user(event, verify_jwt=verify_jwt)
    if err is not None or user is None:
        return err or _json_response(401, {"error": "Authentication required"})
    return _json_response(
        200,
        {
            "authenticated": True,
            "email": user["email"],
            "sub": user.get("sub", ""),
            "groups": user.get("groups", []),
            "isTeacher": is_teacher(user),
        },
    )


GAME_SESSION_TTL_SECONDS = 86400
_SESSION_ID_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")


def handle_game_session(
    event: Dict[str, Any],
    *,
    dynamodb: Any = None,
    session_table_name: Optional[str] = None,
    now_fn: Callable[[], float] = time.time,
    verify_jwt: Optional[Callable[[str], Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """POST /game-session -> claim, heartbeat, or release single-active-session lease per Cognito user."""
    method = _method(event)
    if method == "OPTIONS":
        return _json_response(200, {"ok": True})
    if method != "POST":
        return _json_response(
            405,
            {"error": "Use POST to manage game session."},
            extra_headers={"Allow": "POST, OPTIONS"},
        )

    user, err = _require_verified_user(event, verify_jwt=verify_jwt)
    if err is not None or user is None:
        return err or _json_response(401, {"error": "Authentication required"})
    email = user["email"]

    body = _parse_json_body(event)
    if body is None:
        return _json_response(400, {"error": "Invalid JSON body"})

    action = str(body.get("action") or "").strip().lower()
    session_id = str(body.get("sessionId") or "").strip()
    if action not in ("claim", "heartbeat", "release") or not _SESSION_ID_RE.match(session_id):
        return _json_response(400, {"error": "Valid action and sessionId are required."})

    table_name = session_table_name if session_table_name is not None else os.getenv("GAME_SESSION_TABLE", "").strip()
    if not table_name:
        if action == "release":
            return _json_response(200, {"released": True, "persisted": False})
        return _json_response(200, {"active": True, "sessionId": session_id, "persisted": False})

    ddb = _get_dynamodb_resource(dynamodb)
    table = ddb.Table(table_name)
    scope_key = f"GAME_SESSION#{email.strip().lower()}"
    now_sec = int(now_fn())

    if action == "claim":
        existing = (table.get_item(Key={"scope_key": scope_key}).get("Item") or {})
        prev = str(existing.get("sessionId") or "")
        table.put_item(
            Item={
                "scope_key": scope_key,
                "sessionId": session_id,
                "updatedAt": now_sec,
                "expires_at": now_sec + GAME_SESSION_TTL_SECONDS,
            }
        )
        return _json_response(
            200,
            {
                "active": True,
                "sessionId": session_id,
                "takenOver": bool(prev and prev != session_id),
            },
        )

    if action == "heartbeat":
        existing = (table.get_item(Key={"scope_key": scope_key}).get("Item") or {})
        current = str(existing.get("sessionId") or "")
        if current and current != session_id:
            return _json_response(200, {"active": False, "replaced": True})
        table.put_item(
            Item={
                "scope_key": scope_key,
                "sessionId": session_id,
                "updatedAt": now_sec,
                "expires_at": now_sec + GAME_SESSION_TTL_SECONDS,
            }
        )
        return _json_response(200, {"active": True, "sessionId": session_id})

    # action == "release"
    try:
        table.delete_item(
            Key={"scope_key": scope_key},
            ConditionExpression="sessionId = :sid",
            ExpressionAttributeValues={":sid": session_id},
        )
    except TypeError:
        existing = (table.get_item(Key={"scope_key": scope_key}).get("Item") or {})
        if str(existing.get("sessionId") or "") == session_id:
            table.delete_item(Key={"scope_key": scope_key})
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
            raise
    return _json_response(200, {"released": True})


def handle_auth_session(
    event: Dict[str, Any],
    *,
    dynamodb: Any = None,
    session_table_name: Optional[str] = None,
    now_fn: Callable[[], float] = time.time,
    verify_jwt: Optional[Callable[[str], Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """Route GET /auth/me and POST /game-session on AuthSessionFunction."""
    if _path(event).endswith("/game-session"):
        return handle_game_session(
            event,
            dynamodb=dynamodb,
            session_table_name=session_table_name,
            now_fn=now_fn,
            verify_jwt=verify_jwt,
        )
    return handle_auth_me(event, verify_jwt=verify_jwt)


def _default_get_aws_account_number(access_key: str, secret_key: str, session_token: str) -> str:
    sts = boto3.client(
        "sts",
        aws_access_key_id=access_key,
        aws_secret_access_key=secret_key,
        aws_session_token=session_token or None,
    )
    resp = sts.get_caller_identity()
    return str(resp["Account"])


def _default_get_aws_identity(access_key: str, secret_key: str, session_token: str) -> tuple[str, str]:
    sts = boto3.client(
        "sts",
        aws_access_key_id=access_key,
        aws_secret_access_key=secret_key,
        aws_session_token=session_token or None,
    )
    resp = sts.get_caller_identity()
    return str(resp["Account"]), str(resp.get("Arn") or "")


def _build_quick_create_url(external_id: str) -> str:
    template_url = os.getenv("ACCOUNT_B_TEMPLATE_URL", "").strip()
    grader_account_id = os.getenv("GRADER_ACCOUNT_ID", "").strip()
    if not template_url or not grader_account_id:
        return ""
    from urllib.parse import urlencode

    params = urlencode(
        {
            "templateURL": template_url,
            "stackName": "aws-warrior-grader-access",
            "param_GraderAccountId": grader_account_id,
            "param_ExternalId": external_id,
        }
    )
    return f"https://console.aws.amazon.com/cloudformation/home?region=us-east-1#/stacks/quickcreate?{params}"


def _handle_aws_account_status(
    *,
    email: str,
    dynamodb: Any = None,
    get_account_number: Optional[Callable[[str, str, str], str]] = None,
    assume_role_fn: Optional[Callable[..., Any]] = None,
    aws_account_table_name: Optional[str] = None,
) -> Dict[str, Any]:
    """Inspect stored Account B credentials or Cross-Account IAM Role, verify live STS validity, and estimate time left."""
    ddb = _get_dynamodb_resource(dynamodb)
    if not _is_valid_email(email):
        return _json_response(400, "Invalid email")

    external_id = derive_student_external_id(email)
    grader_account_id = os.getenv("GRADER_ACCOUNT_ID", "").strip()
    quick_create_url = _build_quick_create_url(external_id)
    onboarding_meta = {
        "externalId": external_id,
        "graderAccountId": grader_account_id,
        "quickCreateUrl": quick_create_url,
    }

    table_name = aws_account_table_name or os.getenv("AWS_ACCOUNT_TABLE", "AwsAccountTable")
    item = (ddb.Table(table_name).get_item(Key={"User": email}) or {}).get("Item") or {}
    auth_mode = infer_auth_mode(item)
    stored_account = str(item.get("AwsAccountNumber") or "")
    saved_dt = _parse_saved_time_utc(str(item.get("Time") or ""))
    now_utc = datetime.now(timezone.utc)
    age_seconds = max(0, int((now_utc - saved_dt).total_seconds())) if saved_dt else None
    saved_at_iso = saved_dt.isoformat().replace("+00:00", "Z") if saved_dt else None

    if auth_mode == AUTH_MODE_CROSS_ACCOUNT_ROLE:
        role_arn = str(item.get("RoleArn") or "").strip()
        stored_ext = str(item.get("ExternalId") or "").strip() or external_id
        if not role_arn:
            return _json_response(
                200,
                {
                    "status": "missing",
                    "email": email,
                    "accountId": "",
                    "authMode": "none",
                    "callerEnvironment": "",
                    "isTemporary": False,
                    "savedAt": None,
                    "ageSeconds": None,
                    "estimatedRemainingSeconds": None,
                    "labDurationSeconds": AWS_ACADEMY_SESSION_SECONDS,
                    **onboarding_meta,
                },
            )
        assumer = assume_role_fn or assume_student_role_credentials
        try:
            assumed = assumer(
                email=email,
                role_arn=role_arn,
                external_id=stored_ext,
                account_id=stored_account,
                lab_role_arn=str(item.get("LabRoleArn") or ""),
            )
        except (ExpiredAwsSessionError, ClientError, ValueError) as exc:
            code = "AccessDenied"
            if isinstance(exc, ClientError):
                code = str(exc.response.get("Error", {}).get("Code") or "AccessDenied")
            return _json_response(
                200,
                {
                    "status": "expired",
                    "email": email,
                    "accountId": stored_account,
                    "authMode": AUTH_MODE_CROSS_ACCOUNT_ROLE,
                    "roleArn": role_arn,
                    "callerEnvironment": "aws_account",
                    "isTemporary": False,
                    "savedAt": saved_at_iso,
                    "ageSeconds": age_seconds,
                    "estimatedRemainingSeconds": None,
                    "labDurationSeconds": AWS_ACADEMY_SESSION_SECONDS,
                    "errorCode": code,
                    **onboarding_meta,
                },
            )
        return _json_response(
            200,
            {
                "status": "valid",
                "email": email,
                "accountId": getattr(assumed, "account_id", "") or stored_account,
                "authMode": AUTH_MODE_CROSS_ACCOUNT_ROLE,
                "roleArn": role_arn,
                "callerEnvironment": "aws_account",
                "isTemporary": False,
                "savedAt": saved_at_iso,
                "ageSeconds": age_seconds,
                "estimatedRemainingSeconds": None,
                "labDurationSeconds": AWS_ACADEMY_SESSION_SECONDS,
                **onboarding_meta,
            },
        )

    access_key = str(item.get("AccessKeyId") or "")
    secret_key = str(item.get("SecretAccessKey") or "")
    session_token = str(item.get("SessionToken") or "")
    requires_token = not access_key.startswith("AKIA")
    if not access_key or not secret_key or (requires_token and not session_token):
        return _json_response(
            200,
            {
                "status": "missing",
                "email": email,
                "accountId": "",
                "authMode": "none",
                "callerEnvironment": "",
                "isTemporary": False,
                "savedAt": None,
                "ageSeconds": None,
                "estimatedRemainingSeconds": None,
                "labDurationSeconds": AWS_ACADEMY_SESSION_SECONDS,
                **onboarding_meta,
            },
        )

    is_temporary = access_key.startswith("ASIA")
    est_remaining = (
        max(0, AWS_ACADEMY_SESSION_SECONDS - age_seconds)
        if (is_temporary and age_seconds is not None)
        else None
    )

    caller_arn = str(item.get("CallerArn") or "")
    try:
        if get_account_number is not None:
            verified_account = get_account_number(access_key, secret_key, session_token)
        else:
            verified_account, live_arn = _default_get_aws_identity(access_key, secret_key, session_token)
            if live_arn:
                caller_arn = live_arn
    except ClientError as exc:
        code = str(exc.response.get("Error", {}).get("Code") or "ExpiredToken")
        return _json_response(
            200,
            {
                "status": "expired",
                "email": email,
                "accountId": stored_account,
                "authMode": AUTH_MODE_STS_TEMP if is_temporary else AUTH_MODE_IAM_KEY,
                "callerEnvironment": "aws_academy" if is_aws_academy_caller_arn(caller_arn) else "aws_account",
                "isTemporary": is_temporary,
                "savedAt": saved_at_iso,
                "ageSeconds": age_seconds,
                "estimatedRemainingSeconds": 0 if is_temporary else None,
                "labDurationSeconds": AWS_ACADEMY_SESSION_SECONDS,
                "errorCode": code,
                **onboarding_meta,
            },
        )

    caller_env = "aws_academy" if is_aws_academy_caller_arn(caller_arn) else "aws_account"
    return _json_response(
        200,
        {
            "status": "valid",
            "email": email,
            "accountId": verified_account or stored_account,
            "authMode": AUTH_MODE_STS_TEMP if is_temporary else AUTH_MODE_IAM_KEY,
            "callerEnvironment": caller_env,
            "isTemporary": is_temporary,
            "savedAt": saved_at_iso,
            "ageSeconds": age_seconds,
            "estimatedRemainingSeconds": est_remaining,
            "labDurationSeconds": AWS_ACADEMY_SESSION_SECONDS,
            **onboarding_meta,
        },
    )


_CRED_QUERY_KEYS = (
    "aws_access_key",
    "aws_access_key_id",
    "aws_secret_access_key",
    "aws_session_token",
)


def _parse_json_body(event: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    raw_body = event.get("body")
    if isinstance(raw_body, dict):
        return raw_body
    if not raw_body or not isinstance(raw_body, str):
        return None
    if event.get("isBase64Encoded"):
        import base64

        try:
            raw_body = base64.b64decode(raw_body).decode("utf-8")
        except Exception:
            return None
    try:
        parsed = json.loads(raw_body)
    except json.JSONDecodeError:
        return None
    return parsed if isinstance(parsed, dict) else None


def _put_aws_account_conditional(
    table: Any,
    *,
    table_name: str,
    item: Dict[str, Any],
    is_update: bool,
) -> bool:
    """Persist AwsAccountTable item with conditional write / atomic account-lock to prevent sharing races."""
    account_number = str(item["AwsAccountNumber"])
    email = str(item["User"])
    ddb_client = getattr(getattr(table, "meta", None), "client", None)

    if is_update:
        try:
            table.put_item(
                Item=item,
                ConditionExpression="AwsAccountNumber = :acct",
                ExpressionAttributeValues={":acct": account_number},
            )
            return True
        except TypeError:
            # Test fakes accepting only Item=...
            table.put_item(Item=item)
            return True
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                return False
            raise

    lock_item = {
        "User": f"ACCOUNT#{account_number}",
        "OwnerEmail": email,
        "Time": item["Time"],
    }
    if ddb_client is not None and hasattr(ddb_client, "transact_write_items"):
        # Note: boto3.resource("dynamodb").Table.meta.client attaches TransformationInjector,
        # so TransactItems must receive plain Python values (NOT TypeSerializer-wrapped dicts).
        try:
            ddb_client.transact_write_items(
                TransactItems=[
                    {
                        "Put": {
                            "TableName": table_name,
                            "Item": lock_item,
                            "ConditionExpression": "attribute_not_exists(#u) OR OwnerEmail = :email",
                            "ExpressionAttributeNames": {"#u": "User"},
                            "ExpressionAttributeValues": {":email": email},
                        }
                    },
                    {
                        "Put": {
                            "TableName": table_name,
                            "Item": item,
                            "ConditionExpression": "attribute_not_exists(#u)",
                            "ExpressionAttributeNames": {"#u": "User"},
                        }
                    },
                ]
            )
            return True
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "TransactionCanceledException":
                return False
            raise

    try:
        table.put_item(
            Item=item,
            ConditionExpression="attribute_not_exists(#u)",
            ExpressionAttributeNames={"#u": "User"},
        )
        return True
    except TypeError:
        table.put_item(Item=item)
        return True
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
            return False
        raise


def handle_aws_account(
    event: Dict[str, Any],
    *,
    dynamodb: Any = None,
    get_account_number: Optional[Callable[[str, str, str], str]] = None,
    assume_role_fn: Optional[Callable[..., Any]] = None,
    aws_account_table_name: Optional[str] = None,
    verify_jwt: Optional[Callable[[str], Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """GET /awsaccount?action=status | POST /awsaccount -> inspect status or bind AwsAccountTable via JSON body."""
    method = _method(event)
    if method == "OPTIONS":
        return _json_response(200, "Options request")

    qs = event.get("queryStringParameters") or {}
    if method == "GET" and any(str(qs.get(k) or "").strip() for k in _CRED_QUERY_KEYS):
        return _json_response(
            400,
            "AWS credentials must be submitted via POST with a JSON body, not in URL query parameters.",
        )

    user, err = _require_verified_user(event, verify_jwt=verify_jwt)
    if err is not None or user is None:
        return err or _json_response(401, "Authentication required")
    email = user["email"]

    if method == "GET":
        if _query(event, "action").strip().lower() == "status":
            return _handle_aws_account_status(
                email=email,
                dynamodb=dynamodb,
                get_account_number=get_account_number,
                assume_role_fn=assume_role_fn,
                aws_account_table_name=aws_account_table_name,
            )
        return _json_response(
            400,
            "Use GET /awsaccount?action=status to check status or POST /awsaccount with a JSON body to save credentials.",
        )

    if method != "POST":
        return _json_response(
            405,
            "Use GET (?action=status) or POST to manage AWS credentials.",
            extra_headers={"Allow": "GET, POST, OPTIONS"},
        )

    body = _parse_json_body(event)
    if body is None:
        return _json_response(400, "Invalid JSON body")

    ddb = _get_dynamodb_resource(dynamodb)
    role_arn_raw = str(body.get("role_arn") or body.get("roleArn") or "").strip()
    lab_role_arn_raw = str(body.get("lab_role_arn") or body.get("labRoleArn") or "").strip()
    caller_arn = ""

    if role_arn_raw:
        try:
            role_arn = validate_cross_account_role_arn(role_arn_raw)
        except ValueError as exc:
            return _json_response(200, str(exc))
        if lab_role_arn_raw:
            lab_match = LAB_ROLE_ARN_RE.fullmatch(lab_role_arn_raw)
            if not lab_match:
                return _json_response(200, "Invalid lab_role_arn format.")
            role_match = re.match(r"^arn:aws:iam::(\d{12}):role/", role_arn)
            if role_match and lab_match.group(1) != role_match.group(1):
                return _json_response(400, "lab_role_arn must belong to the same AWS account as role_arn.")
        external_id = derive_student_external_id(email)
        assumer = assume_role_fn or assume_student_role_credentials
        try:
            assumed = assumer(
                email=email,
                role_arn=role_arn,
                external_id=external_id,
                lab_role_arn=lab_role_arn_raw,
            )
        except ValueError as exc:
            msg = str(exc)
            if "host grader" in msg.lower():
                return _json_response(403, msg)
            return _json_response(200, msg)
        except ExpiredAwsSessionError as exc:
            return _json_response(200, str(exc))
        except ClientError as exc:
            err_code = str(exc.response.get("Error", {}).get("Code") or "AccessDenied")
            logger.warning("STS AssumeRole failed during /awsaccount save: code=%s", err_code)
            return _json_response(
                200,
                f"Unable to assume cross-account IAM role ({err_code}). Verify the stack and ExternalId.",
            )
        account_number = str(getattr(assumed, "account_id", "") or "").strip()
        try:
            reject_host_grader_account(account_number)
        except ValueError as exc:
            return _json_response(403, str(exc))
        caller_arn = str(getattr(assumed, "caller_arn", "") or role_arn)
        new_item_payload = {
            "AuthMode": AUTH_MODE_CROSS_ACCOUNT_ROLE,
            "RoleArn": role_arn,
            "ExternalId": external_id,
            "CallerArn": caller_arn,
            **({"LabRoleArn": lab_role_arn_raw} if lab_role_arn_raw else {}),
        }
    else:
        access_key = str(body.get("aws_access_key") or body.get("aws_access_key_id") or "").strip()
        secret_key = str(body.get("aws_secret_access_key") or "").strip()
        session_token = str(body.get("aws_session_token") or "").strip()
        # Allow tokenless permanent IAM user keys (AKIA...), while keeping session_token required for ASIA/legacy keys.
        requires_token = not access_key.startswith("AKIA")
        if not access_key or not secret_key or (requires_token and not session_token):
            return _json_response(400, "Invalid request")

        try:
            if get_account_number is not None:
                account_number = get_account_number(access_key, secret_key, session_token)
            else:
                account_number, caller_arn = _default_get_aws_identity(access_key, secret_key, session_token)
        except ClientError as exc:
            err_code = str(exc.response.get("Error", {}).get("Code") or "ClientError")
            logger.warning(
                "STS GetCallerIdentity failed during /awsaccount save: code=%s ak_prefix=%s ak_len=%d sk_len=%d token_len=%d",
                err_code,
                access_key[:4],
                len(access_key),
                len(secret_key),
                len(session_token),
            )
            if err_code in ("ExpiredToken", "ExpiredTokenException"):
                return _json_response(200, "The AWS credentials are expired")
            return _json_response(
                200,
                f"The AWS credentials are invalid ({err_code}). Copy fresh credentials or verify your IAM Access Key.",
            )
        try:
            reject_host_grader_account(account_number)
        except ValueError as exc:
            return _json_response(403, str(exc))
        auth_mode = AUTH_MODE_IAM_KEY if (access_key.startswith("AKIA") and not session_token) else AUTH_MODE_STS_TEMP
        new_item_payload = {
            "AuthMode": auth_mode,
            "AccessKeyId": access_key,
            "SecretAccessKey": secret_key,
            "SessionToken": session_token,
            **({"CallerArn": caller_arn} if caller_arn else {}),
        }

    if not _is_valid_email(email):
        status_text = "invalid user email"
    else:
        table_name = aws_account_table_name or os.getenv("AWS_ACCOUNT_TABLE", "AwsAccountTable")
        table = ddb.Table(table_name)
        now_stamp = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")

        user_item = (table.get_item(Key={"User": email}) or {}).get("Item")
        gsi_resp = table.query(
            IndexName="AwsAccountNumberIndex",
            KeyConditionExpression=Key("AwsAccountNumber").eq(account_number),
        )
        gsi_items = gsi_resp.get("Items") or []
        other_owner_in_gsi = any(str(it.get("User") or "") != email for it in gsi_items)
        lock_item = (table.get_item(Key={"User": f"ACCOUNT#{account_number}"}) or {}).get("Item")
        other_owner_in_lock = bool(lock_item and str(lock_item.get("OwnerEmail") or "") != email)

        new_item = {
            "User": email,
            "AwsAccountNumber": account_number,
            **new_item_payload,
            "Time": now_stamp,
        }

        if user_item and "AwsAccountNumber" in user_item:
            existing_acct = str(user_item.get("AwsAccountNumber") or "")
            if existing_acct == account_number:
                ok = _put_aws_account_conditional(
                    table, table_name=table_name, item=new_item, is_update=True
                )
                status_text = "updated your key" if ok else "not allowed change aws account"
            else:
                status_text = "not allowed change aws account"
        elif other_owner_in_gsi or other_owner_in_lock:
            status_text = "not allowed to share aws account"
        elif not user_item:
            ok = _put_aws_account_conditional(
                table, table_name=table_name, item=new_item, is_update=False
            )
            status_text = "newly registered" if ok else "not allowed to share aws account"
            if ok:
                audit_table_name = os.getenv("ADMIN_AUDIT_TABLE", "").strip()
                if audit_table_name:
                    try:
                        from teacher_admin.auth import write_aws_account_history

                        write_aws_account_history(
                            ddb.Table(audit_table_name),
                            email=email,
                            event_type="BOUND",
                            account_id=account_number,
                            auth_mode=str(new_item_payload.get("AuthMode") or ""),
                            role_arn=str(new_item_payload.get("RoleArn") or ""),
                            actor=email,
                            reason="Student connected AWS account",
                            source="student_portal",
                        )
                    except Exception as exc:
                        logger.warning("Best-effort AWS account bind history write failed: %s", exc)
        else:
            status_text = "not registered"

    return _json_response(200, f"Your AWS account is {account_number} and {status_text}.")


def _refresh_report_url(
    raw_url: Any,
    *,
    s3_client: Any = None,
    bucket_name: Optional[str] = None,
    expires_in_seconds: int = 3600,
) -> str:
    """Re-sign TestResultBucket URLs on demand so report links stay valid past Lambda STS expiry."""
    return _shared_refresh_report_url(
        raw_url,
        s3_client=s3_client,
        bucket_name=bucket_name,
        expires_in_seconds=expires_in_seconds,
    )


def _refresh_report_url_cached(
    raw_url: Any,
    cache: Dict[str, str],
    *,
    s3_client: Any = None,
    bucket_name: Optional[str] = None,
    expires_in_seconds: int = 3600,
) -> str:
    raw = str(raw_url or "").strip()
    if not raw:
        return ""
    if raw not in cache:
        cache[raw] = _refresh_report_url(
            raw,
            s3_client=s3_client,
            bucket_name=bucket_name,
            expires_in_seconds=expires_in_seconds,
        )
    return cache[raw]


def handle_get_passed_test(
    event: Dict[str, Any],
    *,
    dynamodb: Any = None,
    passed_table_name: Optional[str] = None,
    s3_client: Any = None,
    report_bucket_name: Optional[str] = None,
    verify_jwt: Optional[Callable[[str], Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """GET /getpassedtest -> list student's passed tests sorted by Test name."""
    if _method(event) == "OPTIONS":
        return _json_response(200, "Options request")

    user, err = _require_verified_user(event, verify_jwt=verify_jwt)
    if err is not None or user is None:
        return err or _json_response(401, "Authentication required")
    email = user["email"]
    if not _is_valid_email(email):
        return _json_response(400, "Invalid email")

    ddb = _get_dynamodb_resource(dynamodb)

    table = ddb.Table(passed_table_name or os.getenv("PASSED_TEST_TABLE", "PassedTestTable"))
    items: List[Dict[str, Any]] = []
    kwargs: Dict[str, Any] = {"KeyConditionExpression": Key("User").eq(email)}
    while True:
        resp = table.query(**kwargs)
        items.extend(resp.get("Items") or [])
        last_key = resp.get("LastEvaluatedKey")
        if not last_key:
            break
        kwargs["ExclusiveStartKey"] = last_key

    signed_url_cache: Dict[str, str] = {}
    records = []
    for item in items:
        mark_val = _to_int(item.get("Marks"), 0)
        raw_full = item.get("FullMarks")
        full_marks_val = _to_int(raw_full, mark_val) if raw_full is not None else mark_val
        records.append(
            {
                "test": str(item.get("Test") or ""),
                "mark": mark_val,
                "full_marks": full_marks_val,
                "hint_used": bool(item.get("HintUsed", False)),
                "time": _format_record_time(str(item.get("Time") or "")),
                "logUrl": _refresh_report_url_cached(
                    item.get("LogUrl"),
                    signed_url_cache,
                    s3_client=s3_client,
                    bucket_name=report_bucket_name,
                ),
                "jsonResultUrl": _refresh_report_url_cached(
                    item.get("JsonResultUrl"),
                    signed_url_cache,
                    s3_client=s3_client,
                    bucket_name=report_bucket_name,
                ),
                "xmlResultUrl": _refresh_report_url_cached(
                    item.get("XmlResultUrl"),
                    signed_url_cache,
                    s3_client=s3_client,
                    bucket_name=report_bucket_name,
                ),
            }
        )
    records.sort(key=lambda r: r["test"])
    return _json_response(200, records)


def handle_get_last_failed_test(
    event: Dict[str, Any],
    *,
    dynamodb: Any = None,
    failed_table_name: Optional[str] = None,
    s3_client: Any = None,
    report_bucket_name: Optional[str] = None,
    verify_jwt: Optional[Callable[[str], Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """GET /getthelastfailedtest -> return student's latest failed test record or []."""
    if _method(event) == "OPTIONS":
        return _json_response(200, "Options request")

    user, err = _require_verified_user(event, verify_jwt=verify_jwt)
    if err is not None or user is None:
        return err or _json_response(401, "Authentication required")
    email = user["email"]
    if not _is_valid_email(email):
        return _json_response(200, [])

    ddb = _get_dynamodb_resource(dynamodb)

    table = ddb.Table(failed_table_name or os.getenv("FAILED_TEST_TABLE", "FailedTestTable"))
    resp = table.query(
        KeyConditionExpression=Key("User").eq(email),
        ScanIndexForward=False,
        Limit=1,
    )
    items = resp.get("Items") or []
    if not items:
        return _json_response(200, [])

    first = items[0]
    signed_url_cache: Dict[str, str] = {}
    record = {
        "test": str(first.get("Test") or ""),
        "mark": 0,
        "time": _format_record_time(str(first.get("Time") or "")),
        "logUrl": _refresh_report_url_cached(
            first.get("LogUrl"),
            signed_url_cache,
            s3_client=s3_client,
            bucket_name=report_bucket_name,
        ),
        "jsonResultUrl": _refresh_report_url_cached(
            first.get("JsonResultUrl"),
            signed_url_cache,
            s3_client=s3_client,
            bucket_name=report_bucket_name,
        ),
        "xmlResultUrl": _refresh_report_url_cached(
            first.get("XmlResultUrl"),
            signed_url_cache,
            s3_client=s3_client,
            bucket_name=report_bucket_name,
        ),
    }
    return _json_response(200, record)


def _delete_user_records(
    ddb: Any,
    table_name: str,
    *,
    partition_key: str,
    sort_key: str,
    email: str,
) -> None:
    table = ddb.Table(table_name)
    kwargs: Dict[str, Any] = {
        "KeyConditionExpression": Key(partition_key).eq(email),
        "ConsistentRead": True,
        "Limit": 100,
    }
    while True:
        page = table.query(**kwargs)
        for item in page.get("Items") or []:
            if sort_key in item:
                table.delete_item(Key={partition_key: email, sort_key: item[sort_key]})
        last_key = page.get("LastEvaluatedKey")
        if not last_key:
            break
        kwargs["ExclusiveStartKey"] = last_key


def _reset_task_state_preserving_hints_and_reset_count(
    ddb: Any,
    table_name: str,
    *,
    email: str,
) -> None:
    """Reset student TaskState rows without deleting permanent HINT_USED#* records or losing reset_count."""
    table = ddb.Table(table_name)
    all_items: List[Dict[str, Any]] = []
    kwargs: Dict[str, Any] = {
        "KeyConditionExpression": Key("email").eq(email),
        "ConsistentRead": True,
        "Limit": 100,
    }
    while True:
        page = table.query(**kwargs)
        all_items.extend(page.get("Items") or [])
        last_key = page.get("LastEvaluatedKey")
        if not last_key:
            break
        kwargs["ExclusiveStartKey"] = last_key

    hint_timestamps: Dict[str, str] = {}
    for item in all_items:
        sk = str(item.get("gameTask") or "")
        if sk.startswith("HINT_USED#"):
            # Map "game#task_id" -> unlocked_at timestamp.
            game_task = sk[len("HINT_USED#") :]
            hint_timestamps[game_task] = str(
                item.get("unlocked_at") or datetime.now(timezone.utc).isoformat()
            )

    now_iso = datetime.now(timezone.utc).isoformat()
    for item in all_items:
        sk = str(item.get("gameTask") or "")
        if not sk or sk.startswith("HINT_USED#"):
            continue
        if "#" in sk:
            game_part, task_part = sk.split("#", 1)
        else:
            game_part = str(item.get("game") or "")
            task_part = str(item.get("task_id") or "")
        game = str(item.get("game") or game_part)
        task_id = str(item.get("task_id") or task_part)
        prev_reset = _to_int(item.get("reset_count"), 0)
        hint_ts = hint_timestamps.get(sk) or (
            str(item.get("detailed_instruction_unlocked_at") or "")
            if item.get("detailed_instruction_unlocked")
            else ""
        )
        was_unlocked = bool(hint_ts or item.get("detailed_instruction_unlocked"))
        # Backfill permanent HINT_USED# tombstone if task had unlocked flag without tombstone.
        if was_unlocked and sk not in hint_timestamps and game and task_id:
            ts = hint_ts or now_iso
            table.put_item(
                Item={
                    "email": email,
                    "gameTask": f"HINT_USED#{game}#{task_id}",
                    "record_type": "HINT_USED",
                    "game": game,
                    "task_id": task_id,
                    "unlocked_at": ts,
                }
            )
            hint_ts = ts
        table.put_item(
            Item={
                "email": email,
                "gameTask": sk,
                "game": game,
                "task_id": task_id,
                "npc": "warrior",
                "mode": str(item.get("mode") or "exercise"),
                "status": "not_started",
                "current_phase_id": None,
                "phase_states": {},
                "session_data": {},
                "total_points": 0,
                "skipped": False,
                "reset_count": prev_reset + 1,
                "detailed_instruction_unlocked": was_unlocked,
                "detailed_instruction_unlocked_at": hint_ts or None,
                "created_at": str(item.get("created_at") or now_iso),
                "updated_at": now_iso,
                "completed_at": None,
            }
        )


def handle_reset_marks(
    event: Dict[str, Any],
    *,
    dynamodb: Any = None,
    passed_table_name: Optional[str] = None,
    failed_table_name: Optional[str] = None,
    task_state_table_name: Optional[str] = None,
    verify_jwt: Optional[Callable[[str], Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """POST /resetmarks -> clear PassedTestTable & FailedTestTable; reset TaskState preserving HINT_USED# & reset_count."""
    method = _method(event)
    if method == "OPTIONS":
        return _json_response(200, "Options request")
    if method != "POST":
        return _json_response(
            405,
            "Use POST to reset marks.",
            extra_headers={"Allow": "POST, OPTIONS"},
        )

    user, err = _require_verified_user(event, verify_jwt=verify_jwt)
    if err is not None or user is None:
        return err or _json_response(401, "Sign in before resetting marks.")
    email = user["email"]
    if not _is_valid_email(email):
        return _json_response(401, "Invalid user email.")

    try:
        ddb = _get_dynamodb_resource(dynamodb)

        passed_tbl = passed_table_name or os.getenv("PASSED_TEST_TABLE")
        failed_tbl = failed_table_name or os.getenv("FAILED_TEST_TABLE")
        task_tbl = task_state_table_name if task_state_table_name is not None else os.getenv("TASK_STATE_TABLE", "")
        if not passed_tbl or not failed_tbl:
            raise RuntimeError("PASSED_TEST_TABLE and FAILED_TEST_TABLE must be configured.")

        _delete_user_records(ddb, passed_tbl, partition_key="User", sort_key="Test", email=email)
        _delete_user_records(ddb, failed_tbl, partition_key="User", sort_key="TestTime", email=email)
        if task_tbl:
            _reset_task_state_preserving_hints_and_reset_count(ddb, task_tbl, email=email)

        return _json_response(200, {"isSuccess": True})
    except Exception as exc:
        logger.error("Marks reset failed: %s", exc)
        return _json_response(500, "Unable to finish resetting marks. Please try again.")


# AWS Lambda entrypoints
def auth_session_handler(event: Dict[str, Any], _context: Any) -> Dict[str, Any]:
    return handle_auth_session(event)


def aws_account_handler(event: Dict[str, Any], _context: Any) -> Dict[str, Any]:
    return handle_aws_account(event)


def get_passed_test_handler(event: Dict[str, Any], _context: Any) -> Dict[str, Any]:
    return handle_get_passed_test(event)


def get_last_failed_test_handler(event: Dict[str, Any], _context: Any) -> Dict[str, Any]:
    return handle_get_last_failed_test(event)


def reset_marks_handler(event: Dict[str, Any], _context: Any) -> Dict[str, Any]:
    return handle_reset_marks(event)
