import { baseUrl } from "../src/constant.js";
import { authHeaders, getCurrentUser, getValidIdToken, signIn } from "./auth.js?v=20261217-cognito-29";
import { validWallet } from "./magic.js?v=20261229-148";
import { initI18n } from "./i18n.js?v=20261229-129";

export function formatVoiceMarkDate(value) {
  return Number.isFinite(value) && value > 0
    ? new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Hong_Kong",
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(value * 1000))
    : "-";
}

export function describeVoiceActivity(activity) {
  const graded = Number.isFinite(activity.bestScore) || Number.isFinite(activity.latestScore);
  const attempted = graded;
  const grades = graded
    ? `Best: ${activity.bestScore ?? "-"} / 100; latest: ${activity.latestScore ?? "-"} / 100`
    : activity.completed ? "Ungraded participation" : "Not graded";
  const reward = activity.mpAwarded != null && graded
    ? `${activity.mpAwarded} MP`
    : activity.completed && !graded ? "No graded reward recorded" : "-";
  const type = activity.type ?? "read_aloud";
  const isQa = type === "question_answer";
  const qaTitle = activity.title || activity.questionId;
  const activityName = isQa
    ? `${activity.label} - ${qaTitle ? `Q&A: ${qaTitle}` : "Q&A"}${activity.available === false ? " (unavailable)" : ""}`
    : `${activity.label} - Read aloud`;
  const statusText = activity.completed
    ? isQa && activity.exhausted ? "Completed (service Q&A exhausted)"
      : isQa && activity.exhausted === false ? "Completed (more Q&A available)"
      : "Completed"
    : graded ? "In progress"
    : isQa ? "Not yet answered (Q&A available)" : "Not yet completed";
  return {
    type,
    attempted,
    graded,
    activityName,
    statusText,
    grades,
    reward,
    feedback: activity.feedback || "-",
    completedText: activity.completed ? formatVoiceMarkDate(activity.completedAt) : "-",
  };
}

export function filterVoiceActivities(activities, { query = "", filter = "all", taskType = "all" } = {}) {
  const normalizedQuery = String(query || "").trim().toLowerCase();
  return (Array.isArray(activities) ? activities : []).filter(activity => {
    const attempted = Number.isFinite(activity.bestScore) || Number.isFinite(activity.latestScore);
    const matchesFilter = filter === "attempted" ? attempted
      : filter === "passed" ? activity.completed
      : filter === "needs-retry" ? attempted && !activity.completed
      : filter === "not-started" ? !activity.completed && !attempted
      : true;
    const matchesType = taskType === "all" || (activity.type ?? "read_aloud") === taskType;
    const matchesQuery = !normalizedQuery ||
      activity.label.toLowerCase().includes(normalizedQuery) ||
      (activity.title ?? "").toLowerCase().includes(normalizedQuery) ||
      activity.serviceId.toLowerCase().includes(normalizedQuery);
    return matchesFilter && matchesType && matchesQuery;
  });
}

