'use strict';
// 横に続きがある表は右端の影で知らせ、並べ替えできる列には押す前から印を出す。グラフの説明は日本語にする。All data is fictional.
const assert = require('node:assert/strict');
module.exports = async (page, original) => {
  const make = count => ({ version: 3, name: '架空の広い表', students: [1, 2].map(n => ({ id: 's' + n, name: '架空生徒' + n, className: '架空A組', number: n })),
    tests: Array.from({ length: count }, (_, i) => ({ id: 't' + i, name: `第${i + 1}回架空テスト`, subject: '架空教科', kind: 'unit', maxScore: 100, date: `2026-05-${String(i + 1).padStart(2, '0')}`, domains: [], questions: [] })),
    scores: Array.from({ length: count }, (_, i) => [1, 2].map(n => ({ studentId: 's' + n, testId: 't' + i, total: 40 + n * 10, absent: false }))).flat(),
    metrics: [], interventions: [], settings: { rti: { tier2: 60, tier3: 40 }, adminPinHash: null } });
  const load = d => page.evaluate(v => applyJsonText(JSON.stringify(v), 'fictional-wide.json', null), d);
  const viewport = page.viewportSize(), wrap = page.locator('#listTableWrap');
  const shade = () => wrap.evaluate(el => getComputedStyle(el, '::after').visibility + ':' + getComputedStyle(el, '::after').content);
  const waitState = state => page.waitForFunction(s => (document.getElementById('listTableWrap').dataset.scroll || '') === s, state);
  try {
    await page.setViewportSize({ width: 1100, height: 800 });
    await load(make(15));
    await page.locator('[data-tab="list"]').click();
    await waitState('more');
    assert.equal(await shade(), 'visible:""');
    // 影は、送っている途中も見えている右端にある。端まで送ると消え、戻すとまた出る。
    const width = await wrap.evaluate(el => el.scrollWidth);
    await wrap.evaluate(el => { el.scrollLeft = 100; }); await waitState('more');
    await wrap.evaluate(el => { el.scrollLeft = el.scrollWidth; }); await waitState('end');
    assert.match(await shade(), /^hidden/);
    assert.equal(await wrap.evaluate(el => el.scrollWidth), width, '影を出しても表の幅は変わらない');
    await wrap.evaluate(el => { el.scrollLeft = 0; }); await waitState('more');
    // 並べ替えの印は、読み上げの名前に混ざらない。
    const icons = () => wrap.locator('.sort-icon').evaluateAll(els => els.map(el => el.dataset.dir));
    assert.ok((await icons()).length > 15 && (await icons()).every(dir => dir === 'none'));
    const button = wrap.locator('th[data-key="name"] .sort-button');
    assert.equal(await button.getAttribute('aria-label'), '氏名で並べ替え');
    await button.click();
    assert.equal(await wrap.locator('th[data-key="name"] .sort-icon').getAttribute('data-dir'), 'asc');
    assert.equal((await icons()).filter(dir => dir !== 'none').length, 1);
    // 収まる表には影を出さない。
    await load(make(1)); await page.locator('[data-tab="list"]').click(); await waitState('');
    assert.match(await shade(), /none$/);
    await page.locator('[data-tab="overview"]').click();
    const label = await page.locator('#histChart').getAttribute('aria-label');
    assert.match(label, /^得点分布.*棒グラフ.*平均 55/);
    assert.doesNotMatch(label, /This is a chart/);
  } finally {
    await page.setViewportSize(viewport);
    await page.evaluate(v => applyJsonText(JSON.stringify(v), 'fictional-restored.json', null), original);
  }
};
