'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '../src/files');
const XLSX = require(path.join(root, 'vendor/xlsx.full.min.js'));
const ExcelJS = require(path.join(root, 'vendor/exceljs.min.js'));
const C = require(path.join(root, 'assessment-classification.js'));
function harness() {
  const alerts = [];
  const context = vm.createContext({ Blob, DecompressionStream, XLSX, window: { ExcelJS, addEventListener() {} }, document: { addEventListener() {} }, alert: value => alerts.push(value), confirm: () => true });
  for (const name of ['import-core.js', 'excel-templates.js']) vm.runInContext(fs.readFileSync(path.join(root, name), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(root, 'script.js'), 'utf8').replace(/\ninit\(\);\s*$/, '') + `
    data = {version:3,students:[{id:'a',name:'架空生徒A',className:'1年A組',number:1},{id:'b',name:'架空生徒B',className:'1年A組',number:2},{id:'c',name:'架空生徒C',className:'1年A組',number:3}],tests:[],scores:[],metrics:[],interventions:[]};
    fileName='fictional-unsaved.json';fileHandle={name:'fictional-unsaved.json'};dirty=true;
    markDirty=()=>{};renderAll=()=>{};rebuildIndex();
    globalThis.api={data,importTestTemplate,validateDataset, snapshot:()=>({data:JSON.stringify(data),fileName,fileHandle,dirty})};`, context);
  const excel = context.window.GD_EXCEL, wb = excel.testTemplate(XLSX, context.api.data.students);
  for (const [key, value] of Object.entries({ B5: '英語', E5: '架空の二軸テスト', B6: '2026-06-24' })) set(wb, 'テスト1', key, value);
  return { api: context.api, excel, wb, alerts, core: context.window.GD_IMPORT };
}
function set(wb, sheet, address, value) { XLSX.utils.sheet_add_aoa(wb.Sheets[sheet], [[value]], { origin: address }); }
async function load(h) { await h.api.importTestTemplate(new Blob([await h.excel.writeBuffer(h.wb)])); }
test('new workbook stores three perspective choices, fixed headers and two input-granularity examples', async () => {
  const h = harness(), book = new ExcelJS.Workbook(); await book.xlsx.load(await h.excel.writeBuffer(h.wb));
  const sheet = book.getWorksheet('テスト1'), example = book.getWorksheet('記入例');
  assert.equal(sheet.getCell('A11').value, '2 評価の観点 →');
  for (let c = 6; c <= 55; c++) {
    assert.equal(sheet.getCell(11, c).dataValidation.type, 'list');
    assert.deepEqual(sheet.getCell(11, c).dataValidation.formulae, ['"知識・技能,思考・判断・表現,未設定"']);
    assert.match(sheet.getCell(11, c).dataValidation.prompt, /両観点.*大問合計.*未設定/);
    assert.equal(sheet.getCell(11, c).value, '');
  }
  assert.equal(sheet.views[0].topLeftCell, 'F14');
  assert.equal(sheet.getCell('B8').value.formula, 'SUM(12:12)');
  assert.deepEqual(['F10', 'G10', 'F11', 'G11'].map(key => example.getCell(key).value), ['リスニング', 'リスニング', '知識・技能', '思考・判断・表現']);
  assert.deepEqual(['F13', 'G13', 'H13', 'I13'].map(key => example.getCell(key).value), ['大問1-(1)', '大問1-(2)', '大問2・知識技能分', '大問2・思考判断表現分']);
  assert.match(example.getCell('A3').value, /二重入力/);
});
test('real XLSX import stores each score once and supports independent domain and perspective totals', async () => {
  const h = harness();
  for (const [address, value] of Object.entries({ F10:'リスニング',G10:'リスニング',H10:'読解',I10:'その他',F11:'知識・技能',G11:'思考・判断・表現',H11:'知識・技能',I11:'未設定',F12:2,G12:3,H12:4,I12:5,F13:'大問1-(1)',G13:'大問1-(2)',H13:'大問2・知識技能分',I13:'内訳不明の合計',F14:2,G14:1,H14:4,I14:0,F15:0,G15:0,H15:0,I15:0,F16:'欠' })) set(h.wb, 'テスト1', address, value);
  const roster = JSON.stringify(h.api.data.students);
  await load(h);
  const d = h.api.data;
  assert.equal(d.tests.length, 1, h.alerts.join('\n')); assert.equal(d.tests[0].maxScore, 14);
  assert.deepEqual(Array.from(d.tests[0].questions, q => q.perspective || ''), ['knowledge', 'thinking', 'knowledge', '']);
  assert.deepEqual(Array.from(d.scores, r => [r.studentId, r.total, !!r.absent]), [['a',7,false],['b',0,false],['c',null,true]]);
  assert.equal(Object.keys(d.scores[0].questions).length, 4);
  const groups = C.summarize(d.tests[0], d.scores, 'perspective');
  assert.deepEqual(groups.map(g => [g.key,g.max,g.n]), [['knowledge',6,2],['thinking',3,2],['',5,2]]);
  assert.equal(groups[0].rate, 50); assert.ok(Math.abs(groups[1].rate - 100/6) < 1e-12); assert.equal(groups[2].rate, 0);
  assert.equal(C.score(d.scores[0], C.groups(d.tests[0])[0]), 3);
  assert.equal(JSON.stringify(d.students), roster); assert.equal(h.api.validateDataset(d).length, 0);
});
test('unknown perspective labels, missing item names and missing perspective headers leave all state untouched', async () => {
  const edits = [
    h=>set(h.wb,'テスト1','F11','knowledge'), h=>set(h.wb,'テスト1','F11','知識技能'),
    h=>set(h.wb,'テスト1','F11',3), h=>set(h.wb,'テスト1','BD11','知識・技能'),
    h=>set(h.wb,'テスト1','BD10','遠い分野'), h=>set(h.wb,'テスト1','BD12',5),
    h=>set(h.wb,'テスト1','A11',''),
  ];
  for (const edit of edits) {
    const h = harness(), before = h.api.snapshot();
    set(h.wb,'テスト1','F14',1); edit(h); await load(h);
    const after = h.api.snapshot(); assert.deepEqual(after, before); assert.strictEqual(after.fileHandle, before.fileHandle);
    assert.ok(h.alerts.length); assert.equal(h.api.data.tests.length, 0);
  }
});
test('perspective parsing accepts only the displayed choices and empty cells', () => {
  const h = harness();
  for (const value of ['', undefined, null, '未設定']) assert.equal(h.core.parsePerspective(value), '');
  assert.equal(h.core.parsePerspective('知識・技能'), 'knowledge'); assert.equal(h.core.parsePerspective('思考・判断・表現'), 'thinking');
  for (const value of ['知識技能','knowledge','thinking',true,{},['知識・技能']]) assert.equal(h.core.parsePerspective(value), null);
});
test('actual XLSX error cells in used and unused columns are rejected before blank conversion', async () => {
  for (const [sheet, address] of [['テスト1','F11'],['テスト1','BD11'],['テスト1','F10'],['テスト1','F12'],['テスト1','F13'],['テスト1','F14'],['テスト1','E6']]) {
    const h = harness(), before = h.api.snapshot();
    set(h.wb, 'テスト1', 'F14', 1);
    const ws = h.wb.Sheets[sheet];
    XLSX.utils.sheet_add_aoa(ws, [['']], { origin: address });
    ws[address] = { t: 'e', v: 15 }; // #VALUE!: sheet_to_json(defval:'') would silently turn this into blank.
    const bytes = XLSX.write(h.wb, { type: 'array', bookType: 'xlsx' });
    const reread = XLSX.read(bytes, { type:'array' });
    assert.equal(reread.Sheets[sheet][address].t, 'e', 'the regression must exercise a real XLSX error cell');
    await assert.rejects(h.api.importTestTemplate(new Blob([bytes])), error => error.message.includes(address) && /Excelのエラー値/.test(error.message));
    const after = h.api.snapshot(); assert.deepEqual(after, before); assert.strictEqual(after.fileHandle, before.fileHandle);
  }
});
