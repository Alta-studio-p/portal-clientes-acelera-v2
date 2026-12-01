import {createHash} from 'node:crypto';
import {createSqlClient} from '../lib/postgres.mjs';
import {classificationHash,classificationInput,classificationTranscript} from '../lib/call-classification.mjs';

const sql=createSqlClient();
try{
  const calls=await sql`select c.*,co.full_name coach_name,(co.fathom_source_key='caro') coach_is_caro
    from public.calls c left join public.coaches co on co.id=c.coach_id
    where c.client_id is null and c.discarded_at is null and c.classification_override_at is null
      and c.source='fathom' and c.started_at<=now() order by c.started_at,c.id`;
  const reviewed=await sql`select call_id::text,source_hash from private.call_classifications`;
  const known=new Set(reviewed.map(row=>`${row.call_id}:${row.source_hash}`));
  const candidates=calls.filter(call=>!known.has(`${call.id}:${classificationHash(call)}`));
  console.log(JSON.stringify({unassigned:calls.length,already_classified:calls.length-candidates.length,to_review:candidates.length}));
  if(process.argv.includes('--apply')){
    const prepared=[];
    for(const call of candidates){
      const transcript=!call.summary?await classificationTranscript(call.share_url):{};
      prepared.push({call_id:call.id,source_hash:classificationHash(call),input:classificationInput(call,transcript)});
    }
    const report=await sql.transaction(async tx=>{
      await tx`select pg_advisory_xact_lock(hashtext('classification-backfill-v1'))`;
      const jobs=await tx`select call_id::text,source_hash,snapshot from private.claude_summary_jobs where task='classify_call'`;
      const existing=new Set();
      for(const job of jobs){
        if(job.call_id)existing.add(`${job.call_id}:${job.source_hash}`);
        for(const item of job.snapshot?.batch??[])existing.add(`${item.call_id}:${item.source_hash}`);
      }
      const remaining=prepared.filter(item=>!existing.has(`${item.call_id}:${item.source_hash}`));
      const batches=[];let current=[];
      for(const item of remaining){
        if(current.length&&(current.length>=6||Buffer.byteLength(JSON.stringify([...current,item]))>110000)){batches.push(current);current=[];}
        current.push(item);
      }
      if(current.length)batches.push(current);
      for(const items of batches){
        const batch=items.map((item,index)=>({...item,ref:`C${index+1}`}));
        const hash=createHash('sha256').update(JSON.stringify(['classification-batch-v1',batch.map(({call_id,source_hash})=>({call_id,source_hash}))])).digest('hex');
        await tx`insert into private.claude_summary_jobs(call_id,source_hash,snapshot,task)
          values(null,${hash},${JSON.stringify({batch,classification_only:true,reason:'user_requested_unassigned_history'})}::jsonb,'classify_call')`;
      }
      return {queued_calls:remaining.length,batches:batches.length,already_queued:prepared.length-remaining.length};
    });
    console.log(JSON.stringify(report));
  }else console.log('Solo lectura. Usa --apply para preparar lotes de llamadas sin cliente. No asigna perfiles ni publica clases.');
}finally{await sql.end();}
