## The Legend of AWS Warrior V2 (Part 11 — Zero-PII Amazon Cognito Auth, Passkeys & Admin-Provisioned Classrooms): Replacing API Keys Without a Frontend Framework, Eliminating Stored Real Emails & Passing 610 Unit + 5 E2E Suites

**By Cyrus Wong**
*AWS AI Hero | AWS AI User Group Hong Kong Leader | Programme Leader of Higher Diploma in Cloud and Data Centre Administration (IT114115), Hong Kong Institute of Information Technology (HKIIT)*

> **Scope (16 December 2026).** In the original stateless edition of AWS Warrior, authenticating students with an API Gateway **Usage Plan** and `x-api-key` made sense: every interaction was a single HTTP request/response grading call. Once AWS Warrior V2 grew into a multi-surface cloud platform—combining WebSocket durable grading, real-time Co-op MicroVMs, Voice Q&A with mobile QR handoff, cloud game saves, and a 6-tab Teacher Admin Portal—static API keys, `SecretHash` AES key derivation, and a shared `AdminPassword` became architectural dead weight. Worse, storing students' real institutional email addresses inside DynamoDB tables, S3 reports, and logs created unnecessary PII exposure. This post documents our clean-cutover migration of **[The Legend of AWS Warrior V2](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior)** to **Amazon Cognito User Pools (Managed Login v2, Essentials tier)** with **zero frontend framework dependencies**, **OAuth 2.0 Authorization Code + PKCE `S256` + Refresh Token Rotation**, **WebAuthn Passkeys**, and **strictly admin-provisioned synthetic accounts (no public self-registration, zero real emails stored anywhere in AWS)**.

![Zero-PII Cognito Auth & Passkeys — Part 11 Cover](../images/aws_warrior_v2_blog_part11_cover.jpg)

---

## 1. Why API Gateway Usage Plans & Static Secrets Outgrew AWS Warrior V2

In V1, a student's `x-api-key` served two jobs: rate limiting via an API Gateway `UsagePlan` and resolving a student email via `ApiKeyLookupTable`. By Part 10, that design showed five structural cracks:

1. **WebSockets & MicroVMs Don't Use Usage Plans:** Stateful grading runs over API Gateway WebSocket (`/ws`), and Co-op Multiplayer connects directly to ARM64 Lambda MicroVMs (`wss://.../mp`). API Gateway `UsagePlan` throttling never covered either channel.
2. **Static Shared Secrets (`SecretHash` & `AdminPassword`):** Provisioning keys required a long-lived `SecretHash` parameter; Teacher Admin required a second shared `AdminPassword` parameter (`NoEcho`) with custom PBKDF2/cookie/lockout code (`teacher_admin/auth.py`). Neither offered per-instructor RBAC or individual revocation.
3. **Permanent, Unexpiring Student Keys:** Once an `x-api-key` leaked from a shared lab PC or screenshot, it stayed valid indefinitely until manually deleted from API Gateway and DynamoDB.
4. **Slow First-Key Propagation Races:** Brand-new API Gateway Usage Plan keys can take 10–30 seconds to propagate across edge nodes, forcing ugly retry loops during classroom onboarding.
5. **Unnecessary Real-Email PII in AWS:** Storing real student emails in `ApiKeyLookupTable`, `PassedTestTable`, `FailedTestTable`, `TaskStateTable`, `AwsAccountTable`, `VoicePracticeTable`, and S3 HTML reports meant cloud-side PII lived across every backend table—even though instructors already hold the authoritative Student ID roster inside Moodle/Canvas.

Replacing all of that with **Amazon Cognito User Pools** (Essentials tier: **`$0.00/month`** up to `10,000` Monthly Active Users) eliminated `UsagePlan`, `KeyGenFunction`, `KeyTestFunction`, `ApiKeyLookupTable`, `SecretHash`, and `AdminPassword` in one clean cutover.

![AWS Warrior V2 Zero-PII Cognito Auth, Passkeys and Admin Provisioning Architecture](../images/aws_warrior_v2_part11_cognito_architecture.jpg)

---

## 2. Official AWS SPA Auth Without React, Vite, or Amplify

A common misconception is that integrating Amazon Cognito requires adopting a frontend framework (React, Next.js, Angular) or bundling `aws-amplify`. AWS Warrior V2's client (`web-game/`) intentionally uses **zero-build native ES modules** so any educator can inspect, edit, and deploy the 3D game without maintaining a JavaScript bundler pipeline.

