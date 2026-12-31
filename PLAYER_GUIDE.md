# The Legend of AWS Warrior V2 — Player Guide

Welcome to **The Legend of AWS Warrior V2**, an interactive 3D RPG adventure where you master AWS Cloud architecture, battle across **seven realms** of the Cloudlands, practice AWS terminology in English, Cantonese, and Mandarin, and unleash **28 AWS-themed Cloud Arts**.

---

## 1. Quick Start & Core Quest Loop

1. **Explore or Sign In & Connect Your AWS Account**:
   - You can freely explore all seven realms, fight monsters, test weapons/shields, and read AWS service plaques without signing in. Switch interface language anytime (`EN` / `繁` / `简`) from the top-bar language picker, and adjust **Sound Effects** or per-scene **Background Music** volume inside **Settings** (the top-bar **Sound: On / Off** button mutes both SFX and BGM).
   - Click **Sign In** in the top navigation bar to authenticate with your instructor-issued **Amazon Cognito** account using **Email One-Time Passcode** (when enabled for your class), **Password** (click **Try another way** on Step 2 if Email OTP appears first), or a **Passkey**. Once signed in, open **Account** and click **Add Passkey** anytime to enroll Face ID, Touch ID, Windows Hello, or a device passkey for 1-tap login on future visits.
   - Once signed in, the unified **Account** button in the top navigation bar displays your live AWS connection status badge (`Connect AWS`, `AWS: ~3h 20m`, `AWS: Role ✓`, or `Reconnect AWS`). Click it anytime to pick your **Stateful Lab Pack** (tagged `[AWS Academy]` or `[AWS Free Plan]`) and connect your target sandbox:
     - **⚠ Safety Warning**: **Never** connect a real or production AWS account linked to a credit card. Use only **AWS Academy Learner Lab** or a credit-capped **AWS Free Plan / sandbox account without a credit card**.
     - **AWS Academy (4h)** tab: Paste your `[default]` credentials block from AWS Academy Learner Lab (`AWS Details → Show`). Refresh when the 4-hour countdown expires.
     - **AWS Free Plan (Role)** tab *(Recommended — No Access Keys, Never Expires)*: Click **Launch CloudFormation Stack ↗** to create `AwsWarriorGraderRole` (with your personal `ExternalId` pre-filled), then enter your **12-digit AWS Account ID** (e.g., `1234-5678-9012`) or `GraderRoleArn` and click **Save**. Delete the CloudFormation stack anytime to revoke access immediately. *(If you run out of credits and need to switch AWS accounts, ask your instructor to unbind your old account in Teacher Admin.)*

| AWS Free Plan (Role) Setup (12-Digit Account ID Preview) | Connected Account Summary Card (`AWS: Role ✓`) |
| :---: | :---: |
| ![AWS Free Plan Role Setup](docs/images/part12_screen_02_free_plan_role_setup.jpg) | ![Connected Account Summary Card](docs/images/part12_screen_04_connected_summary_card.jpg) |
| **Trilingual HUD (`EN` / `繁` / `简`)** | **Settings: SFX & Per-Scene BGM Controls** |
| ![Trilingual HUD in Traditional Chinese](docs/images/part12_screen_01_trilingual_hud_zhhk.jpg) | ![Settings Dialog with Background Music Controls](docs/images/part12_screen_05_settings_bgm.jpg) |
2. **Converse with Guides & Receive AWS Missions (`G`)**:
   - Approach within **`12` units** of any NPC Guide marked with a glowing **golden marker** (shown as golden dots on your minimap) and press **`G`** (or click **`G Get task`**, or click the guide directly) to **start and open the AWS mission immediately** (no chat bar interrupts a ready mission). Strict proximity applies even while a mission is already active—pressing `G` away from a guide will not trigger or reopen unrelated tasks, so use **Mission details** on the Quest Card whenever you want to reopen your active instructions from anywhere. While AWS setup, cleanup, or grading is running, the top-center banner streams live **`SETTING UP...`**, **`CLEANING UP...`**, or **`GRADING...`** progress with an elapsed-vs-expected wait timer (for example `12s / ~35s`, switching smoothly to `42s (est. ~35s)` on overtime, or falling back to a plain stopwatch when unmeasured), **`G Get task`** disables to reflect the active operation, and NPC interactions stay locked so accidental clicks never duplicate requests or reset the timer. Even while walking near a guide, ambient speech bubbles share quick regional hints and secrets!
   - When a guide **cannot provide a mission** (on **30-minute cooldown** / emerald green after completion or skip, or once all missions in the Lab Pack are completed), pressing **`G`** (within `12` units) or clicking them opens the **non-blocking bottom-center RPG chat bar** (`#rpg-dialogue`): click the dialogue text or press **`G`** again to cycle curated AWS architecture/exam tips plus hidden chest and Super Monster clues, or press **`Esc`** / walk away (`>16` units) to close. Guides whose missions you complete or skip are recorded in DynamoDB (`visited_npcs`) and unlock automatically after either their **30-minute cooldown** expires or guides wrap around across all 7 realms.
   - Read the mission in the scrollable **AWS Task Instructions** window, which opens by default in **`Challenge Mode · 100% Marks`** (e.g., `20` pts for Beginner, `40` pts for Intermediate, `60` pts for Advanced) showing your scenario, target AWS resource names, and success criteria—alongside compact **`Est. wait: Setup · Check · Cleanup`** timing summaries (also shown on the Quest Card), highlighted AWS resource **Copy** buttons, and task-only text sizing (`A−`, `100%`, `A+`, `Default`).
   - Need step-by-step guidance? Click **`Unlock Detailed Guide (-50% Marks)`** and confirm in `#confirm-dialog` to unlock the **`Challenge | Detailed Guide`** tabs immediately (`10 / 20`, `20 / 40`, or `30 / 60` marks on pass; full `+20 MP` / `+100 XP` RPG combat rewards still apply!). The Detailed Guide walks step-by-step through the **AWS Management Console** (without copy-paste AWS CLI cheat sheets), though you remain free to solve using Console, CLI, SDK, or IaC. The `-50%` mark cap (`HINT_USED#`) is **permanent** and persists across single-task **Reset task**, **Skip**, **and Reset All Marks** (only an instructor can clear it). Reopen the mission anytime from **Mission details** on the quest card.
   - If you ever fall in combat outside the plaza, the warrior automatically revives back in Cloudhaven Village with full HP after a short recovery pause (or press `Space` / click **Revive in village** immediately) with your active mission safely intact.
