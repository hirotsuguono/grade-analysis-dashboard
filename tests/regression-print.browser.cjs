'use strict';
// 印刷：開いているタブは読める形で出て、カルテは印刷が終わると残らない。カルテと一覧Excelの表示も確かめる。All data is fictional.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ExcelJS = require('../src/files/vendor/exceljs.min.js');
module.exports = async (parent, fixture) => {
  const context = await parent.context().browser().newContext({ viewport: { width: 1366, height: 680 }, reducedMotion: 'reduce', acceptDownloads: true });
  await context.addInitScript(() => {
    delete window.showOpenFilePicker;
    try { localStorage.setItem('grade-dashboard-auto-update-check', 'off'); } catch (_) {}
    window.print = () => { window.dispatchEvent(new Event('beforeprint')); window.printedSheet = document.getElementById('printArea').textContent; window.dispatchEvent(new Event('afterprint')); };
  });
  await context.setOffline(true);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  // 架空の3教科×3回。登録順は実施順とわざと変え、最後の回だけ分野を12に分ける
  const domains = Array.from({ length: 12 }, (_, i) => ({ key: `d${i}`, label: `架空の分野${i + 1}`, max: 10 }));
  const value = JSON.parse(JSON.stringify(fixture));
  value.settings.analysisMode = 'detailed';
  const grade = value.students[0].className[0];
  const tests = [['学年末テスト', '2027-02-20'], ['前期中間テスト', '2026-06-10'], ['後期中間テスト', '2026-11-10']].flatMap(([name, date], n) => ['国語', '数学', '英語'].map((subject, k) =>
    ({ id: `p${n}${k}`, name, subject, date, grade, type: 'regular', maxScore: 120, domains })));
  value.metrics = value.metrics.slice(0, 1);
  value.tests = tests;
  value.scores = value.students.flatMap((s, i) => tests.map((t, k) => i === 1 ? { studentId: s.id, testId: t.id, absent: true, total: null }
    : { studentId: s.id, testId: t.id, total: 60 + (i + k) % 12, domains: Object.fromEntries(domains.map((d, j) => [d.key, j < (i + k) % 12 ? 6 : 5])) }));
  const visible = selector => page.locator(selector).first().isVisible();
  const startPrint = async () => { await page.evaluate(() => window.dispatchEvent(new Event('beforeprint'))); await page.emulateMedia({ media: 'print' }); };
  const endPrint = async () => { await page.emulateMedia({ media: 'screen' }); await page.evaluate(() => window.dispatchEvent(new Event('afterprint'))); };
  try {
    await page.goto(parent.url());
    await page.evaluate(v => applyJsonText(JSON.stringify(v), 'fictional-print.json', null), value);
    assert.equal(await page.evaluate(() => data.tests.length), 9);

    // 1366×680でも「データを追加」まで見える
    const side = await page.evaluate(() => { const el = document.querySelector('.app-side'); return [el.scrollHeight, el.clientHeight]; });
    assert.ok(side[0] <= side[1], `左の列が収まる（${side}）`);

    // 個人推移で1名を選び、カルテを印刷する
    await page.locator('[data-tab="trend"]').click();
    const student = await page.evaluate(() => { const s = activeStudents()[0]; ui.trendSubject = '数学'; ui.trendKind = 'all'; ui.trendSelected = new Set([s.id]); renderAll(); return s.name; });
    await page.locator('#printKarteBtn').click();
    const label = await page.locator('[data-karte="domain"]').evaluate(el => { const box = el.getBoundingClientRect(), css = getComputedStyle(el.parentElement); return [css.flexDirection, css.marginBottom, box.height < 30]; });
    assert.deepEqual(label, ['row', '0px', true]);
    const button = await page.locator('#kartePrintBtn').boundingBox(), dialog = await page.locator('#karteDialog').boundingBox();
    assert.ok(button.y + button.height <= dialog.y + dialog.height, '印刷ボタンは、送らなくても見える');
    assert.deepEqual(await page.locator('#kartePreview td.k-name').allTextContents(), ['前期中間テスト（数学）', '後期中間テスト（数学）', '学年末テスト（数学）']);
    // 凡例はページ送りにせず、増えた行のぶん画像を高くする
    const heights = await page.locator('#kartePreview img').evaluateAll(all => Promise.all(all.map(img => img.decode().then(() => img.naturalHeight))));
    assert.ok(heights[1] > heights[0], `分野の凡例をすべて出す（${heights}）`);
    await page.locator('#kartePrintBtn').click();
    await page.waitForFunction(() => window.printedSheet);
    assert.ok((await page.evaluate(() => window.printedSheet)).includes(student));
    assert.equal(await page.locator('#printArea').innerHTML(), '', '印刷が終わったカルテは残さない');

    // 続けて画面を印刷すると、開いているタブが出る（前のカルテや操作の部品は出ない）
    const live = await page.evaluate(() => JSON.stringify(echarts.getInstanceByDom(document.getElementById('trendDomainChart')).getOption().legend));
    await startPrint();
    for (const selector of ['#printArea', '.app-side', '.header-right', '.trend-side', '.skip-link', '#trendDomainChart', '#printKarteBtn']) assert.equal(await visible(selector), false, `${selector} は印刷しない`);
    assert.equal(await visible('#trendDomainTitle'), true);
    assert.equal(await page.locator('#trendDomainCard .print-chart').evaluate(el => el.clientWidth > 300 && el.width === 1320), true);
    assert.match(await page.locator('.app-content').evaluate(el => getComputedStyle(el, '::before').content), /個人推移/);
    await endPrint();
    assert.equal(await page.locator('.print-only').count(), 0);
    assert.equal(await page.evaluate(() => JSON.stringify(echarts.getInstanceByDom(document.getElementById('trendDomainChart')).getOption().legend)), live, '画面のグラフは変えない');
    for (const [tab, selector] of [['overview', '#kpiGrid'], ['input', '#scoreTableWrap table'], ['metrics', '#corrBanner'], ['rti', '.rti-card'], ['analysis', '#panel-analysis .print-chart'], ['list', '.list-table'], ['meeting', '#panel-meeting']]) {
      await page.locator(`[data-tab="${tab}"]`).click();
      if (tab === 'metrics') assert.equal(await visible('#corrStudent'), true);
      await startPrint();
      assert.equal(await visible('#corrStudent'), false, '生徒を選ぶための欄は印刷しない');
      assert.equal(await page.locator('.app-content select').evaluateAll(all => all.some(el => el.checkVisibility())), false, `${tab} の選択欄は文字で出す`);
      assert.equal(await visible(selector), true, `${tab} を印刷できる`);
      assert.equal(await page.locator('.rti-cards, .app-content .table-wrap').evaluateAll(all => all.every(el => !el.clientHeight || el.scrollHeight <= el.clientHeight + 2)), true, `${tab} の一覧を途中で切らない`);
      await endPrint();
    }
    // 概要の数値は、A4の幅でもカードの中に収まる（最高点が3桁でも、最低点が隣に隠れない）
    await page.locator('[data-tab="overview"]').click();
    await page.evaluate(() => { const list = data.scores.filter(r => r.testId === ui.ovTest && !r.absent); list[0].total = 120; list[1].total = 14; rebuildIndex(); renderAll(); });
    const screenSize = page.viewportSize();
    await page.setViewportSize({ width: 688, height: 900 }); // A4縦の余白を除いた幅
    await startPrint();
    const kpis = await page.locator('#kpiGrid .kpi').evaluateAll(all => all.map(el => { const range = document.createRange(); range.selectNodeContents(el);
      return { text: el.querySelector('.kpi-value').textContent, spare: el.getBoundingClientRect().right - range.getBoundingClientRect().right }; }));
    assert.ok(kpis.some(k => k.text === '120/14'));
    assert.ok(kpis.every(k => k.spare >= 0), `概要の数値がカードからはみ出さない（${JSON.stringify(kpis)}）`);
    await endPrint();
    await page.setViewportSize(screenSize);
    // 紙に入りきらない表では、右側が出ていないことを知らせる
    await page.locator('[data-tab="list"]').click();
    await startPrint();
    assert.match(await page.locator('.print-note').textContent(), /右側の列は印刷されていません/);
    await endPrint();
    await page.evaluate(() => { ui.listSubject = '数学'; renderAll(); });
    await startPrint();
    assert.equal(await page.locator('.print-note').count(), 0);
    await endPrint();

    // 全教科合計では分野別のグラフがないので、項目も出さない
    await page.locator('[data-tab="trend"]').click();
    await page.evaluate(() => { ui.trendSubject = SUM_KEY; renderAll(); });
    await page.locator('#printKarteBtn').click();
    assert.equal(await page.locator('[data-karte="domain"]').isVisible(), false);
    for (const key of ['basic', 'history', 'records', 'trend', 'memo']) await page.locator(`[data-karte="${key}"]`).uncheck();
    assert.equal(await page.locator('#kartePrintBtn').isDisabled(), true);
    await page.locator('#karteCloseBtn').click();

    // 得点率で出したときは、画面もExcelも見出しを得点率にする
    await page.locator('[data-tab="list"]').click();
    for (const [mode, shown, headers] of [
      ['rate', '合計得点率', ['No.', '氏名', 'クラス', '学年末テスト(国語) 得点率(%)', '合計 得点率(%)', '平均得点率(%)']],
      ['score', '合計/360', ['No.', '氏名', 'クラス', '学年末テスト(国語)', '合計(360点満点)', '平均']],
    ]) {
      await page.evaluate(m => { ui.listSubject = 'all'; ui.listGrade = 'all'; ui.listClass = 'all'; ui.listMode = m; ui.listTerm = termKeyOf(data.tests[0]); renderAll(); }, mode);
      assert.equal((await page.locator('.list-table th[data-key="termTotal"]').textContent()).trim(), shown);
      const download = page.waitForEvent('download');
      await page.locator('#listExportBtn').click();
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(fs.readFileSync(await (await download).path()));
      const sheet = book.getWorksheet('データ一覧'), row = sheet.getRow(1).values.slice(1);
      for (const text of headers) assert.ok(row.includes(text), `${text}: ${row}`);
      assert.deepEqual([sheet.pageSetup.printTitlesRow, sheet.pageSetup.printTitlesColumn], ['1:1', 'A:B']);
      const cells = []; sheet.getColumn(4).eachCell((cell, r) => { if (r > 1) cells.push([cell.value, cell.alignment?.horizontal]); });
      assert.ok(cells.some(([v]) => v === '欠') && cells.every(([, align]) => align === 'center'), '「欠」も点数も中央にそろえる');
    }
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
};
