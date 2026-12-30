'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const paired = require('../src/files/paired-comparison.js');
const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'files', 'script.js'), 'utf8').replace(/\ninit\(\);\s*$/, '');

// rows: one array of totals per fictional student; maxes: full marks per test.
function harness(rows, maxes, rti = { tier2: 60, tier3: 40 }) {
  const elements = {};
  const element = id => elements[id] ||= { innerHTML: '', textContent: '', hidden: false, closest() { return this; }, querySelector() { return this; }, querySelectorAll() { return []; } };
  const students = rows.map((_, i) => ({ id: 's' + i, name: '架空生徒' + i, className: '1年1組', number: i + 1 }));
  const tests = maxes.map((maxScore, j) => ({ id: 't' + j, name: '架空テスト' + j, subject: '数学', kind: 'regular', gradeYear: 1, date: `2026-0${j + 4}-01`, maxScore, domains: [], questions: [] }));
  const scores = rows.flatMap((r, i) => r.flatMap((total, j) => total == null ? [] : [{ studentId: 's' + i, testId: 't' + j, total, domains: {}, questions: {} }]));
  const context = vm.createContext({
    input: { version: 3, students, tests, scores, metrics: [], interventions: [], settings: { rti } },
    window: { addEventListener() {}, GD_PAIRED: paired }, document: { addEventListener() {}, getElementById: element },
  });
  vm.runInContext(source + `
    data = input; rebuildIndex(); globalThis.options = {};
    chart = id => ({ setOption(value) { options[id] = value; } });
    ui.ovTest = data.tests.at(-1).id; ui.trendSubject = '数学';`, context);
  return { element, run: code => vm.runInContext(code, context), read: code => JSON.parse(JSON.stringify(vm.runInContext(code, context))) };
}

test('しきい値ちょうどの得点率は、どの満点・どのしきい値でもそのしきい値以上として判定する', () => {
  const h = harness([[0]], [100]);
  const wrong = h.read(`(() => { const wrong = [];
    for (let max = 1; max <= 300; max++) for (let total = 1; total < max; total++) {
      const at = total * 100 / max; if (!Number.isInteger(at) || at < 2 || at > 98) continue;
      data.settings.rti = { tier2: at, tier3: 1 };
      const rate = total / max * 100;
      if (rtiTierOf(rate) !== 1 || assignCorrTiers([{ id: 'x', rate }], data.settings.rti).tierOf.get('x') !== 1) wrong.push([total, max]);
    } return wrong; })()`);
  assert.deepEqual(wrong, []);
  const groups = paired.groupedSummary([[58 / 100 * 100, 60], [57 / 100 * 100, 60], [29 / 100 * 100, 40]], { tier2: 58, tier3: 29 });
  assert.deepEqual(groups.map(g => g.n), [3, 1, 2, 0]);
});

test('しきい値にわずかに届かない得点率は切り上げない', () => {
  const h = harness([[0]], [100]);
  assert.equal(h.run('rtiTierOf(59.99)'), 2);
  assert.equal(h.run('rtiTierOf(39.999)'), 3);
  assert.equal(h.run('rtiTierOf(60)'), 1);
  assert.equal(h.run('rtiTierOf(null)'), null);
  assert.equal(h.run('rtiTierOf(0)'), 3);
});

test('3回の平均がちょうど40%の生徒はTier 2になる', () => {
  const h = harness([[4, 58, 58]], [100, 100, 100]);
  assert.ok(h.run("rtiRateFor('s0', '数学', 'avg', 'all').rate") < 40, 'the raw average carries rounding noise');
  assert.equal(h.run("rtiTierOf(rtiRateFor('s0', '数学', 'avg', 'all').rate)"), 2);
});

test('上がり下がりが打ち消し合った平均変化は0とし、上がった・下がったと表示しない', () => {
  const h = harness([[57, 58], [29, 28], [55, 57], [70, 68]], [100, 100]);
  const all = h.read('groupComparisonData(data.students, data.tests[0], data.tests[1]).groups[0]');
  assert.deepEqual([all.meanChange, all.t, all.dz], [0, 0, 0]);
  assert.match(h.run('comparisonReading(groupComparisonData(data.students, data.tests[0], data.tests[1]).groups[0])'), /変わっていません/);
  // 本当に小さい変化は0にしない
  const small = harness([[5000, 5001], [6000, 6000], [7000, 7000]], [10000, 10000]);
  assert.ok(small.run('groupComparisonData(data.students, data.tests[0], data.tests[1]).groups[0].meanChange') > 0.003);
});