3. **Build in AWS & Defeat a Monster to Grade**:
   - Complete the required AWS setup, modification, or debugging task in your connected AWS Academy Learner Lab or AWS Free Plan / sandbox account.
   - Return to the game and **defeat any monster** (using melee weapons or Cloud Arts) to trigger automated Python (`pytest`) grading in AWS Lambda. Background grading shows a live **`GRADING...`** elapsed timer in the top-center banner (just like **`SETTING UP...`** and **`CLEANING UP...`** during setup, reset, or skip) and can optionally send a desktop notification when finished.
   - **Passed validation**: Awards **`+20 MP`** (server-backed, up to 100 MP cap), **`+20 Max HP`** (up to 300), **`+5 Power`** (up to 150), **`+100 XP`**, full HP restore, repairs one village building, saves your marks along with a clickable **View Report** S3 HTML test report in **My Marks**, automatically clears any earlier failed-check banner for that task, and unlocks cosmetic weapon finishes.
   - **Lab Pack Mastery Celebration**: Passing the final mission in your active Lab Pack immediately triggers a full **Lab Pack Complete** celebration (`PACK COMPLETE 🏆` top banner, 3D golden particle burst, floating trophy text, victory chime, and an **`ALL MISSIONS COMPLETE 🏆`** summary modal with **View My Marks** — no extra NPC visit required).
   - **Failed validation**: Reopens the mission dialog with clear **`Open Task`** and **`View Report`** buttons so you can read the mission brief or inspect the S3 HTML pytest report directly inside the game (`#report-dialog`—no extra tab needed). Fix your AWS resources and defeat another monster to retry, or use **Reset task** / **Skip task** (safely separated on the far left of the mission footer away from **Close** on the far right, and guarded by an in-game confirmation dialog before running).
4. **Track Progress in `My Marks`**:
   - Click **`My Marks`** in the top navigation bar to switch between your **AWS Labs** marks (scoped to your active Lab Pack, displaying awarded vs. full complexity marks such as `20 / 20` or `10 / 20` with a **`Guide (-50%)`** badge when the Detailed Guide was unlocked, fresh on-demand **View Report** links for both passed and active failed checks, and automatic suppression of resolved failures) and your **Voice Scores** (with instant search and status filters), all inside the game without opening new browser tabs.
   - **Reset Marks** inside **My Marks** requires typing **`RESET`** in the in-game confirmation dialog to prevent accidental progress loss.

---

## 2. Controls & Tactical HUD

You can use keyboard/mouse shortcuts or click the interactive action chips in the bottom control bar:

| Input / Shortcut | Action | Notes |
|---|---|---|
| **`W` `A` `S` `D`** | Move & Turn | Standard character movement relative to facing |
| **`Shift`** | Run | Hold while moving to sprint |
| **`Space`** *(tap or hold)* | Variable-Height Jump | Jump up climbable mountains, desert pyramids (all 4 peaks!), towers & platforms to find **Summit Easter Eggs** |
| **`LMB` / `J`** *(or click `LMB/J Attack`)* | Melee Attack | Swings your equipped weapon (or punches if Unarmed); smashes small destructible props |
| **`RMB` / `K`** *(or click `RMB/K Magic`)* | Cast Cloud Arts | Unleashes the armed Cloud Art or selected combination (pitches in full 3D toward locked ground or flying targets) |
| **`L`** *(Hold / Tap)* | Block & **Perfect Parry** | Hold to block frontal attacks (within 60°). Tap within **0.25s** before impact for a **Timed Perfect Parry** |
| **`U`** *(or click `U Dodge`)* | Dodge Roll | Dash backward (or toward held movement key) with brief invulnerability |
| **`I` / `[` `]`** *(or click `I Arts`)* | Cycle Available Cloud Arts | Steps smoothly through all Cloud Arts your current MP can cast (`3`–`7` toggle Base runes manually) |
| **`O` / `P`** *(or `1`/`2`/`0`, `Shift+Scroll`)* | Cycle Weapons & Shields | `O` cycles all 15 melee weapons (`1` Sword, `2` Axe, `0` Unarmed); `P` cycles all 5 shields + No shield |
| **`Left-Click` / `Tab` / `Q` / `Esc`** | **Explicit 3D Target Lock** | Click any monster to lock, `Tab` to switch target, `Q` to lock/unlock nearest, `Esc` to clear lock (or close dialogue) |
| **`G`** *(or click `G Get task` / `#explore-hint`)* | Talk to Guide / Open Nearby AWS Sign | Within `12` units of a guide (or standing in front of an AWS sign within `7.5` units): starts a mission on a golden guide, opens the RPG chat bar on a cooldown/completed guide, or opens **Voice Practice** on an AWS sign (with **Voice Task Stealth** keeping monsters away while speaking) |
| **`F`** *(or click `F Open chest`)* | Open Hidden Cache | Opens a nearby glowing treasure chest in Cloudlands Village |
| **Walk into Gate** *(or press `T`)* | Region Travel | Teleports between Cloudlands Village and all 6 outer realms |
| **`E` / `Shift + E`** *(or Middle-Click)* | Switch / Reset Camera View | Cycles through 5 predefined viewports (`Default`, `Close`, `Wide`, `Overhead`, `Front`), or resets cleanly after manual orbit/zoom |
| **`Drag` / `Mouse Scroll`** | Camera Orbit & Zoom | Drag canvas to orbit camera; scroll to zoom smoothly |

---

## Playable Heroes & Character Setup

When you launch the game, the **Choose Your Warrior** start screen lets you pick your display name (`2–20` chars), one of **6 playable heroes**, and **8 color tint presets** with a live 3D rotating preview (your hero and color tint sync to teammates in Co-op). To change your character later, open **Settings → Edit Character** (or **Reset Character & Settings** to start fresh). Every hero supports all 15 melee weapons, all 5 shields, and hero-aware Cloud Art clones & super magic:

