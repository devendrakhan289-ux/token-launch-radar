# Token Launch Radar

A make.fun bounty entry: which DeFi protocols record no token yet, what a launch
could be worth, and how to farm each one before it happens.

## Model

Everything is derived from the sealed DefiLlama snapshot (`/input/snapshot.json`),
nothing is hardcoded per protocol:

1. **Live peers price TVL.** For protocols whose token already trades, take
   `mcap_usd / tvl_usd`; each category's median is its pricing multiple, with
   thin categories shrunk toward the global median.
2. **Adjustments.** 7-day TVL momentum (damped, capped), years tracked with no
   token recorded (saturating), and chain breadth.
3. **Exclusions.** Wrapped, staked, bridged and exchange products are set
   aside — their token already trades. The board covers every watchlist
   protocol and reaches below the $50M floor for early finds.

## Run

Node 22.18+ (or newer), standard library only:

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Writes `board.json` (200 ranked rows with farm plans), `data.js`, the static
offline `dashboard/` (board, filters, per-protocol detail), `screenshots/` and
`dossier.json` into the output directory. Open `out/dashboard/index.html` in a
browser — it renders with no network.

## Layout

- `main.ts` — entrypoint, grader contract (`/input`, `/output`)
- `lib/model.ts` — pricing model, farm plans, board self-check
- `dashboard/` — static page (`index.html`, `app.css`, `app.js`)
- `vendor/makefun-board.ts` — make.fun dossier library from the kit
- `screenshots/` — board, detail and filtered views

Implied value is the model's claim, not a prediction that a token will launch,
and not financial advice.
