"""DynamoDB repositories bridging AWS Warrior tables and stateful game tables."""
from datetime import datetime, timezone
from decimal import Decimal
import hashlib
import logging
import os
import time
from typing import Any, Dict, List, Optional
import uuid

import boto3
from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

from common.aws_credentials import (
    AUTH_MODE_CROSS_ACCOUNT_ROLE,
    AUTH_MODE_IAM_KEY,
    AUTH_MODE_STS_TEMP,
    MissingAwsAccountError,
    StudentAwsCredentials,
    assume_student_role_credentials,
    infer_auth_mode,
)
from common.models.task_state import TaskState

logger = logging.getLogger(__name__)

VALID_TARGET_ENVIRONMENTS: tuple[str, ...] = ("aws_academy", "aws_free_plan", "any")
DEFAULT_TARGET_ENVIRONMENT: str = "aws_academy"


def normalize_target_environment(
    value: Optional[str],
    *,
    default: str = DEFAULT_TARGET_ENVIRONMENT,
) -> str:
    """Normalize a lab pack targetEnvironment ('aws_academy' | 'aws_free_plan' | 'any')."""
    raw = str(value or "").strip().lower()
    if not raw:
        return default
    if raw not in VALID_TARGET_ENVIRONMENTS:
        raise ValueError(
            f"targetEnvironment must be one of {', '.join(VALID_TARGET_ENVIRONMENTS)} (got {value!r})"
        )
    return raw


