const express = require("express");
const DatasetItem = require("../models/DatasetItem");
const { requireAdmin } = require("../middleware/auth");

const router = express.Router();

router.get("/", requireAdmin, async (req, res) => {
  const items = await DatasetItem.find().sort({ addedAt: -1 });
  res.json({ count: items.length, items });
});

module.exports = router;
