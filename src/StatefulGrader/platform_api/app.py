"""Python Lambda handlers for KeyGen, KeyTest, AwsAccount, Marks, and ResetMarks."""
from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
import hmac
import json
import logging
import os
import re
from typing import Any, Callable, Dict, List, Optional
from urllib.parse import unquote, urlparse

import boto3
from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

from platform_api.aes_crypto import encrypt_string

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)

_EMAIL_RE = re.compile(r"^[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+$")

CORS_HEADERS: Dict[str, str] = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "*",
    "Access-Control-Allow-Headers": "*",
}


def _json_response(
    status_code: int,
    body: Any,
    *,
    extra_headers: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    headers = dict(CORS_HEADERS)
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


def _lookup_table_name() -> str:
    return (
        os.getenv("API_KEY_LOOKUP_TABLE")
        or os.getenv("ApiKeyLookupTable")
        or "ApiKeyLookupTable"
    )


def _resolve_email_from_api_key(
    api_key: str,
    *,
    dynamodb: Any = None,
    apigw_client: Any = None,
    lookup_table_name: Optional[str] = None,
) -> Optional[str]:
    """Resolve student email from ApiKeyLookupTable, falling back to API Gateway GetApiKeys."""
    token = (api_key or "").strip()
    if not token:
        return None
    table_name = lookup_table_name or _lookup_table_name()
    ddb = dynamodb or boto3.resource("dynamodb")
    table = ddb.Table(table_name)

    try:
        resp = table.get_item(Key={"ApiKey": token})
        item = resp.get("Item")
        if item and item.get("Email"):
            return str(item["Email"])
    except Exception as exc:
        logger.warning("ApiKeyLookupTable read failed, falling back to API Gateway: %s", exc)

    apigw = apigw_client or boto3.client("apigateway")
    try:
        position: Optional[str] = None
        while True:
            kwargs: Dict[str, Any] = {"includeValues": True, "limit": 500}
            if position:
                kwargs["position"] = position
            keys_resp = apigw.get_api_keys(**kwargs)
            for item in keys_resp.get("items") or []:
                if item.get("value") == token:
                    email = str(item.get("name") or "")
                    if email:
                        try:
                            table.put_item(
                                Item={
                                    "ApiKey": token,
                                    "Email": email,
                                    "CreatedAt": datetime.now(timezone.utc).isoformat(),
                                }
                            )
                        except Exception as cache_exc:
                            logger.warning("Failed to cache API key mapping: %s", cache_exc)
                        return email
            position = keys_resp.get("position")
            if not position:
                break
    except Exception as exc:
        logger.error("API Gateway key lookup failed: %s", exc)
    return None


def handle_keygen(
    event: Dict[str, Any],
    *,
    apigw_client: Any = None,
    dynamodb: Any = None,
    secret_hash: Optional[str] = None,
    rest_api_id: Optional[str] = None,
    usage_plan_id: Optional[str] = None,
    lookup_table_name: Optional[str] = None,
) -> Dict[str, Any]:
    """GET /keygen?email=...&hash=... -> create or reuse student API key and store lookup."""
    expected_secret = secret_hash if secret_hash is not None else os.getenv("SECRET_HASH", "")
    api_id = rest_api_id if rest_api_id is not None else os.getenv("RestApiId", "")
    plan_id = usage_plan_id if usage_plan_id is not None else os.getenv("UsagePlanId", "")
    table_name = lookup_table_name if lookup_table_name is not None else os.getenv("API_KEY_LOOKUP_TABLE", "")

    email = _query(event, "email").strip()
    supplied_hash = _query(event, "hash")

    if not expected_secret or not supplied_hash or not hmac.compare_digest(supplied_hash, expected_secret):
        return _json_response(401, "Invalid hash")
    if not email:
        return _json_response(400, "Missing email")

    encrypted_key = encrypt_string(supplied_hash, email)
    apigw = apigw_client or boto3.client("apigateway")

    api_key_id: Optional[str] = None
    api_key_value: Optional[str] = None
    created_new = False

    try:
        existing_resp = apigw.get_api_keys(nameQuery=email, includeValues=True)
        existing_key: Optional[Dict[str, Any]] = None
        for candidate in existing_resp.get("items") or []:
            if candidate.get("name") != email:
                continue
            try:
                plan_key = apigw.get_usage_plan_key(usagePlanId=plan_id, keyId=candidate["id"])
                if plan_key:
                    existing_key = candidate
                    break
            except ClientError as exc:
                if exc.response.get("Error", {}).get("Code") == "NotFoundException":
                    continue
                raise

        if existing_key is not None:
            api_key_id = str(existing_key["id"])
            api_key_value = str(existing_key.get("value") or encrypted_key)
        else:
            created = apigw.create_api_key(
                enabled=True,
                name=email,
                value=encrypted_key,
                stageKeys=[{"restApiId": api_id, "stageName": "Prod"}],
            )
            api_key_id = str(created["id"])
            api_key_value = str(created.get("value") or encrypted_key)
            created_new = True

        try:
            apigw.create_usage_plan_key(
                keyId=api_key_id,
                keyType="API_KEY",
                usagePlanId=plan_id,
            )
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") != "ConflictException":
                raise
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") != "ConflictException":
            logger.error("Error creating/associating API key: %s", exc)
            if created_new and api_key_id:
                try:
                    apigw.delete_api_key(apiKey=api_key_id)
                except Exception as rb_exc:
                    logger.error("Failed to rollback API key %s: %s", api_key_id, rb_exc)
            return _json_response(500, "Failed to create API key. Please try again.")
    except Exception as exc:
        logger.error("Error creating/associating API key: %s", exc)
        if created_new and api_key_id:
            try:
                apigw.delete_api_key(apiKey=api_key_id)
            except Exception as rb_exc:
                logger.error("Failed to rollback API key %s: %s", api_key_id, rb_exc)
        return _json_response(500, "Failed to create API key. Please try again.")

    final_key_value = api_key_value or encrypted_key
    if table_name:
        try:
            ddb = dynamodb or boto3.resource("dynamodb")
            ddb.Table(table_name).put_item(
                Item={
                    "ApiKey": final_key_value,
                    "Email": email,
                    "CreatedAt": datetime.now(timezone.utc).isoformat(),
                }
            )
        except Exception as exc:
            logger.error("CRITICAL: Failed to store API key in lookup table: %s", exc)
            if created_new and api_key_id:
                try:
                    apigw.delete_api_key(apiKey=api_key_id)
                except Exception as rb_exc:
                    logger.error("Failed to rollback API key %s: %s", api_key_id, rb_exc)
            return _json_response(500, "Failed to create API key. Please try again.")

    return {
        "statusCode": 200,
        "headers": {
            "Content-Type": "text/plain",
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "*",
            "Access-Control-Allow-Headers": "*",
        },
        "body": final_key_value,
    }


def handle_keytest(
    event: Dict[str, Any],
    *,
    dynamodb: Any = None,
    apigw_client: Any = None,
    lookup_table_name: Optional[str] = None,
) -> Dict[str, Any]:
    """GET /keytest -> validate student API key and optional email query parameter."""
    if _method(event) == "OPTIONS":
        return _json_response(200, "Options request")
    api_key = _header(event, "x-api-key").strip()
    if not api_key:
        return _json_response(401, "Invalid API key")
    email = _resolve_email_from_api_key(
        api_key,
        dynamodb=dynamodb,
        apigw_client=apigw_client,
        lookup_table_name=lookup_table_name,
    )
    if not email:
        return _json_response(401, "Invalid API key")
    requested_email = _query(event, "email").strip()
    if requested_email and requested_email.lower() != email.lower():
        return _json_response(401, "Email does not match API key")
    return _json_response(200, {"valid": True, "email": email})


def _default_get_aws_account_number(access_key: str, secret_key: str, session_token: str) -> str:
    sts = boto3.client(
        "sts",
        aws_access_key_id=access_key,
        aws_secret_access_key=secret_key,
        aws_session_token=session_token,
    )
    resp = sts.get_caller_identity()
    return str(resp["Account"])


def _handle_aws_account_status(
    *,
    api_key: str,
    dynamodb: Any = None,
    apigw_client: Any = None,
    get_account_number: Optional[Callable[[str, str, str], str]] = None,
    aws_account_table_name: Optional[str] = None,
    lookup_table_name: Optional[str] = None,
) -> Dict[str, Any]:
    """Inspect stored AWS Learner Lab credentials, verify live STS validity, and estimate time left."""
    email = _resolve_email_from_api_key(
        api_key,
        dynamodb=dynamodb,
        apigw_client=apigw_client,
        lookup_table_name=lookup_table_name,
    )
    if not email:
        return _json_response(401, "Invalid API key")
    if not _is_valid_email(email):
        return _json_response(400, "Invalid email")

    ddb = dynamodb or boto3.resource("dynamodb")
    table_name = aws_account_table_name or os.getenv("AWS_ACCOUNT_TABLE", "AwsAccountTable")
    item = (ddb.Table(table_name).get_item(Key={"User": email}) or {}).get("Item") or {}
    access_key = str(item.get("AccessKeyId") or "")
    secret_key = str(item.get("SecretAccessKey") or "")
    session_token = str(item.get("SessionToken") or "")
    if not access_key or not secret_key or not session_token:
        return _json_response(
            200,
            {
                "status": "missing",
                "email": email,
                "accountId": "",
                "isTemporary": False,
                "savedAt": None,
                "ageSeconds": None,
                "estimatedRemainingSeconds": None,
                "labDurationSeconds": AWS_ACADEMY_SESSION_SECONDS,
            },
        )

    stored_account = str(item.get("AwsAccountNumber") or "")
    is_temporary = access_key.startswith("ASIA")
    saved_dt = _parse_saved_time_utc(str(item.get("Time") or ""))
    now_utc = datetime.now(timezone.utc)
    age_seconds = max(0, int((now_utc - saved_dt).total_seconds())) if saved_dt else None
    est_remaining = (
        max(0, AWS_ACADEMY_SESSION_SECONDS - age_seconds)
        if (is_temporary and age_seconds is not None)
        else None
    )
    saved_at_iso = saved_dt.isoformat().replace("+00:00", "Z") if saved_dt else None

    sts_fn = get_account_number or _default_get_aws_account_number
    try:
        verified_account = sts_fn(access_key, secret_key, session_token)
    except ClientError as exc:
        code = str(exc.response.get("Error", {}).get("Code") or "ExpiredToken")
        return _json_response(
            200,
            {
                "status": "expired",
                "email": email,
                "accountId": stored_account,
                "isTemporary": is_temporary,
                "savedAt": saved_at_iso,
                "ageSeconds": age_seconds,
                "estimatedRemainingSeconds": 0,
                "labDurationSeconds": AWS_ACADEMY_SESSION_SECONDS,
                "errorCode": code,
            },
        )

    return _json_response(
        200,
        {
            "status": "valid",
            "email": email,
            "accountId": verified_account or stored_account,
            "isTemporary": is_temporary,
            "savedAt": saved_at_iso,
            "ageSeconds": age_seconds,
            "estimatedRemainingSeconds": est_remaining,
            "labDurationSeconds": AWS_ACADEMY_SESSION_SECONDS,
        },
    )


def handle_aws_account(
    event: Dict[str, Any],
    *,
    dynamodb: Any = None,
    apigw_client: Any = None,
    get_account_number: Optional[Callable[[str, str, str], str]] = None,
    aws_account_table_name: Optional[str] = None,
    lookup_table_name: Optional[str] = None,
) -> Dict[str, Any]:
    """GET /awsaccount -> verify student STS credentials, bind AwsAccountTable, or report status."""
    api_key = _header(event, "x-api-key")
    if not api_key:
        return _json_response(200, "Options request")

    if _query(event, "action").strip().lower() == "status":
        return _handle_aws_account_status(
            api_key=api_key,
            dynamodb=dynamodb,
            apigw_client=apigw_client,
            get_account_number=get_account_number,
            aws_account_table_name=aws_account_table_name,
            lookup_table_name=lookup_table_name,
        )

    access_key = _query(event, "aws_access_key")
    secret_key = _query(event, "aws_secret_access_key")
    session_token = _query(event, "aws_session_token")
    if not access_key or not secret_key or not session_token:
        return _json_response(200, "Invalid request")

    sts_fn = get_account_number or _default_get_aws_account_number
    try:
        account_number = sts_fn(access_key, secret_key, session_token)
    except ClientError:
        return _json_response(200, "The AWS credentials are expired")

    email = _resolve_email_from_api_key(
        api_key,
        dynamodb=dynamodb,
        apigw_client=apigw_client,
        lookup_table_name=lookup_table_name,
    )
    if not email:
        return _json_response(401, "Invalid API key")

    if not _is_valid_email(email):
        status_text = "invalid api key"
    else:
        ddb = dynamodb or boto3.resource("dynamodb")
        table_name = aws_account_table_name or os.getenv("AWS_ACCOUNT_TABLE", "AwsAccountTable")
        table = ddb.Table(table_name)
        now_stamp = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")

        user_item = (table.get_item(Key={"User": email}) or {}).get("Item")
        gsi_resp = table.query(
            IndexName="AwsAccountNumberIndex",
            KeyConditionExpression=Key("AwsAccountNumber").eq(account_number),
        )
        gsi_count = len(gsi_resp.get("Items") or [])

        if user_item and "AwsAccountNumber" in user_item:
            existing_acct = str(user_item.get("AwsAccountNumber") or "")
            if existing_acct == account_number:
                table.put_item(
                    Item={
                        "User": email,
                        "AwsAccountNumber": account_number,
                        "AccessKeyId": access_key,
                        "SecretAccessKey": secret_key,
                        "SessionToken": session_token,
                        "Time": now_stamp,
                    }
                )
                status_text = "updated your key"
            else:
                status_text = "not allowed change aws account"
        elif gsi_count != 0:
            status_text = "not allowed to share aws account"
        elif not user_item:
            table.put_item(
                Item={
                    "User": email,
                    "AwsAccountNumber": account_number,
                    "AccessKeyId": access_key,
                    "SecretAccessKey": secret_key,
                    "SessionToken": session_token,
                    "Time": now_stamp,
                }
            )
            status_text = "newly registered"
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
    raw = str(raw_url or "").strip()
    if not raw:
        return ""
    target_bucket = (bucket_name if bucket_name is not None else os.getenv("TEST_RESULT_BUCKET", "")).strip()
    if not target_bucket:
        return raw

    key = ""
    parsed = urlparse(raw)
    if parsed.scheme == "s3" and parsed.netloc == target_bucket:
        key = unquote(parsed.path.lstrip("/"))
    elif parsed.scheme == "https" and parsed.netloc:
        host = parsed.netloc.lower()
        path = parsed.path.lstrip("/")
        if host.startswith(f"{target_bucket.lower()}.s3") and host.endswith(".amazonaws.com"):
            key = unquote(path)
        elif host.startswith("s3") and host.endswith(".amazonaws.com") and path.startswith(f"{target_bucket}/"):
            key = unquote(path[len(target_bucket) + 1 :])

    if not key:
        return raw
    try:
        client = s3_client or boto3.client("s3")
        return str(
            client.generate_presigned_url(
                "get_object",
                Params={"Bucket": target_bucket, "Key": key},
                ExpiresIn=expires_in_seconds,
            )
        )
    except Exception as exc:
        logger.warning("Failed to re-sign report URL for key %s: %s", key, exc)
        return raw


def handle_get_passed_test(
    event: Dict[str, Any],
    *,
    dynamodb: Any = None,
    apigw_client: Any = None,
    passed_table_name: Optional[str] = None,
    lookup_table_name: Optional[str] = None,
    s3_client: Any = None,
    report_bucket_name: Optional[str] = None,
) -> Dict[str, Any]:
    """GET /getpassedtest -> list student's passed tests sorted by Test name."""
    api_key = _header(event, "x-api-key")
    if not api_key:
        return _json_response(200, "Options request")

    email = _resolve_email_from_api_key(
        api_key,
        dynamodb=dynamodb,
        apigw_client=apigw_client,
        lookup_table_name=lookup_table_name,
    )
    if not email:
        return _json_response(401, "Invalid API key")
    if not _is_valid_email(email):
        return _json_response(400, "Invalid email")

    ddb = dynamodb or boto3.resource("dynamodb")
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
                "logUrl": _refresh_report_url(
                    item.get("LogUrl"),
                    s3_client=s3_client,
                    bucket_name=report_bucket_name,
                ),
                "jsonResultUrl": str(item.get("JsonResultUrl") or ""),
                "xmlResultUrl": str(item.get("XmlResultUrl") or ""),
            }
        )
    records.sort(key=lambda r: r["test"])
    return _json_response(200, records)


