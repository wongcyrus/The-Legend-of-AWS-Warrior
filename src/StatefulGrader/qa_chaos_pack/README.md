# Admin-Only `qa_chaos` Fault-Injection Rule Pack

This pack is for **instructors and platform maintainers** to verify real AWS failure handling, WebSocket streaming, HTML pytest reports, and V2 / Playground recovery UX (**Reset Task**, **Skip Task**, raw CloudFormation errors + Console links) without shipping test backdoors in production Lambdas.

> **Never enable this pack publicly for students.** Always upload it disabled or restricted via `GraderConfigTable` `allowedEmails`.

## Included Intentional-Failure Tasks

| Task | Failure Mode Tested | Expected Platform Behavior |
|---|---|---|
| `010_setup_fail_rollback` | `setup.cfn.yaml` creates an `AWS::Logs::MetricFilter` against a nonexistent Log Group → genuine `CREATE_FAILED` → `ROLLBACK_COMPLETE` (~5s, 100% AWS Academy safe) | Durable Lambda detects rollback, surfaces raw CloudFormation events + Console URL; V2 opens **TASK SETUP FAILED** dialog with working **Reset Task** & **Skip Task** |
| `020_check_fail_report` | `test_05_check.py` requires SQS queue `{{queue_name}}` with `VisibilityTimeout: 90` (fails initially or with `wrong_answer.cfn.yaml` using `30`) | Uploads HTML pytest report to `TestResultBucket`, records `FailedTestTable`, returns presigned `report_url`, allows unlimited retries until fixed |
| `030_cleanup_delete_failed` | `setup.cfn.yaml` creates an S3 bucket and `test_02_ready.py` writes `chaos-block-delete.txt` into it so CloudFormation `DeleteStack` intentionally hits real `DELETE_FAILED` | Passing `check` still records marks & `COMPLETED` immediately (non-blocking cleanup) and surfaces cleanup note + Console link |
| `040_slow_setup_preempt` | `setup.cfn.yaml` creates real S3 + SQS resources (~25–45s) | Exercises real AWS Lambda Durable Execution `context.wait()` streaming `RUNNING` events and `0s` mid-setup **Reset Task** / **Skip Task** preemption |

## Upload Restricted to Admin Email(s)

```bash
python3 src/StatefulGrader/scripts/upload_game_source.py \
  --source-repo src/StatefulGrader/qa_chaos_pack \
  --bucket <GameSourceBucketName> \
  --table <GameSourceTableName> \
  --config-table <GraderConfigTableName> \
  --game qa_chaos \
  --label "QA Chaos Fault Pack (Admin Only)" \
  --order 99 \
  --allowed-emails admin@example.com
```

Add `--disable` to upload it disabled until you need it, then toggle it on/off via `scripts/manage_grader_config.py`.

## Cleaning Up Task `030_cleanup_delete_failed` in Account B

Because Task `030` intentionally leaves `chaos-block-delete.txt` inside its setup S3 bucket to trigger real `DELETE_FAILED`, empty the bucket and delete the stack afterward in Account B:

```bash
aws s3 rm s3://<setup_bucket_name> --recursive
aws cloudformation delete-stack --stack-name <setup_stack_name>
```
