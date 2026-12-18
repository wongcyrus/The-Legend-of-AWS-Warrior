# AWS Academy Learner Lab Constraints & Migration Guide

> **Implementation Status Update (2026-12-17):** Phase 2 (`The-Legend-of-AWS-Warrior` platform & frontend generalization) is now **implemented and live**. The platform supports **AWS Academy 4h `ASIA*` keys**, **zero-key Cross-Account IAM Roles** (`sts:AssumeRole` with per-student `ExternalId` via [`web-game/resources/templates/account-b-role.cfn.yaml`](../web-game/resources/templates/account-b-role.cfn.yaml)), and **tokenless `AKIA*` IAM keys**, alongside pack-level `targetEnvironment` (`aws_academy` | `aws_free_plan` | `any`) enforcement and Teacher Admin account unbinding with permanent history. See [**Part 6**](blog/PART6_SERVERLESS_DURABLE_STATEFUL_GRADER.md) (Cross-Account IAM Roles & `targetEnvironment`) and [**Part 8**](blog/PART8_ZERO_PII_AUTH_PASSKEYS_AND_TEACHER_ADMIN.md) (Teacher Admin Unbinding & Permanent History) for the full architecture walkthrough.

| Student Zero-Key Cross-Account Role Setup | Teacher Admin Lab Pack `targetEnvironment` Control |
| :---: | :---: |
| ![AWS Free Plan Role Setup](images/part12_screen_02_free_plan_role_setup.jpg) | ![Teacher Admin Lab Packs Target Environment](images/part12_screen_07_admin_lab_packs_env.jpg) |

## Executive Verdict

**No unmaintainable hacks or hidden account hardcodes exist in the core platform.** The Durable Stateful Grader, WebSocket execution engine, task validation pipeline, Jinja session rendering, and 3-stage CFN-first cleanup architecture are **account-type agnostic**.

Every AWS Academy Learner Lab (`voclabs`) assumption across the 4-repository ecosystem is cleanly isolated into **5 bounded areas**:

1. **4-Hour STS Session & Mandatory `SessionToken` Enforcement**: Requiring `aws_session_token` (`ASIA*`) in both builder config and student registration APIs/UI, plus a 4-hour countdown timer.
2. **Pre-existing `LabRole` & `LabInstanceProfile` IAM Defaults**: Forwarding `arn:aws:iam::<account_id>:role/LabRole` (`LabRoleArn`) and `"LabInstanceProfile"` (`LabInstanceProfileName`) because Learner Lab blocks IAM creation.
3. **`academy_policy.py` VocLabs Guardrails**: Restricting CFN generation/linting to `us-east-1`/`us-west-2`, banning IAM/KMS/Route53/CodeBuild/Organizations/VPN/Fleet resource types, and capping EC2/RDS/EBS/ASG/Glue/Redshift sizes and features (`vockey`, PIOPS, Enhanced Monitoring, Object Lock, Vault Lock).
4. **Builder Prompts, Baseline Lessons, Validator Rules & Repo Skills**: System prompts (`aws-game-cfn`, `aws-game-vpc`, `task_lessons.py`) teaching the generator not to create `AWS::IAM::Role` or invent random role keys in `session.json`.
5. **Frontend (`web-game/`) UI Copy & Paste Validation**: Learner Lab wording, `[default]` 3-field INI validation requiring `aws_session_token`, and the top-bar 4-hour session pill.

---

## 1. Complete 4-Repo Inventory of AWS Academy Assumptions

### 1.1 `aws-game-rule-builder`

