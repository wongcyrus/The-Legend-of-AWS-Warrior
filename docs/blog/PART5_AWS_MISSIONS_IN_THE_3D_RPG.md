## The Legend of AWS Warrior V2 (Part 5 — Playing Real AWS Labs Inside a 3D Action RPG): Walkable NPC Guides, Live CloudFormation Banners, Monster-Kill Grading & Zero-Tab Classroom UX

**By Cyrus Wong**
*AWS AI Hero | AWS AI User Group Hong Kong Leader | Programme Leader of Higher Diploma in Cloud and Data Centre Administration (IT114115), Hong Kong Institute of Information Technology (HKIIT)*

> **Scope (14 December 2026).** Traditional cloud labs ask students to read a static PDF, click through five browser tabs, and stare at a plain-text pass/fail log. This post walks through **what it actually feels like to play real hands-on AWS missions inside [The Legend of AWS Warrior V2](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior)**—from choosing among **6 playable heroes** (defaulting to the iconic **"我的刀盾"** Warrior alongside 5 CC0/classic heroes) inside an offline-ready 3D open world and taking quests from 13 roaming NPC guides, to tackling **Challenge Mode (100% marks)** vs. an optional **Detailed Guide (-50% marks)** in your own Learner Lab account and slaying a monster to trigger automated Python grading.

![The Legend of AWS Warrior V2 — Playing Hands-On AWS Missions in a 3D Action RPG](../images/aws_warrior_v2_blog_part5_cover.jpg)

---

## 1. The Hook: Why Cloud Lab Checklists Put Students to Sleep (and What Happens When a Boss Fight Grades Your AWS Account)

Every cloud educator knows the classroom pattern: you hand out a 6-page lab worksheet, students open the AWS Management Console, open a separate submission portal, open another tab for error logs, lose track of which Learner Lab session expired, and treat every lab like a chore to finish as fast as possible.

Now imagine flipping that loop upside down:

- You drop directly into a **4-region 3D Action RPG** right at the root URL `/`—no launcher, no install, no CDN hiccups on crowded classroom Wi-Fi.
- You sprint up to a glowing **golden NPC guide** in Cloudlands Village, Frostpeak Highlands, Sunspire Desert, or the Forgotten Vault and press **`G`**. Behind the scenes, AWS CloudFormation spins up a live, randomized challenge inside *your own* AWS Academy Learner Lab account while a live timer streams progress across the top of your screen.
- You jump into your real AWS account—using **AWS Console, AWS CLI, SDK (`boto3`), CDK, Terraform, or CloudFormation**, whichever tool you like—to build, reconfigure, or debug real AWS infrastructure.
- Then you return to the 3D world, draw a Claymore (or weave a multi-art **Anime × AWS Cloud Art**), and **defeat a monster to submit your work for live Python (`pytest`) grading**.
- Pass the check, and you don't just get a checkmark in DynamoDB: you immediately earn **`+20 MP`** (fueling bigger Cloud Arts!), **`+20 Max HP`**, **`+5 Power`**, **`+100 XP`**, a full heal, a newly repaired village building, and an unlock toward glowing emerald, gold, and crystal weapon finishes.

