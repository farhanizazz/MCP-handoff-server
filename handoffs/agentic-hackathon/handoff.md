**Written:** 2026-12-31 13:56 +07:00

> **Staleness notice:** Every claim below was true when this handoff was written, but state may have moved on. Before acting, verify local workspace files, git status/branches/PRs/issues, running local servers, and whether the user has completed the GR interview.

# Open Agentic Game Store — Session Handoff

Ideation, Lo-Fi PRD, and architecture are locked for the **Open Agentic Web Challenge** (**deadline: Jan 11, 2027, 16:00 UTC — ~11 days left**). The architecture uses a **Unified Single-Flow Implicit Storefront** with **3 browser-native agents**, a **lightweight Cloudflare Worker backend** for **Midtrans Sandbox QRIS** (real QR charge, settlement check, stockout refunds, persistent state), and **3 independent cross-origin Supplier Agentic Websites**. Next session should ingest GR interview findings (if done) and start scaffolding the purely functional 4-origin MVP + Midtrans Worker.

## Suggested Skills

Invoke these via the Skill tool as needed:
- `writing-plans` — break the solo functional MVP + Midtrans Worker scaffold into concrete implementation steps.
- `codebase-design` — keep deterministic UID validation, Midtrans Worker endpoints, supplier ranking, stockout/refund logic, SHA-256 receipt signing, and `website_*` / `bridge/` modules cleanly decoupled.
- `excalidraw-skill` — load, view, or revise `ideation-board-elements.json` / `ideation-board.excalidraw` on the live canvas.
- `tdd` — test game ID validation, bundle math, Midtrans status checks, stockout fallback/refund logic, and receipt hashes test-first.
- `verification-before-completion` — verify `build_network.mjs --check`, `check_partner.mjs`, and `conformance/check_site.mjs` before claiming the MVP passes.

Also follow the external repository skill when wiring the agent networks: `skills/agentify-website/SKILL.md` inside `cognizant-ai-labs/agentic-web`.

## Referenced Artifacts (No Duplication)

All referenced files are stored in this project's `Artifacts/` folder on `handoff-mcp` (read them via `read_artifact` or their GitHub links):

