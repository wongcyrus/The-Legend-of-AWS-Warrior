"""S3 report upload and presigned URL refresh helpers."""
from datetime import datetime, timezone
import logging
import os
import re
from typing import Any, Optional
from urllib.parse import unquote, urlparse

import boto3

logger = logging.getLogger(__name__)
_DEFAULT_S3_CLIENT: Any = None


def _get_s3_client(s3_client: Any = None) -> Any:
    if s3_client is not None:
        return s3_client
    global _DEFAULT_S3_CLIENT
    if _DEFAULT_S3_CLIENT is None:
        _DEFAULT_S3_CLIENT = boto3.client("s3")
    return _DEFAULT_S3_CLIENT


def sanitize_email_key(email: str) -> str:
    return re.sub(r"[^a-zA-Z0-9._-]+", "_", email.strip()) or "student"


def upload_test_report(
    report_path: str,
    *,
    email: str,
    game: str,
    task_id: str,
    phase_id: str,
    bucket_name: Optional[str] = None,
    s3_client: Any = None,
    expires_in_seconds: int = 3600,
) -> str:
    """Upload HTML pytest report to TestResultBucket and return a presigned URL."""
    bucket = bucket_name or os.getenv("TestResultBucket") or os.getenv("TEST_RESULT_BUCKET", "")
    if not bucket or not os.path.exists(report_path):
        return ""

    client = _get_s3_client(s3_client)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    safe_email = sanitize_email_key(email)
    key = f"stateful/{game}/{safe_email}/{task_id}/test_report_{phase_id}_{stamp}.html"
    client.upload_file(
        report_path,
        bucket,
        key,
        ExtraArgs={"ContentType": "text/html"},
    )
    return str(
        client.generate_presigned_url(
            "get_object",
            Params={"Bucket": bucket, "Key": key},
            ExpiresIn=expires_in_seconds,
        )
    )


def refresh_report_url(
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
    if bucket_name is not None:
        target_bucket = bucket_name.strip()
    else:
        target_bucket = (
            os.getenv("TEST_RESULT_BUCKET") or os.getenv("TestResultBucket") or ""
        ).strip()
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
        elif (
            host.startswith("s3")
            and host.endswith(".amazonaws.com")
            and path.startswith(f"{target_bucket}/")
        ):
            key = unquote(path[len(target_bucket) + 1 :])

    if not key:
        return raw
    try:
        client = _get_s3_client(s3_client)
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
