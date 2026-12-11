"""Deterministic Jinja2 session variable renderer for stateful AWS tasks."""
import base64
import json
import os
import random
import re
from typing import Any, Dict, Optional

from jinja2 import Environment
from names_generator import generate_name


def sanitize_stack_name(name: str, fallback_suffix: str) -> str:
    """Normalize a CloudFormation stack name to satisfy AWS naming rules."""
    cleaned = re.sub(r"[^a-zA-Z0-9-]+", "-", name).strip("-")
    if not cleaned or not cleaned[0].isalpha():
        cleaned = f"aws-game-{cleaned or fallback_suffix}"
    return cleaned[:128]


def _make_helpers(
    *,
    student_id: str,
    account_id: str,
    region: str,
    lab_role_arn: str,
    game: str = "",
    task_id: str = "",
    attempt: int = 1,
) -> Dict[str, Any]:
    base_seed = f"{student_id}:{account_id}:{game}:{task_id}"
    seed_str = base_seed if attempt <= 1 else f"{base_seed}:r{attempt}"
    rng = random.Random(seed_str)

    def _random_name() -> str:
        raw = generate_name(
            style="hyphen",
            seed=rng.randint(1, 2_000_000_000),
        ).lower().replace("_", "-")
        return f"{raw}-{rng.randint(100, 999)}"

    def _random_number(from_val: int, to_val: int) -> int:
        return rng.randint(int(from_val), int(to_val))

    def _student_id() -> str:
        return student_id

    def _base64_encode(value: Any) -> str:
        return base64.b64encode(str(value).encode("utf-8")).decode("ascii")

    return {
        "random_name": _random_name,
        "random_number": _random_number,
        "student_id": _student_id,
        "base64_encode": _base64_encode,
        "account_id": account_id,
        "aws_region": region,
        "lab_role_arn": lab_role_arn,
    }


def generate_session(
    email: str,
    game: str,
    task_id: str,
    *,
    account_id: str = "123456789012",
    region: str = "us-east-1",
    lab_role_arn: Optional[str] = None,
    test_base_path: Optional[str] = None,
    attempt: int = 1,
) -> Dict[str, str]:
    """Render session.json templates once per task attempt for cross-phase persistence."""
    from common.pytest_runner import get_test_base_path

    base_path = test_base_path or get_test_base_path(game)
    student_id = re.sub(r"[^a-zA-Z0-9_-]+", "", email.split("@")[0].lower()) or "std01"
    resolved_role = lab_role_arn or f"arn:aws:iam::{account_id}:role/LabRole"

    raw_session: Dict[str, Any] = {}
    for candidate in (
        os.path.join(base_path, game, "session.json"),
        os.path.join(base_path, game, task_id, "session.json"),
    ):
        if os.path.exists(candidate):
            with open(candidate, "r", encoding="utf-8") as fh:
                loaded = json.load(fh)
            if isinstance(loaded, dict):
                raw_session.update(loaded)

    env = Environment()
    helpers = _make_helpers(
        student_id=student_id,
        account_id=account_id,
        region=region,
        lab_role_arn=resolved_role,
        game=game,
        task_id=task_id,
        attempt=attempt,
    )

    rendered: Dict[str, str] = {}
    for key, value in raw_session.items():
        if str(key).startswith("$"):
            continue
        if isinstance(value, str):
            rendered[key] = env.from_string(value).render(**helpers)
        else:
            rendered[key] = str(value)

    suffix = f"-r{attempt}" if attempt > 1 else ""
    if "stack_name" not in rendered:
        rendered["stack_name"] = sanitize_stack_name(
            f"aws-game-{student_id}-{task_id}-setup-{helpers['random_number'](100, 999)}{suffix}",
            "setup",
        )
    else:
        base_setup = rendered["stack_name"]
        if suffix and not base_setup.endswith(suffix):
            base_setup = f"{base_setup[:128 - len(suffix)]}{suffix}"
        rendered["stack_name"] = sanitize_stack_name(base_setup, "setup")

    if "answer_stack_name" not in rendered:
        rendered["answer_stack_name"] = sanitize_stack_name(
            f"aws-game-{student_id}-{task_id}-answer-{helpers['random_number'](100, 999)}{suffix}",
            "answer",
        )
    else:
        base_ans = rendered["answer_stack_name"]
        if suffix and not base_ans.endswith(suffix):
            base_ans = f"{base_ans[:128 - len(suffix)]}{suffix}"
        rendered["answer_stack_name"] = sanitize_stack_name(base_ans, "answer")

    rendered.setdefault("account_id", account_id)
    rendered.setdefault("aws_region", region)
    rendered.setdefault("lab_role_arn", resolved_role)
    return rendered
