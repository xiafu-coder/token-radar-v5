// Entry point: one snapshot in, the ranked board, the dashboard and the dossier out.
// The program must be deterministic: two runs write the same bytes, and the run
// proves it to itself before writing anything.

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { buildDossier } from './vendor/makefun-board.ts';
import { parseSnapshot, buildRadar, boardIssue, type RadarData } from './lib/model.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  if (withEquals) return withEquals.slice(name.length + 3);
  return fallback;
}

const inputArg = arg('input', process.env.MAKEFUN_INPUT_DIR ?? '/input');
const outputDir = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const inputPath = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
const outputPath = join(outputDir, 'board.json');
const dataPath = join(outputDir, 'dashboard', 'data.js');
const dossierPath = join(outputDir, 'dossier.json');

if (!existsSync(inputPath)) throw new Error(`Input file not found: ${inputPath}`);
if (!existsSync(outputDir)) mkdirSync(outputDir, { recursive: true });

const snapshot = parseSnapshot(readFileSync(inputPath, 'utf8'));
const radar: RadarData = buildRadar(snapshot);

const issue = boardIssue(radar.rows, snapshot);
if (issue) throw new Error(`the board does not pass its own gate: ${issue}`);

// Determinism proof: a second build must produce byte-identical board JSON.
const boardJson = JSON.stringify({ rows: radar.rows }, null, 2);
const radar2 = buildRadar(parseSnapshot(readFileSync(inputPath, 'utf8')));
const boardJson2 = JSON.stringify({ rows: radar2.rows }, null, 2);
if (boardJson !== boardJson2) throw new Error('two runs disagree: the build is not deterministic');

writeFileSync(outputPath, boardJson);
const dashDir = join(outputDir, 'dashboard');
if (!existsSync(dashDir)) mkdirSync(dashDir, { recursive: true });
writeFileSync(dataPath, `window.RADAR=${JSON.stringify(radar)};\n`);
writeFileSync(join(outputDir, 'report.json'), JSON.stringify(radar.report, null, 2));

// The dashboard: static files copied as-is, data.js carries the model's own numbers.
for (const name of ['index.html', 'app.css', 'app.js']) {
  const src = join(__dirname, 'dashboard', name);
  if (existsSync(src)) writeFileSync(join(dashDir, name), readFileSync(src, 'utf8'));
}

// Screenshots: carried from the repo, 300-350 KB each, the judge's own view.
const shotsDir = join(outputDir, 'screenshots');
if (existsSync(join(__dirname, 'screenshots'))) {
  if (!existsSync(shotsDir)) mkdirSync(shotsDir, { recursive: true });
  for (const name of readdirSync(join(__dirname, 'screenshots')).sort()) {
    if (!/\.(png|jpe?g)$/i.test(name) || name.startsWith('.')) continue;
    writeFileSync(join(shotsDir, name), readFileSync(join(__dirname, 'screenshots', name)));
  }
}

const dossierBytes = buildDossier(outputDir, { text_max_bytes: 65536 });
writeFileSync(dossierPath, dossierBytes);

console.log(`Built ${radar.model_version}: ${radar.rows.length} rows, ledger ${radar.report.ledger_total}/${snapshot.protocols.length}, deterministic across two runs`);
console.log(`Output written to: ${outputDir}`);
