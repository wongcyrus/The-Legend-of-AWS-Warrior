> **Series:** Part 12 of 12 in **[The Legend of AWS Warrior V2](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/tree/main/docs/blog)** — following [Part 11 (Zero-PII Amazon Cognito Auth, Passkeys & Admin-Provisioned Classrooms)](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/docs/blog/PART11_COGNITO_PASSKEYS_AND_ZERO_PII_AUTH.md).

**By Cyrus Wong**
*AWS AI Hero | AWS AI User Group Hong Kong Leader | Programme Leader of Higher Diploma in Cloud and Data Centre Administration (IT114115), Hong Kong Institute of Information Technology (HKIIT)*

> **Summary:** Discover how **[The Legend of AWS Warrior V2](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior)** expanded beyond 4-hour AWS Academy Learner Labs with zero-key Cross-Account IAM Roles (`sts:AssumeRole` + per-student HMAC `ExternalId` + 1-click CloudFormation), pack-level `targetEnvironment` guardrails, auditable Teacher Admin account unbinding with permanent bind/unbind history, self-service Cognito Passkeys (`/passkeys/add`) + optional Amazon SES `EMAIL_OTP` designed to pair seamlessly with our [Closed-Loop Zero-PII Alias Inbox](https://builder.aws.com/content/3NbdRyXs427ycP4y83VCy8gIHRn/part-1-building-a-closed-loop-zero-pii-alias-inbox-on-amazon-ses-and-aws-serverless), extensible trilingual UI (`en` / `zh-HK` / `zh-CN`), and CC0 per-scene & Boss background music — all verified with a headless Chrome visual layout suite and adding `≈$0.07/month` in incremental AWS pilot costs (assuming zero AWS Free Tier).

![Beyond AWS Academy: Zero-Key Cross-Account IAM Roles, Auditable Unbinding, Passkeys, Trilingual UI and BGM — Part 12 Cover](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/aws_warrior_v2_blog_part12_cover.jpg)

---

## 1. Why Expand Beyond 4-Hour AWS Academy Learner Lab Sessions?

For our core university cloud courses, **AWS Academy Learner Lab** remains the primary zero-billing sandbox for students. However, real classroom feedback surfaced four friction points as we expanded the platform to more cohorts and advanced security labs:

1. **4-Hour Session Expiry & IAM Restrictions**: Learner Lab issues temporary `ASIA*` STS credentials that expire every 4 hours, and its VocLabs Service Control Policy (SCP) forbids creating IAM Roles, Policies, or KMS Keys — limiting advanced least-privilege IAM and encryption labs.
2. **AWS Free Plan & Sandbox Accounts Without Storing Static Keys**: Students practicing on credit-capped **AWS Free Plan** or dedicated sandbox accounts should never have to copy-paste long-lived `AKIA*` access keys into a web app — and must be clearly warned **never** to connect a real or production AWS account linked to a credit card.
3. **Out-of-Credits Account Switching With Full Auditability**: Students occasionally exhaust their lab credits mid-semester and need an instructor to unbind their old AWS account so they can connect a replacement — without losing the academic-integrity trail of which AWS accounts each student previously used.
4. **Multilingual Classroom Accessibility, Smooth Passkey Onboarding & RPG Immersion**: Hong Kong and Greater Bay Area cohorts benefit from instant **English / Traditional Chinese (`zh-HK`) / Simplified Chinese (`zh-CN`)** UI switching, 1-click Passkey enrollment (plus optional Amazon SES Email OTP for cohorts using real emails), and region-specific ambient music that ducks automatically during Voice Practice.

We designed every upgrade under a strict **zero-regression contract**: existing AWS Academy Learner Lab packs (with no `pack.json`) and 4-hour `ASIA*` workflows continue working untouched.

---

## 2. Three Account Connection Modes — Centered on Zero-Key Cross-Account IAM Roles

In [`src/StatefulGrader/common/aws_credentials.py`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/StatefulGrader/common/aws_credentials.py) and [`src/StatefulGrader/platform_api/app.py`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/StatefulGrader/platform_api/app.py), Account B grading now supports three explicit authentication modes while keeping Account A (platform) and Account B (student) subprocess credentials strictly isolated:

| Mode | Auth Identifier | Stored in `AwsAccountTable` | Session Expiry | Best For |
| - | - | - | - | - |
| **AWS Academy Learner Lab** (`sts_temp`) | `ASIA*` + Secret + `SessionToken` | Temporary 4h credentials | ≈4 hours (student refreshes via Learner Lab) | Standard AWS Academy courses |
| **Cross-Account IAM Role** (`cross_account_role`) *(Recommended for Free Plan)* | 12-digit AWS Account ID or `AwsWarriorGraderRole` ARN + per-student `ExternalId` | `RoleArn` + `ExternalId` (**zero static keys**) | **Never expires** (fresh 1-hour STS token minted via `sts:AssumeRole` on every run) | AWS Free Plan & dedicated sandbox accounts |
| **Static IAM User Key** (`iam_key`) *(Advanced fallback)* | `AKIA*` + Secret (`SessionToken` optional) | Access key pair | Until rotated/deleted | Advanced or legacy sandbox setups |

### 2.1 Confused-Deputy Protection & Least-Privilege Guardrails

To eliminate static secrets and follow [AWS IAM confused-deputy prevention best practices](https://docs.aws.amazon.com/IAM/latest/UserGuide/confused-deputy.html), we ship a 1-click CloudFormation template at [`web-game/resources/templates/account-b-role.cfn.yaml`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/resources/templates/account-b-role.cfn.yaml) (validated with `cfn-lint` with 0 errors and 0 warnings):

```mermaid
sequenceDiagram
    actor Student
    participant UI as Game / Portal UI
    participant API as AwsAccountFunction (Account A)
    participant CFN as AWS CloudFormation (Account B)
    participant STS as AWS STS
    participant Grader as StatefulGameCommandFunction

    Student->>UI: Open Account -> AWS Free Plan (Role)
    UI->>API: GET /Prod/awsaccount?action=status
    API-->>UI: graderAccountId, personal ExternalId, 1-click Quick-Create URL
    Student->>CFN: Click Launch CloudFormation Stack (pre-filled params)
    CFN-->>Student: Creates AwsWarriorGraderRole (+ optional LabRole)
    Student->>UI: Enter 12-digit Account ID (auto-builds Role ARN)
    UI->>API: POST /Prod/awsaccount { role_arn }
    API->>STS: sts:AssumeRole(RoleArn, ExternalId, DurationSeconds=3600)
    STS-->>API: Verified Account ID (short-lived token discarded)
    API-->>UI: Connected · Account 111111111111 · Role
    Note over Grader,STS: On every setup/check/cleanup run,<br/>Grader assumes AwsWarriorGraderRole fresh (1h role-chaining cap)
```

Key security controls enforced in both CDK ([`cdk/lib/warrior-stack.ts`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/cdk/lib/warrior-stack.ts)) and [`account-b-role.cfn.yaml`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/resources/templates/account-b-role.cfn.yaml):

- **Per-Student HMAC `ExternalId`**: Derived deterministically from the student's verified Cognito identity via `derive_student_external_id(email)` and pre-filled into the CloudFormation Quick-Create URL — preventing confused-deputy attacks where Student A tries to guess Student B's Role ARN.
- **Strict Role Name Prefix**: Both the platform validator (`CROSS_ACCOUNT_ROLE_ARN_RE`) and CDK's IAM policy restrict `sts:AssumeRole` strictly to `arn:${partition}:iam::*:role/AwsWarriorGraderRole*`.
- **1-Hour Role-Chaining Compliance**: Because the grader Lambda itself runs on an assumed IAM execution role, `assume_student_role_credentials()` caps `DurationSeconds=3600` to respect the [AWS STS 1-hour role-chaining session limit](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_terms-and-concepts.html#iam-term-role-chaining).
- **Scoped `iam:PassRole` + Explicit Escalation `Deny`**: `AwsWarriorGraderRole` combines `PowerUserAccess` and read-only `iam:Get*`/`iam:List*`/`iam:Simulate*Policy` with `iam:PassRole` strictly limited to `LabRole` and `AwsWarriorLab*` via `iam:PassedToService`, plus an explicit `Deny` blocking IAM mutation/escalation (`iam:CreateRole`, `iam:PutRolePolicy`, `iam:UpdateAssumeRolePolicy`, `organizations:*`, `account:*`).
- **Instant Revocation & Credit-Card Safety Banner**: Deleting the CloudFormation stack immediately revokes grader access. Every credential dialog (`game-v2.html`, `tasks.html`, `marks.html`) and the CloudFormation stack `Description` display a prominent warning instructing students **not** to connect a real or production AWS account linked to a credit card.

---

## 3. Lab Pack `targetEnvironment` Guardrails

Different lab packs target different AWS environments: an AWS Academy pack expects `LabRole` and avoids IAM creation, whereas a Free Plan pack can teach least-privilege IAM roles and KMS policies.

Every lab pack ZIP can now declare an optional `pack.json` (at `tests/<game>/pack.json` or repo root), or instructors can override the environment at upload time:

<SimpleTabs>

<SimpleTab name="pack.json (Inside Lab Pack ZIP)">

```json
{
  "targetEnvironment": "aws_free_plan"
}
```

</SimpleTab>

<SimpleTab name="CLI Upload Override">

```bash
python3 src/StatefulGrader/scripts/upload_game_source.py \
  --game free_plan_iam \
  --zip ./free_plan_iam.zip \
  --target-env aws_free_plan
```

</SimpleTab>

</SimpleTabs>

Supported values (`VALID_TARGET_ENVIRONMENTS` in [`src/StatefulGrader/common/database/repositories.py`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/StatefulGrader/common/database/repositories.py)):

- **`aws_academy`** *(default for all existing packs without `pack.json` — zero breaking changes)*
- **`aws_free_plan`** *(blocks AWS Academy `voclabs` callers with a clear actionable error before running `setup`, preventing wasted stack failures)*
- **`any`** *(compatible with both AWS Academy and standard/Free Plan accounts)*

Teachers can set or override `targetEnvironment` via `--target-env` in [`upload_game_source.py`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/StatefulGrader/scripts/upload_game_source.py) or directly in the **Lab Packs** upload modal in [`web-game/admin.html`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/admin.html). The game UI reads `targetEnvironment` from `/Prod/grader-options`, tags packs in the selector (`[AWS Academy]` / `[AWS Free Plan]`), and **automatically switches the connection tab** to match the selected pack.

![Teacher Admin Lab Packs tab with Target AWS Environment badges and inline selectors](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part12_screen_07_admin_lab_packs_env.jpg)
*Teacher Admin `/admin.html` Lab Packs tab: each pack displays its `Target AWS Environment` badge (`AWS Academy`, `AWS Free Plan`, or `Any AWS`) with inline environment switching and upload-time auto-detection from `pack.json`.*

---

## 4. Rethinking the Account & AWS Connection UX

Early live testing exposed three subtle UX friction points that we fixed immediately:

1. **Eliminating "Role vs. Key" Confusion**: Dumping AWS Academy keys and Cross-Account Role ARNs into a single textarea starting with `aws_access_key_id=...` made players wonder whether a Role still needed keys. We built a shared accessible 2-tab component ([`web-game/v2/aws-connect-ui.js`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/v2/aws-connect-ui.js)) across `game-v2.html`, `tasks.html`, and `marks.html`:
   - **Tab 1 — `AWS Academy (4h)`**: Clean `[default]` paste box with a 1-line Learner Lab instruction.
   - **Tab 2 — `AWS Free Plan (Role)`**: Step 1 launches the 1-click CloudFormation stack (with collapsible manual `GraderAccountId` / `ExternalId` Copy buttons); Step 2 accepts **just the student's 12-digit AWS Account ID** (for example, `1111-1111-1111`) *or* a full Role ARN, rendering a live preview (`Will assume: arn:aws:iam::111111111111:role/AwsWarriorGraderRole`) via `resolveRoleArnInput()`; static `AKIA...` keys are tucked neatly under an **Advanced** disclosure.
2. **Connected Account Summary Card, Passkey Enrollment & Unified Top-Bar Button**: Returning players already connected to AWS now see a compact **`Connected · Account <id>`** card (with a **Change Connection** toggle) instead of an empty credential box, plus an inline **Add Passkey** button next to **Sign Out** (detailed in Section 6.3). In the top navigation bar, we merged the old separate **Account** and **Connect AWS** buttons into **one unified button** displaying the live status badge right inside it (`Connect AWS`, `AWS: ≈3h 20m`, `AWS: Role ✓`, or `Reconnect AWS`), and hid the AWS connection form until the user is signed in.
3. **Single Language Picker**: Removed the redundant language dropdown inside `#settings-dialog`, keeping one clean top-bar selector across every page.

![Account and AWS Credentials modal showing Add Passkey button and AWS Free Plan Role tab with 12-digit Account ID live ARN preview](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part12_screen_02_free_plan_role_setup.jpg)
*Redesigned 2-tab Account & AWS Connection modal (English): shows the inline **Add Passkey** button beside **Sign Out**, auto-activates the **AWS Free Plan (Role)** tab when a `[AWS Free Plan]` Lab Pack is selected, displays the prominent credit-card safety banner, offers a 1-click CloudFormation launch button, and converts a student's 12-digit Account ID into a live-previewed `AwsWarriorGraderRole` ARN.*

![Account and AWS Credentials modal in Traditional Chinese with localized Add Passkey button, zero tab overflow, and styled advanced AKIA fallback](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part12_screen_03_free_plan_role_zhhk.jpg)
*Same 2-tab connection panel live-switched to Traditional Chinese (`zh-HK`): localized **`設定通行密鑰 (Passkey)`** button, balanced 2-column tabs with zero horizontal scrollbar, localized credit-card warning and Role ARN preview, and the dark-themed optional static `AKIA...` key fallback tucked under Advanced.*

![Connected Account Summary Card with Add Passkey button and AWS Role badge in the unified top-bar button](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part12_screen_04_connected_summary_card.jpg)
*After binding the Cross-Account Role, the unified top-bar **Account** button shows `AWS: Role ✓` and reopening the modal shows **Add Passkey** alongside the compact **Connected** card with a **Change Connection** toggle.*

---

## 5. Teacher Admin Account Unbinding & Permanent Change History

When a student runs out of lab credits or migrates from AWS Academy to an AWS Free Plan account, anti-account-sharing locks (`User = ACCOUNT#<id>` in `AwsAccountTable`) intentionally prevent self-service account swapping.

Instead of requiring AWS CLI intervention, instructors can now handle this cleanly inside **`/admin.html`**:

- **Endpoint**: `POST /Admin/students/{email}/unbind-aws-account` (protected by Cognito `teachers` group RBAC, `X-Requested-With: AWSWarriorAdmin` CSRF header, and typed `confirm: "UNBIND"`).
- **Least-Privilege IAM**: In [`cdk/lib/warrior-stack.ts`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/cdk/lib/warrior-stack.ts), `TeacherAdminFunction` keeps read-only metadata projections (`#u, #t, AwsAccountNumber, AuthMode, RoleArn` — never reading `AccessKeyId`, `SecretAccessKey`, or `SessionToken`) and adds **only `dynamodb:DeleteItem`** on `AwsAccountTable` (never `PutItem` or `UpdateItem`).
- **Safe Reverse-Lock Cleanup**: Deletes `User = <email>` and deletes `User = ACCOUNT#<prev_account>` **only if** its `OwnerEmail` matches that student (preventing accidental removal of another student's lock).
- **Permanent Bind/Unbind Timeline (No TTL)**:
  - [`src/StatefulGrader/teacher_admin/auth.py`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/StatefulGrader/teacher_admin/auth.py) writes permanent records (omitting `expiresAt`) under `pk = AWS_ACCOUNT_HISTORY#<email>` in `AdminAuditTable` whenever a teacher unbinds an account (`UNBOUND`, with teacher email + reason) **and** whenever a student binds a new account in `POST /Prod/awsaccount` (`BOUND`, best-effort).
  - Unbinds also write a standard `UNBIND_AWS_ACCOUNT` entry into the global 1-year `AUDIT` log.
  - Inside **Student Details** (reachable from both **Gradebook** and the **AWS / Details** button in **Users**), instructors see the student's current bound account, an inline reason input + **Unbind AWS Account** button, and the complete chronological **`Account Change History`** table (`Time`, `Event`, `AWS Account`, `Mode`, `By`, `Reason`).

![Teacher Admin Student Drilldown showing unbound status, permanent 2-row Account Change History, and Add Passkey header action](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part12_screen_06_admin_unbind_history.jpg)
*Teacher Admin `/admin.html` Student Details modal (with PII email masking active and **Add Passkey** in the top bar): after typing `UNBIND` with a reason (`"Exhausted AWS Free Plan credits"`), the status refreshes to `not bound` while preserving the permanent chronological `BOUND` → `UNBOUND` audit trail.*

---

## 6. Extensible Trilingual UI (`en` / `zh-HK` / `zh-CN`), Per-Scene CC0 BGM & Passwordless Auth

### 6.1 Adding a New Language in One JSON File

[`web-game/v2/i18n.js`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/v2/i18n.js) implements a zero-dependency localization layer driven by `SUPPORTED_LANGUAGES` and flat JSON bundles under `web-game/v2/locales/` (`en.json`, `zh-HK.json`, `zh-CN.json`):

- Declarative HTML bindings (`data-i18n`, `data-i18n-html`, `data-i18n-title`, `data-i18n-placeholder`, `data-i18n-aria-label`) plus `Game.tr(key, params, fallback)` for dynamic HUD, Co-op status, My Marks (AWS Labs & Voice Scores), Task briefs, Combat Manual, and NPC dialogues.
- Adding a fourth language (for example, `ja` or `ko`) requires only adding one entry to `SUPPORTED_LANGUAGES` and one `<lang>.json` file.
- Automated regression test [`web-game/tests/i18n.test.mjs`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/tests/i18n.test.mjs) enforces **100% key parity** and placeholder `{var}` consistency across every locale file and verifies every `data-i18n*` attribute across all HTML portals exists in `en.json`.

![AWS Warrior V2 3D Cloudhaven Village HUD live-switched to Traditional Chinese with unified Account Role pill and single language selector](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part12_screen_01_trilingual_hud_zhhk.jpg)
*Live 3D Cloudhaven Village HUD in Traditional Chinese (`zh-HK`): unified top-bar `帳戶 [AWS : Role ✓]` button, single `繁中` language picker, translated minimap (`雲境大陸 · 北 ↑`), Cloud Arts wallet (`60 / 100 MP`), quest card, and bottom action chips.*

### 6.2 Per-Scene & Boss CC0 Background Music (`web-game/v2/bgm.js`)

We bundled 5 CC0 1.0 Public Domain MP3 tracks under `web-game/resources/bgm/` (attributed in `LICENSE.txt`):

- **Region-Aware Crossfading**: Distinct themes for *Cloudhaven Village*, *Frostpeak Highlands*, *Sunspire Desert*, *The Forgotten Vault*, and an automatic **Boss / Super-Monster** combat theme when engaging elites or bosses.
- **Voice Practice Auto-Ducking, iPad/Safari Reliability & Master Mute**: BGM ducks smoothly during microphone recording/speech recognition, unlocks reliably on iPadOS/iOS Safari (`touchstart`/`touchend`/`click` gestures, `navigator.audioSession.type = "playback"`, `"interrupted"` AudioContext resume, and callback-style `decodeAudioData` fallback), deduplicates in-flight track loads across rapid movement keypresses, normalizes each track's gain against its measured RMS loudness (`55%` default volume), offers an independent **Enable background music** toggle and volume slider inside **Settings**, and respects the top-bar **`Sound: On / Off`** master mute button alongside SFX.
- **Non-Overlapping HUD Stacking**: Top-center notifications stack dynamically with CSS `:has()` and live `--mission-banner-bottom` measurement (**Mission Banner** → **Cloud Art Name** → **Co-op Toasts**) so background setup/grading popups never cover the spell banner.

![Game Settings modal showing independent Sound Effects and 55% default Background Music controls](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part12_screen_05_settings_bgm.jpg)
*In-game **Settings** modal: independent toggles and volume sliders for **Sound effects** (`45%`) and RMS-balanced per-scene **Background music** (`55%` default), with the duplicate language selector removed in favor of the single top-bar picker.*

### 6.3 Self-Service Passkey Enrollment (`/passkeys/add`) & Optional Amazon SES Email OTP (`EMAIL_OTP`)

Two follow-up [Amazon Cognito Managed Login](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools-managed-login.html) upgrades make daily classroom logins even smoother:

1. **1-Click "Add Passkey" Enrollment Button**: In Cognito Managed Login v2, Step 2 only offers **"Sign in with a passkey"** after a user has enrolled a WebAuthn credential (which admin-created accounts do not have yet). We added an **Add Passkey** button (`enrollPasskey()` in [`web-game/v2/auth.js`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/v2/auth.js)) across `game-v2.html`, `tasks.html`, `marks.html`, and `admin.html` targeting Cognito's built-in `/passkeys/add` endpoint, plus `?result=success` / `?result=invalid_session` handling in [`web-game/auth-callback.html`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/auth-callback.html).
2. **Optional Amazon SES Email One-Time Passcode (`EMAIL_OTP`)**: Deployments using real verified student emails can opt in via CDK context flags without hardcoding any domain in git (using [Amazon Cognito custom Amazon SES email configuration](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-email.html)):

<SimpleTabs>

<SimpleTab name="Zero-PII Synthetic Classrooms (Default)">

```bash
cd cdk
npx cdk deploy --require-approval never \
  -c voice=true -c multiplayer=true
```

</SimpleTab>

<SimpleTab name="Verified Emails + Amazon SES EMAIL_OTP">

```bash
cd cdk
npx cdk deploy --require-approval never \
  -c voice=true -c multiplayer=true \
  -c emailOtp=true \
  -c sesDomain=example.org \
  -c sesFromEmail=noreply@example.org \
  -c sesFromName="AWS Warrior"
```

</SimpleTab>

</SimpleTabs>

When `emailOtp=true` is configured, [`cdk/lib/warrior-stack.ts`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/cdk/lib/warrior-stack.ts) sets `AllowedFirstAuthFactors: ['PASSWORD', 'WEB_AUTHN', 'EMAIL_OTP']` and wires `EmailConfiguration` (`EmailSendingAccount: 'DEVELOPER'`) to your verified same-account Amazon SES domain identity. On Managed Login v2, Step 1 asks for the user's email and Step 2 defaults to Passkey (if enrolled) or Email OTP, with **Try another way → Password** always available. *(Cohorts using non-routable `.invalid` logins should omit `-c emailOtp=true` so Cognito sends zero outbound emails.)*

#### Connecting Zero-PII Email OTP via the Closed-Loop Alias Inbox

Enabling `EMAIL_OTP` normally forces a privacy trade-off: to send one-time passcodes, you have to store students' real institutional or personal email addresses inside Amazon Cognito, DynamoDB, and S3 reports. To keep **100% Zero-PII inside AWS Warrior V2** while still giving students passwordless Email OTP onboarding, we connect AWS Warrior V2 with our companion open-source project [**AWS Zero-PII Alias Inbox**](https://github.com/wongcyrus/aws-zero-pii-alias-inbox) — detailed in [**Part 1: Building a Closed-Loop Zero-PII Alias Inbox on Amazon SES and AWS Serverless**](https://builder.aws.com/content/3NbdRyXs427ycP4y83VCy8gIHRn/part-1-building-a-closed-loop-zero-pii-alias-inbox-on-amazon-ses-and-aws-serverless) and [**Part 2: Hands-On with Amazon Ergo 1.0 — Building a Zero-PII AI Email Concierge on Amazon SES and Strands Agents**](https://builder.aws.com/content/3NbeMiR217mH5T3xqGS5NgfcIDL/part-2-hands-on-with-amazon-ergo-10-building-a-zero-pii-ai-email-concierge-on-amazon-ses-and-strands-agents):

```mermaid
flowchart LR
    Roster["Instructor Roster Export<br/>(5-word aliases only)"] -->|Bulk Provision| Cognito["AWS Warrior Cognito<br/>EMAIL_OTP + WEB_AUTHN<br/>(Zero Real Emails Stored)"]
    Cognito -->|Amazon SES OTP<br/>noreply@example.org| Admission["Zero-PII Alias Inbox<br/>SES + MailAdmission Lambda<br/>(TLS / DMARC / Exact Sender Lock)"]
    Admission -->|Plain-Text Extract<br/>Raw S3 Deleted Immediately| ShortDB["DynamoDB ShortLivedMessages<br/>15-Minute Auto-Expiry"]
    ShortDB -->|1-Click Copy Code| Student["Student Portal or<br/>AI Email Concierge (Part 2)"]
    Student -->|Sign In + Click Add Passkey| Cognito
```

Because the Alias Inbox operates purely at the standard email layer, **zero code changes are needed inside Cognito or AWS Warrior V2**:

1. **Five-Word Opaque Aliases**: Staff enroll a class under a dedicated system ID (for example `--system aws-warrior`) in the Alias Inbox, assigning each student an uncorrelated random five-word alias (such as `aurora-velvet-cedar-beacon-drift@example.org`) while real student emails are hashed in RAM via **AWS KMS `HMAC_256`** and never stored in plaintext.
2. **Zero-PII Bulk Provisioning**: Instructors export only the system's five-word aliases (`POST /staff/allowlist-export/aws-warrior`) and paste them straight into AWS Warrior's `/admin.html` **User Accounts** provisioner. Every Cognito user, DynamoDB gradebook row, and S3 test report remains completely free of real student emails.
3. **Closed-Loop Sender Locking & 15-Minute Expiry**: `MailAdmission` enforces TLS, DMARC, spam/virus scanning, and exact `fromAddress` locking (`noreply@example.org`) before S3 staging (silently dropping mismatched or cross-system mail via `STOP_RULE`). `MailProcessor` extracts plain text, immediately deletes the raw S3 object, and expires the OTP after **15 minutes** — accessible via the student web portal's 1-click **Copy code** button or the zero-login **Part 2 AI Email Concierge** (`Amazon Ergo 1.0` + Strands Agents + Bedrock Guardrails).
4. **One-Time Bootstrap Into Passkeys**: Students use their first Email OTP (or temporary password) to sign in once, click **Add Passkey** inside AWS Warrior, and switch to instant FIDO2/WebAuthn biometric sign-in for the rest of the semester.

---

## 7. Incremental Monthly Cost Analysis (Zero AWS Free Tier)

AWS Free Tier expires or is shared across AWS Organizations accounts. The table below estimates the **incremental monthly cost** of every Part 12 capability in `us-east-1` **assuming ZERO AWS Free Tier**, separating the **fixed zero-traffic baseline** from a **100-student classroom pilot** (4 weekly lab sessions/month, 400 cross-account `sts:AssumeRole` grading runs, 200 Amazon SES `EMAIL_OTP` sign-in codes, 10 instructor account unbinds, and edge-cached locale JSON + 5 CC0 MP3 downloads):

| Service & Part 12 Feature | Unit Pricing (`us-east-1`, No Free Tier) | Fixed Baseline (Zero Traffic) | 100-Student Monthly Pilot |
| - | - | - | - |
| **AWS IAM & AWS STS** (`AwsWarriorGraderRole` + `sts:AssumeRole` + `ExternalId`) | `$0.00` (IAM Roles & STS API calls are free) | `$0.00` | `$0.00` |
| **AWS CloudFormation** (Account B 1-click role stack) | `$0.00` for AWS resource types (`AWS::IAM::Role`) | `$0.00` | `$0.00` |
| **Amazon DynamoDB On-Demand** (`BOUND` / `UNBOUND` permanent history in `AdminAuditTable`) | `$0.625 / 1M` WRUs, `$0.125 / 1M` RRUs, `$0.25 / GB-mo` | `$0.00` | `< $0.01` |
| **Amazon Cognito User Pools (Essentials)** (Passkeys `WEB_AUTHN` + `EMAIL_OTP` auth factors) | Included in Essentials tier (`$0.015 / MAU` only above `10,000` MAU) | `$0.00` | `$0.00` |
| **Amazon SES** (Optional `EMAIL_OTP` outbound passcodes — 200 emails/mo) | `$0.10 / 1,000` outbound emails (`$0.00` if disabled) | `$0.00` | `≈$0.02` |
| **Amazon CloudFront + S3** (3 locale JSON files + 5 CC0 BGM MP3s, ≈550 MB edge transfer) | `$0.085 / GB` egress + `$0.0075 / 10k` HTTPS requests | `$0.00` | `≈$0.05` |
| **Total Incremental Part 12 Cost** *(excluding existing Route 53 zone `$0.50/mo` if newly created for SES)* | **Pay-as-you-go serverless** | **`$0.00 / mo`** | **`≈$0.07 / mo`** |

Every single Part 12 addition scales to **`$0.00/month`** when the classroom is idle between semesters.

---

## 8. Verification Summary

All changes were verified end-to-end across backend, infrastructure, and frontend test suites before deploying to `AwsWarriorDev`:

- **Frontend Unit & Parity Tests (`node --test web-game/tests/*.test.mjs`)**: **397 / 397 passed** (including `i18n.test.mjs` 100% key parity across 3 locales, `auth.test.mjs` Passkey `/passkeys/add` flow, `bgm.test.mjs` iPad/Safari resume & rapid-unlock deduplication, `account-portal.test.mjs` Account ID → Role ARN + `bindAwsConnectPanel`, and `admin-page.test.mjs` Unbind UI + history).
- **Real Headless Chrome E2E & Visual Layout Suite (`node web-game/tests/cross-account-i18n-browser-integration.mjs`)**: **10 critical-step visual & DOM layout checkpoints passed with 0 runtime exceptions** — verifying live 3D WebGL boot, zero horizontal overflow across `en` & `zh-HK`, zero `[object HTML*]` DOM leaks, non-overlapping Mission Banner / Magic Title / Co-op Toast stacking, Account ID → Role ARN binding, Settings BGM modal, Teacher Admin unbind + permanent history, and Lab Packs `targetEnvironment` rendering (capturing all screenshots above directly from the suite).
- **StatefulGrader Python Tests (`pytest src/StatefulGrader/tests/ -q`)**: **91 / 91 passed** (including Cross-Account `sts:AssumeRole`, tokenless `AKIA`, `targetEnvironment` compatibility guard, and full `BOUND → UNBOUND → BOUND` permanent history + cross-student lock safety).
- **CloudFormation & CDK Checks**: `cfn-lint web-game/resources/templates/account-b-role.cfn.yaml` (**0 errors / 0 warnings**), `cd cdk && npm test` (**17 / 17 passed**, including `EMAIL_OTP` + Amazon SES `DEVELOPER` configuration), and `cd cdk && npx tsc --noEmit` (**0 errors**).
