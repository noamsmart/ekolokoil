// ekolokoil.com/admin — פאנל ניהול שחקנים
// שירות עצמאי: לא נוגע בשרת המשחק (nx), עובד מול אותו מסד נתונים (eko.db).
// כניסת מנהל: שם משתמש וסיסמה של חשבון משחק + רשימת מנהלים (admins).
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';
import path from 'node:path';

const PORT = 3006;
const GAME_DIR = process.env.GAME_DIR || '/game';
const ADMIN_DIR = process.env.ADMIN_DIR || '/app/data';
const LEVEL_TARGET = 1000; // כמו בשרת המשחק
const SESSION_TTL = 12 * 3600; // שניות

mkdirSync(ADMIN_DIR, { recursive: true });

// ---------- מסדי נתונים ----------
const game = new DatabaseSync(path.join(GAME_DIR, 'eko.db'));
game.exec('PRAGMA busy_timeout = 5000');
const adminDb = new DatabaseSync(path.join(ADMIN_DIR, 'admin.db'));
adminDb.exec(`
  CREATE TABLE IF NOT EXISTS admins (username TEXT PRIMARY KEY, created_at TEXT);
  CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, username TEXT, expires_at INTEGER);
  CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT, admin TEXT, action TEXT, target TEXT, details TEXT);
`);
// Bootstrap only explicitly configured development administrators.
for (const username of (process.env.EKO_ADMIN_USERS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)) {
  adminDb.prepare("INSERT OR IGNORE INTO admins (username, created_at) VALUES (?, datetime('now'))").run(username);
}
game.exec("CREATE TABLE IF NOT EXISTS player_moderation (account_id INTEGER PRIMARY KEY, warns INTEGER NOT NULL DEFAULT 0, warn_log TEXT NOT NULL DEFAULT '[]', banned_until INTEGER NOT NULL DEFAULT 0, ban_reason TEXT NOT NULL DEFAULT '', banned_by TEXT NOT NULL DEFAULT '', banned_at INTEGER NOT NULL DEFAULT 0, muted_until INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0)");

// ---------- קטלוג פריטים (אותו מיזוג כמו בשרת המשחק: חנויות, קטלוג מלא, קטלוג) ----------
function loadJson(file, fallback) {
  const p = path.join(GAME_DIR, file);
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : fallback;
}
const STORES = loadJson('stores.json', {});
const ITEMS_FULL = loadJson('items-full.json', []);
const CATALOG = loadJson('catalog.json', { items: [] });
const ITEMS_INFO = loadJson('items-info.json', { items: [] });
const QA_SCENARIOS = loadJson('qa-scenarios.json', {});
// ADMIN-CODES(2026-12-21): תבניות פרס של קודי מתנה (אותו קובץ ששרת המשחק טוען)
const CODE_TEMPLATES = loadJson('code-templates.json', []);

// קטלוג פריטים קנוני — items-info (קטלוג הייצור) קודם לכל השאר, כדי שמזהים לא יתנגשו
// ושכל הפריטים האמיתיים של המשחק יוצגו בפאנל ובחיפוש (כולל פריטים שניתנו בתיק).
const BY_TYPE_ORD = new Map();
const BY_ID = new Map();
function indexItem(it) {
  if (!it) return;
  const type = Number(it.type);
  const ord = Number(it.ordinal);
  const id = Number(it.itemId != null ? it.itemId : it.id);
  if (!Number.isFinite(type) || !Number.isFinite(ord) || !Number.isFinite(id) || id <= 0) return;
  const make = () => ({
    id, type, ordinal: ord,
    name: String(it.name || ''),
    level: Number(it.level) || 1,
    gender: Number(it.gender) || 0,
    inv: Number(it.inventoryType != null ? it.inventoryType : it.inv) || 0,
    tradable: !!(it.tradeble != null ? Number(it.tradeble) : it.tradable),
    coins: Number(it.coins) || 0
  });
  const key = type + ':' + ord;
  if (!BY_ID.has(id)) {
    const rec = make();
    BY_ID.set(id, rec);
    if (!BY_TYPE_ORD.has(key)) BY_TYPE_ORD.set(key, rec);
    return;
  }
  const cur = BY_ID.get(id);
  if (cur.type !== type || cur.ordinal !== ord) return; // מזהה מתנגש מקטלוג אחר — מתעלמים
  if (!cur.coins && it.coins) { cur.coins = Number(it.coins) || 0; cur.inv = Number(it.inventoryType != null ? it.inventoryType : it.inv) || cur.inv; }
  if (!BY_TYPE_ORD.has(key)) BY_TYPE_ORD.set(key, cur);
}
for (const it of (ITEMS_INFO.items || [])) indexItem(it);
for (const s of Object.values(STORES)) for (const it of (s.items || [])) indexItem(it);
for (const it of (CATALOG.items || [])) indexItem(it);
for (const it of ITEMS_FULL) indexItem(it);
const PICKER = [...BY_TYPE_ORD.values()].sort((a, b) => a.type - b.type || a.ordinal - b.ordinal);
// פריטי "אקו קוינז" מהקטלוג (10 / 100 / 1000 מטבעות)
const COIN_ITEMS = PICKER.filter((it) => /קויינז/.test(it.name)).sort((a, b) => a.ordinal - b.ordinal);

// פריטי ההרשמה (items-1/items-2) — לבחירת מראה רנדומלית בעת יצירת דמות בפאנל.
const PART_TYPES = { hair: 1, shirt: 4, pants: 6, shoes: 7 };
const REG_ITEMS = { 1: loadJson('items-1.json', []), 2: loadJson('items-2.json', []) };
const REG_CHOICES = {};
for (const g of [1, 2]) {
  const byType = { 1: [], 4: [], 6: [], 7: [] };
  for (const row of (REG_ITEMS[g] || [])) {
    try {
      const o = typeof row === 'string' ? JSON.parse(row) : row;
      const type = Number(o && o[2]);
      const ord = Number(o && (o[6] != null ? o[6] : o[0]));
      if (byType[type] && ord > 0) byType[type].push(ord);
    } catch (e) {}
  }
  REG_CHOICES[g] = byType;
}
function randomRegistrationLook(gender) {
  const ch = REG_CHOICES[Number(gender) === 2 ? 2 : 1];
  const pick = (type) => {
    const a = ch[type] || [];
    return a.length ? a[Math.floor(Math.random() * a.length)] : 0;
  };
  return { hair: pick(1), shirt: pick(4), pants: pick(6), shoes: pick(7) };
}
// בונה מראה + תיק התחלתי (חולצה, מכנסיים, נעליים — השיער במראה בלבד) מפריטי ההרשמה
function starterLookFromRegistration(reg) {
  const outfit = { skin: 1, eyes: 1 };
  const bag = [];
  let nextNormal = 1, nextSpecial = 1001;
  for (const part of ['hair', 'shirt', 'pants', 'shoes']) {
    const ord = Number(reg[part]) || 0;
    if (!(ord > 0)) continue;
    outfit[part] = ord;
    if (part === 'hair') continue;
    const meta = BY_TYPE_ORD.get(PART_TYPES[part] + ':' + ord);
    if (!meta) continue;
    const inv = Number(meta.inv) === 1 ? 1 : 0;
    const slotId = inv === 1 ? nextSpecial++ : nextNormal++;
    bag.push({ slotId, itemId: meta.id, itemType: meta.type, ordinal: meta.ordinal, inventoryType: inv, equipped: true, daysLeft: 0 });
  }
  return { outfit, bag, worn: bag.map((b) => b.slotId), nextSlot: nextNormal };
}

