'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const core = require('../src/files/meeting-notes.js');
const now = '2026-06-01T09:00:00.000Z', later = '2026-06-02T09:00:00.000Z';
const dataset = () => ({version:3,name:'架空の会議記録',students:[{id:'s1',name:'架空生徒001',className:'1年1組',number:1}],
  tests:[{id:'t1',name:'架空の確認テスト',subject:'英語',maxScore:100}],scores:[],metrics:[],interventions:[],settings:{rti:{tier2:60,tier3:40},adminPinHash:null}});
const memoInput = (text = '架空の気づき') => ({text, context:'相関分析／横軸：架空の読書時間／クラス：1年1組', tab:'metrics'});
const recordInput = () => ({date:'2026-06-01',title:'架空の学年会',participants:'架空の担任団',discussion:'',policy:'',todo:''});

test('メモの作成・編集・削除で日時と画面の条件を保持する', () => {
  const d = dataset(), memo = core.createMemo(d, memoInput(), now, 'm1');
  assert.equal(memo.createdAt, now); assert.equal(memo.context, memoInput().context); assert.equal(memo.tab, 'metrics');
  core.updateMemo(d, 'm1', '架空の書き直し', later);
  assert.equal(d.meetingMemos[0].text, '架空の書き直し'); assert.equal(d.meetingMemos[0].createdAt, now); assert.equal(d.meetingMemos[0].updatedAt, later);
  assert.throws(() => core.createMemo(d, memoInput('  '), now, 'm2'), /メモを入力/);
  assert.throws(() => core.updateMemo(d, 'm1', '', later), /メモを入力/);
  assert.equal(d.meetingMemos[0].text, '架空の書き直し');
  assert.throws(() => core.createMemo(d, memoInput(), now, 'm1'), /重複/);
  assert.equal(d.meetingMemos.length, 1);
  core.removeMemo(d, 'm1'); assert.deepEqual(d.meetingMemos, []);
  assert.deepEqual(core.validate(d.meetingMemos, d.meetingRecords), []);
});

test('貼り付けは本文と条件を末尾に足し、メモを使用済みにする', () => {
  const d = dataset(), memo = core.createMemo(d, memoInput(), now, 'm1');
  const record = core.createRecord(d, {...recordInput(), discussion:'架空の前置き\n'}, now, 'r1');
  assert.deepEqual(record.memoIds, []); assert.equal(core.usedIn(d, 'm1').length, 0);
  const text = core.appendText(record.discussion, core.pasteText(memo));
  assert.ok(text.startsWith('架空の前置き\n\n・架空の気づき\n（'));
  assert.ok(text.includes(memo.context));
  core.updateRecord(d, 'r1', {...recordInput(), discussion:text}, later);
  core.linkMemo(d, 'r1', 'm1', later); core.linkMemo(d, 'r1', 'm1', later);
  assert.deepEqual(d.meetingRecords[0].memoIds, ['m1']);
  assert.equal(core.usedIn(d, 'm1')[0].id, 'r1');
  assert.equal(core.appendText('', 'a'), 'a');
  // メモを消しても、貼り付けた文章は残り、参照だけ外れる
  core.removeMemo(d, 'm1');
  assert.deepEqual(d.meetingRecords[0].memoIds, []); assert.ok(d.meetingRecords[0].discussion.includes('架空の気づき'));
  // 記録を消すと、メモは未使用に戻る
  core.createMemo(d, memoInput(), now, 'm2'); core.linkMemo(d, 'r1', 'm2', later);
  core.removeRecord(d, 'r1'); assert.equal(core.usedIn(d, 'm2').length, 0); assert.equal(d.meetingMemos.length, 1);
});

test('記録は作成・更新日時を自動で持ち、空欄判定と並び順が正しい', () => {
  const d = dataset();
  assert.equal(core.isBlank({...recordInput(), title:' ', participants:''}), true);
  assert.equal(core.isBlank(recordInput()), false);
  core.createRecord(d, recordInput(), now, 'r1');
  core.createRecord(d, {...recordInput(), date:'2026-07-01'}, now, 'r2');
  core.updateRecord(d, 'r1', {...recordInput(), policy:'架空の方針'}, later);
  assert.equal(d.meetingRecords[0].createdAt, now); assert.equal(d.meetingRecords[0].updatedAt, later);
  assert.deepEqual(d.meetingRecords.slice().sort(core.recordOrder).map(r => r.id), ['r2', 'r1']);
  assert.throws(() => core.updateRecord(d, 'r1', {...recordInput(), date:'2026-02-30'}, later), /会議日/);
  assert.equal(d.meetingRecords[0].policy, '架空の方針');
  assert.equal(core.formatDate('2026-06-01'), '2026/06/01');
  assert.match(core.formatDateTime(now), /^2026\/06\/0[12] \d\d:\d\d$/);
});

