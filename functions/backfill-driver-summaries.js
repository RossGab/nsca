'use strict';
// Explicit operator action only. Nothing scans TASK when the dashboard opens.
const admin=require('firebase-admin');
const {getFirestore,FieldPath}=require('firebase-admin/firestore');
const {project,reconcileBatch,META,range,SOURCE_FIELDS}=require('./driver-completion-summaries');
async function main(args=process.argv.slice(2)) {
  const option=name=>{const i=args.indexOf('--'+name);return i<0 ? '' : args[i+1]||'';};
  const all=args.includes('--all'),from=option('from'),to=option('to'),since=option('since');
  if(since && !require('./completion-rules').dateKey(since)) throw new Error('Choose a valid --since date.');
  if(since && (all||from||to)) throw new Error('Choose --since, --all, or a bounded date range.');
  if(!all && !since && (!from||!to)) throw new Error('Choose --since YYYY-MM-DD, --all, or --from YYYY-MM-DD --to YYYY-MM-DD. Add --execute to write summaries; otherwise only an aggregate source count is read.');
  if(all && (from||to)) throw new Error('Choose either --all or a date range.');
  const dates=since ? ['since-'+since] : all ? ['all'] : range(from,to),pages=Number(option('pages')||10);
  if(!Number.isInteger(pages)||pages<1||pages>10000) throw new Error('--pages must be between 1 and 10000 (1000 source tasks per page).');
  let db;
  // Optional reuse of the operator's existing Firebase CLI login, without exporting tokens.
  if(option('firebase-cli')) {
      const auth=require(require('node:path').resolve(option('firebase-cli'),'lib/auth'));
      const account=auth.getGlobalDefaultAccount();
      if(!account?.tokens?.refresh_token) throw new Error('Sign in using firebase login first.');
      const {GoogleAuth,OAuth2Client}=require('google-auth-library');
      const client=new OAuth2Client();
      client.refreshHandler=async()=> {
        const token=await auth.getAccessToken(account.tokens.refresh_token,['https://www.googleapis.com/auth/cloud-platform']);
        return {access_token:token.access_token,expiry_date:Number(token.expires_at)||Date.now()+3600000};
      };
      const {Firestore}=require('@google-cloud/firestore');
      db=new Firestore({projectId:option('project')||'driva-pwa',databaseId:'drver-task',auth:new GoogleAuth({authClient:client})});
      require('./operator-rest-transactions').installRestTransactions(db,async()=> (await client.getAccessToken()).token);
  } else {
    if(!admin.apps.length) admin.initializeApp({projectId:option('project')||'driva-pwa'});
    db=getFirestore('drver-task');
  }
  let budget=pages;
  for(const date of dates) {
    let base=db.collection('TASK');
    if(since) base=base.where('assignedDate','>=',since);
    else if(date!=='all') base=base.where('assignedDate','==',date);
    if(!args.includes('--execute')) {
      console.log(JSON.stringify({date,sourceTasks:(await base.count().get()).data().count,writes:false}));continue;
    }
    const ref=db.collection(META).doc(date),token=require('node:crypto').randomUUID();
    const state=await db.runTransaction(async tx=> {
      const snap=await tx.get(ref),old=snap.exists ? snap.data() : {};
      if(old.ready===true) return null;
      if(old.lockUntil>Date.now()) throw new Error('Another backfill holds this date. Wait for it to finish.');
      tx.set(ref,{...old,ready:false,token,lockUntil:Date.now()+600000,schema:1});return old;
    });
    if(state===null) {
      if(since) await publishBaseline(db,since);
      console.log(JSON.stringify({date,ready:true,skipped:true}));continue;
    }
    let cursor=state.cursor||'',scanned=Number(state.scanned||0),finished=false;
    try {
      while(budget>0 && !finished) {
        let query=since ? base.orderBy('assignedDate').orderBy(FieldPath.documentId()) : base.orderBy(FieldPath.documentId());
        query=query.limit(1000).select(...SOURCE_FIELDS);
        if(cursor) query=since ? query.startAfter(cursor.date,cursor.id) : query.startAfter(cursor);
        const snapshot=await query.get();budget--;
        // Group counter changes within a transaction instead of writing a daily total for each task.
        const eligible=snapshot.docs.filter(doc=>project(doc.id,doc.data())).map(doc=>doc.id);
        const batches=[];
        for(let start=0;start<eligible.length;start+=400) batches.push(eligible.slice(start,start+400));
        const apply=async ids=> {
          try {await reconcileBatch(db,ids);}
          catch(error) {
            if(error.code!=='SUMMARY_BATCH_TOO_LARGE'||ids.length<2) throw error;
            const middle=Math.ceil(ids.length/2);await apply(ids.slice(0,middle));await apply(ids.slice(middle));
          }
        };
        for(let start=0;start<batches.length;start+=2) {
          const outcomes=await Promise.allSettled(batches.slice(start,start+2).map(apply));
          const failed=outcomes.find(result=>result.status==='rejected');if(failed) throw failed.reason;
        }
        scanned+=snapshot.size;
        const last=snapshot.docs.at(-1);
        cursor=last ? since ? {date:last.data().assignedDate,id:last.id} : last.id : cursor;
        finished=snapshot.size<1000;
        await db.runTransaction(async tx=> {
          const current=await tx.get(ref);if(current.data()?.token!==token) throw new Error('Backfill lease lost; resume later.');
          tx.set(ref,{schema:1,ready:finished,cursor,scanned,token,lockUntil:Date.now()+600000,checkedAt:new Date().toISOString()});
        });
        console.log(JSON.stringify({date,scanned,ready:finished}));
      }
    } finally {
      await db.runTransaction(async tx=> {
        const current=await tx.get(ref);
        if(current.data()?.token===token) tx.update(ref,{lockUntil:0});
      });
    }
    if(finished && since) await publishBaseline(db,since);
    if(!finished) {console.log('Page budget reached. Run the same command again to resume without double-counting.');return;}
  }
}
async function publishBaseline(db,since) {
  const ref=db.collection(META).doc('baseline');
  await db.runTransaction(async tx=> {
    const snap=await tx.get(ref),old=snap.exists ? snap.data() : {};
    const from=old.ready===true && old.from<since ? old.from : since;
    tx.set(ref,{schema:1,ready:true,from,checkedAt:new Date().toISOString()});
  });
}
if(require.main===module) main().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={main};
