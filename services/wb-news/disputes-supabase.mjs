// Private authenticated transport. Financial data never enters public feeds.
export const syncConfigured=()=>Boolean(process.env.SUPABASE_URL&&process.env.EDPVZ_INGEST_TOKEN);
export async function ingest(body, options={}){
 // Claims and finish transitions cannot safely be replayed after a lost response.
 const retry = !body || ['scope','encrypted_session','heartbeat'].includes(body.kind);
 for(let attempt=0;;attempt++){
  try{return await send(body,options)}
  catch(error){
   if(!retry || attempt >= (body?.kind==='heartbeat'?1:2) ||
      !(['TypeError','TimeoutError'].includes(error.name)||/^ingest_(408|429|5\d\d)$/.test(error.message)))throw error;
   await new Promise(resolve=>setTimeout(resolve,1000*3**attempt+Math.random()*500));
  }
 }
}
async function send(body, {timeoutMs = 45000} = {}){
 if(!syncConfigured())throw Error('credentials_not_configured');
 const response=await fetch(new URL('/functions/v1/edpvz-disputes-ingest',process.env.SUPABASE_URL),{
  method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','x-edpvz-ingest-token':process.env.EDPVZ_INGEST_TOKEN},
  ...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(timeoutMs)});
 if(!response.ok)throw Error('ingest_'+response.status);return response.json();
}
export const sessionEnvelope=(method,envelope)=>ingest(method==='GET'?undefined:{kind:'encrypted_session',envelope});
export const saveInspection=(_owner,inspection)=>ingest({sections:(inspection.sections||[]).map(({key,state})=>({key,state}))});
export async function saveScope(batch,{worker,run_id}){
 const {rows=[],tickets=[],...rest}=batch;
 for(let offset=0;offset<rows.length;offset+=100)await ingest({...rest,kind:'scope',worker,run_id,complete:false,status:'running',rows:rows.slice(offset,offset+100)});
 let last;
 const size=rest.key==='tickets'?20:1;
 for(let i=0;i<tickets.length;i+=size){
  last=await ingest({...rest,kind:'scope',worker,run_id,complete:false,status:'running',tickets:tickets.slice(i,i+size)});
 }
 // The single-ticket write already checkpoints this running scope. Keep the
 // terminal empty request for completion, partial status and count validation.
 if(!rows.length&&tickets.length&&rest.complete===false&&rest.status==='running')return last;
 return ingest({...rest,kind:'scope',worker,run_id,rows:[],tickets:[]});
}