[![THE LEGEND OF AWS Warrior — Hands-On AWS Lab & Auto-Grading Demo](https://img.youtube.com/vi/WotO9UelefM/maxresdefault.jpg)](https://youtu.be/WotO9UelefM)

*(Watch the 3D RPG combat, realms, and Cloud Arts in action above—then let's walk step-by-step through a complete hands-on AWS mission from login to Lab Pack Victory!)*

---

## 2. Anatomy of One Complete AWS Mission Playthrough

Everything in AWS Warrior V2 is engineered around a **Zero-New-Tab Quest Loop**: students stay immersed inside the 3D game for credentials, mission briefs, live CloudFormation progress, combat grading, interactive `pytest-html` reports, and marks—leaving the game *only* to build inside their real AWS Console or terminal.

![3D RPG AWS Mission Gameplay Loop](../images/aws_warrior_v2_part5_rpg_mission_loop_diagram.jpg)

Let's walk through each stage of the journey and see why every small UX detail matters in a real classroom.

---

### Stage 1: Instant Bare-Domain Entry, Classroom Wi-Fi Resilience & Live 4-Hour AWS Session Pill

Conference Wi-Fi and university lecture halls are notorious for dropping external CDNs right when 40 students load a 3D web app at the same second. AWS Warrior V2 removes every piece of friction on first load:

- **Direct `/` Entry & Self-Hosted Offline Engine**: Visiting the bare CloudFront root `/` boots `game-v2.html` directly—no landing-page detour. All `Three.js r118.1` modules are vendored locally, cached by an offline-first Service Worker (`web-game/sw.js`), and paired with idle background pre-warming (`warmOfflineMapAssets()`) for regional 3D monster models.
- **One-Stop `Account & Keys` Onboarding**: Players can freely roam, battle monsters, and click AWS service plaques without logging in. When a student without a saved key loads the world, **Account & Keys** (`#key-dialog`) opens automatically with a unified **Save** flow: enter your student API key, choose your **Lab Pack** when multiple packs are enabled, and paste your **4-hour AWS Academy Learner Lab credentials**.
- **Never Get Blindsided by 4-Hour Token Expiry**: AWS Academy sessions expire after 4 hours. Right next to **Account & Keys** in the top bar sits a live **AWS Session Countdown Pill** (`#aws-session-pill`) backed by real `sts:GetCallerIdentity` checks on startup, credential save, tab focus return, and periodic intervals:
  - **Emerald (`AWS: ~3h 40m`)**: Fresh Learner Lab credentials verified live.
  - **Amber (`~15m left`)**: Friendly heads-up before an upcoming lab run.
  - **Red (`AWS KEY EXPIRED` Banner)**: Immediate alert telling the student to paste fresh Learner Lab keys before spending 10 minutes troubleshooting a phantom permissions bug.

![Account & Keys modal over Cloudlands Village showing Lab Pack selection, masked API key, and live 4-hour Learner Lab countdown pill](../images/part5_screen_01_account_keys.jpg)
*One-stop Account & Keys onboarding over the live 3D village: select a Lab Pack, paste 4-hour Learner Lab credentials, and monitor remaining session time via the emerald top-bar countdown pill.*

---

### Stage 2: 13 Walkable NPC Guides Across Four Realms (Anti-Camping Meets RPG Lore)

In early prototypes, students stayed parked in front of a single village NPC for the entire semester, clicking the same character ten times in a row without ever crossing a travel gate into the wider world.

Now the Cloudlands host **13 roaming NPC guides** across **four distinct realms**, each with its own environmental modifier, boss monster, and AWS service discoveries (302 total across the world):

| Realm | Roaming NPC Guides | Regional Environmental Buff | Regional Super Boss |
| --- | --- | --- | --- |
| **Cloudlands Village** | **4 Village Guides** (`peasant_girl`, `Knight`, `Castle Guard`, `Robot`) | Safe central village hub + 3 hidden cosmetic treasure caches | **Crystal Warden** *(Crystal Ruins)* |
| **Frostpeak Highlands** *(NW Gate)* | **3 Highland Rangers** | **Highland Tailwind**: `+20%` movement speed in northern highlands | **Frostpeak Titan** *(Glacial Shockwave + Frost Slow)* |
| **Sunspire Desert** *(NE Gate)* | **3 Desert Wayfinders** | **Sunspire Oasis**: `+4 HP/s` continuous healing near the oasis | **Sunspire Overlord** *(3-Way Fan Spike Volley)* |
| **Forgotten Vault** *(South Gate)* | **3 Vault Scholars** | **Compute Overclock**: `+20%` melee attack speed in central chamber | **Vault Nightlord** *(Shadow Step ambush)* |

Every guide follows two clear visual and interaction rules:

1. **Golden Marker = Mission-First (`G`)**: Approach any guide glowing with a **golden beacon** (also marked as golden dots on your minimap) and press **`G`** (or click the guide / click **`G Get task`**). The game immediately starts and opens your AWS mission—no slow chat cutscene blocks you when you are ready to build!
2. **Emerald Marker = Cooldown + Non-Blocking RPG Dialogue Bar (`#rpg-dialogue`)**: Once you complete or skip a guide's mission, that exact `<mapId>:<guideName>` guide turns **emerald green** and enters a **DynamoDB-backed 30-minute cooldown** (which also automatically unlocks early once you complete all **13 guides** across the four realms—a 13-guide wrap-around that syncs across reloads and devices). Talking to an emerald guide—or any guide after you master the entire pack—opens a sleek, non-blocking **bottom-center RPG dialogue bar (`#rpg-dialogue`)** packed with `$0` offline-ready AWS architecture/exam tips and clues to hidden chests and Super Bosses (press `G` within `12` units or click to cycle tips; press `Esc` or walk `>16` units away to dismiss). Even while jogging past guides, **ambient 3D speech bubbles (`#npc-bubbles`)** call out regional hints overhead!

![3D exploration in Cloudlands Village with golden NPC guide, floating ambient speech bubble, nearby AWS service plaques, full combat HUD, and minimap](../images/part5_screen_02_npc_exploration.jpg)
*Exploring Cloudlands Village in the real-time Three.js world: a roaming Village guide calls out a mission prompt overhead beside AWS service plaques, the 15-weapon/Cloud Arts HUD, and the regional minimap.*

---

### Stage 3: Zero-Confusion Async Setup & Cleanup Banners (Plus Strict NPC Busy Lockout)

Spinning up real CloudFormation stacks for `modify` and `debug` labs takes 15–60+ seconds. If the UI goes quiet—or lets an impatient student click the NPC three more times—bad things happen. AWS Warrior V2 makes every asynchronous cloud operation transparent and mistake-proof:

- **Instant Audio + Live Elapsed-vs-Expected Wait Banners (`SETTING UP...` / `CLEANING UP...` / `GRADING...`)**: The moment you trigger setup, reset/skip cleanup, or monster-kill grading, the game plays the `gradingStart` cue and displays a live top-center banner showing **elapsed time against each mission's live-measured expected duration** (for example `12s / ~35s`, transitioning smoothly to `42s (est. ~35s)` on overtime, or falling back to a clean stopwatch when unmeasured) while streaming real-time CloudFormation resource events over WebSocket.
- **Strict NPC Busy Lockout (`G Get task` Visually Disabled) — Without Blocking Nearby Voice Signs**: All `G` NPC interactions strictly require close proximity (`12` units for guides) even when a mission is already active—if you are away from a guide, use **Mission details** on the Quest Card to reopen active instructions from anywhere. While any AWS operation (`setup`, `cleanup`, or `grading`) is active, the bottom action bar disables **`G Get task`** and changes its label to **`Setting up...`**, **`Cleaning up...`**, or **`Grading...`**, while all NPC interactions stay strictly locked in the client—paired cleanly with DynamoDB `WebSocketExecutionGuardTable` execution leases on the backend. Even if you close the top banner to keep fighting while waiting, the elapsed timer keeps ticking cleanly, and clicking an NPC simply re-surfaces the live progress banner instead of firing duplicate WebSocket requests or resetting the clock. Meanwhile, if you walk directly in front of any **AWS Service Sign** (`7.5` units facing the plaque) while an AWS lab mission or background setup/cleanup/grading is running, pressing **`G`** (or clicking the `#explore-hint` HUD prompt) prioritizes the closer AWS sign and launches **Voice Practice** immediately—so you can earn extra MP right while waiting for CloudFormation!

![Live SETTING UP top banner streaming CloudFormation progress with elapsed-vs-expected timer, disabled G Setting up lockout, and Quest Card wait-time pill](../images/part5_screen_03_live_setup_banner.jpg)
*Live asynchronous CloudFormation setup inside the 3D world: elapsed-vs-expected timer (`12s / ~34s`), streaming stack events, disabled `G Setting up...` lockout on the action bar, and per-phase timing estimates on the Quest Card.*

- **Two-Tier Challenge Mode (`100% Marks`) vs. Console-Only Detailed Guide (`-50% Marks`) & Copy Chips**: Once setup finishes, the **AWS Task Instructions** modal (`#task-dialog`) opens by default in **`Challenge Mode · 100% Marks`** (`20` pts Beginner, `40` pts Intermediate, `60` pts Advanced)—giving you the scenario, target resource names, and success criteria without spoiling step-by-step clicks, alongside compact **`Est. wait: Setup · Check · Cleanup`** timing summaries (also surfaced on the Quest Card so you know upfront whether a mission takes `1s` or `72s` to spin up), highlighted **Copy** chips on every randomized AWS resource name so students never lose marks to a typo, and task-only font-size controls (`A−`, `100%`, `A+`, `Default`). Stuck and want step-by-step guidance? Click **`Unlock Detailed Guide (-50% Marks)`** and confirm inside `#confirm-dialog` (which warns that the `-50%` cap is permanent—persisting across single-task Reset, Skip, AND Reset All Marks unless cleared by an instructor) to switch immediately between **`Challenge | Detailed Guide`** tabs. Each Detailed Guide follows a **Console-only 3-section structure** (`Diagnosis`/`Overview`, `Step-by-Step Guide (AWS Management Console)`, `Verify Before Submitting`) without copy-paste CLI solution scripts that could easily be shared to bypass the penalty, while you still earn `50%` complexity marks (`10/20/30` pts) plus full **`+20 MP` / `+100 XP`** RPG combat rewards on pass!

![AWS Task Instructions dialog for Debug Lambda Writer to Amazon DynamoDB showing Est. wait summary, font-size controls, one-click Copy chips, and separated Reset/Skip controls](../images/part5_screen_04_task_brief_dialog.jpg)
*The AWS Task Instructions dialog for `003_lambda_dynamodb_debug`: per-phase `Est. wait` summary, `A− / 100% / A+ / Default` readability controls, highlighted one-click Copy chips for randomized AWS names, and physically separated Reset/Skip controls.*

---

### Stage 4: Real AWS, Three Mission Archetypes & Zero Tool Lock-In

Every task runs inside the student's real AWS Academy Learner Lab account and belongs to one of **three real-world engineering archetypes**:

| Archetype | What CloudFormation Pre-Builds on Turn 1 | What the Student Actually Does |
| --- | --- | --- |
| **1. Create** | Nothing (`setup` is empty) | Build a brand-new AWS resource from scratch (e.g., create a randomized Amazon SQS queue with exact retention and visibility settings). |
| **2. Modify** | A working but misconfigured resource | Inspect an existing resource and remediate its configuration (e.g., fix an SQS queue whose `VisibilityTimeout` was provisioned too low at `10` seconds up to `60` seconds). |
| **3. Debug** | A broken multi-service integration | Diagnose why a live system fails (e.g., a Lambda order writer whose `TABLE_NAME` environment variable points to the wrong DynamoDB table), fix the root cause, and prove it works when the grader fires a live test order! |

Crucially, **instructions are 100% tool-agnostic**. Because the grader inspects live AWS resource state directly through `boto3` (and runs live challenge traffic for `debug` tasks), students can solve any mission with:
- the **AWS Management Console** (great for beginners building intuition),
- the **AWS CLI** or **`boto3` SDK**, or
- **Infrastructure as Code** (**AWS CDK**, **Terraform**, or **CloudFormation**).

---

### Stage 5: Slay a Monster to Grade! (Combat, Timed Perfect Parry, 19 Cloud Arts & 40 Kenney SFX)

Once your AWS resources are ready, you don't click a gray "Submit Assignment" button—**you jump back into the Cloudlands and defeat any monster**!

- **15 Melee Weapons & 5 Shields + Timed Perfect Parry**: Swap freely (`C` / `V` or `Shift + Scroll`) between fast blades (`Dagger`, `Cutlass`, `Scimitar`), balanced axes/maces, and heavy long-reach weapons (`Spear`, `Claymore`, `Hammer_Double`, `Scythe`). Hold **`R`** to block frontal attacks—or press **`R` within `0.25s`** of impact to trigger a **Timed Perfect Parry** that negates even heavy boss strikes with zero guard break, reflects desert Cactus spikes back for **`2×` damage**, and staggers melee attackers for `2.5s` (**`+25%`** bonus counter-damage)!
- **MP-Driven Cloud Arts (`Ready` / `Base` / `Combos` / `Ult` + `Z`/`[`/`]`)**: No combo memorization required—the **`Ready`** tab automatically filters all **18 unique Anime × AWS Cloud Arts** (`5` Base + `12` Awakening Combos auto-mapped to their cheapest MP recipes `27–72 MP` + the `87 MP` 5-Art Ultimates) to what your current MP can cast right now (unlocking all 18 as **`FREE`** under `Ctrl+Alt+M` Infinitive Magic Mode!). Press **`Z`** (or **`[` / `]`**) to cycle affordable arts, click a card to arm and click again or press **`X`** to cast—or open **`Base`** / press **`3`–`7`** to toggle runes manually for a 50/50 shot at **Global Deployment / 全域部署** or **Hyperscale Rumbling / 地鳴・超大規模踏境**!

![Cloud Arts Combos picker in Cloudlands Village with INFINITIVE MAGIC MODE active on 我的刀盾](../images/part5_screen_07_cloud_arts_picker.jpg)
*MP-driven Cloud Arts `Combos` picker inside Cloudlands Village: `Ctrl+Alt+M` activates `INFINITIVE MAGIC MODE` (`∞ / 100` MP) so all 18 unique Cloud Arts and Awakening Combos unlock as `FREE` right on the bottom action bar.*
- **40 Bundled CC0 Kenney.nl Sound Effects**: Sword swings, axe cleaves, perfect parry clangs, combo awakenings, ultimate casts, distance-attenuated monster cues, `gradingStart` hums, `missionPass` chimes, and UI clicks all play from **40 local CC0 audio assets** (with hybrid Web Audio synth fallback).
- **Zero-Stress Auto-Revive**: Picked a fight with the Frostpeak Titan right before grading and got flattened? No panic—your warrior automatically revives back in Cloudhaven Village with full HP after a brief recovery pause (or immediately via `Space` / **Revive in village**), keeping your active AWS mission and any background grading run safely intact.
- **Background `GRADING...` & Desktop Notifications**: The moment a monster falls, the top-center **`GRADING...`** banner starts ticking while Python `pytest` checks your Account B resources—and if you switch tabs while it runs, an optional desktop notification pings you the instant your grade lands.

#### 6 Playable Heroes ("我的刀盾" Default + 5 CC0 Heroes) & Hero-Aware Super Magic

Players can switch live in the HUD **`HERO`** bar (persisted locally via `aws_warrior_hero_v2`, zero server save schema change, and zero restrictive asset licenses) across **6 distinct warriors**:

| Hero Selector | Character | Model & License | Gear & Combat Mounts |
| --- | --- | --- | --- |
| **`🔪 我的刀盾`** *(Default)* | Bread-loaf Doge-frog warrior (`web-game/v2/daodun-model.js`) | **100% Original Procedural Three.js** | Automatically wields a procedural stainless-steel **Chef's Knife** when `Sword` is selected, plus all 15 weapons & 5 shields (`RightHand`/`LeftHand`) |
| **`🐕 柴犬`** | Quaternius 3D Shiba Inu (`ShibaInu.glb`) | **CC0 1.0 Public Domain** (Quaternius) | Mouth-held weapons (`Head`) with leap-and-forward-slash attack + flank-mounted shields (`Torso2`) |
| **`🐺 哈士奇`** | Quaternius Silver Husky (`Husky.glb`) | **CC0 1.0 Public Domain** (Quaternius) | Mouth-held weapons (`Head`) with leap-and-forward-slash attack + flank-mounted shields (`Torso2`) |
| **`🦊 靈狐`** | Quaternius Crimson Fox (`Fox.glb`) | **CC0 1.0 Public Domain** (Quaternius) | Mouth-held weapons (`Head`) with leap-and-forward-slash attack + flank-mounted shields (`Torso2`) |
| **`🤖 機甲`** | Expressive Cloud Mecha (`RobotExpressive.glb`) | **CC0 1.0 Public Domain** (Quaternius) | Articulated `Palm2R` weapon grip + `Palm2L` outward-facing shield |
| **`🛡️ 騎士`** | Classic Cloud Knight (`castle_guard_01.fbx`) | Existing V2 RPG hero rig | `RightHandIndex1` weapon grip + `LeftHand` shield mount |

| `🔪 我的刀盾` (Default) | `🐕 柴犬` (CC0 Quaternius) | `🐺 哈士奇` (CC0 Quaternius) |
| :---: | :---: | :---: |
| ![我的刀盾 hero wielding Chef's Knife and Heater Shield](../images/hero_daodun.jpg) | ![3D Shiba Inu hero with Sword and Shield](../images/hero_shiba.jpg) | ![Husky hero with Sword and Shield](../images/hero_husky.jpg) |
| **`🦊 靈狐` (CC0 Quaternius)** | **`🤖 機甲` (CC0 Quaternius)** | **`🛡️ 騎士` (Cloud Knight)** |
| ![Fox hero with Sword and Shield](../images/hero_fox.jpg) | ![Cloud Robot Mecha hero with Sword and Shield](../images/hero_robot.jpg) | ![Cloud Knight hero with Sword and Shield](../images/hero_knight.jpg) |

Every **hero-dependent spell and super magic** dynamically clones, animates, and proportionally wraps whichever warrior you have equipped (`MagicEffects` in `web-game/v2/magic-effects.js`):

- **Shadow Clones (`Auto Scaling Army`)**: Spawns 5 animated forward-charging clones of your active hero (`hasSkinned` gating + separate `skinning: false` `staticMaterial` for attached swords and shields on skinned heroes).
- **Super Magic Ultimates (`Global Deployment` 6× Avatars & `Hyperscale Rumbling` 7.5× Colossal Titans)** and **`EKS Susanoo Mecha` (`3.8×` Spectral Avatar)**: Measure the cloned hero's `Box3` bounds so wireframe armor, chest cores, energy blades, Titan ribs/skulls/steam, and twin Susanoo katanas align cleanly around short heroes (`我的刀盾`) and tall knights alike—while clearing active hero-model VFX cleanly before live mid-cast hero swaps.

| `影分身・彈性軍勢` (5× Clones) | `全域部署` (4× `6×` Avatars) |
| :---: | :---: |
| ![Five animated 我的刀盾 shadow clones charging forward](../images/hero_daodun_shadow_clones.jpg) | ![Global Deployment spawning four 6x Purple Cloud Avatars of 我的刀盾](../images/hero_daodun_avatar.jpg) |
| **`地鳴・超大規模踏境` (`我的刀盾` 7.5× Titans)** | **`須佐能乎・容器魔神` (`3.8×` Spectral Mecha)** |
| ![Hyperscale Rumbling spawning 7.5x Colossal Titans of 我的刀盾](../images/hero_daodun_rumbling.jpg) | ![EKS Susanoo Mecha wrapping 我的刀盾 inside a cyan spectral colossus](../images/hero_daodun_susanoo.jpg) |

![Hyperscale Rumbling Colossal Titan 3D Shiba Inu wielding Sword and Heater Shield](../images/hero_shiba_rumbling.jpg)
*Hero-aware Super Magic on skinned CC0 characters (`3D 柴犬`): separate `skinning: false` weapon/shield materials keep mounted gear sharp on 7.5× Colossal Titans alongside proportional Titan ribs and steam overlays.*

---

### Stage 6: Instant RPG Rewards on PASS — vs. Zero-Tab Debugging on FAIL

The payoff of the quest loop hits immediately when the WebSocket grading response returns:

#### When Your AWS Architecture PASSES (`PASSED ✓`)
- **Immediate Character Progression**: Server-authoritative **`+20 MP`** (credited directly to your DynamoDB wallet up to the 100 MP cap, turning real cloud mastery into more Cloud Arts!), **`+20 Max HP`** (up to 300), **`+5 Power`** (up to 150), **`+100 XP`**, and full HP restoration.
- **Living World Progression**: Each new AWS mission you pass repairs one of the six damaged houses in **Cloudhaven Village** and unlocks cosmetic **emerald, gold, and crystal weapon finishes**.
- **Saved Marks & Report**: Your mark and a clickable **View Report** link to the passed HTML `pytest` report are saved immediately, while the backend automatically cleans up temporary task resources.
- **Lab Pack Mastery Celebration 🏆**: The instant you pass the **final mission** in your active Lab Pack, you don't need to jog back to an NPC to discover you finished—the game erupts with a **3D golden particle burst**, floating **`LAB PACK MASTERED! 🏆`** text, a triumphant `missionPass` fanfare, a green **`PACK COMPLETE 🏆`** top banner, and an **`ALL MISSIONS COMPLETE 🏆`** summary modal with one-click **View My Marks**!

![3D monster combat victory with emerald level-up burst, floating reward text, live PASSED banner, updated HP/Power/XP HUD, and PASSED Quest Card](../images/part5_screen_05_combat_and_rewards.jpg)
*Slaying a monster triggers live `pytest` grading in your AWS account—passing immediately erupts in an emerald particle burst with `+20 Max HP`, `+5 Power`, `+100 XP`, `+20 MP`, and a full heal reflected across the HUD and banner.*

#### When Something Needs Fixing (`NEEDS FIX ✕`)
- **Distinct `Open Task` & `View Report` Actions**: No vague "Details" button guessing game. Failure banners and quest dialogs clearly separate **`Open Task`** (reopen mission instructions) from **`View Report`** (inspect the exact failing `pytest` assertions).
- **Interactive `pytest-html` v4.2.0 Reports Right Inside the Game (`#report-dialog`)**: Clicking **View Report** opens the full expandable `pytest-html` S3 report inside a cross-origin sandboxed in-game modal—no tab clutter, no copy-pasting URLs, and full interactive stack traces so students immediately see *which* AWS property failed (e.g., `assert 10 == 60`). Fix the setting in AWS, slay another monster, and retry as many times as needed!
- **Mistake-Proof Reset & Skip Controls**: Need a fresh start or want to skip a tricky task for later? **Reset task** and **Skip task** are physically separated on the far left of the mission footer (far away from **Close** on the far right) and protected by a native **`<dialog id="confirm-dialog">`** (`Cancel` focused by default). Confirming triggers a live **`CLEANING UP...`** banner while tearing down the old stack cleanly.

---

### Stage 7: One-Tab Progress Tracking in `My Marks`

Clicking **`My Marks`** in the top navigation bar opens a single, zero-double-scroll tabbed dialog right over the 3D world:

1. **AWS Labs Tab**: Scoped cleanly to your active Lab Pack, listing every passed mission with awarded vs. full complexity marks (for example `20 / 20` in Challenge Mode, or `10 / 20` with a **`Guide (-50%)`** badge when the Detailed Guide was unlocked) and an always-working **View Report** link (freshly re-signed on demand by the Python backend so links never throw expired-token 403 errors later in the semester!). Even better: if you failed a mission earlier and then fixed it and passed, **resolved-failure suppression** automatically hides the stale `"Last failed check"` alert so your dashboard reflects your true current status.
2. **Voice Scores Tab**: Tracks your trilingual (**English `en-US`**, **Cantonese `zh-HK`**, **Mandarin `zh-CN`**) AWS service Read-Aloud (`5/10/15 MP`) and Oral Q&A (`10/20/30 MP`) scores with instant local search and status filters—giving students a second way to charge up their MP bar while practicing cloud interview explanations.
3. **Typed `RESET` Safety Guard**: Resetting all marks requires explicitly typing **`RESET`** inside `#confirm-dialog`—preventing accidental semester-progress wipes with a single misclick.

![Zero-tab My Marks modal over the 3D world showing AWS Labs and Voice Scores tabs, Lab Pack scope, passed missions, and View Report buttons](../images/part5_screen_06_marks_and_report.jpg)
*Zero-tab progress tracking in `My Marks`: inspect passed AWS Labs scoped to your active Lab Pack, open freshly signed `pytest-html` reports in-game via **View Report**, or switch to **Voice Scores** without leaving the 3D world.*

#### Zero-3D Exam & Standalone Portal (`/tasks.html`, `/marks.html`)
When a student prefers a zero-WebGL interface—or when an instructor deploys Exam Mode (`-c mode=exam`)—the vanilla `/tasks.html` and `/marks.html` portals share the exact same Learner Lab credentials, Lab Pack switcher, Challenge vs. `-50%` Detailed Guide workflow, and Python 3.14 Durable Grader backend with zero 3D engine overhead.

![Standalone AWS Tasks Web Portal at /tasks.html showing API key settings, Learner Lab credential form, and mission runner without WebGL](../images/part5_screen_08_standalone_portal.jpg)
*Vanilla `/tasks.html` Standalone Portal: identical Lab Pack missions and Durable Grader workflow with zero 3D/WebGL dependencies for Exam Mode and ultra-lightweight browsers.*

---

## 3. Why Gamified Cloud UX Works in Real Classrooms

After running AWS Warrior V2 with real higher-diploma cloud engineering students, three design lessons stand out far above flashy graphics:

1. **Tight Feedback Loops Beat Long Worksheets**: Seeing **`SETTING UP...` → Copy Chip → Fix in AWS → Slay Monster → `GRADING...` → In-Game `View Report` / `+20 MP` + Village Repaired** keeps students in flow. Every failure shows the exact assertion inside the game within seconds, turning debugging into an addictive game loop instead of a frustrating wait.
2. **Design for Real Classroom Friction**: Offline Service Worker caching + vendored Three.js defeats flaky lecture-hall Wi-Fi; the live 4-hour Learner Lab countdown pill defeats mystery credential expirations; strict NPC busy lockout + separated `#confirm-dialog` guards defeat double-clicks and accidental resets; and 30-minute DB-backed NPC cooldowns gently nudge students to explore all four realms instead of camping in one spot.
3. **Real Engineering Skills First, RPG Cosmetics Second**: Cosmetic finishes, village repairs, and MP keep engagement sky-high—**but marks only ever come from verified live AWS resources in your own account**, using whatever AWS tool (Console, CLI, SDK, or IaC) you choose to master.
4. **Optional Classroom Co-op, Settings Modal & Quick Camera Reset**: When an instructor enables `-c multiplayer=true`, classmates see each other live in 3D with synchronized weapons, shields, Cloud Arts, and shared boss kills while every audio/voice/graphics control lives neatly in a top-bar **Settings** modal (keeping **Sound: On/Off** and **Combat Guide** on the main bar) and **`E` / `Shift+E`** cycles or resets camera viewports cleanly—all protected by a 5-layer solo fallback covered in [**Part 9 — Real-Time Co-op Multiplayer with AWS Lambda MicroVMs**](PART9_COOP_MULTIPLAYER_LAMBDA_MICROVMS.md).

---

## 4. Explore the Project & Try It Yourself

| Resource | Link |
| --- | --- |
| **Main Repository (3D RPG, Python 3.14 Grader & CDK)** | [`The-Legend-of-AWS-Warrior`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior) |
| **Complete Player Handbook (Controls, 19 Cloud Arts & 16-Monster Bestiary)** | [`PLAYER_GUIDE.md`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/PLAYER_GUIDE.md) |
| **Hands-On AWS Lab & Auto-Grading Demo (YouTube)** | [Watch on YouTube](https://youtu.be/WotO9UelefM) |
| **Public 3-Archetype Sample Mission Pack (`create` / `modify` / `debug`)** | [`aws-game-rule-sample`](https://github.com/wongcyrus/aws-game-rule-sample) |
| **Python 3.14 Stateful Grader Technical Docs** | [`src/StatefulGrader/README.md`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/StatefulGrader/README.md) |
| **Part 9 — Co-op Multiplayer with AWS Lambda MicroVMs & Guardrails** | [`PART9_COOP_MULTIPLAYER_LAMBDA_MICROVMS.md`](PART9_COOP_MULTIPLAYER_LAMBDA_MICROVMS.md) |
| **Part 10 — Zero-Secret Teacher Admin Portal & Academic Integrity** | [`PART10_TEACHER_ADMIN_AND_ACADEMIC_INTEGRITY.md`](PART10_TEACHER_ADMIN_AND_ACADEMIC_INTEGRITY.md) |
