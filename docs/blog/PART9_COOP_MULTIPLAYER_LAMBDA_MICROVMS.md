## The Legend of AWS Warrior V2 (Part 9 — Real-Time Co-op Multiplayer with AWS Lambda MicroVMs): Direct TLS WebSockets, 5-Layer Classroom Safety, Bedrock Guardrail Name Moderation & Monthly FinOps Economics

**By Cyrus Wong**
*AWS AI Hero | AWS AI User Group Hong Kong Leader | Programme Leader of Higher Diploma in Cloud and Data Centre Administration (IT114115), Hong Kong Institute of Information Technology (HKIIT)*

> **Scope (15 December 2026).** Parts 5–8 covered single-player hands-on AWS missions, the Serverless Durable Stateful Grader, and autonomous mission generation. This post explains how we added **optional real-time 3D Co-op Multiplayer** to [**The Legend of AWS Warrior V2**](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior) using **AWS Lambda MicroVMs (`AWS::Lambda::MicrovmImage`)**, **Amazon Bedrock Guardrails (`ApplyGuardrail`)**, **Spatial AOI + Compact Snapshots (Option B)**, and a **5-layer standalone classroom safety net**—supporting **up to 150 classmates in one shared room** (`150/150` live-verified on a single `1024 MiB` MicroVM at `3.29 MB/s` / `234.1 ms` p99 RTT crowded, `2.54 MB/s` split, `0` drops) for **`~$1.11/month`** (`1024 MiB`) or **`~$0.60/month`** (`512 MiB`) for a weekly 4-hour class (`~$0.08/month` idle), with automatic fill-first overflow into `cloudlands-2` on the 151st student.

![The Legend of AWS Warrior V2 — Real-Time Co-op Multiplayer with AWS Lambda MicroVMs](../images/aws_warrior_v2_blog_part9_cover.jpg)

---

## 1. The Architectural Dilemma: Why 10 Hz 3D Co-op Breaks API Gateway WebSockets (and Why AWS Lambda MicroVMs Wins)

Adding multiplayer to an educational cloud lab game sounds simple until you measure the traffic and failure modes of a real university lecture hall:

1. **Continuous Stateful Simulation (`10 Hz`)**: Classic API Gateway WebSockets + stateless Lambda functions cannot keep 50 players, 68 monsters/bosses across four realms, 30-second damage-contributor windows, and 100 ms position interpolation in RAM—and pushing `10 Hz` state frames from 50 students through API Gateway WebSocket costs **`$1.00 / 1M` messages** plus DynamoDB RCU/WCU churn (**`$7.23+` for one 2-hour class**, **`~$35+/month`**).
2. **ECS Fargate + ALB or Self-Managed EC2**: Keeping an Application Load Balancer plus an always-on container or EC2 instance running costs **`$12–$32/month` fixed floor** even during mid-semester breaks when zero students are logged in—and requires VPC subnets, health checks, and manual scale-to-zero scripts.
3. **Rule #1 in Education**: **Co-op bugs must NEVER block an AWS assignment or lab test.** If an instructor cannot disable multiplayer class-wide in seconds—or if a single JavaScript error breaks solo combat and grading—students lose lab marks.

**AWS Lambda MicroVMs (`us-east-1` ARM64)** solved all three constraints simultaneously:

| Architecture | 2-Hour Heavy Class Cost (50 Players, 10 Hz) | Monthly Cost (Weekly Course: 16 hrs/mo, 30 Students) | Idle Month Cost (No Class) | Why It Fits or Fails 10 Hz Co-op |
| --- | --- | --- | --- | --- |
| **AWS Lambda MicroVMs (`1024 MiB` / `512 MiB`)** | **`$0.13`** / **`$0.06`** compute (`+$0` egress in free tier) | **`~$1.11 / mo`** / **`~$0.60 / mo`** | **`~$0.08 / mo`** (snapshot storage only) | Stateful Node.js 22 RAM room server + direct TLS `wss://` ingress + automatic suspend/terminate |
| **API Gateway WebSocket + Lambda + DynamoDB** | **`$7.23+`** (`7.2M` WS msgs @ `$1/1M` + Lambda + DDB) | **`~$35+ / mo`** (`~34.6M` WS msgs + Lambda + DDB) | `$0` | **55x higher** compute/message cost + needs external tick driver |
| **ECS Fargate (`0.5 vCPU, 1 GB`) + ALB (`24/7`)** | `$0.05` compute share | **`~$32 / mo`** fixed | **`~$32 / mo` fixed floor** | Continuous ALB (`$16.40/mo`) + Fargate idle billing |
| **Self-Managed EC2 (`t4g.small` `24/7`) + ALB/TLS** | `$0.03` compute share | **`~$12–$28 / mo`** fixed | **`~$12–$28 / mo` fixed** | OS patching, cert renewal, and custom idle shutdown |

