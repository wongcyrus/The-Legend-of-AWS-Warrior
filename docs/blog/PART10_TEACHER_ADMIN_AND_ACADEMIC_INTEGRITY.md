## The Legend of AWS Warrior V2 (Part 10 — Zero-Secret Teacher Admin Portal, 7-Sheet OOXML Excel Moderation & Deterministic Academic Integrity): Hardened Auth, Screen-Share PII Masking, 7 Anti-Cheating Detectors & Voice Q&A Private Backups

**By Cyrus Wong**
*AWS AI Hero | AWS AI User Group Hong Kong Leader | Programme Leader of Higher Diploma in Cloud and Data Centre Administration (IT114115), Hong Kong Institute of Information Technology (HKIIT)*

> **Scope (15 December 2026).** Once an interactive 3D AWS lab platform runs with real university cohorts, instructors need three things every week without opening the AWS Console: **one-click class moderation in Excel**, **explainable cheating triage backed by timestamps and AWS account IDs**, and **zero-SSH governance over student keys, lab packs, Co-op MicroVMs, and the Voice Q&A bank**. Most "quick admin dashboards" become security liabilities—reusing `SecretHash`, caching authenticated responses inside CloudFront or Service Workers, exposing raw student emails on classroom projectors, or shipping heavyweight spreadsheet libraries into Lambda. This post documents the **Teacher Admin Portal (`/admin.html`)** engineered for **[The Legend of AWS Warrior V2](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior)**, along with its **7-sheet stdlib-only OOXML `.xlsx` exporter**, **7 deterministic academic-integrity detectors**, **default-ON screen-share PII email masking**, and **standalone Voice Q&A private Git backup**.
>
> **Update (Part 11 — 16 December 2026):** Authentication for both students and instructors has since been upgraded from `x-api-key` + `AdminPassword` to **Amazon Cognito User Pools (`teachers` group RBAC, Managed Login v2, Passkeys, and admin-provisioned synthetic accounts with zero stored real emails)**. See [Part 11 — Zero-PII Amazon Cognito Auth, Passkeys & Admin-Provisioned Classrooms](PART11_COGNITO_PASSKEYS_AND_ZERO_PII_AUTH.md) and the updated [Teacher Admin Guide](../TEACHER_ADMIN_GUIDE.md).

![The Legend of AWS Warrior V2 Part 10 — Zero-Secret Teacher Admin Portal, 7-Sheet Excel Gradebook and Academic Integrity Engine](../images/aws_warrior_v2_blog_part10_cover.jpg)

---

## 1. The Operational Problem: What Happens Between "Students Play Labs" and "Instructors Submit Final Grades"

During Parts 1–9 of this series, every feature focused on the student experience and autonomous backend agents: 13 roaming NPC guides, CloudFormation mission setups, `pytest` monster-kill grading, Bedrock AgentCore voice exams, and direct-TLS Co-op MicroVMs.

In real semesters at HKIIT, running labs across dozens of students exposes a second engineering gap on the **instructor side**:

1. **Moderator Ranking Needs Time + Failures, Not Just Marks:** Two students both score `160 / 160`. One passed cleanly after two careful debugging attempts; another unlocked `-50%` Detailed Guides, reset multiple tasks, or passed two tasks within seconds of a classmate finishing. Plain CSV dumps collapse everything into flat text and erase multi-tab relationships.
2. **Academic Integrity Requires Proof, Not Vibes:** Educators need deterministic answers to concrete questions: *Did two students paste the same 12-digit AWS Academy account ID?* *Did Student A pay the `-50%` guide penalty as a "scout" and feed answers to Student B?* *Who is resetting tasks repeatedly to hunt for full marks?*
3. **Screen-Sharing in Lecture Theatres Leaks PII:** Pulling up a gradebook on a lecture projector or Zoom call while walking through cohort bottlenecks immediately exposes student email addresses unless masking is built in and **ON by default**.
4. **Never Hand Out `SecretHash` or Cache Admin Routes:** Sharing the deployment's `SecretHash` as an "admin password" would conflate instructor authentication with student API-key encryption—and putting an `/Admin/*` route behind CloudFront or a browser Service Worker without explicit cache bypass would risk serving stale or cached responses.

To solve all four cleanly, CDK now provisions an isolated **Teacher Admin Portal** at `/admin.html` backed by `/Admin/*` on API Gateway and a dedicated Python 3.14 Lambda handler (`src/StatefulGrader/teacher_admin/app.py`).

