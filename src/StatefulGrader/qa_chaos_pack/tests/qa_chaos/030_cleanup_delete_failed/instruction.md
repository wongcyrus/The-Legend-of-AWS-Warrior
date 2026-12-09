# QA Chaos 030: Intentional Cleanup `DELETE_FAILED` (Non-Blocking Marks)

Setup creates S3 bucket `{{setup_bucket_name}}` and intentionally writes `chaos-block-delete.txt` into it so CloudFormation cleanup will reach `DELETE_FAILED`.

Create SQS queue `{{queue_name}}` in `{{aws_region}}`, then run Check.

### What to Verify
1. Check passes and awards marks immediately (`COMPLETED`) without waiting on or blocking on the non-empty bucket's `DELETE_FAILED`.
2. Afterward, empty `s3://{{setup_bucket_name}}` and delete the setup stack in Account B.
