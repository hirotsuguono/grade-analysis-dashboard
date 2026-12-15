'use strict';
// 管理者PINは廃止した。旧版で保存したPIN付きJSONも開け、PINなしで管理者モードに入れ、保存時にPINが消えることを確認する。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../src/files/script.js'), 'utf8').replace(/\ninit\(\);\s*$/, '');
const fixture = adminPinHash => ({ version: 3, name: '架空のPIN廃止確認', students: [], tests: [], scores: [], metrics: [], interventions: [], settings: { rti: { tier2: 60, tier3: 40 }, adminPinHash } });
// 旧版が書き出した形式の架空値（SHA-256 と、Web Crypto がない環境の uint32 ペア）
const OLD_HASHES = { sha256: 'a'.repeat(64), legacy: '6800f65beecd2423', legacyShort: '1a0' };
function harness() {
  const elements = new Map(), alerts = [];
  const context = vm.createContext({ alert: message => alerts.push(message), confirm: () => true,
    window: { addEventListener() {} }, document: { addEventListener() {}, getElementById(id) {
      if (!elements.has(id)) elements.set(id, { value: '', close() {}, showModal() {}, focus() {} });
      return elements.get(id);
    } } });
  vm.runInContext(source + `
    renderAll=()=>{};updateRoleUI=()=>{};updateSaveStatus=()=>{};canPickSaveFile=()=>true;
    globalThis.api={applyJsonText,validateDataset,validPinHash,saveJson,
      enterAdmin() { openAdminDialog(); submitAdminDialog({preventDefault(){}}); },
      getData:()=>data,isAdmin:()=>isAdmin,isDirty:()=>dirty};`, context);
  return { api: context.api, alerts };
}
function memoryFile(initial) {
  let text = initial, writes = 0;
  return { name: 'synthetic-pin.json', getFile: async () => ({ text: async () => text }),
    createWritable: async () => ({ write: async value => { text = value; writes++; }, close: async () => {} }),
    read: () => text, writes: () => writes };
}
test('old PIN hash formats are still validated so older JSON files keep opening', () => {
  const { api } = harness();
  for (const value of [null, undefined, {}, [], false, 1, '', 'a', 'g'.repeat(16), 'A'.repeat(16), '0'.repeat(16), '0123456789abcdef', 'a'.repeat(17), 'a'.repeat(63), 'a'.repeat(65), 'a\nb']) assert.equal(api.validPinHash(value), false);
  for (const value of ['00', '01', '1a0', '123456789abcdef', '6800f65beecd2423', 'a'.repeat(64), 'A'.repeat(64)]) assert.equal(api.validPinHash(value), true);
});
test('admin mode needs no PIN and does not write one', () => {
  const { api, alerts } = harness();
  assert.equal(api.applyJsonText(JSON.stringify(fixture(null)), 'synthetic.json', null), true);
  assert.equal(api.isAdmin(), false);
  api.enterAdmin();
  assert.equal(api.isAdmin(), true);
  assert.equal(api.isDirty(), false);
  assert.equal(api.getData().settings.adminPinHash, null);
  assert.deepEqual(alerts, []);
});
for (const [kind, hash] of Object.entries(OLD_HASHES)) {
  test('JSON with an old PIN opens, enters admin mode without the PIN and saves without it: ' + kind, async () => {
    const first = harness(), initial = JSON.stringify(fixture(hash)), file = memoryFile(initial);
    assert.equal(first.api.applyJsonText(initial, file.name, file), true);
    assert.equal(first.api.getData().settings.adminPinHash, null);
    assert.equal(first.api.isDirty(), false);
    first.api.enterAdmin();
    assert.equal(first.api.isAdmin(), true);
    await first.api.saveJson('overwrite');
    assert.equal(file.writes(), 1);
    assert.equal(JSON.parse(file.read()).settings.adminPinHash, null);
    const second = harness();
    assert.equal(second.api.applyJsonText(file.read(), 'synthetic-reopened.json', file), true);
    assert.equal(second.api.isAdmin(), false);
  });
}

test('旧版の中間・期末テストは開いたときに定期テストへまとめ、保存を促す', () => {
  const { api } = harness(), old = fixture(null);
  old.students = [{ id: 's1', name: '架空生徒1', className: '1年1組', number: 1 }];
  old.tests = [{ id: 'm', name: '架空の前期中間', subject: '英語', kind: 'midterm', maxScore: 100, date: '2026-06-01' },
    { id: 'f', name: '架空の前期期末', subject: '英語', kind: 'final', maxScore: 100, date: '2026-09-01' },
    { id: 'u', name: '架空の単元', subject: '英語', kind: 'unit', maxScore: 20, date: '2026-10-01' }];
  old.interventions = [{ id: 'iv', studentId: 's1', title: '架空支援', subject: '英語', kind: 'midterm', status: 'active' }];
  assert.equal(api.applyJsonText(JSON.stringify(old), 'synthetic.json', null), true);
  const d = api.getData();
  assert.deepEqual(JSON.parse(JSON.stringify(d.tests.map(t => t.kind))), ['regular', 'regular', 'unit']);
  assert.equal(d.interventions[0].kind, 'regular');
  assert.equal(api.isDirty(), true);
  assert.equal(api.validateDataset(d).length, 0);
});