![Teacher Admin Portal Security, 7-Sheet OOXML Export and Academic Integrity Architecture](../images/aws_warrior_v2_part10_teacher_admin_architecture.jpg)

---

## 2. Isolated Security Boundary: Fail-Closed Auth, Zero `SecretHash` & Cache Bypass

[`src/StatefulGrader/teacher_admin/auth.py`](../../src/StatefulGrader/teacher_admin/auth.py) isolates instructor access into its own cryptographic boundary—completely separate from student `SecretHash` key derivation:

| Defense Layer | Implementation Detail |
| --- | --- |
| **Dedicated `AdminPassword` (`>= 12` chars)** | Provisioned via a masked CloudFormation `NoEcho` parameter `AdminPassword` (`MIN_ADMIN_PASSWORD_LEN = 12`). Auth verifies password equality with constant-time `hmac.compare_digest` after PBKDF2/SHA-256 verification and **fails closed with HTTP `503`** if `ADMIN_PASSWORD` is missing or shorter than 12 characters. **`SecretHash` is explicitly rejected.** |
| **Signed `HttpOnly` Cookie (`2h` TTL)** | Successful `POST /Admin/auth/login` sets `aws_warrior_admin=<payload>.<sig>; HttpOnly; Secure; SameSite=Strict; Path=/Admin; Max-Age=7200` (`SESSION_TTL_SECONDS = 7200`), signed with a dedicated per-session HMAC key rather than exposing bearer tokens to `localStorage` or `document.cookie`. |
| **Mandatory CSRF Header** | Every state-changing request (`POST` / `PUT` / `DELETE`) requires `X-Requested-With: AWSWarriorAdmin`, paired with `SameSite=Strict` cookies and strict same-origin CloudFront routing. |
| **`5 / 15m` IP Lockout** | Five failed logins from the same source IP within `900` seconds (`LOCKOUT_WINDOW_SECONDS = 900`, `LOCKOUT_MAX_FAILURES = 5`) trigger HTTP **`429`** backoff tracked in DynamoDB `AdminAuditTable` (with automatic `365`-day TTL `AUDIT_TTL_SECONDS = 365 * 86400`). |
| **Zero Secret / Credential Projection** | Every response returns `Cache-Control: no-store`. Scanning `AwsAccountTable` explicitly sets `ProjectionExpression="#u, #t, AwsAccountNumber"` so `AccessKeyId`, `SecretAccessKey`, and `SessionToken` **never leave DynamoDB** and are never serialized to the Teacher Admin browser. |
| **Dedicated API Gateway + Cache Bypass** | `TeacherAdminApi` deploys on API Gateway stage `Admin` (`ThrottlingRateLimit: 20`, `BurstLimit: 40`, `BinaryMediaTypes` configured for `.xlsx`). CloudFront maps `Admin/*` with `CACHING_DISABLED` + `ALL_VIEWER_EXCEPT_HOST_HEADER`, `admin.html` carries `<meta name="robots" content="noindex, nofollow">`, and `web-game/sw.js` explicitly bypasses `/Admin/`, `/admin`, and `/admin.html`. |

![Teacher Admin Sign-In screen over AWS Warrior Admin Portal](../images/part10_admin_01_login.jpg)
*Fail-closed login at `/admin.html`: authenticates solely against the dedicated `AdminPassword` parameter (never `SecretHash`), issues an `HttpOnly; SameSite=Strict` cookie scoped to `/Admin`, and enforces a `5`-failure / `15`-minute IP lockout.*

---

## 3. Six Purpose-Built Workspaces & Default-ON PII Email Masking

Every route inside `web-game/v2/admin-page.js` keeps PII off shared screens by default: a global **`Mask Emails: ON`** toggle (`#admin-mask-emails-btn`) masks addresses across the Overview audit table, Gradebook rows, Integrity evidence strings (`cy***@v***.hk`), Keys & Roster table, and Co-op player moderation logs—and can be toggled explicitly when reviewing individual records privately.

### Tab 1: Overview & Live Audit Log (`#tab-overview`)

At a glance, instructors see **Student Keys**, **Passed Submissions**, **Failed Submissions**, **Learner Lab Credentials** (`Valid` vs. `Expiring <15m` vs. `Expired`), **Co-op MicroVMs** (running VM count + live hourly estimate), and **Voice Q&A Bank** health (`302` approved questions across `302` AWS services, plus `4` drafts), backed by the immutable 1-year `AdminAuditTable` log below.

![Teacher Admin Overview and Live Admin Audit Log with Email Masking ON](../images/part10_admin_02_overview_audit.jpg)
*Overview KPIs and immutable `AdminAuditTable` stream (`overview`, `gradebook`, `audit`) with PII Email Masking ON by default.*

