'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

module.exports = async function checkStartupRecovery(page) {
  const app = path.resolve(process.env.DASHBOARD_ROOT || path.join(__dirname, '..', 'src'));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'grade-startup-recovery-'));
  const contexts = [];
  const open = async (folder, options = {}, errors = []) => {
    // Missing assets are intentional here. Keep their errors out of the healthy-app context.
    const context = await page.context().browser().newContext({ offline: true, ...options });
    contexts.push(context);
    const target = await context.newPage();
    target.on('pageerror', error => errors.push(error.message));
    await target.goto(pathToFileURL(path.join(folder, 'Index.html')).href);
    return target;
  };
  // The guide waits 3 seconds, so a healthy start closes it before anyone sees it.
  const helpAppears = target => target.locator('#startupHelp').waitFor({ state: 'visible', timeout: 8000 });
  // Being unseen during the wait is not enough: the app must have closed it.
  const helpClosed = async target => assert.equal(await target.locator('#startupHelp').evaluate(el => el.hidden), true);
  try {
    const original = path.join(root, 'unpacked-app');
    const moved = path.join(root, 'moved-app');
    fs.cpSync(app, original, { recursive: true });
    fs.renameSync(original, moved);
    const healthy = await open(moved);
    await helpClosed(healthy);
    await healthy.locator('#demoBtn').click();
    assert.equal(await healthy.evaluate(() => data.students.length), 60);
    for (const name of ['input', 'trend', 'metrics', 'rti', 'list', 'overview']) {
      await healthy.locator(`[data-tab="${name}"]`).click();
      assert.ok(await healthy.locator('#panel-' + name).isVisible());
    }
    // The sample opens in the basic (合計点だけ) mode, so the 分野・問題分析 tab is hidden.
    assert.ok(await healthy.locator('[data-tab="analysis"]').isHidden());
    await healthy.locator('[data-tab="overview"]').focus();
    await healthy.keyboard.press('ArrowRight');
    assert.equal(await healthy.locator('[data-tab="input"]').getAttribute('aria-selected'), 'true');
    assert.ok(await healthy.locator('.chart-data').count() > 0);

    const statistics = path.join(moved, 'files', 'paired-comparison.js');
    const savedStatistics = fs.readFileSync(statistics);
    fs.unlinkSync(statistics);
    const missingStatistics = await open(moved);
    await helpAppears(missingStatistics);
    fs.writeFileSync(statistics, savedStatistics);

    const detached = path.join(root, 'index-only');
    fs.mkdirSync(detached);
    fs.copyFileSync(path.join(moved, 'Index.html'), path.join(detached, 'Index.html'));
    const standalone = await open(detached);
    // Not shown and taking no space at first, then shown after the wait, also when motion is reduced
    // and style.css (which turns animations off in that case) is loaded.
    const waits = async target => {
      const at = () => target.evaluate(() => {
        const el = document.getElementById('startupHelp');
        return { time: document.timeline.currentTime, height: el.getBoundingClientRect().height, visible: getComputedStyle(el).visibility === 'visible' };
      });
      const early = await at();
      assert.ok(early.time < 2900, 'checked before the wait ends');
      assert.deepEqual([early.height, early.visible], [0, false]);
      await helpAppears(target);
      const shown = await at();
      assert.ok(shown.time >= 2900 && shown.height > 100, JSON.stringify(shown));
    };
    await waits(standalone);
    const instructions = await standalone.locator('#startupHelp').textContent();
    assert.match(instructions, /Index\.html だけでは動きません/);
    assert.match(instructions, /すべて展開/);
    assert.match(instructions, /files フォルダと同じ場所/);
    assert.match(instructions, /フォルダを中身ごと/);
    assert.match(instructions, /成績の保存データ.*別のファイル/);

    const stylesheet = path.join(moved, 'files', 'style.css');
    const savedStyle = fs.readFileSync(stylesheet);
    fs.unlinkSync(stylesheet);
    const missingStyle = await open(moved);
    await helpAppears(missingStyle);
    fs.writeFileSync(stylesheet, savedStyle);

    const accessibility = path.join(moved, 'files', 'accessibility.js');
    const savedAccessibility = fs.readFileSync(accessibility, 'utf8');
    fs.unlinkSync(accessibility);
    const missingAccessibility = await open(moved);
    await helpAppears(missingAccessibility);
    assert.equal(await missingAccessibility.evaluate(() => document.documentElement.dataset.dashboardInitialized), 'true');

    const errors = [];
    assert.ok(savedAccessibility.includes('function enhance() {'));
    fs.writeFileSync(accessibility, savedAccessibility.replace('function enhance() {',
      "function enhance() {\n  throw new Error('Fictional accessibility initialization failure');"));
    const failedAccessibility = await open(moved, {}, errors);
    await helpAppears(failedAccessibility);
    assert.ok(errors.includes('Fictional accessibility initialization failure'));
    assert.equal(await failedAccessibility.evaluate(() => typeof window.updateChartData), 'function');

    fs.writeFileSync(accessibility, savedAccessibility);
    const restoredAccessibility = await open(moved);
    await helpClosed(restoredAccessibility);

    fs.unlinkSync(path.join(moved, 'files', 'script.js'));
    const missingScript = await open(moved, { reducedMotion: 'reduce' });
    await waits(missingScript);

    const noScript = await open(detached, { javaScriptEnabled: false });
    await helpAppears(noScript);
    assert.match(await noScript.locator('#startupHelp noscript').textContent(), /JavaScriptを有効/);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    fs.rmSync(root, { recursive: true, force: true });
  }
};
