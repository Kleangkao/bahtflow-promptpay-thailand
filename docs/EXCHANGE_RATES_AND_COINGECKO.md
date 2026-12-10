# BahtFlow Exchange-Rate Architecture & Future CoinGecko Integration

## 1. Origin of the Displayed Rate (`1 USDC ≈ ฿33.81`)

- **Live Source:** `GET /api/gaian/production` calls `getLiveThFxRate()`, which queries Gaian Production `GET /api/v2/exchange-rate?country=TH` and caches the response server-side for `60` seconds.
- **Exact Gaian Payload Structure:**
  ```json
  {
    "indicativeOnly": true,
    "rates": [
      {
        "country": "TH",
        "fiatCurrency": "THB",
        "settlementCurrency": "USDC",
        "routeId": 5,
        "exchangeRate": "33.8129",
        "capturedAt": "2026-12-07T02:33:00.665Z"
      }
    ]
  }
  ```
- **Currency Meaning:** This is an **indicative USDC-to-THB settlement rate** (`1 USDC ≈ ฿33.8129 THB`), not a generic interbank USD/THB mid-market rate.
- **Stale / Unavailable Handling:** `GET /api/gaian/production` returns `fxSource` (`"gaian-indicative"` | `"gaian-cached-stale"` | `"unavailable"`), `fxCapturedAt`, `fxIndicativeOnly: true`, and `liveFxRate: number | null`. When Gaian's exchange-rate endpoint is unreachable and no cached rate exists, the UI displays `"Rate unavailable"` rather than silently presenting a hardcoded fallback as live data.

---

## 2. Four Distinct Rate Types in BahtFlow

| Rate Type | Source | Purpose | Binding? |
| :--- | :--- | :--- | :--- |
| **1. Market Asset Valuation** | Solana token balances + market price feed (future: CoinGecko Analyst API) | Estimating USD value of non-USDC portfolio holdings (SOL, SPL tokens) on Home & Assets screens | No (informational) |
| **2. Indicative Stablecoin-to-THB Rate** | Gaian `GET /api/v2/exchange-rate?country=TH` (`indicativeOnly: true`) | Hero card `1 USDC ≈ ฿XX.XX` label, spendable THB estimate, and Amount Entry preview | No (display estimate) |
| **3. Executable Swap Quote** | DFlow Mainnet swap quote (`/api/dflow`) | Exact input token amount (e.g., SOL) → USDC output when Auto-Convert or Manual Convert runs | Yes (for swap execution) |
| **4. Actual Payment Settlement Rate** | Gaian `POST /api/v2/quote` | Authoritative `exchangeRate`, `settlementBaseUsd`, fees, and `settlementAmount` USDC locked for a specific PromptPay QR and THB amount | Yes (authoritative for PromptPay settlement) |

---

## 3. Future CoinGecko Analyst API Integration (Documented Only — Not Yet Integrated)

When portfolio market charts and multi-asset valuations are added in a future milestone:

- **Server-Side Only:** Store the CoinGecko Analyst API key in a server-only environment variable (`COINGECKO_ANALYST_API_KEY`) and proxy requests through a Next.js API route (e.g., `/api/market/prices`) with short-lived caching (`30s–60s`). Never expose the key to `NEXT_PUBLIC_*`.
- **Planned Scope:**
  - Real-time & 24h price changes for SOL and supported Solana SPL tokens (`Assets` & `Convert` screens).
  - Portfolio USD valuation across non-USDC holdings.
  - Historical price charts and market insights.
- **Strict Boundary:** CoinGecko market data must **never** replace Gaian `POST /api/v2/quote` for PromptPay settlement amounts or DFlow quotes for swap execution.
