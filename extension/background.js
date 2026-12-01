importScripts("rules.default.js");

const API_BASE = "http://localhost:4000/api";

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "GET_RULES") {
    getRules().then(sendResponse);
    return true;
  }
  if (message.type === "SAVE_SCAN") {
    postJson("/detections", message.scan).then(sendResponse);
    return true;
  }
  if (message.type === "SEND_FEEDBACK") {
    postJson("/feedback", message.feedback).then(sendResponse);
    return true;
  }
});

// latest rules from backend -> cached rules -> bundled default rules
async function getRules() {
  try {
    const res = await fetch(API_BASE + "/rules/latest");
    if (!res.ok) {
      throw new Error("Server returned " + res.status);
    }
    const data = await res.json();
    if (!Array.isArray(data.rules)) {
      throw new Error("Invalid rules response");
    }
    await chrome.storage.local.set({ rules: data });
    return data;
  } catch (err) {
    console.log("Could not load rules from backend:", err.message);
    const saved = await chrome.storage.local.get("rules");
    if (saved.rules) {
      return saved.rules;
    }
    return DEFAULT_RULES;
  }
}

async function postJson(path, body) {
  try {
    const res = await fetch(API_BASE + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    const data = await res.json();
    if (!res.ok) {
      return { ok: false, error: data.error || "Request failed" };
    }
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: "Backend not reachable. Is the server running?" };
  }
}
