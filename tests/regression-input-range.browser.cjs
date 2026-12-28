'use strict';
// 範囲外の点数・指標は途中まで打った値を残さず未入力に戻し、赤い欄があるうちは保存を止める。
// 相関の「比べるもの」は基準と別のテストを初期選択し、同じものを選んだら r=1 を出さずに案内する。All data is fictional.
const assert = require('node:assert/strict');
const { expectAppMessage } = require('./app-messages.cjs');
module.exports = async (page, original) => {
  const students = [['a', '架空生徒A', 1], ['b', '架空生徒B', 2], ['c', '架空生徒C', 3]].map(([id, name, number]) => ({ id, name, className: '架空A組', number }));
  const test = (id, date) => ({ id, name: '架空テスト' + id, subject: '数学', kind: 'unit', maxScore: 100, date, domains: [], questions: [] });
  const d = { version: 3, name: '架空の範囲外入力', students,
    // 配列の並びと実施日の並びをわざと逆にする（初期値が同じテストになった原因）。
    tests: [test('t2', '2026-06-01'), test('t3', '2026-07-01'), test('t1', '2026-05-01')],
    scores: ['a', 'b', 'c'].flatMap((s, i) => ['t1', 't2', 't3'].map((t, j) => ({ studentId: s, testId: t, total: 40 + i * 20 + j * 5, domains: {}, questions: {} }))),
    metrics: [], interventions: [], settings: { rti: { tier2: 60, tier3: 40 }, adminPinHash: null, analysisMode: 'basic' } };
  try {
    await page.evaluate(v => applyJsonText(JSON.stringify(v), 'fictional-input-range.json', null), d);

    // 相関：基準は最新の t3、比べるものはその次に新しい t2。
    await page.locator('[data-tab="metrics"]').click();
    assert.deepEqual(await page.evaluate(() => [ui.corrY, ui.corrX]), ['t:t3', 't:t2']);
    assert.deepEqual([await page.locator('#corrY').inputValue(), await page.locator('#corrX').inputValue()], ['t:t3', 't:t2']);
    assert.doesNotMatch(await page.locator('#corrBanner').textContent(), /同じもの/);
    await page.locator('#corrX').selectOption('t:t3');
    assert.equal(await page.locator('#corrBanner').isVisible(), true);
    assert.match(await page.locator('#corrBanner').textContent(), /同じものが選ばれています/);
    assert.equal(await page.locator('#corrTierNote').isVisible(), false);
    await page.locator('#corrX').selectOption('t:t1');
    assert.doesNotMatch(await page.locator('#corrBanner').textContent(), /同じもの/);

    // 点数：「101」と1文字ずつ打っても、途中の「10」を残さない。
    await page.locator('[data-tab="input"]').click();
    await page.evaluate(() => { ui.inSubject = 'all'; ui.inClass = 'all'; ui.inTest = 't3'; renderAll(); });
    const cell = page.locator('#scoreTableWrap input.cell-input[data-sid="a"]');
    await cell.fill('');
    await cell.pressSequentially('101');
    assert.equal(await cell.getAttribute('aria-invalid'), 'true');
    assert.equal(await page.evaluate(() => getScore('a', 't3')?.total ?? null), null);
    assert.equal(await page.locator('[data-rate="a"]').textContent(), '');
    assert.match(await page.locator('#inputStatus').textContent(), /未入力 1名/);
    // マウスを重ねなくても、範囲外の理由と直し方が画面で分かる。
    const reason = page.locator('#inputInvalid');
    assert.match(await reason.textContent(), /範囲外の入力が 1か所.*0から満点まで.*未入力として/);
    await page.locator('#scoreTableWrap input.cell-input[data-sid="b"]').fill('-5');
    assert.match(await reason.textContent(), /範囲外の入力が 2か所/);
    await page.locator('#scoreTableWrap input.cell-input[data-sid="b"]').fill('70');
    assert.match(await reason.textContent(), /範囲外の入力が 1か所/);

    // 赤い欄があるうちは保存ダイアログを開かず、理由を示す。
    const message = await expectAppMessage(page, () => page.locator('#saveBtn').click(), /範囲外の値が 1か所/);
    assert.match(message, /未入力として扱われて/);
    assert.equal(await page.locator('#saveDialog').isVisible(), false);
    await page.waitForFunction(() => document.activeElement?.dataset?.sid === 'a');

    // 直せば保存できる。
    await cell.fill('100');
    assert.equal(await cell.getAttribute('aria-invalid'), 'false');
    assert.equal(await reason.isVisible(), false);
    assert.equal(await page.evaluate(() => getScore('a', 't3').total), 100);
    await page.locator('#saveBtn').click();
    assert.equal(await page.locator('#saveDialog').isVisible(), true);
    await page.locator('#saveCloseBtn').click();

    // 指標も同じ：5段階で「55」と打っても「5」を残さない。
    await page.evaluate(() => {
      data.metrics.push({ id: 'm1', label: '架空アンケート', type: 'scale', values: { a: 3 } });
      ui.metricId = 'm1'; ui.tab = 'metrics'; renderAll();
    });
    await page.locator('[data-tab="metrics"]').click();
    await page.locator('#metViewInputBtn').click();
    const metric = page.locator('input.metric-input[data-sid="a"]');
    await metric.fill('');
    await metric.pressSequentially('55');
    assert.equal(await metric.getAttribute('aria-invalid'), 'true');
    assert.equal(await page.evaluate(() => data.metrics[0].values.a ?? null), null);
    assert.match(await page.locator('#metricInvalid').textContent(), /範囲外の入力が 1か所.*1〜5の整数/);
    await expectAppMessage(page, () => page.locator('#saveBtn').click(), /範囲外の値が 1か所/);
    await metric.fill('4');
    assert.equal(await page.evaluate(() => data.metrics[0].values.a), 4);
    assert.equal(await page.locator('#metricInvalid').isVisible(), false);
  } finally {
    await page.evaluate(() => { for (const dlg of document.querySelectorAll('dialog[open]')) dlg.close(); });
    await page.evaluate(v => applyJsonText(JSON.stringify(v), 'fictional-reset.json', null), original);
  }
};
