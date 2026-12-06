'use strict';
const assert = require('node:assert/strict');
const fixtures = require('./survey-fixtures.cjs');

// The official national survey files are bundled unchanged. Loading the bundle needs no download, gives the same
// result as uploading the same files, and the manual download-and-upload path stays available. The test swaps the
// page's bundle for fictional workbooks, so no real survey values are used as fixtures.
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
  const fictional = [402, 424, 427].map(kind => ({ fileName: `fictional-${kind}.xlsx`, buffer: Buffer.from(fixtures.officialBuffer(kind)) }));
  const files = fictional.map(f => ({ name: f.fileName, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: f.buffer }));
  try {
    await page.goto(parent.url());
    await page.evaluate(v => applyJsonText(JSON.stringify(v), 'fictional-bundled.json', null), fixture);
    await page.locator('[data-tab="survey"]').click();

    // Both ways in are offered, with the source and terms of the bundled files.
    // The recommended bundled path comes first; the manual path starts folded and opens on demand.
    assert.equal(await page.locator('#surveyBundled').isVisible(), true);
    assert.equal(await page.locator('#surveyOfficialManual').evaluate(el => el.open), false);
    assert.equal(await page.locator('#surveyOfficialOpenBtn').isVisible(), false);
    await page.locator('#surveyOfficialManual summary').click();
    assert.equal(await page.locator('#surveyOfficialOpenBtn').isVisible(), true);
    assert.equal(await page.locator('#surveyStepOfficial .survey-file-link').count(), 2);
    const source = page.locator('#surveyBundledSource');
    await source.locator('summary').click();
    const notice = await source.textContent();
    for (const text of ['国立教育政策研究所', '令和8年度 全国学力・学習状況調査 調査結果資料【全国版／中学校】', '文部科学省ウェブサイト利用規約', '内容を変えずに収録', '本アプリが加工して作成']) assert.ok(notice.includes(text), text);
    assert.equal(await source.locator('a[href="https://www.mext.go.jp/b_menu/1351168.htm"]').count(), 1);
    assert.equal(await source.locator('a[href="https://www.nier.go.jp/11_copyright/"]').count(), 1);

    // The shipped bundle is present; its contents are checked by checksum in the unit tests, not used here.
    assert.equal(await page.evaluate(() => window.GD_BUNDLED_SURVEYS[0].files.length), 3);
    await page.evaluate(entries => { window.GD_BUNDLED_SURVEYS = [{ ...window.GD_BUNDLED_SURVEYS[0], files: entries }]; },
      fictional.map(f => ({ fileName: f.fileName, base64: [f.buffer.toString('base64')] })));
    await page.locator('#surveyBundledBtn').click();
    await page.locator('#surveyOfficialApplyBtn').waitFor({ state: 'visible', timeout: 120000 });
    await page.waitForFunction(() => !document.getElementById('surveyOfficialApplyBtn').disabled);
    assert.match(await page.locator('#surveyOfficialPreview').textContent(), /読み取った資料（3件）/);
    await page.locator('#surveyOfficialApplyBtn').click();
    await page.waitForFunction(() => data.surveys?.sources.length === 3);
    const loaded = await page.evaluate(() => ({ sources: data.surveys.sources.map(s => s.fileName), references: data.surveys.references.length, fingerprints: data.surveys.sources.map(s => JSON.stringify(s.fingerprint)) }));
    assert.deepEqual(loaded.sources, ['fictional-402.xlsx', 'fictional-424.xlsx', 'fictional-427.xlsx']);

    // Uploading the same official files by hand recognises them as the same sources and adds nothing.
    await page.locator('.survey-workflow [data-survey-go="official"]').click();
    await page.locator('#surveyOfficialInput').setInputFiles(files);
    await page.locator('#surveyOfficialApplyBtn').waitFor({ state: 'visible', timeout: 120000 });
    await page.waitForFunction(() => !document.getElementById('surveyOfficialApplyBtn').disabled);
    await page.locator('#surveyOfficialApplyBtn').click();
    const after = await page.evaluate(() => ({ sources: data.surveys.sources.length, references: data.surveys.references.length, fingerprints: data.surveys.sources.map(s => JSON.stringify(s.fingerprint)) }));
    assert.deepEqual(after, { sources: 3, references: loaded.references, fingerprints: loaded.fingerprints });
    assert.deepEqual(errors, []);
    console.log('PASS bundled national survey: source and terms shown, loads offline, same result as manual upload');
  } finally { await context.close(); }
};
