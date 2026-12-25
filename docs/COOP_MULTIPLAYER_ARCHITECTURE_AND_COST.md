# Co-op Multiplayer Architecture, Fault Isolation & Deep Costing Analysis

This document explains how **The Legend of AWS Warrior V2 Co-op Multiplayer** (powered by **AWS Lambda MicroVMs**) isolates failures so AWS assignments are never blocked, how instructors govern room count and running hours, and what every AWS billing line item costs under realistic and worst-case classroom loads.

---

## 1. Security & Fault-Isolation Architecture

Co-op Multiplayer is physically decoupled from AWS assignment grading, credential storage, and marks:

```mermaid
flowchart LR
    Browser["Browser (game-v2.html)<br/>?solo=1 | Safe Mode Toggle | 3-Error Circuit Breaker"]

    subgraph Standalone["Core AWS Assignment Path (Isolated)"]
        APIGW["API Gateway /Prod/* + /ws<br/>(Cognito Auth, Grader, Marks, Save)"]
        Grader["Python 3.14 Durable Grader + Platform APIs"]
        CoreDB["DynamoDB (AwsAccountTable, PassedTestTable, TaskStateTable)"]
    end

    subgraph ControlPlane["Co-op Control Plane (Optional)"]
        JoinAPI["POST /Prod/mp/join · GET /Prod/mp/status<br/>(Cognito Bearer JWT required)"]
        ControlFn["MultiplayerControlFunction (Python 3.14)<br/>__config__ Kill-Switch · Allowed Rooms · Active Hours · VM Cap"]
        RoomDB["DynamoDB MultiplayerRoomTable<br/>__config__ + roomId -> microvmId (opaque SHA-256 playerId)"]
    end

    subgraph DataPlane["Co-op Game Engine (Lambda MicroVM · ARM64)"]
        MicroVM["Node.js 22 MicroVM Room Server<br/>HTTP_INGRESS direct wss:// (<vm>.microvms.us-east-1.amazonaws.com/mp)<br/>10 Hz Snapshot Tick · AFK 4408 Disconnect · Zero AWS DB/S3 IAM"]
    end

    Browser -->|"Always available: Solo play, Setup, Check, Marks, Voice"| APIGW --> Grader --> CoreDB
    Browser -.->|"1 req/session (bypasses /Prod/ during gameplay)"| JoinAPI --> ControlFn --> RoomDB
    ControlFn -.->|"RunMicrovm / ResumeMicrovm / CreateMicrovmAuthToken / TerminateMicrovm"| MicroVM
    Browser -.->|"Direct TLS wss:// (no API Gateway hop)"| MicroVM
```

**Isolation Guarantees:**
- **Zero IAM blast radius (`MultiplayerMicrovmExecRole`):** The MicroVM room container can only write to its own CloudWatch Logs group (`/aws/lambda/microvms/<stack>-mp-room`). It has **zero permissions** to read or write `AwsAccountTable`, `PassedTestTable`, `FailedTestTable`, `TaskStateTable`, `GameSourceBucket`, `TestResultBucket`, or Cognito User Pools.
- **Opaque identity & short-lived tokens:** `MultiplayerControlFunction` hashes student emails into an opaque 12-character `playerId` (`sha256(email:aws-warrior-mp)[:12]`) and issues scoped 60-minute `lambda-microvms` proxy tokens + HMAC-SHA256 room join tickets (`roomSecret` never leaves the control plane/MicroVM).
- **Additive overlay:** Core questing, setup, checking, retry, S3 pytest HTML reports, and `/tasks.html` never wait on or read from the Co-op socket.

---

## 2. 5-Layer Backward-Compatible Standalone Support

If any unknown Co-op bug, browser compatibility glitch, or MicroVM hiccup occurs during a live class or exam, **5 independent fallback layers** keep every student unblocked:

| Layer | Trigger / Control | Scope | How It Protects Assignments | Recovery Time |
|---|---|---|---|---|
| **1. Default Solo / Exam Builds** | `-c multiplayer=false` (default) or `-c mode=exam` | Entire stack | Omits `CfnMicrovmImage`, `MultiplayerControlFunction`, and `MultiplayerRoomTable` completely. Zero Co-op JS runs (`multiplayerEnabled = false`). | Stack deploy |
| **2. Standalone Portal** | Visit `/tasks.html` or `/marks.html` | Per student | Pure HTML/vanilla JS task runner & marks viewer with zero 3D engine and zero WebSocket multiplayer code. Linked inside Co-op dialog (`Standalone Tasks Portal`). | Immediate (`0s`) |
| **3. URL & UI Escape Hatch** | Append `?solo=1` (or `?mp=0` / `?coop=0`) or uncheck Co-op in `#mp-button` | Per student | `?solo=1` hard-skips `MultiplayerClient` and `RemotePlayerManager` at startup (zero `/Prod/mp/*` or `wss://` traffic, displays `Solo Mode`). Linked from `/tasks.html` (`Play V2 (Solo Mode)`). | Instant reload (`<1s`) |
| **4. 3-Error Client Circuit Breaker** | Automatic via [`MultiplayerFaultGuard`](../web-game/v2/multiplayer-client.js) | Per browser session | Isolates snapshot/NPC/damage/frame exceptions inside a 60s window. After **3 errors**, trips into **`Co-op: Safe Solo`**, disconnects Co-op, clears `_mpServerState`, and restores full local solo combat & grading immediately. | Automatic (`<100ms`) |
| **5. Instructor Global Kill-Switch** | `python3 src/StatefulGrader/scripts/manage_multiplayer.py disable --stack <StackName>` | All students in stack | Sets `MultiplayerRoomTable[__config__].enabled = false` and invokes `mp_sweep` to terminate active MicroVMs. `/mp/status` returns `enabled: false, standalone: true`; `/mp/join` returns HTTP `403` (`disabledByAdmin: true`), stopping all browser reconnect loops without a CDK redeploy. | **~2 seconds** |

