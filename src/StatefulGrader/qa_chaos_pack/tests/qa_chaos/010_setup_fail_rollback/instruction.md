# QA Chaos 010: Intentional Setup Failure (`ROLLBACK_COMPLETE`)

This admin QA task **intentionally fails during CloudFormation setup** by attaching an `AWS::Logs::MetricFilter` to a nonexistent log group (`{{missing_log_group}}`) in `{{aws_region}}`.

### What to Verify
1. Setup streams `RUNNING` progress and transitions to `TASK SETUP FAILED` with the raw CloudFormation `ResourceNotFoundException` event and CloudFormation Console URL.
2. **Reset Task** rotates the stack suffix (`-r2`) without hitting `AlreadyExistsException`.
3. **Skip Task** immediately advances to `020_check_fail_report`.
