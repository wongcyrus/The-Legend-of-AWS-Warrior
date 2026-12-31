> **Series:** Part 9 of 12 in **[The Legend of AWS Warrior](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/tree/main/docs/blog)** ([Read live on AWS Builder Center](https://builder.aws.com/content/3NdZievHY5FQjCcmxFgti4oJNhE/the-legend-of-aws-warrior-part-9-gen-missions-autonomous-aws-mission-generation-and-3-mode-verification)) — following [Part 8 (Zero-PII Amazon Cognito Auth, Passkeys & Teacher Admin Portal)](https://builder.aws.com/content/3NdZGLAs7cQ8FWoIMu4pBPatnWY/the-legend-of-aws-warrior-part-8-auth-and-admin-zero-pii-cognito-passkeys-ses-otp-and-admin-portal).

**By Cyrus Wong**
*AWS AI Hero | AWS AI User Group Hong Kong Leader | Programme Leader of Higher Diploma in Cloud and Data Centre Administration (IT114115), Hong Kong Institute of Information Technology (HKIIT)*

> **Summary:** Learn **how to autonomously generate, verify, and package hands-on AWS lab missions** using our offline **Strands Python** multi-agent pipeline ([`aws-game-rule-builder`](https://github.com/wongcyrus/aws-game-rule-builder)) powered by **Amazon Nova 2 Lite**, **Amazon Ergo 1.0 (`global.amazon.ergo-1.0`)**, and **Portable Hybrid Strands `AgentSkills`**. This step-by-step walkthrough opens the **real Idea and Generator prompts**, dissects a **complete generated 13-file mission** (`session.json`, two-tier `challenge.md` vs. Console-only `instruction.md`, `setup`/`answer`/`wrong_answer.cfn.yaml`, `test_02`/`04`/`05`/`06.py`, and Gate 1 `metadata.json`), explains **3-mode live Account B verification**, and shows the exact `workflow.py`, `upload_game_source.py`, and `manage_grader_config.py` commands to deploy new assignment packs into classroom gameplay.

![Autonomous AWS Lab Mission Generation, 13-File Format and 3-Mode Verification — Part 9 Cover](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/aws_warrior_v2_blog_part9_cover.jpg)

---

## 1. Why Automate Hands-On AWS Labs — Four Repositories & Two Isolated Accounts

Spoken oral exams (Parts 1–4) test whether a student can *explain* an AWS architecture. **AWS Warrior hands-on missions** (Parts 5–6) test whether they can *build, reconfigure, and debug* live AWS resources inside their own **AWS Academy Learner Lab** or **AWS Free Plan** account.

Hand-authoring a single realistic AWS lab grader takes hours: writing a fair student specification without spoilers, provisioning randomized per-student prerequisite infrastructure without name collisions, waiting for services to stabilize, injecting live test traffic, grading real `boto3` state without hardcoding account IDs or regions, cleaning up every stack cleanly, and proving the grader cannot be fooled by an empty account or a near-miss misconfiguration.

To automate this safely without leaking assignment answers on GitHub or exposing student accounts to an LLM, we split the offline-to-online supply chain across **four repositories** and **two isolated `boto3.Session` AWS accounts**:

1. **Account A — Builder / AI Account (`STRANDS_AWS_*`):** Runs Amazon Bedrock models (`us.amazon.nova-2-lite-v1:0`, `global.amazon.ergo-1.0`, `amazon.titan-embed-text-v2:0`), live AWS Price List API lookups, Cost Explorer billing reconciliation, and Jaeger v2 OpenTelemetry tracing.
2. **Account B — Verification Account (`awsTestConfig.json`):** An isolated 4-hour AWS Academy Learner Lab session used *only* for live CloudFormation deployment, 3-mode verification, and `aws-game-*` teardown. Account B's account ID, region, and `LabRole` ARN are **never passed into LLM prompts**.

| Repository | Visibility | Responsibility |
| - | - | - |
| [`aws-game-rule-builder`](https://github.com/wongcyrus/aws-game-rule-builder) | Public | Offline Strands Python multi-agent pipeline (`agents/`, `workflow/`), Learner Lab policy gates, `$0` local validators, `TaskLessonsMemory`, and `--max-cost-usd` guardrails |
| [`aws-game-rule-sample`](https://github.com/wongcyrus/aws-game-rule-sample) | Public | 3 public reference missions covering all 3 archetypes (`001` create, `002` modify, `003` debug), portable `conftest.py`, `helper/aws_cfn_helper.py` (`update_setup`), and `48` offline `static_tests/` bundled into `sources/sample.zip` at CDK build time |
| `aws-game-rule-private` | Private | Generated private classroom assignment packs (`tests/game01/`), `task_ideas_memory.json`, `task_embeddings.json`, and `task_lessons.json`, uploaded to S3 `GameSourceBucket` via `upload_game_source.py` |
| [`The-Legend-of-AWS-Warrior`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior) | Public | AWS CDK stack, Python 3.14 Durable WebSocket Stateful Grader (`src/StatefulGrader`), and 3D RPG mission UI (`web-game/game-v2.html`) |

![Autonomous AWS Game Rule Generation and Dual-Account Verification Architecture](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/aws_warrior_v2_part6_aws_rule_builder_architecture.jpg)

---

## 2. Inside the Real Prompts That Drive Generation (`Idea` + `Generator`)

Before inspecting a generated mission folder, it helps to see **the actual Pydantic schemas and system prompts** driving our agents. Two principles keep generated missions portable, fair, and inexpensive: (1) **explicit Pydantic contracts** for task archetypes, and (2) **strict separation** between internal CloudFormation calibration harnesses and tool-agnostic student briefs.

### 2.1 Idea Agent Prompt & Pydantic Schema (`agents/aws_task_idea_agent.py`, Nova 2 Lite)

The Idea Agent runs on **`us.amazon.nova-2-lite-v1:0`** (`STRANDS_IDEA_TEMPERATURE=0.5`, zero filesystem tools so it completes in `1–2` cycles at `$0.004/task`) and returns a typed `AwsTaskConcept` containing `TaskVariation` objects:

```python
class TaskVariation(BaseModel):
    task_id: str = Field(description="Task ID in format XXX_concept_name (e.g., 010_sqs_basic)")
    difficulty: str = Field(description="Difficulty level: BEGINNER, INTERMEDIATE, or ADVANCED")
    title: str
    objective: str
    key_skills: list[str]
    estimated_time: int
    task_type: Literal["create", "modify", "debug"] = Field(
        default="create",
        description="Task archetype: 'create' (build from scratch), 'modify' (update broken setup "
                    "configuration), or 'debug' (fix broken setup resource verified by live challenge workload).",
    )
```

```text
=== IDEA_AGENT_INSTRUCTIONS (excerpt) ===
1. Choose ONE specific 3-6 word AWS scenario/feature not yet covered (never a bare service name).
2. Generate exactly 3 variations: BEGINNER, INTERMEDIATE, ADVANCED.
3. Each variation must let students solve it via any tool (AWS Console, CLI, SDK, or IaC)
   and be verifiable directly via boto3.
4. Design variations using one of the 3 stateful archetypes (`task_type`):
   - `create`: student creates new resources from scratch (`setup.cfn.yaml` empty).
   - `modify`: `setup.cfn.yaml` pre-creates misconfigured resources (wrong timeout,
     encryption, retention, tag, etc.) and student updates them in-place.
   - `debug`: `setup.cfn.yaml` pre-creates a broken integration (e.g., bad Lambda env var,
     missing permission, broken SQS/DynamoDB target) verified by a live `test_04_challenge.py`
     trigger before `test_05_check.py` checks DB/queue/logs.
5. Keep BEGINNER tasks fast-provisioning (<90s internal reference setup/cleanup) and strictly
   within AWS Academy Learner Lab policies (no IAM role creation, no ACM/Custom Domains).
```

### 2.2 Generator Agent Prompt (`agents/aws_task_generator_agent.py`, `global.amazon.ergo-1.0`)

Once the Idea Agent's concept passes archetype balancing, instructor direction alignment, and Titan Embed V2 deduplication, the **Generator Agent** — running on **`global.amazon.ergo-1.0`** (`max_tokens=32768`, `temperature` omitted, `90.7%` implicit prompt cache hit rate) — authors all 12/13 files and self-validates them locally at `$0`:

```text
=== get_generator_instructions() (excerpt) ===
You generate pure-Python stateful game tasks (setup -> ready -> answer -> check -> cleanup),
where CloudFormation (`setup.cfn.yaml`, `answer.cfn.yaml`, `wrong_answer.cfn.yaml`) is ONLY
for internal CI setup, reference solutions, and cleanup — NEVER a requirement shown to students.

=== CRITICAL TOOL RULES ===
- ALWAYS use `write_file` (NEVER `edit_file`) with ABSOLUTE paths. Keep `__init__.py` empty.
- Respect the pre-write research cap (18 read/search calls before your first `write_file`).
- After writing `setup.cfn.yaml`, `answer.cfn.yaml`, and `wrong_answer.cfn.yaml`, call
  `validate_cfn_local(task_directory, filename)` to catch CFN syntax, Academy policy, and
  portability errors locally at $0.
- After writing all files, ALWAYS call `validate_task_local(task_directory)` to verify every
  file, `challenge.md`/`instruction.md` `{{var}}` placeholder, `session.json` schema,
  `test_05_check.py` AST, and CFN-first `test_06_cleanup.py` ordering before finishing.

=== TOOL-AGNOSTIC STUDENT INSTRUCTIONS ===
- Students may solve using AWS Management Console, AWS CLI, SDK, CDK, Terraform, or CFN.
- `challenge.md` (100% marks) states target `{{variables}}` and observable success criteria
  with ZERO step-by-step fix spoilers.
- `instruction.md` (Detailed Guide, -50% marks) MUST follow a Console-only 3-section layout
  (`## Diagnosis`/`## Overview`, `## Step-by-Step Guide (AWS Management Console)`,
  `## Verify Before Submitting`) with ZERO copy-paste `aws <service> ...` CLI commands.
- NEVER tell students to deploy a CloudFormation stack or declare `LabRoleArn`; refer directly
  to existing AWS Academy `LabRole` / `LabInstanceProfile`.
- For `modify` / `debug` tasks, set `"answer_mode": "update_setup"` and `"task_type"` in
  `session.json` (which runs `cfn.update_stack(stack_name)` inside `deploy_answer()`).

=== PORTABLE HYBRID STRANDS AGENTSKILLS ===
- Call `skills("aws-game-cfn")` before writing CFN, `skills("aws-game-vpc")` for VPC/subnet/
  route/NACL/SG/endpoint tasks, plus curated official AWS skills (such as `aws-sdk-python-usage`).
  Game-rule precedence always overrides generic production defaults.
```

### 2.3 Portable Hybrid Strands `AgentSkills` (`agents/skill_loader.py`)

Instead of stuffing every CloudFormation, Learner Lab VPC, and `boto3` pagination rule into every system prompt turn, both Generator and Fixer load **`strands.vended_plugins.skills.AgentSkills`** via [`agents/skill_loader.py`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/agents/skill_loader.py) using **3-stage progressive disclosure** alongside Streamable HTTP **AWS Knowledge MCP** (`https://knowledge-mcp.global.api.aws`):

1. **Compact Prompt Index (`<available_skills>`):** Baseline system prompts carry only skill names and one-line triggers.
2. **On-Demand Playbook Activation (`skills("<name>")`):** Agents load `SKILL.md` only when a mission matches that domain.
3. **Traversal-Safe Deep References (`read_skill_reference()`):** Sub-documents under `references/*.md` load lazily with `Path.resolve()` + `is_relative_to()` sandboxing (`32,000`-char cap).

| Skill Tier | Included / Excluded Skills | Why |
| - | - | - |
| **Repo-Local Playbooks (`skills/`)** | `aws-game-cfn`, `aws-game-vpc` | Encodes AWS Academy `VocLabPolicy1/2/3`, `answer_mode: "update_setup"`, CFN-first teardown, Console-only 3-section `instruction.md`, and Learner Lab VPC/NACL/SG rules. |
| **9 Curated Official AWS Skills (`aws/agent-toolkit-for-aws`)** | `aws-sdk-python-usage`, `aws-serverless`, `aws-storage`, `aws-messaging-and-streaming`, `aws-database`, `aws-compute`, `aws-observability`, `aws-auth`, `aws-security` | Service-specific `boto3` waiters/paginators and architecture best practices synced cleanly on any workstation via stdlib-only `python scripts/sync_aws_skills.py` into `<repo>/.aws-skills/`. |
| **2 Excluded Official Skills (`EXCLUDED_OFFICIAL_AWS_SKILLS`)** | `aws-cloudformation`, `aws-networking` | Explicitly excluded: `aws-cloudformation` enforces `DeletionPolicy: Retain` and `0.0.0.0/0` bans that break ephemeral teardown and broken `setup`/`wrong_answer` fixtures; `aws-networking` scopes out VPC subnets, route tables, NACLs, and SGs. |

---

## 3. Real Generated 13-File Mission Walkthrough (`debug` + `modify`)

Below is a **complete, real mission** from public [`aws-game-rule-sample/tests/sample/003_lambda_dynamodb_debug/`](https://github.com/wongcyrus/aws-game-rule-sample/tree/main/tests/sample/003_lambda_dynamodb_debug) — a **`debug`** archetype where AWS pre-provisions a DynamoDB table and a broken Lambda writer, the student fixes the misconfigured environment variable with any AWS tool they prefer, and the grader sends a live order event before verifying DynamoDB.

### Directory Layout (13 Core Files + Measured `metadata.json` + Optional `test_04_challenge.py`)

```text
003_lambda_dynamodb_debug/
├── __init__.py
├── session.json             # Per-student randomized variables & archetype metadata
├── challenge.md             # Mandatory Challenge Mode brief (100% marks, zero fix spoilers)
├── instruction.md           # Console-only Detailed Guide (-50% marks, unlocked on demand)
├── concept.md               # Educational AWS reference notes (zero {{var}} leaks)
├── metadata.json            # Complexity `marks` (20/40/60) + live 3-mode JUnit wait estimates
├── setup.cfn.yaml           # Broken prerequisite resources deployed on NPC talk (Turn 1)
├── answer.cfn.yaml          # Internal automated calibration solution (never shown to students)
├── wrong_answer.cfn.yaml    # Mandatory near-miss trap proving test_05_check.py isn't weak
├── test_01_setup.py         # Deploys setup.cfn.yaml
├── test_02_ready.py         # Polls CFN + boto3 waiters until DynamoDB & Lambda are ACTIVE
├── test_03_answer.py        # Deploys answer.cfn.yaml (always SKIPPED for live students)
├── test_04_challenge.py     # Invokes the student's fixed Lambda with a live test order
├── test_05_check.py         # Reads DynamoDB with ConsistentRead=True to grade real behavior
└── test_06_cleanup.py       # Strict 3-stage CFN-first teardown
```

### 3.1 `session.json` — Deterministic Per-Student Randomization & Random-Order Safety

When a student talks to an NPC guide in AWS Warrior V2, `StatefulGrader` renders `session.json` with Jinja2 once using a **per-task `game:task_id` RNG seed** (offline verification injects an isolated per-task, per-phase `AWS_GAME_SESSION_SEED`) and stores the rendered JSON in `TaskStateTable`. Every physical resource name — and any custom CloudWatch `metric_namespace` — must combine **both** `{{random_name()}}` **and** numeric entropy (`{{random_number(...)}}`), preventing birthday collisions across random-order runs and dodging AWS deletion cooldowns (such as SQS's 60-second queue recreation window or Secrets Manager's 7–30 day pending deletion window):

```json
{
  "stack_name": "aws-game-{{random_name()}}-setup-{{random_number(100,999)}}",
  "answer_stack_name": "aws-game-{{random_name()}}-answer-{{random_number(100,999)}}",
  "answer_mode": "update_setup",
  "task_type": "debug",
  "table_name": "aws-game-orders-{{random_name()}}-{{random_number(100,999)}}",
  "function_name": "aws-game-writer-{{random_name()}}-{{random_number(100,999)}}",
  "challenge_order_id": "order-{{random_number(10000,99999)}}"
}
```

Strict task-independence validators (`agents/aws_task_validator.py`) also reject `29` hardcoded CloudFormation physical resource names, cross-task references and `Fn::ImportValue` cross-stack coupling, bogus randomized IAM keys (`iam_role_name`, `instance_profile_name`) in favor of `LabRole`/`LabInstanceProfile`, unpaginated AWS list calls across `6` paginated APIs, hallucinated `botocore` exceptions (verified offline against real `botocore` service models), and `test_04_challenge.py` executions missing `uuid.uuid4().hex` suffixes.

### 3.2 Two-Tier Student Briefs: `challenge.md` (100% Marks) vs. `instruction.md` (-50% Marks)

Every generated mission ships **two strictly mandatory tool-agnostic briefs** verified statically (`ValidationConfig.required_files`, `_validate_challenge_md()`) and audited by our read-only Fairness Reviewer:

- **`challenge.md` (Default — `100%` Marks):** Gives the scenario, target `{{variables}}`, constraints, and observable success criteria with **zero step-by-step fix spoilers** so strong students earn full complexity marks (`20`/`40`/`60` pts) by diagnosing the issue themselves.
- **`instruction.md` (Unlocked Voluntarily — `-50%` Marks):** Follows a **Console-only 3-section Detailed Guide** (`## Diagnosis`/`## Overview`, `## Step-by-Step Guide (AWS Management Console)`, `## Verify Before Submitting`) awarding `10`/`20`/`30` pts on pass — deliberately omitting copy-paste `aws <service> ...` CLI commands so students cannot trivially share one-liners to bypass the hint penalty, while still permitting any AWS tool for grading.

Real `challenge.md` from [`003_lambda_dynamodb_debug`](https://github.com/wongcyrus/aws-game-rule-sample/tree/main/tests/sample/003_lambda_dynamodb_debug):

```markdown
## Restore Failing Lambda-to-DynamoDB Order Writes

### Scenario
A pre-provisioned order pipeline pairs AWS Lambda function `{{function_name}}` with Amazon DynamoDB table `{{table_name}}`. When incoming order events (`{"order_id": "...", "status": "processed"}`) are sent to `{{function_name}}`, invocations fail and no records are written to `{{table_name}}`.

### Target Resources & Constraints
- **Lambda Function**: `{{function_name}}` (keep the function name, `python3.12` runtime, handler, and existing `LabRole` execution role intact)
- **DynamoDB Table**: `{{table_name}}` (partition key `id`)

### Success Criteria
- Investigate and fix the broken configuration using any tool (AWS Management Console, AWS CLI, SDK, or IaC).
- Invoking `{{function_name}}` with an order event completes with `statusCode: 200` and no function error.
- The processed order item (`id` matching `order_id`, and `status == "processed"`) is persisted in DynamoDB table `{{table_name}}`.
```

Real `instruction.md` Detailed Guide (`-50%` marks) — still with zero CloudFormation harness leaks or `LabRoleArn` parameters:

```markdown
## Debug Lambda Writer to Amazon DynamoDB

### Diagnosis
An Amazon DynamoDB table (`{{table_name}}`) and an AWS Lambda function (`{{function_name}}`)
have already been provisioned in your AWS account, but order writes are failing at runtime.

### Step-by-Step Guide (AWS Management Console)
1. Open the AWS Lambda console and select function `{{function_name}}`.
2. Open **Configuration -> Environment variables** and edit **`TABLE_NAME`** so it points to
   the exact DynamoDB table name **`{{table_name}}`** (replacing the wrong value).
3. Keep the function name `{{function_name}}`, handler, runtime (`python3.12`), and existing
   `LabRole` execution role intact.

### Verify Before Submitting
Invoke `{{function_name}}` with a test event (`{"order_id": "check-1", "status": "processed"}`)
and confirm the item appears in DynamoDB table `{{table_name}}` before defeating a monster.
```

For comparison, here is the **`modify`** archetype's brief from [`002_sqs_fix_visibility_timeout`](https://github.com/wongcyrus/aws-game-rule-sample/tree/main/tests/sample/002_sqs_fix_visibility_timeout), where `setup.cfn.yaml` pre-provisions an SQS queue with `VisibilityTimeout: 10` and `answer.cfn.yaml` updates it in-place to `60`:

```markdown
## Fix Amazon SQS Visibility Timeout
An Amazon SQS standard queue named `{{queue_name}}` has already been created in your AWS account,
but its **Visibility Timeout** is currently configured too low (`10` seconds) for downstream workers.
Update the existing queue `{{queue_name}}` using any tool so that **Visibility Timeout** is **`60` seconds**
without deleting and recreating the queue, then defeat a monster to verify your change.
```

### 3.3 `setup.cfn.yaml` vs. `answer.cfn.yaml` vs. `wrong_answer.cfn.yaml`

All three CloudFormation templates declare the exact same `OrdersTable` (`AWS::DynamoDB::Table`) and `OrderWriterFunction` (`AWS::Lambda::Function`) referencing `Parameter LabRoleArn` (never creating forbidden IAM roles in AWS Academy). The **only** difference is the Lambda environment variable:

| Template | `TABLE_NAME` Value | Purpose |
| - | - | - |
| `setup.cfn.yaml` | `wrong-table-name` | Pre-provisioned broken environment on Turn 1 (`setup` → `ready`) |
| `answer.cfn.yaml` | `'{{table_name}}'` | Automated build-time calibration fix via `cfn.update_stack()` (`answer_mode: "update_setup"`) |
| `wrong_answer.cfn.yaml` | `still-wrong-table` | Mandatory deployable near-miss proving the grader rejects a still-broken configuration |

```yaml
# Excerpt from setup.cfn.yaml (answer.cfn.yaml changes TABLE_NAME to '{{table_name}}')
Parameters:
  LabRoleArn:
    Type: String
    Description: Existing AWS Academy LabRole ARN for Lambda execution
Resources:
  OrdersTable:
    Type: AWS::DynamoDB::Table
    Properties:
      TableName: '{{table_name}}'
      BillingMode: PAY_PER_REQUEST
      AttributeDefinitions: [{ AttributeName: id, AttributeType: S }]
      KeySchema: [{ AttributeName: id, KeyType: HASH }]

  OrderWriterFunction:
    Type: AWS::Lambda::Function
    Properties:
      FunctionName: '{{function_name}}'
      Runtime: python3.12
      Handler: index.lambda_handler
      Role: !Ref LabRoleArn
      Timeout: 15
      Environment:
        Variables:
          TABLE_NAME: wrong-table-name
      Code:
        ZipFile: |
          import os, boto3
          dynamodb = boto3.client("dynamodb")
          def lambda_handler(event, context):
              table_name = os.environ["TABLE_NAME"]
              dynamodb.put_item(
                  TableName=table_name,
                  Item={"id": {"S": str(event["order_id"])},
                        "status": {"S": str(event.get("status", "processed"))}},
              )
              return {"statusCode": 200, "order_id": str(event["order_id"]), "table": table_name}
```

### 3.4 Runtime Verification Phases (`test_02_ready.py`, `test_04_challenge.py`, `test_05_check.py`)

Instead of reading static configuration alone, `debug` missions exercise **three runtime verification phases**:

```python
# test_02_ready.py — Wait until setup resources are truly active before handing task to student
def test_ready(json_input):
    wait_setup_ready(json_input)
    region = json_input["aws_region"]
    boto3.client("dynamodb", region_name=region).get_waiter("table_exists").wait(
        TableName=json_input["table_name"]
    )
    boto3.client("lambda", region_name=region).get_waiter("function_active_v2").wait(
        FunctionName=json_input["function_name"]
    )
```

```python
# test_04_challenge.py — Send live workload after the student fixes the Lambda
def test_challenge(json_input):
    lam = boto3.client("lambda", region_name=json_input["aws_region"])
    payload = json.dumps({
        "order_id": json_input["challenge_order_id"],
        "status": "processed",
    }).encode("utf-8")
    resp = lam.invoke(
        FunctionName=json_input["function_name"],
        InvocationType="RequestResponse",
        Payload=payload,
    )
    assert resp["StatusCode"] == 200
    body_raw = resp["Payload"].read().decode("utf-8")
    assert "FunctionError" not in resp, f"Lambda failed: {body_raw}"
    assert json.loads(body_raw).get("statusCode") == 200
```

```python
# test_05_check.py — Verify real downstream DynamoDB persistence (strong consistency)
def test_check(json_input):
    ddb = boto3.client("dynamodb", region_name=json_input["aws_region"])
    resp = ddb.get_item(
        TableName=json_input["table_name"],
        Key={"id": {"S": json_input["challenge_order_id"]}},
        ConsistentRead=True,
    )
    assert "Item" in resp, f"Expected order '{json_input['challenge_order_id']}' in '{json_input['table_name']}'"
    assert resp["Item"].get("status", {}).get("S") == "processed"
```

### 3.5 Strict 3-Stage CFN-First `test_06_cleanup.py` Contract

Random-order classroom runs break immediately if `test_06_cleanup.py` leaves orphaned resources behind — or worse, deletes CloudFormation-managed resources out from under CloudFormation before `delete_task_stacks()` runs (causing `DELETE_FAILED` races). Every generated task therefore obeys a **3-stage CFN-first cleanup contract** enforced statically by `_find_pre_stack_cfn_resource_deletions()` across `24` managed delete APIs:

1. **Stage 1 — Pre-Stack (Non-CFN Data & Active Runs Only):** Before `delete_task_stacks(json_input)`, clear *only* non-CFN data contents or running executions that would block stack deletion (S3 object versions/delete markers, ECR `batch_delete_image`, active Step Functions/Glue runs, or Secrets Manager `cancel_rotate_secret`). **Never** delete CFN-managed resources before `delete_task_stacks()`.
2. **Stage 2 — Primary Stack Teardown:** Let `delete_task_stacks(json_input)` delete the task's CloudFormation stacks first, detaching student-added external attachments only inside an `except` fallback retry.
3. **Stage 3 — Post-Stack Unmanaged Side Effects & `create`-Task Idempotent Teardown:** Delete unmanaged runtime side effects (`/aws/lambda/*` CloudWatch log groups, Secrets Manager `ForceDeleteWithoutRecovery=True`), and on empty-setup **`create`** tasks idempotently delete student-created resources via `boto3` (ignoring `NotFound` errors):

```python
import boto3
from botocore.exceptions import ClientError
from helper.aws_cfn_helper import delete_task_stacks

def test_cleanup(json_input):
    region = json_input["aws_region"]
    # 1. Pre-stack: ONLY clear non-CFN data contents / active runs (e.g., S3 versions, ECR images)
    # 2. Primary: let CloudFormation delete managed stacks first (with DELETE_FAILED fallback retry if needed)
    delete_task_stacks(json_input)
    # 3. Post-stack: unmanaged side effects (/aws/lambda/* logs, Secrets Manager ForceDeleteWithoutRecovery=True)
    #    and for `create` tasks, idempotently remove student-created resources via boto3
    sqs = boto3.client("sqs", region_name=region)
    try:
        url = sqs.get_queue_url(QueueName=json_input["queue_name"])["QueueUrl"]
        sqs.delete_queue(QueueUrl=url)
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") not in (
            "AWS.SimpleQueueService.NonExistentQueue",
            "QueueDoesNotExist",
            "ResourceNotFoundException",
        ):
            raise
```

### 3.6 Mandatory 3-Mode Live Verification & Measured `metadata.json` Gates (Gate 1 & Gate 2)

`wrong_answer.cfn.yaml` is mandatory for every generated mission (statically checked by `cfn-lint`, Academy policy, portability, and non-identity to `answer.cfn.yaml`). Before accepting a task into `aws-game-rule-private/tests/game01/`, `workflow/runner.py` executes **three isolated live pytest runs** against Account B with `--junitxml` and per-task/per-phase `AWS_GAME_SESSION_SEED`:

| Verification Mode | Flag / Template | Required Outcome | Bug Class Caught & Measured Telemetry |
| - | - | - | - |
| **1. Positive Proof (`full_answer`)** | `answer.cfn.yaml` | `test_01`–`test_06` all **PASS** | Broken CFN, missing IAM permissions, waiter races, assertion typos; captures measured `setup_seconds_estimate`, `check_seconds_estimate`, `cleanup_seconds_estimate` |
| **2. Unfixed Proof (`skip_answer`)** | `SKIP_ANSWER_TESTS=True` | `test_03` **SKIPPED**, `test_04` or `test_05` **FAILED**, `test_06` **PASSED** | Vacuous tests that pass when the student did nothing, or non-idempotent cleanups that crash on missing resources; captures measured `check_fail_seconds_estimate` |
| **3. Mandatory Near-Miss Trap (`wrong_answer`)** | `ANSWER_TEMPLATE_FILE=wrong_answer.cfn.yaml` | `test_03` **PASSED**, `test_04` or `test_05` **FAILED**, `test_06` **PASSED** | Weak graders that only verify a resource exists instead of checking exact properties or runtime behavior |

Once all three modes pass, `workflow/runner.py` writes `metadata.json` containing a clean heading title (falling back to `challenge.md` H1 when `instruction.md` opens with `## Diagnosis`), even check-only complexity `marks >= 2` (`beginner=20`, `intermediate=40`, `advanced=60`), and all 4 live-measured JUnit wait estimates (`live_pytest_junit` provenance), enforcing **Gate 1 (`validate_task_metadata_file(require_measured=True)`)** before accepting the task and **Gate 2 (`upload_game_source.py` + CDK `validateRulePackMetadata`)** before deployment.

---

## 4. Balancing Archetypes, Running `workflow.py` & Packaging Packs for Classrooms

Early generated tasks all shared empty `setup.cfn.yaml` templates (`Resources: {}`), turning every lab into *"create resource X from scratch."* Adding **`"answer_mode": "update_setup"`** (`_update_stack()` in [`helper/aws_cfn_helper.py`](https://github.com/wongcyrus/aws-game-rule-sample/blob/main/helper/aws_cfn_helper.py)) — CloudFormation's equivalent of `kubectl apply`, running `cfn.update_stack()` in-place against `stack_name` — unlocked balanced `modify` and `debug` labs across the entire pack:

| Archetype | Public Sample Mission | `setup.cfn.yaml` | `answer_mode` | Grading Flow |
| - | - | - | - | - |
| **`create`** | [`001_sqs_queue_basic`](https://github.com/wongcyrus/aws-game-rule-sample/tree/main/tests/sample/001_sqs_queue_basic) | Empty (`Resources: {}`) | Default (separate `answer_stack_name`) | Student builds queue from scratch → `test_05_check.py` checks live properties |
| **`modify`** | [`002_sqs_fix_visibility_timeout`](https://github.com/wongcyrus/aws-game-rule-sample/tree/main/tests/sample/002_sqs_fix_visibility_timeout) | Pre-creates SQS queue (`VisibilityTimeout: 10`) | `"update_setup"` (`60` vs. `wrong_answer` `30`) | `test_02_ready.py` confirms queue → student updates timeout → `test_05_check.py` asserts `60` |
| **`debug`** | [`003_lambda_dynamodb_debug`](https://github.com/wongcyrus/aws-game-rule-sample/tree/main/tests/sample/003_lambda_dynamodb_debug) | Pre-creates DynamoDB + broken Lambda (`TABLE_NAME=wrong-table-name`) | `"update_setup"` (`'{{table_name}}'` vs. `still-wrong-table`) | `test_02_ready.py` waits → student fixes env var → `test_04_challenge.py` invokes Lambda → `test_05_check.py` reads DynamoDB |

Four deterministic guardrails keep every generated pack syllabus-aligned and classroom-safe:

- **Instructor-Directed Topic Steering (`--direction`, `--direction-file`, `--services`, `--task-type`):** Steers generation toward a specific course week (for example VPC subnets, route tables, and NACLs), running a fail-closed `check_direction_alignment()` gate with AWS synonym matching (`nacl` ↔ `network acl`, `sg` ↔ `security group`) before spending Generator tokens.
- **Hard Archetype Balancing (`workflow/idea_generator.py`):** `_compute_archetype_coverage()` tracks `create` / `modify` / `debug` counts across `task_ideas_memory.json` and rejects any over-represented archetype whenever `max - min >= 2`.
- **3-Tier Semantic Deduplication (`agents/task_dedup.py`):** Blocks paraphrased duplicates via exact normalized title, token Jaccard (`>= 0.65`), and `amazon.titan-embed-text-v2:0` 512-dim cosine similarity (`>= 0.70`, cached atomically in `task_embeddings.json`).
- **Encoded AWS Academy Policy (`agents/academy_policy.py`):** Statically enforces `VocLabPolicy1/2/3` (regions restricted to `us-east-1` / `us-west-2`, zero IAM role creation — must use `LabRole` / `LabInstanceProfile`, banning CodeBuild, S3 Object Lock, ACM certificates, API Gateway Custom Domains, spot/oversized EC2/RDS, EBS `>100 GB`, and ASG `>4`).

![Offline-to-Online Rule Pack Supply Chain](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/aws_warrior_v2_part7_rule_pack_supply_chain_diagram.jpg)

```mermaid
flowchart LR
    GEN["Offline: aws-game-rule-builder<br/>(Account A Bedrock + Account B 3-Mode Proof)"] -->|"Public samples"| PUB["aws-game-rule-sample<br/>(001 create / 002 modify / 003 debug)"]
    GEN -->|"Private assignments"| PRIV["aws-game-rule-private<br/>(tests/game01/ + atomic memory)"]
    PUB -->|"CDK build asset (prune: false)"| S3["S3 GameSourceBucket<br/>sources/sample.zip & sources/game01.zip"]
    PRIV -->|"upload_game_source.py CLI"| S3
    S3 -->|"Consumed at gameplay runtime"| GAME["The-Legend-of-AWS-Warrior<br/>(Separate Serverless WebSocket + Durable Lambda Grader)"]
```

### Hands-On CLI Playbook: Generate, Verify & Deploy a New Assignment Pack

#### Step 1: Sync Curated AWS Skills & Run Offline Unit Tests

```bash
cd aws-game-rule-builder

# One-command stdlib-only sync of the 9 curated official AWS skills into .aws-skills/
.venv/bin/python scripts/sync_aws_skills.py

# Verify all 183 offline unit tests pass (zero AWS calls)
.venv/bin/pytest unit_tests -v
```

#### Step 2: Generate Balanced or Syllabus-Directed Missions (`workflow.py`)

```bash
# Balanced autonomous batch using global.amazon.ergo-1.0 + strict live AWS Price List API
.venv/bin/python workflow.py \
  --iterations 8 \
  --max-retries 3 \
  --max-cost-usd 5 \
  --stop-file .workflow-stop

# Optional: steer generation tightly to a specific week's syllabus topic (e.g., VPC debugging)
.venv/bin/python workflow.py \
  --iterations 6 \
  --max-cost-usd 5 \
  --direction "AWS VPC networking labs: public/private subnets, route tables, and stateless NACL rules" \
  --services vpc,subnet,nacl,route-table \
  --task-type debug
```

#### Step 3: Package & Register the Private Pack Into AWS Warrior V2

Once `workflow.py` saves live-verified missions into your private pack repository (`./aws-game-rule-private`), package the deterministic `.zip` archive (enforcing Gate 2 `metadata.json` checks and stripping `.env`, `awsTestConfig.json`, and `reports/`), upload it to S3 `GameSourceBucket`, and activate it in `GraderConfigTable`:

```bash
cd The-Legend-of-AWS-Warrior

# Gate 2 validation + deterministic zip upload to S3 GameSourceBucket & GraderConfigTable
python3 src/StatefulGrader/scripts/upload_game_source.py \
  --source-repo ../aws-game-rule-private \
  --bucket "<GameSourceBucket from CDK outputs>" \
  --table "<GameSourceTable from CDK outputs>" \
  --config-table "<GraderConfigTable from CDK outputs>" \
  --game game01 \
  --label "Semester 1 Cloud Labs" \
  --target-env aws_academy

# Inspect or toggle packs, time windows, or allowlists without redeploying CDK
python3 src/StatefulGrader/scripts/manage_grader_config.py \
  --table "<GraderConfigTable from CDK outputs>" list

python3 src/StatefulGrader/scripts/manage_grader_config.py \
  --table "<GraderConfigTable from CDK outputs>" \
  set-source game01 --enable --starts-at 2026-09-01T00:00:00Z --ends-at 2026-12-31T23:59:59Z
```

*(Note: Public sample missions from [`aws-game-rule-sample`](https://github.com/wongcyrus/aws-game-rule-sample) are bundled automatically into `sources/sample.zip` at `cdk deploy` time with `prune: false`, so uploaded private packs like `sources/game01.zip` are never overwritten, and private `answer.cfn.yaml` files never touch any public repository.)*

---

### Series Navigation

- **Previous:** [Part 8 — Zero-PII Amazon Cognito Auth, Passkeys, Optional SES Email OTP & Teacher Admin Portal](https://builder.aws.com/content/3NdZGLAs7cQ8FWoIMu4pBPatnWY/the-legend-of-aws-warrior-part-8-auth-and-admin-zero-pii-cognito-passkeys-ses-otp-and-admin-portal)
- **Next:** [Part 10 — 4-Loop Engineering, Amazon Ergo 1.0 Rule Builder Economics & Production Battle Scars](https://builder.aws.com/content/3Ndl9xhE3jAFdcufGYeG3l4n21D/the-legend-of-aws-warrior-part-10-loop-engineering-4-loop-architecture-and-amazon-ergo-10-818percent-cost)
- **Full Series Index:** [The Legend of AWS Warrior — 12-Part Technical Blog Series](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/tree/main/docs/blog)
- **Repositories:** [`wongcyrus/aws-game-rule-builder`](https://github.com/wongcyrus/aws-game-rule-builder) | [`wongcyrus/aws-game-rule-sample`](https://github.com/wongcyrus/aws-game-rule-sample) | [`wongcyrus/The-Legend-of-AWS-Warrior`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior)
