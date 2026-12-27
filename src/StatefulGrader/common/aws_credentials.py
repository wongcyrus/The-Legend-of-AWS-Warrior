"""Isolated AWS Account B credential validation, Cross-Account Role assumption, and child-process env construction."""
from dataclasses import dataclass
import hashlib
import hmac
import os
from pathlib import Path
import re
import sys
from typing import Any, Dict, Optional

import boto3
from botocore.exceptions import ClientError

AUTH_MODE_STS_TEMP = "sts_temp"
AUTH_MODE_IAM_KEY = "iam_key"
AUTH_MODE_CROSS_ACCOUNT_ROLE = "cross_account_role"
VALID_AUTH_MODES = (AUTH_MODE_STS_TEMP, AUTH_MODE_IAM_KEY, AUTH_MODE_CROSS_ACCOUNT_ROLE)

# Scoped strictly to the AwsWarriorGraderRole* naming convention matching Account A's sts:AssumeRole IAM policy.
CROSS_ACCOUNT_ROLE_ARN_RE = re.compile(
    r"^arn:aws:iam::(\d{12}):role/(AwsWarriorGraderRole[A-Za-z0-9_+=,.@-]*)$"
)
LAB_ROLE_ARN_RE = re.compile(
    r"^arn:aws:iam::(\d{12}):role/([A-Za-z0-9_+=,.@/-]{1,128})$"
)

_EXPIRED_TOKENS = (
    "ExpiredToken",
    "ExpiredTokenException",
    "InvalidClientTokenId",
    "UnrecognizedClientException",
    "AuthFailure",
    "SignatureDoesNotMatch",
    "AccessDenied",
    "voc-cancel-cred",
)


class MissingAwsAccountError(RuntimeError):
    """Raised when the student has not registered Account B credentials."""


class ExpiredAwsSessionError(RuntimeError):
    """Raised when Account B temporary AWS Academy session credentials are expired/invalid."""


class IncompatibleAwsEnvironmentError(RuntimeError):
    """Raised when the student's connected AWS Account B cannot run a pack's targetEnvironment."""


def is_aws_academy_caller_arn(caller_arn: str) -> bool:
    """Detect AWS Academy Learner Lab assumed-role caller ARNs (voclabs)."""
    text = str(caller_arn or "").strip().lower()
    return ":assumed-role/voclabs/" in text


def validate_cross_account_role_arn(role_arn: str) -> str:
    """Validate and normalize a student's cross-account grader role ARN."""
    clean = str(role_arn or "").strip()
    if not CROSS_ACCOUNT_ROLE_ARN_RE.fullmatch(clean):
        raise ValueError(
            "Role ARN must match arn:aws:iam::<12-digit-account-id>:role/AwsWarriorGraderRole..."
        )
    return clean


_EXTERNAL_ID_SECRET_CACHE: Dict[str, str] = {}


def reject_host_grader_account(account_id: str) -> None:
    """Block targeting the host grader AWS account (Account A) as a student sandbox."""
    clean_acct = str(account_id or "").strip()
    grader_acct = os.getenv("GRADER_ACCOUNT_ID", "").strip()
    if grader_acct and clean_acct and clean_acct == grader_acct:
        raise ValueError(
            "Cannot target the host grader AWS account. Connect a separate student sandbox account."
        )


def _resolve_external_id_secret(explicit_secret: Optional[str] = None) -> str:
    if explicit_secret:
        return explicit_secret
    env_secret = os.getenv("EXTERNAL_ID_SECRET", "").strip()
    if env_secret:
        return env_secret
    secret_arn = os.getenv("EXTERNAL_ID_SECRET_ARN", "").strip()
    if secret_arn:
        cached = _EXTERNAL_ID_SECRET_CACHE.get(secret_arn)
        if cached:
            return cached
        sm = boto3.client("secretsmanager")
        resp = sm.get_secret_value(SecretId=secret_arn)
        val = str(resp.get("SecretString") or "").strip()
        if not val:
            raise RuntimeError("EXTERNAL_ID_SECRET_ARN resolved to an empty secret")
        _EXTERNAL_ID_SECRET_CACHE[secret_arn] = val
        return val
    return f"{os.getenv('AWS_ACCOUNT_TABLE', 'AwsAccountTable')}:{os.getenv('GRADER_ACCOUNT_ID', 'aws-warrior')}"


def derive_student_external_id(email: str, *, secret: Optional[str] = None) -> str:
    """Derive a stable, non-guessable per-student STS ExternalId for confused-deputy protection."""
    clean_email = str(email or "").strip().lower()
    key = _resolve_external_id_secret(secret)
    digest = hmac.new(key.encode("utf-8"), clean_email.encode("utf-8"), hashlib.sha256).hexdigest()[:24]
    return f"awswarrior-{digest}"


