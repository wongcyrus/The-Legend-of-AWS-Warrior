## The Legend of AWS Warrior V2 (Part 7 — Autonomous AWS Mission Generation): The 13-File Format, 3 Archetypes (`create` / `modify` / `debug`), Real Output Walkthrough & 3-Mode Verification

**By Cyrus Wong**
*AWS AI Hero | AWS AI User Group Hong Kong Leader | Programme Leader of Higher Diploma in Cloud and Data Centre Administration (IT114115), Hong Kong Institute of Information Technology (HKIIT)*

> **Scope (15 December 2026).** This post focuses strictly on **offline mission generation**—explaining **what** the Strands Python **AWS Game Rule Builder** ([`aws-game-rule-builder`](https://github.com/wongcyrus/aws-game-rule-builder)) creates with **Portable Hybrid Strands `AgentSkills`**, walking through a **complete real 13-file mission** (`challenge.md`, `instruction.md`, `wrong_answer.cfn.yaml`, and measured `metadata.json` with complexity `marks`) from the public [`aws-game-rule-sample`](https://github.com/wongcyrus/aws-game-rule-sample) repository, and showing how **instructor-directed topic steering**, **strict task independence**, **CFN-first cleanup**, and **3-mode live verification** prove every generated mission is fair, random-order safe, and cheat-proof before it ever reaches students.
>
> *(Note: `aws-game-rule-builder` runs **offline** to author and verify mission packs into `.zip` archives; it is not the runtime grading Lambda used during gameplay inside [`The-Legend-of-AWS-Warrior`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior).)*

![The Legend of AWS Warrior V2 — Autonomous AWS Mission Generation](../images/aws_warrior_v2_blog_part7_cover.jpg)

---

## 1. Why Automate Hands-On AWS Labs — and Why Four Repositories & Two Accounts?

Spoken oral questions test whether a student can *explain* an architecture. **AWS Warrior hands-on missions** test whether they can *build, reconfigure, and debug* live AWS resources inside their own **AWS Academy Learner Lab** account.

Hand-authoring a single realistic AWS lab grader takes hours: you must write a fair student specification, provision randomized per-student prerequisite infrastructure without name collisions, wait for resources to stabilize, inject live test traffic, verify real `boto3` state without hardcoding account IDs or regions, clean up every stack afterward, and prove the grader cannot be fooled by an empty account or a near-miss misconfiguration.

To automate this safely without leaking assignment answers on GitHub or exposing student accounts to an LLM, we split the ecosystem across **four repositories** and **two isolated `boto3.Session` AWS accounts**:

1. **Account A — Builder / AI Account (`STRANDS_AWS_*`)**: Runs Amazon Bedrock models (`Nova 2 Lite`, `Qwen3 Coder Next`, `Kimi K3`, `Titan Embed V2`), AWS Price List lookups, Cost Explorer billing reconciliation, and OpenTelemetry tracing.
2. **Account B — Verification Account (`awsTestConfig.json`)**: An isolated 4-hour AWS Academy Learner Lab session used *only* for live CloudFormation deployment, 3-mode verification, and `aws-game-*` cleanup. Account B's account ID, region, and `LabRole` ARN are **never passed into LLM prompts**.

| Repository | Visibility | Responsibility |
| --- | --- | --- |
| [`aws-game-rule-builder`](https://github.com/wongcyrus/aws-game-rule-builder) | Public | Strands Python multi-agent pipeline (`agents/`, `workflow/`), Learner Lab policy gates, `$0` local validator, `TaskLessonsMemory`, and budget guardrails |
| [`aws-game-rule-sample`](https://github.com/wongcyrus/aws-game-rule-sample) | Public | 3 public 12-file reference missions covering all 3 archetypes (`001` create, `002` modify, `003` debug), portable `conftest.py`, `helper/aws_cfn_helper.py` (`update_setup`), and offline `static_tests/`, bundled into `sources/sample.zip` at CDK build time |
| `aws-game-rule-private` | Private | Generated private assignment packs (`tests/game01/`), `task_ideas_memory.json`, `task_embeddings.json`, and `task_lessons.json`, uploaded to S3 `GameSourceBucket` via `upload_game_source.py` |
| [`The-Legend-of-AWS-Warrior`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior) | Public | AWS CDK stack, Python 3.14 Durable WebSocket Grader (`src/StatefulGrader`), and AWS Warrior V2 Pass/Fail mission UI (`web-game/game-v2.html`) |

![Autonomous AWS Game Rule Generation and Verification Architecture](../images/aws_warrior_v2_part6_aws_rule_builder_architecture.jpg)

---

## 2. Inside the Real Prompts That Drive Generation (`Idea` + `Generator`)

Before looking at the generated files, it helps to see **the actual prompts and Pydantic schemas** that instruct our agents. Two design principles keep generated missions portable, student-fair, and cheap: (1) **explicit Pydantic schemas** for archetypes, and (2) **strict separation** between internal CloudFormation harnesses and student-facing `instruction.md`.

### 2.1 Idea Agent Prompt & Pydantic Schema (`agents/aws_task_idea_agent.py`, Nova 2 Lite)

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
1. Choose ONE AWS concept not yet covered (check context for existing/failed concepts).
2. Generate exactly 3 variations: BEGINNER, INTERMEDIATE, ADVANCED.
3. Each variation must let students solve it via any tool (AWS Console, CLI, SDK, or IaC)
   and be verifiable directly via boto3.
4. Design variations using one of the 3 stateful archetypes (`task_type`):
   - `create`: student creates new resources from scratch (`setup.cfn.yaml` empty).
   - `modify`: `setup.cfn.yaml` pre-creates misconfigured resources (wrong timeout,
     encryption, retention, tag, etc.) and student updates them.
   - `debug`: `setup.cfn.yaml` pre-creates a broken integration (e.g., bad Lambda env var,
     missing permission, broken SQS/DynamoDB target) verified by a live `test_04_challenge.py`
     trigger before `test_05_check.py` checks DB/queue/logs.
5. Keep BEGINNER tasks fast-provisioning (<90s internal reference setup/cleanup).
```

### 2.2 Generator Agent Prompt (`agents/aws_task_generator_agent.py`, Qwen3 Coder Next)

```text
=== get_generator_instructions() (excerpt) ===
You generate pure-Python stateful game tasks (setup -> ready -> answer -> check -> cleanup),
where CloudFormation (`setup.cfn.yaml`, `answer.cfn.yaml`, `wrong_answer.cfn.yaml`) is ONLY
for internal CI setup, reference solutions, and cleanup — NEVER a requirement shown to students.

=== CRITICAL TOOL RULES ===
- ALWAYS use `write_file` (NEVER `edit_file`) with ABSOLUTE paths.
- After writing `setup.cfn.yaml`, `answer.cfn.yaml`, and `wrong_answer.cfn.yaml`, call
  `validate_cfn_local(task_directory, filename)` to catch CFN syntax, Academy policy, and
  portability errors locally at $0.
- After writing all 12 files, ALWAYS call `validate_task_local(task_directory)` to verify
  every file, `instruction.md` `{{var}}` placeholder, `session.json` schema, and
  `test_05_check.py` AST before finishing; fix any reported issues immediately.

=== TOOL-AGNOSTIC STUDENT INSTRUCTIONS ===
- Students may solve using AWS Management Console, AWS CLI, SDK, CDK, Terraform, or CFN.
- Detailed Guides (`instruction.md`, unlocked at -50% marks) MUST follow a Console-only
  3-section walkthrough (`## Diagnosis`/`## Overview`, `## Step-by-Step Guide (AWS Management Console)`,
  `## Verify Before Submitting`) with ZERO copy-paste `aws <service> ...` CLI commands.
- NEVER tell students to write/deploy a CloudFormation stack or declare `LabRoleArn` /
  `LabInstanceProfileName`; refer directly to existing AWS Academy `LabRole` / `LabInstanceProfile`.
- For `modify` / `debug` tasks, set `"answer_mode": "update_setup"` and `"task_type"` in
  `session.json` (which automatically runs `cfn.update_stack(stack_name)` inside `deploy_answer()`).

=== PORTABLE HYBRID STRANDS AGENTSKILLS ===
- When `<available_skills>` is loaded (`skills` tool), call `skills("aws-game-cfn")` before writing CFN,
  `skills("aws-game-vpc")` for VPC/subnet/route/NACL/SG/endpoint tasks, plus curated official AWS skills
  (such as `aws-sdk-python-usage`) — game-rule precedence always overrides generic production defaults.
```

### 2.3 Portable Hybrid Strands `AgentSkills` (Local Game Playbooks + 9 Curated Official AWS Skills)

Instead of cramming every CloudFormation, AWS Academy VPC guardrail, and `boto3` pagination rule into every system prompt on every agent turn, both the Generator (`Qwen3 Coder Next`) and Fixer (`Kimi K3`) load **`strands.vended_plugins.skills.AgentSkills`** via [`agents/skill_loader.py`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/agents/skill_loader.py) using **3-step progressive disclosure**:

1. **Compact Prompt Index (`<available_skills>`)**: Only skill names and one-line triggers sit in the baseline system prompt.
2. **On-Demand Playbook Activation (`skills("<name>")`)**: The agent loads the full `SKILL.md` playbook only when a task matches that domain (for example `skills("aws-game-vpc")` before touching subnets, route tables, or NACLs).
3. **Traversal-Safe Deep References (`read_skill_reference("<skill>", "<rel_path>")`)**: Sub-documents inside `references/*.md` load lazily on demand (capped at `32,000` chars with strict `Path.resolve()` + `is_relative_to()` sandboxing), paired alongside Streamable HTTP **AWS Knowledge MCP** (`https://knowledge-mcp.global.api.aws`) for live CloudFormation schema verification.

| Tier / Set | Skills Included | Responsibility & Why |
| --- | --- | --- |
| **Repo-Local Game Playbooks (`skills/`)** | `aws-game-cfn`, `aws-game-vpc` | Encodes AWS Academy `VocLabPolicy1/2/3`, `answer_mode: "update_setup"`, zero-leftover CFN-first teardown, Console-only 3-section `instruction.md`, and VPC/subnet/route/NACL/SG/endpoint rules. Game-rule precedence always overrides generic defaults. |
| **9 Curated Official AWS Skills (`aws/agent-toolkit-for-aws`)** | `aws-sdk-python-usage`, `aws-serverless`, `aws-storage`, `aws-messaging-and-streaming`, `aws-database`, `aws-compute`, `aws-observability`, `aws-auth`, `aws-security` | Service-specific `boto3` waiters/paginators and architecture best practices synced cleanly on any machine via stdlib-only `python scripts/sync_aws_skills.py` into `<repo>/.aws-skills/` (or discovered from `AWS_SKILLS_DIRS` / user-home skill directories). |
| **2 Excluded Official Skills (`EXCLUDED_OFFICIAL_AWS_SKILLS`)** | `aws-cloudformation`, `aws-networking` | Explicitly excluded by default: `aws-cloudformation` mandates `DeletionPolicy: Retain`, `!Sub "${AWS::StackName}-..."`, `0.0.0.0/0` SG ingress bans, and `cfn-guard` rules that break ephemeral `aws-game-*` teardown and broken `setup`/`wrong_answer` fixtures; `aws-networking` targets Route 53/CloudFront/TGW/DX/VPN/WAF/Shield and explicitly excludes VPC subnets, route tables, NACLs, SGs, and VPC endpoints. |

*(For the complete `build_agent_skills_bundle()` code pattern, multi-machine discovery chain, and Run A → B → C live VPC cost impact, see [**Part 8, Sections 2.3–2.4**](PART8_LOOP_ENGINEERING_COST_AND_BUGFIXES.md#24-portable-hybrid-strands-agentskills-architecture-agentsskill_loaderpy).)*

---

## 3. What Does the Generator Actually Output? Real Mission Walkthroughs (`debug` + `modify`)

Without seeing an actual generated mission, "stateful CloudFormation game rule" sounds abstract. Below is a **real, self-contained mission** from [`aws-game-rule-sample/tests/sample/003_lambda_dynamodb_debug/`](https://github.com/wongcyrus/aws-game-rule-sample/tree/main/tests/sample/003_lambda_dynamodb_debug) — a **`debug`** archetype where AWS pre-provisions a DynamoDB table and a broken Lambda writer, the student fixes the misconfigured environment variable using any AWS tool they prefer, and the grader sends a live order event before checking DynamoDB.

### Directory Layout (13 Core Files + Measured `metadata.json` + Optional `test_04_challenge.py`)

```text
003_lambda_dynamodb_debug/
├── __init__.py
├── session.json             # Per-student randomized variables & archetype metadata
├── challenge.md             # Mandatory high-level Challenge Mode brief (100% marks, no fix spoilers)
├── instruction.md           # Tool-agnostic Detailed Guide (-50% marks, unlocked only on demand)
├── concept.md               # Educational AWS reference notes (no {{var}} leaks)
├── metadata.json            # Complexity `marks` (20/40/60) + live 3-mode JUnit wait estimates
├── setup.cfn.yaml           # Broken prerequisite resources deployed on NPC talk (Turn 1)
├── answer.cfn.yaml          # Internal automated calibration solution (never shown to students)
├── wrong_answer.cfn.yaml    # Internal near-miss trap proving test_05_check.py isn't weak
├── test_01_setup.py         # Deploys setup.cfn.yaml
├── test_02_ready.py         # Polls CFN + boto3 waiters until DynamoDB & Lambda are ACTIVE
├── test_03_answer.py        # Deploys answer.cfn.yaml (always SKIPPED for students!)
├── test_04_challenge.py     # Invokes the student's fixed Lambda with a live test order
├── test_05_check.py         # Reads DynamoDB with ConsistentRead=True to grade real behavior
└── test_06_cleanup.py       # Deletes task CloudFormation stacks after passing
```

### 3.1 `session.json` — Deterministic Per-Student, Per-Task Randomization & Random-Order Safety

When a student talks to an NPC guide in AWS Warrior V2, `StatefulGrader` renders `session.json` with Jinja2 once using a **per-task `game:task_id` RNG seed** (and during offline verification, `aws-game-rule-builder` injects an isolated per-task, per-phase `AWS_GAME_SESSION_SEED`) and saves the rendered JSON in `TaskStateTable`. Every physical resource name—and any custom CloudWatch `metric_namespace`—must combine **both** `{{random_name()}}` **and** numeric entropy (`{{random_number(...)}}`), preventing birthday collisions across random-order runs and avoiding AWS service deletion cooldowns (such as Amazon SQS's 60-second queue recreation window or AWS Secrets Manager's 7–30 day pending-deletion window):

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

Strict task independence rules also forbid hardcoded physical resource names in CloudFormation templates or Python tests, forbid cross-task directory references and `Fn::ImportValue` cross-stack coupling, reject bogus randomized IAM keys (`iam_role_name`, `instance_profile_name`) in favor of AWS Academy's pre-existing `LabRole`/`LabInstanceProfile`, require paginated AWS list calls (`get_paginator(...)` or token loops) so random-order runs never miss resources past page 1, and require UUID execution suffixes (`uuid.uuid4().hex`) in `test_04_challenge.py` so back-to-back invocations never collide within a 1-second execution-name window.

### 3.2 Two-Tier Student Briefs: `challenge.md` (100% Marks) vs. `instruction.md` (-50% Detailed Guide)

Every task now ships **two distinct, strictly mandatory tool-agnostic briefs** (verified by `ValidationConfig.required_files`, `_validate_challenge_md()`, `review_task_fairness()`, and Gate 2 packaging checks):
- **`challenge.md` (Shown by default — 100% Marks)**: Presents the scenario, target `{{variables}}`, constraints, and observable success criteria *without* giving away step-by-step fix spoilers (so strong students earn full complexity marks—`20`/`40`/`60` pts—by genuinely diagnosing the issue).
- **`instruction.md` (Unlocked voluntarily — `-50%` Marks)**: Follows a **Console-only 3-section Detailed Guide** structure (`## Diagnosis`/`## Overview`, `## Step-by-Step Guide (AWS Management Console)`, and `## Verify Before Submitting`) awarding `10`/`20`/`30` pts on pass—walking students step-by-step through verified AWS Management Console paths while deliberately omitting copy-paste `aws <service> ...` CLI commands so students cannot trivially share CLI one-liners to bypass the hint penalty, while still permitting any AWS tool for grading.

Here is the real `challenge.md` from public [`003_lambda_dynamodb_debug`](https://github.com/wongcyrus/aws-game-rule-sample/tree/main/tests/sample/003_lambda_dynamodb_debug):

```markdown
# Restore Failing Lambda-to-DynamoDB Order Writes

## Scenario
A pre-provisioned order pipeline pairs AWS Lambda function `{{function_name}}` with Amazon DynamoDB table `{{table_name}}`. When incoming order events (`{"order_id": "...", "status": "processed"}`) are sent to `{{function_name}}`, invocations fail and no records are written to `{{table_name}}`.

## Target Resources & Constraints
- **Lambda Function**: `{{function_name}}` (keep the function name, `python3.12` runtime, handler, and existing `LabRole` execution role intact)
- **DynamoDB Table**: `{{table_name}}` (partition key `id`)

## Success Criteria
- Investigate and fix the broken configuration using any tool (AWS Management Console, AWS CLI, SDK, or IaC).
- Invoking `{{function_name}}` with an order event completes with `statusCode: 200` and no function error.
- The processed order item (`id` matching `order_id`, and `status == "processed"`) is persisted in DynamoDB table `{{table_name}}`.
```

And if the student unlocks the **Detailed Guide** (`instruction.md`), they see the exact guided steps—still with zero CloudFormation harness leaks or `LabRoleArn` parameters:

```markdown
# Debug Lambda Writer to Amazon DynamoDB

## Challenge Overview
An Amazon DynamoDB table (`{{table_name}}`) and an AWS Lambda function (`{{function_name}}`)
have already been provisioned in your AWS account, but order writes are failing at runtime.

## Your Task
Inspect the configuration of Lambda function `{{function_name}}` using any method
(AWS Management Console, AWS CLI, SDK, or IaC) and fix its broken setting:

1. Check the **Environment variables** of Lambda function `{{function_name}}`.
2. Update the **`TABLE_NAME`** environment variable so it points to the exact DynamoDB
   table name **`{{table_name}}`** (replacing the wrong value).
3. Keep the function name `{{function_name}}`, handler, runtime (`python3.12`), and existing
   `LabRole` execution role intact.

When you defeat a monster to trigger grading, the grader will send a live test order event
(`{"order_id": "...", "status": "processed"}`) to `{{function_name}}` and verify that the
item is written into DynamoDB table `{{table_name}}`.
```

For comparison, here is the **`modify`** archetype's `instruction.md` from public [`002_sqs_fix_visibility_timeout`](https://github.com/wongcyrus/aws-game-rule-sample/tree/main/tests/sample/002_sqs_fix_visibility_timeout), where `setup.cfn.yaml` pre-provisions an SQS queue with `VisibilityTimeout: 10` and `answer.cfn.yaml` updates it in-place to `60`:

```markdown
# Fix Amazon SQS Visibility Timeout

## Challenge Overview
An Amazon SQS standard queue named `{{queue_name}}` has already been created in your AWS account,
but its **Visibility Timeout** is currently configured too low (`10` seconds) for downstream
workers to finish processing messages cleanly.

## Your Task
Update the existing Amazon SQS queue `{{queue_name}}` using any method (AWS Management Console,
AWS CLI, SDK, or IaC) so that:
- **Queue Name**: `{{queue_name}}`
- **Visibility Timeout**: **`60` seconds**

Do **not** delete and recreate the queue with a different name—simply modify the `VisibilityTimeout`
setting on `{{queue_name}}` to `60`, then defeat a monster to verify your change.
```

### 3.3 `setup.cfn.yaml` vs. `answer.cfn.yaml` vs. `wrong_answer.cfn.yaml`

All three CloudFormation templates share the exact same `OrdersTable` (`AWS::DynamoDB::Table`) and `OrderWriterFunction` (`AWS::Lambda::Function`) using `Parameter LabRoleArn` (never creating forbidden IAM roles in AWS Academy). The **only** difference is the Lambda environment variable:

| Template | `TABLE_NAME` Value | Purpose |
| --- | --- | --- |
| `setup.cfn.yaml` | `wrong-table-name` | Pre-provisioned broken environment on Turn 1 (`setup` → `ready`) |
| `answer.cfn.yaml` | `'{{table_name}}'` | Automated build-time calibration fix via `cfn.update_stack()` (`answer_mode: "update_setup"`) |
| `wrong_answer.cfn.yaml` | `still-wrong-table` | Deployable near-miss proving the grader rejects a still-broken configuration |

```yaml
# Excerpt from setup.cfn.yaml (answer.cfn.yaml changes line 30 to '{{table_name}}')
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

### 3.4 `test_02_ready.py`, `test_04_challenge.py` & `test_05_check.py`

Instead of merely reading static JSON configuration, `debug` missions exercise **three distinct runtime verification phases**:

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

### 3.5 Strict CFN-First `test_06_cleanup.py` Contract

Random-order classroom runs fail fast if cleanup leaves orphaned resources behind—or worse, if `test_06_cleanup.py` deletes CloudFormation-managed resources out from under CloudFormation before `delete_task_stacks()` runs (causing `DELETE_FAILED` races or masking broken stack teardown). Every generated task therefore follows a **strict 3-stage CFN-first cleanup contract**:

1. **Stage 1 — Pre-Stack (Non-CFN Data & Active Runs Only)**: Before calling `delete_task_stacks(json_input)`, code may *only* clear non-CFN data contents or stop active executions that would otherwise block CloudFormation deletion—for example, emptying S3 object versions/delete markers, deleting ECR images via `batch_delete_image`, stopping running Step Functions or Glue executions, or cancelling Secrets Manager rotation (`cancel_rotate_secret`). **Never** delete CFN-managed AWS resources (buckets, tables, queues, functions, repos, state machines, APIs, etc.) before `delete_task_stacks()`.
2. **Stage 2 — Primary Stack Teardown (`delete_task_stacks` + `DELETE_FAILED` Fallback Retry)**: Let `delete_task_stacks(json_input)` delete the task's CloudFormation stacks first. If student-added external attachments trigger a `DELETE_FAILED`, detach them only inside an `except` fallback handler and retry `delete_task_stacks(json_input)`.
3. **Stage 3 — Post-Stack Unmanaged Side Effects & `create`-Task Idempotent Teardown**: After stack deletion, clean up runtime side effects that CloudFormation never tracks—such as auto-created `/aws/lambda/*` CloudWatch log groups and Secrets Manager secrets scheduled for pending deletion (`delete_secret(..., ForceDeleteWithoutRecovery=True)`). For empty-setup **`create`** tasks (where students built resources directly outside `setup.cfn.yaml`), also idempotently delete all student-created resources via `boto3` (ignoring `NotFound` errors) so both live gameplay and `SKIP_ANSWER_TESTS=True` runs leave the AWS account spotless:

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

### 3.6 Mandatory 3-Mode Live Verification, JUnit Wait-Time Capture & Metadata Gate 1

`wrong_answer.cfn.yaml` is **mandatory** for every newly generated mission (statically checked by `cfn-lint`, Academy policy, portability, and non-identity to `answer.cfn.yaml`). Before `aws-game-rule-builder` ever accepts a newly generated mission into `aws-game-rule-private/tests/game01/`, it runs **three separate live pytest executions** against Account B with `--junitxml` and an isolated per-task/per-phase `AWS_GAME_SESSION_SEED`:

| Verification Mode | Command / Flag | Required Outcome | Bug Class It Catches & Telemetry Captured |
| --- | --- | --- | --- |
| **1. Positive Proof** | `answer.cfn.yaml` | `test_01`–`test_06` all **PASS** | Broken CFN, missing IAM permissions, race conditions, assertion typos; captures measured `setup_seconds_estimate`, `check_seconds_estimate`, and `cleanup_seconds_estimate` from JUnit XML |
| **2. Empty / Unfixed Proof** | `SKIP_ANSWER_TESTS=True` | `test_03` **SKIPPED**, `test_04` or `test_05` **FAILED**, `test_06` **PASSED** | Vacuous tests that pass when the student did nothing, or non-idempotent cleanups that crash when resources were never created; captures measured `check_fail_seconds_estimate` |
| **3. Mandatory Near-Miss Trap Proof** | `ANSWER_TEMPLATE_FILE=wrong_answer.cfn.yaml` | `test_03` **PASSED**, `test_04` or `test_05` **FAILED**, `test_06` **PASSED** | Weak graders that only check whether a resource exists instead of checking required properties/behavior |

**Mandatory `challenge.md`, Console-Only Detailed Guides, Complexity `marks` & Measured `metadata.json` Gates (Gate 1 & Gate 2)**:
- Every task must ship a non-empty `challenge.md` (`ValidationConfig.required_files` + `_validate_challenge_md()` + `review_task_fairness()`), a Console-only 3-section `instruction.md` with zero copy-paste CLI commands, and a `metadata.json` containing a clean heading title (`_extract_instruction_title()` falls back cleanly to `challenge.md` H1 when `instruction.md` opens with `## Diagnosis`), strict even integer check-only complexity `marks >= 2` (defaults: `beginner=20`, `intermediate=40`, `advanced=60`), and 4 live-measured wait estimates extracted from 3-mode JUnit XML (`setup_seconds_estimate`, `check_seconds_estimate`, `check_fail_seconds_estimate`, `cleanup_seconds_estimate`) with `live_pytest_junit` provenance.
- `workflow/runner.py` enforces **`validate_task_metadata_file(..., require_measured=True)`** (Gate 1) before accepting any generated task, backed offline by `static_tests/test_metadata_static.py` (**`48 / 48`** total offline static tests in the public sample pack) and enforced again at upload/CDK synth time (Gate 2: `upload_game_source.py` + `validateRulePackMetadata`).
- **Portable Hybrid Strands `AgentSkills` & Pure-VPC Labs (`skills/`, `agents/skill_loader.py`, `scripts/sync_aws_skills.py`)**: Generator and Fixer load repo-local playbooks ([`aws-game-cfn`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/skills/aws-game-cfn/SKILL.md) and [`aws-game-vpc`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/skills/aws-game-vpc/SKILL.md)) alongside **9 curated, non-conflicting official AWS skills** (`aws/agent-toolkit-for-aws`, fetched with one stdlib-only command `python scripts/sync_aws_skills.py` on fresh machines while excluding conflicting `aws-cloudformation` and `aws-networking` defaults) plus a traversal-safe `read_skill_reference` tool. Combined with `$0` VPC validators (banning Lambda `VpcConfig` Hyperplane ENIs, `NatGateway`/`EIP`, `sg-*` `GroupName`, duplicate NACL `(RuleNumber, Egress)`, integer NACL `Protocol`, direct `perm.get("CidrIp")`, and `session.json` self-referencing `*_id` placeholders), **7 new live-verified VPC networking labs** (`215`, `218`, `221`, `224`, `227`, `230`, `233`) expanded our private `game01` pack to **37 live-verified missions across 8 AWS categories** (`458 / 458` offline static tests, **`0` leftover stacks/VPCs**; [AWS Academy Constraints & Migration Guide](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/docs/AWS_ACADEMY_CONSTRAINTS_AND_MIGRATION.md) documents every Academy guardrail and future multi-account migration step).
- **Verified Live Scale Milestones**: Every task in the 30-task baseline (`90 / 90` live Account B runs) and the 7 new VPC tasks (`21 / 21` live Account B runs) passed all 3 live verification modes cleanly with **`0` leftover `aws-game-*` stacks or VPCs**, alongside all 3 public sample tasks (`001`: `20` pts / `1s`/`1s`/`66s`, `002`: `20` pts / `72s`/`1s`/`66s`, `003`: `20` pts / `34s`/`2s`/`19s`) passing **`48 / 48`** offline static, metadata, harness-isolation, and cleanup-contract tests.

---

## 4. Beyond Empty Setups: Balancing `create`, `modify`, and `debug` Archetypes + Live `$10` Batch Results

Early generated tasks all shared one weakness: `setup.cfn.yaml` was always empty (`Resources: {}`), turning every mission into *"create resource X from scratch."* In our earlier Kubernetes grader design, `setup` deployed a broken pod/service and `answer` patched it via `kubectl apply`. On AWS CloudFormation, a second `create_stack` cannot modify a resource already owned by `setup.cfn.yaml` without colliding on physical resource names.

We solved this by adding **`"answer_mode": "update_setup"`** (`_update_stack()` in [`helper/aws_cfn_helper.py`](https://github.com/wongcyrus/aws-game-rule-sample/blob/main/helper/aws_cfn_helper.py))—CloudFormation's exact equivalent of `kubectl apply`—which calls `cfn.update_stack()` in-place against `stack_name` (and cleanly tolerates `"No updates are to be performed"`). Combined with `test_02_ready.py` and `test_04_challenge.py`, the public Sample Pack now showcases **all three mission archetypes**:

| Archetype | Public Sample Mission | `setup.cfn.yaml` | `answer_mode` | Grading Flow |
| --- | --- | --- | --- | --- |
| **`create`** | [`001_sqs_queue_basic`](https://github.com/wongcyrus/aws-game-rule-sample/tree/main/tests/sample/001_sqs_queue_basic) | Empty (`Resources: {}`) | Default (separate `answer_stack_name`) | Student creates SQS queue from scratch → `test_05_check.py` verifies live queue |
| **`modify`** | [`002_sqs_fix_visibility_timeout`](https://github.com/wongcyrus/aws-game-rule-sample/tree/main/tests/sample/002_sqs_fix_visibility_timeout) | Pre-creates SQS queue with `VisibilityTimeout: 10` | `"update_setup"` (`_update_stack` sets `60`; `wrong_answer` sets `30`) | `test_02_ready.py` confirms queue exists → student updates timeout to `60` → `test_05_check.py` verifies `VisibilityTimeout == 60` |
| **`debug`** | [`003_lambda_dynamodb_debug`](https://github.com/wongcyrus/aws-game-rule-sample/tree/main/tests/sample/003_lambda_dynamodb_debug) | Pre-creates DynamoDB + Lambda with `TABLE_NAME=wrong-table-name` | `"update_setup"` (`_update_stack` fixes `TABLE_NAME`) | `test_02_ready.py` waits for both → student fixes `TABLE_NAME` → `test_04_challenge.py` invokes Lambda → `test_05_check.py` reads DynamoDB (`ConsistentRead=True`) |

Inside `aws-game-rule-builder`, four guardrails keep generated packs syllabus-aligned, balanced, and safe for student classrooms:
- **Instructor-Directed Topic Steering (`--direction`, `--direction-file`, `--services`, `--task-type`)**: Instructors can steer autonomous generation toward a specific week's syllabus (for example `--direction "AWS VPC networking labs: public/private subnets, route tables, and stateless Network ACL (NACL) rules" --services vpc,subnet,nacl,route-table --task-type debug`, or the matching `AWS_RULE_*` `.env` variables). When active, `generate_task_idea()` injects a mandatory `INSTRUCTOR DIRECTION` block, suppresses the automatic underrepresented-service nudge, and runs a **fail-closed deterministic `check_direction_alignment()` on-topic gate** (with AWS networking/service synonym support such as `nacl` ↔ `network acl`, `sg` ↔ `security group`, `route-table` ↔ `route table`) that rejects and retries off-topic proposals *before* spending downstream Coder budget.
- **Hard Archetype Balancing (`workflow/idea_generator.py`)**: `_compute_archetype_coverage()` tracks `task_type` (`create`, `modify`, `debug`) across `task_ideas_memory.json` and rejects any over-represented archetype whenever `max - min >= 2`, forcing the Idea Agent to rotate across all three types as well as all 18 AWS Academy curriculum services (when no explicit `--task-type` override is set).
- **3-Tier Semantic Deduplication (`agents/task_dedup.py`)**: Rejects duplicate or paraphrased mission ideas using normalized title matching, token Jaccard overlap (`>= 0.65`), and Bedrock `amazon.titan-embed-text-v2:0` 512-dim cosine similarity (`>= 0.70`, cached atomically in `task_embeddings.json`).
- **Encoded AWS Academy Learner Lab Guardrails (`agents/academy_policy.py`)**: Statically enforces `VocLabPolicy1`, `VocLabPolicy2`, and `VocLabPolicy3` (regions restricted to `us-east-1` / `us-west-2`; zero IAM role/policy creation—must use pre-provisioned `LabRole` / `LabInstanceProfile`; blocks CodeBuild, S3 Object Lock, EC2 spot/cluster/oversized instances, EBS `>100 GB` or PIOPS, ASG `>4`, and oversized RDS classes).

### Live `$10` Balanced Generation Run: 6 Brand-New Verified `modify` & `debug` Missions

To verify archetype balancing end-to-end against real AWS Academy Account B, we ran a `$10` capped generation sweep against our private `game01` pack (which previously had `9 create / 0 modify / 0 debug` tasks). Hard archetype balancing steered **100% of the new batch (`6 / 6` passing tasks)** into non-empty `setup.cfn.yaml` + `"answer_mode": "update_setup"` missions:

| Generated Mission ID | Student-Facing Title | Archetype | `setup.cfn.yaml` | `test_04_challenge.py` | Direct Cost |
| --- | --- | --- | --- | --- | ---: |
| `143_sns_debug_beginner` | *Debugging an SNS Topic That Never Triggers Lambda* | `debug` | Non-empty (`update_setup`) | Yes (live SNS publish → Lambda logs) | `$0.87` |
| `149_ssm_automation_beginner` | *AWS SSM Automation Runbook Modification Task* | `modify` | Non-empty (`update_setup`) | No | `$1.99` |
| `152_ecr_debug_beginner` | *Amazon ECR Repository Configuration Debug Challenge* | `debug` | Non-empty (`update_setup`) | Yes | `$1.02` |
| `155_rds_modify_beginner` | *Fix a Misconfigured Amazon RDS Parameter Group* | `modify` | Non-empty (`update_setup`) | No | `$1.52` |
| `158_efs_debug_beginner` | *Amazon EFS Lifecycle Management Debug Task* | `debug` | Non-empty (`update_setup`) | Yes | `$0.84` |
| `161_s3_lifecycle_modify` | *Amazon S3 Lifecycle Policy Modification* | `modify`/`debug` | Non-empty (`update_setup`) | Yes | `$1.06` |

- **Resulting Pack Balance**: `game01` expanded to **18 verified missions** (`9 create / 5 modify / 4 debug`), passing **`54 / 54` offline static tests in `2.91s`** with **`0` leftover `aws-game-*` stacks** in Account B after a clean budget-cap stop.

---

## 5. Packaging Generated Missions for Classroom Deployment

Once `aws-game-rule-builder` verifies a mission across all three live Account B modes (`answer` PASS, `SKIP_ANSWER_TESTS=True` FAIL, `wrong_answer.cfn.yaml` FAIL) and saves it to the target repository, packaging it for **The Legend of AWS Warrior V2** stays completely decoupled from generation:

![Offline-to-Online Rule Pack Supply Chain](../images/aws_warrior_v2_part7_rule_pack_supply_chain_diagram.jpg)

- **Public Sample Pack (`sources/sample.zip`)**: Bundled automatically from [`aws-game-rule-sample`](https://github.com/wongcyrus/aws-game-rule-sample) at `cdk deploy` time (`prune: false` so uploaded private packs are never deleted), showcasing `001` (`create`), `002` (`modify`), and `003` (`debug`).
- **Private Assignment Packs (`sources/game01.zip`)**: Uploaded directly from `aws-game-rule-private` via `upload_game_source.py` and registered in `GameSourceTable` / `GraderConfigTable`—so assignment answers (`answer.cfn.yaml`) never appear in any public repository.
- **Clean Runtime Boundary**: The generated 12-file contract (`conftest.py` reading `AWS_GAME_SESSION_JSON`, `setup.cfn.yaml`, `test_02_ready.py`, optional `test_04_challenge.py`, `test_05_check.py`, `test_06_cleanup.py`) runs identically both during offline pytest verification in `aws-game-rule-builder` and inside the separate live gameplay backend of [`The-Legend-of-AWS-Warrior`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior).

---

## 6. Related Repositories

| Repository | Visibility | Role |
| --- | --- | --- |
| [`aws-game-rule-builder`](https://github.com/wongcyrus/aws-game-rule-builder) | Public | Strands Python multi-agent workflow generating and dual-account verifying 12-file hands-on AWS missions |
| [`aws-game-rule-sample`](https://github.com/wongcyrus/aws-game-rule-sample) | Public | Public 3-archetype reference pack (`001` create, `002` modify, `003` debug), portable `conftest.py`, `helper/aws_cfn_helper.py`, and `static_tests/` |
| [`The-Legend-of-AWS-Warrior`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior) | Public | 3D Action RPG frontend (`game-v2.html`), native Python 3.14 Platform APIs & Durable Stateful Grader (`src/StatefulGrader`), and AWS CDK infrastructure |
| `aws-game-rule-private` | Private | Private assignment missions (`tests/game01/`), `task_ideas_memory.json`, `task_embeddings.json`, and `task_lessons.json` |
