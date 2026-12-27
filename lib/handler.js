'use strict';
/* The one API the app talks to: GET returns the journal, POST saves entries. */
const crypto = require('node:crypto');
const { validate, apply } = require('./merge');
const { StoreError } = require('./storage');

const MAX_BYTES = 600_000;
const MAX_ENTRIES = 100;

class Refused extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

const digest = text => crypto.createHash('sha256').update(text).digest();

function passcodeMatches(req, passcode) {
  let given;
  try { given = decodeURIComponent(req.headers['x-passcode'] || ''); } catch { return false; }
  return crypto.timingSafeEqual(digest(given), digest(passcode)); // constant-time comparison
}

async function readBody(req) {
  let body;
  try { body = req.body; } catch { throw new Refused(400, 'That was not valid JSON.'); } // Vercel parses it for us
  if (body === undefined) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BYTES) throw new Refused(413, 'Too much data in one go.');
      chunks.push(chunk);
    }
    body = Buffer.concat(chunks).toString('utf8');
  }
  if (Buffer.isBuffer(body)) body = body.toString('utf8');
  if (typeof body !== 'string') return body;
  try { return JSON.parse(body); } catch { throw new Refused(400, 'That was not valid JSON.'); }
}

async function handle(req, res, { store, passcode, requirePasscode }) {
  try {
    if (requirePasscode && (!passcode || passcode.length < 12)) {
      return send(res, 500, { error: 'Set APP_PASSCODE to at least 12 characters, then redeploy.' });
    }
    if (passcode && !passcodeMatches(req, passcode)) {
      await new Promise(resolve => setTimeout(resolve, 800)); // slows down guessing
      return send(res, 401, { error: 'Wrong passcode.' });
    }
    if (req.method === 'GET') return send(res, 200, { entries: await store.readAll() });
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return send(res, 405, { error: 'Use GET or POST.' });
    }
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) {
      return send(res, 415, { error: 'Send JSON.' });
    }
    const body = await readBody(req);
    const list = body && body.entries;
    if (!Array.isArray(list) || !list.length || list.length > MAX_ENTRIES) {
      return send(res, 400, { error: `Send between 1 and ${MAX_ENTRIES} entries.` });
    }
    const entries = list.map(validate);
    if (entries.includes(null)) return send(res, 400, { error: 'One entry is not in the expected shape.' });

    const months = new Map();
    for (const entry of entries) {
      const month = `${entry.id.slice(2, 6)}-${entry.id.slice(6, 8)}`; // ids carry the date
      if (!months.has(month)) months.set(month, []);
      months.get(month).push(entry);
    }
    const saved = [];
    for (const [month, batch] of months) {
      saved.push(...await store.update(month, current => apply(current, batch)));
    }
    return send(res, 200, { entries: saved });
  } catch (err) {
    if (err instanceof Refused) return send(res, err.status, { error: err.message });
    if (err instanceof StoreError) return send(res, 502, { error: err.message });
    console.error(err);
    return send(res, 500, { error: 'Something failed while saving. Try again.' });
  }
}

module.exports = { handle };
