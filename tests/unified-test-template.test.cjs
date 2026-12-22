'use strict';
// The one test workbook: 「テスト1」…「テスト10」, each sheet an independent test with its own settings at the top.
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
const SHEETS = Array.from({ length: 10 }, (_, i) => 'テスト' + (i + 1));
// Values created inside the vm context come from another realm; compare them as plain JSON.
const plain = value => JSON.parse(JSON.stringify(value));

function harness() {
  const alerts = [], confirms = [], downloads = [];
  const context = vm.createContext({ Blob, DecompressionStream, XLSX, console, window: { ExcelJS, crypto: webcrypto, addEventListener() {} },
    document: { addEventListener() {}, getElementById() { return null; } },
    alert: s => alerts.push(s), confirm: s => { confirms.push(s); return context.allowImport !== false; } });
  for (const name of ['import-core.js', 'excel-templates.js']) vm.runInContext(fs.readFileSync(path.join(root, name), 'utf8'), context);
  context.window.GD_EXCEL.download = (wb, name) => { downloads.push({ wb, name }); };
  vm.runInContext(fs.readFileSync(path.join(root, 'script.js'), 'utf8').replace(/\ninit\(\);\s*$/, '') + `
    renderAll=()=>{};markDirty=()=>{};fillAxisSelects=()=>{};fillMetricSelect=()=>{};renderMetricsTab=()=>{};showNotice=()=>{};
    data={version:3,students:['a','b','c'].map((id,i)=>({id,name:'架空生徒'+(i+1),className:'1年1組',number:i+1})),tests:[],scores:[],metrics:[],interventions:[]};rebuildIndex();
    globalThis.api={getData:()=>data,importTestTemplate,validateDataset,exportTemplate,setUI(v){Object.assign(ui,v);}};`, context);
  return { context, alerts, confirms, downloads, excel: context.window.GD_EXCEL, api: context.api };
}
function set(wb, sheet, address, value) {
  const ws = wb.Sheets[sheet], style = ws[address]?.s;
  XLSX.utils.sheet_add_aoa(ws, [[value]], { origin: address });
  if (style) ws[address].s = style;
}
// Settings at the top of a sheet: B5 教科, E5 テスト名, B6 実施日, E6 種類, B7 実施学年, E7 単元名・試験シリーズ.
function settings(wb, sheet, { subject, name, date, kind, grade, series } = {}) {
  for (const [address, value] of Object.entries({ B5: subject, E5: name, B6: date, E6: kind, B7: grade, E7: series })) {
    if (value !== undefined) set(wb, sheet, address, value);
  }
}
// Field, perspective, max and question name in rows 10–13 from column F, then one row of scores per pupil from row 14.
function fill(wb, sheet, columns, scores) {
  const letters = ['F', 'G', 'H', 'I'];
  columns.forEach(([domain, perspective, max, label], i) => {
    set(wb, sheet, letters[i] + '10', domain); set(wb, sheet, letters[i] + '11', perspective);
    set(wb, sheet, letters[i] + '12', max); set(wb, sheet, letters[i] + '13', label);
  });
  scores.forEach((row, r) => row.forEach((value, i) => set(wb, sheet, letters[i] + (14 + r), value)));
}
const columns = [['架空分野A', '知識・技能', 60, '大問1'], ['架空分野B', '思考・判断・表現', 40, '大問2']];
const template = h => h.excel.testTemplate(XLSX, h.api.getData().students);
async function importWorkbook(h, wb) {
  await h.api.importTestTemplate(new Blob([await h.excel.writeBuffer(wb)]));
}

