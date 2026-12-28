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
| **`Space`** *(or click `Space Attack`)* | Melee Attack | Swings your equipped weapon (or punches if Unarmed) |
| **`1` / `2` / `0`** | Quick Weapon Select | Equips **Sword** (`1`), **Axe** (`2`), or **Unarmed** (`0`) |
| **`C` / `Shift + C`** *(or `Shift + Scroll`)* | Cycle Weapons | Cycles forward/backward through all 15 melee styles |
| **`V` / `Shift + V`** | Cycle Shields | Cycles forward/backward through all 5 shields + No shield |
| **`R`** *(Hold)* | Block & **Perfect Parry** | Hold to block frontal attacks (within 60°). Press within **0.25s** before impact for a **Timed Perfect Parry** |
| **`Q`** *(or click `Q Dodge`)* | Dodge Roll | Dash backward (or toward held movement key) with brief invulnerability |
| **`3` `4` `5` `6` `7`** | Toggle Cloud Arts *(Manual)* | Toggles individual Base Cloud Arts manually (`Base` tab / advanced combos) |
| **`Z` / `Shift + Z`** *(or `[` / `]`)* | Cycle Available Cloud Arts | Steps smoothly through all Cloud Arts your current MP can cast |
| **`X`** *(or click `Cast` / `X Magic`)* | Cast Cloud Arts | Unleashes the armed Cloud Art or selected combination |
| **`G`** *(or click `G Get task` / `#explore-hint`)* | Talk to Guide / Open Nearby AWS Sign | Within `12` units of a guide (or standing in front of an AWS sign within `7.5` units): starts a mission on a golden guide, opens the RPG chat bar on a cooldown/completed guide, or opens **Voice Practice** on an AWS sign whenever the sign is closer than a nearby guide; use **Mission details** on the Quest Card to reopen active instructions from anywhere |
| **`Esc`** | Close Dialogue Bar | Closes the non-blocking bottom RPG dialogue bar |
| **`F`** *(or click `F Open chest`)* | Open Hidden Cache | Opens a nearby glowing treasure chest in Cloudlands Village |
| **Walk into Gate** *(or press `T`)* | Region Travel | Teleports between Cloudlands Village and the three outer realms |
| **`E` / `Shift + E`** *(or click `E View` / Double-click canvas)* | Switch / Reset Camera View | Cycles through 5 predefined viewports (`Default`, `Close`, `Wide`, `Overhead`, `Front`), or resets immediately back to `Default` after manual mouse orbit/zoom |
| **`Mouse Scroll`** | Camera Zoom | Smoothly zooms the 3D camera in or out |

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

- **Hero-Aware Magic & Quadruped Forward Attacks**: Casting **`Auto Scaling Army`** spawns 5 animated shadow clones of your equipped hero, while **`EKS Susanoo Mecha`** (`3.8×` cyan spectral avatar), **`Global Deployment`** (four `6×` Cloud Avatars), and **`Hyperscale Rumbling`** (four `7.5×` Colossal Titans) dynamically clone your active hero, render attached non-skinned weapons/shields separately from skinned meshes, and align VFX armor/ribs/skulls proportionally around every hero height. During melee attacks, **`🐕 柴犬`**, **`🐺 哈士奇`**, and **`🦊 靈狐`** leap forward and whip a chest-height horizontal forward blade cleave across the front arc.

---

## 3. Weapons, Shields & Timed Perfect Parry