### Emergency Classroom Runbook
If students report any issue with shared monsters or remote rendering during an assignment:
1. Tell affected students immediately: *"Click **Co-op -> uncheck Enable Co-op** or open `https://<domain>/?solo=1` (or `/tasks.html`) and continue."*
2. Run the global kill-switch across the entire class in 2 seconds:
   ```bash
   python3 src/StatefulGrader/scripts/manage_multiplayer.py disable \
     --stack AwsWarrior \
     --notice "Co-op paused for class; continue in solo mode."
   ```
3. Inspect state without leaking `roomSecret`:
   ```bash
   python3 src/StatefulGrader/scripts/manage_multiplayer.py status --stack AwsWarrior
   ```
4. Once resolved, re-enable live (no redeploy required):
   ```bash
   python3 src/StatefulGrader/scripts/manage_multiplayer.py enable --stack AwsWarrior --clear-overrides
   ```

---

## 3. Room Governance & Idle Cost Protections

- **Single Shared Class Room (Default):** `MP_ALLOWED_ROOMS=cloudlands` and `MP_MAX_ACTIVE_MICROVMS=1` enforce **at most 1 MicroVM** (50 concurrent students in [`world-sim.mjs`](../src/MultiplayerServer/world-sim.mjs)). Any arbitrary room code is coerced server-side to `cloudlands` (`roomCoerced: true`), and `#mp-dialog` displays a read-only room badge.
- **Curated Room Picker Mode:** Setting `-c mpAllowedRooms=cloudlands,section-a,section-b` automatically switches `#mp-dialog` to a `<select>` dropdown (`#mp-room-select`) listing live states (`Live` / `Standby` / `Empty`) while still capping concurrent MicroVMs via `MP_MAX_ACTIVE_MICROVMS` (ignoring `TERMINATED` records).
- **Idle-Tab & AFK Defeat Protection:**
  - `server.mjs` ignores periodic keepalive `ping` frames and identical stationary `state` frames when measuring player activity; after `MP_AFK_TIMEOUT_MS` (`900000` = 15 min default), idle sockets close with `4408` and suspend client auto-reconnect until keypress/click.
  - `multiplayer-client.js` pauses inactive background tabs (`document.hidden`) after `HIDDEN_PAUSE_MS` (`120000` = 2 min) and automatically rejoins on tab focus.
  - Once all players disconnect/pause, AWS suspends compute after `MP_MAX_IDLE_SECONDS` (`600`s = 10 min; `$0` compute while suspended) and terminates after `MP_SUSPENDED_SECONDS` (`1800`s = 30 min), with a hard session lifetime ceiling of `MP_MAX_DURATION_SECONDS` (`14400`s = 4 hours).
- **Lab Hours & Nightly Sweep:** `-c mpActiveHours=08:00-22:00+08:00` blocks off-hours joins (`403` `closed: true`, stopping client retries), and `-c 'mpShutdownCron=cron(0 15 * * ? *)'` attaches an EventBridge Rule triggering `mp_sweep` (`forceTerminate: true`).

### 3.1 Display-Name XSS Protection, Per-Key Caching & Configurable Blocklist (Option C)

Student Co-op display names are protected in three layers inside [`multiplayer_handler/app.py`](../src/StatefulGrader/multiplayer_handler/app.py) and re-sanitized in the MicroVM (`auth.mjs` / `world-sim.mjs`) and UI (`.textContent` + Canvas `fillText`, zero `innerHTML`):

1. **Per-Key Persistent Profile Cache (`MultiplayerRoomTable["__profile__#<playerId>"]`, no TTL, no raw email):**
   - When a student reconnects with their existing approved display name or omits `displayName`, `POST /mp/join` returns the saved approved name immediately (`0` Bedrock calls, `$0`) and restores it automatically across browsers/devices.
2. **Layer 1 (`$0` Local Allowlist, Configurable 3-Layer Blocklist & Daily Quota):**
   - Unicode NFC normalizes input, rejects control/BiDi/zero-width/combining Zalgo marks, restricts characters to `2–20` `[A-Za-z0-9 _-]` + CJK Ideographs, blocks URL/script keywords and AWS key shapes, and applies leetspeak/separator folding against **three merged blocklist sources**:
     1. Built-in reserved-role (`admin`, `instructor`, `teacher`, `staff`, etc.) and profanity defaults (unless `replaceDefaultBlocklist` is enabled).
     2. Deploy-time `-c mpNameBlocklist="term1,term2"` (`MP_NAME_BLOCKLIST` env var).
     3. Runtime DynamoDB `MultiplayerRoomTable["__config__"].blockedNameTerms` updated live in ~2 seconds via `manage_multiplayer.py blocklist`.
   - Prefixing any custom term with `exact:` enforces whole-word matching only. Rate-limits name changes per student (`MP_NAME_MAX_CHANGES_PER_DAY=5`, HTTP `429` when exceeded).