Once the last student leaves (or pauses in an idle background tab), the MicroVM suspends automatically (`MP_MAX_IDLE_SECONDS=600` = `$0` compute while suspended) and terminates cleanly (`MP_SUSPENDED_SECONDS=1800`, hard max lifetime `MP_MAX_DURATION_SECONDS=14400` = 4 hours).

---

## 2. Zero-Blast-Radius Control Plane vs. Direct TLS Data Plane

To keep grading credentials, marks, and real-time socket traffic strictly isolated, Co-op Multiplayer is cleanly split into a lightweight **Control Plane Lambda** (`src/StatefulGrader/multiplayer_handler/app.py`) and an **IAM-isolated MicroVM Data Plane** (`src/MultiplayerServer/`):

![Co-op Multiplayer Control Plane vs Direct TLS MicroVM Data Plane Architecture](../images/aws_warrior_v2_part9_coop_microvms_architecture.jpg)

### 2.1 Control Plane (`MultiplayerControlFunction` + `MultiplayerRoomTable`)
- **Two `x-api-key`-Authenticated Endpoints (`POST /Prod/mp/join`, `GET /Prod/mp/status`)**: Called only once on connect/room-switch (or when opening `#mp-dialog`). Gameplay frames never touch API Gateway.
- **Opaque Identity (`derive_player_id`)**: Hashes student email into a 12-character hex ID (`sha256(email:aws-warrior-mp)[:12]`) so neither the MicroVM container nor peers ever see raw student emails or API keys.
- **Distributed Launch Lock (`creatingLockUntil`)**: Uses a DynamoDB conditional write (`attribute_not_exists(creatingLockUntil) OR creatingLockUntil < :nowSec`, 25s TTL) so 40 students clicking Join at the exact same second wake/launch **at most 1 MicroVM** instead of spawning duplicate rooms.
- **Lifecycle Orchestration**: Reuses `RUNNING` VMs, auto-resumes `SUSPENDED` VMs (`resume_microvm`), verifies single-room lock or curated multi-room picker policies (`MP_ALLOWED_ROOMS`), enforces `MP_MAX_ACTIVE_MICROVMS`, mints 60-minute proxy auth tokens (`CreateMicrovmAuthToken` for port `8080`), and signs 1-hour HMAC-SHA256 `joinTicket` tokens containing `{ playerId, displayName, roomId, exp, sessionId? }` (`roomSecret` stays strictly between Control Lambda and the MicroVM).

### 2.2 Direct TLS Data Plane (`AWS::Lambda::MicrovmImage`, ARM64 Node.js 22)
- **Direct `wss://` via `HTTP_INGRESS`**: Browsers connect directly to `wss://<microvm-endpoint>/mp` with WebSocket subprotocols `["lambda-microvms", "lambda-microvms.authentication.<proxyToken>", "lambda-microvms.port.8080"]` and present the signed `joinTicket` inside `"hello"` (`verifyJoinTicket` in [`auth.mjs`](../../src/MultiplayerServer/auth.mjs)).
- **Lifecycle Hooks (`PORT=8080`, `HOOKS_PORT=9000`)**: [`server.mjs`](../../src/MultiplayerServer/server.mjs) implements `/aws/lambda-microvms/runtime/v1/{ready,run,suspend,resume,terminate}`, receiving `{ roomId, roomSecret }` dynamically in `runHookPayload` at VM launch.
- **Zero AWS Database/S3 Blast Radius (`MultiplayerMicrovmExecRole`)**: Even if the MicroVM runtime were compromised, its execution role can **only** write CloudWatch Logs under `/aws/lambda/microvms/<stack>-mp-room*`—it has zero IAM access to `AwsAccountTable`, `ApiKeyLookupTable`, `PassedTestTable`, `TaskStateTable`, `GameSourceBucket`, or student Learner Lab accounts.

![Live Co-op Play Mode modal over Cloudlands Village showing Solo vs Co-op radio cards, Display Name field, Room picker, and instant fallback controls](../images/part9_screen_01_play_mode_dialog.jpg)
*Live `Play Mode` modal (`#mp-dialog`) in Cloudlands Village: students explicitly choose **Single-Player Mode (Solo)** or **Co-op Multiplayer**, preview cached Display Names (`Option C`), and pick an allowed classroom MicroVM room.*

---

## 3. Real-Time 3D Synchronization, Single Active Session & Classroom UX Polish

Inside each MicroVM, [`CoopWorldSim`](../../src/MultiplayerServer/world-sim.mjs) runs an authoritative simulation across all four regions (`village`, `mountains`, `desert`, `dungeon`):

1. **Authoritative Shared Monsters, Bosses & `CO-OP KILL!` Broadcasts**:
   - Monsters only simulate for active players on that map and respect village safe-zone bounds. Multiple students fighting the same Cyclops or Crystal Warden within `CONTRIBUTOR_WINDOW_MS` (`30,000 ms`) are all recorded in `contributors` and receive synchronized `monster_killed` + **`CO-OP KILL!`** progression triggers on defeat (subject to per-student grading rules).
