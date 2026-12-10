import assert from 'node:assert/strict';
import {createPerformanceClient,summarizeRows} from './admin-daily-performance.js';
let calls=[],clock=1000;
const rows=[{id:'a',date:'2026-12-01',driverId:'ONE',ba:'A',jobType:'NOD',all:3,good:2,acceptable:0,late:1,unknown:0},
  {id:'b',date:'2026-12-02',driverId:'ONE',ba:'A',jobType:'BILLING',all:2,good:0,acceptable:1,late:1,unknown:0},
  {id:'c',date:'2026-12-02',driverId:'TWO',ba:'B',jobType:'NOD',all:1,good:1,acceptable:0,late:0,unknown:0}];
const storage=new Map();storage.getItem=storage.get.bind(storage);storage.setItem=storage.set.bind(storage);
const request=async body=> {calls.push(body);return body.mode==='details' ? {tasks:[{taskId:'one'}],nextCursor:null,documentReads:1} : {rows,coverage:{ready:true,missingDates:[]},nextCursor:null,documentReads:4,checkedAt:'2026-12-10T00:00:00Z'};};
const client=createPerformanceClient({request,now:()=>clock,storage});
await client.summaries('2026-12-01','2026-12-02');assert.equal(calls.length,1);
assert((await client.summaries('2026-12-01','2026-12-02')).cached);assert.equal(calls.length,1);
const result=summarizeRows(rows,{bas:['A'],category:'late'});assert.equal(result.counts.all,5);assert.equal(result.counts.late,2);assert.deepEqual(result.byDriver[0].groups,['a','b']);assert.equal(calls.length,1,'Filtering never requests tasks');
assert.equal(summarizeRows(rows,{jobs:['BILLING']}).counts.all,2);
assert.equal(summarizeRows(rows,{driver:'TWO',category:'late'}).byDriver.length,0);
await client.details(['a'],'late');assert.equal(calls.length,2);
assert.equal((await client.details(['a'],'late')).documentReads,0);assert.equal(calls.length,2);
clock+=300001;await client.summaries('2026-12-01','2026-12-02');assert.equal(calls.length,3);
const restored=createPerformanceClient({request,now:()=>clock,storage});assert((await restored.summaries('2026-12-01','2026-12-02')).cached);assert.equal(calls.length,3);
let pages=0;
const paged=createPerformanceClient({request:async()=> (++pages===1 ? {rows:[rows[0]],coverage:{ready:true},nextCursor:{date:'2026-12-01',id:'cursor'},documentReads:1} : {rows:[rows[1]],nextCursor:null,documentReads:1})});
assert.equal((await paged.summaries('a','b')).rows.length,2);
let partialCalls=0;const partial=createPerformanceClient({request:async()=>{partialCalls++;return {rows:[],coverage:{ready:false,missingDates:['2026-12-01']},nextCursor:null};}});
await partial.summaries('a','b');await partial.summaries('a','b');assert.equal(partialCalls,2,'Incomplete reports cannot become cached complete totals');
console.log('PASS: summary-only reads, local BA/job/driver/rating filters, paged summaries, five-minute cache, cached detail pages, cache expiry and unprepared dates.');
