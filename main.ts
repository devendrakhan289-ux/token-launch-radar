// Token Launch Radar entrypoint (Node 22+, standard library only).
//
// Grader contract: run as `node /bot/main.ts` with no network, read-only /bot,
// sealed snapshot at /input/snapshot.json, writable /output named by
// MAKEFUN_OUTPUT_DIR. Writes board.json, data.js, dashboard/, screenshots/
// and dossier.json (via vendor/makefun-board.ts buildDossier) into /output.
// Deterministic: same snapshot in, same bytes out, twice.
//
// Local run:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>

import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

const inputArg = arg('input', process.env.MAKEFUN_INPUT_DIR ?? '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token-radar: no snapshot at ${inputFile}\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const radar = buildRadar(snapshot);
const issue = boardIssue(radar.rows, snapshot);
if (issue !== null) {
  process.stderr.write(`token-radar: board refused by self-check: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });

const boardJson = {
  as_of: radar.as_of,
  source: radar.source,
  model: 'TVL x category mcap/TVL median of live peers, adjusted for 7d momentum, pre-token age and chain breadth',
  rows: radar.rows.map((r) => ({
    slug: r.slug,
    name: r.name,
    rank: r.rank,
    implied_value_usd: r.implied_value_usd,
    farm_steps: r.farm_steps,
    category: r.category,
    chains: r.chains,
    tvl_usd: r.tvl_usd,
    change_7d: r.change_7d,
    on_watchlist: r.on_watchlist,
  })),
};
writeFileSync(join(out, 'board.json'), `${JSON.stringify(boardJson)}\n`);
chmodSync(join(out, 'board.json'), 0o644);

writeFileSync(join(out, 'data.js'), `window.RADAR = ${JSON.stringify(radar)};\n`);
chmodSync(join(out, 'data.js'), 0o644);

function copyDir(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  chmodSync(to, 0o755);
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const src = join(from, name);
    if (!statSync(src).isFile()) continue;
    const dst = join(to, name);
    // Write fresh content rather than copying modes: /bot files are read-only,
    // and /output files must end up world-readable (0644).
    writeFileSync(dst, readFileSync(src));
    chmodSync(dst, 0o644);
    copied.push(name);
  }
  return copied;
}

const dash = copyDir(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyDir(join(here, 'screenshots'), join(out, 'screenshots'));
if (!dash.includes('index.html')) {
  process.stderr.write('token-radar: dashboard/index.html missing\n');
  process.exit(1);
}
if (shots.length < 3) {
  process.stderr.write(`token-radar: screenshots/ holds ${shots.length}, need 3\n`);
  process.exit(1);
}

const dossier = buildDossier(out, {
  text_max_bytes: 65_536,
  screenshots: { max: 4, max_bytes: 524_288 },
  dashboard: { max_files: 400, max_bytes: 4_194_304 },
});
writeFileSync(join(out, 'dossier.json'), dossier);
chmodSync(join(out, 'dossier.json'), 0o644);

process.stdout.write(
  `token-radar: ${radar.total_protocols} protocols, ${radar.live_count} live set aside, ` +
    `${radar.pretoken_count} pre-token candidates, ${radar.rows.length} board rows, ` +
    `watchlist ${radar.watchlist_count} covered\n` +
    `token-radar: wrote board.json, data.js, dashboard (${dash.length} files), ` +
    `screenshots (${shots.length}), dossier.json (${dossier.length} bytes) to ${out}\n`,
);
