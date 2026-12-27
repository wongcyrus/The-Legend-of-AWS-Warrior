"""Non-blocking CloudFormation stack helpers for durable async setup and fire-and-forget cleanup."""
from __future__ import annotations

import logging
from pathlib import Path
import re
from typing import Any, Dict, Iterable, List, Optional

import boto3
from botocore.exceptions import ClientError
import cfnlint.decode.cfn_yaml
from jinja2.sandbox import SandboxedEnvironment

from common.aws_credentials import StudentAwsCredentials
from common.fault_injection import maybe_inject_fault

logger = logging.getLogger(__name__)

_THROTTLE_ERROR_CODES = frozenset(
    {
        "Throttling",
        "ThrottlingException",
        "RequestLimitExceeded",
        "TooManyRequestsException",
    }
)

_CFN_TAG_SPACING_RE = re.compile(r":!(Ref|GetAtt|Sub|Join|If|Select|Split|Base64)\b")

IN_PROGRESS_STATUSES = {
    "CREATE_IN_PROGRESS",
    "DELETE_IN_PROGRESS",
    "UPDATE_IN_PROGRESS",
    "ROLLBACK_IN_PROGRESS",
    "UPDATE_ROLLBACK_IN_PROGRESS",
    "UPDATE_COMPLETE_CLEANUP_IN_PROGRESS",
    "UPDATE_ROLLBACK_COMPLETE_CLEANUP_IN_PROGRESS",
    "REVIEW_IN_PROGRESS",
}

FAILURE_STATUSES = {
    "CREATE_FAILED",
    "ROLLBACK_IN_PROGRESS",
    "ROLLBACK_COMPLETE",
    "ROLLBACK_FAILED",
    "DELETE_FAILED",
    "UPDATE_FAILED",
    "UPDATE_ROLLBACK_COMPLETE",
    "UPDATE_ROLLBACK_FAILED",
}

ROLLBACK_DEAD_STATUSES = {
    "ROLLBACK_COMPLETE",
    "ROLLBACK_FAILED",
    "CREATE_FAILED",
}


def format_elapsed(seconds: float) -> str:
    total = max(0, int(seconds))
    mins, secs = divmod(total, 60)
    return f"{mins}:{secs:02d}"


def cfn_console_url(region: str) -> str:
    safe_region = (region or "us-east-1").strip() or "us-east-1"
    return f"https://{safe_region}.console.aws.amazon.com/cloudformation/home?region={safe_region}#/stacks"


def adaptive_poll_interval_seconds(poll_index: int) -> int:
    """Short polls early (fast stacks finish quickly), longer polls for slow RDS/VPC stacks."""
    if poll_index <= 3:
        return 10
    if poll_index <= 12:
        return 20
    return 30


def create_student_cfn_client(creds: StudentAwsCredentials) -> Any:
    session = boto3.Session(
        aws_access_key_id=creds.access_key_id,
        aws_secret_access_key=creds.secret_access_key,
        aws_session_token=creds.session_token or None,
        region_name=creds.region,
    )
    return session.client("cloudformation", region_name=creds.region)


def render_setup_cfn(task_dir: Path, session_data: Dict[str, Any]) -> Optional[str]:
    """Render setup.cfn.yaml if it exists and defines at least one resource; else None."""
    setup_path = task_dir / "setup.cfn.yaml"
    if not setup_path.exists():
        return None
    raw = setup_path.read_text(encoding="utf-8")
    if not raw.strip():
        return None
    rendered = SandboxedEnvironment().from_string(raw).render(**session_data)
    rendered = _CFN_TAG_SPACING_RE.sub(r": !\1", rendered)
    try:
        parsed = cfnlint.decode.cfn_yaml.loads(rendered)
    except Exception:
        return rendered
    if not isinstance(parsed, dict):
        return None
    resources = parsed.get("Resources")
    if not isinstance(resources, dict) or len(resources) == 0:
        return None
    return rendered


def _matching_parameters(template_body: str, parameters: Dict[str, str]) -> List[Dict[str, str]]:
    try:
        parsed = cfnlint.decode.cfn_yaml.loads(template_body)
    except Exception:
        return []
    if not isinstance(parsed, dict) or not isinstance(parsed.get("Parameters"), dict):
        return []
    declared = parsed["Parameters"]
    return [
        {"ParameterKey": k, "ParameterValue": str(v)}
        for k, v in parameters.items()
        if k in declared and str(v) != ""
    ]


def describe_stack_status(cfn_client: Any, stack_name: str) -> Optional[str]:
    """Return StackStatus for stack_name, or None if the stack does not exist."""
    if not stack_name:
        return None
    try:
        resp = cfn_client.describe_stacks(StackName=stack_name)
    except ClientError as exc:
        msg = str(exc.response.get("Error", {}).get("Message", "") or exc)
        if "does not exist" in msg.lower():
            return None
        raise
    stacks = resp.get("Stacks") or []
    if not stacks:
        return None
    return str(stacks[0].get("StackStatus") or "")