test('推移のグラフは得点率で描き、満点の違うテストを同じ物差しで並べる', () => {
  const h = harness([[40, 80], [20, 40]], [50, 100]);
  h.run("renderOverviewTrend(); ui.trendSelected = new Set(['s0']); renderTrendChart()");
  assert.deepEqual(h.read('options.ovTrendChart.series.map(s => s.data)'), [[60, 60], [60, 60]]);
  assert.deepEqual(h.read('options.trendChart.series.map(s => s.data)'), [[80, 80], [60, 60]]);
  const tip = h.run("options.trendChart.tooltip.formatter([{ name: '架空', seriesName: '架空生徒0', seriesIndex: 0, dataIndex: 0, value: 80 }, { seriesName: '全体平均', seriesIndex: 1, dataIndex: 0, value: 60 }])");
  assert.match(tip, /架空生徒0: 80%（40 \/ 50点）/);
  assert.match(tip, /全体平均: 60%$/);
});

test('だれも受けていない回を省いても、吹き出しの点数がずれない', () => {
  const h = harness([[null, 80], [null, 40]], [50, 100]);
  h.run("ui.trendSelected = new Set(['s0']); renderTrendChart()");
  assert.match(h.run("options.trendChart.tooltip.formatter([{ name: '', seriesName: 'x', seriesIndex: 0, dataIndex: 0, value: 80 }])"), /80 \/ 100点/);
});

test('一覧の平均は、満点が混ざるときだけ得点率にする', () => {
  const cell = h => h.read("(() => { const c = listColumns().find(v => v.kind === 'avg'); return [c.label, listCell(c, data.students[0])]; })()");
  assert.deepEqual(cell(harness([[40, 80]], [50, 100])), ['平均得点率', { raw: 80, rate: 80 }]);
  assert.deepEqual(cell(harness([[40, 80]], [100, 100])), ['平均', { raw: 60, rate: 60 }]);
});

test('傾向から外れた生徒が6名を超えたら残りの人数を示し、全員が直線上なら表示しない', () => {
  const h = harness([[0]], [100]);
  h.run(`const draw = points => { const mx = mean(points.map(p => p.x)), my = mean(points.map(p => p.y));
    const slope = points.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0) / points.reduce((a, p) => a + (p.x - mx) ** 2, 0);
    renderCorrOutliers(points.map((p, i) => ({ name: '架空' + i, className: '1年1組', ...p })), { label: 'X' }, { label: 'Y' }, pearson(points.map(p => [p.x, p.y])), mx, my, slope); };
    draw(Array.from({ length: 60 }, (_, i) => ({ x: i, y: i + (i % 7 === 3 ? 30 : i % 7 === 5 ? -30 : 0) })));`);
  const html = h.element('corrOutliers').innerHTML;
  const shown = html.match(/outlier-chip"/g).length, more = [...html.matchAll(/ほか(\d+)名/g)].map(m => Number(m[1]));
  assert.equal(shown, 12);
  assert.equal(more.length, 2);
  assert.ok(more.every(n => n > 0));
  h.run('draw([1.1, 2.3, 3.7, 4.9, 5.3, 6.1, 7.7].map(x => ({ x, y: x * 3 })))');
  assert.equal(h.element('corrOutlierCard').hidden, true);
});

test('ばらつきが計算誤差だけのデータから巨大な効果量を出さない', () => {
  const h = harness([[0]], [100]);
  assert.equal(h.run('pairedCohensDz([[10, 11], [13, 14], [17, 18], [20, 21], [7, 8]].map(([a, b]) => [a / 30 * 100, b / 30 * 100]))'), null);
  assert.equal(h.run('independentCohensD([0.1, 0.1, 0.1], [0.3, 0.3, 0.3])'), null);
});

test('概要の推移は選択中のテストと同じ種類だけをつなぎ、種類を選び直せる', () => {
  const h = harness([[50, 80, 60, 20], [70, 90, 80, 40]], [100, 100, 100, 50]);
  const points = () => { h.run('renderOverviewTrend()'); return h.read('options.ovTrendChart.series[0].data'); };
  assert.deepEqual(points(), [60, 85, 70, 60]);
  assert.equal(h.element('ovTrendKindField').hidden, true, '1種類だけなら選ぶ欄を出さない');

  h.run("data.tests[1].kind = data.tests[3].kind = 'proficiency'; data.tests[0].kind = 'midterm'");
  assert.deepEqual(points(), [85, 60], '選択中の実力テストと同じ種類だけ');
  assert.equal(h.element('ovTrendKindField').hidden, false);
  assert.equal(h.element('ovTrendKind').value, 'proficiency');
  h.run("ui.ovTrendKind = 'regular'");
  assert.deepEqual(points(), [60, 70], '旧形式の中間は定期テストとして扱う');
  h.run("ui.ovTrendKind = 'all'");
  assert.deepEqual(points(), [60, 85, 70, 60]);
  h.run("ui.ovTrendKind = 'unit'");
  assert.deepEqual(points(), [85, 60], 'その教科にない種類は選択中のテストに合わせる');
});
