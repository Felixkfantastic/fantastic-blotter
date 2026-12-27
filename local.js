'use strict';
/* Run Blotter on your own PC:  node local.js   then open http://localhost:3000
   Without GitHub settings in .env it saves to the local-data folder and needs no internet.
   Keep this file's name: Vercel would treat a root server.js as the whole backend. */
const http = require('node:http');
const { readFileSync } = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');
const { handle } = require('./lib/handler');
const { fileStore, githubStore } = require('./lib/storage');

function loadEnv(file) {
  let text;
  try { text = readFileSync(file, 'utf8'); } catch { return; }
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (match && !(match[1] in process.env)) process.env[match[1]] = match[2].replace(/^["']|["']$/g, '');
  }
}
loadEnv(path.join(__dirname, '.env'));

const env = process.env;
const HOST = env.HOST || '127.0.0.1';
const PORT = env.PORT === undefined ? 3000 : Number(env.PORT);
const onlyThisPc = ['127.0.0.1', 'localhost'].includes(HOST);
const passcode = (env.APP_PASSCODE || '').trim();

if (!onlyThisPc && passcode.length < 12) {
  console.error('To let other devices in, set APP_PASSCODE (12 or more characters) in .env.');
  process.exit(1);
}

const useGithub = Boolean(env.GITHUB_TOKEN && env.GITHUB_REPO);
const store = useGithub
  ? githubStore({ token: env.GITHUB_TOKEN.trim(), repo: env.GITHUB_REPO, branch: env.GITHUB_BRANCH, api: env.GITHUB_API_URL })
  : fileStore(env.DATA_DIR || path.join(__dirname, 'local-data'));

const PUBLIC = path.join(__dirname, 'public');
const HEADERS = require('./vercel.json').headers[0].headers; // same security headers as the live site
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8',
};

const server = http.createServer(async (req, res) => {
  HEADERS.forEach(h => res.setHeader(h.key, h.value));
  const reply = (status, text) => { res.statusCode = status; res.end(text); };

  // Only answer to this PC's own address, so a web page elsewhere cannot reach your journal.
  if (onlyThisPc && !/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(req.headers.host || '')) return reply(403, 'Forbidden');

  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { return reply(400, 'Bad request'); }

  if (pathname === '/api/entries') {
    return handle(req, res, { store, passcode: onlyThisPc ? '' : passcode, requirePasscode: !onlyThisPc });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return reply(405, 'Method not allowed');

  const file = path.join(PUBLIC, pathname === '/' ? 'index.html' : pathname);
  if (!file.startsWith(PUBLIC + path.sep)) return reply(404, 'Not found');
  try {
    const data = await fs.readFile(file);
    res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
    res.end(data);
  } catch {
    reply(404, 'Not found');
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Blotter is open at http://localhost:${server.address().port}`);
  console.log(useGithub ? `Saving to GitHub: ${env.GITHUB_REPO}` : 'Saving to the local-data folder on this PC.');
});
