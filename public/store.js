/* Keeps every entry on this device first, then syncs with the server when it can.
   Nothing here is lost when you are offline: unsent entries stay marked "dirty" until saved. */
(function () {
  'use strict';
  const KEY = 'blotter.v1';
  const PASS = 'blotter.pass';
  const listeners = { change: [], status: [] };
  const emit = (name, value) => listeners[name].forEach(fn => fn(value));

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY));
      if (saved && saved.entries) return { entries: saved.entries, dirty: saved.dirty || {} };
    } catch { /* first run, or storage is blocked */ }
    return { entries: {}, dirty: {} };
  }

  let db = load();
  let status = { kind: 'idle', text: 'Saved on this device', detail: '' };
  let running = false, again = false, timer = 0;

  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(db)); return true; } catch { return false; }
  }

  function setStatus(kind, text, detail = '') {
    status = { kind, text, detail };
    emit('status', status);
  }

  function put(entry) {
    db.entries[entry.id] = entry;
    db.dirty[entry.id] = (db.dirty[entry.id] || 0) + 1;
    const kept = persist();
    emit('change');
    clearTimeout(timer);
    timer = setTimeout(sync, 500);
    return kept;
  }

  async function call(method, body) {
    const headers = {};
    const pass = localStorage.getItem(PASS);
    if (pass) headers['x-passcode'] = encodeURIComponent(pass);
    if (body) headers['Content-Type'] = 'application/json';
    let response;
    try {
      response = await fetch('/api/entries', { method, headers, body: body && JSON.stringify(body), cache: 'no-store' });
    } catch {
      throw { kind: 'offline' };
    }
    if (response.status === 401) throw { kind: 'auth' };
    if (response.status === 404) throw { kind: 'local' };
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) throw { kind: 'error', detail: (data && data.error) || `The server answered ${response.status}.` };
    return data;
  }

  /* A copy from the server must never undo something newer on this device
     (GitHub can serve a slightly old file just after a save). */
  const behind = (remote, local) =>
    (local.result && (!remote.result || Date.parse(remote.result.savedAt) < Date.parse(local.result.savedAt))) ||
    (local.void && !remote.void) ||
    (local.removed && !remote.removed);

  async function sync() {
    if (running) { again = true; return; }
    running = true;
    setStatus('busy', 'Syncing');
    try {
      const ids = Object.keys(db.dirty).filter(id => db.entries[id]);
      for (let i = 0; i < ids.length; i += 50) {
        const batch = ids.slice(i, i + 50);
        const versions = batch.map(id => db.dirty[id]);
        const { entries } = await call('POST', { entries: batch.map(id => db.entries[id]) });
        for (const saved of entries) {
          // If it was edited again while sending, keep it marked for the next round.
          if (db.dirty[saved.id] === versions[batch.indexOf(saved.id)]) {
            db.entries[saved.id] = saved;
            delete db.dirty[saved.id];
          }
        }
        persist();
      }
      const { entries } = await call('GET');
      let changed = ids.length > 0;
      for (const remote of entries) {
        const local = db.entries[remote.id];
        if (db.dirty[remote.id] || (local && behind(remote, local))) continue;
        if (JSON.stringify(local) !== JSON.stringify(remote)) { db.entries[remote.id] = remote; changed = true; }
      }
      persist();
      setStatus('ok', 'Synced');
      if (changed) emit('change');
    } catch (err) {
      const waiting = Object.keys(db.dirty).length;
      if (err.kind === 'auth') setStatus('auth', 'Passcode needed');
      else if (err.kind === 'offline') setStatus('offline', waiting ? `Offline, ${waiting} waiting` : 'Offline');
      else if (err.kind === 'local') setStatus('local', 'Saved on this device');
      else setStatus('error', 'Sync problem', err.detail || err.message || 'Unknown problem.');
    } finally {
      running = false;
      if (again) { again = false; setTimeout(sync, 300); }
    }
  }

  window.addEventListener('online', sync);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  window.addEventListener('storage', e => { if (e.key === KEY) { db = load(); emit('change'); } });

  window.Store = {
    put,
    sync,
    get: id => db.entries[id],
    all: () => Object.values(db.entries),
    trades: () => Object.values(db.entries).filter(e => e.kind === 'trade'),
    waiting: () => Object.keys(db.dirty).length,
    status: () => status,
    on: (name, fn) => listeners[name].push(fn),
    setPasscode: value => (value ? localStorage.setItem(PASS, value) : localStorage.removeItem(PASS)),
    hasPasscode: () => Boolean(localStorage.getItem(PASS)),
  };
})();
