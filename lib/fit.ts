// Deterministic fitting tools for the radar's models: no randomness that is not
// seeded, no dependencies, so two runs of the program write the same bytes.

/** A seeded linear-congruential generator: the same seed produces the same stream. */
export class Lcg {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0;
  }
  /** Next float in [0, 1). */
  next(): number {
    this.s = (Math.imul(this.s, 1664525) + 1013904223) >>> 0;
    return this.s / 4294967296;
  }
  /** A random integer in [0, n). */
  int(n: number): number {
    return Math.floor(this.next() * n);
  }
}

/** An index sample with replacement: n draws from 0..n-1. */
export function bootstrapIndexes(n: number, rng: Lcg): number[] {
  const out: number[] = new Array(n);
  for (let i = 0; i < n; i++) out[i] = rng.int(n);
  return out;
}

/** The p-th percentile of a sorted array (linear interpolation, like a box plot). */
export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

/** A deterministic fold id per slug: 5 folds spread by hash, never by order. */
export function foldOf(slug: string, folds = 5): number {
  let h = 2166136261;
  for (let i = 0; i < slug.length; i++) {
    h ^= slug.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % folds;
}

export interface FitReport {
  coef: number[];
  iterations: number;
  converged: boolean;
}

/** One design row: the term values for a protocol plus the target. */
export interface Design {
  /** Term order: [intercept, ...named terms]; names only for the report. */
  x: number[][];
  y: number[];
}

/**
 * Huber-fit a log-linear value model by iterated reweighted least squares.
 * Robust to the few comparables whose cap sits far from the size curve:
 * residuals beyond `delta` (in log10 units) count linearly, not squared.
 * A weak ridge pulls every non-structural coefficient (all but the intercept
 * and log_tvl) toward no-effect, so one noisy comparable cannot manufacture
 * a 50x term; the size curve stays a size curve.
 */
export function huberFit(design: Design, delta = 0.35): FitReport {
  const n = design.y.length;
  const k = design.x[0]!.length;
  let beta = new Array<number>(k).fill(0);
  // Warm start from ordinary least squares on the log scale.
  {
    const w = new Array<number>(n).fill(1);
    beta = irlsSolve(design, w, beta, 2);
  }
  let w = new Array<number>(n).fill(1);
  let it = 0;
  let converged = false;
  for (; it < 40; it++) {
    const res: number[] = new Array(n);
    let madSum = 0;
    for (let i = 0; i < n; i++) {
      let p = 0;
      for (let j = 0; j < k; j++) p += beta[j]! * design.x[i]![j]!;
      res[i] = design.y[i]! - p;
      madSum += Math.abs(res[i]!);
    }
    const scale = Math.max(1e-6, madSum / n);
    for (let i = 0; i < n; i++) {
      const a = Math.abs(res[i]!);
      w[i] = a <= delta ? 1 : delta / Math.max(a, scale);
    }
    const next = irlsSolve(design, w, beta, 2);
    let move = 0;
    for (let j = 0; j < k; j++) move = Math.max(move, Math.abs(next[j]! - beta[j]!));
    beta = next;
    if (move < 1e-7) {
      converged = true;
      break;
    }
  }
  return { coef: beta, iterations: it + 1, converged };
}

/** Weighted least squares one step; columns at index >= `ridgeFrom` get a ridge pull toward zero, scaled by the total weight. */
function irlsSolve(design: Design, w: number[], start: number[], ridgeFrom: number): number[] {
  const n = design.y.length;
  const k = design.x[0]!.length;
  const ata: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const atb: number[] = new Array<number>(k).fill(0);
  let wsum = 0;
  for (let i = 0; i < n; i++) {
    const wi = w[i]!;
    wsum += wi;
    for (let j = 0; j < k; j++) {
      const xij = design.x[i]![j]! * wi;
      atb[j]! += xij * design.y[i]!;
      for (let l = 0; l <= j; l++) ata[j]![l] += xij * design.x[i]![l]!;
    }
  }
  for (let j = 0; j < k; j++) {
    ata[j]![j] += 1e-8;
    if (j >= ridgeFrom) ata[j]![j] += 0.5 * wsum;
    for (let l = 0; l < j; l++) ata[l]![j] = ata[j]![l]!;
  }
  return solveSym(ata, atb, start);
}

/** Gaussian elimination on a small symmetric system, starting from `start` (Newton step target). */
function solveSym(a: number[][], b: number[], start: number[]): number[] {
  const k = b.length;
  const m: number[][] = a.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < k; col++) {
    let piv = col;
    for (let r = col + 1; r < k; r++) if (Math.abs(m[r]![col]!) > Math.abs(m[piv]![col]!)) piv = r;
    if (piv !== col) {
      const t = m[piv]!;
      m[piv] = m[col]!;
      m[col] = t;
    }
    const d = m[col]![col]!;
    if (Math.abs(d) < 1e-12) continue;
    for (let r = col + 1; r < k; r++) {
      const f = m[r]![col]! / d;
      if (f === 0) continue;
      for (let c2 = col; c2 <= k; c2++) m[r]![c2] -= f * m[col]![c2]!;
    }
  }
  const x = [...start];
  for (let r = k - 1; r >= 0; r--) {
    let s = m[r]![k]!;
    for (let c2 = r + 1; c2 < k; c2++) s -= m[r]![c2]! * x[c2]!;
    const d = m[r]![r]!;
    if (Math.abs(d) > 1e-12) x[r] = s / d;
  }
  return x;
}

