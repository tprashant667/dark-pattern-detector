# Dark Pattern Detector

A Chrome extension (Manifest V3) that finds dark patterns on the current web page, highlights them with a reason and a confidence score, and lets users give feedback. Feedback goes to a Node.js backend where an admin reviews it. Only approved feedback is added to the dataset, and the dataset is used to build a new, better version of the detection rules. Each rules version is measured (precision / recall / F1) so the improvement can be shown.

## Implemented features

- Scan the active tab on demand
- 5 categories: Fake Urgency, Scarcity, Confirmshaming, Hidden Costs, Forced Action
- For every detection: category, text, confidence, reason
- Highlights on the page with a badge, hover or click the badge to see the reason
- Page summary (count per category) in the popup, click an item to scroll to it
- Clear button removes all highlights from the page
- Live countdown check: a timer that changes during the scan gets a higher confidence
- Feedback: Correct / Incorrect / Wrong category / Report a missed pattern (selected text on the page is pre-filled)
- Every scan and feedback is stored in MongoDB with page and rules metadata
- Admin page (JWT login) to approve or reject feedback, view the dataset, rebuild rules and compare metrics
- New feedback shows up on the admin page live, without a refresh (Server-Sent Events)
- Rules are versioned (v1, v2, ...), the extension always uses the latest one and falls back to a cached or bundled copy when the server is down
- Swagger UI for all APIs, request validation, rate limiting on public write APIs
- Unit tests and a GitHub Actions CI pipeline

## Tech stack

