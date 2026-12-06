'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const root = path.join(__dirname, '..');
const XLSX = require('../src/files/vendor/xlsx.full.min.js');
const api = require('../src/files/survey-import.js');
const core = require('../src/files/survey-core.js');

// The bundled script is loaded the same way the browser loads it: a classic script assigning a global.
function bundled() {
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'src/files/national-survey-2026.js'), 'utf8'), sandbox);
  return JSON.parse(JSON.stringify(sandbox.window.GD_BUNDLED_SURVEYS));
}
const reviewed = {
  '26m_402.xlsx': [78620, '38ab393b1760dd35de8010760fba347c5a9a0dedc4a27386656d307268297f07'],
  '26m_424.xlsx': [1148629, 'f154376887480352e33ba6ac2d7d096b088e430a32a65ee3052bdc459ac13954'],
  '26pm_427.xlsx': [163037, '7074774fce09dba1ac1c1dd61e456ec7025e4745e458faddc68e0f5ebc4773e0'],
};

test('bundled official files decode to the reviewed bytes and carry source and terms', () => {
  const surveys = bundled();
  assert.equal(surveys.length, 1);
  const [survey] = surveys;
  assert.equal(survey.publisher, '国立教育政策研究所');
  assert.match(survey.pageUrl, /^https:\/\/www\.nier\.go\.jp\/26chousakekkahoukoku\/factsheet\/middle\.html$/);
  assert.equal(survey.terms.url, 'https://www.mext.go.jp/b_menu/1351168.htm');
  assert.equal(survey.terms.publisherPolicyUrl, 'https://www.nier.go.jp/11_copyright/');
  assert.deepEqual(survey.files.map(f => f.fileName), Object.keys(reviewed));
  for (const file of survey.files) {
    const bytes = Buffer.from(file.base64.join(''), 'base64'), [size, sha256] = reviewed[file.fileName];
    assert.equal(bytes.length, size, file.fileName);
    assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), sha256, file.fileName);
    assert.equal(file.url, 'https://www.nier.go.jp/26chousakekkahoukoku/factsheet/data/' + file.fileName);
  }
});

test('the guide lists the same checksums as the bundle', () => {
  const guide = fs.readFileSync(path.join(root, 'src/files/manual.html'), 'utf8');
  for (const [name, [size, sha256]] of Object.entries(reviewed)) {
    assert.ok(guide.includes(sha256), name + ' checksum in the guide');
    assert.ok(guide.includes(size.toLocaleString('en-US') + 'バイト'), name + ' size in the guide');
  }
});

test('the generator check accepts the bundle', () => {
  const result = spawnSync('python3', ['scripts/bundle_national_survey.py', '--check'], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});

test('bundled files import through the same reader as a manual upload', async () => {
  const files = bundled()[0].files.map(f => { const b = Buffer.from(f.base64.join(''), 'base64'); return { fileName: f.fileName, bytes: b.buffer.slice(b.byteOffset, b.byteOffset + b.length) }; });
  const parsed = await api.parseOfficialFiles(files, { XLSX, importedAt: '2026-12-06T00:00:00.000Z' });
  assert.deepEqual(parsed.candidate.sources.map(s => s.reader.id), ['nier-2026-distribution', 'nier-2026-cross', 'nier-2026-means']);
  assert.equal(parsed.candidate.instruments.filter(i => i.definitionStatus === 'codesOnly').length, 0);
  assert.deepEqual(core.validate({ ...core.empty(), ...parsed.candidate }), []);
  assert.ok(parsed.candidate.references.some(r => r.type === 'distribution' && r.ownership === 'public'));
});
