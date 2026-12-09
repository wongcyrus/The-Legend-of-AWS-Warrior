const novaModel = "us.amazon.nova-2-lite-v1:0";
export const generatorModelRoles = ["miner", "factChecker", "localizer", "critic", "grader", "grounding"];
export const chineseGeneratorModels = {
  miner: novaModel,
  factChecker: "zai.glm-5",
  localizer: "qwen.qwen3-next-80b-a3b",
  critic: "deepseek.v3.2",
  grader: novaModel,
  grounding: novaModel,
};
const envNames = {
  miner: "QUESTION_MINER_MODEL_ID",
  factChecker: "QUESTION_FACT_CHECKER_MODEL_ID",
  localizer: "QUESTION_LOCALIZER_MODEL_ID",
  critic: "QUESTION_CRITIC_MODEL_ID",
  grader: "QUESTION_GRADER_MODEL_ID",
  grounding: "QUESTION_GROUNDING_MODEL_ID",
};

export function resolveGeneratorModels({ modelId, models = {}, modelProfile, env = process.env } = {}) {
  if (modelProfile !== undefined && !["nova", "chinese"].includes(modelProfile)) {
    throw new Error("modelProfile must be nova or chinese");
  }
  if (Object.keys(models).some(role => !generatorModelRoles.includes(role))) {
    throw new Error("Unknown question generator model role");
  }
  const fallback = modelId ?? env.QUESTION_MODEL_ID ?? env.VOICE_MODEL_ID ?? novaModel;
  const profile = (modelProfile ?? "chinese") === "chinese" ? chineseGeneratorModels : {};
  const sharedOverride = modelProfile === undefined ? modelId ?? env.QUESTION_MODEL_ID : undefined;
  const resolved = Object.fromEntries(generatorModelRoles.map(role => [
    role, models[role] ?? env[envNames[role]] ?? (role === "grounding" ? undefined : sharedOverride) ??
      profile[role] ?? (role === "grounding" ? novaModel : fallback),
  ]));
  if (Object.values(resolved).some(id => typeof id !== "string" || !id.trim() || /\s/.test(id))) {
    throw new Error("Question generator model IDs must be non-empty and contain no whitespace");
  }
  if (!/^(?:(?:us|eu|apac|global)\.)?amazon\.nova/.test(resolved.grounding)) {
    throw new Error("Nova web grounding requires an Amazon Nova model, independent of generator models");
  }
  return resolved;
}

export const DEFAULT_MAX_COST_USD = 50;
export const NOVA_GROUNDING_COST_USD = 0.03;
export const WEB_ANSWER_TOOL_COST_USD = 0.01;

const modelPricingPerMillion = [
  { match: "nova-2-lite", input: 0.33, output: 2.75 },
  { match: "glm-5", input: 1.0, output: 3.2 },
  { match: "qwen3-next-80b", input: 0.15, output: 1.2 },
  { match: "qwen3-coder-next", input: 0.5, output: 1.2 },
  { match: "deepseek.v3.2", input: 0.62, output: 1.85 },
  { match: "kimi-k3", input: 3.3, output: 16.5 },
];

export function resolveModelRatesPerMillion(modelId = "") {
  const lower = String(modelId).toLowerCase();
  return modelPricingPerMillion.find(item => lower.includes(item.match)) ?? { input: 0.33, output: 2.75 };
}

export function estimateModelInvocationCostUsd(record) {
  if (!record?.usage) return 0;
  const rates = resolveModelRatesPerMillion(record.modelId);
  const input = Number(record.usage.inputTokens ?? 0);
  const output = Number(record.usage.outputTokens ?? 0);
  const baseUsd = ((input * rates.input) + (output * rates.output)) / 1_000_000;
  const groundingUsd = record.role === "grounding" ? NOVA_GROUNDING_COST_USD : 0;
  return baseUsd + groundingUsd;
}

export function estimateToolCostUsd(record) {
  if (!record || record.status !== "success") return 0;
  return record.name === "aws_web_answer" ? WEB_ANSWER_TOOL_COST_USD : 0;
}

export function resolveDefaultMaxCostUsd(env = process.env) {
  const raw = env?.QUESTION_MAX_COST_USD;
  if (raw === undefined || String(raw).trim() === "") return DEFAULT_MAX_COST_USD;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error("QUESTION_MAX_COST_USD must be a non-negative number");
  }
  return parsed;
}

export function parseGeneratorFlags(flags) {
  const values = {};
  const models = {};
  const roles = {
    "miner-model": "miner", "fact-checker-model": "factChecker", "localizer-model": "localizer",
    "critic-model": "critic", "grader-model": "grader", "grounding-model": "grounding",
  };
  const options = {
    model: "modelId", "model-profile": "modelProfile", "web-answer-url": "webAnswerUrl",
    "evidence-source": "evidenceSource", "max-cost-usd": "maxCostUsd",
  };
  for (const flag of flags) {
    const match = /^--([^=]+)=(.*)$/.exec(flag);
    if (!match || !(match[1] in roles || match[1] in options)) continue;
    if (!match[2].trim()) throw new Error(`--${match[1]} requires a value`);
    if (match[1] in roles) models[roles[match[1]]] = match[2];
    else if (match[1] === "max-cost-usd") {
      const parsed = Number(match[2]);
      if (!Number.isFinite(parsed) || parsed < 0) throw new Error("--max-cost-usd must be a non-negative number");
      values.maxCostUsd = parsed;
    } else values[options[match[1]]] = match[2];
  }
  return { ...values, models };
}
