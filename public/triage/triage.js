(() => {
  'use strict';
  const KEY = 'starryware.triage.v1';
  const LABELS = { now: 'Do it now', jira: 'Jira issue', forget: 'Forget it', timeout: 'Timed out' };

  let state = load();
  let tick = null;

  const $ = (id) => document.getElementById(id);
  const views = ['edit', 'ready', 'triage', 'done'];

  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && Array.isArray(s.ideas)) {
        s.ideas.forEach((i) => { if (i.decision === 'low' || i.decision === 'high') i.decision = 'jira'; });
        if (!(s.limitSec >= 30 && s.limitSec <= 300)) s.limitSec = 120;
        return s;
      }
    } catch (_) {}
    return { ideas: [], phase: 'edit', index: 0, startedAt: null, limitSec: 120 };
  }
  function save() { localStorage.setItem(KEY, JSON.stringify(state)); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  function show(phase) {
    state.phase = phase;
    save();
    views.forEach((v) => { $('view-' + v).hidden = v !== phase; });
    clearInterval(tick);
    if (phase === 'edit') renderList();
    if (phase === 'ready') {
      $('ready-count').textContent = plural(pending().length);
      $('limit-range').value = state.limitSec;
      showLimit();
    }
    if (phase === 'triage') renderIdea();
    if (phase === 'done') renderResults();
  }

  const pending = () => state.ideas.filter((i) => !i.decision);
  const plural = (n) => n + (n === 1 ? ' idea' : ' ideas');

  const fmt = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  function showLimit() { $('limit-label').textContent = fmt(state.limitSec); }

  function renderList() {
    $('ideas-text').value = state.ideas.map((i) => i.title).join('\n');
    syncHints();
  }
  function syncHints() {
    $('count-hint').textContent = plural(state.ideas.length);
    $('start-btn').disabled = state.ideas.length === 0;
  }
  function applyText() {
    const titles = $('ideas-text').value.split('\n').map((s) => s.trim()).filter(Boolean);
    const old = new Map();
    for (const i of state.ideas) { if (!old.has(i.title)) old.set(i.title, []); old.get(i.title).push(i); }
    state.ideas = titles.map((title) => {
      const prev = old.get(title);
      return (prev && prev.shift()) || { id: uid(), title, notes: '', decision: null };
    });
    save();
    syncHints();
  }
  $('ideas-text').addEventListener('input', applyText);
  $('limit-range').addEventListener('input', (e) => { state.limitSec = +e.target.value; save(); showLimit(); });

  function currentIdea() { return pending()[0]; }

  function renderIdea() {
    const idea = currentIdea();
    if (!idea) return show('done');
    const total = state.ideas.length;
    const done = total - pending().length;
    $('progress-text').textContent = `Idea ${done + 1} of ${total}`;
    $('progress-fill').style.width = (done / total * 100) + '%';
    $('idea-title').textContent = idea.title;
    $('idea-notes').textContent = idea.notes || '';
    if (!state.startedAt) { state.startedAt = Date.now(); save(); }
    updateTimer();
    tick = setInterval(updateTimer, 250);
  }

  function updateTimer() {
    const remaining = state.limitSec * 1000 - (Date.now() - state.startedAt);
    const el = $('timer');
    const abs = Math.abs(remaining);
    const m = Math.floor(abs / 60000);
    const s = Math.floor((abs % 60000) / 1000);
    el.textContent = (remaining < 0 ? '+' : '') + `${m}:${String(s).padStart(2, '0')}`;
    el.classList.toggle('warn', remaining <= 30000 && remaining > 0);
    el.classList.toggle('over', remaining <= 0);
    if (remaining <= 0) { failSound(); decide('timeout'); }
  }

  let audio = null;
  function failSound() {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      const t0 = audio.currentTime;
      [[311, 0], [233, 0.22]].forEach(([f, dt]) => {
        const o = audio.createOscillator(), g = audio.createGain();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(f, t0 + dt);
        o.frequency.linearRampToValueAtTime(f * 0.85, t0 + dt + 0.4);
        g.gain.setValueAtTime(0.0001, t0 + dt);
        g.gain.exponentialRampToValueAtTime(0.25, t0 + dt + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.45);
        o.connect(g).connect(audio.destination);
        o.start(t0 + dt);
        o.stop(t0 + dt + 0.5);
      });
    } catch (_) {}
  }

  function decide(decision) {
    const idea = currentIdea();
    if (!idea) return;
    idea.decision = decision;
    state.startedAt = null;
    save();
    clearInterval(tick);
    renderIdea();
  }

  function resultsText() {
    return ['now', 'jira', 'forget', 'timeout'].filter((k) => k !== 'timeout' || state.ideas.some((i) => i.decision === k)).map((k) => {
      const items = state.ideas.filter((i) => i.decision === k);
      return `${LABELS[k]}:\n` + (items.length ? items.map((i) => `- ${i.title}`).join('\n') : '- (none)');
    }).join('\n\n');
  }

  function renderResults() {
    const box = $('results');
    box.replaceChildren();
    for (const k of ['now', 'jira', 'forget', 'timeout']) {
      if (k === 'timeout' && !state.ideas.some((i) => i.decision === k)) continue;
      const group = document.createElement('div');
      group.className = 'result-group';
      const h = document.createElement('h2');
      h.textContent = LABELS[k];
      const ul = document.createElement('ul');
      const items = state.ideas.filter((i) => i.decision === k);
      for (const i of items) {
        const li = document.createElement('li');
        li.textContent = i.title;
        ul.append(li);
      }
      if (!items.length) { const li = document.createElement('li'); li.className = 'muted'; li.textContent = 'None'; ul.append(li); }
      group.append(h, ul);
      box.append(group);
    }
  }

  $('start-btn').addEventListener('click', () => show('ready'));
  $('back-btn').addEventListener('click', () => show('edit'));
  $('begin-btn').addEventListener('click', () => { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch (_) {} state.startedAt = null; show('triage'); });
  document.querySelectorAll('[data-decision]').forEach((b) =>
    b.addEventListener('click', () => decide(b.dataset.decision)));

  document.addEventListener('keydown', (e) => {
    if (state.phase !== 'triage' || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = { 1: 'forget', 2: 'jira', 3: 'now' }[e.key];
    if (k) decide(k);
  });

  $('copy-btn').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(resultsText()); $('copy-btn').textContent = 'Copied ✓'; }
    catch (_) { $('copy-btn').textContent = 'Copy failed'; }
    setTimeout(() => { $('copy-btn').textContent = 'Copy as text'; }, 1500);
  });
  $('reset-btn').addEventListener('click', () => {
    state.ideas.forEach((i) => { i.decision = null; });
    state.startedAt = null;
    show('edit');
  });
  $('clear-btn').addEventListener('click', () => {
    if (!confirm('Delete all ideas and results?')) return;
    state = { ideas: [], phase: 'edit', index: 0, startedAt: null, limitSec: state.limitSec };
    show('edit');
  });

  // Always open on "Ready to triage" (or the editor if there's nothing to triage).
  if (state.ideas.length && !pending().length) state.ideas.forEach((i) => { i.decision = null; });
  state.startedAt = null;
  show(state.ideas.length ? 'ready' : 'edit');
})();
