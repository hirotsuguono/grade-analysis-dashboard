'use strict';
// Rows of one sheet of the test workbook (「テスト1」…), for tests that build workbooks with SheetJS. Values are fictional.
// 0-based rows: settings in rows 4–7 (教科 B5, テスト名 E5, 実施日 B6, 種類 E6, 実施学年 B7, 単元名・試験シリーズ E7, 満点 B8),
// 分野名 row 9, 評価の観点 row 10, 配点 row 11, roster header + question names row 12, pupils from row 13.
const R = { subject: [4, 1], name: [4, 4], date: [5, 1], kind: [5, 4], grade: [6, 1], series: [6, 4], domain: 9, perspective: 10, max: 11, header: 12, first: 13 };
// questions: [[分野名, 評価の観点, 配点, 問題名]]; pupils: [[生徒ID, 学年, クラス, 出席番号, 氏名, ...scores]].
function sheetRows({ subject = '英語', name = '架空テスト', date = '2026-05-22', kind = '', grade = '', series = '' } = {}, questions = [], pupils = []) {
  const q = i => questions.map(x => x[i] ?? '');
  return [['テスト1　点数入力'], [''], [''], ['このシートのテスト設定'],
    ['教科 ＊', subject, '', 'テスト名 ＊', name, '教科は一覧から選ぶか、教科名を入力します。'],
    ['実施日 ＊', date, '', 'テストの種類', kind], ['実施学年', grade, '', '単元名・試験シリーズ', series], ['満点（自動）', 0, '', '満点は12行目の配点の合計です。'],
    ['自動入力の名簿　｜　編集不要'],
    ['1 分野名 →', '', '', '', '', ...q(0)], ['2 評価の観点 →', '', '', '', '', ...q(1)], ['3 配点（この列の満点） →', '', '', '', '', ...q(2)],
    ['生徒ID', '学年', 'クラス', '出席番号', '氏名', ...q(3)], ...pupils];
}
const setting = (rows, key, value) => { const [r, c] = R[key]; rows[r][c] = value; };
module.exports = { R, sheetRows, setting };
