const mongoose = require("mongoose");

const ruleVersionSchema = new mongoose.Schema({
  version: { type: Number, required: true, unique: true },
  rules: { type: Array, required: true },
  notes: [String],
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model("RuleVersion", ruleVersionSchema);