Cognito's official SPA architecture is standard **OAuth 2.0 Authorization Code Grant with PKCE (`S256`)** hosted on **Managed Login v2**—the exact same OAuth endpoints Amplify calls under the hood, implemented cleanly in ~260 lines of dependency-free browser JavaScript ([`web-game/v2/auth.js`](../../web-game/v2/auth.js)):

| Component | Responsibility | Implementation |
| --- | --- | --- |
| **Deploy-Time Config** | Injects live `region`, `userPoolId`, `clientId`, and `domain` without hardcoding stack IDs in git | CDK `BucketDeployment` writes `src/auth-config.js` via `deployment.Source.data(...)` ([`cdk/lib/warrior-stack.ts`](../../cdk/lib/warrior-stack.ts)) |
| **PKCE `S256` Login Redirect** | Generates a 32-byte CSPRNG `code_verifier`, hashes via Web Crypto `crypto.subtle.digest('SHA-256', ...)`, saves CSRF `state` + `returnTo` in `sessionStorage`, and redirects to `/oauth2/authorize` | `signIn()` in [`web-game/v2/auth.js`](../../web-game/v2/auth.js) |
| **Callback Exchange** | Verifies CSRF `state`, exchanges the one-time authorization `code` + `code_verifier` at `/oauth2/token`, stores short-lived JWTs in **`sessionStorage`** (never `localStorage`), and navigates back to `returnTo` | [`web-game/auth-callback.html`](../../web-game/auth-callback.html) |
| **Automatic Token Refresh** | Refreshes tokens transparently via `grant_type=refresh_token` (`RefreshTokenRotation: ENABLED`, `RetryGracePeriodSeconds: 10`) before the 1-hour ID token expires; uses `getTokenIdentity(token)` so an hourly JWT rotation never looks like an account switch to `GameSave` or `GameSessionGuard` | `getValidIdToken()` + `getTokenIdentity()` in [`web-game/v2/auth.js`](../../web-game/v2/auth.js) |
| **Service Worker Safety** | Explicitly bypasses `/auth-callback.html`, `/src/auth-config.js`, `/Prod/*`, and `/Admin/*` so auth handshakes and live Cognito configs are never served from cache | [`web-game/sw.js`](../../web-game/sw.js) |

![Account and AWS Credentials dialog inside AWS Warrior V2](../images/part11_screen_03_game_signin_dialog.jpg)
*Live `/game-v2.html` Account dialog: zero legacy API-key input. Displays the authenticated Cognito session (with `Teacher Admin` badge for instructors), the `Stateful Lab Pack` picker, and the 4-hour AWS Academy Learner Lab credential box.*

---

## 3. Why We Removed Self-Registration Completely: Zero Real Emails + Passkeys

Our first design iteration built a configurable fail-closed registration whitelist (`AuthWhitelistTable` + `PreSignUp` & `PostConfirmation` Lambda triggers) so open-source deployers could restrict sign-ups to their institutional domains without hardcoding school domains in git.

Then we asked a sharper privacy question: **why store real student email addresses in AWS at all?**

In university classrooms, instructors already maintain the real Student ID ↔ name/email mapping privately inside Moodle or Canvas. Cognito's `AdminCreateUser` API accepts any syntactically valid identifier—including **non-routable synthetic logins** using the IETF RFC 2606 `.invalid` domain suffix (for example, `240123456` with domain `student.invalid`, or `stu001@example.org`)—and with `MessageAction="SUPPRESS"` and `email_verified="true"`, Cognito **never sends a single email**.

Locking the User Pool to **admin-provisioned accounts only** cut **493 net lines of code**, deleted 2 Lambda triggers (`CognitoPreSignUpFunction`, `CognitoPostConfirmationFunction`) and 1 DynamoDB table (`AuthWhitelistTable`), and hardened the entire privacy posture:

