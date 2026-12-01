const mongoose = require("mongoose");
const { CATEGORIES, FEEDBACK_TYPES, FEEDBACK_STATUSES } = require("../constants");

const feedbackSchema = new mongoose.Schema(
  {
    detectionId: String,
    url: { type: String, required: true },
    pageTitle: String,
    category: { type: String, enum: CATEGORIES, required: true },
    text: { type: String, required: true },
    type: { type: String, enum: FEEDBACK_TYPES, required: true },
    suggestedCategory: { type: String, enum: CATEGORIES },
    comment: String,
    confidence: Number,
    ruleId: String,
    rulesVersion: Number,
    status: { type: String, enum: FEEDBACK_STATUSES, default: "pending" },
    reviewedAt: Date,
    reviewNote: String,
    usedInVersion: { type: Number, default: null }
  },
  { timestamps: true }
);

feedbackSchema.index({ status: 1, createdAt: -1 });
feedbackSchema.index({ status: 1, usedInVersion: 1 });

module.exports = mongoose.model("Feedback", feedbackSchema);
