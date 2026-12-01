const express = require("express");
const Detection = require("../models/Detection");
const { CATEGORIES } = require("../constants");

const router = express.Router();

router.post("/", async (req, res) => {
  const { url, pageTitle, rulesVersion, detections } = req.body;

  if (!url || typeof url !== "string") {
    return res.status(400).json({ error: "url is required" });
  }
  if (!Array.isArray(detections)) {
    return res.status(400).json({ error: "detections must be an array" });
  }
  const badItem = detections.find((d) => !CATEGORIES.includes(d.category));
  if (badItem) {
    return res.status(400).json({ error: "Unknown category: " + badItem.category });
  }

  const saved = await Detection.create({
    url,
    pageTitle,
    rulesVersion,
    detections: detections.map((d) => ({
      detectionId: d.id,
      category: d.category,
      text: d.text,
      confidence: d.confidence,
      reason: d.reason,
      ruleId: d.ruleId,
      selector: d.selector
    }))
  });

  res.status(201).json(saved);
});

router.get("/", async (req, res) => {
  const filter = {};
  if (req.query.url) {
    filter.url = req.query.url;
  }
  const history = await Detection.find(filter).sort({ createdAt: -1 }).limit(50);
  res.json(history);
});

module.exports = router;
