#!/usr/bin/env python3
"""Instructor-only CLI to inspect or clear permanent HINT_USED# records in TaskStateTable."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys
from typing import Any, Optional

_STATEFUL_ROOT = Path(__file__).resolve().parents[1]
if str(_STATEFUL_ROOT) not in sys.path:
    sys.path.insert(0, str(_STATEFUL_ROOT))

from common.database.repositories import TaskStateRepository  # noqa: E402
from common.pytest_runner import validate_identifier  # noqa: E402


def clear_hints(
    *,
    table_name: str,
    email: str,
    game: Optional[str] = None,
    task_id: Optional[str] = None,
    clear_all: bool = False,
    dry_run: bool = False,
    dynamodb: Any = None,
) -> list[dict[str, Any]]:
    """Clear one or all HINT_USED# tombstones (and TaskState unlock flags) for a student."""
    clean_email = str(email or "").strip()
    if not clean_email:
        raise ValueError("--email is required")
    clean_game = validate_identifier(game, "game") if game else None
    clean_task = validate_identifier(task_id, "task_id") if task_id else None

    if clean_task and not clean_game:
        raise ValueError("--game is required when specifying --task-id")
    if not clean_task and not clear_all:
        raise ValueError("Specify --task-id <task_id> (with --game) or --all")

    repo = TaskStateRepository(table_name=table_name, dynamodb=dynamodb)
    cleared: list[dict[str, Any]] = []

    if clean_task and clean_game:
        existing_ts = repo.get_hint_used_at(clean_email, clean_game, clean_task)
        if existing_ts is None:
            return cleared
        entry = {
            "email": clean_email,
            "game": clean_game,
            "task_id": clean_task,
            "gameTask": repo.hint_used_sk(clean_game, clean_task),
            "unlocked_at": existing_ts,
        }
        if not dry_run:
            repo.delete_hint_used(clean_email, clean_game, clean_task)
        cleared.append(entry)
        return cleared

    records = repo.list_hint_used(clean_email, game=clean_game)
    for rec in records:
        sk = str(rec.get("gameTask") or "")
        parts = sk.split("#", 2)
        rec_game = str(rec.get("game") or (parts[1] if len(parts) == 3 else ""))
        rec_task = str(rec.get("task_id") or (parts[2] if len(parts) == 3 else ""))
        if not rec_game or not rec_task:
            continue
        if not dry_run:
            repo.delete_hint_used(clean_email, rec_game, rec_task)
        cleared.append(
            {
                "email": clean_email,
                "game": rec_game,
                "task_id": rec_task,
                "gameTask": sk,
                "unlocked_at": rec.get("unlocked_at"),
            }
        )
    return cleared


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Instructor admin tool to list or clear permanent HINT_USED# records in TaskStateTable."
    )
    parser.add_argument(
        "--table",
        required=True,
        help="TaskStateTable name from CDK output",
    )
    parser.add_argument(
        "--email",
        required=True,
        help="Student email address",
    )
    parser.add_argument(
        "--game",
        default=None,
        help="Optional game/lab pack ID (e.g. game01, sample)",
    )
    parser.add_argument(
        "--task-id",
        default=None,
        help="Specific task ID to clear (requires --game)",
    )
    parser.add_argument(
        "--all",
        action="store_true",
        dest="clear_all",
        help="Clear all HINT_USED# records for the student (optionally scoped by --game)",
    )
    parser.add_argument(
        "--list",
        action="store_true",
        dest="list_only",
        help="List existing HINT_USED# records without deleting anything",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Show which records would be cleared without modifying DynamoDB",
    )

    args = parser.parse_args(argv)
    repo = TaskStateRepository(table_name=args.table)

    if args.list_only:
        game = validate_identifier(args.game, "game") if args.game else None
        records = repo.list_hint_used(args.email.strip(), game=game)
        print(json.dumps({"email": args.email.strip(), "hint_used_records": records}, indent=2))
        return 0

    cleared = clear_hints(
        table_name=args.table,
        email=args.email,
        game=args.game,
        task_id=args.task_id,
        clear_all=bool(args.clear_all),
        dry_run=bool(args.dry_run),
    )
    print(
        json.dumps(
            {
                "dry_run": bool(args.dry_run),
                "count": len(cleared),
                "cleared": cleared,
            },
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
