# Teacher Admin Portal & Academic Integrity Guide (`/admin.html`)

The **Teacher Admin Portal** gives instructors a zero-SSH browser console at `/admin.html` (backed by `/Admin/*` API Gateway routes and `src/StatefulGrader/teacher_admin/`) for grading moderation, academic-integrity triage, admin-only Cognito user account provisioning & password resets, Lab Pack inspection, Co-op MicroVM governance, and Voice Q&A question-bank curation.

![Zero-PII Cognito Auth, Passkeys and Admin Provisioning Architecture](images/aws_warrior_v2_part11_cognito_architecture.jpg)

---

## 1. Deployment, First-Teacher Bootstrap & Security Guarantees

Deploy with AWS CDK — no `SecretHash` or `AdminPassword` parameters are required:

```bash
cd cdk
npm run build -- --voice --multiplayer
npm run deploy -- -c voice=true -c multiplayer=true -c mpMaxActiveMicrovms=2
# Optional: enable passwordless Email OTP via a verified same-account Amazon SES domain
# (only for cohorts using real deliverable student email addresses):
# npm run deploy -- -c voice=true -c multiplayer=true -c mpMaxActiveMicrovms=2 \
#   -c emailOtp=true -c sesDomain=example.org -c sesFromEmail=noreply@example.org -c sesFromName="AWS Warrior"
```

Because **public self-registration is disabled** (`AllowAdminCreateUserOnly: true`), bootstrap your first instructor account via the AWS CLI (zero passwords in CloudFormation or git):

```bash
POOL_ID="<CognitoUserPoolId from CDK outputs>"
TEACHER_LOGIN="instructor01@example.edu"   # or any synthetic non-routable login

aws cognito-idp admin-create-user \
  --user-pool-id "$POOL_ID" \
  --username "$TEACHER_LOGIN" \
  --user-attributes Name=email,Value="$TEACHER_LOGIN" Name=email_verified,Value=true \
  --message-action SUPPRESS

aws cognito-idp admin-set-user-password \
  --user-pool-id "$POOL_ID" \
  --username "$TEACHER_LOGIN" \
  --password "<strong-initial-password>" \
  --no-permanent

aws cognito-idp admin-add-user-to-group --user-pool-id "$POOL_ID" --username "$TEACHER_LOGIN" --group-name teachers
aws cognito-idp admin-add-user-to-group --user-pool-id "$POOL_ID" --username "$TEACHER_LOGIN" --group-name students
```

### Security Controls Enforced in Production

