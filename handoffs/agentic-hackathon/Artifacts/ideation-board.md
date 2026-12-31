# Open Agentic Game Store — Unified Single-Flow Blueprint Diagram

> **Source Board:** `c:\Projects\Agentic Hackathon\ideation-board.excalidraw`  
> **Reproducible Excalidraw Elements:** [ideation-board-elements.json](./ideation-board-elements.json) (load via `npx -y mcp-excalidraw-server add ideation-board-elements.json`)

```mermaid
flowchart TD
    subgraph O1["ORIGIN 1: Storefront (store.pages.dev) — Browser-Native Agents + CF Worker Backend (BYOK / Zero-Key Demo)"]
        C1["1. Customer Orders & Pays (Game/UID + Midtrans QRIS • UID-Only Guardrail)"]
        C6["6. Customer Notified! (Order DONE or Refunded + Web Crypto SHA-256 Receipt)"]

        subgraph NET["Browser-Native 3-Agent Network (storefront.network.json) — Code Decides, Model Explains"]
            AC["2. Concierge (front_man) — Requests QR, Checks Status & Notifies Customer"]
            AV["Midtrans Payment Verifier — /api/qris/create & /status (CF Worker + Server Key)"]
            QL["Midtrans Sandbox API — Real QRIS • Settlement Check • Auto-Refund on Stockout"]
            AR["3. Supplier Router Agent (Sub-Agent) — Contacts All 3 Supplier Agentic Websites"]
            CD["4–5. Decide Best & Fulfill — Code Picks Winner (or Stockout Refund) -> Receipt"]

            AC --> AV
            AV --> QL
            AC -- "Paid ✓" --> AR
            AR --> CD
            CD -- "Receipt ✓" --> AC
        end

        C1 --> AC
        AC == "Done ✓" ==> C6
    end

    PEER["Cross-Origin Peer Calls (allowed_peers + Visitor Consent Card)"]

    subgraph O2["ORIGINS 2, 3, 4: Independent Supplier Agentic Websites (Cloudflare Pages • CORS: *)"]
        SA["ORIGIN 2: supplier-alpha.pages.dev (agent-manifest.json • .network.json • bridge/) — Fastest Instant (1m) • Higher Price"]
        SB["ORIGIN 3: supplier-beta.pages.dev [BEST] (agent-manifest.json • .network.json • bridge/) — Best Value (Rp 71k) • Fast (2m) • In Stock"]
        SC["ORIGIN 4: supplier-gamma.pages.dev (agent-manifest.json • .network.json • bridge/) — Cheapest (Rp 70k) • Partial Out-of-Stock"]
    end

    AR --> PEER
    PEER --> SA
    PEER ==> SB
    PEER -.-> SC

    subgraph ROAD["EXECUTION ROADMAP (GR Interview -> Solo Functional MVP -> 4-Person Squad -> Ship Before Jan 11)"]
        P1["1. GR Interview (Mom Test): Real top 3 games, exact prices, failed orders & supplier switches"]
        P2["2. Solo Functional MVP: Ugly-but-working / + CF Worker Midtrans + 3 stubs passing check_site.mjs"]
        P3["3. 4-Person Squad Sprint: UI/UX • Tech (3 Suppliers + QA) • Videographer (<2m Demo + Pitch)"]
        P4["4. Ship (Before Jan 11): 4 Cloudflare Pages Origins + agentic_websites.md PR"]

        P1 --> P2
        P2 --> P3
        P3 --> P4
    end
```

## Notes
- `MIDTRANS_SERVER_KEY` stays strictly in Cloudflare Worker environment secrets; visitor BYOK LLM API keys stay strictly in the browser.
- Previous architecture snapshots (`before-final-blueprint`, `before-unified-single-flow`, `before-midtrans-update`) are saved on the local Excalidraw server.
