'use strict';
// 基本（合計点だけ）では分野・問題の画面を隠し、設定で「詳しい分析も使う」を選ぶと表示する。点数は消さない。All data is fictional.
const assert = require('node:assert/strict');
module.exports = async (page, original) => {
  const students = [['a', '架空生徒A', 1], ['b', '架空生徒B', 2]].map(([id, name, number]) => ({ id, name, className: '架空A組', number }));
  const d = { version: 3, name: '架空の基本モード', students,
    tests: [
      { id: 'tq', name: '架空問題別テスト', subject: '英語', kind: 'unit', maxScore: 20, date: '2026-05-01',
        domains: [{ key: 'd1', label: '架空分野', max: 20 }], questions: [{ key: 'q1', label: '問1', max: 10, domain: 'd1' }, { key: 'q2', label: '問2', max: 10, domain: 'd1' }] },
      { id: 'tt', name: '架空合計テスト', subject: '英語', kind: 'unit', maxScore: 100, date: '2026-06-01', domains: [], questions: [] },
    ],
    scores: [
      { studentId: 'a', testId: 'tq', total: 15, domains: { d1: 15 }, questions: { q1: 7, q2: 8 } },
      { studentId: 'a', testId: 'tt', total: 80, domains: {}, questions: {} },
    ],
    metrics: [], interventions: [], settings: { rti: { tier2: 60, tier3: 40 }, adminPinHash: null, analysisMode: 'basic' } };
  const visible = sel => page.locator(sel).isVisible();
  try {
    await page.evaluate(v => applyJsonText(JSON.stringify(v), 'fictional-basic-mode.json', null), d);
    await page.locator('[data-tab="overview"]').click();
    assert.equal(await visible('[data-tab="analysis"]'), false);
    assert.equal(await visible('#ovDomainCard'), false);
    await page.locator('[data-tab="input"]').click();
    assert.equal(await visible('#editClassificationBtn'), false);
    // 問題ごとに入力したテストは、基本では合計を表示するだけ。
    await page.evaluate(() => { ui.inSubject = 'all'; ui.inTest = 'tq'; renderAll(); });
    assert.equal(await page.locator('#scoreTableWrap input.cell-input').count(), 0);
    assert.match(await page.locator('#scoreTableWrap').textContent(), /問題ごとに入力されています/);
    // 合計点だけのテストは、そのまま合計を入力できる。
    await page.evaluate(() => { ui.inTest = 'tt'; renderAll(); });
    assert.equal(await page.locator('#scoreTableWrap input.cell-input[data-q="__total__"]').count(), 2);
    // テストの追加は満点だけ。
    await page.locator('#addTestBtn').click();
    assert.equal(await visible('#tfDetailed'), false);
    assert.equal(await visible('#tfBasicNote'), true);
    await page.locator('#tfCancel').click();
    // 左右キーでは隠れたタブを飛ばす。
    await page.locator('[data-tab="rti"]').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => ui.tab), 'list');

    // 設定で詳しい分析に切り替えると表示され、点数はそのまま残る。
    await page.locator('#roleBtn').click();
    await page.locator('#adminSubmit').click();
    await page.locator('#settingsBtn').click();
    assert.equal(await page.locator('#setModeBasic').isChecked(), true);
    await page.locator('#setModeDetailed').check();
    await page.locator('#settingsForm button[type=submit]').click();
    await page.waitForFunction(() => data.settings.analysisMode === 'detailed');
    assert.equal(await visible('[data-tab="analysis"]'), true);
    await page.locator('[data-tab="input"]').click();
    await page.evaluate(() => { ui.inTest = 'tq'; renderAll(); });
    assert.equal(await page.locator('#scoreTableWrap input.cell-input[data-q="q1"]').count(), 2);
    assert.deepEqual(await page.evaluate(() => data.scores.find(s => s.testId === 'tq').questions), { q1: 7, q2: 8 });

    // 基本に戻して分野・問題分析タブを開いていたら、概要へ移る。
    await page.locator('[data-tab="analysis"]').click();
    await page.locator('#settingsBtn').click();
    await page.locator('#setModeBasic').check();
    await page.locator('#settingsForm button[type=submit]').click();
    await page.waitForFunction(() => data.settings.analysisMode === 'basic');
    assert.equal(await page.evaluate(() => ui.tab), 'overview');
    assert.equal(await page.evaluate(() => data.scores.find(s => s.testId === 'tq').questions.q2), 8);
  } finally {
    await page.evaluate(() => { for (const dlg of document.querySelectorAll('dialog[open]')) dlg.close(); });
    if (await page.evaluate(() => isAdmin)) await page.locator('#adminExitBtn').click().catch(() => {});
    await page.evaluate(v => applyJsonText(JSON.stringify(v), 'fictional-restored.json', null), original);
  }
};
