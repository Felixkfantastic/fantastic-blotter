'use strict';
/* What the server accepts, and how two copies of one entry are combined.
   The rule that matters: a ticket's pre-trade half ("plan") is never overwritten once saved. */

const ID = /^[tbsm]-\d{8}-\d{6}-[a-z0-9]{6}$/;
const KINDS = { t: 'trade', b: 'bias', s: 'settings', m: 'money' };
const VOID_WINDOW_MS = 10 * 60 * 1000;
const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** Keeps only plain data of a sensible size. */
function scrub(value, depth = 0) {
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') return value.slice(0, 2000);
  if (depth >= 4) return null;
  if (Array.isArray(value)) return value.slice(0, 40).map(v => scrub(v, depth + 1));
  if (typeof value !== 'object') return null;
  const clean = {};
  for (const [key, v] of Object.entries(value)) {
    if (/^[A-Za-z0-9_]{1,40}$/.test(key) && !BLOCKED_KEYS.has(key)) clean[key] = scrub(v, depth + 1);
  }
  return clean;
}

const isTime = v => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isDay = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Returns a cleaned entry, or null when it is not one of ours. */
function validate(raw) {
  if (!isObject(raw) || typeof raw.id !== 'string' || !ID.test(raw.id) || KINDS[raw.id[0]] !== raw.kind) return null;
  if (!isTime(raw.createdAt) || !isTime(raw.updatedAt)) return null;
  const entry = scrub(raw);
  if (entry.kind !== 'trade') return isObject(entry.data) ? entry : null;
  const plan = entry.plan;
  if (!isObject(plan) || !isDay(plan.day) || !Array.isArray(plan.feelings) || !Array.isArray(plan.breaks)) return null;
  if (entry.result && (!isObject(entry.result) || !isTime(entry.result.savedAt))) return null;
  if (entry.void && !isTime(entry.void.at)) return null;
  return entry;
}

const canVoid = (entry, at) => !entry.result && Date.parse(at) - Date.parse(entry.createdAt) <= VOID_WINDOW_MS;

function merge(existing, incoming, now) {
  if (!existing) {
    const fresh = { ...incoming, receivedAt: now };
    if (fresh.void && !canVoid({ ...fresh, result: null }, fresh.void.at)) delete fresh.void;
    return fresh;
  }
  if (existing.kind === 'trade') {
    const next = { ...existing };
    if (incoming.void && !existing.void && canVoid(existing, incoming.void.at)) next.void = incoming.void;
    const newer = incoming.result &&
      (!existing.result || Date.parse(incoming.result.savedAt) > Date.parse(existing.result.savedAt));
    if (newer && !next.void) next.result = incoming.result;
    if (next.void !== existing.void || next.result !== existing.result) next.updatedAt = incoming.updatedAt;
    return next;
  }
  if (existing.kind === 'money' && incoming.removed && !existing.removed) {
    return { ...existing, removed: true, updatedAt: incoming.updatedAt };
  }
  return existing; // bias and settings are never edited: a new one replaces the old
}

/** Applies a batch to one month's entries (an object keyed by id). */
function apply(current, batch, now = new Date().toISOString()) {
  const entries = { ...current };
  let changed = false;
  const saved = batch.map(incoming => {
    const before = entries[incoming.id];
    const after = merge(before, incoming, now);
    if (!before || JSON.stringify(before) !== JSON.stringify(after)) {
      entries[incoming.id] = after;
      changed = true;
    }
    return after;
  });
  return { entries, changed, saved };
}

module.exports = { validate, merge, apply };
