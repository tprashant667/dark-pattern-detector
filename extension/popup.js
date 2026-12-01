const LABELS = {
  fake_urgency: "Fake Urgency",
  scarcity: "Scarcity",
  confirmshaming: "Confirmshaming",
  hidden_costs: "Hidden Costs",
  forced_action: "Forced Action"
};

const scanBtn = document.getElementById("scanBtn");
const clearBtn = document.getElementById("clearBtn");
const statusEl = document.getElementById("status");
const summaryEl = document.getElementById("summary");
const resultsEl = document.getElementById("results");
const footerEl = document.getElementById("footer");
const missedForm = document.getElementById("missedForm");
const missedCategory = document.getElementById("missedCategory");
const missedText = document.getElementById("missedText");
const missedStatus = document.getElementById("missedStatus");

let currentTab = null;
let currentScan = null;

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0];
}

// these functions run inside the page, not in the popup
function runScanInPage(rulesData) {
  return window.dpdScan(rulesData);
}

function focusInPage(id) {
  return window.dpdFocus ? window.dpdFocus(id) : false;
}

function clearInPage() {
  if (window.dpdClear) window.dpdClear();
}

function getSelectedText() {
  return window.getSelection().toString();
}

function fillCategorySelect(select, skipCategory) {
  Object.keys(LABELS).forEach((key) => {
    if (key === skipCategory) return;
    const option = document.createElement("option");
    option.value = key;
    option.textContent = LABELS[key];
    select.appendChild(option);
  });
}

async function saveScanState() {
  await chrome.storage.session.set({ ["scan_" + currentTab.id]: currentScan });
}

async function scanPage() {
  scanBtn.disabled = true;
  statusEl.textContent = "Scanning...";
  summaryEl.replaceChildren();
  resultsEl.replaceChildren();

  try {
    const rulesData = await chrome.runtime.sendMessage({ type: "GET_RULES" });

    await chrome.scripting.insertCSS({ target: { tabId: currentTab.id }, files: ["highlight.css"] });
    await chrome.scripting.executeScript({ target: { tabId: currentTab.id }, files: ["detector.js"] });
    const results = await chrome.scripting.executeScript({
      target: { tabId: currentTab.id },
      func: runScanInPage,
      args: [rulesData]
    });

    currentScan = {
      url: currentTab.url,
      pageTitle: currentTab.title,
      rulesVersion: rulesData.version,
      detections: results[0].result || [],
      sentFeedback: {}
    };

    await saveScanState();
    render();

    const saved = await chrome.runtime.sendMessage({
      type: "SAVE_SCAN",
      scan: {
        url: currentScan.url,
        pageTitle: currentScan.pageTitle,
        rulesVersion: currentScan.rulesVersion,
        detections: currentScan.detections
      }
    });
    if (!saved || !saved.ok) {
      footerEl.textContent += " | Scan not saved: " + (saved ? saved.error : "no response from background");
    }
  } catch (err) {
    statusEl.textContent = "Could not scan this page: " + err.message;
  }

  scanBtn.disabled = false;
}

function render() {
  summaryEl.replaceChildren();
  resultsEl.replaceChildren();

  const total = currentScan.detections.length;
  if (total === 0) {
    statusEl.textContent = "No dark patterns found on this page.";
  } else {
    statusEl.textContent = total + " possible dark pattern" + (total > 1 ? "s" : "") + " found on this page.";
  }
  footerEl.textContent = "Rules version " + currentScan.rulesVersion;
  clearBtn.classList.remove("hidden");

  const counts = {};
  currentScan.detections.forEach((d) => {
    counts[d.category] = (counts[d.category] || 0) + 1;
  });

  Object.keys(counts).forEach((category) => {
    const chip = document.createElement("span");
    chip.className = "chip cat-" + category;
    chip.textContent = (LABELS[category] || category) + ": " + counts[category];
    summaryEl.appendChild(chip);
  });

  currentScan.detections.forEach((d) => {
    resultsEl.appendChild(createItem(d));
  });
}

function createItem(detection) {
  const li = document.createElement("li");
  li.className = "item cat-" + detection.category;

  const head = document.createElement("div");
  head.className = "item-head";
  const category = document.createElement("span");
  category.textContent = LABELS[detection.category] || detection.category;
  const confidence = document.createElement("span");
  confidence.textContent = Math.round(detection.confidence * 100) + "%";
  head.append(category, confidence);

  const text = document.createElement("div");
  text.className = "item-text";
  text.textContent = '"' + detection.text + '"';

  const reason = document.createElement("div");
  reason.className = "item-reason";
  reason.textContent = detection.reason;

  li.append(head, text, reason, createFeedbackRow(detection));

  li.addEventListener("click", (e) => {
    if (e.target.closest(".feedback")) return;
    focusDetection(detection.id);
  });
  return li;
}

