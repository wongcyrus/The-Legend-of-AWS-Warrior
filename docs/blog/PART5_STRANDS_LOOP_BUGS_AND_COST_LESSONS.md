## The Legend of AWS Warrior V2 (Part 5 - Hardening the Strands JS Question Generator): Per-Step Cost Deltas, Single-Reader Grounding, Early-Abort Retries & a US$50 Budget Cap

**By Cyrus Wong**
*AWS AI Hero | AWS AI User Group Hong Kong Leader | Programme Leader of Higher Diploma in Cloud and Data Centre Administration (IT114115), Hong Kong Institute of Information Technology (HKIIT)*

> **Series Scope & Update (10 December 2026).** This post focuses exclusively on engineering fixes and live Jaeger trace findings in the **Strands JS Oral AWS Interview Question Generator** ([`src/VoiceAgent`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/tree/main/src/VoiceAgent) and [`src/VoicePractice`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/tree/main/src/VoicePractice)) inside [`The-Legend-of-AWS-Warrior`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior).
>
> Looking for our separate **Strands Python AWS Game Rule Generator** (`aws-game-rule-builder`) and Learner Lab Stateful Grader work? See [**Part 6 — Autonomous AWS Game Rule Generation**](PART6_AWS_GAME_RULE_GENERATION.md).
>
> Earlier Question Generator Posts: [Part 3 — Loop Engineering & OTel Tracing](PART3_GEN_QUESTION.md) | [Part 4 — Structured Output & Source-Backed Quality](PART4_STRUCTURED_OUTPUT_AND_QUALITY.md) | [Question Generator Architecture Guide](../QUESTION_GENERATOR_AGENT.md)

![Hardening the Strands JS Question Generator Architecture](../images/aws_warrior_v2_part5_question_generator_hardening.jpg)

---

## 1. Auditing Strands JS After Live Question-Generation Trials

In [Part 4](PART4_STRUCTURED_OUTPUT_AND_QUALITY.md), moving [`src/VoiceAgent/question-generator.mjs`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/VoiceAgent/question-generator.mjs) from regex JSON parsing to Strands structured outputs and source-backed review eliminated schema drift, **but** live Jaeger traces and multi-service batch runs quickly uncovered five costly operational bugs:

1. **Looped `Graph` nodes double-counted token usage**: `trace.usage` summed raw AWS SDK `response.usage` accurately at the top level, **but** `trace.steps[i].usage` read `NodeResultEvent.result.usage`. When a Strands `Graph` loops back into a node with `preserveContext: true`, `result.usage` reports cumulative `accumulatedUsage` across all visits—making per-step dashboards over-report token cost.
2. **No Attempt Ledger or Early Abort on Identical Failures**: `evaluateCriticOutcome()` only handed the critic a single `lastCritique` string and kept retrying up to `boundedMaxAttempts` even when two consecutive turns failed identically.
3. **Partial-Slot Batch Restarts & `approved` Checkpoint Clashes**: Under `runQuestionBatchJob(..., { continueOnError: true })` with `countPerService > 1`, retrying a service after slot 2 failed restarted `for (let i = 0; ...)` from scratch (regenerating slot 1), and passing `approved` baseline records into `validateQuestionBatch` rejected existing questions for non-draft status.
4. **Competing Documentation Reader Blocked `sourcePassages`**: `aws_docs_fact_checker` originally had access to both the external MCP tool `aws___read_documentation` and our local `read_aws_sources` under `maxToolCalls = 2`. Whenever the model called `aws___read_documentation`, `sourcePassages` stayed empty, locking turns 3–8 into failing `strands_structured_output` calls (4 of 6 pre-fix Jaeger traces failed cleanly at the 8-turn ceiling). Furthermore, redirect URLs (`resolvedUrl`) were missing from `validateWriterEvidence()`, and citation errors did not tell the model which URLs *were* valid.
5. **Unbounded Cost on Large Batch Sweeps**: `maxTurnsPerNode` caps turns, not Bedrock + Grounding dollars—and EOL Jaeger v1 (`jaegertracing/all-in-one:latest`, `v1.76.0`) rendered white-on-white CSS in Chrome dark mode even with `themes.enabled` disabled.

