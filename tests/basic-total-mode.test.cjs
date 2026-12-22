'use strict';
// 基本（合計点だけ）と詳しい分析のモード、合計点形式のテスト用Excel。値はすべて架空。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const { webcrypto } = require('node:crypto');
const root = process.env.DASHBOARD_ROOT || path.join(__dirname, '..', 'src', 'files');
const xlsx = require(path.join(root, 'vendor/xlsx.full.min.js'));
const scriptSource = fs.readFileSync(path.join(root, 'script.js'), 'utf8').replace(/\ninit\(\);\s*$/, '');
const R = { header: 12, first: 13 };

const students = () => [
  { id: 's1', name: '架空生徒001', className: '1年1組', number: 1 },
  { id: 's2', name: '架空生徒002', className: '1年1組', number: 2 },
  { id: 's3', name: '架空生徒003', className: '1年1組', number: 3 },
];
const dataset = (settings = {}) => ({ version: 3, name: '架空', students: students(), tests: [], scores: [], metrics: [], interventions: [],
  settings: { rti: { tier2: 60, tier3: 40 }, adminPinHash: null, ...settings } });

function harness() {
  const alerts = [], downloads = [];
  const context = vm.createContext({ Blob, DecompressionStream, console, crypto: webcrypto, TextEncoder, setTimeout() {},
    XLSX: { ...xlsx, writeFile(wb, name) { downloads.push({ wb, name }); } },
    alert(message) { alerts.push(message); }, confirm() { return true; },
    window: { addEventListener() {} },
    document: { addEventListener() {}, getElementById() { return null; }, createElement() { return { click() {} }; } },
  });
  vm.runInContext(fs.readFileSync(path.join(root, 'import-core.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(root, 'excel-templates.js'), 'utf8'), context);
  context.window.GD_EXCEL.download = (wb, name) => downloads.push({ wb, name });
  vm.runInContext(scriptSource + `
    markDirty = function() {}; renderAll = function() {}; updateSaveStatus = function() {};
    globalThis.api = { importTestTemplate, issueNewTestTemplate, exportTemplate, validateDataset, inferAnalysisMode,
      setData(d) { data = d; rebuildIndex(); }, setUI(v) { Object.assign(ui, v); } };`, context);
  return { api: context.api, alerts, downloads, core: context.window.GD_IMPORT };
}
const rowsOf = (wb, name = 'テスト1') => xlsx.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '' });
function fileFromRows(rows) {
  const wb = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(wb, xlsx.utils.aoa_to_sheet(rows), 'テスト1');
  return new Blob([xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' })]);
}
// The issued basic sheet with settings typed in.
async function issuedBasicRows(h, { subject = '数学', name = '架空単元テスト', date = '2026-06-10', max } = {}) {
  await h.api.issueNewTestTemplate();
  const rows = rowsOf(h.downloads.at(-1).wb);
  rows[4][1] = subject; rows[4][4] = name; rows[5][1] = date;
  if (max !== undefined) rows[7][1] = max;
  return rows;
}

test('分析モードは、分野・問題を入れたテストがあれば詳しい分析、なければ基本と判断する', () => {
  const h = harness();
  assert.equal(h.api.inferAnalysisMode(dataset()), 'basic');
  assert.equal(h.api.inferAnalysisMode({ tests: [{ maxScore: 100, questions: [], domains: [] }] }), 'basic');
  assert.equal(h.api.inferAnalysisMode({ tests: [{ maxScore: 100, questions: [{ key: 'q1', max: 100 }] }] }), 'detailed');
  assert.deepEqual(Array.from(h.api.validateDataset(dataset({ analysisMode: 'detailed' }))), []);
  assert.ok(h.api.validateDataset(dataset({ analysisMode: 'fancy' })).some(m => m.includes('analysisMode')));
});

test('基本モードのテスト用Excelは、満点100の入力欄と「点数」1列だけ', async () => {
  const h = harness(); h.api.setData(dataset({ analysisMode: 'basic' }));
  await h.api.issueNewTestTemplate();
  const wb = h.downloads[0].wb;
  assert.equal(h.downloads[0].name, 'テスト取込テンプレート.xlsx');
  assert.deepEqual(wb.SheetNames, ['使い方', ...Array.from({ length: 10 }, (_, i) => 'テスト' + (i + 1)), '記入例']);
  for (const name of wb.SheetNames.slice(1, 11)) {
    const rows = rowsOf(wb, name);
    assert.deepEqual([rows[4][0], rows[4][3], rows[5][0], rows[7][0]], ['教科 ＊', 'テスト名 ＊', '実施日 ＊', '満点 ＊']);
    assert.equal(rows[7][1], 100);
    assert.equal(wb.Sheets[name].B8.f, undefined);
    assert.deepEqual(rows[R.header].slice(0, 6), ['生徒ID', '学年', 'クラス', '出席番号', '氏名', '点数']);
    assert.deepEqual(rows[R.first].slice(0, 5), ['s1', '1', '1', 1, '架空生徒001']);
    assert.ok(!rows.some(r => r[0] === '2 評価の観点 →'));
  }
  // 発行したままのシートは点数がないので、取り込む対象にならない。
  const layout = h.core.testSheetLayout(rowsOf(wb));
  assert.equal(layout.format, 'total');
  assert.equal(h.core.hasScoreEntries(rowsOf(wb), layout), false);
});

test('合計点のシートを取り込むと、問題なしのテストになり、空欄・0点・欠席を区別する', async () => {
  const h = harness(), d = dataset({ analysisMode: 'basic' }); h.api.setData(d);
  const rows = await issuedBasicRows(h, { max: 50 });
  rows[R.first][5] = 42; rows[R.first + 1][5] = 0; rows[R.first + 2][5] = '欠';
  await h.api.importTestTemplate(fileFromRows(rows));
  assert.equal(d.tests.length, 1, h.alerts.join('\n'));
  const t = d.tests[0];
  assert.deepEqual([t.subject, t.name, t.date, t.maxScore], ['数学', '架空単元テスト', '2026-06-10', 50]);
  assert.deepEqual([t.questions.length, t.domains.length], [0, 0]);
  assert.deepEqual(d.scores.map(s => [s.studentId, s.total, !!s.absent]), [['s1', 42, false], ['s2', 0, false], ['s3', null, true]]);
  assert.deepEqual(Array.from(h.api.validateDataset(d)), []);
});

test('合計点のシートの誤り（満点超え・満点なし・G列より右の入力）は、どれも取り込まない', async () => {
  for (const edit of [
    rows => { rows[R.first][5] = 101; },
    rows => { rows[7][1] = ''; rows[R.first][5] = 10; },
    rows => { rows[R.first][5] = 10; rows[R.first][6] = 5; },
    rows => { rows[R.first][5] = '十点'; },
  ]) {
    const h = harness(), d = dataset(); h.api.setData(d);
    const rows = await issuedBasicRows(h);
    edit(rows);
    await h.api.importTestTemplate(fileFromRows(rows));
    assert.equal(d.tests.length, 0);
    assert.ok(h.alerts.length >= 1);
  }
});

test('合計点だけのテストは、基本モードなら合計点の形式で書き出し、そのまま読み戻せる', async () => {
  const h = harness(), d = dataset({ analysisMode: 'basic' });
  d.tests.push({ id: 't1', name: '架空定期テスト', subject: '国語', date: '2026-07-01', maxScore: 80, kind: 'regular', series: '', gradeYear: 1, domains: [], questions: [] });
  d.scores.push({ studentId: 's1', testId: 't1', total: 64, domains: {}, questions: {} }, { studentId: 's2', testId: 't1', absent: true, total: null, domains: {}, questions: {} });
  h.api.setData(d); h.api.setUI({ inTest: 't1', inClass: 'all' });
  await h.api.exportTemplate();
  const rows = rowsOf(h.downloads[0].wb);
  assert.equal(h.downloads[0].name, '架空定期テスト_全クラス_入力用.xlsx');
  assert.deepEqual([rows[4][1], rows[4][4], rows[7][0], rows[7][1]], ['国語', '架空定期テスト', '満点 ＊', 80]);
  assert.deepEqual([rows[R.first][5], rows[R.first + 1][5], rows[R.first + 2][5]], [64, '欠', '']);
  const d2 = dataset(); h.api.setData(d2);
  await h.api.importTestTemplate(fileFromRows(rows));
  assert.equal(d2.tests[0].maxScore, 80);
  assert.equal(d2.tests[0].kind, 'regular');
  assert.deepEqual(d2.scores.map(s => [s.studentId, s.total, !!s.absent]), [['s1', 64, false], ['s2', null, true]]);
});

test('詳しい分析モードでは、これまでどおり分野・観点・配点つきのExcelを発行する', async () => {
  const h = harness(); h.api.setData(dataset({ analysisMode: 'detailed' }));
  await h.api.issueNewTestTemplate();
  const wb = h.downloads[0].wb, rows = rowsOf(wb);
  assert.equal(h.downloads[0].name, 'テスト取込テンプレート_詳しい分析用.xlsx');
  assert.equal(rows[10][0], '2 評価の観点 →');
  assert.equal(wb.Sheets['テスト1'].B8.f, 'SUM(12:12)');
  assert.equal(h.core.testSheetLayout(rows).format, 'detailed');
});
