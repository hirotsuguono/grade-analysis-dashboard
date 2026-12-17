'use strict';
const assert = require('node:assert/strict');
module.exports = async (page, fixture) => {
  try {
    await page.evaluate(value => applyJsonText(JSON.stringify(value), 'fictional-excel-classifications.json', null), fixture);
    const result = await page.evaluate(async () => {
      const wb = GD_EXCEL.testTemplate(XLSX, data.students);
      const set = (sheet, address, value) => XLSX.utils.sheet_add_aoa(wb.Sheets[sheet], [[value]], { origin: address });
      for (const [key, value] of Object.entries({ B5:'英語', E5:'架空の観点別内訳', B6:'2026-06-24' })) set('テスト1',key,value);
      for (const [key,value] of Object.entries({F10:'リスニング',G10:'リスニング',H10:'読解',I10:'読解',F11:'知識・技能',G11:'思考・判断・表現',H11:'知識・技能',I11:'未設定',F12:2,G12:3,H12:4,I12:5,F13:'大問1-(1)',G13:'大問1-(2)',H13:'大問2・知識技能分',I13:'内訳不明',F14:2,G14:1,H14:4,I14:0,F15:0,G15:0,H15:0,I15:0,F16:'欠'})) set('テスト1',key,value);
      const firstId=data.students[0].id, secondId=data.students[1].id, thirdId=data.students[2].id;
      const roster=JSON.stringify(data.students), beforeCount=data.tests.length;
      await importTestTemplate(new File([await GD_EXCEL.writeBuffer(wb)],'fictional-observation-items.xlsx'));
      const test=data.tests.at(-1);
      const record=getScore(firstId,test.id);
      ui.anTest=test.id;ui.anAxis='perspective';
      dirty=true;
      const before={data:JSON.stringify(data),fileName,fileHandle,dirty,activeDataToken};
      const failures=[];
      for(const [cell,value] of [['F11','未知の観点'],['BD11','知識・技能']]) {
        set('テスト1','F11','知識・技能');set('テスト1','BD11','');
        set('テスト1',cell,value);
        await importTestTemplate(new File([await GD_EXCEL.writeBuffer(wb)],'fictional-rejected-classifications.xlsx'));
        failures.push(JSON.stringify(data)===before.data && fileName===before.fileName && fileHandle===before.fileHandle && dirty===before.dirty && activeDataToken===before.activeDataToken);
      }
      const errorCells=[];
      for(const address of ['F11','BD11']) {
        set('テスト1','F11','知識・技能');set('テスト1','BD11','');
        wb.Sheets['テスト1'][address]={t:'e',v:15};
        const bytes=XLSX.write(wb,{type:'array',bookType:'xlsx'});
        const reread=XLSX.read(bytes,{type:'array'});
        let message='';
        try {await importTestTemplate(new File([bytes],'fictional-excel-error.xlsx'));} catch(error) {message=error.message;}
        errorCells.push(reread.Sheets['テスト1'][address].t==='e' && message.includes(address) && message.includes('Excelのエラー値') && JSON.stringify(data)===before.data && fileName===before.fileName && fileHandle===before.fileHandle && dirty===before.dirty && activeDataToken===before.activeDataToken);
      }
      return {beforeCount,afterCount:data.tests.length,test,total:record.total,questions:record.questions,zero:getScore(secondId,test.id).total,absent:getScore(thirdId,test.id).absent,rosterSame:JSON.stringify(data.students)===roster,failures,errorCells,valid:validateDataset(data).length};
    });
    assert.equal(result.afterCount,result.beforeCount+1);assert.equal(result.test.maxScore,14);
    assert.deepEqual(result.test.questions.map(q=>q.perspective||''),['knowledge','thinking','knowledge','']);
    assert.equal(result.total,7);assert.equal(result.zero,0);assert.equal(result.absent,true);
    assert.deepEqual(Object.values(result.questions),[2,1,4,0]);assert.equal(result.rosterSame,true);assert.deepEqual(result.failures,[true,true]);assert.equal(result.valid,0);
    assert.deepEqual(result.errorCells,[true,true]);
    await page.locator('[data-tab="analysis"]').click();
    await page.locator('#anClassificationAxis').selectOption('perspective');
    assert.match(await page.locator('#anClassificationTable').textContent(),/知識・技能.*6点.*2名.*50%/s);
    assert.match(await page.locator('#anClassificationSummary').textContent(),/観点未設定 1項目・5点分/);
    const serialized=await page.evaluate(()=>JSON.stringify(data));
    await page.evaluate(value=>applyJsonText(value,'fictional-excel-reopened.json',null),serialized);
    assert.equal(await page.evaluate(()=>data.tests.at(-1).questions[1].perspective),'thinking');
  } finally {
    await page.evaluate(value=>applyJsonText(JSON.stringify(value),'fictional-excel-restored.json',null),fixture);
  }
};