/**
 * Logistic regression with a small L2 pull, fitted by the same Newton solver
 * on the working-response form. Deterministic, so two runs agree.
 */
export function logisticFit(design: Design, ridge = 0.25): FitReport {
  const n = design.y.length;
  const k = design.x[0]!.length;
  let beta = new Array<number>(k).fill(0);
  let it = 0;
  let converged = false;
  for (; it < 40; it++) {
    const w: number[] = new Array(n);
    const z: number[] = new Array(n);
    let wsum = 0;
    for (let i = 0; i < n; i++) {
      let eta = 0;
      for (let j = 0; j < k; j++) eta += beta[j]! * design.x[i]![j]!;
      const p = 1 / (1 + Math.exp(-clampEta(eta)));
      w[i] = Math.max(p * (1 - p), 1e-6);
      wsum += w[i]!;
      z[i] = eta + (design.y[i]! - p) / w[i]!;
    }
    // Solve (X'WX + ridge·W·I)·b = X'Wz, the ridge excluding the intercept (j = 0).
    const ata: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
    const atb: number[] = new Array<number>(k).fill(0);
    for (let i = 0; i < n; i++) {
      const wi = w[i]!;
      const zi = z[i]!;
      for (let j = 0; j < k; j++) {
        const xij = design.x[i]![j]! * wi;
        atb[j]! += xij * zi;
        for (let l = 0; l <= j; l++) ata[j]![l] += xij * design.x[i]![l]!;
      }
    }
    for (let j = 1; j < k; j++) ata[j]![j] += ridge * wsum;
    for (let j = 0; j < k; j++) {
      for (let l = 0; l < j; l++) ata[l]![j] = ata[j]![l]!;
    }
    const next = solveSym(ata, atb, beta);
    let move = 0;
    for (let j = 0; j < k; j++) move = Math.max(move, Math.abs(next[j]! - beta[j]!));
    beta = next;
    if (move < 1e-8) {
      converged = true;
      break;
    }
  }
  return { coef: beta, iterations: it + 1, converged };
}

function clampEta(e: number): number {
  return Math.max(-30, Math.min(30, e));
}

/** The logistic probability of a design row under `coef`. */
export function logisticPredict(coef: number[], row: number[]): number {
  let eta = 0;
  for (let j = 0; j < coef.length; j++) eta += coef[j]! * row[j]!;
  return 1 / (1 + Math.exp(-clampEta(eta)));
}

/** The fitted value of a design row under a log-linear `coef`, in log10 units. */
export function linearPredict(coef: number[], row: number[]): number {
  let p = 0;
  for (let j = 0; j < coef.length; j++) p += coef[j]! * row[j]!;
  return p;
}

/** Area under the ROC curve, by the rank statistic (ties handled by mid-ranks). */
export function auc(scores: number[], labels: number[]): number {
  const pairs = scores.map((s, i) => ({ s, y: labels[i]! }));
  pairs.sort((a, b) => a.s - b.s || 0);
  const n = pairs.length;
  let pos = 0;
  let neg = 0;
  let rankSumPos = 0;
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && pairs[j + 1]!.s === pairs[i]!.s) j++;
    const midRank = (i + j) / 2 + 1;
    for (let t = i; t <= j; t++) {
      if (pairs[t]!.y === 1) {
        pos++;
        rankSumPos += midRank;
      } else neg++;
    }
    i = j + 1;
  }
  if (pos === 0 || neg === 0) return 0.5;
  return (rankSumPos - (pos * (pos + 1)) / 2) / (pos * neg);
}

/** The Brier score of probabilistic predictions against 0/1 labels. */
export function brier(scores: number[], labels: number[]): number {
  let s = 0;
  for (let i = 0; i < scores.length; i++) {
    const d = scores[i]! - labels[i]!;
    s += d * d;
  }
  return s / Math.max(1, scores.length);
}

/** The median of an unsorted copy. */
export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}
