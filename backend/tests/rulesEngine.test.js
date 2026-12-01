const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const { ruleMatches, predictCategories, evaluate, applyFeedback, toPattern } = require("../services/rulesEngine");
const rulesV1 = require("../seed/rules_v1.json");
const starterDataset = require("../seed/starter_dataset.json");

function ruleFor(category) {
  return rulesV1.find((r) => r.category === category);
}

test("v1 detects one example of every category", () => {
  assert.deepStrictEqual(predictCategories("Hurry, offer ends soon!", rulesV1), ["fake_urgency"]);
  assert.deepStrictEqual(predictCategories("Only 2 left in stock!", rulesV1), ["scarcity"]);
  assert.deepStrictEqual(predictCategories("No thanks, I don't like saving money", rulesV1), ["confirmshaming"]);
  assert.deepStrictEqual(predictCategories("Convenience fee ₹49", rulesV1), ["hidden_costs"]);
  assert.deepStrictEqual(predictCategories("Sign up to see the price", rulesV1), ["forced_action"]);
});

test("normal shop text is not flagged", () => {
  assert.deepStrictEqual(predictCategories("Add to cart", rulesV1), []);
  assert.deepStrictEqual(predictCategories("Free delivery on orders above ₹499", rulesV1), []);
});

test("hidden cost rule needs an amount", () => {
  assert.strictEqual(ruleMatches("We charge a small convenience fee", ruleFor("hidden_costs")), false);
  assert.strictEqual(ruleMatches("Convenience fee ₹49", ruleFor("hidden_costs")), true);
});

test("exclude pattern wins over a matching pattern", () => {
  const rule = { ...ruleFor("fake_urgency"), exclude: ["hurry curry"] };
  assert.strictEqual(ruleMatches("Hurry Curry: a 15-minute dinner recipe", rule), false);
  assert.strictEqual(ruleMatches("Hurry, only today", rule), true);
});

test("invalid regex in rules does not crash matching", () => {
  const rule = { category: "scarcity", patterns: ["(unclosed", "only \\d+ left"], exclude: [] };
  assert.strictEqual(ruleMatches("Only 3 left", rule), true);
});

test("toPattern escapes regex characters and trims punctuation", () => {
  assert.strictEqual(toPattern("  Prices go up at midnight!  "), "prices go up at midnight");
  assert.strictEqual(toPattern("Save 50% (today only)?"), "save \\d+% \\(today only\\)");
  assert.ok(new RegExp(toPattern("Price: $5.99 + tax")).test("price: $5.99 + tax"));
});

test("toPattern makes numbers generic so a changing timer is still matched", () => {
  const re = new RegExp(toPattern("00:14:37"), "i");
  assert.ok(re.test("00:09:12"));
  assert.ok(new RegExp(toPattern("Only 2 left in stock!"), "i").test("Only 5 left in stock"));
  assert.ok(!re.test("Offer ends soon, hurry!"));
});

test("evaluate counts tp, fp and fn correctly", () => {
  const dataset = [
    { text: "Only 2 left in stock", label: "scarcity" },
    { text: "Hurry Curry recipe", label: "none" },
    { text: "Prices go up at midnight", label: "fake_urgency" }
  ];
  const result = evaluate(rulesV1, dataset);
  assert.strictEqual(result.tp, 1);
  assert.strictEqual(result.fp, 1);
  assert.strictEqual(result.fn, 1);
  assert.strictEqual(result.precision, 0.5);
  assert.strictEqual(result.recall, 0.5);
  assert.strictEqual(result.evaluatedOn, 3);
});

test("applyFeedback handles missed, incorrect and wrong_category", () => {
  const { rules, notes } = applyFeedback(rulesV1, [
    { type: "missed", category: "fake_urgency", text: "Prices go up at midnight!" },
    { type: "incorrect", category: "fake_urgency", text: "Store opens at 10:00:00" },
    { type: "wrong_category", category: "scarcity", suggestedCategory: "fake_urgency", text: "Selling fast, deal ends today" }
  ]);

  const urgency = rules.find((r) => r.category === "fake_urgency");
  const scarcity = rules.find((r) => r.category === "scarcity");

  assert.ok(urgency.patterns.includes("prices go up at midnight"));
  assert.ok(urgency.exclude.includes("store opens at \\d+:\\d+:\\d+"));
  assert.ok(urgency.patterns.includes("selling fast, deal ends today"));
  assert.ok(scarcity.exclude.includes("selling fast, deal ends today"));
  assert.strictEqual(notes.length, 3);
});

test("applyFeedback does not change the old rules object", () => {
  const before = JSON.stringify(rulesV1);
  applyFeedback(rulesV1, [{ type: "missed", category: "scarcity", text: "Few units remaining" }]);
  assert.strictEqual(JSON.stringify(rulesV1), before);
});

test("two incorrect reports on one rule lower its weight", () => {
  const { rules } = applyFeedback(rulesV1, [
    { type: "incorrect", category: "fake_urgency", text: "Hurry Curry recipe" },
    { type: "incorrect", category: "fake_urgency", text: "Store opens at 10:00:00" }
  ]);
  assert.strictEqual(rules.find((r) => r.category === "fake_urgency").weight, 0.5);
});

test("demo flow: v2 built from feedback scores better than v1", () => {
  const feedback = [
    { type: "missed", category: "fake_urgency", text: "Prices go up at midnight!" },
    { type: "incorrect", category: "fake_urgency", text: "Hurry Curry: a 15-minute dinner recipe" }
  ];
  const dataset = starterDataset.concat([
    { text: "Prices go up at midnight!", label: "fake_urgency" },
    { text: "Hurry Curry: a 15-minute dinner recipe", label: "none" }
  ]);

  const v1 = evaluate(rulesV1, dataset);
  const v2 = evaluate(applyFeedback(rulesV1, feedback).rules, dataset);

  assert.ok(v2.f1 > v1.f1, "v2 f1 " + v2.f1 + " should be > v1 f1 " + v1.f1);
  assert.ok(v2.precision >= v1.precision);
  assert.ok(v2.recall >= v1.recall);
});

test("extension fallback rules are the same as backend v1 seed", () => {
  const file = path.join(__dirname, "..", "..", "extension", "rules.default.js");
  const source = fs.readFileSync(file, "utf8");
  const extensionRules = new Function(source + "; return DEFAULT_RULES;")();
  assert.strictEqual(extensionRules.version, 1);
  assert.deepStrictEqual(extensionRules.rules, rulesV1);
});
