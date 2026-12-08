# DelayHedge

**Your flight is late. Get paid before you land.**

DelayHedge turns every flight number into its own prediction market on Solana. The question: *will flight KL641 on 8 Dec arrive two or more hours late, or be cancelled?* A traveler buys YES as a personal hedge. If the flight is late, each YES token redeems for 1 dUSDC. People who follow weather, crew news and live ADS-B tracks trade the price, so the YES price is a live, crowd-sourced delay probability for that exact flight.

Every market runs on the open **$PREDICT pm-AMM** (Paradigm's dynamic pm-AMM), program `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` on devnet.

## Live on devnet

- **App:** https://delayhedge.vercel.app (mirror: https://bryankwandou.github.io/delayhedge/)
- **Demo video, 1:51, every transaction real and on devnet:** https://delayhedge.vercel.app/demo.mp4 (also on the landing page)
- **pm-AMM program** (Predict, unchanged): [`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`](https://solscan.io/account/GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y?cluster=devnet)
- **dh_attest program** (Pinocchio, built here): [`7e9zJ4Rr98J1P6YgQwpXgEqEQqHqpo9XQDLG9981yuPs`](https://solscan.io/account/7e9zJ4Rr98J1P6YgQwpXgEqEQqHqpo9XQDLG9981yuPs?cluster=devnet)
- **dh_dispenser program** (Anchor, built here): [`DTV1h8T9dDGzcEzsa4mbVxa45C3H2U3Fmwxc1S9nHbQa`](https://solscan.io/account/DTV1h8T9dDGzcEzsa4mbVxa45C3H2U3Fmwxc1S9nHbQa?cluster=devnet)
- **dUSDC mint** (PDA of the dispenser): [`5wmRLiK7uJ5i7pDoEzBvj8J9xq9d4fd2MWnufbFqAbm`](https://solscan.io/account/5wmRLiK7uJ5i7pDoEzBvj8J9xq9d4fd2MWnufbFqAbm?cluster=devnet)
- **Flight markets:** 12 pm-AMM markets for real scheduled flights (KL641, KL642, B6623, DL400, BA115, BA286, UA1205) on 7 to 10 Dec 2026, plus one end-to-end test market. Schedules come from public flight-status pages (`app/scripts/flights.json`).
- **Settled with evidence:** the four 7 Dec flights landed on time. For each one the evidence was written on-chain with `dh_attest` first, then the pm-AMM market was resolved NO. Signatures: [`proof/resolutions-2026-12-07.json`](proof/resolutions-2026-12-07.json).

## Traction, counted on-chain

Measured with `node app/scripts/stats.cjs` on 8 Dec 2026 ([`proof/onchain-stats.json`](proof/onchain-stats.json)):

| Markets | Transactions | Swaps | Distinct traders | dUSDC volume | Fees to LPs and creator | Resolved | Claims |
|---|---|---|---|---|---|---|---|
| 13 | 37 | 4 | 3 | 54.85 | 1.10 | 5 | 1 |

All four swaps so far come from our own test wallets, including the two recorded in the demo video. The numbers prove the whole loop works on-chain (claim, buy, open a market, attest, resolve, claim). They are not proof of demand yet.

## The problem

Only **76.42%** of US airline flights arrived on time in 2025, so nearly one in four ran 15+ minutes late, was cancelled or diverted ([BTS Annual Airline On-Time Rankings 2003-2025](https://www.bts.gov/topics/airlines-and-airports/annual-airline-time-rankings-2003-2025), all marketing carriers).

- In the US, airlines must refund cancelled flights but owe **no cash compensation for delays** ([Al Jazeera, 14 Nov 2025](https://www.aljazeera.com/economy/2025/11/14/trump-admin-to-end-plan-requiring-airlines-to-pay-passengers-for-delays)). The proposed rule that would have required it was **withdrawn on 17 Nov 2025** ([Federal Register](https://www.govinfo.gov/content/pkg/FR-2025-11-17/html/2025-20042.htm)).
- Delays are expensive for passengers. The NEXTOR *Total Delay Impact Study* (2010) put the cost of US domestic flight delays at $32.9B, of which $16.7B fell on passengers ([UC Berkeley Engineering](https://engineering.berkeley.edu/news/2010/11/flight-delays-cost-more-than-just-time/)).
- Disruption is ongoing. Dense fog at Amsterdam Schiphol hit more than 250 flights on 30 Nov 2026 ([NL Times](https://nltimes.nl/node/93521)).

## What came before, and why it failed

- **AXA Fizzy** (Ethereum, 2017) sold automatic flight-delay insurance and stopped in 2019, citing low demand and weak distribution ([Post Online](https://www.postonline.co.uk/personal/4461796/axa-stops-selling-blockchain-flight-delay-product)). It needed an insurer's balance sheet and licence, and it set the price itself.
- **Etherisc FlightDelay** (Devcon2, 2016) was an on-chain insurance dapp; its own review lists the flaws it hit ([lessons learned](https://medium.com/the-future-requires-more/flight-delay-dapp-lessons-learned-a59e4e39a8d1)).
- **Kalshi** paused its airport markets over insider concerns and came back with one narrow JFK cancellation contract for about 1,000 institutional users ([Fortune](https://fortune.com/2026/07/27/kalshi-tiptoes-back-into-canceled-flight-markets-with-jfk-airport-wager/)), then was sued by FlightAware over the flight data it used to settle ([TechCrunch](https://techcrunch.com/2026/08/11/flightaware-sues-kalshi-over-flight-cancellation-prediction-markets/)). Nobody offers per-flight markets to travelers.

DelayHedge drops the insurer. The price comes from a market, the counterparty is a pm-AMM pool that anyone can fund, and a market for any flight can be opened permissionlessly in one transaction.

## Why the pm-AMM (and not an order book, LMSR or a constant-product AMM)

A flight-delay question has a hard deadline: the answer is known the moment the plane is `threshold` minutes past its scheduled arrival. DelayHedge sets each market's `end_ts` to exactly that moment.

- **Constant-product AMM:** near the deadline anyone watching a live flight tracker knows the outcome and drains LPs. Loss-versus-rebalancing explodes at the end.
- **Dynamic pm-AMM:** liquidity is `L_eff = L0 · √(T − t)`. The pool gets shallower as the answer approaches, so LPs' expected loss to informed traders is spread evenly over the market's life (Moallemi and Robinson, [Paradigm 2024](https://www.paradigm.xyz/2024/11/pm-amm)). The pool stays tradable until the last minute instead of being withdrawn.
- **Order book:** thousands of separate flights a day, each needing its own market maker. Nobody quotes them.
- **LMSR:** needs a fixed subsidy per market and ignores time to expiry.
- **Parimutuel:** no price until the end, so a traveler can't know what a $100 hedge costs today.

The pm-AMM also gives a clean consumer quote. DelayHedge inverts the pm-AMM swap curve to answer "I want $100 back if it goes wrong: what does that cost right now?"

## Why Solana

A $20 hedge only makes sense if fees are tiny. Solana transactions cost a fraction of a cent and confirm in about a second, and the pm-AMM program is already live there.

## Live flight data

`/api/flight?f=BA286` returns the airline and route (adsbdb) and, while the aircraft is transmitting, its live altitude, speed, position and type from open ADS-B data (adsb.lol). No API key. The boarding pass shows it and refreshes every minute. The route map is a real zoomable map (Leaflet + Esri Canvas tiles, no key) that draws every market's route and plots live aircraft for open markets.

## What was built during the hackathon

Everything in this repository is new:

| Part | Path | What it does |
|---|---|---|
| Web app | `app/src` | Departure board of flight markets, "Hedge my flight" (route lookup, payout-based quote, one-click buy), opening a market for any flight, resolve and claim, "My hedges", on-chain evidence card. English by default, also Indonesian, Spanish and Chinese |
| Evidence program | `programs/dh_attest` | Pinocchio program (no Anchor). Before settling, the market authority writes scheduled and actual arrival, delay and a source URL into a PDA per market. Only the pm-AMM market's own authority can write it, and only once |
| dUSDC dispenser | `programs/dh_dispenser` | Anchor program: each wallet can claim 250 dUSDC play money once, so judges can try the app without a public faucet |
| Flight market encoding | `app/src/flight.ts` | On-chain market name `DH|<FLIGHT>|<YYYYMMDD>|<ORIG>-<DEST>|<MIN>`, so markets are fully on-chain and discoverable with no database |
| pm-AMM layer | `app/src/pmamm.ts` | Markets filtered by collateral mint (memcmp), live price from reserves scaled to the current `L_eff`, inverse quote (spend for a target payout), wallet state in one batched RPC call |
| Booking email reader | `app/api` | Paste an airline confirmation email and the form fills itself. Uses Groq when a server key is set, a tested pattern parser otherwise |
| Operator scripts | `app/scripts` | Seed markets for real flights, attest evidence, resolve, list status, count on-chain activity |
| Demo pipeline | `video/` | Records the live app with a Wallet Standard test wallet that signs in Node (real devnet transactions), adds voice-over, music and captions |

## Tests

```bash
cd programs/dh_dispenser && cargo +stable test -p tests   # 5 LiteSVM tests
cd programs/dh_attest/tests-svm && cargo test             # 7 LiteSVM tests on the deployed .so
cd app && npm test                                        # booking-email parser
cd app && node scripts/e2e.cjs                            # devnet: claim, buy, resolve, claim payout
```

LiteSVM tests fund accounts with `set_account`; nothing in this repository requests an airdrop.

## Try it

0. Short on time? Watch the [demo video](https://delayhedge.vercel.app/demo.mp4).
1. Switch Phantom, Solflare or Backpack to **Devnet**. You need about 0.05 devnet SOL for fees.
2. Open the app and connect your wallet. Click **Get 250 dUSDC**.
3. Pick a flight on the Departures board. Choose **Protect me**, pick a payout, then **Buy hedge**.
4. Or open **Hedge my flight**, type your flight number and scheduled arrival, and open a new market.
5. After the flight lands, the market creator resolves it. Winners click **Claim payout** under **My hedges**.

Run locally:

```bash
cd app
npm install
npm run dev
```

Operator scripts (devnet, need the market authority keypair):

```bash
node scripts/status.cjs                       # all DelayHedge markets
node scripts/seed-markets.cjs --seed 300      # open markets for scripts/flights.json
node scripts/resolve.cjs <MARKET_PDA> yes|no  # after end_ts, from public flight data
```

## Honest limits

- **Resolution is still admin-based.** The pm-AMM program lets only the market authority resolve. DelayHedge adds a public paper trail: the authority must first write the flight record to `dh_attest`, which can never be overwritten, so a wrong settlement is provable after the fact. It is not prevented yet. A signed flight-status oracle is the next step. The app links open data (ADS-B, BTS) and avoids proprietary feeds (see the FlightAware v. Kalshi suit).
- **Devnet and play money.** dUSDC has no value. This is a prediction market, not insurance.
- **Insider risk.** Crew or airline staff could in theory influence a delay. Position caps per flight would be needed before real money.
- **Route lookup.** The keyless adsbdb.com route API is sometimes wrong for IATA numbers, so the app asks the user to confirm the route on their ticket.
- **Public RPC.** The app uses the public devnet endpoint, which throttles bursts. Reads are batched and retried; a dedicated RPC would remove the waits.

## Credits

Music in the demo: "The Upbeat Inspiring Corporate" from Pixabay (Pixabay Content License). Voice: Microsoft neural text-to-speech. Flight schedules and arrival times: public trip.com / VariFlight status pages.
