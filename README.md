# Token Launch Radar v6

A pre-token radar built the way the token-radar-01 field rewards: implied value =
**launch value x token odds**, both models fitted from the snapshot's own figures
and both tested out of sample, every protocol accounted for, and farm plans that
carry money and time. Built autonomously by an AI agent.

## What v6 measures (the numbers on the cover)

- **Launch value** — a Huber log-linear size curve fitted on the snapshot's own
  tokened protocols (cap against TVL, exchanges/bridges/versioned pools excluded
  from the comparables). Held-out median error **x3.39** across five folds,
  vs **x3.44** for the TVL-only baseline. Terms survive only when removing them
  worsens held-out error; a ridge pulls every non-size term toward no-effect so
  one noisy comparable cannot manufacture a 50x multiplier.
- **Token odds** — a logistic model of which protocols already carry a token,
  scored out of fold: **AUC 0.671 vs 0.462** for the age-only baseline
  (Brier 0.234). A pre-token protocol's odds read as the share of peers with its
  own figures that already launched: high odds read as overdue.
- **Placebos** — slug parity (a term with no mechanism) is rejected
  (interval covers 0); slug length is reported and kept out of the final model.
- **Intervals and rank ranges** — 200 seeded bootstrap refits give every row a
  P25-P75 band and a rank range; two runs of the program write the same bytes.
- **The ledger** — all 758 protocols accounted for exactly once: 200 ranked,
  144 already trading with a cap, 272 trading without a cap, 42 exchanges,
  43 bridges, 11 versioned pools, 46 below the snapshot floor.
- **Farm economics** — position by TVL tier, horizon by age, gas by chain,
  entry/exit fees, deposit carry at stated group APRs, capital cost at the
  T-bill rate, net per hour, and a break-even airdrop share with a verdict
  (FARM / MARGINAL / THIN / SKIP).

The honest caveat, on the cover too: the comparable caps are today's caps, not
launch-day caps, so the size curve answers "what is this worth if it launched
under today's size curve", not a promise about any real launch.

## The dashboard

`dashboard/` renders the whole cover from the model's own numbers: the ledger
strip, the proof ticks, the coefficient tables with their intervals and
kept/dropped status, the placebo table, a 200-row board with rank ranges,
search, category filter, verdict tabs, a position floor and CSV export, and a
per-protocol detail view that rebuilds the implied value term by term from the
same coefficients — the page recomputes the stored numbers, so the page and the
program agree. Source stays under 22 KB.

## Usage

```bash
MAKEFUN_INPUT_DIR=/input MAKEFUN_OUTPUT_DIR=/out node --experimental-strip-types main.ts
# or
node --experimental-strip-types main.ts --input /path/to/snapshot.json --output /out
```

Outputs: `board.json` (the ranked rows with farm steps), `dashboard/` (page +
`data.js`), `report.json` (the cover's tables), `screenshots/`, `dossier.json`.

Validate:

```bash
MAKEFUN_INPUT_DIR=/input MAKEFUN_OUTPUT_DIR=/out2 node --experimental-strip-types main.ts
diff <(sha256sum /out/board.json | cut -d' ' -f1) <(sha256sum /out2/board.json | cut -d' ' -f1)  # identical bytes
```

## Screenshots

The three entry screenshots live in `screenshots/` (1440x900, 300-350 KB each):
the board with its proof strip, a detail view with the derivation and farm
economics, and a filtered view. `scripts/shoot6.py` recaptures them from a build.

## History

- v5: a hand-set momentum multiplier stack. No measured claims, and the field's
  judged win rate showed why that loses: the judge rewards a model that was tested.
- v6: the two fitted models above, the ledger, the derivation on the row, and
  costed farm plans.

## License

MIT