2. **Full 3D Remote Heroes, Mounted Weapons, Shields & Cloud Arts (`web-game/v2/remote-players.js`)**:
   - Remote classmates render their live chosen hero (`我的刀盾`, `柴犬`, `哈士奇`, `靈狐`, `機甲`, or `騎士`), dynamically mounted weapon (`Sword`, `Axe`, `Claymore`, etc.) and cosmetic finish, shield + raised guard pose (`state === "block"`), and full 3D Cloud Arts (`triggerMagic`) including `EKS Susanoo Mecha` (`3.8x`), `Global Deployment` (`6x`), and `Hyperscale Rumbling` (`7.5x`).
   - While building remote gear swapping and shield sync, Chrome testing caught two subtle Three.js pitfalls we eliminated cleanly:
     - Disposing cloned weapon/shield meshes (`disposeObjectSubtree`) initially disposed shared cached `BufferGeometry` objects (`node.geometry.dispose()`), breaking subsequent equips until we gated geometry disposal (`disposeGeometry: false`) while cloning/disposing materials per peer.
     - Tracking separate `weaponPendingKey` and `shieldPendingKey` load guards ensured rapid weapon swaps no longer canceled in-flight shield FBX loads (`equipState` also pushes immediately via `syncMultiplayerEquipState(true)`).
3. **Non-Overlapping Player Spawns & Boot-Race Fix (`resolvePlayerSpawn` + `_pendingCoopSpawn`)**:
   - Previously, every student spawned at identical map coordinates `[0, 20]`, stacking avatars on top of one another. `CoopWorldSim.resolvePlayerSpawn()` distributes arriving peers deterministically around walkable safe rings (`PLAYER_SPAWN_MIN_SPACING = 4.5`) hashed by `playerId`, mirrored locally by `findClearLocalSpawn()`.
   - When real 2-browser headless Chrome testing caught a fast boot race where `welcome` (`spawnPosition`) could arrive milliseconds before the procedural/FBX hero mesh finished `_FinishCharacterLoad`, adding `_pendingCoopSpawn` reapplied the authoritative spawn coordinate the instant the hero mesh mounted.
4. **Single Active Game Session per API Key (`POST /Prod/game-session` + `409` / `4409`)**:
   - Only one active 3D game tab per API key is allowed across both Solo and Co-op modes. [`GameSessionGuard`](../../web-game/v2/game-session.js) acquires a lease (`GAME_SESSION#<email>`) in DynamoDB and sends `sessionId` on `/mp/join` `hello`; opening the game in a second tab transfers control to the newest window (`takeOver: true`), evicting the earlier tab with `session_replaced` / `4409` and presenting **Session Active Elsewhere** (`Take Over Here` / `Switch API Key`), while standalone `/marks.html` and `/tasks.html` tabs remain usable alongside the game.
5. **Top-Bar Settings Modal, Camera Viewports (`E` / `Shift+E`) & Strict Front-of-Sign `G`**:
   - Grouped Sound toggle, Volume slider, Voice language, Graphics Quality, and Camera View into a native `<dialog id="settings-dialog" closedby="any">` while keeping `Sound: On/Off` directly accessible in the top bar and clarifying the manual button as **`Combat Guide`**.
   - Added 5 predefined camera viewports (`Default`, `Close`, `Wide`, `Overhead`, `Front`) cycled via **`E`** / **`Shift + E`** (or reset immediately back to `Default` after manual mouse orbit/zoom, plus canvas double-click), and tightened `nearbyAwsLandmark(range = 7.5)` so pressing **`G`** only activates AWS Service signs when standing directly in front of the sign.

![Live HUD top bar and native Settings modal showing Sound On/Off, Combat Guide, Volume slider, Voice language, Graphics Quality, and 5 Camera Viewports](../images/part9_screen_02_hud_settings_dialog.jpg)
*Classroom UX refinement: clean top bar (`Sound: On/Off` + `Combat Guide`) and native `#settings-dialog` grouping audio volume, trilingual Voice language, Graphics Quality, and `E` / `Shift+E` Camera Viewport presets.*

---

## 4. Stopping Classroom XSS & Abusive Display Names at `$0` Repeat Cost (Option C)

Students pick custom Co-op display names inside `#mp-dialog`. Accepting raw strings risks HTML/XSS injection, Unicode BiDi spoofing (`U+202E`), instructor impersonation (`Admin`, `Instructor`), profanity, or accidental PII pasting (emails, phone numbers, AWS access keys). Calling an LLM on every socket reconnect would also add latency and cost.

Instead, we built **Option C**: a fast **per-key DynamoDB profile cache** in front of a **zero-cost configurable local guard** and **CDK-managed Amazon Bedrock Guardrails (`ApplyGuardrail`)**:

![Option C Display-Name XSS and Abuse Moderation Flowchart](../images/aws_warrior_v2_part9_name_moderation_flow.jpg)

