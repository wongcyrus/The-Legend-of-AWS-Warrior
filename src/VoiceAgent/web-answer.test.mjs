import test from "node:test";
import assert from "node:assert/strict";
import { createGatewayFetch, extractWebAnswerResult, loadWebAnswerTools } from "./web-answer.mjs";
import {
  DEFAULT_MODEL_PROFILE,
  clearLivePricingCache,
  estimateModelInvocationCostUsd,
  isErgoModel,
  loadBedrockPriceTable,
  modelSupportsTemperature,
  parseBedrockPricingProducts,
  parseGeneratorFlags,
  resolveGeneratorModels,
  resolveModelRatesPerMillion,
} from "./question-generator-config.mjs";

const url = "https://trial-abc.gateway.bedrock-agentcore.us-east-1.amazonaws.com/mcp";
const credentials = { accessKeyId: "TESTACCESSKEY", secretAccessKey: "test-only-not-a-real-secret", sessionToken: "test-token" };
const result = {
  isError: false,
  structuredContent: { answer: [
    { text: "Standby provides failover.", citations: [{ url: "https://docs.aws.amazon.com/rds" }] },
    { text: "Read replicas provide read scaling.", citations: [{ url: "https://aws.amazon.com/rds/" }] },
  ] },
  _meta: { latencyMs: 12 },
};

test("generator model roles default to ergo, keep grounding independent, and support explicit CLI/profile overrides", () => {
  assert.equal(DEFAULT_MODEL_PROFILE, "ergo");
  const defaults = resolveGeneratorModels({ env: { VOICE_MODEL_ID: "us.amazon.nova-pro-v1:0" } });
  assert.equal(defaults.miner, "us.amazon.nova-2-lite-v1:0");
  assert.equal(defaults.factChecker, "global.amazon.ergo-1.0");
  assert.equal(defaults.localizer, "qwen.qwen3-next-80b-a3b");
  assert.equal(defaults.critic, "global.amazon.ergo-1.0");
  assert.equal(defaults.grader, "us.amazon.nova-2-lite-v1:0");
  assert.equal(defaults.grounding, "us.amazon.nova-2-lite-v1:0");

  const chinese = resolveGeneratorModels({ modelProfile: "chinese", env: {} });
  assert.equal(chinese.factChecker, "zai.glm-5");
  assert.equal(chinese.localizer, "qwen.qwen3-next-80b-a3b");
  assert.equal(chinese.critic, "deepseek.v3.2");
  assert.equal(chinese.grader, "us.amazon.nova-2-lite-v1:0");

  const nova = resolveGeneratorModels({ modelProfile: "nova", env: {} });
  assert.equal(nova.factChecker, "us.amazon.nova-2-lite-v1:0");
  assert.equal(nova.localizer, "us.amazon.nova-2-lite-v1:0");
  const options = parseGeneratorFlags(["--model-profile=chinese", "--critic-model=moonshotai.kimi-k2.5"]);
  const models = resolveGeneratorModels({ ...options, env: {} });
  assert.equal(models.factChecker, "zai.glm-5");
  assert.equal(models.localizer, "qwen.qwen3-next-80b-a3b");
  assert.equal(models.critic, "moonshotai.kimi-k2.5");
  assert.equal(models.grader, "us.amazon.nova-2-lite-v1:0");
  const legacy = resolveGeneratorModels({ modelId: "zai.glm-5", env: {} });
  assert.equal(legacy.miner, "zai.glm-5");
  assert.equal(legacy.grounding, "us.amazon.nova-2-lite-v1:0");
  assert.equal(resolveGeneratorModels({ env: { QUESTION_MODEL_ID: "zai.glm-5" } }).critic, "zai.glm-5");
  assert.throws(() => resolveGeneratorModels({ models: { grounding: "zai.glm-5" }, env: {} }), /Nova/);
  assert.throws(() => parseGeneratorFlags(["--critic-model="]), /requires a value/);
  assert.throws(() => resolveGeneratorModels({ modelProfile: "typo", env: {} }), /modelProfile/);
});

