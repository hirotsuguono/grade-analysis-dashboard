/* Meeting memos (quick notes from any tab) and meeting records built from them.
   Stored in the dataset JSON as meetingMemos / meetingRecords. Not tied to a test or student. */
(function (root) {
  'use strict';
  const MAX_MEMOS = 3000, MAX_RECORDS = 1000, MAX_MEMO_TEXT = 4000, MAX_CONTEXT = 500;
  const MAX_TITLE = 200, MAX_PARTICIPANTS = 1000, MAX_FIELD = 20000;
  const RECORD_FIELDS = { title: MAX_TITLE, participants: MAX_PARTICIPANTS, discussion: MAX_FIELD, policy: MAX_FIELD, todo: MAX_FIELD };
  const RECORD_LABELS = { title: '会議名', participants: '参加者', discussion: '話し合ったこと・気づき', policy: '今後の方針', todo: '次回までにすること' };
  const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const validId = v => typeof v === 'string' && !!v.trim() && v.length <= 200;
  function validDate(v) {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || v.startsWith('0000')) return false;
    const d = new Date(v + 'T00:00:00Z');
    return Number.isFinite(+d) && d.toISOString().slice(0, 10) === v;
  }
  function validTime(v) {
    return typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v)
      && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
  }
  const str = (v, max) => typeof v === 'string' && v.length <= max;

  function validate(memos, records) {
    const errors = [], add = text => { if (errors.length < 12 && !errors.includes(text)) errors.push(text); };
    if (memos === undefined) memos = [];
    if (records === undefined) records = [];
    if (!Array.isArray(memos)) return ['会議のメモ（meetingMemos）は配列にしてください。'];
    if (!Array.isArray(records)) return ['会議の記録（meetingRecords）は配列にしてください。'];
    if (memos.length > MAX_MEMOS) return [`会議のメモは${MAX_MEMOS}件以内にしてください。`];
    if (records.length > MAX_RECORDS) return [`会議の記録は${MAX_RECORDS}件以内にしてください。`];
    const memoIds = new Set();
    for (const memo of memos) {
      if (!object(memo)) { add('会議のメモはオブジェクトにしてください。'); continue; }
      if (!validId(memo.id) || memoIds.has(memo.id)) add('会議のメモのIDが不正、または重複しています。');
      memoIds.add(memo.id);
      if (!str(memo.text, MAX_MEMO_TEXT) || !memo.text.trim()) add(`会議のメモの本文は1〜${MAX_MEMO_TEXT}文字の文字列にしてください。`);
      if (!str(memo.context, MAX_CONTEXT)) add(`会議のメモの画面・条件は${MAX_CONTEXT}文字以内の文字列にしてください。`);
      if (!str(memo.tab, 50)) add('会議のメモのタブ名が不正です。');
      if (!validTime(memo.createdAt) || !validTime(memo.updatedAt)) add('会議のメモの作成・更新日時が不正です。');
    }
    const recordIds = new Set();
    for (const record of records) {
      if (!object(record)) { add('会議の記録はオブジェクトにしてください。'); continue; }
      if (!validId(record.id) || recordIds.has(record.id)) add('会議の記録のIDが不正、または重複しています。');
      recordIds.add(record.id);
      if (!validDate(record.date)) add('会議の記録の会議日は実在する YYYY-MM-DD 形式にしてください。');
      for (const [k, max] of Object.entries(RECORD_FIELDS)) if (!str(record[k], max)) add(`会議の記録の「${RECORD_LABELS[k]}」は${max}文字以内の文字列にしてください。`);
      if (!Array.isArray(record.memoIds) || new Set(record.memoIds).size !== record.memoIds.length
          || record.memoIds.some(id => !memoIds.has(id))) add('会議の記録に貼り付けたメモの参照が不正です。');
      if (!validTime(record.createdAt) || !validTime(record.updatedAt)) add('会議の記録の作成・更新日時が不正です。');
    }
    return errors;
  }
  function assertValid(dataset) {
    const errors = validate(dataset.meetingMemos, dataset.meetingRecords);
    if (errors.length) throw new Error(errors[0]);
  }
  // Apply a change on copies first, so a rejected change leaves the dataset as it was.
  function commit(dataset, memos, records) {
    const errors = validate(memos, records);
    if (errors.length) throw new Error(errors[0]);
    dataset.meetingMemos = memos;
    dataset.meetingRecords = records;
  }
  const memosOf = dataset => dataset.meetingMemos || [];
  const recordsOf = dataset => dataset.meetingRecords || [];
  function findMemo(dataset, id) {
    const memo = memosOf(dataset).find(m => m.id === id);
    if (!memo) throw new Error('メモが見つかりません。一覧を開き直してください。');
    return memo;
  }
  function findRecord(dataset, id) {
    const record = recordsOf(dataset).find(r => r.id === id);
    if (!record) throw new Error('会議の記録が見つかりません。一覧から開き直してください。');
    return record;
  }

  function createMemo(dataset, input, now, id) {
    const text = String(input.text ?? '');
    if (!text.trim()) throw new Error('メモを入力してください。');
    const memo = { id, text, context: String(input.context ?? '').slice(0, MAX_CONTEXT), tab: String(input.tab ?? '').slice(0, 50), createdAt: now, updatedAt: now };
    commit(dataset, [...memosOf(dataset), memo], recordsOf(dataset));
    return memo;
  }
  function updateMemo(dataset, id, text, now) {
    const memo = findMemo(dataset, id);
    if (!String(text ?? '').trim()) throw new Error('メモを入力してください。');
    const next = { ...memo, text: String(text), updatedAt: now };
    commit(dataset, memosOf(dataset).map(m => m.id === id ? next : m), recordsOf(dataset));
    return next;
  }
  // Text already pasted into a record stays; only the link to the deleted memo is removed.
  function removeMemo(dataset, id) {
    findMemo(dataset, id);
    commit(dataset, memosOf(dataset).filter(m => m.id !== id),
      recordsOf(dataset).map(r => r.memoIds.includes(id) ? { ...r, memoIds: r.memoIds.filter(m => m !== id) } : r));
  }
  function recordValues(input) {
    const values = { date: String(input.date ?? '') };
    for (const k of Object.keys(RECORD_FIELDS)) values[k] = String(input[k] ?? '');
    return values;
  }
  function isBlank(input) {
    return Object.keys(RECORD_FIELDS).every(k => !String(input[k] ?? '').trim());
  }
  function createRecord(dataset, input, now, id) {
    const record = { id, ...recordValues(input), memoIds: [], createdAt: now, updatedAt: now };
    commit(dataset, memosOf(dataset), [...recordsOf(dataset), record]);
    return record;
  }
  function updateRecord(dataset, id, input, now) {
    const record = findRecord(dataset, id);
    const next = { ...record, ...recordValues(input), updatedAt: now };
    commit(dataset, memosOf(dataset), recordsOf(dataset).map(r => r.id === id ? next : r));
    return next;
  }
  function removeRecord(dataset, id) {
    findRecord(dataset, id);
    commit(dataset, memosOf(dataset), recordsOf(dataset).filter(r => r.id !== id));
  }
  // Links a memo to a record (the memo then counts as used). The text itself is pasted by the caller.
  function linkMemo(dataset, recordId, memoId, now) {
    const record = findRecord(dataset, recordId);
    findMemo(dataset, memoId);
    if (record.memoIds.includes(memoId)) return record;
    const next = { ...record, memoIds: [...record.memoIds, memoId], updatedAt: now };
    commit(dataset, memosOf(dataset), recordsOf(dataset).map(r => r.id === recordId ? next : r));
    return next;
  }
  function usedIn(dataset, memoId) {
    return recordsOf(dataset).filter(r => r.memoIds.includes(memoId));
  }
  const pad = n => String(n).padStart(2, '0');
  // Local date and time, e.g. 2026/12/17 14:05.
  function formatDateTime(iso) {
    const d = new Date(iso);
    if (!Number.isFinite(+d)) return '';
    return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function formatDate(value) { return validDate(value) ? value.replace(/-/g, '/') : ''; }
  function pasteText(memo) {
    const meta = [formatDateTime(memo.createdAt), memo.context].filter(Boolean).join('　');
    return `・${memo.text.trim()}` + (meta ? `\n（${meta}）` : '');
  }
  function appendText(existing, addition) {
    const base = String(existing ?? '').replace(/\s+$/, '');
    return base ? `${base}\n\n${addition}` : addition;
  }
  const byNewest = (a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);
  const recordOrder = (a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id);
  const api = { MAX_MEMOS, MAX_RECORDS, MAX_MEMO_TEXT, MAX_CONTEXT, MAX_FIELD, RECORD_FIELDS, RECORD_LABELS,
    validDate, validate, assertValid, createMemo, updateMemo, removeMemo, createRecord, updateRecord, removeRecord,
    linkMemo, usedIn, isBlank, formatDateTime, formatDate, pasteText, appendText, byNewest, recordOrder };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GD_MEETING = api;
})(typeof window === 'object' ? window : globalThis);
