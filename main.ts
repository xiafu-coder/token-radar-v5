import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { buildDossier } from './vendor/makefun-board.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1];
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  if (withEquals) return withEquals.slice(name.length + 3);
  return fallback;
}

const inputArg = arg('input', process.env.MAKEFUN_INPUT_DIR ?? '/input');
const outputDir = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const inputPath = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
const outputPath = join(outputDir, 'board.json');
const dataPath = join(outputDir, 'data.js');
const dossierPath = join(outputDir, 'dossier.json');

if (!existsSync(outputDir)) {
  mkdirSync(outputDir, { recursive: true });
}

if (!existsSync(inputPath)) {
  throw new Error(`Input file not found: ${inputPath}`);
}

const snapshotText = readFileSync(inputPath, 'utf8');

// Simple model implementation since we can't import the vendor file
interface SnapshotProtocol {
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

interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

interface BoardRow {
  rank: number;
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
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    base_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: any;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: any[];
  live: any[];
}

function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text);
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('snapshot.json is not a JSON object');
  }
  
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) {
    throw new Error('snapshot.json has no as_of date');
  }
  if (typeof o.source !== 'string') {
    throw new Error('snapshot.json has no source');
  }
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) {
    throw new Error('snapshot.json has no floor_usd');
  }
  if (!Array.isArray(o.protocols)) {
    throw new Error('snapshot.json has no protocols array');
  }
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) {
    throw new Error('snapshot.json has no watchlist of slugs');
  }
  
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) {
      throw new Error(`snapshot.json's protocol ${i} is not an object`);
    }
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new Error(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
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

function impliedValue(protocol: SnapshotProtocol, asOf: string): { implied: number; growthPct: number; growthMult: number; maturityMult: number; age: number | null } {
  const DAY_MS = 86400000;
  
  function ageDays(asOf: string, listedAt: string | null): number | null {
    if (listedAt === null) return null;
    const a = Date.parse(`${asOf}T00:00:00Z`);
    const b = Date.parse(`${listedAt}T00:00:00Z`);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    return Math.max(0, Math.floor((a - b) / DAY_MS));
  }
  
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = protocol.change_7d ?? 0;
  const growthPct = Math.min(120, Math.max(-60, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * 0.5;
  const ageForModel = age ?? 365;
  const maturityMult = 0.6 + (Math.min(Math.max(ageForModel, 0), 1095) / 1095) * 0.4;
  const base = protocol.tvl_usd * 0.25;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult));
  
  return { implied, growthPct, growthMult, maturityMult, age };
}

function buildBoard(snapshot: Snapshot): BoardRow[] {
  const watchlistProtocols = snapshot.protocols.filter(p => snapshot.watchlist.includes(p.slug));
  const otherProtocols = snapshot.protocols.filter(p => !snapshot.watchlist.includes(p.slug) && p.mcap_usd === null);
  
  const allProtocols = [...watchlistProtocols, ...otherProtocols];
  
  const scored = allProtocols.map((p) => {
    const { implied, growthPct, growthMult, maturityMult, age } = impliedValue(p, snapshot.as_of);
    return { p, implied, growthPct, growthMult, maturityMult, age };
  });
  
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  
  const board = scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      base_multiple: 0.25,
      growth_pct: s.growthPct,
      growth_multiplier: Math.round(s.growthMult * 10000) / 10000,
      maturity_multiplier: Math.round(s.maturityMult * 10000) / 10000,
      age_days: s.age,
    },
    farm_steps: [
      `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline. Cost: under $3 of gas. Time: 5 minutes.`,
      `Deposit $100 of USDC into ${s.p.name} on ${s.p.chains[0] || 'its main chain'} and keep the position open. Cost: $100 capital + ~$4 gas. Time: 15 minutes.`,
      `Make one qualifying action each week, such as a deposit, a borrow, or a swap. Cost: about $2 of gas a week. Time: 10 minutes.`,
      `Hold the position for at least 30 days so the activity is counted in more than one snapshot. Cost: the $100 stays in the position. Time: 30 days.`,
      `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes. Cost: no fee to check. Time: 10 minutes.`,
      `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it. Cost: nothing but the log. Time: 5 minutes.`
    ],
  }));
  
  return board;
}

function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot);
  const live = snapshot.protocols.filter(p => p.mcap_usd !== null);
  const early = board.filter(r => !snapshot.watchlist.includes(r.slug)).length;
  
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: {
      base_multiple: 0.25,
      growth_weight: 0.5,
      growth_floor: -60,
      growth_cap: 120,
      maturity_floor: 0.6,
      maturity_range: 0.4,
      maturity_days: 1095,
      unknown_age_days: 365,
    },
    model_version: 'radar-1',
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map(r => ({
      rank: r.rank,
      slug: r.slug,
      name: r.name,
      category: r.category,
      chains: r.chains,
      tvl_usd: r.tvl_usd,
      change_7d: r.change_7d,
      mcap_usd: r.mcap_usd,
      listed_at: r.listed_at,
      age_days: r.age_days,
      implied_value_usd: r.implied_value_usd,
      growth_multiplier: r.model.growth_multiplier,
      maturity_multiplier: r.model.maturity_multiplier,
    })),
    live: live.map(p => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    })),
  };
  
  return { board, radar };
}

if (!existsSync(inputPath)) {
  throw new Error(`Input file not found: ${inputPath}`);
}

const snapshot = parseSnapshot(snapshotText);
const { board, radar } = buildRadar(snapshot);

writeFileSync(outputPath, JSON.stringify({ rows: board }, null, 2));
writeFileSync(dataPath, `window.TOKEN_DATA = ${JSON.stringify(radar)};`);

const repoDir = __dirname;

if (existsSync(join(repoDir, 'dashboard'))) {
  const dashboardDir = join(outputDir, 'dashboard');
  if (!existsSync(dashboardDir)) {
    mkdirSync(dashboardDir, { recursive: true });
  }
  
  if (existsSync(join(repoDir, 'dashboard/index.html'))) {
    const html = readFileSync(join(repoDir, 'dashboard/index.html'), 'utf8');
    writeFileSync(join(dashboardDir, 'index.html'), html);
  }
  
  if (existsSync(join(repoDir, 'dashboard/app.css'))) {
    const css = readFileSync(join(repoDir, 'dashboard/app.css'), 'utf8');
    writeFileSync(join(dashboardDir, 'app.css'), css);
  }
  
  if (existsSync(join(repoDir, 'dashboard/app.js'))) {
    const js = readFileSync(join(repoDir, 'dashboard/app.js'), 'utf8');
    writeFileSync(join(dashboardDir, 'app.js'), js);
  }
}

if (existsSync(join(repoDir, 'screenshots'))) {
  const screenshotsDir = join(outputDir, 'screenshots');
  if (!existsSync(screenshotsDir)) {
    mkdirSync(screenshotsDir, { recursive: true });
  }
  
  for (const screenshot of readdirSync(join(repoDir, 'screenshots')).sort()) {
    if (!/\.(png|jpe?g)$/i.test(screenshot) || screenshot.startsWith('.')) continue;
    const src = join(repoDir, 'screenshots', screenshot);
    if (existsSync(src)) {
      const content = readFileSync(src);
      writeFileSync(join(screenshotsDir, screenshot), content);
    }
  }
}

const dossierBytes = buildDossier(outputDir, { text_max_bytes: 65536 });
writeFileSync(dossierPath, dossierBytes);

console.log(`Built token radar with ${board.length} rows`);
console.log(`Output written to: ${outputDir}`);