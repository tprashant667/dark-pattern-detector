const test = require("node:test");
const assert = require("node:assert");
const { validateFeedback, validateDetections } = require("../validators");

const validFeedback = {
  url: "http://localhost:4000/demo/shop.html",
  text: "Prices go up at midnight!",
  type: "missed",
  category: "fake_urgency"
};

test("valid feedback passes", () => {
  assert.strictEqual(validateFeedback(validFeedback), null);
});

test("feedback without url or text fails", () => {
  assert.match(validateFeedback({ ...validFeedback, url: "" }), /url/);
  assert.match(validateFeedback({ ...validFeedback, text: "   " }), /text/);
});

test("feedback with unknown type or category fails", () => {
  assert.match(validateFeedback({ ...validFeedback, type: "spam" }), /type/);
  assert.match(validateFeedback({ ...validFeedback, category: "clickbait" }), /category/);
});

test("very long text is rejected", () => {
  assert.match(validateFeedback({ ...validFeedback, text: "a".repeat(501) }), /too long/);
});

test("wrong_category needs a different suggested category", () => {
  const base = { ...validFeedback, type: "wrong_category" };
  assert.match(validateFeedback(base), /suggestedCategory/);
  assert.match(validateFeedback({ ...base, suggestedCategory: "fake_urgency" }), /different/);
  assert.strictEqual(validateFeedback({ ...base, suggestedCategory: "scarcity" }), null);
});

test("detections must be an array with known categories", () => {
  const url = "http://localhost:4000/demo/shop.html";
  assert.strictEqual(validateDetections({ url, detections: [] }), null);
  assert.match(validateDetections({ url, detections: "x" }), /array/);
  assert.match(validateDetections({ url, detections: [{ category: "other" }] }), /Unknown category/);
  assert.match(validateDetections({ detections: [] }), /url/);
});
