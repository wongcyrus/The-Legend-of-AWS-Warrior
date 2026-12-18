## The Legend of AWS Warrior V2 - 12-Part Technical Blog Series

**By Cyrus Wong**
*AWS AI Hero | AWS AI User Group Hong Kong Leader | Programme Leader of Higher Diploma in Cloud and Data Centre Administration (IT114115), Hong Kong Institute of Information Technology (HKIIT)*

---

## Series Overview

Welcome to the **12-part technical deep dive** into **The Legend of AWS Warrior V2**—an open-source 3D Action RPG, cloud engineering mission platform, and Generative AI oral training system built with **Three.js (`r118.1`)**, **AWS CDK**, **Amazon Cognito User Pools (Managed Login v2 & Passkeys)**, **Python 3.14 AWS Lambda Durable Execution**, **AWS Lambda MicroVMs**, **Amazon Bedrock AgentCore Runtime**, **Amazon Bedrock Guardrails**, **Amazon Nova 2 Lite**, **Qwen3 Coder Next**, **Moonshot Kimi K3**, **`aws-strands` (Python)**, and **`@strands-agents/sdk` + `@strands-agents/harness` (TypeScript/JS)**:

- **Arc 1 (Parts 1–4 — Oral Training RPG & Question Generation)**: Gamified Three.js world & QR mobile speech handoff, Zero-Trust AgentCore voice grader, and autonomous question generation & source-backed quality calibration.
- **Arc 2 (Parts 5–8 — Hands-On AWS Missions, Durable Grader & Autonomous Rule Builder)**: Walkable NPC mission loop inside the 3D world, Python 3.14 Durable Stateful Grader, 12-file mission supply chain, and 4-loop Bedrock cost engineering.
- **Arc 3 (Part 9 — Real-Time Co-op Multiplayer)**: Direct TLS WebSockets on AWS Lambda MicroVMs, 5-layer classroom safety net, Option C display-name XSS + Bedrock Guardrail moderation, and monthly FinOps analysis.
- **Arc 4 (Part 10 — Teacher Admin Portal & Academic Integrity)**: Zero-SSH Teacher Admin Portal (`/admin.html`), default-ON PII email masking, stdlib 7-sheet OOXML `.xlsx` grading export, 7 deterministic cheating detectors, Co-op/Voice governance, and private Voice Q&A backups.
- **Arc 5 (Part 11 — Zero-PII Amazon Cognito Auth, Passkeys & Admin-Provisioned Classrooms)**: Clean cutover off legacy API keys, `SecretHash`, and `AdminPassword` to Amazon Cognito Managed Login v2 + zero-framework OAuth 2.0 PKCE `S256` + Refresh Token Rotation, WebAuthn Passkeys (`WEB_AUTHN`), strictly admin-provisioned synthetic accounts (no public self-signup, `admin_only` recovery, zero stored real emails), bulk CSV provisioning, and 1-click password reset.
- **Arc 6 (Part 12 — Cross-Account IAM Roles, Auditable Unbinding, Passkeys, SES Email OTP, Trilingual UI & Per-Scene BGM)**: Zero-key `sts:AssumeRole` Cross-Account Roles (per-student HMAC `ExternalId` + 1-click CloudFormation template + credit-card safety warning), pack-level `targetEnvironment` (`aws_academy` | `aws_free_plan` | `any`), Teacher Admin AWS Account Unbinding with permanent bind/unbind history, 1-click **Add Passkey** (`/passkeys/add`) enrollment + optional Amazon SES `EMAIL_OTP`, unified Account/AWS Connection 2-tab UI, extensible trilingual UI (`en` / `zh-HK` / `zh-CN`), and CC0 per-scene & Boss background music.

### 1. [Part 1 - The Game: Gamifying Cloud Architecture, Oral Interview Prep and 19 Anime x AWS Cloud Arts in a 3D Action RPG](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/docs/blog/PART1_THE_GAME.md)

