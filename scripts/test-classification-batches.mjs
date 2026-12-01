import assert from 'node:assert/strict';
import {classificationBatchPayload,classificationBatchResults,classificationHash} from '../lib/call-classification.mjs';
import {completeClassification} from '../lib/call-classification-store.mjs';
import {startClassificationBatch} from '../lib/claude-summary-store.mjs';

const input={title:'Sesión ficticia',summary:'El cliente no se conectó a esta sesión.',transcript:'',duration_seconds:600,external_speakers:0,coach_is_caro:false};
const result={category:'no_show',confidence:0.99,reason:'Ausencia explícita en esta sesión.',evidence:[{field:'summary',quote:input.summary}],class_title:null,class_description:null};
const first={id:'call1',title:input.title,summary:input.summary,duration_seconds:600,client_id:null,coach_id:'coach',coach_is_caro:false,share_url:'https://fathom.video/share/fixture'};
const second={...first,id:'call2',classification_override_at:'2026-12-01'};
const batch=[first,second].map((call,index)=>({ref:`C${index+1}`,call_id:call.id,source_hash:classificationHash(call),input}));
const answer={results:batch.map(item=>({ref:item.ref,...result}))};
assert.equal(classificationBatchPayload(batch).input.calls.length,2);
assert.equal(classificationBatchResults(batch,answer).size,2);
assert.throws(()=>classificationBatchResults(batch,{results:[answer.results[0],answer.results[0]]}));
assert.throws(()=>classificationBatchResults(batch,{results:[{...answer.results[0],ref:'C3'},answer.results[1]]}));
assert.throws(()=>classificationBatchResults(batch,{results:[{...answer.results[0],evidence:[{field:'summary',quote:'Cita que no existe en ninguna llamada'}]},answer.results[1]]}));
assert.throws(()=>classificationBatchResults(batch,{results:[answer.results[0]]}));
const writes=[];
const tx=async(strings,...values)=>{
  const query=strings.join('?');
  if(query.includes('select c.*'))return [values[0]==='call1'?first:second];
  if(query.includes('select id from public.coach_fees'))return [];
  writes.push({query,values});return [];
};
const job={id:'job',snapshot:{batch},task:'classify_call'};
assert.equal((await completeClassification(tx,{...job,fixture:true},answer)).status,200);
assert.equal(writes.length,1);assert(writes[0].query.includes('claude_summary_jobs'));writes.length=0;
assert.equal((await completeClassification(tx,job,answer)).status,200);
assert.equal(writes.filter(w=>w.query.includes('set discarded_at=now()')).length,1);
assert.equal(writes.filter(w=>w.query.includes('insert into private.call_classifications')).length,1);
assert.deepEqual(JSON.parse(writes.at(-1).values[0]).skipped_refs,['C2']);
assert(!writes.some(w=>w.query.includes('insert into public.masterclasses')));
assert(!writes.some(w=>/set client_id|set summary/.test(w.query)));
writes.length=0;
assert.equal((await completeClassification(tx,job,{results:[]})).status,422);assert.equal(writes.length,0);
const noQuery=async()=>{throw Error('Must not dispatch or query');};
assert.equal((await startClassificationBatch(noQuery,{...job,fixture:true,status:'pending'})).status,'not_started');
assert.equal((await startClassificationBatch(noQuery,{...job,status:'running'})).status,'not_started');
assert.equal((await startClassificationBatch(noQuery,{...job,task:'translate_call',status:'pending'})).status,'not_started');
const enabled=process.env.CLAUDE_SUMMARIES_ENABLED;process.env.CLAUDE_SUMMARIES_ENABLED='1';
try{assert.equal((await startClassificationBatch(async()=>[{id:'provider-paused'}],{...job,status:'pending'})).status,'provider_cooldown');}
finally{if(enabled===undefined)delete process.env.CLAUDE_SUMMARIES_ENABLED;else process.env.CLAUDE_SUMMARIES_ENABLED=enabled;}
console.log('PASS: batch coverage, exact references, literal evidence, fixtures, stale/manual edits and reversible no-show guard.');
