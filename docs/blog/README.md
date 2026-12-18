## The Legend of AWS Warrior V2 - 11-Part Technical Blog Series

**By Cyrus Wong**
*AWS AI Hero | AWS AI User Group Hong Kong Leader | Programme Leader of Higher Diploma in Cloud and Data Centre Administration (IT114115), Hong Kong Institute of Information Technology (HKIIT)*

---

## Series Overview

Welcome to the **11-part technical deep dive** into **The Legend of AWS Warrior V2**—an open-source 3D Action RPG, cloud engineering mission platform, and Generative AI oral training system built with **Three.js (`r118.1`)**, **AWS CDK**, **Amazon Cognito User Pools (Managed Login v2 & Passkeys)**, **Python 3.14 AWS Lambda Durable Execution**, **AWS Lambda MicroVMs**, **Amazon Bedrock AgentCore Runtime**, **Amazon Bedrock Guardrails**, **Amazon Ergo 1.0 (`global.amazon.ergo-1.0`)**, **Amazon Nova 2 Lite**, **Qwen3 Next 80B**, **`aws-strands` (Python)**, and **`@strands-agents/sdk` + `@strands-agents/harness` (TypeScript/JS)**:

- **Arc 1 (Parts 1–4 — Live on AWS Builder Center — Oral Training RPG & Question Generation)**: Gamified Three.js world & QR mobile speech handoff, Zero-Trust AgentCore voice grader, and autonomous question generation & source-backed quality calibration.
- **Arc 2 (Parts 5–6 — Hands-On 3D AWS Missions, Trilingual/BGM Polish, Durable Grader & Cross-Account IAM Roles)**: Walkable NPC mission loop, trilingual UI (`en`/`zh-HK`/`zh-CN`), CC0 per-scene & Boss BGM, Python 3.14 Lambda Durable Execution (`$0` idle wait), zero-key `sts:AssumeRole` Cross-Account Roles, and lab-pack `targetEnvironment` guardrails.
- **Arc 3 (Parts 7–8 — Real-Time Co-op MicroVMs, Zero-PII Auth, Passkeys & Teacher Admin)**: 150-player Direct TLS WebSockets on AWS Lambda MicroVMs with Bedrock Guardrail name moderation, Zero-PII Amazon Cognito Managed Login v2 + PKCE `S256` + 1-click `/passkeys/add` + optional Zero-PII Amazon SES `EMAIL_OTP`, Cognito-RBAC 6-tab Teacher Admin Portal (`/admin.html`), auditable AWS account unbinding, stdlib 7-sheet `.xlsx` export, and 7 deterministic integrity detectors.
- **Arc 4 (Parts 9–11 — Autonomous Mission Generation, 4-Loop Ergo 1.0 FinOps, Fail-Fast Live Pricing & Voice Q&A)**: Hands-on walkthrough of generating 13-file stateful CFN missions with real Idea & Generator prompts and 3-mode Account B verification (**Part 9**), 4-Loop Engineering + Portable Hybrid Strands `AgentSkills` + `global.amazon.ergo-1.0` economics (`$1.49` → `$0.272/task` `-81.8%`, `90.7%` cache hit, `75%` zero-shot, **Part 10**), and forensic Cost Explorer reconciliation, strict fail-fast live AWS Price List API pricing, and step-by-step Voice Q&A generation on Ergo 1.0 (`12/12` at `$0.303/Q`, `0` Read-Aloud clones & `0` duplicate URL re-reads, **Part 11**).

### 1. [Part 1 - The Game: Gamifying Cloud Architecture, Oral Interview Prep and 19 Anime x AWS Cloud Arts in a 3D Action RPG](PART1_THE_GAME.md) *(Published)*

- **Cover Image**: `docs/images/aws_warrior_v2_blog_part1_cover.png` (`1.64 MiB`, `< 2 MB`)
- **Defeating the "Copy-to-AI, Paste-Back" Reflex**: Spoken English (`en-US`), Hong Kong Cantonese (`zh-HK`), and Simplified Chinese (`zh-CN`) AWS explanations fuel the 100 MP wallet across **302 discoverable AWS service plaques**, **Ephemeral Mobile QR-Code Wireless Microphone Handoff**, and **19 Anime × AWS Cloud Arts**.

### 2. [Part 2 - The AWS Design: Zero-Trust Serverless Referee, Amazon Bedrock AgentCore Runtime and Single-Table DynamoDB Architecture](PART2_AWS_DESIGN.md) *(Published)*

