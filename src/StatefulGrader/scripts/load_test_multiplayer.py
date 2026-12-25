#!/usr/bin/env python3
"""Level 2 Live AWS Lambda MicroVM Load Test (Thundering Herd + 50-Bot TLS WSS).

Targets a dev stack (e.g. AwsWarriorDev). Never prints API keys, joinTickets, or
JWE proxyTokens. Always cleans up temporary ApiKeyLookupTable records on exit.
"""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import json
from pathlib import Path
import secrets
import subprocess
import sys
import time
from typing import Any, Dict, List, Tuple

import boto3
from botocore.exceptions import ClientError


def _percentile(values: List[float], p: float) -> float:
    if not values:
        return 0.0
    s = sorted(values)
    idx = min(len(s) - 1, max(0, int((p / 100.0) * len(s) + 0.9999) - 1))
    return round(s[idx], 1)


def _summarize(values: List[float]) -> Dict[str, Any]:
    if not values:
        return {"count": 0, "avg": 0.0, "p50": 0.0, "p95": 0.0, "p99": 0.0, "max": 0.0}
    return {
        "count": len(values),
        "avg": round(sum(values) / len(values), 1),
        "p50": _percentile(values, 50),
        "p95": _percentile(values, 95),
        "p99": _percentile(values, 99),
        "max": round(max(values), 1),
    }


def _invoke_join(
    lam_client: Any,
    fn_name: str,
    email: str,
    sub: str,
    room_id: str,
    max_retries: int = 8,
) -> Tuple[int, Dict[str, Any], float, List[int]]:
    """Invoke MultiplayerControlFunction POST /Prod/mp/join with Cognito authorizer claims."""
    statuses: List[int] = []
    t0 = time.perf_counter()
    last_code = 0
    last_body: Dict[str, Any] = {}
    for attempt in range(max_retries):
        resp = lam_client.invoke(
            FunctionName=fn_name,
            Payload=json.dumps(
                {
                    "httpMethod": "POST",
                    "path": "/Prod/mp/join",
                    "requestContext": {
                        "authorizer": {
                            "claims": {
                                "email": email,
                                "email_verified": "true",
                                "sub": sub,
                            }
                        }
                    },
                    "body": json.dumps({"roomId": room_id}),
                }
            ).encode("utf-8"),
        )
        if "FunctionError" in resp:
            statuses.append(500)
            last_code = 500
            last_body = {"error": f"FunctionError: {resp.get('FunctionError')}"}
            break
        raw = json.loads(resp["Payload"].read().decode("utf-8"))
        code = int(raw.get("statusCode") or 500)
        statuses.append(code)
        last_code = code
        try:
            last_body = json.loads(raw.get("body") or "{}")
        except Exception:
            last_body = {"raw": str(raw.get("body") or "")[:200]}
        if code == 200:
            break
        if code in (429, 503):
            retry_after = float(last_body.get("retryAfterSeconds") or 2.0)
            time.sleep(min(4.0, max(1.0, retry_after)))
            continue
        break
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    return last_code, last_body, elapsed_ms, statuses


