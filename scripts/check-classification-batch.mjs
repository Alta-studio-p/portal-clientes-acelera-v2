import {createSqlClient} from '../lib/postgres.mjs';
import {newJobToken,tokenHash,SUMMARY_ORIGIN,SUMMARY_PATH} from '../lib/claude-summary.mjs';
if(!process.argv.includes('--start'))throw Error('Usa --start para probar dos llamadas ficticias, sin datos de clientes.');
const sql=createSqlClient();
try{
  const token=newJobToken();
  const inputs=[
    {title:'Prueba ficticia A',summary:'El cliente no se conectó a esta sesión. El coach esperó sin participantes externos.',transcript:'',external_speakers:0,duration_seconds:600,coach_is_caro:false},
    {title:'Prueba ficticia B',summary:'El coach y el cliente practicaron dos respuestas de entrevista y acordaron preparar ejemplos concretos para la siguiente sesión.',transcript:'',external_speakers:1,duration_seconds:3300,coach_is_caro:false},
  ];
  const [job]=await sql`insert into private.claude_summary_jobs(fixture,source_hash,snapshot,token_hash,expires_at,task)
    values(true,'classification-batch-fixture',${JSON.stringify({batch:inputs.map((input,i)=>({ref:`C${i+1}`,input}))})}::jsonb,${tokenHash(token)},now()+interval '1 hour','classify_call') returning id::text`;
  const response=await fetch(`${SUMMARY_ORIGIN}${SUMMARY_PATH}?job=${job.id}`,{method:'POST',redirect:'error',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({action:'start'}),signal:AbortSignal.timeout(60000)});
  const started=await response.json();
  if(!response.ok||started.status!=='started')throw Error(`Prueba no iniciada: HTTP ${response.status}, ${started.status??'unavailable'}`);
  console.log(JSON.stringify({fixture:job.id,status:'started'}));
  for(let attempt=0;attempt<60;attempt++){
    const [row]=await sql`select status,result,error_code from private.claude_summary_jobs where id=${job.id}::uuid`;
    if(row.status==='success'){console.log(JSON.stringify({fixture:job.id,status:row.status,categories:row.result.results.map(v=>({ref:v.ref,category:v.category})),clientWrites:0}));break;}
    if(['error','expired','obsolete'].includes(row.status)||attempt===59)throw Error(`Prueba pendiente o fallida: ${row.status}, ${row.error_code??'sin resultado'}`);
    await new Promise(resolve=>setTimeout(resolve,5000));
  }
}finally{await sql.end();}
