import {createSqlClient} from '../lib/postgres.mjs';
import {newJobToken,tokenHash,SUMMARY_ORIGIN,SUMMARY_PATH} from '../lib/claude-summary.mjs';
if(!process.argv.includes('--start'))throw Error('Usa --start para iniciar solo los lotes históricos preparados.');
const sql=createSqlClient();
try{
  for(let pass=0;pass<60;pass++){
    const jobs=await sql`select id::text,status,error_code from private.claude_summary_jobs where task='classify_call' and not fixture
      and snapshot->>'reason'='user_requested_unassigned_history' order by created_at,id`;
    const counts=jobs.reduce((all,job)=>(all[job.status]=(all[job.status]??0)+1,all),{});
    console.log(JSON.stringify({pass,batches:jobs.length,status:counts}));
    if(jobs.every(job=>['success','obsolete'].includes(job.status)))break;
    if(jobs.some(job=>['error','expired'].includes(job.status)))throw Error('Un lote necesita revisión; no se reintentó ni aumentó el cupo.');
    for(const job of jobs.filter(job=>job.status==='pending')){
      const token=newJobToken();
      const updated=await sql`update private.claude_summary_jobs set token_hash=${tokenHash(token)},expires_at=now()+interval '10 minutes'
        where id=${job.id}::uuid and status='pending' and task='classify_call' and not fixture and snapshot->>'reason'='user_requested_unassigned_history' returning id`;
      if(!updated.length)continue;
      let response;
      try{response=await fetch(`${SUMMARY_ORIGIN}${SUMMARY_PATH}?job=${job.id}`,{method:'POST',redirect:'error',
        headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({action:'start'}),signal:AbortSignal.timeout(60000)});}
      catch{throw Error('No se confirmó la solicitud. Revisar el estado guardado antes de reintentar.');}
      if(!response.ok)throw Error(`No se inició el lote: HTTP ${response.status}. No se repitió la solicitud.`);
      const outcome=await response.json();
      console.log(JSON.stringify({batch:job.id,status:outcome.status}));
      if(outcome.status==='not_started')break;
      if(outcome.status!=='started')throw Error(`Claude no inició el lote: ${outcome.status}. Se conserva la cola.`);
    }
    if(pass===59)throw Error('La revisión continúa en la cola; aún no se confirmó el resultado de todos los lotes.');
    await new Promise(resolve=>setTimeout(resolve,10000));
  }
}finally{await sql.end();}
