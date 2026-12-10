const assert=require('node:assert/strict');
const {installRestTransactions,encodeFields,decodeFields}=require('../functions/operator-rest-transactions');
(async()=> {
  const value={ready:false,scanned:1000,cursor:{date:'2026-12-01',id:'TASK_ONE'},empty:null,values:[1,'x',true]};
  assert.deepEqual(decodeFields(encodeFields(value)),value);
  const database='projects/test/databases/drver-task',documents=new Map(),calls=[];
  let abortOnce=true,callbacks=0;
  const request=async(url,options)=> {
    assert.equal(options.headers.Authorization,'Bearer fake-test-token');
    const method=url.split(':').at(-1),body=JSON.parse(options.body);calls.push({method,body});
    if(method==='batchGet') return {ok:true,json:async()=>body.documents.slice().reverse().map(name=>documents.has(name)
      ? {found:{name,fields:encodeFields(documents.get(name))},transaction:'fake-transaction'}
      : {missing:name,transaction:'fake-transaction'})};
    if(method==='commit' && abortOnce) {abortOnce=false;return {ok:false,json:async()=>({error:{status:'ABORTED',message:'retry'}})};}
    if(method==='commit') for(const write of body.writes) {
      if(write.delete) documents.delete(write.delete);
      else if(write.updateMask) documents.set(write.update.name,{...documents.get(write.update.name),...decodeFields(write.update.fields)});
      else documents.set(write.update.name,decodeFields(write.update.fields));
    }
    return {ok:true,json:async()=>({})};
  };
  const db={formattedName:database};installRestTransactions(db,async()=> 'fake-test-token',request);
  const a={path:'driverCompletionSummaryCoverage/a'},b={path:'driverCompletionSummaryCoverage/b'};
  await db.runTransaction(async tx=> {
    callbacks++;const [one,two]=await tx.getAll(a,b);assert(!one.exists&&!two.exists);
    tx.set(a,value);tx.set(b,{ready:true});
  });
  assert.equal(callbacks,2);assert.equal(calls.filter(x=>x.method==='rollback').length,1);
  assert.deepEqual(documents.get(database+'/documents/'+a.path),value);
  await db.runTransaction(async tx=> {
    const [one,two]=await tx.getAll(a,b);assert.equal(one.data().scanned,1000);assert.equal(two.data().ready,true);
    tx.update(a,{scanned:2000});tx.delete(b);
    await assert.rejects(tx.get(a),/reads must precede writes/);
  });
  assert.equal(documents.get(database+'/documents/'+a.path).scanned,2000);
  assert.deepEqual(documents.get(database+'/documents/'+a.path).cursor,value.cursor);
  assert(!documents.has(database+'/documents/'+b.path));
  console.log('PASS: REST transaction field roundtrip, unordered reads, abort/retry, rollback, atomic commits, partial updates, deletes and read-before-write guard.');
})().catch(error=>{console.error(error);process.exitCode=1;});