3. **Layer 2 (Amazon Bedrock Guardrails `ApplyGuardrail` — Changed Names Only):**
   - When `-c mpNameGuardrail=true` (default when `multiplayer=true`), CDK provisions `AWS::Bedrock::Guardrail` + an immutable numbered `AWS::Bedrock::GuardrailVersion` (NEVER `DRAFT`) filtering `HATE`/`INSULTS`/`SEXUAL`/`VIOLENCE`/`MISCONDUCT` (`HIGH`), `PROFANITY`, custom non-`exact:` `mpNameBlocklist` words, and PII (`EMAIL`, `PHONE`, `CREDIT_DEBIT_CARD_NUMBER`, `AWS_ACCESS_KEY`, `AWS_SECRET_KEY`). `outputScope="INTERVENTIONS"` keeps logs clean.
   - `MultiplayerControlFunction` calls standalone `ApplyGuardrail` **only when a student submits a new/changed display name that passes Layer 1**, costing `<$0.01/month` class-wide (`$0` on normal reconnects). Pass `-c mpNameGuardrail=false` on restricted accounts.

```bash
# View current runtime blocklist and saved profile count
python3 src/StatefulGrader/scripts/manage_multiplayer.py blocklist --stack AwsWarrior --show

# Add / remove live custom terms (~2s effective immediately across all rooms, invalidating matching cached names)
python3 src/StatefulGrader/scripts/manage_multiplayer.py blocklist --stack AwsWarrior --add "customterm1,exact:tutor2"
python3 src/StatefulGrader/scripts/manage_multiplayer.py blocklist --stack AwsWarrior --remove "customterm1"

# Reset (and optionally lock) an abusive student's saved display name back to Warrior-XXXX
python3 src/StatefulGrader/scripts/manage_multiplayer.py reset-name --stack AwsWarrior --email student@example.edu --lock
```

---

## 4. Deep Costing Analysis (`us-east-1`)

All rates below reflect **US East (N. Virginia / `us-east-1`)** pricing with ARM64 Graviton MicroVMs (`2:1` memory-to-vCPU baseline ratio, auto-bursting up to `4x` when saturated).

### 4.1 AWS Service Unit Rates

| Service | Resource / Meter | `us-east-1` Rate | How Co-op Uses It |
|---|---|---|---|
| **Lambda MicroVMs** | ARM64 vCPU (active) | **`$0.0000276944 / vCPU-sec`** (`$0.0997 / vCPU-hr`) | 0.5 vCPU baseline (`1024 MiB`) or 0.25 vCPU (`512 MiB`) while `RUNNING`; **`$0` when `SUSPENDED` or `TERMINATED`**. |
| **Lambda MicroVMs** | ARM64 Memory (active) | **`$0.0000036667 / GB-sec`** (`$0.0132 / GB-hr`) | 1 GB (`1024 MiB`, default) or 0.5 GB (`512 MiB`). |
| **Lambda MicroVMs** | Snapshot Storage | **`$0.08 / GB-month`** | MicroVM rootfs image (1-week min retention) + suspended memory snapshots. |
| **Lambda MicroVMs** | Snapshot Read / Write | **`$0.00155 / GB`** read · **`$0.0038 / GB`** write | Start/resume reads image snapshot; suspend writes state snapshot (tiny fractions of a cent per session). |
| **API Gateway REST** | `/Prod/mp/join`, `/Prod/mp/status` | **`$3.50 / 1M` requests** | Join/reconnect + dialog open ONLY. **Gameplay sync does NOT traverse API Gateway.** |
| **AWS Lambda** | `MultiplayerControlFunction` (512 MB) | `$0.20 / 1M` req + `$0.0000166667 / GB-s` | Invoked once per join/status/sweep (~50-200 ms warm). Negligible (`<$0.01 / month`). |
| **Amazon Bedrock Guardrails** | `ApplyGuardrail` (`mpNameGuardrail=true`) | `$0.07 / 1K` units content + `$0.10 / 1K` units PII (`$0` word filters; `1` unit/call) | Called **only on new/changed names** (`$0` on repeat joins via `__profile__#*` cache). `<$0.01 / mo`. |
| **DynamoDB** | `MultiplayerRoomTable` (On-Demand) | `$0.125 / 1M` RRU · `$0.625 / 1M` WRU | 1–2 Reads per join/status; 1 Write per cold MicroVM launch or approved name change (`<$0.001 / month`). |
| **CloudWatch Logs** | Log ingestion + storage (14-day retention) | `$0.50 / GB` ingest · `$0.03 / GB-month` | Startup/join/termination lifecycle logs (`<1 MB / lab` = `<$0.01 / month`). |
| **AWS Data Transfer Out** | MicroVM -> Internet egress | **`$0.00`** (first 100 GB/mo account-wide free tier) · **`$0.09 / GB`** above 100 GB/mo | `10 Hz` WebSocket snapshots from `server.mjs`. **Dominant variable cost only if many players crowd one map simultaneously.** |
| **EventBridge Scheduler / Rule** | Optional `mpShutdownCron` | `$0.00` (1 rule/day = ~30 invocations/mo) | Nightly termination sweep. |

