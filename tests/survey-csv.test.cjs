'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = process.env.DASHBOARD_ROOT || path.join(__dirname, '..', 'src', 'files');
const core = require(path.join(root, 'survey-core.js'));
const state = require(path.join(root, 'survey-state.js'));
const importer = require(path.join(root, 'survey-import.js'));
const csv = require(path.join(root, 'survey-csv.js'));
const fictional = require('./survey-fixtures.cjs');

// Every school code, answer-sheet number, answer and score below is fictional.
// Only the column headings follow the published MEXT layout.
const general = fictional.questionCodes.filter(code => /^\d+(-\d+)?$/.test(code));
const ids = ['C000000000001', 'C000000000002'];
const pad = n => String(n).padStart(3, '0');
const encodeRows = rows => rows.map(r => r.join(',')).join('\r\n') + '\r\n';
const identity = (school = 0) => ['7000001', ids[school], '架空県', '架空教育委員会', '1', '4', '1', '1', '架空中学校' + (school + 1)];
const identityHeader = ['中学校設置者コード', '学校コード', '都道府県名', '設置者名', '学校種', '地域の規模等に応じたまとまり', 'へき地等学校指定', '層_学校規模', '学校名'];
// students: [number, school, participated, answers by code (default '1'), overrides]
function questionsCsv(students, options = {}) {
  const count = options.columns ?? general.length;
  const header = identityHeader.concat(['答案番号', '性別', '実施_生徒質問'], Array.from({ length: count }, (_, i) => '生徒質問_' + pad(i + 1)), ['学校質問_001']);
  const rows = students.map(s => identity(s.school || 0).concat([s.number, '0', s.participated === false ? '0' : '1'],
    general.slice(0, count).map(code => s.participated === false ? '' : code in (s.answers || {}) ? s.answers[code] : '1'), ['2']));
  return encodeRows([header].concat(rows));
}
function subjectsCsv(students) {
  const items = { 国語: 15, 数学: 16 };
  const header = identityHeader.concat(['答案番号', '性別', '実施日_国語', '実施日_数学', '正答数_国語', '正答数_数学'],
    ...Object.entries(items).map(([s, n]) => Array.from({ length: n }, (_, i) => '解答正誤_' + s + '_' + (i + 1))),
    ['国語・生徒質問回答_001', '国語・生徒質問回答_002', '数学・生徒質問回答_001', '数学・生徒質問回答_002']);
  const rows = students.map(s => identity(s.school || 0).concat([s.number, '0', s.japaneseDate ?? '1', s.mathDate ?? '1',
    s.japaneseDate && s.japaneseDate !== '1' ? '' : String(s.japanese ?? 0), s.mathDate && s.mathDate !== '1' ? '' : String(s.math ?? 0)],
    Array.from({ length: 31 }, () => '1'), [s.ja1 ?? '2', '1', '1', '1']));
  return encodeRows([header].concat(rows));
}
function schoolCsv(published) {
  const header = identityHeader.concat(['実施人数_国語', '実施人数_数学']);
  return encodeRows([header, identity(0).concat([String(published), String(published)])]);
}
const file = (name, text, encoding = 'utf-8') => ({ name, bytes: encoding === 'utf-8' ? new TextEncoder().encode(text) : text });

