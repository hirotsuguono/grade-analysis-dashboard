'use strict';
// Five-subject test workbook: one shared settings sheet and one score sheet per subject.
// All names, scores and tests here are fictional.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const { webcrypto } = require('node:crypto');
const root = path.join(__dirname, '../src/files');
const XLSX = require(path.join(root, 'vendor/xlsx.full.min.js'));
const ExcelJS = require(path.join(root, 'vendor/exceljs.min.js'));
const SUBJECTS = ['国語', '数学', '英語', '理科', '社会'];
// Values created inside the vm context come from another realm; compare them as plain JSON.
const plain = value => JSON.parse(JSON.stringify(value));

function harness() {
  const alerts = [], confirms = [];
  const context = vm.createContext({ Blob, DecompressionStream, XLSX, console, window: { ExcelJS, crypto: webcrypto, addEventListener() {} },
    document: { addEventListener() {}, getElementById() { return null; } },
    alert: s => alerts.push(s), confirm: s => { confirms.push(s); return context.allowImport !== false; } });
  for (const name of ['import-core.js', 'excel-templates.js']) vm.runInContext(fs.readFileSync(path.join(root, name), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(root, 'script.js'), 'utf8').replace(/\ninit\(\);\s*$/, '') + `
    renderAll=()=>{};markDirty=()=>{};fillAxisSelects=()=>{};fillMetricSelect=()=>{};renderMetricsTab=()=>{};showNotice=()=>{};
    data={version:3,students:['a','b','c'].map((id,i)=>({id,name:'架空生徒'+(i+1),className:'1年1組',number:i+1})),tests:[],scores:[],metrics:[],interventions:[]};rebuildIndex();
    globalThis.api={getData:()=>data,importTestTemplate,validateDataset};`, context);
  return { context, alerts, confirms, excel: context.window.GD_EXCEL, api: context.api };
}
function set(wb, sheet, address, value) {
  const ws = wb.Sheets[sheet], style = ws[address]?.s;
  XLSX.utils.sheet_add_aoa(ws, [[value]], { origin: address });
  if (style) ws[address].s = style;
}
// Field, perspective, max and question name from F7, then one row of scores per pupil from F11.
function fill(wb, sheet, columns, scores) {
  const letters = ['F', 'G', 'H', 'I'];
  columns.forEach(([domain, perspective, max, label], i) => {
    set(wb, sheet, letters[i] + '7', domain); set(wb, sheet, letters[i] + '8', perspective);
    set(wb, sheet, letters[i] + '9', max); set(wb, sheet, letters[i] + '10', label);
  });
  scores.forEach((row, r) => row.forEach((value, i) => set(wb, sheet, letters[i] + (11 + r), value)));
}
function configured(h, settings = {}) {
  const wb = h.excel.batchTestTemplate(XLSX, h.api.getData().students);
  for (const [key, value] of Object.entries({ B8: '架空の第1回実力テスト', B10: '2026/04/15', B12: 1, B14: '実力テスト', ...settings })) set(wb, '① テスト設定', key, value);
  return wb;
}
const columns = [['架空分野A', '知識・技能', 60, '大問1'], ['架空分野B', '思考・判断・表現', 40, '大問2']];
async function importWorkbook(h, wb) {
  await h.api.importTestTemplate(new Blob([await h.excel.writeBuffer(wb)]));
}