| Selector | Hero | Asset & License | Weapon / Shield Mount Notes |
| --- | --- | --- | --- |
| **`🔪 我的刀盾`** *(Default)* | Bread-loaf Doge-frog warrior (`web-game/v2/daodun-model.js`) | Original procedural Three.js (zero external license restrictions) | Automatically mounts a stainless-steel **Chef's Knife** when `Sword` (`1`) is equipped; holds all 14 other weapons & shields on `RightHand` / `LeftHand` |
| **`🐕 柴犬`** | 3D Shiba Inu (`ShibaInu.glb`) | CC0 1.0 Public Domain (Quaternius) | Mouth-held weapons (`Head`) + flank-mounted shields (`Torso2`) |
| **`🐺 哈士奇`** | Silver Husky (`Husky.glb`) | CC0 1.0 Public Domain (Quaternius) | Mouth-held weapons (`Head`) + flank-mounted shields (`Torso2`) |
| **`🦊 靈狐`** | Crimson Fox (`Fox.glb`) | CC0 1.0 Public Domain (Quaternius) | Mouth-held weapons (`Head`) + flank-mounted shields (`Torso2`) |
| **`🤖 機甲`** | Expressive Cloud Mecha (`RobotExpressive.glb`) | CC0 1.0 Public Domain (Quaternius) | Articulated `Palm2R` weapon grip + `Palm2L` outward-facing shield |
| **`🛡️ 騎士`** | Cloud Knight (`castle_guard_01.fbx`) | Classic V2 RPG hero rig | `RightHandIndex1` weapon grip + `LeftHand` shield mount |

