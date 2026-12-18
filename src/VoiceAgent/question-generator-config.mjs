import { fromNodeProviderChain } from "@aws-sdk/credential-providers";
import { Sha256 } from "@aws-crypto/sha256-js";
import { SignatureV4 } from "@smithy/signature-v4";

const novaModel = "us.amazon.nova-2-lite-v1:0";
const ergoModel = "global.amazon.ergo-1.0";
export const DEFAULT_MODEL_PROFILE = "ergo";
export const generatorModelRoles = ["miner", "factChecker", "localizer", "critic", "grader", "grounding"];
export const ergoGeneratorModels = {
  miner: novaModel,
  factChecker: ergoModel,
  localizer: "qwen.qwen3-next-80b-a3b",
  critic: ergoModel,
  grader: novaModel,
  grounding: novaModel,
};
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

export function isErgoModel(modelId = "") {
  return /amazon\.ergo/i.test(String(modelId ?? ""));
}

export function modelSupportsTemperature(modelId = "") {
  return !/amazon\.ergo|kimi-k3|deepseek\.r1/i.test(String(modelId ?? ""));
}

export function resolveGeneratorModels({ modelId, models = {}, modelProfile, env = process.env } = {}) {
  if (modelProfile !== undefined && !["ergo", "nova", "chinese"].includes(modelProfile)) {
    throw new Error("modelProfile must be ergo, chinese, or nova");
  }
  if (Object.keys(models).some(role => !generatorModelRoles.includes(role))) {
    throw new Error("Unknown question generator model role");
  }
  const fallback = modelId ?? env.QUESTION_MODEL_ID ?? env.VOICE_MODEL_ID ?? novaModel;
  const activeProfile = modelProfile ?? DEFAULT_MODEL_PROFILE;
  const profile = activeProfile === "ergo"
    ? ergoGeneratorModels
    : activeProfile === "chinese"
      ? chineseGeneratorModels
      : {};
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

const PRICING_API_HOST = "api.pricing.us-east-1.amazonaws.com";
const PRICING_API_REGION = "us-east-1";

export const pricingModelPatterns = [
  { match: "ergo-1.0", pricingModel: "Amazon Ergo 1.0" },
  { match: "nova-2-lite", pricingModel: "Nova 2.0 Lite" },
  { match: "nova-2-pro", pricingModel: "Nova 2.0 Pro" },
  { match: "qwen3-next-80b", pricingModel: "Qwen3 Next 80B A3B" },
  { match: "qwen3-coder-next", pricingModel: "Qwen3 Coder Next" },
  { match: "glm-5", pricingModel: "GLM 5" },
  { match: "deepseek.v3.2", pricingModel: "DeepSeek v3.2" },
  { match: "kimi-k3", pricingModel: "Kimi K3" },
  { match: "kimi-k2.5", pricingModel: "Kimi K2.5" },
];

const staticModelPricingPerMillion = [
  { match: "global.amazon.ergo-1.0", tier: "global", input: 1.0, cachedInput: 0.03, cacheWriteInput: 1.25, output: 3.0 },
  { match: "ergo-1.0", tier: "regional", input: 1.1, cachedInput: 0.033, cacheWriteInput: 1.375, output: 3.3 },
  { match: "global.amazon.nova-2-lite", tier: "global", input: 0.3, cachedInput: 0.075, cacheWriteInput: 0.0, output: 2.5 },
  { match: "nova-2-lite", tier: "regional", input: 0.33, cachedInput: 0.0825, cacheWriteInput: 0.0, output: 2.75 },
  { match: "glm-5", tier: "regional", input: 1.2, output: 3.2 },
  { match: "qwen3-next-80b", tier: "regional", input: 0.14, output: 1.2 },
  { match: "qwen3-coder-next", tier: "regional", input: 0.5, output: 1.2 },
  { match: "deepseek.v3.2", tier: "regional", input: 0.62, output: 1.85 },
  { match: "global.moonshotai.kimi-k3", tier: "global", input: 3.0, cachedInput: 0.3, cacheWriteInput: 3.75, output: 15.0 },
  { match: "kimi-k3", tier: "regional", input: 3.3, cachedInput: 0.33, cacheWriteInput: 4.125, output: 16.5 },
  { match: "kimi-k2.5", tier: "regional", input: 0.6, output: 2.5 },
];

const livePriceCache = new Map();

export function clearLivePricingCache() {
  livePriceCache.clear();
}

export function isGlobalProfileModelId(modelId = "") {
  return /^global\./i.test(String(modelId ?? "").trim());
}

export function resolvePricingModelAttribute(modelId = "") {
  const lower = String(modelId ?? "").trim().toLowerCase();
  const hit = pricingModelPatterns.find(item => lower.includes(item.match));
  if (!hit) {
    throw new Error(`No AWS Price List model mapping configured for Bedrock model "${modelId}". Add it to pricingModelPatterns or pass an explicit priceTable.`);
  }
  return hit.pricingModel;
}

function validateRateObject(modelId, rate) {
  if (!rate || typeof rate !== "object" || !Number.isFinite(rate.input) || rate.input < 0 ||
      !Number.isFinite(rate.output) || rate.output < 0) {
    throw new Error(`Invalid or incomplete pricing rates for Bedrock model "${modelId}": both finite non-negative input and output rates are required`);
  }
  return rate;
}

export function resolveStaticModelRatesPerMillion(modelId = "") {
  const normalized = String(modelId ?? "").trim();
  if (!normalized) throw new Error("Bedrock modelId is required for pricing resolution");
  const lower = normalized.toLowerCase();
  const wantTier = isGlobalProfileModelId(normalized) ? "global" : "regional";
  const found = staticModelPricingPerMillion.find(item => item.tier === wantTier && lower.includes(item.match));
  if (!found) {
    throw new Error(`No ${wantTier} static pricing entry configured for Bedrock model "${normalized}"`);
  }
  return { ...found, source: "static" };
}

export function resolveModelRatesPerMillion(modelId = "", priceTable = null) {
  const normalized = String(modelId ?? "").trim();
  if (!normalized) throw new Error("Bedrock modelId is required for pricing resolution");
  if (priceTable) {
    const entry = priceTable instanceof Map ? priceTable.get(normalized) : priceTable[normalized];
    if (!entry) {
      throw new Error(`No pricing entry found in priceTable for Bedrock model "${normalized}"`);
    }
    return validateRateObject(normalized, entry);
  }
  return resolveStaticModelRatesPerMillion(normalized);
}

const EXCLUDED_SKU_PATTERN = /\b(?:batch|flex|priority|provisioned|custom[- ]model|customization|training|storage|rft|grounding|guardrail|evaluation|rerank)\b/i;

function extractOnDemandTokenPricePerMillion(productJson) {
  const onDemand = productJson?.terms?.OnDemand;
  if (!onDemand || typeof onDemand !== "object") return null;
  for (const term of Object.values(onDemand)) {
    for (const dim of Object.values(term?.priceDimensions ?? {})) {
      const unit = String(dim?.unit ?? "").trim().toLowerCase();
      const usdRaw = dim?.pricePerUnit?.USD;
      if (usdRaw === undefined || usdRaw === null || usdRaw === "") continue;
      const usd = Number(usdRaw);
      if (!Number.isFinite(usd) || usd < 0) continue;
      if (unit.includes("1k") && unit.includes("token")) return Number((usd * 1000).toFixed(6));
      if (unit.includes("1m") && unit.includes("token")) return Number(usd.toFixed(6));
    }
  }
  return null;
}

export function parseBedrockPricingProducts(modelId, priceListItems = []) {
  const normalized = String(modelId ?? "").trim();
  if (!normalized) throw new Error("Bedrock modelId is required to parse pricing products");
  const wantGlobal = isGlobalProfileModelId(normalized);
  const buckets = {};
  for (const rawItem of priceListItems) {
    const item = typeof rawItem === "string" ? JSON.parse(rawItem) : rawItem;
    const attrs = item?.product?.attributes ?? {};
    const usagetype = String(attrs.usagetype ?? "");
    const inferenceType = String(attrs.inferenceType ?? "");
    const feature = String(attrs.feature ?? "");
    const descriptor = `${usagetype} ${inferenceType} ${feature}`;
    if (EXCLUDED_SKU_PATTERN.test(descriptor)) continue;

    const skuIsGlobal = /(?:^|[-_\s])global(?:$|[-_\s])|cross-region-global/i.test(`${usagetype} ${inferenceType}`);
    if (skuIsGlobal !== wantGlobal) continue;

    const pricePer1M = extractOnDemandTokenPricePerMillion(item);
    if (pricePer1M === null) continue;

    const lowerDesc = `${usagetype} ${inferenceType}`.toLowerCase();
    const isCache = lowerDesc.includes("cache");
    if (isCache && (lowerDesc.includes("read") || lowerDesc.includes("hit"))) {
      if (buckets.cachedInput === undefined) buckets.cachedInput = pricePer1M;
    } else if (isCache && lowerDesc.includes("write")) {
      const is1h = /(?:^|[-_\s])1h(?:$|[-_\s])/i.test(lowerDesc);
      if (buckets.cacheWriteInput === undefined || (!is1h && buckets._cacheWriteIs1h)) {
        buckets.cacheWriteInput = pricePer1M;
        buckets._cacheWriteIs1h = is1h;
      }
    } else if (!isCache && lowerDesc.includes("cached")) {
      if (buckets.cachedInput === undefined) buckets.cachedInput = pricePer1M;
    } else if (!isCache && lowerDesc.includes("input")) {
      if (buckets.input === undefined) buckets.input = pricePer1M;
    } else if (!isCache && lowerDesc.includes("output")) {
      if (buckets.output === undefined) buckets.output = pricePer1M;
    }
  }
  const tierLabel = wantGlobal ? "global" : "regional";
  if (!Number.isFinite(buckets.input) || !Number.isFinite(buckets.output)) {
    throw new Error(
      `AWS Price List API returned incomplete ${tierLabel} on-demand pricing for "${normalized}" ` +
      `(input=${buckets.input ?? "missing"}, output=${buckets.output ?? "missing"}). Refusing cross-tier or silent fallback.`
    );
  }
  return {
    modelId: normalized,
    tier: tierLabel,
    input: buckets.input,
    output: buckets.output,
    ...(buckets.cachedInput !== undefined ? { cachedInput: buckets.cachedInput } : {}),
    ...(buckets.cacheWriteInput !== undefined ? { cacheWriteInput: buckets.cacheWriteInput } : {}),
    source: "aws-pricing-api",
  };
}

async function fetchBedrockPriceListProducts({
  pricingModel,
  region = "us-east-1",
  credentials = fromNodeProviderChain(),
  fetchImpl = globalThis.fetch,
  timeoutMs = 15000,
}) {
  const signer = new SignatureV4({
    service: "pricing",
    region: PRICING_API_REGION,
    credentials,
    sha256: Sha256,
  });
  const items = [];
  let nextToken;
  for (let page = 0; page < 10; page++) {
    const body = JSON.stringify({
      ServiceCode: "AmazonBedrock",
      Filters: [
        { Type: "TERM_MATCH", Field: "model", Value: pricingModel },
        { Type: "TERM_MATCH", Field: "regionCode", Value: region },
      ],
      MaxResults: 100,
      ...(nextToken ? { NextToken: nextToken } : {}),
    });
    const signed = await signer.sign({
      method: "POST",
      protocol: "https:",
      hostname: PRICING_API_HOST,
      path: "/",
      headers: {
        host: PRICING_API_HOST,
        "content-type": "application/x-amz-json-1.1",
        "x-amz-target": "AWSPriceListService.GetProducts",
      },
      body,
    });
    const response = await fetchImpl(`https://${PRICING_API_HOST}/`, {
      method: "POST",
      headers: signed.headers,
      body,
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      throw new Error(`AWS Price List API HTTP ${response.status} for model "${pricingModel}": ${errBody.slice(0, 240)}`);
    }
    const payload = await response.json();
    if (Array.isArray(payload?.PriceList)) items.push(...payload.PriceList);
    nextToken = payload?.NextToken;
    if (!nextToken) break;
  }
  return items;
}

export async function loadBedrockPriceTable(modelIds = [], {
  region = process.env.AWS_REGION ?? "us-east-1",
  allowStaticPricing = false,
  credentials,
  fetch: fetchImpl = globalThis.fetch,
  productFetcher = null,
  timeoutMs = 15000,
} = {}) {
  const uniqueIds = [...new Set(modelIds.map(id => String(id ?? "").trim()).filter(Boolean))];
  if (!uniqueIds.length) throw new Error("At least one Bedrock modelId is required to load pricing");
  const table = {};
  if (allowStaticPricing) {
    for (const id of uniqueIds) {
      table[id] = resolveStaticModelRatesPerMillion(id);
    }
    return table;
  }
  const fetchProducts = productFetcher ?? (({ pricingModel }) => fetchBedrockPriceListProducts({
    pricingModel, region, credentials, fetchImpl, timeoutMs,
  }));
  const productsByPricingModel = new Map();
  for (const id of uniqueIds) {
    const cacheKey = `${region}:${id}`;
    if (!productFetcher && livePriceCache.has(cacheKey)) {
      table[id] = livePriceCache.get(cacheKey);
      continue;
    }
    const pricingModel = resolvePricingModelAttribute(id);
    let rawProducts = productsByPricingModel.get(pricingModel);
    if (!rawProducts) {
      try {
        rawProducts = await fetchProducts({ pricingModel, region, modelId: id });
      } catch (error) {
        throw new Error(
          `Failed to load live AWS Price List pricing for "${id}" (${pricingModel}, ${region}): ${error.message}. ` +
          `Fix credentials/pricing:GetProducts permission or explicitly pass --allow-static-pricing for offline runs.`
        );
      }
      productsByPricingModel.set(pricingModel, rawProducts);
    }
    const parsed = parseBedrockPricingProducts(id, rawProducts);
    if (!productFetcher) livePriceCache.set(cacheKey, parsed);
    table[id] = parsed;
  }
  return table;
}

export function estimateModelInvocationCostUsd(record, priceTable = null) {
  if (!record?.usage) return 0;
  const rates = resolveModelRatesPerMillion(record.modelId, priceTable);
  const input = Number(record.usage.inputTokens ?? 0);
  const cacheRead = Number(record.usage.cacheReadInputTokens ?? 0);
  const cacheWrite = Number(record.usage.cacheWriteInputTokens ?? 0);
  const output = Number(record.usage.outputTokens ?? 0);
  if (cacheRead > 0 && !Number.isFinite(rates.cachedInput)) {
    throw new Error(`Missing cacheReadInputTokens pricing rate for Bedrock model "${record.modelId}" (observed ${cacheRead} cache-read tokens)`);
  }
  if (cacheWrite > 0 && !Number.isFinite(rates.cacheWriteInput)) {
    throw new Error(`Missing cacheWriteInputTokens pricing rate for Bedrock model "${record.modelId}" (observed ${cacheWrite} cache-write tokens)`);
  }
  const baseUsd = (
    (input * rates.input) +
    (cacheRead * (rates.cachedInput ?? 0)) +
    (cacheWrite * (rates.cacheWriteInput ?? 0)) +
    (output * rates.output)
  ) / 1_000_000;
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
    if (flag === "--allow-static-pricing") {
      values.allowStaticPricing = true;
      continue;
    }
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