- **Description (for Search Results & Feeds)**: Discover how we defeated the "Copy-to-AI, Paste-Back" reflex in university cloud classes by turning spoken English, Cantonese, and Mandarin AWS architectural explanations into the Magic Power (MP) economy of a 4-region Three.js 3D Action RPG. Equipped with ephemeral mobile QR-code wireless microphone handoff for lab PCs and 19 anime-inspired AWS Cloud Arts, students practice real-world oral interview skills to unlock cataclysmic multi-region spells.
- **Cover Image**: `docs/images/aws_warrior_v2_blog_part1_cover.png` (`1.64 MiB`, `< 2 MB`)
- **Defeating the "Copy-to-AI, Paste-Back" Reflex**: Why students copy questions to AI and paste back answers without ever reading them—and how requiring a **spoken answer** (with typing and pasting disabled) ensures students **read and vocalize the answer at least once**, while **fun gameplay** motivates voluntary practice.
- Exploring **302 discoverable AWS service plaques** across 4 open-world realms (*Cloudlands Village*, *Frostpeak Highlands*, *Sunspire Desert*, and *The Forgotten Vault*), dynamic **AZ Outage Alerts**, and **Timed Perfect Parry** + **Close-Range 360-Degree and Standoff Melee Combat**.
- Solving the "university lab PC has no microphone" bottleneck with **Ephemeral Mobile QR-Code Wireless Microphone Handoff** in English (`en-US`), Hong Kong Cantonese (`zh-HK`), and Simplified Chinese Mandarin (`zh-CN`).
- Charging the 100 MP wallet to unleash **19 Anime x AWS Cloud Arts** and the 50/50 5-Art Cataclysmic Ultimates (**Global Deployment / 全域部署** and **Hyperscale Rumbling / 地鳴・超大規模踏境**).

### 2. [Part 2 - The AWS Design: Zero-Trust Serverless Referee, Amazon Bedrock AgentCore Runtime and Single-Table DynamoDB Architecture](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/docs/blog/PART2_AWS_DESIGN.md)

- **Description (for Search Results & Feeds)**: Learn how to prevent LLM hallucinated grading, score drift, and adversarial prompt injection in educational games by placing a deterministic Zero-Trust Referee Lambda in front of an IAM-isolated Amazon Bedrock AgentCore Runtime powered by `@strands-agents/harness` and Amazon Nova 2 Lite. We walk through Two-Phase `NFKC` verbatim substring evidence verification, asynchronous Amazon Transcribe pipelines, and atomic single-table DynamoDB transactions.
- **Cover Image**: `docs/images/aws_warrior_v2_blog_part2_cover.png` (`1.65 MiB`, `< 2 MB`)
- Why our architecture places a **Trusted Referee Lambda (`VoicePracticeFunction`)** between API Gateway and an IAM-isolated **Untrusted AI Sandbox (`AWS::BedrockAgentCore::Runtime`)** with zero DynamoDB permissions.
- Bypassing API Gateway's 29-second timeout with asynchronous self-invoking Lambda workers, dual authentication bridging (`x-api-key` + SHA-256 mobile capability tokens to IAM SigV4), and speech input quality gates.
- Inside the single-turn Strands Harness grader (`createHarness` + `BedrockModel`, `temperature: 0`, `limits: { turns: 1 }`), **Operation-Dispatched Multi-Persona Grading (`grade_reading` vs. `grade_answer`)**, **Two-Phase `NFKC` Substring Evidence Verification**, and the **Two-Layer Anti-Voice-Claim Guardrail**.
- Single-table DynamoDB schema (`VoicePracticeTable`), atomic `TransactWrite` MP wallet and cast receipts, **Per-Student Sticky Shuffle + Post-Cooldown LRU Rotation**, and Dual-Stack CloudFormation/SAM DevOps (`Game Mode` vs. `Exam Mode`).

### 3. [Part 3 - Gen Question: Autonomous AWS Question Bank Generation with Loop Engineering, Strands Multi-Agent Graphs, Harness Plugins and Live OpenTelemetry Tracing](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/docs/blog/PART3_GEN_QUESTION.md)