test('テスト用Excelは使い方・テスト1〜10・記入例を持ち、各シートの上に設定欄がある', async () => {
  const h = harness(), wb = template(h);
  assert.deepEqual(plain(wb.SheetNames), ['使い方', ...SHEETS, '記入例']);
  const book = new ExcelJS.Workbook(); await book.xlsx.load(await h.excel.writeBuffer(wb));
  for (const name of SHEETS) {
    const ws = book.getWorksheet(name);
    assert.equal(ws.getCell('A1').value, name + '　点数入力');
    assert.deepEqual(['A5', 'D5', 'A6', 'D6', 'A7', 'D7', 'A8'].map(a => ws.getCell(a).value),
      ['教科 ＊', 'テスト名 ＊', '実施日 ＊', 'テストの種類', '実施学年', '単元名・試験シリーズ', '満点（自動）']);
    for (const address of ['B5', 'E5', 'B6', 'E6', 'B7', 'E7']) {
      assert.equal(ws.getCell(address).value, '', name + address);
      assert.equal(ws.getCell(address).fill.fgColor.argb, 'FFFFF5D6', name + address);
    }
    const subject = ws.getCell('B5').dataValidation;
    assert.equal(subject.type, 'list');
    assert.equal(subject.errorStyle, 'warning');
    assert.match(subject.formulae[0], /国語,社会,数学,理科,英語,音楽,美術,保健体育,技術・家庭,その他/);
    assert.equal(ws.getCell('B6').dataValidation.type, 'date');
    assert.equal(ws.getCell('B6').numFmt, 'yyyy/mm/dd');
    assert.match(ws.getCell('E6').dataValidation.formulae[0], /未分類,単元テスト,定期テスト,実力テスト,その他/);
    assert.equal(ws.getCell('B7').dataValidation.formulae[0], '"1,2,3"');
    assert.equal(ws.getCell('B8').value.formula, 'SUM(12:12)');
    assert.equal(ws.getCell('B8').fill.fgColor.argb, 'FFF1F4F8');
    assert.match(ws.getCell('A2').value.formula, /B5.*E5.*B6.*B8/);
    assert.deepEqual(['A10', 'A11', 'A12'].map(a => ws.getCell(a).value), ['1 分野名 →', '2 評価の観点 →', '3 配点（この列の満点） →']);
    assert.deepEqual([1, 2, 3, 4, 5].map(c => ws.getCell(13, c).value), ['生徒ID', '学年', 'クラス', '出席番号', '氏名']);
    assert.equal(ws.getCell('A14').value, 'a');
    assert.equal(ws.getCell('E16').value, '架空生徒3');
    assert.equal(ws.getCell('A14').fill.fgColor.argb, 'FFF1F4F8');
    // No placeholder questions: an untouched sheet stays empty and is not imported.
    for (const address of ['F10', 'F11', 'F12', 'F13', 'F14', 'BC13']) assert.equal(ws.getCell(address).value, '', name + address);
    assert.equal(ws.getCell('F14').fill.fgColor.argb, 'FFFFF5D6');
    assert.equal(ws.getCell('F11').dataValidation.type, 'list');
    assert.equal(ws.getCell('BC12').dataValidation.type, 'decimal');
    assert.equal(ws.getCell('F14').dataValidation.formulae[0], 'OR(F14="",F14="欠",AND(ISNUMBER(F14),ISNUMBER(F$12),F$12>0,F14>=0,F14<=F$12))');
    assert.equal(ws.views[0].topLeftCell, 'F14');
    assert.equal(ws.columnCount, 55);
    assert.equal(ws.pageSetup.orientation, 'landscape');
    assert.equal(ws.pageSetup.printTitlesRow, '9:13');
  }
  const example = book.getWorksheet('記入例');
  assert.equal(example.getCell('B5').value, '英語');
  assert.equal(example.getCell('E6').value, '定期テスト');
  assert.deepEqual(['F11', 'G11'].map(a => example.getCell(a).value), ['知識・技能', '思考・判断・表現']);
  assert.equal(example.getCell('F15').value, 0);
  assert.equal(example.getCell('F16').value, '欠');
  assert.match(book.getWorksheet('使い方').getCell('A7').value, /5教科/);
});

test('教科の違う5シートを、それぞれのテストとして一度に取り込み、空のシートは読み飛ばす', async () => {
  const h = harness(), d = h.api.getData(), wb = template(h);
  const subjects = ['国語', '数学', '英語', '理科', '社会'];
  subjects.forEach((subject, i) => {
    settings(wb, SHEETS[i], { subject, name: '架空の第1回実力テスト', date: '2026/04/15', kind: '実力テスト', grade: 1, series: '架空シリーズ' });
    fill(wb, SHEETS[i], columns, [[50, 30], [0, 0], ['欠', '']]);
  });
  await importWorkbook(h, wb);
  assert.equal(h.alerts.length, 0, h.alerts.join('\n'));
  assert.equal(h.confirms.length, 1);
  assert.match(h.confirms[0], /5件のテストを取り込みますか/);
  assert.match(h.confirms[0], /・テスト1：国語「架空の第1回実力テスト」 2026-04-15 ／ 実力テスト・1年時/);
  assert.match(h.confirms[0], /100点満点・2問 ／ 点数のある生徒 2名・欠席 1名/);
  assert.doesNotMatch(h.confirms[0], /テスト6/);
  assert.deepEqual(plain(d.tests.map(t => t.subject)), subjects);
  for (const t of d.tests) {
    assert.equal(t.name, '架空の第1回実力テスト');
    assert.equal(t.gradeYear, 1); assert.equal(t.kind, 'proficiency'); assert.equal(t.series, '架空シリーズ');
    assert.equal(t.maxScore, 100); assert.equal(t.date, '2026-04-15');
    assert.deepEqual(plain(t.domains.map(x => x.label)), ['架空分野A', '架空分野B']);
    assert.deepEqual(plain(t.questions.map(q => q.perspective)), ['knowledge', 'thinking']);
  }
  assert.equal(new Set(d.tests.map(t => t.id)).size, 5);
  const score = (subject, id) => d.scores.find(s => s.studentId === id && s.testId === d.tests.find(t => t.subject === subject).id);
  assert.equal(score('国語', 'a').total, 80);
  assert.equal(score('社会', 'b').total, 0);
  assert.equal(score('数学', 'c').absent, true);
  assert.equal(h.api.validateDataset(d).length, 0);
});