def _to_plain_python(value: Any) -> Any:
    if isinstance(value, Decimal):
        return int(value) if value % 1 == 0 else float(value)
    if isinstance(value, dict):
        return {k: _to_plain_python(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_to_plain_python(v) for v in value]
    return value


_DEFAULT_DYNAMODB_RESOURCE: Any = None


def _default_dynamodb_resource():
    global _DEFAULT_DYNAMODB_RESOURCE
    if _DEFAULT_DYNAMODB_RESOURCE is None:
        _DEFAULT_DYNAMODB_RESOURCE = boto3.resource("dynamodb")
    return _DEFAULT_DYNAMODB_RESOURCE


class AwsAccountRepository:
    """Reads Warrior's AwsAccountTable (PK: User -> Account B temporary credentials)."""

    def __init__(self, table_name: Optional[str] = None, *, dynamodb: Any = None) -> None:
        self.table_name = table_name or os.getenv("AwsAccountTable", "AwsAccountTable")
        self._dynamodb = dynamodb
        self._table = None

    @property
    def table(self):
        if self._table is None:
            ddb = self._dynamodb or _default_dynamodb_resource()
            self._table = ddb.Table(self.table_name)
        return self._table

    def get_credentials(self, email: str) -> StudentAwsCredentials:
        resp = self.table.get_item(Key={"User": email})
        item = resp.get("Item")
        if not item:
            raise MissingAwsAccountError(
                "No AWS account registered. Please submit your AWS credentials or Cross-Account Role ARN in Account Settings first."
            )
        auth_mode = infer_auth_mode(item)
        account_id = str(item.get("AwsAccountNumber", "")).strip()
        region = str(item.get("Region", "")).strip() or "us-east-1"
        caller_arn = str(item.get("CallerArn", "")).strip()
        lab_role_arn = str(item.get("LabRoleArn", "")).strip()

        if auth_mode == AUTH_MODE_CROSS_ACCOUNT_ROLE:
            role_arn = str(item.get("RoleArn", "")).strip()
            external_id = str(item.get("ExternalId", "")).strip()
            if not role_arn:
                raise MissingAwsAccountError(
                    "Incomplete Cross-Account IAM Role configuration. Please update your Role ARN in Account Settings."
                )
            return assume_student_role_credentials(
                email=email,
                role_arn=role_arn,
                external_id=external_id,
                region=region,
                account_id=account_id,
                lab_role_arn=lab_role_arn,
            )

        access_key = str(item.get("AccessKeyId", "")).strip()
        secret_key = str(item.get("SecretAccessKey", "")).strip()
        session_token = str(item.get("SessionToken", "")).strip()
        if not access_key or not secret_key:
            raise MissingAwsAccountError(
                "Incomplete AWS credentials. Please update your credentials in Account Settings."
            )
        return StudentAwsCredentials(
            email=email,
            account_id=account_id,
            access_key_id=access_key,
            secret_access_key=secret_key,
            session_token=session_token,
            region=region,
            auth_mode=auth_mode,
            caller_arn=caller_arn,
            custom_lab_role_arn=lab_role_arn,
        )


class PassedTestRepository:
    """Writes completed stateful tasks into Warrior's PassedTestTable (write-once)."""

    def __init__(self, table_name: Optional[str] = None, *, dynamodb: Any = None) -> None:
        self.table_name = table_name or os.getenv("PassedTestTable", "PassedTestTable")
        self._dynamodb = dynamodb
        self._table = None

    @property
    def table(self):
        if self._table is None:
            ddb = self._dynamodb or _default_dynamodb_resource()
            self._table = ddb.Table(self.table_name)
        return self._table

    def record_pass_once(
        self,
        *,
        email: str,
        test_name: str,
        marks: int,
        log_url: str = "",
        full_marks: Optional[int] = None,
        hint_used: bool = False,
    ) -> None:
        now_stamp = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
        resolved_full_marks = int(full_marks) if full_marks is not None else int(marks)
        try:
            self.table.put_item(
                Item={
                    "User": email,
                    "Test": test_name,
                    "Marks": int(marks),
                    "FullMarks": resolved_full_marks,
                    "HintUsed": bool(hint_used),
                    "Time": now_stamp,
                    "LogUrl": log_url,
                    "JsonResultUrl": log_url,
                    "XmlResultUrl": log_url,
                },
                ConditionExpression="attribute_not_exists(#user) AND attribute_not_exists(#test)",
                ExpressionAttributeNames={"#user": "User", "#test": "Test"},
            )
        except ClientError as exc:
            code = exc.response.get("Error", {}).get("Code", "")
            if code == "ConditionalCheckFailedException":
                return
            raise


class VoiceWalletRewardRepository:
    """Credits server-authoritative Cloud Arts MP into VoicePracticeTable once per passed AWS mission."""

    MAX_BALANCE = 100
    MISSION_MP_REWARD = 20

    def __init__(self, table_name: Optional[str] = None, *, dynamodb: Any = None) -> None:
        self.table_name = table_name if table_name is not None else os.getenv("VOICE_TABLE", "").strip()
        self._dynamodb = dynamodb
        self._table = None

    @property
    def is_configured(self) -> bool:
        return bool(self.table_name)

    @property
    def table(self):
        if self._table is None:
            ddb = self._dynamodb or _default_dynamodb_resource()
            self._table = ddb.Table(self.table_name)
        return self._table

    @staticmethod
    def owner_id(email: str) -> str:
        return hashlib.sha256(email.encode("utf-8")).hexdigest()

    def credit_mission_mp(
        self,
        *,
        email: str,
        game: str,
        task_id: str,
        amount: int = MISSION_MP_REWARD,
    ) -> int:
        """Idempotently credit MP into VoicePracticeTable WALLET once per passed task. Returns credited MP."""
        if not self.is_configured or not email or amount <= 0:
            return 0
        pk = f"PLAYER#{self.owner_id(email)}"
        marker_sk = f"AWS_TASK_REWARD#{game}#{task_id}"
        now_iso = datetime.now(timezone.utc).isoformat()
        marker_item = {
            "PK": pk,
            "SK": marker_sk,
            "game": game,
            "task_id": task_id,
            "reward": int(amount),
            "awardedAt": now_iso,
        }

        # Prefer atomic DynamoDB TransactWriteItems so marker + WALLET never diverge on crash/conflict.
        # Note: boto3.resource("dynamodb").Table.meta.client attaches TransformationInjector,
        # so TransactItems must receive plain Python values (NOT TypeSerializer-wrapped dicts).
        ddb_client = getattr(getattr(self.table, "meta", None), "client", None)
        if ddb_client is not None and hasattr(ddb_client, "transact_write_items"):
            for _ in range(5):
                resp = self.table.get_item(Key={"PK": pk, "SK": "WALLET"})
                before = _to_plain_python(resp.get("Item") or {})
                balance = int(before.get("balance", 0))
                earned = int(before.get("earned", 0))
                spent = int(before.get("spent", 0))
                revision = int(before.get("revision", 0))
                credited = min(int(amount), max(0, self.MAX_BALANCE - balance))
                updated_item = {
                    **before,
                    "PK": pk,
                    "SK": "WALLET",
                    "balance": balance + credited,
                    "max": self.MAX_BALANCE,
                    "earned": earned + credited,
                    "spent": spent,
                    "revision": revision + 1,
                }
                wallet_put: Dict[str, Any] = {
                    "TableName": self.table_name,
                    "Item": updated_item,
                }
                if before:
                    wallet_put["ConditionExpression"] = "revision = :prev"
                    wallet_put["ExpressionAttributeValues"] = {":prev": revision}
                else:
                    wallet_put["ConditionExpression"] = "attribute_not_exists(PK)"
                try:
                    ddb_client.transact_write_items(
                        TransactItems=[
                            {
                                "Put": {
                                    "TableName": self.table_name,
                                    "Item": marker_item,
                                    "ConditionExpression": "attribute_not_exists(PK) AND attribute_not_exists(SK)",
                                }
                            },
                            {"Put": wallet_put},
                        ]
                    )
                    return credited
                except ClientError as exc:
                    if exc.response.get("Error", {}).get("Code") != "TransactionCanceledException":
                        raise
                    reasons = exc.response.get("CancellationReasons") or []
                    if reasons and reasons[0].get("Code") == "ConditionalCheckFailed":
                        return 0
                    continue
            return 0

        # Fallback for unit-test table fakes without meta.client: roll back marker if WALLET write fails.
        try:
            self.table.put_item(
                Item=marker_item,
                ConditionExpression="attribute_not_exists(PK) AND attribute_not_exists(SK)",
            )
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                return 0
            raise

        for _ in range(5):
            resp = self.table.get_item(Key={"PK": pk, "SK": "WALLET"})
            before = _to_plain_python(resp.get("Item") or {})
            balance = int(before.get("balance", 0))
            earned = int(before.get("earned", 0))
            spent = int(before.get("spent", 0))
            revision = int(before.get("revision", 0))
            credited = min(int(amount), max(0, self.MAX_BALANCE - balance))
            updated_item = {
                **before,
                "PK": pk,
                "SK": "WALLET",
                "balance": balance + credited,
                "max": self.MAX_BALANCE,
                "earned": earned + credited,
                "spent": spent,
                "revision": revision + 1,
            }
            try:
                if before:
                    self.table.put_item(
                        Item=updated_item,
                        ConditionExpression="revision = :prev",
                        ExpressionAttributeValues={":prev": revision},
                    )
                else:
                    self.table.put_item(
                        Item=updated_item,
                        ConditionExpression="attribute_not_exists(PK)",
                    )
                return credited
            except ClientError as exc:
                if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                    continue
                try:
                    self.table.delete_item(Key={"PK": pk, "SK": marker_sk})
                except Exception:
                    pass
                raise
        try:
            self.table.delete_item(Key={"PK": pk, "SK": marker_sk})
        except Exception:
            pass
        return 0


class FailedTestRepository:
    """Records latest stateful phase failures into Warrior's FailedTestTable."""

    def __init__(self, table_name: Optional[str] = None, *, dynamodb: Any = None) -> None:
        self.table_name = table_name or os.getenv("FailedTestTable", "FailedTestTable")
        self._dynamodb = dynamodb
        self._table = None

    @property
    def table(self):
        if self._table is None:
            ddb = self._dynamodb or _default_dynamodb_resource()
            self._table = ddb.Table(self.table_name)
        return self._table

    def record_failure(self, *, email: str, test_name: str, log_url: str = "") -> None:
        now_stamp = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
        self.table.put_item(
            Item={
                "User": email,
                "TestTime": now_stamp,
                "Test": test_name,
                "Time": now_stamp,
                "LogUrl": log_url,
                "JsonResultUrl": log_url,
                "XmlResultUrl": log_url,
            }
        )


class TaskStateRepository:
    """Stores stateful task progress per student and game."""

    def __init__(self, table_name: Optional[str] = None, *, dynamodb: Any = None) -> None:
        self.table_name = table_name or os.getenv("TaskStateTable", "TaskStateTable")
        self._dynamodb = dynamodb
        self._table = None

    @property
    def table(self):
        if self._table is None:
            ddb = self._dynamodb or _default_dynamodb_resource()
            self._table = ddb.Table(self.table_name)
        return self._table

    def get(self, email: str, game: str, task_id: str) -> Optional[TaskState]:
        resp = self.table.get_item(Key={"email": email, "gameTask": f"{game}#{task_id}"})
        item = resp.get("Item")
        if not item:
            return None
        return TaskState.from_dict(_to_plain_python(item))

    def save(self, state: TaskState) -> None:
        state.updated_at = datetime.now(timezone.utc).isoformat()
        self.table.put_item(Item=state.to_dict())

    def delete(self, email: str, game: str, task_id: str) -> None:
        self.table.delete_item(Key={"email": email, "gameTask": f"{game}#{task_id}"})

    def list_by_game(self, email: str, game: str) -> List[TaskState]:
        states: List[TaskState] = []
        kwargs: Dict[str, Any] = {
            "KeyConditionExpression": Key("email").eq(email) & Key("gameTask").begins_with(f"{game}#")
        }
        while True:
            resp = self.table.query(**kwargs)
            for item in resp.get("Items", []):
                states.append(TaskState.from_dict(_to_plain_python(item)))
            last_key = resp.get("LastEvaluatedKey")
            if not last_key:
                break
            kwargs["ExclusiveStartKey"] = last_key
        return states

    @staticmethod
    def hint_used_sk(game: str, task_id: str) -> str:
        return f"HINT_USED#{game}#{task_id}"

    def mark_hint_used(
        self,
        email: str,
        game: str,
        task_id: str,
        unlocked_at: Optional[str] = None,
    ) -> str:
        ts = unlocked_at or datetime.now(timezone.utc).isoformat()
        try:
            self.table.put_item(
                Item={
                    "email": email,
                    "gameTask": self.hint_used_sk(game, task_id),
                    "record_type": "HINT_USED",
                    "game": game,
                    "task_id": task_id,
                    "unlocked_at": ts,
                },
                ConditionExpression="attribute_not_exists(gameTask)",
            )
            return ts
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                return self.get_hint_used_at(email, game, task_id) or ts
            raise

    def set_detailed_instruction_unlocked(
        self,
        email: str,
        game: str,
        task_id: str,
        unlocked_at: str,
    ) -> bool:
        """Atomically flip detailed_instruction_unlocked on an IN_PROGRESS TaskState without clobbering phases."""
        now_iso = datetime.now(timezone.utc).isoformat()
        if hasattr(self.table, "update_item"):
            try:
                self.table.update_item(
                    Key={"email": email, "gameTask": f"{game}#{task_id}"},
                    UpdateExpression=(
                        "SET detailed_instruction_unlocked = :true, "
                        "detailed_instruction_unlocked_at = if_not_exists(detailed_instruction_unlocked_at, :ts), "
                        "updated_at = :now"
                    ),
                    ConditionExpression="attribute_exists(email) AND #st = :in_progress",
                    ExpressionAttributeNames={"#st": "status"},
                    ExpressionAttributeValues={
                        ":true": True,
                        ":ts": unlocked_at,
                        ":now": now_iso,
                        ":in_progress": "in_progress",
                    },
                )
                return True
            except ClientError as exc:
                if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                    return False
                raise
        existing = self.get(email, game, task_id)
        if not existing or existing.status.value != "in_progress":
            return False
        existing.detailed_instruction_unlocked = True
        if not existing.detailed_instruction_unlocked_at:
            existing.detailed_instruction_unlocked_at = unlocked_at
        self.save(existing)
        return True

    def get_hint_used_at(self, email: str, game: str, task_id: str) -> Optional[str]:
        resp = self.table.get_item(
            Key={"email": email, "gameTask": self.hint_used_sk(game, task_id)}
        )
        item = resp.get("Item")
        if not item:
            return None
        return str(item.get("unlocked_at") or "") or datetime.now(timezone.utc).isoformat()

    def list_hint_used(self, email: str, game: Optional[str] = None) -> List[Dict[str, Any]]:
        prefix = f"HINT_USED#{game}#" if game else "HINT_USED#"
        records: List[Dict[str, Any]] = []
        kwargs: Dict[str, Any] = {
            "KeyConditionExpression": Key("email").eq(email) & Key("gameTask").begins_with(prefix)
        }
        while True:
            resp = self.table.query(**kwargs)
            for item in resp.get("Items", []):
                records.append(_to_plain_python(item))
            last_key = resp.get("LastEvaluatedKey")
            if not last_key:
                break
            kwargs["ExclusiveStartKey"] = last_key
        return records

    def delete_hint_used(self, email: str, game: str, task_id: str) -> bool:
        """Instructor-only removal of a sticky HINT_USED# record and matching TaskState flag."""
        sk = self.hint_used_sk(game, task_id)
        existed = bool((self.table.get_item(Key={"email": email, "gameTask": sk}) or {}).get("Item"))
        self.table.delete_item(Key={"email": email, "gameTask": sk})
        state = self.get(email, game, task_id)
        if state and state.detailed_instruction_unlocked:
            state.detailed_instruction_unlocked = False
            state.detailed_instruction_unlocked_at = None
            self.save(state)
        return existed


class GameSourceRepository:
    """Maps game -> S3 source zip URI."""

    def __init__(self, table_name: Optional[str] = None, *, dynamodb: Any = None) -> None:
        self.table_name = table_name or os.getenv("GameSourceTable", "GameSourceTable")
        self._dynamodb = dynamodb
        self._table = None

    @property
    def table(self):
        if self._table is None:
            ddb = self._dynamodb or _default_dynamodb_resource()
            self._table = ddb.Table(self.table_name)
        return self._table

    def get(self, game: str) -> Optional[str]:
        config_table = os.getenv("GraderConfigTable", "").strip()
        if config_table:
            try:
                cfg_repo = GraderConfigRepository(table_name=config_table, dynamodb=self._dynamodb)
                src = cfg_repo.get_source(game)
                if src and src.get("source"):
                    return str(src["source"])
            except Exception as exc:
                logger.warning("GraderConfigTable lookup failed for %s: %s", game, exc)
        resp = self.table.get_item(Key={"game": game})
        item = resp.get("Item")
        return str(item["source"]) if item and item.get("source") else None

    def save(self, game: str, source: str) -> None:
        self.table.put_item(
            Item={
                "game": game,
                "source": source,
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }
        )


class RequestThrottleRepository:
    """Short-lived cooldown guard for WebSocket actions."""

    def __init__(self, table_name: Optional[str] = None, *, dynamodb: Any = None) -> None:
        self.table_name = table_name or os.getenv("WebSocketThrottleTable", "WebSocketThrottleTable")
        self._dynamodb = dynamodb
        self._table = None

    @property
    def table(self):
        if self._table is None:
            ddb = self._dynamodb or _default_dynamodb_resource()
            self._table = ddb.Table(self.table_name)
        return self._table

    def claim_request(
        self,
        scope_key: str,
        *,
        email: str,
        channel: str,
        action: str,
        cooldown_seconds: int,
    ) -> bool:
        now = int(time.time())
        expires_at = now + max(int(cooldown_seconds), 1)
        try:
            self.table.put_item(
                Item={
                    "scope_key": scope_key,
                    "email": email,
                    "channel": channel,
                    "action": action,
                    "updated_at": datetime.now(timezone.utc).isoformat(),
                    "expires_at": expires_at,
                },
                ConditionExpression="attribute_not_exists(scope_key) OR expires_at < :now",
                ExpressionAttributeValues={":now": now},
            )
            return True
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                return False
            logger.error("Throttle error for %s: %s", scope_key, exc, exc_info=True)
            return False


class ExecutionGuardRepository:
    """Mutual-exclusion execution leases for mutating WebSocket commands."""

    def __init__(self, table_name: Optional[str] = None, *, dynamodb: Any = None) -> None:
        self.table_name = table_name or os.getenv(
            "WebSocketExecutionGuardTable", "WebSocketExecutionGuardTable"
        )
        self._dynamodb = dynamodb
        self._table = None

    @property
    def table(self):
        if self._table is None:
            ddb = self._dynamodb or _default_dynamodb_resource()
            self._table = ddb.Table(self.table_name)
        return self._table

    def get_active(self, scope_key: str) -> Optional[Dict[str, Any]]:
        if not scope_key:
            return None
        try:
            resp = self.table.get_item(Key={"scope_key": scope_key})
            item = resp.get("Item")
            return _to_plain_python(item) if item else None
        except Exception:
            return None

    def acquire(
        self,
        scope_key: str,
        *,
        email: str,
        channel: str,
        action: str,
        ttl_seconds: int,
        task_id: str = "",
        force_stale_seconds: Optional[int] = None,
        lease_id: str = "",
    ) -> bool:
        now = int(time.time())
        expires_at = now + max(int(ttl_seconds), 1)
        resolved_lease = str(lease_id or uuid.uuid4())
        expr_values: Dict[str, Any] = {":now": now}
        condition = "attribute_not_exists(scope_key) OR expires_at < :now"
        if force_stale_seconds is not None and force_stale_seconds >= 0:
            stale_cutoff = now - int(force_stale_seconds)
            condition += " OR attribute_not_exists(started_epoch) OR started_epoch <= :stale_cutoff"
            expr_values[":stale_cutoff"] = stale_cutoff
        try:
            self.table.put_item(
                Item={
                    "scope_key": scope_key,
                    "email": email,
                    "channel": channel,
                    "action": action,
                    "task_id": task_id,
                    "lease_id": resolved_lease,
                    "status": "IN_PROGRESS",
                    "started_at": datetime.now(timezone.utc).isoformat(),
                    "started_epoch": now,
                    "expires_at": expires_at,
                },
                ConditionExpression=condition,
                ExpressionAttributeValues=expr_values,
            )
            return True
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                return False
            logger.error("Execution guard acquire error for %s: %s", scope_key, exc, exc_info=True)
            return False

    def renew(
        self,
        scope_key: str,
        *,
        ttl_seconds: int,
        lease_id: str = "",
    ) -> bool:
        """Extend expires_at for an active lease without stealing another holder's lock."""
        if not scope_key:
            return False
        expires_at = int(time.time()) + max(int(ttl_seconds), 1)
        try:
            if hasattr(self.table, "update_item"):
                kwargs: Dict[str, Any] = {
                    "Key": {"scope_key": scope_key},
                    "UpdateExpression": "SET expires_at = :exp",
                    "ExpressionAttributeValues": {":exp": expires_at},
                }
                if lease_id:
                    kwargs["ConditionExpression"] = "lease_id = :lid"
                    kwargs["ExpressionAttributeValues"][":lid"] = lease_id
                else:
                    kwargs["ConditionExpression"] = "attribute_exists(scope_key)"
                self.table.update_item(**kwargs)
                return True
            existing = self.get_active(scope_key)
            if not existing:
                return False
            if lease_id and existing.get("lease_id") != lease_id:
                return False
            existing["expires_at"] = expires_at
            self.table.put_item(Item=existing)
            return True
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                return False
            logger.warning("Failed to renew execution guard %s: %s", scope_key, exc)
            return False
        except Exception as exc:
            logger.warning("Failed to renew execution guard %s: %s", scope_key, exc)
            return False

    def release(self, scope_key: str, *, lease_id: str = "") -> None:
        if not scope_key:
            return
        try:
            if lease_id:
                self.table.delete_item(
                    Key={"scope_key": scope_key},
                    ConditionExpression="lease_id = :lid",
                    ExpressionAttributeValues={":lid": lease_id},
                )
            else:
                self.table.delete_item(Key={"scope_key": scope_key})
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                logger.info(
                    "Skipped releasing execution guard %s because lease_id=%s is no longer owner",
                    scope_key,
                    lease_id,
                )
                return
            logger.warning("Failed to release execution guard %s: %s", scope_key, exc)
        except Exception as exc:
            logger.warning("Failed to release execution guard %s: %s", scope_key, exc)


def _parse_iso_utc(raw: Optional[str]) -> Optional[datetime]:
    text = (raw or "").strip()
    if not text:
        return None
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    dt = datetime.fromisoformat(text)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


class GraderConfigRepository:
    """Single-table config store for independent C#/Python toggles and Python source packs.

    PK: kind ('BACKEND' | 'PYTHON_SOURCE')
    SK: id   ('csharp' | 'python' | '<game_id>')
    """

    KIND_BACKEND = "BACKEND"
    KIND_PYTHON_SOURCE = "PYTHON_SOURCE"

    def __init__(self, table_name: Optional[str] = None, *, dynamodb: Any = None) -> None:
        self.table_name = table_name or os.getenv("GraderConfigTable", "")
        self._dynamodb = dynamodb
        self._table = None

    @property
    def is_configured(self) -> bool:
        return bool(self.table_name)

    @property
    def table(self):
        if self._table is None:
            ddb = self._dynamodb or _default_dynamodb_resource()
            self._table = ddb.Table(self.table_name)
        return self._table

    def get_item(self, kind: str, item_id: str) -> Optional[Dict[str, Any]]:
        if not self.table_name:
            return None
        resp = self.table.get_item(Key={"kind": kind, "id": item_id})
        item = resp.get("Item")
        return _to_plain_python(item) if item else None

    def get_backend(self, backend_id: str) -> Optional[Dict[str, Any]]:
        return self.get_item(self.KIND_BACKEND, backend_id)

    def get_source(self, source_id: str) -> Optional[Dict[str, Any]]:
        return self.get_item(self.KIND_PYTHON_SOURCE, source_id)

    def list_by_kind(self, kind: str) -> List[Dict[str, Any]]:
        if not self.table_name:
            return []
        items: List[Dict[str, Any]] = []
        kwargs: Dict[str, Any] = {"KeyConditionExpression": Key("kind").eq(kind)}
        while True:
            resp = self.table.query(**kwargs)
            items.extend(_to_plain_python(i) for i in resp.get("Items", []))
            last_key = resp.get("LastEvaluatedKey")
            if not last_key:
                break
            kwargs["ExclusiveStartKey"] = last_key
        return sorted(items, key=lambda i: (int(i.get("order", 100)), str(i.get("id", ""))))

    def list_backends(self) -> List[Dict[str, Any]]:
        return self.list_by_kind(self.KIND_BACKEND)

    def list_sources(self) -> List[Dict[str, Any]]:
        return self.list_by_kind(self.KIND_PYTHON_SOURCE)

    def set_backend(
        self,
        backend_id: str,
        *,
        enabled: bool,
        label: Optional[str] = None,
        description: Optional[str] = None,
        order: Optional[int] = None,
    ) -> Dict[str, Any]:
        if backend_id not in {"csharp", "python"}:
            raise ValueError("backend_id must be 'csharp' or 'python'")
        existing = self.get_backend(backend_id) or {}
        defaults = {
            "csharp": ("Classic AWS Lab (C# Stateless)", "Instant AWS resource verification tasks", 1),
            "python": ("Stateful CloudFormation Lab (Python)", "Multi-phase setup, solve, check, and auto-cleanup", 2),
        }
        def_label, def_desc, def_order = defaults[backend_id]
        item = {
            "kind": self.KIND_BACKEND,
            "id": backend_id,
            "enabled": bool(enabled),
            "label": label if label is not None else existing.get("label", def_label),
            "description": description if description is not None else existing.get("description", def_desc),
            "order": int(order if order is not None else existing.get("order", def_order)),
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        self.table.put_item(Item=item)
        return item

    def set_source(
        self,
        source_id: str,
        *,
        enabled: Optional[bool] = None,
        source: Optional[str] = None,
        label: Optional[str] = None,
        description: Optional[str] = None,
        order: Optional[int] = None,
        starts_at: Optional[str] = None,
        ends_at: Optional[str] = None,
        allowed_emails: Optional[List[str]] = None,
        target_environment: Optional[str] = None,
    ) -> Dict[str, Any]:
        clean_id = (source_id or "").strip()
        if not clean_id:
            raise ValueError("source_id is required")
        existing = self.get_source(clean_id) or {}
        resolved_source = source if source is not None else existing.get("source", "")
        if not resolved_source:
            raise ValueError(f"source S3 URI is required when creating source '{clean_id}'")

        # Validate ISO timestamps early if provided
        if starts_at is not None and starts_at != "":
            _parse_iso_utc(starts_at)
        if ends_at is not None and ends_at != "":
            _parse_iso_utc(ends_at)

        resolved_target_env = (
            normalize_target_environment(target_environment)
            if target_environment is not None
            else normalize_target_environment(existing.get("targetEnvironment"))
        )

        item: Dict[str, Any] = {
            "kind": self.KIND_PYTHON_SOURCE,
            "id": clean_id,
            "enabled": bool(enabled if enabled is not None else existing.get("enabled", True)),
            "source": str(resolved_source),
            "label": label if label is not None else existing.get("label", clean_id),
            "description": description if description is not None else existing.get("description", ""),
            "order": int(order if order is not None else existing.get("order", 10)),
            "startsAt": starts_at if starts_at is not None else existing.get("startsAt", ""),
            "endsAt": ends_at if ends_at is not None else existing.get("endsAt", ""),
            "targetEnvironment": resolved_target_env,
            "allowedEmails": (
                sorted({e.strip().lower() for e in allowed_emails if e and e.strip()})
                if allowed_emails is not None
                else list(existing.get("allowedEmails", []))
            ),
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        self.table.put_item(Item=item)
        return item

    def is_backend_enabled(self, backend_id: str, *, default: bool = True) -> bool:
        if not self.table_name:
            return default
        item = self.get_backend(backend_id)
        if item is None:
            return default
        return bool(item.get("enabled", default))

    def _evaluate_source_item(
        self,
        source_id: str,
        item: Optional[Dict[str, Any]],
        *,
        email: str = "",
        now: Optional[datetime] = None,
        require_registered: bool = False,
    ) -> tuple[bool, str, Optional[Dict[str, Any]]]:
        if item is None:
            if require_registered:
                return False, f"Lab pack '{source_id}' is not registered.", None
            return True, "", None

        if not bool(item.get("enabled", True)):
            return False, f"Lab pack '{source_id}' is currently disabled.", item

        current = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
        starts_at = _parse_iso_utc(item.get("startsAt"))
        if starts_at and current < starts_at:
            return False, f"Lab pack '{source_id}' is not open yet (starts {starts_at.isoformat()}).", item

        ends_at = _parse_iso_utc(item.get("endsAt"))
        if ends_at and current > ends_at:
            return False, f"Lab pack '{source_id}' has closed (ended {ends_at.isoformat()}).", item

        allowed = [str(e).strip().lower() for e in (item.get("allowedEmails") or []) if str(e).strip()]
        if allowed:
            if not email or email.strip().lower() not in allowed:
                return False, f"Your account is not enabled for lab pack '{source_id}'.", item

        return True, "", item

    def evaluate_source_access(
        self,
        source_id: str,
        *,
        email: str = "",
        now: Optional[datetime] = None,
        require_registered: bool = False,
    ) -> tuple[bool, str, Optional[Dict[str, Any]]]:
        if not self.table_name:
            return True, "", None
        item = self.get_source(source_id)
        return self._evaluate_source_item(
            source_id,
            item,
            email=email,
            now=now,
            require_registered=require_registered,
        )

    def list_available_options(
        self,
        *,
        email: str = "",
        now: Optional[datetime] = None,
        ws_path: str = "/ws",
        fallback_sources: Optional[List[str]] = None,
        preloaded_sources: Optional[List[Dict[str, Any]]] = None,
    ) -> Dict[str, Any]:
        """Build student-safe enabled Python backend & source pack list (never exposes S3 URIs)."""
        backend_rows = {b["id"]: b for b in self.list_backends()}
        python_row = backend_rows.get("python")
        python_enabled = bool(python_row.get("enabled", True)) if python_row is not None else True

        backends: List[Dict[str, Any]] = []
        accessible_sources: List[Dict[str, Any]] = []
        raw_sources = preloaded_sources if preloaded_sources is not None else self.list_sources()
        if raw_sources:
            for src in raw_sources:
                ok, _reason, _item = self._evaluate_source_item(src["id"], src, email=email, now=now)
                if not ok:
                    continue
                accessible_sources.append(
                    {
                        "id": src["id"],
                        "label": src.get("label") or src["id"],
                        "description": src.get("description") or "",
                        "order": int(src.get("order", 10)),
                        "startsAt": src.get("startsAt") or "",
                        "endsAt": src.get("endsAt") or "",
                        "targetEnvironment": normalize_target_environment(src.get("targetEnvironment")),
                    }
                )
        elif fallback_sources:
            for idx, sid in enumerate(fallback_sources):
                accessible_sources.append(
                    {
                        "id": sid,
                        "label": sid,
                        "description": "",
                        "order": 10 + idx,
                        "targetEnvironment": DEFAULT_TARGET_ENVIRONMENT,
                    }
                )

        if python_enabled and accessible_sources:
            backends.append(
                {
                    "id": "python",
                    "label": (python_row or {}).get("label") or "Stateful CloudFormation Lab (Python)",
                    "description": (python_row or {}).get("description")
                    or "Multi-phase setup, solve, check, and auto-cleanup",
                    "order": int((python_row or {}).get("order", 1)),
                    "wsPath": ws_path,
                    "sources": accessible_sources,
                }
            )

        backends.sort(key=lambda b: (int(b.get("order", 100)), b["id"]))
        default_backend = backends[0]["id"] if backends else None
        default_source = accessible_sources[0]["id"] if (python_enabled and accessible_sources) else None
        return {
            "backends": backends,
            "defaultBackend": default_backend,
            "defaultSource": default_source,
        }
