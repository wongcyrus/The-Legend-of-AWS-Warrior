# Configuration Management

This project uses a centralized configuration system to manage environment-specific settings like stack names and AWS regions. This eliminates hardcoded values and makes it easy to work with different environments.

## CDK Environments

Deployments use **AWS CDK** ([`README.md`](README.md#deploying-with-aws-cdk)) with
explicit CDK context:
- Default production stack: `AwsWarrior` (`-c mode=prod`, Python 3.14 Platform APIs + Stateful WebSocket Grader + V2 3D Game served directly at `/`)
- Exam mode stack: `AwsWarriorExam` (`-c mode=exam`, lightweight vanilla `tasks.html` served directly at `/`, 3D assets excluded)
- Opt out of built-in public sample pack: `--no-sample` and `-c deploySample=false`
- Optional voice practice: `--voice` and `-c voice=true`
- Optional Co-op Multiplayer (`Lambda MicroVMs`): `--multiplayer` and `-c multiplayer=true` (optional flags: `-c mpMinMemoryMiB=512|1024`, `-c mpAllowedRooms=...`, `-c mpMaxActiveMicrovms=...`, `-c mpMaxIdleSeconds=...`, `-c mpSuspendedSeconds=...`, `-c mpMaxDurationSeconds=...`, `-c mpAfkTimeoutSeconds=...`, `-c mpActiveHours=...`, `-c 'mpShutdownCron=cron(...)'`, `-c mpNameGuardrail=true|false`, `-c mpNameBlocklist=...`, `-c mpNameMaxChangesPerDay=5`). Cannot be combined with `-c mode=exam` (`~$0.08/mo` idle; `~$1.11/mo` @ `1024 MiB` or `~$0.60/mo` @ `512 MiB` for a `16 hrs/mo` weekly class; see [`docs/COOP_MULTIPLAYER_ARCHITECTURE_AND_COST.md`](docs/COOP_MULTIPLAYER_ARCHITECTURE_AND_COST.md)).
- Enable staging fault injection: `-c enableFaultInjection=true` (keep `false` in production)
- Custom stack name: `-c stackName=MyCustomStack`

Build assets with matching `npm run build -- [--exam] [--voice] [--multiplayer] [--no-sample] [--sample-dir=/path]` flags.
The region follows `AWS_REGION`, then the CDK environment, then `us-east-1`.
Use an AWS CLI profile or `AWS_PROFILE` for account selection.

The CDK build stages generated frontend constants under `cdk/.build/` and never
changes `.env.local` or `web-game/src/constant.js`.
For admin scripts targeting a CDK stack, set the exact stack name in `.env.local`
(or run `./switch-env.sh prod|exam|stateful`). Keep `SECRET_HASH` available
separately for admin key generation: CDK masks its `SecretHash` stack parameter.

## Configuration Files

### `.env` (Checked into git)
Contains default configuration values for admin and helper scripts:

```bash
AWS_REGION=us-east-1
STACK_NAME=CloudProjectMarkerCdk
```

### `.env.local` (Git-ignored, optional)
Create this file to override defaults for your local development:

```bash
# Copy .env to .env.local and customize
AWS_REGION=us-west-2
STACK_NAME=MyCustomStackName
```

The `.env.local` file takes precedence over `.env` and is not tracked by git, so you can safely customize it without affecting others.

## How It Works

### Bash Scripts
All bash scripts source the `config.sh` file which:
1. Loads environment variables from `.env.local` or `.env`
2. Provides helper functions for common operations
3. Exports consistent variable names

**Example usage in a script:**
```bash
#!/bin/bash

# Load configuration
source "$(dirname "$0")/config.sh"

# Now you can use:
echo "Stack: $STACK_NAME"
echo "Region: $AWS_REGION"

# Get CloudFormation outputs
table_name=$(get_table_name "PassedTestTable")
```

## Updated Scripts

All scripts have been updated to use the centralized configuration:

### Root & CDK Scripts
- `cdk/` (`npm run build` / `npm run deploy`) - Unified AWS CDK build and deployment (Python 3.14 Platform APIs & Stateful WebSocket Grader, optional Voice runtime, self-hosted `web-game/` assets, S3 & CloudFront)
- `teardown.sh` - Clean stack teardown script (empties S3, removes API keys, deletes stack)
- `switch-env.sh` - Active stack switcher for admin scripts & local dev (`prod` | `exam` | `stateful`)
- `describe_stack.sh` - Stack information viewer
- `config.sh` - Configuration loader (sourced by other scripts)

### Admin Scripts (`admin/`)
- `list_api_keys.sh` - List API keys from usage plan
- `delete_all_api_keys.sh` - Delete all API keys
- `delete_orphan_api_keys.sh` - Purge orphaned API Gateway keys after stack teardowns
- `delete_all_passed_test_items.sh` - Clear PassedTestTable
- `delete_all_failed_test_items.sh` - Clear FailedTestTable
- `export_marks.sh` - Export marks to CSV

## Quick Switch Between Environments

You can easily switch between environments using the helper script:

```bash
# Check current active environment
./switch-env.sh status

# Switch to Production (CloudProjectMarkerCdk)
./switch-env.sh prod

# Switch to Exam Mode (CloudProjectMarkerCdkExam)
./switch-env.sh exam

# Switch to Stateful Grader (CloudProjectMarkerCdkStateful)
./switch-env.sh stateful
```

This helper automatically updates `.env.local` and `web-game/src/constant.js` to point to the active stack's Web API and WebSocket endpoints.

---

## Clean Stack Teardown

To completely and cleanly remove a stack without leaving orphaned API keys, non-empty S3 buckets, or retained resources:

```bash
# Cleanly tear down the Exam stack
./teardown.sh exam

# Cleanly tear down a testing stack
./teardown.sh test

# Cleanly tear down a custom stack by name
./teardown.sh MyCustomStack

# Cleanly tear down the active stack from .env.local
./teardown.sh
```

### What `teardown.sh` does automatically:
1. **API Keys**: Deletes all dynamic API Gateway keys associated with the stack's usage plan and their DynamoDB lookup records.
2. **S3 Buckets**: Recursively empties `WebAppS3Bucket`, `TestResultBucket`, `GameSourceBucket`, and `VoicePracticeAudioBucket` (including versioned objects and delete markers) so CloudFormation can delete them without failing.
3. **CloudFormation**: Triggers stack deletion and waits for clean completion.
4. **Retained Resources**: Deletes explicitly retained resources (e.g. `VoicePracticeTable`, `VoiceAudioBucket`).
5. **Logs**: Cleans up CloudWatch `/aws/lambda/<StackName>-*` log groups.
6. **Environment Reset**: If the deleted stack was active in `.env.local`, resets your workspace back to Production defaults.

---

## Setup for Different Environments

### Production (`AwsWarrior` / `CloudProjectMarkerCdkStateful`)
```bash
cd cdk
npm run build -- --voice --sample-dir=/path/to/aws-game-rule-sample
npm run deploy -- -c voice=true --parameters SecretHash='<your-secret>'
```
In production mode:
- Bare domain `/` serves `game-v2.html` (with self-hosted Three.js + offline Service Worker `sw.js`).
- Append `?solo=1` (or `?mp=0` / `?coop=0`) to launch V2 directly in standalone solo mode without loading Co-op sockets.
- Standalone portals `/marks` (`marks.html`), `/playground` / `/tasks` (`tasks.html`), and `/voice-marks.html` remain directly accessible.
- Instructors can pause Co-op, manage the live display-name blocklist, or reset/lock student names without redeploying via `python3 src/StatefulGrader/scripts/manage_multiplayer.py disable|enable|status|sweep|blocklist|reset-name --stack <StackName>`.

### Exam Mode (`AwsWarriorExam` / `CloudProjectMarkerCdkExam`)
Deploy a dedicated exam stack where students select tasks, run grading tests, and review marks directly without loading 3D game assets:
```bash
cd cdk
npm run build -- --exam
npm run deploy -- -c mode=exam --parameters SecretHash='<your-secret>'
```
In exam mode:
- Bare domain `/` (and `/playground`) serves lightweight vanilla `tasks.html` directly.
- Game links are hidden in `marks.html` and `tasks.html`.
- 3D game assets (`web-game/game-v2.html`, models, Three.js vendor files) are excluded from the website bundle.

### Stateful Python Grader & Sample Pack
The Python 3.14 Platform APIs (`platform_api/app.py`) and Stateful WebSocket Grader deploy together by default:
```bash
cd cdk
npm run build -- --voice
npx cdk deploy -c voice=true --parameters SecretHash='<your-secret>'
```
On first deploy, CDK automatically:
- Downloads and packages `wongcyrus/aws-game-rule-sample` into `s3://<GameSourceBucket>/sources/sample.zip` (`prune: false` preserves any separately uploaded private packs).
- Conditionally seeds `GraderConfigTable` with `BACKEND#python` and `PYTHON_SOURCE#sample` (plus `GameSourceTable` with `sample`) using `attribute_not_exists(...)` so subsequent `cdk deploy` runs never overwrite manual admin toggles.

To customize or omit the built-in sample pack:
- Override source repo/ref/local path: `SAMPLE_RULES_REPO=org/repo SAMPLE_RULES_REF=v1.0.0 npm run build` (or `--sample-dir=/local/path`).
- Omit the public sample pack (e.g. exam/private-only stack): `npm run build -- --no-sample` and `-c deploySample=false` (`BACKEND#python` is still seeded).
- Upload private packs: `python3 src/StatefulGrader/scripts/upload_game_source.py --source-repo /path/to/private-repo --bucket <GameSourceBucketName> --table <GameSourceTableName> --config-table <GraderConfigTableName> --game game01`.
- Toggle backend or packs independently: `python3 src/StatefulGrader/scripts/manage_grader_config.py --table <GraderConfigTableName> ...` or `POST /Prod/admin/grader-config` with header `x-admin-secret: <SecretHash>`.

### Development (Custom Stack)
```bash
cd cdk
npm run build
npx cdk deploy -c stackName=MyDevStack --parameters SecretHash='<your-secret>'
```
To target that stack with `admin/` scripts, create `.env.local`:
```bash
STACK_NAME=MyDevStack
AWS_REGION=us-east-1
```

## Helper Functions in config.sh

### `get_stack_output(key)`
Fetch a CloudFormation output value:
```bash
usage_plan_id=$(get_stack_output "UsagePlanId")
```

### `get_table_name(key)`
Fetch a DynamoDB table name from outputs:
```bash
passed_table=$(get_table_name "PassedTestTable")
```

### `print_config()`
Display current configuration:
```bash
print_config
# Output:
# === Configuration ===
# Stack Name: CloudProjectMarkerCdk
# Region: us-east-1
# ====================
```

## Migration Notes

Before this change, the following hardcoded values existed:
- `CloudProjectMarker` in some scripts
- `CloudProjectMarkerTest` in others
- `us-east-1` hardcoded everywhere
- Specific DynamoDB table names with resource IDs

All of these have been replaced with dynamic configuration that:
1. Reads from `.env` or `.env.local`
2. Queries CloudFormation for resource names when needed
3. Fails gracefully with helpful error messages

## Troubleshooting

### Error: "Could not find stack"
- Check your `STACK_NAME` in `.env` or `.env.local`
- Verify the stack exists: `aws cloudformation describe-stacks --stack-name YourStackName`

### Error: "Could not find [Resource] in stack outputs"
- Ensure your CloudFormation template exports the required outputs
- Redeploy the stack if you recently added new outputs

### Scripts using old hardcoded values
If you find a script still using hardcoded values, please update it to:
1. Source `config.sh` (for bash) or read `.env` (for JavaScript)
2. Use `$STACK_NAME` and `$AWS_REGION` instead of hardcoded values