test('同じ教科で実施日の違う単元テスト4回分を取り込み、教科一覧にない教科名も使える', async () => {
  const h = harness(), d = h.api.getData(), wb = template(h);
  const dates = ['2026/05/11', '2026/06/08', '2026/07/06', '2026/09/14'];
  dates.forEach((date, i) => {
    settings(wb, SHEETS[i], { subject: '架空の選択教科', name: `架空の単元テスト${i + 1}`, date, kind: '単元テスト', series: '架空の単元シリーズ' });
    fill(wb, SHEETS[i], [['架空分野', '', 20, '問1']], [[i + 10], [''], [i]]);
  });
  // Text typed in the date cell is accepted when it is a real date; a real Excel date is accepted too.
  set(wb, SHEETS[3], 'B6', 46279);
  await importWorkbook(h, wb);
  assert.equal(h.alerts.length, 0, h.alerts.join('\n'));
  assert.match(h.confirms[0], /4件のテストを取り込みますか/);
  assert.deepEqual(plain(d.tests.map(t => [t.subject, t.name, t.date, t.kind, t.maxScore])), [
    ['架空の選択教科', '架空の単元テスト1', '2026-05-11', 'unit', 20], ['架空の選択教科', '架空の単元テスト2', '2026-06-08', 'unit', 20],
    ['架空の選択教科', '架空の単元テスト3', '2026-07-06', 'unit', 20], ['架空の選択教科', '架空の単元テスト4', '2026-09-14', 'unit', 20]]);
  // Blank is not zero: pupil b has no record, pupil c has a real 0 on the first test.
  assert.equal(d.scores.filter(s => s.studentId === 'b').length, 0);
  assert.equal(d.scores.find(s => s.studentId === 'c' && s.testId === d.tests[0].id).total, 0);
  assert.equal(d.tests.every(t => t.gradeYear === undefined), true);
});

test('9教科を別のシート順で入力し、途中の空きシートと設定だけのシートは取り込まない', async () => {
  const h = harness(), d = h.api.getData(), wb = template(h);
  const subjects = ['国語', '社会', '数学', '理科', '英語', '音楽', '美術', '保健体育', '技術・家庭'];
  const used = [0, 1, 2, 3, 4, 6, 7, 8, 9];
  subjects.forEach((subject, i) => {
    settings(wb, SHEETS[used[i]], { subject, name: '架空の2学期期末テスト', date: '2026/12/01', kind: '定期テスト', grade: 2 });
    fill(wb, SHEETS[used[i]], [['', '', 100, '合計']], [[i * 10]]);
  });
  await importWorkbook(h, wb);
  assert.match(h.confirms[0], /9件のテストを取り込みますか/);
  assert.equal(d.tests.length, 9);
  assert.deepEqual(plain(d.tests.map(t => t.subject)), subjects);
  // Settings typed on a sheet without scores: skipped, and said so in the preview.
  const h2 = harness(), wb2 = template(h2);
  settings(wb2, 'テスト1', { subject: '国語', name: '架空テスト', date: '2026/12/01' });
  fill(wb2, 'テスト1', columns, [[10, 10]]);
  settings(wb2, 'テスト2', { subject: '数学', name: '架空の未実施テスト', date: '2026/12/02' });
  fill(wb2, 'テスト3', columns, []);
  await importWorkbook(h2, wb2);
  assert.equal(h2.api.getData().tests.length, 1);
  assert.match(h2.confirms[0], /1件のテストを取り込みますか/);
  assert.match(h2.confirms[0], /テスト2・テスト3：点数がないため取り込みません/);
});

