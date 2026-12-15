# Native Python 3.14 Platform APIs & Stateful Grader (`src/StatefulGrader`)

`src/StatefulGrader` is the **sole native Python 3.14 backend** deployed by AWS CDK (`cdk/`), combining platform REST APIs (`platform_api/app.py`), the Durable Stateful CloudFormation WebSocket Grader (`game_ws_handler/`, `game_command_handler/`, `grader_config_handler/`), and the optional Co-op Multiplayer Lambda MicroVMs Control Plane (`multiplayer_handler/`).

Students choose enabled Python Lab Packs directly in **AWS Warrior V2** (`Account & Keys` at `/`) or standalone **`Tasks`** (`/tasks.html` / `/playground`), and review marks and S3 reports inside the in-game **`My Marks`** dialog (`AWS Labs` and `Voice Scores` tabs). Disabling `BACKEND#python` or individual `PYTHON_SOURCE#<game>` rows in `GraderConfigTable` enforces access server-side with zero rebuild or redeploy.

---

## Architecture

- **Platform REST APIs (`platform_api/app.py`)**:
  - `GET /Prod/keygen`: AES-256 encrypted deterministic student API key provisioning + `ApiKeyLookupTable` caching and API Gateway Usage Plan attachment (rate-limited, `SecretHash` auth).
  - `GET /Prod/keytest`: Validates `x-api-key` (and optional `email`) against `ApiKeyLookupTable` / API Gateway.
  - `POST /Prod/awsaccount`: Verifies temporary 4-hour AWS Academy Learner Lab STS credentials via `sts:GetCallerIdentity` from a JSON request body (rejecting credential query parameters on `GET` with `400`) and atomically binds `AwsAccountTable` via `TransactWriteItems` (plain Python dicts, preventing cross-student account sharing).
  - `GET /Prod/awsaccount?action=status`: Live-checks stored Account B STS validity (`valid` / `expired` / `missing`), returns saved UTC timestamp, age, and estimated remaining seconds out of the 4-hour (`14,400s`) Learner Lab session window for V2's top-bar countdown pill and `AWS KEY EXPIRED` alerts.
  - `GET /Prod/getpassedtest`, `GET /Prod/getthelastfailedtest`, `POST /Prod/resetmarks`: Returns passed/failed marks (including `mark`, `full_marks`, and `hint_used` from `PassedTestTable`) with on-demand freshly re-signed `TestResultBucket` S3 HTML report URLs (`_refresh_report_url()`, preventing expired Lambda STS token 403s) and resets student marks & `TaskStateTable` task rows while **preserving** permanent `HINT_USED#<game>#<task_id>` records and `reset_count` suffix counters (clearable by instructors via `scripts/clear_hint_used.py`).
- **WebSocket Ingress**: CloudFront forwards `/ws` (caching disabled) to an API Gateway v2 WebSocket API (`GameWebSocketApi`), invoking `StatefulGameWebSocketHandlerFunction` (`game_ws_handler/app.py`).
- **Zero-Wait-Cost Durable Execution & Async CloudFormation**:
  - `setup` starts `setup.cfn.yaml` asynchronously (`cfn.create_stack`, <1s) and polls via AWS Lambda Durable Execution `context.wait()` (adaptive 10s → 20s → 30s intervals, up to 1 hour total) so **$0 Lambda compute is billed while waiting** on slow CloudFormation stacks (e.g., RDS/VPC/CloudFront) and live CloudFormation events stream over WebSocket.
  - `cleanup`, `skip`, `reset`, and `reset-all` fire `cfn.delete_stack()` asynchronously (**<1s compute**, never blocking marks, skip, or next task). Resetting a task increments `reset_count` to rotate stack suffixes (`-r2`, `-r3`), preventing `AlreadyExistsException` collisions with background deletions.
  - If a stack reaches `CREATE_FAILED` or `DELETE_FAILED`, the raw CloudFormation status, failing resource events, and CloudFormation Console URL are surfaced so students can debug directly.
  - Recovery commands (`reset`, `reset-all`, `skip`) can always preempt an in-flight execution lock immediately (0s wait), and `POST /Prod/resetmarks` clears `TaskStateTable` alongside `PassedTestTable` and `FailedTestTable`.
