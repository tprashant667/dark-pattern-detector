# API Documentation

Base URL: `http://localhost:4000/api`

Interactive docs (Swagger UI, with "Try it out"): `http://localhost:4000/api-docs`
OpenAPI 3 spec as JSON: `http://localhost:4000/api-docs.json` (source: `backend/swagger.js`)

All requests and responses are JSON. Errors always look like:

```json
{ "error": "category must be one of: fake_urgency, scarcity, confirmshaming, hidden_costs, forced_action" }
```

Categories: `fake_urgency`, `scarcity`, `confirmshaming`, `hidden_costs`, `forced_action`

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | /health | - | Server + DB health |
| POST | /auth/login | - | Admin login, returns JWT |
| GET | /events | admin | Live updates stream (Server-Sent Events) |
| POST | /detections | - | Save a scan result |
| GET | /detections?url= | admin | Detection history |
| POST | /feedback | - | Submit feedback |
| GET | /feedback?status= | admin | List feedback |
| PATCH | /feedback/:id/validate | admin | Approve or reject feedback |
| GET | /dataset | admin | Validated dataset |
| GET | /rules/latest | - | Latest rules version |
| GET | /rules | - | All rules versions |
| POST | /rules/rebuild | admin | Build next rules version from the dataset |
| GET | /metrics | - | Metrics for every rules version |

Public write APIs (`POST /detections`, `POST /feedback`) are limited to 60 requests per minute per IP. Login is limited to 10 attempts per 15 minutes. Over the limit the API returns `429`.

---

## Authentication

Admin routes need a JWT in the `Authorization` header:

```
Authorization: Bearer <token>
```

### POST /auth/login

Request:

```json
{ "username": "admin", "password": "admin123" }
```

Response `200`:

```json
{ "token": "eyJhbGciOiJIUzI1NiIs...", "expiresIn": "8h" }
```

Errors: `400` missing fields, `401` wrong username or password, `429` too many attempts.

Missing or expired token on an admin route returns `401 { "error": "Login required" }`.

## GET /events

Used by the admin page to show new feedback without a page refresh. The connection stays open and the server pushes events in the Server-Sent Events format:

```
event: feedback
data: {"id":"674c20...","type":"missed","category":"fake_urgency"}
```

A `: ping` comment is sent every 25 seconds so the connection is not closed as idle. The admin page reads the stream with `fetch` (not `EventSource`) so the JWT can stay in the `Authorization` header instead of the URL. If the connection drops it reconnects after 5 seconds.

```
curl -N -H "Authorization: Bearer <token>" http://localhost:4000/api/events
```

## GET /health

Response `200` `{ "status": "ok" }` or `503` `{ "status": "db_down" }`.

---

## POST /detections

Saves one scan of a page. The extension calls this after every scan.

Request:

```json
{
  "url": "http://localhost:4000/demo/shop.html",
  "pageTitle": "GadgetBazaar - Shop",
  "rulesVersion": 1,
  "detections": [
    {
      "id": "dpd-1764600000000-0",
      "category": "scarcity",
      "text": "Only 2 left in stock!",
      "confidence": 0.65,
      "reason": "Claims low stock or high demand to create pressure (matched \"only 2 left\")",
      "ruleId": "scarcity",
      "selector": "[data-dpd-id=\"dpd-1764600000000-0\"]"
    }
  ]
}
```

Response `201`:

```json
{
  "_id": "674c1f...",
  "url": "http://localhost:4000/demo/shop.html",
  "pageTitle": "GadgetBazaar - Shop",
  "rulesVersion": 1,
  "detections": [
    {
      "detectionId": "dpd-1764600000000-0",
      "category": "scarcity",
      "text": "Only 2 left in stock!",
      "confidence": 0.65,
      "reason": "...",
      "ruleId": "scarcity",
      "selector": "[data-dpd-id=\"dpd-1764600000000-0\"]"
    }
  ],
  "createdAt": "2026-12-01T15:00:00.000Z",
  "updatedAt": "2026-12-01T15:00:00.000Z"
}
```

Validation: `url` required, `detections` must be an array, each category must be valid.

## GET /detections?url=

Returns the last 50 scans, newest first. `url` is optional and filters by exact page URL.

```
GET /api/detections?url=http://localhost:4000/demo/shop.html
```

Response `200`: array of scan objects (same shape as above).

## POST /feedback

Request (feedback on a detection):

```json
{
  "detectionId": "dpd-1764600000000-3",
  "url": "http://localhost:4000/demo/shop.html",
  "pageTitle": "GadgetBazaar - Shop",
  "category": "fake_urgency",
  "text": "Hurry Curry: a 15-minute dinner recipe",
  "type": "incorrect",
  "confidence": 0.6,
  "ruleId": "fake_urgency",
  "rulesVersion": 1
}
```