test('不正な型・日付・ID・参照・過大入力は受理しない', () => {
  const valid = () => { const d = dataset(); core.createMemo(d, memoInput(), now, 'm1'); core.createRecord(d, recordInput(), now, 'r1'); core.linkMemo(d, 'r1', 'm1', now); return d; };
  assert.deepEqual(core.validate(valid().meetingMemos, valid().meetingRecords), []);
  assert.deepEqual(core.validate(undefined, undefined), []);
  for (const change of [d => d.meetingMemos[0].text = {formula:'1'}, d => d.meetingMemos[0].text = ' ', d => d.meetingMemos[0].text = 'a'.repeat(core.MAX_MEMO_TEXT + 1),
    d => d.meetingMemos[0].context = 3, d => d.meetingMemos[0].createdAt = '不明', d => d.meetingMemos.push(structuredClone(d.meetingMemos[0])),
    d => d.meetingRecords[0].date = '2026-13-01', d => d.meetingRecords[0].date = '', d => d.meetingRecords[0].policy = null,
    d => d.meetingRecords[0].discussion = 'a'.repeat(core.MAX_FIELD + 1), d => d.meetingRecords[0].memoIds = ['missing'],
    d => d.meetingRecords[0].memoIds = ['m1', 'm1'], d => d.meetingRecords[0].memoIds = 'm1', d => d.meetingRecords[0].id = '',
    d => d.meetingRecords[0].updatedAt = 20260601, d => d.meetingRecords.push(structuredClone(d.meetingRecords[0])),
    d => d.meetingMemos[0] = null, d => d.meetingRecords[0] = []]) {
    const d = valid(); change(d); assert.ok(core.validate(d.meetingMemos, d.meetingRecords).length, String(change));
  }
  for (const bad of [null, {}, 'text']) { assert.ok(core.validate(bad, []).length); assert.ok(core.validate([], bad).length); }
  const memo = valid().meetingMemos[0];
  assert.ok(core.validate(Array.from({length: core.MAX_MEMOS + 1}, (_, i) => ({...memo, id: 'm' + i})), []).length);
});

function harness() {
  const c = vm.createContext({console, alert() {}, confirm: () => true, TextEncoder,
    window: {addEventListener() {}, showSaveFilePicker() {}}, document: {addEventListener() {}, getElementById() {
      return {hidden:false, disabled:false, textContent:'', value:'', close() {}};
    }}});
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/files/meeting-notes.js'), 'utf8'), c);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/files/script.js'), 'utf8').replace(/\ninit\(\);\s*$/, '') + `
    renderAll=()=>{};updateRoleUI=()=>{};
    globalThis.api={applyJsonText,validateDataset,saveJson,state:()=>({data,dirty,fileName,fileHandle}),edit:()=>markDirty()};`, c);
  return c.api;
}

test('会議の記録を含むJSONを実際の保存処理で保存・再開できる', async () => {
  const d = dataset(); core.createMemo(d, memoInput(), now, 'm1'); core.createRecord(d, recordInput(), now, 'r1'); core.linkMemo(d, 'r1', 'm1', now);
  let text = JSON.stringify(d);
  const file = {name:'fictional.json', getFile: async () => ({text: async () => text}), createWritable: async () => ({write: async t => { text = t; }, close: async () => {}})};
  const api = harness(); assert.equal(api.applyJsonText(text, file.name, file), true); api.edit(); await api.saveJson('overwrite');
  assert.equal(api.state().dirty, false);
  const saved = JSON.parse(text);
  assert.deepEqual(saved.meetingRecords[0].memoIds, ["m1"]); assert.equal(saved.meetingMemos[0].context, memoInput().context);
  const next = harness(); assert.equal(next.applyJsonText(text, file.name, null), true);
  assert.equal(next.state().data.meetingRecords[0].title, '架空の学年会');
});

test('不正な会議の記録の読込失敗で元データ・保存先・未保存状態を保持する', () => {
  const api = harness(), d = dataset(), file = {name:'fictional.json'};
  core.createMemo(d, memoInput(), now, 'm1');
  api.applyJsonText(JSON.stringify(d), file.name, file); api.edit(); const before = api.state();
  const bad = structuredClone(d); bad.meetingRecords = [{id:'r1', ...recordInput(), memoIds:['missing'], createdAt:now, updatedAt:now}];
  assert.ok(api.validateDataset(bad).some(e => /貼り付けたメモ/.test(e)));
  api.applyJsonText(JSON.stringify(bad), 'invalid.json', null);
  const after = api.state(); assert.equal(after.data, before.data); assert.equal(after.fileHandle, file); assert.equal(after.dirty, true);
  // 会議の記録のないJSONは、これまでどおり読み込める
  assert.equal(api.validateDataset(dataset()).length, 0);
});