- **Cover Image**: `docs/images/aws_warrior_v2_blog_part2_cover.png` (`1.65 MiB`, `< 2 MB`)
- **Zero-Trust AI Sandbox**: Trusted Referee Lambda (`VoicePracticeFunction`) fronting IAM-isolated `AWS::BedrockAgentCore::Runtime` (`@strands-agents/harness` + Amazon Nova 2 Lite), Two-Phase `NFKC` verbatim substring evidence verification, asynchronous Amazon Transcribe pipelines, and atomic single-table DynamoDB `TransactWrite` transactions.

### 3. [Part 3 - Gen Question: Autonomous AWS Question Bank Generation with Loop Engineering, Strands Multi-Agent Graphs, Harness Plugins and Live OpenTelemetry Tracing](PART3_GEN_QUESTION.md) *(Published on [AWS Builder Center](https://builder.aws.com/content/3LSP4dVRXYqj236nRRP5a47qTce/the-legend-of-aws-warrior-part-3-gen-question-autonomous-aws-question-bank-generation-with-loop-engineering-strands-multi-agent-graphs-harness-plugins-and-live-opentelemetry-tracing))*

- **Cover Image**: `docs/images/aws_warrior_v2_blog_part3_cover.png` (`1.35 MiB`, `< 2 MB`)
- **Historical v1 Loop Design**: Records the original JSON/`GoalLoop` 4-agent Strands `Graph` and 41-span OpenTelemetry Jaeger walkthrough. See **Part 4** and **Part 11** for the current structured-output, `global.amazon.ergo-1.0`, fail-fast live pricing, and anti-doc-recitation pipeline.

### 4. [Part 4 - Question Quality: From Valid JSON to Better Drafts with Strands Structured Output and Source-Backed Review](PART4_STRUCTURED_OUTPUT_AND_QUALITY.md) *(Published on [AWS Builder Center](https://builder.aws.com/content/3LSRqBuiRFZaivQuYlBBIAloBUc/the-legend-of-aws-warrior-part-4-question-quality-from-valid-json-to-better-drafts-with-strands-structured-output-and-source-backed-review))*

- **Architecture Diagram**: `docs/images/aws_warrior_v2_part4_question_quality_pipeline_diagram.png` (`1.4 MiB`, `< 2 MB`)
- **Structured Output & Source-Backed Review**: Introduces typed Zod structured outputs, server-owned official AWS source passages, isolated factual review, technical translation checks, and draft-only human review (later upgraded to `global.amazon.ergo-1.0` at `$0.303/Q` with `12/12` completions in **Part 11**).

### 5. [Part 5 - Playing Real AWS Labs Inside a 3D Action RPG: Walkable NPC Guides, Trilingual UI, Per-Scene CC0 BGM & Zero-Tab Classroom UX](PART5_AWS_MISSIONS_IN_THE_3D_RPG.md)

- **Cover Image**: `docs/images/aws_warrior_v2_blog_part5_cover.jpg` (`1200×630`, `< 2 MB`)
- **Zero-New-Tab Quest Loop & Classroom Polish**: Bare-domain `/` entry with self-hosted `Three.js` + Service Worker cache, unified top-bar Cognito/AWS status button, 13 roaming NPC guides with DB-backed cooldowns, 6 playable heroes (`我的刀盾` default + 5 CC0 heroes) with hero-aware alternating 5-Art Ultimates, `SETTING UP...`/`CLEANING UP...`/`GRADING...` live banners, two-tier Challenge Mode (`100%`) vs. Console-Only Detailed Guide (`-50%`), in-game `pytest-html` reports (`#report-dialog`), extensible trilingual UI (`en`/`zh-HK`/`zh-CN`) with 100% key-parity tests, CC0 per-scene & Boss BGM (`bgm.js` with iPad/Safari unlock, RMS normalization & Voice auto-ducking), and non-overlapping HUD stacking.

### 6. [Part 6 - Serverless Durable Stateful Grader & Zero-Key Cross-Account IAM Roles: Python 3.14 Lambda Durable Execution ($0 Idle Wait), `sts:AssumeRole` & Lab-Pack `targetEnvironment` Guardrails](PART6_SERVERLESS_DURABLE_STATEFUL_GRADER.md)