| Component / File | Symbol / Lines | What Is Specific to AWS Academy | Why It Exists | How to Remove / Generalize |
|---|---|---|---|---|
| `agents/academy_policy.py` | `ALLOWED_REGIONS = ("us-east-1", "us-west-2")` (L4) | Restricts builder validation & preflight to Virginia and Oregon. | AWS Academy Learner Lab only permits `us-east-1` and `us-west-2`. | Make `ALLOWED_REGIONS` configurable via env (`AWS_ALLOWED_REGIONS`) or disable region check under `AWS_ACCOUNT_PROFILE=standard`. |
| `agents/academy_policy.py` | `FORBIDDEN_CFN_RESOURCE_TYPES` (L6–22) | Blocks `AWS::IAM::{User,Group,Role,Policy,ManagedPolicy,AccessKey,InstanceProfile}`, `AWS::Organizations::`, `AWS::Account::`, `AWS::CodeBuild::`, `AWS::EC2::{EC2Fleet,SpotFleet}`, `AWS::Route53::HostedZone`, `AWS::KMS::Key`, `AWS::EC2::VPNConnection`. | VocLabs SCP denies IAM entity/policy creation and these resource types. | Keep as an `academy` profile rule set; switch to an empty or custom deny-list under `AWS_ACCOUNT_PROFILE=standard` / `sandbox`. |
| `agents/academy_policy.py` | Size/feature caps & `check_academy_cfn_policy()` (L24–41, L73–266) | Enforces `ALLOWED_EC2_SIZES` (`nano..large`), `ALLOWED_RDS_SIZES` (`nano..medium`), `MAX_EBS_VOLUME_SIZE_GB=100`, `ALLOWED_EBS_VOLUME_TYPES`, `MAX_SAFE_ASG_CAPACITY=4`, `ALLOWED_GLUE_WORKERS` / `MAX_GLUE_WORKERS=10`, `ALLOWED_REDSHIFT_NODE_TYPE` / `MAX_REDSHIFT_NODES=2`; blocks `KeyName: vockey`, non-`default` EC2 tenancy, `cluster` placement, `spot` instances, non-lowercase RDS `Engine`, RDS `io1`/`io2` PIOPS, RDS Enhanced Monitoring (`MonitoringInterval > 0`), CloudTrail CW Logs, S3 `ObjectLockEnabled`, and Glacier `LockPolicy`. | Hard VocLabs SCP/budget limits in AWS Academy Learner Lab (`$50` lab budget). | Gate `check_academy_cfn_policy()` behind `AWS_ACCOUNT_PROFILE=academy`; keep optional cost caps separately if desired. |
| `agents/academy_policy.py` | `format_concise_policy_prompt()` (L269–284) | Injects Academy rules into Idea/Generator/Fixer prompts. | Prevents LLMs from generating `AWS::IAM::Role` or oversized resources that fail live deploy. | Swap prompt helper based on `AWS_ACCOUNT_PROFILE` (`format_policy_prompt(profile)`). |
| `agents/config.py` | `AwsAcademySessionConfig`, `load_academy_session_config()`, `ACADEMY_CONFIG`, `ValidationConfig.restricted_cfn_resource_types` (L187–246, L273, L336) | Requires non-empty `SessionToken` (`awsTestConfig.json` or `ACADEMY_AWS_SESSION_TOKEN`); defaults `restricted_cfn_resource_types` to `FORBIDDEN_CFN_RESOURCE_TYPES`. | Account B uses 4-hour temporary VocLabs STS credentials. | Allow optional `SessionToken`, named `AWS_PROFILE` / host credentials, or `AssumeRole` ARN in Account B config (`AwsTargetSessionConfig`). |
| `workflow/preflight.py` | `is_expired_token_error()` (`voc-cancel-cred`), `run_aws_preflight_check()` | Checks `cfg.region_name not in ALLOWED_REGIONS`; recognizes VocLabs `policy/voc-cancel-cred` deny message; defaults `lab_role_arn` fallback to `arn:aws:iam::{account_id}:role/LabRole` when `LAB_ROLE_ARN` / `AWS_GAME_ROLE_ARN` is unset. | Detects expired 4-hour Learner Lab sessions and resolves pre-existing `LabRole`. | Keep `voc-cancel-cred` check (harmless on standard accounts), skip `ALLOWED_REGIONS` check in `standard` mode, and read `LAB_ROLE_ARN` dynamically. |
| `agents/aws_task_validator.py` | `_FORBIDDEN_RANDOM_IAM_KEYS` (L233–243), `_dummy_session_context()` (L281), `_validate_session_jinja_rendering()` (L766), `_validate_session_randomization()` (L807–815), `_check_cfn_file()` (L1686–1690) | Rejects randomized `iam_role_name`/`instance_profile_name` in `session.json`; injects dummy `lab_role_arn` (`.../role/LabRole`); runs `check_academy_cfn_policy()` and `cfnlint.lint(..., regions=list(ALLOWED_REGIONS))`; `_CFN_IN_INSTRUCTION_RE` (L35) blocks leaking CFN param names `LabRoleArn`/`LabInstanceProfileName`. | Prevents tasks from failing in AWS Academy due to invented IAM role names or unsupported regions/resources. | Gate Academy policy checks and multi-region lint list by profile; allow self-managed `AWS::IAM::Role` tasks when `AWS_ACCOUNT_PROFILE=standard`. |
| `agents/aws_task_idea_agent.py`, `aws_task_generator_agent.py`, `aws_task_fixer_agent.py`, `aws_task_reviewer_agent.py`, `task_lessons.py`, `skills/aws-game-{cfn,vpc}/SKILL.md` | Prompt strings, `iam`/`vpc` baseline lessons, `LabRole`/`LabInstanceProfile` wording | Instructs agents never to define `AWS::IAM::*`, always pass `LabRoleArn` / `LabInstanceProfileName`, and mention `LabRole`/`LabInstanceProfile` directly in student docs. | Aligns generated tasks with Learner Lab rules so tasks pass Attempt 1 cleanly. | Conditionally inject IAM-allowed instructions when `AWS_ACCOUNT_PROFILE=standard`. |