let national;
async function nationalData() {
  if (!national) {
    const parsed = await importer.parseOfficialFiles(fictional.officialFiles([402, 424]), { XLSX: fictional.XLSX, importedAt: '2026-11-14T00:00:00.000Z' });
    national = state.apply(core.empty(), state.prepareReferences(core.empty(), parsed.candidate)).surveys;
  }
  return JSON.parse(JSON.stringify(national));
}
const ref = (data, code, type, subject) => data.references.find(r => {
  const item = data.instruments.find(i => i.id === r.instrumentId);
  const sub = r.subjectInstrumentId && data.instruments.find(i => i.id === r.subjectInstrumentId);
  return item.code === code && r.type === type && item.definitionStatus === 'complete' && r.ownership === (type === 'distribution' && r.denominator.basis === 'questionParticipants' ? 'public' : r.ownership) &&
    (type !== 'distribution' || r.denominator.basis === 'questionParticipants') && (!subject || sub?.subject === subject);
});
const students = [
  { number: '9000001', answers: { 1: '2', '18-1': '', 2: '0', 3: '99' }, japanese: 15, math: 8, ja1: '1' },
  { number: '9000002', answers: { '18-2': '' }, japanese: 6, math: 16 },
  { number: '9000003', answers: { 1: '2', '18-1': '2', '18-2': '', 2: '1' }, japanese: 9, mathDate: '2' },
  { number: '9000004', participated: false, japaneseDate: '0', mathDate: '0' },
];

test('official CSV decodes Shift_JIS and UTF-8 and parses quoted fields', () => {
  const sjis = new Uint8Array([0x8a, 0x77, 0x8d, 0x5a, 0x96, 0xbc, 0x2c, 0x22, 0x61, 0x2c, 0x22, 0x22, 0x62, 0x22, 0x0d, 0x0a]);
  const decoded = csv.decode(sjis);
  assert.equal(decoded.encoding, 'Shift_JIS');
  assert.deepEqual(csv.parseCsv(decoded.text), [['学校名', 'a,"b']]);
  assert.equal(csv.decode(new TextEncoder().encode('﻿学校名')).text, '学校名');
  assert.throws(() => csv.parseCsv('"open'), /引用符/);
});

test('skip reasons name the CSV to add and group tables with the same fix', async () => {
  const data = await nationalData();
  const attached = ['国1', '国2', '数1'].map(code => ref(data, code, 'distribution')), mean = ref(data, '1', 'conditionalMean', 'japanese');
  const general = ref(data, '1', 'distribution');
  const onlyQuestions = await csv.prepareImport(data, [file('q.csv', questionsCsv(students))],
    { referenceIds: [general, ...attached, mean].map(r => r.id), administeredOn: '2026-04-23', importedAt: '2026-11-14T00:00:00.000Z', schoolLabel: '架空の自校' });
  assert.equal(onlyQuestions.ok, true);
  // Counting stays per table; reading is per reason.
  assert.equal(onlyQuestions.preview.skipped.length, 4);
  assert.deepEqual(onlyQuestions.preview.skippedSummary, [
    '教科に付いた質問の列は生徒_教科のCSVにあります。生徒_教科のCSVも一緒に選ぶと集計できます。（3件：質問国1、質問国2、質問数1）',
    '質問1 × 国語 平均正答率：正答数の列は生徒_教科のCSVにあります。生徒_教科のCSVも一緒に選ぶと集計できます。',
  ]);
  assert.doesNotMatch(onlyQuestions.preview.skippedSummary.join(), /選んだCSVにありません/);
  const onlySubjects = await csv.prepareImport(data, [file('s.csv', subjectsCsv(students))],
    { referenceIds: [general, attached[0]].map(r => r.id), administeredOn: '2026-04-23', importedAt: '2026-11-14T00:00:00.000Z', schoolLabel: '架空の自校' });
  assert.deepEqual(onlySubjects.preview.skippedSummary, ['質問1：生徒_質問のCSVも一緒に選ぶと集計できます。']);
});

