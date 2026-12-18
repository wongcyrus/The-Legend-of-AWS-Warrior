> **Series:** Part 13 of 13 in **[The Legend of AWS Warrior V2](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/tree/main/docs/blog)** — following [Part 12 (Beyond AWS Academy: Zero-Key Cross-Account IAM Roles, Auditable Unbinding, Passkeys, SES Email OTP, Trilingual UI & Per-Scene BGM)](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/docs/blog/PART12_CROSS_ACCOUNT_ROLES_I18N_AND_BGM.md), and updating the autonomous agent pipelines introduced in [Part 4](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/docs/blog/PART4_STRUCTURED_OUTPUT_AND_QUALITY.md) and [Part 8](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/docs/blog/PART8_LOOP_ENGINEERING_COST_AND_BUGFIXES.md).

**By Cyrus Wong**
*AWS AI Hero | AWS AI User Group Hong Kong Leader | Programme Leader of Higher Diploma in Cloud and Data Centre Administration (IT114115), Hong Kong Institute of Information Technology (HKIIT)*

> **Summary:** What happens when you migrate **two** production AWS Strands multi-agent generators—the **Strands JS Voice Q&A Question Generator** (`The-Legend-of-AWS-Warrior`) and the **Strands Python AWS Game Rule Builder** (`aws-game-rule-builder`)—onto **Amazon Ergo 1.0** (`global.amazon.ergo-1.0`), replace every silent pricing fallback with **strict fail-fast live AWS Price List API resolution**, and run a live **$5.00/generator** validation budget? Rule generation cost drops **81.8%** (`$1.49` → **`$0.272/task`**, **84.0%** below our Skills baseline) with zero-shot pass rates jumping from **10.4% → 75%**, Voice Q&A completes **12/12 services** at **`$0.303/question`** with **0 Read-Aloud clones** and **0 duplicate doc reads**, and live validation catches **6 real production bugs** before commit.

![Amazon Ergo 1.0 Migration, Fail-Fast Live Pricing and Voice Q&A Quality Guardrails — Part 13 Cover](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/aws_warrior_v2_blog_part13_cover.jpg)

---

## 1. Why We Evaluated Amazon Ergo 1.0 (`global.amazon.ergo-1.0` vs. `us.`) — And What a Live Cantonese Probe Changed

In [Part 4](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/docs/blog/PART4_STRUCTURED_OUTPUT_AND_QUALITY.md) and [Part 8](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/docs/blog/PART8_LOOP_ENGINEERING_COST_AND_BUGFIXES.md), our two offline content-generation pipelines relied on heterogeneous third-party and Amazon Nova routing on Amazon Bedrock:
- **Project 1 (Strands JS Voice Q&A Generator)**: `Nova 2 Lite` + `zai.glm-5` + `qwen.qwen3-next-80b-a3b` + `deepseek.v3.2` (`$0.352–$0.423/question`).
- **Project 2 (Strands Python AWS Game Rule Builder)**: `Nova 2 Lite` (`idea`) + `qwen.qwen3-coder-next` (`generator`) + `us.moonshotai.kimi-k3` (`reviewer` & `fixer`) (`$1.49/task` overall post-fix; `$1.70/task` with AgentSkills).

When **Amazon Ergo 1.0** became active in `us-east-1` (`global.amazon.ergo-1.0` and `us.amazon.ergo-1.0`), its architecture directly targeted our exact agentic bottlenecks:
- **Model Profile**: `1.1T` total / `55B` active-parameter Mixture-of-Experts (MoE) frontier reasoning model, `1M`-token context window, `128K`-token output cap, text-only, running at **`>400 tokens/second`** on AWS Trainium3.
- **Agentic Coding & Reasoning Strength**: Ranked #1 U.S. open-weights model on coding and agentic benchmarks (*DeepSWE* `74.2%`, *FrontierSWE v2*, *Terminal-Bench 4.0*, *ProgramBench*)—tailor-made for multi-turn tool loops, AWS documentation parsing, CloudFormation authoring, and strict entailment reviews.
- **Verified Live AWS Price List API Rates (`us-east-1`, standard on-demand)**:

| Bedrock Model / Profile | Input / 1M | Cache Read / 1M | Cache Write (30m) / 1M | Output / 1M | Notes |
| - | - | - | - | - | - |
| **`global.amazon.ergo-1.0`** *(chosen)* | **`$1.00`** | **`$0.03`** *(97% off)* | **`$1.25`** | **`$3.00`** | **10% cheaper** across every token bucket than `us.` |
| `us.amazon.ergo-1.0` | `$1.10` | `$0.033` | `$1.375` | `$3.30` | Regional US cross-region profile (+10% premium) |
| `us.amazon.nova-2-lite-v1:0` | `$0.33` | `$0.0825` | `$0.00` | `$2.75` | Fast non-reasoning; required for `nova_grounding` & live student grading |
| `qwen.qwen3-next-80b-a3b` | `$0.14` | — | — | `$1.20` | Single-shot CJK & Hong Kong Cantonese localization |
| `qwen.qwen3-coder-next` | `$0.50` | — | — | `$1.20` | Previous Project 2 Generator (no prompt caching) |
| `us.moonshotai.kimi-k3` | `$3.30` | `$0.33` | `$4.125` | `$16.50` | Previous Project 2 Reviewer & Fixer (`5.5×` Ergo's output rate) |

### Don't Assume One Model Wins Every Role: Our Live `zh-HK` Cantonese Probe

Before locking in Project 1's role map, we checked two documented Ergo 1.0 caveats: **always-on reasoning** (no off-switch, so even trivial single-shot prompts spend hidden reasoning tokens) and **English-technical post-training focus** (not specialized for colloquial Hong Kong Cantonese).

A live side-by-side `zh-HK` localization probe settled the decision empirically:
- **`global.amazon.ergo-1.0`** consumed **`946` output tokens** (`8.4×` Qwen's output, `≈20×` localization cost) and left ordinary non-AWS English nouns untranslated (`traffic spikes`, `order`, `duplicates`, `double-charging`, `throughput`).
- **`qwen.qwen3-next-80b-a3b`** produced natural Hong Kong Cantonese (`高峰期`, `重複收費`, `正常吞吐量`) while preserving official AWS service terms cleanly in **`112` output tokens** with zero reasoning overhead.

That probe locked in a **hybrid routing strategy**: put `global.amazon.ergo-1.0` where deep multi-turn reasoning and prompt caching dominate (`factChecker`, `critic`, `factualReviewer` in Project 1; `generator`, `reviewer`, `fixer` in Project 2), keep `qwen.qwen3-next-80b-a3b` on single-shot `localizer`, and keep `us.amazon.nova-2-lite-v1:0` on lightweight `miner`/`idea`, `nova_grounding` (Nova-only system tool), and real-time student voice grading (`agent.mjs` / CDK `VoiceModelId`).

---

## 2. Before vs. After: Architecture, Quality & Economics Across Both Generators

### 2.1 Project 2 (`aws-game-rule-builder`) — `-81.8%` Cost Per Passing Task & `75%` Zero-Shot Rate

In [`agents/config.py`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/agents/config.py), switching `generator`, `reviewer`, and `fixer` from `Qwen3 Coder Next` + `Kimi K3` to `global.amazon.ergo-1.0` (while keeping `idea` on `Nova 2 Lite` and `embedding` on `Titan Embed V2`) transformed both cost and first-pass accuracy:

| Metric | Before (`Nova` + `Qwen3 Coder Next` + `Kimi K3`) | After (`Nova` + `global.amazon.ergo-1.0`) | Delta |
| - | - | - | - |
| **Generator / Reviewer / Fixer** | `qwen3-coder-next` / `kimi-k3` / `kimi-k3` | `global.amazon.ergo-1.0` (all 3, `max_tokens=32768`) | Unified 1st-party Amazon model |
| **Avg Cost / Passing Task** | `$1.49` *(48 post-fix tasks)* / `$1.70` *(32 w/ Skills)* | **`$0.272`** *(5 live Account B tasks)* | **`-81.8%`** / **`-84.0%`** |
| **Zero-Shot Pass Rate (0 Fixer calls)** | `10.4%` *(5/48 tasks)* | **`75.0%`** *(3/4 post-fix batch tasks)* | **`+64.6 pts`** |
| **Multi-Turn Cache Hit Rate** | `0%` on Generator (`Qwen3`), `≈90%` on Fixer (`Kimi`) | **`90.7%` Generator** / **`90.5%` Fixer** *(implicit)* | `$0.03/1M` cache reads |
| **Live Account B Verification** | 3-mode pytest (`full`, `skip`, `wrong`) + Gate 1 | 5/5 tasks passed all 3 pytest modes + Gate 1, `0` leftover stacks | `$2.61` total spent (incl. retries/canary) |

**Live Account B Verified Task Breakdown (`global.amazon.ergo-1.0`, strict live Pricing API):**

| Task ID | 3-Mode Pytest + Gate 1 | Fixer Retries | Ergo Cache Hit % | Output Tokens | Total USD |
| - | - | - | - | - | - |
| `236_sqs_delay_beginner` *(canary)* | **PASS** | `2` *(pre-fix)* | `85.8%` (`562K` cr) | `20,757` | **`$0.1976`** |
| `242_ecr_image_scanning_debug_beginner` | **PASS** | `1` | `90.2%` (`1.24M` cr) | `74,376` | **`$0.4575`** |
| `245_secretsmanager_rotation_debug_beginner` | **PASS (Zero-Shot)** | **`0`** | **`92.1%`** (`837K` cr) | `45,225` | **`$0.2671`** |
| `248_sns_filter_policy_beginner` | **PASS (Zero-Shot)** | **`0`** | `86.3%` (`447K` cr) | `40,600` | **`$0.2363`** |
| `251_rds_parameter_group_beginner` | **PASS (Zero-Shot)** | **`0`** | **`91.5%`** (`721K` cr) | `30,448` | **`$0.2010`** |

Per-role spend across all Project 2 live runs (`$2.6094` total, including failed `16384`-token probes and pre-fix stops): `generator` `$1.3852` (`4.73M` cache reads at `90.7%`), `fixer` `$0.5536` (`2.19M` cache reads at `90.5%`), `idea` (`Nova 2 Lite`) `$0.3813`, `reviewer` `$0.2892`, and live-priced `embedder` (`Titan Embed V2`) `<$0.0001`.

### 2.2 Project 1 (`VoiceAgent` Q&A Generator) — `12/12` Services at `$0.303/Q`, Zero Clones, Zero Re-Reads

Before switching Project 1 to `--model-profile=ergo` (now the default in [`src/VoiceAgent/question-generator-config.mjs`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/VoiceAgent/question-generator-config.mjs)), we audited all `306` existing private questions and `281` consolidated execution traces after noticing that some generated Q&A tasks felt like "repeated document reading." The audit exposed **two distinct defects**:

1. **Content Cloning from Read-Aloud Passages**: `87.3%` (`269/308`) of `activities.json` Read-Aloud entries end with boilerplate category tails (such as *"For a game backend, sketch how independent components exchange events or coordinate jobs. Compare this offering's supported workflow..."*), which `question-generator.mjs` passed verbatim into `interview_miner` as `baselineServicePassage`. As a result, **`33.0%` (`101/306`)** recycled game-studio framing, **`9.5%` (`29/306`)** copied `>=2` exact 4-grams verbatim (six services—`SQS`, `EventBridge`, `SNS`, `AppSync`, `Express Workflows`, and `AppFlow`—received nearly identical prompts!), **`21.2%` (`65/306`)** exceeded 300 characters (up to 693-char 3-part written essays), and **`7.5%` (`23/306`)** had stiff formal written Chinese in `zh-HK`.
2. **Cross-Visit Evidence-Wipe Ping-Pong**: In `BeforeNodeCallEvent`, every retry visit to `aws_docs_fact_checker` unconditionally wiped `sourcePassages = []`. On `ec2` slot 2 (`FAILED`, 4 cycles, 3 duplicate URLs) and `s3` slot 2 (`FAILED`, 3 cycles, 2 duplicate URLs), fetching a missing doc page on Cycle 2 erased Cycle 1's pages—triggering an endless ping-pong re-reading loop until `maxAttempts` exhausted.

**Before vs. After Project 1 Comparison (`12`-Service Live `$5` Batch):**

| Metric | Before (`chinese` profile, pre-guardrails) | After (`ergo` default profile + guardrails) | Delta |
| - | - | - | - |
| **Writer / Critic & Factual Reviewer** | `zai.glm-5` / `deepseek.v3.2` | `global.amazon.ergo-1.0` (`maxTokens=16384`) | 1st-party Ergo reasoning |
| **Localizer / Miner / Grader / Grounding** | `qwen3-next-80b` / `Nova 2 Lite` (3 roles) | `qwen3-next-80b` / `Nova 2 Lite` (3 roles) | Kept optimal specialist roles |
| **Batch Completion Rate** | Mixed retries; `ec2`/`s3` ping-pong failures | **`12/12` (`100%` COMPLETED post-fix)** | `lambda`, `s3`, `sqs`, `dynamodb`, `iam`, `cloudfront`, `rds`, `sns`, `kms`, `ecs`, `step-functions`, `eventbridge` |
| **All-In Cost / Completed Question** | `$0.352–$0.423/Q` | **`$0.3032/Q`** (`$3.6386` across 12 Qs + 3 failed attempts) | **`-14%` to `-28%`** |
| **Ergo Prompt Cache Hit Rate** | `0%` (GLM-5 & DeepSeek had no caching) | **`42.7%`** (`938,113` cache reads vs `1.26M` writes) | `$0.03/1M` on cached prefixes |
| **Duplicate URL Re-Reads** | `34/281` traces had `>=2` doc reads (`ec2`/`s3` dup loops) | **`0` duplicate URLs** across `18` `read_aws_sources` calls | Cross-visit `sourceCache` + retention |
| **Read-Aloud Clones & Prompt Length** | `9.5%` verbatim 4-gram clones; `21.2%` `>300` chars | **`0` clones**; all 12 prompts **`182–266` chars** | Crisp 20–45s oral scenarios |

**Real Before vs. After Generated Question Comparison (`amazon-eventbridge` & `lambda`):**

| Service | Before (Old Read-Aloud Clone, `chinese` / v1) | After (New `ergo` Profile + Guardrails, Live `$5` Batch) |
| - | - | - |
| **`amazon-eventbridge`** (`en-US`) | *"For a multiplayer mobile game backend, sketch how independent components (player authentication service, matchmaking engine...) would exchange events or coordinate jobs using Amazon EventBridge. Compare this offering's supported workflow with the delivery, ordering, and retry behavior your application needs."* (`364` chars, **18 shared 4-grams** with Read-Aloud!) | *"After a deployment, an EventBridge rule still shows healthy TriggeredRules, but its Lambda target is not running and Invocations has no data. What do you check first, and which Lambda invocation permission setup would you inspect if you found failed invocations?"* (`262` chars, **0 Read-Aloud overlap**) |
| **`amazon-eventbridge`** (`zh-HK`) | *"喺一套多人手機遊戲後端，繪製點樣用 Amazon EventBridge 令獨立元件...交換事件或者協調工作。將呢個服務嘅支援工作流程同你嘅應用程式需要嘅傳遞、排序同重試行為比較。"* *(stiff literal `"繪製點樣用"`)* | *"部署完之後，EventBridge 規則嘅 TriggeredRules 顯示正常，但佢嘅 Lambda 目標冇運行，Invocations 亦都冇數據。你第一件事要查乜？如果發現有失敗嘅調用，你會檢查邊種 Lambda 調用權限設置？"* *(natural spoken HK Cantonese)* |
| **`lambda`** (`en-US` + `zh-HK`) | Generic definition / config phrasing | *"A production Lambda video transcoder succeeds on small files but times out on large jobs that can finish within Lambda's runtime limit. What evidence would lead you to tune memory versus timeout, and what would the chosen change accomplish?"* (`240` chars) / *"一個生產環境嘅 Lambda 影片轉碼器對小檔案成功，但對大檔案就超時，而呢啲大檔案其實可以喺 Lambda 嘅運行時間限制內完成。你點樣根據數據決定係要調較記憶體定超時？你揀嘅調整會有咩效果？"* (`goodEn=100`, `goodZhHk=100`, `wrongOutdated=0`) |

---

## 3. Why Ergo's 97% Caching Discount Changes Agentic Economics — Plus 3 Verified `ValidationException` Traps

Multi-turn coding and research agents re-send the same growing conversation prefix on every tool cycle. Consider an `800K`-input-token generator loop (typical of Project 2's 36-cycle task build):
- **Without prompt caching (`$1.00/1M`)**: `800K × $1.00 / 1M =` **`$0.800`**.
- **With Ergo `90%` cache hit (`720K` reads at `$0.03/1M` + `80K` writes at `$1.25/1M`)**: `$0.0216 + $0.1000 =` **`$0.1216`** — an **`84.8%` input cost drop** that beats even non-cached `$0.50/1M` coding models!

However, live Bedrock Converse probes against `global.amazon.ergo-1.0` revealed **three hard `ValidationException` traps** and a critical caching split between multi-turn and fresh-agent invocations:

1. **Trap 1 — `temperature` is rejected**: Passing `temperature: 0` or `0.2` throws `ValidationException: This model doesn't support the temperature field`. Both repos now guard `temperature` with `modelSupportsTemperature()` / `_model_supports_temperature()` for `/amazon\.ergo|kimi-k3|deepseek\.r1/i`.
2. **Trap 2 — Tool & Anthropic auto-message `cachePoint` crashes tool loops**: Passing `cache_tools="default"` throws `This model doesn't support the cachePoint field`, and `CacheConfig(strategy="anthropic")` (in either Python or JS Strands) injects a `cachePoint` right after `toolResult`, crashing with `Cache point cannot be inserted after the preceding content block for this model`.
3. **Trap 3 — Explicit `ttl` (`"5m"` / `"1h"`) is rejected**: Ergo uses a fixed 30-minute TTL; passing any explicit `ttl` throws `Extended TTL prompt caching is only supported for Anthropic models`.

```mermaid
flowchart LR
  Req["Bedrock Converse Request (global.amazon.ergo-1.0)"] --> Temp["Omit temperature & set maxTokens >= 16384/32768"]
  Temp --> LoopType{"Invocation Pattern?"}
  LoopType -->|"Multi-Turn Tool Loop (Project 2 Gen/Fixer)"| Implicit["Omit cacheConfig / cache_tools: Ergo implicit prefix caching hits 90.5%-90.7%"]
  LoopType -->|"Fresh Agent / Graph Visits (Project 1 Nodes)"| SysCP["System-only CachePointBlock (type=default, no ttl): prevents 1.25x cache-write every call"]
  Implicit --> Replay["Accepts redactedContent reasoning replay + forced toolChoice & native outputConfig"]
  SysCP --> Replay
```

Live probes confirmed two crucial positives: (a) Ergo returns `reasoningContent` as opaque `redactedContent` bytes and **accepts replayed `redactedContent` cleanly across multi-turn tool loops** in both `strands-agents==1.69.0` and `@strands-agents/sdk@1.23.0`; and (b) both **forced `toolChoice`** (`strands_structured_output`) and **native `outputConfig` JSON Schema** succeed cleanly.

---

## 4. Forensic Cost Reconciliation & Fail-Fast Live AWS Pricing API

Before trusting any before-vs-after numbers, we ran a 60-day forensic audit comparing our logged run records against real **AWS Cost Explorer** (`aws ce get-cost-and-usage`) across all Bedrock-related services. That audit answered a puzzling question—*why did logged runs sometimes disagree sharply with the AWS Billing Console?*

| Finding | What Happened | Verified Evidence & Root Cause | Permanent Fix |
| - | - | - | - |
| **1. AWS Credits Illusion (`$0.00` Net)** | Billing Console showed `$0.00` for Bedrock in Nov–Dec even when runs logged `$10+`. | `RECORD_TYPE = Credit` absorbed 100% of Usage, while `UnblendedCost == NetUnblendedCost` on every Bedrock row (zero hidden rate discounts). A post-fix `$10.00` run genuinely consumed `≈$10.00` of credits. | Added `--include-credits` to [`scripts/bedrock_cost_report.py`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/scripts/bedrock_cost_report.py) showing Pre-Credit Usage, Credits Applied, and Net Invoice side by side. |
| **2. Dec 9 Pre-Fix `accumulated_usage` Overcount (`4.67×–13.89×`)** | [Part 8](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/docs/blog/PART8_LOOP_ENGINEERING_COST_AND_BUGFIXES.md) cited `$46.99` for Dec 9 Run 3 (`107–122`); one task logged `$16.50`. | Reconstructing true token deltas proved Dec 9 Run 3 actually cost **`$6.83`** in pre-credit CE (`$1.19` for task `122`, a `13.89×` overcount caused by summing cumulative lifetime `Agent` counters prior to our Dec 10 fix). Post-fix Dec 10–12 runs matched CE to the single token (`$8.4327 == $8.4327`). | Documented explicitly here and in Part 8's update note; post-fix tracking uses per-invocation deltas. |
| **3. Crashed/Overwritten Runs & Unpriced Cache Buckets** | Project 1 `estimateModelInvocationCostUsd()` ignored `cacheReadInputTokens` and `cacheWriteInputTokens`, and failed runs dropped cost data; Project 2 `on_retry` reset metrics before recording partial tokens. | On Ergo (`>99%` of `>1024`-token inputs move into cache write/read), ignoring cache buckets undercounts spend by `>95%` and defeats `--max-cost-usd`. | Both repos now persist failed/partial attempts (append-only / merge-by-`run_id`), bill all 4 token buckets (`input`, `cache_read`, `cache_write`, `output`), and fail fast on corrupt trace files. |
| **4. Cost Explorer Blind Spot (3 Missed Services)** | `bedrock_cost_report.py` filtered strictly to `SERVICE == ["Amazon Bedrock"]`. | Missed `Amazon Bedrock AgentCore` (Web Answer & Runtime), `Amazon Bedrock Service` (Mantle models), and `Stability AI (Bedrock Edition)`. | Replaced hardcoded filter with `ce:GetDimensionValues` auto-discovery (`*bedrock*`) plus `UsageQuantity` and effective `$/1M` rate columns. |

### Why "Generator Fail-Fast Is a Must": Zero Silent Pricing Fallbacks

Our audit exposed an even deeper risk: **silent pricing fallbacks hide bugs and silently distort budgets**. Previously, Project 1 fell back to Nova 2 Lite rates (`?? { input: 0.33, output: 2.75 }`) for any unrecognized model ID, and Project 2 fell back to a static `$5/$25` conservative table or silently mixed `global.` and `us.` SKUs when a tier was missing.

Both generators now enforce **strict fail-fast live AWS Price List API pricing** before spending a single Bedrock token:
- **Project 1 ([`src/VoiceAgent/question-generator-config.mjs`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/VoiceAgent/question-generator-config.mjs))**: Signs `AWSPriceListService.GetProducts` directly against `api.pricing.us-east-1.amazonaws.com` using existing `@smithy/signature-v4` (zero new npm packages), validates every active model role at startup, enforces strict `global.` vs. regional tier matching, captures Nova 2.0 Lite's explicit `$0.00` cache-write SKU (`price >= 0`), and throws loudly if any model is unpriced or emits cache tokens without an explicit cache rate.
- **Project 2 ([`workflow/telemetry.py`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/workflow/telemetry.py) & [`workflow/runner.py`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/workflow/runner.py))**: Queries exact Price List `model` attributes (`"Amazon Ergo 1.0"`, `"Nova 2.0 Lite"`, `"DeepSeek v3.2"`, plus `Field="titanModel", Value="TitanEmbeddingsV2-Text-input"` for Titan Embed V2), refuses cross-tier `global.`/`us.` mixing, deletes `_CONSERVATIVE_UNPRICED_FALLBACK`, wires `usage_tracker` into `BedrockEmbedder.embed()`, and raises `RuntimeError` immediately unless an explicit offline `--allow-static-pricing` flag is supplied.

<SimpleTabs>

<SimpleTab name="Project 1: Strands JS Voice Q&A CLI">

```bash
# Strict live AWS Price List API startup (default --model-profile=ergo -> global.amazon.ergo-1.0)
AWS_REGION=us-east-1 env -u VOICE_TABLE \
node src/VoicePractice/question-bank.mjs generate \
  /tmp/ergo-drafts.json s3,sqs,lambda,dynamodb \
  --count=1 --no-publish --max-cost-usd=5 \
  --trace-json=/tmp/ergo-traces.json

# Offline dry-run / air-gapped override (explicit opt-in only)
node src/VoicePractice/question-bank.mjs generate \
  /tmp/ergo-drafts.json s3 --count=1 --no-publish --allow-static-pricing
```

</SimpleTab>

<SimpleTab name="Project 2: Strands Python Rule Builder CLI">

```bash
# Strict live AWS Price List API + live Account B 3-mode pytest (global.amazon.ergo-1.0)
.venv/bin/python workflow.py \
  --iterations 8 --max-retries 3 --max-cost-usd 5 --stop-file .workflow-stop

# Multi-service AWS Cost Explorer reconciliation (Pre-Credit Usage + Credits + Net Invoice)
.venv/bin/python scripts/bedrock_cost_report.py --days 14 --include-credits
```

</SimpleTab>

</SimpleTabs>

---

## 5. Six Real Bugs Caught & Fixed Live During `$5/Generator` Validation

Running real `$5/generator` end-to-end loops with a strict "stop immediately on anything unusual" discipline caught **6 production bugs** that pure unit tests missed—every one now fixed and covered by regression tests:

| # | Repo | Bug Caught Live | Root Cause | Concrete Fix |
| - | - | - | - | - |
| **1** | Project 1 | `calibration_critic` looped 6 turns until `maxTurnsPerNode (8)` on `amazon-eventbridge`. | `@strands-agents/sdk` `ContextOffloader` (`maxResultTokens: 2500`) + `largeToolOffloading` replaced a valid `2,551`-token `strands_structured_output` `JsonBlock` with a `TextBlock` preview *before* `_extractStructuredOutput()` ran! | Exempted `strands_structured_output` in `contextOffloader._handleToolResult` and removed `largeToolOffloading` from `contextManager.strategies` ([`question-generator.mjs`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/VoiceAgent/question-generator.mjs)). |
| **2** | Project 1 | `dynamodb` looped 6 impossible turns on `strands_structured_output` with 0 source passages. | Ergo passed `search_phrase` as an array → MCP returned `status: "error"`, yet `toolCallsInCurrentInvocation++` ran unconditionally, exhausting `maxToolCalls=2` with `sourcePassages.length === 0`. | Separated successful (`maxToolCalls=2`) vs. failed (`maxFailedToolCalls=3`) tool counters, fail-fast immediately on 0-passage budget exhaustion, and clarified string `search_phrase` in prompt (`dynamodb` immediately passed at **`$0.123`**). |
| **3** | Project 2 | Pytest collection crashed (`NameError: PLACEHOLDER`) after `validate_task_local` passed. | Ergo wrote bare `PLACEHOLDER` into `__init__.py` (valid Python AST, crashed on import). | Added `_validate_init_py()` static validator + Generator prompt guardrail. |
| **4** | Project 2 | Generator burned `45/40` calls reading docs before writing files; Idea picked unfeasible ACM Custom Domains. | Ergo's parallel read bursts exhausted tool budget before `write_file`; Learner Lab cannot verify external DNS for ACM certs. | Added `18`/`16` pre-write research cap, raised `max_tool_calls` (`75`/`60`), banned `AWS::CertificateManager::Certificate` / `ApiGateway*::DomainName`, and added cross-iteration service rotation (unlocking 3 consecutive zero-shot passes). |
| **5** | Project 2 | `generate_task_idea()` threw `StructuredOutputException` on retries. | Unreset `idea_agent` conversation history/hooks carried `[TOOL GUARD]` state across attempts. | Added `_reset_idea_agent_between_attempts()`, per-attempt service rotation, and `STRANDS_IDEA_TEMPERATURE=0.5`. |
| **6** | Both | Complex Ergo reasoning reviews/generations hit `MaxTokensReachedException` (`11,401` tokens in Project 1; `2` tasks in Project 2 at `16,384`). | Ergo's always-on reasoning tokens share the `max_tokens` output budget with structured JSON/YAML outputs. | Raised default Ergo `max_tokens` to **`16,384`** in Project 1 and **`32,768`** in Project 2 (still well below Ergo's `128K` cap). |

### Voice Q&A Anti-Doc-Recitation & URL Memoization Guardrails

Alongside those live fixes, [`src/VoiceAgent/question-quality.mjs`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/VoiceAgent/question-quality.mjs) and [`src/VoiceAgent/question-generator.mjs`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/VoiceAgent/question-generator.mjs) now enforce four deterministic quality guardrails on every draft:
1. **Boilerplate Stripping & Anti-Copy Gate**: `stripReadAloudBoilerplate()` sends only a `<=180`-char first-sentence `serviceSummary` to `interview_miner` while `validateReadAloudDistinctness()` rejects prompts sharing `>=2` 4-grams, `>=0.30` Jaccard, or boilerplate phrases with `activities.json`.
2. **Oral Conciseness & Archetype Rotation**: `slotIndex % 3` rotates across troubleshooting, architectural trade-off, and security/cost optimization; `validateOralConciseness()` rejects `>360` chars, `>3` sentences, or `1)/2)/3)` written-exam checklists.
3. **Stronger Cantonese & Deduplication Gates**: `validateTechnicalTranslations()` requires `>=2` distinct spoken HK Cantonese markers on normal-length prompts and rejects formal Mandarin-style prose (`如何/為何/哪些/進行/實現`); same-service dedup tightened from `0.55` → `0.32` prompt Jaccard (`0.60` → `0.45` concepts).
4. **Cross-Visit URL Memoization**: `read_aws_sources` memoizes fetched pages in `targetMeta.sourceCache` (preserving up to 6 unique passages across `rubric` retries and passing `alreadyReadUrls` in the critique handoff; only wiping on `topic` retries).

---

## 6. Zero-AWS-Free-Tier Cost Summary & Verification

Because both generators are **offline developer-triggered batch tools** (never deployed as 24/7 idle endpoints; live student grading stays on `us.amazon.nova-2-lite-v1:0` in `warrior-stack.ts`), idle fixed cost is **`$0.00/month`**, and all generation costs are strictly pay-as-you-go (assuming **zero AWS Free Tier**):

| Workload (Offline Batch, Zero Free Tier, `us-east-1`) | Fixed Idle Cost | Verified Before Cost | Verified After (`global.amazon.ergo-1.0`) | Savings |
| - | - | - | - | - |
| **Project 1 — 1 Voice Q&A Question** *(incl. Nova Grounding `$0.03/req`)* | `$0.00/mo` | `$0.352–$0.423/Q` | **`$0.3032/Q`** *(12/12 batch = `$3.64`)* | **`-14%` to `-28%`** |
| **Project 1 — 302-Service Refresh (1 Q/service)** | `$0.00/mo` | `≈$106–$128` | **`≈$91.57`** *(budget reserve `$140–$180`)* | **`≈$15–$36` saved** |
| **Project 2 — 1 Stateful AWS Mission** *(incl. 3-mode Account B verification)* | `$0.00/mo` | `$1.49/task` *(`$1.70` w/ Skills)* | **`$0.2719/task`** *(5 live passes, `$2.61` total)* | **`-81.8%` to `-84.0%`** |
| **Project 2 — 50-Task Course Lab Pack** | `$0.00/mo` | `≈$74.50–$85.00` | **`≈$13.60`** *(budget reserve `$20–$25`)* | **`≈$61–$71` saved** |

*(IAM permissions for Project 1's isolated research stack were also updated in [`cdk/lib/research-stack.ts`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/cdk/lib/research-stack.ts) to scope `inference-profile/global.amazon.ergo-1.0`, `inference-profile/us.amazon.ergo-1.0`, and `foundation-model/amazon.ergo-1.0`.)*

### Verification Summary (`343/343` Offline Tests + `$5/Generator` Live Runs)

| Repository & Suite | Scope Verified | Result |
| - | - | - |
| `The-Legend-of-AWS-Warrior` (`src/VoiceAgent`) | Ergo default profile, `temperature` omission, `reasoningContent` parsing, strict SigV4 live Price List API & tier isolation | **`25/25` PASS** |
| `The-Legend-of-AWS-Warrior` (`tests/voice-practice`) | `ContextOffloader` exemption, failed-tool budget fail-fast, anti-doc-recitation, oral conciseness, Cantonese gate, URL memoization, corrupt trace rejection | **`133/133` PASS** |
| `The-Legend-of-AWS-Warrior` (`cdk`) | `tsc --noEmit` + `research-stack.test.ts` (`GeneratorCallerPolicy` Ergo ARNs, zero `Resource: "*"`) | **`2/2` PASS** |
| `aws-game-rule-builder` (`.venv/bin/pytest`) | Strict live Pricing API, Titan Embed V2 pricing, no cross-tier mixing, fail-fast agent invocations, `max_tokens=32768`, `__init__.py` & research-cap guards | **`183/183` PASS** |
| **Live `$5/Generator` End-to-End Validation** | Project 1 `12/12` services (`$3.64`) + Project 2 `5/5` live Account B 3-mode pytest tasks (`$2.61`, `0` leftover stacks) | **100% Verified** |

---

### Series Navigation

- **Previous:** [Part 12 — Beyond AWS Academy: Zero-Key Cross-Account IAM Roles, Auditable Unbinding, Passkeys, SES Email OTP, Trilingual UI & Per-Scene BGM](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/docs/blog/PART12_CROSS_ACCOUNT_ROLES_I18N_AND_BGM.md)
- **Full Series Index:** [The Legend of AWS Warrior V2 — 13-Part Technical Blog Series](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/docs/blog/README.md)
