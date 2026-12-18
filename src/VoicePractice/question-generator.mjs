import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { activities } from "./activities.mjs";
import { gradeAnswer, validateQuestion } from "./questions.mjs";
import { createQuestionAdmin, validateQuestionBatch } from "./question-bank.mjs";
import {
  CostLimitExceededError,
  classifyFailureStage,
  createNovaWebSearchTool,
  createQuestionGenerator as createAgentQuestionGenerator,
  enableStrandsTelemetry,
  extractGraphTopology,
  extractNovaGroundingResult,
  findDuplicateOrOverlappingQuestion,
  loadAwsKnowledgeMcpTools,
  parseJsonFromText,
  summarizeExistingQuestion,
} from "../VoiceAgent/question-generator.mjs";
import { resolveDefaultMaxCostUsd } from "../VoiceAgent/question-generator-config.mjs";

export {
  CostLimitExceededError,
  classifyFailureStage,
  createNovaWebSearchTool,
  enableStrandsTelemetry,
  extractGraphTopology,
  extractNovaGroundingResult,
  findDuplicateOrOverlappingQuestion,
  loadAwsKnowledgeMcpTools,
  parseJsonFromText,
  summarizeExistingQuestion,
};

const baselineQuestionsPath = new URL("./questions.json", import.meta.url);
const baselineQuestions = existsSync(baselineQuestionsPath)
  ? JSON.parse(readFileSync(baselineQuestionsPath, "utf8"))
  : [];

const serviceCatalog = new Map();
for (const activity of activities) {
  if (!serviceCatalog.has(activity.serviceId) || activity.round === 1) {
    serviceCatalog.set(activity.serviceId, {
      serviceId: activity.serviceId,
      label: activity.label,
      passage: activity.readingTexts["en-US"],
    });
  }
}

export function createQuestionGenerator(options = {}) {
  return createAgentQuestionGenerator({
    validateQuestion,
    gradeAnswer,
    ...options,
  });
}

function loadCheckpointFile(filePath) {
  if (!filePath || !existsSync(filePath)) return [];
  const raw = JSON.parse(readFileSync(filePath, "utf8"));
  if (!Array.isArray(raw)) throw new Error("Checkpoint file must contain a JSON array of questions");
  return raw;
}

function saveCheckpointFile(filePath, questions) {
  if (!filePath) return;
  writeFileSync(filePath, JSON.stringify(questions, null, 2) + "\n", { mode: 0o600 });
}

function loadTraceFile(filePath) {
  if (!filePath || !existsSync(filePath)) return [];
  const raw = JSON.parse(readFileSync(filePath, "utf8"));
  if (!Array.isArray(raw)) {
    throw new Error(`Trace file "${filePath}" must contain a JSON array of traces`);
  }
  return raw;
}

