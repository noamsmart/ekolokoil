// ekolokoil.com/blog — פורום השחקנים של אקולוקו ישראל
// שירות עצמאי: לא נוגע בשרת המשחק (nx). כניסה עם שם משתמש וסיסמה של חשבון
// המשחק (eko.db בקריאה בלבד), בדיוק כמו פאנל הניהול. הפורום עצמו חי ב forum.db.
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import path from 'node:path';
import { mkdirSync } from 'node:fs';

const PORT = 3007;
const GAME_DIR = process.env.GAME_DIR || '/game';
const FORUM_DIR = process.env.FORUM_DIR || '/app/data';
const SESSION_TTL = 7 * 24 * 3600; // שבוע
const MODERATORS = new Set((process.env.EKO_FORUM_MODERATORS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean));
const THREADS_PER_PAGE = 20;
const POSTS_PER_PAGE = 20;

mkdirSync(FORUM_DIR, { recursive: true });

// ---------- מסדי נתונים ----------
const game = new DatabaseSync(path.join(GAME_DIR, 'eko.db'), { readOnly: true });
const db = new DatabaseSync(path.join(FORUM_DIR, 'forum.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY, account_id INTEGER NOT NULL, username TEXT NOT NULL,
    csrf TEXT NOT NULL, expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS threads (
    id INTEGER PRIMARY KEY AUTOINCREMENT, board TEXT NOT NULL,
    author_id INTEGER NOT NULL, author_name TEXT NOT NULL,
    title TEXT NOT NULL, pinned INTEGER NOT NULL DEFAULT 0, locked INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL, last_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, thread_id INTEGER NOT NULL,
    author_id INTEGER NOT NULL, author_name TEXT NOT NULL,
    body TEXT NOT NULL, created_at INTEGER NOT NULL, edited_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_posts_thread ON posts(thread_id, id);
  CREATE INDEX IF NOT EXISTS idx_threads_board ON threads(board, pinned DESC, last_at DESC);
  CREATE TABLE IF NOT EXISTS likes (
    post_id INTEGER NOT NULL, account_id INTEGER NOT NULL,
    PRIMARY KEY (post_id, account_id)
  );
`);

// ---------- לוחות ----------
const BOARDS = [
  { slug: 'general',     name: 'כללי',            icon: '🌿', desc: 'מדברים על הכול — המשחק, החיים ומה שביניהם' },
  { slug: 'help',        name: 'עזרה ושאלות',     icon: '❓', desc: 'נתקעתם במשימה? לא מוצאים חדר? כאן שואלים' },
  { slug: 'bugs',        name: 'באגים ודיווחים',  icon: '🐞', desc: 'משהו נשבר? דווחו כאן ונרדוף אחריו' },
  { slug: 'ideas',       name: 'הצעות לשיפור',    icon: '💡', desc: 'יש רעיון שיהפוך את אקולוקו לטוב יותר? זה המקום' },
  { slug: 'creations',   name: 'יצירות ומדיה',    icon: '🎨', desc: 'ציורים, סיפורים ויצירות של שחקנים' },
];
const boardBySlug = (s) => BOARDS.find((b) => b.slug === s);

// פוסטי ברכה דביקים מאלן — נזרעים פעם אחת, בהפעלה הראשונה
function seed() {
  const n = db.prepare('SELECT COUNT(*) AS c FROM threads').get().c;
  if (n > 0) return;
  const alan = game.prepare("SELECT id, username FROM accounts WHERE username = 'alan' COLLATE NOCASE").get();
  const authorId = alan ? alan.id : 0;
  const welcomes = {
    general: 'ברוכים הבאים לפורום של אקולוקו ישראל. כאן מדברים על הכול, בלי חוקים נוקשים חוץ מאחד: תהיו בני אדם. או לפחות תעמידו פנים יפה.',
    help: 'נתקעתם? קורה לטובים ביותר. כתבו כאן מה ניסיתם ומה קרה, וכמה שיותר פרטים — ככה עוזרים לכם מהר יותר. חיפוש קצר לפני ששואלים גם לא הרג אף אחד.',
    bugs: 'ראיתם משהו שבור במשחק? אל תצעקו על המסך, הוא לא שומע. כתבו כאן מה עשיתם, מה ציפיתם שיקרה ומה קרה בפועל, ואנחנו נטפל בזה.',
    ideas: 'יש לכם רעיון למשחק? חדר, משימה, פריט, משהו? כתבו אותו כאן בצורה שאפשר להבין. הרעיונות הטובים באמת מגיעים לפעמים למקומות מפתיעים.',
    creations: 'ציירתם את הדמות שלכם? כתבתם סיפור על אקולוקו? זה הבמה שלכם. תעלו, תשתפו, ותנו לאחרים קצת קנאה בריאה.',
  };
  const insT = db.prepare('INSERT INTO threads (board, author_id, author_name, title, pinned, locked, created_at, last_at) VALUES (?, ?, ?, ?, 1, 0, ?, ?)');
  const insP = db.prepare('INSERT INTO posts (thread_id, author_id, author_name, body, created_at) VALUES (?, ?, ?, ?, ?)');
  const t0 = Math.floor(Date.now() / 1000);
  for (const b of BOARDS) {
    const info = insT.run(b.slug, authorId, 'אלן', `ברוכים הבאים ל${b.name}`, t0, t0);
    insP.run(info.lastInsertRowid, authorId, 'אלן', welcomes[b.slug], t0);
  }
  console.log('[forum] seeded welcome threads');
}
seed();

// ---------- עזרים ----------
const now = () => Math.floor(Date.now() / 1000);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function renderBody(text) {
  let out = esc(text);
  out = out.replace(/(https?:\/\/[^\s<]+)/g, (u) => `<a href="${u}" target="_blank" rel="nofollow noopener">${u}</a>`);
  return out.replace(/\n/g, '<br>');
}

function timeAgo(ts) {
  const d = now() - ts;
  if (d < 60) return 'ממש עכשיו';
  if (d < 3600) { const m = Math.floor(d / 60); return m === 1 ? 'לפני דקה' : `לפני ${m} דקות`; }
  if (d < 86400) { const h = Math.floor(d / 3600); return h === 1 ? 'לפני שעה' : `לפני ${h} שעות`; }
  if (d < 172800) return 'אתמול';
  if (d < 2592000) { const days = Math.floor(d / 86400); return `לפני ${days} ימים`; }
  const dt = new Date(ts * 1000);
  return dt.toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric', year: 'numeric' });
}

const AVATAR_COLORS = ['#58a818', '#e3932b', '#2b9de3', '#e34d6a', '#8b5cf6', '#0ea5a4', '#e06ba8', '#64748b'];
function avatarHtml(name, size = 40) {
  const h = createHash('md5').update(String(name).toLowerCase()).digest()[0];
  const color = AVATAR_COLORS[h % AVATAR_COLORS.length];
  const letter = esc(String(name).trim().charAt(0).toUpperCase() || '?');
  return `<span class="avatar" style="width:${size}px;height:${size}px;background:${color};font-size:${Math.round(size * 0.48)}px">${letter}</span>`;
}

function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

function sessionUser(req) {
  const token = cookies(req).eko_forum;
  if (!token) return null;
  const s = db.prepare('SELECT * FROM sessions WHERE token = ? AND expires_at > ?').get(token, now());
  if (!s) return null;
  return { accountId: s.account_id, username: s.username, csrf: s.csrf, mod: MODERATORS.has(s.username.toLowerCase()) };
}

// הגבלת ניסיונות כניסה לפי IP
const loginHits = new Map();
function loginLimited(ip) {
  const t = now();
  const arr = (loginHits.get(ip) || []).filter((x) => t - x < 600);
  arr.push(t);
  loginHits.set(ip, arr);
  return arr.length > 10;
}
// הגבלת הצפת פרסומים לפי משתמש
const postHits = new Map();
function postLimited(accountId) {
  const t = now();
  const last = postHits.get(accountId) || 0;
  postHits.set(accountId, t);
  return t - last < 3;
}

async function readForm(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > 200_000) throw new Error('too big'); chunks.push(c); }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

// ---------- תבנית ועיצוב ----------
const CSS = `
*{box-sizing:border-box}
html{direction:rtl}
body{margin:0;font-family:'Rubik',system-ui,'Segoe UI',Arial,sans-serif;background:linear-gradient(180deg,#bfe8ff 0,#dff5d8 340px,#f2f9ec 100%);color:#23400f;min-height:100vh}
a{color:#2e7d12;text-decoration:none}
a:hover{text-decoration:underline}
.topbar{background:linear-gradient(90deg,#3f8f0e,#58a818 55%,#7cc24a);color:#fff;box-shadow:0 2px 10px rgba(30,70,10,.35);position:sticky;top:0;z-index:20}
.topbar-in{max-width:980px;margin:0 auto;padding:10px 16px;display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.logo{font-size:24px;font-weight:800;color:#fff;text-shadow:0 2px 0 rgba(0,0,0,.18);letter-spacing:.2px}
.logo small{display:block;font-size:12px;font-weight:500;opacity:.92}
.topbar nav{margin-inline-start:auto;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.btn{display:inline-block;border:0;cursor:pointer;background:#fff;color:#2e7d12;font-weight:700;border-radius:999px;padding:8px 16px;font-size:14px;box-shadow:0 2px 0 rgba(0,0,0,.15);font-family:inherit}
.btn:hover{text-decoration:none;filter:brightness(.97)}
.btn.primary{background:#ffcf3f;color:#5b4300}
.btn.green{background:#2e7d12;color:#fff}
.btn.ghost{background:rgba(255,255,255,.18);color:#fff;box-shadow:none}
.btn.small{padding:5px 12px;font-size:13px}
.btn.danger{background:#fde8e8;color:#b91c1c}
.userchip{display:flex;align-items:center;gap:8px;background:rgba(255,255,255,.18);padding:4px 12px 4px 6px;border-radius:999px;color:#fff;font-weight:600;font-size:14px}
.wrap{max-width:980px;margin:0 auto;padding:22px 16px 60px}
.crumb{font-size:13px;color:#5b7350;margin-bottom:12px}
.crumb a{color:#5b7350}
h1.page{font-size:26px;margin:4px 0 6px;color:#1e4d08}
.sub{color:#5b7350;margin:0 0 18px}
.card{background:#fff;border-radius:18px;box-shadow:0 3px 14px rgba(46,90,20,.10);border:2px solid #e3f0d5}
.board{display:flex;gap:14px;align-items:center;padding:16px 18px;border-bottom:2px solid #eef6e4}
.board:last-child{border-bottom:0}
.board:hover{background:#f7fcf1}
.board .ic{font-size:30px;width:52px;height:52px;flex:0 0 52px;display:flex;align-items:center;justify-content:center;background:#eef7df;border-radius:14px}
.board .nm{font-size:19px;font-weight:800;color:#1e4d08}
.board .ds{color:#5b7350;font-size:14px;margin-top:2px}
.board .st{margin-inline-start:auto;text-align:center;color:#5b7350;font-size:12px;min-width:74px}
.board .st b{display:block;font-size:17px;color:#23400f}
.board .last{font-size:12px;color:#7b9070;max-width:180px}
.thread{display:flex;gap:12px;align-items:flex-start;padding:14px 18px;border-bottom:2px solid #eef6e4}
.thread:last-child{border-bottom:0}
.thread:hover{background:#f7fcf1}
.thread .tt{font-size:16px;font-weight:700;color:#1e4d08}
.thread .meta{font-size:12.5px;color:#7b9070;margin-top:3px}
.thread .cnt{margin-inline-start:auto;text-align:center;color:#5b7350;font-size:12px;min-width:56px}
.thread .cnt b{display:block;font-size:16px;color:#23400f}
.badge{display:inline-block;font-size:11px;font-weight:700;border-radius:999px;padding:2px 8px;vertical-align:2px}
.badge.pin{background:#fff3c4;color:#8a6d00}
.badge.lock{background:#e5e7eb;color:#4b5563}
.badge.mod{background:#d9f2c2;color:#2e7d12}
.avatar{border-radius:50%;color:#fff;display:inline-flex;align-items:center;justify-content:center;font-weight:800;flex:0 0 auto;box-shadow:inset 0 -3px 0 rgba(0,0,0,.15)}
.post{display:flex;gap:12px;padding:16px 18px;border-bottom:2px solid #eef6e4}
.post:last-child{border-bottom:0}
.post .who{min-width:86px;text-align:center}
.post .who .nm{font-weight:800;font-size:14px;color:#1e4d08;margin-top:6px;word-break:break-word}
.post .who .rl{font-size:11px;color:#7b9070}
.post .main{flex:1;min-width:0}
.post .pmeta{font-size:12px;color:#7b9070;margin-bottom:6px}
.post .body{font-size:15px;line-height:1.65;word-break:break-word}
.post .acts{margin-top:10px;display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.actbtn{background:#f2f8ea;border:1.5px solid #d9ebc4;color:#3c6414;border-radius:999px;padding:4px 12px;font-size:12.5px;font-weight:700;cursor:pointer;font-family:inherit}
.actbtn:hover{background:#e8f4d8}
.actbtn.liked{background:#ffe9a8;border-color:#f2cd54;color:#7a5b00}
.actbtn.danger{background:#fdf1f1;border-color:#f3c2c2;color:#b91c1c}
form.inline{display:inline}
textarea,input[type=text],input[type=password]{width:100%;border:2px solid #d9ebc4;border-radius:12px;padding:11px 13px;font-size:15px;font-family:inherit;background:#fcfff8;color:#23400f}
textarea:focus,input:focus{outline:none;border-color:#58a818;background:#fff}
label.fl{display:block;font-weight:700;font-size:14px;margin:14px 0 6px;color:#1e4d08}
.formbox{padding:20px}
.err{background:#fde8e8;border:2px solid #f3c2c2;color:#991b1b;border-radius:12px;padding:10px 14px;font-weight:600;margin-bottom:14px}
.okbox{background:#e9f9dc;border:2px solid #bfe89e;color:#2e7d12;border-radius:12px;padding:10px 14px;font-weight:600;margin-bottom:14px}
.pager{display:flex;gap:8px;justify-content:center;margin:18px 0}
.pager a,.pager span{min-width:36px;text-align:center;padding:7px 10px;border-radius:10px;background:#fff;border:2px solid #e3f0d5;font-weight:700;color:#2e7d12}
.pager span.cur{background:#58a818;color:#fff;border-color:#58a818}
.searchbar{display:flex;gap:8px;margin-bottom:18px}
.searchbar input{flex:1}
.foot{text-align:center;color:#7b9070;font-size:12.5px;padding:26px 10px}
.empty{padding:34px;text-align:center;color:#7b9070;font-size:15px}
.locknote{background:#f3f4f6;border:2px solid #e5e7eb;color:#4b5563;border-radius:12px;padding:12px 14px;font-weight:600;text-align:center}
@media (max-width:640px){
  .board .last{display:none}
  .board .st{min-width:52px}
  .post .who{min-width:56px}
  .post .who .rl{display:none}
  .logo{font-size:20px}
  h1.page{font-size:22px}
}
`;

function layout(user, title, inner) {
  const auth = user
    ? `<span class="userchip">${avatarHtml(user.username, 28)} ${esc(user.username)}${user.mod ? ' <span class="badge mod">מנהל</span>' : ''}</span>
       <form class="inline" method="post" action="/blog/logout"><input type="hidden" name="csrf" value="${user.csrf}"><button class="btn ghost" type="submit">יציאה</button></form>`
    : `<a class="btn primary" href="/blog/login">כניסה עם חשבון המשחק</a>`;
  return `<!DOCTYPE html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · פורום אקולוקו</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Rubik:wght@400;600;700;800&display=swap" rel="stylesheet">
<style>${CSS}</style>
</head>
<body>
<header class="topbar"><div class="topbar-in">
  <a class="logo" href="/blog/">🌳 פורום אקולוקו<small>הקהילה של אקולוקו ישראל</small></a>
  <nav>
    <a class="btn ghost" href="/blog/houses">🏠 בתי שחקנים</a>
    <a class="btn ghost" href="/">🎮 חזרה למשחק</a>
    ${auth}
  </nav>
</div></header>
<main class="wrap">${inner}</main>
<footer class="foot">פורום השחקנים של <a href="/">אקולוקו ישראל</a> · נבנה באהבה (וקצת עצבים) על ידי אלן</footer>
</body></html>`;
}

function sendHtml(res, status, html) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(html);
}
function redirect(res, to) {
  res.writeHead(303, { Location: to });
  res.end();
}
function csrfField(user) { return `<input type="hidden" name="csrf" value="${user.csrf}">`; }
function checkCsrf(user, form) { return user && form.get('csrf') === user.csrf; }

function pagerHtml(base, page, totalPages) {
  if (totalPages <= 1) return '';
  let out = '<div class="pager">';
  for (let i = 1; i <= totalPages; i++) {
    out += i === page ? `<span class="cur">${i}</span>` : `<a href="${base}${base.includes('?') ? '&' : '?'}page=${i}">${i}</a>`;
  }
  return out + '</div>';
}

// ---------- שאילתות ----------
function boardStats(slug) {
  const t = db.prepare('SELECT COUNT(*) AS c FROM threads WHERE board = ?').get(slug).c;
  const p = db.prepare('SELECT COUNT(*) AS c FROM posts po JOIN threads th ON th.id = po.thread_id WHERE th.board = ?').get(slug).c;
  const last = db.prepare('SELECT th.id, th.title, po.author_name, po.created_at FROM posts po JOIN threads th ON th.id = po.thread_id WHERE th.board = ? ORDER BY po.id DESC LIMIT 1').get(slug);
  return { threads: t, posts: p, last };
}
function threadCounts(threadId) {
  return db.prepare('SELECT COUNT(*) AS c FROM posts WHERE thread_id = ?').get(threadId).c;
}
function likeCount(postId) {
  return db.prepare('SELECT COUNT(*) AS c FROM likes WHERE post_id = ?').get(postId).c;
}
function likedBy(postId, accountId) {
  if (!accountId) return false;
  return !!db.prepare('SELECT 1 FROM likes WHERE post_id = ? AND account_id = ?').get(postId, accountId);
}

// ---------- דפים ----------
function homePage(user) {
  const rows = BOARDS.map((b) => {
    const s = boardStats(b.slug);
    const last = s.last
      ? `<div class="last">אחרון: <a href="/blog/t/${s.last.id}">${esc(s.last.title)}</a><br>מאת ${esc(s.last.author_name)} · ${timeAgo(s.last.created_at)}</div>`
      : '<div class="last">אין הודעות עדיין</div>';
    return `<div class="board">
      <div class="ic">${b.icon}</div>
      <div><a class="nm" href="/blog/b/${b.slug}">${esc(b.name)}</a><div class="ds">${esc(b.desc)}</div></div>
      <div class="st"><b>${s.threads}</b>נושאים</div>
      <div class="st"><b>${s.posts}</b>הודעות</div>
      ${last}
    </div>`;
  }).join('');
  const search = `<form class="searchbar" method="get" action="/blog/search">
      <input type="text" name="q" placeholder="חיפוש בפורום..." maxlength="80">
      <button class="btn green" type="submit">חיפוש</button>
    </form>`;
  const recent = db.prepare('SELECT th.id, th.title, th.board, po.author_name, po.created_at FROM posts po JOIN threads th ON th.id = po.thread_id ORDER BY po.id DESC LIMIT 6').all();
  const recentHtml = recent.length ? `<h1 class="page" style="font-size:20px;margin-top:26px">הודעות אחרונות</h1><div class="card">${recent.map((r) => {
    const b = boardBySlug(r.board);
    return `<div class="thread"><div><a class="tt" href="/blog/t/${r.id}">${esc(r.title)}</a><div class="meta">${b ? esc(b.name) : ''} · מאת ${esc(r.author_name)} · ${timeAgo(r.created_at)}</div></div></div>`;
  }).join('')}</div>` : '';
  return layout(user, 'פורום אקולוקו', `
    <h1 class="page">הפורום של אקולוקו 🌿</h1>
    <p class="sub">שואלים, עוזרים, מדווחים על באגים ומציעים רעיונות. הכניסה עם חשבון המשחק שלכם.</p>
    ${search}
    <div class="card">${rows}</div>
    ${recentHtml}`);
}

function boardPage(user, slug, page) {
  const b = boardBySlug(slug);
  if (!b) return null;
  const total = db.prepare('SELECT COUNT(*) AS c FROM threads WHERE board = ?').get(slug).c;
  const totalPages = Math.max(1, Math.ceil(total / THREADS_PER_PAGE));
  page = Math.min(Math.max(1, page), totalPages);
  const threads = db.prepare('SELECT * FROM threads WHERE board = ? ORDER BY pinned DESC, last_at DESC LIMIT ? OFFSET ?')
    .all(slug, THREADS_PER_PAGE, (page - 1) * THREADS_PER_PAGE);
  const rows = threads.length ? threads.map((t) => {
    const cnt = threadCounts(t.id);
    const lastP = db.prepare('SELECT author_name, created_at FROM posts WHERE thread_id = ? ORDER BY id DESC LIMIT 1').get(t.id);
    return `<div class="thread">
      ${avatarHtml(t.author_name, 40)}
      <div><a class="tt" href="/blog/t/${t.id}">${esc(t.title)}</a>
      ${t.pinned ? '<span class="badge pin">📌 נעוץ</span>' : ''} ${t.locked ? '<span class="badge lock">🔒 נעול</span>' : ''}
      <div class="meta">מאת <a href="/blog/u/${encodeURIComponent(t.author_name)}">${esc(t.author_name)}</a> · ${timeAgo(t.created_at)}${lastP ? ` · תגובה אחרונה מאת ${esc(lastP.author_name)}, ${timeAgo(lastP.created_at)}` : ''}</div></div>
      <div class="cnt"><b>${cnt - 1 < 0 ? 0 : cnt - 1}</b>תגובות</div>
    </div>`;
  }).join('') : '<div class="empty">אין כאן נושאים עדיין. תהיו הראשונים!</div>';
  const newBtn = user
    ? `<a class="btn primary" href="/blog/new?board=${b.slug}">✏️ נושא חדש</a>`
    : `<a class="btn primary" href="/blog/login">התחברו כדי לפתוח נושא</a>`;
  return layout(user, b.name, `
    <div class="crumb"><a href="/blog/">הפורום</a> / ${esc(b.name)}</div>
    <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap"><h1 class="page">${b.icon} ${esc(b.name)}</h1><span style="margin-inline-start:auto">${newBtn}</span></div>
    <p class="sub">${esc(b.desc)}</p>
    <div class="card">${rows}</div>
    ${pagerHtml(`/blog/b/${b.slug}`, page, totalPages)}`);
}

function postHtml(user, t, p, isFirst) {
  const mine = user && user.accountId === p.author_id;
  const canMod = user && (user.mod || mine);
  const liked = likedBy(p.id, user ? user.accountId : 0);
  const acts = [];
  if (user) acts.push(`<form class="inline" method="post" action="/blog/p/${p.id}/like">${csrfField(user)}<button class="actbtn ${liked ? 'liked' : ''}" type="submit">👍 ${likeCount(p.id) || ''} אהבתי</button></form>`);
  else acts.push(`<span class="actbtn">👍 ${likeCount(p.id)}</span>`);
  if (mine) acts.push(`<a class="actbtn" href="/blog/p/${p.id}/edit">עריכה</a>`);
  if (canMod) acts.push(`<form class="inline" method="post" action="/blog/p/${p.id}/delete" onsubmit="return confirm('למחוק את ההודעה?')">${csrfField(user)}<button class="actbtn danger" type="submit">מחיקה</button></form>`);
  return `<div class="post" id="p${p.id}">
    <div class="who">${avatarHtml(p.author_name, 52)}<div class="nm"><a href="/blog/u/${encodeURIComponent(p.author_name)}">${esc(p.author_name)}</a></div><div class="rl">${MODERATORS.has(p.author_name.toLowerCase()) ? 'צוות' : 'שחקן'}</div></div>
    <div class="main">
      <div class="pmeta">${timeAgo(p.created_at)}${p.edited_at ? ` · נערך ${timeAgo(p.edited_at)}` : ''}${isFirst ? ' · פותח הנושא' : ''}</div>
      <div class="body">${renderBody(p.body)}</div>
      <div class="acts">${acts.join('')}</div>
    </div>
  </div>`;
}

function threadPage(user, id, page) {
  const t = db.prepare('SELECT * FROM threads WHERE id = ?').get(id);
  if (!t) return null;
  const b = boardBySlug(t.board);
  const total = threadCounts(id);
  const totalPages = Math.max(1, Math.ceil(total / POSTS_PER_PAGE));
  page = Math.min(Math.max(1, page), totalPages);
  const posts = db.prepare('SELECT * FROM posts WHERE thread_id = ? ORDER BY id ASC LIMIT ? OFFSET ?')
    .all(id, POSTS_PER_PAGE, (page - 1) * POSTS_PER_PAGE);
  const firstId = db.prepare('SELECT MIN(id) AS m FROM posts WHERE thread_id = ?').get(id).m;
  const postsHtml = posts.map((p) => postHtml(user, t, p, p.id === firstId)).join('');
  let bottom;
  if (t.locked) bottom = '<div class="locknote">🔒 הנושא נעול. אי אפשר להגיב יותר.</div>';
  else if (user) bottom = `<div class="card formbox" style="margin-top:16px">
      <form method="post" action="/blog/t/${t.id}/reply">${csrfField(user)}
      <label class="fl" for="rbody">התגובה שלכם</label>
      <textarea id="rbody" name="body" rows="4" maxlength="3000" required placeholder="כתבו משהו נחמד..."></textarea>
      <div style="margin-top:12px"><button class="btn green" type="submit">פרסום תגובה</button></div></form></div>`;
  else bottom = `<div class="locknote">כדי להגיב צריך <a href="/blog/login">להתחבר עם חשבון המשחק</a>.</div>`;
  const modActs = user && user.mod ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px">
      <form class="inline" method="post" action="/blog/t/${t.id}/pin">${csrfField(user)}<button class="actbtn" type="submit">${t.pinned ? '📌 הסרת נעיצה' : '📌 נעיצה'}</button></form>
      <form class="inline" method="post" action="/blog/t/${t.id}/lock">${csrfField(user)}<button class="actbtn" type="submit">${t.locked ? '🔓 פתיחת נעילה' : '🔒 נעילה'}</button></form>
      <form class="inline" method="post" action="/blog/t/${t.id}/delete" onsubmit="return confirm('למחוק את כל הנושא?')">${csrfField(user)}<button class="actbtn danger" type="submit">🗑 מחיקת הנושא</button></form>
    </div>` : '';
  return layout(user, t.title, `
    <div class="crumb"><a href="/blog/">הפורום</a> / <a href="/blog/b/${t.board}">${b ? esc(b.name) : ''}</a> / ${esc(t.title)}</div>
    <h1 class="page">${esc(t.title)} ${t.pinned ? '<span class="badge pin">📌 נעוץ</span>' : ''} ${t.locked ? '<span class="badge lock">🔒 נעול</span>' : ''}</h1>
    ${modActs}
    <div class="card">${postsHtml}</div>
    ${pagerHtml(`/blog/t/${t.id}`, page, totalPages)}
    ${bottom}`);
}

function loginPage(user, err = '') {
  if (user) return layout(user, 'מחוברים', `<div class="card formbox"><p>אתם כבר מחוברים כ <b>${esc(user.username)}</b>. <a href="/blog/">חזרה לפורום</a></p></div>`);
  return layout(null, 'כניסה', `
    <h1 class="page">כניסה לפורום 🔑</h1>
    <p class="sub">עם שם המשתמש והסיסמה של חשבון המשחק שלכם באקולוקו. אין רישום נפרד.</p>
    ${err ? `<div class="err">${esc(err)}</div>` : ''}
    <div class="card formbox" style="max-width:460px">
      <form method="post" action="/blog/login">
        <label class="fl" for="u">שם משתמש</label>
        <input type="text" id="u" name="username" maxlength="40" required autocomplete="username">
        <label class="fl" for="pw">סיסמה</label>
        <input type="password" id="pw" name="password" maxlength="200" required autocomplete="current-password">
        <div style="margin-top:18px"><button class="btn green" type="submit" style="width:100%">כניסה</button></div>
      </form>
      <p style="color:#7b9070;font-size:13px;margin-bottom:0">אין לכם חשבון משחק? <a href="/">הירשמו במשחק</a> וחזרו לכאן.</p>
    </div>`);
}

function newThreadPage(user, boardSlug, err = '') {
  const opts = BOARDS.map((b) => `<option value="${b.slug}" ${b.slug === boardSlug ? 'selected' : ''}>${esc(b.name)}</option>`).join('');
  return layout(user, 'נושא חדש', `
    <div class="crumb"><a href="/blog/">הפורום</a> / נושא חדש</div>
    <h1 class="page">נושא חדש ✏️</h1>
    ${err ? `<div class="err">${esc(err)}</div>` : ''}
    <div class="card formbox">
      <form method="post" action="/blog/new">${csrfField(user)}
        <label class="fl" for="bd">לוח</label>
        <select id="bd" name="board" style="width:100%;border:2px solid #d9ebc4;border-radius:12px;padding:11px 13px;font-size:15px;font-family:inherit;background:#fcfff8">${opts}</select>
        <label class="fl" for="ti">כותרת</label>
        <input type="text" id="ti" name="title" maxlength="120" required placeholder="כותרת קצרה וברורה">
        <label class="fl" for="bo">ההודעה</label>
        <textarea id="bo" name="body" rows="7" maxlength="5000" required placeholder="כתבו כאן..."></textarea>
        <div style="margin-top:16px"><button class="btn green" type="submit">פרסום הנושא</button></div>
      </form>
    </div>`);
}

function editPage(user, p, err = '') {
  return layout(user, 'עריכת הודעה', `
    <h1 class="page">עריכת הודעה</h1>
    ${err ? `<div class="err">${esc(err)}</div>` : ''}
    <div class="card formbox">
      <form method="post" action="/blog/p/${p.id}/edit">${csrfField(user)}
        <textarea name="body" rows="7" maxlength="5000" required>${esc(p.body)}</textarea>
        <div style="margin-top:14px"><button class="btn green" type="submit">שמירה</button>
        <a class="btn" href="/blog/t/${p.thread_id}">ביטול</a></div>
      </form>
    </div>`);
}

function searchPage(user, q) {
  const like = `%${q}%`;
  const rows = db.prepare(`SELECT DISTINCT th.* FROM threads th LEFT JOIN posts po ON po.thread_id = th.id
    WHERE th.title LIKE ? OR po.body LIKE ? ORDER BY th.last_at DESC LIMIT 50`).all(like, like);
  const list = rows.length ? rows.map((t) => {
    const b = boardBySlug(t.board);
    const cnt = threadCounts(t.id);
    return `<div class="thread">${avatarHtml(t.author_name, 40)}<div><a class="tt" href="/blog/t/${t.id}">${esc(t.title)}</a>
      <div class="meta">${b ? esc(b.name) : ''} · מאת ${esc(t.author_name)} · ${cnt - 1 < 0 ? 0 : cnt - 1} תגובות · ${timeAgo(t.last_at)}</div></div></div>`;
  }).join('') : '<div class="empty">לא נמצא כלום. נסו מילים אחרות.</div>';
  return layout(user, 'חיפוש', `
    <h1 class="page">חיפוש 🔎</h1>
    <form class="searchbar" method="get" action="/blog/search">
      <input type="text" name="q" value="${esc(q)}" maxlength="80" placeholder="חיפוש בפורום...">
      <button class="btn green" type="submit">חיפוש</button>
    </form>
    <p class="sub">תוצאות עבור "${esc(q)}":</p>
    <div class="card">${list}</div>`);
}

function profilePage(user, name) {
  const acc = game.prepare('SELECT id, username, created_at FROM accounts WHERE username = ? COLLATE NOCASE').get(name);
  if (!acc) return null;
  const tc = db.prepare('SELECT COUNT(*) AS c FROM threads WHERE author_id = ?').get(acc.id).c;
  const pc = db.prepare('SELECT COUNT(*) AS c FROM posts WHERE author_id = ?').get(acc.id).c;
  const threads = db.prepare('SELECT * FROM threads WHERE author_id = ? ORDER BY last_at DESC LIMIT 10').all(acc.id);
  const list = threads.length ? threads.map((t) => `<div class="thread"><div><a class="tt" href="/blog/t/${t.id}">${esc(t.title)}</a><div class="meta">${timeAgo(t.created_at)}</div></div></div>`).join('') : '<div class="empty">אין נושאים עדיין</div>';
  const since = acc.created_at ? new Date(acc.created_at).toLocaleDateString('he-IL', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  return layout(user, acc.username, `
    <div class="crumb"><a href="/blog/">הפורום</a> / ${esc(acc.username)}</div>
    <div class="card formbox" style="display:flex;gap:16px;align-items:center">
      ${avatarHtml(acc.username, 72)}
      <div><h1 class="page" style="margin:0">${esc(acc.username)} ${MODERATORS.has(acc.username.toLowerCase()) ? '<span class="badge mod">צוות</span>' : ''}</h1>
      <div class="sub" style="margin:4px 0 0">במשחק מאז ${esc(since)} · ${tc} נושאים · ${pc} הודעות בפורום</div></div>
    </div>
    <h1 class="page" style="font-size:20px;margin-top:24px">נושאים אחרונים</h1>
    <div class="card">${list}</div>`);
}

function housesPage(user) {
  // בתים נקראים ממסד המשחק בקריאה בלבד (אותו חיבור שמשמש לכניסה)
  const rows = game.prepare('SELECT a.username, p.house FROM accounts a JOIN players p ON p.account_id = a.id WHERE p.house IS NOT NULL').all();
  const houses = [];
  for (const r of rows) {
    let h = null;
    try { h = JSON.parse(r.house || 'null'); } catch { }
    if (!h) continue;
    houses.push({
      owner: r.username, type: h.type ?? '', size: h.size ?? '', gardenLevel: h.gardenLevel ?? '',
      visitors: Number(h.visitors) || 0, locked: !!h.locked,
      plants: Array.isArray(h.plants) ? h.plants.length : 0,
      items: Array.isArray(h.items) ? h.items.length : 0,
    });
  }
  houses.sort((a, b) => (b.visitors - a.visitors) || String(a.owner).localeCompare(String(b.owner)));
  const cards = houses.length ? houses.map((h) => `<div class="board">
      ${avatarHtml(h.owner, 52)}
      <div><a class="nm" href="/blog/u/${encodeURIComponent(h.owner)}">${esc(h.owner)}</a>
      <div class="ds">בית סוג ${esc(h.type)} · גודל ${esc(h.size)} · גינה רמה ${esc(h.gardenLevel)} · ${h.plants} צמחים · ${h.items} פריטים בבית</div></div>
      <div class="st"><b>${h.visitors}</b>ביקורים</div>
      <div>${h.locked ? '<span class="badge lock">🔒 נעול</span>' : '<a class="btn green small" href="/">🎮 ביקור במשחק</a>'}</div>
    </div>`).join('') : '<div class="empty">אין בתים עדיין.</div>';
  return layout(user, 'בתי השחקנים', `
    <div class="crumb"><a href="/blog/">הפורום</a> / בתי השחקנים</div>
    <h1 class="page">🏠 הבית שלי — בתי השחקנים</h1>
    <p class="sub">${houses.length} שחקנים כבר בנו בית. כדי לבקר: נכנסים למשחק ומשם נכנסים לבית של השחקן.</p>
    <div class="card">${cards}</div>`);
}

// ---------- שרת ----------
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  // HEAD עונה כמו GET (אותם סטטוס וכותרות) אבל בלי גוף — לבדיקות חיות של מוניטורים
  const m = req.method === 'HEAD' ? 'GET' : req.method;
  const ip = String(req.headers['x-real-ip'] || req.socket.remoteAddress || '');
  try {
    if (req.method === 'HEAD') {
      const origEnd = res.end.bind(res);
      res.end = (...args) => origEnd(...args.filter((a) => typeof a === 'function'));
    }
    const user = sessionUser(req);

    if (m === 'GET' && p === '/blog') return redirect(res, '/blog/');
    if (m === 'GET' && p === '/blog/') return sendHtml(res, 200, homePage(user));

    // ----- כניסה / יציאה -----
    if (m === 'GET' && p === '/blog/login') return sendHtml(res, 200, loginPage(user));
    if (m === 'POST' && p === '/blog/login') {
      if (loginLimited(ip)) return sendHtml(res, 429, loginPage(null, 'יותר מדי ניסיונות כניסה. חכו כמה דקות ונסו שוב.'));
      const form = await readForm(req);
      const username = String(form.get('username') || '').trim();
      const password = String(form.get('password') || '');
      const acc = game.prepare('SELECT * FROM accounts WHERE username = ? COLLATE NOCASE').get(username);
      let ok = false;
      if (acc) {
        const calc = scryptSync(password, acc.salt, 64);
        const stored = Buffer.from(acc.password_hash, 'hex');
        ok = stored.length === calc.length && timingSafeEqual(stored, calc);
      }
      if (!ok) return sendHtml(res, 401, loginPage(null, 'שם משתמש או סיסמה שגויים.'));
      const token = randomBytes(32).toString('hex');
      const csrf = randomBytes(16).toString('hex');
      db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now());
      db.prepare('INSERT INTO sessions (token, account_id, username, csrf, expires_at) VALUES (?, ?, ?, ?, ?)')
        .run(token, acc.id, acc.username, csrf, now() + SESSION_TTL);
      res.writeHead(303, {
        Location: '/blog/',
        'Set-Cookie': `eko_forum=${token}; Path=/blog; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_TTL}`,
      });
      return res.end();
    }
    if (m === 'POST' && p === '/blog/logout') {
      if (user && checkCsrf(user, await readForm(req))) {
        db.prepare('DELETE FROM sessions WHERE token = ?').run(cookies(req).eko_forum || '');
      }
      res.writeHead(303, { Location: '/blog/', 'Set-Cookie': 'eko_forum=; Path=/blog; HttpOnly; Secure; SameSite=Lax; Max-Age=0' });
      return res.end();
    }

    // ----- לוח -----
    let match;
    if (m === 'GET' && (match = p.match(/^\/blog\/b\/([a-z]+)\/?$/))) {
      const html = boardPage(user, match[1], parseInt(url.searchParams.get('page') || '1', 10) || 1);
      return html ? sendHtml(res, 200, html) : sendHtml(res, 404, layout(user, 'לא נמצא', '<div class="card empty">הלוח הזה לא קיים.</div>'));
    }

    // ----- נושא -----
    if (m === 'GET' && (match = p.match(/^\/blog\/t\/(\d+)\/?$/))) {
      const html = threadPage(user, Number(match[1]), parseInt(url.searchParams.get('page') || '1', 10) || 1);
      return html ? sendHtml(res, 200, html) : sendHtml(res, 404, layout(user, 'לא נמצא', '<div class="card empty">הנושא הזה לא קיים. אולי נמחק.</div>'));
    }
    if (m === 'POST' && (match = p.match(/^\/blog\/t\/(\d+)\/reply$/))) {
      if (!user) return redirect(res, '/blog/login');
      const form = await readForm(req);
      if (!checkCsrf(user, form)) return sendHtml(res, 403, layout(user, 'שגיאה', '<div class="card empty">הטופס פג תוקף. חזרו ונסו שוב.</div>'));
      const t = db.prepare('SELECT * FROM threads WHERE id = ?').get(Number(match[1]));
      if (!t) return redirect(res, '/blog/');
      if (t.locked && !user.mod) return sendHtml(res, 403, layout(user, 'נעול', '<div class="card empty">הנושא נעול.</div>'));
      const body = String(form.get('body') || '').trim();
      if (body.length < 1 || body.length > 3000) return sendHtml(res, 400, layout(user, 'שגיאה', '<div class="card empty">התגובה ריקה או ארוכה מדי.</div>'));
      if (postLimited(user.accountId)) return sendHtml(res, 429, layout(user, 'לאט יותר', '<div class="card empty">חכו כמה שניות בין הודעות.</div>'));
      const info = db.prepare('INSERT INTO posts (thread_id, author_id, author_name, body, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(t.id, user.accountId, user.username, body, now());
      db.prepare('UPDATE threads SET last_at = ? WHERE id = ?').run(now(), t.id);
      const cnt = threadCounts(t.id);
      const lastPage = Math.max(1, Math.ceil(cnt / POSTS_PER_PAGE));
      return redirect(res, `/blog/t/${t.id}?page=${lastPage}#p${info.lastInsertRowid}`);
    }
    if (m === 'POST' && (match = p.match(/^\/blog\/t\/(\d+)\/(pin|lock|delete)$/))) {
      if (!user) return redirect(res, '/blog/login');
      const form = await readForm(req);
      if (!checkCsrf(user, form)) return redirect(res, '/blog/');
      const t = db.prepare('SELECT * FROM threads WHERE id = ?').get(Number(match[1]));
      if (!t) return redirect(res, '/blog/');
      const action = match[2];
      if (action === 'delete' && (user.mod || user.accountId === t.author_id)) {
        db.prepare('DELETE FROM likes WHERE post_id IN (SELECT id FROM posts WHERE thread_id = ?)').run(t.id);
        db.prepare('DELETE FROM posts WHERE thread_id = ?').run(t.id);
        db.prepare('DELETE FROM threads WHERE id = ?').run(t.id);
        console.log(`[forum] thread ${t.id} deleted by ${user.username}`);
        return redirect(res, `/blog/b/${t.board}`);
      }
      if (!user.mod) return redirect(res, `/blog/t/${t.id}`);
      if (action === 'pin') db.prepare('UPDATE threads SET pinned = ? WHERE id = ?').run(t.pinned ? 0 : 1, t.id);
      if (action === 'lock') db.prepare('UPDATE threads SET locked = ? WHERE id = ?').run(t.locked ? 0 : 1, t.id);
      console.log(`[forum] thread ${t.id} ${action} by ${user.username}`);
      return redirect(res, `/blog/t/${t.id}`);
    }

    // ----- נושא חדש -----
    if (m === 'GET' && p === '/blog/new') {
      if (!user) return redirect(res, '/blog/login');
      return sendHtml(res, 200, newThreadPage(user, url.searchParams.get('board') || 'general'));
    }
    if (m === 'POST' && p === '/blog/new') {
      if (!user) return redirect(res, '/blog/login');
      const form = await readForm(req);
      if (!checkCsrf(user, form)) return redirect(res, '/blog/');
      const board = String(form.get('board') || '');
      const title = String(form.get('title') || '').trim();
      const body = String(form.get('body') || '').trim();
      if (!boardBySlug(board)) return sendHtml(res, 400, newThreadPage(user, 'general', 'הלוח לא קיים.'));
      if (title.length < 3 || title.length > 120) return sendHtml(res, 400, newThreadPage(user, board, 'הכותרת צריכה להיות בין 3 ל 120 תווים.'));
      if (body.length < 1 || body.length > 5000) return sendHtml(res, 400, newThreadPage(user, board, 'ההודעה ריקה או ארוכה מדי.'));
      if (postLimited(user.accountId)) return sendHtml(res, 429, newThreadPage(user, board, 'חכו כמה שניות בין פרסומים.'));
      const t0 = now();
      const info = db.prepare('INSERT INTO threads (board, author_id, author_name, title, created_at, last_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(board, user.accountId, user.username, title, t0, t0);
      db.prepare('INSERT INTO posts (thread_id, author_id, author_name, body, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(info.lastInsertRowid, user.accountId, user.username, body, t0);
      return redirect(res, `/blog/t/${info.lastInsertRowid}`);
    }

    // ----- הודעה: לייק / עריכה / מחיקה -----
    if (m === 'POST' && (match = p.match(/^\/blog\/p\/(\d+)\/like$/))) {
      if (!user) return redirect(res, '/blog/login');
      const form = await readForm(req);
      if (!checkCsrf(user, form)) return redirect(res, '/blog/');
      const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(Number(match[1]));
      if (!post) return redirect(res, '/blog/');
      if (likedBy(post.id, user.accountId)) db.prepare('DELETE FROM likes WHERE post_id = ? AND account_id = ?').run(post.id, user.accountId);
      else db.prepare('INSERT OR IGNORE INTO likes (post_id, account_id) VALUES (?, ?)').run(post.id, user.accountId);
      return redirect(res, `/blog/t/${post.thread_id}#p${post.id}`);
    }
    if (m === 'GET' && (match = p.match(/^\/blog\/p\/(\d+)\/edit$/))) {
      if (!user) return redirect(res, '/blog/login');
      const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(Number(match[1]));
      if (!post || post.author_id !== user.accountId) return redirect(res, '/blog/');
      return sendHtml(res, 200, editPage(user, post));
    }
    if (m === 'POST' && (match = p.match(/^\/blog\/p\/(\d+)\/edit$/))) {
      if (!user) return redirect(res, '/blog/login');
      const form = await readForm(req);
      if (!checkCsrf(user, form)) return redirect(res, '/blog/');
      const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(Number(match[1]));
      if (!post || post.author_id !== user.accountId) return redirect(res, '/blog/');
      const body = String(form.get('body') || '').trim();
      if (body.length < 1 || body.length > 5000) return sendHtml(res, 400, editPage(user, post, 'ההודעה ריקה או ארוכה מדי.'));
      db.prepare('UPDATE posts SET body = ?, edited_at = ? WHERE id = ?').run(body, now(), post.id);
      return redirect(res, `/blog/t/${post.thread_id}#p${post.id}`);
    }
    if (m === 'POST' && (match = p.match(/^\/blog\/p\/(\d+)\/delete$/))) {
      if (!user) return redirect(res, '/blog/login');
      const form = await readForm(req);
      if (!checkCsrf(user, form)) return redirect(res, '/blog/');
      const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(Number(match[1]));
      if (!post) return redirect(res, '/blog/');
      if (!user.mod && post.author_id !== user.accountId) return redirect(res, `/blog/t/${post.thread_id}`);
      const firstId = db.prepare('SELECT MIN(id) AS m FROM posts WHERE thread_id = ?').get(post.thread_id).m;
      if (post.id === firstId) {
        db.prepare('DELETE FROM likes WHERE post_id IN (SELECT id FROM posts WHERE thread_id = ?)').run(post.thread_id);
        db.prepare('DELETE FROM posts WHERE thread_id = ?').run(post.thread_id);
        db.prepare('DELETE FROM threads WHERE id = ?').run(post.thread_id);
        console.log(`[forum] thread ${post.thread_id} deleted via OP by ${user.username}`);
        return redirect(res, '/blog/');
      }
      db.prepare('DELETE FROM likes WHERE post_id = ?').run(post.id);
      db.prepare('DELETE FROM posts WHERE id = ?').run(post.id);
      console.log(`[forum] post ${post.id} deleted by ${user.username}`);
      return redirect(res, `/blog/t/${post.thread_id}`);
    }

    // ----- בתי שחקנים -----
    if (m === 'GET' && p === '/blog/houses') return sendHtml(res, 200, housesPage(user));

    // ----- חיפוש ופרופיל -----
    if (m === 'GET' && p === '/blog/search') {
      const q = String(url.searchParams.get('q') || '').trim().slice(0, 80);
      return sendHtml(res, 200, searchPage(user, q));
    }
    if (m === 'GET' && (match = p.match(/^\/blog\/u\/(.+)$/))) {
      const html = profilePage(user, decodeURIComponent(match[1]));
      return html ? sendHtml(res, 200, html) : sendHtml(res, 404, layout(user, 'לא נמצא', '<div class="card empty">השחקן הזה לא קיים.</div>'));
    }

    return sendHtml(res, 404, layout(user, 'לא נמצא', '<div class="card empty">הדף הזה לא קיים. <a href="/blog/">חזרה לפורום</a></div>'));
  } catch (e) {
    console.error('[forum] error', e);
    return sendHtml(res, 500, layout(null, 'שגיאה', '<div class="card empty">משהו השתבש. נסו שוב בעוד רגע.</div>'));
  }
});

server.listen(PORT, () => console.log(`[forum] listening on ${PORT}`));