### Tab 2 & 3: Keys & Roster Governance (`#tab-keys`) + Lab Packs (`#tab-packs`)

Rather than SSH-ing into jump boxes to run Python scripts, instructors can **issue keys** (generating the deterministic XOR-encoded key cleanly without ever calling `GET /Prod/keygen` in browser history), **bulk-import emails**, inspect per-student **`Passed / Fail / Resets / Learner Lab Credential Expiry / Co-op Status`**, trigger clean **Task Progress Resets** or **Detailed Guide Penalty Clears** with audit trail entries, and switch active **`Lab Packs`** (`sources/` metadata and `S3` ZIP packs).

![Teacher Admin Keys, Students and Learner Lab Roster with Masked Emails](../images/part10_admin_04_keys_roster.jpg)
*Keys & Roster workspace: issue or bulk-import student API keys, audit masked Learner Lab credential expiry (`Expiring <15m` / `Expired`), and reset per-task state or `-50%` guide penalties.*

![Teacher Admin Lab Packs workspace](../images/part10_admin_05_lab_packs.jpg)
*Lab Packs workspace: inspect DynamoDB `GraderConfigTable` active challenge packs, S3 ZIP bundle paths, and task counts.*

### Tab 4: Co-op Governance & Bedrock Blocklist (`#tab-coop`)

Connects directly to `MultiplayerRoomTable` and AgentCore MicroVM listing APIs so instructors can execute the **~2-second Co-op kill-switch**, inspect running MicroVMs and live rooms, edit the **Live DynamoDB Blocked Display-Name Terms** (`exact:` whole-word and substring rules—layered cleanly alongside CDK `MP_NAME_BLOCKLIST` and Amazon Bedrock Guardrails), and reset or lock any student's Co-op display name.

![Teacher Admin Co-op MicroVM and Display-Name Moderation Governance](../images/part10_admin_06_coop_governance.jpg)
*Co-op Governance tab: one-click MicroVM enable/disable switch, live room inventory, dynamic DynamoDB display-name blocklist editor, and per-student name lock controls.*

### Tab 5: Voice Q&A Bank Inspector (`#tab-voice`)

Displays the live coverage across all `302` AWS service plaques, highlights draft vs. approved question counts (`302 / 302` services covered in Dev), lets instructors search/filter services or languages, and allows promoting drafts or inspecting rubrics without exporting raw DB dumps to the browser DOM prematurely.

![Teacher Admin Voice Q&A Bank Inspector covering 302 AWS services](../images/part10_admin_07_voice_qa_bank.jpg)
*Voice Q&A Bank tab: live coverage tracking across `302 / 302` AWS services with status filters and approved/draft question moderation.*

---

## 4. Gradebook, Failure Logs, 7-Sheet OOXML `.xlsx` Export & 7 Anti-Cheating Detectors

In **Tab 2 (`Gradebook & Integrity`)**, the instructor gets two live moderation tables plus a one-click **`Export Excel (.xlsx)`** download (`GET /Admin/gradebook/export` and `/Admin/gradebook/export.xlsx`). Older single-table CSV buttons were intentionally removed in favor of an enriched multi-sheet Excel workbook engineered around moderation workflows.

![Teacher Admin Gradebook, Failure Log Analytics and Academic Integrity Triage](../images/part10_admin_03_gradebook_integrity.jpg)
*Gradebook & Integrity tab: failure counts, reset counts, median solve time, `-50%` guide flags, masked PII, and live `Academic Integrity & Cheating Triage` rows (including real `HINT_RESET_ATTEMPT` telemetry).*

### Zero-Dependency OOXML `.xlsx` Engine (`excel_export.py`)

Deploying `openpyxl` or `pandas` inside Python Lambda adds megabytes of native wheels and cold-start overhead. [`src/StatefulGrader/teacher_admin/excel_export.py`](../../src/StatefulGrader/teacher_admin/excel_export.py) instead builds standards-compliant ECMA-376 Excel `.xlsx` archives directly in memory using only Python stdlib (`zipfile`, `xml.sax.saxutils`, `io`, `math`, `re`), producing:

- Frozen top header rows with styled navy column headers (`bold`, `autofilter`, explicit numeric cell typing vs. strings, bounded auto-sized column widths)
- Validated worksheet names (`<= 31` chars, forbidden punctuation replaced) and invalid XML 1.0 character stripping
- **CSV / Excel Formula-Injection Neutralization (`_FORMULA_PREFIXES`)**: Any cell string beginning with `=`, `+`, `-`, `@`, `\t`, or `\r` is automatically prefixed with `'` inside `sanitize_spreadsheet_text()` so malicious student strings never execute inside desktop Excel.

