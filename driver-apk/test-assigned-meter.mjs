import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

for (const file of ['driver.html','driver-wip.html']) {
  const source=await readFile(new URL('../'+file,import.meta.url),'utf8');
  const start=source.indexOf('function normalizeFirestoreTask(');
  const end=source.indexOf('\n  return task;',start)+'\n  return task;'.length;
  const context={console:{log(){}}}; vm.createContext(context);
  vm.runInContext(source.slice(start,end)+'\n}',context);
  const normalize=data=>context.normalizeFirestoreTask(data,'TASK_1796173658131_126','20261202');
  // Actual reported conflict, in both field orders, including an outdated local normalized value.
  for (const data of [
    {meterNumber:'1518660821',meter_number:'18660321'},
    {meter_number:'18660321',meterNumber:'1518660821'},
    {METERNUMBER:'18660321',meter_number:'18660321',meterNumber:'1518660821'}
  ]) {
    const task=normalize(data);
    assert.equal(task.METERNUMBER,'1518660821',file);
    assert.equal(task.meter_number,'18660321','Keep the form answer unchanged');
    // Scanner compares against the same normalized field displayed by the task card.
    assert.equal(String(task.METERNUMBER).trim()==='18660321',false);
  }
  assert.equal(normalize({METERNUMBER:'000123'}).METERNUMBER,'000123','Legacy assigned field remains supported');
  assert.equal(normalize({meter_number:'18660321'}).METERNUMBER,'','Never use a form answer as an assigned meter');
  assert.equal(normalize({meterNumber:'',METERNUMBER:'old',meter_number:'answer'}).METERNUMBER,'');
  assert.equal(normalize({meterNumber:'000123'}).METERNUMBER,'000123','Preserve leading zeroes');
}
console.log('PASS: web/APK canonical assigned meter wins regardless of field order; legacy, empty, missing, leading zeroes and form-answer separation.');