| `🔪 我的刀盾` (Default) | `🐕 柴犬` (CC0 Quaternius) | `🐺 哈士奇` (CC0 Quaternius) |
| :---: | :---: | :---: |
| ![我的刀盾 hero wielding Chef's Knife and Heater Shield](docs/images/hero_daodun.jpg) | ![3D Shiba Inu hero with Sword and Shield](docs/images/hero_shiba.jpg) | ![Husky hero with Sword and Shield](docs/images/hero_husky.jpg) |
| **`🦊 靈狐` (CC0 Quaternius)** | **`🤖 機甲` (CC0 Quaternius)** | **`🛡️ 騎士` (Cloud Knight)** |
| ![Fox hero with Sword and Shield](docs/images/hero_fox.jpg) | ![Cloud Robot Mecha hero with Sword and Shield](docs/images/hero_robot.jpg) | ![Cloud Knight hero with Sword and Shield](docs/images/hero_knight.jpg) |

- **Hero-Aware Magic & Quadruped Forward Attacks**: Casting **`Auto Scaling Army`** spawns 5 animated shadow clones of your equipped hero, while **`EKS Susanoo Mecha`** (`3.8×` cyan spectral avatar), **`Global Deployment`** (four `6×` Cloud Avatars), and **`Hyperscale Rumbling`** (a 2-rank legion of sixteen `7.5×` Colossal Titans) dynamically clone your active hero, render attached non-skinned weapons/shields separately from skinned meshes, and align VFX proportionally around every hero height. During melee attacks, **`🐕 柴犬`**, **`🐺 哈士奇`**, and **`🦊 靈狐`** leap forward and whip a chest-height horizontal forward blade cleave across the front arc.

---

## 3. Weapons, Shields & Timed Perfect Parry

### 15 Melee Weapon Styles
Switch weapons anytime outside of an active swing/dodge by clicking the icon bar, scrolling with `Shift + Scroll`, or pressing `O` (`P` for shields).
- **Fast Blades (`Dagger`, `Sword`, `Sword_Golden`, `Cutlass`, `Scimitar`)**: High animation speed (`1.1x–1.35x`) for quick hit-and-dodge skirmishes.
- **Balanced & Cleaving (`Axe`, `Axe_Small`, `Mace`, `Cleaver`, `Bone`)**: Solid damage multipliers with medium swing speed.
- **Heavy & Long-Reach (`Spear`, `Claymore`, `Axe_Double`, `Hammer_Double`, `Scythe`)**: Extended reach (`6.0–7.2` units) and up to `1.55x` Power damage.
- **Close-Range & Standoff Hit Guarantee**: Melee target acquisition automatically covers 360° point-blank contact range and scales with large monster/boss standoff radii so any enemy close enough to strike you in melee can always be hit back.
- **Calligraphy Sumi-e Slashes & Destructible 3D Slopes**: Every melee swing renders a pooled sumi-e ink-and-spark calligraphy slash ribbon (escalating to a golden cross-lash cleave on Hit 3), manga starburst hits, and crossed golden parry arcs; heavy melee swings and Cloud Arts can also shatter **all 44 raised 3D platforms and 29 walkable slopes/ramps** (temporarily disabling their physics colliders for `20s` before overlap-safe recovery).

### 5 Shields & Timed Perfect Parry
You begin with a **Round Shield** equipped (`Shield_Round`, `Shield_Round_2`, `Shield_Square`, `Shield_Spikes`, `Shield_Celtic_Golden`).
- **Standard Guard (`Hold L`)**: Blocks 100% of ordinary frontal melee hits and cactus spikes within 60° of your facing direction. Heavy boss/elite attacks deal 50% damage and break your guard for `1.5s`.
- **Timed Perfect Parry (`Tap L within 0.25s of impact`)**:
  - **Danger Telegraph Fill & Parry Glint Star**: Heavy boss/elite attacks fill a pulsing ground danger zone that flashes gold alongside a **4-point Golden-Cyan Parry Glint Star** during the exact `0.25s` Perfect Parry window.
  - **Zero Damage & No Guard Break**: Completely negates even heavy boss blows without breaking your shield, triggering a crisp golden **Manga Impact Frame + Radial Speedlines** flash.
  - **Projectile Reflection**: Parrying a ranged Cactus or Sunspire Overlord spike reflects the damage back at the attacker for **2× damage**.
  - **Melee Stagger**: Parrying a melee attacker staggers and slows them for `2.5s`, causing them to take **+25% bonus damage** from your counterattacks.
- **Anime Combat Juice, Dodge Afterimages & Hero Power Aura**: Dodging (`U`) leaves translucent cyan **Flash-Step / Shunpo Afterimages** with radial speedlines; Hit-3 Golden Cleaves & heavy crits fire a crimson **`BLACK FLASH!`** impact frame; reaching **`87+ MP`** (or arming a **Rank SS / EX** Cloud Art) surrounds your hero in a rising **Fresnel Power Aura** alongside an elemental **Weapon Enchant Shimmer** matching your armed art *(respects `prefers-reduced-motion` and Low Quality)*.

---

## 4. Cloud Arts, Elemental Synergies & Global Deployment

Earn **MP** (up to 100 MP) by passing **AWS Missions** (`+20 MP` once per mission) or graded **Voice Practice** activities (`5–30 MP` on AWS service discovery signs).

To make combat effortless without memorizing 25 key combinations, the left HUD provides an **MP-driven Cloud Arts picker** (`Ready` · `Base` · `Combos` · `Ult`) plus **`I` / `[` `]` quick-cycling** (`RMB / K` to cast):
- **`Ready` Tab *(Default)***: Automatically shows only the **Base Arts (`12–25 MP`), Awakening Combos (`27–75 MP`), and Ultimate (`87 MP`)** your current MP wallet can actually afford right now—mapping each multi-art combo to its cheapest valid recipe automatically. Press **`I`** (or **`[` / `]`**) to cycle through available arts mid-fight; click any card once to arm it, and click it again or press **`RMB` / `K`** to cast.
- **Manual Rune Toggles (`Base` Tab or keys `3`–`7`)**: Switch to **`Base`** (or press **`3`–`7`** directly) anytime to inspect cooldowns or manually toggle combinations, then press **`RMB` / `K`** to cast.

| Key | Rank | Cloud Art | AWS Theme | Cost / CD | Coverage & Power (@Power 50) |
|---:|:---:|---|---|---|---|
| **`3`** | **B** | **瞬式・事件雷切** (`Event-Driven λ`) | AWS Lambda | `12 MP` / `12s` | `90u` chain + Black Flash · `4.8×` (`240 → 120 → 60`, 3 targets). |
| **`4`** | **B** | **影分身・彈性軍勢** (`Auto Scaling Army`) | EC2 Auto Scaling | `15 MP` / `20s` | `36u` V-charge · 5 shadow clones × `4.8×` (`240` across 3 strikes each) + Shadow Pools. |
| **`6`** | **B** | **結界術・私有雲界** (`Private Cloud Barrier`) | Amazon VPC | `15 MP` / `25s` | `14u` Hex Forcefield Dome · `2.8×` (`140`), 8s 50% damage reduction + knockback. |
| **`5`** | **B** | **領域展開・無量儲存** (`Domain: Infinite Storage`) | Amazon S3 | `20 MP` / `45s` | `18u` Full-Reality S3 Eclipse Domain · `8.4×` (`420`) over 6s + slow. |
| **`7`** | **B** | **終式・跨區復甦** (`Cross-Region Recovery`) | Disaster Recovery | `25 MP` / `60s` | Instant 35% HP heal + 12s astrolabe auto-revive anchor. |

- **Base Elemental Synergies**: Casting **`Event-Driven λ`** while an **`S3 Storage Domain`** is active triggers **Cold-Start Surge** (arcing bonus lightning + slow to every enemy inside the domain); casting **`Auto Scaling Army`** while a **`VPC Barrier`** is active triggers **VPC Peered Fleet** (wider clone reach + knockback).

### Redesigned Monotonic Magic Ranking & 4-Tier Destruction Levels (`B` → `A` → `S` → `SS` → `EX`)
Every Cloud Art now follows a **strict monotonic Rank → Power → Destruction Level progression** with **28/28 unique WebGL1 shaders** (zero visual duplicates) and 1:1 hitbox-to-visual range parity:

| Destruction Level | Who Uses It | What Breaks in the 3D World *(Auto-recovers after `20s`, `15s` for AWS signs)* |
|---|---|---|
| **`Lv.0` — Melee** (`power: 0`) | Standard melee swings (`LMB` / `J`) | Foliage, crates, fences, stalls, carts, lanterns, signs, small rocks (`r ≤ 1.5`), **3D raised platforms & walkable ramps** |
| **`Lv.1` — Arcane** (`power: 1`) | **Rank `B` Base Arts** (`lightning`, `fireball`, `storm`, `shockwave`) & tactical **Rank `A`** wards/domains (`shield-rho-aegis`, `cloudtrail-audit-matrix`, `glacier-deep-archive`, `omniscience`) | Everything in `Lv.0` **+ Trees, Palms, Large Rocks, Crystals, Stone Pillars, Containers & Computers** *(village buildings & walls survive)* |
| **`Lv.2` — Siege** (`power: 2`) | **`frost` Domain finale**, offensive **Rank `A`** (`blade-barrage`, `almighty-push`, `edge-flash`, `kinesis-stream-slash`, `sqs-unlimited-queue`, `kms-golden-chains`), & **ALL Rank `S`** (3-Art Grand Combos) | Everything in `Lv.1` **+ Ruin Walls, Plaza Fountains, Stone Arches, Pylons, Holos & Obstacles** *(major houses, fortress towers & ships survive)* |
| **`Lv.3` — Cataclysmic** (`power: 3`) | **ALL Rank `SS`** (4-Art Mythic Finishers) & **Rank `EX`** (5-Art Ultimates) | **EVERYTHING** — levels **Village Buildings, Fortress Towers, and Pirate Ships** |

#### Rank `A` — 2-Art Awakening Combos (`27–45 MP`, 10 unique pairs · `9.0×`–`13.5×` Power)
| Keys | Cost / CD | Art & AWS Theme | Coverage, Power & Destruction | Distinct Anime Shader |
|---|---|---|---|---|
| **`3 + 6`** | `27 MP` / `25s` | **熾天覆七圓環・神盾天穹** (`Seven Rings of Aegis` · AWS Shield) | `28u × ±10u` frontal shield wall · **`9.0×` (`450`)** + push · **`Lv.2`** | 7 tightly layered upright rose-gold *Rho Aias* petal shields surging forward + repulsion waves |
| **`3 + 4`** | `27 MP` / `20s` | **千刃・容器萬解** (`Fargate Blade Barrage` · AWS Fargate) | `58u × ±13u` corridor · **`9.6×` (`480`)** · **`Lv.2`** | *Gate of Babylon* liquid-gold portals + 18-blade volley |
| **`4 + 6`** | `30 MP` / `25s` | **神羅・負載天征** (`ALB Almighty Push` · ELB) | `32u` follow circle · **`10.0×` (`500`)** + push · **`Lv.2`** | Levitating hero + Chromatic *Shinra Tensei* pressure dome |
| **`3 + 5`** | `32 MP` / `45s` | **六眼審計・萬象追蹤陣** (`CloudTrail Audit Matrix` · CloudTrail) | `34u` circle · **`10.8×` (`540`)** + slow · **`Lv.1`** | *Six Eyes* sacred-geometry cyber-rune circle + radar sweep |
| **`4 + 5`** | `35 MP` / `45s` | **氷河絕域・千年封存** (`Glacier Deep Archive` · S3 Glacier) | `34u` circle · **`11.4×` (`570`)** + slow · **`Lv.1`** | 12 crystalline *Frost Prism* spires + cracked ice crater |
| **`5 + 6`** | `35 MP` / `45s` | **天照・全知之眼** (`CloudWatch Omniscience` · CloudWatch) | `30u` circle (7s) · **`12.0×` (`600`)** + slow · **`Lv.1`** | Mangekyō crimson eye + 24 pitch-black *Amaterasu* flames |
| **`3 + 7`** | `37 MP` / `60s` | **炎呼吸・邊緣瞬閃** (`CloudFront Edge Flash` · CloudFront) | `66u × ±8u` corridor · **`12.3×` (`615`)** · **`Lv.2`** | Twin flame-thunder dragons + crimson-gold *Black Flash* |
| **`4 + 7`** | `40 MP` / `60s` | **水呼吸・無限串流斬** (`Kinesis Stream Slash` · Kinesis) | `52u × ±13u` corridor · **`12.9×` (`645`)** · **`Lv.2`** | *Hokusai Ukiyo-e Water Breathing* sumi-e wave ribbons |
| **`6 + 7`** | `40 MP` / `60s` | **無限箭製・佇列連彈** (`Unlimited Queue Volley` · Amazon SQS) | `34u` offset circle · **`12.9×` (`645`)** · **`Lv.2`** | Sky-dropping golden arrow barrage + gold ripple portal |
| **`5 + 7`** | `45 MP` / `60s` | **王之寶庫・金鑰鎖鏈** (`Gate of KMS Chains` · Amazon KMS) | `36u` offset circle · **`13.5×` (`675`)** + slow · **`Lv.2`** | Liquid-gold *Gate of Babylon* portals + binding chains & ground seal |

#### Rank `S` — 3-Art Grand Awakening Combos (`42–60 MP`, 8 unique arts · `14.4×`–`19.2×` Power · All **`Lv.2 Siege`**)
| Cheapest Keys | Cost / CD | Art & AWS Theme | Coverage, Power & Destruction | Distinct Anime Shader |
|---|---|---|---|---|
| **`3 + 4 + 6`** | `42 MP` / `25s` | **萬象一閃・千本部署陣** (`Thousand Deploy Blades` · CodePipeline) | `36u` offset circle · **`14.4×` (`720`)** · **`Lv.2`** | Swirling emerald *Senbonzakura* 36-blade tornado vortex |
| **`3 + 4 + 5`** | `47 MP` / `45s` | **須佐能乎・容器魔神** (`EKS Susanoo Mecha` · Amazon EKS) | `42u` follow circle · **`15.6×` (`780`)** + push · **`Lv.2`** | `3.8×` cloned hero + Fresnel spectral cursed-flame armor |
| **`3 + 5 + 6`** | `47 MP` / `45s` | **月牙天衝・威脅斷罪** (`GuardDuty Threat Nova` · GuardDuty) | `72u × ±14u` corridor · **`15.6×` (`780`)** · **`Lv.2`** | *Bleach Getsuga Tenshō* crimson-obsidian crescents + *Black Flash* |
| **`4 + 5 + 6`** | `50 MP` / `45s` | **時空回溯・快照結界** (`EBS Snapshot Time Rewind` · EBS) | `38u` circle · **`16.4×` (`820`)** + heavy slow · **`Lv.2`** | Dual glowing celestial Roman-numeral *Clockwork* astrolabes |
| **`3 + 4 + 7`** | `52 MP` / `60s` | **地爆天星・資料湖封印** (`Planetary Devastation` · Lake Formation) | `40u` offset circle · **3×Pull + `17.0×` (`850`)** · **`Lv.2`** | *Chibaku Tensei* gravity dome + 18 orbiting boulders crush |
| **`3 + 6 + 7`** *(or `3+5+7`)* | `52 MP` / `60s` | **天礙震星・基岩星隕** (`Bedrock Titan Meteor` · Amazon Bedrock) | `36u` offset circle · **`17.5×` (`875`)** + push · **`Lv.2`** | Twin *Maximum Meteor* molten basalt spheres + magma crater + *Black Flash* |
| **`4 + 6 + 7`** *(or `4+5+7`)* | `55 MP` / `60s` | **萬象天引・星樞中轉** (`Transit Singularity` · Transit Gateway) | `84u × ±13u` corridor · **`18.3×` (`915`)** + slow · **`Lv.2`** | Spinning Indigo-Cyan *Star-Hub Wormhole* + 6 Transit spoke beams |
| **`5 + 6 + 7`** | `60 MP` / `60s` | **魔貫光殺・光纖專線** (`Dedicated Fiber Beam` · Direct Connect) | `92u × ±8u` corridor · **`19.2×` (`960`)** · **`Lv.2`** | *DBZ Special Beam Cannon* dual-helix violet-gold spiral plasma beam |

#### Rank `SS` — 4-Art Mythic Awakening Combos (`62–75 MP`, 4 iconic Mythic Finishers · `22.0×`–`28.0×` Power · All **`Lv.3 Cataclysmic`**)
| Cheapest Keys | Cost / CD | Art & AWS Theme | Coverage, Power & Destruction | Distinct Anime Shader |
|---|---|---|---|---|
| **`3 + 4 + 5 + 6`** | `62 MP` / `45s` | **誓約勝利・極光聖劍** (`Aurora Excalibur` · Amazon Aurora) | `112u × ±12u` corridor · **`22.0×` (`1100`)** · **`Lv.3`** | 92u sky light pillar → colossal holy sword cleave → emerald-gold spiral beam |
| **`3 + 4 + 6 + 7`** | `67 MP` / `60s` | **虛式「茈」・毫秒爆裂** (`Dynamo Singularity` · DynamoDB) | `118u × ±14u` corridor · **`24.0×` (`1200`)** + push/slow · **`Lv.3`** | Exclusive *Lapse Blue + Reversal Red → Hollow Purple* volumetric convergence cannon |
| **`3 + 4 + 5 + 7`** *(or `3+5+6+7`)* | `72 MP` / `60s` | **伏魔御廚子・無伺服器斬界** (`Malevolent Shrine` · Step Functions) | `72u` circle · **`25.6×` (`1280`)** + slow · **`Lv.3`** | Full-Reality Blood Abyss Domain Expansion + rising Torii Shrine + 8 sure-hit slash waves |
| **`4 + 5 + 6 + 7`** | `75 MP` / `60s` | **無量空處・全知星圖** (`SageMaker Infinite Void` · SageMaker) | `78u` circle · **`28.0×` (`1400`)** + heavy slow · **`Lv.3`** | Full-Reality Gravitational Black Hole Cosmic Domain Expansion + mirror water floor |

#### Rank `EX` — 5-Art Cataclysmic Ultimate (`87 MP` / `60s`, Alternating · **`Lv.3 Cataclysmic`**)
Select **all 5 Cloud Arts (`3`–`7`)** to alternate between **全域部署 / `Global Deployment`** (four `6×` Cloud Avatars) and **地鳴・超大規模踏境 / `Hyperscale Rumbling`** (Founding Titan ribcage + **16 marching `7.5×` Colossal Titans** in 2 staggered wall ranks) across a **`128u` Cracked Magma Tectonic Fissure floor**, leveling structures at **`Lv.3 Cataclysmic`** and defeating ordinary monsters and bosses on contact across 3 execution waves.

*Visual VFX powered by procedural shaders adapted under the MIT License from [`00GameDevs-VFX-Library`](https://github.com/00vchannel/00GameDevs-VFX-Library) (also powering the swirling **Astral Gate** portals, **Prism Parry** shield bursts, and **Thunder Strike** lightning).*

- **Cinematic Magic Camera & Full-Screen HUD Hide (`v20261224-90`)**: Casting any of the 28 Cloud Arts automatically pulls the camera into a tailored cinematic angle and smoothly fades out static HUD panels (top bar, left stats/skills drawer, quest card, minimap, and lower controls bar) while keeping the anime technique banner and mission banners visible so you get an unobstructed full-screen view of every vivid effect.
- **Spoken Technique Callouts (TTS)**: Every cast announces its Cantonese technique name via browser Web Speech synthesis (automatically falling back to other Chinese voices if no Cantonese voice pack is installed; on Linux desktops, launch Chrome with `--enable-speech-dispatcher` to enable system speech voices).

### Hands-Free Streaming Voice Cast (`🎤 Voice Cast` — Browser & On-Device LiteRT.js)
Click **`🎤 Voice Cast`** on the right edge of the HUD to continuously listen for **English**, **Cantonese (`粵語`)**, or **Mandarin (`中文`)** combat commands—automatically following your active UI language with zero extra clicks per cast:
- **Short Battle-Cry Phrases Work Best**: Speak a short 2–5 word English phrase or 4–8 character Chinese battle cry (open **Combat Guide → Voice Cast** for all 28 recommended battle cries), for example:
  - **Base Spells**: `"Cast Lambda lightning!"` / `「出招，閃電雷切！」` · `"Summon Auto Scaling army!"` / `「召喚影分身火球！」` · `"Freeze with S3 storage!"` / `「領域展開，冰封凍住佢！」` · `"Open VPC barrier!"` / `「展開私有雲結界！」` · `"Heal cross-region recovery!"` / `「快啲幫我補血治療！」`
  - **Combos & Ultimates**: `"Drop Bedrock titan meteor!"` / `「天礙震星，召喚基岩隕石！」` · `"Unleash Aurora Excalibur!"` / `「誓約勝利，發動極光聖劍！」` · `"Unleash global deployment rumbling ultimate!"` / `「發動終極奧義，全域部署地鳴大招！」`
  - **Weapons & Defense**: `"Switch to sword!"` / `「幫我拔刀換長劍！」` · `"Switch to axe!"` / `「換重型戰斧！」` · `"Raise shield and block!"` / `「舉起盾牌格擋！」` · `"Dodge roll now!"` / `「立即閃避翻滾！」`
- **Dual Speech Recognition Engines (`Settings → Speech Recognition Engine`)**:
  - **`Auto` *(Default)***: Uses fast native **Browser Web Speech** on Desktop Chrome/Safari/Edge (`0 MB` download), and automatically activates **On-Device LiteRT.js (`SenseVoiceSmall` INT8, `~231 MB` cached once in browser OPFS)** on **iOS/iPadOS Chrome (`CriOS`)** and browsers without Web Speech.
  - **`Browser Web Speech`** or **`On-Device LiteRT.js (Offline)`**: You can explicitly pin either engine in **Settings** on Windows 11, macOS, Linux, or iPadOS (for 100% offline Cantonese/Mandarin/English recognition with zero cloud ASR dependency).
- **Zero Mic Contention & Auto-Pause**: Opening a graded **Voice Practice** task (protected by **Voice Task Stealth**) or clicking the **NPC Chat Mic** automatically pauses Voice Cast (`⏸ Voice Cast`) and resumes when you return to combat. A live pill below the button displays the latest heard command (`Heard: "..."`).

---

## 5. World Regions, Guides & Bestiary

### Seven Realms & 22 NPC Guides
Each realm features distinct **NPC Guide characters** across **22 guide spots** (connected by 6 glowing Astral Gate portals around Cloudlands Village), biome architecture kits, and AWS service discoveries (302 total across the world). Active guides display a **golden marker**; completed guides turn **emerald green**:

| Region | NPC Guide Characters | Environmental / Biome Feature | Boss / Super Monster |
|---|---|---|---|
| **Cloudlands Village** *(Central Hub)* | **4 Village Guides** (`peasant_girl.fbx`, `KnightCharacter.glb`, `castle_guard_01.fbx`, `RobotExpressive.glb`) | Safe central village hub + 3 hidden cosmetic caches + 6 Astral Gates | **Crystal Warden** *(northeast of Crystal Ruins)* |
| **Frostpeak Highlands** *(Northwest Gate)* | **3 Highland Rangers** (`Mountain ranger`, `Glacier architect`, `Frostpeak sage`) | **Highland Tailwind**: `+20%` movement speed in the northern highlands (`z < 0`) | **Frostpeak Titan** *(Glacial Shockwave + 2.5s Frost Slow)* |
| **Sunspire Desert** *(Northeast Gate)* | **3 Desert Wayfinders** (`Desert wayfinder`, `Oasis cartographer`, `Sunspire oracle`) | **Sunspire Oasis**: `+4 HP/s` regeneration near the central oasis (`(45, -35)`) | **Sunspire Overlord** *(3-Way Fan Spike Volley)* |
| **Forgotten Vault** *(South Gate)* | **3 Vault Scholars** (`Vault scholar`, `Archive sentinel`, `Sanctum keeper`) | **Compute Overclock**: `+20%` melee attack speed in the central chamber | **Vault Nightlord** *(Shadow Step teleport ambush)* |
| **IAM Citadel** *(Southwest Gate)* | **3 Security Guides** (`Citadel warden`, `Policy scribe`, `Vault sentinel`) | Lazy-loaded Kenney CC0 fortress & banner kit, AWS IAM/Security hub | **Citadel Warden** *(Explicit-Deny frontal reflector)* |
| **Bedrock Foundry** *(Southeast Gate)* | **3 GenAI Guides** (`Model architect`, `Agent smith`, `Inference keeper`) | Lazy-loaded industrial foundry kit, Amazon Bedrock & GenAI hub | **Foundry Colossus** *(3-point Artillery Barrage)* |
| **Edge Archipelago** *(North Gate)* | **3 Edge Guides** (`Harbor captain`, `Edge navigator`, `Stream courier`) | Lazy-loaded sunlit harbor/island kit, CloudFront & Edge networking hub | **Archipelago Kraken** *(Abyssal Vortex pull)* |

### 35-Monster Bestiary
Across all seven realms, you will battle **35 animated creature species** from the CC0 Quaternius & KayKit collections across **12 combat behaviors** (`melee`, `ranged`, `charger`, `bomber`, `shielded`, `summoner`, `puller`, `artillery`, `hazard`, `reflector`, `splitter`, and `spawner`):
- **Cloudlands Village & Outskirts**: `Ghost` *(ally healer)*, `Green demon`, `Cyclops`, `Skull`, `Whispering treant` (`Tree`, bomber), `Mirrorwater crab` (`Crab`), `Cloud hornet` (`Bee`), `Crimson demon` (`Demon`), `Bamboo guardian` (`Panda`, shielded), `Highland stag` (`Deer`, charger), `Sunspire wyvern` (`YellowDragon`, fire charger), `Void stalker` (`Alien`, void blink), `Vault sentinel` (`Alien_Tall`, bomber), `Cloudland boar` (`Pig`, charger), `Meadow pecker` (`Chicken`), and `Spore cap` (`Mushroom`, poison hazard).
- **Frostpeak Highlands**: `Frostpeak yeti` (`Yeti`, frost shielded), `Frostfang wolf` (`Wolf`, frost charger), `Glacier hopper` (`Penguin`, frost charger), `Sandstone hornback` (`Triceratops`, front-armored), `Bamboo guardian` (`Panda`), `Highland stag` (`Deer`), `Sunspire wyvern`, and `Ghost`.
- **Sunspire Desert**: `Sunspire cactus` (`Cactus`, ranged spikes), `Dune raptor` (`Velociraptor`, fire charger), `Sunspire viper` (`Snake`, venom hazard), `Canyon rex` (`Trex`, apex charger), `Sandstone hornback` (`Triceratops`), `Sunspire wyvern`, `Cloud hornet`, and `Crimson demon`.
- **Forgotten Vault**: `Vault bat` (`Bat`), `Vault weaver` (`Spider`, poison hazard), `Archive necromancer` (`SkeletonMage`, void spawner), `Citadel boneguard` (`SkeletonWarrior`, reflector), `Spore cap` (`Mushroom`), `Void stalker`, `Vault sentinel`, `Skull`, and `Ghost`.
- **IAM Citadel**: `Citadel boneguard` (`SkeletonWarrior`, reflector), `Policy enforcer` (`CitadelKnight`, Explicit-Deny reflector), `Archive necromancer` (`SkeletonMage`, spawner), `Crimson demon`, `Cyclops`, `Ghost`, `Vault sentinel`, and `Skull`.
- **Bedrock Foundry**: `Bedrock automaton` (`FoundryMech`, artillery), `Inference drone` (`FoundryDrone`, artillery), `Void stalker`, `Vault sentinel`, `Sunspire wyvern`, `Crimson demon`, and `Cyclops`.
- **Edge Archipelago**: `Edge reef shark` (`Shark`, frost charger), `CloudFront ray` (`MantaRay`, frost ranged), `Reef kraken` (`Cthulhu`, abyssal vortex puller), `Reef slime-toad` (`Frog`, splits on death), `Mirrorwater crab`, `Sunspire wyvern`, and `Cloud hornet`.

---

## 6. Voice Practice, Gemma 4 WebAI NPC Chat & Earning MP

1. Click any **AWS Service Sign**, **Building Plaque**, or **Mission Service Badge**—or walk up to an AWS sign and press **`G`** or click the **`#explore-hint`** HUD prompt (which prioritizes the AWS sign whenever it is closer than a nearby guide, even while an AWS lab mission or background setup/cleanup/grading is running)—to open the **Service Reader**.
2. Click **Voice practice** to choose between:
   - **Read Aloud (`5 / 10 / 15 MP`)**: Available across all 302 AWS service discoveries in **English (`en-US`)**, **Cantonese (`zh-HK`)**, and **Mandarin (`zh-CN`)**.
   - **Answer a Question (`10 / 20 / 30 MP`)**: Available on services with approved Q&A questions.
3. Speak using your computer's microphone or click **Use phone microphone (QR)** to pair your phone. Passing with a score of `60+` awards MP directly to your server-backed wallet and marks the service discovery as **Read**.
4. **On-Device Gemma 4 WebAI NPC Chat (Off-Thread WebGPU Worker)** *(Optional)*: Desktop WebGPU browsers (`4 GB+` RAM; cleanly skipped on iOS/mobile to prevent OOM) automatically download and cache **Gemma 4 E2B** once in OPFS and run inference inside a background Web Worker (`55+ FPS` with zero UI freeze — check **Settings** for the live `Gemma 4` / `Fallback` indicator). Once ready, press **`G`** near a guide (works for **both guests and signed-in players**) for live AI conversations with NPC persona, region, and chat-history context via typing or the **`🎤`** mic button. When Gemma 4 is unavailable, the chat input stays hidden cleanly.
5. **Recommended Browser & Live Debug HUD (`Settings → Graphics → Show debug HUD`)**: **Google Chrome** is recommended for the best 3D WebGL, Voice Cast, and local WebGPU experience (other browsers show a localized, dismissible recommendation banner). For troubleshooting performance, keyboard focus, or speech recognition, enable **Settings → Graphics → Show debug HUD** (or append `?debug=1` to the URL) to view live `PERF`, `KBD`, `HERO`, `VOX`, and `SYS` telemetry with one-click **Copy** JSON diagnostics.

---

## 7. Shared Co-op Multiplayer & Standalone Safe Solo Mode

When Co-op Multiplayer is enabled on your environment:
- **Co-op Pill (`Co-op: N Online`)**: Shows teammates in your realm with live 3D weapons, shields, color tints, and Cloud Arts visuals, syncs **destructible world props** across players, broadcasts passed missions, and credits shared monster and Cloudlands Guardian boss kills (`CO-OP KILL!`) to all contributors who dealt damage within 30 seconds.
- **Teams & Private Team Chat**: Create or join a squad of up to **4 players** using a **4-character team code** for **private cross-map Team Chat** (messages are capped at 160 chars, rate-limited, URL-masked, and profanity-filtered server-side).
- **Single Active Game Session per Account**: Opening the game with the same account in a second browser tab or device transfers control to the newest window and locks the earlier window (**Session Active Elsewhere** with **Take Over Here** or **Switch Account**). Standalone `/marks.html` and `/tasks.html` pages can still be opened alongside your active game.
- **Display Names & Persistent Preferences**: Your Co-op display name supports `2–20` characters (`letters`, `numbers`, `CJK`, `spaces`, `-`, and `_`; HTML/control/BiDi characters and blocked terms are rejected) and is saved with your account so it carries over across devices (subject to a daily change limit). Leave it blank to keep your saved name or default `Warrior-XXXX` tag.
- **Room Settings & Idle Auto-Pause**: Click the Co-op pill to set your display name or choose a room (when your instructor enables multiple sections). Inactive background tabs pause after 2 minutes (`Co-op: Paused`) and automatically rejoin when you return or move.
- **Switch to Standalone Solo Anytime**:
  1. Click the Co-op pill, uncheck **Enable Co-op Multiplayer**, and click **Save & Connect**.
  2. Or open `/?solo=1` (also linked as **Play V2 (Solo Mode)** inside `/tasks.html`) to skip all multiplayer connections completely.
  3. Or use the lightweight zero-3D **`/tasks.html`** portal linked directly inside the Co-op dialog.
  4. If Co-op encounters repeated runtime errors, V2 automatically isolates it (`Co-op: Safe Solo`) and restores solo monster combat so your AWS missions are never interrupted.

---

## 8. Visual Effects (VFX) Credits & Effect Non-Endorsement

AWS Warrior V2 uses original procedural WebGL1 / GLSL ES 1.00 shaders (`Three.js r118.1`) across melee combat and all **28 Cloud Arts**:
- **Full-Reality Domain Expansions**: *SageMaker Infinite Void* (gravitational-lens black hole + mirror water ripples), *Step Functions Malevolent Shrine* (blood abyss + rising Torii gate + sweeping razor slashes), and *Domain: Infinite Storage* (S3 emerald-gold eclipse + aurora monoliths).
- **Signature Anime Magic Shaders**: *Hollow Purple* Red/Blue raymarched convergence orbs & twisted vortex beams (*Dynamo Singularity*, *Transit Singularity*), *Black Flash* branching jagged lightning (*Raikiri*, *Edge Flash*, *Titan Meteor*, *GuardDuty Threat Nova*), *Maximum Meteor* cracked molten basalt + magma crater, *Getsuga Tenshō* crimson-obsidian crescents, *Hokusai Ukiyo-e Water Breathing* ribbons (*Kinesis Stream Slash*), *Gate of Babylon* liquid-gold portals (*Blade Barrage*, *KMS Chains*, *SQS Volley*, *CodePipeline*), *Rho Aias* 7-petal hexagonal barrier (*Shield Advanced*), *Special Beam Cannon / Excalibur* spiral plasma beams (*Direct Connect*, *Aurora Excalibur*), *Glacier Frost Prisms*, and *Shadow Summon Pools* (*Auto Scaling Army*).
- **Open-Source Attribution & Non-Endorsement**: Core procedural VFX adapted under the MIT License from [`00vchannel/00GameDevs-VFX-Library`](https://github.com/00vchannel/00GameDevs-VFX-Library), with WebGL arena VFX architecture inspired by *Shibuya Rumble* (`web-game/v2/assets/sources.json`, also viewable in-game via **`VFX & Sources`** in the footer). All shaders are original independent educational implementations inspired by classic anime aesthetics (*Jujutsu Kaisen*, *Naruto*, *Bleach*, *Demon Slayer*, *Fate/stay night*, *Dragon Ball Z*, *Attack on Titan*) and are **not affiliated with, sponsored by, or endorsed by any anime copyright holders, game studios, or AWS**.
