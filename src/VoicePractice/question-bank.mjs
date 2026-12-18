import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { activities } from "./activities.mjs";
import { questionKey, validateQuestion } from "./questions.mjs";

const services = new Set(activities.map(activity => activity.serviceId));

export function validateQuestionBatch(input, status) {
  if (!Array.isArray(input) || !input.length || input.length > 100) throw new Error("Supply 1-100 questions per batch");
  const ids = new Set();
  return input.map(value => {
    const question = validateQuestion(value);
    const key = questionKey(question.serviceId, question.id);
    if ((status && question.status !== status) || !services.has(question.serviceId) || ids.has(key.SK) ||
        !(value.expectedRevision === null || Number.isSafeInteger(value.expectedRevision) && value.expectedRevision >= 0))
      throw new Error("Each question needs a matching status, known service, unique ID and expectedRevision (null for new)");
    ids.add(key.SK);
    return { question, expectedRevision: value.expectedRevision };
  });
}

export const validateDrafts = input => validateQuestionBatch(input, "draft");

export function createQuestionAdmin(store, now = () => Math.floor(Date.now() / 1000)) {
  const writeQuestions = async (input, status) => {
    const questions = validateQuestionBatch(input, status);
    const writes = await Promise.all(questions.map(async ({ question, expectedRevision }) => {
      const key = questionKey(question.serviceId, question.id);
      const before = await store.get(key);
      if ((before?.revision ?? null) !== expectedRevision)
        throw new Error("Question revision changed; read the current item before editing");
      if (before && question.version <= before.version) throw new Error("Edited questions require a higher version");
      return { item: { ...key, ...question, revision: (before?.revision ?? -1) + 1, updatedAt: now(),
        ...(status === "approved" ? { approvedAt: now() } : {}) },
      previous: before?.revision };
    }));
    await store.atomic(writes);
    return writes.length;
  };
  return {
    importDrafts: input => writeQuestions(input, "draft"),
    publish: input => writeQuestions(input, "approved"),
    async exportQuestions(serviceId) {
      if (serviceId !== undefined && !services.has(serviceId)) throw new Error("Unknown service");
      const rows = await store.listQuestions(serviceId);
      return rows.map(row => {
        const question = validateQuestion(row);
        if (!Number.isSafeInteger(row.revision) || row.revision < 0) throw new Error("Invalid question revision");
        return { ...question, expectedRevision: row.revision };
      }).sort((a, b) => a.serviceId.localeCompare(b.serviceId) || a.id.localeCompare(b.id));
    },
    async setStatus(action, serviceId, id, revision) {
      if (!["approve", "retire"].includes(action) || !Number.isSafeInteger(revision) || revision < 0)
        throw new Error("Invalid review action or revision");
      const before = await store.get(questionKey(serviceId, id));
      const question = validateQuestion(before);
      if (!services.has(serviceId) || question.serviceId !== serviceId || question.id !== id ||
          before.revision !== revision || (action === "approve" && before.status !== "draft"))
        throw new Error("Question is not an unchanged reviewable draft");
      await store.atomic([{ item: { ...before, status: action === "approve" ? "approved" : "retired",
        revision: revision + 1, updatedAt: now(), ...(action === "approve" ? { approvedAt: now() } : {}) },
      previous: revision }]);
    },
  };
}

