# QA Chaos 020: Failed Check HTML Report & Unlimited Retry

Create an Amazon SQS standard queue named `{{queue_name}}` in `{{aws_region}}` with **VisibilityTimeout** set to `90` seconds.

### What to Verify
1. Running Check before creating the queue (or with VisibilityTimeout `30`) returns `FAILED`, uploads an HTML pytest report to `TestResultBucket`, and shows a working presigned `report_url`.
2. Fixing `VisibilityTimeout` to `90` and retrying Check transitions to `COMPLETED` and awards marks.
