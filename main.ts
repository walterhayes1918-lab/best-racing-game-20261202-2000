// main.ts — Dusk Velocity GP entry program (Node 22, standard library only).
//
// Hands the game in: copies this repo's game/ and screenshots/ into the output
// directory and writes output/dossier.json with the kit's buildDossier, so the
// judge can read the game, its screenshots and its source outline.
//
// Run locally to check the entry before submitting:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// In the grader the output directory is /output (MAKEFUN_OUTPUT_DIR unset).
//
// Safety rule the scorer enforces: never delete the output directory itself.
// This program only removes the entries *inside* it, one by one, so a fresh
// run starts from an empty folder without ever touching the folder itself.

import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DOSSIER_MAX_BYTES, DOSSIER_MAX_IMAGES, DossierError, INDEX_HTML_MAX_BYTES, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps for this competition: the dossier text budget, the
// screenshot limits, and the game tree limits (files, bytes, path length).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

// Clear only what is inside the output directory, never the directory.
mkdirSync(outDir, { recursive: true });
for (const entry of readdirSync(outDir)) {
  rmSync(join(outDir, entry), { recursive: true, force: true });
}

copyTree(join(here, 'game'), join(outDir, 'game'));
if (existsSync(join(here, 'screenshots'))) {
  copyTree(join(here, 'screenshots'), join(outDir, 'screenshots'));
}

try {
  writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, caps));
  console.log(`dossier.json written (${readFileSync(join(outDir, 'dossier.json')).length} bytes)`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(reportAllRefusals(outDir, caps, err));
  process.exitCode = 1;
}

// ---- helpers ----

// Copy a directory tree (plain files and directories only) to a fresh target.
function copyTree(src: string, dest: string): void {
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(src, { withFileTypes: true })) {
    const from = join(src, entry.name);
    const to = join(dest, entry.name);
    if (entry.isDirectory()) copyTree(from, to);
    else if (entry.isFile()) copyFileSync(from, to);
    else throw new Error(`main.ts: ${from} is not a plain file or directory`);
  }
}

const fmtNum = (v: number): string => v.toLocaleString('en-US');
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Walk a tree the way buildDossier does and list every rule it would break,
// so a local run prints all of them at once instead of stopping at the first.
function collectRefusals(dir: string, caps: DossierCaps): string[] {
  const problems: string[] = [];
  const gameDir = join(dir, 'game');
  const shotsDir = join(dir, 'screenshots');
  const maxShots = Math.min(caps.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  const maxShotBytes = Math.min(caps.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);

  // game/: plain files and directories, within the file/byte/path caps.
  if (!existsSync(gameDir) || !lstatSync(gameDir).isDirectory()) {
    problems.push('dossier: game/ is missing or not a directory');
  } else {
    const files: { path: string; bytes: number }[] = [];
    let entries = 0;
    const walk = (rel: string): void => {
      for (const e of readdirSync(rel === '' ? gameDir : join(gameDir, rel), { withFileTypes: true })) {
        const path = rel === '' ? e.name : `${rel}/${e.name}`;
        entries++;
        if (Buffer.byteLength(path) > (caps.game_path_max_bytes ?? 1000)) {
          problems.push(`dossier cap: game/${path} is a path of ${fmtNum(Buffer.byteLength(path))} bytes (max ${fmtNum(caps.game_path_max_bytes ?? 1000)})`);
        }
        const st = lstatSync(join(gameDir, path));
        if (e.isDirectory()) walk(path);
        else if (e.isFile()) files.push({ path, bytes: st.size });
        else problems.push(`dossier: game/${path} is a symbolic link or special file (game/ holds plain files and directories only)`);
      }
    };
    walk('');
    if (entries > (caps.game_max_files ?? Infinity)) {
      problems.push(`dossier cap: game/ has ${fmtNum(entries)} files and directories (max ${fmtNum(caps.game_max_files ?? 0)})`);
    }
    const totalBytes = files.reduce((s, f) => s + f.bytes, 0);
    if (totalBytes > (caps.game_max_bytes ?? Infinity)) {
      const biggest = [...files].sort((a, b) => b.bytes - a.bytes).slice(0, 3)
        .map((f) => `game/${f.path} (${fmtNum(f.bytes)} bytes)`).join(', ');
      problems.push(`dossier cap: game/'s files come to ${fmtNum(totalBytes)} bytes (max ${fmtNum(caps.game_max_bytes ?? 0)}); the largest: ${biggest}`);
    }
    const index = files.find((f) => f.path === 'index.html');
    if (!index) problems.push('dossier: game/index.html is missing (the page a browser opens, at game/\'s root)');
    else if (index.bytes > INDEX_HTML_MAX_BYTES) {
      problems.push(`dossier cap: game/index.html is ${fmtNum(index.bytes)} bytes (max ${fmtNum(INDEX_HTML_MAX_BYTES)})`);
    }
  }

  // screenshots/: 1 to maxShots PNG/JPEG files with valid names and sizes.
  if (!existsSync(shotsDir) || !lstatSync(shotsDir).isDirectory()) {
    problems.push('dossier: screenshots/ is missing or not a directory');
  } else {
    const shots = readdirSync(shotsDir, { withFileTypes: true })
      .filter((e) => e.isFile() && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort();
    if (shots.length === 0) problems.push('dossier: screenshots/ holds no image');
    if (shots.length > maxShots) {
      problems.push(`dossier cap: screenshots/ has ${fmtNum(shots.length)} files (max ${fmtNum(maxShots)}): ${shots.join(', ')}`);
    }
    for (const name of shots) {
      const path = join(shotsDir, name);
      if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) {
        problems.push(`dossier: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters, not starting with . or -`);
      }
      const bytes = lstatSync(path).size;
      if (bytes > maxShotBytes) {
        problems.push(`dossier cap: screenshots/${name} is ${fmtNum(bytes)} bytes (max ${fmtNum(maxShotBytes)})`);
      }
      const head = readFileSync(path).subarray(0, 8);
      const isPng = head.equals(PNG_MAGIC);
      const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
      if (!isPng && !isJpeg) {
        problems.push(`dossier: screenshots/${name} is neither a PNG nor a JPEG`);
      }
    }
  }
  return problems;
}

// What main.ts prints when buildDossier refuses: every refusal found, then
// buildDossier's own words (it stops at the first one it meets).
function reportAllRefusals(dir: string, caps: DossierCaps, err: Error): string {
  let found: string[] = [];
  try {
    found = collectRefusals(dir, caps);
  } catch {
    // A file that went away mid-walk: buildDossier's own words still apply.
  }
  if (found.length === 0) return `main.ts: no dossier.json written: ${err.message}`;
  return [
    `main.ts: no dossier.json written: buildDossier refuses this entry (${found.length} reason${found.length === 1 ? '' : 's'}):`,
    ...found.map((line) => `  ${line}`),
    `(buildDossier stopped at the first it met: ${err.message})`,
  ].join('\n');
}
