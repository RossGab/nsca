const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('functions/index.js','utf8');
const cells=source.slice(source.indexOf('function cellValue(value)'),source.indexOf('exports.generateTaskReport ='));
const csv=source.slice(source.indexOf('const csvPhilippineDateFormat'),source.indexOf('exports.generateTaskCsvReport ='));
class Timestamp {constructor(value){this.value=value;}toDate(){return new Date(this.value);}}
const ctx={Timestamp,Date,Intl,EXCEL_CELL_LIMIT:32767};vm.createContext(ctx);vm.runInContext(cells+csv,ctx);
const value='2026-12-14T03:00:00.000Z';
for(const field of ['uploadedAt','createdAt','completedAt','originalCompletedAt','photo2TakenAt','UPLOADEDAT'])assert.equal(ctx.csvReportValue(value,field),'"2026-12-14 11:00:00"');
assert.equal(ctx.csvReportValue(new Timestamp(value),'uploadedAt'),'"2026-12-14 11:00:00"');
assert.equal(ctx.csvReportValue({_seconds:Date.parse(value)/1000,_nanoseconds:0},'uploadedAt'),'"2026-12-14 11:00:00"');
assert.equal(ctx.csvReportValue({seconds:Date.parse(value)/1000,nanoseconds:0},'uploadedAt'),'"2026-12-14 11:00:00"');
assert.equal(ctx.csvReportValue('2026-12-14T16:00:00Z','uploadedAt'),'"2026-12-15 00:00:00"');
assert.equal(ctx.csvReportValue('2026-12-14T11:00:00+08:00','uploadedAt'),'"2026-12-14 11:00:00"');
for(const [input,field,expected] of [['00123','meterNumber','"00123"'],['2026-12-14','assignedDate','"2026-12-14"'],[value,'remarks','"'+value+'"'],[null,'uploadedAt','""'],['missing','uploadedAt','"missing"'],['a,"b"','customerName','"a,""b"""'],['=1+1','remarks','"\'=1+1"']])assert.equal(ctx.csvReportValue(input,field),expected);
console.log('PASS: CSV Philippine time for Firestore timestamps and ISO fields, midnight rollover, existing +08 offsets, unchanged date-only values, text, escaping and formula protection.');