const TYPE_NAMES = { 1: 'שיער', 4: 'חולצה', 6: 'מכנסיים', 7: 'נעליים', 8: 'משקפיים', 9: 'עגילים', 10: 'שרשרת', 11: 'טבעת', 12: 'רחף', 13: 'כובע', 14: 'סקייטים', 15: 'גוון עור', 16: 'איפור' };
const typeName = (t) => TYPE_NAMES[Number(t)] || ('סוג ' + t);
// ADMIN-CODES(2026-12-21): תיאור פרס של תבנית קוד, בעברית, עם שם הפריט מהקטלוג
function codeRewardText(t) {
  const parts = [];
  if (t.itemId) { const meta = BY_ID.get(Number(t.itemId)); if (meta && meta.name) parts.push(meta.name); }
  if (t.gold) parts.push(Number(t.gold).toLocaleString('he-IL') + ' זהב');
  if (t.credits) parts.push(Number(t.credits).toLocaleString('he-IL') + ' קרדיטים');
  if (t.pioneerDays) parts.push(Number(t.pioneerDays) + ' ימי חלוץ');
  return parts.join(' ו־') || 'הפתעה';
}
// עמודת revoked_at נוספה ל־issued_codes בשרת המשחק; כאן מוודאים שהיא קיימת לפני קריאות שמשתמשות בה
let _codesColsReady = false;
function ensureCodesColumns() {
  if (_codesColsReady) return;
  _codesColsReady = true;
  try {
    const cols = game.prepare('PRAGMA table_info(issued_codes)').all().map((r) => r.name);
    if (cols.length && !cols.includes('revoked_at')) game.exec('ALTER TABLE issued_codes ADD COLUMN revoked_at INTEGER');
  } catch (e) {}
}
// רשימת הסוגים הקיימים בקטלוג — עבור סינון הגלריה בפאנל
const ITEM_TYPES = (() => {
  const counts = new Map();
  for (const it of PICKER) counts.set(it.type, (counts.get(it.type) || 0) + 1);
  return [...counts.entries()].sort((a, b) => a[0] - b[0]).map(([type, count]) => ({ type, name: typeName(type), count }));
})();

// ---------- עזרים ----------
const now = () => Math.floor(Date.now() / 1000);
function send(res, code, body, type = 'application/json; charset=utf-8') {
  const buf = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(buf);
}
const json = (res, code, obj) => send(res, code, obj);
async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > 1e6) throw new Error('too big'); chunks.push(c); }
  return Buffer.concat(chunks).toString('utf8');
}
function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}
function audit(admin, action, target, details) {
  adminDb.prepare('INSERT INTO audit (at, admin, action, target, details) VALUES (datetime(\'now\'), ?, ?, ?, ?)')
    .run(admin, action, target, JSON.stringify(details || {}));
}
function sessionUser(req) {
  const tok = cookies(req).eko_admin;
  if (!tok) return null;
  const row = adminDb.prepare('SELECT username, expires_at FROM sessions WHERE token = ?').get(tok);
  if (!row || row.expires_at < now()) return null;
  if (!adminDb.prepare('SELECT 1 FROM admins WHERE username=? COLLATE NOCASE').get(row.username)) return null;
  return row.username;
}
const loginHits = new Map();
function loginLimited(ip) {
  const t = now();
  const arr = (loginHits.get(ip) || []).filter((x) => t - x < 600);
  arr.push(t);
  loginHits.set(ip, arr);
  return arr.length > 10;
}
const clampNum = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.trunc(Number(v) || 0)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- גשר הניהול בשרת המשחק ----------
// הפאנל שולח פעולות לטבלת admin_ops ושרת המשחק מחיל אותן על השחקן החי בזיכרון.
// אם הגשר לא חי (hook_alive ישן), נופלים לכתיבה ישירה למסד (תופס רק כשהשחקן לא מחובר).
function bridgeAlive() {
  try {
    const r = game.prepare("SELECT value FROM admin_meta WHERE key = 'hook_alive'").get();
    return !!r && (now() - Number(r.value) < 30);
  } catch { return false; }
}
function bridgeAgeSec() {
  try {
    const r = game.prepare("SELECT value FROM admin_meta WHERE key = 'hook_alive'").get();
    if (!r) return null;
    const age = now() - Number(r.value);
    return Number.isFinite(age) ? Math.max(0, Math.round(age)) : null;
  } catch { return null; }
}
async function runOp(accountId, op, payload) {
  const info = game.prepare('INSERT INTO admin_ops (account_id, op, payload, created_at) VALUES (?, ?, ?, ?)')
    .run(accountId, op, JSON.stringify(payload), now());
  const id = Number(info.lastInsertRowid);
  const deadline = Date.now() + 9000;
  while (Date.now() < deadline) {
    const row = game.prepare('SELECT applied_at, result FROM admin_ops WHERE id = ?').get(id);
    if (row && row.applied_at) return row.result === 'ok';
    await sleep(300);
  }
  return false;
}

// ADMIN-CODES(2026-12-21): הרצת אצווה של פעולות גשר — מכניסים את כולן ואז מחכים שיוחלו
async function runOpsBulk(entries) {
  const ids = [];
  for (const e of entries) {
    const info = game.prepare('INSERT INTO admin_ops (account_id, op, payload, created_at) VALUES (?, ?, ?, ?)')
      .run(e.accountId, e.op, JSON.stringify(e.payload), now());
    ids.push(Number(info.lastInsertRowid));
  }
  const state = entries.map(() => ({ applied: false, ok: false }));
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    let pending = 0;
    for (let i = 0; i < ids.length; i++) {
      if (state[i].applied) continue;
      const row = game.prepare('SELECT applied_at, result FROM admin_ops WHERE id = ?').get(ids[i]);
      if (row && row.applied_at) { state[i].applied = true; state[i].ok = row.result === 'ok'; }
      else pending++;
    }
    if (!pending) break;
    await sleep(300);
  }
  return state;
}

