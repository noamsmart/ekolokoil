// server.mjs — שרת אקולוקו חדש ב-VPS
// שלב 1: הרשמה, התחברות, סשן, גרסת תוכן.
// שלב 2: עולם המשחק דרך WebSocket — חדרים (לפי מזהה SFS), תנועה, צ'אט, דלתות, מראה, מלאי, משימות, הדרכה.
import http from 'node:http';
import { execFile } from 'node:child_process'; // EMAIL-VERIFY(2026-12-21): run the house mailer
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { readFileSync, mkdirSync, existsSync, writeFileSync, unlinkSync, appendFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(ROOT, 'data');
const I18N_DIR = path.join(DATA, 'i18n');
const PORT = Number(process.env.PORT || 3005);
const RELEASE = process.env.EKO_RELEASE || 'f269c76d1a788e3d5820c6b5822ffbcf816aabe92eff33a5d40e2207da509ff3';
const COOKIE = 'eko_sid';
const SESSION_TTL = 30 * 24 * 3600;
const TICKET_TTL = 60;
const RESUME_TTL_MS = 175000;
const HOME_ROOM = '101';
const HOME_INTERNAL = '2';
const CHAT_MAX = 80;
const WALK_SPEED = 170;
const RUN_SPEED = 280;
const WORLD_MIN_X = -960;
const WORLD_MAX_X = 1920;
const STAGE_H = 600;
const VERSION_INFO = { channel: 'stable', versionId: 0, name: 'Local copy', release: RELEASE, build: null };
// EMAIL-VERIFY(2026-12-21): mail template dir + token TTL + landing-page fragments (module level: routes above the helper block use them)
const MAIL_TPL_DIR = path.join(ROOT, 'mail-templates');
const VERIFY_TTL = 86400; // 24 hours, like the client copy promises
const ENTER_GAME_BTN = '<a class="btn" href="https://ekolokoil.com/">כניסה למשחק</a>';
const RESEND_FORM = '<form class="rs" id="rsf"><input id="rse" type="email" required placeholder="כתובת המייל של החשבון"><br><button class="btn" type="submit">שלחו לי קישור חדש</button><div class="rsm" id="rsm"></div></form>' +
  '<script>document.getElementById("rsf").addEventListener("submit",async function(e){e.preventDefault();var em=document.getElementById("rse").value.trim(),m=document.getElementById("rsm");try{var r=await fetch("/nx/auth/activation/resend",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:em})});if(r.ok){m.textContent="מייל הכולל לינק לאישור נשלח לכתובת זו";}else if(r.status===429){m.textContent="יותר מדי בקשות. נסו שוב בעוד כמה דקות";}else{m.textContent="כתובת המייל אינה תקינה";}}catch(_){m.textContent="תקלה בשליחה, נסו שוב מאוחר יותר";}});</script>';
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/;
const STATUS_RE = /^(typing|gift|locker|store|quests|map|cards|settings|game|busy|pet|recycle|credits|paper|community|npc:[1-9][0-9]{0,5}|game:[1-9][0-9]{0,6})$/;
const PART_BY_TYPE = { 1: 'hair', 4: 'shirt', 6: 'pants', 7: 'shoes', 8: 'glasses', 9: 'earrings', 10: 'necklace', 11: 'ring', 12: 'hover', 13: 'hat', 14: 'skates', 16: 'makeup' };
// מיפוי סוג פריט -> אינדקס במשתני vars (המיפוי Re ב-MapPanel של הלקוח):
// 18=שיער 20=חולצה 21=מכנסיים 22=נעליים 23=טבעיות 24=שרשרת 25=משקפיים 26=טבעת
// 27=פריט רחף (ההילה מעל הראש) 28=כובע 33=סקייטבורד 34=איפור
const PART_VAR_INDEX = { 1: 18, 4: 20, 6: 21, 7: 22, 8: 25, 9: 23, 10: 24, 11: 26, 12: 27, 13: 28, 14: 33, 16: 34 };
// פריט ההילה שמוענק לסייר חדש (סוג 12, אורדינל 10106) — כמו בייצור
const RANGER_HALO_ITEM_ID = 1094;

mkdirSync(DATA, { recursive: true });
const loadJson = (f, fallback) => (existsSync(path.join(DATA, f)) ? JSON.parse(readFileSync(path.join(DATA, f), 'utf8')) : fallback);
const FLAGS = loadJson('flags.json', {});
const ITEMS = { 1: loadJson('items-1.json', []), 2: loadJson('items-2.json', []) };
const ROOMS = loadJson('rooms.json', {});
const ROOM_GRIDS_DATA = loadJson('room-grids.json', {});
const STATIC = loadJson('static.json', { 53: [], 243: [], 335: [] });
const QUESTS = loadJson('quests.json', []);
const QUEST_BY_TASK_ID = new Map();
const QUESTS_BY_GROUP_ID = new Map();
const QUESTS_BY_GAME_ID = new Map();
for (const quest of QUESTS) {
  const taskId = Math.trunc(Number(quest && quest.taskId) || 0);
  if (taskId) QUEST_BY_TASK_ID.set(taskId, quest);
  const groupId = Math.trunc(Number(quest && quest.groupId) || 0);
  if (groupId) {
    if (!QUESTS_BY_GROUP_ID.has(groupId)) QUESTS_BY_GROUP_ID.set(groupId, []);
    QUESTS_BY_GROUP_ID.get(groupId).push(quest);
  }
  const gameId = Math.trunc(Number(quest && quest.gameId) || 0);
  if (gameId) {
    if (!QUESTS_BY_GAME_ID.has(gameId)) QUESTS_BY_GAME_ID.set(gameId, []);
    QUESTS_BY_GAME_ID.get(gameId).push(quest);
  }
}
const QUEST_VIEW = new WeakMap();
const METHODS = loadJson('methods.json', {});
const ME_TEMPLATE = loadJson('me-template.json', { me: {}, params: {}, vars: {} });
const ITEMS_FULL = loadJson('items-full.json', []);
const ITEMS_INFO = loadJson('items-info.json', { items: [] });
const CATALOG = loadJson('catalog.json', { items: [] });
const PET_STATIC = loadJson('pet-static.json', null);
const CARD_CATALOG = loadJson('card-catalog.json', null);
const CREDITS_CATALOG = loadJson('credits-catalog.json', null);
const STORES = loadJson('stores.json', {});
const POTION_STORES = loadJson('potion-stores.json', {});
const ROOMS_PROD = loadJson('rooms-prod.json', {});
const PROFILE_CATALOG = loadJson('profile-catalog.json', null);
const GAME_CATALOG = loadJson('game-catalog.json', null);
const OO_GAMES = loadJson('oo-games.json', null);
const RECYCLE_CATALOG = loadJson('recycle-catalog.json', null);
const POTION_BAG = loadJson('potion-bag.json', null);
const HOUSE_NPCS = loadJson('house-npcs.json', { roomId: '0', npcs: [] });
const PROMO_CODES = loadJson('promo-codes.json', []);

// ---- EKOCODE(2026-12-21): קודי מתנה אישיים וחד־פעמיים. אין קודים משותפים ואין
// מחרוזות סטטיות: רק תבניות פרס מוגדרות ב־code-templates.json. כל קוד שנשלח
// נוצר טרי לשחקן אחד, נשמר ב־DB כ־hash בלבד (דפוס הטוקנים של הבית), כבול
// לחשבון שלו, וניתן למימוש פעם אחת בלבד — בפאנל המתנות במשחק או בכרטיס
// האקו־קוד במסך ההתחברות. CODE12(2026-12-21): כל הקודים הם 12 ספרות בלבד,
// ושני הנתיבים מקבלים כל קוד שהונפק. תוקף: 90 יום.
const CODE_TEMPLATES = loadJson('code-templates.json', []);
const CODE_TTL_DAYS = 90;
let _codesTableReady = false;
function ensureCodesTable() {
  if (_codesTableReady) return;
  db.exec("CREATE TABLE IF NOT EXISTS issued_codes (id INTEGER PRIMARY KEY AUTOINCREMENT, code_hash TEXT UNIQUE NOT NULL, code_last4 TEXT NOT NULL, account_id INTEGER NOT NULL, template TEXT NOT NULL, format TEXT NOT NULL, gold INTEGER NOT NULL DEFAULT 0, credits INTEGER NOT NULL DEFAULT 0, pioneer_days INTEGER NOT NULL DEFAULT 0, item_id INTEGER NOT NULL DEFAULT 0, item_days INTEGER NOT NULL DEFAULT 0, pioneers_only INTEGER NOT NULL DEFAULT 0, starts_at INTEGER, expires_at INTEGER NOT NULL, redeemed_at INTEGER, created_at INTEGER NOT NULL, source TEXT NOT NULL DEFAULT 'operator')");
  db.exec('CREATE INDEX IF NOT EXISTS idx_issued_codes_account ON issued_codes(account_id)');
  // ADMIN-CODES(2026-12-21): עמודת ביטול — קוד שמנהל ביטל בפאנל לפני שמומש
  try { const _cc = db.prepare('PRAGMA table_info(issued_codes)').all().map((r) => r.name); if (!_cc.includes('revoked_at')) db.exec('ALTER TABLE issued_codes ADD COLUMN revoked_at INTEGER'); } catch (e) {}
  _codesTableReady = true;
}
function codeTemplate(id) { return (Array.isArray(CODE_TEMPLATES) ? CODE_TEMPLATES : []).find((t) => t && t.id === id) || null; }
function genNumericCode() {
  // CODE11(2026-12-22): לפי הוראת נועם כל אקו־קוד הוא 11 ספרות בדיוק — זה
  // המקסימום שהאתר מקבל (הדוגמה שלו: 07632238605). מחליף את CODE12. מספרים
  // בלבד. מחרוזת מההתחלה ועד הסוף — אפס מוביל נשמר. דגימת דחייה (בייט < 250)
  // כדי שכל ספרה תהיה אחידה באמת מה־randomBytes הקריפטוגרפי.
  let s = '';
  while (s.length < 11) {
    const buf = randomBytes(24);
    for (let i = 0; i < buf.length && s.length < 11; i++) { if (buf[i] < 250) s += String(buf[i] % 10); }
  }
  return s;
}
function issueCode(accountId, templateId, format, source) {
  ensureCodesTable();
  const tpl = codeTemplate(templateId);
  if (!tpl) return null;
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = genNumericCode(); // CODE11: הפורמט נשמר כערוץ הנפקה בלבד
    const hash = createHash('sha256').update(code).digest('hex');
    try {
      const info = db.prepare('INSERT INTO issued_codes (code_hash, code_last4, account_id, template, format, gold, credits, pioneer_days, item_id, item_days, pioneers_only, starts_at, expires_at, redeemed_at, created_at, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, ?, ?)')
        .run(hash, code.slice(-4), accountId, templateId, format, Math.max(0, Math.trunc(Number(tpl.gold) || 0)), Math.max(0, Math.trunc(Number(tpl.credits) || 0)), Math.max(0, Math.trunc(Number(tpl.pioneerDays) || 0)), Math.max(0, Math.trunc(Number(tpl.itemId) || 0)), Math.max(0, Math.trunc(Number(tpl.itemDays) || 0)), tpl.pioneersOnly ? 1 : 0, now() + CODE_TTL_DAYS * 86400, now(), source || 'operator');
      return { code, id: Number(info.lastInsertRowid), template: tpl };
    } catch (e) { /* hash collision: regenerate */ }
  }
  return null;
}
function codeRewardText(tpl) {
  const parts = [];
  if (tpl.itemId) { const meta = itemMeta(Number(tpl.itemId)); if (meta && meta.name) parts.push(meta.name); }
  if (tpl.gold) parts.push(Number(tpl.gold).toLocaleString('he-IL') + ' קוקואים');
  if (tpl.credits) parts.push(Number(tpl.credits).toLocaleString('he-IL') + ' אקו־קויינז');
  if (tpl.pioneerDays) parts.push(Number(tpl.pioneerDays) + ' ימי חלוץ');
  return parts.join(' ו־') || 'הפתעה';
}
function sendCodeMail(acc, code, tpl, format) {
  try {
    const shown = /^\d{11}$/.test(code) ? String(code).replace(/(\d{4})(?=\d)/g, '$1 ') : code; // CODE11: קיבוץ לפי התוכן — 11 ספרות בקבוצות 4-4-3
    const fill = (s) => s.split('{{שם_השחקן}}').join(acc.username).split('{{הקוד}}').join(shown).split('{{הפרס}}').join(codeRewardText(tpl)).split('{{תוקף_ימים}}').join(String(CODE_TTL_DAYS));
    const text = fill(readFileSync(path.join(MAIL_TPL_DIR, 'code-email.txt'), 'utf8'));
    const dir = path.join(DATA, 'mail-tmp');
    mkdirSync(dir, { recursive: true });
    const doSend = (html, heroPath) => {
      const base = path.join(dir, 'code-' + acc.id + '-' + randomBytes(6).toString('hex'));
      writeFileSync(base + '.html', html);
      writeFileSync(base + '.txt', text);
      const margs = [path.join(ROOT, 'mailer.mjs'), '--to', acc.email, '--subject', 'קיבלתם אקו־קוד מאקולוקו!', '--text-file', base + '.txt', '--html', base + '.html'];
      if (heroPath) margs.push('--inline', heroPath, '--cid', 'ekohero');
      execFile(process.execPath, margs, { timeout: 45000 }, (err) => {
        try { unlinkSync(base + '.html'); } catch (e) {}
        try { unlinkSync(base + '.txt'); } catch (e) {}
        if (heroPath) { try { unlinkSync(heroPath); } catch (e) {} }
        if (err) console.error('code mail FAILED for ' + acc.username + ': ' + err.message);
        else console.log('code mail sent for ' + acc.username + ' (template ' + tpl.id + (heroPath ? ', hero' : '') + ')');
      });
    };
    // HERO(2026-12-21): one flat rendered hero image (name+code baked in
    // the game's lettering, CID-attached). Any failure -> legacy template.
    import('./mail-hero.mjs').then(async (mh) => {
      let heroPath = null;
      try {
        const p = path.join(dir, 'hero-' + acc.id + '-' + randomBytes(6).toString('hex') + '.jpg');
        if (await mh.renderHero('code', { name: acc.username, code: shown }, p)) heroPath = p;
      } catch (e) { heroPath = null; }
      if (heroPath) {
        try { doSend(mh.fillCodeHeroHtml({ username: acc.username, shown, reward: codeRewardText(tpl), ttlDays: CODE_TTL_DAYS }), heroPath); return; } catch (e) {}
      }
      doSend(fill(readFileSync(path.join(MAIL_TPL_DIR, 'code-email.html'), 'utf8')), null);
    }).catch(() => {
      try { doSend(fill(readFileSync(path.join(MAIL_TPL_DIR, 'code-email.html'), 'utf8')), null); }
      catch (e) { console.error('code mail FAILED for ' + acc.username + ': ' + (e && e.message)); }
    });
  } catch (e) { console.error('code mail FAILED for ' + acc.username + ': ' + (e && e.message)); }
}
function claimIssuedCode(rowId) {
  const info = db.prepare('UPDATE issued_codes SET redeemed_at = ? WHERE id = ? AND redeemed_at IS NULL').run(now(), rowId);
  return Number(info.changes) > 0;
}

const COMMUNITY_STATE = loadJson('community-state.json', { event: null });
const CAMPAIGN_STATE = loadJson('campaign-state.json', { campaign: null });
let RECYCLE_CROP_IDS = null;
const QA_SCENARIOS = loadJson('qa-scenarios.json', {});
// מפתח תשובות לחידונים (quizId -> מערך של אינדקס התשובה הנכונה לכל שאלה)
const QUIZ_ANSWERS = loadJson('quiz-answers.json', {});
const TUTORIAL_HELPER = loadJson('tutorial-helper.json', null);
const QUEST_ARTWORK = loadJson('quest-artwork.json', {});
const NPC_GAMES = loadJson('npc-games.json', {});


// ---- אירועי טלפורט אקראיים (revent): יעד, מעבר חדר וטיימר חזרה ----------------
const REVENT_FILE = loadJson('revent-list.json', {});
const REVENT_BASE = METHODS['revent.list'] || {};
const REVENT_PEAKS_ROOMS = (() => {
  const src = (Array.isArray(REVENT_FILE.peaksRooms) && REVENT_FILE.peaksRooms.length) ? REVENT_FILE.peaksRooms : (REVENT_BASE.peaksRooms || []);
  return (Array.isArray(src) ? src : []).map((x) => String(x)).filter((x) => /^[0-9]{1,10}$/.test(x));
})();
const REVENT_EVENTS = (() => {
  const src = (Array.isArray(REVENT_FILE.events) && REVENT_FILE.events.length) ? REVENT_FILE.events : (REVENT_BASE.events || []);
  return (Array.isArray(src) ? src : []).map((e) => ({
    id: Math.trunc(Number(e && e.id) || 0),
    instanceId: Math.trunc(Number(e && e.instanceId) || 0),
    type: Math.trunc(Number(e && e.type) || 0),
    seconds: Math.max(1, Math.trunc(Number(e && e.seconds) || 600)),
    startsAfter: Math.max(0, Math.trunc(Number(e && e.startsAfter) || 0)),
    roomA: Math.trunc(Number(e && e.roomA) || 0),
    allowReject: !!(e && e.allowReject),
  }));
})();
const REVENT_TRIPS = new Map(); // playerId -> { id, instanceId, roomA, seconds, roomId, returnRoom, expiresAt, timer }
const REVENT_DEFAULT_SECONDS = 600;

function reventValidRoom(roomId) {
  const rid = String(roomId == null ? '' : roomId);
  if (!/^[0-9]{1,10}$/.test(rid)) return null;
  return roomDef(rid) ? rid : null;
}
function reventFindEvent(instanceId) {
  const id = Math.trunc(Number(instanceId) || 0);
  return REVENT_EVENTS.find((e) => e.instanceId === id && e.type === 0) || null;
}
function reventCurrentTrip(p) { return p ? REVENT_TRIPS.get(p.playerId) || null : null; }
function reventTripRemaining(trip) { return Math.max(1, Math.ceil((trip.expiresAt - Date.now()) / 1000)); }
function reventClearTimer(trip) {
  if (trip && trip.timer) { clearTimeout(trip.timer); trip.timer = null; }
}
function reventPickDestination(ev, p) {
  const preferred = ev ? String(ev.roomA || '') : '';
  if (preferred && reventValidRoom(preferred)) return preferred;
  const current = p && p.roomId ? String(p.roomId) : '';
  const choices = REVENT_PEAKS_ROOMS.filter((r) => r !== current && reventValidRoom(r));
  if (choices.length) return choices[Math.floor(Math.random() * choices.length)];
  for (const r of REVENT_PEAKS_ROOMS) if (reventValidRoom(r)) return r;
  return null;
}
function reventApplyRoomMove(p, roomId, reason = 'teleport') {
  const from = p.roomId ? String(p.roomId) : null;
  const target = String(roomId);
  // FIX(2026-12-20 alan fixround1, item33): revent moves enforce the same
  // pioneer/item gates as every other room-entry path; a blocked move lands
  // in the gate's fallback room instead of the gated room.
  if (pioneerBlocked(p, target) || gateCheck(p, target, from)) {
    const gate = gateForRoom(target);
    let back = gate && gate.back ? String(gate.back) : HOME_ROOM;
    if (!roomDef(back) || back === target) back = HOME_ROOM;
    if (back !== target) {
      if (from) leaveRoom(p, reason, back);
      enterRoom(p, back);
      const frame = { t: 'ev.player.joined', d: playerView(p), how: reason };
      if (from) frame.from = from;
      broadcastVisible(back, p, frame);
      broadcastPet(p);
      recycleNotifyRoom(back, p);
      persist(p);
      return { from, snapshot: snapshot(back, p) };
    }
    return { from, snapshot: snapshot(target, p) };
  }
  if (from === target) return { from, snapshot: snapshot(target, p) };
  if (from) leaveRoom(p, reason, target);
  enterRoom(p, target);
  const frame = { t: 'ev.player.joined', d: playerView(p), how: reason };
  if (from) frame.from = from;
  broadcastVisible(target, p, frame);
  broadcastPet(p);
  recycleNotifyRoom(target, p);
  persist(p);
  return { from, snapshot: snapshot(target, p) };
}
function reventStartTimer(p, trip) {
  trip.expiresAt = Date.now() + trip.seconds * 1000;
  trip.timer = setTimeout(() => {
    if (REVENT_TRIPS.get(p.playerId) !== trip) return;
    reventClearTimer(trip);
    REVENT_TRIPS.delete(p.playerId);
    const back = reventValidRoom(trip.returnRoom) || reventValidRoom(HOME_ROOM);
    if (!back) return;
    if (!p.conn) { p.lastRoomId = back; return; }
    const moved = reventApplyRoomMove(p, back, 'teleport');
    sendFrame(p.conn, { t: 'ev.room.moved', d: { room: moved.snapshot, reason: 'teleport' } });
  }, trip.seconds * 1000);
  if (trip.timer && typeof trip.timer.unref === 'function') trip.timer.unref();
}
function reventCancelTrip(p, moveBack) {
  const trip = reventCurrentTrip(p);
  if (!trip) return false;
  reventClearTimer(trip);
  REVENT_TRIPS.delete(p.playerId);
  if (moveBack && p.conn) {
    const back = reventValidRoom(trip.returnRoom) || reventValidRoom(HOME_ROOM);
    if (back) {
      const moved = reventApplyRoomMove(p, back, 'teleport');
      sendFrame(p.conn, { t: 'ev.room.moved', d: { room: moved.snapshot, reason: 'teleport' } });
    }
  }
  return true;
}


// ---- W7 (2026-12-20 alan fixround2): פסגות הערפל — מתזמן revent, גייטינג, רוטציית חדרי אירוע, עונתיות האלווין ----
const REVENT_ZONE5_ROOMS = ['501', '502', '503', '504'];
const REVENT_ZONE7_ROOMS = ['151', '159', '160', '161'];
function peaksZoneOf(roomId) {
  const rid = String(roomId == null ? '' : roomId);
  if (REVENT_ZONE5_ROOMS.includes(rid)) return 'peaks';
  if (REVENT_ZONE7_ROOMS.includes(rid)) return 'kumzitz';
  return null;
}
function reventZoneOfEvent(ev) { return ev ? (peaksZoneOf(ev.roomA) || 'open') : 'open'; }
// כניסה לחדרי פסגות: אזור 7 (קומזיץ) רק בתוך משלחת revent פעילה.
// 2026-12-21 (הוראת נועם): אזור 5 (פסגות הערפל) פתוח קבוע לכניסה ברגל —
// הכניסה היא הדלת בחדר 101 (דלת 10128 אל חדר 503), בלי משלחת ובלי שעון.
function peaksEntryAllowed(p, roomId) {
  const zone = peaksZoneOf(roomId);
  if (!zone) return true;
  if (zone === 'peaks') return true;
  const trip = p ? reventCurrentTrip(p) : null;
  return !!(trip && trip.zone === zone);
}
const REVENT_STATE = (() => {
  const s = loadJson('revent-state.json', {});
  const o = (s && typeof s === 'object') ? s : {};
  return {
    seq: Math.max(0, Math.trunc(Number(o.seq) || 0)),
    nextPeaksAnnounceAt: Math.trunc(Number(o.nextPeaksAnnounceAt) || 0),
    nextKumzitzAnnounceAt: Math.trunc(Number(o.nextKumzitzAnnounceAt) || 0),
    peaksWindow: { opensAt: Math.trunc(Number(o.peaksWindow && o.peaksWindow.opensAt) || 0), closesAt: Math.trunc(Number(o.peaksWindow && o.peaksWindow.closesAt) || 0) },
    kumzitzWindow: { opensAt: Math.trunc(Number(o.kumzitzWindow && o.kumzitzWindow.opensAt) || 0), closesAt: Math.trunc(Number(o.kumzitzWindow && o.kumzitzWindow.closesAt) || 0) },
  };
})();
function reventSaveState() { try { writeFileSync(path.join(DATA, 'revent-state.json'), JSON.stringify(REVENT_STATE)); } catch (e) {} }
// פסגות: הכרזה כל 30 דקות, אזהרה 120 שניות, חלון נסיעה 600 שניות, שהייה לפי הגדרת האירוע (600).
// קומזיץ: הכרזה 20:55 שעון ישראל, פתיחה 21:00 (300 שניות), חלון נסיעה 1200 שניות, חלוצים/פרמיום בלבד.
const REVENT_PEAKS_CYCLE_MS = 30 * 60 * 1000;
// 2026-12-21 (הוראת נועם): מתזמן הפסגות מושבת — אין יותר הכרזות וחלונות שיגור
// תקופתיים לאזור 5; הכניסה לפסגות היא דלת קבועה בחדר 101. הקומזיץ (אזור 7)
// ממשיך כרגיל. להחזרת המתזמן: REVENT_PEAKS_SCHEDULER_ENABLED = true
const REVENT_PEAKS_SCHEDULER_ENABLED = false;
const REVENT_PEAKS_ANNOUNCE_SEC = 120;
const REVENT_PEAKS_WINDOW_SEC = 600;
const REVENT_KUMZITZ_ANNOUNCE_SEC = 300;
const REVENT_KUMZITZ_WINDOW_SEC = 1200;
function reventIsraelOffsetMs(ms) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms));
  const m = {};
  for (const x of parts) m[x.type] = x.value;
  const asUTC = Date.UTC(+m.year, +m.month - 1, +m.day, (+m.hour === 24 ? 0 : +m.hour), +m.minute, +m.second);
  return asUTC - Math.floor(ms / 1000) * 1000;
}
function reventNextKumzitzAnnounce(fromMs) {
  const off = reventIsraelOffsetMs(fromMs);
  const il = new Date(fromMs + off);
  let target = Date.UTC(il.getUTCFullYear(), il.getUTCMonth(), il.getUTCDate(), 20, 55, 0) - off;
  if (target <= fromMs) target += 24 * 3600 * 1000;
  return target;
}
function reventWindowFor(zone) { return zone === 'kumzitz' ? REVENT_STATE.kumzitzWindow : REVENT_STATE.peaksWindow; }
function reventWindowOpen(zone) {
  if (zone !== 'peaks' && zone !== 'kumzitz') return true;
  const w = reventWindowFor(zone);
  const n = Date.now();
  return !!(w.opensAt && n >= w.opensAt && n <= w.closesAt);
}
function reventPublicEvent(ev) {
  const zone = reventZoneOfEvent(ev);
  const out = { ...ev };
  if (zone === 'peaks' || zone === 'kumzitz') {
    const w = reventWindowFor(zone);
    if (w.opensAt) out.startsAfter = Math.max(0, Math.ceil((w.opensAt - Date.now()) / 1000));
  }
  return out;
}
function reventEventById(id) { return REVENT_EVENTS.find((e) => e.id === id) || null; }
function reventAnnounce(ev, zone) {
  if (!ev) return;
  for (const pl of players.values()) {
    if (!pl || !pl.conn) continue;
    if (zone === 'kumzitz' && !hasPremiumAccess(pl)) continue;
    try { sendFrame(pl.conn, { t: 'ev.revent.schedule', d: { events: [reventPublicEvent(ev)] } }); } catch (e) {}
  }
  console.log('[revent] announced zone=' + zone + ' instanceId=' + ev.instanceId + ' opensAt=' + new Date(reventWindowFor(zone).opensAt).toISOString());
}
function reventSchedulerTick() {
  const nowMs = Date.now();
  if (REVENT_PEAKS_SCHEDULER_ENABLED) {
    if (!REVENT_STATE.nextPeaksAnnounceAt) { REVENT_STATE.nextPeaksAnnounceAt = nowMs + 60000; reventSaveState(); }
    if (nowMs >= REVENT_STATE.nextPeaksAnnounceAt) {
      REVENT_STATE.peaksWindow = { opensAt: nowMs + REVENT_PEAKS_ANNOUNCE_SEC * 1000, closesAt: nowMs + (REVENT_PEAKS_ANNOUNCE_SEC + REVENT_PEAKS_WINDOW_SEC) * 1000 };
      REVENT_STATE.nextPeaksAnnounceAt = nowMs + REVENT_PEAKS_CYCLE_MS;
      reventSaveState();
      reventAnnounce(reventEventById(1), 'peaks');
    }
  }
  if (!REVENT_STATE.nextKumzitzAnnounceAt || REVENT_STATE.nextKumzitzAnnounceAt < nowMs - 3600000) { REVENT_STATE.nextKumzitzAnnounceAt = reventNextKumzitzAnnounce(nowMs); reventSaveState(); }
  if (nowMs >= REVENT_STATE.nextKumzitzAnnounceAt) {
    REVENT_STATE.kumzitzWindow = { opensAt: nowMs + REVENT_KUMZITZ_ANNOUNCE_SEC * 1000, closesAt: nowMs + (REVENT_KUMZITZ_ANNOUNCE_SEC + REVENT_KUMZITZ_WINDOW_SEC) * 1000 };
    REVENT_STATE.nextKumzitzAnnounceAt = reventNextKumzitzAnnounce(nowMs + 1000);
    reventSaveState();
    reventAnnounce(reventEventById(2), 'kumzitz');
  }
}
const REVENT_TICK = setInterval(reventSchedulerTick, 5000);
if (REVENT_TICK && typeof REVENT_TICK.unref === 'function') REVENT_TICK.unref();
// רוטציה שבועית לחדרי אירוע 1011-1016: בכל שבוע ISO פתוח בדיוק אחד (דטרמיניסטי)
const EVENT_ROTATION_ROOMS = ['1011', '1012', '1013', '1014', '1015', '1016'];
const HALLOWEEN_ROOMS = ['220', '221', '224', '225', '230'];
function isoWeekInfo(d) {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - dayNum + 3);
  const year = date.getUTCFullYear();
  const firstThursday = new Date(Date.UTC(year, 0, 4));
  const fday = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - fday + 3);
  const week = 1 + Math.round((date - firstThursday) / (7 * 24 * 3600 * 1000));
  return { week, year };
}
function eventRotationOpenRoom() {
  const wi = isoWeekInfo(new Date());
  return EVENT_ROTATION_ROOMS[Math.abs(wi.year * 53 + wi.week) % EVENT_ROTATION_ROOMS.length];
}
function israelMonthNow() { return Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', month: 'numeric' }).format(new Date())); }
function roomDynamicInactive(roomId) {
  const rid = String(roomId == null ? '' : roomId);
  if (EVENT_ROTATION_ROOMS.includes(rid)) return rid !== eventRotationOpenRoom();
  if (HALLOWEEN_ROOMS.includes(rid)) return israelMonthNow() !== 10;
  return false;
}

// ---- קטלוג הבית (נלכד מהייצור) - משמש לקניית בית, רכיבים ושתילות
const HOUSE_STATIC = (METHODS['house.static'] || {});
const HOUSE_TYPES = Array.isArray(HOUSE_STATIC.houseTypes) ? HOUSE_STATIC.houseTypes : [];
const HOUSE_ITEMS = new Map();
for (const it of (HOUSE_STATIC.items || [])) HOUSE_ITEMS.set(Number(it.id), it);
const HOUSE_PLANTS = new Map();
for (const pl of (HOUSE_STATIC.plants || [])) HOUSE_PLANTS.set(Number(pl.id), pl);
const HOUSE_ELECTRIC = Array.isArray(HOUSE_STATIC.electricLevels) ? HOUSE_STATIC.electricLevels : [];
const HOUSE_GARDEN = Array.isArray(HOUSE_STATIC.gardenLevels) ? HOUSE_STATIC.gardenLevels : [];
const HOUSE_MAX_GARDEN_TILES = Math.trunc(Number(HOUSE_STATIC.maxGardenTiles) || 25);
// מיפוי שדות הבית לפי שדה location של הפריט: 1=התקלות 2=הדפוס 3=הרצפה 4=צבע קיר 5=חלון 6=גג
// מיפוי מיקום רכיב בית (location) לשדה במצב הבית — לפי מיפוי הלקוח (cr):
// 6->roof 1->wallColor 2->wallpaper 4->walls 5->window 3->floor
const HOUSE_ATTR_FIELD = { 6: 'roof', 1: 'wallColor', 2: 'wallpaper', 4: 'walls', 5: 'window', 3: 'floor' };
// מאפייני ברירת המחדל של בית חדש בדיוק כמו בייצור: גג, צבע קיר, טפט, קירות, חלון, רצפה
const HOUSE_DEFAULT_ATTRS = { roof: 43, wallColor: 52, wallpaper: 61, walls: 58, window: 55, floor: 32 };
const HOUSE_GARDENER_LEVELS = Array.isArray(HOUSE_STATIC.gardenerLevels) ? HOUSE_STATIC.gardenerLevels : [];
const PET_CLEAN_GAME_ID = 9;      // ShowerGame - משחק הניקוי של החיה

// ---- עולם המשחק: חלוץ התחלה, כרטיסי משחק, חיות, בתים ומסחר
const STARTER_GOLD = 8000;        // זהב למשתמש חדש
const STARTER_CREDITS = 100;      // קרדיטים למשתמש חדש
const LEVEL_TARGET = 1000;        // ניקוד ניסיון לרמה הבאה
const STORAGE_CAPACITY = 60;      // משבצות במחסנית הבית
const MAX_BAG = 300;              // מקסימום פריטים בתיק
const GAME_GOLD_DIV = 2;          // כמה ניקוד שווה זהב
const GAME_XP_MUL = 2;            // כמה ניקוד שווה ניסיון
const MAX_ROUNDS = 500;           // סבבי משחקים שנשמרים בזיכרון

// ---- item index: ordinal -> { id, type, ordinal, name, level, gender, inv, tradable }
const ITEMS_BY_ORD = new Map();
for (const it of ITEMS_FULL) {
  if (it && Number.isFinite(Number(it.ordinal))) ITEMS_BY_ORD.set(Number(it.ordinal), { id: Number(it.id) || Number(it.ordinal), type: Number(it.type), ordinal: Number(it.ordinal), name: String(it.name || ''), level: Number(it.level) || 1, gender: Number(it.gender) || 0, inv: Number(it.inv) || 0, tradable: !!it.tradable });
}
for (const it of CATALOG.items || []) {
  const o = Number(it.ordinal);
  if (Number.isFinite(o) && !ITEMS_BY_ORD.has(o)) ITEMS_BY_ORD.set(o, { id: Number(it.id) || o, type: Number(it.type), ordinal: o, name: String(it.name || ''), level: Number(it.level) || 1, gender: Number(it.gender) || 0, inv: Number(it.inv) || 0, tradable: !!it.tradable });
}

// ---- אינדקס פריטים לפי (סוג + אורדינל).
// אותו אורדינל קיים לכמה סוגי חלקים (10515 הוא גם מכנסיים וגם משקפיים, 10309 גם נעליים
// וגם חולצה), ולכן אורדינל לבדו אינו מזהה פריט. החנויות קודמות כי שם מזהי הפריטים
// האמיתיים שהלקוח מכיר (למשל 220 למכנסי היפי, 549 לנעלי ספורט).
const PART_TYPE = { hair: 1, shirt: 4, pants: 6, shoes: 7 };
// השיער אינו פריט בתיק — הוא נשאר על הראש ונשמר במראה בלבד
const STARTER_PARTS = ['shirt', 'pants', 'shoes'];
const OUTFIT_PARTS = ['hair', 'shirt', 'pants', 'shoes'];
const ITEMS_BY_TYPE_ORD = new Map();
function indexItem(it) {
  if (!it) return;
  const type = Number(it.type);
  const ord = Number(it.ordinal);
  const id = Number(it.itemId != null ? it.itemId : it.id);
  if (!Number.isFinite(type) || !Number.isFinite(ord) || !Number.isFinite(id)) return;
  const key = type + ':' + ord;
  if (ITEMS_BY_TYPE_ORD.has(key)) return;
  ITEMS_BY_TYPE_ORD.set(key, {
    id, type, ordinal: ord,
    name: String(it.name || ''),
    level: Number(it.level) || 1,
    gender: Number(it.gender) || 0,
    inv: Number(it.inventoryType != null ? it.inventoryType : it.inv) || 0,
    tradable: !!(it.tradeble != null ? it.tradeble : it.tradable)
  });
}
// המקור הקנוני הוא items-info (קטלוג הייצור: מזהי פריטים ושמות אמיתיים).
// שאר המקורות משלימים רק מה שחסר — אחרת מזהים מתנגשים (למשל id 3 "טבעת" מול "גוון עור").
for (const it of (ITEMS_INFO.items || [])) indexItem(it);
for (const s of Object.values(STORES)) for (const it of (s.items || [])) indexItem(it);
for (const it of (CATALOG.items || [])) indexItem(it);
for (const it of ITEMS_FULL) indexItem(it);

// הפריט שנבחר בהרשמה לפי החלק שלו (שיער/חולצה/מכנסיים/נעליים)
function starterItem(part, ord) {
  const type = PART_TYPE[part];
  if (!type || !(Number(ord) > 0)) return null;
  return ITEMS_BY_TYPE_ORD.get(type + ':' + Number(ord)) || null;
}

// בונה מחדש את פריטי ההרשמה בתיק: מסיר פריטים שנוספו בטעות עם אותו אורדינל
// ומוסיף את הפריט הנכון לכל חלק, כולל השיער (הלקוח מצייר את הדמות מהתיק).
function rebuildStarterBag(p, acc) {
  const regKeys = new Set();
  for (const f of OUTFIT_PARTS) { const o = Number(acc[f]); const t = PART_TYPE[f]; if (t && o > 0) regKeys.add(t + ':' + o); }
  const kept = (p.bag || []).filter((b) => !regKeys.has(Number(b.itemType) + ':' + Number(b.ordinal)));
  for (const b of kept) b.slotId = 0;
  for (const f of STARTER_PARTS) {
    const meta = starterItem(f, acc[f]);
    if (!meta) continue;
    kept.push({
      slotId: 0, itemId: meta.id, itemType: meta.type, ordinal: meta.ordinal,
      inventoryType: meta.inv || 0, equipped: true, daysLeft: 0
    });
  }
  p.bag = kept;
  for (const b of p.bag) b.slotId = allocSlot(p, b.inventoryType) || 1;
  p.nextSlot = (p.bag || []).filter((b) => Number(b.inventoryType) !== 1).reduce((m, b) => Math.max(m, Number(b.slotId) || 0), 0) + 1;
  // המראה מתאפס ממה שנבחר בהרשמה: מראה ישן נבנה מתיק שגוי והחליף חלקים בין סוגים
  const outfit = { skin: Number(p.outfit && p.outfit.skin) || 1, eyes: Number(p.outfit && p.outfit.eyes) || 1 };
  for (const f of OUTFIT_PARTS) {
    const ord = Number(acc[f]);
    if (ord > 0) outfit[f] = ord;
  }
  // חלקים שכבר לבושים (ההילה, טבעת, כובע, משקפיים) נשמרים על המראה
  for (const b of (p.bag || [])) {
    if (!b.equipped) continue;
    const part = PART_BY_TYPE[b.itemType];
    if (part) outfit[part] = b.ordinal;
  }
  p.outfit = outfit;
  p.dirty = true;
}

// ---- מטא־דאטה של פריטים לפי מזהה (שם, רמה, מגדר, מחיר).
// items-info הוא המקור הקנוני (כל 2,608 הפריטים של המשחק); חנויות/קטלוג/items-full
// משלימים רק מה שחסר. קודם זה נבנה מחנויות ו-items-full, ומזהים מתנגשים החזירו פריט אחר.
const ITEM_META = new Map();
function addItemMeta(it) {
  if (!it) return;
  const id = Number(it.itemId != null ? it.itemId : it.id);
  if (!Number.isFinite(id) || id <= 0) return;
  const meta = {
    name: String(it.name || ''), type: Number(it.type) || 0, ordinal: Number(it.ordinal) || 0,
    level: Number(it.level) || 1, gender: Number(it.gender) || 0,
    inv: Number(it.inventoryType != null ? it.inventoryType : it.inv) || 0,
    tradable: Number(it.tradeble) === 1 || !!it.tradable,
    tradeble: it.tradeble != null ? Number(it.tradeble) : (it.tradable ? 1 : 0),
    price: Number(it.price) || 0, sellPrice: Number(it.sellPrice) || 0,
    leadership: Number(it.leadership) || 0, premium: Number(it.premium) ? 1 : 0,
    pioneer: Number(it.pioneer) || 0, seniority: Number(it.seniority) || 1,
    minDays: Number(it.minDays) || 0,
    sellable: it.sellable == null ? null : (Number(it.sellable) ? 1 : 0),
    coins: Number(it.coins) || 0,
    noLimits: !!it.noLimits
  };
  const cur = ITEM_META.get(id);
  if (!cur) { ITEM_META.set(id, meta); return; }
  // חבילות אקו-קויינז קיימות ב-items-info בלי שדה coins — משלימים מהחנות
  if (!cur.coins && meta.coins) { cur.coins = meta.coins; cur.inv = meta.inv || cur.inv; }
  if (!cur.price && meta.price) cur.price = meta.price;
  if (!cur.sellPrice && meta.sellPrice) cur.sellPrice = meta.sellPrice;
  if (!cur.tradeble && meta.tradeble) cur.tradeble = meta.tradeble;
}
for (const it of (ITEMS_INFO.items || [])) addItemMeta(it);
for (const s of Object.values(STORES)) for (const it of (s.items || [])) addItemMeta(it);
for (const it of (CATALOG.items || [])) addItemMeta(it);
for (const it of ITEMS_FULL) addItemMeta(it);
const itemMeta = (itemId) => ITEM_META.get(Number(itemId)) || null;

// ---- פריטי הרשמה: השחקן בחר אותם בעצמו, ולכן הם חייבים להיות לבישים מהרגע הראשון.
// בלי זה הלקוח מסמן אותם כ-disabled (רמה/ותק/פרימיום) ולחיצה בתיק לא עושה כלום.
let STARTER_KEYS = null;
function starterKeys() {
  if (STARTER_KEYS) return STARTER_KEYS;
  const keys = new Set();
  for (const g of [1, 2]) {
    for (const row of (ITEMS[g] || [])) {
      try {
        const o = typeof row === 'string' ? JSON.parse(row) : row;
        const type = Number(o[2]);
        const ord = Number(o[6] != null ? o[6] : o[0]);
        if (type > 0 && ord > 0) keys.add(type + ':' + ord);
      } catch (e) { /* רשומה לא תקינה — מדלגים */ }
    }
  }
  // גם מה שנבחר בפועל בהרשמה של חשבונות קיימים (רשימות הרשמה השתנו בעבר)
  try {
    for (const r of db.prepare('SELECT hair, shirt, pants, shoes FROM accounts').all()) {
      for (const part of OUTFIT_PARTS) {
        const t = PART_TYPE[part];
        const ord = Number(r[part]);
        if (t && ord > 0) keys.add(t + ':' + ord);
      }
    }
  } catch (e) { /* DB לא זמין — נשארים עם רשימות ההרשמה */ }
  STARTER_KEYS = keys;
  return keys;
}
const isStarterItem = (type, ordinal) => starterKeys().has(Number(type) + ':' + Number(ordinal));

// שורת מידע מלאה כמו שהלקוח מצפה מ-eco.items.info
function itemInfoRow(id, meta) {
  const starter = isStarterItem(meta.type, meta.ordinal);
  return {
    itemId: Number(id), name: String(meta.name || ''), type: Number(meta.type) || 0, ordinal: Number(meta.ordinal) || 0,
    inventoryType: Number(meta.inv) || 0,
    level: starter ? 1 : (Number(meta.level) || 1),
    leadership: starter ? 0 : (Number(meta.leadership) || 0),
    gender: starter ? 0 : (Number(meta.gender) || 0),
    price: Math.max(0, Math.trunc(Number(meta.price) || 0)),
    sellPrice: Math.max(0, Math.trunc(Number(meta.sellPrice) || 0)),
    tradeble: meta.tradeble != null ? meta.tradeble : (meta.tradable ? 1 : 0),
    premium: starter ? 0 : (Number(meta.premium) ? 1 : 0),
    days: 0,
    pioneer: starter ? 0 : (Number(meta.pioneer) || 0),
    seniority: starter ? 1 : (Number(meta.seniority) || 1),
    count: 0,
    minDays: starter ? 0 : (Number(meta.minDays) || 0),
    sellable: meta.sellable == null ? 1 : (Number(meta.sellable) ? 1 : 0)
  };
}

// מחיר מכירה לפי אורדינל — חנויות והקטלוג המלא משתמשים במזהי פריטים שונים לאותו אורדינל
const STORE_BY_ORDINAL = new Map();
for (const s of Object.values(STORES)) {
  for (const it of s.items || []) {
    const o = Number(it.ordinal);
    if (Number.isFinite(o) && !STORE_BY_ORDINAL.has(o)) STORE_BY_ORDINAL.set(o, it);
  }
}
// חבילות אקו-קויינז (3002/3003/3004) — מטבעות, לא פריטים לבוש.
// הלקוח מציג את יתרת הקרדיטים כ"אקו-קויינז" (credits_store_..._not_enough_credits).
function ecoCoinAmount(meta) {
  return meta ? Math.max(0, Math.trunc(Number(meta.coins) || 0)) : 0;
}
function sellPriceOf(entry) {
  const meta = itemMeta(entry.itemId);
  if (meta && meta.sellPrice) return Math.trunc(meta.sellPrice);
  const s = STORE_BY_ORDINAL.get(Number(entry.ordinal));
  return s ? Math.trunc(Number(s.sellPrice) || 0) : 0;
}

// פריטי חלוץ: הפריט הפשוט ביותר מכל סוג בגדים, לבדיקת הארט המקומי
const STARTER_PART_ITEMS = new Map();
for (const it of ITEMS_FULL) {
  const part = PART_BY_TYPE[Number(it.type)];
  if (!part) continue;
  if (Number(it.gender) !== 0 || (Number(it.level) || 1) > 1) continue;
  const cur = STARTER_PART_ITEMS.get(part);
  if (!cur || Number(it.level) < Number(cur.level) || (Number(it.level) === Number(cur.level) && Number(it.ordinal) < Number(cur.ordinal))) {
    STARTER_PART_ITEMS.set(part, it);
  }
}

// חיות: החיה הראשונה מהחנות הראשונה — מתנת חלוץ
function starterAnimal() {
  const stores = PET_STATIC && Array.isArray(PET_STATIC.stores) ? PET_STATIC.stores : [];
  for (const s of stores) {
    const a = Array.isArray(s.animals) ? s.animals[0] : null;
    if (a) return a;
  }
  return null;
}

// בית: הסוג הראשון שאפשר לקנות (מחיר 0) — ניסוע מהקטלוג שנלכד מהייצור
function starterHouseType() {
  const src = METHODS['house.static'] || {};
  const types = Array.isArray(src.houseTypes) ? src.houseTypes : [];
  for (const t of types) {
    if (!Number(t.premium) && Number(t.price) === 0) return t;
  }
  return types[0] || null;
}

const db = new DatabaseSync(process.env.EKO_DB || path.join(DATA, 'eko.db'));
db.exec(
  'PRAGMA journal_mode = WAL;' +
  'PRAGMA busy_timeout = 5000;' +
  'CREATE TABLE IF NOT EXISTS accounts (' +
  ' id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE COLLATE NOCASE, email TEXT NOT NULL,' +
  ' parent_email TEXT NOT NULL DEFAULT "", password_hash TEXT NOT NULL, salt TEXT NOT NULL,' +
  ' gender INTEGER NOT NULL DEFAULT 1, skin_tone INTEGER NOT NULL DEFAULT 1, hair INTEGER NOT NULL DEFAULT 0,' +
  ' shirt INTEGER NOT NULL DEFAULT 0, pants INTEGER NOT NULL DEFAULT 0, shoes INTEGER NOT NULL DEFAULT 0,' +
  ' newsletter INTEGER NOT NULL DEFAULT 0, activated INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);' +
  'CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, account_id INTEGER NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, remember INTEGER NOT NULL DEFAULT 0);' +
  'CREATE TABLE IF NOT EXISTS captchas (challenge TEXT PRIMARY KEY, code TEXT NOT NULL, expires_at INTEGER NOT NULL);' +
  'CREATE TABLE IF NOT EXISTS tickets (token TEXT PRIMARY KEY, account_id INTEGER NOT NULL, expires_at INTEGER NOT NULL);' +
  'CREATE TABLE IF NOT EXISTS password_resets (token TEXT PRIMARY KEY, account_id INTEGER NOT NULL, expires_at INTEGER NOT NULL);' +
  'CREATE TABLE IF NOT EXISTS email_verifications (token_hash TEXT PRIMARY KEY, account_id INTEGER NOT NULL, email TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);' +
  'CREATE TABLE IF NOT EXISTS players (account_id INTEGER PRIMARY KEY, x INTEGER NOT NULL DEFAULT 480, y INTEGER NOT NULL DEFAULT 420, outfit TEXT NOT NULL, worn TEXT NOT NULL, gold INTEGER NOT NULL DEFAULT 0, tutorial_done INTEGER NOT NULL DEFAULT 0, tutorial_step INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL);'
);
try { db.exec('ALTER TABLE sessions ADD COLUMN remember INTEGER NOT NULL DEFAULT 0'); } catch (e) {}
try { db.exec('ALTER TABLE players ADD COLUMN tutorial_done INTEGER NOT NULL DEFAULT 0'); } catch (e) {}
try { db.exec('ALTER TABLE players ADD COLUMN tutorial_step INTEGER NOT NULL DEFAULT 0'); } catch (e) {}
try { db.exec('ALTER TABLE players ADD COLUMN starter_version INTEGER NOT NULL DEFAULT 0'); } catch (e) {}
try { db.exec('ALTER TABLE players ADD COLUMN credits INTEGER NOT NULL DEFAULT 0'); } catch (e) {}
try { db.exec('ALTER TABLE players ADD COLUMN xp INTEGER NOT NULL DEFAULT 0'); } catch (e) {}
try { db.exec('ALTER TABLE players ADD COLUMN activity INTEGER NOT NULL DEFAULT 0'); } catch (e) {}
try { db.exec("ALTER TABLE players ADD COLUMN bag TEXT NOT NULL DEFAULT '[]'"); } catch (e) {}
try { db.exec('ALTER TABLE players ADD COLUMN next_slot INTEGER NOT NULL DEFAULT 1'); } catch (e) {}
try { db.exec("ALTER TABLE players ADD COLUMN quest_states TEXT NOT NULL DEFAULT '{}'"); } catch (e) {}
try { db.exec("ALTER TABLE players ADD COLUMN pets TEXT NOT NULL DEFAULT '[]'"); } catch (e) {}
try { db.exec("ALTER TABLE players ADD COLUMN house TEXT NOT NULL DEFAULT 'null'"); } catch (e) {}
try { db.exec("ALTER TABLE players ADD COLUMN scores TEXT NOT NULL DEFAULT '{}'"); } catch (e) {}
try { db.exec('ALTER TABLE players ADD COLUMN level INTEGER NOT NULL DEFAULT 1'); } catch (e) {}
try { db.exec('ALTER TABLE players ADD COLUMN ranger_level INTEGER NOT NULL DEFAULT 0'); } catch (e) {}
try { db.exec('ALTER TABLE players ADD COLUMN pioneer INTEGER NOT NULL DEFAULT 0'); } catch (e) {}
try { db.exec('ALTER TABLE players ADD COLUMN pioneer_days INTEGER NOT NULL DEFAULT 0'); } catch (e) {}
try { db.exec('ALTER TABLE players ADD COLUMN mod INTEGER NOT NULL DEFAULT 0'); } catch (e) {}
try { db.exec("ALTER TABLE players ADD COLUMN recycle TEXT NOT NULL DEFAULT '{}'"); } catch (e) {}
try { db.exec('ALTER TABLE players ADD COLUMN gardener_level INTEGER NOT NULL DEFAULT 1'); } catch (e) {}
try { db.exec('ALTER TABLE players ADD COLUMN gardener_points INTEGER NOT NULL DEFAULT 0'); } catch (e) {}
try { db.exec("ALTER TABLE players ADD COLUMN eco TEXT NOT NULL DEFAULT '{}'"); } catch (e) {}
try { db.exec("ALTER TABLE players ADD COLUMN progress TEXT NOT NULL DEFAULT '{}'"); } catch (e) {}
try { db.exec("ALTER TABLE players ADD COLUMN buddies TEXT NOT NULL DEFAULT '[]'"); } catch (e) {} // FIX(2026-12-21 alan friendsfix): friendships live in the player row, like bag/pets
try { db.exec('ALTER TABLE players ADD COLUMN leadership INTEGER NOT NULL DEFAULT 0'); } catch (e) {}
try { db.exec('ALTER TABLE accounts ADD COLUMN seniority_days INTEGER NOT NULL DEFAULT 0'); } catch (e) {}
try { db.exec("ALTER TABLE accounts ADD COLUMN seniority_last TEXT NOT NULL DEFAULT ''"); } catch (e) {}
try { db.exec("CREATE TABLE IF NOT EXISTS player_moderation (account_id INTEGER PRIMARY KEY, warns INTEGER NOT NULL DEFAULT 0, warn_log TEXT NOT NULL DEFAULT '[]', banned_until INTEGER NOT NULL DEFAULT 0, ban_reason TEXT NOT NULL DEFAULT '', banned_by TEXT NOT NULL DEFAULT '', banned_at INTEGER NOT NULL DEFAULT 0, muted_until INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0)"); } catch (e) {}
try { db.exec('CREATE TABLE IF NOT EXISTS leadership_gifts (giver_id INTEGER NOT NULL, gifted_day TEXT NOT NULL, PRIMARY KEY (giver_id, gifted_day))'); } catch (e) {} // one leadership gift per player per Jerusalem day

const now = () => Math.floor(Date.now() / 1000);
function leadershipDayKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const part = (name) => parts.find((x) => x.type === name)?.value || '';
  return part('year') + '-' + part('month') + '-' + part('day');
}
function leadershipCanGive(playerId, isMod = false, day = leadershipDayKey()) {
  return !!isMod || !db.prepare('SELECT 1 FROM leadership_gifts WHERE giver_id = ? AND gifted_day = ?').get(Number(playerId) || 0, day);
}
const hits = new Map();
function limited(key, max, windowSec) {
  const t = now();
  const e = hits.get(key);
  if (!e || e.reset <= t) { hits.set(key, { n: 1, reset: t + windowSec }); return false; }
  e.n += 1;
  return e.n > max;
}
setInterval(() => { const t = now(); for (const [k, v] of hits) if (v.reset <= t) hits.delete(k); }, 600000).unref();

function send(res, status, body, type, headers) {
  const h = Object.assign({ 'Content-Type': type, 'Content-Length': body.length, 'Cache-Control': 'no-store' }, headers || {});
  res.writeHead(status, h);
  res.end(body);
}
const json = (res, status, obj, headers) => send(res, status, Buffer.from(JSON.stringify(obj)), 'application/json; charset=utf-8', headers);

async function readBody(req) {
  const parts = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > 65536) throw new Error('body too large'); parts.push(c); }
  return Buffer.concat(parts).toString('utf8');
}
function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) { try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch (e) {} }
  }
  return out;
}
function sessionAccount(req) {
  const tok = cookies(req)[COOKIE];
  if (!tok) return null;
  return db.prepare('SELECT a.*, s.remember AS remember FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.token = ? AND s.expires_at > ?').get(tok, now()) || null;
}
const clientIp = (req) => String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '';
const num = (v) => Math.max(0, Math.floor(Number(v) || 0));
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SEC_QIDS = [5, 6, 4, 10, 3, 9, 8, 7, 2, 1];   // שאלות האבטחה (סדר בייצור)
function passwordPolicyError(pw, username) {
  if (typeof pw !== 'string' || pw.length < 8 || pw.length > 64) return 'length';
  if (!/^[ -~]+$/.test(pw)) return 'chars';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'letters_digits';
  if (username && pw.toLowerCase().indexOf(String(username).toLowerCase()) !== -1) return 'username';
  return null;
}

// ---- captcha: a small PNG drawn in code (the code is stored per challenge id)
const FONT = {
  0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  2: ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  3: ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  5: ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  6: ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  9: ['01110', '10001', '10001', '01111', '00001', '00010', '01100']
};
function png(width, height, rgb) {
  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) rgb.copy(raw, y * stride + 1, y * width * 3, (y + 1) * width * 3);
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function drawCaptcha(code) {
  const W = 160, H = 50;
  const px = Buffer.alloc(W * H * 3);
  const set = (x, y, r, g, b) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const i = (y * W + x) * 3; px[i] = r; px[i + 1] = g; px[i + 2] = b; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) set(x, y, 243, 247, 238);
  for (let n = 0; n < 6; n++) {
    let x = Math.random() * W, y = Math.random() * H;
    const dx = (Math.random() - 0.5) * 6, dy = (Math.random() - 0.5) * 3;
    for (let i = 0; i < 60; i++) { set(Math.round(x), Math.round(y), 150, 170, 140); x += dx; y += dy; }
  }
  for (let k = 0; k < code.length; k++) {
    const g = FONT[code[k]];
    const ox = 14 + k * 28 + Math.floor(Math.random() * 6), oy = 8 + Math.floor(Math.random() * 8);
    for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) if (g[r][c] === '1') for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) set(ox + c * 4 + dx, oy + r * 4 + dy, 30, 90, 50);
  }
  for (let n = 0; n < 250; n++) set(Math.floor(Math.random() * W), Math.floor(Math.random() * H), 120, 150, 120);
  return png(W, H, px);
}

// =====================================================================
// עולם המשחק
// =====================================================================
const players = new Map();     // playerId -> player
const roomSets = new Map();    // roomId (SFS) -> Set<player>
const conns = new Set();       // all open connections
const RESUMES = new Map();     // resumeToken -> { accountId, expires }

function roomSet(id) {
  let s = roomSets.get(id);
  if (!s) { s = new Set(); roomSets.set(id, s); }
  return s;
}

function accountEyes(acc) {
  return Number(acc.gender) === 2 ? 2 : 1;
}
function baseOutfit(acc) {
  const o = { skin: 1, eyes: accountEyes(acc) };
  const skin = Number(acc.skin_tone);
  if (Number.isInteger(skin) && skin >= 1 && skin <= 10) o.skin = skin;
  for (const f of ['hair', 'shirt', 'pants', 'shoes']) {
    const ord = Number(acc[f]);
    if (ord > 0) o[f] = ord;
  }
  return o;
}

// תיקון עצמי לסייר: אם הפריט מסוג 12 (ההילה) חסר מהתיק — מעניקים אותו מחדש,
// ואם הוא קיים אך אינו לבוש — מלבשים אותו כדי שיראו אותו מעל הראש
const HALO_ORDINALS = new Set([10101, 10102, 10103, 10104, 10105, 10106]);
const isHaloItem = (b) => Number(b.itemType) === 12 && HALO_ORDINALS.has(Number(b.ordinal));
function ensureRangerHalo(p) {
  if (!p || !(p.rangerLevel > 0)) return false;
  const halo = (p.bag || []).find(isHaloItem);
  if (!halo) return !!grantRangerHalo(p);
  if ((p.worn || []).map(Number).includes(Number(halo.slotId))) return false;
  const worn = new Set((p.worn || []).map(Number));
  worn.add(Number(halo.slotId));
  p.worn = [...worn];
  halo.equipped = true;
  const outfit = Object.assign({}, p.outfit || {});
  outfit.hover = halo.ordinal;
  p.outfit = outfit;
  return true;
}
function moderationOf(accountId) { try { return db.prepare('SELECT * FROM player_moderation WHERE account_id = ?').get(accountId) || null; } catch (e) { return null; } }
function ensureModeration(accountId) { try { db.prepare('INSERT OR IGNORE INTO player_moderation (account_id, updated_at) VALUES (?, ?)').run(accountId, now()); } catch (e) {} }
function isBannedAccount(accountId) { const m = moderationOf(accountId); if (!m) return false; const u = Number(m.banned_until) || 0; return u === -1 || u > now(); }
function kickLivePlayer(p, reason) { const c = p && p.conn; if (!c) return false; try { sendFrame(c, { t: 'ev.kicked', d: { reason: reason || 'KICKED' } }); } catch (e) {} try { c.ws.close(4400, 'kicked'); } catch (e) {} return true; }
// ספי דורות הוותק מתוך Origins (rules.seniority): יום מצטבר לכל דור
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
function israelToday() { try { return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }); } catch (e) { return new Date().toISOString().slice(0, 10); } }
function accrueSeniority(acc) {
  try {
    const row = db.prepare('SELECT seniority_days, seniority_last FROM accounts WHERE id = ?').get(acc.id) || {};
    let days = Math.max(0, Math.trunc(Number(row.seniority_days) || 0));
    const today = israelToday();
    if (String(row.seniority_last || '') !== today) { days += 1; db.prepare('UPDATE accounts SET seniority_days = ?, seniority_last = ? WHERE id = ?').run(days, today, acc.id); }
    acc.seniority_days = days; acc.seniority_last = today;
    return days;
  } catch (e) { return Math.max(0, Math.trunc(Number(acc.seniority_days) || 0)); }
}
function loadPlayer(acc) {
  let p = players.get(acc.id);
  if (p) {
    p.username = acc.username; p.account = acc;
    p.seniorityDays = Math.max(0, Math.trunc(Number(acc.seniority_days) || 0));
    // דרגת סייר שעודכנה ישירות ב-DB (למשל כששרת המשחק לא היה חי) — מעדכנים ומתקנים את ההילה
    try {
      const r = db.prepare('SELECT ranger_level FROM players WHERE account_id = ?').get(acc.id);
      if (r) {
        const lvl = Math.max(0, Math.trunc(Number(r.ranger_level) || 0));
        if (lvl !== (p.rangerLevel | 0)) { p.rangerLevel = lvl; p.badge.ranger = lvl; }
      }
    } catch (e) {}
    // גם לשחקן מחובר: אם ההילה חסרה או שלא לבושה — מתקנים מיד ומעדכנים את המראה
    if (syncPioneerClock(p)) persist(p);
    if (ensureRangerHalo(p)) { persist(p); adminPushLook(p); }
    return p;
  }
  p = {
    playerId: acc.id, username: acc.username, account: acc,
    roomId: null, lastRoomId: null, x: 480, y: 420, move: null, status: null, away: false, uv: null,
    outfit: baseOutfit(acc), worn: [], gold: 0, credits: 0, xp: 0, activityPoints: 0, level: 1, leadership: 0,
    bag: [], nextSlot: 1, questStates: {}, pets: [], house: null, scores: {}, buddies: [], round: null, petVisible: true, starterVersion: 0, recycle: {},
    tutorialDone: false, tutorialStep: 0,
    badge: { mod: false, ranger: 0, premium: false, image: 0, mood: 0, color: 0 },
    gardenerLevel: 1, gardenerPoints: 0, inHouse: 0, editing: false, eco: {}, progress: {},
    conn: null, lastSeq: 0, dirty: false, offlineAt: 0
  };
  p.seniorityDays = Math.max(0, Math.trunc(Number(acc.seniority_days) || 0));
  const row = db.prepare('SELECT * FROM players WHERE account_id = ?').get(acc.id);
  if (row) {
    try {
      const o = JSON.parse(row.outfit);
      if (o && typeof o === 'object' && !Array.isArray(o)) p.outfit = o;
    } catch (e) {}
    const eyes = accountEyes(acc);
    if (p.outfit.eyes !== eyes) { p.outfit.eyes = eyes; p.dirty = true; }
    // a stored outfit that lost a part falls back to the item chosen at registration
    for (const f of ['hair', 'shirt', 'pants', 'shoes']) {
      const ord = Number(acc[f]);
      if (ord > 0 && !(Number(p.outfit[f]) > 0)) { p.outfit[f] = ord; p.dirty = true; }
    }
    if (!Number.isInteger(p.outfit.skin) || p.outfit.skin < 1 || p.outfit.skin > 10) { p.outfit.skin = 1; p.dirty = true; }
    // התיק נטען לפני בדיקת התיק הריק — אחרת המראה היה מתבנת מחדש בכל טעינה
    // והחלקים שלובשים (ההילה, טבעת, כובע) היו נעלמים
    try { const b = JSON.parse(row.bag); if (Array.isArray(b)) p.bag = b; } catch (e) {}
    if (migrateBagSlots(p)) p.dirty = true;
    // תיק ריק (חשבון שנוצר לפני מנוע העולם) — לבנות אותו מהבגדים שנבחרו בהרשמה
    if (!p.bag.length) rebuildStarterBag(p, acc);
    try { const w = JSON.parse(row.worn); if (Array.isArray(w)) p.worn = w; } catch (e) {}
    // סנכרון בין המראה לתיק: פריט נחשב לבוש אם המראה מציג את אותו חלק באותו אורדינל
    for (const b of p.bag) {
      const part = PART_BY_TYPE[b.itemType];
      b.equipped = !!(part && Number(p.outfit[part]) === Number(b.ordinal));
    }
    p.worn = p.bag.filter((b) => b.equipped).map((b) => Number(b.slotId));
    p.gold = Number(row.gold) || 0;
    p.credits = Number(row.credits) || 0;
    // חבילות אקו-קויינז שנשארו בתיק מגרסאות קודמות — נהפכות ליתרת הקרדיטים ויוצאות מהתיק
    if (convertEcoCoinsInBag(p)) p.dirty = true;
    p.xp = Number(row.xp) || 0;
    p.level = Math.max(1, Math.trunc(Number(row.level) || 1));
    // עם יעד ניסיון קבוע (1000 לרמה) — עודף ניסיון מפעם קודמת הופך לרמות מיד
    { let guard = 0; while (p.xp >= levelTarget(p) && guard++ < 100) { p.xp -= levelTarget(p); p.level += 1; p.dirty = true; } }
    p.rangerLevel = Math.max(0, Math.trunc(Number(row.ranger_level) || 0));
    p.pioneer = Math.max(0, Math.trunc(Number(row.pioneer) || 0));
    p.pioneerDays = Math.max(0, Math.trunc(Number(row.pioneer_days) || 0));
    p.leadership = Math.max(0, Math.trunc(Number(row.leadership) || 0));
    p.mod = Number(row.mod) ? 1 : 0;
    p.gardenerLevel = Math.max(1, Math.trunc(Number(row.gardener_level) || 1));
    p.gardenerPoints = Math.max(0, Math.trunc(Number(row.gardener_points) || 0));
    { const gl = gardenerLevelFor(p.gardenerPoints); if (gl > p.gardenerLevel) { p.gardenerLevel = gl; p.dirty = true; } }
    try { const ec = JSON.parse(row.eco); if (ec && typeof ec === 'object' && !Array.isArray(ec)) p.eco = ec; } catch (e) {}
    try { const pg = JSON.parse(row.progress); if (pg && typeof pg === 'object' && !Array.isArray(pg)) p.progress = pg; } catch (e) {}
    if (!p.eco || typeof p.eco !== 'object' || Array.isArray(p.eco)) p.eco = {};
    if (!(Number(p.eco.baseHair) > 0) && Number(p.outfit.hair) > 0 && !p.bag.some((b) => b.equipped && b.itemType === 1)) p.eco.baseHair = Number(p.outfit.hair);
    p.badge.ranger = p.rangerLevel; p.badge.mod = !!p.mod;
    p.badge.premium = (p.pioneerDays | 0) > 0;   // גישת פרמיום מגיעה מימי החלוץ
    p.activityPoints = p.xp | 0;
    p.nextSlot = Math.max(1, Number(row.next_slot) || 1);
    try { const q = JSON.parse(row.quest_states); if (q && typeof q === 'object' && !Array.isArray(q)) p.questStates = q; } catch (e) {}
    try { const pt = JSON.parse(row.pets); if (Array.isArray(pt)) p.pets = pt; } catch (e) {}
    // חיה ללא שם (נוצרה לפני תיקון שמות החיות) — להתקין לה שם
    for (const pet of (p.pets || [])) {
      let touched = false;
      if (!(Number(pet.firstName) > 0)) { pet.firstName = randomPetName(); touched = true; }
      if (!(Number(pet.lastName) > 0)) { pet.lastName = randomPetLastName(); touched = true; }
      if (petApplyDecay(pet)) touched = true; // FIX(2026-12-20 alan fixround3, w8a item27)
      if (touched) p.dirty = true;
    }
    try { const h = JSON.parse(row.house); if (h && typeof h === 'object') p.house = h; } catch (e) {}
    if (recoverClothesFromHouseStorage(p)) { p.dirty = true; persist(p); }
    if (normalizeHouse(p)) p.dirty = true;
    // חשבונות ותיקים בלי בית: כל תושב מקבל ירח אישי בסיסי (לא חל על חשבונות QA)
    if (!p.house && acc.username) {
      const ht = starterHouseType();
      if (ht) { p.house = newHouse(Number(ht.id)); p.dirty = true; }
    }
    try { const sc = JSON.parse(row.scores); if (sc && typeof sc === 'object' && !Array.isArray(sc)) p.scores = sc; } catch (e) {}
    try { const rc = JSON.parse(row.recycle); if (rc && typeof rc === 'object' && !Array.isArray(rc)) p.recycle = rc; } catch (e) {}
    try { const bd = JSON.parse(row.buddies); if (Array.isArray(bd)) p.buddies = bd.map((x) => Math.trunc(Number(x) || 0)).filter((x) => x > 0 && x !== p.playerId); } catch (e) {} // FIX(2026-12-21 alan friendsfix)
    // חשוב: לשמור את הגרסה מהמסד — אחרת כל שמירה מאפסת אותה ל-0 והניקוי הבא מוחק פריטים שנקנו
    p.starterVersion = Math.max(0, Math.trunc(Number(row.starter_version) || 0));
    // חלוץ ישן (גרסה 1): להשאיר בארנק רק את הבגדים שנבחרו בהרשמה, ולהסיר חיה שניתנה אוטומטית
    if (Number(row.starter_version || 0) < STARTER_VERSION) {
      cleanStarterBag(p, acc);
      if (removeStarterPet(p)) p.dirty = true;
      p.starterVersion = STARTER_VERSION;
      p.dirty = true;
    }
    p.tutorialDone = !!row.tutorial_done;
    p.tutorialStep = Number(row.tutorial_step) || 0;
    if (Number.isFinite(row.x)) p.x = row.x;
    if (Number.isFinite(row.y)) p.y = row.y;
  }
  // סייר שקיבל דרגה דרך ערוץ אחר (למשל עדכון ישיר ב-DB) — מקבל כאן את ההילה
  if (ensureRangerHalo(p)) p.dirty = true;
  players.set(acc.id, p);
  if (syncPioneerClock(p)) p.dirty=true;
  if (p.dirty) persist(p);
  return p;
}

const saveStmt = db.prepare(
  'INSERT INTO players (account_id, x, y, outfit, worn, gold, credits, xp, activity, bag, next_slot, quest_states, pets, house, scores, tutorial_done, tutorial_step, starter_version, level, ranger_level, pioneer, pioneer_days, leadership, mod, recycle, gardener_level, gardener_points, eco, progress, buddies, updated_at)' +
  ' VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)' +
  ' ON CONFLICT(account_id) DO UPDATE SET x = excluded.x, y = excluded.y, outfit = excluded.outfit, worn = excluded.worn,' +
  ' gold = excluded.gold, credits = excluded.credits, xp = excluded.xp, activity = excluded.activity, bag = excluded.bag,' +
  ' next_slot = excluded.next_slot, quest_states = excluded.quest_states, pets = excluded.pets, house = excluded.house,' +
  ' scores = excluded.scores, tutorial_done = excluded.tutorial_done, tutorial_step = excluded.tutorial_step,' +
  ' starter_version = excluded.starter_version, level = excluded.level, ranger_level = excluded.ranger_level,' +
  ' pioneer = excluded.pioneer, pioneer_days = excluded.pioneer_days, leadership = excluded.leadership, mod = excluded.mod, recycle = excluded.recycle,' +
  ' gardener_level = excluded.gardener_level, gardener_points = excluded.gardener_points, eco = excluded.eco,' +
  ' progress = excluded.progress, buddies = excluded.buddies, updated_at = excluded.updated_at'
);
function syncPioneerClock(p, at=Date.now()) {
  const st=ecoState(p);
  const days=Math.max(0,p.pioneerDays|0);
  let clock=Number(st.pioneerClockAt);
  if(!Number.isFinite(clock) || clock<=0 || clock>at || days<=0) {
    st.pioneerClockAt=at;
    p.badge.premium=days>0;
    return days>0;
  }
  const elapsed=Math.floor((at-clock)/86400000);
  if(elapsed<=0) {p.badge.premium=days>0;return false;}
  p.pioneerDays=Math.max(0,days-elapsed);
  st.pioneerClockAt=p.pioneerDays>0?clock+elapsed*86400000:at;
  p.badge.premium=p.pioneerDays>0;
  return true;
}
function currentPioneerDays(p,at=Date.now()) {
  const days=Math.max(0,p.pioneerDays|0);
  const clock=Number(p.eco?.pioneerClockAt);
  return clock>0 && clock<=at?Math.max(0,days-Math.floor((at-clock)/86400000)):days;
}
function persist(p) {
  try {
    saveStmt.run(p.playerId, Math.round(p.x), Math.round(p.y), JSON.stringify(p.outfit), JSON.stringify(p.worn),
      p.gold | 0, p.credits | 0, p.xp | 0, p.activityPoints | 0, JSON.stringify(p.bag || []), p.nextSlot | 0,
      JSON.stringify(p.questStates || {}), JSON.stringify(p.pets || []), JSON.stringify(p.house || null),
      JSON.stringify(p.scores || {}), p.tutorialDone ? 1 : 0, p.tutorialStep | 0, p.starterVersion | 0, Math.max(1, p.level | 0),
      p.rangerLevel | 0, p.pioneer | 0, p.pioneerDays | 0, p.leadership | 0, p.mod ? 1 : 0, JSON.stringify(p.recycle || {}),
      Math.max(1, p.gardenerLevel | 0 || 1), Math.max(0, p.gardenerPoints | 0), JSON.stringify(p.eco || {}), JSON.stringify(p.progress || {}), JSON.stringify(p.buddies || []), now());
    p.dirty = false;
    return true;
  } catch (e) { console.error('persist failed', p.playerId, e && e.message); return false; }
}

// ---- תיק אישי: פריטים שהשחקן מחזיק, עם משבצת יציבה
// הלקוח ממפה משבצות לפי סוג: בגדים 1..99 ואביזרים 1000..1099 (מעבר לזה הוא מציג במגירת המחסן).
// אביזר שמקבל משבצת רגילה (כמו 6) פשוט לא נכנס לרשת — הפריט קיים בשרת אבל לא נראה בתיק.
function allocSlot(p, inv) {
  const acc = Number(inv) === 1;
  const used = new Set();
  for (const b of p.bag || []) if ((Number(b.inventoryType) === 1) === acc) used.add(Number(b.slotId));
  const base = acc ? 1000 : 0;
  for (let s = base + 1; s <= base + 99; s++) if (!used.has(s)) return s;
  for (let s = base + 100; s <= base + 999; s++) if (!used.has(s)) return s;
  return 0;
}
// מתקן תיקים ישנים: אביזרים במשבצות רגילות, בגדים במשבצות 1000+, ומשבצות כפולות
function migrateBagSlots(p) {
  let changed = false;
  for (let pass = 0; pass < 3; pass++) {
    const wrong = (p.bag || []).filter((b) => {
      const acc = Number(b.inventoryType) === 1;
      const s = Number(b.slotId);
      return (acc && s < 1000) || (!acc && s >= 1000);
    });
    if (!wrong.length) break;
    for (const b of wrong) {
      const s = allocSlot(p, Number(b.inventoryType) === 1 ? 1 : 0);
      if (s) { b.slotId = s; changed = true; }
    }
  }
  const seen = new Set();
  for (const b of p.bag || []) {
    const s = Number(b.slotId);
    if (seen.has(s)) {
      const ns = allocSlot(p, Number(b.inventoryType) === 1 ? 1 : 0);
      if (ns) { b.slotId = ns; changed = true; }
    }
    seen.add(Number(b.slotId));
  }
  return changed;
}
function addToBag(p, src) {
  const meta = src && src.itemId != null ? itemMeta(src.itemId) : null;
  const entry = {
    slotId: 0,
    itemId: Number(src.itemId) || 0,
    itemType: Number(src.itemType != null ? src.itemType : (meta ? meta.type : 0)) || 0,
    ordinal: Number(src.ordinal != null ? src.ordinal : (meta ? meta.ordinal : 0)) || 0,
    inventoryType: Number(src.inventoryType != null ? src.inventoryType : (meta ? meta.inv : 0)) || 0,
    equipped: false,
    daysLeft: Number(src.daysLeft != null ? src.daysLeft : (src.days || 0)) || 0
  };
  entry.slotId = allocSlot(p, entry.inventoryType) || (p.nextSlot++);
  p.nextSlot = Math.max(p.nextSlot | 0, 1);
  p.bag.push(entry);
  return entry;
}
function addItemById(p, itemId, daysLeft) {
  const meta = itemMeta(itemId);
  if (!meta) return null;
  if (p.bag.length >= MAX_BAG) return null;
  return addToBag(p, { itemId: Number(itemId), itemType: meta.type, ordinal: meta.ordinal, inventoryType: meta.inv, daysLeft: daysLeft || 0 });
}
// מוסיף פריט לתיק ומרענן את המשימות — משימת מסירה (סוג 8) מתקדמת כשהפריט בתיק
function giveItemToBag(p, itemId, daysLeft) {
  const entry = addItemById(p, itemId, daysLeft);
  if (entry) questRefresh(p, { push: true });
  return entry;
}
// מעביר חבילות אקו-קויינז שנשארו בתיק אל יתרת הקרדיטים, ומנקה אותן מהתיק
// (כולל מהמראה — מטבע שנלבש כ"שרשרת" אינו חלק לבוש).
function convertEcoCoinsInBag(p) {
  let changed = false;
  const keep = [];
  for (const b of (p.bag || [])) {
    const coins = ecoCoinAmount(itemMeta(b.itemId));
    if (coins > 0) {
      p.credits = (p.credits | 0) + coins;
      changed = true;
      continue;
    }
    keep.push(b);
  }
  if (!changed) return false;
  p.bag = keep;
  p.worn = (p.worn || []).filter((x) => keep.some((b) => Number(b.slotId) === Number(x)));
  const outfit = Object.assign({}, p.outfit || {});
  for (const part of Object.keys(outfit)) {
    const ord = Number(outfit[part]);
    if (ord >= 15000 && ord <= 15002) delete outfit[part];
  }
  p.outfit = outfit;
  return true;
}
function removeFromBag(p, slotId) {
  const i = p.bag.findIndex((b) => b.slotId === slotId);
  if (i < 0) return null;
  return p.bag.splice(i, 1)[0];
}
function bagSlot(p, slotId) { return p.bag.find((b) => b.slotId === slotId) || null; }

function inventoryOf(p) {
  const items = [];
  for (const b of p.bag) {
    const meta = itemMeta(b.itemId);
    const it = {
      slotId: b.slotId, itemId: b.itemId, itemType: b.itemType, ordinal: b.ordinal,
      inventoryType: b.inventoryType, equipped: !!b.equipped, daysLeft: b.daysLeft || 0
    };
    if (meta) {
      if (meta.name) it.name = String(meta.name).slice(0, 200);
      const starter = isStarterItem(b.itemType, b.ordinal);
      it.level = starter ? 1 : (meta.level || 1);
      it.gender = starter ? 0 : (meta.gender || 0);
      it.tradeable = !!meta.tradable;
    }
    items.push(it);
  }
  return items;
}

// ---- כרטיס פריט מלא (כמו שהשרת המקורי מחזיר)
function itemCard(entry) {
  const meta = itemMeta(entry.itemId);
  const card = {
    id: entry.itemId, type: entry.itemType, ordinal: entry.ordinal,
    name: meta ? String(meta.name || '') : '', slot: entry.slotId, days: entry.daysLeft || 0
  };
  return card;
}

// ---- ארנק כספים, רמות וניסיון
// ספי הניקוד לרמות מתוך Origins (rules.levels + lastLevelPoints)
const ORIGIN_LEVELS = [0, 0, 1000, 2250, 3750, 5600, 7900, 10700, 14150, 18400, 23650, 30100, 38000, 47750, 59750, 74500, 92600, 114900, 142300, 176000, 217450, 268450, 320450, 373450, 427450, 482450, 538450, 595450, 653450, 712450, 772450, 833450, 895450, 958450, 1022450, 1087450, 1153450, 1220450, 1288450, 1357450, 1427450, 1498450, 1570450, 1643450, 1717450, 1792450, 1867450, 1942450, 2017450, 2092450, 2167450, 2242450, 2317450, 2392450, 2467450, 2542450, 2617450];
const ORIGIN_LAST_LEVEL_POINTS = 75000;
function originLevelPoints(level) {
  const lv = Math.max(1, Math.trunc(Number(level) || 1));
  if (lv < ORIGIN_LEVELS.length) return ORIGIN_LEVELS[lv];
  return ORIGIN_LEVELS[ORIGIN_LEVELS.length - 1] + (lv - (ORIGIN_LEVELS.length - 1)) * ORIGIN_LAST_LEVEL_POINTS;
}
function levelTarget(p) {
  const lv = Math.max(1, (p && p.level | 0) || 1);
  return Math.max(1, originLevelPoints(lv + 1) - originLevelPoints(lv));
}

function activityQuestXp(quest) {
  const level = Math.max(1, Number(quest.level) || 1);
  const target = Math.max(1, Number(quest.target) || 1);
  const game = Number(quest.gameId);
  let minutes = quest.startNpc === quest.endNpc ? 1 : 2.5;
  let challenge = 1;
  if (quest.type === 9) {
    const variety = quest.collect.length;
    minutes += 0.45 * target + 0.55 * variety;
    challenge += 0.055 * Math.max(0, variety - 1);
  } else if (quest.type === 5) {
    const baseline = game === 1 ? 450 : 10;
    const goal = Math.max(1, target / baseline);
    minutes += 1.5 * Math.sqrt(goal);
    challenge += 0.18 * Math.sqrt(goal);
  } else if (quest.type === 6) {
    minutes += 3 * target;
    challenge += 0.08 * Math.sqrt(target);
  } else if (quest.type === 7) {
    const questions = Math.max(1, (QUIZ_ANSWERS[game]?.length || 2) - 1);
    minutes += 0.55 * questions;
    challenge += 0.12;
  }
  const threshold = levelTarget({ level });
  const scale = 0.128 + 0.004 * Math.min(24, level - 1);
  const points = threshold * scale * (1 + 0.45 * Math.sqrt(minutes)) * challenge;
  return Math.max(5, 5 * Math.round(Math.min(threshold * 0.8, points) / 5));
}
for (const quest of QUESTS) quest.reward.xp = activityQuestXp(quest);

function recurringQuestXp(def) {
  const minutesPerUnit = { questsDone: 4, gamesPlayed: 3, itemsCollected: 0.75, quizzesDone: 3.5, goldEarned: 0.004 };
  const challenge = { easy: 1, medium: 1.25, hard: 1.55 }[def.difficulty];
  const minutes = def.target * minutesPerUnit[def.kind];
  return 5 * Math.round((20 + 12 * Math.sqrt(minutes)) * challenge / 5);
}

function walletOf(p, levelUp) {
  return { gold: p.gold | 0, level: p.level | 0, levelTarget: levelTarget(p) | 0, activityPoints: p.xp | 0, levelUp: !!levelUp };
}
function addXp(p, xp) {
  const gain = Math.max(0, Math.trunc(Number(xp) || 0));
  if (!gain) return false;
  p.xp += gain;
  let up = false;
  let guard = 0;
  while (p.xp >= levelTarget(p) && guard++ < 100) { p.xp -= levelTarget(p); p.level += 1; up = true; }
  p.activityPoints = p.xp | 0;
  return up;
}

// ---- חלוץ התחלה: כל משתמש חדש מקבל משאבים שמאפשרים לו לעשות הכל בעולם
// גרסת חלוץ: 2 = רק בגדי ההרשמה בארנק (בלי שיער)
const STARTER_VERSION = 4;

// שמות לחיות מחמד — מתוך רשימות ה-i18n שנלכדו מהייצור
const PET_FIRST_NAMES = 50;
const PET_LAST_NAMES = 40;
function randomPetName() { return 1 + Math.floor(Math.random() * PET_FIRST_NAMES); }
function randomPetLastName() { return 1 + Math.floor(Math.random() * PET_LAST_NAMES); }

// ניקוי חלוץ ישן: מוחק מהארנק פריטי חלוץ שלא נרכשו במשחק
function cleanStarterBag(p, acc) {
  // מסיר גם פריטי חלוץ ישנים שלא נרכשו במשחק, ובונה מחדש את פריטי ההרשמה.
  // חובה לפי (סוג + אורדינל): אותו אורדינל קיים לכמה סוגים (10104 הוא גם נעליים וגם משקפיים),
  // ומחיקה לפי אורדינל בלבד מוחקת לשחקן פריטים שקנה בכסף.
  const old = new Set();
  for (const it of STARTER_PART_ITEMS.values()) old.add(Number(it.type) + ':' + Number(it.ordinal));
  const regKeys = new Set();
  for (const f of STARTER_PARTS) { const o = Number(acc[f]); const t = PART_TYPE[f]; if (t && o > 0) regKeys.add(t + ':' + o); }
  p.bag = (p.bag || []).filter((b) => !old.has(Number(b.itemType) + ':' + Number(b.ordinal)) && !regKeys.has(Number(b.itemType) + ':' + Number(b.ordinal)));
  rebuildStarterBag(p, acc);
}

// החלוץ הישן נתן חיה מחמד — מסירים אותה כדי שאפשר יהיה לאמץ חיה מהחנות
function removeStarterPet(p) {
  if (!Array.isArray(p.pets) || !p.pets.length) return false;
  const starter = starterAnimal();
  const starterId = starter ? Number(starter.id) : 0;
  const rest = p.pets.filter((x) => Number(x.animalId) !== starterId);
  if (rest.length === p.pets.length) return false;
  p.pets = rest;
  return true;
}

function applyStarterKit(p, acc) {
  // הבגדים והשיער שנבחרו בהרשמה — לובשים אותם, והם גם הפריטים הראשונים בתיק
  p.bag = [];
  rebuildStarterBag(p, acc);
  p.starterVersion = STARTER_VERSION;
  p.gold = STARTER_GOLD;
  p.credits = STARTER_CREDITS;
  p.xp = 0;
  p.level = 1;
  p.activityPoints = 0;
  p.scores = {};

  // ללא חיית מחמד בחלוץ: השחקן מאמץ חיה בעצמו מחנות החיות
  p.pets = [];

  // בית בסיסי (סוג ראשון, בחינם) — כמו בייצור מקבל 3 פריטי ריהוט התחלתיים במחסן (כיסא, כרית, כורסא)
  const ht = starterHouseType();
  if (ht) {
    p.house = newHouse(Number(ht.id));
    for (const itemId of [1, 2, 3]) {
      const def = HOUSE_ITEMS.get(itemId);
      if (!def) continue;
      const instanceId = nextHouseInstance(p);
      p.house.storage.push({
        instanceId, id: instanceId, itemId, type: Math.trunc(Number(def.type) || 0),
        tile: -1, location: Math.trunc(Number(def.location) || 0),
        daysLeft: 0, ordinal: Math.trunc(Number(def.ordinal) || 0),
        price: Math.max(0, Math.trunc(Number(def.price) || 0)), align: false
      });
    }
  }

  // משימה ראשונה כבר פעילה, כדי שיש מה לעשות מיד
  const first = QUESTS.slice().sort((a, b) => (Number(a.priority) || 0) - (Number(b.priority) || 0) || Number(a.taskId) - Number(b.taskId))[0];
  p.questStates = {};
  if (first) p.questStates[first.taskId] = { state: 2, progress: 0 };
  return p;
}

// ---- בית
function newHouse(typeId) {
  const h = {
    type: typeId, size: 1, age: 1, ageAt: now(), electricLevel: 1, electricDays: 0, gardenLevel: 1, gardenDays: 0,
    roof: 0, wallColor: 0, wallpaper: 0, walls: 0, window: 0, floor: 0, name: 0,
    locked: false, visitors: 0, premiumLost: 0, welcomed: 0, items: [], plants: [], storage: []
  };
  for (const f of Object.keys(HOUSE_DEFAULT_ATTRS)) {
    const id = HOUSE_DEFAULT_ATTRS[f];
    const def = HOUSE_ITEMS.get(id);
    if (def && HOUSE_ATTR_FIELD[Number(def.location)] === f) h[f] = id;
  }
  return h;
}
// גיל הבית בימים — הלקוח משתמש בו כדי לאפשר החלפת בית רק אחרי 15 ימים
function houseAge(h) {
  if (!h) return 0;
  const base = Math.max(0, Math.trunc(Number(h.age) || 0));
  const at = Math.trunc(Number(h.ageAt) || 0);
  // בית חדש (או בית ותיק בלי ageAt) נחשב בן יום אחד לפחות — אחרת אי אפשר לשתול כלום ביום הראשון
  if (!at) return Math.max(1, base);
  return Math.max(1, base + Math.max(0, Math.floor((now() - at) / 86400)));
}

function houseElectricCapacity(h) {
  const levelId = Math.max(1, Math.trunc(Number(h && h.electricLevel) || 1));
  const level = HOUSE_ELECTRIC.find((x) => Number(x.id) === levelId);
  return Math.max(0, Math.trunc(Number(level && level.units) || 0));
}
function houseEntryElectricUnits(entry) {
  const def = HOUSE_ITEMS.get(Math.trunc(Number(entry && entry.itemId) || 0));
  return Math.max(0, Math.trunc(Number(def && def.electricUnits) || 0));
}
function houseItemRequirementError(p, item) {
  const h = p.house || {};
  const houseType = Math.trunc(Number(h.type) || 0);
  const houseTypes = Math.trunc(Number(item && item.houseTypes) || 0);
  if (!houseType || !(houseTypes & houseType)) return 'REQUIREMENTS_NOT_MET';
  if (Number(item && item.premium) && !hasPremiumAccess(p)) return 'REQUIREMENTS_NOT_MET';
  if (Math.trunc(Number(item && item.pioneerPoints) || 0) > Math.max(0, p.pioneer | 0)) return 'REQUIREMENTS_NOT_MET';
  if (Math.trunc(Number(item && item.seniority) || 0) > Math.max(1, seniorityInfo(p.seniorityDays).gen)) return 'REQUIREMENTS_NOT_MET';
  if (Math.trunc(Number(item && item.age) || 0) > houseAge(h)) return 'REQUIREMENTS_NOT_MET';
  return null;
}
function housePlantRequirementError(p, plant) {
  const h = p.house || {};
  const houseType = Math.trunc(Number(h.type) || 0);
  const houseTypes = Math.trunc(Number(plant && plant.houseTypes) || 0);
  if (!houseType || !(houseTypes & houseType)) return 'REQUIREMENTS_NOT_MET';
  if (Number(plant && plant.premium) && !hasPremiumAccess(p)) return 'REQUIREMENTS_NOT_MET';
  if (Math.trunc(Number(plant && plant.seniority) || 0) > Math.max(1, seniorityInfo(p.seniorityDays).gen)) return 'REQUIREMENTS_NOT_MET';
  if (Math.trunc(Number(plant && plant.gardenerLevel) || 1) > Math.max(1, p.gardenerLevel | 0)) return 'REQUIREMENTS_NOT_MET';
  if (houseAge(h) < Math.max(0, Math.trunc(Number(plant && plant.minHouseAge) || 0))) return 'HOUSE_TOO_YOUNG';
  return null;
}

// התקדמות שדרוג מדורג לאורך זמן: electricDays/gardenDays = ימים שנותרו עד
// עליית הדרגה, עם עוגן זמן (electricDaysAt/gardenDaysAt). כשהימים נגמרים —
// הדרגה עולה. (שוחזר מהעיצוב המקורי; נמחק כשהשדרוגים הפכו למיידיים.)
function houseAdvance(h) {
  if (!h || typeof h !== 'object') return false;
  let changed = false;
  for (const kind of ['electric', 'garden']) {
    const table = kind === 'electric' ? HOUSE_ELECTRIC : HOUSE_GARDEN;
    const lvlKey = kind + 'Level', daysKey = kind + 'Days', atKey = kind + 'DaysAt';
    const days = Math.max(0, Math.trunc(Number(h[daysKey]) || 0));
    if (!days) continue;
    let maxId = 1;
    for (const l of table) maxId = Math.max(maxId, Math.trunc(Number(l.id) || 1));
    let at = Math.trunc(Number(h[atKey]) || 0);
    if (!at) { at = now(); h[atKey] = at; changed = true; }
    const elapsed = Math.floor((now() - at) / 86400);
    if (elapsed <= 0) continue;
    if (elapsed >= days) {
      const prevLevel = Math.max(1, Math.trunc(Number(h[lvlKey]) || 1));
      const nextLevel = Math.min(maxId, prevLevel + 1);
      h[lvlKey] = nextLevel;
      h[daysKey] = 0; h[atKey] = 0; changed = true;
      // התראת "השדרוג הסתיים!" לפעמון הבית — נשמרת עד שהשחקן רואה אותה (house.notes.seen)
      if (nextLevel > prevLevel) {
        const doneNotes = Array.isArray(h.upgradeDoneNotes) ? h.upgradeDoneNotes : (h.upgradeDoneNotes = []);
        doneNotes.push({ what: kind, level: nextLevel, at: now() });
        if (doneNotes.length > 10) doneNotes.splice(0, doneNotes.length - 10);
      }
    } else {
      h[daysKey] = days - elapsed; h[atKey] = at + elapsed * 86400; changed = true;
    }
  }
  return changed;
}
// השלמת מעבר לירח חדש: הסוג מתחלף, וספירת ימי הירח מתחילה מאפס — בדיוק כמו
// שהלקוח מבטיח בחלון אישור המעבר (דרגות חוזרות ל-1, צמחים נמחקים, רהיטים
// למחסן, קישוטים ושם מתאפסים), ומתחיל צינון של 48 שעות עד המעבר הבא.
function houseAdvanceMove(p) {
  const h = p && p.house;
  if (!h || !h.moving || typeof h.moving !== 'object') return false;
  const mv = h.moving;
  const readyAt = Math.trunc(Number(mv.readyAt) || 0);
  if (now() < readyAt) return false;
  const typeId = Math.trunc(Number(mv.typeId) || 0);
  const type = HOUSE_TYPES.find((t) => Number(t.id) === typeId);
  h.moving = null;
  if (type) {
    const fresh = newHouse(typeId);
    h.type = typeId;
    h.size = 1;
    h.age = 1; h.ageAt = now();
    h.electricLevel = 1; h.electricDays = 0; h.electricDaysAt = 0;
    h.gardenLevel = 1; h.gardenDays = 0; h.gardenDaysAt = 0;
    h.plants = [];
    const placed = Array.isArray(h.items) ? h.items : [];
    const stored = Array.isArray(h.storage) ? h.storage : [];
    for (const x of placed) { x.tile = -1; stored.push(x); }
    h.items = []; h.storage = stored;
    for (const f of Object.keys(HOUSE_DEFAULT_ATTRS)) h[f] = fresh[f];
    h.name = 0;
    h.moveCooldownUntil = now() + 48 * 3600;
  }
  if (p) p.dirty = true;
  return true;
}
function houseMovingMs(h) {
  if (!h || !h.moving || typeof h.moving !== 'object') return 0;
  return Math.max(0, (Math.trunc(Number(h.moving.readyAt) || 0) - now()) * 1000);
}
// פריט בית בצורת הלקוח (kr): id ייחודי, itemId מהקטלוג, מיקום, ימים ויישור
function houseItemView(x) {
  return {
    id: Math.trunc(Number(x.id) || Number(x.instanceId) || 0),
    itemId: Math.trunc(Number(x.itemId) || 0),
    tile: Math.trunc(Number(x.tile) || 0),
    daysLeft: Math.max(0, Math.trunc(Number(x.daysLeft) || 0)),
    align: !!x.align
  };
}
// צמח בבית בצורת הלקוח (Ar): הלקוח מציג "שניות שצמח" (grow) ו"שניות מאז השקיה" (sinceWater),
// והצמח גדל רק כל עוד הוא מושקה (חלון של waterMinutes דקות אחרי כל השקיה). כל הזמנים בשניות.
function plantMaxSec(plant) {
  return Math.max(1, Math.trunc(Number(plant && plant.maxAgeMinutes) || 1)) * 60;
}
function plantWaterSec(plant) {
  return Math.max(1, Math.trunc(Number(plant && plant.waterMinutes) || 1)) * 60;
}
// צוברים זמן צמיחה רק לתוך חלון ההשקיה הנוכחי (מרגע ההשקיה/השתילה ועד waterMinutes דקות)
function plantAccrue(x, plant, at) {
  const t = Math.trunc(Number(at) || now());
  const maxSec = plantMaxSec(plant);
  const wetSec = plantWaterSec(plant);
  const planted = Math.trunc(Number(x.plantedAt) || t);
  if (!Number(x.plantedAt)) x.plantedAt = planted;
  if (x.grownSec == null) {
    // צמחים ממסד מגרסה קודמת (בלי מעקב): ההתקדמות לפי הזמן שחלף מהשתילה
    x.grownSec = Math.max(0, Math.min(maxSec, t - planted));
    x.accruedAt = t;
    x.wateredAt = Math.trunc(Number(x.wateredAt) || 0);
    return x;
  }
  let acc = Math.trunc(Number(x.accruedAt) || planted);
  if (acc > t) acc = t;
  const base = Math.trunc(Number(x.wateredAt) || 0) || planted;
  const wetEnd = base + wetSec;
  const from = Math.max(acc, base);
  const to = Math.min(t, wetEnd);
  const cur = Math.max(0, Math.min(maxSec, Math.trunc(Number(x.grownSec) || 0)));
  x.grownSec = to > from ? Math.min(maxSec, cur + (to - from)) : cur;
  x.accruedAt = t;
  return x;
}
function plantGrowOf(x, plant) {
  plantAccrue(x, plant);
  return Math.max(0, Math.min(1, Math.trunc(Number(x.grownSec) || 0) / plantMaxSec(plant)));
}
// שניות צמיחה להצגה בלקוח (grow)
function plantGrowSec(x, plant) {
  return Math.max(0, Math.min(plantMaxSec(plant), Math.trunc(Number(x.grownSec) || 0)));
}
// האם הצמח כבר הושק פעם אחת
function plantWatered(x) { return Math.trunc(Number(x.wateredAt) || 0) > 0; }
// שניות מאז ההשקיה האחרונה (או מאז השתילה אם טרם הושק)
function plantSinceWaterSec(x, at) {
  const t = Math.trunc(Number(at) || now());
  const w = Math.trunc(Number(x.wateredAt) || 0);
  const base = w || Math.trunc(Number(x.plantedAt) || t);
  return Math.max(0, t - base);
}
// שכבה (location) של פריט בית: 9=קיר, 10=תקרה, 11=רצפה, 14=בבית; 1-6 = מאפייני בית
function houseEntryLocation(x) {
  if (!x) return 0;
  const n = Math.trunc(Number(x.location) || 0);
  if (n) return n;
  const def = HOUSE_ITEMS.get(Math.trunc(Number(x.itemId) || 0));
  return def ? Math.trunc(Number(def.location) || 0) : 0;
}
// דקות מאז ההשקיה האחרונה (להתראות הבית)
function plantSinceWater(x) { return Math.floor(plantSinceWaterSec(x) / 60); }
function plantAlive(x, plant) {
  if (x.alive === false) return false;
  const maxNoWater = Math.max(1, Math.trunc(Number(plant && plant.maxNoWaterMinutes) || 1440));
  const waterMinutes = Math.max(1, Math.trunc(Number(plant && plant.waterMinutes) || 1));
  return plantSinceWaterSec(x) <= (maxNoWater + waterMinutes) * 60;
}
function housePlantView(x, i) {
  const plant = HOUSE_PLANTS.get(Math.trunc(Number(x.plantId) || 0)) || {};
  plantAccrue(x, plant);
  return {
    id: Math.trunc(Number(x.id) || (i + 1)),
    plantId: Math.trunc(Number(x.plantId) || 0),
    tile: Math.trunc(Number(x.tile) || 0),
    grow: plantGrowSec(x, plant),
    sinceWater: plantSinceWaterSec(x),
    alive: plantAlive(x, plant),
    extra: Math.trunc(Number(x.extra) || 0)
  };
}
// התראות הבית (הפעמון): שתילים מוכנים לקציר, שתילים שצריכים השקיה ושדרוגים שהסתיימו
function houseNotesFor(p) {
  const notes = [];
  const h = p && p.house;
  if (!h) return notes;
  const plants = Array.isArray(h.plants) ? h.plants : [];
  for (const plant of plants) {
    const def = HOUSE_PLANTS.get(Math.trunc(Number(plant.plantId) || 0)) || {};
    if (!plantAlive(plant, def)) continue;
    const tile = Math.trunc(Number(plant.tile) || 0);
    const plantId = Math.trunc(Number(plant.plantId) || 0);
    if (plantGrowOf(plant, def) >= 1) {
      notes.push({ key: 'ready:' + plant.id, kind: 'ready', tile, plantId });
    } else if (plantSinceWater(plant) >= Math.max(1, Math.trunc(Number(def.waterMinutes) || 1))) {
      notes.push({ key: 'water:' + plant.id, kind: 'water', tile, plantId });
    }
  }
  const done = Array.isArray(h.upgradeDoneNotes) ? h.upgradeDoneNotes : [];
  for (const u of done) {
    const what = String((u && u.what) || '');
    if (what !== 'electric' && what !== 'garden') continue;
    const level = Math.max(1, Math.trunc(Number(u && u.level) || 1));
    notes.push({ key: 'upgrade:' + what + ':' + level, kind: 'upgrade', what, level });
  }
  return notes;
}
function pushHouseStateToOthers(p, owner) {
  const o = owner || p;
  if (!o || !o.house) return;
  const st = houseState(o);
  const targets = new Set(houseMemberPlayers(o.playerId));
  if (p) targets.add(p);   // גם השחקן שביצע את הפעולה מקבל את המצב המעודכן (הלקוח מצייר לפי ev.house.state)
  for (const q of targets) {
    if (!q || !q.conn) continue;
    sendFrame(q.conn, { t: 'ev.house.state', d: { house: st } });
  }
}
function pushHouseNotes(p) {
  if (p && p.conn) sendFrame(p.conn, { t: 'ev.house.notes', d: { notes: houseNotesFor(p) } });
}

// ניקוי מצב בית שנשמר בעבר: מזהי פריטים ייחודיים, מאפייני בית תקינים ואריחי גינה חופשיים
// פריטי לבוש שנשמרו בטעות במחסנית הבית (גרסה קודמת של storage.move) — מוחזרים לתיק במשבצת מחסן
function recoverClothesFromHouseStorage(p) {
  if (!p || !p.house || !Array.isArray(p.house.storage)) return false;
  let changed = false;
  const keep = [];
  for (const e of p.house.storage) {
    const itemId = Math.trunc(Number(e && e.itemId) || 0);
    if (itemId > 0 && HOUSE_ITEMS.has(itemId)) { keep.push(e); continue; }
    const meta = itemMeta(itemId);
    if (!meta) { keep.push(e); continue; }
    const inv = Number(meta.inv) || 0;
    const acc = inv === 1;
    const base = acc ? 1000 : 0;
    const used = new Set((p.bag || []).map((b) => Number(b.slotId) || 0));
    let slot = 0;
    for (let x = base + 100; x <= base + 999; x++) if (!used.has(x)) { slot = x; break; }
    if (!slot) for (let x = base + 1; x <= base + 99; x++) if (!used.has(x)) { slot = x; break; }
    if (!slot) { keep.push(e); continue; }
    p.bag.push({ slotId: slot, itemId, itemType: meta.type, ordinal: meta.ordinal, inventoryType: inv, equipped: false, daysLeft: Math.max(0, Math.trunc(Number(e.daysLeft) || 0)) });
    changed = true;
  }
  if (changed) p.house.storage = keep;
  return changed;
}
function normalizeHouse(p) {
  const h = p.house;
  if (!h || typeof h !== 'object') return false;
  const before = JSON.stringify(h);
  if (!Math.trunc(Number(h.ageAt) || 0)) h.ageAt = now();
  if (!(Number(h.age) >= 1)) h.age = 1;
  // דגל חלון הברכה (2026-12-21): בית ותיק (גיל 2+) או בית עם סימני שימוש — הבעלים כבר נכנס וראה את החלון
  if (h.welcomed === undefined || h.welcomed === null) {
    const used = (Array.isArray(h.items) && h.items.length > 0) || (Array.isArray(h.plants) && h.plants.length > 0)
      || (Array.isArray(h.storage) && h.storage.length > 0) || Number(h.size) === 2
      || Math.trunc(Number(h.electricDays) || 0) > 0 || Math.trunc(Number(h.gardenDays) || 0) > 0
      || Math.trunc(Number(h.electricLevel) || 1) > 1 || Math.trunc(Number(h.gardenLevel) || 1) > 1 || !!h.moving;
    h.welcomed = (houseAge(h) >= 2 || used) ? 1 : 0;
  } else h.welcomed = h.welcomed ? 1 : 0;
  // מאפייני הבית: אם חסר או לא תקין — ברירת המחדל כמו בייצור (רצפה, קירות, טפט, גג, חלון, צבע קיר)
  for (const loc of Object.keys(HOUSE_ATTR_FIELD)) {
    const field = HOUSE_ATTR_FIELD[loc];
    const v = Math.trunc(Number(h[field]) || 0);
    const def = v > 0 ? HOUSE_ITEMS.get(v) : null;
    if (!def || Math.trunc(Number(def.location) || 0) !== Number(loc)) h[field] = HOUSE_DEFAULT_ATTRS[field] || 0;
  }
  // שם הבית: הלקוח מייצר שם ממספר הבית — בייצור זה מספר השחקן
  if (!(Number(h.name) > 0)) h.name = p.playerId;
  // התקדמות שדרוגי חשמל וגינון לאורך זמן (ימים שנותרו עד עליית הדרגה) + השלמת מעבר ירח שהבשיל
  houseAdvance(h);
  if (h.moving) houseAdvanceMove(p);
  if (Math.trunc(Number(h.electricDays) || 0) <= 0) { h.electricDays = 0; h.electricDaysAt = 0; }
  if (Math.trunc(Number(h.gardenDays) || 0) <= 0) { h.gardenDays = 0; h.gardenDaysAt = 0; }
  // גודל הבית: שלב 1 או 2 בלבד (שדרוג גודל הוא 1→2, לא החלפת סוג)
  h.size = Number(h.size) === 2 ? 2 : 1;
  // סוג בית תקין
  if (!HOUSE_TYPES.some((t) => Number(t.id) === Number(h.type))) h.type = Number((HOUSE_TYPES[0] || { id: 1 }).id);
  // רמות חשמל וגינה בטווח הטבלאות
  {
    let elMax = 1; for (const l of HOUSE_ELECTRIC) elMax = Math.max(elMax, Math.trunc(Number(l.id) || 1));
    let glMax = 1; for (const l of HOUSE_GARDEN) glMax = Math.max(glMax, Math.trunc(Number(l.id) || 1));
    h.electricLevel = Math.min(elMax, Math.max(1, Math.trunc(Number(h.electricLevel) || 1)));
    h.gardenLevel = Math.min(glMax, Math.max(1, Math.trunc(Number(h.gardenLevel) || 1)));
  }
  // פריטי בית: שדרוג מגרסה קודמת שהכפילה פריטים גם ב-items וגם ב-storage,
  // והפרדה נכונה: items = פריטים מוצבים (tile>=0), storage = פריטים במחסנית (tile=-1)
  const attrLoc = new Set(Object.keys(HOUSE_ATTR_FIELD).map((x) => Number(x)));
  const entries = new Map();
  for (const list of [Array.isArray(h.items) ? h.items : [], Array.isArray(h.storage) ? h.storage : []]) {
    for (const x of list) {
      if (!x || typeof x !== 'object') continue;
      const id = Math.trunc(Number(x.id) || Number(x.instanceId) || 0);
      if (!id) continue;
      const itemId = Math.trunc(Number(x.itemId) || 0);
      const def = HOUSE_ITEMS.get(itemId);
      if (!def) continue;
      const loc = Math.trunc(Number(def.location) || 0);
      if (attrLoc.has(loc)) continue;   // מאפיין חי בשדה הבית עצמו, לא ברשימת הפריטים
      let tile = Math.trunc(Number(x.tile) || 0);
      if (!Number.isFinite(tile) || tile < 0 || tile > 9999) tile = -1;
      const e = Object.assign({}, x, {
        id, instanceId: id, itemId, type: Math.trunc(Number(def.type) || 0), ordinal: Math.trunc(Number(def.ordinal) || 0),
        location: loc, tile, align: !!x.align, daysLeft: Math.max(0, Math.trunc(Number(x.daysLeft) || 0))
      });
      const cur = entries.get(id);
      if (!cur || (tile >= 0 && Number(cur.tile) < 0)) entries.set(id, e);
    }
  }
  h.items = []; h.storage = [];
  for (const e of entries.values()) { if (e.tile >= 0) h.items.push(e); else h.storage.push(e); }
  if (!Array.isArray(h.plants)) h.plants = [];
  return before !== JSON.stringify(h);
}
const HOUSE_AGE_SENT = new WeakMap();
function houseAgeTransitioned(p) {
  if (!p || !p.house) return false;
  const age = houseAge(p.house);
  const previous = HOUSE_AGE_SENT.get(p);
  HOUSE_AGE_SENT.set(p, age);
  return previous !== undefined && previous !== age;
}
function houseState(p) {
  const h = p.house || newHouse(1);
  if (p.house) {
    if (houseAdvance(h)) p.dirty = true;
    if (houseAdvanceMove(p)) p.dirty = true;
  }
  const plants = Array.isArray(h.plants) ? h.plants : [];
  const items = Array.isArray(h.items) ? h.items : [];
  const age = houseAge(h);
  HOUSE_AGE_SENT.set(p, age);
  return {
    owner: p.playerId, ownerName: p.username, type: h.type, size: h.size, age,
    electricLevel: h.electricLevel, electricDays: h.electricDays, gardenLevel: h.gardenLevel, gardenDays: h.gardenDays,
    roof: h.roof || 0, wallColor: h.wallColor || 0, wallpaper: h.wallpaper || 0, walls: h.walls || 0,
    window: h.window || 0, floor: h.floor || 0,
    name: (Number(h.name) > 0 ? Number(h.name) : p.playerId), locked: !!h.locked, visitors: h.visitors || 0, premiumLost: h.premiumLost || 0,
    items: items.map(houseItemView), plants: plants.map(housePlantView)
  };
}

function dayStamp() { return israelToday(); }
// FIX(2026-12-20 alan fixround3, w8a item9): Israel calendar helpers — every
// daily boundary (DQ progress, claims, eco.days) is the Asia/Jerusalem day.
function israelDateOf(ms) { try { return new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }); } catch (e) { return new Date(ms).toISOString().slice(0, 10); } }
function israelDayStartMs(t) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(t));
  const g = (k) => Number(parts.find((x) => x.type === k).value);
  const into = (((g('hour') % 24) * 3600 + g('minute') * 60 + g('second')) * 1000) + (t % 1000);
  return t - into;
}
function nextIsraelMidnightMs() {
  const t = Date.now();
  const start = israelDayStartMs(t);
  let cand = israelDayStartMs(start + 86400000 + 3600000);
  if (cand <= t) cand += 86400000;
  return cand;
}
function currentMove(p) {
  const m = p.move;
  if (!m) return null;
  if (Date.now() > m.startedAt + m.durationMs + 1500) return null;
  return m;
}
// גישת פרמיום: חלוצים וסיירים מקבלים גישה לפריטי פרמיום ולחנויות החלוצים
function hasPremiumAccess(p) {
  if (!p) return false;
  if (p.badge && p.badge.premium) return true;
  if ((p.pioneerDays | 0) > 0) return true;   // ימי חלוץ = גישת פרמיום (נשמר ב-DB)
  if ((p.rangerLevel | 0) > 0) return true;
  if ((p.pioneer | 0) > 0 && db.prepare('SELECT 1 FROM pioneer_legacy_access WHERE account_id=?').get(p.playerId)) return true;
  return false;
}
function badgeOf(p) {
  const b = p.badge || {};
  return { mod: !!p.mod, ranger: p.rangerLevel | 0, premium: !!b.premium, image: b.image | 0, mood: b.mood | 0, color: b.color | 0 };
}
function playerView(p) {
  const v = { playerId: p.playerId, username: p.username, x: Math.round(p.x), y: Math.round(p.y), move: currentMove(p), outfit: p.outfit, badge: badgeOf(p), level: p.level };
  if (p.status != null) v.status = p.status;
  if (p.uv) v.uv = p.uv;
  return v;
}
function cardOf(p) {
  const b = p.badge || {};
  return { playerId: p.playerId, username: p.username, level: p.level, leadership: p.leadership | 0, seniority: seniorityInfo(p.seniorityDays).gen, mod: !!p.mod, ranger: p.rangerLevel | 0, premium: !!b.premium, image: b.image | 0, mood: b.mood | 0, color: b.color | 0 }; // FIX(2026-12-21 alan friendsfix): was hardcoded — friends always rendered with the default card
}
function roomDef(roomId) {
  const local = ROOMS[roomId];
  const prod = ROOMS_PROD[roomId];
  if (!local && !prod) return null;
  const base = local || { roomId: String(roomId), doors: [], info: { sound: '', maxTrash: 5 }, npcs: [], spawn: [480, 420] };
  if (!prod || prod.error) return base;
  const localById = new Map((base.doors || []).map((d) => [d.id, d]));
  const doors = (prod.doors && prod.doors.length)
    ? prod.doors.map((d) => {
        const l = localById.get(d.id);
        return { id: d.id, to: d.toRoomId ? String(d.toRoomId) : null, open: !!d.open, entrance: l ? l.entrance : null };
      })
    : base.doors;
  return Object.assign({}, base, { doors, info: prod.info || base.info, npcs: (prod.npcs && prod.npcs.length) ? prod.npcs : base.npcs });
}

// ---- אכיפת גבולות וגבלות חדר/פריטים בצד השרת ----
const ROOM_GRIDS = new Map();
function roomGrid(roomId) {
  const key = String(roomId == null ? '' : roomId);
  if (ROOM_GRIDS.has(key)) return ROOM_GRIDS.get(key);
  const raw = ROOM_GRIDS_DATA[key];
  let built = null;
  if (raw && Array.isArray(raw.grid) && raw.cols > 0 && raw.rows > 0 && raw.tile > 0) {
    const cols = raw.cols | 0, rows = raw.rows | 0;
    const base = new Uint8Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      const line = typeof raw.grid[r] === 'string' ? raw.grid[r] : '';
      for (let c = 0; c < cols; c++) if (line.charCodeAt(c) === 49) base[r * cols + c] = 1;
    }
    const restricted = (Array.isArray(raw.restricted) ? raw.restricted : []).map((a) => {
      const cells = new Uint8Array(cols * rows);
      const rowsA = Array.isArray(a.grid) ? a.grid : [];
      for (let r = 0; r < Math.min(rows, rowsA.length); r++) {
        const line = typeof rowsA[r] === 'string' ? rowsA[r] : '';
        for (let c = 0; c < Math.min(cols, line.length); c++) if (line.charCodeAt(c) === 49) cells[r * cols + c] = 1;
      }
      return { name: String(a.name || ''), roles: new Set((a.roles || []).map(String)), players: new Set((a.players || []).map((x) => String(x).toLowerCase())), cells };
    });
    built = { cols, rows, tile: Number(raw.tile), x0: Number(raw.x0), startY: Number(raw.startY), base, restricted, doors: raw.doors || {}, bins: Array.isArray(raw.bins) ? raw.bins : [], games: Array.isArray(raw.games) ? raw.games : [] };
  }
  ROOM_GRIDS.set(key, built);
  return built;
}
function roleSetFor(p) {
  const roles = new Set();
  if (!p) return roles;
  const mod = !!p.mod;
  const ranger = p.rangerLevel | 0;
  if (mod) roles.add('mod');
  if (ranger > 0) roles.add('ranger');
  const lvl = mod ? Math.max(5, ranger) : ranger;
  if (lvl >= 2) roles.add('green');
  if (lvl >= 3) roles.add('ranger1');
  if (lvl >= 4) roles.add('ranger2');
  if (lvl >= 5) roles.add('minimod');
  if (hasPremiumAccess(p)) roles.add('premium');
  return roles;
}
function restrictedAllows(zone, p) {
  if (!zone) return true;
  if (zone.players && p && p.username && zone.players.has(String(p.username).toLowerCase())) return true;
  if (!zone.roles || !zone.roles.size) return false;
  const roles = roleSetFor(p);
  for (const r of zone.roles) if (roles.has(r)) return true;
  return false;
}
function gridPointAllowed(grid, p, x, y) {
  if (!grid) return true;
  const c = Math.floor((Number(x) - grid.x0) / grid.tile);
  const r = Math.floor((Number(y) - grid.startY) / grid.tile);
  if (!Number.isFinite(c) || !Number.isFinite(r) || c < 0 || r < 0 || c >= grid.cols || r >= grid.rows) return false;
  const idx = r * grid.cols + c;
  if (!grid.base[idx]) return false;
  for (const z of grid.restricted) if (z.cells[idx] && !restrictedAllows(z, p)) return false;
  return true;
}
function roomReachable(roomId, p, fromX, fromY, toX, toY) {
  const grid = roomGrid(roomId);
  if (!grid) return true;
  if (!gridPointAllowed(grid, p, toX, toY)) return false;
  const tc = Math.floor((Number(toX) - grid.x0) / grid.tile);
  const tr = Math.floor((Number(toY) - grid.startY) / grid.tile);
  const sc = Math.floor((Number(fromX) - grid.x0) / grid.tile);
  const sr = Math.floor((Number(fromY) - grid.startY) / grid.tile);
  const startOk = Number.isFinite(sc) && Number.isFinite(sr) && sc >= 0 && sr >= 0 && sc < grid.cols && sr < grid.rows && gridPointAllowed(grid, p, fromX, fromY);
  if (!startOk) return true; // מיקום לא תקין (שמירה ישנה/כניסה) — מאפשרים תנועה למשבצת חוקית
  if (sc === tc && sr === tr) return true;
  const visited = new Uint8Array(grid.cols * grid.rows);
  const queue = [sr * grid.cols + sc];
  visited[queue[0]] = 1;
  for (let qi = 0; qi < queue.length; qi++) {
    const cur = queue[qi];
    const c = cur % grid.cols, r = (cur / grid.cols) | 0;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const nc = c + dc, nr = r + dr;
      if (nc < 0 || nr < 0 || nc >= grid.cols || nr >= grid.rows) continue;
      const ni = nr * grid.cols + nc;
      if (visited[ni]) continue;
      const cellX = grid.x0 + (nc + 0.5) * grid.tile;
      const cellY = grid.startY + (nr + 0.5) * grid.tile;
      if (!gridPointAllowed(grid, p, cellX, cellY)) continue;
      if (dr && dc) {
        if (!gridPointAllowed(grid, p, grid.x0 + (c + dc + 0.5) * grid.tile, cellY)) continue;
        if (!gridPointAllowed(grid, p, cellX, grid.startY + (r + dr + 0.5) * grid.tile)) continue;
      }
      visited[ni] = 1;
      if (nc === tc && nr === tr) return true;
      queue.push(ni);
    }
  }
  return false;
}
function roomIsInactive(roomId) {
  const key = String(roomId == null ? '' : roomId);
  const local = ROOMS[key];
  if (local && local.active === false) return true;
  const prod = ROOMS_PROD[key];
  if (prod && !prod.error && prod.active === false) return true;
  if (roomDynamicInactive(key)) return true;
  return false;
}
function doorReachPoint(roomId, door) {
  const grid = roomGrid(roomId);
  if (grid && grid.doors && door && grid.doors[String(door.id)]) return grid.doors[String(door.id)];
  if (door && Array.isArray(door.entrance)) return door.entrance;
  return null;
}
function doorArrival(p, roomId, door, at = Date.now()) {
  const point = doorReachPoint(roomId, door);
  if (!point) return { reached: true, wait: 0 };
  const grid = roomGrid(roomId);
  const radius = grid?.doors?.[String(door.id)] ? 60 : 165;
  const distance = (x, y) => Math.hypot(x - point[0], y - point[1]);
  const move = p.move;
  if (!move || at >= move.startedAt + move.durationMs) {
    return { reached: distance(p.x, p.y) <= radius, wait: 0 };
  }
  const progress = Math.max(0, (at - move.startedAt) / Math.max(1, move.durationMs));
  const x = move.fromX + (move.toX - move.fromX) * progress;
  const y = move.fromY + (move.toY - move.fromY) * progress;
  const reached = distance(x, y) <= radius;
  const headingHere = distance(move.toX, move.toY) <= radius;
  return { reached, wait: !reached && headingHere ? move.startedAt + move.durationMs - at : 0 };
}
function playerDaysPlayed(p) {
  const created = Math.floor((Date.parse((p && p.account && p.account.created_at) || '') || 0) / 1000);
  return created ? Math.max(0, Math.floor((now() - created) / 86400)) : 0;
}
function itemRequirementsMet(p, meta, opts) {
  if (!p || !meta) return true;
  const o = opts || {};
  if (meta.noLimits) return true;
  const acc = p.account || {};
  if (Number(meta.gender) > 0 && (Number(acc.gender) || 1) !== Number(meta.gender)) return false;
  if (Math.max(1, p.level | 0) < Math.max(1, Number(meta.level) || 1)) return false;
  if (Math.max(0, p.leadership | 0) < Math.max(0, Number(meta.leadership) || 0)) return false;
  const sd = Math.max(0, Math.trunc(Number(acc.seniority_days != null ? acc.seniority_days : p.seniorityDays) || 0));
  if (seniorityInfo(sd).gen < Math.max(1, Number(meta.seniority) || 1)) return false;
  if (!o.skipPioneer && Math.max(0, p.pioneer | 0) < Math.max(0, Number(meta.pioneer) || 0)) return false;
  const minDays = Math.max(0, Number(meta.minDays) || 0);
  if (minDays > 0 && playerDaysPlayed(p) < minDays) return false;
  if (Number(meta.premium) && !hasPremiumAccess(p)) return false;
  return true;
}

// ---- שערי אזורים: פריטים נדרשים לכניסה (מתוך נתוני העולם של Origins) ----
const AREA_GATES = [
  { name: 'הבקעה הפרהיסטורית של מקזאורוס', rooms: ['901'], items: [666], wear: true, back: '101' },
  { name: 'החדר הסודי של החלוצים', rooms: ['116'], items: [12001], wear: true, back: '101' },
  { name: 'מכרות המינרלים של פאמפ פאמפ', rooms: ['330', '332'], items: [501, 376], wear: false, back: '303' },
  { name: 'אקולונה', rooms: ['301', '302', '303', '304', '305', '321', '307', '306', '308', '334', '331', '320', '333', '316', '317', '318', '319'], items: [501], wear: false, back: '115' },
  { name: 'אקולופוליס', rooms: ['701', '702', '703', '704'], items: [1248], wear: true, back: '103' },
];
const GATE_BY_ROOM = new Map();
for (const g of AREA_GATES) for (const rid of g.rooms) GATE_BY_ROOM.set(String(rid), g);
function gateForRoom(roomId) { return GATE_BY_ROOM.get(String(roomId == null ? '' : roomId)) || null; }
// חדרי חלוצים (pioneers:true מנתוני Origins) — נדרשת חברות חלוץ פעילה
const PIONEER_ROOMS = new Set(['116', '302', '304', '305', '321', '307', '306', '308', '334', '330', '331', '332', '320', '333', '316', '317', '702', '703', '704']);
function isPioneerPlayer(p) { return !!(p && (p.pioneerDays | 0) > 0); }
function pioneerBlocked(p, roomId) { return PIONEER_ROOMS.has(String(roomId == null ? '' : roomId)) && !isPioneerPlayer(p); }
function playerHasGateItem(p, itemId, wear) {
  const bag = p && Array.isArray(p.bag) ? p.bag : [];
  for (const b of bag) {
    if (Number(b.itemId) !== Number(itemId)) continue;
    if (wear) { if (b.equipped) return true; }
    else return true;
  }
  return false;
}
function gateCheck(p, roomId, fromRoomId) {
  const gate = gateForRoom(roomId);
  if (!gate || !p) return null;
  if (fromRoomId != null && fromRoomId !== '' && gateForRoom(fromRoomId) === gate) return null;
  for (const itemId of gate.items) {
    if (!playerHasGateItem(p, itemId, !!gate.wear)) return { gate, itemId, mustEquip: !!gate.wear };
  }
  return null;
}
function sendRoomGateDenied(c, seq, roomId, miss) {
  try {
    sendFrame(c, { t: 'ev.self.roomLimit', d: { roomId: String(roomId), level: 0, leadership: 0, pioneer: 0, seniority: 0, item: Number(miss.itemId) || 0, mustEquip: !!miss.mustEquip } });
  } catch (e) {}
  return sendErr(c, seq, 'ROOM_LOCKED');
}
// אם שחקן נמצא כרגע בחדר שדורש פריט/חלוצים והוא לא עומד בדרישה — מחזירים אותו לחדר שממנו נכנסים לאזור
function ejectLockedRoom(p) {
  if (!p || !p.conn || !p.roomId) return false;
  const roomId = String(p.roomId);
  const gate = gateForRoom(roomId);
  let back = null;
  if (pioneerBlocked(p, roomId)) back = gate && gate.back ? String(gate.back) : HOME_ROOM;
  else if (gate) {
    for (const itemId of gate.items) {
      if (!playerHasGateItem(p, itemId, !!gate.wear)) { back = String(gate.back || HOME_ROOM); break; }
    }
  }
  if (!back && peaksZoneOf(roomId) && !peaksEntryAllowed(p, roomId)) back = HOME_ROOM;
  if (!back) return false;
  if (!roomDef(back) || back === roomId) back = HOME_ROOM;
  if (back === roomId) return false;
  const from = roomId;
  leaveRoom(p, 'teleport', back);
  enterRoom(p, back);
  const frame = { t: 'ev.player.joined', d: playerView(p), how: 'teleport', from: String(from) };
  broadcastVisible(back, p, frame);
  broadcastPet(p);
  recycleNotifyRoom(back, p);
  try { sendFrame(p.conn, { t: 'ev.room.moved', d: { room: snapshot(back, p), reason: 'teleport' } }); } catch (e) {}
  persist(p);
  return true;
}

function snapshot(roomId, viewer) {
  const def = roomDef(roomId) || { doors: [], info: { sound: '', maxTrash: 5 } };
  const list = [];
  for (const p of roomSet(roomId)) { if (!viewer || presenceVisible(viewer, p)) list.push(playerView(p)); }
  return {
    roomId: String(roomId),
    players: list,
    doors: (def.doors || []).map((d) => ({ id: d.id, toRoomId: d.to == null ? '' : String(d.to), open: !!d.open })),
    info: def.info || { sound: '', maxTrash: 5 }
  };
}

function sendFrame(c, obj) { if (c.ws.open) c.ws.send(JSON.stringify(obj)); }
const sendOk = (c, seq, d) => {
  const payload = d || {};
  // שמירת תשובה לבקשות אידמפוטנטיות, כדי שניתן יהיה לחזור עליהן בבטוח
  if (c.idemKey) IDEM_CACHE.set(c.idemKey, { d: payload, at: Date.now() });
  sendFrame(c, { t: 'ok', re: seq, d: payload });
};
const sendErr = (c, re, code, extra) => sendFrame(c, Object.assign({ t: 'err', re: re == null ? null : re, code }, extra || {}));
function broadcast(roomId, except, obj) {
  for (const p of roomSet(roomId)) {
    if (p === except || !p.conn) continue;
    sendFrame(p.conn, obj);
  }
}
// FIX(2026-12-21 alan tutorial-isolation): ההדרכה מתנהלת בתוך החדרים הרגילים
// (חדר הבית 101), ולכן שחקן שבהדרכה ושחקן רגיל באותו חדר לא צריכים לראות זה את
// זה כלל — ההפרדה לפי מצב ההדרכה, לא לפי החדר. הסוכן הוא דמות מתוסרטת וגלוי
// לכולם תמיד, כמו NPC.
function inTutorial(p) { return !!p && !p.tutorialDone; }
function presenceVisible(viewer, other) {
  if (!viewer || !other || viewer === other) return true;
  if (viewer.isAgent || other.isAgent) return true;
  return inTutorial(viewer) === inTutorial(other);
}
function broadcastVisible(roomId, subject, obj, except) {
  const ex = except === undefined ? subject : except;
  for (const q of roomSet(roomId)) {
    if (q === ex || !q.conn) continue;
    if (!presenceVisible(q, subject)) continue;
    sendFrame(q.conn, obj);
  }
}
// סנכרון נוכחות כשהמצב של שחקן התהפך (למשל סיום הדרכה): מי שנהיה גלוי הדדית —
// מחליפים joined (+חיות), מי שנהיה נסתר הדדית — מחליפים left, בלי שינוי חדר.
function resyncPresence(p, wasInTutorial) {
  if (!p || !p.roomId) return;
  if (wasInTutorial === inTutorial(p)) return;
  for (const q of roomSet(p.roomId)) {
    if (q === p || !q.conn) continue;
    const wasVisible = q.isAgent || (inTutorial(q) === wasInTutorial);
    const nowVisible = presenceVisible(p, q);
    if (nowVisible && !wasVisible) {
      if (p.conn) sendFrame(p.conn, { t: 'ev.player.joined', d: playerView(q) });
      sendFrame(q.conn, { t: 'ev.player.joined', d: playerView(p) });
      const pet = q.pets && q.pets.length ? q.pets[0] : null;
      if (pet && q.petVisible !== false && p.conn) sendFrame(p.conn, { t: 'ev.pet.room', d: { pets: [{ playerId: q.playerId, pet: petDisplay(pet) }] } });
    } else if (wasVisible && !nowVisible) {
      if (p.conn) sendFrame(p.conn, { t: 'ev.player.left', d: { playerId: q.playerId } });
      sendFrame(q.conn, { t: 'ev.player.left', d: { playerId: p.playerId } });
    }
  }
  broadcastPet(p);
}

// ---- חיה בעולם: נתוני תצוגה ללקוח (vars[37]) ואירועי ev.pet.*
function petDisplay(pet) {
  if (!pet) return null;
  return {
    animalId: Math.trunc(Number(pet.animalId) || 0),
    typeLevel: Math.max(1, Math.trunc(Number(pet.typeLevel) || 1)),
    size: Math.min(5, Math.max(1, Math.trunc(Number(pet.size) || 1)))
  };
}
// משתנה 37 של השחקן: מזהה החיה, הרמה והגודל
function petVar(p) {
  const pet = p.pets && p.pets.length ? p.pets[0] : null;
  if (!pet || p.petVisible === false) return '0';
  const d = petDisplay(pet);
  return JSON.stringify({ 0: d.animalId, 1: d.typeLevel, 3: d.size });
}
// שליחת החיה של השחקן לחדר
function broadcastPet(p) {
  const pet = p.pets && p.pets.length ? p.pets[0] : null;
  if (!pet || p.petVisible === false) return;
  const d = petDisplay(pet);
  if (!p.roomId) return;
  broadcastVisible(p.roomId, p, { t: 'ev.pet.room', d: { pets: [{ playerId: p.playerId, pet: d }] } }, null);
}
function enterRoom(p, roomId, pos) {
  // כניסה לחדר רגיל מסיימת נוכחות בתוך בית: מנקים את הדגל ומודיעים לשאר חברי הבית
  if (p.inHouse) {
    const hid = p.inHouse;
    p.inHouse = 0; p.editing = false;
    for (const q of houseMemberPlayers(hid)) {
      if (q.playerId === p.playerId || !q.conn) continue;
      sendFrame(q.conn, { t: "ev.house.left", d: { playerId: p.playerId, how: "gone" } });
    }
  }
  const def = ROOMS[roomId];
  p.roomId = roomId;
  if (Array.isArray(pos)) { p.x = pos[0]; p.y = pos[1]; }
  else if (pos === undefined) { if (def && def.spawn) { p.x = def.spawn[0]; p.y = def.spawn[1]; } }
  p.move = null;
  roomSet(roomId).add(p);
  p.dirty = true;
  questNpcRoom(p, roomId);
}
function leaveRoom(p, how, to) {
  if (p.throwToken) { const ts = THROW_LIVE.get(p.throwToken) || throwLoad(p.throwToken, p.playerId); if (ts) { if (ts.out && ts.balls) throwRefundBalls(ts); throwCleanup(ts); } p.throwToken = null; } // FIX(2026-12-20 alan fixround1, bingame): leaving/disconnect refunds unthrown items
  const from = p.roomId;
  if (!from) return null;
  roomSet(from).delete(p);
  p.roomId = null;
  const frame = { t: 'ev.player.left', d: { playerId: p.playerId } };
  if (how) frame.how = how;
  if (to != null) frame.to = String(to);
  broadcastVisible(from, p, frame);
  return from;
}

function tutorialTask(id, state) {
  const base = {
    taskId: id, stageId: 1, questId: id === 1 ? 98 : 99, state: state, progress: 0, target: id === 1 ? 0 : 1,
    type: id === 1 ? 0 : 9, gameId: 0, startNpc: 1, endNpc: id === 1 ? 1 : 7, ordinal: 1,
    hidden: false, accumulated: false, item: 0, items: 0, quiz: 0, card: 0, mpTask: 0,
    level: 0, premium: false, priority: 1, groupId: 99, groupType: 0, groupPriority: 1,
    subGroup: id === 1 ? 1 : 2,
    reward: { gold: 400, xp: id === 1 ? 400 : 600, credits: 0, item: 0, card: 0, lead: 0 },
    rewardItem: null, mobile: false
  };
  base.collect = id === 1 ? [] : [{ ord: 1, itemId: 7, qty: 1 }];
  return base;
}

function tutorialTasks(p) {
  const st = p.questStates || (p.questStates = {});
  const stateOf = (id) => {
    const v = st[id];
    if (v == null) return 1;
    if (typeof v === 'number') return v;
    return Number(v.state) || 1;
  };
  return [tutorialTask(1, stateOf(1)), tutorialTask(2, stateOf(2))];
}

function questTask(id) {
  const found = QUEST_BY_TASK_ID.get(Math.trunc(Number(id) || 0));
  if (found) return found;
  return {
    taskId: id, stageId: 0, questId: 0, state: 1, progress: 0, target: 0, type: 0, gameId: 0,
    startNpc: 0, endNpc: 0, ordinal: 0, hidden: false, accumulated: false, item: 0, items: 0,
    quiz: 0, card: 0, mpTask: 0, level: 1, premium: false, priority: 0, groupId: 0, groupType: 0,
    groupPriority: 0, subGroup: 0,
    reward: { gold: 0, xp: 0, credits: 0, item: 0, card: 0, lead: 0 },
    rewardItem: null, collect: [], mobile: false
  };
}

function take(c, name, burst, perSec) {
  const t = Date.now();
  const b = c.buckets[name] || (c.buckets[name] = { tokens: burst, at: t });
  b.tokens = Math.min(burst, b.tokens + ((t - b.at) / 1000) * perSec);
  b.at = t;
  if (b.tokens < 1) return false;
  b.tokens -= 1;
  return true;
}

const HANDLERS = {
  ping(c, seq, d) {
    sendOk(c, seq, { clientTime: Math.floor(Number(d.clientTime) || 0), serverTime: Date.now() });
  },

  'room.join'(c, seq, d) {
    const p = c.player;
    const roomId = String(d.roomId == null ? '' : d.roomId);
    if (!/^[0-9]{1,10}$/.test(roomId)) return sendErr(c, seq, 'BAD_REQUEST');
    if (!roomDef(roomId)) return sendErr(c, seq, 'ROOM_NOT_FOUND');
    if (roomIsInactive(roomId)) return sendErr(c, seq, 'ROOM_INACTIVE');
    if (!peaksEntryAllowed(p, roomId)) return sendErr(c, seq, 'REVENT_DENIED');
    if (p.roomId === roomId) return sendOk(c, seq, snapshot(roomId, p));
    if (pioneerBlocked(p, roomId) && String(roomId) !== String(p.roomId || '')) return sendErr(c, seq, 'ROOM_PREMIUM_ONLY');
    { const gm = gateCheck(p, roomId, p.roomId); if (gm) return sendRoomGateDenied(c, seq, roomId, gm); }
    const from = p.roomId;
    if (from) leaveRoom(p, 'door', roomId);
    enterRoom(p, roomId);
    sendOk(c, seq, snapshot(roomId, p));
    const frame = { t: 'ev.player.joined', d: playerView(p) };
    if (from) { frame.how = 'door'; frame.from = String(from); }
    broadcastVisible(roomId, p, frame);
    broadcastPet(p);
    recycleNotifyRoom(roomId, p);
  },

  'move.request'(c, seq, d) {
    const p = c.player;
    if (!p.roomId) return sendErr(c, seq, 'NOT_IN_ROOM');
    if (!take(c, 'move', 6, 4)) return sendErr(c, seq, 'RATE_LIMITED', { retryAfterMs: 250 });
    const x = Math.round(Number(d.x)), y = Math.round(Number(d.y));
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < WORLD_MIN_X || x > WORLD_MAX_X || y < 0 || y > STAGE_H) return sendErr(c, seq, 'MOVE_UNWALKABLE');
    if (p.roomId && !roomReachable(p.roomId, p, p.x, p.y, x, y)) return sendErr(c, seq, 'MOVE_UNWALKABLE');
    let fx = p.x, fy = p.y;
    if (d.from && Number.isFinite(Number(d.from.x)) && Number.isFinite(Number(d.from.y))) { fx = Math.round(Number(d.from.x)); fy = Math.round(Number(d.from.y)); }
    const run = !!d.run;
    const dist = Math.hypot(x - fx, y - fy);
    const durationMs = Math.max(150, Math.round((dist / (run ? RUN_SPEED : WALK_SPEED)) * 1000));
    const move = { fromX: fx, fromY: fy, toX: x, toY: y, run, startedAt: Date.now(), durationMs, path: [[x, y]] };
    p.x = x; p.y = y; p.move = move; p.dirty = true;
    sendOk(c, seq, { move });
    broadcastVisible(p.roomId, p, { t: 'ev.move', d: { playerId: p.playerId, move } });
  },

  'chat.say'(c, seq, d) {
    const p = c.player;
    if (!p.roomId) return sendErr(c, seq, 'NOT_IN_ROOM');
    { const mm = moderationOf(p.playerId); if (mm && Number(mm.muted_until) > now()) return sendErr(c, seq, 'CHAT_REJECTED'); }
    if (!take(c, 'chat', 5, 0.7)) return sendErr(c, seq, 'RATE_LIMITED', { retryAfterMs: 700 });
    const text = String(d.text == null ? '' : d.text).slice(0, CHAT_MAX);
    if (!text.trim() || CONTROL_RE.test(text)) return sendErr(c, seq, 'CHAT_REJECTED');
    sendOk(c, seq, { text });
    broadcastVisible(p.roomId, p, { t: 'ev.chat', d: { playerId: p.playerId, username: p.username, text, at: Date.now() } });
    // סוכן ההתקדמות עונה על בקשת דוח מצב
    const low = text.toLowerCase();
    if (PROGRESS_WORDS.some((w) => low.indexOf(w) >= 0)) {
      agentReply(p, progressText(p));
    }
  },
  // סוכן ההתקדמות — ממשק מדרגי לשחקן ולמערכת
  'progress.get'(c, seq) {
    const p = c.player;
    sendOk(c, seq, { progress: progressSummary(p), text: progressText(p) });
  },
  'progress.ask'(c, seq) {
    const p = c.player;
    const text = progressText(p);
    agentReply(p, text);
    sendOk(c, seq, { text });
  },

  'door.use'(c, seq, d) {
    const p = c.player;
    if (!p.roomId) return sendErr(c, seq, 'NOT_IN_ROOM');
    if (d.room != null && String(d.room) !== String(p.roomId)) return sendErr(c, seq, 'SUPERSEDED');
    if (!take(c, 'door', 2, 0.5)) return sendErr(c, seq, 'RATE_LIMITED', { retryAfterMs: 500 });
    const def = roomDef(p.roomId);
    const doorId = Number(d.doorId);
    const door = (def.doors || []).find((x) => x.id === doorId);
    if (!door) return sendErr(c, seq, 'DOOR_NOT_FOUND');
    if (!door.open || !door.to) return sendErr(c, seq, 'DOOR_CLOSED');
    if (!peaksEntryAllowed(p, door.to)) return sendErr(c, seq, 'REVENT_DENIED');
    const target = roomDef(door.to);
    if (!target) return sendErr(c, seq, 'ROOM_NOT_FOUND');
    if (roomIsInactive(door.to)) return sendErr(c, seq, 'ROOM_INACTIVE');
    if (pioneerBlocked(p, door.to)) return sendErr(c, seq, 'ROOM_PREMIUM_ONLY');
    { const gm = gateCheck(p, door.to, p.roomId); if (gm) return sendRoomGateDenied(c, seq, door.to, gm); }
    const arrival = doorArrival(p, p.roomId, door);
    if (!arrival.reached) {
      if (arrival.wait > 0) return sendErr(c, seq, 'DOOR_NOT_REACHED', { retryAfterMs: Math.min(1500, arrival.wait) });
      return sendErr(c, seq, 'DOOR_TOO_FAR');
    }
    const from = p.roomId;
    leaveRoom(p, 'door', door.to);
    const back = (target.doors || []).find((x) => String(x.id) === String(door.id) && x.to === from && x.open && Array.isArray(x.entrance))
      || (target.doors || []).find((x) => x.to === from && x.open && Array.isArray(x.entrance));
    enterRoom(p, door.to, back ? back.entrance : undefined);
    sendOk(c, seq, snapshot(door.to, p));
    broadcastVisible(door.to, p, { t: 'ev.player.joined', d: playerView(p), how: 'door', from: String(from) });
    recycleNotifyRoom(door.to, p);
  },

  'inventory.get'(c, seq) {
    const p = c.player;
    sendOk(c, seq, { gold: p.gold, items: inventoryOf(p) });
  },

  'look.set'(c, seq, d) {
    const p = c.player;
    const slots = Array.isArray(d.slots) ? d.slots.map((v) => Number(v)).filter((v) => Number.isInteger(v) && v >= 0 && v <= 1e6).slice(0, 16) : [];
    for (const s of slots) {
      const b = bagSlot(p, s);
      if (!b || b.equipped) continue;
      const meta = itemMeta(b.itemId);
      if (meta && !isStarterItem(b.itemType, b.ordinal) && !itemRequirementsMet(p, meta)) return sendErr(c, seq, 'REQUIREMENTS_NOT_MET');
    }
    const hairSlot = slots.map((s) => bagSlot(p, s)).find((b) => b && b.itemType === 1) || null;
    if (!p.eco || typeof p.eco !== 'object' || Array.isArray(p.eco)) p.eco = {};
    if (!(Number(p.eco.baseHair) > 0)) {
      const hairEquipped = p.bag.some((b) => b.equipped && b.itemType === 1);
      if (!hairEquipped && Number(p.outfit && p.outfit.hair) > 0) p.eco.baseHair = Number(p.outfit.hair);
    }
    // שומרים על סדר המפתחות הקיים של המראה (בדיוק כמו הלקוח) כדי לא לגרום לרינדור כפול/ריצוד בגרירה במלתחה.
    const outfit = Object.assign({}, p.outfit || {});
    if (!(Number(outfit.skin) >= 1 && Number(outfit.skin) <= 10)) outfit.skin = 1;
    if (!Number.isInteger(Number(outfit.eyes)) || Number(outfit.eyes) < 1 || Number(outfit.eyes) > 2) outfit.eyes = 1;
    const parts = new Set();
    for (const s of slots) {
      const b = bagSlot(p, s);
      if (!b) continue;
      const part = PART_BY_TYPE[b.itemType];
      if (part) parts.add(part);
    }
    // חלקים שלא נלבשו מוסרים (השיער נשמר תמיד — הוא אינו פריט בתיק)
    for (const part of Object.values(PART_BY_TYPE)) {
      if (part === 'hair') continue;
      if (!parts.has(part)) delete outfit[part];
    }
    for (const s of slots) {
      const b = bagSlot(p, s);
      if (!b) continue;
      const part = PART_BY_TYPE[b.itemType];
      if (part) outfit[part] = b.ordinal;
    }
    if (hairSlot) outfit.hair = Number(hairSlot.ordinal) || outfit.hair;
    else if (Number(p.eco.baseHair) > 0) outfit.hair = Number(p.eco.baseHair);
    else if (!(Number(outfit.hair) > 0) && Number(p.outfit && p.outfit.hair) > 0) outfit.hair = p.outfit.hair;
    // מתנת ההדרכה (מכנסי היפי שמחים, פריט 1212) מוצגת בתיק בסלוט 3 לפני שהיא נשמרת בתיק;
    // בזמן ההדרכה לחיצה עליה שולחת slot 3 — מלבישים את מכנסי המתנה במקום מה שיש בסלוט.
    if (!p.tutorialDone && slots.includes(3)) outfit.pants = 10500;
    const changedOutfit = JSON.stringify(outfit) !== JSON.stringify(p.outfit || {});
    const prevWorn = (p.worn || []).map(Number).join(',');
    const nextWorn = slots.join(',');
    for (const b of p.bag) b.equipped = false;
    for (const s of slots) {
      const b = bagSlot(p, s);
      if (b) b.equipped = true;
    }
    p.outfit = outfit; p.worn = slots;
    if (changedOutfit || prevWorn !== nextWorn) { p.dirty = true; persist(p); }
    sendOk(c, seq, { outfit });
    if (p.roomId && changedOutfit) broadcastVisible(p.roomId, p, { t: 'ev.look', d: { playerId: p.playerId, outfit } });
  },

  emote(c, seq, d) {
    const p = c.player;
    const id = Math.trunc(Number(d.id) || 0);
    if (id < 0 || id > 999) return sendErr(c, seq, 'BAD_REQUEST');
    if (!take(c, 'emote', 4, 2)) return sendErr(c, seq, 'RATE_LIMITED', { retryAfterMs: 400 });
    sendOk(c, seq, {});
    if (p.roomId) broadcastVisible(p.roomId, p, { t: 'ev.emote', d: { playerId: p.playerId, id, at: Date.now() } });
  },

  'self.login'(c, seq) {
    const p = c.player;
    const acc = p.account;
    const t = ME_TEMPLATE || {};
    const me = Object.assign({}, t.me || {});
    me[25] = p.playerId; me[27] = p.username; me[28] = now(); me[32] = String(acc.email || '');
    me[30] = (p.pioneerDays | 0) > 0 ? 1 : 0; me[31] = p.pioneerDays | 0; me[33] = 1; me[246] = 0; me[248] = 0; me[572] = HOME_INTERNAL;
    me[41] = p.tutorialDone ? 30 : (p.tutorialStep | 0); me[54] = p.tutorialDone ? 0 : 2;
    const params = Object.assign({}, t.params || {});
    params[0] = p.playerId; params[1] = p.username; params[4] = p.gold;
    const inv = inventoryOf(p);
    params[17] = inv.map((i) => ({ 0: i.itemId }));
    params[2] = Math.max(1, p.level | 0);
    params[3] = levelTarget(p) | 0;
    params[10] = p.xp | 0;                       // נקודות פעילות (התקדמות בדרגה)
    params[12] = p.leadership | 0;               // מנהיגות
    params[13] = Number(acc.gender) || 1;        // מגדר (1 בן / 2 בת)
    {
      const _sd = Math.max(0, Math.trunc(Number(acc.seniority_days) || 0));
      const _si = seniorityInfo(_sd);
      params[33] = _si.need;
      params[34] = _si.into;
      params[35] = _si.gen;
      me[35] = _si.gen;
    }
    {
      const created = Math.floor((Date.parse(acc.created_at || '') || 0) / 1000);
      params[40] = created ? Math.max(0, Math.floor((now() - created) / 86400)) : 0;   // ימי משחק
    }
    // סיירים וחלוצים: הלקוח קורא את אלה מ-me[191]
    params[11] = p.mod ? 2 : 0;
    params[19] = p.rangerLevel | 0;
    params[31] = p.pioneerDays | 0;
    params[32] = p.pioneer | 0;
    params[52] = (Array.isArray(p.pets) && p.pets.length) ? 1 : 0;   // אימץ חיית מחמד
    const vars = Object.assign({}, t.vars || {});
    vars[0] = p.playerId; vars[58] = p.playerId;
    {
      const _sd2 = Math.max(0, Math.trunc(Number(acc.seniority_days) || 0));
      vars[42] = seniorityInfo(_sd2).gen;   // ותק/דור
      vars[11] = p.leadership | 0;          // מנהיגות
    }
    vars[1] = p.roomId ? String(p.roomId) : '';
    vars[7] = Math.round(p.x); vars[8] = Math.round(p.y);
    // vars נושא itemId (לא ordinal) — הלקוח ממיר אותם לאורדינל של קובץ האמנות
    const byType = {};
    for (const i of inv) if (i.equipped) byType[i.itemType] = i.itemId;
    // השיער מגיע מהמראה (הוא לא בתיק), שאר החלקים מהפריטים הלבושים
    const hairMeta = starterItem('hair', p.outfit && p.outfit.hair);
    byType[1] = byType[1] || (hairMeta ? hairMeta.id : 0);
    vars[15] = Number(p.outfit && p.outfit.skin) || 1;   // גוון עור
    vars[16] = Number(p.outfit && p.outfit.eyes) || 1;   // צבע עיניים
    for (const key of Object.keys(PART_VAR_INDEX)) {
      vars[PART_VAR_INDEX[key]] = Number(byType[key]) || 0;
    }
    vars[10] = p.level | 0;          // רמת השחקן
    vars[12] = (p.pioneerDays | 0) > 0 ? 1 : 0;   // פרמיום
    vars[32] = p.rangerLevel | 0;    // דרגת סייר
    vars[36] = p.mod ? 1 : 0;        // חבר צוות
    vars[246] = '0'; vars[248] = '0';
    vars[37] = petVar(p);
    sendOk(c, seq, { me, params, vars });
  },
  'self.static'(c, seq) { sendOk(c, seq, STATIC); },
  'self.device'(c, seq) { sendOk(c, seq, {}); },
  'self.diag'(c, seq) { sendOk(c, seq, {}); },

  'content.version'(c, seq) { sendOk(c, seq, { version: VERSION_INFO }); },
  // כניסה לעולם (מתודה חדשה בבילד #275) - מחזירה את מידע הגרסה כמו content.version
  'content.world.enter'(c, seq) { sendOk(c, seq, { version: VERSION_INFO }); },
  'content.variants'(c, seq) { sendOk(c, seq, { variants: [] }); },
  'content.uiStats'(c, seq) { sendOk(c, seq, {}); },

  'tutorial.state'(c, seq) {
    const p = c.player;
    sendOk(c, seq, { step: p.tutorialDone ? 30 : (p.tutorialStep | 0), done: !!p.tutorialDone, type: p.tutorialDone ? 0 : 2 });
  },
  'tutorial.complete'(c, seq) {
    const p = c.player;
    const replayed = !!p.tutorialDone;
    const items = [];
    if (!replayed && !p.bag.some((b) => Number(b.itemId) === 1212)) {
      // מתנת ההדרכה: מכנסי היפי שמחים (1212) — נשמרים בתיק, והלקוח מוסיף אותם לרשימת inventory.setItem
      const gift = addItemById(p, 1212, 0);
      if (gift) items.push({ id: 1212, slot: gift.slotId, days: 0 });
    }
    p.tutorialDone = true; p.tutorialStep = 30; p.dirty = true;
    persist(p);
    // FIX(2026-12-21 alan tutorial-isolation): סיום ההדרכה הוא המעבר למשחק
    // הרגיל — בלי שינוי חדר: מסנכרנים נוכחות מול יושבי החדר הנוכחי.
    if (!replayed) resyncPresence(p, true);
    sendOk(c, seq, { gold: p.gold | 0, item: null, items, replayed });
  },
  'tutorial.audit'(c, seq) { sendOk(c, seq, {}); },
  'tutorial.helperFlow'(c, seq) { sendOk(c, seq, TUTORIAL_HELPER || { steps: [] }); },
  'tutorial.helperStep'(c, seq) { sendOk(c, seq, {}); },
  'tutorial.helperAudit'(c, seq) { sendOk(c, seq, {}); },

  'dq.state'(c, seq) {
    sendOk(c, seq, dqStateFor(c.player));
  },

  'npc.room'(c, seq, d) {
    const roomId = String(d.roomId == null ? '' : d.roomId);
    if (roomId === '0') return sendOk(c, seq, { roomId: '0', npcs: (HOUSE_NPCS && Array.isArray(HOUSE_NPCS.npcs)) ? HOUSE_NPCS.npcs : [] });
    const def = roomDef(roomId);
    if (!def) return sendErr(c, seq, 'ROOM_NOT_FOUND');
    sendOk(c, seq, { roomId, npcs: def.npcs || [] });
  },
  'npc.games'(c, seq, d) {
    const npcId = Math.trunc(Number(d.npcId) || 0);
    const rec = NPC_GAMES[npcId] || NPC_GAMES[String(npcId)];
    const games = rec && Array.isArray(rec.games) ? [...new Set(rec.games)] : [];
    const hidden = rec && Array.isArray(rec.hidden) ? rec.hidden : [];
    sendOk(c, seq, hidden.length ? { npcId, games, hidden } : { npcId, games });
  },

  'eco.recycle.catalog'(c, seq) {
    if (RECYCLE_CATALOG) return sendOk(c, seq, RECYCLE_CATALOG);
    const bins = (STATIC[53] || []).map((r) => ({ id: Number(r[0]) || 0, mask: Number(r[3]) || 0, active: true }));
    sendOk(c, seq, { trash: [], bins });
  },

  'avatar.status'(c, seq, d) {
    const p = c.player;
    const st = d.status == null ? null : String(d.status);
    if (st !== null && !STATUS_RE.test(st)) return sendErr(c, seq, 'BAD_REQUEST');
    p.status = st;
    sendOk(c, seq, { status: st });
    if (p.roomId) broadcastVisible(p.roomId, p, { t: 'ev.avatar.status', d: { playerId: p.playerId, status: st } });
  },
  'avatar.away'(c, seq, d) {
    const p = c.player;
    p.away = false;
    sendOk(c, seq, { away: false });
    if (p.roomId) broadcastVisible(p.roomId, p, { t: 'ev.avatar.away', d: { playerId: p.playerId, away: false } });
  },
  'avatar.uv'(c, seq, d) {
    const p = c.player;
    const key = String(d.key);
    if (key !== '51' && key !== '54') return sendErr(c, seq, 'BAD_REQUEST');
    const value = Math.trunc(Number(d.value) || 0);
    p.uv = Object.assign({}, p.uv || {}, { [key]: value });
    sendOk(c, seq, {});
    if (p.roomId) broadcastVisible(p.roomId, p, { t: 'ev.avatar.uv', d: { playerId: p.playerId, key, value } });
  },
  'avatar.face'(c, seq, d) {
    const p = c.player;
    const id = Math.trunc(Number(d.id) || 0);
    sendOk(c, seq, {});
    if (p.roomId) broadcastVisible(p.roomId, p, { t: 'ev.avatar.face', d: { playerId: p.playerId, id } });
  },

  'player.card'(c, seq, d) {
    const id = Number(d.playerId);
    let t = players.get(id);
    if (!t) {
      const acc = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
      if (!acc) return sendErr(c, seq, 'PLAYER_NOT_FOUND');
      t = loadPlayer(acc);
    }
    sendOk(c, seq, { player: cardOf(t), isBuddy: !!(c.player && (c.player.buddies || []).includes(t.playerId)), online: !!t.conn, outfit: t.outfit, mayChangeLead: 0, advisor: 0 }); // FIX(2026-12-21 alan friendsfix): was hardcoded false — a friend's card always showed "add friend"
  },

  'eco.me'(c, seq) {
    const p = c.player;
    const st = ecoState(p);
    sendOk(c, seq, {
      gold: p.gold, credits: p.credits, level: p.level, leadership: p.leadership | 0,
      premium: (p.pioneerDays | 0) > 0, pioneer: p.pioneer | 0, seniority: seniorityInfo(p.seniorityDays).gen,
      gender: Number(p.account.gender) || 1, daysPlayed: 1, albums: st.albums.length
    });
  },

  'teleport.info'(c, seq) {
    const p = c.player;
    const created = Math.floor((Date.parse((p.account && p.account.created_at) || '') || 0) / 1000);
    const daysPlayed = created ? Math.max(0, Math.floor((now() - created) / 86400)) : 0;
    sendOk(c, seq, { fee: TELEPORT_FEE, feeStartsAtDay: 0, premiumOnly: false, daysPlayed, premium: (p.pioneerDays | 0) > 0, gold: p.gold });
  },
  'teleport.go'(c, seq, d) {
    const p = c.player;
    const roomId = String(d.roomId == null ? '' : d.roomId);
    if (!roomDef(roomId)) return sendErr(c, seq, 'ROOM_NOT_FOUND');
    if (roomIsInactive(roomId)) return sendErr(c, seq, 'ROOM_INACTIVE');
    if (pioneerBlocked(p, roomId) && String(roomId) !== String(p.roomId || '')) return sendErr(c, seq, 'ROOM_PREMIUM_ONLY');
    { const gm = gateCheck(p, roomId, p.roomId); if (gm) return sendRoomGateDenied(c, seq, roomId, gm); }
    if (!peaksEntryAllowed(p, roomId)) return sendErr(c, seq, 'REVENT_DENIED');
    // 2026-12-21 (הוראת נועם): שיגור במפה לאזור 5 נשאר חסום כפי שהיה — הדרך פנימה היא רק הדלת בחדר 101
    if (peaksZoneOf(roomId) === 'peaks') { const tr = reventCurrentTrip(p); if (!tr || tr.zone !== 'peaks') return sendErr(c, seq, 'REVENT_DENIED'); }
    if (p.roomId === roomId) return sendErr(c, seq, 'TELEPORT_SAME_ROOM');
    const fee = TELEPORT_FEE;
    if (p.gold < fee) return sendErr(c, seq, 'NOT_ENOUGH_GOLD');
    p.gold -= fee;
    persist(p);
    const from = p.roomId;
    if (from) leaveRoom(p, 'teleport', roomId);
    enterRoom(p, roomId);
    sendOk(c, seq, { charged: fee, gold: p.gold, replayed: false, room: snapshot(roomId, p) });
    const frame = { t: 'ev.player.joined', d: playerView(p), how: 'teleport' };
    if (from) frame.from = String(from);
    broadcastVisible(roomId, p, frame);
    recycleNotifyRoom(roomId, p);
  },

  'eco.items.info'(c, seq, d) {
    // הלקוח משתמש בתשובה הזו כדי לחשב אם פריט ניתן ללבישה (רמה, ותק, מגדר, פרימיום)
    const ids = Array.isArray(d.itemIds) ? d.itemIds.map((v) => Number(v)).filter((v) => Number.isFinite(v)) : [];
    const items = [];
    for (const id of ids) {
      const meta = itemMeta(id);
      if (!meta) continue;
      items.push(itemInfoRow(id, meta));
    }
    sendOk(c, seq, { items });
  },
  'profile.catalog'(c, seq) { sendOk(c, seq, PROFILE_CATALOG || { icons: [], colors: [], moods: [], mine: { image: 0, mood: 0, color: 0 } }); },
  'eco.card.static'(c, seq) { sendOk(c, seq, CARD_CATALOG || { catalog: { albums: [], sets: [], series: [], cards: [], activeAlbums: 0 } }); },
  'eco.card.inventory'(c, seq) {
    const p = c.player;
    const st = ecoState(p);
    sendOk(c, seq, { albums: st.albums.length, cards: st.cards, packs: st.packs });
  },
  'eco.credits.catalog'(c, seq) { sendOk(c, seq, CREDITS_CATALOG || { catalog: {} }); },
  'pet.static'(c, seq) { sendOk(c, seq, PET_STATIC || { games: [], stores: [], animals: [], defaultStoreId: 1, firstQuizId: 0, defaultAnimalId: 1, missYouDays: 0, needTickMinutes: 0, enabled: false, gamePrice: 15 }); },
  'game.catalog'(c, seq) { const all = (GAME_CATALOG && GAME_CATALOG.games) || []; const games = all.filter(g => g && typeof g.source === 'string' && g.source.trim()); sendOk(c, seq, Object.assign({}, GAME_CATALOG || {}, { games })); },
  'oo.games'(c, seq) { sendOk(c, seq, OO_GAMES || { games: [] }); },
  'eco.store.list'(c, seq, d) {
    const id = Math.trunc(Number(d.storeId) || 0);
    const s = STORES[id] || STORES[String(id)];
    if (!s) return sendErr(c, seq, 'NOT_FOUND');
    // רק השדות שבסכמת הלקוח (סכמת הפריט ב-Zod קשיחה; שדות נוספים כמו coins מפילים את התשובה)
    const playerGender = Math.trunc(Number(c.player && c.player.account && c.player.account.gender) || 0);
    const items = (s.items || []).filter((it) => {
      const gender = Math.trunc(Number(it && it.gender) || 0);
      return !gender || !playerGender || gender === playerGender;
    }).map((it) => ({
      itemId: Number(it.itemId) || 0, name: String(it.name == null ? '' : it.name).slice(0, 200), type: Math.trunc(Number(it.type) || 0),
      ordinal: Math.trunc(Number(it.ordinal) || 0), inventoryType: Math.trunc(Number(it.inventoryType) || 0), level: Math.trunc(Number(it.level) || 0),
      leadership: Math.trunc(Number(it.leadership) || 0), gender: Math.trunc(Number(it.gender) || 0), price: Math.max(0, Math.trunc(Number(it.price) || 0)),
      sellPrice: Math.max(0, Math.trunc(Number(it.sellPrice) || 0)), tradeble: Math.trunc(Number(it.tradeble) || 0), premium: Math.trunc(Number(it.premium) || 0),
      days: Math.trunc(Number(it.days) || 0), pioneer: Math.trunc(Number(it.pioneer) || 0), seniority: Math.trunc(Number(it.seniority) || 0),
      count: Math.trunc(Number(it.count) || 0), minDays: Math.trunc(Number(it.minDays) || 0), sellable: Math.trunc(Number(it.sellable == null ? 1 : it.sellable) || 0)
    }));
    sendOk(c, seq, { storeId: id, items });
  },
  'eco.potion.store'(c, seq, d) {
    const id = Math.trunc(Number(d.storeId) || 0);
    const s = POTION_STORES[id] || POTION_STORES[String(id)];
    if (!s) return sendErr(c, seq, 'NOT_FOUND');
    sendOk(c, seq, { storeId: id, potions: s.potions || [] });
  },
  'eco.potion.bag'(c, seq) {
    const p = c.player;
    const st = ecoState(p);
    const catalog = (POTION_BAG && Array.isArray(POTION_BAG.catalog)) ? POTION_BAG.catalog : [];
    sendOk(c, seq, { allow: !!st.allow, potions: st.potions, catalog });
  },
  'eco.store.tutorialBuy'(c, seq, d) {
    const p = c.player;
    const storeId = Math.trunc(Number(d.storeId) || 0);
    const itemId = Math.trunc(Number(d.itemId) || 0);
    const store = STORES[storeId] || STORES[String(storeId)];
    if (!store) return sendErr(c, seq, 'NOT_FOUND');
    const it = (store.items || []).find((x) => Number(x.itemId) === itemId);
    if (!it) return sendErr(c, seq, 'ITEM_NOT_AVAILABLE');
    const reqMeta = Object.assign({}, itemMeta(itemId) || {}, { level: it.level != null ? it.level : (itemMeta(itemId) || {}).level, leadership: it.leadership != null ? it.leadership : (itemMeta(itemId) || {}).leadership, seniority: it.seniority != null ? it.seniority : (itemMeta(itemId) || {}).seniority, gender: it.gender != null ? it.gender : (itemMeta(itemId) || {}).gender, minDays: it.minDays != null ? it.minDays : (itemMeta(itemId) || {}).minDays, premium: it.premium != null ? it.premium : (itemMeta(itemId) || {}).premium, noLimits: !!(it.noLimits || (itemMeta(itemId) || {}).noLimits) });
    if (!itemRequirementsMet(p, reqMeta, { skipPioneer: true })) return sendErr(c, seq, 'REQUIREMENTS_NOT_MET');
    // פריטים שמיועדים לחלוצים נמכרים רק למי שיש לו מספיק נקודות חלוץ
    const needPioneer = Math.max(0, Math.trunc(Number(it.pioneer) || 0));
    if (needPioneer > 0 && (p.pioneer | 0) < needPioneer) return sendErr(c, seq, 'PIONEERS_ONLY');
    // פריטי פרמיום דורשים גישת פרמיום (סיירים וחלוצים מקבלים גישה)
    if (Number(it.premium) && !hasPremiumAccess(p)) return sendErr(c, seq, 'REQUIREMENTS_NOT_MET');
    const price = Math.max(0, Math.trunc(Number(it.price) || 0));
    if (price > p.gold) return sendErr(c, seq, 'NOT_ENOUGH_GOLD');
    if (p.bag.length >= MAX_BAG) return sendErr(c, seq, 'INVENTORY_FULL');
    const itemType = Math.trunc(Number(it.type != null ? it.type : it.itemType) || 0);
    // שיער (1) וגוון עור (15) נלבשים מיד ואינם נכנסים לתיק
    if (itemType === 1 || itemType === 15) {
      p.gold -= price;
      progressBump(p, 'goldSpent', price);
      progressBump(p, 'itemsBought', 1);
      const outfit = Object.assign({}, p.outfit || {});
      if (itemType === 1) {
        if (p.eco && typeof p.eco === 'object' && !Array.isArray(p.eco) && !(Number(p.eco.baseHair) > 0) && !p.bag.some((b) => b.equipped && b.itemType === 1) && Number(p.outfit && p.outfit.hair) > 0) p.eco.baseHair = Number(p.outfit.hair);
        outfit.hair = Math.trunc(Number(it.ordinal) || 0);
      } else outfit.skin = Math.max(1, Math.trunc(Number(it.ordinal) || 1));
      p.outfit = outfit;
      persist(p);
      questRefresh(p, { push: true });
      // תשובת tutorialBuy לפי החוזה: itemId, gold, slotId בלבד
      sendOk(c, seq, { itemId, gold: p.gold, slotId: -1 });
      adminPushLook(p);
      return;
    }
    p.gold -= price;
    progressBump(p, 'goldSpent', price);
    progressBump(p, 'itemsBought', 1);
    const entry = addToBag(p, it);
    persist(p);
    questRefresh(p, { push: true });
    sendOk(c, seq, { itemId, gold: p.gold, slotId: entry.slotId });
  },
  'store.buy'(c, seq, d) {
    const p = c.player;
    const storeId = Math.trunc(Number(d.storeId) || 0);
    const itemId = Math.trunc(Number(d.itemId) || 0);
    const store = STORES[storeId] || STORES[String(storeId)];
    if (!store) return sendErr(c, seq, 'NOT_FOUND');
    const it = (store.items || []).find((x) => Number(x.itemId) === itemId);
    if (!it) return sendErr(c, seq, 'ITEM_NOT_AVAILABLE');
    const reqMeta = Object.assign({}, itemMeta(itemId) || {}, { level: it.level != null ? it.level : (itemMeta(itemId) || {}).level, leadership: it.leadership != null ? it.leadership : (itemMeta(itemId) || {}).leadership, seniority: it.seniority != null ? it.seniority : (itemMeta(itemId) || {}).seniority, gender: it.gender != null ? it.gender : (itemMeta(itemId) || {}).gender, minDays: it.minDays != null ? it.minDays : (itemMeta(itemId) || {}).minDays, premium: it.premium != null ? it.premium : (itemMeta(itemId) || {}).premium, noLimits: !!(it.noLimits || (itemMeta(itemId) || {}).noLimits) });
    if (!itemRequirementsMet(p, reqMeta, { skipPioneer: true })) return sendErr(c, seq, 'REQUIREMENTS_NOT_MET');
    // פריטים שמיועדים לחלוצים נמכרים רק למי שיש לו מספיק נקודות חלוץ
    const needPioneer = Math.max(0, Math.trunc(Number(it.pioneer) || 0));
    if (needPioneer > 0 && (p.pioneer | 0) < needPioneer) return sendErr(c, seq, 'PIONEERS_ONLY');
    // פריטי פרמיום דורשים גישת פרמיום (סיירים וחלוצים מקבלים גישה)
    if (Number(it.premium) && !hasPremiumAccess(p)) return sendErr(c, seq, 'REQUIREMENTS_NOT_MET');
    const price = Math.max(0, Math.trunc(Number(it.price) || 0));
    if (price > p.gold) return sendErr(c, seq, 'NOT_ENOUGH_GOLD');
    const itemType = Math.trunc(Number(it.type != null ? it.type : it.itemType) || 0);
    // שיער (1) וגוון עור (15) נלבשים מיד ואינם נכנסים לתיק
    if (itemType === 1 || itemType === 15) {
      p.gold -= price;
      const outfit = Object.assign({}, p.outfit || {});
      if (itemType === 1) {
        if (p.eco && typeof p.eco === 'object' && !Array.isArray(p.eco) && !(Number(p.eco.baseHair) > 0) && !p.bag.some((b) => b.equipped && b.itemType === 1) && Number(p.outfit && p.outfit.hair) > 0) p.eco.baseHair = Number(p.outfit.hair);
        outfit.hair = Math.trunc(Number(it.ordinal) || 0);
      } else outfit.skin = Math.max(1, Math.trunc(Number(it.ordinal) || 1));
      p.outfit = outfit;
      persist(p);
      questRefresh(p, { push: true });
      sendOk(c, seq, { itemId, slotId: -1, price, gold: p.gold, daysLeft: 0, replayed: false, kind: 'instant' });
      adminPushLook(p);
      return;
    }
    const kind = Number(it.inventoryType) === 2 ? 'credits' : 'inventory';
    if (kind === 'credits') {
      const coins = ecoCoinAmount(it);
      const amount = coins > 0 ? coins : Math.max(1, Math.trunc((Number(it.sellPrice) || price) / 10));
      const week=dqEnds().weekKey;
      const st=ecoState(p);
      const old=st.pioneerCoinExchange;
      const used=old?.week===week?Math.max(0,old.amount|0):0;
      if (used+amount>100) return sendErr(c,seq,'ECO_COIN_WEEKLY_LIMIT');
      const before={gold:p.gold,credits:p.credits,dirty:p.dirty};
      p.gold-=price; p.credits+=amount;
      st.pioneerCoinExchange={week,amount:used+amount};
      if(!persist(p)) {Object.assign(p,before); if(old) st.pioneerCoinExchange=old; else delete st.pioneerCoinExchange; return sendErr(c,seq,'SERVER_ERROR');}
      return sendOk(c, seq, { itemId, slotId: -1, price, gold: p.gold, daysLeft: 0, replayed: false, kind: 'credits', credits: p.credits });
    }
    if (p.bag.length >= MAX_BAG) return sendErr(c, seq, 'INVENTORY_FULL');
    p.gold -= price;
    progressBump(p, 'goldSpent', price);
    progressBump(p, 'itemsBought', 1);
    const entry = addToBag(p, it);
    persist(p);
    questRefresh(p, { push: true });
    sendOk(c, seq, { itemId, slotId: entry.slotId, price, gold: p.gold, daysLeft: Number(it.days) || 0, replayed: false, kind: 'inventory' });
  },
  'eco.store.sell'(c, seq, d) {
    const p = c.player;
    const storeId = Math.trunc(Number(d.storeId) || 0);
    const slotId = Math.trunc(Number(d.slotId) || 0);
    const itemId = Math.trunc(Number(d.itemId) || 0);
    if (storeId && !(STORES[storeId] || STORES[String(storeId)])) return sendErr(c, seq, 'NOT_FOUND');
    let b = bagSlot(p, slotId);
    if (!b) b = p.bag.find((x) => Number(x.itemId) === itemId);
    // אם הלקוח ביקש פריט אחר מזה שבמשבצת — אין למכור
    if (b && itemId > 0 && Number(b.itemId) !== itemId) b = null;
    if (!b) return sendErr(c, seq, 'ITEM_NOT_AVAILABLE');
    const meta = itemMeta(b.itemId);
    if (meta && meta.sellable === 0) return sendErr(c, seq, 'ITEM_NOT_AVAILABLE');
    const coinValue = ecoCoinAmount(itemMeta(b.itemId));
    if (coinValue > 0) {
      // חבילת אקו-קויינז שנשארה בתיק — נפרעת כמטבעות, לא כזהב
      const wornCoin = (p.worn || []).map(Number).includes(Number(b.slotId));
      removeFromBag(p, b.slotId);
      if (wornCoin) {
        p.worn = (p.worn || []).filter((x) => Number(x) !== Number(b.slotId));
        rebuildOutfitFromWorn(p);
      }
      p.credits += coinValue;
      persist(p);
      sendOk(c, seq, { itemId: b.itemId, slotId: b.slotId, price: 0, gold: p.gold, replayed: false });
      return;
    }
    const price = Math.max(0, sellPriceOf(b));
    if (!price) return sendErr(c, seq, 'ITEM_NOT_AVAILABLE');
    const wasWorn = (p.worn || []).map(Number).includes(Number(b.slotId));
    removeFromBag(p, b.slotId);
    // ניקוי המראה אם נמכר פריט שהיה לבוש (אחרת החלק נשאר "רדוד" בדמות)
    if (wasWorn) {
      p.worn = (p.worn || []).filter((s) => Number(s) !== Number(b.slotId));
      rebuildOutfitFromWorn(p);
    }
    p.gold += price;
    persist(p);
    if (wasWorn && p.roomId) broadcastVisible(p.roomId, p, { t: 'ev.look', d: { playerId: p.playerId, outfit: p.outfit } });
    sendOk(c, seq, { itemId: b.itemId, slotId: b.slotId, price, gold: p.gold, replayed: false });
  },
  // מצב לפי שחקן: התשובות שנלכדו מהייצור משתייכות לשחקן של הכידה,
  // ולא לכל שחקן חדש. כאן מחזירים את המצב האמיתי של השחקן.
  'eco.community.state'(c, seq) {
    const p = c.player;
    // W7 fixround2: המצב מגיע מ-community-state.json (קודם הוחזר null קשיח)
    const ev = (COMMUNITY_STATE && COMMUNITY_STATE.event) || null;
    const cl = (COMMUNITY_STATE && COMMUNITY_STATE.claimed) || {};
    sendOk(c, seq, { event: null, claimed: { rewards: Array.isArray(cl.rewards) ? cl.rewards : [], gold: Number(cl.gold) || 0, leadership: Number(cl.leadership) || 0, level: p.level || 1 } });
  },
  'eco.credits.state'(c, seq) {
    const p = c.player;
    sendOk(c, seq, { credits: p.credits || 0, left: [], discounts: [], version: p.creditsVersion || 0 });
  },
  'eco.days.state'(c, seq) { sendOk(c, seq, { reward: null }); },
  'ranger.me'(c, seq) {
    const p = c.player;
    sendOk(c, seq, { rangerLevel: p.rangerLevel | 0, mod: !!p.mod });
  },

  'house.notes'(c, seq) { sendOk(c, seq, { notes: houseNotesFor(c.player) }); },
  'house.notes.seen'(c, seq, d) {
    const p = c.player;
    const h = p.house;
    const keys = Array.isArray(d && d.keys) ? d.keys.map((k) => String(k)).slice(0, 50) : [];
    if (h && Array.isArray(h.upgradeDoneNotes) && keys.length) {
      const seen = new Set(keys);
      const before = h.upgradeDoneNotes.length;
      h.upgradeDoneNotes = h.upgradeDoneNotes.filter((u) => {
        const what = String((u && u.what) || '');
        const level = Math.max(1, Math.trunc(Number(u && u.level) || 1));
        return !seen.has('upgrade:' + what + ':' + level);
      });
      if (h.upgradeDoneNotes.length !== before) { p.dirty = true; persist(p); }
    }
    sendOk(c, seq, { notes: houseNotesFor(p) });
  },
  'ranger.online'(c, seq) {
    const p = c.player;
    if (!(p.rangerLevel > 0) && !p.mod) return sendErr(c, seq, 'RANGER_NOT_ALLOWED');
    let online = 0;
    for (const q of players.values()) if (q.conn && (q.rangerLevel > 0 || q.mod)) online++;
    sendOk(c, seq, { online });
  },
};

// captured read-only answers from the production server (static data)
for (const [name, data] of Object.entries(METHODS)) {
  if (HANDLERS[name]) continue;
  HANDLERS[name] = (c, seq) => sendOk(c, seq, data);
}

// =====================================================================
// מנוע העולם: משימות, משחקי מיני, חיות מחמד, בתים, מסחר, מתנות ומיחון
// =====================================================================
const ROUNDS = new Map();
const PET_GAMES = new Map();        // roundId -> {playerId, gameId, startedAt, frames, seq, batches}
const TRADES = new Map();        // txId -> {a, b, slotsA, slotsB, lockA, lockB, done}
const TRADE_REQUESTS = new Map(); // requestId -> {from, to, at}
const GIFTS = new Map();         // giftId -> gift
const RECYCLE_FLOOR = new Map();  // instanceId -> {itemId, x, y, roomId}
let tradeSeq = 1;
let giftSeq = 1;
// ---- זבל מיחזור על רצפת החדרים: נוצר פר-חדר לפי info.maxTrash, נאסף ומופקד כנקודות
const RECYCLE_TRASH = (RECYCLE_CATALOG && Array.isArray(RECYCLE_CATALOG.trash) ? RECYCLE_CATALOG.trash : []).filter((t) => Number(t.points) > 0);
const RECYCLE_BY_TYPE = new Map();
for (const t of RECYCLE_TRASH) {
  const ty = Number(t.type);
  if (!RECYCLE_BY_TYPE.has(ty)) RECYCLE_BY_TYPE.set(ty, []);
  RECYCLE_BY_TYPE.get(ty).push(t);
}
const RECYCLE_GENERAL_TYPES = [1, 2, 4, 8, 16];
// לכל מקום הזבל שלו: סוגי הפסולת מותאמים לאזור/נושא של החדר (חוף, הלוואין, חנוכה, חווה, פסגות, פרהיסטורי)
const RECYCLE_ZONE_RULES = [
  [/הלוואין|לווין|החושך/, [1001]],
  [/חנוכה/, [40013]],
  [/חוף|טריטופ בים/, [1000, ...RECYCLE_GENERAL_TYPES]],
  [/פרהיסטור|צוקי הקרח|הר הגעש/, [32, 64]],
  [/חווה|חממה|בוטניקה|מעבדת המים/, [512, 1, 2]],
  [/פסג|ערפל/, [128, 4, 8]],
  [/חלל|אקולונה|טלסקופ|מכרה|מעבדת|מפעל/, [4, 16, ...RECYCLE_GENERAL_TYPES]],
];
function recycleTypePool(types) {
  const out = [];
  for (const ty of types) for (const t of RECYCLE_BY_TYPE.get(Number(ty)) || []) out.push(t);
  return out;
}
function recyclePoolFor(roomId) {
  const def = roomDef(roomId) || {};
  const name = String(def.name || '');
  for (const [re, types] of RECYCLE_ZONE_RULES) if (re.test(name)) return recycleTypePool(types);
  return recycleTypePool(RECYCLE_GENERAL_TYPES);
}
const RECYCLE_POINTS = new Map((RECYCLE_CATALOG && Array.isArray(RECYCLE_CATALOG.trash) ? RECYCLE_CATALOG.trash : []).map((t) => [Number(t.id), Math.max(1, Math.trunc(Number(t.points) || 1))]));
let recycleSeq = 1;
function recycleFloorOf(roomId) {
  const out = [];
  for (const f of RECYCLE_FLOOR.values()) if (String(f.roomId) === String(roomId)) out.push(f);
  return out;
}
function recycleMaxTrash(roomId) {
  const def = roomDef(roomId);
  const n = def && def.info ? Math.trunc(Number(def.info.maxTrash)) : 0;
  return Number.isFinite(n) && n > 0 ? Math.min(12, n) : 0;
}
function recycleFeed(roomId, limit) {
  const max = recycleMaxTrash(roomId);
  const pool = recyclePoolFor(roomId);
  if (!max || !pool.length) return [];
  const existing = recycleFloorOf(roomId);
  const have = existing.length;
  const cap = limit == null ? max : Math.min(max, have + limit);
  const added = [];
  const placed = existing.map((f) => ({ x: f.x, y: f.y }));
  for (let count = have; count < cap; count++) {
    const t = pool[Math.floor(Math.random() * pool.length)];
    // פיזור על פני כל רצפת החדר (אזור המשחק 50..850 / 200..550) — לא מקבץ סביב נקודת הכניסה
    let x = 90, y = 250;
    let best = -1;
    for (let tries = 0; tries < 40; tries++) {
      const cx = 80 + Math.floor(Math.random() * 750);
      const cy = 235 + Math.floor(Math.random() * 280);
      let minD = 1e9;
      for (const q of placed) minD = Math.min(minD, Math.hypot(q.x - cx, q.y - cy));
      if (minD > best) { best = minD; x = cx; y = cy; }
      if (minD >= 90) break;
    }
    placed.push({ x, y });
    const instanceId = recycleSeq++;
    const f = { instanceId, itemId: Number(t.id), x, y, roomId: String(roomId) };
    RECYCLE_FLOOR.set(instanceId, f);
    added.push(f);
  }
  return added;
}
function recycleAdd(p, itemId, delta) {
  if (!p.recycle || typeof p.recycle !== 'object') p.recycle = {};
  const key = String(Number(itemId) || 0);
  const next = Math.max(0, (Number(p.recycle[key]) || 0) + delta);
  if (next > 0) p.recycle[key] = next; else delete p.recycle[key];
  p.dirty = true;
  return next;
}
function recycleNotifyRoom(roomId, except) {
  for (const f of recycleFeed(roomId)) broadcast(roomId, except || null, { t: 'ev.eco.recycle.spawned', d: { roomId: String(roomId), instanceId: f.instanceId, itemId: f.itemId, x: f.x, y: f.y } });
}

const newRoundId = () => randomBytes(18).toString('base64url');
// ==== FIX(2026-12-20 alan fixround1): write-through persistence for game sessions.
// The 2026-12-19 fixes (glassballs game_rounds, petpass quiz_passes, petflow2
// quiz_sessions, bingame throw machine) were overwritten by a later deploy;
// this set restores them as ONE unit, re-based on the current build: rounds,
// throw sessions, quiz sessions and quiz passes all survive a server restart,
// handlers load on demand when the in-memory map misses, and a lost session
// is a real SESSION_LOST error instead of a silent ok {} / silent zeroing.
const GAME_IDS = new Set(((GAME_CATALOG && GAME_CATALOG.games) || []).map((g) => Math.trunc(Number(g && g.id) || 0)).filter((x) => x > 0));
function isKnownGame(gameId) { return GAME_IDS.has(Math.trunc(Number(gameId) || 0)); }
// Per-game score caps where derivable: throw-machine games score hits (or
// hits*10 inworld), so 1000 is far above any legitimate round; everything
// else keeps the historical global cap.
const GAME_SCORE_CAPS = { 1001: 1000, 1002: 1000, 1003: 1000, 1004: 1000, 1005: 1000, 1006: 1000, 1007: 1000, 1010: 1000 };
function gameScoreCap(gameId) { return GAME_SCORE_CAPS[Math.trunc(Number(gameId) || 0)] || 1000000; }
try { db.exec('CREATE TABLE IF NOT EXISTS game_rounds (round TEXT PRIMARY KEY, player_id INTEGER NOT NULL, game_id INTEGER NOT NULL, started_at INTEGER NOT NULL, kind TEXT)'); } catch (e) {}
try { db.exec("CREATE TABLE IF NOT EXISTS throw_sessions (token TEXT PRIMARY KEY, player_id INTEGER NOT NULL, game_id INTEGER NOT NULL, target_id TEXT NOT NULL DEFAULT '', room_id TEXT, out_flag INTEGER NOT NULL DEFAULT 1, phase INTEGER NOT NULL DEFAULT 0, seq INTEGER NOT NULL DEFAULT 0, challenge INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0, hits INTEGER NOT NULL DEFAULT 0, last_hit INTEGER NOT NULL DEFAULT 0, marker_x INTEGER NOT NULL DEFAULT 0, marker_y INTEGER NOT NULL DEFAULT 0, balls TEXT NOT NULL DEFAULT '[]', earned_points INTEGER NOT NULL DEFAULT 0, kind TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL DEFAULT 0)"); } catch (e) {}
try { db.exec('CREATE TABLE IF NOT EXISTS quiz_passes (player_id INTEGER NOT NULL, quiz_id INTEGER NOT NULL, pass_at INTEGER NOT NULL, PRIMARY KEY (player_id, quiz_id))'); } catch (e) {}
try { db.exec('CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY AUTOINCREMENT, player_id INTEGER NOT NULL, username TEXT NOT NULL DEFAULT \'\', target_player_id INTEGER NOT NULL DEFAULT 0, subject_id INTEGER NOT NULL DEFAULT 0, body TEXT NOT NULL DEFAULT \'\', created_at INTEGER NOT NULL DEFAULT 0, handled INTEGER NOT NULL DEFAULT 0)'); } catch (e) {} // FIX(2026-12-20 alan fixround3, w8a item29)
try { db.exec("CREATE TABLE IF NOT EXISTS quiz_sessions (token TEXT PRIMARY KEY, player_id INTEGER NOT NULL, quiz_id INTEGER NOT NULL, answers TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL)"); } catch (e) {}
try { db.prepare('DELETE FROM game_rounds WHERE started_at < ?').run(Date.now() - 2 * 3600 * 1000); } catch (e) {}
try { db.prepare('DELETE FROM throw_sessions WHERE created_at < ?').run(Date.now() - 2 * 3600 * 1000); } catch (e) {}
try { db.prepare('DELETE FROM quiz_passes WHERE pass_at < ?').run(Math.floor(Date.now() / 1000) - 3600); } catch (e) {}
try { db.prepare('DELETE FROM quiz_sessions WHERE created_at < ?').run(Date.now() - 3600 * 1000); } catch (e) {}
function roundSave(round) {
  const r = ROUNDS.get(round);
  if (!r) return;
  try { db.prepare('INSERT OR REPLACE INTO game_rounds (round, player_id, game_id, started_at, kind) VALUES (?,?,?,?,?)').run(round, r.playerId, r.gameId, r.startedAt, r.kind || null); } catch (e) {}
}
function roundLoad(round) {
  let r = ROUNDS.get(round);
  if (r || !round) return r;
  try {
    const row = db.prepare('SELECT player_id, game_id, started_at, kind FROM game_rounds WHERE round = ?').get(round);
    if (row) {
      r = { playerId: row.player_id, gameId: row.game_id, startedAt: row.started_at, frames: 0, seq: 0, batches: [], kind: row.kind || undefined };
      ROUNDS.set(round, r);
      const pl = players.get(r.playerId);
      if (pl && !pl.round) pl.round = round;
    }
  } catch (e) {}
  return r;
}
function roundDrop(round) {
  ROUNDS.delete(round);
  try { db.prepare('DELETE FROM game_rounds WHERE round = ?').run(round); } catch (e) {}
}
function passSave(playerId, quizId, passAt) {
  try { db.prepare('INSERT OR REPLACE INTO quiz_passes (player_id, quiz_id, pass_at) VALUES (?,?,?)').run(playerId, quizId, passAt); } catch (e) {}
}
function passLoad(playerId, quizId) {
  try {
    const row = db.prepare('SELECT pass_at FROM quiz_passes WHERE player_id = ? AND quiz_id = ?').get(playerId, quizId);
    return row ? Number(row.pass_at) || 0 : 0;
  } catch (e) { return 0; }
}
function passDelete(playerId, quizId) {
  try { db.prepare('DELETE FROM quiz_passes WHERE player_id = ? AND quiz_id = ?').run(playerId, quizId); } catch (e) {}
}
function quizSessionSave(token) {
  const s = QUIZ_SESSIONS.get(token);
  if (!s) return;
  try { db.prepare('INSERT OR REPLACE INTO quiz_sessions (token, player_id, quiz_id, answers, created_at) VALUES (?,?,?,?,?)').run(token, s.playerId, s.quizId, JSON.stringify(s.answers || []), Date.now()); } catch (e) {}
}
function quizSessionLoad(token) {
  let s = QUIZ_SESSIONS.get(token);
  if (s || !token) return s;
  try {
    const row = db.prepare('SELECT player_id, quiz_id, answers FROM quiz_sessions WHERE token = ?').get(token);
    if (row) {
      s = { quizId: row.quiz_id, playerId: row.player_id, answers: JSON.parse(row.answers || '[]'), score: 0 };
      QUIZ_SESSIONS.set(token, s);
    }
  } catch (e) {}
  return s;
}
function quizSessionDrop(token) {
  QUIZ_SESSIONS.delete(token);
  try { db.prepare('DELETE FROM quiz_sessions WHERE token = ?').run(token); } catch (e) {}
}
function throwSave(s) {
  if (!s || !s.token) return;
  try { db.prepare('INSERT OR REPLACE INTO throw_sessions (token, player_id, game_id, target_id, room_id, out_flag, phase, seq, challenge, attempts, hits, last_hit, marker_x, marker_y, balls, earned_points, kind, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(s.token, s.playerId, s.gameId, String(s.targetId || ''), s.roomId ? String(s.roomId) : null, s.out ? 1 : 0, s.phase | 0, s.seq | 0, s.challenge | 0, s.attempts | 0, s.hits | 0, s.lastHit ? 1 : 0, Math.round(Number(s.markerX) || 0), Math.round(Number(s.markerY) || 0), JSON.stringify(s.balls || []), s.earnedPoints | 0, s.kind || '', s.createdAt || Date.now()); } catch (e) {}
}
function throwLoad(token, playerId) {
  let s = THROW_LIVE.get(token);
  if (s || !token) return s;
  try {
    const row = db.prepare('SELECT * FROM throw_sessions WHERE token = ?').get(token);
    if (row && (!playerId || Number(row.player_id) === Number(playerId))) {
      const pl = players.get(Number(row.player_id));
      s = { token, out: !!row.out_flag, kind: row.kind || throwKindFor(row.game_id), playerId: Number(row.player_id), conn: pl ? pl.conn : null, roomId: row.room_id, gameId: row.game_id, targetId: row.target_id, phase: row.phase | 0, seq: row.seq | 0, challenge: row.challenge | 0, attempts: row.attempts | 0, hits: row.hits | 0, lastHit: !!row.last_hit, markerX: row.marker_x | 0, markerY: row.marker_y | 0, snap: null, timer: null, balls: JSON.parse(row.balls || '[]'), earnedPoints: row.earned_points | 0, createdAt: row.created_at | 0 };
      // The power-meter snapshot and the after-throw timer live only in the
      // dead process: a session restored mid-throw resumes at the ready
      // phase (the thrown ball stays consumed, the next one is playable).
      if (s.phase === 1 || s.phase === 2) s.phase = 0;
      THROW_LIVE.set(token, s);
      if (pl) { pl.throwToken = token; if (pl.conn) s.conn = pl.conn; }
    }
  } catch (e) {}
  return s;
}
function throwDropRow(token) {
  try { db.prepare('DELETE FROM throw_sessions WHERE token = ?').run(token); } catch (e) {}
}
function throwRefundBalls(s) {
  const pl = s ? players.get(s.playerId) : null;
  if (pl && s.balls && s.balls.length) {
    for (const itemId of s.balls) recycleAdd(pl, itemId, 1);
    s.balls = [];
    persist(pl);
  }
}

const newTxId = () => 'tx' + randomBytes(10).toString('hex');

// פחי סמיכון: שם, תיאור וסדר המוצגים בממשק
const RECYCLE_BINS = {
  1: { id: 1, name: 'פח אקולוקו', description: 'פח הסמיכון הראשון של אקולוקו', type: 1, ordinal: 1 },
  2: { id: 2, name: 'פח חום', description: 'פח לפסולת חמה', type: 2, ordinal: 2 },
  3: { id: 3, name: 'פח אלקטרוני', description: 'פח לפסולת אלקטרונית', type: 3, ordinal: 3 },
  4: { id: 4, name: 'פח אורגני', description: 'פח לפסולת אורגנית', type: 4, ordinal: 4 },
  5: { id: 5, name: 'פח מתכת', description: 'פח לפסולת מתכת', type: 5, ordinal: 5 },
  6: { id: 6, name: 'פח מיחזור', description: 'פח לפריטי מיחזור', type: 6, ordinal: 6 }
};

// חיה לפי מזהה בתוך חנו���ת חיות מחמד
function findAnimalInStore(storeId, animalId) {
  const stores = PET_STATIC && Array.isArray(PET_STATIC.stores) ? PET_STATIC.stores : [];
  for (const s of stores) {
    if (storeId && Number(s.id) !== Number(storeId)) continue;
    for (const a of s.animals || []) if (Number(a.id) === Number(animalId)) return a;
  }
  return null;
}

// דרגת גודל הבית לפי סוג הבית (1, 2 ו-4 מייצגים שלוש דרגות)
function houseSizeLevel(typeId) {
  const order = HOUSE_TYPES.map((t) => Number(t.id)).sort((a, b) => a - b);
  const idx = order.indexOf(Number(typeId));
  return idx < 0 ? 1 : idx + 1;
}

// מספר אריחי הגינה הזמינים לפי רמת הגינה של הבית
function houseGardenTiles(h) {
  const lvl = HOUSE_GARDEN.find((l) => Number(l.id) === (Number(h && h.gardenLevel) || 1));
  const n = lvl ? Math.trunc(Number(lvl.units) || 5) : 5;
  return Math.max(1, Math.min(HOUSE_MAX_GARDEN_TILES, n));
}
// מזהה ייחודי לצמח באריח
function nextPlantId(plants) {
  let max = 0;
  for (const x of (Array.isArray(plants) ? plants : [])) max = Math.max(max, Math.trunc(Number(x.id) || 0));
  return max + 1;
}
// מזהה ייחודי לרכיב בית חדש
function nextHouseInstance(p) {
  const all = [].concat((p.house && p.house.items) || [], (p.house && p.house.storage) || []);
  let max = 0;
  for (const x of all) max = Math.max(max, Math.trunc(Number(x.instanceId) || 0));
  return max + 1;
}
function findAnimal(animalId) {
  const stores = PET_STATIC && Array.isArray(PET_STATIC.stores) ? PET_STATIC.stores : [];
  for (const s of stores) for (const a of s.animals || []) if (Number(a.id) === Number(animalId)) return a;
  return null;
}
// FIX(2026-12-20 alan fixround3, w8a item27): pet needs decay. pet-static
// defines only the tick interval (needTickMinutes: 120) and no per-need
// rates, so the documented per-tick decay is: food -10, clean -6, happy -4
// per elapsed 2h tick (food fastest, matching care-action restore sizes:
// food restores to 100, game gives happy +10 / clean -10). Applied lazily
// whenever a pet is loaded or viewed; daysLeft ages by whole Israel days
// since adoption (pet.adoptDay, Israel date string), never below 0.
const PET_DECAY_PER_TICK = { food: 10, clean: 6, happy: 4 };
function petApplyDecay(pet) {
  if (!pet || typeof pet !== 'object') return false;
  let changed = false;
  const tickMin = Math.max(1, Math.trunc(Number((PET_STATIC && PET_STATIC.needTickMinutes) || 120)));
  const tickMs = tickMin * 60000;
  const tnow = Date.now();
  if (!(Number(pet.needsTickAt) > 0)) { pet.needsTickAt = Number(pet.adoptedAt) > 0 ? Number(pet.adoptedAt) * 1000 : tnow; changed = true; }
  const ticks = Math.floor((tnow - Number(pet.needsTickAt)) / tickMs);
  if (ticks > 0) {
    pet.food = Math.max(0, Math.min(100, Math.trunc(Number(pet.food) || 0) - PET_DECAY_PER_TICK.food * ticks));
    pet.clean = Math.max(0, Math.min(100, Math.trunc(Number(pet.clean) || 0) - PET_DECAY_PER_TICK.clean * ticks));
    pet.happy = Math.max(0, Math.min(100, Math.trunc(Number(pet.happy) || 0) - PET_DECAY_PER_TICK.happy * ticks));
    pet.needsTickAt = Number(pet.needsTickAt) + ticks * tickMs;
    changed = true;
  }
  if (!pet.adoptDay) { pet.adoptDay = Number(pet.adoptedAt) > 0 ? israelDateOf(Number(pet.adoptedAt) * 1000) : israelToday(); changed = true; }
  const ageDays = Math.max(0, Math.round((Date.parse(dayStamp() + 'T00:00:00Z') - Date.parse(String(pet.adoptDay) + 'T00:00:00Z')) / 86400000));
  const maxAge = Math.max(1, Math.trunc(Number((findAnimal(pet.animalId) || {}).maxAge) || Number(pet.maxAge) || 14));
  const dl = Math.max(0, maxAge - ageDays);
  if (Math.trunc(Number(pet.daysLeft) || 0) !== dl) { pet.daysLeft = dl; changed = true; }
  return changed;
}
function petView(pet) {
  const animal = findAnimal(pet.animalId) || {
    id: pet.animalId, typeLevel: pet.typeLevel || 1, maxAge: 14, price: 0, quizId: 0, foodGroup: 1,
    foods: [], cleanPrice: 0, itemId: 0, playerLevel: 1, pioneerPoints: 0
  };
  return {
    animal, daysLeft: Math.max(1, pet.daysLeft || 0), size: Math.min(5, Math.max(1, pet.size || 1)),
    firstName: Math.max(1, pet.firstName || 0), lastName: Math.max(1, pet.lastName || 0),
    daysSinceUpdate: Math.max(1, Number(pet.daysSinceUpdate) || 1)
  };
}
function houseViewer(p) {
  const h = p.house || {};
  const mv = h.moving && typeof h.moving === 'object' ? h.moving : null;
  const pendingType = mv ? (Math.trunc(Number(mv.typeId) || 0) || null) : null;
  const readyAt = mv ? Math.max(0, Math.trunc(Number(mv.readyAt) || 0)) : null;
  const cooldownUntil = Math.max(0, Math.trunc(Number(h.moveCooldownUntil) || 0)) || null;
  return {
    gold: p.gold, premium: hasPremiumAccess(p), level: p.level, seniority: seniorityInfo(p.seniorityDays).gen, hasHouse: !!p.house,
    gardenerLevel: Math.max(1, Math.trunc(Number(p.gardenerLevel) || 1)), gardenerPoints: Math.max(0, Math.trunc(Number(p.gardenerPoints) || 0)), npcId: 99,
    move: { lockMinutes: 60, cooldownHours: 48, pendingType, readyAt, cooldownUntil }
  };
}
// חברי בית פעילים (מי שנמצא בתוך הבית של ownerId)
function houseMemberPlayers(ownerId) {
  const out = [];
  if (!ownerId) return out;
  for (const q of players.values()) if (q.inHouse === ownerId) out.push(q);
  return out;
}
// מראה שחקן בתוך הבית (בסכמת Nu של הלקוח)
function housePlayerView(p) {
  return {
    playerId: p.playerId, username: p.username, outfit: p.outfit,
    loc: p.houseLoc === 2 ? 2 : 1,
    x: Math.round(p.houseX || 166), y: Math.round(p.houseY || 310),
    run: !!p.houseRun, editing: !!p.editing
  };
}
// בעל הבית שאליו מחובר השחקן כרגע (או ביתו שלו)
function houseOwnerOf(p) {
  const ownerId = p.inHouse || p.playerId;
  let owner = players.get(ownerId);
  if (owner) return owner.house ? owner : null;
  const acc = db.prepare('SELECT * FROM accounts WHERE id = ?').get(ownerId);
  if (!acc) return null;
  owner = loadPlayer(acc);
  const found = owner.house ? owner : null;
  if (ownerId !== p.playerId) players.delete(ownerId);
  return found;
}
// כניסה לבית — הבית פתוח לכל שחקן, חוץ מכאשר הבעלים נעל אותו
function houseEnter(c, seq, p, owner) {
  if (!owner.house) return sendErr(c, seq, 'HOUSE_NOT_OWNED');
  houseAdvance(owner.house);
  houseAdvanceMove(owner);
  const movingMs = houseMovingMs(owner.house);
  if (movingMs > 0 && owner.playerId !== p.playerId) return sendErr(c, seq, 'HOUSE_MOVING', { retryAfterMs: movingMs });
  if (owner.house.locked && owner.playerId !== p.playerId) {
    if (owner.conn) sendFrame(owner.conn, { t: 'ev.house.locked', d: { playerId: p.playerId, locked: true } });
    return sendErr(c, seq, 'HOUSE_LOCKED');
  }
  const previousHouseId = Math.trunc(Number(p.inHouse) || 0);
  if (previousHouseId && previousHouseId !== owner.playerId) {
    p.inHouse = 0; p.editing = false;
    for (const q of houseMemberPlayers(previousHouseId)) {
      if (q.playerId === p.playerId || !q.conn) continue;
      sendFrame(q.conn, { t: 'ev.house.left', d: { playerId: p.playerId, how: 'gone' } });
    }
  }
  if (p.roomId) { p.lastRoomId = p.roomId; leaveRoom(p); }
  p.inHouse = owner.playerId;
  p.houseLoc = 1; p.houseX = 166; p.houseY = 310; p.houseRun = false; p.editing = false;
  // מונה המבקרים של הבית (השלט בגינה) — עולה בכל כניסה של שחקן אחר לבית
  if (owner.playerId !== p.playerId) {
    owner.house.visitors = Math.max(0, Math.trunc(Number(owner.house.visitors) || 0)) + 1;
    persist(owner);
  }
  // חלון "ברוכים הבאים": רק בכניסה הראשונה אי פעם של הבעלים לביתו — הדגל נשמר במסד
  let showWelcome = false;
  if (owner.playerId === p.playerId && !owner.house.welcomed) {
    showWelcome = true;
    owner.house.welcomed = 1;
    persist(owner);
  }
  const pet = owner.pets && owner.pets.length ? owner.pets[0] : null;
  const members = houseMemberPlayers(owner.playerId);
  sendOk(c, seq, {
    owner: owner.playerId, mine: owner.playerId === p.playerId,
    ...(showWelcome ? { showWelcome: true } : {}),
    house: houseState(owner),
    storage: (owner.house.storage || []).map(houseItemView),
    viewer: houseViewer(p),
    players: members.filter((q) => q.playerId !== p.playerId).map(housePlayerView),
    homePet: pet ? { animalId: pet.animalId, typeLevel: pet.typeLevel || 1, size: Math.min(5, Math.max(1, pet.size || 1)) } : null
  });
  for (const q of members) {
    if (q.playerId === p.playerId || !q.conn) continue;
    sendFrame(q.conn, { t: 'ev.house.joined', d: housePlayerView(p) });
    sendFrame(q.conn, { t: 'ev.house.in', d: { playerId: p.playerId, houseId: owner.playerId } });
  }
  if (owner.playerId !== p.playerId) pushHouseStateToOthers(owner);
  return undefined;
}
// פעולה על צמח באריח — הלקוח שולח רק את מספר האריח והשרת מסיק את הפעולה
function housePlantOp(p, owner, tile) {
  const h = owner.house;
  if (!h) return { error: 'HOUSE_NOT_INSIDE' };
  const plants = Array.isArray(h.plants) ? h.plants : [];
  const idx = plants.findIndex((x) => Math.trunc(Number(x.tile) || 0) === tile);
  if (idx < 0) return { error: 'GARDEN_NO_PLANT' };
  const plant = plants[idx];
  const def = HOUSE_PLANTS.get(Math.trunc(Number(plant.plantId) || 0)) || {};
  const plantId = Math.trunc(Number(plant.plantId) || 0);
  plantAccrue(plant, def);
  // צמח שנפטר — מסירים אותו מהאריח
  if (!plantAlive(plant, def)) {
    plants.splice(idx, 1);
    h.plants = plants;
    return { op: 'remove', plantId, crops: [], levelUp: false };
  }
  // צמח בשל — קוצרים ומקבלים יבול (עם סבילות של שנייה אחת מול הטיימר שהלקוח מציג)
  if (plantGrowOf(plant, def) >= 1 || Math.trunc(Number(plant.grownSec) || 0) + 1 >= plantMaxSec(def)) {
    plants.splice(idx, 1);
    h.plants = plants;
    const crops = [];
    for (const cr of (Array.isArray(def.crops) ? def.crops : [])) {
      const min = Math.max(0, Math.trunc(Number(cr.min) || 0));
      const max = Math.max(min, Math.trunc(Number(cr.max) || 0));
      const qty = Math.max(0, Math.round(min + Math.random() * (max - min)));
      if (qty > 0) crops.push({ itemId: Math.trunc(Number(cr.itemId) || 0), quantity: qty });
    }
    const levelUp = gardenerAddPoints(p, def.gardenerPoints);
    // היבול הוא פריטי מיחזור (תפוח אדמה, מעוף הציפור...) — נכנסים למלאי המיחזור, לא לתיק הבגדים
    let harvested = 0;
    for (const cr of crops) {
      if (cr.quantity > 0) { recycleAdd(p, cr.itemId, cr.quantity); harvested += cr.quantity; }
    }
    if (harvested) progressBump(p, 'itemsCollected', harvested);
    return { op: 'crop', plantId, crops, levelUp };
  }
  // השקיה: הלקוח שולח השקיה אחרי חצי מזמן ההשקיה — מאשרים מאותה נקודה
  const t = now();
  const waterMinutes = Math.max(1, Math.trunc(Number(def.waterMinutes) || 1));
  const halfSec = Math.max(1, Math.floor(waterMinutes * 60 / 2));
  if (plantWatered(plant) && plantSinceWaterSec(plant, t) < halfSec) return { error: 'GARDEN_PLANT_WATERED' };
  plantAccrue(plant, def, t);
  plant.wateredAt = t;
  plant.accruedAt = t;
  const levelUp = gardenerAddPoints(p, def.gardenerPoints);
  return { op: 'water', plantId, crops: [], levelUp };
}
// רמת גנן לפי נקודות הגינה שנצברו
function gardenerLevelFor(points) {
  // טבלת gardenerLevels מגדירה את סף הנקודות למעבר לרמה הבאה:
  // [1,100] = 100 נקודות מעלות לרמה 2, [2,250] = 250 מעלות לרמה 3 וכו'.
  // הנקודות נשמרות במצטבר. הלקוח מציג את ההפרש מסף הכניסה לרמה הנוכחית.
  const pts = Math.max(0, Math.trunc(Number(points) || 0));
  let maxLevel = 1;
  for (const g of HOUSE_GARDENER_LEVELS) maxLevel = Math.max(maxLevel, Math.trunc(Number(g.id) || 1));
  let level = 1;
  for (const g of HOUSE_GARDENER_LEVELS) {
    if (pts >= Math.trunc(Number(g.points) || 0)) level = Math.max(level, Math.trunc(Number(g.id) || 1) + 1);
  }
  return Math.min(maxLevel, level);
}
// מוסיף נקודות גינה ומחזיר אם היתה עלייה ברמה
function gardenerAddPoints(p, points) {
  const gain = Math.max(0, Math.trunc(Number(points) || 0));
  if (!gain) return false;
  const before = Math.max(1, Math.trunc(Number(p.gardenerLevel) || 1));
  p.gardenerPoints = Math.max(0, Math.trunc(Number(p.gardenerPoints) || 0)) + gain;
  p.gardenerLevel = gardenerLevelFor(p.gardenerPoints);
  return p.gardenerLevel > before;
}
// ---- מעקב התקדמות אמיתי: מונים לאורך זמן ודוח מצב לשחקן
function progressState(p) {
  const pr = p.progress && typeof p.progress === 'object' && !Array.isArray(p.progress) ? p.progress : (p.progress = {});
  if (!pr.counters || typeof pr.counters !== 'object') pr.counters = {};
  if (!pr.days || typeof pr.days !== 'object') pr.days = {};
  if (!pr.firstSeen) pr.firstSeen = now();
  return pr;
}
// הגדלת מונה (סה"כ ויומי)
function progressBump(p, key, amount) {
  if (!p) return;
  const pr = progressState(p);
  const v = Math.max(0, Math.trunc(Number(amount) || 0));
  pr.counters[key] = Math.max(0, Math.trunc(Number(pr.counters[key]) || 0)) + v;
  const day = dayStamp(); // FIX(2026-12-20 alan fixround3, w8a item9): Israel day, not UTC
  const d = pr.days[day] || (pr.days[day] = {});
  d[key] = Math.max(0, Math.trunc(Number(d[key]) || 0)) + v;
  const keys = Object.keys(pr.days);
  if (keys.length > 30) for (const k of keys.slice(0, keys.length - 30)) delete pr.days[k];
}
// סיכום התקדמות אמיתי של השחקן
function progressSummary(p) {
  const pr = progressState(p);
  const c = pr.counters || {};
  const st = { init: 0, active: 0, ready: 0, done: 0 };
  for (const q of QUESTS) {
    const s = questStateOf(p, q.taskId).state;
    if (s === 1) st.init++; else if (s === 2) st.active++; else if (s === 3) st.ready++; else if (s === 4) st.done++;
  }
  const bag = p.bag || [];
  let games = 0;
  for (const k of Object.keys(p.scores || {})) if (k.indexOf('g:') === 0) games += Math.max(0, Math.trunc(Number(p.scores[k]) || 0));
  const ec = ecoState(p);
  const h = p.house || null;
  return {
    playerId: p.playerId, username: p.username,
    level: p.level | 0, xp: p.xp | 0, xpToNext: levelTarget(p) | 0,
    activityPoints: p.activityPoints | 0,
    gold: p.gold | 0, credits: p.credits | 0,
    pioneerPoints: p.pioneer | 0, pioneerDays: p.pioneerDays | 0,
    rangerLevel: p.rangerLevel | 0, mod: !!p.mod,
    gardenerLevel: Math.max(1, Math.trunc(Number(p.gardenerLevel) || 1)), gardenerPoints: Math.max(0, Math.trunc(Number(p.gardenerPoints) || 0)),
    quests: { total: QUESTS.length, init: st.init, active: st.active, ready: st.ready, done: st.done },
    counters: Object.assign({}, c),
    bag: { items: bag.length, distinct: new Set(bag.map((b) => Number(b.itemId))).size },
    gamesPlayed: games,
    house: h ? { type: h.type, size: h.size, age: houseAge(h), gardenLevel: h.gardenLevel, electricLevel: h.electricLevel, items: (h.items || []).length, plants: (h.plants || []).length } : null,
    pets: (p.pets || []).length,
    cards: { albums: ec.albums.length, cards: ec.cards.length, locked: ec.cards.filter((x) => x.locked).length },
    potions: ec.potions.length,
    activeDays: Object.keys(pr.days || {}).length,
    firstSeen: pr.firstSeen || now(), lastSeen: now()
  };
}
// ---- משימות יומיות/שבועיות (dq): הגדרות, חישוב התקדמות ומצב לשחקן
const DQ_UNLOCK_LEVEL = 3;
const TELEPORT_FEE = 25;   // דמי שיגור בין חדרים (לפי Origins economy.rules.teleportFee)
const DQ_DEFS = [
  {
    "id": 301,
    "period": "daily",
    "kind": "questsDone",
    "difficulty": "easy",
    "title": "צעד בשביל: השלימו משימה אחת",
    "target": 1,
    "reward": {
      "gold": 75,
      "credits": 0
    }
  },
  {
    "id": 302,
    "period": "daily",
    "kind": "gamesPlayed",
    "difficulty": "medium",
    "title": "אימון לכיכר: סיימו שני סיבובי משחק",
    "target": 2,
    "reward": {
      "gold": 105,
      "credits": 0
    }
  },
  {
    "id": 303,
    "period": "daily",
    "kind": "itemsCollected",
    "difficulty": "easy",
    "title": "חלקים לסדנה: אספו ארבעה פריטים",
    "target": 4,
    "reward": {
      "gold": 80,
      "credits": 0
    }
  },
  {
    "id": 304,
    "period": "daily",
    "kind": "quizzesDone",
    "difficulty": "easy",
    "title": "שאלת היום: השלימו חידון אחד",
    "target": 1,
    "reward": {
      "gold": 80,
      "credits": 0
    }
  },
  {
    "id": 401,
    "period": "weekly",
    "kind": "questsDone",
    "difficulty": "hard",
    "title": "פותחים שבילים: השלימו שש משימות",
    "target": 6,
    "reward": {
      "gold": 460,
      "credits": 75
    }
  },
  {
    "id": 402,
    "period": "weekly",
    "kind": "gamesPlayed",
    "difficulty": "medium",
    "title": "מתרגלים יחד: סיימו שמונה סיבובי משחק",
    "target": 8,
    "reward": {
      "gold": 375,
      "credits": 50
    }
  },
  {
    "id": 403,
    "period": "weekly",
    "kind": "itemsCollected",
    "difficulty": "medium",
    "title": "מלאי לסדנה: אספו 16 פריטים",
    "target": 16,
    "reward": {
      "gold": 360,
      "credits": 75
    }
  },
  {
    "id": 404,
    "period": "weekly",
    "kind": "goldEarned",
    "difficulty": "hard",
    "title": "קופת ערב האורות: הרוויחו 2,500 קוקואים",
    "target": 2500,
    "reward": {
      "gold": 500,
      "credits": 50
    }
  }
];
const DQ_FEATURED_ID = 9001;
const DQ_FEATURED_TEMPLATES = [
  {
    "kind": "gamesPlayed",
    "difficulty": "medium",
    "title": "פעימה כפולה: סיימו שלושה משחקים",
    "target": 3,
    "reward": {
      "gold": 170,
      "credits": 0
    }
  },
  {
    "kind": "itemsCollected",
    "difficulty": "medium",
    "title": "ארגז החלפים: אספו שבעה פריטים",
    "target": 7,
    "reward": {
      "gold": 155,
      "credits": 0
    }
  },
  {
    "kind": "questsDone",
    "difficulty": "medium",
    "title": "הדרך לפנס: השלימו שתי משימות",
    "target": 2,
    "reward": {
      "gold": 175,
      "credits": 0
    }
  },
  {
    "kind": "quizzesDone",
    "difficulty": "medium",
    "title": "החזרה לחידון: השלימו שני חידונים",
    "target": 2,
    "reward": {
      "gold": 170,
      "credits": 0
    }
  }
];
function dqFeaturedDef(dayKey) {
  const seed = Math.trunc(Date.parse(dayKey + 'T00:00:00Z') / 86400000);
  const t = DQ_FEATURED_TEMPLATES[((seed % DQ_FEATURED_TEMPLATES.length) + DQ_FEATURED_TEMPLATES.length) % DQ_FEATURED_TEMPLATES.length];
  return { id: DQ_FEATURED_ID, period: 'daily', kind: t.kind, difficulty: t.difficulty, title: 'אתגר היום: ' + t.title, target: t.target, reward: t.reward, featured: true };
}
function dqAllDefs(dayKey) { return DQ_DEFS.concat([dqFeaturedDef(dayKey)]); }
function dqEnds(at = Date.now()) {
  const dayKey = israelDateOf(at);
  const date = Date.parse(dayKey + 'T00:00:00Z');
  const weekday = new Date(date).getUTCDay();
  const dayMs = 86400000;
  const weekStart = date - weekday * dayMs;
  const midnight = (day) => israelDayStartMs(day + 12 * 3600000);
  const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');
  return {
    dayKey, weekKey: new Date(weekStart).toISOString().slice(0, 10),
    dailyEndsAt: iso(midnight(date + dayMs)),
    weeklyEndsAt: iso(midnight(weekStart + 7 * dayMs)),
  };
}
function dqProgressFor(p, def, ends) {
  const pr = progressState(p);
  if (def.period === 'daily') return Math.max(0, Math.trunc(Number((pr.days[ends.dayKey] || {})[def.kind]) || 0));
  let sum = 0;
  for (const [day, counters] of Object.entries(pr.days || {})) {
    if (day >= ends.weekKey && day <= ends.dayKey) sum += Math.max(0, Math.trunc(Number(counters[def.kind]) || 0));
  }
  return sum;
}
function dqStateFor(p, ends = dqEnds()) {
  const eco = p.eco && typeof p.eco === 'object' ? p.eco : (p.eco = {});
  const claimedDaily = (eco.dqClaimed && eco.dqClaimed.day === ends.dayKey && Array.isArray(eco.dqClaimed.ids)) ? eco.dqClaimed.ids : [];
  const claimedWeekly = (eco.dqClaimedWeek && eco.dqClaimedWeek.week === ends.weekKey && Array.isArray(eco.dqClaimedWeek.ids)) ? eco.dqClaimedWeek.ids : [];
  const quests = dqAllDefs(ends.dayKey).map((def) => {
    const progress = Math.min(dqProgressFor(p, def, ends), def.target);
    return {
      id: def.id, period: def.period, kind: def.kind, difficulty: def.difficulty,
      title: def.title, description: null, icon: null,
      progress, target: def.target,
      done: progress >= def.target,
      claimed: (def.period === 'daily' ? claimedDaily : claimedWeekly).includes(def.id),
      scheduled: false,
      endsAt: def.period === 'daily' ? ends.dailyEndsAt : ends.weeklyEndsAt,
      reward: { gold: def.reward.gold || 0, xp: recurringQuestXp(def), credits: def.reward.credits || 0, item: null }
    };
  });
  const locked = (p.level | 0) < DQ_UNLOCK_LEVEL;
  return {
    enabled: true, quests: locked ? [] : quests, dailyEndsAt: ends.dailyEndsAt, weeklyEndsAt: ends.weeklyEndsAt,
    claimable: locked ? 0 : quests.filter((q) => q.done && !q.claimed).length,
    locked, unlockLevel: DQ_UNLOCK_LEVEL
  };
}

// ---- סוכן ההתקדמות: דמות עוזרת בעולם שעונה לשחקנים על התקדמותם האמיתית
const AGENT_NAME = 'אקולוקו';
const AGENT_ID = 2147483647;   // מזהה חיובי (סכימת הלקוח דורשת playerId >= 1 גם ב-ev.house.say)
let AGENT = null;
const PROGRESS_WORDS = ['התקדמות', 'תקדמות', 'progress', 'הסטטוס', 'סטטוס', 'status', 'כמה ניקוד', 'הניקוד שלי', 'מה מצבי'];
function progressAgent() {
  if (AGENT) return AGENT;
  AGENT = {
    playerId: AGENT_ID, username: AGENT_NAME, account: null,
    roomId: null, lastRoomId: null, x: 480, y: 420, move: null, status: null, away: false, uv: null,
    outfit: { skin: 1, eyes: 1, hair: 0, shirt: 0, pants: 0, shoes: 0 }, worn: [],
    gold: 0, credits: 0, xp: 0, activityPoints: 0, level: 1, leadership: 0,
    bag: [], nextSlot: 1, questStates: {}, pets: [], house: null, scores: {}, round: null,
    petVisible: false, starterVersion: 0, recycle: {}, eco: {}, progress: {},
    tutorialDone: true, tutorialStep: 30, isAgent: true,
    badge: { mod: false, ranger: 0, premium: false, image: 0, mood: 0, color: 0 },
    gardenerLevel: 1, gardenerPoints: 0, inHouse: 0, editing: false,
    conn: null, lastSeq: 0, dirty: false, offlineAt: 0
  };
  return AGENT;
}
// הסוכן נכנס לחדר, עונה בצ'אט ויוצא אחרי דקה
function agentReply(p, text) {
  const roomId = p.roomId;
  if (!roomId) {
    // בתוך בית — הסוכן עונה בצ'אט של הבית
    if (!p.inHouse) return false;
    for (const q of houseMemberPlayers(p.inHouse)) {
      if (!q.conn) continue;
      sendFrame(q.conn, { t: 'ev.house.say', d: { playerId: AGENT_ID, username: AGENT_NAME, text, at: now() } });
    }
    return true;
  }
  const agent = progressAgent();
  if (agent.roomId && agent.roomId !== roomId) {
    roomSet(agent.roomId).delete(agent);
    broadcastVisible(agent.roomId, agent, { t: 'ev.player.left', d: { playerId: agent.playerId } });
    agent.roomId = null;
  }
  if (!agent.roomId) {
    agent.roomId = roomId;
    agent.x = 480; agent.y = 420;
    roomSet(roomId).add(agent);
    broadcastVisible(roomId, agent, { t: 'ev.player.joined', d: playerView(agent) }, null);
    const leaveIn = setTimeout(() => {
      if (agent.roomId !== roomId) return;
      roomSet(roomId).delete(agent);
      agent.roomId = null;
      broadcastVisible(roomId, agent, { t: 'ev.player.left', d: { playerId: agent.playerId } });
    }, 60000);
    if (leaveIn && leaveIn.unref) leaveIn.unref();
  }
  broadcastVisible(roomId, agent, { t: 'ev.chat', d: { playerId: agent.playerId, username: AGENT_NAME, text, at: now() } }, null);
  return true;
}
// דוח התקדמות בטקסט — זה מה שהסוכן מציג לשחקן
function progressText(p) {
  const s = progressSummary(p);
  const pct = Math.min(100, Math.round((s.xp / Math.max(1, s.xpToNext)) * 100));
  const lines = [
    '📊 התקדמות של ' + s.username + ':',
    'רמה ' + s.level + ' — ' + s.xp + '/' + s.xpToNext + ' ניקוד (' + pct + '%)',
    'זהב ' + s.gold + ' | קרדיטים ' + s.credits + ' | נקודות חלוץ ' + s.pioneerPoints,
    'משימות: ' + s.quests.done + '/' + s.quests.total + ' הושלמו, ' + s.quests.ready + ' מוכנות למסירה',
    'פריטים בתיק: ' + s.bag.items + ' | משחקים ששוחקו: ' + s.gamesPlayed,
    'דרגת סייר: ' + s.rangerLevel + ' | דרגת גנן: ' + s.gardenerLevel,
    s.house ? ('בית: סוג ' + s.house.type + ', ' + s.house.items + ' רכיבים, ' + s.house.plants + ' צמחים') : 'עדיין אין לך בית',
    'ימים פעילים: ' + s.activeDays
  ];
  return lines.join('\n');
}
// מצב כלכלי אישי: תרופות, כרטיסים, אלבומים וחבילות
function ecoState(p) {
  const st = p.eco && typeof p.eco === 'object' && !Array.isArray(p.eco) ? p.eco : (p.eco = {});
  if (!Array.isArray(st.potions)) st.potions = [];
  if (!Array.isArray(st.cards)) st.cards = [];
  if (!Array.isArray(st.packs)) st.packs = [];
  if (!Array.isArray(st.albums)) st.albums = [];
  if (!Array.isArray(st.usedCodes)) st.usedCodes = [];
  if (!Number.isFinite(Number(st.storageBonus))) st.storageBonus = 0;
  if (st.allow == null) st.allow = true;
  return st;
}
// קוד כרטיס תקין: EKO-<מזהה אלבום> או EKO-<מזהה אלבום>-<מספר סידורי>
function cardCodeAlbum(code) {
  const raw = String(code == null ? '' : code).trim().toUpperCase();
  const m = /^EKO-?(\d+)(?:-\d{1,6})?$/.exec(raw);
  if (!m) return 0;
  const albumId = Math.trunc(Number(m[1]) || 0);
  const cat = (CARD_CATALOG && CARD_CATALOG.catalog) || {};
  const albums = Array.isArray(cat.albums) ? cat.albums : [];
  return albums.some((a) => Number(a.id) === albumId) ? albumId : 0;
}
// כרטיסים של אלבום לפי הקטלוג
function albumCards(albumId) {
  const cat = (CARD_CATALOG && CARD_CATALOG.catalog) || {};
  const cards = Array.isArray(cat.cards) ? cat.cards : [];
  return cards.filter((c) => Number(c.album) === Number(albumId));
}
function questStateOf(p, taskId) {
  const st = p.questStates || (p.questStates = {});
  const v = st[taskId];
  if (v && typeof v === 'object') return { state: Number(v.state) || 1, progress: Number(v.progress) || 0 };
  return { state: typeof v === 'number' ? v : 1, progress: 0 };
}
function setQuestState(p, taskId, state, progress) {
  const st = p.questStates || (p.questStates = {});
  const cur = questStateOf(p, taskId);
  st[taskId] = { state: state == null ? cur.state : state, progress: progress == null ? cur.progress : progress };
  return st[taskId];
}
function questSourceFor(view) {
  const groupId = Math.trunc(Number(view && view.groupId) || 0);
  return groupId > 0 ? (QUESTS_BY_GROUP_ID.get(groupId) || []) : QUESTS;
}
function questTasksFor(p, view) {
  const selectedView = view === undefined ? QUEST_VIEW.get(p) : view;
  const source = questSourceFor(selectedView);
  const offset = Math.max(0, Math.trunc(Number(selectedView && selectedView.offset) || 0));
  const limit = Math.max(0, Math.min(100, Math.trunc(Number(selectedView && selectedView.limit) || 0)));
  const rows = limit > 0 ? source.slice(offset, offset + limit) : source;
  const level = Math.max(1, Math.trunc(Number(p.level) || 1));
  const out = [];
  for (const q of rows) {
    const s = questStateOf(p, q.taskId);
    let state = s.state || 1;
    // משימה שהרמה שלה גבוהה מרמת השחקן עדיין לא זמינה (הלקוח מסתיר ומציג נפתחת ברמה N).
    // משימה שכבר התחילה או הושלמה נשארת במצב שלה.
    if (state === QUEST_STATE.INIT && Math.max(1, Math.trunc(Number(q.level) || 1)) > level) state = QUEST_STATE.PENDING_LEVEL;
    out.push(Object.assign({}, q, { state: state, progress: s.progress || 0 }));
  }
  return out;
}
function activeQuestTasksFor(p) {
  const active = [];
  for (const [id, value] of Object.entries(p.questStates || {})) {
    const state = typeof value === 'number' ? value : Number(value && value.state) || 1;
    if (state !== QUEST_STATE.IN_PROGRESS) continue;
    const quest = QUEST_BY_TASK_ID.get(Math.trunc(Number(id) || 0));
    if (quest) active.push(quest);
  }
  return active;
}

// ---- משימות: מצבים והתקדמות אמיתית
// מצבי המשימה בלקוח (V): 0=PENDING_LEVEL 1=INIT 2=IN_PROGRESS 3=FULFILLED 4=FINISHED
const QUEST_STATE = { PENDING_LEVEL: 0, INIT: 1, IN_PROGRESS: 2, FULFILLED: 3, FINISHED: 4 };
// מונה סיבובים במשחקים — נשמר בתוך scores כדי לא להוסיף עמודה ל-DB
function gameCountOf(p, gameId) {
  const k = 'g:' + Math.trunc(Number(gameId) || 0);
  return Math.max(0, Math.trunc(Number((p.scores || {})[k]) || 0));
}
function bumpGameCount(p, gameId) {
  const gid = Math.trunc(Number(gameId) || 0);
  if (!gid) return;
  p.scores = Object.assign({}, p.scores || {});
  p.scores['g:' + gid] = gameCountOf(p, gid) + 1;
}
// FIX(2026-12-20 alan fixround3, w8a item8): cumulative score sum per game,
// stored alongside best ('<gid>') and play count ('g:<gid>') in p.scores.
function gameSumOf(p, gameId) {
  const gid = Math.trunc(Number(gameId) || 0);
  const sum = Math.max(0, Math.trunc(Number((p.scores || {})['sum:' + gid]) || 0));
  const best = Math.max(0, Math.trunc(Number((p.scores || {})[gid]) || 0));
  // FIX(2026-12-20 alan finisher, item8): pre-fix players have a best score but
  // no tracked sum; the effective sum is at least the best, so an in-progress
  // accumulated quest never shows its progress dropping to 0 after the fix.
  return Math.max(sum, best);
}
// יעד המשימה — מה שהשחקן רואה בסרגל ההתקדמות
function questTargetOf(q) {
  const type = Math.trunc(Number(q.type) || 0);
  const collect = Array.isArray(q.collect) ? q.collect : [];
  // סוג 9 עם כמה סוגי זבל — היעד הוא סך הכמויות הנדרשות
  if (type === 9 && collect.length > 1) {
    const sum = collect.reduce((a, c) => a + Math.max(0, Math.trunc(Number(c.qty) || 0)), 0);
    if (sum > 0) return sum;
  }
  return Math.max(1, Math.trunc(Number(q.target) || 1));
}
// סוג 9 — איסוף זבל למיחזור. הפריטים במלאי המיחזור (p.recycle), לא בתיק
function questCollectState(p, q) {
  const collect = Array.isArray(q.collect) ? q.collect : [];
  if (!collect.length) return { have: 0, need: 0, done: true, primary: 0, primaryNeed: 0 };
  let have = 0, need = 0, done = true;
  for (const c of collect) {
    const qty = Math.max(0, Math.trunc(Number(c.qty) || 0));
    const itemId = Math.trunc(Number(c.itemId) || 0);
    const own = Math.max(0, Math.trunc(Number((p.recycle || {})[String(itemId)]) || 0));
    have += Math.min(qty, own);
    need += qty;
    if (own < qty) done = false;
  }
  const primaryId = Math.trunc(Number(q.item) || 0);
  const pe = collect.find((c) => Math.trunc(Number(c.itemId) || 0) === primaryId) || collect[0];
  const primaryNeed = Math.max(0, Math.trunc(Number(pe.qty) || 0));
  const primaryItem = Math.trunc(Number(pe.itemId) || 0);
  const primary = Math.min(primaryNeed, Math.max(0, Math.trunc(Number((p.recycle || {})[String(primaryItem)]) || 0)));
  return { have, need, done, primary, primaryNeed };
}
// התקדמות נוכחית של משימה, לפי סוגה
function questProgressOf(p, q) {
  const type = Math.trunc(Number(q.type) || 0);
  const collect = Array.isArray(q.collect) ? q.collect : [];
  if (collect.length) return Math.min(questCollectState(p, q).have, questTargetOf(q));
  if (type === 5) {
    const gid = Math.trunc(Number(q.gameId) || 0);
    // FIX(2026-12-20 alan fixround3, w8a item8): rows flagged accumulated use
    // the sum of all recorded scores for the game, not the best single game.
    if (q.accumulated) return Math.min(gameSumOf(p, gid), questTargetOf(q));
    return Math.min(Math.max(0, Math.trunc(Number((p.scores || {})[gid]) || 0)), questTargetOf(q));
  }
  if (type === 8) {
    const itemId = Math.trunc(Number(q.item) || 0);
    if (!itemId) return 0;
    return (p.bag || []).some((b) => Number(b.itemId) === itemId) ? questTargetOf(q) : 0;
  }
  if (Math.trunc(Number(q.gameId) || 0) > 0) {
    return Math.min(gameCountOf(p, q.gameId), questTargetOf(q));
  }
  return Math.max(0, Math.trunc(Number(q.progress) || 0));
}
// האם המשימה מושלמת בפועל
function questComplete(p, q) {
  const type = Math.trunc(Number(q.type) || 0);
  const collect = Array.isArray(q.collect) ? q.collect : [];
  if (collect.length) return questCollectState(p, q).done;
  if (type === 8) {
    const itemId = Math.trunc(Number(q.item) || 0);
    return itemId > 0 && (p.bag || []).some((b) => Number(b.itemId) === itemId);
  }
  if (Math.trunc(Number(q.gameId) || 0) > 0 || type === 5) {
    return questProgressOf(p, q) >= questTargetOf(q);
  }
  return questStateOf(p, q.taskId).state === QUEST_STATE.FULFILLED;
}
// NPC-ים שנמצאים בחדר הנוכחי של השחקן — משמש למשימות דיבור (סוג 0)
function roomNpcIds(p) {
  const def = p && p.roomId ? roomDef(p.roomId) : null;
  if (!def || !Array.isArray(def.npcs)) return new Set();
  const out = new Set();
  for (const n of def.npcs) out.add(Math.trunc(Number(n.id)) || 0);
  return out;
}
// מעדכן מצב והתקדמות של כל המשימות הפעילות; מחזיר true אם משהו השתנה
function questRefresh(p, opts) {
  let changed = false;
  const npcs = roomNpcIds(p);
  for (const q of activeQuestTasksFor(p)) {
    const s = questStateOf(p, q.taskId);
    // סוג 0 — משימת דיבור עם NPC: הושלמה כשהשחקן נמצא בחדר שבו נמצא ה-NPC המבוקש.
    // הבדיקה כאן מגנה על משימה שנקבלה (או שנבדקה) בזמן שכבר היינו בחדר ה-NPC.
    if (Math.trunc(Number(q.type) || 0) === 0 && !(Array.isArray(q.collect) && q.collect.length)) {
      const endNpc = Math.trunc(Number(q.endNpc) || 0);
      if (endNpc && npcs.has(endNpc)) {
        setQuestState(p, q.taskId, QUEST_STATE.FULFILLED, questTargetOf(q));
        changed = true;
        continue;
      }
    }
    const prog = questProgressOf(p, q);
    if (prog !== s.progress) { setQuestState(p, q.taskId, s.state, prog); changed = true; }
    if (questComplete(p, q)) {
      setQuestState(p, q.taskId, QUEST_STATE.FULFILLED, questProgressOf(p, q));
      changed = true;
    }
  }
  if (changed) persist(p);
  if (changed && opts && opts.push && p.conn) {
    sendFrame(p.conn, { t: 'ev.quest.tasks', d: { tasks: questTasksFor(p) } });
  }
  return changed;
}
// משחק הסתיים — מעדכן את המשימות שמשויכות למשחק
function questBumpGame(p, gameId, score) {
  const gid = Math.trunc(Number(gameId) || 0);
  if (!gid) return;
  // המונה מתקדם רק אם השחקן השיג באמת ניקוד — אחרת אפשר היה לקדם משימה בלי לשחק
  const sc = Math.max(0, Math.trunc(Number(score) || 0));
  if (sc > 0) bumpGameCount(p, gid);
  if (sc > 0) { p.scores = Object.assign({}, p.scores || {}); p.scores['sum:' + gid] = gameSumOf(p, gid) + sc; } // FIX(2026-12-20 alan fixround3, w8a item8)
  progressBump(p, 'gamesPlayed', 1);
  for (const q of QUESTS_BY_GAME_ID.get(gid) || []) {
    const s = questStateOf(p, q.taskId);
    if (s.state !== QUEST_STATE.IN_PROGRESS) continue;
    if (Math.trunc(Number(q.type) || 0) === 5) {
      const best = Math.max(Number((p.scores || {})[gid]) || 0, Math.trunc(Number(score) || 0));
      p.scores = Object.assign({}, p.scores || {});
      p.scores[gid] = best;
    }
  }
  questRefresh(p, { push: true });
}
// משימות דיבור (סוג 0) מתגמרות כשהשחקן מגיע לחדר של ה-NPC שאליו צריך להגיע
function questNpcRoom(p, roomId) {
  const def = roomDef(roomId);
  if (!def) return false;
  const npcIds = new Set((def.npcs || []).map((n) => Number(n.id)));
  if (!npcIds.size) return false;
  let changed = false;
  for (const q of activeQuestTasksFor(p)) {
    const s = questStateOf(p, q.taskId);
    if (Math.trunc(Number(q.type) || 0) !== 0) continue;
    if (!npcIds.has(Math.trunc(Number(q.endNpc) || 0))) continue;
    setQuestState(p, q.taskId, QUEST_STATE.FULFILLED, questTargetOf(q));
    changed = true;
  }
  if (changed) {
    persist(p);
    if (p.conn) sendFrame(p.conn, { t: 'ev.quest.tasks', d: { tasks: questTasksFor(p) } });
  }
  return changed;
}

Object.assign(HANDLERS, {
  // ---- משימות
  // Privileged development-only test endpoints are intentionally not included in the public export.
  'quest.groups'(c, seq) {
    const p = c.player;
    const groups = new Map();
    for (const quest of QUESTS) {
      const groupId = Math.trunc(Number(quest.groupId) || 0);
      if (!groupId) continue;
      let group = groups.get(groupId);
      if (!group) {
        group = { groupId, groupType: Math.trunc(Number(quest.groupType) || 0), groupPriority: Math.trunc(Number(quest.groupPriority) || 0), total: 0, locked: 0, available: 0, active: 0, ready: 0, done: 0, minLevel: Infinity, maxLevel: 0 };
        groups.set(groupId, group);
      }
      group.total++;
      const level = Math.max(1, Math.trunc(Number(quest.level) || 1));
      group.minLevel = Math.min(group.minLevel, level);
      group.maxLevel = Math.max(group.maxLevel, level);
      let state = questStateOf(p, quest.taskId).state;
      if (state === QUEST_STATE.INIT && level > Math.max(1, Math.trunc(Number(p.level) || 1))) state = QUEST_STATE.PENDING_LEVEL;
      if (state === QUEST_STATE.PENDING_LEVEL) group.locked++;
      else if (state === QUEST_STATE.INIT) group.available++;
      else if (state === QUEST_STATE.IN_PROGRESS) group.active++;
      else if (state === QUEST_STATE.FULFILLED) group.ready++;
      else if (state === QUEST_STATE.FINISHED) group.done++;
    }
    const result = [...groups.values()].map((group) => ({ ...group, minLevel: Number.isFinite(group.minLevel) ? group.minLevel : 1 }))
      .sort((a, b) => a.groupPriority - b.groupPriority || a.groupId - b.groupId);
    sendOk(c, seq, { groups: result, total: QUESTS.length });
  },
  'quest.list'(c, seq, d) {
    const p = c.player;
    // רענון לפני החזרת הרשימה: משימת דיבור שהשחקן עומד בחדר ה-NPC תסמן מיד כהושלמה
    if (p.tutorialDone) questRefresh(p, { push: true });
    const request = d && typeof d === 'object' ? d : {};
    const hasView = Number(request.groupId) > 0 || Number(request.limit) > 0 || Number(request.offset) > 0;
    const view = hasView ? {
      groupId: Math.max(0, Math.trunc(Number(request.groupId) || 0)),
      offset: Math.max(0, Math.trunc(Number(request.offset) || 0)),
      limit: Math.max(1, Math.min(100, Math.trunc(Number(request.limit) || 100))),
    } : null;
    if (view) QUEST_VIEW.set(p, view); else QUEST_VIEW.delete(p);
    const stagedTasks = questTasksFor(p);
    // Keep onboarding missions first; staged storylines remain discoverable while the player learns the game.
    const tasks = p.tutorialDone || view
      ? stagedTasks
      : [...tutorialTasks(p), ...stagedTasks.filter((task) => Number(task.groupId) === 601)];
    const page = view ? {
      groupId: view.groupId, offset: view.offset, limit: view.limit,
      total: questSourceFor(view).length,
      hasMore: view.offset + tasks.length < questSourceFor(view).length,
    } : null;
    sendOk(c, seq, { tasks, level: p.level, premium: hasPremiumAccess(p), ...(page ? { page } : {}) }); // Per-task premium flags ride inside tasks.
  },
  'quest.accept'(c, seq, d) {
    const p = c.player;
    const taskId = Math.trunc(Number(d.taskId) || 0);
    if (!p.tutorialDone && (taskId === 1 || taskId === 2)) {
      setQuestState(p, taskId, 2, 0);
      persist(p);
      return sendOk(c, seq, { task: tutorialTask(taskId, 2) });
    }
    const q = QUEST_BY_TASK_ID.get(taskId) || null;
    if (!q) return sendErr(c, seq, 'NOT_FOUND');
    // משימה לחלוצים/פרמיום — נדרשת גישת פרמיום
    if (q.premium && !hasPremiumAccess(p)) return sendErr(c, seq, 'REQUIREMENTS_NOT_MET');
    // רמת השחקן נמוכה מרמת המשימה — עדיין לא זמינה
    if (questStateOf(p, taskId).state === QUEST_STATE.INIT && Math.max(1, Math.trunc(Number(q.level) || 1)) > Math.max(1, Math.trunc(Number(p.level) || 1))) return sendErr(c, seq, 'REQUIREMENTS_NOT_MET');
    const cur = questStateOf(p, taskId);
    // משימה שכבר הושלמה ושולמה — לא מאפשרים לקבל אותה שוב (מניעת תשלום כפול)
    if (cur.state === QUEST_STATE.FINISHED) {
      return sendOk(c, seq, { task: Object.assign({}, q, { state: QUEST_STATE.FINISHED, progress: cur.progress }) });
    }
    // משימה שכבר הושלמה (FULFILLED) — נשמרת ככך כדי שאפשר יהיה למסור אותה ל-NPC
    const s = cur.state === QUEST_STATE.FULFILLED
      ? setQuestState(p, taskId, QUEST_STATE.FULFILLED, null)
      : setQuestState(p, taskId, QUEST_STATE.IN_PROGRESS, null);
    persist(p);
    // רענון מצבים: משימת דיבור שהשחקן כבר עומד בחדר ה-NPC תסמן מיד כהושלמה
    questRefresh(p, { push: true });
    const st = questStateOf(p, taskId);
    sendOk(c, seq, { task: Object.assign({}, q, { state: st.state, progress: st.progress }) });
  },
  'quest.check'(c, seq, d) {
    const p = c.player;
    const taskId = Math.trunc(Number(d.taskId) || 0);
    const q = QUEST_BY_TASK_ID.get(taskId) || null;
    if (q) {
      const s = questStateOf(p, taskId);
      if (s.state === QUEST_STATE.IN_PROGRESS) {
        const prog = questProgressOf(p, q);
        const done = questComplete(p, q);
        setQuestState(p, taskId, done ? QUEST_STATE.FULFILLED : QUEST_STATE.IN_PROGRESS, prog);
        persist(p);
      }
    }
    sendOk(c, seq, {});
  },
  'quest.finish'(c, seq, d) {
    const p = c.player;
    const taskId = Math.trunc(Number(d.taskId) || 0);
    if (!p.tutorialDone && (taskId === 1 || taskId === 2)) {
      const s = questStateOf(p, taskId);
      if (s.state === QUEST_STATE.FINISHED) {
        return sendOk(c, seq, { taskId, questId: tutorialTask(taskId, 4).questId, gold: 0, xp: 0, credits: 0, item: null, wallet: walletOf(p, false), replayed: true, alreadyPaid: true, tasks: tutorialTasks(p) });
      }
      setQuestState(p, taskId, QUEST_STATE.FINISHED, 0);
      const { reward } = tutorialTask(taskId, QUEST_STATE.FINISHED);
      p.gold += reward.gold;
      const upTut = addXp(p, reward.xp);
      progressBump(p, 'questsDone', 1);
      progressBump(p, 'goldEarned', reward.gold);
      progressBump(p, 'xpEarned', reward.xp);
      p.dirty = true;
      persist(p);
      return sendOk(c, seq, { taskId, questId: tutorialTask(taskId, 4).questId, gold: reward.gold, xp: reward.xp, credits: 0, item: null, wallet: walletOf(p, upTut), replayed: false, tasks: tutorialTasks(p) });
    }
    const q = QUEST_BY_TASK_ID.get(taskId);
    if (!q) return sendErr(c, seq, 'NOT_FOUND');
    const s = questStateOf(p, taskId);
    if (s.state === QUEST_STATE.FINISHED) {
      return sendOk(c, seq, { taskId, questId: q.questId, gold: 0, xp: 0, credits: 0, item: null, wallet: walletOf(p, false), replayed: true, alreadyPaid: true, tasks: questTasksFor(p) });
    }
    // Atlas and side tasks are optional once-only contracts; no claiming future or unaccepted rewards.
    if (q.taskId>=70901 && (Math.max(1,p.level|0)<Math.max(1,q.level|0) || (s.state!==QUEST_STATE.IN_PROGRESS && s.state!==QUEST_STATE.FULFILLED))) return sendErr(c,seq,'QUEST_NOT_COMPLETED');
    // אי אפשר לקחת פרס על משימה שלא הושלמה — מחשבים את ההתקדמות מחדש
    const prog = questProgressOf(p, q);
    if (s.state !== QUEST_STATE.FULFILLED && !questComplete(p, q)) {
      setQuestState(p, taskId, QUEST_STATE.IN_PROGRESS, prog);
      persist(p);
      return sendErr(c, seq, 'QUEST_NOT_COMPLETED', { progress: prog, target: questTargetOf(q) });
    }
    // סוג 8 — הפריט חייב להיות בתיק של השחקן לפני התשלום
    if (Math.trunc(Number(q.type) || 0) === 8 && Number(q.item) > 0 &&
        !(p.bag || []).some((b) => Number(b.itemId) === Number(q.item))) {
      return sendErr(c, seq, 'QUEST_NOT_COMPLETED', { progress: 0, target: questTargetOf(q) });
    }
    const reward = q.reward || {};
    const gold = Math.max(0, Math.trunc(Number(reward.gold) || 0));
    const xp = Math.max(0, Math.trunc(Number(reward.xp) || 0));
    const credits = Math.max(0, Math.trunc(Number(reward.credits) || 0));
    p.gold += gold;
    p.credits += credits;
    const up = addXp(p, xp);
    let item = null;
    const ri = (q.rewardItem && Number(q.rewardItem.id)) ? q.rewardItem : (Number(reward.item) ? { id: Number(reward.item), invType: 0, days: 0 } : null);
    if (ri) {
      const entry = giveItemToBag(p, ri.id, Math.trunc(Number(ri.days) || 0));
      if (entry) item = { id: entry.itemId, slot: entry.slotId, days: entry.daysLeft || 0 };
    }
    // סוג 8 — הפריט נמסר ל-NPC ויוצא מהתיק
    if (Math.trunc(Number(q.type) || 0) === 8 && Number(q.item) > 0) {
      const i = (p.bag || []).findIndex((b) => Number(b.itemId) === Number(q.item));
      if (i >= 0) p.bag.splice(i, 1);
    }
    // סוג 9 — הזבל שנאסף נגרע מהמלאי (הלקוח מעדכן את התצוגה בעצמו)
    const collect = Array.isArray(q.collect) ? q.collect : [];
    for (const c of collect) {
      const itemId = Math.trunc(Number(c.itemId) || 0);
      const need = Math.max(0, Math.trunc(Number(c.qty) || 0));
      if (!itemId || need <= 0) continue;
      const have = Math.max(0, Math.trunc(Number((p.recycle || {})[String(itemId)]) || 0));
      const used = Math.min(need, have);
      if (used > 0) recycleAdd(p, itemId, -used);
    }
    setQuestState(p, taskId, QUEST_STATE.FINISHED, questTargetOf(q));
    progressBump(p, 'questsDone', 1);
    progressBump(p, 'goldEarned', gold);
    progressBump(p, 'xpEarned', xp);
    persist(p);
    // רענון אחרון: הפריט שנמסר יצא מהתיק, ומשימות אחרות עשויות להתקדם בעקבותיו
    questRefresh(p, { push: true });
    sendOk(c, seq, { taskId, questId: q.questId, gold, xp, credits, item, wallet: walletOf(p, up), replayed: false, tasks: questTasksFor(p) });
  },
  'quest.help.candidates'(c, seq) { sendOk(c, seq, { gameId: 0, left: 0, seconds: 0, buddies: [] }); },
  'quest.help.ask'(c, seq) { sendOk(c, seq, { helpId: 0, gameId: 0, left: 0, seconds: 0, name: '' }); },
  'quest.help.answer'(c, seq) { sendOk(c, seq, { gameId: 0 }); },
  'quest.help.cancel'(c, seq) { sendOk(c, seq, {}); },

  // ---- משחקי מיני
  'game.enter'(c, seq, d) {
    const p = c.player;
    const gameId = Math.trunc(Number(d.gameId) || 0);
    if (gameId <= 0) return sendErr(c, seq, 'BAD_REQUEST');
    if (!isKnownGame(gameId)) return sendErr(c, seq, 'GAME_NOT_FOUND'); // FIX(2026-12-20 alan fixround1, item31)
    const round = newRoundId();
    ROUNDS.set(round, { playerId: p.playerId, gameId, startedAt: Date.now(), frames: 0, seq: 0, batches: [] });
    roundSave(round); // FIX(2026-12-20 alan fixround1): the round survives a restart
    if (ROUNDS.size > MAX_ROUNDS) ROUNDS.delete(ROUNDS.keys().next().value);
    p.round = round;
    console.log('[game] game=' + gameId + ' player=' + p.playerId + ' start round=' + round);
    sendOk(c, seq, { gameId, round });
  },
  'game.start'(c, seq, d) {
    const p = c.player;
    const gameId = Math.trunc(Number(d.gameId) || 0);
    if (gameId > 0 && !isKnownGame(gameId)) return sendErr(c, seq, 'GAME_NOT_FOUND'); // FIX(2026-12-20 alan fixround1, item31)
    let round = p.round && (ROUNDS.get(p.round) || roundLoad(p.round)) ? p.round : null;
    if (!round) {
      round = newRoundId();
      ROUNDS.set(round, { playerId: p.playerId, gameId, startedAt: Date.now(), frames: 0, seq: 0, batches: [] });
      roundSave(round);
      p.round = round;
    }
    const r = ROUNDS.get(round);
    if (gameId > 0) { r.gameId = gameId; roundSave(round); }
    console.log('[game] game=' + r.gameId + ' player=' + p.playerId + ' start round=' + round);
    sendOk(c, seq, { gameId: r.gameId, round, startedAt: r.startedAt, duplicate: false });
  },
  'game.session'(c, seq) { sendOk(c, seq, { verify: false }); },
  'game.input'(c, seq, d) {
    const session = String(d.session || '');
    const r = ROUNDS.get(session) || roundLoad(session); // FIX(2026-12-20 alan fixround1)
    const seqNo = Math.max(0, Math.trunc(Number(d.seq) || 0));
    if (!r) return sendOk(c, seq, { frames: 0, seq: seqNo });
    if (Array.isArray(d.ev) && d.ev.length) r.batches.push(d.ev);
    r.frames += 1;
    r.seq = seqNo;
    sendOk(c, seq, { frames: r.frames, seq: r.seq });
  },
  'game.log'(c, seq, d) {
    const session = String(d.session || '');
    const from = Math.max(0, Math.trunc(Number(d.from) || 0));
    const r = ROUNDS.get(session) || roundLoad(session); // FIX(2026-12-20 alan fixround1)
    if (!r) return sendOk(c, seq, { batches: [], next: from, done: true });
    const batches = r.batches.slice(from);
    r.batches.length = 0;
    sendOk(c, seq, { batches, next: from + batches.length, done: true });
  },
  'game.over'(c, seq, d) {
    const p = c.player;
    const round = String(d.round || '') || (p.round ? String(p.round) : '');
    // FIX(2026-12-20 alan fixround1): fall back to the persisted round; a round
    // that exists nowhere is SESSION_LOST, never a silent zeroing.
    const r = round ? (ROUNDS.get(round) || roundLoad(round)) : null;
    if (!r) {
      const dg = Math.trunc(Number(d.gameId) || 0);
      if (dg > 0 && !isKnownGame(dg)) return sendErr(c, seq, 'GAME_NOT_FOUND');
      console.log('[game] game=' + dg + ' player=' + p.playerId + ' over score=0 paid=0 reason=session_lost');
      return sendErr(c, seq, 'SESSION_LOST');
    }
    const gameId = r.gameId;
    const playMs = Math.max(0, Date.now() - r.startedAt);
    roundDrop(round);
    if (p.round === round) p.round = null;
    if (r.playerId !== p.playerId || playMs > 2 * 3600 * 1000) {
      console.log('[game] game=' + gameId + ' player=' + p.playerId + ' over score=0 paid=0 reason=invalid_round');
      return sendErr(c, seq, 'SESSION_LOST');
    }
    // ניקוד מתקבל רק עבור סבב תקין של השחקן (לא סבב של אחר ולא סבב שפג תוקפו).
    // הלקוח שולח game.over בלי session/frame כשהמסלול המאומת כבוי (verify:false),
    // ולכן אין לדרוש frames — אחרת כל הניקוד האמיתי מאפס.
    // FIX(2026-12-20 alan fixround1, item31): per-game score cap from the
    // catalog class (throw games), global cap otherwise.
    const raw = Math.max(0, Math.min(gameScoreCap(gameId), Math.trunc(Number(d.score) || 0)));
    const score = raw;
    const gold = Math.min(5000, Math.floor(score / GAME_GOLD_DIV));
    const xp = Math.min(5000, score * GAME_XP_MUL);
    p.gold += gold;
    const up = addXp(p, xp);
    p.scores = Object.assign({}, p.scores || {});
    if (gameId && score > 0) p.scores[gameId] = Math.max(Number(p.scores[gameId]) || 0, score);
    // משימות משחק: סוג 5 = ניקוד, שאר הסוגים = מספר סיבובים
    questBumpGame(p, gameId, score);
    persist(p);
    console.log('[game] game=' + gameId + ' player=' + p.playerId + ' over score=' + score + ' paid=' + gold + ' reason=ok');
    sendOk(c, seq, { gameId, score, gold, xp, playMs, wallet: walletOf(p, up), replayed: false });
  },
  'game.exit'(c, seq, d) {
    const p = c.player;
    const round = String(d.round || '');
    if (round) roundDrop(round); // FIX(2026-12-20 alan fixround1)
    if (p.round === round) p.round = null;
    sendOk(c, seq, {});
  },
  'game.scores'(c, seq, d) {
    const p = c.player;
    const gameId = Math.trunc(Number(d.gameId) || 0);
    const type = Math.trunc(Number(d.type) || 224);
    const best = Number((p.scores || {})[gameId]) || 0;
    // טבלת שיאים: עשרת השחקנים הטובים ביותר במשחק הזה, מכל המסד
    let top = [];
    try {
      const rows = db.prepare('SELECT p.scores AS scores, a.username AS username FROM players p JOIN accounts a ON a.id = p.account_id').all();
      const list = [];
      for (const row of rows) {
        let sc = {};
        try { sc = JSON.parse(row.scores || '{}'); } catch (e) {}
        const v = Math.trunc(Number(sc[gameId]) || 0);
        if (v > 0) list.push({ name: String(row.username || ''), score: v });
      }
      list.sort((a, b) => b.score - a.score || (a.name < b.name ? -1 : 1));
      top = list.slice(0, 10);
    } catch (e) {}
    sendOk(c, seq, { gameId, type, best, top });
  },
  'game.pending'(c, seq) { sendOk(c, seq, { pending: null }); },
  'game.paper'(c, seq) { sendOk(c, seq, {}); },

  // ---- חיות מחמד
  'pet.get'(c, seq) {
    const p = c.player;
    const pet = p.pets && p.pets.length ? p.pets[0] : null;
    if (pet && petApplyDecay(pet)) persist(p); // FIX(2026-12-20 alan fixround3, w8a item27)
    sendOk(c, seq, {
      pet: pet ? petView(pet) : null, dead: null, trainerLevel: p.level,
      adopted: p.pets.length, gold: p.gold, premium: false, hidden: !p.petVisible
    });
  },
  'pet.show'(c, seq) {
    const p = c.player;
    const pet = p.pets && p.pets.length ? p.pets[0] : null;
    p.petVisible = true;
    persist(p);
    sendOk(c, seq, { pet: pet ? { animalId: pet.animalId, typeLevel: pet.typeLevel || 1, size: Math.min(5, Math.max(1, pet.size || 1)) } : null });
    if (pet) {
      sendFrame(c, { t: 'ev.pet.shown', d: { playerId: p.playerId, pet: petDisplay(pet) } });
      broadcastPet(p);
    }
  },
  'pet.hide'(c, seq) {
    const p = c.player;
    p.petVisible = false;
    persist(p);
    sendOk(c, seq, {});
    sendFrame(c, { t: 'ev.pet.shown', d: { playerId: p.playerId, pet: null } });
  },
  'pet.emote'(c, seq) { sendOk(c, seq, {}); },
  'pet.game.start'(c, seq, d) {
    const p = c.player;
    const gameId = Math.trunc(Number(d.gameId) || 0);
    const price = 15;
    if (p.gold < price) return sendErr(c, seq, 'NOT_ENOUGH_GOLD');
    p.gold -= price;
    const token = randomBytes(32).toString('base64url');
    PET_GAMES.set(token, { playerId: p.playerId, gameId, startedAt: Date.now() });
    persist(p);
    sendOk(c, seq, { token, price, gold: p.gold });
  },
  'pet.game.end'(c, seq, d) {
    const p = c.player;
    const token = String(d.token || '');
    const g = PET_GAMES.get(token);
    if (!g || g.playerId !== p.playerId) return sendErr(c, seq, 'NOT_FOUND');
    PET_GAMES.delete(token);
    // החיה שוחקת — מתגמלים בזהב ובניקוד ומרעננים אותה
    const reward = 10;
    p.gold += reward;
    const pet = p.pets && p.pets.length ? p.pets[0] : null;
    if (pet) {
      pet.happy = Math.min(100, (Number(pet.happy) || 0) + 10);
      pet.clean = Math.max(0, (Number(pet.clean) || 0) - 10);
    }
    addXp(p, 20);
    persist(p);
    sendOk(c, seq, { satisfied: true });
  },
  'pet.game.exit'(c, seq, d) {
    const p = c.player;
    const token = String(d.token || '');
    if (!token) return sendOk(c, seq, { gold: p.gold });
    const g = PET_GAMES.get(token);
    if (!g || g.playerId !== p.playerId) return sendErr(c, seq, 'PET_NOT_FOUND');
    PET_GAMES.delete(token);
    // יציאה מוקדמת — מחזירים חצי ממחיר המשחק רק עבור סבב ששולם על ידי השחקן
    const refund = 8;
    p.gold += refund;
    persist(p);
    sendOk(c, seq, { gold: p.gold });
  },

  // ---- בית
  'house.static'(c, seq) { sendOk(c, seq, HOUSE_STATIC || {}); },
  'house.me'(c, seq) {
    const p = c.player;
    if (p.house) { houseAdvance(p.house); houseAdvanceMove(p); }
    sendOk(c, seq, houseViewer(p));
  },
  'house.enter'(c, seq, d) {
    const p = c.player;
    const ownerId = d.ownerId ? Math.trunc(Number(d.ownerId)) : p.playerId;
    if (!(ownerId > 0)) return sendErr(c, seq, 'HOUSE_NOT_OWNED');
    // Repair older player rows that predate the starter-house initializer.
    if (ownerId === p.playerId && !p.house) {
      const type = starterHouseType();
      if (type) { p.house = newHouse(Number(type.id)); normalizeHouse(p); p.dirty = true; persist(p); }
    }
    const live = players.has(ownerId);
    let owner = players.get(ownerId);
    if (!owner) {
      const acc = db.prepare('SELECT * FROM accounts WHERE id = ?').get(ownerId);
      if (!acc) return sendErr(c, seq, 'HOUSE_NOT_OWNED');
      owner = loadPlayer(acc);
    }
    const res = houseEnter(c, seq, p, owner);
    if (!live) players.delete(ownerId);
    return res;
  },
  'house.leave'(c, seq) {
    const p = c.player;
    const ownerId = p.inHouse;
    if (ownerId) {
      p.inHouse = 0; p.editing = false;
      for (const q of houseMemberPlayers(ownerId)) {
        if (q.playerId === p.playerId || !q.conn) continue;
        sendFrame(q.conn, { t: 'ev.house.left', d: { playerId: p.playerId, how: 'gone' } });
      }
    }
    // יציאה מהבית מחזירה את השחקן לעולם: לחדר האחרון אם הוא תקף, אחרת לחדר הבית
    if (!p.roomId) {
      let back = (p.lastRoomId && ROOMS[p.lastRoomId]) ? String(p.lastRoomId) : HOME_ROOM;
      const backGate = gateForRoom(back);
      if (pioneerBlocked(p, back)) back = (backGate && backGate.back && ROOMS[backGate.back]) ? String(backGate.back) : HOME_ROOM;
      else if (backGate) {
        for (const itemId of backGate.items) {
          if (!playerHasGateItem(p, itemId, !!backGate.wear)) {
            back = (backGate.back && ROOMS[backGate.back]) ? String(backGate.back) : HOME_ROOM;
            break;
          }
        }
      }
      if (!ROOMS[back]) back = HOME_ROOM;
      enterRoom(p, back);
      broadcastVisible(back, p, { t: 'ev.player.joined', d: playerView(p), how: 'teleport' });
      broadcastPet(p);
      recycleNotifyRoom(back, p);
      sendOk(c, seq, {});
      return undefined;
    }
    sendOk(c, seq, {});
  },
  'house.edit'(c, seq, d) {
    const p = c.player;
    const on = !!d.on;
    p.editing = on;
    sendOk(c, seq, {});
    for (const q of houseMemberPlayers(p.inHouse)) {
      if (q.playerId === p.playerId || !q.conn) continue;
      sendFrame(q.conn, { t: 'ev.house.edit', d: { playerId: p.playerId, on } });
    }
  },
  'house.move'(c, seq, d) {
    const p = c.player;
    const loc = Number(d.loc) === 2 ? 2 : 1;
    const x = Math.round(Number(d.x) || 0);
    const y = Math.round(Number(d.y) || 0);
    p.houseLoc = loc; p.houseX = x; p.houseY = y; p.houseRun = !!d.run;
    sendOk(c, seq, {});
    for (const q of houseMemberPlayers(p.inHouse)) {
      if (q.playerId === p.playerId || !q.conn) continue;
      sendFrame(q.conn, { t: 'ev.house.move', d: { playerId: p.playerId, loc, x, y, run: !!d.run } });
    }
  },
  'house.say'(c, seq, d) {
    const p = c.player;
    if (!p.inHouse) return sendErr(c, seq, 'HOUSE_NOT_INSIDE');
    const text = String(d.text == null ? '' : d.text).slice(0, 120).trim();
    if (!text) return sendErr(c, seq, 'BAD_REQUEST');
    sendOk(c, seq, { text });
    for (const q of houseMemberPlayers(p.inHouse)) {
      if (q.playerId === p.playerId || !q.conn) continue;
      sendFrame(q.conn, { t: 'ev.house.say', d: { playerId: p.playerId, username: p.username, text, at: now() } });
    }
    const low = text.toLowerCase();
    if (PROGRESS_WORDS.some((w) => low.indexOf(w) >= 0)) agentReply(p, progressText(p));
  },
  'house.lock'(c, seq, d) {
    const p = c.player;
    if (!p.house) return sendErr(c, seq, 'HOUSE_NOT_OWNED');
    p.house.locked = d.locked == null ? !p.house.locked : !!d.locked;
    persist(p);
    sendOk(c, seq, { locked: !!p.house.locked });
    pushHouseStateToOthers(p);
    for (const q of players.values()) {
      if (q.playerId === p.playerId || !q.conn) continue;
      sendFrame(q.conn, { t: 'ev.house.locked', d: { playerId: p.playerId, locked: !!p.house.locked } });
    }
  },
  'house.event'(c, seq, d) {
    const p = c.player;
    sendOk(c, seq, {});
    const evId = Math.trunc(Number(d.eventId) || 0);
    const ev = (HOUSE_STATIC.events || []).find((e) => Number(e.id) === evId);
    if (ev) {
      for (const q of houseMemberPlayers(p.inHouse)) {
        if (q.playerId === p.playerId || !q.conn) continue;
        sendFrame(q.conn, { t: 'ev.house.event', d: { eventId: evId, type: Number(ev.type) || 0 } });
      }
    }
  },
  'house.storage'(c, seq) {
    const p = c.player;
    const owner = houseOwnerOf(p);
    sendOk(c, seq, { items: owner && owner.house ? (owner.house.storage || []).map(houseItemView) : [] });
  },
  'house.place'(c, seq, d) {
    const p = c.player;
    if (!p.house) return sendErr(c, seq, 'HOUSE_NOT_OWNED');
    if (p.inHouse && p.inHouse !== p.playerId) return sendErr(c, seq, 'HOUSE_NOT_OWNER');
    const incomingChanges = Array.isArray(d.changes) ? d.changes.slice(0, 150) : [];
    // פריט יכול להופיע פעם אחת בלבד בבקשת הצבה; במקרה של כפילות, המיקום האחרון גובר.
    // כך אותו אובייקט לא יידחף כמה פעמים לרשימת הפריטים ויוצג כריהוט כפול.
    const changesById = new Map();
    for (const ch of incomingChanges) changesById.set(Math.trunc(Number(ch.id) || 0), ch);
    const changes = Array.from(changesById.values());
    const items = Array.isArray(p.house.items) ? p.house.items : [];
    const storage = Array.isArray(p.house.storage) ? p.house.storage : [];
    const findEntry = (id) => items.find((x) => Number(x.id) === id || Number(x.instanceId) === id)
      || storage.find((x) => Number(x.id) === id || Number(x.instanceId) === id);
    // אימות לפני שינוי: הפריט בבעלות השחקן, האריח בטווח והדרישות מתקיימות.
    // כמו בייצור (נבדק מול ekoloko.org): אין דחיית התנגשות אריחים בצד השרת —
    // הלקוח מציע רק מיקומים פנויים, ובייצור הושמו בהצלחה שני פריטים על אותו אריח.
    const planned = [];
    const movedIds = new Set(changes.map((ch) => Math.trunc(Number(ch.id) || 0)));
    for (const ch of changes) {
      const id = Math.trunc(Number(ch.id) || 0);
      let tile = Math.trunc(Number(ch.tile));
      if (!Number.isFinite(tile) || tile < 0) tile = -1;   // -1 = החזרה למחסנית
      if (tile > 9999) return sendErr(c, seq, 'HOUSE_PLACE_OUTSIDE');
      const entry = findEntry(id);
      if (!entry) return sendErr(c, seq, 'HOUSE_ITEM_NOT_FOUND');
      if (tile >= 0) {
        const def = HOUSE_ITEMS.get(Math.trunc(Number(entry.itemId) || 0));
        if (!def) return sendErr(c, seq, 'ITEM_NOT_AVAILABLE');
        const requirementError = houseItemRequirementError(p, def);
        if (requirementError) return sendErr(c, seq, requirementError);
      }
      planned.push({ entry, tile, align: !!ch.align });
    }
    if (planned.some((x) => x.tile >= 0)) {
      const baseUnits = items.filter((x) => Number(x.tile) >= 0 && !movedIds.has(Number(x.id)) && !movedIds.has(Number(x.instanceId)))
        .reduce((sum, x) => sum + houseEntryElectricUnits(x), 0);
      const plannedUnits = planned.filter((x) => x.tile >= 0).reduce((sum, x) => sum + houseEntryElectricUnits(x.entry), 0);
      if (plannedUnits > Math.max(0, houseElectricCapacity(p.house) - baseUnits)) return sendErr(c, seq, 'REQUIREMENTS_NOT_MET');
    }
    // מוציאים את כל הפריטים המשתנים משתי הרשימות ואז מחזירים לפי המיקום החדש
    const movedEntries = new Set(planned.map((x) => x.entry));
    p.house.items = items.filter((x) => !movedEntries.has(x));
    p.house.storage = storage.filter((x) => !movedEntries.has(x));
    for (const { entry, tile, align } of planned) {
      entry.tile = tile;
      entry.align = align;
      if (tile >= 0) p.house.items.push(entry); else p.house.storage.push(entry);
    }
    persist(p);
    sendOk(c, seq, { house: houseState(p) });
    pushHouseStateToOthers(p);
  },
  'house.plant.op'(c, seq, d) {
    const p = c.player;
    const owner = houseOwnerOf(p);
    if (!owner || !owner.house) return sendErr(c, seq, 'HOUSE_NOT_INSIDE');
    // הגינה של בעל הבית — אורח לא משקה, קוצר או מוחק צמחים
    if (owner.playerId !== p.playerId) return sendErr(c, seq, 'HOUSE_NOT_OWNER');
    const tile = Math.trunc(Number(d.tile) || 0);
    const r = housePlantOp(p, owner, tile);
    if (r.error) return sendErr(c, seq, r.error);
    persist(p);
    if (owner.playerId !== p.playerId) persist(owner);
    sendOk(c, seq, { op: r.op, plantId: r.plantId, gardenerLevel: p.gardenerLevel, gardenerPoints: p.gardenerPoints, levelUp: r.levelUp, crops: r.crops });
    pushHouseNotes(p);
    pushHouseStateToOthers(p);
    // יבול שנכנס למלאי המיחזור מקדם משימות איסוף (כולל משימות הדחלילבוט בבית)
    if (r.op === 'crop') questRefresh(p, { push: true });
    if (r.levelUp) adminPush(p, { t: 'ev.house.viewer', d: { gardenerLevel: p.gardenerLevel, gardenerPoints: p.gardenerPoints } });
  },
  'house.plant.op.many'(c, seq, d) {
    const p = c.player;
    const owner = houseOwnerOf(p);
    if (!owner || !owner.house) return sendErr(c, seq, 'HOUSE_NOT_INSIDE');
    if (owner.playerId !== p.playerId) return sendErr(c, seq, 'HOUSE_NOT_OWNER');
    const tiles = Array.isArray(d.tiles) ? d.tiles.slice(0, 100) : [];
    const results = [], skipped = [], crops = [];
    let levelUp = false;
    for (const t of tiles) {
      const tile = Math.trunc(Number(t) || 0);
      const r = housePlantOp(p, owner, tile);
      if (r.error) { skipped.push(tile); continue; }
      results.push({ tile, op: r.op, plantId: r.plantId });
      for (const c of r.crops) crops.push(c);
      if (r.levelUp) levelUp = true;
    }
    persist(p);
    if (owner.playerId !== p.playerId) persist(owner);
    sendOk(c, seq, { results, skipped, gardenerLevel: p.gardenerLevel, gardenerPoints: p.gardenerPoints, levelUp, crops });
    pushHouseNotes(p);
    pushHouseStateToOthers(p);
    if (results.some((x) => x.op === 'crop')) questRefresh(p, { push: true });
  },
  // ---- קניית חיה, האכלה וניקוי
  'pet.buy'(c, seq, d) {
    const p = c.player;
    const storeId = Math.trunc(Number(d.storeId) || 0);
    const animalId = Math.trunc(Number(d.animalId) || 0);
    const firstName = Math.max(1, Math.trunc(Number(d.firstName) || 0));
    const lastName = Math.max(1, Math.trunc(Number(d.lastName) || 0));
    const animal = findAnimalInStore(storeId, animalId);
    console.log('[petflow] pet.buy player=' + p.playerId + ' store=' + storeId + ' animal=' + animalId + ' found=' + !!animal);
    if (!animal) { console.log('[petflow] pet.buy player=' + p.playerId + ' -> ANIMAL_NOT_AVAILABLE'); return sendErr(c, seq, 'ANIMAL_NOT_AVAILABLE'); }
    // FIX(2026-12-20 alan fixround1, petpass): adoption requires a live quiz pass
    // (>=75% within 10 minutes, single-use) for animals whose quiz has a key;
    // on a memory miss the persisted pass is loaded, so a restart between
    // quiz.over and pet.buy cannot eat a legitimate pass.
    const needQuiz = Math.trunc(Number(animal.quizId) || 0);
    let buyPasses = null;
    if (Array.isArray(QUIZ_ANSWERS[needQuiz])) {
      buyPasses = QUIZ_PASSES.get(p.playerId) || null;
      let passAt = buyPasses ? Number(buyPasses.get(needQuiz) || 0) : 0;
      if (!passAt || now() - passAt > 600) {
        const dbPassAt = passLoad(p.playerId, needQuiz);
        if (dbPassAt && now() - dbPassAt <= 600) {
          passAt = dbPassAt;
          if (!buyPasses) { buyPasses = new Map(); QUIZ_PASSES.set(p.playerId, buyPasses); }
          buyPasses.set(needQuiz, dbPassAt);
        }
      }
      if (!passAt || now() - passAt > 600) { console.log('[petflow] pet.buy player=' + p.playerId + ' -> QUIZ_REQUIRED needQuiz=' + needQuiz + ' passAt=' + passAt); return sendErr(c, seq, 'QUIZ_REQUIRED'); }
    }
    const price = Math.max(0, Math.trunc(Number(animal.price) || 0));
    if (price > p.gold) return sendErr(c, seq, 'NOT_ENOUGH_GOLD');
    p.gold -= price;
    const pet = {
      animalId, typeLevel: Math.trunc(Number(animal.typeLevel) || 1), size: 1,
      firstName, lastName, daysLeft: Math.max(1, Math.trunc(Number(animal.maxAge) || 14)),
      happy: 100, clean: 100, food: 100, adoptedAt: now(), needsTickAt: Date.now(), adoptDay: israelToday(), hidden: false
    };
    p.pets = [pet].concat(Array.isArray(p.pets) ? p.pets : []);
    p.petVisible = true;
    if (buyPasses) { buyPasses.delete(needQuiz); passDelete(p.playerId, needQuiz); } // FIX(2026-12-20 alan fixround1, petpass): the pass is single-use in both stores
    console.log('[petflow] pet.buy player=' + p.playerId + ' -> OK animal=' + animalId + ' price=' + price + ' gold=' + p.gold);
    persist(p);
    sendOk(c, seq, { pet: petView(pet), trainerLevel: p.level, price, gold: p.gold, replayed: false });
    sendFrame(c, { t: 'ev.pet.shown', d: { playerId: p.playerId, pet: petDisplay(pet) } });
    broadcastPet(p);
  },
  'pet.food'(c, seq, d) {
    const p = c.player;
    const pet = p.pets && p.pets.length ? p.pets[0] : null;
    if (!pet) return sendErr(c, seq, 'NO_PET');
    const foodId = Math.trunc(Number(d.foodId) || 0);
    const animal = findAnimal(pet.animalId) || {};
    const foods = Array.isArray(animal.foods) ? animal.foods : [];
    const food = foods.find((f) => Number(f.id) === foodId);
    if (!food) return sendErr(c, seq, 'FOOD_NOT_AVAILABLE');
    const price = Math.max(0, Math.trunc(Number(food.price) || 0));
    // חיה שבעה — לא גובים כסף
    const full = (Number(pet.food) || 0) >= 100;
    const cost = full ? 0 : price;
    if (cost > p.gold) return sendErr(c, seq, 'NOT_ENOUGH_GOLD');
    p.gold -= cost;
    pet.needsTickAt = Date.now(); // FIX(2026-12-20 alan fixround3, w8a item27)
    pet.food = 100;
    pet.happy = Math.min(100, (Number(pet.happy) || 0) + 20);
    persist(p);
    sendOk(c, seq, { foodId, price: cost, gold: p.gold, satisfied: true, replayed: false });
  },
  'pet.clean'(c, seq) {
    const p = c.player;
    const pet = p.pets && p.pets.length ? p.pets[0] : null;
    if (!pet) return sendErr(c, seq, 'NO_PET');
    const animal = findAnimal(pet.animalId) || {};
    const price = Math.max(0, Math.trunc(Number(animal.cleanPrice) || 0));
    if (price > p.gold) return sendErr(c, seq, 'NOT_ENOUGH_GOLD');
    p.gold -= price;
    const round = newRoundId();
    ROUNDS.set(round, { playerId: p.playerId, gameId: PET_CLEAN_GAME_ID, startedAt: Date.now(), frames: 0, seq: 0, batches: [], kind: 'pet.clean' });
    roundSave(round); // FIX(2026-12-20 alan fixround1)
    p.round = round;
    pet.clean = 100;
    pet.needsTickAt = Date.now(); // FIX(2026-12-20 alan fixround3, w8a item27)
    persist(p);
    sendOk(c, seq, { gameId: PET_CLEAN_GAME_ID, token: randomBytes(32).toString('base64url'), price, gold: p.gold, satisfied: true, replayed: false });
  },

  // ---- קניית ושדרוג בית, רכיבים ושתילות
  'house.buy'(c, seq, d) {
    const p = c.player;
    const typeId = Math.trunc(Number(d.typeId) || 0);
    const type = HOUSE_TYPES.find((t) => Number(t.id) === typeId);
    if (!type) return sendErr(c, seq, 'HOUSE_TYPE_INVALID');
    if (p.house) return sendErr(c, seq, 'HOUSE_ALREADY_OWNED');
    const price = Math.max(0, Math.trunc(Number(type.price) || 0));
    if (price > p.gold) return sendErr(c, seq, 'NOT_ENOUGH_GOLD');
    p.gold -= price;
    p.house = newHouse(typeId);
    persist(p);
    sendOk(c, seq, { typeId, price, gold: p.gold, replayed: false });
  },
  'house.replace'(c, seq, d) {
    const p = c.player;
    if (!p.house) return sendErr(c, seq, 'HOUSE_NOT_OWNED');
    const h = p.house;
    houseAdvance(h);
    houseAdvanceMove(p);
    const typeId = Math.trunc(Number(d.typeId) || 0);
    const type = HOUSE_TYPES.find((t) => Number(t.id) === typeId);
    if (!type) return sendErr(c, seq, 'HOUSE_TYPE_INVALID');
    if (Number(h.type) === typeId) return sendErr(c, seq, 'HOUSE_SAME_TYPE');
    if (houseMovingMs(h) > 0) return sendErr(c, seq, 'HOUSE_MOVE_PENDING');
    const cooldownUntil = Math.trunc(Number(h.moveCooldownUntil) || 0);
    if (cooldownUntil > now()) return sendErr(c, seq, 'HOUSE_MOVE_COOLDOWN', { retryAfterMs: (cooldownUntil - now()) * 1000 });
    // דרישות ייצור: ותק חשבון 30 יום לפחות, ולפחות 15 ימים כמפקדי הירח הנוכחי
    const created = Math.floor((Date.parse((p.account && p.account.created_at) || '') || 0) / 1000);
    const accountDays = created ? Math.floor((now() - created) / 86400) : 0;
    if (accountDays < 30) return sendErr(c, seq, 'HOUSE_TOO_YOUNG');
    if (houseAge(h) < 15) return sendErr(c, seq, 'HOUSE_TOO_YOUNG');
    const price = Math.max(0, Math.trunc(Number(type.sizeChangePrice) || 0));
    if (price > p.gold) return sendErr(c, seq, 'NOT_ENOUGH_GOLD');
    p.gold -= price;
    const lockMinutes = 60;
    const readyAt = now() + lockMinutes * 60;
    h.moving = { typeId, readyAt };
    persist(p);
    const readyInMs = lockMinutes * 60 * 1000;
    sendOk(c, seq, { typeId, lockMinutes, readyInMs, stored: 0, price, gold: p.gold, replayed: false });
    const targets = new Set(houseMemberPlayers(p.playerId));
    if (p.conn) targets.add(p);
    for (const q of targets) {
      if (!q || !q.conn) continue;
      sendFrame(q.conn, { t: 'ev.house.closed', d: { owner: p.playerId, toType: typeId, readyInMs } });
    }
  },
  'house.upgrade'(c, seq, d) {
    const p = c.player;
    if (!p.house) return sendErr(c, seq, 'HOUSE_NOT_OWNED');
    const what = String(d.what || '');
    const h = p.house;
    houseAdvance(h);
    houseAdvanceMove(p);
    if (what === 'size') {
      // שדרוג גודל בית: שלב 1→2 בלבד, שומר על סוג הבית; דרוש גיל בית 15 יום
      if (Number(h.size) === 2) return sendErr(c, seq, 'HOUSE_MAX_LEVEL');
      if (houseAge(h) < 15) return sendErr(c, seq, 'HOUSE_TOO_YOUNG');
      const cur = HOUSE_TYPES.find((t) => Number(t.id) === Number(h.type)) || {};
      const price = Math.max(0, Math.trunc(Number(cur.sizeChangePrice) || 0));
      if (price > p.gold) return sendErr(c, seq, 'NOT_ENOUGH_GOLD');
      p.gold -= price;
      h.size = 2;
      persist(p);
      sendOk(c, seq, { level: h.size, days: 0, price, gold: p.gold, replayed: false });
      pushHouseStateToOthers(p);
      return;
    }
    if (what === 'electric' || what === 'garden') {
      const electric = what === 'electric';
      const table = electric ? HOUSE_ELECTRIC : HOUSE_GARDEN;
      const lvlKey = electric ? 'electricLevel' : 'gardenLevel';
      const daysKey = electric ? 'electricDays' : 'gardenDays';
      const atKey = electric ? 'electricDaysAt' : 'gardenDaysAt';
      if (Math.trunc(Number(h[daysKey]) || 0) > 0) return sendErr(c, seq, 'HOUSE_UPGRADE_IN_PROGRESS');
      const cur = Math.max(1, Math.trunc(Number(h[lvlKey]) || 1));
      const next = table.find((l) => Number(l.id) > cur);
      if (!next) return sendErr(c, seq, 'HOUSE_MAX_LEVEL');
      const price = Math.max(0, Math.trunc(Number(next.price) || 0));
      if (price > p.gold) return sendErr(c, seq, 'NOT_ENOUGH_GOLD');
      p.gold -= price;
      const days = Math.max(0, Math.trunc(Number(next.upgradeDays) || 0));
      if (days > 0) {
        h[daysKey] = days;
        h[atKey] = now();
      } else {
        h[lvlKey] = Math.trunc(Number(next.id) || cur);
        h[daysKey] = 0;
        h[atKey] = 0;
      }
      persist(p);
      sendOk(c, seq, { level: h[lvlKey], days: h[daysKey], price, gold: p.gold, replayed: false });
      pushHouseStateToOthers(p);
      return;
    }
    return sendErr(c, seq, 'BAD_REQUEST');
  },
  // מספר אריחי הגינה לפי רמת הגינה של הבית
  'house.garden.tiles'(c, seq) {
    const p = c.player;
    const h = p.house;
    if (!h) return sendOk(c, seq, { tiles: 0, level: 0 });
    const lvl = HOUSE_GARDEN.find((l) => Number(l.id) === (Number(h.gardenLevel) || 1));
    sendOk(c, seq, { tiles: lvl ? Math.trunc(Number(lvl.units) || 5) : 5, level: Number(h.gardenLevel) || 1 });
  },
  'house.item.buy'(c, seq, d) {
    const p = c.player;
    if (!p.house) return sendErr(c, seq, 'HOUSE_NOT_OWNED');
    if (p.inHouse && p.inHouse !== p.playerId) return sendErr(c, seq, 'HOUSE_NOT_OWNER');
    const itemId = Math.trunc(Number(d.itemId) || 0);
    const item = HOUSE_ITEMS.get(itemId);
    if (!item) return sendErr(c, seq, 'ITEM_NOT_AVAILABLE');
    const requirementError = houseItemRequirementError(p, item);
    if (requirementError) return sendErr(c, seq, requirementError);
    const location = Math.trunc(Number(item.location) || 0);
    const field = HOUSE_ATTR_FIELD[location];
    const kind = field ? 'attribute' : 'placeable';
    let tile = Math.trunc(Number(d.tile) || 0);
    if (!Number.isFinite(tile) || tile < 0) tile = -1;
    if (tile > 9999) tile = 9999;
    p.house.items = Array.isArray(p.house.items) ? p.house.items : [];
    p.house.storage = Array.isArray(p.house.storage) ? p.house.storage : [];
    if (kind === 'placeable' && tile >= 0) {
      const baseUnits = p.house.items.filter((x) => Number(x.tile) >= 0)
        .reduce((sum, x) => sum + houseEntryElectricUnits(x), 0);
      const itemUnits = Math.max(0, Math.trunc(Number(item.electricUnits) || 0));
      if (itemUnits > Math.max(0, houseElectricCapacity(p.house) - baseUnits)) return sendErr(c, seq, 'REQUIREMENTS_NOT_MET');
    }
    // קיבולת המחסנית (60 + בונוס) חלה על פריט שנקנה ישר למחסנית
    if (kind === 'placeable' && tile < 0 && p.house.storage.length >= STORAGE_CAPACITY + (ecoState(p).storageBonus | 0)) return sendErr(c, seq, 'INVENTORY_FULL');
    const price = Math.max(0, Math.trunc(Number(item.price) || 0));
    if (price > p.gold) return sendErr(c, seq, 'NOT_ENOUGH_GOLD');
    p.gold -= price;
    progressBump(p, 'goldSpent', price);
    const instanceId = nextHouseInstance(p);
    const entry = {
      instanceId, id: instanceId, itemId, type: Math.trunc(Number(item.type) || 0),
      tile, location,
      daysLeft: Math.max(0, Math.trunc(Number(item.validDays) || 0)),
      ordinal: Math.trunc(Number(item.ordinal) || 0), price, align: false
    };
    if (kind === 'attribute') {
      // מאפיין בית מחליף את הקודם; המאפיין עצמו חי בשדה הבית (roof/floor/...)
      p.house.items = p.house.items.filter((x) => Number(x.location) !== location);
      p.house.storage = p.house.storage.filter((x) => Number(x.location) !== location);
      p.house[field] = itemId;
    } else if (tile >= 0) {
      // פריט שמוצב מיד — נדחף לרשימת הפריטים המוצבים (גם אם פריט אחר יושב על אותו אריח, כמו בייצור)
      p.house.items.push(entry);
    } else {
      p.house.storage.push(entry);
    }
    persist(p);
    sendOk(c, seq, {
      kind, itemId, location, instanceId,
      tile: kind === 'placeable' ? tile : undefined,
      daysLeft: entry.daysLeft, price, gold: p.gold, replayed: false
    });
    pushHouseStateToOthers(p);
  },
  'house.item.sell'(c, seq, d) {
    const p = c.player;
    if (!p.house) return sendErr(c, seq, 'HOUSE_NOT_OWNED');
    if (p.inHouse && p.inHouse !== p.playerId) return sendErr(c, seq, 'HOUSE_NOT_OWNER');
    const instanceId = Math.trunc(Number(d.instanceId) || 0);
    const all = [].concat(p.house.items || [], p.house.storage || []);
    const entry = all.find((x) => Number(x.instanceId) === instanceId || Number(x.id) === instanceId);
    if (!entry) return sendErr(c, seq, 'HOUSE_ITEM_NOT_FOUND');
    const def = HOUSE_ITEMS.get(Number(entry.itemId)) || {};
    const price = Math.max(0, Math.trunc(Number(def.sellPrice) || Math.floor((Number(def.price) || 0) / 4)));
    const wasPlaced = Number(entry.tile) >= 0;
    p.house.items = (p.house.items || []).filter((x) => x !== entry && Number(x.instanceId) !== instanceId && Number(x.id) !== instanceId);
    p.house.storage = (p.house.storage || []).filter((x) => x !== entry && Number(x.instanceId) !== instanceId && Number(x.id) !== instanceId);
    const field = HOUSE_ATTR_FIELD[Math.trunc(Number(entry.location) || 0)];
    if (field && Number(p.house[field]) === Number(entry.itemId)) p.house[field] = 0;
    p.gold += price;
    persist(p);
    sendOk(c, seq, { instanceId, wasPlaced, price, gold: p.gold, replayed: false });
    pushHouseStateToOthers(p);
  },
  'house.plant.buy'(c, seq, d) {
    const p = c.player;
    if (!p.house) return sendErr(c, seq, 'HOUSE_NOT_OWNED');
    if (p.inHouse && p.inHouse !== p.playerId) return sendErr(c, seq, 'HOUSE_NOT_OWNER');
    const plantId = Math.trunc(Number(d.plantId) || 0);
    const plant = HOUSE_PLANTS.get(plantId);
    if (!plant) return sendErr(c, seq, 'PLANT_NOT_AVAILABLE');
    const requirementError = housePlantRequirementError(p, plant);
    if (requirementError) return sendErr(c, seq, requirementError);
    const price = Math.max(0, Math.trunc(Number(plant.price) || 0));
    if (price > p.gold) return sendErr(c, seq, 'NOT_ENOUGH_GOLD');
    const plants = Array.isArray(p.house.plants) ? p.house.plants : [];
    const maxTiles = houseGardenTiles(p.house);
    let tile = Math.trunc(Number(d.tile) || 0);
    if (!tile) {
      const used = new Set(plants.map((x) => Number(x.tile)));
      for (let t = 1; t <= maxTiles; t++) if (!used.has(t)) { tile = t; break; }
    }
    if (tile < 1 || tile > maxTiles) return sendErr(c, seq, 'GARDEN_TILE_INVALID');
    if (plants.some((x) => Number(x.tile) === tile)) return sendErr(c, seq, 'GARDEN_TILE_OCCUPIED');
    p.gold -= price;
    { const t0 = now(); plants.push({ id: nextPlantId(plants), plantId, tile, plantedAt: t0, wateredAt: 0, grownSec: 0, accruedAt: t0, alive: true, price }); }
    p.house.plants = plants;
    persist(p);
    sendOk(c, seq, { plantId, tile, price, gold: p.gold, replayed: false });
    pushHouseNotes(p);
    pushHouseStateToOthers(p);
  },
  'house.plant.buy.many'(c, seq, d) {
    const p = c.player;
    if (!p.house) return sendErr(c, seq, 'HOUSE_NOT_OWNED');
    if (p.inHouse && p.inHouse !== p.playerId) return sendErr(c, seq, 'HOUSE_NOT_OWNER');
    const plantId = Math.trunc(Number(d.plantId) || 0);
    const plant = HOUSE_PLANTS.get(plantId);
    if (!plant) return sendErr(c, seq, 'PLANT_NOT_AVAILABLE');
    const requirementError = housePlantRequirementError(p, plant);
    if (requirementError) return sendErr(c, seq, requirementError);
    const tiles = Array.isArray(d.tiles) ? d.tiles.map((t) => Math.trunc(Number(t) || 0)).slice(0, 50) : [];
    const each = Math.max(0, Math.trunc(Number(plant.price) || 0));
    const plants = Array.isArray(p.house.plants) ? p.house.plants : [];
    const maxTiles = houseGardenTiles(p.house);
    const used = new Set(plants.map((x) => Number(x.tile)));
    const planted = [], skipped = [];
    for (const t of tiles) {
      if (t <= 0 || t > maxTiles || used.has(t)) { skipped.push(t); continue; }
      used.add(t);
      planted.push(t);
    }
    const price = each * planted.length;
    if (price > p.gold) return sendErr(c, seq, 'NOT_ENOUGH_GOLD');
    p.gold -= price;
    { const t0 = now(); for (const t of planted) plants.push({ id: nextPlantId(plants), plantId, tile: t, plantedAt: t0, wateredAt: 0, grownSec: 0, accruedAt: t0, alive: true, price: each }); }
    p.house.plants = plants;
    persist(p);
    sendOk(c, seq, { plantId, planted, skipped, each, stopped: null, price, gold: p.gold, replayed: false });
    pushHouseNotes(p);
    pushHouseStateToOthers(p);
  },
  'house.plant.cancel.many'(c, seq, d) {
    const p = c.player;
    if (!p.house) return sendErr(c, seq, 'HOUSE_NOT_OWNED');
    if (p.inHouse && p.inHouse !== p.playerId) return sendErr(c, seq, 'HOUSE_NOT_OWNER');
    const tiles = Array.isArray(d.tiles) ? d.tiles.map((t) => Math.trunc(Number(t) || 0)).slice(0, 50) : [];
    const plants = Array.isArray(p.house.plants) ? p.house.plants : [];
    const cancelled = [], skipped = [];
    let refund = 0;
    for (const t of tiles) {
      const idx = plants.findIndex((x) => Number(x.tile) === t);
      if (idx < 0) { skipped.push(t); continue; }
      refund += Math.floor((Number(plants[idx].price) || 0) / 2);
      plants.splice(idx, 1);
      cancelled.push(t);
    }
    p.house.plants = plants;
    p.gold += refund;
    persist(p);
    sendOk(c, seq, { cancelled, skipped, refund, gold: p.gold, replayed: false });
    pushHouseNotes(p);
    pushHouseStateToOthers(p);
  },

  // ---- מקצוען, פח סמיכון, כספי מקומות ושאלות
  'self.rangerApply'(c, seq, d) {
    const p = c.player;
    const level = Math.trunc(Number(d.level) || 0);
    if (![1, 3, 4].includes(level)) return sendErr(c, seq, 'BAD_REQUEST');
    p.badge = p.badge || {};
    p.badge.ranger = level;
    persist(p);
    sendOk(c, seq, { level });
  },
  'self.recycleBin'(c, seq, d) {
    const binId = Math.trunc(Number(d.binId) || 0);
    const bin = RECYCLE_BINS[binId];
    if (!bin) return sendErr(c, seq, 'BIN_NOT_FOUND');
    sendOk(c, seq, bin);
  },
  'teleport.friend'(c, seq, d) {
    const p = c.player;
    const playerId = Math.trunc(Number(d.playerId) || 0);
    if (playerId <= 0) return sendErr(c, seq, 'PLAYER_NOT_FOUND');
    let other = players.get(playerId);
    if (!other) {
      const acc = db.prepare('SELECT * FROM accounts WHERE id = ?').get(playerId);
      if (!acc) return sendErr(c, seq, 'PLAYER_NOT_FOUND');
      other = loadPlayer(acc);
    }
    if (other.playerId === p.playerId) return sendErr(c, seq, 'BAD_REQUEST');
    if (!other.conn || !other.roomId) return sendOk(c, seq, { deny: 'offline' });
    if (other.status && String(other.status).indexOf('game:') === 0) return sendOk(c, seq, { deny: 'in_minigame' });
    if (other.inHouse) return sendOk(c, seq, { deny: 'in_house' });
    const room = ROOMS[other.roomId];
    if (!room) return sendOk(c, seq, { deny: 'room_blocked' });
    if (pioneerBlocked(p, other.roomId) && String(other.roomId) !== String(p.roomId || '')) return sendOk(c, seq, { deny: 'room_blocked' });
    { const gm = gateCheck(p, other.roomId, p.roomId); if (gm) return sendOk(c, seq, { deny: 'room_blocked' }); }
    sendOk(c, seq, { roomId: String(other.roomId) });
  },
  'quiz.bank'(c, seq, d) {
    const quizId = Math.trunc(Number(d.quizId) || 0);
    const list = (METHODS['quiz.list'] && METHODS['quiz.list'].quizzes) || [];
    const quiz = list.find((q) => Number(q.id) === quizId);
    let xml = quiz && typeof quiz.xml === 'string' ? quiz.xml : null;
    if (xml && /^[A-Za-z0-9_-]{1,100}$/.test(xml)) {
      const bank = path.join(DATA, 'quiz-banks', xml + '.xml');
      if (existsSync(bank)) xml = readFileSync(bank, 'utf8');
    }
    sendOk(c, seq, { xml });
  },

  // ---- מסחר בין שחקנים
  'eco.trade.request'(c, seq, d) {
    const p = c.player;
    const playerId = Math.trunc(Number(d.playerId) || 0);
    if (playerId <= 0) return sendErr(c, seq, 'PLAYER_NOT_FOUND');
    if (playerId === p.playerId) return sendErr(c, seq, 'TRADE_SELF');
    let other = players.get(playerId);
    if (!other) {
      const acc = db.prepare('SELECT * FROM accounts WHERE id = ?').get(playerId);
      if (!acc) return sendErr(c, seq, 'PLAYER_NOT_FOUND');
      other = loadPlayer(acc);
    }
    if (!other.conn) return sendErr(c, seq, 'PLAYER_NOT_HERE');
    if (!p.roomId || other.roomId !== p.roomId) return sendErr(c, seq, 'PLAYER_NOT_HERE');
    const busy = (pid) => {
      for (const tx of TRADES.values()) if (tx.a === pid || tx.b === pid) return true;
      for (const r of TRADE_REQUESTS.values()) if (r.from === pid || r.to === pid) return true;
      return false;
    };
    if (busy(p.playerId) || busy(other.playerId)) return sendErr(c, seq, 'TRADE_BUSY');
    const requestId = tradeSeq++;
    TRADE_REQUESTS.set(requestId, { from: p.playerId, to: other.playerId, at: now() });
    sendFrame(other.conn, { t: 'ev.eco.trade.request', d: { requestId, from: { playerId: p.playerId, username: p.username } } });
    sendOk(c, seq, { requestId, to: { playerId: other.playerId, username: other.username } });
  },
  'eco.trade.accept'(c, seq, d) {
    const p = c.player;
    const requestId = Math.trunc(Number(d.requestId) || 0);
    const req = TRADE_REQUESTS.get(requestId);
    if (!req || req.to !== p.playerId) return sendErr(c, seq, 'TRADE_REQUEST_NOT_FOUND');
    TRADE_REQUESTS.delete(requestId);
    const other = players.get(req.from);
    if (!other || !other.conn) return sendErr(c, seq, 'PLAYER_NOT_HERE');
    const txId = newTxId();
    TRADES.set(txId, { a: other.playerId, b: p.playerId, slotsA: [], slotsB: [], lockA: false, lockB: false, confA: false, confB: false, done: false });
    sendFrame(other.conn, { t: 'ev.eco.trade.join', d: { txId, requestId, partner: { playerId: p.playerId, username: p.username } } });
    sendOk(c, seq, { txId, partner: { playerId: other.playerId, username: other.username }, requestId });
  },
  'eco.trade.decline'(c, seq, d) {
    const p = c.player;
    const requestId = Math.trunc(Number(d.requestId) || 0);
    const req = TRADE_REQUESTS.get(requestId);
    if (!req) return sendErr(c, seq, 'TRADE_REQUEST_NOT_FOUND');
    if (req.to !== p.playerId && req.from !== p.playerId) return sendErr(c, seq, 'TRADE_REQUEST_NOT_FOUND');
    TRADE_REQUESTS.delete(requestId);
    const otherId = req.from === p.playerId ? req.to : req.from;
    const other = players.get(otherId);
    if (other && other.conn) sendFrame(other.conn, { t: 'ev.eco.trade.request.closed', d: { requestId, reason: req.to === p.playerId ? 'rejected' : 'canceled' } });
    sendOk(c, seq, {});
  },
  'eco.trade.put'(c, seq, d) {
    const p = c.player;
    const txId = String(d.txId || '');
    const tx = TRADES.get(txId);
    if (!tx || (tx.a !== p.playerId && tx.b !== p.playerId)) return sendErr(c, seq, 'TRADE_NOT_FOUND');
    const mine = tx.a === p.playerId ? tx.slotsA : tx.slotsB;
    const locked = tx.a === p.playerId ? tx.lockA : tx.lockB;
    if (locked) return sendErr(c, seq, 'TRADE_LOCKED');
    let slot = -1;
    for (let i = 0; i < 9; i++) if (!mine[i]) { slot = i; break; }
    if (slot < 0) return sendErr(c, seq, 'TRADE_SLOTS_FULL');
    const what = d.what && typeof d.what === 'object' ? d.what : {};
    const kind = String(what.kind || 'empty');
    const put = { slot, kind };
    if (kind === 'item') {
      const invSlot = Math.trunc(Number(what.invSlot) || 0);
      const b = bagSlot(p, invSlot);
      if (!b) return sendErr(c, seq, 'ITEM_NOT_AVAILABLE');
      const meta = itemMeta(b.itemId);
      if (meta && !meta.tradable) return sendErr(c, seq, 'ITEM_NOT_TRADEABLE');
      put.invSlot = invSlot; put.itemId = b.itemId; put.noLimits = false; put.daysLeft = Math.max(0, Math.trunc(Number(b.daysLeft) || 0));
    } else if (kind === 'recycle') {
      const recycleId = Math.trunc(Number(what.recycleId) || 0);
      const count = Math.max(1, Math.trunc(Number(what.count) || 1));
      let reserved = 0;
      for (const x of mine) if (x && x.kind === 'recycle' && x.recycleId === recycleId) reserved += Math.max(0, Math.trunc(Number(x.count) || 0));
      const have = Math.max(0, Math.trunc(Number((p.recycle || {})[String(recycleId)]) || 0));
      if (reserved + count > have) return sendErr(c, seq, 'ITEM_NOT_OWNED');
      put.recycleId = recycleId; put.count = count;
    } else if (kind === 'card') {
      const albumId = Math.trunc(Number(what.albumId) || 0);
      const ordinal = Math.trunc(Number(what.ordinal) || 0);
      const st = ecoState(p);
      const card = st.cards.find((x) => Number(x.albumId) === albumId && Number(x.ordinal) === ordinal);
      if (!card || (Math.trunc(Number(card.quantity) || 0) <= 0)) return sendErr(c, seq, 'ITEM_NOT_OWNED');
      put.albumId = albumId; put.ordinal = ordinal;
    } else {
      return sendErr(c, seq, 'BAD_REQUEST');
    }
    mine[slot] = put;
    if (tx.a === p.playerId) tx.lockA = false; else tx.lockB = false;
    const other = players.get(tx.a === p.playerId ? tx.b : tx.a);
    if (other && other.conn) sendFrame(other.conn, { t: 'ev.eco.trade.slot', d: { txId, playerId: p.playerId, slot: put } });
    sendOk(c, seq, { slot: put });
  },
  'eco.trade.clear'(c, seq, d) {
    const p = c.player;
    const txId = String(d.txId || '');
    const tx = TRADES.get(txId);
    if (!tx || (tx.a !== p.playerId && tx.b !== p.playerId)) return sendErr(c, seq, 'TRADE_NOT_FOUND');
    const mine = tx.a === p.playerId ? tx.slotsA : tx.slotsB;
    const slot = Math.trunc(Number(d.slot) || 0);
    mine[slot] = null;
    if (tx.a === p.playerId) tx.lockA = false; else tx.lockB = false;
    const other = players.get(tx.a === p.playerId ? tx.b : tx.a);
    if (other && other.conn) sendFrame(other.conn, { t: 'ev.eco.trade.slot', d: { txId, playerId: p.playerId, slot: { slot, kind: 'empty' } } });
    sendOk(c, seq, {});
  },
  'eco.trade.lock'(c, seq, d) {
    const p = c.player;
    const txId = String(d.txId || '');
    const tx = TRADES.get(txId);
    if (!tx || (tx.a !== p.playerId && tx.b !== p.playerId)) return sendErr(c, seq, 'TRADE_NOT_FOUND');
    if (tx.a === p.playerId) tx.lockA = true; else tx.lockB = true;
    const other = players.get(tx.a === p.playerId ? tx.b : tx.a);
    if (other && other.conn) sendFrame(other.conn, { t: 'ev.eco.trade.lock', d: { txId, playerId: p.playerId } });
    sendOk(c, seq, {});
  },
  'eco.trade.complete'(c, seq, d) {
    const p = c.player;
    const txId = String(d.txId || '');
    const tx = TRADES.get(txId);
    if (!tx || (tx.a !== p.playerId && tx.b !== p.playerId)) return sendErr(c, seq, 'TRADE_NOT_FOUND');
    if (tx.done) return sendOk(c, seq, { done: true });
    if (!tx.lockA || !tx.lockB) return sendOk(c, seq, { done: false });
    const a = players.get(tx.a), b = players.get(tx.b);
    if (!a || !b) return sendErr(c, seq, 'PLAYER_NOT_FOUND');
    if (tx.a === p.playerId) tx.confA = true; else tx.confB = true;
    const bothConf = tx.confA && tx.confB;
    const other = tx.a === p.playerId ? b : a;
    if (!bothConf) {
      if (other.conn) sendFrame(other.conn, { t: 'ev.eco.trade.confirm', d: { txId, playerId: p.playerId } });
      return sendOk(c, seq, { done: false });
    }
    const countItems = (slots) => (slots || []).filter((x) => x && x.kind === 'item').length;
    const aGives = countItems(tx.slotsA), bGives = countItems(tx.slotsB);
    const aFull = bGives > MAX_BAG - ((a.bag || []).length - aGives);
    const bFull = aGives > MAX_BAG - ((b.bag || []).length - bGives);
    if (aFull || bFull) {
      TRADES.delete(txId);
      if (a.conn) sendFrame(a.conn, { t: 'ev.eco.trade.closed', d: { txId, reason: aFull ? 'inventory_full' : 'peer_inventory_full', received: [] } });
      if (b.conn) sendFrame(b.conn, { t: 'ev.eco.trade.closed', d: { txId, reason: bFull ? 'inventory_full' : 'peer_inventory_full', received: [] } });
      return sendOk(c, seq, { done: false });
    }
    const moveItems = (from, to, slots, received) => {
      for (const s of slots || []) {
        if (!s) continue;
        if (s.kind === 'item') {
          const entry = bagSlot(from, s.invSlot);
          if (!entry) continue;
          from.bag.splice(from.bag.indexOf(entry), 1);
          if ((from.worn || []).map(Number).includes(Number(entry.slotId))) {
            from.worn = (from.worn || []).filter((x) => Number(x) !== Number(entry.slotId));
            try { rebuildOutfitFromWorn(from); } catch (e) {}
          }
          const slotId = allocSlot(to, Number(entry.inventoryType) || 0);
          if (!slotId) continue;
          const copy = Object.assign({}, entry, { slotId, equipped: false });
          to.bag.push(copy);
          received.push({ itemId: copy.itemId, slotId, daysLeft: Math.max(0, Math.trunc(Number(copy.daysLeft) || 0)) });
        } else if (s.kind === 'recycle') {
          const itemId = Math.trunc(Number(s.recycleId) || 0);
          const want = Math.max(0, Math.trunc(Number(s.count) || 0));
          const have = Math.max(0, Math.trunc(Number((from.recycle || {})[String(itemId)]) || 0));
          const used = Math.min(want, have);
          if (used > 0) {
            recycleAdd(from, itemId, -used);
            to.recycle = to.recycle || {};
            to.recycle[String(itemId)] = Math.max(0, Math.trunc(Number(to.recycle[String(itemId)]) || 0)) + used;
          }
        } else if (s.kind === 'card') {
          const albumId = Math.trunc(Number(s.albumId) || 0);
          const ordinal = Math.trunc(Number(s.ordinal) || 0);
          const stFrom = ecoState(from), stTo = ecoState(to);
          const card = stFrom.cards.find((x) => Number(x.albumId) === albumId && Number(x.ordinal) === ordinal);
          const qty = card ? Math.max(0, Math.trunc(Number(card.quantity) || 0)) : 0;
          if (qty > 0) {
            card.quantity = qty - 1;
            stFrom.cards = stFrom.cards.filter((x) => Math.trunc(Number(x.quantity) || 0) > 0);
            let tc = stTo.cards.find((x) => Number(x.albumId) === albumId && Number(x.ordinal) === ordinal);
            if (!tc) { tc = { albumId, ordinal, quantity: 0, locked: false }; stTo.cards.push(tc); }
            tc.quantity = Math.max(0, Math.trunc(Number(tc.quantity) || 0)) + 1;
            if (stTo.albums.indexOf(albumId) < 0) stTo.albums.push(albumId);
          }
        }
      }
    };
    const recvA = [], recvB = [];
    moveItems(a, b, tx.slotsA, recvB);
    moveItems(b, a, tx.slotsB, recvA);
    tx.done = true;
    persist(a); persist(b);
    TRADES.delete(txId);
    if (a.conn) sendFrame(a.conn, { t: 'ev.eco.trade.closed', d: { txId, reason: 'done', received: recvA } });
    if (b.conn) sendFrame(b.conn, { t: 'ev.eco.trade.closed', d: { txId, reason: 'done', received: recvB } });
    sendOk(c, seq, { done: true });
  },
  'eco.trade.exit'(c, seq, d) {
    const p = c.player;
    const txId = String(d.txId || '');
    const tx = TRADES.get(txId);
    if (tx) {
      const otherId = tx.a === p.playerId ? tx.b : tx.a;
      const other = players.get(otherId);
      if (other && other.conn) sendFrame(other.conn, { t: 'ev.eco.trade.closed', d: { txId, reason: 'exit', received: [] } });
      TRADES.delete(txId);
    }
    sendOk(c, seq, {});
  },

  // ---- מתנות
  'eco.gift.throw'(c, seq, d) {
    const p = c.player;
    const what = d.what && typeof d.what === 'object' ? d.what : d;
    const kind = String(what.kind || 'item') === 'recycle' ? 'recycle' : 'item';
    const x = Math.trunc(Number(what.x) || 0);
    const y = Math.trunc(Number(what.y) || 0);
    let itemId = 0;
    let quantity = 1;
    if (kind === 'item') {
      const slotId = Math.trunc(Number(what.slotId) || 0);
      const b = bagSlot(p, slotId);
      if (!b) return sendErr(c, seq, 'ITEM_NOT_AVAILABLE');
      removeFromBag(p, slotId);
      itemId = b.itemId;
    } else {
      itemId = Math.trunc(Number(what.itemId) || 0);
      quantity = Math.max(1, Math.trunc(Number(what.quantity) || 1));
      // זורקים רק זבל שיש באמת במלאי המיחזור
      const have = Math.max(0, Math.trunc(Number((p.recycle || {})[String(itemId)]) || 0));
      if (have < quantity) return sendErr(c, seq, 'ITEM_NOT_OWNED');
      recycleAdd(p, itemId, -quantity);
    }
    const giftId = giftSeq++;
    const gift = { giftId, x, y, kind, itemId, quantity, roomId: p.roomId || null, fromPlayerId: p.playerId, isServerGift: false };
    GIFTS.set(giftId, gift);
    persist(p);
    sendOk(c, seq, { gift: { giftId: gift.giftId, x: gift.x, y: gift.y, kind: gift.kind, itemId: gift.itemId, quantity: gift.quantity, fromPlayerId: gift.fromPlayerId, isServerGift: false }, replayed: false });
  },
  'eco.gift.pick'(c, seq, d) {
    const p = c.player;
    const giftId = Math.trunc(Number(d.giftId) || 0);
    const gift = GIFTS.get(giftId);
    if (!gift) return sendErr(c, seq, 'NOT_FOUND');
    // אפשר לאסוף רק מתנה שנמצאת בחדר שבו עומדים
    if (gift.roomId && gift.roomId !== p.roomId) return sendErr(c, seq, 'GIFT_TOO_FAR');
    GIFTS.delete(giftId);
    let slotId = null;
    if (gift.kind === 'item') {
      const entry = giveItemToBag(p, gift.itemId, 0);
      if (entry) slotId = entry.slotId;
    } else if (gift.kind === 'recycle') {
      recycleAdd(p, gift.itemId, Math.max(1, Math.trunc(Number(gift.quantity) || 1)));
      questRefresh(p, { push: true });
    }
    persist(p);
    sendOk(c, seq, { giftId, kind: gift.kind, itemId: gift.itemId, quantity: gift.quantity, slotId, daysLeft: 0, isServerGift: false, replayed: false });
  },
  'eco.gift.list'(c, seq) {
    const roomId = c.player && c.player.roomId;
    const gifts = [...GIFTS.values()].filter((g) => !g.roomId || !roomId || g.roomId === roomId).map((g) => ({ giftId: g.giftId, x: g.x, y: g.y, kind: g.kind, itemId: g.itemId, quantity: g.quantity, fromPlayerId: g.fromPlayerId, isServerGift: false }));
    sendOk(c, seq, { gifts });
  },

  // ---- מיחון
  'eco.recycle.inventory'(c, seq) {
    const p = c.player;
    const owned = p.recycle || {};
    const catalog = RECYCLE_CATALOG && Array.isArray(RECYCLE_CATALOG.trash) ? RECYCLE_CATALOG.trash : [];
    if (!RECYCLE_CROP_IDS) {
      RECYCLE_CROP_IDS = new Set();
      for (const def of HOUSE_PLANTS.values()) for (const cr of (Array.isArray(def.crops) ? def.crops : [])) {
        const id = Math.trunc(Number(cr.itemId) || 0);
        if (id > 0) RECYCLE_CROP_IDS.add(id);
      }
    }
    const items = [];
    const seen = new Set();
    for (const t of catalog) {
      const id = Math.trunc(Number(t.id) || 0);
      if (!id) continue;
      const q = Math.max(0, Math.trunc(Number(owned[String(id)]) || 0));
      if (q > 0 || RECYCLE_CROP_IDS.has(id)) { items.push({ itemId: id, quantity: q }); seen.add(id); }
    }
    // פריטים שאין בקטלוג אבל יש לשחקן — נוספים בסוף
    for (const [itemId, quantity] of Object.entries(owned)) {
      const id = Number(itemId);
      const q = Math.trunc(Number(quantity) || 0);
      if (!id || q <= 0 || seen.has(id)) continue;
      items.push({ itemId: id, quantity: q });
    }
    sendOk(c, seq, { items: items.slice(0, 2000) });
  },
  'eco.recycle.floor'(c, seq) {
    const p = c.player;
    const items = p.roomId ? recycleFloorOf(p.roomId).map((f) => ({ instanceId: f.instanceId, itemId: f.itemId, x: f.x, y: f.y })) : [];
    sendOk(c, seq, { items });
  },
  'eco.recycle.deposit'(c, seq, d) {
    const p = c.player;
    const items = Array.isArray(d.items) ? d.items.slice(0, 100) : [];
    if (!items.length) return sendErr(c, seq, 'BAD_REQUEST');
    let earned = 0;
    const taken = [];
    for (const it of items) {
      const itemId = Math.trunc(Number(it.itemId) || 0);
      const want = Math.max(1, Math.trunc(Number(it.quantity) || 1));
      const have = Number((p.recycle || {})[String(itemId)] || 0);
      const used = Math.min(want, have);
      if (used <= 0) continue;
      recycleAdd(p, itemId, -used);
      taken.push({ itemId, quantity: used });
      earned += used * (RECYCLE_POINTS.get(itemId) || 2);
    }
    if (!taken.length) return sendErr(c, seq, 'ITEM_NOT_AVAILABLE');
    p.gold += earned;
    persist(p);
    sendOk(c, seq, { gold: p.gold, earned, items: taken, replayed: false });
  },
  'eco.recycle.pick'(c, seq, d) {
    const p = c.player;
    const instanceId = Math.trunc(Number(d.instanceId) || 0);
    const f = RECYCLE_FLOOR.get(instanceId);
    if (!f || !p.roomId || String(f.roomId) !== String(p.roomId)) return sendErr(c, seq, 'NOT_FOUND');
    RECYCLE_FLOOR.delete(instanceId);
    recycleAdd(p, f.itemId, 1);
    questRefresh(p, { push: true });
    persist(p);
    sendOk(c, seq, { instanceId, itemId: f.itemId, quantity: 1, replayed: false });
    if (p.roomId) broadcast(p.roomId, p, { t: 'ev.eco.recycle.picked', d: { instanceId, byPlayerId: p.playerId } });
  },

  // ---- אחסון וכרטיסים
  'storage.info'(c, seq) {
    const p = c.player;
    sendOk(c, seq, { capacity: Math.min(900, 900 + (ecoState(p).storageBonus | 0)) });
  },
  'bag.order.get'(c, seq) {
    const p = c.player;
    const st = ecoState(p);
    let tabs = st.bagOrder;
    if (!Array.isArray(tabs) || tabs.length !== 4) tabs = [[], [], [], []];
    sendOk(c, seq, { tabs: tabs.map((x) => (Array.isArray(x) ? x : [])) });
  },
  'bag.order.set'(c, seq, d) {
    const p = c.player;
    const st = ecoState(p);
    let tabs = st.bagOrder;
    if (!Array.isArray(tabs) || tabs.length !== 4) tabs = [[], [], [], []];
    const tab = Math.max(0, Math.min(3, Math.trunc(Number(d.tab) || 0)));
    const keys = (Array.isArray(d.keys) ? d.keys : []).map((v) => Math.trunc(Number(v))).filter((v) => Number.isFinite(v) && v >= -1 && v <= 1000000).slice(0, 300);
    tabs[tab] = keys;
    st.bagOrder = tabs;
    persist(p);
    sendOk(c, seq, { keys });
  },
});

// =====================================================================
// עולם מלא: חברים, פרופיל, חידונים, משחקי חברה, אירועים וכלכלה נוספת
// =====================================================================
const BUDDY_REQUESTS = new Map();  // requestId -> {from, to, at}
const QUIZ_SESSIONS = new Map();   // token -> {quizId, answers, score}
const QUIZ_PASSES = new Map();   // playerId -> Map(quizId -> passAt seconds) — FIX(2026-12-20 alan fixround1, petpass)
// Questions actually presented per quiz (the bank XML <questionList> length) —
// the pass percent is computed against it, as the client expects.
const QUIZ_SERVED = (() => {
  const out = {};
  try {
    const list = (METHODS['quiz.list'] && METHODS['quiz.list'].quizzes) || [];
    for (const q of list) {
      if (!q || typeof q.xml !== 'string') continue;
      const f = path.join(DATA, 'quiz-banks', q.xml + '.xml');
      if (!existsSync(f)) continue;
      const xml = readFileSync(f, 'utf8');
      const m = /<questionList>([\s\S]*?)<\/questionList>/.exec(xml);
      if (m) { const n = (m[1].match(/<question/g) || []).length; if (n > 0) out[Math.trunc(Number(q.id) || 0)] = n; }
    }
  } catch (e) {}
  return out;
})();
const MPT_SESSIONS = new Map();    // taskId -> {instId, taskId}
const OO_REQUESTS = new Map();     // requestId -> {from, to, gameId}
const THROW_SESSIONS = new Map();  // token -> {gameId, targetId, items, seq}
let buddySeq = 1;
// FIX(2026-12-21 alan friendsfix): buddy requests are write-through persisted,
// mirroring quiz_sessions/game_rounds — a server restart must not evaporate a
// pending friend request (they used to live only in the BUDDY_REQUESTS map, and
// friendships themselves were never written to the DB at all).
try { db.exec('CREATE TABLE IF NOT EXISTS buddy_requests (request_id INTEGER PRIMARY KEY, from_id INTEGER NOT NULL, to_id INTEGER NOT NULL, created_at INTEGER NOT NULL)'); } catch (e) {}
try { db.prepare('DELETE FROM buddy_requests WHERE created_at < ?').run(now() - 30 * 24 * 3600); } catch (e) {}
function buddyRequestSave(requestId) {
  const r = BUDDY_REQUESTS.get(requestId);
  if (!r) return;
  try { db.prepare('INSERT OR REPLACE INTO buddy_requests (request_id, from_id, to_id, created_at) VALUES (?,?,?,?)').run(requestId, r.from, r.to, r.at || now()); } catch (e) {}
}
function buddyRequestLoad(requestId) {
  let r = BUDDY_REQUESTS.get(requestId);
  if (r || !requestId) return r;
  try {
    const row = db.prepare('SELECT from_id, to_id, created_at FROM buddy_requests WHERE request_id = ?').get(requestId);
    if (row) { r = { from: row.from_id, to: row.to_id, at: row.created_at }; BUDDY_REQUESTS.set(requestId, r); }
  } catch (e) {}
  return r;
}
function buddyRequestDrop(requestId) {
  BUDDY_REQUESTS.delete(requestId);
  try { db.prepare('DELETE FROM buddy_requests WHERE request_id = ?').run(requestId); } catch (e) {}
}
// hydrate requests saved by a previous process and continue the id sequence
try {
  const rows = db.prepare('SELECT request_id, from_id, to_id, created_at FROM buddy_requests').all();
  for (const row of rows) { BUDDY_REQUESTS.set(row.request_id, { from: row.from_id, to: row.to_id, at: row.created_at }); if (row.request_id >= buddySeq) buddySeq = row.request_id + 1; }
} catch (e) {}
let ooSeq = 1;
let mptSeq = 1;
let throwSeq = 1;
// ---- משחקי השלכה בעולם (כדורסל 1002, חצים וכו'): מכונת מצבים מול הלקוח
const THROW_LIVE = new Map();
const THROW_MAX_POWER = 40;
const THROW_INTERVAL_MS = 56;
const THROW_SPEED = 10;
const THROW_MAX_ATTEMPTS = 10;
let throwSnapSeq = 1;
let throwTickSeq = 1;
function throwTargetPoint(s) {
  const rid = (s.conn && s.conn.player && s.conn.player.roomId) ? String(s.conn.player.roomId) : (s.roomId ? String(s.roomId) : null);
  const grid = rid ? roomGrid(rid) : null;
  const room = grid || ROOM_GRIDS_DATA[rid];
  if (!room) return null;
  const target = /^(bin|game)(\d+)$/.exec(String(s.targetId || ''));
  if (!target) return null;
  const rows = target[1] === 'bin' ? room.bins : room.games;
  const object = rows?.[Number(target[2])];
  if (!Array.isArray(object) || !Number.isFinite(+object[1]) || !Number.isFinite(+object[2])) return null;
  return [+object[1], +object[2]];
}
function throwPickMarker(s) {
  const player = s.conn?.player;
  const roomId = String(player?.roomId || s.roomId || '');
  const grid = roomGrid(roomId);
  const playerX = Math.round(player?.x ?? 480);
  const playerY = Math.round(player?.y ?? 420);
  const target = throwTargetPoint(s);
  const preferredX = target ? target[0] : playerX;
  const preferredY = target ? Math.min(STAGE_H - 46, target[1] + 110) : playerY;
  if (!grid) {
    // Some rooms use a client walk mask instead of a serialized server grid.
    // The client projects this preference onto its own reachable walk surface.
    return [Math.round(preferredX), Math.round(preferredY)];
  }

  const doors = Object.values(grid.doors).filter(point => Array.isArray(point) && point.length >= 2);
  const candidates = [];
  for (let row = 0; row < grid.rows; row++) {
    for (let col = 0; col < grid.cols; col++) {
      const x = Math.round(grid.x0 + (col + 0.5) * grid.tile);
      const y = Math.round(grid.startY + (row + 0.5) * grid.tile);
      if (x < WORLD_MIN_X || x > WORLD_MAX_X || y < 10 || y > STAGE_H) continue;
      if (!gridPointAllowed(grid, player, x, y)) continue;
      const insideView = x >= 58 && x <= 902 && y >= 56 && y <= STAGE_H - 42;
      const clearOfDoor = doors.every(([dx, dy]) => Math.hypot(x - dx, y - dy) >= 64);
      const clearFloor = [[0, -1], [0, 1], [-1, 0], [1, 0]].every(([dx, dy]) =>
        gridPointAllowed(grid, player, x + dx * grid.tile, y + dy * grid.tile));
      const repeats = s.attempts > 0 && Math.hypot(x - s.markerX, y - s.markerY) < 65;
      const score = Math.hypot(x - preferredX, y - preferredY)
        + Math.hypot(x - playerX, y - playerY) * 0.22
        + (insideView ? 0 : 280) + (clearOfDoor ? 0 : 260)
        + (clearFloor ? 0 : 90) + (repeats ? 90 : 0);
      candidates.push({ x, y, score });
    }
  }

  candidates.sort((a, b) => a.score - b.score);
  for (const { x, y } of candidates) {
    if (roomReachable(roomId, player, playerX, playerY, x, y)) return [x, y];
  }
  return [playerX, playerY];
}
function throwStateFrame(s, phase, state, extra, ttl) {
  const c = s.conn;
  s.phase = phase;
  const t = Date.now();
  s.deadline = t + (ttl || 15000);
  if (!c || !c.ws || !c.ws.open) return;
  const d = { token: s.token, gameId: s.gameId, targetId: s.targetId, seq: s.seq, challenge: s.challenge, phase, serverTime: t, deadline: s.deadline, state: state || {} };
  if (extra) Object.assign(d, extra);
  sendFrame(c, { t: s.out ? 'ev.throw.state' : 'ev.throw.inworldState', d });
}
function throwKindFor(gameId) {
  const g = Number(gameId) || 0;
  if (g === 1002 || g === 1005 || g === 1007) return 'basketball';
  if (g === 1010) return 'football';
  if (g >= 1003 && g <= 1007) return 'darts';
  return 'basketball';
}
function throwMarkerFor(kind) {
  if (kind === 'darts') return [70, 40];
  if (kind === 'football') return [62, 34];
  return [58, 30];
}
function throwReadyState(s) {
  const kind = s.kind || 'basketball';
  const r = throwMarkerFor(kind);
  const now = Date.now();
  return { attempts: s.attempts, kind, markerRadiusX: r[0], markerRadiusY: r[1], virtualInsideSinceMs: now, readyNotBeforeMs: now + 250 };
}
// These dimensions come from BasketballGaugeMC and BasketballGaugeDarkMC.
const BASKET_GAUGE_FRAME_MS = 56;
const BASKET_BALL_RADIUS = 8.113665877;
const BASKET_WHITE = { left: 32.37872, right: 85.59626, top: 21.16074, bottom: 56.86428 };

function basketGaugeStart(snap) {
  return {
    x: 40 + ((snap.tick * 9) % 40), y: 36 + ((snap.tick * 5) % 20),
    vx: snap.direction >= 0 ? 5 : -5, vy: -3, frameMs: BASKET_GAUGE_FRAME_MS,
    mode: 0, hitScale: 1, targetScale: 1
  };
}

function advanceBasketGauge(ball) {
  const radius = BASKET_BALL_RADIUS;
  ball.x += ball.vx;
  ball.y += ball.vy;
  if (ball.x + radius > 113) {
    ball.x = 113 - radius;
    ball.vx = -ball.vx;
  } else if (ball.x - radius < 10) {
    ball.x = 10 + radius;
    ball.vx = -ball.vx;
  }
  if (ball.y + radius > 78) {
    ball.y = 78 - radius;
    ball.vy = -ball.vy;
  } else if (ball.y - radius < 0) {
    ball.y = radius;
    ball.vy = -ball.vy;
  }
}

function basketGaugeAt(snap, viewAt) {
  const elapsed = Math.max(0, Math.min(12500, viewAt - snap.stepAtMs));
  const steps = Math.floor(elapsed / BASKET_GAUGE_FRAME_MS);
  const blend = (elapsed - steps * BASKET_GAUGE_FRAME_MS) / BASKET_GAUGE_FRAME_MS;
  const ball = basketGaugeStart(snap);
  for (let step = 0; step < steps; step++) advanceBasketGauge(ball);
  const next = { ...ball };
  advanceBasketGauge(next);
  return { x: ball.x + (next.x - ball.x) * blend, y: ball.y + (next.y - ball.y) * blend };
}

function basketGaugeHit(ball) {
  return ball.x >= BASKET_WHITE.left && ball.x <= BASKET_WHITE.right
    && ball.y >= BASKET_WHITE.top && ball.y <= BASKET_WHITE.bottom;
}

function throwSnapshotState(s) {
  const snap = s.snap;
  const kind = s.kind || 'basketball';
  const base = {
    power: Math.round(snap.power), maxPower: THROW_MAX_POWER, direction: snap.direction >= 0 ? 1 : -1,
    intervalMs: snap.intervalMs, tick: snap.tick, stepAtMs: snap.stepAtMs, level: snap.level,
    kind, attempts: s.attempts + 1
  };
  if (kind === 'darts') {
    const positionAngle = Math.random() * Math.PI * 2;
    const positionRadius = Math.sqrt(Math.random()) * 0.86;
    const crossX = 60 + Math.round(Math.cos(positionAngle) * 68 * positionRadius);
    const crossY = 42 + Math.round(Math.sin(positionAngle) * 38 * positionRadius);
    const velocityAngle = Math.random() * Math.PI * 2;
    const velocitySpeed = 4 + Math.random() * 3;
    const vx = Math.round(Math.cos(velocityAngle) * velocitySpeed) || (Math.random() < 0.5 ? -4 : 4);
    const vy = Math.round(Math.sin(velocityAngle) * velocitySpeed) || (Math.random() < 0.5 ? -4 : 4);
    Object.assign(base, {
      crossX, crossY, vx, vy, maskX: 60, maskY: 42,
      frameMs: 56, hasCursor: 1, mouseX: 0, mouseY: 0, targetScale: 1
    });
  } else if (kind === 'football') {
    Object.assign(base, {
      crossX: 30 + ((snap.tick * 7) % 60), crossY: 24 + ((snap.tick * 5) % 36),
      vx: (snap.direction >= 0 ? 1 : -1) * 6, vy: 4, maskX: 60, maskY: 42,
      frameMs: 56, hasCursor: 1, mouseX: 0, mouseY: 0, targetScale: 1
    });
  } else {
    Object.assign(base, basketGaugeStart(snap));
  }
  return base;
}
function throwSendReady(s, ttl) {
  throwStateFrame(s, 0, throwReadyState(s), { markerX: s.markerX, markerY: s.markerY }, ttl || 20000);
}
function throwPowerAt(snap, viewAt) {
  const t = Math.max(0, Math.min(12500, Number(viewAt) - snap.stepAtMs));
  const n = Math.floor(t / snap.intervalMs);
  const r = (t - n * snap.intervalMs) / snap.intervalMs;
  let i = snap.power, a = snap.direction;
  for (let k = 0; k < n; k++) { if (i >= THROW_MAX_POWER || i <= -THROW_MAX_POWER) a = -a; i += a * THROW_SPEED; }
  let o = i, s2 = a;
  if (o >= THROW_MAX_POWER || o <= -THROW_MAX_POWER) s2 = -s2;
  o += s2 * THROW_SPEED;
  return i + (o - i) * r;
}
function throwCleanup(s) {
  clearTimeout(s.timer); s.timer = null;
  THROW_LIVE.delete(s.token);
  throwDropRow(s.token); // FIX(2026-12-20 alan fixround1): persisted session ends with the live one
  const c = s.conn; const p = c && c.player;
  if (p && p.throwToken === s.token) p.throwToken = null;
}
function throwAfterItem(s) {
  if (!THROW_LIVE.has(s.token)) return;
  const c = s.conn; const p = c && c.player;
  if (!p || p.throwToken !== s.token) { throwCleanup(s); return; }
  if (s.out && s.balls) {
    // FIX(2026-12-20 alan fixround1, bingame): bin game — every throw consumes
    // exactly one ball, hit or miss; the game ends only when the balls run out.
    if (s.balls.length > 0) {
      const mk = throwPickMarker(s);
      s.markerX = mk[0]; s.markerY = mk[1];
      s.challenge = s.challenge + 1 + Math.floor(Math.random() * 5000);
      throwSave(s);
      throwSendReady(s, 20000);
    } else {
      throwFinish(s);
    }
    return;
  }
  if (s.lastHit && s.attempts < THROW_MAX_ATTEMPTS) {
    const mk = throwPickMarker(s);
    s.markerX = mk[0]; s.markerY = mk[1];
    s.challenge = s.challenge + 1 + Math.floor(Math.random() * 5000);
    throwSendReady(s, 20000);
  } else {
    throwFinish(s);
  }
}
function throwFinish(s) {
  if (!s || !THROW_LIVE.has(s.token)) return;
  const c = s.conn; const p = c && c.player;
  const isBin = !!(s.out && s.balls);
  // FIX(2026-12-20 alan fixround1, item4): bin game pays the hit items' recycle
  // points at finish, on top of the basketball hit bonus (5 gold / 4 xp a hit).
  const gold = (isBin ? (s.earnedPoints | 0) : 0) + s.hits * 5, xp = s.hits * 4;
  let up = false;
  if (p) {
    p.gold += gold; up = addXp(p, xp);
    // FIX(2026-12-20 alan fixround1, item31): record throw-game scores into
    // p.scores like game.over does. Inworld games score hits*10 (the
    // throwScore this server frames per hit), so the type-5 quests for
    // 1006/1007 (targets 12/15/20) can progress at all.
    const sc = s.out ? s.hits : s.hits * 10;
    if (sc > 0) { p.scores = Object.assign({}, p.scores || {}); p.scores[s.gameId] = Math.max(Number(p.scores[s.gameId]) || 0, sc); }
    questBumpGame(p, s.gameId, sc);
    persist(p);
  }
  console.log('[throw] finish game=' + s.gameId + ' player=' + s.playerId + ' hits=' + s.hits + ' attempts=' + s.attempts + ' gold=' + gold + ' xp=' + xp);
  if (c && c.ws && c.ws.open) {
    const level = p ? p.level | 0 : 1;
    const common = {
      token: s.token, gameId: s.gameId, targetId: s.targetId, hits: s.hits,
      gold, xp, levelUp: !!up, level, levelTarget: p ? levelTarget(p) | 0 : 0,
      activityPoints: p ? p.activityPoints | 0 : 0
    };
    if (s.out) {
      sendFrame(c, { t: 'ev.throw.reward', d: { ...common, attempts: s.attempts } });
    } else {
      sendFrame(c, { t: 'ev.throw.inworldReward', d: {
        ...common, score: s.hits, miss: !s.lastHit, gameOver: true, playerLevel: level
      } });
    }
    s.challenge = s.challenge + 1 + Math.floor(Math.random() * 5000);
    throwStateFrame(s, 3, {}, null, 5000);
  }
  throwCleanup(s);
}
function throwHandleAct(c, s, d) {
  const action = Math.trunc(Number(d.action) || 0);
  const aseq = Math.trunc(Number(d.seq) || 0);
  if (action === 0) {
    if (s.phase === 0 && aseq >= s.seq) {
      s.seq = aseq;
      s.challenge = s.challenge + 1 + Math.floor(Math.random() * 5000);
      const t = Date.now();
      s.snap = { id: ++throwSnapSeq, power: Math.round((Math.random() * 2 - 1) * THROW_MAX_POWER), direction: Math.random() < 0.5 ? 1 : -1, intervalMs: THROW_INTERVAL_MS, tick: ++throwTickSeq, stepAtMs: t, level: Math.min(10, 1 + s.attempts) };
      throwStateFrame(s, 1, throwSnapshotState(s), { snapshot: s.snap.id }, 9000);
      throwSave(s);
    }
  } else if (action === 2) {
    if (s.phase === 1 && s.snap && aseq > s.seq && Math.trunc(Number(d.challenge)) === s.challenge && (d.snapshot == null || Math.trunc(Number(d.snapshot)) === s.snap.id)) {
      const viewAt = Number.isFinite(Number(d.viewAt)) && Number(d.viewAt) > 0 ? Number(d.viewAt) : Date.now();
      const power = throwPowerAt(s.snap, viewAt);
      const powerHit = Math.abs(power / THROW_MAX_POWER) < Math.max(0.1, 1 / (Math.max(1, s.snap.level) * 0.7));
      // The target ellipse is part of the ready state. Validate the released
      // pointer against it when newer clients provide world-space cursor data;
      // older clients still use the synchronized power meter only.
      const hasAim = Number.isFinite(Number(d.cursorX)) && Number.isFinite(Number(d.cursorY));
      const radii = throwMarkerFor(s.kind || 'basketball');
      const aimDx = hasAim ? Number(d.cursorX) - (Number(s.markerX) || 0) : 0;
      const aimDy = hasAim ? Number(d.cursorY) - (Number(s.markerY) || 0) : 0;
      const aimHit = !hasAim || ((aimDx / Math.max(1, radii[0])) ** 2 + (aimDy / Math.max(1, radii[1])) ** 2) <= 1.15;
      const basketball = !s.out && s.kind === 'basketball';
      const basketBall = basketball ? basketGaugeAt(s.snap, viewAt) : null;
      const hit = basketBall ? basketGaugeHit(basketBall) : powerHit && aimHit;
      s.seq = aseq;
      s.attempts += 1;
      if (hit) s.hits += 1;
      s.lastHit = hit;
      // FIX(2026-12-20 alan fixround1, bingame): a throw consumes exactly one
      // deposited ball, hit or miss; a hit banks that item's recycle points.
      if (s.out && s.balls) { const ball = s.balls.shift(); if (hit && ball != null) s.earnedPoints = (s.earnedPoints | 0) + (RECYCLE_POINTS.get(ball) || 2); }
      throwSave(s);
      throwStateFrame(s, 2, { hit: hit ? 1 : 0, kind: s.kind || 'basketball' }, null, 9000);
      const p = c.player;
      const px = Math.round(Number(p.x) || 0), py = Math.round(Number(p.y) || 0);
      const markerX = Number.isFinite(Number(s.markerX)) ? Math.round(Number(s.markerX)) : px + 40;
      const markerY = Number.isFinite(Number(s.markerY)) ? Math.round(Number(s.markerY)) : py - 140;
      const aimX = hasAim ? Math.round(Number(d.cursorX)) : markerX;
      const aimY = hasAim ? Math.round(Number(d.cursorY)) : markerY;
      let endX = hit ? markerX : hasAim ? aimX : markerX + Math.max(-48, Math.min(48, Math.round(power * 1.2)));
      let endY = hit ? markerY : hasAim ? aimY : markerY + Math.round(Math.abs(power) * 0.35);
      if (basketBall) {
        const [hoopX, standY] = throwTargetPoint(s) || [markerX, markerY];
        // The hoop is 200 px above the base of each basketball prop.
        endX = hoopX + (hit ? 0 : basketBall.x < 59 ? -42 : 42);
        endY = standY - 200 + (hit ? 0 : 10);
      }
      const distance = Math.hypot(endX - px, endY - py);
      const flightMs = Math.max(520, Math.min(1100, Math.round(420 + distance * 1.2)));
      // hitX/Y are the landing point; topX/Y are the apex of the visible arc.
      // Keep the player's position separately so clients can animate the whole
      // parabola without mistaking the arc control point for the destination.
      const arcX = Math.round((px + endX) / 2);
      const arcHeight = Math.max(75, Math.min(190, Math.round(distance * 0.32)));
      const arcY = Math.round(Math.min(py, endY) - arcHeight);
      const item = {
        token: s.token, gameId: s.gameId, targetId: s.targetId, playerId: p.playerId,
        hit: !!hit, score: s.attempts, attempts: s.attempts,
        hitX: endX, hitY: endY, topX: arcX, topY: arcY,
        more: s.out && s.balls ? s.balls.length > 0 : !!(hit && s.attempts < THROW_MAX_ATTEMPTS)
      };
      if (!s.out) { item.durationMs = flightMs; item.throwScore = hit ? 10 : 0; }
      const evName = s.out ? 'ev.throw.item' : 'ev.throw.inworldItem';
      sendFrame(c, { t: evName, d: item });
      if (s.roomId) broadcast(s.roomId, c.player, { t: evName, d: item });
      clearTimeout(s.timer);
      s.timer = setTimeout(() => { s.timer = null; throwAfterItem(s); }, 1250);
    } else if (s.phase === 2 && aseq === s.seq) {
      throwStateFrame(s, 2, { hit: s.lastHit ? 1 : 0, kind: s.kind || 'basketball' }, null, 9000);
    }
  } else if (action === 3) {
    if (s.out && s.balls) throwRefundBalls(s); // FIX(2026-12-20 alan fixround1, bingame): cancel refunds unthrown items
    if (s.phase === 2 && s.attempts > 0) {
      // A client may close the activity while its last throw is animating.
      // Finalize that shot instead of dropping the pending reward.
      clearTimeout(s.timer); s.timer = null; throwFinish(s);
    } else throwCleanup(s);
  } else if (action === 4) {
    if (s.phase === 0) throwSendReady(s, 20000);
    else if (s.phase === 1 && s.snap) throwStateFrame(s, 1, throwSnapshotState(s), { snapshot: s.snap.id }, 9000);
    else if (s.phase === 2) throwStateFrame(s, 2, { hit: s.lastHit ? 1 : 0, kind: s.kind || 'basketball' }, null, 9000);
  }
}

const playerById = (id) => {
  let t = players.get(Number(id));
  if (!t) {
    const acc = db.prepare('SELECT * FROM accounts WHERE id = ?').get(Number(id));
    if (!acc) return null;
    t = loadPlayer(acc);
  }
  return t;
};
const defaultWtView = (p) => ({
  id: 1, v: 1, phase: 'lobby', host: p.playerId, me: p.playerId,
  players: [{ id: p.playerId, name: p.username, team: null, lead: true, away: false }],
  settings: { clueSec: 60, guessSec: 30, minPlayers: 2, maxPlayers: 8, cols: 4, size: 16 },
  board: [], turn: null, start: null, left: { g: 0, b: 0 },
  clue: null, picksLeft: 0, sel: [], deadline: null,
  now: Date.now(), winner: null, reason: null, log: [], chat: []
});
const emptyGrant = () => ({ gold: 0, credits: 0, premiumDays: 0, pioneer: 0, storage: 0, items: [], potions: [], packs: [] });

// Shared in-game and website subscription purchase. Both use the same authoritative catalogue.
db.exec('CREATE TABLE IF NOT EXISTS pioneer_orders (account_id INTEGER NOT NULL, request_id TEXT NOT NULL, product_id INTEGER NOT NULL, receipt TEXT NOT NULL, PRIMARY KEY(account_id,request_id))');
db.exec('CREATE TABLE IF NOT EXISTS pioneer_legacy_access (account_id INTEGER PRIMARY KEY);CREATE TABLE IF NOT EXISTS pioneer_release_meta (name TEXT PRIMARY KEY);');
if (!db.prepare('SELECT 1 FROM pioneer_release_meta WHERE name=?').get('pioneer-clock-v1')) {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec('INSERT OR IGNORE INTO pioneer_legacy_access SELECT account_id FROM players WHERE pioneer>0');
    db.prepare('INSERT INTO pioneer_release_meta(name) VALUES(?)').run('pioneer-clock-v1');
    db.exec('COMMIT');
  } catch(e) {db.exec('ROLLBACK');throw e;}
}
setInterval(()=>{
  for(const p of players.values()) {
    if(!p.conn||p.deleted) continue;
    const before=p.pioneerDays|0;
    if (syncPioneerClock(p)) {
      persist(p);
      if(before>0 && !p.pioneerDays) {try {ejectLockedRoom(p);adminPush(p,{t:'ev.mod.refresh',d:{what:'stats'}});} catch {}}
    }
  }
},60000).unref();
function pioneerPlans() {
  return ((CREDITS_CATALOG || {}).catalog || {}).products.filter(x => Number(x.type) === 4 && Number(x.premiumDays) > 0);
}
function pioneerBuy(p, productId, requestId, expectedPrice) {
  const prior = requestId && db.prepare('SELECT product_id,receipt FROM pioneer_orders WHERE account_id=? AND request_id=?').get(p.playerId,requestId);
  if (prior) {
    if (prior.product_id !== productId) return { error:'REQUEST_CONFLICT' };
    return { ...JSON.parse(prior.receipt), credits:p.credits, premiumDaysLeft:p.pioneerDays|0, replayed:true };
  }
  const prod=pioneerPlans().find(x => Number(x.id)===productId);
  if (!prod) return { error:'ITEM_NOT_AVAILABLE' };
  const price=Number(prod.price);
  if (!Number.isSafeInteger(price) || price<=0) return { error:'ITEM_NOT_AVAILABLE' };
  if (expectedPrice != null && expectedPrice !== price) return {error:'PRICE_CHANGED'};
  if (price > (p.credits|0)) return {error:'NOT_ENOUGH_CREDITS'};
  if (prod.item && (p.bag.length>=MAX_BAG || !itemMeta(prod.item.itemId))) return {error:'INVENTORY_FULL'};
  const snapshot={credits:p.credits,gold:p.gold,pioneer:p.pioneer,pioneerDays:p.pioneerDays,badge:structuredClone(p.badge),bag:structuredClone(p.bag),nextSlot:p.nextSlot,eco:structuredClone(p.eco),dirty:p.dirty};
  const grant=emptyGrant();
  grant.gold=Number(prod.gold)||0; grant.pioneer=Number(prod.pioneer)||0; grant.premiumDays=Number(prod.premiumDays)||0; grant.storage=Number(prod.storage)||0;
  let started=false, receipt;
  try {
    db.exec('BEGIN IMMEDIATE'); started=true;
    if (prod.item) {
      const entry=addItemById(p,Number(prod.item.itemId),Number(prod.item.validForDays)||0);
      if (!entry) throw Error('INVENTORY_FULL');
      grant.items.push({itemId:entry.itemId,slotId:entry.slotId,daysLeft:Math.max(0,entry.daysLeft|0)});
    }
    p.credits-=price; p.gold+=grant.gold; p.pioneer=(p.pioneer|0)+grant.pioneer;
    p.pioneerDays=Math.max(0,p.pioneerDays|0)+grant.premiumDays; p.badge.premium=true;
    if (grant.storage) {const st=ecoState(p); st.storageBonus=(st.storageBonus|0)+grant.storage;}
    if (!persist(p)) throw Error('SERVER_ERROR');
    receipt={instanceId:productId,price,credits:p.credits,grant,premiumDaysLeft:p.pioneerDays,popup:'קיבלת '+grant.premiumDays+' ימי חלוץ!',replayed:false};
    if (requestId) db.prepare('INSERT INTO pioneer_orders (account_id,request_id,product_id,receipt) VALUES (?,?,?,?)').run(p.playerId,requestId,productId,JSON.stringify(receipt));
    db.exec('COMMIT'); started=false;
  } catch (e) {
    if(started) try {db.exec('ROLLBACK');} catch {}
    Object.assign(p,snapshot);
    return {error:e.message==='INVENTORY_FULL'?'INVENTORY_FULL':'SERVER_ERROR'};
  }
  if(grant.items.length) try {questRefresh(p,{push:true});} catch {}
  return receipt;
}


Object.assign(HANDLERS, {
  // ---- חברים
  'buddy.list'(c, seq) {
    const p = c.player;
    const buddies = (p.buddies || []).map((id) => playerById(id)).filter(Boolean).map((b) => ({ player: cardOf(b), online: !!b.conn }));
    const pending = [];
    for (const [rid, r] of BUDDY_REQUESTS) {
      if (r.to === p.playerId) {
        const from = playerById(r.from);
        if (from) pending.push({ requestId: rid, from: cardOf(from) });
      }
    }
    sendOk(c, seq, { me: cardOf(p), buddies, pending });
  },
  'buddy.request'(c, seq, d) {
    const p = c.player;
    const other = playerById(Math.trunc(Number(d.playerId) || 0));
    if (!other) return sendErr(c, seq, 'PLAYER_NOT_FOUND');
    if (other.playerId === p.playerId) return sendErr(c, seq, 'BUDDY_SELF');
    if ((p.buddies || []).includes(other.playerId)) return sendErr(c, seq, 'BUDDY_ALREADY');
    for (const [rid, r] of BUDDY_REQUESTS) if (r.from === p.playerId && r.to === other.playerId) return sendOk(c, seq, { requestId: rid, approved: false });
    const requestId = buddySeq++;
    BUDDY_REQUESTS.set(requestId, { from: p.playerId, to: other.playerId, at: now() });
    buddyRequestSave(requestId); // FIX(2026-12-21 alan friendsfix): write-through, survives restarts
    // היעד מקבל את הבקשה בזמן אמת
    if (other.conn) sendFrame(other.conn, { t: 'ev.buddy.request', d: { requestId, from: cardOf(p) } });
    sendOk(c, seq, { requestId, approved: false });
  },
  'buddy.approve'(c, seq, d) {
    const p = c.player;
    const requestId = Math.trunc(Number(d.requestId) || 0);
    const r = buddyRequestLoad(requestId); // FIX(2026-12-21 alan friendsfix): fall back to the persisted request
    if (!r || r.to !== p.playerId) return sendErr(c, seq, 'BUDDY_REQUEST_NOT_FOUND');
    buddyRequestDrop(requestId); // FIX(2026-12-21 alan friendsfix)
    const other = playerById(r.from);
    if (!other) return sendErr(c, seq, 'PLAYER_NOT_FOUND');
    p.buddies = p.buddies || [];
    other.buddies = other.buddies || [];
    if (!p.buddies.includes(other.playerId)) p.buddies.push(other.playerId);
    if (!other.buddies.includes(p.playerId)) other.buddies.push(p.playerId);
    persist(p); persist(other);
    if (other.conn) sendFrame(other.conn, { t: 'ev.buddy.added', d: { buddy: cardOf(p), online: !!p.conn } });
    if (p.conn) sendFrame(p.conn, { t: 'ev.buddy.added', d: { buddy: cardOf(other), online: !!other.conn } });
    sendOk(c, seq, { buddy: cardOf(other) });
  },
  'buddy.accept'(c, seq, d) {
    // הלקוח משתמש ב-buddy.approve; נשמר alias לחלופה
    const p = c.player;
    const requestId = Math.trunc(Number(d.requestId) || 0);
    const r = buddyRequestLoad(requestId); // FIX(2026-12-21 alan friendsfix): fall back to the persisted request
    if (!r || r.to !== p.playerId) return sendErr(c, seq, 'BUDDY_REQUEST_NOT_FOUND');
    buddyRequestDrop(requestId); // FIX(2026-12-21 alan friendsfix)
    const other = playerById(r.from);
    if (!other) return sendErr(c, seq, 'PLAYER_NOT_FOUND');
    p.buddies = p.buddies || [];
    other.buddies = other.buddies || [];
    if (!p.buddies.includes(other.playerId)) p.buddies.push(other.playerId);
    if (!other.buddies.includes(p.playerId)) other.buddies.push(p.playerId);
    persist(p); persist(other);
    if (other.conn) sendFrame(other.conn, { t: 'ev.buddy.added', d: { buddy: cardOf(p), online: !!p.conn } });
    if (p.conn) sendFrame(p.conn, { t: 'ev.buddy.added', d: { buddy: cardOf(other), online: !!other.conn } });
    sendOk(c, seq, { buddy: cardOf(other) });
  },
  'buddy.reject'(c, seq, d) {
    const p = c.player;
    const requestId = Math.trunc(Number(d.requestId) || 0);
    const r = buddyRequestLoad(requestId); // FIX(2026-12-21 alan friendsfix): fall back to the persisted request
    if (!r) return sendErr(c, seq, 'BUDDY_REQUEST_NOT_FOUND');
    if (r.to !== p.playerId) return sendErr(c, seq, 'BUDDY_REQUEST_NOT_FOUND');
    buddyRequestDrop(requestId); // FIX(2026-12-21 alan friendsfix)
    const from = playerById(r.from);
    if (from && from.conn) sendFrame(from.conn, { t: 'ev.buddy.request_closed', d: { requestId, why: 'rejected' } });
    sendOk(c, seq, {});
  },
  'buddy.cancel'(c, seq, d) {
    const p = c.player;
    const requestId = Math.trunc(Number(d.requestId) || 0);
    const r = buddyRequestLoad(requestId); // FIX(2026-12-21 alan friendsfix): fall back to the persisted request
    if (!r) return sendErr(c, seq, 'BUDDY_REQUEST_NOT_FOUND');
    if (r.from !== p.playerId) return sendErr(c, seq, 'BUDDY_REQUEST_NOT_FOUND');
    buddyRequestDrop(requestId); // FIX(2026-12-21 alan friendsfix)
    const to = playerById(r.to);
    if (to && to.conn) sendFrame(to.conn, { t: 'ev.buddy.request_closed', d: { requestId, why: 'canceled' } });
    sendOk(c, seq, {});
  },
  'buddy.remove'(c, seq, d) {
    const p = c.player;
    const id = Math.trunc(Number(d.playerId) || 0);
    p.buddies = (p.buddies || []).filter((x) => x !== id);
    const other = playerById(id);
    if (other) other.buddies = (other.buddies || []).filter((x) => x !== p.playerId);
    persist(p); if (other) persist(other);
    if (other && other.conn) sendFrame(other.conn, { t: 'ev.buddy.removed', d: { playerId: p.playerId } });
    sendOk(c, seq, {});
  },

  // ---- נשיכות ופרופיל
  'poke.send'(c, seq, d) {
    const p = c.player;
    const other = playerById(Math.trunc(Number(d.playerId) || 0));
    if (!other) return sendErr(c, seq, 'PLAYER_NOT_FOUND');
    if (other.roomId !== p.roomId || !p.roomId) return sendErr(c, seq, 'POKE_NOT_HERE');
    const pokeId = Math.trunc(Number(d.pokeId) || 0);
    if (pokeId < 1 || pokeId > 1000) return sendErr(c, seq, 'POKE_UNKNOWN');
    if (other.conn) sendFrame(other.conn, { t: 'ev.poke.received', d: { from: p.playerId, username: p.username, pokeId, roomId: String(p.roomId) } });
    sendOk(c, seq, {});
  },
  'poke.blocked'(c, seq) { sendOk(c, seq, {}); },
  'profile.set'(c, seq, d) {
    const p = c.player;
    const kind = String(d.kind || '');
    const id = Math.trunc(Number(d.id) || 0);
    if (kind === 'image') p.badge.image = id;
    else if (kind === 'mood') p.badge.mood = id;
    else if (kind === 'color') p.badge.color = id;
    else return sendErr(c, seq, 'BAD_REQUEST');
    p.dirty = true;
    sendOk(c, seq, { image: p.badge.image, mood: p.badge.mood, color: p.badge.color });
    if (p.roomId) broadcastVisible(p.roomId, p, { t: 'ev.profile.changed', d: { playerId: p.playerId, image: p.badge.image, mood: p.badge.mood, color: p.badge.color } });
  },
  'profile.lead'(c, seq, d) {
    const p = c.player;
    const other = playerById(Math.trunc(Number(d.playerId) || 0));
    if (!other) return sendErr(c, seq, 'PLAYER_NOT_FOUND');
    const add = !!d.add;
    const day = leadershipDayKey();
    if (add && !p.mod) {
      const info = db.prepare('INSERT OR IGNORE INTO leadership_gifts (giver_id, gifted_day) VALUES (?, ?)').run(p.playerId, day);
      if (!Number(info.changes)) return sendErr(c, seq, 'LEAD_COOLDOWN');
    }
    const delta = add ? 1 : -1;
    const lead = Math.max(0, (other.leadership || 0) + delta);
    other.leadership = lead;
    persist(other);
    if (add && other.conn) {
      sendFrame(other.conn, { t: 'ev.profile.lead', d: { from: p.username, delta: 1, leadership: lead } });
      sendFrame(other.conn, {
        t: 'ev.profile.leadState',
        d: { playerId: other.playerId, leadership: lead, mayChangeLead: leadershipCanGive(other.playerId, !!other.mod, day) ? 1 : 0 },
      });
    }
    sendOk(c, seq, { leadership: lead, canGiveAfter: leadershipCanGive(p.playerId, !!p.mod, day) });
  },

  // ---- חידונים
  'quiz.start'(c, seq, d) {
    const p = c.player;
    const quizId = Math.trunc(Number(d.quizId) || 0);
    const token = randomBytes(32).toString('base64url');
    QUIZ_SESSIONS.set(token, { quizId, playerId: p.playerId, answers: [], score: 0 });
    quizSessionSave(token); // FIX(2026-12-20 alan fixround1, petflow2): a restart cannot orphan the run
    console.log('[petflow] quiz.start player=' + p.playerId + ' quiz=' + quizId + ' -> ok');
    sendOk(c, seq, { token, quizId });
  },
  'quiz.answer'(c, seq, d) {
    const p = c.player;
    const token = String(d.token || '');
    const s = quizSessionLoad(token); // FIX(2026-12-20 alan fixround1, petflow2): fall back to the persisted session
    if (!s || (s.playerId && s.playerId !== p.playerId)) return sendErr(c, seq, 'NOT_FOUND');
    const q = Math.trunc(Number(d.q) || 0);
    const a = Math.trunc(Number(d.a) || 0);
    if (!s.answers.some((x) => x.q === q)) { s.answers.push({ q, a }); quizSessionSave(token); } // each question counts once
    // אם יש מפתח תשובות לחידון — מאמתים; אחרת הלקוח מחליט בעצמו
    const key = QUIZ_ANSWERS[s.quizId];
    let right = true;
    if (Array.isArray(key) && key[q] != null) right = Number(key[q]) === a;
    sendOk(c, seq, { right });
  },
  'quiz.over'(c, seq, d) {
    const p = c.player;
    const token = String(d.token || '');
    const s = quizSessionLoad(token); // FIX(2026-12-20 alan fixround1, petflow2): fall back to the persisted session
    // בלי סשן חידון אמיתי של השחקן — אין ניקוד (מונע זהב על token מזויף)
    if (!s || (s.playerId && s.playerId !== p.playerId)) { console.log('[petflow] quiz.over player=' + p.playerId + ' session=MISSING -> NOT_FOUND'); return sendErr(c, seq, 'NOT_FOUND'); }
    quizSessionDrop(token);
    const quizId = s.quizId;
    // הניקוד נקבע לפי התשובות שנשלחו לשרת ב-quiz.answer, לא לפי מה שהלקוח שולח בסיום
    const answers = s.answers;
    // FIX(2026-12-20 alan fixround1, petadopt): the real client sends its answers
    // with quiz.over (its judge() is local and never calls quiz.answer) — merge
    // them deduped per question; scoring stays server-side against the key.
    if (Array.isArray(d.answers)) {
      for (const ans of d.answers.slice(0, 64)) {
        const qq = Math.trunc(Number(ans && ans.q) || 0);
        const aa = Math.trunc(Number(ans && ans.a) || 0);
        if (!answers.some((x) => x.q === qq)) answers.push({ q: qq, a: aa });
      }
    }
    // ניקוד — לפי מפתח התשובות אם קיים, אחרת לפי מספר התשובות שניתנו
    const key = QUIZ_ANSWERS[quizId];
    let score = 0;
    if (Array.isArray(key)) {
      for (const ans of answers) {
        const qq = Math.trunc(Number(ans && ans.q) || 0);
        const aa = Math.trunc(Number(ans && ans.a) || 0);
        const correct = key[qq];
        if (correct != null && Number(correct) === aa) score++;
      }
    } else {
      score = answers.length;
    }
    // FIX(2026-12-20 alan fixround1, petadopt): the client compares the returned
    // score to 75 — for keyed quizzes it must be a percent, and a >=75% pass is
    // recorded (memory + DB) for pet.buy to enforce.
    const hasKey = Array.isArray(key);
    const served = QUIZ_SERVED[quizId] || 0;
    const outScore = hasKey ? Math.round(100 * score / Math.max(answers.length, served, 1)) : score;
    let passRecorded = false;
    if (hasKey && outScore >= 75) {
      let passes = QUIZ_PASSES.get(p.playerId);
      if (!passes) { passes = new Map(); QUIZ_PASSES.set(p.playerId, passes); }
      const passTs = now();
      passes.set(quizId, passTs);
      passSave(p.playerId, quizId, passTs);
      passRecorded = true;
    }
    progressBump(p, 'quizzesDone', 1); // FIX(2026-12-20 alan fixround3, w8a item41): quiz completion metric for the daily quiz quest
    const gold = Math.min(500, score * 10);
    p.gold += gold;
    const xp = score * 5;
    const up = addXp(p, xp);
    // משימת חידון (סוג 7) — התקדמות נספרת לפי סיבובי חידון שהושלמו
    const affectedQuests = QUESTS_BY_GAME_ID.get(quizId) || [];
    const before = new Map(affectedQuests.map((quest) => [quest.taskId, questStateOf(p, quest.taskId).state]));
    questBumpGame(p, quizId, score);
    const quests = [];
    for (const quest of affectedQuests) {
      const state = questStateOf(p, quest.taskId).state;
      if (state === QUEST_STATE.FULFILLED && before.get(quest.taskId) !== QUEST_STATE.FULFILLED) quests.push(quest.taskId);
    }
    persist(p);
    console.log('[petflow] quiz.over player=' + p.playerId + ' quiz=' + quizId + ' answers=' + answers.length + ' score=' + score + ' outScore=' + outScore + ' pass=' + passRecorded);
    // FIX(2026-12-21 alan adoption-points): report the earned xp/gold in the
    // response — the client RewardScreen reads them via the ts adapter
    // (frame fields 89/90, the same contract as game.over). Without them the
    // questionnaire end screen showed 0 activity points / 0 cocoin even
    // though the balances were credited.
    sendOk(c, seq, { quizId, score: outScore, xp, gold, quests, replayed: false });
  },
  'quiz.exit'(c, seq, d) {
    if (d.token) quizSessionDrop(String(d.token)); // FIX(2026-12-20 alan fixround1, petflow2)
    sendOk(c, seq, {});
  },

  // ---- סיירים: הודעת אזור לחדר, שידור כללי ומתן זהב לשחקן
  'ranger.message'(c, seq, d) {
    const p = c.player;
    if (!(p.rangerLevel > 0) && !p.mod) return sendErr(c, seq, 'RANGER_NOT_ALLOWED');
    const type = Math.trunc(Number(d.type) || 0);
    const messageId = Math.trunc(Number(d.messageId) || 0);
    if (type < 1 || type > 3 || messageId < 1 || messageId > 1e5) return sendErr(c, seq, 'RANGER_MESSAGE_UNKNOWN');
    if (!p.roomId) return sendErr(c, seq, 'NOT_IN_ROOM');
    broadcastVisible(p.roomId, p, { t: 'ev.ranger.message', d: { type, messageId, playerId: p.playerId, name: p.username } });
    sendOk(c, seq, {});
  },
  'ranger.broadcast'(c, seq, d) {
    const p = c.player;
    if (!(p.rangerLevel > 0) && !p.mod) return sendErr(c, seq, 'RANGER_NOT_ALLOWED');
    const text = String(d.text || '').trim().slice(0, 200);
    if (!text) return sendErr(c, seq, 'RANGER_BROADCAST_INVALID');
    for (const q of players.values()) {
      if (!q.conn) continue;
      sendFrame(q.conn, { t: 'ev.ranger.broadcast', d: { text, name: p.username, playerId: p.playerId, outfit: p.outfit } });
    }
    sendOk(c, seq, {});
  },
  'ranger.storeItems'(c, seq, d) {
    const storeId = Math.trunc(Number(d.storeId) || 90);
    const src = loadJson('ranger-items.json', { [storeId]: [] });
    sendOk(c, seq, { items: (src[storeId] || src[String(storeId)] || []).slice(0, 500) });
  },
  'ranger.giveGold'(c, seq, d) {
    const p = c.player;
    if (!(p.rangerLevel > 0) && !p.mod) return sendErr(c, seq, 'RANGER_NOT_ALLOWED');
    const other = playerById(Math.trunc(Number(d.playerId) || 0));
    if (!other) return sendErr(c, seq, 'PLAYER_NOT_FOUND');
    const amount = Math.max(0, Math.trunc(Number(d.amount) || 0));
    if (amount < 1 || amount > 1e5) return sendErr(c, seq, 'RANGER_AMOUNT_INVALID');
    if (p.gold < amount) return sendErr(c, seq, 'NOT_ENOUGH_GOLD');
    p.gold -= amount;
    other.gold += amount;
    persist(p); persist(other);
    if (other.conn) sendFrame(other.conn, { t: 'ev.ranger.gold', d: { amount, from: p.username, gold: other.gold } });
    if (p.conn) sendFrame(p.conn, { t: 'ev.mod.refresh', d: { what: 'stats', goldDelta: -amount } });
    sendOk(c, seq, { amount, replayed: false });
  },

  // ---- משימות מרובות משתתפים
  'mpt.init'(c, seq, d) {
    const taskId = Math.trunc(Number(d.taskId) || 0);
    const instId = mptSeq++;
    MPT_SESSIONS.set(taskId, { taskId, instId });
    sendOk(c, seq, { taskId, instId });
  },
  'mpt.join'(c, seq) { sendOk(c, seq, {}); },
  'mpt.loaded'(c, seq) { sendOk(c, seq, {}); },
  'mpt.cmd'(c, seq) { sendOk(c, seq, {}); },
  'mpt.complete'(c, seq) { sendOk(c, seq, {}); },
  'mpt.accept'(c, seq) { sendOk(c, seq, {}); },
  'mpt.reject'(c, seq) { sendOk(c, seq, {}); },
  'mpt.failed'(c, seq) { sendOk(c, seq, {}); },
  'mpt.exit'(c, seq) { sendOk(c, seq, {}); },

  // ---- משחקי אחד על אחד
  'oo.invite'(c, seq, d) {
    const p = c.player;
    const other = playerById(Math.trunc(Number(d.playerId) || 0));
    if (!other) return sendErr(c, seq, 'PLAYER_NOT_FOUND');
    const requestId = ooSeq++;
    const gameId = Math.trunc(Number(d.gameId) || 0);
    OO_REQUESTS.set(requestId, { from: p.playerId, to: other.playerId, gameId });
    sendOk(c, seq, { requestId, targetName: other.username, gameId });
  },
  'oo.answer'(c, seq, d) { OO_REQUESTS.delete(Math.trunc(Number(d.requestId) || 0)); sendOk(c, seq, {}); },
  'oo.cancel'(c, seq, d) { OO_REQUESTS.delete(Math.trunc(Number(d.requestId) || 0)); sendOk(c, seq, {}); },
  'oo.cmd'(c, seq) { sendOk(c, seq, {}); },
  'oo.join'(c, seq, d) {
    const roomId = Math.trunc(Number(d.roomId) || 0);
    sendOk(c, seq, { roomId, gameId: 0, vars: {}, users: [], seq: 0, cmds: [] });
  },
  'oo.leave'(c, seq) { sendOk(c, seq, {}); },
  'oo.rematch'(c, seq) { sendOk(c, seq, {}); },
  'oo.result'(c, seq) { sendOk(c, seq, {}); },
  'oo.say'(c, seq) { sendOk(c, seq, {}); },
  'oo.var'(c, seq) { sendOk(c, seq, {}); },

  // ---- משחקי השמטה
  'throw.start'(c, seq, d) {
    // FIX(2026-12-20 alan fixround1, items 2/3/4): bin-game semantics restored.
    // Validation: known game, targetId is a real bin of the player's room grid,
    // every item's recycle type matches that bin. The deposited items are the
    // balls (one per throw, hit or miss); kokos = the item count at start,
    // exactly what the client adds to its display; item recycle points are
    // paid on hits at throwFinish.
    const p = c.player;
    const gameId = Math.trunc(Number(d.gameId) || 0);
    const targetId = String(d.targetId || '');
    if (gameId <= 0) return sendErr(c, seq, 'BAD_REQUEST');
    if (!isKnownGame(gameId)) return sendErr(c, seq, 'GAME_NOT_FOUND');
    const bm = /^bin(\d+)$/.exec(targetId);
    if (!bm) return sendErr(c, seq, 'BAD_REQUEST');
    const grid = p.roomId ? roomGrid(String(p.roomId)) : null;
    const binRow = grid && Array.isArray(grid.bins) ? grid.bins[Number(bm[1])] : null;
    if (!binRow) return sendErr(c, seq, 'BAD_REQUEST');
    const binId = Math.trunc(Number(binRow[0]) || 0);
    const binDef = (STATIC[53] || []).find((r) => Number(r[0]) === binId);
    const binMask = binDef ? Math.trunc(Number(binDef[3]) || 0) : 0;
    if (p.throwToken && THROW_LIVE.has(p.throwToken)) return sendErr(c, seq, 'THROW_BUSY');
    const reqItems = Array.isArray(d.items) ? d.items.slice(0, 64) : [];
    const plan = [];
    let totalBalls = 0;
    for (const it of reqItems) {
      const itemId = Math.trunc(Number(it.itemId) || 0);
      const want = Math.max(1, Math.trunc(Number(it.qty) || 1));
      if (!itemId) continue;
      const trash = (RECYCLE_CATALOG && Array.isArray(RECYCLE_CATALOG.trash) ? RECYCLE_CATALOG.trash : []).find((t) => Number(t.id) === itemId);
      if (!trash) return sendErr(c, seq, 'ITEM_NOT_AVAILABLE');
      if (binMask && !(Math.trunc(Number(trash.type) || 0) & binMask)) return sendErr(c, seq, 'ITEM_NOT_AVAILABLE');
      const have = Math.max(0, Math.trunc(Number((p.recycle || {})[String(itemId)]) || 0));
      const used = Math.min(want, have);
      if (used <= 0) continue;
      plan.push({ itemId, qty: used });
      totalBalls += used;
    }
    if (!plan.length) return sendErr(c, seq, 'ITEM_NOT_AVAILABLE');
    if (totalBalls > 100) return sendErr(c, seq, 'BAD_REQUEST');
    const accepted = [];
    const balls = [];
    for (const pl of plan) {
      recycleAdd(p, pl.itemId, -pl.qty);
      accepted.push({ itemId: pl.itemId, qty: pl.qty });
      for (let k = 0; k < pl.qty; k++) balls.push(pl.itemId);
    }
    const kokos = balls.length;
    p.gold = (p.gold | 0) + kokos;
    const token = String(throwSeq++ * 1000 + 1 + Math.floor(Math.random() * 999));
    const s = { token, out: true, kind: throwKindFor(gameId), playerId: p.playerId, conn: c, roomId: p.roomId || null, gameId, targetId, phase: 0, seq: 0, challenge: 100000 + Math.floor(Math.random() * 500000), attempts: 0, hits: 0, lastHit: false, markerX: Math.round(Number(p.x) || 480), markerY: Math.round(Number(p.y) || 420), snap: null, timer: null, balls, earnedPoints: 0, createdAt: Date.now() };
    THROW_LIVE.set(token, s);
    p.throwToken = token;
    const mk0 = throwPickMarker(s);
    s.markerX = mk0[0]; s.markerY = mk0[1];
    throwSave(s);
    persist(p);
    console.log('[throw] start game=' + gameId + ' player=' + p.playerId + ' target=' + targetId + ' balls=' + balls.length + ' kokos=' + kokos);
    sendOk(c, seq, { token, kokos, items: accepted, replayed: false });
    throwSendReady(s, 20000);
  },
  'throw.act'(c, seq, d) {
    // FIX(2026-12-20 alan fixround1): load the persisted session on a memory
    // miss; an unknown token is a real SESSION_LOST, not a silent ok {}.
    const s = throwLoad(String(d.token || ''), c.player.playerId);
    if (!s || !s.out || s.playerId !== c.player.playerId) { console.log('[throw] act SESSION_LOST player=' + c.player.playerId); return sendErr(c, seq, 'SESSION_LOST'); }
    if (!s.conn) s.conn = c;
    throwHandleAct(c, s, d);
    sendOk(c, seq, {});
  },
  'throw.inworldStart'(c, seq, d) {
    const p = c.player;
    const gameId = Math.trunc(Number(d.gameId) || 0);
    const targetId = String(d.targetId || '');
    if (gameId <= 0) return sendErr(c, seq, 'BAD_REQUEST');
    if (!isKnownGame(gameId)) return sendErr(c, seq, 'GAME_NOT_FOUND'); // FIX(2026-12-20 alan fixround1)
    if (p.throwToken && THROW_LIVE.has(p.throwToken)) return sendErr(c, seq, 'THROW_BUSY');
    const token = String(throwSeq++ * 1000 + 1 + Math.floor(Math.random() * 999));
    const s = { token, out: false, kind: throwKindFor(gameId), playerId: p.playerId, conn: c, roomId: p.roomId || null, gameId, targetId, phase: 0, seq: 0, challenge: 100000 + Math.floor(Math.random() * 500000), attempts: 0, hits: 0, lastHit: false, markerX: Math.round(Number(p.x) || 480), markerY: Math.round(Number(p.y) || 420), snap: null, timer: null, balls: null, earnedPoints: 0 };
    THROW_LIVE.set(token, s);
    p.throwToken = token;
    const mk0 = throwPickMarker(s);
    s.markerX = mk0[0]; s.markerY = mk0[1];
    s.createdAt = Date.now();
    throwSave(s); // FIX(2026-12-20 alan fixround1)
    console.log('[throw] start game=' + gameId + ' player=' + p.playerId + ' target=' + targetId + ' inworld=1');
    sendOk(c, seq, { token });
    throwSendReady(s, 20000);
  },
  'throw.inworldAct'(c, seq, d) {
    const s = throwLoad(String(d.token || ''), c.player.playerId); // FIX(2026-12-20 alan fixround1)
    if (!s || s.out || s.playerId !== c.player.playerId) { console.log('[throw] inworldAct SESSION_LOST player=' + c.player.playerId); return sendErr(c, seq, 'SESSION_LOST'); }
    if (!s.conn) s.conn = c;
    throwHandleAct(c, s, d);
    sendOk(c, seq, {});
  },
  'throw.inworldTimeout'(c, seq, d) {
    const s = throwLoad(String(d.token || ''), c.player.playerId); // FIX(2026-12-20 alan fixround1)
    if (s && s.phase === 2 && s.attempts > 0) {
      if (s.out && s.balls) throwRefundBalls(s);
      clearTimeout(s.timer); s.timer = null; throwFinish(s);
    } else if (s) {
      if (s.out && s.balls) throwRefundBalls(s);
      throwCleanup(s);
    }
    THROW_SESSIONS.delete(String(d.token || ''));
    throwDropRow(String(d.token || ''));
    sendOk(c, seq, {});
  },
  // ---- מערכת אבטחת הורים (קוד אבטחה)
  'sec.formNew'(c, seq) { sendOk(c, seq, { qids: SEC_QIDS }); },
  'sec.formData'(c, seq) { sendOk(c, seq, { qids: SEC_QIDS, mustFill: false, maxErr: 3, payer: true }); },
  'sec.checkData'(c, seq) {
    const has = !!(c.player && c.player.eco && c.player.eco.secForm);
    sendOk(c, seq, { qids: SEC_QIDS, noForm: !has, maxErr: 3, payer: true });
  },
  'sec.fill'(c, seq, d) {
    const p = c.player;
    if (p && d && d.form) { ecoState(p).secForm = d.form; persist(p); }
    sendOk(c, seq, { ok: true });
  },
  'sec.check'(c, seq) { sendOk(c, seq, { ok: true }); },
  'sec.reset'(c, seq) { sendOk(c, seq, { status: 'ok' }); },

  // ---- אירועים
  'revent.list'(c, seq) {
    const p = c.player;
    if (p && !p.tutorialDone) return sendOk(c, seq, { events: [], peaksRooms: REVENT_PEAKS_ROOMS.slice() });
    const out = { events: REVENT_EVENTS.filter((e) => reventZoneOfEvent(e) !== 'kumzitz' || hasPremiumAccess(p)).slice(0, 1).map((e) => reventPublicEvent(e)), peaksRooms: REVENT_PEAKS_ROOMS.slice() };
    const trip = reventCurrentTrip(p);
    if (trip) out.trip = { id: trip.id, instanceId: trip.instanceId, roomA: trip.roomA, seconds: reventTripRemaining(trip) };
    sendOk(c, seq, out);
  },
  'revent.travel'(c, seq, d) {
    const p = c.player;
    if (p && !p.tutorialDone) return sendErr(c, seq, 'REVENT_DENIED');
    const instanceId = Math.trunc(Number(d && d.instanceId) || 0);
    const active = reventCurrentTrip(p);
    if (active && active.instanceId === instanceId) {
      sendOk(c, seq, { roomId: String(active.roomId), seconds: reventTripRemaining(active), peaksRooms: REVENT_PEAKS_ROOMS.slice() });
      sendFrame(c, { t: 'ev.room.moved', d: { room: snapshot(active.roomId, p), reason: 'teleport' } });
      return;
    }
    const ev = reventFindEvent(instanceId);
    if (!ev) return sendErr(c, seq, 'REVENT_DENIED');
    // W7 fixround2 (mistpeaks): חלון נסיעה מתוזמן + קומזיץ לחלוצים/פרמיום בלבד
    const evZone = reventZoneOfEvent(ev);
    if (evZone === 'kumzitz' && !hasPremiumAccess(p)) return sendErr(c, seq, 'REVENT_DENIED');
    if (!reventWindowOpen(evZone)) return sendErr(c, seq, 'REVENT_DENIED');
    const dest = reventPickDestination(ev, p);
    if (!dest) return sendErr(c, seq, 'REVENT_DENIED');
    const seconds = Math.max(1, Math.trunc(Number(ev.seconds) || REVENT_DEFAULT_SECONDS));
    const returnRoom = reventValidRoom(p.roomId) || reventValidRoom(HOME_ROOM) || HOME_ROOM;
    if (active) { reventClearTimer(active); REVENT_TRIPS.delete(p.playerId); }
    const trip = {
      id: ev.id || 0,
      instanceId,
      roomA: ev.roomA || 0,
      seconds,
      roomId: dest,
      returnRoom,
      expiresAt: 0,
      timer: null,
      zone: reventZoneOfEvent(ev) !== 'open' ? reventZoneOfEvent(ev) : (peaksZoneOf(dest) || 'open'),
      allowReject: !!ev.allowReject,
    };
    REVENT_TRIPS.set(p.playerId, trip);
    const moved = reventApplyRoomMove(p, dest, 'teleport');
    reventStartTimer(p, trip);
    sendOk(c, seq, { roomId: String(dest), seconds, peaksRooms: REVENT_PEAKS_ROOMS.slice() });
    sendFrame(c, { t: 'ev.room.moved', d: { room: moved.snapshot, reason: 'teleport' } });
  },
  'revent.complete'(c, seq, d) {
    const p = c.player;
    const trip = reventCurrentTrip(p);
    const instanceId = Math.trunc(Number(d && d.instanceId) || 0);
    if (!trip || (instanceId && trip.instanceId !== instanceId)) return sendErr(c, seq, 'REVENT_NOT_ACTIVE');
    if (trip.completed) return sendErr(c, seq, 'ALREADY_CLAIMED');
    trip.completed = true;
    const gold = 100;
    p.gold += gold;
    addXp(p, 1);
    persist(p);
    sendOk(c, seq, { gold, ap: 1, levelUp: false });
  },
  'revent.collect'(c, seq, d) {
    const p = c.player;
    const trip = reventCurrentTrip(p);
    const instanceId = Math.trunc(Number(d && d.instanceId) || 0);
    if (!trip || (instanceId && trip.instanceId !== instanceId)) return sendErr(c, seq, 'REVENT_NOT_ACTIVE');
    if ((trip.collectCount | 0) >= 10) return sendErr(c, seq, 'ALREADY_CLAIMED');
    trip.collectCount = (trip.collectCount | 0) + 1;
    const gold = 50;
    p.gold += gold;
    persist(p);
    sendOk(c, seq, { gold, ap: 0 });
  },
  'revent.ack'(c, seq) { sendOk(c, seq, {}); },
  'revent.reject'(c, seq, d) {
    const p = c.player;
    // W7 fixround2 (mistpeaks): אירוע עם allowReject:false לא ניתן לדחייה
    const trip = reventCurrentTrip(p);
    if (trip && trip.allowReject === false) return sendErr(c, seq, 'REVENT_DENIED');
    if (!trip) {
      const iid = Math.trunc(Number(d && d.instanceId) || 0);
      const ev = iid ? reventFindEvent(iid) : null;
      if (ev && ev.allowReject === false) return sendErr(c, seq, 'REVENT_DENIED');
    }
    reventCancelTrip(p, true);
    sendOk(c, seq, {});
  },

  // ---- משימות יומיות
  'dq.claim'(c, seq, d) {
    const p = c.player;
    const id = Math.trunc(Number(d.id) || 0);
    const ends = dqEnds();
    const def = dqAllDefs(ends.dayKey).find((x) => x.id === id); // FIX(2026-12-20 alan fixround3, w8a item67): featured def is claimable too
    if (!def) return sendErr(c, seq, 'DQ_NOT_FOUND');
    const before = dqStateFor(p, ends).quests.find((x) => x.id === id);
    if (!before || !before.done) return sendErr(c, seq, 'DQ_NOT_COMPLETE');
    if (before.claimed) return sendErr(c, seq, 'ALREADY_CLAIMED');
    const eco = p.eco && typeof p.eco === 'object' ? p.eco : (p.eco = {});
    if (def.period === 'daily') {
      const day = ends.dayKey;
      const ids = (eco.dqClaimed && eco.dqClaimed.day === day && Array.isArray(eco.dqClaimed.ids)) ? eco.dqClaimed.ids : [];
      eco.dqClaimed = { day, ids: ids.concat(id) };
    } else {
      const weekKey = ends.weekKey;
      const ids = (eco.dqClaimedWeek && eco.dqClaimedWeek.week === weekKey && Array.isArray(eco.dqClaimedWeek.ids)) ? eco.dqClaimedWeek.ids : [];
      eco.dqClaimedWeek = { week: weekKey, ids: ids.concat(id) };
    }
    const gold = Math.max(0, Math.trunc(Number(def.reward.gold) || 0));
    const xp = before.reward.xp;
    const credits = Math.max(0, Math.trunc(Number(def.reward.credits) || 0));
    p.gold += gold;
    p.credits += credits;
    const up = addXp(p, xp);
    progressBump(p, 'goldEarned', gold);
    progressBump(p, 'xpEarned', xp);
    p.dirty = true;
    persist(p);
    const quest = dqStateFor(p, ends).quests.find((x) => x.id === id);
    sendOk(c, seq, {
      id, gold, xp, credits,
      item: { id: 0, slot: 0, days: 0 }, wallet: walletOf(p, up),
      creditsBalance: p.credits, replayed: false,
      quest
    });
  },

  // ---- גרסי תצוגה מקדימה
  'content.preview.join'(c, seq, d) {
    sendOk(c, seq, {
      version: {
        channel: 'stable', versionId: 0, name: 'Local copy', release: RELEASE, build: null,
        preview: {
          branch: String(d.branch || ''), owner: c.player.username, at: Date.now(),
          exp: Date.now() + 3600000, token: randomBytes(16).toString('hex'), head: '',
          savedAt: Date.now(), isolated: false, readOnly: true, dbSig: '', dbShown: 0, dbHidden: []
        }
      }
    });
  },
  'content.preview.leave'(c, seq) {
    sendOk(c, seq, {
      version: {
        channel: 'stable', versionId: 0, name: 'Local copy', release: RELEASE, build: null,
        preview: {
          branch: '', owner: c.player.username, at: Date.now(), exp: Date.now(),
          token: '', head: '', savedAt: Date.now(), isolated: false, readOnly: true,
          dbSig: '', dbShown: 0, dbHidden: []
        }
      }
    });
  },

  // ---- כלכלה נוספת
  'eco.days.claim'(c, seq, d) {
    const p = c.player;
    const eco = p.eco && typeof p.eco === 'object' ? p.eco : (p.eco = {});
    const day = dayStamp();
    if (eco.daysClaimed === day) return sendErr(c, seq, 'ALREADY_CLAIMED');
    eco.daysClaimed = day;
    const earned = 100;
    p.gold += earned;
    persist(p);
    sendOk(c, seq, { gold: p.gold, earned, item: { itemId: 0, slotId: 0 }, replayed: false });
  },
  'eco.campaign.state'(c, seq) { sendOk(c, seq, { campaign: null }); },
  'eco.campaign.act'(c, seq, d) { sendOk(c, seq, { result: null, replayed: false }); },
  'eco.community.observe'(c, seq) { sendOk(c, seq, {}); },
  'eco.community.claim'(c, seq) {
    const p = c.player;
    sendOk(c, seq, { rewards: [], gold: p.gold, leadership: 0, level: p.level });
  },
  'eco.promo.redeem'(c, seq, d) {
    // EKOCODE(2026-12-21): מימוש קוד מתנה אישי חד־פעמי. מחליף את מנגנון הפרומו
    // המשותף: הקוד נוצר לשחקן אחד בלבד, וקוד של שחקן אחר נראה בדיוק כמו קוד
    // לא קיים (CODE_INVALID) כדי לא לדלוף מידע.
    const p = c.player;
    const fails = (c.promoFails || []).filter((t) => now() - t < 600);
    c.promoFails = fails;
    if (fails.length >= 8) return sendErr(c, seq, 'RATE_LIMITED', { retryAfterMs: 60000 });
    const fail = (code2) => { fails.push(now()); c.promoFails = fails; return sendErr(c, seq, code2); };
    const code = String((d && d.code) || '').replace(/\s+/g, '').toUpperCase(); // CODE11: גם הקלדה עם רווחי הקיבוץ מהמייל מתקבלת
    if (code.length < 3 || code.length > 64) return fail('CODE_INVALID');
    ensureCodesTable();
    const hash = createHash('sha256').update(code).digest('hex');
    const row = db.prepare('SELECT * FROM issued_codes WHERE code_hash = ?').get(hash);
    if (!row || Number(row.account_id) !== p.playerId) return fail('CODE_INVALID'); // CODE12: אין שער פורמט — כל קוד שהונפק ניתן למימוש במשחק, כולל אלפאנומריים ישנים
    if (row.revoked_at) return fail('CODE_INVALID'); // ADMIN-CODES(2026-12-21): קוד שבוטל בפאנל
    if (row.redeemed_at) return sendErr(c, seq, 'PROMO_ALREADY_REDEEMED');
    if (Number(row.expires_at) <= now()) return fail('PROMO_EXPIRED');
    if (row.starts_at && Number(row.starts_at) > now()) return fail('PROMO_NOT_YET');
    if (row.pioneers_only && !hasPremiumAccess(p)) return fail('PIONEERS_ONLY');
    let meta = null;
    if (row.item_id) {
      meta = itemMeta(Number(row.item_id));
      if (meta && (p.bag || []).length >= MAX_BAG) return sendErr(c, seq, 'INVENTORY_FULL');
    }
    if (!claimIssuedCode(row.id)) return sendErr(c, seq, 'PROMO_ALREADY_REDEEMED');
    c.promoFails = [];
    const gold = Math.max(0, Math.trunc(Number(row.gold) || 0));
    const credits = Math.max(0, Math.trunc(Number(row.credits) || 0));
    const premiumDays = Math.max(0, Math.trunc(Number(row.pioneer_days) || 0));
    const rewards = [];
    let item = null;
    if (gold) { p.gold += gold; rewards.push({ kind: 'kokos', amount: gold, itemId: 0 }); }
    if (credits) { p.credits += credits; rewards.push({ kind: 'eko_coins', amount: credits }); }
    if (premiumDays) { p.pioneerDays = (p.pioneerDays | 0) + premiumDays; rewards.push({ kind: 'premium', amount: premiumDays }); }
    if (meta) {
      const days = Math.max(0, Math.trunc(Number(row.item_days) || 0));
      const added = addToBag(p, { itemId: Number(row.item_id), itemType: meta.type, ordinal: meta.ordinal, inventoryType: meta.inv, daysLeft: days });
      if (added) { item = { itemId: Number(row.item_id), slotId: added.slotId, daysLeft: days }; rewards.push({ kind: 'item', amount: 1, itemId: Number(row.item_id) }); }
    }
    persist(p);
    sendOk(c, seq, { promoId: Number(row.id) || 0, rewards, gold: p.gold, credits: p.credits, premiumDays, item: item || { itemId: 0, slotId: 0, daysLeft: 0 }, replayed: false });
  },
  'eco.donate.money'(c, seq, d) {
    const p = c.player;
    const amount = Math.max(0, Math.trunc(Number(d.amount) || 0));
    if (p.gold < amount) return sendErr(c, seq, 'NOT_ENOUGH_GOLD');
    const targetId = Math.trunc(Number(d.targetId) || 0);
    const target = targetId && targetId !== p.playerId ? playerById(targetId) : null;
    if (!target) return sendErr(c, seq, 'TARGET_INVALID');
    p.gold -= amount;
    target.gold += amount;
    persist(p);
    persist(target);
    sendOk(c, seq, { amount, gold: p.gold, replayed: false });
  },
  'eco.donate.recycle'(c, seq, d) {
    const p = c.player;
    const amount = Math.max(0, Math.trunc(Number(d.amount) || 0));
    const itemId = Math.trunc(Number(d.itemId) || 0);
    const targetId = Math.trunc(Number(d.targetId) || 0);
    const target = targetId && targetId !== p.playerId ? playerById(targetId) : null;
    if (!target) return sendErr(c, seq, 'TARGET_INVALID');
    let left = amount;
    const moved = [];
    for (const b of p.bag.slice()) {
      if (left <= 0) break;
      if (Number(b.itemId) !== itemId) continue;
      removeFromBag(p, b.slotId);
      if (giveItemToBag(target, itemId, Math.max(0, Math.trunc(Number(b.daysLeft) || 0)))) moved.push({ itemId, slotId: b.slotId });
      else { giveItemToBag(p, itemId, Math.max(0, Math.trunc(Number(b.daysLeft) || 0))); break; }
      left -= 1;
    }
    persist(p);
    persist(target);
    sendOk(c, seq, { itemId, amount: amount - left, replayed: false });
  },
  'eco.credits.buy'(c, seq, d) {
    const p = c.player;
    const productId = Math.trunc(Number(d.instanceId) || 0);
    const cat = (CREDITS_CATALOG && CREDITS_CATALOG.catalog) || {};
    const products = Array.isArray(cat.products) ? cat.products : [];
    const prod = products.find((x) => Number(x.id) === productId);
    if (!prod) return sendErr(c, seq, 'ITEM_NOT_AVAILABLE');
    if (Number(prod.type) === 4 && Number(prod.premiumDays) > 0) {
      const receipt=pioneerBuy(p,productId,c.idemKey || '',null);
      if(receipt.error) return sendErr(c,seq,receipt.error);
      const {premiumDaysLeft,...wire}=receipt;
      return sendOk(c,seq,wire);
    }
    const price = Math.max(0, Math.trunc(Number(prod.price) || 0));
    if (price > (p.credits | 0)) return sendErr(c, seq, 'NOT_ENOUGH_CREDITS');
    const grant = emptyGrant();
    grant.gold = Math.max(0, Math.trunc(Number(prod.gold) || 0));
    grant.pioneer = Math.max(0, Math.trunc(Number(prod.pioneer) || 0));
    grant.premiumDays = Math.max(0, Math.trunc(Number(prod.premiumDays) || 0));
    grant.storage = Math.max(0, Math.trunc(Number(prod.storage) || 0));
    // מוצר עם פריט — אין לגבות אם התיק מלא
    const wantItem = prod.item && Math.trunc(Number(prod.item.itemId) || 0) > 0;
    if (wantItem && p.bag.length >= MAX_BAG) return sendErr(c, seq, 'INVENTORY_FULL');
    p.credits -= price;
    if (wantItem) {
      const entry = giveItemToBag(p, Math.trunc(Number(prod.item.itemId) || 0), Math.trunc(Number(prod.item.validForDays) || 0));
      if (entry) grant.items.push({ itemId: entry.itemId, slotId: entry.slotId, daysLeft: Math.max(0, Math.trunc(Number(entry.daysLeft) || 0)) });
      else { p.credits += price; return sendErr(c, seq, 'INVENTORY_FULL'); }
    }
    p.gold += grant.gold;
    p.pioneer = (p.pioneer | 0) + grant.pioneer;
    // חלוץ/פרמיום — ימי חלוץ נוספים והשחקן מקבל גישת פרמיום
    if (grant.premiumDays > 0) {
      p.pioneerDays = Math.max(0, (p.pioneerDays | 0) + grant.premiumDays);
      p.badge.premium = true;
    }
    // בונוס מחסנית
    const st = ecoState(p);
    if (grant.storage > 0) st.storageBonus = Math.max(0, (st.storageBonus | 0) + grant.storage);
    persist(p);
    const popup = grant.gold > 0 ? ('קיבלת ' + grant.gold + ' זהב!')
      : (grant.pioneer > 0 ? ('קיבלת ' + grant.pioneer + ' נקודות חלוץ')
        : (grant.premiumDays > 0 ? ('קיבלת ' + grant.premiumDays + ' ימי חלוץ') : 'הרכישה בוצעה'));
    sendOk(c, seq, { instanceId: productId, price, credits: p.credits, grant, popup, replayed: false });
  },
  'eco.potion.buy'(c, seq, d) {
    const p = c.player;
    const storeId = Math.trunc(Number(d.storeId) || 1);
    const potionId = Math.trunc(Number(d.potionId) || 0);
    const store = POTION_STORES[storeId] || POTION_STORES[String(storeId)];
    const def = store ? (store.potions || []).find((x) => Number(x.id) === potionId) : null;
    if (!def) return sendErr(c, seq, 'ITEM_NOT_AVAILABLE');
    // FIX(2026-12-20 alan finisher, item20): the data flags every potion
    // allowNonPioneers:false but nothing enforced it; pioneers only.
    if (def.allowNonPioneers === false && !isPioneerPlayer(p)) return sendErr(c, seq, 'PIONEERS_ONLY');
    const price = Math.max(0, Math.trunc(Number(def.price) || 0));
    if (price > p.gold) return sendErr(c, seq, 'NOT_ENOUGH_GOLD');
    p.gold -= price;
    progressBump(p, 'goldSpent', price);
    const st = ecoState(p);
    const entry = st.potions.find((x) => Number(x.potionId) === potionId);
    if (entry) entry.quantity = Math.max(0, Math.trunc(Number(entry.quantity) || 0)) + 1;
    else st.potions.push({ potionId, quantity: 1 });
    const total = Math.max(0, Math.trunc(Number((st.potions.find((x) => Number(x.potionId) === potionId) || {}).quantity) || 0));
    persist(p);
    sendOk(c, seq, { potionId, quantity: total, price, gold: p.gold, replayed: false });
  },
  'eco.potion.use'(c, seq, d) {
    const p = c.player;
    const potionId = Math.trunc(Number(d.potionId) || 0);
    const targetId = Math.trunc(Number(d.targetId) || 0);
    const st = ecoState(p);
    const entry = st.potions.find((x) => Number(x.potionId) === potionId);
    if (!entry || (Math.trunc(Number(entry.quantity) || 0) <= 0)) return sendErr(c, seq, 'ITEM_NOT_OWNED');
    // היעד יכול לחסום תרופות עליו
    if (targetId && targetId !== p.playerId) {
      const target = playerById(targetId);
      if (target && !ecoState(target).allow) return sendErr(c, seq, 'POTION_NOT_ALLOWED');
    }
    entry.quantity = Math.max(0, Math.trunc(Number(entry.quantity) || 0) - 1);
    const left = entry.quantity;
    st.potions = st.potions.filter((x) => Math.trunc(Number(x.quantity) || 0) > 0);
    persist(p);
    sendOk(c, seq, { potionId, quantity: left, targetId, replayed: false });
  },
  'eco.potion.lock'(c, seq, d) {
    const p = c.player;
    const st = ecoState(p);
    st.allow = !!d.allow;
    persist(p);
    sendOk(c, seq, { allow: st.allow });
  },
  'eco.card.album'(c, seq, d) {
    const p = c.player;
    const albumId = Math.trunc(Number(d.albumId) || 0);
    const code = cardCodeAlbum(d.code);
    if (!code) return sendErr(c, seq, 'CODE_INVALID');
    if (code !== albumId) return sendErr(c, seq, 'ALBUM_NOT_FOUND');
    const st = ecoState(p);
    const codeKey = String(d.code == null ? '' : d.code).trim().toUpperCase();
    if (st.usedCodes.indexOf(codeKey) >= 0) return sendErr(c, seq, 'CODE_USED');
    st.usedCodes.push(codeKey);
    if (st.albums.indexOf(albumId) < 0) st.albums.push(albumId);
    // הקוד נותן חבילה אחת של האלבום — הכרטיסים מתקבלים בפתיחת החבילה
    st.packs.push({ packId: albumId, series: 0 });
    persist(p);
    sendOk(c, seq, { albums: st.albums.length, packs: st.packs.map((x) => ({ packId: x.packId, series: x.series })), replayed: false });
  },
  'eco.card.code'(c, seq, d) {
    const albumId = cardCodeAlbum(d.code);
    if (!albumId) return sendErr(c, seq, 'CODE_INVALID');
    sendOk(c, seq, { pack: { packId: albumId, series: 0 }, replayed: false });
  },
  'eco.card.buy'(c, seq, d) {
    // FIX(2026-12-20 alan fixround3, w8a item28): gold purchase path for card
    // packs. card-catalog carries no prices, so prices are set by album size:
    // album 1 (153 cards) 300g, album 2 (142 cards) 300g, album 4 (57) 150g;
    // fallback for any other album: 2g per card in the album, min 100g.
    // The granted pack is exactly the shape eco.card.open consumes.
    const p = c.player;
    const albumId = Math.trunc(Number(d.albumId != null ? d.albumId : d.packId) || 0);
    const cards = albumCards(albumId);
    if (!albumId || !cards.length) return sendErr(c, seq, 'ALBUM_NOT_FOUND');
    const CARD_PACK_PRICES = { 1: 300, 2: 300, 4: 150 };
    const price = CARD_PACK_PRICES[albumId] || Math.max(100, cards.length * 2);
    if (p.gold < price) return sendErr(c, seq, 'NOT_ENOUGH_GOLD');
    p.gold -= price;
    const st = ecoState(p);
    st.packs.push({ packId: albumId, series: 0 });
    if (st.albums.indexOf(albumId) < 0) st.albums.push(albumId);
    progressBump(p, 'goldSpent', price);
    progressBump(p, 'itemsBought', 1);
    persist(p);
    sendOk(c, seq, { albumId, price, gold: p.gold, packs: st.packs.map((x) => ({ packId: x.packId, series: x.series })), replayed: false });
  },
  'eco.card.open'(c, seq, d) {
    const p = c.player;
    const packId = Math.trunc(Number(d.packId) || 0);
    const st = ecoState(p);
    const pack = st.packs.find((x) => Number(x.packId) === packId);
    if (!pack) return sendErr(c, seq, 'PACK_NOT_FOUND');
    const album = albumCards(packId);
    if (!album.length) return sendErr(c, seq, 'PACK_NOT_FOUND');
    st.packs = st.packs.filter((x) => Number(x.packId) !== packId);
    if (st.albums.indexOf(packId) < 0) st.albums.push(packId);
    // לפי חוזה הפרודקשון ניתן לפתוח עד 20 כרטיסים בחבילה אחת
    const picked = album.slice().sort(() => Math.random() - 0.5).slice(0, 20);
    const granted = [];
    for (const c of picked) {
      let card = st.cards.find((x) => Number(x.albumId) === packId && Number(x.ordinal) === Number(c.ordinal));
      if (!card) { card = { albumId: packId, ordinal: Number(c.ordinal), quantity: 0, locked: false }; st.cards.push(card); }
      card.quantity = Math.max(0, Math.trunc(Number(card.quantity) || 0)) + 1;
      granted.push({ albumId: packId, ordinal: Number(c.ordinal) });
    }
    persist(p);
    sendOk(c, seq, { cards: granted, rewards: [], replayed: false });
  },
  'eco.card.lock'(c, seq, d) {
    const p = c.player;
    const albumId = Math.trunc(Number(d.albumId) || 0);
    const ordinal = Math.trunc(Number(d.ordinal) || 0);
    const st = ecoState(p);
    const card = st.cards.find((x) => Number(x.albumId) === albumId && Number(x.ordinal) === ordinal);
    if (!card) return sendErr(c, seq, 'ITEM_NOT_OWNED');
    card.locked = !card.locked;
    persist(p);
    sendOk(c, seq, { albumId, ordinal, quantity: Math.max(1, Math.trunc(Number(card.quantity) || 1)), replayed: false });
  },

  // ---- מודרציה ודיווחים
  'mod.chatBlock'(c, seq, d) { sendOk(c, seq, { minutes: 10 }); },
  'mod.invisible'(c, seq, d) {
    const p = c.player;
    p.badge.invisible = !!d.on;
    p.dirty = true;
    sendOk(c, seq, { invisible: !!d.on });
  },
  'report.send'(c, seq, d) {
    // FIX(2026-12-20 alan fixround3, w8a item29): reports are persisted to the
    // reports table (client schema: {playerId, subjectId, message}) and are
    // listed in the admin panel; previously they were silently discarded.
    const p = c.player;
    const targetPlayerId = Math.trunc(Number((d && (d.playerId != null ? d.playerId : d.targetPlayerId)) || 0));
    const subjectId = Math.trunc(Number((d && d.subjectId) || 0));
    const body = String((d && (d.message != null ? d.message : (d.text != null ? d.text : (d.reason || '')))) || '').slice(0, 1000);
    let id = 0;
    try {
      const info = db.prepare('INSERT INTO reports (player_id, username, target_player_id, subject_id, body, created_at, handled) VALUES (?,?,?,?,?,?,0)').run(p.playerId, String(p.username || ''), targetPlayerId, subjectId, body, now());
      id = Number(info.lastInsertRowid) || 0;
    } catch (e) { console.log('[report] insert failed player=' + p.playerId + ' err=' + (e && e.message)); }
    sendOk(c, seq, { id });
  },
  'life.trapHit'(c, seq) { sendOk(c, seq, {}); },

  // ---- מחסנית הבית
  'storage.move'(c, seq, d) {
    const p = c.player;
    const slot = Math.trunc(Number(d.slot) || 0);
    const toStorage = !!d.toStorage;
    const b = bagSlot(p, slot);
    if (!b) return sendErr(c, seq, 'STORAGE_NOT_FOUND');
    const acc = Number(b.inventoryType) === 1;
    const base = acc ? 1000 : 0;
    const used = new Set((p.bag || []).map((x) => Number(x.slotId) || 0));
    let next = 0;
    if (toStorage) {
      for (let x = base + 100; x <= base + 999; x++) if (!used.has(x)) { next = x; break; }
      if (!next) return sendErr(c, seq, 'STORAGE_FULL');
    } else {
      for (let x = base + 1; x <= base + 99; x++) if (!used.has(x)) { next = x; break; }
      if (!next) return sendErr(c, seq, 'INVENTORY_FULL');
    }
    if (next === slot) return sendErr(c, seq, 'STORAGE_SAME');
    b.slotId = next;
    persist(p);
    sendOk(c, seq, { item: { itemId: b.itemId, slot: b.slotId, equipped: !!b.equipped, daysLeft: Math.max(0, Math.trunc(Number(b.daysLeft) || 0)), premium: false, inventoryType: Number(b.inventoryType) || 0 }, oldSlot: slot });
  },

  // ---- משחק המילים (חדרים)
  'wt.state'(c, seq) { sendOk(c, seq, { view: null }); },
  'wt.start'(c, seq) { sendOk(c, seq, {}); },
  'wt.join'(c, seq, d) { sendOk(c, seq, { view: null }); },
  'wt.seat'(c, seq) { sendOk(c, seq, {}); },
  'wt.clue'(c, seq) { sendOk(c, seq, {}); },
  'wt.pick'(c, seq) { sendOk(c, seq, {}); },
  'wt.flip'(c, seq) { sendOk(c, seq, {}); },
  'wt.pass'(c, seq) { sendOk(c, seq, {}); },
  'wt.again'(c, seq) { sendOk(c, seq, {}); },
  'wt.invite'(c, seq, d) {
    const other = playerById(Math.trunc(Number(d.playerId) || 0));
    if (!other) return sendErr(c, seq, 'PLAYER_NOT_FOUND');
    sendOk(c, seq, { inviteId: buddySeq++, targetName: other.username });
  },
  'wt.answer'(c, seq, d) { sendOk(c, seq, { view: null }); },
  'wt.cancel'(c, seq) { sendOk(c, seq, {}); },
  'wt.say'(c, seq) { sendOk(c, seq, {}); },
  'wt.settings'(c, seq) { sendOk(c, seq, {}); },
  'wt.balance'(c, seq) { sendErr(c, seq, 'WT_NO_TABLE'); },
  'wt.leave'(c, seq) { sendOk(c, seq, {}); }
});

// FIX(2026-12-21 alan friendsfix): the client refreshes the friends panel on
// ev.buddy.online, but the server never sent it — friends' online state went
// stale until the panel happened to be reopened.
function notifyBuddiesPresence(p, online) {
  for (const id of (p.buddies || [])) {
    const b = players.get(id);
    if (b && b.conn) sendFrame(b.conn, { t: 'ev.buddy.online', d: { playerId: p.playerId, online: !!online } });
  }
}
function onHello(c, seq, d) {
  if (c.player) return sendErr(c, seq, 'ALREADY_AUTHENTICATED');
  let acc = null;
  let resumed = false;
  if (typeof d.ticket === 'string') {
    const row = db.prepare('SELECT account_id FROM tickets WHERE token = ? AND expires_at > ?').get(d.ticket, now());
    if (!row) return sendErr(c, seq, 'TICKET_INVALID');
    db.prepare('DELETE FROM tickets WHERE token = ?').run(d.ticket);
    acc = db.prepare('SELECT * FROM accounts WHERE id = ?').get(row.account_id);
  } else if (typeof d.resume === 'string') {
    const r = RESUMES.get(d.resume);
    if (!r || r.expires < Date.now()) { RESUMES.delete(d.resume); return sendErr(c, seq, 'RESUME_FAILED'); }
    RESUMES.delete(d.resume);
    acc = db.prepare('SELECT * FROM accounts WHERE id = ?').get(r.accountId);
    resumed = true;
  } else {
    return sendErr(c, seq, 'BAD_REQUEST');
  }
  if (!acc) return sendErr(c, seq, 'TICKET_INVALID');
  if (isBannedAccount(acc.id)) { clearTimeout(c.helloTimer); try { c.ws.close(4403, 'banned'); } catch (e) {} return sendErr(c, seq, 'ACCOUNT_BANNED'); }
  if (!Number(acc.activated)) { clearTimeout(c.helloTimer); try { c.ws.close(4403, 'not activated'); } catch (e) {} return sendErr(c, seq, 'ACCOUNT_NOT_ACTIVATED'); } // EMAIL-GATE(2026-12-21): the socket itself refuses pending accounts, ticket or resume alike
  accrueSeniority(acc);
  clearTimeout(c.helloTimer);
  const p = loadPlayer(acc);
  if (p.conn && p.conn !== c && p.conn.ws.open) {
    const sameDevice = !!(p.conn.ip && c.ip && p.conn.ip === c.ip && p.conn.ua && c.ua && p.conn.ua === c.ua);
    if (sameDevice) {
      // חלון נוסף באותו דפדפן/מכשיר לא מנתק את המשחק הפעיל — החיבור החדש נדחה
      clearTimeout(c.helloTimer);
      sendFrame(c, { t: 'ev.kicked', d: { reason: 'DUPLICATE_LOGIN' } });
      try { c.ws.close(4409, 'duplicate login'); } catch (e) {}
      return;
    }
    sendFrame(p.conn, { t: 'ev.kicked', d: { reason: 'DUPLICATE_LOGIN' } });
    p.conn.ws.close(4409, 'duplicate login');
  }
  if (resumed) {
    if (!p.roomId && p.lastRoomId && ROOMS[p.lastRoomId]) {
      // FIX(2026-12-20 alan fixround1, item34): gate-check the resume room
      // BEFORE enterRoom/broadcast (the ejectLockedRoom decision, applied
      // pre-entry) — a player who lost a gate item while offline never
      // flashes into the gated room.
      let dest = String(p.lastRoomId);
      if (pioneerBlocked(p, dest) || gateCheck(p, dest, null) || !peaksEntryAllowed(p, dest)) {
        const gate = gateForRoom(dest);
        const back = gate && gate.back ? String(gate.back) : HOME_ROOM;
        dest = (ROOMS[back] && back !== String(p.lastRoomId)) ? back : HOME_ROOM;
      }
      enterRoom(p, dest, null);
      broadcastVisible(dest, p, { t: 'ev.player.joined', d: playerView(p), how: 'teleport' });
      recycleNotifyRoom(dest, p);
    }
  } else if (p.roomId) {
    leaveRoom(p, 'gone');
  }
  const token = randomBytes(32).toString('base64url');
  RESUMES.set(token, { accountId: acc.id, expires: Date.now() + RESUME_TTL_MS });
  const welcome = {
    playerId: p.playerId, username: p.username, resumeToken: token, resumed,
    roomId: p.roomId ? String(p.roomId) : null,
    lastSeq: resumed ? p.lastSeq : 1,
    serverTime: Date.now(), homeRoomId: HOME_ROOM,
    room: p.roomId ? snapshot(p.roomId, p) : null,
    chatMax: CHAT_MAX
  };
  c.player = p;
  c.lastSeq = seq;
  p.conn = c;
  p.offlineAt = 0;
  // FIX(2026-12-20 alan fixround1): re-bind persisted sessions to the new connection
  if (p.throwToken) { const ts = throwLoad(String(p.throwToken), p.playerId); if (ts) ts.conn = c; }
  if (p.round) roundLoad(String(p.round));
  sendOk(c, seq, welcome);
  notifyBuddiesPresence(p, true); // FIX(2026-12-21 alan friendsfix)
  if (p.roomId) { try { ejectLockedRoom(p); } catch (e) {} }
}

// מטמון בקשות אידמפוטנטיות (idem) — הלקוח שולח אותו מפתח ומנסה שוב אחרי ניתוק
const IDEM_CACHE = new Map();
const IDEM_TTL_MS = 5 * 60 * 1000;
setInterval(() => {
  const now2 = Date.now();
  for (const [k, v] of IDEM_CACHE) if (now2 - v.at > IDEM_TTL_MS) IDEM_CACHE.delete(k);
}, 60000).unref();
// FIX(2026-12-20 alan finisher, item68): graceful pre-deploy drain. While
// data/drain.json holds {"until": <ms epoch>} in the future, new game/quiz
// sessions refuse to start (DRAINING) so a deploy ~60s later does not kill
// rounds mid-play; everything else (chat, movement, open sessions) continues.
// Set/clear with drain.py on the server. QA accounts are exempt.
const DRAIN_METHODS = new Set(['game.enter', 'game.start', 'throw.start', 'throw.inworldStart', 'quiz.start']);
let drainCache = { at: 0, until: 0 };
function drainActive() {
  const t = Date.now();
  if (t - drainCache.at > 1000) {
    drainCache.at = t;
    try { drainCache.until = Math.trunc(Number(JSON.parse(readFileSync(path.join(DATA, 'drain.json'), 'utf8')).until) || 0); } catch (e) { drainCache.until = 0; }
  }
  return drainCache.until > t;
}
function onFrame(c, text) {
  let m;
  try { m = JSON.parse(text); } catch (e) { return sendErr(c, null, 'BAD_REQUEST'); }
  if (!m || typeof m !== 'object' || Array.isArray(m) || typeof m.t !== 'string') return sendErr(c, null, 'BAD_REQUEST');
  const seq = Number.isInteger(m.seq) && m.seq >= 1 && m.seq <= 2147483647 ? m.seq : null;
  if (seq === null) return sendErr(c, null, 'BAD_REQUEST');
  const d = m.d && typeof m.d === 'object' && !Array.isArray(m.d) ? m.d : {};
  if (m.t === 'hello') return onHello(c, seq, d);
  if (!c.player) return sendErr(c, seq, 'UNAUTHORIZED');
  if (seq <= c.lastSeq) return sendErr(c, seq, 'SEQ_OUT_OF_ORDER');
  c.lastSeq = seq;
  c.player.lastSeq = seq;
  if (syncPioneerClock(c.player)) persist(c.player);
  try { ejectLockedRoom(c.player); } catch (e) {}
  const h = HANDLERS[m.t];
  if (!h) { console.log('[dispatch] UNKNOWN_TYPE method=' + m.t + ' player=' + (c.player ? c.player.playerId : 0)); return sendErr(c, seq, 'UNKNOWN_TYPE'); } // FIX(2026-12-20 alan fixround1, item36)
  if (DRAIN_METHODS.has(m.t) && drainActive()) return sendErr(c, seq, 'DRAINING'); // FIX(2026-12-20 alan finisher, item68)
  // בקשה חוזרת עם אותו מפתח אידמפוטנציה — מחזירים את אותה תשובה בלי לחייב שוב
  const idem = typeof m.idem === 'string' ? m.idem : '';
  const idemKey = (idem.length >= 16 && idem.length <= 64) ? (c.player.playerId + '|' + m.t + '|' + idem) : '';
  if (idemKey) {
    const cached = IDEM_CACHE.get(idemKey);
    if (cached) { sendOk(c, seq, Object.assign({}, cached.d, { replayed: true })); return; }
    c.idemKey = idemKey;
  }
  try { h(c, seq, d); } catch (e) {
    console.error('handler error method=' + m.t + ' player=' + (c.player ? c.player.playerId : 0), e && e.message); // FIX(2026-12-20 alan fixround1, item36)
    sendErr(c, seq, 'SERVER_ERROR');
  } finally {
    c.idemKey = '';
  }
}

function onClose(c) {
  conns.delete(c);
  clearTimeout(c.helloTimer);
  const p = c.player;
  if (!p) return;
  if (p.deleted) {
    try {
      const from = p.roomId;
      if (from) { roomSet(from).delete(p); p.roomId = null; broadcastVisible(from, p, { t: 'ev.player.left', d: { playerId: p.playerId }, how: 'gone' }); }
      if (p.inHouse) { const hid = p.inHouse; p.inHouse = 0; p.editing = false; for (const q of houseMemberPlayers(hid)) { if (q.playerId === p.playerId || !q.conn) continue; sendFrame(q.conn, { t: 'ev.house.left', d: { playerId: p.playerId, how: 'gone' } }); } }
    } catch (e) {}
    if (p.conn === c) p.conn = null;
    return;
  }
  if (p.conn === c) {
    p.conn = null;
    p.offlineAt = Date.now();
    notifyBuddiesPresence(p, false); // FIX(2026-12-21 alan friendsfix)
    if (p.roomId) p.lastRoomId = p.roomId;
    leaveRoom(p, 'lost');
    if (p.inHouse) {
      const hid = p.inHouse;
      p.inHouse = 0; p.editing = false;
      for (const q of houseMemberPlayers(hid)) {
        if (q.playerId === p.playerId || !q.conn) continue;
        sendFrame(q.conn, { t: 'ev.house.left', d: { playerId: p.playerId, how: 'gone' } });
      }
    }
    p.move = null;
    persist(p);
  }
}

setInterval(() => {
  const t = Date.now();
  for (const [id, p] of players) {
    if (p.house) {
      const notesBefore = Array.isArray(p.house.upgradeDoneNotes) ? p.house.upgradeDoneNotes.length : 0;
      let adv = houseAdvance(p.house);
      if (houseAdvanceMove(p)) adv = true;
      const ageChanged = houseAgeTransitioned(p);
      if (adv) p.dirty = true;
      if (adv || ageChanged) {
        if (p.conn || houseMemberPlayers(p.playerId).some((q) => q.conn)) pushHouseStateToOthers(p);
      }
      if (Array.isArray(p.house.upgradeDoneNotes) && p.house.upgradeDoneNotes.length > notesBefore) pushHouseNotes(p);
    }
    if (p.dirty) persist(p);
    if (!p.conn && p.offlineAt && t - p.offlineAt > 600000) players.delete(id);
  }
  for (const [tok, r] of RESUMES) if (r.expires < t) RESUMES.delete(tok);
}, 15000).unref();

// =====================================================================
// גשר ניהול: פאנל /admin כותב פעולות ל-admin_ops, וכאן הן מוחלות על השחקן החי
// (כולל שחקן שמחובר עכשיו — אחרת הכתיבה למסד נדרסת בשמירה הבאה של השרת)
// =====================================================================
db.exec(
  'CREATE TABLE IF NOT EXISTS admin_ops (id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER, op TEXT, payload TEXT, created_at INTEGER, applied_at INTEGER, result TEXT);' +
  'CREATE TABLE IF NOT EXISTS admin_meta (key TEXT PRIMARY KEY, value TEXT);'
);
const adminOpsStmt = db.prepare('SELECT id, account_id, op, payload FROM admin_ops WHERE applied_at IS NULL ORDER BY id LIMIT 25');
const adminDoneStmt = db.prepare('UPDATE admin_ops SET applied_at = ?, result = ? WHERE id = ?');
const adminBeatStmt = db.prepare("INSERT INTO admin_meta (key, value) VALUES ('hook_alive', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");

// מימוש תרחיש בדיקה (QA) על השחקן החי — נשמר ב-DB דרך persist
function applyQaScenario(p, sc) {
  if (!sc) return false;
  if (sc.gold != null) p.gold = Math.max(0, Math.trunc(Number(sc.gold)));
  if (sc.credits != null) p.credits = Math.max(0, Math.trunc(Number(sc.credits)));
  if (sc.level != null) p.level = Math.max(1, Math.min(200, Math.trunc(Number(sc.level))));
  if (sc.xp != null) p.xp = Math.max(0, Math.trunc(Number(sc.xp)));
  if (sc.activity != null) p.activityPoints = Math.max(0, Math.trunc(Number(sc.activity)));
  if (sc.ranger != null) { p.rangerLevel = Math.max(0, Math.trunc(Number(sc.ranger))); p.badge.ranger = p.rangerLevel; }
  if (sc.pioneer != null) p.pioneer = Math.max(0, Math.trunc(Number(sc.pioneer)));
  if (sc.pioneerDays != null) p.pioneerDays = Math.max(0, Math.trunc(Number(sc.pioneerDays)));
  if (sc.mod != null) { p.mod = sc.mod ? 1 : 0; p.badge.mod = !!p.mod; }
  if (sc.quests) {
    const st = p.questStates || (p.questStates = {});
    for (const [tid, s] of Object.entries(sc.quests)) st[tid] = { state: Math.trunc(Number(s) || 1), progress: 0 };
  }
  // איפוס מלאי המיחזור ורשימת החברים לפי התרחיש — כדי שהבדיקה תהיה חוזרת ונקייה
  p.recycle = Object.assign({}, sc.recycle || {});
  p.buddies = [];
  if (sc.noHair) {
    const outfit = Object.assign({}, p.outfit || {});
    outfit.hair = 0;
    p.outfit = outfit;
    p.bag = (p.bag || []).filter((b) => Math.trunc(Number(b.itemType)) !== 1);
    const keep = new Set(p.bag.map((b) => Number(b.slotId)));
    p.worn = (p.worn || []).map(Number).filter((s) => keep.has(s));
  }
  for (const it of (sc.bag || [])) {
    const itemId = Math.trunc(Number(it.itemId) || 0);
    const qty = Math.max(1, Math.trunc(Number(it.qty) || 1));
    // פריטים של התרחיש מחליפים עותקים קודמים של אותו פריט — כדי שהבדיקה תהיה חוזרת
    if (itemId) p.bag = (p.bag || []).filter((b) => Number(b.itemId) !== itemId);
    for (let i = 0; i < qty; i++) giveItemToBag(p, itemId);
  }
  if (sc.house === null) p.house = null;
  else if (sc.house) {
    // שכפול עמוק של תבנית התרחיש — אחרת פעולות השחקן (קציר/שתילה) משנות את התבנית עצמה
    const tpl = JSON.parse(JSON.stringify(sc.house));
    const h = Object.assign(newHouse(Math.trunc(Number(tpl.type) || 1)), tpl);
    if (!Array.isArray(h.items)) h.items = [];
    if (!Array.isArray(h.storage)) h.storage = [];
    if (!Array.isArray(h.plants)) h.plants = [];
    for (const pl of h.plants) {
      // צמח שנשתל לפני שעה — בשל, מוכן לקציר
      if (!pl.plantedAt) pl.plantedAt = now() - 3600;
      if (pl.wateredAt == null) pl.wateredAt = 0;
      if (pl.alive == null) pl.alive = true;
      if (pl.id == null) pl.id = nextPlantId(h.plants);
    }
    p.house = h;
  }
  if (p.rangerLevel > 0) grantRangerHalo(p);
  // חשבונות QA מתחילים לאחר ההדרכה כדי שמשימות אמיתיות יהיו זמינות
  const wasTutScenario = inTutorial(p);
  p.tutorialDone = true;
  p.tutorialStep = 30;
  if (wasTutScenario && p.conn && p.roomId) resyncPresence(p, true);
  // גישת פרמיום למשימות של חלוצים (דרך pioneerDays)
  if (sc.premium) { p.pioneerDays = Math.max(p.pioneerDays | 0, 30); p.badge.premium = true; }
  return true;
}
// מראה חדש מהפריטים שלבושים (אותו חוק כמו look.set)
function rebuildOutfitFromWorn(p) {
  const outfit = { skin: Number(p.outfit && p.outfit.skin) || 1, eyes: Number(p.outfit && p.outfit.eyes) || 1 };
  if (Number(p.outfit && p.outfit.hair) > 0) outfit.hair = Number(p.outfit.hair);
  const worn = (p.worn || []).map(Number);
  for (const s of worn) {
    const b = bagSlot(p, s);
    if (!b) continue;
    const part = PART_BY_TYPE[b.itemType];
    if (part) outfit[part] = b.ordinal;
  }
  for (const b of p.bag) b.equipped = worn.indexOf(Number(b.slotId)) >= 0;
  p.outfit = outfit;
}
// מענק לסייר חדש: פריט ההילה (סוג 12) נכנס לתיק ונלבש מיד
function grantRangerHalo(p) {
  // אידמפוטנטי: אם כבר יש פריט רחף (ההילה) בתיק — לא מענקים שוב, רק מוודאים שהוא לבוש
  let entry = (p.bag || []).find(isHaloItem);
  if (!entry) {
    entry = addItemById(p, RANGER_HALO_ITEM_ID, 0);
    if (!entry) return false;
  }
  const worn = new Set((p.worn || []).map(Number));
  worn.add(Number(entry.slotId));
  p.worn = [...worn];
  entry.equipped = true;
  // המראה: מוסיפים את ההילה ומשאירים את כל שאר החלקים הלבושים
  const outfit = Object.assign({}, p.outfit || {});
  outfit.hover = entry.ordinal;
  p.outfit = outfit;
  return true;
}
function normalizeXp(p) {
  let guard = 0;
  while (p.xp >= levelTarget(p) && guard++ < 200) { p.xp -= levelTarget(p); p.level += 1; }
  p.activityPoints = p.xp | 0;
}
function adminPush(p, frame) { if (p.conn) sendFrame(p.conn, frame); }
function adminPushLook(p) {
  adminPush(p, { t: 'ev.look', d: { playerId: p.playerId, outfit: p.outfit } });
  if (p.roomId) broadcastVisible(p.roomId, p, { t: 'ev.look', d: { playerId: p.playerId, outfit: p.outfit } });
}

function applyAdminOp(row) {
  const accountId = Number(row.account_id);
  const op = String(row.op || '');
  let d = {};
  try { d = JSON.parse(row.payload || '{}'); } catch (e) {}
  if (op === 'delete-account') {
    const lp = players.get(accountId);
    if (lp) {
      try { if (lp.roomId) leaveRoom(lp, 'gone'); } catch (e) {}
      try { if (lp.inHouse) { const hid = lp.inHouse; lp.inHouse = 0; lp.editing = false; for (const q of houseMemberPlayers(hid)) { if (q.playerId === lp.playerId || !q.conn) continue; sendFrame(q.conn, { t: 'ev.house.left', d: { playerId: lp.playerId, how: 'gone' } }); } } } catch (e) {}
      if (lp.conn) { try { sendFrame(lp.conn, { t: 'ev.kicked', d: { reason: 'KICKED' } }); } catch (e) {} try { lp.conn.ws.close(4403, 'deleted'); } catch (e) {} }
      lp.deleted = true; lp.conn = null;
      players.delete(accountId);
    }
    try { db.prepare('DELETE FROM players WHERE account_id = ?').run(accountId); } catch (e) {}
    try { db.prepare('DELETE FROM sessions WHERE account_id = ?').run(accountId); } catch (e) {}
    try { db.prepare('DELETE FROM tickets WHERE account_id = ?').run(accountId); } catch (e) {}
    try { db.prepare('DELETE FROM password_resets WHERE account_id = ?').run(accountId); } catch (e) {}
    try { db.prepare('DELETE FROM player_moderation WHERE account_id = ?').run(accountId); } catch (e) {}
    try { db.prepare('DELETE FROM accounts WHERE id = ?').run(accountId); } catch (e) {}
    return 'ok';
  }
  const live = players.has(accountId);
  let p = players.get(accountId);
  if (!p) {
    const acc = db.prepare('SELECT * FROM accounts WHERE id = ?').get(accountId);
    if (!acc) return 'no_account';
    p = loadPlayer(acc);
  }
  const goldBefore = p.gold | 0;
  let result = 'ok';
  let what = null;
  let lookChanged = false;
  let levelsChanged = false;
  let creditsChanged = false;
  let note = '';
  try {
    if (op === 'gold' || op === 'credits') {
      const amount = Math.max(0, Math.trunc(Number(d.amount) || 0));
      p[op] = d.mode === 'set' ? amount : Math.max(0, (p[op] | 0) + amount);
      if (op === 'credits') creditsChanged = true;
      what = 'stats';
      note = op === 'gold' ? 'קיבלת ' + amount + ' מטבעות זהב' : 'קיבלת ' + amount + ' קרדיטים';
    } else if (op === 'xp') {
      const amount = Math.max(0, Math.trunc(Number(d.amount) || 0));
      if (d.mode === 'set') { p.xp = amount; normalizeXp(p); } else addXp(p, amount);
      what = 'stats';
    } else if (op === 'level') {
      p.level = Math.max(1, Math.min(200, Math.trunc(Number(d.level) || 1)));
      p.xp = 0;
      what = 'stats';
      note = 'הרמה שלך עודכנה ל-' + p.level;
    } else if (op === 'give-item') {
      const itemId = Number(d.itemId) > 0 ? Number(d.itemId)
        : (d.type && d.ordinal ? Number((ITEMS_BY_TYPE_ORD.get(Number(d.type) + ':' + Number(d.ordinal)) || {}).id || 0) : 0);
      const meta = itemId ? itemMeta(itemId) : null;
      if (!meta) result = 'item_not_found';
      else if (p.bag.length >= MAX_BAG) result = 'inventory_full';
      else if (ecoCoinAmount(meta) > 0) {
        // חבילת אקו-קויינז — נוספת ליתרת הקרדיטים, לא לתיק
        p.credits = (p.credits | 0) + ecoCoinAmount(meta);
        creditsChanged = true;
        what = 'stats';
        note = 'קיבלת אקו-קויינז: ' + ecoCoinAmount(meta);
      }
      else if (!giveItemToBag(p, itemId)) result = 'give_failed';
      else { what = 'inventory'; note = 'קיבלת פריט: ' + (meta.name || itemId); }
    } else if (op === 'remove-item') {
      const slotId = Number(d.slotId);
      const wasWorn = (p.worn || []).some((s) => Number(s) === slotId);
      if (!removeFromBag(p, slotId)) result = 'no_slot';
      else {
        p.worn = (p.worn || []).filter((s) => Number(s) !== slotId);
        if (wasWorn) { rebuildOutfitFromWorn(p); lookChanged = true; }
        what = 'inventory';
      }
    } else if (op === 'equip') {
      const slotId = Number(d.slotId);
      if (!bagSlot(p, slotId)) result = 'no_slot';
      else {
        const worn = new Set((p.worn || []).map(Number));
        if (worn.has(slotId)) worn.delete(slotId); else worn.add(slotId);
        p.worn = [...worn];
        rebuildOutfitFromWorn(p);
        lookChanged = true;
        what = 'inventory';
      }
    } else if (op === 'ranger') {
      const prevRanger = p.rangerLevel | 0;
      p.rangerLevel = Math.max(0, Math.min(50, Math.trunc(Number(d.level) || 0)));
      if (p.rangerLevel > 0) grantRangerHalo(p);
      levelsChanged = true;
      note = p.rangerLevel > 0 ? 'דרגת הסייר שלך עודכנה ל-' + p.rangerLevel : 'הוסרה דרגת הסייר';
    } else if (op === 'mod') {
      p.mod = d.on ? 1 : 0;
      levelsChanged = true;
      note = p.mod ? 'קיבלת הרשאות צוות' : 'הרשאות הצוות הוסרו';
    } else if (op === 'pioneer') {
      const amount = Math.max(0, Math.trunc(Number(d.amount) || 0));
      p.pioneer = d.mode === 'set' ? amount : Math.max(0, (p.pioneer | 0) + amount);
      what = 'stats';
      note = 'נקודות חלוץ: ' + p.pioneer;
    } else if (op === 'seniority') {
      const amount = Math.max(0, Math.trunc(Number(d.amount) || 0));
      const cur = Math.max(0, Math.trunc(Number(p.seniorityDays) || 0));
      p.seniorityDays = Math.min(100000, d.mode === 'set' ? amount : cur + amount);
      const _today = israelToday();
      if (p.account) { p.account.seniority_days = p.seniorityDays; p.account.seniority_last = _today; }
      try { db.prepare('UPDATE accounts SET seniority_days = ?, seniority_last = ? WHERE id = ?').run(p.seniorityDays, _today, accountId); } catch (e) {}
      const _si = seniorityInfo(p.seniorityDays);
      what = 'stats';
      note = 'הדור שלך עודכן לדור ' + _si.gen + ' (' + _si.days + ' ימי ותק)';
    } else if (op === 'leadership') {
      const amount = Math.max(0, Math.trunc(Number(d.amount) || 0));
      p.leadership = d.mode === 'set' ? amount : Math.max(0, (p.leadership | 0) + amount);
      what = 'stats';
      note = 'נקודות מנהיגות: ' + p.leadership;
    } else if (op === 'warn') {
      ensureModeration(accountId);
      const mr = moderationOf(accountId) || { warns: 0, warn_log: '[]' };
      let wlog = []; try { wlog = JSON.parse(mr.warn_log || '[]'); } catch (e) {}
      const reason = String(d.reason || '').slice(0, 200);
      wlog.push({ at: now(), by: String(d.by || ''), reason });
      db.prepare('UPDATE player_moderation SET warns = ?, warn_log = ?, updated_at = ? WHERE account_id = ?').run((mr.warns | 0) + 1, JSON.stringify(wlog.slice(-100)), now(), accountId);
      what = 'stats';
      note = 'קיבלת אזהרה' + (reason ? ': ' + reason : '');
    } else if (op === 'clear-warns') {
      ensureModeration(accountId);
      db.prepare("UPDATE player_moderation SET warns = 0, warn_log = '[]', updated_at = ? WHERE account_id = ?").run(now(), accountId);
      what = 'stats';
    } else if (op === 'ban') {
      ensureModeration(accountId);
      const until = Number(d.until) === -1 ? -1 : Math.max(0, Math.trunc(Number(d.until) || 0));
      db.prepare('UPDATE player_moderation SET banned_until = ?, ban_reason = ?, banned_by = ?, banned_at = ?, updated_at = ? WHERE account_id = ?').run(until, String(d.reason || '').slice(0, 200), String(d.by || ''), now(), now(), accountId);
      kickLivePlayer(p, 'KICKED');
      what = 'stats';
      note = '';
    } else if (op === 'unban') {
      ensureModeration(accountId);
      db.prepare("UPDATE player_moderation SET banned_until = 0, ban_reason = '', banned_by = '', banned_at = 0, updated_at = ? WHERE account_id = ?").run(now(), accountId);
      what = 'stats';
      note = '';
    } else if (op === 'kick') {
      kickLivePlayer(p, 'KICKED');
      what = null;
      note = '';
    } else if (op === 'mute') {
      ensureModeration(accountId);
      const mu = Math.max(0, Math.trunc(Number(d.until) || 0));
      db.prepare('UPDATE player_moderation SET muted_until = ?, updated_at = ? WHERE account_id = ?').run(mu, now(), accountId);
      what = 'stats';
      note = mu > now() ? 'הצ׳אט שלך הושתק עד ' + new Date(mu * 1000).toLocaleString('he-IL') : 'ההשתקה הוסרה';
    } else if (op === 'pioneer-days') {
      p.pioneerDays = Math.max(0, Math.min(3650, Math.trunc(Number(d.days) || 0)));
      ecoState(p).pioneerClockAt=Date.now();p.badge.premium=p.pioneerDays>0;
      what = 'stats';
      note = 'ימי חלוץ: ' + p.pioneerDays;
    } else if (op === 'premium') {
      // גישת פרמיום — נגזרת מימי החלוץ (pioneerDays) כמו בייצור
      const on = d.on === undefined ? true : !!d.on;
      p.pioneerDays = on ? Math.max(30, p.pioneerDays | 0) : 0;
      ecoState(p).pioneerClockAt=Date.now();
      p.badge.premium = on;
      what = 'stats';
      note = on ? 'ניתנה גישת פרמיום' : 'הוסרה גישת הפרמיום';
    } else if (op === 'qa-setup') {
      const key = String(d.scenario || d.username || '').trim().toLowerCase();
      const sc = QA_SCENARIOS[key];
      if (!sc) result = 'no_scenario';
      else {
        applyQaScenario(p, sc);
        what = 'stats';
        note = 'תרחיש הבדיקה הוחל: ' + (sc.label || key);
      }
    } else if (op === 'code-create') {
      // ADMIN-CODES(2026-12-21): יצירת קוד מתנה אישי מפאנל הניהול — אותו מנוע
      // בדיוק כמו כלי המפעיל והוולקאם: issueCode + sendCodeMail + רישום ב־code-sends.log.
      // אין קוד משותף ואין מחרוזת שהמנהל מקליד: כל קוד נוצר טרי לשחקן הזה בלבד.
      ensureCodesTable();
      const tplId = String(d.template || '');
      const fmt = d.format === 'card12' ? 'card12' : 'panel11';
      const acc2 = db.prepare('SELECT id, username, email FROM accounts WHERE id = ?').get(accountId);
      if (!codeTemplate(tplId)) result = 'no_template';
      else if (!acc2 || !acc2.email) result = 'no_email';
      else {
        const issued = issueCode(accountId, tplId, fmt, 'admin');
        if (!issued) result = 'issue_failed';
        else {
          sendCodeMail(acc2, issued.code, issued.template, fmt);
          try { appendFileSync(path.join(DATA, 'code-sends.log'), new Date().toISOString() + ' user=' + acc2.username + ' template=' + tplId + ' format=' + fmt + ' code=' + issued.code + ' sent (admin panel by ' + String(d.by || '') + ')\n'); } catch (e) {}
        }
      }
    } else if (op === 'code-revoke') {
      // ADMIN-CODES(2026-12-21): ביטול קוד שטרם מומש — אטומי, רק אם עדיין פתוח
      ensureCodesTable();
      const cid = Math.trunc(Number(d.codeId) || 0);
      const info = db.prepare('UPDATE issued_codes SET revoked_at = ? WHERE id = ? AND account_id = ? AND redeemed_at IS NULL AND revoked_at IS NULL').run(now(), cid, accountId);
      result = Number(info.changes) > 0 ? 'ok' : 'not_revocable';
    } else if (op === 'progress') {
      what = 'stats';
      note = progressText(p);
    } else result = 'unknown_op';
  } catch (e) {
    result = 'error';
    console.error('admin op failed', op, e && e.message);
  }
  if (result === 'ok') {
    p.dirty = true;
    persist(p);
    if (lookChanged) adminPushLook(p);
    if (levelsChanged) {
      p.badge.ranger = p.rangerLevel | 0; p.badge.mod = !!p.mod;
      adminPush(p, { t: 'ev.mod.levels', d: { rangerLevel: p.rangerLevel | 0, mod: !!p.mod, invisible: false } });
      // שאר השחקנים בחדר צריכים לראות את הכוכב/הבלון החדש
      if (p.roomId) broadcastVisible(p.roomId, p, { t: 'ev.player.joined', d: playerView(p) });
    }
    if (what) adminPush(p, { t: 'ev.mod.refresh', d: { what, goldDelta: (p.gold | 0) - goldBefore } });
    if (creditsChanged) {
      // הלקוח מרענן את יתרת האקו-קוינז כשהוא מקבל את האירוע הזה (קורא מחדש eco.credits.state)
      p.creditsVersion = (Number(p.creditsVersion) || 0) + 1;
      adminPush(p, { t: 'ev.eco.credits.version', d: { version: p.creditsVersion } });
    }
    if (note) adminPush(p, { t: 'ev.mod.message', d: { text: note } });
  }
  // שחקן שלא היה בזיכרון — לא משאירים אותו טעון אחרי הפעולה
  if (!live) players.delete(accountId);
  return result;
}

setInterval(() => {
  try {
    adminBeatStmt.run(now());
    for (const row of adminOpsStmt.all()) {
      let res = 'error';
      try { res = applyAdminOp(row); } catch (e) { console.error('admin bridge', e && e.message); }
      adminDoneStmt.run(now(), res, row.id);
    }
  } catch (e) { /* טבלת הניהול עדיין לא זמינה */ }
}, 700).unref();

// ---- minimal RFC 6455 server
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
class Ws {
  constructor(socket) {
    this.socket = socket;
    this.buf = Buffer.alloc(0);
    this.frag = null;
    this.fragOp = 0;
    this.open = true;
    this.onmessage = null;
    this.onclose = null;
    socket.on('data', (chunk) => this._data(chunk));
    socket.on('close', () => this._closed());
    socket.on('error', () => this._closed());
  }
  _data(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    for (;;) {
      const f = this._parse();
      if (!f) break;
      this._frame(f);
      if (!this.open) break;
    }
  }
  _parse() {
    const b = this.buf;
    if (b.length < 2) return null;
    const fin = (b[0] & 0x80) !== 0;
    const op = b[0] & 0x0f;
    const masked = (b[1] & 0x80) !== 0;
    let len = b[1] & 0x7f;
    let off = 2;
    if (len === 126) { if (b.length < 4) return null; len = b.readUInt16BE(2); off = 4; }
    else if (len === 127) {
      if (b.length < 10) return null;
      if (b.readUInt32BE(2) !== 0) { this.close(1009, 'too big'); return null; }
      len = b.readUInt32BE(6); off = 10;
    }
    if (len > 1048576) { this.close(1009, 'too big'); return null; }
    const need = off + (masked ? 4 : 0) + len;
    if (b.length < need) return null;
    let payload;
    if (masked) {
      const mask = b.subarray(off, off + 4);
      payload = Buffer.from(b.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
    } else {
      payload = Buffer.from(b.subarray(off, off + len));
    }
    this.buf = b.subarray(need);
    return { fin, op, payload };
  }
  _frame(f) {
    if (f.op === 0x8) { this.close(1000, ''); return; }
    if (f.op === 0x9) { this._write(0xA, f.payload); return; }
    if (f.op === 0xA) return;
    if (f.op === 0x0) {
      if (!this.frag) return;
      this.frag = Buffer.concat([this.frag, f.payload]);
    } else if (f.op === 0x1 || f.op === 0x2) {
      this.frag = f.payload;
      this.fragOp = f.op;
    } else {
      return;
    }
    if (f.fin) {
      const data = this.frag;
      const op = this.fragOp;
      this.frag = null;
      if (op === 0x1 && this.onmessage) this.onmessage(data.toString('utf8'));
    }
  }
  _write(op, payload) {
    const len = payload.length;
    let head;
    if (len < 126) { head = Buffer.alloc(2); head[1] = len; }
    else if (len < 65536) { head = Buffer.alloc(4); head[1] = 126; head.writeUInt16BE(len, 2); }
    else { head = Buffer.alloc(10); head[1] = 127; head.writeUInt32BE(0, 2); head.writeUInt32BE(len, 6); }
    head[0] = 0x80 | op;
    try { this.socket.write(Buffer.concat([head, payload])); } catch (e) {}
  }
  send(text) { if (this.open) this._write(0x1, Buffer.from(text, 'utf8')); }
  close(code, reason) {
    if (!this.open) return;
    this.open = false;
    const r = Buffer.from(reason || '', 'utf8');
    const p = Buffer.alloc(2 + r.length);
    p.writeUInt16BE(code || 1000, 0);
    r.copy(p, 2);
    this._write(0x8, p);
    try { this.socket.end(); } catch (e) {}
    if (this.onclose) this.onclose();
  }
  _closed() {
    if (!this.open) return;
    this.open = false;
    if (this.onclose) this.onclose();
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    const m = req.method;
    const ip = clientIp(req);

    if (m === 'GET' && p === '/nx/auth/turnstile') return json(res, 200, { siteKey: null });
    if (m === 'GET' && p === '/nx/auth/access') return json(res, 200, { closed: false });

    // אסימון "bake" - אותו חוזה כמו בייצור: הלקוח מבקש טוקן ואז יוצר session
    // עבור תיקיית התוכן. באתר שלנו התוכן מוגש סטטית, ולכן הטוקן רק מאשר גישה.
    if (m === 'POST' && p === '/nx/auth/bake-token') {
      const exp = Math.floor(Date.now() / 1000) + 600;
      const token = 'v1.k-next-beta.' + exp + '.' + randomBytes(24).toString('base64url');
      return json(res, 200, { ok: true, token: token, exp: exp });
    }

    // יצירת session לתיקיית התוכן (הלקוח מצפה ל-204)
    if (m === 'POST' && p === '/session') {
      const token = String(req.headers['x-eko-bake-token'] || '');
      if (!token) return json(res, 401, { ok: false, code: 'BAKE_TOKEN_REQUIRED' });
      const cookie = 'eko_bake=' + randomBytes(12).toString('hex') + '; Path=/; SameSite=Lax; Max-Age=600';
      return send(res, 204, Buffer.alloc(0), 'text/plain', { 'Set-Cookie': cookie });
    }

    if (m === 'GET' && p === '/nx/auth/content/quest-artwork') {
      const asset = url.searchParams.get('asset');
      if (asset) {
        const safe = String(asset).replace(/[^A-Za-z0-9_.-]/g, '_');
        const f = path.join(DATA, 'quest-assets', safe);
        if (existsSync(f)) return send(res, 200, readFileSync(f), 'image/png');
        return json(res, 404, { ok: false, code: 'NOT_FOUND' });
      }
      const q = String(url.searchParams.get('quest') || '');
      const xml = QUEST_ARTWORK[q] || '<artwork />';
      return send(res, 200, Buffer.from(xml, 'utf8'), 'application/xml; charset=utf-8');
    }

    if (m === 'GET' && (p.startsWith('/nx/i18n/') || p.startsWith('/ekoloko-i18n/'))) {
      const name = decodeURIComponent(p.slice(p.startsWith('/nx/i18n/') ? '/nx/i18n/'.length : '/ekoloko-i18n/'.length));
      if (!/^list[A-Za-z0-9_]+_[a-z]{2,3}\.action$/.test(name)) return json(res, 404, { ok: false, code: 'NOT_FOUND' });
      const file = path.join(I18N_DIR, name);
      if (!existsSync(file)) return json(res, 404, { ok: false, code: 'NOT_FOUND' });
      return send(res, 200, readFileSync(file), 'application/json; charset=utf-8');
    }

    if (m === 'GET' && p === '/nx/auth/register/captcha') {
      const challenge = url.searchParams.get('challenge') || '';
      if (!/^[0-9a-f]{48}$/.test(challenge)) return send(res, 400, drawCaptcha('00000'), 'image/png');
      const code = String(Math.floor(Math.random() * 100000)).padStart(5, '0');
      db.prepare('DELETE FROM captchas WHERE expires_at < ?').run(now());
      db.prepare('INSERT OR REPLACE INTO captchas (challenge, code, expires_at) VALUES (?, ?, ?)').run(challenge, code, now() + 600);
      return send(res, 200, drawCaptcha(code), 'image/png');
    }

    if (m === 'GET' && p === '/nx/auth/register/username') {
      const u = (url.searchParams.get('username') || '').trim();
      const taken = db.prepare('SELECT 1 FROM accounts WHERE username = ?').get(u);
      return json(res, 200, [taken ? 'username_exist' : 'username_available']);
    }

    if (m === 'GET' && p === '/nx/auth/register/items') {
      const g = url.searchParams.get('gender') === '2' ? 2 : 1;
      return json(res, 200, ITEMS[g]);
    }

    if (m === 'POST' && p === '/nx/auth/register') {
      if (limited('reg:' + ip, 30, 600)) return json(res, 429, ['registration_ip_limit']);
      let d;
      try { d = JSON.parse(await readBody(req)); } catch (e) { return json(res, 200, ['unknown_error']); }
      const challenge = String(d.captchaChallenge || '');
      const cap = db.prepare('SELECT code FROM captchas WHERE challenge = ? AND expires_at > ?').get(challenge, now());
      db.prepare('DELETE FROM captchas WHERE challenge = ?').run(challenge);
      if (!cap || String(d.captcha || '').trim() !== cap.code) return json(res, 200, ['incorrect_authentication']);
      const username = String(d.name || '').trim();
      const password = String(d.password || '');
      const email = String(d.email || '').trim();
      const parentEmail = String(d.parentEmail || '').trim();
      if (!/^[A-Za-z0-9_.-]{3,32}$/.test(username)) return json(res, 200, ['bad_user_pass']);
      const existingAcc = db.prepare('SELECT id, activated FROM accounts WHERE username = ?').get(username);
      if (existingAcc) {
        // EMAIL-VERIFY(2026-12-21): a pending account whose verification window has
        // fully expired (no live token left) is replaced by the fresh registration,
        // so an address that never verifies cannot squat the username forever.
        const liveTok = Number(existingAcc.activated) ? null : db.prepare('SELECT 1 FROM email_verifications WHERE account_id = ? AND expires_at > ?').get(existingAcc.id, now());
        if (Number(existingAcc.activated) || liveTok) return json(res, 200, ['username_exists']);
        db.prepare('DELETE FROM sessions WHERE account_id = ?').run(existingAcc.id);
        db.prepare('DELETE FROM password_resets WHERE account_id = ?').run(existingAcc.id);
        db.prepare('DELETE FROM email_verifications WHERE account_id = ?').run(existingAcc.id);
        db.prepare('DELETE FROM players WHERE account_id = ?').run(existingAcc.id);
        db.prepare('DELETE FROM accounts WHERE id = ?').run(existingAcc.id);
      }
      if (password.length < 6 || password.length > 128) return json(res, 200, ['bad_user_pass']);
      if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return json(res, 200, ['password_non_alphanumeric']);
      if (password.toLowerCase().indexOf(username.toLowerCase()) !== -1) return json(res, 200, ['password_contains_username']);
      if (!email) return json(res, 200, ['no_email']);
      if (!EMAIL_RE.test(email) || email.length > 254) return json(res, 200, ['not_allowed_mail']);
      if (parentEmail && !EMAIL_RE.test(parentEmail)) return json(res, 200, ['not_allowed_mail']);
      // private server: the same e-mail may be used by several accounts (e.g. siblings sharing a parent address)
      const salt = randomBytes(16).toString('hex');
      const hash = scryptSync(password, salt, 64).toString('hex');
      db.prepare(
        'INSERT INTO accounts (username, email, parent_email, password_hash, salt, gender, skin_tone, hair, shirt, pants, shoes, newsletter, activated, created_at)' +
        ' VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)'
      ).run(username, email, parentEmail, hash, salt, num(d.gender) || 1, num(d.skinTone) || 1, num(d.hair), num(d.shirt), num(d.pants), num(d.shoes), d.newsletter ? 1 : 0, new Date().toISOString());
      console.log('registered ' + username + ' from ' + ip);
      // חלוץ התחלה אוטומטי: זהב, קרדיטים, ארנק מלא, חיית מחמד, בית ומשימה פעילה
      try {
        const accRow = db.prepare('SELECT * FROM accounts WHERE username = ?').get(username);
        const np = loadPlayer(accRow);
        applyStarterKit(np, accRow);
        np.tutorialDone = false;
        np.tutorialStep = 0;
        persist(np);
      } catch (e) { console.error('starter kit failed', e && e.message); }
      try { const vacc2 = db.prepare('SELECT id, username, email FROM accounts WHERE username = ?').get(username); if (vacc2) sendVerificationMail(vacc2); } catch (e) { console.error('verification mail FAILED for ' + username + ': ' + (e && e.message)); } // EMAIL-VERIFY(2026-12-21)
      // a new account must not inherit the previous account's session
      const oldTok = cookies(req)[COOKIE];
      if (oldTok) db.prepare('DELETE FROM sessions WHERE token = ?').run(oldTok);
      return json(res, 200, ['completed_ok'], { 'Set-Cookie': COOKIE + '=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' });
    }

    if (m === 'POST' && p === '/nx/auth/login') {
      let d;
      try { d = JSON.parse(await readBody(req)); } catch (e) { d = {}; }
      const username = String(d.username || '').trim();
      // All login requests share the same authentication throttle.
      if (limited('login:' + ip, 20, 600)) return json(res, 429, { ok: false, code: 'RATE_LIMITED' });
      const acc = db.prepare('SELECT * FROM accounts WHERE username = ?').get(username);
      let ok = false;
      if (acc) {
        const h = scryptSync(String(d.password || ''), acc.salt, 64);
        const e = Buffer.from(acc.password_hash, 'hex');
        ok = h.length === e.length && timingSafeEqual(h, e);
      }
      if (!ok) return json(res, 401, { ok: false, code: 'INVALID_CREDENTIALS' });
      if (isBannedAccount(acc.id)) return json(res, 403, { ok: false, code: 'ACCOUNT_BANNED' });
      if (!Number(acc.activated)) return json(res, 403, { ok: false, code: 'ACCOUNT_NOT_ACTIVATED' }); // EMAIL-VERIFY(2026-12-21): pending accounts cannot enter until the email link is clicked
      const token = randomBytes(32).toString('hex');
      const remember = d.remember ? 1 : 0;
      db.prepare('INSERT INTO sessions (token, account_id, created_at, expires_at, remember) VALUES (?, ?, ?, ?, ?)').run(token, acc.id, now(), now() + SESSION_TTL, remember);
      const secure = String(req.headers['x-forwarded-proto'] || '') === 'https' ? '; Secure' : '';
      // the client's login schema is strict: no extra keys (remember belongs to /nx/auth/session)
      return json(res, 200, { ok: true, playerId: acc.id, username: acc.username }, { 'Set-Cookie': COOKIE + '=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + SESSION_TTL + secure });
    }

    if (m === 'POST' && p === '/nx/auth/logout') {
      const tok = cookies(req)[COOKIE];
      if (tok) db.prepare('DELETE FROM sessions WHERE token = ?').run(tok);
      return json(res, 200, { ok: true }, { 'Set-Cookie': COOKIE + '=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' });
    }
    // שחזור סשן: הלקוח קורא את /nx/auth/me ו-/nx/auth/session בעליית העמוד
    const sessionAccount = () => {
      const tok = cookies(req)[COOKIE];
      if (!tok) return null;
      const row = db.prepare('SELECT a.*, s.remember AS sremember, s.expires_at AS sexpires FROM accounts a JOIN sessions s ON s.account_id = a.id WHERE s.token = ?').get(tok);
      if (!row) return null;
      if (Number(row.sexpires) && Number(row.sexpires) < now()) return null;
      return row;
    };

    if ((m === 'GET' && p === '/nx/pioneer/store') || (m === 'POST' && p === '/nx/pioneer/buy')) {
      const acc=sessionAccount();
      const noStore={'Cache-Control':'no-store'};
      if (!acc) return json(res,401,{error:'LOGIN_REQUIRED'},noStore);
      if (!Number(acc.activated) || isBannedAccount(acc.id)) return json(res,403,{error:'ACCOUNT_UNAVAILABLE'},noStore);
      const row=db.prepare('SELECT credits,pioneer_days,eco FROM players WHERE account_id=?').get(acc.id);
      if (!row) return json(res,409,{error:'ENTER_GAME_FIRST'},noStore);
      if (m === 'GET') {
        const active=players.get(acc.id);
        return json(res,200,{username:acc.username,credits:active?active.credits:row.credits,premiumDaysLeft:currentPioneerDays(active||{pioneerDays:row.pioneer_days,eco:JSON.parse(row.eco||'{}')}),plans:pioneerPlans().map(x=>({id:x.id,name:x.name,price:x.price,premiumDays:x.premiumDays,gold:x.gold,pioneer:x.pioneer,itemId:x.item?.itemId||null}))},noStore);
      }
      if (!['https://ekolokoil.com','https://www.ekolokoil.com'].includes(req.headers.origin) || !/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')) return json(res,403,{error:'FORBIDDEN'},noStore);
      let d; try {d=JSON.parse(await readBody(req));} catch {return json(res,400,{error:'INVALID_REQUEST'},noStore);}
      if (!d || !Number.isSafeInteger(d.productId) || !Number.isSafeInteger(d.expectedPrice) || typeof d.requestId!=='string' || !/^[a-zA-Z0-9-]{16,64}$/.test(d.requestId)) return json(res,400,{error:'INVALID_REQUEST'},noStore);
      if(drainActive()) return json(res,503,{error:'DRAINING'},noStore);
      // Recheck after awaiting body, including session expiration and account.
      const recheck=sessionAccount();
      if (!recheck || recheck.id!==acc.id || !Number(recheck.activated) || isBannedAccount(acc.id)) return json(res,401,{error:'LOGIN_REQUIRED'},noStore);
      const player=loadPlayer(recheck);
      const result=pioneerBuy(player,d.productId,'web:'+d.requestId,d.expectedPrice);
      if(result.error) return json(res,result.error==='SERVER_ERROR'?500:409,result,noStore);
      if(!result.replayed) {
        try {adminPush(player,{t:'ev.mod.refresh',d:{what:'stats',goldDelta:result.grant.gold}});} catch {}
        try {adminPush(player,{t:'ev.mod.refresh',d:{what:'bag'}});} catch {}
      }
      return json(res,200,result,noStore);
    }
    if (m === 'GET' && p === '/nx/auth/me') {
      const acc = sessionAccount();
      if (!acc) return json(res, 401, { ok: false });
      return json(res, 200, { ok: true, playerId: acc.id, username: acc.username });
    }

    if (m === 'POST' && p === '/nx/auth/session') {
      const acc = sessionAccount();
      if (!acc) return json(res, 401, { ok: false });
      return json(res, 200, { ok: true, playerId: acc.id, username: acc.username, remember: !!Number(acc.sremember) });
    }

    if (m === 'GET' && p === '/nx/auth/account') {
      const acc = sessionAccount();
      if (!acc) return json(res, 401, { ok: false });
      let pdays = 0;
      try { const pr = db.prepare('SELECT pioneer_days,eco FROM players WHERE account_id = ?').get(acc.id); pdays = currentPioneerDays(players.get(acc.id)||{pioneerDays:pr?.pioneer_days||0,eco:JSON.parse(pr?.eco||'{}')}); } catch (e) {}
      return json(res, 200, { email: acc.email, parentEmail: acc.parent_email || '', premium: pdays > 0, premiumDaysLeft: pdays, activated: !!Number(acc.activated) });
    }

    if (m === 'POST' && p === '/nx/auth/ticket') {
      const acc = sessionAccount(req);
      if (!acc) return json(res, 401, { ok: false, code: 'NOT_LOGGED_IN' });
      if (isBannedAccount(acc.id)) return json(res, 403, { ok: false, code: 'ACCOUNT_BANNED' });
      if (!Number(acc.activated)) return json(res, 403, { ok: false, code: 'ACCOUNT_NOT_ACTIVATED' }); // EMAIL-GATE(2026-12-21): a session must never mint a game ticket for a pending account
      const token = randomBytes(32).toString('base64url');
      db.prepare('DELETE FROM tickets WHERE expires_at < ?').run(now());
      db.prepare('INSERT INTO tickets (token, account_id, expires_at) VALUES (?, ?, ?)').run(token, acc.id, now() + TICKET_TTL);
      return json(res, 200, { ok: true, ticket: token, expiresInSec: TICKET_TTL });
    }

    if (m === 'GET' && p === '/nx/auth/me') {
      const acc = sessionAccount(req);
      if (!acc) return json(res, 401, { ok: false, code: 'NOT_LOGGED_IN' });
      return json(res, 200, { ok: true, username: acc.username, playerId: acc.id });
    }

    if (m === 'POST' && p === '/nx/auth/session') {
      const acc = sessionAccount(req);
      if (!acc) return json(res, 401, { ok: false, code: 'NOT_LOGGED_IN' });
      return json(res, 200, { ok: true, playerId: acc.id, username: acc.username, remember: !!acc.remember });
    }

    if (m === 'GET' && p === '/nx/auth/account') {
      const acc = sessionAccount(req);
      if (!acc) return json(res, 401, { ok: false, code: 'NOT_LOGGED_IN' });
      return json(res, 200, { ok: true, username: acc.username, email: acc.email, parentEmail: acc.parent_email, premium: false, premiumDaysLeft: 0, activated: true });
    }

    // ---- שינוי סיסמה (מחובר)
    if (m === 'POST' && p === '/nx/auth/password/change') {
      const acc = sessionAccount(req);
      if (!acc) return json(res, 401, { ok: false, code: 'NOT_LOGGED_IN' });
      if (limited('pwchange:' + ip, 10, 600)) return json(res, 429, { ok: false, code: 'RATE_LIMITED', retryAfterMs: 600000 });
      let d; try { d = JSON.parse(await readBody(req)); } catch (e) { return json(res, 400, { ok: false, code: 'BAD_REQUEST' }); }
      const oldPw = String(d.oldPassword || ''), newPw = String(d.newPassword || '');
      const h0 = scryptSync(oldPw, acc.salt, 64); const e0 = Buffer.from(acc.password_hash, 'hex');
      if (h0.length !== e0.length || !timingSafeEqual(h0, e0)) return json(res, 400, { ok: false, code: 'INVALID_CREDENTIALS' });
      const polErr = passwordPolicyError(newPw, acc.username);
      if (polErr) return json(res, 400, { ok: false, code: 'PASSWORD_POLICY', policy: polErr });
      const salt = randomBytes(16).toString('hex');
      const hash = scryptSync(newPw, salt, 64).toString('hex');
      db.prepare('UPDATE accounts SET password_hash = ?, salt = ? WHERE id = ?').run(hash, salt, acc.id);
      return json(res, 200, { ok: true });
    }
    // ---- שינוי מייל (מחובר)
    if (m === 'POST' && p === '/nx/auth/email/change') {
      const acc = sessionAccount(req);
      if (!acc) return json(res, 401, { ok: false, code: 'NOT_LOGGED_IN' });
      if (limited('emailchange:' + ip, 10, 600)) return json(res, 429, { ok: false, code: 'RATE_LIMITED' });
      let d; try { d = JSON.parse(await readBody(req)); } catch (e) { return json(res, 400, ['bad_email']); }
      const hp = scryptSync(String(d.password || ''), acc.salt, 64); const ep = Buffer.from(acc.password_hash, 'hex');
      if (hp.length !== ep.length || !timingSafeEqual(hp, ep)) return json(res, 200, []);
      const email = String(d.email || '').trim(); const parentEmail = String(d.parentEmail || '').trim();
      if (!EMAIL_RE.test(email) || email.length > 254) return json(res, 200, ['bad_email']);
      if (parentEmail && !EMAIL_RE.test(parentEmail)) return json(res, 200, ['bad_email']);
      db.prepare('UPDATE accounts SET email = ?, parent_email = ? WHERE id = ?').run(email, parentEmail, acc.id);
      return json(res, 200, ['email_confirm_sent']);
    }
    // ---- EMAIL-VERIFY(2026-12-21): אימות מייל בהרשמה — טוקן חד־פעמי (hash בלבד), קישור במייל, 24 שעות
    function issueVerification(acc) {
      db.prepare('DELETE FROM email_verifications WHERE account_id = ?').run(acc.id);
      const token = randomBytes(32).toString('base64url');
      const hash = createHash('sha256').update(token).digest('hex');
      db.prepare('INSERT INTO email_verifications (token_hash, account_id, email, expires_at, created_at) VALUES (?, ?, ?, ?, ?)').run(hash, acc.id, acc.email, now() + VERIFY_TTL, now());
      return token;
    }
    function sendVerificationMail(acc) {
      try {
        const token = issueVerification(acc); // every send rotates: previous links die
        const link = 'https://ekolokoil.com/nx/auth/activate?token=' + token;
        const fill = (s) => s.split('{{שם_השחקן}}').join(acc.username).split('{{קישור_האימות}}').join(link);
        const text = fill(readFileSync(path.join(MAIL_TPL_DIR, 'verify-email.txt'), 'utf8'));
        const dir = path.join(DATA, 'mail-tmp');
        mkdirSync(dir, { recursive: true });
        const doSend = (html, heroPath) => {
          const base = path.join(dir, 'verify-' + acc.id + '-' + randomBytes(6).toString('hex'));
          writeFileSync(base + '.html', html);
          writeFileSync(base + '.txt', text);
          const margs = [path.join(ROOT, 'mailer.mjs'), '--to', acc.email, '--subject', 'אימות כתובת המייל באקולוקו', '--text-file', base + '.txt', '--html', base + '.html'];
          if (heroPath) margs.push('--inline', heroPath, '--cid', 'ekohero');
          execFile(process.execPath, margs, { timeout: 45000 }, (err) => {
            try { unlinkSync(base + '.html'); } catch (e) {}
            try { unlinkSync(base + '.txt'); } catch (e) {}
            if (heroPath) { try { unlinkSync(heroPath); } catch (e) {} }
            if (err) console.error('verification mail FAILED for ' + acc.username + ': ' + err.message);
            else console.log('verification mail sent for ' + acc.username + (heroPath ? ' (hero)' : ''));
          });
        };
        // HERO(2026-12-21): the window as one flat rendered image with the
        // player's name baked in; the button/link below stay live. Any
        // failure -> legacy sliced template.
        import('./mail-hero.mjs').then(async (mh) => {
          let heroPath = null;
          try {
            const p = path.join(dir, 'hero-' + acc.id + '-' + randomBytes(6).toString('hex') + '.jpg');
            if (await mh.renderHero('verify', { name: acc.username }, p)) heroPath = p;
          } catch (e) { heroPath = null; }
          if (heroPath) {
            try { doSend(mh.fillVerifyHeroHtml({ username: acc.username, link }), heroPath); return; } catch (e) {}
          }
          doSend(fill(readFileSync(path.join(MAIL_TPL_DIR, 'verify-email.html'), 'utf8')), null);
        }).catch(() => {
          try { doSend(fill(readFileSync(path.join(MAIL_TPL_DIR, 'verify-email.html'), 'utf8')), null); }
          catch (e) { console.error('verification mail FAILED for ' + acc.username + ': ' + (e && e.message)); }
        });
      } catch (e) { console.error('verification mail FAILED for ' + acc.username + ': ' + (e && e.message)); }
    }
    function verifyLanding(res, title, msg, extra) {
      let html = '<!DOCTYPE html><html lang="he" dir="rtl"><body><h1>{{TITLE}}</h1><p>{{MESSAGE}}</p>{{EXTRA}}</body></html>';
      try { html = readFileSync(path.join(MAIL_TPL_DIR, 'verify-landing.html'), 'utf8'); } catch (e) {}
      html = html.split('{{TITLE}}').join(title).split('{{MESSAGE}}').join(msg).split('{{EXTRA}}').join(extra || '');
      return send(res, 200, Buffer.from(html, 'utf8'), 'text/html; charset=utf-8');
    }
    // ---- שליחת מייל הפעלה מחדש
    if (m === 'POST' && p === '/nx/auth/activation/resend') {
      if (limited('resend:' + ip, 10, 600)) return json(res, 429, { ok: false, code: 'RATE_LIMITED', retryAfterMs: 60000 });
      let d; try { d = JSON.parse(await readBody(req)); } catch (e) { return json(res, 400, { ok: false, code: 'BAD_REQUEST' }); }
      const email = String(d.email || '').trim();
      if (!EMAIL_RE.test(email) || email.length > 254) return json(res, 400, { ok: false, code: 'BAD_REQUEST' });
      // EMAIL-VERIFY(2026-12-21): was a stub that sent nothing. Now: find the newest
      // pending account for this address (own email first, then parent email) and
      // really send. Always {ok:true} — never leak whether the address is registered.
      const vacc = db.prepare('SELECT id, username, email FROM accounts WHERE activated = 0 AND email = ? ORDER BY id DESC').get(email)
        || db.prepare('SELECT id, username, email FROM accounts WHERE activated = 0 AND parent_email = ? ORDER BY id DESC').get(email);
      if (vacc) {
        if (limited('resendacct:' + vacc.id, 5, 600)) return json(res, 429, { ok: false, code: 'RATE_LIMITED', retryAfterMs: 60000 });
        sendVerificationMail(vacc);
      }
      return json(res, 200, { ok: true });
    }
    // ---- EMAIL-VERIFY(2026-12-21): קישור האימות מהמייל נוחת כאן
    if (m === 'GET' && p === '/nx/auth/activate') {
      const token = String(url.searchParams.get('token') || '').trim();
      const hash = token ? createHash('sha256').update(token).digest('hex') : '';
      const row = hash ? db.prepare('SELECT * FROM email_verifications WHERE token_hash = ?').get(hash) : null;
      if (!row) return verifyLanding(res, 'הקישור לא תקף', 'קישור האימות הזה כבר שומש או שאינו קיים. אפשר לבקש קישור חדש כאן:', RESEND_FORM);
      if (Number(row.expires_at) <= now()) {
        db.prepare('DELETE FROM email_verifications WHERE token_hash = ?').run(hash);
        return verifyLanding(res, 'הקישור פג תוקף', 'עברו יותר מ־24 שעות מאז שנשלח המייל. אפשר לבקש קישור חדש כאן:', RESEND_FORM);
      }
      db.prepare('UPDATE accounts SET activated = 1 WHERE id = ?').run(row.account_id);
      db.prepare('DELETE FROM email_verifications WHERE account_id = ?').run(row.account_id);
      console.log('email verified for account ' + row.account_id);
      // EKOCODE(2026-12-21): קוד ברוכים הבאים אישי נשלח במייל פעם אחת בדיוק.
      // ההוק רץ רק בתוך נתיב ההפעלה המוצלחת: הטוקן נצרך ושורת האימות נמחקה,
      // כך שלחיצה חוזרת על קישור ישן לעולם לא תגיע לכאן שוב; בנוסף יש בדיקת
      // source='welcome' כפולה מול issued_codes.
      try {
        ensureCodesTable();
        const wacc = db.prepare('SELECT id, username, email FROM accounts WHERE id = ?').get(row.account_id);
        const already = db.prepare("SELECT 1 FROM issued_codes WHERE account_id = ? AND source = 'welcome'").get(row.account_id);
        if (wacc && !already) { const issued = issueCode(wacc.id, 'welcome', 'panel11', 'welcome'); if (issued) sendCodeMail(wacc, issued.code, issued.template, 'panel11'); }
      } catch (e) { console.error('welcome code FAILED for account ' + row.account_id + ': ' + (e && e.message)); }
      return verifyLanding(res, 'החשבון אומת!', 'כתובת המייל אושרה והחשבון פעיל. אפשר להיכנס למשחק ולהתחיל לשחק.', ENTER_GAME_BTN);
    }
    // ---- שכחתי סיסמה / איפוס סיסמה
    if (m === 'POST' && p === '/nx/auth/password/forgot') {
      if (limited('forgot:' + ip, 10, 600)) return json(res, 429, { ok: false, code: 'RATE_LIMITED', retryAfterMs: 60000 });
      let d; try { d = JSON.parse(await readBody(req)); } catch (e) { return json(res, 400, { ok: false, code: 'BAD_REQUEST' }); }
      const resetToken = String(d.resetToken || '').trim();
      if (resetToken) {
        const row = db.prepare('SELECT * FROM password_resets WHERE token = ? AND expires_at > ?').get(resetToken, now());
        if (!row) return json(res, 200, { ok: false, code: 'RESET_TOKEN_INVALID' });
        db.prepare('UPDATE password_resets SET expires_at = ? WHERE token = ?').run(now() + 900, resetToken);
        return json(res, 200, { ok: true, resetCode: resetToken }); // INGAME-RESET(2026-12-21): the code is shown in the game, no email
      }
      const username = String(d.username || '').trim();
      if (!username) return json(res, 400, { ok: false, code: 'BAD_REQUEST' });
      const acc = db.prepare('SELECT id FROM accounts WHERE username = ?').get(username);
      if (acc) {
        if (limited('forgotacct:' + acc.id, 5, 600)) return json(res, 429, { ok: false, code: 'RATE_LIMITED', retryAfterMs: 60000 }); // INGAME-RESET(2026-12-21): per-account limit, on top of the per-IP one
        db.prepare('DELETE FROM password_resets WHERE account_id = ?').run(acc.id);
        const token = randomBytes(32).toString('base64url');
        db.prepare('INSERT INTO password_resets (token, account_id, expires_at) VALUES (?, ?, ?)').run(token, acc.id, now() + 900);
        console.log('password reset issued for ' + username); // FIX(2026-12-20 alan fixround1, item30): never log the token itself
        return json(res, 200, { ok: true, resetCode: token }); // INGAME-RESET(2026-12-21): code returned to the client and shown in-game; 15-min expiry, single-use, a new request invalidates the previous code
      }
      return json(res, 200, { ok: true });
    }
    if (m === 'POST' && p === '/nx/auth/password/reset/check') {
      let d; try { d = JSON.parse(await readBody(req)); } catch (e) { d = {}; }
      const token = String(d.token || '').trim();
      const row = db.prepare('SELECT 1 FROM password_resets WHERE token = ? AND expires_at > ?').get(token, now());
      return json(res, 200, row ? { ok: true } : { ok: false, code: 'RESET_TOKEN_INVALID' });
    }
    if (m === 'POST' && p === '/nx/auth/password/reset') {
      if (limited('pwreset:' + ip, 10, 600)) return json(res, 429, { ok: false, code: 'RATE_LIMITED', retryAfterMs: 60000 });
      let d; try { d = JSON.parse(await readBody(req)); } catch (e) { return json(res, 400, { ok: false, code: 'BAD_REQUEST' }); }
      const token = String(d.token || '').trim();
      const row = db.prepare('SELECT pr.account_id AS account_id, a.username AS username FROM password_resets pr JOIN accounts a ON a.id = pr.account_id WHERE pr.token = ? AND pr.expires_at > ?').get(token, now());
      if (!row) return json(res, 200, { ok: false, code: 'RESET_TOKEN_INVALID' });
      const newPw = String(d.newPassword || '');
      const polErr = passwordPolicyError(newPw, row.username);
      if (polErr) return json(res, 200, { ok: false, code: 'PASSWORD_POLICY', policy: polErr });
      const salt = randomBytes(16).toString('hex');
      const hash = scryptSync(newPw, salt, 64).toString('hex');
      db.prepare('UPDATE accounts SET password_hash = ?, salt = ? WHERE id = ?').run(hash, salt, row.account_id);
      db.prepare('DELETE FROM password_resets WHERE account_id = ?').run(row.account_id);
      db.prepare('DELETE FROM sessions WHERE account_id = ?').run(row.account_id);
      return json(res, 200, { ok: true });
    }
    if (m === 'POST' && p === '/nx/auth/username/forgot') {
      if (limited('unforgot:' + ip, 10, 600)) return json(res, 429, { ok: false, code: 'RATE_LIMITED', retryAfterMs: 60000 });
      let d; try { d = JSON.parse(await readBody(req)); } catch (e) { return json(res, 400, { ok: false, code: 'BAD_REQUEST' }); }
      const email = String(d.email || '').trim();
      if (!EMAIL_RE.test(email) || email.length > 254) return json(res, 400, { ok: false, code: 'BAD_REQUEST' });
      return json(res, 200, { ok: true });
    }
    // ---- EkoCode (מימוש קוד קופון)
    if (m === 'GET' && p === '/nx/auth/ekocode/captcha') {
      const code = String(Math.floor(Math.random() * 1000)).padStart(3, '0');
      const ch = randomBytes(16).toString('hex');
      db.prepare('DELETE FROM captchas WHERE expires_at < ?').run(now());
      db.prepare('INSERT OR REPLACE INTO captchas (challenge, code, expires_at) VALUES (?, ?, ?)').run('eco:' + ch, code, now() + 600);
      return send(res, 200, drawCaptcha(code), 'image/png', { 'Set-Cookie': 'eko_ecocap=' + ch + '; Path=/; SameSite=Lax; Max-Age=600' });
    }
    if (m === 'GET' && p === '/nx/auth/ekocode/me') {
      const acc = sessionAccount(req);
      if (!acc) return json(res, 200, { status: 'no_user' });
      let pl = players.get(acc.id);
      if (!pl) { try { pl = loadPlayer(acc); } catch (e) { pl = null; } }
      const inv = pl ? inventoryOf(pl) : [];
      const o = (pl && pl.outfit) || {};
      return json(res, 200, { status: 'ok', username: acc.username, skin: Number(o.skin) || 1, eyes: Number(o.eyes) || 0, items: inv.map((i) => ({ type: i.itemType, ordinal: i.ordinal, equipped: !!i.equipped })) });
    }
    if (m === 'POST' && p === '/nx/auth/ekocode') {
      let d; try { d = JSON.parse(await readBody(req)); } catch (e) { return json(res, 200, { status: 'bad_card' }); }
      const ch = cookies(req)['eko_ecocap'] || '';
      const cap = ch ? db.prepare('SELECT code FROM captchas WHERE challenge = ? AND expires_at > ?').get('eco:' + ch, now()) : null;
      if (!cap || String(d.captcha || '').trim() !== cap.code) return json(res, 200, { status: 'incorrect_authentication' });
      db.prepare('DELETE FROM captchas WHERE challenge = ?').run('eco:' + ch);
      const acc = sessionAccount(req);
      if (!acc) return json(res, 200, { status: 'no_user' });
      const code = String(d.code || '').replace(/[^0-9]/g, '');
      if (!/^[0-9]{11}$/.test(code)) return json(res, 200, { status: 'bad_card' });
      // EKOCODE(2026-12-21): מימוש כרטיס אישי חד־פעמי (היה סטאב שתמיד החזיר bad_card).
      // הקוד כבול לחשבון המחובר; קוד של שחקן אחר נראה כמו קוד לא קיים.
      ensureCodesTable();
      const chash = createHash('sha256').update(code).digest('hex');
      const crow = db.prepare('SELECT * FROM issued_codes WHERE code_hash = ?').get(chash);
      if (!crow || Number(crow.account_id) !== acc.id) return json(res, 200, { status: 'bad_card' }); // CODE11: שער האורך בכרטיס הוא 11 ספרות; קודי 12 ספרות שהונפקו קודם מתממשים במשחק (אין שם שער אורך)
      if (crow.redeemed_at) return json(res, 200, { status: 'bad_card' });
      if (crow.revoked_at) return json(res, 200, { status: 'bad_card' }); // ADMIN-CODES(2026-12-21): כרטיס שבוטל בפאנל
      if (Number(crow.expires_at) <= now()) return json(res, 200, { status: 'bad_card_date' });
      if (crow.starts_at && Number(crow.starts_at) > now()) return json(res, 200, { status: 'before_date', daysToStart: Math.max(1, Math.ceil((Number(crow.starts_at) - now()) / 86400)) });
      let cpl = players.get(acc.id);
      if (!cpl) { try { cpl = loadPlayer(acc); } catch (e) { cpl = null; } }
      if (!cpl) return json(res, 200, { status: 'no_user' });
      if (crow.pioneers_only && !hasPremiumAccess(cpl)) return json(res, 200, { status: 'no_premium' });
      let cmeta = null;
      if (crow.item_id) {
        cmeta = itemMeta(Number(crow.item_id));
        if (cmeta && (cpl.bag || []).length >= MAX_BAG) return json(res, 200, { status: 'inventory_full' });
      }
      if (!claimIssuedCode(crow.id)) return json(res, 200, { status: 'bad_card' });
      let citem = null;
      if (crow.gold) cpl.gold += Number(crow.gold);
      if (crow.credits) cpl.credits += Number(crow.credits);
      if (crow.pioneer_days) cpl.pioneerDays = (cpl.pioneerDays | 0) + Number(crow.pioneer_days);
      if (cmeta) {
        const added = addToBag(cpl, { itemId: Number(crow.item_id), itemType: cmeta.type, ordinal: cmeta.ordinal, inventoryType: cmeta.inv, daysLeft: Math.max(0, Math.trunc(Number(crow.item_days) || 0)) });
        if (added) citem = { type: cmeta.type, ordinal: cmeta.ordinal };
      }
      persist(cpl);
      const cpd = Math.max(0, Math.trunc(Number(crow.pioneer_days) || 0));
      return json(res, 200, { status: 'card_ok', product: { months: Math.floor(cpd / 30), weeks: Math.floor((cpd % 30) / 7), days: cpd % 7, gold: Math.max(0, Math.trunc(Number(crow.gold) || 0)), item: citem } });
    }

    if (m === 'GET' && p === '/nx/content/version') {
      return json(res, 200, { version: VERSION_INFO, flags: FLAGS });
    }

    return json(res, 404, { ok: false, code: 'NOT_FOUND' });
  } catch (e) {
    console.error('error', e && e.message);
    return json(res, 500, { ok: false, code: 'SERVER_ERROR' });
  }
});

server.on('upgrade', (req, socket, head) => {
  let pathname = '';
  try { pathname = new URL(req.url, 'http://x').pathname; } catch (e) {}
  if (pathname !== '/nx/ws' || String(req.headers.upgrade || '').toLowerCase() !== 'websocket') {
    socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    return socket.destroy();
  }
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    return socket.destroy();
  }
  const accept = createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  socket.setNoDelay(true);
  const ws = new Ws(socket);
  const c = { ws, player: null, lastSeq: 0, buckets: {}, helloTimer: null, ip: clientIp(req), ua: String(req.headers['user-agent'] || '') };
  ws.onmessage = (text) => onFrame(c, text);
  ws.onclose = () => onClose(c);
  conns.add(c);
  c.helloTimer = setTimeout(() => {
    if (c.player) return;
    sendFrame(c, { t: 'ev.kicked', d: { reason: 'HELLO_TIMEOUT' } });
    ws.close(4401, 'hello timeout');
  }, 5000);
  if (head && head.length) ws._data(head);
});

setInterval(() => {
  for (const [roomId, set] of roomSets) {
    if (!set || set.size === 0) continue;
    for (const f of recycleFeed(roomId, 1)) broadcast(roomId, null, { t: 'ev.eco.recycle.spawned', d: { roomId: String(roomId), instanceId: f.instanceId, itemId: f.itemId, x: f.x, y: f.y } });
  }
}, 15000).unref();

const BUILD_ID = (() => { try { return createHash('md5').update(readFileSync(fileURLToPath(import.meta.url))).digest('hex').slice(0, 8); } catch (e) { return 'unknown'; } })(); // FIX(2026-12-20 alan fixround1, item37)
server.listen(PORT, '0.0.0.0', () => console.log('ekoloko-nx listening on ' + PORT + ' build=' + BUILD_ID + ' (rooms: ' + Object.keys(ROOMS).length + ', items: ' + ITEMS_BY_ORD.size + ', quests: ' + QUESTS.length + ', methods: ' + Object.keys(METHODS).length + ')'));
