#!/usr/bin/env node
// mailer.mjs — tiny reusable SMTP sender for ekolokoil.com
// Sends via Google Workspace SMTP relay (smtp-relay.gmail.com:587, STARTTLS,
// IP-based authorisation, no auth) from support@ekolokoil.com.
// Node standard library only (node:net / node:tls).
//
// Usage:
//   node mailer.mjs --to <addr> --subject <s> --text <t> [--html <file>]
//   node mailer.mjs --to <addr> --subject <s> --text-file <file> [--html <file>]
//   [--inline <image-file> --cid <id>] wraps the message in
//   multipart/related with the image attached as a CID inline part
//   (the per-send rendered hero; referenced from the HTML as cid:<id>).

import net from 'node:net';
import tls from 'node:tls';
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const HOST = process.env.MAILER_HOST || 'smtp-relay.gmail.com';
const PORT = Number(process.env.MAILER_PORT || 587);
const FROM = process.env.MAILER_FROM || 'support@ekolokoil.com';
// The relay authorises the VPS by its IPv4 and expects the
// EHLO name to be one of the Workspace domains — both are load-bearing.
const EHLO_NAME = process.env.MAILER_EHLO || 'ekolokoil.com';
const TIMEOUT_MS = 30000;

function parseArgs(argv) {
  const out = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--to') out.to = argv[++i];
    else if (a === '--subject') out.subject = argv[++i];
    else if (a === '--text') out.text = argv[++i];
    else if (a === '--text-file') out.textFile = argv[++i];
    else if (a === '--html') out.html = argv[++i];
    else if (a === '--inline') out.inline = argv[++i];
    else if (a === '--cid') out.cid = argv[++i];
    else if (a === '--from') out.from = argv[++i];
    else if (a === '--help' || a === '-h') out.help = true;
    else { console.error('Unknown argument: ' + a); process.exit(2); }
  }
  return out;
}

// RFC 2047 encoded-word encoding (base64), folded so no line exceeds 75 chars.
function encodeHeader(value) {
  if (/^[\x00-\x7F]*$/.test(value)) return value; // plain ASCII passes through
  const b64 = Buffer.from(value, 'utf8').toString('base64');
  const words = [];
  // 45 raw bytes -> 60 base64 chars -> word = 10 + 60 + 2 = 72 chars max
  const CHUNK = 60;
  for (let i = 0; i < b64.length; i += CHUNK) {
    words.push('=?UTF-8?B?' + b64.slice(i, i + CHUNK) + '?=');
  }
  return words.join('\r\n ');
}

function b64Wrap(text) {
  const b64 = Buffer.from(text, 'utf8').toString('base64');
  return (b64.match(/.{1,76}/g) || []).join('\r\n');
}

function alternativeBody(boundary, text, html) {
  return '\r\n--' + boundary + '\r\n' +
    'Content-Type: text/plain; charset=UTF-8\r\n' +
    'Content-Transfer-Encoding: base64\r\n\r\n' +
    b64Wrap(text) + '\r\n' +
    '--' + boundary + '\r\n' +
    'Content-Type: text/html; charset=UTF-8\r\n' +
    'Content-Transfer-Encoding: base64\r\n\r\n' +
    b64Wrap(html) + '\r\n' +
    '--' + boundary + '--';
}

function buildMessage({ from, to, subject, text, html, inline }) {
  const boundary = '----=_eko_' + crypto.randomBytes(12).toString('hex');
  const msgId = '<' + Date.now() + '.' + crypto.randomBytes(8).toString('hex') + '@ekolokoil.com>';
  const headers = [
    'From: ' + from,
    'To: ' + to,
    'Subject: ' + encodeHeader(subject),
    'Date: ' + new Date().toUTCString(),
    'Message-ID: ' + msgId,
    'MIME-Version: 1.0',
  ];
  let body;
  if (html && inline) {
    // multipart/related: the alternative body first, then the CID hero.
    const rel = '----=_eko_rel_' + crypto.randomBytes(12).toString('hex');
    headers.push('Content-Type: multipart/related; boundary="' + rel + '"');
    body =
      '\r\n--' + rel + '\r\n' +
      'Content-Type: multipart/alternative; boundary="' + boundary + '"\r\n' +
      alternativeBody(boundary, text, html) + '\r\n' +
      '--' + rel + '\r\n' +
      'Content-Type: image/jpeg; name="' + inline.filename + '"\r\n' +
      'Content-Transfer-Encoding: base64\r\n' +
      'Content-ID: <' + inline.cid + '>\r\n' +
      'Content-Disposition: inline; filename="' + inline.filename + '"\r\n\r\n' +
      inline.dataB64 + '\r\n' +
      '--' + rel + '--\r\n';
  } else if (html) {
    headers.push('Content-Type: multipart/alternative; boundary="' + boundary + '"');
    body = alternativeBody(boundary, text, html) + '\r\n';
  } else {
    headers.push('Content-Type: text/plain; charset=UTF-8');
    headers.push('Content-Transfer-Encoding: base64');
    body = '\r\n' + b64Wrap(text) + '\r\n';
  }
  return headers.join('\r\n') + '\r\n' + body;
}