test("model capability helpers and cached token cost estimation price Ergo Global vs US accurately", () => {
  assert.equal(isErgoModel("global.amazon.ergo-1.0"), true);
  assert.equal(isErgoModel("us.amazon.ergo-1.0"), true);
  assert.equal(isErgoModel("us.amazon.nova-2-lite-v1:0"), false);

  assert.equal(modelSupportsTemperature("global.amazon.ergo-1.0"), false);
  assert.equal(modelSupportsTemperature("us.amazon.ergo-1.0"), false);
  assert.equal(modelSupportsTemperature("us.moonshotai.kimi-k3"), false);
  assert.equal(modelSupportsTemperature("us.deepseek.r1-v1:0"), false);
  assert.equal(modelSupportsTemperature("us.amazon.nova-2-lite-v1:0"), true);
  assert.equal(modelSupportsTemperature("qwen.qwen3-next-80b-a3b"), true);

  const globalRates = resolveModelRatesPerMillion("global.amazon.ergo-1.0");
  assert.deepEqual(globalRates, {
    match: "global.amazon.ergo-1.0", tier: "global", input: 1.0, cachedInput: 0.03, cacheWriteInput: 1.25, output: 3.0, source: "static",
  });
  const usRates = resolveModelRatesPerMillion("us.amazon.ergo-1.0");
  assert.deepEqual(usRates, {
    match: "ergo-1.0", tier: "regional", input: 1.1, cachedInput: 0.033, cacheWriteInput: 1.375, output: 3.3, source: "static",
  });
  assert.equal(resolveModelRatesPerMillion("zai.glm-5").input, 1.2);
  assert.equal(resolveModelRatesPerMillion("qwen.qwen3-next-80b-a3b").input, 0.14);

  // Global Ergo cached invocation: 100K input ($0.10) + 1M cacheRead ($0.03) + 200K cacheWrite ($0.25) + 50K output ($0.15) = $0.53
  const globalCost = estimateModelInvocationCostUsd({
    role: "factChecker",
    modelId: "global.amazon.ergo-1.0",
    usage: { inputTokens: 100_000, cacheReadInputTokens: 1_000_000, cacheWriteInputTokens: 200_000, outputTokens: 50_000 },
  });
  assert.equal(Number(globalCost.toFixed(6)), 0.53);

  // US Ergo cached invocation: 10% higher ($0.583)
  const usCost = estimateModelInvocationCostUsd({
    role: "factChecker",
    modelId: "us.amazon.ergo-1.0",
    usage: { inputTokens: 100_000, cacheReadInputTokens: 1_000_000, cacheWriteInputTokens: 200_000, outputTokens: 50_000 },
  });
  assert.equal(Number(usCost.toFixed(6)), 0.583);
});