### 1.2 `The-Legend-of-AWS-Warrior`

| Component / File | Symbol / Lines | What Is Specific to AWS Academy | Why It Exists | How to Remove / Generalize |
|---|---|---|---|---|
| `src/StatefulGrader/platform_api/app.py` | `AWS_ACADEMY_SESSION_SECONDS = 4 * 3600` (L77), `handle_awsaccount_get()` (L370–432), `handle_awsaccount_post()` (L595–641) | Strictly requires non-empty `aws_session_token` (`SessionToken`); assumes temporary `ASIA*` keys expire 4 hours after save (`labDurationSeconds: 14400`). | Students paste temporary `[default]` STS keys from the AWS Academy VocLabs portal. | Make `aws_session_token` optional (needed for `ASIA*`, omitted for `AKIA*` IAM User keys) and add a Role ARN + External ID / AWS Organization / Identity Center mode so students never paste raw keys. |
| `src/StatefulGrader/common/aws_credentials.py` | `_EXPIRED_TOKENS` (`"voc-cancel-cred"`, L18), `StudentAwsCredentials.lab_role_arn` (L40–41), `verify_student_aws_credentials()` (L50–67), `build_isolated_pytest_env()` (L102–111) | Hardcodes `f"arn:aws:iam::{self.account_id}:role/LabRole"` property and Academy-specific error message; checks `"voc-cancel-cred"` substring. *(Note: `session_token or None` and `if creds.session_token:` ALREADY handle empty session tokens cleanly.)* | Standardized Account B subprocess credential isolation. | Read `LAB_ROLE_ARN` / role name from `GraderConfigTable` or assume-role config instead of hardcoding `:role/LabRole`; generalize UI error text. |
| `src/StatefulGrader/common/database/repositories.py` | `AwsAccountRepository.get_credentials()` (L76–99) | Error strings say `"AWS Academy account"` / `"AWS Academy credentials"`. *(Already validates only `access_key` and `secret_key`, allowing empty `session_token`.)* | Student error messages when Account B isn't registered yet. | Update copy to account-agnostic wording (`"No target AWS account registered"`). |
| `src/StatefulGrader/common/session.py` | `generate_session()` (L78) | Falls back to `f"arn:aws:iam::{account_id}:role/LabRole"` if `lab_role_arn` is omitted. | Provides default `{{lab_role_arn}}` variable for Jinja rendering. | Resolve fallback role from configurable `GraderConfigTable` or env var. |
| `src/StatefulGrader/common/cfn_monitor.py` | `deploy_cfn_stack()` / stack creation kwargs (L271–279) | Passes `"LabRoleArn"` and hardcoded `"LabInstanceProfileName": "LabInstanceProfile"` whenever declared in template `Parameters`. | Existing tasks declare those two CFN parameters for Learner Lab compatibility. | Read configurable default instance profile name from `GraderConfigTable` / `session_data` (`LAB_INSTANCE_PROFILE_NAME`). |
| `web-game/v2/account-api.js` | INI parser (`L5–14`, `L123`) | Rejects pasted `[default]` credentials unless all 3 keys (`aws_access_key_id`, `aws_secret_access_key`, `aws_session_token`) are present. | Prevents students from pasting truncated VocLabs credential blocks. | Require `aws_session_token` only when `aws_access_key_id` starts with `ASIA` (temporary STS) — allow 2-key IAM User (`AKIA*`) blocks or Role ARN registration. |
| `web-game/v2/main.js`, `web-game/v2/npc-dialogue.js`, `web-game/game-v2.html`, `web-game/tasks.html`, `web-game/marks.html` | `#aws-session-pill`, dialogs, labels, NPC hints | Displays 4-hour Learner Lab timer (`Est. ~Xh Ym remaining (4h Learner Lab max)`), Academy labels, and 4h token reminder dialogue. | Helps students notice expired 4-hour Learner Lab tokens before wasting a grading run. | Hide 4h countdown when `isTemporary === false` (permanent/STS-assumed account) and replace Academy-specific strings with generic sandbox/account text. |

