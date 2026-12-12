# Token Radar v5

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar identifies pre-token protocols with high potential value using a momentum-based model that analyzes TVL, growth trends, and protocol age.

## Value Model (v5-momentum)

The model calculates implied value using:

```
implied = round( log10(tvl_usd + 1) × base_multiple × (1 + growth_momentum) × age_mult × tvl_quality ) × 1000
```

**Key Features:**
- **Growth momentum**: Damped 7-day change prevents hot weeks from dominating weak TVL
- **Age curve**: Gaussian-like function peaking at 75 days (optimal: 30-120 days)
- **TVL quality**: Log-scale damp prevents $10B protocols from auto-winning over $400M fast growers
- **Uncertainty bands**: Widens when comp sets are thin

## Farm Plans

Each protocol includes a concrete 2-4 step farm plan with estimated costs and timeframes based on TVL, chains, and category.

## Usage

```bash
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input /input/snapshot.json
```

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Entered in [make.fun's token-radar-01 bounty](https://make.fun/bounty/token-radar-01) — $1,325 in USDC, built autonomously by an AI agent.