def handle_get_last_failed_test(
    event: Dict[str, Any],
    *,
    dynamodb: Any = None,
    apigw_client: Any = None,
    failed_table_name: Optional[str] = None,
    lookup_table_name: Optional[str] = None,
    s3_client: Any = None,
    report_bucket_name: Optional[str] = None,
) -> Dict[str, Any]:
    """GET /getthelastfailedtest -> return student's latest failed test record or []."""
    api_key = _header(event, "x-api-key")
    if not api_key:
        return _json_response(200, "Options request")

    email = _resolve_email_from_api_key(
        api_key,
        dynamodb=dynamodb,
        apigw_client=apigw_client,
        lookup_table_name=lookup_table_name,
    )
    if not email or not _is_valid_email(email):
        return _json_response(200, [])

    ddb = dynamodb or boto3.resource("dynamodb")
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
    record = {
        "test": str(first.get("Test") or ""),
        "mark": 0,
        "time": _format_record_time(str(first.get("Time") or "")),
        "logUrl": _refresh_report_url(
            first.get("LogUrl"),
            s3_client=s3_client,
            bucket_name=report_bucket_name,
        ),
        "jsonResultUrl": str(first.get("JsonResultUrl") or ""),
        "xmlResultUrl": str(first.get("XmlResultUrl") or ""),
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


def handle_reset_marks(
    event: Dict[str, Any],
    *,
    dynamodb: Any = None,
    apigw_client: Any = None,
    passed_table_name: Optional[str] = None,
    failed_table_name: Optional[str] = None,
    task_state_table_name: Optional[str] = None,
    lookup_table_name: Optional[str] = None,
) -> Dict[str, Any]:
    """POST /resetmarks -> clear PassedTestTable, FailedTestTable, and TaskStateTable for student."""
    method = _method(event)
    if method == "OPTIONS":
        return _json_response(200, "Options request")
    if method != "POST":
        return _json_response(
            405,
            "Use POST to reset marks.",
            extra_headers={"Allow": "POST, OPTIONS"},
        )

    api_key = _header(event, "x-api-key").strip()
    if not api_key:
        return _json_response(401, "Set your API key first.")

    try:
        email = _resolve_email_from_api_key(
            api_key,
            dynamodb=dynamodb,
            apigw_client=apigw_client,
            lookup_table_name=lookup_table_name,
        )
        if not email or not _is_valid_email(email):
            return _json_response(401, "Invalid API key.")

        ddb = dynamodb or boto3.resource("dynamodb")
        passed_tbl = passed_table_name or os.getenv("PASSED_TEST_TABLE")
        failed_tbl = failed_table_name or os.getenv("FAILED_TEST_TABLE")
        task_tbl = task_state_table_name if task_state_table_name is not None else os.getenv("TASK_STATE_TABLE", "")
        if not passed_tbl or not failed_tbl:
            raise RuntimeError("PASSED_TEST_TABLE and FAILED_TEST_TABLE must be configured.")

        _delete_user_records(ddb, passed_tbl, partition_key="User", sort_key="Test", email=email)
        _delete_user_records(ddb, failed_tbl, partition_key="User", sort_key="TestTime", email=email)
        if task_tbl:
            _delete_user_records(ddb, task_tbl, partition_key="email", sort_key="gameTask", email=email)

        return _json_response(200, {"isSuccess": True})
    except Exception as exc:
        logger.error("Marks reset failed: %s", exc)
        return _json_response(500, "Unable to finish resetting marks. Please try again.")


# AWS Lambda entrypoints
def keygen_handler(event: Dict[str, Any], _context: Any) -> Dict[str, Any]:
    return handle_keygen(event)


def keytest_handler(event: Dict[str, Any], _context: Any) -> Dict[str, Any]:
    return handle_keytest(event)


def aws_account_handler(event: Dict[str, Any], _context: Any) -> Dict[str, Any]:
    return handle_aws_account(event)


def get_passed_test_handler(event: Dict[str, Any], _context: Any) -> Dict[str, Any]:
    return handle_get_passed_test(event)


def get_last_failed_test_handler(event: Dict[str, Any], _context: Any) -> Dict[str, Any]:
    return handle_get_last_failed_test(event)


def reset_marks_handler(event: Dict[str, Any], _context: Any) -> Dict[str, Any]:
    return handle_reset_marks(event)
