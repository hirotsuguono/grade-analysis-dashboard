/* 会議の記録: a floating, non-modal memo panel on every tab, and the 会議の記録 tab that gathers memos into meeting records.
   Uses globals from script.js (data, ui, markDirty, localDateString, activeDataToken, confirmThen). */
(function () {
  'use strict';
  const core = window.GD_MEETING;
  const byId = id => document.getElementById(id);
  if (!core || !byId('panel-meeting')) return;
  const confirmThenSafe = (text, options, proceed) => typeof confirmThen === 'function'
    ? confirmThen(text, options, proceed) : (confirm(text) ? proceed() : undefined);
  const fields = { date: 'meetingDate', title: 'meetingTitle', participants: 'meetingParticipants',
    discussion: 'meetingDiscussion', policy: 'meetingPolicy', todo: 'meetingTodo' };
  let state = { signature: null, recordId: null, filter: 'all', memoId: null, loadedEdit: false, editingMemoId: null };
  const memos = () => data?.meetingMemos || [];
  const records = () => data?.meetingRecords || [];
  const current = () => records().find(r => r.id === state.recordId);
  const stamp = () => new Date().toISOString();
  const newId = prefix => prefix + (globalThis.crypto?.randomUUID?.() || Date.now() + '-' + Math.random().toString(16).slice(2));
  const message = text => { byId('meetingStatus').textContent = text; };
  const input = () => Object.fromEntries(Object.entries(fields).map(([k, id]) => [k, byId(id).value]));
  function element(tag, text, className) {
    const el = document.createElement(tag); if (text !== undefined) el.textContent = text;
    if (className) el.className = className; return el;
  }
  function button(text, label, action, kind = 'btn btn-ghost btn-sm') {
    const b = element('button', text, kind); b.type = 'button'; b.onclick = action;
    if (label) b.setAttribute('aria-label', label);
    return b;
  }
  const recordName = r => `${core.formatDate(r.date) || '日付なし'} ${r.title.trim() || '（会議名なし）'}`;

  /* ---------- 今の画面と絞り込み条件 ---------- */
  function labelText(select) {
    const label = select.closest('label');
    if (!label) return select.getAttribute('aria-label') || '';
    const text = [...label.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
    return text.replace(/（[XY]）$/, '');
  }
  function captureContext() {
    const tab = typeof ui === 'object' && ui.tab ? ui.tab : '';
    const tabButton = [...document.querySelectorAll('.tab-btn')].find(b => b.dataset.tab === tab);
    const parts = [tabButton?.textContent.trim() || '画面'];
    const panel = byId('panel-' + tab);
    if (panel && tab !== 'meeting') {
      // Filters live in the panel's own toolbar (or the side column of 個人推移); input forms elsewhere are skipped.
      const selects = [...panel.querySelectorAll(':scope > .toolbar select, :scope > .metric-view > .toolbar select, .toolbar-col select')]
        .filter(s => !s.disabled && !s.closest('[hidden]') && s.selectedIndex >= 0);
      // Keep the line short: Tier is added only when one Tier is chosen (its option already reads "Tier 3（…）"),
      // and the test deciding Tiers only when it was picked by hand.
      const tierSel = panel.querySelector('#metTier');
      const tierChosen = tierSel && !tierSel.disabled && tierSel.value !== 'all';
      for (const select of selects.slice(0, 6)) {
        if (select.id === 'metTier' && !tierChosen) continue;
        if (select.id === 'metTierTest' && (!tierChosen || select.value === '')) continue;
        const value = select.options[select.selectedIndex]?.textContent.trim();
        if (!value) continue;
        const name = select.id === 'metTier' ? '' : labelText(select);
        parts.push(name ? `${name}：${value}` : value);
      }
      if (tab === 'trend' && ui.trendSelected?.size) {
        const names = [...ui.trendSelected].map(id => data.students.find(s => s.id === id)?.name).filter(Boolean);
        if (names.length) parts.push('生徒：' + names.slice(0, 3).join('、') + (names.length > 3 ? ` ほか${names.length - 3}名` : ''));
      }
    }
    return { tab: tab.slice(0, 50), context: parts.join('／').slice(0, core.MAX_CONTEXT) };
  }

  /* ---------- 浮かせたメモ欄（モーダルにしない。開いたまま画面を操作できる） ---------- */
  // view: 'closed' (only the launcher), 'open' (the panel), 'minimized' (launcher, draft kept).
  // On the 会議の記録 tab neither is shown: memos are gathered there, not written. The view and draft are kept.
  let view = 'closed', statusTimer = null;
  const panel = () => byId('meetingMemoPanel'), launcher = () => byId('meetingMemoBtn'), memoText = () => byId('meetingMemoText');
  const memoStatus = text => { byId('meetingMemoStatus').textContent = text; };
  const hasDraft = () => !!memoText().value.trim();
  function liveContext() {
    if (view !== 'open') return;
    const memo = state.memoId ? memos().find(m => m.id === state.memoId) : null;
    byId('meetingMemoLive').textContent = memo
      ? `編集中のメモ：${core.formatDateTime(memo.createdAt)}　${memo.context || ''}`
      : `この画面の条件：${captureContext().context}`;
  }
  // Keeps the app's notices above the panel, or above the launcher where it floats (narrow screens).
  function updateOffset() {
    const main = byId('appMain'), shown = view === 'open' ? panel() : launcher();
    const floating = shown && getComputedStyle(shown).position === 'fixed';
    const height = main && !main.hidden && floating && !shown.hidden ? shown.getBoundingClientRect().height : 0;
    document.documentElement.style.setProperty('--meeting-memo-offset', height ? Math.ceil(height + 12) + 'px' : '0px');
    document.body.classList.toggle('meeting-memo-open', view === 'open');
  }
  function setView(next) {
    view = next;
    const onMeeting = typeof ui === 'object' && ui.tab === 'meeting';
    panel().hidden = view !== 'open' || onMeeting;
    // 上部にあるときは出したままにし、もう一度押すとしまえる。右下に浮かぶ狭い画面では、開いたメモ欄に場所をゆずる
    launcher().hidden = onMeeting || (view === 'open' && getComputedStyle(launcher()).position === 'fixed');
    launcher().setAttribute('aria-expanded', String(view === 'open'));
    const draft = view !== 'open' && hasDraft();
    launcher().classList.toggle('has-draft', draft);
    launcher().setAttribute('aria-label', draft ? 'メモ（書きかけあり）を開く' : view === 'open' ? 'メモをしまう' : 'メモを開く');
    liveContext(); updateOffset();
  }
  function openMemo(memoId) {
    if (!data) return;
    const memo = memoId ? memos().find(m => m.id === memoId) : null;
    if (memoId && !memo) return;
    const load = () => {
      state.memoId = memo?.id || null;
      if (memo) memoText().value = memo.text;
      else if (state.loadedEdit) memoText().value = '';
      state.loadedEdit = !!memo;
      byId('meetingMemoPanelTitle').textContent = memo ? 'メモを編集' : 'メモ';
      byId('meetingMemoSave').textContent = memo ? '更新' : '保存';
      memoStatus(!memo && memos().length >= core.MAX_MEMOS ? `メモは最大${core.MAX_MEMOS}件です。不要なメモを削除してください。` : '');
      setView('open'); memoText().focus();
    };
    // Loading another memo would replace unsaved text, so ask first.
    const replacing = memo && hasDraft() && state.memoId !== memo.id && memoText().value !== memo.text;
    if (replacing) return confirmThenSafe('メモ欄の書きかけを破棄して、このメモを編集しますか？', { title: '書きかけのメモがあります', okLabel: '破棄して編集', tone: 'warning' }, load);
    load();
  }
  function saveMemo(event) {
    event.preventDefault();
    if (!data) return;
    // A memo opened for editing may be gone after another JSON was opened; save the text as a new memo then.
    if (state.memoId && !memos().some(m => m.id === state.memoId)) state.memoId = null;
    const text = memoText().value, edited = !!state.memoId;
    try {
      if (edited) core.updateMemo(data, state.memoId, text, stamp());
      else {
        if (memos().length >= core.MAX_MEMOS) throw new Error(`メモは最大${core.MAX_MEMOS}件です。「会議の記録」タブで不要なメモを削除してください。`);
        // The tab and filters are read now, at the moment of saving.
        core.createMemo(data, { text, ...captureContext() }, stamp(), newId('mm-'));
      }
    } catch (error) { memoStatus(error.message); memoText().focus(); return; }
    markDirty();
    state.memoId = null; state.loadedEdit = false; memoText().value = '';
    byId('meetingMemoPanelTitle').textContent = 'メモ'; byId('meetingMemoSave').textContent = '保存';
    memoStatus(edited ? '更新しました' : '保存しました');
    clearTimeout(statusTimer); statusTimer = setTimeout(() => { if (byId('meetingMemoStatus').textContent.endsWith('しました')) memoStatus(''); }, 4000);
    liveContext(); memoText().focus();
    if (ui.tab === 'meeting') render();
  }
  function minimize() { setView('minimized'); launcher().focus(); }

  /* ---------- 会議の記録の編集 ---------- */
  function editor() {
    const record = current();
    const values = record || { date: localDateString(), title: '', participants: '', discussion: '', policy: '', todo: '' };
    for (const [k, id] of Object.entries(fields)) byId(id).value = values[k];
    const full = !record && records().length >= core.MAX_RECORDS;
    for (const id of Object.values(fields)) byId(id).disabled = full;
    if (full) message(`会議の記録は最大${core.MAX_RECORDS}件です。古い記録を削除してから追加してください。`);
    label();
  }
  function label() {
    const record = current();
    byId('meetingEditorTitle').textContent = record ? '会議の記録を編集' : '新しい会議の記録';
    const badge = byId('meetingEditorBadge');
    badge.textContent = record ? '記録済み' : '新しい記録';
    badge.dataset.kind = record ? 'recorded' : 'new';
    byId('meetingStamp').textContent = record
      ? `作成：${core.formatDateTime(record.createdAt)}　更新：${core.formatDateTime(record.updatedAt)}　貼り付けたメモ：${record.memoIds.length}件`
      : '';
    byId('meetingStamp').hidden = !record;
  }
  // Writes the editor into the dataset. Creates the record on the first real input.
  function write(force = false) {
    if (!data) return false;
    const v = input();
    if (!core.validDate(v.date)) { message('会議日を正しく入力してください。'); return false; }
    try {
      if (!state.recordId) {
        if (!force && core.isBlank(v)) { label(); return true; }
        if (records().length >= core.MAX_RECORDS) throw new Error(`会議の記録は最大${core.MAX_RECORDS}件です。`);
        state.recordId = core.createRecord(data, v, stamp(), newId('mr-')).id;
      } else core.updateRecord(data, state.recordId, v, stamp());
      markDirty(); label();
      return true;
    } catch (error) { message(error.message); return false; }
  }
  function paste(memo) {
    const area = byId('meetingDiscussion');
    if (area.disabled) return;
    const previous = area.value;
    area.value = core.appendText(previous, core.pasteText(memo));
    if (!write(true)) { area.value = previous; return; }
    try { core.linkMemo(data, state.recordId, memo.id, stamp()); }
    catch (error) { message(error.message); return; }
    markDirty(); label(); memoList(); recordList();
    area.scrollTop = area.scrollHeight;
    message('メモを「話し合ったこと・気づき」の末尾に貼り付けました。');
  }
  function startNew() {
    state.recordId = null; editor(); recordList(); memoList();
  }

  /* ---------- 一覧 ---------- */
  function memoList() {
    const wrap = byId('meetingMemoList'); wrap.replaceChildren();
    const all = memos().slice().sort(core.byNewest);
    const unused = all.filter(m => !core.usedIn(data, m.id).length);
    byId('meetingMemoCount').textContent = `（${all.length}件・未使用 ${unused.length}件）`;
    const rows = state.filter === 'unused' ? unused : all;
    byId('meetingMemoHelp').hidden = !rows.length;
    if (!rows.length) {
      wrap.append(element('p', all.length ? '未使用のメモはありません。' : 'まだメモはありません。', 'meeting-empty'));
      return;
    }
    for (const memo of rows) {
      const used = core.usedIn(data, memo.id);
      const item = element('article', undefined, 'meeting-memo'); item.dataset.memoId = memo.id;
      item.dataset.used = String(used.length > 0);
      const when = core.formatDateTime(memo.createdAt);
      const heading = element('div', undefined, 'meeting-item-heading');
      heading.append(element('h4', when));
      const badge = element('span', used.length ? '使用済み' : '未使用', 'teaching-badge');
      badge.dataset.kind = used.length ? 'recorded' : 'draft';
      heading.append(badge); item.append(heading);
      if (memo.context) item.append(element('p', memo.context, 'meeting-context'));
      const editing = state.editingMemoId === memo.id;
      if (editing) {
        const area = element('textarea'); area.className = 'meeting-memo-edit'; area.rows = 4; area.maxLength = 4000;
        area.value = memo.text; area.setAttribute('aria-label', `${when}のメモの本文`);
        ['autocomplete', 'autocorrect', 'autocapitalize'].forEach(k => area.setAttribute(k, 'off'));
        area.spellcheck = false; area.setAttribute('translate', 'no');
        const done = (focusId) => { state.editingMemoId = null; memoList(); byId('meetingMemoList').querySelector(`[data-memo-id="${CSS.escape(focusId)}"] [data-action="edit"]`)?.focus(); };
        const save = button('更新', `${when}のメモを更新`, () => {
          try { core.updateMemo(data, memo.id, area.value, stamp()); }
          catch (error) { message(error.message); area.focus(); return; }
          markDirty(); message('メモを更新しました。'); done(memo.id);
        }, 'btn btn-primary btn-sm');
        save.dataset.action = 'update';
        const cancel = button('やめる', `${when}のメモの編集をやめる`, () => done(memo.id));
        area.addEventListener('keydown', event => {
          if (event.key === 'Escape') { event.preventDefault(); done(memo.id); }
          else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) save.click();
        });
        const actions = element('div', undefined, 'meeting-item-actions'); actions.append(save, cancel);
        item.append(area, actions); wrap.append(item);
        setTimeout(() => area.focus(), 0);
        continue;
      }
      item.append(element('p', memo.text, 'meeting-memo-text'));
      if (used.length) item.append(element('p', '貼り付け先：' + used.map(recordName).join('、'), 'meeting-used'));
      const actions = element('div', undefined, 'meeting-item-actions');
      const inCurrent = used.some(r => r.id === state.recordId);
      const pasteBtn = button(inCurrent ? 'もう一度貼り付け' : '記録に貼り付け', `${when}のメモを、編集中の会議の記録に貼り付け`, () => paste(memo), 'btn btn-primary btn-sm');
      pasteBtn.dataset.action = 'paste';
      pasteBtn.disabled = byId('meetingDiscussion').disabled;
      const editBtn = button('編集', `${when}のメモを編集`, () => { state.editingMemoId = memo.id; memoList(); });
      editBtn.dataset.action = 'edit';
      const removeBtn = button('削除', `${when}のメモを削除`, () => confirmThenSafe(
        'このメモを削除しますか？会議の記録に貼り付けた文章はそのまま残ります。JSONへ保存する前なら、保存済みのJSONから戻せます。',
        { title: 'メモを削除しますか？', okLabel: '削除する', tone: 'danger' }, () => {
          if (!memos().some(m => m.id === memo.id)) return;
          core.removeMemo(data, memo.id); markDirty(); render(); message('メモを削除しました。'); byId('meetingMemoFilter').focus();
        }), 'btn btn-ghost btn-sm meeting-delete');
      actions.append(pasteBtn, editBtn, removeBtn); item.append(actions);
      wrap.append(item);
    }
  }
  function recordList() {
    const wrap = byId('meetingRecordList'); wrap.replaceChildren();
    const rows = records().slice().sort(core.recordOrder);
    byId('meetingRecordCount').textContent = `（${rows.length}件）`;
    if (!rows.length) { wrap.append(element('p', 'まだ会議の記録はありません。', 'meeting-empty')); return; }
    for (const record of rows) {
      const item = element('article', undefined, 'meeting-record'); item.dataset.recordId = record.id;
      item.dataset.active = String(record.id === state.recordId);
      const name = recordName(record);
      const heading = element('div', undefined, 'meeting-item-heading');
      heading.append(element('h4', name));
      if (record.id === state.recordId) { const b = element('span', '編集中', 'teaching-badge'); b.dataset.kind = 'editing'; heading.append(b); }
      item.append(heading);
      item.append(element('p', `参加者：${record.participants.trim() || '—'}　貼り付けたメモ：${record.memoIds.length}件　更新：${core.formatDateTime(record.updatedAt)}`, 'meeting-context'));
      if (record.policy.trim()) item.append(element('p', '今後の方針：' + record.policy.trim(), 'meeting-record-preview'));
      const actions = element('div', undefined, 'meeting-item-actions');
      actions.append(
        button('開く・編集', `${name}の記録を開く`, () => {
          state.recordId = record.id; editor(); memoList(); recordList(); message('記録を開きました。');
          byId('meetingTitle').focus();
        }),
        button('印刷', `${name}の記録を印刷`, () => printRecord(record.id)),
        button('削除', `${name}の記録を削除`, () => confirmThenSafe(
          'この会議の記録を削除しますか？貼り付けたメモは削除されず、未使用に戻ります。JSONへ保存する前なら、保存済みのJSONから戻せます。',
          { title: '会議の記録を削除しますか？', okLabel: '削除する', tone: 'danger' }, () => {
            if (!records().some(r => r.id === record.id)) return;
            core.removeRecord(data, record.id); markDirty();
            if (state.recordId === record.id) { state.recordId = null; editor(); }
            memoList(); recordList(); message('会議の記録を削除しました。'); byId('meetingNew').focus();
          }), 'btn btn-ghost btn-sm meeting-delete'));
      item.append(actions);
      wrap.append(item);
    }
  }

  /* ---------- 印刷（1件） ---------- */
  function printRecord(id) {
    const record = records().find(r => r.id === id);
    const area = byId('printArea');
    if (!record || !area) return;
    const sheet = element('article', undefined, 'meeting-print');
    sheet.append(element('h1', '会議の記録'));
    const meta = element('dl', undefined, 'meeting-print-meta');
    for (const [title, value] of [['会議日', core.formatDate(record.date)], ['会議名', record.title.trim() || '—'], ['参加者', record.participants.trim() || '—']]) {
      meta.append(element('dt', title), element('dd', value));
    }
    sheet.append(meta);
    for (const k of ['discussion', 'policy', 'todo']) {
      const section = element('section');
      section.append(element('h2', core.RECORD_LABELS[k]), element('p', record[k].trim() || '—', 'meeting-print-body'));
      sheet.append(section);
    }
    sheet.append(element('p', `作成：${core.formatDateTime(record.createdAt)}　更新：${core.formatDateTime(record.updatedAt)}${data?.name ? '　データ：' + data.name : ''}`, 'meeting-print-foot'));
    area.replaceChildren(sheet);
    window.print();
  }

  /* ---------- 描画 ---------- */
  function render() {
    if (!data) return;
    const signature = typeof activeDataToken === 'undefined' ? data : activeDataToken;
    if (signature !== state.signature) { state.signature = signature; state.recordId = null; message(''); editor(); }
    else if (state.recordId && !current()) { state.recordId = null; editor(); }
    else label();
    byId('meetingMemoFilter').value = state.filter;
    memoList(); recordList();
  }

  launcher().onclick = () => { if (view === 'open') minimize(); else if (view === 'minimized') { setView('open'); memoText().focus(); } else openMemo(null); };
  byId('meetingMemoForm').onsubmit = saveMemo;
  byId('meetingMemoMinimize').onclick = minimize;
  panel().addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); minimize(); }
    else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && event.target === memoText()) byId('meetingMemoForm').requestSubmit();
  });
  // The live condition line follows tab switches and filter changes made while the panel is open.
  const refreshLive = () => setTimeout(liveContext, 0);
  document.addEventListener('change', refreshLive, true);
  document.addEventListener('click', event => { if (event.target.closest?.('.tab-btn')) refreshLive(); }, true);
  document.addEventListener('keydown', event => { if (event.target.closest?.('.tab-btn')) refreshLive(); }, true);
  window.addEventListener('resize', () => setView(view));
  if (typeof ResizeObserver === 'function') { const watch = new ResizeObserver(updateOffset); watch.observe(panel()); watch.observe(launcher()); }
  setView('closed');
  // Hide or show the panel when the 会議の記録 tab is entered or left, however the tab was switched.
  if (typeof MutationObserver === 'function') new MutationObserver(() => setView(view)).observe(byId('panel-meeting'), { attributes: true, attributeFilter: ['class', 'hidden'] });
  byId('meetingMemoFilter').onchange = event => { state.filter = event.target.value; memoList(); };
  for (const id of Object.values(fields)) byId(id).addEventListener('input', () => {
    const before = state.recordId;
    if (write() && state.recordId && state.recordId !== before) { recordList(); memoList(); }
    if (byId('meetingStatus').textContent && core.validDate(byId('meetingDate').value)) message('');
  });
  byId('meetingRecordForm').onsubmit = event => {
    event.preventDefault();
    const v = input();
    if (!state.recordId && core.isBlank(v)) { message('会議名・話し合ったこと・今後の方針などを入力してから保存してください。'); return; }
    if (!write(true)) return;
    memoList(); recordList();
    message('会議の記録をアプリ内に保存しました。最後に右上の「保存」でJSONへ保存してください。');
  };
  byId('meetingNew').onclick = () => { if (!data) return; startNew(); message('新しい会議の記録です。前の記録は下の一覧に残っています。'); byId('meetingTitle').focus(); };

  window.GD_MEETING_UI = { render, captureContext, openMemo, snapshot: () => ({ ...state }), restore(value) { if (value) state = { ...value }; } };
  document.documentElement.dataset.meetingNotesInitialized = 'true';
})();
