# Changelog — `The-Legend-of-AWS-Warrior`

All notable changes to the 3D Action RPG, AWS CDK infrastructure, Python 3.14 Durable Stateful Grader, and Strands JS Oral Question Generator are documented here.

## [2026-12-11] — Python-Native Platform Migration, Offline Self-Hosted Game, Zero-New-Tab UX & Live AWS Session Alerts

### Added
- **Live AWS Academy Session Status & Expiry Alerts (`GET /Prod/awsaccount?action=status`)**: Added live STS `GetCallerIdentity` verification and 4-hour session estimation (`savedAt`, `ageSeconds`, `estimatedRemainingSeconds`) in `src/StatefulGrader/platform_api/app.py`, paired with top-bar `#aws-session-pill` countdown (`is-valid`, `is-expiring`, `is-expired`, `is-missing`) and an `AWS KEY EXPIRED` alert banner in `web-game/v2/main.js`.
- **In-Game Zero-New-Tab UI (`My Marks` Tabs & `#report-dialog`)**: Unified **AWS Labs** (scoped strictly to the active Lab Pack with 4 columns) and **Voice Scores** (local search, type, and status filters) inside a single tabbed `#marks-dialog`, plus an in-game sandboxed `#report-dialog` viewer for S3 HTML pytest reports and license files with single-scroll `@container` responsive tables and `dialog:modal` / `dialog::backdrop` scroll containment.
- **Gameplay, Guide Rotation & Mission Rewards (`4737ad471`)**: Added server-authoritative **`+20 MP`** rewards on passed AWS missions (`VoiceWalletRewardRepository`, capped at 100 MP) alongside `+20 Max HP` (cap 300), `+5 Power` (cap 150), `+100 XP`, full HP recovery, 13 multi-map NPC guides with golden/emerald anti-camping rotation (`web-game/v2/guide-rotation.js`), AWS resource copy chips (`markdown.js`), task-only font-size controls (`A− / 100% / A+ / Reset`), and background grading elapsed timers / notifications.
- **Bare-Domain Entry & Offline Service Worker (`5d547c536`)**: Served `game-v2.html` directly at `/` via `cdk/scripts/build.mjs`, vendored all `Three.js 0.118.1` modules locally under `web-game/v2/vendor/three/`, and added an offline-first Service Worker (`web-game/sw.js`) + background monster pre-warming (`warmOfflineMapAssets()`).

### Changed & Removed
- **Retired C# / .NET 8 Backend & CRA `web-app/` (`c16c99f75`)**: Migrated all platform Lambdas (`/keygen`, `/keytest`, `/awsaccount`, `/getpassedtest`, `/getthelastfailedtest`, `/resetmarks`) to Python 3.14 (`src/StatefulGrader/platform_api/app.py`) and replaced the React CRA portal with vanilla standalone pages (`index.html`, `marks.html`, `tasks.html`).
- **Streamlined Onboarding & World HUD**: Auto-prompted **Account & Keys** (`#key-dialog`) on initial load when `api_key` is missing, unified key saving to a single **Save** button with Lab Pack selection pause, removed `"All Lab Packs"` filtering from **My Marks**, and removed periodic flashing **AZ Outage Alert** banners.

## [2026-12-10] — Stateful Durable Grader Hardening, V2 Pass/Fail UX, Strands JS Cost Guardrails & Part 5–8 Blogs

