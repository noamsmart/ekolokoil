// mail-hero.mjs — per-send hero rendering for ekolokoil game mails
// (2026-12-21, the "one flat image" construction).
//
// The hero of the code + verify mails is ONE flat image, rendered on the
// server at send time by tools/hero/render-hero.py: the master panel
// painting with the player's name (and, for code mail, the code itself)
// composited in the game's real lettering (Fredoka 700). It is attached
// to the mail as a CID inline image (see mailer.mjs --inline), so it
// always displays and can never 404 or misalign.
//
// Runtime: standalone musl CPython + Pillow under tools/py3, libraqm
// chain under tools/raqm-libs (LD_LIBRARY_PATH below). Everything lives
// under the application tools directory, so it survives
// container recreation.
//
// CONTRACT: renderHero resolves false on ANY failure and the fill*
// functions throw on missing templates — every caller must fall back to
// the legacy sliced template. A mail must never fail to send over a hero.
import { execFile } from 'node:child_process';
import { readFileSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PY = path.join(ROOT, 'tools', 'py3', 'python', 'bin', 'python3');
const RENDER = path.join(ROOT, 'tools', 'hero', 'render-hero.py');
const RAQM_LIB = path.join(ROOT, 'tools', 'raqm-libs', 'usr', 'lib');
const TPL_DIR = path.join(ROOT, 'mail-templates');
export const HERO_CID = 'ekohero';

export function renderHero(kind, params, outPath) {
  return new Promise((resolve) => {
    const args = [RENDER, kind, '--name', String(params.name || ''), '--out', outPath];
    if (kind === 'code') args.push('--code', String(params.code || ''));
    const env = { ...process.env, LD_LIBRARY_PATH: RAQM_LIB + (process.env.LD_LIBRARY_PATH ? ':' + process.env.LD_LIBRARY_PATH : '') };
    execFile(PY, args, { timeout: 25000, env }, (err) => {
      if (err) {
        console.error('hero render FAILED (' + kind + '): ' + err.message);
        return resolve(false);
      }
      try { resolve(existsSync(outPath) && statSync(outPath).size > 10000); }
      catch (e) { resolve(false); }
    });
  });
}

function fillAll(s, pairs) {
  for (const [k, v] of pairs) s = s.split(k).join(v);
  return s;
}

export function fillCodeHeroHtml({ username, shown, reward, ttlDays }) {
  return fillAll(readFileSync(path.join(TPL_DIR, 'code-email-hero.html'), 'utf8'), [
    ['{{שם_השחקן}}', String(username)],
    ['{{הקוד}}', String(shown)],
    ['{{הפרס}}', String(reward)],
    ['{{תוקף_ימים}}', String(ttlDays)],
    ['{{תמונת_הגיבור}}', 'cid:' + HERO_CID],
  ]);
}

export function fillVerifyHeroHtml({ username, link }) {
  return fillAll(readFileSync(path.join(TPL_DIR, 'verify-email-hero.html'), 'utf8'), [
    ['{{שם_השחקן}}', String(username)],
    ['{{קישור_האימות}}', String(link)],
    ['{{תמונת_הגיבור}}', 'cid:' + HERO_CID],
  ]);
}
