'use strict';
const assert = require('node:assert/strict');

// Controls on one toolbar row share a vertical centre: buttons inside the dashed Excel group line up with
// the buttons and selects outside it, and the list's pivot input keeps its "%" on the same line.
module.exports = async (parent, fixture) => {
  const context = await parent.context().browser().newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  await context.addInitScript(() => {
    delete window.showOpenFilePicker;
    try { localStorage.setItem('grade-dashboard-auto-update-check', 'off'); } catch (_) {}
  });
  await context.setOffline(true);
  const page = await context.newPage();
  try {
    await page.goto(parent.url());
    await page.evaluate(v => applyJsonText(JSON.stringify(v), 'fictional-alignment.json', null), fixture);
    await page.locator('#roleBtn').click();
    await page.locator('#adminSubmit').click();
    await page.waitForFunction(() => isAdmin);
    const mid = id => page.evaluate(id => { const b = document.getElementById(id).getBoundingClientRect(); return (b.top + b.bottom) / 2; }, id);
    const sameRow = async (ids, where) => {
      const mids = await Promise.all(ids.map(mid));
      assert.ok(Math.max(...mids) - Math.min(...mids) < 2, `${where}: ${ids.map((id, i) => id + '@' + mids[i].toFixed(1)).join(', ')}`);
    };

    await page.locator('[data-tab="input"]').click();
    await sameRow(['newTestTplBtn', 'importTestBtn', 'deleteTestBtn', 'addTestBtn'], 'score input toolbar');

    await page.locator('[data-tab="metrics"]').click();
    await page.locator('#metViewInputBtn').click();
    await sameRow(['metricSel', 'metInputClass', 'metricTplBtn', 'importMetricBtn', 'deleteMetricBtn', 'addMetricBtn'], 'metric toolbar');

    await page.locator('[data-tab="list"]').click();
    await sameRow(['listMode', 'listPivot', 'listExportBtn'], 'list toolbar');
    const unit = await page.evaluate(() => {
      const input = document.getElementById('listPivot').getBoundingClientRect();
      const wrap = document.getElementById('listPivot').parentElement.getBoundingClientRect();
      return { inputH: input.height, wrapH: wrap.height };
    });
    assert.ok(unit.wrapH <= unit.inputH + 1, 'the "%" unit must stay on the pivot input line');
    console.log('PASS toolbar controls share a row centre; pivot unit stays inline');
  } finally { await context.close(); }
};