- **Implementation Context**: Part 3 records the earlier JSON/`GoalLoop` design. Part 4 explains the current structured-output and draft-only quality workflow; synthetic calibration alone does not prove factual correctness.
- **Description (for Search Results & Feeds)**: Explore how Dual-Level Loop Engineering with `@strands-agents/harness` (`GoalLoop`, `ContextOffloader`) and cyclic `@strands-agents/sdk` multi-agent graphs autonomously mines, fact-checks, localizes, and calibrates trilingual AWS interview questions across 302 services. Grounded by Amazon Nova Web Grounding and the live AWS Knowledge MCP Server, every candidate rubric is verified against a 3-way live grader with full OpenTelemetry trace visibility in Jaeger.
- **Cover Image**: `docs/images/aws_warrior_v2_blog_part3_cover.png` (`1.35 MiB`, `< 2 MB`)

- **Loop Engineering vs. Prompt Engineering vs. Context Engineering**: The 5 pillars of building closed-loop, self-verifying agent systems.
- **Dual-Level Loop Architecture**:
  - **Level 1 (Inner Agent Loop)**: `@strands-agents/harness` (`createHarness`) + `GoalLoop` (intra-node JSON self-correction) + `ContextOffloader` (`InMemoryStorage`) + hard inner turn caps (`maxTurnsPerNode = 4`).
  - **Level 2 (Outer Graph Loop)**: The 4-Agent Strands `Graph` (`interview_miner` with Amazon Nova Web Grounding `nova_grounding` -> `aws_docs_fact_checker` with live AWS Knowledge MCP `https://knowledge-mcp.global.api.aws` -> `trilingual_localizer` -> `calibration_critic`) and **Stage-Classified Conditional Feedback Routing** (`localization`, `rubric`, `topic`).
- **5 Deterministic Verification Gates and 3-Way Synthetic Student Calibration** (`goodEn >= 80`, `goodZhHk >= 80`, `wrongOutdated < 60`) + stopword-filtered Jaccard semantic anti-duplication.
- **Native Strands OpenTelemetry (`@strands-agents/sdk/telemetry`) and Live UI Tracing in Jaeger (`http://localhost:16686`)**: Complete 41-span trace walkthrough of generating and calibrating a live Amazon S3 question (`s3-lifecycle-optimization`).

### 4. [Part 4 - Question Quality: From Valid JSON to Better Drafts with Strands Structured Output and Source-Backed Review](PART4_STRUCTURED_OUTPUT_AND_QUALITY.md)

- **Status**: Draft for review, based on implementation and trial observations from 8 November 2026.
- **Description (for Search Results & Feeds)**: Follow the question generator's transition from JSON text parsing to Strands structured output, configurable model roles, official AWS source passages, isolated factual review, technical translation checks, and valid-alternative calibration. The five-question trial shows concrete improvements alongside false rejections, unfair optional-feature grading, and remaining source-support and Cantonese problems.
- **Architecture Diagram**: `docs/images/aws_warrior_v2_part4_question_quality_pipeline_diagram.png` (`1.4 MiB`, `< 2 MB`)
- **Structured Output Is Not Factual Correctness**: Separate typed agent contracts and server-owned metadata from evidence provenance, semantic review, and grading fairness.
- **Two Research Roles**: Nova grounding discovers interview topics; Web Answer finds official AWS evidence, followed by bounded source-page reads and server-owned excerpts.
- **Honest Trial Results**: Three services completed initially; IAM needed a retry and RDS a narrower question. CloudFront improved, while a valid S3 answer still lost 25 points for omitting optional MFA Delete.
- **Trace-Based Costing in USD**: Distinguish the older Nova trial's incomplete $0.36 recorded subtotal from the latest $2.11 five-question estimate, explain the 44.2-call average including retries, and scope the $255.37 projection for 604 questions.
- **Draft-Only Workflow**: Keep private rubrics and traces separate from student runtime data, and require human factual and language review before approval.

### 5. [Part 5 - Playing Real AWS Labs Inside a 3D Action RPG: Walkable NPC Guides, Live CloudFormation Banners, Monster-Kill Grading & Zero-Tab Classroom UX](PART5_AWS_MISSIONS_IN_THE_3D_RPG.md)

