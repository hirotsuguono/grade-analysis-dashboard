'use strict';
// 上部の準備欄は、登録済みのデータではたたみ、何もないデータでは手順を見せるため開く。選択は記憶する。All data is fictional.
const assert = require('node:assert/strict');
module.exports = async (page, original) => {
  const empty = { version: 3, name: '架空の準備欄', students: [{ id: 'a', name: '架空生徒A', className: '架空A組', number: 1 }],
    tests: [], scores: [], metrics: [], interventions: [], settings: { rti: { tier2: 60, tier3: 40 }, adminPinHash: null } };
  const filled = { ...empty, tests: [{ id: 't', name: '架空テスト', subject: '数学', kind: 'unit', maxScore: 100, date: '2026-05-01', domains: [], questions: [] }] };
  const load = d => page.evaluate(v => applyJsonText(JSON.stringify(v), 'fictional-prepare.json', null), d);
  const toggle = page.locator('#prepareToggleBtn'), body = page.locator('#prepareBody');
  const expectOpen = async open => {
    assert.equal(await body.isVisible(), open);
    assert.equal(await toggle.getAttribute('aria-expanded'), String(open));
    assert.equal(await page.locator('#prepareTestTemplateBtn').isVisible(), open);
  };
  const height = () => page.locator('.prepare-panel').evaluate(el => el.getBoundingClientRect().height);
  try {
    await page.evaluate(() => localStorage.removeItem('grade-dashboard-prepare-panel'));
    await load(filled);
    await expectOpen(false);
    // たたんでも登録状況は見える。
    assert.equal(await page.locator('#prepareStatus').isVisible(), true);
    assert.match(await page.locator('#prepareStatus').textContent(), /生徒 1名 ／ テスト 1回/);
    const collapsed = await height();
    // キーボードで開ける。フォーカスはボタンに残る。
    await toggle.focus(); await page.keyboard.press('Enter');
    await expectOpen(true);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'prepareToggleBtn');
    assert.equal(collapsed, 0, 'たたんだ準備欄は本文の場所を取らない');
    assert.ok(await height() > 0);
    // 選んだ状態は、タブを替えても、データを開き直しても続く。
    await page.locator('[data-tab="input"]').click(); await expectOpen(true);
    await load(filled); await expectOpen(true);
    await toggle.click(); await load(filled); await expectOpen(false);
    // 何も登録していないデータでは、たたむ選択をしていても手順を見せる。最初のテストを足しても勝手に閉じない。
    await load(empty); await expectOpen(true);
    // 進み具合は、色だけでなく文字でも示す。
    const steps = () => page.locator('.prepare-steps li').evaluateAll(els => els.map(el => [el.querySelector('.step-state').textContent, el.getAttribute('aria-current')]));
    assert.deepEqual(await steps(), [['完了', null], ['いまここ', 'step'], ['', null]]);
    await page.evaluate(t => { data.tests.push(t); renderAll(); }, filled.tests[0]);
    await expectOpen(true);
    assert.deepEqual(await steps(), [['完了', null], ['完了', null], ['いまここ', 'step']]);
  } finally {
    await page.evaluate(() => localStorage.removeItem('grade-dashboard-prepare-panel'));
    await page.evaluate(v => applyJsonText(JSON.stringify(v), 'fictional-restored.json', null), original);
  }
};
