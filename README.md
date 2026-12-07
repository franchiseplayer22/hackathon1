# yuso — Skin-in-the-Game Solana Perps & Prediction Terminal

**Live App:** [https://solhack-beta.vercel.app](https://solhack-beta.vercel.app)

**yuso** is a Solana-native social trading terminal combining **Jupiter Perps**, **live 5-minute Up/Down binary markets**, **prediction markets**, and **verified position-gated social feeds** — built for the Solana Foundation Perps & Prediction Markets Hackathon (Dec 1–8, 2026).

> **No position, no clout.** Every post and vote requires verified live on-chain Jupiter Perps or Prediction exposure on Solana.

---

## How to Test (60-Second Judge Quickstart)

1. **Explore live markets immediately (no sign-in required):**
   - Open **[solhack-beta.vercel.app](https://solhack-beta.vercel.app)** to browse the live Solana Perps & Jupiter Prediction social feed.
   - Open **Perps (`SOL`)** for the live TradingView chart, real-time L2 order book & trades tape, funding/OI metrics, and inline Jupiter Perps trade ticket.
   - Click the **`Perps ▾`** switcher next to `SOL` → **`Up / Down`** to trade live `5M / 15M / 1H / 4H / 1D` Jupiter binary markets with a 60/120fps fluid price spline and live CLOB order book.
   - Open **Predictions** or **Reels** to explore live multi-outcome & sports markets on Jupiter Prediction.
2. **Sign in (Desktop or Mobile):**
   - **Desktop / Phantom mobile browser:** Click **Continue with Solana wallet** (Phantom, Solflare, Backpack) or **Google / Email**.
   - **Mobile Safari / Chrome (mobile-first PWA):** Tap **Continue with Email** or **Google** — Privy automatically provisions an embedded Solana wallet with zero extension setup.
   - **Cross-device sync:** Pick a `@handle` and optionally link Email, Google, or an external Solana wallet in **Profile → Wallet** so the same account works seamlessly across desktop & mobile.
3. **Execute on Solana mainnet (optional):**
   - With a few dollars of SOL/USDC in the connected wallet, open any Jupiter Perps or Up/Down prediction trade directly from the ticket. Active `$5+` positions unlock posting & voting on the feed with verified on-chain entry and PnL.

---

## What Makes yuso Different

- **Unified Perps ↔ Live 5-Min Up/Down Terminal (`/perp/:coin`):**
  - **Perps Mode:** Interactive TradingView candlestick terminal (`1m · 5m · 15m · 1h · 4h · 1d`, pan/zoom/price-axis scale/collapse), live L2 Order Book & Trades tape, and an inline side Trade Ticket routed natively through **Jupiter Perps (`perps-api.jup.ag`)** for Solana JLP markets (`SOL`, `BTC`, `ETH`) plus live terminal coverage for Jupiter GUM markets (`JUP`, `HYPE`, `BNB`, `NEAR`, `ZEC`).
  - **1-Click Up/Down Mode (`Perps ▾` → `Up / Down ▾`):** Switches seamlessly into live `5M · 15M · 1H · 4H · 1D` crypto Up/Down rounds (`SOL`, `BTC`, `ETH`, `HYPE`, `BNB`, `XRP`, `DOGE`) with a **60/120fps fluid 1-second curved gradient chart** (green above `Price to Beat`, red below), independent chart intervals (`1s`–`1d`) + `Line / Candles` toggle, live **Jupiter Prediction CLOB Order Book**, and direct Solana USDC order execution (`api.jup.ag/prediction/v1`).
- **Position-Gated Social Feed & Copy Trading (`/feed`):**
  - Iridescent **Chrome cards** for massive prints, ember-halo **Rekt cards** for liquidations, live auto-settled PnL, and 1-tap `Long / Short / Yes / No` tailing or fading straight from any post.
  - Tapping any perp card drops directly into its live chart terminal.
- **Reels with Embedded 1-Tap Prediction Markets (`/reels`):**
  - Short-form video feed auto-matched to live Jupiter Prediction markets so users can trade directly from viral clips (mobile + desktop with instant unmute).
- **Live Multi-Outcome & Sports Matchup Markets (`/market/:slug`):**
  - Interactive multi-outcome probability charts, live ESPN all-sports scoreboards, and instant orderbook-aware betting sheets.
- **Solana-Native Onboarding (`/login`, `/onboarding`):**
  - Privy Solana-only embedded wallets & external Solana wallets (Phantom, Solflare, Backpack) + instant handle registration.

---

## Architecture & Solana Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, Zustand, `lightweight-charts` v5, HTML5 high-DPI 60/120fps canvas spline
- **Wallets & Auth:** Privy (`walletChainType: 'solana-only'`, embedded Solana wallets, passkeys, Google/Apple/Email, Solana wallet adapters) + `@solana/web3.js`
- **On-Chain Execution:**
  - **Jupiter Perps API** (`https://perps-api.jup.ag/v1`) — live position reads, unsigned VersionedTransaction building, and signed tx execution
  - **Jupiter Prediction Market API** (`https://api.jup.ag/prediction/v1`) — live markets, Up/Down rounds, CLOB orderbooks, order building, position closing, and claiming
- **Social Backend:** Supabase (posts, replies, votes, user profiles, wallet-linked handles, matched Reels)

---

## Running Locally

```bash
npm install
npm run dev
```

### Environment Variables

```env
VITE_PRIVY_APP_ID=
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
VITE_JUP_API_KEY=
VITE_SOLANA_RPC_URL=
```

### Production Build

```bash
npm run build
```

---

## Built during the hackathon: Mad Lib markets

Prediction markets on things in your own life, created by filling in the blanks of a sentence and settled by public data feeds, never by a person saying it happened.

> "It rains more than **0.5** inches in **Austin, Texas** on **Dec 20, 2026**."

- **Tap compose → Mad Lib market:** pick a template, tap the blanks (place autocomplete, date picker, number stepper) and watch live odds. Post and place the first bet in one tap.
- **Feed:** markets appear in the For you feed. Anyone can bet YES or NO and the house takes the other side. Prices move with net exposure.
- **Settlement:** the resolver reads the data source after the event and settles on-chain, and winners claim. Rain uses Open-Meteo daily precipitation; earthquakes use the USGS catalog.

**New in this hackathon:**
| | |
|---|---|
| `programs/madlib/src/lib.rs` | Anchor program on devnet (`J4VuaqE5PFKa8dHx6CCsnjd3FS3fywWUDVD1sUTD4HDv`): fully collateralized house-backed markets, on-chain pricing (fair prob + margin + exposure skew), cutoff, per-wallet / per-market / per-region-per-day caps, resolve, claim, sweep |
| `src/madlib/core/templates.ts` | Template registry. Each template is one entry: sentence, typed blanks, pricing (base rate + forecast), resolution, cutoff, data-source label |
| `src/madlib/core/program.ts` | IDL-free program client (PDAs, instruction encoding, account decoding, pricing mirror) |
| `api/madlib.ts` | Quote, create (house co-signs the fair price), buy, claim, faucet, keeper and resolver; the house pays all fees, so users need no SOL |
| `src/madlib/MadLibComposer.tsx`, `src/madlib/MadLibCard.tsx` | Composer tab and feed card |
| `scripts/madlib-setup.ts`, `scripts/madlib-e2e.ts` | Devnet setup and an end-to-end test (compose → post → second wallet bets → settle → claim) |

**Trust model for the hackathon:** the resolver is a trusted backend key. An oracle (e.g. Switchboard) would replace it. Markets use devnet test USDC (a faucet is built into the composer and card). See `PLAN-madlibs.md`.
