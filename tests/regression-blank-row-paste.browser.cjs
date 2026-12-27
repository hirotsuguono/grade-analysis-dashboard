'use strict';
// 成績入力タブへの縦1列の貼り付けで、空欄の行の下の点数を別の生徒へずらさない。All data is fictional.
const assert = require('node:assert/strict');
const { dataset, upload, paste } = require('./issues-24-28-browser-helpers.cjs');
const { expectAppMessage } = require('./app-messages.cjs');
module.exports = async (page, original) => {
  const cell = sid => page.locator(`#scoreTableWrap input.cell-input[data-sid="${sid}"]`);
  const shown = () => Promise.all(['a', 'b', 'c'].map(sid => cell(sid).inputValue()));
  try {
    await upload(page, dataset(), 'fictional-blank-row-paste.json');
    await page.locator('[data-tab="input"]').click();
    await paste(cell('a'), '11\n\n13\n');
    assert.deepEqual(await shown(), ['11', '', '13']);
    assert.equal(await page.evaluate(() => getScore('b', 't')), null);
    assert.match(await page.locator('#inputStatus').textContent(), /未入力 1名/);
    // 先頭の空欄（CRLF）。空欄の生徒の点数は変更しない。
    await paste(cell('a'), '\r\n22\r\n\r\n');
    assert.deepEqual(await shown(), ['11', '22', '13']);
    // 入りきらない行の案内は、途中の空欄も1行と数える（末尾の空行は数えない）。
    await expectAppMessage(page, () => paste(cell('a'), '31\n\n33\n34\n\n'), /貼り付けた4行のうち1行は、表の行が足りない/);
    assert.deepEqual(await shown(), ['31', '22', '33']);
  } finally { await upload(page, original, 'fictional-blank-row-paste-restored.json'); }
};