// ---------- שחקנים ----------
function playerRow(accountId) {
  return game.prepare(
    `SELECT a.id AS account_id, a.username, a.email, a.parent_email, a.gender, a.skin_tone,
            a.hair, a.shirt, a.pants, a.shoes, a.activated, a.created_at, a.seniority_days,
            p.gold, p.credits, p.xp, p.activity, p.level, p.ranger_level, p.pioneer, p.pioneer_days, p.eco, p.leadership, p.mod,
            p.bag, p.next_slot, p.outfit, p.worn,
            p.quest_states, p.pets, p.house, p.tutorial_done, p.tutorial_step, p.starter_version, p.updated_at
       FROM accounts a LEFT JOIN players p ON p.account_id = a.id
      WHERE a.id = ?`
  ).get(accountId);
}
function bagOf(row) {
  try { const b = JSON.parse(row.bag || '[]'); return Array.isArray(b) ? b : []; } catch { return []; }
}
function ensureModeration(accountId) {
  game.prepare('INSERT OR IGNORE INTO player_moderation (account_id, updated_at) VALUES (?, ?)').run(accountId, now());
}
function moderationOf(accountId) {
  try { return game.prepare('SELECT * FROM player_moderation WHERE account_id = ?').get(accountId) || null; } catch { return null; }
}
function moderationView(accountId) {
  const m = moderationOf(accountId);
  if (!m) return { warns: 0, warnLog: [], banned: false, bannedUntil: 0, banReason: '', bannedBy: '', bannedAt: 0, mutedUntil: 0 };
  let log = [];
  try { log = JSON.parse(m.warn_log || '[]'); } catch {}
  const bu = Number(m.banned_until) || 0;
  return { warns: m.warns | 0, warnLog: log, banned: bu === -1 || bu > now(), bannedUntil: bu, banReason: m.ban_reason || '', bannedBy: m.banned_by || '', bannedAt: Number(m.banned_at) || 0, mutedUntil: Number(m.muted_until) || 0 };
}
const ORIGIN_SENIORITY = [0, 1, 6, 15, 25, 40, 55, 70, 85, 100, 115, 130, 145, 175, 205, 235, 265, 295, 325, 355, 385, 415, 445, 475, 505, 535, 565, 595, 625, 655, 685, 715];
function seniorityThreshold(gen) {
  const g = Math.max(0, Math.trunc(Number(gen) || 0));
  if (g < ORIGIN_SENIORITY.length) return ORIGIN_SENIORITY[g];
  return ORIGIN_SENIORITY[ORIGIN_SENIORITY.length - 1] + (g - (ORIGIN_SENIORITY.length - 1)) * 30;
}
function seniorityInfo(days) {
  const d = Math.max(0, Math.trunc(Number(days) || 0));
  if (d < 1) return { gen: 0, need: 1, into: 0, days: 0 };
  let gen = 1;
  while (gen < 100 && d >= seniorityThreshold(gen + 1)) gen++;
  const start = seniorityThreshold(gen), end = seniorityThreshold(gen + 1);
  return { gen, need: Math.max(1, end - start), into: Math.max(0, Math.min(end - start - 1, d - start)), days: d };
}
function bagView(row) {
  return bagOf(row).map((b) => {
    let meta = BY_ID.get(Number(b.itemId));
    if (!meta || Number(meta.type) !== Number(b.itemType) || Number(meta.ordinal) !== Number(b.ordinal)) {
      meta = BY_TYPE_ORD.get(Number(b.itemType) + ':' + Number(b.ordinal)) || meta;
    }
    return {
      slotId: b.slotId, itemId: b.itemId, itemType: b.itemType, ordinal: b.ordinal,
      equipped: !!b.equipped, daysLeft: b.daysLeft || 0,
      name: meta ? meta.name : '',
      typeName: (meta && /קויינז/.test(meta.name)) ? 'אקו קוינז' : typeName(b.itemType)
    };
  });
}
function effectivePioneerDays(r) {
  const days=Math.max(0, Number(r.pioneer_days)||0);
  let clock=0;try{clock=Number(JSON.parse(r.eco||'{}')?.pioneerClockAt)||0;}catch{}
  const t=Date.now();
  return Math.max(0,days-(clock>0&&clock<=t?Math.floor((t-clock)/86400000):0));
}
function playerSummary(r) {
  return {
    id: r.account_id, username: r.username, email: r.email, gender: r.gender,
    createdAt: r.created_at, updatedAt: r.updated_at,
    gold: r.gold ?? 0, credits: r.credits ?? 0, xp: r.xp ?? 0, activity: r.activity ?? 0, level: r.level ?? 1,
    rangerLevel: r.ranger_level ?? 0, pioneer: r.pioneer ?? 0, pioneerDays: effectivePioneerDays(r), leadership: r.leadership ?? 0, seniorityDays: r.seniority_days ?? 0, seniorityGen: seniorityInfo(r.seniority_days).gen, mod: !!r.mod,
    bagCount: r.bag ? bagOf(r).length : 0,
    tutorialDone: !!r.tutorial_done, starterVersion: r.starter_version ?? 0,
    hasPlayer: r.gold !== null && r.gold !== undefined
  };
}
function playerDetail(r) {
  const s = playerSummary(r);
  let house = null;
  try { house = JSON.parse(r.house || 'null'); } catch { }
  let pets = [];
  try { pets = JSON.parse(r.pets || '[]'); } catch { }
  let outfit = null;
  try { outfit = JSON.parse(r.outfit || 'null'); } catch { }
  s.moderation = moderationView(r.account_id);
  s.isAdmin = !!adminDb.prepare('SELECT 1 FROM admins WHERE username = ? COLLATE NOCASE').get(r.username);
  s.parentEmail = r.parent_email;
  s.skinTone = r.skin_tone;
  s.outfit = outfit;
  s.registration = { hair: r.hair, shirt: r.shirt, pants: r.pants, shoes: r.shoes };
  s.bag = bagView(r);
  s.nextSlot = r.next_slot ?? 1;
  s.petsCount = Array.isArray(pets) ? pets.length : 0;
  s.houseType = house ? house.type : null;
  s.tutorialStep = r.tutorial_step ?? 0;
  // כמה מכל פריט אקו קוינז יש בארנק
  const bag = bagOf(r);
  s.coins = COIN_ITEMS.map((c) => ({
    id: c.id, name: c.name, type: c.type, ordinal: c.ordinal,
    count: bag.filter((b) => Number(b.itemId) === Number(c.id)).length
  }));
  return s;
}
function ensurePlayer(accountId, init) {
  const row = game.prepare('SELECT account_id FROM players WHERE account_id = ?').get(accountId);
  if (!row) {
    const outfit = JSON.stringify(init && init.outfit ? init.outfit : {});
    const bag = JSON.stringify(init && Array.isArray(init.bag) ? init.bag : []);
    const worn = JSON.stringify(init && Array.isArray(init.worn) ? init.worn : []);
    const nextSlot = init && Number(init.nextSlot) > 0 ? Number(init.nextSlot) : 1;
    const starterVersion = init ? 4 : 0;
    game.prepare(`INSERT INTO players (account_id, x, y, outfit, worn, gold, credits, xp, activity, bag, next_slot, quest_states, pets, house, scores, tutorial_done, tutorial_step, starter_version, updated_at)
                    VALUES (?, 480, 420, ?, ?, 0, 0, 0, 0, ?, ?, '{}', '[]', 'null', '{}', 0, 0, ?, datetime('now'))`).run(accountId, outfit, worn, bag, nextSlot, starterVersion);
  }
}