- **Cover Image**: `docs/images/aws_warrior_v2_blog_part5_cover.jpg`
- **Zero-New-Tab Quest Loop**: Bare-domain `/` entry with self-hosted `Three.js` + Service Worker cache, live 4-hour AWS Academy session countdown pill (`Account & Keys`), 13 roaming NPC guides with DB-backed 30-minute cooldowns & wrap-around, 6 playable heroes (`我的刀盾` default + 5 CC0 heroes), `SETTING UP...` / `CLEANING UP...` / `GRADING...` live banners, two-tier Challenge Mode (`100%`) vs. Console-Only Detailed Guide (`-50%`), interactive in-game `pytest-html` reports (`#report-dialog`), and Lab Pack Mastery Celebration.

### 6. [Part 6 - Inside the Serverless Stateful Grader: Browser-to-WebSocket Lifecycle, Python 3.14 Lambda Durable Execution ($0 Idle Wait), Async Cost Optimization & Deadlock-Free Exception Handling](PART6_SERVERLESS_DURABLE_STATEFUL_GRADER.md)

- **Cover Image**: `docs/images/aws_warrior_v2_blog_part6_cover.jpg`
- **Zero-Wait-Cost Grading Architecture**: Native Python 3.14 platform APIs + WebSocket ingress (`WebSocketExecutionGuardTable`) + `@durable_execution` `context.wait()` polling supporting 50+ minute RDS/VPC CloudFormation stacks at `$0` idle Lambda cost, archetype-aware `<1s` async teardown vs. `test_06_cleanup.py`, per-task RNG seeding, and recovery across `ROLLBACK_COMPLETE`/`DELETE_FAILED`.

### 7. [Part 7 - Autonomous AWS Mission Generation: The 12-File Format, 3 Archetypes (`create` / `modify` / `debug`), Real Output Walkthrough & 3-Mode Verification](PART7_AWS_GAME_RULE_GENERATION.md)

- **Cover Image**: `docs/images/aws_warrior_v2_blog_part7_cover.jpg`
- **Offline-to-Online Rule Pack Supply Chain**: Dissects the 12-file stateful challenge format generated by `aws-game-rule-builder`, 3-mode verification (`full_answer`, `skip_answer`, `wrong_answer`), two-gate static metadata validation, and deterministic S3 pack deployment.

### 8. [Part 8 - Loop Engineering, Bedrock Cost Optimization & Production Bug Fixes: Hardening Both Strands JS & Strands Python Multi-Agent Loops from $46.99 to $0.79-$1.22/Task](PART8_LOOP_ENGINEERING_COST_AND_BUGFIXES.md)

- **Cover Image**: `docs/images/aws_warrior_v2_blog_part8_cover.jpg`
- **4-Loop Engineering & Production Postmortems**: Heterogeneous Bedrock routing (`Nova 2 Lite` + `Qwen3 Coder Next` + `Kimi K3` + `Titan Embed V2`), Portable Hybrid Strands `AgentSkills`, real Cost Explorer economics, Jaeger v2 tracing, and 23 concrete bug fixes (`5` Strands JS + `18` Strands Python & Stateful Grader).

### 9. [Part 9 - Real-Time Co-op Multiplayer with AWS Lambda MicroVMs: Direct TLS WebSockets, 5-Layer Classroom Safety, Bedrock Guardrail Name Moderation & Monthly FinOps Economics](PART9_COOP_MULTIPLAYER_LAMBDA_MICROVMS.md)

- **Cover Image**: `docs/images/aws_warrior_v2_blog_part9_cover.jpg`
- **Architecture Diagrams**: `docs/images/aws_warrior_v2_part9_coop_microvms_architecture.jpg`, `docs/images/aws_warrior_v2_part9_name_moderation_flow.jpg`
- **Direct TLS MicroVM Engine & 150-Player Single-Room Scaling (Option B)**: Why `10 Hz` 3D Co-op breaks API Gateway WebSockets vs. ARM64 Node.js 22 Lambda MicroVMs (`~$1.11/mo` @ `1024 MiB`, `~$0.60/mo` @ `512 MiB` weekly class, `~$0.08/mo` idle), AWS `HTTP_INGRESS` `2 MB/s per peak vCPU` quota engineering, server backpressure guard (`64 KiB`) + adaptive `5 Hz` crowding, compact snapshots + nearest-`25` Spatial AOI (`150` live crowded AWS players at `3.29 MB/s` / `234.1 ms` p99 RTT, `151st` -> `4429`), client lazy 3D mesh loading (`2,525` draw calls / `541` flat geometries at `150` players), and fill-first bin-packing room overflow (`cloudlands` -> `cloudlands-2`).
- **Gameplay Sync & Single Active Session**: Shared boss/monster `CO-OP KILL!` credit, synchronized 3D remote weapons/shields/guard poses & Cloud Arts, deterministic non-overlapping spawns, single active session per API key (`409`/`4409` eviction & `Take Over Here`), Settings modal, and `E`/`Shift+E` camera viewports.
- **Option C XSS & Abuse Protection**: DynamoDB per-key `__profile__#*` caching (`$0` on repeat joins + cross-device sync), Unicode/allowlist + 3-layer configurable blocklist + daily quota (`5/day`), CDK-managed `AWS::Bedrock::Guardrail` + pinned `GuardrailVersion` (`ApplyGuardrail`), live `manage_multiplayer.py blocklist|reset-name` CLI, and 5-layer standalone safety net.

