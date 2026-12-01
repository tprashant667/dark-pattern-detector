const express = require("express");
const Detection = require("../models/Detection");
const { validateDetections } = require("../validators");
const { requireAdmin } = require("../middleware/auth");
const { writeLimiter } = require("../middleware/rateLimit");

const router = express.Router();

router.post("/", writeLimiter, async (req, res) => {
  const body = req.body || {};
  const error = validateDetections(body);
  if (error) {
    return res.status(400).json({ error });
  }

  const { url, pageTitle, rulesVersion, detections } = body;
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

router.get("/", requireAdmin, async (req, res) => {
  const filter = {};
  if (req.query.url) {
    filter.url = String(req.query.url);
  }
  const history = await Detection.find(filter).sort({ createdAt: -1 }).limit(50);
  res.json(history);
});

module.exports = router;