export async function fetchVoiceMarksData({
  baseUrl: targetBaseUrl = baseUrl,
  idToken,
  fetcher = (...args) => globalThis.fetch(...args),
} = {}) {
  const token = String(idToken || "").trim();
  if (!token) {
    throw new Error("Sign in first to check your voice marks.");
  }
  const response = await fetcher(new URL("voice/completions", targetBaseUrl), {
    headers: authHeaders(token),
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    throw new Error(
      response.status === 401 || response.status === 403
        ? "Your sign-in session expired. Please sign in again."
        : "Could not load voice marks. Please try again.",
    );
  }
  const data = await response.json();
  const scoreValid = score => score == null || (Number.isFinite(score) && score >= 0 && score <= 100);
  if (
    !validWallet(data.wallet) ||
    !Array.isArray(data.activities) ||
    data.activities.some(activity =>
      typeof activity.activityId !== "string" ||
      typeof activity.serviceId !== "string" ||
      typeof activity.label !== "string" ||
      (activity.type !== undefined && !["read_aloud", "question_answer"].includes(activity.type)) ||
      (activity.title !== undefined && typeof activity.title !== "string") ||
      !Number.isInteger(activity.round) || activity.round < 1 ||
      typeof activity.completed !== "boolean" ||
      !scoreValid(activity.bestScore) || !scoreValid(activity.latestScore) ||
      (activity.feedback != null && typeof activity.feedback !== "string") ||
      (activity.mpAwarded != null && (!Number.isSafeInteger(activity.mpAwarded) || activity.mpAwarded < 0)) ||
      (activity.completed && (!Number.isFinite(activity.completedAt) || activity.completedAt <= 0))
    ) ||
    !Array.isArray(data.services) ||
    data.services.length !== 6 ||
    data.services.some(service =>
      typeof service.label !== "string" ||
      typeof service.completed !== "boolean" ||
      (service.completed && (!Number.isFinite(service.completedAt) || service.completedAt <= 0))
    )
  ) {
    throw new Error("The server returned an invalid result. Please check again.");
  }
  return { wallet: data.wallet, services: data.services, activities: data.activities };
}

export function bindVoiceMarks({ document = globalThis.document,
  getToken = () => getValidIdToken(),
  getUser = () => getCurrentUser(),
  onSignIn = () => signIn(),
  fetcher = (...args) => globalThis.fetch(...args) } = {}) {
  const get = id => document.getElementById(id);
  const button = get("voice-marks-refresh");
  const signInBtn = get("voice-marks-signin");
  const userBanner = get("voice-marks-user");
  const status = get("voice-marks-status"), results = get("voice-marks-results");
  const search = get("voice-marks-search"), filter = get("voice-marks-filter");
  const taskType = get("voice-marks-type");
  const count = get("voice-marks-count"), empty = get("voice-marks-empty");
  let revision = 0;
  let cachedActivities = [], loadedUser = null;
  const syncUserBanner = () => {
    const user = getUser?.();
    if (userBanner) {
      userBanner.textContent = user?.email ? `Signed in as ${user.email}` : "Not signed in";
    }
    if (signInBtn) signInBtn.hidden = Boolean(user?.email);
  };
  const clear = () => {
    revision++;
    cachedActivities = [];
    loadedUser = null;
    search.value = "";
    filter.value = "all";
    taskType.value = "all";
    search.disabled = filter.disabled = taskType.disabled = true;
    count.textContent = "";
    empty.hidden = true;
    results.hidden = true;
    get("voice-marks-rows").replaceChildren();
    get("voice-marks-activities").replaceChildren();
    get("voice-marks-wallet").textContent = "";
    get("voice-marks-summary").textContent = "";
    status.textContent = "";
    if (button) button.disabled = false;
  };
  const renderActivities = () => {
    if (loadedUser === null) return;
    const matching = new Set(filterVoiceActivities(
      cachedActivities.map(item => item.activity),
      { query: search.value, filter: filter.value, taskType: taskType.value },
    ));
    const shown = cachedActivities.filter(({ activity }) => matching.has(activity));
    get("voice-marks-activities").replaceChildren(...shown.map(({ row }) => row));
    count.textContent = `Showing ${shown.length} of ${cachedActivities.length} voice activities`;
    empty.textContent = cachedActivities.length
      ? "No activities match. Try another service or choose All."
      : "No voice activities available.";
    empty.hidden = shown.length !== 0;
  };
  clear();
  syncUserBanner();
  search.addEventListener("input", renderActivities);
  filter.addEventListener("change", renderActivities);
  taskType.addEventListener("change", renderActivities);
  signInBtn?.addEventListener("click", () => { void onSignIn(); });
  const refresh = async event => {
    event?.preventDefault();
    clear();
    syncUserBanner();
    const request = revision;
    const idToken = String((await getToken?.()) || "").trim();
    if (!idToken) { status.textContent = "Sign in with your Cognito account to check your voice marks."; return; }
    if (button) button.disabled = true;
    status.textContent = "Checking saved grades and MP...";
    try {
      const data = await fetchVoiceMarksData({ baseUrl, idToken, fetcher });
      if (request !== revision) return;
      const makeRow = (values, labels) => {
        const row = document.createElement("tr");
        for (const [index, text] of values.entries()) {
          const cell = document.createElement("td");
          if (labels) cell.setAttribute("data-label", labels[index]);
          cell.textContent = text;
          row.append(cell);
        }
        return row;
      };
      const rows = data.services.map(service => makeRow([
        service.label, service.completed ? "Completed (ungraded participation)" : "Not yet completed",
        service.completed ? formatVoiceMarkDate(service.completedAt) : "-",
      ]));
      cachedActivities = data.activities.map(activity => {
        const d = describeVoiceActivity(activity);
        const row = makeRow([
          d.activityName, String(activity.round),
          d.statusText,
          d.grades, d.feedback, d.reward, d.completedText,
        ], ["Activity", "Round", "Status", "Grade", "Feedback", "MP awarded", "Completed (Hong Kong)"]);
        return { activity, row };
      });
      get("voice-marks-rows").replaceChildren(...rows);
      loadedUser = getUser?.()?.email || "signed-in";
      search.disabled = filter.disabled = taskType.disabled = false;
      renderActivities();
      const completed = data.activities.filter(activity => activity.completed).length;
      get("voice-marks-summary").textContent = `${completed} of ${data.activities.length} voice activities completed`;
      get("voice-marks-wallet").textContent =
        `MP: ${data.wallet.balance} / ${data.wallet.max} · Total earned: ${data.wallet.earned} MP · Total spent: ${data.wallet.spent} MP`;
      results.hidden = false;
      status.textContent = "Up to date. Results come from your saved server records.";
    } catch (error) {
      if (request !== revision) return;
      status.textContent = error.name === "TimeoutError" || error.name === "AbortError"
        ? "Checking timed out. Please try again."
        : error instanceof TypeError ? "Could not connect. Check your connection and try again." : error.message;
    } finally {
      if (request === revision && button) button.disabled = false;
    }
  };
  get("voice-marks-form").addEventListener("submit", refresh);
  if (getUser?.()?.email) void refresh();
}

if (globalThis.document?.getElementById("voice-marks-form")) {
  void initI18n();
  bindVoiceMarks();
}
