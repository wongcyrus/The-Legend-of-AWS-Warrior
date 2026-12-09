#!/usr/bin/env python3
"""Admin CLI to independently enable/disable C#/Python backends and Python source zips."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

_STATEFUL_ROOT = Path(__file__).resolve().parents[1]
if str(_STATEFUL_ROOT) not in sys.path:
    sys.path.insert(0, str(_STATEFUL_ROOT))

from common.database.repositories import GraderConfigRepository  # noqa: E402


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Manage AWS Warrior GraderConfigTable backend toggles and Python source packs."
    )
    parser.add_argument(
        "--table",
        required=True,
        help="GraderConfigTable name from CDK output",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("list", help="List configured backends and Python sources")

    p_backend = sub.add_parser("set-backend", help="Enable/disable csharp or python backend")
    p_backend.add_argument("backend_id", choices=["csharp", "python"])
    grp_b = p_backend.add_mutually_exclusive_group(required=True)
    grp_b.add_argument("--enable", action="store_true")
    grp_b.add_argument("--disable", action="store_true")
    p_backend.add_argument("--label", default=None)
    p_backend.add_argument("--description", default=None)
    p_backend.add_argument("--order", type=int, default=None)

    p_src = sub.add_parser("set-source", help="Update a Python source zip pack")
    p_src.add_argument("source_id")
    grp_s = p_src.add_mutually_exclusive_group()
    grp_s.add_argument("--enable", action="store_true")
    grp_s.add_argument("--disable", action="store_true")
    p_src.add_argument("--source", default=None, help="s3://bucket/key.zip URI")
    p_src.add_argument("--label", default=None)
    p_src.add_argument("--description", default=None)
    p_src.add_argument("--order", type=int, default=None)
    p_src.add_argument("--starts-at", default=None, help="ISO-8601 UTC start (empty string to clear)")
    p_src.add_argument("--ends-at", default=None, help="ISO-8601 UTC end (empty string to clear)")
    p_src.add_argument(
        "--allowed-emails",
        default=None,
        help="Comma-separated allowlist (empty string to clear restriction)",
    )

    args = parser.parse_args(argv)
    repo = GraderConfigRepository(table_name=args.table)

    if args.command == "list":
        print(json.dumps({"backends": repo.list_backends(), "sources": repo.list_sources()}, indent=2))
        return 0

    if args.command == "set-backend":
        saved = repo.set_backend(
            args.backend_id,
            enabled=bool(args.enable),
            label=args.label,
            description=args.description,
            order=args.order,
        )
        print(json.dumps(saved, indent=2))
        return 0

    if args.command == "set-source":
        enabled = True if args.enable else (False if args.disable else None)
        emails = (
            [e.strip() for e in args.allowed_emails.split(",") if e.strip()]
            if args.allowed_emails is not None
            else None
        )
        saved = repo.set_source(
            args.source_id,
            enabled=enabled,
            source=args.source,
            label=args.label,
            description=args.description,
            order=args.order,
            starts_at=args.starts_at,
            ends_at=args.ends_at,
            allowed_emails=emails,
        )
        print(json.dumps(saved, indent=2))
        return 0

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
