'use strict';

// 相関分析のTier（支援（RTI）と同じしきい値）。データはすべて架空。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '../src/files/script.js'), 'utf8').replace(/\ninit\(\);\s*$/, '');

function harness() {
  const elements = new Map(), alerts = [];
  const element = id => {
    if (!elements.has(id)) elements.set(id, { innerHTML: '', textContent: '', hidden: false, value: '', disabled: false });
    return elements.get(id);
  };
  let lastChartOption;
  const instance = { setOption(option) { lastChartOption = option; }, clear() { lastChartOption = undefined; } };
  const context = vm.createContext({
    window: { addEventListener() {} },
    document: { addEventListener() {}, getElementById: element },
    alert(message) { alerts.push(message); },
    echarts: { registerTheme() {}, getInstanceByDom() { return instance; } },
    instance,
  });
  vm.runInContext(source + `
    chart=()=>instance;
    updateRoleUI=()=>{};
    renderAll=()=>{ if(ui.tab==='metrics') renderCorrelation(); };
    globalThis.api={ applyJsonText, renderCorrelation, assignCorrTiers, ui };
  `, context);
  const { applyJsonText, ...api } = context.api;
  const load = data => assert.equal(applyJsonText(JSON.stringify(data), 'fictional.json', null), true, alerts.join('\n'));
  return { element, load, getOption: () => lastChartOption, ...api };
}

const TH = { tier2: 60, tier3: 40 };
const tiersOf = (h, rates, th = TH) => {
  const result = h.assignCorrTiers(rates.map((rate, i) => ({ id: 'p' + i, rate })), th);
  return { ...result, list: rates.map((_, i) => result.tierOf.get('p' + i) ?? null) };
};

test('score rates use the RTI thresholds, with boundaries in the higher tier', () => {
  const h = harness();
  const r = tiersOf(h, [100, 60, 59.9, 40, 39.9, 0]);
  assert.deepEqual(r.list, [1, 1, 2, 2, 3, 3]);
  assert.deepEqual({ ...r.counts }, { 1: 2, 2: 2, 3: 2 });
  assert.equal(r.scored, 6); assert.equal(r.missing, 0);
  // しきい値を変えると区分も変わる
  assert.deepEqual(tiersOf(h, [75, 65, 45], { tier2: 70, tier3: 50 }).list, [1, 2, 3]);
});

test('a tier may be empty and a single student still gets a tier', () => {
  const h = harness();
  const r = tiersOf(h, [90, 85, 95]);
  assert.deepEqual({ ...r.counts }, { 1: 3, 2: 0, 3: 0 });
  assert.deepEqual(tiersOf(h, [30]).list, [3]);
  assert.equal(tiersOf(h, []).tierOf.size, 0);
});

test('blank scores are left without a tier and are not treated as zero', () => {
  const h = harness();
  const r = tiersOf(h, [80, null, 0, undefined, 50, NaN]);
  assert.equal(r.scored, 3); assert.equal(r.missing, 3);
  assert.deepEqual(r.list, [1, null, 3, null, 2, null]);
});

// 2クラス×6名。1組は高得点寄り、2組は低得点寄り。2組の1名は未受験。
function dataset() {
  const students = [], scores = [], values = {};
  const plan = { '1年1組': [95, 90, 85, 80, 75, 70], '1年2組': [60, 55, 50, 45, 40, null] };
  for (const [className, totals] of Object.entries(plan)) {
    totals.forEach((total, i) => {
      const id = `tier-${className}-${i + 1}`;
      students.push({ id, name: '架空生徒' + id, number: i + 1, className });
      if (total != null) scores.push({ studentId: id, testId: 'tier-test', total });
      values[id] = 10 + i;
    });
  }
  return {
    version: 3, students, scores,
    tests: [{ id: 'tier-test', name: '架空テスト', subject: '数学', maxScore: 100 }],
    metrics: [{ id: 'tier-metric', label: '架空の学習時間', type: 'number', values }],
    interventions: [],
    settings: { rti: { tier2: 60, tier3: 40 }, adminPinHash: null },
  };
}

