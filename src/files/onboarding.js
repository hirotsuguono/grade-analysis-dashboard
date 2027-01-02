'use strict';

(() => {
  const byId = id => document.getElementById(id);
  // Uses the app's confirmation dialog through script.js; falls back to confirm() when it is not loaded.
  const confirmThenSafe = (text, options, proceed) => typeof confirmThen === 'function'
    ? confirmThen(text, options, proceed) : (confirm(text) ? proceed() : undefined);
  let pending = null;

  function openSetup() {
    pending = null;
    byId('initialPreview').hidden = true;
    byId('initialPreview').replaceChildren();
    byId('initialApplyBtn').hidden = true;
    byId('initialApplyBtn').disabled = true;
    byId('initialXlsxInput').value = '';
    byId('setupDialog').showModal();
  }
  byId('newBtnEmpty').onclick = openSetup;
  byId('startFirstHeader').onclick = openSetup;
  byId('setupCancelBtn').onclick = () => byId('setupDialog').close();
  byId('manualRosterBtn').onclick = () => {
    byId('setupDialog').close();
    byId('newDialog').showModal();
  };
  byId('initialTemplateBtn').onclick = async () => {
    const button = byId('initialTemplateBtn'); button.disabled = true;
    try {
      const workbook = window.GD_INITIAL.createTemplate(XLSX);
      await window.GD_EXCEL.download(workbook, '名簿登録テンプレート.xlsx');
      showMessage('「名簿入力」シートの10行目から、黄色のA〜D列に学年（1〜3）・クラス（組のみ）・出席番号・氏名を入力します。生徒IDは自動発行します。\n教科・テスト・点数は名簿登録後に別のExcelで追加します。\n\n保存したら「② 記入したExcelを読み込む」で選んでください。', { title: '名簿用Excelをダウンロードしました', tone: 'info' });
    } catch (error) {
      alert('Excelを発行できませんでした。配布ZIPを展開し直してからお試しください。\n' + error.message);
    } finally { button.disabled = false; }
  };
  byId('initialImportBtn').onclick = () => byId('initialXlsxInput').click();

  function paragraph(text, parent) {
    const el = document.createElement('p');
    el.textContent = text;
    parent.append(el);
  }
  function showPlan(plan) {
    const preview = byId('initialPreview');
    preview.replaceChildren();
    preview.hidden = false;
    const errors = plan.errors || [];
    preview.classList.toggle('is-error', errors.length > 0);
    const title = document.createElement('h3');
    title.textContent = errors.length ? 'まだ登録していません。Excelを確認してください' : '登録内容を確認してください';
    preview.append(title);
    if (errors.length) {
      const list = document.createElement('ul');
      errors.slice(0, 12).forEach(message => {
        const li = document.createElement('li');
        li.textContent = message;
        list.append(li);
      });
      preview.append(list);
      if (errors.length > 12) paragraph(`ほか ${errors.length - 12}件あります。`, preview);
    } else {
      const d = plan.dataset;
      paragraph(`データ名：${d.name} ／ 生徒 ${d.students.length}名 ／ ${new Set(d.students.map(s => s.className)).size}クラス`, preview);
      const scores = d.scores.filter(r => !r.absent && r.total != null).length;
      const absent = d.scores.filter(r => r.absent).length;
      if (d.tests.length) {
        paragraph(`初回テスト：${d.tests[0].name}（${d.tests[0].subject}・${d.tests[0].maxScore}点満点）`, preview);
        paragraph(`点数 ${scores}名 ／ 欠席 ${absent}名 ／ 未入力 ${d.students.length - scores - absent}名。空欄は0点にしません。`, preview);
      } else {
        paragraph('名簿だけを登録します。テストや点数は作成しません。登録後に名簿入りExcelを発行して追加できます。', preview);
      }
      (plan.warnings || []).forEach(message => paragraph(message, preview));
      const wrap = document.createElement('div');
      wrap.className = 'table-wrap';
      const table = document.createElement('table');
      const heading = table.createTHead().insertRow();
      for (const label of ['学年', 'クラス', '出席番号', '氏名']) {
        const th = document.createElement('th'); th.scope = 'col'; th.textContent = label; heading.append(th);
      }
      const body = table.createTBody();
      d.students.slice(0, 10).forEach(student => {
        const row = body.insertRow();
        const parts = window.GD_IMPORT.splitClassName(student.className);
        [parts.grade, parts.className, student.number, student.name].forEach(value => { row.insertCell().textContent = String(value); });
      });
      wrap.append(table); preview.append(wrap);
      if (d.students.length > 10) paragraph('名簿の先頭10名を表示しています。', preview);
      paragraph('内容が正しければ「確認した内容で登録」を押してください。まだ現在のデータは変更していません。', preview);
    }
    byId('initialApplyBtn').hidden = errors.length > 0;
    byId('initialApplyBtn').disabled = errors.length > 0;
  }
  byId('initialXlsxInput').onchange = async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    pending = null;
    try {
      const workbook = await window.GD_IMPORT.readWorkbook(file, XLSX);
      const plan = window.GD_INITIAL.planWorkbook(workbook, XLSX);
      showPlan(plan);
      if (!plan.errors.length) pending = plan;
    } catch (error) {
      showPlan({ errors: [error.message || 'Excelを読み込めませんでした。初回登録用テンプレートを使い、.xlsx形式で保存してから選び直してください。'] });
    }
  };
  byId('initialApplyBtn').onclick = () => {
    if (!pending?.dataset) return;
    const plan = pending;
    const start = () => {
      if (pending !== plan) return;
      applyJsonText(JSON.stringify(plan.dataset), 'seiseki-data.json', null);
      markDirty();
      pending = null;
      byId('setupDialog').close();
      document.querySelector('[data-tab="overview"]').click();
      updatePrepare();
      byId('prepareTitle').tabIndex = -1;
      byId('prepareTitle').focus();
    };
    if (!data || window.GD_TUTORIAL?.isPractice()) return start(); // 練習用の架空データは、置き換えてよい
    return confirmThenSafe('今開いているデータを置き換えて、新しい名簿を登録します。\n必要な変更は先に「保存」でファイルに保存してください。\n\n確認した名簿で新しく始めますか？',
      { title: '今のデータを置き換えますか？', okLabel: '置き換えて登録', tone: 'warning' }, start);
  };

  function selectTab(name) { document.querySelector(`[data-tab="${name}"]`).click(); }
  byId('prepareTestTemplateBtn').onclick = () => { if (data) { selectTab('input'); issueNewTestTemplate(); } };
  byId('prepareTestImportBtn').onclick = () => { if (data) { selectTab('input'); byId('testXlsxInput').click(); } };
  byId('prepareMetricTemplateBtn').onclick = () => { if (data) { selectTab('metrics'); showMetricView('input'); issueMetricTemplate(); } };
  byId('prepareMetricImportBtn').onclick = () => { if (data) { selectTab('metrics'); showMetricView('input'); byId('metricXlsxInput').click(); } };
  byId('prepareAnalyzeBtn').onclick = () => { if (data) selectTab(data.tests.length ? 'overview' : 'metrics'); };

  // 準備欄の折りたたみ。テストもアンケートもないデータは手順を見せるため開き、それ以外は前回の選択（なければたたむ）に従う。
  const PREPARE_KEY = 'grade-dashboard-prepare-panel';
  function setPrepareOpen(open) {
    byId('prepareBody').hidden = !open;
    document.querySelector('.prepare-panel').classList.toggle('is-collapsed', !open);
    byId('prepareToggleBtn').setAttribute('aria-expanded', String(open));
    byId('prepareToggleBtn').textContent = open ? 'データの準備を閉じる' : 'データを追加';
  }
  byId('prepareToggleBtn').onclick = () => {
    const open = byId('prepareBody').hidden;
    setPrepareOpen(open);
    if (open) window.scrollTo(0, 0); // 準備欄は本文の先頭に出る
    try { localStorage.setItem(PREPARE_KEY, open ? 'open' : 'closed'); } catch (_) { /* Storage is optional. */ }
  };
  // データを開いたときだけ決める。取込などの作業中に勝手に閉じない。
  window.GD_PREPARE = { loaded() {
    let saved = null;
    try { saved = localStorage.getItem(PREPARE_KEY); } catch (_) { /* Storage is optional. */ }
    setPrepareOpen((!data.tests.length && !data.metrics.length) || saved === 'open');
  } };

  // 色だけに頼らず、「完了」「いまここ」の文字と印でも進み具合を示す。監視の対象なので、変わったときだけ書き換える。
  function setStep(id, state) {
    const step = byId(id);
    if (step.dataset.state === state) return;
    step.dataset.state = state;
    if (state === 'current') step.setAttribute('aria-current', 'step'); else step.removeAttribute('aria-current');
    step.querySelector('.step-state').textContent = { complete: '完了', current: 'いまここ' }[state] || '';
  }

  function updatePrepare() {
    if (!data) return;
    const count = data.students.length;
    const tests = data.tests.length;
    const metrics = data.metrics.length;
    const text = `登録済み：生徒 ${count}名 ／ テスト ${tests}回 ／ アンケートなど ${metrics}項目`;
    if (byId('prepareStatus').textContent !== text) byId('prepareStatus').textContent = text;
    const added = tests + metrics > 0;
    byId('prepareRoster').hidden = count > 0;
    setStep('prepareStep1', count > 0 ? 'complete' : 'current');
    setStep('prepareStep2', added ? 'complete' : count > 0 ? 'current' : 'upcoming');
    setStep('prepareStep3', added ? 'current' : 'upcoming');
    ['prepareTestTemplateBtn', 'prepareTestImportBtn', 'prepareMetricTemplateBtn', 'prepareMetricImportBtn'].forEach(id => { byId(id).disabled = count === 0; });
    byId('prepareAnalyzeBtn').disabled = !tests && !metrics;
    // テストが入り、まだ支援を記録していない間だけ、次の流れを練習できることを伝える
    byId('prepareTutorial').hidden = !tests || data.interventions.length > 0 || !!window.GD_TUTORIAL?.isPractice();
  }
  new MutationObserver(updatePrepare).observe(document.body, { childList: true, subtree: true });
  updatePrepare();
  // 起動処理と同梱の主要資産が揃った場合だけ、HTML内の復旧案内を閉じます。
  if (document.documentElement.dataset.dashboardInitialized === 'true'
      && document.documentElement.dataset.accessibilityInitialized === 'true'
      && window.echarts && window.XLSX && window.ExcelJS && window.GD_EXCEL && window.GD_IMPORT && window.GD_INITIAL
      && window.GRADE_DASHBOARD_SAMPLE && window.GD_TEACHING && window.GD_PAIRED && window.GD_CLASSIFICATION && window.GD_TUTORIAL
      && window.GD_CLASSIFICATION_EDITOR && document.documentElement.dataset.classificationEditorInitialized === 'true'
      && document.documentElement.dataset.teachingNotesInitialized === 'true'
      && getComputedStyle(document.documentElement).getPropertyValue('--dashboard-style-loaded').trim() === '1') {
    byId('startupHelp').hidden = true;
  }
})();