test('official CSV builds a school wave from the student files and compares with national data', async () => {
  const data = await nationalData();
  const q1 = ref(data, '1', 'distribution'), q2 = ref(data, '2', 'distribution'), q3 = ref(data, '3', 'distribution'), random = ref(data, '18-1', 'distribution');
  const subjectQ = ref(data, '国1', 'distribution'), mean = ref(data, '1', 'conditionalMean', 'japanese'), mathMean = ref(data, '1', 'conditionalMean', 'mathematics');
  const english = ref(data, '1', 'conditionalMean', 'english'), cross = ref(data, '1', 'crossTab', 'japanese');
  const referenceIds = [q1, q2, q3, random, subjectQ, mean, mathMean, english, cross].map(r => r.id);
  const result = await csv.prepareImport(data, [file('q.csv', questionsCsv(students)), file('s.csv', subjectsCsv(students)), file('school.csv', schoolCsv(3))],
    { referenceIds, administeredOn: '2026-04-23', importedAt: '2026-11-14T00:00:00.000Z', schoolLabel: '架空の自校' });
  assert.equal(result.ok, true);
  assert.equal(result.preview.students, 4);
  assert.equal(result.preview.computed, 7);
  assert.equal(result.preview.skipped.length, 2);
  assert.match(result.preview.skipped.join(), /IRTスコア/);
  assert.match(result.preview.skipped.join(), /四分位/);
  assert.match(result.preview.warnings.join(), /数学の実施人数/);
  const applied = state.apply(result.surveys, result.plan);
  assert.deepEqual(core.validate(applied.surveys), []);
  const wave = applied.surveys.waves.find(w => w.id === result.waveId);
  assert.equal(wave.administration, 'official');
  assert.equal(wave.ownership, 'public');
  assert.equal(wave.participants.length, 4);
  assert.ok(wave.participants.every(p => p.grade === 3 && p.name === null));
  const latest = id => wave.results.find(r => r.instrumentId === data.references.find(x => x.id === id).instrumentId && r.type === data.references.find(x => x.id === id).type &&
    (r.subjectInstrumentId || null) === (data.references.find(x => x.id === id).subjectInstrumentId || null));
  const values = r => Object.fromEntries(r.values.map(v => [v.code, v.value?.value ?? v.mean?.value ?? null]));
  // Question 1: two answered 2, one answered 1; the non-participant is outside the denominator.
  assert.deepEqual(values(latest(q1.id)), { 1: 1, 2: 2, other: 0, noResponse: 0 });
  assert.equal(latest(q1.id).denominator.count.value, 3);
  assert.deepEqual(values(latest(q2.id)), { 1: 2, 2: 0, other: 0, noResponse: 1 });
  assert.deepEqual(values(latest(q3.id)), { 1: 2, 2: 0, other: 1, noResponse: 0 });
  // A random question not asked of a student (blank) is outside its denominator.
  assert.deepEqual(values(latest(random.id)), { 1: 1, 2: 1, other: 0, noResponse: 0 });
  assert.equal(latest(random.id).denominator.count.value, 2);
  assert.deepEqual(values(latest(subjectQ.id)), { 1: 1, 2: 2, other: 0, noResponse: 0 });
  // Japanese: 15/15 for option 2 and 9/15 for option 2; 6/15 for option 1.
  const ja = latest(mean.id);
  assert.equal(ja.values.find(v => v.code === '1').mean.value, 40);
  assert.equal(ja.values.find(v => v.code === '2').mean.value, 80);
  // Mathematics: the later-day student is not in the official average.
  const ma = latest(mathMean.id);
  assert.equal(ma.values.find(v => v.code === '2').count.value, 1);
  assert.equal(ma.values.find(v => v.code === '2').mean.value, 50);
  const comparison = core.compare(applied.surveys, { waveId: wave.id, resultId: latest(q1.id).id, referenceId: q1.id });
  assert.equal(comparison.status, 'comparable');
  assert.equal(comparison.differences.type, 'distribution');
  const set = wave.responseSets[0];
  assert.equal(set.records.find(r => r.participantId === 'mext-9000004').values.find(v => v.instrumentId === q1.instrumentId).status, 'notParticipating');
  assert.equal(set.records.find(r => r.participantId === 'mext-9000001').values.find(v => v.instrumentId === random.instrumentId).status, 'notAssigned');
  assert.equal(applied.surveys.sources.find(s => s.id === set.sourceId).reader.id, 'mext-official-csv');
});

