'use strict';
// 画面の構成：保存と画面の切り替えはスクロールしても残り、概要のグラフは最初の画面に入り、メモのボタンは内容に重ならない。All data is fictional.
const assert = require('node:assert/strict');
const { recordAppMessages, expectAppMessage } = require('./app-messages.cjs');
module.exports = async (parent, fixture) => {
  const context = await parent.context().browser().newContext({ viewport: { width: 1366, height: 680 }, reducedMotion: 'reduce' });
  await context.addInitScript(() => {
    delete window.showOpenFilePicker;
    try { localStorage.setItem('grade-dashboard-auto-update-check', 'off'); } catch (_) {}
  });
  await context.addInitScript(recordAppMessages);
  await context.setOffline(true);
  const page = await context.newPage();
  const box = selector => page.locator(selector).boundingBox();
  const active = () => page.evaluate(() => document.activeElement.dataset.tab || document.activeElement.id);
  try {
    await page.goto(parent.url());
    assert.equal(await page.locator('#meetingMemoBtn').isVisible(), false, 'データを開くまでメモは出さない');
    await page.evaluate(v => applyJsonText(JSON.stringify(v), 'fictional-layout.json', null), fixture);
    for (const width of [1280, 1366, 1920]) {
      await page.setViewportSize({ width, height: 680 });
      const save = await box('#saveBtn'), hist = await box('#histChart');
      assert.ok(save.x + save.width > width - 40 && save.y < 20, `${width}px: 保存は右上`);
      assert.ok(hist.y < 480, `${width}px: グラフは最初の画面に入る（${hist.y}）`);
    }
    await page.setViewportSize({ width: 1366, height: 680 });
    // 数値 → グラフ → 比較・記録の順
    const order = await page.evaluate(() => ['kpiGrid', 'histChart', 'ovComparison', 'teachingNotesCard'].map(id => document.getElementById(id))
      .every((el, i, all) => !i || all[i - 1].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING));
    assert.equal(order, true);

    for (const admin of [false, true]) {
      if (admin) { await page.locator('#roleBtn').click(); await page.locator('#adminSubmit').click(); await page.waitForFunction(() => isAdmin); }
      await page.locator('[data-tab="metrics"]').click();
      await page.evaluate(() => window.scrollTo(0, 400));
      assert.ok(await page.evaluate(() => scrollY) > 0);
      const header = await box('.app-header'), tab = await box('.tab-btn.is-active'), side = await box('.app-side');
      assert.ok(Math.abs(header.y) < 1, '上部はスクロールしても残る');
      assert.ok(side.y >= header.height && tab.y >= header.height, '画面の切り替えは上部に隠れない');
      // メモのボタンは上部にあり、表やグラフに重ならない
      const memo = await box('#meetingMemoBtn');
      assert.ok(memo.y + memo.height <= header.height);
    }
    await page.locator('#adminExitBtn').click();

    // 相関分析：「関係を見る」と「指標を入力」は1つずつ出し、クラスは共通。結果が先、入力は別の画面
    await page.locator('[data-tab="metrics"]').click();
    const view = async () => [await page.locator('#metViewAnalysis').isVisible(), await page.locator('#metViewInput').isVisible(),
      await page.locator('#metViewAnalysisBtn').getAttribute('aria-pressed'), await page.locator('#metViewInputBtn').getAttribute('aria-pressed')];
    assert.deepEqual(await view(), [true, false, 'true', 'false']);
    assert.ok((await box('#corrBanner')).y < (await box('#corrChart')).y && (await box('#corrChart')).y < 560, '相関の結論と散布図は最初の画面に入る');
    const klass = await page.locator('#metClass option').nth(1).getAttribute('value');
    await page.locator('#metViewInputBtn').click();
    assert.deepEqual(await view(), [false, true, 'false', 'true']);
    assert.equal(await page.locator('#classFilterNote').isVisible(), false);
    await page.locator('#metInputClass').selectOption(klass);
    await page.locator('#metricSel').selectOption(fixture.metrics.find(m => m.type === 'scale').id);
    const cell = page.locator('.metric-input').first(), before = await cell.inputValue();
    // 直していない赤い欄は、画面を切り替えても残り、保存を止めたときにその欄へ戻る
    await cell.fill('9');
    await page.locator('#metViewAnalysisBtn').click();
    assert.equal(await page.locator('#metClass').inputValue(), klass);
    await page.waitForFunction(() => Math.abs(document.querySelector('#corrChart canvas').offsetWidth - document.getElementById('corrChart').clientWidth) < 2);
    await expectAppMessage(page, () => page.locator('#saveBtn').click(), /範囲外の値が 1か所/);
    await page.waitForFunction(() => document.activeElement?.classList.contains('metric-input'));
    assert.equal(await page.locator('#metViewInput').isVisible(), true);
    assert.equal(await cell.inputValue(), '9');
    await cell.fill(before);
    // クラスは全タブ共通：どこで選んでも引き継ぎ、1クラスだけの表示だと分かり、1回で戻せる
    const tabs = { overview: 'ovClass', input: 'inClass', trend: 'trendClass', rti: 'rtiClass', list: 'listClass' };
    const open = tab => page.locator(`[data-tab="${tab}"]`).click();
    for (const [tab, id] of Object.entries(tabs)) {
      await open(tab);
      assert.equal(await page.locator('#' + id).inputValue(), klass, `${tab} にクラスを引き継ぐ`);
      assert.equal(await page.locator('#' + id).evaluate(el => el.classList.contains('is-filtered')), true);
      assert.equal(await page.locator('#classFilterNote p').textContent(), klass + 'だけを表示中');
    }
    assert.equal(await page.locator('#listTableWrap tbody tr').count(), fixture.students.filter(s => s.className === klass).length);
    for (const tab of ['survey', 'meeting']) { await open(tab); assert.equal(await page.locator('#classFilterNote').isVisible(), false, 'クラスを使わないタブでは出さない'); }
    // 表に入りきらない貼り付けは、表示中のクラスと一緒に知らせる（ちょうどの行数では出さない）
    await open('input');
    const inClass = fixture.students.filter(s => s.className === klass).length;
    const pasteRows = n => page.evaluate(n => { const dt = new DataTransfer(); dt.setData('text', Array(n).fill('1').join('\n') + '\n');
      document.querySelector('#scoreTableWrap .cell-input').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, n);
    const shown = () => page.evaluate(() => window.__appMessages.length), was = await shown();
    await pasteRows(inClass); assert.equal(await shown(), was);
    await expectAppMessage(page, () => pasteRows(inClass + 3), new RegExp(`3行は、表の行が足りない.*今は${klass}だけを表示`));
    await open('trend');
    await page.locator('#classFilterClear').click();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'trendClass');
    assert.equal(await page.locator('#classFilterNote').isVisible(), false);
    assert.deepEqual(await page.evaluate(() => Object.values(CLASS_FILTERS).map(k => ui[k]).filter(v => v !== 'all')), []);
    // 卒業生を出す間だけ個人推移は全クラス。戻すとほかのタブと同じクラスになる
    await page.locator('#trendClass').selectOption(klass);
    await page.locator('#trendIncludeGraduated').check(); assert.equal(await page.locator('#trendClass').inputValue(), 'all');
    assert.equal(await page.evaluate(() => ui.ovClass), klass);
    await page.locator('#trendIncludeGraduated').uncheck(); assert.equal(await page.locator('#trendClass').inputValue(), klass);
    // データ一覧の学年と合わないクラスを、ほかのタブで選んだとき／学年を変えたとき
    await page.evaluate(klass => { data.students.push({ id: 'other-grade', name: '架空別学年', className: '9年Z組', number: 1 }); renderAll(); }, klass);
    await open('list'); await page.locator('#listGrade').selectOption('9');
    assert.equal(await page.evaluate(() => ui.ovClass), 'all', '学年に合わないクラスは全タブで外す');
    await open('overview'); await page.locator('#ovClass').selectOption(klass);
    await open('list'); assert.deepEqual([await page.locator('#listGrade').inputValue(), await page.locator('#listClass').inputValue()], ['all', klass]);
    // 名簿からなくなったクラスは選んだままにしない
    await page.locator('#listClass').selectOption('9年Z組');
    await page.evaluate(() => { data.students = data.students.filter(s => s.id !== 'other-grade'); renderAll(); });
    assert.equal(await page.locator('#listClass').inputValue(), 'all');
    await open('metrics');
    // 比べるものが足りないデータでは、空のグラフではなく次の操作を示す
    await page.evaluate(v => applyJsonText(JSON.stringify({ ...v, tests: v.tests.slice(0, 1), metrics: [], scores: v.scores.filter(s => s.testId === v.tests[0].id) }), 'fictional-few.json', null), fixture);
    assert.deepEqual([await page.locator('#corrEmpty').isVisible(), await page.locator('#corrBody').isVisible()], [true, false]);
    await page.locator('#corrEmptyInputBtn').click();
    assert.equal(await page.locator('#addMetricBtn').isVisible(), true);
    await page.evaluate(v => applyJsonText(JSON.stringify(v), 'fictional-layout.json', null), fixture);
    assert.deepEqual(await view(), [true, false, 'true', 'false'], 'データを開き直すと「関係を見る」に戻る');

    // 説明文を短くしても、判断に関わる注意は画面に残す
    await page.locator('[data-tab="rti"]').click();
    assert.match(await page.locator('.rti-explain').textContent(), /最終判断は先生/);
    assert.deepEqual(await page.locator('.rti-tier-role').allTextContents(), ['集中的な支援', '補足的な支援', '通常指導']);
    await page.locator('[data-tab="overview"]').click();
    await page.locator('#teachingNotesCard > summary').click();
    assert.match(await page.locator('#teachingForm .teaching-save-note').textContent(), /ファイルに残りません.*「保存」/s);
    await page.locator('#teachingNotesCard > summary').click();
    await page.locator('[data-tab="meeting"]').click();
    assert.match(await page.locator('#meetingRecordForm .teaching-save-note').textContent(), /ファイルに残りません.*「保存」/s);
    await page.locator('[data-tab="overview"]').click();

    // メモのボタンは出したままで、もう一度押すとしまえる
    await page.locator('#meetingMemoBtn').click();
    assert.equal(await page.locator('#meetingMemoPanel').isVisible(), true);
    assert.equal(await page.locator('#meetingMemoBtn').getAttribute('aria-expanded'), 'true');
    await page.locator('#meetingMemoBtn').click();
    assert.equal(await page.locator('#meetingMemoPanel').isVisible(), false);

    // 縦に並ぶタブは上下キーでも移れる
    await page.locator('[data-tab="overview"]').click();
    await page.keyboard.press('ArrowDown'); assert.equal(await active(), 'input');
    await page.keyboard.press('ArrowUp'); assert.equal(await active(), 'overview');

    // ファイルのメニュー：Escと外側のクリックで閉じる
    const menu = page.locator('#fileMenu'), isOpen = () => menu.evaluate(el => el.open);
    await menu.locator('summary').click(); assert.equal(await isOpen(), true);
    assert.equal(await page.locator('#backupBtn').isEnabled(), true);
    await page.keyboard.press('Escape'); assert.equal(await isOpen(), false);
    await menu.locator('summary').click(); await page.locator('#kpiGrid').click({ position: { x: 5, y: 5 } }); assert.equal(await isOpen(), false);

    // 狭い画面では上に並び、固定しない。横にはみ出さない
    await page.setViewportSize({ width: 390, height: 800 });
    assert.equal(await page.locator('.app-header').evaluate(el => getComputedStyle(el).position), 'static');
    await menu.locator('summary').click();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    const list = await box('.file-menu-list'); assert.ok(list.x >= 0 && list.x + list.width <= 390);
    console.log('PASS layout: save and tabs stay in view, charts on the first screen, memo button never covers content');
  } finally { await context.close(); }
};
