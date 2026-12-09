"""Pytest fixture harness for the admin-only qa_chaos fault-injection pack."""
import base64
import json
import os
from pathlib import Path
import random
import re

import boto3
from jinja2 import Template
import pytest

_SESSION_CACHE: dict[Path, dict[str, str]] = {}


def _random_name() -> str:
    return f"chaos{random.randint(1000, 9999)}"


def _random_number(min_val: int, max_val: int) -> int:
    return random.randint(int(min_val), int(max_val))


def _student_id() -> str:
    return "adminqa"


def _base64_encode(value: str) -> str:
    return base64.b64encode(str(value).encode("utf-8")).decode("ascii")


def _sanitize_stack_name(name: str, fallback_suffix: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9-]+", "-", name).strip("-")
    if not cleaned or not cleaned[0].isalpha():
        cleaned = f"aws-game-{cleaned or fallback_suffix}"
    return cleaned[:128]


def _build_task_session(task_dir: Path) -> dict[str, str]:
    if task_dir in _SESSION_CACHE:
        return _SESSION_CACHE[task_dir]

    override_path_raw = os.environ.get("AWS_GAME_SESSION_JSON", "").strip()
    if override_path_raw:
        override_path = Path(override_path_raw)
        if override_path.exists():
            override_data = json.loads(override_path.read_text(encoding="utf-8"))
            if isinstance(override_data, dict):
                pre_rendered = {str(k): str(v) for k, v in override_data.items()}
                pre_rendered["task_dir"] = str(task_dir)
                _SESSION_CACHE[task_dir] = pre_rendered
                return pre_rendered

    session_file = task_dir / "session.json"
    raw_session = json.loads(session_file.read_text(encoding="utf-8"))

    session = boto3.Session()
    region = (
        os.environ.get("AWS_REGION")
        or os.environ.get("AWS_DEFAULT_REGION")
        or session.region_name
        or "us-east-1"
    )
    sts = session.client("sts", region_name=region)
    account_id = str(sts.get_caller_identity()["Account"])
    lab_role_arn = (
        os.environ.get("LAB_ROLE_ARN")
        or os.environ.get("AWS_GAME_ROLE_ARN")
        or f"arn:aws:iam::{account_id}:role/LabRole"
    )

    helpers = {
        "random_name": _random_name,
        "random_number": _random_number,
        "student_id": _student_id,
        "base64_encode": _base64_encode,
        "account_id": account_id,
        "aws_region": region,
        "lab_role_arn": lab_role_arn,
    }

    rendered: dict[str, str] = {}
    for key, val in raw_session.items():
        if isinstance(val, str):
            rendered[key] = Template(val).render(**helpers)
        else:
            rendered[key] = str(val)

    rendered["stack_name"] = _sanitize_stack_name(
        rendered.get("stack_name", f"aws-game-{_random_name()}-setup"),
        "setup",
    )
    rendered["answer_stack_name"] = _sanitize_stack_name(
        rendered.get("answer_stack_name", f"aws-game-{_random_name()}-answer"),
        "answer",
    )
    rendered.setdefault("account_id", account_id)
    rendered.setdefault("aws_region", region)
    rendered.setdefault("lab_role_arn", lab_role_arn)
    rendered["task_dir"] = str(task_dir)

    _SESSION_CACHE[task_dir] = rendered
    return rendered


@pytest.fixture
def json_input(request) -> dict[str, str]:
    task_dir = Path(request.fspath).parent
    return _build_task_session(task_dir)
