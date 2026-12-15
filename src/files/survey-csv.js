/* Bounded, offline reader for the per-school/per-student CSV layout that MEXT publishes for boards of education. */
(function (root, factory) {
  'use strict';
  const api = factory(root, typeof require === 'function' ? require : null);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GD_SURVEY_CSV = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root, requireLocal) {
  'use strict';
  const version = '1.0.0';
  // A school's own files are small; a board's file can hold every school of a municipality.
  const limits = Object.freeze({ files: 3, fileBytes: 32 * 1024 * 1024, rows: 300000, columns: 400, cellCharacters: 2000, students: 5000 });
  const kinds = Object.freeze({ school: '学校', subjects: '生徒_教科', questions: '生徒_質問' });
  const subjectNames = Object.freeze({ 国語: 'japanese', 数学: 'mathematics', 算数: 'mathematics' });
  const questionPrefixes = Object.freeze({ 国語: '国', 数学: '数', 算数: '算', 理科: '理', 英語: '英' });
  const fail = message => new Error('公式CSV：' + message + ' 取込は反映していません。');
  const norm = value => typeof value === 'string' ? value.normalize('NFKC').trim() : '';
  const clone = value => JSON.parse(JSON.stringify(value));
  function freeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.values(value).forEach(freeze); Object.freeze(value); }
    return value;
  }
  function dependencies(options = {}) {
    const get = (name, path) => options[name] || root[name] || (requireLocal && requireLocal(path));
    return { core: get('GD_SURVEY', './survey-core.js'), state: get('GD_SURVEY_STATE', './survey-state.js') };
  }
  async function digest(bytes) {
    const crypto = root.crypto || globalThis.crypto;
    if (!crypto?.subtle) throw fail('このブラウザではファイルの指紋を計算できません。最新のChromeまたはEdgeを使用してください。');
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), n => n.toString(16).padStart(2, '0')).join('');
  }
  function uniqueId(prefix) {
    const crypto = root.crypto || globalThis.crypto;
    if (!crypto?.randomUUID) throw fail('取込に必要な識別子を生成できません。最新のChromeまたはEdgeを使用してください。');
    return prefix + '-' + crypto.randomUUID();
  }

  // The published files are Shift_JIS on boards' systems; a re-saved copy may be UTF-8.
  // Undecodable bytes stop the import rather than becoming replacement characters.
  function decode(bytes) {
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(3)), encoding: 'UTF-8' };
    try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'UTF-8' }; }
    catch (_) {
      try { return { text: new TextDecoder('shift_jis', { fatal: true }).decode(bytes), encoding: 'Shift_JIS' }; }
      catch (error) { throw fail('文字コードを判別できません。文部科学省の形式（Shift_JISまたはUTF-8）のCSVを選んでください。'); }
    }
  }
  // RFC 4180 with CRLF or LF. Quoted fields may contain commas and line breaks.
  function parseCsv(text, lim = limits) {
    const rows = []; let row = [], field = '', quoted = false, i = 0, line = 1;
    const push = () => {
      if (field.length > lim.cellCharacters) throw fail(line + '行目に長すぎる値があります。');
      row.push(field); field = '';
      if (row.length > lim.columns) throw fail('列数が上限を超えています。');
    };
    const end = () => {
      push();
      if (!(row.length === 1 && row[0] === '')) { rows.push(row); if (rows.length > lim.rows + 1) throw fail('行数が上限を超えています。'); }
      row = []; line++;
    };
    while (i < text.length) {
      const c = text[i];
      if (quoted) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i += 2; continue; } quoted = false; i++; continue; }
        field += c; i++; continue;
      }
      if (c === '"' && field === '') { quoted = true; i++; continue; }
      if (c === ',') { push(); i++; continue; }
      if (c === '\r' && text[i + 1] === '\n') { end(); i += 2; continue; }
      if (c === '\n' || c === '\r') { end(); i++; continue; }
      field += c; i++;
    }
    if (quoted) throw fail('引用符が閉じられていません。');
    if (field !== '' || row.length) end();
    return rows;
  }

  // Recognise a file by its header, never by its name. Header labels are compared after NFKC.
  function identify(header) {
    const names = header.map(norm), has = name => names.includes(name);
    const level = names[0] === '中学校設置者コード' ? 'lowerSecondary' : names[0] === '小学校設置者コード' ? 'elementary' : null;
    if (!level || !has('学校コード') || !has('学校名')) throw fail('1列目が「中学校設置者コード」または「小学校設置者コード」で、学校コード・学校名を含む文部科学省形式のCSVを選んでください。');
    if (new Set(names).size !== names.length) throw fail('同じ見出しの列が複数あります。');
    const person = level === 'elementary' ? '児童' : '生徒';
    if (!has('答案番号')) {
      if (!names.some(n => n.startsWith('実施人数_'))) throw fail('学校ファイルの見出しを確認できません。');
      return { kind: 'school', level, person };
    }
    if (names.some(n => new RegExp('^' + person + '質問_\\d{3}$').test(n))) return { kind: 'questions', level, person };
    if (names.some(n => n.startsWith('正答数_'))) return { kind: 'subjects', level, person };
    throw fail('答案番号はありますが、' + person + '質問または正答数の列がありません。');
  }

  function readFile(file, index) {
    const bytes = file.bytes;
    if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > limits.fileBytes) throw fail('空でない32MB以内のCSVファイルを選んでください。');
    const { text, encoding } = decode(bytes), rows = parseCsv(text);
    if (rows.length < 2) throw fail((file.name || (index + 1) + '件目') + 'にデータ行がありません。');
    const header = rows[0].map(norm), info = identify(header);
    rows.slice(1).forEach((row, n) => { if (row.length !== header.length) throw fail((file.name || kinds[info.kind]) + 'の' + (n + 2) + '行目の列数が見出しと一致しません。'); });
    const column = name => header.indexOf(name);
    return { ...info, name: typeof file.name === 'string' ? file.name : null, encoding, header, rows: rows.slice(1).map(r => r.map(v => v.trim())), column, bytes };
  }

  const orderOf = code => code.split('-').map(Number);
  const officialOrder = (a, b) => { const x = orderOf(a), y = orderOf(b); return x[0] - y[0] || (x[1] || 0) - (y[1] || 0); };
  // The layout numbers the general question columns 001, 002, … in the order of the
  // official question numbers, one column per sub-item (令和7年度: 001=（１）, 029=（２９－１）,
  // 083=（７１－４）). The CSV header itself carries no question number, so the mapping
  // relies on the national question list of the same year being complete.
  function generalMapping(file, codes) {
    const re = new RegExp('^' + file.person + '質問_(\\d{3})$'), columns = [];
    file.header.forEach((name, index) => { const m = re.exec(name); if (m) columns.push({ index, number: Number(m[1]), name }); });
    columns.sort((a, b) => a.number - b.number);
    if (columns.some((c, i) => c.number !== i + 1)) throw fail(file.person + '質問の列番号が001から連続していません。');
    if (columns.length !== codes.length) throw fail(file.person + '質問の列が' + columns.length + '列、取り込んだ全国資料の質問が' + codes.length + '問で一致しません。年度・学校段階が違うCSVか、まだ対応していない年度の形式です。');
    return new Map(columns.map((c, i) => [codes[i], { index: c.index, header: c.name }]));
  }
  // Subject-attached questions name themselves: 国語・生徒質問回答_001 = （国１）, 理科・生徒質問回答1_002 = （理１－２）.
  function subjectQuestionMapping(file) {
    const re = new RegExp('^(国語|数学|算数|理科|英語)・' + file.person + '質問回答(\\d*)_(\\d{3})$'), map = new Map();
    file.header.forEach((name, index) => {
      const m = re.exec(name); if (!m) return;
      const code = questionPrefixes[m[1]] + (m[2] ? m[2] + '-' : '') + Number(m[3]);
      if (map.has(code)) throw fail('同じ質問番号の列が複数あります：' + name);
      map.set(code, { index, header: name, subject: m[1] });
    });
    return map;
  }
  function scoreColumns(file) {
    const result = new Map();
    for (const [label, subject] of Object.entries(subjectNames)) {
      const index = file.column('正答数_' + label);
      if (index < 0) continue;
      const items = file.header.filter(name => name.startsWith('解答正誤_' + label + '_')).length;
      result.set(subject, { label, index, date: file.column('実施日_' + label), items });
    }
    return result;
  }

  const plain = value => /^\d+$/.test(value) ? Number(value) : NaN;
  function questionCell(instrument, raw, participated, where) {
    const base = { instrumentId: instrument.id, value: null };
    if (!participated) return { ...base, status: 'notParticipating' };
    if (raw === '') return { ...base, status: 'notAssigned' };
    const n = plain(raw);
    if (n === 0) return { ...base, status: 'noResponse' };
    if (n === 99) {
      if (instrument.options.some(o => o.code === 'other')) return { ...base, value: 'other', status: 'observed' };
      return { ...base, status: 'invalid' };
    }
    const code = String(n);
    if (!Number.isInteger(n) || !instrument.options.some(o => o.code === code && o.responseStatus === 'answered')) throw fail(where + '：回答コード「' + raw + '」は全国資料の選択肢にありません。');
    return { ...base, value: code, status: 'observed' };
  }
  function scoreCell(instrument, raw, date, score, where) {
    const base = { instrumentId: instrument.id, value: null };
    // Only 当日実施 enters the official averages; 後日実施 and 未実施 are outside the population.
    if (date !== '1') return { ...base, status: 'notParticipating' };
    if (raw === '') return { ...base, status: 'unknown' };
    const n = plain(raw);
    if (!Number.isSafeInteger(n) || n > score.items) throw fail(where + '：正答数「' + raw + '」は0〜' + score.items + 'の整数ではありません。');
    const cell = { ...base, value: 100 * n / score.items, status: 'observed' };
    if (Number.isSafeInteger(instrument.rawScoreMaximum)) cell.rawScore = n;
    return cell;
  }

  function codesFor(surveys, year, level) {
    const codes = new Set();
    for (const i of surveys.instruments) {
      if (i.kind === 'question' && i.respondent === 'student' && i.year === year && i.schoolLevel === level && /^\d+(-\d+)?$/.test(i.code)) codes.add(i.code);
    }
    return [...codes].sort(officialOrder);
  }

  /**
   * Reads the files and prepares one new official wave with the school's students
   * fixed as participants. Returns the candidate dataset and a school plan; nothing is
   * committed until the caller applies the plan to that candidate.
   */
  async function prepareImport(surveys, files, options = {}) {
    const { core, state } = dependencies(options);
    const errors = core.validate(surveys);
    if (errors.length) throw new Error('調査データを確認してください。' + errors.slice(0, 3).join(' '));
    if (!Array.isArray(files) || !files.length || files.length > limits.files) throw fail('学校・生徒_教科・生徒_質問のCSVを1〜3ファイル選んでください。');
    const read = files.map(readFile), byKind = {};
    for (const file of read) {
      if (byKind[file.kind]) throw fail(kinds[file.kind] + 'のCSVが複数選ばれています。');
      byKind[file.kind] = file;
    }
    const level = read[0].level;
    if (read.some(f => f.level !== level)) throw fail('小学校と中学校のCSVが混在しています。');
    if (!byKind.questions && !byKind.subjects) throw fail('生徒の回答を読むため、生徒_質問または生徒_教科のCSVを選んでください。学校ファイルだけでは比較できません。');

    // School: board files hold many schools; the chosen school's rows only.
    const schools = new Map();
    for (const file of read) for (const row of file.rows) {
      const code = row[file.column('学校コード')];
      if (!code) throw fail(kinds[file.kind] + 'に学校コードのない行があります。');
      if (!schools.has(code)) schools.set(code, { code, name: row[file.column('学校名')], ownerCode: row[0] });
    }
    const schoolList = [...schools.values()];
    if (schoolList.length > 1 && !options.schoolCode) return freeze({ ok: false, needsSchool: true, schools: schoolList });
    const school = options.schoolCode ? schools.get(options.schoolCode) : schoolList[0];
    if (!school) throw fail('選んだ学校コードがCSVにありません。');
    const own = file => file.rows.filter(row => row[file.column('学校コード')] === school.code);

    // References: the national tables the user selected, same year, level and grade.
    const refIds = Array.isArray(options.referenceIds) ? options.referenceIds : [];
    const references = refIds.map(id => surveys.references.find(r => r.id === id));
    if (!references.length || references.some(r => !r)) throw fail('比較する全国の質問を選んでください。');
    const instrument = id => surveys.instruments.find(i => i.id === id);
    const definitions = references.flatMap(r => [instrument(r.instrumentId), r.subjectInstrumentId && instrument(r.subjectInstrumentId)].filter(Boolean));
    const years = new Set(definitions.map(i => i.year)), grades = new Set(definitions.map(i => i.grade)), levels = new Set(definitions.map(i => i.schoolLevel));
    if (years.size !== 1 || grades.size !== 1 || levels.size !== 1 || definitions.some(i => i.year === null || i.grade === null)) throw fail('年度・学校段階・学年が1つに揃う全国の質問を選んでください。');
    const [year] = years, [grade] = grades, [nationalLevel] = levels;
    if (nationalLevel !== level) throw fail('CSVは' + (level === 'elementary' ? '小学校' : '中学校') + '、選んだ全国資料は' + (nationalLevel === 'elementary' ? '小学校' : '中学校') + 'です。');

    const questionFile = byKind.questions, subjectFile = byKind.subjects;
    const general = questionFile ? generalMapping(questionFile, codesFor(surveys, year, level)) : new Map();
    const attached = subjectFile ? subjectQuestionMapping(subjectFile) : new Map();
    const scores = subjectFile ? scoreColumns(subjectFile) : new Map();
    const questionColumn = code => general.has(code) ? { file: questionFile, ...general.get(code), participation: questionFile.column('実施_' + questionFile.person + '質問') }
      : attached.has(code) ? { file: subjectFile, ...attached.get(code), participation: subjectFile.column('実施日_' + attached.get(code).subject) } : null;
    if (questionFile && questionFile.column('実施_' + questionFile.person + '質問') < 0) throw fail('生徒_質問に「実施_' + questionFile.person + '質問」の列がありません。');

    const computable = [], skippedItems = [];
    const skip = (label, reason) => skippedItems.push({ label, reason });
    // Say which file would supply a missing column: general questions (1, 12-3) live in 生徒_質問,
    // subject-attached ones (国1, 英1-2) and the correct-answer counts in 生徒_教科.
    const addFile = kind => kinds[kind] + 'のCSVも一緒に選ぶと集計できます。';
    const missingQuestion = code => /^\d/.test(code)
      ? (questionFile ? kinds.questions + 'のCSVにこの質問の列がありません。' : addFile('questions'))
      : (subjectFile ? kinds.subjects + 'のCSVにこの質問の列がありません。' : '教科に付いた質問の列は' + kinds.subjects + 'のCSVにあります。' + addFile('subjects'));
    for (const ref of references) {
      const item = instrument(ref.instrumentId), subject = ref.subjectInstrumentId ? instrument(ref.subjectInstrumentId) : null;
      const label = (item.kind === 'question' ? '質問' + item.code : item.text) + (subject ? ' × ' + subject.text : '');
      if (item.respondent !== 'student') { skip(label, '学校質問は個人のCSVから集計しません。'); continue; }
      if (ref.type === 'crossTab') { skip(label, '全国の四分位の得点境界が未公表のため、学校の生徒を全国の層へ割り当てません。'); continue; }
      if (item.kind === 'question' && !questionColumn(item.code)) { skip(label, missingQuestion(item.code)); continue; }
      const scoreFor = s => s && s.kind === 'subject' ? s : null, subj = scoreFor(subject) || scoreFor(item);
      if (subj) {
        if (subj.scale.kind !== 'percentCorrect' || !scores.has(subj.subject)) {
          skip(label, subj.scale.kind === 'irtScore' ? 'IRTスコアは個人のCSVから計算しません。学校に返却された平均を使ってください。'
            : subjectFile ? kinds.subjects + 'のCSVに' + subj.subject + 'の正答数の列がありません。' : '正答数の列は' + kinds.subjects + 'のCSVにあります。' + addFile('subjects'));
          continue;
        }
        const score = scores.get(subj.subject);
        if (!score.items) { skip(label, '設問ごとの解答正誤の列がなく、満点を確認できません。'); continue; }
        if (Number.isSafeInteger(subj.rawScoreMaximum) && subj.rawScoreMaximum !== score.items) throw fail(subj.text + 'の問題数が全国資料（' + subj.rawScoreMaximum + '問）とCSV（' + score.items + '問）で一致しません。年度が違うCSVの可能性があります。');
      }
      computable.push(ref);
    }
    // One line per table for counting; one line per reason for reading (16 tables with the same fix stay one line).
    const skipped = skippedItems.map(x => x.label + '：' + x.reason);
    const byReason = new Map();
    for (const x of skippedItems) byReason.set(x.reason, (byReason.get(x.reason) || []).concat(x.label));
    const skippedSummary = [...byReason].map(([reason, labels]) => labels.length === 1 ? labels[0] + '：' + reason
      : reason + '（' + labels.length + '件：' + labels.join('、') + '）');
    if (!computable.length) return freeze({ ok: false, needsSchool: false, errors: ['選んだ全国の質問のうち、このCSVから集計できるものがありません。'].concat(skippedSummary) });

    // Participants: every student of the school in the selected student files, fixed at this point.
    const people = new Map();
    for (const file of [questionFile, subjectFile].filter(Boolean)) {
      const seen = new Set(), at = file.column('答案番号');
      for (const row of own(file)) {
        const number = norm(row[at]);
        if (!/^\d{1,10}$/.test(number)) throw fail(kinds[file.kind] + 'に答案番号が数字でない行があります。');
        if (seen.has(number)) throw fail(kinds[file.kind] + 'で答案番号' + number + 'が重複しています。');
        seen.add(number);
        if (!people.has(number)) people.set(number, {});
        people.get(number)[file.kind] = row;
      }
    }
    if (!people.size) throw fail('選んだ学校の生徒の行がありません。');
    if (people.size > limits.students) throw fail('1校の生徒数の上限を超えています。');
    const participants = [...people.keys()].sort().map(number => ({ id: 'mext-' + number, name: null, grade, className: null, number }));

    const instrumentIds = [...new Set(computable.flatMap(r => [r.instrumentId, r.subjectInstrumentId].filter(Boolean)))];
    const records = participants.map(p => {
      const rows = people.get(p.number);
      return { participantId: p.id, values: instrumentIds.map(id => {
        const item = instrument(id), where = '答案番号' + p.number + '・' + (item.kind === 'question' ? '質問' + item.code : item.text);
        if (item.kind === 'question') {
          const col = questionColumn(item.code), row = rows[col.file.kind];
          if (!row) return { instrumentId: id, value: null, status: 'notParticipating' };
          // General questions: 実施_生徒質問 = 1. Subject questions are answered with that subject's test, on the day or later.
          const flag = col.participation >= 0 ? row[col.participation] : '1';
          return questionCell(item, row[col.index], col.file === questionFile ? flag === '1' : flag === '1' || flag === '2', where);
        }
        const score = scores.get(item.subject), row = rows.subjects;
        if (!row) return { instrumentId: id, value: null, status: 'notParticipating' };
        return scoreCell(item, row[score.index], score.date >= 0 ? row[score.date] : '1', score, where);
      }) };
    });

    // School file: identity and published counts only; national school-level tables are not loaded here.
    const warnings = [];
    if (byKind.school) {
      const rows = own(byKind.school);
      if (rows.length !== 1) throw fail('学校ファイルに選んだ学校の行が' + rows.length + '行あります。');
      for (const score of scores.values()) {
        const at = byKind.school.column('実施人数_' + score.label); if (at < 0) continue;
        const published = plain(rows[0][at]), counted = own(subjectFile).filter(row => (score.date >= 0 ? row[score.date] : '1') === '1').length;
        if (Number.isInteger(published) && published !== counted) warnings.push(score.label + 'の実施人数が学校ファイル（' + published + '人）と生徒_教科（当日実施 ' + counted + '人）で異なります。学校ファイルの集計条件を確認してください。');
      }
    }
    const ownership = options.ownership || (/^7/.test(school.ownerCode) ? 'public' : 'unknown');
    const fingerprint = await digest(new TextEncoder().encode((await Promise.all(read.map(f => digest(f.bytes)))).join(',')));
    const columnName = n => { let s = ''; for (n++; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
    const source = { id: uniqueId('school-source'), kind: 'schoolIndividual', title: '全国学力・学習状況調査 文部科学省形式CSV', publisher: options.schoolLabel || '自校', url: null,
      fileName: read.map(f => f.name).filter(Boolean).join('、').slice(0, 1000) || null, importedAt: options.importedAt || new Date().toISOString(),
      fingerprint: { algorithm: 'sha256', value: fingerprint }, reader: { id: 'mext-official-csv', version },
      locations: read.map(f => ({ sheet: kinds[f.kind], range: 'A1:' + columnName(f.header.length - 1) + (f.rows.length + 1) })),
      notes: ['文部科学省が公開するCSVレイアウト（教育委員会・学校向け）を読み取りました。' + school.code + 'の行だけを使っています。',
        '列と質問番号の対応は、同じ年度の全国資料の質問番号の順序で決めています（質問番号の見出しはCSVにありません）。',
        '回答0は無回答、99はその他、空欄は未出題（ランダム質問など）、未実施は調査不参加として扱いました。正答数は当日実施の生徒だけを集計しています。'] };
    const waveId = options.waveId || uniqueId('survey-wave');
    const { surveys: candidate } = state.createWave(surveys, { id: waveId, label: options.label || year + '年度 全国学力・学習状況調査（公式CSV）',
      administeredOn: options.administeredOn, administration: 'official', referenceIds: refIds, ownership,
      schoolLabel: options.schoolLabel || '自校', participants });
    const responseSet = { id: uniqueId('school-responses'), sourceId: source.id, instrumentIds, records };
    const aggregated = state.aggregateResponses(candidate, waveId, responseSet, { referenceIds: computable.map(r => r.id), source, ownership, schoolLabel: options.schoolLabel || '自校' });
    const plan = state.prepareSchool(candidate, { waveId, source, responseSet, results: aggregated.results });
    const answered = file => file ? own(file).length : 0;
    return freeze({ ok: true, surveys: candidate, waveId, plan,
      preview: { school: { code: school.code, name: school.name }, level, year, students: participants.length,
        files: read.map(f => ({ kind: f.kind, label: kinds[f.kind], name: f.name, encoding: f.encoding, rows: answered(f) })),
        computed: computable.length, results: aggregated.results.length, skipped, skippedSummary, warnings: warnings.concat(aggregated.warnings || []) } });
  }

  // A fictional school in the published layout, built from the national question list that is
  // loaded, so that the CSV import can be tried without real data. Every value is generated:
  // one invented school, invented answer-sheet numbers, and answers drawn from a fixed seed.
  function sample(surveys, options = {}) {
    const students = Number.isInteger(options.students) ? options.students : 60;
    const items = surveys.instruments.filter(i => i.respondent === 'student' && i.definitionStatus === 'complete' && (i.kind === 'question' || i.kind === 'subject'));
    const target = items.filter(i => (options.year == null || i.year === options.year) && (options.level == null || i.schoolLevel === options.level) && i.kind === 'question' && i.schoolLevel !== 'unknown')
      .sort((a, b) => b.year - a.year)[0];
    if (!target) throw fail('サンプルを作る全国資料がありません。先に全国資料を取り込んでください。');
    const { year, schoolLevel: level } = target, elementary = level === 'elementary', person = elementary ? '児童' : '生徒';
    // Answer shares from the loaded national (or other published) distribution, so that the sample looks like a real school.
    const shares = instrument => {
      const ref = (surveys.references || []).filter(r => r.instrumentId === instrument.id && r.type === 'distribution' && Array.isArray(r.values))
        .sort((a, b) => (b.denominator?.count?.value || 0) - (a.denominator?.count?.value || 0))[0];
      return ref ? Object.fromEntries(ref.values.filter(v => v.value?.status === 'observed' && v.value.value > 0).map(v => [v.code, v.value.value])) : {};
    };
    const pick = code => {
      const found = items.filter(i => i.kind === 'question' && i.year === year && i.schoolLevel === level && i.code === code)
        .map(i => ({ instrument: i, codes: i.options.filter(o => o.responseStatus === 'answered').map(o => o.code) }))
        .sort((a, b) => b.codes.length - a.codes.length);
      const weights = Object.assign({}, ...found.map(f => shares(f.instrument)).reverse());
      const choices = found[0]?.codes || [];
      return Object.assign(choices, { weights: choices.map(c => weights[c] || 0) });
    };
    const pad = n => String(n).padStart(3, '0');
    const general = codesFor(surveys, year, level).map(code => ({ code, choices: pick(code) }));
    const labels = elementary ? { japanese: '国語', mathematics: '算数', science: '理科' } : { japanese: '国語', mathematics: '数学', science: '理科', english: '英語' };
    const subjects = [];
    for (const [subject, label] of Object.entries(labels)) {
      const def = items.find(i => i.kind === 'subject' && i.year === year && i.schoolLevel === level && i.subject === subject);
      if (!def) continue;
      // Subject-attached questions: 国1 → 国語・生徒質問回答_001, 英1-2 → 英語・生徒質問回答1_002.
      const pattern = new RegExp('^' + questionPrefixes[label] + '(\\d+)(?:-(\\d+))?$');
      const attached = [...new Set(items.filter(i => i.kind === 'question' && i.year === year && i.schoolLevel === level && pattern.test(i.code)).map(i => i.code))]
        .map(code => {
          const [, a, b] = pattern.exec(code);
          return { code, choices: pick(code), order: [Number(a), Number(b || 0)], header: label + '・' + person + '質問回答' + (b ? a : '') + '_' + pad(Number(b || a)) };
        })
        .sort((x, y) => x.order[0] - y.order[0] || x.order[1] - y.order[1]);
      // Only a percent-correct subject has the 正答数 columns that the reader averages; an IRT subject keeps its questions.
      const scored = def.scale?.kind === 'percentCorrect' && subjectNames[label] === subject;
      const count = Number.isSafeInteger(def.rawScoreMaximum) && def.rawScoreMaximum > 0 ? def.rawScoreMaximum : 15;
      subjects.push({ label, items: scored ? count : 0, attached });
    }
    const scored = subjects.filter(s => s.items);
    let seed = 20260417;
    const random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    // Each question's shares follow the published distribution, shifted a little for this fictional school; abler
    // students lean slightly towards option 1, usually the most positive answer. Without published shares, ability decides.
    const tilted = new Map();
    const schoolShares = choices => {
      if (!tilted.has(choices)) {
        const base = choices.weights.map(w => w * Math.exp((random() - 0.5) * 0.5)), total = base.reduce((a, b) => a + b, 0);
        tilted.set(choices, total > 0 ? base.map(w => w / total) : null);
      }
      return tilted.get(choices);
    };
    const answer = (choices, ability) => {
      const r = random();
      if (r < 0.01) return '0';
      if (r < 0.015) return '99';
      if (!choices.length) return '0';
      const shares = choices.weights && schoolShares(choices);
      if (shares) {
        const lean = shares.map((w, i) => w * Math.exp((ability - 0.5) * (choices.length - 1 - 2 * i) / Math.max(1, choices.length - 1) * 0.6));
        let point = random() * lean.reduce((a, b) => a + b, 0);
        for (let i = 0; i < choices.length; i++) { point -= lean[i]; if (point < 0) return choices[i]; }
        return choices[choices.length - 1];
      }
      const lean = Math.min(choices.length - 1, Math.max(0, Math.floor((1 - ability) * choices.length * 0.8 + random() * choices.length * 0.6)));
      return choices[lean];
    };
    const identity = elementary ? '小学校設置者コード' : '中学校設置者コード';
    const head = [identity, '学校コード', '都道府県名', '設置者名', '学校種', '学校名'];
    const school = ['7999999', 'S999999999999', '架空県', '架空市教育委員会', elementary ? '1' : '2', elementary ? '架空小学校' : '架空中学校'];
    // One student skipped the questionnaire, one sat the tests on a later day and one missed them.
    const people = Array.from({ length: students }, (_, i) => {
      const ability = Math.min(0.98, Math.max(0.02, (random() + random() + random()) / 3));
      return { number: String(9000001 + i), sex: String(1 + (i % 2)), ability, questions: i !== 7, sitting: i === 12 ? '2' : i === 21 ? '0' : '1' };
    });
    const csv = rows => '﻿' + rows.map(row => row.join(',')).join('\r\n') + '\r\n';
    const questionRows = [head.concat(['答案番号', '性別', '実施_' + person + '質問'], general.map((_, i) => person + '質問_' + pad(i + 1)))]
      .concat(people.map(p => school.concat([p.number, p.sex, p.questions ? '1' : '0'], general.map(q => p.questions ? answer(q.choices, p.ability) : ''))));
    const subjectHead = head.concat(['答案番号', '性別'], subjects.map(s => '実施日_' + s.label), scored.map(s => '正答数_' + s.label),
      scored.flatMap(s => Array.from({ length: s.items }, (_, i) => '解答正誤_' + s.label + '_' + (i + 1))),
      subjects.flatMap(s => s.attached.map(q => q.header)));
    const subjectRows = [subjectHead].concat(people.map(p => {
      const absent = p.sitting === '0';
      const marks = scored.map(s => Array.from({ length: s.items }, (_, i) => {
        if (absent) return '';
        const r = random(), difficulty = (i + 1) / (s.items + 1);
        return r < p.ability + 0.35 - difficulty * 0.7 ? '1' : r > 0.97 ? '0' : '5';
      }));
      const correct = marks.map(m => absent ? '' : String(m.filter(x => x === '1').length));
      const attached = subjects.flatMap(s => s.attached.map(q => absent ? '' : answer(q.choices, p.ability)));
      return school.concat([p.number, p.sex], subjects.map(() => p.sitting), correct, marks.flat(), attached);
    }));
    const onDay = String(people.filter(p => p.sitting === '1').length);
    const schoolRows = [head.concat(scored.map(s => '実施人数_' + s.label)), school.concat(scored.map(() => onDay))];
    const encode = text => new TextEncoder().encode(text);
    const files = [{ name: 'サンプル_' + person + '_質問.csv', bytes: encode(csv(questionRows)) }];
    if (subjects.length) files.push({ name: 'サンプル_' + person + '_教科.csv', bytes: encode(csv(subjectRows)) });
    if (scored.length) files.push({ name: 'サンプル_学校.csv', bytes: encode(csv(schoolRows)) });
    return { year, level, files };
  }

  return Object.freeze({ version, limits, kinds, decode, parseCsv, identify, prepareImport, sample, _internal: { generalMapping, officialOrder } });
});
