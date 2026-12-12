# QA Chaos 030: Non-Blocking Cleanup Resilience

## Challenge
Provision an Amazon SQS queue named `{{queue_name}}` in `{{aws_region}}` alongside the existing S3 bucket `{{setup_bucket_name}}` and verify grading awards marks without blocking on cleanup.
