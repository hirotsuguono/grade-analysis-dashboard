'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {download, upload} = require('./issues-24-28-browser-helpers.cjs');
const {confirms} = require('./app-messages.cjs');
// どのタブからでもメモを残し、「会議の記録」で貼り付けて保存・再開できること（架空データのみ）。
module.exports = async (page, original) => {
  const payload = '<img src=x onerror="window.meetingInjected=true">架空の気づき：記述問題の無答が多い';
  const reset = async d => { await page.evaluate(v => applyJsonText(JSON.stringify(v), 'fictional-meeting.json', null), d); };
  const panelOpen = () => page.locator('#meetingMemoPanel').isVisible();
  const addMemo = async text => {
    if (!await panelOpen()) await page.locator('#meetingMemoBtn').click();
    assert.equal(await panelOpen(), true);
    await page.locator('#meetingMemoText').fill(text);
    await page.locator('#meetingMemoSave').click();
    assert.equal(await page.locator('#meetingMemoStatus').textContent(), '保存しました');
    assert.equal(await page.locator('#meetingMemoText').inputValue(), '');
    assert.equal(await panelOpen(), true);
  };
  try {
    await reset(original);
    assert.equal(await page.evaluate(() => data.meetingMemos), undefined);
    // 1) メモ欄は浮かせたまま（モーダルでない）。書きかけのまま、タブ・絞り込みを変えられる
    await page.locator('[data-tab="overview"]').click();
    await page.locator('#meetingMemoBtn').click();
    assert.equal(await panelOpen(), true);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'meetingMemoText');
    assert.equal(await page.evaluate(() => !!document.querySelector('dialog:modal')), false);
    assert.match(await page.locator('#meetingMemoLive').textContent(), /^この画面の条件：概要／/);
    await page.locator('#meetingMemoText').fill(payload);
    await page.locator('[data-tab="metrics"]').click();
    assert.equal(await page.locator('#panel-metrics').isVisible(), true);
    const yValues = await page.locator('#corrY option').evaluateAll(os => os.map(o => o.value));
    await page.locator('#corrY').selectOption(yValues.at(-1));
    await page.mouse.wheel(0, 400);
    assert.equal(await panelOpen(), true);
    assert.equal(await page.locator('#meetingMemoText').inputValue(), payload);
    assert.match(await page.locator('#meetingMemoLive').textContent(), /^この画面の条件：相関分析／/);
    // 空のメモは保存しない
    const typed = await page.locator('#meetingMemoText').inputValue();
    await page.locator('#meetingMemoText').fill(' ');
    await page.locator('#meetingMemoSave').click();
    assert.match(await page.locator('#meetingMemoStatus').textContent(), /メモを入力/);
    assert.equal(await page.evaluate(() => data.meetingMemos), undefined);
    await page.locator('#meetingMemoText').fill(typed);
    // 保存時点の画面と条件が付く
    const expected = await page.evaluate(() => ['corrX', 'corrY', 'metClass'].map(id => $(id).options[$(id).selectedIndex].textContent.trim()));
    await addMemo(payload);
    const memo = await page.evaluate(() => data.meetingMemos[0]);
    assert.equal(memo.tab, 'metrics');
    // 見出しの呼び方（横軸・基準など）や並び順に頼らず、選んでいる値が付くことを確かめる
    assert.ok(memo.context.startsWith('相関分析／'), memo.context);
    for (const value of expected) assert.ok(memo.context.includes(`：${value}`), memo.context);
    assert.ok(Date.now() - Date.parse(memo.createdAt) < 60000);
    assert.equal(await page.evaluate(() => dirty), true);
    // 最小化（Esc）すると書きかけを残し、右下の呼び出しボタンに印が付く
    await page.locator('#meetingMemoText').fill('架空の書きかけ');
    await page.locator('#meetingMemoText').press('Escape');
    assert.equal(await panelOpen(), false);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'meetingMemoBtn');
    assert.match(await page.locator('#meetingMemoBtn').getAttribute('class'), /has-draft/);
    // 2) 概要タブへ移って再び開き、書きかけを続けて保存
    await page.locator('[data-tab="overview"]').click();
    await page.locator('#meetingMemoBtn').click();
    assert.equal(await page.locator('#meetingMemoText').inputValue(), '架空の書きかけ');
    await addMemo('架空の概要メモ');
    assert.match(await page.evaluate(() => data.meetingMemos[1].context), /^概要／教科：.+／テスト：.+／クラス：/);
    // 閉じるボタンはなく、しまう（—）だけ。開いたまま会議の記録タブへ移ると、メモ欄も呼び出しボタンも出さない
    assert.equal(await page.locator('#meetingMemoClose').count(), 0);
    await page.locator('#meetingMemoText').fill('架空の残す書きかけ');
    // 3) 会議の記録タブ：新しい順の一覧、今日の会議日、貼り付け
    await page.locator('[data-tab="meeting"]').click();
    assert.equal(await page.locator('#panel-meeting').isVisible(), true);
    assert.equal(await panelOpen(), false);
    assert.equal(await page.locator('#meetingMemoBtn').isVisible(), false);
    assert.equal(await page.locator('#meetingMemoAdd').count(), 0);
    assert.equal(await page.locator('#meetingMemoList article').count(), 2);
    assert.equal(await page.locator('#meetingMemoList article').first().locator('.meeting-memo-text').textContent(), '架空の概要メモ');
    const today = await page.evaluate(() => localDateString());
    assert.equal(await page.locator('#meetingDate').inputValue(), today);
    await page.locator('#meetingTitle').fill('架空の学年会');
    assert.equal(await page.evaluate(() => data.meetingRecords.length), 1);
    await page.locator(`#meetingMemoList article[data-memo-id="${memo.id}"] [data-action="paste"]`).click();
    const discussion = await page.locator('#meetingDiscussion').inputValue();
    assert.ok(discussion.includes(payload) && discussion.includes(memo.context), discussion);
    assert.deepEqual(await page.evaluate(() => data.meetingRecords[0].memoIds), [memo.id]);
    assert.equal(await page.locator(`#meetingMemoList article[data-memo-id="${memo.id}"]`).getAttribute('data-used'), 'true');
    assert.equal(await page.locator('#panel-meeting img').count(), 0);
    assert.equal(await page.evaluate(() => window.meetingInjected), undefined);
    await page.locator('#meetingParticipants').fill('架空の1年担任');
    await page.locator('#meetingPolicy').fill('架空の方針：根拠を説明する活動を増やす');
    await page.locator('#meetingTodo').fill('架空の宿題');
    await page.locator('#meetingSave').click();
    assert.match(await page.locator('#meetingStatus').textContent(), /保存しました/);
    await page.locator('#meetingMemoFilter').selectOption('unused');
    assert.equal(await page.locator('#meetingMemoList article').count(), 1);
    await page.locator('#meetingMemoFilter').selectOption('all');
    // 4) 1件だけ印刷（印刷領域へ文字列として入る）
    await page.evaluate(() => { window.printRequested = false; });
    await page.locator('#meetingRecordList article button', {hasText: '印刷'}).click();
    assert.equal(await page.evaluate(() => window.printRequested), true);
    const printed = await page.locator('#printArea').textContent();
    assert.ok(printed.includes('架空の学年会') && printed.includes('架空の方針') && printed.includes('<img src=x'));
    assert.equal(await page.locator('#printArea img').count(), 0);
    // 5) JSONへ保存して開き直す
    const saved = await download(page);
    assert.equal(saved.meetingMemos.length, 2);
    assert.equal(saved.meetingRecords[0].date, today);
    assert.equal(saved.meetingRecords[0].title, '架空の学年会');
    assert.deepEqual(saved.meetingRecords[0].memoIds, [memo.id]);
    await upload(page, saved, 'fictional-meeting-reopen.json');
    await page.locator('[data-tab="meeting"]').click();
    assert.equal(await page.locator('#meetingTitle').inputValue(), '');
    assert.equal(await page.locator('#meetingRecordList article').count(), 1);
    await page.locator('#meetingRecordList article button', {hasText: '開く・編集'}).click();
    assert.equal(await page.locator('#meetingTitle').inputValue(), '架空の学年会');
    assert.equal(await page.locator('#meetingPolicy').inputValue(), '架空の方針：根拠を説明する活動を増やす');
    assert.ok((await page.locator('#meetingDiscussion').inputValue()).includes(payload));
    // 6) メモの削除はアプリの確認ダイアログで行い、貼り付けた文章は残す
    const asked = (await confirms(page)).length;
    await page.locator(`#meetingMemoList article[data-memo-id="${memo.id}"] .meeting-delete`).click();
    assert.equal((await confirms(page)).length, asked + 1);
    assert.equal(await page.evaluate(() => data.meetingMemos.length), 1);
    assert.deepEqual(await page.evaluate(() => data.meetingRecords[0].memoIds), []);
    assert.ok((await page.evaluate(() => data.meetingRecords[0].discussion)).includes(payload));
    // 一覧の「編集」はその場で書き直す（メモ欄は出さない）
    const left = await page.evaluate(() => data.meetingMemos[0]);
    const row = page.locator(`#meetingMemoList article[data-memo-id="${left.id}"]`);
    await row.locator('[data-action="edit"]').click();
    assert.equal(await row.locator('textarea').inputValue(), left.text);
    await row.locator('textarea').fill('架空の書き直し');
    await row.locator('[data-action="update"]').click();
    assert.equal(await page.evaluate(() => data.meetingMemos[0].text), '架空の書き直し');
    assert.equal(await page.evaluate(() => data.meetingMemos[0].context), left.context);
    assert.equal(await panelOpen(), false);
    // 別のタブへ戻ると、開いていたメモ欄が書きかけのまま戻る
    await page.locator('[data-tab="overview"]').click();
    assert.equal(await panelOpen(), true);
    assert.equal(await page.locator('#meetingMemoText').inputValue(), '架空の残す書きかけ');
    await page.locator('#meetingMemoText').fill('');
    await page.locator('#meetingMemoMinimize').click();
    await page.locator('[data-tab="meeting"]').click();
    // 7) 不正な会議の記録を含むJSONは読み込まず、今のデータを保持する
    const before = await page.evaluate(() => JSON.stringify(data));
    const bad = structuredClone(saved); bad.meetingRecords[0].memoIds = ['missing-memo'];
    await page.evaluate(v => applyJsonText(JSON.stringify(v), 'invalid-meeting.json', null), bad);
    assert.equal(await page.evaluate(() => JSON.stringify(data)), before);
    // 8) 狭い画面でも横にはみ出さない
    const viewport = page.viewportSize();
    for (const width of [320, 768, 1280]) {
      await page.setViewportSize({width, height: 900});
      await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth + 1);
    }
    await page.locator('#panel-meeting').screenshot({path: path.join(process.env.QA_OUTPUT || path.join(__dirname, '../test-results'), 'meeting-notes.png')});
    await page.setViewportSize(viewport);
  } finally {
    await reset(original);
    await page.locator('[data-tab="overview"]').click();
  }
};