### 4.2 Per-Hour & Monthly Compute Rates per Active Room

| Baseline Tier (`mpMinMemoryMiB`) | Baseline Spec (2:1) | Hourly Rate | Weekly Class (`16 hrs/mo`) | Daily 8h Lab (`160 hrs/mo`) | 24/7 Ceiling (`720 hrs/mo`) | 4x Burst Ceiling (`hr / 720h`) |
|---|---|---|---|---|---|---|
| **Default (`1024 MiB`)** | `0.5 vCPU + 1.0 GB RAM` | **`$0.06305 / hr`** | **`$1.01 / mo`** | **`$10.09 / mo`** | **`$45.40 / mo`** | `$0.2522 / hr` (`$181.58 / mo`) |
| **Economy (`512 MiB`)** | `0.25 vCPU + 0.5 GB RAM` | **`$0.03153 / hr`** | **`$0.50 / mo`** | **`$5.04 / mo`** | **`$22.70 / mo`** | `$0.1261 / hr` (`$90.79 / mo`) |

> **Why single-room Node.js stays near baseline (even at 100–150 students):** `CoopWorldSim` is a single-threaded event loop processing JSON coordinates for up to **`150` players** in one room (`MAX_PLAYERS_PER_ROOM = 150`, live-benchmarked at `105.4 MiB` RSS and `10.0%` of 1 CPU core at 150 crowded bots). Real compute billing tracks the baseline rate closely, and each active session is capped at `4 hours` (`MP_MAX_DURATION_SECONDS=14400` = **`$0.252`** @ `1024 MiB` / **`$0.126`** @ `512 MiB`).

### 4.2.1 Official AWS Lambda MicroVMs `HTTP_INGRESS` Bandwidth & Connection Quotas

![AWS Lambda MicroVMs FinOps and Official HTTP_INGRESS Scaling Tiers](images/part9_chart_03_microvm_quotas_and_monthly_cost.jpg)

Per AWS Lambda MicroVMs documentation, `HTTP_INGRESS` enforces **`2 MB/s` sustained** (`10 MB` burst) **per peak vCPU** (inbound + outbound combined) and **`150 + 50/additional peak vCPU`** concurrent connections (up to **`600`** max):

| `mpMinMemoryMiB` (Baseline) | Peak Memory / vCPU (`4x`) | `HTTP_INGRESS` Sustained Cap | Burst | Max Concurrent Connections | Option B Capacity (`v18.0` Compact + Spatial AOI) |
|---|---|---|---|---|---|
| **`512 MiB`** (`0.25 vCPU`) | `2 GB` / `1 vCPU` | **`2 MB/s`** | `10 MB` | **`150`** | Up to **~90** crowded / **~110** split |
| **`1024 MiB`** (`0.5 vCPU`, default) | `4 GB` / `2 vCPU` | **`4 MB/s`** | `20 MB` | **`200`** | **`150`** crowded in **1 room** (`3.29 MB/s` live-verified @ `150`!) |
| **`2048 MiB`** (`1 vCPU`) | `8 GB` / `4 vCPU` | **`8 MB/s`** | `40 MB` | **`300`** | Up to **`250+`** (raise `MP_MAX_PLAYERS_PER_ROOM`) |
| **`4096 MiB`** (`2 vCPU`) | `16 GB` / `8 vCPU` | **`16 MB/s`** | `80 MB` | **`500`** | Up to **`450+`** |
| **`8192 MiB`** (`4 vCPU`) | `32 GB` / `16 vCPU` | **`32 MB/s`** | `160 MB` | **`600`** *(hard ceiling)* | Up to **`550+`** |

### 4.3 Measured Wire Bandwidth & Data Transfer (Option B: Compact Snapshots + Nearest-25 Spatial AOI)

![Live AWS Lambda MicroVM Load Test Latency and Bandwidth vs AWS 4.0 MB/s Cap](images/part9_chart_01_live_aws_loadtest_evolution.jpg)

![Option B Client WebGL Draw Calls and Bounded Spatial AOI Snapshot Payload Scaling](images/part9_chart_02_webgl_and_payload_scaling.jpg)

Measured directly against live `AwsWarriorDev` (`v18.0`, `1024 MiB`) and isolated local server runs:
- **Client -> Server (`sendState`):** `176 B` per moving frame (suppressed automatically when stationary), max `1.76 KB/s` (~`6.34 MB/hr` per active player). **Inbound AWS data transfer is `$0.00`.**
- **Server -> Client (`snapshot`):** Small maps (`<= 15` players) send full `10 Hz` snapshots; maps `> 15` send compact player/monster payloads; maps `> 20` adapt to `5 Hz` snapshots (keeping `10 Hz` physics); maps `> 25` apply **per-client nearest-`25` Spatial AOI** plus `1 Hz` minimap dots and `ws.bufferedAmount > 64 KiB` backpressure skipping:

