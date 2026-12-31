'use strict';
/* チュートリアル：架空データを使い、本物の画面で案内する。
   準備編＝名簿の登録 → テストの取り込み → 保存。支援編＝点数を入れる → 教科部会で検討する → メモする → 支援を決めて記録する（1人の生徒の話）。
   自分から始めたときだけ動き、自分の成績データには触れない。
   Uses globals from script.js (data, ui, dirty, getScore, rebuildIndex, applyJsonText, renderAll, localDateString, updateSaveStatus, sortedStudents, activeDataToken), GD_INITIAL, GD_EXCEL and GD_MEETING. */
window.GD_TUTORIAL = (() => {
  const byId = id => document.getElementById(id);
  const cardOf = id => byId(id).closest('.card');
  // 話の主役は、サンプルの中で2年生になってから点数が下がっている生徒。最後の回だけを空けておき、同じ点数を入れてもらう
  const STUDENT_ID = 'demo-student-015', SCORE = 54;
  const MEMO = '架空生徒015さん、2年生になってから点数が下がっている。授業中の様子はどうか。';
  const POLICY = '授業の最初に、前回の内容を一緒に確認する。次のテストで変化を見る。';
  const SUPPORT = '授業の最初に、前回の内容を一緒に確認する';

  const blankCell = () => byId('scoreTableWrap').querySelector(`.cell-input[data-sid="${STUDENT_ID}"]`);
  const memoCard = () => document.querySelector('#meetingMemoList [data-action="paste"]')?.closest('article') || document.querySelector('.meeting-memos');
  const memoOpen = () => !byId('meetingMemoPanel').hidden;
  const supportCard = () => document.querySelector(`.rti-card[data-sid="${STUDENT_ID}"]`);
  const supportOpen = () => byId('ivDialog').open;
  const setupOpen = () => byId('setupDialog').open;
  // 準備編の架空の名簿と点数。点数は、数字・'欠'・''（未入力）の3通りを入れておく
  const ROSTER = [['A', 'あおい', 72], ['A', 'はると', 58], ['A', 'そら', ''], ['A', 'しろ', '欠'], ['B', 'みなと', 85], ['B', 'ひなた', 64], ['B', 'つむぎ', 91], ['B', 'れん', 47]]
    .map(([group, name, score], i) => ({ group, number: i % 4 + 1, name: `架空生徒 ${name}`, score }));
  const NEW_TEST = { id: 't-tutorial', name: '単元テスト1', subject: '英語', kind: 'unit', series: '', gradeYear: 2, date: '2026-04-24', maxScore: 100, domains: [], questions: [] };
  // 取り込みの確認の画面（ほかの確認には案内を出さない）
  const importConfirm = () => { const el = byId('appConfirmDialog'); return el?.open && byId('appConfirmOk').textContent === '取り込む' ? el : null; };
  const fill = (id, text) => {
    const field = byId(id);
    field.value = text;
    for (const type of ['input', 'change']) field.dispatchEvent(new Event(type, { bubbles: true }));
    field.focus({ preventScroll: true });
  };

  /* phase＝流れのどこか。target＝枠で示す場所。clear＝案内で隠さない範囲（なければ target）。view＝先に見せておく場所。
     enter＝画面の条件をそろえる。task＝やってみること（しなくても次へ進める）。example＝例文を入れるボタン。
     isDone＝できたかどうか。done＝できたときの言葉、doneTarget＝そのとき示す場所。press＝「枠の場所へ移動」で移る先（なければ枠の中の最初の操作）。
     host＝ほかを操作できなくする画面（ダイアログ）。開いている間は案内をその中へ移し、openTask（説明だけなら openNote）があれば言葉も替える。
     そこで閉じられても続けられるよう、task には開き直し方を書く。sheet＝Excelの中身の見本。 */
  const setupSteps = [
    { phase: '名簿の登録', title: '名簿用のExcelを用意する', tag: 'ここで発行', target: () => setupOpen() ? byId('initialTemplateBtn') : data ? byId('fileMenu').querySelector('summary') : byId('newBtnEmpty'), host: () => setupOpen() ? byId('setupDialog') : null,
      enter() { if (!setupOpen()) byId(data ? 'startFirstHeader' : 'newBtnEmpty').click(); },
      text: '最初の画面の「初めて使う」を押すと、名簿を登録する画面が開きます。①で名簿用のExcelを発行し、学年・クラス・出席番号・氏名を貼り付けて保存します。生徒IDは自動で付きます。',
      sheet: { caption: '「名簿入力」シートの見本', rows: [['学年', 'クラス', '出席番号', '氏名'], ...ROSTER.slice(0, 2).map(s => [2, s.group, s.number, s.name])] },
      task: () => `「${data ? 'ファイル」→「新しく作成' : '初めて使う'}」を押すと、名簿を登録する画面をもう一度開けます。`,
      openNote: '記入済みのExcelを用意してあります。発行しなくても「次へ」で進めます。' },
    { phase: '名簿の登録', title: '名簿を読み込んで登録する', host: () => setupOpen() ? byId('setupDialog') : null,
      target: () => !setupOpen() ? byId('newBtnEmpty') : byId(byId('initialApplyBtn').hidden ? 'initialImportBtn' : 'initialApplyBtn'),
      enter() { if (!finished.has(at) && !setupOpen()) byId('newBtnEmpty').click(); },
      text: '記入したExcelを②で読み込みます。すぐには登録されず、内容を確かめてから登録します。',
      task: '「初めて使う」を押すと、続きから始められます。',
      openTask: () => byId('initialApplyBtn').hidden ? '「② 記入したExcelを読み込む」を押してみましょう。練習用の名簿が入ります。' : '名簿を確かめて、「確認した内容で登録」を押しましょう。',
      isDone: () => isPractice(), done: `${ROSTER.length}名の名簿が入りました。名簿の登録は、最初の1回だけです。`, doneTarget: () => document.querySelector('.prepare-panel') },
    { phase: 'テストの登録', title: 'テスト用のExcelを用意する', tag: 'ここで発行', tab: 'input', block: 'center', narrowBlock: 'start', target: () => byId('newTestTplBtn'), clear: () => byId('newTestTplBtn').closest('.btn-group'),
      text: 'テストは「成績入力」で登録します。①のExcelには名簿が初めから入っているので、教科・テスト名・実施日と点数を入れて保存します。1つのExcelに10回分まで書けます。',
      sheet: { caption: '「テスト1」シートの見本（一部）', rows: [['クラス', '氏名', '点数'], ...ROSTER.slice(1, 4).map(s => [s.group, s.name, s.score])] },
      note: '記入済みのExcelを用意してあります。見本の空欄は未入力、「欠」は欠席です。' },
    { phase: 'テストの登録', title: '点数を取り込む', tab: 'input', block: 'center', host: importConfirm,
      target: () => importConfirm() ? byId('appConfirmOk') : byId('importTestBtn'), clear: () => importConfirm()?.querySelector('.dialog-form') || byId('importTestBtn').closest('.btn-group'),
      text: '記入したExcelを②で取り込みます。取り込む前に、テスト名や人数を確かめられます。',
      task: '「② 記入後に取込」を押してみましょう。練習用の点数が入ります。', openTask: '内容を確かめて、「取り込む」を押しましょう。',
      isDone: () => data.tests.length > 0,
      done: '点数が入りました。空欄の生徒は「未入力」のままで、0点にはなりません。直したいときは、この表に直接入力できます。', doneTarget: () => byId('scoreTableWrap').closest('.card') },
    { phase: '保存', title: '最後に保存する', tag: 'ここで保存', target: () => byId('saveBtn'),
      text: '名簿と点数は、「保存」を押すと1つのファイルに残ります。保存しないで閉じると消えます。次は、最初の画面の「保存したJSONを開く」から続けられます。',
      note: '保存しなくて大丈夫です。' },
  ];
  const supportSteps = [
    { phase: '成績入力', title: '点数を入れる', tab: 'input', block: 'end', narrowBlock: 'center', target: blankCell, clear: () => blankCell().closest('tr'),
      enter() { ui.inSubject = ui.inClass = 'all'; ui.inTest = practice.testId; },
      text: 'テストが終わったら、「成績入力」で点数を入れます。架空生徒015さんだけが空いています。空欄は「未入力」で、0点にはなりません。',
      task: `枠の中に ${SCORE} と入れて、Enter を押してみましょう。`,
      isDone: () => getScore(STUDENT_ID, practice.testId)?.total != null,
      done: '入りました。平均点もグラフも、支援の候補も、この点数で計算し直されます。' },
    { phase: '教科部会で検討', title: 'クラス全体を見る', tab: 'overview', target: () => cardOf('histChart'),
      enter() { ui.ovSubject = ui.ovClass = 'all'; ui.ovTest = practice.testId; },
      text: 'ここからは、英語科の教科部会で、画面を見ながら話し合うつもりで進めます。まず「概要」で、平均点だけでなく点数の散らばりを見ます。全体への手立てが要るのか、一部の生徒への支援が要るのかを考えます。' },
    { phase: '教科部会で検討', title: '支援の候補を見る', tab: 'rti', view: supportCard, target: () => document.querySelector('.rti-board'),
      enter() { ui.rtiSubject = ui.rtiClass = ui.rtiKind = 'all'; ui.rtiBasis = 'latest'; },
      text: '「支援（RTI）」では、得点率をもとに生徒を3つに分け、低い順に並べます。架空生徒015さんも、「補足的な支援」（Tier 2）に入りました。これは候補なので、ふだんの様子と合わせて先生方が判断します。' },
    { phase: '教科部会で検討', title: '1人の変化を確かめる', tab: 'trend', block: 'center', target: () => byId('studentList').querySelector(`[data-sid="${STUDENT_ID}"]`), clear: () => byId('studentList'),
      enter() { ui.trendClass = ui.trendKind = 'all'; ui.trendSearch = ''; byId('trendSearch').value = ''; if (!finished.has(at)) ui.trendSelected = new Set(); },
      text: '気になる生徒がいたら、「個人推移」でこれまでの変化を見ます。',
      task: '名簿から「架空生徒015」を選んでみましょう。',
      isDone: () => ui.trendSelected.has(STUDENT_ID),
      done: '1年生では60%台が中心でしたが、2年生では50%前後に下がっています。1回の点数だけでは気づきにくい変化です。', doneTarget: () => cardOf('trendChart') },
    { phase: 'メモ', title: '話し合いながらメモする', tab: 'trend', floating: true, narrowTop: true, view: () => cardOf('trendChart'),
      target: () => byId(memoOpen() ? 'meetingMemoPanel' : 'meetingMemoBtn'),
      enter() { ui.trendClass = ui.trendKind = 'all'; ui.trendSelected = new Set([STUDENT_ID]); },
      text: '気づいたことは、画面を見たままメモできます。日時と、見ていた画面や生徒の名前も自動で残ります。',
      task: '「メモ」を押して一言書き、「保存」を押してみましょう。', example: () => { if (!memoOpen()) byId('meetingMemoBtn').click(); fill('meetingMemoText', MEMO); },
      isDone: () => (data.meetingMemos || []).length > 0,
      done: 'メモを残せました。ほかの画面でも、同じように書きためられます。' },
    { phase: '会議の記録', title: 'メモを会議の記録にまとめる', tab: 'meeting', block: 'nearest', view: memoCard, target: () => memoCard()?.querySelector('[data-action="paste"]') || document.querySelector('.meeting-memos'), clear: memoCard,
      text: '書きためたメモは「会議の記録」に並びます。',
      task: '「記録に貼り付け」を押してみましょう。',
      isDone: () => (data.meetingRecords || []).some(r => r.memoIds.length),
      done: '「話し合ったこと・気づき」に入りました。会議名と参加者も書いておくと、あとで探しやすくなります。', doneTarget: () => byId('meetingDiscussion').closest('label') },
    { phase: '支援の決定', title: '支援の内容を決める', tab: 'meeting', target: () => byId('meetingPolicy').closest('label'),
      text: '話し合って決めたことを「今後の方針」に書きます。だれが、いつ、何をするかまで書くと、次の会議で振り返りやすくなります。',
      task: '方針を書いてみましょう。', example: () => fill('meetingPolicy', POLICY),
      isDone: () => (data.meetingRecords || []).some(r => r.policy.trim()),
      done: '会議の記録に入りました。記録は、あとから開いて直したり、印刷したりできます。' },
    { phase: '支援の記録', title: '生徒ごとの支援を記録する', tab: 'rti', block: 'center',
      target: () => supportOpen() ? byId('ivTitle').closest('label') : supportCard(), clear: () => supportOpen() ? byId('ivForm') : document.querySelector('.rti-col-2'), host: () => supportOpen() ? byId('ivDialog') : null,
      enter() { ui.rtiSubject = ui.rtiClass = ui.rtiKind = 'all'; ui.rtiBasis = 'latest'; },
      text: '決めた支援は、生徒ごとにも残します。始めたときの得点率が一緒に記録されるので、あとで変化を確かめられます。',
      task: '枠の「架空生徒015」を押し、支援の内容を書いて「記録する」を押してみましょう。', openTask: '支援の内容を書いて、「記録する」を押してみましょう。',
      example: () => { if (!supportOpen()) supportCard().click(); fill('ivTitle', SUPPORT); },
      isDone: () => data.interventions.length > 0,
      done: '支援の記録と、これまでの推移が並びました。横の線がTierの分かれ目（しきい値）、点線が支援を始めたときの得点率です。次のテストの点数を入れると、その後の変化がここに続きます。', doneTarget: () => byId('rtiProgressCard') },
    { phase: '保存', title: '最後に保存する', tag: 'ここで保存', target: () => byId('saveBtn'),
      text: '点数・メモ・会議の記録・支援の記録は、「保存」を押すと1つのファイルに残ります。保存しないで閉じると消えます。次は、最初の画面の「保存したJSONを開く」から続けられます。',
      note: '保存しなくて大丈夫です。' },
  ];

  // 自分のデータを開いているときは、別のタブ（#tutorial=…&tab=new）で始める。データはタブごとに別なので、元の画面には影響しない
  const asked = /^#tutorial=(setup|support)(&tab=new)?$/.exec(location.hash), inNewTab = !!asked?.[2];
  const BACK = '自分のデータは、元のタブに開いたままです。このタブを閉じると戻れます。';
  const courses = {
    setup: { name: '準備編', steps: setupSteps, title: 'これで、準備ができました',
      text: '次のテストからは、名簿の登録はいりません。テスト用のExcelを発行して、取り込むだけです。続けて支援編で、点数を見ながら話し合い、支援を記録するまでを試せます。' + (inNewTab ? BACK : '') },
    support: { name: '支援編', steps: supportSteps, title: 'これで、支援の記録までつながりました',
      text: '次の会議では、支援した生徒の変化を「支援（RTI）」で見ながら、続けるか、変えるかを話し合えます。' + (inNewTab ? BACK : '自分のクラスで始めるときは、まず名簿を登録します。') + 'くわしい使い方は、画面の上の「使い方」→「使い方ガイド」にあります。' },
  };
  let course = courses.support, steps = course.steps;
  let practice = null; // { token, testId }
  let at = -1;         // 今の手順。steps.length なら終わりの画面、-1 なら表示していない
  let finished = new Set();
  let starting = false, marked = null, lit = [], painting = false, painted = '';

  const panel = document.createElement('section');
  panel.className = 'tutorial-panel';
  panel.id = 'tutorialPanel';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-labelledby', 'tutorialTitle');
  const svg = (name, path) => `<svg class="${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
  const CHECK = '<path d="M5 12.5l4.5 4.5L19 7.5"/>';
  const ICONS = {
    '名簿の登録': '<circle cx="9" cy="8" r="3.5"/><path d="M3 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M16 5.2a3.5 3.5 0 0 1 0 5.6M18 14.2c1.8.8 3 2.5 3 4.8"/>',
    '成績入力': '<path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/>',
    '教科部会で検討': '<path d="M4 17l5-6 4 3 7-8"/><path d="M15 6h5v5"/>',
    'メモ': '<path d="M6 4h12v11l-5 5H6z"/><path d="M13 20v-5h5M9 9h6"/>',
    '会議の記録': '<path d="M5 5h14v11H11l-4 3.5V16H5z"/><path d="M9 9h6M9 12h4"/>',
    '支援の決定': '<circle cx="12" cy="12" r="8"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/>',
    '支援の記録': '<path d="M12 20s-7-4.4-7-9.4A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.6c0 5-7 9.4-7 9.4z"/>',
    '保存': '<path d="M12 4v10M8 10.5l4 4 4-4M5 19h14"/>',
  };
  ICONS['テストの登録'] = ICONS['成績入力'];
  panel.innerHTML = `<div class="tutorial-head"><p class="tutorial-count" id="tutorialCount"></p><button type="button" class="btn btn-sm" id="tutorialQuit">やめる</button></div>
    <div class="tutorial-progress" id="tutorialProgress" aria-hidden="true"></div>
    <div class="tutorial-body"><div class="tutorial-main">
    <div class="tutorial-title"><span class="tutorial-icon" id="tutorialIcon" aria-hidden="true"></span><h2 id="tutorialTitle" tabindex="-1"></h2></div>
    <p id="tutorialText"></p>
    <ul class="tutorial-summary" id="tutorialSummary" aria-label="たどった流れ"></ul>
    </div><div class="tutorial-side">
    <table class="tutorial-sheet" id="tutorialSheet"><caption></caption><tbody></tbody></table>
    <p class="tutorial-task" id="tutorialTask"></p>
    <button type="button" class="btn btn-ghost btn-sm" id="tutorialExample">例文を入れる</button>
    <p class="tutorial-done" id="tutorialDone" role="status"></p>
    </div>
    <div class="tutorial-actions" id="tutorialNav"><button type="button" class="btn btn-ghost btn-sm" id="tutorialShow">枠の場所へ移動</button><span class="tutorial-move"><button type="button" class="btn btn-ghost btn-sm" id="tutorialBack">戻る</button><button type="button" class="btn btn-primary btn-sm" id="tutorialNext">次へ</button></span></div>
    <div class="tutorial-actions" id="tutorialEnd"><button type="button" class="btn btn-primary btn-sm" id="tutorialContinue">続けて支援編へ</button><button type="button" class="btn btn-primary btn-sm" id="tutorialOwn">自分のクラスで始める</button><button type="button" class="btn btn-ghost btn-sm" id="tutorialStay">もう少し触ってみる</button><button type="button" class="btn btn-ghost btn-sm" id="tutorialHome">最初の画面に戻る</button></div>
    </div>`;
  document.body.append(panel);

  // 練習中だと分かるように、いちばん上に帯を出し続ける。広い画面では、流れのどこにいるかも並べる
  const bar = document.createElement('section');
  bar.className = 'tutorial-bar'; bar.id = 'tutorialBar'; bar.hidden = true;
  bar.setAttribute('aria-label', 'チュートリアルの進み具合');
  bar.innerHTML = '<strong class="tutorial-badge">練習中</strong><span class="tutorial-course" id="tutorialCourse"></span><ol class="tutorial-route" id="tutorialRoute"></ol><span class="tutorial-fake">架空のデータです</span>';
  document.body.prepend(bar);

  // 画面を囲む枠と、見る場所だけを明るく残す幕と、「ここを押す」の札。操作のじゃまはしない（クリックは下の画面に届く）
  const layer = document.createElement('div');
  layer.className = 'tutorial-layer'; layer.id = 'tutorialLayer'; layer.hidden = true;
  layer.setAttribute('aria-hidden', 'true');
  layer.innerHTML = '<svg class="tutorial-dim" width="100%" height="100%"><mask id="tutorialHoles"><rect width="100%" height="100%" fill="white"/><rect rx="10" fill="black"/><rect rx="10" fill="black"/></mask><rect width="100%" height="100%" mask="url(#tutorialHoles)"/></svg><span class="tutorial-tag"></span>';
  document.body.append(layer);
  const dim = layer.querySelector('.tutorial-dim'), tag = layer.querySelector('.tutorial-tag'), holes = [...layer.querySelectorAll('mask rect')].slice(1);

  const TITLE = document.title;
  let supportSeen = false;

  const isPractice = () => !!practice && practice.token === activeDataToken;
  const setText = (id, text) => { byId(id).textContent = text || ''; byId(id).hidden = !text; };

  // サンプルの写し。点数を直接入れられるように最後の回を合計点だけにし、主役の1人分を空ける
  function practiceData() {
    const copy = JSON.parse(JSON.stringify(window.GRADE_DASHBOARD_SAMPLE));
    const test = copy.tests.at(-1);
    test.questions = []; test.domains = [];
    copy.scores = copy.scores.filter(r => !(r.testId === test.id && r.studentId === STUDENT_ID));
    for (const r of copy.scores) if (r.testId === test.id) { r.questions = {}; r.domains = {}; }
    copy.meetingMemos = []; copy.meetingRecords = []; copy.interventions = [];
    return { copy, testId: test.id };
  }
  const rosterBook = () => {
    const wb = window.GD_INITIAL.createTemplate(XLSX);
    XLSX.utils.sheet_add_aoa(wb.Sheets['名簿入力'], ROSTER.map(s => [2, s.group, s.number, s.name]), { origin: 'A10' });
    return wb;
  };
  const scoreOfNew = id => { const score = ROSTER.find(s => s.name === data.students.find(x => x.id === id).name)?.score ?? ''; return score === '' ? null : score === '欠' ? { absent: true } : { total: score }; };
  const testBook = () => window.GD_EXCEL.testTemplate(XLSX, sortedStudents(), { test: NEW_TEST, scoreOf: scoreOfNew }, { format: 'total' });
  // 練習では、ファイルを選ぶ画面の代わりに記入済みのExcelを渡す。その先の読み取りと確認は本物と同じ
  function choosePracticeFile(inputId, wb, name) {
    const files = new DataTransfer(), input = byId(inputId);
    files.items.add(new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], name));
    input.files = files.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  document.addEventListener('click', event => {
    if (at < 0 || course !== courses.setup) return;
    const id = event.target.closest?.('button')?.id;
    if (id === 'initialImportBtn' && at === 0) show(1); // 先に②を押したら、読み込む手順へ進める
    if (id === 'initialImportBtn') choosePracticeFile('initialXlsxInput', rosterBook(), '練習用の名簿.xlsx');
    else if (['importTestBtn', 'prepareTestImportBtn'].includes(id) && isPractice()) choosePracticeFile('testXlsxInput', testBook(), '練習用のテスト.xlsx');
    else return;
    event.preventDefault(); event.stopPropagation();
  }, true);

  // 操作せずに次へ進んでも話がつながるように、名簿・点数・メモだけは代わりに入れておく
  function catchUp() {
    if (course === courses.setup) {
      if (at > 1 && !isPractice()) { openPractice(window.GD_INITIAL.planWorkbook(rosterBook(), XLSX).dataset); finished.add(1); }
      if (at > 3 && !data.tests.length) {
        data.tests.push(JSON.parse(JSON.stringify(NEW_TEST)));
        for (const s of data.students) { const score = scoreOfNew(s.id); if (score) data.scores.push({ studentId: s.id, testId: NEW_TEST.id, total: null, domains: {}, questions: {}, ...score }); }
        ui.inTest = NEW_TEST.id; rebuildIndex(); renderAll(); finished.add(3);
      }
      return;
    }
    if (!isPractice()) return;
    if (at > 0 && !steps[0].isDone()) {
      data.scores = data.scores.filter(r => !(r.studentId === STUDENT_ID && r.testId === practice.testId));
      data.scores.push({ studentId: STUDENT_ID, testId: practice.testId, total: SCORE, domains: {}, questions: {} });
      rebuildIndex(); finished.add(0);
    }
    const memoStep = steps.findIndex(step => step.phase === 'メモ');
    if (at > memoStep && !steps[memoStep].isDone()) {
      window.GD_MEETING.createMemo(data, { text: MEMO, tab: 'trend', context: '個人推移／教科：英語／生徒：架空生徒015' }, new Date().toISOString(), 'mm-tutorial');
      finished.add(memoStep);
    }
  }

  // 左の列が上に並ぶ幅では、案内を四隅に置くと見る場所や操作に重なるので、画面の下いっぱいに置く
  const isCompact = () => innerWidth < 1024;
  const dockHeight = () => panel.dataset.corner === 'dock' ? panel.offsetHeight : 0;
  const hostOf = () => steps[at]?.host?.() || null;
  // 枠が見えている間は「枠の場所へ移動」を出さない（キーボードで順に移ったときだけ現れる）
  const watchTarget = () => new IntersectionObserver(entries => {
    const { intersectionRatio, intersectionRect } = entries.at(-1);
    byId('tutorialShow').classList.toggle('is-near', intersectionRatio >= 0.5 || intersectionRect.height >= 200);
  }, { rootMargin: `0px 0px ${-dockHeight()}px 0px`, threshold: [0, 0.25, 0.5, 0.75, 1] });
  let seen = { disconnect() {} };
  function mark(el, block, clear) {
    marked?.classList.remove('tutorial-target');
    marked = el || null;
    const also = clear || (steps[at]?.floating ? steps[at].view() : null);
    lit = marked ? [marked, ...(also && also !== marked ? [also] : [])].map(litArea) : [];
    seen.disconnect();
    if (!marked) return;
    marked.classList.add('tutorial-target');
    const bring = () => { steps[at].view?.()?.scrollIntoView({ block: 'start' }); if (block !== 'none') marked.scrollIntoView({ block: block || 'start', inline: 'nearest' }); };
    bring();
    placePanel();
    if (dockHeight()) { // 案内を下に置いたぶん、見える所を上へずらす。グラフが隠れるときは、見出しよりグラフを見せる
      bring();
      const chart = marked.querySelector('.chart'), box = chart?.getBoundingClientRect();
      if (chart && innerHeight - dockHeight() - box.top < box.height * 0.7) chart.scrollIntoView({ block: 'end' });
    }
    seen = watchTarget(); seen.observe(marked);
  }
  // 上に残る帯（練習中の帯と、保存などの帯）の下の端
  const topEdge = el => { const header = document.querySelector('.app-header'); return Math.max(bar.getBoundingClientRect().bottom, hostOf() || header.contains(el) ? 0 : header.getBoundingClientRect().bottom); };
  // 中で送れる欄や、上に残る帯からはみ出した分を除いた、いま見えている範囲
  const litArea = el => {
    const boxes = [];
    for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) if (getComputedStyle(up).overflow !== 'visible') boxes.push(up);
    return { el, boxes };
  };
  function visibleRect({ el, boxes }) {
    const r = el.getBoundingClientRect(), seenRect = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    for (const box of [...boxes.map(b => b.getBoundingClientRect()), { left: 0, top: topEdge(el), right: innerWidth, bottom: innerHeight }]) {
      seenRect.left = Math.max(seenRect.left, box.left); seenRect.right = Math.min(seenRect.right, box.right);
      seenRect.top = Math.max(seenRect.top, box.top); seenRect.bottom = Math.min(seenRect.bottom, box.bottom);
    }
    return seenRect.right - seenRect.left > 2 && seenRect.bottom - seenRect.top > 2 ? seenRect : null;
  }
  function tagText() {
    const step = steps[at];
    if (!step || !marked) return '';
    if (finished.has(at)) return step.doneTarget ? 'ここを見る' : '';
    if (marked.matches('input, textarea') || marked.querySelector('textarea, input[type="text"], input:not([type])')) return 'ここに入力';
    return (!step.host || hostOf()) && step.tag || (step.task ? 'ここを押す' : 'ここを見る');
  }
  // 札を置く場所に、文字や操作するものがどれだけあるか
  function covered(left, top) {
    const width = tag.offsetWidth, height = tag.offsetHeight, found = new Set();
    for (let x = left + 2; x < left + width; x += 10) for (const y of [top + 2, top + height / 2, top + height - 2]) found.add(document.elementFromPoint(x, y));
    found.delete(null);
    let area = 0;
    for (const el of found) {
      const control = panel.contains(el) ? panel : el.closest('button:not(.rti-card), input, select, textarea, summary, canvas');
      const solid = control === marked && !marked.matches('.btn') ? null : control;
      const range = document.createRange();
      const rects = solid ? [solid.getBoundingClientRect()] : [...el.childNodes].filter(node => node.nodeType === Node.TEXT_NODE && node.data.trim()).flatMap(node => { range.selectNodeContents(node); return [...range.getClientRects()]; });
      const weight = solid?.matches('canvas') ? 0.1 : 1; // グラフは余白が多い
      for (const r of rects) area += weight * Math.max(0, Math.min(r.right, left + width) - Math.max(r.left, left)) * Math.max(0, Math.min(r.bottom, top + height) - Math.max(r.top, top));
    }
    return area;
  }
  // 札は、まわりの文字にいちばん重ならない所へ置く。上下が空いていなければ、横か、枠の線の上に置く
  function placeTag(target, top, bottom) {
    const width = tag.offsetWidth, height = tag.offsetHeight, clamp = x => Math.max(8, Math.min(x, innerWidth - width - 8));
    const [start, end, middle] = [clamp(target.left), clamp(target.right - width), (target.top + target.bottom - height) / 2];
    const line = Math.max(top, target.top - 5 - height / 2); // 上の枠線の上
    const above = [['above', start, target.top - height - 14], ['above', end, target.top - height - 14]];
    const below = [['below', start, target.bottom + 14], ['below', end, target.bottom + 14]];
    const edge = [['edge', clamp(target.left + 16), line], ['edge', clamp(target.right - width - 16), line], ['edge', clamp((target.left + target.right - width) / 2), line]];
    const beside = [['right', target.right + 14, middle], ['left', target.left - width - 14, middle]];
    // 名簿の行のように上下も詰まっている所では、行の中の空いた所にも置く
    const within = marked.matches('.btn, input, summary') ? [] : [0.5, 0.6, 0.7].map(part => ['edge', clamp(target.left + (target.right - target.left) * part - width / 2), middle]);
    const spots = marked.matches('.btn') ? [...below, ...above, ...beside, ...edge]
      : [...above, ...below, ...(target.bottom - target.top > 100 ? edge : [...beside, ...edge, ...within])];
    let best = null;
    for (const [side, x, y] of spots) {
      if (x < 8 || x + width > innerWidth - 8 || y < top || y + height > bottom) continue;
      const area = covered(x, y);
      if (!best || area < best.area) best = { side, x, y, area };
      if (!area) break;
    }
    best ||= { side: 'edge', x: start, y: Math.max(top, target.top - height) };
    tag.dataset.side = best.side;
    tag.classList.toggle('is-end', best.x === end && end !== start);
    tag.style.left = `${best.x}px`;
    tag.style.top = `${best.y}px`;
  }
  // 送ったり表示が変わったりしても、幕の明るい所と札がついていくようにする
  function paint() {
    if (at < 0) { painting = false; layer.hidden = true; painted = ''; return; }
    requestAnimationFrame(paint);
    const end = !steps[at], hosted = layer.parentElement !== document.body;
    const rects = lit.map(visibleRect), target = marked ? rects[0] : null, text = target ? tagText() : '';
    const state = JSON.stringify([end, hosted, rects, text, innerWidth, innerHeight, panel.dataset.corner, panel.offsetHeight]);
    if (state === painted) return;
    painted = state;
    dim.style.display = !hosted && (end || rects.some(Boolean)) ? '' : 'none';
    holes.forEach((hole, i) => {
      const r = rects[i];
      for (const [name, value] of Object.entries(r ? { x: r.left - 8, y: r.top - 8, width: r.right - r.left + 16, height: r.bottom - r.top + 16 } : { x: 0, y: 0, width: 0, height: 0 })) hole.setAttribute(name, value);
    });
    tag.hidden = !text;
    if (!text) return;
    tag.textContent = text;
    placeTag(target, topEdge(marked) + 4, innerHeight - dockHeight() - 4);
  }
  // 示している場所に重ならない隅へ置く。空いた隅がなければ、下いっぱいに置く。
  // ほかを操作できなくする画面が開いている間は、その横（横に並ばない幅では、その画面のいちばん上）に置き、確定のボタンを隠さない
  function placePanel() {
    if (panel.hidden || !marked) return;
    panel.dataset.corner = pickCorner();
    document.documentElement.style.setProperty('--tutorial-dock', `${dockHeight()}px`);
  }
  function pickCorner() {
    if (panel.parentElement !== document.body) return innerWidth < 800 ? 'inline' : 'beside';
    if (isCompact()) return steps[at].narrowTop ? 'top' : 'dock';
    const areas = lit.map(({ el }) => el.getBoundingClientRect());
    let best = null;
    for (const corner of ['bottom-right', 'bottom-left', 'top-right', 'top-left']) {
      panel.dataset.corner = corner;
      const box = panel.getBoundingClientRect();
      const overlap = areas.reduce((sum, r) => sum + Math.max(0, Math.min(box.right, r.right) - Math.max(box.left, r.left)) * Math.max(0, Math.min(box.bottom, r.bottom) - Math.max(box.top, r.top)), 0);
      if (!overlap) return corner;
      if (!best || overlap < best.overlap) best = { corner, overlap };
    }
    return steps[at].floating ? best.corner : 'dock'; // メモ欄は右下に出るので、下には置かない
  }
  function showTask() {
    const step = steps[at], hosted = !!hostOf(), told = hosted && (step.openTask || step.openNote) || step.task || step.note;
    setText('tutorialTask', finished.has(at) ? '' : typeof told === 'function' ? told() : told);
    byId('tutorialTask').classList.toggle('is-note', !step.task || hosted && !!step.openNote);
  }
  function markStep() {
    const step = steps[at], done = finished.has(at) && step.doneTarget;
    // 横に並ばない幅の名簿の登録では、まず上の説明から読めるようにする（枠へは「枠の場所へ移動」で進む）
    const readFirst = innerWidth < 800 && setupOpen() && byId('initialApplyBtn').hidden;
    if (readFirst) byId('setupDialog').scrollTop = 0;
    showTask();
    mark(done ? step.doneTarget() : step.target(), step.floating ? 'none' : hostOf() ? (readFirst ? 'none' : 'nearest') : done ? 'start' : isCompact() && step.narrowBlock || step.block, done ? null : step.clear?.());
  }
  function openStepScreen() {
    const step = steps[at];
    step.enter?.();
    if (step.tab) { if (step.enter) renderAll(); document.querySelector(`[data-tab="${step.tab}"]`).click(); }
    markStep();
  }
  // 手順を移るとき、開いたままのメモ欄や支援・名簿・確認の画面を片付ける
  function tidy(index = -1) {
    if (setupOpen() && !(course === courses.setup && (index === 0 || index === 1 && !finished.has(1)))) byId('setupDialog').close();
    if (importConfirm()) byId('appConfirmCancel').click();
    if (supportOpen()) byId('ivDialog').close();
    if (memoOpen()) { if (isPractice()) byId('meetingMemoText').value = ''; byId('meetingMemoMinimize').click(); }
  }
  function showSheet(sheet) {
    const table = byId('tutorialSheet');
    table.hidden = !sheet;
    table.tBodies[0].replaceChildren();
    if (!sheet) return;
    table.caption.textContent = sheet.caption;
    sheet.rows.forEach((values, i) => {
      const row = table.tBodies[0].insertRow();
      for (const value of values) { const cell = document.createElement(i ? 'td' : 'th'); if (!i) cell.scope = 'col'; cell.textContent = value; row.append(cell); }
    });
  }
  // 帯の道のりと、案内の中の進み具合・印
  function showProgress(end) {
    const phases = [...new Set(steps.map(step => step.phase))], now = end ? phases.length : phases.indexOf(steps[at].phase);
    const item = (phase, i) => {
      const li = document.createElement('li');
      li.innerHTML = i < now ? svg('tutorial-check', CHECK) : '';
      li.append(phase);
      if (i < now) li.className = 'is-done';
      if (i === now) li.setAttribute('aria-current', 'step');
      return li;
    };
    byId('tutorialCourse').textContent = `チュートリアル ${course.name}`;
    byId('tutorialRoute').replaceChildren(...phases.map(item));
    byId('tutorialSummary').hidden = !end;
    byId('tutorialSummary').replaceChildren(...(end ? phases.map(item) : []));
    byId('tutorialProgress').replaceChildren(...steps.map((_, i) => { const part = document.createElement('span'); part.className = i < at ? 'is-done' : i === at ? 'is-now' : ''; return part; }));
    byId('tutorialIcon').innerHTML = svg('', end ? CHECK : ICONS[steps[at].phase]);
    panel.classList.toggle('is-end', end);
  }
  function show(index) {
    tidy(index);
    at = index;
    catchUp();
    const step = steps[at], end = !step, isDone = finished.has(at);
    if (panel.hidden) panel.classList.add('is-entering');
    panel.hidden = bar.hidden = layer.hidden = false;
    showProgress(end);
    if (!painting) { painting = true; requestAnimationFrame(paint); }
    document.body.classList.add('tutorial-open');
    document.body.classList.toggle('tutorial-top', !!step?.narrowTop);
    window.GD_NOTIFY.clearNotice();
    document.body.classList.toggle('tutorial-setup', course === courses.setup); // 取り込みのお知らせは、同じことを案内の中で伝える
    byId('tutorialNav').hidden = end;
    byId('tutorialEnd').hidden = !end;
    if (end && course === courses.support) supportSeen = true;
    byId('tutorialQuit').hidden = end;
    setText('tutorialCount', end ? `チュートリアル　${course.name}` : `${course.name} ${at + 1} / ${steps.length}　${step.phase}`);
    byId('tutorialTitle').textContent = (end ? course : step).title;
    setText('tutorialText', (end ? course : step).text);
    showSheet(step?.sheet);
    byId('tutorialContinue').hidden = course !== courses.setup;
    byId('tutorialOwn').className = `btn btn-sm ${course === courses.setup ? 'btn-ghost' : 'btn-primary'}`;
    if (end) setText('tutorialTask', '');
    byId('tutorialExample').hidden = end || isDone || !step.example;
    byId('tutorialDone').textContent = isDone ? step.done : '';
    byId('tutorialBack').disabled = at === 0;
    byId('tutorialNext').textContent = at === steps.length - 1 ? '終わる' : '次へ';
    if (end) { mark(null); panel.dataset.corner = 'center'; document.documentElement.style.removeProperty('--tutorial-dock'); } else openStepScreen();
    byId('tutorialTitle').focus({ preventScroll: true });
  }
  // 画面側の処理が終わってから、できたかどうかを確かめる
  function check() {
    const step = steps[at];
    if (!step?.isDone || finished.has(at) || !isPractice() || !step.isDone()) return;
    if (step.host?.()) return; // 登録や取り込みの画面が閉じてから
    finished.add(at);
    setText('tutorialTask', '');
    byId('tutorialExample').hidden = true;
    byId('tutorialDone').textContent = step.done;
    if (step.doneTarget) markStep(); else placePanel();
  }
  const later = action => () => setTimeout(() => { if (at >= 0) action(); }, 0);
  // 練習で入れたものは残さなくてよいので、閉じるときに「未保存」と言われないようにする
  // 案内を終えても練習用のデータが残っている間は、そのことと次の行き先を示す。タブの名前でも見分けられるようにする
  function showPractice() {
    byId('practiceBar').hidden = at >= 0 || !isPractice();
    byId('practiceSupport').textContent = supportSeen ? '② 支援編をもう一度' : '② 支援編へ';
    document.title = at >= 0 || isPractice() ? `練習用｜${TITLE}` : TITLE;
  }
  function forgetPracticeChanges() { if (isPractice()) { dirty = false; updateSaveStatus(); } }
  function close() {
    if (at < 0) return;
    tidy();
    at = -1;
    mark(null);
    panel.hidden = bar.hidden = true;
    document.documentElement.style.removeProperty('--tutorial-dock');
    window.GD_NOTIFY.clearNotice();
    document.body.classList.remove('tutorial-open', 'tutorial-top', 'tutorial-setup');
    forgetPracticeChanges();
    showPractice();
  }
  function leave() { close(); (data ? document.querySelector('.tab-btn.is-active') : byId(course === courses.setup ? 'tutorialSetupBtn' : 'tutorialBtn')).focus(); if (data) scrollTo(0, 0); } // 次の行き先を示す帯が見えるように、先頭へ戻す

  function openPractice(dataset, testId) {
    starting = true;
    dataset.name = '練習用（すべて架空のデータ）';
    try {
      if (!applyJsonText(JSON.stringify(dataset), '練習用データ.json', null)) return false;
    } finally { starting = false; }
    practice = { testId, token: activeDataToken };
    return true;
  }
  function start(name) {
    if (name === 'support') { const { copy, testId } = practiceData(); if (!openPractice(copy, testId)) return false; }
    course = courses[name]; steps = course.steps;
    finished = new Set();
    show(0);
    showPractice();
    return true;
  }
  // 途中で別のデータが開かれたら案内を終える。準備編で練習用の名簿を登録したときだけは、続ける
  function loaded() {
    if (starting) return;
    if (at < 0) return showPractice();
    if (course === courses.setup && data.students.length === ROSTER.length && data.students.every((s, i) => s.name === ROSTER[i].name)) {
      data.name = '練習用（すべて架空のデータ）';
      practice = { token: activeDataToken };
    } else close();
  }

  const begin = name => () => {
    try { if (start(name)) return; } catch (_) { close(); }
    byId('loadStatus').textContent = 'チュートリアルを開けませんでした。ZIPをすべて展開し直してからお試しください。';
  };
  byId('tutorialSetupBtn').onclick = begin('setup');
  byId('tutorialBtn').onclick = byId('tutorialContinue').onclick = byId('practiceSupport').onclick = begin('support');
  // 「使い方」から：データがないときと練習中は同じタブで始める。自分のデータがあるときは、リンクのまま別のタブで開く
  for (const [id, name] of [['helpSetup', 'setup'], ['helpSupport', 'support']]) byId(id).addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || (data && !isPractice())) return;
    event.preventDefault();
    if (name === 'support' || !data) return begin(name)();
    close(); forgetPracticeChanges(); // 準備編は名簿のない所から始めるので、開き直す
    reopen(`#tutorial=setup${inNewTab ? '&tab=new' : ''}`);
  });
  byId('helpMenu').querySelector('summary').addEventListener('click', () => { byId('helpNote').hidden = !data || isPractice(); });
  function reopen(hash) { history.replaceState(null, '', location.pathname + location.search + hash); location.reload(); }
  byId('tutorialNext').onclick = () => show(at + 1);
  byId('tutorialBack').onclick = () => show(at - 1);
  byId('tutorialExample').onclick = () => steps[at].example();
  byId('tutorialShow').onclick = () => {
    if (hostOf()) markStep(); else openStepScreen();
    if (!marked) return;
    if (hostOf()) marked.scrollIntoView({ block: 'center' });
    const field = 'select, input, textarea, button, summary'; // キーボードでも、枠の中の操作へすぐ移れるようにする
    // 見るだけの手順や、できたあとは、枠そのものへ移る
    const to = marked.matches(field) ? marked : steps[at].task && !finished.has(at) ? marked.querySelector(field) : null;
    if (!to) marked.tabIndex = -1;
    (to || marked).focus({ preventScroll: true });
  };
  byId('tutorialQuit').onclick = leave;
  byId('tutorialStay').onclick = leave;
  byId('tutorialOwn').onclick = byId('practiceOwn').onclick = () => {
    close(); forgetPracticeChanges();
    if (!inNewTab) return byId('startFirstHeader').click();
    window.close(); // 閉じられないブラウザでは、画面が残るので手で閉じてもらう
    setTimeout(() => showNotice('このタブを、ブラウザのタブの「×」で閉じてください。自分のデータは、元のタブに開いたままです。', { title: '元のタブに戻ります' }), 300);
  };
  if (inNewTab) { byId('tutorialOwn').textContent = byId('practiceOwn').textContent = 'このタブを閉じる'; byId('tutorialHome').hidden = true; }
  byId('tutorialHome').onclick = byId('startScreenBtn').onclick = () => { close(); forgetPracticeChanges(); reopen(''); };
  // Esc は、手前に開いているもの（名簿・確認・支援の画面、メモ欄、メニュー）だけを閉じる。何も開いていなければ、チュートリアルをやめる
  document.addEventListener('keydown', event => {
    if (at < 0 || event.key !== 'Escape' || event.defaultPrevented || event.isComposing || document.querySelector('dialog:modal')) return;
    if (!memoOpen() && event.target.matches('input, select, textarea')) return; // 入力の途中では、やめない
    event.preventDefault();
    if (memoOpen()) byId('meetingMemoMinimize').click(); else leave();
  });

  for (const type of ['click', 'change', 'submit']) document.addEventListener(type, later(check));
  // メモ欄が開いたら、枠と案内をメモ欄に合わせる
  new MutationObserver(later(() => { if (steps[at]?.floating) markStep(); })).observe(byId('meetingMemoPanel'), { attributes: true, attributeFilter: ['hidden'] });
  // 支援・名簿・取り込みの確認の画面はほかを操作できなくするので、開いている間は案内をその中へ移す
  function moveToHost() {
    const host = hostOf() || document.body;
    if (panel.parentElement !== host) { if (host === document.body) host.append(panel); else host.prepend(panel); host.append(layer); }
  }
  new MutationObserver(changes => {
    if (at < 0 || !changes.some(change => change.target.matches('dialog'))) return;
    moveToHost();
    if (steps[at]?.host) markStep(); else placePanel();
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
  new MutationObserver(() => { if (at >= 0 && setupOpen()) markStep(); }).observe(byId('initialApplyBtn'), { attributes: true, attributeFilter: ['hidden'] });
  document.addEventListener('animationend', event => { if (at >= 0 && event.target.matches?.('dialog')) placePanel(); });
  panel.addEventListener('animationend', () => panel.classList.remove('is-entering'));
  window.addEventListener('resize', placePanel);

  if (asked) {
    if (!inNewTab) history.replaceState(null, '', location.pathname + location.search); // 読み込み直したときに、また始まらないように
    document.addEventListener('DOMContentLoaded', begin(asked[1]), { once: true }); // ほかの部品の準備が済んでから始める
  }
  return Object.freeze({ isPractice, loaded });
})();
