/* Blotter core: trade maths, your rules and the statistics.
   No screen code in here, so Node can test it (see test/blotter.test.js). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const PAIRS = ['GBPUSD', 'EURUSD'];
  const PIP = 0.0001;
  const USD_PER_PIP_PER_LOT = 10; // true for both pairs, since both are priced in dollars

  const DEFAULT_SETTINGS = {
    maxRisk: 120,
    dailyMax: 130,
    accountSize: 5000,
    halfRiskAt: 5, // drawdown %, after which the risk cap is halved
    oneTradePerDay: true,
    noThursday: true,
    accountStart: { demo: '', challenge: '', funded: '' },
  };

  const CHECKS = [
    ['bias', 'With the weekly bias'],
    ['level', 'At a level I marked'],
    ['close', 'H4 rejection candle closed'],
    ['room', 'Room for 2R before the next level'],
  ];

  const BREAKS = {
    thursday: 'Traded on a Thursday',
    second_trade: 'Second trade of the day',
    after_result: 'Traded after a result the same day',
    over_risk: 'Risk above the cap',
    daily_limit: 'A stop would pass the daily limit',
    emotion: 'Not a rules entry, by your own answer',
  };

  const sum = list => list.reduce((total, x) => total + x, 0);
  const round = (n, places = 2) => Math.round(n * 10 ** places) / 10 ** places;
  const pad = n => String(n).padStart(2, '0');

  /** Reads a typed number. Accepts "1,3345"; returns null for anything unclear. */
  function num(value) {
    if (value === null || value === undefined) return null;
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    const text = String(value).trim().replace(',', '.');
    return /^-?(\d+\.?\d*|\.\d+)$/.test(text) ? Number(text) : null;
  }

  /** A money amount as people type it: "$1,440" is 1440, not 1.44. */
  function cash(value) {
    if (typeof value === 'number') return num(value);
    return num(String(value ?? '').replace(/[$\s]/g, '').replace(/,(?=\d{3}(\D|$))/g, ''));
  }

  const dayOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const timeOf = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const dateFromDay = day => {
    const [y, m, d] = day.split('-').map(Number);
    return new Date(y, m - 1, d);
  };

  /** ISO time that keeps the local offset, e.g. 2026-12-25T00:44:00.000+03:00 */
  function isoLocal(d = new Date()) {
    const offset = -d.getTimezoneOffset();
    const abs = Math.abs(offset);
    const seconds = `${pad(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, '0')}`;
    return `${dayOf(d)}T${timeOf(d)}:${seconds}${offset >= 0 ? '+' : '-'}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
  }

  /** Monday of the trading week. Weekends roll forward, so a Sunday bias covers the week ahead. */
  function weekOf(d = new Date()) {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const weekday = x.getDay();
    x.setDate(x.getDate() + (weekday === 6 ? 2 : weekday === 0 ? 1 : 1 - weekday));
    return dayOf(x);
  }

  function newId(prefix, d = new Date()) {
    const random = Math.random().toString(36).slice(2, 8).padEnd(6, '0');
    return `${prefix}-${dayOf(d).replace(/-/g, '')}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${random}`;
  }

  const pipsBetween = (a, b) => round(Math.abs(a - b) / PIP, 1);

  /** What `lots` loses or makes over a move of `pips`. */
  const usdFor = (pips, lots) => round(pips * USD_PER_PIP_PER_LOT * lots);

  // The risk bar runs from $0 to $1,000 and is curved, so small amounts get most of its length.
  const RISK_BAR = { max: 1000, steps: 2000 };
  const riskAtSlider = position => Math.round(RISK_BAR.max * (position / RISK_BAR.steps) ** 2);
  const sliderAtRisk = usd => Math.round(RISK_BAR.steps * Math.sqrt(Math.min(Math.max(usd, 0), RISK_BAR.max) / RISK_BAR.max));

  /** Distances, reward to risk, and the dollars lost or made for one set of prices. */
  function levels(input) {
    const entry = num(input.entry), stop = num(input.stop), target = num(input.target), lots = num(input.lots);
    const out = { entry, stop, target, lots, stopPips: null, targetPips: null, rr: null, riskUsd: null, rewardUsd: null, errors: [] };
    if (entry !== null && stop !== null) {
      if (entry === stop) out.errors.push('Entry and stop are the same price.');
      else {
        out.stopPips = pipsBetween(entry, stop);
        if (input.side === 'long' && stop > entry) out.errors.push('For a long, the stop goes below the entry.');
        if (input.side === 'short' && stop < entry) out.errors.push('For a short, the stop goes above the entry.');
        if (out.stopPips > 500) out.errors.push(`A ${out.stopPips} pip stop looks like a typo. Check the prices.`);
      }
    }
    if (entry !== null && target !== null) {
      out.targetPips = pipsBetween(entry, target);
      if (input.side === 'long' && target <= entry) out.errors.push('For a long, the target goes above the entry.');
      if (input.side === 'short' && target >= entry) out.errors.push('For a short, the target goes below the entry.');
    }
    if (out.stopPips && out.targetPips !== null) out.rr = round(Math.abs(target - entry) / Math.abs(entry - stop));
    if (out.stopPips && lots > 0) {
      out.riskUsd = usdFor(out.stopPips, lots);
      if (out.targetPips !== null && !out.errors.length) out.rewardUsd = usdFor(out.targetPips, lots);
    }
    return out;
  }

  /** Biggest lot size (steps of 0.01) that keeps a stop-out at or under `risk` dollars. */
  function lotsFor(risk, stopPips) {
    if (!risk || !stopPips) return null;
    return Math.floor((risk / (stopPips * USD_PER_PIP_PER_LOT)) * 100 + 1e-9) / 100;
  }

  function targetFor(side, entry, stop, multiple) {
    const e = num(entry), s = num(stop);
    if (e === null || s === null || e === s || !side) return null;
    const distance = Math.abs(e - s) * multiple;
    return round(side === 'long' ? e + distance : e - distance, 5);
  }

  /** Result in R: how many times the planned risk was won or lost. */
  function rFor(side, entry, stop, exit) {
    const e = num(entry), s = num(stop), x = num(exit);
    if (e === null || s === null || x === null || e === s) return null;
    return round((side === 'long' ? x - e : e - x) / Math.abs(e - s));
  }

  const checksFor = setup => CHECKS.filter(([key]) => !(setup === 'pullback' && key === 'bias'));
  const missingChecks = (setup, checks) => checksFor(setup).filter(([key]) => !checks[key]).map(([, text]) => text);

  /** true = trade agrees with the weekly bias, false = against it, null = no view. */
  function withBias(bias, pair, side) {
    const view = bias && bias[pair];
    if (!side || (view !== 'bull' && view !== 'bear')) return null;
    return (view === 'bull') === (side === 'long');
  }

  function money(n) {
    const text = `$${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
    return n < 0 ? `(${text})` : text; // ledger style: losses in brackets
  }

  function rText(r) {
    if (r === null || r === undefined) return '–';
    const text = `${Math.abs(r).toFixed(2)}R`;
    return r < 0 ? `(${text})` : r > 0 ? `+${text}` : text;
  }

  const newest = list => list.slice().sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];

  function settingsFrom(entries) {
    const found = newest(entries.filter(e => e.kind === 'settings'));
    const data = (found && found.data) || {};
    return { ...DEFAULT_SETTINGS, ...data, accountStart: { ...DEFAULT_SETTINGS.accountStart, ...(data.accountStart || {}) } };
  }

  function biasFor(entries, week) {
    const found = newest(entries.filter(e => e.kind === 'bias' && e.data.week === week));
    return found ? found.data : null;
  }

  /** A trade you actually took, logged in time, not voided. */
  const counts = t => t.kind === 'trade' && !t.void && t.plan.action === 'take' && !t.plan.late;

  function pnl(t) {
    const result = t.result;
    if (!result || t.plan.action !== 'take') return 0;
    if (typeof result.pnlUsd === 'number') return result.pnlUsd;
    return typeof result.r === 'number' && typeof t.plan.riskUsd === 'number' ? round(result.r * t.plan.riskUsd) : 0;
  }

  function drawdownPct(trades, settings, account) {
    const from = settings.accountStart[account] || '';
    const net = sum(trades.filter(t => counts(t) && t.plan.account === account && t.plan.day >= from).map(pnl));
    return net < 0 ? round((-net / settings.accountSize) * 100) : 0;
  }

  function riskCap(trades, settings, account) {
    return drawdownPct(trades, settings, account) >= settings.halfRiskAt ? settings.maxRisk / 2 : settings.maxRisk;
  }

  /** Which of your own rules this ticket would break if sealed now. It warns, it never blocks. */
  function ruleBreaks(draft, riskUsd, trades, settings, now = new Date()) {
    const found = [];
    if (draft.action !== 'take' || draft.late) return found;
    const add = (code, text) => found.push({ code, text });
    const today = dayOf(now);
    const mine = trades.filter(t => counts(t) && t.plan.account === draft.account);
    const closedToday = mine.filter(t => t.result && t.result.day === today);

    if (settings.noThursday && now.getDay() === 4) add('thursday', 'It is Thursday. Your rule is no trades.');
    if (settings.oneTradePerDay && mine.some(t => t.plan.day === today)) add('second_trade', 'You already have a trade today.');
    if (closedToday.length) add('after_result', 'You had a result today. Your rule is to stay off the charts.');

    const cap = riskCap(trades, settings, draft.account);
    if (riskUsd > cap + 0.005) {
      const why = cap < settings.maxRisk ? ' (halved while you are in drawdown)' : '';
      add('over_risk', `Risking ${money(riskUsd)} is over your ${money(cap)} cap${why}.`);
    }
    const lostToday = -sum(closedToday.map(t => Math.min(0, pnl(t))));
    if (riskUsd && lostToday + riskUsd > settings.dailyMax + 0.005) {
      add('daily_limit', `A stop here would pass your ${money(settings.dailyMax)} daily limit.`);
    }
    if (draft.fitsRules === 'no') add('emotion', 'You said this is the feeling, not your rules. Your rule is to skip it.');
    return found;
  }

  function inPeriod(day, period, now) {
    if (period === 'month') return day.slice(0, 7) === dayOf(now).slice(0, 7);
    if (period === 'year') return day.slice(0, 4) === dayOf(now).slice(0, 4);
    return true;
  }

  /** Figures for a list of closed trades. Results within 0.05R of zero count as breakeven. */
  function summarize(list) {
    const results = list.map(t => t.result.r);
    const wins = results.filter(r => r > 0.05);
    const losses = results.filter(r => r < -0.05);
    const avgWin = wins.length ? sum(wins) / wins.length : null;
    const avgLoss = losses.length ? -sum(losses) / losses.length : null;
    const decided = wins.length + losses.length;
    return {
      n: list.length,
      wins: wins.length,
      losses: losses.length,
      flat: list.length - decided,
      winRate: decided ? wins.length / decided : null,
      avgWin,
      avgLoss,
      breakEven: avgWin && avgLoss ? avgLoss / (avgWin + avgLoss) : null,
      perTrade: list.length ? sum(results) / list.length : null,
      netR: round(sum(results)),
      netUsd: round(sum(list.map(pnl))),
    };
  }

  function group(list, keyOf) {
    const map = new Map();
    for (const t of list) {
      for (const key of [].concat(keyOf(t))) {
        if (key === null || key === undefined || key === '') continue;
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(t);
      }
    }
    return [...map].map(([key, items]) => ({ key, ...summarize(items) }));
  }

  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const weekdayName = day => WEEKDAYS[dateFromDay(day).getDay()];

  function stats(entries, { account = 'all', period = 'all' } = {}, now = new Date()) {
    const scope = entries.filter(t => t.kind === 'trade' && !t.void &&
      (account === 'all' || t.plan.account === account) && inPeriod(t.plan.day, period, now));
    const onTime = scope.filter(t => !t.plan.late);
    const taken = onTime.filter(t => t.plan.action === 'take');
    const closed = taken
      .filter(t => t.result && typeof t.result.r === 'number')
      .sort((a, b) => `${a.result.day} ${a.result.at}`.localeCompare(`${b.result.day} ${b.result.at}`));
    const skipped = onTime.filter(t => t.plan.action === 'skip');

    let running = 0;
    const equity = closed.map(t => (running = round(running + t.result.r)));

    const known = v => v === 'yes' || v === 'no';
    const both = closed.filter(t => known(t.result.r1) && known(t.result.r2));
    const oneVsTwo = both.length ? {
      n: both.length,
      one: sum(both.map(t => (t.result.r1 === 'yes' ? 1 : -1))) / both.length,
      two: sum(both.map(t => (t.result.r2 === 'yes' ? 2 : -1))) / both.length,
    } : null;

    const byReason = {};
    skipped.forEach(t => { byReason[t.plan.skipReason] = (byReason[t.plan.skipReason] || 0) + 1; });
    const answered = closed.filter(t => typeof t.result.followed === 'boolean');

    return {
      ...summarize(closed),
      open: taken.length - closed.length,
      equity,
      oneVsTwo,
      bySetup: group(closed, t => t.plan.setup),
      byPair: group(closed, t => t.plan.pair),
      byDay: group(closed, t => weekdayName(t.plan.day))
        .sort((a, b) => WEEKDAYS.indexOf(a.key) - WEEKDAYS.indexOf(b.key)),
      byGrade: group(closed, t => t.plan.grade),
      byGut: group(closed, t => t.plan.gut),
      byFeeling: group(closed, t => t.plan.feelings),
      byRules: group(closed, t => (t.plan.breaks.length ? 'broken' : 'kept')),
      skipped: {
        total: skipped.length,
        byReason,
        wouldWin: skipped.filter(t => t.result && t.result.outcome === 'would_win').length,
        wouldLose: skipped.filter(t => t.result && t.result.outcome === 'would_lose').length,
      },
      discipline: {
        onTime: onTime.length,
        late: scope.length - onTime.length,
        moved: closed.filter(t => t.result.moved).length,
        followed: answered.filter(t => t.result.followed).length,
        answered: answered.length,
        months: new Set(scope.map(t => t.plan.day.slice(0, 7))).size,
      },
    };
  }

  function moneyTotals(entries, period = 'all', now = new Date()) {
    const list = entries
      .filter(e => e.kind === 'money' && !e.removed && inPeriod(e.data.date, period, now))
      .sort((a, b) => b.data.date.localeCompare(a.data.date));
    const total = type => round(sum(list.filter(e => e.data.type === type).map(e => e.data.amount)));
    const fees = total('fee'), payouts = total('payout');
    return { fees, payouts, net: round(payouts - fees), list };
  }

  return {
    PAIRS, CHECKS, BREAKS, DEFAULT_SETTINGS,
    num, round, dayOf, timeOf, dateFromDay, isoLocal, weekOf, newId,
    RISK_BAR, riskAtSlider, sliderAtRisk, usdFor, cash,
    levels, lotsFor, targetFor, rFor, checksFor, missingChecks, withBias, money, rText,
    settingsFrom, biasFor, counts, pnl, drawdownPct, riskCap, ruleBreaks, stats, moneyTotals, weekdayName,
  };
});
