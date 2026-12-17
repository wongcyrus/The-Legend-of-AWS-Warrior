#!/usr/bin/env python3
"""Package an external AWS game rule repository into a zip and register it in GameSourceBucket/Table."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import re
import sys
import tempfile
from typing import Iterable
import zipfile

import boto3

# Allow standalone execution from anywhere.
_STATEFUL_ROOT = Path(__file__).resolve().parents[1]
if str(_STATEFUL_ROOT) not in sys.path:
    sys.path.insert(0, str(_STATEFUL_ROOT))

from common.database.repositories import (  # noqa: E402
    DEFAULT_TARGET_ENVIRONMENT,
    GameSourceRepository,
    GraderConfigRepository,
    VALID_TARGET_ENVIRONMENTS,
    normalize_target_environment,
)

_EXCLUDED_DIR_NAMES = {
    ".git",
    ".venv",
    ".pytest_cache",
    "__pycache__",
    "reports",
    "unsuccessful",
    "static_tests",
}

_EXCLUDED_FILE_NAMES = {
    ".env",
    "awsTestConfig.json",
    "catalog.json",
    "task_embeddings.json",
    "test_result.txt",
    "no_answer_test_result.txt",
    "wrong_answer_test_result.txt",
}


_REQUIRED_TIMING_KEYS = (
    "setup_seconds_estimate",
    "check_seconds_estimate",
    "check_fail_seconds_estimate",
    "cleanup_seconds_estimate",
)

_GAME_ID_RE = re.compile(r"^[A-Za-z0-9_-]+$")
_DETERMINISTIC_ZIP_DATETIME = (2020, 1, 1, 0, 0, 0)
_DETERMINISTIC_FILE_ATTR = 0o644 << 16


def _validate_game_id(game: str) -> str:
    if not isinstance(game, str) or not _GAME_ID_RE.fullmatch(game):
        raise ValueError(f"Invalid game identifier {game!r}; must match ^[A-Za-z0-9_-]+$")
    return game


def _is_strict_int(value: object) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _is_ignored_task_dir(name: str) -> bool:
    return name.startswith(".") or name.startswith("__") or name == "99_test_template"


def _write_deterministic_zip_entry(zf: zipfile.ZipFile, file_path: Path, arcname: str) -> None:
    info = zipfile.ZipInfo(filename=arcname, date_time=_DETERMINISTIC_ZIP_DATETIME)
    info.compress_type = zipfile.ZIP_DEFLATED
    info.create_system = 3
    info.external_attr = _DETERMINISTIC_FILE_ATTR
    zf.writestr(info, file_path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)


def read_pack_target_environment(source_repo: Path, *, game: str = "game01") -> str:
    """Read optional targetEnvironment from tests/<game>/pack.json or root pack.json (defaults to aws_academy)."""
    _validate_game_id(game)
    for candidate in (source_repo / "tests" / game / "pack.json", source_repo / "pack.json"):
        if not candidate.is_file():
            continue
        try:
            raw = json.loads(candidate.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError) as exc:
            raise ValueError(f"Invalid pack.json at {candidate}: {exc}") from exc
        if not isinstance(raw, dict):
            raise ValueError(f"{candidate} must be a JSON object")
        val = raw.get("targetEnvironment") or raw.get("target_environment")
        if val is not None and str(val).strip():
            return normalize_target_environment(str(val))
    return DEFAULT_TARGET_ENVIRONMENT


def validate_pack_metadata(source_repo: Path, *, game: str = "game01") -> list[str]:
    """Validate every task directory under tests/<game>/ has required files and valid metadata.json."""
    _validate_game_id(game)
    read_pack_target_environment(source_repo, game=game)
    tests_root = source_repo / "tests" / game
    if not tests_root.exists():
        raise FileNotFoundError(f"Missing tests/{game} directory in {source_repo}")

    task_dirs = [
        p
        for p in sorted(tests_root.iterdir(), key=lambda item: item.name)
        if p.is_dir() and not _is_ignored_task_dir(p.name)
    ]
    if not task_dirs:
        raise ValueError(f"No task directories found under {tests_root}")

    failures: list[str] = []
    validated: list[str] = []
    for task_dir in task_dirs:
        task_errors: list[str] = []

        challenge_path = task_dir / "challenge.md"
        if not challenge_path.is_file():
            task_errors.append("missing challenge.md")
        else:
            try:
                if not challenge_path.read_text(encoding="utf-8").strip():
                    task_errors.append("challenge.md must be non-empty")
            except OSError as exc:
                task_errors.append(f"unreadable challenge.md ({exc})")

        instruction_path = task_dir / "instruction.md"
        if instruction_path.is_file():
            try:
                if not instruction_path.read_text(encoding="utf-8").strip():
                    task_errors.append("instruction.md must be non-empty")
            except OSError as exc:
                task_errors.append(f"unreadable instruction.md ({exc})")

        session_path = task_dir / "session.json"
        if session_path.is_file():
            try:
                session_data = json.loads(session_path.read_text(encoding="utf-8"))
                if not isinstance(session_data, dict):
                    task_errors.append("session.json must be a JSON object")
            except (json.JSONDecodeError, OSError) as exc:
                task_errors.append(f"invalid session.json ({exc})")

        meta_path = task_dir / "metadata.json"
        if not meta_path.is_file():
            task_errors.append("missing metadata.json")
        else:
            data = None
            try:
                data = json.loads(meta_path.read_text(encoding="utf-8"))
            except (json.JSONDecodeError, OSError) as exc:
                task_errors.append(f"invalid metadata.json ({exc})")
            if data is not None and not isinstance(data, dict):
                task_errors.append("metadata.json must be a JSON object")
            elif isinstance(data, dict):
                title = data.get("title")
                if not isinstance(title, str) or not title.strip():
                    task_errors.append("title must be a non-empty string")
                difficulty = data.get("difficulty")
                if not isinstance(difficulty, str) or not difficulty.strip():
                    task_errors.append("difficulty must be a non-empty string")
                est_min = data.get("estimated_minutes")
                if not _is_strict_int(est_min) or est_min < 1:
                    task_errors.append("estimated_minutes must be an integer >= 1")
                marks = data.get("marks")
                if not _is_strict_int(marks) or marks < 2 or marks % 2 != 0:
                    task_errors.append("marks must be an even integer >= 2")
                for key in _REQUIRED_TIMING_KEYS:
                    val = data.get(key)
                    if not _is_strict_int(val) or val < 0:
                        task_errors.append(f"{key} must be an integer >= 0")

        if task_errors:
            failures.append(f"{task_dir.name}: {'; '.join(task_errors)}")
        else:
            validated.append(task_dir.name)

    if failures:
        raise ValueError(
            f"Rule pack metadata validation failed for '{game}' ({len(failures)} task(s)):\n- "
            + "\n- ".join(failures)
        )
    return validated


def build_game_source_zip(
    source_repo: Path,
    output_zip: Path,
    *,
    game: str = "game01",
    require_metadata: bool = True,
    target_environment: str | None = None,
) -> Path:
    """Create a clean, deterministic archive containing conftest.py, helper/, and tests/<game>/."""
    _validate_game_id(game)
    resolved_target_env = (
        normalize_target_environment(target_environment)
        if target_environment is not None
        else read_pack_target_environment(source_repo, game=game)
    )
    resolved_repo = source_repo.resolve()
    conftest_path = source_repo / "conftest.py"
    if not conftest_path.exists():
        raise FileNotFoundError(f"Missing conftest.py in {source_repo}")
    tests_root = source_repo / "tests" / game
    if not tests_root.exists():
        raise FileNotFoundError(f"Missing tests/{game} directory in {source_repo}")
    if require_metadata:
        validate_pack_metadata(source_repo, game=game)

    include_roots: Iterable[Path] = [
        conftest_path,
        source_repo / "pack.json",
        source_repo / "helper",
        tests_root,
    ]

    output_zip.parent.mkdir(parents=True, exist_ok=True)
    wrote_game_pack_json = False
    with zipfile.ZipFile(output_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for root_item in include_roots:
            if not root_item.exists():
                continue
            if root_item.is_symlink():
                raise ValueError(f"Refusing to package symlink path: {root_item}")
            if root_item.is_file():
                resolved_file = root_item.resolve()
                if not resolved_file.is_relative_to(resolved_repo):
                    raise ValueError(f"Refusing to package file outside source_repo: {root_item}")
                _write_deterministic_zip_entry(
                    zf, root_item, root_item.relative_to(source_repo).as_posix()
                )
                continue
            for file_path in sorted(root_item.rglob("*")):
                rel = file_path.relative_to(source_repo)
                if any(part in _EXCLUDED_DIR_NAMES for part in rel.parts):
                    continue
                if file_path.is_symlink():
                    raise ValueError(f"Refusing to package symlink inside rule pack: {rel.as_posix()}")
                if not file_path.is_file():
                    continue
                if rel.name in _EXCLUDED_FILE_NAMES or rel.suffix in {".pyc", ".pyo", ".log"}:
                    continue
                if rel.name == "task_ideas_memory.json" or rel.name.startswith("task_ideas_memory.bak"):
                    continue
                resolved_file = file_path.resolve()
                if not resolved_file.is_relative_to(resolved_repo):
                    raise ValueError(f"Refusing to package file outside source_repo: {rel.as_posix()}")
                arcname = rel.as_posix()
                if arcname == f"tests/{game}/pack.json":
                    wrote_game_pack_json = True
                _write_deterministic_zip_entry(zf, file_path, arcname)
        if target_environment is not None and not wrote_game_pack_json:
            info = zipfile.ZipInfo(
                filename=f"tests/{game}/pack.json",
                date_time=_DETERMINISTIC_ZIP_DATETIME,
            )
            info.compress_type = zipfile.ZIP_DEFLATED
            info.create_system = 3
            info.external_attr = _DETERMINISTIC_FILE_ATTR
            zf.writestr(
                info,
                json.dumps({"targetEnvironment": resolved_target_env}, indent=2).encode("utf-8"),
                compress_type=zipfile.ZIP_DEFLATED,
            )
    return output_zip


def upload_and_register(
    *,
    source_repo: Path,
    bucket: str,
    game: str = "game01",
    key: str | None = None,
    table_name: str = "GameSourceTable",
    config_table_name: str | None = None,
    label: str | None = None,
    description: str | None = None,
    enabled: bool = True,
    order: int = 10,
    starts_at: str | None = None,
    ends_at: str | None = None,
    allowed_emails: list[str] | None = None,
    target_environment: str | None = None,
    require_metadata: bool = True,
    s3_client=None,
    dynamodb_resource=None,
) -> str:
    _validate_game_id(game)
    resolved_target_env = (
        normalize_target_environment(target_environment)
        if target_environment is not None
        else read_pack_target_environment(source_repo, game=game)
    )
    archive_key = key or f"sources/{game}.zip"
    s3 = s3_client or boto3.client("s3")
    with tempfile.TemporaryDirectory(prefix="aws_warrior_upload_") as tmp_dir:
        tmp_zip = Path(tmp_dir) / f"{game}_upload.zip"
        build_game_source_zip(
            source_repo,
            tmp_zip,
            game=game,
            require_metadata=require_metadata,
            target_environment=target_environment,
        )
        s3.upload_file(str(tmp_zip), bucket, archive_key)
    s3_uri = f"s3://{bucket}/{archive_key}"

    repo = GameSourceRepository(table_name=table_name, dynamodb=dynamodb_resource)
    repo.save(game, s3_uri)

    if config_table_name:
        cfg_repo = GraderConfigRepository(table_name=config_table_name, dynamodb=dynamodb_resource)
        cfg_repo.set_source(
            game,
            enabled=enabled,
            source=s3_uri,
            label=label or game,
            description=description or "",
            order=order,
            starts_at=starts_at or "",
            ends_at=ends_at or "",
            allowed_emails=allowed_emails or [],
            target_environment=resolved_target_env,
        )
    return s3_uri


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Zip and upload AWS stateful game rules to S3 & DynamoDB.")
    parser.add_argument(
        "--source-repo",
        default="/home/developer/Documents/aws-game-rule-private",
        help="Path to aws-game-rule-private (or aws-game-rule-sample)",
    )
    parser.add_argument("--bucket", required=True, help="GameSourceBucket name from CDK output")
    parser.add_argument("--table", default="GameSourceTable", help="GameSourceTable name from CDK output")
    parser.add_argument("--config-table", default=None, help="Optional GraderConfigTable name from CDK output")
    parser.add_argument("--game", default="game01", help="Game identifier (default: game01)")
    parser.add_argument("--label", default=None, help="Display label shown to students")
    parser.add_argument("--description", default="", help="Short pack description")
    parser.add_argument("--order", type=int, default=10, help="Sort order in selector")
    parser.add_argument("--disable", action="store_true", help="Register source as disabled initially")
    parser.add_argument("--starts-at", default=None, help="Optional ISO-8601 UTC start window")
    parser.add_argument("--ends-at", default=None, help="Optional ISO-8601 UTC end window")
    parser.add_argument("--allowed-emails", default=None, help="Optional comma-separated email allowlist")
    parser.add_argument(
        "--target-env",
        default=None,
        choices=VALID_TARGET_ENVIRONMENTS,
        help="Target AWS environment for this pack (default: from pack.json or aws_academy)",
    )
    parser.add_argument("--key", default=None, help="Optional S3 object key")
    parser.add_argument(
        "--allow-missing-metadata",
        action="store_true",
        help="Bypass mandatory metadata.json validation (not recommended for production packs)",
    )
    args = parser.parse_args(argv)

    emails = (
        [e.strip() for e in args.allowed_emails.split(",") if e.strip()]
        if args.allowed_emails
        else []
    )
    s3_uri = upload_and_register(
        source_repo=Path(args.source_repo),
        bucket=args.bucket,
        game=args.game,
        key=args.key,
        table_name=args.table,
        config_table_name=args.config_table,
        label=args.label,
        description=args.description,
        enabled=not args.disable,
        order=args.order,
        starts_at=args.starts_at,
        ends_at=args.ends_at,
        allowed_emails=emails,
        target_environment=args.target_env,
        require_metadata=not args.allow_missing_metadata,
    )
    print(f"Uploaded and registered {args.game} -> {s3_uri} (config_table={args.config_table or 'none'})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