Each workbook contains **7 linked worksheets**:

| Worksheet | Columns & Purpose for Grading Moderation |
| --- | --- |
| **1. `Ranking_Summary`** | `Rank`, `Percentile`, `Email`, `Pack`, `TotalMarks`, `FullMarksTotal`, `PassedTasks`, `ChallengePasses`, `GuidedPasses(-50%)`, `TotalFailEvents`, `TasksFailedNotPassed`, `TotalResets`, `MedianSolveSec`, `IntegrityFlagCount`, `IntegrityFlags`, `AwsAccountId`, `FirstPassTime_UTC`, `LastPassTime_UTC`, `LastPassTime_HKT`, `VoiceReadingPassed`, `VoiceQAPassed`, `VoiceMP` |
| **2. `Task_Submissions`** | Every passed task row with `Email`, `Pack`, `Task`, `Mark`, `FullMark`, `HintUsed`, `HintUnlockedAt_HKT`, `TaskStartedAt_HKT`, `Time_UTC`, `Time_HKT`, `SolveSeconds`, `FailsBeforePass`, `ResetsOnTask`, `TaskTimeRank`, `AwsAccountId`, `Status` |
| **3. `Failure_Logs`** | Chronological failed `pytest` grading attempts per student/task (linking failure counts and bursts directly to debugging vs. blind brute forcing) |
| **4. `Integrity_Flags`** | All automated cheating/anomaly flags sorted `HIGH -> MEDIUM -> LOW` with concrete timestamps and peer correlations |
| **5. `Task_Analytics`** | Cohort statistics per mission (`pass` counts, failure totals, `medianSolveSec`, `fastestSolveSec`, `firstPassHkt`, `lastPassHkt`) to calibrate lab difficulty |
| **6. `Marks_Matrix`** | Wide student-by-task matrix (`Rank`, `Email`, `TotalMarks`, `PassedTasks`, `TotalFailEvents`, `IntegrityFlagCount`, `LastPassTime_HKT`, followed by one column per `task_id`) |
| **7. `Times_Matrix`** | Wide student-by-task completion timestamp (`HKT` / `UTC`) matrix for spotting side-by-side submission timelines |

### Seven Deterministic Academic-Integrity Detectors

![Teacher Admin 7 Deterministic Academic-Integrity Detectors and 7-Sheet OOXML Gradebook Coverage](../images/part10_chart_01_integrity_and_workbook_overview.jpg)
*Visual summary of the 7 zero-LLM academic-integrity detectors (`HIGH` / `MEDIUM` / `LOW` severity thresholds) and the 7 structured worksheets generated in-memory by the stdlib-only OOXML `.xlsx` builder.*

