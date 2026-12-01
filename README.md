# Dark Pattern Detector

A Chrome extension (Manifest V3) that finds dark patterns on the current web page, highlights them with a reason and a confidence score, and lets users give feedback. Feedback goes to a Node.js backend where an admin reviews it. Only approved feedback is added to the dataset, and the dataset is used to build a new, better version of the detection rules. Each rules version is measured (precision / recall / F1) so the improvement can be shown.

## Features

- Scan the active tab on demand
- 5 categories: Fake Urgency, Scarcity, Confirmshaming, Hidden Costs, Forced Action
- For every detection: category, text, confidence, reason
- Highlights on the page with a badge, hover or click the badge to see the reason
- Page summary (count per category) in the popup, click an item to scroll to it
- Live countdown check: a timer that changes during the scan gets a higher confidence
- Feedback: Correct / Incorrect / Wrong category / Report a missed pattern (selected text on the page is pre-filled)
- Every scan and feedback is stored in MongoDB with page and rules metadata
- Admin page to approve or reject feedback, view the dataset, rebuild rules and compare metrics
- Rules are versioned (v1, v2, ...), the extension always uses the latest one and falls back to a cached or bundled copy when the server is down

## Tech stack

| Part | Tech |
|---|---|
| Extension | Manifest V3, HTML, CSS, vanilla JavaScript (no build step) |
| Backend | Node.js, Express 5 |
| Database | MongoDB with Mongoose |
| Detection | Rule based (regex + DOM checks) |
| Admin | Plain HTML + JS served by Express |

**Why Node.js instead of FastAPI:** the assignment suggests FastAPI but allows alternatives. Node.js/Express is the stack I use in production, and using JavaScript for both the extension and the backend means the matching logic is the same code style on both sides (the backend evaluator uses the same rule format and matching as `detector.js`). One developer can own the whole system.

## Folder structure

```
dark-pattern-detector/
├── extension/          Chrome extension (load unpacked from here)
│   ├── manifest.json
│   ├── background.js   service worker, all API calls, rules cache
│   ├── rules.default.js  v1 rules bundled as fallback
│   ├── detector.js     injected into the page: scan + highlight
│   ├── highlight.css
│   ├── popup.html / popup.js / popup.css
│   └── icons/
├── backend/
│   ├── server.js
│   ├── .env.example
│   ├── models/         Detection, Feedback, DatasetItem, RuleVersion, Metric
│   ├── routes/         detections, feedback, dataset, rules, metrics
│   ├── services/rulesEngine.js   rebuild + evaluation
│   └── seed/           rules_v1.json, starter_dataset.json, seed.js
├── admin/              admin page, served at /admin
├── demo-site/          test shop with dark patterns, served at /demo
└── docs/               architecture.md, api.md, screenshots/
```

## Setup

You need Node.js 18+ and a MongoDB database (local MongoDB or a free MongoDB Atlas cluster).

### 1. Backend

```bash
cd backend
npm install
cp .env.example .env      # on Windows: copy .env.example .env
```

Edit `.env` and set your `MONGO_URI`, for example:

```
MONGO_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/dark_patterns
PORT=4000
```

Start the server:

```bash
npm start
```

On the first start it seeds rules v1, a starter dataset of 17 labelled sentences and the baseline metric for v1.

- Demo shop: http://localhost:4000/demo/shop.html
- Checkout: http://localhost:4000/demo/checkout.html
- Admin: http://localhost:4000/admin
- API docs (Swagger UI): http://localhost:4000/api-docs (raw spec at `/api-docs.json`)

### 2. Extension

1. Open `chrome://extensions`
2. Turn on **Developer mode**
3. Click **Load unpacked** and select the `extension` folder
4. Pin the extension and open the demo shop

## Demo walkthrough

1. Open http://localhost:4000/demo/shop.html and wait a second for the newsletter popup.
2. Click the extension icon, then **Scan this page**. Elements are outlined and listed in the popup with a summary at the top.
3. Hover a badge on the page (or read the popup) to see the reason and confidence. The countdown timer gets a high confidence because it changes during the scan.
4. Notice the mistakes of v1:
   - "Hurry Curry: a 15-minute dinner recipe" (a blog title) is flagged as Fake Urgency, click **Incorrect**
   - "Prices go up at midnight!" is not detected. Select it on the page, open the popup, use **Report a missed pattern** with category Fake Urgency
5. Open http://localhost:4000/admin. Both items are in the pending list (also visible at `GET /api/feedback?status=pending`).
6. Approve both. The dataset count goes up.
7. Click **Rebuild rules from dataset**. Rules v2 is created and the metrics table shows v1 and v2 on the same dataset.
8. Go back to the shop, reload and scan again. The popup shows "Rules version 2", the missed message is now detected and the blog title is not flagged anymore.

## Screenshots

Screenshots are in [docs/screenshots](docs/screenshots).

| | |
|---|---|
| ![Scan result](docs/screenshots/popup-scan.png) | ![Highlights](docs/screenshots/page-highlights.png) |
| ![Admin review](docs/screenshots/admin-review.png) | ![Metrics v1 vs v2](docs/screenshots/admin-metrics.png) |

## How detection works

Each rule has a category, a list of regex patterns, an exclude list, a weight and a reason. `detector.js`:

1. Collects visible elements (`p, span, div, li, a, button, label, small, strong, h1-h6, td`) whose text is 200 characters or less
2. Tests each rule. Confirmshaming rules only run on links and buttons. Hidden cost rules need a price next to the fee word.
3. If a parent and a child match the same category, only the child is kept
4. Elements with a time like `00:14:59` are read again after 1.2 seconds. If the text changed it is a live countdown and confidence goes up by 0.3
5. Confidence = weight + bonuses, max 0.99

More details: [docs/architecture.md](docs/architecture.md). API reference: [docs/api.md](docs/api.md), or the interactive Swagger UI at `/api-docs` when the server is running.

## Feedback validation and rebuild

- All feedback is saved as `pending`. It is never used before an admin approves it.
- Approved feedback becomes a dataset item. Incorrect detections are labelled `none`.
- Rebuild uses only approved feedback that was not used in an earlier version:
  - missed: text becomes a new pattern
  - incorrect: text is added to the rule's exclude list, and if one rule gets 2+ incorrect reports its weight is lowered
  - wrong category: moved from the old category to the suggested one
- Old and new versions are evaluated on the same dataset, results are stored per version.

## Limitations

- Rule based only. It finds known phrases and simple signals, it does not understand meaning. New wording is missed until someone reports it.
- English text only.
- Rebuild adds the exact reported text as a pattern, it does not generalise to similar sentences.
- Evaluation is text level (sentence + label). It does not check DOM signals like the live timer or clickable elements.
- Hidden costs are detected by fee words on the page; it does not compare the product page price with the checkout total.
- Single page apps: the scan sees the DOM at the moment you click Scan. Content loaded later needs a new scan.
- The admin page has no login. It is meant to run locally.
- The backend URL is fixed to `http://localhost:4000`.
- Badges are positioned over the page and can overlap on very crowded layouts.

## Future improvements

- Train a small text classifier (for example TF-IDF + logistic regression) on the validated dataset and combine it with the rules
- Use an LLM to write better explanations for each detection
- Compare prices between product page and checkout for hidden costs
- Admin login and roles, plus reviewer agreement before approval
- Configurable backend URL in an options page
- MutationObserver to rescan dynamic pages
- Firefox / Edge builds and a Chrome Web Store release
