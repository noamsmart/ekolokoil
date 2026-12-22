// send-code.mjs — EKOCODE(2026-12-21): operator tool. Mails ONE personal,
// single-use eko code (of a chosen reward template) to one player by username,
// or to every activated player with --all. Every recipient gets a DIFFERENT
// code, bound to their account, redeemable exactly once, valid 90 days.
// Sends are logged (username, template, code, time) to data/code-sends.log.
// Usage (inside the container):
//   node /app/send-code.mjs --user <username> --template <templateId> [--format panel11|card12]
//   node /app/send-code.mjs --all --template <templateId> [--format panel11|card12]
// Templates live in data/code-templates.json. The --format flag is kept
// for compatibility (issue channel only): CODE11(2026-12-22) — every code
// is 11 digits, numbers only, redeemable both in-game and on the card.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, writeFileSync, appendFileSync, mkdirSync, unlinkSync } from 'node:fs';
import { randomBytes, createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(ROOT, 'data');
const TPL_DIR = path.join(ROOT, 'mail-templates');
const TTL_DAYS = 90;

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf('--' + name); return i >= 0 && args[i + 1] ? args[i + 1] : dflt; };
const templateId = opt('template', '');
const format = opt('format', 'panel11');
const user = opt('user', '');
const all = args.includes('--all');
if (!templateId || (!user && !all) || (format !== 'panel11' && format !== 'card12')) {
  console.error('usage: node send-code.mjs (--user <username> | --all) --template <id> [--format panel11|card12]');
  process.exit(2);
}

const templates = JSON.parse(readFileSync(path.join(DATA, 'code-templates.json'), 'utf8'));
const tpl = templates.find((t) => t && t.id === templateId);
if (!tpl) { console.error('unknown template: ' + templateId + ' (have: ' + templates.map((t) => t.id).join(', ') + ')'); process.exit(2); }
const itemsInfo = JSON.parse(readFileSync(path.join(DATA, 'items-info.json'), 'utf8'));
const itemName = (id) => { const it = (itemsInfo.items || []).find((x) => Number(x.itemId) === Number(id)); return it ? String(it.name || '') : ''; };
function rewardText(t) {
  const parts = [];
  if (t.itemId && itemName(t.itemId)) parts.push(itemName(t.itemId));
  if (t.gold) parts.push(Number(t.gold).toLocaleString('he-IL') + ' קוקואים');
  if (t.credits) parts.push(Number(t.credits).toLocaleString('he-IL') + ' אקו־קויינז');
  if (t.pioneerDays) parts.push(Number(t.pioneerDays) + ' ימי חלוץ');
  return parts.join(' ו־') || 'הפתעה';
}
function genNumeric() { let s = ''; while (s.length < 11) { const b = randomBytes(24); for (let i = 0; i < b.length && s.length < 11; i++) { if (b[i] < 250) s += String(b[i] % 10); } } return s; }

const db = new DatabaseSync(path.join(DATA, 'eko.db'));
db.exec('CREATE TABLE IF NOT EXISTS issued_codes (id INTEGER PRIMARY KEY AUTOINCREMENT, code_hash TEXT UNIQUE NOT NULL, code_last4 TEXT NOT NULL, account_id INTEGER NOT NULL, template TEXT NOT NULL, format TEXT NOT NULL, gold INTEGER NOT NULL DEFAULT 0, credits INTEGER NOT NULL DEFAULT 0, pioneer_days INTEGER NOT NULL DEFAULT 0, item_id INTEGER NOT NULL DEFAULT 0, item_days INTEGER NOT NULL DEFAULT 0, pioneers_only INTEGER NOT NULL DEFAULT 0, starts_at INTEGER, expires_at INTEGER NOT NULL, redeemed_at INTEGER, created_at INTEGER NOT NULL, source TEXT NOT NULL DEFAULT \'operator\')');

const targets = all
  ? db.prepare('SELECT id, username, email FROM accounts WHERE activated = 1 AND email IS NOT NULL AND email <> \'\' ORDER BY id').all()
  : [db.prepare('SELECT id, username, email FROM accounts WHERE username = ?').get(user)].filter(Boolean);
if (!targets.length) { console.error('no target accounts found'); process.exit(1); }

