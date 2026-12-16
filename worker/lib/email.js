// Bina mesej emel MIME (RFC 5322 / 2047) untuk Gmail API. Fungsi tulen, tiada rangkaian.
// Semua nilai pengepala dibersihkan daripada CR/LF supaya tiada suntikan pengepala.

import { b64urlEncode } from './crypto.js';

const te = new TextEncoder();

function b64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const oneLine = (v) => String(v ?? '').replace(/[\r\n]+/g, ' ').trim();

// Perkataan berkod RFC 2047 hanya bila perlu (bukan ASCII atau aksara istimewa)
export function encodeWord(v) {
  const s = oneLine(v);
  // eslint-disable-next-line no-control-regex
  if (/^[\x20-\x7E]*$/.test(s) && !/[=?"]/.test(s)) return s;
  return '=?UTF-8?B?' + b64(te.encode(s)) + '?=';
}

const SAFE_EMAIL = /^[^\s<>"@,;]+@[^\s<>"@,;]+$/;

export function address(name, email) {
  const e = oneLine(email);
  if (!SAFE_EMAIL.test(e)) throw new Error('alamat emel tidak sah');
  const n = oneLine(name);
  if (!n) return e;
  return `${encodeWord(n).startsWith('=?') ? encodeWord(n) : '"' + n.replace(/["\\]/g, '') + '"'} <${e}>`;
}

function wrap76(s) {
  return s.replace(/.{1,76}/g, '$&\r\n');
}

// Pulangkan rentetan base64url untuk medan "raw" Gmail API
export function buildMime({ fromName, fromEmail, to, toName = '', replyTo = '', subject, text, html }) {
  const boundary = 'annur-' + Math.random().toString(36).slice(2, 12);
  const lines = [
    `From: ${address(fromName, fromEmail)}`,
    `To: ${address(toName, to)}`,
    ...(replyTo ? [`Reply-To: ${address('', replyTo)}`] : []),
    `Subject: ${encodeWord(subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrap76(b64(te.encode(text))),
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrap76(b64(te.encode(html))),
    `--${boundary}--`,
    ''
  ];
  return b64urlEncode(te.encode(lines.join('\r\n')));
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