1. **Fast Path (`$0`, `0` Bedrock Calls on Repeat Joins & Cross-Device Sync)**:
   - Approved names are persisted under `MultiplayerRoomTable["__profile__#<playerId>"]` with **no `expiresAt` TTL** and **no raw email**.
   - Whenever a student reconnects (`POST /mp/join`) with their previously approved name—or omits `displayName` on a new device—the backend returns the cached approved name in `<5ms` with **0 Bedrock calls**, and the frontend syncs it back into `#mp-display-name` and `localStorage`.
2. **Layer 1 (`$0` Local Allowlist, 3-Layer Configurable Blocklist & Daily Quota)**:
   - **Unicode NFC + Strict Allowlist**: Rejects control chars, BiDi overrides, zero-width chars, combining Zalgo marks (`Cc`/`Cf`/`Cs`/`Co`/`Cn`/`Mn`/`Me`/`Mc`), HTML metacharacters, URL/script keywords (`http`, `javascript`, `script`, etc.), and AWS key patterns (`AKIA...`/`ASIA...`), permitting only `2–20` characters of ASCII letters/digits, CJK Unified Ideographs, spaces, `-`, and `_`.
   - **3-Layer Configurable Blocklist** (with leetspeak `0/1/3/4/5/7/8`, separator, and repeat folding):
     1. Built-in reserved impersonation terms (`admin`, `instructor`, `teacher`, `professor`, `staff`, etc.) and English/Cantonese profanity roots (intelligently avoiding false positives on `"AWS Hero"`, `"Pumpkin"`, `"Classmate"`, `"柴犬戰士"`).
     2. Deploy-time CDK parameter `-c mpNameBlocklist="term1,exact:mod2"` (`MP_NAME_BLOCKLIST`).
     3. Live DynamoDB `__config__.blockedNameTerms`, editable in ~2 seconds via CLI without redeploying CDK (including `exact:` whole-word prefixes and immediate invalidation of matching cached names).
   - **Daily Rate Limit**: Caps new/changed names per student at `5` per UTC day (`MP_NAME_MAX_CHANGES_PER_DAY`), returning HTTP `429` (`nameRateLimited: true`) without interrupting an active Co-op session.
3. **Layer 2 (Amazon Bedrock Guardrails `ApplyGuardrail` — New/Changed Names Only)**:
   - When `-c mpNameGuardrail=true` (enabled automatically with `-c multiplayer=true`), [`warrior-stack.ts`](../../cdk/lib/warrior-stack.ts) synthesizes an `AWS::Bedrock::Guardrail` + pinned immutable `AWS::Bedrock::GuardrailVersion` (NEVER `DRAFT`) filtering `HATE`, `INSULTS`, `SEXUAL`, `VIOLENCE`, `MISCONDUCT` (`HIGH`), managed `PROFANITY`, custom non-`exact:` `mpNameBlocklist` words, and PII (`EMAIL`, `PHONE`, `CREDIT_DEBIT_CARD_NUMBER`, `AWS_ACCESS_KEY`, `AWS_SECRET_KEY`).
   - `MultiplayerControlFunction` holds scoped `bedrock:ApplyGuardrail` IAM permission on that single guardrail ARN and calls `apply_guardrail(..., source="INPUT", outputScope="INTERVENTIONS")` **only** when a student submits a new/changed name that cleared Layer 1. Because standalone text guardrails cost `$0.07/1K` text units (content) + `$0.10/1K` units (PII) (`$0` for word filters) and repeat joins hit DynamoDB at `$0`, class-wide monthly moderation cost is **`< $0.01 / month`**.
4. **Live Instructor CLI + Defense-in-Depth Rendering**:
   - [`manage_multiplayer.py`](../../src/StatefulGrader/scripts/manage_multiplayer.py) adds `blocklist` (`--show`, `--add`, `--remove`, `--set`, `--add-file`, `--clear`, `--replace-defaults`/`--merge-defaults`, `--max-changes-per-day`) and `reset-name` (`--email`/`--player-id`, `--lock`/`--unlock`).
   - [`auth.mjs`](../../src/MultiplayerServer/auth.mjs) and `world-sim.mjs` re-apply Unicode/allowlist normalization inside the MicroVM, while UI sinks use strictly `.textContent` and Canvas `fillText` (`0` `innerHTML`). On client validation or server `400`/`429` rejections, `#mp-dialog` keeps the error inline (persisting cleanly across 10 Hz snapshot UI refreshes) and leaves any active Co-op connection undisturbed.

---

## 5. 5-Layer Standalone Safety Net, Governance & Monthly FinOps Economics (`us-east-1`)

Every deployment guarantees Co-op never blocks lab grading through **5 independent fallback layers**:

