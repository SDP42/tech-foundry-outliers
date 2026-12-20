// Cartograph agent panel. Runs inside a VS Code webview; talks to the host via postMessage.
(() => {
  const vscode = acquireVsCodeApi();
  const $ = sel => document.querySelector(sel);
  const feed = $('#feed'), input = $('#input'), sendBtn = $('#send'), dot = $('#dot'), modelEl = $('#model'), hint = $('#hint'), menu = $('#mentions');
  const ICON = { context_pack: '◈', read_file: '▤', search_code: '⌕', declare_plan: '☰', propose_edit: '✎', create_file: '＋', find_symbol: 'ƒ', co_changed_files: '⇄', list_dir: '▸', run_command: '›_', submit_changeset: '✓' };
  const tools = new Map(), plan = { el: null, steps: [] };
  let turnEl = null, answerEl = null, answerText = '', busy = false, threads = new Map();

  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Tiny, safe markdown: fenced code, inline code, bold, paragraphs. Escapes first, so no HTML injection.
  function md(src) {
    const parts = esc(src).split(/```(?:\w+)?\n?([\s\S]*?)(?:```|$)/g);
    return parts.map((p, i) => i % 2 ? `<pre><code>${p}</code></pre>`
      : p.split(/\n{2,}/).map(par => par.trim() ? `<p>${par.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>')}</p>` : '').join('')).join('');
  }
  const add = (html, cls) => { const el = document.createElement('div'); if (cls) el.className = cls; el.innerHTML = html; (turnEl || feed).appendChild(el); scroll(); return el; };
  // Follow the bottom unless the user scrolled up to read; approvals always come into view.
  let stick = true;
  feed.addEventListener('scroll', () => { stick = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 48; });
  const scroll = force => { if (stick || force) { feed.scrollTop = feed.scrollHeight; stick = true; } };
  function shortArgs(name, raw) {
    let a; try { a = JSON.parse(raw || '{}'); } catch { return raw; }
    return a.path ?? a.query ?? a.command ?? a.name ?? a.summary ?? (a.steps ? `${a.steps.length} steps` : Object.values(a)[0] ?? '');
  }

  function setBusy(b) {
    busy = b;
    sendBtn.textContent = b ? 'Stop' : 'Send';
    sendBtn.className = b ? 'primary stop' : 'primary';
    sendBtn.title = b ? 'Stop (Esc)' : 'Send (Enter)';
    dot.className = 'dot ' + (b ? 'busy' : dot.dataset.online);
    hint.textContent = b ? 'Working… Esc to stop. Nothing touches your files until you approve.' : '@ to mention a file · Enter to send · Shift+Enter for a new line';
  }

  function finishAnswer() { if (answerEl) { answerEl.classList.remove('caret'); answerEl = null; answerText = ''; } }

  const handlers = {
    state(m) { modelEl.textContent = (m.model || 'no model').split('/').pop(); modelEl.title = 'Models, in order: ' + m.chain.join(' → '); dot.dataset.online = m.trueforge; setBusy(m.busy); },
    user(m) {
      feed.querySelector('.empty')?.remove();
      turnEl = null;
      add(esc(m.text).replace(/(^|\s)@([\w./-]+)/g, '$1<span class="mention">@$2</span>'), 'msg-user');
      turnEl = add('', 'turn'); setBusy(true);
    },
    turnStart(m) { add(`<span>⇢ ${esc(m.model)}</span><button class="link" data-act="session">TrueForge session ↗</button>`, 'turn-meta'); },
    delta(m) {
      if (!answerEl) { answerEl = add('', 'answer caret'); }
      answerText += m.text; answerEl.innerHTML = md(answerText); scroll();
    },
    toolCall({ call }) {
      if (tools.has(call.id)) return;
      finishAnswer();
      const el = document.createElement('details');
      el.className = 'tool' + (call.threadId && call.threadId !== 'main' ? ' scout' : '');
      el.innerHTML = `<summary><span class="ico">${ICON[call.name] ?? '•'}</span><span class="name">${esc(call.name)}</span><span class="arg">${esc(shortArgs(call.name, call.args))}</span><span class="st run"></span></summary><pre>${esc(call.args)}</pre>`;
      (turnEl || feed).appendChild(el); tools.set(call.id, el); scroll();
    },
    toolResult(m) {
      const el = tools.get(m.id); if (!el) return;
      const st = el.querySelector('.st'); st.className = 'st ' + (m.isError ? 'err' : 'ok'); st.textContent = m.isError ? '✕' : '✓';
      el.querySelector('pre').textContent += '\n\n── result ──\n' + m.result.slice(0, 4000);
    },
    thread(m) {
      if (m.status === 'running') threads.set(m.threadId, add(`<span class="ico">⟡</span> scout <b>${esc(m.title)}</b> <span class="st">exploring…</span>`, 'thread'));
      else { const el = threads.get(m.threadId); if (el) el.querySelector('.st').textContent = m.status === 'done' ? 'reported back ✓' : 'failed ✕'; }
    },
    plan(m) {
      plan.steps = m.steps.map(s => ({ ...s, done: false }));
      plan.el = plan.el && plan.el.isConnected ? plan.el : add('', 'plan');
      renderPlan();
    },
    staged(m) { const s = plan.steps.find(s => m.file.endsWith(s.file) || s.file.endsWith(m.file)); if (s) { s.done = true; renderPlan(); } },
    approval({ approval: a }) {
      finishAnswer();
      const files = a.files?.length ? `<ul class="files">${a.files.map(f => `<li><button class="link p" data-act="diff" data-path="${esc(f.path)}" title="Open the per-hunk diff">${esc(f.path)}</button>${f.isNew ? '<span class="new">new</span>' : ''}<span class="add">+${f.added}</span><span class="del">−${f.removed}</span></li>`).join('')}</ul>` : '';
      const title = a.tool === 'submit_changeset' ? `Review changeset · ${a.files?.length ?? 0} file(s) · accept or reject each hunk in the diffs` : `Approve ${esc(a.tool)}?`;
      const el = add(`<h4>${title}</h4><div>${md(a.summary)}</div>${files}<div class="actions"><button class="primary" data-act="allow" data-id="${esc(a.id)}">${a.tool === 'submit_changeset' ? 'Apply accepted hunks' : 'Allow'}</button><button class="secondary" data-act="deny" data-id="${esc(a.id)}">${a.tool === 'submit_changeset' ? 'Discard' : 'Deny'}</button></div>`, 'approval');
      el.dataset.id = a.id;
      scroll(true);
    },
    approvalResolved(m) {
      const el = [...feed.querySelectorAll('.approval')].find(e => e.dataset.id === m.id); if (!el) return;
      el.classList.add('resolved');
      el.querySelector('.actions').outerHTML = `<div class="verdict ${m.allow ? 'add' : 'del'}">${m.allow ? '✓ Applied. Use “Cartograph: Undo Last Applied Changeset” to revert.' : '✕ Discarded. Nothing was written.'}</div>`;
    },
    relay(m) { add(esc(m.text), 'banner ' + m.kind); },
    done(m) {
      finishAnswer();
      feed.querySelectorAll('.tool .st.run').forEach(s => { s.className = 'st'; s.textContent = '–'; });
      const meta = [m.seconds ? `${m.seconds.toFixed(1)}s` : '', m.tokens ? `${m.tokens.toLocaleString()} tokens` : '', m.costUsd ? `$${m.costUsd.toFixed(4)}` : ''].filter(Boolean).join(' · ');
      if (m.status === 'done') add(`✓ Done${meta ? ' · ' + meta : ''}`, 'banner done');
      else add(esc(m.text || m.status), 'banner ' + m.status);
      turnEl = null; setBusy(false);
    },
    files(m) { renderMentions(m.files); },
    atlas(m) {
      const el = document.getElementById('atlas');
      el.textContent = m.status === 'indexing' ? 'Mapping files…' : `${m.files} files mapped`;
      el.title = m.status === 'ready' ? `${m.chunks} symbols and ${m.commits} commits indexed in ${m.ms} ms` : '';
    },
    ledger({ ledger: l }) {
      finishAnswer();
      const pct = Math.min(100, Math.round(l.used / l.budget * 100));
      const tierName = { full: 'full code', outline: 'signatures', stub: 'path only' };
      const row = it => `<li class="t-${it.tier}"><span class="tier" title="${tierName[it.tier]}">${it.tier === 'full' ? '■' : it.tier === 'outline' ? '◧' : '□'}</span><span class="p mono">${esc(it.file)}</span><span class="tok mono">${it.tokens.toLocaleString()}</span><span class="chips">${it.reasons.map(r => `<b class="k-${esc(r.kind)}">${esc(r.label)}</b>`).join('')}</span></li>`;
      const top = l.items.slice(0, 5).map(row).join('');
      const rest = l.items.slice(5, 14);
      const stubs = Math.max(0, l.items.length - 14);
      const more = rest.length ? `<details class="more"><summary>Show ${rest.length} more ranked files${stubs ? ` (+${stubs} path stubs)` : ''}</summary><ul>${rest.map(row).join('')}</ul></details>` : '';
      const miss = l.nearMisses.length ? `<div class="miss">Left out: ${l.nearMisses.map(n => `<span class="mono">${esc(n.file)}</span>`).join(', ')}</div>` : '';
      const card = add(`<div class="lh"><span>Context ledger</span><span class="mono">${l.used.toLocaleString()} / ${l.budget.toLocaleString()} tokens</span></div>
        <div class="lbar"><i></i></div>
        <div class="lq">“${esc(l.query.slice(0, 120))}${l.query.length > 120 ? '…' : ''}” · searched ${l.stats.files} files, ${l.stats.commits} commits in ${l.stats.ms} ms</div>
        <ul>${top}</ul>${more}${miss}`, 'ledger');
      requestAnimationFrame(() => card.querySelector('.lbar i').style.setProperty('width', pct + '%'));
    },
  };

  function renderPlan() {
    plan.el.innerHTML = `<h4>Plan</h4><ul>${plan.steps.map(s => `<li class="${s.done ? 'done' : ''}"><span class="box">${s.done ? '☑' : '☐'}</span><span><span class="mono">${esc(s.file)}</span> <span class="why">— ${esc(s.why)}</span></span></li>`).join('')}</ul>`;
  }

  // ── @-mention autocomplete ──
  let menuSel = 0;
  function mentionQuery() {
    const upto = input.value.slice(0, input.selectionStart);
    const m = upto.match(/(?:^|\s)@([\w./-]*)$/);
    return m ? m[1] : null;
  }
  function renderMentions(files) {
    if (!files.length || mentionQuery() === null) { menu.classList.remove('open'); return; }
    menuSel = 0;
    menu.innerHTML = files.map((f, i) => `<div data-file="${esc(f)}" class="${i === 0 ? 'sel' : ''}">${esc(f)}</div>`).join('');
    menu.classList.add('open');
  }
  function pickMention(file) {
    const pos = input.selectionStart, before = input.value.slice(0, pos).replace(/@([\w./-]*)$/, '@' + file + ' ');
    input.value = before + input.value.slice(pos); input.selectionStart = input.selectionEnd = before.length;
    menu.classList.remove('open'); input.focus();
  }
  menu.addEventListener('mousedown', e => { const f = e.target.closest('[data-file]'); if (f) { e.preventDefault(); pickMention(f.dataset.file); } });

  // ── composer ──
  function submit() {
    if (busy) { vscode.postMessage({ type: 'cancel' }); return; }
    const text = input.value.trim(); if (!text) return;
    vscode.postMessage({ type: 'send', text }); input.value = ''; autosize();
  }
  function autosize() { input.style.height = 'auto'; input.style.height = Math.min(160, input.scrollHeight) + 'px'; }
  input.addEventListener('input', () => { autosize(); const q = mentionQuery(); if (q === null) menu.classList.remove('open'); else vscode.postMessage({ type: 'listFiles', query: q }); });
  input.addEventListener('keydown', e => {
    if (menu.classList.contains('open')) {
      const items = [...menu.children];
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[menuSel]?.classList.remove('sel'); menuSel = (menuSel + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length; items[menuSel]?.classList.add('sel'); items[menuSel]?.scrollIntoView({ block: 'nearest' }); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickMention(items[menuSel].dataset.file); return; }
      if (e.key === 'Escape') { menu.classList.remove('open'); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
    if (e.key === 'Escape' && busy) vscode.postMessage({ type: 'cancel' });
  });
  sendBtn.addEventListener('click', submit);
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'session') vscode.postMessage({ type: 'openSession' });
    if (b.dataset.act === 'diff') vscode.postMessage({ type: 'openDiff', path: b.dataset.path });
    if (b.dataset.act === 'allow' || b.dataset.act === 'deny') {
      b.parentElement.querySelectorAll('button').forEach(x => (x.disabled = true));
      vscode.postMessage({ type: 'approve', id: b.dataset.id, allow: b.dataset.act === 'allow' });
    }
    if (b.dataset.act === 'example') { input.value = b.textContent; input.focus(); autosize(); }
  });

  window.addEventListener('message', e => handlers[e.data?.type]?.(e.data));
  vscode.postMessage({ type: 'ready' });
})();
