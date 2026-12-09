# QA Chaos 040: Slow Durable Setup & Mid-Setup Preemption

Setup deploys an S3 bucket (`{{setup_bucket_name}}`) and SQS queue (`{{setup_queue_name}}`) in `{{aws_region}}`, exercising real AWS Lambda Durable Execution `context.wait()` polling (~25–45s).

### What to Verify
1. Live `RUNNING` CloudFormation progress frames stream over WebSocket while durable Lambda suspends at `$0` wait cost.
2. Clicking **Reset Task** or **Skip Task** while `CREATE_IN_PROGRESS` preempts immediately (`0s` wait) without a `409` lock block.
3. If allowed to finish, creating `{{answer_queue_name}}` passes Check cleanly.
