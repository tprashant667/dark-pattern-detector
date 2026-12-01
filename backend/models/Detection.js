const mongoose = require("mongoose");

const itemSchema = new mongoose.Schema(
  {
    detectionId: String,
    category: String,
    text: String,
    confidence: Number,
    reason: String,
    ruleId: String,
    selector: String
  },
  { _id: false }
);

const detectionSchema = new mongoose.Schema(
  {
    url: { type: String, required: true },
    pageTitle: String,
    rulesVersion: Number,
    detections: [itemSchema]
  },
  { timestamps: true }
);

module.exports = mongoose.model("Detection", detectionSchema);
