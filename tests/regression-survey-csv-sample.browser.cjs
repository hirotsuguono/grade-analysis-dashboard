'use strict';
const assert = require('node:assert/strict');
const fixtures = require('./survey-fixtures.cjs');

// The CSV import can be tried with a generated fictional school. The page's bundle is swapped for
// fictional workbooks, so the sample is shaped by fictional questions and no real survey values are used.
module.exports = async (parent, fixture) => {
  const context = await parent.context().browser().newContext({ viewport: { width: 1400, height: 1000 }, reducedMotion: 'reduce' });
  await context.addInitScript(() => {
    delete window.showOpenFilePicker;
    try { localStorage.setItem('grade-dashboard-auto-update-check', 'off'); } catch (_) {}
  });
  await context.setOffline(true);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const fictional = [402, 424].map(kind => ({ fileName: `fictional-${kind}.xlsx`, base64: [Buffer.from(fixtures.officialBuffer(kind)).toString('base64')] }));
  try {
    await page.goto(parent.url());
    await page.evaluate(v => applyJsonText(JSON.stringify(v), 'fictional-csv-sample.json', null), fixture);
    await page.locator('[data-tab="survey"]').click();
    await page.evaluate(entries => { window.GD_BUNDLED_SURVEYS = [{ ...window.GD_BUNDLED_SURVEYS[0], files: entries }]; }, fictional);
    await page.locator('#surveyBundledBtn').click();
    await page.locator('#surveyOfficialApplyBtn').waitFor({ state: 'visible', timeout: 120000 });
    await page.waitForFunction(() => !document.getElementById('surveyOfficialApplyBtn').disabled);
    await page.locator('#surveyOfficialApplyBtn').click();
    await page.locator('#surveyStepSchool').waitFor({ state: 'visible' });

    // Pressing the sample button straight away works: with nothing chosen yet it selects the listed
    // questions and today's date, says so, and the apply button becomes available.
    assert.equal(await page.locator('#surveyWaveItems input[type=checkbox]:checked').count(), 0);
    assert.equal(await page.locator('#surveyWaveDate').inputValue(), '');
    await page.locator('#surveyCsvMode').check();
    assert.equal(await page.locator('#surveyCsvControls').isVisible(), true);
    assert.equal(await page.locator('#surveyParticipantControls').isVisible(), false);
    await page.locator('#surveyCsvSampleBtn').click();
    await page.waitForFunction(() => !document.getElementById('surveyCreateWaveBtn').disabled, null, { timeout: 60000 });
    assert.ok(await page.locator('#surveyWaveItems input[type=checkbox]:checked').count() > 0);
    assert.match(await page.locator('#surveyWaveDate').inputValue(), /^\d{4}-\d{2}-\d{2}$/);
    assert.match(await page.locator('#surveyStatus').textContent(), /質問（\d+件）を選択、自校の実施日を今日に設定しました/);

    // When something is missing, the preview names exactly what is left to do.
    await page.locator('#surveyClearSelectionBtn').click();
    await page.waitForFunction(() => document.getElementById('surveyCsvPreview').textContent.includes('あと1つ'));
    assert.match(await page.locator('#surveyCsvPreview').textContent(), /左の一覧で比較する質問を選ぶ/);
    assert.equal(await page.locator('#surveyCreateWaveBtn').isDisabled(), true);
    await page.locator('#surveySelectVisibleBtn').click();
    await page.locator('#surveyWaveDate').fill('2026-04-16');
    await page.waitForFunction(() => !document.getElementById('surveyCreateWaveBtn').disabled, null, { timeout: 60000 });
    const preview = await page.locator('#surveyCsvPreview').textContent();
    for (const text of ['架空の学校・生徒で作ったサンプル', '架空中学校', '生徒 60名', 'サンプル_生徒_質問.csv', 'サンプル_生徒_教科.csv', 'サンプル_学校.csv']) assert.ok(preview.includes(text), text);
    assert.equal(await page.locator('#surveyCreateWaveBtn').textContent(), 'CSVの結果を反映して比較');
    // The heading names the CSV import, and the preview table wraps inside the panel instead of pushing it wider.
    assert.equal(await page.locator('#surveyIssueTitle').textContent(), '配布されたCSVを取り込む');
    await page.setViewportSize({ width: 1280, height: 900 });
    assert.deepEqual(await page.locator('.survey-issue-panel').evaluate(panel => {
      const edge = panel.getBoundingClientRect().right - parseFloat(getComputedStyle(panel).paddingRight) + 0.5;
      return [...panel.querySelectorAll('*')].filter(el => el.getBoundingClientRect().width && el.getBoundingClientRect().right > edge).map(el => el.tagName + '#' + el.id);
    }), []);
    await page.setViewportSize({ width: 1400, height: 1000 });

    await page.locator('#surveyCreateWaveBtn').click();
    await page.locator('#surveyStepCompare').waitFor({ state: 'visible' });
    const wave = await page.evaluate(() => {
      const w = data.surveys.waves.at(-1), set = w.responseSets[0];
      return { administration: w.administration, participants: w.participants.length, results: w.results.length,
        reader: data.surveys.sources.find(s => s.id === set.sourceId).reader.id };
    });
    assert.equal(wave.administration, 'official');
    assert.equal(wave.participants, 60);
    assert.ok(wave.results > 0);
    assert.equal(wave.reader, 'mext-official-csv');
    const compared = await page.evaluate(() => {
      const w = data.surveys.waves.at(-1), result = w.results.find(r => r.type === 'distribution');
      const ref = data.surveys.references.find(r => w.referenceIds.includes(r.id) && r.instrumentId === result.instrumentId && r.type === 'distribution');
      return GD_SURVEY.compare(data.surveys, { waveId: w.id, resultId: result.id, referenceId: ref.id }).status;
    });
    assert.equal(compared, 'comparable');
    // Long answer labels in the overview wrap within their column instead of running over the numbers.
    await page.locator('#surveyOverview').waitFor({ state: 'visible' });
    assert.deepEqual(await page.locator('#surveyOverviewTable tbody tr').first().evaluate(tr => [...tr.cells].slice(0, 2).map(cell => getComputedStyle(cell).whiteSpace)), ['normal', 'normal']);
    assert.deepEqual(await page.locator('#surveyOverviewTable td').evaluateAll(cells => cells.filter(cell => cell.scrollWidth > cell.clientWidth + 1).map(cell => cell.textContent)), []);
    assert.deepEqual(errors, []);
    console.log('PASS survey CSV sample: fictional school generated from the loaded questions, previewed and compared');
  } finally { await context.close(); }
};