| Cognito User Pool Setting | Configured Value | Why It Matters |
| --- | --- | --- |
| **`selfSignUpEnabled`** | `false` (`AllowAdminCreateUserOnly: true`) | Completely eliminates public account creation; Managed Login v2 hides **"Create an account"** and Cognito rejects any `SignUp` API call with `NotAuthorizedException: SignUp is not permitted for this user pool`. |
| **`AccountRecoverySetting`** | `[{ Name: 'admin_only', Priority: 1 }]` | Managed Login v2 hides **"Forgot password"**, guaranteeing Cognito never attempts to send bounced recovery emails to synthetic `.invalid` domains. |
| **`TemporaryPasswordValidityDays`** | `90` days (up from Cognito's 7-day default) | Instructors can generate a semester's accounts weeks ahead without early expiration, while still forcing every student to choose their own private password on first sign-in (`FORCE_CHANGE_PASSWORD`). |
| **`UserPoolTier`** | `ESSENTIALS` (free up to 10,000 MAU/mo) | Unlocks Managed Login v2, Refresh Token Rotation, and FIDO2/WebAuthn Passkeys at `$0/month` for university cohorts. |
| **`SignInPolicy` & `WebAuthn`** | `AllowedFirstAuthFactors: ['PASSWORD', 'WEB_AUTHN']`, `WebAuthnUserVerification: 'preferred'`, Client `ExplicitAuthFlows: ['ALLOW_USER_AUTH', 'ALLOW_USER_SRP_AUTH']` | Coexistence of passwords and **Passkeys** (Face ID, Touch ID, Windows Hello, iCloud Keychain, Google Password Manager, or cross-device phone QR passkeys on shared lab PCs)—cutting forgotten-password resets dramatically without requiring email recovery. |

![Cognito Managed Login v2 screen with public sign-up disabled](../images/part11_screen_01_cognito_managed_login.jpg)
*Live Cognito Managed Login v2 on `AwsWarriorDev`: clean sign-in card with zero "Create an account" link and zero "Forgot password" link (self-signup disabled, recovery set to `admin_only`).*

---

## 4. Teacher Admin Tab 3: Bulk Synthetic Provisioning, One-Time CSV & 1-Click Reset Password

With public self-registration disabled, Tab 3 of `/admin.html` evolved from **Keys & Roster** into **User Accounts** ([`web-game/admin.html`](../../web-game/admin.html), [`web-game/v2/admin-page.js`](../../web-game/v2/admin-page.js), [`src/StatefulGrader/teacher_admin/app.py`](../../src/StatefulGrader/teacher_admin/app.py)):

1. **Provision from Student IDs (`POST /Admin/users/provision`):** Paste up to 200 Student IDs (e.g., `240123456`, `240123457`) plus a synthetic domain suffix (default `student.invalid`), pick `Student` or `Teacher`, and click **Create Accounts & Generate Passwords**.
2. **Quick Sequential Batch Generator:** Generate numbered anonymous cohorts (`prefix`, `startNumber`, `count`, domain) in one click.
3. **Zero Password Persistence & Safe Duplicate Handling:**
   - Every account is created via `cognito.admin_create_user(MessageAction="SUPPRESS", TemporaryPassword=..., UserAttributes=[email, email_verified="true"])` + `admin_add_user_to_group`.
   - Already-existing accounts (`UsernameExistsException`) are **skipped safely** (`skippedExisting`) so re-importing a class list never overwrites an existing student's password.
   - Generated passwords are returned **once** in that HTTP response to render the in-browser **One-Time Generated Credentials** table and **Download Credentials CSV** button (with `csvCell()` spreadsheet formula neutralization). Passwords are **never written** to DynamoDB, S3, or `AdminAuditTable`.
4. **1-Click Reset Password (`POST /Admin/users/action`, `action: "reset_password"`):** Because `admin_only` recovery disables email resets, instructors can click **Reset Password** on any non-self user (confirm-guarded with `RESET`). The backend generates a fresh 14-character temporary password (`Permanent=False`), calls `AdminSetUserPassword` + `AdminUserGlobalSignOut` to invalidate active sessions, and displays the one-time password in the credentials panel.
5. **Group-Based RBAC Everywhere:** Every `/Admin/*` route passes through `AdminCognitoAuthorizer` (`401` if unauthenticated) AND verifies `teachers` group membership inside `teacher_admin/app.py` (`403` for any student token) plus `X-Requested-With: AWSWarriorAdmin` CSRF validation (`403` if omitted). Self-protection prevents a teacher from disabling, demoting, deleting, or resetting their own account.

![Teacher Admin User Accounts tab with bulk synthetic provisioning and Reset Password](../images/part11_screen_02_admin_user_accounts.jpg)
*Live `/admin.html` User Accounts tab (with `Emails: Masked (PII Safe)` enabled by default): paste Student IDs or generate sequential batches with synthetic `.invalid` domains, export one-time CSV credentials, and manage users with 1-click Reset Password, Disable, Promote/Demote, Sign Out, and Delete.*

---

## 5. Five Production Gotchas We Caught (and Fixed) During Cutover

Building and deploying Cognito + CDK + Python 3.14 + Vanilla JS from scratch surfaced five subtle AWS pitfalls worth documenting for anyone building a similar stack:

1. **`ALLOW_REFRESH_TOKEN_AUTH` Conflicts with Refresh Token Rotation:** CDK's `userPool.addClient()` silently adds `ALLOW_REFRESH_TOKEN_AUTH` to `ExplicitAuthFlows` by default. When `RefreshTokenRotation: { Feature: 'ENABLED' }` is attached, CloudFormation fails with `ALLOW_REFRESH_TOKEN_AUTH is not a permitted ExplicitAuthFlow when refresh token rotation is enabled`. **Fix:** Explicitly override `ExplicitAuthFlows` to `['ALLOW_USER_AUTH', 'ALLOW_USER_SRP_AUTH']`; the SPA refreshes via `/oauth2/token` (`grant_type=refresh_token`).
2. **Cognito Forbids `aws`, `amazon`, and `cognito` in Domain Prefixes:** Stack names like `AwsWarriorDev` fail `AWS::Cognito::UserPoolDomain` creation if used verbatim. **Fix:** `buildCognitoDomainPrefix()` in [`cdk/lib/warrior-stack.ts`](../../cdk/lib/warrior-stack.ts) strips reserved words, adds a deterministic hash + account suffix for global uniqueness, and validates custom overrides.
3. **`WebAuthnRelyingPartyID` 63-Character CloudFormation Schema Limit:** A full Cognito prefix domain (`<prefix>.auth.<region>.amazoncognito.com`) can exceed 63 characters, triggering CloudFormation validation warning `F3033`. **Fix:** For Managed Login v2 on a Cognito prefix domain, omit `WebAuthnRelyingPartyID` and set `WebAuthnUserVerification: 'preferred'`—Cognito automatically binds passkeys to the User Pool's Managed Login domain.
4. **Lazy `cryptography` Import for Lightweight REST Lambdas:** Six lightweight platform REST Lambdas (`AwsAccountFunction`, `AuthSessionFunction`, `GetPassedTestFunction`, `GetTheLastFailedTestFunction`, `ResetMarksFunction`, `GraderConfigFunction`) intentionally detach `StatefulGraderLayer` for faster cold starts. Importing `cryptography` at module top level in `auth/jwt_verify.py` would crash them with `ModuleNotFoundError`. **Fix:** REST Lambdas read verified claims directly from API Gateway's `requestContext.authorizer.claims` using stdlib only, while `cryptography` is imported lazily inside `verify_cognito_jwt()` for WebSocket RS256 JWKS verification (`StatefulGameWebSocketHandlerFunction`, which mounts `StatefulGraderLayer`).
5. **Detaching Legacy Usage Plan Keys Before Stack Update:** When removing an existing `AWS::ApiGateway::UsagePlan` during cutover, CloudFormation fails with `ConflictException` if legacy API keys are still attached to the plan. Always detach existing keys via `aws apigateway delete-usage-plan-key` before running the cutover `cdk deploy`.

---

## 6. End-to-End Verification & Security Matrix

Every automated unit suite, offline headless-Chrome browser suite, and live AWS integration suite was migrated to Cognito and verified against `AwsWarriorDev`:

![AWS Warrior V2 Authentication Evolution and Verification Matrix](../images/part11_chart_01_auth_evolution_and_verification.jpg)

| Verification Layer | Suite / Check | Result |
| --- | --- | --- |
| **Frontend Unit Tests** | `cd web-game && node --test tests/*.test.mjs` | **371 / 371 passed** (PKCE `S256`, token refresh identity stability, account-switch quest cleanup, admin provisioning UI, voice/marks/MP Bearer auth) |
| **VoicePractice Backend** | `node --test tests/voice-practice/*.test.mjs` | **127 / 127 passed** (Cognito claims identity + unauthenticated mobile QR capability tokens preserved) |
| **Python StatefulGrader & Admin** | `pytest src/StatefulGrader/tests/` (offline) | **86 / 86 passed** (RS256 JWKS rotation/expiry/tamper rejection, bulk provisioning, duplicate skip, `reset_password`, zero password in audit log, 404 on removed `/whitelist`) |
| **CDK Infrastructure Tests** | `cd cdk && npm run check && npm test` | **16 / 16 passed** (`AllowAdminCreateUserOnly: true`, `admin_only` recovery, `ESSENTIALS` + `WEB_AUTHN`, `ALLOW_USER_AUTH` without `ALLOW_REFRESH_TOKEN_AUTH`, `AdminSetUserPassword` IAM, zero legacy `UsagePlan`/`SecretHash`/`AdminPassword`) |
| **MultiplayerServer Unit** | `cd src/MultiplayerServer && npm test` | **10 / 10 passed** |
| **Browser E2E (Headless Chrome)** | `multiplayer-browser-integration.mjs` (11 scenarios), `stateful-browser-integration.mjs`, `voice-browser-integration.mjs` | **3 / 3 suites PASS** (`0` browser JS exceptions, verified zero Cognito token leakage to mobile QR claim) |
| **Live AWS `AwsWarriorDev` Checks** | `test_live_multiplayer_integration.py` + `test_live_ws_integration.py` + live CLI & Chrome PKCE login | **All live checks PASS:** unauth `/Prod/*` & `/Admin/*` -> `401`; student -> `/Admin/*` -> `403`; public `sign-up` -> `NotAuthorizedException`; Managed Login v2 hides Sign Up & Forgot Password; live `/Admin/users/provision` (`student.invalid` synthetic suffix) + duplicate skip + `reset_password`; live `/ws` RS256 JWKS; live MicroVM 2-player WSS roundtrip + suspend/resume |

---

## 7. Quick Start: Deploying & Bootstrapping Your First Instructor

Deploying now requires **zero** `--parameters SecretHash=...` or `--parameters AdminPassword=...` flags:

```bash
cd cdk
npm run build -- --voice --multiplayer
npm run deploy -- -c voice=true -c multiplayer=true -c mpMaxActiveMicrovms=2
```

Then bootstrap your first teacher account via AWS CLI (zero passwords in CloudFormation or git):

```bash
POOL_ID="<CognitoUserPoolId from CDK outputs>"
TEACHER_LOGIN="instructor01@example.edu"   # or any synthetic login using e.g. teacher.invalid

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

Sign in at `https://<your-cloudfront-domain>/admin.html`, set your private password, click **Add Passkey** (wired to Cognito's `/passkeys/add` endpoint) to enroll a device passkey, open **User Accounts**, and bulk-provision your entire class in seconds with zero real student emails stored in AWS.

> **Update (17 December 2026) — Self-Service Passkey Button & Optional Amazon SES Email OTP:** All signed-in portals (`game-v2.html`, `tasks.html`, `marks.html`, `admin.html`) now include an **Add Passkey** button targeting Cognito Managed Login v2's `/passkeys/add` endpoint (`web-game/v2/auth.js` + `auth-callback.html`). Cohorts using real verified student emails can also opt into passwordless **One-Time Email Passcodes (`EMAIL_OTP`)** via Amazon SES by adding `-c emailOtp=true -c sesDomain=example.org -c sesFromEmail=noreply@example.org -c sesFromName="AWS Warrior"` at CDK deploy time (see [Part 12](PART12_CROSS_ACCOUNT_ROLES_I18N_AND_BGM.md)).

---

### Series Navigation

- **Previous:** [Part 10 — Zero-Secret Teacher Admin Portal, 7-Sheet OOXML Excel Moderation & Deterministic Academic Integrity](PART10_TEACHER_ADMIN_AND_ACADEMIC_INTEGRITY.md)
- **Next:** [Part 12 — Beyond AWS Academy: Zero-Key Cross-Account IAM Roles, Lab Pack Environment Guardrails, Auditable Teacher Unbinding, Trilingual UI & Per-Scene BGM](PART12_CROSS_ACCOUNT_ROLES_I18N_AND_BGM.md)
- **Full Series Index:** [The Legend of AWS Warrior V2 — 12-Part Technical Blog Series](README.md)
- **Related Operational Guide:** [Teacher Admin Portal & Academic Integrity Guide](../TEACHER_ADMIN_GUIDE.md)
