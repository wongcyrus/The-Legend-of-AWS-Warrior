> **Series:** Part 9 of 10 in **[The Legend of AWS Warrior V2](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/tree/main/docs/blog)** — following [Part 8 (Zero-PII Amazon Cognito Auth, Passkeys & Teacher Admin Portal)](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/docs/blog/PART8_ZERO_PII_AUTH_PASSKEYS_AND_TEACHER_ADMIN.md).

**By Cyrus Wong**
*AWS AI Hero | AWS AI User Group Hong Kong Leader | Programme Leader of Higher Diploma in Cloud and Data Centre Administration (IT114115), Hong Kong Institute of Information Technology (HKIIT)*

> **Summary:** Go inside **[`aws-game-rule-builder`](https://github.com/wongcyrus/aws-game-rule-builder)** — our offline **Strands Python** multi-agent pipeline that autonomously designs, writes, validates, and 3-mode live-verifies stateful CloudFormation AWS missions across all three archetypes (`create`, `modify`, and `debug`). Combining **4-Loop Engineering**, **Portable Hybrid Strands `AgentSkills`** (`aws-game-cfn`, `aws-game-vpc`, plus 9 curated official AWS skills), **zero-vector-DB Amazon Titan Embed V2 deduplication**, and migrating `generator`, `reviewer`, and `fixer` onto **Amazon Ergo 1.0 (`global.amazon.ergo-1.0`)** cut live passing mission cost by **81.8%** (`$1.49` → **`$0.272/task`**, **`-84.0%`** below our Skills baseline), lifted **zero-shot pass rates from `10.4%` to `75.0%`** with **`90.7%` implicit prompt-cache hits**, and passed **`183/183` offline unit tests** plus **`5/5` live Account B runs** with zero leftover stacks.

![Autonomous AWS Mission Builder with Strands Python, AgentSkills and Amazon Ergo 1.0 — Part 9 Cover](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/aws_warrior_v2_blog_part9_cover.jpg)

---

## 1. Automating Hands-On AWS Labs: Two Accounts, Four Repos & The 13-File Format

Spoken oral exams (Parts 1–4) test whether students can *explain* an AWS architecture. Hands-on **AWS Warrior missions** (Parts 5–6) test whether they can *build, reconfigure, and debug* live AWS resources inside their own AWS Academy Learner Lab or AWS Free Plan account.

Hand-authoring a single realistic AWS lab grader takes hours: writing a fair student brief without spoilers, provisioning randomized per-student prerequisite infrastructure without name collisions, injecting live challenge traffic, grading real `boto3` state without hardcoding account IDs or regions, tearing down every stack cleanly, and proving the grader rejects empty accounts and near-miss mistakes.

To automate mission creation safely without leaking answers on GitHub or exposing student accounts to an LLM, we separate the supply chain across **four repositories** and **two isolated `boto3.Session` AWS accounts**:

1. **Account A — Builder / AI Account (`STRANDS_AWS_*`):** Runs Amazon Bedrock models (`Nova 2 Lite`, `global.amazon.ergo-1.0`, `Titan Embed V2`), live AWS Price List lookups, Cost Explorer billing reconciliation, and Jaeger v2 OpenTelemetry tracing.
2. **Account B — Verification Account (`awsTestConfig.json`):** An isolated 4-hour AWS Academy Learner Lab session used strictly for live CloudFormation deployment, 3-mode verification, and `aws-game-*` teardown. Account B's account ID, region, and `LabRole` ARN are **never passed into LLM prompts**.

| Repository | Visibility | Responsibility |
| - | - | - |
| [`aws-game-rule-builder`](https://github.com/wongcyrus/aws-game-rule-builder) | Public | Offline Strands Python multi-agent pipeline (`agents/`, `workflow/`), Learner Lab policy gates, `$0` validators, `TaskLessonsMemory`, and `--max-cost-usd` guardrails |
| [`aws-game-rule-sample`](https://github.com/wongcyrus/aws-game-rule-sample) | Public | 3 public reference missions (`001` create, `002` modify, `003` debug), portable `conftest.py`, `helper/aws_cfn_helper.py` (`update_setup`), and `48` offline `static_tests/` bundled into `sources/sample.zip` at CDK deploy time |
| `aws-game-rule-private` | Private | Generated private classroom packs (`tests/game01/`), `task_ideas_memory.json`, `task_embeddings.json`, and `task_lessons.json`, uploaded to S3 `GameSourceBucket` via `upload_game_source.py` |
| [`The-Legend-of-AWS-Warrior`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior) | Public | AWS CDK stack, Python 3.14 Durable WebSocket Stateful Grader (`src/StatefulGrader`), and 3D RPG mission UI (`web-game/game-v2.html`) |

![Autonomous AWS Game Rule Generation and Dual-Account Verification Architecture](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/aws_warrior_v2_part6_aws_rule_builder_architecture.jpg)

### Inside a Real 13-File Stateful Mission (`003_lambda_dynamodb_debug`)

Rather than storing abstract JSON quizzes, every generated mission is a self-contained, random-order-safe Python + CloudFormation package (exemplified by public [`003_lambda_dynamodb_debug`](https://github.com/wongcyrus/aws-game-rule-sample/tree/main/tests/sample/003_lambda_dynamodb_debug)):

```text
003_lambda_dynamodb_debug/
├── __init__.py
├── session.json             # Per-student randomized variables & archetype metadata
├── challenge.md             # Mandatory Challenge Mode brief (100% marks, zero fix spoilers)
├── instruction.md           # Console-only 3-section Detailed Guide (-50% marks on demand)
├── concept.md               # Educational AWS notes (no unresolved {{var}} leaks)
├── metadata.json            # Complexity `marks` (20/40/60) + live 3-mode JUnit wait estimates
├── setup.cfn.yaml           # Broken prerequisite resources deployed on NPC talk (Turn 1)
├── answer.cfn.yaml          # Internal calibration solution (never shown to students)
├── wrong_answer.cfn.yaml    # Mandatory near-miss trap proving test_05_check.py isn't weak
├── test_01_setup.py         # Deploys setup.cfn.yaml
├── test_02_ready.py         # Polls CFN + boto3 waiters until resources are ACTIVE
├── test_03_answer.py        # Deploys answer.cfn.yaml (always SKIPPED for live students)
├── test_04_challenge.py     # Optional live workload trigger (e.g., invokes fixed Lambda)
├── test_05_check.py         # Grades real boto3 state/output (e.g., DynamoDB ConsistentRead)
└── test_06_cleanup.py       # Strict 3-stage CFN-first teardown
```

Four non-negotiable engineering contracts protect every mission in classroom runs:

1. **Dual-Entropy Per-Task Randomization (`session.json`):** Every physical resource name and custom CloudWatch namespace must combine **both** `{{random_name()}}` and numeric entropy (`{{random_number(...)}}`), preventing birthday collisions across random-order runs and dodging AWS deletion cooldowns (such as SQS's 60-second queue recreation window or Secrets Manager's 7–30 day pending deletion window). Hardcoded physical resource names (checked across `29` CFN properties), cross-task references, `Fn::ImportValue`, and bogus randomized IAM keys (`iam_role_name`) are rejected statically at `$0`.
2. **Two-Tier Tool-Agnostic Briefs (`challenge.md` vs. `instruction.md`):** Students can solve via AWS Console, CLI, SDK, CDK, or Terraform — CloudFormation is purely an internal CI/setup harness, and `_CFN_IN_INSTRUCTION_RE` blocks CloudFormation or `LabRoleArn` leaks in student briefs. **`challenge.md`** (default, `100%` marks) states target `{{variables}}` and observable success criteria with zero fix spoilers; **`instruction.md`** (voluntary `-50%` Detailed Guide) strictly follows a **Console-only 3-section layout** (`## Diagnosis`, `## Step-by-Step Guide (AWS Management Console)`, `## Verify Before Submitting`) with **zero copy-paste `aws <service> ...` CLI commands**.
3. **Strict 3-Stage CFN-First Cleanup (`test_06_cleanup.py`):**
   - *Stage 1 (Pre-Stack):* Clear **only** non-CFN data or active executions that block stack deletion (S3 object versions, ECR images, active Step Functions/Glue runs, Secrets Manager rotation cancellation). An AST validator (`_find_pre_stack_cfn_resource_deletions()`) blocks `24` CloudFormation-managed delete APIs before `delete_task_stacks(json_input)`.
   - *Stage 2 (Primary Stack Teardown):* Call `delete_task_stacks(json_input)` first, detaching student-added external dependencies only inside a `DELETE_FAILED` fallback retry.
   - *Stage 3 (Post-Stack Unmanaged Side Effects):* Clean up auto-created `/aws/lambda/*` log groups, call `ForceDeleteWithoutRecovery=True` on pending Secrets Manager secrets, and on empty-setup `create` tasks idempotently delete student-created resources via `boto3` (ignoring `NotFound`).
4. **Encoded AWS Academy Policy Gates (`agents/academy_policy.py`):** Statically enforces `VocLabPolicy1/2/3` (regions restricted to `us-east-1` / `us-west-2`, zero IAM role/policy creation — must use pre-existing `LabRole` / `LabInstanceProfile`, blocking CodeBuild, S3 Object Lock, spot/oversized EC2/RDS, EBS `>100 GB`, and ASG `>4`).

---

## 2. Three Stateful Archetypes, 3-Mode Verification & Gate 1 `metadata.json`

Early generated missions all had empty `setup.cfn.yaml` templates (`Resources: {}`), limiting every lab to *"create resource X from scratch."* Because a second CloudFormation `create_stack` cannot modify resources already owned by `setup.cfn.yaml`, we introduced **`"answer_mode": "update_setup"`** (`_update_stack()` in [`helper/aws_cfn_helper.py`](https://github.com/wongcyrus/aws-game-rule-sample/blob/main/helper/aws_cfn_helper.py)) — CloudFormation's equivalent of `kubectl apply`, updating `stack_name` in-place while tolerating `"No updates are to be performed"`.

| Archetype | Public Sample Mission | `setup.cfn.yaml` | `answer_mode` | Verification Flow |
| - | - | - | - | - |
| **`create`** | [`001_sqs_queue_basic`](https://github.com/wongcyrus/aws-game-rule-sample/tree/main/tests/sample/001_sqs_queue_basic) | Empty (`Resources: {}`) | Default (separate `answer_stack_name`) | Student builds resource from scratch → `test_05_check.py` verifies live `boto3` properties |
| **`modify`** | [`002_sqs_fix_visibility_timeout`](https://github.com/wongcyrus/aws-game-rule-sample/tree/main/tests/sample/002_sqs_fix_visibility_timeout) | Pre-creates SQS queue (`VisibilityTimeout: 10`) | `"update_setup"` (`answer` sets `60`; `wrong_answer` sets `30`) | `test_02_ready.py` confirms queue → student updates property in-place → `test_05_check.py` asserts `60` |
| **`debug`** | [`003_lambda_dynamodb_debug`](https://github.com/wongcyrus/aws-game-rule-sample/tree/main/tests/sample/003_lambda_dynamodb_debug) | Pre-creates DynamoDB + Lambda (`TABLE_NAME=wrong-table-name`) | `"update_setup"` (`answer` sets `'{{table_name}}'`; `wrong_answer` sets `still-wrong-table`) | `test_02_ready.py` waits → student fixes integration → `test_04_challenge.py` invokes Lambda → `test_05_check.py` reads DynamoDB (`ConsistentRead=True`) |

### Mandatory 3-Mode Live Verification & Measured `metadata.json` Gates

Before any generated mission is accepted into `aws-game-rule-private/tests/game01/`, `workflow/runner.py` executes **three isolated live pytest runs** against Account B with `--junitxml` and per-task/per-phase `AWS_GAME_SESSION_SEED`:

| Verification Mode | Flag / Template | Required Outcome | Bug Class Caught & Measured Telemetry |
| - | - | - | - |
| **1. Positive Proof (`full_answer`)** | `answer.cfn.yaml` | `test_01`–`test_06` all **PASS** | Broken CFN, missing permissions, waiter races, assertion typos; records measured `setup_seconds_estimate`, `check_seconds_estimate`, and `cleanup_seconds_estimate` |
| **2. Unfixed Proof (`skip_answer`)** | `SKIP_ANSWER_TESTS=True` | `test_03` **SKIPPED**, `test_04` or `test_05` **FAILED**, `test_06` **PASSED** | Vacuous tests that pass on empty/unfixed accounts, or non-idempotent cleanups that crash on missing resources; records measured `check_fail_seconds_estimate` |
| **3. Near-Miss Trap (`wrong_answer`)** | `ANSWER_TEMPLATE_FILE=wrong_answer.cfn.yaml` | `test_03` **PASSED**, `test_04` or `test_05` **FAILED**, `test_06` **PASSED** | Weak graders that only check whether a resource exists instead of verifying exact configuration or runtime behavior |

After all three modes succeed, `workflow/runner.py` extracts live timings (`live_pytest_junit` provenance), clean titles (falling back to `challenge.md` H1 whenever `instruction.md` opens with `## Diagnosis`), and even check-only complexity `marks >= 2` (`beginner=20`, `intermediate=40`, `advanced=60`) into `metadata.json`, enforcing **Gate 1 (`validate_task_metadata_file(require_measured=True)`)** before accepting the mission and **Gate 2 (`upload_game_source.py` + CDK `validateRulePackMetadata`)** at deployment time.

![Offline-to-Online Rule Pack Supply Chain](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/aws_warrior_v2_part7_rule_pack_supply_chain_diagram.jpg)

---

## 3. 4-Loop Engineering, Portable Hybrid `AgentSkills` & Zero-Vector-DB Dedup

Prompt engineering tells a single LLM call what you want. **Loop engineering** wraps specialized models inside deterministic `$0` verification gates, bounded retry feedback, and crash-atomic cross-run memory so the pipeline converges on real AWS correctness at predictable cost. As documented in [`ADR_STRANDS_HARNESS_VS_SDK.md`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/docs/ADR_STRANDS_HARNESS_VS_SDK.md), we build directly on **`strands.Agent` + `ContextOffloader` + `HookProvider`** so we can orchestrate four separate Bedrock model configurations, SHA-256 Fairness Review caching, 3-mode Account B pytest runs, and atomic memory persistence outside a single chat loop.

![Four Nested Engineering Loops — Autonomous AWS Rule Builder](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/aws_warrior_v2_part8_multi_level_loop_flow_diagram.jpg)

| Loop | Model & Deterministic Gate | Concrete Problem It Solves |
| - | - | - |
| **Loop 1: Idea, Direction & Archetype Balancing** | `us.amazon.nova-2-lite-v1:0` + `amazon.titan-embed-text-v2:0` (`512`-dim normalized cosine `>= 0.70` + Jaccard `>= 0.65` + exact title) + `_compute_archetype_coverage()` (`max - min < 2`) + fail-closed `check_direction_alignment()` (`--direction`/`--services`/`--task-type`) | Prevents repetitive S3 tasks, balances `create`/`modify`/`debug` across 18 AWS Academy services, steers packs tightly to instructor syllabus topics (`vpc,subnet,nacl,route-table`) with AWS synonym matching, and rejects duplicates or off-topic proposals before spending Generator tokens. |
| **Loop 2: Inner `$0` Self-Check** | `global.amazon.ergo-1.0` Generator + `@tool validate_cfn_local` & `@tool validate_task_local` (`cfn-lint`, `VocLabPolicy1/2/3`, `_validate_init_py`, 29 hardcoded CFN names, 24 pre-stack deletes, offline `botocore` exception/paginator checks, Jinja2 `StrictUndefined`, VPC/NACL/ENI guards) + `LoggingToolHooks` (`HookProvider`) | Catches 90%+ of syntax, placeholder, portability, hallucinated `botocore` exception, and Academy policy errors locally at **`$0`** before deploying anything to Account B or waking the Fixer. |
| **Loop 3: Outer Live Verification & Fault-Isolated Fixer** | Read-only `global.amazon.ergo-1.0` Fairness Reviewer (`TaskFairnessReview` Pydantic `@model_validator`, SHA-256 cached) + 3-mode Account B pytest + Gate 1 `metadata.json` + `global.amazon.ergo-1.0` Fixer (`clear_history=True`, Attempt Ledger, 2-cycle `early_abort`, `--max-cost-usd` cap) | Proves student solvability via AWS Console without undocumented assertions, verifies real AWS runtime behavior across all 3 modes, skips redundant Fairness Reviews when core files didn't change, and aborts stuck loops after 2 identical failures. |
| **Loop 4: Cross-Run Pitfall Distillation** | **`$0` Python `TaskLessonsMemory`** (`agents/task_lessons.py`) persisted atomically (`NamedTemporaryFile` → `fsync` → `os.replace`) in `task_lessons.json` (`8` pinned baseline rules + up to `7` distilled failure rules) | Feeds yesterday's real live failure patterns directly into tomorrow's Generator first-pass instincts — driving clean missions straight to zero-shot passes (`0` Fixer calls). |

### Zero-Vector-DB Semantic Deduplication (`amazon.titan-embed-text-v2:0`)

Instead of provisioning an idle OpenSearch Serverless or pgvector database to deduplicate curriculum tasks, [`agents/task_dedup.py`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/agents/task_dedup.py) calls `bedrock-runtime:InvokeModel` with `amazon.titan-embed-text-v2:0` (`dimensions=512`, `normalize=True`) and caches SHA-256 vectors in a `<200 KB` crash-atomic `task_embeddings.json` file. Cosine similarity runs in microseconds in pure Python with **`$0.00/month` idle database cost**, falling back gracefully to lexical Jaccard (`>= 0.65`) if embedding calls ever throttle.

### Portable Hybrid Strands `AgentSkills` (`agents/skill_loader.py`)

Stuffing every CloudFormation, AWS Academy VPC, and `boto3` pagination rule into every system prompt bloats input tokens on every turn. Instead, both Generator and Fixer attach Strands' native **`strands.vended_plugins.skills.AgentSkills`** plugin via [`agents/skill_loader.py`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/agents/skill_loader.py) using **3-stage progressive disclosure** alongside Streamable HTTP **AWS Knowledge MCP** (`https://knowledge-mcp.global.api.aws`) wrapped in `ContextOffloader(InMemoryStorage(), max_result_tokens=2500, preview_tokens=1000)`:

1. **Compact Index (`<available_skills>`):** Baseline system prompts carry only skill names and one-line triggers.
2. **On-Demand Playbook (`skills("<name>")`):** Agents load `SKILL.md` only when a mission touches that domain — combining repo-local **`aws-game-cfn`** and **`aws-game-vpc`** with **9 curated official AWS skills** (`aws-sdk-python-usage`, `aws-serverless`, `aws-storage`, `aws-messaging-and-streaming`, `aws-database`, `aws-compute`, `aws-observability`, `aws-auth`, `aws-security`) synced cleanly on any machine via stdlib-only `python scripts/sync_aws_skills.py` into `<repo>/.aws-skills/`.
3. **Traversal-Safe Deep References (`read_skill_reference()`):** Sub-documents under `references/*.md` load lazily with `Path.resolve()` + `is_relative_to()` sandboxing and a `32,000`-char cap. Two official skills — **`aws-cloudformation`** (which mandates `DeletionPolicy: Retain` and blocks broken fixtures) and **`aws-networking`** (which explicitly scopes out VPC subnets, route tables, NACLs, and security groups) — stay in `EXCLUDED_OFFICIAL_AWS_SKILLS` so game-rule precedence never clashes with generic production templates.

```mermaid
flowchart TD
    L1["Loop 1: Idea Agent (Nova 2 Lite) + Direction Gate + Titan V2 Dedup"] --> L2["Loop 2: Generator (global.amazon.ergo-1.0, max_tokens=32768) + AgentSkills + AWS Knowledge MCP"]
    L2 --> V0{"$0 Local Validators (cfn-lint, VocLabPolicy, AST, init.py, research cap)"}
    V0 -->|Errors| L2
    V0 -->|Pass| Rev["Loop 3a: Read-Only Fairness Reviewer (global.amazon.ergo-1.0, SHA-256 cached)"]
    Rev -->|Fairness Fail| Fix["Loop 3b: Fault-Isolated Fixer (global.amazon.ergo-1.0, Attempt Ledger, 2-cycle early_abort)"]
    Rev -->|Pass| Pytest["3-Mode Live Account B Pytest (full_answer, skip_answer, wrong_answer)"]
    Pytest -->|Any Mode Fail| Fix
    Fix --> V0
    Pytest -->|All 3 Pass| Gate1["Gate 1: Measured metadata.json (JUnit timings + marks) + Loop 4 TaskLessonsMemory"]
    Gate1 --> Pack["Save to aws-game-rule-private -> Gate 2 upload_game_source.py -> S3 GameSourceBucket"]
```

---

## 4. Migrating to Amazon Ergo 1.0 (`global.amazon.ergo-1.0`): `-81.8%` Cost & `75%` Zero-Shot Passes

Before December 2026, our heterogeneous Bedrock routing paired `us.amazon.nova-2-lite-v1:0` (`idea`), `qwen.qwen3-coder-next` (`generator`, `$0.50/$1.20` per 1M, **no prompt caching**), and `us.moonshotai.kimi-k3` (`reviewer` & `fixer`, `$3.30/$16.50` per 1M). Across `48` post-fix tasks (`$1.49/task` avg; `$1.70/task` across `32` tasks with `AgentSkills`), one empirical cost law dominated the entire bill: **Kimi K3 Fixer's `13.75×` output escalation tax consumed `57.7%` of total spend**, while Qwen3 Coder Next achieved only a **`10.4%` (`5/48`) zero-shot pass rate**.

When **Amazon Ergo 1.0** (`1.1T` total / `55B` active MoE reasoning model, `1M` context, `128K` output cap, `>400 tok/s` on AWS Trainium3) became active in `us-east-1`, its global cross-region profile **`global.amazon.ergo-1.0`** (`$1.00` input / `$3.00` output / **`$0.03` cache read [97% off]** / `$1.25` 30m cache write per 1M — `10%` cheaper across every bucket than `us.amazon.ergo-1.0`) attacked both bottlenecks simultaneously:

- **Unified High-Reasoning Authoring & Fixing:** Switching `generator`, `reviewer`, and `fixer` in [`agents/config.py`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/agents/config.py) to `global.amazon.ergo-1.0` (`max_tokens=32768`, `temperature` omitted automatically via `_model_supports_temperature()`) cut Fixer output cost **`5.5×`** (`$16.50` → `$3.00/1M`) while upgrading Generator to frontier-class SWE reasoning (*DeepSWE* `74.2%`).
- **Implicit `90.5%–90.7%` Multi-Turn Prompt Caching:** Omitting explicit `cache_tools` and Anthropic `cacheConfig` (which trigger `ValidationException` on Ergo — detailed in Part 10) unlocked Ergo's automatic prefix caching at **`$0.03/1M`** across long 30+ cycle Generator and Fixer tool loops!
- **Retained Specialist Lightweight Roles:** `idea` stayed on `us.amazon.nova-2-lite-v1:0` (`$0.33/$2.75` per 1M, fast non-reasoning structured output) and `embedding` stayed on `amazon.titan-embed-text-v2:0` (now live-priced via `usage_tracker`).

### Verified Before vs. After Live Account B Benchmark

| Metric | Before (`Nova` + `Qwen3 Coder Next` + `Kimi K3`) | After (`Nova` + `global.amazon.ergo-1.0`) | Delta |
| - | - | - | - |
| **Generator / Reviewer / Fixer** | `qwen3-coder-next` / `kimi-k3` / `kimi-k3` | `global.amazon.ergo-1.0` (all 3, `max_tokens=32768`) | Unified 1st-party Amazon model |
| **Avg Cost / Passing Task** | `$1.49` *(48 post-fix tasks)* / `$1.70` *(32 w/ Skills)* | **`$0.272`** *(5 live Account B verified tasks)* | **`-81.8%`** / **`-84.0%`** |
| **Zero-Shot Pass Rate (`0` Fixer calls)** | `10.4%` *(5 / 48 tasks)* | **`75.0%`** *(3 / 4 post-fix batch tasks)* | **`+64.6 pts`** |
| **Multi-Turn Cache Hit Rate** | `0%` on Generator (`Qwen3`), `≈90%` on Fixer (`Kimi`) | **`90.7%` Generator** / **`90.5%` Fixer** *(implicit)* | `$0.03/1M` cache reads |
| **Live Account B 3-Mode Verification** | 3-mode pytest + Gate 1 `metadata.json` | **`5 / 5` tasks passed all 3 modes + Gate 1, `0` leftover stacks** | `$2.61` total live spend (incl. retries/canary) |

### Full 5-Task Live Account B Breakdown (`global.amazon.ergo-1.0`, Strict Live Pricing API)

| Task ID | 3-Mode Pytest + Gate 1 | Fixer Retries | Ergo Cache Hit % | Output Tokens | Total USD |
| - | - | - | - | - | - |
| `236_sqs_delay_beginner` *(canary)* | **PASS** | `2` *(pre-fix)* | `85.8%` (`562K` cr) | `20,757` | **`$0.1976`** |
| `242_ecr_image_scanning_debug_beginner` | **PASS** | `1` | `90.2%` (`1.24M` cr) | `74,376` | **`$0.4575`** |
| `245_secretsmanager_rotation_debug_beginner` | **PASS (Zero-Shot)** | **`0`** | **`92.1%`** (`837K` cr) | `45,225` | **`$0.2671`** |
| `248_sns_filter_policy_beginner` | **PASS (Zero-Shot)** | **`0`** | `86.3%` (`447K` cr) | `40,600` | **`$0.2363`** |
| `251_rds_parameter_group_beginner` | **PASS (Zero-Shot)** | **`0`** | **`91.5%`** (`721K` cr) | `30,448` | **`$0.2010`** |

Per-role spend across all Project 2 live Ergo runs (`$2.6094` total, including initial `16384`-token probes and pre-fix stops): `generator` **`$1.3852`** (`4.73M` cache reads at `90.7%`), `fixer` **`$0.5536`** (`2.19M` cache reads at `90.5%`), `idea` (`Nova 2 Lite`) **`$0.3813`**, `reviewer` **`$0.2892`**, and live-priced `embedder` (`Titan Embed V2`) **`<$0.0001`**.

---

## 5. Four Live Ergo 1.0 Hardening Fixes + Foundational Production Battle Scars

Running live `$5` Account B validation batches with a strict *"stop immediately on anything unusual"* rule exposed **4 Ergo-era production edge cases** that offline unit tests missed — every one now fixed, regression-tested, and verified live:

1. **Bare `PLACEHOLDER` in `__init__.py` Crashing Pytest Collection (`_validate_init_py()`):** On the canary run, Ergo wrote a literal `PLACEHOLDER` identifier inside `__init__.py`. That passed `ast.parse()` locally (`validate_task_local`), then crashed pytest collection with `NameError: name 'PLACEHOLDER' is not defined`. **Fix:** Added `_validate_init_py()` in [`agents/aws_task_validator.py`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/agents/aws_task_validator.py) requiring `__init__.py` to stay empty or comments/docstrings/assignments only, paired with a Generator prompt rule.
2. **Parallel Read Bursts Exhausting Tool Budget Before Writing Files (`18`/`16` Pre-Write Research Cap + `75`/`60` Tool Caps):** Ergo loves issuing parallel AWS Knowledge MCP and skill reads — burning `45/40` tool calls reading documentation before writing a single mission file. **Fix:** Added a pre-write research cap in [`agents/logging_middleware.py`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/agents/logging_middleware.py) (`18` calls for Generator, `16` for Fixer before the first `write_file`) and raised `max_tool_calls` to `75` (Generator) / `60` (Fixer) so thorough research never starves file creation.
3. **Unfeasible ACM / API Gateway Custom Domains + Cross-Iteration Service Rotation:** Without explicit domain bans, `idea_agent` proposed API Gateway Custom Domain + ACM certificate labs that cannot pass DNS validation inside an isolated AWS Academy Learner Lab. **Fix:** Statically banned `AWS::CertificateManager::Certificate`, `AWS::ApiGateway::DomainName`, and `AWS::ApiGatewayV2::DomainName` in `academy_policy.py` and added cross-iteration service rotation — immediately unlocking **3 consecutive zero-shot passes** (`245`, `248`, `251`).
4. **`idea_agent` Retry Hook Carry-Over, `STRANDS_IDEA_TEMPERATURE=0.5` & Ergo `max_tokens=32768`:** On duplicate-idea retries, unreset `idea_agent` conversation history and `[TOOL GUARD]` hook state caused `StructuredOutputException`; meanwhile, two complex Ergo builds hit `MaxTokensReachedException` at `16,384` tokens because Ergo's always-on reasoning tokens share the output budget with structured files. **Fix:** Added `_reset_idea_agent_between_attempts()` with per-attempt service rotation in [`workflow/idea_generator.py`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/workflow/idea_generator.py), bumped `STRANDS_IDEA_TEMPERATURE=0.5`, and raised default Ergo `max_tokens` to **`32,768`** (well below Ergo's `128K` cap).

### Five Foundational Production Guardrails Behind Every Run

Those 4 Ergo fixes build directly on 5 earlier live-run battle scars baked permanently into `aws-game-rule-builder`:

| Foundational Guardrail | Bug Caught Live | Permanent Fix |
| - | - | - |
| **`_reset_agent_hooks(clear_history=True)` + Delta Telemetry** | Reused `Agent.messages` & `accumulated_usage` inflated per-task tracked cost linearly across sweeps (reconciled forensically in Part 10). | Clear `agent.messages` and `EventLoopMetrics()` before every phase invocation and read `latest_agent_invocation` deltas only. |
| **Silent `voc-cancel-cred` Session Expiry Detection** | Expired 4-hour AWS Academy sessions returned `AccessDenied` citing `policy/voc-cancel-cred` instead of `ExpiredToken`, tricking Fixer into burning retries. | Both `aws-game-rule-builder` and `StatefulGrader` classify `policy/voc-cancel-cred` immediately as `SessionExpiredError`. |
| **JUnit-Authoritative `[ \t]+` Skip/Wrong-Answer Parsing** | Python `\s+` in raw pytest stdout regexes matched across newlines (`FAILED\n...test_06_cleanup.py PASSED`), falsely rejecting passing `skip_answer` runs. | Replaced `\s+` with horizontal `[ \t]+` and made valid `--junitxml` authoritative. |
| **`BeforeModelCallEvent` Stubborn-Tool Guard** | Cancelling a repeated tool in `BeforeToolCallEvent` still let a stubborn model re-request the same blocked tool in a loop. | Added a `BeforeModelCallEvent` guard (`_consecutive_blocked` + `_budget_exhausted`) that ends runaway turns cleanly. |
| **Kinesis EventSourceMapping 68.5s Cold-Start Polling** | `get_event_source_mapping()` reported `State='Enabled'` immediately after `update_stack`, yet Lambda's managed shard poller took `68.5s` to cold-start. | Fail fast on non-transitional `Disabled` states (`0.68s`) while widening active stream polling to `120s`. |

---

## 6. Running the Builder, Zero-AWS-Free-Tier Economics & Verification

<SimpleTabs>

<SimpleTab name="Autonomous Balanced Batch (Ergo 1.0)">

```bash
# Strict fail-fast live AWS Price List API + global.amazon.ergo-1.0 + 3-mode Account B pytest
.venv/bin/python workflow.py \
  --iterations 8 \
  --max-retries 3 \
  --max-cost-usd 5 \
  --stop-file .workflow-stop
```

</SimpleTab>

<SimpleTab name="Instructor-Directed VPC Syllabus Batch">

```bash
# Steer generation toward specific course topics with fail-closed on-topic gating
.venv/bin/python workflow.py \
  --iterations 6 \
  --max-cost-usd 5 \
  --direction "AWS VPC networking labs: public/private subnets, route tables, and stateless NACL rules" \
  --services vpc,subnet,nacl,route-table \
  --task-type debug
```

</SimpleTab>

<SimpleTab name="Sync Official Skills & Offline Tests">

```bash
# One-command stdlib-only sync of the 9 curated official AWS skills into .aws-skills/
.venv/bin/python scripts/sync_aws_skills.py

# Run all 183 offline unit tests (0 AWS calls required)
.venv/bin/pytest unit_tests -v
```

</SimpleTab>

</SimpleTabs>

### Zero-AWS-Free-Tier Cost Summary (`us-east-1`, Offline Batch Pipeline)

Because `aws-game-rule-builder` runs strictly as a developer-triggered offline batch pipeline (never deployed as a 24/7 idle server), fixed idle cost is **`$0.00/month`** assuming **zero AWS Free Tier**:

| Offline Generation Workload (`us-east-1`, Zero Free Tier) | Fixed Idle Cost | Before (`Nova` + `Qwen3` + `Kimi K3`) | After (`Nova` + `global.amazon.ergo-1.0`) | Savings |
| - | - | - | - | - |
| **1 Verified Stateful AWS Mission** *(incl. 3-mode Account B pytest + Gate 1)* | `$0.00 / mo` | `$1.49` *(`$1.70` w/ Skills)* | **`$0.272`** *(5 live Account B passes)* | **`-81.8%` to `-84.0%`** |
| **10-Mission Weekly Lab Module** | `$0.00 / mo` | `≈$14.90–$17.00` | **`≈$2.72`** *(budget reserve `$4–$5`)* | **`≈$12–$14` saved** |
| **50-Mission Full Semester Course Pack** | `$0.00 / mo` | `≈$74.50–$85.00` | **`≈$13.60`** *(budget reserve `$20–$25`)* | **`≈$61–$71` saved** |
| **Semantic Dedup Embeddings (`Titan Embed V2`)** | `$0.00 / mo` | `<$0.01` | **`<$0.01`** *(`$0/mo` local JSON cache)* | Zero vector DB cost |

### Verification Summary

| Suite / Check | Command | Verified Result |
| - | - | - |
| **`aws-game-rule-builder` Unit Suite** | `.venv/bin/pytest unit_tests -v` | **`183 / 183` passed** (Ergo `global.amazon.ergo-1.0` config, `max_tokens=32768`, `temperature` omission, strict live Pricing API, Titan V2 pricing, `_validate_init_py`, `18`/`16` pre-write research cap, ACM ban, service rotation, `AgentSkills`, `VocLabPolicy`, JUnit-authoritative 3-mode parser, Gate 1 `metadata.json`, `$50` `BudgetExceededError`) |
| **`aws-game-rule-sample` Static Suite** | `pytest static_tests -v` | **`48 / 48` passed** (`001` create, `002` modify, `003` debug — schema, `cfn-lint`, Console-only `instruction.md`, mandatory `challenge.md`, `marks: 20`, measured `metadata.json`) |
| **Live Account B Ergo 1.0 Validation** | `workflow.py --max-cost-usd 5` | **`5 / 5` tasks passed** all 3 live pytest modes + Gate 1 (`$0.272/task` avg, `75%` zero-shot post-fix, `90.7%` Gen cache hit, `$2.61` total spend, **`0` leftover Account B stacks**) |

---

### Series Navigation

- **Previous:** [Part 8 — Zero-PII Amazon Cognito Auth, Passkeys, Optional SES Email OTP & Teacher Admin Portal](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/docs/blog/PART8_ZERO_PII_AUTH_PASSKEYS_AND_TEACHER_ADMIN.md)
- **Next:** [Part 10 — Fail-Fast Cost Engineering, Amazon Ergo 1.0 Caching Traps & Voice Q&A Quality Guardrails](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/docs/blog/PART10_FAILFAST_COST_ENGINEERING_AND_VOICE_QA_ERGO.md)
- **Full Series Index:** [The Legend of AWS Warrior V2 — 10-Part Technical Blog Series](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/tree/main/docs/blog)
- **Mission Builder Repo:** [`wongcyrus/aws-game-rule-builder`](https://github.com/wongcyrus/aws-game-rule-builder) | **Public Sample Pack:** [`wongcyrus/aws-game-rule-sample`](https://github.com/wongcyrus/aws-game-rule-sample)
