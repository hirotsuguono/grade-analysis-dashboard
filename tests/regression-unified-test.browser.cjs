'use strict';
// The one test workbook is issued from both buttons, filled in a real XLSX file (several sheets) and imported in one step.
// All values are fictional.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ExcelJS = require('../src/files/vendor/exceljs.min.js');
module.exports = async (page, original) => {
  async function workbookDownload(button) {
    if (button.startsWith('#prepare') && await page.locator('#prepareBody').isHidden()) await page.locator('#prepareToggleBtn').click();
    const event = page.waitForEvent('download');
    await page.locator(button).click();
    const download = await event, chunks = [];
    for await (const chunk of await download.createReadStream()) chunks.push(chunk);
    const bytes = Buffer.concat(chunks);
    fs.writeFileSync(path.join(process.env.QA_OUTPUT || path.join(__dirname, '..', 'test-results'), 'unified-test-' + download.suggestedFilename()), bytes);
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(bytes);
    return { wb, name: download.suggestedFilename() };
  }
  try {
    const before = await page.evaluate(() => ({ tests: data.tests.length, first: sortedStudents()[0].id, second: sortedStudents()[1].id }));
    assert.equal(await page.locator('#prepareBatchTestTemplateBtn').count(), 0);
    assert.equal(await page.locator('#newBatchTestTplBtn').count(), 0);
    const fromStart = await workbookDownload('#prepareTestTemplateBtn');
    assert.equal(fromStart.name, 'テスト取込テンプレート_詳しい分析用.xlsx');
    assert.equal(await page.locator('#panel-input').isVisible(), true);
    const { wb } = await workbookDownload('#newTestTplBtn');
    assert.deepEqual(wb.worksheets.map(s => s.name), ['使い方', ...Array.from({ length: 10 }, (_, i) => 'テスト' + (i + 1)), '記入例']);
    // テスト1・テスト2: two subjects of one 実力テスト. テスト4: the same subject on another date. テスト3: settings only.
    const sheets = [
      ['テスト1', { B5: '国語', E5: '架空のブラウザ確認', B6: new Date(Date.UTC(2026, 3, 15)), B7: 1, E6: '実力テスト' }, [[7, 3], [10, 0]]],
      ['テスト2', { B5: '数学', E5: '架空のブラウザ確認', B6: new Date(Date.UTC(2026, 3, 16)), B7: 1, E6: '実力テスト' }, [[5, ''], ['欠', '']]],
      ['テスト3', { B5: '英語', E5: '架空の未実施', B6: new Date(Date.UTC(2026, 3, 17)) }, []],
      ['テスト4', { B5: '国語', E5: '架空の単元テスト', B6: new Date(Date.UTC(2026, 4, 20)), E6: '単元テスト' }, [[10, 10]]],
    ];
    for (const [sheet, settings, scores] of sheets) {
      const ws = wb.getWorksheet(sheet);
      assert.equal(ws.getCell('A14').value, before.first);
      for (const [address, value] of Object.entries(settings)) ws.getCell(address).value = value;
      if (!scores.length) continue;
      [['架空分野', '知識・技能', 10, '大問1'], ['架空分野', '思考・判断・表現', 10, '大問2']].forEach(([domain, perspective, max, label], i) => {
        const col = 6 + i;
        ws.getCell(10, col).value = domain; ws.getCell(11, col).value = perspective; ws.getCell(12, col).value = max; ws.getCell(13, col).value = label;
      });
      scores.forEach((row, r) => row.forEach((value, i) => { ws.getCell(14 + r, 6 + i).value = value; }));
    }
    await page.locator('#testXlsxInput').setInputFiles({ name: 'fictional-unified-test.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(await wb.xlsx.writeBuffer()) });
    await page.waitForFunction(n => data.tests.length === n + 3, before.tests);
    const confirmText = await page.evaluate(() => window.__appConfirms.at(-1).text);
    assert.match(confirmText, /3件のテストを取り込みますか/);
    assert.match(confirmText, /・テスト1：国語「架空のブラウザ確認」 2026-04-15 ／ 実力テスト・1年時/);
    assert.match(confirmText, /テスト3：点数がないため取り込みません/);
    const actual = await page.evaluate(n => ({ tests: data.tests.slice(n).map(t => ({ name: t.name, subject: t.subject, date: t.date, gradeYear: t.gradeYear, kind: t.kind, maxScore: t.maxScore })),
      valid: validateDataset(data).length === 0, current: ui.inTest === data.tests[n].id }), before.tests);
    assert.deepEqual(actual.tests, [
      { name: '架空のブラウザ確認', subject: '国語', date: '2026-04-15', gradeYear: 1, kind: 'proficiency', maxScore: 20 },
      { name: '架空のブラウザ確認', subject: '数学', date: '2026-04-16', gradeYear: 1, kind: 'proficiency', maxScore: 20 },
      { name: '架空の単元テスト', subject: '国語', date: '2026-05-20', gradeYear: undefined, kind: 'unit', maxScore: 20 },
    ]);
    assert.ok(actual.valid);
    assert.ok(actual.current);
    const totals = await page.evaluate(([a, b, n]) => data.tests.slice(n).map(t => [getScore(a, t.id)?.total ?? null, getScore(b, t.id)?.absent === true]), [before.first, before.second, before.tests]);
    assert.deepEqual(totals, [[10, false], [null, true], [20, false]]);
    // 「今のテストを Excel出力」 writes the same workbook with the current test in 「テスト1」.
    const exported = await workbookDownload('#exportTemplateBtn');
    assert.match(exported.name, /_入力用\.xlsx$/);
    assert.deepEqual(exported.wb.worksheets.map(s => s.name).slice(0, 2), ['使い方', 'テスト1']);
    const current = await page.evaluate(() => testById(ui.inTest));
    assert.equal(exported.wb.getWorksheet('テスト1').getCell('B5').value, current.subject);
    assert.equal(exported.wb.getWorksheet('テスト1').getCell('E5').value, current.name);
  } finally {
    await page.evaluate(value => {
      document.querySelectorAll('dialog[open]').forEach(d => d.close());
      applyJsonText(JSON.stringify(value), 'fictional-unified-restored.json', null);
    }, original);
  }
};
