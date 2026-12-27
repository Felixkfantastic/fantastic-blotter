'use strict';
/* Vercel serverless function, served at /api/entries. Secrets come from environment variables. */
const { handle } = require('../lib/handler');
const { githubStore } = require('../lib/storage');

let store;

module.exports = async function entries(req, res) {
  const { GITHUB_TOKEN = '', GITHUB_REPO = '', GITHUB_BRANCH, APP_PASSCODE = '' } = process.env;
  try {
    if (!GITHUB_TOKEN || !GITHUB_REPO) throw new Error('Set GITHUB_TOKEN and GITHUB_REPO in Vercel, then redeploy.');
    store ||= githubStore({ token: GITHUB_TOKEN.trim(), repo: GITHUB_REPO, branch: GITHUB_BRANCH });
  } catch (err) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ error: err.message }));
  }
  return handle(req, res, { store, passcode: APP_PASSCODE.trim(), requirePasscode: true });
};
