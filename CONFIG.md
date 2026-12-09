# Configuration Management

This project uses a centralized configuration system to manage environment-specific settings like stack names and AWS regions. This eliminates hardcoded values and makes it easy to work with different environments.

## CDK Environments

Deployments use **AWS CDK** ([`README.md`](README.md#deploying-with-aws-cdk)) with
explicit CDK context:
- Default production stack: `CloudProjectMarkerCdk` (`-c mode=prod`, deploys both C# + Python WebSocket graders by default)
- Exam mode stack: `CloudProjectMarkerCdkExam` (`-c mode=exam`)
- Opt out of Python stateful grader (C#-only): `--no-stateful` and `-c stateful=false`
- Opt out of built-in public sample pack: `--no-sample` and `-c deploySample=false`
- Optional voice practice: `-c voice=true`
- Custom stack name: `-c stackName=MyCustomStack`

Build assets with matching `npm run build -- [--exam] [--voice] [--no-stateful] [--no-sample]` flags.
The region follows `AWS_REGION`, then the CDK environment, then `us-east-1`.
Use an AWS CLI profile or `AWS_PROFILE` for account selection.

The CDK build stages generated frontend constants under `cdk/.build/` and never
changes `.env.local`, `web-app/src/Constant.js` or `web-game/src/constant.js`.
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

### JavaScript/Node.js Scripts
The `web-app/scripts/deploy.js` script reads the `.env` file directly and uses those values for AWS CLI commands.

## Updated Scripts

All scripts have been updated to use the centralized configuration:

### Root & CDK Scripts
- `cdk/` (`npm run build` / `npm run deploy`) - Unified AWS CDK build and deployment (backend Lambdas, optional voice runtime & stateful Python WebSocket grader, React frontend, S3 & CloudFront)
- `teardown.sh` - Clean stack teardown script (empties S3, removes API keys, deletes stack)
- `switch-env.sh` - Active stack switcher for admin scripts & local dev (`prod` | `exam` | `stateful`)
- `describe_stack.sh` - Stack information viewer
- `config.sh` - Configuration loader (sourced by other scripts)

### Admin Scripts (`admin/`)
- `list_api_keys.sh` - List API keys from usage plan
- `delete_all_api_keys.sh` - Delete all API keys
- `delete_all_passed_test_items.sh` - Clear PassedTestTable
- `delete_all_failed_test_items.sh` - Clear FailedTestTable
- `export_marks.sh` - Export marks to CSV

### Web App Scripts
- `web-app/scripts/deploy.js` - Deploy web app to S3/CloudFront

## Quick Switch Between Environments

You can easily switch between environments using the helper script:

```bash
# Check current active environment
./switch-env.sh status

# Switch to Production (CloudProjectMarkerCdk, 3D Game enabled)
./switch-env.sh prod

# Switch to Exam Mode (CloudProjectMarkerCdkExam, Tasks only, Game disabled)
./switch-env.sh exam

# Switch to Stateful Grader (CloudProjectMarkerCdkStateful, C# + Python WS grader)
./switch-env.sh stateful
```

This helper automatically:
1. Updates `.env.local` and `web-app/.env.local`.
2. Sets `REACT_APP_EXAM_MODE` appropriately.
3. Updates `web-app/src/Constant.js` and `web-game/src/constant.js` to point to the active stack's Web API endpoint.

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

### Production (`CloudProjectMarkerCdk`)
```bash
cd cdk
npm run build -- --voice
npm run deploy -- -c voice=true --parameters SecretHash='<your-secret>'
```

### Exam Mode (`CloudProjectMarkerCdkExam`)
Deploy a dedicated exam stack where students select tasks, run grading tests, and review marks directly without playing the 3D game:
```bash
cd cdk
npm run build -- --exam
npm run deploy -- -c mode=exam --parameters SecretHash='<your-secret>'
```
In exam mode:
- The React web app displays the **Tasks** (`/playground`) route and navigation link.
- "Play Classic" and "Play AWS Warrior V2" buttons are hidden on the Marks page.
- 3D game assets (`web-game/`) are excluded from the website bundle.

### Stateful Python WebSocket Grader (Enabled by Default)
Both C# stateless and Python 3.14 stateful WebSocket graders are deployed together by default so admins can toggle either backend live in `GraderConfigTable` without redeploying:
```bash
cd cdk
npm run build
npx cdk deploy --parameters SecretHash='<your-secret>'
```
On first deploy, CDK automatically:
- Downloads and packages `wongcyrus/aws-game-rule-sample` into `s3://<GameSourceBucket>/sources/sample.zip` (`prune: false` preserves any separately uploaded private packs).
- Conditionally seeds `GraderConfigTable` with `BACKEND#csharp`, `BACKEND#python`, and `PYTHON_SOURCE#sample` (plus `GameSourceTable` with `sample`) using `attribute_not_exists(...)` so subsequent `cdk deploy` runs never overwrite manual admin toggles.

To customize or omit the built-in sample pack or Python grader:
- Override source repo/ref: `SAMPLE_RULES_REPO=org/repo SAMPLE_RULES_REF=v1.0.0 npm run build` (or `--sample-dir=/local/path`).
- Omit the public sample pack (e.g. exam/private-only stack): `npm run build -- --no-sample` and `-c deploySample=false` (`BACKEND#csharp` and `BACKEND#python` are still seeded).
- Deploy C#-only (omit Python WebSocket grader): `npm run build -- --no-stateful` and `-c stateful=false`.
- Upload private packs: `python3 src/StatefulGrader/scripts/upload_game_source.py --source-repo /path/to/private-repo --bucket <GameSourceBucketName> --table <GameSourceTableName> --config-table <GraderConfigTableName> --game game01`.
- Toggle backends or packs independently: `python3 src/StatefulGrader/scripts/manage_grader_config.py --table <GraderConfigTableName> ...` or `POST /Prod/admin/grader-config` with header `x-admin-secret: <SecretHash>`.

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
