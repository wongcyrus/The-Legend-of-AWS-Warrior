# Teacher Admin Portal & Academic Integrity Guide (`/admin.html`)

The **Teacher Admin Portal** gives instructors a zero-SSH browser console at `/admin.html` (backed by `/Admin/*` API Gateway routes and `src/StatefulGrader/teacher_admin/`) for grading moderation, academic-integrity triage, student key management, Lab Pack inspection, Co-op MicroVM governance, and Voice Q&A question-bank curation.

![Teacher Admin Architecture Blueprint](images/aws_warrior_v2_part10_teacher_admin_architecture.jpg)

---

## 1. Deployment & Security Guarantees

Provide a dedicated `AdminPassword` parameter (minimum **12 characters**, strictly separate from `SecretHash`) during CDK deploy:

```bash
cd cdk
npm run build -- --voice --multiplayer
npm run deploy -- -c voice=true -c multiplayer=true \
  --parameters SecretHash='<student-keygen-secret>' \
  --parameters AdminPassword='<distinct-12plus-char-admin-password>'
```

### Security Controls Enforced in Production

| Control | Technical Mechanism | Source |
| --- | --- | --- |
| **Fail-Closed Password Auth** | Returns HTTP `503` if `ADMIN_PASSWORD` env var is unset or `< 12` characters. Explicitly refuses `SecretHash`. Constant-time comparison via `hmac.compare_digest`. | [`src/StatefulGrader/teacher_admin/auth.py`](../src/StatefulGrader/teacher_admin/auth.py) |
| **Signed Cookie Sessions (`2h`)** | `POST /Admin/auth/login` issues cookie `aws_warrior_admin` with `HttpOnly; Secure; SameSite=Strict; Path=/Admin; Max-Age=7200` (`SESSION_TTL_SECONDS = 7200`). No browser `localStorage` tokens. | [`src/StatefulGrader/teacher_admin/auth.py`](../src/StatefulGrader/teacher_admin/auth.py) |
| **CSRF Protection** | Mutating requests require header `X-Requested-With: AWSWarriorAdmin` paired with `SameSite=Strict` cookies. | [`web-game/v2/admin-page.js`](../web-game/v2/admin-page.js) |
| **IP Brute-Force Lockout** | `5` failed logins from one IP within `900s` (`15m`) trigger HTTP `429` lockout tracked in `AdminAuditTable` (`365`-day TTL). | [`src/StatefulGrader/teacher_admin/auth.py`](../src/StatefulGrader/teacher_admin/auth.py) |
| **Zero Secret / Credential Leaks** | `AwsAccountTable` scans use `ProjectionExpression="#u, #t, AwsAccountNumber"`, omitting `AccessKeyId`, `SecretAccessKey`, and `SessionToken`. Every `/Admin/*` response sets `Cache-Control: no-store`. | [`src/StatefulGrader/teacher_admin/app.py`](../src/StatefulGrader/teacher_admin/app.py) |
| **Cache & Crawler Isolation** | `CloudFront` binds `Admin/*` to `CACHING_DISABLED` + `ALL_VIEWER_EXCEPT_HOST_HEADER`; `web-game/sw.js` bypasses `/Admin/`, `/admin`, and `/admin.html`; `admin.html` sets `noindex, nofollow`. | [`cdk/lib/warrior-stack.ts`](../cdk/lib/warrior-stack.ts), [`web-game/sw.js`](../web-game/sw.js) |

![Teacher Admin Sign-In dialog at /admin.html](images/part10_admin_01_login.jpg)

---

## 2. Default-ON PII Email Masking (Classroom Safe)

When presenting marks or troubleshooting steps on a projector, Zoom share, or recorded walkthrough, click **`Mask Emails: ON`** (enabled by default in `web-game/v2/admin-page.js` via `maskEmail()` and `maskEmailsInText()`):

- Student addresses display as masked forms (for example `cy***@v***.hk`) across **Overview Audit Logs**, **Gradebook Rows**, **Integrity Triage Evidence**, **Keys & Roster**, and **Co-op Moderation**.
- Exporting the **`.xlsx` workbook** produces complete unmasked moderation sheets (`Email`, `AwsAccountId`, `Time_UTC`, `Time_HKT`) strictly within the downloaded local file for grading uploads.

---

## 3. Workspace Tabs Reference

### 3.1 Overview & Live Audit Log

Monitors active key issuance, total passes/fails, valid vs. `<15m` expiring vs. expired Learner Lab credentials, active Co-op MicroVM baselines, Voice Q&A coverage, and the 1-year `AdminAuditTable` action log.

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

### 3.3 Keys & Roster Governance

Issue single or bulk student API keys, audit masked Learner Lab credential freshness (`Valid`, `<15m`, `Expired`), reset per-task student state, or selectively clear `-50%` Detailed Guide penalties with audit logging.

![Keys and Roster tab](images/part10_admin_04_keys_roster.jpg)

### 3.4 Lab Packs

Inspect DynamoDB `GraderConfigTable` active mission packs, S3 ZIP archive bindings, and challenge metadata.

![Lab Packs tab](images/part10_admin_05_lab_packs.jpg)

### 3.5 Co-op Governance

Control live MicroVM multiplayer state (~2s kill-switch), inspect active Firecracker MicroVMs/rooms, edit DynamoDB dynamic blocked display-name terms (`exact:` whole-word and substring entries), and reset/lock student Co-op names.

![Co-op Governance tab](images/part10_admin_06_coop_governance.jpg)

### 3.6 Voice Q&A Bank

Search and filter the `302`-service Voice Practice bank (`302` approved questions across `302` AWS services + draft moderation), complementing the private backup repository (`aws-warrior-voice-questions-private`).

![Voice Q&A Bank tab](images/part10_admin_07_voice_qa_bank.jpg)

---

## 4. Verification & Related Documentation

- **Technical Deep Dive:** [`docs/blog/PART10_TEACHER_ADMIN_AND_ACADEMIC_INTEGRITY.md`](blog/PART10_TEACHER_ADMIN_AND_ACADEMIC_INTEGRITY.md)
- **Co-op Architecture & Cost Guide:** [`docs/COOP_MULTIPLAYER_ARCHITECTURE_AND_COST.md`](COOP_MULTIPLAYER_ARCHITECTURE_AND_COST.md)
- **Automated Verification (`15 December 2026`):**
  - `pytest src/StatefulGrader/tests/ -q` (`86 passed, 7 skipped`)
  - `cd web-game && node --test tests/*.test.mjs` (`366 passed, 0 failed`)
  - `cd cdk && npm test` (`14 passed, 0 failed`)