test('5教科用Excelは共通設定と教科ごとの点数シートを持ち、書式・数式・入力規則を保存する', async () => {
  const h = harness(), wb = h.excel.batchTestTemplate(XLSX, h.api.getData().students);
  assert.deepEqual(plain(wb.SheetNames), ['① テスト設定', ...SUBJECTS, '記入例']);
  const book = new ExcelJS.Workbook(); await book.xlsx.load(await h.excel.writeBuffer(wb));
  const settings = book.getWorksheet('① テスト設定');
  assert.equal(settings.getCell('A8').value, 'テスト名 ＊');
  assert.equal(settings.getCell('A10').value, '実施日 ＊');
  assert.equal(settings.getCell('B10').dataValidation.type, 'date');
  assert.equal(settings.getCell('B14').value, '未分類');
  SUBJECTS.forEach((subject, i) => {
    assert.equal(settings.getCell('A' + (20 + i)).value, subject);
    assert.equal(settings.getCell('B' + (20 + i)).value.formula, `SUM('${subject}'!9:9)`);
    assert.equal(settings.getCell('C' + (20 + i)).dataValidation.type, 'date');
  });
  for (const subject of SUBJECTS) {
    const ws = book.getWorksheet(subject);
    assert.deepEqual([1, 2, 3, 4, 5].map(c => ws.getCell(10, c).value), ['生徒ID', '学年', 'クラス', '出席番号', '氏名']);
    assert.equal(ws.getCell('A11').value, 'a');
    assert.equal(ws.getCell('E13').value, '架空生徒3');
    assert.match(ws.getCell('A2').value.formula, new RegExp(`^"${subject}"&`));
    assert.match(ws.getCell('A2').value.formula, /'① テスト設定'!B8/);
    // No placeholder fields or 25-point columns: an untouched subject sheet must stay empty.
    for (const address of ['F7', 'F9', 'F10', 'I9', 'F11']) assert.equal(ws.getCell(address).value, '');
    assert.equal(ws.getCell('F11').fill.fgColor.argb, 'FFFFF5D6');
    assert.equal(ws.getCell('F11').dataValidation.type, 'custom');
    assert.equal(ws.views[0].topLeftCell, 'F11');
    assert.equal(ws.columnCount, 55);
  }
  // The single-subject template keeps its placeholders and formulas.
  const single = h.excel.testTemplate(XLSX, h.api.getData().students);
  assert.deepEqual(plain(single.SheetNames), ['① テスト設定', '② 点数入力', '記入例']);
  assert.equal(single.Sheets['② 点数入力'].F7.v, 'リスニング');
  assert.equal(single.Sheets['② 点数入力'].F9.v, 25);
  assert.equal(single.Sheets['① テスト設定'].B12.f, "SUM('② 点数入力'!9:9)");
});

test('入力した教科だけを教科ごとのテストとして一度に取り込み、空の教科は読み飛ばす', async () => {
  const h = harness(), d = h.api.getData();
  const wb = configured(h, { B16: '架空シリーズ', C23: '2026/04/16' });
  fill(wb, '国語', columns, [[50, 30], [0, 0], [60, 40]]);
  fill(wb, '数学', columns, [[45, 20], [30, ''], ['欠', '']]);
  fill(wb, '英語', columns, [[60, 40], [10, 5], [20, 15]]);
  fill(wb, '理科', columns, [[30, 10], [40, 20], ['欠', '']]);
  await importWorkbook(h, wb);
  assert.equal(h.alerts.length, 0, h.alerts.join('\n'));
  assert.equal(h.confirms.length, 1);
  assert.match(h.confirms[0], /4教科のテストを取り込みますか/);
  assert.match(h.confirms[0], /点数の入力がない教科：社会/);
  assert.deepEqual(plain(d.tests.map(t => t.subject)), ['国語', '数学', '英語', '理科']);
  for (const t of d.tests) {
    assert.equal(t.name, '架空の第1回実力テスト');
    assert.equal(t.gradeYear, 1);
    assert.equal(t.kind, 'proficiency');
    assert.equal(t.series, '架空シリーズ');
    assert.equal(t.maxScore, 100);
    assert.deepEqual(plain(t.domains.map(x => x.label)), ['架空分野A', '架空分野B']);
    assert.deepEqual(plain(t.questions.map(q => q.perspective)), ['knowledge', 'thinking']);
  }
  assert.deepEqual(plain(d.tests.map(t => t.date)), ['2026-04-15', '2026-04-15', '2026-04-15', '2026-04-16']);
  assert.equal(new Set(d.tests.map(t => t.id)).size, 4);
  const score = (subject, id) => d.scores.find(s => s.studentId === id && s.testId === d.tests.find(t => t.subject === subject).id);
  assert.equal(score('国語', 'a').total, 80);
  assert.equal(score('国語', 'b').total, 0);
  assert.equal(score('数学', 'c').absent, true);
  assert.equal(score('理科', 'c').absent, true);
  assert.equal(score('英語', 'c').total, 35);
  // A partly entered row stays incomplete, not zero.
  assert.equal(score('数学', 'b').total, null);
  assert.equal(score('数学', 'b').questions.q1, 30);
  assert.equal(h.api.validateDataset(d).length, 0);
});

test('1教科でも誤りがあれば、シート名を示して全教科とも取り込まない', async () => {
  for (const [label, edit, pattern] of [
    ['配点を超える点数', wb => set(wb, '数学', 'F12', 61), /「数学」シート：.*配点の範囲外/s],
    ['欠席と点数の混在', wb => set(wb, '英語', 'G11', 5), /「英語」シート：.*欠席と点数が同じ行/s],
    ['観点の誤り', wb => set(wb, '数学', 'G8', '架空の観点'), /「数学」シート：.*評価の観点/s],
    ['問題名のない列', wb => set(wb, '国語', 'H11', 3), /「国語」シート：.*問題名が空欄/s],
    ['生徒IDの書き換え', wb => set(wb, '英語', 'A12', 'zz'), /「英語」シート：/],
  ]) {
    const h = harness(), d = h.api.getData(), before = JSON.stringify(d);
    const wb = configured(h);
    fill(wb, '国語', columns, [[50, 30]]);
    fill(wb, '数学', columns, [[45, 20], [30, 10]]);
    fill(wb, '英語', columns, [['欠', ''], [10, 5]]);
    edit(wb);
    await importWorkbook(h, wb);
    assert.equal(JSON.stringify(d), before, label);
    assert.equal(h.confirms.length, 0, label);
    assert.match(h.alerts.join('\n'), pattern, label);
    assert.match(h.alerts.join('\n'), /ほかの教科も取り込んでいません/, label);
  }
});