### 10. [Part 10 - Zero-Secret Teacher Admin Portal, 7-Sheet OOXML Excel Moderation & Deterministic Academic Integrity: Hardened Auth, Screen-Share PII Masking, 7 Anti-Cheating Detectors & Voice Q&A Private Backups](PART10_TEACHER_ADMIN_AND_ACADEMIC_INTEGRITY.md)

- **Cover Image**: `docs/images/aws_warrior_v2_blog_part10_cover.jpg`
- **Architecture Diagram**: `docs/images/aws_warrior_v2_part10_teacher_admin_architecture.jpg`
- **Zero-Secret Auth & Cache Isolation**: Dedicated `AdminPassword` (`>= 12` chars, explicitly rejecting `SecretHash`), signed `HttpOnly; Secure; SameSite=Strict` cookies scoped to `/Admin`, `X-Requested-With: AWSWarriorAdmin` CSRF checks, `5/15m` IP lockout (`429`), CloudFront `CACHING_DISABLED`, and `sw.js` `/Admin/` bypass.
- **Instructor Portal (`/admin.html`) & Default-ON PII Masking**: Six live tabs (`Overview & Audit Log`, `Gradebook & Integrity`, `Keys & Roster`, `Lab Packs`, `Co-op Governance`, `Voice Q&A Bank`) with classroom-safe email masking (`cy***@v***.hk`) ON by default and zero `AccessKeyId`/`SecretAccessKey` projection from DynamoDB.
- **7-Sheet OOXML `.xlsx` & 7 Cheating Detectors**: Stdlib-only ECMA-376 workbook builder (`Ranking_Summary`, `Task_Submissions`, `Failure_Logs`, `Integrity_Flags`, `Task_Analytics`, `Marks_Matrix`, `Times_Matrix`) with formula-injection neutralization (`sanitize_spreadsheet_text`), 7 deterministic integrity detectors (`SHARED_AWS_ACCOUNT`, `SCOUT_FOLLOWER_HINT_SHARE`, `SYNC_PASS_CLUSTER`, `ULTRA_FAST_SOLVE`, `HINT_RESET_ATTEMPT`, `FAILURE_SPAM`, `ZERO_FAIL_CLEAN_SWEEP`), and consolidated private Voice Q&A backup repo (`aws-warrior-voice-questions-private`).

### 11. [Part 11 - Zero-PII Amazon Cognito Auth, Passkeys & Admin-Provisioned Classrooms: Replacing API Keys Without a Frontend Framework, Eliminating Stored Real Emails & Passing 610 Unit + 5 E2E Suites](PART11_COGNITO_PASSKEYS_AND_ZERO_PII_AUTH.md)

