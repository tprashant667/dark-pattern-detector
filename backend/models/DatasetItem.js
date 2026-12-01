const mongoose = require("mongoose");

const datasetItemSchema = new mongoose.Schema({
  text: { type: String, required: true },
  label: { type: String, required: true },
  source: { type: String, enum: ["seed", "feedback"], default: "feedback" },
  feedbackId: { type: mongoose.Schema.Types.ObjectId, ref: "Feedback" },
  addedAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model("DatasetItem", datasetItemSchema);