test('共通設定の不足や、点数のないファイルは理由を示して取り込まない', async () => {
  const cases = [
    [{ B8: '' }, true, /テスト名（B8）/],
    [{ B10: '' }, true, /実施日（B10）、または教科ごとの実施日（C列）/],
    [{ B12: 4 }, true, /実施学年は1〜3/],
    [{ B14: '架空の種類' }, true, /テスト種類は/],
    [{}, false, /点数が入力された教科のシートがありません/],
  ];
  for (const [settings, withScores, pattern] of cases) {
    const h = harness(), d = h.api.getData(), before = JSON.stringify(d);
    const wb = configured(h, settings);
    if (withScores) fill(wb, '国語', columns, [[50, 30]]);
    await importWorkbook(h, wb);
    assert.equal(JSON.stringify(d), before, JSON.stringify(settings));
    assert.equal(h.confirms.length, 0);
    assert.match(h.alerts.join('\n'), pattern);
  }
});

test('共通の実施日が空欄でも、入力した教科すべてに教科ごとの実施日があれば取り込める', async () => {
  const h = harness(), d = h.api.getData();
  const wb = configured(h, { B10: '', C20: '2026/04/15', C21: '2026/04/16' });
  fill(wb, '国語', columns, [[50, 30]]);
  fill(wb, '数学', columns, [[45, 20]]);
  await importWorkbook(h, wb);
  assert.equal(h.alerts.length, 0, h.alerts.join('\n'));
  assert.deepEqual(plain(d.tests.map(t => [t.subject, t.date])), [['国語', '2026-04-15'], ['数学', '2026-04-16']]);
});

test('同じテスト名でも実施学年が違えば別の回として確認なしで取り込み、学年未設定なら確認する', async () => {
  const h = harness(), d = h.api.getData(), score = wb => { fill(wb, '国語', columns, [[50, 30]]); return wb; };
  await importWorkbook(h, score(configured(h)));
  h.confirms.length = 0;
  await importWorkbook(h, score(configured(h, { B12: 2, B10: '2027/04/14' })));
  assert.ok(h.confirms.every(message => !/既に存在します/.test(message)));
  assert.deepEqual(plain(d.tests.map(t => t.gradeYear)), [1, 2]);
  h.confirms.length = 0; h.context.allowImport = false;
  await importWorkbook(h, score(configured(h, { B12: '' })));
  assert.match(h.confirms[0], /既に存在します[\s\S]*「架空の第1回実力テスト（国語）」/);
  assert.equal(d.tests.length, 2);
});

test('同じテスト名の教科があるときは1回だけ確認し、断ると何も追加しない', async () => {
  const h = harness(), d = h.api.getData();
  const wb = configured(h);
  fill(wb, '国語', columns, [[50, 30]]);
  fill(wb, '数学', columns, [[45, 20]]);
  await importWorkbook(h, wb);
  assert.equal(d.tests.length, 2);
  const before = JSON.stringify(d);
  h.confirms.length = 0;
  h.context.allowImport = false;
  await importWorkbook(h, wb);
  assert.equal(h.confirms.length, 1);
  assert.match(h.confirms[0], /既に存在します[\s\S]*「1年・架空の第1回実力テスト（国語）」[\s\S]*（数学）/);
  assert.equal(JSON.stringify(d), before);
  h.context.allowImport = true;
  await importWorkbook(h, wb);
  assert.equal(d.tests.length, 4);
  assert.equal(new Set(d.tests.map(t => t.id)).size, 4);
});

test('1教科用と5教科用のシートが混ざったファイルは取り込まない', async () => {
  const h = harness(), d = h.api.getData(), before = JSON.stringify(d);
  const wb = configured(h);
  fill(wb, '国語', columns, [[50, 30]]);
  const single = h.excel.testTemplate(XLSX, d.students);
  XLSX.utils.book_append_sheet(wb, single.Sheets['② 点数入力'], '② 点数入力');
  await importWorkbook(h, wb);
  assert.equal(JSON.stringify(d), before);
  assert.match(h.alerts.join('\n'), /1教科用の「② 点数入力」と5教科用の教科シート/);
});