- **Cover Image**: `docs/images/aws_warrior_v2_blog_part6_cover.jpg` (`1200×630`, `< 2 MB`)
- **Zero-Wait-Cost Grading & Beyond AWS Academy**: Native Python 3.14 platform APIs + WebSocket ingress (`WebSocketExecutionGuardTable`) + `@durable_execution` `context.wait()` polling supporting 50+ minute RDS/VPC CloudFormation stacks at `$0` idle Lambda cost, archetype-aware `<1s` async teardown vs. `test_06_cleanup.py`, zero-key Cross-Account IAM Roles (`sts:AssumeRole` + deterministic per-student HMAC `ExternalId` + 1-click `account-b-role.cfn.yaml` + 1-hour role-chaining cap + credit-card safety warning), 2-tab `aws-connect-ui.js` UX (`AWS Academy (4h)` vs. `AWS Free Plan (Role)`), pack-level `targetEnvironment` (`aws_academy` | `aws_free_plan` | `any`) guardrails, and Zero-AWS-Free-Tier monthly pilot costs (`≈$0.01/mo` idle, `≈$0.29/mo` 100-student pilot).

### 7. [Part 7 - Real-Time 150-Player Co-op Multiplayer on AWS Lambda MicroVMs: Direct TLS WebSockets, Spatial AOI, Bedrock Guardrail Name Moderation & Monthly FinOps Economics](PART7_COOP_MULTIPLAYER_LAMBDA_MICROVMS.md)

- **Cover Image**: `docs/images/aws_warrior_v2_blog_part7_cover.jpg` (`1200×630`, `< 2 MB`)
- **Architecture Diagrams**: `docs/images/aws_warrior_v2_part9_coop_microvms_architecture.jpg`, `docs/images/aws_warrior_v2_part9_name_moderation_flow.jpg`
- **Direct TLS MicroVMs & 150-Player Single-Room Scaling**: ARM64 Node.js 22 Lambda MicroVMs (`HTTP_INGRESS`) secured by Amazon Cognito RS256 JWKS, `2 MB/s per peak vCPU` quota engineering, server backpressure (`64 KiB`) + adaptive `5 Hz` crowding, nearest-`25` Spatial AOI (`150` live crowded AWS players at `3.29 MB/s` / `234.1 ms` p99 RTT, `151st` -> `4429`), fill-first room overflow (`cloudlands` -> `cloudlands-2`), Option C XSS + Bedrock Guardrail moderation, 5-layer Safe Solo fallback, and Zero-AWS-Free-Tier FinOps (`≈$0.60–$1.11/mo` weekly class).

### 8. [Part 8 - Zero-PII Amazon Cognito Auth, WebAuthn Passkeys, SES Alias OTP & Teacher Admin Portal: 7-Sheet OOXML `.xlsx`, 7 Integrity Detectors & Auditable Account Unbinding](PART8_ZERO_PII_AUTH_PASSKEYS_AND_TEACHER_ADMIN.md)

