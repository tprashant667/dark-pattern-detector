require("dotenv").config({ quiet: true });

const path = require("path");
const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");
const swaggerUi = require("swagger-ui-express");
const swaggerSpec = require("./swagger");
const seed = require("./seed/seed");
const { login, requireAdmin } = require("./middleware/auth");
const events = require("./services/events");
const { loginLimiter } = require("./middleware/rateLimit");

const PORT = process.env.PORT || 4000;
const REQUIRED_ENV = ["MONGO_URI", "ADMIN_USERNAME", "ADMIN_PASSWORD", "JWT_SECRET"];

const app = express();

app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.use("/demo", express.static(path.join(__dirname, "..", "demo-site")));
app.use("/admin", express.static(path.join(__dirname, "..", "admin")));
app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerSpec));
app.get("/api-docs.json", (req, res) => res.json(swaggerSpec));

app.get("/api/health", (req, res) => {
  const dbUp = mongoose.connection.readyState === 1;
  res.status(dbUp ? 200 : 503).json({ status: dbUp ? "ok" : "db_down" });
});

app.post("/api/auth/login", loginLimiter, login);
app.get("/api/events", requireAdmin, events.addClient);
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
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Invalid JSON body" });
  }
  console.error(err);
  res.status(500).json({ error: "Something went wrong on the server" });
});

async function start() {
  const missing = REQUIRED_ENV.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    console.error("Missing env variables: " + missing.join(", ") + ". Copy .env.example to .env and fill them.");
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI);
  console.log("Connected to MongoDB");

  await seed();

  const server = app.listen(PORT, () => {
    console.log("Server running on http://localhost:" + PORT);
    console.log("Demo shop:  http://localhost:" + PORT + "/demo/shop.html");
    console.log("Admin page: http://localhost:" + PORT + "/admin");
    console.log("API docs:   http://localhost:" + PORT + "/api-docs");
  });

  // close connections cleanly when the process manager stops the server
  process.on("SIGTERM", () => {
    events.closeAll();
    server.close(async () => {
      await mongoose.disconnect();
      process.exit(0);
    });
  });
}

start().catch((err) => {
  console.error("Failed to start:", err.message);
  process.exit(1);
});
