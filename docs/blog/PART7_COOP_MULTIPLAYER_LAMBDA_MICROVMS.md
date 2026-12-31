> **Series:** Part 7 of 12 in **[The Legend of AWS Warrior](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/tree/main/docs/blog)** ([Read live on AWS Builder Center](https://builder.aws.com/content/3NdYVeIuVRJdsz3qsRUYeNDymhO/the-legend-of-aws-warrior-part-7-co-op-multiplayer-150-player-3d-rooms-on-aws-lambda-microvms)) — following [Part 6 (Inside the Serverless Durable Stateful Grader & Cross-Account IAM Roles)](https://builder.aws.com/content/3NchGsJJ6n1ku6g7NjY7A1CLOKd/the-legend-of-aws-warrior-part-6-durable-grader-python-314-stateful-grading-and-zero-key-iam-roles).

**By Cyrus Wong**
*AWS AI Hero | AWS AI User Group Hong Kong Leader | Programme Leader of Higher Diploma in Cloud and Data Centre Administration (IT114115), Hong Kong Institute of Information Technology (HKIIT)*

> **Summary:** Parts 5–6 covered single-player hands-on AWS missions and the Serverless Durable Stateful Grader. This post explains how we added **optional real-time 3D Co-op Multiplayer** to **[The Legend of AWS Warrior V2](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior)** using **AWS Lambda MicroVMs (`AWS::Lambda::MicrovmImage`)**, **Amazon Bedrock Guardrails (`ApplyGuardrail`)**, **Compress-Once Shared Delta Broadcast (`deflate-raw`)**, and a **5-layer classroom safety net** — supporting **up to 150 classmates in one shared room** (`150/150` live-verified on a single `1024 MiB` ARM64 MicroVM at **`0.90 MB/s`** crowded classroom mix / **`0.17 MB/s`** 100-player 4-map split, **`5.0` compress ops/sec**, **`77.9–85.8 MiB` RSS**, `222–248 ms` p99 RTT, `0` drops) with automatic fill-first overflow into `cloudlands-2` on the 151st student, scaling down to **`≈$0.08/month`** when idle.

![The Legend of AWS Warrior V2 — Real-Time Co-op Multiplayer with AWS Lambda MicroVMs](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/aws_warrior_v2_blog_part7_cover.jpg)

### Live Split-Screen Co-op Demo (AWS Lambda MicroVMs)

Watch two real players join the same live **AWS Lambda MicroVM** room side-by-side — forming a 4-player squad with private Team Chat, syncing weapon swaps, raised shields, and destructible props, and chaining Cloud Arts for a synchronized **`CO-OP KILL!`**:

<Youtube id="ehqubupAwFA" />

---

## 1. Why 10 Hz 3D Co-op Breaks API Gateway WebSockets (and Why AWS Lambda MicroVMs Wins)

Adding multiplayer to an educational cloud lab game sounds simple until you measure the traffic and failure modes of a real university lecture hall:

1. **Continuous Stateful Simulation (`10 Hz`)**: Classic API Gateway WebSockets plus stateless Lambda functions cannot keep 50–150 players, monsters and bosses across seven realms, 30-second damage-contributor windows, server-synced destructible world props, 4-player Teams, and 100 ms position interpolation in RAM — and pushing `10 Hz` state frames from 50 students through API Gateway WebSocket costs **`$1.00 / 1M` messages** plus DynamoDB RCU/WCU churn (**`$7.23+` for one 2-hour class**, **`≈$35+/month`**).
2. **ECS Fargate + ALB or Self-Managed EC2**: Keeping an Application Load Balancer plus an always-on container or EC2 instance running imposes a **`$12–$32/month` fixed floor** even during semester breaks when zero students are logged in — plus VPC subnets, health checks, and custom scale-to-zero scripts.
3. **Rule #1 in Education**: **Co-op bugs must NEVER block an AWS assignment or lab test.** If an instructor cannot disable multiplayer class-wide in seconds — or if a single JavaScript error breaks solo combat and grading — students lose lab marks.

**AWS Lambda MicroVMs (`us-east-1` ARM64)** solved all three constraints simultaneously:

| Architecture | 2-Hour Heavy Class Compute (50 Players, 10 Hz) | Weekly Course Compute + Control (16 hrs/mo, 30 Students) | Idle Month Cost (No Class) | Why It Fits or Fails 10 Hz Co-op |
| - | - | - | - | - |
| **AWS Lambda MicroVMs (`1024 MiB` / `512 MiB`)** | **`$0.13`** / **`$0.06`** *(+ egress)* | **`≈$1.11 / mo`** / **`≈$0.60 / mo`** *(+ egress; see Section 5)* | **`≈$0.08 / mo`** *(snapshot storage only)* | Stateful Node.js 22 RAM room server + direct TLS `wss://` ingress + automatic suspend/terminate |
| **API Gateway WebSocket + Lambda + DynamoDB** | **`$7.23+`** (`7.2M` WS msgs @ `$1/1M` + Lambda + DDB) | **`≈$35+ / mo`** (`≈34.6M` WS msgs + Lambda + DDB) | `$0.00` | **55× higher** compute/message cost + requires external tick driver |
| **ECS Fargate (`0.5 vCPU, 1 GB`) + ALB (`24/7`)** | `$0.05` compute share | **`≈$32 / mo`** fixed | **`≈$32 / mo` fixed floor** | Continuous ALB (`$16.40/mo`) + Fargate idle billing |
| **Self-Managed EC2 (`t4g.small` `24/7`) + ALB/TLS** | `$0.03` compute share | **`≈$12–$28 / mo`** fixed | **`≈$12–$28 / mo` fixed** | OS patching, TLS cert renewal, and custom idle shutdown |

Once the last student leaves (or pauses in an idle background tab), the MicroVM suspends automatically (`MP_MAX_IDLE_SECONDS=600`, `$0` compute while suspended) and terminates cleanly (`MP_SUSPENDED_SECONDS=1800`, hard max lifetime `MP_MAX_DURATION_SECONDS=14400` = 4 hours).

---

## 2. Zero-Blast-Radius Control Plane vs. Direct TLS Data Plane

To keep grading credentials, marks, and real-time socket traffic strictly isolated, Co-op Multiplayer is split into a lightweight **Control Plane Lambda** ([`src/StatefulGrader/multiplayer_handler/app.py`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/StatefulGrader/multiplayer_handler/app.py)) and an **IAM-isolated MicroVM Data Plane** ([`src/MultiplayerServer/`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/tree/main/src/MultiplayerServer)):

![Co-op Multiplayer Control Plane vs Direct TLS MicroVM Data Plane Architecture](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/aws_warrior_v2_part9_coop_microvms_architecture.jpg)

### 2.1 Control Plane (`MultiplayerControlFunction` + `MultiplayerRoomTable`)

- **Two Cognito-JWT-Authenticated Endpoints (`POST /Prod/mp/join`, `GET /Prod/mp/status`)**: Protected by the API Gateway **Amazon Cognito Authorizer** (covered in [Part 8](https://builder.aws.com/content/3NdZGLAs7cQ8FWoIMu4pBPatnWY/the-legend-of-aws-warrior-part-8-auth-and-admin-zero-pii-cognito-passkeys-ses-otp-and-admin-portal)) and called only once on connect or room-switch. Gameplay frames never touch API Gateway.
- **Opaque Identity (`derive_player_id`)**: Hashes the student's verified Cognito identity into a 12-character hex ID (`sha256(email:aws-warrior-mp)[:12]`) so neither the MicroVM container nor peers ever see raw student emails or JWTs.
- **Distributed Launch Lock (`creatingLockUntil`)**: Uses a DynamoDB conditional write (`attribute_not_exists(creatingLockUntil) OR creatingLockUntil < :nowSec`, 25s TTL) so 40–150 students clicking Join at the exact same second wake or launch **at most 1 MicroVM** instead of spawning duplicate rooms.
- **Lifecycle Orchestration**: Reuses `RUNNING` VMs, auto-resumes `SUSPENDED` VMs (`resume_microvm`), enforces single-room or curated multi-room policies (`MP_ALLOWED_ROOMS`) and `MP_MAX_ACTIVE_MICROVMS`, mints 60-minute proxy auth tokens (`CreateMicrovmAuthToken` for port `8080`), and signs 1-hour HMAC-SHA256 `joinTicket` tokens containing `{ playerId, displayName, roomId, exp, sessionId? }` (`roomSecret` stays strictly between Control Lambda and the MicroVM).

### 2.2 Direct TLS Data Plane (`AWS::Lambda::MicrovmImage`, ARM64 Node.js 22)

- **Direct `wss://` via `HTTP_INGRESS`**: Browsers connect directly to `wss://<microvm-endpoint>/mp` with WebSocket subprotocols `["lambda-microvms", "lambda-microvms.authentication.<proxyToken>", "lambda-microvms.port.8080"]` and present the signed `joinTicket` inside `"hello"` (`verifyJoinTicket` in [`auth.mjs`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/MultiplayerServer/auth.mjs)).
- **Lifecycle Hooks (`PORT=8080`, `HOOKS_PORT=9000`)**: [`server.mjs`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/MultiplayerServer/server.mjs) implements `/aws/lambda-microvms/runtime/v1/{ready,run,suspend,resume,terminate}`, receiving `{ roomId, roomSecret }` dynamically in `runHookPayload` at VM launch.
- **Zero AWS Database/S3 Blast Radius (`MultiplayerMicrovmExecRole`)**: Even if the MicroVM runtime were compromised, its execution role can **only** write CloudWatch Logs under `/aws/lambda/microvms/<stack>-mp-room*` — it has zero IAM access to `AwsAccountTable`, `PassedTestTable`, `TaskStateTable`, `GameSourceBucket`, or any student AWS account.

![Live Co-op Play Mode modal over Cloudlands Village showing Solo vs Co-op radio cards, Display Name field, Room picker, and instant fallback controls](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part9_screen_01_play_mode_dialog.jpg)
*Live `Play Mode` modal (`#mp-dialog`) in Cloudlands Village: students explicitly choose **Single-Player Mode (Solo)** or **Co-op Multiplayer**, preview cached Display Names (`Option C`), and pick an allowed classroom MicroVM room.*

---

## 3. Real-Time 3D Synchronization, Single Active Session & Classroom UX

Inside each MicroVM, [`CoopWorldSim`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/MultiplayerServer/world-sim.mjs) runs an authoritative simulation across all four regions (`village`, `mountains`, `desert`, `dungeon`):

1. **Authoritative Shared Monsters, Bosses & `CO-OP KILL!` Broadcasts**: Monsters simulate only for active players on that map and respect village safe-zone bounds. Multiple students fighting the same Cyclops or Crystal Warden within `CONTRIBUTOR_WINDOW_MS` (`30,000 ms`) are recorded in `contributors` and receive synchronized `monster_killed` + **`CO-OP KILL!`** progression triggers on defeat (subject to per-student grading rules).
2. **Full 3D Remote Heroes, Mounted Weapons, Shields & Cloud Arts ([`web-game/v2/remote-players.js`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/v2/remote-players.js))**: Remote classmates render their chosen hero (`我的刀盾`, `柴犬`, `哈士奇`, `靈狐`, `機甲`, or `騎士`), dynamically mounted weapon and cosmetic finish, shield + raised guard pose (`state === "block"`), and full 3D Cloud Arts (`triggerMagic`) including `EKS Susanoo Mecha` (`3.8×`), `Global Deployment` (`6×`), and `Hyperscale Rumbling` (`7.5×`). Chrome testing caught two subtle Three.js bugs we fixed cleanly: gating `disposeObjectSubtree` with `disposeGeometry: false` so disposing a peer's weapon mesh never destroys shared cached `BufferGeometry` objects, and separating `weaponPendingKey` from `shieldPendingKey` so rapid weapon swaps never cancel in-flight shield loads.
3. **Non-Overlapping Spawns & Boot-Race Fix (`resolvePlayerSpawn` + `_pendingCoopSpawn`)**: `CoopWorldSim.resolvePlayerSpawn()` distributes arriving peers around walkable concentric safe rings (`PLAYER_SPAWN_MIN_SPACING = 4.5`) hashed by `playerId`, while `_pendingCoopSpawn` reapplies the authoritative spawn coordinate if `welcome` arrives milliseconds before the hero mesh finishes `_FinishCharacterLoad`.
4. **Single Active Game Session per Cognito User (`POST /Prod/game-session` + `409` / `4409`)**: Only one active 3D game tab per student account is allowed across both Solo and Co-op modes. [`GameSessionGuard`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/v2/game-session.js) acquires a lease (`GAME_SESSION#<email>`) in DynamoDB and sends `sessionId` on `/mp/join` `hello`; opening a second game tab transfers control cleanly (`takeOver: true`), evicting the earlier tab with `session_replaced` / `4409` (**Session Active Elsewhere**), while `/marks.html` and `/tasks.html` remain usable alongside the game.
5. **Top-Bar Settings Modal, Camera Viewports (`E` / `Shift+E`) & Strict Front-of-Sign `G`**: Grouped Sound/BGM controls, Voice language, Graphics Quality, and 5 predefined camera viewports (`Default`, `Close`, `Wide`, `Overhead`, `Front` cycled via **`E`** / **`Shift + E`**) into a native `<dialog id="settings-dialog" closedby="any">`, keeping `Sound: On/Off` and **`Combat Guide`** directly accessible in the top bar and tightening `nearbyAwsLandmark(range = 7.5)` so `G` activates AWS service signs only when standing directly in front of the plaque.

![Live HUD top bar and native Settings modal showing Sound On/Off, Combat Guide, Volume slider, Voice language, Graphics Quality, and 5 Camera Viewports](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part9_screen_02_hud_settings_dialog.jpg)
*Classroom UX polish: clean top bar (`Sound: On/Off` + `Combat Guide`) and native `#settings-dialog` grouping audio volume, trilingual Voice language, Graphics Quality, and `E` / `Shift+E` Camera Viewport presets.*

---

## 4. Stopping Classroom XSS & Abusive Display Names at `$0` Repeat Cost (Option C)

Students pick custom Co-op display names inside `#mp-dialog`. Accepting raw strings invites HTML/XSS injection, Unicode BiDi spoofing (`U+202E`), instructor impersonation (`Admin`, `Instructor`), profanity, or accidental PII pasting (emails, phone numbers, AWS access keys). Calling an LLM on every reconnect would add latency and cost.

Instead, we built **Option C**: a fast **per-user DynamoDB profile cache** in front of a **zero-cost configurable local guard** and **CDK-managed Amazon Bedrock Guardrails (`ApplyGuardrail`)**:

![Option C Display-Name XSS and Abuse Moderation Flowchart](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/aws_warrior_v2_part9_name_moderation_flow.jpg)

1. **Fast Path (`$0`, `0` Bedrock Calls on Repeat Joins & Cross-Device Sync)**: Approved names persist under `MultiplayerRoomTable["__profile__#<playerId>"]` with **no `expiresAt` TTL** and **no raw email**. Reconnecting with a previously approved name — or omitting `displayName` on a new device — returns the cached approved name in `<5ms` with **0 Bedrock calls**.
2. **Layer 1 (`$0` Local Allowlist, 3-Layer Blocklist & Daily Quota)**:
   - **Unicode NFC + Strict Allowlist**: Rejects control chars, BiDi overrides, zero-width chars, combining Zalgo marks (`Cc`/`Cf`/`Cs`/`Co`/`Cn`/`Mn`/`Me`/`Mc`), HTML metacharacters, URL/script keywords, and AWS key patterns (`AKIA...`/`ASIA...`), permitting only `2–20` characters of ASCII letters/digits, CJK Unified Ideographs, spaces, `-`, and `_`.
   - **3-Layer Configurable Blocklist** (with leetspeak `0/1/3/4/5/7/8`, separator, and repeat folding): (a) built-in reserved impersonation terms and English/Cantonese profanity roots (avoiding false positives on `"AWS Hero"`, `"Pumpkin"`, `"Classmate"`, `"柴犬戰士"`), (b) deploy-time `-c mpNameBlocklist="term1,exact:mod2"`, and (c) live DynamoDB `__config__.blockedNameTerms` editable in `≈2s` via CLI without redeploying (immediately invalidating matching cached names).
   - **Daily Rate Limit**: Caps new/changed names at `5` per UTC day (`MP_NAME_MAX_CHANGES_PER_DAY`), returning HTTP `429` without interrupting an active Co-op session.
3. **Layer 2 (Amazon Bedrock Guardrails `ApplyGuardrail` — New/Changed Names Only)**: When `-c mpNameGuardrail=true` (enabled automatically with `-c multiplayer=true`), [`warrior-stack.ts`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/cdk/lib/warrior-stack.ts) synthesizes an `AWS::Bedrock::Guardrail` + pinned immutable `AWS::Bedrock::GuardrailVersion` (never `DRAFT`) filtering `HATE`, `INSULTS`, `SEXUAL`, `VIOLENCE`, `MISCONDUCT` (`HIGH`), managed `PROFANITY`, custom non-`exact:` blocklist words, and PII (`EMAIL`, `PHONE`, `CREDIT_DEBIT_CARD_NUMBER`, `AWS_ACCESS_KEY`, `AWS_SECRET_KEY`). `MultiplayerControlFunction` holds scoped `bedrock:ApplyGuardrail` permission on that single guardrail ARN and invokes it **only** for new or changed names that cleared Layer 1. At `$0.07/1K` text units (content) + `$0.10/1K` units (PII), class-wide monthly moderation cost is **`< $0.01 / month`**.
4. **Defense-in-Depth Rendering**: [`auth.mjs`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/MultiplayerServer/auth.mjs) and `world-sim.mjs` re-apply Unicode/allowlist normalization inside the MicroVM, while browser UI sinks use strictly `.textContent` and Canvas `fillText` (`0` `innerHTML`).

---

## 5. 5-Layer Standalone Safety Net, Fill-First Overflow & Zero-Free-Tier FinOps (`us-east-1`)

Every deployment guarantees Co-op never blocks lab grading through **5 independent fallback layers**:

![5-Layer Standalone Safe-Solo Circuit Breaker & Fill-First MicroVM Overflow](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/aws_warrior_v2_part7_safe_solo_fallback_flow.jpg)

```mermaid
flowchart TD
    Start["Student Opens Game"] --> L1{"Layer 1 & 2<br/>multiplayer=true & 3D Portal?"}
    L1 -->|No / Exam Mode / tasks.html| Solo["Guaranteed Safe Solo<br/>(Zero /mp/* or wss:// traffic)"]
    L1 -->|Yes| L3{"Layer 3: ?solo=1 or<br/>Co-op Unchecked?"}
    L3 -->|Yes| Solo
    L3 -->|No| L5{"Layer 5: Instructor<br/>Kill-Switch Enabled?"}
    L5 -->|Disabled in ~2s| Solo
    L5 -->|Enabled| Join["POST /Prod/mp/join<br/>(Fill-First Bin Packing)"]
    Join --> Full{"cloudlands at 150 Cap?<br/>(4429 Room full)"}
    Full -->|No| Active["Connected to cloudlands"]
    Full -->|Yes & maxVMs >= 2| Overflow["Auto-Route to cloudlands-2<br/>(45s fullUntil hint)"]
    Active --> L4{"Layer 4: 3 Socket Faults<br/>in 60s Window?"}
    Overflow --> L4
    L4 -->|Tripped <100ms| Solo
    L4 -->|Healthy| Coop["Live 3D Co-op Active"]
```

| Layer | Control / Trigger | Recovery Time | What It Guarantees |
| - | - | - | - |
| **1. Default Solo / Exam Build** | `-c multiplayer=false` (default) or `-c mode=exam` | Stack deploy | Omits all MicroVM, Guardrail, and Room Table resources completely. |
| **2. Zero-3D Portals** | `/tasks.html` or `/marks.html` | Immediate (`0s`) | Pure vanilla task runner and marks table with zero WebGL/Co-op code. |
| **3. `?solo=1` & UI Escape Hatch** | `?solo=1` (`?mp=0`) or uncheck Co-op in `#mp-button` | Instant reload (`<1s`) | Hard-skips `MultiplayerClient` and sends zero `/Prod/mp/*` or `wss://` traffic. |
| **4. 3-Error Client Circuit Breaker** | Automatic `MultiplayerFaultGuard` (60s window) | Automatic (`<100ms`) | Trips into **`Co-op: Safe Solo`** on 3 faults, clears remote NPC state, restores solo combat. |
| **5. `≈2s` Global Instructor Kill-Switch** | `manage_multiplayer.py disable --stack AwsWarrior` | **`≈2` seconds** | Sets `__config__.enabled = false` + invokes `mp_sweep`; `/mp/status` reports `standalone: true` and `/mp/join` returns `403`, stopping client retries without redeploying. |

### Measured Monthly Cost Profile (`us-east-1` ARM64, `10 Hz` Snapshot Tick — Zero AWS Free Tier)

AWS Free Tier expires or is shared across AWS Organizations accounts. The table below reports **strict Zero-AWS-Free-Tier monthly totals** (pricing AWS Data Transfer Out at `$0.09/GB` from the very first gigabyte), alongside the `100 GB/month` Free Tier baseline plotted in the chart for direct comparison:

![AWS Lambda MicroVMs Monthly FinOps Comparison and Official HTTP_INGRESS Scaling Tiers](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part9_chart_03_microvm_quotas_and_monthly_cost.jpg)
*Left: Monthly classroom compute/control comparison (`$0.60–$1.11/mo` weekly class within the 100 GB egress tier, `$0.08/mo` idle vs. `$20–$35+/mo` alternatives). Right: Official AWS Lambda MicroVM `HTTP_INGRESS` sustained bandwidth (`2 MB/s` per peak vCPU) and concurrent connection limits (`150` to `600`).*

| Monthly Classroom Profile | Active VM Hrs / Mo | Compute (`1024 MiB` / `512 MiB`) | Control + Snapshots + Guardrail | Data Transfer Out (`$0.09/GB`, Zero Free Tier) | Total / Mo — Zero Free Tier (`1024` / `512 MiB`) | Total / Mo — With 100 GB Free Tier |
| - | - | - | - | - | - | - |
| **Idle / Break Month** | `0 hrs` | `$0.00` / `$0.00` | `≈$0.08` | `$0.00` (`0 GB`) | **`≈$0.08`** / **`≈$0.08`** | `≈$0.08` / `≈$0.08` |
| **Weekly Class** (`1` room × `4h/wk`, `≈30` split across maps) | `16 hrs` | `$1.01` / `$0.50` | `≈$0.10` | `≈$5.85` (`≈65 GB`) | **`≈$6.96`** / **`≈$6.45`** | `≈$1.11` / `≈$0.60` |
| **Daily 8h Open Lab, 1 Room** (light traffic, `≈90 GB`) | `160 hrs` | `$10.09` / `$5.04` | `≈$0.20` | `≈$8.10` (`≈90 GB`) | **`≈$18.39`** / **`≈$13.34`** | `≈$10.29` / `≈$5.24` |
| **Daily 8h Open Lab, 1 Room** (heavy: 20 on 1 map nonstop) | `160 hrs` | `$10.09` / `$5.04` | `≈$0.20` | `≈$83.97` (`933 GB`) | **`≈$94.26`** / **`≈$89.21`** | `≈$85.26` / `≈$80.21` |
| **Worst-Case 24/7 Unguarded, 1 Room** | `720 hrs` | `$45.40` *(4× burst `$181.58`)* / `$22.70` | `≈$1.00` | Crowd-dependent (`$0.09/GB`) | **`≈$46.40+`** / **`≈$23.70+`** | `≈$46.40+` / `≈$23.70+` |

> **Key FinOps Lesson from Wire Measurements:** Before Option B, naive full-map `10 Hz` broadcasts scaled quadratically `O(N²)` (`13,922 B/snapshot` at 50 players crowded onto Village = `25.06 GB/hr`), saturating AWS's `4.0 MB/s` `HTTP_INGRESS` cap. Option B (`v18.0`) cut 100 crowded players to `2.07 MB/s` (`7.28 GB/hr`), and our **December 2026 Compress-Once Shared Delta (`v20261225-91`, Section 6.4)** cuts live AWS 100–150 student monthly bills by **another `68%–80%`** — down to **`$1.97/mo`** (`1024 MiB`) / **`$1.47/mo`** (`512 MiB`) for a weekly 100-student class (**`$6.90` for a full 14-week semester**), Zero Free Tier. Full derivations live in [`docs/COOP_MULTIPLAYER_ARCHITECTURE_AND_COST.md`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/docs/COOP_MULTIPLAYER_ARCHITECTURE_AND_COST.md).

---

## 6. Load Testing to 150 Students in One Room (AWS `HTTP_INGRESS` Quotas & Option B Benchmarks)

We built a reusable **3-level load-test suite** — [`src/MultiplayerServer/load-test.mjs`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/MultiplayerServer/load-test.mjs) (`--mode=local|live|hybrid`), [`load-test-worker.mjs`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/MultiplayerServer/load-test-worker.mjs), and [`src/StatefulGrader/scripts/load_test_multiplayer.py`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/StatefulGrader/scripts/load_test_multiplayer.py) — to stress-test the server, live AWS Lambda MicroVMs, and real Headless Chrome Three.js clients.

### 6.1 What Live Load Testing Caught Against Official AWS Lambda MicroVM Quotas

Official AWS Lambda MicroVMs documentation defines strict `HTTP_INGRESS` per-MicroVM limits scaled by peak vCPU (`4×` baseline at `2 GB : 1 vCPU`):

| `mpMinMemoryMiB` (Baseline) | Peak Memory / vCPU (`4×`) | `HTTP_INGRESS` Sustained Bandwidth (`2 MB/s / vCPU`) | Burst Allowance (`10 MB / vCPU`) | Max Concurrent Connections (`150 + 50/add'l vCPU`, cap `600`) |
| - | - | - | - | - |
| **`512 MiB`** (`0.25 vCPU`) | `2 GB` / **`1 vCPU`** | **`2 MB/s`** | `10 MB` | **`150`** |
| **`1024 MiB`** (`0.5 vCPU`, default) | `4 GB` / **`2 vCPU`** | **`4 MB/s`** | `20 MB` | **`200`** |
| **`2048 MiB`** (`1 vCPU`) | `8 GB` / **`4 vCPU`** | **`8 MB/s`** | `40 MB` | **`300`** |
| **`4096 MiB`** (`2 vCPU`) | `16 GB` / **`8 vCPU`** | **`16 MB/s`** | `80 MB` | **`500`** |
| **`8192 MiB`** (`4 vCPU`) | `32 GB` / **`16 vCPU`** | **`32 MB/s`** | `160 MB` | **`600`** *(hard ceiling)* |

*(Control plane `CreateMicrovmAuthToken` defaults to `50 req/s` burst and `RunMicrovm` to `5 req/s`, both adjustable via Service Quotas; max MicroVM lifespan is `28,800s` = 8 hours.)*

Our initial 50-player load test on a live `1024 MiB` MicroVM (`4.0 MB/s` sustained cap) immediately exposed two bottlenecks:

1. **Server TCP Bufferbloat at `4.0 MB/s` (`HTTP_INGRESS` Throttle)**: Fifty crowded players at `10 Hz` demanded `6.8 MB/s`, saturating AWS's `4.0 MB/s` cap (`4.45 MB/s` observed with burst drain). Without checking `ws.bufferedAmount`, stale snapshots queued for seconds, driving `ping RTT p99` from `221 ms` to **`14,325 ms`**.
2. **Client WebGL Draw-Call Explosion**: Rendering 49 remote animated heroes with `castShadow = true` scaled draw calls linearly from `254` to **`7,617` calls/frame** (`≈150` draw calls per peer).

### 6.2 Option B Engineering: From 50-Player `O(N²)` to 150-Player `O(N)` + Fill-First Overflow

![Option B Client WebGL Draw Calls and Bounded Spatial AOI Snapshot Payload Scaling](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part9_chart_02_webgl_and_payload_scaling.jpg)
*Left: Real Headless Chrome Three.js WebGL draw calls stay flat at `2,525–3,185` (with `541` flat geometries and `20` lazy-loaded models) all the way from `21` to `150` concurrent players. Right: Snapshot payload size flattens from `33.8 KB` (`O(N²)` naive) to `4.3 KB` (`-87%`) via compact serialization and nearest-`25` Spatial AOI.*

To let an entire **100–150 student lecture cohort** share **one single `1024 MiB` MicroVM room** smoothly:

1. **Server Backpressure Guard & Adaptive Crowding Cadence (`server.mjs`)**: Skips volatile periodic `snapshot` writes to any socket with `ws.bufferedAmount > 64 KiB` (never dropping combat, kill, `map_sync`, or `pong` frames) and automatically halves snapshot cadence from `10 Hz` to `5 Hz` when `> 20` players crowd one map (keeping `10 Hz` monster physics and `10 Hz` snapshots on uncrowded maps).
2. **Compact Snapshots & Metadata Separation (`world-sim.mjs`, `multiplayer-client.js`)**: Above `15` players on a map, periodic snapshots send compact players (`{ id, state, x, z, yaw, hp }`) and compact monsters (`{ id, x, z, yaw, hp, alive, state }`) while static metadata (`name`, `hero`, `weapon`, `shield`, `finish`, `maxHp`) hydrates once via `welcome` / `map_sync` / `player_join` / `player_meta`. Room capacity raised to **`MAX_PLAYERS_PER_ROOM = 150`** (`MP_MAX_PLAYERS_PER_ROOM`) with `176` non-overlapping concentric spawn slots.
3. **Server-Side Nearest-25 Spatial AOI (`world-sim.mjs`, `server.mjs`)**: Above `25` players on a map (`MP_AOI_MAX_PLAYERS`), each socket receives only its **nearest `25` peers** (`metaVersion`-tracked so newly entering peers or gear swaps hydrate on the next tick without `O(N²)` fan-out), distance-filtered attacks/magic (`110` units), accurate `mapPlayerCount` / `roomPlayerCount` for the HUD badge (`Co-op: 100 Online`), and lightweight `1 Hz` `[x, z]` minimap coordinates for out-of-AOI classmates.
4. **Client Lazy 3D Mesh Loading & Shadow Culling (`remote-players.js`, `main.js`)**: Disabled `castShadow` on remote peer meshes and equipment (keeping `receiveShadow = true`), capped visible 3D peers to the nearest **`20`** (`12` on Low quality) within `95` units, deferred FBX/GLB loading and nameplate canvas creation until a peer enters the visible budget, and added hysteresis disposal beyond `26` loaded models.
5. **Fill-First Bin-Packing Overflow (`multiplayer_handler/app.py`, `multiplayer-client.js`)**: When `MP_MAX_ACTIVE_MICROVMS >= 2`, students always pack into `cloudlands` first (`1` VM = minimal cost). If `cloudlands` hits capacity (`4429 Room full`), the Control Plane records a `45s` `fullUntil` DynamoDB hint and seamlessly routes overflow arrivals to `cloudlands-2` without overwriting their primary room in `localStorage`, so future sessions pack back into `cloudlands` first while `cloudlands-2` auto-suspends to `$0`.

### 6.3 Measured Before vs. After Live AWS (`AwsWarriorDev`) & Chrome Benchmarks

![Live AWS Lambda MicroVM Load Tests showing 61.2x Lower p99 RTT and Bandwidth Below AWS 4.0 MB/s HTTP_INGRESS Cap](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part9_chart_01_live_aws_loadtest_evolution.jpg)
*Live `AwsWarriorDev` (`1024 MiB`, HK ↔ `us-east-1`) progression: `v16.0` (50 crowded) hit AWS's `4.0 MB/s` sustained `HTTP_INGRESS` throttle (`14.3s` p99 RTT); `v18.0` Option B runs **150 concurrent players in one room** at `3.29 MB/s` crowded (`2.54 MB/s` split) with **`234 ms` p99 RTT (`61.2×` faster)** and zero drops.*

| Benchmark & Metric | Before (`v16.0`, 50 Players) | Mid-Step (`v17.0`, 50 Players) | **Option B (`v18.0`, 100 Live AWS)** | **Option B (`v18.0`, 150 Live AWS + Chrome)** |
| - | - | - | - | - |
| **Live AWS Cold Thundering Herd (`POST /Prod/mp/join`)** | `50/50` `200` in `4.47 s` (`1` VM) | `50/50` `200` in `3.04 s` (`1` VM) | `100/100` `200` (`0` retries) in `3.28 s` (`1` VM) | **`150/150` `200` (`0` retries) in `3.34 s`** (`p50 = 350.3 ms`, `1` VM) |
| **Live AWS Overflow Cap Check** | `51st` → `4429` | `51st` → `4429` | N/A *(cap raised to 150)* | **`151st` → `4429 Room full`** *(triggers fill-first overflow)* |
| **Live AWS Crowded Village — Snapshot Payload** | `14,383 B` | `14,383 B` | `4,235 B` | **`4,353 B`** (`-69.7%` at **`3×` players**) |
| **Live AWS Crowded Village — Ping RTT (`p50` / `p95` / `p99`)** | `221` / `10,186` / `14,325 ms` | `221` / `232` / `439 ms` | `211.9` / `228.0` / `231.9 ms` | **`208.7` / `227.1` / `234.1 ms`** (**`61.2×` faster p99**, `0` drops) |
| **Live AWS Crowded Village — Snapshot Gap p99** | `2,248.3 ms` | `602.1 ms` | `208.0 ms` (`5.14 Hz`) | **`209.7 ms`** (`5.28 Hz` steady) |
| **Live AWS Crowded Village — Egress vs. `4.0 MB/s` Cap** | `4.45 MB/s` *(throttled)* (`15.27 GB/hr`) | `3.57 MB/s` (`12.26 GB/hr`) | `2.07 MB/s` (`7.28 GB/hr`) | **`3.29 MB/s`** *(82% of cap, `0` throttle)* (**`11.56 GB/hr`**) |
| **Live AWS 4-Map Split — Ping RTT (`p50` / `p99`) & Egress** | `9,144` / `18,323 ms` (`13.25 GB/hr`) | `204` / `217 ms` (`9.95 GB/hr`) | `223.2` / `233.5 ms` (`5.99 GB/hr`) | **`224.3` / `237.7 ms`** (**`2.54 MB/s` = `8.92 GB/hr`**, `63%` of cap) |
| **Level 1 Local Server (`150` bots)** | `79.4 MiB` RSS, `4.1%` CPU (`50` bots) | `78.8 MiB` RSS, `2.8%` CPU (`50` bots) | — | **`105.4 MiB` RSS, `10.0%` CPU** (`4.6%` split) |
| **Level 3 Real Chrome WebGL Calls / Geometries** | `7,617` calls / `791` geom (`50` players) | `3,185` calls / `740` geom (`50` players) | `3,175` calls / `541` geom (`100` players) | **`2,525` calls / `541` geom** *(flat `20` loaded models, `0` exceptions)* |
| **Level 3 Real Chrome Frame Time p99 (SwiftShader)** | `983.3 ms` (`50` players) | `400.0 ms` (`50` players) | `383.3 ms` (`100` players) | **`366.7 ms`** (`150` players — `2.68×` faster at `3×` players) |

### 6.4 December 2026 Upgrade: Compress-Once Shared Delta Broadcast & Live Amazon CloudWatch Telemetry

Option B (`v18.0`) kept 150 crowded players below AWS's `4.0 MB/s` cap, but left two major sources of wasted wire traffic and MicroVM CPU:

1. **Per-Client Serialization & Idle Resends:** Even when students stood still reading AWS Console instructions, every `5 Hz` tick ran `150` separate distance sorts and `JSON.stringify()` calls (`750/sec`), re-broadcasting stationary players and idle monsters. Turning on built-in `ws` `perMessageDeflate` only made CPU and RAM worse (`750` independent zlib contexts/sec, driving RSS to `≈241 MiB`).
2. **Full Inbound Frames:** Browsers re-sent unchanged `hero`, `weapon`, `shield`, `finish`, and `maxHp` fields (`176 B`) at `10 Hz`.

Our **`v20261225-91` Compress-Once Shared Delta** pipeline eliminates both bottlenecks across three coordinated layers:

![AWS Lambda MicroVMs Compress-Once Shared Delta Broadcast Architecture](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/aws_warrior_v2_part7_compress_once_delta_architecture.jpg)
*Compress-Once Shared Delta pipeline: inbound delta `sendState()` eliminates idle client uploads, the ARM64 MicroVM runs `1× JSON.stringify` + `1× zlib.deflateRawSync` per active map tick (`5.0` ops/sec total instead of `750/sec`), and browsers inflate binary frames natively via `DecompressionStream("deflate-raw")`.*

1. **Client Inbound Delta (`web-game/v2/multiplayer-client.js`):** `sendState()` skips stationary ticks completely (**`0 B/s`**) and sends only changed fields when moving (`{ type, mapId, x, z, yaw, state }` ≈ **`65 B`** vs. `176 B` full, **`-63%`** ingress), resetting cleanly on `welcome`, `map_sync`, `map_change`, or reconnect.
2. **Per-Entity Versioning & Quiet-Tick Silence (`world-sim.mjs`, `server.mjs`):** Players and monsters track `stateVersion` (movement/HP) and `metaVersion` (gear/hero swaps). Room-wide `5 Hz` cadence now activates whenever either the map **or** total room exceeds `20` players (preventing a 7-realm spread from reverting to `10 Hz`), and ticks with zero changed entities skip encoding completely (**`0 B`** sent).
3. **Compress-Once Shared Map Broadcast (`perMessageDeflate: false`):** Instead of `750` per-socket zlib contexts, `server.mjs` computes **one** shared delta per active map tick, calls `JSON.stringify()` **once**, compresses **once** with `zlib.deflateRawSync(buf, { level: 1 })` (for payloads `>= 256 B`), and fans out that **single pre-compressed binary `Buffer`** to every client that advertised `compression: ["deflate-raw"]` in `hello` (falling back seamlessly to plain JSON for legacy clients). Redundant `player_meta` broadcasts are suppressed above `15` players because the next compressed delta automatically hydrates changed `metaVersion` entries, while `player_magic`/`player_attack`/`player_join` events stay distance-filtered within `110` units above `20` players.
4. **Zero-Drift Backpressure & Native Browser FIFO Decoding:** If a slow student socket exceeds `64 KiB` `bufferedAmount`, the server skips volatile deltas and sets `_needsFullSync = true`, automatically sending one compressed full anchor (`delta: false`) on the next healthy tick. Browsers decode binary frames with native `new DecompressionStream("deflate-raw")` inside a strict FIFO receive queue so a plain-text `player_leave` can never overtake an in-flight binary `snapshot`.

#### Measured Live AWS Lambda MicroVM Benchmarks (`1024 MiB` ARM64, HK ↔ `us-east-1`, Direct TLS `wss://`)

![Live AWS Lambda MicroVM Benchmarks and Amazon CloudWatch Telemetry](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part7_chart_delta_compression_comparison.jpg)
*Left: Live AWS wire egress comparing `v18.0` Option B vs. `v20261225-91` Compress-Once Shared Delta across 100–150 live bots (`-66%` to `-90%` wire savings). Right: Real Amazon CloudWatch Logs and Metrics captured directly from the ARM64 MicroVM during the live test window (`5.0` compress ops/sec, `9.5%` peak CPU, `77.9–85.8 MiB` RSS, `0` drops).*

| Live AWS Scenario (`1024 MiB` ARM64, HK ↔ `us-east-1`) | Before (`v18.0` Option B, AOI 25) | **After (`v20261225-91` Compress-Once Shared Delta)** | Wire Savings | Live Compression Ratio | Live `p50 / p99` RTT | Egress Cost (`$0.09/GB`, Zero Free Tier) |
| - | - | - | - | - | - | - |
| **150 Village — 100% Moving** *(ALL 150 visible, 0 AOI drops!)* | `3.29 MB/s` (`11.56 GB/hr`) | **`2.98 MB/s` (`10.47 GB/hr`)** | **`-9.4%`** *(6× more peers/client)* | **`3.16×`** (`9.38 MB/s` raw) | `224.1` / `248.5 ms` | `$0.94 / hr` |
| **150 4-Map Split — 100% Moving** | `2.54 MB/s` (`8.92 GB/hr`) | **`0.86 MB/s` (`3.03 GB/hr`)** | **`-66.0%`** | **`2.79×`** | `225.5` / `237.9 ms` | **`$0.27 / hr`** |
| **150 Village — 25% Active Classroom Mix** | `3.29 MB/s` (`11.56 GB/hr`) | **`0.90 MB/s` (`3.18 GB/hr`)** | **`-72.5%`** | **`2.74×`** | `220.2` / `230.6 ms` | **`$0.29 / hr`** |
| **150 4-Map Split — 25% Active Classroom Mix** | `2.54 MB/s` (`8.92 GB/hr`) | **`0.36 MB/s` (`1.25 GB/hr`)** | **`-86.0%`** | **`2.22×`** | `207.7` / `222.6 ms` | **`$0.11 / hr`** |
| **100 Village — 25% Active Typical Class** | `2.07 MB/s` (`7.28 GB/hr`) | **`0.42 MB/s` (`1.49 GB/hr`)** | **`-79.5%`** | **`2.61×`** | `218.9` / `227.1 ms` | **`$0.13 / hr`** |
| **100 4-Map Split — 25% Active Typical Class** | `1.70 MB/s` (`5.99 GB/hr`) | **`0.17 MB/s` (`0.60 GB/hr`)** | **`-90.0%`** | **`1.96×`** | `218.4` / `226.4 ms` | **`$0.054 / hr`** |

#### Updated Zero-AWS-Free-Tier Monthly & Semester Costing (`v18.0` → `v20261225-91`, `us-east-1` ARM64)

Applying our live AWS wire measurements (pricing Data Transfer Out at `$0.09/GB` from GB #1, Zero Free Tier) cuts total 100–150 student classroom bills by **`68%–80%`** and unlocks the **`512 MiB` Economy MicroVM** (`$0.0315/hr`, `2.0 MB/s` sustained cap, `150` connections) for full 100–149 student classes:

| Classroom Profile (`25%` Active Mix) | Active Hrs | Wire Egress (`v18.0` → **New**) | Compute (`1024` / `512 MiB`) + Control | New Egress (`$0.09/GB`) | Total Zero Free Tier (`v18.0` → **New `1024 MiB`**) | **New `512 MiB`** *(Economy)* |
| - | - | - | - | - | - | - |
| **Idle / Break Month** | `0 h` | `0` → **`0 GB`** | `$0.08` | `$0.00` | `$0.08` → **`$0.08/mo`** | **`$0.08/mo`** |
| **One 2h Lecture — 100 students** *(4-map split)* | `2 h` | `12.0` → **`1.2 GB`** | `$0.14` / `$0.07` | **`$0.11`** | `$1.21` → **`$0.24`** (`-80%`) | **`$0.18`** |
| **One 2h Lecture — 150 students** *(4-map split)* | `2 h` | `17.8` → **`2.5 GB`** | `$0.14` / `$0.07` | **`$0.22`** | `$1.74` → **`$0.36`** (`-79%`) | **`$0.30`** |
| **Weekly Class — 100 students** *(4h/wk, split)* | `16 h/mo` | `95.8` → **`9.6 GB`** | `$1.11` / `$0.60` | **`$0.86`** | `$9.73` → **`$1.97/mo`** (`-80%`) | **`$1.47/mo`** |
| **Weekly Class — 150 students** *(4h/wk, split)* | `16 h/mo` | `142.7` → **`20.0 GB`** | `$1.11` / `$0.60` | **`$1.80`** | `$13.95` → **`$2.91/mo`** (`-79%`) | **`$2.40/mo`** |
| **Weekly Class — 150 students** *(4h/wk, Village)* | `16 h/mo` | `185.0` → **`50.9 GB`** | `$1.11` / `$0.60` | **`$4.58`** | `$17.76` → **`$5.69/mo`** (`-68%`) | **`$5.18/mo`** |
| **Daily 8h Open Lab — 100 students** *(split)* | `160 h/mo` | `958.4` → **`96.0 GB`** | `$10.29` / `$5.24` | **`$8.64`** | `$96.54` → **`$18.93/mo`** (`-80%`) | **`$13.88/mo`** |
| **Full 14-Week Semester — 100 students** *(4h/wk)* | `56 h` | `335.4` → **`33.6 GB`** | `$3.88` / `$2.12` | **`$3.02`** | `$34.07` → **`$6.90/term`** (`-80%`) | **`$5.14/term`** |

- **Per-Student Economics:** A full **14-week semester** of live 3D Co-op for **100 students** costs **`$6.90`** total (**`$0.07` per student for the entire term** on `1024 MiB`, or **`$5.14`** on `512 MiB`).
- **Why `512 MiB` Now Fits 100–149 Students:** With Compress-Once Shared Delta keeping 100–150 classroom students at **`0.17–0.90 MB/s`** (well under `512 MiB`'s `2.0 MB/s` cap) and **`77.9–86.0 MiB` RSS / `4–10%` CPU**, the Economy `512 MiB` tier handles full classrooms at half the compute cost.
- **With `100 GB/mo` AWS Free Tier:** Even a **Daily 8h Open Lab for 100 students (`96.0 GB/mo`)** stays under `100 GB/mo` (`$0` egress) — **`$10.29/mo`** (`1024 MiB`) or **`$5.24/mo`** (`512 MiB`).

#### Real Amazon CloudWatch Verification (Captured Live During the 150-Bot & 100-Bot Runs)

Every 15 seconds while players are connected, the MicroVM emits a compact, zero-PII runtime telemetry line to CloudWatch Logs (`/aws/lambda/microvms/<stack>-mp-room`):

```text
[07:21:08 UTC] [MultiplayerServer] stats players=150 maps=1 wireOutKBps=3078.9 jsonOutKBps=9758.5 ratio=3.17x compressOpsPerSec=5.0 cpuPct=9.5 rssMiB=77.9 heapMiB=12.1 skippedBp=0 skippedIdle=3126
[07:22:08 UTC] [MultiplayerServer] stats players=150 maps=1 wireOutKBps=896.0  jsonOutKBps=2518.2 ratio=2.81x compressOpsPerSec=5.0 cpuPct=5.6 rssMiB=85.6 heapMiB=13.0 skippedBp=0 skippedIdle=6801
[07:23:23 UTC] [MultiplayerServer] stats players=100 maps=4 wireOutKBps=174.7  jsonOutKBps=342.8  ratio=1.96x compressOpsPerSec=20.0 cpuPct=4.1 rssMiB=85.8 heapMiB=9.9  skippedBp=0 skippedIdle=8677
```

- **MicroVM ARM64 Headroom:** Even with **150 players** moving nonstop on one map, the single `1024 MiB` MicroVM used just **`9.5%` of 1 vCPU** (out of 2 peak vCPUs), **`77.9 MiB` RSS** (`7.6%` of baseline memory), **`5.0` shared compress ops/sec**, and **`0` backpressure drops** (`skippedBp=0`).
- **Control Plane (`AWS/Lambda` `MultiplayerControlFunction`):** **`403`** invocations across the three thundering-herd runs (`151 + 151 + 101`), **`0` errors**, **`0` throttles**, **`109.5 ms`** warm average duration (`999.8 ms` cold avg / `2,949 ms` max for the single MicroVM launch lock holder).
- **Room Table (`AWS/DynamoDB` `MultiplayerRoomTable`):** **`2 RCU / join`**, **`51 WCU`** on initial cold launch only, and **`0 RCU / 0 WCU`** during live gameplay.
- **Operational Quota Tip:** AWS Lambda MicroVMs enforces a **50-version-per-image** limit (`Status Code: 402`). In CI/CD or active dev stacks, prune older unused image versions via `list_microvm_image_versions` + `delete_microvm_image_version` (and terminate any existing `SUSPENDED` room VM so the next join boots the newly published version).

---

## 7. Deployment Recipes, Live Admin CLI & End-to-End Verification

#### Solo / Exam Default (Zero MicroVMs)

```bash
cd cdk
npm run build -- --voice

# Default Cognito-authenticated deploy (omits MicroVMs, Room Table & Guardrail)
npx cdk deploy --require-approval never -c voice=true
```

#### Co-op Multiplayer + Bedrock Guardrail

```bash
cd cdk
npm run build -- --voice --multiplayer

# Classroom single-room deploy (100-150 students in 'cloudlands',
# automatic fill-first overflow to 'cloudlands-2' above 150)
npx cdk deploy --require-approval never \
  -c voice=true -c multiplayer=true \
  -c mpMinMemoryMiB=1024 \
  -c mpAllowedRooms=cloudlands \
  -c mpMaxActiveMicrovms=2 \
  -c mpNameBlocklist="customword1,exact:tutor2" \
  -c mpNameMaxChangesPerDay=5 \
  -c mpActiveHours=08:00-22:00+08:00 \
  -c 'mpShutdownCron=cron(0 15 * * ? *)'
```

#### Live Instructor CLI (`≈2s`, Zero Redeploy)

```bash
# Inspect active rooms, player counts & guardrail status
python3 src/StatefulGrader/scripts/manage_multiplayer.py status --stack AwsWarrior

# Live blocklist update (invalidates matching cached names immediately)
python3 src/StatefulGrader/scripts/manage_multiplayer.py blocklist --stack AwsWarrior \
  --add "spamterm,exact:staff2"

# Reset and optionally lock a student's display name
python3 src/StatefulGrader/scripts/manage_multiplayer.py reset-name --stack AwsWarrior \
  --email student@example.edu --lock

# ~2s classroom kill-switch (trips all clients cleanly into Safe Solo)
python3 src/StatefulGrader/scripts/manage_multiplayer.py disable --stack AwsWarrior \
  --notice "Co-op paused for quiz."
```

### Verified End-to-End Test Coverage

| Layer | Command | Verified Result |
| - | - | - |
| **MicroVM Room Server** | `cd src/MultiplayerServer && npm test` | **14 passed** (tickets, spawn separation, shield sync, boss multi-contributor kill, `4408` AFK, `4409` eviction, backpressure guard + adaptive crowding, Option B compact AOI, synced destructible props, 4-player Teams + filtered Team Chat, Compress-Once Shared Map Broadcast + quiet-tick silence) |
| **Python Control Plane & Grader** | `pytest src/StatefulGrader/tests/ --ignore=src/StatefulGrader/tests/test_live_ws_integration.py --ignore=src/StatefulGrader/tests/test_live_multiplayer_integration.py` | **91 passed** (per-user caching, 3-layer blocklist, `429` daily quota, `ApplyGuardrail` fail-open/close, CLI `blocklist` & `reset-name`, fill-first overflow + `fullUntil` recovery) |
| **Frontend V2 & Portal** | `node --test web-game/tests/*.test.mjs` | **436 passed** (3D hero/weapon/shield/Cloud Arts remote sync, Settings modal, camera viewports, front-of-sign `G`, `400`/`429` inline errors, zero-`innerHTML` audit, `4429` automatic overflow retry, delta snapshot merging, inbound delta `sendState()`, native `DecompressionStream("deflate-raw")` FIFO ordering) |
| **AWS CDK Infrastructure** | `cd cdk && npx tsc --noEmit && npm test` | `tsc --noEmit` clean, **17 passed** (`CfnMicrovmImage`, `CfnGuardrail`, pinned `CfnGuardrailVersion`, scoped `bedrock:ApplyGuardrail`, `GAME_SESSION_TABLE`, Cognito Authorizer) |
| **2-Browser Headless Chrome E2E** | `node web-game/tests/multiplayer-browser-integration.mjs` | **11 / 11 scenarios passed** (non-overlapping spawns, live 3D weapons/shields/Cloud Arts, `CO-OP KILL!`, map isolation, `?solo=1`, Safe Solo breaker, session takeover, inline XSS/blocklist rejection) |
| **3-Level Load Test Suite (150 Players)** | `load-test.mjs` (`--mode=local` & `--mode=hybrid`) + `load_test_multiplayer.py --bots 150` | **Passed** (Live AWS `1024 MiB` ARM64: **`0.90 MB/s`** 150-bot crowded 25% classroom mix, **`0.17 MB/s`** 100-bot 4-map split, **`5.0` compress ops/sec**, **`77.9–85.8 MiB` RSS**, **`9.5%` peak CPU**, `222–248 ms` p99 RTT, `151st` → `4429`, `0` drops & `0` CloudWatch errors) |

---

> **Update (December 2026) — 7 Realms, 4-Player Teams, Private Team Chat, Synced Destructible Props & `heroColor` Presets**
>
> Building on the same ARM64 Lambda MicroVM room server (`src/MultiplayerServer/world-sim.mjs`, zero added fixed cost), Co-op Multiplayer now includes four classroom-ready upgrades:
>
> - **4-Player Teams & Private Cross-Map Team Chat (`MAX_TEAM_SIZE = 4`)**: Students can create or join a 4-player squad using a generated **4-character invite code** (`generateTeamCode()`), chat privately across all **7 realms** (`team_chat`), and automatically promote a new leader or clean up empty squads on disconnect. Every chat message passes through server-side `sanitizeChatText()` (strips control/zero-width/BiDi characters, masks URLs to `[link removed]`, filters profanity, enforces a 160-char cap, 700 ms rate limit, and 3× duplicate-spam block).
> - **Server-Synced Co-op Destructible Environment**: Casting any of the **28 Cloud Arts** clears destructible props across the room via per-room in-memory `destroyed` IDs (`destroy` → `prop_destroyed`, synced on join via `welcome.destroyed` and on realm travel via `map_sync.destroyed`), verified by a 3-player WebSocket integration test.
> - **Synced Character Color Tints (`heroColor`)**: All 8 color tint presets picked on the **Choose Your Warrior** start screen are validated by the MicroVM server and broadcast to teammates in real time.
> - **Deterministic MicroVM Packaging**: `room-server.zip` now uses deterministic archive timestamps (`2025-01-01 00:00:00`) so unchanged backend deployments skip redundant MicroVM image rebuilds.

---

## 8. Next in the Series

| Resource | Link |
| - | - |
| **Live Split-Screen Co-op Multiplayer Demo (YouTube)** | [https://youtu.be/ehqubupAwFA](https://youtu.be/ehqubupAwFA) |
| **Main Repository (3D RPG, MicroVM Server & CDK)** | [`The-Legend-of-AWS-Warrior`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior) |
| **Detailed Multiplayer Architecture & Cost Derivations** | [`docs/COOP_MULTIPLAYER_ARCHITECTURE_AND_COST.md`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/docs/COOP_MULTIPLAYER_ARCHITECTURE_AND_COST.md) |
| **Next: Part 8 — Zero-PII Amazon Cognito Auth, Passkeys & Teacher Admin** | [`PART8_ZERO_PII_AUTH_PASSKEYS_AND_TEACHER_ADMIN.md`](https://builder.aws.com/content/3NdZGLAs7cQ8FWoIMu4pBPatnWY/the-legend-of-aws-warrior-part-8-auth-and-admin-zero-pii-cognito-passkeys-ses-otp-and-admin-portal) |
| **Part 9 — How to Generate Hands-On AWS Missions with Strands Python** | [`PART9_AWS_GAME_RULE_GENERATION.md`](https://builder.aws.com/content/3NdZievHY5FQjCcmxFgti4oJNhE/the-legend-of-aws-warrior-part-9-gen-missions-autonomous-aws-mission-generation-and-3-mode-verification) |
| **Part 10 — 4-Loop Engineering & Amazon Ergo 1.0 Rule Builder Economics** | [`PART10_LOOP_ENGINEERING_AND_ERGO_ECONOMICS.md`](https://builder.aws.com/content/3Ndl9xhE3jAFdcufGYeG3l4n21D/the-legend-of-aws-warrior-part-10-loop-engineering-4-loop-architecture-and-amazon-ergo-10-818percent-cost) |
| **Part 11 — Fail-Fast Cost Engineering & Voice Q&A Generation on Amazon Ergo 1.0** | [`PART11_FAILFAST_COST_ENGINEERING_AND_VOICE_QA_ERGO.md`](https://builder.aws.com/content/3NdlaF0faoCY36ReyHF8Kyptb6e/the-legend-of-aws-warrior-part-11-cost-and-voice-qa-fail-fast-aws-pricing-and-ergo-10-voice-qanda) |
| **Full 12-Part Series Index** | [`docs/blog`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/tree/main/docs/blog) |