test('tiers filter the scatter, banner and comparison table within the class scope', () => {
  const h = harness();
  h.ui.tab = 'metrics';
  h.load(dataset());
  // 基準の初期値は最新のテスト
  assert.equal(h.ui.corrY, 't:tier-test');
  h.ui.corrX = 'm:tier-metric';
  h.renderCorrelation();

  const note = h.element('corrTierNote').textContent;
  assert.match(note, /基準のテスト「架空テスト・数学」の得点率/);
  assert.match(note, /Tier 1：60%以上、Tier 2：40%以上60%未満、Tier 3：40%未満/);
  assert.match(note, /未受験・空欄の1名はTierなし/);
  // しきい値の変え方は、画面の説明欄（基準・比べるもの・Tierの決め方）にいつも載せる
  const html = fs.readFileSync(path.join(__dirname, '../src/Index.html'), 'utf8');
  assert.match(html.slice(html.indexOf('id="metViewAnalysis"'), html.indexOf('id="metViewInput"')), /しきい値の設定/);
  assert.match(h.element('metTier').innerHTML, /Tier 1（60%以上）/);
  assert.equal(h.element('corrTierCard').hidden, false);
  // 95〜60 の7名がTier 1、55〜40 の4名がTier 2、Tier 3 は0名
  const table = h.element('corrTierTableWrap').innerHTML;
  assert.match(table, /基準の平均[\s\S]*比べるものの平均/);
  assert.match(table, /Tier 1<\/span>（60%以上）<\/td><td>7名<\/td><td>79\.3<\/td><td>12\.1<\/td>/);
  assert.match(h.element('corrBanner').innerHTML, /基準 <strong>架空テスト・数学（合計）<\/strong> × 比べるもの <strong>架空の学習時間/);
  assert.match(h.getOption().yAxis.name, /^基準：/);
  assert.match(h.getOption().xAxis.name, /^比べるもの：/);
  assert.match(table, /Tier 2<\/span>（40%以上60%未満）<\/td><td>4名/);
  assert.match(table, /Tier 3<\/span>（40%未満）<\/td><td>0名<\/td><td>—<\/td><td>—<\/td><td>計算できません（3名未満）/);
  assert.match(table, /人数が少ないため参考/);
  assert.match(table, /全体<\/td><td>11名/);
  const scatter = () => h.getOption().series.filter(s => s.type === 'scatter');
  assert.deepEqual(Array.from(scatter(), s => s.symbol), ['triangle', 'circle']);
  assert.match(scatter()[0].name, /^Tier 1/);

  h.ui.metTier = '2';
  h.renderCorrelation();
  assert.equal(h.element('corrTierCard').hidden, true);
  assert.match(h.element('corrBanner').innerHTML, /（Tier 2：40%以上60%未満）/);
  assert.match(h.element('corrBanner').innerHTML, /対象 4 名/);
  assert.deepEqual(Array.from(scatter().flatMap(s => s.data), p => p.oy).sort(), [40, 45, 50, 55]);

  // クラスで絞ると、そのクラスのTier 2 の生徒だけ
  h.ui.metClass = '1年1組';
  h.renderCorrelation();
  assert.match(h.element('corrBanner').innerHTML, /現在 0 名・Tier 2/);
  h.ui.metClass = '1年2組';
  h.renderCorrelation();
  assert.equal(Array.from(scatter().flatMap(s => s.data)).length, 4);
});

test('threshold changes apply to the tiers of the 基準 test', () => {
  const h = harness();
  h.ui.tab = 'metrics';
  const d = dataset();
  d.settings.rti = { tier2: 90, tier3: 70 };
  h.load(d);
  h.ui.corrX = 'm:tier-metric';
  h.renderCorrelation();
  assert.match(h.element('corrTierNote').textContent, /Tier 1：90%以上、Tier 2：70%以上90%未満、Tier 3：70%未満/);
  assert.match(h.element('corrTierTableWrap').innerHTML, /Tier 1<\/span>（90%以上）<\/td><td>2名/);
});

test('only survey vs survey shows the Tierを決めるテスト select (default: newest test)', () => {
  const h = harness();
  h.ui.tab = 'metrics';
  const d = dataset();
  d.metrics.push({ id: 'tier-metric-2', label: '架空の読書量', type: 'number', values: Object.fromEntries(d.students.map((s, i) => [s.id, i % 4])) });
  // 以前の架空テスト：全員 30点（Tier 3）
  d.tests.unshift({ id: 'old-test', name: '以前の架空テスト', subject: '数学', maxScore: 100, date: '2026-04-10' });
  d.tests[1].date = '2026-07-10';
  d.scores.push(...d.students.map(s => ({ studentId: s.id, testId: 'old-test', total: 30 })));
  h.load(d);
  assert.equal(h.ui.corrY, 't:tier-test');
  h.renderCorrelation();
  assert.equal(h.element('metTierTestField').hidden, true);

  h.ui.corrY = 'm:tier-metric'; h.ui.corrX = 'm:tier-metric-2'; h.ui.metTier = '1';
  h.renderCorrelation();
  assert.equal(h.element('metTierTestField').hidden, false);
  assert.match(h.element('metTierTest').innerHTML, /<option value="">最新のテスト（架空テスト・数学）<\/option><option value="old-test">/);
  assert.equal(h.element('metTier').disabled, false);
  assert.match(h.element('corrTierNote').textContent, /^各生徒のTierは「架空テスト・数学」の得点率/);
  assert.match(h.element('corrBanner').innerHTML, /基準 <strong>架空の学習時間<\/strong> × 比べるもの <strong>架空の読書量/);
  assert.match(h.element('corrBanner').innerHTML, /対象 7 名/);

  // 比べるものがテストなら、Tierはそのテストで決まり、選ぶ欄は出さない
  h.ui.corrX = 't:old-test';
  h.renderCorrelation();
  assert.equal(h.element('metTierTestField').hidden, true);
  assert.match(h.element('corrTierNote').textContent, /^各生徒のTierは比べるもののテスト「以前の架空テスト・数学」/);
  h.ui.corrX = 'm:tier-metric-2';

  h.ui.metTierTest = 'old-test'; h.ui.metTier = 'all';
  h.renderCorrelation();
  assert.match(h.element('corrTierNote').textContent, /「以前の架空テスト・数学」の得点率/);
  assert.match(h.element('corrTierTableWrap').innerHTML, /Tier 3<\/span>（40%未満）<\/td><td>12名/);
});

test('without any test the tier filter is disabled and reset', () => {
  const h = harness();
  h.ui.tab = 'metrics';
  const d = dataset();
  d.tests = []; d.scores = [];
  d.metrics.push({ id: 'tier-metric-2', label: '架空の読書量', type: 'number', values: Object.fromEntries(d.students.map((s, i) => [s.id, i % 4])) });
  h.load(d);
  // 同じものどうしは案内だけになるため、2つの指標を比べる。
  h.ui.corrX = 'm:tier-metric'; h.ui.corrY = 'm:tier-metric-2'; h.ui.metTier = '2';
  h.renderCorrelation();
  assert.equal(h.ui.metTier, 'all');
  assert.equal(h.element('metTier').disabled, true);
  assert.match(h.element('corrTierNote').textContent, /テストの得点を入力/);
  assert.equal(h.element('metTierTestField').hidden, true);
});