function createFeedbackRow(detection) {
  const row = document.createElement("div");
  row.className = "feedback";

  const status = document.createElement("span");
  status.className = "feedback-status";

  const alreadySent = currentScan.sentFeedback[detection.id];
  if (alreadySent) {
    status.textContent = "Saved ✓ (" + alreadySent.replace("_", " ") + ")";
    row.appendChild(status);
    return row;
  }

  const correctBtn = document.createElement("button");
  correctBtn.textContent = "Correct";
  const incorrectBtn = document.createElement("button");
  incorrectBtn.textContent = "Incorrect";
  const wrongBtn = document.createElement("button");
  wrongBtn.textContent = "Wrong category";

  const select = document.createElement("select");
  select.hidden = true;
  fillCategorySelect(select, detection.category);
  const sendBtn = document.createElement("button");
  sendBtn.textContent = "Send";
  sendBtn.hidden = true;

  const buttons = [correctBtn, incorrectBtn, wrongBtn, sendBtn];

  async function send(type, suggestedCategory) {
    buttons.forEach((b) => (b.disabled = true));
    status.textContent = "Sending...";

    const result = await sendFeedback({
      detectionId: detection.id,
      category: detection.category,
      text: detection.text,
      confidence: detection.confidence,
      ruleId: detection.ruleId,
      rulesVersion: detection.rulesVersion,
      type: type,
      suggestedCategory: suggestedCategory
    });

    if (result && result.ok) {
      currentScan.sentFeedback[detection.id] = type;
      await saveScanState();
      row.replaceChildren(status);
      status.textContent = "Saved ✓ (" + type.replace("_", " ") + ")";
    } else {
      buttons.forEach((b) => (b.disabled = false));
      status.textContent = result ? result.error : "No response from background, reload the extension";
    }
  }

  correctBtn.addEventListener("click", () => send("correct"));
  incorrectBtn.addEventListener("click", () => send("incorrect"));
  wrongBtn.addEventListener("click", () => {
    select.hidden = false;
    sendBtn.hidden = false;
  });
  sendBtn.addEventListener("click", () => send("wrong_category", select.value));

  row.append(correctBtn, incorrectBtn, wrongBtn, select, sendBtn, status);
  return row;
}

function sendFeedback(feedback) {
  feedback.url = currentTab.url;
  feedback.pageTitle = currentTab.title;
  return chrome.runtime.sendMessage({ type: "SEND_FEEDBACK", feedback });
}

async function focusDetection(id) {
  const results = await chrome.scripting.executeScript({
    target: { tabId: currentTab.id },
    func: focusInPage,
    args: [id]
  });
  if (!results[0].result) {
    statusEl.textContent = "Element not found. The page may have changed, scan again.";
  }
}

async function reportMissed(e) {
  e.preventDefault();
  const text = missedText.value.trim();
  if (!text) {
    missedStatus.textContent = "Please enter the text.";
    return;
  }

  missedStatus.textContent = "Sending...";

  // no scan in the popup yet, use the rules version cached by the background
  let rulesVersion = currentScan ? currentScan.rulesVersion : undefined;
  if (!rulesVersion) {
    const saved = await chrome.storage.local.get("rules");
    rulesVersion = saved.rules ? saved.rules.version : undefined;
  }

  const result = await sendFeedback({
    type: "missed",
    category: missedCategory.value,
    text: text,
    rulesVersion: rulesVersion
  });

  if (result && result.ok) {
    missedStatus.textContent = "Saved ✓";
    missedText.value = "";
  } else {
    missedStatus.textContent = result ? result.error : "No response from background, reload the extension";
  }
}

async function prefillSelection() {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: currentTab.id },
      func: getSelectedText
    });
    const selected = (results[0].result || "").trim();
    if (selected) {
      missedText.value = selected;
      document.getElementById("missedBox").open = true;
    }
  } catch (err) {
    // some pages (like chrome://) do not allow scripts, nothing to prefill
  }
}

// removes highlights from the page and forgets the last scan of this tab
async function clearScan() {
  try {
    await chrome.scripting.executeScript({
      target: { tabId: currentTab.id },
      func: clearInPage
    });
  } catch (err) {
    // page was closed or does not allow scripts, nothing to remove
  }

  await chrome.storage.session.remove("scan_" + currentTab.id);
  currentScan = null;
  summaryEl.replaceChildren();
  resultsEl.replaceChildren();
  footerEl.textContent = "";
  statusEl.textContent = 'Click "Scan this page" to check for dark patterns.';
  clearBtn.classList.add("hidden");
}

async function init() {
  currentTab = await getActiveTab();
  fillCategorySelect(missedCategory);

  // show the last scan again if the popup is reopened on the same page
  const key = "scan_" + currentTab.id;
  const saved = await chrome.storage.session.get(key);
  if (saved[key] && saved[key].url === currentTab.url) {
    currentScan = saved[key];
    if (!currentScan.sentFeedback) currentScan.sentFeedback = {};
    render();
  }

  prefillSelection();
}

scanBtn.addEventListener("click", scanPage);
clearBtn.addEventListener("click", clearScan);
missedForm.addEventListener("submit", reportMissed);
init();