### 1.3 `aws-game-rule-sample` & `aws-game-rule-private`

| Component / File | Symbol / Lines | What Is Specific to AWS Academy | Why It Exists | How to Remove / Generalize |
|---|---|---|---|---|
| `conftest.py` (both repos) | `_resolve_aws_identity()` (L84–109, L146) | Falls back to `f"arn:aws:iam::{account_id}:role/LabRole"` only when neither `LAB_ROLE_ARN` nor `AWS_GAME_ROLE_ARN` is set. | Lets local `pytest` runs work seamlessly on Learner Lab. | Already overridable via `LAB_ROLE_ARN` / `AWS_GAME_ROLE_ARN` env vars — zero hard blocker! |
| `helper/aws_cfn_helper.py` (both repos) | `deploy_setup()` (L391–394), `deploy_answer()` (L447–450) | Forwards `"LabRoleArn": json_input.get("lab_role_arn", "")` and hardcoded `"LabInstanceProfileName": "LabInstanceProfile"`. | Feeds pre-existing EC2/Lambda IAM assets into CFN templates. | Allow `LAB_INSTANCE_PROFILE_NAME` / `json_input.get("lab_instance_profile_name", "LabInstanceProfile")` override. |
| `static_tests/test_task_independence_and_cleanup.py` (both repos) | `iam_role_name` check (L695–708) | Rejects invented randomized `iam_role_name` in `session.json`, instructing to use `LabRole` / `LabRoleArn`. | Prevents broken tasks in Learner Lab. | Make opt-out via profile flag if future tasks create custom IAM roles cleanly with `CAPABILITY_NAMED_IAM`. |
| Existing Task Packs (`tests/sample/`, `tests/game01/`) | **24 / 33** committed tasks (`003` in sample; `23/30` in private) | Reference pre-existing `LabRole` (`Parameter LabRoleArn`) or `LabInstanceProfile` (`125_ec2_ssm_beginner`) in `challenge.md`, `instruction.md`, CFN templates, and assertion messages (`104`, `110`). | IAM creation is forbidden in AWS Academy. | **Zero tasks hardcode an account ID or fixed ARN** — `110_ecr_beginner/test_05_check.py` reads `json_input.get('lab_role_arn', '')` dynamically. Providing `LabRole` + `LabInstanceProfile` (or configurable overrides) keeps all 33 tasks working unchanged. |

---

## 2. Borderline Cost & Speed Guardrails (Optional to Relax Later)

These two checks in `aws-game-rule-builder` are partly motivated by Learner Lab limits and partly by general classroom speed and `$` budget:

1. **`AWS::EC2::NatGateway` and `AWS::EC2::EIP` Ban (`agents/aws_task_validator.py` L1541–1585)**: Blocks NAT Gateways and Elastic IPs because Learner Lab has strict EIP quotas *and* NAT Gateways add 2–3 minutes per deploy/delete plus hourly billing. You can keep this ban on standard accounts if you want fast (`~15–25s`), `$0` VPC control-plane labs, or relax it if you later want NAT Gateway labs on a paid sandbox.
2. **Avoiding Slow (`>5 min`) Resources in `BEGINNER` Tasks (`aws_task_generator_agent.py` L23, `task_lessons.py` L39–42)**: Avoids `AWS::RDS::DBInstance` in `BEGINNER` tiers because RDS provisioning takes 5–10+ minutes (hurting classroom UX regardless of account type).

