# Open Agentic Game Store — Architecture Blueprint Diagram

> **Source Board:** `c:\Projects\Agentic Hackathon\ideation-board.excalidraw`  
> **Reproducible Excalidraw Elements:** [ideation-board-elements.json](./ideation-board-elements.json) (load via `npx -y mcp-excalidraw-server add ideation-board-elements.json`)

```mermaid
flowchart TD
    subgraph O1["ORIGIN 1: Main Site (store.pages.dev) — 100% Static • Shared localStorage Sync"]
        subgraph Z1A["Path: / — Customer Storefront (storefront.network.json)"]
            CB["Customer Browser (BYOK / Custom Proxy)"]
            AC["Concierge Agent (front_man • Chat UI)"]
            TG["UID-Only Guardrail (MLBB • Valo • Genshin)"]
            QG["Sandbox QRIS Invoice (Click 'Simulate Paid')"]
            AV["Payment Verifier (Sub-Agent)"]
            QL["QRIS Payment Log (Amount • Ref • Status)"]
            SO["Verified Paid Order -> Saved to localStorage Queue (get_order_status #ORD)"]

            CB --> AC
            AC --> TG
            CB --> QG
            QG --> AV
            AC --> AV
            AV --> QL
            AV --> SO
        end

        subgraph Z1B["Path: /reseller/ — GR's Dispatch Desk (reseller.network.json)"]
            MN["Private Margins: Wholesale prices stay in /reseller/"]
            GB["GR / Reseller Browser (BYOK / Custom Proxy)"]
            OQ["Live Paid Order Queue (localStorage + Demo)"]
            AD["Reseller Dispatch Agent (Compares Trusted Suppliers)"]
            CM["Confirm Wholesale Buy & Mark #ORD Done"]

            GB --> AD
            AD --> CM
            CM -. "Syncs" .-> OQ
        end

        SO -. "Paid #ORD" .-> AD
    end

    PEER["Cross-Origin Peer Calls (allowed_peers + Consent Card)"]

    subgraph O2["ORIGINS 2, 3, 4: Independent Supplier Agent Sites (Cloudflare Pages • CORS: *)"]
        SA["ORIGIN 2: supplier-alpha.pages.dev (agent-manifest.json • .network.json • bridge/) — Fastest Instant (1m) • Higher Price"]
        SB["ORIGIN 3: supplier-beta.pages.dev [BEST] (agent-manifest.json • .network.json • bridge/) — Best Value (Rp 71k) • Fast (2m) • In Stock"]
        SC["ORIGIN 4: supplier-gamma.pages.dev (agent-manifest.json • .network.json • bridge/) — Cheapest (Rp 70k) • Partial Out-of-Stock"]
    end

    AD --> PEER
    PEER --> SA
    PEER ==> SB
    PEER -.-> SC

    subgraph ROAD["EXECUTION ROADMAP (Solo Rough Design + MVP -> Invite Friends -> Ship Before Jan 11)"]
        P1["1. GR Interview (Next): Confirm top 3 games, SKU pricing, QRIS & supplier rules"]
        P2["2. Solo Design + MVP: Build 4 static agent sites + pass check_site.mjs locally"]
        P3["3. Onboard Friends: UI/UX polish • Multi-proxy QA (Otari, OpenRouter, Ollama)"]
        P4["4. Ship (Before Jan 11): Deploy 4 Cloudflare Pages • <2-min Demo Video + Devpost"]

        P1 --> P2
        P2 --> P3
        P3 --> P4
    end
```

## Notes
- Earlier symmetric "2-way encryption" password-pipeline sketch is preserved locally on the Excalidraw server snapshot named `before-final-blueprint`.
- The Mermaid diagram above renders natively on GitHub and faithfully mirrors every zone, origin, node, arrow, cross-origin peer bus, and roadmap phase from `ideation-board.excalidraw`.