### 15 Melee Weapon Styles
Switch weapons anytime outside of an active swing/dodge by clicking the icon bar, scrolling with `Shift + Scroll`, or pressing `C`.
- **Fast Blades (`Dagger`, `Sword`, `Sword_Golden`, `Cutlass`, `Scimitar`)**: High animation speed (`1.1x–1.35x`) for quick hit-and-dodge skirmishes.
- **Balanced & Cleaving (`Axe`, `Axe_Small`, `Mace`, `Cleaver`, `Bone`)**: Solid damage multipliers with medium swing speed.
- **Heavy & Long-Reach (`Spear`, `Claymore`, `Axe_Double`, `Hammer_Double`, `Scythe`)**: Extended reach (`6.0–7.2` units) and up to `1.55x` Power damage.
- **Close-Range & Standoff Hit Guarantee**: Melee target acquisition automatically covers 360° point-blank contact range and scales with large monster/boss standoff radii so any enemy close enough to strike you in melee can always be hit back.
- **Calligraphy Sumi-e Slashes & Destructible 3D Slopes**: Every melee swing renders a pooled sumi-e ink-and-spark calligraphy slash ribbon (escalating to a golden cross-lash cleave on Hit 3), manga starburst hits, and crossed golden parry arcs; heavy melee swings and Cloud Arts can also shatter **all 44 raised 3D platforms and 29 walkable slopes/ramps** (temporarily disabling their physics colliders for `20s` before overlap-safe recovery).

### 5 Shields & Timed Perfect Parry
You begin with a **Round Shield** equipped (`Shield_Round`, `Shield_Round_2`, `Shield_Square`, `Shield_Spikes`, `Shield_Celtic_Golden`).
- **Standard Guard (`Hold R`)**: Blocks 100% of ordinary frontal melee hits and cactus spikes within 60° of your facing direction. Heavy boss/elite attacks deal 50% damage and break your guard for `1.5s`.
- **Timed Perfect Parry (`Press R within 0.25s of impact`)**:
  - **Zero Damage & No Guard Break**: Completely negates even heavy boss blows without breaking your shield.
  - **Projectile Reflection**: Parrying a ranged Cactus or Sunspire Overlord spike reflects the damage back at the attacker for **2× damage**.
  - **Melee Stagger**: Parrying a melee attacker staggers and slows them for `2.5s`, causing them to take **+25% bonus damage** from your counterattacks.

---

## 4. Cloud Arts, Elemental Synergies & Global Deployment

Earn **MP** (up to 100 MP) by passing **AWS Missions** (`+20 MP` once per mission) or graded **Voice Practice** activities (`5–30 MP` on AWS service discovery signs).

To make combat effortless without memorizing 25 key combinations, the left HUD provides an **MP-driven Cloud Arts picker** (`Ready` · `Base` · `Combos` · `Ult`) plus **`Z` / `[` `]` quick-cycling**:
- **`Ready` Tab *(Default)***: Automatically shows only the **Base Arts (`12–25 MP`), Awakening Combos (`27–72 MP`), and Ultimate (`87 MP`)** your current MP wallet can actually afford right now—mapping each multi-art combo to its cheapest valid recipe automatically. Press **`Z`** (or **`[` / `]`**) to cycle through available arts mid-fight; click any card once to arm it, and click it again or press **`X`** to cast.
- **Manual Rune Toggles (`Base` Tab or keys `3`–`7`)**: Switch to **`Base`** (or press **`3`–`7`** directly) anytime to inspect cooldowns or manually toggle combinations, then press **`X`** to cast.

| Key | Cloud Art | AWS Theme | Cost / Cooldown | Effect |
|---:|---|---|---|---|
| **`3`** | **瞬式・事件雷切** (`Event-Driven λ`) | AWS Lambda | `12 MP` / `12s` | Chains lightning up to 120 units across 3 targets (`100%`, `50%`, `25%` damage). |
| **`4`** | **影分身・彈性軍勢** (`Auto Scaling Army`) | EC2 Auto Scaling | `15 MP` / `20s` | Summons 5 animated shadow clones that advance and strike 3 times each. |
| **`5`** | **領域展開・無量儲存** (`Domain: Infinite Storage`) | Amazon S3 | `20 MP` / `45s` | Creates a 16-unit domain for 6s dealing 6 damage pulses + final burst and slowing enemies. |
| **`6`** | **結界術・私有雲界** (`Private Cloud Barrier`) | Amazon VPC | `15 MP` / `25s` | Forms a 12-unit ward for 8s that halves incoming damage and knocks back intruders. |
| **`7`** | **終式・跨區復甦** (`Cross-Region Recovery`) | Disaster Recovery | `25 MP` / `60s` | Places a 12s recovery anchor (after a 1s windup) that intercepts one lethal/low-HP hit and restores you to 35% HP at the anchor. |

