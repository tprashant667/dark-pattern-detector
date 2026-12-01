const API = "/api";

const LABELS = {
  fake_urgency: "Fake Urgency",
  scarcity: "Scarcity",
  confirmshaming: "Confirmshaming",
  hidden_costs: "Hidden Costs",
  forced_action: "Forced Action",
  none: "Not a dark pattern"
};

const statusFilter = document.getElementById("statusFilter");
const feedbackBody = document.getElementById("feedbackBody");
const metricsBody = document.getElementById("metricsBody");
const datasetBody = document.getElementById("datasetBody");
const rebuildBtn = document.getElementById("rebuildBtn");
const message = document.getElementById("message");
const rebuildNotes = document.getElementById("rebuildNotes");
const loginBox = document.getElementById("loginBox");
const loginForm = document.getElementById("loginForm");
const loginError = document.getElementById("loginError");
const dashboard = document.getElementById("dashboard");
const logoutBtn = document.getElementById("logoutBtn");
const liveStatus = document.getElementById("liveStatus");

const TOKEN_KEY = "dpd_admin_token";
const RECONNECT_MS = 5000;

let liveController = null;
let reconnectTimer = null;

function showLogin(errorText) {
  stopLiveUpdates();
  sessionStorage.removeItem(TOKEN_KEY);
  dashboard.classList.add("hidden");
  logoutBtn.classList.add("hidden");
  loginBox.classList.remove("hidden");
  loginError.textContent = errorText || "";
}

function showDashboard() {
  loginBox.classList.add("hidden");
  dashboard.classList.remove("hidden");
  logoutBtn.classList.remove("hidden");
  refresh();
  startLiveUpdates();
}

function setLiveStatus(isLive) {
  liveStatus.classList.remove("hidden");
  liveStatus.classList.toggle("on", isLive);
  liveStatus.textContent = isLive ? "● Live" : "○ Reconnecting...";
}

// listens to /api/events. fetch is used instead of EventSource because
// EventSource can not send the Authorization header
async function startLiveUpdates() {
  const token = sessionStorage.getItem(TOKEN_KEY);
  if (!token || liveController) return;

  liveController = new AbortController();
  try {
    const res = await fetch(API + "/events", {
      headers: { Authorization: "Bearer " + token },
      signal: liveController.signal
    });
    if (res.status === 401) {
      showLogin("Session expired, please login again");
      return;
    }
    if (!res.ok) throw new Error("Events request failed");

    setLiveStatus(true);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const parts = buffer.split("\n\n");
      buffer = parts.pop();
      parts.forEach(handleEvent);
    }
  } catch (err) {
    if (err.name === "AbortError") return;
  }

  liveController = null;
  setLiveStatus(false);
  reconnectTimer = setTimeout(startLiveUpdates, RECONNECT_MS);
}

function stopLiveUpdates() {
  clearTimeout(reconnectTimer);
  if (liveController) {
    liveController.abort();
    liveController = null;
  }
  liveStatus.classList.add("hidden");
}

// one SSE message looks like "event: feedback\ndata: {...}"
function handleEvent(block) {
  let type = "";
  let data = null;
  block.split("\n").forEach((line) => {
    if (line.startsWith("event: ")) type = line.slice(7);
    if (line.startsWith("data: ")) data = JSON.parse(line.slice(6));
  });

  if (type === "feedback" && data) {
    message.textContent = "New feedback received: " + data.type.replace("_", " ") + " (" + (LABELS[data.category] || data.category) + ")";
    refresh();
  }
}

async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  const token = sessionStorage.getItem(TOKEN_KEY);
  if (token) {
    headers.Authorization = "Bearer " + token;
  }

  const res = await fetch(API + path, { ...options, headers });
  const data = await res.json();

  if (res.status === 401) {
    showLogin(data.error);
    throw new Error(data.error);
  }
  if (!res.ok) {
    throw new Error(data.error || "Request failed");
  }
  return data;
}

async function handleLogin(e) {
  e.preventDefault();
  loginError.textContent = "";

  const res = await fetch(API + "/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username: document.getElementById("username").value,
      password: document.getElementById("password").value
    })
  });
  const data = await res.json();

  if (!res.ok) {
    loginError.textContent = data.error || "Login failed";
    return;
  }
  sessionStorage.setItem(TOKEN_KEY, data.token);
  document.getElementById("password").value = "";
  showDashboard();
}

function cell(text, className) {
  const td = document.createElement("td");
  td.textContent = text;
  if (className) td.className = className;
  return td;
}

// long text is cut to `limit` characters with a "more" / "less" toggle
function expandableText(text, limit) {
  const wrap = document.createElement("div");
  const span = document.createElement("span");
  span.textContent = text;
  wrap.appendChild(span);

  if (!text || text.length <= limit) return wrap;

  const shortText = text.slice(0, limit) + "...";
  span.textContent = shortText;

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "more-btn";
  btn.textContent = "more";
  btn.addEventListener("click", () => {
    const isShort = btn.textContent === "more";
    span.textContent = isShort ? text : shortText;
    btn.textContent = isShort ? "less" : "more";
  });
  wrap.appendChild(btn);
  return wrap;
}

function emptyRow(tbody, colspan, text) {
  const tr = document.createElement("tr");
  const td = cell(text, "empty");
  td.colSpan = colspan;
  tr.appendChild(td);
  tbody.appendChild(tr);
}

function typeText(fb) {
  if (fb.type === "wrong_category") {
    return "Wrong category (should be " + LABELS[fb.suggestedCategory] + ")";
  }
  if (fb.type === "missed") return "Missed pattern";
  if (fb.type === "incorrect") return "Incorrect";
  return "Correct";
}

