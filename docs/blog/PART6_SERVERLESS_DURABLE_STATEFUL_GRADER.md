## The Legend of AWS Warrior V2 (Part 6 — Inside the Serverless Stateful Grader): Browser-to-WebSocket Lifecycle, Python 3.14 Lambda Durable Execution ($0 Idle Wait), Async Cost Optimization & Deadlock-Free Exception Handling

**By Cyrus Wong**
*AWS AI Hero | AWS AI User Group Hong Kong Leader | Programme Leader of Higher Diploma in Cloud and Data Centre Administration (IT114115), Hong Kong Institute of Information Technology (HKIIT)*

> **Scope (12 December 2026).** Generating hands-on AWS missions happens offline before class. **This post is about how the game itself works at runtime** when hundreds of students play **The Legend of AWS Warrior V2** ([`The-Legend-of-AWS-Warrior`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior)) in a browser and trigger live CloudFormation provisioning, two-tier Challenge vs. Detailed Guide delivery, workload testing, check-only complexity grading, and cleanup inside their own **AWS Academy Learner Lab** accounts—powered by **CloudFront** (serving self-hosted `game-v2.html` directly at `/`), **100% native Python 3.14 Platform REST APIs & AWS Lambda Durable Execution (`src/StatefulGrader`)**, **API Gateway WebSocket (`/ws`)**, and **DynamoDB**.

![The Legend of AWS Warrior V2 — Inside the Serverless Stateful Grader](../images/aws_warrior_v2_blog_part6_cover.jpg)

---

## 1. Why a Stateless REST Grader Breaks Down on Real Cloud Debugging Labs

In our original V1 .NET 8 grader, grading was stateless: a student created an S3 bucket or IAM role from scratch, defeated a monster, and a single synchronous API Gateway → Lambda call ran NUnit checks in under 5 seconds.

That works great for simple *"create resource X"* tasks—but real cloud engineering is **stateful**:
1. **Pre-provisioned broken environments (`modify` & `debug` missions)**: When a student talks to an NPC guide, the game must deploy a randomized `setup.cfn.yaml` stack (e.g., an SQS queue with the wrong `VisibilityTimeout`, a Lambda function pointing to a nonexistent DynamoDB table, or an RDS instance/VPC) directly into the student's AWS account and wait until it is genuinely `ACTIVE`.
2. **Long-running CloudFormation stacks break API Gateway and classic Lambda**: API Gateway REST times out at **29 seconds**, and even an async classic Lambda hits a hard **15-minute ceiling** while burning billed GB-seconds inside `time.sleep()` polling loops.
3. **Real classroom chaos**: Students refresh tabs mid-setup, hammer the **Reset** button while a previous stack is still deleting, leave files inside S3 buckets so CloudFormation hits `DELETE_FAILED`, or let their 4-hour AWS Academy session expire mid-mission.

To handle all three cleanly at near-zero idle cost—and eliminate the operational overhead of maintaining dual C#/.NET 8 and React CRA stacks—we completed a **full Python 3.14 native migration** (`src/StatefulGrader`), retiring the legacy C#/.NET 8 grader and CRA `web-app/`. Today, a unified Python 3.14 backend powers both the platform REST APIs (`platform_api/app.py`: `/keygen`, `/keytest`, `POST /awsaccount` JSON credential submission + `GET /awsaccount?action=status` live STS countdown/expiry checks, `/getpassedtest`, `/getthelastfailedtest`, `/resetmarks`, with atomic DynamoDB `TransactWriteItems` transactions) and the **API Gateway WebSocket (`/ws`) + Python 3.14 AWS Lambda Durable Execution** grader, paired with self-hosted `game-v2.html` directly at `/` (plus lightweight vanilla `/marks` and `/tasks` routes, CloudFront security response headers, and least-privilege IAM).

---

## 2. End-to-End Request Lifecycle: From Browser Keypress to Student AWS Account