### Added
- **3-Archetype Sample Pack Live Happy + Unhappy E2E Test (`5683db12c`)**: Added `test_live_sample_pack_three_archetypes_happy_and_unhappy_paths` in `src/StatefulGrader/tests/test_live_ws_integration.py` verifying both unhappy paths (`TESTS_FAILED` + S3 `report_url` + retry) and happy paths (`COMPLETED` + marks + async cleanup) across `001` (`create`), `002` (`modify`), and `003` (`debug`), passing live in `439.23s`.
- **Unmistakable V2 Pass/Fail Feedback (`284a61683`, `98b2a6021`)**: Added top-center `#mission-result-banner`, semantic `.quest-card` states (`GRADING...`, `PASSED ✓`, `NEEDS FIX ✕`), dedicated green **Mission Passed (`MISSION PASSED · MARKS SAVED`)** dialog with **View My Marks** (`/marks`), and automatic mission dialog reopen on check failure with persisted `lastLogUrl` (`http(s)`-only S3 HTML pytest report link).
- **Orphan API Key Cleanup Script (`98b2a6021`)**: Added `admin/delete_orphan_api_keys.sh` to purge orphaned API Gateway keys left behind after deleting disposable dev stacks.
- **Technical Blog Series Expanded to Parts 5–8 + High-Res Architecture Diagrams (`a733ff32d`, `f369eaa81`, `63142c007`, `14d1c8840`)**:
  - **Part 5**: Hardening the Strands JS Question Generator (`aws_warrior_v2_part5_question_generator_hardening.jpg`).
  - **Part 6**: Autonomous AWS Mission Generation — 12-File Format, 3 Archetypes, Real Prompts & Output Walkthrough.
  - **Part 7**: 4-Loop Engineering Design Diagram (`aws_warrior_v2_part7_loop_engineering_architecture.jpg`), Bedrock Model Routing & Titan Embed V2, Strands SDK Patterns, 12-Task Per-Role Economics, and Production Bug-Fix Stories.
  - **Part 8**: Runtime Serverless Durable Stateful Grader Architecture (`aws_warrior_v2_part8_stateful_durable_grader.jpg`), Browser-to-WebSocket Lifecycle, `$0`-Wait `context.wait()`, and Deadlock-Free Exception Handling.

### Fixed
- **`challenge -> check` Retry Rewind (`5683db12c`)**: Added `_rewind_challenge_on_check_failure()` in `src/StatefulGrader/game_command_handler/app.py` so retries after a failed `check` re-run `test_04_challenge.py` without double-counting points and preserve the failed `check` `report_url` on NPC resume; forwarded `LabInstanceProfileName` in `common/cfn_monitor.py`.
- **NPC Start/Resume vs. Monster-Kill Grading Intent (`755da9c1d`)**: Separated NPC talk (`start`/`resume`) from monster-kill grading intent so talking to an NPC to re-read instructions never triggers an unintended live `check`.
- **Native CDK `CfnGatewayTarget` & Clean Stack Naming (`3030865dd`, `fb22792f0`, `97a901e4a`)**: Replaced custom-resource Web Answer gateway targets with native `CfnGatewayTarget` (eliminating CloudFormation teardown deadlocks), added custom `stackName` support for dev deployments, and standardized default stack names (`AwsWarrior`, `AwsWarriorExam`, `AwsWarriorWebAnswer`).
- **AWS Academy `voc-cancel-cred` & Rule Zip Hygiene (`02d05dd60`, `81392f0d2`)**: Detected AWS Academy explicit deny `policy/voc-cancel-cred` as expired credentials and excluded `wrong_answer_test_result.txt` from packaged rule zips.
- **Strands JS Oral Question Generator Hardening (`69b06495f`, `8a880b84c`, `74b7b7c29`, `ee599a385`, `fc7d1c652`)**: Added per-step token deltas on looped Graph nodes, Attempt Ledger + 2-cycle `earlyAborted` cutoff, partial-slot `continueOnError` resume, US`$50` `CostLimitExceededError` budget cap, single-reader grounding (excluding competing `aws___read_documentation` + recording `resolvedUrl` + valid URL hints), and Jaeger v2 (`v2.23.0`) OTLP tracing.
- **V2 README Refresh (`b453c4b4e`, `8e00dde48`)**: Replaced legacy V1 YouTube embeds with V2 gameplay demo video (`-BF7dOc9sNs`), fixed V2 task key documentation (`G`), and aligned Mermaid/deployment docs with enabled-by-default Python 3.14 Stateful Grader.