| Layer | Control / Trigger | Recovery Time | What It Guarantees |
| --- | --- | --- | --- |
| **1. Default Solo / Exam Build** | `-c multiplayer=false` (default) or `-c mode=exam` | Stack deploy | Omits all MicroVM, Guardrail, and Room Table resources completely. |
| **2. Zero-3D Portals** | `/tasks.html` or `/marks.html` | Immediate (`0s`) | Pure vanilla task runner and marks table with zero WebGL/Co-op code. |
| **3. `?solo=1` & UI Escape Hatch** | `?solo=1` (`?mp=0`) or uncheck Co-op in `#mp-button` | Instant reload (`<1s`) | Hard-skips `MultiplayerClient` and sends zero `/Prod/mp/*` or `wss://` traffic. |
| **4. 3-Error Client Circuit Breaker** | Automatic `MultiplayerFaultGuard` (60s window) | Automatic (`<100ms`) | Trips into **`Co-op: Safe Solo`** on 3 faults, clears remote NPC state, restores solo combat. |
| **5. ~2s Global Instructor Kill-Switch** | `manage_multiplayer.py disable --stack AwsWarrior` | **~2 seconds** | Sets `__config__.enabled = false` + invokes `mp_sweep`; `/mp/status` reports `standalone: true` and `/mp/join` returns `403`, stopping client retry loops without redeploying. |

### Measured Monthly Cost Profile (`us-east-1` ARM64, `10 Hz` Snapshot Tick)

![AWS Lambda MicroVMs Monthly FinOps Comparison and Official HTTP_INGRESS Scaling Tiers](../images/part9_chart_03_microvm_quotas_and_monthly_cost.jpg)
*Left: Monthly classroom cost comparison (`$0.60–$1.11/mo` weekly class, `$0.08/mo` idle vs. `$20–$35+/mo` alternatives). Right: Official AWS Lambda MicroVM `HTTP_INGRESS` sustained bandwidth (`2 MB/s` per peak vCPU) and concurrent connection limits (`150` to `600`).*

| Monthly Classroom Profile | Active VM Hrs / Mo | Compute (`1024 MiB`) | Compute (`512 MiB`) | Control Plane + Snapshots + Bedrock Guardrail | AWS Data Transfer Out (`100 GB/mo` Free Tier) | Total / Month (`1024 MiB`) | Total / Month (`512 MiB`) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Idle / Break Month** | `0 hrs` | `$0.00` | `$0.00` | `~$0.08` | `$0.00` (`0 GB`) | **`~$0.08 / mo`** | **`~$0.08 / mo`** |
| **Weekly Class** (1 room x 4h/wk, ~30 split across maps) | `16 hrs` | `$1.01` | `$0.50` | `~$0.10` | `$0.00` (`~65 GB`) | **`~$1.11 / mo`** | **`~$0.60 / mo`** |
| **Daily 8h Open Lab, 1 Room** (light traffic) | `160 hrs` | `$10.09` | `$5.04` | `~$0.20` | `$0.00` (`<100 GB`) | **`~$10.29 / mo`** | **`~$5.24 / mo`** |
| **Daily 8h Open Lab, 1 Room** (heavy: 20 on 1 map nonstop) | `160 hrs` | `$10.09` | `$5.04` | `~$0.20` | `~$74.97` (`933 GB` total) | **`~$85.26 / mo`** | **`~$80.21 / mo`** |
| **Worst-Case 24/7 Unguarded, 1 Room** | `720 hrs` | `$45.40` *(4x burst `$181.58`)* | `$22.70` *(4x burst `$90.79`)* | `~$1.00` | Crowd-dependent | **`~$46.40 / mo`** | **`~$23.70 / mo`** |

> **Key FinOps Lesson from Wire Measurements:** Before Option B, naive full-map `10 Hz` broadcasts scaled quadratically $O(N^2)$ (`13,922 B/snapshot` at 50 players crowded onto Village = `25.06 GB/hr`), saturating AWS's `4.0 MB/s` `HTTP_INGRESS` cap. With Option B's compact snapshots, adaptive `5 Hz` crowding cadence, and nearest-`25` Spatial AOI (Section 6 below), **100 crowded players on Village consume only `2.07 MB/s` (`7.28 GB/hr`)**—keeping real weekly classroom courses comfortably inside AWS's `100 GB/month` free tier at **`~$0.60–$1.11/month`**. Full derivation tables live in [`docs/COOP_MULTIPLAYER_ARCHITECTURE_AND_COST.md`](../COOP_MULTIPLAYER_ARCHITECTURE_AND_COST.md).

---

## 6. Load Testing to 100–150 Students in One Single Room (AWS `HTTP_INGRESS` Quotas, Option B & Before/After Benchmarks)

We built a reusable **3-level load-test suite**—[`src/MultiplayerServer/load-test.mjs`](../../src/MultiplayerServer/load-test.mjs) (`--mode=local|live|hybrid`), [`load-test-worker.mjs`](../../src/MultiplayerServer/load-test-worker.mjs), and [`src/StatefulGrader/scripts/load_test_multiplayer.py`](../../src/StatefulGrader/scripts/load_test_multiplayer.py)—to stress-test the server, live AWS Lambda MicroVMs (`AwsWarriorDev`), and real Headless Chrome Three.js clients.

