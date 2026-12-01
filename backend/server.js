require("dotenv").config({ quiet: true });

const path = require("path");
const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");
const swaggerUi = require("swagger-ui-express");
const swaggerSpec = require("./swagger");
const seed = require("./seed/seed");

const PORT = process.env.PORT || 4000;
const MONGO_URI = process.env.MONGO_URI;

const app = express();

app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.use("/demo", express.static(path.join(__dirname, "..", "demo-site")));
app.use("/admin", express.static(path.join(__dirname, "..", "admin")));
app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerSpec));
app.get("/api-docs.json", (req, res) => res.json(swaggerSpec));

app.use("/api/detections", require("./routes/detections"));
app.use("/api/feedback", require("./routes/feedback"));
app.use("/api/dataset", require("./routes/dataset"));
app.use("/api/rules", require("./routes/rules"));
app.use("/api/metrics", require("./routes/metrics"));

app.get("/", (req, res) => res.redirect("/admin"));

app.use("/api", (req, res) => {
  res.status(404).json({ error: "Route not found" });
});

app.use((err, req, res, next) => {
  console.error(err);
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Invalid JSON body" });
  }
  res.status(500).json({ error: "Something went wrong on the server" });
});

async function start() {
  if (!MONGO_URI) {
    console.error("MONGO_URI is missing. Copy .env.example to .env and set it.");
    process.exit(1);
  }

  await mongoose.connect(MONGO_URI);
  console.log("Connected to MongoDB");

  await seed();

  app.listen(PORT, () => {
    console.log("Server running on http://localhost:" + PORT);
    console.log("Demo shop:  http://localhost:" + PORT + "/demo/shop.html");
    console.log("Admin page: http://localhost:" + PORT + "/admin");
    console.log("API docs:   http://localhost:" + PORT + "/api-docs");
  });
}

start().catch((err) => {
  console.error("Failed to start:", err.message);
  process.exit(1);
});
