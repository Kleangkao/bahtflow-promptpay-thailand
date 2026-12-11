# Long Tail Hackathon Submission: BahtFlow

**Track:** Consumer Apps (with CoinGecko Data)  
**Listing:** https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data

---

## Submission Links

- **Public GitHub Repository:** https://github.com/Kleangkao/bahtflow-promptpay-thailand
- **Hosted `/preview` Live Demo URL:** https://bahtflow.vercel.app/preview
- **Demo Video (< 3 minutes):** `TODO` (upload `bahtflow-demo-v8.mp4` and paste URL here)

---

## Paste-Ready Project Description (English)

**BahtFlow: Crypto in, Thai Baht out**

You hold crypto, but your local cafe in Thailand takes PromptPay. **BahtFlow** is a consumer payment app built for the CoinGecko Long Tail Hackathon to turn the crypto you already hold into everyday spending through Thai PromptPay QRs.

- **Real-World Consumer Use Case:** Start with just your email (Coinbase embedded wallet) or connect an existing Solana wallet like Phantom or Seeker Seed Vault. Scan or upload a Thai PromptPay QR, review the exact Thai Baht amount, crypto total, funding source, and fees, and confirm.
- **Meaningful CoinGecko Integration:** Server-side CoinGecko API calls (`/simple/price`, `/simple/token_price/{platform}`, GeckoTerminal fallback, and `/coins/{id}/market_chart`) translate your holdings into live USD and Thai Baht valuations and `24H`/`7D`/`30D`/`1Y` charts, with clickable **`Powered by CoinGecko API`** attribution wherever data appears. CoinGecko valuations are strictly separated from executable checkout quotes.
- **Solana Payment Infrastructure, DFlow & Candide Kora:** Smart Funding checks spendable USDC first and selects a supported payment route. **DFlow** handles Solana token-to-USDC conversion when needed, while **Candide Kora** lets supported Solana transactions cover network gas in USDC (`USDC (0 SOL)`) instead of requiring SOL.
- **Interactive Demo Ready for Judges:** Open `/preview` with no wallet setup or real funds required. Test the full flow with live CoinGecko prices, real QR image decoding or sample PromptPay QRs, a clearly labeled **`Simulated Preview · Not a Real Payment`** receipt, and stateful Home balance and Activity updates.

---

## Demo Walkthrough (Under 3 Minutes)

Our rendered demo video (**1m 11s**, `1920x1080`) follows this exact flow on `https://bahtflow.vercel.app/preview`:

1. **The Problem & Product Reveal:** Contrasts crypto holdings with everyday Thai PromptPay payments, introduces BahtFlow, and shows email onboarding and existing Solana wallet access.
2. **CoinGecko Spending Power:** Displays live USD and THB valuations (`$404.41` / `~฿13,695 THB`), Solana ecosystem assets, and the live `SOL` 7D historical chart with `Powered by CoinGecko API` attribution.
3. **PromptPay QR Checkout (`฿480.00`):** Opens Scan & Pay, decodes a `฿480.00` Thai PromptPay QR, and opens Review & Confirm showing the Thai Baht amount, USDC total, and fee breakdown.
4. **Smart Funding, DFlow & Candide Kora:** Selects the `USDC (0 SOL)` route (`Candide Kora (0 SOL)` · `0 SOL (~$0.01 USDC via Kora)`) and explains DFlow conversion when needed.
5. **Simulated Climax & Stateful Proof:** Shows the simulated processing state, the **`Simulated Preview · Not a Real Payment`** receipt, the updated Home Spendable Balance (`$142.50` to `$126.92`), and the new `-฿480.00` Activity record.

---

## Remaining Step to Submit

1. Upload your preferred rendered demo video (`videos/bahtflow-v8/renders/bahtflow-demo-v8.mp4`, `1m 11s`) to YouTube, Loom, or X, replace `TODO` above and in `README.md`, and submit on Superteam Earn: https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data.