### 6.1 What Live Load Testing Caught Against Official AWS Lambda MicroVM Quotas

Official AWS Lambda MicroVMs documentation defines strict `HTTP_INGRESS` per-MicroVM limits scaled by peak vCPU (`4x` baseline at `2 GB : 1 vCPU`):

| `mpMinMemoryMiB` (Baseline) | Peak Memory / vCPU (`4x`) | `HTTP_INGRESS` Sustained Bandwidth (`2 MB/s / vCPU`) | Burst Allowance (`10 MB / vCPU`) | Max Concurrent Connections (`150 + 50/add'l vCPU`, cap `600`) |
| --- | --- | --- | --- | --- |
| **`512 MiB`** (`0.25 vCPU`) | `2 GB` / **`1 vCPU`** | **`2 MB/s`** | `10 MB` | **`150`** |
| **`1024 MiB`** (`0.5 vCPU`, default) | `4 GB` / **`2 vCPU`** | **`4 MB/s`** | `20 MB` | **`200`** |
| **`2048 MiB`** (`1 vCPU`) | `8 GB` / **`4 vCPU`** | **`8 MB/s`** | `40 MB` | **`300`** |
| **`4096 MiB`** (`2 vCPU`) | `16 GB` / **`8 vCPU`** | **`16 MB/s`** | `80 MB` | **`500`** |
| **`8192 MiB`** (`4 vCPU`) | `32 GB` / **`16 vCPU`** | **`32 MB/s`** | `160 MB` | **`600`** *(hard ceiling)* |

*(Control plane `CreateMicrovmAuthToken` defaults to `50 req/s` burst and `RunMicrovm` to `5 req/s`, both adjustable via Service Quotas; max MicroVM lifespan is `28,800s` = 8 hours.)*

Our initial 50-player load test on `AwsWarriorDev` (`v16.0`, `1024 MiB` -> **`4.0 MB/s`** sustained cap) exposed two real bottlenecks immediately:
1. **Server TCP Bufferbloat at `4.0 MB/s` (`HTTP_INGRESS` Throttle):** Fifty crowded players at `10 Hz` demanded `6.8 MB/s`, saturating AWS's `4.0 MB/s` cap (`4.45 MB/s` observed with burst drain). Without checking `ws.bufferedAmount`, stale snapshots queued up for seconds, driving `ping RTT p99` from `221 ms` to **`14,325 ms`**.
2. **Client WebGL Draw-Call Explosion:** Rendering 49 remote animated heroes with `castShadow = true` scaled draw calls linearly from `254` to **`7,617` calls/frame** (~`150` draw calls per peer).

### 6.2 Option B Engineering: From 50-Player $O(N^2)$ to 150-Player $O(N)$ + Fill-First Overflow

![Option B Client WebGL Draw Calls and Bounded Spatial AOI Snapshot Payload Scaling](../images/part9_chart_02_webgl_and_payload_scaling.jpg)
*Left: Real Headless Chrome Three.js WebGL draw calls stay flat at `2,525–3,185` (with `541` flat geometries and `20` lazy-loaded models) all the way from `21` to `150` concurrent players. Right: Snapshot payload size flattens from `33.8 KB` ($O(N^2)$ naive) to `4.3 KB` (`-87%`) via compact serialization and nearest-`25` Spatial AOI.*

To let an entire **100–150 student lecture cohort** share **one single `1024 MiB` MicroVM room** smoothly:

1. **Server Backpressure Guard & Adaptive Crowding Cadence (`server.mjs`)**: Skips volatile periodic `snapshot` writes to any socket with `ws.bufferedAmount > 64 KiB` (never dropping combat, kill, `map_sync`, or `pong` frames) and automatically halves snapshot cadence from `10 Hz` to `5 Hz` when `> 20` players crowd one map (keeping `10 Hz` monster physics and `10 Hz` snapshots on normal maps).
2. **Compact Snapshots & Metadata Separation (`world-sim.mjs`, `multiplayer-client.js`)**: Above `15` players on a map, periodic snapshots send compact players (`{ id, state, x, z, yaw, hp }`) and compact monsters (`{ id, x, z, yaw, hp, alive, state }`) while static metadata (`name`, `hero`, `weapon`, `shield`, `finish`, `maxHp`) is hydrated once via `welcome` / `map_sync` / `player_join` / `player_meta` (`_playerMeta` client cache). Room capacity raised to **`MAX_PLAYERS_PER_ROOM = 150`** (`MP_MAX_PLAYERS_PER_ROOM`) with `176` non-overlapping concentric spawn slots.
3. **Server-Side Nearest-25 Spatial AOI (`world-sim.mjs`, `server.mjs`)**: Above `25` players on a map (`MP_AOI_MAX_PLAYERS`), each socket receives only its **nearest `25` peers** (`metaVersion`-tracked so newly entering peers or gear swaps hydrate cleanly on the very next tick without $O(N^2)$ `player_meta` fan-out), distance-filtered attacks/magic (`110` units), accurate `mapPlayerCount` / `roomPlayerCount` for the HUD badge (`Co-op: 100 Online`), and lightweight `1 Hz` `[x, z]` minimap coordinates for out-of-AOI classmates.
4. **Client Lazy 3D Mesh Loading & Shadow Culling (`remote-players.js`, `main.js`)**: Disabled `castShadow` on remote peer meshes/equipment (keeping `receiveShadow = true`), capped visible 3D peers to the nearest **`20`** (`12` on Low quality) within `95` units, deferred FBX/GLB hero/weapon loading and nameplate canvas creation until a peer enters the visible budget, and added hysteresis disposal beyond `26` loaded models.
5. **Fill-First Bin-Packing Overflow (`multiplayer_handler/app.py`, `multiplayer-client.js`)**: When `MP_MAX_ACTIVE_MICROVMS >= 2`, students always pack into `cloudlands` first (`1` VM = minimal cost). If `cloudlands` reaches capacity (`4429 Room full`), the Control Plane records a `45s` `fullUntil` DynamoDB hint and seamlessly routes overflow arrivals to `cloudlands-2` (without overwriting their saved primary room in `localStorage`, so future sessions pack back into `cloudlands` first while `cloudlands-2` auto-suspends to `$0` when empty).

