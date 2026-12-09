"""Isolated AWS Account B credential validation and child-process env construction."""
from dataclasses import dataclass
import os
from pathlib import Path
import sys
from typing import Any, Dict, Optional

import boto3
from botocore.exceptions import ClientError

_EXPIRED_TOKENS = (
    "ExpiredToken",
    "ExpiredTokenException",
    "InvalidClientTokenId",
    "UnrecognizedClientException",
    "AuthFailure",
    "SignatureDoesNotMatch",
    "voc-cancel-cred",
)


class MissingAwsAccountError(RuntimeError):
    """Raised when the student has not registered Account B credentials."""


class ExpiredAwsSessionError(RuntimeError):
    """Raised when Account B temporary AWS Academy session credentials are expired/invalid."""


@dataclass(frozen=True)
class StudentAwsCredentials:
    email: str
    account_id: str
    access_key_id: str
    secret_access_key: str
    session_token: str
    region: str = "us-east-1"

    @property
    def lab_role_arn(self) -> str:
        return f"arn:aws:iam::{self.account_id}:role/LabRole"


def verify_student_aws_credentials(
    creds: StudentAwsCredentials,
    *,
    session: Optional[Any] = None,
) -> StudentAwsCredentials:
    """Validate Account B credentials via STS GetCallerIdentity without mutating Lambda env."""
    boto_sess = session or boto3.Session(
        aws_access_key_id=creds.access_key_id,
        aws_secret_access_key=creds.secret_access_key,
        aws_session_token=creds.session_token or None,
        region_name=creds.region,
    )
    sts = boto_sess.client("sts", region_name=creds.region)
    try:
        identity = sts.get_caller_identity()
    except ClientError as exc:
        code = str(exc.response.get("Error", {}).get("Code", ""))
        msg = str(exc)
        if code in _EXPIRED_TOKENS or any(tok in msg for tok in _EXPIRED_TOKENS):
            raise ExpiredAwsSessionError(
                "Your AWS Academy session credentials are expired or invalid. "
                "Please update your credentials on the Home page and retry."
            ) from exc
        raise
    resolved_account = str(identity.get("Account") or creds.account_id)
    return StudentAwsCredentials(
        email=creds.email,
        account_id=resolved_account,
        access_key_id=creds.access_key_id,
        secret_access_key=creds.secret_access_key,
        session_token=creds.session_token,
        region=creds.region,
    )


def build_isolated_pytest_env(
    creds: StudentAwsCredentials,
    *,
    session_json_path: str | Path,
    base_env: Optional[Dict[str, str]] = None,
    extra_pythonpaths: Optional[list[str]] = None,
) -> Dict[str, str]:
    """Build an isolated child environment targeting Account B only inside the pytest subprocess."""
    env = dict(base_env if base_env is not None else os.environ)
    for var in (
        "AWS_PROFILE",
        "AWS_DEFAULT_PROFILE",
        "AWS_CONTAINER_CREDENTIALS_FULL_URI",
        "AWS_CONTAINER_CREDENTIALS_RELATIVE_URI",
        "AWS_CONTAINER_AUTHORIZATION_TOKEN",
        "AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE",
        "AWS_WEB_IDENTITY_TOKEN_FILE",
        "AWS_ROLE_ARN",
        "AWS_ROLE_SESSION_NAME",
        "AWS_EC2_METADATA_DISABLED",
    ):
        env.pop(var, None)

    env["AWS_ACCESS_KEY_ID"] = creds.access_key_id
    env["AWS_SECRET_ACCESS_KEY"] = creds.secret_access_key
    if creds.session_token:
        env["AWS_SESSION_TOKEN"] = creds.session_token
    else:
        env.pop("AWS_SESSION_TOKEN", None)

    env["AWS_DEFAULT_REGION"] = creds.region
    env["AWS_REGION"] = creds.region
    env["LAB_ROLE_ARN"] = creds.lab_role_arn
    env["AWS_GAME_SESSION_JSON"] = str(session_json_path)
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    env.setdefault("HOME", "/tmp")

    python_paths: list[str] = []
    for path in (
        list(extra_pythonpaths or [])
        + [p for p in env.get("PYTHONPATH", "").split(os.pathsep) if p]
        + [p for p in sys.path if p]
    ):
        if path and path not in python_paths:
            python_paths.append(path)
    if python_paths:
        env["PYTHONPATH"] = os.pathsep.join(python_paths)
    return env