async function main(args) {
  const [action, target, id, revision] = args;
  if (["validate", "import", "publish"].includes(action) && args.length === 2) {
    const input = JSON.parse(readFileSync(target, "utf8"));
    const questions = validateQuestionBatch(input, action === "import" ? "draft" : action === "publish" ? "approved" : undefined);
    if (action === "validate") { console.log(`Validated ${questions.length} questions. Nothing published.`); return; }
    if (!process.env.VOICE_TABLE) throw new Error("VOICE_TABLE is required");
    const { awsDependencies } = await import("./aws.mjs");
    const admin = createQuestionAdmin(awsDependencies().store);
    if (action === "publish") {
      await admin.publish(input);
      console.log(`Published ${questions.length} questions. Available immediately; existing rewards are unchanged.`);
    } else {
      await admin.importDrafts(input);
      console.log(`Imported ${questions.length} drafts. Explicit approval is still required.`);
    }
    return;
  }
  if (action === "export" && [2, 3].includes(args.length)) {
    if (!process.env.VOICE_TABLE) throw new Error("VOICE_TABLE is required");
    const { awsDependencies } = await import("./aws.mjs");
    const questions = await createQuestionAdmin(awsDependencies().store).exportQuestions(id);
    writeFileSync(target, JSON.stringify(questions, null, 2) + "\n", { mode: 0o600, flag: "wx" });
    console.log(`Exported ${questions.length} questions. Contains private rubrics: do not upload to the public website.`);
    return;
  }
  if (["approve", "retire"].includes(action) && args.length === 4 && /^[0-9]+$/.test(revision)) {
    if (!process.env.VOICE_TABLE) throw new Error("VOICE_TABLE is required");
    const { awsDependencies } = await import("./aws.mjs");
    await createQuestionAdmin(awsDependencies().store).setStatus(action, target, id, Number(revision));
    console.log(`Question ${action === "approve" ? "approved" : "retired"}. Existing grades and rewards were not changed.`);
    return;
  }
  if (["generate", "refresh"].includes(action) && target && id) {
    const flags = args.slice(3);
    const serviceList = id === "all"
      ? [...services]
      : id === "core"
        ? ["s3", "ec2", "iam", "vpc", "lambda", "dynamodb"]
        : id.split(",").map(s => s.trim()).filter(Boolean);
    const countFlag = flags.find(f => f.startsWith("--count="));
    const countPerService = countFlag ? Number(countFlag.split("=")[1]) : 2;
    const concurrencyFlag = flags.find(f => f.startsWith("--concurrency="));
    const concurrency = concurrencyFlag ? Number(concurrencyFlag.split("=")[1]) : 1;
    const continueOnError = flags.includes("--continue-on-error") || id === "all";
    const traceJsonFlag = flags.find(f => f.startsWith("--trace-json="));
    const traceFile = traceJsonFlag ? traceJsonFlag.slice("--trace-json=".length) : null;
    const otel = flags.includes("--otel");
    const traceConsole = flags.includes("--trace-console");
    const force = flags.includes("--force");
    if (flags.includes("--publish")) throw new Error("Generation produces drafts only. Review the file, then import drafts and approve questions explicitly.");
    const store = process.env.VOICE_TABLE ? (await import("./aws.mjs")).awsDependencies().store : null;
    const { createQuestionGenerator, runQuestionBatchJob } = await import("./question-generator.mjs");
    const { parseGeneratorFlags } = await import("../VoiceAgent/question-generator-config.mjs");
    const generator = createQuestionGenerator({
      ...parseGeneratorFlags(flags),
      otel,
      traceConsole,
      onTraceEvent: concurrency === 1
        ? event => {
            if (event.type === "beforeNodeCallEvent") {
              console.log(`  [Strands Graph] ▶ Node started: ${event.nodeId}`);
            } else if (event.type === "nodeResultEvent") {
              console.log(`  [Strands Graph] ✔ Node finished: ${event.nodeId} (${event.result?.status}, ${event.result?.duration ?? 0}ms)`);
            } else if (event.type === "multiAgentHandoffEvent") {
              console.log(`  [Strands Graph] ──► Handoff: ${event.source} -> ${(event.targets ?? []).join(", ")}`);
            }
          }
        : null,
    });
    const summary = await runQuestionBatchJob({
      mode: action,
      services: serviceList,
      countPerService,
      concurrency,
      continueOnError,
      status: "draft",
      checkpointFile: target,
      traceFile,
      force,
      publish: false,
      store,
      generator,
      onServiceComplete: ({ serviceId, questions, completedCount, skippedCount, totalCount }) => {
        console.log(`[${action}] (${(completedCount ?? 0) + (skippedCount ?? 0)}/${totalCount ?? serviceList.length}) Completed ${serviceId}: ${questions.length} draft question(s) saved to ${target}. Human factual and language review is required.`);
      },
      onServiceError: ({ serviceId, error }) => {
        console.warn(`[${action}] ⚠ Failed ${serviceId}: ${error.message}`);
      },
    });
    if (traceFile && summary.traces.length) {
      console.log(`Saved Strands Graph & Runtime Trace JSON to ${traceFile}`);
    }
    const { inputTokens = 0, cacheReadInputTokens = 0, cacheWriteInputTokens = 0, outputTokens = 0, totalTokens = 0 } = summary.usage ?? {};
    const cacheText = (cacheReadInputTokens > 0 || cacheWriteInputTokens > 0)
      ? ` (cache: ${cacheReadInputTokens.toLocaleString()} read, ${cacheWriteInputTokens.toLocaleString()} write)`
      : "";
    const costText = Number.isFinite(summary.estimatedCostUsd)
      ? ` Estimated cost: $${summary.estimatedCostUsd.toFixed(4)} USD.`
      : "";
    console.log(
      `Finished ${action}: ${summary.completedServices.length} service(s) processed, ${summary.skippedServices.length} skipped from checkpoint, ${summary.failedServices.length} failed. Nothing published. Reported tokens: ${inputTokens.toLocaleString()} in${cacheText} + ${outputTokens.toLocaleString()} out = ${totalTokens.toLocaleString()} total.${costText} Failed responses may have unreported usage; Web Answer and Gateway charges are separate.`
    );
    return;
  }
  throw new Error("Usage: node question-bank.mjs validate|publish|import FILE\n       node question-bank.mjs export FILE [SERVICE]\n       node question-bank.mjs approve|retire SERVICE QUESTION EXPECTED_REVISION\n       node question-bank.mjs generate|refresh FILE SERVICE[,SERVICE...] [--count=2] [--no-publish] [--model-profile=ergo|chinese|nova] [--miner-model=ID] [--fact-checker-model=ID] [--localizer-model=ID] [--critic-model=ID] [--grader-model=ID] [--grounding-model=ID] [--evidence-source=knowledge|web-answer] [--web-answer-url=URL] [--max-cost-usd=50] [--allow-static-pricing] [--force] [--trace-json=FILE] [--otel] [--trace-console]");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
}
