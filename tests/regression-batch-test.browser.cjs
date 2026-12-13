'use strict';
// The five-subject test workbook is issued from both buttons, filled in a real XLSX file and imported in one step.
// All values are fictional.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ExcelJS = require('../src/files/vendor/exceljs.min.js');
module.exports = async (page, original) => {
  async function workbookDownload(button) {
    const event = page.waitForEvent('download');
    await page.locator(button).click();
    const download = await event, chunks = [];
    for await (const chunk of await download.createReadStream()) chunks.push(chunk);
    const bytes = Buffer.concat(chunks);
    fs.writeFileSync(path.join(process.env.QA_OUTPUT || path.join(__dirname, '..', 'test-results'), 'batch-test-' + download.suggestedFilename()), bytes);
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(bytes);
    return { wb, name: download.suggestedFilename() };
  }
  try {
    const before = await page.evaluate(() => ({ tests: data.tests.length, scores: data.scores.length, first: sortedStudents()[0].id, second: sortedStudents()[1].id }));
    const fromStart = await workbookDownload('#prepareBatchTestTemplateBtn');
    assert.equal(fromStart.name, '新規テスト取込テンプレート_5教科.xlsx');
    assert.equal(await page.locator('#panel-input').isVisible(), true);
    const { wb } = await workbookDownload('#newBatchTestTplBtn');
    assert.deepEqual(wb.worksheets.map(s => s.name), ['① テスト設定', '国語', '数学', '英語', '理科', '社会', '記入例']);
    const settings = wb.getWorksheet('① テスト設定');
    for (const [key, value] of Object.entries({ B8: '架空の5教科ブラウザ確認', B10: new Date(Date.UTC(2026, 3, 15)), B12: 1, B14: '実力テスト' })) settings.getCell(key).value = value;
    settings.getCell('C21').value = new Date(Date.UTC(2026, 3, 16));
    for (const [sheet, scores] of [['国語', [[7, 3], [10, 0]]], ['数学', [[5, ''], ['欠', '']]]]) {
      const ws = wb.getWorksheet(sheet);
      assert.equal(ws.getCell('A11').value, before.first);
      [['架空分野', '知識・技能', 10, '大問1'], ['架空分野', '思考・判断・表現', 10, '大問2']].forEach(([domain, perspective, max, label], i) => {
        const col = 6 + i;
        ws.getCell(7, col).value = domain; ws.getCell(8, col).value = perspective; ws.getCell(9, col).value = max; ws.getCell(10, col).value = label;
      });
      scores.forEach((row, r) => row.forEach((value, i) => { ws.getCell(11 + r, 6 + i).value = value; }));
    }
    await page.locator('#testXlsxInput').setInputFiles({ name: 'fictional-batch-test.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(await wb.xlsx.writeBuffer()) });
    await page.waitForFunction(n => data.tests.length === n + 2, before.tests);
    const confirmText = await page.evaluate(() => window.__appConfirms.at(-1).text);
    assert.match(confirmText, /2教科のテストを取り込みますか/);
    assert.match(confirmText, /点数の入力がない教科：英語・理科・社会/);
    const actual = await page.evaluate(n => ({ tests: data.tests.slice(n).map(t => ({ name: t.name, subject: t.subject, date: t.date, gradeYear: t.gradeYear, kind: t.kind, maxScore: t.maxScore })),
      valid: validateDataset(data).length === 0, current: ui.inTest === data.tests[n].id }), before.tests);
    assert.deepEqual(actual.tests, [
      { name: '架空の5教科ブラウザ確認', subject: '国語', date: '2026-04-15', gradeYear: 1, kind: 'proficiency', maxScore: 20 },
      { name: '架空の5教科ブラウザ確認', subject: '数学', date: '2026-04-16', gradeYear: 1, kind: 'proficiency', maxScore: 20 },
    ]);
    assert.ok(actual.valid);
    assert.ok(actual.current);
    const totals = await page.evaluate(([a, b, n]) => data.tests.slice(n).map(t => [getScore(a, t.id)?.total ?? null, getScore(b, t.id)?.absent === true]), [before.first, before.second, before.tests]);
    assert.deepEqual(totals, [[10, false], [null, true]]);
  } finally {
    await page.evaluate(value => {
      document.querySelectorAll('dialog[open]').forEach(d => d.close());
      applyJsonText(JSON.stringify(value), 'fictional-batch-restored.json', null);
    }, original);
  }
};