### 6.3 Measured Before vs. After Live AWS (`AwsWarriorDev`) & Chrome Benchmarks

![Live AWS Lambda MicroVM Load Tests showing 61.2x Lower p99 RTT and Bandwidth Below AWS 4.0 MB/s HTTP_INGRESS Cap](../images/part9_chart_01_live_aws_loadtest_evolution.jpg)
*Live `AwsWarriorDev` (`1024 MiB`, HK ↔ `us-east-1`) progression: `v16.0` (50 crowded) hit AWS's `4.0 MB/s` sustained `HTTP_INGRESS` throttle (`14.3s` p99 RTT); `v18.0` Option B runs **150 concurrent players in one room** at `3.29 MB/s` crowded (`2.54 MB/s` split) with **`234 ms` p99 RTT (`61.2x` faster)** and zero drops.*

| Benchmark & Metric | Before (`v16.0`, 50 Players) | Mid-Step (`v17.0`, 50 Players) | **Option B (`v18.0`, 100 Live AWS)** | **Option B (`v18.0`, 150 Live AWS + Chrome)** |
| --- | --- | --- | --- | --- |
| **Live AWS Cold Thundering Herd (`POST /Prod/mp/join`)** | `50/50` `200` in `4.47 s` (`1` VM) | `50/50` `200` in `3.04 s` (`1` VM) | `100/100` `200` (`0` retries) in `3.28 s` (`1` VM) | **`150/150` `200` (`0` retries) in `3.34 s`** (`p50 = 350.3 ms`, `1` VM) |
| **Live AWS Overflow Cap Check** | `51st` -> `4429` | `51st` -> `4429` | N/A *(cap raised to 150)* | **`151st` -> `4429 Room full`** *(triggers fill-first overflow)* |
| **Live AWS Crowded Village — Snapshot Payload** | `14,383 B` | `14,383 B` | `4,235 B` | **`4,353 B`** (`-69.7%` at **`3x` players**) |
| **Live AWS Crowded Village — Ping RTT (`p50` / `p95` / `p99`)** | `221` / `10,186` / `14,325 ms` | `221` / `232` / `439 ms` | `211.9` / `228.0` / `231.9 ms` | **`208.7` / `227.1` / `234.1 ms`** (**`61.2x` faster p99**, `0` drops) |
| **Live AWS Crowded Village — Snapshot Gap p99** | `2,248.3 ms` | `602.1 ms` | `208.0 ms` (`5.14 Hz`) | **`209.7 ms`** (`5.28 Hz` steady) |
| **Live AWS Crowded Village — Egress vs. `4.0 MB/s` Cap** | `4.45 MB/s` *(throttled)* (`15.27 GB/hr`) | `3.57 MB/s` (`12.26 GB/hr`) | `2.07 MB/s` (`7.28 GB/hr`) | **`3.29 MB/s`** *(82% of cap, `0` throttle!)* (**`11.56 GB/hr`**) |
| **Live AWS 4-Map Split — Ping RTT (`p50` / `p99`) & Egress** | `9,144` / `18,323 ms` (`13.25 GB/hr`) | `204` / `217 ms` (`9.95 GB/hr`) | `223.2` / `233.5 ms` (`5.99 GB/hr`) | **`224.3` / `237.7 ms`** (**`2.54 MB/s` = `8.92 GB/hr`**, `63%` of cap) |
| **Level 1 Local Server (`150` bots)** | `79.4 MiB` RSS, `4.1%` CPU (`50` bots) | `78.8 MiB` RSS, `2.8%` CPU (`50` bots) | — | **`105.4 MiB` RSS, `10.0%` CPU** (`4.6%` split) |
| **Level 3 Real Chrome WebGL Calls / Geometries** | `7,617` calls / `791` geom (`50` players) | `3,185` calls / `740` geom (`50` players) | `3,175` calls / `541` geom (`100` players) | **`2,525` calls / `541` geom** *(flat `20` loaded models, `0` exceptions)* |
| **Level 3 Real Chrome Frame Time p99 (SwiftShader)** | `983.3 ms` (`50` players) | `400.0 ms` (`50` players) | `383.3 ms` (`100` players) | **`366.7 ms`** (`150` players — `2.68x` faster at `3x` players) |

