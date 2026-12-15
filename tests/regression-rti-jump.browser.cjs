'use strict';
// #34: from 個人推移 and 相関分析, open the pupil's support progress in 支援（RTI）. All data is fictional.
const assert = require('node:assert/strict');
module.exports = async (page, original) => {
  const students = [['a', '架空生徒A', 1], ['b', '架空生徒B', 2], ['c', '架空生徒C', 3]].map(([id, name, number]) => ({ id, name, className: '架空A組', number }));
  const d = { version: 3, name: '架空の支援移動', students,
    tests: [{ id: 't', name: '架空テスト', subject: '数学', kind: 'unit', maxScore: 100, date: '2026-05-01' }],
    scores: [['a', 40], ['b', 70], ['c', 90]].map(([studentId, total]) => ({ studentId, testId: 't', total })),
    metrics: [{ id: 'm', label: '架空指標', type: 'number', values: { a: 1, b: 2, c: 3 } }],
    interventions: [
      { id: 'a-old', studentId: 'a', title: '架空の古い支援', subject: 'all', kind: 'all', startDate: '2026-04-01', status: 'active' },
      { id: 'a-new', studentId: 'a', title: '架空の新しい支援', subject: '数学', kind: 'all', startDate: '2026-05-01', status: 'active' },
      { id: 'a-done', studentId: 'a', title: '架空の完了支援', subject: 'all', kind: 'all', startDate: '2026-06-01', endDate: '2026-06-20', status: 'done' },
      { id: 'b-done', studentId: 'b', title: '架空の完了支援B', subject: 'all', kind: 'all', startDate: '2026-04-01', endDate: '2026-05-20', status: 'done' },
    ], settings: { rti: { tier2: 60, tier3: 40 }, adminPinHash: null } };
  const selected = () => page.evaluate(() => [ui.tab, ui.rtiSelectedIv]);
  try {
    await page.evaluate(v => applyJsonText(JSON.stringify(v), 'fictional-rti-jump.json', null), d);
    // 個人推移: the latest active record wins over an older active one and a later completed one.
    await page.locator('[data-tab="trend"]').click();
    await page.locator('#trendClearBtn').click(); await page.locator('#studentList li[data-sid="a"]').click();
    await page.locator('#trendSupportProgress').click();
    assert.deepEqual(await selected(), ['rti', 'a-new']);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'rtiProgressTitle');
    await page.locator('[data-tab="trend"]').click();
    await page.locator('#trendClearBtn').click(); await page.locator('#studentList li[data-sid="c"]').click();
    assert.equal(await page.locator('#trendSupportProgress').isVisible(), false);
    assert.match(await page.locator('#trendSupportSummary').textContent(), /まだ支援の記録がありません/);

    // 相関分析: choose from the list (keyboard) or by clicking a point.
    await page.locator('[data-tab="metrics"]').click();
    await page.locator('#corrX').selectOption('m:m'); await page.locator('#corrY').selectOption('t:t');
    assert.equal(await page.locator('#corrStudent').isVisible(), true);
    assert.equal(await page.locator('#corrProgressBtn').isVisible(), false);
    await page.locator('#corrStudentSelect').selectOption('b');
    assert.match(await page.locator('#corrStudentInfo').textContent(), /架空生徒B.*完了した.*架空の完了支援B/);
    await page.locator('#corrProgressBtn').click();
    assert.deepEqual(await selected(), ['rti', 'b-done']);
    await page.locator('[data-tab="metrics"]').click();
    await page.evaluate(() => echarts.getInstanceByDom(document.getElementById('corrChart')).trigger('click', { data: { sid: 'c' } }));
    assert.equal(await page.locator('#corrStudentSelect').inputValue(), 'c');
    assert.match(await page.locator('#corrStudentInfo').textContent(), /架空生徒C.*まだ支援の記録がありません/);
    assert.equal(await page.locator('#corrProgressBtn').isVisible(), false);
    await page.locator('#corrAddSupport').click();
    assert.equal(await page.locator('#ivDialog').isVisible(), true);
    assert.match(await page.locator('#ivDialogTitle').textContent(), /架空生徒C/);
    await page.locator('#ivTitle').fill('架空の新規支援'); await page.locator('#ivForm button[type="submit"]').click();
    assert.equal(await page.locator('#corrProgressBtn').isVisible(), true);
    assert.match(await page.locator('#corrStudentInfo').textContent(), /実施中の支援「架空の新規支援」/);
  } finally {
    await page.evaluate(() => document.getElementById('ivDialog').close());
    await page.evaluate(v => applyJsonText(JSON.stringify(v), 'fictional-restored.json', null), original);
  }
};
