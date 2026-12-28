'use strict';
/* Run with:  node --test */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const C = require('../public/core.js');
const { validate, apply } = require('../lib/merge');
const { handle } = require('../lib/handler');
const { githubStore } = require('../lib/storage');

const plan = extra => ({
  account: 'demo', pair: 'GBPUSD', side: 'long', setup: 'continuation', action: 'take', late: false,
  day: '2026-12-21', time: '10:00', riskUsd: 50, rr: 2, grade: 'A+', gut: 'unsure', feelings: ['calm'], breaks: [], ...extra,
});
const ticket = (extra = {}) => ({
  id: 't-20261221-100000-abc123', kind: 'trade', createdAt: '2026-12-21T10:00:00.000+03:00',
  updatedAt: '2026-12-21T10:00:00.000+03:00', plan: plan(), result: null, ...extra,
});
const closed = (r, extra = {}) => ticket({
  result: { r, outcome: r > 0 ? 'target' : 'stop', day: '2026-12-21', at: 'x', savedAt: '2026-12-21T12:00:00.000+03:00', r1: r > 0 ? 'yes' : 'no', r2: r > 0 ? 'yes' : 'no' },
  ...extra,
});

test('pips, reward to risk, dollar risk and position size', () => {
  const lv = C.levels({ side: 'long', entry: '1.33361', stop: '1.33062', target: '1,33959', lots: '0.10' });
  assert.equal(lv.stopPips, 29.9);
  assert.equal(lv.rr, 2);
  assert.equal(lv.riskUsd, 29.9);
  assert.deepEqual(lv.errors, []);
  assert.equal(C.lotsFor(50, 29.9), 0.16);
  assert.equal(C.targetFor('long', '1.33361', '1.33062', 2), 1.33959);
  assert.equal(C.rFor('short', 1.1000, 1.1030, 1.0940), 2);
  assert.match(C.levels({ side: 'long', entry: 1.1, stop: 1.2 }).errors[0], /below the entry/);
});

test('a Sunday bias belongs to the week ahead', () => {
  assert.equal(C.weekOf(new Date(2026, 11, 27)), '2026-12-28');
  assert.equal(C.weekOf(new Date(2026, 11, 24)), '2026-12-21');
});

test('your rules warn: Thursday, risk cap, daily limit', () => {
  const thursday = new Date(2026, 11, 24, 10);
  const codes = C.ruleBreaks({ action: 'take', account: 'demo' }, 150, [], C.settingsFrom([]), thursday).map(b => b.code);
  assert.deepEqual(codes, ['thursday', 'over_risk', 'daily_limit']);
});

test('the risk cap halves after a 5% drawdown', () => {
  const trades = [closed(-1, { plan: plan({ riskUsd: 260 }) })];
  assert.equal(C.riskCap(trades, C.settingsFrom([]), 'demo'), 60);
});

test('win rate, break-even rate and 1R against 2R', () => {
  const s = C.stats([closed(2), closed(-1), closed(-1), ticket({ plan: plan({ late: true }) })]);
  assert.equal(s.n, 3);
  assert.equal(Math.round(s.winRate * 100), 33);
  assert.equal(Math.round(s.breakEven * 100), 33);
  assert.equal(s.netR, 0);
  assert.equal(s.netUsd, 0);
  assert.equal(s.discipline.late, 1);
  assert.equal(Math.round(s.oneVsTwo.one * 100), -33);
  assert.equal(Math.round(s.oneVsTwo.two * 100), 0);
});

test('the pre-trade half cannot be rewritten, and voiding closes after 10 minutes', () => {
  const first = apply({}, [ticket()]);
  const rewrite = ticket({ plan: plan({ side: 'short' }), updatedAt: '2026-12-22T00:00:00.000+03:00', void: { at: '2026-12-21T11:00:00.000+03:00' } });
  const second = apply(first.entries, [rewrite]);
  const kept = second.entries[rewrite.id];
  assert.equal(kept.plan.side, 'long');
  assert.equal(kept.void, undefined);
  const third = apply(second.entries, [closed(2)]);
  assert.equal(third.entries[rewrite.id].result.r, 2);
  assert.equal(third.entries[rewrite.id].plan.side, 'long');
});

test('rejects entries that are not ours', () => {
  assert.equal(validate({ id: '../etc', kind: 'trade' }), null);
  assert.equal(validate(ticket({ kind: 'money' })), null);
  const dirty = validate(ticket({ plan: JSON.parse('{"day":"2026-12-21","feelings":[],"breaks":[],"__proto__":{"x":1}}') }));
  assert.equal(Object.getPrototypeOf(dirty.plan), Object.prototype);
  assert.equal(dirty.plan.x, undefined);
});

