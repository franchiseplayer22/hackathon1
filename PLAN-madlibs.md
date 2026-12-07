# PLAN: Mad Lib markets

Fill-in-the-blank prediction markets on things in your own life, settled by public data feeds. Built during the hackathon on top of yuso's existing feed, composer and wallet.

## How betting works today
yuso's existing bets route through outside markets (Jupiter Perps and Jupiter Prediction on mainnet). There's no yuso program, so Mad Lib markets add a **separate path**: a new Anchor program on **devnet** plus its own API. The Jupiter paths are untouched.

## Where each piece plugs in

| Piece | New / reused | Location |
|---|---|---|
| Anchor program: config, region-day caps, market, position, vault; `create_market`, `open_position`, `buy`, `update_fair_prob`, `resolve`, `claim`, `sweep` | **new** | `programs/madlib/src/lib.rs`, built for SBPF v3 in CI (`.github/workflows/madlib-build.yml`) and deployed with `scripts/madlib-deploy.ts`. Devnet: `J4VuaqE5PFKa8dHx6CCsnjd3FS3fywWUDVD1sUTD4HDv` |
| Program client: hand-rolled Anchor encoding, PDAs, decoders, a TS mirror of the on-chain pricing | **new** | `src/madlib/core/program.ts`, `src/madlib/core/constants.ts` |
| Template registry: sentence, typed blanks, encode/decode, pricing, resolution, cutoff, source label | **new** | `src/madlib/core/templates.ts` |
| API: quote, create, buy, claim, send, faucet, markets, keeper, resolve | **new** | `api/madlib.ts` (one Vercel function, `?action=`) |
| Keeper: daily cron, plus an on-demand nudge from the client when a market needs settling | **new** | `vercel.json` cron → `/api/madlib?action=keeper` |
| Composer: template chips, sentence with tappable blanks, live odds, post + first bet | **new**, inside the existing composer | `src/madlib/MadLibComposer.tsx`, mounted as a "Mad Lib market" tab in `PostComposer.tsx` |
| Feed card: matches PostCard; sentence, odds, YES/NO, "Pay $X, get $Y", countdown, source note, settled + claim states | **new**, interleaved in the existing For you feed | `src/madlib/MadLibCard.tsx`, `HomeView.tsx` |
| Client state + API wrapper | **new** | `src/madlib/useMadlibStore.ts`, `src/madlib/api.ts`, `src/madlib/format.ts` |
| Setup + end-to-end test | **new** | `scripts/madlib-setup.ts`, `scripts/madlib-e2e.ts` |
| Wallets (Privy embedded + external), feed, composer sheet, styling | reused | unchanged |

## Pricing
- **Fair probability:** within 14 days, the share of GFS ensemble members (Open-Meteo ensemble API) above the threshold. Further out, the historical base rate (Open-Meteo archive, 15 years, ±3 days around the date). Earthquakes use the USGS 20-year count turned into a Poisson probability over the window.
- **On-chain price:** fair probability plus half the margin on each side, plus a skew from net exposure (more YES buying makes YES pricier), clamped to 2–98¢. Each share pays 1 USDC.

## Risk rules (enforced in the program)
- **Cutoff per market:** `cutoff_ts` is set by the template. Rain closes 48h before the date. Earthquakes are window markets and settle YES early as soon as USGS logs a match.
- **Max payout per wallet:** `wallet_payout_cap`, per side, per market.
- **Max house exposure per market:** each market is fully collateralized. The house funds the vault with `market_cap` at creation, and `buy` rejects any trade where max(YES shares, NO shares) minus premiums exceeds that funding. That side shows "sold out" on the card.
- **Max house exposure per region per day:** a `RegionDay` PDA covers each ~1° cell and UTC day.

## Dedupe
Params are normalized (lat/lon rounded to 0.1°, same date, same threshold) and hashed. The market PDA is seeded by `template_id + params_hash`, so an identical market can't exist twice, and the composer offers to open the existing one instead.

## Trust model
The house key co-signs every market with its fair price, and acts as keeper and resolver for the hackathon. An oracle (e.g. Switchboard) would replace the resolver later.

## Cut order if time runs short
Rain end to end → feed card polish → dedupe → earthquake → flights. Flights are skipped because there's no flight-data API key.
