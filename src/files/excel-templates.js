/* Styled, local-only Excel templates. SheetJS imports remain independent of the writer. */
(function (root) {
  'use strict';
  const color = { navy: 'FF18334F', blue: 'FF245B86', ink: 'FF21384F', muted: 'FF5D6F80',
    yellow: 'FFFFF5D6', gray: 'FFF1F4F8', line: 'FFCFD8E3', pale: 'FFECF3F9', white: 'FFFFFFFF' };
  function format(fill, options = {}) {
    const { bold = false, size = 11, center = false, border = true, textColor = color.ink, indent = 0, numFmt } = options;
    return { font: { name: 'Noto Sans CJK JP', size, bold, color: { argb: textColor } },
      fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } },
      alignment: { vertical: 'middle', horizontal: center ? 'center' : 'left', wrapText: true, indent },
      ...(border ? { border: Object.fromEntries(['top', 'bottom', 'left', 'right'].map(k => [k, { style: 'thin', color: { argb: color.line } }])) } : {}),
      ...(numFmt ? { numFmt } : {}) };
  }
  const style = {
    title: format(color.navy, { size: 22, bold: true, textColor: color.white, border: false, indent: 1 }),
    subtitle: format(color.white, { textColor: color.muted, border: false }),
    steps: format(color.pale, { bold: true, border: false }),
    legend: format(color.yellow, { size: 10, border: false }),
    note: format(color.white, { size: 10, textColor: color.muted, border: false }),
    section: format(color.blue, { bold: true, textColor: color.white, border: false, indent: 1 }),
    header: format(color.blue, { bold: true, center: true, textColor: color.white }),
    hint: format(color.pale, { size: 10, center: true, textColor: color.muted }),
    label: format(color.pale, { bold: true }),
    input: format(color.yellow), inputCenter: format(color.yellow, { center: true }),
    date: format(color.yellow, { center: true, numFmt: 'yyyy/mm/dd' }),
    auto: format(color.gray), autoCenter: format(color.gray, { center: true }),
    autoSmall: format(color.gray, { size: 9 }), autoBig: format(color.gray, { size: 18, center: true, bold: true }),
  };
  const hints = ['1〜3', '組だけ（例：1、A）', '1〜99', '姓名を入力'];
  // Never pass user-supplied objects (formula/result, hyperlinks or rich text) to a writer.
  function safeValue(value) {
    if (value == null) return '';
    if (typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))) return value;
    throw new Error('Excelに出力する値は文字列または有限な数値にしてください。');
  }
  function cell(X, ws, row, col, value, s = style.input) {
    const key = X.utils.encode_cell({ r: row, c: col });
    ws[key] = { t: typeof value === 'number' ? 'n' : 's', v: safeValue(value), s };
    if (s.numFmt) ws[key].z = s.numFmt;
  }
  function band(X, ws, row, first, last, value, s, height) {
    for (let c = first; c <= last; c++) cell(X, ws, row, c, c === first ? value : '', s);
    ws['!merges'].push({ s: { r: row, c: first }, e: { r: row, c: last } });
    ws['!rows'][row] = { hpt: height };
  }
  function makeSheet(X, wb, name, widths, lastRow, landscape = false) {
    const ws = { '!ref': X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: lastRow, c: widths.length - 1 } }),
      '!cols': widths.map(wch => ({ wch })), '!rows': Array.from({ length: lastRow + 1 }, () => ({ hpt: 24 })),
      '!merges': [], '!validations': [], '!landscape': landscape,
      '!printArea': `A1:${X.utils.encode_cell({ r: lastRow, c: widths.length - 1 })}` };
    X.utils.book_append_sheet(wb, ws, name);
    return ws;
  }
  function header(X, ws, lastCol, title, subtitle, steps, note = '') {
    band(X, ws, 0, 0, lastCol, title, style.title, 44);
    band(X, ws, 1, 0, lastCol, subtitle, style.subtitle, 28);
    band(X, ws, 2, 0, lastCol, steps, style.steps, 30);
    band(X, ws, 3, 0, lastCol, '薄い黄色＝入力・選択する欄　／　灰色＝自動表示（編集不要）', style.legend, 28);
    band(X, ws, 4, 0, lastCol, note, style.note, 25);
  }
  function validation(ws, range, config) {
    ws['!validations'].push({ range, rule: { allowBlank: true, showInputMessage: true, showErrorMessage: true, errorStyle: 'stop', ...config } });
  }
  function rosterTemplate(X) {
    const wb = X.utils.book_new();
    for (const example of [false, true]) {
      const ws = makeSheet(X, wb, example ? '記入例' : '名簿入力', [13, 16, 17, 32], example ? 20 : 113);
      header(X, ws, 3, '名簿登録' + (example ? ' ／ 記入例' : ''),
        '名簿だけを登録。生徒IDは自動発行し、テストは別ファイルで登録します。',
        '1 名簿を貼り付ける　→　2 Excelを保存する　→　3 アプリで読み込む',
        example ? '記入例はすべて架空です。「名簿入力」シートにご自身の名簿を入力してください。' : '10行目から入力します。行が足りない場合は下へ追加できます。');
      band(X, ws, 5, 0, 3, '入力する名簿　｜　学年・クラス・出席番号・氏名', style.section, 28);
      ws['!rows'][6] = { hpt: 10 };
      ['学年', 'クラス', '出席番号', '氏名'].forEach((v, c) => cell(X, ws, 7, c, v, style.header));
      hints.forEach((v, c) => cell(X, ws, 8, c, v, style.hint));
      const last = example ? 18 : 113;
      for (let r = 9; r <= last; r++) for (let c = 0; c < 4; c++) cell(X, ws, r, c, '', c === 3 ? style.input : style.inputCenter);
      if (example) {
        [[1, '1', 1, '架空生徒 あおい'], [1, '1', 2, '架空生徒 はると'], [1, '2', 1, '架空生徒 そら'], [1, '3', 1, '架空生徒 しろ']]
          .forEach((row, i) => row.forEach((v, c) => cell(X, ws, 9 + i, c, v, c === 3 ? style.input : style.inputCenter)));
      }
      validation(ws, `A10:A${last+1}`, { type: 'list', formulae: ['"1,2,3"'], promptTitle: '学年', prompt: '1〜3から選択します。', error: '1〜3の整数を入力してください。' });
      validation(ws, `C10:C${last+1}`, { type: 'whole', operator: 'greaterThan', formulae: [0], promptTitle: '出席番号', prompt: '正の整数を入力します。', error: '出席番号は正の整数です。' });
      ws['!freeze'] = { rows: 9, cols: 0 }; ws['!repeatRows'] = '8:9';
    }
    return wb;
  }
  // Guidance for the new-class column: what to type (3 or A) and how it reads (2年3組), per destination grade.
  function classInput(gradeClasses) {
    const short = root.GD_ROSTER.classShortLabel, present = gradeClasses.filter(([, list]) => list.length);
    const kinds = [...new Set(present.map(([, list]) => typeof short(list[0]) === 'number' ? '数字' : '英字'))].join('・');
    const example = list => list[Math.min(2, list.length - 1)];
    return {
      section: `新しい所属　｜　組の${kinds}だけ入力（例：${short(example(present[0][1]))}）`,
      hint: '入力例：' + present.map(([, list]) => `${short(example(list))} → ${example(list)}`).join('、'),
      prompt: list => `組の${typeof short(list[0]) === 'number' ? '数字' : '英字'}だけを選ぶか入力します（例：${short(example(list))} → ${example(list)}）。`,
      // A typed 3 (or A) is shown as 2年3組; the stored value stays the short label the reader expects.
      style: (grade, list) => format(color.yellow, { center: true, numFmt: typeof short(list[0]) === 'number' ? `"${grade}年"0"組";;;@` : `0;-0;;"${grade}年"@"組"` }),
    };
  }
  // An empty styled cell: no value, so a text number format does not show 「2年組」 before input.
  function blank(X, ws, row, col, s) { ws[X.utils.encode_cell({ r: row, c: col })] = { t: 'z', s, z: s.numFmt }; }
  function reassignTemplate(X, data, config) {
    const errors = root.GD_ROSTER.configErrors(config);
    if (errors.length) throw new Error(errors.join('\n'));
    if (root.GD_ROSTER.isWhole(config)) return promotionTemplate(X, data, config);
    const students = root.GD_ROSTER.selectedStudents(data.students, config);
    if (!students.length) throw new Error('対象の名簿がありません。対象を選び直してください。');
    const classes = root.GD_ROSTER.destinations(config), wb = X.utils.book_new();
    const lastRow = 8 + students.length;
    const ws = makeSheet(X, wb, 'クラス替え', [22, 24, 19, 13, 19, 13], lastRow, true);
    header(X, ws, 5, 'クラス替え・所属の訂正', '名簿入りExcel ／ 氏名や生徒IDは変更しません。',
      '1 新クラス・新番号を入力　→　2 読込・確認　→　3 控えを保存して反映',
      config.mode === 'partial' ? '一部変更：変更しない人は新クラス・新番号を両方空欄にします。生徒の行は削除しません。' : '対象全員：全員の新クラス・新番号を記入します。変更しない人も現在と同じ所属を記入します。');
    band(X, ws, 5, 0, 3, '現在の名簿　｜　編集不要', style.section, 28);
    const guide = classInput([[config.grade, classes]]), classStyle = guide.style(config.grade, classes);
    band(X, ws, 5, 4, 5, guide.section, style.section, 28);
    band(X, ws, 6, 0, 5, '新クラスは組の数字・英字だけを選択・入力します。名簿にない生徒は追加されません。点数・支援記録はそのままです。', style.note, 28);
    band(X, ws, 7, 4, 5, guide.hint, style.hint, 22);
    root.GD_ROSTER.headers.forEach((v, c) => cell(X, ws, 8, c, v, style.header));
    students.forEach((s, i) => {
      [s.id, s.name, s.className || '', s.number ?? '', '', ''].forEach((v, c) => c === 4 ? blank(X, ws, 9 + i, c, classStyle) : cell(X, ws, 9 + i, c, v,
        c >= 4 ? style.inputCenter : c === 0 ? style.autoSmall : c === 1 ? style.auto : style.autoCenter));
    });
    validation(ws, `E10:E${lastRow + 1}`, { type: 'list', formulae: ['ReassignClasses'], promptTitle: '新クラス', prompt: guide.prompt(classes), error: '新クラスは候補の組から選んでください。' });
    validation(ws, `F10:F${lastRow + 1}`, { type: 'whole', operator: 'greaterThan', formulae: [0], promptTitle: '新番号', prompt: '正の整数を入力します。', error: '新番号は正の整数です。' });
    ws['!freeze'] = { rows: 9, cols: 4 };
    const settings = makeSheet(X, wb, '発行設定', [22, 45, 3, 22, 3, 16], Math.max(18, classes.length + 7));
    header(X, settings, 3, '発行設定 ／ 編集不要', '設定はアプリの画面で選び、変更する場合はExcelを発行し直します。',
      '記入する場所は「クラス替え」シートの黄色い欄です。');
    root.GD_ROSTER.metadata(config, data.name).forEach(([key, value], i) => {
      cell(X, settings, 6 + i, 0, key, style.label); cell(X, settings, 6 + i, 1, value, style.auto);
    });
    cell(X, settings, 6, 3, '新クラスの候補', style.header);
    cell(X, settings, 6, 5, '入力する値', style.header);
    classes.forEach((name, i) => {
      cell(X, settings, 7 + i, 3, name, style.autoCenter);
      cell(X, settings, 7 + i, 5, root.GD_ROSTER.classShortLabel(name), style.autoCenter);
    });
    // The Excel list offers the short labels (3, A); the reader also accepts the full names of older files.
    wb.Workbook = { Names: [{ Name: 'ReassignClasses', Ref: `'発行設定'!$F$8:$F$${classes.length + 7}` }] };
    return wb;
  }
  function promotionTemplate(X, data, config) {
    const yearErrors = root.GD_ROSTER.promotionYearErrors(data.students, config);
    if (yearErrors.length) throw new Error(yearErrors.join('\n'));
    const students = root.GD_ROSTER.selectedStudents(data.students, config);
    if (!students.length) throw new Error('在籍中の名簿がありません。名簿を確認してください。');
    if (students.length + 9 > root.GD_IMPORT.limits.rows) throw new Error('在籍中の名簿がExcelの行数上限を超えています。学校の管理者に確認してください。');
    const targets = students.map(s => root.GD_ROSTER.promotionTarget(s, config));
    const classes2 = root.GD_ROSTER.destinationsForGrade(config, 2), classes3 = root.GD_ROSTER.destinationsForGrade(config, 3);
    const wb = X.utils.book_new(), lastRow = 8 + students.length;
    const ws = makeSheet(X, wb, 'クラス替え', [22, 24, 19, 13, 13, 19, 13], lastRow, true);
    header(X, ws, 6, '全名簿の進級・卒業', `${config.schoolYear}年度へ ／ 在籍中の名簿全員を、変更前の状態からまとめて更新します。`,
      '1 新クラス・新番号を入力　→　2 全員分を読込・確認　→　3 控えを保存して一括反映',
      '現1年→新2年、現2年→新3年、現3年→卒業。灰色の欄と生徒の行は変更しません。');
    band(X, ws, 5, 0, 4, '現在の名簿・新しい扱い　｜　編集不要', style.section, 28);
    const byGrade = { 2: classes2, 3: classes3 }, promoted = [2, 3].filter(g => targets.some(t => t.action === 'promote' && t.grade === g));
    const guide = classInput((promoted.length ? promoted : [2]).map(g => [g, byGrade[g]]));
    band(X, ws, 5, 5, 6, guide.section, style.section, 28);
    band(X, ws, 6, 0, 6, '新クラスは組の数字・英字だけを入力します。卒業する生徒は空欄のままです。点数・支援記録は削除しません。', style.note, 28);
    band(X, ws, 7, 5, 6, guide.hint, style.hint, 22);
    root.GD_ROSTER.wholeHeaders.forEach((value, col) => cell(X, ws, 8, col, value, style.header));
    students.forEach((student, i) => {
      const target = targets[i], row = i + 9;
      [student.id, student.name, student.className || '', student.number ?? '', target.action === 'graduate' ? '卒業' : '進級', '', ''].forEach((value, col) =>
        col === 5 && target.action === 'promote' ? blank(X, ws, row, col, guide.style(target.grade, byGrade[target.grade])) :
        cell(X, ws, row, col, value, col >= 5 && target.action === 'promote' ? style.inputCenter : col === 0 ? style.autoSmall : col === 1 ? style.auto : style.autoCenter));
      if (target.action === 'promote') {
        validation(ws, 'F' + (row + 1), { type: 'list', formulae: [`ReassignGrade${target.grade}Classes`], promptTitle: `新${target.grade}年のクラス`, prompt: guide.prompt(byGrade[target.grade]), error: `新${target.grade}年の候補の組から選んでください。` });
        validation(ws, 'G' + (row + 1), { type: 'whole', operator: 'greaterThan', formulae: [0], promptTitle: '新番号', prompt: '正の整数を入力します。', error: '新番号は正の整数です。' });
      }
    });
    ws['!freeze'] = { rows: 9, cols: 5 };
    const settings = makeSheet(X, wb, '発行設定', [22, 45, 3, 22, 22, 3, 16, 16], Math.max(18, classes2.length + 7, classes3.length + 7));
    header(X, settings, 4, '発行設定 ／ 編集不要', '組名・クラス数・変更日を変える場合は、画面で選び直して再発行します。',
      '記入する場所は「クラス替え」シートの黄色い欄です。');
    root.GD_ROSTER.metadata(config, data.name).forEach(([key, value], i) => {
      cell(X, settings, 6 + i, 0, key, style.label); cell(X, settings, 6 + i, 1, value, style.auto);
    });
    cell(X, settings, 6, 3, '新2年のクラス', style.header); cell(X, settings, 6, 4, '新3年のクラス', style.header);
    cell(X, settings, 6, 6, '新2年の入力値', style.header); cell(X, settings, 6, 7, '新3年の入力値', style.header);
    const short = root.GD_ROSTER.classShortLabel;
    classes2.forEach((name, i) => { cell(X, settings, 7 + i, 3, name, style.autoCenter); cell(X, settings, 7 + i, 6, short(name), style.autoCenter); });
    classes3.forEach((name, i) => { cell(X, settings, 7 + i, 4, name, style.autoCenter); cell(X, settings, 7 + i, 7, short(name), style.autoCenter); });
    // The Excel lists offer the short labels (3, A); the reader also accepts the full names of older files.
    wb.Workbook = { Names: [
      { Name: 'ReassignGrade2Classes', Ref: `'発行設定'!$G$8:$G$${classes2.length + 7}` },
      { Name: 'ReassignGrade3Classes', Ref: `'発行設定'!$H$8:$H$${classes3.length + 7}` },
    ] };
    return wb;
  }
  // Subjects of the five-subject workbook. Each gets its own score sheet named after it.
  const batchSubjects = ['国語', '数学', '英語', '理科', '社会'];
  const sheetRef = name => `'${name}'`;
  const exampleRoster = () => Array.from({ length: 4 }, (_, i) => ({ id: `架空ID${i+1}`, name: `架空生徒${i+1}`, className: '1年1組', number: i+1 }));
  // One score sheet: roster in A–E, field / perspective / max / question name in rows 7–10, scores from row 11.
  // subject: set for the five-subject workbook, where the sheet name decides the subject and no placeholders are filled in.
  function testScoreSheet(X, wb, name, roster, { example = false, subject = '' } = {}) {
    const lastRow = Math.max(10, roster.length + 9);
    const questionColumns = example ? 5 : 50;
    const lastQuestionCol = 5 + questionColumns - 1;
    const placeholders = !subject;
    const ws = makeSheet(X, wb, name, [17, 7, 9, 11, 22, 16, 16, 16, 16, 16], lastRow, true);
    // Extend the entry grid while preserving the existing title layout and print setup.
    ws['!cols'] = [17, 7, 9, 11, 22, ...Array(questionColumns).fill(16)].map(wch => ({ wch }));
    ws['!ref'] = X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: lastRow, c: lastQuestionCol } });
    const settingsName = "'① テスト設定'!B" + (subject ? 8 : 10);
    header(X, ws, 9, '点数入力' + (subject ? '　' + subject : '') + (example ? ' ／ 記入例' : ''),
      example ? '記入例：英語 ／ 1学期期末テスト ／ 2026/06/24 ／ 100点（すべて架空）' : `${subject || '教科未設定'} ／ テスト名未設定 ／ 満点 ${subject ? 0 : 100}点`,
      '1 分野・評価の観点・配点・問題名を記入する　→　2 点数を入力する　→　3 保存して取り込む',
      example ? '1列に1つの点数。小問、または大問の観点別内訳を入力します。大問合計との二重入力はしません（すべて架空）。' :
        subject ? '1列に1つの点数。実施しない教科は空欄のままにすると取り込みません。空欄＝未入力 ／ 0＝0点 ／ 欠＝欠席。' :
          '1列に1つの点数。大問合計とその内訳を両方入力しないでください。空欄＝未入力 ／ 0＝0点 ／ 欠＝欠席。');
    if (!example) {
      const subjectPart = subject ? `"${subject}"` : `IF('① テスト設定'!B8="","教科未設定",'① テスト設定'!B8)`;
      const maxPart = subject ? 'SUM(9:9)' : "'① テスト設定'!B12";
      ws.A2 = { t: 's', f: `${subjectPart}&" ／ "&IF(${settingsName}="","テスト名未設定",${settingsName})&" ／ 満点 "&${maxPart}&"点"`, v: ws.A2.v, s: style.subtitle };
    }
    band(X, ws, 5, 0, 4, '自動入力の名簿　｜　編集不要', style.section, 28);
    band(X, ws, 5, 5, lastQuestionCol, example ? '入力する欄　｜　ここから右側が得点用です' : '入力する欄　｜　50問分・使わない列は空欄', style.section, 28);
    band(X, ws, 6, 0, 4, '1 分野名 →', style.label, 28);
    band(X, ws, 7, 0, 4, '2 評価の観点 →', style.label, 28);
    band(X, ws, 8, 0, 4, '3 配点（この列の満点） →', style.label, 28);
    ['生徒ID', '学年', 'クラス', '出席番号', '氏名'].forEach((v, c) => cell(X, ws, 9, c, v, style.header));
    for (let c = 5; c <= lastQuestionCol; c++) {
      const filled = placeholders && c < 9;
      cell(X, ws, 6, c, placeholders ? (example ? ['リスニング', 'リスニング', '読解', '読解'] : ['リスニング', '読解', 'ライティング', '文法'])[c-5] || '' : '', style.inputCenter);
      cell(X, ws, 7, c, example && c < 9 ? ['知識・技能', '思考・判断・表現', '知識・技能', '思考・判断・表現'][c-5] : '', style.inputCenter);
      cell(X, ws, 8, c, filled ? 25 : '', style.inputCenter);
      cell(X, ws, 9, c, filled ? (example ? ['大問1-(1)', '大問1-(2)', '大問2・知識技能分', '大問2・思考判断表現分'][c-5] : `問${c-4}`) : '', style.inputCenter);
      const letter = X.utils.encode_col(c);
      validation(ws, `${letter}8`, { type: 'list', formulae: ['"知識・技能,思考・判断・表現,未設定"'], promptTitle: '評価の観点', prompt: 'この列の観点を選択。両観点が混ざる大問合計のみなら未設定。空欄も未設定です。', error: '知識・技能、思考・判断・表現、未設定から選んでください。' });
      validation(ws, `${letter}9`, { type: 'decimal', operator: 'greaterThan', formulae: [0], promptTitle: '配点', prompt: 'この列の満点を入力します。' });
      validation(ws, `${letter}11:${letter}${lastRow+1}`, { type: 'custom', formulae: [`OR(${letter}11="",${letter}11="欠",AND(ISNUMBER(${letter}11),ISNUMBER(${letter}$9),${letter}$9>0,${letter}11>=0,${letter}11<=${letter}$9))`],
        promptTitle: '点数を入力', prompt: '0〜配点の数値、欠、または空欄です。', error: '0〜配点の数値、欠、または空欄で入力してください。' });
    }
    const values = [[20, 18, 22, 19], [0, 0, 0, 0], ['欠', '', '', ''], [25, '', '', '']];
    roster.forEach((s, i) => {
      const parts = root.GD_IMPORT.splitClassName(s.className);
      [s.id, parts.grade, parts.className, s.number ?? '', s.name].forEach((v, c) => cell(X, ws, 10+i, c, v, c === 0 ? style.autoSmall : c === 4 ? style.auto : style.autoCenter));
      for (let c = 5; c <= lastQuestionCol; c++) cell(X, ws, 10+i, c, example && c < 9 ? values[i]?.[c-5] ?? '' : '', style.inputCenter);
    });
    ws['!freeze'] = { rows: 10, cols: 5 }; ws['!repeatRows'] = '6:10';
    return ws;
  }
  // Five subjects in one workbook: shared settings, then one score sheet per subject. Each subject becomes its own test.
  function batchTestTemplate(X, students) {
    const wb = X.utils.book_new();
    const settings = makeSheet(X, wb, '① テスト設定', [23, 12, 12, 12, 14, 24], 25);
    header(X, settings, 5, 'テスト設定（5教科まとめて）', '最初にこのシートを記入し、次に教科ごとのシートへ点数を入力します。',
      '1 共通の設定を記入する　→　2 教科のシートに点数を入力する　→　3 保存して取り込む',
      '教科ごとに別のテストとして登録します。テスト名と実施学年をそろえると「全教科合計」で同じ回として扱えます。');
    band(X, settings, 5, 0, 5, 'テストの基本情報（5教科共通）　｜　＊は必須項目', style.section, 28);
    settings['!rows'][6] = { hpt: 10 };
    const fields = [[7, 'テスト名 ＊', '例：第1回実力テスト'], [9, '実施日 ＊', '例：2026/04/15。教科ごとに変える場合は下の表へ。'],
      [11, '実施学年', '1〜3。必要な場合に指定します。'], [13, 'テストの種類', '単元・定期・実力など。中間・期末・学年末は定期テストです。'],
      [15, '単元名・試験シリーズ', '同じ単元やシリーズを比較する場合。']];
    for (const [r, label, note] of fields) {
      cell(X, settings, r, 0, label, style.label);
      band(X, settings, r, 1, 3, r === 13 ? '未分類' : '', r === 9 ? style.date : style.input, 36);
      band(X, settings, r, 4, 5, note, style.note, 36);
      settings['!rows'][r+1] = { hpt: 12 };
    }
    const dateRule = { type: 'date', operator: 'between', formulae: [new Date(Date.UTC(1900, 0, 1)), new Date(Date.UTC(9999, 11, 31))], promptTitle: '実施日', prompt: '2026/06/24のように入力します。', error: '実在する日付を入力してください。' };
    validation(settings, 'B10', dateRule);
    validation(settings, 'B12', { type: 'list', formulae: ['"1,2,3"'] });
    validation(settings, 'B14', { type: 'list', formulae: ['"未分類,単元テスト,定期テスト,実力テスト,その他"'] });
    band(X, settings, 17, 0, 5, '教科ごとの設定　｜　点数を入力しない教科は取り込みません', style.section, 28);
    ['教科', '満点（自動）', '実施日（空欄＝共通）'].forEach((v, c) => cell(X, settings, 18, c, v, style.header));
    band(X, settings, 18, 2, 3, '実施日（空欄＝共通）', style.header, 28);
    band(X, settings, 18, 4, 5, '満点は各シートの配点合計です。', style.note, 28);
    batchSubjects.forEach((subject, i) => {
      const r = 19 + i;
      cell(X, settings, r, 0, subject, style.label);
      settings[X.utils.encode_cell({ r, c: 1 })] = { t: 'n', f: `SUM(${sheetRef(subject)}!9:9)`, v: 0, s: style.autoCenter };
      band(X, settings, r, 2, 3, '', style.date, 28);
      band(X, settings, r, 4, 5, '', style.note, 28);
    });
    validation(settings, 'C20:C24', dateRule);
    band(X, settings, 25, 0, 5, '次のシート：' + batchSubjects.join('・'), style.steps, 30);
    batchSubjects.forEach(subject => testScoreSheet(X, wb, subject, students, { subject }));
    testScoreSheet(X, wb, '記入例', exampleRoster(), { example: true });
    return wb;
  }
  function testTemplate(X, students) {
    const wb = X.utils.book_new();
    const settings = makeSheet(X, wb, '① テスト設定', [23, 12, 12, 12, 14, 24], 23);
    header(X, settings, 5, 'テスト設定', '最初にこのシートを記入し、次に「② 点数入力」へ進みます。',
      '1 テストを設定する　→　2 次のシートに点数を入力する　→　3 保存して取り込む');
    band(X, settings, 5, 0, 5, 'テストの基本情報　｜　＊は必須項目', style.section, 28);
    settings['!rows'][6] = { hpt: 10 };
    const fields = [[7, '教科 ＊', 'プルダウンから選択します。'], [9, 'テスト名 ＊', '例：1学期期末テスト'],
      [11, '満点（自動）', '「② 点数入力」の配点合計です。'], [13, '実施日 ＊', '例：2026/06/24'],
      [15, '実施学年', '1〜3。必要な場合に指定します。'], [17, 'テストの種類', '単元・定期・実力など。中間・期末・学年末は定期テストです。'],
      [19, '単元名・試験シリーズ', '同じ単元やシリーズを比較する場合。']];
    for (const [r, label, note] of fields) {
      cell(X, settings, r, 0, label, style.label);
      band(X, settings, r, 1, 3, r === 17 ? '未分類' : '', r === 11 ? style.autoBig : r === 13 ? style.date : style.input, 36);
      band(X, settings, r, 4, 5, note, style.note, 36);
      settings['!rows'][r+1] = { hpt: 12 };
    }
    settings.B12 = { t: 'n', f: "SUM('② 点数入力'!9:9)", v: 100, s: style.autoBig };
    validation(settings, 'B8', { type: 'list', formulae: ['"国語,数学,英語,理科,社会,その他"'], promptTitle: '教科', prompt: '教科を選択します。' });
    validation(settings, 'B14', { type: 'date', operator: 'between', formulae: [new Date(Date.UTC(1900, 0, 1)), new Date(Date.UTC(9999, 11, 31))], promptTitle: '実施日', prompt: '2026/06/24のように入力します。', error: '実在する日付を入力してください。' });
    validation(settings, 'B16', { type: 'list', formulae: ['"1,2,3"'] });
    validation(settings, 'B18', { type: 'list', formulae: ['"未分類,単元テスト,定期テスト,実力テスト,その他"'] });
    band(X, settings, 21, 0, 5, '＊の項目を記入し、次のシートで分野・評価の観点・配点・点数を入力します。', style.note, 28);
    band(X, settings, 23, 0, 5, '次のシート：② 点数入力', style.steps, 30);
    testScoreSheet(X, wb, '② 点数入力', students);
    testScoreSheet(X, wb, '記入例', exampleRoster(), { example: true });
    return wb;
  }
  function metricTemplate(X, students) {
    const wb = X.utils.book_new();
    function inputSheet(name, roster, example = false) {
      const lastRow = Math.max(9, roster.length + 8);
      const ws = makeSheet(X, wb, name, [17, 7, 9, 11, 22, 29, 29, 29], lastRow, true);
      header(X, ws, 7, '指標・アンケート入力' + (example ? ' ／ 記入例' : ''),
        example ? '記入例はすべて架空です。実際の入力は「指標」シートに記入します。' : '登録済みの名簿は入力済みです。黄色の指標名と回答欄だけを記入します。',
        '1 指標名を記入する　→　2 生徒ごとの回答を入力する　→　3 保存して取り込む',
        '項目を増やすときは直前の列全体をコピーして右へ追加します。使わない指標列はそのままで構いません。');
      band(X, ws, 5, 0, 4, '自動入力の名簿　｜　編集不要', style.section, 28);
      band(X, ws, 5, 5, 7, '入力する欄　｜　指標名と回答', style.section, 28);
      band(X, ws, 6, 0, 4, '9行目：指標名を記入 →', style.label, 28);
      band(X, ws, 6, 5, 7, '例：家庭学習時間（分/日）、計画的に学習する（1〜5）', style.hint, 28);
      band(X, ws, 7, 0, 4, '10行目以降：回答を記入 →', style.label, 28);
      band(X, ws, 7, 5, 7, '未回答＝空欄 ／ 0＝実際の数値0 ／ 5段階の回答＝1〜5', style.hint, 28);
      ['生徒ID', '学年', 'クラス', '出席番号', '氏名'].forEach((v, c) => cell(X, ws, 8, c, v, style.header));
      const labels = ['家庭学習時間（分/日）', '計画的に学習する（1〜5）', '読書量（冊/月）'];
      for (let c = 5; c < 8; c++) {
        cell(X, ws, 8, c, example ? labels[c-5] : `指標名${['①', '②', '③'][c-5]}（ここを書き換え）`, style.inputCenter);
        const letter = X.utils.encode_col(c);
        validation(ws, `${letter}10:${letter}${lastRow+1}`, { type: 'custom',
          formulae: [`OR(${letter}10="",ISNUMBER(${letter}10))`], promptTitle: '回答を入力',
          prompt: '数値を入力します。未回答は空欄、5段階の回答は1〜5です。', error: '数字で入力してください。未回答は空欄にします。' });
      }
      ws['!rows'][8] = { hpt: 46 };
      const answers = [[30, 4, 2], [0, '', 0], [45, 5, ''], ['', 3, 1]];
      roster.forEach((s, i) => {
        const parts = root.GD_IMPORT.splitClassName(s.className);
        [s.id, parts.grade, parts.className, s.number ?? '', s.name].forEach((v, c) => cell(X, ws, 9+i, c, v, c === 0 ? style.autoSmall : c === 4 ? style.auto : style.autoCenter));
        for (let c = 5; c < 8; c++) cell(X, ws, 9+i, c, example ? answers[i]?.[c-5] ?? '' : '', style.inputCenter);
      });
      ws['!freeze'] = { rows: 9, cols: 5 }; ws['!repeatRows'] = '6:9';
    }
    inputSheet('指標', students);
    inputSheet('記入例', Array.from({ length: 4 }, (_, i) => ({ id: `架空ID${i+1}`, name: `架空生徒${i+1}`, className: '1年1組', number: i+1 })), true);
    const help = makeSheet(X, wb, '書き方', [30, 30, 35], 20);
    header(X, help, 2, '指標・アンケートの書き方', '「指標」シートの黄色の欄に記入します。「記入例」「書き方」は取り込みません。',
      '1 指標名を記入する　→　2 回答を入力する　→　3 保存して取り込む');
    const instructions = [
      [5, '記入する場所', style.section],
      [6, '9行目のF列以降：仮の指標名を、実際の項目名に変更します。例：家庭学習時間（分/日）。', style.note],
      [7, '10行目以降の黄色の欄：各生徒の数値や回答を入力します。灰色のA〜E列は変更しません。', style.note],
      [8, '項目の追加：直前の列全体をコピーして右へ追加し、9行目の指標名も記入します。', style.note],
      [9, '未回答は空欄です。0を入れると実際の数値0として取り込みます。', style.note],
      [10, '保存後、アプリの「② 記入後に取込」でこのExcelを選び、内容を確認します。', style.note],
      [12, '指標の種類は自動で判定します', style.section],
      [13, '新しい指標の回答がすべて1〜5の整数なら「5段階アンケート」です。未回答は空欄にします。', style.note],
      [14, 'それ以外（0・小数・6以上・負の数など）は「数値」です。単位は指標名に記入します。', style.note],
      [15, '同じ名前の指標は種類を保って更新します。既存値は空欄では消えません。', style.note],
      [17, '取り込み後もJSONを保存してください', style.section],
      [18, '取り込み後は、アプリの「保存」でJSONを保存します。次回はそのJSONから再開します。', style.note],
      [19, '名簿が変わったら最新のテンプレートを発行します。生徒ID・学年・クラス・番号・氏名は変更しません。', style.note],
      [20, 'このファイルには氏名が入ります。保存・共有は学校のルールに従ってください。', style.note],
    ];
    for (const [row, text, s] of instructions) band(X, help, row, 0, 2, text, s, s === style.section ? 28 : 34);
    return wb;
  }
  async function writeBuffer(wb) {
    if (!root.ExcelJS) throw new Error('Excel出力用のファイルが不足しています。配布ZIPを展開し直してください。');
    const book = new root.ExcelJS.Workbook();
    book.creator = 'Grade Analysis Dashboard'; book.calcProperties.fullCalcOnLoad = true;
    for (const name of wb.SheetNames) {
      const source = wb.Sheets[name];
      const freeze = source['!freeze'];
      const ws = book.addWorksheet(name, { views: [{ showGridLines: false, zoomScale: 100, ...(freeze ? { state: 'frozen', xSplit: freeze.cols, ySplit: freeze.rows } : {}) }],
        properties: { defaultRowHeight: 24, tabColor: { argb: /記入例/.test(name) ? 'FFA8B9C8' : color.blue } },
        pageSetup: { paperSize: 9, orientation: source['!landscape'] ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
          printArea: source['!printArea'], ...(source['!repeatRows'] ? { printTitlesRow: source['!repeatRows'] } : {}),
          margins: { left: .25, right: .25, top: .28, bottom: .28, header: .1, footer: .1 } } });
      (source['!cols'] || []).forEach((c, i) => { ws.getColumn(i+1).width = c.wch; });
      (source['!rows'] || []).forEach((r, i) => { if (r?.hpt) ws.getRow(i+1).height = r.hpt; });
      for (const [address, value] of Object.entries(source)) {
        if (address.startsWith('!')) continue;
        const target = ws.getCell(address);
        target.value = value.f ? { formula: safeValue(value.f), result: safeValue(value.v) } : value.t === 'z' ? null : safeValue(value.v);
        if (value.s) target.style = JSON.parse(JSON.stringify(value.s));
        if (value.z) target.numFmt = value.z;
      }
      for (const range of source['!merges'] || []) ws.mergeCells(range.s.r+1, range.s.c+1, range.e.r+1, range.e.c+1);
      for (const { range, rule } of source['!validations'] || []) ws.dataValidations.add(range, rule);
    }
    for (const name of wb.Workbook?.Names || []) book.definedNames.add(name.Ref, name.Name);
    return book.xlsx.writeBuffer();
  }
  async function download(wb, name) {
    const bytes = await writeBuffer(wb);
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const link = document.createElement('a'); link.href = url; link.download = name; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  root.GD_EXCEL = { rosterTemplate, reassignTemplate, testTemplate, batchTestTemplate, batchSubjects, metricTemplate, writeBuffer, download };
})(typeof window !== 'undefined' ? window : globalThis);