async function loadStats() {
  const [pending, dataset, rules] = await Promise.all([
    api("/feedback?status=pending"),
    api("/dataset"),
    api("/rules/latest")
  ]);
  document.getElementById("pendingCount").textContent = pending.length;
  document.getElementById("datasetCount").textContent = dataset.count;
  document.getElementById("rulesVersion").textContent = "v" + rules.version;
}

async function loadFeedback() {
  const status = statusFilter.value;
  const list = await api("/feedback" + (status ? "?status=" + status : ""));
  feedbackBody.replaceChildren();

  if (list.length === 0) {
    emptyRow(feedbackBody, 7, "No feedback here.");
    return;
  }

  list.forEach((fb) => {
    const tr = document.createElement("tr");
    tr.appendChild(cell(typeText(fb)));
    tr.appendChild(cell(LABELS[fb.category] || fb.category));
    const textTd = document.createElement("td");
    textTd.appendChild(expandableText(fb.text, 120));
    tr.appendChild(textTd);

    const pageTd = document.createElement("td");
    const title = expandableText(fb.pageTitle || "", 50);
    const url = expandableText(fb.url, 50);
    url.className = "muted url";
    pageTd.append(title, url);
    tr.appendChild(pageTd);

    tr.appendChild(cell(fb.rulesVersion ? "v" + fb.rulesVersion : "-"));

    const statusTd = document.createElement("td");
    const tag = document.createElement("span");
    tag.className = "tag " + fb.status;
    tag.textContent = fb.status;
    statusTd.appendChild(tag);
    if (fb.usedInVersion) {
      const used = document.createElement("div");
      used.className = "muted";
      used.textContent = "used in v" + fb.usedInVersion;
      statusTd.appendChild(used);
    }
    tr.appendChild(statusTd);

    tr.appendChild(fb.status === "pending" ? actionCell(fb) : cell(fb.reviewNote || "", "muted"));
    feedbackBody.appendChild(tr);
  });
}

function actionCell(fb) {
  const td = document.createElement("td");
  const note = document.createElement("input");
  note.type = "text";
  note.placeholder = "Note (optional)";

  const approveBtn = document.createElement("button");
  approveBtn.className = "approve";
  approveBtn.textContent = "Approve";

  const rejectBtn = document.createElement("button");
  rejectBtn.className = "reject";
  rejectBtn.textContent = "Reject";

  async function validate(action) {
    approveBtn.disabled = true;
    rejectBtn.disabled = true;
    try {
      await api("/feedback/" + fb._id + "/validate", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: action, note: note.value })
      });
      await refresh();
    } catch (err) {
      message.textContent = err.message;
      approveBtn.disabled = false;
      rejectBtn.disabled = false;
    }
  }

  approveBtn.addEventListener("click", () => validate("approve"));
  rejectBtn.addEventListener("click", () => validate("reject"));

  td.append(note, " ", approveBtn, " ", rejectBtn);
  return td;
}

async function loadMetrics() {
  const metrics = await api("/metrics");
  metricsBody.replaceChildren();

  if (metrics.length === 0) {
    emptyRow(metricsBody, 8, "No metrics yet.");
    return;
  }

  metrics.forEach((m, index) => {
    const prev = metrics[index - 1];
    const tr = document.createElement("tr");
    tr.appendChild(cell("v" + m.version));
    tr.appendChild(cell(m.precision, prev && m.precision > prev.precision ? "better" : ""));
    tr.appendChild(cell(m.recall, prev && m.recall > prev.recall ? "better" : ""));
    tr.appendChild(cell(m.f1, prev && m.f1 > prev.f1 ? "better" : ""));
    tr.appendChild(cell(m.tp));
    tr.appendChild(cell(m.fp));
    tr.appendChild(cell(m.fn));
    tr.appendChild(cell(m.evaluatedOn));
    metricsBody.appendChild(tr);
  });
}

async function loadDataset() {
  const data = await api("/dataset");
  datasetBody.replaceChildren();

  data.items.forEach((item) => {
    const tr = document.createElement("tr");
    const textTd = document.createElement("td");
    textTd.appendChild(expandableText(item.text, 120));
    tr.appendChild(textTd);
    tr.appendChild(cell(LABELS[item.label] || item.label));
    tr.appendChild(cell(item.source));
    tr.appendChild(cell(new Date(item.addedAt).toLocaleString()));
    datasetBody.appendChild(tr);
  });
}

async function rebuild() {
  rebuildBtn.disabled = true;
  message.textContent = "Rebuilding...";
  rebuildNotes.replaceChildren();

  try {
    const result = await api("/rules/rebuild", { method: "POST" });
    message.textContent =
      "Created rules v" + result.version +
      ". F1 " + result.oldMetric.f1 + " (v" + result.oldMetric.version + ") -> " +
      result.newMetric.f1 + " (v" + result.newMetric.version + ")";
    result.notes.forEach((n) => {
      const li = document.createElement("li");
      li.textContent = n;
      rebuildNotes.appendChild(li);
    });
    await refresh();
  } catch (err) {
    message.textContent = err.message;
  }

  rebuildBtn.disabled = false;
}

async function refresh() {
  try {
    await Promise.all([loadStats(), loadFeedback(), loadMetrics(), loadDataset()]);
  } catch (err) {
    message.textContent = "Could not load data: " + err.message;
  }
}

statusFilter.addEventListener("change", loadFeedback);
rebuildBtn.addEventListener("click", rebuild);
loginForm.addEventListener("submit", handleLogin);
logoutBtn.addEventListener("click", () => showLogin());

if (sessionStorage.getItem(TOKEN_KEY)) {
  showDashboard();
} else {
  showLogin();
}
