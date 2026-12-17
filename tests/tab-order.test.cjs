'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// 画面上部のタブは、よく使う流れ（入力→個人→相関→支援→分野・問題→一覧）の順に並べる。
test('main tabs follow the agreed order', () => {
  const html = fs.readFileSync(path.join(__dirname, '../src/Index.html'), 'utf8');
  const nav = html.match(/<nav class="tab-nav"[\s\S]*?<\/nav>/)[0];
  const tabs = [...nav.matchAll(/data-tab="([^"]+)"/g)].map(m => m[1]);
  const agreed = ['overview', 'input', 'trend', 'metrics', 'rti', 'analysis', 'list'];
  assert.deepEqual(tabs.slice(0, agreed.length), agreed);
  assert.ok(tabs.includes('survey'));
});
