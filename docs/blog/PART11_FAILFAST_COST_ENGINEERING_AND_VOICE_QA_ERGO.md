> **Series:** Part 11 of 12 in **[The Legend of AWS Warrior](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/tree/main/docs/blog)** ([Read live on AWS Builder Center](https://builder.aws.com/content/3NdlaF0faoCY36ReyHF8Kyptb6e/the-legend-of-aws-warrior-part-11-cost-and-voice-qa-fail-fast-aws-pricing-and-ergo-10-voice-qanda)) — following [Part 9 (How to Generate Hands-On AWS Missions with Strands Python)](https://builder.aws.com/content/3NdZievHY5FQjCcmxFgti4oJNhE/the-legend-of-aws-warrior-part-9-gen-missions-autonomous-aws-mission-generation-and-3-mode-verification) and [Part 10 (4-Loop Engineering & Amazon Ergo 1.0 Rule Builder Economics)](https://builder.aws.com/content/3Ndl9xhE3jAFdcufGYeG3l4n21D/the-legend-of-aws-warrior-part-10-loop-engineering-4-loop-architecture-and-amazon-ergo-10-818percent-cost), and upgrading the Strands JS oral question pipeline introduced in live [Part 3 (Gen Question)](https://builder.aws.com/content/3LSP4dVRXYqj236nRRP5a47qTce/the-legend-of-aws-warrior-part-3-gen-question-autonomous-aws-question-bank-generation-with-loop-engineering-strands-multi-agent-graphs-harness-plugins-and-live-opentelemetry-tracing) and [Part 4 (Question Quality)](https://builder.aws.com/content/3LSRqBuiRFZaivQuYlBBIAloBUc/the-legend-of-aws-warrior-part-4-question-quality-from-valid-json-to-better-drafts-with-strands-structured-output-and-source-backed-review).

**By Cyrus Wong**
*AWS AI Hero | AWS AI User Group Hong Kong Leader | Programme Leader of Higher Diploma in Cloud and Data Centre Administration (IT114115), Hong Kong Institute of Information Technology (HKIIT)*

> **Summary:** In this Arc 4 finale, we open our real AWS billing ledger across both multi-agent generators (`The-Legend-of-AWS-Warrior` in Strands JS and `aws-game-rule-builder` in Strands Python). You will see how a **60-day forensic AWS Cost Explorer audit (`$135.39` across 4 Bedrock services)** reconciled AWS Credits (`$0.00` Net Invoice) and exposed an earlier `4.67×–13.89×` `accumulated_usage` overcount (`$46.99 → $6.83`), why we replaced every silent pricing fallback with **strict fail-fast live AWS Price List API resolution**, how **Amazon Ergo 1.0's 97% prompt-cache discount** interacts with **3 verified Bedrock Converse `ValidationException` traps** and a live **`zh-HK` Cantonese probe**, and a complete hands-on walkthrough of **how to generate, review, trace, and publish trilingual Voice Q&A questions** on our hybrid `ergo` profile — achieving **`12/12` live services at `$0.303/question`** with **`0` Read-Aloud clones**, **`0` duplicate URL re-reads**, and **`343/343` combined offline tests passing**.

![Fail-Fast Cost Engineering, Amazon Ergo 1.0 Caching Traps and Voice Q&A Generation — Part 11 Cover](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/aws_warrior_v2_blog_part11_cover.jpg)

---

## 1. Forensic 60-Day AWS Cost Explorer Reconciliation: Closing the Billing Gap

Autonomous multi-agent loops burn real money quickly if your telemetry lies. Before trusting any before-vs-after benchmark across our two generators, we ran a 60-day forensic audit comparing every local run trace (`usage_trace.json`, Voice Q&A trace logs) against live **AWS Cost Explorer** (`aws ce get-cost-and-usage`) across Account A.

Across that 60-day window, total pre-credit Bedrock usage was **`$135.39`** split across **four distinct AWS billing services** — **`Amazon Bedrock` (`$132.57`)**, **`Amazon Bedrock AgentCore` (`$2.03`)**, **`Stability AI (Bedrock Edition)` (`$0.49`)**, and **`Amazon Bedrock Service` (`$0.30`)** — yet the AWS Billing Console showed `$0.00` Net Invoice. Digging into every mismatch exposed **four concrete billing & telemetry bugs**:

| Forensic Finding | What Looked Wrong | Verified Root Cause & Evidence | Permanent Fix |
| - | - | - | - |
| **1. AWS Credits Illusion (`$0.00` Net)** | Billing Console displayed `$0.00` for Bedrock even when live batches logged `$10+`. | `RECORD_TYPE = Credit` offset 100% of Usage, while `UnblendedCost == NetUnblendedCost` on every Bedrock row (zero hidden rate discounts). A post-fix `$10.00` batch genuinely consumed `≈$10.00` of AWS Credits. | Added `--include-credits` to [`scripts/bedrock_cost_report.py`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/scripts/bedrock_cost_report.py) displaying Pre-Credit Usage, Credits Applied, and Net Invoice side by side. |
| **2. Dec 9 Pre-Fix `accumulated_usage` Overcount (`4.67×–13.89×`)** | Early Dec 9 Run 3 (tasks `107–122`) logged `$46.99` total, with task `122` alone claiming `$16.50`. | Reconstructing true token deltas proved Dec 9 Run 3 actually cost **`$6.83`** in pre-credit Cost Explorer (`$1.19` for task `122` — a `13.89×` phantom inflation caused by summing cumulative lifetime `Agent` counters before our Dec 10 delta fix). Every post-fix Dec 10–12 run matched CE to the exact penny (`$8.4327 == $8.4327`). | Reset `agent.messages` & `EventLoopMetrics()` per phase and read `latest_agent_invocation` deltas only; reported transparently here so no benchmark overstates savings. |
| **3. Unpriced Cache Buckets & Dropped Partial/Failed Runs** | Project 1 `estimateModelInvocationCostUsd()` ignored `cacheReadInputTokens` and `cacheWriteInputTokens` and dropped failed run totals; Project 2 `on_retry` reset metrics before saving partial tokens. | On Amazon Ergo 1.0 (`>99%` of `>1024`-token inputs shift into cache write/read), omitting cache buckets undercounts input spend by **`>95%`** and defeats `--max-cost-usd`. | Both pipelines now bill all **4 token buckets** (`input`, `cache_read`, `cache_write`, `output`), persist failed/partial attempts (append-only / merge-by-`run_id`), and reject corrupt trace JSON immediately. |
| **4. Multi-Service Cost Explorer Blind Spot** | `bedrock_cost_report.py` hardcoded `SERVICE == ["Amazon Bedrock"]`. | Silently omitted `Amazon Bedrock AgentCore` (Web Answer & Runtime), `Amazon Bedrock Service` (Mantle models), and `Stability AI (Bedrock Edition)`. | Replaced the static filter with `ce:GetDimensionValues` auto-discovery (`*bedrock*`) plus `UsageQuantity` and effective `$/1M` rate columns. |

---

## 2. Strict Fail-Fast Live AWS Price List API Across Both Strands JS & Python

Our forensic audit uncovered an even subtler hazard: **silent pricing fallbacks mask broken SKUs and quietly corrupt budget caps**. Previously, Project 1 fell back to Nova 2 Lite rates (`?? { input: 0.33, output: 2.75 }`) whenever a model ID was unrecognized, while Project 2 fell back to a static `$5/$25` table or silently mixed `global.` and `us.` cross-region pricing tiers when one SKU lookup missed.

Both generators now follow one strict rule — **"Generator Fail-Fast Is a Must"** — resolving live on-demand rates directly from the **AWS Price List API (`us-east-1`)** *before spending a single Bedrock token*:

### Verified Live AWS Price List API Rates (`us-east-1`, Standard On-Demand)

| Bedrock Model / Profile | Input / 1M | Cache Read / 1M | Cache Write (30m) / 1M | Output / 1M | Notes |
| - | - | - | - | - | - |
| **`global.amazon.ergo-1.0`** *(chosen)* | **`$1.00`** | **`$0.03`** *(97% off)* | **`$1.25`** | **`$3.00`** | **10% cheaper** across every token bucket than `us.` |
| `us.amazon.ergo-1.0` | `$1.10` | `$0.033` | `$1.375` | `$3.30` | Regional US cross-region profile (`+10%` tier premium) |
| `us.amazon.nova-2-lite-v1:0` | `$0.33` | `$0.0825` | **`$0.00`** | `$2.75` | Explicit `$0.00` cache-write SKU; required for `nova_grounding` & live student grading |
| `qwen.qwen3-next-80b-a3b` | `$0.14` | — | — | `$1.20` | Single-shot CJK & Hong Kong Cantonese localization |
| `qwen.qwen3-coder-next` | `$0.50` | — | — | `$1.20` | Previous Project 2 Generator (no prompt caching) |
| `us.moonshotai.kimi-k3` | `$3.30` | `$0.33` | `$4.125` | `$16.50` | Previous Project 2 Reviewer & Fixer (`5.5×` Ergo's output rate) |
| `amazon.titan-embed-text-v2:0` | Live SKU | — | — | — | Queried via `Field="titanModel", Value="TitanEmbeddingsV2-Text-input"` |

### How Both Codebases Enforce Zero Silent Fallbacks

- **Project 1 — Strands JS ([`src/VoiceAgent/question-generator-config.mjs`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/VoiceAgent/question-generator-config.mjs)):** Signs `AWSPriceListService.GetProducts` directly against `api.pricing.us-east-1.amazonaws.com` using existing `@smithy/signature-v4` (zero new npm dependencies), verifies every active model role at startup, enforces strict `global.` vs. regional tier isolation, captures Nova 2.0 Lite's explicit `$0.00` cache-write SKU (`price >= 0`), and throws immediately if any active model is unpriced or emits cache tokens without an explicit live rate.
- **Project 2 — Strands Python ([`workflow/telemetry.py`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/workflow/telemetry.py) & [`workflow/runner.py`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/workflow/runner.py)):** Queries exact Price List `model` attributes (`"Amazon Ergo 1.0"`, `"Nova 2.0 Lite"`, `"DeepSeek v3.2"`, plus `Field="titanModel", Value="TitanEmbeddingsV2-Text-input"` for Titan Embed V2), refuses cross-tier `global.` / `us.` mixing, deleted `_CONSERVATIVE_UNPRICED_FALLBACK`, wired `usage_tracker` into `BedrockEmbedder.embed()`, and raises `RuntimeError` immediately unless an operator explicitly opts into offline mode with `--allow-static-pricing`.

---

## 3. Amazon Ergo 1.0 Caching Economics, 3 `ValidationException` Traps & Live `zh-HK` Probe

### Why Ergo's `97%` Prompt-Cache Discount Rewrites Agentic Unit Economics

Multi-turn tool-using agents re-send the growing conversation prefix on every cycle. Consider an **`800K`-input-token** generator build (typical of a 36-cycle stateful mission run):

- **Without prompt caching (`$1.00/1M`):** `800K × $1.00 / 1M =` **`$0.800`**.
- **With Ergo `90%` cache hit (`720K` reads at `$0.03/1M` + `80K` writes at `$1.25/1M`):** `$0.0216 + $0.1000 =` **`$0.1216`** — an **`84.8%` input cost reduction** that undercuts even non-cached `$0.50/1M` coding models!

### Three Verified Bedrock Converse `ValidationException` Traps on `global.amazon.ergo-1.0`

Live Bedrock Converse probes against `global.amazon.ergo-1.0` uncovered **three strict API traps** that crash generic Strands configurations if left unhandled:

1. **Trap 1 — `temperature` is rejected:** Passing `temperature: 0` or `0.2` fails with `ValidationException: This model doesn't support the temperature field`. Both repos guard `temperature` via `modelSupportsTemperature()` / `_model_supports_temperature()` matching `/amazon\.ergo|kimi-k3|deepseek\.r1/i`.
2. **Trap 2 — Tool & Anthropic auto-message `cachePoint` crashes tool loops:** Passing `cache_tools="default"` throws `This model doesn't support the cachePoint field`, and `CacheConfig(strategy="anthropic")` (in either Python or JS Strands) injects a `cachePoint` directly after `toolResult`, crashing with `Cache point cannot be inserted after the preceding content block for this model`.
3. **Trap 3 — Explicit `ttl` (`"5m"` / `"1h"`) is rejected:** Ergo uses a fixed 30-minute cache TTL; sending any explicit `ttl` throws `Extended TTL prompt caching is only supported for Anthropic models`.

![Amazon Ergo 1.0 Bedrock Converse Prompt-Caching & Reasoning Replay Flow](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/aws_warrior_v2_part11_ergo_caching_decision_flow.jpg)

```mermaid
flowchart LR
    Req["Bedrock Converse Request (global.amazon.ergo-1.0)"] --> Temp["Omit temperature & set maxTokens >= 16384/32768"]
    Temp --> LoopType{"Invocation Pattern?"}
    LoopType -->|"Multi-Turn Tool Loop (Project 2 Gen/Fixer)"| Implicit["Omit cacheConfig & cache_tools: Ergo implicit prefix caching hits 90.5%-90.7%"]
    LoopType -->|"Fresh Agent / Graph Visits (Project 1 Nodes)"| SysCP["System-only CachePointBlock (type=default, no ttl): hits 42.7% without 1.25x rewrite churn"]
    Implicit --> Replay["Verified OK: redactedContent reasoning replay + forced toolChoice & native outputConfig"]
    SysCP --> Replay
```

Live probes also confirmed two major wins across both `strands-agents==1.69.0` and `@strands-agents/sdk@1.23.0`: (a) Ergo returns `reasoningContent` as opaque `redactedContent` bytes and **accepts replayed `redactedContent` cleanly across multi-turn tool loops**; and (b) both **forced `toolChoice`** (`strands_structured_output`) and **native `outputConfig` JSON Schema** succeed reliably.

### Don't Assume One Model Wins Every Role: Our Live `zh-HK` Cantonese Probe

Because Amazon Ergo 1.0 has **always-on reasoning** (spending hidden reasoning tokens even on short single-shot prompts) and **English-technical post-training focus**, we ran a live side-by-side Hong Kong Cantonese (`zh-HK`) localization probe before choosing Project 1's role map:

- **`global.amazon.ergo-1.0`** spent **`946` output tokens** (`8.4×` Qwen's output, `≈20×` localization cost) and left ordinary non-AWS English nouns untranslated (`traffic spikes`, `order`, `duplicates`, `double-charging`, `throughput`).
- **`qwen.qwen3-next-80b-a3b`** produced crisp spoken Hong Kong Cantonese (`高峰期`, `重複收費`, `正常吞吐量`) while preserving official AWS service names cleanly in **`112` output tokens** with zero reasoning overhead.

That empirical probe locked in Project 1's **hybrid default `--model-profile=ergo` routing**: `global.amazon.ergo-1.0` (`maxTokens=16384`) on deep reasoning/verification roles (`factChecker`, `critic`, `factualReviewer`), `qwen.qwen3-next-80b-a3b` on single-shot `localizer`, and `us.amazon.nova-2-lite-v1:0` on lightweight `miner`, `nova_grounding` (Nova-only system tool), and real-time student voice grading (`agent.mjs` / CDK `VoiceModelId`).

---

## 4. Hardening the Strands JS Voice Q&A Generator: Anti-Doc-Recitation & URL Memoization

In live [Part 3](https://builder.aws.com/content/3LSP4dVRXYqj236nRRP5a47qTce/the-legend-of-aws-warrior-part-3-gen-question-autonomous-aws-question-bank-generation-with-loop-engineering-strands-multi-agent-graphs-harness-plugins-and-live-opentelemetry-tracing) and [Part 4](https://builder.aws.com/content/3LSRqBuiRFZaivQuYlBBIAloBUc/the-legend-of-aws-warrior-part-4-question-quality-from-valid-json-to-better-drafts-with-strands-structured-output-and-source-backed-review), we built the 4-node Strands JS `Graph` (`interview_miner` → `aws_docs_fact_checker` → `trilingual_localizer` → `calibration_critic`) with structured outputs and source-backed factual review. Auditing all **`306` private questions** and **`281` execution traces** revealed why a subset of earlier questions still felt like "repeated document reading" and why certain services spun in retries:

1. **Content Cloning from Read-Aloud Passages:** `87.3%` (`269/308`) of `activities.json` Read-Aloud cards end with boilerplate category tails (such as *"For a game backend, sketch how independent components exchange events or coordinate jobs..."*), which `question-generator.mjs` passed verbatim into `interview_miner`. Consequently, **`33.0%` (`101/306`)** recycled game-studio framing, **`9.5%` (`29/306`)** copied `>=2` exact 4-grams verbatim (giving `SQS`, `EventBridge`, `SNS`, `AppSync`, `Express Workflows`, and `AppFlow` nearly identical prompts!), **`21.2%` (`65/306`)** exceeded 300 characters (up to 693-char 3-part written essays), and **`7.5%` (`23/306`)** slipped into stiff formal written Chinese in `zh-HK`.
2. **Cross-Visit Evidence-Wipe Ping-Pong:** Inside `BeforeNodeCallEvent`, every retry visit to `aws_docs_fact_checker` unconditionally wiped `sourcePassages = []`. On `ec2` slot 2 (`FAILED`, 4 cycles, 3 duplicate URLs) and `s3` slot 2 (`FAILED`, 3 cycles, 2 duplicate URLs), fetching a missing doc page on Cycle 2 erased Cycle 1's pages — causing an endless ping-pong re-read loop until `maxAttempts` exhausted.

![Hardened Strands JS Voice Question Loop and Cost Guardrails](https://raw.githubusercontent.com/wongcyrus/The-Legend-of-AWS-Warrior/main/docs/images/aws_warrior_v2_part8_voice_loop_cost_guardrail_diagram.jpg)

```mermaid
flowchart LR
    M["1. interview_miner<br/>(Nova Web Grounding<br/>$0.03/req via measuredSend)"] -->|"Budget < $50"| FC["2. aws_docs_fact_checker<br/>(Ergo 1.0 + read_aws_sources<br/>URL memoization & sourceCache)"]
    FC -->|"per-step delta:<br/>acc - prevNodeUsage"| L["3. trilingual_localizer<br/>(Qwen3-Next-80B:<br/>en-US / zh-HK / zh-CN)"]
    L --> C["4. calibration_critic<br/>(Ergo 1.0 Factual Review +<br/>3-Way Live Grader)"]
    C -->|"Fail"| EA{"Identical (stage, critique)<br/>x2 in Attempt Ledger?"}
    EA -->|"Yes"| STOP["Early Abort<br/>(earlyAborted: true)"]
    EA -->|"No + Budget < $50"| FC
    M -.->|"Any node >= $50"| CAP["CostLimitExceededError<br/>Flush Batch Checkpoint & Exit"]
```

### Deterministic Quality & Loop Guardrails Built Into `VoiceAgent`

Across [`src/VoiceAgent/question-quality.mjs`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/VoiceAgent/question-quality.mjs) and [`src/VoiceAgent/question-generator.mjs`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/VoiceAgent/question-generator.mjs), we combined our earlier Strands JS loop hardening (per-step `prevNodeUsage` Graph deltas, Attempt Ledger + 2-cycle early abort, partial-slot `continueOnError` resume, single canonical `read_aws_sources` reader excluding competing MCP `aws___read_documentation`, and hard `--max-cost-usd=50` `CostLimitExceededError` caps) with **four new quality guardrails**:

1. **Boilerplate Stripping & Anti-Copy Gate:** `stripReadAloudBoilerplate()` passes only a `<=180`-char first-sentence `serviceSummary` into `interview_miner`, while `validateReadAloudDistinctness()` rejects any draft sharing `>=2` 4-grams, `>=0.30` Jaccard similarity, or boilerplate phrases with `activities.json`.
2. **Oral Conciseness & Scenario Rotation:** `slotIndex % 3` rotates across troubleshooting, architectural trade-off, and security/cost optimization; `validateOralConciseness()` rejects prompts `>360` chars, `>3` sentences, or `1)/2)/3)` written-exam checklists.
3. **Spoken HK Cantonese & Tighter Dedup Gates:** `validateTechnicalTranslations()` requires `>=2` distinct spoken HK Cantonese markers on normal-length prompts and rejects formal Mandarin-style prose (`如何/為何/哪些/進行/實現`); same-service dedup tightened from `0.55` → `0.32` prompt Jaccard (`0.60` → `0.45` concepts).
4. **Cross-Visit URL Memoization:** `read_aws_sources` memoizes fetched pages in `targetMeta.sourceCache`, preserving up to 6 unique passages across `rubric` retries and injecting `alreadyReadUrls` into the critique handoff (wiping `sourcePassages` only on full `topic` pivots).

### Two Critical Live JS Bugs Caught & Fixed During `$5` Ergo Validation

Running our live `$5` 12-service validation batch exposed two deep SDK/agent bugs that pure unit tests missed:

1. **`ContextOffloader` Destroying `>2,500`-Token `strands_structured_output` (`amazon-eventbridge`):** `calibration_critic` looped 6 turns until hitting `maxTurnsPerNode (8)`. Trace inspection showed `@strands-agents/sdk`'s `ContextOffloader` (`maxResultTokens: 2500`) + `largeToolOffloading` replaced a completely valid `2,551`-token `strands_structured_output` `JsonBlock` with a truncated `TextBlock` preview *before* `_extractStructuredOutput()` ran! **Fix:** Exempted `strands_structured_output` inside `contextOffloader._handleToolResult` and removed `largeToolOffloading` from `contextManager.strategies`.
2. **Failed-Tool Counter Starving `aws_docs_fact_checker` (`dynamodb`) + `maxTokens=16384`:** On `dynamodb`, Ergo passed `search_phrase` as an array; MCP returned `status: "error"`, yet `toolCallsInCurrentInvocation++` incremented unconditionally, exhausting `maxToolCalls=2` with `sourcePassages.length === 0` and trapping the node in 6 impossible turns. Meanwhile, a deep reasoning review hit `MaxTokensReachedException` at `11,401` tokens. **Fix:** Separated successful (`maxToolCalls=2`) vs. failed (`maxFailedToolCalls=3`) tool counters, failed fast immediately on 0-passage budget exhaustion, clarified string `search_phrase` in the prompt (`dynamodb` immediately passed at **`$0.123`**), and raised Project 1 Ergo `maxTokens` to **`16,384`**.

### Before vs. After Live `12`-Service `$5` Validation Batch (`ergo` Default Profile)

| Metric | Before (`chinese` profile, pre-guardrails) | After (`ergo` default profile + guardrails) | Delta |
| - | - | - | - |
| **Writer / Critic & Factual Reviewer** | `zai.glm-5` / `deepseek.v3.2` | **`global.amazon.ergo-1.0`** (`maxTokens=16384`) | 1st-party Ergo reasoning |
| **Localizer / Miner / Grader / Grounding** | `qwen3-next-80b` / `Nova 2 Lite` (3 roles) | `qwen3-next-80b` / `Nova 2 Lite` (3 roles) | Optimal specialist split |
| **Batch Completion Rate** | Retries + `ec2`/`s3` ping-pong failures | **`12 / 12` (`100%` COMPLETED post-fix)** | `lambda`, `s3`, `sqs`, `dynamodb`, `iam`, `cloudfront`, `rds`, `sns`, `kms`, `ecs`, `step-functions`, `eventbridge` |
| **All-In Cost / Completed Question** | `$0.352–$0.423 / Q` | **`$0.3032 / Q`** (`$3.6386` across 12 Qs + 3 failed probes) | **`-14%` to `-28%`** |
| **Ergo Prompt Cache Hit Rate** | `0%` (GLM-5 & DeepSeek had no caching) | **`42.7%`** (`938,113` cache reads vs `1.26M` writes) | `$0.03/1M` cached prefix reads |
| **Duplicate URL Re-Reads** | `34 / 281` traces had `>=2` doc reads (`ec2`/`s3` loops) | **`0` duplicate URLs** across `18` `read_aws_sources` calls | Cross-visit `sourceCache` |
| **Read-Aloud Clones & Prompt Length** | `9.5%` verbatim 4-gram clones; `21.2%` `>300` chars | **`0` clones**; all 12 prompts **`182–266` chars** | Crisp 20–45s oral scenarios |

### Real Before vs. After Generated Samples (`amazon-eventbridge` & `lambda`)

| Service | Before (Old Read-Aloud Clone) | After (New `ergo` Profile + Guardrails, Live `$5` Batch) |
| - | - | - |
| **`amazon-eventbridge`** (`en-US`) | *"For a multiplayer mobile game backend, sketch how independent components (player authentication service, matchmaking engine...) would exchange events or coordinate jobs using Amazon EventBridge. Compare this offering's supported workflow with the delivery, ordering, and retry behavior your application needs."* (`364` chars, **18 shared 4-grams** with Read-Aloud!) | *"After a deployment, an EventBridge rule still shows healthy TriggeredRules, but its Lambda target is not running and Invocations has no data. What do you check first, and which Lambda invocation permission setup would you inspect if you found failed invocations?"* (`262` chars, **`0` Read-Aloud overlap**) |
| **`amazon-eventbridge`** (`zh-HK`) | *"喺一套多人手機遊戲後端，繪製點樣用 Amazon EventBridge 令獨立元件...交換事件或者協調工作。將呢個服務嘅支援工作流程同你嘅應用程式需要嘅傳遞、排序同重試行為比較。"* *(stiff literal `"繪製點樣用"`)* | *"部署完之後，EventBridge 規則嘅 TriggeredRules 顯示正常，但佢嘅 Lambda 目標冇運行，Invocations 亦都冇數據。你第一件事要查乜？如果發現有失敗嘅調用，你會檢查邊種 Lambda 調用權限設置？"* *(natural spoken HK Cantonese)* |
| **`lambda`** (`en-US` + `zh-HK`) | Generic definition / config phrasing | *"A production Lambda video transcoder succeeds on small files but times out on large jobs that can finish within Lambda's runtime limit. What evidence would lead you to tune memory versus timeout, and what would the chosen change accomplish?"* (`240` chars) / *"一個生產環境嘅 Lambda 影片轉碼器對小檔案成功，但對大檔案就超時，而呢啲大檔案其實可以喺 Lambda 嘅運行時間限制內完成。你點樣根據數據決定係要調較記憶體定超時？你揀嘅調整會有咩效果？"* (`goodEn=100`, `goodZhHk=100`, `wrongOutdated=0`) |

---

## 5. How to Generate, Review, Trace & Publish Voice Q&A Questions

Everything runs from a single CLI entrypoint — [`src/VoicePractice/question-bank.mjs`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/VoicePractice/question-bank.mjs) — with **draft-only safety by default**, fail-fast live AWS Price List checks, hard `--max-cost-usd` budget stops, and optimistic-concurrency `expectedRevision` guards on every DynamoDB write.

#### Step 1: Start Local Jaeger v2 for Live OpenTelemetry Tracing (Optional)

```bash
# Run Jaeger v2 locally (OTLP HTTP ingest on :4318, Trace UI at http://localhost:16686)
docker run -d --name jaeger-v2 \
  -p 16686:16686 -p 4318:4318 \
  jaegertracing/jaeger:latest
```

#### Step 2: Generate or Refresh Trilingual Drafts on `--model-profile=ergo`

```bash
# Generate 1 draft per service into a local JSON file (unset VOICE_TABLE or pass --no-publish
# so nothing touches DynamoDB until you review it). Fail-fast live AWS Price List API runs first.
AWS_REGION=us-east-1 env -u VOICE_TABLE \
node src/VoicePractice/question-bank.mjs generate \
  /tmp/ergo-drafts.json s3,sqs,lambda,dynamodb \
  --model-profile=ergo \
  --count=1 \
  --no-publish \
  --max-cost-usd=5 \
  --trace-json=/tmp/ergo-traces.json \
  --otel

# Refresh existing bank services with higher version numbers (--force regenerates fresh slots)
AWS_REGION=us-east-1 VOICE_TABLE="<VoicePracticeTable>" \
node src/VoicePractice/question-bank.mjs refresh \
  /tmp/ergo-refresh.json amazon-eventbridge,lambda \
  --model-profile=ergo --count=1 --no-publish --max-cost-usd=5

# Explicit air-gapped / offline opt-in (required to bypass live AWS Price List API startup check)
node src/VoicePractice/question-bank.mjs generate \
  /tmp/ergo-drafts.json s3 --count=1 --no-publish --allow-static-pricing
```

#### Step 3: Validate Offline, Inspect Traces & Import Drafts for Review

```bash
# 1. Run strict offline schema + uniqueness + expectedRevision checks (writes nothing to AWS)
node src/VoicePractice/question-bank.mjs validate /tmp/ergo-drafts.json

# 2. Import as 'draft' rows into DynamoDB (invisible to students until explicitly approved)
AWS_REGION=us-east-1 VOICE_TABLE="<VoicePracticeTable>" \
node src/VoicePractice/question-bank.mjs import /tmp/ergo-drafts.json

# 3. Approve a reviewed draft by exact revision (or promote directly in /admin.html Tab 6!)
AWS_REGION=us-east-1 VOICE_TABLE="<VoicePracticeTable>" \
node src/VoicePractice/question-bank.mjs approve lambda "<question-id>" 0
```

#### Step 4: Bulk Publish, Private Export & Multi-Service Cost Reconciliation

```bash
# Bulk-publish pre-reviewed 'approved' questions atomically (existing student MP rewards unchanged)
AWS_REGION=us-east-1 VOICE_TABLE="<VoicePracticeTable>" \
node src/VoicePractice/question-bank.mjs publish /tmp/approved-questions.json

# Export live bank to a mode-0600 local backup (contains private rubrics — never commit publicly)
AWS_REGION=us-east-1 VOICE_TABLE="<VoicePracticeTable>" \
node src/VoicePractice/question-bank.mjs export /tmp/voice-bank-backup.json

# Reconcile all *bedrock* billing services + Pre-Credit Usage, Credits & Net Invoice in Account A
.venv/bin/python scripts/bedrock_cost_report.py --days 14 --include-credits
```

---

## 6. Unified Zero-AWS-Free-Tier Economics & `343/343` Verification Summary

Because both generators are **offline developer-triggered batch workflows** (live classroom student voice grading remains on fast `us.amazon.nova-2-lite-v1:0` in `warrior-stack.ts`, and CDK's isolated [`cdk/lib/research-stack.ts`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/cdk/lib/research-stack.ts) scopes `GeneratorCallerPolicy` specifically to `inference-profile/global.amazon.ergo-1.0`, `inference-profile/us.amazon.ergo-1.0`, and `foundation-model/amazon.ergo-1.0` with zero wildcard resources), idle fixed cost is **`$0.00/month`** assuming **zero AWS Free Tier**:

| Offline Batch Workload (`us-east-1`, Zero Free Tier) | Fixed Idle Cost | Verified Before Cost | Verified After (`global.amazon.ergo-1.0`) | Savings |
| - | - | - | - | - |
| **Project 1 — 1 Trilingual Voice Q&A Question** *(incl. Nova Grounding `$0.03/req`)* | `$0.00 / mo` | `$0.352–$0.423 / Q` | **`$0.3032 / Q`** *(12/12 batch = `$3.64`)* | **`-14%` to `-28%`** |
| **Project 1 — Full 302-Service Refresh (1 Q/service)** | `$0.00 / mo` | `≈$106–$128` | **`≈$91.57`** *(budget reserve `$140–$180`)* | **`≈$15–$36` saved** |
| **Project 2 — 1 Verified Stateful AWS Mission** *(incl. 3-mode Account B pytest)* | `$0.00 / mo` | `$1.49 / task` *(`$1.70` w/ Skills)* | **`$0.2719 / task`** *(5 live passes, `$2.61` total)* | **`-81.8%` to `-84.0%`** |
| **Project 2 — 50-Mission Course Lab Pack** | `$0.00 / mo` | `≈$74.50–$85.00` | **`≈$13.60`** *(budget reserve `$20–$25`)* | **`≈$61–$71` saved** |

### Combined End-to-End Verification Matrix (`343 / 343` Offline Tests + `$5/Generator` Live Runs)

| Repository & Suite | Scope Verified | Result |
| - | - | - |
| `The-Legend-of-AWS-Warrior` (`src/VoiceAgent`) | Ergo default profile, `temperature` omission, `reasoningContent` parsing, strict SigV4 live Price List API & `global.`/`us.` tier isolation | **`25 / 25` PASS** |
| `The-Legend-of-AWS-Warrior` (`tests/voice-practice`) | `ContextOffloader` exemption, failed-tool budget fail-fast, anti-doc-recitation, oral conciseness, spoken HK Cantonese gate, URL memoization, corrupt trace rejection | **`133 / 133` PASS** |
| `The-Legend-of-AWS-Warrior` (`cdk`) | `tsc --noEmit` + `research-stack.test.ts` (`GeneratorCallerPolicy` scoped Ergo ARNs, zero `Resource: "*"`) | **`2 / 2` PASS** |
| `aws-game-rule-builder` (`.venv/bin/pytest`) | Strict live Pricing API, Titan Embed V2 pricing, zero cross-tier mixing, fail-fast invocations, `max_tokens=32768`, `__init__.py` & pre-write research guards | **`183 / 183` PASS** |
| **Live `$5/Generator` End-to-End Validation** | Project 1 **`12 / 12` services (`$3.64`)** + Project 2 **`5 / 5` live Account B 3-mode pytest tasks (`$2.61`, `0` leftover stacks)** | **`100%` Verified** |

---

### Series Navigation

- **Previous:** [Part 10 — 4-Loop Engineering, Portable Hybrid AgentSkills & Amazon Ergo 1.0 Rule Builder Economics](https://builder.aws.com/content/3Ndl9xhE3jAFdcufGYeG3l4n21D/the-legend-of-aws-warrior-part-10-loop-engineering-4-loop-architecture-and-amazon-ergo-10-818percent-cost)
- **Next:** [Part 12 — Local WebAI: Hands-Free Voice Cast & Live NPC Chat with On-Device Gemma 4 WebGPU](https://builder.aws.com/content/3NoHRzPV6iw24sYvP9P4l30KgBt/the-legend-of-aws-warrior-part-12-local-webai-hands-free-voice-cast-and-live-npc-chat-with-on-device-gemma-4-webgpu)
- **Earlier Voice Generation Arc (Live on AWS Builder Center):** [Part 3 — Gen Question](https://builder.aws.com/content/3LSP4dVRXYqj236nRRP5a47qTce/the-legend-of-aws-warrior-part-3-gen-question-autonomous-aws-question-bank-generation-with-loop-engineering-strands-multi-agent-graphs-harness-plugins-and-live-opentelemetry-tracing) | [Part 4 — Question Quality](https://builder.aws.com/content/3LSRqBuiRFZaivQuYlBBIAloBUc/the-legend-of-aws-warrior-part-4-question-quality-from-valid-json-to-better-drafts-with-strands-structured-output-and-source-backed-review)
- **Full Series Index:** [The Legend of AWS Warrior — 12-Part Technical Blog Series](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/tree/main/docs/blog)
- **Repositories:** [`wongcyrus/The-Legend-of-AWS-Warrior`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior) | [`wongcyrus/aws-game-rule-builder`](https://github.com/wongcyrus/aws-game-rule-builder) | [`wongcyrus/aws-game-rule-sample`](https://github.com/wongcyrus/aws-game-rule-sample)