`_detect_integrity_flags()` in [`src/StatefulGrader/teacher_admin/app.py`](../../src/StatefulGrader/teacher_admin/app.py#L554-L798) correlates existing DynamoDB telemetry (`PassedTable`, `FailedTable`, `TaskStateTable`, `AwsAccountTable`) using zero LLM calls and reproducible math:

| Flag Code | Default Severity | Exact Detection Rule | What It Surfaces |
| --- | --- | --- | --- |
| **`SHARED_AWS_ACCOUNT`** | `HIGH` | Same `AwsAccountNumber` recorded across `>= 2` distinct student emails | Two students sharing one AWS Academy Learner Lab account or pasting shared temp credentials |
| **`SCOUT_FOLLOWER_HINT_SHARE`** | `HIGH` | Student A unlocks `-50%` Detailed Guide on task `T`, and Student B passes `T` clean (`hintUsed == False`, `failsBeforePass == 0`) within `<= 900s` (`>= 2` tasks, or `1` task with `delta <= 120s` and `solveSeconds <= 90s`) | Classic "scout sacrifices 50% marks on one account, screenshots steps to classmates who submit for 100%" |
| **`SYNC_PASS_CLUSTER`** | `HIGH` (`>= 3` tasks) / `MEDIUM` (`2` tasks) | Pair of students pass `>= 2` identical tasks within `<= 90` seconds of each other | Coordinated lockstep copy-paste across tasks |
| **`ULTRA_FAST_SOLVE`** | `MEDIUM` | Clean Challenge pass (`0` fails, no hint) in `<= 45s`, OR `<= 90s` and `< 20%` of cohort median when cohort has `>= 3` solvers | Pre-written Terraform/script paste without organic setup/debugging time |
| **`HINT_RESET_ATTEMPT`** | `MEDIUM` | Student unlocked `-50%` Detailed Guide on a task AND executed `>= 1` task reset on that task (or `>= 3` total resets across the pack) | Attempting to wash away the permanent `-50%` penalty via resets |
| **`FAILURE_SPAM`** | `LOW` | `>= 5` failed submissions on a task, OR `3+` failed submissions bursting within `180` seconds | Rapid blind retries without reading `pytest-html` assertions |
| **`ZERO_FAIL_CLEAN_SWEEP`** | `LOW` | `>= 4` Challenge passes with `0` failed attempts and `0` unlocked guides | Informational cohort outlier marker (review alongside `SolveSeconds` and `SYNC_PASS_CLUSTER`) |

---

## 5. Private Voice Q&A Question Bank Backup (`aws-warrior-voice-questions-private`)

Because autonomous generation via AWS Strands + Nova Web Grounding + OpenTelemetry tracing (Part 8) represents real compute time and curated trilingual rubrics (`en-US`, `zh-HK`, `zh-CN`), we consolidated all generated JSON exports (`admin/private-questions/`) and gzipped Strands execution traces (`traces/`) into a dedicated **private backup repository** (`wongcyrus/aws-warrior-voice-questions-private`):

- **`306` total questions** (`302` approved + `4` draft questions across `302` AWS services, verified in `manifest.json`)
- **`281` gzipped Strands OTel trace archives** preserved cleanly in `.gitignore`-free version control inside the private repo
- Repeatable sync script (`scripts/backup_from_dynamodb.py`) to snapshot fresh DynamoDB `QUESTION_BANK` items back into the private backup repo whenever instructors author or refine questions in the Teacher Admin UI

*(The public repository retains the strict `admin/private-questions/` `.gitignore` entry plus pre-commit hooks blocking any accidental leak of unapproved rubrics or student emails.)*

---

## 6. Deployment & Verified Test Suites (15 December 2026)

To enable the Teacher Admin Portal on any CDK deployment (`AwsWarrior` or `AwsWarriorDev`), supply `AdminPassword` (`>= 12` characters—distinct from `SecretHash`):

```bash
cd cdk
npm run deploy -- -c voice=true -c multiplayer=true \
  --parameters SecretHash='replace-with-student-key-secret' \
  --parameters AdminPassword='replace-with-distinct-12plus-char-admin-password'
```

Open `/admin.html` on your stack's `WebsiteUrl` (`CloudFrontUrl`). Operational runbooks, IAM/DynamoDB boundary tables, and step-by-step triage playbooks live in [**`docs/TEACHER_ADMIN_GUIDE.md`**](../TEACHER_ADMIN_GUIDE.md).

### Verified Test Coverage Across All Layers

| Test Suite | Command | Verified Result |
| --- | --- | --- |
| **Python Grader & Teacher Admin Suite** | `pytest src/StatefulGrader/tests/ -q` | **`86 passed, 7 skipped`** (OOXML `.xlsx` binary structure + zip/XML schema, formula injection neutralization, fail-closed auth `503`/`401`/`429`, zero `SecretHash` acceptance, zero `AccessKeyId`/`SecretAccessKey` projection, all 7 integrity detectors) |
| **Frontend V2 & Admin JS Suite** | `cd web-game && node --test tests/*.test.mjs` | **`366 passed, 0 failed`** (`maskEmail`, `maskEmailsInText`, integrity triage table rendering, CSV button removal, Co-op/Voice UI guards) |
| **AWS CDK Infrastructure Suite** | `cd cdk && npm test` | **`14 passed, 0 failed`** (`TeacherAdminFunction`, `TeacherAdminApi` stage `Admin` with `.xlsx` binary media type, `AdminAuditTable`, `Admin/*` CloudFront `CACHING_DISABLED` behavior, `AdminPassword` `NoEcho` parameter) |

---

### Series Navigation
- **Previous:** [**Part 9 — Real-Time Co-op Multiplayer with AWS Lambda MicroVMs, Option C Guardrails & FinOps Economics**](PART9_COOP_MULTIPLAYER_LAMBDA_MICROVMS.md)
- **Full Series Index:** [**The Legend of AWS Warrior V2 — 10-Part Technical Blog Series**](README.md)
- **Instructor Runbook:** [**Teacher Admin Portal & Academic Integrity Guide**](../TEACHER_ADMIN_GUIDE.md)
