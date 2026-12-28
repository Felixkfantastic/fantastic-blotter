/* Blotter screens. Everything is built with DOM calls, so nothing you type is ever read as HTML.
   Order in this file: helpers, New ticket, one ticket and its result, ticket list, numbers, setup, router. */
(function () {
  'use strict';
  const C = window.Core;
  const S = window.Store;
  const view = document.getElementById('view');
  const DRAFT_KEY = 'blotter.draft';
  const ACCOUNT_KEY = 'blotter.account';

  const OPTIONS = {
    account: [['demo', 'Demo'], ['challenge', 'Challenge'], ['funded', 'Funded']],
    pair: C.PAIRS.map(p => [p, p]),
    side: [['long', 'Long ▲'], ['short', 'Short ▼']],
    setup: [['continuation', 'Continuation'], ['pullback', 'Pullback']],
    action: [['take', 'Taking it'], ['skip', 'Skipping it']],
    skipReason: [['fear', 'Fear'], ['news', 'News'], ['daily_limit', 'Daily limit'], ['my_rule', 'My rule'],
      ['price_ran', 'Price ran'], ['away', 'Not at screen'], ['analysis', 'Analysis']],
    feelings: [['calm', 'Calm'], ['confident', 'Confident'], ['happy', 'Happy'], ['unsure', 'Unsure'], ['fear', 'Fear'],
      ['greed', 'Greed'], ['fomo', 'FOMO'], ['excited', 'Excited'], ['bored', 'Bored'], ['angry', 'Angry'], ['revenge', 'Revenge']],
    fitsRules: [['yes', 'Yes, it fits'], ['no', 'No, it is the feeling']],
    gut: [['win', 'It wins'], ['lose', 'It loses'], ['unsure', 'No idea']],
    view: [['bull', 'Bullish'], ['bear', 'Bearish'], ['unclear', 'Unclear']],
    outcome: [['target', 'Hit target'], ['stop', 'Hit stop'], ['early', 'Closed early'], ['breakeven', 'Breakeven']],
    skipOutcome: [['would_win', 'Target first'], ['would_lose', 'Stop first'], ['neither', 'Neither yet']],
    answer: [['yes', 'Yes'], ['no', 'No'], ['unsure', 'Not sure']],
    yesNo: [['no', 'No'], ['yes', 'Yes']],
    moneyType: [['fee', 'Fee paid'], ['payout', 'Payout']],
  };
  const LOT_PICKS = ['0.05', '0.10', '0.20', '0.30', '0.50'].map(v => [v, v]);
  const STRONG = ['fear', 'greed', 'fomo', 'excited', 'bored', 'angry', 'revenge'];

  /* ---------- helpers ---------- */

  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'class') el.className = value;
      else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
      else if (key === 'value') el.value = value;
      else el.setAttribute(key, value === true ? '' : value);
    }
    el.append(...children.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false));
    return el;
  }

  const button = (text, onclick, cls = 'quiet') => h('button', { type: 'button', class: cls, onclick }, text);
  const name = (list, key) => (OPTIONS[list].find(([k]) => k === key) || [key, key || '–'])[1];
  const price = v => (typeof v === 'number' ? v.toFixed(5) : '–');
  const percent = v => (v === null ? '–' : `${Math.round(v * 100)}%`);
  const niceDay = day => C.dateFromDay(day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const shortDay = day => C.dateFromDay(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const detail = (label, value) => [h('dt', null, label), h('dd', null, value)];
  const entryNow = (prefix, data, at = new Date()) => {
    const now = C.isoLocal();
    return { id: C.newId(prefix, at), kind: { b: 'bias', s: 'settings', m: 'money' }[prefix], createdAt: now, updatedAt: now, data };
  };

  let toastTimer = 0;
  function toast(message) {
    const el = document.getElementById('toast');
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
  }

  /** A set of tap buttons. get() reads the current value, set() stores a new one. */
  function choose(legend, list, get, set, { multi = false, cls = '' } = {}) {
    const options = Array.isArray(list) ? list : OPTIONS[list];
    const buttons = options.map(([value, text]) => button(text, () => {
      if (multi) {
        const chosen = get();
        set(chosen.includes(value) ? chosen.filter(v => v !== value) : [...chosen, value]);
      } else set(value);
      paint();
    }, 'opt'));
    function paint() {
      const current = get();
      buttons.forEach((b, i) => b.setAttribute('aria-pressed',
        String(multi ? current.includes(options[i][0]) : current === options[i][0])));
    }
    const el = h('fieldset', { class: `block ${cls}` }, h('legend', null, legend), h('div', { class: 'opts' }, buttons));
    el.paint = paint;
    paint();
    return el;
  }

  function textField(label, value, onInput, attrs = {}) {
    const input = h('input', { autocomplete: 'off', ...attrs, value: value ?? '', oninput: e => onInput(e.target.value) });
    const el = h('label', { class: 'block field' }, h('span', null, label), input);
    el.input = input;
    return el;
  }

  // What you are prepared to lose: drag the bar, type the amount, or step it a dollar at a time.
  // `remember` returns a function that puts the current size back.
  function riskBar(onChange, remember) {
    let typing = false;
    let undo = null;
    const input = h('input', { inputmode: 'decimal', autocomplete: 'off', placeholder: '0', maxlength: 7,
      'aria-label': 'Dollars you lose if the stop hits' });
    const slider = h('input', { type: 'range', min: 0, max: C.RISK_BAR.steps, step: 1, value: 0,
      'aria-label': 'Dollars you lose if the stop hits' });
    const amount = () => C.cash(input.value) || 0;
    const fit = () => input.style.setProperty('width', `${Math.max(1, input.value.length) + 0.4}ch`);
    const set = usd => {
      input.value = usd > 0 ? String(usd) : '';
      onChange(usd);
    };
    input.addEventListener('input', () => {
      typing = true;
      fit();
      onChange(amount());
      typing = false;
    });
    slider.addEventListener('input', () => set(C.riskAtSlider(Number(slider.value))));
    // A finger scrolling the page can start on the bar and move it. The browser then cancels the
    // touch, so put the amount back to what it was.
    slider.addEventListener('pointerdown', () => { undo = remember(); });
    slider.addEventListener('pointercancel', () => { if (undo) undo(); undo = null; });
    slider.addEventListener('keydown', e => {
      const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
      if (!step) return;
      e.preventDefault();
      set(Math.max(0, Math.round(amount()) + step));
    });
    const less = button('−', () => set(Math.max(0, Math.ceil(amount()) - 1)), 'opt');
    const more = button('+', () => set(Math.floor(amount()) + 1), 'opt');
    less.setAttribute('aria-label', 'Lose one dollar less');
    more.setAttribute('aria-label', 'Lose one dollar more');

    const capText = h('span', { class: 'cap-text' });
    const gauge = h('div', { class: 'gauge' },
      h('div', { class: 'track' }, h('span', { class: 'cap-tick', 'aria-hidden': 'true' }), slider),
      h('div', { class: 'scale' }, h('span', null, '$0'), capText, h('span', null, '$1,000')));
    // Always on screen: showing or hiding anything inside this box stops a drag halfway (seen in Chrome).
    const note = h('p', { class: 'size-note' });
    const el = h('fieldset', { class: 'block risk' },
      h('legend', null, 'How much you lose if the stop hits'),
      h('div', { class: 'stepper' }, less, h('label', { class: 'cash' }, h('span', { 'aria-hidden': 'true' }, '$'), input), more),
      gauge, note);

    el.say = (text, warn) => {
      note.textContent = text || 'Drag the bar or type an amount.';
      note.classList.toggle('over', Boolean(warn));
    };
    el.show = (usd, cap) => {
      // Leave the box alone while it is being typed in.
      if (!typing) input.value = usd > 0 ? String(usd) : '';
      fit();
      if (C.riskAtSlider(Number(slider.value)) !== Math.round(usd)) slider.value = C.sliderAtRisk(usd);
      slider.setAttribute('aria-valuetext', `$${usd}`);
      const capAt = C.sliderAtRisk(cap) / C.RISK_BAR.steps;
      gauge.style.setProperty('--fill', slider.value / C.RISK_BAR.steps);
      gauge.style.setProperty('--cap', capAt);
      capText.textContent = `Cap ${C.money(cap)}`;
      capText.classList.toggle('off', capAt < 0.18 || capAt > 0.78); // it would run into the end labels
    };
    return el;
  }

  function areaField(label, value, onInput) {
    const input = h('textarea', { rows: 3, maxlength: 1500, value, oninput: e => onInput(e.target.value) });
    return h('label', { class: 'block field' }, h('span', null, label), input);
  }

  function statement(rows) {
    return h('table', { class: 'statement' }, h('tbody', null, rows.filter(Boolean).map(([label, value, negative]) =>
      h('tr', null, h('th', { scope: 'row' }, label), h('td', { class: negative ? 'neg' : '' }, value)))));
  }

  /* ---------- new ticket ---------- */

  const blankDraft = () => ({
    account: localStorage.getItem(ACCOUNT_KEY) || 'demo',
    pair: '', side: '', setup: '', action: 'take', skipReason: '', late: false, when: '',
    entry: '', stop: '', target: '', lots: '', risk: '',
    checks: {}, feelings: [], fitsRules: '', gut: '', reason: '',
  });
  function loadDraft() {
    try { return { ...blankDraft(), ...JSON.parse(localStorage.getItem(DRAFT_KEY)) }; } catch { return blankDraft(); }
  }
  let draft = loadDraft();
  const saveDraft = () => { try { localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch { /* storage full */ } };

  function weeklyBias() {
    const week = C.weekOf();
    const current = C.biasFor(S.all(), week);
    const box = h('section', { class: 'bias' });
    function summary() {
      box.replaceChildren(
        h('div', null,
          h('h2', null, `Week of ${shortDay(week)}`),
          h('p', null, current
            ? C.PAIRS.map(p => `${p} ${name('view', current[p]).toLowerCase()}`).join(', ')
            : 'No weekly bias yet.')),
        button(current ? 'Change' : 'Set bias', edit));
    }
    function edit() {
      const next = { GBPUSD: '', EURUSD: '', ...(current || {}), week };
      box.replaceChildren(h('div', { class: 'bias-edit' },
        C.PAIRS.map(p => choose(`${p} this week`, 'view', () => next[p], v => { next[p] = v; }, { cls: 'seg' })),
        h('div', { class: 'actions' },
          button('Save bias', () => {
            if (C.PAIRS.some(p => !next[p])) return toast('Pick a view for both pairs. "Unclear" counts.');
            S.put(entryNow('b', next));
            toast('Bias saved');
            render();
          }, 'primary small'),
          button('Cancel', summary))));
    }
    summary();
    return box;
  }

  function newScreen() {
    const settings = C.settingsFrom(S.all());
    const groups = [];
    let errorTimer = 0;
    const update = patch => { Object.assign(draft, patch); refresh(); };
    const pick = (legend, list, key, opts) => {
      const g = choose(legend, list, () => draft[key], v => update({ [key]: v }), opts);
      groups.push(g);
      return g;
    };
    const biasNow = () => C.biasFor(S.all(), C.weekOf(draft.late && draft.when ? new Date(draft.when) : new Date()));

    const account = choose('Account', 'account', () => draft.account, v => {
      localStorage.setItem(ACCOUNT_KEY, v);
      update({ account: v });
    }, { cls: 'seg' });
    const pair = pick('Pair', 'pair', 'pair', { cls: 'seg' });
    const side = pick('Direction', 'side', 'side', { cls: 'seg big' });
    const setup = pick('Setup', 'setup', 'setup', { cls: 'seg' });
    const setupNote = h('p', { class: 'hint' });
    const action = pick('Decision', 'action', 'action', { cls: 'seg' });
    const skip = pick('Why are you skipping it?', 'skipReason', 'skipReason');

    const priceField = (label, key) => textField(label, draft[key], v => update({ [key]: v }), { inputmode: 'decimal' });
    const entry = priceField('Entry', 'entry');
    const stop = priceField('Stop', 'stop');
    const target = priceField('Target', 'target');
    const targetButtons = [1, 1.5, 2, 3].map(multiple => button(`${multiple}R`, () => {
      const value = C.targetFor(draft.side, draft.entry, draft.stop, multiple);
      if (value === null) return toast('Pick a direction and enter entry and stop first.');
      target.input.value = value.toFixed(5);
      update({ target: value.toFixed(5) });
    }, 'opt'));
    const priceError = h('p', { class: 'error', role: 'alert' });
    const skipNote = h('p', { class: 'hint' }, 'Prices are optional for a skip. Add them if you want to check later whether it would have won.');
    const prices = h('section', { class: 'block' },
      h('div', { class: 'prices' }, entry, stop, target),
      h('div', { class: 'opts set-target' }, h('span', null, 'Set target at'), targetButtons),
      skipNote, priceError);

    const lots = textField('Lots', draft.lots, v => update({ lots: v, risk: '' }), { inputmode: 'decimal' });
    const setLots = value => { lots.input.value = value; update({ lots: value, risk: '' }); };
    const nudge = delta => setLots(Math.max(0.01, (C.num(draft.lots) || 0) + delta).toFixed(2));
    const less = button('−', () => nudge(-0.01), 'opt');
    const more = button('+', () => nudge(0.01), 'opt');
    less.setAttribute('aria-label', 'Lower the lot size');
    more.setAttribute('aria-label', 'Raise the lot size');
    const risk = riskBar(usd => update({ risk: usd > 0 ? String(usd) : '', lots: '' }), () => {
      const before = { risk: draft.risk, lots: draft.lots };
      return () => update(before);
    });
    const lotPick = choose('Or tap a lot size', LOT_PICKS, () => draft.lots, setLots, { cls: 'five' });
    groups.push(lotPick);
    const sizing = h('section', null, risk, lotPick, h('div', { class: 'stepper' }, less, lots, more));

    const out = {};
    const cell = (key, label) => h('div', null, h('dt', null, label), (out[key] = h('dd')));
    const readout = h('dl', { class: 'readout block' },
      cell('stop', 'Stop'), cell('target', 'Target'),
      cell('lose', 'You lose at the stop'), cell('make', 'You make at the target'), cell('rr', 'Reward to risk'));

    const checkButtons = C.CHECKS.map(([key, text]) => {
      const b = button(text, () => update({ checks: { ...draft.checks, [key]: !draft.checks[key] } }), 'tick');
      b.dataset.key = key;
      return b;
    });
    const grade = h('p', { class: 'hint' });
    const checklist = h('fieldset', { class: 'block' }, h('legend', null, 'A+ checklist'), checkButtons, grade);

    const feelings = choose('How do you feel right now?', 'feelings', () => draft.feelings, v => update({ feelings: v }), { multi: true, cls: 'four' });
    const fits = pick('Are you entering because it fits your rules?', 'fitsRules', 'fitsRules', { cls: 'seg' });
    const gut = pick('Gut call', 'gut', 'gut', { cls: 'seg' });
    const reason = areaField('Reason', draft.reason, v => update({ reason: v }));

    const late = button('I am logging this after it finished', () => update({ late: !draft.late }), 'tick');
    const when = textField('When did it happen?', draft.when, v => update({ when: v }), { type: 'datetime-local' });

    const warnings = h('section', { class: 'notice block', 'aria-live': 'polite' });
    const errors = h('section', { class: 'notice block', role: 'alert', hidden: true });

    function refresh() {
      const bias = biasNow();
      const aligned = C.withBias(bias, draft.pair, draft.side);
      if (aligned !== null) draft.checks = { ...draft.checks, bias: aligned };

      let lv = C.levels(draft);
      let tooWide = '';
      if (draft.risk) {
        // A chosen dollar amount decides the lot size, once there is a stop to measure it against.
        const size = lv.stopPips ? C.lotsFor(Number(draft.risk), lv.stopPips) : 0;
        draft.lots = size >= 0.01 ? size.toFixed(2) : '';
        lots.input.value = draft.lots;
        if (lv.stopPips && !draft.lots) tooWide = `A ${lv.stopPips} pip stop is too wide for $${draft.risk}. Even 0.01 lots loses more.`;
        lv = C.levels(draft);
      }
      risk.show(draft.risk ? Number(draft.risk) : (lv.riskUsd ?? 0), C.riskCap(S.trades(), settings, draft.account));
      risk.say(tooWide ||
        (draft.risk && !lv.stopPips ? 'Add your entry and stop, and the lot size fills in.'
          : draft.risk && lv.riskUsd !== null && lv.riskUsd !== Number(draft.risk)
            ? `${draft.lots} lots. Lots go in 0.01 steps, so you lose ${C.money(lv.riskUsd)} at the stop.`
            : draft.risk && draft.lots ? `That is ${draft.lots} lots.`
              : lv.lots > 0 && !lv.stopPips ? `Add your entry and stop to see what ${draft.lots} lots would lose.`
                : !draft.risk && lv.riskUsd !== null ? `${draft.lots} lots, so you lose ${C.money(lv.riskUsd)} at the stop.` : ''), tooWide);
      // A typed amount of zero clears the lot size, so the box must follow.
      if (lots.input.value !== draft.lots) lots.input.value = draft.lots;
      out.stop.textContent = lv.stopPips === null ? '–' : `${lv.stopPips} pips`;
      out.target.textContent = lv.targetPips === null ? '–' : `${lv.targetPips} pips`;
      out.rr.textContent = lv.rr === null ? '–' : `1 : ${lv.rr.toFixed(2)}`;
      const losing = draft.action === 'take' && lv.riskUsd !== null;
      out.lose.textContent = losing ? C.money(-lv.riskUsd) : '–';
      out.lose.classList.toggle('neg', losing);
      out.make.textContent = draft.action === 'take' && lv.rewardUsd !== null ? C.money(lv.rewardUsd) : '–';
      // Wait for a pause in typing before complaining about half-typed prices.
      clearTimeout(errorTimer);
      priceError.textContent = '';
      errorTimer = setTimeout(() => { priceError.textContent = lv.errors.join(' '); }, 900);

      const taking = draft.action === 'take';
      skip.hidden = taking;
      skipNote.hidden = taking;
      sizing.hidden = !taking;
      when.hidden = !draft.late;
      late.setAttribute('aria-pressed', String(draft.late));
      setupNote.textContent =
        aligned === false && draft.setup === 'continuation' ? 'This is against your weekly bias. Is it really a pullback?'
          : aligned === true && draft.setup === 'pullback' ? 'This goes with your weekly bias, so it reads as a continuation.' : '';

      const applies = C.checksFor(draft.setup).map(([key]) => key);
      checkButtons.forEach(b => {
        const key = b.dataset.key;
        b.hidden = !applies.includes(key);
        b.disabled = key === 'bias' && aligned !== null;
        b.setAttribute('aria-pressed', String(Boolean(draft.checks[key])));
      });
      const missing = C.missingChecks(draft.setup, draft.checks).length;
      grade.textContent = missing ? `${missing} unticked, so this is graded B.` : 'This is an A+ setup.';

      fits.hidden = !(taking && draft.feelings.some(f => STRONG.includes(f)));
      const breaks = C.ruleBreaks(draft, lv.riskUsd, S.trades(), settings);
      warnings.hidden = !breaks.length;
      warnings.replaceChildren(h('h3', null, 'This breaks your own rules'), h('ul', null, breaks.map(b => h('li', null, b.text))));
      account.paint();
      groups.forEach(g => g.paint());
      if (!errors.hidden) showProblems(problems());
      saveDraft();
    }

    function problems() {
      const found = [];
      const need = (ok, where, message) => { if (!ok) found.push([where, message]); };
      const lv = C.levels(draft);
      need(draft.pair, pair, 'Pick the pair.');
      need(draft.side, side, 'Pick long or short.');
      need(draft.setup, setup, 'Pick continuation or pullback.');
      if (draft.action === 'skip') need(draft.skipReason, skip, 'Say why you are skipping it.');
      else {
        need(lv.entry !== null && lv.stop !== null && lv.target !== null, prices, 'Enter entry, stop and target.');
        need(lv.lots > 0 || (draft.risk && !lv.stopPips), sizing,
          draft.risk ? 'That amount is too small for this stop. Raise it or tighten the stop.' : 'Set how much you can lose, or pick a lot size.');
        need(draft.feelings.length, feelings, 'Tap how you feel.');
        need(!draft.feelings.some(f => STRONG.includes(f)) || draft.fitsRules, fits, 'Answer whether this fits your rules.');
        need(draft.gut, gut, 'Make your gut call.');
        need(draft.reason.trim(), reason, 'Write your reason in a line.');
      }
      lv.errors.forEach(message => found.push([prices, message]));
      need(!draft.late || draft.when, when, 'Say when it happened.');
      return found;
    }

    function showProblems(found) {
      errors.hidden = !found.length;
      errors.replaceChildren(h('h3', null, 'Before you seal it'), h('ul', null, found.map(([, m]) => h('li', null, m))));
    }

    function seal() {
      const found = problems();
      showProblems(found);
      if (found.length) return found[0][0].scrollIntoView({ block: 'center' });

      const now = new Date();
      const at = draft.late ? new Date(draft.when) : now;
      const lv = C.levels(draft);
      const taking = draft.action === 'take';
      const bias = biasNow();
      const ticket = {
        id: C.newId('t', at), kind: 'trade', createdAt: C.isoLocal(now), updatedAt: C.isoLocal(now),
        plan: {
          account: draft.account, pair: draft.pair, side: draft.side, setup: draft.setup, action: draft.action,
          skipReason: taking ? '' : draft.skipReason, late: draft.late, day: C.dayOf(at), time: C.timeOf(at),
          entry: lv.entry, stop: lv.stop, target: lv.target,
          lots: taking ? lv.lots : null, riskUsd: taking ? lv.riskUsd : null,
          stopPips: lv.stopPips, targetPips: lv.targetPips, rr: lv.rr,
          checks: { ...draft.checks }, grade: C.missingChecks(draft.setup, draft.checks).length ? 'B' : 'A+',
          bias: (bias && bias[draft.pair]) || '',
          feelings: [...draft.feelings],
          fitsRules: taking && draft.feelings.some(f => STRONG.includes(f)) ? draft.fitsRules : '',
          gut: draft.gut, reason: draft.reason.trim(),
          breaks: C.ruleBreaks(draft, lv.riskUsd, S.trades(), settings, now).map(b => b.code),
        },
        result: null,
      };
      draft = blankDraft();
      saveDraft();
      justSealed = ticket.id;
      if (!S.put(ticket)) alert('This browser would not store the ticket. Keep this page open until it says Synced.');
      location.hash = `#/t/${ticket.id}`;
    }

    const screen = [
      weeklyBias(), account, pair, side, setup, setupNote, action, skip, prices, sizing, readout,
      checklist, feelings, fits, gut, reason, late, when, warnings, errors,
      h('div', { class: 'block' },
        button('Seal ticket', seal, 'primary'),
        h('p', { class: 'hint' }, 'Once sealed, this half cannot be edited. You add the result later.')),
    ];
    refresh();
    return screen;
  }

  /* ---------- one ticket ---------- */

  let justSealed = '';
  let editing = '';
  const resultDrafts = new Map();

  function voidTicket(t) {
    if (!confirm('Void this ticket and start again? It stays on record but is left out of your numbers.')) return;
    const p = t.plan;
    const text = v => (typeof v === 'number' ? v.toFixed(5) : '');
    draft = {
      ...blankDraft(), account: p.account, pair: p.pair, side: p.side, setup: p.setup, action: p.action,
      skipReason: p.skipReason, entry: text(p.entry), stop: text(p.stop), target: text(p.target),
      lots: p.lots ? p.lots.toFixed(2) : '', checks: { ...p.checks }, feelings: [...p.feelings],
      fitsRules: p.fitsRules, gut: p.gut, reason: p.reason,
    };
    saveDraft();
    const now = C.isoLocal();
    S.put({ ...t, void: { at: now, reason: 'typo' }, updatedAt: now });
    location.hash = '#/new';
  }

  function resultSummary(t) {
    const r = t.result;
    const rows = t.plan.action === 'skip' ? [detail('Price reached', name('skipOutcome', r.outcome))] : [
      detail('Result', h('strong', { class: r.r < 0 ? 'neg' : '' }, C.rText(r.r))),
      detail(C.pnl(t) < 0 ? 'You lost' : C.pnl(t) > 0 ? 'You made' : 'In dollars',
        h('span', { class: C.pnl(t) < 0 ? 'neg' : '' }, C.money(C.pnl(t)))),
      detail('How it ended', name('outcome', r.outcome)),
      detail('Exit', price(r.exit)),
      detail('1R before stop', name('answer', r.r1)),
      detail('2R before stop', name('answer', r.r2)),
      r.after ? detail('Target hit after stop', name('answer', r.after)) : null,
      detail('Moved stop or target', r.moved ? 'Yes' : 'No'),
      detail('Followed rules', r.followed ? 'Yes' : 'No'),
      detail('Feeling after', r.feelings.map(f => name('feelings', f)).join(', ') || '–'),
    ];
    return h('div', null,
      h('h3', null, 'Result'),
      h('dl', { class: 'details' }, rows, detail('Closed', niceDay(r.day))),
      r.lesson ? h('p', { class: 'reason' }, r.lesson) : null);
  }

  function resultForm(t) {
    const p = t.plan;
    const old = t.result;
    const skipped = p.action === 'skip';
    if (!resultDrafts.has(t.id)) {
      resultDrafts.set(t.id, {
        outcome: old?.outcome || '',
        exit: typeof old?.exit === 'number' ? old.exit.toFixed(5) : '',
        pnl: typeof old?.pnlUsd === 'number' ? String(old.pnlUsd) : '',
        day: old?.day || C.dayOf(new Date()),
        r1: old?.r1 || '', r2: old?.r2 || '', after: old?.after || '',
        moved: old ? (old.moved ? 'yes' : 'no') : '',
        followed: old ? (old.followed ? 'yes' : 'no') : '',
        feelings: old?.feelings || [], lesson: old?.lesson || '',
      });
    }
    const f = resultDrafts.get(t.id);
    const groups = [];
    const pick = (legend, list, key, opts) => {
      const g = choose(legend, list, () => f[key], v => change(key, v), opts);
      groups.push(g);
      return g;
    };

    const outcome = pick(skipped ? 'What did price do?' : 'How did it end?',
      skipped ? 'skipOutcome' : 'outcome', 'outcome', { cls: skipped ? 'seg' : 'two' });
    const exit = textField('Exit price', f.exit, v => { f.exit = v; errors.textContent = ''; refresh(); }, { inputmode: 'decimal' });
    const computed = h('p', { class: 'figure' });
    const pnl = textField('Dollars won or lost after costs (optional)', f.pnl, v => { f.pnl = v; }, { inputmode: 'decimal' });
    const pnlHint = h('p', { class: 'hint' }, 'Type the amount only. It counts as a loss when the result is below zero.');
    const day = textField('Closed on', f.day, v => { f.day = v; }, { type: 'date' });
    const r1 = pick('Did price reach 1R before your stop?', 'answer', 'r1', { cls: 'seg' });
    const r2 = pick('Did it reach 2R before your stop?', 'answer', 'r2', { cls: 'seg' });
    const after = pick('After the stop, did price still reach your target?', 'answer', 'after', { cls: 'seg' });
    const moved = pick('Did you move your stop or target?', 'yesNo', 'moved', { cls: 'seg' });
    const followed = pick('Did you follow your rules?', 'yesNo', 'followed', { cls: 'seg' });
    const feelings = choose('How do you feel now?', 'feelings', () => f.feelings, v => { f.feelings = v; }, { multi: true, cls: 'four' });
    const lesson = areaField('Lesson (optional)', f.lesson, v => { f.lesson = v; });
    const errors = h('p', { class: 'error', role: 'alert' });

    function change(key, value) {
      const before = f[key];
      f[key] = value;
      if (key === 'outcome' && !skipped && value !== before) {
        const level = { target: p.target, stop: p.stop, breakeven: p.entry }[value];
        f.exit = typeof level === 'number' ? level.toFixed(5) : '';
        exit.input.value = f.exit;
        f.r1 = value === 'target' && p.rr >= 1 ? 'yes' : '';
        f.r2 = value === 'target' && p.rr >= 2 ? 'yes' : '';
      }
      if (key === 'r2' && value === 'yes') f.r1 = 'yes';
      if (key === 'r1' && value === 'no') f.r2 = 'no';
      errors.textContent = '';
      refresh();
    }

    function refresh() {
      groups.forEach(g => g.paint());
      if (skipped) return;
      exit.hidden = !f.outcome;
      after.hidden = f.outcome !== 'stop';
      const r = f.outcome ? C.rFor(p.side, p.entry, p.stop, f.exit) : null;
      computed.textContent = r === null ? '' : `Result ${C.rText(r)}`;
      computed.classList.toggle('neg', r < 0);
    }

    function save() {
      const r = skipped ? null : C.rFor(p.side, p.entry, p.stop, f.exit);
      const problems = [];
      if (!f.outcome) problems.push(skipped ? 'Say what price did.' : 'Say how it ended.');
      if (!skipped) {
        if (f.outcome && r === null) problems.push('Enter the exit price.');
        if (r !== null && Math.abs(r) > 30) problems.push('That exit is over 30R away. Check the price.');
        if (!f.r1 || !f.r2) problems.push('Answer the 1R and 2R questions. "Not sure" is fine.');
        if (f.outcome === 'stop' && !f.after) problems.push('Say whether price still reached your target.');
        if (!f.moved || !f.followed) problems.push('Say whether you moved levels and followed your rules.');
      }
      if (!f.day) problems.push('Pick the day it closed.');
      errors.textContent = problems.join(' ');
      if (problems.length) return;

      const now = C.isoLocal();
      const typed = C.cash(f.pnl);
      const result = skipped ? { outcome: f.outcome, day: f.day, lesson: f.lesson.trim() } : {
        outcome: f.outcome, exit: C.num(f.exit), r,
        pnlUsd: typed === null ? null : Math.abs(typed) * (typed < 0 || r <= 0 ? -1 : 1),
        day: f.day, r1: f.r1, r2: f.r2, after: f.outcome === 'stop' ? f.after : '',
        moved: f.moved === 'yes', followed: f.followed === 'yes',
        feelings: [...f.feelings], lesson: f.lesson.trim(),
      };
      result.at = old?.at || now;
      result.savedAt = now;
      editing = '';
      resultDrafts.delete(t.id);
      S.put({ ...t, result, updatedAt: now });
      toast('Result saved');
      render();
    }

    const form = h('div', null,
      h('h3', null, old ? 'Edit the result' : 'Add the result'),
      skipped ? [outcome, day, lesson]
        : [outcome, exit, computed, pnl, pnlHint, day, r1, r2, after, moved, followed, feelings, lesson],
      errors,
      button('Save result', save, 'primary'));
    refresh();
    return form;
  }

  function ticketScreen(id) {
    const t = S.get(id);
    if (!t || t.kind !== 'trade') {
      return [h('h2', null, 'Ticket not found'), h('p', null, 'It may not have synced to this device yet.'),
        h('a', { class: 'quiet', href: '#/tickets' }, 'Back to tickets')];
    }
    const p = t.plan;
    const stamp = h('div', { class: `stamp${justSealed === id ? ' thunk' : ''}` },
      t.void ? 'Void' : p.late ? 'Late' : 'Sealed',
      h('small', null, `${shortDay(t.createdAt.slice(0, 10))}, ${t.createdAt.slice(11, 16)}`));
    justSealed = '';
    const synced = t.receivedAt
      ? `Synced ${new Date(t.receivedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`
      : 'Not synced yet';

    const head = h('header', { class: 'ticket-head' },
      h('div', null,
        h('h2', null, `${p.pair} ${p.side}`),
        h('p', null, `${niceDay(p.day)}, ${p.time}`),
        h('p', { class: 'hint' }, synced)),
      stamp);

    const details = h('dl', { class: 'details' },
      detail('Account', name('account', p.account)),
      detail('Setup', `${name('setup', p.setup)}, graded ${p.grade}`),
      p.action === 'skip' ? detail('Skipped because', name('skipReason', p.skipReason)) : null,
      typeof p.entry === 'number' ? detail('Entry', price(p.entry)) : null,
      typeof p.stop === 'number' ? detail('Stop', `${price(p.stop)}, ${p.stopPips ?? '–'} pips`) : null,
      typeof p.target === 'number' ? detail('Target', `${price(p.target)}, ${p.targetPips ?? '–'} pips`) : null,
      typeof p.rr === 'number' ? detail('Reward to risk', `1 : ${p.rr.toFixed(2)}`) : null,
      p.action === 'take' ? detail('Size', `${p.lots} lots`) : null,
      p.action === 'take' ? detail('You lose at the stop', h('span', { class: 'neg' }, C.money(-(p.riskUsd || 0)))) : null,
      p.action === 'take' && p.targetPips ? detail('You make at the target', C.money(C.usdFor(p.targetPips, p.lots))) : null,
      detail('Weekly bias', p.bias ? name('view', p.bias) : 'Not set'),
      detail('Unticked', C.missingChecks(p.setup, p.checks).join(', ') || 'Nothing'),
      detail('Feeling', p.feelings.map(f => name('feelings', f)).join(', ') || '–'),
      p.gut ? detail('Gut call', name('gut', p.gut)) : null,
      p.breaks.length ? detail('Rules broken', h('span', { class: 'neg' }, p.breaks.map(c => C.BREAKS[c] || c).join(', '))) : null);

    const stub = h('section', { class: 'stub' });
    if (t.void) stub.append(h('p', null, 'Voided as a typo. It is kept on record and left out of your numbers.'));
    else if (t.result && editing !== id) stub.append(resultSummary(t), button('Edit result', () => { editing = id; render(); }));
    else stub.append(resultForm(t));
    if (!t.void && !t.result && Date.now() - Date.parse(t.createdAt) <= 10 * 60 * 1000) {
      stub.append(h('div', { class: 'block' },
        button('Void it and fix a typo', () => voidTicket(t)),
        h('p', { class: 'hint' }, 'Only possible in the first 10 minutes.')));
    }

    return [head, details, p.reason ? h('p', { class: 'reason' }, p.reason) : null, h('div', { class: 'tear' }), stub];
  }

  /* ---------- ticket list ---------- */

  let shown = 60;

  function resultText(t) {
    if (t.void) return 'Void';
    if (t.plan.action === 'skip') {
      return { would_win: 'Skipped, hit target', would_lose: 'Skipped, hit stop' }[t.result?.outcome] || 'Skipped';
    }
    return t.result ? C.rText(t.result.r) : 'Open';
  }

  const newestFirst = list => list.slice().sort((a, b) => `${b.plan.day} ${b.plan.time}`.localeCompare(`${a.plan.day} ${a.plan.time}`));

  function ticketRow(t) {
    const p = t.plan;
    return h('a', { class: 'row', href: `#/t/${t.id}` },
      h('span', { class: 'what' }, `${p.pair} ${p.side}`),
      h('span', { class: `res${t.result?.r < 0 ? ' neg' : ''}` }, resultText(t)),
      h('span', { class: 'meta' }, `${niceDay(p.day)}, ${p.time}`),
      h('span', { class: 'meta end' }, [name('setup', p.setup), name('account', p.account), p.late ? 'late' : ''].filter(Boolean).join(', ')));
  }

  function ticketsScreen() {
    const all = newestFirst(S.trades());
    if (!all.length) {
      return [h('h2', null, 'No tickets yet'), h('p', null, 'Seal your first one before you place the trade.'),
        h('a', { class: 'primary', href: '#/new' }, 'New ticket')];
    }
    const waiting = all.filter(t => !t.void && !t.result);
    const finished = all.filter(t => t.void || t.result);
    return [
      waiting.length ? h('section', null, h('h2', null, 'Waiting for a result'), waiting.map(ticketRow)) : null,
      finished.length ? h('section', null, h('h2', null, 'Finished'), finished.slice(0, shown).map(ticketRow),
        finished.length > shown ? button('Show more', () => { shown += 60; render(); }) : null) : null,
    ];
  }

  /* ---------- numbers ---------- */

  let filter = null;
  const moneyDraft = { type: 'fee', amount: '', day: '', note: '' };

  function breakdown(title, rows, label) {
    if (!rows.length) return null;
    return h('section', null, h('h3', null, title), h('table', { class: 'grid' },
      h('thead', null, h('tr', null, ['Group', 'Trades', 'Win rate', 'Net'].map((text, i) =>
        h('th', { scope: 'col', class: i ? '' : 'faint' }, text)))),
      h('tbody', null, rows.map(r => h('tr', null,
        h('th', { scope: 'row' }, label(r.key)),
        h('td', null, `${r.n}`),
        h('td', null, percent(r.winRate)),
        h('td', { class: r.netR < 0 ? 'neg' : '' }, C.rText(r.netR)))))));
  }

  function equityChart(points) {
    if (points.length < 2) return null;
    const node = (tag, attrs) => {
      const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
      Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
      return el;
    };
    const values = [0, ...points];
    const low = Math.min(...values), high = Math.max(...values), span = high - low || 1;
    const W = 320, H = 130, edge = 6;
    const x = i => edge + (i * (W - edge * 2)) / (values.length - 1);
    const y = v => H - edge - ((v - low) * (H - edge * 2)) / span;
    const svg = node('svg', { viewBox: `0 0 ${W} ${H}`, class: 'equity', role: 'img', 'aria-label': `Running total, now ${C.rText(points[points.length - 1])}` });
    svg.append(
      node('line', { x1: edge, x2: W - edge, y1: y(0), y2: y(0), class: 'zero' }),
      node('polyline', { points: values.map((v, i) => `${x(i)},${y(v)}`).join(' '), class: 'run' }));
    return h('figure', null, svg,
      h('figcaption', null, `Running total, trade by trade. High ${C.rText(high)}, low ${C.rText(low)}.`));
  }

  function moneySection(period) {
    const totals = C.moneyTotals(S.all(), period);
    const f = moneyDraft;
    f.day ||= C.dayOf(new Date());
    const add = () => {
      const amount = C.cash(f.amount);
      if (!(amount > 0) || !f.day) return toast('Enter an amount and a date.');
      const data = { type: f.type, amount, date: f.day, note: f.note.trim() };
      f.amount = ''; f.note = '';
      S.put(entryNow('m', data, C.dateFromDay(data.date)));
      toast(data.type === 'fee' ? 'Fee added' : 'Payout added');
      render();
    };
    const remove = item => {
      if (!confirm('Remove this line?')) return;
      S.put({ ...item, removed: true, updatedAt: C.isoLocal() });
      render();
    };
    return h('section', null,
      h('h3', null, 'Fees and payouts'),
      statement([
        ['Fees paid', C.money(totals.fees)],
        ['Payouts received', C.money(totals.payouts)],
        ['Net', C.money(totals.net), totals.net < 0],
      ]),
      totals.list.map(item => {
        const fee = item.data.type === 'fee';
        return h('div', { class: 'line' },
          h('span', null, `${shortDay(item.data.date)}, ${fee ? 'fee' : 'payout'}${item.data.note ? `: ${item.data.note}` : ''}`),
          h('span', { class: fee ? 'neg' : '' }, C.money(fee ? -item.data.amount : item.data.amount)),
          button('Remove', () => remove(item), 'link'));
      }),
      h('details', null, h('summary', null, 'Add a fee or payout'),
        choose('Which is it?', 'moneyType', () => f.type, v => { f.type = v; }, { cls: 'seg' }),
        textField('Amount in $', f.amount, v => { f.amount = v; }, { inputmode: 'decimal' }),
        textField('Date', f.day, v => { f.day = v; }, { type: 'date' }),
        textField('Note (optional)', f.note, v => { f.note = v; }, { maxlength: 120 }),
        button('Add', add, 'primary small')));
  }

  function summaryText(s) {
    const tickets = newestFirst(S.trades().filter(t => !t.void && (filter.account === 'all' || t.plan.account === filter.account))).slice(0, 20);
    return [
      `Trade journal summary. Account: ${filter.account}. Period: ${filter.period}.`,
      `Closed ${s.n}: ${s.wins} wins, ${s.losses} losses, ${s.flat} breakeven. Win rate ${percent(s.winRate)}, needed ${percent(s.breakEven)}.`,
      `Average win ${C.rText(s.avgWin)}, average loss ${s.avgLoss === null ? '–' : C.rText(-s.avgLoss)}, net ${C.rText(s.netR)}.`,
      '', 'Latest tickets:',
      ...tickets.map(t => {
        const p = t.plan;
        return [`${p.day} ${p.time}`, `${p.pair} ${p.side}`, `${p.setup} ${p.grade}`, p.rr ? `RR ${p.rr}` : '', resultText(t),
          `felt ${p.feelings.join('/')}`, p.gut ? `gut ${p.gut}` : '', p.reason ? `reason: ${p.reason}` : '',
          t.result?.lesson ? `lesson: ${t.result.lesson}` : ''].filter(Boolean).join(' | ');
      }),
    ].join('\n');
  }

  function numbersScreen() {
    filter ||= { account: draft.account, period: 'all' };
    const s = C.stats(S.trades(), filter);
    const pick = (legend, options, key) =>
      choose(legend, options, () => filter[key], v => { filter[key] = v; render(); }, { cls: 'seg' });
    const d = s.discipline;
    const two = s.oneVsTwo;

    const figures = s.n === 0
      ? h('p', { class: 'empty' }, s.open ? `${s.open} open. Add a result to see your numbers.` : 'No closed trades here yet. Seal a ticket, then add its result.')
      : [
        statement([
          ['Closed trades', `${s.n}`],
          ['Wins, losses, breakeven', `${s.wins}, ${s.losses}, ${s.flat}`],
          ['Win rate', percent(s.winRate)],
          ['Win rate needed to break even', percent(s.breakEven)],
          ['Average win', C.rText(s.avgWin)],
          ['Average loss', s.avgLoss === null ? '–' : C.rText(-s.avgLoss), s.avgLoss !== null],
          ['Average per trade', C.rText(C.round(s.perTrade)), s.perTrade < 0],
          ['Net', C.rText(s.netR), s.netR < 0],
          ['Net in dollars', C.money(s.netUsd), s.netUsd < 0],
        ]),
        h('p', { class: 'hint' }, 'Figures in brackets are losses.'),
        s.n < 30 ? h('p', { class: 'hint' }, `${30 - s.n} more closed trades to reach 30. Until then these are early signals.`) : null,
        equityChart(s.equity),
        two ? h('section', null, h('h3', null, 'Always 1R, or always 2R?'),
          statement([
            ['Target at 1R, per trade', C.rText(C.round(two.one)), two.one < 0],
            ['Target at 2R, per trade', C.rText(C.round(two.two)), two.two < 0],
          ]),
          h('p', { class: 'hint' }, `From ${two.n} trades where you answered both questions. Costs not included.`)) : null,
        breakdown('Continuation or pullback', s.bySetup, k => name('setup', k)),
        breakdown('By pair', s.byPair, k => k),
        breakdown('By day', s.byDay, k => k),
        breakdown('A+ or B', s.byGrade, k => k),
        breakdown('By gut call', s.byGut, k => name('gut', k)),
        breakdown('By feeling before entry', s.byFeeling, k => name('feelings', k)),
        breakdown('Rules at entry', s.byRules, k => (k === 'kept' ? 'All kept' : 'Something broken')),
      ];

    return [
      pick('Account', [...OPTIONS.account, ['all', 'All']], 'account'),
      pick('Period', [['month', 'This month'], ['year', 'This year'], ['all', 'All time']], 'period'),
      figures,
      d.onTime + d.late ? h('section', null, h('h3', null, 'Discipline'), statement([
        ['Tickets logged in time', `${d.onTime}`],
        ['Logged late, not counted', `${d.late}`],
        ['Stop or target moved', `${d.moved}`],
        ['Rules followed', d.answered ? `${d.followed} of ${d.answered}` : '–'],
        ['Months with tickets', `${d.months}`],
      ])) : null,
      s.skipped.total ? h('section', null, h('h3', null, 'Setups you skipped'), statement([
        ['Skipped', `${s.skipped.total}`],
        ...Object.entries(s.skipped.byReason).map(([k, v]) => [`Reason: ${name('skipReason', k).toLowerCase()}`, `${v}`]),
        ['Would have hit target', `${s.skipped.wouldWin}`],
        ['Would have hit stop', `${s.skipped.wouldLose}`],
      ])) : null,
      moneySection(filter.period),
      h('div', { class: 'block' },
        button('Copy summary', async () => {
          try { await navigator.clipboard.writeText(summaryText(s)); toast('Summary copied'); }
          catch { toast('Copying is blocked here. Download the spreadsheet from Setup.'); }
        }),
        h('p', { class: 'hint' }, 'Paste it into a chat when you want a second opinion.')),
    ];
  }

  /* ---------- setup ---------- */

  function syncSentence() {
    const s = S.status();
    if (s.kind === 'ok') return 'Synced with your journal.';
    if (s.kind === 'auth') return S.hasPasscode() ? 'That passcode was not accepted.' : 'Enter your passcode to sync.';
    if (s.kind === 'local') return 'Saving on this device only. No server was found.';
    if (s.kind === 'error') return s.detail;
    return `${s.text}. ${S.waiting()} waiting to be sent.`;
  }

  function download(filename, type, text) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const link = h('a', { href: url, download: filename });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function toCsv(trades) {
    const columns = ['day', 'time', 'account', 'pair', 'side', 'setup', 'action', 'skipReason', 'grade', 'entry', 'stop',
      'target', 'lots', 'riskUsd', 'rr', 'feelings', 'gut', 'reason', 'breaks', 'late', 'void', 'outcome', 'exit', 'r',
      'pnl', 'r1', 'r2', 'after', 'moved', 'followed', 'lesson', 'sealedAt', 'receivedAt'];
    const cell = value => {
      if (value === null || value === undefined) return '';
      let text = Array.isArray(value) ? value.join(' ') : String(value);
      if (typeof value !== 'number' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`; // stops spreadsheet formulas
      return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const lines = trades.map(t => {
      const r = t.result || {};
      const row = {
        ...t.plan, void: Boolean(t.void), outcome: r.outcome, exit: r.exit, r: r.r, pnl: t.result ? C.pnl(t) : null,
        r1: r.r1, r2: r.r2, after: r.after, moved: r.moved, followed: r.followed, lesson: r.lesson,
        sealedAt: t.createdAt, receivedAt: t.receivedAt,
      };
      return columns.map(c => cell(row[c])).join(',');
    });
    return [columns.join(','), ...lines].join('\r\n');
  }

  async function restore(file) {
    try {
      const { entries } = JSON.parse(await file.text());
      const fresh = entries.filter(e => /^[tbsm]-\d{8}-\d{6}-[a-z0-9]{6}$/.test(e.id) && !S.get(e.id));
      fresh.forEach(S.put);
      toast(`Restored ${fresh.length} missing entries`);
      render();
    } catch {
      toast('That file is not a Blotter backup.');
    }
  }

  function setupScreen() {
    const settings = C.settingsFrom(S.all());
    const rules = { ...settings, accountStart: { ...settings.accountStart } };
    const passcode = h('input', { type: 'password', autocomplete: 'current-password', maxlength: 200 });

    const numberField = (label, key) => textField(label, String(rules[key]), v => { rules[key] = v; }, { inputmode: 'decimal' });
    const toggle = (label, key) => {
      const b = button(label, () => { rules[key] = !rules[key]; b.setAttribute('aria-pressed', String(rules[key])); }, 'tick');
      b.setAttribute('aria-pressed', String(rules[key]));
      return b;
    };
    const saveSettings = (next, message) => {
      S.put(entryNow('s', next));
      toast(message);
      render();
    };
    const saveRules = () => {
      const next = { ...rules };
      for (const key of ['maxRisk', 'dailyMax', 'accountSize', 'halfRiskAt']) {
        next[key] = C.cash(next[key]);
        if (!(next[key] > 0)) return toast('Each rule needs a number above zero.');
      }
      saveSettings(next, 'Rules saved');
    };

    return [
      h('section', null,
        h('h2', null, 'Sync'),
        h('p', { id: 'sync-line' }, syncSentence()),
        h('label', { class: 'block field' }, h('span', null, 'Passcode'), passcode),
        h('p', { class: 'hint' }, 'Only the online version asks for this. It is the APP_PASSCODE you set in Vercel.'),
        h('div', { class: 'actions block' },
          button('Save passcode', () => {
            if (!passcode.value.trim()) return toast('Type the passcode first.');
            S.setPasscode(passcode.value.trim());
            passcode.value = '';
            S.sync();
          }, 'primary small'),
          button('Sync now', S.sync),
          S.hasPasscode() ? button('Forget passcode', () => { S.setPasscode(''); toast('Passcode removed from this device'); render(); }) : null)),
      h('section', null,
        h('h2', null, 'Your rules'),
        numberField('Most you risk on one trade, $', 'maxRisk'),
        numberField('Most you lose in a day, $', 'dailyMax'),
        numberField('Account size, $', 'accountSize'),
        numberField('Halve the risk cap at this drawdown, %', 'halfRiskAt'),
        h('div', { class: 'block' }, toggle('One trade a day', 'oneTradePerDay'), toggle('No Thursday trades', 'noThursday')),
        h('div', { class: 'block' }, button('Save rules', saveRules, 'primary'))),
      h('section', null,
        h('h2', null, 'New account'),
        h('p', { class: 'hint' }, 'When you start a fresh account, reset where drawdown is counted from.'),
        OPTIONS.account.map(([key, label]) => h('div', { class: 'line' },
          h('span', null, `${label}, counted from ${settings.accountStart[key] ? shortDay(settings.accountStart[key]) : 'the start'}`),
          button('Reset', () => {
            if (!confirm(`Count ${label.toLowerCase()} drawdown from today?`)) return;
            saveSettings({ ...settings, accountStart: { ...settings.accountStart, [key]: C.dayOf(new Date()) } }, 'Drawdown reset');
          })))),
      h('section', null,
        h('h2', null, 'Backup'),
        h('div', { class: 'actions block' },
          button('Download backup', () => download(`blotter-${C.dayOf(new Date())}.json`, 'application/json', JSON.stringify({ entries: S.all() }, null, 1))),
          button('Download spreadsheet', () => download(`blotter-${C.dayOf(new Date())}.csv`, 'text/csv', toCsv(newestFirst(S.trades()))))),
        h('label', { class: 'block field' }, h('span', null, 'Restore from a backup file'),
          h('input', { type: 'file', accept: '.json,application/json', onchange: e => e.target.files[0] && restore(e.target.files[0]) }))),
    ];
  }

  /* ---------- router ---------- */

  const currentRoute = () => {
    const [, screen = 'new', id = ''] = (location.hash || '#/new').split('/');
    return { screen, id };
  };

  function render() {
    const { screen, id } = currentRoute();
    const screens = { new: newScreen, tickets: ticketsScreen, t: () => ticketScreen(id), numbers: numbersScreen, setup: setupScreen };
    const build = screens[screen] || newScreen;
    view.replaceChildren(...[build()].flat(Infinity).filter(Boolean));
    const tab = screen === 't' ? 'tickets' : screen;
    document.querySelectorAll('nav a').forEach(a => {
      if (a.getAttribute('href') === `#/${tab}`) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  }

  // Do not rebuild a screen under someone's fingers while they are typing.
  const typing = () => view.contains(document.activeElement) && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName);

  window.addEventListener('hashchange', () => { editing = ''; render(); window.scrollTo(0, 0); });
  S.on('change', () => { if (!typing()) render(); });

  const syncButton = document.getElementById('sync');
  S.on('status', s => {
    syncButton.textContent = s.text;
    syncButton.dataset.kind = s.kind;
    const line = document.getElementById('sync-line');
    if (line) line.textContent = syncSentence();
  });
  syncButton.addEventListener('click', () => {
    const { kind } = S.status();
    if (kind === 'auth' || kind === 'error') location.hash = '#/setup';
    else S.sync();
  });

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
  render();
  S.sync();
})();
