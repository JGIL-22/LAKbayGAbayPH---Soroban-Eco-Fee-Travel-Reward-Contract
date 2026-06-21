# LAKbayGAbayPH — Soroban Eco-Fee & Travel-Reward Contract

> Turn "I've been there" into real support: pay a tamper-proof ecological fee to a
> Philippine province's local tourism fund, and earn XLM back for completing
> bucket-list goals — all on Stellar, from a Freighter wallet.

This is the Soroban smart contract powering the **Support Local Tourism** and
**Bucket List rewards** features of [LAKbayGAbayPh](../../index.html), a travel
tracker for the 82 Philippine provinces.

---

## The Idea (Stellar submission format)

**PROJECT NAME**
LAKbayGAbayPH

**PROBLEM**
A 24-year-old Manila office worker who just spent a weekend swimming in Oslob,
Cebu wants to chip in ₱50 for reef upkeep, but the only options are an
unaccounted cash drop-box at the site or a bank transfer that costs ₱15–50 in
fees on a ₱50 gift — so she (like most visitors) gives nothing, and the LGU's
conservation fund stays empty.

**SOLUTION**
From the LAKbayGAbayPh map she taps **Support** on a province she actually
visited, signs one Freighter transaction, and the Soroban contract instantly
forwards the XLM eco-fee to that province's tourism treasury while recording an
on-chain "proof-of-visit" — Stellar settles the micro-gift in ~5 seconds for a
fraction of a centavo on a public ledger any donor or auditor can verify.

**STELLAR FEATURES USED**
- ✅ XLM transfers (native asset via the Stellar Asset Contract)
- ✅ Soroban smart contracts (fee routing, per-province tallies, reward payouts)
- ⬜ Custom tokens · Built-in DEX · Trustlines · Clawback/Compliance — *not needed for the MVP*

**TARGET USERS**
Filipino domestic travelers aged 18–35, smartphone-first, who already log the
provinces they've visited and want to "give back" to places they love; plus the
**LGU / NGO tourism offices** (e.g., Oslob, Coron, El Nido) that receive and can
publicly audit the funds.

**CORE FEATURE (MVP)** — demo-able in under 2 minutes
1. User action: pick a *visited* province + a 10 XLM eco-fee, click **Pay**, approve in Freighter.
2. On-chain action: `pay_fee` transfers the XLM to the province treasury and bumps that province's `total_fees` + `visit_count`.
3. Result: the modal shows the Stellar Expert tx link and the province's updated running total — live, in seconds.

**WHY THIS WINS**
It moves real money to real local economies with full on-chain transparency
(transparent fund distribution + charity), and it bridges an existing web2 habit
(travel tracking) into web3 micro-donations — concrete users, a Philippine
local-economy story, and composable on-chain visit data judges can actually try.

**OPTIONAL EDGE (shipped)**
Gamified rewards — completing a bucket-list goal calls `claim_reward` to drop
**1 XLM** straight into the traveler's wallet (once per goal); plus
visited-only province targeting and live geolocation that names your exact city
(handling Manila Bay reclamation land via OpenStreetMap reverse geocoding).
*Future edge:* USDC settlement through a Philippine Stellar anchor for fiat
cash-out by LGUs.

**CONSTRAINTS**
- REGION: SEA (Philippines)
- USER TYPE: Students / Creators (young travelers) + NGOs/LGUs (fund recipients)
- COMPLEXITY: Soroban required · Web app · Mobile-first
- THEME: Charity & donations + Transparent fund distribution

---

## Timeline (bootcamp scope)

| Phase | What | Status |
|-------|------|--------|
| Day 1 | Contract design: `pay_fee`, per-province storage, treasury routing | ✅ |
| Day 2 | Reward flow: `claim_reward` / `has_claimed` / `reward_balance` + 5 unit tests | ✅ |
| Day 3 | Testnet deploy + initialize + fund reward pool | ✅ |
| Day 4 | Frontend: Freighter connect, visited-only picker, geolocation popout | ✅ |
| Day 5 | Polish, end-to-end demo, README/submission | ✅ |

## Vision and Purpose

Tourism is one of the Philippines' largest livelihoods, yet the conservation and
community funds behind each destination are opaque and hard to contribute to.
LAKbayGAbayPH's purpose is to make supporting a place as frictionless as
remembering you've been there — and to make every peso of support **publicly
traceable on-chain**, so travelers trust where their money goes and LGUs can
prove it was used. The long-term vision: a transparent, province-by-province
"local tourism fund" ledger for all 82 provinces, with optional fiat cash-out
via local anchors.

## Stellar features used (technical)

- **Soroban smart contract** — `pay_fee`, `claim_reward`, and read-only getters.
- **Native XLM via the Stellar Asset Contract (SAC)** — `TokenClient::transfer`
  for both the eco-fee (payer → treasury) and the reward (contract → traveler).
- **Contract-held balance** — the contract custodies a reward pool and authorizes
  its own outbound transfers (no backend secret key required).
- **Persistent storage with TTL bumps** — per-province totals/visit counts and
  per-`(wallet, goal)` claim records.

---

## Live deployment (Stellar Testnet)

