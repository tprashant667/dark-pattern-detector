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

const TOKEN_KEY = "dpd_admin_token";

function showLogin(errorText) {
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
    tr.appendChild(cell(fb.text));

    const pageTd = document.createElement("td");
    const title = document.createElement("div");
    title.textContent = fb.pageTitle || "";
    const url = document.createElement("div");
    url.className = "muted";
    url.textContent = fb.url;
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
    tr.appendChild(cell(item.text));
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