- **Cover Image**: `docs/images/aws_warrior_v2_blog_part11_cover.jpg`
- **Architecture Diagram**: `docs/images/aws_warrior_v2_part11_cognito_architecture.jpg`
- **Zero-Framework OAuth 2.0 PKCE `S256` & Managed Login v2**: Clean cutover removing API Gateway `UsagePlan`, `x-api-key`, `KeyGenFunction`, `KeyTestFunction`, `ApiKeyLookupTable`, `SecretHash`, and `AdminPassword` in favor of ~260 lines of vanilla ES modules (`web-game/v2/auth.js`, `auth-callback.html`, deploy-time `src/auth-config.js`) with `sessionStorage` JWTs, Refresh Token Rotation, API Gateway Cognito authorizers (`/Prod/*`, `/Admin/*`), and RS256 JWKS verification on `/ws`.
- **Zero Public Self-Registration, Zero Stored Real Emails & Passkeys**: Cognito Essentials tier (`$0/mo` up to `10,000` MAU) configured with `AllowAdminCreateUserOnly: true`, `AccountRecovery: admin_only`, `TemporaryPasswordValidityDays: 90`, and Passkeys (`WEB_AUTHN` + `PASSWORD` coexistence). Instructors bulk-provision synthetic `.invalid` accounts in `/admin.html` (`MessageAction=SUPPRESS`), download a one-time CSV (never persisted to DynamoDB/audit logs), and reset forgotten passwords in 1 click.
- **5 Production AWS Gotchas & Full Verification**: Documents the `ALLOW_REFRESH_TOKEN_AUTH` rotation conflict, reserved Cognito domain words, `WebAuthnRelyingPartyID` 63-char limit, lazy `cryptography` imports for layer-free Lambdas, and legacy UsagePlan key detachment—verified across `610` unit tests, `3` headless Chrome browser suites, and live `AwsWarriorDev` MicroVM + WebSocket integration tests.

### 12. [Part 12 - Beyond AWS Academy: Zero-Key Cross-Account IAM Roles, Auditable Unbinding, Passkeys, SES Email OTP, Trilingual UI & Per-Scene BGM](PART12_CROSS_ACCOUNT_ROLES_I18N_AND_BGM.md)

- **Description (for Search Results & Feeds)**: Discover how The Legend of AWS Warrior V2 expanded beyond 4-hour AWS Academy Learner Labs with zero-key Cross-Account IAM Roles (`sts:AssumeRole` + per-student HMAC `ExternalId` + 1-click CloudFormation), pack-level `targetEnvironment` guardrails, auditable Teacher Admin account unbinding with permanent bind/unbind history, self-service Cognito Passkeys (`/passkeys/add`) + optional Amazon SES `EMAIL_OTP`, extensible trilingual UI (`en` / `zh-HK` / `zh-CN`), and CC0 per-scene & Boss background music — adding `≈$0.07/month` in incremental zero-Free-Tier pilot costs.
- **Cover Image**: `docs/images/aws_warrior_v2_blog_part12_cover.jpg` (`1200×630`, `< 2 MB`)
- **Zero-Key Cross-Account Roles & Pack `targetEnvironment`**: 1-click `account-b-role.cfn.yaml` (`AwsWarriorGraderRole` with per-student HMAC `ExternalId`, 1-hour role-chaining limit, scoped `iam:PassRole` + `iam:PassedToService`, explicit IAM escalation `Deny`, credit-card warning), tokenless `AKIA*` fallback, and `pack.json` `targetEnvironment` (`aws_academy` | `aws_free_plan` | `any`) runtime guardrails.
- **Redesigned Account UX, Passkeys & Optional SES `EMAIL_OTP`**: Unified top-bar Account + AWS status button, 2-tab `AWS Academy (4h)` vs. `AWS Free Plan (Role)` switcher accepting 12-digit Account IDs with live Role ARN preview, Connected Summary card, 1-click **Add Passkey** (`/passkeys/add`) enrollment across all 4 portals, optional `-c emailOtp=true` Amazon SES `EMAIL_OTP` CDK deployment, and `POST /Admin/students/{email}/unbind-aws-account` recording permanent no-TTL `BOUND` / `UNBOUND` change history in `AdminAuditTable`.
- **Trilingual UI, CC0 BGM & Visual E2E Verification**: Flat JSON locale architecture (`en`, `zh-HK`, `zh-CN`) with 100% parity tests (`i18n.test.mjs`), 5 bundled CC0 region/boss MP3 tracks (`bgm.js`) with iPad/Safari unlock, RMS gain normalization, Voice Practice auto-ducking, and non-overlapping HUD stacking — verified across `397` frontend JS tests, `91` Python tests, `17` CDK tests, and a 10-checkpoint headless Chrome visual layout suite.
