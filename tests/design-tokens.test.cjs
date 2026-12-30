'use strict';

// 色・文字サイズの共通の決まりと、グラフの横軸の折り返し。名前はすべて架空。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const read = name => fs.readFileSync(path.join(__dirname, '../src/files', name), 'utf8');
const css = read('style.css'), survey = read('survey.css');
const context = vm.createContext({ window: { addEventListener() {} }, document: { addEventListener() {}, getElementById() { return null; } } });
vm.runInContext(read('script.js').replace(/\ninit\(\);\s*$/, '') + '\nglobalThis.api = { PALETTE, TIER_COLORS, CORR_TIERS, CHART_FONT, chartAria, chartDescription, wrapAxisLabel, fitCategoryLabels, lineLabels, LEGEND_GRID };', context);
const api = context.api, plain = value => JSON.parse(JSON.stringify(value));

test('Tier colours are the same in the stylesheet, the scatter and the support chart, and are not used for series', () => {
  for (const tier of [1, 2, 3]) {
    assert.equal(css.match(new RegExp(`--tier-${tier}: (#[0-9a-f]{6});`))[1], api.TIER_COLORS[tier]);
    assert.equal(api.CORR_TIERS.find(t => t.tier === tier).color, api.TIER_COLORS[tier]);
    assert.ok(!api.PALETTE.includes(api.TIER_COLORS[tier]));
  }
  assert.equal(new Set(api.PALETTE).size, 8);
});

test('screen styles use the shared font sizes and colour variables', () => {
  const screen = css.slice(css.indexOf('}\n')).replace(/[^{}]*(\.karte|\.meeting-print)[^{}]*\{[^{}]*\}/g, '') + survey;
  assert.deepEqual(screen.match(/font-size: ?[\d.]+px/g), null);
  const direct = [...new Set(screen.match(/#[0-9a-f]{3,8}\b(?=[;\s}])/g))];
  assert.deepEqual(direct.filter(c => !['#fff', '#f5b400'].includes(c)), []);
  const setByScript = ['--gap', '--meeting-memo-offset', '--page-scrollbar-width']; // 実行時に値が入る
  for (const name of new Set((css + survey).match(/var\((--[\w-]+)/g).map(v => v.slice(4)))) {
    assert.ok(css.includes(name + ':') || survey.includes(name + ':') || setByScript.includes(name), name + ' is defined');
  }
});

test('the smallest text on screen is 14px, in the stylesheet and in the charts', () => {
  const sizes = [...css.slice(0, css.indexOf('}\n')).matchAll(/--fs-[a-z]+: (\d+)px;/g)].map(m => Number(m[1]));
  assert.deepEqual([sizes.length, Math.min(...sizes)], [5, 14]);
  assert.equal(api.CHART_FONT, 14);
  for (const name of ['script.js', 'survey-ui.js']) assert.ok([...read(name).matchAll(/fontSize: (\d+)/g)].every(m => Number(m[1]) >= 14), name);
});

test('charts are described to screen readers in Japanese, with the title, unit and main values', () => {
  const x = (...data) => ({ type: 'category', data }), y = { type: 'value', name: '得点率（%）' };
  assert.equal(api.chartDescription({ xAxis: x('架空1', '架空2', '架空3'), yAxis: y, series: [{ type: 'bar', data: [0, null, { value: 40 }] }] }, ' 架空の\n 見出し '),
    '架空の 見出し。棒グラフ。架空1 0%、架空3 40%。', '空欄は0として読まない');
  assert.equal(api.chartDescription({ xAxis: x('架空1', '架空2'), yAxis: y, series: [{ name: '架空A', type: 'line', data: [10, 20] }, { name: '架空B', type: 'line', data: [null, null] }] }),
    '折れ線グラフ。架空A：最初は架空1 10%、最後は架空2 20%。架空B：データなし。');
  const many = Array.from({ length: 20 }, (_, i) => i);
  assert.equal(api.chartDescription({ xAxis: x(...many.map(i => '問' + i)), yAxis: y, series: [{ type: 'bar', data: many }] }), '棒グラフ。最も高いのは問19 19%、最も低いのは問0 0%。');
  assert.equal(api.chartDescription({ xAxis: x('問1'), yAxis: y, series: [{ type: 'boxplot', data: [[1, 2, 3, 4, 5]] }] }), '箱ひげ図。中央値は問1 3%。');
  assert.match(plain(api.chartAria({ series: [] }, '架空')).label.description, /^架空。/);
});

test('long test names wrap instead of slanting, and narrow charts skip labels', () => {
  assert.equal(api.wrapAxisLabel('9年・第1回架空テスト', 50), '9年・\n第1回\n架空');
  assert.equal(api.wrapAxisLabel('テスト', 50), 'テスト', 'a name is never emptied');
  const option = width => {
    const o = { xAxis: { type: 'category', data: Array.from({ length: 10 }, (_, i) => `9年・第${i + 1}回架空テスト`) }, grid: { left: 44, right: 20, bottom: 40 } };
    api.fitCategoryLabels(o, width); return o;
  };
  assert.deepEqual([option(1800), option(600), option(300)].map(o => o.xAxis.axisLabel.interval), [0, 0, 1]);
  assert.equal(option(1800).xAxis.axisLabel.formatter('9年・第1回架空テスト'), '9年・第1回架空テスト');
  assert.ok(option(600).grid.bottom > option(1800).grid.bottom);
  assert.equal(option(600).xAxis.axisLabel.rotate, 0);
});

test('names are written at line ends only when they do not collide', () => {
  const line = (name, ...data) => ({ name, data });
  const named = [line('架空A', 10, 80), line('架空B', 20, 50)];
  assert.equal(api.lineLabels(named, api.LEGEND_GRID).legend.show, false);
  assert.equal(named[0].endLabel.formatter(), '架空A');
  for (const series of [[line('架空A', 80), line('架空B', 78)], [line('架空A', 80), line('架空B', null)], [10, 30, 50, 70, 90].map(v => line('架空' + v, v))]) {
    assert.equal(api.lineLabels(series, api.LEGEND_GRID).legend.data.length, series.length);
    assert.ok(series.every(s => !s.endLabel));
  }
});

test('patterns are added only when two or more bar series stand side by side', () => {
  const show = series => plain(api.chartAria({ series })).decal.show;
  assert.deepEqual([show([{ type: 'bar' }]), show([{ type: 'bar' }, { type: 'bar' }]), show([{ type: 'line' }, { type: 'line' }]), show([{ type: 'bar', stack: 'a' }, { type: 'bar', stack: 'a' }])], [false, true, false, false]);
});
