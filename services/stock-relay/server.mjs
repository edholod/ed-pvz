import http from 'node:http'
import {createHash,createHmac} from 'node:crypto'
const sessions=new Map(), busy=new Set(), recent=new Map()
const gh=process.env.ED_STOCK_GISTS, secret=process.env.SIGNING_KEY
const sha=s=>createHash('sha256').update(s).digest('hex')
const hex=/^[a-f0-9]{64}$/
async function json(url,headers,method,body){
 const res=await fetch(url,{headers,method,body:body&&JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(45000)})
 if(!res.ok)throw res.status===409?409:502
 return res.json()
}
export async function handle(req,res){
 const send=(code,obj={})=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(obj))}
 if(req.url==='/health')return send(200,{ready:!!(gh&&secret)})
 if(req.url!=='/v1'||req.method!=='POST')return send(404)
 if(!gh||!secret)return send(503)
 const w=req.headers['x-station-key'], b=req.headers['x-batch'],i=Number(req.headers['x-index'])
 if(!hex.test(w)||!hex.test(b)||!Number.isInteger(i)||i< -1||i>=250)return send(400)
 const size=Number(req.headers['content-length'])
 if(!(size>0&&size<=12000))return send(413)
 const key=sha(w),now=Date.now()
 if(busy.has(key)||busy.size>=20)return send(429)
 busy.add(key)
 try{
  const link=id=>json('https://duerixyhzapotoeclggz.supabase.co/functions/v1/ed-stock-upload',{'x-station-key':w,'x-direct':'1','x-gist-id':id||''},'POST',{})
  let s=sessions.get(key)
  if(i===0&&s?.batch!==b){
   if(sessions.size>=32||now-(recent.get(key)||0)<45000)return send(429)
   const {id}=await link()
   s={batch:b,id,parts:[],time:now};sessions.set(key,s)
  }
  if(!s||s.batch!==b)return send(409)
  let data=''
  for await(const buf of req){data+=buf.toString('utf8');if(data.length>12000)return send(413)}
  if(i>=0){
   if(i>s.parts.length||!/^[A-Za-z0-9+/=]+$/.test(data))return send(400)
   s.parts[i]=data;s.time=now
   return send(200,{ack:i})
  }
  const raw=s.parts.join('')
  if(sha(raw)!==b||raw.length<48)return send(422)
  const {id}=await link()
  if(id!==s.id||id&&!/^[a-f0-9]{20,64}$/.test(id))return send(409)
  const files={}
  for(let n=0;n<4;n++)files['part'+n+'.txt']={content:raw.slice(n*750000,(n+1)*750000)||'-'}
  const desc='EdPVZ '+createHmac('sha256',secret).update(key).digest('hex')
  const api='https://api.github.com/gists'+(id?'/'+id:'')
  const headers={Authorization:'Bearer '+gh,'User-Agent':'EdPVZ-Stock','Content-Type':'application/json'}
  if(id){
   const old=await json(api,headers,'GET')
   if(old.public!==false||old.description!==desc)return send(403)
  }
  const g=await json(api,headers,id?'PATCH':'POST',id?{files}:{files,description:desc,public:false})
  if(g.public!==false||!/^[a-f0-9]{20,64}$/.test(g.id)||id&&id!==g.id)return send(502)
  if(!id&&(await link(g.id)).id!==g.id)return send(409)
  sessions.delete(key);recent.set(key,Date.now())
  return send(200,{id:g.id})
 }catch(e){return send(e===409?409:502)}finally{busy.delete(key)}
}
setInterval(()=>{for(const [k,s] of sessions)if(Date.now()-s.time>600000)sessions.delete(k);for(const [k,t] of recent)if(Date.now()-t>60000)recent.delete(k)},60000).unref()
if(process.env.NODE_ENV!=='test')http.createServer(handle).listen(Number(process.env.PORT||10000),'0.0.0.0')