---

## 3. What Is NOT an AWS Academy Hack (Keep on ALL AWS Accounts)

Do **NOT** remove these architectural safeguards when migrating away from AWS Academy — they protect **every** AWS account (Organizations sandboxes, IAM sandbox accounts, multi-student classroom accounts, Event Engine / Workshop Studio):

- **Ban on `AWS::Lambda::Function` `VpcConfig` (`agents/aws_task_validator.py` L1571–1577)**: AWS Lambda **Hyperplane ENIs** take **10–25+ minutes** to detach on **every** AWS account (this caused a real 300s `DELETE_IN_PROGRESS` timeout in `215` during testing), breaking both pytest cleanup and the 15-minute StatefulGrader Lambda.
- **Dual-Account Credential-Stripped Subprocess Isolation (`aws_credentials.py` L79–115)**: Never mixes Account A platform/grader credentials with Student Account B task execution (`AWS_PROFILE`, ECS/EKS metadata, web identity vars are explicitly stripped).
- **Deterministic Per-Task / Per-Attempt Session RNG (`common/session.py`)**: Prevents SQS 60-second recreation cooldowns and bucket/queue collisions across students or retries (`r{attempt}`).
- **Zero-Hardcoding Multi-Account & Multi-Region Portability (`aws_task_validator.py`)**: No hardcoded 12-digit account IDs, region strings, AZs, literal ARNs, or pre-existing `ami-*`/`vpc-*`/`subnet-*` IDs (`AWS::AccountId`, `AWS::Region`, `Fn::GetAZs` used throughout).
- **Jinja2 `StrictUndefined` `session.json` + Randomized `tag:Name` Lookups**: Prevents self-referencing `*_id` placeholders and ensures 100% independent random-order execution.
- **Strict 3-Stage CFN-First Cleanup (`test_06_cleanup.py`)**: Pre-stack data-only clear -> `delete_task_stacks` (no `DeletionPolicy: Retain` orphans!) -> post-stack `/aws/lambda/*` logs & `ForceDeleteWithoutRecovery=True` secrets + `create`-task boto3 cleanup.
- **EC2/CFN API Gotchas Caught Live**: No `sg-*` `GroupName`, explicit `Egress: false`/`true` on `NetworkAclEntry`, string `Protocol` (`'6'`, `'17'`, `'-1'`) in `describe_network_acls()`, `IpRanges[].CidrIp` in `describe_security_groups()`, paginated `_failure_events()`, and `botocore` offline exception/paginator validation.
- **Two-Tier Scoring (`challenge.md` 100% vs. Console-only `instruction.md` -50%) & Measured `metadata.json`**: Platform pedagogy and anti-cheating design independent of AWS account type.

---

## 4. Phased Removal & Migration Roadmap (AWS Academy -> Other AWS Accounts)

### Phase 0: Day-1 Zero-Code Compatibility on Any New AWS Account

All **33 existing tasks** (`3` sample + `30` private) already work **as-is** on any standard AWS account, AWS Organizations sandbox account, or AWS Workshop Studio account if you provision:

1. One IAM role matching the configured role name (default `LabRole`) trusting Lambda/SSM/Glue/StepFunctions/EventBridge/API Gateway with appropriate sandbox permissions (or set `LAB_ROLE_ARN` / `AWS_GAME_ROLE_ARN` in pytest / Grader env).
2. One EC2 Instance Profile named `LabInstanceProfile` (for EC2/SSM tasks like `125_ec2_ssm_beginner`).

*Note: Standard `AWSAccessKeyId`/`AWSSecretAccessKey` IAM User credentials work in backend subprocess execution as long as validation allows an empty `SessionToken` (Phase 2 below).*

### Phase 1: Parameterize `aws-game-rule-builder` (`AWS_ACCOUNT_PROFILE`)