### Anime × AWS Awakening Combo Arts (1-Click Presets or 2/3/4 Manual Arts)
Select any Awakening Combo directly from **`Ready`** / **`Combos`** (or toggle **`2`, `3`, or `4` Base Arts** manually via **`3`–`7`**) to unleash a dedicated **Anime × AWS Combo Art** with a 2-line English + Chinese banner and single Cantonese art announcement. When picked from **`Ready`** / **`Combos`**, the game automatically selects the **cheapest MP** recipe highlighted in bold below:

#### Tier 1 — 2-Art Awakening Combos
| Cheapest Combo Keys | English / Chinese Banner | Cheapest MP / Shared Cooldown | AWS Service Theme | Anime Reference & Combat Effect |
|---|---|---|---|---|
| **`3 + 4`** *(or `4 + 5`)* | **`Fargate Blade Barrage`**<br>**千刃・容器萬解** | **`27 MP`** / `20s` *(or `35 MP` / `45s`)* | AWS Fargate & Amazon ECS | *Bleach (Senbonzakura) / Fate (Gate of Babylon)* — Opens 5 golden container portals behind the Warrior and fires **18 glowing blades** up to **75 units** ahead across 3 staggered volleys (`2.2×` Power per volley). |
| **`3 + 5`** | **`Dynamo Singularity`**<br>**赫式・毫秒爆裂** | **`32 MP`** / `45s` | Amazon DynamoDB | *Jujutsu Kaisen (Hollow Purple `虛式「茈」`)* — Fuses *Blue (`蒼`)* and *Red (`赫`)* orbs in front of the Warrior into a **colossal 18-unit Hollow Purple (`茈`) sphere** that **shoots 115 units across the map**, dealing **4 sweeping waves of `3.4×` Power** damage + knockback (plus **Cold-Start Surge** lightning). |
| **`4 + 6`** (**`30 MP`**) | **`ALB Almighty Push`**<br>**神羅・負載天征** | Elastic Load Balancing (ALB) | *Naruto (Shinra Tensei `神羅天征`)* — The Warrior flies up into the sky (`y = 18`) while a **360° gravity sphere** and 16 radial shock-spikes expand outward directly from his body across **32 units**, dealing **`3.0×` Power** damage per wave and hurling enemies backward (`6` units) while summoning **VPC Peered Fleet** shadow clones. |
| **`5 + 6`** *(or `6 + 7`)* | **`CloudWatch Omniscience`**<br>**天照・全知之眼** | **`35 MP`** / `45s` *(or `40 MP` / `60s`)* | Amazon CloudWatch & AWS X-Ray | *Naruto (Sharingan & Amaterasu `天照`)* — Darkens the field into an obsidian void and erupts **24 roaring pitch-black Amaterasu flame pillars** (`0x050208`) with a floating Mangekyō eye and sweeping X-Ray beam that pulse **6 times over 7s** (`1.8×` Power + `1.5s` slow). |
| **`3 + 7`** *(or `4 + 7`)* | **`CloudFront Edge Flash`**<br>**炎呼吸・邊緣瞬閃** | **`37 MP`** / `60s` *(or `40 MP` / `60s`)* | Amazon CloudFront | *Demon Slayer (Thunderclap and Flash × Rengoku)* — Unleashes **twin spiraling flame-and-thunder dragon helices** and 8 sequential Edge-PoP fire pillars along a **65-unit** corridor for **3 rapid slashes** (`3.2×` Power each). |
| **`5 + 7`** | **`Bedrock Titan Meteor`**<br>**天礙震星・基岩星隕** | **`45 MP`** / `60s` | Amazon Bedrock | *Naruto (Tengai Shinsei `天礙震星`)* — Tears open a sky portal and drops **twin colossal craggy rock boulders** straight down from the sky **22 units** ahead after `1.2s`, dealing **`9.0×` Power** AoE damage across a **26-unit** radius and raising tectonic spires. |