Every stateful mission follows a deterministic **Two-Turn WebSocket Lifecycle** connecting the student's browser (`web-game/game-v2.html` or vanilla `/tasks.html`) to Account A (the grading platform) and Account B (the student's isolated 4-hour AWS Academy Learner Lab account):

![Serverless Durable Stateful Grader — End-to-End Execution Flow](../images/aws_warrior_v2_part6_durable_grader_sequence_diagram.jpg)

### Key Architectural Separation Between the Two Lambdas
- **`StatefulGameWebSocketHandlerFunction` (`game_ws_handler/app.py`) — Stateless Fast Ingress**:
  - Maps `apiKey` → canonical student email via `ApiKeyLookupTable`, enforces live `GraderConfigTable` toggles / UTC exam windows / email allowlists, applies per-action cooldowns (`talk: 2s`, `reset: 4s`, `reset-all: 8s`, `skip: 4s`), acquires a per-student lease in `WebSocketExecutionGuardTable`, fires an **asynchronous** invocation to the durable worker, and returns immediately so API Gateway never blocks.
- **`StatefulGameCommandFunction` (`game_command_handler/app.py`) — Durable Orchestrator**:
  - Uses `@durable_execution`, `@durable_step`, and `context.wait(Duration.from_seconds(...))` from `aws_durable_execution_sdk_python`, pushing live progress frames back to the browser over `apigatewaymanagementapi.post_to_connection()`.

![The Legend of AWS Warrior V2 — Serverless Durable Stateful Grader Runtime Architecture](../images/aws_warrior_v2_part8_stateful_durable_grader.jpg)

---

## 3. How Async + Python 3.14 Lambda Durable Execution Eliminate Idle Cost

Waiting on AWS CloudFormation is the single biggest cost and timeout trap in automated lab graders. Deploying an RDS instance, EFS mount target, or VPC NAT configuration can take **5 to 20+ minutes**, while actual CPU work inside the grader takes **less than 2 seconds**.

### 3.1 Zero-Wait-Cost Adaptive Polling (`context.wait()`)
Instead of holding a Lambda container open with `time.sleep()`, `start_setup_stack_async()` kicks off `cfn.create_stack()` in `<1s` and returns control to the top-level `@durable_execution` loop, which suspends via `context.wait()` using `adaptive_poll_interval_seconds()`:

- **Polls 1–3**: every **`10s`** (fast feedback for SQS, DynamoDB, Lambda, SNS stacks that finish in 15–30s).
- **Polls 4–12**: every **`20s`** (medium stacks).
- **Polls 13–120 (`MAX_CFN_DURABLE_POLLS = 120`)**: every **`30s`** (supports **50+ minute** stacks safely inside the 1-hour durable execution timeout).

During every `context.wait()`, Lambda checkpoints execution state and **suspends completely (`$0` GB-seconds billed while waiting)**. Each wake-up executes for ~0.5s to poll `describe_stacks()` + `describe_stack_events()`, stream human-readable status updates (`[Setup · 1:10] Deploying 'aws-game-...': CREATE_IN_PROGRESS — ...`) over `/ws`, and immediately suspend again.

