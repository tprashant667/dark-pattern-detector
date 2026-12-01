const express = require("express");
const mongoose = require("mongoose");
const Feedback = require("../models/Feedback");
const DatasetItem = require("../models/DatasetItem");
const { FEEDBACK_STATUSES } = require("../constants");
const { validateFeedback } = require("../validators");
const { requireAdmin } = require("../middleware/auth");
const { writeLimiter } = require("../middleware/rateLimit");
const { broadcast } = require("../services/events");

const router = express.Router();

router.post("/", writeLimiter, async (req, res) => {
  const b = req.body || {};
  const error = validateFeedback(b);
  if (error) {
    return res.status(400).json({ error });
  }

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

  broadcast("feedback", { id: feedback._id, type: feedback.type, category: feedback.category });
  res.status(201).json(feedback);
});

router.get("/", requireAdmin, async (req, res) => {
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

router.patch("/:id/validate", requireAdmin, async (req, res) => {
  const { action, note } = req.body || {};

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
  feedback.reviewNote = String(note || "").slice(0, 300);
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
