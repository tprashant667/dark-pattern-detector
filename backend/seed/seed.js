const RuleVersion = require("../models/RuleVersion");
const DatasetItem = require("../models/DatasetItem");
const Metric = require("../models/Metric");
const { evaluateAndSave } = require("../services/rulesEngine");
const rulesV1 = require("./rules_v1.json");
const starterDataset = require("./starter_dataset.json");

// runs on every start, but only inserts data when the collections are empty
async function seed() {
  const ruleCount = await RuleVersion.countDocuments();
  if (ruleCount === 0) {
    await RuleVersion.create({ version: 1, rules: rulesV1, notes: ["Initial hand-written rules"] });
    console.log("Seeded rules version 1");
  }

  const datasetCount = await DatasetItem.countDocuments();
  if (datasetCount === 0) {
    const items = starterDataset.map((item) => ({ ...item, source: "seed" }));
    await DatasetItem.insertMany(items);
    console.log("Seeded " + items.length + " starter dataset items");
  }

  const metricCount = await Metric.countDocuments();
  if (metricCount === 0) {
    const v1 = await RuleVersion.findOne({ version: 1 });
    await evaluateAndSave(v1);
    console.log("Saved baseline metric for version 1");
  }
}

module.exports = seed;