test('official CSV stops when the layout does not match the national year', async () => {
  const data = await nationalData(), q1 = ref(data, '1', 'distribution');
  const options = { referenceIds: [q1.id], administeredOn: '2026-04-23' };
  await assert.rejects(csv.prepareImport(data, [file('q.csv', questionsCsv(students, { columns: 88 }))], options), /88列.*115問/);
  await assert.rejects(csv.prepareImport(data, [file('q.csv', questionsCsv([{ number: '9000001', answers: { 1: '7' } }]))], options), /選択肢にありません/);
  await assert.rejects(csv.prepareImport(data, [file('q.csv', questionsCsv(students)), file('q2.csv', questionsCsv(students))], options), /複数/);
  await assert.rejects(csv.prepareImport(data, [file('school.csv', schoolCsv(3))], options), /学校ファイルだけ/);
  await assert.rejects(csv.prepareImport(data, [file('x.csv', 'a,b\r\n1,2\r\n')], options), /中学校設置者コード/);
  await assert.rejects(csv.prepareImport(data, [file('q.csv', questionsCsv([students[0], students[0]]))], options), /重複/);
});

test('official CSV asks which school to read from a board file', async () => {
  const data = await nationalData(), q1 = ref(data, '1', 'distribution');
  const mixed = students.slice(0, 2).concat([{ number: '9100001', school: 1 }]);
  const options = { referenceIds: [q1.id], administeredOn: '2026-04-23' };
  const first = await csv.prepareImport(data, [file('q.csv', questionsCsv(mixed))], options);
  assert.equal(first.ok, false);
  assert.deepEqual(first.schools.map(s => s.code), ids);
  const chosen = await csv.prepareImport(data, [file('q.csv', questionsCsv(mixed))], { ...options, schoolCode: ids[1] });
  assert.equal(chosen.ok, true);
  assert.equal(chosen.preview.students, 1);
  assert.equal(chosen.preview.school.name, '架空中学校2');
});

test('the fictional sample CSV follows the loaded national question list and imports', async () => {
  const data = await nationalData();
  const first = csv.sample(data), again = csv.sample(data);
  assert.equal(first.year, 2026);
  assert.equal(first.level, 'lowerSecondary');
  assert.deepEqual(first.files.map(f => f.name), ['サンプル_生徒_質問.csv', 'サンプル_生徒_教科.csv', 'サンプル_学校.csv']);
  // The same seed gives the same files, so the sample is stable between visits.
  assert.deepEqual(first.files.map(f => Buffer.from(f.bytes).toString('hex')), again.files.map(f => Buffer.from(f.bytes).toString('hex')));
  const text = new TextDecoder().decode(first.files[0].bytes);
  assert.match(text, /架空中学校/);
  assert.equal(csv.parseCsv(text.replace(/^﻿/, '')).length, 61);
  const q1 = ref(data, '1', 'distribution'), mean = ref(data, '1', 'conditionalMean', 'japanese'), subjectQ = ref(data, '国1', 'distribution');
  const result = await csv.prepareImport(data, first.files, { referenceIds: [q1.id, mean.id, subjectQ.id], administeredOn: '2026-04-16', importedAt: '2026-12-07T00:00:00.000Z' });
  assert.equal(result.ok, true);
  assert.equal(result.preview.students, 60);
  assert.equal(result.preview.computed, 3);
  assert.deepEqual(result.preview.warnings, []);
  const applied = state.apply(result.surveys, result.plan);
  assert.deepEqual(core.validate(applied.surveys), []);
  const wave = applied.surveys.waves.find(w => w.id === result.waveId);
  const dist = wave.results.find(r => r.instrumentId === q1.instrumentId && r.type === 'distribution');
  assert.equal(dist.denominator.count.value, 59);
  const comparison = core.compare(applied.surveys, { waveId: wave.id, resultId: dist.id, referenceId: q1.id });
  assert.equal(comparison.status, 'comparable');
});