| | |
|---|---|
| **Contract ID** | `CCM6V5ILIWFGEZRLMHNUBKRIN46TI3Y6DVBVMUTVRVN224NRFDA5EUMS` |
| **Network** | Testnet (`Test SDF Network ; September 2015`) |
| **Native XLM SAC** | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` |
| **Explorer** | https://stellar.expert/explorer/testnet/contract/CCM6V5ILIWFGEZRLMHNUBKRIN46TI3Y6DVBVMUTVRVN224NRFDA5EUMS |

The frontend reads this ID from [`js/stellar-config.js`](../../js/stellar-config.js).

---

## Prerequisites

```bash
# Recent Rust toolchain (soroban-sdk 26.x needs it) + the wasm target.
rustup update stable
rustup target add wasm32v1-none        # Stellar CLI 27.x builds for wasm32v1-none

# Stellar CLI 27.x (replaces the old `soroban-cli`).
# Windows: winget install --id Stellar.StellarCLI
# macOS/Linux: cargo install --locked stellar-cli --features opt
stellar --version                      # tested with stellar 27.0.0
```

Create a funded Testnet identity (no real money — Friendbot test XLM):

```bash
stellar keys generate lakbay-deployer --network testnet --fund
stellar keys address lakbay-deployer
```

## How to build

```bash
# from contracts/eco_fee
stellar contract build
# -> produces target/.../wasm32v1-none/release/eco_fee_contract.wasm
```

## How to test

```bash
cargo test          # 5 unit tests, all native (no wasm needed)
```

## How to deploy to Testnet

```bash
stellar contract deploy \
  --wasm target/wasm32v1-none/release/eco_fee_contract.wasm \
  --source lakbay-deployer \
  --network testnet
# prints a contract ID starting with "C..." — paste it into js/stellar-config.js

# One-time initialize (admin + treasury can be your deployer address):
stellar contract invoke \
  --id <YOUR_CONTRACT_ID> --source lakbay-deployer --network testnet \
  -- initialize \
  --admin <YOUR_PUBLIC_KEY> \
  --treasury <YOUR_TREASURY_KEY> \
  --token CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC

# Fund the reward pool so claim_reward can pay out (e.g. 100 XLM):
stellar contract invoke \
  --id CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC \
  --source lakbay-deployer --network testnet \
  -- transfer --from <YOUR_PUBLIC_KEY> --to <YOUR_CONTRACT_ID> --amount 1000000000
```

## Sample CLI invocation (the MVP function, dummy args)

```bash
# MVP: pay a 1 XLM eco fee for Palawan (amount is in stroops; 1 XLM = 10,000,000).
stellar contract invoke \
  --id CCM6V5ILIWFGEZRLMHNUBKRIN46TI3Y6DVBVMUTVRVN224NRFDA5EUMS \
  --source lakbay-deployer --network testnet \
  -- pay_fee \
  --payer GC4SUUK3W77IOQ2FJL2C7WT23QIUTPNS7TGV6PW6RLSR4YA2DMQ473AM \
  --province Palawan \
  --amount 10000000

# Read back the running total + visit count for that province.
stellar contract invoke --id CCM6V5ILIWFGEZRLMHNUBKRIN46TI3Y6DVBVMUTVRVN224NRFDA5EUMS \
  --source lakbay-deployer --network testnet -- get_total_fees --province Palawan
stellar contract invoke --id CCM6V5ILIWFGEZRLMHNUBKRIN46TI3Y6DVBVMUTVRVN224NRFDA5EUMS \
  --source lakbay-deployer --network testnet -- get_visit_count --province Palawan

# Reward MVP: claim 1 XLM for a completed bucket-list goal (once per wallet+goal).
stellar contract invoke --id CCM6V5ILIWFGEZRLMHNUBKRIN46TI3Y6DVBVMUTVRVN224NRFDA5EUMS \
  --source lakbay-deployer --network testnet \
  -- claim_reward \
  --to GC4SUUK3W77IOQ2FJL2C7WT23QIUTPNS7TGV6PW6RLSR4YA2DMQ473AM \
  --item whaleshark
```

> Note: `--province` / `--item` are Soroban `Symbol`s — alphanumeric only, no
> spaces (the frontend slugs names, e.g. `Metro Manila` → `MetroManila`).

## End-to-end demo (frontend)

1. Open the site, click **🌱 Support** on the map.
2. Connect Freighter (set it to **Testnet**).
3. Pick a province you've marked Visited/Stayed + an eco-fee amount → **Pay**.
4. Approve in Freighter → the modal shows the tx hash and the province total updates.
5. Tick a **Bucket List** goal → approve → **1 XLM lands in your wallet.**

## Going to Mainnet later

Redeploy with `--network public`, get the mainnet native asset id with
`stellar contract id asset --asset native --network public`, switch Freighter to
Public, and flip `NETWORK` in `js/stellar-config.js`. Don't, until you're ready
for real money.

---

## License

MIT License — Copyright (c) 2026 John Gil Mayor (LAKbayGAbayPh).

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
the Software, and to permit persons to whom the Software is furnished to do so,
subject to the inclusion of the above copyright notice and this permission
notice in all copies or substantial portions of the Software. THE SOFTWARE IS
PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.