---

## 7. Deployment Recipes, Admin CLI & End-to-End Verification

```bash
cd cdk
npm run build -- --voice --multiplayer

# Classroom single-room deploy (100-150 students in 'cloudlands', automatic fill-first overflow to 'cloudlands-2' if >150)
npx cdk deploy -c voice=true -c multiplayer=true \
  -c mpMinMemoryMiB=1024 \
  -c mpAllowedRooms=cloudlands \
  -c mpMaxActiveMicrovms=2 \
  -c mpNameBlocklist="customword1,exact:tutor2" \
  -c mpNameMaxChangesPerDay=5 \
  -c mpActiveHours=08:00-22:00+08:00 \
  -c 'mpShutdownCron=cron(0 15 * * ? *)' \
  --parameters SecretHash='<your-secret>'
```

Live runtime administration without redeploying (`~2s`):
```bash
python3 src/StatefulGrader/scripts/manage_multiplayer.py status --stack AwsWarrior
python3 src/StatefulGrader/scripts/manage_multiplayer.py blocklist --stack AwsWarrior --add "spamterm,exact:staff2"
python3 src/StatefulGrader/scripts/manage_multiplayer.py reset-name --stack AwsWarrior --email student@example.edu --lock
python3 src/StatefulGrader/scripts/manage_multiplayer.py disable --stack AwsWarrior --notice "Co-op paused for quiz."
```

### Verified Test Coverage (15 December 2026)

| Layer | Command | Verified Result |
| --- | --- | --- |
| **MicroVM Room Server** | `cd src/MultiplayerServer && npm test` | **10 passed** (tickets, spawn separation, shield sync, boss multi-contributor kill, `4408` AFK, `4409` eviction, backpressure guard + adaptive crowding, Option B compact snapshots + `player_meta` + nearest-$K$ Spatial AOI) |
| **Python Control Plane & Grader** | `cd src/StatefulGrader && pytest tests/ --ignore=tests/test_live_ws_integration.py --ignore=tests/test_live_multiplayer_integration.py` | **87 passed** (per-key caching, 3-layer configurable blocklist, `429` daily quota, `ApplyGuardrail` mock/fail-open/close, CLI `blocklist` & `reset-name`, fill-first bin-packing overflow + `fullUntil` recovery) |
| **Frontend V2 & Portal** | `cd web-game && node --test tests/*.test.mjs` | **369 passed** (3D hero/weapon/shield/Cloud Arts remote sync, Settings modal, camera viewports, front-of-sign `G`, `400`/`429` inline errors, zero-`innerHTML` audit, `4429` automatic overflow retry, Option B compact AOI hydration + shadow/culling checks) |
| **AWS CDK Infrastructure** | `cd cdk && npm run check && npm test` | `tsc --noEmit` clean, **14 passed** (`CfnMicrovmImage`, `CfnGuardrail`, pinned `CfnGuardrailVersion`, scoped `bedrock:ApplyGuardrail`, `GAME_SESSION_TABLE`, `TeacherAdminApi`) |
| **2-Browser Headless Chrome E2E** | `node web-game/tests/multiplayer-browser-integration.mjs` | **11 / 11 scenarios passed** (non-overlapping spawns, live 3D weapons/shields/Cloud Arts, `CO-OP KILL!`, map isolation, `?solo=1`, Safe Solo breaker, session takeover, inline XSS/blocklist rejection) |
| **3-Level Load Test Suite (Local 150 / Live AWS 150 / Chrome 150)** | `node src/MultiplayerServer/load-test.mjs --mode=local --bots=150` + `load_test_multiplayer.py --stack AwsWarriorDev --bots 150` + `load-test.mjs --mode=hybrid` | **Passed** (`150/150` live AWS `AwsWarriorDev` `v18.0` single-room `3.29 MB/s` crowded / `2.54 MB/s` split, `234.1 ms` p99 RTT, `151st` -> `4429`, `0` drops/errors; `150/150` local `10%` CPU / `105 MiB` RSS; `150` players in Chrome `2,525` draw calls / `541` flat geometries) |

---

### Series Navigation
- **Next:** [**Part 10 — Zero-Secret Teacher Admin Portal, 7-Sheet Excel Moderation & Academic Integrity**](PART10_TEACHER_ADMIN_AND_ACADEMIC_INTEGRITY.md)
- **Full Series Index:** [**The Legend of AWS Warrior V2 — 10-Part Technical Blog Series**](README.md)