1. Introduce `AWS_ACCOUNT_PROFILE="academy"` (default) | `"standard"` | `"sandbox"` in `agents/config.py`:
   - In `agents/academy_policy.py`: move region/resource restrictions into a profile config object; when `standard`:
     - Set `ALLOWED_REGIONS` from `AWS_ALLOWED_REGIONS` (or allow general regions such as `us-east-1`, `us-west-2`, `ap-southeast-1`, `eu-west-1`).
     - Stop blocking `AWS::IAM::*`, `AWS::KMS::Key`, `AWS::Route53::HostedZone`, `AWS::CodeBuild::*`, Spot, EBS > 100 GB, and PIOPS.
   - In `agents/config.py`: allow `AwsTargetSessionConfig` to accept optional `SessionToken`, named CLI profile (`ACADEMY_AWS_PROFILE` -> `TARGET_AWS_PROFILE`), or STS `AssumeRole` (`TARGET_ROLE_ARN` + `ExternalId`) instead of requiring `SessionToken` unconditionally.
   - In `workflow/preflight.py`: skip the 2-region restriction when `AWS_ACCOUNT_PROFILE != "academy"` and keep `LAB_ROLE_ARN` / `CAPABILITY_NAMED_IAM` support.
   - In `helper/aws_cfn_helper.py` (and `common/cfn_monitor.py`): pass `Capabilities=['CAPABILITY_IAM', 'CAPABILITY_NAMED_IAM']` only when authoring tasks explicitly targeting IAM (`profile != "academy"`). *(Careful review recommended before allowing arbitrary IAM creation in multi-tenant student accounts.)*

### Phase 2: Account-Agnostic Student Credentials in `The-Legend-of-AWS-Warrior`

1. **Support Both Temporary STS (`ASIA*`) and Permanent IAM User (`AKIA*`) Keys**:
   - In `src/StatefulGrader/platform_api/app.py` (L598 & L373): require `aws_session_token` **only** when `access_key.startswith("ASIA")` (temporary STS), allowing empty `SessionToken` for `AKIA*` IAM User keys. Set `isTemporary = access_key.startswith("ASIA")` and skip the 4-hour expiry estimate when `not is_temporary`.
   - In `web-game/v2/account-api.js`: allow `[default]` blocks without `aws_session_token` when `aws_access_key_id` does not start with `ASIA`.
   - In `web-game/v2/main.js`: display `"AWS: Active"` (no 4h countdown) when `info.isTemporary === false`.
2. **Recommended Future Upgrade — Cross-Account `sts:AssumeRole` (Zero Pasted Keys)**:
   - Allow students/instructors to register a cross-account IAM `RoleArn` + per-student `ExternalId` in `AwsAccountTable` (via a lightweight CloudFormation onboarding template launched in the student's AWS sandbox), letting `StatefulGameCommandFunction` call `sts:AssumeRole` per grading execution — eliminating key pasting and 4-hour expirations entirely.
3. **Configurable Default Role / Instance Profile**:
   - Store `DefaultRoleName` (default `"LabRole"`) and `DefaultInstanceProfileName` (default `"LabInstanceProfile"`) in `GraderConfigTable` instead of hardcoding `LabRole` in `StudentAwsCredentials.lab_role_arn` / `common/session.py` / `cfn_monitor.py`.
4. **Update UI Copy (`web-game/`)**:
   - Replace `"AWS Academy Learner Lab"` strings in `web-game/game-v2.html`, `tasks.html`, `marks.html`, `v2/main.js`, `v2/npc-dialogue.js`, and `repositories.py` with `"Target AWS Account"` / `"AWS Sandbox Credentials"`.

### Phase 3: Verification & Decommission Audit

Before retiring AWS Academy support completely, verify:

1. **Repo Grep Audit** (all matches accounted for or removed):
   ```bash
   grep -rniE 'academy|voclab|voc-cancel|vockey|LabRole|LabInstanceProfile' \
     agents/ workflow/ src/StatefulGrader/ web-game/ helper/ conftest.py
   ```
2. **All Automated Suites Pass** across the 4 repos:
   - `aws-game-rule-builder`: `.venv/bin/pytest unit_tests/ -q`
   - `aws-game-rule-sample`: `pytest static_tests/ -q`
   - `aws-game-rule-private`: `pytest static_tests/ -q`
   - `The-Legend-of-AWS-Warrior`:
     - `src/StatefulGrader`: `.venv/bin/pytest tests/ -q`
     - `web-game`: `node --test tests/*.test.mjs`
     - `cdk`: `npm test`
3. **Live E2E Smoke Test** on the new AWS account type (run `sample` tasks `001` create, `002` modify, `003` debug end-to-end with `test_01`..`test_06` and verify `0` leaked resources).