// Minimal SMTP conversation driver: resolves each reply (handles multi-line).
function makeSession(socket) {
  let buffer = '';
  const waiters = [];
  socket.setEncoding('utf8');
  socket.on('data', (chunk) => {
    buffer += chunk;
    let idx;
    while ((idx = buffer.indexOf('\r\n')) >= 0) {
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const w = waiters[0];
      if (!w) continue;
      w.lines.push(line);
      // Final line of a reply: "250 " (code + space) or bare code
      if (/^\d{3}( |$)/.test(line)) {
        waiters.shift();
        w.resolve(w.lines);
      }
    }
  });
  return {
    reply() {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('SMTP timeout waiting for reply')), TIMEOUT_MS);
        waiters.push({ lines: [], resolve: (v) => { clearTimeout(timer); resolve(v); } });
      });
    },
    send(line) { socket.write(line + '\r\n'); },
    sendRaw(data) { socket.write(data); },
  };
}

async function expect(session, codes, what) {
  const lines = await session.reply();
  const code = parseInt(lines[lines.length - 1].slice(0, 3), 10);
  const text = lines.join(' | ');
  console.log('S: ' + text);
  if (!codes.includes(code)) {
    throw new Error('Unexpected reply at ' + what + ': ' + text);
  }
  return lines;
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.help || !args.to || !args.subject || (!args.text && !args.textFile)) {
    console.error('Usage: node mailer.mjs --to <addr> --subject <s> --text <t> [--html <file>]');
    console.error('   or: node mailer.mjs --to <addr> --subject <s> --text-file <file> [--html <file>]');
    process.exit(2);
  }
  const from = args.from || FROM;
  const text = args.textFile ? fs.readFileSync(args.textFile, 'utf8') : args.text;
  const html = args.html ? fs.readFileSync(args.html, 'utf8') : null;
  let inline = null;
  if (args.inline) {
    const buf = fs.readFileSync(args.inline);
    inline = {
      cid: args.cid || 'ekohero',
      filename: args.inline.split('/').pop() || 'hero.jpg',
      dataB64: (buf.toString('base64').match(/.{1,76}/g) || []).join('\r\n'),
    };
  }

  const ehloName = EHLO_NAME;
  let socket = net.connect({ port: PORT, host: HOST, family: 4 });
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('error', reject);
  });
  socket.setTimeout(TIMEOUT_MS, () => { console.error('Socket timeout'); process.exit(1); });

  let session = makeSession(socket);
  await expect(session, [220], 'greeting');

  session.send('EHLO ' + ehloName);
  const ehloLines = await expect(session, [250], 'EHLO');
  if (!ehloLines.some((l) => /STARTTLS/i.test(l))) {
    throw new Error('Server did not advertise STARTTLS');
  }

  session.send('STARTTLS');
  await expect(session, [220], 'STARTTLS');

  socket = tls.connect({ socket, servername: HOST });
  await new Promise((resolve, reject) => {
    socket.once('secureConnect', resolve);
    socket.once('error', reject);
  });
  socket.setTimeout(TIMEOUT_MS, () => { console.error('Socket timeout (TLS)'); process.exit(1); });
  session = makeSession(socket);

  session.send('EHLO ' + ehloName);
  await expect(session, [250], 'EHLO (TLS)');

  session.send('MAIL FROM:<' + from + '>');
  await expect(session, [250], 'MAIL FROM');

  session.send('RCPT TO:<' + args.to + '>');
  await expect(session, [250, 251], 'RCPT TO');

  session.send('DATA');
  await expect(session, [354], 'DATA');

  const message = buildMessage({ from, to: args.to, subject: args.subject, text, html, inline });
  session.sendRaw(message.replace(/\r\n$/, '') + '\r\n.\r\n');
  const dataLines = await expect(session, [250], 'message body');
  console.log('ACCEPTED: ' + dataLines.join(' | '));

  session.send('QUIT');
  try { await expect(session, [221], 'QUIT'); } catch { /* closing anyway */ }
  socket.end();
}

export { buildMessage };
// Run only when invoked as a script (importing for tests must not send).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(() => process.exit(0)).catch((err) => {
    console.error('FAILED: ' + err.message);
    process.exit(1);
  });
}
