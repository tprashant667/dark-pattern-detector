const express = require("express");
const Metric = require("../models/Metric");

const router = express.Router();

router.get("/", async (req, res) => {
  const metrics = await Metric.find().sort({ version: 1 });
  res.json(metrics);
});

module.exports = router;