Request (missed pattern):

```json
{
  "url": "http://localhost:4000/demo/shop.html",
  "category": "fake_urgency",
  "text": "Prices go up at midnight!",
  "type": "missed",
  "rulesVersion": 1
}
```

Request (wrong category):

```json
{
  "url": "http://localhost:4000/demo/shop.html",
  "category": "scarcity",
  "suggestedCategory": "fake_urgency",
  "text": "Deal ends when stock runs out",
  "type": "wrong_category",
  "rulesVersion": 1
}
```

Response `201`: the saved feedback with `"status": "pending"`.

Validation:
- `url`, `text`, `type`, `category` are required
- `type` must be `correct`, `incorrect`, `wrong_category` or `missed`
- `wrong_category` needs a `suggestedCategory` different from `category`
- `text` max 500 characters

## GET /feedback?status=

`status` is optional: `pending`, `approved` or `rejected`. Newest first.

```
GET /api/feedback?status=pending
```

Response `200`:

```json
[
  {
    "_id": "674c20...",
    "url": "http://localhost:4000/demo/shop.html",
    "category": "fake_urgency",
    "text": "Prices go up at midnight!",
    "type": "missed",
    "rulesVersion": 1,
    "status": "pending",
    "usedInVersion": null,
    "createdAt": "2026-12-01T15:02:00.000Z"
  }
]
```

## PATCH /feedback/:id/validate

Admin approves or rejects a pending feedback. **Only approved feedback is added to the dataset.**

Request:

```json
{ "action": "approve", "note": "Real urgency message" }
```

Response `200`:

```json
{
  "feedback": { "_id": "674c20...", "status": "approved", "reviewedAt": "...", "reviewNote": "Real urgency message" },
  "datasetItem": { "_id": "674c21...", "text": "Prices go up at midnight!", "label": "fake_urgency", "source": "feedback", "feedbackId": "674c20..." }
}
```

Dataset label after approval:

| Feedback type | Label |
|---|---|
| correct | detected category |
| incorrect | `none` |
| wrong_category | suggested category |
| missed | reported category |

Errors: `400` invalid id or action, `404` not found, `409` already reviewed.

## GET /dataset

Response `200`:

```json
{
  "count": 19,
  "items": [
    { "_id": "...", "text": "Prices go up at midnight!", "label": "fake_urgency", "source": "feedback", "feedbackId": "...", "addedAt": "..." },
    { "_id": "...", "text": "Only 3 left in stock", "label": "scarcity", "source": "seed", "addedAt": "..." }
  ]
}
```

## GET /rules/latest

The extension calls this before each scan.

Response `200`:

```json
{
  "version": 2,
  "rules": [
    {
      "id": "fake_urgency",
      "category": "fake_urgency",
      "weight": 0.6,
      "reason": "Uses urgency words or a countdown to rush the decision",
      "patterns": ["\\bhurry\\b", "offer ends", "prices go up at midnight"],
      "exclude": ["hurry curry: a \\d+-minute dinner recipe"]
    }
  ],
  "notes": ["Added pattern \"prices go up at midnight\" to fake_urgency"],
  "createdAt": "2026-12-01T15:10:00.000Z"
}
```

Rule fields:
- `patterns`: regex strings, case insensitive
- `exclude`: if any of these match, the rule is skipped for that text
- `weight`: base confidence
- `clickableOnly` (optional): only check links and buttons
- `needsAmount` (optional): text must also contain a price like `₹49`

## POST /rules/rebuild

Builds a new rules version from approved feedback that was not used before, then evaluates the old and new version on the full dataset.

Response `201`:

```json
{
  "version": 2,
  "notes": [
    "Added pattern \"prices go up at midnight\" to fake_urgency",
    "Excluded \"hurry curry: a \\d+-minute dinner recipe\" from fake_urgency"
  ],
  "oldMetric": { "version": 1, "precision": 0.9, "recall": 0.867, "f1": 0.883, "tp": 13, "fp": 1, "fn": 2, "evaluatedOn": 19 },
  "newMetric": { "version": 2, "precision": 1, "recall": 0.933, "f1": 0.966, "tp": 14, "fp": 0, "fn": 1, "evaluatedOn": 19 }
}
```

Error `400` if there is no new approved feedback.

## GET /metrics

Response `200`:

```json
[
  { "version": 1, "precision": 0.9, "recall": 0.867, "f1": 0.883, "tp": 13, "fp": 1, "fn": 2, "evaluatedOn": 19 },
  { "version": 2, "precision": 1, "recall": 0.933, "f1": 0.966, "tp": 14, "fp": 0, "fn": 1, "evaluatedOn": 19 }
]
```
