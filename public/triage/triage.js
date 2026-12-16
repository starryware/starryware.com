(() => {
  'use strict';
  const KEY = 'starryware.triage.v1';
  const LIMIT_MS = 2 * 60 * 1000;
  const LABELS = { now: 'Do it now', jira: 'Jira issue', forget: 'Forget it' };

  let state = load();
  let tick = null;

  const $ = (id) => document.getElementById(id);
  const views = ['edit', 'ready', 'triage', 'done'];

  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && Array.isArray(s.ideas)) {
        s.ideas.forEach((i) => { if (i.decision === 'low' || i.decision === 'high') i.decision = 'jira'; });
        return s;
      }
    } catch (_) {}
    return { ideas: [], phase: 'edit', index: 0, startedAt: null };
  }
  function save() { localStorage.setItem(KEY, JSON.stringify(state)); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  function show(phase) {
    state.phase = phase;
    save();
    views.forEach((v) => { $('view-' + v).hidden = v !== phase; });
    clearInterval(tick);
    if (phase === 'edit') renderList();
    if (phase === 'ready') $('ready-count').textContent = plural(pending().length);
    if (phase === 'triage') renderIdea();
    if (phase === 'done') renderResults();
  }

  const pending = () => state.ideas.filter((i) => !i.decision);
  const plural = (n) => n + (n === 1 ? ' idea' : ' ideas');

  function renderList() {
    const ul = $('idea-list');
    ul.replaceChildren();
    for (const idea of state.ideas) {
      const li = document.createElement('li');
      const body = document.createElement('div');
      const t = document.createElement('div');
      t.className = 't';
      t.textContent = idea.title;
      body.append(t);
      if (idea.notes) {
        const n = document.createElement('div');
        n.className = 'n';
        n.textContent = idea.notes;
        body.append(n);
      }
      const del = document.createElement('button');
      del.textContent = '✕';
      del.title = 'Delete';
      del.addEventListener('click', () => {
        state.ideas = state.ideas.filter((i) => i.id !== idea.id);
        save();
        renderList();
      });
      li.append(body, del);
      ul.append(li);
    }
    $('empty-hint').hidden = state.ideas.length > 0;
    $('start-btn').disabled = state.ideas.length === 0;
  }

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
    const remaining = LIMIT_MS - (Date.now() - state.startedAt);
    const el = $('timer');
    const abs = Math.abs(remaining);
    const m = Math.floor(abs / 60000);
    const s = Math.floor((abs % 60000) / 1000);
    el.textContent = (remaining < 0 ? '+' : '') + `${m}:${String(s).padStart(2, '0')}`;
    el.classList.toggle('warn', remaining <= 30000 && remaining > 0);
    el.classList.toggle('over', remaining <= 0);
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
    return ['now', 'jira', 'forget'].map((k) => {
      const items = state.ideas.filter((i) => i.decision === k);
      return `${LABELS[k]}:\n` + (items.length ? items.map((i) => `- ${i.title}`).join('\n') : '- (none)');
    }).join('\n\n');
  }

  function renderResults() {
    const box = $('results');
    box.replaceChildren();
    for (const k of ['now', 'jira', 'forget']) {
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

  $('add-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const title = $('add-title').value.trim();
    if (!title) return;
    state.ideas.push({ id: uid(), title, notes: $('add-notes').value.trim(), decision: null });
    save();
    $('add-title').value = '';
    $('add-notes').value = '';
    $('add-title').focus();
    renderList();
  });

  $('start-btn').addEventListener('click', () => show('ready'));
  $('back-btn').addEventListener('click', () => show('edit'));
  $('begin-btn').addEventListener('click', () => { state.startedAt = null; show('triage'); });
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
    state = { ideas: [], phase: 'edit', index: 0, startedAt: null };
    show('edit');
  });

  show(views.includes(state.phase) ? state.phase : 'edit');
})();