test("fail-fast pricing rejects unknown models, cross-tier global/us mixing, missing cache rates, and live Pricing API failures", async () => {
  clearLivePricingCache();
  assert.equal(parseGeneratorFlags(["--allow-static-pricing"]).allowStaticPricing, true);

  // Unknown model must throw loudly (never silently fall back to Nova rates)
  assert.throws(() => resolveModelRatesPerMillion("vendor.unknown-model-v1"), /No regional static pricing/);
  assert.throws(() => estimateModelInvocationCostUsd({
    role: "factChecker",
    modelId: "vendor.unknown-model-v1",
    usage: { inputTokens: 1000, outputTokens: 100 },
  }), /No regional static pricing/);

  // Cross-tier mismatch in static lookup must throw (no global <-> regional mixing)
  assert.throws(() => resolveModelRatesPerMillion("global.deepseek.v3.2"), /No global static pricing/);

  // Missing cache rates when cache tokens > 0 must throw (never silently bill as $0)
  assert.throws(() => estimateModelInvocationCostUsd({
    role: "localizer",
    modelId: "qwen.qwen3-next-80b-a3b",
    usage: { inputTokens: 100, cacheReadInputTokens: 500, outputTokens: 50 },
  }), /Missing cacheReadInputTokens pricing rate/);
  assert.throws(() => estimateModelInvocationCostUsd({
    role: "localizer",
    modelId: "qwen.qwen3-next-80b-a3b",
    usage: { inputTokens: 100, cacheWriteInputTokens: 500, outputTokens: 50 },
  }), /Missing cacheWriteInputTokens pricing rate/);

  // Nova $0.00 cacheWriteInput is explicitly valid (0 is finite)
  const novaZeroWrite = estimateModelInvocationCostUsd({
    role: "miner",
    modelId: "us.amazon.nova-2-lite-v1:0",
    usage: { inputTokens: 1_000_000, cacheWriteInputTokens: 1_000_000, outputTokens: 0 },
  });
  assert.equal(Number(novaZeroWrite.toFixed(6)), 0.33);

  // parseBedrockPricingProducts enforces strict global vs regional separation (no cross-tier mixing!)
  const makeSku = (usagetype, inferenceType, usdPer1K) => JSON.stringify({
    product: { attributes: { usagetype, inferenceType, feature: "" } },
    terms: { OnDemand: { t1: { priceDimensions: { d1: { unit: "1K tokens", pricePerUnit: { USD: String(usdPer1K) } } } } } },
  });
  const regionalOnlyErgoSkus = [
    makeSku("USE1-amazon.ergo-1.0-mantle-input-tokens-standard", "Input tokens", 0.0011),
    makeSku("USE1-amazon.ergo-1.0-mantle-output-tokens-standard", "Output tokens", 0.0033),
    makeSku("USE1-amazon.ergo-1.0-mantle-cache-read-tokens-standard", "Cache read tokens", 0.000033),
    makeSku("USE1-amazon.ergo-1.0-mantle-cache-write-tokens-30m-standard", "Cache write tokens 30m", 0.001375),
  ];
  const parsedUs = parseBedrockPricingProducts("us.amazon.ergo-1.0", regionalOnlyErgoSkus);
  assert.equal(parsedUs.input, 1.1);
  assert.equal(parsedUs.output, 3.3);
  assert.equal(parsedUs.cachedInput, 0.033);
  assert.equal(parsedUs.cacheWriteInput, 1.375);
  assert.throws(
    () => parseBedrockPricingProducts("global.amazon.ergo-1.0", regionalOnlyErgoSkus),
    /incomplete global on-demand pricing/i
  );

  // loadBedrockPriceTable fails fast when Pricing API errors
  await assert.rejects(
    () => loadBedrockPriceTable(["global.amazon.ergo-1.0"], {
      productFetcher: async () => { throw new Error("AccessDeniedException"); },
    }),
    /Failed to load live AWS Price List pricing.*--allow-static-pricing/i
  );
});

test("Gateway fetch signs each request including rotating session credentials and blocks redirects", async () => {
  const sent = [];
  let lookups = 0;
  const gatewayFetch = createGatewayFetch({
    url, credentials: async () => ({ ...credentials, sessionToken: `token-${++lookups}` }),
    fetch: async (input, init) => { sent.push({ input, init }); return new Response("{}"); },
  });
  await gatewayFetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: '{"id":1}' });
  await gatewayFetch(new Request(url, { method: "POST", body: '{"id":2}' }));
  assert.match(sent[0].init.headers.authorization, /us-east-1\/bedrock-agentcore\/aws4_request/);
  assert.equal(sent[0].init.headers["x-amz-security-token"], "token-1");
  assert.equal(sent[1].init.headers["x-amz-security-token"], "token-2");
  assert.equal(sent[0].init.body, '{"id":1}');
  assert.equal(sent[0].init.redirect, "error");
  await assert.rejects(() => gatewayFetch("https://example.com/mcp"), /configured endpoint/);
  assert.throws(() => createGatewayFetch({ url: "http://localhost/mcp", credentials }), /HTTPS/);
});

