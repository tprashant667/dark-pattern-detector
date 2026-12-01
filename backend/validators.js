const { CATEGORIES, FEEDBACK_TYPES } = require("./constants");

const MAX_TEXT_LENGTH = 500;
const MAX_DETECTIONS = 200;

function validateDetections(body) {
  if (!body.url || typeof body.url !== "string") return "url is required";
  if (!Array.isArray(body.detections)) return "detections must be an array";
  if (body.detections.length > MAX_DETECTIONS) return "too many detections (max " + MAX_DETECTIONS + ")";

  const badItem = body.detections.find((d) => !d || !CATEGORIES.includes(d.category));
  if (badItem) return "Unknown category: " + (badItem && badItem.category);
  return null;
}

function validateFeedback(body) {
  if (!body.url || typeof body.url !== "string") return "url is required";
  if (!body.text || typeof body.text !== "string" || !body.text.trim()) return "text is required";
  if (body.text.length > MAX_TEXT_LENGTH) return "text is too long (max " + MAX_TEXT_LENGTH + " characters)";
  if (!FEEDBACK_TYPES.includes(body.type)) return "type must be one of: " + FEEDBACK_TYPES.join(", ");
  if (!CATEGORIES.includes(body.category)) return "category must be one of: " + CATEGORIES.join(", ");

  if (body.type === "wrong_category") {
    if (!CATEGORIES.includes(body.suggestedCategory)) return "suggestedCategory is required for wrong_category";
    if (body.suggestedCategory === body.category) return "suggestedCategory must be different from category";
  }
  return null;
}

module.exports = { validateDetections, validateFeedback };