### 3.2 Archetype-Aware Cleanup Routing & Per-Task Session Seeding
When a student passes a mission—or clicks **Reset task** / **Skip task**—teardown must stay fast **without** leaving orphaned student-created resources behind:
- **Per-Task `game:task_id` Session RNG Seed (`common/session.py`)**: `generate_session()` deterministically seeds Jinja2 random names by `student_id:account_id:game:task_id` (plus `:r{attempt}` on reset). That guarantees consecutive tasks never reuse the same physical resource name (eliminating AWS service cooldown failures such as Amazon SQS's 60-second `QueueDeletedRecently` error).
- **Archetype-Aware Cleanup (`has_setup_cfn_resources()` in `common/services/task_service.py`)**:
  - For **`modify` and `debug` tasks** (where `setup.cfn.yaml` defines real CloudFormation resources), the backend fires **`cfn.delete_stack()` asynchronously (`<1s` compute)** and lets CloudFormation tear down the stack in the background without blocking marks or the next task.
  - For **empty-setup `create` tasks** (`setup.cfn.yaml` has `Resources: {}`, so the student created resources directly via Console/CLI/SDK), AST-driven `run_cleanup()` executes the task's own idempotent **`test_06_cleanup.py`** with `boto3` so student-created resources are cleanly removed before the next mission.

| Dimension | Classic Blocking Lambda (`time.sleep`) | Python 3.14 Durable + Archetype Cleanup |
| --- | --- | --- |
| **Max Setup Stack Duration** | Hard **15-minute** Lambda ceiling (fails on slow RDS/VPC) | **50+ minutes** (`MAX_CFN_DURABLE_POLLS=120`, 1-hr durable timeout) |
| **Billed Compute While Waiting (15-min RDS stack)** | **900s** continuous GB-seconds billed | **~15–20s** total (~0.5s × ~35 wake-ups; **`$0` while suspended**) |
| **Cleanup / Reset / Skip Wait Time** | 30s–5min blocking student UI & marks | **`<1s` async `DeleteStack`** (`modify`/`debug`) or idempotent **`test_06_cleanup.py`** (`create`) |
| **Live Browser Progress** | Silent spinner until HTTP timeout | Real-time `SETTING UP...` / `CLEANING UP...` / `GRADING...` events over `/ws` |

---

## 4. Handling Every Real-World Exception & Edge Case Without Deadlocks

Running real CloudFormation stacks inside hundreds of student accounts surfaces ugly failure modes that never show up on a happy-path demo. Here are the **9 exception-handling and operational reliability patterns** engineered directly into `src/StatefulGrader` and its CDK stack:

### 1. Immediate `0s` Mid-Setup Lock Preemption
Normally, an owner-token `WebSocketExecutionGuardTable` lease (`TTL 600s` for `talk`, renewed across durable polling) prevents a student from double-triggering grading while a durable setup is suspended (`SuspendExecution` keeps the guard lease active across pauses and stale pollers exit cleanly if preempted). But what if a student wants to **Reset** or **Skip** a stuck 10-minute setup right now?
- Recovery actions (`reset`, `reset-all`, `skip`) set **`RECOVERY_STALE_LOCK_SECONDS = 0`**, preempting the in-flight lock instantaneously, firing async `cfn.delete_stack()`, and updating `TaskStateTable`. When the suspended durable poller wakes up on its next tick, it detects the state change and exits cleanly without overwriting the student's new state.

### 2. Stack Suffix Rotation (`-r2`, `-r3`) Prevents `AlreadyExistsException`
Because `reset` fires async `cfn.delete_stack()` and returns in `<1s`, the old stack is still `DELETE_IN_PROGRESS` if the student immediately clicks **Talk** again.
- Each `reset` increments `reset_count` in `TaskStateTable`, deterministically appending `-r2`, `-r3`, … to `stack_name` (`aws-game-bold-curie-setup-412-r2`)—eliminating `AlreadyExistsException` collisions completely while keeping deletion 100% non-blocking.

### 3. `ROLLBACK_COMPLETE` Self-Healing & Raw CFN Failure Surfacing
If a setup stack fails and lands in `ROLLBACK_COMPLETE` or `ROLLBACK_FAILED`, CloudFormation refuses to update or reuse that stack name.
- Before creating a stack, `common/cfn_monitor.py` automatically detects and deletes `ROLLBACK_COMPLETE` / `ROLLBACK_FAILED` stacks.
- If setup fails live, `StatefulGrader` extracts the **raw CloudFormation failing resource events** plus a direct **AWS CloudFormation Console URL** (`cfn_console_url()`) and pushes them to AWS Warrior V2, which opens the **`TASK SETUP FAILED`** dialog with one-click **Reset task** and **Skip task** buttons.

### 4. Transient CloudFormation `Throttling` Durable Retry
When 40 students in a classroom start a lab at the same second, AWS CloudFormation `DescribeStacks` can return `Throttling`, `ThrottlingException`, `RequestLimitExceeded`, or `TooManyRequestsException`.
- Instead of aborting setup, `poll_setup_stack_once()` returns `status="THROTTLED"` and the `@durable_execution` loop simply sleeps via `context.wait()` and retries cleanly on the next tick.

### 5. Non-Blocking `DELETE_FAILED` (Marks Are Never Lost to Cleanup Errors)
If a student created extra objects inside an S3 bucket provisioned by `setup.cfn.yaml`, CloudFormation stack deletion fails with `DELETE_FAILED`.
- `StatefulGrader` **always writes marks to `PassedTestTable` and marks the mission `COMPLETED` first**, then runs async cleanup. Even if cleanup errors or hits `DELETE_FAILED`, the student keeps their marks and can advance immediately (while seeing the cleanup Console URL if manual cleanup is needed).

### 6. Passed & Failed S3 Reports, On-Demand Re-Signing, Resolved Failure Suppression & Graceful Degradation
- **Passed-Check S3 HTML Reports (`TestRunner.run_phase`)**: Previously, only failed checks uploaded HTML pytest reports to `TestResultBucket`. Now `TestRunner.run_phase` uploads HTML reports for **both passed and failed `check` runs**, persisting `LogUrl` in `PassedTestTable` so students can inspect passing verification reports right inside **My Marks**.
- **On-Demand Presigned URL Re-Signing (`platform_api/app.py`)**: A classic AWS Lambda trap is presigning an S3 URL with a 7-day expiry inside Lambda and storing that URL in DynamoDB—because Lambda's temporary IAM execution role STS token expires in hours, turning stored URLs into `403 ExpiredToken` links long before 7 days! `_refresh_report_url()` in `platform_api/app.py` (granted read access to `TestResultBucket` in CDK) now extracts the bucket/key and re-signs every stored `TestResultBucket` report URL freshly on demand when `GET /Prod/getpassedtest` or `GET /Prod/getthelastfailedtest` is called.
- **Resolved Failure Suppression (`web-game/v2/account-api.js`)**: Once a student retries and passes a mission, `resolveActiveLastFailed()` suppresses the stale prior failure entry from `FailedTestTable` in **My Marks** so students aren't greeted by an outdated `"Last failed check"` alert for a mission they already mastered.
- **Swallowing Disconnected WebSockets (`GoneException`) & S3 Upload Errors**: `_default_send_ws()` catches `GoneException` cleanly without aborting durable execution or rolling back marks, and transient S3 upload failures log a warning while still returning a clean grading payload instead of crashing.

### 7. `challenge -> check` Retry Rewind & Preserved Error Logs
In `debug` missions (like `003_lambda_dynamodb_debug`), Turn 2 runs `test_04_challenge.py` (sending a live workload) followed by `test_05_check.py`. If `challenge` passes once but `check` fails, retrying after a fix *must* re-run `challenge`!
- `_rewind_challenge_on_check_failure()` automatically rewinds a passed `challenge` phase back to `PENDING` on `check` failure without double-counting points, and preserves the failed `check` `report_url` on NPC resume.
- On the browser side (`web-game/v2/main.js`), a failed check immediately re-opens the mission dialog with `#task-check-banner`, a safe `http(s)` **View Unit Test Error Log (S3 Report)** link (persisted in `lastLogUrl` across page reloads and blocking unsafe `javascript:` URIs), top-center `#mission-result-banner` (`NEEDS FIX ✕`), and red `.quest-card.state-failed` styling.

### 8. Zero-Trust Subprocess Credential Isolation, `voc-cancel-cred` & Zip-Slip Protection
Running student-targeted `pytest` inside Account A's Lambda requires strict blast-radius containment:
- **Complete Account A Env Stripping**: Before spawning the `pytest` subprocess, `StatefulGrader` strips **all** Account A Lambda IAM credentials (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN`, `AWS_SECURITY_TOKEN`, `AWS_PROFILE`) and injects *only* the student's Account B temporary keys from `AwsAccountTable` plus pre-rendered `AWS_GAME_SESSION_JSON`. Zero AWS secret keys are ever persisted in `TaskStateTable`.
- **4-Hour AWS Academy `policy/voc-cancel-cred` Detection**: Detects both standard `ExpiredToken` / `InvalidClientTokenId` *and* AWS Academy's explicit deny (`policy/voc-cancel-cred`) as `ExpiredAwsSessionError`, returning a clear message telling the student to refresh their 4-hour Learner Lab credentials.
- **Zip-Slip Safe Extraction (`_safe_extract_zip`)**: When unpacking rule packs from `GameSourceBucket`, every archive member path is resolved and verified to stay strictly inside the `/tmp` extraction root.

### 9. Live Runtime UX, Strict NPC Busy Lockout & Classroom Polish (`web-game/v2/`)
Real classroom playtesting exposed subtle frontend-to-backend race conditions and browser security gotchas that we fixed end-to-end across `src/StatefulGrader` and `web-game/v2/`:
- **Live `SETTING UP...` / `CLEANING UP...` / `GRADING...` Elapsed-vs-Expected Progress Banners, Strict `G` Proximity & Busy Lockout (`common/models/task_manifest.py`, `game_command_handler/app.py`, `web-game/v2/main.js`)**: `TaskManifest` parses all 4 live-measured integer wait-time estimates (`setup_seconds_estimate`, `check_seconds_estimate`, `check_fail_seconds_estimate`, `cleanup_seconds_estimate`) from each task's `metadata.json` (with graceful `catalog.json` fallback) and `game_command_handler/app.py` streams phase-aware **`expected_seconds`** on WebSocket `RUNNING` progress frames (`setup`, `check`, `cleanup`, `reset`, `skip`). In the browser, `#mission-result-timer` displays elapsed vs. expected wait (`12s / ~35s`, smoothly transitioning to `42s (est. ~35s)` on overtime or a plain stopwatch when unmeasured), Task Modal & Quest Card surface compact `Est. wait: Setup · Check · Cleanup` pills, `button[data-control-action="task"]` (`G Get task`) disables via `updateBusyControls()` (`"Setting up..."` / `"Cleaning up..."` / `"Grading..."`), `G` strictly enforces proximity (`12` units for guides even with an active quest, `16` units for AWS signs and dialogue auto-close; players use **Mission details** on the Quest Card anytime), and **`Ctrl+Alt+M` Infinitive Magic Mode** uses capture-phase key handling with an unmistakable `∞ / 100` HUD bar and floating cue—paired cleanly with server-side `WebSocketExecutionGuardTable` owner-token leases.
- **Check-Only Complexity Marks, `reconcile_hint_used` & Permanent Hint Tracking (`challenge.md` vs. `instruction.md`)**: Every phase except `check` (`setup`, `ready`, `answer`, `challenge`, `cleanup`) scores `0`; passing `check` awards `manifest.marks` from `metadata.json` (a strict even integer `>= 2`; defaults: `beginner=20`, `intermediate=40`, `advanced=60`), halved (`10/20/30`) if the student unlocked the Console-only Detailed Guide while keeping full RPG `+20 MP`/`+100 XP` combat rewards intact (`VoiceWalletRewardRepository` atomic `TransactWriteItems`). To prevent browser DevTools peeking, `talk` and `status` return **only** `challenge.md` by default and never transmit `instruction.md` until the student triggers fast guard-bypassing WebSocket **`action: "unlock_instruction"`** (reconciled safely against concurrent `execute_phase` runs via `reconcile_hint_used`). Unlocking persists a **permanent `HINT_USED#<game>#<task_id>`** record in DynamoDB that survives single-task `Reset task`, `Skip`, AND `POST /Prod/resetmarks` (clearable only by instructors via `scripts/clear_hint_used.py`), and `PassedTestTable` records `Marks`, `FullMarks`, and `HintUsed` (`GET /Prod/getpassedtest` exposes `mark`, `full_marks`, `hint_used`, rendered in `#marks-dialog` as `10 / 20` + `Guide (-50%)`).
- **Fail-Fast Metadata & `challenge.md` Gate 2 + Zero-Restart Warm-Lambda S3 Zip Cache Refresh (`upload_game_source.py`, `cdk/lib/warrior-stack.ts`, `common/pytest_runner.py`)**: Before packaging or deploying any rule pack, `validate_pack_metadata()` in `upload_game_source.py` (opt-out `--allow-missing-metadata`) and `validateRulePackMetadata()` in CDK `WarriorStack` fail fast if any task lacks a non-empty `challenge.md` or a valid `metadata.json` with even `marks >= 2` and all 4 integer wait estimates (while `TaskManifest.from_task_dir()` retains a safe runtime fallback for any legacy zip already on S3). At runtime, whenever an instructor uploads a refreshed `sources/<game>.zip` to `GameSourceBucket`, `build_source_fingerprint()` calls `s3.head_object` (`{source}|etag={etag}|size={size}|lm={lm}`) and compares against `/tmp/<game>_source.txt`—automatically clearing `/tmp/<game>` and extracting the updated archive on warm Lambda containers with zero manual restart required.
- **DB-Backed NPC Cooldown & Immediate Lab Pack Victory Celebration**: `TaskStateTable` persists visited `<mapId>:<guideName>` guides (`visited_npcs`) with a **30-minute cooldown** (`NPC_COOLDOWN_SECONDS=1800`) and automatic **13-guide wrap-around** (`NPC_VISITED`), synced across reloads and devices; meanwhile `_attach_progress_summary()` returns `total_tasks` and `all_completed` so passing the final mission immediately triggers V2's 3D golden particle burst, `PACK COMPLETE 🏆` banner, and `ALL MISSIONS COMPLETE 🏆` celebration modal without requiring another NPC visit.
- **Distinct `Open Task` / `View Report` Labels & `#confirm-dialog` Reset Guards**: Failure banners and dialogs clearly separate **`Open Task`** (reopen instructions) from **`View Report`** (open the S3 HTML pytest report)—with **`Open Result`** / **`View My Marks`** on pass—while `.task-danger-actions` (**Reset task** / **Skip task** on the far left) are physically separated from **Close** and guarded by native `<dialog id="confirm-dialog">` (with typed **`RESET`** confirmation required for **Reset All Marks**).
- **Cross-Origin `#report-dialog` `pytest-html` v4.2.0 Sandbox Fix**: `pytest-html` v4.2.0 accesses `sessionStorage` to render its interactive pass/fail table; an overly restrictive `sandbox="allow-scripts"` iframe threw `SecurityError` and rendered a blank page. Because `TestResultBucket` S3 URLs are cross-origin relative to CloudFront, setting `sandbox="allow-scripts allow-same-origin"` on `#report-frame` for cross-origin S3 reports (while tightening same-origin local docs to `sandbox=""`) restored full interactive S3 test reports inside the game with zero new tabs and full origin isolation.
- **6 Playable Heroes, Quadruped Forward Slash, MP-Driven Cloud Arts Picker & Offline SW (`v20261214-3`)**: Players can switch live across **6 playable heroes** (`web-game/v2/heroes.js`, default procedural `我的刀盾` + CC0 `ShibaInu.glb`, `Husky.glb`, `Fox.glb`, `RobotExpressive.glb`, and `castle_guard_01.fbx`) with `Jump_ToIdle` + `computeAnimalAttackSlash()` forward cleaves for dog/fox heroes, `hasSkinned` + separate `staticMaterial` (`skinning: false`) gear rendering and `Box3`-proportional super-magic overlays (`clone`, `avatar`, `titan`, `susanoo-mecha`) in `web-game/v2/magic-effects.js`, and an **MP-driven `Ready`/`Base`/`Combos`/`Ult` Cloud Arts picker + `Z`/`[`/`]` quick-cycle** (`web-game/v2/magic.js` auto-mapping all 18 arts to their cheapest valid recipes, unlocking all 18 in Free Mode). Assigning `globalThis.fetch` directly to a class property previously caused Chrome/Firefox/Safari to throw `TypeError: Illegal invocation` when preloading our 40 local CC0 `.wav`/`.ogg` samples under `web-game/resources/sfx/`. Wrapping `fetch` with a bound closure (`(...args) => globalThis.fetch(...args)`) in `web-game/v2/audio.js` immediately unlocked all 40 bundled Kenney SFX (paired with Service Worker cache `aws-warrior-assets-v20261214-3` and aligned `?v=` query strings), while `upload_game_source.py` strips build-time artifacts like `wrong_answer_test_result.txt` and native CDK `CfnGatewayTarget` + `admin/delete_orphan_api_keys.sh` keep stack teardown clean.

---

## 5. Zero-Redeploy Classroom Controls (`GraderConfigTable`) & 3-Layer Chaos Verification

### Live Lab Pack & Exam-Window Toggles
The native Python 3.14 backend (`BACKEND#python`) and every rule pack (`PYTHON_SOURCE#sample`, `PYTHON_SOURCE#game01`) are controlled live in DynamoDB `GraderConfigTable` via `manage_grader_config.py` or `POST /Prod/admin/grader-config` (`x-admin-secret` constant-time auth):
- Toggling `BACKEND#python` or individual `PYTHON_SOURCE#<game>` rows takes effect immediately server-side with **zero rebuild or redeploy**.
- Private packs support UTC exam windows (`startsAt` / `endsAt`) and student `allowedEmails` allowlists, while `GET /Prod/grader-options` returns only pack metadata (never S3 bucket names or `s3://` URIs).

### Intentional Failure Testing (`qa_chaos_pack` & Staging Fault Injection)
To prove our exception handling actually works in real AWS without shipping backdoors in production, we built two complementary test harnesses:
1. **Admin-Only `qa_chaos_pack` (`src/StatefulGrader/qa_chaos_pack/`)**: 4 real AWS-Academy-safe fault missions (`010_setup_fail_rollback` triggering genuine `ROLLBACK_COMPLETE`, `020_check_fail_report` verifying HTML error logs, `030_cleanup_delete_failed` planting an S3 object to trigger real `DELETE_FAILED` while verifying marks still save, and `040_slow_setup_preempt` exercising live durable `context.wait()` and `0s` reset preemption).
2. **Staging-Only Fault Injector (`common/fault_injection.py`)**: Hard-disabled in production by CDK (`ENABLE_FAULT_INJECTION="false"`, stripping `inject_fault` at WebSocket ingress), and opt-in on disposable staging stacks (`-c enableFaultInjection=true`) to deterministically test `expired_token`, `ws_disconnect`, `cfn_throttled`, and `report_upload_fail`.

### 3-Layer Verification Coverage (Verified 12 December 2026)

| Verification Layer | Command | Verified Result | What It Proves |
| --- | --- | --- | --- |
| **Layer 1 — Offline Platform API, Durable Replay & Fault Matrix (`$0`, `~2.8s`)** | `pytest src/StatefulGrader/tests --ignore=src/StatefulGrader/tests/test_live_ws_integration.py -v` | **65 passed** | Native Python 3.14 Platform REST APIs (`POST /Prod/awsaccount` JSON body & `400` GET guard, live STS status, `mark`/`full_marks`/`hint_used`, on-demand S3 report re-signing, permanent `HINT_USED#` preservation on `/resetmarks`), check-only complexity `marks` & zero-leakage `unlock_instruction` (`reconcile_hint_used`), atomic `TransactWriteItems` writes, owner-token `ExecutionGuard` leases, AST-driven `run_cleanup()`, `TaskManifest` 4-phase wait estimates + `RUNNING` `expected_seconds`, `upload_game_source.py` Gate 2 `validate_pack_metadata`, `build_source_fingerprint()` warm-Lambda cache refresh, per-task `game:task_id` RNG, NPC cooldowns & `all_completed`, multi-wait `SuspendExecution` replay, `ROLLBACK_COMPLETE` healing, `0s` preemption, `-r2` rotation, `DELETE_FAILED` non-blocking marks, `challenge -> check` rewind, zip-slip, production fault disablement |
| **Layer 2 — Web Game, Portal & CDK Unit + Chrome E2E (`$0`, `~5s`)** | `node --test web-game/tests/*.test.mjs` + `cd cdk && npm run check && npm test` + `node web-game/tests/stateful-browser-integration.mjs` | **341 Node tests + 11 CDK tests + 8 Chrome E2E scenarios + 6-hero Chrome WebGL verification passed** | 6 playable heroes (`daodun` default + CC0 `shiba`/`husky`/`fox`/`robot` + `knight`), quadruped forward-slash kinematics, hero-aware Shadow Clones / `avatar` / `titan` / `susanoo-mecha`, MP-driven `Ready`/`Base`/`Combos`/`Ult` Cloud Arts picker + `Z` cycle, Challenge Mode (`100% Marks`) vs. confirm-guarded `Unlock Detailed Guide (-50% Marks)` + `Challenge | Detailed Guide` tabs & `#marks-dialog` `10 / 20` + `Guide (-50%)` badges, strict `G` proximity (`12u`/`16u`), `Ctrl+Alt+M` Infinitive Magic Mode (`∞ / 100`), live `SETTING UP...`/`CLEANING UP...`/`GRADING...` elapsed-vs-expected wait timers (`12s / ~35s` → overtime), Task Modal/Quest Card wait pills, `G`/click AWS sign Voice Practice priority during active quests/busy ops, strict NPC busy lockout & disabled `G Get task` button, `Open Task`/`View Report`, `#confirm-dialog` reset guards, cross-origin `#report-dialog` sandbox, resolved failure suppression, 40 Kenney SFX `window.fetch` binding, CDK native Python stack, CloudFront security headers, least-privilege IAM, & `validateRulePackMetadata` (`challenge.md` + `metadata.json`) fail-fast synth contracts |
| **Layer 3 — Live AWS WebSocket & CloudFront E2E** | `pytest src/StatefulGrader/tests/test_live_ws_integration.py -s -v` + `live-cloudfront-browser-smoke.mjs` | **6 live AWS WS tests** *(incl. 3-archetype Sample Pack E2E in **`439.23s`** & live `-50%` guide penalty persistence across `/resetmarks` in **`215.29s`**)* + **3 CloudFront Chrome checks** | Real durable `context.wait()`, `-r2` rotation, real non-empty S3 `DELETE_FAILED`, real `ROLLBACK_COMPLETE`, permanent `HINT_USED#` penalty verification (`10/20` marks across reset + `/resetmarks`), and full unhappy (`TESTS_FAILED` + S3 `report_url` + retry) & happy (`COMPLETED` + marks + archetype cleanup) paths across `001` (`create`), `002` (`modify`), and `003` (`debug`) |

---

## 6. Related Repositories

| Repository | Scope |
| --- | --- |
| [`The-Legend-of-AWS-Warrior`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior) | Full runtime stack: self-hosted 3D Action RPG frontend (`web-game/game-v2.html`), native Python 3.14 Platform APIs & Durable Stateful Grader (`src/StatefulGrader`), `qa_chaos_pack`, and AWS CDK infrastructure |
| [`aws-game-rule-sample`](https://github.com/wongcyrus/aws-game-rule-sample) | Public 3-archetype reference pack (`001` create, `002` modify, `003` debug) bundled into `sources/sample.zip` at CDK build time |
| [`aws-game-rule-builder`](https://github.com/wongcyrus/aws-game-rule-builder) | Separate offline Strands Python multi-agent pipeline that generates and 3-mode verifies new stateful AWS mission packs |