test("Web Answer consumes every block and rejects errors, uncited or non-AWS answers", () => {
  const parsed = extractWebAnswerResult(result);
  assert.equal(parsed.answer.length, 2);
  assert.equal(parsed.citations.length, 2);
  assert.equal(parsed.latencyMs, 12);
  assert.throws(() => extractWebAnswerResult({ ...result, isError: true }), /could not/);
  assert.throws(() => extractWebAnswerResult({ structuredContent: { answer: [{ text: "Unverified" }] } }), /citations/);
  assert.throws(() => extractWebAnswerResult({
    structuredContent: { answer: [{ text: "Spoofed", citations: [{ url: "https://aws.amazon.com.example.com/" }] }] },
  }), /official AWS/);
});

test("Web Answer loader discovers by suffix, filters requests, propagates timeout and disconnects", async () => {
  let disconnected = false;
  const calls = [];
  const remoteTool = { name: "official-aws___WebAnswer" };
  const session = await loadWebAnswerTools({
    url, credentials, timeoutMs: 42,
    clientFactory: () => ({
      connect: async () => {},
      listTools: async () => [{ name: "x_amz_bedrock_agentcore_search" }, remoteTool],
      callTool: async (...args) => { calls.push(args); return result; },
      disconnect: async () => { disconnected = true; },
    }),
  });
  const stream = session.tools[0].stream({
    toolUse: { toolUseId: "answer", name: "aws_web_answer", input: { query: "RDS standby vs read replica" } },
  });
  let step = await stream.next();
  while (!step.done) step = await stream.next();
  assert.equal(calls[0][0], remoteTool);
  assert.deepEqual(calls[0][1].filters.domainFilter.include, ["docs.aws.amazon.com", "aws.amazon.com"]);
  assert.equal(calls[0][2].timeoutMs, 42);
  await session.disconnect();
  assert.equal(disconnected, true);
});

test("discovery failure closes the MCP client instead of silently falling back", async () => {
  let disconnected = false;
  await assert.rejects(() => loadWebAnswerTools({
    url, credentials,
    clientFactory: () => ({
      connect: async () => {},
      listTools: async () => [{ name: "search-only" }],
      disconnect: async () => { disconnected = true; },
    }),
  }), /exactly one/);
  assert.equal(disconnected, true);
});

test("real Strands MCP transport negotiates, lists, signs and invokes Web Answer over mocked HTTP", async () => {
  const methods = [];
  const session = await loadWebAnswerTools({
    url, credentials, timeoutMs: 2000,
    fetch: async (input, init) => {
      assert.equal(input, url);
      assert.match(init.headers.authorization, /bedrock-agentcore\/aws4_request/);
      if (init.method === "GET") return new Response("", { status: 405 });
      const request = JSON.parse(init.body);
      methods.push(request.method);
      if (request.id === undefined) return new Response(null, { status: 202 });
      const data = request.method === "initialize" ? {
        protocolVersion: "2025-03-26", capabilities: { tools: {} },
        serverInfo: { name: "mock-gateway", version: "1" },
      } : request.method === "tools/list" ? {
        tools: [{
          name: "official-aws___WebAnswer", description: "Cited AWS evidence",
          inputSchema: { type: "object", properties: { query: { type: "string" }, filters: { type: "object" } }, required: ["query"] },
        }],
      } : result;
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: request.id, result: data }),
        { headers: { "content-type": "application/json" } });
    },
  });
  try {
    const stream = session.tools[0].stream({
      toolUse: { toolUseId: "real-mcp", name: "aws_web_answer", input: { query: "RDS high availability" } },
    });
    let step = await stream.next();
    while (!step.done) step = await stream.next();
    assert.equal(step.value.status, "success");
    assert.match(JSON.stringify(step.value), /Read replicas provide read scaling/);
    assert.ok(methods.includes("initialize"));
    assert.ok(methods.includes("tools/list"));
    assert.ok(methods.includes("tools/call"));
  } finally {
    await session.disconnect();
  }
});
