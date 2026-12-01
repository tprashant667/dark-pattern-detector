const express = require("express");
const mongoose = require("mongoose");
const Feedback = require("../models/Feedback");
const DatasetItem = require("../models/DatasetItem");
const { CATEGORIES, FEEDBACK_TYPES, FEEDBACK_STATUSES } = require("../constants");

const router = express.Router();

function validateFeedback(body) {
  if (!body.url) return "url is required";
  if (!body.text || !body.text.trim()) return "text is required";
  if (body.text.length > 500) return "text is too long (max 500 characters)";
  if (!FEEDBACK_TYPES.includes(body.type)) return "type must be one of: " + FEEDBACK_TYPES.join(", ");
  if (!CATEGORIES.includes(body.category)) return "category must be one of: " + CATEGORIES.join(", ");

  if (body.type === "wrong_category") {
    if (!CATEGORIES.includes(body.suggestedCategory)) return "suggestedCategory is required for wrong_category";
    if (body.suggestedCategory === body.category) return "suggestedCategory must be different from category";
  }
  return null;
}

router.post("/", async (req, res) => {
  const error = validateFeedback(req.body);
  if (error) {
    return res.status(400).json({ error });
  }

  const b = req.body;
  const feedback = await Feedback.create({
    detectionId: b.detectionId,
    url: b.url,
    pageTitle: b.pageTitle,
    category: b.category,
    text: b.text.trim(),
    type: b.type,
    suggestedCategory: b.type === "wrong_category" ? b.suggestedCategory : undefined,
    comment: b.comment,
    confidence: b.confidence,
    ruleId: b.ruleId,
    rulesVersion: b.rulesVersion
  });

  res.status(201).json(feedback);
});

router.get("/", async (req, res) => {
  const filter = {};
  if (req.query.status) {
    if (!FEEDBACK_STATUSES.includes(req.query.status)) {
      return res.status(400).json({ error: "status must be one of: " + FEEDBACK_STATUSES.join(", ") });
    }
    filter.status = req.query.status;
  }
  const list = await Feedback.find(filter).sort({ createdAt: -1 });
  res.json(list);
});

// what label the text gets in the dataset after approval
function labelFor(feedback) {
  if (feedback.type === "incorrect") return "none";
  if (feedback.type === "wrong_category") return feedback.suggestedCategory;
  return feedback.category;
}

router.patch("/:id/validate", async (req, res) => {
  const { action, note } = req.body;

  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ error: "Invalid feedback id" });
  }
  if (action !== "approve" && action !== "reject") {
    return res.status(400).json({ error: "action must be approve or reject" });
  }

  const feedback = await Feedback.findById(req.params.id);
  if (!feedback) {
    return res.status(404).json({ error: "Feedback not found" });
  }
  if (feedback.status !== "pending") {
    return res.status(409).json({ error: "Feedback is already " + feedback.status });
  }

  feedback.status = action === "approve" ? "approved" : "rejected";
  feedback.reviewedAt = new Date();
  feedback.reviewNote = note || "";
  await feedback.save();

  let datasetItem = null;
  if (feedback.status === "approved") {
    datasetItem = await DatasetItem.create({
      text: feedback.text,
      label: labelFor(feedback),
      source: "feedback",
      feedbackId: feedback._id
    });
  }

  res.json({ feedback, datasetItem });
});

module.exports = router;
