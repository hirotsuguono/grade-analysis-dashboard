'use strict';
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');

// While a modal dialog is open the page behind it must not scroll; a long dialog scrolls inside itself,
// and the non-modal notice never locks the page. Headless Chromium hides scrollbars by default, which would hide
// a sideways shift when the scrollbar disappears, so this test runs in its own browser with real scrollbars.
module.exports = async (parent, fixture) => {
  const browser = await chromium.launch({ headless: true, ignoreDefaultArgs: ['--hide-scrollbars'],
    ...(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : {}) });
  const context = await browser.newContext({ viewport: { width: 1280, height: 600 }, reducedMotion: 'reduce' });
  await context.addInitScript(() => {
    delete window.showOpenFilePicker;
    try { localStorage.setItem('grade-dashboard-auto-update-check', 'off'); } catch (_) {}
  });
  await context.setOffline(true);
  const page = await context.newPage();
  try {
    await page.goto(parent.url());
    await page.evaluate(v => applyJsonText(JSON.stringify(v), 'fictional-scroll.json', null), fixture);
    const scrollY = () => page.evaluate(() => window.scrollY);
    // Page content position: changes when the page scrollbar disappears without its width being kept.
    const width = () => page.evaluate(() => {
      const h = document.querySelector('.app-header').getBoundingClientRect(), t = document.querySelector('.tab-nav').getBoundingClientRect();
      return `${h.width}/${t.left}`;
    });
    // Over the content: the side column scrolls by itself when the window is too short for it.
    const wheel = async () => { await page.mouse.move(700, 560); await page.mouse.wheel(0, 600); await page.waitForTimeout(150); };
    await page.evaluate(() => window.scrollTo(0, 300));
    const start = await scrollY(), closedWidth = await width();
    assert.ok(start > 0, 'fixture page must be scrollable');
    assert.ok(await page.evaluate(() => innerWidth - document.documentElement.clientWidth) > 0, 'the page scrollbar must take up width in this test');

    // App message dialog.
    await page.evaluate(() => { GD_NOTIFY.message('架空のスクロール確認です。'); });
    await page.locator('#appMessageDialog').waitFor({ state: 'visible' });
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY), 'hidden');
    await wheel();
    assert.equal(await scrollY(), start, 'background scrolled under the message dialog');
    assert.equal(await width(), closedWidth, 'layout shifted when the scrollbar was hidden');
    await page.locator('#appMessageClose').click();
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY), 'visible');
    assert.equal(await scrollY(), start, 'closing the dialog must keep the reading position');
    await wheel();
    assert.ok(await scrollY() > start, 'page must scroll again after closing');

    // A form dialog (admin mode) locks the page in the same way.
    await page.evaluate(() => window.scrollTo(0, 300));
    await page.evaluate(() => document.getElementById('roleBtn').click());
    await page.locator('#adminDialog').waitFor({ state: 'visible' });
    assert.equal(await width(), closedWidth, 'layout shifted under the admin dialog');
    await wheel();
    assert.equal(await scrollY(), 300, 'background scrolled under the admin dialog');
    await page.locator('#adminCancel').click();

    // A dialog taller than the window scrolls inside itself while the page stays put.
    // Do not return the promise: it resolves only when the dialog is closed.
    await page.evaluate(() => { GD_NOTIFY.message(Array.from({ length: 80 }, (_, i) => '架空の長いお知らせ ' + (i + 1)).join('\n')); });
    await page.locator('#appMessageDialog').waitFor({ state: 'visible' });
    const body = page.locator('#appMessageBody'); // the message text is the part that scrolls
    assert.ok(await body.evaluate(el => el.scrollHeight > el.clientHeight), 'long message must overflow');
    const box = await body.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(150);
    assert.ok(await body.evaluate(el => el.scrollTop) > 0, 'long message must scroll inside the dialog');
    assert.equal(await scrollY(), 300, 'background scrolled under the long dialog');
    await page.locator('#appMessageClose').click();

    // The non-modal notice does not lock the page.
    await page.evaluate(() => GD_NOTIFY.notify('架空の完了のお知らせです。', { title: '保存しました' }));
    await page.locator('#appNotice').waitFor({ state: 'visible' });
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY), 'visible');
    await wheel();
    assert.ok(await scrollY() > 300, 'page must scroll while only the notice is shown');
    console.log('PASS modal dialogs lock background scroll; long dialogs scroll inside; notices do not lock');
  } finally { await browser.close(); }
};
