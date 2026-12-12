# Token Radar v5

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

[![make.fun](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)