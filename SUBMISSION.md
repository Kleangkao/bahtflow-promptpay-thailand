# Long Tail Hackathon Submission — BahtFlow (Crypto on PromptPay Thailand)

**Track:** Consumer Apps (with CoinGecko Data)  
**Listing:** https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data

---

## Submission Links

- **Public GitHub Repository:** https://github.com/alicearcadeth/bahtflow-promptpay-thailand
- **Hosted `/preview` Live Demo URL:** https://bahtflow.vercel.app/preview
- **Demo Video (< 3 minutes):** `TODO`

---

## Paste-Ready Project Description (English)

**BahtFlow — Consumer Crypto Wallet & Thai PromptPay Checkout Companion**

Built as a new consumer app for the Long Tail Hackathon, **BahtFlow** bridges everyday **Solana** and multi-chain wallets with Thailand's **PromptPay** QR payment experience.

- **Live Multi-Chain Valuations Powered by CoinGecko API:** Server-side **CoinGecko Pro (Analyst)** integration (`/simple/price`, `/simple/token_price/{platform}`, `/onchain/simple/networks/.../token_price`, and `/market_chart`) values held Solana and EVM tokens in USD and THB, renders interactive `24H`/`7D`/`30D`/`1Y` charts, and displays clickable **`Powered by CoinGecko API`** attribution wherever CoinGecko data appears. CoinGecko market valuations are strictly separated from checkout FX rates and fees.
- **Long-Tail Token Conversion via DFlow:** Discovers held SPL/Token-2022 balances and quotes swaps (`SOL`, `JUP`, `BONK`, `USDT`, etc. → `USDC`) via **DFlow**.
- **0-SOL Gasless Transfers via Candide Kora:** Supports atomic USDC-sponsored Solana transactions alongside direct SOL-paid transfers.
- **PromptPay QR Checkout & Mode Separation:** Parses EMVCo Tag 29 and Tag 30 Thai PromptPay QRs. Judges can test the complete flow immediately at `/preview` using fixture wallet balances, **live CoinGecko valuations**, and a clearly labeled **simulated PromptPay receipt** without spending real money.

---

## Demo Script (Under 3 Minutes)

Target duration: **~2 minutes 15 seconds** on `/preview` (`http://localhost:3000/preview` or hosted `/preview` URL).

1. **0:00–0:25 — Home Screen & Live CoinGecko "Other assets"**
   - Open `/preview` with no external wallet needed (`Demo` pill active).
   - Point out the fixture **Spendable balance (`$142.50` / `≈ ฿4,792.82 THB`)**, the **"Other assets"** estimate powered live by CoinGecko, and the clickable **`Powered by CoinGecko API`** link right below it.
   - Tap the wallet card to open the **Your portfolio** modal, showing live total portfolio value and **`Powered by CoinGecko API`**.

2. **0:25–1:05 — Assets Tab & Historical Charts**
   - Open the **Assets** tab (`Holdings & live CoinGecko values`).
   - Show the multi-chain token list (Solana, Base, BNB Chain) and the **`Powered by CoinGecko API`** attribution link.
   - Tap **Solana (`SOL`)** to display the live **7D historical price chart**, 24h change, Market Cap, Rank, and 24h Volume. Toggle `24H` / `30D` to show live chart updates.

3. **1:05–1:45 — Sample PromptPay QR Checkout**
   - Return to Home and tap the yellow **Scan & Pay** button.
   - Tap **Try sample Thai PromptPay QR (Demo)** to load a `฿480.00` Thai PromptPay QR.
   - On **Review & Confirm**, show the THB amount (**`฿480.00`**), total crypto quote (**`$14.99`**), exchange rate & fee breakdown, and gas method options (`Direct SOL` or `USDC (0 SOL)`).

4. **1:45–2:15 — Simulated Payment Receipt & Devnet/Safety Note**
   - Tap **`Pay ฿480.00 (Demo)`**.
   - End on the **Transaction details** receipt, pointing out the clear **`Simulated Preview · Not a Real Payment`** badge, **`Status: Simulated (Preview only)`**, and reference **`SIM-480-...`**.
   - *(Optional 10-second closing note):* Mention that **Testnet** mode supports real Solana Devnet SPL/Kora transactions against Gaian Sandbox (no real THB sent), while live mainnet payouts remain disabled (`PRODUCTION_PAYMENTS_ENABLED=false`).

---

## Exact Steps You Still Need to Do to Publish & Submit

1. **Clean up & initialize Git:**
   - Optionally delete the stray `-w` file in the project root (`{"code":"SANDBOX_ACCESS_REQUIRED",...}`).
   - Review `docs/MAINNET_PILOT_BASELINE.md` and redact or remove any personal wallet address / tx signature / masked PromptPay ID if you do not want it in a public repo.
   - Run `git init`, verify `git status` does **not** include `.env.local`, `.env.preview.local`, `.data/`, `tsconfig.tsbuildinfo`, or `supabase/.temp/` (all ignored by `.gitignore`, while `.env.example` is kept).
2. **Push to a public GitHub repository.**
3. **Deploy `/preview`:** Deploy to Vercel (or another host) with `COINGECKO_API_KEY` configured server-side and `PRODUCTION_PAYMENTS_ENABLED=false`.
4. **Record & upload the <3-minute demo video** following the script above.
5. **Update `SUBMISSION.md` links** (replace the three `TODO`s) and submit on Superteam Earn: https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data.
