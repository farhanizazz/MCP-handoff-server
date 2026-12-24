# Handoff: Open Agentic Game Store

**Status:** Ideation & architecture locked  
**Next Step:** Run the 10-minute Mom Test GR interview → build rough design system & 4-origin local MVP solo → onboard friends → deploy & ship before deadline.

---

## 1. Project Overview

- **Hackathon:** [The Open Agentic Web Challenge (Cognizant / Devpost)](https://cognizant-agenticweb.devpost.com/)
- **Submission Deadline:** **January 11, 2027, 8:00 AM PST (16:00 UTC)** (Judging: Jan 11–18; Winners: ~Jan 19)
- **Workspace:** `c:\Projects\Agentic Hackathon`
- **Local Artifacts:**
  - `ideation-blueprint.md` — locked architecture spec, Mom Test GR interview guide, solo MVP gate & friend roles
  - `ideation-board.excalidraw` — finalized 4-origin architecture blueprint diagram (previous password-pipeline sketch preserved on Excalidraw server snapshot `before-final-blueprint`)
  - Reference repo README: `c:\Projects\...\README.md` (`cognizant-ai-labs/agentic-web`, MVP Profile 0.2/0.3)
- **Core Pitch:** Automate a real-world WhatsApp game top-up reseller business (modeled after a GR / Guiding Resource who runs this part-time) as a **4-origin, 100% static Open Agentic Web ecosystem**. Visitors bring their own LLM/proxy (zero LLM cost to the seller), payments are verified via a grounded sandbox QRIS payment log (no brittle screenshot OCR), passwords are never collected, and a Reseller Dispatch Agent compares live independent Supplier Agent Sites cross-origin.

---

## 2. Hackathon Judging & Spec Constraints

- **Stage 1 (Pass/Fail):** Judges run `node conformance/check_site.mjs https://your-site.example/` against every live submission. Must satisfy:
  - Valid publicly accessible `agent-manifest.json`, `.network.json`, `.well-known/`, and `Access-Control-Allow-Origin: *` CORS headers
  - Browser-side runtime executing the JSON agent network
  - Visitor-configurable LLM provider/model/key (BYOK) — key sent **only** to the visitor's chosen router, never leaked to partner sites or prompts
  - Grounded `website_*` tool execution
  - Explicit confirmation dialog before irreversible actions (placing a paid order, executing a wholesale supplier buy)
- **Stage 2 (4 Equally Weighted Criteria):**
  1. *Technological Implementation* (spec fidelity, cross-origin peer calls, multi-agent design)
  2. *Design* (complete, coherent product UX — not a bare proof-of-concept)
  3. *Potential Impact* (real audience/problem + community reuse, e.g., forkable reseller setup & PR to `docs/agentic_websites.md`)
  4. *Quality of the Idea* (creative, non-obvious use of Open Agentic Web beyond a single-site chatbot)
- **Submission Deliverables:** Live public URL, detailed description, screenshots, and a **<2-minute live browser demo video**.

---

## 3. Locked 4-Origin Architecture

**Hosting:** 100% static on **Cloudflare Pages** (4 distinct `*.pages.dev` HTTPS origins with `_headers` sending `Access-Control-Allow-Origin: *`). Zero backend servers required.

| Origin | Path / Network | Role | Key Capabilities |
| :--- | :--- | :--- | :--- |
| **1. Main Site** (`store.pages.dev`) | `/` (`storefront.network.json`) | Public **Customer Storefront** (multi-agent: `concierge` `front_man` + `payment_verifier` sub-agent) | Retail catalog & bundle math, UID/Zone/Region validation, **anti-password chat guardrail**, sandbox QRIS invoice + "Simulate Paid" button, grounded `website_check_qris_log` verification (catches unpaid/underpaid/mismatched refs), live `#ORD` status tracker (`get_order_status`) |
| **1. Main Site** (`store.pages.dev`) | `/reseller/` (`reseller.network.json`) | GR's **Reseller Dispatch Desk** (same origin as `/`, shares live `localStorage` queue + preloaded demo seed orders) | Keeps retail-vs-wholesale margins private inside `/reseller/`, fans out cross-origin to 3 Supplier Agent Sites via `allowed_peers` + visitor consent card, compares price/speed/stock, confirms irreversible wholesale buy, updates `#ORD` status visible back on `/` |
| **2. Supplier Alpha** (`supplier-alpha.pages.dev`) | `/` (`supplier_alpha.network.json` + `bridge/`) | Independent Supplier Agent Site | Fastest instant fulfillment (~1m), higher wholesale price |
| **3. Supplier Beta ★** (`supplier-beta.pages.dev`) | `/` (`supplier_beta.network.json` + `bridge/`) | Independent Supplier Agent Site | Best overall value, fast (~2m), healthy stock |
| **4. Supplier Gamma** (`supplier-gamma.pages.dev`) | `/` (`supplier_gamma.network.json` + `bridge/`) | Independent Supplier Agent Site | Cheapest listed price, partial out-of-stock (forces smart fallback) |

**Pluggable Inference (BYOK / Custom Proxy):** Support Otari (`alibaba/qwen3.8-flash` default), OpenRouter, and custom OpenAI-compatible proxies (LiteLLM, local Ollama) seamlessly via the standard browser runtime settings panel.

**Key Architectural Choices:**
- Same origin (`/` + `/reseller/`) lets judges experience a live end-to-end order flow across both views via `localStorage` without backend infrastructure or copy-pasting order JSON.
- 3 separate-origin Supplier sites exercise **real cross-origin Open Agentic Web peer calls** (`allowed_peers`, consent card, `bridge/`).
- Dedicated `payment_verifier` sub-agent inside `/` keeps checkout smooth (zero extra popup windows) while demonstrating genuine multi-agent orchestration.

---

## 4. Security & Credentials Decision

- **MVP Policy:** Strictly **no passwords** — **UID + Server/Zone ID only**, enforced by both UI warnings and an active anti-password guardrail in agent instructions that refuses pasted credentials/OTPs.
- **Why Naive Symmetric Encryption Through Agents Was Rejected:**
  1. Shipping/sharing a symmetric ("2-way") key breaks trust boundaries (whoever encrypts can decrypt — including the client browser or middleman storefront).
  2. Passing ciphertext directly through LLM prompts risks **LLM corruption** (dropped/mutated Base64 characters) and leaks ciphertext to third-party LLM provider logs.
  3. Encrypting *before* supplier selection creates a chicken-and-egg problem for public-key encryption.
  4. Even with E2EE, a human supplier decrypting a raw password still violates most game ToS and breaks on 2FA/OTP.
- **Future Roadmap Note (Post-MVP Stretch):** A reusable 2-stage **Client-Side Sealed Envelope** component using Web Crypto API asymmetric hybrid E2EE (`AES-GCM` + winning supplier's public key `RSA-OAEP`/`X25519`), fetched only *after* Stage 1 price discovery, collected in a non-chat modal, and passed out-of-band via `sly_data` / supplier `bridge/` window (only an opaque `envelope_id` handle touches LLM prompts).

---

## 5. Initial 3-Game Catalog (Refine After GR Interview)

1. **Mobile Legends (MLBB)** — `User ID + Zone ID` validation + bundle math (Weekly Diamond Pass vs. raw diamond packs).
2. **Valorant** — `RiotID#Tag` format validation + region lock warning (APAC/ID vs. NA/EU).
3. **Genshin Impact** — 9-digit `UID` with auto-server detection from first digit (`8` = Asia, `6` = America, `7` = Europe) + Welkin Moon stacking rule.

*(Swap or adjust SKUs/prices/edge cases based on actual recent orders from the GR interview.)*

---

## 6. 10-Minute GR Interview Guide (Mom Test Format)

Gather **concrete facts and past stories** from real orders — no opinions, no hypotheticals, and no "what would you want automated?" questions.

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

## 7. Team Strategy & Parallel Workstreams

**Sequencing:** User works **solo** until the rough design system and a working 4-origin local prototype MVP are done (passing `check_site.mjs` locally), then invites up to 3 friends with decoupled, zero-conflict roles. User retains **Domain + GR access + Core Agent Architecture + Supplier Ecosystem** (cannot be split off as an independent role).

| Role | Owns | Notes |
| :--- | :--- | :--- |
| **Lead (You)** | GR interview, catalog/supplier rules, HOCON networks & manifests, cross-origin `allowed_peers`/`bridge/`, `localStorage`/QRIS/supplier logic, Cloudflare Pages deploy | Core architecture stays tightly coherent |
| **Friend 1 — UI/UX Polish** | Typography, visual design, responsive layouts, game cards, status/loading animations (*Design = 25%*) | Presentation/CSS only — no agent logic conflicts |
| **Friend 2 — Multi-Proxy QA** | Tests Otari, OpenRouter, custom proxies/Ollama; runs `check_site.mjs` & `check_partner.mjs`; tries prompt-injecting passwords & fake QRIS refs | Reports crisp bugs & edge cases |
| **Friend 3 — Storytelling & Video** | Devpost write-up, screenshots, **<2-min demo video**, PR to `docs/agentic_websites.md` | **Parallel during development (off rough MVP):** (1) beat-by-beat 120s script & storyboard, (2) dry-run shortest reliable demo prompts, (3) draft Devpost/README mapped to the 4 judging criteria, (4) prep Excalidraw graphic overlays, captions, music & voiceover rehearsal, (5) draft `docs/agentic_websites.md` PR. Record final live takes right after UI freeze. |

*(Optional lean alternative: combine Friend 2 + Friend 3 into a 3-person team.)*

---

## 8. Immediate Next Steps

1. **Conduct the 10-minute Mom Test GR interview** and fold actual SKUs, real retail/wholesale spreads, validation failure modes, and supplier switching rules into the spec.
2. **Pull starter artifacts** from `cognizant-ai-labs/agentic-web`: browser `runtime/`, `skills/agentify-website/scripts/` (`build_network.mjs`, `serve_site.mjs`, `check_partner.mjs`), and `conformance/check_site.mjs`. (Requires Node.js 22+ and Chrome/Chromium for page conformance check.)
3. **Build rough shared design system + 4-origin local prototype MVP:**
   - Serve 4 origins locally on distinct hostnames/ports via `serve_site.mjs` (so cookies stay isolated).
   - Verify end-to-end: Storefront `/` chat → UID validation & anti-password guardrail → sandbox QRIS invoice → "Simulate Paid" → `payment_verifier` checks QRIS log → order saved to `localStorage` → `/reseller/` queries 3 cross-origin Supplier sites (`check_partner.mjs` passes) → confirms irreversible wholesale buy → `#ORD` status updates live on `/`.
   - Pass `node conformance/check_site.mjs` locally.
4. **Onboard friends** (UI polish, multi-proxy QA, parallel Devpost/video prep).
5. **Deploy 4 Cloudflare Pages origins** with CORS `_headers`, run live `conformance/check_site.mjs` against production URLs, record the <2-min live browser demo video, open PR to `docs/agentic_websites.md`, and submit on Devpost before **Jan 11, 2027, 8:00 AM PST**.
