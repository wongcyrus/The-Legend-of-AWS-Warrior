"""S3 report upload and presigned URL helper."""
from datetime import datetime, timezone
import os
import re
from typing import Any, Optional

import boto3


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
    expires_in_seconds: int = 604800,
) -> str:
    """Upload HTML pytest report to TestResultBucket and return a presigned URL."""
    bucket = bucket_name or os.getenv("TestResultBucket", "")
    if not bucket or not os.path.exists(report_path):
        return ""

    client = s3_client or boto3.client("s3")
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
