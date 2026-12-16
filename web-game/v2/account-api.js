import { authHeaders, getTokenIdentity } from "./auth.js";

export const SOURCE_STORAGE_KEY = "aws-warrior:python-source";
export const MARKS_RESET_KEY = "aws-warrior:marks-reset";

function stripOptionalQuotes(rawVal) {
  const trimmed = String(rawVal || "").trim();
  if (trimmed.length >= 2 && (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  )) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * Parse AWS Academy Learner Lab INI or exported credentials pasted by the student.
 * Handles Windows CRLF, optional `export ` prefixes, surrounding quotes, case-insensitive keys,
 * and line-wrapped `aws_session_token` continuations.
 */
export function extractAWSCredentials(rawKey) {
  const normalized = String(rawKey ?? "").replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const credentials = {};
  const targetKeys = new Set(["aws_access_key_id", "aws_secret_access_key", "aws_session_token"]);
  let activeKey = "";

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith(";")) {
      activeKey = "";
      continue;
    }
    if (trimmed.startsWith("[")) {
      activeKey = "";
      continue;
    }
    const kvMatch = trimmed.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (kvMatch) {
      const key = kvMatch[1].toLowerCase();
      if (targetKeys.has(key)) {
        credentials[key] = kvMatch[2].trim();
        activeKey = key === "aws_session_token" ? "aws_session_token" : "";
      } else {
        activeKey = "";
      }
      continue;
    }
    // Rejoin multi-line wrapped session tokens (including trailing base64 '=' padding).
    if (activeKey === "aws_session_token") {
      credentials.aws_session_token = `${credentials.aws_session_token || ""}${trimmed.replace(/\s+/g, "")}`;
    }
  }

  for (const key of targetKeys) {
    credentials[key] = stripOptionalQuotes(credentials[key]);
    if (!credentials[key]) {
      throw new Error("Please paste complete AWS Academy Learner Lab credentials.");
    }
  }
  return credentials;
}

export function safeHttpUrl(raw) {
  if (typeof raw !== "string" || !raw.trim()) return "";
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : "";
  } catch {
    return "";
  }
}

export function filterMarksBySource(results, sourceId, sources = []) {
  const list = Array.isArray(results) ? results : [];
  if (!sourceId || !Array.isArray(sources) || sources.length === 0) {
    return list;
  }
  return list.filter(result => String(result?.test || "").startsWith(`stateful:${sourceId}:`));
}

export function formatRemainingTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "";
  if (seconds === 0) return "0m";
  if (seconds < 60) return "<1m";
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  return `${mins}m`;
}

export async function fetchAwsAccountStatus({
  baseUrl,
  idToken,
  fetcher = globalThis.fetch,
}) {
  const token = String(idToken || "").trim();
  const checkedAtMs = Date.now();
  if (!token) {
    return { status: "missing", checkedAtMs };
  }
  try {
    const url = new URL("awsaccount", baseUrl);
    url.searchParams.set("action", "status");
    const response = await fetcher(url, {
      headers: authHeaders(token),
      cache: "no-store",
    });
    if (response.status === 401 || response.status === 403) {
      return { status: "unauthenticated", checkedAtMs };
    }
    if (!response.ok) {
      return { status: "error", checkedAtMs };
    }
    const data = await response.json();
    if (data && typeof data === "object" && !Array.isArray(data) &&
        ["valid", "expired", "missing"].includes(data.status)) {
      return { ...data, checkedAtMs: Date.now() };
    }
    return { status: "error", checkedAtMs: Date.now() };
  } catch {
    return { status: "error", checkedAtMs: Date.now() };
  }
}

export function clearAllQuestStorage(session = globalThis.sessionStorage) {
  if (!session) return;
  try {
    session.removeItem?.("aws-warrior:v2:quest");
    if (typeof session.length === "number" && typeof session.key === "function") {
      const toRemove = [];
      for (let i = 0; i < session.length; i++) {
        const k = session.key(i);
        if (typeof k === "string" && k.startsWith("aws-warrior:v2:quest:")) {
          toRemove.push(k);
        }
      }
      for (const k of toRemove) session.removeItem?.(k);
    }
  } catch {
    // Ignore storage access errors in restricted browsing contexts.
  }
}

const AWS_ACCOUNT_REJECTION_RE = /\b(credentials are (?:expired|invalid)|not allowed\b|not registered|invalid user email)\b/i;

export function isAwsAccountRejectionMessage(message) {
  return AWS_ACCOUNT_REJECTION_RE.test(String(message || ""));
}

async function readAwsAccountResponsePayload(response) {
  if (typeof response.json === "function") {
    try {
      return await response.json();
    } catch {
      return null;
    }
  }
  return null;
}

