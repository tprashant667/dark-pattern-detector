# Architecture

## Overview

```mermaid
flowchart LR
    subgraph Browser
        Page[Web page]
        Detector[detector.js<br/>injected on scan]
        Popup[Popup<br/>popup.js]
        BG[Service worker<br/>background.js]
        Store[(chrome.storage<br/>rules cache)]
    end

    subgraph Server[Node.js + Express]
        API[REST API /api]
        Engine[rulesEngine.js<br/>rebuild + evaluate]
        Admin[Admin page /admin]
    end

    DB[(MongoDB)]

    Popup -- "1. Scan" --> Detector
    Detector -- "reads DOM, highlights" --> Page
    Detector -- "detections" --> Popup
    Popup -- "messages" --> BG
    BG -- "GET /rules/latest" --> API
    BG -- "POST /detections, /feedback" --> API
    BG <--> Store
    API <--> DB
    Admin -- "approve / reject" --> API
    API -. "new feedback (SSE)" .-> Admin
    Admin -- "rebuild" --> Engine
    Engine -- "new RuleVersion + Metric" --> DB
```

## Components

**Extension (Manifest V3, plain JS)**

- `popup.js` - UI. On "Scan" it injects `highlight.css` and `detector.js` into the active tab with `chrome.scripting`, then runs the scan with the current rules. Shows the summary, the list and the feedback buttons.
- `detector.js` - runs inside the page. Collects visible elements with short text, tests every rule, keeps only the smallest matching element, checks if time values change (live countdown), adds outlines and badges with a tooltip.
- `background.js` - service worker. All network calls go through it. It gets the latest rules from the backend and caches them in `chrome.storage.local`. If the backend is down it uses the cache or the bundled `rules.default.js`.

Permissions are only `activeTab`, `scripting`, `storage` plus `http://localhost:4000/*`. There is no `<all_urls>` and no content script running on every site. The script is injected only when the user clicks Scan.

**Backend (Node.js + Express + Mongoose)**

| Collection | What it stores |
|---|---|
| detections | every scan: url, title, rules version, list of detections |
| feedbacks | user feedback with status pending / approved / rejected |
| datasetitems | validated text + label (category or `none`) |
| ruleversions | rules v1, v2, ... with notes about what changed |
| metrics | precision, recall, F1 per rules version |

Indexes: `detections (url, createdAt)` for history by page, `feedbacks (status, createdAt)` for the admin list, and `feedbacks (status, usedInVersion)` for the rebuild query.

**Security**

- Admin routes (list feedback, validate, dataset, detection history, rebuild) need a JWT from `POST /api/auth/login`. Credentials come from env variables and are compared in constant time.
- Public routes used by the extension are rate limited.
- All request bodies are validated (required fields, enums, max lengths) before touching the database.
- The extension and admin page never put page or user text into `innerHTML`, only `textContent`.

**Startup**

The server checks that all required env variables are set, connects to MongoDB, seeds rules v1 and the starter dataset on the first start, and shuts down cleanly on `SIGTERM`. `GET /api/health` reports whether the database is reachable.

## Feedback loop

```mermaid
flowchart TD
    A[User gives feedback in popup] --> B[(Feedback: pending)]
    B --> C{Admin review}
    C -- reject --> D[Rejected, ignored]
    C -- approve --> E[(DatasetItem)]
    E --> F[Rebuild]
    F --> G[New RuleVersion]
    F --> H[Evaluate old and new version on dataset]
    H --> I[(Metric per version)]
    G --> J[Extension loads latest rules on next scan]
```

1. User marks a detection as correct, incorrect or wrong category, or reports a missed pattern. It is saved as `pending` with the url, text, category, confidence, rule id and rules version.
2. Admin approves or rejects it. Nothing goes into the dataset without approval, so random or spam feedback can not change the rules.
3. Approved feedback becomes a dataset item. Label is the category, or `none` for an incorrect detection.
4. Rebuild takes approved feedback not used in an earlier version:
   - missed: the text becomes a new pattern for that category (lowercased, special characters escaped, every number replaced by `\d+`)
   - incorrect: the text (same conversion) is added to the rule's exclude list; if one rule gets 2 or more incorrect reports, its weight goes down by 0.1
   - wrong category: excluded from the old category and added to the suggested one
5. The old and new versions are both evaluated on the same full dataset using the same text matching as the extension. Results are saved as metrics so they can be compared.
6. The extension asks for `/rules/latest` before every scan, so the new version is used right away.

## Detection logic

| Category | Signal | Extra |
|---|---|---|
| Fake urgency | words like hurry, offer ends, limited time; time like `00:14:59` | +0.3 if the time changes within 1.2 s (live countdown) |
| Scarcity | only N left, N people viewing, selling fast | |
| Confirmshaming | "No thanks, I ...", "I don't want ..." | only on links and buttons, +0.15 |
| Hidden costs | convenience / platform / handling fee | must have an amount like ₹49 next to it |
| Forced action | sign up to see, create an account to continue | |

Confidence = rule weight + extra signals, max 0.99.
