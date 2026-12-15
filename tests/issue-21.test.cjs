'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const test=require('node:test');
const source=fs.readFileSync(path.join(__dirname,'../src/files/script.js'),'utf8').replace(/\ninit\(\);\s*$/,'');
function fixture() {
  const students=Array.from({length:4},(_,i)=>({id:'s'+i,name:'架空生徒'+i,className:'1年1組',number:i+1}));
  const tests=[
    {id:'a',name:'架空期末1',subject:'英語',kind:'regular',date:'2026-05-01',maxScore:20},
    {id:'b',name:'架空単元',subject:'英語',kind:'unit',date:'2026-06-01',maxScore:10},
    {id:'c',name:'架空期末2',subject:'英語',kind:'regular',date:'2026-07-01',maxScore:100},
    {id:'d',name:'架空実力',subject:'英語',kind:'proficiency',date:'2026-08-01',maxScore:100},
  ];
  return {version:3,students,tests,scores:tests.flatMap(t=>students.map((s,i)=>({studentId:s.id,testId:t.id,total:t.maxScore*[0,.5,.8,1][i]}))),metrics:[],interventions:[],settings:{rti:{tier2:60,tier3:40},adminPinHash:null}};
}
function harness(d=fixture()) {
  const elements={};const element=id=>elements[id]||={innerHTML:'',textContent:'',hidden:false,closest(){return this},querySelectorAll(){return []},querySelector(){return this}};
  const ctx=vm.createContext({input:d,window:{addEventListener(){},GD_PAIRED:require('../src/files/paired-comparison.js')},document:{addEventListener(){},getElementById:element},alert(){},confirm(){return true;}});
  vm.runInContext(source+`\ndata=input;rebuildIndex();chart=()=>({setOption(){},clear(){}});renderAll=()=>{};markDirty=()=>{};
    globalThis.api={comparisonTarget,comparisonNumber,comparisonP,comparisonDecision,comparisonReading,validateDataset,rtiRateFor,termSeriesFor,trendAxis,renderOverview,deleteCurrentTest,
      run(code){return eval(code)},getData(){return data},ui};`,ctx);
  return {api:ctx.api,elements,element};
}
test('単元・未分類は自動比較せず、期末は途中の単元を飛ばし同じ種類を選ぶ',()=>{
  const {api}=harness(),d=api.getData(),before=JSON.parse(JSON.stringify(d));
  assert.equal(api.comparisonTarget(d.tests[1]),null);
  assert.equal(api.comparisonTarget(d.tests[2]).id,'a');
  assert.equal(api.comparisonTarget(d.tests[3]),null);
  delete d.tests[2].kind;
  assert.equal(api.comparisonTarget(d.tests[2]),null);
  d.tests[2].kind='regular';
  assert.deepEqual(d,before);
});
test('実力テストの自動比較は同一シリーズに限定し、明示した比較は変更・解除できる',()=>{
  const {api}=harness(),d=api.getData();
  d.tests[0].kind='proficiency'; d.tests[0].series='架空A';
  d.tests[3].series='架空B'; assert.equal(api.comparisonTarget(d.tests[3]),null);
  d.tests[3].series='架空A'; assert.equal(api.comparisonTarget(d.tests[3]).id,'a');
  d.tests[3].compareTo='b'; assert.equal(api.comparisonTarget(d.tests[3]).id,'b');
  d.tests[3].compareTo=null; assert.equal(api.comparisonTarget(d.tests[3]),null);
});
test('満点が違う比較は得点率差と両方受験した人数を示し、0点を保ち欠席・未入力を除く',()=>{
  const h=harness(),d=h.api.getData();h.api.ui.ovTest='c';
  d.scores.find(r=>r.testId==='a'&&r.studentId==='s2').absent=true;
  d.scores.find(r=>r.testId==='c'&&r.studentId==='s3').total=null;
  h.api.renderOverview();
  assert.match(h.element('ovComparison').innerHTML,/両方受験 2名/);
  assert.match(h.element('ovComparison').innerHTML,/data-stat="change">0<\/dd>/);
  assert.match(h.element('ovComparison').innerHTML,/今回の受験者3名/);
  assert.match(h.element('ovComparison').innerHTML,/data-stat="before">25%<\/td>/);
  assert.match(h.element('ovComparison').innerHTML,/data-stat="after">25%<\/td>/);
  assert.match(h.element('kpiGrid').innerHTML,/平均点[\s\S]*?43\.3/);
  d.tests[2].compareTo=null; h.api.renderOverview();
  assert.equal(h.element('ovComparison').hidden,true);
  assert.equal(h.element('ovComparison').innerHTML,'');
});
test('比較する両テストの学年・名前・日付と対象クラスを安全に表示し、データを書き換えない',()=>{
  const d=fixture();d.tests[0].name='同名テスト<img src=x>';d.tests[2].name='同名テスト<img src=x>';
  d.tests[0].gradeYear=1;d.tests[2].gradeYear=2;
  const h=harness(d);h.api.ui.ovTest='c';h.api.ui.ovClass='1年1組';const before=JSON.stringify(d);
  h.api.renderOverview();const html=h.element('ovComparison').innerHTML;
  for(const text of ['比較元','今回（比較先）','1年・同名テスト&lt;img src=x&gt;','2年・同名テスト&lt;img src=x&gt;','2026-05-01','2026-07-01','1年1組','今回 − 比較元'])assert.ok(html.includes(text),text);
  assert.doesNotMatch(html,/<img/);
  assert.match(h.element('ovSummaryContext').textContent,/2年・同名テスト<img src=x>/);
  assert.equal(JSON.stringify(d),before);
});
test('比較人数が1人・0人のときも0点と未入力を区別し、対象なしへの切替で比較表示を消す',()=>{
  const h=harness(),d=h.api.getData();h.api.ui.ovTest='c';
  for(const score of d.scores)if(score.studentId!=='s0')score.absent=true;
  h.api.renderOverview();let html=h.element('ovComparison').innerHTML;
  assert.match(html,/両方受験 1名/);assert.match(html,/data-stat="before">0%<\/td>/);
  assert.match(html,/data-stat="after">0%<\/td>/);assert.match(html,/data-stat="change">0<\/dd>/);
  assert.match(html,/比較1名のため算出不可/);
  d.scores.find(r=>r.testId==='a'&&r.studentId==='s0').total=null;
  h.api.renderOverview();html=h.element('ovComparison').innerHTML;
  assert.match(html,/両方受験 0名/);assert.match(html,/data-stat="before">—<\/td>/);
  assert.match(html,/data-stat="after">—<\/td>/);
  h.api.ui.ovTest='missing';h.api.renderOverview();
  assert.equal(h.element('ovComparison').hidden,true);assert.equal(h.element('ovComparison').innerHTML,'');
  assert.equal(h.element('ovSummaryContext').textContent,'');
});
test('比較の表示丸めで小さい非ゼロ値やp値の0.05前後を消さず、差の正負を対称に示す',()=>{
  const {api}=harness();
  for(const value of [0.0496,0.0504,0.049999999999,0.050000000001,0.05]){
    const shown=Number(api.comparisonP(value));assert.equal(shown<0.05,value<0.05);assert.equal(shown>0.05,value>0.05);
  }
  assert.equal(api.comparisonP(0),'\u003c0.001');assert.equal(api.comparisonP(null),'—');
  for(const value of [0.004,1e-13,1.125]){
    const positive=Number(api.comparisonNumber(value,true)),negative=Number(api.comparisonNumber(-value,true));
    assert.ok(positive>0);assert.equal(positive,-negative);
  }
});
test('5％水準の判定は0.05未満だけを棄却し、境界の表示丸めや算出不可と混同しない',()=>{
  const {api}=harness();
  for(const value of [0,0.0005,0.0496,0.049999999999]){
    assert.equal(api.comparisonDecision(value),'帰無仮説を棄却');
    assert.ok(value<0.001 ? api.comparisonP(value)==='<0.001' : Number(api.comparisonP(value))<0.05);
  }
  for(const value of [0.05,0.050000000001,0.0504,1]){
    assert.equal(api.comparisonDecision(value),'棄却できず');
    assert.ok(Number(api.comparisonP(value))>=0.05);
  }
  for(const value of [null,undefined,NaN,Infinity,-0.1,1.1,'0.01'])assert.equal(api.comparisonDecision(value),'判定不可');
});
test('結果の読み取りは上昇・低下と検定結果を分け、0人・1人・定数差を差なしと断定しない',()=>{
  const {api}=harness();
  const read=changes=>api.comparisonReading({n:10,meanChange:5,p:0.001,pAdjusted:0.01,status:'ok',...changes});
  assert.match(read({}),/上がっています。統計上も前後差が認められました/);
  assert.match(read({meanChange:-5}),/下がっています。統計上も前後差が認められました/);
  assert.match(read({pAdjusted:0.05}),/上がっています。前後差は確認しきれていません/);
  assert.match(read({meanChange:-5,pAdjusted:0.1}),/下がっています。前後差は確認しきれていません/);
  assert.match(read({meanChange:0,pAdjusted:1}),/平均得点率は変わっていません。前後差は確認しきれていません/);
  assert.equal(read({n:0,meanChange:null,pAdjusted:null}),'比較できる点数がありません。');
  assert.match(read({n:1,pAdjusted:null}),/上がっています。比較が1名のため、差を検定できません/);
  assert.match(read({status:'constant',pAdjusted:null}),/ばらつきがごく小さいため、差を検定できません/);
});
test('保存JSONの種類・系列・比較相手を検証し、旧JSONを推測で分類しない',()=>{
  for(const version of [1,2,3]) {
    const d=fixture();d.version=version;d.tests.forEach(t=>delete t.kind);
    const h=harness(d),before=JSON.stringify(d);
    assert.equal(h.api.validateDataset(d).length,0);assert.equal(h.api.comparisonTarget(d.tests[2]),null);
    assert.equal(JSON.stringify(d),before);
  }
  for(const edit of [d=>d.tests[2].kind='unknown',d=>d.tests[2].kind={toString:1},d=>d.tests[2].series=7,
    d=>d.tests[2].compareTo='missing',d=>d.tests[2].compareTo='c',d=>d.tests[0].compareTo='c',
    d=>{d.tests[0].subject='数学';d.tests[2].compareTo='a';}]) {
    const d=fixture();edit(d);assert.ok(harness().api.validateDataset(d).length);
  }
  const d=fixture();d.tests[2].compareTo='a';assert.equal(harness().api.validateDataset(d).length,0);
});
test('推移・支援は種類で絞り込み、支援の差は設定された比較相手を使う',()=>{
  const {api}=harness();api.ui.trendSubject='英語';api.ui.trendKind='regular';api.ui.rtiKind='regular';
  assert.deepEqual(Array.from(api.trendAxis().labels),['架空期末1','架空期末2']);
  assert.equal(api.termSeriesFor('s1','英語').rates.length,2);
  assert.equal(api.rtiRateFor('s1','英語').delta,0);
  api.getData().tests[2].compareTo=null;assert.equal(api.rtiRateFor('s1','英語').delta,null);
  assert.equal(api.rtiRateFor('s1','all').delta,null);
});
test('比較相手を削除したら参照を解除し、保存可能なJSONを保つ',()=>{
  const {api}=harness(),d=api.getData();d.tests[2].compareTo='a';api.ui.inTest='a';api.run('isAdmin=true');
  api.deleteCurrentTest();assert.equal(d.tests[1].compareTo,null);assert.equal(api.validateDataset(d).length,0);
});

