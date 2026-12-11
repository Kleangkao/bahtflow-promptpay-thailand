# Long Tail Hackathon Submission: BahtFlow

**Track:** Consumer Apps (with CoinGecko Data)  
**Listing:** https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data

---

## Submission Links

- **Public GitHub Repository:** https://github.com/Kleangkao/bahtflow-promptpay-thailand
- **Product Website:** https://bahtflow.vercel.app
- **Hosted Interactive Demo:** https://bahtflow.vercel.app/preview
- **BahtFlow App:** https://bahtflow.vercel.app/app
- **Demo Video (< 3 minutes):** `TODO` (upload `bahtflow-demo-v8.mp4` and paste URL here)

---

## Paste-Ready Project Description (English)

**BahtFlow: Crypto in, Thai Baht out**

You hold crypto, but everyday life in Thailand runs on PromptPay. **BahtFlow** is a consumer payment app built for the CoinGecko Long Tail Hackathon to turn the crypto you already hold into everyday spending through Thai PromptPay QRs.

- **Real-World Consumer Experience:** Start with just your email or connect an existing Solana wallet like Phantom or Seeker Seed Vault. Scan or upload a Thai PromptPay QR, review the exact Thai Baht amount, crypto total, funding source, and fees, and pay.
- **Meaningful CoinGecko Integration:** Live CoinGecko market data turns your holdings into real-time USD and Thai Baht valuations and `24H` to `1Y` historical charts, with clickable **`Powered by CoinGecko API`** attribution wherever data appears. CoinGecko helps users understand their spending power before checkout and is kept strictly separate from executable payment quotes.
- **Solana Payment Simplicity (Smart Funding, DFlow & Candide Kora):** Smart Funding checks spendable USDC first and selects a supported payment route. DFlow handles Solana token-to-USDC conversion when needed, while Candide Kora lets supported Solana transactions cover network gas in USDC (`USDC (0 SOL)`) instead of requiring SOL.
- **Instant Judge Evaluation (`/preview`):** Open `https://bahtflow.vercel.app/preview` with no wallet setup or real funds required. Judges can test live CoinGecko prices, real QR image decoding or sample PromptPay QRs, a clearly labeled **`Simulated Preview · Not a Real Payment`** receipt, and stateful Home balance and Activity updates.

---

## Demo Video Walkthrough (1m 11s)

1. **The Problem & Vision:** Contrasts holding crypto with everyday Thai PromptPay payments (`Crypto in, Thai Baht out`).
2. **Product Reveal:** Introduces BahtFlow, email onboarding, and existing Solana wallet access.
3. **CoinGecko Spending Power:** Shows live USD and THB valuations (`$404.41` / `~฿13,695 THB`), Solana holdings, and the `SOL` 7D historical chart with `Powered by CoinGecko API` attribution.
4. **PromptPay QR Checkout (`฿480.00`):** Uploads a `฿480.00` Thai PromptPay QR, reviews the amount and fees, and selects the `USDC (0 SOL)` Candide Kora route (`0 SOL (~$0.01 USDC via Kora)`).
5. **Simulated Climax & Stateful Proof:** Shows simulated processing, the **`Simulated Preview · Not a Real Payment`** receipt, the updated Home balance (`$142.50` to `$126.92`), and the new `-฿480.00` Activity record.

---

## Technical Evidence

For architecture details, local setup, and Devnet/sandbox verification notes, see [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Remaining Step to Submit

1. Upload `videos/bahtflow-v8/renders/bahtflow-demo-v8.mp4` (`1m 11s`) to YouTube, Loom, or X, replace `TODO` above and in `README.md`, and submit on Superteam Earn: https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data.
