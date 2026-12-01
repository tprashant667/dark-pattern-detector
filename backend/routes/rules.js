const express = require("express");
const RuleVersion = require("../models/RuleVersion");
const { rebuild } = require("../services/rulesEngine");
const { requireAdmin } = require("../middleware/auth");

const router = express.Router();

router.get("/latest", async (req, res) => {
  const latest = await RuleVersion.findOne().sort({ version: -1 });
  if (!latest) {
    return res.status(404).json({ error: "No rules found" });
  }
  res.json({
    version: latest.version,
    rules: latest.rules,
    notes: latest.notes,
    createdAt: latest.createdAt
  });
});

router.get("/", async (req, res) => {
  const versions = await RuleVersion.find().sort({ version: 1 });
  res.json(versions);
});

router.post("/rebuild", requireAdmin, async (req, res) => {
  const result = await rebuild();
  if (!result) {
    return res.status(400).json({ error: "No new approved feedback to build from" });
  }
  res.status(201).json({
    version: result.version.version,
    notes: result.version.notes,
    oldMetric: result.oldMetric,
    newMetric: result.newMetric
  });
});

module.exports = router;
