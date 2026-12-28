'use strict';
const assert = require('node:assert/strict');
const ExcelJS = require('../src/files/vendor/exceljs.min.js');
const fixtures = require('./survey-fixtures.cjs');

// The comparison step lists every question of the selected survey wave with the answer whose share differs
// most from the benchmark, sorted by the size of that gap, and opens the detailed view from each row.
module.exports = async (parent, fixture) => {
  const context = await parent.context().browser().newContext({ viewport: { width: 1400, height: 1000 }, acceptDownloads: true, reducedMotion: 'reduce' });
  await context.addInitScript(() => {
    delete window.showOpenFilePicker;
    try { localStorage.setItem('grade-dashboard-auto-update-check', 'off'); } catch (_) {}
  });
  await context.setOffline(true);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const xlsxType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const go = step => page.locator('.survey-workflow [data-survey-go="' + step + '"]').click();
  const readDownload = async event => { const d = await event, chunks = []; for await (const c of await d.createReadStream()) chunks.push(c); return Buffer.concat(chunks); };
  try {
    await page.goto(parent.url());
    await page.evaluate(v => applyJsonText(JSON.stringify(v), 'fictional-overview.json', null), fixture);
    await page.locator('[data-tab="survey"]').click();
    await page.locator('#surveyOfficialInput').setInputFiles([402, 424].map(kind => ({ name: `fictional-${kind}.xlsx`, mimeType: xlsxType, buffer: Buffer.from(fixtures.officialBuffer(kind)) })));
    await page.locator('#surveyOfficialApplyBtn').waitFor({ state: 'visible', timeout: 60000 });
    await page.locator('#surveyOfficialApplyBtn').click();
    await page.waitForFunction(() => data.surveys?.sources.length >= 1);

    // National data only: there is no school result, so there is no overview.
    await go('compare');
    assert.equal(await page.locator('#surveyOverview').isVisible(), false);

    // A wave with three questions entered as school counts.
    await go('school');
    const boxes = page.locator('#surveyWaveItems input[type=checkbox]');
    for (let i = 0; i < 3; i++) await boxes.nth(i).check();
    await page.locator('[data-survey-input-kind="aggregate"]').check();
    if (!await page.locator('#surveyWaveSettings').evaluate(el => el.open)) await page.locator('#surveyWaveSettings summary').click();
    await page.locator('#surveyWaveDate').fill('2026-05-20');
    await page.locator('#surveyAdministration').selectOption('official');
    await page.locator('#surveyAggregateMode').selectOption('count');
    await page.locator('#surveyWaveOwnership').selectOption('public');
    const event = page.waitForEvent('download');
    await page.locator('#surveyCreateWaveBtn').click();
    const book = new ExcelJS.Workbook(); await book.xlsx.load(await readDownload(event));
    const sheet = book.getWorksheet('集計入力');
    // Per question: total, option A, option B, other, no response. Fictional national shares are A 30%, B 50%.
    const counts = [[20, 7, 11, 1, 1], [20, 16, 2, 1, 1], [20, 9, 9, 1, 1]];
    let q = -1, k = 0, last = null;
    for (let row = 2; row <= sheet.rowCount; row++) {
      const code = String(sheet.getCell(row, 1).value ?? '');
      if (code !== last) { q++; k = 0; last = code; }
      sheet.getCell(row, 6).value = counts[q][k++];
    }
    await go('compare');
    await page.locator('#surveySchoolInput').setInputFiles({ name: 'fictional-school-overview.xlsx', mimeType: xlsxType, buffer: Buffer.from(await book.xlsx.writeBuffer()) });
    await page.locator('#surveySchoolApplyBtn').waitFor({ state: 'visible' });
    await page.waitForFunction(() => !document.getElementById('surveySchoolApplyBtn').disabled);
    await page.locator('#surveySchoolApplyBtn').click();

    const overview = page.locator('#surveyOverview');
    await overview.waitFor({ state: 'visible' });
    const rows = () => page.locator('#surveyOverviewTable tbody tr').evaluateAll(trs => trs.map(tr => ({
      question: tr.querySelector('th strong').textContent, status: tr.dataset.status,
      answer: tr.cells[1].textContent, own: tr.cells[2].textContent, other: tr.cells[3].textContent, gap: tr.querySelector('.survey-gap-text').textContent,
    })));
    // Largest gap first: question 2 (A 80% vs 30%), question 3 (A 45% vs 30%), question 1 (A 35% vs 30%).
    assert.deepEqual(await rows(), [
      { question: '質問2', status: 'comparable', answer: '架空の選択肢A', own: '80.0%', other: '30.0%', gap: '+50.0 pt' },
      { question: '質問3', status: 'comparable', answer: '架空の選択肢A', own: '45.0%', other: '30.0%', gap: '+15.0 pt' },
      { question: '質問1', status: 'comparable', answer: '架空の選択肢A', own: '35.0%', other: '30.0%', gap: '+5.0 pt' },
    ]);
    assert.match(await page.locator('#surveyOverviewNote').textContent(), /差を出せた質問 3 \/ 3件/);

    // "まず見るところ" names the largest gaps as sentences and how far one respondent moves a share.
    const summary = page.locator('#surveyOverviewSummary');
    assert.equal(await summary.isVisible(), true);
    const top = await summary.locator('.survey-overview-top li strong').allTextContents();
    assert.equal(top.length, 3);
    assert.match(top[0], /^質問2　架空の質問2/);
    assert.match(await summary.locator('.survey-overview-top li span').first().textContent(), /「架空の選択肢A」が 自校 80\.0%、全国・公立 30\.0%（差 \+50\.0ポイント）/);
    assert.match(await summary.textContent(), /自校の回答者は20名です。1人の違いで割合は約5ポイント動く/);
    // Every question is numbered, so only the life-and-learning category can be chosen; three rows need no "show all".
    assert.deepEqual(await page.locator('#surveyOverviewFilter option').evaluateAll(os => os.map(o => [o.value, o.disabled])), [['all', false], ['life', false], ['subject', true]]);
    await page.locator('#surveyOverviewFilter').selectOption('life');
    assert.equal(await page.locator('#surveyOverviewTable tbody tr').count(), 3);
    await page.locator('#surveyOverviewFilter').selectOption('all');
    assert.equal(await page.locator('#surveyOverviewMore').isVisible(), false);
    await summary.locator('.survey-overview-top li').first().locator('button').click();
    assert.match(await page.locator('#surveyResultTitle').textContent(), /架空の質問2について/);

    await page.locator('#surveyOverviewSort').selectOption('code');
    assert.deepEqual((await rows()).map(row => row.question), ['質問1', '質問2', '質問3']);

    // A row opens the detailed view of that question and moves focus to its title.
    await page.locator('#surveyOverviewTable tbody tr').nth(1).locator('button').click();
    assert.match(await page.locator('#surveyResultTitle').textContent(), /架空の質問2について/);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'surveyResultTitle');
    assert.equal(await page.locator('#surveyQuestionList [aria-pressed="true"]').textContent().then(t => t.includes('架空の質問2')), true);

    // On paper every select is replaced by its full chosen text, so a long survey name is not cut off.
    const wave = page.locator('#surveyWaveSelect'), waveId = await wave.inputValue();
    const name = await wave.evaluate(el => (el.selectedOptions[0].textContent = '架空のとても長い調査名'.repeat(8)));
    await page.setViewportSize({ width: 700, height: 1000 });
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await page.emulateMedia({ media: 'print' });
    assert.deepEqual(await page.locator('#panel-survey select').evaluateAll(all => all.filter(el => el.checkVisibility()).map(el => el.id)), []);
    const printed = page.locator('#surveyWaveSelect + .print-value');
    assert.equal(await printed.isVisible(), true);
    assert.equal(await printed.textContent(), name);
    assert.equal(await printed.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth), true);
    assert.equal(await page.locator('#surveyOverviewSort + .print-value').textContent(), '質問番号順');
    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    assert.equal(await page.locator('.print-value').count(), 0);
    assert.deepEqual([await wave.isVisible(), await wave.inputValue()], [true, waveId]);

    // Switching back to national data only hides the overview again.
    await page.locator('#surveyWaveSelect').selectOption('');
    assert.equal(await overview.isVisible(), false);
    assert.deepEqual(errors, []);
    console.log('PASS survey difference overview: summary, filter, gap ranking, code order, open detail, hidden without a school wave');
  } finally { await context.close(); }
};