def describe_latest_event(cfn_client: Any, stack_name: str) -> Optional[Dict[str, str]]:
    """Return the most recent CloudFormation stack event summary, if available."""
    if not stack_name:
        return None
    try:
        resp = cfn_client.describe_stack_events(StackName=stack_name)
    except Exception:
        return None
    events = resp.get("StackEvents") or []
    if not events:
        return None
    ev = events[0]
    return {
        "resource_type": str(ev.get("ResourceType") or ""),
        "logical_id": str(ev.get("LogicalResourceId") or ""),
        "status": str(ev.get("ResourceStatus") or ""),
        "reason": str(ev.get("ResourceStatusReason") or ""),
    }


def collect_stack_failure_summary(
    cfn_client: Any,
    stack_name: str,
    *,
    max_events: int = 3,
) -> str:
    """Return raw CloudFormation failure event lines so students can debug directly."""
    if not stack_name:
        return ""
    try:
        resp = cfn_client.describe_stack_events(StackName=stack_name)
    except Exception:
        return ""
    events = resp.get("StackEvents") or []
    lines: List[str] = []
    seen = set()
    for ev in events:
        status = str(ev.get("ResourceStatus") or "")
        if not status.endswith("_FAILED"):
            continue
        reason = str(ev.get("ResourceStatusReason") or "").strip()
        if "cancelled" in reason.lower():
            continue
        rtype = str(ev.get("ResourceType") or "")
        lid = str(ev.get("LogicalResourceId") or "")
        key = (rtype, lid, status, reason)
        if key in seen:
            continue
        seen.add(key)
        detail = f"{rtype} {lid} ({status})"
        if reason:
            detail += f": {reason}"
        lines.append(detail)
        if len(lines) >= max_events:
            break
    return " | ".join(lines)


def start_setup_stack_async(
    creds: StudentAwsCredentials,
    *,
    task_dir: Path,
    session_data: Dict[str, Any],
    cfn_client: Any = None,
) -> Dict[str, Any]:
    """Kick off setup.cfn.yaml non-blockingly (<1s) for durable context.wait() polling."""
    if not (task_dir / "setup.cfn.yaml").exists():
        return {"state": "NO_TEMPLATE"}

    template_body = render_setup_cfn(task_dir, session_data)
    if not template_body:
        return {"state": "NO_RESOURCES"}

    stack_name = str(session_data.get("stack_name") or "").strip()
    if not stack_name:
        return {"state": "NO_TEMPLATE"}

    client = cfn_client or create_student_cfn_client(creds)
    console = cfn_console_url(creds.region)
    status = describe_stack_status(client, stack_name)

    if status == "CREATE_COMPLETE":
        return {"state": "CREATE_COMPLETE", "stack_name": stack_name}

    if status == "DELETE_FAILED":
        raw = collect_stack_failure_summary(client, stack_name)
        detail = f" ({raw})" if raw else ""
        return {
            "state": "FAILED",
            "stack_name": stack_name,
            "stack_status": status,
            "message": (
                f"Stack '{stack_name}' is in DELETE_FAILED{detail}. "
                f"Debug in CloudFormation Console ({console}) or click Reset Task to use a fresh stack name."
            ),
        }

    if status in ROLLBACK_DEAD_STATUSES:
        try:
            client.delete_stack(StackName=stack_name)
        except Exception as exc:
            return {
                "state": "FAILED",
                "stack_name": stack_name,
                "stack_status": status,
                "message": (
                    f"Previous stack '{stack_name}' is {status} and delete_stack failed: {exc}. "
                    f"Check CloudFormation Console ({console}) or click Reset Task."
                ),
            }
        return {
            "state": "DELETING_PREVIOUS",
            "stack_name": stack_name,
            "stack_status": "DELETE_IN_PROGRESS",
            "message": f"Previous stack '{stack_name}' was {status}. Deleting it before recreating...",
        }

    if status in IN_PROGRESS_STATUSES:
        wait_state = "DELETING_PREVIOUS" if status == "DELETE_IN_PROGRESS" else "CREATE_IN_PROGRESS"
        return {
            "state": wait_state,
            "stack_name": stack_name,
            "stack_status": status,
            "message": f"Stack '{stack_name}' is already {status} in AWS CloudFormation. Waiting...",
        }

    # Stack does not exist (or DELETE_COMPLETE) -> fire CreateStack asynchronously!
    kwargs: Dict[str, Any] = {"StackName": stack_name, "TemplateBody": template_body}
    params = _matching_parameters(
        template_body,
        {
            "LabRoleArn": str(session_data.get("lab_role_arn") or creds.lab_role_arn or ""),
            "LabInstanceProfileName": "LabInstanceProfile",
        },
    )
    if params:
        kwargs["Parameters"] = params

    try:
        client.create_stack(**kwargs)
    except ClientError as exc:
        return {
            "state": "FAILED",
            "stack_name": stack_name,
            "stack_status": "CREATE_FAILED",
            "message": f"CreateStack failed for '{stack_name}': {exc}. Check CloudFormation Console ({console}).",
        }

    return {
        "state": "CREATE_IN_PROGRESS",
        "stack_name": stack_name,
        "stack_status": "CREATE_IN_PROGRESS",
        "message": (
            f"Started CloudFormation stack '{stack_name}' (CREATE_IN_PROGRESS). "
            f"Deployments typically take 1-3 minutes; progress updates will stream automatically."
        ),
    }