| Map Crowd Scenario (Option B `v18.0`) | Bytes / Snapshot / Player | Aggregate Outbound | Egress / Hour (All Players) | Live AWS Ping RTT (`p50` / `p99`) |
|---|---|---|---|---|
| **5 students on same map** (`10 Hz`, full) | `5,196 B` | `0.26 MB/s` | **`0.94 GB / hr`** | `~210 ms` / `~225 ms` |
| **100 students evenly split across 4 maps** (`5 Hz`, AOI `25`) | `3,344 B` | **`1.70 MB/s`** *(43% of `4 MB/s` cap)* | **`5.99 GB / hr`** | **`223.2 ms` / `233.5 ms`** |
| **100 students ALL crowded on Village** (`5 Hz`, AOI `25`) | `4,235 B` | **`2.07 MB/s`** *(52% of `4 MB/s` cap)* | **`7.28 GB / hr`** | **`211.9 ms` / `231.9 ms`** |
| **150 students evenly split across 4 maps** (`5 Hz`, AOI `25`, **Live AWS**) | `3,559 B` | **`2.54 MB/s`** *(63% of `4 MB/s` cap)* | **`8.92 GB / hr`** | **`224.3 ms` / `237.7 ms`** |
| **150 students ALL crowded on Village** (`5 Hz`, AOI `25`, **Live AWS**) | `4,353 B` | **`3.29 MB/s`** *(82% of `4 MB/s` cap)* | **`11.56 GB / hr`** | **`208.7 ms` / `234.1 ms`** |

