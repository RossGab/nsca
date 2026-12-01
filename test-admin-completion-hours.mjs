import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const {completionHours}=await import('data:text/javascript;base64,'+Buffer.from(await readFile(new URL('./admin-completion-hours.js',import.meta.url),'utf8')).toString('base64'));
const task=(day,hour=8)=>({status:'COMPLETED',completedAt:Date.parse(`2026-11-${String(day).padStart(2,'0')}T${String(hour).padStart(2,'0')}:00:00+08:00`)});
for(const days of [1,3,5,7]) {
 const result=completionHours(Array.from({length:days},(_,i)=>task(28-i)),`2026-11-${29-days}`,'2026-11-28',Number);
 assert.equal(result.groups.length,Math.min(days,5));
 assert.equal(result.groups.reduce((sum,g)=>sum+g.counts[8],0),days);
 assert.equal(result.groups[0].counts[8],1);
 if(days>5) {assert.equal(result.groups[4].counts[8],days-4);assert.match(result.groups[4].label,/older/);}
}
const result=completionHours([task(28,0),task(27),task(26),{status:'COMPLETED'},{status:'PENDING',completedAt:task(28).completedAt},{...task(27),correctedCompletedAt:task(28,23).completedAt}], '2026-11-28','2026-11-28',Number);
assert.equal(result.groups[0].counts[0],1);
assert.equal(result.groups[0].counts[23],1);
assert.equal(result.outside,2);assert.equal(result.missing,1);
console.log('PASS: 1/3/5/7 dates, older-date totals, PH midnight, corrected timestamps, pending exclusion and unplotted counts.');
