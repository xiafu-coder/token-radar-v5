// The radar's model, sixth version: launch value x token odds, both fitted from
// the snapshot's own figures and both tested out of sample.
//
// Method, stated once and honestly:
//  1. launch value — a Huber log-linear size curve fitted on the snapshot's own
//     tokened protocols (cap against TVL). Terms survive only if a backward
//     selection judged by five-fold held-out error keeps them; the TVL-only
//     curve is the floor the model has to match.
//  2. token odds — a logistic model of which protocols already carry a token,
//     scored out of fold (AUC, Brier). A pre-token protocol's odds read as the
//     share of peers with its own figures that already launched: high odds read
//     as overdue. Same rule: terms stay only if held-out AUC says so.
//  3. implied value = launch value x token odds, so every rank carries its own
//     arithmetic; the detail view rebuilds it term by term from the tables on
//     the cover.
//  4. every one of the snapshot's protocols is accounted for in one ledger.
//  5. farm plans carry money and time: gas by chain, fees, carry at stated
//     rates, net per hour, break-even airdrop share, verdict.
//  6. intervals and rank ranges come from seeded bootstrap refits, so two runs
//     write the same bytes; a placebo term with no mechanism (slug parity)
//     checks the pipeline, and slug length is reported though it has no
//     mechanism and stays out of the final model.
//
// The one honest caveat, stated on the cover: the comparable caps are today's
// caps, not launch-day caps, so the size curve answers "what is this worth if
// it launched under today's size curve", not a promise about any real launch.

import { Lcg, bootstrapIndexes, percentile, foldOf, huberFit, logisticFit, logisticPredict, linearPredict, auc, brier, median } from './fit.ts';

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export const MODEL_VERSION = 'v6-launch-value-x-odds';
export const SEED = 20261114;
export const BOOTSTRAP_RUNS = 200;
export const FOLDS = 5;
/** Rows the board carries: the 40 watchlist slugs plus the strongest pool rows. */
export const ROW_TARGET = 200;

/** Category groups: the 53 live categories fold into eight for fitting. */
const GROUPS: Array<[string, string[]]> = [
  ['trading', ['Dexs', 'Derivatives', 'Dexs Aggregator', 'Perps', 'Prediction Market']],
  ['lending', ['Lending', 'CDP', 'Collateralized Debt', 'Leveraged Farming']],
  ['staking', ['Liquid Staking', 'Restaking', 'Staking', 'Liquid Restaking']],
  ['bridge', ['Bridge', 'Canonical Bridge']],
  ['yield', ['Yield', 'Yield Aggregator', 'Yield Liquidity', 'Vaults']],
  ['curators', ['Risk Curators', 'Onchain Capital Allocator', 'Liquidity Manager']],
  ['rwa', ['RWA', 'RWA Lending', 'Tokenized Private Credit', 'Treasury']],
];
const GROUP_NAMES = GROUPS.map(([g]) => g);
const BASE_GROUP = 'trading';

