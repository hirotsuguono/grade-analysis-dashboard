'use strict';
// Excel貼り付けで、途中の空欄の行があっても下の点数を別の生徒へずらさない。All data is fictional.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const files = path.join(__dirname, '../src/files');
const source = fs.readFileSync(path.join(files, 'script.js'), 'utf8').replace(/\ninit\(\);\s*$/, '');

function harness({ questions = false, scores = [], metricValues = {} } = {}) {
  const input = {
    version: 3, name: '架空の貼り付け確認',
    students: ['a', 'b', 'c', 'd'].map((id, i) => ({ id, name: `架空生徒${i + 1}`, number: i + 1, className: '架空A組' })),
    tests: [{ id: 't', name: '架空テスト', subject: '英語', maxScore: 100,
      questions: questions ? ['q1', 'q2'].map(key => ({ key, label: key, max: 50, domain: 'd1' })) : [],
      domains: questions ? [{ key: 'd1', label: '架空分野', max: 100 }] : [] }],
    scores, metrics: [{ id: 'm', label: '架空の指標', type: 'number', values: metricValues }],
    interventions: [], settings: { rti: { tier2: 60, tier3: 40 }, adminPinHash: null },
  };
  const messages = [];
  const ctx = vm.createContext({ input, console, messages, window: { addEventListener() {} },
    document: { addEventListener() {}, getElementById: () => ({}), querySelector: () => null } });
  vm.runInContext(fs.readFileSync(path.join(files, 'import-core.js'), 'utf8'), ctx);
  vm.runInContext(source + `\ndata=input;rebuildIndex();ui.inTest='t';ui.inClass=ui.metClass='all';ui.metricId='m';
    renderInput=renderMetricTable=renderCorrelation=markDirty=()=>{};showMessage=s=>messages.push(s);`, ctx);
  const read = code => JSON.parse(JSON.stringify(vm.runInContext(code, ctx)));
  const paste = (handler, text, row, col) => {
    ctx.event = { clipboardData: { getData: () => text }, preventDefault() {} };
    ctx.cell = { dataset: { row: String(row), col: String(col) } };
    vm.runInContext(`${handler}(event,cell)`, ctx);
  };
  return {
    messages, read,
    pasteScores: (text, row = 0, col = 0) => paste('handleCellPaste', text, row, col),
    pasteMetric: (text, row = 0) => paste('handleMetricPaste', text, row, 0),
    totals: () => read("data.students.map(s=>getScore(s.id,'t')?.total??null)"),
    answers: () => read("data.students.map(s=>getScore(s.id,'t')?.questions??null)"),
  };
}
const total = (studentId, value) => ({ studentId, testId: 't', total: value, domains: {}, questions: {} });

// [説明, 貼り付ける文字列, 先頭の生徒から順の結果]
const columns = [
  ['途中の空欄', '11\n\n13\n', [11, null, 13, null]],
  ['続いた空欄', '11\n\n\n14\n', [11, null, null, 14]],
  ['先頭の空欄', '\n12\n13\n', [null, 12, 13, null]],
  ['末尾の改行なし', '11\n\n13', [11, null, 13, null]],
  ['末尾の空欄と改行', '11\n12\n\n\n', [11, 12, null, null]],
  ['CRLF', '11\r\n\r\n13\r\n', [11, null, 13, null]],
  ['CRLFで先頭の空欄', '\r\n12\r\n', [null, 12, null, null]],
  ['0点と空欄の区別', '0\n\n13\n', [0, null, 13, null]],
  ['空欄だけ', '\n\n\n', [null, null, null, null]],
];
for (const [name, text, expected] of columns) {
  test(`合計点の貼り付け：${name}`, () => {
    const h = harness(); h.pasteScores(text);
    assert.deepEqual(h.totals(), expected);
    // 空欄の生徒には、0点も空の記録も作らない。
    assert.equal(h.read('data.scores.length'), expected.filter(v => v !== null).length);
    assert.deepEqual(h.messages, []);
  });
  test(`指標の貼り付け：${name}`, () => {
    const h = harness(); h.pasteMetric(text);
    assert.deepEqual(h.read("data.students.map(s=>data.metrics[0].values[s.id]??null)"), expected);
    assert.deepEqual(h.messages, []);
  });
}
test('空欄の行の生徒は、入力済みの点数・指標を変更しない', () => {
  const h = harness({ scores: [total('a', 50), total('b', 60), total('c', 70)], metricValues: { a: 5, b: 6, c: 7 } });
  h.pasteScores('11\n\n13\n'); h.pasteMetric('11\n\n13\n');
  assert.deepEqual(h.totals(), [11, 60, 13, null]);
  assert.deepEqual(h.read('data.metrics[0].values'), { a: 11, b: 6, c: 13 });
});
test('途中の生徒から貼り付けても、空欄の位置を保つ', () => {
  const h = harness(); h.pasteScores('12\n\n14\n', 1);
  assert.deepEqual(h.totals(), [null, 12, null, 14]);
});
test('複数列：空の行もタブだけの行も位置を保ち、空セルは変更しない', () => {
  for (const blank of ['', '\t']) for (const eol of ['\n', '\r\n']) {
    const h = harness({ questions: true });
    h.pasteScores(['10\t20', blank, '30\t', '\t40', ''].join(eol));
    assert.deepEqual(h.answers(), [{ q1: 10, q2: 20 }, null, { q1: 30 }, { q2: 40 }]);
    assert.deepEqual(h.totals(), [30, null, null, null]); // 一部だけの入力は合計にしない
  }
});
test('問題1つ分の縦1列でも位置を保つ', () => {
  const h = harness({ questions: true }); h.pasteScores('10\n\n30\n', 0, 1);
  assert.deepEqual(h.answers(), [{ q2: 10 }, null, { q2: 30 }, null]);
});
test('問題ごとの点数がない旧データの合計を、空欄の行で消さない', () => {
  for (const blank of ['', '\t']) {
    const h = harness({ questions: true, scores: [total('b', 80)] });
    h.pasteScores(`10\t20\n${blank}\n30\t40\n`);
    assert.deepEqual(h.totals(), [30, 80, 70, null]);
  }
});
