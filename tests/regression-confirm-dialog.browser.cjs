'use strict';
const assert = require('node:assert/strict');

// Expected yes/no questions use the app's own confirmation dialog instead of confirm().
// Deleting shows a red "削除する" button with focus on cancel; cancel and Escape keep the data;
// a question answered after another JSON was opened does nothing; without notify.js confirm() is used.
module.exports = async (parent, fixture) => {
  // A separate context without the suite's auto-answer recorder, so the dialog is operated like a user would.
  const context = await parent.context().browser().newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  await context.addInitScript(() => {
    delete window.showOpenFilePicker;
    try { localStorage.setItem('grade-dashboard-auto-update-check', 'off'); } catch (_) {}
  });
  await context.setOffline(true);
  const page = await context.newPage();
  const native = [], errors = [];
  let acceptNative = true;
  page.on('dialog', async d => { native.push({ type: d.type(), text: d.message() }); if (acceptNative) await d.accept(); else await d.dismiss(); });
  page.on('pageerror', e => errors.push(e.message));
  try {
    await page.goto(parent.url());
    const load = () => page.evaluate(v => applyJsonText(JSON.stringify(v), 'fictional-confirm.json', null), fixture);
    await load();
    await page.locator('#roleBtn').click();
    await page.locator('#adminSubmit').click();
    await page.waitForFunction(() => isAdmin);
    await page.locator('[data-tab="input"]').click();
    const testCount = () => page.evaluate(() => data.tests.length);
    const dialog = page.locator('#appConfirmDialog');
    const count = await testCount();
    const targetName = await page.evaluate(() => testById(ui.inTest).name);

    // The question uses the app dialog, styled as a deletion, with focus on cancel.
    await page.locator('#deleteTestBtn').click();
    await dialog.waitFor({ state: 'visible' });
    assert.equal(native.length, 0, 'a native confirm must not appear');
    assert.equal(await page.locator('#appConfirmTitle').textContent(), 'テストを削除しますか？');
    assert.ok((await page.locator('#appConfirmBody').textContent()).includes(targetName));
    assert.equal(await dialog.getAttribute('data-tone'), 'danger');
    assert.equal(await page.locator('#appConfirmOk').textContent(), '削除する');
    assert.match(await page.locator('#appConfirmOk').getAttribute('class'), /\bbtn-danger\b/);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'appConfirmCancel');
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY), 'hidden');

    // Cancel keeps the test and returns focus to the button that asked.
    await page.locator('#appConfirmCancel').click();
    assert.equal(await dialog.isVisible(), false);
    assert.equal(await testCount(), count);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'deleteTestBtn');

    // Escape also cancels.
    await page.locator('#deleteTestBtn').click();
    await dialog.waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    assert.equal(await dialog.isVisible(), false);
    assert.equal(await testCount(), count);

    // Enter on the focused cancel button never deletes.
    await page.locator('#deleteTestBtn').click();
    await dialog.waitFor({ state: 'visible' });
    await page.keyboard.press('Enter');
    assert.equal(await dialog.isVisible(), false);
    assert.equal(await testCount(), count);

    // OK deletes and marks the data unsaved.
    await page.evaluate(() => { dirty = false; });
    await page.locator('#deleteTestBtn').click();
    await dialog.waitFor({ state: 'visible' });
    await page.locator('#appConfirmOk').click();
    await page.waitForFunction(n => data.tests.length === n - 1, count);
    assert.equal(await page.evaluate(name => data.tests.some(t => t.name === name && t.id === ui.inTest), targetName), false);
    assert.equal(await page.evaluate(() => dirty), true);

    // An answer given after another JSON was opened is dropped.
    await load();
    await page.locator('#roleBtn').click();
    await page.locator('#adminSubmit').click();
    await page.waitForFunction(() => isAdmin);
    await page.locator('[data-tab="input"]').click();
    const fresh = await testCount();
    await page.locator('#deleteTestBtn').click();
    await dialog.waitFor({ state: 'visible' });
    await page.evaluate(v => applyJsonText(JSON.stringify(v), 'fictional-other.json', null), fixture);
    await page.locator('#appConfirmOk').click();
    assert.equal(await testCount(), fresh, 'a stale confirmation must not delete from the newly opened data');

    // Non-deleting questions use the warning or info style with their own button labels.
    await page.evaluate(() => { markDirty(); });
    const opening = page.evaluate(() => openJson());
    await dialog.waitFor({ state: 'visible' });
    assert.equal(await dialog.getAttribute('data-tone'), 'warning');
    assert.equal(await page.locator('#appConfirmOk').textContent(), '破棄して開く');
    assert.match(await page.locator('#appConfirmOk').getAttribute('class'), /\bbtn-primary\b/);
    await page.locator('#appConfirmCancel').click();
    await opening;
    assert.equal(await page.evaluate(() => dirty), true, 'cancelling keeps the unsaved data');

    // Without the app dialog the browser's confirm() is still used.
    await page.evaluate(() => { delete window.GD_NOTIFY.confirm; });
    await page.locator('#roleBtn').click();
    await page.locator('#adminSubmit').click();
    await page.waitForFunction(() => isAdmin);
    await page.locator('[data-tab="input"]').click();
    const before = await testCount();
    acceptNative = false;
    await page.locator('#deleteTestBtn').click();
    assert.equal(native.at(-1)?.type, 'confirm');
    assert.equal(await testCount(), before);
    acceptNative = true;
    await page.locator('#deleteTestBtn').click();
    await page.waitForFunction(n => data.tests.length === n - 1, before);
    assert.deepEqual(errors, []);
    console.log('PASS app confirmation dialog: danger style, cancel/Escape/Enter keep data, stale answers dropped, confirm() fallback');
  } finally { await context.close(); }
};