*(Notably, two potential bugs were **already** avoided in Strands JS: `agent.mjs` creates a fresh `createHarness(...)` per invocation, `buildGraph()` builds fresh node agents per `generateOrRefreshQuestion()`, and `targetMeta.factualReviewCache` keyed by `{ question, claims, passages }` already skipped duplicate factual reviews.)*

---

## 2. The Five Engineering Fixes + US$50 Hard Budget Guardrail

```mermaid
flowchart LR
    M["1. interview_miner\n(Nova Web Grounding\n$0.03/req via measuredSend)"] -->|"Budget < $50"| FC["2. aws_docs_fact_checker\n(ONLY read_aws_sources +\nresolvedUrl & valid URL hints;\naws___read_documentation excluded)"]
    FC -->|"per-step delta:\nacc - prevNodeUsage"| L["3. trilingual_localizer\n(en-US / zh-HK / zh-CN)"]
    L --> C["4. calibration_critic\n(Web Answer $0.01/call +\n3-Way Live Grader)"]
    C -->|"Fail"| EA{"Identical (stage, critique)\nx2 in Attempt Ledger?"}
    EA -->|"Yes"| STOP["Early Abort\n(earlyAborted: true)"]
    EA -->|"No + Budget < $50"| FC
    M -.->|"Any node >= $50"| CAP["CostLimitExceededError\nFlush Batch Checkpoint & Exit"]
```

### A. Per-Step Usage Deltas on Looped Graph Nodes
- Inside `graph.stream()`, [`question-generator.mjs`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/VoiceAgent/question-generator.mjs) maintains `prevNodeUsage = new Map()` keyed by `nodeId`.
- Whenever a `NodeResultEvent` arrives, each recorded step subtracts `prevNodeUsage.get(nodeId)` from `event.result.usage` before updating `prevNodeUsage`. Loops with `preserveContext: true` now report exact marginal token consumption per step while `trace.usage` continues summing exact Bedrock SDK telemetry.

### B. Attempt Ledger & 2-Cycle Early Abort
- `evaluateCriticOutcome()` now appends structured attempts to `priorAttemptLedger` inside `critiqueMessage` so `interview_miner` / `aws_docs_fact_checker` / `trilingual_localizer` see every prior failure across retries rather than only the last critique.
- When consecutive post-fix attempts produce the exact same `(failureStage, critique)` signature, `evaluateCriticOutcome()` stops immediately with `earlyAborted: true` and `shouldRetry: false` instead of burning `attempt 3+` budget.

### C. Partial-Slot Resume in `runQuestionBatchJob`
- In [`src/VoicePractice/question-generator.mjs`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/VoicePractice/question-generator.mjs), multi-question batch loops (`countPerService > 1`) now start from `i = checkpointForService.length` when resuming under `continueOnError`, isolating newly generated drafts into `generatedForService` before running `validateQuestionBatch` so existing `approved` records never trigger false draft-status errors.

### D. Single Canonical Source Reader (`read_aws_sources`) & Citation Hints
- Excluded `aws___read_documentation` from `loadAwsKnowledgeMcpTools()` and `aws_docs_fact_checker` so the model always reads via `read_aws_sources` (which records bounded excerpts in `sourcePassages`).
- Recorded both original `url` and allowlisted HTTP redirect `resolvedUrl` into `sourcePassages`, and updated `validateWriterEvidence()` to append `. Valid URLs from this visit: ...` whenever an ungrounded URL is cited.