> **Key FinOps & Capacity Insight:** Compared to naive $O(N^2)$ `10 Hz` broadcasts (`25.06 GB/hr` at 50 crowded players, throttling at AWS's `4.0 MB/s` cap with `14,325 ms` p99 RTT), Option B cut bandwidth per player by **~85% at scale**—and our December 2026 **Compress-Once Shared Delta (`v20261225-91`)** upgrade below cuts live AWS classroom wire egress by an additional **66% to 90%** while slashing MicroVM CPU and RAM.

### 4.3.1 Compress-Once Shared Delta Broadcast (`v20261225-91` — Live AWS MicroVM & CloudWatch Benchmarks)

![AWS Lambda MicroVMs Compress-Once Shared Delta Broadcast Architecture](images/aws_warrior_v2_part7_compress_once_delta_architecture.jpg)

![Live AWS Lambda MicroVM Benchmarks and Amazon CloudWatch Telemetry](images/part7_chart_delta_compression_comparison.jpg)

Instead of per-socket `perMessageDeflate` (`750` independent zlib deflates/sec and `~150 MiB` zlib context RAM at 150 players) or per-client AOI re-serialization, `server.mjs` (`perMessageDeflate: false`) computes **one** per-map delta per active tick (skipping stationary entities and emitting `0 B` on quiet ticks), calls `JSON.stringify()` **once**, compresses **once** with `zlib.deflateRawSync(buf, { level: 1 })` (for payloads `>= 256 B`), and fans out that **single pre-compressed binary Buffer** to all `deflate-raw`-capable sockets (`5.0` ops/sec total at 150 players). Browsers decode binary frames natively via `DecompressionStream("deflate-raw")` in a strict FIFO queue and send inbound delta `sendState()` frames (`0 B` stationary, `~65 B` moving).

Measured directly on live `AwsWarriorDev` (`1024 MiB` ARM64, `us-east-1`, HK ↔ `us-east-1` direct TLS `wss://`) with real Amazon CloudWatch Logs (`/aws/lambda/microvms/<stack>-mp-room`) and Metrics:

| Live AWS Scenario (`1024 MiB` ARM64) | `v18.0` Option B (AOI 25) | **`v20261225-91` Compress-Once Shared Delta** | Savings | Live ARM64 CPU / RSS (CloudWatch) | Live `p50 / p99` RTT | Egress Cost (`$0.09/GB`) |
|---|---|---|---|---|---|---|
| **150 Village — 100% Moving** *(ALL 150 visible)* | `3.29 MB/s` (`11.56 GB/hr`) | **`2.98 MB/s` (`10.47 GB/hr`)** | **`-9.4%`** *(6x more peers)* | **`9.5%` CPU · `77.9 MiB` RSS · `5.0` ops/s** | `224.1` / `248.5 ms` | `$0.94 / hr` |
| **150 4-Map Split — 100% Moving** | `2.54 MB/s` (`8.92 GB/hr`) | **`0.86 MB/s` (`3.03 GB/hr`)** | **`-66.0%`** | **`12.1%` CPU · `85.0 MiB` RSS** | `225.5` / `237.9 ms` | **`$0.27 / hr`** |
| **150 Village — 25% Active Classroom Mix** | `3.29 MB/s` (`11.56 GB/hr`) | **`0.90 MB/s` (`3.18 GB/hr`)** | **`-72.5%`** | **`5.6%` CPU · `85.6 MiB` RSS · `5.0` ops/s** | `220.2` / `230.6 ms` | **`$0.29 / hr`** |
| **150 4-Map Split — 25% Active Classroom Mix** | `2.54 MB/s` (`8.92 GB/hr`) | **`0.36 MB/s` (`1.25 GB/hr`)** | **`-86.0%`** | **`6.3%` CPU · `85.8 MiB` RSS** | `207.7` / `222.6 ms` | **`$0.11 / hr`** |
| **100 Village — 25% Active Typical Class** | `2.07 MB/s` (`7.28 GB/hr`) | **`0.42 MB/s` (`1.49 GB/hr`)** | **`-79.5%`** | **`3.4%` CPU · `86.0 MiB` RSS** | `218.9` / `227.1 ms` | **`$0.13 / hr`** |
| **100 4-Map Split — 25% Active Typical Class** | `1.70 MB/s` (`5.99 GB/hr`) | **`0.17 MB/s` (`0.60 GB/hr`)** | **`-90.0%`** | **`4.1%` CPU · `85.8 MiB` RSS · `20.0` ops/s** | `218.4` / `226.4 ms` | **`$0.054 / hr`** |

- **CloudWatch Control Plane & DynamoDB Metrics (same 3-run window):** `MultiplayerControlFunction` logged `403` invocations (`0` errors, `0` throttles, `109.5 ms` warm avg); `MultiplayerRoomTable` consumed `2 RCU/join` and `0 RCU / 0 WCU` during live gameplay; `skippedBp=0` across every run.

#### Updated Zero-AWS-Free-Tier Monthly & Semester Costing (`v18.0` → `v20261225-91`, `us-east-1` ARM64)

Pricing AWS Data Transfer Out at `$0.09/GB` from GB #1 (strict Zero Free Tier), Compress-Once Shared Delta cuts total 100–150 student classroom bills by **`68%–80%`** and lets a single **`512 MiB` Economy MicroVM** (`$0.0315/hr`, `2.0 MB/s` cap, `150` max connections) host 100–149 classroom students cleanly:

| Classroom Profile (`25%` Active Mix) | Active Hrs | Wire Egress (`v18.0` → **New**) | Compute (`1024` / `512 MiB`) + Control | New Egress (`$0.09/GB`) | Total Zero Free Tier (`v18.0` → **New `1024 MiB`**) | **New `512 MiB`** *(Economy)* |
|---|---|---|---|---|---|---|
| **Idle / Break Month** | `0 h` | `0` → **`0 GB`** | `$0.08` | `$0.00` | `$0.08` → **`$0.08/mo`** | **`$0.08/mo`** |
| **One 2h Lecture — 100 students** *(4-map split)* | `2 h` | `12.0` → **`1.2 GB`** | `$0.14` / `$0.07` | **`$0.11`** | `$1.21` → **`$0.24`** (`-80%`) | **`$0.18`** |
| **One 2h Lecture — 150 students** *(4-map split)* | `2 h` | `17.8` → **`2.5 GB`** | `$0.14` / `$0.07` | **`$0.22`** | `$1.74` → **`$0.36`** (`-79%`) | **`$0.30`** |
| **Weekly Class — 100 students** *(4h/wk, split)* | `16 h/mo` | `95.8` → **`9.6 GB`** | `$1.11` / `$0.60` | **`$0.86`** | `$9.73` → **`$1.97/mo`** (`-80%`) | **`$1.47/mo`** |
| **Weekly Class — 150 students** *(4h/wk, split)* | `16 h/mo` | `142.7` → **`20.0 GB`** | `$1.11` / `$0.60` | **`$1.80`** | `$13.95` → **`$2.91/mo`** (`-79%`) | **`$2.40/mo`** |
| **Weekly Class — 150 students** *(4h/wk, Village)* | `16 h/mo` | `185.0` → **`50.9 GB`** | `$1.11` / `$0.60` | **`$4.58`** | `$17.76` → **`$5.69/mo`** (`-68%`) | **`$5.18/mo`** |
| **Daily 8h Open Lab — 100 students** *(split)* | `160 h/mo` | `958.4` → **`96.0 GB`** | `$10.29` / `$5.24` | **`$8.64`** | `$96.54` → **`$18.93/mo`** (`-80%`) | **`$13.88/mo`** |
| **Full 14-Week Semester — 100 students** *(4h/wk)* | `56 h` | `335.4` → **`33.6 GB`** | `$3.88` / `$2.12` | **`$3.02`** | `$34.07` → **`$6.90/term`** (`-80%`) | **`$5.14/term`** |

- **Per-Student Economics:** `$6.90` total for an entire 14-week semester of 100 students (`$0.07`/student on `1024 MiB`, `$5.14` on `512 MiB`).
- **With `100 GB/mo` AWS Free Tier:** Even a Daily 8h Open Lab with 100 students (`96.0 GB/mo`) pays `$0` egress (`$10.29/mo` on `1024 MiB` / `$5.24/mo` on `512 MiB`).

### 4.4 Full Classroom & Worst-Case Monthly Budget Table (`1024 MiB` vs. `512 MiB`)

Includes compute + API Gateway + DynamoDB/Lambda + logs + snapshot lifecycle (with AWS Data Transfer Out shown separately for transparency):

| Monthly Usage Profile | Active Hours / Mo | Compute (`1024 MiB`) | Compute (`512 MiB`) | Control Plane + Snapshots + Logs | Data Transfer Out (`100 GB/mo` Free Tier) | Total / Month (`1024 MiB`) | Total / Month (`512 MiB`) |
|---|---|---|---|---|---|---|---|
| **Idle / Break Month** (no classes, image kept) | `0 hrs` | `$0.00` | `$0.00` | `~$0.08` | `$0.00` (`0 GB`) | **`~$0.08 / mo`** | **`~$0.08 / mo`** |
| **Weekly Class** (1 room x 4h/wk, ~30 students split across maps) | `16 hrs` | `$1.01` | `$0.50` | `~$0.10` | `$0.00` (`~65 GB`) | **`~$1.11 / mo`** | **`~$0.60 / mo`** |
| **Daily 8h Open Lab, 1 Room** (`MP_ACTIVE_HOURS` + cron, light traffic) | `160 hrs` | `$10.09` | `$5.04` | `~$0.20` | `$0.00` (`<100 GB`) | **`~$10.29 / mo`** | **`~$5.24 / mo`** |
| **Daily 8h Open Lab, 1 Room** (heavy: 20 students on 1 map nonstop) | `160 hrs` | `$10.09` | `$5.04` | `~$0.20` | `~$74.97` (`933 GB`, `833 GB` billable) | **`~$85.26 / mo`** | **`~$80.21 / mo`** |
| **Daily 8h Open Lab, 3 Rooms** (`section-a/b/c`, light traffic) | `480 VM-hrs` | `$30.26` | `$15.13` | `~$0.50` | `$0.00` (`<100 GB`) + `$0.09/GB` excess | **`~$30.76 / mo`** (+ excess egress) | **`~$15.63 / mo`** (+ excess egress) |
| **Worst-Case 24/7 Unguarded, 1 Room** (no schedule/cron, active tabs) | `720 hrs` | `$45.40` *(4x burst cap `$181.58`)* | `$22.70` *(4x burst cap `$90.79`)* | `~$1.00` | Depends on active crowd | **`~$46.40 / mo`** *(compute + control)* | **`~$23.70 / mo`** *(compute + control)* |

- **Single 2-hour live lab** (25 students, split maps, ~7 GB): **`~$0.15`** (`1024 MiB`) / **`~$0.08`** (`512 MiB`).
- **Full 14-week weekly semester (`56 hrs`)**: **`~$3.90 / term`** (`$3.53` compute @ `1024 MiB`) / **`~$2.15 / term`** (`$1.77` compute @ `512 MiB`).
- Worst-case 24/7 unguarded billing is prevented in practice by `MP_AFK_TIMEOUT_MS`, hidden-tab pause, `MP_MAX_IDLE_SECONDS=600`, and `mpShutdownCron`.

### 4.5 Architecture Comparison: Why Lambda MicroVMs Wins

Compare running the exact **50-student × 10 Hz stateful co-op loop for 2 hours** and a **weekly 16 hrs/mo semester course (30 students)** across AWS options (`us-east-1`):

| Architecture | 2-Hour Heavy Class Cost (50 players, 10 Hz) | Monthly Cost (Weekly Course: 16 hrs/mo, 30 students) | Idle Month Cost (No Class) | Operational Complexity |
|---|---|---|---|---|
| **Lambda MicroVMs (Implemented, `1024 MiB` / `512 MiB`)** | **`$0.13`** / **`$0.06`** compute (`+$0` egress in free tier) | **`~$1.11 / mo`** / **`~$0.60 / mo`** | **`~$0.08/mo`** (image storage only) | Control Lambda + single managed image; auto-suspend/terminate |
| **API Gateway WebSocket + Lambda + DynamoDB** | **`$7.23+`** (`3.6M msgs/hr × 2h = 7.2M` WS msgs @ `$1/1M` + Lambda + DDB RCU/WCU) — **55x higher compute/msg cost** | **`~$35+ / mo`** (`~34.6M` WS msgs @ `$1/1M` + Lambda + DDB) | `$0` | Needs external tick driver (`Step Functions`/`ECS`) — Lambdas cannot hold 10 Hz room memory |
| **ECS Fargate (`0.5 vCPU, 1 GB`) + ALB (`24/7`)** | `$0.05` compute share | **`~$32 / mo`** fixed | **`~$32/mo` fixed minimum** (`ALB $16.40/mo + Fargate $15.70/mo`) | Requires VPC, target group health checks, task scale-to-zero automation |
| **Self-Managed EC2 (`t4g.small` `24/7` + ALB/TLS)** | `$0.03` compute share | **`~$12–$28 / mo`** fixed | **`~$12–$28/mo` fixed** | OS patching, cert renewal, systemd, manual idle stop/start |

---

## 5. CDK Configuration Recipes & Cost-Optimization Levers

### Deployment Presets
```bash
cd cdk
PYTHON_BIN=/path/to/venv/bin/python3 npm run build -- --voice --multiplayer

# 1. Default Safe Classroom Mode (1 shared room 'cloudlands', max 1 VM, 1024 MiB = $0.063/hr; ~$0.08/mo idle, ~$1.11/mo for 16h/mo weekly class)
npx cdk deploy -c voice=true -c multiplayer=true --parameters SecretHash='<secret>'

# 2. Economy + Scheduled Lab Hours + Nightly Shutdown Sweep (512 MiB = $0.032/hr; ~$0.60/mo weekly class, ~$5.24/mo daily 8h light lab)
npx cdk deploy -c voice=true -c multiplayer=true \
  -c mpMinMemoryMiB=512 \
  -c mpAllowedRooms=cloudlands \
  -c mpMaxActiveMicrovms=1 \
  -c mpMaxIdleSeconds=300 \
  -c mpSuspendedSeconds=900 \
  -c mpMaxDurationSeconds=10800 \
  -c mpAfkTimeoutSeconds=600 \
  -c mpActiveHours=08:00-22:00+08:00 \
  -c 'mpShutdownCron=cron(0 15 * * ? *)'

# 3. Curated Multi-Section Dropdown Picker + Custom Name Blocklist (3 rooms, max 3 VMs; ~$30.76/mo @ 1024 MiB or ~$15.63/mo @ 512 MiB for daily 8h light use)
npx cdk deploy -c voice=true -c multiplayer=true \
  -c mpAllowedRooms=cloudlands,section-a,section-b \
  -c mpMaxActiveMicrovms=3 \
  -c mpNameBlocklist="customword1,customword2" \
  -c mpNameMaxChangesPerDay=5
```

### Fill-First Bin-Packing Overflow & Scaling Beyond 150 Students
1. **Default Single-Room Packing (`1` VM up to `150` students):** With `mpAllowedRooms=cloudlands` and `mpMaxActiveMicrovms=2` (or higher), all students pack into `cloudlands` first (`1` VM only, `$0` for idle overflow capacity). Only if `cloudlands` reaches `150/150` (`4429 Room full`) does `MultiplayerControlFunction` mark `cloudlands` with a `45s` `fullUntil` hint and automatically open `cloudlands-2`—without overwriting the student's primary `localStorage` room preference, so subsequent sessions pack back into `cloudlands` first while `cloudlands-2` suspends to `$0` when empty.
2. **Client WebGL Draw-Call & Memory Budget (`remote-players.js`):** Remote peers disable `castShadow`, cap rendered models to the nearest `20` (`12` on Low quality) within `95` units, lazily instantiate FBX/GLB models/nameplates only when visible, and dispose distant peer meshes beyond `26` loaded models—keeping WebGL draw calls at `2,525` and geometries flat at `541` even at **150 players in Cloudlands Village**.
3. **MicroVM Image Rollout & 50-Version Quota Note:** After deploying a new `MultiplayerMicrovmImage` version, terminate any existing `SUSPENDED` room MicroVM (by its `MultiplayerRoomTable` ID) so the next join boots the new image version instead of resuming the older snapshot. AWS Lambda MicroVMs also enforces a **50-version-per-image** limit (`Status Code: 402`); prune older unused versions via `list_microvm_image_versions` + `delete_microvm_image_version` in CI/CD or active dev stacks.

---

## 6. Verification & 3-Level Load-Test Suite

- **Offline Unit Suites:**
  - `cd src/MultiplayerServer && npm test` (**14 passed**: join tickets, multi-contributor boss combat, AFK `4408`, backpressure guard, adaptive crowding, compact AOI, synced destructible props, 4-player Teams + filtered Team Chat, and Compress-Once Shared Map Broadcast + quiet-tick silence)
  - `cd src/StatefulGrader && pytest tests/ --ignore=tests/test_live_ws_integration.py --ignore=tests/test_live_multiplayer_integration.py` (**91 passed**: room lock/picker, `429` capacity cap, fill-first bin-packing overflow + `fullUntil` recovery, active hours, `mp_sweep`, runtime `__config__` kill-switch & `manage_multiplayer.py` CLI)
  - `cd web-game && node --test tests/*.test.mjs` (**436 passed**: `?solo=1` override, 3-error `MultiplayerFaultGuard`, admin pause UI, hidden-tab pause, `4429` automatic overflow retry, delta snapshot merging, inbound delta `sendState()`, native `DecompressionStream("deflate-raw")` FIFO decoding, remote shadow/culling checks)
  - `cd cdk && npm run check && npm test` (**17 passed**: `mpMinMemoryMiB`, governance env vars, EventBridge rule synthesis, `TeacherAdminApi`)
- **2-Browser Headless Chrome E2E:** `node web-game/tests/multiplayer-browser-integration.mjs` (**11 / 11 scenarios passed**)
- **3-Level Load-Test Suite:**
  - **Level 1 (Local Isolated Server, 150 Bots + 151st -> `4429`):** `node src/MultiplayerServer/load-test.mjs --mode=local --bots=150 --duration=15 --hz=10 --active-fraction=0.25`
  - **Level 2 (Live AWS `AwsWarriorDev` 150-Bot Thundering Herd + Direct TLS `wss://` + 151st -> `4429`):** `python3 src/StatefulGrader/scripts/load_test_multiplayer.py --stack AwsWarriorDev --bots 150 --duration 20 --hz 10 --active-fraction 0.25`
  - **Level 3 (Hybrid Real Chrome Three.js FPS / Draw Calls, 0 to 150 Players):** `node src/MultiplayerServer/load-test.mjs --mode=hybrid --duration=15`
- **Live AWS E2E:** `MP_STACK_NAME=AwsWarriorDev pytest src/StatefulGrader/tests/test_live_multiplayer_integration.py -v`