#### Tier 2 — 3-Art Grand Awakening Combos
| Cheapest Combo Keys *(Cheapest MP)* | English / Chinese Banner | AWS Service Theme | Anime Reference & Combat Effect |
|---|---|---|---|
| **`3 + 4 + 5`** (**`47 MP`**) | **`EKS Susanoo Mecha`**<br>**須佐能乎・容器魔神** | Amazon EKS | *Naruto (Complete Body Susanoo `完成体・須佐能乎`)* — Manifests a **3.8× glowing cyan spectral clone of your active hero inside proportionally scaled Susanoo wireframe armor & hexagonal ribcage rings** around the Warrior, cleaving **4 times** with twin energy katanas across a **42-unit** radius (`4.2×` Power + knockback per cleave). |
| **`3 + 5 + 6`** (**`47 MP`**) *(or `4 + 5 + 6`)* | **`Step Functions Malevolent Shrine`**<br>**伏魔御廚子・無伺服器斬界** | AWS Step Functions | *Jujutsu Kaisen (Malevolent Shrine `伏魔御廚子`)* — Summons a **16-unit dark-crimson Torii Shrine** and unleashes **8 rapid omnidirectional Cleave & Dismantle (`捌` & `解`) slash waves** across a **38-unit** radius over `4.5s` (`2.8×` Power + slow per wave). |
| **`3 + 6 + 7`** (**`52 MP`**) *(or `3/4 + 5 + 7`)* | **`Lake Formation Planetary Devastation`**<br>**地爆天星・資料湖封印** | AWS Lake Formation | *Naruto (Chibaku Tensei `地爆天星`)* — Launches a **pitch-black gravity singularity** into the sky (`y = 24`) `22` units ahead that rips **18 massive earthen boulders** up from the ground into a floating planetoid, pulling enemies inward 3 times before an **`8.5×` Power** AoE crush. |
| **`4 + 6 + 7`** (**`55 MP`**) *(or `5 + 6 + 7`)* | **`EBS Snapshot Time Rewind`**<br>**時空回溯・快照結界** | Amazon EBS Snapshots | *JoJo's Bizarre Adventure / Bleach (Santen Kesshun)* — Projects a **34-unit golden celestial clockwork astrolabe** with counter-rotating hands that heavily slows enemies (`2.5s`) and pulses **4 golden time-shockwaves** (`3.4×` Power each). |

#### Tier 3 — 4-Art Mythic Awakening Combos
| Cheapest Combo Keys *(Cheapest MP)* | English / Chinese Banner | AWS Service Theme | Anime Reference & Combat Effect |
|---|---|---|---|
| **`3 + 4 + 5 + 6`** (**`62 MP`**) *(or `+7`)* | **`Aurora Excalibur`**<br>**誓約勝利・極光聖劍** | Amazon Aurora Global DB | *Fate/Stay Night (Excalibur `約束された勝利の剣`)* — First points a **92-unit towering light beam to the sky** gathering photon rings, then **cuts down from the sky with a colossal holy sword** into a **110-unit blinding golden-cyan Excalibur beam** (`4` devastating ticks of `4.8×` Power each). |
| **`3 + 5 + 6 + 7`** (**`72 MP`**) *(or `4+5+6+7`)* | **`SageMaker Infinite Void`**<br>**無量空處・全知星圖** | Amazon SageMaker | *Jujutsu Kaisen (Unlimited Void `無量空處`)* — Encloses a **44-unit** radius in a **deep-space cosmic black dome** with an event-horizon accretion disk and 24 orbiting stars, heavily slowing enemies for `6s` across **6 neural-overload bursts** (`3.2×` Power + `6.0×` finale). |

