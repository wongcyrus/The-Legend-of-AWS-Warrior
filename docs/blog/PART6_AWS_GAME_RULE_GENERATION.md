## The Legend of AWS Warrior V2 (Part 6 - Autonomous AWS Game Rule Generation): Dual-Account Verification, Loop Cost Engineering, Learner Lab Guardrails & Tool-Agnostic Missions

**By Cyrus Wong**
*AWS AI Hero | AWS AI User Group Hong Kong Leader | Programme Leader of Higher Diploma in Cloud and Data Centre Administration (IT114115), Hong Kong Institute of Information Technology (HKIIT)*

> **Series Scope (10 December 2026).** This post focuses exclusively on the **Strands Python AWS Game Rule Builder** ([`aws-game-rule-builder`](https://github.com/wongcyrus/aws-game-rule-builder)), the 12-file hands-on AWS mission format ([`aws-game-rule-sample`](https://github.com/wongcyrus/aws-game-rule-sample)), and the **Python 3.14 Lambda Durable Stateful Grader + AWS Warrior V2 Mission UI** ([`The-Legend-of-AWS-Warrior`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior)).
>
> Looking for how we generate **spoken oral AWS interview questions** in Node.js / Strands JS? Read [**Part 5 — Hardening the Strands JS Question Generator**](PART5_STRANDS_LOOP_BUGS_AND_COST_LESSONS.md) instead.

![Autonomous AWS Game Rule Generation and Verification Architecture](../images/aws_warrior_v2_part6_aws_rule_builder_architecture.jpg)

---

## 1. Separating Hands-On Lab Generation Across Four Repositories & Two AWS Accounts

Oral interview questions test conceptual explanation; **AWS Warrior hands-on missions** require deploying real resources into a student's **AWS Academy Learner Lab** account and grading live `boto3` state over a multi-phase lifecycle (`setup` → `ready` → `answer` → `check` → `cleanup`). Keeping grading fairness intact requires a strict security boundary across four repositories and two isolated `boto3.Session` accounts:

1. **Account A — Builder / AI Account (`STRANDS_AWS_*`)**: Hosts Amazon Bedrock models (`Nova 2 Lite`, `Qwen3 Coder Next`, `Kimi K3`, `Titan Embed V2`), live Price List lookups, Cost Explorer reporting, and OTLP telemetry.
2. **Account B — Verification Account (`awsTestConfig.json`)**: An isolated 4-hour AWS Academy Learner Lab session used strictly for live CloudFormation provisioning, empty-account negative checks (`SKIP_ANSWER_TESTS=True`), near-miss negative checks (`wrong_answer.cfn.yaml`), and `aws-game-*` cleanup. Account B's account ID, region, and `LabRole` ARN are **never injected into LLM prompts**.

| Repository | Visibility | Responsibility |
| --- | --- | --- |
| [`aws-game-rule-builder`](https://github.com/wongcyrus/aws-game-rule-builder) | Public | Strands Python multi-agent workflow (`agents/`, `workflow/`), Learner Lab policy enforcement, `$0` local task validator, `TaskLessonsMemory`, and US`$50` cost guardrail |
| [`aws-game-rule-sample`](https://github.com/wongcyrus/aws-game-rule-sample) | Public | 3 public 12-file reference missions covering all 3 archetypes (`001_sqs_queue_basic` create, `002_sqs_fix_visibility_timeout` modify, `003_lambda_dynamodb_debug` debug + `test_04_challenge.py`), plus portable `conftest.py` / `helper/aws_cfn_helper.py` (with `update_setup`) / offline `static_tests/`, bundled into `sources/sample.zip` at CDK build time |
| `aws-game-rule-private` | Private | Private assignment missions (`tests/game01/`), `task_ideas_memory.json`, `task_embeddings.json`, and `task_lessons.json`, uploaded to S3 `GameSourceBucket` via `upload_game_source.py` |
| [`The-Legend-of-AWS-Warrior`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior) | Public | CDK infrastructure, Python 3.14 Durable WebSocket Grader (`src/StatefulGrader`), and AWS Warrior V2 Pass/Fail mission UI (`web-game/game-v2.html`) |

Why did `aws-game-rule-builder` adopt **`strands.Agent` + `ContextOffloader` directly** instead of wrapping `strands-harness` (`create_harness()`)? Because our workflow relies on custom role-based Bedrock sessions, SHA-256 cached Fairness Reviews, 3-mode pytest verification, and deterministic `TaskLessonsMemory` persistence outside a single chat loop—documented in [`ADR_STRANDS_HARNESS_VS_SDK.md`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/docs/ADR_STRANDS_HARNESS_VS_SDK.md).

---

## 2. The $46.99 Wake-Up Call: Fixing Strands Python Loop State Bloat & Unchecked Fixer Escalations

In an early 1-hour 25-minute live Python generation run on 6 tasks, total spend reached **\$46.99** with only **4 passing tasks** (`107_stepfunctions_beginner`, `110_ecr_beginner`, `116_dynamodb_beginner`, `119_s3_beginner`) and **2 failures** (`113_rds_beginner` hitting 300s RDS CloudFormation timeouts, and `122_apigateway_beginner` failing `wrong_answer.cfn.yaml` before hitting `policy/voc-cancel-cred` expiry).

Auditing `usage_trace.json` showed **superlinear per-task growth** driven by a `13.75x` price multiplier between Generator and Fixer:

| Role | Model ID | Observed Bedrock Rate (`in` / `out` per 1M tokens) | Output Ratio vs. Generator |
| --- | --- | --- | --- |
| Idea | `us.amazon.nova-2-lite-v1:0` | `$0.33` / `$2.75` (`$0.0825` cache read) | `2.29x` |
| Generator | `qwen.qwen3-coder-next` | `$0.50` / `$1.20` | `1.00x` |
| Fixer & Reviewer | `us.moonshotai.kimi-k3` | `$3.30` / `$16.50` (`$0.33` cache read, `$4.125` cache write) | **`13.75x`** |

Whenever long-lived Strands `Agent` objects were reused across tasks without clearing history, **Generator cycles climbed from `38` to `137`** and **Fixer cycles climbed from `28` to `99`**, while trivial errors (like a missing `{{var}}` in `instruction.md`) escaped Generator and woke `$16.50`/1M-output Kimi K3.

```mermaid
flowchart LR
    subgraph Before["Before ($46.99 / 6 Tasks)"]
        B1["Reused Agents Keep\nmessages[1..N] + fs_tools"] --> B2["Validate Fails\n(trivial {{var}} / CFN lint)"]
        B2 --> B3["Kimi K3 Fixer\n($16.50/1M out)"]
        B3 --> B4["Uncached Reviewer\nRe-runs Every Retry"]
        B4 --> B5["Identical RDS/IAM Failure x3\n+ Cumulative Metrics Double-Count"]
    end

    subgraph After["After (O(1) Context + $0 Preflight + US$50 Cap)"]
        A1["Idea (No fs_tools)\n+ Reset History -> Titan Dedup"] --> CAP1{"Spent < $50?"}
        CAP1 -->|No| STOP["BudgetExceededError\nDelete Partial Stacks"]
        CAP1 -->|Yes| A2["Qwen3 Coder + TaskLessonsMemory\n+ $0 validate_task_local()"]
        A2 --> A3{"Fairness SHA-256\nCache Hit?"}
        A3 -->|Hit| A4["Account B 3-Mode Live Pytest\n(Pass + Skip + WrongAnswer)"]
        A3 -->|Miss| CAP2{"Spent < $50?"} --> REV["Kimi K3 Fairness Review"] --> A4
        A4 -->|Fail| AB{"Same Normalized\nSignature x2?"}
        AB -->|Yes| EARLY["Early Abort\n(phase='early_abort')"]
        AB -->|No| DISTILL["distill_lessons + Attempt Ledger\n-> Budget Check -> Kimi K3 Fixer"] --> A3
    end
```

### Five Python Workflow & Telemetry Fixes Implemented
1. **Per-Invocation Reset & Single-Call Usage Extraction ([`workflow/runner.py`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/workflow/runner.py), [`workflow/telemetry.py`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/workflow/telemetry.py))**:
   - `_reset_agent_hooks(agent, clear_history=True)` clears `agent.messages` and resets `EventLoopMetrics()` between every task and phase so prompts stay constant `O(1)` across 20-task sweeps.
   - `extract_detailed_usage(result)` reads `metrics.latest_agent_invocation` instead of `accumulated_usage`, stopping dashboard double-counting while `scripts/bedrock_cost_report.py` reconciles against AWS Cost Explorer.
2. **Full Local Self-Check (`@tool validate_task_local`) & Tool Pruning ([`agents/aws_task_validator.py`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/agents/aws_task_validator.py))**:
   - Extended `validate_cfn_local` to validate `wrong_answer.cfn.yaml` alongside `setup.cfn.yaml` and `answer.cfn.yaml`, and exposed `@tool validate_task_local(task_directory)` directly inside Qwen3 Coder and Kimi K3 Fixer so all 12 files pass AST, Jinja2, portability, `cfn-lint`, and Learner Lab policy checks at `$0` before finishing a turn.
   - Removed redundant `fs_tools` from `AwsTaskIdeaAgent` (its prompt already receives pre-computed coverage and existing IDs), cutting `12–17` directory-listing cycles per idea.
3. **SHA-256 Fairness Review Cache (`_fairness_review_fingerprint`)**:
   - Hashes `(session.json, instruction.md, setup.cfn.yaml, answer.cfn.yaml, test_05_check.py)` so retries triggered solely by `wrong_answer.cfn.yaml` or formatting skip re-running Kimi K3 Fairness Reviewer cleanly.
4. **Attempt Ledger, Early Abort & Crash-Atomic `TaskLessonsMemory` ([`agents/task_lessons.py`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/agents/task_lessons.py))**:
   - Passes a compact `PRIOR ATTEMPT LEDGER` to the Fixer and exits early (`phase="early_abort"`) if two consecutive post-fix checks fail with the same normalized `(stage, summary)` signature.
   - Atomically stores up to 15 deduplicated rules in `task_lessons.json` (`NamedTemporaryFile` + `fsync` + `os.replace`) combining **8 pinned baseline lessons** (Learner Lab `<90s` service guidance, inline Lambda `index.lambda_handler`, API Gateway `Integration` + `DependsOn`, `wrong_answer.cfn.yaml`, `LabRole`/`LabInstanceProfile`, tool-agnostic instructions, and the `"archetypes"` contract for `modify`/`debug` `update_setup` + `test_04_challenge.py`) with `$0` `distill_lessons_from_failure()` extraction.
   - Injects an inline `update_setup` prompt contract snippet directly into Generator (`aws_task_generator_agent.py`) and blocks sibling `search_files` exploration in Fixer (`aws_task_fixer_agent.py`), eliminating 20-call `search_files` discovery loops.
5. **Hard US$50.00 Budget Cap (`--max-cost-usd=50`) & Live OTLP Tracing**:
   - Checks cumulative live Price List USD (with fallback rates) before every iteration, after Idea, before uncached Fairness Review, and before every Fixer retry. Reaching the cap raises `BudgetExceededError`, deletes partial `aws-game-*` stacks, removes incomplete directories, and keeps `task_ideas_memory.json` / `task_embeddings.json` uncorrupted.
   - Wraps every phase (`phase.idea`, `phase.generate`, `phase.validate`, `phase.fairness_review`, `phase.pytest`, `phase.skip_answer`, `phase.wrong_answer`, `phase.fix`) in nested OpenTelemetry spans flushed to Jaeger v2 (`jaegertracing/jaeger:latest`, `v2.23.0` — Web UI on port `16686`, `/api/v3/services` API replacing legacy v1 `/api/services`) alongside streaming `reports/trace_events.jsonl` and `reports/live_progress.json`.

### Measured Before vs. After Cost & Pass-Rate Impact (`usage_trace.json`)

| Cohort | Tasks & Window | Pass Rate | Total Tracked USD | Avg Cost / Task & Notes |
| --- | --- | --- | --- | --- |
| **Pre-fix (`107`–`122`)** | 6 tasks (`00:29–01:35`) | `4 / 6` (`66.7%`) | `$46.99` | `$11.75 / passed task` (inflated by cumulative metrics & unbounded agent history) |
| **Post-fix (`125`–`140`)** | 6 tasks (`10:55–12:07`) | **`6 / 6` (`100%`)** | **`$4.75`** | **`$0.79 / task` avg** (range `$0.18` `128_sqs_beginner` – `$1.20` `131_rds_beginner`; `125_ec2_ssm_beginner` `$0.89`, `134_efs_beginner` `$0.80`, `137_apigateway_beginner` `$1.15`, `140_kinesis_beginner` `$0.54`, plus clean `$5` cap stop at `143_ssm_automation_beginner` `$0.29`) |

---

## 3. Encoding AWS Academy Learner Lab Policies (`VocLabPolicy1/2/3`) & 3-Mode Verification

Generated tasks fail in real student classrooms if they only work on an unrestricted Administrator account. Comparing against the official AWS Academy Learner Lab Associate CloudFormation template (`VocLabPolicy1`, `VocLabPolicy2`, `VocLabPolicy3`), we codified hard guardrails directly into [`agents/academy_policy.py`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/agents/academy_policy.py) and `workflow/preflight.py`:

- **Pre-provisioned IAM Roles Only**: Creating `AWS::IAM::Role`, `Policy`, or `InstanceProfile` is blocked; automated reference templates (`answer.cfn.yaml` / `wrong_answer.cfn.yaml`) must declare `Parameter LabRoleArn` (for Lambda/Step Functions/ECS/etc.) and `Parameter LabInstanceProfileName` (`Default: LabInstanceProfile` for EC2 `IamInstanceProfile`), while `test_05_check.py` accepts pre-existing Academy service roles (`LabRole`, `LabInstanceProfile`).
- **Resource & Region Caps**: Strictly allows `us-east-1` / `us-west-2`; blocks `codebuild:*`, S3 Object Lock (`ObjectLockEnabled`, `*ObjectLegalHold`, `*ObjectRetention`), EC2 spot/cluster placement/non-default tenancy, instance sizes outside `nano..large`, EBS `>100 GB` or `io1`/`io2`, ASG `MaxSize > 4`, CloudTrail CloudWatch logs, S3 Glacier Vault Lock, and oversized RDS classes.
- **4-Hour `voc-cancel-cred` Session Detection**: Both `aws-game-rule-builder` and `The-Legend-of-AWS-Warrior/src/StatefulGrader` recognize AWS Academy's explicit deny (`policy/voc-cancel-cred`) as `SessionExpiredError` alongside `ExpiredToken` / `InvalidClientTokenId`.
- **3-Mode Live Proof**: Every passing task must satisfy all three Account B runs:
  1. `answer.cfn.yaml`: `test_01`–`test_06` **PASS**.
  2. `SKIP_ANSWER_TESTS=True` (empty account): `test_03_answer.py` **SKIPPED**, `test_05_check.py` **FAILED**.
  3. `ANSWER_TEMPLATE_FILE=wrong_answer.cfn.yaml` (deployable near-miss resource with wrong property): `test_03_answer.py` **PASSED**, `test_05_check.py` **FAILED**, `test_06_cleanup.py` **PASSED**.

---

## 4. Making Student Instructions Tool-Agnostic (With `$0` Re-Embedding)

While testing `104_secretsmanager_beginner` live in AWS Warrior V2, a crucial design leak stood out immediately in the prompt shown to students:

> *"Deploy a CloudFormation stack that creates the following resources... The execution role must be the IAM role ARN supplied through a CloudFormation template parameter named `LabRoleArn`."*

That phrasing confused CI automation with the student assignment. Internally, `aws-game-rule-builder` uses `setup.cfn.yaml`, `answer.cfn.yaml`, and `wrong_answer.cfn.yaml` as **automated build, calibration, and cleanup harnesses**, while `test_05_check.py` inspects the **live AWS resource state via `boto3`** regardless of how the student created it!

1. **Systemic Prompt + Static Gate Fixes**:
   - Updated Idea, Generator, Fixer, and Fairness Reviewer agents plus a 7th pinned baseline lesson in `task_lessons.py`: students may solve missions via **AWS Console, AWS CLI, SDK (`boto3`), CDK, Terraform, or CloudFormation**, and should reference existing `LabRole` / `LabInstanceProfile` directly.
   - Added `_CFN_IN_INSTRUCTION_RE` in [`aws_task_validator.py`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/agents/aws_task_validator.py) to reject CloudFormation-only wording (`cloudformation`, `cfn-lint`, `LabRoleArn`, `LabInstanceProfileName`, `LatestAmiId`, `Fn::Sub`) in `instruction.md` and reject `answer_stack_name` dependencies in `test_05_check.py` (bypassed only when a task directory explicitly names `cloudformation` or `cfn`).
2. **Surgical Migration & Why Memory/Embeddings Cost `$0`**:
   - Audited `task_ideas_memory.json` and `task_embeddings.json` across our existing generated tasks: `task_embeddings.json` hashes concept text generated by `format_concept_for_embedding()` (`agents/task_dedup.py` — title, domain, difficulty, and bulleted concept criteria), **not `instruction.md`**, and zero existing concepts required CloudFormation!
   - Rewriting all 12 affected `instruction.md` files (`2` in `aws-game-rule-sample`, `10` in `aws-game-rule-private/tests/game01/`) preserved every `{{variable}}`, resource name, and graded property verbatim while letting students use any tool—validated locally across all `13/13` tasks and uploaded to `sources/game01.zip` (`80,081` bytes) with **zero Bedrock re-embedding cost**.

---

## 5. Closing the Loop in AWS Warrior V2: Check-Fail Logs & Unmistakable Pass/Fail UX

Generating and grading AWS resources cleanly only helps students if **in-game feedback** is unmistakable when they defeat a monster—and if hands-on labs go beyond simple "create from empty" setups to mirror real **create**, **modify**, and **debug** workflows:

### Three Task Archetypes: `create`, `modify`, and `debug`

| Archetype | Sample Pack Mission | `setup.cfn.yaml` | `answer_mode` & Verification Flow |
| --- | --- | --- | --- |
| **`create`** | `001_sqs_queue_basic` | Empty (`Resources: {}`) | Student creates resource from scratch; `test_05_check.py` verifies live `boto3` state |
| **`modify`** | `002_sqs_fix_visibility_timeout` | Non-empty (SQS queue with `VisibilityTimeout: 10`) | `test_02_ready.py` confirms readiness; `"answer_mode": "update_setup"` calls `_update_stack()` in `aws_cfn_helper.py` to update `stack_name` in-place to `60` (CloudFormation's equivalent of Kubernetes `kubectl apply`); `wrong_answer.cfn.yaml` sets `30` |
| **`debug`** | `003_lambda_dynamodb_debug` | Non-empty (DynamoDB table + Lambda with `TABLE_NAME=wrong-table-name`) | `test_02_ready.py` waits for both resources; `"answer_mode": "update_setup"`; `test_04_challenge.py` invokes Lambda live; `test_05_check.py` reads DynamoDB with `ConsistentRead=True` |

- **Balanced Archetype Generation & Negative Challenge Proof**: `workflow/idea_generator.py` tracks `task_type` (`task_ideas_memory_rebuilder.py`) and enforces hard archetype balancing via `_compute_archetype_coverage()`, rejecting over-represented archetypes whenever `max - min >= 2`. In Account B verification, `pytest_runner.py` accepts a `test_04_challenge.py` failure as valid negative proof alongside `test_05_check.py`.
- **Python 3.14 Lambda Durable Grader (`src/StatefulGrader`)**: `setup` suspends via `context.wait()` between `10s–30s` polling intervals (`$0` compute while suspended), streams live CloudFormation events over `/ws`, forwards `LabInstanceProfileName` in `common/cfn_monitor.py`, enforces zip-slip safe extraction, uploads HTML `pytest` reports to S3 even on check failure, and rewinds a passed `challenge` phase (`_rewind_challenge_on_check_failure()` in `game_command_handler/app.py`) when `check` fails so retries re-trigger `test_04_challenge.py` without double-counting points while preserving the failed `check` `report_url` on NPC resume.
- **Live 3-Archetype Happy + Unhappy E2E Verification**: `test_live_sample_pack_three_archetypes_happy_and_unhappy_paths` in [`tests/test_live_ws_integration.py`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/StatefulGrader/tests/test_live_ws_integration.py) passed live against `CloudProjectMarkerCdkStateful` (`1 passed in 439.23s`), proving both unhappy-path failure (`TESTS_FAILED` + S3 `report_url` + retry) and happy-path completion (`COMPLETED` + marks saved + async cleanup) across `001`, `002`, and `003`.
- **Unambiguous Mission Feedback in `web-game/game-v2.html` (`v2/main.js`, `v2/style.css`)**:
  - **Check Failed**: Immediately re-opens the mission dialog with `#task-check-banner`, the exact `TESTS_FAILED` message, a safe `http(s)` **View Unit Test Error Log (S3 Report)** link, top-center `#mission-result-banner` (`NEEDS FIX ✕`), and red `.quest-card.state-failed` highlighting—while preserving `lastLogUrl` across page reloads.
  - **Mission Passed**: Opens a dedicated green **Mission Passed (`MISSION PASSED · MARKS SAVED`)** dialog with a **View My Marks** button (`/marks`) and S3 test report link, displays a 5-second top-center `#mission-result-banner` (`PASSED ✓`), and highlights `#quest-state` as `PASSED ✓` so students never wonder whether their mission passed or failed.

---

## 6. Freshly Verified Offline Coverage (10 December 2026)

| Repository / Component | Command | Passed | Notes |
| --- | --- | --- | --- |
| **`aws-game-rule-builder`** | `.venv/bin/pytest unit_tests -v` | **111 passed** (`0` failed) | Includes 3-archetype balancing (`create`/`modify`/`debug`), `_CFN_IN_INSTRUCTION_RE`, `VocLabPolicy1/2/3`, `TaskLessonsMemory` (`8` pinned), Attempt Ledger, `early_abort`, Fairness hash cache, and `$50` `BudgetExceededError` |
| **`aws-game-rule-sample`** | `pytest static_tests -v` | **9 passed** (`0` failed) | Offline schema, Jinja2, multi-region `cfn-lint`, AST, and portability across all 3 sample missions (`001`, `002`, `003`) |
| **Python 3.14 Stateful Grader** | `pytest tests -k "not live_ws and not test_live_sample" -v` | **34 passed** (`5` live WS tests deselected) | Durable CFN replay, `challenge -> check` retry rewind, `voc-cancel-cred`, fail-check S3 link persistence, stack suffix rotation (live 3-archetype Sample Pack happy+unhappy E2E separately verified `1 passed in 439.23s`) |
| **AWS Warrior V2 Frontend** | `node --test web-game/tests/v2.test.mjs` | **60 passed** (`0` failed) | Pass & fail `Game.prototype.grade` modal/banner/card-state flows + unsafe `javascript:` URL blocking |
| **React Marks & Playground App** | `cd web-app && CI=true npm test -- --watchAll=false` | **48 passed** (`0` failed) | 5 suites across Marks, Playground, Home, App, and AWS helpers |
| **AWS CDK Infrastructure** | `cd cdk && npm run check && npm test` | **9 passed** (`0` failed) | `tsc --noEmit` + CDK template & asset contracts |

*(Combined with [`Part 5`'s](PART5_STRANDS_LOOP_BUGS_AND_COST_LESSONS.md) `22` VoiceAgent + `127` VoicePractice tests, all **420 offline tests** across the ecosystem pass on 10 December 2026.)*

---

## 7. Related Repositories

| Repository | Visibility | Role |
| --- | --- | --- |
| [`aws-game-rule-builder`](https://github.com/wongcyrus/aws-game-rule-builder) | Public | Strands Python multi-agent workflow generating and dual-account verifying 12-file hands-on AWS missions with OTLP tracing, Price List costing, and `TaskLessonsMemory` |
| [`ADR: Strands Harness SDK vs. strands-harness`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/docs/ADR_STRANDS_HARNESS_VS_SDK.md) | Public | Design decision for using `strands.Agent` + `ContextOffloader` directly in Python |
| [`aws-game-rule-sample`](https://github.com/wongcyrus/aws-game-rule-sample) | Public | Self-contained 12-file tool-agnostic sample pack (`conftest.py`, `helper/aws_cfn_helper.py`, `static_tests/`, `tests/sample/`) bundled into `sources/sample.zip` by CDK |
| [`The-Legend-of-AWS-Warrior`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior) | Public | 3D Action RPG frontend (`game-v2.html`), Python 3.14 Durable Stateful Grader (`src/StatefulGrader`), .NET 8 stateless grader, and AWS CDK infrastructure |
| `aws-game-rule-private` | Private | Private assignment missions (`tests/game01/`), `task_ideas_memory.json`, `task_embeddings.json`, and `task_lessons.json` uploaded via `upload_game_source.py` |
| [**Part 5 — Hardening the Strands JS Question Generator**](PART5_STRANDS_LOOP_BUGS_AND_COST_LESSONS.md) | Public | Separate blog post covering the Node.js / Strands JS oral interview question generator (`src/VoiceAgent`, `src/VoicePractice`) |