| Control | Technical Mechanism | Source |
| --- | --- | --- |
| **Cognito `teachers` Group RBAC** | `TeacherAdminApi` attaches `AdminCognitoAuthorizer` (returns `401` if unauthenticated); `teacher_admin/app.py` verifies `teachers` group membership from Cognito JWT claims (`403` for any student token) with zero shared static passwords. | [`src/StatefulGrader/auth/jwt_verify.py`](../src/StatefulGrader/auth/jwt_verify.py), [`src/StatefulGrader/teacher_admin/app.py`](../src/StatefulGrader/teacher_admin/app.py) |
| **No Public Self-Registration & Zero Outbound Emails** | `WarriorUserPool` sets `AllowAdminCreateUserOnly: true`, `AccountRecoverySetting: admin_only`, `TemporaryPasswordValidityDays: 90`, and `MessageAction="SUPPRESS"`. Supports synthetic `.invalid` logins so zero real emails ever enter AWS. | [`cdk/lib/warrior-stack.ts`](../cdk/lib/warrior-stack.ts) |
| **OAuth 2.0 PKCE `S256` + Passkeys + Optional Email OTP** | Zero-framework SPA client (`web-game/v2/auth.js`) authenticates via Cognito Managed Login v2 (Essentials tier) with Refresh Token Rotation (`sessionStorage` JWTs), self-service **Add Passkey** enrollment (`/passkeys/add`), and optional Amazon SES **Email OTP (`EMAIL_OTP`)** via `-c emailOtp=true -c sesFromEmail=...` (pairs cleanly with our [Closed-Loop Zero-PII Alias Inbox](https://builder.aws.com/content/3NbdRyXs427ycP4y83VCy8gIHRn/part-1-building-a-closed-loop-zero-pii-alias-inbox-on-amazon-ses-and-aws-serverless) to keep zero real student emails in AWS). | [`web-game/v2/auth.js`](../web-game/v2/auth.js), [`web-game/auth-callback.html`](../web-game/auth-callback.html) |
| **CSRF & Origin Protection** | Every mutating request (`POST` / `PUT` / `DELETE`) requires `X-Requested-With: AWSWarriorAdmin` paired with Cognito Bearer JWT authentication. | [`web-game/v2/admin-page.js`](../web-game/v2/admin-page.js), [`src/StatefulGrader/teacher_admin/auth.py`](../src/StatefulGrader/teacher_admin/auth.py) |
| **Zero Secret / Credential Leaks** | `AwsAccountTable` scans use `ProjectionExpression="#u, #t, AwsAccountNumber, AuthMode, RoleArn"`, omitting `AccessKeyId`, `SecretAccessKey`, and `SessionToken`. `TeacherAdminFunction` has read-only projections plus `dynamodb:DeleteItem` solely for audited account unbinding (never `PutItem`/`UpdateItem`). Generated onboarding/reset passwords are never written to DynamoDB or `AdminAuditTable`. Every `/Admin/*` response sets `Cache-Control: no-store`. | [`src/StatefulGrader/teacher_admin/app.py`](../src/StatefulGrader/teacher_admin/app.py), [`cdk/lib/warrior-stack.ts`](../cdk/lib/warrior-stack.ts) |
| **Cache & Crawler Isolation** | `CloudFront` binds `Admin/*` to `CACHING_DISABLED` + `ALL_VIEWER_EXCEPT_HOST_HEADER`; `web-game/sw.js` bypasses `/Admin/`, `/admin`, `/admin.html`, `/auth-callback.html`, and `/src/auth-config.js`; `admin.html` sets `noindex, nofollow`. | [`cdk/lib/warrior-stack.ts`](../cdk/lib/warrior-stack.ts), [`web-game/sw.js`](../web-game/sw.js) |

![Cognito Managed Login v2 with self-signup disabled](images/part11_screen_01_cognito_managed_login.jpg)

---

## 2. Default-ON PII Email Masking (Classroom Safe)

When presenting marks or troubleshooting steps on a projector, Zoom share, or recorded walkthrough, click **`Mask Emails: ON`** (enabled by default in `web-game/v2/admin-page.js` via `maskEmail()` and `maskEmailsInText()`):

- Student logins display as masked forms (for example `st***@e***.org`) across **Overview Audit Logs**, **Gradebook Rows**, **Integrity Triage Evidence**, **User Accounts**, and **Co-op Moderation**.
- Exporting the **`.xlsx` workbook** produces complete unmasked moderation sheets (`Email`, `AwsAccountId`, `Time_UTC`, `Time_HKT`) strictly within the downloaded local file for grading uploads.

---

## 3. Workspace Tabs Reference

### 3.1 Overview & Live Audit Log

Monitors active Cognito user accounts, AWS bindings, total passes/fails, valid vs. `<15m` expiring vs. expired Learner Lab credentials, active Co-op MicroVM baselines, Voice Q&A coverage, and the 1-year `AdminAuditTable` action log.

![Overview and Audit Log tab](images/part10_admin_02_overview_audit.jpg)

### 3.2 Gradebook, Failure Logs & 7-Sheet `.xlsx` Export

Displays student rankings, total marks, Challenge vs. `-50%` Detailed Guide passes, failed attempt counts, reset counts, median solve times, Voice totals, the **`Academic Integrity & Cheating Triage`** panel, and the **`Export Excel (.xlsx)`** button (`GET /Admin/gradebook/export` and `/Admin/gradebook/export.xlsx`).

![Gradebook and Academic Integrity Triage tab](images/part10_admin_03_gradebook_integrity.jpg)

#### 7-Worksheet `.xlsx` Workbook Schema ([`excel_export.py`](../src/StatefulGrader/teacher_admin/excel_export.py))

1. **`Ranking_Summary`** — `Rank`, `Percentile`, `Email`, `Pack`, `TotalMarks`, `FullMarksTotal`, `PassedTasks`, `ChallengePasses`, `GuidedPasses(-50%)`, `TotalFailEvents`, `TasksFailedNotPassed`, `TotalResets`, `MedianSolveSec`, `IntegrityFlagCount`, `IntegrityFlags`, `AwsAccountId`, timestamps, and Voice stats.
2. **`Task_Submissions`** — Every passed submission (`Mark`, `FullMark`, `HintUsed`, `HintUnlockedAt_HKT`, `TaskStartedAt_HKT`, `Time_UTC`, `Time_HKT`, `SolveSeconds`, `FailsBeforePass`, `ResetsOnTask`, `TaskTimeRank`, `AwsAccountId`, `Status`).
3. **`Failure_Logs`** — Chronological failed `pytest` submission records per student and mission.
4. **`Integrity_Flags`** — Automated flags sorted `HIGH -> MEDIUM -> LOW` with correlated peer emails, tasks, evidence strings, and `HKT` detection timestamps.
5. **`Task_Analytics`** — Cohort summary per task (`medianSolveSec`, `fastestSolveSec`, pass/fail totals, first/last pass timestamps).
6. **`Marks_Matrix`** — Student × Task score grid (`Rank`, `Email`, `TotalMarks`, `PassedTasks`, `TotalFailEvents`, `IntegrityFlagCount`, `LastPassTime_HKT`, per-task scores).
7. **`Times_Matrix`** — Student × Task completion timestamp (`HKT`/`UTC`) matrix.

All string cells pass through `sanitize_spreadsheet_text()`, prefixing leading `=`, `+`, `-`, `@`, `\t`, or `\r` characters with `'` to neutralize spreadsheet formula injection, using zero external Python dependencies (`zipfile` + `xml.sax.saxutils`).

#### 7 Academic-Integrity Detectors ([`_detect_integrity_flags`](../src/StatefulGrader/teacher_admin/app.py#L554-L798))

![Teacher Admin 7 Integrity Detectors and 7-Sheet OOXML Workbook Overview](images/part10_chart_01_integrity_and_workbook_overview.jpg)

| Detector | Severity | Trigger Threshold |
| --- | --- | --- |
| `SHARED_AWS_ACCOUNT` | `HIGH` | Same `AwsAccountNumber` observed under `>= 2` distinct student emails |
| `SCOUT_FOLLOWER_HINT_SHARE` | `HIGH` | Student A unlocks `-50%` Detailed Guide on task `T`; Student B passes `T` clean (`hintUsed == False`, `0` prior fails) within `<= 900s` (`>= 2` tasks, or `1` task with `delta <= 120s` and `solveSeconds <= 90s`) |
| `SYNC_PASS_CLUSTER` | `HIGH` (`>= 3`) / `MEDIUM` (`2`) | Pair of students pass `>= 2` matching tasks within `<= 90s` of each other |
| `ULTRA_FAST_SOLVE` | `MEDIUM` | Clean Challenge pass (`0` fails, no hint) in `<= 45s`, OR `<= 90s` and `< 20%` of cohort median (`>= 3` cohort solvers) |
| `HINT_RESET_ATTEMPT` | `MEDIUM` | Student unlocked `-50%` Detailed Guide on task `T` AND reset `T` `>= 1` time (or `>= 3` total resets across pack) |
| `FAILURE_SPAM` | `LOW` | `>= 5` failed submissions on one task, OR `3+` failed attempts within `180s` |
| `ZERO_FAIL_CLEAN_SWEEP` | `LOW` | `>= 4` Challenge passes with `0` failed attempts and `0` unlocked guides |

### 3.3 User Accounts, AWS Account Unbinding & Permanent Change History

Provision single or bulk student/teacher Cognito accounts from Student IDs or sequential batches (using non-routable synthetic suffixes such as `student.invalid` with `MessageAction="SUPPRESS"` so zero real emails are stored or sent), download one-time credentials CSVs for Moodle/LMS distribution (passwords are never persisted to DynamoDB or audit logs; existing accounts are skipped safely), issue 1-click temporary **Reset Password** credentials (invalidating old sessions), disable/enable accounts, promote/demote teachers, or delete accounts (`DELETE` confirmation + self-protection).

- **Unbind Student AWS Account & Permanent Change History (`POST /Admin/students/{email}/unbind-aws-account`)**: Click **AWS / Details** on any user row (or click a student in **Gradebook**) to open the **Student Details** modal and inspect their **AWS Account Binding & Change History** card:
  - When a student exhausts their AWS credits or switches from AWS Academy to an AWS Free Plan Cross-Account Role, enter a reason (e.g., `"Used up AWS credits"`), click **Unbind AWS Account**, and type **`UNBIND`** to confirm.
  - Safely deletes the student's `AwsAccountTable` binding and releases the `ACCOUNT#<id>` anti-sharing lock **only if** owned by that student.
  - Permanently records every `BOUND` (student portal registration) and `UNBOUND` (teacher UI unbind with instructor actor & reason) event under `pk = AWS_ACCOUNT_HISTORY#<email>` in `AdminAuditTable` (**no TTL**) plus a global `UNBIND_AWS_ACCOUNT` audit entry, giving instructors a complete chronological trail for both support and academic-integrity review.

![User Accounts tab with bulk synthetic provisioning and Reset Password](images/part11_screen_02_admin_user_accounts.jpg)

![Student Details modal after unbinding AWS account with permanent 2-row Account Change History](images/part12_screen_06_admin_unbind_history.jpg)

### 3.4 Lab Packs

Inspect DynamoDB `GraderConfigTable` active mission packs, S3 ZIP archive bindings, **`Target AWS Environment`** (`aws_academy` | `aws_free_plan` | `any` — auto-detected from `pack.json` or overridden during upload), and challenge metadata.

![Lab Packs tab showing Target AWS Environment badges, inline selectors, and upload form](images/part12_screen_07_admin_lab_packs_env.jpg)

### 3.5 Co-op Governance

Control live MicroVM multiplayer state (~2s kill-switch), inspect active Firecracker MicroVMs/rooms, edit DynamoDB dynamic blocked display-name terms (`exact:` whole-word and substring entries), and reset/lock student Co-op names.

![Co-op Governance tab](images/part10_admin_06_coop_governance.jpg)

### 3.6 Voice Q&A Bank

Search and filter the `302`-service Voice Practice bank (`302` approved questions across `302` AWS services + draft moderation), complementing the private backup repository (`aws-warrior-voice-questions-private`).

![Voice Q&A Bank tab](images/part10_admin_07_voice_qa_bank.jpg)

---

## 4. Verification & Related Documentation

- **Cross-Account Roles & Lab Pack `targetEnvironment` Deep Dive:** [`docs/blog/PART6_SERVERLESS_DURABLE_STATEFUL_GRADER.md`](blog/PART6_SERVERLESS_DURABLE_STATEFUL_GRADER.md)
- **Zero-PII Cognito Auth, Passkeys, SES Alias OTP, Teacher Admin & Academic Integrity Deep Dive:** [`docs/blog/PART8_ZERO_PII_AUTH_PASSKEYS_AND_TEACHER_ADMIN.md`](blog/PART8_ZERO_PII_AUTH_PASSKEYS_AND_TEACHER_ADMIN.md)
- **Trilingual UI & Per-Scene BGM Deep Dive:** [`docs/blog/PART5_AWS_MISSIONS_IN_THE_3D_RPG.md`](blog/PART5_AWS_MISSIONS_IN_THE_3D_RPG.md)
- **Co-op Architecture & Cost Guide:** [`docs/COOP_MULTIPLAYER_ARCHITECTURE_AND_COST.md`](COOP_MULTIPLAYER_ARCHITECTURE_AND_COST.md)
- **Automated Verification (`17 December 2026`):**
  - `pytest src/StatefulGrader/tests/ -q` (`91 passed` offline; live `AwsWarriorDev` multiplayer & WS/Admin suites verified)
  - `cd web-game && node --test tests/*.test.mjs` (`397 passed, 0 failed` including `i18n.test.mjs`, `auth.test.mjs` Passkey flow, `bgm.test.mjs`, `account-portal.test.mjs`, and `admin-page.test.mjs`)
  - `node web-game/tests/cross-account-i18n-browser-integration.mjs` (`10 / 10` headless Chrome layout & screenshot checkpoints, `0` runtime exceptions)
  - `cd cdk && npx tsc --noEmit`, `cd cdk && npm test` (`17 passed`), & `cfn-lint web-game/resources/templates/account-b-role.cfn.yaml` (`0 errors`)