### Ultimate: 全域部署 / Global Deployment & 地鳴・超大規模踏境 / Hyperscale Rumbling (Alternating)
Select **all 5 Cloud Arts (`3`–`7`)** to transform the cast button into **全域部署** or **地鳴・踏境 (`87 MP`, `60s` cooldown)**, **strictly alternating** between the two cataclysmic 5-Art forms on each cast (the cast button always previews which form is queued next):
- **Cast 1, 3, 5… — 全域部署 / `Global Deployment`**: Summons **four giant Cloud Avatars** (6× player size) facing outward in cardinal directions with 24 sky-to-ground judgement pillars, tectonic magma fissures, and erupting rock spires across the 128-unit zone (representing AWS Global Multi-Region Infrastructure).
- **Cast 2, 4, 6… — 地鳴・超大規模踏境 / `Hyperscale Rumbling`** *(Attack on Titan — The Rumbling `地鳴` × AWS Hyperscale Infrastructure)*: Erects the **Founding Titan's colossal white skeletal ribcage and spine** at the caster's position and unleashes a **ring of 7.5× crimson Colossal Titans marching outward** across the 128-unit radius in clouds of scalding steam and molten footsteps (representing AWS planet-scale hyperscale compute power).
- Both forms release three expanding execution waves across a **128-unit radius** that defeat ordinary monsters and bosses on contact (blocked only by solid walls and buildings).

### 10 New AWS × 動漫 Cloud Arts (Unified Into the 28-Art Pool)

| All 28 Cloud Arts Showcase | `Dedicated Fiber Beam` (`68u` NEW) | `Hyperscale Rumbling` (`ULTIMATE`) |
| :---: | :---: | :---: |
| ![All 28 Cloud Arts Showcase Banner](docs/images/v89_all_28_cloud_arts_banner.jpg) | ![Direct Connect Dedicated Fiber Beam 68u with Ready (28) HUD](docs/images/v89_direct_connect_beam.jpg) | ![Hyperscale Rumbling 128u Colossal Titans Ultimate](docs/images/v89_hyperscale_rumbling.jpg) |
All 10 procedural AWS × 動漫 Cloud Arts are now part of the **unified 28-art server-authoritative pool** (`5` Base + `10` Tier-1 2-Art + `10` Tier-2 3-Art + `2` Tier-3 4-Art + `1` Alternating 5-Art Ultimate). Cast them via **`Ready` / `Combos`**, **`Z` / `[` `]`**, **`3–7` runes + `X`**, **Combat Guide `Cast` buttons**, or **`🎤 Voice Cast`**:

| Tier & Keys | Cost / CD | Name (動漫 Style) | AWS Service | Coverage & Effect | Voice Triggers |
|---|---|---:|---|---|---|
| **Tier 1:** `3 + 6` | `27 MP` / `25s` | **熾天覆七圓環・神盾天穹** (*Seven Rings of Aegis*) | AWS Shield Advanced | `24u` dome (centered) · `2× 1.6×` Power + push | `"shield advanced"`, `"神盾"` |
| **Tier 1:** `4 + 5` | `35 MP` / `45s` | **氷河絕域・千年封存** (*Glacier Deep Archive*) | Amazon S3 Glacier | `32u` ice arena · `3× 1.8×` Power + slow | `"glacier"`, `"冰川"`, `"千年封存"` |
| **Tier 1:** `4 + 7` | `40 MP` / `60s` | **水呼吸・無限串流斬** (*Kinesis Stream Slash*) | Amazon Kinesis | `36u` wave corridor (`±12u`) · `3× 2.4×` Power | `"kinesis"`, `"串流"`, `"水呼吸"` |
| **Tier 1:** `6 + 7` | `40 MP` / `60s` | **六眼審計・萬象追蹤陣** (*CloudTrail Audit Matrix*) | AWS CloudTrail | `38u` domain · `3× 1.9×` Power + slow | `"cloudtrail"`, `"審計"`, `"六眼"` |
| **Tier 2:** `3 + 4 + 6` | `42 MP` / `25s` | **無限箭製・佇列連彈** (*Unlimited Queue Volley*) | Amazon SQS | `34u` rain · `3× 2.2×` Power | `"sqs"`, `"佇列"`, `"無限箭製"` |
| **Tier 2:** `4 + 5 + 6` | `50 MP` / `45s` | **王之寶庫・金鑰鎖鏈** (*Gate of KMS Chains*) | Amazon KMS | `28u` chains · `3× 2.5×` Power + slow | `"kms"`, `"金鑰"`, `"王之寶庫"` |
| **Tier 2:** `3 + 4 + 7` | `52 MP` / `60s` | **萬象一閃・千本部署陣** (*Thousand Deploy Blades*) | AWS CodePipeline | `34u` blade rain · `3× 2.6×` Power | `"codepipeline"`, `"千本"`, `"部署陣"` |
| **Tier 2:** `3 + 6 + 7` | `52 MP` / `60s` | **月牙天衝・威脅斷罪** (*GuardDuty Threat Nova*) | Amazon GuardDuty | `60u` corridor (`±13u`) · `3× 3.2×` Power | `"guardduty"`, `"月牙"`, `"威脅斷罪"` |
| **Tier 2:** `4 + 5 + 7` | `60 MP` / `60s` | **萬象天引・星樞中轉** (*Transit Singularity*) | AWS Transit Gateway | `76u` forward Hollow Purple corridor · `3× 2.8×` Power + pull | `"transit gateway"`, `"萬象天引"` |
| **Tier 2:** `5 + 6 + 7` | `60 MP` / `60s` | **魔貫光殺・光纖專線** (*Dedicated Fiber Beam*) | AWS Direct Connect | `68u` fiber beam (`±10u`) · `3× 3.5×` Power | `"direct connect"`, `"光纖"`, `"魔貫光殺"` |