def _check_microvm_logs(
    logs_client: Any,
    stack_name: str,
    start_ms: int,
) -> Dict[str, Any]:
    prefix = f"/aws/lambda/microvms/{stack_name.lower()}"
    matched_groups: List[str] = []
    try:
        paginator = logs_client.get_paginator("describe_log_groups")
        for page in paginator.paginate(logGroupNamePrefix="/aws/lambda/microvms/"):
            for g in page.get("logGroups", []):
                name = str(g.get("logGroupName") or "")
                if stack_name.lower() in name.lower() and not name.endswith("-build"):
                    matched_groups.append(name)
    except ClientError as exc:
        return {"error": str(exc)}

    error_lines: List[str] = []
    total_events = 0
    for lg in matched_groups:
        try:
            resp = logs_client.filter_log_events(
                logGroupName=lg,
                startTime=start_ms,
                limit=200,
            )
            events = resp.get("events", [])
            total_events += len(events)
            for ev in events:
                msg = str(ev.get("message") or "").strip()
                low = msg.lower()
                if any(k in low for k in ("error", "oom", "killed", "unhandled", "exception", "fatal")):
                    error_lines.append(msg[:240])
        except ClientError:
            pass
    return {
        "logGroups": matched_groups,
        "eventsInspected": total_events,
        "errorMatches": error_lines[:20],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Level 2 Live AWS Lambda MicroVM Load Test")
    parser.add_argument("--stack", default="AwsWarriorDev", help="Target CloudFormation stack (default: AwsWarriorDev)")
    parser.add_argument("--region", default="us-east-1", help="AWS region")
    parser.add_argument("--bots", type=int, default=50, help="Concurrent bots (default: 50)")
    parser.add_argument("--duration", type=int, default=25, help="Duration in seconds per WSS phase (default: 25)")
    parser.add_argument("--hz", type=int, default=10, help="Bot state update frequency Hz (default: 10)")
    parser.add_argument("--active-fraction", type=float, default=1.0, help="Fraction of bots moving/fighting (0.0-1.0, default: 1.0)")
    parser.add_argument("--no-compress", action="store_true", help="Disable deflate-raw negotiation for A/B comparison")
    parser.add_argument("--room", default="cloudlands", help="Target roomId")
    parser.add_argument("--keep-running", action="store_true", help="Do not suspend MicroVM if started by this test")
    args = parser.parse_args()

    if args.stack.lower() in ("awswarrior", "cloudprojectmarkercdk", "cloudprojectmarkercdkstateful"):
        print(f"Refusing to run load test against production stack '{args.stack}'. Use AwsWarriorDev.", file=sys.stderr)
        return 2

    cfn = boto3.client("cloudformation", region_name=args.region)
    lam = boto3.client("lambda", region_name=args.region)
    vm_client = boto3.client("lambda-microvms", region_name=args.region)
    logs_client = boto3.client("logs", region_name=args.region)

    stack = cfn.describe_stacks(StackName=args.stack)["Stacks"][0]
    outputs = {o["OutputKey"]: o["OutputValue"] for o in stack.get("Outputs", [])}
    image_arn = outputs["MultiplayerMicrovmImageArn"]
    mp_fn_name = cfn.describe_stack_resource(
        StackName=args.stack,
        LogicalResourceId="MultiplayerControlFunction",
    )["StackResourceDetail"]["PhysicalResourceId"]

    # Check initial MicroVM state and image config
    img_info = vm_client.get_microvm_image(imageIdentifier=image_arn)
    existing_vms: List[Dict[str, Any]] = []
    next_tok = None
    while True:
        kw: Dict[str, Any] = {"imageIdentifier": image_arn}
        if next_tok:
            kw["nextToken"] = next_tok
        page = vm_client.list_microvms(**kw)
        for v in page.get("microvms", []):
            if v.get("state") in ("RUNNING", "SUSPENDED", "CREATING"):
                existing_vms.append(v)
        next_tok = page.get("nextToken")
        if not next_tok:
            break

    started_by_test = len(existing_vms) == 0
    test_start_ms = int(time.time() * 1000)

    total_keys = args.bots + 1  # +1 for overflow check
    temp_users: List[Tuple[str, str]] = []
    launched_vm_ids: set[str] = set()

    try:
        # 1. Generate synthetic Cognito user identities (no DB pollution)
        run_tag = secrets.token_hex(4)
        for i in range(1, total_keys + 1):
            email = f"mp-lt-{run_tag}-{i:03d}@example.invalid"
            sub = f"lt-{run_tag}-{i:03d}"
            temp_users.append((email, sub))

        herd_users = temp_users[: args.bots]
        overflow_user = temp_users[-1]

        # 2. Phase 2A: Thundering Herd concurrent POST /Prod/mp/join
        herd_t0 = time.perf_counter()
        joins: List[Dict[str, Any]] = []
        latencies_ms: List[float] = []
        first_attempt_counts: Dict[str, int] = {}
        final_status_counts: Dict[str, int] = {}
        retries_total = 0

        with ThreadPoolExecutor(max_workers=min(50, len(herd_users))) as pool:
            futs = [pool.submit(_invoke_join, lam, mp_fn_name, email, sub, args.room) for email, sub in herd_users]
            for fut in as_completed(futs):
                code, body, ms, statuses = fut.result()
                latencies_ms.append(ms)
                first_key = str(statuses[0] if statuses else code)
                first_attempt_counts[first_key] = first_attempt_counts.get(first_key, 0) + 1
                final_status_counts[str(code)] = final_status_counts.get(str(code), 0) + 1
                retries_total += max(0, len(statuses) - 1)
                if code == 200 and body.get("wsUrl") and body.get("joinTicket"):
                    launched_vm_ids.add(str(body.get("microvmId") or ""))
                    joins.append(
                        {
                            "wsUrl": body["wsUrl"],
                            "protocols": body.get("protocols") or [],
                            "joinTicket": body["joinTicket"],
                            "playerId": body["playerId"],
                        }
                    )

        herd_wall_ms = round((time.perf_counter() - herd_t0) * 1000.0, 1)

        # Mint overflow ticket
        ov_code, ov_body, _, _ = _invoke_join(lam, mp_fn_name, overflow_user[0], overflow_user[1], args.room)
        overflow_join = None
        if ov_code == 200 and ov_body.get("wsUrl") and ov_body.get("joinTicket"):
            launched_vm_ids.add(str(ov_body.get("microvmId") or ""))
            overflow_join = {
                "wsUrl": ov_body["wsUrl"],
                "protocols": ov_body.get("protocols") or [],
                "joinTicket": ov_body["joinTicket"],
                "playerId": ov_body["playerId"],
            }

        # Verify actual active MicroVMs & inspect memory tier of active VM
        active_vms_after: List[Dict[str, Any]] = []
        vm_detail: Dict[str, Any] = {}
        page = vm_client.list_microvms(imageIdentifier=image_arn)
        for v in page.get("microvms", []):
            if v.get("state") in ("RUNNING", "SUSPENDED", "CREATING"):
                active_vms_after.append({"id": v.get("microvmId"), "state": v.get("state")})
        primary_vm_id = next(iter(launched_vm_ids), "")
        if primary_vm_id:
            try:
                info = vm_client.get_microvm(microvmIdentifier=primary_vm_id)
                vm_detail = {
                    "microvmId": primary_vm_id,
                    "state": info.get("state"),
                    "memorySizeInMB": info.get("memorySizeInMB"),
                    "vCpuCount": info.get("vCpuCount"),
                }
            except ClientError:
                pass

        # 3. Phase 2B: Live Direct TLS WSS 50-bot stress via Node load-test.mjs
        repo_root = Path(__file__).resolve().parents[3]
        node_script = repo_root / "src" / "MultiplayerServer" / "load-test.mjs"
        node_cmd = [
            "node",
            str(node_script),
            "--mode=live",
            f"--bots={args.bots}",
            f"--duration={args.duration}",
            f"--hz={args.hz}",
            f"--active-fraction={args.active_fraction}",
        ]
        if args.no_compress:
            node_cmd.append("--no-compress")
        proc = subprocess.run(
            node_cmd,
            input=json.dumps({"joins": joins, "overflowJoin": overflow_join}),
            capture_output=True,
            text=True,
            timeout=max(180, args.duration * 3 + 90),
        )
        if proc.returncode != 0:
            print(f"Node live WSS driver failed (rc={proc.returncode}):\n{proc.stderr}", file=sys.stderr)
            return 1
        wss_report = json.loads(proc.stdout.strip())

        # Give CloudWatch Logs 3 seconds to flush before checking errors
        time.sleep(3.0)
        cw_check = _check_microvm_logs(logs_client, args.stack, test_start_ms)

        report = {
            "stack": args.stack,
            "region": args.region,
            "imageVersion": img_info.get("latestActiveImageVersion"),
            "microvm": vm_detail,
            "startedFromCold": started_by_test,
            "activeMicrovmsObserved": active_vms_after,
            "distinctMicrovmIdsJoined": len(launched_vm_ids),
            "phase2A_thunderingHerd": {
                "concurrentRequests": len(herd_users),
                "wallClockMs": herd_wall_ms,
                "firstAttemptStatuses": first_attempt_counts,
                "finalStatuses": final_status_counts,
                "totalRetries": retries_total,
                "joinLatencyMs": _summarize(latencies_ms),
                "singleMicrovmLockHeld": len(launched_vm_ids) == 1 and len(active_vms_after) <= 1,
            },
            "phase2B_liveWss": wss_report,
            "cloudWatchLogCheck": cw_check,
        }
        print(json.dumps(report, indent=2))
        return 0
    finally:
        # Suspend MicroVM if started from cold by this load test to keep Dev cost near $0
        if started_by_test and not args.keep_running and launched_vm_ids:
            for vmid in launched_vm_ids:
                if vmid:
                    try:
                        vm_client.suspend_microvm(microvmIdentifier=vmid)
                    except Exception:
                        pass


if __name__ == "__main__":
    raise SystemExit(main())
