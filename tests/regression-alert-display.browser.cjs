'use strict';
const assert = require('node:assert/strict');

// Expected situations use the app's own dialog or notice; missing parts and unexpected failures keep alert().
module.exports = async (parent, fixture) => {
  // A separate context without the suite's auto-close recorder, so the dialog is operated like a user would.
  const context = await parent.context().browser().newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  await context.addInitScript(() => {
    delete window.showOpenFilePicker;
    try { localStorage.setItem('grade-dashboard-auto-update-check', 'off'); } catch (_) {}
  });
  await context.setOffline(true);
  const page = await context.newPage();
  const native = [], errors = [];
  page.on('dialog', async d => { native.push({ type: d.type(), text: d.message() }); await d.accept(); });
  page.on('pageerror', e => errors.push(e.message));
  try {
    await page.goto(parent.url());
    await page.evaluate(v => applyJsonText(JSON.stringify(v), 'fictional-alert.json', null), fixture);
    const message = page.locator('#appMessageDialog');

    // An expected error opens the app dialog, not a native alert, and keeps the data untouched.
    const before = await page.evaluate(() => JSON.stringify(data));
    await page.evaluate(() => { document.getElementById('saveBtn').focus(); applyJsonText('{broken', 'fictional-broken.json', null); });
    assert.equal(await message.isVisible(), true);
    assert.equal(native.length, 0);
    assert.equal(await page.locator('#appMessageTitle').textContent(), '確認してください');
    assert.match(await page.locator('#appMessageBody').textContent(), /JSONの形式が正しくありません/);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'appMessageClose');
    assert.equal(await page.evaluate(() => JSON.stringify(data)), before);
    // Closing returns focus to where the user was.
    await page.locator('#appMessageClose').click();
    assert.equal(await message.isVisible(), false);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'saveBtn');

    // Escape closes it too, and message text is never interpreted as HTML.
    await page.evaluate(() => { window.__alertInjection = false; showMessage('<img src="data:," onerror="window.__alertInjection=true">\n2行目'); });
    assert.equal(await page.locator('#appMessageBody img').count(), 0);
    assert.match(await page.locator('#appMessageBody').textContent(), /<img/);
    await page.keyboard.press('Escape');
    assert.equal(await message.isVisible(), false);
    assert.equal(await page.evaluate(() => window.__alertInjection), false);

    // Messages raised together are shown one after another.
    await page.evaluate(() => { showMessage('架空の1件目'); showMessage('架空の2件目'); });
    assert.equal(await page.locator('#appMessageBody').textContent(), '架空の1件目');
    await page.locator('#appMessageClose').click();
    assert.equal(await page.locator('#appMessageBody').textContent(), '架空の2件目');
    await page.locator('#appMessageClose').click();
    assert.equal(await message.isVisible(), false);

    // Step-by-step guidance uses the dialog with its own title.
    // Block bodies: showMessage() returns a promise that settles only when the dialog closes.
    await page.evaluate(() => { showMessage('1) 架空の手順', { title: 'テスト用Excelをダウンロードしました', tone: 'info' }); });
    assert.equal(await page.locator('#appMessageTitle').textContent(), 'テスト用Excelをダウンロードしました');
    assert.equal(await message.getAttribute('data-tone'), 'info');
    await page.locator('#appMessageClose').click();

    // A short completion report is a non-blocking notice that leaves the header usable.
    await page.evaluate(() => { showNotice('内容を確認して、右上の「保存」を押してください。', { title: '取込が完了しました' }); });
    const notice = page.locator('#appNotice');
    await notice.waitFor({ state: 'visible' });
    assert.equal(await notice.getAttribute('role'), 'status');
    assert.equal(await page.locator('#appNotice .app-notice-title').textContent(), '取込が完了しました');
    assert.equal(await message.isVisible(), false);
    const [noticeBox, roleBox] = [await notice.boundingBox(), await page.locator('#roleBtn').boundingBox()];
    assert.ok(noticeBox.y > roleBox.y + roleBox.height, 'notice must not cover the header');
    await page.locator('#roleBtn').click();
    assert.equal(await page.locator('#adminDialog').isVisible(), true);
    // While another dialog is open, a notice would be covered, so it is shown as a dialog instead.
    await page.evaluate(() => { showNotice('架空の完了', { title: '架空の反映' }); });
    assert.equal(await message.isVisible(), true);
    assert.match(await page.locator('#appMessageBody').textContent(), /架空の反映\n架空の完了/);
    await page.locator('#appMessageClose').click();
    await page.locator('#adminCancel').click();
    await page.locator('#appNotice .app-notice-close').click();
    assert.equal(await notice.isVisible(), false);
    assert.equal(native.length, 0);

    // Workbook problems the user can fix use the app dialog; anything else keeps the browser alert.
    await page.evaluate(async () => {
      const file = new File([new Uint8Array([1, 2, 3, 4])], 'fictional.xlsx');
      await GD_IMPORT.readWorkbook(file, XLSX).catch(reportImportFailure);
    });
    assert.equal(await message.isVisible(), true);
    assert.match(await page.locator('#appMessageBody').textContent(), /\.xlsx または \.xls[\s\S]*取込は反映していません/);
    await page.locator('#appMessageClose').click();
    await page.evaluate(() => { reportImportFailure(new Error('fictional internal failure')); });
    assert.deepEqual(native, [{ type: 'alert', text: '読み込みに失敗しました: fictional internal failure' }]);
    assert.equal(await message.isVisible(), false);

    // Missing Excel files keep the browser alert, because the app's own parts may be what is broken.
    await page.evaluate(() => { const saved = window.XLSX; window.XLSX = undefined; try { exportList(); } finally { window.XLSX = saved; } });
    assert.equal(native.at(-1).text, 'Excel出力ライブラリの読み込みに失敗しました。');
    assert.equal(await message.isVisible(), false);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
};