| Artifact | MCP URI | Relative Path | GitHub Link | Local Path |
| :--- | :--- | :--- | :--- | :--- |
| `ideation-blueprint.md` | `handoff://agentic-hackathon/artifacts/ideation-blueprint.md` | `Artifacts/ideation-blueprint.md` | [view](https://github.com/farhanizazz/MCP-handoff-server/blob/main/handoffs/agentic-hackathon/Artifacts/ideation-blueprint.md) | `c:\Projects\Agentic Hackathon\ideation-blueprint.md` |
| `prd-lofi.md` | `handoff://agentic-hackathon/artifacts/prd-lofi.md` | `Artifacts/prd-lofi.md` | [view](https://github.com/farhanizazz/MCP-handoff-server/blob/main/handoffs/agentic-hackathon/Artifacts/prd-lofi.md) | `c:\Projects\Agentic Hackathon\prd-lofi.md` |
| `ideation-board.md` | `handoff://agentic-hackathon/artifacts/ideation-board.md` | `Artifacts/ideation-board.md` | [view](https://github.com/farhanizazz/MCP-handoff-server/blob/main/handoffs/agentic-hackathon/Artifacts/ideation-board.md) | Mermaid equivalent of `c:\Projects\Agentic Hackathon\ideation-board.excalidraw` |
| `ideation-board-elements.json` | `handoff://agentic-hackathon/artifacts/ideation-board-elements.json` | `Artifacts/ideation-board-elements.json` | [view](https://github.com/farhanizazz/MCP-handoff-server/blob/main/handoffs/agentic-hackathon/Artifacts/ideation-board-elements.json) | Excalidraw source elements (load via `npx -y mcp-excalidraw-server add`) |
| `open-agentic-web-readme.md` | `handoff://agentic-hackathon/artifacts/open-agentic-web-readme.md` | `Artifacts/open-agentic-web-readme.md` | [view](https://github.com/farhanizazz/MCP-handoff-server/blob/main/handoffs/agentic-hackathon/Artifacts/open-agentic-web-readme.md) | `%USERPROFILE%\Documents\Downloads\README.md` |

**External Links:**
- Hackathon & judging criteria (deadline **Jan 11, 2027, 8:00 AM PST / 16:00 UTC**; Stage 1 `conformance/check_site.mjs` pass/fail; Stage 2 4 equally weighted criteria + <2-min live browser demo video): https://cognizant-agenticweb.devpost.com/
- Official starter repo (runtime, `agentify-website` scripts, conformance checker, directory PR target `docs/agentic_websites.md`): https://github.com/cognizant-ai-labs/agentic-web
- Midtrans Sandbox QRIS Simulator: https://simulator.sandbox.midtrans.com/v2/qris/index
- Local submitted-sites snapshot reviewed (316 entries): `%USERPROFILE%\Documents\Downloads\agentic_websites.md`

## Key Conversation Decisions & Deltas

*(Items below are deltas not already written into `Artifacts/ideation-blueprint.md` or `Artifacts/prd-lofi.md`.)*

- **Backend explicitly allowed — now using Midtrans Sandbox via Cloudflare Worker:** Verified in `README.md` FAQ that backend servers for persistence/payments/MCP are explicitly permitted; only the **agent network runtime** and **visitor BYOK LLM key** must remain strictly in the browser. Use **Cloudflare Pages Functions / Workers + KV/D1** (never-sleeping free tier, zero cold-start issues during Jan 11–18 judging) to keep `MIDTRANS_SERVER_KEY` strictly in Worker secrets and never expose it to browser JS or LLM prompts. Add a **`Reset Demo Stock`** safeguard so judges never hit an empty store after another tester drains stock.
- **Stockout protection UX:** Decided 3 distinct behaviors — (1) partial stockout silently reroutes to `Supplier Beta ★` at no extra cost; (2) total stockout *before* payment disables SKU & suggests 1-click alternative bundle; (3) total stockout *after* Midtrans QRIS payment shows an amber **"Payment Safe — Stockout Protection"** card with Swap Equivalent Bundle, Instant Full Refund (`/api/qris/refund` + **SHA-256 Refund Receipt**), and Re-Check Suppliers.
- **Pivot from two-sided (`/` + `/reseller/`) to Unified Single-Flow Implicit Storefront:** One continuous flow (`Order & Midtrans QRIS → Concierge verifies via Worker → Supplier Router queries 3 external Supplier Agentic Websites → Code picks winner/refunds → SHA-256 receipt`). Collapsible Agent Drawer kept for `check_site.mjs` and power overrides.
- **Competitive check (316 submitted sites in `agentic_websites.md`):** **0 / 316** cover game top-ups, Midtrans/QRIS payment verification, or multi-supplier top-up routing. Friend's AI Travel Planner (KL trip) was rejected because travel is heavily crowded (`TripSteward`+`CityGlide`+`MetroPass`, `TripMesh`, `Trip Relay`, `WayWeave`, `Lantern Lane`).
- **Real-world origin & Mom Test rule:** GR runs WhatsApp top-ups manually; interview must strictly follow **The Mom Test** (past orders, exact prices paid/charged, observed walkthroughs — zero opinion questions).
- **Why naive password encryption was rejected:** Symmetric "2-way encryption" through LLM prompts breaks trust boundaries in static JS, corrupts/logs Base64 ciphertext, and hits the pre-selection chicken-and-egg issue. MVP stays strictly **UID-only + active refusal guardrail**.
- **Exact 4-person roster & sequencing:** Solo builds the **purely functional ("ugly but working")** MVP + Midtrans Worker first (no solo CSS polish since **Friend 1 is UI/UX**, **Friend 2 is Tech** owning the 3 independent Supplier Agentic Websites + multi-proxy QA/conformance, and **Friend 3 is Videographer + learning tech** doing first-time-user QA, parallel 120s storyboard/edit, Devpost & `docs/agentic_websites.md` PR).
- **Local tooling state (at writing):** `handoff-mcp` configured globally in `%USERPROFILE%\.gemini\config\mcp_config.json` (client does not push-subscribe — pull with `read_handoff(..., refresh=true)` / `list_artifacts(..., refresh=true)`). Excalidraw server restarted at `http://127.0.0.1:3000` with snapshots `before-final-blueprint`, `before-unified-single-flow`, and `before-midtrans-update`.

## Immediate Next Steps

1. Confirm whether the user has completed the Mom Test GR interview (`Artifacts/ideation-blueprint.md`); fold real top-3 games, exact spreads, validation failures, and supplier switches into the spec & Lo-Fi PRD.
2. Pull `runtime/`, `skills/agentify-website/scripts/` (`build_network.mjs`, `serve_site.mjs`, `check_partner.mjs`), and `conformance/check_site.mjs` from `cognizant-ai-labs/agentic-web` (Node.js 22+ and Chrome/Chromium required).
3. Stand up the **Cloudflare Worker + KV/D1** endpoints (`/api/qris/create`, `/api/qris/status`, `/api/qris/refund`, `/api/demo/reset-stock`) with `MIDTRANS_SERVER_KEY` in secrets, and build the solo functional 4-origin MVP (passing `check_partner.mjs` & `conformance/check_site.mjs`).
4. Hand `Artifacts/prd-lofi.md` to **Friend 1 (UI/UX)**, hand the 3 Supplier site specs to **Friend 2 (Tech)**, and hand the storyboard/QA checklist to **Friend 3 (Videographer)**; deploy all 4 Cloudflare Pages origins with CORS `_headers`, record <2-min live browser demo, open PR to `docs/agentic_websites.md`, and submit before **Jan 11, 2027**.
