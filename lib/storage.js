'use strict';
/* Two places to keep the journal, with the same two methods: readAll() and update(month, change).
   Both use one JSON file per month, in the same format. */
const fs = require('node:fs/promises');
const path = require('node:path');

class StoreError extends Error {}
class Conflict extends Error {}

const MONTH_FILE = /^\d{4}-\d{2}\.json$/;
const serialize = entries => `${JSON.stringify({ entries }, null, 1)}\n`;

function parse(text, name) {
  try {
    return JSON.parse(text).entries || {};
  } catch {
    throw new StoreError(`${name} is damaged. Restore it from GitHub history or a backup. Nothing was overwritten.`);
  }
}

function fileStore(dir) {
  let queue = Promise.resolve(); // one write at a time

  async function read(name) {
    try {
      return parse(await fs.readFile(path.join(dir, name), 'utf8'), name);
    } catch (err) {
      if (err.code === 'ENOENT') return {};
      throw err;
    }
  }

  return {
    async readAll() {
      let names = [];
      try { names = await fs.readdir(dir); } catch (err) { if (err.code !== 'ENOENT') throw err; }
      const months = await Promise.all(names.filter(n => MONTH_FILE.test(n)).map(read));
      return months.flatMap(Object.values);
    },
    update(month, change) {
      const run = queue.then(async () => {
        const name = `${month}.json`;
        const { entries, changed, saved } = change(await read(name));
        if (changed) {
          await fs.mkdir(dir, { recursive: true });
          const temp = path.join(dir, `${name}.tmp`);
          await fs.writeFile(temp, serialize(entries));
          await fs.rename(temp, path.join(dir, name));
        }
        return saved;
      });
      queue = run.catch(() => {});
      return run;
    },
  };
}

/** Stores the month files under data/ in a private GitHub repo, using the Contents API. */
function githubStore({ token, repo, branch, api = 'https://api.github.com' }) {
  const slug = String(repo).trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/+$/, '');
  if (!/^[\w.-]+\/[\w.-]+$/.test(slug)) throw new StoreError('GITHUB_REPO should look like username/repo-name.');
  const root = `${api}/repos/${slug}`;
  const ref = branch ? `?ref=${encodeURIComponent(branch)}` : '';
  let checkedPrivate = false;

  async function request(url, options = {}) {
    try {
      return await fetch(url, {
        ...options,
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'fantastic-blotter',
          'Cache-Control': 'no-cache',
          ...options.headers,
        },
      });
    } catch {
      throw new StoreError('Could not reach GitHub. Try again in a moment.');
    }
  }

  function explain(response) {
    if (response.status === 401) return new StoreError('GitHub rejected the token. Make a new one and update GITHUB_TOKEN.');
    if (response.status === 403 || response.status === 429) {
      return new StoreError('GitHub refused. Check the token has Contents: read and write, or wait a minute.');
    }
    return new StoreError(`GitHub answered ${response.status}.`);
  }

  async function ensurePrivate() {
    if (checkedPrivate) return;
    const response = await request(root);
    if (response.status === 404) throw new StoreError('Cannot find the data repo. Check GITHUB_REPO and that the token can open it.');
    if (!response.ok) throw explain(response);
    if (!(await response.json()).private) throw new StoreError('Your data repo is public. Make it private on GitHub, then sync again.');
    checkedPrivate = true;
  }

  async function read(name) {
    const url = `${root}/contents/data/${name}${ref}`;
    const response = await request(url);
    if (response.status === 404) return { entries: {}, sha: null };
    if (!response.ok) throw explain(response);
    const file = await response.json();
    let text = Buffer.from(file.content || '', 'base64').toString('utf8');
    if (!file.content && file.size > 0) { // files over 1 MB have to be fetched raw
      const raw = await request(url, { headers: { Accept: 'application/vnd.github.raw+json' } });
      if (!raw.ok) throw explain(raw);
      text = await raw.text();
    }
    return { entries: parse(text, name), sha: file.sha };
  }

  async function write(name, entries, sha) {
    const response = await request(`${root}/contents/data/${name}`, {
      method: 'PUT',
      body: JSON.stringify({
        message: `journal: update ${name}`,
        content: Buffer.from(serialize(entries)).toString('base64'),
        ...(sha ? { sha } : {}),
        ...(branch ? { branch } : {}),
      }),
    });
    if (response.status === 409 || response.status === 422) throw new Conflict();
    if (!response.ok) throw explain(response);
  }

  return {
    async readAll() {
      await ensurePrivate();
      const response = await request(`${root}/contents/data${ref}`);
      if (response.status === 404) return []; // nothing saved yet
      if (!response.ok) throw explain(response);
      const names = (await response.json()).map(f => f.name).filter(n => MONTH_FILE.test(n));
      const months = await Promise.all(names.map(read));
      return months.flatMap(m => Object.values(m.entries));
    },
    async update(month, change) {
      await ensurePrivate();
      const name = `${month}.json`;
      for (let attempt = 1; attempt <= 4; attempt++) {
        const current = await read(name);
        const { entries, changed, saved } = change(current.entries);
        if (!changed) return saved;
        try {
          await write(name, entries, current.sha);
          return saved;
        } catch (err) {
          if (!(err instanceof Conflict)) throw err; // someone else wrote first: read again and retry
          await new Promise(resolve => setTimeout(resolve, 300 * attempt));
        }
      }
      throw new StoreError('GitHub was busy. Sync again in a moment.');
    },
  };
}

module.exports = { fileStore, githubStore, StoreError };