function fakeCall(method, headers, body, options) {
  return new Promise(resolve => {
    const res = { setHeader() {}, end(text) { resolve({ status: this.statusCode, body: JSON.parse(text) }); } };
    handle({ method, headers: { 'content-type': 'application/json', ...headers }, body }, res, options);
  });
}

test('the API asks for the passcode and checks what it is sent', async () => {
  const store = { readAll: async () => [], update: async (_, change) => change({}).saved };
  const options = { store, passcode: 'correct horse battery', requirePasscode: true };
  const key = { 'x-passcode': encodeURIComponent('correct horse battery') };
  assert.equal((await fakeCall('GET', {}, undefined, options)).status, 401);
  assert.equal((await fakeCall('GET', key, undefined, options)).status, 200);
  assert.equal((await fakeCall('POST', key, { entries: [{ id: 'bad' }] }, options)).status, 400);
  assert.equal((await fakeCall('POST', key, { entries: [ticket()] }, options)).body.entries.length, 1);
  assert.equal((await fakeCall('GET', key, undefined, { ...options, passcode: 'short' })).status, 500);
});

/* A stand-in for the parts of GitHub the app uses, including a clash on the first write. */
async function fakeGithub({ isPrivate = true } = {}) {
  const files = new Map();
  let clashed = false;
  const server = http.createServer(async (req, res) => {
    const reply = (status, body) => { res.statusCode = status; res.end(JSON.stringify(body)); };
    const route = req.url.split('?')[0];
    if (route === '/repos/me/data') return reply(200, { private: isPrivate });
    if (route === '/repos/me/data/contents/data') {
      return files.size ? reply(200, [...files.keys()].map(name => ({ name }))) : reply(404, {});
    }
    const name = route.split('/').pop();
    if (req.method === 'GET') {
      return files.has(name) ? reply(200, { content: files.get(name).content, sha: files.get(name).sha, size: 1 }) : reply(404, {});
    }
    let text = '';
    for await (const chunk of req) text += chunk;
    const body = JSON.parse(text);
    if (!clashed) { clashed = true; return reply(409, {}); }
    if (files.has(name) && files.get(name).sha !== body.sha) return reply(409, {});
    files.set(name, { content: body.content, sha: `sha${Math.random()}` });
    return reply(201, {});
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { server, files, url: `http://127.0.0.1:${server.address().port}` };
}

test('saves to GitHub, retries a clash, and reads it back', async () => {
  const github = await fakeGithub();
  try {
    const store = githubStore({ token: 't', repo: 'https://github.com/me/data.git', api: github.url });
    assert.deepEqual(await store.readAll(), []);
    await store.update('2026-12', current => apply(current, [ticket()]));
    const all = await store.readAll();
    assert.equal(all.length, 1);
    assert.ok(all[0].receivedAt);
    assert.deepEqual([...github.files.keys()], ['2026-12.json']);
  } finally {
    github.server.close();
  }
});

test('refuses to write your journal into a public repo', async () => {
  const github = await fakeGithub({ isPrivate: false });
  try {
    const store = githubStore({ token: 't', repo: 'me/data', api: github.url });
    await assert.rejects(store.update('2026-12', current => apply(current, [ticket()])), /public/);
    assert.equal(github.files.size, 0);
  } finally {
    github.server.close();
  }
});

test('money typed with a thousands comma is read in full', () => {
  assert.equal(C.cash('5,000'), 5000);
  assert.equal(C.cash('$1,440'), 1440);
  assert.equal(C.cash('43,5'), 43.5);
  assert.equal(C.cash('-50'), -50);
  assert.equal(C.cash(''), null);
});

test('the risk bar reaches every dollar from 0 to 1,000', () => {
  for (let usd = 0; usd <= 1000; usd++) assert.equal(C.riskAtSlider(C.sliderAtRisk(usd)), usd);
  assert.equal(C.riskAtSlider(C.RISK_BAR.steps / 2), 250);
  assert.equal(C.sliderAtRisk(5000), C.RISK_BAR.steps);
});

test('a ticket knows what the stop loses and what the target makes', () => {
  const lv = C.levels({ side: 'short', entry: 1.335, stop: 1.338, target: 1.329, lots: 0.16 });
  assert.equal(lv.riskUsd, 48);
  assert.equal(lv.rewardUsd, 96);
  assert.equal(C.levels({ side: 'short', entry: 1.335, stop: 1.338, target: 1.34, lots: 0.16 }).rewardUsd, null);
});