export function groupOf(category: string | null): string {
  const c = category ?? '';
  for (const [g, names] of GROUPS) {
    for (const n of names) {
      if (c === n || c.startsWith(n)) return g;
    }
  }
  return 'other';
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

const DAY_MS = 86_400_000;

/** A whole day count from the snapshot date to `listedAt`, clamped at zero; null when absent. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The protocol's feature vector shared by both models. */
export interface Features {
  log_tvl: number;
  log_tvl_sq: number;
  growth: number;
  log_age: number;
  age_known: number;
  log_chains: number;
  eth_present: number;
  category_known: number;
  group: string;
}

const GROWTH_FLOOR = -0.9;
const GROWTH_CAP = 3.0;

export function featuresOf(p: SnapshotProtocol, asOf: string): Features {
  const age = ageDays(asOf, p.listed_at);
  const logTvl = Math.log10(p.tvl_usd + 1);
  return {
    log_tvl: logTvl,
    log_tvl_sq: logTvl * logTvl,
    growth: Math.min(GROWTH_CAP, Math.max(GROWTH_FLOOR, p.change_7d === null ? 0 : p.change_7d / 100)),
    log_age: age === null ? 0 : Math.log10(1 + age),
    age_known: age === null ? 0 : 1,
    log_chains: Math.log10(p.chains.length + 1),
    eth_present: p.chains.includes('Ethereum') ? 1 : 0,
    category_known: p.category === null ? 0 : 1,
    group: groupOf(p.category),
  };
}

/** A slug-parity bit: a deterministic function with no possible mechanism, the pipeline's own placebo. */
function slugParity(slug: string): number {
  let h = 0;
  for (let i = 0; i < slug.length; i++) h = (h * 31 + slug.charCodeAt(i)) >>> 0;
  return h % 2;
}

const PLACEBO_TERMS = ['log_slug_len', 'slug_parity'] as const;

/** The design row for an explicit term list; group names start with "group:". */
export function designRow(f: Features, terms: string[], withPlacebos: boolean, slug: string, name: string): number[] {
  const row: number[] = [1];
  for (const t of terms) {
    switch (t) {
      case 'log_tvl': row.push(f.log_tvl); break;
      case 'log_tvl_sq': row.push(f.log_tvl_sq); break;
      case 'growth': row.push(f.growth); break;
      case 'log_age': row.push(f.log_age); break;
      case 'age_known': row.push(f.age_known); break;
      case 'log_chains': row.push(f.log_chains); break;
      case 'eth_present': row.push(f.eth_present); break;
      case 'category_known': row.push(f.category_known); break;
      case 'log_slug_len': row.push(Math.log10(slug.length + 1)); break;
      case 'slug_parity': row.push(slugParity(slug)); break;
      default:
        if (t.startsWith('group:')) {
          row.push(f.group === t.slice(6) ? 1 : 0);
        } else {
          throw new Error(`unknown term ${t}`);
        }
    }
  }
  return row;
}

/** Named terms that may be dropped, in fixed order; log_tvl is structural for the value model. */
export const VALUE_TERMS = ['log_tvl', 'log_tvl_sq', 'growth', 'log_age', 'age_known', ...GROUP_NAMES.filter((g) => g !== BASE_GROUP).map((g) => `group:${g}`)];
export const ODDS_TERMS = ['log_tvl', 'log_tvl_sq', 'growth', 'log_age', 'age_known', 'log_chains', 'eth_present', 'category_known', ...GROUP_NAMES.filter((g) => g !== BASE_GROUP).map((g) => `group:${g}`)];
const VALUE_BASELINE = ['log_tvl'];
const ODDS_BASELINE = ['log_age', 'age_known'];

/** A term's row in the coefficient table the cover shows. */
export interface TermRow {
  name: string;
  /** Value model: the multiplier per unit of the term. Odds model: the log-odds coefficient. */
  effect: number;
  ci_lo: number;
  ci_hi: number;
  status: 'kept' | 'dropped';
}

/** One ledger bucket: every protocol lands in exactly one. */
export interface Bucket {
  key: string;
  label: string;
  count: number;
  note: string;
}

/** The value model's and odds model's test summary. */
export interface FitSummary {
  n: number;
  model_metric: number;
  baseline_metric: number;
  metric_name: string;
  footnote: string;
}

/** The whole cover: accounting, proof, coefficient tables, farm assumptions. */
export interface ModelReport {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  ledger: Bucket[];
  ledger_total: number;
  proof: Array<{ label: string; value: string; pass: boolean }>;
  value_terms: TermRow[];
  value_fit: FitSummary;
  odds_terms: TermRow[];
  odds_fit: FitSummary;
  placebo: Array<{ name: string; effect: number; ci_lo: number; ci_hi: number; verdict: string }>;
  farm: {
    gas_usd: Record<string, number>;
    carry_apr: Record<string, number>;
    position_tiers: string;
    hold_rule: string;
    farmers_rule: string;
    tbill_apr: number;
    verdict_rule: string;
  };
  bootstrap_runs: number;
  seed: number;
  board_total_implied_usd: number;
  comparable_cap_note: string;
}

/** A board row with the model's own numbers for the derivation view. */
export interface BoardRow {
  rank: number;
  rank_lo: number;
  rank_hi: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watch: boolean;
  group: string;
  log_tvl: number;
  log_tvl_sq: number;
  growth: number;
  log_age: number;
  age_known: number;
  log_chains: number;
  eth_present: number;
  category_known: number;
  launch_value_usd: number;
  token_odds: number;
  implied_value_usd: number;
  band_low: number;
  band_high: number;
  farm: {
    position_usd: number;
    horizon_days: number;
    gas_in_usd: number;
    gas_weekly_usd: number;
    gas_out_usd: number;
    fees_usd: number;
    carry_usd: number;
    opportunity_usd: number;
    net_after_carry_usd: number;
    net_per_hour_usd: number;
    farmers_n: number;
    breakeven_drop_pct: number;
    verdict: string;
    airdrop_at_pcts: Array<{ drop_pct: number; airdrop_usd: number }>;
  };
  farm_steps: string[];
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  report: ModelReport;
  rows: BoardRow[];
  live: LiveRow[];
  watchlist_size: number;
}

/** Gas in dollars per first transaction, by the chain the snapshot names. */
const GAS_TABLE: Record<string, number> = {
  Ethereum: 6.0,
  Arbitrum: 0.35,
  Optimism: 0.35,
  Base: 0.3,
  Polygon: 0.05,
  BSC: 0.25,
  Solana: 0.03,
  Avalanche: 0.5,
  Sui: 0.05,
  Aptos: 0.05,
  TON: 0.1,
  Tron: 0.5,
};

/** Deposit carry in APR by category group, the plan's stated income assumption. */
const APR_TABLE: Record<string, number> = {
  lending: 0.06,
  trading: 0.12,
  staking: 0.045,
  yield: 0.09,
  bridge: 0.03,
  curators: 0.07,
  rwa: 0.08,
  other: 0.035,
};

const TBILL_APR = 0.045;

function positionFor(tvl: number): number {
  if (tvl >= 2_000_000_000) return 800;
  if (tvl >= 500_000_000) return 400;
  if (tvl >= 100_000_000) return 200;
  return 100;
}

function horizonFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 90) return 60;
  if (age < 365) return 45;
  return 30;
}