const htmlTpl = readFileSync(path.join(TPL_DIR, 'code-email.html'), 'utf8');
const txtTpl = readFileSync(path.join(TPL_DIR, 'code-email.txt'), 'utf8');
mkdirSync(path.join(DATA, 'mail-tmp'), { recursive: true });
// HERO(2026-12-21): per-send rendered hero image (mail-hero.mjs). If the
// module or the render is unavailable, sends fall back to the legacy
// sliced template — a mail never fails over a hero.
let heroMod = null;
try { heroMod = await import('./mail-hero.mjs'); } catch (e) { console.error('mail-hero unavailable, legacy template: ' + e.message); }
const nowS = () => Math.floor(Date.now() / 1000);
const sendMail = (acc, shown, text, html, heroPath) => new Promise((resolve) => {
  const base = path.join(DATA, 'mail-tmp', 'code-' + acc.id + '-' + randomBytes(6).toString('hex'));
  writeFileSync(base + '.html', html); writeFileSync(base + '.txt', text);
  const margs = [path.join(ROOT, 'mailer.mjs'), '--to', acc.email, '--subject', 'קיבלתם אקו־קוד מאקולוקו!', '--text-file', base + '.txt', '--html', base + '.html'];
  if (heroPath) margs.push('--inline', heroPath, '--cid', heroMod.HERO_CID);
  execFile(process.execPath, margs, { timeout: 45000 }, (err) => {
    try { unlinkSync(base + '.html'); } catch (e) {}
    try { unlinkSync(base + '.txt'); } catch (e) {}
    if (heroPath) { try { unlinkSync(heroPath); } catch (e) {} }
    resolve(err ? err.message : null);
  });
});

let sent = 0, failed = 0;
for (const acc of targets) {
  let code = null;
  for (let attempt = 0; attempt < 8 && !code; attempt++) {
    const candidate = genNumeric();
    const hash = createHash('sha256').update(candidate).digest('hex');
    try {
      db.prepare('INSERT INTO issued_codes (code_hash, code_last4, account_id, template, format, gold, credits, pioneer_days, item_id, item_days, pioneers_only, starts_at, expires_at, redeemed_at, created_at, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, ?, ?)')
        .run(hash, candidate.slice(-4), acc.id, templateId, format, Math.max(0, Math.trunc(Number(tpl.gold) || 0)), Math.max(0, Math.trunc(Number(tpl.credits) || 0)), Math.max(0, Math.trunc(Number(tpl.pioneerDays) || 0)), Math.max(0, Math.trunc(Number(tpl.itemId) || 0)), Math.max(0, Math.trunc(Number(tpl.itemDays) || 0)), tpl.pioneersOnly ? 1 : 0, nowS() + TTL_DAYS * 86400, nowS(), 'operator');
      code = candidate;
    } catch (e) { /* collision: regenerate */ }
  }
  if (!code) { console.error('FAILED to issue for ' + acc.username); failed++; continue; }
  const shown = /^\d{11}$/.test(code) ? code.replace(/(\d{4})(?=\d)/g, '$1 ') : code;
  const fill = (s) => s.split('{{שם_השחקן}}').join(acc.username).split('{{הקוד}}').join(shown).split('{{הפרס}}').join(rewardText(tpl)).split('{{תוקף_ימים}}').join(String(TTL_DAYS));
  let heroPath = null;
  if (heroMod) {
    const p = path.join(DATA, 'mail-tmp', 'hero-' + acc.id + '-' + randomBytes(6).toString('hex') + '.jpg');
    if (await heroMod.renderHero('code', { name: acc.username, code: shown }, p)) heroPath = p;
  }
  let html = fill(htmlTpl);
  if (heroPath) {
    try { html = heroMod.fillCodeHeroHtml({ username: acc.username, shown, reward: rewardText(tpl), ttlDays: TTL_DAYS }); }
    catch (e) { heroPath = null; html = fill(htmlTpl); }
  }
  const err = await sendMail(acc, shown, fill(txtTpl), html, heroPath);
  appendFileSync(path.join(DATA, 'code-sends.log'), new Date().toISOString() + ' user=' + acc.username + ' template=' + templateId + ' format=' + format + ' code=' + code + ' hero=' + (heroPath ? '1' : '0') + (err ? ' MAIL_ERROR=' + err : ' sent') + '\n');
  if (err) { console.error('mail FAILED for ' + acc.username + ': ' + err); failed++; }
  else { console.log('sent ' + templateId + ' (' + format + ') to ' + acc.username); sent++; }
}
console.log('done: ' + sent + ' sent, ' + failed + ' failed, ' + targets.length + ' targets');
