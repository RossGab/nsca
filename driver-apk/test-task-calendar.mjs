import assert from 'node:assert/strict';
import {calendarDate,createSavedTaskCalendarIndex,savedTaskCalendarEntry} from '../driver-task-calendar.js';
assert.equal(calendarDate('20261201'),'2026-12-01');assert.equal(calendarDate('2026-12-01'),'2026-12-01');
assert.equal(calendarDate('20260229'),null);assert.equal(calendarDate('20240229'),'2024-02-29');assert.equal(calendarDate('bad'),null);
const row=(id,date,status='PENDING',extra={})=>({_key:id,dateKey:date,status,driverId:'driver',...extra});
const counts=createSavedTaskCalendarIndex();
counts.update([row('a','20261201'),row('b','20261201','LOCAL_COMPLETED'),row('c','20261130','READY'),
 row('wrong','20261201','PENDING',{driverId:'other'}),row('deleted','20261201','PENDING',{deleted:true}),
 row('exported','20261201','LOCAL_COMPLETED',{exported:true}),row('complete','20261201','COMPLETED'),row('archived','20261201','TRANSFERRED_ARCHIVED')],' DRIVER ');
assert.deepEqual(counts.count('2026-12-01'),{pending:1,upload:1});assert.deepEqual(counts.dates(),['2026-12-01','2026-11-30']);
counts.updateTask(row('a','20261201','LOCAL_COMPLETED'),'driver');assert.deepEqual(counts.count('2026-12-01'),{pending:0,upload:2});
counts.updateTask(row('a','20261201','LOCAL_COMPLETED'),'driver');assert.equal(counts.count('2026-12-01').upload,2);
counts.remove('a');counts.remove('b');assert.equal(counts.dates().includes('2026-12-01'),false);
counts.update([], 'other');assert.deepEqual(counts.dates(),[]);
const entry=savedTaskCalendarEntry(row('a','20261201','PENDING',{customerName:'Private',photos:[{}]}),'driver');
assert.deepEqual(Object.keys(entry).sort(),['date','key','kind']);assert.equal(savedTaskCalendarEntry(row('x','20261201'),''),null);
console.log('PASS: calendar dates/leap days, saved pending/upload counts, owner filtering, submitted/synced/exported/deleted states, idempotence and minimal metadata.');