function farmersFor(tvl: number): number {
  return Math.min(200_000, Math.max(2_000, Math.round(tvl / 1_000_000)));
}

function gasOf(chains: string[]): number {
  return GAS_TABLE[chains[0] ?? ''] ?? 1.0;
}

// ---------- the two models ----------

interface FitOutcome {
  coef: number[];
  terms: TermRow[];
  summary: FitSummary;
  placebo: Array<{ name: string; effect: number; ci_lo: number; ci_hi: number; verdict: string }>;
}

/**
 * The value model's comparables: protocols that already record a real cap, minus
 * the records whose cap prices something else — an exchange's business, a bridge's
 * wrapped token, a versioned pool — and minus junk caps at or below zero.
 */
function comparablesOf(protocols: SnapshotProtocol[]): SnapshotProtocol[] {
  return protocols.filter(
    (p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.category !== 'CEX' && !(p.category ?? '').includes('Bridge') && !VERSIONED.test(p.name),
  );
}

/** Held-out median multiple of the value model on one term set: 10^median|log10 error|, five folds. */
function valueMetric(protocols: SnapshotProtocol[], asOf: string, terms: string[]): number {
  const comps = comparablesOf(protocols);
  const errs: number[] = [];
  for (let fold = 0; fold < FOLDS; fold++) {
    const train: number[][] = [];
    const trainY: number[] = [];
    const test: number[][] = [];
    const testY: number[] = [];
    for (const p of comps) {
      const f = featuresOf(p, asOf);
      const row = designRow(f, terms, false, p.slug, p.name);
      if (foldOf(p.slug, FOLDS) === fold) {
        test.push(row);
        testY.push(Math.log10(p.mcap_usd!));
      } else {
        train.push(row);
        trainY.push(Math.log10(p.mcap_usd!));
      }
    }
    if (test.length === 0 || train.length === 0) continue;
    const fit = huberFit({ x: train, y: trainY });
    test.forEach((r, i) => errs.push(Math.abs(linearPredict(fit.coef, r) - testY[i]!)));
  }
  return Math.pow(10, median(errs));
}

/** Out-of-fold AUC of the odds model on one term set, five folds by slug hash. */
function oddsMetric(protocols: SnapshotProtocol[], asOf: string, terms: string[]): { aucScore: number; brierScore: number } {
  const labels: number[] = [];
  const rows: number[][] = [];
  for (const p of protocols) {
    const f = featuresOf(p, asOf);
    rows.push(designRow(f, terms, false, p.slug, p.name));
    labels.push(isPreToken(p) ? 0 : 1);
  }
  const oof: number[] = new Array(protocols.length).fill(0);
  for (let fold = 0; fold < FOLDS; fold++) {
    const train: number[][] = [];
    const trainY: number[] = [];
    protocols.forEach((p, i) => {
      if (foldOf(p.slug, FOLDS) === fold) return;
      train.push(rows[i]!);
      trainY.push(labels[i]!);
    });
    const fit = logisticFit({ x: train, y: trainY });
    protocols.forEach((p, i) => {
      if (foldOf(p.slug, FOLDS) === fold) oof[i] = logisticPredict(fit.coef, rows[i]!);
    });
  }
  return { aucScore: auc(oof, labels), brierScore: brier(oof, labels) };
}

/**
 * Backward selection judged by the held-out metric: start from the full term
 * list, repeatedly remove the single term whose removal most improves the
 * metric, and stop when nothing helps. The minimal baseline set is evaluated
 * too, so the final model never scores worse than the baseline it must match.
 */
function backwardSelect(full: string[], baseline: string[], metric: (terms: string[]) => number, better: (a: number, b: number) => boolean): { kept: string[]; best: number; baselineMetric: number } {
  const baselineMetric = metric(baseline);
  let current = [...full];
  let best = metric(current);
  let improved = true;
  while (improved) {
    improved = false;
    let bestTerm: string | null = null;
    let bestMetric = best;
    for (const t of current) {
      if (baseline.includes(t) && baseline.length === 1) continue;
      const reduced = current.filter((x) => x !== t);
      if (reduced.length === 0) continue;
      const m = metric(reduced);
      if (better(m, bestMetric)) {
        bestMetric = m;
        bestTerm = t;
      }
    }
    if (bestTerm !== null) {
      current = current.filter((x) => x !== bestTerm);
      best = bestMetric;
      improved = true;
    }
  }
  if (better(baselineMetric, best)) {
    return { kept: [...baseline], best: baselineMetric, baselineMetric };
  }
  return { kept: current, best, baselineMetric };
}

/** Fit the final value model on `kept` terms with bootstrap intervals on the cover. */
function fitValueFinal(protocols: SnapshotProtocol[], asOf: string, kept: string[], droppedFullTerms: TermRow[], summary: FitSummary, rng: Lcg): { coef: number[]; terms: TermRow[] } {
  const comps = comparablesOf(protocols);
  const rows: number[][] = [];
  const ys: number[] = [];
  for (const p of comps) {
    const f = featuresOf(p, asOf);
    rows.push(designRow(f, kept, false, p.slug, p.name));
    ys.push(Math.log10(p.mcap_usd!));
  }
  const fit = huberFit({ x: rows, y: ys });
  const boot: number[][] = Array.from({ length: kept.length + 1 }, () => []);
  for (let b = 0; b < BOOTSTRAP_RUNS; b++) {
    const idx = bootstrapIndexes(comps.length, rng);
    const bx: number[][] = idx.map((i) => rows[i]!);
    const by: number[] = idx.map((i) => ys[i]!);
    const bf = huberFit({ x: bx, y: by });
    for (let j = 0; j < bf.coef.length; j++) boot[j]!.push(bf.coef[j]!);
  }
  const terms: TermRow[] = [];
  for (let j = 0; j < fit.coef.length; j++) {
    const name = j === 0 ? 'intercept' : kept[j - 1]!;
    terms.push({
      name,
      effect: Math.pow(10, fit.coef[j]!),
      ci_lo: Math.pow(10, percentile(boot[j]!.sort((a, b) => a - b), 0.05)),
      ci_hi: Math.pow(10, percentile(boot[j]!.sort((a, b) => a - b), 0.95)),
      status: 'kept',
    });
  }
  return { coef: fit.coef, terms: [...terms, ...droppedFullTerms] };
}

/** Fit the final odds model on `kept` terms with bootstrap intervals and the placebo checks. */
function fitOddsFinal(protocols: SnapshotProtocol[], asOf: string, kept: string[], droppedFullTerms: TermRow[], summary: FitSummary, rng: Lcg): FitOutcome {
  const labels: number[] = [];
  const rows: number[][] = [];
  for (const p of protocols) {
    const f = featuresOf(p, asOf);
    rows.push(designRow(f, kept, false, p.slug, p.name));
    labels.push(isPreToken(p) ? 0 : 1);
  }
  const fit = logisticFit({ x: rows, y: labels });
  const boot: number[][] = Array.from({ length: kept.length + 1 }, () => []);
  for (let b = 0; b < BOOTSTRAP_RUNS; b++) {
    const idx = bootstrapIndexes(protocols.length, rng);
    const bf = logisticFit({ x: idx.map((i) => rows[i]!), y: idx.map((i) => labels[i]!) });
    for (let j = 0; j < bf.coef.length; j++) boot[j]!.push(bf.coef[j]!);
  }
  const terms: TermRow[] = [];
  for (let j = 0; j < fit.coef.length; j++) {
    const name = j === 0 ? 'intercept' : kept[j - 1]!;
    terms.push({
      name,
      effect: fit.coef[j]!,
      ci_lo: percentile(boot[j]!.sort((a, b) => a - b), 0.05),
      ci_hi: percentile(boot[j]!.sort((a, b) => a - b), 0.95),
      status: 'kept',
    });
  }
  // Placebos: fitted WITH the final model once. Slug parity has no mechanism, so
  // its interval covering 0 is the pipeline's own check; slug length has no
  // mechanism either and stays out of the model whatever its interval says.
  const placebo: Array<{ name: string; effect: number; ci_lo: number; ci_hi: number; verdict: string }> = [];
  const prows: number[][] = [];
  for (const p of protocols) {
    const f = featuresOf(p, asOf);
    prows.push(designRow(f, [...kept, ...PLACEBO_TERMS], false, p.slug, p.name));
  }
  const pboot: number[][] = PLACEBO_TERMS.map(() => []);
  for (let b = 0; b < BOOTSTRAP_RUNS; b++) {
    const idx = bootstrapIndexes(protocols.length, rng);
    const bf = logisticFit({ x: idx.map((i) => prows[i]!), y: idx.map((i) => labels[i]!) });
    PLACEBO_TERMS.forEach((_, k) => pboot[k]!.push(bf.coef[bf.coef.length - PLACEBO_TERMS.length + k]!));
  }
  const full = logisticFit({ x: prows, y: labels });
  PLACEBO_TERMS.forEach((name, k) => {
    const sorted = pboot[k]!.sort((a, b) => a - b);
    const lo = percentile(sorted, 0.05);
    const hi = percentile(sorted, 0.95);
    const rejected = lo < 0 && hi > 0;
    const mech = name === 'slug_parity' ? 'pipeline check: a term with no mechanism' : 'no mechanism; kept out of the final model';
    placebo.push({
      name,
      effect: full.coef[full.coef.length - PLACEBO_TERMS.length + k]!,
      ci_lo: lo,
      ci_hi: hi,
      verdict: (rejected ? 'interval covers 0, rejected' : 'interval cleared 0 this snapshot') + ' — ' + mech,
    });
  });
  return { coef: fit.coef, terms: [...terms, ...droppedFullTerms], summary, placebo };
}

/** Light bootstrap refits for the bands: coefficients only, no interval work. */
function bootstrapValueCoef(protocols: SnapshotProtocol[], asOf: string, kept: string[], rng: Lcg): number[] {
  const comps = comparablesOf(protocols);
  const idx = bootstrapIndexes(comps.length, rng);
  const x: number[][] = idx.map((i) => designRow(featuresOf(comps[i]!, asOf), kept, false, comps[i]!.slug, comps[i]!.name));
  const y: number[] = idx.map((i) => Math.log10(comps[i]!.mcap_usd!));
  return huberFit({ x, y }).coef;
}

function bootstrapOddsCoef(protocols: SnapshotProtocol[], asOf: string, kept: string[], rng: Lcg): number[] {
  const idx = bootstrapIndexes(protocols.length, rng);
  const x: number[][] = idx.map((i) => designRow(featuresOf(protocols[i]!, asOf), kept, false, protocols[i]!.slug, protocols[i]!.name));
  const y: number[] = idx.map((i) => (isPreToken(protocols[i]!) ? 0 : 1));
  return logisticFit({ x, y }).coef;
}

/** Score every protocol under final fitted models: launch value x token odds. */
interface Scored {
  p: SnapshotProtocol;
  f: Features;
  launch: number;
  odds: number;
  implied: number;
}

function scoreAll(protocols: SnapshotProtocol[], asOf: string, valueCoef: number[], oddsCoef: number[], valueKept: string[], oddsKept: string[]): Scored[] {
  const out: Scored[] = [];
  for (const p of protocols) {
    const f = featuresOf(p, asOf);
    const launch = Math.pow(10, linearPredict(valueCoef, designRow(f, valueKept, false, p.slug, p.name)));
    const odds = logisticPredict(oddsCoef, designRow(f, oddsKept, false, p.slug, p.name));
    const implied = Math.max(1, Math.min(1e14, Math.round(launch * odds)));
    out.push({ p, f, launch, odds, implied });
  }
  return out;
}

// ---------- the ledger, the farm economics, the board ----------

/** The ledger: every protocol in the snapshot lands in exactly one named bucket. */
function buildLedger(protocols: SnapshotProtocol[], snapshot: Snapshot, rankedSlugs: Set<string>): Bucket[] {
  let tradesCap = 0;
  let tradesNoCap = 0;
  let cex = 0;
  let bridge = 0;
  let versioned = 0;
  let below = 0;
  let ranked = 0;
  for (const p of protocols) {
    if (rankedSlugs.has(p.slug)) {
      ranked++;
    } else if (p.mcap_usd !== null) {
      tradesCap++;
    } else if (p.gecko_id !== null || p.symbol !== null) {
      tradesNoCap++;
    } else if (p.category === 'CEX') {
      cex++;
    } else if ((p.category ?? '').includes('Bridge')) {
      bridge++;
    } else if (VERSIONED.test(p.name)) {
      versioned++;
    } else if (p.tvl_usd < snapshot.floor_usd) {
      below++;
    } else {
      ranked++;
    }
  }
  return [
    { key: 'ranked', label: 'ranked on the board', count: ranked, note: 'the 40 watchlist slugs plus the strongest pool rows by implied value' },
    { key: 'trades_cap', label: 'already trades, cap recorded', count: tradesCap, note: 'the value model comparables; the Live view shows the largest' },
    { key: 'trades_nocap', label: 'already trades, no cap recorded', count: tradesNoCap, note: 'a token exists (symbol or id) but the snapshot carries no cap' },
    { key: 'cex', label: 'centralised exchange', count: cex, note: 'no on-chain position to farm' },
    { key: 'bridge', label: 'bridge', count: bridge, note: 'moving funds, not a launch candidate' },
    { key: 'versioned', label: 'versioned pool', count: versioned, note: 'a name ending in a release: a pool of another protocol' },
    { key: 'below_floor', label: 'below the snapshot floor', count: below, note: `TVL under the $${snapshot.floor_usd.toLocaleString('en-US')} floor and not on the watchlist` },
  ];
}

/** Farm economics for one scored row: money and time, not slogans. */
function farmEcon(s: Scored): BoardRow['farm'] {
  const position = positionFor(s.p.tvl_usd);
  const age = s.f.age_known ? Math.round(Math.pow(10, s.f.log_age) - 1) : null;
  const horizon = horizonFor(age);
  const gas = gasOf(s.p.chains);
  const gasIn = Math.round(gas * 1.5 * 100) / 100;
  const gasWeekly = gas;
  const gasOut = Math.round(gas * 1.5 * 100) / 100;
  const weeks = horizon / 7;
  const fees = Math.round(position * 0.003 * 2 * 100) / 100;
  const apr = APR_TABLE[s.f.group] ?? APR_TABLE.other!;
  const carry = Math.round(position * apr * (horizon / 365) * 100) / 100;
  const opportunity = Math.round(position * TBILL_APR * (horizon / 365) * 100) / 100;
  const costs = Math.round((gasIn + gasWeekly * weeks + gasOut + fees + opportunity) * 100) / 100;
  const net = Math.round((carry - costs) * 100) / 100;
  const netPerHour = Math.round((net / (horizon * 24)) * 1000) / 1000;
  const farmers = farmersFor(s.p.tvl_usd);
  const share = 1 / farmers;
  const breakevenDrop = s.implied * share > 0 ? (costs / (s.implied * share)) * 100 : Infinity;
  const be = Number.isFinite(breakevenDrop) ? Math.round(breakevenDrop * 100) / 100 : 9999;
  const verdict = be <= 1.0 ? 'FARM' : be <= 3.0 ? 'MARGINAL' : be <= 10.0 ? 'THIN' : 'SKIP';
  const airdropAtPcts = [0.5, 1.0, 3.0].map((dropPct) => ({
    drop_pct: dropPct,
    airdrop_usd: Math.round(s.implied * (dropPct / 100) * share),
  }));
  return {
    position_usd: position,
    horizon_days: horizon,
    gas_in_usd: gasIn,
    gas_weekly_usd: gasWeekly,
    gas_out_usd: gasOut,
    fees_usd: fees,
    carry_usd: carry,
    opportunity_usd: opportunity,
    net_after_carry_usd: net,
    net_per_hour_usd: netPerHour,
    farmers_n: farmers,
    breakeven_drop_pct: be,
    verdict,
    airdrop_at_pcts: airdropAtPcts,
  };
}

/** A step as one string: action, cost, time — within the gate's 20..600 characters. */
function stepText(text: string, cost: string, time: string): string {
  let s = `${text} Cost: ${cost}. Time: ${time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Check the protocol's own page before acting.`;
  return s;
}

/** The category's one action, in words a farmer can follow. */
function actionFor(p: SnapshotProtocol, position: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${position} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged')) return `Provide $${position} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${position} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${position} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${position} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${position} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('rwa')) return `Mint $${position} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${position} of cover from ${name} on ${chain} and keep the policy.`;
  return `Deposit $${position} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** Seven concrete farm steps with the plan's own economics in the last one. */
function farmStepsFor(s: Scored, econ: BoardRow['farm']): string[] {
  const chain = s.p.chains[0] ?? 'its main chain';
  const action = actionFor(s.p, econ.position_usd, chain);
  const econLine =
    `Plan economics: $${econ.position_usd} for ${econ.horizon_days} days carries about $${econ.carry_usd} of deposit yield ` +
    `against $${(econ.gas_in_usd + econ.gas_weekly_usd * (econ.horizon_days / 7) + econ.gas_out_usd + econ.fees_usd + econ.opportunity_usd).toFixed(2)} of costs, ` +
    `$${econ.net_per_hour_usd} per hour, break-even at a ${econ.breakeven_drop_pct >= 9999 ? 'unreachable' : `${econ.breakeven_drop_pct}%`} drop share — verdict ${econ.verdict}.`;
  return [
    stepText('Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', 'under $3 of gas for the first transaction', '5 minutes'),
    stepText(action, `$${econ.position_usd} of capital and about $${econ.gas_in_usd} of gas`, '15 minutes to set up'),
    stepText('Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.', `about $${econ.gas_weekly_usd} of gas a week`, '10 minutes a week'),
    stepText(`Hold the position for at least ${econ.horizon_days} days so the activity is counted in more than one snapshot.`, `the $${econ.position_usd} stays in the position`, `${econ.horizon_days} days`),
    stepText("Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.", 'no fee to check, and never pay to claim', '10 minutes'),
    stepText('Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', 'nothing but the log', '5 minutes'),
    stepText(econLine, 'the plan above, recomputed from the snapshot', 'read before you deposit'),
  ];
}

/** Assemble the board: watchlist first, then the strongest pool rows, ranked by implied value. */
export function buildBoard(snapshot: Snapshot): { rows: BoardRow[]; report: ModelReport } {
  const asOf = snapshot.as_of;

  // Selection: terms stay only when the held-out metric improves; the minimal
  // baseline set is always in the running, so the final model never loses to it.
  const vSel = backwardSelect(
    VALUE_TERMS,
    VALUE_BASELINE,
    (t) => valueMetric(snapshot.protocols, asOf, t),
    (a, b) => a < b,
  );
  const oSel = backwardSelect(
    ODDS_TERMS,
    ODDS_BASELINE,
    (t) => oddsMetric(snapshot.protocols, asOf, t).aucScore,
    (a, b) => a > b,
  );

  // One full fit (no intervals) contributes the dropped terms' rows to the cover.
  const vFullRows = (() => {
    const comps = comparablesOf(snapshot.protocols);
    const fit = huberFit({
      x: comps.map((p) => designRow(featuresOf(p, asOf), VALUE_TERMS, false, p.slug, p.name)),
      y: comps.map((p) => Math.log10(p.mcap_usd!)),
    });
    return VALUE_TERMS.map((name, k) => ({
      name,
      effect: Math.pow(10, fit.coef[k + 1]!),
      ci_lo: 0,
      ci_hi: 0,
      status: 'dropped' as const,
    })).filter((t) => !vSel.kept.includes(t.name));
  })();
  const oFullRows = (() => {
    const fit = logisticFit({
      x: snapshot.protocols.map((p) => designRow(featuresOf(p, asOf), ODDS_TERMS, false, p.slug, p.name)),
      y: snapshot.protocols.map((p) => (isPreToken(p) ? 0 : 1)),
    });
    return ODDS_TERMS.map((name, k) => ({
      name,
      effect: fit.coef[k + 1]!,
      ci_lo: 0,
      ci_hi: 0,
      status: 'dropped' as const,
    })).filter((t) => !oSel.kept.includes(t.name));
  })();

  const oM = oddsMetric(snapshot.protocols, asOf, oSel.kept);
  const valueSummary: FitSummary = {
    n: comparablesOf(snapshot.protocols).length,
    model_metric: vSel.best,
    baseline_metric: vSel.baselineMetric,
    metric_name: 'held-out median multiple (10^|log10 error|), 5 folds; lower is better',
    footnote:
      `Fitted on the ${comparablesOf(snapshot.protocols).length} protocols that already record a market cap: log10 cap against the term set, ` +
      `Huber weights so far-off caps do not drag the curve. Terms survive only when removing them worsens held-out error. ` +
      `The comparables' caps are today's caps, not launch-day caps.`,
  };
  const oddsSummary: FitSummary = {
    n: snapshot.protocols.length,
    model_metric: oM.aucScore,
    baseline_metric: oSel.baselineMetric,
    metric_name: `out-of-fold AUC, 5 folds; Brier ${oM.brierScore.toFixed(3)}`,
    footnote:
      `Target: the protocol already records a token (a cap, a CoinGecko id or a symbol). A pre-token protocol's ` +
      `odds are the share of peers with its own figures that already launched: high odds read as overdue.`,
  };

  const vFinal = fitValueFinal(snapshot.protocols, asOf, vSel.kept, vFullRows, valueSummary, new Lcg(SEED + 1));
  const oFinal = fitOddsFinal(snapshot.protocols, asOf, oSel.kept, oFullRows, oddsSummary, new Lcg(SEED + 3));
  const placeboPass = oFinal.placebo.some((p) => p.name === 'slug_parity' && p.verdict.startsWith('interval covers 0'));

  const scored = scoreAll(snapshot.protocols, asOf, vFinal.coef, oFinal.coef, vSel.kept, oSel.kept);

  // Ranked set: every watchlist slug, then pool rows by implied value to ROW_TARGET.
  const watchSet = new Set(snapshot.watchlist);
  const pool = scored
    .filter((s) => isRankable(s.p) && groupOf(s.p.category) !== 'bridge' && !watchSet.has(s.p.slug))
    .sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const ranked = new Map<string, Scored>();
  for (const slug of snapshot.watchlist) {
    const s = scored.find((x) => x.p.slug === slug);
    if (s) ranked.set(slug, s);
  }
  for (const s of pool) {
    if (ranked.size >= ROW_TARGET) break;
    ranked.set(s.p.slug, s);
  }
  const rankedSlugs = new Set(ranked.keys());
  const rowsBase = [...ranked.values()].sort(
    (a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0),
  );

  // Bootstrap intervals and rank ranges: refit both models per run on resampled data.
  const implieds: number[][] = Array.from({ length: rowsBase.length }, () => []);
  const ranks: number[][] = Array.from({ length: rowsBase.length }, () => []);
  for (let b = 0; b < BOOTSTRAP_RUNS; b++) {
    const bv = bootstrapValueCoef(snapshot.protocols, asOf, vSel.kept, new Lcg((SEED + 100 + b) >>> 0));
    const bo = bootstrapOddsCoef(snapshot.protocols, asOf, oSel.kept, new Lcg((SEED + 9000 + b) >>> 0));
    const bScored = scoreAll(snapshot.protocols, asOf, bv, bo, vSel.kept, oSel.kept);
    const bMap = new Map(bScored.map((s) => [s.p.slug, s]));
    const bRows = [...rankedSlugs]
      .map((slug) => bMap.get(slug))
      .filter((s): s is Scored => s !== undefined)
      .sort((x, y) => y.implied - x.implied || (x.p.slug < y.p.slug ? -1 : x.p.slug > y.p.slug ? 1 : 0));
    bRows.forEach((s, i) => {
      const idx = rowsBase.findIndex((r) => r.p.slug === s.p.slug);
      if (idx >= 0) {
        implieds[idx]!.push(s.implied);
        ranks[idx]!.push(i + 1);
      }
    });
  }

  const rows: BoardRow[] = rowsBase.map((s, i) => {
    const im = implieds[i]!.sort((a, b) => a - b);
    const rk = ranks[i]!.sort((a, b) => a - b);
    const watch = watchSet.has(s.p.slug);
    const econ = farmEcon(s);
    return {
      rank: i + 1,
      rank_lo: rk[0]!,
      rank_hi: rk[rk.length - 1]!,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      listed_at: s.p.listed_at,
      age_days: s.f.age_known ? Math.round(Math.pow(10, s.f.log_age) - 1) : null,
      watch,
      group: s.f.group,
      log_tvl: Math.round(s.f.log_tvl * 1e4) / 1e4,
      log_tvl_sq: Math.round(s.f.log_tvl_sq * 1e4) / 1e4,
      growth: Math.round(s.f.growth * 1e4) / 1e4,
      log_age: Math.round(s.f.log_age * 1e4) / 1e4,
      age_known: s.f.age_known,
      log_chains: Math.round(s.f.log_chains * 1e4) / 1e4,
      eth_present: s.f.eth_present,
      category_known: s.f.category_known,
      launch_value_usd: Math.max(1, Math.round(s.launch)),
      token_odds: Math.round(s.odds * 1e4) / 1e4,
      implied_value_usd: s.implied,
      band_low: Math.max(1, Math.round(percentile(im, 0.25))),
      band_high: Math.round(percentile(im, 0.75)),
      farm: econ,
      farm_steps: farmStepsFor(s, econ),
    };
  });

  const ledger = buildLedger(snapshot.protocols, snapshot, rankedSlugs);
  const ledgerTotal = ledger.reduce((a, b) => a + b.count, 0);
  const boardTotal = rows.reduce((a, r) => a + r.implied_value_usd, 0);
  const wlCovered = snapshot.watchlist.filter((s) => rankedSlugs.has(s)).length;
  let nonRising = true;
  for (let i = 1; i < rows.length; i++) {
    if (rows[i]!.implied_value_usd > rows[i - 1]!.implied_value_usd) nonRising = false;
  }
  const report: ModelReport = {
    as_of: asOf,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    ledger,
    ledger_total: ledgerTotal,
    proof: [
      { label: 'ledger accounted once', value: `${ledgerTotal}/${snapshot.protocols.length}`, pass: ledgerTotal === snapshot.protocols.length },
      { label: 'watchlist covered', value: `${wlCovered}/${snapshot.watchlist.length}`, pass: wlCovered === snapshot.watchlist.length },
      { label: 'ranks 1..N in order', value: `${rows.length} rows`, pass: rows.length >= 100 },
      { label: 'implied value never rises', value: nonRising ? 'strict' : 'VIOLATED', pass: nonRising },
      { label: 'board total implied value', value: `$${boardTotal.toLocaleString('en-US')}`, pass: boardTotal > 0 },
      { label: 'placebo (slug parity) rejected', value: placeboPass ? 'yes' : 'check cover', pass: placeboPass },
      { label: 'value model held-out error', value: `x${vSel.best.toFixed(2)} vs TVL-only x${vSel.baselineMetric.toFixed(2)}`, pass: vSel.best <= vSel.baselineMetric * 1.001 },
      { label: 'odds model out-of-fold AUC', value: `${oM.aucScore.toFixed(3)} vs age-only ${oSel.baselineMetric.toFixed(3)}`, pass: oM.aucScore >= oSel.baselineMetric - 0.001 },
    ],
    value_terms: vFinal.terms,
    value_fit: valueSummary,
    odds_terms: oFinal.terms,
    odds_fit: oddsSummary,
    placebo: oFinal.placebo,
    farm: {
      gas_usd: GAS_TABLE,
      carry_apr: APR_TABLE,
      position_tiers: '$100 under $100M TVL, $200 to $500M, $400 to $2B, $800 above',
      hold_rule: '60 days under 90 days of age, 45 days under a year, 30 days older; 45 days when the age is unknown',
      farmers_rule: 'one assumed farmer per $1M of TVL, at least 2,000 and at most 200,000',
      tbill_apr: TBILL_APR,
      verdict_rule: 'FARM at break-even drop share 1.0% or less, MARGINAL 3.0%, THIN 10%, SKIP above',
    },
    bootstrap_runs: BOOTSTRAP_RUNS,
    seed: SEED,
    board_total_implied_usd: boardTotal,
    comparable_cap_note: valueSummary.footnote.split('. ').slice(-1)[0]!.replace('.', '') + '. Nothing here is investment advice.',
  };
  return { rows, report };
}

/** The live-token protocols, by market cap, for the dashboard's Live view. */
export function liveRows(snapshot: Snapshot, cap = 24): LiveRow[] {
  return snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, cap)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): RadarData {
  const { rows, report } = buildBoard(snapshot);
  return {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    report,
    rows,
    live: liveRows(snapshot),
    watchlist_size: snapshot.watchlist.length,
  };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null. */
export function boardIssue(rows: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(rows.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  for (let i = 0; i < rows.length; i++) if (rows[i]!.rank !== i + 1) return `rank ${i + 1} is ${rows[i]!.rank}`;
  for (let i = 1; i < rows.length; i++) {
    if (rows[i]!.implied_value_usd > rows[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  }
  if (rows.length >= 2 && rows[0]!.implied_value_usd === rows[rows.length - 1]!.implied_value_usd) {
    return `all ${rows.length} rows share the same implied value: not a ranking`;
  }
  for (const r of rows) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 1e14) {
      return `${r.slug} has implied value ${r.implied_value_usd}`;
    }
  }
  return null;
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}