test('点数のあるシートの必須設定の不足や不正値は、シート名を示してどのシートも取り込まない', async () => {
  for (const [label, edit, pattern] of [
    ['教科なし', wb => set(wb, 'テスト2', 'B5', ''), /「テスト2」シート：上の設定欄の「教科」（B5）/],
    ['テスト名なし', wb => set(wb, 'テスト2', 'E5', ''), /「テスト2」シート：.*「テスト名」（E5）/],
    ['実施日なし', wb => set(wb, 'テスト2', 'B6', ''), /「テスト2」シート：.*「実施日」（B6）/],
    ['実在しない日付', wb => set(wb, 'テスト2', 'B6', '2026/02/30'), /「テスト2」シート：実施日は/],
    ['実施学年', wb => set(wb, 'テスト2', 'B7', 4), /「テスト2」シート：実施学年は1〜3/],
    ['種類', wb => set(wb, 'テスト2', 'E6', '架空の種類'), /「テスト2」シート：テスト種類は/],
    ['配点を超える点数', wb => set(wb, 'テスト2', 'F15', 61), /「テスト2」シート：.*配点の範囲外/s],
    ['欠席と点数の混在', wb => set(wb, 'テスト2', 'G14', 5), /「テスト2」シート：.*欠席と点数が同じ行/s],
    ['観点の誤り', wb => set(wb, 'テスト2', 'G11', '架空の観点'), /「テスト2」シート：.*評価の観点/s],
    ['問題名のない列', wb => set(wb, 'テスト2', 'H14', 3), /「テスト2」シート：.*問題名が空欄/s],
    ['生徒IDの書き換え', wb => set(wb, 'テスト2', 'A15', 'zz'), /「テスト2」シート：/],
    ['案内行の削除', wb => set(wb, 'テスト2', 'A11', ''), /「テスト2」シート：分野名・評価の観点・配点の行/],
  ]) {
    const h = harness(), d = h.api.getData(), before = JSON.stringify(d), wb = template(h);
    settings(wb, 'テスト1', { subject: '国語', name: '架空テスト', date: '2026/04/15' });
    fill(wb, 'テスト1', columns, [[50, 30]]);
    settings(wb, 'テスト2', { subject: '数学', name: '架空テスト', date: '2026/04/15' });
    fill(wb, 'テスト2', columns, [['欠', ''], [10, 5]]);
    edit(wb);
    await importWorkbook(h, wb);
    assert.equal(JSON.stringify(d), before, label);
    assert.equal(h.confirms.length, 0, label);
    assert.match(h.alerts.join('\n'), pattern, label);
    assert.match(h.alerts.join('\n'), /ほかのシートも取り込んでいません/, label);
  }
});

test('点数のないExcel・以前の形式・記入例だけのExcelは理由を示して取り込まない', async () => {
  const h = harness(), d = h.api.getData(), before = JSON.stringify(d);
  await importWorkbook(h, template(h));
  assert.match(h.alerts.join('\n'), /点数が入力されたシートがありません/);
  for (const [sheets, pattern] of [[['① テスト設定', '② 点数入力'], /以前の形式/], [['記入例'], /テストのシートが見つかりません/]]) {
    const wb = XLSX.utils.book_new();
    for (const name of sheets) XLSX.utils.book_append_sheet(wb, template(h).Sheets[name === '記入例' ? '記入例' : 'テスト1'], name);
    await assert.rejects(h.api.importTestTemplate(new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })])), pattern);
  }
  assert.equal(JSON.stringify(d), before);
});

test('シート名を変えたりコピーしたりしても、設定欄と名簿の見出しでテストのシートと判断する', async () => {
  const h = harness(), d = h.api.getData(), wb = template(h);
  settings(wb, 'テスト1', { subject: '国語', name: '架空テスト', date: '2026/04/15' });
  fill(wb, 'テスト1', columns, [[50, 30]]);
  wb.SheetNames[1] = '国語'; wb.Sheets['国語'] = wb.Sheets['テスト1']; delete wb.Sheets['テスト1'];
  XLSX.utils.book_append_sheet(wb, JSON.parse(JSON.stringify(wb.Sheets['国語'])), '国語 (2)');
  set(wb, '国語 (2)', 'B5', '数学');
  await importWorkbook(h, wb);
  assert.equal(h.alerts.length, 0, h.alerts.join('\n'));
  assert.match(h.confirms[0], /・国語：国語[\s\S]*・国語 \(2\)：数学/);
  assert.deepEqual(plain(d.tests.map(t => t.subject)), ['国語', '数学']);
});

