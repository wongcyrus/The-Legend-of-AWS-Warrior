"""Self-contained CloudFormation helpers for the qa_chaos fault-injection pack."""
import os
from pathlib import Path
import re
import time
from typing import Any

import boto3
from botocore.exceptions import ClientError
import cfnlint.decode.cfn_yaml
from jinja2 import Template
import pytest

_CFN_TAG_SPACING_RE = re.compile(r":!(Ref|GetAtt|Sub|Join|If|Select|Split|Base64)\b")
_FAILURE_STATUSES = {
    "CREATE_FAILED",
    "ROLLBACK_IN_PROGRESS",
    "ROLLBACK_COMPLETE",
    "ROLLBACK_FAILED",
    "DELETE_FAILED",
    "UPDATE_FAILED",
    "UPDATE_ROLLBACK_COMPLETE",
    "UPDATE_ROLLBACK_FAILED",
}


def render_cfn_template(task_dir: Path, filename: str, json_input: dict[str, str]) -> str:
    raw = (task_dir / filename).read_text(encoding="utf-8")
    rendered = Template(raw).render(**json_input)
    return _CFN_TAG_SPACING_RE.sub(r": !\1", rendered)


def _has_resources(template_body: str) -> bool:
    try:
        parsed = cfnlint.decode.cfn_yaml.loads(template_body)
    except Exception:
        return True
    if not isinstance(parsed, dict):
        return False
    resources = parsed.get("Resources")
    return isinstance(resources, dict) and len(resources) > 0


def _deploy_stack(
    stack_name: str,
    template_body: str,
    *,
    region: str,
    timeout_seconds: int = 300,
    poll_interval: float = 4.0,
) -> tuple[bool, str]:
    cfn = boto3.client("cloudformation", region_name=region)
    try:
        cfn.create_stack(StackName=stack_name, TemplateBody=template_body)
    except ClientError as exc:
        return False, f"CreateStack failed: {exc}"

    deadline = time.monotonic() + timeout_seconds
    last_status = "CREATE_IN_PROGRESS"
    while time.monotonic() < deadline:
        stacks = cfn.describe_stacks(StackName=stack_name).get("Stacks", [])
        if not stacks:
            return False, f"Stack '{stack_name}' disappeared during creation"
        last_status = str(stacks[0].get("StackStatus", "UNKNOWN"))
        if last_status == "CREATE_COMPLETE":
            return True, f"Stack '{stack_name}' reached CREATE_COMPLETE"
        if last_status in _FAILURE_STATUSES:
            return False, f"Stack '{stack_name}' failed ({last_status})"
        time.sleep(poll_interval)
    return False, f"Timed out waiting for stack '{stack_name}' (last status: {last_status})"


def _delete_stack(
    stack_name: str,
    *,
    region: str,
    timeout_seconds: int = 300,
    poll_interval: float = 4.0,
) -> tuple[bool, str]:
    cfn = boto3.client("cloudformation", region_name=region)
    try:
        cfn.delete_stack(StackName=stack_name)
    except ClientError as exc:
        if "does not exist" in str(exc):
            return True, f"Stack '{stack_name}' already absent"
        return False, f"DeleteStack failed: {exc}"

    deadline = time.monotonic() + timeout_seconds
    while time.monotonic() < deadline:
        try:
            stacks = cfn.describe_stacks(StackName=stack_name).get("Stacks", [])
        except ClientError as exc:
            if "does not exist" in str(exc):
                return True, f"Stack '{stack_name}' deleted"
            return False, f"DescribeStacks failed during delete: {exc}"
        if not stacks or stacks[0].get("StackStatus") == "DELETE_COMPLETE":
            return True, f"Stack '{stack_name}' deleted"
        if stacks[0].get("StackStatus") == "DELETE_FAILED":
            return False, f"Stack '{stack_name}' DELETE_FAILED"
        time.sleep(poll_interval)
    return False, f"Timed out deleting stack '{stack_name}'"


def deploy_setup(json_input: dict[str, str]) -> None:
    task_dir = Path(json_input["task_dir"])
    setup_path = task_dir / "setup.cfn.yaml"
    if not setup_path.exists():
        return
    body = render_cfn_template(task_dir, "setup.cfn.yaml", json_input)
    if not _has_resources(body):
        return
    ok, reason = _deploy_stack(
        json_input["stack_name"],
        body,
        region=json_input.get("aws_region", "us-east-1"),
    )
    assert ok, reason


def wait_setup_ready(json_input: dict[str, str]) -> None:
    task_dir = Path(json_input["task_dir"])
    setup_path = task_dir / "setup.cfn.yaml"
    if not setup_path.exists():
        return
    body = render_cfn_template(task_dir, "setup.cfn.yaml", json_input)
    if not _has_resources(body):
        return
    cfn = boto3.client("cloudformation", region_name=json_input.get("aws_region", "us-east-1"))
    stacks = cfn.describe_stacks(StackName=json_input["stack_name"]).get("Stacks", [])
    assert stacks and stacks[0]["StackStatus"] == "CREATE_COMPLETE"


def deploy_answer(json_input: dict[str, str]) -> None:
    if os.environ.get("SKIP_ANSWER_TESTS") == "True":
        pytest.skip("Skipping answer deployment because SKIP_ANSWER_TESTS=True")
    template_file = os.environ.get("ANSWER_TEMPLATE_FILE", "answer.cfn.yaml").strip() or "answer.cfn.yaml"
    task_dir = Path(json_input["task_dir"])
    body = render_cfn_template(task_dir, template_file, json_input)
    ok, reason = _deploy_stack(
        json_input["answer_stack_name"],
        body,
        region=json_input.get("aws_region", "us-east-1"),
    )
    assert ok, reason


def delete_task_stacks(json_input: dict[str, str]) -> None:
    region = json_input.get("aws_region", "us-east-1")
    errors: list[str] = []
    for key in ("answer_stack_name", "stack_name"):
        stack_name = json_input.get(key)
        if not stack_name:
            continue
        ok, reason = _delete_stack(stack_name, region=region)
        if not ok:
            errors.append(reason)
    assert not errors, "; ".join(errors)
