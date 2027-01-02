'use strict';

const assert = require('node:assert/strict');

// 全国学力・学習状況調査は成績の分析と別の機能。調査だけのデータでは成績の画面を出さず、成績のデータでは左の列の最後に分けて置く。
module.exports = async (page, fixture) => {
  const url = page.url().split('#')[0], context = await page.context().browser().newContext({ offline: true }), tool = await context.newPage();
  const shown = ids => tool.evaluate(list => list.filter(s => document.querySelector(s).checkVisibility()), ids);
  const SCORE = ['.app-side', '#roleBtn', '#meetingMemoBtn', '.prepare-panel'];
  const open = value => tool.evaluate(v => applyJsonText(JSON.stringify(v), 'fictional-addon.json', null), value);
  const tab = () => tool.evaluate(() => [ui.tab, document.querySelector('.tab-panel.is-active').id]);
  try {
    await tool.goto(url);
    await tool.locator('#surveyStartBtn').click();
    assert.deepEqual(await tab(), ['survey', 'panel-survey']);
    assert.deepEqual(await shown(SCORE), []);
    assert.deepEqual(await shown(['#saveBtn', '#fileMenu', '#helpMenu', '#surveyFullBtn']), ['#saveBtn', '#fileMenu', '#helpMenu', '#surveyFullBtn']);
    assert.equal(await tool.evaluate(() => document.activeElement.id), 'surveyTitle');
    for (const width of [1920, 1366, 1024, 768, 390, 320]) {
      await tool.setViewportSize({ width, height: 800 });
      assert.equal(await tool.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `幅${width}`);
    }
    await tool.setViewportSize({ width: 1366, height: 768 });

    // 保存した調査だけのデータを開き直しても同じ画面。画面の状態はデータに書かない
    const saved = await tool.evaluate(() => JSON.parse(JSON.stringify(data)));
    assert.equal(JSON.stringify(saved).includes('surveyOnly'), false);
    await tool.evaluate(() => { dirty = false; }); await tool.reload();
    assert.equal(await open(saved), true);
    assert.deepEqual(await tab(), ['survey', 'panel-survey']); assert.deepEqual(await shown(SCORE), []);

    // 成績のデータを開くと、いつもの画面に戻る
    assert.equal(await open(fixture), true);
    assert.deepEqual(await tab(), ['overview', 'panel-overview']);
    assert.deepEqual(await shown(SCORE.slice(0, 3)), SCORE.slice(0, 3));
    await tool.locator('[data-tab="survey"]').click();
    assert.deepEqual(await shown(['.app-side', '#surveyFullBtn']), ['.app-side']);

    // 名簿・テスト・メモのどれかがあれば、調査の結果が入っていても成績の画面を出す
    for (const extra of [fixture, { ...saved, meetingMemos: [{}] }, { ...saved, students: [{}] }]) {
      assert.equal(await tool.evaluate(v => isSurveyOnly(v), { ...extra, surveys: saved.surveys }), false);
    }

    // 開けないファイルを選んでも、調査だけの画面のまま
    await tool.evaluate(() => { dirty = false; });
    await open(saved);
    const before = await tool.evaluate(() => JSON.stringify(data));
    await tool.evaluate(() => { applyJsonText('{', 'fictional-broken.json', null); });
    await tool.evaluate(() => document.querySelectorAll('dialog[open]').forEach(d => d.close()));
    assert.equal(await tool.evaluate(() => JSON.stringify(data)), before); assert.deepEqual(await shown(SCORE), []);

    // 「名簿と成績も使う」で、データを変えずにすべての画面を出し、名簿の登録場所を示す
    await tool.locator('#surveyFullBtn').click();
    assert.equal(await tool.evaluate(() => JSON.stringify(data)), before);
    assert.deepEqual(await tab(), ['overview', 'panel-overview']);
    assert.deepEqual(await shown([...SCORE, '#prepareRoster']), [...SCORE, '#prepareRoster']);
    assert.equal(await tool.evaluate(() => document.activeElement.dataset.tab), 'overview');

    // 幅の狭い画面では、全国学力・学習状況調査を成績の画面と同じ行に混ぜない
    for (const width of [900, 390]) {
      await tool.setViewportSize({ width, height: 800 });
      const [meeting, survey] = await tool.evaluate(() => ['meeting', 'survey'].map(name => document.querySelector(`[data-tab="${name}"]`).getBoundingClientRect()).map(r => ({ top: r.top, bottom: r.bottom })));
      assert.ok(survey.top >= meeting.bottom, `幅${width}`);
      assert.equal(await tool.locator('.tab-group-extra .tab-group-title').isVisible(), true);
    }
    const [guide] = await Promise.all([context.waitForEvent('page'), tool.locator('[data-tab="survey"]').click().then(() => tool.locator('.survey-heading-actions a').click())]);
    await guide.waitForLoadState(); assert.ok(guide.url().endsWith('/files/manual.html#national-survey'));
    assert.match(await guide.locator('#national-survey h2').textContent(), /^全国学力・学習状況調査/);
  } finally { await context.close(); }
};