*Visual VFX powered by procedural shaders adapted under the MIT License from [`00GameDevs-VFX-Library`](https://github.com/00vchannel/00GameDevs-VFX-Library) (also powering the swirling **Astral Gate** portals, **Prism Parry** shield bursts, and **Thunder Strike** lightning).*

- **Cinematic Magic Camera & Full-Screen HUD Hide (`v20261224-90`)**: Casting any of the 28 Cloud Arts automatically pulls the camera into a tailored cinematic angle and smoothly fades out static HUD panels (top bar, left stats/skills drawer, quest card, minimap, and lower controls bar) while keeping the anime technique banner and mission banners visible so you get an unobstructed full-screen view of every vivid effect.
- **Spoken Technique Callouts (TTS)**: Every cast announces its Cantonese technique name via browser Web Speech synthesis (automatically falling back to other Chinese voices if no Cantonese voice pack is installed; on Linux desktops, launch Chrome with `--enable-speech-dispatcher` to enable system speech voices).

### Hands-Free Streaming Voice Cast (`🎤 Voice Cast`)
Click **`🎤 Voice Cast`** on the right edge of the HUD to continuously listen for **English**, **Cantonese (`粵語`)**, or **Mandarin (`中文`)** combat commands—with zero extra clicks per cast:
- **Base Spells**: `"lambda"` / `"雷切"` / `"電佢"` · `"ec2"` / `"auto scaling"` / `"影分身"` · `"s3"` / `"storage"` / `"儲存"` · `"vpc"` / `"barrier"` / `"結界"` · `"heal"` / `"recovery"` / `"補血"`
- **Combos & Ultimates**: `"global deployment"` / `"全域部署"` / `"地鳴"` · `"aurora"` / `"excalibur"` · `"fargate"` · `"dynamo"` · `"bedrock"` · `"cloudfront"` · `"cloudwatch"` · `"alb"`
- **Weapons & Defense**: `"sword"` / `"刀"` / `"劍"` · `"axe"` / `"斧"` · `"unarmed"` / `"拳"` · `"block"` / `"parry"` / `"格擋"` · `"dodge"` / `"roll"` / `"閃避"`
- A live pill below the button displays the latest heard command (`Heard: "lambda"`).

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
4. **On-Device Gemma 4 WebAI NPC Chat** *(Optional)*: Supported browsers automatically download and cache the local **Gemma 4 E2B** model in OPFS (check **Settings** for the live `Gemma 4` / `Fallback` status indicator). Once ready, press **`G`** near a guide (works for **both guests and signed-in players**) for live AI conversations with NPC persona, region, and chat-history context via typing or the **`🎤`** mic button. When Gemma 4 is unavailable, the chat input stays hidden cleanly.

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