- **Isolated Student Account Execution & Per-Task Session RNG**: `StatefulGameCommandFunction` loads the student's 4-hour AWS Academy credentials from the shared `AwsAccountTable`, runs each phase (`setup` → `ready` → `check` → `cleanup`) in an isolated subprocess with `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY`/`AWS_SESSION_TOKEN` stripped of Account A Lambda credentials, and passes pre-rendered Jinja variables via `AWS_GAME_SESSION_JSON` (read by the rule pack's `conftest.py`). Deterministic variables in `common/session.py` (`generate_session()`) are seeded per `student_id:account_id:game:task_id` (plus `:r{attempt}` on reset), preventing cross-task resource name collisions (such as SQS 60-second `QueueDeletedRecently` windows).
- **Archetype-Aware Cleanup Routing (`common/services/task_service.py`)**: `has_setup_cfn_resources()` inspects the rendered `setup.cfn.yaml`; `modify`/`debug` tasks with setup resources use `<1s` fire-and-forget async `cfn.delete_stack()`, whereas empty-setup `create` tasks run AST-driven `run_cleanup()` via `test_06_cleanup.py` with `boto3` so student-created resources are cleaned cleanly before the next task.
- **DB-Backed NPC Cooldown & Completion Metadata**: `TaskStateTable` persists visited `<mapId>:<guideName>` entries in `visited_npcs` with a `30`-minute (`NPC_COOLDOWN_SECONDS=1800`) cooldown and automatic 13-guide (`KNOWN_GUIDE_NPCS`) wrap-around (`NPC_VISITED` responses with `cooldown_remaining_seconds` and `visited_npc_cooldowns`). `_attach_progress_summary()` and `status` in `game_command_handler/app.py` also return `total_tasks` and `all_completed` so V2 immediately triggers its Lab Pack completion celebration upon passing the final mission.
- **Shared Marks, Two-Tier Challenge vs. Console-Only Detailed Guide Scoring, MP Rewards & Reports**:
  - **Check-Only Complexity Marks**: `setup`/`ready`/`answer`/`challenge`/`cleanup` award `0` marks; passing `check` awards `manifest.marks` (strict even integer `>= 2`; defaults: `beginner=20`, `intermediate=40`, `advanced=60`), halved (`10/20/30`) if the student unlocked the Detailed Guide (`instruction.md`), while full RPG combat rewards (**`+20 MP`** credited atomically via `TransactWriteItems` in `VoiceWalletRewardRepository`, capped at 100 MP, plus `+20 Max HP`/`+5 Power`/`+100 XP`) remain intact.
  - **Zero Early Leakage & Permanent Hint Tracking**: `talk` and `status` return only `challenge.md` by default and never transmit `instruction.md` until the student explicitly invokes WebSocket `action: "unlock_instruction"` (which bypasses `WebSocketExecutionGuardTable` for instant unlock and reconciles cleanly with `reconcile_hint_used` during `execute_phase`). Unlocking writes a **permanent** `HINT_USED#<game>#<task_id>` item in DynamoDB that persists across single-task `reset`, `skip`, AND `POST /Prod/resetmarks` (clearable only by instructors via `scripts/clear_hint_used.py`).
  - Passed tasks upload an HTML pytest report (`TestRunner.run_phase`) to `TestResultBucket`, record `Marks`, `FullMarks`, `HintUsed`, and `LogUrl` in `PassedTestTable` as `stateful:<game>:<task_id>` (`GET /Prod/getpassedtest` exposes `mark`, `full_marks`, `hint_used`), suppress older resolved failures in V2 **My Marks**, and run automatic `cleanup` to delete both setup and student stacks.
  - Failed checks upload an HTML pytest report to `TestResultBucket` and record its URL in `FailedTestTable` (re-signed on demand by `platform_api/app.py` and opened via **View Report** directly inside V2's cross-origin sandboxed `#report-dialog`).
- **Per-Phase Wait-Time Estimates & Live WebSocket `expected_seconds` (`common/models/task_manifest.py`, `game_command_handler/app.py`)**:
  - `TaskManifest` reads 4 measured integer estimates from each task's `metadata.json` (with graceful sibling `catalog.json` fallback): `setup_seconds_estimate`, `check_seconds_estimate`, `check_fail_seconds_estimate`, and `cleanup_seconds_estimate` (via `expected_seconds_for_phase(phase_id)`).
  - `game_command_handler/app.py` emits phase-aware `expected_seconds` on `RUNNING` WebSocket frames (`setup`, `check`, `cleanup`, `reset`, `skip`) and returns all 4 estimates on `talk`, `status`, `accessible-list`, `reset`, and `skip` so V2 displays `12s / ~35s` (transitioning cleanly to `42s (est. ~35s)` on overtime) plus compact `Est. wait: Setup · Check · Cleanup` pills.
- **Rule Pack Storage, Fail-Fast Metadata Gate 2 & Zero-Restart Cache Refresh**:
  - Rule packs are `.zip` archives under `s3://<GameSourceBucket>/sources/<game>.zip` containing `conftest.py`, `helper/`, and `tests/<game>/` (each task with validated `metadata.json`).
  - **Fail-Fast Metadata & `challenge.md` Gate 2**: `upload_game_source.py` runs `validate_pack_metadata(source_repo, game=...)` by default (`require_metadata=True`, opt-out via `--allow-missing-metadata`) requiring a non-empty `challenge.md` alongside valid `metadata.json` (`title`, `difficulty`, even integer `marks >= 2`, integer `estimated_minutes >= 1`, and integer `>= 0` timing fields) on every task before building or uploading a zip; CDK (`cdk/lib/warrior-stack.ts` + `cdk/scripts/build.mjs`) likewise runs `validateRulePackMetadata()` before bundling `sources/sample.zip` (`prune: false`) so `cdk synth`/`deploy` fails fast on missing `challenge.md` or invalid metadata (while `TaskManifest.from_task_dir()` retains a safe runtime fallback for any legacy S3 archive).
  - **Automatic Warm-Lambda S3 Zip Cache Refresh (`common/pytest_runner.py`)**: On every `get_tests(game)` call, `build_source_fingerprint()` queries `s3.head_object` (`{source}|etag={etag}|size={size}|lm={lm}`) and compares against `/tmp/<game>_source.txt`; whenever a pack zip is re-uploaded to S3, warm Lambda containers automatically clear `/tmp/<game>` and extract the updated archive with zero manual Lambda restart.

---

## Two-Turn Stateful Grading Flow

1. **Turn 1 (`action: "talk"`)**:
   - Picks the next accessible task in `<game>`, renders deterministic Jinja2 `session_data` (persisting zero AWS secret keys or session tokens in `TaskStateTable`), forwards `LabInstanceProfileName` alongside `LabRoleArn` when declared (`common/cfn_monitor.py`), runs `setup` + `ready` (always skipping `test_03_answer.py`), and returns `status: "OK"` with `current_phase: "check"` and rendered student `task_description`.
2. **Student Solves Task in AWS Account B** (console, CLI, SDK, or CloudFormation).
3. **Turn 2 (`action: "talk"`)**:
   - Runs optional `test_04_challenge.py` (`challenge` phase, e.g., invoking a fixed Lambda in `debug` missions) followed by `test_05_check.py` against Account B.
   - If `check` fails: `_rewind_challenge_on_check_failure()` (`game_command_handler/app.py`) rewinds a passed `challenge` phase back to `PENDING` so subsequent retries re-run `test_04_challenge.py` without double-counting points, returns `status: "FAILED"` with `report_url` (presigned S3 HTML report, preserved on NPC resume), and lets the student retry after fixing resources.
   - If passed: runs `test_06_cleanup.py`, awards marks in `PassedTestTable`, marks task `COMPLETED` in `TaskStateTable`, and returns `status: "COMPLETED"` with `points_earned` and `total_score`.

### Supported WebSocket Actions

| Action | Description |
|---|---|
| `subscribe` | Authenticates `apiKey` via `ApiKeyLookupTable` and acknowledges connection |
| `status` | Returns current task progress (`NOT_STARTED`, `IN_PROGRESS`, `COMPLETED`) without mutating AWS resources |
| `accessible-list` | Lists non-completed tasks in `<game>` (including `skipped` tasks so students can revisit them) |
| `talk` | Advances active task: Turn 1 durable async `setup` + `ready` (returning `challenge.md` only until unlocked), Turn 2 `check` (check-only complexity `marks`) + archetype cleanup |
| `unlock_instruction` | Fast guard-bypassing action that unlocks Console-only step-by-step `instruction.md` (Detailed Guide) for `-50%` marks and persists a permanent `HINT_USED#<game>#<task_id>` record (survives `reset`, `skip`, AND `/resetmarks`; instructor-only clear via `scripts/clear_hint_used.py`) |
| `accessible-start` / `accessible-run` | Playground/Exam task runner; unlimited retries in exercise mode, and cleanly resets & restarts previously skipped tasks |
| `reset` | Fires async `cfn.delete_stack()` on active stacks (<1s), increments `reset_count` (`-r2`, `-r3` suffix rotation), and resets task state immediately |
| `reset-all` | Fires async `cfn.delete_stack()` only on `IN_PROGRESS` tasks and resets all tasks for `<game>` (still allowed even if the pack or Python backend is disabled) |
| `skip` | Fires async `cfn.delete_stack()` on active stacks (<1s), marks the task `skipped=True` (0 marks), and advances immediately to the next task |

---

## Cost Optimization & Deadlock-Proof Stage Matrix

### Zero-Wait-Cost Durable Polling (`common/cfn_monitor.py` & `game_command_handler/app.py`)
- **Deployment (`setup`)**: Instead of blocking inside Lambda with `time.sleep`, `start_setup_stack_async()` calls `cfn.create_stack()` (<1s) and returns control to the top-level `@durable_execution` loop, which calls `context.wait(Duration.from_seconds(...))` using adaptive intervals (`10s` for polls 1–3, `20s` for polls 4–12, `30s` thereafter, up to `MAX_CFN_DURABLE_POLLS=120` ≈ 50+ min within the 1-hour durable timeout).
  - Lambda suspends completely during `context.wait()` (**$0 GB-seconds billed while waiting**).
  - Each ~0.5s wake-up polls `cfn.describe_stacks()` + `describe_stack_events()` and streams live `RUNNING` progress frames (`[Setup · 1:10] Deploying 'aws-game-...': CREATE_IN_PROGRESS — ...`) to the student's browser.
  - Transient CloudFormation rate-limiting (`Throttling`, `ThrottlingException`, `RequestLimitExceeded`, `TooManyRequestsException`) returns `status="THROTTLED"` and retries cleanly on the next durable `context.wait()` instead of aborting setup.
- **`SuspendExecution` & Stale Poll Guard**: Owner-token `WebSocketExecutionGuardTable` leases remain active across durable pauses (`renew` inside active polls), stale poll executions exit cleanly if preempted by another owner/reset, and locks release on terminal completion or error.
- **Undeployment (`cleanup`, `skip`, `reset`, `reset-all`)**: Always **fire-and-forget async `cfn.delete_stack()`** (<1s compute, zero waiting). CloudFormation deletes temporary stacks in the background while the student immediately receives marks or moves to the next task.
- **Graceful Degradation & Security**:
  - S3 HTML report upload failures in `TestRunner.run_phase` are caught and logged without crashing grading, so students still receive a clean `FAILED` status.
  - Disconnected WebSocket clients (`GoneException`) are swallowed safely in `_default_send_ws` without failing durable execution or mark recording.
  - Rule pack zip extraction (`common/pytest_runner.py:_safe_extract_zip`) blocks zip-slip path traversal (never treats `.` or `..` as wrapper directories and validates every resolved destination path stays inside the extraction root).

### Stage-by-Stage Recovery Guarantees

| Stage | Behavior on Error / Retry | Skip & Reset Availability |
|---|---|---|
| `NOT_STARTED` | Ready to start on next `talk` or Playground selection | Available via WS & Playground |
| `setup` (`CREATE_IN_PROGRESS`) | Streams live CFN events via durable `context.wait()`; no 15-min Lambda timeout | **Immediate 0s preemption**: `reset`/`reset-all`/`skip` bypass in-flight lock and durable poll exits cleanly on next wake-up |
| `setup` / `ready` (`FAILED` / `ROLLBACK_COMPLETE` / `ROLLBACK_FAILED`) | Auto-deletes `ROLLBACK_COMPLETE`/`ROLLBACK_FAILED` before recreating; surfaces raw CloudFormation status, failing resource events & Console URL for student debugging | **Immediate**: V2 opens `#task-dialog` (`TASK SETUP FAILED`) with **Reset task** and **Skip task** buttons; Playground shows **Reset Task** / **Skip Task** |
| `check` (`PENDING` / `FAILED`) | Unlimited retries in exercise mode (V2 and Playground); failed checks upload presigned HTML pytest report | **Immediate** via V2 Task Dialog or Playground buttons |
| `cleanup` (`DELETE_IN_PROGRESS` / `DELETE_FAILED`) | Non-blocking fire-and-forget; marks & completion are **always** recorded even if cleanup errors or hits `DELETE_FAILED` (raw CFN details & Console link shown to student) | Never blocks progress; `reset` rotates stack suffixes (`-r2`, `-r3`, ...) so immediate retries never hit `AlreadyExistsException` |
| `COMPLETED` / `SKIPPED` | `POST /Prod/resetmarks` clears `TaskStateTable` alongside `PassedTestTable` & `FailedTestTable` | `reset` / `reset-all` work anytime; clicking a skipped task in Playground resets & starts fresh |

---

## Lab Pack & Access Configuration (`GraderConfigTable`)

The Python backend (`BACKEND#python`) and every Python rule pack (`PYTHON_SOURCE#<game>`) can be toggled independently at runtime without redeploying.

### CDK-Seeded Default Records (Idempotent)

CDK uses `ConditionExpression: attribute_not_exists(...)` so subsequent `cdk deploy` runs **never overwrite** admin changes:

| Table | Key | Default | Seeded When |
|---|---|---|---|
| `GraderConfigTable` | `kind="BACKEND"`, `id="python"` | `enabled=true`, `order=2` | Always (default) |
| `GraderConfigTable` | `kind="PYTHON_SOURCE"`, `id="sample"` | `enabled=true`, `order=5`, `source="s3://.../sources/sample.zip"` | `deploySample=true` (default) |
| `GameSourceTable` | `game="sample"` | `source="s3://.../sources/sample.zip"` | `deploySample=true` (default) |

### Server-Side Enforcement & Security
- **Python Backend (`StatefulGameWebSocketHandlerFunction`, `StatefulGameCommandFunction`)**: Checks `BACKEND#python` and `PYTHON_SOURCE#<game>` (`enabled`, optional UTC `startsAt`/`endsAt` window, optional `allowedEmails` allowlist). Blocks `talk` / `accessible-list` when disabled or unauthorized, while allowing `reset` / `reset-all` for cleanup.
- **Zero URI Leakage**: `GET /Prod/grader-options` (API-key authenticated) returns only enabled backends and accessible pack metadata (`id`, `label`, `description`, `order`)—never S3 bucket names or `s3://` URIs.

### Admin REST API (`AdminGraderConfigEndpoint`)

Protected by header `x-admin-secret: <SecretHash>` (constant-time comparison, no student API key accepted):

```bash
# Inspect all backends and Python source packs
curl -s -H "x-admin-secret: $SECRET_HASH" "$ADMIN_GRADER_CONFIG_ENDPOINT" | jq .

# Restrict a private pack to an exam window and specific student emails
curl -s -X POST -H "x-admin-secret: $SECRET_HASH" -H "Content-Type: application/json" \
  -d '{"kind":"PYTHON_SOURCE","id":"game01","enabled":true,"startsAt":"2026-12-10T01:00:00Z","endsAt":"2026-12-10T05:00:00Z","allowedEmails":["student@example.com"]}' \
  "$ADMIN_GRADER_CONFIG_ENDPOINT"
```

---

## Admin CLI Scripts

### Upload & Register a Private Rule Pack (`scripts/upload_game_source.py`)

```bash
python3 src/StatefulGrader/scripts/upload_game_source.py \
  --source-repo /path/to/aws-game-rule-private \
  --bucket <GameSourceBucketName> \
  --table <GameSourceTableName> \
  --config-table <GraderConfigTableName> \
  --game game01 \
  --label "Assignment 1 (Private)" \
  --order 10
```

Supports `--disable`, `--starts-at`, `--ends-at`, `--allowed-emails student1@example.com,student2@example.com`, `--key`, and `--allow-missing-metadata` (by default `validate_pack_metadata()` fails fast if any task lacks a compliant `metadata.json`).

### Manage Backend & Source Toggles (`scripts/manage_grader_config.py`)

```bash
# Show current configuration
python3 src/StatefulGrader/scripts/manage_grader_config.py --table <GraderConfigTableName> list

# Enable/disable the Python grader backend or a Python source pack
python3 src/StatefulGrader/scripts/manage_grader_config.py --table <GraderConfigTableName> set-backend python --enable
python3 src/StatefulGrader/scripts/manage_grader_config.py --table <GraderConfigTableName> set-source sample --disable
python3 src/StatefulGrader/scripts/manage_grader_config.py --table <GraderConfigTableName> set-source game01 \
  --enable --starts-at 2026-12-10T01:00:00Z --ends-at 2026-12-10T05:00:00Z
```

---

## 3-Layer Testing Suite & Code Coverage (85.5%)

### Layer 1 — Offline Unit, Platform API, Durable Replay & Fault-Injection Suite ($0, ~2.8s, 65 offline tests)
Runs completely offline with zero AWS credentials:
```bash
pytest src/StatefulGrader/tests --ignore=src/StatefulGrader/tests/test_live_ws_integration.py -v
```

| Test Module | What It Verifies |
|---|---|
| `test_platform_api.py` | KeyGen AES encryption + rollback, KeyTest, AwsAccount STS verification + live `action=status` expiry/countdown checks, Marks + ResetMarks |
| `test_durable_replay_matrix.py` | True AWS Lambda Durable Execution checkpoint replay across multi-wait `SuspendExecution` pauses, `ROLLBACK_COMPLETE` self-healing, `0s` mid-setup `reset`/`skip` preemption, and raw CFN failure + Console URL surfacing |
| `test_durable_async_cfn_and_recovery.py` | Non-blocking setup/cleanup, `DELETE_FAILED` never blocking marks/skip, `-r2` suffix rotation, Playground unlimited retries & skipped-task restart, stale guard override |
| `test_fault_injection_and_chaos_pack.py` | Strict production disablement (`ENABLE_FAULT_INJECTION=false` strips `inject_fault`), staging faults (`expired_token`, `ws_disconnect`, `cfn_throttled` durable retry, `report_upload_fail` graceful fallback), and static/zip validation of `qa_chaos_pack` |
| `test_repositories_runner_and_scripts.py` | DynamoDB repositories (CRUD, write-once `PassedTestTable`, throttle/guard leases, `GraderConfigTable` windows/allowlists, `VoiceWalletRewardRepository` `+20 MP` cap), S3 report upload, `durable_invoker`, S3 zip cache + zip-slip rejection + subprocess pytest exit codes, `manage_grader_config.py` & `upload_game_source.py` CLIs |
| `test_handlers_and_cfn_edge_cases.py` | Full `cfn_monitor` state matrix (`LabInstanceProfileName` forwarding), `game_command_handler` actions/timeouts/exceptions (`_rewind_challenge_on_check_failure()` `challenge -> check` retry rewind & report URL preservation), `game_ws_handler` routes/auth/500 guard cleanup, `grader_config_handler` REST validation, `PhaseConfig` |
| `test_grader_config.py` / `test_ws_and_command_handlers.py` / `test_state_machine_and_manifest.py` / `test_aws_credentials_and_session.py` | Config toggles, admin secret auth, two-turn RPG flow, deterministic Jinja session rendering, isolated Account B subprocess environment |

**Module Line Coverage Snapshot (`3,028 / 3,542` executable lines = `85.5%`)**:
- `phase_config.py` **97.6%**, `task_state.py` **96.6%**, `status.py` **94.4%**, `repositories.py` **93.8%**, `manage_grader_config.py` **93.6%**, `pytest_runner.py` **92.9%**, `cfn_monitor.py` **90.5%**, `upload_game_source.py` **90.2%**, `fault_injection.py` **89.6%**, `grader_config_handler/app.py` **89.6%**, `game_ws_handler/app.py` **86.7%**, `session.py` **86.3%**, `aws_credentials.py` **85.5%**, `durable_invoker.py` **85.2%**, `task_state_machine.py` **83.9%**, `task_manifest.py` **83.2%**, `s3.py` **80.6%**, `test_runner.py` **78.4%**, `game_command_handler/app.py` **77.5%**, `task_service.py` **76.5%**.

### Layer 2 — Web Game, Co-op MicroVM Server, Portal & CDK Tests ($0)
Runs local Node unit tests (**`362/362`** checks across `account-portal`, `voice-marks`, `adventure`, `magic` including `Ctrl+Alt+M` Infinitive Magic Mode, `multiplayer` Co-op + Option C inline validation/socket preservation, `equipment`, `v2` including strict `G` proximity `12u`/`7.5u`, camera viewports, Settings modal, two-tier Challenge Mode vs. Detailed Guide unlock tabs & `#marks-dialog`, live `SETTING UP...`/`CLEANING UP...`/`GRADING...` timers, `npc-dialogue`, `aws-theme`, `branding`, `audio`, `assets`), **8 MicroVM room server tests** (`cd src/MultiplayerServer && npm test`), **13 CDK template/check tests** (`cd cdk && npm run check && npm test`, including `AWS::Lambda::MicrovmImage`, `AWS::Bedrock::Guardrail`, pinned `GuardrailVersion`, and `validateRulePackMetadata`), and real headless Chrome E2E (`11` Co-op scenarios in `multiplayer-browser-integration.mjs`):
```bash
node --test web-game/tests/*.test.mjs
cd src/MultiplayerServer && npm test
cd cdk && npm run check && npm test
node web-game/tests/multiplayer-browser-integration.mjs
node web-game/tests/stateful-browser-integration.mjs
```

### Layer 3 — Live AWS & Live CloudFront Verification
- **Account-A-only** (no 4-hour AWS Academy Account B token required — skips Account B E2E automatically when expired):
  ```bash
  STATEFUL_STACK_NAME=CloudProjectMarkerCdkStateful \
  STATEFUL_API_KEY="<student-api-key>" \
  pytest src/StatefulGrader/tests/test_live_ws_integration.py -s -v
  ```
- **Full Account-A + Account-B + Durable `context.wait()` / `-r2` / `DELETE_FAILED` / `ROLLBACK_COMPLETE` + 3-Archetype Sample Pack Happy & Unhappy E2E + `-50%` Hint Penalty Persistence + Admin Toggles (6 live AWS WS integration tests)** (with fresh 4-hour AWS Academy credentials + `SecretHash` or `STATEFUL_API_KEY`):
  ```bash
  STATEFUL_STACK_NAME=CloudProjectMarkerCdkStateful \
  STATEFUL_SECRET_HASH="<SecretHash>" \
  AWS_TEST_CONFIG_PATH="/path/to/awsTestConfig.json" \
  STATEFUL_GAME=sample \
  pytest src/StatefulGrader/tests/test_live_ws_integration.py -s -v
  ```
  - `test_live_durable_wait_reset_r2_delete_failed_and_rollback_healing`: uploads a temporary 2-task pack with a real `AWS::S3::Bucket` in `setup.cfn.yaml` to verify live AWS Lambda Durable Execution `context.wait()` suspend/resume, immediate `-r2` rotation after `reset`, real non-empty-bucket `DELETE_FAILED` non-blocking completion/marks, and real `ROLLBACK_COMPLETE` self-healing (with full Account A & Account B cleanup in `finally`).
  - `test_live_sample_pack_three_archetypes_happy_and_unhappy_paths`: exercises all 3 Sample Pack archetypes (`001_sqs_queue_basic` create, `002_sqs_fix_visibility_timeout` modify, `003_lambda_dynamodb_debug` debug) live through WebSocket against CloudFormation/boto3—verifying unhappy-path `TESTS_FAILED` + S3 `report_url` + retry before applying each fix for `COMPLETED` + marks + async cleanup (`1 passed in 439.23s`).
- **Live CloudFront Headless Chrome Smoke Test** (real `/marks`, `/playground`, and `/game-v2.html` against CloudFront + live `wss://.../ws`):
  ```bash
  CLOUDFRONT_URL="https://<your-cloudfront-domain>" \
  STATEFUL_API_KEY="<student-api-key>" \
  node web-game/tests/live-cloudfront-browser-smoke.mjs
  ```

---

## Intentional Failure & Fault-Injection Testing

Two complementary mechanisms let instructors and developers verify failure UX and infrastructure resilience safely without risking production student traffic:

### 1. Admin-Only `qa_chaos` Rule Pack (`src/StatefulGrader/qa_chaos_pack/`)
A self-contained, AWS-Academy-safe 4-task pack that triggers **real** CloudFormation and pytest failures in Account B (zero backdoor code in production Lambdas):

| Task | Failure Trigger | Verified Behavior |
|---|---|---|
| `010_setup_fail_rollback` | `AWS::Logs::MetricFilter` referencing a nonexistent log group → genuine `CREATE_FAILED` → `ROLLBACK_COMPLETE` (~5s, zero IAM/Academy violations) | Streams `RUNNING` events, opens V2 `TASK SETUP FAILED` dialog with raw CFN events + Console URL, verifies **Reset Task** (`-r2`) and **Skip Task** |
| `020_check_fail_report` | Requires SQS `VisibilityTimeout: 90` (ships near-miss `wrong_answer.cfn.yaml` with `30`) | Uploads HTML pytest report to `TestResultBucket`, logs `FailedTestTable`, returns presigned `report_url`, allows unlimited retries |
| `030_cleanup_delete_failed` | Creates S3 bucket in `setup.cfn.yaml` and writes `chaos-block-delete.txt` in `test_02_ready.py` so cleanup hits real `DELETE_FAILED` | Passing `check` still awards marks & `COMPLETED` immediately while surfacing cleanup details + Console URL |
| `040_slow_setup_preempt` | Deploys real S3 + SQS resources (~25–45s) | Exercises live durable `context.wait()` streaming and `0s` mid-setup **Reset Task** / **Skip Task** preemption |

Always upload restricted to admin email(s) or disabled by default (see [`qa_chaos_pack/README.md`](qa_chaos_pack/README.md) for upload and Account B cleanup commands):
```bash
python3 src/StatefulGrader/scripts/upload_game_source.py \
  --source-repo src/StatefulGrader/qa_chaos_pack \
  --bucket <GameSourceBucketName> \
  --table <GameSourceTableName> \
  --config-table <GraderConfigTableName> \
  --game qa_chaos \
  --label "QA Chaos Fault Pack (Admin Only)" \
  --order 99 \
  --disable \
  --allowed-emails admin@example.com
```

### 2. Staging-Only Opt-In Fault Injector (`common/fault_injection.py`)
For rare infrastructure faults that are hard to trigger reliably on real AWS, `common/fault_injection.py` provides `contextvars`-scoped per-invocation fault injection:
- **Production Safety**: CDK defaults `ENABLE_FAULT_INJECTION` to `"false"` on both `StatefulGameWebSocketHandlerFunction` and `StatefulGameCommandFunction` (`cdk/app.ts` / `cdk/lib/warrior-stack.ts`). When `"false"` (or unset), `game_ws_handler/app.py` strips `inject_fault` from incoming WS payloads and `fault_injection.py` is a complete no-op.
- **Staging Activation**: Deploy a disposable staging stack with `-c enableFaultInjection=true` (or set `ENABLE_FAULT_INJECTION=true` in local tests), then send `"inject_fault": "<code >"` in the WebSocket JSON payload:

| `inject_fault` Value | Simulated Infrastructure Fault | Expected Recovery |
|---|---|---|
| `expired_token` | `ExpiredAwsSessionError` during Account B credential check | Returns clear `ERROR` telling student to refresh 4-hour AWS Academy credentials |
| `ws_disconnect` | `GoneException` during API Gateway Management `post_to_connection` | Swallowed cleanly in `_default_send_ws` without failing durable execution or marks |
| `cfn_throttled` | Transient `Throttling` `ClientError` on first `poll_setup_stack_once` | Returns `status="THROTTLED"` and retries cleanly on the next durable `context.wait()` |
| `report_upload_fail` | S3 upload failure in `TestRunner.run_phase` | Logs warning and returns clean `FAILED` payload with empty `report_url` instead of crashing |

`test_live_ws_integration.py` defaults to `STATEFUL_GAME=sample` and loads `answer.cfn.yaml` from the deployed `GameSourceBucket/sources/<game>.zip` when no local rule repository is present.

---

## Optional Co-op Multiplayer Control Plane (`multiplayer_handler/`) & Admin CLI

When CDK is deployed with `--multiplayer` / `-c multiplayer=true`, `multiplayer_handler/app.py` (512 MB Python 3.14 Lambda) fronts `POST /Prod/mp/join` and `GET /Prod/mp/status` alongside `AWS::Lambda::MicrovmImage` (`src/MultiplayerServer/`):

- **MicroVM Governance & Single Active Session**: Hashes student email into an opaque `playerId`, enforces locked/curated room policies (`MP_ALLOWED_ROOMS`) and concurrent MicroVM limits (`MP_MAX_ACTIVE_MICROVMS`), checks `WebSocketThrottleTable` (`GAME_SESSION#<email>`) to enforce single active game sessions (`409 sessionReplaced` / `takeOver`), auto-resumes suspended VMs, and issues short-lived proxy tokens + HMAC-SHA256 `joinTicket`s.
- **Option C Display-Name Moderation (`__profile__#<playerId>` + Bedrock Guardrail)**:
  - Stores approved names under `MultiplayerRoomTable["__profile__#<playerId>"]` (no `expiresAt` TTL, no raw email) so repeat joins and omitted names run at `$0` with `0` Bedrock calls.
  - Enforces Unicode NFC, BiDi/Zalgo/control/HTML stripping, `2–20` ASCII/CJK/spaces/`-`/`_` allowlist, AWS key/URL checks, daily quota (`MP_NAME_MAX_CHANGES_PER_DAY=5`), a 3-layer configurable blocklist (built-in defaults + `MP_NAME_BLOCKLIST` env + live `__config__.blockedNameTerms`), and optional standalone Amazon Bedrock `ApplyGuardrail` (`MP_NAME_GUARDRAIL_ID` + pinned numbered `MP_NAME_GUARDRAIL_VERSION`) for new/changed names.
- **Live Admin CLI (`scripts/manage_multiplayer.py`, `~2s`, no CDK redeploy)**:
  ```bash
  python3 src/StatefulGrader/scripts/manage_multiplayer.py status --stack <StackName>
  python3 src/StatefulGrader/scripts/manage_multiplayer.py disable --stack <StackName> --notice "Paused for quiz."
  python3 src/StatefulGrader/scripts/manage_multiplayer.py enable --stack <StackName> --clear-overrides
  python3 src/StatefulGrader/scripts/manage_multiplayer.py blocklist --stack <StackName> --add "word1,exact:mod2"
  python3 src/StatefulGrader/scripts/manage_multiplayer.py reset-name --stack <StackName> --email student@example.edu --lock
  ```
- **Live AWS E2E Test**: `MP_STACK_NAME=<StackName> pytest src/StatefulGrader/tests/test_live_multiplayer_integration.py -v` (alongside **82 offline pytest tests** across `src/StatefulGrader/tests/`). See [`docs/COOP_MULTIPLAYER_ARCHITECTURE_AND_COST.md`](../../docs/COOP_MULTIPLAYER_ARCHITECTURE_AND_COST.md).
