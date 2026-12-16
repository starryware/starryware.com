(() => {
  'use strict';
  const TITLE_LIMIT = 60;
  const BODY_LINE_LIMIT = 72;

  const ok = () => ({ success: true });
  const fail = (message) => ({ success: false, message });

  function validateSpacing(title) {
    if (/\s{2,}/.test(title)) return fail('Multiple consecutive spaces detected.');
    return ok();
  }
  function validateShortTitle(shortTitle) {
    if (shortTitle.length > TITLE_LIMIT)
      return fail(`${shortTitle.length} characters, limit is ${TITLE_LIMIT} (excluding Jira ticket and pull request): "${shortTitle}"`);
    return ok();
  }
  function validateBodyBlankLine(bodyLines) {
    if (bodyLines.length > 0 && bodyLines[0].trim() !== '')
      return fail('The body must start with a blank line after the title.');
    return ok();
  }
  function validateBodyLineLength(bodyLines) {
    const longLine = bodyLines.find((l) => l.length > BODY_LINE_LIMIT);
    if (longLine) return fail(`Line is ${longLine.length} characters, limit is ${BODY_LINE_LIMIT}: "${longLine}"`);
    return ok();
  }
  function validateBodyDoesNotContain(bodyLines, forbidden) {
    const line = bodyLines.find((l) => l.includes(forbidden));
    if (line) return fail(`Body repeats the ticket "${forbidden}": "${line}"`);
    return ok();
  }
  function validateNoMergeMessages(bodyLines) {
    const pattern = /^\s*\*?\s*merged?\b.*\binto\b.+/i;
    const line = bodyLines.find((l) => pattern.test(l));
    if (line) return fail(`Body contains a merge message: "${line}"`);
    return ok();
  }
  function validateNoConcatenatedCommits(bodyLines) {
    const bullet = /^\s*([*\-•])\s+.+/;
    let count = 0;
    for (let i = 0; i < bodyLines.length - 1; i++)
      if (bullet.test(bodyLines[i]) && bodyLines[i + 1].trim() === '') count++;
    if (count >= 3) return fail('Body looks like several commits concatenated (bullets separated by blank lines).');
    return ok();
  }

  const TITLE_REGEX = /^(?<jiraTicket>[A-Z]+-\d+)\s(?<shortTitle>[^\n]+)\s\(pull request #(?<prId>\d+)\)$/;

  // Returns [{name, result|null}] where null means skipped, plus parsed groups.
  function runChecks(message) {
    const lines = message.trim().split('\n');
    const title = lines[0] || '';
    const bodyLines = lines.slice(1);
    const match = TITLE_REGEX.exec(title);
    const names = [
      'Title format', 'Single spaces in title', `Short title ≤ ${TITLE_LIMIT} characters`,
      'Blank line after title', `Body lines ≤ ${BODY_LINE_LIMIT} characters`,
      'Body does not repeat the ticket', 'No merge messages', 'Not a concatenation of commits',
    ];
    if (!match) {
      return {
        groups: null,
        checks: names.map((name, i) => ({
          name,
          result: i === 0 ? fail('Must match "<JIRA-TICKET> <short title> (pull request #<id>)".') : null,
        })),
      };
    }
    const g = match.groups;
    const results = [
      ok(), validateSpacing(title), validateShortTitle(g.shortTitle), validateBodyBlankLine(bodyLines),
      validateBodyLineLength(bodyLines), validateBodyDoesNotContain(bodyLines, g.jiraTicket),
      validateNoMergeMessages(bodyLines), validateNoConcatenatedCommits(bodyLines),
    ];
    return { groups: g, checks: names.map((name, i) => ({ name, result: results[i] })) };
  }

  function wrapParagraph(text, width) {
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length === 0) return [''];
    const lines = [];
    let cur = '';
    for (const word of words) {
      if (!cur.length) { cur = word; continue; }
      if ((cur + ' ' + word).length <= width) cur += ' ' + word;
      else { lines.push(cur); cur = word; }
    }
    if (cur.length) lines.push(cur);
    return lines;
  }

  function rewrapCommitBody(message, width) {
    const normalized = message.replace(/\r\n/g, '\n');
    const lines = normalized.split('\n');
    const title = lines[0];
    const bodyLines = lines.slice(1);
    if (bodyLines.length === 0) return normalized;

    const sigIndex = bodyLines.findIndex((l) => /^\s*Approved-By:/i.test(l));
    const rewrapLines = sigIndex === -1 ? bodyLines : bodyLines.slice(0, sigIndex);
    const signatureTail = sigIndex === -1 ? [] : bodyLines.slice(sigIndex);

    const LIST_ITEM = /^(\s*)([*\-•]|\d+[.)])\s+(.*)$/;
    const blocks = [];
    let cur = null;
    const flush = () => { if (cur) { blocks.push(cur); cur = null; } };
    for (const line of rewrapLines) {
      const item = LIST_ITEM.exec(line);
      if (line.trim() === '') {
        flush();
        blocks.push({ type: 'blank' });
      } else if (item) {
        flush();
        cur = { type: 'item', prefix: item[1] + item[2] + ' ', text: item[3].trim() };
      } else if (cur && (cur.type === 'para' || /^\s/.test(line))) {
        cur.text += ' ' + line.trim();
      } else {
        flush();
        cur = { type: 'para', prefix: '', text: line.trim() };
      }
    }
    flush();

    const wrapped = [];
    for (const b of blocks) {
      if (b.type === 'blank') { wrapped.push(''); continue; }
      const hang = ' '.repeat(b.prefix.length);
      wrapParagraph(b.text, Math.max(width - b.prefix.length, 10))
        .forEach((l, i) => wrapped.push((i === 0 ? b.prefix : hang) + l));
    }
    if (!signatureTail.length) while (wrapped.length && wrapped[wrapped.length - 1] === '') wrapped.pop();

    const final = [title, ...wrapped];
    if (signatureTail.length) final.push(...signatureTail);
    return final.join('\n');
  }

  // --- UI ---
  const $ = (id) => document.getElementById(id);
  const msgBox = $('msg');

  function renderMeta() {
    const text = msgBox.value.trim();
    const meta = $('meta');
    meta.replaceChildren();
    if (!text) return;
    const lines = text.split('\n');
    const m = TITLE_REGEX.exec(lines[0]);
    const longest = Math.max(0, ...lines.slice(1).map((l) => l.length));
    const part = (label, n, limit) => {
      const s = document.createElement('span');
      s.textContent = `${label} ${n}/${limit}`;
      if (n > limit) s.className = 'over';
      return s;
    };
    if (m) meta.append(part('Short title', m.groups.shortTitle.length, TITLE_LIMIT));
    else meta.append(document.createTextNode('Short title —'));
    meta.append(document.createTextNode('  ·  '), part('Longest body line', longest, BODY_LINE_LIMIT));
  }

  function renderResult() {
    const out = $('out');
    const text = msgBox.value.trim();
    renderMeta();
    if (!text) { out.hidden = true; return; }
    const { checks } = runChecks(text);
    const failed = checks.filter((c) => c.result && !c.result.success).length;
    out.hidden = false;
    out.className = 'result ' + (failed ? 'bad' : 'ok');
    $('summary').textContent = failed ? `${failed} of ${checks.length} checks failed` : 'All checks passed';
    const ul = $('checks');
    ul.replaceChildren();
    for (const c of checks) {
      const li = document.createElement('li');
      const icon = document.createElement('span');
      icon.className = 'icon';
      const body = document.createElement('span');
      body.textContent = c.name;
      if (!c.result) { li.className = 'skip'; icon.textContent = '–'; }
      else if (c.result.success) { li.className = 'pass'; icon.textContent = '✓'; }
      else {
        li.className = 'fail'; icon.textContent = '✗';
        const d = document.createElement('span');
        d.className = 'detail';
        d.textContent = c.result.message;
        body.append(d);
      }
      li.append(icon, body);
      ul.append(li);
    }
  }

  let timer = null;
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(renderResult, 250);
  }

  function flash(message, good) {
    const out = $('out');
    out.hidden = false;
    out.className = 'result ' + (good ? 'ok' : 'bad');
    $('summary').textContent = message;
    $('checks').replaceChildren();
    setTimeout(renderResult, 1500);
  }

  async function copyText(text) {
    if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
    const h = document.createElement('textarea');
    h.value = text;
    h.setAttribute('readonly', '');
    h.style.cssText = 'position:absolute;left:-9999px';
    document.body.append(h);
    h.select();
    try { if (!document.execCommand('copy')) throw new Error('copy failed'); }
    finally { h.remove(); }
  }

  $('rewrap').addEventListener('click', () => {
    if (!msgBox.value.trim()) return;
    msgBox.value = rewrapCommitBody(msgBox.value, BODY_LINE_LIMIT);
    renderResult();
  });
  $('run').addEventListener('click', renderResult);
  $('copy').addEventListener('click', async () => {
    if (!msgBox.value.trim()) return;
    try { await copyText(msgBox.value); flash('Copied to clipboard', true); }
    catch (e) { flash('Failed to copy: ' + (e.message || ''), false); }
  });
  msgBox.addEventListener('input', schedule);
})();