- **Cover Image**: `docs/images/aws_warrior_v2_blog_part8_cover.jpg` (`1200×630`, `< 2 MB`)
- **Architecture Diagram**: `docs/images/aws_warrior_v2_part11_cognito_architecture.jpg`
- **Zero-PII Classroom Identity & Zero-SSH Governance**: Amazon Cognito Managed Login v2 (Essentials tier, `$0/mo` up to `10,000` MAU) with ~260 lines of vanilla-JS OAuth 2.0 PKCE `S256` + Refresh Token Rotation, strictly admin-provisioned synthetic `.invalid` accounts, 1-click **Add Passkey** (`/passkeys/add`), optional Amazon SES `EMAIL_OTP` paired with our live [Closed-Loop Zero-PII Alias Inbox](https://builder.aws.com/content/3NbdRyXs427ycP4y83VCy8gIHRn/part-1-building-a-closed-loop-zero-pii-alias-inbox-on-amazon-ses-and-aws-serverless) & [AI Concierge](https://builder.aws.com/content/3NbeMiR217mH5T3xqGS5NgfcIDL/part-2-hands-on-with-amazon-ergo-10-building-a-zero-pii-ai-email-concierge-on-amazon-ses-and-strands-agents), Cognito-RBAC 6-tab `/admin.html` portal with default-ON email masking, auditable AWS account unbinding (`POST /Admin/students/{email}/unbind-aws-account`) with permanent no-TTL `BOUND`/`UNBOUND` history, stdlib 7-sheet OOXML `.xlsx` export, 7 deterministic anti-cheating detectors, and 5 Cognito production gotchas (`$0.00/mo` idle, `≈$0.03/mo` 100-student pilot).

### 9. [Part 9 - Autonomous AWS Mission Generation: Real Prompts, the 13-File Stateful CFN Format & Dual-Account 3-Mode Verification](PART9_AWS_GAME_RULE_GENERATION.md)

- **Cover Image**: `docs/images/aws_warrior_v2_blog_part9_cover.jpg` (`1200×630`, `< 2 MB`)
- **Hands-On Lab Factory Walkthrough (`aws-game-rule-builder`)**: Four-repository security boundary & two isolated AWS accounts (`Account A` Bedrock + `Account B` verification), real Idea Agent (`TaskVariation` Pydantic schema on Nova 2 Lite) & Generator Agent (`global.amazon.ergo-1.0` + Portable Hybrid Strands `AgentSkills`) prompts, complete 13-file mission dissection (`session.json`, two-tier `challenge.md` vs. Console-only `instruction.md`, `setup`/`answer`/`wrong_answer.cfn.yaml`, `test_02_ready.py`/`test_04_challenge.py`/`test_05_check.py`, strict 3-stage CFN-first `test_06_cleanup.py`), 3-mode verification (`full_answer`, `skip_answer`, `wrong_answer`) + Gate 1 `metadata.json`, balancing `create`/`modify`/`debug` (`update_setup`), and exact CLI workflow (`sync_aws_skills.py`, `workflow.py`, `upload_game_source.py`, `manage_grader_config.py`).

### 10. [Part 10 - 4-Loop Engineering & Amazon Ergo 1.0 FinOps: Cutting Autonomous Mission Cost 81.8% ($1.49 → $0.272/Task) with 90.7% Cache Hits & 75% Zero-Shot](PART10_LOOP_ENGINEERING_AND_ERGO_ECONOMICS.md)

- **Cover Image**: `docs/images/aws_warrior_v2_blog_part10_cover.jpg` (`1200×630`, `< 2 MB`)
- **4-Loop Engineering, AgentSkills & Ergo 1.0 Economics**: Deep dive into `strands.Agent` + `HookProvider` + `ContextOffloader` across all 4 loops, zero-vector-DB `amazon.titan-embed-text-v2:0` deduplication, `TaskFairnessReview` isolated reviewer & Fixer prompts, `TaskLessonsMemory`, Portable Hybrid `AgentSkills` + VPC Run A/B/C progression, Before-vs-After `global.amazon.ergo-1.0` economics (**`$0.272/task` `-81.8%`/`-84.0%`**, **`90.7%` Gen / `90.5%` Fixer cache hit**, **`75.0%` zero-shot** across 5 live Account B tasks for `$2.61` total), all 4 live Ergo hardening fixes + 7 production battle scars, Zero-Free-Tier cost table, and `183/183` unit tests.

### 11. [Part 11 - Fail-Fast Live AWS Pricing, Forensic Cost Reconciliation & Voice Q&A Generation on Amazon Ergo 1.0: 97% Prompt-Cache Math, Anti-Doc-Recitation Guardrails & 12/12 Live Completions at $0.303/Q](PART11_FAILFAST_COST_ENGINEERING_AND_VOICE_QA_ERGO.md)

- **Cover Image**: `docs/images/aws_warrior_v2_blog_part11_cover.jpg` (`1200×630`, `< 2 MB`)
- **Forensic FinOps, Fail-Fast Pricing & Hands-On Voice Q&A Playbook**: 60-day Cost Explorer audit (`$135.39` across 4 Bedrock services, AWS Credits `$0.00` Net vs. pre-credit Usage, honest Dec 9 `accumulated_usage` `$46.99 → $6.83` reconciliation, multi-service `bedrock_cost_report.py --include-credits`), strict fail-fast live AWS Price List API across both JS & Python (`"Amazon Ergo 1.0"`, strict `global.` vs. `us.` 10% tier isolation, `TitanEmbeddingsV2-Text-input`, Nova `$0.00` cache-write SKU), Ergo `97%` cache math (`800K` tokens `$0.800 → $0.1216`) + 3 Bedrock Converse `ValidationException` traps, live `zh-HK` Cantonese probe (`946` vs. `112` tokens → hybrid `Ergo + Qwen3-Next-80B + Nova 2 Lite` default `ergo` profile), Voice Q&A anti-doc-recitation & URL-memoization guardrails, step-by-step `question-bank.mjs` generation/review/publish walkthrough (**`12/12` at `$0.3032/Q`**, `0` Read-Aloud clones, `0` duplicate URL re-reads), and `343/343` combined verification summary.
