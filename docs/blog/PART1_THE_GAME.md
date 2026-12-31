## The Legend of AWS Warrior V2 (Part 1 - The Game): Gamifying Cloud Architecture, Oral Interview Prep, 7 Realms and 28 Anime x AWS Cloud Arts in a 3D Action RPG

> **[INSERT COVER IMAGE: docs/images/aws_warrior_v2_blog_part1_cover.jpg — Blog Part 1 Cover Banner]**

**By Cyrus Wong**
*AWS AI Hero | AWS AI User Group Hong Kong Leader | Programme Leader of Higher Diploma in Cloud and Data Centre Administration (IT114115), Hong Kong Institute of Information Technology (HKIIT)*

> **12-Part Technical Blog Series:** **Part 1 (This Post)** covers the 3D RPG, pedagogy, 7 realms, on-device Gemma 4 WebAI, Voice Cast, and all 28 Anime x AWS Cloud Arts. Continue with [Part 2 (Zero-Trust AgentCore Design)](https://builder.aws.com/content/3LSIrGdoptFKZ6lJxQv2Vj4lwat), [Part 3 (Autonomous Question Generation)](https://builder.aws.com/content/3LSP4dVRXYqj236nRRP5a47qTce/the-legend-of-aws-warrior-part-3-gen-question-autonomous-aws-question-bank-generation-with-loop-engineering-strands-multi-agent-graphs-harness-plugins-and-live-opentelemetry-tracing), [Part 4 (Structured Output & Quality)](https://builder.aws.com/content/3LSRqBuiRFZaivQuYlBBIAloBUc/the-legend-of-aws-warrior-part-4-question-quality-from-valid-json-to-better-drafts-with-strands-structured-output-and-source-backed-review), [Part 5 (3D RPG Labs, Trilingual UI & BGM)](https://builder.aws.com/content/3NdXRpqU2d0OrNodoCtW80Rb1rj/the-legend-of-aws-warrior-part-5-3d-rpg-labs-playing-real-aws-labs-trilingual-ui-and-cc0-bgm), [Part 6 (Durable Stateful Grader & Zero-Key IAM Roles)](https://builder.aws.com/content/3NchGsJJ6n1ku6g7NjY7A1CLOKd/the-legend-of-aws-warrior-part-6-durable-grader-python-314-stateful-grading-and-zero-key-iam-roles), [Part 7 (150-Player Co-op on Lambda MicroVMs)](https://builder.aws.com/content/3NdYVeIuVRJdsz3qsRUYeNDymhO/the-legend-of-aws-warrior-part-7-co-op-multiplayer-150-player-3d-rooms-on-aws-lambda-microvms), [Part 8 (Zero-PII Cognito Passkeys, SES OTP & Admin)](https://builder.aws.com/content/3NdZGLAs7cQ8FWoIMu4pBPatnWY/the-legend-of-aws-warrior-part-8-auth-and-admin-zero-pii-cognito-passkeys-ses-otp-and-admin-portal), [Part 9 (Autonomous Mission Generation)](https://builder.aws.com/content/3NdZievHY5FQjCcmxFgti4oJNhE/the-legend-of-aws-warrior-part-9-gen-missions-autonomous-aws-mission-generation-and-3-mode-verification), [Part 10 (Loop Engineering & Amazon Ergo 1.0)](https://builder.aws.com/content/3Ndl9xhE3jAFdcufGYeG3l4n21D/the-legend-of-aws-warrior-part-10-loop-engineering-4-loop-architecture-and-amazon-ergo-10-818percent-cost), [Part 11 (Fail-Fast AWS Pricing & Voice Q&A on Ergo 1.0)](https://builder.aws.com/content/3NdlaF0faoCY36ReyHF8Kyptb6e/the-legend-of-aws-warrior-part-11-cost-and-voice-qa-fail-fast-aws-pricing-and-ergo-10-voice-qanda), and [Part 12 (Local WebAI: Hands-Free Voice Cast & Live NPC Chat with Gemma 4 WebGPU)](https://builder.aws.com/content/3NoHRzPV6iw24sYvP9P4l30KgBt/the-legend-of-aws-warrior-part-12-local-webai-hands-free-voice-cast-and-live-npc-chat-with-on-device-gemma-4-webgpu).

---

## 1. Introduction: From Automated Lab Grader to Generative AI Cloud RPG

When we launched **The Legend of AWS Warrior (V1)** (featured on the [AWS Public Sector Blog](https://aws.amazon.com/blogs/publicsector/gamifying-lab-tutorials-automated-marking-system-the-legend-of-aws-warrior/)), our goal at the Hong Kong Institute of Information Technology (HKIIT) was to solve a core bottleneck in hands-on cloud education: **manual lab grading does not scale.** Students in our **Higher Diploma in Cloud and Data Centre Administration (IT114115)** provisioned real AWS infrastructure in their own accounts and received instant automated verification inside a browser RPG.

### Flagship V2 Demo: Live AWS Labs, Bedrock Voice Q&A, Voice Cast & 3D Craters

Watch the complete 5-minute walkthrough of **The Legend of AWS Warrior V2** (`v20261230-153`) — deploying open source into your own AWS account via AWS CDK, failing and passing a live Amazon SQS lab, earning `100/100` in live Amazon Bedrock Voice Q&A with Voice Task Stealth, chanting hands-free spells with Local Gemma Voice Cast, locking onto flying monsters in 3D, and carving real walkable 3D craters:

<Youtube id="a_T3fhCvqWM" />

*(Looking for the original V1 overview? Watch [The Legend of AWS Warrior V1 on YouTube](https://youtu.be/-BF7dOc9sNs).)*

### The Pedagogical Gap: Why We Replaced Text Boxes with Spoken Answers

Running V1 across hundreds of students in the Generative AI era exposed five real-world classroom challenges:

1. **Defeating the "Copy-to-AI, Paste-Back" Reflex**: In traditional text-based quizzes, students routinely copy a prompt into a chatbot and paste the output back in five seconds **without reading either one.** By requiring a **spoken voice answer** with a **strictly read-only transcript** (typing and pasting disabled), even students who consult notes or AI first **must read and speak the architecture explanation aloud at least once**—forcing concepts through working memory.
2. **Bridging the Oral Interview Gap**: Students who score 100% on hands-on AWS console labs still freeze in technical interviews when asked to justify trade-offs aloud (for example, S3 storage tiers, Multi-AZ failover, or least-privilege IAM scoping).
3. **Trilingual Technical Articulation (`en-US`, `zh-HK`, `zh-CN`)**: Cloud engineers in Hong Kong and across Asia naturally code-switch between Cantonese or Mandarin and English AWS terms (`S3 bucket`, `IAM role`, `Multi-AZ`). Students needed a repeatable, zero-accent-bias practice space across all three languages.
4. **Fun Drives Repetition**: Speaking architecture explanations to charge a server-backed **100 MP wallet**—and unleashing **28 Anime x AWS Cloud Arts** against dungeon bosses alongside friends—turns oral drill into an adventure students actually replay.
5. **Mic-Less University Lab PCs**: Institutional computer labs rarely have microphones or manageable shared headsets. Students needed a frictionless **Ephemeral Mobile QR-Code Handoff** to turn their own smartphone into a wireless mic in seconds without signing in on their phone.

**The Legend of AWS Warrior V2** delivers a complete generational leap in pure vanilla ES modules and self-hosted **Three.js (`r118.1`)**: **7 playable realms** with **climbable 3D landmarks & rare Summit Easter Eggs**, **22 roaming NPC guides**, **6 customizable playable heroes**, **302 discoverable AWS service landmarks** with **Voice Task Stealth**, **high-altitude flying monsters** & **explicit 3D Target Lock**, **real walkable 3D deformable heightfield craters & molten trenches**, **trilingual UI & 5 CC0 per-scene BGM tracks**, **on-device Gemma 4 E2B WebAI NPC chat**, **Hands-Free Streaming Voice Cast**, **optional 150-player Co-op Multiplayer & 4-Player Teams on AWS Lambda MicroVMs**, **Zero-PII Amazon Cognito Passkey & Cross-Account IAM Role support**, and **28 Anime x AWS Cloud Arts** with automatic cinematic camera framing, full-screen HUD hiding, and live Cantonese TTS callouts.

---

## 2. Six Playable Heroes, Character Setup and the 7-Realm Open World

<Youtube id="Qt7ADvnoYZc" />

### 2.1 Choose Your Warrior: 6 Playable Heroes & 8 Color Tint Presets

New and returning players start on the **Choose Your Warrior** setup modal (re-openable anytime from **Settings → Edit Character** or **Reset Character & Settings**). Players choose a display name (`2-20` characters), pick from **6 distinct playable heroes**, and customize their look across **8 color tint presets** with a live rotating 3D preview—all synced across Co-op rooms and inherited by your hero-aware Shadow Clones, `3.8x` Susanoo Mecha, `6x` Global Deployment Avatars, and `7.5x` Hyperscale Rumbling Titans:

- **我的刀盾 (`daodun`, Default)**: Procedural Doge-frog warrior wielding a stainless-steel Chef's Knife when Sword is equipped.
- **柴犬 (`shiba`)**, **哈士奇 (`husky`)**, **靈狐 (`fox`)**: CC0 Quaternius animal companions with forward-leaping horizontal slash combat.
- **機甲 (`robot`)**: CC0 `RobotExpressive` sci-fi mech with outward-mounted shield rig.
- **騎士 (`knight`)**: Classic armored Cloud Knight.

> **[INSERT IMAGE: docs/images/part5_v89_character_setup.jpg — Choose Your Warrior Modal with 6 Playable Heroes and 8 Color Presets]**

### 2.2 Seven Playable Realms, 22 Roaming NPC Guides & 35-Species Bestiary

AWS Warrior V2 expands from the original 4 regions into a **7-realm open world** connected by **6 swirling procedural Astral Gate portals** around **Cloudlands Village**, powered by lazy-loaded Kenney CC0 biome kits, an offline-first Service Worker (`sw.js`), **22 roaming NPC guides**, **35 animated CC0 Quaternius & KayKit creature species across 12 combat behaviors**, and 7 regional bosses / Super Monsters:

> **[INSERT IMAGE: docs/images/aws_warrior_v2_part1_7realms_world_map.jpg — 7-Realm Open World & 6 Astral Gate Topology]**

```mermaid
flowchart TD
  Hub["Cloudlands Village Hub (4 Guides · 6 Astral Gates)"] --> NW["Frostpeak Highlands (3 Guides · +20% Speed)"]
  Hub --> NE["Sunspire Desert (3 Guides · +4 HP/s Oasis)"]
  Hub --> S["The Forgotten Vault (3 Guides · +20% Atk Speed)"]
  Hub --> SW["IAM Citadel (3 Security Guides · Fortress Kit)"]
  Hub --> SE["Bedrock Foundry (3 GenAI Guides · Industrial Kit)"]
  Hub --> N["Edge Archipelago (3 Edge Guides · Harbor Kit)"]
```

| Realm | Gate from Village | Guides & Monsters | Biome Highlight / Buff |
| - | - | - | - |
| **1. Cloudlands Village** | Central Hub | 4 Guides · 24 Monsters · **Crystal Warden** | Safe central hub, 6 repairable buildings, 3 hidden cosmetic caches (`F`), 6 Astral Gates |
| **2. Frostpeak Highlands** | Northwest Gate | 3 Guides · 14 Monsters · **Frostpeak Titan** | **Highland Tailwind**: `+20%` movement speed in the northern highlands |
| **3. Sunspire Desert** | Northeast Gate | 3 Guides · 14 Monsters · **Sunspire Overlord** | **Sunspire Oasis**: `+4 HP/s` regeneration near the central oasis |
| **4. The Forgotten Vault** | South Gate | 3 Guides · 14 Monsters · **Vault Nightlord** | **Compute Overclock**: `+20%` melee attack speed across the 9-room dungeon |
| **5. IAM Citadel** | Southwest Gate | 3 Security Guides · Regional Guards | Lazy-loaded fortress & banner kit focused on IAM, Security & Governance |
| **6. Bedrock Foundry** | Southeast Gate | 3 GenAI Guides · Regional Constructs | Lazy-loaded industrial foundry focused on Amazon Bedrock & Generative AI |
| **7. Edge Archipelago** | North Gate | 3 Edge Guides · Coastal Monsters | Lazy-loaded sunlit harbor islands focused on CloudFront & Edge Networking |

Periodic **AZ Outage Alert** popups were intentionally retired so live AWS grading, setup, and Cloud Art banners always stay unobstructed.

### 2.3 Climbable 3D Landmarks, Varied Monster Scales & Rare Summit Easter Eggs

Exploration in V2 goes fully vertical across all seven realms:

- **Variable-Height Jumping (`Space`) & Climbable Landmarks**: Tap or hold **`Space`** to leap up **Sunspire Desert pyramids** (all four peaks!), **Frostpeak Highlands mountain ridges**, **IAM Citadel keep steps**, **Bedrock Foundry industrial bays & tanks**, and **Edge Archipelago rock spires & harbor towers**—with smooth sightline camera escape so dropping from high ledges never clips through walls or the hero.
- **Hidden Summit Easter Eggs**: Curated **Summit Easter Eggs** sit atop hard-to-reach peaks and landmarks across the realms (including all four desert pyramid summits), revealing within `24` units and awarding a **30-second Cosmic Blessing** when discovered.
- **Calibrated Monster Scales & High-Altitude Flyers (Maps 2–7)**: Monsters are scaled logically to their species—from nimble shore Crabs up to towering Foundry Mechs and colossal T-Rex bosses—while Maps 2–7 add **high-altitude flying monsters** (such as *Sunspire Wyverns* and *Foundry Drones*) that patrol overhead and reward 3D target locking.

> **[INSERT IMAGE: docs/images/part1_v90_village_hud_en.jpg — Cloudlands Village 7-Realm Hub, Ready (28) Cloud Arts Picker, 15 Weapons, 5 Shields and Voice Cast HUD]**

> **[INSERT IMAGE: docs/images/part5_v89_3_new_biomes.jpg — Lazy-Loaded IAM Citadel, Bedrock Foundry and Edge Archipelago Realms]**

---

## 3. 302 AWS Service Plaques, Dual Voice Practice & Mobile QR Handoff

### 3.1 Exploring 302 Official AWS Service Landmarks

All **302 official AWS services** appear as interactive 3D plaques bearing official AWS architecture icons across the world. Walking up to a plaque and pressing **`G`** (or clicking it) opens the **AWS Service Discovery Dialog** with adjustable font scaling (`A- / 100% / A+`), real-world usage context, and live voice-task availability:

> **[INSERT IMAGE: docs/images/part1_v90_service_voice_dialog.jpg — AWS Service Discovery Dialog and Voice Practice Entry]**

### 3.2 Dual Voice Practice Modes: Graded Read-Aloud vs. Architectural Q&A

| Dimension | Mode 1: Graded Read-Aloud (`graded_read_aloud`) | Mode 2: Architectural Q&A (`graded_question_answer`) |
| - | - | - |
| **Pedagogical Goal** | Build confidence speaking AWS terminology and core definitions aloud. | Train open-ended cloud interview articulation in the student's own words. |
| **Service Coverage** | **All 302 AWS Services** out of the box (308 trilingual passages in [activities.json](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/VoicePractice/activities.json)). | Calibrated scenario questions generated by our Strands + Amazon Ergo 1.0 pipeline (see [Part 11](https://builder.aws.com/content/3NdlaF0faoCY36ReyHF8Kyptb6e/the-legend-of-aws-warrior-part-11-cost-and-voice-qa-fail-fast-aws-pricing-and-ergo-10-voice-qanda)). |
| **AI Grading Rubric** | Transcript Coverage (`0-70`) + Content Fidelity (`0-30`) = `0-100` (meaning only, never accent). | Weighted concept rubric (`100` pts) + mandatory verbatim transcript evidence verification. |
| **MP Reward & Cooldown** | **`+5 / +10 / +15 MP`** (`60-74` / `75-89` / `90-100`); 7-day service cooldown. | **`+10 / +20 / +30 MP`** per unique question; 7-day per-question cooldown with LRU rotation. |

- **Strictly Read-Only Speech Capture**: Typing and pasting into the transcript box are disabled on both PC and phone—only live browser `SpeechRecognition` populates the text.
- **100% Client-Side Audio Privacy & Zero Pronunciation Bias**: Raw audio never leaves the student's device; only the UTF-8 transcript is sent for meaning-only rubric grading, seamlessly tolerating Hong Kong Cantonese + English code-switching.
- **Voice Task Stealth (`v20261229-150`)**: While a student has an AWS Service Discovery card or graded **Voice Practice / Bedrock Q&A** dialog open, nearby monsters cannot see or attack the hero—letting learners focus completely on explaining AWS architecture aloud without getting ambushed mid-sentence.

### 3.3 Ephemeral Mobile QR-Code Wireless Mic Handoff

For mic-less university lab PCs, clicking **Use Phone QR** generates a single-use capability token ([src/VoicePractice/domain.mjs](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/VoicePractice/domain.mjs))—never exposing the student's **Amazon Cognito JWT** or AWS credentials to the mobile browser:

> **[INSERT IMAGE: docs/images/aws_warrior_v2_qr_handoff_diagram.png — Ephemeral Mobile QR-Code Handoff Architecture]**

```mermaid
graph TD
  A["1. Lab PC Browser: Click Use Phone QR"] --> B["2. VoicePractice Lambda: Store SHA-256 Pairing Token"]
  B --> C["3. Student Smartphone: Scan QR and Claim Session"]
  C --> D["4. DynamoDB: Atomic Single-Claim Lock and Scoped Mobile Token"]
  D --> E["5. Smartphone Browser: Hold Mic and Speak Answer Aloud"]
  E --> F["6. Bedrock AgentCore: Grade Transcript and Credit MP"]
  F --> G["7. Lab PC Browser: Refresh MP Wallet and Cast Cloud Arts"]
```

---

## 4. On-Device Gemma 4 WebAI, Streaming Voice Cast, Trilingual BGM & Co-op Teams

V2 layers modern browser AI, accessibility, and optional classroom multiplayer directly on top of the core single-player RPG—while keeping every AWS lab mission 100% playable in standalone Solo Mode (`/?solo=1` or `/tasks.html`):

- **Off-Thread Gemma 4 E2B WebAI NPC Chat (`web-game/v2/local-ai.js` + `local-ai-worker.js`)**: Desktop WebGPU browsers (`4 GB+` RAM; cleanly skipped on iOS/mobile to prevent browser OOM) download and cache **Gemma 4 E2B** locally in OPFS via `@litert-lm/core` and execute inference inside a **classic Web Worker** so the 3D scene stays fluid (`55+ FPS`), displaying a live `Gemma 4` / `Fallback` status indicator inside **Settings**. Press **`G`** near any of the 22 NPC guides (for both guests and signed-in players) for contextual AI conversations grounded in the NPC's persona, current realm, and chat history via typing or the **`🎤`** mic button. When Gemma 4 is unavailable, the chat box stays cleanly hidden and quests work seamlessly.
- **Dual-Engine Hands-Free Streaming Voice Cast (`🎤 Voice Cast`, `web-game/v2/voice-cast.js` + `local-stt.js`)**: Click **`🎤 Voice Cast`** on the right edge of the HUD for continuous streaming speech recognition (`EN`, `粵語`, `中文`)—choose between native **Browser Web Speech** and **100% Offline On-Device LiteRT.js (`SenseVoiceSmall` INT8, `231 MB` OPFS-cached Web Worker)** in **Settings → Speech Recognition Engine** (`Auto` uses Web Speech on Desktop Chrome/Safari/Edge and automatically enables LiteRT.js on **iOS/iPadOS Chrome `CriOS`**, while Windows/macOS/Linux users can also opt into offline LiteRT.js). Speak short battle-cry phrases like *"Cast Lambda lightning!"*, *"Drop Bedrock titan meteor!"*, or *「誓約勝利，發動極光聖劍！」* mid-battle, backed by fast keyword matching and a strict Gemma 4 JSON tool-call fallback.
- **Trilingual UI (`EN` / `zh-HK` / `zh-CN`), 5 CC0 Per-Scene BGM Tracks, Diagnostics & 2025 AWS Branding**: Live language switching across HUD, dialogs, Combat Guide, and portals (`i18n.js`), paired with 5 crossfading CC0 BGM tracks (`bgm.js`) featuring iPad/Safari audio unlock and Voice Practice ducking, the official **2025 AWS vector logo** (`aws-logo.svg`) in the header, a localized dismissible **Google Chrome recommendation banner** on non-Chrome browsers, and an optional live **Debug HUD** (`Settings → Graphics → Show debug HUD` or `?debug=1` with 1-click Copy JSON diagnostics).
- **Optional Real-Time Co-op Multiplayer, 4-Player Teams & Destructible World (`src/MultiplayerServer/`)**: Powered by ARM64 Node.js 22 **AWS Lambda MicroVMs** (up to 150 players across rooms — see [Part 7](https://builder.aws.com/content/3NdYVeIuVRJdsz3qsRUYeNDymhO/the-legend-of-aws-warrior-part-7-co-op-multiplayer-150-player-3d-rooms-on-aws-lambda-microvms)), students see teammates' live 3D heroes, color tints, weapons, raised shields, and Cloud Arts; form **4-player Teams** via 4-character invite codes with server-sanitized private cross-map **Team Chat**; and shatter **server-synced destructible world props** together.
- **Zero-PII Classroom Auth & AWS Account Freedom**: Replaces legacy static API keys with **Amazon Cognito Managed Login v2** (OAuth 2.0 PKCE `S256`, **1-click FIDO2 Passkeys**, and optional Zero-PII Amazon SES `EMAIL_OTP` — [Part 8](https://builder.aws.com/content/3NdZGLAs7cQ8FWoIMu4pBPatnWY/the-legend-of-aws-warrior-part-8-auth-and-admin-zero-pii-cognito-passkeys-ses-otp-and-admin-portal)), supporting both **AWS Academy Learner Lab (4h)** and **AWS Free Plan Cross-Account IAM Roles** ([Part 6](https://builder.aws.com/content/3NchGsJJ6n1ku6g7NjY7A1CLOKd/the-legend-of-aws-warrior-part-6-durable-grader-python-314-stateful-grading-and-zero-key-iam-roles)).

### Live Split-Screen Co-op Multiplayer Demo (4-Player Teams & Synced Cloud Arts)

<Youtube id="ehqubupAwFA" />

> **[INSERT IMAGE: docs/images/part5_v89_settings_gemma4.jpg — Settings Modal with Speech Recognition Engine Selector (Auto / Browser / On-Device LiteRT.js), Gemma 4 WebAI Status, Cantonese Voice Picker, Graphics Quality, Show debug HUD Toggle and 2025 AWS Logo]**

---

## 5. Tactical 3D Combat, Explicit Target Lock & Unified 28 Anime x AWS Cloud Arts

### 5.1 Responsive Two-Hand Controls, 3D Target Lock, 15 Weapons & Timed Perfect Parry

V2 uses ergonomic two-hand RPG controls (`WASD` move, `Shift` sprint, **`Space`** variable-height jump, **`LMB / J`** melee attack, **`RMB / K`** cast Cloud Arts, **`L`** block & Perfect Parry, **`U`** dodge roll, **`I`** or `[` `]` cycle Cloud Arts, **`O / P`** cycle all **15 melee weapons** and **5 shields**), paired with **5 predefined camera viewports** (`E` / `Shift+E` / middle-click reset):

- **Explicit 3D Target Lock (`Left-Click` monster · `Tab` cycle · `Q` toggle · `Esc` clear)**: Lock directly onto ground bosses or **high-altitude flying monsters** with a live 3D reticle and Target HUD. Forward beams and projectiles pitch cleanly in **full 3D (upward or downward)**—so you can blast flying wyverns out of the sky or rain *Aurora Excalibur* downward from a mountain peak!
- **Timed Perfect Parry (`L` within `0.25s` of impact)**: Negates **100% of damage** (including heavy boss hits) without guard break, reflects ranged spikes back for `2x` damage, triggers a procedural *Prism Parry* shock burst, and staggers melee attackers for `2.5s` (`+25%` counterattack bonus).
- **Close-Range 360-Degree Hit Guarantee (`web-game/v2/main.js`)**: Eliminates the classic 3D RPG blind spot where overlapping or long-reach monsters hit the player while short weapons whiff:

```javascript
// web-game/v2/main.js — findAttackTarget()
const closeRangeLeeway = 2.6 + (m.hitRadius ?? 0);
const effectiveReach = Math.max(weapon.reach, (m.attackRange ?? 0) + 1.0) + (m.hitRadius ?? 0);
if (dist > effectiveReach) continue;
const dot = dist < 0.001 ? 1 : forward.dot(delta.normalize());
const minDot = dist <= closeRangeLeeway ? -1.0 : dist < 2.2 ? -0.35 : 0.15;
```

### 5.2 All 28 Unified Anime x AWS Cloud Arts (`v20261230-173`)

Watch all **28 Cloud Arts (29 casts including both alternating 5-Art Ultimates)** back-to-back with live Web Audio SFX and Cantonese Web Speech TTS callouts:

<Youtube id="PNX1R4VDG3c" />

> **[INSERT IMAGE: docs/images/part1_v90_cinematic_arts_2x2.jpg — V2 Cloud Arts & 3D Combat Showcase: Fargate Blade Barrage, Upward 3D Dedicated Fiber Beam vs. Flying Wyvern, Aurora Excalibur Molten 3D Trench, and Step Functions Malevolent Shrine]**

#### What Makes V2 Cloud Arts Feel Like an Anime Boss Fight
- **MP-Driven `Ready` / `Base` / `Combos` / `Ult` Picker**: Select any affordable art in one click, cycle with `I` / `[` `]`, combine keys `3-7` + `RMB / K`, click **Cast** inside the Combat Guide, or speak it via **`🎤 Voice Cast`**. Every cast is atomically authorized on the server (`POST /voice/casts`), and multi-kill waves share one grading batch.
- **Real Walkable 3D Deformable Heightfield Craters & Molten Trenches (`v20261229-151` → `152`)**: Heavy ground-impact Cloud Arts such as **Bedrock Titan Meteor** and **Lake Formation Planetary Devastation** deform the live Three.js heightfield (`terrain.js`) to carve real **walkable 3D craters** (up to `4m` deep) that players and monsters can walk into and jump out of, while beam ultimates like **Aurora Excalibur** rip glowing molten trenches across the battlefield. Caster footing protection (`6u–9.5u`) and automatic `terrain.flattenRadius()` under Domain Expansions ensure Daodun never sinks underground even when opening a domain over an existing crater.
- **Elevation-Aware 3D Aiming & Synced Domain Expansion Sure-Hit Ranges**: Forward beams pitch dynamically in 3D toward locked ground or aerial targets, while Domain Expansions (**Step Functions Malevolent Shrine** at `72u` and **SageMaker Infinite Void** at `78u`) match their visual dome radius 1:1 with sure-hit damage ticks across every ground and flying enemy inside.
- **Automatic Cinematic Camera & Enemy VFX Isolation (`v20261230-153`)**: Casting any player Cloud Art pulls the camera into a tailored wide, aerial, or corridor beam angle (`computeMagicCameraPose()`) and smoothly fades static HUD panels (`body.magic-cinematic`) while keeping the anime technique banner and mission banners visible. Enemy AoE `"ward"`/`"seal"` attacks are explicitly tagged `cinematic: false` so monster spells never hijack the player's camera or flash the HUD.
- **Vivid Anime Palettes & Zero Lingering Black Floor Shadows**: Procedural shaders use `NormalBlending` (`fog: false, toneMapped: false`) so vivid colors pop sharply against daytime terrain, flying 3D prop debris shatters cleanly without dark flat scorch discs underneath, and every cast announces its Cantonese name via Web Speech TTS (`zh-HK` / `yue` with automatic Chinese fallback).
- **MIT Endorsement — [`00GameDevs-VFX-Library`](https://github.com/00vchannel/00GameDevs-VFX-Library)**: We warmly thank and endorse [`00vchannel/00GameDevs-VFX-Library`](https://github.com/00vchannel/00GameDevs-VFX-Library) (MIT License), whose zero-texture, zero-GLB procedural Three.js VFX inspired our WebGL1 / Three.js `r118.1` port powering *Astral Gate* portals, *Prism Parry*, *Thunder Strike*, and all **10 new AWS x 動漫 Cloud Arts** (`procedural-vfx.js` and `procedural-vfx-pack2.js`).

#### Rank B — Base Cloud Arts (5 Arts — 1 Rune Selected)

| # | Key | Cost / CD | Cloud Art (動漫 Style) | AWS Service | Combat Effect |
| - | - | - | - | - | - |
| 1 | `3` | `12 MP` / `12s` | **瞬式・事件雷切** (*Event-Driven λ*) | AWS Lambda | `90u` lightning bolt + Black Flash chaining across up to 3 targets (`4.8x` Power total) |
| 2 | `4` | `15 MP` / `20s` | **影分身・彈性軍勢** (*Auto Scaling Army*) | EC2 Auto Scaling | Five `1.85x` golden spectral clones charge `36u` in wide V-formation with Shadow Pools (`4.8x` Power / clone) |
| 3 | `6` | `15 MP` / `25s` | **結界術・私有雲界** (*Private Cloud Barrier*) | Amazon VPC | `14u` protective hexagonal dome for `8s` halving incoming damage and repelling intruders (`2.8x`) |
| 4 | `5` | `20 MP` / `45s` | **領域展開・無量儲存** (*Domain: Infinite Storage*) | Amazon S3 | `18u` full-reality S3 eclipse domain for `6s`: 6 slowing pulses + `Lv.2` final burst (`8.4x` Power) |
| 5 | `7` | `25 MP` / `60s` | **終式・跨區復甦** (*Cross-Region Recovery*) | Cross-Region DR | Restores `35% HP` instantly + drops a `12s` astrolabe failover anchor intercepting lethal / `<=25%` HP hits |

#### Rank A — Awakening Combos (10 Unique 2-Art Pairs · `9.0x-13.5x` Power)

| # | Keys | Cost / CD | Cloud Art (動漫 Style) | AWS Service | Visual & Coverage |
| - | - | - | - | - | - |
| 6 | `3+6` | `27 MP` / `25s` | **熾天覆七圓環・神盾天穹** (*Seven Rings of Aegis*) | AWS Shield Advanced | 7 upright rose-gold *Rho Aias* petal shields surging forward (`28u x ±10u`, `9.0x`, `Lv.2`) |
| 7 | `3+4` | `27 MP` / `20s` | **千刃・容器萬解** (*Fargate Blade Barrage*) | AWS Fargate | Liquid-gold *Gate of Babylon* portals firing an 18-blade volley (`58u x ±13u`, `9.6x`, `Lv.2`) |
| 8 | `4+6` | `30 MP` / `25s` | **神羅・負載天征** (*ALB Almighty Push*) | Elastic Load Balancing | Levitating hero + Chromatic *Shinra Tensei* repulsion dome (`32u`, `10.0x`, `Lv.2`) |
| 9 | `3+5` | `32 MP` / `45s` | **六眼審計・萬象追蹤陣** (*CloudTrail Audit Matrix*) | AWS CloudTrail | *Six Eyes* sacred-geometry cyber-rune audit domain (`34u`, `10.8x` + slow, `Lv.1`) |
| 10 | `4+5` | `35 MP` / `45s` | **氷河絕域・千年封存** (*Glacier Deep Archive*) | Amazon S3 Glacier | 12 crystalline *Frost Prism* spires + cracked ice arena (`34u`, `11.4x` + slow, `Lv.1`) |
| 11 | `5+6` | `35 MP` / `45s` | **天照・全知之眼** (*CloudWatch Omniscience*) | Amazon CloudWatch | 24 pitch-black *Amaterasu* flames + floating Mangekyō eye (`30u`, `12.0x` over `7s`, `Lv.1`) |
| 12 | `3+7` | `37 MP` / `60s` | **炎呼吸・邊緣瞬閃** (*CloudFront Edge Flash*) | Amazon CloudFront | Twin flame-thunder dragon helices + *Black Flash* (`66u x ±8u`, `12.3x`, `Lv.2`) |
| 13 | `4+7` | `40 MP` / `60s` | **水呼吸・無限串流斬** (*Kinesis Stream Slash*) | Amazon Kinesis | *Hokusai Ukiyo-e Water Breathing* sumi-e wave ribbons (`52u x ±13u`, `12.9x`, `Lv.2`) |
| 14 | `6+7` | `40 MP` / `60s` | **無限箭製・佇列連彈** (*Unlimited Queue Volley*) | Amazon SQS | Sky-dropping golden arrow barrage + gold ripple portal (`34u`, `12.9x`, `Lv.2`) |
| 15 | `5+7` | `45 MP` / `60s` | **王之寶庫・金鑰鎖鏈** (*Gate of KMS Chains*) | Amazon KMS | Liquid-gold portals + 14 binding encryption chains & ground seal (`36u`, `13.5x`, `Lv.2`) |

#### Rank S — Grand Awakening Combos (8 Unique 3-Art Trios · `14.4x-19.2x` Power · `Lv.2 Siege`)

| # | Keys | Cost / CD | Cloud Art (動漫 Style) | AWS Service | Visual & Coverage |
| - | - | - | - | - | - |
| 16 | `3+4+6` | `42 MP` / `25s` | **萬象一閃・千本部署陣** (*Thousand Deploy Blades*) | AWS CodePipeline | Swirling emerald *Senbonzakura* 36-blade tornado vortex (`36u`, `14.4x`) |
| 17 | `3+4+5` | `47 MP` / `45s` | **須佐能乎・容器魔神** (*EKS Susanoo Mecha*) | Amazon EKS | `3.8x` hero-aware cyan Susanoo colossus with cursed-flame aura (`42u`, `15.6x`) |
| 18 | `3+5+6` | `47 MP` / `45s` | **月牙天衝・威脅斷罪** (*GuardDuty Threat Nova*) | Amazon GuardDuty | Crimson-obsidian *Getsuga Tenshō* crescents + *Black Flash* (`72u x ±14u`, `15.6x`) |
| 19 | `4+5+6` | `50 MP` / `45s` | **時空回溯・快照結界** (*EBS Snapshot Time Rewind*) | Amazon EBS Snapshots | Dual celestial Roman-numeral clockwork astrolabes (`38u`, `16.4x` + heavy slow) |
| 20 | `3+4+7` | `52 MP` / `60s` | **地爆天星・資料湖封印** (*Lake Formation Planetary Devastation*) | AWS Lake Formation | *Chibaku Tensei* gravity dome rips 18 boulders skyward + 3D crater (`40u`, `17.0x`) |
| 21 | `3+6+7` *(or `3+5+7`)* | `52 MP` / `60s` | **天礙震星・基岩星隕** (*Bedrock Titan Meteor*) | Amazon Bedrock | Twin molten *Maximum Meteor* boulders + walkable 3D magma crater (`36u`, `17.5x`) |
| 22 | `4+6+7` *(or `4+5+7`)* | `55 MP` / `60s` | **萬象天引・星樞中轉** (*Transit Singularity*) | AWS Transit Gateway | Spinning Indigo-Cyan star-hub wormhole + 6 Transit spoke beams (`84u x ±13u`, `18.3x`) |
| 23 | `5+6+7` | `60 MP` / `60s` | **魔貫光殺・光纖專線** (*Dedicated Fiber Beam*) | AWS Direct Connect | Dual-helix violet-gold spiral plasma beam (`92u x ±8u`, `19.2x`) |

#### Rank SS — Mythic Finishers (4 Unique 4-Art Quartets · `22.0x-28.0x`) & Rank EX Ultimates (`87 MP` · `Lv.3 Cataclysmic`)

| # | Keys | Cost / CD | Cloud Art (動漫 Style) | AWS Service | Visual & Coverage |
| - | - | - | - | - | - |
| 24 | `3+4+5+6` | `62 MP` / `45s` | **誓約勝利・極光聖劍** (*Aurora Excalibur*) | Amazon Aurora | `92u` golden sky sword cleaves into a `112u` aurora beam + molten 3D trench (`22.0x`) |
| 25 | `3+4+6+7` | `67 MP` / `60s` | **虛式「茈」・毫秒爆裂** (*Dynamo Singularity*) | Amazon DynamoDB | Exclusive *Lapse Blue + Reversal Red → Hollow Purple* volumetric cannon (`118u`, `24.0x`) |
| 26 | `3+4+5+7` *(or `3+5+6+7`)* | `72 MP` / `60s` | **伏魔御廚子・無伺服器斬界** (*Step Functions Malevolent Shrine*) | AWS Step Functions | Full-reality blood abyss Domain Expansion + rising Torii shrine (`72u` sure-hit, `25.6x`) |
| 27 | `4+5+6+7` | `75 MP` / `60s` | **無量空處・全知星圖** (*SageMaker Infinite Void*) | Amazon SageMaker | Full-reality gravitational black hole cosmic Domain Expansion (`78u` sure-hit, `28.0x`) |
| 28a | `3+4+5+6+7` *(50%)* | `87 MP` / `60s` | **全域部署** (*Global Deployment*) | AWS Global Infrastructure | Four `6x` hero-aware Cloud Avatars + 24 sky pillars + three `128u` execution shockwaves |
| 28b | `3+4+5+6+7` *(50%)* | `87 MP` / `60s` | **地鳴・超大規模踏境** (*Hyperscale Rumbling*) | AWS Hyperscale Compute | Founding Titan skeletal ribcage + expanding wall of 16 `7.5x` steaming Colossal Titans across `128u` |

---

## 6. Continue the 12-Part Series

Now that you have toured the 7-realm open world, on-device Gemma 4 WebAI chat, Mobile QR mic handoff, and all 28 Anime x AWS Cloud Arts, dive under the hood into how we prevent students from jailbreaking the AI grader, grade real AWS labs at `$0` idle wait cost, and host 150-player Co-op rooms on Lambda MicroVMs:

- **Next Up — [Part 2: Zero-Trust Serverless Referee, Amazon Bedrock AgentCore Runtime & Single-Table DynamoDB](https://builder.aws.com/content/3LSIrGdoptFKZ6lJxQv2Vj4lwat)**
- **Full Series Index & Source Code:** [github.com/wongcyrus/The-Legend-of-AWS-Warrior](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior) (see [PLAYER_GUIDE.md](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/PLAYER_GUIDE.md) and [docs/blog/README.md](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/docs/blog/README.md))