def poll_setup_stack_once(
    creds: StudentAwsCredentials,
    stack_name: str,
    *,
    cfn_client: Any = None,
) -> Dict[str, Any]:
    """Perform a single fast (~0.3s) poll of CloudFormation stack status and latest event."""
    client = cfn_client or create_student_cfn_client(creds)
    try:
        if maybe_inject_fault("cfn_throttled", once_key=f"poll:{stack_name}"):
            raise ClientError(
                {"Error": {"Code": "Throttling", "Message": "Rate exceeded (injected fault)"}},
                "DescribeStacks",
            )
        status = describe_stack_status(client, stack_name)
    except ClientError as exc:
        code = str(exc.response.get("Error", {}).get("Code") or "")
        msg = str(exc.response.get("Error", {}).get("Message") or exc)
        if code in _THROTTLE_ERROR_CODES or "rate exceeded" in msg.lower() or "throttl" in msg.lower():
            logger.warning("CloudFormation describe_stacks throttled for %s: %s", stack_name, msg)
            return {
                "status": "THROTTLED",
                "event_summary": "CloudFormation API rate limited; retrying on next poll...",
                "failure_summary": "",
            }
        raise
    if not status or status == "DELETE_COMPLETE":
        return {"status": "ABSENT", "event_summary": "", "failure_summary": ""}

    ev = describe_latest_event(client, stack_name)
    ev_summary = ""
    if ev and ev["logical_id"]:
        ev_summary = f"{ev['resource_type']} {ev['logical_id']} ({ev['status']})"

    failure_summary = ""
    if status in FAILURE_STATUSES:
        failure_summary = collect_stack_failure_summary(client, stack_name)

    return {
        "status": status,
        "event_summary": ev_summary,
        "failure_summary": failure_summary,
    }


def fire_delete_stacks_async(
    creds: StudentAwsCredentials,
    stack_names: Iterable[str],
    *,
    cfn_client: Any = None,
) -> Dict[str, Any]:
    """Trigger CloudFormation DeleteStack asynchronously (<1s total) without blocking Lambda."""
    names = []
    for raw in stack_names:
        clean = str(raw or "").strip()
        if clean and clean not in names:
            names.append(clean)
    if not names:
        return {"ok": True, "initiated": [], "note": ""}

    client = cfn_client or create_student_cfn_client(creds)
    console = cfn_console_url(creds.region)
    initiated: List[str] = []
    failure_notes: List[str] = []

    for stack_name in names:
        try:
            status = describe_stack_status(client, stack_name)
        except Exception as exc:
            failure_notes.append(f"Could not inspect stack '{stack_name}': {exc}.")
            continue

        if not status or status == "DELETE_COMPLETE":
            continue

        if status == "DELETE_FAILED":
            raw = collect_stack_failure_summary(client, stack_name)
            detail = f" ({raw})" if raw else ""
            failure_notes.append(
                f"Stack '{stack_name}' is DELETE_FAILED{detail}. Debug in CloudFormation Console: {console}"
            )
            continue

        if status == "DELETE_IN_PROGRESS":
            initiated.append(stack_name)
            continue

        try:
            client.delete_stack(StackName=stack_name)
            initiated.append(stack_name)
        except ClientError as exc:
            msg = str(exc.response.get("Error", {}).get("Message", "") or exc)
            if "does not exist" not in msg.lower():
                failure_notes.append(
                    f"DeleteStack failed for '{stack_name}': {msg}. Check CloudFormation Console: {console}"
                )
        except Exception as exc:
            failure_notes.append(f"DeleteStack failed for '{stack_name}': {exc}.")

    notes: List[str] = []
    if initiated:
        notes.append(
            f"CloudFormation is deleting temporary stack(s) ({', '.join(initiated)}) in the background."
        )
    notes.extend(failure_notes)
    return {
        "ok": len(failure_notes) == 0,
        "initiated": initiated,
        "note": " ".join(notes).strip(),
    }