test('定期テストは直前の定期テストと比べ、比較系列が同じなら期末どうしで比べる',()=>{
  const d=fixture();
  d.tests=[{id:'m1',name:'架空の前期中間',subject:'英語',kind:'regular',date:'2026-06-01',maxScore:100},
    {id:'f1',name:'架空の前期期末',subject:'英語',kind:'regular',series:'期末',date:'2026-09-01',maxScore:100},
    {id:'u',name:'架空単元',subject:'英語',kind:'unit',date:'2026-10-01',maxScore:10},
    {id:'m2',name:'架空の後期中間',subject:'英語',kind:'regular',date:'2026-11-01',maxScore:100},
    {id:'f2',name:'架空の学年末',subject:'英語',kind:'regular',series:'期末',date:'2027-02-01',maxScore:100}];
  d.scores=[];
  const {api}=harness(d);
  assert.equal(api.comparisonTarget(d.tests[3]).id,'m1');
  assert.equal(api.comparisonTarget(d.tests[4]).id,'f1');
  // 旧版の種類が残っていても定期テストとして比べ、絞り込みにも含める
  d.tests[0].kind='midterm';
  assert.equal(api.comparisonTarget(d.tests[3]).id,'m1');
  assert.equal(api.run("testKindMatches(data.tests[0],'regular')"),true);
});
