const { CATEGORIES, FEEDBACK_TYPES, FEEDBACK_STATUSES } = require("./constants");

function ref(name) {
  return { $ref: "#/components/schemas/" + name };
}

function jsonBody(schema, example) {
  const content = { "application/json": { schema } };
  if (example) content["application/json"].example = example;
  return { required: true, content };
}

function jsonResponse(description, schema) {
  return { description, content: { "application/json": { schema } } };
}

const errorResponse = (description) => jsonResponse(description, ref("Error"));

const spec = {
  openapi: "3.0.3",
  info: {
    title: "Dark Pattern Detector API",
    version: "1.0.0",
    description:
      "Backend for the Dark Pattern Detector Chrome extension. Stores scans and user feedback, " +
      "lets an admin validate feedback, builds new rules versions from the validated dataset " +
      "and tracks metrics per version."
  },
  servers: [{ url: "http://localhost:4000/api" }],
  tags: [
    { name: "Auth", description: "Admin login. Use the token with the Authorize button" },
    { name: "Detections", description: "Scan results sent by the extension" },
    { name: "Feedback", description: "User feedback and admin validation" },
    { name: "Dataset", description: "Validated dataset used for rebuilding rules" },
    { name: "Rules", description: "Versioned detection rules" },
    { name: "Metrics", description: "Precision / recall / F1 per rules version" }
  ],

  paths: {
    "/health": {
      get: {
        tags: ["Auth"],
        summary: "Health check (server + database)",
        responses: {
          200: jsonResponse("Healthy", { type: "object", properties: { status: { type: "string", example: "ok" } } }),
          503: jsonResponse("Database not connected", { type: "object", properties: { status: { type: "string", example: "db_down" } } })
        }
      }
    },

    "/auth/login": {
      post: {
        tags: ["Auth"],
        summary: "Admin login, returns a JWT valid for 8 hours",
        description: "Rate limited to 10 attempts per 15 minutes.",
        requestBody: jsonBody(
          {
            type: "object",
            required: ["username", "password"],
            properties: { username: { type: "string" }, password: { type: "string" } }
          },
          { username: "admin", password: "admin123" }
        ),
        responses: {
          200: jsonResponse("Logged in", {
            type: "object",
            properties: { token: { type: "string" }, expiresIn: { type: "string", example: "8h" } }
          }),
          400: errorResponse("Missing username or password"),
          401: errorResponse("Invalid username or password"),
          429: errorResponse("Too many login attempts")
        }
      }
    },

    "/events": {
      get: {
        tags: ["Auth"],
        summary: "Live updates for the admin page (Server-Sent Events)",
        description:
          "Keeps the connection open and sends `event: feedback` with `{ id, type, category }` every time new feedback is submitted. " +
          "A `: ping` comment is sent every 25 seconds. Swagger UI can not show a stream, test it with `curl -N -H \"Authorization: Bearer <token>\"`.",
        security: [{ bearerAuth: [] }],
        responses: {
          200: { description: "Event stream", content: { "text/event-stream": { schema: { type: "string" } } } },
          401: errorResponse("Login required or token expired")
        }
      }
    },

    "/detections": {
      post: {
        tags: ["Detections"],
        summary: "Save a scan result",
        requestBody: jsonBody(ref("DetectionInput"), {
          url: "http://localhost:4000/demo/shop.html",
          pageTitle: "GadgetBazaar - Shop",
          rulesVersion: 1,
          detections: [
            {
              id: "dpd-1764600000000-0",
              category: "scarcity",
              text: "Only 2 left in stock!",
              confidence: 0.65,
              reason: "Claims low stock or high demand to create pressure (matched \"only 2 left\")",
              ruleId: "scarcity",
              selector: "[data-dpd-id=\"dpd-1764600000000-0\"]"
            }
          ]
        }),
        responses: {
          201: jsonResponse("Saved scan", ref("Detection")),
          400: errorResponse("Validation error")
        }
      },
      get: {
        tags: ["Detections"],
        summary: "Detection history (last 50, newest first)",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "url",
            in: "query",
            required: false,
            description: "Filter by exact page URL",
            schema: { type: "string" }
          }
        ],
        responses: {
          401: errorResponse("Login required or token expired"),
          200: jsonResponse("List of scans", { type: "array", items: ref("Detection") })
        }
      }
    },

    "/feedback": {
      post: {
        tags: ["Feedback"],
        summary: "Submit feedback",
        description: "Saved with status `pending`. It is not used anywhere until an admin approves it.",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: ref("FeedbackInput"),
              examples: {
                incorrect: {
                  summary: "Incorrect detection",
                  value: {
                    detectionId: "dpd-1764600000000-3",
                    url: "http://localhost:4000/demo/shop.html",
                    pageTitle: "GadgetBazaar - Shop",
                    category: "fake_urgency",
                    text: "Hurry Curry: a 15-minute dinner recipe",
                    type: "incorrect",
                    confidence: 0.6,
                    ruleId: "fake_urgency",
                    rulesVersion: 1
                  }
                },
                missed: {
                  summary: "Missed pattern",
                  value: {
                    url: "http://localhost:4000/demo/shop.html",
                    category: "fake_urgency",
                    text: "Prices go up at midnight!",
                    type: "missed",
                    rulesVersion: 1
                  }
                },
                wrongCategory: {
                  summary: "Wrong category",
                  value: {
                    url: "http://localhost:4000/demo/shop.html",
                    category: "scarcity",
                    suggestedCategory: "fake_urgency",
                    text: "Deal ends when stock runs out",
                    type: "wrong_category",
                    rulesVersion: 1
                  }
                }
              }
            }
          }
        },
        responses: {
          201: jsonResponse("Saved feedback", ref("Feedback")),
          400: errorResponse("Validation error")
        }
      },
      get: {
        tags: ["Feedback"],
        summary: "List feedback for the admin",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "status",
            in: "query",
            required: false,
            schema: { type: "string", enum: FEEDBACK_STATUSES }
          }
        ],
        responses: {
          401: errorResponse("Login required or token expired"),
          200: jsonResponse("List of feedback", { type: "array", items: ref("Feedback") }),
          400: errorResponse("Invalid status")
        }
      }
    },

    "/feedback/{id}/validate": {
      patch: {
        tags: ["Feedback"],
        summary: "Approve or reject feedback",
        security: [{ bearerAuth: [] }],
        description:
          "Only pending feedback can be validated. Approved feedback is copied into the dataset. " +
          "Label: correct = category, incorrect = none, wrong_category = suggestedCategory, missed = category.",
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" }, description: "Feedback _id" }
        ],
        requestBody: jsonBody(ref("ValidateInput"), { action: "approve", note: "Real urgency message" }),
        responses: {
          401: errorResponse("Login required or token expired"),
          200: jsonResponse("Updated feedback and the new dataset item (null when rejected)", {
            type: "object",
            properties: {
              feedback: ref("Feedback"),
              datasetItem: { ...ref("DatasetItem"), nullable: true }
            }
          }),
          400: errorResponse("Invalid id or action"),
          404: errorResponse("Feedback not found"),
          409: errorResponse("Feedback already reviewed")
        }
      }
    },

    "/dataset": {
      get: {
        tags: ["Dataset"],
        summary: "Validated dataset",
        security: [{ bearerAuth: [] }],
        responses: {
          401: errorResponse("Login required or token expired"),
          200: jsonResponse("Dataset items", {
            type: "object",
            properties: {
              count: { type: "integer", example: 19 },
              items: { type: "array", items: ref("DatasetItem") }
            }
          })
        }
      }
    },

    "/rules/latest": {
      get: {
        tags: ["Rules"],
        summary: "Latest rules version",
        description: "The extension calls this before every scan.",
        responses: {
          200: jsonResponse("Latest rules", ref("RuleVersion")),
          404: errorResponse("No rules found")
        }
      }
    },

    "/rules": {
      get: {
        tags: ["Rules"],
        summary: "All rules versions",
        responses: {
          200: jsonResponse("All versions, oldest first", { type: "array", items: ref("RuleVersion") })
        }
      }
    },

    "/rules/rebuild": {
      post: {
        tags: ["Rules"],
        summary: "Build the next rules version from approved feedback",
        security: [{ bearerAuth: [] }],
        description:
          "Uses approved feedback that was not used in an earlier version. Missed = new pattern, " +
          "incorrect = exclude pattern (2+ on one rule also lowers its weight), wrong_category = move to " +
          "the suggested category. Then evaluates the old and new versions on the full dataset.",
        responses: {
          401: errorResponse("Login required or token expired"),
          201: jsonResponse("New version created", ref("RebuildResult")),
          400: errorResponse("No new approved feedback to build from")
        }
      }
    },

    "/metrics": {
      get: {
        tags: ["Metrics"],
        summary: "Metrics for every rules version",
        responses: {
          200: jsonResponse("Metrics, oldest version first", { type: "array", items: ref("Metric") })
        }
      }
    }
  },

  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" }
    },
    schemas: {
      Error: {
        type: "object",
        properties: { error: { type: "string", example: "url is required" } }
      },

      Category: { type: "string", enum: CATEGORIES },

      DetectionItemInput: {
        type: "object",
        required: ["category"],
        properties: {
          id: { type: "string", example: "dpd-1764600000000-0" },
          category: ref("Category"),
          text: { type: "string", example: "Only 2 left in stock!" },
          confidence: { type: "number", minimum: 0, maximum: 1, example: 0.65 },
          reason: { type: "string" },
          ruleId: { type: "string", example: "scarcity" },
          selector: { type: "string" }
        }
      },

      DetectionInput: {
        type: "object",
        required: ["url", "detections"],
        properties: {
          url: { type: "string" },
          pageTitle: { type: "string" },
          rulesVersion: { type: "integer", example: 1 },
          detections: { type: "array", items: ref("DetectionItemInput") }
        }
      },

      Detection: {
        type: "object",
        properties: {
          _id: { type: "string" },
          url: { type: "string" },
          pageTitle: { type: "string" },
          rulesVersion: { type: "integer" },
          detections: {
            type: "array",
            items: {
              type: "object",
              properties: {
                detectionId: { type: "string" },
                category: ref("Category"),
                text: { type: "string" },
                confidence: { type: "number" },
                reason: { type: "string" },
                ruleId: { type: "string" },
                selector: { type: "string" }
              }
            }
          },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" }
        }
      },

      FeedbackInput: {
        type: "object",
        required: ["url", "text", "type", "category"],
        properties: {
          detectionId: { type: "string", description: "Empty for missed patterns" },
          url: { type: "string" },
          pageTitle: { type: "string" },
          category: ref("Category"),
          text: { type: "string", maxLength: 500 },
          type: { type: "string", enum: FEEDBACK_TYPES },
          suggestedCategory: { ...ref("Category"), description: "Required when type is wrong_category" },
          comment: { type: "string" },
          confidence: { type: "number" },
          ruleId: { type: "string" },
          rulesVersion: { type: "integer" }
        }
      },

      Feedback: {
        type: "object",
        properties: {
          _id: { type: "string" },
          detectionId: { type: "string" },
          url: { type: "string" },
          pageTitle: { type: "string" },
          category: ref("Category"),
          text: { type: "string" },
          type: { type: "string", enum: FEEDBACK_TYPES },
          suggestedCategory: ref("Category"),
          comment: { type: "string" },
          confidence: { type: "number" },
          ruleId: { type: "string" },
          rulesVersion: { type: "integer" },
          status: { type: "string", enum: FEEDBACK_STATUSES },
          reviewedAt: { type: "string", format: "date-time" },
          reviewNote: { type: "string" },
          usedInVersion: { type: "integer", nullable: true, description: "Rules version that used this feedback" },
          createdAt: { type: "string", format: "date-time" }
        }
      },

      ValidateInput: {
        type: "object",
        required: ["action"],
        properties: {
          action: { type: "string", enum: ["approve", "reject"] },
          note: { type: "string" }
        }
      },

      DatasetItem: {
        type: "object",
        properties: {
          _id: { type: "string" },
          text: { type: "string", example: "Prices go up at midnight!" },
          label: { type: "string", description: "A category, or none", example: "fake_urgency" },
          source: { type: "string", enum: ["seed", "feedback"] },
          feedbackId: { type: "string" },
          addedAt: { type: "string", format: "date-time" }
        }
      },

      Rule: {
        type: "object",
        properties: {
          id: { type: "string", example: "fake_urgency" },
          category: ref("Category"),
          weight: { type: "number", example: 0.6 },
          reason: { type: "string" },
          patterns: { type: "array", items: { type: "string" }, example: ["\\bhurry\\b", "offer ends"] },
          exclude: { type: "array", items: { type: "string" } },
          clickableOnly: { type: "boolean", description: "Only check links and buttons" },
          needsAmount: { type: "boolean", description: "Text must also contain a price" }
        }
      },

      RuleVersion: {
        type: "object",
        properties: {
          version: { type: "integer", example: 2 },
          rules: { type: "array", items: ref("Rule") },
          notes: { type: "array", items: { type: "string" } },
          createdAt: { type: "string", format: "date-time" }
        }
      },

      Metric: {
        type: "object",
        properties: {
          version: { type: "integer", example: 2 },
          precision: { type: "number", example: 1 },
          recall: { type: "number", example: 0.929 },
          f1: { type: "number", example: 0.963 },
          tp: { type: "integer" },
          fp: { type: "integer" },
          fn: { type: "integer" },
          evaluatedOn: { type: "integer", description: "Dataset size" },
          createdAt: { type: "string", format: "date-time" }
        }
      },

      RebuildResult: {
        type: "object",
        properties: {
          version: { type: "integer", example: 2 },
          notes: { type: "array", items: { type: "string" } },
          oldMetric: ref("Metric"),
          newMetric: ref("Metric")
        }
      }
    }
  }
};

module.exports = spec;
