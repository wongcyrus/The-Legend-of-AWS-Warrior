# The Legend of AWS Warrior V2

| V2 Flagship Walkthrough (Live Labs, Bedrock Q&A & Voice Cast) | Live Split-Screen 3D Co-op Multiplayer (Lambda MicroVMs) |
| :---: | :---: |
| [![The Legend of AWS Warrior V2 — Flagship Walkthrough](https://img.youtube.com/vi/a_T3fhCvqWM/maxresdefault.jpg)](https://youtu.be/a_T3fhCvqWM) | [![The Legend of AWS Warrior V2 — 150-Player 3D Co-op Multiplayer Demo](https://img.youtube.com/vi/ehqubupAwFA/maxresdefault.jpg)](https://youtu.be/ehqubupAwFA) |

**The Legend of AWS Warrior V2** is an open-source 3D Action RPG and Generative AI cloud engineering platform built for **AWS Academy Learner Lab** and **AWS Free Plan / sandbox** courses, deployed end-to-end with **AWS CDK**:

- **7-Realm 3D Open-World Action RPG (`Three.js r118.1`, Offline-Ready, 6 Playable Heroes, Trilingual UI & Per-Scene BGM)**: Served directly at the bare domain root `/` (`game-v2.html`), featuring self-hosted vendored `Three.js` modules, offline-first Service Worker caching (`sw.js`) + background map pre-warming & lazy Kenney CC0 biome kits (**Cloudlands Village**, **Frostpeak Highlands**, **Sunspire Desert**, **Forgotten Vault**, **IAM Citadel**, **Bedrock Foundry**, **Edge Archipelago**), live **English / Traditional Chinese (`zh-HK`) / Simplified Chinese (`zh-CN`)** UI switching (`web-game/v2/i18n.js`), **5 bundled CC0 per-scene & Boss background music tracks** (`web-game/v2/bgm.js`) with iPad/Safari unlock, RMS gain normalization, and Voice Practice auto-ducking, **6 customizable playable heroes** (`localStorage` `aws_warrior_character_v2` / `aws_warrior_hero_v2`: default procedural **`🔪 我的刀盾`** wielding a stainless-steel Chef's Knife when `Sword` is selected, plus CC0 1.0 Quaternius **`🐕 柴犬`**, **`🐺 哈士奇`**, **`🦊 靈狐`**, **`🤖 機甲`**, and classic **`🛡️ 騎士`**) with **hero-aware Shadow Clones, `3.8×` Susanoo Mecha, `6×` Global Deployment Avatars, and `7.5×` Hyperscale Rumbling Titans** and **quadruped forward-slash melee attacks** (`ShibaInu`/`Husky`/`Fox` leap forward and sweep weapons horizontally across chest height instead of striking the floor), **302 discoverable AWS service landmarks** (strictly activated via **`G`** when standing directly in front of the plaque within `7.5` units), **22 walkable NPC guides across 7 realms** with DB-backed **30-minute cooldown + wrap-around**, a **non-blocking bottom-center RPG dialogue bar (`#rpg-dialogue`) + ambient 3D speech bubbles**, **40 bundled CC0 Kenney.nl SFX** with hybrid Web Audio synth fallback, auto-revive in Cloudhaven Village on death, immediate **Lab Pack Mastery Celebration** on final task completion, **35 animated monster species across 12 combat behaviors + 6 regional Super Monsters + Cloudlands Guardian boss**, **15 melee weapons / 5 shields + Timed Perfect Parry**, **5 predefined camera viewports (`E` / `Shift+E` / double-click reset)**, and an **MP-driven `Ready` / `Base` / `Combos` / `Ult` Cloud Arts picker + `Z`/`[`/`]` quick-cycle** exposing all **28 unique Anime × AWS Cloud Arts** (`5` Base + `22` Awakening Combos across `10` Tier-1 + `10` Tier-2 + `2` Tier-3 + alternating 5-Art Ultimates).
- **Zero-PII Amazon Cognito Auth, Passkeys, Optional SES Email OTP & Admin-Provisioned Classrooms ([Part 8](docs/blog/PART8_ZERO_PII_AUTH_PASSKEYS_AND_TEACHER_ADMIN.md), [Part 6](docs/blog/PART6_SERVERLESS_DURABLE_STATEFUL_GRADER.md))**: Clean cutover off legacy API keys, `SecretHash`, and `AdminPassword` to **Amazon Cognito User Pools (Managed Login v2, Essentials tier — `$0/mo` up to `10,000` MAU)** using a zero-framework vanilla ES-module OAuth 2.0 PKCE `S256` + Refresh Token Rotation client (`web-game/v2/auth.js`, `auth-callback.html`, deploy-time `src/auth-config.js`), **FIDO2/WebAuthn Passkeys (`WEB_AUTHN` + `PASSWORD`) with 1-click in-app `Add Passkey` (`/passkeys/add`) enrollment**, optional **Amazon SES One-Time Email Passcode (`EMAIL_OTP`)** via `-c emailOtp=true -c sesFromEmail=...`, `AllowAdminCreateUserOnly: true` (no public self-registration), `AccountRecovery: admin_only`, 90-day temporary passwords, API Gateway Cognito authorizers (`/Prod/*`, `/Admin/*`), RS256 JWKS verification on `/ws`, and Teacher Admin bulk synthetic-account provisioning (`student.invalid`, `MessageAction="SUPPRESS"`, one-time CSV download, 1-click Reset Password).
- **Optional Real-Time Co-op Multiplayer (`AWS Lambda MicroVMs`, Single Active Session & Option C Guardrails)**: Deploy optionally with `--multiplayer` and `-c multiplayer=true` (`src/MultiplayerServer/` ARM64 Node.js 22 MicroVM room server + `src/StatefulGrader/multiplayer_handler/app.py` control plane) for shared 3D peers, mounted weapons, shields with guard-raise poses, real-time 3D Cloud Arts, non-overlapping spawn rings, **server-synced co-op destructible props** (`destroy` → `prop_destroyed`), **4-player Teams with 4-character invite codes & private cross-map Team Chat** (rate-limited, URL-masked, profanity-filtered), synchronized **`CO-OP KILL!`** boss fights over direct TLS `wss://` (`HTTP_INGRESS`, zero API Gateway WS hops, `~$1.11/mo` @ `1024 MiB` or `~$0.60/mo` @ `512 MiB` for a 16h/mo weekly class, `$0` idle compute), single active game session per Cognito account (`POST /Prod/game-session`, `409`/`4409`), and **Option C display-name moderation** (DynamoDB per-user `__profile__#*` caching at `$0` repeat cost, 3-layer configurable blocklist + live `manage_multiplayer.py` CLI, and CDK-managed **Amazon Bedrock Guardrail** `ApplyGuardrail`), protected by a **5-layer standalone fallback** so Co-op never blocks lab grading.
- **Character Setup, On-Device Gemma 4 WebAI, Hands-Free Voice Cast & Procedural AWS × 動漫 VFX (`~14 MB` Assets)**: Starts with a **Choose Your Warrior** modal (name, 6 heroes, 8 synced `heroColor` tint presets, live 3D rotating preview; editable/resettable via **Settings**). Features optional **on-device Gemma 4 E2B WebAI** (`@litert-lm/core`, OPFS cache-first) powering real-AI NPC conversations (works for both guests and signed-in players; chat input stays hidden until ready), **Hands-Free Streaming Voice Cast (`🎤 Voice Cast`)** with fast **English / 粵語 / 中文** keyword matching + Gemma 4 JSON tool calling, and **3 ported procedural VFX + 10 new AWS × 動漫 Cloud Arts** (zero textures, zero GLBs — keeping total downloadable game assets around **`~14 MB`**, with all 3D models combined at **`~5.2 MB`**).
- **100% Native Python 3.14 Backend & Durable Stateful Grader ([`src/StatefulGrader`](src/StatefulGrader/README.md))**: Native Python platform REST APIs (`platform_api/app.py` for `/auth/me`, `/game-session`, `POST /Prod/awsaccount` JSON credential submission + `GET /Prod/awsaccount?action=status` live STS countdown, atomic `TransactWriteItems` `AwsAccountTable` & `VoiceWalletRewardRepository` writes, Passed/Failed Marks with `mark`/`full_marks`/`hint_used` and on-demand `TestResultBucket` presigned URL re-signing, ResetMarks) paired with the **Python 3.14 Durable Stateful WebSocket Grader** (`context.wait()` for `$0` compute cost while polling CloudFormation with owner-token `WebSocketExecutionGuardTable` lease renewal, check-only complexity `marks` (`beginner=20`, `intermediate=40`, `advanced=60`), two-tier **Challenge Mode (`challenge.md`, 100% marks)** vs. **Console-Only Detailed Guide (`instruction.md`, `-50%` marks)** with zero early guide leakage, fast guard-bypassing `unlock_instruction` reconciled with `execute_phase`, and **permanent** `HINT_USED#<game>#<task_id>` persistence surviving Reset, Skip, AND `Reset All Marks`, per-task `game:task_id` deterministic session RNG seed, AST-driven archetype-aware cleanup running `test_06_cleanup.py` on empty-setup `create` tasks while keeping `<1s` async `DeleteStack` for `modify`/`debug` stacks, passed-check & failed-check S3 HTML report uploads, `challenge -> check` retry rewind, `NPC_VISITED` cooldown enforcement, `all_completed`/`total_tasks` completion metadata, server-authoritative **`+20 MP`** reward per passed mission, plus `+20 Max HP`, `+5 Power`, `+100 XP`, and full HP restore in-game).
- **Zero-New-Tab In-Game UX, Zero-Key Cross-Account Roles & Trilingual Oral Practice**: Native `<dialog>` top-layer modals for the unified **Account & AWS Connection** button (live status pill `Connect AWS` / `AWS: ≈3h 20m` / `AWS: Role ✓`, **Add Passkey** button, Lab Pack picker with `[AWS Academy]` / `[AWS Free Plan]` `targetEnvironment` tags, credit-card safety banner, 2-tab **AWS Academy (4h)** vs. zero-key **AWS Free Plan (Role)** setup with 1-click CloudFormation + 12-digit Account ID ARN preview, and Connected Summary Card), **Settings** (`#settings-dialog` grouping SFX and `55%` default BGM toggles/volume sliders, voice language, graphics quality, and camera view, keeping **`Sound: On/Off`**, the single **`EN` / `繁` / `简`** language selector, and **`Combat Guide`** clear on the top bar), **My Marks** (accessible **AWS Labs** active-pack tab showing `10 / 20` + `Guide (-50%)` badges, fresh **View Report** links, and automatic resolved-failure suppression + **Voice Scores** tab with zero double scrolling), **Challenge Mode · 100% Marks** task briefs with confirm-guarded **Unlock Detailed Guide (-50% Marks)** and `Challenge | Detailed Guide` tabs, strict `G` proximity (`12` units for guides, `7.5` units facing AWS signs, using Quest Card **Mission details** to reopen active tasks from anywhere), live **`SETTING UP...` / `CLEANING UP...` / `GRADING...`** top-center WebSocket progress banners stacked cleanly above Cloud Art titles and Co-op toasts with **elapsed vs. expected wait times** (`12s / ~35s` → `42s (est. ~35s)` overtime) plus compact `Est. wait: Setup · Check · Cleanup` summaries on the Task Modal & Quest Card, strict NPC busy lockout and disabled `G Get task` button states, clear **`Open Task` / `View Report`** action labels, safe separated Reset/Skip footer controls guarded by native `<dialog id="confirm-dialog">` (with typed `RESET` confirmation for Reset All Marks), and cross-origin sandboxed **`#report-dialog`** viewing of interactive S3 `pytest-html` reports inside the game (`sw.js`). Includes read-only browser speech recognition (`en-US`, `zh-HK`, `zh-CN`) with **Ephemeral Mobile QR-Code Handoff**, graded by **Zero-Trust Referee Lambda + Amazon Bedrock AgentCore Runtime** (`Amazon Nova 2 Lite`), backed by the **Strands JS Question Generator** (`src/VoiceAgent`, `src/VoicePractice`, default `--model-profile=ergo` on `global.amazon.ergo-1.0` at `$0.303/Q` with strict fail-fast live AWS Price List API pricing) and sibling **Strands Python AWS Game Rule Builder** (`aws-game-rule-builder`, `global.amazon.ergo-1.0` at `$0.272/task`).

## Gameplay Showcase & Key Guides

- **Flagship V2 Walkthrough (YouTube — New)**: [The Legend of AWS Warrior V2: Open-Source 3D AWS RPG (Live Labs, Bedrock Q&A & Voice Cast)](https://youtu.be/a_T3fhCvqWM)
- **Live Split-Screen 3D Co-op Multiplayer Demo (YouTube — New)**: [150-Player 3D Co-op Multiplayer on AWS Lambda MicroVMs (4-Player Teams & Synced Cloud Arts)](https://youtu.be/ehqubupAwFA)
- **All 28 Cloud Arts Showcase Video (YouTube)**: [The Legend of AWS Warrior V2 — All 28 Anime × AWS Cloud Arts Showcase](https://youtu.be/LibWCGtP6Nk)
- **Hands-On AWS Lab & Auto-Grading Demo (YouTube)**: [THE LEGEND OF AWS Warrior — Hands-On AWS Lab & Auto-Grading Demo](https://youtu.be/WotO9UelefM)
- **Cloud Arts Showcase Video**: [All 19 Cloud Arts & Ultimates Showcase (`MP4`)](docs/videos/THE%20LEGEND%20OF%20AWS%20Warrior%20-%20All%2019%20Cloud%20Arts%20%26%20Ultimates%20Showcase.mp4) &middot; [Individual Cloud Art Videos (`docs/videos/`)](docs/videos/)
- **Documentation**: [Player Guide (`PLAYER_GUIDE.md`)](PLAYER_GUIDE.md) &middot; [Teacher Admin Guide (`docs/TEACHER_ADMIN_GUIDE.md`)](docs/TEACHER_ADMIN_GUIDE.md) &middot; [Stateful Python Grader (`src/StatefulGrader/README.md`)](src/StatefulGrader/README.md) &middot; [Co-op Multiplayer Architecture & Cost (`docs/COOP_MULTIPLAYER_ARCHITECTURE_AND_COST.md`)](docs/COOP_MULTIPLAYER_ARCHITECTURE_AND_COST.md) &middot; [Question Generator Architecture (`docs/QUESTION_GENERATOR_AGENT.md`)](docs/QUESTION_GENERATOR_AGENT.md) &middot; [Voice Backend Operations (`src/VoicePractice/OPERATIONS.md`)](src/VoicePractice/OPERATIONS.md) &middot; [Central Config (`CONFIG.md`)](CONFIG.md) &middot; [AWS Academy Constraints & Migration (`docs/AWS_ACADEMY_CONSTRAINTS_AND_MIGRATION.md`)](docs/AWS_ACADEMY_CONSTRAINTS_AND_MIGRATION.md)

### Playable Heroes & Hero-Aware Super Magic Showcase

| `🔪 我的刀盾` (Default) | `🐕 柴犬` (CC0 Quaternius) | `🐺 哈士奇` (CC0 Quaternius) |
| :---: | :---: | :---: |
| ![我的刀盾 hero wielding Chef's Knife and Heater Shield](docs/images/hero_daodun.jpg) | ![3D Shiba Inu hero with Sword and Shield](docs/images/hero_shiba.jpg) | ![Husky hero with Sword and Shield](docs/images/hero_husky.jpg) |
| **`🦊 靈狐` (CC0 Quaternius)** | **`🤖 機甲` (CC0 Quaternius)** | **`🛡️ 騎士` (Cloud Knight)** |
| ![Fox hero with Sword and Shield](docs/images/hero_fox.jpg) | ![Cloud Robot Mecha hero with Sword and Shield](docs/images/hero_robot.jpg) | ![Cloud Knight hero with Sword and Shield](docs/images/hero_knight.jpg) |
| **`全域部署` (4× `6×` Avatars)** | **`地鳴・超大規模踏境` (`我的刀盾` 7.5×)** | **`地鳴・超大規模踏境` (`3D 柴犬` 7.5×)** |
| ![Global Deployment 6x Purple Cloud Avatars of 我的刀盾](docs/images/hero_daodun_avatar.jpg) | ![Hyperscale Rumbling 7.5x Colossal Titans of 我的刀盾](docs/images/hero_daodun_rumbling.jpg) | ![Hyperscale Rumbling 7.5x Colossal Titans of 3D Shiba Inu](docs/images/hero_shiba_rumbling.jpg) |

### Live Game UX, Standalone Portal & Teacher Admin Views

| All 28 Cloud Arts Showcase | `Dedicated Fiber Beam` (`68u` NEW) | `Hyperscale Rumbling` (`ULTIMATE`) |
| :---: | :---: | :---: |
| ![All 28 Cloud Arts Showcase Banner](docs/images/v89_all_28_cloud_arts_banner.jpg) | ![Direct Connect Dedicated Fiber Beam 68u with Ready (28) HUD](docs/images/v89_direct_connect_beam.jpg) | ![Hyperscale Rumbling 128u Colossal Titans Ultimate](docs/images/v89_hyperscale_rumbling.jpg) |

| Cloud Arts `Combos` & `我的刀盾` | Play Mode & Settings Modals | Zero-3D `/tasks.html` Portal | Teacher Admin (`/admin.html`) |
| :---: | :---: | :---: | :---: |
| ![Cloud Arts Combos picker in Cloudlands Village](docs/images/part5_screen_07_cloud_arts_picker.jpg) | ![Play Mode Solo vs Co-op dialog](docs/images/part9_screen_01_play_mode_dialog.jpg) | ![Standalone /tasks.html web portal](docs/images/part5_screen_08_standalone_portal.jpg) | ![Teacher Admin Gradebook and Academic Integrity Triage with Email Masking ON](docs/images/part10_admin_03_gradebook_integrity.jpg) |

## Tech Blog

- **12-Part Technical Blog Series ([`docs/blog/README.md`](docs/blog/README.md)) — All 12 Parts Live on AWS Builder Center**:
  1. [**Part 1 — The Game**](docs/blog/PART1_THE_GAME.md) *(Published on [AWS Builder Center](https://builder.aws.com/content/3LS44Q4LyiYOfUK1aatHL43DMUC))*: *Gamifying Cloud Architecture, Oral Interview Prep & 28 Anime × AWS Cloud Arts in a 3D Action RPG*
  2. [**Part 2 — The AWS Design**](docs/blog/PART2_AWS_DESIGN.md) *(Published on [AWS Builder Center](https://builder.aws.com/content/3LSIrGdoptFKZ6lJxQv2Vj4lwat))*: *Zero-Trust Serverless Referee, Amazon Bedrock AgentCore Runtime & Single-Table DynamoDB Architecture*
  3. [**Part 3 — Gen Question**](docs/blog/PART3_GEN_QUESTION.md) *(Published on [AWS Builder Center](https://builder.aws.com/content/3LSP4dVRXYqj236nRRP5a47qTce/the-legend-of-aws-warrior-part-3-gen-question-autonomous-aws-question-bank-generation-with-loop-engineering-strands-multi-agent-graphs-harness-plugins-and-live-opentelemetry-tracing))*: *Autonomous AWS Question Bank Generation with Loop Engineering, Strands Multi-Agent Graphs, Harness Plugins & Live OpenTelemetry Tracing*
  4. [**Part 4 — Question Quality**](docs/blog/PART4_STRUCTURED_OUTPUT_AND_QUALITY.md) *(Published on [AWS Builder Center](https://builder.aws.com/content/3LSRqBuiRFZaivQuYlBBIAloBUc/the-legend-of-aws-warrior-part-4-question-quality-from-valid-json-to-better-drafts-with-strands-structured-output-and-source-backed-review))*: *From Valid JSON to Better Drafts with Strands Structured Output and Source-Backed Review*
  5. [**Part 5 — 3D RPG Labs**](docs/blog/PART5_AWS_MISSIONS_IN_THE_3D_RPG.md) *(Published on [AWS Builder Center](https://builder.aws.com/content/3NdXRpqU2d0OrNodoCtW80Rb1rj/the-legend-of-aws-warrior-part-5-3d-rpg-labs-playing-real-aws-labs-trilingual-ui-and-cc0-bgm))*: *Playing Real AWS Labs, Trilingual UI (`en`/`zh-HK`/`zh-CN`) & Per-Scene CC0 BGM*
  6. [**Part 6 — Durable Grader**](docs/blog/PART6_SERVERLESS_DURABLE_STATEFUL_GRADER.md) *(Published on [AWS Builder Center](https://builder.aws.com/content/3NchGsJJ6n1ku6g7NjY7A1CLOKd/the-legend-of-aws-warrior-part-6-durable-grader-python-314-stateful-grading-and-zero-key-iam-roles))*: *Python 3.14 Stateful Grading (`$0` Idle Wait), Zero-Key Cross-Account IAM Roles & `targetEnvironment` Guardrails*
  7. [**Part 7 — Co-op Multiplayer**](docs/blog/PART7_COOP_MULTIPLAYER_LAMBDA_MICROVMS.md) *(Published on [AWS Builder Center](https://builder.aws.com/content/3NdYVeIuVRJdsz3qsRUYeNDymhO/the-legend-of-aws-warrior-part-7-co-op-multiplayer-150-player-3d-rooms-on-aws-lambda-microvms))*: *150-Player 3D Rooms on AWS Lambda MicroVMs (`HTTP_INGRESS`), Spatial AOI, Bedrock Guardrail Moderation & Monthly FinOps*
  8. [**Part 8 — Auth & Admin**](docs/blog/PART8_ZERO_PII_AUTH_PASSKEYS_AND_TEACHER_ADMIN.md) *(Published on [AWS Builder Center](https://builder.aws.com/content/3NdZGLAs7cQ8FWoIMu4pBPatnWY/the-legend-of-aws-warrior-part-8-auth-and-admin-zero-pii-cognito-passkeys-ses-otp-and-admin-portal))*: *Zero-PII Cognito Passkeys, Optional SES Alias OTP, 6-Tab Teacher Admin Portal, 7-Sheet `.xlsx` & Auditable Unbinding*
  9. [**Part 9 — Gen Missions**](docs/blog/PART9_AWS_GAME_RULE_GENERATION.md) *(Published on [AWS Builder Center](https://builder.aws.com/content/3NdZievHY5FQjCcmxFgti4oJNhE/the-legend-of-aws-warrior-part-9-gen-missions-autonomous-aws-mission-generation-and-3-mode-verification))*: *Autonomous AWS Mission Generation — Real Prompts, 13-File Stateful CFN Format & Dual-Account 3-Mode Verification*
  10. [**Part 10 — Loop Engineering**](docs/blog/PART10_LOOP_ENGINEERING_AND_ERGO_ECONOMICS.md) *(Published on [AWS Builder Center](https://builder.aws.com/content/3Ndl9xhE3jAFdcufGYeG3l4n21D/the-legend-of-aws-warrior-part-10-loop-engineering-4-loop-architecture-and-amazon-ergo-10-818percent-cost))*: *4-Loop Architecture & Amazon Ergo 1.0 (`-81.8%` Cost to `$0.272/task`, `90.7%` Cache Hit, `75%` Zero-Shot)*
  11. [**Part 11 — Cost & Voice QA**](docs/blog/PART11_FAILFAST_COST_ENGINEERING_AND_VOICE_QA_ERGO.md) *(Published on [AWS Builder Center](https://builder.aws.com/content/3NdlaF0faoCY36ReyHF8Kyptb6e/the-legend-of-aws-warrior-part-11-cost-and-voice-qa-fail-fast-aws-pricing-and-ergo-10-voice-qanda))*: *Fail-Fast Live AWS Pricing, 60-Day Cost Reconciliation, Anti-Doc-Recitation & Ergo 1.0 Voice Q&A (`12/12` at `$0.303/Q`)*
  12. [**Part 12 — Local WebAI**](docs/blog/PART12_VOICE_CAST_AND_LOCAL_WEBAI_GEMMA4.md) *(Published on [AWS Builder Center](https://builder.aws.com/content/3NoHRzPV6iw24sYvP9P4l30KgBt/the-legend-of-aws-warrior-part-12-local-webai-hands-free-voice-cast-and-live-npc-chat-with-on-device-gemma-4-webgpu))*: *Hands-Free Voice Cast & Live NPC Chat with On-Device Gemma 4 E2B WebGPU (`@litert-lm/core` + OPFS), 6 Live Debug Stories & `$0.00/token` Local Inference*
- **V1 Background Articles**:
  - [AWS Public Sector Blog — *Gamifying Lab Tutorials: Automated Marking System “The Legend of AWS Warrior”*](https://aws.amazon.com/blogs/publicsector/gamifying-lab-tutorials-automated-marking-system-the-legend-of-aws-warrior/)
  - [AWS Community — *The Legend of AWS Warrior: A Free Opensource 3D RPG Adventure Game with Generative AI for learning AWS*](https://community.aws/content/2ftYEIAT0IlnPwAhvKhlD4PL52h/behind-the-scene-of-the-legend-of-aws-warrior)

## Related Repositories

| Repository | Visibility | Role |
| --- | --- | --- |
| [`The-Legend-of-AWS-Warrior`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior) | Public | *(this repo)* Self-hosted 3D Action RPG frontend (`web-game/`) + vanilla standalone portal pages (`marks.html`, `tasks.html`, `voice-marks.html`), Python 3.14 Platform APIs, Durable Stateful Grader & Co-op Control Plane (`src/StatefulGrader`), ARM64 Node.js 22 MicroVM Co-op Room Server (`src/MultiplayerServer`), Strands JS Voice Agent & Question Generator (`src/VoiceAgent`, `src/VoicePractice`), and CDK deployment |
| [`aws-game-rule-builder`](https://github.com/wongcyrus/aws-game-rule-builder) | Public | Strands Python multi-agent rule builder generating and dual-account verifying 12-file stateful CFN challenges with OTLP tracing, Price List costing, and cross-run `TaskLessonsMemory` |
| [`aws-game-rule-sample`](https://github.com/wongcyrus/aws-game-rule-sample) | Public | Public 12-file stateful Python sample challenge pack (`conftest.py`, `helper/aws_cfn_helper.py`, `static_tests/`, `tests/sample/`), bundled into `sources/sample.zip` at CDK build time |
| `aws-game-rule-private` | Private | Generated private assignment packs (`tests/game01/`), `task_ideas_memory.json`, `task_lessons.json`, and runtime telemetry uploaded separately via `src/StatefulGrader/scripts/upload_game_source.py` |
| [`aws-warrior-voice-questions-private`](https://github.com/wongcyrus/aws-warrior-voice-questions-private) | Private | Consolidated Voice Q&A bank backup (`306` questions = `302` approved + `4` drafts across `302` AWS services), `281` gzipped Strands execution traces, and `scripts/backup_from_dynamodb.py` |
| [`aws-zero-pii-alias-inbox`](https://github.com/wongcyrus/aws-zero-pii-alias-inbox) | Public | Companion closed-loop Zero-PII Amazon SES five-word alias inbox ([Part 1 Blog](https://builder.aws.com/content/3NbdRyXs427ycP4y83VCy8gIHRn/part-1-building-a-closed-loop-zero-pii-alias-inbox-on-amazon-ses-and-aws-serverless), [Part 2 AI Concierge](https://builder.aws.com/content/3NbeMiR217mH5T3xqGS5NgfcIDL/part-2-hands-on-with-amazon-ergo-10-building-a-zero-pii-ai-email-concierge-on-amazon-ses-and-strands-agents)) enabling passwordless Cognito `EMAIL_OTP` delivery with 15-minute expiry and zero real student emails stored in AWS Warrior |

## Architecture

The application is deployed with **AWS CDK** (`cdk/`), defaulting to the
`AwsWarrior` stack (`AwsWarriorExam` for `-c mode=exam`) in `us-east-1`. Solid arrows
below show requests and data access; dashed arrows show optional paths or supporting configuration.

```mermaid
flowchart TB
    PC["PC browser<br/>Three.js V2 RPG at /, in-game Keys/Marks/Reports & Voice"]
    Phone["Phone browser<br/>Optional voice input"]
    CDN["CloudFront<br/>/ -> game-v2.html (or tasks.html in exam mode)<br/>/Prod/* & /ws uncached"]
    Web["Private S3 bucket<br/>Self-hosted Three.js, SW cache, icons & 3D assets"]
    API["API Gateway /Prod/*<br/>PC: Cognito JWT Authorizer<br/>Phone: ephemeral QR capability validated by Lambda"]

    PC -->|Load frontend| CDN
    Phone -->|Load frontend| CDN
    CDN -->|Origin Access Control| Web
    PC -.->|Short-lived QR transfer| Phone
    PC -->|HTTPS API / recognised speech| API
    Phone -->|Recognised speech text| API
    PC -->|WebSocket /ws| WS["API Gateway WebSocket<br/>Python stateful grader"]

    subgraph Stateful["Python 3.14 Native Platform & Durable Stateful Grader"]
        PlatformApi["Python 3.14 Platform API Lambdas<br/>AuthSession (/auth/me, /game-session), AwsAccount (live STS), Marks, ResetMarks"]
        WsHandler["Python Lambda<br/>WebSocket router (RS256 JWKS verify) & throttle guard"]
        CmdFn["Durable Python Lambda<br/>Multi-phase setup/check/cleanup runner (pytest)"]
        CfgFn["Python Lambda<br/>/grader-options"]
        Student["Student AWS Account B<br/>Resources validated by Pytest"]
        CoreDB["DynamoDB<br/>AwsAccountTable, PassedTestTable, FailedTestTable"]
        StatefulDB["DynamoDB<br/>GraderConfigTable, TaskStateTable, GameSourceTable"]
        RuleBucket["Private S3 GameSourceBucket<br/>sample.zip (CDK asset) + private packs"]
        Reports["S3<br/>pytest HTML reports"]
        API --> PlatformApi
        PlatformApi --> CoreDB
        PlatformApi --> Student
        WS --> WsHandler
        WsHandler --> StatefulDB
        WsHandler -->|Async durable invoke| CmdFn
        CmdFn --> RuleBucket
        CmdFn --> StatefulDB
        CmdFn --> CoreDB
        CmdFn --> Reports
        CmdFn --> Student
        API --> CfgFn
        CfgFn --> StatefulDB
    end

    Identity["Amazon Cognito User Pool (Essentials Tier)<br/>Managed Login v2, Passkeys (WebAuthn), teachers/students groups<br/>Admin-provisioned only (zero self-signup; optional Amazon SES EMAIL_OTP)"]
    PC -.->|OAuth 2.0 PKCE S256 + Passkey| Identity
    API --> Identity
    WsHandler --> Identity

    subgraph VoiceAndSaves["Voice grading, MP and V2 checkpoint saves"]
        Voice["Node.js 22 Lambda<br/>Voice sessions, wallet, casts and game saves"]
        Worker["Same Lambda, asynchronous invocation<br/>Grading worker"]
        Agent["Amazon Bedrock AgentCore Runtime"]
        Model["Amazon Bedrock Nova 2 Lite (us.amazon.nova-2-lite-v1:0)<br/>Read-aloud and Q&A transcript grading"]
        VoiceDB["DynamoDB VoicePracticeTable<br/>Approved question bank, sessions, attempts, grades<br/>Activity progress, MP wallets, casts, game saves"]
        Failure["SQS<br/>Failed async invocation destination"]
        Config["Bundled JSON configuration<br/>activities.json, languages.json, game-save.json"]
        API --> Voice
        Voice --> Identity
        Voice -->|Read-only passed-test verification| CoreDB
        Voice --> VoiceDB
        Voice -->|Enqueue grading| Worker
        Worker --> Agent
        Agent --> Model
        Worker -->|Validated grades and atomic MP rewards| VoiceDB
        CmdFn -->|Authoritative +20 MP on passed mission| VoiceDB
        Worker -.->|Failed invocation| Failure
        Config -.-> Voice
    end

    subgraph CoopMultiplayer["Optional Co-op Multiplayer (AWS Lambda MicroVMs)"]
        MpControl["Python 3.14 Lambda<br/>MultiplayerControlFunction (/mp/join, /mp/status)<br/>Per-Key Name Cache & 3-Layer Blocklist"]
        MpGuardrail["Amazon Bedrock Guardrail<br/>ApplyGuardrail (immutable v1, changed names only)"]
        MpDB["DynamoDB MultiplayerRoomTable<br/>__config__, __profile__#*, roomId -> microvmId"]
        MpVM["AWS Lambda MicroVM (ARM64 Node.js 22)<br/>Spatial AOI & Compact Snapshots, max 150/room, zero DB/S3 IAM"]
        API -.->|1 req per session| MpControl
        MpControl --> Identity
        MpControl --> MpDB
        MpControl -.-> MpGuardrail
        MpControl -.->|Run / Resume / AuthToken| MpVM
    end
    PC -.->|Direct TLS wss:// via HTTP_INGRESS| MpVM

    subgraph TeacherAdminPortal["Teacher Admin Portal (/admin.html)"]
        AdminApi["TeacherAdminApi (/Admin/*)<br/>Cognito Authorizer + 20/40 req/s throttle + Binary .xlsx"]
        AdminFn["Python 3.14 Lambda<br/>TeacherAdminFunction<br/>Cognito teachers-group RBAC, Bulk Provisioning, 7-Sheet .xlsx & 7 Cheating Detectors"]
        AdminAudit["DynamoDB AdminAuditTable<br/>365-Day Audit TTL (zero passwords logged)"]
        CDN -.->|Admin/* no-cache| AdminApi
        AdminApi --> AdminFn
        AdminFn --> AdminAudit
        AdminFn -->|Read-only + reset governance| CoreDB
        AdminFn -->|AdminCreateUser SUPPRESS & Reset Password| Identity
        AdminFn -.->|Kill-switch & blocklist| MpDB
        AdminFn -.->|302-service Q&A curation| VoiceDB
    end

    Logs["CloudWatch logs<br/>Default encryption"]
    PlatformApi -.-> Logs
    Voice -.-> Logs
    Worker -.-> Logs
    Agent -.-> Logs
    WsHandler -.-> Logs
    CmdFn -.-> Logs
```

Browser speech recognition runs on the PC or phone and may use the browser
provider's speech service. The application backend receives text, not audio;
there is no active recording upload or Amazon Transcribe path. The retained
legacy audio bucket is not used by this flow.

AWS assessment marks, voice grades/MP and cosmetic game progress are separate.
Cloud-art casts reserve server MP before their combat effects run locally.
Checkpoint saves use conditional revisions and an
account-scoped local recovery cache; saved mission claims are checked against
passed AWS tests. The marks page loads server results and filters them locally.

Reading configuration covers 302 services and 308 activities. Q&A additionally
supports many database-backed questions per service, available after explicit
batch publication. `question-bank.mjs publish` imports ready questions directly;
`export` downloads the private bank for editing. No draft-review step is required.
The supplied bank contains 12 questions in English, Cantonese and Simplified
Mandarin across six services.
Q&A earns 10/20/30 MP for scores of 60/75/90, once per question, sharing the
existing 100 MP wallet cap. Reading remains at 5/10/15 MP.
Bundled reading configuration changes require deployment; approved question-bank
updates do not. Voice and checkpoint routes share the
optional voice backend. See [backend operations](src/VoicePractice/OPERATIONS.md)
for contracts, persistence and rollout details. The current deployment has no
CloudTrail trail configured for durable audit retention.

## Managing Q&A questions

Q&A is deployed with 12 English/Cantonese/Mandarin questions across S3, EC2, IAM, VPC,
Lambda and DynamoDB. Each service can have many questions. Publish new questions
directly to the database; no draft-review step or application redeployment is
required for existing services and configured languages.

Run from the repository root with authorised AWS operator credentials:

```sh
export AWS_REGION=us-east-1
export VOICE_TABLE="$(aws cloudformation describe-stack-resource \
  --stack-name CloudProjectMarkerCdk --logical-resource-id VoicePracticeTable \
  --query 'StackResourceDetail.PhysicalResourceId' --output text --no-cli-pager)"

# Export all questions, or add a service ID (for example s3) after the filename.
node src/VoicePractice/question-bank.mjs export questions-export.json

# Edit the file, then validate and publish only new or changed questions.
node src/VoicePractice/question-bank.mjs validate questions-export.json
node src/VoicePractice/question-bank.mjs publish questions-export.json

# Or autonomously generate & calibrate new questions (or refresh existing ones)
# using the 4-agent AWS Strands Graph + Harness pipeline (Nova Web Grounding + AWS Knowledge MCP):
node src/VoicePractice/question-bank.mjs generate generated-questions.json rds,cloudfront,ecs --count=2
node src/VoicePractice/question-bank.mjs refresh refreshed-questions.json s3,ec2

# Run single-service generation with live Strands OpenTelemetry tracing (Jaeger v2 on http://localhost:16686, /api/v3/services) and US$50 budget cap:
OTEL_TRACES_EXPORTER=otlp OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 \
  node src/VoicePractice/question-bank.mjs generate /tmp/s3-single-question.json s3 \
  --count=1 --no-publish --force --max-cost-usd=50 --otel --trace-console --trace-json=/tmp/s3-single-trace.json
```

For the full multi-agent Loop Engineering architecture, `@strands-agents/harness` (`createHarness`, `GoalLoop`, `ContextOffloader`) plugins, multi-layer turn limits, US`$50` cost guardrail, and live Jaeger v2 OpenTelemetry tracing guide, see [**`docs/QUESTION_GENERATOR_AGENT.md`**](docs/QUESTION_GENERATOR_AGENT.md) and [**Part 11 — Fail-Fast Cost Engineering & Voice Q&A on Amazon Ergo 1.0**](docs/blog/PART11_FAILFAST_COST_ENGINEERING_AND_VOICE_QA_ERGO.md).

For **new questions**, use a unique ID, `status:"approved"`, `version:1` and
`expectedRevision:null`. For **existing questions**, keep the exported ID and
`expectedRevision`, increment `version`, and remove unchanged rows from the
publication file. Updating wording or translations does not award MP again.

Each publication supports 1-100 questions in an all-or-nothing transaction.
Exports contain **private answer rubrics**: do not publish them to the website
or commit ad-hoc exports. The export command refuses to overwrite an existing
file. Reopen the game's voice dialog after publication to refresh availability.

See [question-bank operations](src/VoicePractice/OPERATIONS.md#batch-publishing-and-exporting-questions)
for the content fields, service-specific exports, retirement and conflict handling.


## Environments and Deployment

This repository deploys with **AWS CDK** (`cdk/`) supporting:
1. **Production (`AwsWarrior`, default)**: Serves AWS Warrior V2 (`game-v2.html` packaged as `index.html`) directly at `/` with self-hosted Three.js, offline Service Worker caching, and Python 3.14 Stateful WebSocket grading (`src/StatefulGrader`).
2. **Exam Mode (`AwsWarriorExam`, `-c mode=exam`)**: Serves lightweight vanilla `tasks.html` at `/` (and `/playground`, `/marks`) without 3D game assets.
3. **Custom & Development Stacks (`-c stackName=...`)**: Deploy isolated stacks (for example `-c stackName=AwsWarriorDev`) with optional `-c voice=true`, `-c deploySample=true|false`, and `-c enableFaultInjection=true|false`.

For central configuration details, see [**`CONFIG.md`**](CONFIG.md).

### Deploying with AWS CDK

The `cdk/` app provisions the Python 3.14 platform & durable grader backend, optional voice runtime, private website bucket, and CloudFront distribution in **one `cdk deploy`**. CDK publishes content-addressed Lambda, AgentCore, and website assets automatically; no manual artifact bucket upload or multi-phase deployment is needed. CloudFront forwards `/Prod/*` and `/ws` with caching disabled, while `/` serves `game-v2.html` directly (or `tasks.html` under `--exam`) alongside `/marks` (`marks.html`) and `/playground` / `/tasks` (`tasks.html`).

Prerequisites: Node.js 22+, Python 3.14+ (or matching virtual environment on `PATH`), and AWS CLI credentials authorised to deploy CDK/CloudFormation resources. Voice additionally requires AgentCore availability and access to the configured Nova model/inference profile in the target region. Docker is not required.

```bash
cd cdk
npm ci
export AWS_REGION=us-east-1

# Once per target account/region (shared CDK bootstrap):
npx cdk bootstrap "aws://$(aws sts get-caller-identity --query Account --output text)/$AWS_REGION"

# Production, including voice practice, Co-op multiplayer, checkpoint saves, and bundled Sample Pack:
npm run build -- --voice --multiplayer --sample-dir=/path/to/aws-game-rule-sample
npm run synth -- -c voice=true -c multiplayer=true --quiet
npm run diff -- -c voice=true -c multiplayer=true
npm run deploy -- -c voice=true -c multiplayer=true -c mpMaxActiveMicrovms=2
# Optional: enable passwordless Email OTP via a verified same-account Amazon SES domain
# (only for cohorts using real deliverable student email addresses):
# npm run deploy -- -c voice=true -c multiplayer=true -c mpMaxActiveMicrovms=2 \
#   -c emailOtp=true -c sesDomain=example.org -c sesFromEmail=noreply@example.org -c sesFromName="AWS Warrior"
```

Open the `WebsiteUrl` output (or `TeacherAdminUrl` at `/admin.html`). No `SecretHash` or `AdminPassword` parameters are required: authentication is managed by **Amazon Cognito User Pools** (`AllowAdminCreateUserOnly: true`, `AccountRecovery: admin_only`, Passkeys `WEB_AUTHN` + `PASSWORD`). Bootstrap your first instructor account via the AWS CLI (`aws cognito-idp admin-create-user --message-action SUPPRESS` + `admin-add-user-to-group --group-name teachers`; see [`docs/TEACHER_ADMIN_GUIDE.md`](docs/TEACHER_ADMIN_GUIDE.md#1-deployment-first-teacher-bootstrap--security-guarantees)), then sign into `/admin.html` to bulk-provision synthetic student accounts and download one-time credentials CSVs.

- **Production without voice**: omit both `--voice` and `-c voice=true`.
- **Optional Co-op Multiplayer (`Lambda MicroVMs`) & Standalone Fallback**: build with `--multiplayer` and deploy with `-c multiplayer=true` to enable shared world presence, 3D Cloud Arts, equipped weapons/shields with guard-raise poses, non-overlapping spawn rings, collaborative monster/boss hunts, single-active-session enforcement per Cognito account (`POST /Prod/game-session`, `409`/`4409`), and Option C display-name XSS moderation (`src/MultiplayerServer`, `MultiplayerControlFunction`, `MultiplayerRoomTable`, default 1 shared room `cloudlands`, `~$0.08/mo` idle, `~$1.11/mo` @ `1024 MiB` or `~$0.60/mo` @ `-c mpMinMemoryMiB=512` for a weekly 4h/wk class, `~$10.29/mo` or `~$5.24/mo` for a daily 8h light lab; `$0.063/hr` or `$0.032/hr` active, `$0` compute when idle-suspended). Optional governance flags: `-c mpNameGuardrail=true|false` (CDK `AWS::Bedrock::Guardrail` + pinned immutable `GuardrailVersion`), `-c mpNameBlocklist="term1,exact:term2"`, `-c mpNameMaxChangesPerDay=5`, `-c mpAllowedRooms=...`, `-c mpMaxActiveMicrovms=...`, `-c mpActiveHours=...`, and `-c 'mpShutdownCron=cron(...)'`. Every deployment preserves full standalone assignment safety via `?solo=1`, `/tasks.html`, a 3-error automatic client Safe Solo circuit breaker, and a ~2s instructor CLI (`src/StatefulGrader/scripts/manage_multiplayer.py disable|enable|status|sweep|blocklist|reset-name --stack <StackName>`). See [**`docs/COOP_MULTIPLAYER_ARCHITECTURE_AND_COST.md`**](docs/COOP_MULTIPLAYER_ARCHITECTURE_AND_COST.md) and [**Part 7 Blog**](docs/blog/PART7_COOP_MULTIPLAYER_LAMBDA_MICROVMS.md).
- **Exam mode**: build with `npm run build -- --exam` and pass `-c mode=exam`
  on synth/diff/deploy (add `--voice` / `-c voice=true` if voice is needed).
- **Stateful Python Grader & Sample Pack**: `npm run build` and `cdk deploy` deploy the native Python 3.14 platform APIs (`platform_api/app.py`) and durable stateful WebSocket grader (`src/StatefulGrader`). By default, `npm run build` downloads `wongcyrus/aws-game-rule-sample` (override with `SAMPLE_RULES_REPO`, `SAMPLE_RULES_REF`, `SAMPLE_RULES_URL`, `GITHUB_TOKEN`, or `--sample-dir=/path`), packages `sources/sample.zip` (`prune: false`), and idempotently seeds initial DynamoDB records (using `attribute_not_exists`, so future deploys never overwrite admin toggles):
  - `GraderConfigTable`: `BACKEND#python` and `PYTHON_SOURCE#sample`
  - `GameSourceTable`: `sample` → `s3://<GameSourceBucket>/sources/sample.zip`
  - Omit the public sample pack on exam/private-only stacks with `--no-sample`
    and `-c deploySample=false` (`BACKEND#python` is still seeded).
  - Enable staging-only fault injection on a **non-production** stack with `-c enableFaultInjection=true` (defaults to `false`, stripping `inject_fault` at WebSocket ingress in production).
  - Upload private rule packs (or the admin-only `src/StatefulGrader/qa_chaos_pack` fault pack) with `src/StatefulGrader/scripts/upload_game_source.py`
    and toggle packs, time windows, or email allowlists via
    `src/StatefulGrader/scripts/manage_grader_config.py`, `POST /Prod/admin/grader-config`,
    or the DynamoDB console.
- **Custom stack name**: pass `-c stackName=MyNewCdkStack`.

The build manifest rejects mismatched build/deployment modes. Reuse the same
context options for every operation. The CDK app stages generated frontend
constants under `cdk/.build/` and does not rewrite `.env` files or tracked
frontend constants. CDK retains student tables, test reports, and voice audio
on deletion; the website bucket is emptied and deleted automatically.

All resources are defined natively in `cdk/lib/warrior-stack.ts` (`cdk/lib/warrior-resources.ts` is retained as reference metadata). Validate infrastructure changes with `npm run check && npm test`.

### Fast Frontend-Only Deploy (~25–40s)

When editing only `web-game/` frontend code, shaders, locales, or styles (no CDK, Lambda, API Gateway, or backend changes), use the reusable fast frontend deploy CLI [`cdk/scripts/fast-deploy-frontend.mjs`](cdk/scripts/fast-deploy-frontend.mjs) instead of a full ~3-minute `cdk deploy`:

```bash
# Default: run web-game unit tests, sync web-game/v2 + root HTML/sw.js (incl. generated index.html),
# invalidate CloudFront, wait for completion, and verify live version tags (~25-40s):
cd cdk && npm run deploy:fast

# Target a specific stack/region:
node cdk/scripts/fast-deploy-frontend.mjs --stack=AwsWarriorDev --region=us-east-1

# Ultra-fast surgical upload of specific files (still refreshes game-v2.html, generated index.html & sw.js):
node cdk/scripts/fast-deploy-frontend.mjs --files=v2/magic-effects.js,v2/anime-magic-vfx.js

# Also sync static web-game/resources/ (models/audio; skipped by default for speed):
node cdk/scripts/fast-deploy-frontend.mjs --all-assets

# Dry-run preview or skip local unit test gate:
node cdk/scripts/fast-deploy-frontend.mjs --dry-run
node cdk/scripts/fast-deploy-frontend.mjs --skip-tests --no-wait
```

**Built-in safety guardrails:**
- Auto-discovers `WebAppS3BucketName`, `CloudFrontDistributionId`, and `WebsiteUrl` directly from CloudFormation stack outputs.
- **Never** modifies or deletes CDK-generated runtime config (`src/auth-config.js`, `src/constant.js`) and never passes `aws s3 sync --delete` or `--size-only` (ensuring identical-byte-length cache-bust bumps always upload).
- Automatically regenerates production `index.html` from `web-game/game-v2.html` using the identical SPA route bootstrap as `cdk/scripts/build.mjs`, keeping `/` and `/game-v2.html` strictly in sync.
- Refuses to upload full V2 assets to an `examMode = true` stack unless `--allow-exam` is passed.

### Stateful Python WebSocket Grader & Account Session Lifecycle

- **In-Game Cognito Sign-In, Passkeys, Optional SES Email OTP & Live AWS Connection**: When a student loads `/` without an active Cognito session, clicking **Sign In** launches **Cognito Managed Login v2** (OAuth 2.0 PKCE `S256`, password, WebAuthn Passkey, or optional Amazon SES `EMAIL_OTP`) and returns via `/auth-callback.html` with `sessionStorage` JWTs and automatic Refresh Token Rotation. Inside the unified **Account & AWS Connection** modal (`#key-dialog`), signed-in players can click **Add Passkey** (`/passkeys/add`), select their **Stateful Lab Pack** (tagged `[AWS Academy]` or `[AWS Free Plan]` via `pack.json` `targetEnvironment`), and connect either **AWS Academy (4h)** temporary credentials or a zero-key **AWS Free Plan (Role)** (`AwsWarriorGraderRole` via 1-click CloudFormation + per-student HMAC `ExternalId` + 12-digit Account ID preview, never expires) via `POST /Prod/awsaccount` JSON body (`GET /Prod/awsaccount` rejects credential query params with `400`). On startup, connection save, tab focus return, and periodically in play, the game queries `GET /Prod/awsaccount?action=status` to run a live STS verification: the unified top-bar **Account** button pill displays live status (`Connect AWS`, `AWS: ≈3h 40m`, `AWS: Role ✓`, or `Reconnect AWS`), and instructors can audit or unbind student AWS accounts with permanent bind/unbind history inside `/admin.html`.
- **Zero-Wait-Cost Durable CloudFormation & Deadlock-Free Recovery**: `setup` uses AWS Lambda Durable Execution `context.wait()` (adaptive `10s` → `20s` → `30s` polling, $0 Lambda compute billed while suspended, supporting up to ~50+ minute RDS/VPC stacks) with owner-token `WebSocketExecutionGuardTable` lease renewal, live CloudFormation event streaming over WebSocket, and automatic retry on transient CloudFormation `Throttling` errors. `cleanup`, `skip`, `reset`, and `reset-all` fire async `cfn.delete_stack()` (<1s) for `modify`/`debug` stacks (and AST-driven `run_cleanup()` executes `test_06_cleanup.py` with boto3 for empty-setup `create` tasks) without blocking marks or the next task, rotate stack suffixes (`-r2`, `-r3`) on reset to prevent `AlreadyExistsException`, preempt active locks immediately (`0s`), auto-heal `ROLLBACK_COMPLETE`/`ROLLBACK_FAILED` stacks, surface raw CloudFormation failure events + Console link for student debugging, upload passed and failed HTML pytest reports to `TestResultBucket` with on-demand presigned URL re-signing in `platform_api/app.py`, tolerate S3 report-upload errors gracefully, enforce zip-slip extraction safety, award server-authoritative **`+20 MP`** atomically via `TransactWriteItems` on passed missions (`VoiceWalletRewardRepository`, capped at 100 MP), preserve permanent `HINT_USED#<game>#<task_id>` records on **Reset Marks** (instructor-only clear via `scripts/clear_hint_used.py` or `/admin.html`), and expose **Reset task** / **Skip task** controls in both V2 and standalone Tasks (`tasks.html`). In AWS Warrior V2, active AWS work displays live **`SETTING UP...` / `CLEANING UP...` / `GRADING...`** top-center banners while locking NPC interactions and disabling `G Get task`, check failures automatically re-open the mission dialog with distinct **`Open Task` / `View Report`** actions (preserving `lastLogUrl` across reloads and suppressing resolved failures in **My Marks** once passed), and grading outcomes update `#mission-result-banner`, semantic quest card states (`GRADING...`, `PASSED ✓`, `NEEDS FIX ✕`), and a dedicated Mission Passed dialog (`MISSION PASSED · MARKS SAVED`).
- **Independent Toggles & Access Control**: Teachers can enable/disable `BACKEND#python` or any `PYTHON_SOURCE#<game>` pack independently (with optional UTC `startsAt`/`endsAt` windows and `allowedEmails` allowlists) via the `/admin.html` **Lab Packs** tab (`POST /Admin/grader-config` with Cognito `teachers` group RBAC), `src/StatefulGrader/scripts/manage_grader_config.py`, or the DynamoDB console (plus the live **37-mission** `game01` pack covering 8 AWS categories including pure VPC networking labs).
- **Built-in Sample Pack & Fail-Fast Metadata + Challenge Gate**: CDK downloads `wongcyrus/aws-game-rule-sample` as a GitHub zip at build time (featuring 3 tool-agnostic missions across all 3 archetypes: `001_sqs_queue_basic` create, `002_sqs_fix_visibility_timeout` modify, and `003_lambda_dynamodb_debug` debug with mandatory `challenge.md` briefs, Console-only 3-section `instruction.md` Detailed Guides, `marks: 20`, and measured per-phase `metadata.json` wait estimates), fail-fast validates every task's non-empty `challenge.md` and `metadata.json` via `validateRulePackMetadata` (`cdk/lib/warrior-stack.ts`) and `validate_pack_metadata` (`src/StatefulGrader/scripts/upload_game_source.py`), uploads `sources/sample.zip` (`prune: false`), and idempotently seeds `BACKEND#python`, `PYTHON_SOURCE#sample`, and `GameSourceTable[sample]`.
- **Intentional Failure Testing & Verification**: Ships an admin-only `src/StatefulGrader/qa_chaos_pack/` pack (real `ROLLBACK_COMPLETE`, failed-check HTML reports, real `DELETE_FAILED`, slow durable preemption, all with compliant `challenge.md` + `metadata.json`), a staging-only opt-in fault injector (`ENABLE_FAULT_INJECTION=false` in prod), **91 offline Python unit & durable-replay tests** (including Cross-Account `sts:AssumeRole`, tokenless `AKIA`, `targetEnvironment` guardrails, Teacher Admin AWS account unbinding + permanent `BOUND`/`UNBOUND` history, Cognito RS256 JWKS verification, Teacher Admin bulk synthetic provisioning & `reset_password`, `test_platform_api.py`, two-tier Challenge vs. Detailed Guide `unlock_instruction` & permanent `HINT_USED#` checks, Co-op `/mp/join` & `/mp/status` control-plane + Option C moderation/Guardrail/CLI checks, atomic `TransactWriteItems` writes, owner-token `ExecutionGuard` leases, on-demand S3 report re-signing, per-phase wait estimates, pack metadata/`challenge.md` validation, and `challenge -> check` retry rewind), **127 VoicePractice backend tests**, **10 MicroVM room server tests (`src/MultiplayerServer`)**, **512 web-game Node unit tests** (including `melee-vfx.test.mjs`, `domain-expansion.test.mjs`, `convergence-vfx.test.mjs`, `anime-magic-vfx.test.mjs`, `anime-combat-fx.test.mjs`, `i18n.test.mjs`, `auth.test.mjs` Passkey `/passkeys/add` flow, `bgm.test.mjs`, `account-portal.test.mjs`, `admin-page.test.mjs`, `heroes.test.mjs`, `multiplayer.test.mjs`), **17 CDK tests** (including optional Amazon SES `EMAIL_OTP`), `cfn-lint` on `account-b-role.cfn.yaml` (`0` errors), **4 headless Chrome browser E2E suites** (`cross-account-i18n-browser-integration.mjs` with 10 visual layout checkpoints, `multiplayer-browser-integration.mjs`, `stateful-browser-integration.mjs`, `voice-browser-integration.mjs`), and **live AWS Cognito + WebSocket + Lambda MicroVMs + Bedrock Guardrail E2E tests** (`test_live_ws_integration.py`, `test_live_multiplayer_integration.py`). See [**`src/StatefulGrader/README.md`**](src/StatefulGrader/README.md).

See [**`src/StatefulGrader/README.md`**](src/StatefulGrader/README.md) for WebSocket actions, `GraderConfigTable` schema, private pack upload commands, fault-injection testing, and the full 3-layer test suite.

### Switching Active Stack for Admin Scripts

Admin scripts in `admin/` read the active stack name from `.env.local` (or `.env`):
```bash
./switch-env.sh status    # Check current active target stack
./switch-env.sh prod      # Target CloudProjectMarkerCdk
./switch-env.sh exam      # Target CloudProjectMarkerCdkExam
./switch-env.sh stateful  # Target CloudProjectMarkerCdkStateful
```

### Stack Teardown

To delete a CDK stack while preserving retained student tables/reports, run
`npx cdk destroy` from `cdk/` with the same context options used to deploy it.

For a **complete wipe** of a non-production/disposable stack (removing all
dynamically generated API Gateway keys, emptying all S3 buckets including
versioned objects, deleting retained voice resources, and deleting CloudWatch
log groups), use `./teardown.sh`:

```bash
./teardown.sh exam       # Tear down CloudProjectMarkerCdkExam
./teardown.sh stateful   # Tear down CloudProjectMarkerCdkStateful
./teardown.sh MyStack    # Tear down a custom stack name
./teardown.sh prod       # Tear down CloudProjectMarkerCdk (requires typing stack name)
```

## Web Game

For a complete player-facing handbook covering controls, combat mechanics, Cloud Art synergies, Co-op Multiplayer, world regions, and the 16-monster bestiary, see [**`PLAYER_GUIDE.md`**](PLAYER_GUIDE.md) or click **`Combat Guide`** in the top navigation bar while playing.

In production deployments (`cdk/`), AWS Warrior V2 (`game-v2.html`) is packaged directly as `/` (`index.html`), while `/marks` (`marks.html`) and `/playground` / `/tasks` (`tasks.html`) remain available as lightweight standalone portal routes. Both game entrypoints share your Cognito session and backend marks; V2 stores its active quest state in `sessionStorage`.

Serve the game directory locally, then open the V2 entrypoint:

```
cd web-game
python3 -m http.server
```

Open `http://localhost:8000/game-v2.html` for V2 (or visit the deployed CloudFront root `/` directly). Use WASD to move and turn,
Shift to run, Space to attack, and G near a guide to get a task. Walk into a
glowing gate to travel automatically; T remains an optional nearby-gate shortcut.
Scroll over the world to zoom the camera; Shift + scroll switches weapons.
You can explore freely without signing in. Clicking **Sign In** launches Amazon Cognito Managed Login v2; once signed in, the unified **Account** button in the top bar shows your live AWS connection pill (`Connect AWS`, `AWS: ≈3h 20m`, `AWS: Role ✓`, or `Reconnect AWS`) and opens the **Account & AWS Connection** modal (**Add Passkey**, Lab Pack picker, **AWS Academy (4h)** tab, and zero-key **AWS Free Plan (Role)** tab).
Receive new tasks only by pressing G near one of the 22 guides across the seven realms with a golden marker; once you complete a guide's mission, its marker turns emerald and the quest card suggests an active golden guide elsewhere in the world.
Clicking characters or markers does not request tasks, and there is no task-fetch button.
V2 includes synthesized footsteps, distinct sword/axe/punch sounds, dodges,
monster warnings and attacks, spikes, travel gates, chests, healing, impacts,
monster deaths, and task/result sounds. Enemy cues fade with distance and are
rate-limited to avoid overlapping noise. Audio starts after the first key press, touch, or click. Master mute (`Sound: On/Off`) and the single UI language selector (`EN` / `繁` / `简`) stay on the top navigation bar, while **Sound effects** volume, per-scene **Background music** toggle & volume (`55%` default), **Voice language**, **Graphics Quality**, and **Camera View** are grouped inside the top-bar **Settings** modal; preferences persist in this browser.
Clicking **My Marks** opens an in-game tabbed dialog (**AWS Labs** scoped to your active Lab Pack + **Voice Scores** with local search and status filters), and all S3 HTML test reports open inside an in-game sandboxed viewer (`#report-dialog`) so students stay inside the game with zero extra tabs or double scrollbars.
Task instructions render with highlighted AWS resource copy chips (one-click Copy) and task-only font-size controls (`A−`, `100%`, `A+`, `Reset`).
Clicking `Learn more on AWS` in a Service Reader or `Kenney / CC0` in credits still opens external third-party pages in a new tab.
Click the weapon and shield icons to equip items, press `C` / `V` (or `Shift + scroll` over the game) to
cycle weapons and shields, or press keys `1` / `2` / `0` to select Sword / Axe / Unarmed and keys `3`–`7` to toggle the five Cloud Arts.
The equipped icons have an orange border. Hover an icon for its name; the weapon
summary shows damage, attack style and reach. The weapon bar scrolls horizontally
on small screens. Scrolling UI panels or an open dialog does not switch weapons.
You start with a round shield equipped. All 14 melee weapon models and five shield
styles load when selected. Daggers favour speed, hammers favour damage, and
spears and other long weapons have greater reach. Hold R to
stop frontal melee hits and cactus spikes; guarding slows movement and prevents
attacks. Your back remains exposed. Heavy Yeti and Warden blows deal half damage
through a block and break the guard for 1.5 seconds; release R before blocking again.
Pressing R within **0.25 seconds** before a frontal hit triggers a **Timed Perfect Parry**, which negates all damage (even from heavy boss blows) without breaking your guard, reflects ranged spikes back at the attacker for 2x damage, and staggers melee attackers for 2.5 seconds (+25% bonus damage taken).
Blocking lasts only while R is held; it is not a toggle.
Selecting No shield removes protection. Bows are not included; cloud arts provide
ranged and area attacks.
The bottom control bar holds interactive keyboard hints (which can also be clicked directly); the equipment panel only shows
blocking, guard-break and dodge status while active, plus nearby targets and world event alerts.
Sword attacks are fast; the axe hits harder but swings more slowly. Q dodges
backward, or toward a held movement key, with a short invulnerable window and a
cooldown. Dodges respect walls, water and actors. Enemy ground rings warn of
incoming attacks; damage numbers and hit flashes make impacts visible.
Passing a new AWS task repairs one of six village houses. Emerald, gold and
crystal weapon finishes unlock through task victories or optional exploration.
F opens a nearby hidden cache; follow the smuggler's trail west of the forest
watcher, explore the lake shore, or search north of the ruins. The optional
Crystal Warden waits northeast of the ruins and unlocks a crystal finish.
These rewards are cosmetic, never AWS marks; normal monsters remain available
for grading without opening caches or defeating the Warden. Signed-in V2 players
save their safe map checkpoint, equipment, spell selection and cosmetic adventure
progress in DynamoDB. Existing local adventure data is migrated on the first save;
mission claims are checked against the student's actual passed AWS tests.
Exploration cosmetics never grant marks or MP. Reset task marks invalidate saved
mission claims on the next server load; exploration cosmetics remain separate.
Guide characters walk around their home areas, pause when approached or spoken
to, and keep their golden markers and minimap positions as they move.
Defeated monsters return after a short delay at random walkable locations outside
the village and away from players and other actors. The existing monster pool is
reused so encounters continue without growing the population or accumulating bodies.
Three glowing gates at the outer road ends lead to Frostpeak Highlands, Sunspire
Desert, and the nine-room Forgotten Vault. Walk into a gate to enter. Gate travel
arrives at the matching doorway facing into the destination, without immediately
bouncing back. Each map has a return gate; **Return to village** uses the village's
safe spawn and also works after death.
Highlands mix slow, heavy-hitting Yetis with Highland Stags, Bamboo Guardians, Sunspire Wyverns, Whispering Treants, Cyclopes, and Ghosts; the desert adds
stationary Cacti (with aimed, dodgeable spikes) alongside Dune Raptors, Sunspire Vipers, Canyon Rexes, Sandstone Hornbacks, and Sunspire Wyverns; the vault adds Vault Bats, Vault Weavers, Archive Necromancers, and Spore Caps; IAM Citadel deploys Boneguards and Policy Enforcers with frontal damage reflection; Bedrock Foundry fields Inference Drones and Bedrock Automatons with long-range artillery locks; and Edge Archipelago hosts hovering Reef Sharks, CloudFront Rays, splitting Reef Slime-Toads, and the vortex-pulling Archipelago Kraken. Across all seven realms, 35 animated CC0 Quaternius & KayKit creature models and 4 distinct NPC Guide character models (`peasant_girl.fbx`, `KnightCharacter.glb`, `castle_guard_01.fbx`, and `RobotExpressive.glb`) bring the regions to life.
Each region also features passive environmental modifiers (**Glacial Tailwind** +20% movement speed in northern Frostpeak Highlands, **Sunspire Oasis** +4 HP/s regeneration in the desert oasis, and **Vault Overclock** +20% melee attack speed / +15% movement speed in the central Vault chamber). Periodic **AZ Outage Alert** banners have been removed so grading banners stay clear and prominent.
Self-hosted `Three.js 0.118.1` vendor modules load locally with an offline-first Service Worker (`web-game/sw.js`) and idle background pre-warming of regional monster assets (`warmOfflineMapAssets()`). Each destination keeps the same G-to-task, kill-to-grade loop across 13 walkable guides distributed over all four maps (`guide-rotation.js`). Travel does not change the active task, key, marks, equipment, or cosmetic progress. Only the current map is built: old terrain, signs and map-specific GPU resources are disposed, while the shared asset templates and a fixed character pool are reused. Inactive characters do not update or collide.
The new terrain uses procedural geometry and the existing licensed asset packs.
Shared scenery is cached at startup; map-specific monster models download on the
first visit only. Terrain is built on demand rather than loading every map at once.
Desert pyramids and mountain obstacles are sized to their declared collision
footprints. Player and monster movement checks the whole travelled segment,
not just its destination, so a large movement step cannot skip a thin wall.
Dodge movement also checks intermediate positions.

| Map | Ordinary monsters | Boss |
|---|---:|---|
| Cloudlands Village | 24 | Crystal Warden |
| Frostpeak Highlands | 14 | Frostpeak Titan |
| Sunspire Desert | 14 | Sunspire Overlord |
| Forgotten Vault | 14 | Vault Nightlord |

Ordinary populations are doubled and all four bosses are twice their earlier
visual size. Added spawns avoid walls, scenery, gates and safe camps. Boss HP and
attack values are unchanged; Global Deployment can still defeat a boss in one hit.

### Safe saves and recovery

V2 saves at travel, equipment/spell changes, caches, boss victories and mission
completion, not on each movement/frame. Resume uses the map's safe spawn and fresh
combat state; position, monsters, HP, XP, camera, sound, quality and the active
tab's task instructions are not cloud-saved. MP and voice grades retain their
separate authoritative server records.

The save indicator shows loading, saving, saved, offline retry or conflict.
Pending changes are cached locally under an account-scoped identity hash. Retries reuse the same
request ID; account changes ignore old responses. A newer tab/device save is
never silently overwritten: **Load latest save** explicitly discards the local
conflicting draft. Device storage must be available for recovery after closing
the page; without it cloud saving still works, with a warning. A first-time device
needs a successful server load before it can queue offline checkpoint saves.
Unknown future save versions are protected rather than reset. These routes use
the existing optional voice Lambda/table and require its backend deployment.
AWS service plaques mark the six village buildings, and service emblems sit
above travel gates. Small individual AWS service signs are spread throughout
the village, highlands and desert, with a sign in each of the nine vault chambers.
Click a service sign, building plaque or mission badge to read a short service
introduction and open its official AWS page. Gameplay pauses while reading
and resumes when the description is closed. Signs show **New** and **Click to
learn** for new discoveries. Clicking an icon checks server task availability;
**Voice practice** offers reading and approved Q&A where available. Locked task
types are removed from the selector, which is hidden when only one choice remains.
Opening the chooser does not create a session until Start is pressed.
There is no **Mark as read** button. Reading, scrolling and closing a
sign never mark it complete or award MP. Passed voice activities update the local
**Read** indicator, while existing local read history remains preserved.
Only server-graded passing voice activities can award MP.
There are **302 distinct discoveries**:
96 in the village, 76 in the highlands, 62 in the desert, and 68 in the vault.
All are individual signs placed simultaneously across the existing maps,
with no rotating replacements. Each discovery sign has a different offering across all four maps
and turns horizontally toward the camera so its icon and text stay readable;
posts remain upright and building plaques stay attached to their walls.
Building and gate branding can repeat the village services
but shares their Read status. Reading progress remains a local discovery record,
not a source of MP. Existing read/spent badge data is preserved but is not
converted into MP. MP is linked to the student's authenticated account and
comes only from passing graded voice activities; it does not award AWS project
marks, XP or equipment.
The July 2026 official archive contains 305 service-icon entries; duplicated
category entries and Marketplace light/dark artwork share one discovery each.
The collection includes tools, programs, and historical offerings, not just
currently available services. Introductions link to official product pages or
AWS documentation searches; check current availability before using an offering.
Icons load only for the starting map and visited maps, with late downloads
updating individual signs without rebuilding the world.

### Cloud arts and combined attacks

Select one or more cloud arts, then press **X** or the cast button. Selected
buttons show a check mark and service-coloured accent. The summary shows the
selection count, total MP and shared cooldown. There are no selectable power
levels. Ordinary damage scales with current Power; MP costs are fixed.

| Cloud art | AWS theme / colour | MP | Shared cooldown | Effect |
|---|---|---:|---:|---|
| 瞬式・事件雷切 / **Event-Driven λ** | Lambda / orange | 12 | 12s | Forward lightning reaches 120 units and chains to three enemies at 100%, 50%, then 25% damage. |
| 影分身・彈性軍勢 / **Auto Scaling Army** | EC2 Auto Scaling / dark orange | 15 | 20s | Five animated copies of the player advance and strike three times each; walls stop their movement. |
| 領域展開・無量儲存 / **Domain: Infinite Storage** | S3 / green | 20 | 45s | A stationary 16-unit domain deals six damage pulses and a final burst over six seconds, slowing enemies with reduced boss control. |
| 結界術・私有雲界 / **Private Cloud Barrier** | VPC / purple | 15 | 25s | An eight-second, 12-unit ward halves incoming damage while inside and damages/pushes each intruder once. |
| 終式・跨區復甦 / **Cross-Region Recovery** | Recovery concept / teal and gold | 25 | 60s | After a one-second windup, a 12-second anchor catches one hit that would take HP to 25% or below, including a lethal hit, returning the player to a clear anchor location with 35% HP. |

These are fictional AWS-inspired effects, not real AWS service capabilities.
The recovery colour scheme represents a concept rather than one official service.
Attack banners show Chinese and English names with matching service-colour accents.
The book icon in the top navigation opens the **Combat manual** with live weapon,
shield and cloud-art values; the manual pauses gameplay.

Combined casts add the selected MP costs and use the longest selected cooldown.
Combining 2, 3, or 4 Cloud Arts in a single cast awakens one of **six Anime × AWS Awakening Combo Arts** alongside the selected base spells:
- **千刃・容器萬解 / `Fargate Blade Barrage` (`[3] + [4]` or `[4] + [5]`)**: Opens 5 golden container portals behind the player and fires 18 glowing blades up to 75 units ahead across 3 volleys (`2.2x` Power per volley).
- **赫式・毫秒爆裂 / `Dynamo Singularity` (`[3] + [5]`)**: Fuses Blue (`蒼`) and Red (`赫`) orbs into a giant 18-unit Hollow Purple (`茈`) sphere that shoots 115 units across the map (`3.4x` Power across 4 waves + knockback), plus **Cold-Start Surge** lightning across the 16-unit Storage domain.
- **神羅・負載天征 / `ALB Almighty Push` (`[4] + [6]` or `[3] + [6]`)**: The player flies up into the sky (`y = 18`) while a 360° gravity sphere and 16 radial spikes expand outward from his body across 32 units (`3.0x` Power + knockback per wave) alongside **VPC Peered Fleet** shadow clones (`5.8`-unit strike radius and knockback).
- **天照・全知之眼 / `CloudWatch Omniscience` (`[5] + [6]` or `[6] + [7]`)**: Darkens the domain into an obsidian void and erupts 24 pitch-black Amaterasu flame pillars (`0x050208`) with a floating Mangekyō eye and sweeping X-Ray laser that pulse 6 times over 7s (`1.8x` Power + `1.5s` slow).
- **炎呼吸・邊緣瞬閃 / `CloudFront Edge Flash` (`[3] + [7]` or `[4] + [7]`)**: Unleashes twin spiraling flame-and-thunder dragon helices and 8 Edge-PoP fire pillars along a 65-unit corridor for 3 rapid slashes (`3.2x` Power each).
- **天礙震星・基岩星隕 / `Bedrock Titan Meteor` (`[5] + [7]`)**: Tears open a sky portal and drops twin colossal craggy rock boulders straight down from the sky 22 units ahead after `1.2s`, dealing `9.0x` Power AoE damage across a 26-unit radius.
- **3-Art Grand Awakening Combos**:
  - **須佐能乎・容器魔神 / `EKS Susanoo Mecha` (`[3]+[4]+[5/6/7]`)**: Manifests a 24-unit cyan Susanoo colossus and ribcage around the player, cleaving 4 times with twin energy katanas across a 42-unit radius (`4.2x` Power + knockback per cleave).
  - **伏魔御廚子・無伺服器斬界 / `Step Functions Malevolent Shrine` (`[3/4]+[5]+[6]`)**: Summons a dark-crimson Torii Shrine and unleashes 8 rapid omnidirectional Cleave & Dismantle slash waves across a 38-unit radius over `4.5s` (`2.8x` Power + slow).
  - **地爆天星・資料湖封印 / `Lake Formation Planetary Devastation` (`[3/4]+[5]+[7]` or `[3]+[6]+[7]`)**: Launches a black gravity core into the sky (`y = 24`) 22 units ahead that rips 18 earthen boulders upward into a floating planetoid, pulling enemies inward 3 times before an `8.5x` Power AoE crush.
  - **時空回溯・快照結界 / `EBS Snapshot Time Rewind` (`[4/5]+[6]+[7]`)**: Projects a 34-unit golden celestial clockwork astrolabe with counter-rotating hands that heavily slows enemies (`2.5s`) and pulses 4 golden time-shockwaves (`3.4x` Power each).
- **4-Art Mythic Awakening Combos**:
  - **誓約勝利・極光聖劍 / `Aurora Excalibur` (`[3]+[4]+[5]+[6/7]` or `[3]+[4]+[6]+[7]`)**: First points a 92-unit towering light beam to the sky gathering photon rings, then cuts down from the sky with a colossal holy sword into a 110-unit blinding golden-cyan Excalibur beam forward for 4 ticks (`4.8x` Power each).
  - **無量空處・全知星圖 / `SageMaker Infinite Void` (`[3/4]+[5]+[6]+[7]`)**: Encloses a 44-unit radius in a deep-space cosmic black dome with an event-horizon ring and 24 orbiting stars, heavily slowing enemies for `6s` across 6 neural-overload bursts.

The server reserves the whole selection in one transaction: insufficient MP means
none of the attacks fire, and retries cannot debit twice. A miss still consumes MP.
Switching selections does not bypass the shared cooldown. Reloading restores the
saved primary art, not the entire multi-selection.

#### 全域部署 / Global Deployment

Select all five arts to turn the existing cast button into **全域部署**; there is
no separate ultimate button. It costs **87 MP** with a **60-second shared cooldown**.
Deselect any art to return to an ordinary combination.

Alongside the five arts, casting all five **strictly alternates** between **全域部署 / `Global Deployment`** (four 6x Cloud Avatars facing outward with 24 sky judgement pillars and tectonic fissures) and **地鳴・超大規模踏境 / `Hyperscale Rumbling`** (the Founding Titan's colossal skeletal ribcage at the origin and a marching wall of 7.5x crimson Colossal Titans advancing outward in scalding steam), with the cast button previewing whichever ultimate comes next. Three execution waves expand to a **128-unit
radius** over 1.2 seconds each. Their visible radius and hit detection share the
same progression: a monster is defeated when the wave reaches it, not at cast
time. This includes bosses. Buildings and solid walls block these waves; water,
trees and ground clutter do not. An outer ring marks the maximum radius.

The camera automatically pulls back to frame the attack and returns smoothly to
the chosen zoom afterwards; nearby walls may limit that view. Avatars do not
block movement or grant invulnerability. Travel, death and account changes clear
active effects and pending waves.

All kills from a single cast, including its delayed waves, trigger at most
**one AWS mission-grading request**. Later waves do not repeat a completed or
failed check. A new cast or a later ordinary melee kill can retry validation.
Kills, XP, boss cosmetics and respawning still follow their normal paths.

This grading deduplication is per running game instance, not a server-wide
exactly-once guarantee. Other tabs, reloads and retries after a timeout can cause
another grader invocation. Cast debits and checkpoint saves have separate
server-side idempotency rules. The
[AJAX audit and request lifecycle](src/VoicePractice/OPERATIONS.md#browser-ajax-audit-and-request-lifecycle)
lists every V2 request trigger, timeout, retry policy, polling limit and
account-change safeguard, including intentionally repeated availability reads.

#### MP and attack announcements

The MP bar below HP shows the server-backed balance out of **100**; using Global
Deployment at 100 leaves 13 MP. First-pass graded readings earn 5/10/15 MP, Q&A
earns 10/20/30 MP at the corresponding score thresholds, and each passed AWS
mission rewards server-authoritative **`+20 MP`** (`+20 Max HP` up to 300,
`+5 Power` up to 150, `+100 XP`, and full HP recovery in-game), credited up to
the 100 MP capacity. Reading signs, waiting, kills, and repeated passes do not
replenish MP. A signed-in account and a working connection are
required for cast reservations. Combat runs locally; the server controls MP
accounting and reservation cooldowns.

Browser text-to-speech announces single casts and Awakening Combo Arts in
Cantonese (for Awakening Combo Arts, only the combo art's Cantonese name is
spoken without repeating the individual combined elements). The ultimate instead
reads **全域部署**, then **Global Deployment**. A new cast replaces the previous
announcement instead of building a speech queue. Speech follows mute, volume and
page-visibility settings.

Use **Voice** to choose an available Cantonese system voice (auto mode prefers a
male Cantonese voice when available on the device); changing the selection plays
a sample and saves the choice in this browser. Voice availability, mixed-language
pronunciation and iOS playback depend on the device/browser; interact with the
page before casting. If speech is unavailable, combat still works.

iOS character shadows and avatars use a CPU-skinning compatibility path, while
other devices use GPU skinning. Effects and attack timing use elapsed time so
low frame rates do not stretch magic durations. Reduced graphics settings limit
visual detail; desktop automation does not replace physical iOS testing.

### Oral service practice (opt-in)

Voice practice defaults to the computer's microphone. If it has no microphone,
choose **Use phone microphone (QR)** to transfer the same activity to a phone.
Transfer disables desktop submission; it does not create another question or
reward. The short-lived QR link grants one phone access; keep it private.
The phone stores its short-lived capability for session recovery, so reloading or
rescanning on the same browser resumes the reading without repeating pairing.
Missing or expired sessions can be recovered without resetting the activity's
reward eligibility.
Both devices require browser speech recognition; the transcript is read-only
and cannot be typed or pasted. On desktop, click Start/Stop to capture speech.
On phone, hold the microphone button and release it to finish, then submit;
keyboard users can hold Space or Enter.
The game sets no speaking-duration timer; browser interruptions are restarted
while held, preserving earlier final words. Repeated empty recognition failures
stop with a retry message. After release, finalization waits for browser final
results, with a five-second recovery guard if the browser omits its end event.
There is no extra consent checkbox or warning banner; the browser's own
microphone permission still applies. There is no recording or Amazon Transcribe fallback.
Unsupported browsers show guidance without consuming the QR; open the link in a
supported browser or ask the teacher for help. Browser recognition may send audio
to the browser provider and is not necessarily on-device. It does not prove speaker identity or prevent
replay/devtools cheating; this is learning practice, not a secure oral exam.

Choose an available reading language before speaking; matching authored text
appears immediately. English (`en-US`), Hong Kong Cantonese (`zh-HK`) and
Mandarin with Simplified Chinese (`zh-CN`) are configured on PC and phone.
An LLM grades recognised passage coverage (70 points) and content (30), tolerating speech-recognition errors and mixed AWS terminology.
**My Marks** in the top navigation opens the in-game **Voice Scores** tab (and `voice-marks.html` remains available standalone) for saved grades, feedback, activity progress, and MP without leaving the game.
The in-game Voice Scores tab separates configured graded activities from the six historical service-completion records. Grades, feedback, actual MP awarded and Hong Kong completion times come from the server, not browser reading flags. Service search and status/type filters run against loaded activities without extra API calls, and changing accounts clears loaded results.

The game, offline web manifest, and standalone portals use the bundled HKIIT logo for favicon and home-screen branding.

For contracts, reward atomicity, retry behavior and deployment permissions, see
[`src/VoicePractice/OPERATIONS.md`](src/VoicePractice/OPERATIONS.md).

Voice content is configuration, not JavaScript source:
[`src/VoicePractice/languages.json`](src/VoicePractice/languages.json) defines the
language labels, browser recognition locales and grading feedback languages;
[`src/VoicePractice/activities.json`](src/VoicePractice/activities.json) defines
service labels, stable activity IDs, rounds and translated passages. Add a language
entry and translations for the activities you want to offer; both PC and phone
automatically list only languages with a passage. Different languages share the
same activity's once-only MP reward. Run the backend tests and redeploy the voice
backend after editing these bundled files; configuration edits are not live database
updates and do not require changing frontend code. See the operations guide's
configuration example.

Run the local feature checks from the repository root:

```sh
npm test --prefix src/VoicePractice
npm test --prefix src/VoiceAgent
(cd cdk && npm run check && npm test)
node --test web-game/tests/*.test.mjs
pytest src/StatefulGrader/tests --ignore=src/StatefulGrader/tests/test_live_ws_integration.py -v
```

`node web-game/tests/voice-browser-integration.mjs` additionally runs the
served PC/phone flow in Chrome using mocked speech recognition and API
responses. It requires Chrome at `/opt/google/chrome/chrome`; it is not
a physical microphone acceptance test and does not call student AWS accounts.
It also exercises multi-art casting, Global Deployment wave timing, stationary
boss defeats, avatar deformation, voice choice, map populations and gate returns.

Voice practice is disabled by default (`-c voice=false`). To enable and deploy
it via CDK (which packages the Node.js AgentCore runtime and voice API Lambda
assets automatically), build and deploy with `--voice` and `-c voice=true`:

```sh
cd cdk
npm run build -- --voice
npm run diff -- -c voice=true
npm run deploy -- -c voice=true
```

Model access and the target region must support the configured `VoiceModelId`.
Voice logs use default CloudWatch encryption with 14-day retention, without a
customer-managed KMS key. When upgrading an older stack, the previous log key is
retained: wait for historical encrypted logs to expire (or explicitly delete
them) before scheduling key deletion. Graded readings invoke the configured
Bedrock model through AgentCore and incur inference charges, but no Amazon
Transcribe charges. Cap attempts, monitor spend, and test classroom browsers
before rollout.

The retired private audio bucket is kept for safe lifecycle cleanup of previous
recordings after one day (cleanup is not instant). The Lambda no longer has
audio-bucket access or Transcribe permissions, and upload/transcription endpoints
return 404. Do not log transcripts, API keys or pairing tokens;
use scoped IAM roles, encryption and a documented student-data retention policy.
Enable CloudTrail and appropriate S3 data-event/access logging and monitoring
for the deployment; encrypt log destinations and restrict staff access.
The legacy browser-local reading record remains a convenience cache, not
proof of learning. Server grades and MP transactions are authoritative for
rewards, not proof of speaker identity, pronunciation or understanding.

Each expedition has one larger glowing super monster near its farthest enemy
spawn: the **Frostpeak Titan**, **Sunspire Overlord**, or **Vault Nightlord**.
They have more health, stronger attacks, an overhead **SUPER MONSTER** nameplate
with their name and health bar, and longer
attack warnings. Frontal melee hits break shields like the existing heavy
attacks. They respawn normally and do not grant extra MP or marks.
There are no icon-gallery walls,
decorative activation circles or all-services browser. Glowing travel gates
remain functional: walk into a glowing gate to change maps.
Restoring a building lights its plaque's frame. These are
thematic landmarks, not service unlocks or requirements for a particular mission.
The AWS Mission panel shows service badges only when a supported service is
explicitly named in the task name or instructions; unknown tasks remain unlabelled.
Region subtitles and validation messages reinforce the AWS learning objective.
Official AWS architecture icons are stored locally under `web-game/v2/assets/aws/`
with provenance and a separate notice. They are AWS-owned assets, not CC0;
their use does not imply AWS endorsement of this independent educational game.
V2 keeps a compact task tracker on screen. Full task requirements and NPC
conversations open in a large, scrollable reading window and can be reopened
without losing the current task. Instructions open when you accept a task.
Complete those steps in AWS, then defeat a
monster to grade the task. If grading fails, keep the same task, fix your resources,
and defeat another monster to retry. There is no separate grading button.
The game needs a desktop browser with WebGL and import-map support. All `Three.js` modules (`0.118.1`) are vendored locally under `web-game/v2/vendor/three/` and cached by an offline-first Service Worker (`web-game/sw.js`) alongside background monster model pre-warming, improving resilience on slow or congested classroom networks once initially loaded. Low quality disables shadows and ground decoration. V2 uses desktop keyboard/mouse controls, not full touch movement controls.

If WebGL cannot start, V2 retries without antialiasing and with WebGL 1 when
instanced rendering is available, using Low quality for compatibility, and offers a fallback link to standalone Tasks (`tasks.html`). It does
not require a high-performance GPU. If all attempts fail, enable graphics
acceleration in your browser settings and restart the browser, close other 3D
tabs, or try another browser with an up-to-date graphics driver.

V2's code and new assets live under `web-game/v2/`, packaged cleanly by `cdk/scripts/build.mjs` so `/` serves `game-v2.html` directly (or `tasks.html` under `--exam`).
Town models are a curated subset of Kenney's CC0 Fantasy Town Kit 2.0
(26 GLBs and a shared texture, about 526 KiB). Their original license and
provenance are included under `web-game/v2/assets/`. Existing characters,
animations, and Quaternius packs are reused without duplicating their files.

## Capturing Cloud Arts Demo Videos

The repository includes a reusable showcase capture CLI at [`web-game/scripts/capture-cloud-arts-demo.mjs`](web-game/scripts/capture-cloud-arts-demo.mjs) that records all **28 Cloud Arts (29 casts including both alternating Ultimates)** one-by-one with an instant opening title card (zero idle loading frames), chapter separators, automatic cinematic camera framing, full-screen HUD hiding (`body.magic-cinematic`), live Web Audio SFX, and Cantonese Web Speech TTS:

```bash
# Record all 28 Cloud Arts (29 casts) to web-game/captures/aws-cloud-arts-demo.webm
node web-game/scripts/capture-cloud-arts-demo.mjs

# Fast targeted re-take of specific Cloud Art IDs
node web-game/scripts/capture-cloud-arts-demo.mjs --filter shield-rho-aegis,direct-connect-laser

# Custom output path, hero/color, or custom opening cover image
node web-game/scripts/capture-cloud-arts-demo.mjs \
  --out web-game/captures/showcase.webm \
  --opening docs/images/aws_warrior_v2_blog_part1_cover.jpg \
  --hero daodun --color original

# Video-only (skip PipeWire/PulseAudio capture) or show all CLI flags
node web-game/scripts/capture-cloud-arts-demo.mjs --no-audio
node web-game/scripts/capture-cloud-arts-demo.mjs --help
```

- **Dynamic catalog:** Imports `buildCloudArtCatalog()` directly from `web-game/v2/magic.js`, so any Cloud Arts added in the future are captured automatically.
- **Audio & Linux TTS:** Auto-detects `playwright`, Google Chrome/Chromium, `gst-launch-1.0`, and the default PipeWire/PulseAudio monitor (`pactl get-default-sink`), and passes `--enable-speech-dispatcher` to Chrome on Linux so `window.speechSynthesis` exposes Cantonese (`yue`) voices cleanly.
- **Disk safety:** All raw temporary video/audio files are written to OS temp storage and automatically deleted on exit (use `--keep-temp` to inspect them). `web-game/captures/` is gitignored.

## Visual Effects (VFX) Attribution & Effect Endorsement

AWS Warrior V2's 3D combat and 28 Cloud Arts combine procedural WebGL1 / GLSL ES 1.00 shaders (`Three.js r118.1`, zero external textures) across six VFX modules (`web-game/v2/procedural-vfx.js`, `procedural-vfx-pack2.js`, `melee-vfx.js`, `domain-expansion.js`, `convergence-vfx.js`, and `anime-magic-vfx.js`), also surfaced in-game under **`VFX & Sources`** ([`web-game/v2/assets/sources.json`](web-game/v2/assets/sources.json)):

- **`00GameDevs-VFX-Library` (MIT License)**: Core procedural effects (*Astral Gate* portals, *Prism Parry* bursts, *Thunder Strike* lightning) and baseline Pack 2 Cloud Arts adapted and endorsed under the MIT License from [`00vchannel/00GameDevs-VFX-Library`](https://github.com/00vchannel/00GameDevs-VFX-Library).
- **Shibuya Rumble 3D WebGL Arena VFX Reference**: Architectural and shader inspiration for pooled sumi-e calligraphy melee slash ribbons & manga starburst impacts (`melee-vfx.js`), full-reality Domain Expansion overrides for *Infinite Void*, *Malevolent Shrine*, and *Domain: Infinite Storage* (`domain-expansion.js`), raymarched volumetric *Lapse Blue / Reversal Red / Hollow Purple* convergence orbs & twisted vortex beams (`convergence-vfx.js`), *Black Flash* branching jagged lightning, and *Maximum Meteor* molten cracked basalt + glowing magma craters (`anime-magic-vfx.js`) — cleanly rewritten from scratch in WebGL1 / GLSL ES 1.00.
- **Anime Aesthetic Inspirations & Non-Endorsement Notice**: Cloud Art visuals pay creative homage to classic shonen anime aesthetics (*Jujutsu Kaisen*, *Naruto*, *Bleach*, *Demon Slayer*, *Fate/stay night*, *Dragon Ball Z*, and *Attack on Titan*)—including *Getsuga Tenshō* crimson-obsidian crescents, *Hokusai Ukiyo-e Water Breathing* wave ribbons, *Gate of Babylon* liquid-gold portals, *Rho Aias* 7-petal hexagonal barriers, *Special Beam Cannon / Excalibur* spiral plasma beams, crystalline *Glacier Frost Prisms*, and *Shadow Summon Pools*. **Independent Educational Non-Endorsement:** This is an independent, open-source educational game; these original procedural shaders and thematic names are not affiliated with, sponsored by, or endorsed by any anime rights holders, game studios, or Amazon Web Services (AWS).

## Reset your marks

Inside **My Marks** (or the standalone `/marks` portal), choose **Reset Marks** and confirm. This permanently clears
only the authenticated student's passed marks, failed-test history, and stateful `TaskStateTable` progress. It keeps
their Cognito account, saved AWS connection, linked AWS account, and actual AWS resources.
Other students' records are not changed.

Wait for any in-progress grading to finish first: an in-progress
grader could award marks again afterward. A successful reset clears local
quest filters and invalidates V2 quests in other tabs in the same browser.

The feature requires deploying the `/resetmarks` POST endpoint in the CDK stack
as well as the rebuilt frontend; a frontend-only deployment is not sufficient.

## Export Marks
Change table name and region.
```
aws dynamodb scan --table-name CloudProjectMarkerCdk-PassedTestTable-XXXXXXX --region us-east-1 \
--select ALL_ATTRIBUTES --page-size 500 --max-items 100000 --output json \
| jq -r '.Items' \
| jq -r 'map({Test: .Test.S, User: .User.S, Marks: .Marks.N, Time: .Time.S}) | (.[0] | keys_unsorted) as $keys | $keys, map([.[ $keys[] ]])[] | @csv' \
> marks.csv
```

## Third-Party Credits & Endorsement

- **[`00GameDevs-VFX-Library`](https://github.com/00vchannel/00GameDevs-VFX-Library)** *(MIT License, Copyright © 2026 00GameDevs / `@00vchannel`)* — We warmly endorse and thank **`00GameDevs-VFX-Library`** for its inspiring collection of zero-texture, zero-GLB procedural Three.js VFX. Three core effects (*Astral Gate* portals, *Prism Parry* shield bursts, and *Thunder Strike* lightning) and the design inspiration for our **10 new AWS × 動漫 Cloud Arts** were adapted and ported to **Three.js `r118.1` (WebGL1 / GLSL ES 1.00)** in `web-game/v2/procedural-vfx.js` and `web-game/v2/procedural-vfx-pack2.js`.
- **Kenney.nl** *(CC0 1.0 Public Domain)* — Fantasy Town Kit 2.0 town models and 40 bundled sound effects (`web-game/v2/assets/`).
- **Quaternius** *(CC0 1.0 Public Domain)* — Playable companion heroes (`ShibaInu`, `Husky`, `Fox`, `RobotExpressive`), 21 FBX monsters, and 10 GLB pack creatures (Easy Enemies, Dinosaurs, Fish, Animals, Mech; `web-game/resources/monsters/GLTF/LICENSE.txt`).
- **KayKit** *(Kay Lousberg, CC0 1.0 Public Domain)* — Animated `Skeleton_Warrior`, `Skeleton_Mage`, and `Skeleton_Rogue` dungeon/citadel monsters (`web-game/resources/monsters/GLTF/LICENSE.txt`).
- **Official AWS Architecture Icons** — Owned by AWS (not CC0); bundled locally under `web-game/v2/assets/aws/` for educational landmark plaques and do not imply AWS endorsement.

## Reference 

https://aws.plainenglish.io/deploy-react-web-app-on-aws-s3-and-cloudfront-using-cloudformation-via-aws-sam-cli-409aa479063d

https://github.com/simondevyoutube/Quick_3D_RPG
