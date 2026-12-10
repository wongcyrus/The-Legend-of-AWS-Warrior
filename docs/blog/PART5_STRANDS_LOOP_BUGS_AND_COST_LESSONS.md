## The Legend of AWS Warrior V2 (Part 5 - Strands Engineering Lessons): Loop State Bloat, Cumulative Cost Misreporting, and Self-Correcting Retries Across Strands JS & Python

**By Cyrus Wong**
*AWS AI Hero | AWS AI User Group Hong Kong Leader | Programme Leader of Higher Diploma in Cloud and Data Centre Administration (IT114115), Hong Kong Institute of Information Technology (HKIIT)*

> **Engineering Postmortem & Comparison.** Implementation, trace audit, and offline verification as of 10 December 2026 across [`The-Legend-of-AWS-Warrior`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior), [`aws-game-rule-builder`](https://github.com/wongcyrus/aws-game-rule-builder), [`aws-game-rule-sample`](https://github.com/wongcyrus/aws-game-rule-sample), and `aws-game-rule-private` (private assignment repository).
>
> Related Technical Posts: [Part 3 - Autonomous Question Generation](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/docs/blog/PART3_GEN_QUESTION.md), [Part 4 - Structured Output and Question Quality](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/docs/blog/PART4_STRUCTURED_OUTPUT_AND_QUALITY.md), and this **Part 5** postmortem.

![Strands Loop Engineering Postmortem: Before vs. After Infographic](../images/aws_warrior_v2_part5_strands_bug_comparison_infographic.png)

---

## 1. The $46.99 Wake-Up Call: When Loop Engineering Fails to Learn

After shipping our Strands JS question generator ([`src/VoiceAgent/question-generator.mjs`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/VoiceAgent/question-generator.mjs)) for oral AWS interview practice, we ported the multi-agent architecture to Python (`strands-agents`) in [`aws-game-rule-builder`](https://github.com/wongcyrus/aws-game-rule-builder) to generate live 12-file stateful AWS CloudFormation challenges (`setup` -> `ready` -> `answer` -> `check` -> `cleanup`) verified against a 4-hour AWS Academy Learner Lab sandbox.

A 1-hour 25-minute live run generating 6 tasks revealed an uncomfortable reality:

- Total tracked cost hit **\$46.99** for just **6 attempted tasks**.
- Only **4 passed** (`107_stepfunctions_beginner`, `110_ecr_beginner`, `116_dynamodb_beginner`, `119_s3_beginner`), while **2 failed** (`113_rds_beginner` after repeated 300s CloudFormation creation timeouts, and `122_apigateway_beginner` after `wrong_answer.cfn.yaml` missing-integration errors ran into an explicit `policy/voc-cancel-cred` session cutoff).
- Worse, inspecting `usage_trace.json` showed **superlinear cost growth from task to task**:
  - **Idea agent** cycles: `12` to `17` cycles per task (repeatedly listing directories even though existing IDs and curriculum coverage were already in its prompt).
  - **Reviewer agent** cycles: grew linearly from `1` up to `13` across tasks.
  - **Generator agent** (`qwen.qwen3-coder-next`): grew from `38` to `137` cycles across tasks.
  - **Fixer agent** (`us.moonshotai.kimi-k3`): grew from `28` to `99` cycles across tasks.

That raised an immediate architectural question: **did those bugs originate in the Strands JS source project, or were they introduced during the Python port?**

A direct code audit and subsequent live Strands JS trials showed the answer was **both**: the worst cross-task state leak happened in Python, while **four quieter cost, telemetry, tool-selection, and retry bugs** also lived in Strands JS (plus an EOL Jaeger v1 UI dark-mode rendering bug).

---

## 2. Strands Python vs. Strands JS: Where the Bugs Actually Lived

| Bug Category | Strands JS (`VoiceAgent` / `VoicePractice`) | Strands Python (`aws-game-rule-builder`) | Impact Before Fix |
| --- | --- | --- | --- |
| **1. Cross-task `agent.messages` leak** | **Immune.** `agent.mjs` creates a new `createHarness(...)` per call and `buildGraph()` creates fresh node agents per `generateOrRefreshQuestion()`. | **Broken.** Single long-lived `Agent` objects were reused across all iterations without clearing `agent.messages` or `event_loop_metrics`. | Every new task re-sent prior tasks' multi-file prompts and tool outputs, driving quadratic input token growth (`38 -> 137` cycles recorded). |
| **2. Cumulative metrics double-counting** | **Half-broken.** Total `trace.usage` summed raw AWS SDK `response.usage` cleanly, **but** `trace.steps[i].usage` read `NodeResultEvent.result.usage` (`agentResult.metrics.accumulatedUsage` when `preserveContext: true`). | **Broken.** `extract_detailed_usage()` read cumulative `metrics.accumulated_usage` and `metrics.cycle_count` instead of the latest invocation slice. | Per-step / per-phase cost dashboards double-counted earlier turns and earlier tasks whenever an `Agent` ran more than once. |
| **3. Missing local full-task preflight** | Minimal issue (`validateQuestion` ran in `verifyAndCalibrate`, though graph loop still burned extra turns). | **Broken.** Generator only had `validate_cfn_local` (which even rejected `wrong_answer.cfn.yaml`), not a full 12-file validator. | 4 of 6 tasks failed `attempt 1` for trivial missing `{{var}}` placeholders in `instruction.md` or invalid `wrong_answer.cfn.yaml`, waking Fixer (`$16.50/1M` output vs Qwen3 Coder's `$1.20/1M`). |
| **4. Duplicate reviewer calls on retries** | **Already fixed.** `targetMeta.factualReviewCache` keyed by `{ question, claims, passages }` skipped identical re-reviews. | **Broken.** `TaskFairnessReviewer` (`us.moonshotai.kimi-k3`) re-ran from scratch on every retry even when only `wrong_answer.cfn.yaml` changed. | Wasted ~`$1.18`/call on unchanged `instruction.md` / `answer.cfn.yaml` / `test_05_check.py`. |
| **5. Zero-progress identical retries & no Attempt Ledger** | **Broken.** `evaluateCriticOutcome()` kept only a single `lastCritique` and retried up to `boundedMaxAttempts` even when consecutive cycles failed identically. | **Broken.** Fixer only saw the latest failure output without prior attempt history, retrying doomed 300s RDS timeouts 3 times cleanly into failure. | Repeated identical failures burned full retry budgets and AWS deploy wait minutes for zero learning gain. |
| **6. Batch partial-slot duplicate work & status mix** | **Broken.** Under `continueOnError` with `countPerService > 1`, retrying after slot 2 failed restarted `for (let i = 0; ...)` from scratch, and reusing `approved` checkpoints caused draft status checks to reject existing questions. | Not applicable (1 task per iteration). | Regenerated already-completed slot 1 questions or crashed draft validation when resuming `approved` checkpoints. |
| **7. AWS Academy `voc-cancel-cred` session cutoff** | N/A (Voice Agent runs only on builder Account A Bedrock). | **Missing** in both `aws-game-rule-builder` and `The-Legend-of-AWS-Warrior/src/StatefulGrader`. | Explicit deny `policy/voc-cancel-cred` at the 4-hour Learner Lab expiry surfaced as a generic failure instead of halting/prompting clean re-auth. |
| **8. Competing MCP page reader (`aws___read_documentation`)** | **Broken (discovered in live trial).** `aws_docs_fact_checker` had both `aws___read_documentation` and `read_aws_sources` under `maxToolCalls = 2`, plus citation errors didn't list valid URLs. | N/A (`aws-game-rule-builder` uses Knowledge MCP docs purely for advisory reference, not `sourcePassages` gating). | Calling `aws___read_documentation` left `sourcePassages` empty, locking turns 3–8 into failing `strands_structured_output` calls (4/6 pre-fix Jaeger traces failed cleanly at 8 turns). |

Notice the pricing multiplier that made Python retries devastatingly expensive:

| Model Role | Observed Bedrock Rate (`input` / `output` per 1M tokens) | Output Ratio vs. Generator |
| --- | --- | --- |
| Idea (`us.amazon.nova-2-lite-v1:0`) | `$0.33` / `$2.75` (`$0.0825` cache read) | `2.29x` |
| Generator (`qwen.qwen3-coder-next`) | `$0.50` / `$1.20` | `1.00x` |
| Fixer & Reviewer (`us.moonshotai.kimi-k3`) | `$3.30` / `$16.50` (`$0.33` cache read, `$4.125` cache write) | **`13.75x`** |

When a generator agent omits one `{{var}}` in Markdown, letting Qwen3 Coder catch and fix it locally with a `$0` Python tool costs pennies. Letting it escape to `validate_task_directory` triggers a `$16.50`/1M-output Kimi K3 Fixer cycle plus a full CloudFormation deployment + Fairness Review round trip.

---

## 3. Before vs. After Fixes & System Design Across Both Stacks

![Closed-Loop Self-Correcting Task Pipeline with US$50 Cost Guardrail](../images/aws_warrior_v2_part5_cost_guardrail_architecture.png)

### Architecture Comparison (Mermaid Flow)

```mermaid
flowchart LR
    subgraph Before["Before (Unbounded Loops & Double Counting)"]
        B1["Reused Agent\n(messages grow 1..N)"] --> B2["Validate Fails\n(missing {{var}})"]
        B2 --> B3["Kimi K3 Fixer\n($16.50/1M out)"]
        B3 --> B4["Re-run Reviewer\neven if unchanged"]
        B4 --> B5["Identical Fail x3\n(No $ Cap)"]
    end

    subgraph After["After (Bounded Self-Correction + US$50 Guard)"]
        A1["Idea + Reset State\n(No fs_tools)"] --> A2{"Spent < $50?"}
        A2 -->|Yes| A3["Generator + validate_task_local ($0)\n(Reads task_lessons.json)"]
        A2 -->|No| STOP["Hard Halt + Save/Cleanup"]
        A3 --> A4{"Fairness SHA-256\nCached?"}
        A4 -->|Hit| A5["Live Account B Checks\n(Pass + Skip + WrongAnswer)"]
        A4 -->|Miss| R1["Check < $50 -> Reviewer"] --> A5
        A5 -->|Fail| A6{"Identical Signature x2?"}
        A6 -->|Yes| ABORT["Early Abort + Move"]
        A6 -->|No| A7["distill_lessons + Attempt Ledger\n-> Check < $50 -> Fixer"] --> A4
    end
```

### A. Per-Invocation Reset & Non-Cumulative Usage Metrics

```
BEFORE:
  Agent(task 1..N) -> messages=[task1, task2, ..., taskN] -> reads accumulated_usage (sum of 1..N)

AFTER:
  Python: _reset_agent_hooks(agent, clear_history=True)
            -> messages.clear() + agent.event_loop_metrics = EventLoopMetrics()
          extract_detailed_usage(result)
            -> prefers metrics.latest_agent_invocation.{usage, cycles}
  JS:     before each nodeResultEvent in graph.stream()
            -> stepUsage = accumulatedUsage - prevNodeUsage.get(nodeId)
```

In [`workflow/runner.py`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/workflow/runner.py) and [`workflow/telemetry.py`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/workflow/telemetry.py), resetting Strands state between every task/phase keeps prompt sizes flat `O(1)` across 20-task runs while reporting true single-call token spend. In [`src/VoiceAgent/question-generator.mjs`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/VoiceAgent/question-generator.mjs), subtracting `prevNodeUsage` per `nodeId` prevents looped graph nodes (`preserveContext: true`) from inflating `trace.steps[].usage`.

### B. Generator Self-Check & Pruning Redundant Tools (`$0` Catch Rate)

- **Python**: Added `@tool validate_task_local(task_directory)` and extended [`validate_cfn_local`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/agents/aws_task_validator.py) to also validate `wrong_answer.cfn.yaml`. Generator and Fixer now run offline validation across all 12 files before returning, and `idea_agent` no longer receives redundant `fs_tools` (removing ~12–17 directory-listing tool cycles per task).
- **Learner Lab speed guidance**: Added prompt rules in both Idea and Generator agents advising `BEGINNER` tasks to use fast-provisioning services (`<90s` deploy such as SQS, SNS, Lambda, DynamoDB, S3, EventBridge, Step Functions) rather than slow `>5m` stacks such as `AWS::RDS::DBInstance` with Enhanced Monitoring.

### C. Attempt Ledger, Early Abort & Fairness Caching

- **Both Python & Strands JS**: Every failed cycle appends a compact `(attempt/cycle, stage, normalized_summary)` entry to an **Attempt Ledger** passed into the fixing step (`PRIOR ATTEMPT LEDGER` in Python; `priorAttemptLedger` in JS `critiqueMessage`).
- **Early Abort**: A normalized failure signature `(stage, scrubbed_error)` compares consecutive post-fix outcomes. Two consecutive identical failure signatures abort retries immediately (`phase="early_abort"` in Python; `earlyAborted: true` in JS `evaluateCriticOutcome`) instead of spending another LLM fix cycle + live deployment.
- **Fairness Review Hash Cache (Python)**: [`_fairness_review_fingerprint()`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/workflow/runner.py) hashes `session.json`, `instruction.md`, `setup.cfn.yaml`, `answer.cfn.yaml`, and `test_05_check.py` via SHA-256. When a fix only touches `wrong_answer.cfn.yaml` or formatting, passing fairness reviews reuse the prior result at `$0`.

### D. Crash-Atomic Cross-Run Memory (`task_lessons.json`), Batch Resume & `voc-cancel-cred`

- **Python [`TaskLessonsMemory`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/agents/task_lessons.py)**: Atomically stores up to 15 deduplicated lessons (`NamedTemporaryFile` + `fsync` + `os.replace`) seeded with AWS Academy/Lambda/API Gateway/`wrong_answer` baselines plus `$0` deterministic extraction (`distill_lessons_from_failure()`) injected into future Generator and Fixer prompts.
- **Strands JS Batch Resume**: [`runQuestionBatchJob()`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/VoicePractice/question-generator.mjs) resumes `generate` loops from `i = checkpointForService.length` while isolating `generatedForService` to newly created drafts for `validateQuestionBatch`, eliminating duplicate slot regeneration and preventing `approved` baseline records from failing draft validation.
- **Single Canonical Page Reader (`read_aws_sources`) & URL Hints (Strands JS)**: Excluded `aws___read_documentation` from [`loadAwsKnowledgeMcpTools()`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/VoiceAgent/question-generator.mjs) and `aws_docs_fact_checker`, added redirected `resolvedUrl` entries to `sources`, and appended `. Valid URLs from this visit: ...` in `validateWriterEvidence()`.
- **AWS Academy `voc-cancel-cred`**: Added `"voc-cancel-cred"` detection alongside `ExpiredToken` / `InvalidClientTokenId` in both [`aws-game-rule-builder/workflow/preflight.py`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/workflow/preflight.py) and [`src/StatefulGrader/common/aws_credentials.py`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior/blob/main/src/StatefulGrader/common/aws_credentials.py).
- **Jaeger v2 (`v2.23.0`) Migration**: Replaced EOL `jaegertracing/all-in-one:latest` (`v1.76.0`), whose disabled `themes.enabled` UI still matched Chrome dark mode and painted white text on white backgrounds, with `jaegertracing/jaeger:latest` (`v2.23.0`).

### E. US$50.00 Hard Budget Stopping Rule Across Both Generators

Token limits (`max_tokens`, `maxTurnsPerNode`) do not bound total spend when multi-agent loops trigger expensive models across retries or large batch jobs. Both generators now enforce a default **US`$50.00` cumulative budget cap**:

```mermaid
flowchart TD
    START["Batch / Workflow Start (default maxCostUsd = $50.00)"] --> CHK1{"Cumulative USD >= $50.00?"}
    CHK1 -->|Yes| HALT["Raise CostLimitExceededError / BudgetExceededError"]
    CHK1 -->|No| LLM["Execute Model Call (measuredSend / tracker)"]
    LLM --> PRICE["Price Call (Live Pricing API / Static Fallback Rates)"]
    PRICE --> ADD["Accumulate Workflow / Generator USD"]
    ADD --> CHK2{"Mid-Task or Next-Iteration Gate >= $50.00?"}
    CHK2 -->|Yes| CLEAN["JS: Save Checkpoint & Abort Workers\nPython: Delete Partial CFN Stacks & Break"]
    CHK2 -->|No| NEXT["Continue Next Phase / Slot"]
```

- **Strands Python (`aws-game-rule-builder`)**: `--max-cost-usd` (default `50.0` or `MAX_COST_USD` env; `<= 0` disables) uses live AWS Price List rates merged cleanly with static fallback rates (`merge_fallback_rates`), checking **before every iteration, after Idea, before uncached Fairness Review, and before every Fixer retry**. When exceeded (`BudgetExceededError`), partial `aws-game-*` CloudFormation stacks and interrupted task files are cleaned up without corrupting `task_ideas_memory.json`.
- **Strands JS (`src/VoiceAgent` + `src/VoicePractice`)**: `--max-cost-usd=50` (default `50` or `QUESTION_MAX_COST_USD` env; `0` disables) tracks every `measuredSend` model call plus Nova Web Grounding (`$0.03`/request) and Web Answer tool costs (`$0.01`/call). `CostLimitExceededError` unwraps through Strands `Graph` failures, flushes completed questions to the checkpoint file cleanly, and stops concurrent `runQuestionBatchJob` workers immediately even when `continueOnError` is enabled.

---

## 4. Expected & Measured Effect

Below we separate **directly verified offline tests**, **live Strands JS post-fix trial telemetry**, and **expected Python rule-builder impact** (since a new multi-hour live Python run awaits refreshed AWS Academy Account B credentials):

1. **Directly Verified Offline Test Coverage (292 Offline Tests Passing)**:
   - **`aws-game-rule-builder` (`unit_tests`)**: **102 passed** (`0` failed), verifying per-call `latest_agent_invocation` metrics, `agent.messages` / `EventLoopMetrics` reset, `validate_task_local` + `validate_cfn_local(..., "wrong_answer.cfn.yaml")`, `TaskLessonsMemory` persistence/distillation, fairness SHA-256 cache hits, Attempt Ledger injection, `phase="early_abort"`, `voc-cancel-cred` expiry detection, and default `$50.00` `BudgetExceededError` cutoff.
   - **`aws-game-rule-sample` (`static_tests`)**: **9 passed** (`0` failed).
   - **`The-Legend-of-AWS-Warrior`**:
     - `src/StatefulGrader/tests` (`-k "not test_live_ws_integration"`): **32 passed** (`4` live AWS integration tests deselected), including `voc-cancel-cred` handling.
     - `src/VoiceAgent` (`npm test`): **22 passed** (`0` failed).
     - `tests/voice-practice` (`node --test`): **127 passed** (`0` failed), including per-step delta usage on looped Strands JS nodes, 2-cycle `earlyAborted` cutoff (`badCriticCalls === 2` on `maxAttempts: 3`), partial-slot `continueOnError` resume, default `$50.00` `CostLimitExceededError` checkpoint preservation, and `aws___read_documentation` exclusion + valid URL citation hints.
2. **Directly Measured Live Strands JS Post-Fix Validation (`us-east-1`, `--max-cost-usd=1`)**:
   - **Cost per completed question (`$0.117–$0.142` USD in 1 cycle)**: Four new draft questions (`vpc` `hybrid-connectivity-options` at `$0.1374` / `89,426` tokens, `lambda` `lambda-sqs-concurrency-orchestration` at `$0.1252` / `74,857` tokens, `dynamodb` `user-items-time-window-query` at `$0.1419` / `86,635` tokens, and `s3` `secure-external-file-sharing` at `$0.1174` / `74,786` tokens) passed in `cycles: 1`.
   - **Zero competing-reader failures after fix**: Before removing `aws___read_documentation`, 4/6 pre-fix Jaeger traces (`s3`, `ec2`, `iam`) failed `aws_docs_fact_checker` at the 8-turn limit (`$0.6971` model spend across 6 traces). After excluding `aws___read_documentation`, all **5/5** observed `aws_docs_fact_checker` invocations completed cleanly (`17.4s–60.6s`, `0` `aws___read_documentation` calls, `0` 8-turn writer failures), reducing 127-span `s3` trace retries to `2` self-corrected `strands_structured_output` schema adjustments.
3. **Expected Live Python Impact (Pending Next Timed Academy Session)**:
   - **Flat per-task prompt size & accurate dashboards**: Clearing `messages` + reading per-invocation/per-step deltas eliminates linear/quadratic context inflation across iterations and stops cumulative double-counting in `usage_trace.json`.
   - **Fewer `$16.50`/1M-output Fixer wakeups**: Generator self-checks (`validate_task_local`) catch missing `{{var}}` and broken `wrong_answer.cfn.yaml` templates inside Qwen3 Coder before triggering Kimi K3 Fixer, Fairness Reviewer caching saves redundant `$1.18` review calls, Idea turns drop to 1 structured call without `fs_tools`, and Early Abort caps zero-progress retry loops at cycle 2 instead of cycle 3+.
   - **Higher first-pass AWS deploy success rate**: Injecting cross-run `TaskLessonsMemory` rules (especially API Gateway `Integration` + `DependsOn`, inline Lambda `Handler: index.lambda_handler`, and fast `<90s` `BEGINNER` resources) addresses the exact failure modes behind the `$46.99` run's 2 failed tasks.

---

## 5. Related Repositories & References

| Repository / Document | Visibility | Role |
| --- | --- | --- |
| [`The-Legend-of-AWS-Warrior`](https://github.com/wongcyrus/The-Legend-of-AWS-Warrior) | Public | 3D Action RPG frontend, .NET 8 stateless grader, Python 3.14 Durable Stateful WebSocket Grader (`src/StatefulGrader`), Strands JS Voice Agent & Question Generator (`src/VoiceAgent`, `src/VoicePractice`), and AWS CDK deployment |
| [`aws-game-rule-builder`](https://github.com/wongcyrus/aws-game-rule-builder) | Public | Strands Python multi-agent workflow generating and dual-account verifying 12-file stateful CFN challenges with OTLP tracing, Price List costing, and `TaskLessonsMemory` |
| [`ADR: Strands Harness SDK vs. strands-harness`](https://github.com/wongcyrus/aws-game-rule-builder/blob/main/docs/ADR_STRANDS_HARNESS_VS_SDK.md) | Public | Architecture rationale for using `strands.Agent` + `ContextOffloader` directly in Python (and stripping 7 defaults in JS `createHarness`) |
| [`aws-game-rule-sample`](https://github.com/wongcyrus/aws-game-rule-sample) | Public | Self-contained 12-file sample challenge pack (`conftest.py`, `helper/aws_cfn_helper.py`, `static_tests/`, `tests/sample/`), bundled as `sources/sample.zip` by `The-Legend-of-AWS-Warrior` CDK |
| `aws-game-rule-private` *(private)* | Private | Live generated private assignment packs (`tests/game01/`), `task_ideas_memory.json`, `task_lessons.json`, and runtime reports uploaded to `GameSourceBucket` via `upload_game_source.py` |