export async function runQuestionBatchJob({
  mode = "generate",
  services = [],
  countPerService = 2,
  concurrency = 1,
  continueOnError = false,
  status = "draft",
  checkpointFile = null,
  traceFile = null,
  force = false,
  publish = false,
  includeBaselineQuestions = true,
  store = null,
  generator = createQuestionGenerator(),
  maxCostUsd = generator?.getMaxCostUsd?.() ?? resolveDefaultMaxCostUsd(),
  onServiceComplete = null,
  onServiceError = null,
} = {}) {
  if (!["generate", "refresh"].includes(mode)) throw new Error("mode must be generate or refresh");
  if (!Array.isArray(services) || !services.length) throw new Error("Specify at least one serviceId");
  for (const serviceId of services) {
    if (!serviceCatalog.has(serviceId)) throw new Error(`Unknown service: ${serviceId}`);
  }
  const boundedMaxCostUsd = Number(maxCostUsd);
  if (!Number.isFinite(boundedMaxCostUsd) || boundedMaxCostUsd < 0) {
    throw new Error("maxCostUsd must be a non-negative number");
  }
  const admin = store ? createQuestionAdmin(store) : null;
  const recordOffset = generator.getInvocationRecords?.().length ?? 0;
  if (publish && !admin) throw new Error("store is required when publish is enabled");

  const checkpoint = loadCheckpointFile(checkpointFile);
  const byKey = new Map(checkpoint.map(item => [`${item.serviceId}:${item.id}`, item]));
  const existingTraces = loadTraceFile(traceFile);
  const tracesByKey = new Map();
  const attemptTraces = [];
  for (const trace of existingTraces) {
    if (trace.status === "FAILED") {
      attemptTraces.push(trace);
      continue;
    }
    const key = `${trace.serviceId}:${trace.slotIndex ?? 1}`;
    if (tracesByKey.has(key)) attemptTraces.push(tracesByKey.get(key));
    tracesByKey.set(key, trace);
  }
  const summary = {
    completedServices: [],
    skippedServices: [],
    failedServices: [],
    publishedCount: 0,
    questions: [],
    traces: [...tracesByKey.values()],
    usage: { inputTokens: 0, cacheReadInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: 0, totalTokens: 0 },
    estimatedCostUsd: 0,
    attemptTraces,
  };
  const flushTraceFile = () => {
    if (!traceFile) return;
    const allTraces = [...summary.traces, ...summary.attemptTraces];
    if (allTraces.length) {
      writeFileSync(traceFile, JSON.stringify(allTraces, null, 2) + "\n", { mode: 0o600 });
    }
  };
  const recordCompletedTrace = (serviceId, slotIndex, trace) => {
    if (!trace) return;
    const key = `${serviceId}:${slotIndex}`;
    if (tracesByKey.has(key)) {
      summary.attemptTraces.push(tracesByKey.get(key));
    }
    tracesByKey.set(key, trace);
    summary.traces = [...tracesByKey.values()];
    summary.usage.inputTokens += trace.usage?.inputTokens ?? 0;
    summary.usage.cacheReadInputTokens += trace.usage?.cacheReadInputTokens ?? 0;
    summary.usage.cacheWriteInputTokens += trace.usage?.cacheWriteInputTokens ?? 0;
    summary.usage.outputTokens += trace.usage?.outputTokens ?? 0;
    summary.usage.totalTokens += trace.usage?.totalTokens ?? 0;
    summary.estimatedCostUsd = Number((summary.estimatedCostUsd + (trace.estimatedCostUsd ?? 0)).toFixed(6));
    flushTraceFile();
  };

  const currentSpentUsd = () => {
    const genSpent = typeof generator?.getSpentCostUsd === "function" ? generator.getSpentCostUsd() : 0;
    return Math.max(summary.estimatedCostUsd, genSpent);
  };
  const checkBatchBudget = serviceId => {
    const spent = currentSpentUsd();
    if (boundedMaxCostUsd > 0 && spent >= boundedMaxCostUsd) {
      throw new CostLimitExceededError(
        `Batch cost limit reached before ${serviceId}: estimated spend $${spent.toFixed(4)} USD >= max budget $${boundedMaxCostUsd.toFixed(2)} USD`
      );
    }
  };

  const processOneService = async serviceId => {
    const meta = serviceCatalog.get(serviceId);
    const checkpointForService = [...byKey.values()].filter(q => q.serviceId === serviceId);
    if (!force && checkpointForService.length >= (mode === "generate" ? countPerService : 1)) {
      summary.skippedServices.push(serviceId);
      return;
    }

    const baselineForService = includeBaselineQuestions
      ? baselineQuestions.filter(q => q.serviceId === serviceId)
      : [];
    const existingDbQuestions = admin ? await admin.exportQuestions(serviceId) : [];
    const existingQuestionsById = new Map();
    for (const q of [...baselineForService, ...existingDbQuestions, ...checkpointForService]) {
      if (q?.id) existingQuestionsById.set(q.id, q);
    }
    const existingIds = new Set(existingQuestionsById.keys());
    const generatedForService = [];

    if (mode === "refresh") {
      const targets = existingDbQuestions.length
        ? existingDbQuestions
        : checkpointForService.length
          ? checkpointForService
          : baselineForService;
      if (!targets.length) {
        throw new Error(`No existing questions found to refresh for service ${serviceId}`);
      }
      for (let i = 0; i < targets.length; i++) {
        checkBatchBudget(serviceId);
        const existingQuestion = targets[i];
        const avoidQuestions = [...existingQuestionsById.values()].filter(q => q.id !== existingQuestion.id);
        const { question, trace } = await generator.generateOrRefreshQuestion({
          serviceId,
          label: meta.label,
          passage: meta.passage,
          existingQuestion,
          avoidIds: [...existingIds].filter(id => id !== existingQuestion.id),
          avoidQuestions,
          slotIndex: i + 1,
          status,
        });
        existingQuestionsById.set(question.id, question);
        generatedForService.push(question);
        recordCompletedTrace(serviceId, i + 1, trace);
        byKey.set(`${serviceId}:${question.id}`, question);
      }
    } else {
      for (let i = checkpointForService.length; i < countPerService; i++) {
        checkBatchBudget(serviceId);
        const avoidQuestions = [...existingQuestionsById.values()];
        const { question, trace } = await generator.generateOrRefreshQuestion({
          serviceId,
          label: meta.label,
          passage: meta.passage,
          existingQuestion: null,
          avoidIds: [...existingIds],
          avoidQuestions,
          slotIndex: i + 1,
          status,
        });
        existingIds.add(question.id);
        existingQuestionsById.set(question.id, question);
        generatedForService.push(question);
        recordCompletedTrace(serviceId, i + 1, trace);
        byKey.set(`${serviceId}:${question.id}`, question);
      }
    }

    if (generatedForService.length) {
      validateQuestionBatch(generatedForService, status);
    }
    const allSaved = [...byKey.values()];
    saveCheckpointFile(checkpointFile, allSaved);
    flushTraceFile();

    if (publish && admin) {
      if (status === "approved") {
        summary.publishedCount += await admin.publish(generatedForService);
      } else {
        summary.publishedCount += await admin.importDrafts(generatedForService);
      }
    }
    summary.completedServices.push(serviceId);
    if (typeof onServiceComplete === "function") {
      await onServiceComplete({
        serviceId,
        questions: generatedForService,
        completedCount: summary.completedServices.length,
        skippedCount: summary.skippedServices.length,
        totalCount: services.length,
      });
    }
  };

  const boundedConcurrency = Math.min(12, Math.max(1, Math.trunc(Number(concurrency) || 1)));
  let nextIdx = 0;
  let fatalError = null;
  const runWorker = async () => {
    while (nextIdx < services.length && !fatalError) {
      const serviceId = services[nextIdx++];
      try {
        await processOneService(serviceId);
      } catch (error) {
        if (error.trace) {
          summary.attemptTraces.push(error.trace);
          flushTraceFile();
        }
        if (error?.code === "COST_LIMIT_EXCEEDED" || error instanceof CostLimitExceededError) {
          saveCheckpointFile(checkpointFile, [...byKey.values()]);
          fatalError ??= error;
          return;
        }
        if (!continueOnError) {
          fatalError ??= error;
          return;
        }
        try {
          await processOneService(serviceId);
        } catch (retryError) {
          if (retryError.trace) {
            summary.attemptTraces.push(retryError.trace);
            flushTraceFile();
          }
          summary.failedServices.push({ serviceId, error: retryError.message });
          if (typeof onServiceError === "function") {
            await onServiceError({ serviceId, error: retryError });
          }
        }
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(boundedConcurrency, services.length) }, () => runWorker())
  );

  summary.questions = [...byKey.values()];
  if (typeof generator?.getSpentCostUsd === "function") {
    summary.estimatedCostUsd = Number(Math.max(summary.estimatedCostUsd, generator.getSpentCostUsd()).toFixed(6));
  }
  if (generator.getInvocationRecords) {
    summary.modelInvocations = generator.getInvocationRecords().slice(recordOffset);
    summary.usage = summary.modelInvocations.reduce((total, record) => ({
      inputTokens: total.inputTokens + (record.usage?.inputTokens ?? 0),
      cacheReadInputTokens: total.cacheReadInputTokens + (record.usage?.cacheReadInputTokens ?? 0),
      cacheWriteInputTokens: total.cacheWriteInputTokens + (record.usage?.cacheWriteInputTokens ?? 0),
      outputTokens: total.outputTokens + (record.usage?.outputTokens ?? 0),
      totalTokens: total.totalTokens + (record.usage?.totalTokens ?? 0),
    }), { inputTokens: 0, cacheReadInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: 0, totalTokens: 0 });
  }
  if (traceFile) writeFileSync(traceFile, JSON.stringify([...summary.traces, ...summary.attemptTraces], null, 2) + "\n", { mode: 0o600 });
  if (fatalError) {
    fatalError.batchSummary = summary;
    throw fatalError;
  }
  return summary;
}
