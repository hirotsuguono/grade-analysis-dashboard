'use strict';
// 概要の推移は、選んだテストと同じ種類だけをつなぐ。種類は選び直せて、1種類だけのときは欄を出さない。All data is fictional.
const assert = require('node:assert/strict');
module.exports = async (page, original) => {
  const make = kinds => ({ version: 3, name: '架空の種類の混ざった成績', students: [1, 2].map(n => ({ id: 's' + n, name: '架空生徒' + n, className: '架空A組', number: n })),
    tests: kinds.map((kind, i) => ({ id: 't' + i, name: `架空テスト${i + 1}`, subject: '架空教科', kind, maxScore: 100, date: `2026-0${i + 4}-10`, domains: [], questions: [] })),
    scores: kinds.flatMap((_, i) => [1, 2].map(n => ({ studentId: 's' + n, testId: 't' + i, total: 40 + i * 10, absent: false }))),
    metrics: [], interventions: [], settings: { rti: { tier2: 60, tier3: 40 }, adminPinHash: null } });
  const load = async d => { await page.evaluate(v => applyJsonText(JSON.stringify(v), 'fictional-kinds.json', null), d); await page.locator('[data-tab="overview"]').click(); };
  const field = page.locator('#ovTrendKindField'), select = page.locator('#ovTrendKind');
  const rates = () => page.evaluate(() => echarts.getInstanceByDom(document.getElementById('ovTrendChart')).getOption().series[0].data);
  const title = () => page.locator('.card:has(#ovTrendChart) h3').textContent();
  try {
    await load(make(['proficiency', 'regular', 'proficiency', 'regular']));
    await page.locator('#ovTest').selectOption('t3');
    assert.equal(await select.inputValue(), 'regular');
    assert.deepEqual(await select.locator('option').allTextContents(), ['定期テスト', '実力テスト', '全種類']);
    assert.deepEqual(await rates(), [50, 70]);
    assert.match(await title(), /定期テスト/);
    await select.selectOption('all');
    assert.deepEqual(await rates(), [40, 50, 60, 70]);
    assert.match(await title(), /全種類/);
    await page.locator('#ovClass').selectOption('架空A組');
    assert.equal(await select.inputValue(), 'all', 'クラスを変えても選んだ種類は残る');
    await page.locator('#ovTest').selectOption('t2');
    assert.equal(await select.inputValue(), 'proficiency', 'テストを選び直すと、そのテストの種類に合わせる');
    assert.deepEqual(await rates(), [40, 60]);
    await page.emulateMedia({ media: 'print' });
    assert.equal(await field.isVisible(), false, '紙では見出しに種類が出るので、欄は出さない');
    await page.emulateMedia({ media: null });
    await load(make(['unit', 'unit']));
    assert.equal(await field.isVisible(), false);
    assert.deepEqual(await rates(), [40, 50]);
  } finally {
    await page.emulateMedia({ media: null });
    await load(original);
  }
};