| Part | Tech |
|---|---|
| Extension | Manifest V3, HTML, CSS, vanilla JavaScript (no build step) |
| Backend | Node.js, Express 5 |
| Database | MongoDB with Mongoose |
| Detection | Rule based (regex + DOM checks) |
| Admin | Plain HTML + JS served by Express, JWT auth |
| API docs | OpenAPI 3 + Swagger UI |
| Testing / CI | `node:test` (built in, no extra library), GitHub Actions |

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
│   ├── middleware/     JWT auth, rate limits
│   ├── services/rulesEngine.js   rebuild + evaluation
│   ├── validators.js   request body validation
│   ├── swagger.js      OpenAPI spec
│   ├── tests/          unit tests
│   └── seed/           rules_v1.json, starter_dataset.json, seed.js
├── admin/              admin page, served at /admin
├── demo-site/          test shop with dark patterns, served at /demo
├── docs/               architecture.md, api.md, screenshots/
└── .github/workflows/  CI: tests and syntax checks
```

## Setup

You need Node.js 18+ and a MongoDB database (local MongoDB or a free MongoDB Atlas cluster).

### 1. Backend

```bash
cd backend
npm install
cp .env.example .env      # on Windows: copy .env.example .env
```

Edit `.env`:

```
MONGO_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/dark_patterns
PORT=4000
ADMIN_USERNAME=admin
ADMIN_PASSWORD=<your password>
JWT_SECRET=<long random string>
```

The server refuses to start if any of these are missing.

Start the server:

```bash
npm start
```

On the first start it seeds rules v1, a starter dataset of 17 labelled sentences and the baseline metric for v1.

- Demo shop: http://localhost:4000/demo/shop.html
- Checkout: http://localhost:4000/demo/checkout.html
- Admin: http://localhost:4000/admin
- API docs (Swagger UI): http://localhost:4000/api-docs (raw spec at `/api-docs.json`)
- Health check: http://localhost:4000/api/health

### Run tests

```bash
cd backend
npm test
```

18 unit tests cover rule matching, evaluation metrics, the rebuild logic (including "v2 scores better than v1" on the demo feedback), request validation, and a check that the extension's bundled rules match the backend v1 seed.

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
5. Open http://localhost:4000/admin and log in. Both items are in the pending list (also visible at `GET /api/feedback?status=pending` with the admin token).
6. Approve both. The dataset count goes up.
7. Click **Rebuild rules from dataset**. Rules v2 is created and the metrics table shows v1 and v2 on the same dataset.
8. Go back to the shop, reload and scan again. The popup shows "Rules version 2", the missed message is now detected and the blog title is not flagged anymore.

## Demo video

The full workflow (scan, highlights, feedback, MongoDB, admin review, rebuild, metrics, re-scan), about 11 minutes in two parts.

**Part 1:** scan, highlights, reason and confidence, feedback

https://github.com/user-attachments/assets/1bfc8098-fa4b-4fb8-b0ae-a8f072966b75

**Part 2:** MongoDB, admin review, rebuild, metrics v1 vs v2, re-scan

https://github.com/user-attachments/assets/1aeaf466-e768-44ee-920a-4511c97d6a85

The same video and the screenshots are also on [Google Drive](https://drive.google.com/drive/folders/1cO1gnWlPxoztrvTSaKXZl1BazfSlyiFA).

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
  - missed: text becomes a new pattern (numbers are made generic, so "Only 2 left" also matches "Only 5 left")
  - incorrect: text is added to the rule's exclude list (numbers made generic, so a rejected timer like `00:14:37` is skipped at every second), and if one rule gets 2+ incorrect reports its weight is lowered
  - wrong category: moved from the old category to the suggested one
- Old and new versions are evaluated on the same dataset, results are stored per version.

## Design decisions

- **Inject on demand instead of a content script on every site.** `activeTab` + `scripting` means the extension can only read a page after the user clicks Scan. No `<all_urls>` permission, nothing runs in the background on sites the user visits.
- **All network calls from the service worker.** The page never talks to the backend, so page CSP or scripts can not interfere, and the API URL is in one place.
- **Same rule format and matching on both sides.** The backend evaluates rules with the same logic as `detector.js`, so the metrics measure what the extension really does. A test fails if the bundled fallback rules drift from the v1 seed.
- **Validation gate before the dataset.** Feedback is `pending` until an admin approves it. Rejected or unreviewed feedback never reaches the dataset or the rules.
- **Rebuild is a pure function.** `applyFeedback(oldRules, feedback)` returns new rules and change notes without touching the database, which makes it easy to unit test. `rebuild()` only does the DB reads and writes around it.
- **Fair comparison.** On every rebuild, the old and new versions are evaluated on the same, current dataset.
- **Feedback is used once.** Each approved item stores `usedInVersion`, so running rebuild twice does not apply the same change twice.
- **Server-Sent Events for live admin updates.** Updates only go from server to admin, so SSE is enough and needs no extra library (WebSocket would be two-way). The stream is read with `fetch` so the JWT stays in the header and never appears in a URL or server log. Connections are kept in memory, which is fine for one server; with several servers it would need Redis pub/sub.
- **Public vs admin APIs.** The extension only needs to post scans and feedback and read rules, so those are public (with rate limits). Reading feedback, approving and rebuilding need an admin JWT.

## Limitations

- Rule based only. It finds known phrases and simple signals, it does not understand meaning. New wording is missed until someone reports it.
- English text only.
- Only text in the DOM is read. Text inside images or banners is not detected, and text that a site loads only after clicking "more" needs a new scan after expanding it. The scanner never clicks anything on the page.
- Elements with more than 200 characters of text are skipped (to avoid highlighting whole sections), so a phrase inside one long paragraph without child elements can be missed.
- Rebuild turns the reported text into a pattern (lowercase, numbers made generic). It does not generalise to sentences with different wording.
- Evaluation is text level (sentence + label). It does not check DOM signals like the live timer or clickable elements.
- Hidden costs are detected by fee words on the page; it does not compare the product page price with the checkout total.
- Single page apps: the scan sees the DOM at the moment you click Scan. Content loaded later needs a new scan.
- Single admin account from env variables, no user management or roles.
- Extension API calls are not authenticated (anyone could post feedback), but feedback has no effect until an admin approves it, and write APIs are rate limited.
- The backend URL is fixed to `http://localhost:4000`.
- Badges are positioned over the page and can overlap on very crowded layouts.
- Because numbers are made generic, an approved "incorrect" report on a time like `00:14:37` excludes every time value from that category, not only that one timer. The admin has to keep this in mind when approving.
- Live admin updates keep the open connections in the server's memory, so they work with a single backend instance only.

## Future improvements

- Train a small text classifier (for example TF-IDF + logistic regression) on the validated dataset and combine it with the rules
- Use an LLM to write better explanations for each detection
- Compare prices between product page and checkout for hidden costs
- Multiple admin users with roles, plus agreement from 2 reviewers before approval
- Configurable backend URL in an options page
- A signed per-install token for the extension, so rate limits and bans can work per client instead of per IP
- OCR to read text inside images and banners
- Redis pub/sub for live admin updates when running more than one backend instance
- MutationObserver to rescan dynamic pages
- Firefox / Edge builds and a Chrome Web Store release
