const mongoose = require("mongoose");

const metricSchema = new mongoose.Schema({
  version: { type: Number, required: true, unique: true },
  precision: Number,
  recall: Number,
  f1: Number,
  tp: Number,
  fp: Number,
  fn: Number,
  evaluatedOn: Number,
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model("Metric", metricSchema);
