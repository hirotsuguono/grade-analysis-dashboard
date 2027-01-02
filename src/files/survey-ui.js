/* Survey workspace. All file reads and charts stay in this browser. */
(function (root) {
  'use strict';
  const byId = id => document.getElementById(id);
  const names = {
    distribution: '回答・得点の分布', summary: '教科の平均', conditionalMean: '回答別の教科平均', crossTab: '回答と教科のクロス表',
    public: '公立', national: '国立', private: '私立', all: '国公私立合計', unknown: '未確認',
    elementary: '小学校', lowerSecondary: '中学校', upperSecondary: '高等学校',
    student: '生徒', school: '学校', percent: '%', points: '点', irtScore: 'IRTスコア', percentagePoint: 'ポイント',
    observed: '', unentered: '未入力', noResponse: '無回答', notApplicable: '対象外', notAssigned: '未出題',
    invalid: '無効回答', notParticipating: '調査不参加', notProvided: '未提供', suppressed: '秘匿',
    count: '人数', aggregateCount: '人数で入力', aggregatePercent: '割合で入力', individual: '個人別に入力',
  };
  // 色は script.js の共通の決まりを使う（あとから読み込まれるので、描くときに参照する）。
  // 自校はテラコッタ、比較先は灰色で、どの表を選んでも変えない。
  const optionColor = index => root.GD_CHART.palette[index % root.GD_CHART.palette.length];
  const barStyle = (stat, ref) => ({ color: stat === ref ? root.GD_CHART.reference : root.GD_CHART.own });
  let host = null, knownToken = null, knownRole = null, knownData = null, request = 0;
  let officialPending = null, schoolPending = null, undoToken = null, waveId = '', groupKey = '', referenceId = '';
  let selectedReferences = new Set(), waveModes = new Map(), instance = null, ready = false;
  let workflowStep = 'official', participantGrade = null;
  let csvReady = false, csvFiles = [], csvSample = false, csvPending = null, csvRequest = 0, csvTimer = null;
  const templateModes = { count: 'aggregateCount', percent: 'aggregatePercent', individual: 'individual' };

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined && text !== null) node.textContent = String(text);
    if (className) node.className = className;
    return node;
  }
  function paragraph(parent, text, className) { parent.append(element('p', text, className)); }
  function notify(text, error) {
    byId('surveyStatus').textContent = text || '';
    byId('surveyStatus').classList.toggle('is-error', !!error);
  }
  const surveys = () => host?.getData()?.surveys || root.GD_SURVEY?.empty?.() || { schemaVersion: 1, sources: [], instruments: [], references: [], waves: [] };
  const currentWave = () => surveys().waves.find(wave => wave.id === waveId) || null;
  const display = value => names[value] || value || '未確認';
  const stamp = () => new Date().toISOString();
  const freshId = prefix => prefix + '-' + (root.crypto?.randomUUID?.() || Date.now() + '-' + Math.random().toString(16).slice(2));
  const usable = (data, ref) => instrument(data, ref.instrumentId)?.definitionStatus !== 'codesOnly';
  function hasPublicQuestions(data) {
    return root.GD_SURVEY_STATE.getAvailableReferences(data).some(ref => ref.ownership === 'public' && ref.type === 'distribution' && usable(data, ref));
  }
  const benchmarkKey = (data, ref) => {
    const item = instrument(data, ref.instrumentId);
    return JSON.stringify([item.year, item.schoolLevel, item.grade, item.respondent, ref.geography.level, ref.geography.code, ref.geography.label, ref.ownership]);
  };
  function canVisit(step, available) {
    const data = surveys();
    if (step === 'official') return true;
    if (step === 'school') return !!currentWave() || (available || root.GD_SURVEY_STATE.getAvailableReferences(data)).some(ref => usable(data, ref));
    return step === 'compare' && !!data.references.length;
  }
  function showStep(step, focus = true) {
    if (!ready || !canVisit(step)) return;
    clearPreviews(); workflowStep = step; notify(''); render();
    if (focus) byId({ official: 'surveyOfficialTitle', school: 'surveyWaveTitle', compare: 'surveyImportTitle' }[step]).focus();
  }
  function renderWorkflow(available) {
    const data = surveys(), wave = currentWave(), complete = available.some(ref => usable(data, ref));
    if (!canVisit(workflowStep, available)) workflowStep = 'official';
    document.querySelectorAll('[data-survey-panel]').forEach(panel => { panel.hidden = panel.dataset.surveyPanel !== workflowStep; });
    document.querySelectorAll('[data-survey-go]').forEach(button => {
      button.disabled = !ready || !canVisit(button.dataset.surveyGo, available);
      if (button.closest('.survey-workflow')) {
        const step = button.dataset.surveyGo;
        const done = step !== workflowStep && (step === 'official' && complete || step === 'school' && !!wave);
        button.classList.toggle('is-complete', done);
        const marker = button.querySelector('.survey-step-number');
        marker.setAttribute('aria-hidden', 'true');
        marker.textContent = done ? '✓' : { official: '1', school: '2', compare: '3' }[step];
        if (button.dataset.surveyGo === workflowStep) button.setAttribute('aria-current', 'step');
        else button.removeAttribute('aria-current');
      }
    });
    renderOfficialControls(complete);
    byId('surveySavedContext').hidden = !data.waves.length && (!undoToken || workflowStep !== 'official');
    byId('surveyWaveSelect').closest('label').hidden = !data.waves.length;
    byId('surveyWaveContext').hidden = !data.waves.length;
    byId('surveyImportTitle').textContent = !wave ? '全国の結果' : wave.results.length ? '自校と全国の結果' : '記入したExcelを読み込む';
    const waiting = !!wave && !wave.results.length;
    const schoolImport = byId('surveySchoolImport'), nationalPreview = byId('surveyNationalPreviewBtn');
    schoolImport.hidden = !wave;
    schoolImport.querySelector('summary').hidden = waiting;
    if (waiting) schoolImport.open = true;
    else nationalPreview.setAttribute('aria-expanded', 'false');
    nationalPreview.hidden = !waiting;
    const previewOpen = nationalPreview.getAttribute('aria-expanded') === 'true';
    nationalPreview.textContent = previewOpen ? '全国値を閉じる' : '選んだ質問の全国値を見る';
    byId('surveyComparisonWorkspace').hidden = !data.references.length || (waiting && !previewOpen);
  }
  function renderOfficialControls(complete) {
    const data = surveys(), savedReaders = new Set(data.sources.map(s => s.reader?.id));
    const pendingReaders = new Set(officialPending?.files.map(entry => entry.reader) || []);
    const cards = document.querySelectorAll('[data-survey-reader]');
    for (const card of cards) {
      const reader = card.dataset.surveyReader;
      const status = pendingReaders.has(reader) ? '読み取り済み' : savedReaders.has(reader) ? '追加済み' : '';
      card.classList.toggle('is-ready', !!status);
      card.querySelector('.survey-file-action').textContent = status ? '✓ ' + status : 'ダウンロード ↗';
    }
    const missing = [...cards].filter(card => !card.classList.contains('is-ready'));
    byId('surveyOfficialPickerLabel').textContent = missing.length === 1 ? missing[0].querySelector('strong').textContent + 'のExcelを選ぶ' : '公式Excelを選ぶ';
    byId('surveyOfficialClearBtn').hidden = !officialPending;
    byId('surveyToSchoolBtn').hidden = !complete || !!officialPending;
    byId('surveyViewOfficialBtn').hidden = !data.references.length || !!officialPending;
    byId('surveyOfficialApplyBtn').textContent = missing.length ? '選択した資料を追加' : 'この資料で質問を選ぶ →';
    return missing.length === 0;
  }
  const numeric = value => typeof value === 'number' && Number.isFinite(value);
  function number(value, signed, digits = 2, fixed = false) {
    if (!numeric(value)) return '—';
    const rounded = roundTo(value, digits);
    return (signed && rounded > 0 ? '+' : '') + (Object.is(rounded, -0) ? 0 : rounded).toLocaleString('ja-JP', { minimumFractionDigits: fixed ? digits : 0, maximumFractionDigits: digits });
  }
  // 割合は自校・比較先とも小数第1位（四捨五入）でそろえ、グラフの値・ツールチップ・表を一致させる。
  function roundTo(value, digits) { const scale = 10 ** digits; return Math.round((value + Math.sign(value) * Number.EPSILON) * scale) / scale; }
  const percentDigits = 1;
  const percentText = (value, signed) => number(value, signed, percentDigits, true);
  const chartPercent = value => numeric(value) ? roundTo(value, percentDigits) : null;
  const legendStyle = { bottom: 4, type: 'scroll', itemGap: 18, textStyle: { width: 240, overflow: 'truncate' } };
  const percentTooltip = { valueFormatter: value => numeric(value) ? percentText(value) + '%' : '—' };
  // 平均正答率（%）は割合と同じ小数第1位、IRTスコアなど他の尺度は小数第2位で表示する。
  const meanDigits = scale => scale?.kind === 'percentCorrect' ? percentDigits : 2;
  const meanText = (value, digits, signed) => number(value, signed, digits, digits === percentDigits);
  const meanTooltip = digits => ({ valueFormatter: value => numeric(value) ? meanText(value, digits) : '—' });
  // 差は、表に並べた丸め後の2つの値から求め、見えている数字同士の差と一致させる。比較できない（計算済みの差がない）ときは表示しない。
  function shownDifference(left, right, digits, computed) {
    if (!numeric(computed)) return null;
    return numeric(left) && numeric(right) ? roundTo(roundTo(left, digits) - roundTo(right, digits), digits) : computed;
  }
  // 区間ごとに丸めた積み上げ棒は合計が100を少し超えることがあるため、軸の上限を合計に合わせ、目盛りは整数だけ表示する。
  const stackedPercentAxis = { type: 'value', min: 0, max: value => Math.max(100, value.max), name: '%', axisLabel: { formatter: value => Number.isInteger(value) ? String(value) : '' } };
  function cellText(cell, suffix, digits = 2) {
    return cell?.status === 'observed' && numeric(cell.value) ? meanText(cell.value, digits) + (suffix || '') : display(cell?.status || 'notProvided');
  }
  const observed = cell => cell?.status === 'observed' && numeric(cell.value) ? cell.value : null;
  const instrument = (data, id) => data.instruments.find(item => item.id === id);
  const source = (data, id) => data.sources.find(item => item.id === id);
  const categories = item => item?.scale?.kind === 'irtBand' ? item.scale.bands : item?.options || [];
  const categoryLabel = (item, code) => categories(item).find(option => option.code === code)?.label || code;
  function labelForReference(data, ref) {
    const item = instrument(data, ref.instrumentId), subject = instrument(data, ref.subjectInstrumentId);
    return [item?.code, item?.text, subject ? subject.text : null, display(ref.type), ref.geography.label, display(ref.ownership)].filter(Boolean).join(' ／ ');
  }
  function dataTable(parent, headers, rows, caption) {
    const table = element('table');
    if (caption) table.append(element('caption', caption));
    const head = table.createTHead().insertRow();
    headers.forEach(text => { const th = element('th', text); th.scope = 'col'; head.append(th); });
    const body = table.createTBody();
    rows.forEach(cells => {
      const row = body.insertRow();
      cells.forEach((text, index) => {
        const cell = element(index === 0 ? 'th' : 'td', text);
        if (!index) cell.scope = 'row';
        if (headers[index]?.startsWith('差')) cell.className = 'survey-difference';
        row.append(cell);
      });
    });
    parent.append(table);
    return table;
  }
  function messages(parent, values) {
    if (!values?.length) return;
    const list = element('ul');
    values.forEach(value => list.append(element('li', typeof value === 'string' ? value : value.message)));
    parent.append(list);
  }
  function definitionList(parent, rows) {
    const dl = element('dl');
    rows.forEach(([label, value]) => { dl.append(element('dt', label), element('dd', value)); });
    parent.append(dl);
  }
  function clearChart() {
    if (instance) instance.clear();
    byId('surveyChart').hidden = true;
  }
  function clearPreviews() {
    request++;
    byId('surveyWaveFields').disabled = false;
    officialPending = null; schoolPending = null;
    byId('surveyOfficialClearBtn').hidden = true;
    for (const prefix of ['Official', 'School']) {
      byId('survey' + prefix + 'Preview').replaceChildren();
      byId('survey' + prefix + 'Preview').hidden = true;
      byId('survey' + prefix + 'ApplyBtn').hidden = true;
      byId('survey' + prefix + 'ApplyBtn').disabled = true;
    }
    byId('surveyModeSwitchLabel').hidden = true;
    byId('surveyModeSwitch').checked = false;
    byId('surveyClearConfirmLabel').hidden = true;
    byId('surveyClearConfirm').checked = false;
    byId('surveyOfficialOpenBtn').disabled = !ready;
    byId('surveyBundledBtn').disabled = !ready || !bundledSurvey();
    byId('surveyTemplateBtn').disabled = !ready || !currentWave();
    byId('surveySchoolOpenBtn').disabled = !ready || !currentWave();
  }
  function contextChanged() {
    if (!host) return;
    const token = host.getDataToken(), role = host.getRole(), data = host.getData();
    if (token === knownToken && role === knownRole && data === knownData) return;
    const switched = token !== knownToken || data !== knownData;
    knownToken = token; knownRole = role; knownData = data;
    clearPreviews();
    if (switched) {
      undoToken = null; selectedReferences = new Set(); waveModes = new Map(); groupKey = ''; referenceId = ''; participantGrade = null;
      resetCsv();
      waveId = data?.surveys?.waves?.at(-1)?.id || '';
      const wave = data?.surveys?.waves?.at(-1);
      workflowStep = wave ? 'compare' : ready && hasPublicQuestions(surveys()) ? 'school' : 'official';
      byId('surveyNationalPreviewBtn').setAttribute('aria-expanded', 'false');
      byId('surveySchoolImport').open = !!wave && !wave.results.length;
      byId('surveyWaveSettings').open = byId('surveyReferenceOptions').open = byId('surveyTemplateCard').open = false;
      byId('surveyWaveLabel').value = ''; byId('surveyWaveDate').value = '';
      byId('surveyWaveSchoolLabel').value = '自校'; byId('surveyWaveOwnership').value = 'public';
      byId('surveyAdministration').value = 'local';
      const inputKind = (data?.students || []).some(s => s.enrollmentStatus !== 'graduated') ? 'individual' : 'aggregate';
      document.querySelector('[data-survey-input-kind="' + inputKind + '"]').checked = true;
      byId('surveyParticipantScope').replaceChildren();
      byId('surveyWaveSearch').value = ''; byId('surveyQuestionSearch').value = '';
      byId('surveyTypeFilter').value = 'all'; byId('surveySchoolLabel').value = '自校';
      byId('surveySchoolOwnership').value = 'public'; byId('surveyAggregateMode').value = 'count'; byId('surveyTemplateMode').value = 'count';
      byId('surveyTemplateScope').value = 'all';
      byId('surveyBenchmarkGroup').replaceChildren(); byId('surveyWavePurpose').value = 'distribution';
      notify(''); clearChart();
    }
  }
  function capture() { return { request: ++request, data: host.getData(), token: host.getDataToken(), role: host.getRole(), waveId }; }
  function stillCurrent(ticket, checkWave) {
    return ticket.request === request && ticket.data === host.getData() && ticket.token === host.getDataToken() && ticket.role === host.getRole() && (!checkWave || ticket.waveId === waveId);
  }
  function commit(next, undo) {
    const errors = root.GD_SURVEY.validate(next);
    if (errors.length) throw new Error(errors.join('\n'));
    const previousUndo = undoToken;
    undoToken = undo || null;
    clearPreviews();
    try { host.commitSurveys(next); }
    catch (error) { undoToken = previousUndo; throw error; }
  }
  function previewError(target, error) {
    target.replaceChildren(element('h4', 'まだ反映していません'));
    target.classList.add('is-error'); target.hidden = false;
    messages(target, Array.isArray(error) ? error : [error?.message || 'ファイルを読み込めませんでした。']);
  }
  function summaryText(summary) {
    return '追加 ' + (summary.added || 0) + '件 ／ 更新 ' + (summary.updated || 0) + '件 ／ 変更なし ' + (summary.unchanged || 0) + '件';
  }
  async function readOfficial(files) {
    if (!ready || workflowStep !== 'official' || !host.getData() || !files.length || byId('surveyOfficialOpenBtn').disabled) return;
    const previous = officialPending, ticket = capture(), open = byId('surveyOfficialOpenBtn'), apply = byId('surveyOfficialApplyBtn'), bundled = byId('surveyBundledBtn');
    open.disabled = apply.disabled = bundled.disabled = true;
    notify('公式Excelを読み取っています…');
    try {
      const options = { XLSX: root.XLSX, importedAt: stamp() };
      let parsed = await root.GD_SURVEY_IMPORT.parseOfficialFiles(files, options);
      if (!stillCurrent(ticket)) return;
      const incoming = parsed.candidate.sources.map((item, i) => ({ reader: item.reader.id, file: files[i] }));
      const retained = (previous?.files || []).filter(entry => !incoming.some(next => next.reader === entry.reader));
      const batch = retained.concat(incoming);
      if (retained.length) parsed = await root.GD_SURVEY_IMPORT.parseOfficialFiles(batch.map(entry => entry.file), options);
      if (!stillCurrent(ticket)) return;
      const plan = root.GD_SURVEY_STATE.prepareReferences(surveys(), parsed.candidate);
      const preview = byId('surveyOfficialPreview');
      const details = element('details');
      details.append(element('summary', '読み取った資料（' + batch.length + '件）'));
      const wrap = element('div', undefined, 'table-wrap');
      dataTable(wrap, ['ファイル', '対象', '表'], parsed.candidate.sources.map(item => {
        const refs = parsed.candidate.references.filter(ref => ref.sourceId === item.id);
        const targets = refs.map(ref => {
          const definition = instrument(parsed.candidate, ref.instrumentId);
          return definition.year + '年度・' + display(definition.schoolLevel) + '・' + ref.geography.label + '・' + display(ref.ownership);
        });
        return [item.fileName || item.title, [...new Set(targets)].join('、'), refs.length + '件'];
      }));
      details.append(wrap);
      messages(details, parsed.warnings);
      preview.replaceChildren(details); preview.hidden = false; preview.classList.remove('is-error');
      officialPending = { ticket, plan, files: batch };
      apply.hidden = false; apply.disabled = false;
      notify('');
      if (renderOfficialControls()) apply.focus();
    } catch (error) {
      if (!stillCurrent(ticket)) return;
      if (previous) {
        officialPending = { ...previous, ticket };
        apply.disabled = false;
        notify('追加できませんでした。' + error.message + ' 先に選んだ資料は読み取り済みです。', true);
      } else {
        previewError(byId('surveyOfficialPreview'), error); notify('公式Excelを追加できませんでした。', true);
      }
    } finally { if (stillCurrent(ticket)) { open.disabled = false; bundled.disabled = !bundledSurvey(); } }
  }
  // The bundled official Excel files are the publisher's bytes, unchanged, so they go through the same
  // importer as a manual upload and produce the same source fingerprints.
  const bundledSurvey = () => Array.isArray(root.GD_BUNDLED_SURVEYS) ? root.GD_BUNDLED_SURVEYS[0] || null : null;
  function bundledFiles(survey) {
    return survey.files.map(file => {
      const text = atob(file.base64.join('')), bytes = new Uint8Array(text.length);
      for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
      return { fileName: file.fileName, bytes: bytes.buffer };
    });
  }
  function readBundled() {
    const survey = bundledSurvey();
    if (!survey || byId('surveyBundledBtn').disabled) return;
    try { readOfficial(bundledFiles(survey)); }
    catch (_) { notify('収録済みの資料を読み込めませんでした。公式サイトからダウンロードして読み込んでください。', true); }
  }
  function applyOfficial() {
    if (!officialPending || !stillCurrent(officialPending.ticket)) { clearPreviews(); render(); notify('公式Excelを選び直してください。', true); return; }
    try {
      const result = root.GD_SURVEY_STATE.apply(surveys(), officialPending.plan);
      commit(result.surveys, result.undo);
      if (hasPublicQuestions(surveys())) showStep('school');
      notify('公式資料を追加しました。' + (result.summary.promoted ? '選択肢の文言を補いました。' : ''));
    } catch (error) { notify(error.message, true); }
  }
  function renderWaveGroups(available) {
    const data = surveys(), select = byId('surveyBenchmarkGroup'), previous = select.value, grouped = new Map();
    for (const ref of available) if (!grouped.has(benchmarkKey(data, ref))) grouped.set(benchmarkKey(data, ref), ref);
    select.replaceChildren();
    for (const [key, ref] of grouped) {
      const item = instrument(data, ref.instrumentId), option = element('option', [item.year ? item.year + '年度' : '年度未確認', display(item.schoolLevel), item.grade ? item.grade + '年' : '学年未確認', ref.geography.label, display(ref.ownership)].join(' ／ '));
      if (item.grade && item.schoolLevel !== 'unknown') option.dataset.grade = String(item.grade);
      option.value = key; select.append(option);
    }
    if (grouped.has(previous)) select.value = previous;
    else select.value = [...grouped].find(([, ref]) => ref.ownership === 'public')?.[0] || grouped.keys().next().value || '';
    const types = new Set(available.filter(ref => benchmarkKey(data, ref) === select.value).map(ref => ref.type)), purpose = byId('surveyWavePurpose');
    for (const option of purpose.options) option.disabled = option.value !== 'all' && !types.has(option.value);
    if (purpose.selectedOptions[0]?.disabled) purpose.value = [...purpose.options].find(option => !option.disabled)?.value || 'all';
  }
  function filteredWaveReferences(available) {
    const data = surveys(), query = byId('surveyWaveSearch').value.trim().toLocaleLowerCase('ja-JP');
    const group = byId('surveyBenchmarkGroup').value, purpose = byId('surveyWavePurpose').value;
    return (available || root.GD_SURVEY_STATE.getAvailableReferences(data)).filter(ref => benchmarkKey(data, ref) === group && (purpose === 'all' || ref.type === purpose) &&
      (!query || labelForReference(data, ref).toLocaleLowerCase('ja-JP').includes(query)));
  }
  function renderWaveItems(available) {
    const data = surveys(), list = byId('surveyWaveItems'); list.replaceChildren();
    available ||= root.GD_SURVEY_STATE.getAvailableReferences(data);
    renderWaveGroups(available);
    const availableIds = new Set(available.filter(ref => usable(data, ref)).map(ref => ref.id));
    selectedReferences = new Set([...selectedReferences].filter(id => availableIds.has(id)));
    const refs = filteredWaveReferences(available);
    const purpose = byId('surveyWavePurpose');
    byId('surveyReferenceSummary').textContent = (byId('surveyBenchmarkGroup').selectedOptions[0]?.textContent || '比較先') + ' ・ ' + (purpose.selectedOptions[0]?.textContent || '表示する項目');
    refs.forEach(ref => {
      const item = instrument(data, ref.instrumentId), label = element('label'), check = element('input'); check.type = 'checkbox';
      check.value = ref.id; check.checked = selectedReferences.has(ref.id);
      check.disabled = !usable(data, ref);
      for (const [key, value] of [['autocomplete', 'off'], ['spellcheck', 'false'], ['translate', 'no']]) check.setAttribute(key, value);
      const text = element('span', (item?.code ? item.code + '　' : '') + (item?.text || '質問・教科'));
      if (ref.subjectInstrumentId || purpose.value === 'all') text.append(element('small', [display(ref.type), instrument(data, ref.subjectInstrumentId)?.text].filter(Boolean).join(' ／ ')));
      if (item?.schoolAvailability === 'notReturned' && byId('surveyAdministration').value === 'official') text.append(element('small', '公式実施では学校への返却対象外です。'));
      if (check.disabled) text.append(element('small', '選択肢を未確認です。①で対応する公式資料を追加してください。'));
      label.append(check, text); list.append(label);
      check.addEventListener('change', () => { if (check.checked) selectedReferences.add(ref.id); else selectedReferences.delete(ref.id); updateSelectionCount(); });
    });
    if (!refs.length) paragraph(list, data.references.length ? '条件に合う質問・教科はありません。' : '公式資料を追加すると、ここから選べます。', 'survey-small');
    byId('surveySelectVisibleBtn').disabled = !refs.some(ref => usable(data, ref));
    updateSelectionCount();
  }
  function updateSelectionCount() {
    byId('surveySelectedCount').textContent = selectedReferences.size + '件選択';
    byId('surveyClearSelectionBtn').disabled = !selectedReferences.size;
    updateModeNote();
  }
  function rosterParticipants() {
    return (host.getData()?.students || []).filter(student => student.enrollmentStatus !== 'graduated').map(student => {
      const parts = root.GD_IMPORT?.splitClassName(student.className || ''), explicit = /^(\d{1,2})年/.exec(student.className || '');
      const grade = parts?.grade ? Number(parts.grade) : explicit ? Number(explicit[1]) : null;
      return { id: student.id, name: student.name || null, grade: Number.isInteger(grade) && grade >= 1 && grade <= 12 ? grade : null,
        className: student.className || null, number: student.number === '' || student.number == null ? null : String(student.number) };
    });
  }
  function selectedGrade() {
    const data = surveys(), definitions = [...selectedReferences].map(id => data.references.find(ref => ref.id === id))
      .filter(Boolean).map(ref => instrument(data, ref.instrumentId));
    if (!definitions.length) return Number(byId('surveyBenchmarkGroup').selectedOptions[0]?.dataset.grade) || null;
    if (definitions.some(item => !item?.grade || item.schoolLevel === 'unknown')) return null;
    const groups = new Set(definitions.map(item => item.schoolLevel + ':' + item.grade));
    return groups.size === 1 ? definitions[0].grade : null;
  }
  function participantSnapshot(values = rosterParticipants(), grade = selectedGrade()) {
    const scope = byId('surveyParticipantScope').value;
    if (scope === 'matching') return values.filter(person => person.grade === grade);
    if (scope === 'all') return values;
    if (scope.startsWith('class:')) return values.filter(person => (person.className || '') === scope.slice(6));
    return [];
  }
  function updateModeNote() {
    const individual = byId('surveyIndividualMode').checked, csvMode = byId('surveyCsvMode').checked;
    byId('surveyParticipantControls').hidden = !individual;
    byId('surveyAggregateModeLabel').hidden = individual || csvMode;
    byId('surveyCsvControls').hidden = !csvMode;
    byId('surveyIssueTitle').textContent = csvMode ? '配布されたCSVを取り込む' : '入力用Excel';
    byId('surveyCreateWaveBtn').textContent = csvMode ? 'CSVの結果を反映して比較' : individual ? '名簿入りExcelを作成' : '集計用Excelを作成';
    byId('surveyCreateWaveBtn').disabled = !ready || !selectedReferences.size || csvMode;
    if (csvMode) { scheduleCsv(); return; }
    if (!individual) return;
    const values = rosterParticipants(), grade = selectedGrade(), select = byId('surveyParticipantScope'), previous = select.value;
    select.replaceChildren();
    const choice = (value, label) => { const option = element('option', label); option.value = value; select.append(option); };
    choice('', '学年またはクラスを選ぶ');
    if (grade !== null) choice('matching', '資料と同じ学年：' + grade + '年（' + values.filter(person => person.grade === grade).length + '名）');
    if (values.length) choice('all', '全在籍者（' + values.length + '名）');
    const classes = [...new Set(values.map(person => person.className || ''))].sort((a, b) => a.localeCompare(b, 'ja', { numeric: true }));
    classes.forEach(klass => choice('class:' + klass, (klass || '所属未設定') + '（' + values.filter(person => (person.className || '') === klass).length + '名）'));
    if ([...select.options].some(option => option.value === previous) && !(previous === 'matching' && participantGrade !== grade)) select.value = previous;
    else select.value = '';
    participantGrade = grade;
    renderParticipantPreview(values, grade);
  }
  function renderParticipantPreview(values = rosterParticipants(), grade = selectedGrade()) {
    const target = byId('surveyParticipantPreview'), participants = participantSnapshot(values, grade); target.replaceChildren();
    byId('surveyCreateWaveBtn').disabled = !ready || !selectedReferences.size || !participants.length;
    if (!values.length) {
      paragraph(target, '開いているデータに在籍者の名簿がありません。名簿入りの保存データを開くか、名簿を登録してから発行してください。');
      return;
    }
    if (!byId('surveyParticipantScope').value) return;
    if (!participants.length) { paragraph(target, 'この条件に当てはまる在籍者がいません。学年やクラスを選び直してください。'); return; }
    const details = element('details'); details.append(element('summary', '名簿に入る生徒 ' + participants.length + '名'));
    const counts = new Map();
    participants.forEach(person => { const label = person.className || '所属未設定'; counts.set(label, (counts.get(label) || 0) + 1); });
    const wrap = element('div', undefined, 'table-wrap'); dataTable(wrap, ['対象の所属', '人数'], [...counts].map(([label, count]) => [label, count + '名'])); details.append(wrap); target.append(details);
    if (grade === null || participants.some(person => person.grade !== grade)) paragraph(target, '資料と異なる学年、または学年未確認の対象を含みます。結果は参考表示となり、差を計算できない場合があります。');
  }
  async function createWave(event) {
    event.preventDefault();
    if (!ready || workflowStep !== 'school' || byId('surveyWaveFields').disabled || byId('surveyCreateWaveBtn').disabled) return;
    if (byId('surveyCsvMode').checked) { applyCsv(); return; }
    clearPreviews();
    const ticket = capture();
    byId('surveyWaveFields').disabled = true;
    notify('自校用Excelを作っています…');
    try {
      const incomplete = [...selectedReferences].map(id => surveys().references.find(ref => ref.id === id))
        .some(ref => instrument(surveys(), ref.instrumentId)?.definitionStatus === 'codesOnly');
      if (incomplete) throw new Error('選択肢の文言が未確認の質問が含まれています。同年度のクロス集計または選択肢別平均の公式Excelを追加してください。定義を確認できた質問は、新しい版を選んで調査回を作成できます。');
      const mode = byId('surveyIndividualMode').checked ? 'individual' : byId('surveyAggregateMode').value;
      const selected = surveys().references.find(ref => selectedReferences.has(ref.id)), year = instrument(surveys(), selected.instrumentId)?.year;
      const input = { id: freshId('survey-wave'), label: byId('surveyWaveLabel').value.trim() || [year && year + '年度', '全国学力・学習状況調査', byId('surveyWaveDate').value].filter(Boolean).join(' '), administeredOn: byId('surveyWaveDate').value,
        administration: byId('surveyAdministration').value, referenceIds: [...selectedReferences],
        schoolLabel: byId('surveyWaveSchoolLabel').value.trim(), ownership: byId('surveyWaveOwnership').value };
      if (mode === 'individual') {
        if (!byId('surveyParticipantScope').value) throw new Error('個人別入力の対象を選択し、人数と所属を確認してください。');
        input.participants = participantSnapshot();
        if (!input.participants.length) throw new Error('選択した対象に該当する在籍者がいません。対象を選び直すか、学校の集計値を入力する場合は「人数」または「割合」を選んでください。');
      }
      const result = root.GD_SURVEY_STATE.createWave(surveys(), input);
      const file = await root.GD_SURVEY_TEMPLATES.buildTemplate(result.surveys, result.waveId, {
        mode: templateModes[mode], scope: { referenceIds: input.referenceIds },
        school: { label: input.schoolLabel, ownership: input.ownership }, ExcelJS: root.ExcelJS, XLSX: root.XLSX,
      });
      if (!stillCurrent(ticket, true)) return;
      try { commit(result.surveys, undoToken); }
      catch (error) { notify(error.message, true); return; }
      waveId = result.waveId;
      groupKey = ''; referenceId = ''; selectedReferences.clear();
      byId('surveyTemplateMode').value = mode;
      byId('surveyTemplateScope').value = 'all';
      downloadTemplate(file, mode);
    } catch (error) {
      if (stillCurrent(ticket, true)) notify(error.message, true);
    } finally {
      if (stillCurrent(ticket, true)) byId('surveyWaveFields').disabled = false;
    }
  }
  // 配布された公式CSV（学校・生徒別）。読み取りと集計はこのブラウザ内だけで行い、氏名は読みません。
  function resetCsv() {
    csvFiles = []; csvSample = false; csvPending = null; csvRequest++;
    if (csvTimer) { root.clearTimeout(csvTimer); csvTimer = null; }
    byId('surveyCsvSchool').replaceChildren(); byId('surveyCsvSchoolLabel').hidden = true;
    byId('surveyCsvPreview').replaceChildren(); byId('surveyCsvPreview').hidden = true;
  }
  function scheduleCsv() {
    csvPending = null; csvRequest++;
    if (byId('surveyCsvMode').checked) byId('surveyCreateWaveBtn').disabled = true;
    if (csvTimer) root.clearTimeout(csvTimer);
    csvTimer = root.setTimeout(() => { csvTimer = null; prepareCsv(); }, 150);
  }
  async function readCsv(files) {
    if (!csvReady || workflowStep !== 'school' || byId('surveyWaveFields').disabled) return;
    const limits = root.GD_SURVEY_CSV.limits;
    if (files.length > limits.files) { notify('CSVは学校・生徒_質問・生徒_教科の' + limits.files + 'つまで、まとめて選んでください。', true); return; }
    if (files.some(file => !/\.csv$/i.test(file.name) || !Number.isFinite(file.size) || file.size <= 0 || file.size > limits.fileBytes)) {
      notify('CSVファイルではないか、空のファイルか、容量が上限を超えています。配布されたCSVを選んでください。', true); return;
    }
    resetCsv();
    const id = csvRequest;
    try {
      const read = await Promise.all(files.map(async file => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })));
      if (id !== csvRequest) return;
      csvFiles = read; csvSample = false;
      await prepareCsv();
    } catch (error) { if (id === csvRequest) { previewError(byId('surveyCsvPreview'), error); notify('CSVを読み込めませんでした。', true); } }
  }
  // A generated fictional school, shaped by the national question list that is loaded.
  function readCsvSample() {
    if (!csvReady || workflowStep !== 'school' || byId('surveyWaveFields').disabled) return;
    const data = surveys(), filled = [];
    // A trial should work in one click: when nothing is chosen yet, take the listed questions and today's date.
    if (!selectedReferences.size) {
      filteredWaveReferences().filter(ref => usable(data, ref)).forEach(ref => selectedReferences.add(ref.id));
      if (selectedReferences.size) { renderWaveItems(); filled.push('一覧の質問（' + selectedReferences.size + '件）を選択'); }
    }
    if (!byId('surveyWaveDate').value) {
      const now = new Date(), pad = n => String(n).padStart(2, '0');
      byId('surveyWaveDate').value = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
      filled.push('自校の実施日を今日に設定');
    }
    const first = [...selectedReferences].map(id => data.references.find(ref => ref.id === id)).find(Boolean);
    const definition = first ? instrument(data, first.instrumentId) : null;
    resetCsv();
    try {
      csvFiles = root.GD_SURVEY_CSV.sample(data, definition ? { year: definition.year, level: definition.schoolLevel } : {}).files; csvSample = true;
      prepareCsv();
      if (filled.length) notify('サンプルを試せるように、' + filled.join('、') + 'しました。必要に応じて変更できます。');
    } catch (error) { previewError(byId('surveyCsvPreview'), error); }
  }
  async function prepareCsv() {
    if (!csvReady || !byId('surveyCsvMode').checked) return;
    const id = ++csvRequest, data = host.getData(), token = host.getDataToken(), role = host.getRole(), target = byId('surveyCsvPreview');
    const current = () => id === csvRequest && data === host.getData() && token === host.getDataToken() && role === host.getRole();
    csvPending = null; byId('surveyCreateWaveBtn').disabled = true;
    target.classList.remove('is-error');
    if (!csvFiles.length) { target.replaceChildren(); target.hidden = true; return; }
    if (!selectedReferences.size || !byId('surveyWaveDate').value) {
      target.replaceChildren(); target.hidden = false;
      const missing = [];
      if (!selectedReferences.size) missing.push('左の一覧で比較する質問を選ぶ（「表示中を選択」でまとめて選べます）');
      if (!byId('surveyWaveDate').value) missing.push('下の「自校の実施日」を入れる');
      target.append(element('h4', 'CSVは読み取りました。あと' + missing.length + 'つで取り込む内容を確認できます'));
      const list = element('ol'); missing.forEach(text => list.append(element('li', text))); target.append(list);
      return;
    }
    try {
      const result = await root.GD_SURVEY_CSV.prepareImport(surveys(), csvFiles, {
        referenceIds: [...selectedReferences], administeredOn: byId('surveyWaveDate').value, label: byId('surveyWaveLabel').value.trim() || undefined,
        schoolLabel: byId('surveyWaveSchoolLabel').value.trim() || '自校', ownership: byId('surveyWaveOwnership').value,
        schoolCode: byId('surveyCsvSchool').value || undefined, importedAt: stamp(),
      });
      if (!current()) return;
      const select = byId('surveyCsvSchool');
      if (result.needsSchool) {
        select.replaceChildren();
        const choice = (value, label) => { const option = element('option', label); option.value = value; select.append(option); };
        choice('', '学校を選ぶ');
        result.schools.forEach(school => choice(school.code, (school.name || '学校名なし') + '（' + school.code + '）'));
        byId('surveyCsvSchoolLabel').hidden = false;
        target.replaceChildren(); target.hidden = false;
        paragraph(target, 'このCSVには' + result.schools.length + '校分のデータがあります。読み取る学校を選んでください。');
        return;
      }
      if (!result.ok) { previewError(target, result.errors); return; }
      const preview = result.preview;
      target.replaceChildren(element('h4', '取り込む内容を確認してください'));
      if (csvSample) paragraph(target, '架空の学校・生徒で作ったサンプルです。実在の学校や生徒の結果ではありません。');
      paragraph(target, (preview.school.name || '学校名なし') + '（' + preview.school.code + '）／ ' + preview.year + '年度・' + display(preview.level) + ' ／ 生徒 ' + preview.students + '名');
      const wrap = element('div', undefined, 'table-wrap');
      dataTable(wrap, ['ファイル', '種類', '文字コード', 'この学校の行'], preview.files.map(file => [file.name, file.label, file.encoding, file.rows + '行']));
      target.append(wrap);
      paragraph(target, '集計できる表 ' + preview.computed + '件 ／ 集計しない表 ' + preview.skipped.length + '件');
      if (preview.skipped.length) { const details = element('details'); details.append(element('summary', '集計しない表と理由')); messages(details, preview.skippedSummary || preview.skipped); target.append(details); }
      messages(target, preview.warnings);
      paragraph(target, '質問の列は、2025年度に公表された形式と同じく公式の質問順に並ぶものとして対応づけています（暫定）。2026年度の形式が公表されたら、届いたCSVで列の並びを確認してください。氏名の列はありません。', 'survey-small');
      target.hidden = false;
      csvPending = { id, data, token, role, result };
      byId('surveyCreateWaveBtn').disabled = false;
    } catch (error) {
      if (!current()) return;
      previewError(target, error);
    }
  }
  function applyCsv() {
    const pending = csvPending;
    if (!pending || pending.id !== csvRequest || pending.data !== host.getData() || pending.token !== host.getDataToken() || pending.role !== host.getRole()) {
      notify('条件が変わったため、CSVの内容を確認し直しています。', true); scheduleCsv(); return;
    }
    try {
      const result = root.GD_SURVEY_STATE.apply(pending.result.surveys, pending.result.plan);
      commit(result.surveys, result.undo);
      waveId = pending.result.waveId; groupKey = ''; referenceId = ''; selectedReferences.clear(); resetCsv();
      byId('surveySchoolImport').open = false;
      showStep('compare');
      notify('公式CSVから' + pending.result.preview.students + '名分の結果を反映しました。図と表で確認し、右上の「保存」でファイルに保存してください。');
    } catch (error) { notify(error.message, true); }
  }
  function downloadTemplate(result, mode) {
    const blob = new Blob([result.buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob), link = element('a'); link.href = url; link.download = result.fileName;
    document.body.append(link); link.click(); link.remove(); root.setTimeout(() => URL.revokeObjectURL(url), 60000);
    waveModes.set(waveId, mode);
    byId('surveyNationalPreviewBtn').setAttribute('aria-expanded', 'false');
    byId('surveySchoolImport').open = true;
    showStep('compare');
    notify('Excelを作成しました。「' + (mode === 'individual' ? '個人入力' : '集計入力') + '」の黄色い欄に記入して保存してください。');
  }
  async function issueTemplate() {
    const wave = currentWave(); if (!wave || !ready) return;
    clearPreviews(); const ticket = capture();
    byId('surveyTemplateBtn').disabled = true; notify('選択中の調査回に合う学校用Excelを作っています…');
    try {
      const scope = byId('surveyTemplateScope').value === 'selected' ? [byId('surveyTemplateReference').value].filter(id => wave.referenceIds.includes(id)) : wave.referenceIds.slice();
      if (!scope.length) throw new Error('Excelへ入れる質問・教科を下の一覧から選択してください。');
      if (scope.some(id => {
        const ref = surveys().references.find(item => item.id === id);
        return instrument(surveys(), ref.instrumentId)?.definitionStatus === 'codesOnly';
      })) throw new Error('この調査回は、選択肢の文言を確認する前の版に固定されています。対応する公式資料を追加し、確認済みの版を選んだ新しい調査回を作成してください。');
      const mode = byId('surveyTemplateMode').value;
      const result = await root.GD_SURVEY_TEMPLATES.buildTemplate(surveys(), wave.id, { mode: templateModes[mode], scope: { referenceIds: scope },
        school: { label: byId('surveySchoolLabel').value.trim() || '自校', ownership: byId('surveySchoolOwnership').value }, ExcelJS: root.ExcelJS, XLSX: root.XLSX });
      if (!stillCurrent(ticket, true)) return;
      downloadTemplate(result, mode);
    } catch (error) { if (stillCurrent(ticket, true)) notify(error.message, true); }
    finally { if (stillCurrent(ticket, true)) byId('surveyTemplateBtn').disabled = false; }
  }
  async function readSchool(file) {
    const wave = currentWave(); if (!ready || workflowStep !== 'compare' || !wave) return;
    clearPreviews(); const ticket = capture();
    byId('surveySchoolImport').open = true;
    byId('surveySchoolOpenBtn').disabled = true; notify('学校用Excelの対象範囲と変更内容を確認しています…');
    try {
      if (!Number.isFinite(file.size) || file.size <= 0 || file.size > root.GD_SURVEY_TEMPLATES.limits.fileBytes) throw new Error('学校用Excelの容量が上限を超えているか、ファイルが空です。発行した学校用Excelを選んでください。');
      const bytes = await file.arrayBuffer();
      if (!stillCurrent(ticket, true)) return;
      const parsed = await root.GD_SURVEY_TEMPLATES.parseTemplate(bytes, surveys(), wave.id, { fileName: file.name, XLSX: root.XLSX });
      if (!stillCurrent(ticket, true)) return;
      if (!parsed.ok) { previewError(byId('surveySchoolPreview'), parsed.errors); notify('学校結果は反映していません。Excelの案内した箇所を確認してください。', true); return; }
      const plan = parsed.plan;
      if (!plan) throw new Error('学校結果の変更範囲を確認できませんでした。学校用Excelを選び直してください。');
      const preview = byId('surveySchoolPreview'); preview.replaceChildren(); preview.hidden = false; preview.classList.remove('is-error');
      preview.append(element('h4', '学校結果の変更を確認してください'));
      paragraph(preview, '調査回：' + wave.label + ' ／ ' + file.name);
      paragraph(preview, summaryText(plan.summary));
      paragraph(preview, '入力された数値 ' + (parsed.preview?.observedCount || 0) + '項目 ／ 空欄 ' + (parsed.preview?.blankCount || 0) + '項目 ／ 欠測状態 ' + (parsed.preview?.missingCount || 0) + '項目');
      paragraph(preview, 'このExcelの入力対象範囲を反映します。対象範囲内で空欄にした項目は未入力に戻ります。対象外の質問・教科は保持します。');
      const before = root.GD_SURVEY_STATE.getLatest(surveys(), wave.id), changes = new Map(), cleared = new Set();
      const individual = parsed.preview?.mode === 'individual';
      for (const value of parsed.payload.results || []) {
        const prior = before.find(item => item.instrumentId === value.instrumentId && item.type === value.type && item.subjectInstrumentId === value.subjectInstrumentId);
        const oldFields = rawFields(prior), fields = rawFields(value), group = keyFor(value);
        for (const [key, { label, cell }] of fields) {
          const old = oldFields.get(key)?.cell;
          if (JSON.stringify(old) === JSON.stringify(cell)) continue;
          if (!changes.has(group)) changes.set(group, { title: resultTitle(surveys(), value), rows: [] });
          changes.get(group).rows.push([label, old ? cellText(old) : '未登録', cellText(cell)]);
          if (losesValue(key, old, cell, fields, individual)) cleared.add(group);
        }
      }
      if (cleared.size) preview.querySelector('h4').after(clearWarning(cleared.size, individual && parsed.preview.blankCount > 0));
      const changeCount = [...changes.values()].reduce((sum, entry) => sum + entry.rows.length, 0);
      preview.append(element('h5', '変更される値（' + changeCount + '項目）'));
      if (!changes.size) paragraph(preview, '変更する数値はありません。');
      for (const { title, rows } of changes.values()) {
        const wrap = element('div', undefined, 'table-wrap');
        dataTable(wrap, ['入力した内容', '反映前', '反映後'], rows, title); preview.append(wrap);
      }
      messages(preview, parsed.preview?.warnings);
      const switches = plan.summary.modeChanges || [];
      if (switches.length) {
        paragraph(preview, '以下の統計の採用元が変わります。個人別と集計値は同じ対象について加算しません。');
        messages(preview, switches.map(change => (change.key || '学校結果') + '：' + display(change.from) + ' → ' + display(change.to)));
      }
      byId('surveyModeSwitchLabel').hidden = !switches.length;
      schoolPending = { ticket, plan, requiresSwitch: !!switches.length, clears: cleared.size > 0, resultKeys: parsed.payload.results.map(keyFor) };
      byId('surveyClearConfirmLabel').hidden = !cleared.size;
      byId('surveySchoolApplyBtn').hidden = false; byId('surveySchoolApplyBtn').disabled = !schoolConfirmed();
      notify('学校結果はまだ反映していません。変更する値と空欄に戻る項目を確認してください。');
    } catch (error) {
      if (!stillCurrent(ticket, true)) return;
      previewError(byId('surveySchoolPreview'), error); notify('学校結果を反映できませんでした。作業中のデータは保持しています。', true);
    } finally { if (stillCurrent(ticket, true)) byId('surveySchoolOpenBtn').disabled = false; }
  }
  // 採用元の切り替え、または結果が消える変更は、確認のチェックが入るまで反映できない。
  function schoolConfirmed() {
    return !!schoolPending && (!schoolPending.requiresSwitch || byId('surveyModeSwitch').checked) &&
      (!schoolPending.clears || byId('surveyClearConfirm').checked);
  }
  function applySchool() {
    if (!schoolPending || !stillCurrent(schoolPending.ticket, true)) { clearPreviews(); notify('表示が切り替わったため、学校用Excelを選び直してください。', true); return; }
    if (!schoolConfirmed()) return;
    try {
      const result = root.GD_SURVEY_STATE.apply(surveys(), schoolPending.plan, { allowModeSwitch: byId('surveyModeSwitch').checked });
      const keys = schoolPending.resultKeys;
      commit(result.surveys, result.undo);
      if (keys.length && !keys.includes(groupKey)) {
        groupKey = keys[0];
        if (!groups().has(groupKey)) { byId('surveyQuestionSearch').value = ''; byId('surveyTypeFilter').value = 'all'; }
        renderQuestions(); renderResult();
      }
      byId('surveySchoolImport').open = false;
      notify('学校結果を反映しました。図と表で確認し、右上の「保存」でファイルに保存してください。');
      byId('surveyResultTitle').focus();
    } catch (error) { notify(error.message, true); }
  }
  // 学校結果の各入力欄を、利用者が読める名前（「選択肢A」の人数 など）で列挙する。キーは新旧比較用の内部識別子。
  function rawFields(stat, data = surveys()) {
    const fields = new Map(); if (!stat) return fields;
    const item = instrument(data, stat.instrumentId), quote = code => '「' + categoryLabel(item, code) + '」';
    const unitWord = stat.observationUnit === 'school' ? '学校数' : '人数', share = stat.basis === 'percent' ? '割合（%）' : unitWord;
    const put = (key, label, cell) => fields.set(key, { label, cell });
    put('denominator', stat.type === 'distribution' ? '回答した' + unitWord + '（割合の分母）' : '集計した' + unitWord, stat.denominator.count);
    if (stat.type === 'summary') { put('mean', '平均', stat.mean); put('sd', '標準偏差', stat.standardDeviation); }
    else if (stat.type === 'distribution') stat.values.forEach(row => {
      put('v:' + row.code, quote(row.code) + 'の' + share, row.value);
      if (row.publishedPercent) put('vp:' + row.code, quote(row.code) + 'の割合（公表値）', row.publishedPercent);
    });
    else if (stat.type === 'conditionalMean') {
      stat.values.forEach(row => {
        put('c:' + row.code, quote(row.code) + 'と回答した' + unitWord, row.count);
        put('m:' + row.code, quote(row.code) + 'と回答した群の平均', row.mean);
        put('s:' + row.code, quote(row.code) + 'と回答した群の標準偏差', row.standardDeviation);
      });
      if (stat.total) { put('tc', '全体の' + unitWord, stat.total.count); put('tm', '全体の平均', stat.total.mean); put('ts', '全体の標準偏差', stat.total.standardDeviation); }
    } else if (stat.type === 'crossTab') {
      const groupLabel = code => stat.groups.find(group => group.code === code)?.label || code;
      stat.groups.forEach(group => {
        put('g:' + group.code, '教科の' + group.label + 'の' + unitWord, group.count);
        if (group.publishedPercent) put('gp:' + group.code, '教科の' + group.label + 'の割合（公表値）', group.publishedPercent);
      });
      stat.rows.forEach(row => {
        put('r:' + row.code, quote(row.code) + 'と回答した' + unitWord, row.count);
        if (row.publishedPercent) put('rp:' + row.code, quote(row.code) + 'の割合（公表値）', row.publishedPercent);
        row.values.forEach(value => {
          put('x:' + row.code + ':' + value.code, quote(row.code) + ' × ' + groupLabel(value.code) + 'の' + share, value.value);
          if (value.publishedPercent) put('xp:' + row.code + ':' + value.code, quote(row.code) + ' × ' + groupLabel(value.code) + 'の割合（公表値）', value.publishedPercent);
        });
      });
    }
    return fields;
  }
  // 今ある数値が、取り込むと数値でなくなるか。個人別の集計で出ない標準偏差と、0人の群の平均は、消えた結果に数えない。
  function losesValue(key, old, cell, fields, individual) {
    if (observed(old) === null || observed(cell) !== null) return false;
    if (individual && /^(?:sd$|ts$|s:)/.test(key)) return false;
    return !(/^[ms]:/.test(key) && observed(fields.get('c:' + key.slice(2))?.cell) === 0);
  }
  function clearWarning(count, byBlankStudents) {
    const box = element('div', undefined, 'survey-notice survey-clear-warning');
    box.append(element('strong', '注意：今ある結果のうち ' + count + '件で、入力済みの値が消えて「未入力」などに戻ります。'));
    if (byBlankStudents) paragraph(box, '個人別の入力では、対象者のうち1人でも空欄があると、その質問の結果は全体が未入力になります。調査に参加していない生徒などは、「欠測状態」に理由を記入してください。');
    paragraph(box, '一部の質問だけを直すときは、②の「選択中の調査のExcelを再発行」で「質問・教科を1つ選ぶ」を選ぶと、ほかの質問の結果は残ります。');
    return box;
  }
  // 取込確認の表で、どの質問・教科の値かを番号だけでなく文言と表の種類で示す。
  function resultTitle(data, stat) {
    const item = instrument(data, stat.instrumentId), subject = instrument(data, stat.subjectInstrumentId);
    const code = item?.code ? (/^[0-9０-９]/.test(item.code) ? '質問' + item.code : item.code) : '';
    const text = item?.text ? (item.text.length > 40 ? item.text.slice(0, 40) + '…' : item.text) : '';
    return [code, text].filter(Boolean).join('　') + (subject ? ' × ' + subject.text : '') + '（' + display(stat.type) + '）';
  }
  function availableReferences() {
    const data = surveys(), wave = currentWave();
    return wave ? data.references.filter(ref => wave.referenceIds.includes(ref.id)) : root.GD_SURVEY_STATE.getAvailableReferences(data);
  }
  const keyFor = ref => [ref.instrumentId, ref.type, ref.subjectInstrumentId || ''].join('|');
  function groups() {
    const data = surveys(), query = byId('surveyQuestionSearch').value.trim().toLocaleLowerCase('ja-JP'), type = byId('surveyTypeFilter').value;
    const grouped = new Map();
    for (const ref of availableReferences()) {
      if (type !== 'all' && ref.type !== type || query && !labelForReference(data, ref).toLocaleLowerCase('ja-JP').includes(query)) continue;
      const key = keyFor(ref); if (!grouped.has(key)) grouped.set(key, []); grouped.get(key).push(ref);
    }
    return grouped;
  }
  function renderQuestions() {
    const data = surveys(), grouped = groups(), list = byId('surveyQuestionList'); list.replaceChildren();
    if (!grouped.has(groupKey)) { groupKey = grouped.keys().next().value || ''; referenceId = ''; }
    byId('surveyQuestionCount').textContent = grouped.size + '項目';
    for (const [key, refs] of grouped) {
      const ref = refs[0], item = instrument(data, ref.instrumentId), subject = instrument(data, ref.subjectInstrumentId);
      const button = element('button', undefined, 'survey-question-item'); button.type = 'button'; button.setAttribute('aria-pressed', String(key === groupKey));
      button.append(element('strong', (item?.code || '') + '　' + display(ref.type)), element('span', item?.text || ref.instrumentId));
      button.append(element('small', subject?.text || (item?.year || '未確認') + '年度・' + display(item?.schoolLevel)));
      button.addEventListener('click', () => { groupKey = key; referenceId = ''; renderQuestions(); renderResult(); }); list.append(button);
    }
    const refs = grouped.get(groupKey) || [], select = byId('surveyReferenceSelect'); select.replaceChildren();
    if (!refs.some(ref => ref.id === referenceId)) referenceId = refs[0]?.id || '';
    refs.forEach(ref => { const option = element('option', ref.geography.label + ' ／ ' + display(ref.ownership) + ' ／ ' + (source(data, ref.sourceId)?.fileName || '資料') + '・第' + ref.version + '版'); option.value = ref.id; select.append(option); });
    select.value = referenceId;
  }
  function render() {
    if (!host || !host.getData()) return;
    contextChanged(); if (!ready) return;
    const data = surveys(), wave = currentWave(), select = byId('surveyWaveSelect'); select.replaceChildren();
    const available = root.GD_SURVEY_STATE.getAvailableReferences(data);
    const referenceOnly = element('option', '全国のデータだけを見る'); referenceOnly.value = ''; select.append(referenceOnly);
    data.waves.forEach(item => { const option = element('option', item.label + '（' + item.administeredOn + '）'); option.value = item.id; select.append(option); }); select.value = waveId;
    byId('surveyUndoBtn').hidden = !undoToken;
    byId('surveyWaveContext').textContent = wave ? wave.administeredOn + '実施 ／ ' + (wave.administration === 'official' ? '公式実施' : '自校で独自に実施') + (wave.participants ? ' ／ 対象者 ' + wave.participants.length + '名を固定' : ' ／ 集計値を入力') : '全国のデータを表示します。';
    byId('surveyTemplateBtn').disabled = !wave;
    byId('surveySchoolOpenBtn').disabled = !wave;
    byId('surveyTemplateMode').disabled = !wave;
    byId('surveyTemplateScope').disabled = !wave;
    byId('surveySchoolOwnership').disabled = !!wave && !!wave.ownership && wave.ownership !== 'unknown';
    byId('surveySchoolLabel').readOnly = !!wave?.schoolLabel;
    if (wave?.ownership) byId('surveySchoolOwnership').value = wave.ownership;
    if (wave?.schoolLabel) byId('surveySchoolLabel').value = wave.schoolLabel;
    byId('surveyTemplateMode').querySelector('option[value="individual"]').disabled = !wave?.participants?.length;
    byId('surveyTemplateNote').textContent = wave?.label || '';
    byId('surveyTemplateCard').hidden = !wave;
    byId('surveyTemplateClearNote').hidden = !wave?.results.length;
    byId('surveyWaveBuilder').hidden = !available.some(ref => usable(data, ref));
    byId('surveySettingsSummary').textContent = byId('surveyAdministration').selectedOptions[0].textContent + ' ・ 設定';
    const referenceSelect = byId('surveyTemplateReference'), previousReference = referenceSelect.value;
    referenceSelect.replaceChildren();
    (wave?.referenceIds || []).forEach(id => {
      const ref = data.references.find(item => item.id === id), option = element('option', labelForReference(data, ref)); option.value = id; referenceSelect.append(option);
    });
    referenceSelect.value = wave?.referenceIds.includes(previousReference) ? previousReference : wave?.referenceIds.includes(referenceId) ? referenceId : wave?.referenceIds[0] || '';
    byId('surveyTemplateReferenceLabel').hidden = byId('surveyTemplateScope').value !== 'selected';
    renderWorkflow(available);
    if (workflowStep === 'school' && !byId('surveyWaveBuilder').hidden) renderWaveItems(available);
    if (workflowStep === 'compare' && !byId('surveyComparisonWorkspace').hidden) { renderQuestions(); renderResult(); renderOverview(); }
    else { clearChart(); byId('surveyOverview').hidden = true; }
  }
  function percent(stat, code) {
    const row = stat?.values?.find(row => row.code === code), cell = row?.value, value = observed(cell);
    if (stat?.basis === 'count' && observed(row?.publishedPercent) !== null) return observed(row.publishedPercent);
    if (value === null) return null;
    if (stat.basis === 'percent') return value;
    const count = observed(stat.denominator.count);
    return count !== null && count > 0 ? 100 * value / count : null;
  }
  function formatPercent(stat, code) {
    if (!stat) return '未入力';
    const value = percent(stat, code), cell = stat.values.find(row => row.code === code)?.value;
    return value === null ? (cell?.status === 'observed' ? '割合を算出できません' : cellText(cell)) : percentText(value) + '%';
  }
  function setChart(option, height) {
    const node = byId('surveyChart'); node.hidden = false; node.style.height = (height || 290) + 'px';
    if (!root.echarts) { node.hidden = true; return; }
    instance ||= root.echarts.init(node, 'gd');
    option.animation = false; option.aria = root.GD_CHART.aria(option, byId('surveyResultTitle').textContent);
    option.tooltip = { trigger: 'axis', renderMode: 'richText', ...option.tooltip };
    // フォントは共通テーマ（gd）に任せる。ここで別のフォントを指定すると凡例の文字幅の計測がずれ、色見本と文字が重なる。
    instance.setOption(option, true); instance.resize();
  }
  function meanUnit(item) { return display(item?.scale?.unit); }
  function resultStatus(result, reference) {
    if (result) return root.GD_SURVEY.compare(surveys(), { waveId, resultId: result.id, referenceId: reference.id });
    const reasons = [{ message: 'この表の学校結果はまだありません。学校用Excelを読み込むと、自校の値を並べて確認できます。' }];
    if (reference.observationUnit === 'unknown') reasons.push({ message: '元資料の観測単位（生徒・学校）を確認できていないため、差は計算しません。' });
    return { status: 'referenceOnly', reasons, notices: [], differences: null };
  }
  function renderResult() {
    clearChart();
    if (workflowStep !== 'compare') return;
    const data = surveys(), ref = data.references.find(item => item.id === referenceId), wave = currentWave();
    byId('surveyResultEmpty').hidden = !!ref; byId('surveyResultContent').hidden = !ref;
    if (!ref) return;
    const item = instrument(data, ref.instrumentId), subject = instrument(data, ref.subjectInstrumentId);
    const school = wave ? root.GD_SURVEY_STATE.getLatest(data, wave.id, { instrumentId: ref.instrumentId, type: ref.type, ...(ref.subjectInstrumentId ? { subjectInstrumentId: ref.subjectInstrumentId } : {}) }) : null;
    const comparison = resultStatus(school, ref), decision = byId('surveyComparisonDecision'); decision.replaceChildren(); decision.dataset.status = comparison.status;
    paragraph(decision, comparison.status === 'comparable' ? '同じ定義で比較できます。差は「自校 − 比較先」です。' : comparison.status === 'blocked' ? 'この組み合わせは比較できません。' : '参考として表示しています。差は計算しません。');
    messages(decision, comparison.reasons); messages(decision, comparison.notices);
    if (item?.schoolAvailability === 'notReturned' && (!wave || wave.administration === 'official')) paragraph(decision, 'この質問は学校への返却対象外です。学校値は「未提供」のままで利用できます。自校で独自に実施した回答は、別の調査回へ記録してください。');
    byId('surveyResultType').textContent = display(ref.type) + (subject ? ' ／ ' + subject.text : '');
    byId('surveyResultTitle').textContent = (item?.code ? item.code + '　' : '') + (item?.text || '質問・教科');
    const context = byId('surveyChartContext'); context.replaceChildren();
    const entries = [
      ['資料の年度・対象', (item?.year ? item.year + '年度' : '年度未確認') + ' ／ ' + display(item?.schoolLevel) + (item?.grade ? ' ' + item.grade + '年' : '') + ' ／ ' + display(ref.observationUnit)],
      ['比較先', ref.geography.label + ' ／ ' + display(ref.ownership)],
      ['自校', school ? school.geography.label + ' ／ ' + display(school.ownership) + ' ／ ' + school.population.definition : wave ? (wave.schoolLabel || '自校') + ' ／ ' + display(wave.ownership) + ' ／ 学校結果は未入力' : '調査回は未選択'],
      ['実施日・範囲', wave ? wave.administeredOn + ' ／ ' + (wave.administration === 'official' ? '公式実施' : '独自実施') + ' ／ この調査回に固定した質問・教科' : '比較先の公開値を表示'],
    ];
    entries.forEach(([label, value]) => context.append(element('dt', label), element('dd', value)));
    const table = byId('surveyTable'); table.replaceChildren(); byId('surveyChartNote').textContent = '';
    if (ref.type === 'distribution') renderDistribution(table, item, school, ref, comparison);
    else if (ref.type === 'summary') renderSummary(table, item, school, ref, comparison);
    else if (ref.type === 'conditionalMean') renderConditional(table, item, subject, school, ref, comparison);
    else if (ref.type === 'crossTab') renderCross(table, item, subject, school, ref, comparison);
    renderDetails(data, school, ref, wave);
  }
  // One row per question of the selected survey wave: whether it can be compared, the answer with the
  // largest gap and that gap. Option meanings (which answers are "positive") are not in the data, so the
  // row shows the answer whose share differs most rather than a combined score.
  const answered = option => !option.responseStatus || option.responseStatus === 'answered';
  const selectionFor = ref => ({ instrumentId: ref.instrumentId, type: ref.type, ...(ref.subjectInstrumentId ? { subjectInstrumentId: ref.subjectInstrumentId } : {}) });
  function overviewRow(data, key, ref, school, comparison) {
    const item = instrument(data, ref.instrumentId);
    const row = { key, ref, item, school, status: school ? comparison.status : 'missing', label: '', own: '', other: '', gap: null, unit: '' };
    if (comparison.status !== 'comparable' || !school) return row;
    if (ref.type === 'distribution') {
      if (school.observationUnit === 'school' && school.geography.level === 'school') { row.status = 'schoolAnswer'; return row; }
      const diffs = comparison.differences?.values || [];
      for (const option of categories(item).filter(answered)) {
        const gap = shownDifference(percent(school, option.code), percent(ref, option.code), percentDigits, diffs.find(d => d.code === option.code)?.difference);
        if (numeric(gap) && (row.gap === null || Math.abs(gap) > Math.abs(row.gap))) {
          Object.assign(row, { gap, label: option.label, own: formatPercent(school, option.code), other: formatPercent(ref, option.code), unit: 'ポイント' });
        }
      }
    } else if (ref.type === 'summary') {
      const digits = meanDigits(item?.scale), unit = meanUnit(item);
      const gap = shownDifference(observed(school.mean), observed(ref.mean), digits, comparison.differences?.difference);
      if (numeric(gap)) Object.assign(row, { gap, label: '平均', own: cellText(school.mean, ' ' + unit, digits), other: cellText(ref.mean, ' ' + unit, digits), unit: comparison.differences?.unit ? display(comparison.differences.unit) : unit, digits });
    }
    return row;
  }
  const overviewStatus = { comparable: '比較できる', referenceOnly: '参考のみ', blocked: '比較できない', missing: '自校の結果なし', schoolAnswer: '学校の回答' };
  // Numbered questions ask about daily life and learning; 国・数・英 questions ask about a subject or its test.
  const overviewCategory = item => /^[0-9０-９]/.test(String(item?.code || '')) ? 'life' : 'subject';
  const overviewLimit = 10;
  let overviewExpanded = false, overviewWaveId = '';
  const questionName = item => item?.code ? (/^[0-9０-９]/.test(item.code) ? '質問' + item.code : item.code) : '';
  const gapText = row => row.unit === 'ポイント' ? percentText(row.gap, true) + 'ポイント' : meanText(row.gap, row.digits ?? 2, true) + ' ' + row.unit;
  function openOverviewDetail(row) {
    groupKey = row.key; referenceId = '';
    byId('surveyQuestionSearch').value = ''; byId('surveyTypeFilter').value = 'all';
    renderQuestions(); renderResult();
    byId('surveyResultTitle').scrollIntoView({ block: 'start' });
    byId('surveyResultTitle').focus({ preventScroll: true });
  }
  function detailButton(row) {
    const open = element('button', '詳しく見る', 'btn btn-ghost btn-sm'); open.type = 'button';
    open.setAttribute('aria-label', questionName(row.item) + ' ' + (row.item?.text || '') + ' を詳しく見る');
    open.addEventListener('click', () => openOverviewDetail(row));
    return open;
  }
  // The few largest gaps, written as sentences, with how much one respondent moves a share.
  function renderOverviewSummary(rows, benchmark) {
    const target = byId('surveyOverviewSummary'), top = rows.filter(row => row.status === 'comparable' && numeric(row.gap))
      .sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap)).slice(0, 3);
    target.replaceChildren(); target.hidden = !top.length;
    if (!top.length) return;
    target.append(element('h4', 'まず見るところ'),
      element('p', '全国との差が大きい質問です。どちらが望ましいかは質問によって違うため、質問の内容と合わせて読んでください。', 'survey-small'));
    const list = element('ol', undefined, 'survey-overview-top');
    for (const row of top) {
      const li = element('li'), line = element('div'), text = element('div');
      text.append(element('strong', questionName(row.item) + '　' + (row.item?.text || '')),
        element('span', (row.label === '平均' ? '平均' : '「' + row.label + '」') + 'が 自校 ' + row.own + '、' + benchmark + ' ' + row.other + '（差 ' + gapText(row) + '）'));
      line.append(text, detailButton(row)); li.append(line); list.append(li);
    }
    target.append(list);
    const people = Math.max(0, ...rows.map(row => row.respondents || 0));
    if (people > 0) target.append(element('p', '自校の回答者は' + people + '名です。1人の違いで割合は約' + (Math.round(1000 / people) / 10) + 'ポイント動くため、差が数ポイントの質問は、わずかな人数の違いで入れ替わります。', 'survey-small survey-overview-scale'));
  }
  function renderOverview() {
    const section = byId('surveyOverview'), wave = currentWave(), data = surveys();
    section.hidden = workflowStep !== 'compare' || !wave;
    if (section.hidden) return;
    if (overviewWaveId !== wave.id) { overviewWaveId = wave.id; overviewExpanded = false; }
    const grouped = new Map();
    for (const ref of availableReferences()) { const key = keyFor(ref); if (!grouped.has(key)) grouped.set(key, ref); }
    // Fetch the wave's latest results and validate the dataset once, not once per question.
    const resultKey = root.GD_SURVEY.resultKey, latest = new Map();
    for (const result of root.GD_SURVEY_STATE.getLatest(data, wave.id)) if (!latest.has(resultKey(result))) latest.set(resultKey(result), result);
    const entries = [...grouped].map(([key, ref]) => ({ key, ref, school: latest.get(resultKey(selectionFor(ref))) || null }));
    const listed = ref => ref.type === 'distribution' || ref.type === 'summary';
    const withSchool = entries.filter(entry => entry.school && listed(entry.ref));
    const compared = new Map(root.GD_SURVEY.compareMany(data, withSchool.map(entry => ({ waveId: wave.id, resultId: entry.school.id, referenceId: entry.ref.id })))
      .map((comparison, index) => [withSchool[index], comparison]));
    const all = entries.filter(entry => listed(entry.ref)).map(entry => {
      const row = overviewRow(data, entry.key, entry.ref, entry.school, compared.get(entry) || resultStatus(null, entry.ref));
      row.category = overviewCategory(row.item);
      row.respondents = row.ref.type === 'distribution' ? observed(entry.school?.denominator?.count) : null;
      return row;
    });
    const filter = byId('surveyOverviewFilter'), categories = new Set(all.map(row => row.category));
    for (const option of filter.options) option.disabled = option.value !== 'all' && !categories.has(option.value);
    if (filter.selectedOptions[0]?.disabled) filter.value = 'all';
    const rows = all.filter(row => filter.value === 'all' || row.category === filter.value);
    const sort = byId('surveyOverviewSort').value;
    const codeOrder = row => String(row.item?.code || '');
    rows.sort((a, b) => sort === 'gap' && (numeric(a.gap) || numeric(b.gap))
      ? (numeric(b.gap) ? Math.abs(b.gap) : -1) - (numeric(a.gap) ? Math.abs(a.gap) : -1) || codeOrder(a).localeCompare(codeOrder(b), 'ja', { numeric: true })
      : codeOrder(a).localeCompare(codeOrder(b), 'ja', { numeric: true }));
    const counted = rows.filter(row => numeric(row.gap)).length, skipped = entries.length - all.length;
    const benchmark = rows[0]?.ref ? rows[0].ref.geography.label + '・' + display(rows[0].ref.ownership) : '全国';
    renderOverviewSummary(rows, benchmark);
    byId('surveyOverviewNote').textContent = '差は「自校 − ' + benchmark + '」です。回答の分布は、割合の差が最も大きい回答を示します（その他・無回答を除く）。'
      + ' 差を出せた質問 ' + counted + ' / ' + rows.length + '件。' + (skipped ? ' 回答別の教科平均・クロス表（' + skipped + '件）は下の詳しい画面で確認できます。' : '')
      + (counted < rows.length ? ' 参考のみ・比較できない質問は、理由を詳しい画面で確認できます。' : '');
    const maxGap = Math.max(1, ...rows.filter(row => numeric(row.gap) && row.unit === 'ポイント').map(row => Math.abs(row.gap)));
    const shown = overviewExpanded ? rows : rows.slice(0, overviewLimit);
    const table = element('table', undefined, 'survey-overview-grid');
    const columns = element('colgroup');
    ['question', 'answer', 'own', 'other', 'gap', 'action'].forEach(name => { const col = element('col'); col.className = 'survey-overview-col-' + name; columns.append(col); });
    const head = element('thead'), headRow = element('tr');
    ['質問', '差が最も大きい回答', '自校', benchmark, '差', ''].forEach(text => { const th = element('th', text); th.scope = 'col'; headRow.append(th); });
    head.append(headRow); table.append(columns, head);
    const body = element('tbody');
    for (const row of shown) {
      const tr = element('tr'); tr.dataset.status = row.status;
      const question = element('th'); question.scope = 'row';
      const text = element('span', row.item?.text || row.ref.instrumentId, 'survey-overview-text'); text.title = row.item?.text || '';
      question.append(element('strong', questionName(row.item)), text);
      if (row.status !== 'comparable') question.append(element('span', overviewStatus[row.status] || row.status, 'survey-overview-badge'));
      tr.append(question, element('td', row.label || '—'), element('td', row.own || '—'), element('td', row.other || '—'));
      const gapCell = element('td', undefined, 'survey-overview-gap');
      if (numeric(row.gap)) {
        const text = row.unit === 'ポイント' ? percentText(row.gap, true) + ' pt' : meanText(row.gap, row.digits ?? 2, true) + ' ' + row.unit;
        const bar = element('span', undefined, 'survey-gap-bar'); bar.dataset.sign = row.gap > 0 ? 'plus' : row.gap < 0 ? 'minus' : 'zero';
        if (row.unit === 'ポイント') bar.style.setProperty('--gap', String(Math.min(1, Math.abs(row.gap) / maxGap)));
        bar.setAttribute('aria-hidden', 'true');
        gapCell.append(bar, element('span', text, 'survey-gap-text'));
      } else gapCell.append(element('span', '—', 'survey-gap-text'));
      const action = element('td'); action.append(detailButton(row));
      tr.append(gapCell, action); body.append(tr);
    }
    table.append(body);
    const target = byId('surveyOverviewTable'); target.replaceChildren(rows.length ? table : element('p', 'この調査回には一覧にできる質問がありません。', 'survey-small'));
    const more = byId('surveyOverviewMore');
    more.hidden = rows.length <= overviewLimit;
    more.textContent = overviewExpanded ? '差の大きい' + overviewLimit + '問だけ表示' : 'すべて表示（' + rows.length + '問）';
    more.setAttribute('aria-expanded', String(overviewExpanded));
  }
  function renderDistribution(table, item, school, ref, comparison) {
    const options = categories(item), diffs = comparison.status === 'comparable' ? comparison.differences?.values : null;
    const singleSchool = school?.observationUnit === 'school' && school.geography.level === 'school';
    const schoolValue = code => {
      if (!singleSchool) return formatPercent(school, code);
      const cell = school.values.find(row => row.code === code)?.value;
      return observed(cell) === null ? cellText(cell) : cell.value > 0 ? '自校の回答' : '—';
    };
    dataTable(table, ['選択肢', '自校', ref.geography.label, '差（ポイント）'], options.map(option => [option.label, schoolValue(option.code), formatPercent(ref, option.code), percentText(shownDifference(singleSchool ? null : percent(school, option.code), percent(ref, option.code), percentDigits, diffs?.find(row => row.code === option.code)?.difference), true)]), singleSchool ? '自校の回答と、比較先で同じ回答をした学校の割合。' : '回答・得点の割合。差は割合の差（ポイント）です。');
    byId('surveyChartNote').textContent = singleSchool ? '学校質問では、自校の回答を表に示し、グラフには比較先の学校割合を表示します。' : '公表値の丸めは補正していません。人数から割合を求めるときは、この表の対象人数を使います。';
    if (comparison.status === 'blocked') return;
    const seriesRows = [[singleSchool ? null : school, school?.geography.label || '自校'], [ref, ref.geography.label]].filter(([stat]) => stat && options.every(option => percent(stat, option.code) !== null));
    if (!seriesRows.length) { byId('surveyChartNote').textContent += ' 欠測を含むため、グラフは表示せず表で確認できます。'; return; }
    if (seriesRows.length < (school && !singleSchool ? 2 : 1)) byId('surveyChartNote').textContent += ' 一部が欠測の系列はグラフに表示していません。';
    if (!ref.partition || school && !school.partition) {
      setChart({ tooltip: percentTooltip, legend: { bottom: 4, itemGap: 18 }, grid: { left: 10, right: 30, top: 25, bottom: 65, containLabel: true },
        xAxis: { type: 'value', min: 0, max: 100, name: '%' }, yAxis: { type: 'category', data: options.map(option => option.label), axisLabel: { width: 200, overflow: 'truncate' } },
        series: seriesRows.map(([stat, label]) => ({ name: label, type: 'bar', itemStyle: barStyle(stat, ref), data: options.map(option => chartPercent(percent(stat, option.code))), barMaxWidth: 24 })) }, Math.max(280, options.length * 52));
    } else {
      setChart({ tooltip: percentTooltip, legend: { ...legendStyle, data: options.map(option => option.label) },
        grid: { left: 12, right: 28, top: 25, bottom: 90, containLabel: true },
        xAxis: stackedPercentAxis, yAxis: { type: 'category', data: seriesRows.map(row => row[1]), inverse: true },
        series: options.map((option, index) => ({ name: option.label, type: 'bar', stack: 'response', barMaxWidth: 42, itemStyle: { color: optionColor(index), borderColor: '#fff', borderWidth: 1 },
          label: { show: true, position: 'inside', formatter: params => params.value >= 7 ? percentText(params.value) + '%' : '', color: root.GD_CHART.inkOn(optionColor(index)), fontSize: 14 }, labelLayout: { hideOverlap: true },
          data: seriesRows.map(([stat]) => chartPercent(percent(stat, option.code))) })) }, 260);
    }
  }
  function renderSummary(table, item, school, ref, comparison) {
    const unit = meanUnit(item), digits = meanDigits(item?.scale), difference = comparison.status === 'comparable' ? comparison.differences?.difference : null;
    dataTable(table, ['項目', '自校', ref.geography.label, '差（' + (comparison.differences ? display(comparison.differences.unit) : unit) + '）'],
      [['平均', school ? cellText(school.mean, ' ' + unit, digits) : '未入力', cellText(ref.mean, ' ' + unit, digits), meanText(shownDifference(observed(school?.mean), observed(ref.mean), digits, difference), digits, true)]], '同じ尺度の学校平均と公開平均');
    byId('surveyChartNote').textContent = '平均は掲載された尺度で表示しています。IRTスコアと平均正答率は別の尺度です。';
    if (comparison.status === 'blocked') return;
    const rows = [[school, school?.geography.label || '自校'], [ref, ref.geography.label]].filter(([stat]) => observed(stat?.mean) !== null);
    if (rows.length) setChart({ tooltip: meanTooltip(digits), grid: { left: 12, right: 35, top: 40, bottom: 20, containLabel: true },
      xAxis: { type: 'category', data: rows.map(row => row[1]) }, yAxis: { type: 'value', name: unit, min: item.scale.minimum ?? undefined, max: item.scale.kind === 'percentCorrect' ? 100 : undefined },
      series: [{ name: '平均', type: 'bar', barMaxWidth: 70, data: rows.map(([stat]) => ({ value: roundTo(observed(stat.mean), digits), itemStyle: barStyle(stat, ref) })), label: { show: true, position: 'top', formatter: params => meanText(params.value, digits) } }] });
  }
  function renderConditional(table, item, subject, school, ref, comparison) {
    const unit = meanUnit(subject), digits = meanDigits(subject?.scale), diffs = comparison.status === 'comparable' ? comparison.differences?.values : null;
    const rows = ref.values.map(value => { const ownRow = school?.values.find(row => row.code === value.code); return [categoryLabel(item, value.code), ownRow ? cellText(ownRow.mean, '', digits) : '未入力', cellText(value.mean, '', digits), meanText(shownDifference(observed(ownRow?.mean), observed(value.mean), digits, diffs?.find(row => row.code === value.code)?.difference), digits, true), ownRow ? cellText(ownRow.count, '人') : '未入力', cellText(value.count, '人')]; });
    dataTable(table, ['回答', '自校平均', ref.geography.label + '平均', '差（' + (comparison.differences ? display(comparison.differences.unit) : unit) + '）', '自校人数', '比較先人数'], rows, '回答ごとの教科平均（' + unit + '）。人数が未掲載の場合は「未提供」と表示します。');
    byId('surveyChartNote').textContent = '回答した群ごとの平均です。回答と教科結果の関連を示すもので、因果関係を示しません。';
    if (comparison.status === 'blocked') return;
    if (!subject || subject.scale.unit === 'unknown' || subject.scale.kind === 'unknown') { byId('surveyChartNote').textContent += ' 尺度の単位を確認できないためグラフは表示しません。'; return; }
    const values = [[school, school?.geography.label || '自校'], [ref, ref.geography.label]].filter(([stat]) => stat && stat.values.some(value => observed(value.mean) !== null));
    if (values.length) setChart({ tooltip: meanTooltip(digits), legend: { bottom: 4, itemGap: 18 }, grid: { left: 12, right: 35, top: 40, bottom: 80, containLabel: true },
      xAxis: { type: 'category', data: ref.values.map(value => categoryLabel(item, value.code)), axisLabel: { width: 100, overflow: 'break', interval: 0 } },
      yAxis: { type: 'value', name: unit, min: subject.scale.minimum ?? undefined, max: subject.scale.kind === 'percentCorrect' ? 100 : undefined },
      series: values.map(([stat, label]) => ({ name: label, type: 'bar', itemStyle: barStyle(stat, ref), barMaxWidth: 35, data: ref.values.map(value => { const mean = observed(stat.values.find(row => row.code === value.code)?.mean); return mean === null ? null : roundTo(mean, digits); }) })) }, 340);
  }
  function crossPercent(stat, rowCode, groupCode) {
    if (!stat) return null;
    const row = stat.rows.find(value => value.code === rowCode), cell = row?.values.find(value => value.code === groupCode);
    if (observed(cell?.publishedPercent) !== null) return observed(cell.publishedPercent);
    const value = observed(cell?.value); if (value === null) return null;
    if (stat.basis === 'percent') return value;
    const denominator = stat.normalization === 'column' ? observed(stat.groups.find(value => value.code === groupCode)?.count) : stat.normalization === 'row' ? observed(row?.count) : observed(stat.denominator.count);
    return denominator !== null && denominator > 0 ? 100 * value / denominator : null;
  }
  function renderCross(table, item, subject, school, ref, comparison) {
    const normalization = { column: '教科の各群内における回答の割合', row: '各回答内における教科の群の割合', total: '表全体の対象者に対する割合' }[ref.normalization] || '割合の分母は未確認';
    const rows = [];
    ref.rows.forEach(row => ref.groups.forEach(group => {
      const left = crossPercent(school, row.code, group.code), right = crossPercent(ref, row.code, group.code);
      const raw = row.values.find(value => value.code === group.code);
      const delta = comparison.status === 'comparable' ? comparison.differences?.rows?.find(value => value.code === row.code)?.values?.find(value => value.code === group.code)?.difference : null;
      rows.push([categoryLabel(item, row.code), group.label, left === null ? (school ? '未提供' : '未入力') : percentText(left) + '%', right === null ? cellText(raw?.value) : percentText(right) + '%', percentText(shownDifference(left, right, percentDigits, delta), true)]);
    }));
    dataTable(table, ['回答', '教科の群', '自校', ref.geography.label, '差（ポイント）'], rows, (subject?.text || '教科') + ' ／ ' + normalization);
    byId('surveyChartNote').textContent = normalization + '。実際に対応付けられた公開クロス表を表示しています。学校の回答分布だけからクロス表は作成しません。';
    if (comparison.status === 'blocked' || ref.normalization !== 'column') return;
    const options = ref.rows.filter(row => ref.groups.every(group => crossPercent(ref, row.code, group.code) !== null));
    if (options.length !== ref.rows.length) return;
    setChart({ tooltip: percentTooltip, legend: legendStyle, grid: { left: 10, right: 30, top: 25, bottom: 85, containLabel: true },
      xAxis: stackedPercentAxis, yAxis: { type: 'category', data: ref.groups.map(group => ref.geography.label + ' ' + group.label), inverse: true },
      series: options.map((row, index) => ({ name: categoryLabel(item, row.code), type: 'bar', stack: 'cross', itemStyle: { color: optionColor(index), borderColor: '#fff', borderWidth: 1 }, barMaxWidth: 30, data: ref.groups.map(group => chartPercent(crossPercent(ref, row.code, group.code))) })) }, Math.max(280, ref.groups.length * 45 + 120));
  }
  function renderDetails(data, school, ref, wave) {
    const details = byId('surveySourceDetails'); details.replaceChildren();
    for (const [label, stat] of [['比較先', ref], ['自校', school]]) {
      if (!stat) continue;
      const origin = source(data, stat.sourceId);
      details.append(element('h4', label + '：' + stat.geography.label + ' ／ ' + display(stat.ownership)));
      definitionList(details, [
        ['観測単位', display(stat.observationUnit)], ['対象条件', stat.population.definition || '未確認'],
        ['分母の定義', stat.denominator.definition || '未確認'], ['対象人数', cellText(stat.denominator.count, stat.observationUnit === 'school' ? '校' : '人')],
        ['資料・学校結果', origin?.title || '未確認'], ['発行元', origin?.publisher || '未確認'], ['ファイル', origin?.fileName || '未記録'],
        ['取込日時', origin?.importedAt || '未記録'], ['結果の版', String(stat.version || stat.revision || 1)],
      ]);
      if (origin?.url && /^https?:\/\//i.test(origin.url)) {
        const link = element('a', '公式の出典を開く（オンライン・別タブ）'); link.href = origin.url; link.target = '_blank'; link.rel = 'noopener noreferrer'; details.append(link);
      }
      const definition = instrument(data, stat.instrumentId);
      if (definition?.locations?.length) paragraph(details, '質問・選択肢の掲載箇所：' + definition.locations.map(location => (source(data, location.sourceId)?.fileName || '') + ' ／ ' + location.sheet + ' ' + location.range).join(' ／ '));
      if (origin?.locations?.length) {
        const allLocations = element('details'); allLocations.append(element('summary', '資料全体のシート範囲'));
        paragraph(allLocations, origin.locations.map(location => location.sheet + ' ' + location.range).join(' ／ ')); details.append(allLocations);
      }
      if (origin?.fingerprint) paragraph(details, 'ファイル指紋：' + (typeof origin.fingerprint === 'string' ? origin.fingerprint : JSON.stringify(origin.fingerprint)) + '（内容の識別用です）');
      messages(details, [...(origin?.notes || []), ...stat.notes]);
      const wrap = element('div', undefined, 'table-wrap');
      dataTable(wrap, ['項目', '元の値', '欠測状態', '掲載箇所'], [...rawFields(stat, data).values()].map(({ label: key, cell }) => [key,
        cell?.provenance?.raw !== undefined && cell.provenance.raw !== null ? String(cell.provenance.raw) : cell?.status === 'observed' ? String(cell.value) : '—',
        cell?.status === 'observed' ? '掲載・入力あり' : display(cell?.status || 'notProvided'),
        cell?.provenance ? cell.provenance.sheet + ' ' + cell.provenance.range + (cell.provenance.derivation === 'sum' ? '（掲載人数の合計）' : '') : '—']), label + 'の元の掲載値・入力値'); details.append(wrap);
    }
    if (wave) paragraph(details, 'この調査回の質問・比較先は作成時の版に固定しています。通常の名簿の進級・卒業・削除では、保存済みの学校結果は変わりません。');
  }
  function bindFilePicker(buttonId, inputId, read) {
    const button = byId(buttonId), input = byId(inputId);
    button.onclick = () => input.click();
    const select = files => {
      if (!files.length || button.disabled) return;
      if (!input.multiple && files.length > 1) { notify('記入済みの自校用Excelを1つ選んでください。', true); return; }
      read(files);
    };
    input.onchange = () => { const files = Array.from(input.files); input.value = ''; select(files); };
    button.ondragover = event => {
      if (!event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = button.disabled ? 'none' : 'copy';
      button.classList.toggle('is-dragging', !button.disabled);
    };
    button.ondragleave = () => button.classList.remove('is-dragging');
    button.ondrop = event => {
      event.preventDefault(); button.classList.remove('is-dragging');
      select(Array.from(event.dataTransfer.files));
    };
  }
  function attach(api) {
    if (host) return;
    host = api;
    ready = !!(root.GD_SURVEY && root.GD_SURVEY_STATE && typeof root.GD_SURVEY_STATE.getAvailableReferences === 'function' && root.GD_SURVEY_IMPORT && root.GD_SURVEY_TEMPLATES && root.XLSX);
    byId('surveyUnavailable').hidden = ready;
    csvReady = ready && !!root.GD_SURVEY_CSV && typeof root.TextDecoder === 'function';
    byId('surveyCsvMode').disabled = !csvReady;
    byId('surveyCsvSampleBtn').disabled = !csvReady;
    byId('surveyStartBtn').disabled = !ready;
    byId('surveyOfficialOpenBtn').disabled = !ready;
    // With bundled files the manual download-and-upload path starts folded; without them it is the only path.
    byId('surveyBundled').hidden = byId('surveyBundledSource').hidden = !bundledSurvey();
    byId('surveyOfficialManual').open = !bundledSurvey();
    byId('surveyOfficialManualHint').hidden = !bundledSurvey();
    byId('surveyBundledBtn').disabled = !ready || !bundledSurvey();
    byId('surveyBundledBtn').onclick = readBundled;
    byId('surveyStartBtn').onclick = () => { if (ready) host.startAggregate(); };
    bindFilePicker('surveyOfficialOpenBtn', 'surveyOfficialInput', readOfficial);
    bindFilePicker('surveySchoolOpenBtn', 'surveySchoolInput', files => readSchool(files[0]));
    bindFilePicker('surveyCsvOpenBtn', 'surveyCsvInput', readCsv);
    byId('surveyCsvSampleBtn').onclick = readCsvSample;
    byId('surveyCsvSchool').onchange = scheduleCsv;
    for (const id of ['surveyWaveDate', 'surveyWaveLabel', 'surveyWaveSchoolLabel', 'surveyWaveOwnership']) byId(id).addEventListener('input', () => { if (byId('surveyCsvMode').checked) scheduleCsv(); });
    for (const type of ['dragover', 'drop']) byId('panel-survey').addEventListener(type, event => {
      if (!event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      if (workflowStep === 'official') byId('surveyOfficialManual').open = true;
    });
    byId('surveyOfficialApplyBtn').onclick = applyOfficial;
    byId('surveyOfficialClearBtn').onclick = () => { clearPreviews(); render(); notify(''); byId('surveyOfficialOpenBtn').focus(); };
    byId('surveyWaveBuilder').onsubmit = createWave;
    byId('surveyWaveBuilder').addEventListener('invalid', event => {
      const details = event.target.closest('details'); if (details) details.open = true;
    }, true);
    document.querySelectorAll('[data-survey-input-kind]').forEach(radio => { radio.onchange = updateModeNote; });
    byId('surveyAdministration').onchange = () => {
      byId('surveySettingsSummary').textContent = byId('surveyAdministration').selectedOptions[0].textContent + ' ・ 設定';
      renderWaveItems();
    };
    document.querySelectorAll('[data-survey-go]').forEach(button => { button.onclick = () => showStep(button.dataset.surveyGo); });
    byId('surveyViewOfficialBtn').onclick = () => {
      waveId = ''; groupKey = ''; referenceId = ''; showStep('compare');
    };
    byId('surveyWaveSearch').oninput = () => renderWaveItems();
    for (const id of ['surveyBenchmarkGroup', 'surveyWavePurpose']) byId(id).onchange = () => { clearPreviews(); selectedReferences.clear(); renderWaveItems(); };
    byId('surveySelectVisibleBtn').onclick = () => { filteredWaveReferences().filter(ref => usable(surveys(), ref)).forEach(ref => selectedReferences.add(ref.id)); renderWaveItems(); };
    byId('surveyClearSelectionBtn').onclick = () => { selectedReferences.clear(); renderWaveItems(); };
    byId('surveyParticipantScope').onchange = () => renderParticipantPreview();
    byId('surveyTemplateMode').onchange = () => { clearPreviews(); if (waveId) waveModes.set(waveId, byId('surveyTemplateMode').value); };
    byId('surveyTemplateScope').onchange = () => { clearPreviews(); byId('surveyTemplateReferenceLabel').hidden = byId('surveyTemplateScope').value !== 'selected'; };
    byId('surveyTemplateReference').onchange = clearPreviews;
    byId('surveyTemplateBtn').onclick = issueTemplate;
    byId('surveySchoolApplyBtn').onclick = applySchool;
    byId('surveyNationalPreviewBtn').onclick = event => {
      const button = event.currentTarget;
      button.setAttribute('aria-expanded', String(button.getAttribute('aria-expanded') !== 'true'));
      render();
    };
    for (const id of ['surveyModeSwitch', 'surveyClearConfirm']) byId(id).onchange = () => { byId('surveySchoolApplyBtn').disabled = !schoolConfirmed(); };
    for (const id of ['surveySchoolLabel', 'surveySchoolOwnership']) byId(id).addEventListener('input', clearPreviews);
    byId('surveyWaveSelect').onchange = event => {
      clearPreviews(); waveId = event.target.value; groupKey = ''; referenceId = '';
      selectedReferences.clear();
      byId('surveyNationalPreviewBtn').setAttribute('aria-expanded', 'false');
      byId('surveySchoolImport').open = !!currentWave() && !currentWave().results.length;
      byId('surveyTemplateMode').value = waveModes.get(waveId) || (currentWave()?.participants?.length ? 'individual' : 'count'); render();
    };
    byId('surveyQuestionSearch').oninput = () => { renderQuestions(); renderResult(); };
    byId('surveyTypeFilter').onchange = () => { renderQuestions(); renderResult(); };
    byId('surveyReferenceSelect').onchange = event => { referenceId = event.target.value; renderResult(); };
    byId('surveyOverviewSort').onchange = () => renderOverview();
    byId('surveyOverviewFilter').onchange = () => renderOverview();
    byId('surveyOverviewMore').onclick = () => { overviewExpanded = !overviewExpanded; renderOverview(); };
    byId('surveyUndoBtn').onclick = () => {
      if (!undoToken) return;
      try { const result = root.GD_SURVEY_STATE.undo(surveys(), undoToken); commit(result.surveys); notify('直前の調査の取り込みを取り消しました。通常テストや指導メモは変更していません。'); }
      catch (error) { notify(error.message, true); }
    };
    root.addEventListener('resize', () => { if (!byId('surveyChart').hidden) instance?.resize(); });
    contextChanged(); document.documentElement.dataset.surveyInitialized = ready ? 'true' : 'false';
  }
  root.GD_SURVEY_UI = Object.freeze({ attach, render, contextChanged });
})(window);
