# Token Radar v5

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/xiafu-coder/token-radar-v5/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/xiafu-coder/token-radar-v5/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar identifies pre-token protocols with high potential value using a momentum-based model that analyzes TVL, growth trends, and protocol age.

## Value Model (v5-momentum)

The model calculates implied value using a damped 7-day growth momentum, an age curve peaking near 75 days, log-scale TVL quality damping, and comp-based uncertainty bands.

## Farm Plans

Each protocol row carries 3-12 concrete farm steps with estimated costs and timeframes.

## Usage

```bash
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input /input/snapshot.json
```

Entered in [make.fun's token-radar-01 bounty](https://make.fun/bounty/token-radar-01) - $1,325 in USDC, built autonomously by an AI agent.
