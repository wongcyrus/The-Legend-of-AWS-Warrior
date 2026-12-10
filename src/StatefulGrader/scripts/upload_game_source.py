#!/usr/bin/env python3
"""Package an external AWS game rule repository into a zip and register it in GameSourceBucket/Table."""
from __future__ import annotations

import argparse
from pathlib import Path
import sys
from typing import Iterable
import zipfile

import boto3

# Allow standalone execution from anywhere.
_STATEFUL_ROOT = Path(__file__).resolve().parents[1]
if str(_STATEFUL_ROOT) not in sys.path:
    sys.path.insert(0, str(_STATEFUL_ROOT))

from common.database.repositories import GameSourceRepository, GraderConfigRepository  # noqa: E402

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


def build_game_source_zip(
    source_repo: Path,
    output_zip: Path,
    *,
    game: str = "game01",
) -> Path:
    """Create a clean archive containing conftest.py, helper/, and tests/<game>/."""
    if not (source_repo / "conftest.py").exists():
        raise FileNotFoundError(f"Missing conftest.py in {source_repo}")
    tests_root = source_repo / "tests" / game
    if not tests_root.exists():
        raise FileNotFoundError(f"Missing tests/{game} directory in {source_repo}")

    include_roots: Iterable[Path] = [
        source_repo / "conftest.py",
        source_repo / "helper",
        source_repo / "tests" / game,
    ]
    for opt in ("pytest.ini", "requirements.txt", "tests/game01/task_ideas_memory.json"):
        p = source_repo / opt
        if p.exists():
            pass

    output_zip.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(output_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for root_item in include_roots:
            if not root_item.exists():
                continue
            if root_item.is_file():
                zf.write(root_item, root_item.relative_to(source_repo).as_posix())
                continue
            for file_path in sorted(root_item.rglob("*")):
                if not file_path.is_file():
                    continue
                rel = file_path.relative_to(source_repo)
                if any(part in _EXCLUDED_DIR_NAMES for part in rel.parts):
                    continue
                if rel.name in _EXCLUDED_FILE_NAMES or rel.suffix in {".pyc", ".pyo", ".log"}:
                    continue
                if rel.name == "task_ideas_memory.json" or rel.name.startswith("task_ideas_memory.bak"):
                    continue
                zf.write(file_path, rel.as_posix())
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
    s3_client=None,
    dynamodb_resource=None,
) -> str:
    archive_key = key or f"sources/{game}.zip"
    tmp_zip = Path("/tmp") / f"{game}_upload.zip"
    build_game_source_zip(source_repo, tmp_zip, game=game)

    s3 = s3_client or boto3.client("s3")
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
    parser.add_argument("--key", default=None, help="Optional S3 object key")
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
    )
    print(f"Uploaded and registered {args.game} -> {s3_uri} (config_table={args.config_table or 'none'})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