test('既にあるテスト、またはこのExcelの中で重なるテストは1回だけ確認し、断ると何も追加しない', async () => {
  const h = harness(), d = h.api.getData(), wb = template(h);
  for (const sheet of ['テスト1', 'テスト2']) {
    settings(wb, sheet, { subject: '国語', name: '架空テスト', date: '2026/04/15', grade: 1 });
    fill(wb, sheet, columns, [[50, 30]]);
  }
  h.context.allowImport = false;
  await importWorkbook(h, wb);
  assert.equal(h.confirms.length, 1);
  assert.match(h.confirms[0], /このExcelの中で重複しています[\s\S]*「1年・架空テスト（国語）」…テスト2/);
  assert.equal(d.tests.length, 0);
  h.context.allowImport = true; h.confirms.length = 0;
  set(wb, 'テスト2', 'B7', 2);
  await importWorkbook(h, wb);
  assert.equal(h.confirms.length, 1, 'different 実施学年 is another term: only the import itself is confirmed');
  assert.equal(d.tests.length, 2);
  h.confirms.length = 0; h.context.allowImport = false;
  await importWorkbook(h, wb);
  assert.match(h.confirms[0], /既に存在するか[\s\S]*…テスト1[\s\S]*…テスト2/);
  assert.equal(d.tests.length, 2);
});

test('「今のテストを Excel出力」は同じ形式のテスト1に設定・問題・点数を入れ、そのまま取り込める', async () => {
  const h = harness(), d = h.api.getData(), wb = template(h);
  settings(wb, 'テスト1', { subject: '英語', name: '架空の出力テスト', date: '2026/06/24', kind: '定期テスト', grade: 1, series: '架空シリーズ' });
  fill(wb, 'テスト1', columns, [[50, 30], [0, ''], ['欠', '']]);
  await importWorkbook(h, wb);
  const original = d.tests[0];
  h.api.setUI({ inTest: original.id, inClass: 'all' });
  await h.api.exportTemplate();
  assert.equal(h.downloads.length, 1, h.alerts.join('\n'));
  assert.equal(h.downloads[0].name, '架空の出力テスト_全クラス_詳しい分析_入力用.xlsx');
  const out = h.downloads[0].wb;
  assert.deepEqual(plain(out.SheetNames), ['使い方', ...SHEETS, '記入例']);
  const sheet = out.Sheets['テスト1'];
  assert.deepEqual(['B5', 'E5', 'B6', 'E6', 'B7', 'E7', 'B8'].map(a => sheet[a].v), ['英語', '架空の出力テスト', 46197, '定期テスト', 1, '架空シリーズ', 100]);
  assert.deepEqual(['F10', 'F11', 'F12', 'F13', 'F14', 'G14', 'F15', 'G15', 'F16'].map(a => sheet[a].v), ['架空分野A', '知識・技能', 60, '大問1', 50, 30, 0, '', '欠']);
  assert.equal(out.Sheets['テスト2'].F14.v, '');
  h.confirms.length = 0;
  await importWorkbook(h, out);
  assert.match(h.confirms[0], /既に存在するか/);
  const copy = d.tests[1];
  for (const key of ['name', 'subject', 'maxScore', 'kind', 'gradeYear', 'series', 'date']) assert.deepEqual(copy[key], original[key], key);
  assert.deepEqual(plain(copy.questions.map(q => [q.label, q.max, q.perspective])), plain(original.questions.map(q => [q.label, q.max, q.perspective])));
  const scoresOf = id => plain(d.scores.filter(s => s.testId === id).map(s => [s.studentId, s.total, !!s.absent]));
  assert.deepEqual(scoresOf(copy.id), scoresOf(original.id));
});

test('名簿の見出しを消したシートや、テスト以外のメモのシートを区別する', async () => {
  const h = harness(), d = h.api.getData(), before = JSON.stringify(d), wb = template(h);
  settings(wb, 'テスト1', { subject: '国語', name: '架空テスト', date: '2026/04/15' });
  fill(wb, 'テスト1', columns, [[50, 30]]);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['架空のメモ'], ['教科', '国語']]), '架空メモ');
  set(wb, 'テスト2', 'A13', '');
  await importWorkbook(h, wb);
  assert.equal(JSON.stringify(d), before);
  assert.match(h.alerts.join('\n'), /「テスト2」シート：名簿の見出し行/);
  set(wb, 'テスト2', 'A13', '生徒ID');
  await importWorkbook(h, wb);
  assert.deepEqual(plain(d.tests.map(t => t.subject)), ['国語']);
});
