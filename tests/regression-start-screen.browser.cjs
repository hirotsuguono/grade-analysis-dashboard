'use strict';
// 最初の画面：初めての人には練習、自分のデータを使ったことがある人には「保存データを開く」を目立たせる。All data is fictional.
const assert = require('node:assert/strict');
const { recordAppMessages } = require('./app-messages.cjs');
module.exports = async (parent, source) => {
  const fixture = JSON.parse(JSON.stringify(source).replaceAll('demo-student-', 'fictional-own-')); // サンプルの生徒とは別の、自分のデータ
  const KEY = 'grade-dashboard-last-used', ENTRIES = ['openBtnEmpty', 'newBtnEmpty', 'tutorialSetupBtn', 'tutorialBtn', 'demoBtn', 'surveyStartBtn'];
  const browser = parent.context().browser(), errors = [];
  const fresh = async (init = () => {}) => {
    const context = await browser.newContext({ viewport: { width: 1366, height: 680 }, offline: true, acceptDownloads: true, reducedMotion: 'reduce' });
    await context.addInitScript(() => { delete window.showOpenFilePicker; try { localStorage.setItem('grade-dashboard-auto-update-check', 'off'); } catch (_) {} });
    await context.addInitScript(init); await context.addInitScript(recordAppMessages);
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
    await page.goto(parent.url());
    return page;
  };
  const stored = page => page.evaluate(key => localStorage.getItem(key), KEY);
  // 塗ったボタンは1つだけ。すべての入口が、1つずつ、送らなくても見える
  const check = async (page, main, view) => {
    assert.equal(await page.locator('#emptyState').getAttribute('data-start'), view);
    assert.deepEqual(await page.locator('#emptyState .btn-primary:visible').evaluateAll(list => list.map(b => b.id)), [main]);
    for (const id of ENTRIES) {
      assert.equal(await page.locator('#' + id).count(), 1, id);
      const box = await page.locator('#' + id).boundingBox();
      assert.ok(box && box.y + box.height <= 680, `${view}・${id} が見える`);
    }
    assert.equal(await page.evaluate(() => document.getElementById(emptyState.getAttribute('aria-labelledby')).checkVisibility()), true);
    // キーボードで進む順は、見た目の順（上の段から）と同じ
    const tops = await page.locator('#emptyState button:visible').evaluateAll(list => list.map(b => Math.round(b.getBoundingClientRect().top)));
    assert.deepEqual(tops, [...tops].sort((a, b) => a - b));
  };
  const open = async (page, data, name) => {
    await page.locator('#fileInput').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
    await page.locator('#appMain').waitFor();
  };
  const pages = [];
  try {
    // 初めて。サンプルを見ても、練習しても、同梱の体験用データを開いても「初めて」のまま
    const page = await fresh(); pages.push(page);
    await check(page, 'tutorialSetupBtn', 'first');
    const sample = await page.evaluate(() => window.GRADE_DASHBOARD_SAMPLE);
    await page.locator('#demoBtn').click(); await page.locator('#appMain').waitFor();
    await page.reload(); await page.locator('#tutorialBtn').click(); await page.locator('#tutorialPanel').waitFor(); await page.locator('#tutorialQuit').click();
    const download = async () => {
      await page.locator('#saveBtn').click();
      await Promise.all([page.waitForEvent('download'), page.locator('#saveDownloadBtn').click()]);
    };
    await download(); // 練習用のデータは、保存しても数えない
    await page.evaluate(() => { dirty = false; }); await page.reload();
    await open(page, sample, 'sample-data.json');
    assert.equal(await stored(page), null);
    await page.evaluate(() => { dirty = false; }); await page.reload(); await check(page, 'tutorialSetupBtn', 'first');
    // 読めないファイルでは変えない
    await page.locator('#fileInput').setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{') });
    await page.waitForFunction(() => !document.getElementById('fileInput').value); assert.equal(await stored(page), null);
    await page.reload();

    // 自分のデータを開くと、次からは「続きから始める」。保存した日時は、まだ分からない
    await open(page, fixture, 'fictional-own.json');
    assert.equal(await stored(page), 'opened');
    await page.evaluate(() => { dirty = false; }); await page.reload(); await check(page, 'openBtnEmpty', 'again');
    assert.deepEqual(await page.evaluate(() => [startSavedKnown.hidden, startSavedUnknown.hidden]), [true, false]);
    assert.match(await page.locator('#startSavedUnknown').innerText(), /ダウンロードで保存したファイルは/, '保存先を選んで保存した場合まで「ダウンロード」フォルダとは言わない');
    assert.deepEqual(await page.evaluate(() => [newBtnEmpty, tutorialSetupBtn].map(b => b.textContent)), ['名簿を登録して始める', '① 準備編']);

    // 保存すると日時が出る。残すのは日時だけで、もう一度開いても消えない
    await open(page, fixture, 'fictional-own.json'); await download();
    const saved = await stored(page);
    assert.match(saved, /^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
    await page.evaluate(() => { dirty = false; }); await page.reload(); await check(page, 'openBtnEmpty', 'again');
    assert.equal(await page.locator('#startSaved').textContent(), await page.evaluate(v => GD_START.savedText(v), saved));
    assert.match(await page.locator('#startSaved').textContent(), /^\d+月\d+日（[日月火水木金土]）\d+:\d\d$/);
    await open(page, fixture, 'fictional-own.json'); assert.equal(await stored(page), saved);
    assert.equal(await page.evaluate(() => GD_START.savedText(new Date(2020, 0, 5, 9, 3).toISOString())), '2020年1月5日（日）9:03', '前の年は、年も出す');
    await page.evaluate(() => { dirty = false; });

    // 2回目からの画面でも、移したボタンはどれも同じように動く
    await page.reload(); await page.locator('#newBtnEmpty').click(); await page.locator('#setupDialog').waitFor(); await page.locator('#setupCancelBtn').click();
    await page.locator('#tutorialSetupBtn').click(); await page.locator('#setupDialog > #tutorialPanel').waitFor();
    await page.reload(); await page.locator('#surveyStartBtn').click(); await page.locator('#appMain').waitFor();
    await page.evaluate(() => { dirty = false; }); await page.reload();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#openBtnEmpty').click()]); assert.ok(chooser);
    for (const width of [1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 800 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `幅${width}`);
    }

    // 保存の場所を選べるブラウザでも、上書き・別名保存のあとに日時が残る
    const native = await fresh(() => { window.showSaveFilePicker = async () => ({ name: 'fictional-own.json', getFile: async () => ({ text: async () => '' }), createWritable: async () => ({ write: async () => {}, close: async () => {} }) }); }); pages.push(native);
    await open(native, fixture, 'fictional-before.json');
    await native.locator('#saveBtn').click(); await native.locator('#saveAsBtn').click();
    await native.waitForFunction(() => !document.getElementById('saveDialog').open);
    assert.match(await stored(native), /^\d{4}-/);

    // 記録できないブラウザでは「初めて」の画面になり、そのまま使える。壊れた値は、日時なしで扱う
    const denied = await fresh(() => Object.defineProperty(window, 'localStorage', { get() { throw new Error('denied'); } })); pages.push(denied);
    await check(denied, 'tutorialSetupBtn', 'first'); await open(denied, fixture, 'fictional-own.json');
    const broken = await fresh(() => localStorage.setItem('grade-dashboard-last-used', '<b>架空</b>')); pages.push(broken);
    await check(broken, 'openBtnEmpty', 'again'); assert.equal(await broken.locator('#startSavedUnknown').isVisible(), true);
    assert.deepEqual(errors, []);
  } finally { for (const p of pages) await p.context().close(); }
};