def infer_auth_mode(item: Optional[Dict[str, Any]]) -> str:
    """Infer auth mode from an AwsAccountTable row with 100% backward compatibility."""
    if not isinstance(item, dict):
        return AUTH_MODE_STS_TEMP
    explicit = str(item.get("AuthMode") or "").strip().lower()
    if explicit in VALID_AUTH_MODES:
        return explicit
    if str(item.get("RoleArn") or "").strip():
        return AUTH_MODE_CROSS_ACCOUNT_ROLE
    access_key = str(item.get("AccessKeyId") or "").strip()
    session_token = str(item.get("SessionToken") or "").strip()
    if access_key.startswith("AKIA") and not session_token:
        return AUTH_MODE_IAM_KEY
    return AUTH_MODE_STS_TEMP


@dataclass(frozen=True)
class StudentAwsCredentials:
    email: str
    account_id: str
    access_key_id: str
    secret_access_key: str
    session_token: str
    region: str = "us-east-1"
    auth_mode: str = AUTH_MODE_STS_TEMP
    caller_arn: str = ""
    custom_lab_role_arn: str = ""

    @property
    def lab_role_arn(self) -> str:
        if self.custom_lab_role_arn:
            return self.custom_lab_role_arn
        return f"arn:aws:iam::{self.account_id}:role/LabRole"


def assume_student_role_credentials(
    *,
    email: str,
    role_arn: str,
    external_id: str,
    region: str = "us-east-1",
    account_id: str = "",
    lab_role_arn: str = "",
    sts_client: Optional[Any] = None,
) -> StudentAwsCredentials:
    """Assume a student's cross-account IAM role (max 1h due to role chaining) using Account A's Lambda role."""
    clean_role = validate_cross_account_role_arn(role_arn)
    role_acct = CROSS_ACCOUNT_ROLE_ARN_RE.fullmatch(clean_role).group(1)  # type: ignore[union-attr]
    reject_host_grader_account(role_acct)
    if account_id:
        reject_host_grader_account(account_id)
    clean_ext = str(external_id or "").strip() or derive_student_external_id(email)
    session_slug = re.sub(r"[^A-Za-z0-9_=,.@-]", "-", str(email or "student"))[:48] or "student"
    sts = sts_client or boto3.client("sts", region_name=region)
    try:
        resp = sts.assume_role(
            RoleArn=clean_role,
            RoleSessionName=f"awswarrior-{session_slug}"[:64],
            ExternalId=clean_ext,
            DurationSeconds=3600,
        )
    except ClientError as exc:
        code = str(exc.response.get("Error", {}).get("Code", ""))
        raise ExpiredAwsSessionError(
            f"Unable to assume cross-account IAM role '{clean_role}' ({code}). "
            "Verify the CloudFormation stack is deployed in your AWS account with the matching ExternalId."
        ) from exc

    raw_creds = resp.get("Credentials") or {}
    ak = str(raw_creds.get("AccessKeyId") or "").strip()
    sk = str(raw_creds.get("SecretAccessKey") or "").strip()
    st = str(raw_creds.get("SessionToken") or "").strip()
    assumed_arn = str((resp.get("AssumedRoleUser") or {}).get("Arn") or clean_role)
    if not ak or not sk or not st:
        raise ExpiredAwsSessionError(
            f"STS AssumeRole returned incomplete credentials for '{clean_role}'."
        )
    return StudentAwsCredentials(
        email=email,
        account_id=account_id or role_acct,
        access_key_id=ak,
        secret_access_key=sk,
        session_token=st,
        region=region,
        auth_mode=AUTH_MODE_CROSS_ACCOUNT_ROLE,
        caller_arn=assumed_arn,
        custom_lab_role_arn=str(lab_role_arn or "").strip(),
    )


def check_pack_environment_compatibility(
    creds: StudentAwsCredentials,
    target_environment: str,
) -> None:
    """Enforce pack targetEnvironment compatibility without breaking legacy AWS Academy packs."""
    env = str(target_environment or "aws_academy").strip().lower()
    if env == "aws_free_plan" and is_aws_academy_caller_arn(creds.caller_arn):
        raise IncompatibleAwsEnvironmentError(
            "This lab pack targets an AWS Free Plan / full AWS account (aws_free_plan) and requires IAM/services "
            "that are restricted in AWS Academy Learner Lab. Connect an AWS Free Plan account via Cross-Account Role "
            "or IAM Key in Account Settings, or select an AWS Academy lab pack."
        )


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
                "Your AWS session credentials are expired or invalid. "
                "Please update your credentials in Account Settings and retry."
            ) from exc
        raise
    resolved_account = str(identity.get("Account") or creds.account_id)
    reject_host_grader_account(resolved_account)
    resolved_arn = str(identity.get("Arn") or creds.caller_arn or "")
    return StudentAwsCredentials(
        email=creds.email,
        account_id=resolved_account,
        access_key_id=creds.access_key_id,
        secret_access_key=creds.secret_access_key,
        session_token=creds.session_token,
        region=creds.region,
        auth_mode=creds.auth_mode,
        caller_arn=resolved_arn,
        custom_lab_role_arn=creds.custom_lab_role_arn,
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
