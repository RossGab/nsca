'use strict';
// Operator-only REST transport. Uses the same identity and Firestore transactions,
// for environments where the local SDK's lazy transaction RPC is rejected.
function decode(value) {
  if('nullValue' in value) return null;
  if('stringValue' in value) return value.stringValue;
  if('booleanValue' in value) return value.booleanValue;
  if('integerValue' in value) return Number(value.integerValue);
  if('doubleValue' in value) return Number(value.doubleValue);
  if('timestampValue' in value) return value.timestampValue;
  if('arrayValue' in value) return (value.arrayValue.values||[]).map(decode);
  if('mapValue' in value) return decodeFields(value.mapValue.fields||{});
  return value.referenceValue??value.bytesValue??value.geoPointValue??null;
}
function decodeFields(fields) {return Object.fromEntries(Object.entries(fields).map(([key,value])=>[key,decode(value)]));}
function encode(value) {
  if(value===null) return {nullValue:null};
  if(typeof value==='string') return {stringValue:value};
  if(typeof value==='boolean') return {booleanValue:value};
  if(typeof value==='number' && Number.isFinite(value)) return Number.isSafeInteger(value) ? {integerValue:String(value)} : {doubleValue:value};
  if(Array.isArray(value)) return {arrayValue:{values:value.map(encode)}};
  if(value && typeof value==='object') return {mapValue:{fields:encodeFields(value)}};
  throw new Error('Unsupported summary field value.');
}
function encodeFields(fields) {return Object.fromEntries(Object.entries(fields).filter(([,value])=>value!==undefined).map(([key,value])=>[key,encode(value)]));}
function installRestTransactions(db,getToken,request=fetch) {
  const database=db.formattedName,base='https://firestore.googleapis.com/v1/'+database+'/documents';
  db.runTransaction=async operation=> {
    for(let attempt=0;attempt<5;attempt++) {
      let transaction=null,writing=false;const writes=[];
      async function post(method,body) {
        const response=await request(base+':'+method,{method:'POST',headers:{Authorization:'Bearer '+await getToken(),'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(120000)});
        const data=await response.json();
        if(!response.ok) {const error=new Error(data.error?.message||'Firestore transaction request failed');error.status=data.error?.status;throw error;}
        return data;
      }
      const name=ref=>database+'/documents/'+ref.path;
      const tx={
        async getAll(...refs) {
          if(writing) throw new Error('Transaction reads must precede writes.');
          const mask=refs.every(ref=>ref.path.startsWith('TASK/')||ref.path.startsWith('driverCompletionContributions/')) ? {mask:{fieldPaths:[...new Set([...require('./driver-completion-summaries').SOURCE_FIELDS,'schema','taskId','groupId','date','days','category','completedAtMillis','customer'])]}} : {};
          const response=await post('batchGet',{documents:refs.map(name),...mask,...(transaction ? {transaction} : {newTransaction:{readWrite:{}}})});
          const rows=Array.isArray(response) ? response : [response];
          transaction=rows.find(row=>row.transaction)?.transaction||transaction;
          if(!transaction) throw new Error('Firestore did not return a transaction ID.');
          const byName=new Map(rows.map(row=>[row.found?.name||row.missing,row]));
          return refs.map(ref=>{const row=byName.get(name(ref));if(!row)throw new Error('Incomplete transaction read.');return {exists:!!row.found,data:()=>row.found ? decodeFields(row.found.fields||{}) : undefined};});
        },
        async get(ref) {return (await this.getAll(ref))[0];},
        set(ref,value) {writing=true;writes.push({update:{name:name(ref),fields:encodeFields(value)}});},
        update(ref,value) {writing=true;writes.push({update:{name:name(ref),fields:encodeFields(value)},updateMask:{fieldPaths:Object.keys(value)},currentDocument:{exists:true}});},
        delete(ref) {writing=true;writes.push({delete:name(ref)});}
      };
      try {
        const result=await operation(tx);
        if(transaction) await post('commit',{transaction,writes});
        else if(writes.length) throw new Error('Cannot write without a transaction.');
        return result;
      } catch(error) {
        if(transaction) {try {await post('rollback',{transaction});}catch(_) {}}
        if(!['ABORTED','UNAVAILABLE','DEADLINE_EXCEEDED'].includes(error.status)||attempt===4) throw error;
        await new Promise(resolve=>setTimeout(resolve,100*2**attempt));
      }
    }
  };
  return db;
}
module.exports={installRestTransactions,encodeFields,decodeFields};
