# Open Agentic Game Store — Locked Architecture Blueprint & GR Interview Guide

> **Hackathon**: [The Open Agentic Web Challenge (Cognizant / Devpost)](https://cognizant-agenticweb.devpost.com/)  
> **Submission Deadline**: January 11, 2027, 8:00 AM PST (16:00 UTC)  
> **Architecture Board**: [ideation-board.excalidraw](./ideation-board.excalidraw) (live canvas: `http://127.0.0.1:3000`)

---

## 1. Locked Architecture Summary

**Core Pitch**: Automate a real-world WhatsApp game top-up reseller business as a **4-origin, 100% static Open Agentic Web ecosystem** where visitors bring their own LLM/proxy (zero LLM cost for the seller), payments are verified via a grounded QRIS payment log (no brittle screenshot OCR), passwords are never collected, and a Reseller Dispatch Agent compares live independent Supplier Agent Sites cross-origin.

### Four Static HTTPS Origins (Cloudflare Pages, `Access-Control-Allow-Origin: *`)

| Origin | Path / Network | Purpose | Key Capabilities |
| :--- | :--- | :--- | :--- |
| **1. Main Site** (`store.pages.dev`) | `/` (`storefront.network.json`) | Public Customer Storefront (multi-agent: `concierge` front_man + `payment_verifier` sub-agent) | Retail catalog & bundle math, UID/Zone/Region validation, **anti-password chat guardrail**, sandbox QRIS invoice + "Simulate Paid" trigger, grounded QRIS payment log verification, live `#ORD` status tracker |
| **1. Main Site** (`store.pages.dev`) | `/reseller/` (`reseller.network.json`) | GR's Reseller Dispatch Desk (shares `localStorage` live queue with `/` + preloaded demo orders) | Protects wholesale prices & margins inside `/reseller/`, fans out cross-origin to Supplier Agent Sites via `allowed_peers` + visitor consent card, compares price/speed/stock, confirms irreversible wholesale buy, updates `#ORD` status back to `/` |
| **2. Supplier Alpha** (`supplier-alpha.pages.dev`) | `/` (`supplier_alpha.network.json` + `bridge/`) | Independent Supplier Agent Site | Fastest instant fulfillment (~1 min), slightly higher wholesale price |
| **3. Supplier Beta** (`supplier-beta.pages.dev`) | `/` (`supplier_beta.network.json` + `bridge/`) | Independent Supplier Agent Site ★ | Best overall value, fast (~2 min), healthy stock |
| **4. Supplier Gamma** (`supplier-gamma.pages.dev`) | `/` (`supplier_gamma.network.json` + `bridge/`) | Independent Supplier Agent Site | Cheapest listed price, partial out-of-stock (forces smart fallback!) |

### Non-Negotiable Principles & Spec Compliance
- **BYOK / Custom Proxy First**: Supports Otari, OpenRouter, and custom OpenAI-compatible proxies (LiteLLM, local Ollama) with zero keys leaked to partner sites.
- **Zero-Password Policy (MVP)**: Strictly **UID + Server/Zone ID** only. Both UI copy and agent instructions actively warn users and refuse pasted passwords/OTPs. *(Future roadmap note: 2-stage asymmetric Web Crypto Sealed Envelope with out-of-band `sly_data` handoff.)*
- **Sandboxed QRIS + Multi-Agent Verification**: Replaces WhatsApp screenshot spoofing with a structured sandbox QRIS invoice (`amount`, `ref_id`, expiry) and a dedicated `payment_verifier` sub-agent calling `website_check_qris_log` (catches unpaid, underpaid, or mismatched refs).
- **Stage 1 Conformance (`check_site.mjs`)**: Every site publishes valid `agent-manifest.json`, `.network.json`, `.well-known/`, CORS headers, grounded `website_*` actions, and explicit confirmation dialogs on irreversible actions (placing a paid order, executing a wholesale supplier purchase).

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

## 3. Solo MVP -> Friend Onboarding Checklist

### Milestone Gate (Finish Solo Before Inviting Friends)
- [ ] GR interview notes folded into the 3-game catalog, pricing, validation rules, and supplier scoring data.
- [ ] Rough shared design system (CSS tokens, layout shell for Storefront `/`, Dispatch Desk `/reseller/`, and compact Supplier cards).
- [ ] Working prototype MVP covering all 4 origins locally (`serve_site.mjs` on 4 ports/hosts):
  - [ ] Storefront `/` completes chat -> UID validation -> anti-password guardrail -> sandbox QRIS invoice -> "Simulate Paid" -> `payment_verifier` checks QRIS log -> order saved to `localStorage`.
  - [ ] `/reseller/` reads live order + demo seed -> queries all 3 cross-origin Supplier sites (`check_partner.mjs` passes) -> recommends winner -> confirms irreversible buy -> updates `#ORD` status visible back on `/`.
- [ ] `node conformance/check_site.mjs` passes locally (at least `--files-only` and live browser run).

### Decoupled Friend Roles (Once Prototype Gate Is Green)

| Role | Owns | Why Zero Merge Conflicts |
| :--- | :--- | :--- |
| **You (Lead Architect & Domain)** | HOCON agent networks, manifests, cross-origin `allowed_peers`/`bridge/`, `localStorage` & QRIS/supplier logic, Cloudflare Pages deploy | Core architecture stays tightly coherent |
| **Friend 1 — UI/UX Polish** | Visual polish, typography, responsive layouts, game cards, loading/status animations (*Design = 25% of score*) | Works in CSS/presentation templates without touching agent logic |
| **Friend 2 — Multi-Proxy QA** | Tests Otari, OpenRouter, and custom proxies/Ollama; runs `check_site.mjs` & `check_partner.mjs`; tries prompt-injecting passwords / fake QRIS refs | Files crisp bugs & edge-case reports |
| **Friend 3 — Storytelling & Video** | Devpost write-up, annotated screenshots, and punchy **<2-minute live browser demo video** | Zero codebase overlap |