export async function saveAwsCredentials({
  baseUrl,
  idToken,
  rawCredentials,
  fetcher = globalThis.fetch,
}) {
  const token = String(idToken || "").trim();
  if (!token) {
    throw new Error("Sign in with your account first before saving AWS Learner Lab credentials.");
  }
  const extracted = extractAWSCredentials(rawCredentials);
  const url = new URL("awsaccount", baseUrl);

  const response = await fetcher(url, {
    method: "POST",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      aws_access_key: extracted.aws_access_key_id,
      aws_secret_access_key: extracted.aws_secret_access_key,
      aws_session_token: extracted.aws_session_token,
    }),
    cache: "no-store",
  });
  const data = await readAwsAccountResponsePayload(response);
  const msg = typeof data === "string"
    ? data.trim()
    : String(data?.error || data?.message || "").trim();
  const safeMsg = msg && !msg.startsWith("<") ? msg : "";

  if (!response.ok) {
    throw new Error(
      response.status === 401 || response.status === 403
        ? "Your session expired. Please sign in again before saving AWS credentials."
        : (safeMsg || "Unable to save AWS account. Please check your credentials and try again."),
    );
  }
  if (data?.ok === false || Boolean(data?.error) || isAwsAccountRejectionMessage(safeMsg)) {
    throw new Error(safeMsg || "Unable to save AWS account. Please check your credentials and try again.");
  }
  return data;
}

export async function fetchGraderSources({ baseUrl, idToken, fetcher = globalThis.fetch }) {
  const token = String(idToken || "").trim();
  if (!token) {
    return { sources: [], defaultSource: null, wsPath: "/ws", enabled: false };
  }
  try {
    const url = new URL("grader-options", baseUrl);
    const response = await fetcher(url, {
      headers: authHeaders(token),
      cache: "no-store",
    });
    if (!response.ok) {
      return { sources: [], defaultSource: null, wsPath: "/ws", enabled: true };
    }
    const data = await response.json();
    const py = Array.isArray(data?.backends) ? data.backends.find(b => b.id === "python") : null;
    const sources = Array.isArray(py?.sources) ? py.sources : [];
    return {
      sources,
      defaultSource: data?.defaultSource || sources[0]?.id || null,
      wsPath: py?.wsPath || "/ws",
      enabled: Boolean(py && sources.length > 0),
    };
  } catch {
    return { sources: [], defaultSource: null, wsPath: "/ws", enabled: true };
  }
}

export async function fetchMarksData({ baseUrl, idToken, fetcher = globalThis.fetch }) {
  const token = String(idToken || "").trim();
  if (!token) {
    throw new Error("Sign in first to load your marks.");
  }
  const headers = authHeaders(token);
  const [passedRes, failedRes] = await Promise.all([
    fetcher(new URL("getpassedtest", baseUrl), { headers, cache: "no-store" }),
    fetcher(new URL("getthelastfailedtest", baseUrl), { headers, cache: "no-store" }),
  ]);

  if (!passedRes.ok) {
    throw new Error(
      passedRes.status === 401 || passedRes.status === 403
        ? "Your session expired. Please sign in again."
        : "Unable to load passed marks. Please try again.",
    );
  }
  const passedData = await passedRes.json();
  if (!Array.isArray(passedData)) {
    throw new Error("Unable to load passed marks. Invalid response.");
  }

  let lastFailed = null;
  if (failedRes.ok) {
    const failedData = await failedRes.json();
    if (failedData && !Array.isArray(failedData) && (failedData.test || failedData.logUrl || failedData.time)) {
      lastFailed = failedData;
    }
  } else if (failedRes.status !== 404) {
    throw new Error("Unable to load the last failed test. Please try again.");
  }

  return { passed: passedData, lastFailed };
}

export async function resetStudentMarks({
  baseUrl,
  idToken,
  fetcher = globalThis.fetch,
  storage = globalThis.localStorage,
  session = globalThis.sessionStorage,
  cryptoObj = globalThis.crypto,
}) {
  const token = String(idToken || "").trim();
  if (!token) {
    throw new Error("Sign in first before resetting marks.");
  }
  const response = await fetcher(new URL("resetmarks", baseUrl), {
    method: "POST",
    headers: authHeaders(token),
    cache: "no-store",
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || body?.isSuccess !== true) {
    throw new Error("Reset failed. Check your sign-in session and retry.");
  }

  const identity = getTokenIdentity(token);
  let owner;
  try {
    const digest = await cryptoObj?.subtle?.digest?.("SHA-256", new TextEncoder().encode(identity));
    if (digest) {
      owner = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("");
    }
  } catch {
    // Keep reset compatible without Web Crypto
  }

  storage?.removeItem?.("filter");
  clearAllQuestStorage(session);

  const stamp = Date.now().toString();
  storage?.setItem?.(MARKS_RESET_KEY, owner ? JSON.stringify({ owner, stamp }) : stamp);
  return { isSuccess: true, owner: owner || "", stamp };
}

export function formatTaskLabel(rawTest) {
  const rawName = String(rawTest || "").trim();
  if (!rawName) return "";
  const parts = rawName.split(":");
  const core = parts[0] === "stateful" && parts.length >= 3 ? parts.slice(2).join(":") : rawName;
  return core.replace(/_/g, " ");
}

export function resolveActiveLastFailed(lastFailed, passedItems = []) {
  if (!lastFailed || typeof lastFailed !== "object") return null;
  const failedTest = String(lastFailed.test || "").trim();
  if (failedTest && Array.isArray(passedItems)) {
    const alreadyPassed = passedItems.some(item => String(item?.test || "").trim() === failedTest);
    if (alreadyPassed) return null;
  }
  return lastFailed;
}
