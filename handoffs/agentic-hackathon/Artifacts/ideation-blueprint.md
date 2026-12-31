# Open Agentic Game Store — Locked Architecture Blueprint & GR Interview Guide

> **Hackathon**: [The Open Agentic Web Challenge (Cognizant / Devpost)](https://cognizant-agenticweb.devpost.com/)  
> **Submission Deadline**: January 11, 2027, 8:00 AM PST (16:00 UTC)  
> **Architecture Board**: [ideation-board.excalidraw](./ideation-board.excalidraw) (live canvas: `http://127.0.0.1:3000`)  
> **Lo-Fi PRD**: [prd-lofi.md](./prd-lofi.md)

---

## 1. Locked Architecture Summary (Unified Single-Flow + Midtrans Sandbox Backend)

**Core Pitch**: Automate a real-world WhatsApp game top-up reseller business as a **4-origin Open Agentic Web ecosystem**. Customers experience one clean, button-driven top-up storefront (**zero chatbot friction required**; collapsible Agent Drawer kept for `check_site.mjs` conformance and power overrides). All **agent networks execute strictly in the visitor's browser** on the visitor's BYOK/proxy key, while a lightweight **Cloudflare Pages Functions / Workers backend (KV/D1)** securely proxies the **Midtrans Sandbox Core API** for real QRIS generation, payment-status checks, refunds, and persistent stock/order state.

*(Per the Open Agentic Web spec/FAQ, having a backend server for payment/booking/persistence is explicitly allowed — only the agent runtime and BYOK LLM key must remain in the browser.)*

### Four HTTPS Origins (Cloudflare Pages, `Access-Control-Allow-Origin: *`)

| Origin | Network / Backend | Role | Key Capabilities |
| :--- | :--- | :--- | :--- |
| **1. Main Storefront** (`store.pages.dev`) | `storefront.network.json` (**3 browser agents**: `concierge_agent` `front_man`, `payment_verifier`, `supplier_router_agent`) + **Cloudflare Worker (`functions/api/*` + KV/D1)** | Public **Implicit Storefront UI** + Live Fulfillment Pipeline + Collapsible Agent Drawer | Normal game cards/UID/Midtrans QRIS UI + optional zero-key guided walkthrough + BYOK/custom proxy; **UID-only anti-password guardrail**; Concierge requests real **Midtrans Sandbox QRIS** & verifies settlement via Worker API; cross-origin fan-out via `allowed_peers` + visitor consent card; deterministic best-supplier selector + stockout protection/refund; **Web Crypto SHA-256 receipt** |
| **2. Supplier Alpha** (`supplier-alpha.pages.dev`) | `supplier_alpha.network.json` + `bridge/` | Independent Supplier Agentic Website | Fastest instant fulfillment (~1 min), slightly higher wholesale price (`read`: stock/quote; `irreversible write`: wholesale buy scoped to Storefront origin) |
| **3. Supplier Beta ★** (`supplier-beta.pages.dev`) | `supplier_beta.network.json` + `bridge/` | Independent Supplier Agentic Website | Best overall value, fast (~2 min), healthy stock |
| **4. Supplier Gamma** (`supplier-gamma.pages.dev`) | `supplier_gamma.network.json` + `bridge/` | Independent Supplier Agentic Website | Cheapest listed price, partial out-of-stock / stale quote (proves deterministic fallback!) |

### Lightweight Backend: Midtrans Sandbox Core API (Cloudflare Worker)
`MIDTRANS_SERVER_KEY` lives **exclusively** in Cloudflare environment secrets (never exposed to browser JS or LLM prompts). Conversely, the visitor's **BYOK LLM API key** stays **exclusively** in the browser (never sent to the Worker or suppliers).

| Worker Endpoint | Midtrans Sandbox Upstream | Purpose |
| :--- | :--- | :--- |
| `POST /api/qris/create` | `POST /v2/charge` (`payment_type: "qris"`) | Creates real Midtrans Sandbox QRIS charge; returns `order_id`, `gross_amount`, `expiry_time`, and scannable QR image URL (`actions[0].url`) |
| `GET /api/qris/status?order_id=...` | `GET /v2/{order_id}/status` | Deterministic check: verifies `transaction_status === "settlement"` and exact `gross_amount` (catches pending/expired/underpaid/mismatched) |
| `POST /api/qris/refund` (or `/cancel`) | Midtrans Sandbox refund / cancel endpoint | Handles post-payment total stockout refunds safely, persisting status in KV/D1 and returning data for a **SHA-256 Refund Receipt** |
| `POST /api/demo/reset-stock` | KV/D1 internal state | Safeguard so judges never hit an empty store after another judge depletes demo stock (plus optional scheduled auto-restock) |

- **Live Judge Testing:** Pair the real QRIS code with a direct link to the **Midtrans Sandbox QRIS Simulator** (`https://simulator.sandbox.midtrans.com/v2/qris/index`) so judges can pay the exact generated QR live, alongside a clearly labelled **Zero-Key Guided Walkthrough** mode for instant 15-second skimming.
- **Persistent State:** Orders, settlement status, refund records, and atomic supplier stock live in **Cloudflare KV/D1** (never-sleeping free tier, zero cold-start failures during Jan 11–18 judging).

### Single-Flow Execution Pipeline
1. **Customer Orders & Requests QRIS** — Selects game/pack, enters UID/Server/Region (zero passwords), confirms irreversible order; `Concierge` calls `POST /api/qris/create` to display a real **Midtrans Sandbox QRIS** code (with copyable QR URL + Simulator link).
2. **Concierge Agent (`front_man`) → Payment Verifier (Sub-Agent)** — Polls/checks `GET /api/qris/status` deterministically (`settlement` + exact `gross_amount`).
3. **Supplier Router Agent (Sub-Agent)** — Calls all 3 external Supplier Agentic Websites cross-origin (after visitor consent card) via shared silent reads (`bridge/` hidden iframes) to collect live pricelists, stock, and delivery speed.
4. **Code Decides Best & Executes Confirmed Buy** — Deterministic JS filters out out-of-stock/stale quotes and selects the winning supplier (`Supplier Beta ★`), gates the irreversible wholesale purchase behind explicit confirmation (model explains, code decides).
5. **Concierge Notifies Customer** — Marks order **DONE** (or handles stockout recovery below), displays the live step-by-step fulfillment trace, and issues a verifiable **Web Crypto SHA-256 receipt** pinning Midtrans `order_id`/QRIS ref + verified UID + winning supplier quote (or refund record).

### Three Stockout Recovery Scenarios
1. **Partial Stockout (1–2 Suppliers Out, Another Available):** Mute/strikethrough out-of-stock supplier (`Out of Stock — Skipped`), auto-select `Supplier Beta ★`, show calm note: *"Supplier Gamma was out of stock — automatically rerouted to Supplier Beta at no extra cost to you."*
2. **Total Stockout *Before* Payment:** Disable checkout CTA for that SKU and let `Concierge` surface a smart 1-click alternative (e.g., `2 × 172 Diamonds` or `1 × Weekly Diamond Pass`).
3. **Total Stockout *After* Midtrans QRIS Payment (Race Condition):** Show an amber **"Payment Safe — Stockout Protection"** card with 3 clear CTAs:
   - **Swap to In-Stock Equivalent Bundle** *(primary if available)*
   - **Instant Full Refund** *(calls `/api/qris/refund`, marks `REFUNDED`, emits **Web Crypto SHA-256 Refund Receipt**)*
   - **Re-Check Suppliers** *(retries all 3 origins against live backend stock)*

### Non-Negotiable Principles & Spec Compliance
- **Code Decides, Model Explains**: Deterministic JS executes UID/region validation, bundle math, Midtrans payment verification, supplier ranking/fallback, and SHA-256 receipt hashing — the LLM never guesses prices or fakes payment confirmation.
- **Zero-Key Guided Walkthrough + Full BYOK/Proxy**: Judges can click through a labelled deterministic demo before pasting a key, and run the full live agent network with Otari, OpenRouter, or custom OpenAI-compatible proxies (LiteLLM, local Ollama). Keys never leave the browser or leak to the Worker or supplier sites.
- **Zero-Password Policy (MVP)**: Strictly **UID + Server/Zone ID** only. Both UI copy and agent instructions actively warn users and refuse pasted passwords/OTPs. *(Post-MVP stretch note: 2-stage asymmetric Web Crypto Sealed Envelope with out-of-band `sly_data` handoff.)*
- **Stage 1 Conformance (`check_site.mjs`)**: Every site publishes valid `agent-manifest.json`, `.network.json`, `agent-mcp.json`, `.well-known/`, `bridge/`, CORS headers, grounded `website_*` actions, and explicit confirmation dialogs on irreversible actions.

### Competitive Context (Checked Against 316 Submissions in `agentic_websites.md`)
- **0 / 316** existing submissions cover game top-ups, digital vouchers, Midtrans/QRIS payment verification, or a multi-supplier top-up routing network — completely unclaimed niche.
- *(Travel planner alternative was explicitly ruled out: heavily crowded with `TripSteward`+`CityGlide`+`MetroPass`, `TripMesh`, `Trip Relay`, `WayWeave`, and `Lantern Lane`.)*

### Initial 3-Game Catalog (Refine After GR Interview)
1. **Mobile Legends (MLBB)** — `User ID + Zone ID` validation + bundle math (Weekly Diamond Pass vs. raw diamond packs).
2. **Valorant** — `RiotID#Tag` format validation + region lock warning (APAC/ID vs. NA/EU).
3. **Genshin Impact** — 9-digit `UID` with auto-server detection from first digit (`8` = Asia, `6` = America, `7` = Europe) + Welkin stacking rule.

---

## 2. 10-Minute GR Interview Guide (Mom Test Format)

Goal: gather **concrete facts and past stories** from real orders — no opinions, no hypotheticals, and no "what would you want automated?" questions.

### A. Real Games, SKUs & Actual Prices (From Recent Orders) (2.5 min)
1. Looking at your **last ~20 completed orders**, which **3 games** and **specific packs/passes** actually came up most often?
2. For a couple of those recent orders, what **exact price did you charge the buyer**, and what **exact wholesale price did you pay the supplier**? *(Gives real margin numbers without asking for guesses.)*
3. Tell me about the **last time a buyer picked the wrong pack** and you suggested a different one (e.g., Weekly Pass vs. raw diamonds). What did they ask for, and what did you send them instead?

### B. Real Validation & Failed/Stuck Order Stories (2.5 min)
4. Show or walk me through the **last order where the top-up failed, got delayed, or went to the wrong account**. What ID/server/region details did the buyer send, and what happened?
5. Think back to the **last time someone asked for a "via-login" (password) top-up**. How did the chat actually play out from first message to finish (or refusal)?

### C. How You Actually Picked Suppliers Last Time (2.5 min)
6. Walk me through the **last time you did NOT pick your cheapest supplier**. Which suppliers did you check, what happened (out of stock, maintenance, slow queue, deposit balance, cut-off time), and which one did you buy from?
7. When a supplier runs out of stock or slows down mid-order, **what do you physically do step by step** right now?

### D. Day-to-Day Operating Walkthrough (2.5 min)
8. Walk me **message-by-message through your last 3 real WhatsApp orders**, from the buyer's first ping until you sent the "done" message. *(Note exact copy-pastes, tabs/apps opened, and how you confirm payment settled.)*
9. Tell me about the **last time you were busy, asleep, or away from your phone** when an order came in. How long did the buyer wait, and what happened when you finally saw it?
10. What **tools, sheets, notes, or supplier dashboards** do you currently keep open side by side while fulfilling orders?

---

## 3. Solo Functional MVP -> 4-Person Squad Plan

### Solo Milestone Gate ("Ugly But Working" — Do Not Over-Polish CSS Solo)
- [ ] GR interview notes folded into the 3-game catalog, real spreads, validation rules, and supplier scoring/fallback data.
- [ ] Cloudflare Worker / Pages Functions wired to **Midtrans Sandbox Core API** (`/api/qris/create`, `/api/qris/status`, `/api/qris/refund`, `/api/demo/reset-stock` + KV/D1).
- [ ] Barebones functional **Origin 1 Storefront** + **3 local Supplier stubs** (`serve_site.mjs` on 4 distinct hostnames/ports):
  - [ ] Implicit UI order -> UID check & anti-password guardrail -> real Midtrans Sandbox QRIS -> `payment_verifier` checks settlement -> `supplier_router_agent` calls all 3 cross-origin Supplier sites (`check_partner.mjs` passes) -> deterministic code selects winner (skipping Gamma out-of-stock) OR triggers stockout recovery/refund -> SHA-256 receipt displayed.
  - [ ] Collapsible Agent Drawer works with BYOK/custom proxy and passes `node conformance/check_site.mjs` locally.

### Exact 4-Person Squad Roles (Zero Merge Conflicts)

| Member | Skillset | Owns | Direct Judging Impact |
| :--- | :--- | :--- | :--- |
| **You (Lead Architect & Domain)** | Domain + Architecture | GR interview, catalog/validation/stockout rules, core `storefront.network.json` (3 agents), CF Worker + Midtrans Sandbox integration, deterministic scoring & SHA-256 receipt logic, final integration | *Quality of Idea (25%)* + *Tech (25%)* |
| **Friend 1** | **UI/UX Designer** | Visual identity, design tokens, responsive storefront, Midtrans QRIS panel, live Fulfillment Pipeline bar, stockout protection & receipt UI | *Design (25%)* — turns functional MVP into a real product |
| **Friend 2** | **Tech** | Builds & deploys the **3 independent Supplier Agentic Websites** (`alpha`, `beta`, `gamma`, separate folders/origins, `bridge/`, CORS `_headers`), multi-proxy QA (Otari/OpenRouter/Ollama), `check_partner.mjs` & `check_site.mjs` automation *(+ stretch: forkable reseller kit)* | *Tech (25%)* + *Potential Impact (25%)* |
| **Friend 3** | **Videographer (+ learning tech)** | First-time-user QA on the functional MVP, parallel 120s beat-by-beat storyboard/script/demo-prompt dry runs, Devpost write-up & `docs/agentic_websites.md` PR, motion overlays & pro-grade **<2-min live browser demo video** | *Pitch & Storytelling* |
