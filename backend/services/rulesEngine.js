const RuleVersion = require("../models/RuleVersion");
const Feedback = require("../models/Feedback");
const DatasetItem = require("../models/DatasetItem");
const Metric = require("../models/Metric");

const AMOUNT_REGEX = /(₹|rs\.?|inr|\$|€|£)\s?\d/i;

function toRegex(pattern) {
  try {
    return new RegExp(pattern, "i");
  } catch (err) {
    return null;
  }
}

// same matching logic as extension/detector.js, but on plain text
function ruleMatches(text, rule) {
  if (rule.needsAmount && !AMOUNT_REGEX.test(text)) return false;

  for (const pattern of rule.exclude || []) {
    const re = toRegex(pattern);
    if (re && re.test(text)) return false;
  }
  for (const pattern of rule.patterns || []) {
    const re = toRegex(pattern);
    if (re && re.test(text)) return true;
  }
  return false;
}

function predictCategories(text, rules) {
  const found = [];
  rules.forEach((rule) => {
    if (ruleMatches(text, rule) && !found.includes(rule.category)) {
      found.push(rule.category);
    }
  });
  return found;
}

function round(num) {
  return Math.round(num * 1000) / 1000;
}

// label "none" means the text is not a dark pattern
function evaluate(rules, dataset) {
  let tp = 0;
  let fp = 0;
  let fn = 0;

  dataset.forEach((item) => {
    const predicted = predictCategories(item.text, rules);

    if (item.label !== "none") {
      if (predicted.includes(item.label)) {
        tp++;
      } else {
        fn++;
      }
    }
    predicted.forEach((category) => {
      if (category !== item.label) fp++;
    });
  });

  const precision = tp + fp === 0 ? 0 : tp / (tp + fp);
  const recall = tp + fn === 0 ? 0 : tp / (tp + fn);
  const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);

  return {
    precision: round(precision),
    recall: round(recall),
    f1: round(f1),
    tp,
    fp,
    fn,
    evaluatedOn: dataset.length
  };
}

async function evaluateAndSave(ruleVersion) {
  const dataset = await DatasetItem.find();
  const result = evaluate(ruleVersion.rules, dataset);
  return Metric.findOneAndUpdate(
    { version: ruleVersion.version },
    { ...result, version: ruleVersion.version, createdAt: new Date() },
    { upsert: true, returnDocument: "after" }
  );
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// "Prices go up at midnight!" -> "prices go up at midnight"
// turns reported text into a regex string, numbers become \d+ so "00:14:37"
// also matches "00:09:12" and "Only 2 left" also matches "Only 5 left"
function toPattern(text) {
  const cleaned = text.trim().toLowerCase().replace(/\s+/g, " ").replace(/[.!?,;:]+$/, "");
  return escapeRegex(cleaned).replace(/\d+/g, "\\d+");
}

function getRule(rules, category) {
  let rule = rules.find((r) => r.category === category);
  if (!rule) {
    rule = {
      id: category,
      category: category,
      weight: 0.6,
      reason: "Matches a pattern reported by users",
      patterns: [],
      exclude: []
    };
    rules.push(rule);
  }
  if (!rule.exclude) rule.exclude = [];
  return rule;
}

function addPattern(rules, category, pattern) {
  const rule = getRule(rules, category);
  if (rule.patterns.includes(pattern)) return false;
  rule.patterns.push(pattern);
  return true;
}

function addExclude(rules, category, pattern) {
  const rule = getRule(rules, category);
  if (rule.exclude.includes(pattern)) return false;
  rule.exclude.push(pattern);
  return true;
}

// pure function: old rules + approved feedback -> new rules and change notes
function applyFeedback(oldRules, feedbackList) {
  const rules = JSON.parse(JSON.stringify(oldRules));
  const notes = [];
  const incorrectCount = {};

  feedbackList.forEach((fb) => {
    const pattern = toPattern(fb.text);

    if (fb.type === "missed") {
      if (addPattern(rules, fb.category, pattern)) {
        notes.push('Added pattern "' + pattern + '" to ' + fb.category);
      }
    }

    if (fb.type === "incorrect") {
      if (addExclude(rules, fb.category, pattern)) {
        notes.push('Excluded "' + pattern + '" from ' + fb.category);
      }
      incorrectCount[fb.category] = (incorrectCount[fb.category] || 0) + 1;
    }

    if (fb.type === "wrong_category") {
      addExclude(rules, fb.category, pattern);
      addPattern(rules, fb.suggestedCategory, pattern);
      notes.push('Moved "' + pattern + '" from ' + fb.category + " to " + fb.suggestedCategory);
    }
  });

  // many false positives on one rule -> trust it a bit less
  Object.keys(incorrectCount).forEach((category) => {
    if (incorrectCount[category] >= 2) {
      const rule = getRule(rules, category);
      const oldWeight = rule.weight;
      rule.weight = Math.max(0.3, Math.round((rule.weight - 0.1) * 100) / 100);
      notes.push("Lowered " + category + " weight from " + oldWeight + " to " + rule.weight);
    }
  });

  return { rules, notes };
}

// builds the next rules version from approved feedback that was not used yet
async function rebuild() {
  const latest = await RuleVersion.findOne().sort({ version: -1 });
  const feedbackList = await Feedback.find({
    status: "approved",
    usedInVersion: null,
    type: { $ne: "correct" }
  });

  if (feedbackList.length === 0) {
    return null;
  }

  const { rules, notes } = applyFeedback(latest.rules, feedbackList);

  const newVersion = await RuleVersion.create({
    version: latest.version + 1,
    rules: rules,
    notes: notes
  });

  await Feedback.updateMany(
    { _id: { $in: feedbackList.map((fb) => fb._id) } },
    { usedInVersion: newVersion.version }
  );

  const oldMetric = await evaluateAndSave(latest);
  const newMetric = await evaluateAndSave(newVersion);

  return { version: newVersion, oldMetric, newMetric };
}

module.exports = {
  ruleMatches,
  predictCategories,
  evaluate,
  evaluateAndSave,
  applyFeedback,
  rebuild,
  toPattern
};
