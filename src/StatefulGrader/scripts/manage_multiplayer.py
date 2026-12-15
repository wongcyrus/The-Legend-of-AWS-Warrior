#!/usr/bin/env python3
"""Admin CLI for instant Co-op Multiplayer kill-switch, live overrides, and MicroVM sweep.

Operates directly against MultiplayerRoomTable[__config__] and MultiplayerControlFunction
so instructors can pause Co-op (forcing standalone solo mode) or switch room limits in ~2s
without redeploying CDK.
"""
from __future__ import annotations

import argparse
from decimal import Decimal
import json
import os
from pathlib import Path
import sys
import time
from typing import Any, Callable, Dict, List, Optional

import boto3
from botocore.exceptions import ClientError

_STATEFUL_ROOT = Path(__file__).resolve().parents[1]
if str(_STATEFUL_ROOT) not in sys.path:
    sys.path.insert(0, str(_STATEFUL_ROOT))

from multiplayer_handler.app import (  # noqa: E402
    ACTIVE_MICROVM_STATES,
    PROFILE_ROOM_PREFIX,
    RUNTIME_CONFIG_ROOM_ID,
    default_display_name,
    derive_player_id,
    parse_blocklist_terms,
    profile_record_id,
    resolve_effective_blocklist,
)

MICROVM_VCPU_PER_HOUR = 0.0997
MICROVM_MEM_GB_PER_HOUR = 0.0132
DEFAULT_MIN_MEMORY_MIB = 1024