// ---------- שרת ----------
const PAGE = readFileSync(path.join(process.env.APP_DIR || '/app', 'index.html'), 'utf8');

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const m = req.method;
  const ip = String(req.headers['x-real-ip'] || req.socket.remoteAddress || '');

  try {
    if (m === 'GET' && (p === '/admin' || p === '/admin/')) return send(res, 200, PAGE, 'text/html; charset=utf-8');

    // ----- כניסה -----
    if (m === 'POST' && p === '/admin/api/login') {
      if (loginLimited(ip)) return json(res, 429, { ok: false, error: 'יותר מדי ניסיונות. נסו שוב בעוד כמה דקות.' });
      const d = JSON.parse(await readBody(req) || '{}');
      const username = String(d.username || '').trim();
      const acc = game.prepare('SELECT * FROM accounts WHERE username = ?').get(username);
      let ok = false;
      if (acc && adminDb.prepare('SELECT 1 FROM admins WHERE username = ? COLLATE NOCASE').get(username)) {
        const calc = scryptSync(String(d.password || ''), acc.salt, 64);
        const stored = Buffer.from(acc.password_hash, 'hex');
        ok = stored.length === calc.length && timingSafeEqual(stored, calc);
      }
      if (!ok) return json(res, 401, { ok: false, error: 'שם משתמש או סיסמה שגויים, או שאין הרשאת ניהול.' });
      const token = randomBytes(32).toString('hex');
      adminDb.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now());
      adminDb.prepare('INSERT INTO sessions (token, username, expires_at) VALUES (?, ?, ?)').run(token, username, now() + SESSION_TTL);
      audit(username, 'login', '', {});
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Set-Cookie': `eko_admin=${token}; Path=/admin; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_TTL}`
      });
      return res.end(JSON.stringify({ ok: true, username }));
    }

    // ----- כל השאר דורש כניסה -----
    const admin = sessionUser(req);
    if (!p.startsWith('/admin/api/')) return json(res, 404, { ok: false, error: 'not found' });
    if (!admin) return json(res, 401, { ok: false, error: 'לא מחוברים' });

    if (m === 'POST' && p === '/admin/api/logout') {
      adminDb.prepare('DELETE FROM sessions WHERE token = ?').run(cookies(req).eko_admin || '');
      return json(res, 200, { ok: true });
    }
    if (m === 'GET' && p === '/admin/api/me') return json(res, 200, { ok: true, username: admin, bridge: bridgeAlive(), bridgeAgeSec: bridgeAgeSec() });
    if (m === 'GET' && p === '/admin/api/overview') {
      const registered=game.prepare('SELECT COUNT(*) AS n FROM accounts').get().n;
      const recent=game.prepare("SELECT COUNT(*) AS n FROM players p JOIN accounts a ON a.id=p.account_id WHERE (CASE WHEN typeof(p.updated_at) IN ('integer','real') THEN CAST(p.updated_at AS INTEGER) ELSE unixepoch(p.updated_at) END)>=?").get(now()-86400).n;
      const memberRows=game.prepare('SELECT p.pioneer_days,p.eco FROM players p JOIN accounts a ON a.id=p.account_id WHERE p.pioneer_days>0').all();
      const members=memberRows.filter(r=>effectivePioneerDays(r)>0).length;
      let openReports=0;try{openReports=game.prepare('SELECT COUNT(*) AS n FROM reports WHERE handled=0').get().n;}catch{}
      const catalog=loadJson('credits-catalog.json',{catalog:{products:[]}});
      const plans=(catalog.catalog?.products||[]).filter(x=>Number(x.type)===4&&Number(x.premiumDays)>0).map(x=>({id:x.id,name:x.name,price:x.price,premiumDays:x.premiumDays,gold:x.gold,pioneer:x.pioneer}));
      let purchases=null;try{purchases=game.prepare('SELECT COUNT(*) AS n FROM pioneer_orders').get().n;}catch{}
      return json(res,200,{ok:true,registered,recent,members,openReports,bridge:bridgeAlive(),bridgeAgeSec:bridgeAgeSec(),plans,purchases});
    }
    if (m === 'GET' && p === '/admin/api/audit/summary') {
      const rows=adminDb.prepare('SELECT at,admin,action,target FROM audit ORDER BY id DESC LIMIT 50').all();
      return json(res,200,{ok:true,audit:rows});
    }

    if (m === 'GET' && p === '/admin/api/players') {
      const q = String(url.searchParams.get('q') || '').trim();
      const rows = q
        ? game.prepare(`SELECT a.id AS account_id, a.username, a.email, a.gender, a.created_at, a.seniority_days, p.gold, p.credits, p.xp, p.activity, p.level, p.ranger_level, p.pioneer, p.pioneer_days, p.eco, p.leadership, p.mod, p.bag, p.tutorial_done, p.starter_version, p.updated_at, m.warns AS m_warns, m.banned_until AS m_banned_until, m.muted_until AS m_muted_until
                          FROM accounts a LEFT JOIN players p ON p.account_id = a.id LEFT JOIN player_moderation m ON m.account_id = a.id
                         WHERE a.username LIKE ? OR a.email LIKE ? ORDER BY a.id LIMIT 200`).all('%' + q + '%', '%' + q + '%')
        : game.prepare(`SELECT a.id AS account_id, a.username, a.email, a.gender, a.created_at, a.seniority_days, p.gold, p.credits, p.xp, p.activity, p.level, p.ranger_level, p.pioneer, p.pioneer_days, p.eco, p.leadership, p.mod, p.bag, p.tutorial_done, p.starter_version, p.updated_at, m.warns AS m_warns, m.banned_until AS m_banned_until, m.muted_until AS m_muted_until
                          FROM accounts a LEFT JOIN players p ON p.account_id = a.id LEFT JOIN player_moderation m ON m.account_id = a.id ORDER BY a.id LIMIT 200`).all();
      const adminsSet = new Set(adminDb.prepare('SELECT username FROM admins').all().map((x) => String(x.username).toLowerCase()));
      return json(res, 200, { ok: true, players: rows.map((r) => Object.assign(playerSummary(r), { isAdmin: adminsSet.has(String(r.username).toLowerCase()), warns: r.m_warns ?? 0, banned: Number(r.m_banned_until) === -1 || Number(r.m_banned_until) > now(), bannedUntil: Number(r.m_banned_until) || 0, muted: Number(r.m_muted_until) > now() })) });
    }

    if (m === 'GET' && p === '/admin/api/items') {
      const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
      const typeRaw = String(url.searchParams.get('type') || '').trim();
      const wantType = typeRaw && typeRaw !== 'all' ? Number(typeRaw) : 0;
      let list = PICKER;
      if (wantType > 0) list = list.filter((it) => Number(it.type) === wantType);
      if (q) list = list.filter((it) => it.name.toLowerCase().includes(q) || String(it.id) === q || String(it.ordinal) === q);
      const total = list.length;
      const limRaw = Number(url.searchParams.get('limit'));
      const limit = Number.isFinite(limRaw) && limRaw > 0 ? Math.min(200, Math.trunc(limRaw)) : 48;
      const offRaw = Number(url.searchParams.get('offset'));
      const offset = Number.isFinite(offRaw) && offRaw > 0 ? Math.trunc(offRaw) : 0;
      return json(res, 200, {
        ok: true, total, offset, limit, types: ITEM_TYPES,
        items: list.slice(offset, offset + limit).map((it) => ({ id: it.id, type: it.type, typeName: typeName(it.type), ordinal: it.ordinal, name: it.name, level: it.level, gender: it.gender }))
      });
    }

    if (m === 'POST' && p === '/admin/api/players') {
      const d = JSON.parse(await readBody(req) || '{}');
      const username = String(d.username || '').trim();
      const password = String(d.password || '');
      let email = String(d.email || '').trim();
      const gender = Number(d.gender) === 2 ? 2 : 1;
      if (!/^[A-Za-z0-9_.-]{3,32}$/.test(username)) return json(res, 400, { ok: false, error: 'שם משתמש חייב להיות 3-32 תווים באנגלית, ספרות, נקודה, קו תחתון או מקף' });
      if (game.prepare('SELECT 1 FROM accounts WHERE username = ?').get(username)) return json(res, 400, { ok: false, error: 'שם המשתמש כבר קיים' });
      if (password.length < 6 || password.length > 128) return json(res, 400, { ok: false, error: 'סיסמה חייבת להיות בין 6 ל-128 תווים' });
      if (!email) email = username + '@ekolokoil.com';
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json(res, 400, { ok: false, error: 'כתובת מייל לא תקינה' });
      const salt = randomBytes(16).toString('hex');
      const hash = scryptSync(password, salt, 64).toString('hex');
      const reg = randomRegistrationLook(gender);
      const look = starterLookFromRegistration(reg);
      const info = game.prepare('INSERT INTO accounts (username, email, parent_email, password_hash, salt, gender, skin_tone, hair, shirt, pants, shoes, newsletter, activated, created_at) VALUES (?, ?, \'\', ?, ?, ?, 1, ?, ?, ?, ?, 0, 1, ?)').run(username, email, hash, salt, gender, reg.hair, reg.shirt, reg.pants, reg.shoes, new Date().toISOString());
      const newId = Number(info.lastInsertRowid);
      ensurePlayer(newId, look);
      if (d.admin) adminDb.prepare('INSERT OR IGNORE INTO admins (username, created_at) VALUES (?, datetime(\'now\'))').run(username);
      audit(admin, 'create-player', username, { email, gender, admin: !!d.admin, look: reg });
      return json(res, 200, { ok: true, player: playerDetail(playerRow(newId)) });
    }

    const pm = p.match(/^\/admin\/api\/players\/(\d+)(?:\/(gold|credits|xp|level|give-item|remove-item|equip|ranger|mod|pioneer|pioneer-days|leadership|seniority|warn|clear-warns|ban|unban|kick|mute|password|admin))?$/);
    if (pm) {
      const accountId = Number(pm[1]);
      const action = pm[2];
      const row = playerRow(accountId);
      if (!row) return json(res, 404, { ok: false, error: 'השחקן לא נמצא' });
      if (m === 'GET' && !action) return json(res, 200, { ok: true, player: playerDetail(row) });
      if (m === 'DELETE' && !action) {
        if (String(row.username).toLowerCase() === String(admin).toLowerCase()) return json(res, 400, { ok: false, error: 'אי אפשר למחוק את החשבון שאיתו מחוברים' });
        let appliedDel = false;
        if (bridgeAlive()) appliedDel = await runOp(accountId, 'delete-account', {});
        if (!appliedDel) {
          try { game.prepare('DELETE FROM players WHERE account_id = ?').run(accountId); } catch {}
          try { game.prepare('DELETE FROM sessions WHERE account_id = ?').run(accountId); } catch {}
          try { game.prepare('DELETE FROM tickets WHERE account_id = ?').run(accountId); } catch {}
          try { game.prepare('DELETE FROM password_resets WHERE account_id = ?').run(accountId); } catch {}
          try { game.prepare('DELETE FROM player_moderation WHERE account_id = ?').run(accountId); } catch {}
          game.prepare('DELETE FROM accounts WHERE id = ?').run(accountId);
        }
        adminDb.prepare('DELETE FROM admins WHERE username = ? COLLATE NOCASE').run(row.username);
        adminDb.prepare('DELETE FROM sessions WHERE username = ? COLLATE NOCASE').run(row.username);
        audit(admin, 'delete-player', row.username, { via: appliedDel ? 'bridge' : 'db' });
        return json(res, 200, { ok: true });
      }
      if (m !== 'POST' || !action) return json(res, 405, { ok: false, error: 'method' });
      const d = JSON.parse(await readBody(req) || '{}');
      const alive = bridgeAlive();
      let applied = false;

      if (action === 'give-item') {
        const meta = BY_TYPE_ORD.get(Number(d.type) + ':' + Number(d.ordinal)) || BY_ID.get(Number(d.itemId));
        if (!meta) return json(res, 400, { ok: false, error: 'הפריט לא נמצא בקטלוג' });
        if (alive) {
          applied = await runOp(accountId, 'give-item', { itemId: meta.id });
        } else {
          ensurePlayer(accountId);
          const cur = playerRow(accountId);
          const coinAmount=({3002:10,3003:100,3004:1000})[meta.id]||0;
          if(coinAmount){
            game.prepare("UPDATE players SET credits=credits+?,updated_at=datetime('now') WHERE account_id=?").run(coinAmount,accountId);
          }else{
            const bag = bagOf(cur);
            if(bag.length>=300)return json(res,400,{ok:false,error:'תיק השחקן מלא'});
            const used=new Set(bag.map(b=>Number(b.slotId)));
            const min=Number(meta.inv)===1?1000:1,max=Number(meta.inv)===1?1099:99;
            let slotId=min;while(slotId<=max&&used.has(slotId))slotId++;
            if(slotId>max){slotId=Math.max(Number(cur.next_slot)||1,...Array.from(used,x=>x+1));while(used.has(slotId))slotId++;}
            bag.push({slotId,itemId:meta.id,itemType:meta.type,ordinal:meta.ordinal,inventoryType:meta.inv||0,equipped:false,daysLeft:0});
            game.prepare("UPDATE players SET bag=?,next_slot=?,updated_at=datetime('now') WHERE account_id=?").run(JSON.stringify(bag),Math.max(Number(cur.next_slot)||1,slotId+1),accountId);
          }
        }
        audit(admin, 'give-item', row.username, { itemId: meta.id, ordinal: meta.ordinal, name: meta.name, via: alive ? 'bridge' : 'db' });
        const fresh = playerRow(accountId);
        return json(res, 200, { ok: true, player: playerDetail(fresh), bridge: alive, applied });
      }

      if (action === 'seniority') {
        if (alive) {
          const payload = { amount: clampNum(d.amount, 0, 100000), mode: d.mode === 'set' ? 'set' : 'add' };
          applied = await runOp(accountId, 'seniority', payload);
          if (applied) audit(admin, 'seniority', row.username, Object.assign({}, payload, { via: 'bridge', applied }));
        }
        if (!applied) {
          const cur = Math.max(0, Math.trunc(Number(row.seniority_days) || 0));
          const amount = clampNum(d.amount, 0, 100000);
          const next = Math.min(100000, d.mode === 'set' ? amount : cur + amount);
          const todayIL = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
          game.prepare('UPDATE accounts SET seniority_days = ?, seniority_last = ? WHERE id = ?').run(next, todayIL, accountId);
          audit(admin, 'seniority', row.username, { amount, mode: d.mode === 'set' ? 'set' : 'add', via: 'db' });
        }
        return json(res, 200, { ok: true, player: playerDetail(playerRow(accountId)), bridge: alive, applied });
      }

      if (action === 'leadership') {
        if (alive) {
          const payload = { amount: clampNum(d.amount, 0, 999999999), mode: d.mode === 'set' ? 'set' : 'add' };
          applied = await runOp(accountId, 'leadership', payload);
          if (applied) audit(admin, 'leadership', row.username, Object.assign({}, payload, { via: 'bridge', applied }));
        }
        if (!applied) {
          ensurePlayer(accountId);
          const amount = clampNum(d.amount, 0, 999999999);
          if (d.mode === 'set') game.prepare('UPDATE players SET leadership = ?, updated_at = datetime(\'now\') WHERE account_id = ?').run(amount, accountId);
          else game.prepare('UPDATE players SET leadership = MAX(0, leadership + ?), updated_at = datetime(\'now\') WHERE account_id = ?').run(amount, accountId);
          audit(admin, 'leadership', row.username, { amount, mode: d.mode === 'set' ? 'set' : 'add', via: 'db' });
        }
        return json(res, 200, { ok: true, player: playerDetail(playerRow(accountId)), bridge: alive, applied });
      }

      if (action === 'warn' || action === 'clear-warns' || action === 'ban' || action === 'unban' || action === 'mute' || action === 'kick') {
        let payload = {};
        if (action === 'warn') payload = { reason: String(d.reason || '').slice(0, 200), by: admin };
        else if (action === 'ban') payload = { until: d.permanent ? -1 : now() + clampNum(d.seconds, 60, 10 * 365 * 86400), reason: String(d.reason || '').slice(0, 200), by: admin };
        else if (action === 'mute') { const secs = clampNum(d.seconds, 0, 10 * 365 * 86400); payload = { until: secs ? now() + Math.max(60, secs) : 0 }; }
        if (alive) applied = await runOp(accountId, action, payload);
        if (!applied) {
          ensureModeration(accountId);
          if (action === 'warn') {
            const mr = moderationOf(accountId) || { warns: 0, warn_log: '[]' };
            let wlog = []; try { wlog = JSON.parse(mr.warn_log || '[]'); } catch {}
            wlog.push({ at: now(), by: admin, reason: payload.reason });
            game.prepare('UPDATE player_moderation SET warns = ?, warn_log = ?, updated_at = ? WHERE account_id = ?').run((mr.warns | 0) + 1, JSON.stringify(wlog.slice(-100)), now(), accountId);
          } else if (action === 'clear-warns') {
            game.prepare("UPDATE player_moderation SET warns = 0, warn_log = '[]', updated_at = ? WHERE account_id = ?").run(now(), accountId);
          } else if (action === 'ban') {
            game.prepare('UPDATE player_moderation SET banned_until = ?, ban_reason = ?, banned_by = ?, banned_at = ?, updated_at = ? WHERE account_id = ?').run(payload.until, payload.reason, admin, now(), now(), accountId);
          } else if (action === 'unban') {
            game.prepare("UPDATE player_moderation SET banned_until = 0, ban_reason = '', banned_by = '', banned_at = 0, updated_at = ? WHERE account_id = ?").run(now(), accountId);
          } else if (action === 'mute') {
            game.prepare('UPDATE player_moderation SET muted_until = ?, updated_at = ? WHERE account_id = ?').run(payload.until, now(), accountId);
          }
        }
        audit(admin, action, row.username, Object.assign({}, payload, { via: alive && applied ? 'bridge' : 'db', applied }));
        return json(res, 200, { ok: true, player: playerDetail(playerRow(accountId)), bridge: alive, applied });
      }

      if (action === 'password') {
        const npw = String(d.password || '');
        if (npw.length < 6 || npw.length > 128) return json(res, 400, { ok: false, error: 'סיסמה חייבת להיות בין 6 ל-128 תווים' });
        const salt = randomBytes(16).toString('hex');
        const hash = scryptSync(npw, salt, 64).toString('hex');
        game.prepare('UPDATE accounts SET password_hash = ?, salt = ? WHERE id = ?').run(hash, salt, accountId);
        game.prepare('DELETE FROM sessions WHERE account_id = ?').run(accountId);
        audit(admin, 'password', row.username, { via: 'db' });
        return json(res, 200, { ok: true, player: playerDetail(playerRow(accountId)) });
      }

      if (action === 'admin') {
        const on = !!d.on;
        if (!on && String(row.username).toLowerCase() === String(admin).toLowerCase()) return json(res, 400, { ok: false, error: 'אי אפשר להסיר הרשאת מנהל מעצמך' });
        if (on) adminDb.prepare('INSERT OR IGNORE INTO admins (username, created_at) VALUES (?, datetime(\'now\'))').run(row.username);
        else { adminDb.prepare('DELETE FROM admins WHERE username = ? COLLATE NOCASE').run(row.username); adminDb.prepare('DELETE FROM sessions WHERE username=? COLLATE NOCASE').run(row.username); }
        audit(admin, on ? 'grant-admin' : 'revoke-admin', row.username, { via: 'db' });
        return json(res, 200, { ok: true, player: playerDetail(playerRow(accountId)) });
      }

      if (alive) {
        let payload = null;
        if (action === 'gold' || action === 'credits' || action === 'xp') payload = { amount: clampNum(d.amount, 0, 999999999), mode: d.mode === 'set' ? 'set' : 'add' };
        else if (action === 'level') payload = { level: clampNum(d.level, 1, 200) };
        else if (action === 'ranger') payload = { level: clampNum(d.level, 0, 50) };
        else if (action === 'mod') payload = { on: !!d.on };
        else if (action === 'pioneer') payload = { amount: clampNum(d.amount, 0, 999999999), mode: d.mode === 'set' ? 'set' : 'add' };
        else if (action === 'pioneer-days') payload = { days: clampNum(d.days, 0, 3650) };
        else if (action === 'remove-item' || action === 'equip') payload = { slotId: Number(d.slotId) };
        else if (action === 'qa-setup') payload = { scenario: String(d.scenario || '') };
        if (payload) {
          applied = await runOp(accountId, action, payload);
          audit(admin, action, row.username, Object.assign({}, payload, { via: 'bridge', applied }));
        }
      } else {
        ensurePlayer(accountId);
        if (action === 'gold' || action === 'credits' || action === 'xp') {
          const amount = clampNum(d.amount, 0, 999999999);
          const col = action;
          if (d.mode === 'set') game.prepare(`UPDATE players SET ${col} = ?, updated_at = datetime('now') WHERE account_id = ?`).run(amount, accountId);
          else game.prepare(`UPDATE players SET ${col} = MAX(0, ${col} + ?), updated_at = datetime('now') WHERE account_id = ?`).run(amount, accountId);
          audit(admin, action, row.username, { amount, mode: d.mode === 'set' ? 'set' : 'add', via: 'db' });
        } else if (action === 'level') {
          // הרמה נשמרת בעמודה level והניסיון הוא בתוך הרמה הנוכחית
          const level = clampNum(d.level, 1, 200);
          game.prepare('UPDATE players SET level = ?, xp = 0, updated_at = datetime(\'now\') WHERE account_id = ?').run(level, accountId);
          audit(admin, 'level', row.username, { level, via: 'db' });
        } else if (action === 'ranger') {
          const level = clampNum(d.level, 0, 50);
          game.prepare('UPDATE players SET ranger_level = ?, updated_at = datetime(\'now\') WHERE account_id = ?').run(level, accountId);
          audit(admin, 'ranger', row.username, { level, via: 'db' });
        } else if (action === 'mod') {
          const on = d.on ? 1 : 0;
          game.prepare('UPDATE players SET mod = ?, updated_at = datetime(\'now\') WHERE account_id = ?').run(on, accountId);
          audit(admin, 'mod', row.username, { on: !!on, via: 'db' });
        } else if (action === 'pioneer') {
          const amount = clampNum(d.amount, 0, 999999999);
          if (d.mode === 'set') game.prepare('UPDATE players SET pioneer = ?, updated_at = datetime(\'now\') WHERE account_id = ?').run(amount, accountId);
          else game.prepare('UPDATE players SET pioneer = MAX(0, pioneer + ?), updated_at = datetime(\'now\') WHERE account_id = ?').run(amount, accountId);
          audit(admin, 'pioneer', row.username, { amount, mode: d.mode === 'set' ? 'set' : 'add', via: 'db' });
        } else if (action === 'pioneer-days') {
          const days = clampNum(d.days, 0, 3650);
          const fresh=playerRow(accountId);
          let eco={};try{eco=JSON.parse(fresh.eco||'{}');if(!eco||Array.isArray(eco)||typeof eco!=='object')eco={};}catch{}
          eco.pioneerClockAt=Date.now();
          game.prepare("UPDATE players SET pioneer_days=?, eco=?, updated_at=datetime('now') WHERE account_id=?").run(days,JSON.stringify(eco),accountId);
          audit(admin, 'pioneer-days', row.username, { days, via: 'db' });
        } else if (action === 'qa-setup') {
          const key = String(d.scenario || '').trim().toLowerCase();
          const sc = QA_SCENARIOS[key];
          if (!sc) return json(res, 400, { ok: false, error: 'תרחיש בדיקה לא ידוע' });
          const cur = playerRow(accountId);
          const sets = [];
          const vals = [];
          const set = (col, val) => { sets.push(col + ' = ?'); vals.push(val); };
          if (sc.gold != null) set('gold', Math.max(0, Math.trunc(Number(sc.gold))));
          if (sc.credits != null) set('credits', Math.max(0, Math.trunc(Number(sc.credits))));
          if (sc.level != null) set('level', Math.max(1, Math.min(200, Math.trunc(Number(sc.level)))));
          if (sc.xp != null) set('xp', Math.max(0, Math.trunc(Number(sc.xp))));
          if (sc.activity != null) set('activity', Math.max(0, Math.trunc(Number(sc.activity))));
          if (sc.ranger != null) set('ranger_level', Math.max(0, Math.trunc(Number(sc.ranger))));
          if (sc.pioneer != null) set('pioneer', Math.max(0, Math.trunc(Number(sc.pioneer))));
          if (sc.pioneerDays != null) set('pioneer_days', Math.max(0, Math.trunc(Number(sc.pioneerDays))));
          if (sc.mod != null) set('mod', sc.mod ? 1 : 0);
          if (sc.quests) {
            const qs = JSON.parse(cur.quest_states || '{}');
            for (const [tid, st] of Object.entries(sc.quests)) qs[tid] = { state: Math.trunc(Number(st) || 1), progress: 0 };
            set('quest_states', JSON.stringify(qs));
          }
          if (sc.recycle) set('recycle', JSON.stringify(Object.assign({}, JSON.parse(cur.recycle || '{}'), sc.recycle)));
          if (sc.house === null) set('house', 'null');
          else if (sc.house) {
            const h = Object.assign({ type: 1, size: 1, age: 0, ageAt: Math.floor(Date.now() / 1000), electricLevel: 1, electricDays: 0, gardenLevel: 1, gardenDays: 0, roof: 0, wallColor: 0, wallpaper: 0, walls: 0, window: 0, floor: 0, name: 0, locked: false, visitors: 0, premiumLost: 0, items: [], plants: [], storage: [] }, JSON.parse(cur.house || 'null') || {}, sc.house);
            set('house', JSON.stringify(h));
          }
          if (sc.noHair) {
            const outfit = JSON.parse(cur.outfit || '{}');
            outfit.hair = 0;
            set('outfit', JSON.stringify(outfit));
            const bag = bagOf(cur).filter((b) => Number(b.itemType) !== 1);
            set('bag', JSON.stringify(bag));
          }
          if (sets.length) {
            game.prepare('UPDATE players SET ' + sets.join(', ') + ', updated_at = datetime(\'now\') WHERE account_id = ?').run(...vals, accountId);
          }
          audit(admin, 'qa-setup', row.username, { scenario: key, via: 'db' });
        } else if (action === 'remove-item') {
          const cur = playerRow(accountId);
          const bag = bagOf(cur).filter((b) => Number(b.slotId) !== Number(d.slotId));
          game.prepare('UPDATE players SET bag = ?, updated_at = datetime(\'now\') WHERE account_id = ?').run(JSON.stringify(bag), accountId);
          audit(admin, 'remove-item', row.username, { slotId: Number(d.slotId), via: 'db' });
        } else if (action === 'equip') {
          const cur = playerRow(accountId);
          const bag = bagOf(cur);
          const entry = bag.find((b) => Number(b.slotId) === Number(d.slotId));
          if (!entry) return json(res, 400, { ok: false, error: 'הפריט לא נמצא בארנק' });
          if (!entry.equipped) for (const b of bag) if (b.itemType === entry.itemType) b.equipped = false;
          entry.equipped = !entry.equipped;
          game.prepare('UPDATE players SET bag = ?, updated_at = datetime(\'now\') WHERE account_id = ?').run(JSON.stringify(bag), accountId);
          audit(admin, 'equip', row.username, { slotId: Number(d.slotId), equipped: entry.equipped, via: 'db' });
        }
      }
      const fresh = playerRow(accountId);
      return json(res, 200, { ok: true, player: playerDetail(fresh), bridge: alive, applied });
    }

    // FIX(2026-12-20 alan fixround3, w8a item29): player reports (game server writes the reports table in eko.db)
    if (m === 'GET' && p === '/admin/api/reports') {
      try { game.exec("CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY AUTOINCREMENT, player_id INTEGER NOT NULL, username TEXT NOT NULL DEFAULT '', target_player_id INTEGER NOT NULL DEFAULT 0, subject_id INTEGER NOT NULL DEFAULT 0, body TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL DEFAULT 0, handled INTEGER NOT NULL DEFAULT 0)"); } catch (e) {}
      const rows = game.prepare('SELECT id, player_id, username, target_player_id, subject_id, body, created_at, handled FROM reports ORDER BY id DESC LIMIT 200').all();
      const names = {};
      for (const r of rows) {
        if (r.target_player_id && !names[r.target_player_id]) {
          const a = game.prepare('SELECT username FROM accounts WHERE id = ?').get(r.target_player_id);
          names[r.target_player_id] = a ? a.username : '';
        }
      }
      return json(res, 200, { ok: true, reports: rows.map((r) => ({ id: r.id, playerId: r.player_id, username: r.username, targetPlayerId: r.target_player_id, targetName: names[r.target_player_id] || '', subjectId: r.subject_id, body: r.body, createdAt: r.created_at, handled: !!r.handled })) });
    }
    const rpm = p.match(/^\/admin\/api\/reports\/(\d+)\/handled$/);
    if (m === 'POST' && rpm) {
      game.prepare('UPDATE reports SET handled = 1 WHERE id = ?').run(Number(rpm[1]));
      audit(admin, 'report-handled', String(rpm[1]), {});
      return json(res, 200, { ok: true });
    }

    // ADMIN-CODES(2026-12-21): קודי מתנה אישיים — יצירה וביטול רק דרך גשר הניהול
    // (שרת המשחק הוא הכותב היחיד של issued_codes ושולח המייל היחיד; הפאנל רק קורא את הרשימה)
    if (m === 'GET' && p === '/admin/api/codes/templates') {
      const list = Array.isArray(CODE_TEMPLATES) ? CODE_TEMPLATES : [];
      return json(res, 200, { ok: true, templates: list.map((t) => ({ id: t.id, name: t.name || t.id, reward: codeRewardText(t), gold: Number(t.gold) || 0, credits: Number(t.credits) || 0, pioneerDays: Number(t.pioneerDays) || 0, itemId: Number(t.itemId) || 0, itemName: t.itemId ? ((BY_ID.get(Number(t.itemId)) || {}).name || '') : '', pioneersOnly: !!t.pioneersOnly })) });
    }

    if (m === 'GET' && p === '/admin/api/codes') {
      ensureCodesColumns();
      const q = String(url.searchParams.get('q') || '').trim();
      let rows = [];
      try {
        rows = q
          ? game.prepare('SELECT c.id, c.code_last4, c.template, c.format, c.source, c.created_at, c.expires_at, c.redeemed_at, c.revoked_at, a.username FROM issued_codes c LEFT JOIN accounts a ON a.id = c.account_id WHERE a.username LIKE ? ORDER BY c.id DESC LIMIT 200').all('%' + q + '%')
          : game.prepare('SELECT c.id, c.code_last4, c.template, c.format, c.source, c.created_at, c.expires_at, c.redeemed_at, c.revoked_at, a.username FROM issued_codes c LEFT JOIN accounts a ON a.id = c.account_id ORDER BY c.id DESC LIMIT 200').all();
      } catch (e) { rows = []; }
      const tplName = {};
      for (const t of (Array.isArray(CODE_TEMPLATES) ? CODE_TEMPLATES : [])) tplName[t.id] = t.name || t.id;
      const tnow = now();
      return json(res, 200, { ok: true, codes: rows.map((r) => ({
        id: r.id, username: r.username || '', template: r.template, templateName: tplName[r.template] || r.template,
        format: r.format, mask: (/^\d{4}$/.test(String(r.code_last4 || '')) ? '\u2022\u2022\u2022\u2022 \u2022\u2022\u2022 ' : '\u2022\u2022\u2022\u2022\u2022\u2022\u2022') + String(r.code_last4 || ''),
        createdAt: r.created_at, expiresAt: r.expires_at, redeemedAt: r.redeemed_at, revokedAt: r.revoked_at || 0, source: r.source,
        status: r.redeemed_at ? 'redeemed' : (r.revoked_at ? 'revoked' : (Number(r.expires_at) <= tnow ? 'expired' : 'pending'))
      })) });
    }

    if (m === 'POST' && p === '/admin/api/codes') {
      const d = JSON.parse(await readBody(req) || '{}');
      const tplId = String(d.template || '');
      const tpl = (Array.isArray(CODE_TEMPLATES) ? CODE_TEMPLATES : []).find((t) => t && t.id === tplId);
      if (!tpl) return json(res, 400, { ok: false, error: 'תבנית פרס לא ידועה' });
      const format = d.format === 'card12' ? 'card12' : 'panel11';
      if (!bridgeAlive()) return json(res, 503, { ok: false, error: 'גשר הניהול לא חי כרגע — יצירת קודים עוברת דרך שרת המשחק' });
      if (d.all) {
        const targets = game.prepare("SELECT id, username, email FROM accounts WHERE activated = 1 AND email IS NOT NULL AND email <> '' ORDER BY id").all();
        if (!targets.length) return json(res, 400, { ok: false, error: 'אין שחקנים מאומתים עם כתובת מייל' });
        const results = await runOpsBulk(targets.map((a) => ({ accountId: a.id, op: 'code-create', payload: { template: tplId, format, by: admin } })));
        const okCount = results.filter((r) => r.ok).length;
        audit(admin, 'code-create-all', tplId, { template: tplId, format, total: targets.length, created: okCount, via: 'bridge' });
        return json(res, 200, { ok: true, total: targets.length, created: okCount, failed: targets.length - okCount, results: targets.map((a, i) => ({ username: a.username, ok: results[i].ok })) });
      }
      const accountId = Number(d.accountId) || 0;
      const acc = accountId ? game.prepare('SELECT id, username, email, activated FROM accounts WHERE id = ?').get(accountId) : null;
      if (!acc) return json(res, 404, { ok: false, error: 'השחקן לא נמצא' });
      if (!acc.activated) return json(res, 400, { ok: false, error: 'החשבון עדיין לא אומת במייל' });
      if (!acc.email) return json(res, 400, { ok: false, error: 'לשחקן אין כתובת מייל' });
      const applied = await runOp(accountId, 'code-create', { template: tplId, format, by: admin });
      audit(admin, 'code-create', acc.username, { template: tplId, format, via: 'bridge', applied });
      if (!applied) return json(res, 502, { ok: false, error: 'היצירה לא הוחלה בשרת המשחק — נסו שוב' });
      return json(res, 200, { ok: true, username: acc.username, template: tplId });
    }

    const crm = p.match(/^\/admin\/api\/codes\/(\d+)\/revoke$/);
    if (m === 'POST' && crm) {
      ensureCodesColumns();
      const codeId = Number(crm[1]);
      let row = null;
      try { row = game.prepare('SELECT c.id, c.account_id, c.redeemed_at, c.revoked_at, a.username FROM issued_codes c LEFT JOIN accounts a ON a.id = c.account_id WHERE c.id = ?').get(codeId); } catch (e) {}
      if (!row) return json(res, 404, { ok: false, error: 'הקוד לא נמצא' });
      if (row.redeemed_at) return json(res, 400, { ok: false, error: 'הקוד כבר מומש — אי אפשר לבטל אותו' });
      if (row.revoked_at) return json(res, 400, { ok: false, error: 'הקוד כבר בוטל' });
      if (!bridgeAlive()) return json(res, 503, { ok: false, error: 'גשר הניהול לא חי כרגע — ביטול עובר דרך שרת המשחק' });
      const applied = await runOp(Number(row.account_id), 'code-revoke', { codeId });
      audit(admin, 'code-revoke', row.username || String(row.account_id), { codeId, via: 'bridge', applied });
      if (!applied) return json(res, 502, { ok: false, error: 'הביטול לא הוחל בשרת המשחק — נסו שוב' });
      return json(res, 200, { ok: true });
    }

    if (m === 'GET' && p === '/admin/api/audit') {
      const rows = adminDb.prepare('SELECT at, admin, action, target, details FROM audit ORDER BY id DESC LIMIT 50').all();
      return json(res, 200, { ok: true, audit: rows });
    }

    return json(res, 404, { ok: false, error: 'not found' });
  } catch (e) {
    console.error(e);
    return json(res, 500, { ok: false, error: 'שגיאת שרת' });
  }
});

server.listen(PORT, '0.0.0.0', () => console.log('ekoloko-admin listening on ' + PORT + ' (items: ' + PICKER.length + ')'));
