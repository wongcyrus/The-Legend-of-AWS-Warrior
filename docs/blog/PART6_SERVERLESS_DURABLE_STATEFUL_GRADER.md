> **Series:** Part 6 of 12 in **[The Legend of AWS Warrior](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/tree/main/docs/blog)** ([Read live on AWS Builder Center](https://builder.aws.com/content/3NchGsJJ6n1ku6g7NjY7A1CLOKd/the-legend-of-aws-warrior-part-6-durable-grader-python-314-stateful-grading-and-zero-key-iam-roles)) — following [Part 5 (Playing Real AWS Labs Inside a 3D Action RPG)](https://builder.aws.com/content/3NdXRpqU2d0OrNodoCtW80Rb1rj/the-legend-of-aws-warrior-part-5-3d-rpg-labs-playing-real-aws-labs-trilingual-ui-and-cc0-bgm).

**By Cyrus Wong**
*AWS AI Hero | AWS AI User Group Hong Kong Leader | Programme Leader of Higher Diploma in Cloud and Data Centre Administration (IT114115), Hong Kong Institute of Information Technology (HKIIT)*

> **Summary:** Generating hands-on AWS missions happens offline before class. This post dives into **how the runtime backend actually works** when hundreds of students play **[The Legend of AWS Warrior V2](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior)** — powered by **100% native Python 3.14 Platform APIs & AWS Lambda Durable Execution (`src/StatefulGrader`)**, **API Gateway WebSocket (`/ws`)**, **Amazon Cognito JWT authentication**, **zero-key Cross-Account IAM Roles (`sts:AssumeRole` + per-student HMAC `ExternalId`)**, pack-level `targetEnvironment` guardrails, and nine production exception-handling patterns that keep grading deadlock-free at `$0` idle wait cost.

![The Legend of AWS Warrior V2 — Inside the Serverless Stateful Grader](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/aws_warrior_v2_blog_part6_cover.jpg)

---

## 1. Why a Stateless REST Grader Breaks Down on Real Cloud Debugging Labs

In our original V1 grader, grading was stateless: a student created an S3 bucket or IAM role from scratch, defeated a monster, and a single synchronous API Gateway → Lambda call ran checks in under 5 seconds.

That works for simple *"create resource X"* tasks — but real cloud engineering is **stateful**:

1. **Pre-provisioned broken environments (`modify` & `debug` missions)**: When a student talks to an NPC guide, the platform must deploy a randomized `setup.cfn.yaml` stack (such as an SQS queue with the wrong `VisibilityTimeout`, a Lambda function pointing to a nonexistent DynamoDB table, or an RDS instance/VPC) directly into the student's AWS account and wait until it is genuinely `ACTIVE`.
2. **Long-running CloudFormation stacks break API Gateway and classic Lambda**: API Gateway REST times out at **29 seconds**, and even an async classic Lambda hits a hard **15-minute ceiling** while burning billed GB-seconds inside `time.sleep()` polling loops.
3. **Diverse student AWS environments**: Introductory courses rely on 4-hour **AWS Academy Learner Lab** temporary `ASIA*` credentials (where VocLabs SCPs forbid creating IAM roles or KMS keys), whereas advanced cohorts use credit-capped **AWS Free Plan** or sandbox accounts where students should **never** paste static `AKIA*` access keys into a web app.
4. **Real classroom chaos**: Students refresh tabs mid-setup, hammer **Reset** while a previous stack is still deleting, leave objects inside S3 buckets so CloudFormation hits `DELETE_FAILED`, or let temporary sessions expire mid-mission.

To solve all four cleanly at near-zero idle cost, we built a **100% native Python 3.14 backend (`src/StatefulGrader`)** pairing Cognito-authenticated Platform REST APIs ([`platform_api/app.py`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/StatefulGrader/platform_api/app.py)), **API Gateway WebSocket (`/ws`)**, **Python 3.14 AWS Lambda Durable Execution**, and **DynamoDB `TransactWriteItems`** behind self-hosted CloudFront portals (`/`, `/tasks.html`, `/marks.html`).

---

## 2. End-to-End Request Lifecycle: From Browser Keypress to Student AWS Account

Every stateful mission follows a deterministic **Two-Turn WebSocket Lifecycle** connecting the student's browser to Account A (the grading platform) and Account B (the student's isolated AWS account):

![Serverless Durable Stateful Grader — End-to-End Execution Flow](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/aws_warrior_v2_part6_durable_grader_sequence_diagram.jpg)

```mermaid
sequenceDiagram
    autonumber
    actor Student as Browser (game-v2.html / tasks.html)
    participant APIGW as CloudFront -> API Gateway REST & WS (/Prod/*, /ws)
    participant Router as StatefulGameWebSocketHandlerFunction<br/>(Stateless Router)
    participant DDB as DynamoDB<br/>(GraderConfig / Guard / TaskState / Marks)
    participant Durable as StatefulGameCommandFunction<br/>(Python 3.14 Lambda Durable Execution)
    participant AcctB as Student AWS Account B<br/>(Isolated Subprocess / boto3)
    participant S3 as S3 Buckets<br/>(GameSource / TestResult)

    Note over Student,DDB: Discovery, Live STS Session Check & Cognito RS256 Auth
    Student->>APIGW: GET /Prod/awsaccount?action=status & GET /Prod/grader-options
    APIGW-->>Student: Live STS status + enabled Python Lab Packs
    Student->>APIGW: WSS connect + action: "subscribe" (Cognito JWT)
    APIGW->>Router: Verify Cognito RS256 JWT (cached JWKS)

    Note over Student,AcctB: TURN 1 — Press G Near Golden NPC Guide (Setup + Ready)
    Student->>Router: action: "talk" (game, npcId) — UI locks NPCs & shows SETTING UP...
    Router->>DDB: Check GraderConfigTable + cooldown + acquire WebSocketExecutionGuard (TTL 600s / HTTP 409)
    Router-)Durable: Async Invoke (InvocationType: Event)
    Router-->>Student: HTTP 200 (Immediate ack — never hits 29s timeout)
    Durable->>S3: Download & zip-slip verify sources/<game>.zip
    Durable->>DDB: Render per-task (game:task_id) Jinja2 session_data once (0 secrets saved)
    Durable->>AcctB: cfn.create_stack(setup.cfn.yaml) (<1s, forwards LabRoleArn & LabInstanceProfileName)
    loop Adaptive Durable Wait (10s -> 20s -> 30s, $0 compute while suspended!)
        Durable->>Durable: context.wait(Duration.from_seconds(...)) -> SuspendExecution
        Durable->>AcctB: describe_stacks() + describe_stack_events() (~0.5s wake-up)
        Durable-->>Student: post_to_connection: RUNNING "[Setup · 0:30] CREATE_IN_PROGRESS ..."
    end
    Durable->>AcctB: Run test_02_ready.py in credential-isolated subprocess
    Durable->>DDB: Persist phase=check + Release ExecutionGuard
    Durable-->>Student: status: "OK" + rendered Challenge Mode brief (challenge.md)

    Note over Student,AcctB: Student solves mission in AWS Console / CLI / SDK / IaC

    Note over Student,AcctB: TURN 2 — Defeat Monster to Grade (Challenge -> Check -> Archetype Cleanup)
    Student->>Router: action: "talk" — UI locks NPCs & shows GRADING...
    Router->>DDB: Acquire WebSocketExecutionGuard
    Router-)Durable: Async Invoke
    Durable->>AcctB: Run optional test_04_challenge.py + test_05_check.py (isolated subprocess)
    alt Check FAILED
        Durable->>Durable: _rewind_challenge_on_check_failure() (challenge -> PENDING)
        Durable->>S3: Upload HTML pytest report to TestResultBucket
        Durable->>DDB: Log FailedTestTable + preserve report_url + Release Guard
        Durable-->>Student: status: "FAILED" + report_url -> Open Task / View Report (#report-dialog)
    else Check PASSED
        Durable->>S3: Upload passed HTML pytest report to TestResultBucket (TestRunner.run_phase)
        Durable->>DDB: Write-once PassedTestTable (LogUrl) + +20 MP + visited_npcs + total_tasks/all_completed
        Durable->>AcctB: Archetype cleanup: <1s async DeleteStack (modify/debug) OR test_06_cleanup.py (create)
        Durable->>DDB: Release ExecutionGuard
        Durable-->>Student: status: "COMPLETED" (+ all_completed celebration) -> Open Result / View My Marks
    end
```

### Architectural Separation Between the Two Lambdas

- **`StatefulGameWebSocketHandlerFunction` (`game_ws_handler/app.py`) — Stateless Fast Ingress**:
  - Verifies the student's **Amazon Cognito RS256 JWT** (cached JWKS) to derive canonical student identity, enforces live `GraderConfigTable` toggles / UTC exam windows / email allowlists, checks Lab Pack `targetEnvironment` compatibility, applies per-action cooldowns (`talk: 2s`, `reset: 4s`, `reset-all: 8s`, `skip: 4s`), acquires a per-student owner-token lease in `WebSocketExecutionGuardTable`, fires an **asynchronous** invocation to the durable worker, and returns immediately so API Gateway never blocks.
- **`StatefulGameCommandFunction` (`game_command_handler/app.py`) — Durable Orchestrator**:
  - Uses `@durable_execution`, `@durable_step`, and `context.wait(Duration.from_seconds(...))` from `aws_durable_execution_sdk_python`, pushing live progress frames back to the browser over `apigatewaymanagementapi.post_to_connection()`.

![The Legend of AWS Warrior V2 — Serverless Durable Stateful Grader Runtime Architecture](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/aws_warrior_v2_part8_stateful_durable_grader.jpg)

---

## 3. Eliminating Idle Cost with Python 3.14 Lambda Durable Execution & Archetype Cleanup

Waiting on AWS CloudFormation is the single biggest cost and timeout trap in automated cloud lab graders. Deploying an RDS instance, EFS mount target, or VPC NAT configuration can take **5 to 20+ minutes**, while actual CPU work inside the grader takes **less than 2 seconds**.

### 3.1 Zero-Wait-Cost Adaptive Polling (`context.wait()`)

Instead of holding a Lambda container open with `time.sleep()`, `start_setup_stack_async()` kicks off `cfn.create_stack()` in `<1s` and returns control to the top-level `@durable_execution` loop, which suspends via `context.wait()` using `adaptive_poll_interval_seconds()`:

- **Polls 1–3**: every **`10s`** (fast feedback for SQS, DynamoDB, Lambda, SNS stacks that finish in 15–30s).
- **Polls 4–12**: every **`20s`** (medium stacks).
- **Polls 13–120 (`MAX_CFN_DURABLE_POLLS = 120`)**: every **`30s`** (supports **50+ minute** stacks safely inside the 1-hour durable execution timeout).

During every `context.wait()`, Lambda checkpoints execution state and **suspends completely (`$0` GB-seconds billed while waiting)**. Each wake-up executes for `≈0.5s` to poll `describe_stacks()` + `describe_stack_events()`, stream human-readable status updates (`[Setup · 1:10] Deploying 'aws-game-...': CREATE_IN_PROGRESS — ...`) over `/ws`, and immediately suspend again.

### 3.2 Archetype-Aware Cleanup Routing & Per-Task Session Seeding

When a student passes a mission — or clicks **Reset task** / **Skip task** — teardown must stay fast without leaving orphaned student-created resources behind:

- **Per-Task `game:task_id` Session RNG Seed (`common/session.py`)**: `generate_session()` deterministically seeds Jinja2 random names by `student_id:account_id:game:task_id` (plus `:r{attempt}` on reset). Consecutive tasks never reuse the same physical resource name, eliminating service cooldown failures such as Amazon SQS's 60-second `QueueDeletedRecently` error.
- **Archetype-Aware Cleanup (`has_setup_cfn_resources()` in `common/services/task_service.py`)**:
  - For **`modify` and `debug` tasks** (where `setup.cfn.yaml` defines real CloudFormation resources), the backend fires **`cfn.delete_stack()` asynchronously (`<1s` compute)** so teardown never blocks marks or the next mission.
  - For **empty-setup `create` tasks** (`setup.cfn.yaml` has `Resources: {}`, meaning the student created resources directly via Console/CLI/SDK), AST-driven `run_cleanup()` executes the task's own idempotent **`test_06_cleanup.py`** with `boto3` so student-created resources are cleanly removed.

| Dimension | Classic Blocking Lambda (`time.sleep`) | Python 3.14 Durable + Archetype Cleanup |
| - | - | - |
| **Max Setup Stack Duration** | Hard **15-minute** Lambda ceiling (fails on slow RDS/VPC) | **50+ minutes** (`MAX_CFN_DURABLE_POLLS=120`, 1-hr durable timeout) |
| **Billed Compute While Waiting (15-min RDS stack)** | **900s** continuous GB-seconds billed | **`≈15–20s`** total (`≈0.5s × ≈35` wake-ups; **`$0` while suspended**) |
| **Cleanup / Reset / Skip Wait Time** | 30s–5min blocking student UI & marks | **`<1s` async `DeleteStack`** (`modify`/`debug`) or idempotent **`test_06_cleanup.py`** (`create`) |
| **Live Browser Progress** | Silent spinner until HTTP timeout | Real-time `SETTING UP...` / `CLEANING UP...` / `GRADING...` events over `/ws` |

---

## 4. Zero-Key Cross-Account IAM Roles & Lab Pack `targetEnvironment` Guardrails

To support both 4-hour **AWS Academy Learner Lab** cohorts and advanced **AWS Free Plan / Sandbox** labs with zero breaking changes, [`src/StatefulGrader/common/aws_credentials.py`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/StatefulGrader/common/aws_credentials.py) and [`platform_api/app.py`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/StatefulGrader/platform_api/app.py) support three Account B authentication modes:

| Mode | Auth Identifier | Stored in `AwsAccountTable` | Session Expiry | Best For |
| - | - | - | - | - |
| **AWS Academy Learner Lab** (`sts_temp`) | `ASIA*` + Secret + `SessionToken` | Temporary 4h credentials | `≈4` hours (student refreshes via Learner Lab) | Standard AWS Academy courses |
| **Cross-Account IAM Role** (`cross_account_role`) *(Recommended for Free Plan)* | 12-digit AWS Account ID or `AwsWarriorGraderRole` ARN + per-student `ExternalId` | `RoleArn` + `ExternalId` (**zero static keys**) | **Never expires** (fresh 1-hour STS token minted via `sts:AssumeRole` on every run) | AWS Free Plan & dedicated sandbox accounts |
| **Static IAM User Key** (`iam_key`) *(Advanced fallback)* | `AKIA*` + Secret (`SessionToken` optional) | Access key pair | Until rotated/deleted | Advanced or legacy sandbox setups |

### 4.1 Confused-Deputy Protection & 1-Click CloudFormation Setup

Following [AWS IAM confused-deputy prevention best practices](https://docs.aws.amazon.com/IAM/latest/UserGuide/confused-deputy.html), we ship a 1-click CloudFormation template at [`web-game/resources/templates/account-b-role.cfn.yaml`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/resources/templates/account-b-role.cfn.yaml) (verified with `cfn-lint` at 0 errors and 0 warnings):

![Zero-Key Cross-Account IAM Role & Confused-Deputy Prevention Flow](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/aws_warrior_v2_part6_cross_account_role_flow.jpg)

```mermaid
sequenceDiagram
    actor Student
    participant UI as Game / Portal UI
    participant API as AwsAccountFunction (Account A)
    participant CFN as AWS CloudFormation (Account B)
    participant STS as AWS STS
    participant Grader as StatefulGameCommandFunction

    Student->>UI: Open Account -> AWS Free Plan (Role)
    UI->>API: GET /Prod/awsaccount?action=status
    API-->>UI: graderAccountId, personal ExternalId, 1-click Quick-Create URL
    Student->>CFN: Click Launch CloudFormation Stack (pre-filled params)
    CFN-->>Student: Creates AwsWarriorGraderRole (+ optional LabRole)
    Student->>UI: Enter 12-digit Account ID (auto-builds Role ARN)
    UI->>API: POST /Prod/awsaccount { role_arn }
    API->>STS: sts:AssumeRole(RoleArn, ExternalId, DurationSeconds=3600)
    STS-->>API: Verified Account ID (short-lived token discarded)
    API-->>UI: Connected · Account 111111111111 · Role
    Note over Grader,STS: On every setup/check/cleanup run,<br/>Grader assumes AwsWarriorGraderRole fresh (1h role-chaining cap)
```

Key IAM security controls enforced across [`cdk/lib/warrior-stack.ts`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/cdk/lib/warrior-stack.ts) and [`account-b-role.cfn.yaml`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/resources/templates/account-b-role.cfn.yaml):

- **Per-Student HMAC `ExternalId`**: Derived deterministically from the student's verified Cognito identity via `derive_student_external_id(email)` and pre-filled into the CloudFormation Quick-Create URL — preventing confused-deputy attacks where Student A guesses Student B's Role ARN.
- **Strict Role Name Prefix**: Both `CROSS_ACCOUNT_ROLE_ARN_RE` and CDK's IAM policy restrict `sts:AssumeRole` strictly to `arn:${partition}:iam::*:role/AwsWarriorGraderRole*`.
- **1-Hour Role-Chaining Compliance**: Because the grader Lambda runs on an assumed IAM execution role, `assume_student_role_credentials()` caps `DurationSeconds=3600` to respect the [AWS STS 1-hour role-chaining limit](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_terms-and-concepts.html#iam-term-role-chaining).
- **Scoped `iam:PassRole` + Explicit Escalation `Deny`**: `AwsWarriorGraderRole` pairs `PowerUserAccess` and read-only `iam:Get*`/`iam:List*`/`iam:Simulate*Policy` with `iam:PassRole` strictly scoped to `LabRole` and `AwsWarriorLab*` via `iam:PassedToService`, plus an explicit `Deny` blocking IAM mutation/escalation (`iam:CreateRole`, `iam:PutRolePolicy`, `iam:UpdateAssumeRolePolicy`, `organizations:*`, `account:*`).
- **Instant Revocation & Credit-Card Safety Warning**: Deleting the CloudFormation stack revokes grader access immediately, and every credential dialog plus the template `Description` warns students **never** to connect a real or production AWS account linked to a credit card.

### 4.2 Two-Tab Account Connection UX (`aws-connect-ui.js`)

Dumping temporary Learner Lab keys and Cross-Account Role ARNs into one textarea caused immediate confusion in live classroom testing. A shared accessible 2-tab component ([`web-game/v2/aws-connect-ui.js`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/v2/aws-connect-ui.js)) across `game-v2.html`, `tasks.html`, and `marks.html` separates **Tab 1 — `AWS Academy (4h)`** from **Tab 2 — `AWS Free Plan (Role)`**, where students simply paste their **12-digit AWS Account ID** (for example `1111-1111-1111`) to live-preview `arn:aws:iam::111111111111:role/AwsWarriorGraderRole` via `resolveRoleArnInput()`, with tokenless `AKIA*` fallback tucked under **Advanced**. Once connected, returning players see a clean **Connected Summary Card** with a **Change Connection** toggle.

![Account and AWS Credentials modal showing Add Passkey button and AWS Free Plan Role tab with 12-digit Account ID live ARN preview](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part12_screen_02_free_plan_role_setup.jpg)
*2-tab Account & AWS Connection modal (English): auto-activates **AWS Free Plan (Role)** when a `[AWS Free Plan]` Lab Pack is selected, displays the credit-card safety banner, offers a 1-click CloudFormation launch button, and converts a 12-digit Account ID into a live-previewed Role ARN.*

![Account and AWS Credentials modal in Traditional Chinese with localized Add Passkey button, zero tab overflow, and styled advanced AKIA fallback](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part12_screen_03_free_plan_role_zhhk.jpg)
*Same 2-tab connection panel live-switched to Traditional Chinese (`zh-HK`) with balanced columns, localized Role ARN preview, and the optional static `AKIA...` fallback tucked under Advanced.*

![Connected Account Summary Card with Add Passkey button and AWS Role badge in the unified top-bar button](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part12_screen_04_connected_summary_card.jpg)
*After binding the Cross-Account Role, the unified top-bar **Account** button displays `AWS: Role ✓` and reopening the modal shows the compact **Connected** card with a **Change Connection** toggle.*

### 4.3 Lab Pack `targetEnvironment` Guardrails

Because an AWS Academy pack relies on pre-built `LabRole` while a Free Plan pack may create custom IAM roles or KMS keys, every lab pack ZIP can declare an optional `pack.json` (defaulting to `aws_academy` for full backward compatibility), or instructors can set `--target-env` at upload time or inside Teacher Admin `/admin.html`:

#### Option 1: Declare `pack.json` Inside the Lab Pack ZIP

```json
{
  "targetEnvironment": "aws_free_plan"
}
```

#### Option 2: Override via CLI at Upload Time

```bash
python3 src/StatefulGrader/scripts/upload_game_source.py \
  --game free_plan_iam \
  --zip ./free_plan_iam.zip \
  --target-env aws_free_plan
```

Supported `VALID_TARGET_ENVIRONMENTS` values ([`common/database/repositories.py`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/StatefulGrader/common/database/repositories.py)): **`aws_academy`** *(default)*, **`aws_free_plan`** *(blocks AWS Academy `voclabs` callers with a clear actionable error before running `setup`)*, and **`any`** *(compatible with both)*. The game UI reads `targetEnvironment` from `/Prod/grader-options`, tags packs in the selector (`[AWS Academy]` / `[AWS Free Plan]`), and **automatically switches the connection tab** to match the selected pack.

![Teacher Admin Lab Packs tab with Target AWS Environment badges and inline selectors](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part12_screen_07_admin_lab_packs_env.jpg)
*Teacher Admin `/admin.html` Lab Packs tab: each pack displays its `Target AWS Environment` badge (`AWS Academy`, `AWS Free Plan`, or `Any AWS`) with inline switching and upload-time auto-detection from `pack.json`.*

---

## 5. Nine Production Exception-Handling & Reliability Patterns

Running live CloudFormation stacks inside hundreds of student accounts surfaces ugly failure modes that never appear in a happy-path demo. Here are the **9 reliability patterns** engineered directly into `src/StatefulGrader`:

1. **Immediate `0s` Mid-Setup Lock Preemption**: Normally, an owner-token `WebSocketExecutionGuardTable` lease (`TTL 600s` for `talk`, renewed across durable polling) prevents double-triggers while a setup is suspended. Recovery actions (`reset`, `reset-all`, `skip`) set **`RECOVERY_STALE_LOCK_SECONDS = 0`**, preempting the in-flight lock instantaneously, firing async `cfn.delete_stack()`, and updating `TaskStateTable`. When the suspended poller wakes on its next tick, it detects the state change and exits cleanly without overwriting the new state.
2. **Stack Suffix Rotation (`-r2`, `-r3`) Eliminates `AlreadyExistsException`**: Because `reset` fires async `cfn.delete_stack()` and returns in `<1s`, the old stack is still `DELETE_IN_PROGRESS` if the student immediately clicks **Talk** again. Incrementing `reset_count` deterministically appends `-r2`, `-r3`, … to `stack_name`, eliminating name collisions while keeping teardown non-blocking.
3. **`ROLLBACK_COMPLETE` Self-Healing & Raw CFN Error Surfacing**: `common/cfn_monitor.py` automatically detects and deletes prior `ROLLBACK_COMPLETE` / `ROLLBACK_FAILED` stacks before launching a fresh setup. On live setup failure, the backend extracts the raw failing CloudFormation resource events plus a direct AWS Console URL (`cfn_console_url()`) and opens the in-game **`TASK SETUP FAILED`** dialog with one-click **Reset task** and **Skip task** buttons.
4. **Transient CloudFormation `Throttling` Durable Retry**: When 40 students start a lab simultaneously, `DescribeStacks` can return `Throttling`, `ThrottlingException`, `RequestLimitExceeded`, or `TooManyRequestsException`. Instead of aborting setup, `poll_setup_stack_once()` returns `status="THROTTLED"` and the `@durable_execution` loop sleeps via `context.wait()` and retries cleanly.
5. **Non-Blocking `DELETE_FAILED` (Marks Are Never Lost to Cleanup Errors)**: If a student leaves files inside an S3 bucket created by `setup.cfn.yaml`, CloudFormation hits `DELETE_FAILED`. `StatefulGrader` **always writes marks to `PassedTestTable` and sets `COMPLETED` first**, then runs async cleanup — so students keep their marks and advance immediately even if cleanup fails.
6. **Passed & Failed S3 Reports, On-Demand Re-Signing & Resolved Failure Suppression**: `TestRunner.run_phase` uploads `pytest-html` v4.2.0 reports for **both passed and failed `check` runs**. Because a 7-day presigned S3 URL minted inside Lambda expires early when Lambda's temporary execution STS token expires, `_refresh_report_url()` in `platform_api/app.py` re-signs stored `TestResultBucket` report URLs freshly on demand during `GET /Prod/getpassedtest` and `GET /Prod/getthelastfailedtest` — while `resolveActiveLastFailed()` suppresses stale prior failure banners once a mission passes, and `_default_send_ws()` swallows `GoneException` cleanly without rolling back marks.
7. **`challenge → check` Retry Rewind**: In `debug` missions, Turn 2 runs `test_04_challenge.py` (sending a live test workload) followed by `test_05_check.py`. `_rewind_challenge_on_check_failure()` automatically rewinds a passed `challenge` phase back to `PENDING` whenever `check` fails so retries always re-fire live challenge traffic without double-counting points.
8. **Zero-Trust Subprocess Credential Isolation, `voc-cancel-cred` & Zip-Slip Protection**: Before spawning the `pytest` subprocess, `StatefulGrader` strips **all** Account A Lambda IAM environment variables (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN`, `AWS_SECURITY_TOKEN`, `AWS_PROFILE`) and injects *only* the student's isolated Account B credentials plus pre-rendered `AWS_GAME_SESSION_JSON`. It explicitly recognizes AWS Academy's `policy/voc-cancel-cred` deny as `ExpiredAwsSessionError`, and `_safe_extract_zip()` enforces zip-slip containment inside `/tmp`.
9. **Check-Only Complexity Marks, Permanent `HINT_USED#` Guard, Fail-Fast Gate 2 & Warm-Lambda Cache Refresh**:
   - Only passing `check` awards `manifest.marks` (`beginner=20`, `intermediate=40`, `advanced=60`; halved to `10/20/30` when Detailed Guide is unlocked, while preserving full `+20 MP`/`+100 XP` via `VoiceWalletRewardRepository` atomic `TransactWriteItems`).
   - To prevent browser DevTools peeking, `talk` and `status` return **only** `challenge.md` until the student triggers WebSocket `action: "unlock_instruction"` (reconciled against concurrent executions via `reconcile_hint_used`), writing a **permanent `HINT_USED#<game>#<task_id>`** record that survives single-task Reset, Skip, and `POST /Prod/resetmarks` (clearable only by instructors via Teacher Admin or `scripts/clear_hint_used.py`).
   - Both `validate_pack_metadata()` in `upload_game_source.py` and `validateRulePackMetadata()` in CDK fail fast if any task lacks a non-empty `challenge.md` or valid `metadata.json` (even `marks >= 2` and all 4 measured wait-time estimates). At runtime, `build_source_fingerprint()` compares `s3.head_object` metadata against `/tmp/<game>_source.txt` to hot-refresh updated rule pack ZIPs on warm Lambda containers with zero restart.
   - Inside `#report-dialog`, cross-origin S3 `pytest-html` v4.2.0 reports render safely via `sandbox="allow-scripts allow-same-origin"` (required for `sessionStorage`) while same-origin local docs stay locked at `sandbox=""`.

---

## 6. Zero-Redeploy Classroom Controls, Chaos Verification & Monthly Cost (Zero AWS Free Tier)

### 6.1 Live Lab Pack Toggles & Intentional Failure Testing

Every lab pack (`PYTHON_SOURCE#sample`, `PYTHON_SOURCE#game01`) and UTC exam window (`startsAt` / `endsAt`, `allowedEmails`, `targetEnvironment`) lives in DynamoDB `GraderConfigTable`, managed live through the **Cognito `teachers`-group Teacher Admin Portal (`/admin.html`)** (detailed in [Part 8](https://builder.aws.com/content/3NdZGLAs7cQ8FWoIMu4pBPatnWY/the-legend-of-aws-warrior-part-8-auth-and-admin-zero-pii-cognito-passkeys-ses-otp-and-admin-portal)) or `manage_grader_config.py` with zero redeploy.

To prove our exception handling works on real AWS without shipping production backdoors, we test against two complementary harnesses:

1. **Admin-Only `qa_chaos_pack` ([`src/StatefulGrader/qa_chaos_pack/`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/tree/main/src/StatefulGrader/qa_chaos_pack))**: 4 AWS-Academy-safe fault missions (`010_setup_fail_rollback`, `020_check_fail_report`, `030_cleanup_delete_failed`, `040_slow_setup_preempt`) verifying real `ROLLBACK_COMPLETE`, `pytest-html` reports, non-blocking `DELETE_FAILED`, and durable `0s` reset preemption.
2. **Staging-Only Fault Injector (`common/fault_injection.py`)**: Hard-disabled in production by CDK (`ENABLE_FAULT_INJECTION="false"`, stripping `inject_fault` at WebSocket ingress) and opt-in only on disposable staging stacks (`-c enableFaultInjection=true`) to deterministically test `expired_token`, `ws_disconnect`, `cfn_throttled`, and `report_upload_fail`.

### 6.2 Monthly Cost Analysis (Assuming Zero AWS Free Tier)

AWS Free Tier expires or is shared across AWS Organizations accounts. The table below estimates monthly runtime costs in `us-east-1` **assuming ZERO AWS Free Tier**, comparing a **fixed zero-traffic idle baseline** against a **100-student classroom pilot** (4 weekly lab sessions/month, 400 stateful `setup` + `check` + `cleanup` mission runs using Cross-Account IAM Roles or Learner Lab credentials, 800 S3 HTML reports, and edge-cached web/locale/BGM assets):

| Service & Grader Runtime Component | Unit Pricing (`us-east-1`, No Free Tier) | Fixed Baseline (Zero Traffic) | 100-Student Monthly Pilot |
| - | - | - | - |
| **AWS Lambda (Python 3.14 Platform API + Durable Grader)** | `$0.20 / 1M` requests + `$0.0000166667 / GB-sec` (`$0` during `context.wait()`) | `$0.00` | `≈$0.12` |
| **API Gateway (REST + WebSocket `/ws`)** | `$3.50 / 1M` REST calls; `$1.00 / 1M` WS msgs + `$0.25 / 1M` conn-mins | `$0.00` | `≈$0.04` |
| **Amazon DynamoDB On-Demand** (`TaskState`, `PassedTest`, `AwsAccount`, `Guard`, `Audit`) | `$0.625 / 1M` WRUs, `$0.125 / 1M` RRUs, `$0.25 / GB-mo` | `$0.00` | `≈$0.02` |
| **AWS IAM, AWS STS & AWS CloudFormation** (`AwsWarriorGraderRole` + `sts:AssumeRole` + setup stacks) | `$0.00` (IAM Roles, STS API calls & AWS resource CFN stacks are free) | `$0.00` | `$0.00` |
| **Amazon S3 + CloudFront** (`GameSourceBucket`, `TestResultBucket`, static UI + locales + 5 CC0 BGM MP3s, `≈600 MB`) | `$0.023 / GB-mo` S3 + `$0.085 / GB` CloudFront egress | `≈$0.01` | `≈$0.06` |
| **Amazon CloudWatch Logs** (Structured Lambda execution logs, `≈100 MB` ingested, **14-day CDK retention** enforced on all `WarriorStack` Lambdas) | `$0.50 / GB` ingested + `$0.03 / GB-mo` archived | `$0.00` | `≈$0.05` |
| **Total Runtime Grader Cost** *(zero-traffic idle scales to pennies)* | **Pay-as-you-go serverless** | **`≈$0.01 / mo`** | **`≈$0.29 / mo`** |

*(Incremental cost of adding Cross-Account IAM Roles, `targetEnvironment`, permanent `BOUND`/`UNBOUND` audit storage, locales, and CC0 BGM alone is **`≈$0.07/month`** with **`$0.00/month`** fixed idle cost.)*

### 6.3 Multi-Layer Verification Summary

| Verification Layer | Command | Verified Result |
| - | - | - |
| **Python Stateful Grader & Cross-Account Suite** | `pytest src/StatefulGrader/tests/ --ignore=src/StatefulGrader/tests/test_live_ws_integration.py -q` | **91 / 91 passed** (Platform REST APIs, durable `SuspendExecution` replay, `0s` preemption, `-r2` rotation, `ROLLBACK_COMPLETE`, `DELETE_FAILED`, Cross-Account `sts:AssumeRole`, `targetEnvironment` guard, permanent `HINT_USED#` & `BOUND → UNBOUND` history) |
| **Frontend, i18n, BGM & Account Portal Suite** | `node --test web-game/tests/*.test.mjs` | **537 / 537 passed** (`aws-connect-ui.js` 12-digit Account ID → Role ARN preview, `i18n.test.mjs` 100% parity, `bgm.test.mjs` Safari resume, `#report-dialog` sandbox, strict busy lockout, 3D craters, target lock & Voice Cast) |
| **CloudFormation & CDK Synth Contracts** | `cfn-lint web-game/resources/templates/account-b-role.cfn.yaml` + `cd cdk && npx tsc --noEmit && npm test` | **`cfn-lint` 0 errors / 0 warnings**, `tsc` clean, **17 / 17 CDK tests passed** |
| **Live AWS WebSocket & Headless Chrome E2E** | `pytest src/StatefulGrader/tests/test_live_ws_integration.py -v` + `node web-game/tests/cross-account-i18n-browser-integration.mjs` | **6 live AWS WS tests** *(full 3-archetype `create`/`modify`/`debug` E2E in `439.23s` + permanent `-50%` guide penalty persistence in `215.29s`)* + **10 Chrome visual checkpoints passed** |

---

## 7. Related Repositories & Next in the Series

| Resource | Link |
| - | - |
| **Main Repository (3D RPG, Python 3.14 Grader & CDK)** | [`The-Legend-of-AWS-Warrior`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior) |
| **Public 3-Archetype Sample Mission Pack (`create` / `modify` / `debug`)** | [`aws-game-rule-sample`](https://github.com/wongcyrus/aws-game-rule-sample) |
| **Autonomous Mission Builder Pipeline (Covered in Part 9)** | [`aws-game-rule-builder`](https://github.com/wongcyrus/aws-game-rule-builder) |
| **Next: Part 7 — Real-Time Co-op Multiplayer with AWS Lambda MicroVMs** | [`PART7_COOP_MULTIPLAYER_LAMBDA_MICROVMS.md`](https://builder.aws.com/content/3NdYVeIuVRJdsz3qsRUYeNDymhO/the-legend-of-aws-warrior-part-7-co-op-multiplayer-150-player-3d-rooms-on-aws-lambda-microvms) |
| **Part 8 — Zero-PII Amazon Cognito Auth, Passkeys & Teacher Admin** | [`PART8_ZERO_PII_AUTH_PASSKEYS_AND_TEACHER_ADMIN.md`](https://builder.aws.com/content/3NdZGLAs7cQ8FWoIMu4pBPatnWY/the-legend-of-aws-warrior-part-8-auth-and-admin-zero-pii-cognito-passkeys-ses-otp-and-admin-portal) |
| **Full 12-Part Series Index** | [`docs/blog`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/tree/main/docs/blog) |