def _json_safe(value: Any) -> Any:
    if isinstance(value, Decimal):
        return int(value) if value == int(value) else float(value)
    if isinstance(value, dict):
        return {k: _json_safe(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_json_safe(v) for v in value]
    return value


def estimate_hourly_rate_usd(min_memory_mib: int = DEFAULT_MIN_MEMORY_MIB) -> float:
    """Compute baseline hourly USD rate per running ARM64 MicroVM (2:1 memory:vCPU ratio)."""
    mem_gb = max(512, int(min_memory_mib)) / 1024.0
    vcpus = mem_gb / 2.0
    return round(vcpus * MICROVM_VCPU_PER_HOUR + mem_gb * MICROVM_MEM_GB_PER_HOUR, 4)


def resolve_stack_targets(
    stack_name: str,
    *,
    region: str = "us-east-1",
    cfn_client: Any = None,
) -> Dict[str, str]:
    cfn = cfn_client or boto3.client("cloudformation", region_name=region)
    stack = cfn.describe_stacks(StackName=stack_name)["Stacks"][0]
    outputs = {o["OutputKey"]: o["OutputValue"] for o in stack.get("Outputs", [])}
    fn_detail = cfn.describe_stack_resource(
        StackName=stack_name,
        LogicalResourceId="MultiplayerControlFunction",
    )["StackResourceDetail"]
    return {
        "table_name": str(outputs.get("MultiplayerRoomTableName") or ""),
        "image_arn": str(outputs.get("MultiplayerMicrovmImageArn") or ""),
        "function_name": str(fn_detail.get("PhysicalResourceId") or ""),
    }


def _scan_room_table(room_table: Any) -> List[Dict[str, Any]]:
    items: List[Dict[str, Any]] = []
    kwargs: Dict[str, Any] = {}
    while True:
        resp = room_table.scan(**kwargs)
        items.extend(resp.get("Items") or [])
        last_key = resp.get("LastEvaluatedKey")
        if not last_key:
            break
        kwargs["ExclusiveStartKey"] = last_key
    return items


def run_sweep(*, lambda_client: Any, function_name: str, force: bool = True) -> Dict[str, Any]:
    if not function_name:
        return {"swept": 0, "skipped": True, "reason": "missing_function_name"}
    resp = lambda_client.invoke(
        FunctionName=function_name,
        Payload=json.dumps({"action": "mp_sweep", "forceTerminate": bool(force)}).encode("utf-8"),
    )
    return json.loads(resp["Payload"].read().decode("utf-8"))


def get_status(
    *,
    room_table: Any,
    microvm_client: Any = None,
    image_arn: str = "",
    min_memory_mib: int = DEFAULT_MIN_MEMORY_MIB,
) -> Dict[str, Any]:
    raw_items = _scan_room_table(room_table)
    config: Dict[str, Any] = {}
    rooms: List[Dict[str, Any]] = []
    saved_profile_count = 0
    for item in raw_items:
        sanitized = {k: v for k, v in item.items() if k != "roomSecret"}
        sanitized = _json_safe(sanitized)
        rid = str(sanitized.get("roomId") or "")
        if rid == RUNTIME_CONFIG_ROOM_ID:
            config = sanitized
        elif rid.startswith(PROFILE_ROOM_PREFIX):
            saved_profile_count += 1
        else:
            rooms.append(sanitized)

    effective_blocklist = resolve_effective_blocklist(config)

    active_vms: List[Dict[str, Any]] = []
    if microvm_client and image_arn and hasattr(microvm_client, "list_microvms"):
        next_token: Optional[str] = None
        while True:
            kwargs: Dict[str, Any] = {"imageIdentifier": image_arn}
            if next_token:
                kwargs["nextToken"] = next_token
            resp = microvm_client.list_microvms(**kwargs)
            for vm in resp.get("items") or []:
                if str(vm.get("state") or "") in ACTIVE_MICROVM_STATES:
                    active_vms.append(
                        {
                            "microvmId": str(vm.get("microvmId") or ""),
                            "state": str(vm.get("state") or ""),
                            "imageVersion": str(vm.get("imageVersion") or ""),
                            "startedAt": str(vm.get("startedAt") or ""),
                        }
                    )
            next_token = resp.get("nextToken")
            if not next_token:
                break

    per_vm_hourly = estimate_hourly_rate_usd(min_memory_mib)
    return {
        "effectiveEnabled": config.get("enabled") is not False,
        "runtimeConfig": config,
        "rooms": rooms,
        "savedProfileCount": saved_profile_count,
        "customBlockedNameTerms": parse_blocklist_terms(config.get("blockedNameTerms")),
        "replaceDefaultBlocklist": bool(effective_blocklist["replaceDefaults"]),
        "effectiveBlocklistCount": len(effective_blocklist["allTerms"]),
        "activeMicrovmCount": len(active_vms),
        "activeMicrovms": active_vms,
        "estimatedHourlyBaselineUsd": round(per_vm_hourly * len(active_vms), 4),
    }


def set_disabled(
    *,
    room_table: Any,
    notice: str = "",
    sweep: bool = True,
    lambda_client: Any = None,
    function_name: str = "",
    now_fn: Callable[[], float] = time.time,
) -> Dict[str, Any]:
    existing = room_table.get_item(Key={"roomId": RUNTIME_CONFIG_ROOM_ID}).get("Item") or {}
    item = dict(existing)
    item["roomId"] = RUNTIME_CONFIG_ROOM_ID
    item["enabled"] = False
    item["updatedAt"] = int(now_fn())
    if notice.strip():
        item["notice"] = notice.strip()
    room_table.put_item(Item=item)

    sweep_result = None
    if sweep and lambda_client and function_name:
        sweep_result = run_sweep(lambda_client=lambda_client, function_name=function_name, force=True)
    return {"config": _json_safe(item), "sweep": sweep_result}


def set_enabled(
    *,
    room_table: Any,
    rooms: Optional[str] = None,
    max_vms: Optional[int] = None,
    active_hours: Optional[str] = None,
    notice: Optional[str] = None,
    clear_overrides: bool = False,
    now_fn: Callable[[], float] = time.time,
) -> Dict[str, Any]:
    existing = room_table.get_item(Key={"roomId": RUNTIME_CONFIG_ROOM_ID}).get("Item") or {}
    item: Dict[str, Any] = {
        "roomId": RUNTIME_CONFIG_ROOM_ID,
        **existing,
        "enabled": True,
        "updatedAt": int(now_fn()),
    }
    if clear_overrides:
        for k in ("allowedRooms", "maxActiveMicrovms", "activeHours", "notice"):
            item.pop(k, None)
    if rooms is not None:
        cleaned = rooms.strip()
        if cleaned:
            item["allowedRooms"] = cleaned
        else:
            item.pop("allowedRooms", None)
    if max_vms is not None:
        if max_vms >= 1:
            item["maxActiveMicrovms"] = int(max_vms)
        else:
            item.pop("maxActiveMicrovms", None)
    if active_hours is not None:
        cleaned_hours = active_hours.strip()
        if cleaned_hours:
            item["activeHours"] = cleaned_hours
        else:
            item.pop("activeHours", None)
    if notice is not None:
        cleaned_notice = notice.strip()
        if cleaned_notice:
            item["notice"] = cleaned_notice
        else:
            item.pop("notice", None)

    room_table.put_item(Item=item)
    return {"config": _json_safe(item)}


def manage_blocklist(
    *,
    room_table: Any,
    add_terms: Optional[str] = None,
    remove_terms: Optional[str] = None,
    set_terms: Optional[str] = None,
    add_file: Optional[str] = None,
    set_file: Optional[str] = None,
    clear: bool = False,
    replace_defaults: Optional[bool] = None,
    max_changes_per_day: Optional[int] = None,
    now_fn: Callable[[], float] = time.time,
) -> Dict[str, Any]:
    existing = room_table.get_item(Key={"roomId": RUNTIME_CONFIG_ROOM_ID}).get("Item") or {}
    item: Dict[str, Any] = {"roomId": RUNTIME_CONFIG_ROOM_ID, **existing}
    current_terms = parse_blocklist_terms(item.get("blockedNameTerms"))
    mutated = False

    if clear:
        current_terms = []
        item.pop("blockedNameTerms", None)
        mutated = True

    if set_terms is not None or set_file is not None:
        combined: List[str] = []
        if set_terms is not None:
            combined.extend(parse_blocklist_terms(set_terms))
        if set_file is not None:
            combined.extend(parse_blocklist_terms(Path(set_file).read_text(encoding="utf-8")))
        current_terms = parse_blocklist_terms(combined)
        item["blockedNameTerms"] = current_terms
        mutated = True

    if add_terms is not None or add_file is not None:
        to_add: List[str] = []
        if add_terms is not None:
            to_add.extend(parse_blocklist_terms(add_terms))
        if add_file is not None:
            to_add.extend(parse_blocklist_terms(Path(add_file).read_text(encoding="utf-8")))
        current_terms = parse_blocklist_terms(current_terms + to_add)
        item["blockedNameTerms"] = current_terms
        mutated = True

    if remove_terms is not None:
        to_remove = set(parse_blocklist_terms(remove_terms))
        current_terms = [t for t in current_terms if t not in to_remove]
        if current_terms:
            item["blockedNameTerms"] = current_terms
        else:
            item.pop("blockedNameTerms", None)
        mutated = True

    if replace_defaults is True:
        item["replaceDefaultBlocklist"] = True
        mutated = True
    elif replace_defaults is False:
        item.pop("replaceDefaultBlocklist", None)
        mutated = True

    if max_changes_per_day is not None:
        if max_changes_per_day >= 1:
            item["maxNameChangesPerDay"] = min(100, int(max_changes_per_day))
        else:
            item.pop("maxNameChangesPerDay", None)
        mutated = True

    if mutated:
        if "blockedNameTerms" in item and not item["blockedNameTerms"]:
            item.pop("blockedNameTerms", None)
        item["updatedAt"] = int(now_fn())
        room_table.put_item(Item=item)

    effective = resolve_effective_blocklist(item)
    return _json_safe(
        {
            "updated": mutated,
            "customTerms": parse_blocklist_terms(item.get("blockedNameTerms")),
            "replaceDefaultBlocklist": bool(effective["replaceDefaults"]),
            "maxNameChangesPerDay": int(item["maxNameChangesPerDay"]) if "maxNameChangesPerDay" in item else None,
            "effectiveBlocklistCount": len(effective["allTerms"]),
            "effectiveTerms": effective["allTerms"],
        }
    )


def reset_player_name(
    *,
    room_table: Any,
    player_id: str = "",
    email: str = "",
    lock: bool = False,
    unlock: bool = False,
    now_fn: Callable[[], float] = time.time,
) -> Dict[str, Any]:
    if lock and unlock:
        raise ValueError("Cannot pass both --lock and --unlock.")
    resolved_pid = derive_player_id(email) if email.strip() else player_id.strip().lower()
    if not resolved_pid:
        raise ValueError("--email or --player-id is required.")

    record_key = profile_record_id(resolved_pid)
    existing = dict(room_table.get_item(Key={"roomId": record_key}).get("Item") or {})
    fallback = default_display_name(resolved_pid)
    now_sec = int(now_fn())

    if unlock and not lock:
        next_name = str(existing.get("displayName") or "").strip() or fallback
        next_locked = False
    else:
        next_name = fallback
        next_locked = bool(lock)

    updated = {
        "roomId": record_key,
        "playerId": resolved_pid,
        "displayName": next_name,
        "approvedAt": int(existing.get("approvedAt") or now_sec),
        "updatedAt": now_sec,
        "changeCount": int(existing.get("changeCount") or 0),
        "changeDay": str(existing.get("changeDay") or ""),
        "locked": next_locked,
    }
    room_table.put_item(Item=updated)
    return _json_safe({"profile": updated})


def _add_target_flags(p: argparse.ArgumentParser, *, suppress_defaults: bool = False) -> None:
    d_str = argparse.SUPPRESS if suppress_defaults else ""
    d_reg = argparse.SUPPRESS if suppress_defaults else os.getenv("AWS_REGION", "us-east-1")
    d_mem = argparse.SUPPRESS if suppress_defaults else DEFAULT_MIN_MEMORY_MIB
    p.add_argument("--stack", default=d_str, help="CloudFormation stack name (e.g. AwsWarrior or AwsWarriorDev)")
    p.add_argument("--region", default=d_reg)
    p.add_argument("--table", default=d_str, help="MultiplayerRoomTable name (optional if --stack is passed)")
    p.add_argument("--function", default=d_str, help="MultiplayerControlFunction name (optional if --stack is passed)")
    p.add_argument("--image-arn", default=d_str, help="MultiplayerMicrovmImage ARN (optional if --stack is passed)")
    p.add_argument("--min-memory-mib", type=int, default=d_mem)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Manage AWS Warrior Co-op Multiplayer kill-switch, room policy overrides, and active MicroVMs."
    )
    _add_target_flags(parser, suppress_defaults=False)

    sub_common = argparse.ArgumentParser(add_help=False)
    _add_target_flags(sub_common, suppress_defaults=True)

    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("status", parents=[sub_common], help="Show effective Co-op runtime config, room records, and active MicroVMs")

    p_dis = sub.add_parser("disable", parents=[sub_common], help="Disable Co-op globally in DynamoDB (instant solo fallback) and terminate VMs")
    p_dis.add_argument("--notice", default="", help="Custom message shown to students in Co-op status")
    p_dis.add_argument("--no-sweep", action="store_true", help="Skip terminating already-running MicroVMs")

    p_en = sub.add_parser("enable", parents=[sub_common], help="Enable Co-op multiplayer and optionally update runtime room/hours overrides")
    p_en.add_argument("--rooms", default=None, help="Allowed rooms CSV or '*' (empty string removes override)")
    p_en.add_argument("--max-vms", type=int, default=None, help="Max concurrent MicroVMs override (0 removes)")
    p_en.add_argument("--active-hours", default=None, help="Active hours e.g. 08:00-22:00+08:00 (empty removes)")
    p_en.add_argument("--notice", default=None, help="Optional status notice")
    p_en.add_argument("--clear-overrides", action="store_true", help="Remove all overrides and fall back to CDK env defaults")

    sub.add_parser("sweep", parents=[sub_common], help="Terminate all active Co-op MicroVMs immediately")

    p_bl = sub.add_parser("blocklist", parents=[sub_common], help="Inspect or update live Co-op display-name blocklist")
    p_bl.add_argument("--show", action="store_true", help="Show custom and effective blocklist terms without modifying")
    p_bl.add_argument("--add", dest="add_terms", default=None, help="CSV terms to add to runtime blocklist")
    p_bl.add_argument("--remove", dest="remove_terms", default=None, help="CSV terms to remove from runtime blocklist")
    p_bl.add_argument("--set", dest="set_terms", default=None, help="Replace runtime blocklist with CSV terms")
    p_bl.add_argument("--add-file", default=None, help="Path to newline/CSV blocklist file to merge")
    p_bl.add_argument("--set-file", default=None, help="Path to newline/CSV blocklist file to replace custom terms")
    p_bl.add_argument("--clear", action="store_true", help="Clear custom runtime blocklist terms")
    bl_mode = p_bl.add_mutually_exclusive_group()
    bl_mode.add_argument(
        "--replace-defaults",
        dest="replace_defaults",
        action="store_const",
        const=True,
        default=None,
        help="Use ONLY MP_NAME_BLOCKLIST + custom runtime terms instead of built-in defaults",
    )
    bl_mode.add_argument(
        "--merge-defaults",
        dest="replace_defaults",
        action="store_const",
        const=False,
        help="Merge built-in defaults with MP_NAME_BLOCKLIST and custom runtime terms (default)",
    )
    p_bl.add_argument("--max-changes-per-day", type=int, default=None, help="Daily name-change limit per student (0 clears override)")

    p_rn = sub.add_parser("reset-name", parents=[sub_common], help="Reset or lock/unlock a player's saved Co-op display name")
    rn_target = p_rn.add_mutually_exclusive_group(required=True)
    rn_target.add_argument("--email", default="", help="Student email (hashed locally into opaque playerId)")
    rn_target.add_argument("--player-id", default="", help="12-char opaque playerId")
    rn_lock = p_rn.add_mutually_exclusive_group()
    rn_lock.add_argument("--lock", action="store_true", help="Reset to Warrior-XXXX and lock further name changes")
    rn_lock.add_argument("--unlock", action="store_true", help="Unlock name changes without erasing existing name")

    args = parser.parse_args(argv)
    try:
        resolved = resolve_stack_targets(args.stack, region=args.region) if args.stack else {}
        table_name = args.table or resolved.get("table_name", "")
        function_name = args.function or resolved.get("function_name", "")
        image_arn = args.image_arn or resolved.get("image_arn", "")

        ddb = boto3.resource("dynamodb", region_name=args.region)
        lam = boto3.client("lambda", region_name=args.region)
        vm_client = boto3.client("lambda-microvms", region_name=args.region)

        if args.command == "sweep":
            if not function_name:
                parser.error("--function or --stack is required for sweep")
            print(json.dumps(run_sweep(lambda_client=lam, function_name=function_name, force=True), indent=2))
            return 0

        if not table_name:
            parser.error("--table or --stack is required")
        room_table = ddb.Table(table_name)

        if args.command == "status":
            print(
                json.dumps(
                    get_status(
                        room_table=room_table,
                        microvm_client=vm_client,
                        image_arn=image_arn,
                        min_memory_mib=args.min_memory_mib,
                    ),
                    indent=2,
                )
            )
            return 0

        if args.command == "disable":
            print(
                json.dumps(
                    set_disabled(
                        room_table=room_table,
                        notice=args.notice,
                        sweep=not args.no_sweep,
                        lambda_client=lam,
                        function_name=function_name,
                    ),
                    indent=2,
                )
            )
            return 0

        if args.command == "enable":
            print(
                json.dumps(
                    set_enabled(
                        room_table=room_table,
                        rooms=args.rooms,
                        max_vms=args.max_vms,
                        active_hours=args.active_hours,
                        notice=args.notice,
                        clear_overrides=bool(args.clear_overrides),
                    ),
                    indent=2,
                )
            )
            return 0

        if args.command == "blocklist":
            print(
                json.dumps(
                    manage_blocklist(
                        room_table=room_table,
                        add_terms=args.add_terms,
                        remove_terms=args.remove_terms,
                        set_terms=args.set_terms,
                        add_file=args.add_file,
                        set_file=args.set_file,
                        clear=bool(args.clear),
                        replace_defaults=args.replace_defaults,
                        max_changes_per_day=args.max_changes_per_day,
                    ),
                    indent=2,
                )
            )
            return 0

        if args.command == "reset-name":
            print(
                json.dumps(
                    reset_player_name(
                        room_table=room_table,
                        player_id=args.player_id,
                        email=args.email,
                        lock=bool(args.lock),
                        unlock=bool(args.unlock),
                    ),
                    indent=2,
                )
            )
            return 0
    except (ClientError, OSError, ValueError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