### E. Hard US$50.00 Budget Cap (`--max-cost-usd=50`) & Jaeger v2
- Added `--max-cost-usd` (default `50`, or `QUESTION_MAX_COST_USD`; `0` disables) wrapping every `measuredSend` model call plus Nova Web Grounding (`$0.03`/request) and Web Answer tool calls (`$0.01`/call).
- On reaching the cap, `CostLimitExceededError` unwraps cleanly through Strands `Graph` failures, flushes completed questions to the checkpoint file, and signals concurrent `runQuestionBatchJob` workers to halt immediately—even when `continueOnError` is enabled.
- Replaced EOL Jaeger v1 with **Jaeger v2 (`jaegertracing/jaeger:latest`, `v2.23.0`)**—serving the Web UI on port `16686` and exposing `/api/v3/services` (replacing legacy v1 `/api/services`)—to eliminate the Chrome dark-mode white-on-white rendering bug during live trace inspection.

---

## 3. Verified Results: Offline Suites & Live `--max-cost-usd=1` Trial (`us-east-1`)

### Offline Unit Tests (Freshly Verified 10 December 2026)

| Suite | Command | Passed | Key Assertions Verified |
| --- | --- | --- | --- |
| **VoiceAgent** | `cd src/VoiceAgent && npm test` | **22 passed** (`0` failed) | Grader JSON/evidence contracts, Web Answer MCP discovery/signing, model role isolation |
| **VoicePractice & Question Generator** | `node --test tests/voice-practice/*.test.*` | **127 passed** (`0` failed) | Per-step delta usage on looped Strands JS nodes, 2-cycle `earlyAborted` cutoff, `continueOnError` slot resume, `$50` `CostLimitExceededError` checkpoint flush, `aws___read_documentation` exclusion + valid URL hints |

### Live Strands JS Post-Fix Validation (`us-east-1`, `--max-cost-usd=1`)

Before removing `aws___read_documentation`, **4 of 6** Jaeger traces (`s3`, `ec2`, `iam`) stalled on `aws_docs_fact_checker` at the 8-turn limit (`$0.6971` model spend across 6 traces). After excluding `aws___read_documentation` and shipping all five fixes:

- **Cost per completed question (`$0.1174–$0.1419` USD in 1 cycle)**: Four new draft questions across `vpc` (`hybrid-connectivity-options`, `$0.1374` / `89,426` tokens), `lambda` (`lambda-sqs-concurrency-orchestration`, `$0.1252` / `74,857` tokens), `dynamodb` (`user-items-time-window-query`, `$0.1419` / `86,635` tokens), and `s3` (`secure-external-file-sharing`, `$0.1174` / `74,786` tokens) completed cleanly in `cycles: 1`.
- **Zero competing-reader failures**: **5 of 5** observed `aws_docs_fact_checker` runs finished cleanly (`17.4s–60.6s`, `0` `aws___read_documentation` calls, `0` 8-turn writer failures), reducing the 127-span `s3` trace retries to `2` self-corrected `strands_structured_output` schema adjustments.

---

## 4. References

| Component / Guide | Link |
| --- | --- |
| Strands JS Question Generator (`VoiceAgent`) | [`src/VoiceAgent/question-generator.mjs`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/VoiceAgent/question-generator.mjs) |
| Batch Job & Checkpoint Resume (`VoicePractice`) | [`src/VoicePractice/question-generator.mjs`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/VoicePractice/question-generator.mjs) |
| Question Generator Deep Dive | [`docs/QUESTION_GENERATOR_AGENT.md`](../QUESTION_GENERATOR_AGENT.md) |
| Part 3 — Loop Engineering & OTel Setup | [`PART3_GEN_QUESTION.md`](PART3_GEN_QUESTION.md) |
| Part 4 — Structured Output & Source-Backed Review | [`PART4_STRUCTURED_OUTPUT_AND_QUALITY.md`](PART4_STRUCTURED_OUTPUT_AND_QUALITY.md) |
| **Part 6 — Strands Python AWS Game Rule Generator** *(separate project)* | [`PART6_AWS_GAME_RULE_GENERATION.md`](PART6_AWS_GAME_RULE_GENERATION.md) |
