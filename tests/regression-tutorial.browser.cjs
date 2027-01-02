'use strict';
// チュートリアル：準備編は名簿の登録からテストの取り込み・保存まで、支援編は架空データの写しで、テストの取り込みから教科部会での検討・メモ・支援の記録までを案内する。途中でやめられ、サンプルも自分のデータも変えない。All data is fictional.
const assert = require('node:assert/strict');
module.exports = async (parent, original) => {
  const context = await parent.context().browser().newContext({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' });
  await context.addInitScript(() => { try { localStorage.setItem('grade-dashboard-auto-update-check', 'off'); } catch (_) {} });
  await context.setOffline(true);
  const page = await context.newPage(), errors = [], dialogs = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => { dialogs.push(dialog.type()); return dialog.accept(); });
  const panel = page.locator('#tutorialPanel'), next = page.locator('#tutorialNext'), done = page.locator('#tutorialDone');
  const title = () => page.locator('#tutorialTitle').textContent();
  const begin = async () => { await page.goto(parent.url()); await page.locator('#tutorialBtn').click(); await panel.waitFor(); };
  // 枠で示した場所が画面に見えていて、案内に隠れていない
  const checkTarget = async name => {
    const [target, card] = [await page.locator('.tutorial-target').boundingBox(), await panel.boundingBox()];
    assert.ok(target && target.y >= 0 && target.y < 768, `${name}：枠が画面の中にある`);
    const x = Math.min(target.x + target.width, card.x + card.width) - Math.max(target.x, card.x);
    const y = Math.min(target.y + target.height, card.y + card.height) - Math.max(target.y, card.y);
    assert.ok(Math.max(0, x) * Math.max(0, y) < target.width * target.height * 0.1, `${name}：案内が枠を隠さない`);
    // 枠の線は、中で送れる一覧の行でも、四辺とも切れずに見える
    await page.waitForTimeout(60);
    const line = await page.locator('.tutorial-ring').boundingBox();
    assert.ok(line && line.x >= 0 && line.y >= 0 && line.x + line.width <= 1366 && line.y + line.height <= 768, `${name}：線が四辺とも画面の中にある`);
    assert.ok(line.x + 3 <= target.x && line.x + line.width - 3 >= target.x + target.width, `${name}：左右の線が場所の外側にある`);
    assert.equal(await page.locator('.tutorial-ring').evaluate(el => { while ((el = el.parentElement) && !el.matches('body, dialog')) if (getComputedStyle(el).overflow !== 'visible') return el.className; return ''; }), '', `${name}：線を切り取る欄の中にない`);
  };
  try {
    await page.goto(parent.url());
    assert.equal(await panel.isVisible(), false, '自分から始めるまで出さない');
    for (const id of ['#openBtnEmpty', '#newBtnEmpty', '#tutorialSetupBtn', '#tutorialBtn', '#demoBtn']) {
      const box = await page.locator(id).boundingBox();
      assert.ok(box.y + box.height <= 768, `${id} は、送らなくても見える`);
    }
    const sample = await page.evaluate(() => JSON.stringify(window.GRADE_DASHBOARD_SAMPLE));
    await begin();
    assert.match(await page.locator('#datasetName').textContent(), /練習用/);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'tutorialTitle');

    // 練習中だと、ふだんの画面と見分けられる：帯・四辺の枠・幕が出て、道のりの今いる場所が分かる
    const bar = page.locator('#tutorialBar'), layer = page.locator('#tutorialLayer');
    assert.match(await bar.textContent(), /練習中.*支援編.*架空のデータ/);
    assert.equal(await page.locator('#tutorialRoute [aria-current="step"]').textContent(), '成績入力');
    assert.deepEqual(await layer.evaluate(el => [getComputedStyle(el).pointerEvents, el.getAttribute('aria-hidden')]), ['none', 'true'], '幕は操作のじゃまをしない');
    const lit = () => page.evaluate(() => { // 幕の明るい所が、示している場所を含む
      const t = document.querySelector('.tutorial-target').getBoundingClientRect(), n = (el, name) => Number(el.getAttribute(name));
      return [...document.querySelectorAll('#tutorialHoles rect')].slice(1).some(r => n(r, 'x') <= t.left && n(r, 'y') <= t.top && n(r, 'x') + n(r, 'width') >= t.right - 1 && n(r, 'y') + n(r, 'height') >= Math.min(t.bottom, innerHeight) - 1);
    });
    await page.waitForFunction(() => document.querySelector('.tutorial-tag').textContent === 'ここを押す');
    assert.equal(await lit(), true);
    await page.evaluate(() => scrollBy(0, 60)); await page.waitForTimeout(100);
    assert.equal(await lit(), true, '送っても、明るい所がついていく');
    await page.evaluate(() => scrollBy(0, -60));
    const headerTop = () => page.locator('.app-header').evaluate(el => el.getBoundingClientRect().top);
    assert.equal(await headerTop(), 44, '保存などの帯は、練習中の帯の下に残る');
    const finishedStep = () => page.waitForFunction(() => tutorialDone.textContent);
    // 1 点数はExcelで取り込む。取り込みをやめたら、できたことにしない
    await checkTarget('取り込み'); assert.equal(await done.textContent(), '');
    const tests = () => page.evaluate(() => data.tests.length), before5 = await tests();
    await page.locator('#tutorialShow').press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'importTestBtn', '枠の中のボタンへ移れる');
    await page.keyboard.press('Enter');
    await page.locator('#appConfirmDialog > #tutorialPanel').waitFor(); await checkTarget('取り込む');
    assert.match(await page.locator('#appConfirmDialog').textContent(), /第5回実力テスト.*2026-10-08 ／ 実力テスト/);
    await page.locator('#appConfirmCancel').click(); await page.locator('body > #tutorialPanel').waitFor();
    assert.deepEqual([await tests(), await done.textContent()], [before5, '']);
    await page.locator('#importTestBtn').click(); await page.locator('#appConfirmOk.tutorial-target').click(); await finishedStep();
    assert.equal(await tests(), before5 + 1);
    assert.equal(await page.locator('#appNotice').isVisible(), false, 'お知らせが案内に重ならない');
    // 取り込んだ点数は、同梱のサンプルの最後の回と同じ（欠席も0点にしない）
    assert.equal(await page.evaluate(() => {
      const last = window.GRADE_DASHBOARD_SAMPLE.tests.at(-1).id, now = data.tests.find(t => t.date === '2026-10-08').id;
      const list = (from, id) => from.filter(r => r.testId === id).map(r => [r.studentId, r.absent ? '欠' : r.total].join()).sort().join('|');
      return list(data.scores, now) === list(window.GRADE_DASHBOARD_SAMPLE.scores, last);
    }), true);
    assert.equal(await page.locator('#tutorialTask').isVisible(), false);
    // 2〜4 教科部会で、クラス全体 → 支援の候補 → 1人の変化を見る（個人面談用の印刷は案内しない）
    await next.click(); await checkTarget('クラス全体');
    await next.click(); await checkTarget('支援の候補');
    assert.equal(await page.locator('#rtiCards2 .rti-card[data-sid="demo-student-015"]').count(), 1, '話のとおり Tier 2 に入る');
    await next.click(); await checkTarget('生徒');
    assert.equal(await panel.evaluate(el => /面談|カルテ/.test(el.textContent)), false);
    await page.locator('li.tutorial-target').click(); await finishedStep();
    assert.equal(await page.locator('.tutorial-target #trendChart').count(), 1);
    // 話に出てくる数字は、サンプルの点数と合っている
    const rates = await page.evaluate(() => sortTestsByTerm(data.tests).map(t => ({ year: t.gradeYear, total: getAttendedScore('demo-student-015', t.id)?.total })).filter(r => r.total != null));
    assert.ok(rates.filter(r => r.year === 1 && r.total >= 60 && r.total < 70).length >= 4 && rates.filter(r => r.year === 2).every(r => r.total >= 45 && r.total <= 56));
    // 5 メモする：見ていた画面と生徒が残る
    await next.click();
    assert.equal(await page.locator('#meetingMemoBtn.tutorial-target').count(), 1);
    await page.locator('#tutorialExample').click();
    await page.locator('#meetingMemoPanel.tutorial-target').waitFor(); await checkTarget('メモ欄');
    await page.locator('#meetingMemoSave').click(); await finishedStep();
    assert.match(await page.evaluate(() => data.meetingMemos[0].context), /個人推移.*架空生徒015/);
    // 6 会議の記録に貼り付ける → 7 方針を決める
    await next.click(); await checkTarget('記録に貼り付け');
    // 枠が見えている間は「枠の場所へ移動」を見せない。キーボードで移ると現れ、押す場所そのものへ移る
    const showBtn = page.locator('#tutorialShow');
    await page.waitForFunction(() => tutorialShow.classList.contains('is-near') && tutorialShow.offsetWidth <= 1);
    await page.locator('#tutorialTitle').focus(); await page.keyboard.press('Tab');
    assert.equal(await showBtn.evaluate(el => el === document.activeElement && el.offsetWidth > 60), true);
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.action), 'paste');
    // 画面を送って枠が見えなくなると、出てくる
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await page.waitForFunction(() => !tutorialShow.classList.contains('is-near'));
    await showBtn.click(); await checkTarget('記録に貼り付け（戻ったあと）');
    assert.equal(await page.locator('#meetingMemoPanel').isVisible(), false);
    await page.locator('#meetingMemoList [data-action="paste"]').click(); await finishedStep();
    await next.click(); await checkTarget('今後の方針');
    await page.locator('#meetingPolicy').fill('架空の方針'); await page.locator('#meetingPolicy').blur(); await finishedStep();
    assert.equal(await page.evaluate(() => data.meetingRecords[0].policy), '架空の方針');
    // 8 生徒ごとの支援を記録する：記録の画面が開いている間も、案内を読めて操作できる
    await next.click(); await checkTarget('支援の生徒');
    await page.locator('.rti-card.tutorial-target').click();
    await page.locator('#ivDialog #tutorialPanel').waitFor(); await checkTarget('支援の内容');
    assert.doesNotMatch(await page.locator('#tutorialTask').textContent(), /架空生徒015/);
    await page.locator('#ivCancel').click();
    await page.locator('body > #tutorialPanel').waitFor();
    assert.equal(await done.textContent(), '', 'キャンセルしたら、できたことにしない');
    await page.locator('#tutorialExample').click();
    assert.notEqual(await page.locator('#ivTitle').inputValue(), '');
    await page.locator('#ivForm [type="submit"]').click(); await finishedStep();
    assert.deepEqual(await page.evaluate(() => data.interventions.map(iv => [iv.studentId, iv.baseline])), [['demo-student-015', 54]]);
    assert.equal(await page.locator('#rtiProgressCard.tutorial-target').count(), 1);
    await next.click(); await checkTarget('保存');
    assert.equal(await page.locator('#saveBtn.tutorial-target').count(), 1);
    // 戻っても、できた印は残る
    await page.locator('#tutorialBack').click();
    assert.match(await done.textContent(), /支援の記録と/);
    await next.click(); await next.click();
    assert.match(await title(), /つながりました/);
    assert.equal(await page.locator('.tutorial-target').count(), 0);
    assert.equal(await page.evaluate(() => JSON.stringify(window.GRADE_DASHBOARD_SAMPLE)), sample, '同梱のサンプルは変えない');
    // 最初の画面へ戻るとき、練習の点数で引き止めない
    // 最初の画面が出るまで、案内と幕を残す（先に片付けると、下にある練習用の画面が一瞬見える）
    await page.evaluate(() => addEventListener('pagehide', () => { sessionStorage.tutorialLeft = [tutorialPanel.hidden, tutorialLayer.hidden, practiceBar.hidden]; }));
    await page.locator('#tutorialHome').click();
    await page.locator('#emptyState').waitFor();
    assert.deepEqual(dialogs, []);
    assert.equal(await page.evaluate(() => sessionStorage.tutorialLeft), 'false,false,true', '練習用の画面を見せずに切り替わる');

    // やめると案内だけが消え、データは残る。印刷には出さない
    await begin();
    await page.emulateMedia({ media: 'print' }); assert.deepEqual([await panel.isVisible(), await bar.isVisible(), await layer.isVisible()], [false, false, false]); await page.emulateMedia({ media: null });
    await page.locator('#tutorialTitle').press('Escape');
    assert.equal(await panel.isVisible(), false);
    await layer.waitFor({ state: 'hidden' });
    assert.deepEqual([await bar.isVisible(), await headerTop()], [false, 0], 'やめたら、ふだんの画面に戻る');
    assert.equal(await page.evaluate(() => data.students.length), 60);
    // 途中で別のデータを開いたら終わる
    await begin();
    await page.evaluate(v => applyJsonText(JSON.stringify(v), 'fictional-own.json', null), original);
    assert.equal(await panel.isVisible(), false);
    assert.equal(await page.locator('.tutorial-target').count(), 0);
    assert.equal(await page.evaluate(() => GD_TUTORIAL.isPractice()), false);
    // 自分のクラスで始める → 名簿の登録へ
    await begin();
    // 操作せずに「次へ」だけで進んでも、話に必要な点数とメモは入っていて、どの手順でも枠が出る
    for (let i = 0; i < 9; i++) { assert.equal(await page.locator('.tutorial-target').count(), 1, `手順${i + 1}`); await next.click(); }
    assert.deepEqual(await page.evaluate(() => [data.meetingMemos.length, data.meetingRecords?.length || 0, data.interventions.length]), [1, 0, 0]);
    await page.locator('#tutorialOwn').click();
    assert.equal(await page.locator('#setupDialog').evaluate(el => el.open), true);
    assert.equal(await panel.isVisible(), false);
    // 狭い画面では下（メモのときは上）に置き、横にはみ出さない
    await page.setViewportSize({ width: 390, height: 844 });
    await begin();
    for (let i = 0; i < 9; i++) {
      const box = await panel.boundingBox();
      assert.ok(box.x === 0 && (i === 4 ? box.y === 44 : Math.round(box.y + box.height) === 844) && box.height <= 422, `狭い画面の手順${i + 1}`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await next.click();
    }
    // どの幅でも、案内は見る場所・押す場所・確定のボタンを覆わず、画面を開いている間も帯が読める（click は、覆われていると失敗する）
    const press = selector => page.locator(selector).click({ timeout: 4000 });
    const hidden = selector => page.evaluate(sel => { // 案内に隠れているか
      const box = tutorialPanel.getBoundingClientRect(), r = document.querySelector(sel).getBoundingClientRect();
      return Math.min(box.right, r.right) > Math.max(box.left, r.left) && Math.min(box.bottom, r.bottom) > Math.max(box.top, r.top);
    }, selector);
    for (const [width, height] of [[390, 844], [701, 800], [850, 700], [1024, 768], [1280, 720]]) {
      await page.setViewportSize({ width, height });
      const at = `幅${width}`;
      await page.goto(parent.url()); await press('#tutorialSetupBtn'); await page.locator('#setupDialog > #tutorialPanel').waitFor();
      assert.deepEqual(await page.evaluate(() => [getComputedStyle(setupDialog, '::backdrop').backdropFilter, tutorialBar.getBoundingClientRect().bottom <= setupDialog.getBoundingClientRect().top]), ['none', true], `${at}：帯がぼやけず、隠れない`);
      await press('#initialImportBtn'); await page.locator('#initialApplyBtn.tutorial-target').waitFor(); assert.equal(await hidden('#initialApplyBtn'), false, at); await press('#initialApplyBtn');
      await page.locator('body > #tutorialPanel').waitFor(); await next.click(); await next.click();
      assert.equal(await hidden('#importTestBtn'), false, `${at}：取込`); await press('#importTestBtn');
      await page.locator('#appConfirmDialog > #tutorialPanel').waitFor();
      assert.deepEqual([await hidden('#appConfirmOk'), await hidden('#appConfirmCancel')], [false, false], `${at}：確認のボタン`);
      await press('#appConfirmOk'); await finishedStep();
      await begin();
      assert.equal(await hidden('#importTestBtn'), false, `${at}：支援編の取込`); await press('#importTestBtn');
      await page.locator('#appConfirmDialog > #tutorialPanel').waitFor(); await press('#appConfirmOk'); await finishedStep();
      for (let i = 0; i < 3; i++) await next.click();
      assert.equal(await hidden('.tutorial-target'), false, `${at}：生徒`); await press('li.tutorial-target'); await finishedStep();
      for (let i = 0; i < 4; i++) await next.click();
      await press('.rti-card.tutorial-target'); await page.locator('#ivDialog > #tutorialPanel').waitFor();
      assert.deepEqual([await hidden('#ivForm [type="submit"]'), await hidden('#ivCancel')], [false, false], `${at}：支援のボタン`);
      await press('#ivCancel'); await page.locator('body > #tutorialPanel').waitFor(); await press('#tutorialExample'); await press('#ivForm [type="submit"]'); await finishedStep();
      const chart = await page.locator('#rtiProgressChart').boundingBox(), card = await panel.boundingBox();
      assert.ok(card.y - chart.y > chart.height * 0.7, `${at}：推移のグラフが見える`);
    }
    // Esc は手前の画面だけを閉じ、案内と言葉が合ったまま続けられる。何も開いていなければ、やめる
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto(parent.url()); await press('#tutorialSetupBtn'); await page.locator('#setupDialog > #tutorialPanel').waitFor();
    for (const focus of ['#initialTemplateBtn', '#tutorialNext']) {
      await page.locator(focus).focus(); await page.keyboard.press('Escape'); await page.locator('body > #tutorialPanel').waitFor();
      assert.match(await page.locator('#tutorialTask').textContent(), /名簿を登録して始める.*もう一度開けます/);
      await page.waitForFunction(() => document.querySelector('.tutorial-tag').textContent === 'ここを押す');
      await press('#newBtnEmpty.tutorial-target'); await page.locator('#setupDialog > #tutorialPanel').waitFor();
      assert.match(await page.locator('#tutorialTask').textContent(), /① 名簿登録用Excelを発行/);
    }
    await begin(); await page.locator('#scoreTableWrap .cell-input').first().press('Escape');
    assert.equal(await panel.isVisible(), true, '入力の途中では、やめない');
    for (let i = 0; i < 4; i++) await next.click();
    await press('#meetingMemoBtn'); await page.locator('#tutorialTitle').focus(); await page.keyboard.press('Escape');
    assert.deepEqual([await page.locator('#meetingMemoPanel').isVisible(), await panel.isVisible()], [false, true]);
    await page.locator('#tutorialTitle').focus(); await page.keyboard.press('Escape');
    assert.equal(await panel.isVisible(), false);
    // やめたあとも、メニューから最初の画面へ戻って、もう一方を始められる
    dialogs.length = 0; // ここまでは、途中でページを開き直した分の確認が出ている
    await page.evaluate(() => markDirty()); // 練習のあとに触った分では、引き止めない
    await press('#fileMenu summary'); await press('#startScreenBtn'); await page.locator('#emptyState').waitFor();
    assert.equal(await page.locator('#startScreenBtn').isDisabled(), true);
    assert.deepEqual(dialogs, []);
    // ---- 準備編 ----
    await page.setViewportSize({ width: 1366, height: 768 });
    const beginSetup = async () => { await page.goto(parent.url()); await page.locator('#tutorialSetupBtn').click(); await panel.waitFor(); };
    const hostId = () => panel.evaluate(el => el.parentElement.id);
    // 名簿を登録する前にやめると、何も登録されず最初の画面に戻る
    await beginSetup();
    await page.locator('#setupDialog > #tutorialPanel').waitFor(); await checkTarget('名簿用Excel');
    await page.locator('#tutorialQuit').click();
    assert.deepEqual(await page.evaluate(() => [data, setupDialog.open, document.activeElement.id]), [null, false, 'tutorialSetupBtn']);
    // 1 用意する → 2 読み込んで、確かめてから登録する
    await beginSetup();
    await next.click(); await checkTarget('読み込む');
    await page.locator('#setupCancelBtn').click(); await page.locator('body > #tutorialPanel').waitFor();
    assert.equal(await page.locator('#newBtnEmpty.tutorial-target').count(), 1, '閉じても、続け方が分かる');
    await page.locator('#newBtnEmpty').click(); await page.locator('#setupDialog > #tutorialPanel').waitFor();
    await page.locator('#initialImportBtn').click();
    await page.locator('#initialApplyBtn.tutorial-target').waitFor(); await checkTarget('登録');
    assert.match(await page.locator('#initialPreview').textContent(), /生徒 60名.*3クラス/);
    assert.equal(await page.evaluate(() => data), null, '確かめるまでは登録しない');
    await page.locator('#initialApplyBtn').click(); await finishedStep();
    assert.equal(await hostId(), '');
    assert.deepEqual(await page.evaluate(() => [data.students.length, data.tests.length, GD_TUTORIAL.isPractice()]), [60, 0, true]);
    assert.match(await page.locator('#datasetName').textContent(), /練習用/);
    // 3 テスト用Excel → 4 取り込む。取り込みをやめたら、できたことにしない
    await next.click(); await checkTarget('テスト用Excel');
    await next.click(); await checkTarget('取り込み');
    await page.locator('#importTestBtn').click(); await page.locator('#appConfirmDialog > #tutorialPanel').waitFor(); await checkTarget('取り込む');
    await page.locator('#appConfirmCancel').click(); await page.locator('body > #tutorialPanel').waitFor();
    assert.equal(await done.textContent(), '');
    await page.locator('#importTestBtn').click(); await page.locator('#appConfirmOk.tutorial-target').click(); await finishedStep();
    const imported = () => page.evaluate(() => [data.tests.length, data.scores.filter(r => r.total != null).length, data.scores.filter(r => r.absent).length, data.scores.length, data.scores.some(r => r.total === 0)]);
    assert.deepEqual(await imported(), [1, 58, 2, 60, false], '欠席の2名を0点にしない');
    // 名簿・テスト・点数は、どれも同梱のサンプルと同じ
    assert.equal(await page.evaluate(() => {
      const from = GRADE_DASHBOARD_SAMPLE, sample = from.tests.find(t => t.gradeYear === 2), test = data.tests[0];
      const list = (d, id) => d.students.map(s => { const r = d.scores.find(x => x.testId === id && x.studentId === s.id); return [s.className, s.number, s.name, r.absent ? '欠' : r.total].join(); }).join('|');
      return [test.name, test.date, test.subject].join() === [sample.name, sample.date, sample.subject].join() && list(data, test.id) === list(from, sample.id);
    }), true);
    assert.equal(await page.locator('#appNotice').isVisible(), false, 'お知らせが案内に重ならない');
    // 5 保存 → 続けて支援編へ
    await next.click(); await checkTarget('保存'); await next.click();
    assert.match(await title(), /準備ができました/);
    await page.locator('#tutorialContinue').click();
    assert.match(await page.locator('#tutorialCount').textContent(), /支援編 1 \/ 9/);
    assert.equal(await page.evaluate(() => data.students.length), 60);
    // 「次へ」だけでも同じ名簿と点数になり、狭い画面でも送らずに説明を読める
    for (const [width, height] of [[1366, 768], [390, 844]]) {
      await page.setViewportSize({ width, height }); await beginSetup();
      for (let i = 0; i < 5; i++) {
        assert.equal(await page.locator('.tutorial-target').count(), 1, `準備編の手順${i + 1}`);
        const [head, move] = [await page.locator('#tutorialTitle').boundingBox(), await next.boundingBox()];
        assert.ok(head.y >= 0 && move.y + move.height <= height, `幅${width}・準備編の手順${i + 1}：説明と「次へ」が見える`);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        await next.click();
      }
      assert.deepEqual(await imported(), [1, 58, 2, 60, false]);
      await page.locator('#tutorialStay').click();
      assert.equal(await page.evaluate(() => dirty), false);
    }
    // ---- 行き来の導線 ----
    // やめたあとも練習用のデータだと分かり、支援編へ進める。終えたら灰色の帯も消える
    await page.setViewportSize({ width: 1366, height: 768 });
    const strip = page.locator('#practiceBar'), help = async id => { await page.locator('#helpMenu > summary').click(); await page.locator(id).click(); };
    await beginSetup(); assert.equal(await strip.isVisible(), false, '案内中は、練習中の帯だけを出す');
    for (let i = 0; i < 3; i++) await next.click();
    await page.locator('#tutorialQuit').click();
    assert.equal(await page.evaluate(() => { const r = practiceBar.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), true, 'やめた直後に見える');
    assert.match(await page.title(), /^練習用/);
    await page.evaluate(() => markDirty()); dialogs.length = 0;
    await page.locator('#practiceSupport').click();
    assert.match(await page.locator('#tutorialCount').textContent(), /支援編 1 \/ 9/); assert.equal(await strip.isVisible(), false);
    await page.locator('#tutorialQuit').click();
    // 練習中は、「使い方」からも同じタブで始める。準備編は名簿のない所から始め、読み込み直しても繰り返さない
    await help('#helpSetup'); await page.locator('#setupDialog > #tutorialPanel').waitFor();
    assert.deepEqual(await page.evaluate(() => [data, location.hash]), [null, '']);
    assert.equal(context.pages().filter(p => p === page).length, 1); assert.deepEqual(dialogs, []);
    await page.reload(); assert.equal(await panel.isVisible(), false);
    await help('#helpSupport'); await panel.waitFor(); await page.locator('#tutorialQuit').click();
    await page.locator('#practiceOwn').click(); assert.equal(await page.evaluate(() => setupDialog.open), true);
    // 自分のデータを開いているときは別のタブで始め、元のデータ・未保存の変更はそのまま残る
    await page.goto(parent.url());
    await page.evaluate(() => { const own = JSON.parse(JSON.stringify(GRADE_DASHBOARD_SAMPLE)); own.interventions = []; applyJsonText(JSON.stringify(own), 'own.json', null); markDirty(); });
    assert.equal(await strip.isVisible(), false); assert.doesNotMatch(await page.title(), /練習用/);
    const before = await page.evaluate(() => JSON.stringify(data)), hint = page.locator('#prepareTutorial');
    if (await page.locator('#prepareBody').isHidden()) await page.locator('#prepareToggleBtn').click();
    await page.locator('#helpMenu > summary').click(); assert.equal(await page.locator('#helpNote').isVisible(), true); await page.keyboard.press('Escape');
    assert.equal(await page.locator('#helpMenu').evaluate(el => el.open), false);
    for (const [open, name] of [[() => help('#helpSupport'), '支援編'], [() => help('#helpSetup'), '準備編'], [() => hint.locator('a').click(), '支援編']]) {
      const [tab] = await Promise.all([context.waitForEvent('page'), open()]);
      tab.on('pageerror', error => errors.push(error.message));
      await tab.locator('#tutorialPanel').waitFor();
      assert.match(await tab.locator('#tutorialCount').textContent(), new RegExp(name)); assert.match(await tab.title(), /^練習用/);
      while (await tab.locator('#tutorialNext').isVisible()) await tab.locator('#tutorialNext').click();
      assert.match(await tab.locator('#tutorialText').textContent(), /元のタブに開いたまま/);
      assert.equal(await tab.locator('#tutorialHome').isVisible(), false);
      const gone = tab.waitForEvent('close'); await tab.locator('#tutorialOwn').click(); await gone;
      assert.deepEqual(await page.evaluate(() => [JSON.stringify(data), dirty]), [before, true]);
    }
    // 準備欄の1行は、テストがあり、支援をまだ記録していない間だけ
    const hinted = change => page.evaluate(code => { new Function('data', code)(data); renderAll(); return new Promise(r => setTimeout(() => r(!prepareTutorial.hidden), 50)); }, change);
    assert.equal(await hinted(''), true);
    assert.equal(await hinted("data.interventions.push({ id: 'iv-x', studentId: data.students[0].id, date: '2026-10-01', tier: 2, title: '架空の支援', status: 'active' })"), false);
    assert.equal(await hinted('data.interventions = []; data.tests = []; data.scores = []'), false);
    // ---- 練習中は、枠で示した所だけが動き、ファイルを出し入れしない ----
    await page.setViewportSize({ width: 1366, height: 768 });
    const files = []; page.on('download', d => files.push(d.suggestedFilename())); page.on('filechooser', () => files.push('ファイルを選ぶ画面'));
    const told = page.locator('#tutorialHint'), off = async (selector, why) => { // 押しても何も起きず、理由だけを伝える
      const before = await page.evaluate(() => [JSON.stringify(data), tutorialCount.textContent, document.querySelectorAll('dialog[open]').length, document.querySelector('.tab-btn.is-active').dataset.tab]);
      await page.locator(selector).first().click();
      assert.match(await told.textContent(), why, selector);
      assert.deepEqual(await page.evaluate(() => [JSON.stringify(data), tutorialCount.textContent, document.querySelectorAll('dialog[open]').length, document.querySelector('.tab-btn.is-active').dataset.tab]), before, selector);
    };
    const only = /枠で示した所だけ/, onward = /「次へ」で進みましょう/;
    await beginSetup(); assert.equal(await page.locator('.manual-roster-alternative').isVisible(), false);
    assert.equal(await page.locator('#tutorialSheet').isVisible(), false);
    await page.locator('#initialTemplateBtn').click(); await finishedStep(); // 名簿用のExcelは、押すとできたことになる
    assert.match(await page.locator('#tutorialSheet').textContent(), /出席番号/); await off('#initialTemplateBtn', onward);
    await page.locator('#initialImportBtn').click(); await page.locator('#initialApplyBtn.tutorial-target').waitFor(); // 先に②を押しても続けられる
    await off('#initialTemplateBtn', only); await page.locator('#initialApplyBtn').click(); await finishedStep();
    await next.click(); assert.equal(await told.isVisible(), false);
    for (const id of ['#fileMenu > summary', '#helpMenu > summary', '[data-tab="overview"]', '#prepareMetricImportBtn', '#prepareTestTemplateBtn', '#inTest']) await off(id, only);
    await page.keyboard.press('ControlOrMeta+s'); assert.match(await told.textContent(), only);
    await page.locator('[data-tab="input"]').focus(); await page.keyboard.press('ArrowDown'); assert.equal(await page.evaluate(() => document.querySelector('.tab-btn.is-active').dataset.tab), 'input', 'キーボードでも同じ');
    await page.locator('#newTestTplBtn').click(); await finishedStep(); assert.equal(await told.isVisible(), false);
    await page.locator('#importTestBtn').click(); await page.locator('#appConfirmOk.tutorial-target').click(); await finishedStep();
    assert.match(await page.locator('#tutorialCount').textContent(), /準備編 4 \/ 5/);
    await off('#exportTemplateBtn', onward);
    await next.click(); await page.keyboard.press('ControlOrMeta+s'); await finishedStep(); assert.match(await done.textContent(), /ファイルは作っていません/);
    await next.click(); await page.locator('#tutorialContinue').click();
    // 支援編：見るだけの手順では生徒を押しても開かない。支援の記録は主役の生徒だけ
    await next.click(); await next.click(); await off('#rtiCards2 .rti-card', onward);
    for (let i = 0; i < 4; i++) await next.click();
    await page.locator('#meetingDiscussion').fill('架空の話し合い'); assert.equal(await page.locator('#meetingDiscussion').inputValue(), '架空の話し合い', '会議の記録は書き足せる');
    await next.click(); await off('#rtiCards2 .rti-card:not([data-sid="demo-student-015"])', only);
    await page.locator('#tutorialExample').click(); await page.locator('#ivForm [type="submit"]').click(); await finishedStep(); await page.waitForTimeout(100);
    // 見出しや注記は、上の帯で途中から切れない（帯の下から始まるか、帯の上まで隠れる）。グラフは下まで見える
    assert.deepEqual(await page.evaluate(() => {
      const top = document.querySelector('.app-header').getBoundingClientRect().bottom;
      return [...rtiProgressCard.children].filter(el => { const b = el.getBoundingClientRect(); return b.height && b.top < top - 1 && b.bottom > top + 1; }).map(el => el.id || el.className);
    }), []);
    assert.equal(await page.evaluate(() => rtiProgressChart.getBoundingClientRect().bottom <= tutorialPanel.getBoundingClientRect().top + 1), true);
    await next.click(); await page.locator('#saveBtn').click(); await finishedStep(); await off('[data-tab="overview"]', /「終わる」を押しましょう/);
    assert.deepEqual(files, []);
    // やめたら、ふだんどおりに動く
    await page.locator('#tutorialQuit').click(); await page.locator('[data-tab="overview"]').click(); assert.equal(await page.evaluate(() => document.querySelector('.tab-btn.is-active').dataset.tab), 'overview');
    await page.locator('#saveBtn').click(); await page.locator('dialog[open]').waitFor(); await page.keyboard.press('Escape');
    // 狭い画面でも、できたことと、動かない理由がすぐ見える
    for (const [width, height] of [[390, 844], [850, 700]]) {
      await page.setViewportSize({ width, height }); await beginSetup();
      const readable = selector => page.evaluate(sel => { const r = document.querySelector(sel).getBoundingClientRect(), nav = tutorialNav.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight && !(r.bottom > nav.top + 1 && r.right > nav.left && r.left < nav.right); }, selector);
      await page.locator('#initialTemplateBtn').click(); await finishedStep(); assert.equal(await readable('#tutorialDone'), true, `幅${width}：できたこと`);
      await next.click(); await next.click(); await page.locator('#importTestBtn').scrollIntoViewIfNeeded(); await page.locator('[data-tab="overview"]').click();
      assert.equal(await readable('#tutorialHint'), true, `幅${width}：動かない理由`);
    }
    // 幅の狭いパソコンでも、上の帯の名前とファイル名が重ならず、左の列のボタンが折り返さない
    for (const width of [1024, 1279, 1280]) {
      await page.setViewportSize({ width, height: 768 }); await beginSetup();
      await page.locator('#initialTemplateBtn').click(); await page.locator('#initialImportBtn').click(); await page.locator('#initialApplyBtn.tutorial-target').click(); await finishedStep();
      assert.deepEqual(await page.evaluate(() => {
        const a = document.querySelector('.app-name').getBoundingClientRect(), b = datasetName.getBoundingClientRect();
        return [a.right > b.left && b.top < a.bottom - 2, prepareToggleBtn.textContent, prepareToggleBtn.offsetHeight <= 46 && prepareToggleBtn.scrollWidth <= prepareToggleBtn.offsetWidth];
      }), [false, 'データの準備を閉じる', true], `幅${width}：上の帯と左の列`);
    }
    // 画面が開くときの動きの途中でも、案内が登録や記録の画面に重ならない（動きを減らす設定だと気づけない）
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    for (const [width, height] of [[1024, 768], [1366, 768], [1920, 1080]]) {
      await page.setViewportSize({ width, height }); await page.goto(parent.url());
      const overlaps = await page.evaluate(() => new Promise(resolve => {
        const bad = [], start = performance.now(), look = () => {
          const a = tutorialPanel.getBoundingClientRect(), b = setupDialog.getBoundingClientRect();
          if (setupDialog.open && a.width && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1) bad.push(Math.round(performance.now() - start));
          if (performance.now() - start < 600) requestAnimationFrame(look); else resolve(bad);
        };
        tutorialSetupBtn.click(); requestAnimationFrame(look);
      }));
      assert.deepEqual(overlaps, [], `幅${width}：開いた直後`);
    }
    await page.emulateMedia({ reducedMotion: 'reduce' });
    // 途中で自分の名簿を作ったら案内を終え、そのデータは練習用として扱わない
    await page.setViewportSize({ width: 1366, height: 768 }); await beginSetup();
    await page.evaluate(v => { applyJsonText(JSON.stringify(v), 'fictional-own.json', null); markDirty(); }, original);
    assert.deepEqual([await panel.isVisible(), await page.evaluate(() => [dirty, GD_TUTORIAL.isPractice(), data.name])], [false, [true, false, original.name]]);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
};
