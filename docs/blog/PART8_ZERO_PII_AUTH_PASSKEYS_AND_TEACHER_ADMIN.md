> **Series:** Part 8 of 12 in **[The Legend of AWS Warrior](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/tree/main/docs/blog)** ([Read live on AWS Builder Center](https://builder.aws.com/content/3NdZGLAs7cQ8FWoIMu4pBPatnWY/the-legend-of-aws-warrior-part-8-auth-and-admin-zero-pii-cognito-passkeys-ses-otp-and-admin-portal)) — following [Part 7 (Real-Time Co-op Multiplayer with AWS Lambda MicroVMs)](https://builder.aws.com/content/3NdYVeIuVRJdsz3qsRUYeNDymhO/the-legend-of-aws-warrior-part-7-co-op-multiplayer-150-player-3d-rooms-on-aws-lambda-microvms).

**By Cyrus Wong**
*AWS AI Hero | AWS AI User Group Hong Kong Leader | Programme Leader of Higher Diploma in Cloud and Data Centre Administration (IT114115), Hong Kong Institute of Information Technology (HKIIT)*

> **Summary:** Learn how **[The Legend of AWS Warrior V2](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior)** delivers **Zero-PII classroom identity** and **Zero-SSH instructor governance** on AWS without a frontend build framework: **Amazon Cognito User Pools (Managed Login v2, Essentials tier)** with vanilla-JS OAuth 2.0 PKCE `S256` + Refresh Token Rotation, **1-click WebAuthn Passkeys (`/passkeys/add`)**, optional **Amazon SES `EMAIL_OTP`** paired cleanly with our live [Closed-Loop Zero-PII Alias Inbox](https://builder.aws.com/content/3NbdRyXs427ycP4y83VCy8gIHRn/part-1-building-a-closed-loop-zero-pii-alias-inbox-on-amazon-ses-and-aws-serverless) and [AI Email Concierge](https://builder.aws.com/content/3NbeMiR217mH5T3xqGS5NgfcIDL/part-2-hands-on-with-amazon-ergo-10-building-a-zero-pii-ai-email-concierge-on-amazon-ses-and-strands-agents), a Cognito-RBAC **6-tab Teacher Admin Portal (`/admin.html`)** with **auditable AWS account unbinding and permanent no-TTL bind/unbind history**, a **stdlib-only 7-sheet OOXML `.xlsx` exporter**, and **7 deterministic anti-cheating detectors** — running at **`$0.00/month` idle** and **`≈$0.03/month`** for a 100-student classroom assuming **zero AWS Free Tier**.

![Zero-PII Amazon Cognito Auth, Passkeys, Teacher Admin Portal and Academic Integrity — Part 8 Cover](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/aws_warrior_v2_blog_part8_cover.jpg)

---

## 1. Why Classroom Cloud Platforms Need Zero-PII Identity & Zero-SSH Governance

In earlier stateless prototypes, static API Gateway keys worked while every call was a single HTTP grading request. Once **The Legend of AWS Warrior V2** grew into a multi-surface platform — API Gateway WebSockets (`/ws`), ARM64 Lambda MicroVMs (`/mp`), Voice Q&A with mobile QR handoff, cloud saves, and instructor administration — static keys exposed five structural cracks:

1. **WebSockets & MicroVMs Bypass Usage Plans:** Neither `/ws` nor direct-TLS Lambda MicroVMs enforce REST Usage Plans.
2. **Permanent Leakage on Shared Lab PCs:** A leaked static key stays valid indefinitely, while brand-new API Gateway keys suffer 10–30s propagation races.
3. **Unnecessary Real-Email PII in AWS:** Storing real student emails across DynamoDB tables, S3 reports, and logs creates avoidable exposure — instructors already hold the authoritative Student ID roster inside Moodle or Canvas.
4. **Moderation Needs Timestamps & Failure Evidence:** Two `160 / 160` scores look identical in flat CSVs, hiding `-50%` Detailed Guide unlocks, repeated resets, and lockstep passes.
5. **Projector Screen-Sharing & Credit-Exhausted Account Switching:** Classroom gradebooks leak student identities unless email masking defaults **ON**, and students who exhaust AWS credits mid-semester need auditable instructor-approved account unbinding without AWS CLI access.

Replacing static keys with **Amazon Cognito User Pools (Managed Login v2, Essentials tier)** and an isolated **Teacher Admin Portal (`/admin.html`)** solved all five cleanly.

![AWS Warrior V2 Zero-PII Cognito Auth, Passkeys and Admin Provisioning Architecture](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/aws_warrior_v2_part11_cognito_architecture.jpg)

---

## 2. Zero-Framework Amazon Cognito Auth, PKCE `S256` & 1-Click Passkeys

A common misconception is that Amazon Cognito requires React, Vite, or `aws-amplify`. AWS Warrior V2's client (`web-game/`) uses **zero-build native ES modules** implementing standard **OAuth 2.0 Authorization Code + PKCE (`S256`)** against **Managed Login v2** in `≈260` lines ([`web-game/v2/auth.js`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/v2/auth.js)):

| Component | Responsibility | Implementation |
| - | - | - |
| **Deploy-Time Config** | Injects live `region`, `userPoolId`, `clientId`, and `domain` with zero hardcoded stack IDs in git | CDK `BucketDeployment` writes `src/auth-config.js` via `deployment.Source.data(...)` ([`warrior-stack.ts`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/cdk/lib/warrior-stack.ts)) |
| **PKCE `S256` Redirect** | Generates 32-byte `code_verifier`, hashes via Web Crypto SHA-256, stores CSRF `state` + `returnTo` in `sessionStorage`, redirects to `/oauth2/authorize` | `signIn()` in [`web-game/v2/auth.js`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/v2/auth.js) |
| **Callback Exchange** | Validates `state`, exchanges `code` + `code_verifier` at `/oauth2/token`, stores JWTs in **`sessionStorage`** (never `localStorage`) | [`web-game/auth-callback.html`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/auth-callback.html) |
| **Transparent Rotation** | Refreshes via `grant_type=refresh_token` (`RefreshTokenRotation: ENABLED`, `RetryGracePeriodSeconds: 10`); `getTokenIdentity()` prevents false account-switch resets on hourly refresh | `getValidIdToken()` + `getTokenIdentity()` in [`web-game/v2/auth.js`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/v2/auth.js) |
| **1-Click Passkeys** | Launches Cognito's `/passkeys/add` endpoint from all 4 portals (`game-v2.html`, `tasks.html`, `marks.html`, `admin.html`) and handles `?result=success` / `invalid_session` | `enrollPasskey()` in [`auth.js`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/v2/auth.js) + [`auth-callback.html`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/auth-callback.html) |
| **Service Worker Bypass** | Explicitly bypasses `/auth-callback.html`, `/src/auth-config.js`, `/Prod/*`, and `/Admin/*` so auth handshakes and admin responses are never cached | [`web-game/sw.js`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/sw.js) |

### Why We Removed Public Self-Registration Completely

Rather than maintaining an email-domain whitelist with `PreSignUp` and `PostConfirmation` Lambda triggers, we eliminated public sign-up entirely. Cognito's `AdminCreateUser` accepts **non-routable synthetic logins** using RFC 2606 `.invalid` domains (for example, `240123456` with domain `student.invalid`, or `stu001@example.org`) with `MessageAction="SUPPRESS"` and `email_verified="true"` — sending **zero emails**, cutting `493` net lines of code, and deleting 2 Lambda triggers plus 1 DynamoDB table:

| Cognito Setting | Configured Value | Why It Matters |
| - | - | - |
| **`selfSignUpEnabled`** | `false` (`AllowAdminCreateUserOnly: true`) | Hides **"Create an account"** on Managed Login v2 and rejects `SignUp` API calls (`NotAuthorizedException`). |
| **`AccountRecoverySetting`** | `[{ Name: 'admin_only', Priority: 1 }]` | Hides **"Forgot password"**, ensuring Cognito never sends bounced emails to `.invalid` domains. |
| **`TemporaryPasswordValidityDays`** | `90` days (vs. 7-day default) | Instructors pre-generate semester accounts weeks ahead while still forcing private password setup (`FORCE_CHANGE_PASSWORD`). |
| **`UserPoolTier`** | `ESSENTIALS` (`$0/mo` up to `10,000` MAU) | Unlocks Managed Login v2, Refresh Token Rotation, and WebAuthn Passkeys at zero cost for university cohorts. |
| **`SignInPolicy` & `WebAuthn`** | `AllowedFirstAuthFactors: ['PASSWORD', 'WEB_AUTHN']`, `WebAuthnUserVerification: 'preferred'`, `ExplicitAuthFlows: ['ALLOW_USER_AUTH', 'ALLOW_USER_SRP_AUTH']` | Enables Face ID, Touch ID, Windows Hello, and phone QR passkeys alongside passwords — slashing forgotten-password resets. |

Because admin-created accounts lack a WebAuthn credential initially, the inline **Add Passkey** button beside **Sign Out** across all 4 portals lets users enroll a device passkey in two taps on day one.

![Cognito Managed Login v2 screen with public sign-up and email recovery disabled](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part11_screen_01_cognito_managed_login.jpg)
*Live Cognito Managed Login v2: clean sign-in card with zero "Create an account" link and zero "Forgot password" link (`AllowAdminCreateUserOnly: true` and `admin_only` recovery).*

---

## 3. Optional Amazon SES `EMAIL_OTP` & Closed-Loop Zero-PII Alias Inbox

Some cohorts prefer passwordless **One-Time Email Passcodes (`EMAIL_OTP`)** for day-one onboarding instead of distributing printed or LMS temporary passwords. Rather than hardcoding any school domain in git, [`cdk/lib/warrior-stack.ts`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/cdk/lib/warrior-stack.ts) makes `EMAIL_OTP` an explicit deploy-time opt-in via [Amazon Cognito custom Amazon SES email configuration](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-email.html):

#### Zero-PII Synthetic Classrooms (Default)

```bash
cd cdk
npm run build -- --voice --multiplayer
npm run deploy -- --require-approval never \
  -c voice=true -c multiplayer=true -c mpMaxActiveMicrovms=2
```

#### Verified Emails + Amazon SES `EMAIL_OTP`

```bash
cd cdk
npm run build -- --voice --multiplayer
npm run deploy -- --require-approval never \
  -c voice=true -c multiplayer=true -c mpMaxActiveMicrovms=2 \
  -c emailOtp=true \
  -c sesDomain=example.org \
  -c sesFromEmail=noreply@example.org \
  -c sesFromName="AWS Warrior"
```

When `-c emailOtp=true` is enabled, CDK sets `AllowedFirstAuthFactors: ['PASSWORD', 'WEB_AUTHN', 'EMAIL_OTP']` and wires `EmailConfiguration` (`EmailSendingAccount: 'DEVELOPER'`) to your verified same-account Amazon SES domain identity. On Managed Login v2, Step 1 asks for the user's login address and Step 2 defaults to Passkey (if enrolled) or Email OTP, with **Try another way → Password** always available. *(Cohorts using `.invalid` logins omit `-c emailOtp=true` so Cognito sends zero emails.)*

### Pairing `EMAIL_OTP` With Our Closed-Loop Zero-PII Alias Inbox

Normally, enabling `EMAIL_OTP` forces storing real student emails inside Cognito, DynamoDB, and S3. To keep **100% Zero-PII inside AWS Warrior V2** alongside passwordless Email OTP onboarding, we pair AWS Warrior V2 with our open-source [**AWS Zero-PII Alias Inbox**](https://github.com/wongcyrus/aws-zero-pii-alias-inbox) — detailed in [**Part 1: Closed-Loop Zero-PII Alias Inbox**](https://builder.aws.com/content/3NbdRyXs427ycP4y83VCy8gIHRn/part-1-building-a-closed-loop-zero-pii-alias-inbox-on-amazon-ses-and-aws-serverless) and [**Part 2: Zero-PII AI Email Concierge on Amazon Ergo 1.0**](https://builder.aws.com/content/3NbeMiR217mH5T3xqGS5NgfcIDL/part-2-hands-on-with-amazon-ergo-10-building-a-zero-pii-ai-email-concierge-on-amazon-ses-and-strands-agents):

![Zero-PII Cognito EMAIL_OTP + Closed-Loop Amazon SES Alias Inbox & Passkey Bootstrap](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/aws_warrior_v2_part8_zero_pii_alias_otp_flow.jpg)

```mermaid
flowchart LR
    Roster["Instructor Roster Export (5-word aliases only)"] -->|Bulk Provision| Cognito["AWS Warrior Cognito (EMAIL_OTP + WEB_AUTHN, Zero Real Emails)"]
    Cognito -->|Amazon SES OTP from noreply@example.org| Admission["Zero-PII Alias Inbox (SES + MailAdmission TLS/DMARC/Sender Lock)"]
    Admission -->|Plain-Text Extract, Raw S3 Deleted Immediately| ShortDB["DynamoDB ShortLivedMessages (15-Min Auto-Expiry)"]
    ShortDB -->|1-Click Copy Code| Student["Student Portal or AI Email Concierge (Part 2)"]
    Student -->|Sign In + Click Add Passkey| Cognito
```

Because the Alias Inbox operates purely at the standard email layer, **zero code changes are needed inside Cognito or AWS Warrior V2**:

1. **Five-Word Opaque Aliases:** Staff enroll a class under `--system aws-warrior`, issuing random five-word aliases (`aurora-velvet-cedar-beacon-drift@example.org`) while real emails are hashed in RAM via **AWS KMS `HMAC_256`** and never stored in plaintext.
2. **Zero-PII Bulk Provisioning:** Instructors export only the aliases (`POST /staff/allowlist-export/aws-warrior`) and paste them into `/admin.html` **User Accounts** — keeping Cognito, DynamoDB gradebooks, and S3 reports 100% free of real emails.
3. **Closed-Loop Sender Lock & 15-Minute TTL:** `MailAdmission` enforces TLS, DMARC, spam/virus scanning, and exact `fromAddress` locking (`noreply@example.org`), dropping mismatched mail via `STOP_RULE`. `MailProcessor` deletes the raw S3 object immediately and expires the OTP after **15 minutes** — retrieved via 1-click **Copy code** or the zero-login **Part 2 AI Email Concierge** (`Amazon Ergo 1.0` + Strands Agents + Bedrock Guardrails).
4. **One-Time Passkey Bootstrap:** Students sign in once via Email OTP, click **Add Passkey**, and use biometric FIDO2 sign-in for the rest of the semester.

---

## 4. Teacher Admin Portal (`/admin.html`): Cognito RBAC, 6 Workspaces & Auditable Unbinding

To keep instructors completely out of the AWS Console and SSH jump boxes during active semesters, CDK deploys an isolated **Teacher Admin Portal** at `/admin.html` backed by `TeacherAdminApi` (API Gateway stage `Admin`, configured with `BinaryMediaTypes` for `.xlsx` downloads) and a dedicated Python 3.14 Lambda ([`src/StatefulGrader/teacher_admin/app.py`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/StatefulGrader/teacher_admin/app.py)).

### Defense-in-Depth Security Boundary

| Defense Layer | Implementation Detail |
| - | - |
| **Cognito Authorizer + `teachers` RBAC** | `AdminCognitoAuthorizer` returns **`401`** if unauthenticated; `teacher_admin/app.py` verifies `teachers` Cognito group membership (**`403`** for students). |
| **CSRF Header & Self-Protection** | State-changing calls require `X-Requested-With: AWSWarriorAdmin` (`403` if omitted); self-protection blocks disabling, demoting, deleting, or resetting your own account. |
| **Zero Credential Projection** | Every response returns `Cache-Control: no-store`. `AwsAccountTable` scans project only `#u, #t, AwsAccountNumber, AuthMode, RoleArn` — `AccessKeyId`, `SecretAccessKey`, and `SessionToken` **never leave DynamoDB**. |
| **Edge & Browser Cache Isolation** | CloudFront maps `Admin/*` with `CACHING_DISABLED` + `ALL_VIEWER_EXCEPT_HOST_HEADER`, `admin.html` sets `noindex, nofollow`, and `sw.js` bypasses `/Admin/` and `/admin.html`. |
| **Default-ON Projector PII Masking** | **`Emails: Masked (PII Safe)`** (`#admin-mask-emails-btn`) masks logins (`st***@s***.invalid`) across all tabs by default for safe classroom screen sharing. |

### Six Purpose-Built Instructor Workspaces

1. **Overview & 1-Year Audit Log:** Live KPIs for users, submissions, AWS credential health (`Valid` / `Expiring <15m` / `Expired` / `Role`), Co-op MicroVMs, and Voice Q&A (`302` services), paired with the 365-day `AdminAuditTable` stream.
2. **Gradebook & Integrity:** Moderation table, failure analytics, live integrity triage, and 1-click **Export Excel (`.xlsx`)** (Section 5).
3. **User Accounts (`POST /Admin/users/provision` & `action: "reset_password"`):** Paste up to 200 Student IDs or Alias Inbox addresses (or run the sequential batch generator) with synthetic `.invalid` suffix. Calls `admin_create_user(MessageAction="SUPPRESS")` + `admin_add_user_to_group`, safely skips `UsernameExistsException` (`skippedExisting`), and returns temporary passwords **once** for the in-browser CSV download (`csvCell()` formula-safe) — never writing passwords to DynamoDB, S3, or `AdminAuditTable`. **Reset Password** (confirm-guarded with `RESET`) calls `AdminSetUserPassword(Permanent=False)` + `AdminUserGlobalSignOut`.
4. **Lab Packs:** Upload ZIP packs, inspect `GraderConfigTable`, and switch pack `targetEnvironment` (`aws_academy`, `aws_free_plan`, `any`) inline.
5. **Co-op Governance:** `≈2`-second MicroVM kill-switch, active room inventory, dynamic DynamoDB display-name blocklist (`exact:` and substring rules alongside Bedrock Guardrails), and per-student name locks.
6. **Voice Q&A Bank Inspector:** Inspect and promote trilingual drafts across all `302` AWS services, backed by private Git repo `aws-warrior-voice-questions-private` (`306` questions + `281` gzipped Strands traces via `scripts/backup_from_dynamodb.py`).

![Teacher Admin User Accounts tab with bulk synthetic provisioning, masked emails and Reset Password](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part11_screen_02_admin_user_accounts.jpg)
*Live `/admin.html` User Accounts tab (`Emails: Masked (PII Safe)` ON by default): bulk-provision synthetic `.invalid` or Alias Inbox cohorts, export one-time CSV credentials, and run 1-click Reset Password, Disable, Promote/Demote, Sign Out, or Delete.*

### Auditable Teacher Admin AWS Account Unbinding & Permanent No-TTL History

Anti-sharing locks (`User = ACCOUNT#<id>` in `AwsAccountTable`) intentionally block self-service account swapping. When a student exhausts lab credits mid-semester, instructors unbind them cleanly inside **Student Details**:

- **Endpoint & Least-Privilege IAM:** `POST /Admin/students/{email}/unbind-aws-account` (Cognito `teachers` RBAC + `X-Requested-With: AWSWarriorAdmin` + typed `confirm: "UNBIND"`). `TeacherAdminFunction` adds **only `dynamodb:DeleteItem`** on `AwsAccountTable` (never `PutItem`/`UpdateItem`, never reading secrets).
- **Safe Reverse-Lock Cleanup & Permanent History (No TTL):** Deletes `User = <email>` and removes `User = ACCOUNT#<prev_account>` **only if** `OwnerEmail` matches that student. [`teacher_admin/auth.py`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/StatefulGrader/teacher_admin/auth.py) writes permanent no-TTL records (omitting `expiresAt`) under `pk = AWS_ACCOUNT_HISTORY#<email>` in `AdminAuditTable` for both instructor unbinds (`UNBOUND` + reason) and student binds (`BOUND`), plus a 1-year `UNBIND_AWS_ACCOUNT` audit event.

![Teacher Admin Student Drilldown showing unbound status, permanent 2-row Account Change History and Add Passkey header action](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part12_screen_06_admin_unbind_history.jpg)
*Teacher Admin Student Details modal (PII masking ON, **Add Passkey** in header): after typing `UNBIND` with a reason, status refreshes to `not bound` while preserving the permanent `BOUND` → `UNBOUND` audit trail.*

---

## 5. 7-Sheet Stdlib-Only OOXML `.xlsx` Gradebook & 7 Anti-Cheating Detectors

In Tab 2 (**Gradebook & Integrity**), instructors inspect live moderation metrics and download a rich multi-worksheet Excel workbook via `GET /Admin/gradebook/export.xlsx` (plain CSV dumps were intentionally retired because flat text loses multi-tab cross-referencing).

![Teacher Admin Gradebook, Failure Log Analytics and Academic Integrity Triage](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part10_admin_03_gradebook_integrity.jpg)
*Gradebook & Integrity tab: failure counts, reset counts, median solve time, `-50%` Detailed Guide flags, masked PII, and live `Academic Integrity & Cheating Triage` rows.*

### Zero-Dependency OOXML `.xlsx` Engine (`excel_export.py`)

Rather than bundling `openpyxl` or `pandas` into Python Lambda, [`src/StatefulGrader/teacher_admin/excel_export.py`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/StatefulGrader/teacher_admin/excel_export.py) builds ECMA-376 `.xlsx` archives in memory using only Python stdlib (`zipfile`, `xml.sax.saxutils`, `io`, `math`, `re`) — complete with frozen navy headers, `autofilter`, explicit numeric cell types, sanitized sheet names (`<= 31` chars), and **formula-injection neutralization** (`sanitize_spreadsheet_text()` prefixes `=`, `+`, `-`, `@`, `\t`, `\r` with `'`).

| Worksheet | Key Moderation Data |
| - | - |
| **1. `Ranking_Summary`** | `Rank`, `Percentile`, `Email`, `TotalMarks`, `ChallengePasses`, `GuidedPasses(-50%)`, `TotalFailEvents`, `TotalResets`, `MedianSolveSec`, `IntegrityFlags`, `AwsAccountId`, `LastPassTime_HKT`, plus Voice Q&A/MP totals |
| **2. `Task_Submissions`** | Per-pass row: `Mark`, `FullMark`, `HintUsed`, `HintUnlockedAt_HKT`, `TaskStartedAt_HKT`, `SolveSeconds`, `FailsBeforePass`, `ResetsOnTask`, `TaskTimeRank`, `AwsAccountId` |
| **3. `Failure_Logs`** | Chronological failed `pytest` attempts per student/task — separating organic debugging from rapid blind retries |
| **4. `Integrity_Flags`** | Automated cheating/anomaly flags sorted `HIGH → MEDIUM → LOW` with timestamps and peer correlations |
| **5. `Task_Analytics`** | Per-mission cohort stats (`pass` counts, failure totals, `medianSolveSec`, `fastestSolveSec`) for difficulty calibration |
| **6. `Marks_Matrix`** | Wide student-by-task score matrix (`Rank`, `Email`, `TotalMarks`, `IntegrityFlagCount`, plus one column per `task_id`) |
| **7. `Times_Matrix`** | Wide student-by-task completion timestamp (`HKT` / `UTC`) matrix for spotting lockstep side-by-side submissions |

### Seven Zero-LLM Deterministic Academic-Integrity Detectors

![Teacher Admin 7 Deterministic Academic-Integrity Detectors and 7-Sheet OOXML Gradebook Coverage](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part10_chart_01_integrity_and_workbook_overview.jpg)
*Overview of the 7 deterministic integrity detectors (`HIGH` / `MEDIUM` / `LOW`) and 7 linked worksheets built in-memory by `excel_export.py`.*

`_detect_integrity_flags()` in [`teacher_admin/app.py`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/StatefulGrader/teacher_admin/app.py) correlates DynamoDB telemetry with **zero LLM calls**:

| Flag Code | Severity | Exact Detection Rule | What It Surfaces |
| - | - | - | - |
| **`SHARED_AWS_ACCOUNT`** | `HIGH` | Same `AwsAccountNumber` across `>= 2` distinct student logins | Shared AWS Academy account or pasted temp credentials |
| **`SCOUT_FOLLOWER_HINT_SHARE`** | `HIGH` | Student A unlocks `-50%` guide on task `T`; Student B passes clean (`0` fails, no hint) within `<= 900s` (`>= 2` tasks, or `1` task with `delta <= 120s` and `solveSeconds <= 90s`) | "Scout sacrifices 50% marks and screenshots steps to classmates who score 100%" |
| **`SYNC_PASS_CLUSTER`** | `HIGH` (`>= 3`) / `MEDIUM` (`2`) | Pair of students pass `>= 2` identical tasks within `<= 90s` | Coordinated lockstep copy-paste across tasks |
| **`ULTRA_FAST_SOLVE`** | `MEDIUM` | Clean pass in `<= 45s`, OR `<= 90s` and `< 20%` of cohort median (`>= 3` solvers) | Pre-written script/Terraform paste without organic debugging |
| **`HINT_RESET_ATTEMPT`** | `MEDIUM` | Unlocked `-50%` guide AND ran `>= 1` reset on that task (or `>= 3` total resets) | Trying to erase the permanent `-50%` guide penalty |
| **`FAILURE_SPAM`** | `LOW` | `>= 5` failures on a task, OR `3+` failures bursting within `180s` | Blind retries without reading `pytest-html` assertions |
| **`ZERO_FAIL_CLEAN_SWEEP`** | `LOW` | `>= 4` Challenge passes with `0` fails and `0` guides | Cohort outlier marker (review beside `SolveSeconds`) |

---

## 6. Five Production AWS Cognito Cutover Gotchas We Caught & Fixed

1. **`ALLOW_REFRESH_TOKEN_AUTH` vs. Refresh Token Rotation:** CDK's `userPool.addClient()` silently adds `ALLOW_REFRESH_TOKEN_AUTH`, causing CloudFormation failure when `RefreshTokenRotation: ENABLED` is set. **Fix:** Override `ExplicitAuthFlows` to `['ALLOW_USER_AUTH', 'ALLOW_USER_SRP_AUTH']`; the SPA refreshes via `/oauth2/token`.
2. **Reserved Cognito Domain Words (`aws`, `amazon`, `cognito`):** Verbatim stack names like `AwsWarriorDev` fail `UserPoolDomain` creation. **Fix:** `buildCognitoDomainPrefix()` strips reserved substrings and appends a deterministic hash + account suffix.
3. **`WebAuthnRelyingPartyID` 63-Char CloudFormation Limit (`F3033`):** Full prefix domains (`<prefix>.auth.<region>.amazoncognito.com`) can exceed 63 chars. **Fix:** Omit `WebAuthnRelyingPartyID` and set `WebAuthnUserVerification: 'preferred'` — Cognito binds passkeys automatically.
4. **Lazy `cryptography` Import for Layer-Free REST Lambdas:** Six fast-cold-start REST Lambdas omit `StatefulGraderLayer`. **Fix:** REST Lambdas read API Gateway's `requestContext.authorizer.claims` via stdlib only, importing `cryptography` lazily inside `verify_cognito_jwt()` exclusively for `/ws` RS256 JWKS verification.
5. **Detaching Legacy Usage Plan Keys Before Cutover:** Removing `AWS::ApiGateway::UsagePlan` fails with `ConflictException` if legacy keys stay attached — detach them via `aws apigateway delete-usage-plan-key` before `cdk deploy`.

---

## 7. Zero-AWS-Free-Tier Cost Analysis, Quick-Start Bootstrap & Verification

AWS Free Tier expires or is shared across AWS Organizations accounts. The table below estimates monthly costs for Part 8's identity and Teacher Admin layers in `us-east-1` **assuming ZERO AWS Free Tier**, separating the **zero-traffic idle baseline** from a **100-student classroom pilot** (4 weekly lab sessions/month, 200 optional Amazon SES `EMAIL_OTP` sign-in codes, 10 instructor unbinds, and weekly 7-sheet `.xlsx` gradebook exports):

| AWS Service & Part 8 Capability | Unit Pricing (`us-east-1`, Zero Free Tier) | Fixed Idle Baseline | 100-Student Monthly Pilot |
| - | - | - | - |
| **Amazon Cognito User Pools (Essentials)** (Managed Login v2, PKCE, Passkeys `WEB_AUTHN`, `EMAIL_OTP`) | `$0.00` up to `10,000` MAU (`$0.015 / MAU` above `10,000`) | `$0.00` | **`$0.00`** |
| **Amazon SES** *(Optional `-c emailOtp=true`; `$0.00` when disabled)* | `$0.10 / 1,000` outbound emails (200 OTPs/mo) | `$0.00` | **`≈$0.02`** |
| **Amazon DynamoDB On-Demand** (`AdminAuditTable` 1-yr audit + permanent no-TTL `BOUND`/`UNBOUND` history) | `$0.625 / 1M` WRUs, `$0.125 / 1M` RRUs, `$0.25 / GB-mo` | `$0.00` | **`< $0.01`** |
| **AWS Lambda + API Gateway** (`TeacherAdminFunction` + `TeacherAdminApi` `.xlsx` exports & user provisioning) | `$0.20 / 1M` requests + `$3.50 / 1M` REST calls | `$0.00` | **`< $0.01`** |
| **Total Part 8 Identity & Teacher Admin Cost** *(excl. Route 53 hosted zone `$0.50/mo` if newly created for SES)* | **100% serverless pay-as-you-go** | **`$0.00 / mo`** | **`≈$0.03 / mo`** |

### Bootstrapping Your First Instructor (Zero Secrets in Git or CloudFormation)

After running `cdk deploy`, bootstrap your first instructor directly through the AWS CLI — zero shared passwords in CloudFormation templates or git history:

```bash
POOL_ID="<CognitoUserPoolId from CDK outputs>"
TEACHER_LOGIN="instructor01@example.edu"   # or any synthetic login using e.g. teacher.invalid (or Alias Inbox if emailOtp=true)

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

Sign in at `https://<your-cloudfront-domain>/admin.html`, set your private password, click **Add Passkey** to enroll Face ID / Touch ID / Windows Hello, open **User Accounts**, and bulk-provision your entire class in seconds.

### Verification Summary

| Verification Layer | Command / Suite | Verified Result |
| - | - | - |
| **Frontend Unit & Parity Suite** | `cd web-game && node --test tests/*.test.mjs` | **`397 / 397` passed** (PKCE `S256`, `/passkeys/add`, token refresh identity stability, PII email masking, bulk provisioning CSV, Unbind UI & permanent history) |
| **Python StatefulGrader & Teacher Admin Suite** | `pytest src/StatefulGrader/tests/ -q` | **`91 / 91` passed** (RS256 JWKS rotation/expiry/tamper rejection, `teachers` RBAC `403`, zero credential projection, stdlib OOXML `.xlsx` binary & formula-injection neutralization, all 7 integrity detectors, `BOUND -> UNBOUND -> BOUND` history & cross-student lock safety) |
| **AWS CDK Infrastructure Suite** | `cd cdk && npm run check && npm test` | **`17 / 17` passed** (`AllowAdminCreateUserOnly: true`, `admin_only` recovery, `ESSENTIALS` + `WEB_AUTHN`, optional Amazon SES `EMAIL_OTP`, `Admin/*` `CACHING_DISABLED`, least-privilege `dynamodb:DeleteItem` on `AwsAccountTable`) |
| **Headless Chrome Browser & Live AWS E2E** | `cross-account-i18n-browser-integration.mjs` + `test_live_ws_integration.py` + `test_live_multiplayer_integration.py` | **All suites PASS (`0` runtime JS exceptions):** unauth `/Prod/*` & `/Admin/*` → `401`; student → `/Admin/*` → `403`; public `sign-up` → `NotAuthorizedException`; live `/Admin/users/provision`, `reset_password`, and `unbind-aws-account` verified end-to-end |

---

### Series Navigation

- **Previous:** [Part 7 — Real-Time Co-op Multiplayer with AWS Lambda MicroVMs, Option C Guardrails & FinOps Economics](https://builder.aws.com/content/3NdYVeIuVRJdsz3qsRUYeNDymhO/the-legend-of-aws-warrior-part-7-co-op-multiplayer-150-player-3d-rooms-on-aws-lambda-microvms)
- **Next:** [Part 9 — How to Generate Hands-On AWS Missions with Strands Python, AgentSkills & 3-Mode Verification](https://builder.aws.com/content/3NdZievHY5FQjCcmxFgti4oJNhE/the-legend-of-aws-warrior-part-9-gen-missions-autonomous-aws-mission-generation-and-3-mode-verification)
- **Full Series Index:** [The Legend of AWS Warrior — 12-Part Technical Blog Series](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/tree/main/docs/blog)
- **Instructor Runbook:** [Teacher Admin Portal & Academic Integrity Guide](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/docs/TEACHER_ADMIN_GUIDE.md)
