> **Series:** Part 5 of 12 in **[The Legend of AWS Warrior](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/tree/main/docs/blog)** ([Read live on AWS Builder Center](https://builder.aws.com/content/3NdXRpqU2d0OrNodoCtW80Rb1rj/the-legend-of-aws-warrior-part-5-3d-rpg-labs-playing-real-aws-labs-trilingual-ui-and-cc0-bgm)) — following [Part 3 (Autonomous Question Generation with Loop Engineering & Strands)](https://builder.aws.com/content/3LSP4dVRXYqj236nRRP5a47qTce/the-legend-of-aws-warrior-part-3-gen-question-autonomous-aws-question-bank-generation-with-loop-engineering-strands-multi-agent-graphs-harness-plugins-and-live-opentelemetry-tracing) and [Part 4 (Question Quality with Strands Structured Output & Source-Backed Review)](https://builder.aws.com/content/3LSRqBuiRFZaivQuYlBBIAloBUc/the-legend-of-aws-warrior-part-4-question-quality-from-valid-json-to-better-drafts-with-strands-structured-output-and-source-backed-review).

**By Cyrus Wong**
*AWS AI Hero | AWS AI User Group Hong Kong Leader | Programme Leader of Higher Diploma in Cloud and Data Centre Administration (IT114115), Hong Kong Institute of Information Technology (HKIIT)*

> **Summary:** Traditional cloud labs ask students to read a static PDF, juggle five browser tabs, and stare at a plain-text pass/fail log. This post walks through what it actually feels like to play real hands-on AWS missions inside **[The Legend of AWS Warrior V2](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior)** — from customizing your hero & color tint inside an offline-ready, trilingual (`en` / `zh-HK` / `zh-CN`) **7-realm 3D Action RPG** with per-scene CC0 background music, to taking quests from **22 roaming NPC guides** (with optional on-device **Gemma 4 WebAI** chat), tackling **Challenge Mode (100% marks)** vs. an optional **Console-only Detailed Guide (-50% marks)** in your own AWS account, and unleashing **28 AWS × Anime Cloud Arts** (including hands-free **Voice Cast**) to slay a monster and trigger automated Python `pytest` grading.

![The Legend of AWS Warrior V2 — Playing Hands-On AWS Missions in a 3D Action RPG](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/aws_warrior_v2_blog_part5_cover.jpg)

---

## 1. Why Cloud Lab Checklists Put Students to Sleep (and What Happens When a Boss Fight Grades Your AWS Account)

Every cloud educator knows the classroom pattern: you hand out a 6-page lab worksheet, students open the AWS Management Console, open a separate submission portal, open another tab for error logs, lose track of when their 4-hour Learner Lab session expired, and treat every lab like a chore to finish as quickly as possible.

Now imagine flipping that loop upside down:

- You drop directly into a **7-realm 3D Action RPG** right at the root URL `/` — no launcher, no install, and no external CDN hiccups on crowded classroom Wi-Fi (`≈14 MB` total downloadable assets, `≈5.2 MB` for all 3D models combined).
- You customize your name, hero, and synced color tint on the **Choose Your Warrior** start screen, then sprint up to a glowing **golden NPC guide** in **Cloudlands Village**, **Frostpeak Highlands**, **Sunspire Desert**, **Forgotten Vault**, **IAM Citadel**, **Bedrock Foundry**, or **Edge Archipelago** and press **`G`**. Behind the scenes, AWS CloudFormation spins up a live, randomized challenge inside *your own* AWS account while an elapsed-vs-expected timer streams progress across the top of your screen.
- You jump into your real AWS account — using the **AWS Management Console, AWS CLI, SDK (`boto3`), AWS CDK, Terraform, or CloudFormation**, whichever tool you prefer — to build, reconfigure, or debug real AWS infrastructure.
- Then you return to the 3D world, draw a Claymore or weave a multi-art **Anime × AWS Cloud Art**, and **defeat any monster to submit your work for live Python (`pytest`) grading**.
- Pass the check, and you earn more than a checkmark in DynamoDB: you immediately receive server-authoritative **`+20 MP`** (fueling bigger Cloud Arts), **`+20 Max HP`**, **`+5 Power`**, **`+100 XP`**, a full heal, a newly repaired village building, and progress toward glowing emerald, gold, and crystal weapon finishes.

<Youtube id="a_T3fhCvqWM" />

*(Watch the full **V2 Flagship Walkthrough** above — covering live fail-then-pass AWS account grading, Bedrock Voice Q&A + Stealth, hands-free Local Voice Cast, 3D target lock, and walkable 3D craters — or open directly on YouTube: [https://youtu.be/a_T3fhCvqWM](https://youtu.be/a_T3fhCvqWM) · [Earlier Hands-On Lab Demo](https://youtu.be/WotO9UelefM).)*

---

## 2. Anatomy of One Complete AWS Mission Playthrough

Everything in AWS Warrior V2 is engineered around a **Zero-New-Tab Quest Loop**: students stay inside the 3D game for authentication, AWS account connection status, mission briefs, live CloudFormation progress, combat grading, interactive `pytest-html` reports, and marks — leaving the game *only* to build inside their real AWS Console or terminal.

![3D RPG AWS Mission Gameplay Loop](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/aws_warrior_v2_part5_rpg_mission_loop_diagram.jpg)

```mermaid
flowchart LR
    Enter["1. Choose Warrior & Connect AWS<br/>(Cognito + Learner Lab or Role)"] --> Guide["2. Approach Golden NPC<br/>(Press G across 7 Realms)"]
    Guide --> Setup["3. Async CFN Setup<br/>(Live Timer & Busy Lockout)"]
    Setup --> Build["4. Build / Modify / Debug<br/>(Real AWS Account B)"]
    Build --> Fight["5. Slay Any 3D Monster<br/>(Triggers Live pytest)"]
    Fight --> Result{"Grader Verdict"}
    Result -->|PASS| Reward["+20 MP, +20 HP, +5 Power<br/>Marks Saved & Village Repaired"]
    Result -->|NEEDS FIX| Report["In-Game pytest-html Report<br/>Fix in AWS & Slay Again"]
    Report --> Build
```

Let's examine each stage of the classroom journey and the engineering details that keep it resilient under real lecture-hall pressure.

---

### Stage 1: Instant Bare-Domain Entry, Offline Wi-Fi Resilience & Unified AWS Status

Conference Wi-Fi and university lecture halls routinely drop external CDNs when 40 students load a 3D web app at the same second. AWS Warrior V2 removes every piece of first-load friction:

- **Direct `/` Entry, 2025 AWS Branding & Offline Wi-Fi Resilience**: Visiting the bare CloudFront root `/` boots `game-v2.html` directly (sporting the official **2025 AWS vector logo** at `web-game/resources/branding/aws-logo.svg` alongside HKIIT/IT114115 badges and a localized, dismissible **Google Chrome recommendation banner** for non-Chrome browsers) — no landing-page detour. All `Three.js r118.1` modules are vendored locally, cached by an offline-first Service Worker ([`web-game/sw.js`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/sw.js)), and paired with idle background pre-warming (`warmOfflineMapAssets()`) for regional 3D monster models.
- **Unified Cognito Sign-In & Top-Bar AWS Status Button**: Players can freely roam, battle monsters, and explore AWS service plaques before signing in. Once signed in via **Amazon Cognito Managed Login** (passwordless Passkeys, optional Email OTP, or admin-provisioned accounts — covered in [Part 8](https://builder.aws.com/content/3NdZGLAs7cQ8FWoIMu4pBPatnWY/the-legend-of-aws-warrior-part-8-auth-and-admin-zero-pii-cognito-passkeys-ses-otp-and-admin-portal)), a single unified top-bar **Account** button displays live AWS connection state right inside the button label:
  - **`Connect AWS`**: Signed in, ready to bind an AWS Academy Learner Lab or Cross-Account IAM Role.
  - **`AWS: ≈3h 20m`** *(emerald, shifting to amber near expiry and red on expiry)*: Fresh 4-hour AWS Academy credentials verified live via `sts:GetCallerIdentity` on startup, save, tab focus return, and periodic checks — so students never waste 10 minutes debugging a phantom permissions error after a Learner Lab timeout.
  - **`AWS: Role ✓`**: Zero-key Cross-Account IAM Role bound to an AWS Free Plan or sandbox account (never expires; fresh 1-hour STS tokens minted on every grading run — detailed in [Part 6](https://builder.aws.com/content/3NchGsJJ6n1ku6g7NjY7A1CLOKd/the-legend-of-aws-warrior-part-6-durable-grader-python-314-stateful-grading-and-zero-key-iam-roles)).
  - **`Reconnect AWS`**: Immediate visual cue when temporary credentials expire or an instructor unbinds an exhausted sandbox account.
- **Extensible Trilingual UI (`en` / `zh-HK` / `zh-CN`)**: A single top-bar language picker switches the entire 3D HUD, minimap, Quest Card, Task briefs, My Marks, Combat Guide, and Account modals instantaneously between **English**, **Traditional Chinese (`zh-HK`)**, and **Simplified Chinese (`zh-CN`)**.

![AWS Warrior V2 3D Cloudhaven Village HUD live-switched to Traditional Chinese with 6-portal 7-realm minimap, 28 Cloud Arts, Voice Cast, and Astral Gate](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part5_v89_village_7realms_zhhk.jpg)
*Live 3D Cloudlands Village HUD in Traditional Chinese (`繁中`): updated **7-realm minimap** showing all 6 glowing Astral Gate portals, **`可用 (28)`** unified Cloud Arts picker, **`Voice Cast`** button, swirling northern Astral Gate, and roaming guide callout.*

---

### Stage 2: 22 Walkable NPC Guides Across Seven Realms (Anti-Camping Meets Lazy Biome Kits & Gemma 4 WebAI)

In early prototypes, students parked in front of a single village NPC for the entire semester, clicking the same character ten times in a row without ever crossing a travel gate into the wider world.

Now the Cloudlands host **22 roaming NPC guides** across **seven distinct realms** connected by **6 glowing Astral Gate portals** around Cloudlands Village (with the three newest biomes — **IAM Citadel**, **Bedrock Foundry**, and **Edge Archipelago** — lazy-loading their Kenney CC0 3D architecture kits on first visit so initial boot stays fast) and **302 interactive AWS service plaques**:

| Realm | Roaming NPC Guides | Biome Architecture & Theme | Portal from Village |
| - | - | - | - |
| **Cloudlands Village** | **4 Village Guides** (`peasant_girl`, `Knight`, `Castle Guard`, `Robot`) | Safe central village hub, 3 hidden cosmetic caches, **Crystal Warden** boss & 6 Astral Gates | Central Hub |
| **Frostpeak Highlands** | **3 Highland Rangers** (`Mountain ranger`, `Glacier architect`, `Frostpeak sage`) | **Highland Tailwind** (`+20%` speed in north), **Frostpeak Titan** boss | NW Gate |
| **Sunspire Desert** | **3 Desert Wayfinders** (`Desert wayfinder`, `Oasis cartographer`, `Sunspire oracle`) | **Sunspire Oasis** (`+4 HP/s` healing), **Sunspire Overlord** boss | NE Gate |
| **Forgotten Vault** | **3 Vault Scholars** (`Vault scholar`, `Archive sentinel`, `Sanctum keeper`) | **Compute Overclock** (`+20%` melee attack speed), **Vault Nightlord** boss | South Gate |
| **IAM Citadel** *(New)* | **3 Security Guides** (`Citadel warden`, `Policy scribe`, `Vault sentinel`) | Lazy-loaded Kenney CC0 fortress & banner kit, AWS security/IAM hub | SW Gate |
| **Bedrock Foundry** *(New)* | **3 GenAI Guides** (`Model architect`, `Agent smith`, `Inference keeper`) | Lazy-loaded industrial foundry kit, serverless AI & Bedrock plaques | SE Gate |
| **Edge Archipelago** *(New)* | **3 Edge Guides** (`Harbor captain`, `Edge navigator`, `Stream courier`) | Lazy-loaded sunlit harbor/island kit, CloudFront & edge networking plaques | North Gate |

Every guide follows two crisp visual and interaction rules:

1. **Golden Marker = Mission-First (`G`)**: Approach any guide glowing with a **golden beacon** (also marked as golden dots on your minimap) and press **`G`** (or click the guide / click **`G Get task`**). The game immediately starts and opens your AWS mission — no slow cutscene blocks you when you are ready to build.
2. **Emerald Marker = Cooldown + Non-Blocking RPG Dialogue (`#rpg-dialogue`) & Optional Off-Thread Gemma 4 WebAI Chat**: Once you complete or skip a guide's mission, that exact `<mapId>:<guideName>` guide turns **emerald green** and enters a **DynamoDB-backed 30-minute cooldown** (auto-unlocking early once guides wrap around across realms). Talking to an emerald guide — or talking as a guest — opens the non-blocking **bottom-center RPG dialogue bar (`#rpg-dialogue`)** packed with AWS architecture tips. On desktop WebGPU browsers (`4 GB+` RAM), the optional on-device **Gemma 4 E2B WebAI** model (`@litert-lm/core`, OPFS cache-first) runs inside an off-thread classic Web Worker (`local-ai-worker.js`) so the 3D scene stays smooth (`55+ FPS`) while unlocking real two-way typing + `🎤` voice conversations with persona, realm, and chat-history context (cleanly hiding the chat input on unsupported or mobile devices).

![Real 3D captures of the three newest realms: IAM Citadel, Bedrock Foundry, and Edge Archipelago](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part5_v89_3_new_biomes.jpg)
*The three newest lazy-loaded realms in action: **IAM Citadel** (with its MIT-ported swirling Astral Gate portal), **Bedrock Foundry** (`"Serverless AI via Bedrock!"`), and **Edge Archipelago** (`"Cache at the edge with CloudFront!"`).*

---

### Stage 3: Zero-Confusion Async Setup & Cleanup Banners (Plus Strict NPC Busy Lockout)

Spinning up real CloudFormation stacks for `modify` and `debug` labs takes 15–60+ seconds. If the UI goes quiet — or lets an impatient student click the NPC three more times — race conditions follow. AWS Warrior V2 makes every asynchronous cloud operation transparent and mistake-proof:

- **Instant Audio + Live Elapsed-vs-Expected Wait Banners (`SETTING UP...` / `CLEANING UP...` / `GRADING...`)**: The moment you trigger setup, reset/skip cleanup, or monster-kill grading, the game plays the `gradingStart` cue and displays a live top-center banner showing **elapsed time against each mission's live-measured expected duration** (for example `12s / ≈35s`, transitioning smoothly to `42s (est. ≈35s)` on overtime, or falling back to a clean stopwatch when unmeasured) while streaming real-time CloudFormation resource events over WebSocket.
- **Non-Overlapping HUD Stacking**: Top-center notifications stack dynamically using CSS `:has()` and live `--mission-banner-bottom` measurement (**Mission Banner** → **Cloud Art Name** → **Co-op Toasts**) so background setup or grading banners never cover spell names or co-op kill callouts.
- **Strict NPC Busy Lockout — Without Blocking Nearby Voice Signs (Plus Voice Task Stealth)**: All `G` NPC interactions strictly require close proximity (`12` units for guides) even when a mission is active — away from a guide, click **Mission details** on the Quest Card to reopen instructions from anywhere. While any AWS operation (`setup`, `cleanup`, or `grading`) is running, the bottom action bar disables **`G Get task`** and updates its label to **`Setting up...`**, **`Cleaning up...`**, or **`Grading...`**, paired cleanly with DynamoDB `WebSocketExecutionGuardTable` leases on the backend. Closing the banner to keep fighting preserves the running clock, and clicking an NPC simply re-surfaces the live progress banner instead of firing duplicate WebSocket requests. Meanwhile, walking directly in front of any **AWS Service Sign** (`7.5` units facing the plaque) while a background lab operation runs lets pressing **`G`** prioritize the closer sign and launch **Voice Practice** immediately — and **Voice Task Stealth** ensures nearby monsters cannot see or attack the hero while practicing oral AWS answers for extra MP.

![Live SETTING UP top banner streaming CloudFormation progress with elapsed-vs-expected timer, disabled G Setting up lockout, and Quest Card wait-time pill](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part5_screen_03_live_setup_banner.jpg)
*Live asynchronous CloudFormation setup inside the 3D world: elapsed-vs-expected timer, streaming stack events, disabled `G Setting up...` lockout on the action bar, and per-phase timing estimates on the Quest Card.*

- **Two-Tier Challenge Mode (`100% Marks`) vs. Console-Only Detailed Guide (`-50% Marks`) & Copy Chips**: Once setup finishes, the **AWS Task Instructions** modal (`#task-dialog`) opens by default in **`Challenge Mode · 100% Marks`** (`20` pts Beginner, `40` pts Intermediate, `60` pts Advanced) — presenting the scenario, target resource names, and success criteria without spoiling step-by-step clicks, alongside compact **`Est. wait: Setup · Check · Cleanup`** timing summaries, highlighted one-click **Copy** chips on every randomized AWS resource name so students never lose marks to a typo, and task-only font-size controls (`A−`, `100%`, `A+`, `Default`). Stuck and want step-by-step guidance? Click **`Unlock Detailed Guide (-50% Marks)`** and confirm inside `#confirm-dialog` (which explains that the `-50%` cap is permanent across Reset, Skip, and Reset All Marks unless cleared by an instructor) to switch between **`Challenge | Detailed Guide`** tabs. Each Detailed Guide follows a **Console-only 3-section structure** (`Diagnosis`/`Overview`, `Step-by-Step Guide (AWS Management Console)`, `Verify Before Submitting`) without copy-paste CLI solution scripts, while still awarding `50%` complexity marks (`10/20/30` pts) plus full **`+20 MP` / `+100 XP`** RPG combat rewards on pass.

![AWS Task Instructions dialog for Debug Lambda Writer to Amazon DynamoDB showing Est. wait summary, font-size controls, one-click Copy chips, and separated Reset/Skip controls](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part5_screen_04_task_brief_dialog.jpg)
*The AWS Task Instructions dialog for `003_lambda_dynamodb_debug`: per-phase `Est. wait` summary, `A− / 100% / A+ / Default` readability controls, highlighted one-click Copy chips for randomized AWS names, and physically separated Reset/Skip controls.*

---

### Stage 4: Real AWS, Three Mission Archetypes & Zero Tool Lock-In

Every task executes inside the student's real AWS account (AWS Academy Learner Lab or AWS Free Plan Cross-Account Role) and belongs to one of **three real-world engineering archetypes**:

| Archetype | What CloudFormation Pre-Builds on Turn 1 | What the Student Actually Does |
| - | - | - |
| **1. Create** | Nothing (`setup` is empty) | Build a brand-new AWS resource from scratch (for example, create a randomized Amazon SQS queue with exact retention and visibility settings). |
| **2. Modify** | A working but misconfigured resource | Inspect an existing resource and remediate its configuration (for example, fix an SQS queue whose `VisibilityTimeout` was provisioned too low at `10` seconds up to `60` seconds). |
| **3. Debug** | A broken multi-service integration | Diagnose why a live system fails (for example, a Lambda order writer whose `TABLE_NAME` environment variable points to the wrong DynamoDB table), fix the root cause, and prove it works when the grader fires live challenge traffic. |

Crucially, **instructions are 100% tool-agnostic**. Because the grader inspects live AWS resource state directly through `boto3` (and invokes live workloads for `debug` tasks), students can solve any mission with the **AWS Management Console**, the **AWS CLI** or **`boto3` SDK**, or **Infrastructure as Code** (**AWS CDK**, **Terraform**, or **CloudFormation**).

---

### Stage 5: Slay a Monster to Grade! (Combat, Timed Perfect Parry, 28 Cloud Arts & 6 Heroes)

Once your AWS resources are ready, you do not click a gray "Submit Assignment" button — **you jump back into the Cloudlands and defeat any monster**:

- **15 Melee Weapons, 5 Shields, 3D Target Lock & Timed Perfect Parry**: Move with `WASD`, sprint with `Shift`, leap up climbable mountains, desert pyramids, and towers with **`Space`** (hiding rare **Summit Easter Eggs** on the peaks!), attack with **`LMB / J`**, dodge with **`U`**, and swap freely (`O / P`) between fast blades (`Dagger`, `Cutlass`, `Scimitar`), balanced axes and maces, and heavy long-reach weapons (`Spear`, `Claymore`, `Hammer_Double`, `Scythe`). Lock onto ground bosses or **high-altitude flying monsters** (Maps 2–7) using **`Left-Click`**, **`Tab`**, **`Q`**, and **`Esc`** so beams and projectiles pitch cleanly in 3D. Hold **`L`** to block frontal attacks — or press **`L` within `0.25s`** of impact to trigger a **Timed Perfect Parry** that negates even heavy boss strikes with zero guard break, reflects desert Cactus spikes back for **`2×` damage**, and staggers melee attackers for `2.5s` (**`+25%`** bonus counter-damage).
- **MP-Driven Cloud Arts (`Ready` / `Base` / `Combos` / `Ult` + `I`/`[`/`]` + `🎤 Voice Cast`) & Walkable 3D Craters**: No combo memorization required — the **`Ready`** tab automatically filters all **28 unique Anime × AWS Cloud Arts** (`5` Rank B Base + `10` Rank A 2-Art + `8` Rank S 3-Art + `4` Rank SS 4-Art + `1` Alternating Rank EX 5-Art Ultimate) to what your earned MP wallet can cast right now. Press **`I`** (or **`[` / `]`**) to cycle affordable arts, speak hands-free with **Voice Cast** (`EN` / `粵語` / `中文`, supporting both native **Browser Web Speech** and **On-Device LiteRT.js `SenseVoiceSmall`** offline STT for iOS Chrome and Windows/macOS/Linux), click a card to arm and cast via **`RMB / K`** — or toggle all 5 runes (`3`–`7`) to unleash the alternating 5-Art Ultimates: **Global Deployment / 全域部署** (`4×` purple `6×`-scale Cloud Avatars) and **Hyperscale Rumbling / 地鳴・超大規模踏境** (`7.5×`-scale Colossal Titans)! Heavy impact spells carve **real walkable 3D heightfield craters & molten trenches**, while Domain Expansions (**Step Functions Malevolent Shrine** `72u`, **SageMaker Infinite Void** `78u`) automatically flatten craters underfoot and deal sure-hit damage across their entire dome.
- **Procedural 3D VFX Attribution (`00GameDevs-VFX-Library`, MIT License)**: Three core effects (*Astral Gate* portals, *Prism Parry* shield bursts, and *Thunder Strike* lightning) plus our **10 newest AWS × 動漫 Cloud Arts** (*Shield Advanced*, *S3 Glacier*, *Kinesis*, *CloudTrail*, *SQS*, *KMS*, *CodePipeline*, *GuardDuty*, *Transit Gateway*, and *Direct Connect*) were adapted to **Three.js `r118.1`** (zero textures, zero GLBs) with gratitude and endorsement for [`00vchannel/00GameDevs-VFX-Library`](https://github.com/00vchannel/00GameDevs-VFX-Library).
- **Zero-Stress Auto-Revive & Background `GRADING...`**: Defeated by the Frostpeak Titan right before grading? Your warrior automatically revives in Cloudhaven Village with full HP after a brief recovery pause (or immediately via `Space`), keeping your active AWS mission intact. The moment a monster falls, the top-center **`GRADING...`** banner starts ticking while Python `pytest` checks your Account B resources — with optional desktop notifications if you switch tabs.

#### Choose Your Warrior Start Screen, 6 Playable Heroes & Synced Color Tints

Instead of cluttering the HUD with a permanent hero switcher, players pick their display name (`2–20` chars), one of **6 distinct warriors**, and **8 synced `heroColor` tint presets** with a live rotating 3D preview on the **Choose Your Warrior** start screen (`web-game/v2/character-setup.js`, editable or resettable anytime in **Settings → Edit Character / Reset Character & Settings**). Every hero-dependent spell (`MagicEffects` in [`web-game/v2/magic-effects.js`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/v2/magic-effects.js)) dynamically clones, animates, and proportionally wraps your active hero using `Box3` bounds and separate `skinning: false` weapon/shield materials:

![Choose Your Warrior start screen with live 3D rotating preview, 6 heroes, and 8 color tint presets](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part5_v89_character_setup.jpg)
*The **Choose Your Warrior** start screen (`character-setup.js`): live rotating 3D preview of `🔪 我的刀盾`, 2–20 char display name, 6 playable heroes, and 8 color tint presets synced to teammates in Co-op.*

| Hero Selector | Character & License | Gear Mounts & Hero-Aware VFX |
| - | - | - |
| **`🔪 我的刀盾`** *(Default)* | Original procedural Three.js bread-loaf Doge-frog warrior ([`daodun-model.js`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/v2/daodun-model.js)) | Procedural stainless-steel Chef's Knife for `Sword`, all 15 weapons & 5 shields, proportional Shadow Clones, `6×` Avatars, `7.5×` Titans & `3.8×` Susanoo Mecha |
| **`🐕 柴犬` / `🐺 哈士奇` / `🦊 靈狐`** | Quaternius 3D Shiba Inu, Husky & Fox (`CC0 1.0 Public Domain`) | Mouth-held weapons (`Head`) with leap-and-forward-slash kinematics + flank-mounted shields (`Torso2`) + skinned hero-aware Ultimates |
| **`🤖 機甲`** | Expressive Cloud Mecha (`RobotExpressive.glb`, `CC0 1.0`) | Articulated `Palm2R` weapon grip + `Palm2L` outward-facing shield |
| **`🛡️ 騎士`** | Classic Cloud Knight (`castle_guard_01.fbx`) | `RightHandIndex1` weapon grip + `LeftHand` shield mount |

---

### Stage 6: Per-Scene CC0 Background Music, 40 Kenney SFX & Localization Architecture

Audio and localization turn a browser lab tool into a game students actually want to keep open during class:

- **Per-Scene & Boss CC0 Background Music ([`web-game/v2/bgm.js`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/v2/bgm.js))**: Five bundled `CC0 1.0 Public Domain` MP3 tracks under `web-game/resources/bgm/` crossfade automatically across *Cloudhaven Village*, *Frostpeak Highlands*, *Sunspire Desert*, *The Forgotten Vault*, and **Boss / Super-Monster** combat. The engine normalizes each track's gain against its measured RMS loudness (`55%` default volume), ducks BGM smoothly during Voice Practice microphone capture, deduplicates in-flight loads across rapid movement keys, and handles iPadOS/iOS Safari quirks (`touchstart`/`touchend`/`click` unlocks, `navigator.audioSession.type = "playback"`, `"interrupted"` `AudioContext` resume, and callback-style `decodeAudioData` fallback).
- **40 Bundled CC0 Kenney.nl Sound Effects ([`web-game/v2/audio.js`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/v2/audio.js))**: Sword swings, axe cleaves, perfect parry clangs, ultimate casts, `gradingStart` hums, and `missionPass` fanfares play locally with hybrid Web Audio fallback, sharing the top-bar **`Sound: On / Off`** master mute alongside independent SFX (`45%`) and BGM (`55%`) sliders inside **Settings**.
- **One-JSON-File Localization ([`web-game/v2/i18n.js`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/v2/i18n.js))**: Declarative `data-i18n*` HTML bindings and `Game.tr(key, params, fallback)` load flat locale JSON bundles (`en.json`, `zh-HK.json`, `zh-CN.json`), enforced by [`web-game/tests/i18n.test.mjs`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/web-game/tests/i18n.test.mjs) for **100% key parity** and `{placeholder}` consistency across all portals.

![Updated Settings modal showing Speech Recognition Engine selector, Voice STT status, Edit Character, Gemma 4 WebAI status, Quality, Camera view, and Show debug HUD toggle](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part5_v89_settings_gemma4.jpg)
*Updated in-game **Settings** modal: Cantonese/English voice picker, **Speech Recognition Engine** (`Auto` / `Browser Web Speech` / `On-Device LiteRT.js`), **Edit Character** / **Reset Character & Settings**, live **Gemma 4 WebAI** status indicator, Quality & Camera view selectors, and the **Show debug HUD** diagnostics toggle (alongside the new **2025 AWS logo** in the top header).*

#### Add a New Language (for Example, `ja` or `ko`)

```javascript
// 1. Register the locale in web-game/v2/i18n.js
export const SUPPORTED_LANGUAGES = [
  { code: "en", label: "EN" },
  { code: "zh-HK", label: "繁中" },
  { code: "zh-CN", label: "简中" },
  { code: "ja", label: "日本語" }, // add new locale entry
];

// 2. Copy web-game/v2/locales/en.json -> web-game/v2/locales/ja.json
//    and translate values while keeping every {placeholder} intact.
```

#### Run i18n, BGM & Frontend Regression Tests

```bash
# Verify 100% key parity across locales + HTML data-i18n bindings + iPad Safari BGM resume
node --test web-game/tests/i18n.test.mjs web-game/tests/bgm.test.mjs

# Run the full frontend unit test suite (560 tests)
node --test web-game/tests/*.test.mjs
```

---

### Stage 7: Instant RPG Rewards on PASS, In-Game Reports on FAIL & One-Tab `My Marks`

When the WebSocket grading response arrives, the payoff is immediate:

#### When Your AWS Architecture Passes (`PASSED ✓`)
- **Immediate Character Progression**: Server-authoritative **`+20 MP`** (credited directly to your DynamoDB wallet up to `100 MP`), **`+20 Max HP`** (up to `300`), **`+5 Power`** (up to `150`), **`+100 XP`**, and full HP restoration.
- **Living World Progression & Lab Pack Mastery Celebration 🏆**: Each newly passed AWS mission repairs one of the six damaged houses in **Cloudhaven Village** and unlocks cosmetic weapon finishes. Passing the **final mission** in your active Lab Pack immediately erupts with a **3D golden particle burst**, floating **`LAB PACK MASTERED! 🏆`** text, a triumphant `missionPass` fanfare, a green **`PACK COMPLETE 🏆`** top banner, and an **`ALL MISSIONS COMPLETE 🏆`** summary modal with one-click **View My Marks**.

![3D monster combat victory with emerald level-up burst, floating reward text, live PASSED banner, updated HP/Power/XP HUD, and PASSED Quest Card](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part5_screen_05_combat_and_rewards.jpg)
*Slaying a monster triggers live `pytest` grading in your AWS account — passing immediately erupts in an emerald particle burst with `+20 Max HP`, `+5 Power`, `+100 XP`, `+20 MP`, and a full heal reflected across the HUD and banner.*

#### When Something Needs Fixing (`NEEDS FIX ✕`)
- **Distinct `Open Task` & `View Report` Actions**: Failure banners clearly separate **`Open Task`** (reopen mission instructions) from **`View Report`** (inspect exact failing `pytest` assertions).
- **Interactive `pytest-html` v4.2.0 Reports Inside `#report-dialog`**: Clicking **View Report** opens the expandable `pytest-html` S3 report inside a cross-origin sandboxed modal — no tab clutter and full stack traces so students immediately see which AWS property failed (for example `assert 10 == 60`). Fix the setting in AWS, slay another monster, and retry as many times as needed.
- **Mistake-Proof Reset & Skip Controls**: **Reset task** and **Skip task** sit physically separated on the far left of the mission footer (far away from **Close**) behind a native `<dialog id="confirm-dialog">` (`Cancel` focused by default).

#### One-Tab Progress Tracking in `My Marks` & Zero-3D Exam Portals
- **AWS Labs Tab**: Scoped cleanly to your active Lab Pack, listing awarded vs. full complexity marks (for example `20 / 20` in Challenge Mode, or `10 / 20` with a **`Guide (-50%)`** badge when the Detailed Guide was unlocked) and freshly re-signed **View Report** links that never suffer `403 ExpiredToken` errors later in the semester, plus **resolved-failure suppression** that hides stale `"Last failed check"` banners once you pass.
- **Voice Scores Tab**: Tracks trilingual (`en-US`, `zh-HK`, `zh-CN`) AWS service Read-Aloud (`5/10/15 MP`) and Oral Q&A (`10/20/30 MP`) scores with instant local search and status filters — plus a typed **`RESET`** guard before wiping marks.
- **Zero-3D Exam & Standalone Portals (`/tasks.html`, `/marks.html`)**: For zero-WebGL devices or Exam Mode (`-c mode=exam`), vanilla `/tasks.html` and `/marks.html` share the exact same Cognito session, AWS connection modes, Lab Pack switcher, and Python 3.14 Durable Grader backend with zero 3D engine overhead.

![Zero-tab My Marks modal over the 3D world showing AWS Labs and Voice Scores tabs, Lab Pack scope, passed missions, and View Report buttons](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/part5_screen_06_marks_and_report.jpg)
*Zero-tab progress tracking in `My Marks`: inspect passed AWS Labs scoped to your active Lab Pack, open freshly signed `pytest-html` reports in-game via **View Report**, or switch to **Voice Scores** without leaving the 3D world.*

---

## 3. Classroom Design Lessons That Actually Matter

After running AWS Warrior V2 with real higher-diploma cloud engineering cohorts, four design lessons stand out above visual flair:

1. **Tight Feedback Loops Beat Long Worksheets**: Seeing **`SETTING UP...` → Copy Chip → Fix in AWS → Slay Monster → `GRADING...` → In-Game `View Report` or `+20 MP` + Village Repaired** keeps students in flow and turns debugging into an engaging cycle.
2. **Engineer for Classroom Friction**: Offline Service Worker caching + vendored Three.js defeats congested lecture-hall Wi-Fi; lazy-loaded Kenney biome kits keep the **7-realm** world lightweight (`≈14 MB` total); live AWS status pills eliminate mystery credential expirations; strict NPC busy lockout and separated `#confirm-dialog` guards prevent double-clicks and accidental resets; and 30-minute DB-backed NPC cooldowns encourage exploring all seven realms instead of camping in one spot.
3. **Real Cloud Engineering First, RPG Cosmetics Second**: Hero models, village repairs, BGM, and Cloud Arts sustain engagement — **but marks only ever come from verified live AWS resources in the student's own account**, using whichever tool (Console, CLI, SDK, or IaC) they choose.
4. **Seamless Co-op & Security Upgrade Path**: Enabling `-c multiplayer=true` lets up to 150 classmates battle together in real time while every audio/graphics/camera control (`E` / `Shift+E` viewports) stays tidy inside **Settings** — backed by the 5-layer Safe Solo circuit breaker in [Part 7](https://builder.aws.com/content/3NdYVeIuVRJdsz3qsRUYeNDymhO/the-legend-of-aws-warrior-part-7-co-op-multiplayer-150-player-3d-rooms-on-aws-lambda-microvms).

---

## 4. Explore the Project & Continue the Series

| Resource | Link |
| - | - |
| **Main Repository (3D RPG, Python 3.14 Grader & CDK)** | [`The-Legend-of-AWS-Warrior`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior) |
| **Complete Player Handbook (Controls, 28 Cloud Arts & Bestiary)** | [`PLAYER_GUIDE.md`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/PLAYER_GUIDE.md) |
| **V2 Flagship Walkthrough (Live Labs, Bedrock Q&A, Voice Cast & 3D Craters)** | [https://youtu.be/a_T3fhCvqWM](https://youtu.be/a_T3fhCvqWM) |
| **All 28 Cloud Arts Showcase Video (YouTube)** | [https://youtu.be/LibWCGtP6Nk](https://youtu.be/LibWCGtP6Nk) |
| **Earlier Hands-On AWS Lab & Auto-Grading Demo (YouTube)** | [Watch on YouTube](https://youtu.be/WotO9UelefM) |
| **Public 3-Archetype Sample Mission Pack (`create` / `modify` / `debug`)** | [`aws-game-rule-sample`](https://github.com/wongcyrus/aws-game-rule-sample) |
| **Next: Part 6 — Serverless Durable Stateful Grader & Cross-Account IAM Roles** | [`PART6_SERVERLESS_DURABLE_STATEFUL_GRADER.md`](https://builder.aws.com/content/3NchGsJJ6n1ku6g7NjY7A1CLOKd/the-legend-of-aws-warrior-part-6-durable-grader-python-314-stateful-grading-and-zero-key-iam-roles) |
| **Part 7 — Real-Time Co-op Multiplayer with AWS Lambda MicroVMs** | [`PART7_COOP_MULTIPLAYER_LAMBDA_MICROVMS.md`](https://builder.aws.com/content/3NdYVeIuVRJdsz3qsRUYeNDymhO/the-legend-of-aws-warrior-part-7-co-op-multiplayer-150-player-3d-rooms-on-aws-lambda-microvms) |
| **Part 8 — Zero-PII Amazon Cognito Auth, Passkeys & Teacher Admin** | [`PART8_ZERO_PII_AUTH_PASSKEYS_AND_TEACHER_ADMIN.md`](https://builder.aws.com/content/3NdZGLAs7cQ8FWoIMu4pBPatnWY/the-legend-of-aws-warrior-part-8-auth-and-admin-zero-pii-cognito-passkeys-ses-otp-and-admin-portal) |
| **Part 12 — Local WebAI: Hands-Free Voice Cast & Gemma 4 NPC Chat** | [`PART12_VOICE_CAST_AND_LOCAL_WEBAI_GEMMA4.md`](https://builder.aws.com/content/3NoHRzPV6iw24sYvP9P4l30KgBt/the-legend-of-aws-warrior-part-12-local-webai-hands-free-voice-cast-and-live-npc-chat-with-on-device-gemma-4-webgpu) |
| **Full 12-Part Series Index** | [`docs/blog`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/tree/main/docs/blog) |
