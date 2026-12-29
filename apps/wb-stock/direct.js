'use strict'
const $=s=>document.querySelector(s),view=$('#view'),picker=$('#switch'),state=$('#state')
function el(tag,text='',cls=''){let e=document.createElement(tag);e.className=cls;e.textContent=text;return e}
function btn(label,fn,cls){let b=el('button',label,cls);b.onclick=fn;return b}
function input(label,type='search'){let i=el('input');i.type=type;i.placeholder=label;i.setAttribute('aria-label',label);return i}
function block(cls='tools',parent=view){let x=el('div','',cls);parent.append(x);return x}
const tabs=['Склад','В пути','Возвраты','Поиск по ШК','Инвентаризация','Операции','Статистика','С телефона']
let list=[],point,data={},rows=[],stock=[],tab=0,seq=0,uid
const field=$('#code'),connect=$('#connect')
const bytes=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0))
const target=new URLSearchParams(window.location?.search).get('point')
function account(){
 try{const a=JSON.parse(localStorage.getItem('edpvz-auth-v1'))
 return a?.access_token && a.expires_at>Date.now()/1000 && a.user?.id || null}catch{return null}
}
const owner=target!==null?account():null
const syncNote=el('small');state.after(syncNote)
function keys13(p){
 const user=p.guest?owner+'-'+p.guest:owner
 return [JSON.stringify(['ed-stock-v2',user,p.org,p.point]),'stock-end:'+user+':'+p.point+':','progress13:'+user+':'+p.source]
}
function dates13(prefix){return Object.keys(localStorage).filter(k=>k.startsWith(prefix))}
function dirty13(){
 const p=point
 if(!p?.source||!owner)return
 localStorage.setItem(keys13(p)[2]+'dirty',crypto.randomUUID())
 syncNote.textContent='Сохраняем изменения…'
 clearTimeout(p.pushTimer);p.pushTimer=setTimeout(()=>progress13(p),800)
}
async function progress13(p){
 if(!owner||!p?.source||p.syncing||p!==point||!can13(0)||!permitted())return
 p.syncing=true
 const [k,prefix,mark]=keys13(p),dirty=mark+'dirty',slot=p.guest||p.source
 try{
  const version=Number(localStorage.getItem(mark)||0),flag=localStorage.getItem(dirty)
  const key=await crypto.subtle.importKey('raw',await mac13(p.key,'progress13|'+owner+'|'+slot),'AES-GCM',false,['encrypt','decrypt'])
  let payload=''
  if(flag){
   const iv=crypto.getRandomValues(new Uint8Array(12))
   const content=[localStorage.getItem(k),dates13(prefix).map(s=>[s.slice(prefix.length),localStorage.getItem(s)])]
   payload=hex13(iv)+hex13(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,enc13(JSON.stringify(content))))
  }
  const res=await access13(slot,payload,version,'progress')
  if(p!==point||!permitted())return
  if(res.conflict){
   syncNote.textContent='Другое устройство сохранило изменения. Ваша копия осталась здесь. '
   syncNote.append(btn('Загрузить с другого устройства',()=>{if(confirm('Заменить местный отчёт и даты хранения?')){localStorage.removeItem(dirty);localStorage.removeItem(mark);progress13(p)}}));return
  }
  if(flag){
   localStorage.setItem(mark,String(res.rev))
   if(flag===localStorage.getItem(dirty))localStorage.removeItem(dirty)
  }else if(res.payload){
   const raw=unhex13(res.payload)
   const [session,dates]=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:raw.slice(0,12)},key,raw.slice(12))))
   if(p!==point||!permitted()||localStorage.getItem(dirty))return
   if(session)localStorage.setItem(k,session);else localStorage.removeItem(k)
   dates13(prefix).forEach(s=>localStorage.removeItem(s))
   for(const [suffix,v] of dates)localStorage.setItem(prefix+suffix,v)
   localStorage.setItem(mark,String(res.rev))
   if(tab===4||tab===0){shelfState=undefined;paint()}
  }else if(!res.rev&&!version&&(localStorage.getItem(k)||dates13(prefix).length)){dirty13();return}
  syncNote.textContent=localStorage.getItem(dirty)?'Сохраняем изменения…':'Инвентаризация и даты хранения синхронизированы с вашим аккаунтом'
 }catch{if(point===p)syncNote.textContent='Синхронизация отчёта и дат недоступна. Повторим автоматически.'}
 finally{p.syncing=false}
}
setInterval(()=>{if(point&&(!document.hidden||localStorage.getItem(keys13(point)[2]+'dirty')))progress13(point)},30000)

const ref13=new URLSearchParams(location.search).get('member')
const enc13=s=>new TextEncoder().encode(s),hex13=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('')
function unhex13(s){if(!/^(?:[0-9a-f]{2})+$/.test(s))throw Error();return Uint8Array.from(s.match(/../g),v=>parseInt(v,16))}
async function mac13(key,msg){
 const k=await crypto.subtle.importKey('raw',key,{name:'HMAC',hash:'SHA-256'},false,['sign'])
 return new Uint8Array(await crypto.subtle.sign('HMAC',k,enc13(msg)))
}
async function unpack13(p,raw,body){
 let off=4
 function next(){const n=new DataView(raw.buffer).getUint32(off);off+=4;if(n>raw.length-off)throw Error();off+=n;return raw.slice(off-n,off)}
 const parse=b=>JSON.parse(new TextDecoder().decode(b))
 const [salt,wraps]=parse(next())
 if(!/^[a-f0-9]{32}$/.test(salt))throw Error()
 const prefix='EP13|'+p.point+'|'+salt+'|'
 async function dec(k,label,b){
  const key=await crypto.subtle.importKey('raw',k,'AES-GCM',false,['decrypt'])
  return crypto.subtle.decrypt({name:'AES-GCM',iv:b.slice(0,12),additionalData:enc13(prefix+label)},key,b.slice(12))
 }
 const keys=p.guest?parse(await dec(await mac13(p.key,p.nonce),p.guest,unhex13(wraps[p.guest]))):null
 const d={id:p.point,version:2,codeVersion:1,rows:[],archive:[],days:[],cells:[]}
 let ts,total=0
 for(let i=0;i<5;i++){
  const b=next()
  if(p.guest&&!(p.mask&(1<<i)))continue
  const plain=await dec(keys?unhex13(keys[i]):await mac13(p.key,prefix+i),i,b)
  const stream=new Blob([plain]).stream().pipeThrough(new DecompressionStream('gzip')).getReader(),chunks=[]
  for(;;){const {value,done}=await stream.read();if(done)break;if((total+=value.length)>13000000){await stream.cancel();throw Error()}chunks.push(value)}
  const part=JSON.parse(await new Blob(chunks).text())
  if(ts&&ts!==part.ts*1000)throw Error()
  ts=part.ts*1000;d.rows=d.rows.concat(part.rows)
  for(const name of ['archive','days','cells','storageVersion','traceVersion'])if(name in part)d[name]=part[name]
 }
 if(!ts||off!==raw.length)throw Error()
 return {d,ts,body}
}
async function access13(op,who='',bits=0,mode='access'){
 if(!target||!permitted())throw Error('Войдите на edpvz.ru и снова откройте ссылку.')
 const a=JSON.parse(localStorage.getItem('edpvz-auth-v1'))
 const r=await fetch('https://duerixyhzapotoeclggz.supabase.co/rest/v1/rpc/ed_stock_'+mode+'13',{method:'POST',credentials:'omit',redirect:'error',headers:{apikey:'sb_publishable_fKE2S2rAz7VMa54rgO4uvQ_vyzFPwmV',Authorization:'Bearer '+a.access_token,'Content-Type':'application/json'},body:JSON.stringify({dest:target,op,who,bits}),signal:AbortSignal.timeout(12000)})
 if(!r.ok)throw Error(op==='add'?'Проверьте логин. Возможно, пользователь уже добавлен.':'Проверьте подключение и права аккаунта.')
 return r.json()
}
const scopes13=['Ячейки, склад и инвентаризация','В пути','Возвраты, коробки и брак','Выдачи, примерка, поиск, излишки и архив','Операции и статистика']
function can13(i){return !point?.guest||!!(point.mask&[1,2,4,15,1,16,16,0][i])}
function staff13(){
 document.querySelector('#staff13')?.remove()
 if(!point?.source||point.guest||!linked)return
 const p=point,box=el('details','','panel');box.id='staff13'
 $('nav').before(box)
 box.append(el('summary','Доступ сотрудников и другие устройства'))
 box.append(el('p','На всех устройствах склад открывается через ваш аккаунт без повторного ввода кода. Сотруднику передайте только его ссылку и отдельный код. Для выдачи прав нужен «Склад 13» на ПК.'))
 const name=input('Логин сотрудника в Эд ПВЗ','text'),grid=block('tools',box)
 grid.append(name)
 const checks=scopes13.map(t=>{const l=el('label'),c=el('input');c.type='checkbox';l.append(c,' '+t);grid.append(l);return c})
 const note=el('p'),out=el('div')
 async function render(op,who,bits){
  try{
   note.textContent='Проверяем…'
   const records=await access13(op,who,bits)
   out.replaceChildren()
   note.textContent='Поиск по ШК доступен только по открытым товарам. Изменения вступят в силу после отправки с ПК. Для смены прав отзовите доступ и добавьте заново.'
   for(const a of records){
    const row=block('tools',out)
    row.append(el('b','@'+a.name),el('small',scopes13.filter((_,i)=>a.mask&(1<<i)).join(' · ')),
     btn('Скопировать приглашение',async()=>{
      if(!permitted()||point!==p)return
      const code='ED13.'+p.point+'.'+hex13(await mac13(p.key,'invite|'+a.id))
      const txt=location.origin+'/apps/wb-stock/?point='+encodeURIComponent(target)+'&member='+a.id+'&v=130\n'+code
      try{await navigator.clipboard.writeText(txt);note.textContent='Ссылка и код скопированы. Передайте их лично сотруднику.'}catch{prompt('Ссылка и код',txt.replace('\n',' '))}
     }),btn('Отозвать',()=>{if(confirm('Отозвать доступ у @'+a.name+'?'))render('delete',a.id)}))
   }
  }catch(e){note.textContent=e.message}
 }
 box.append(btn('Предоставить доступ',()=>{
  const bits=checks.reduce((n,c,i)=>n|(c.checked?1<<i:0),0),who=name.value.trim().replace(/^@/,'')
  if(!bits||!who){note.textContent='Укажите логин и выберите разделы.';return}
  render('add',who,bits)
 },'primary'),note,out)
 box.ontoggle=()=>{if(box.open)render('list')}
}
async function employee13(code){
 try{
  const a=await access13('open',ref13)
  if(!a.id)throw Error('Нет доступа. Проверьте аккаунт и приглашение.')
  const m=/^ED13\.([1-9]\d{0,11})\.([0-9a-f]{64})$/.exec(code)
  if(!m)throw Error('Введите личный код сотрудника из приглашения.')
  await load({guest:a.id,mask:a.mask,nonce:a.nonce,source:a.station,org:a.gist,point:m[1],key:unhex13(m[2]),code},true,false,true)
 }catch(e){state.textContent=e.message}
}

const binding=JSON.stringify(ref13?['guest13',owner,target,ref13]:['wb6',owner,target])
function permitted(){return target===null||!!owner&&owner===account()}
let linked=null,watch=0
async function link(action,source){
 if(!permitted()||!target)throw Error('Войдите в профиль собственника')
 const a=JSON.parse(localStorage.getItem('edpvz-auth-v1'))
 const r=await fetch('https://duerixyhzapotoeclggz.supabase.co/rest/v1/rpc/'+(['restore','bind','migrate'].includes(action)?'ed_stock_owner_sync14':'ed_stock_link'),{
 method:'POST',credentials:'omit',redirect:'error',headers:{apikey:'sb_publishable_fKE2S2rAz7VMa54rgO4uvQ_vyzFPwmV',Authorization:'Bearer '+a.access_token,'Content-Type':'application/json'},
 body:JSON.stringify({dest:target,source,action}),signal:AbortSignal.timeout(15000)})
 if(!r.ok){
 const x=await r.json()
 throw Error(x.code==='23505'?'Этот склад уже подключён к другому пункту.':x.message==='already_bound'?'Сначала отключите прежний склад.':'Проверьте вход и права собственника.')
 }
 return r.json()
}
async function restore14(){
 const attempt=++watch
 connect.hidden=true;state.textContent='Открываем склад из аккаунта…'
 try{
  const info=await link('restore')
  if(attempt!==watch||!permitted())return
  let old
  try{old=localStorage.getItem(binding)}catch{}
  if(info.code)return pair(info.code,true,info)
  if(info.station&&old?.startsWith('WB6.')&&old.split('.')[2]===info.station)return pair(old,true)
  if(!info.station&&old?.startsWith('WB3.')){$('#forget').hidden=false;return load(parse(old),true)}
  connect.hidden=false
  state.textContent=''
  if(info.station){
   $('#connect h2').textContent='Завершите подключение к аккаунту'
   $('#connect small').textContent='Откройте склад в прежнем браузере или один раз вставьте код с ПК здесь. На остальных устройствах код больше не понадобится.'
   state.textContent='Ждём привязки к аккаунту…'
   setTimeout(()=>{if(watch===attempt&&permitted()&&!field.value&&document.activeElement!==field)restore14()},20000)
  }
 }catch(e){
  if(attempt!==watch)return
  state.textContent='Не удалось проверить подключение аккаунта. '
  state.append(btn('Повторить',restore14))
 }
}
async function pair(raw,restore=false,confirmed=null){
 const id=++watch
 const m=/^WB6\.([1-9]\d{0,11})\.([a-f0-9]{64})\.([a-f0-9]{64})\.([a-f0-9]{12})$/.exec(raw)
 try{
 if(!m||!target)throw Error('Откройте нужную карточку и вставьте весь код WB6.')
 const check=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw.slice(0,-13)))
 if(Array.from(new Uint8Array(check).slice(0,6),n=>n.toString(16).padStart(2,'0')).join('')!==m[4])throw Error('Код скопирован с ошибкой.')
 if(id!==watch)return
 state.textContent='Проверяем подключение…'
 const info=confirmed||await link(restore?'migrate':'bind',raw)
 if(id!==watch||!permitted())return
 if(info.station!==m[2]){localStorage.removeItem(binding);linked=null;clear();select();connect.hidden=false;throw Error('Подключение изменилось. Вставьте действующий код.')}
 linked=m[2];connect.hidden=true;$('#forget').hidden=false
 try{localStorage.removeItem(binding)}catch{}
 const box=document.querySelector('.download7')
 if(!info.gist){
 if(box)state.after(box)

 state.textContent='Пункт добавлен. Ждём данные с рабочего компьютера. Если данные не появились через несколько минут, установите «Склад 13» на рабочем ПК и нажмите «Проверить».'
 setTimeout(()=>{if(id===watch)restore14()},20000)
 return
 }
 if(box)connect.append(box)
 const item=parse(['WB3',m[1],info.gist,m[3]].join('.'))
 item.source=m[2]
 await load(item,true,false,true)
 }catch(e){if(id===watch){state.textContent=e.message;connect.hidden=false}}
}
function parse(s){
 const m=/^WB3\.([1-9][0-9]{0,11})\.([0-9a-f]{20,64})\.([0-9a-f]{64})$/.exec(s.trim())
 if(!m)throw Error('Нужен код WB3 из сборщика для ПК.')
 return {point:m[1],org:m[2],key:Uint8Array.from(m[3].match(/../g),x=>parseInt(x,16))}
}
async function decrypt(p,g){
 if(g.id!==p.org||g.public!==false)throw Error()
 const body=(await Promise.all([0,1,2,3].map(async i=>{
  const name='part'+i+'.txt',f=g.files[name]
  if(!f||f.size>750000)throw Error()
  let content=f.content
  if(f.truncated||typeof content!=='string'||(f.size!=null&&content.length!==f.size)){
   const url=new URL(f.raw_url)
   if(url.origin!=='https://gist.githubusercontent.com'||!url.pathname.includes('/'+p.org+'/raw/')||!url.pathname.endsWith('/'+name))throw Error()
   const res=await fetch(url.href,{redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(30000)})
   if(!res.ok)throw Error()
   content=await res.text()
  }
  if(!content||content.length>750000||(f.size!=null&&content.length!==f.size))throw Error()
  return content==='-'?'':content
 }))).join('')
 const raw=bytes(body)
 if(new TextDecoder().decode(raw.slice(0,4))==='EP13')return unpack13(p,raw,body)
 if(p.guest)throw Error()
 const key=await crypto.subtle.importKey('raw',p.key,'AES-GCM',false,['decrypt'])
 const plain=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:raw.slice(0,12),additionalData:new TextEncoder().encode('WB3.'+p.point)},key,raw.slice(12)))
 const line=plain.indexOf(10)
 if(line<9||line>12)throw Error()
 const ts=Number(new TextDecoder().decode(plain.slice(0,line)))*1000
 const reader=new Blob([plain.slice(line+1)]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
 let total=0,chunks=[]
 for(;;){const {value,done}=await reader.read();if(done)break;if((total+=value.length)>12000000){await reader.cancel();throw Error()}chunks.push(value)}
 const d=JSON.parse(await new Blob(chunks).text())
 if(d.id!==p.point||d.version!==2||!Array.isArray(d.rows)||!Number.isFinite(ts))throw Error()
 return {d,ts,body}
}
function select(){
 document.body?.classList.toggle('bound',!!point&&target!==null)
 if(target!==null)document.body?.classList.toggle('profile',!point)
 picker.replaceChildren(...list.map(p=>new Option('ПВЗ '+p.point,p.org)))
 if(point)picker.value=point.org
 picker.hidden=target!==null||!list.length
 $('#refresh').hidden=!point
 $('#forget').hidden=!point
 if(target!==null&&permitted())try{if(localStorage.getItem(binding))$('#forget').hidden=false}catch{}
}
function clear(){
 syncNote.textContent=""
 document.querySelector('#staff13')?.remove()
 resetRetry();const cachePathForClear=point&&cachePath(point);if(cachePathForClear&&window.caches)caches.open('ed-stock-encrypted-v1').then(c=>c.delete(cachePathForClear)).catch(()=>{})
 lookupState=undefined;shelfState=undefined
 const box=document.querySelector('.download7');if(box)connect.append(box)
 seq++;point=null;data={};rows=[];stock=[];uid=null;view.replaceChildren();$('nav').replaceChildren();$('h1').textContent='Склад WB'
 state.textContent=target===null?'Подключи пункт для просмотра данных с ПК.':''
}
let busy=false,retryTimer,pausedUntil=0,attempt=0
const retryBox=el('div','','stockRetry')
state.after(retryBox)
function resetRetry(){clearTimeout(retryTimer);retryBox.replaceChildren()}
function retry(p,adding,at){
 resetRetry()
 const b=btn('Повторить загрузку',run,'primary'),message=el('span')
 retryBox.append(message,b)
 function run(){
  if(!permitted()||busy||Date.now()<at)return
  resetRetry();load(p,adding,true)
 }
 function tick(){
  const wait=Math.ceil((at-Date.now())/1000)
  b.disabled=wait>0
  message.textContent=wait>0?'Повтор через '+Math.floor(wait/60)+' мин '+wait%60+' сек.':''
  if(wait<=0&&!document.hidden&&!busy&&(!point||$('#auto').checked)){run();return}
  retryTimer=setTimeout(tick,1000)
 }
 tick()
}
const cachePath=p=>location.origin+'/apps/wb-stock/local/'+encodeURIComponent(JSON.stringify([owner,target,p.point,p.org]))
async function saved(p){
 try{
  const c=await caches.open('ed-stock-encrypted-v1'),r=await c.match(cachePath(p))
  if(!r)return
  const {body,time}=await r.json()
  if(Date.now()-time>86400000){await c.delete(cachePath(p));return}
  const files={}
  for(let i=0;i<4;i++)files['part'+i+'.txt']={content:body.slice(i*750000,(i+1)*750000)||'-'}
  return {...await decrypt(p,{id:p.org,public:false,files}),time}
 }catch{}
}
async function remember(p,body){
 try{const c=await caches.open('ed-stock-encrypted-v1');await c.put(cachePath(p),new Response(JSON.stringify({body,time:Date.now()})))}catch{}
}

async function readStockFiles(p,signal){
 if(!p.source||!/^[a-f0-9]{20,64}$/.test(p.org))throw Error()
 const files={},windowId=Math.floor(Date.now()/120000)
 await Promise.all([0,1,2,3].map(async i=>{
  const name='part'+i+'.txt'
  const response=await fetch('https://gist.githubusercontent.com/edholod/'+p.org+'/raw/'+name+'?window='+windowId,{
   credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(16000)])
  })
  if(!response.ok)throw Error()
  const content=await response.text()
  if(content.length>750000||!(i>0&&content==='-'||/^[a-zA-Z0-9+/]+={0,2}$/.test(content)))throw Error()
  files[name]={content}
 }))
 return decrypt(p,{id:p.org,public:false,files})
}
async function load(p,adding=false,bg=false,verified=false){
 if(!permitted()){state.textContent='Войдите в Эд ПВЗ и заново откройте склад.';return}

 resetRetry()
 const n=++seq
 busy=true
 const ctrl=new AbortController(),timeout=setTimeout(()=>ctrl.abort(),25000)
 if(!bg)state.textContent='Загружаем данные склада…'
 let error='Сводка недоступна. Проверь подключение к GitHub.'
 try{
  if(p.source&&!verified){
   const info=p.guest?await access13('open',p.guest):await link('read',p.source)
   if(n!==seq)return
   if(info.station!==p.source||info.gist!==p.org){list=[];clear();busy=false;select();connect.hidden=false;localStorage.removeItem(binding);linked=null;state.textContent='Связь с пунктом отключена.';return}
  }
  let snapshot,notice='',next=0
  try{pausedUntil=Math.max(pausedUntil,Number(localStorage.getItem('ed-stock-next'))||0)}catch{}
  const old=await saved(p)
  if(n!==seq||!permitted())return
  if((adding||bg)&&old&&Date.now()-old.time<115000)snapshot=old
  else try{
   if(p.source){
    try{snapshot=await readStockFiles(p,ctrl.signal)}catch{}
    if(n!==seq||!permitted())return
   }
   if(!snapshot){
   if(pausedUntil>Date.now()){next=pausedUntil;throw Error()}
   const res=await fetch('https://api.github.com/gists/'+p.org,{cache:'no-store',credentials:'omit',redirect:'error',signal:ctrl.signal})
   if(!res.ok){
    if(res.status===404){error='Данные склада не найдены. Проверьте подключение.';throw Error('missing')}
    if(res.status===429||res.headers.get('x-ratelimit-remaining')==='0'||res.headers.has('retry-after')||(res.status===403&&/rate limit/i.test(await res.text()))){
     const wait=Number(res.headers.get('retry-after'))*1000||0
     const reset=res.headers.get('x-ratelimit-remaining')==='0'?Number(res.headers.get('x-ratelimit-reset'))*1000:0
     next=pausedUntil=Math.max(Date.now()+Math.max(wait,Math.min(900000,60000*2**attempt++)),(reset||0)+2000)
     try{localStorage.setItem('ed-stock-next',String(next))}catch{}
    }
    throw Error()
   }
   snapshot=await decrypt(p,await res.json())
   }
   if(old&&old.ts>snapshot.ts)throw Error()
   if(n!==seq||!permitted())return
   attempt=0
   await remember(p,snapshot.body)
  }catch(err){
   if(err.message==='missing')throw err
   notice=next?'GitHub временно ограничил доступ.':'Не удалось обновить склад.'
   next=next||Date.now()+60000
   snapshot=old
  }
  if(n!==seq||!permitted())return
  if(next)retry(p,adding&&!snapshot,next)
  if(!snapshot){error=p.guest?'Проверьте код и дождитесь отправки со «Склада 13» на ПК.':notice;throw Error()}
  const {d,ts}=snapshot
  if(n!==seq)return
  if(!permitted()){location.reload();return}
  if(adding){
   list=list.filter(x=>x.org!==p.org&&x.point!==p.point)
   list.push(p);connect.hidden=true;field.value=''
  }
  const changed=point!==p||data.timestamp!==ts
  if(p.guest)try{localStorage.setItem(binding,p.code)}catch{}
  point=p;uid=p.guest?owner+'-'+p.guest:owner||p.org;select();if(adding||!document.querySelector('#staff13')&&!p.guest&&linked)staff13();if(!bg)progress13(p)
  state.textContent=(target===null?'Источник '+p.point:'Склад подключён')+' · последняя отправка '+new Date(ts).toLocaleString('ru-RU')+' · проверено '+new Date().toLocaleTimeString('ru-RU')
  if(snapshot.time)state.textContent=notice+' Сохранённая копия · данные на '+new Date(ts).toLocaleString('ru-RU')
  if(adding&&target!==null&&!p.source){
   try{localStorage.setItem(binding,['WB3',p.point,p.org,Array.from(p.key,x=>x.toString(16).padStart(2,'0')).join('')].join('.'))}
   catch{state.textContent+=' · Запомнить код не удалось'}
  }
  if(changed||!bg){
   data=d;data.timestamp=ts;rows=d.rows;stock=rows.filter(r=>r[0]==='На пункте')
   if(!bg||tab!==4){
    const active=document.activeElement,focused=active?.closest('.findCell,.traceBar'),pos=focused&&[active.selectionStart,active.selectionEnd]
    const scroll=window.scrollY
    if(bg&&tab===0&&view.querySelector('dialog[open]'))view.querySelector('dialog[open]').onclose=()=>{if(tab===0&&point)paint()}
    else {paint();if(focused){const field=view.querySelector('.findCell input,.traceBar input');field?.focus({preventScroll:true});field?.setSelectionRange(...pos)}if(bg)window.scrollTo(0,scroll)}
   }
  }
 }catch(e){
  if(n!==seq)return
  if(p.guest){clear();list=[];busy=false;connect.hidden=false;resetRetry()}
  state.textContent=error+(point?' Показаны данные за прошлое обновление.':'')

  select()
 }finally{clearTimeout(timeout);if(n===seq)busy=false}
}
$('#open').onclick=()=>{
 const s=field.value.trim();field.value=''
 if(ref13)return employee13(s.split(/\s+/).pop())
 if(s.startsWith('WB6.'))return pair(s)
 try{const p=parse(s);load(p,true)}catch(e){state.textContent=e.message}
}
field.onkeydown=e=>{if(e.key==='Enter')$('#open').click()}
$('#add').onclick=()=>{connect.hidden=false;field.focus()}
$('#forget').onclick=async()=>{
 if(linked){
  if(!confirm('Отключить пункт на всех устройствах и отозвать доступ всех сотрудников?'))return
  try{await link('remove',linked)}catch(e){state.textContent=e.message;return}
  linked=null
 }
 watch++

 if(target!==null)try{localStorage.removeItem(binding)}catch{}
 if(!point){clear();select();busy=false;connect.hidden=false;return}
 list=list.filter(p=>p!==point);clear();busy=false;select();connect.hidden=true
 if(list.length)load(list[0]);else connect.hidden=false
}
picker.onchange=()=>{
 const p=list.find(x=>x.org===picker.value)
 if(p)load(p)
}
$('#refresh').onclick=()=>{if(point)load(point)}
setInterval(()=>{if(point&&!busy&&!retryBox.childElementCount&&!document.hidden&&$('#auto').checked)load(point,false,true)},120000)
function paint(){
 if(!can13(tab))tab=tabs.findIndex((_,i)=>can13(i))
 $('h1').textContent=tabs[tab]
 $('nav').replaceChildren(...tabs.map((t,i)=>btn(t,()=>{tab=i;paint();if(i===3)view.querySelector('.traceBar input')?.select()},i===tab?'on':'')).filter((_,i)=>can13(i)))
 view.replaceChildren()
 if(tab===7){view.append(el('h2','Фото и видео прямо на ПК'),el('p','Нажми «С телефона» в программе на ПК. Подключи телефон к той же доверенной сети и отсканируй QR камерой. Локальная передача по HTTP, без облака. До 500 МБ на файл.'),el('code','%LOCALAPPDATA%\\EdPVZ\\WB\\Media'));return}
 if(!point||!data.id)return
 if(tab===0)warehouse()
 if(tab===1||tab===2)goods()
 if(tab===3)trace()
 if(tab===4)inventory()
 if(tab===5||tab===6)ops()
}
function metrics(obj){let g=block('metrics');for(let [k,v] of Object.entries(obj)){let a=el('article');a.append(el('small',k),el('strong',v));g.append(a)}}
const tel=r=>r[5]?'••• '+r[5].slice(0,2)+' '+r[5].slice(2):''
const age=r=>/^\d{4}-/.test(r[4])?Math.floor((Date.now()-Date.parse(r[4].replace(' ','T')))/86400000):null
const codes=r=>r[1].split(' / ').filter(Boolean)
function plainStage(label){
 const stage=label.split(' · ')[0]
 return new Map([['В пути','Товар едет в пункт выдачи'],['На пункте','Товар в пункте выдачи'],['Выдачи','Товар выдан покупателю'],['Приёмка','Товар приняли в пункте'],['Выдача','Товар выдали покупателю'],['Возврат','Оформили возврат'],['Возвраты','Товар в возвратах'],['История','Прошлая запись о товаре'],['Примерка','Товар на примерке'],['Поиск','Товар ищут'],['Брак','Отмечен брак'],['Излишки','Товар отмечен как лишний']]).get(stage)||'Сведения о товаре обновились'
}
function statusNote(r){
 return new Map([['GOODS_DECLINED','Отказ от товара'],['GOODS_NEED_TO_REACCEPT','Нужна повторная приёмка'],['GOODS_READY','Готов к выдаче']]).get(r[3])||''
}
function payment(r){
 if(!r[9])return ''
 return new Map([['CARD','Картой'],['CASH','Наличными'],['SBP','Через СБП'],['BALANCE','С баланса']]).get(r[9])||'Уточните в приложении WB'
}
function labeledCodes(entries,interactive=true){
 const box=el('span','','idList'),all=new Map()
 for(const r of entries)codes(r).forEach((value,i)=>all.set(value,(all.get(value)||0)|(r[13]?.[i]||0)))
 let n=0
 for(const [value,mask] of all){
  n++
  const tags=[]
  if(mask&1)tags.push('ШК WB')
  if(mask&8)tags.push('Стикер-код')
  if(mask&16)tags.push('Баркод товара')
  if(!tags.length)tags.push(mask&2?'Код со сканера':mask&4?'Расшифрованный код':'Код №'+n+' · тип неизвестен')
  const label=tags.join(' / '),num=el('span',value,'idValue')
  const field=interactive?btn('',async()=>{
   try{await navigator.clipboard.writeText(value);num.textContent='Скопировано';setTimeout(()=>num.textContent=value,1200)}
   catch{const range=document.createRange();range.selectNodeContents(num);const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range)}
  },'idField'):el('span','','idField')
  if(interactive){field.title='Скопировать · '+label;field.setAttribute('aria-label',field.title+' '+value)}
  field.append(el('span',label,'idLabel'),num);box.append(field)
 }
 if(!all.size)box.append(el('small','Коды не указаны'))
 return box
}

function item(r){let a=el('article');a.append(el('small',r[0]+(r[2]?' · Ячейка '+r[2]:'')),el('h3',r[6]||'Товар без названия'),labeledCodes([r]),el('p',[tel(r),statusNote(r),r[4],r[8]&&'Коробка '+r[8],payment(r)].filter(Boolean).join(' · ')));if(r[7]!=null)a.append(el('b',r[7]+' ₽'));if(codes(r).length)a.append(btn("Движение товара →",()=>jumpTrace(r),"traceLink"));return a}
function pages(target,arr,render){
 let i=0
 function draw(){target.replaceChildren();let g=block('cards',target);for(let r of arr.slice(i,i+60))g.append(render(r))
 let nav=block('tools',target);nav.append(el('small','Найдено '+arr.length+(arr.length?' · '+(i+1)+'–'+Math.min(i+60,arr.length):'')))
 if(i)nav.append(btn('Назад',()=>{i-=60;draw();target.scrollIntoView()}))
 if(i+60<arr.length)nav.append(btn('Далее',()=>{i+=60;draw();target.scrollIntoView()}))}
 draw()
}
function storageEstimate(r){
 const day=String(r[4]||'').slice(0,10)
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return ''
 const d=new Date(day+'T00:00:00Z')
 if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==day)return ''
 d.setUTCDate(d.getUTCDate()+11)
 return d.toISOString().slice(0,10)
}
let shelfState
function warehouse(){
 
 if(!shelfState||shelfState.id!==point.org)shelfState={id:point.org,query:'',mode:0,order:0,grid:false,limit:60}
 const st=shelfState, byNumber=new Map(), ru=new Intl.Collator('ru',{numeric:true})
 const money=n=>n.toLocaleString('ru-RU',{maximumFractionDigits:2})+' ₽'
 const num=(n,a,b,c)=>n+' '+(n%100>=11&&n%100<=14?c:n%10===1?a:n%10>=2&&n%10<=4?b:c)
 const count=n=>num(n,'товар','товара','товаров')
 function group(number){
  const key=String(number??'').trim()
  if(!byNumber.has(key))byNumber.set(key,{key,here:[],next:[]})
  return byNumber.get(key)
 }
 for(const c of data.cells||[])if(String(c??'').trim())group(c)
 for(const r of stock)group(r[2]).here.push(r)
 const transit=rows.filter(r=>r[0]==='В пути')
 for(const r of transit)if(String(r[2]??'').trim())group(r[2]).next.push(r)
 const cells=Array.from(byNumber.values())
 const clean=s=>String(s??'').toLocaleLowerCase('ru').replace(/ё/g,'е').trim()
 for(const c of cells){
  const all=c.here.concat(c.next)
  c.phones=[...new Set(all.map(r=>String(r[5]||'')).filter(s=>/^\d{4}$/.test(s)))]
  c.days=c.here.reduce((n,r)=>Number.isFinite(age(r))?Math.max(n,age(r),0):n,-1)
  c.total=c.here.length&&c.here.every(r=>Number.isFinite(r[7]))?c.here.reduce((n,r)=>n+r[7],0):null
  c.text=clean([c.key,...c.phones,...all.flatMap(r=>[r[1],r[6]])].join(' '))
 }
 const occupied=cells.filter(c=>c.key&&c.here.length).length
 const empty=cells.filter(c=>c.key&&!c.here.length).length
 const shelf=block('shelf')
 const metricsBox=block('shelfStats',shelf)
 const icons=[
 'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
 'M2 5h13v12H8M4 17H2V5M15 9h4l3 5v3h-2M15 17h1 M8 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M20 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v5l3 2',
 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6','M9 6l6 6-6 6',
 'M3 5h2M9 5h12M3 12h2M9 12h12M3 19h2M9 19h12','M6 6l12 12M6 18L18 6']
 function icon(i){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),p=document.createElementNS(svg.namespaceURI,'path')
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');p.setAttribute('d',icons[i]);svg.append(p);return svg
 }
 const today=()=>new Date().toLocaleDateString('sv-SE')
 const manualKey=r=>'stock-end:'+uid+':'+point.point+':'+r[10]+':'+r[4]
 const dates=new Map(),manual=new Map()
 function updateDay(r){
  const day=manual.get(r)||r[14]||storageEstimate(r)
  if(day)dates.set(r,day);else dates.delete(r)
 }
 for(const r of stock){
  if(r[10])try{
   const saved=localStorage.getItem(manualKey(r))
   if(saved&&(!r[14]||saved>r[14]))manual.set(r,saved)
  }catch{}
  updateDay(r)
 }
 const due=r=>dates.get(r)===todayKey
 let todayKey=today();st.day=todayKey
 const statModes=[5,1,-1,3]
 const buttons=['Товаров на складе','Занято ячеек','Товаров в пути','Последний день хранения'].map((label,i)=>{
  const stat=btn('',()=>{
   if(i===2){tab=1;paint();window.scrollTo(0,0);return}
   st.mode=st.mode===statModes[i]?0:statModes[i];st.limit=60;q.value=st.query='';draw()
  },'stat'),symbol=el('span');symbol.append(icon(i))
  stat.append(symbol,el('small',label),el('strong',[stock.length,occupied,transit.length,0][i].toLocaleString('ru-RU')))
  if(i!==2||can13(1))metricsBox.append(stat);return stat
 })
 function editDate(r,row){
  const line=block('deadline',row)
  const info=el('b');line.append(info)
  function show(){
   const day=dates.get(r)
   info.textContent=day?'Хранить по '+day.split('-').reverse().join('.')+' включительно · '+(manual.has(r)?'указано вручную':r[14]?'по данным WB':'расчёт на 12 дней'):'Дата приёмки неизвестна'
  }
  show()
  if(!r[10])return
  const details=el('details'),field=input('Последний день хранения','date')
  field.value=manual.get(r)||''
  if(r[14])field.min=r[14]
  details.append(el('summary','Указать продление'),field,el('small','Дата синхронизируется с вашим аккаунтом. Очистите поле, чтобы вернуть исходный срок.'))
  line.append(details)
  field.onchange=()=>{
   if(!field.validity.valid){field.reportValidity();return}
   try{
    if(field.value){localStorage.setItem(manualKey(r),field.value);manual.set(r,field.value)}
    else{localStorage.removeItem(manualKey(r));manual.delete(r)};dirty13()
    updateDay(r);show();draw()
   }catch{field.value=manual.get(r)||'';alert('Не удалось сохранить дату в браузере')}
  }
 }
 const controls=block('shelfHead',shelf),line=block('shelfLine',controls),search=el('label','','findCell')
 const q=input('Ячейка, ШК, товар или телефон')
 q.value=st.query;q.autocomplete='off';search.append(icon(4),q)
 const order=el('select');order.setAttribute('aria-label','Сортировка ячеек')
 ;['По номеру ↑','По номеру ↓','Сначала старые','Больше товаров','По сумме ↓'].forEach((v,i)=>order.append(new Option(v,i)))
 order.value=st.order
 const switcher=block('layoutSwitch',line)
 const layouts=['Список','Карточки'].map((name,i)=>{
  const b=btn('',()=>{st.grid=!!i;draw()});b.append(icon(i?1:6));b.title=name;b.setAttribute('aria-label',name);switcher.append(b);return b
 })
 line.prepend(search,order)
 const filters=block('shelfFilters',controls)
 const modes=[['Все',()=>true],['Занятые',c=>c.key&&c.here.length],['Пустые',c=>c.key&&!c.here.length],['Последний день хранения',c=>c.here.some(due)],['Есть в пути',c=>c.next.length],['Все товары',()=>true]]
 if(byNumber.has(''))modes.push(['Без ячейки',c=>!c.key])
 const chips=modes.map(([name,test],i)=>{
  const b=btn(name,()=>{st.mode=i;st.limit=60;draw()})
  const n=i===5?stock.length:i===2?empty:cells.filter(test).length
  b.append(el('span',n));filters.append(b);return b
 })
 if(!chips[st.mode])st.mode=0
 const out=block('shelfOut',shelf)
 const dialog=el('dialog','','cellDialog');shelf.append(dialog)
 dialog.onclick=e=>{if(e.target===dialog)dialog.close()}
 const days=c=>c.days<0?'—':c.days===0?'Сегодня':num(c.days,'день','дня','дней')
 const phone=s=>'••• '+s.slice(0,2)+' '+s.slice(2)
 function openCell(c){
  dialog.replaceChildren()
  const wrap=block('cellWrap',dialog),head=block('cellTitle',wrap),title=c.key?'Ячейка '+c.key:'Без ячейки'
  dialog.setAttribute('aria-label',title)
  const close=btn('',()=>dialog.close());close.append(icon(7));close.setAttribute('aria-label','Закрыть')
  head.append(el('h2',title),close)
  const summary=block('cellInfo',wrap)
  summary.append(el('span',c.here.length?count(c.here.length):'Пустая'))
  if(c.total!=null)summary.append(el('b',money(c.total)))
  if(c.phones.length)summary.append(el('span',c.phones.map(phone).join(' · ')))
  if(!data.codeVersion)wrap.append(el('small','Для подписей к кодам откройте «Поиск по ШК» и скачайте «Склад 13».'))
  for(const [label,arr] of [['На складе',c.here],['В пути',c.next]]){
   if(!arr.length)continue
   wrap.append(el('h3',label+' · '+arr.length))
   for(const r of arr){
    const row=block('cellItem',wrap),heading=block('itemHeading',row)
    heading.append(el('span',r[6]||'Товар без названия'))
    if(Number.isFinite(r[7]))heading.append(el('b',money(r[7])))
    row.append(el('small',[tel(r),r[4],r[8]&&'Коробка '+r[8]].filter(Boolean).join(' · ')))
    if(label==='На складе')editDate(r,row)
    row.append(labeledCodes([r]))
    if(codes(r).length)row.append(btn("Движение товара →",()=>{dialog.close();jumpTrace(r)},"traceLink"))
   }
  }
  dialog.showModal();dialog.scrollTop=0
 }
 function card(c){
  const b=btn('',()=>openCell(c),'shelfCell'+(!c.here.length?' vacant':''))
  const id=el('span',c.key||'Без ячейки','shelfNum')
  const phones=el('span',c.phones.length?phone(c.phones[0]):'—','phoneTail')
  if(c.phones.length>1)phones.append(el('small',' +'+(c.phones.length-1)))
  const n=el('span',c.here.length?count(c.here.length):'Пустая','qty')
  const price=el('span',c.total!=null?money(c.total):'—','sum')
  const time=el('span',c.here.some(due)?'Сегодня':days(c),c.here.some(due)?'duration old':'duration')
  const next=el('span',c.next.length?'+'+c.next.length+' в пути':'—','incoming'+(c.next.length?' marked':''))
  b.append(id,phones,n,price,time,next,icon(5));return b
 }
 function draw(){
  todayKey=today();st.day=todayKey
  const last=stock.filter(due),missing=stock.length-dates.size
  const total=missing&&!last.length?'—':last.length.toLocaleString('ru-RU')
  buttons[3].querySelector('strong').textContent=chips[3].querySelector('span').textContent=total
  buttons.forEach((b,i)=>{if(i!==2)b.setAttribute('aria-pressed',String(st.mode===statModes[i]))})
  chips.forEach((b,i)=>b.setAttribute('aria-pressed',String(st.mode===i)))
  layouts.forEach((b,i)=>b.setAttribute('aria-pressed',String(st.grid===!!i)))
  const s=clean(q.value),digits=s.replace(/[\s-]/g,'')
  const hitPhone=p=>/^\d{4}$/.test(digits)&&p===digits
  out.replaceChildren()
  order.hidden=switcher.hidden=st.mode===5||st.mode===3
  if(st.mode===3){
   const note=block('endNote',out)
   note.append(el('b','Сегодня, '+todayKey.split('-').reverse().join('.')+' · Последний день хранения — '+(last.length||!missing?count(last.length):'нет данных')))
   const estimated=last.filter(r=>!r[14]&&!manual.has(r)).length
   if(estimated)note.append(el('p','По сроку 12 дней рассчитано '+estimated+' из '+last.length+'. Перед возвратом проверьте продление в WB.'))
   if(missing)note.append(el('p','Без даты хранения — '+missing+'. Откройте ячейку и укажите последний день хранения под нужным товаром.'),btn('К ячейкам',()=>{st.mode=0;q.value=st.query='';draw()}))
   const found=last.filter(r=>!s||clean([r[2],r[1],r[6],r[5]].join(' ')).includes(s)||hitPhone(r[5]))
   if(found.length)pages(block('',out),found,r=>{
    const a=item(r);a.prepend(el('small',manual.has(r)?'Дата указана вручную':r[14]?'Срок по данным WB':'Расчётный срок · 12-й день'));return a
   })
   else if(s)note.append(el('p','По вашему запросу ничего не найдено.'))
   return
  }
  if(st.mode===5)return pages(out,stock.filter(r=>!s||clean([r[2],r[1],r[6],r[5]].join(' ')).includes(s)||hitPhone(r[5])),item)
  const list=cells.filter(c=>modes[st.mode][1](c)&&(!s||c.text.includes(s)||c.phones.some(hitPhone)))
  list.sort((a,b)=>{
   if(!a.key||!b.key)return Number(!a.key)-Number(!b.key)
   const byId=ru.compare(a.key,b.key)
   return Number(clean(b.key)===s)-Number(clean(a.key)===s)||[byId,-byId,b.days-a.days,b.here.length-a.here.length,(b.total??-1)-(a.total??-1)][st.order]||byId
  })
  if(!list.length){
   const msg=block('shelfEmpty',out);msg.append(el('h3','Ячейки не найдены'),btn('Сбросить фильтры',()=>{q.value=st.query='';st.mode=0;draw();q.focus()}));return
  }
  const grid=block(st.grid?'cellGrid':'cellList',out)
  if(!st.grid){
   const row=block('columnNames',grid)
   for(const name of ['Ячейка','Телефон','Товары','Сумма','Хранение','В пути',''])row.append(el('span',name))
  }
  grid.append(...list.slice(0,st.limit).map(card))
  const foot=block('shelfFoot',out);foot.append(el('small','Показано '+Math.min(st.limit,list.length)+' из '+list.length))
  if(st.limit<list.length)foot.append(btn('Показать ещё '+Math.min(60,list.length-st.limit),()=>{st.limit+=60;draw()}))
 }
 q.oninput=()=>{st.query=q.value;st.limit=60;draw()}
 order.onchange=()=>{st.order=Number(order.value);draw()}
 q.onkeydown=e=>{if(e.key==='Enter'&&q.value.trim()){
  e.preventDefault()
  const exact=byNumber.get(q.value.trim())
  if(exact&&st.mode!==3&&st.mode!==5&&modes[st.mode][1](exact))openCell(exact)
  else if(out.querySelector('.shelfCell:only-of-type'))out.querySelector('.shelfCell').click()
 }}
 draw()
}
let lookupState
function jumpTrace(r){
 const code=codes(r)[0]
 if(!code)return
 lookupState={point,value:code,selected:r[10]||r}
 tab=3;paint();window.scrollTo(0,0)
}
function trace(){
 if(lookupState?.point!==point)lookupState={point,value:''}
 const st=lookupState,root=block('trace'),bar=block('traceBar',root),q=input('Сканируйте ШК или введите стикер')
 const clean=s=>String(s).replace(/\s/g,'').toLowerCase()
 q.value=st.value;q.autocomplete='off';q.spellcheck=false
 bar.append(q,btn('Найти',run,'primary'))
 const hint=el('small','Поиск по ШК и стикеру во всех разделах пункта. Можно ввести часть кода.')
 root.append(hint)
 const out=block('traceOut',root)
 out.setAttribute('aria-live','polite')
 const groups=new Map()
 for(const r of rows.concat(data.archive||[])){
  const key=r[10]||r
  if(!groups.has(key))groups.set(key,{key,entries:[],ids:new Set()})
  const g=groups.get(key);g.entries.push(r)
  codes(r).forEach(id=>g.ids.add(id))
 }
 const list=[...groups.values()].map(g=>({...g,keys:[...g.ids].map(clean)}))
 const pretty=t=>String(t).replace(/^(\d{4})-(\d{2})-(\d{2})[ T]/,'$3.$2.$1 · ')
 const title=g=>g.entries.find(r=>r[6])?.[6]||'Товар без названия'
 const info=r=>[r[0],r[2]&&'Яч. '+r[2],tel(r),pretty(r[4]||'')].filter(Boolean).join('  ·  ')
 let timer
 function run(){clearTimeout(timer);draw();q.select()}
 function draw(){
  st.value=q.value;out.replaceChildren()
  const s=clean(q.value)
  if(!s){out.append(el('h3','Отсканируйте этикетку товара'),el('p','Здесь появятся данные товара, ячейка и история движения по пункту.'));return}
  const exact=list.filter(g=>g.keys.includes(s))
  const hits=exact.length?exact:list.filter(g=>g.keys.some(k=>k.includes(s)))
  if(!hits.length){out.append(el('h3','ШК не найден'),el('p','В этом пункте товар с таким кодом не найден. Проверьте стикер и дату обновления склада.'));return}
  const choose=()=>{
   st.selected=null;out.replaceChildren()
   out.append(el('h3',(exact.length?'Совпадения по коду':'Похожие коды')+' · '+hits.length))
   pages(out,hits,g=>{
    const b=btn('',()=>{st.selected=g.key;detail(g);out.scrollIntoView({block:'start'})},'traceMatch')
    b.append(el('b',title(g)),labeledCodes(g.entries,false),el('small',g.entries.map(info).join(' • ')))
    b.append(el('strong','Открыть товар и историю →'))
    return b
   })
  }
  function detail(g){
   out.replaceChildren()
   if(hits.length>1)out.append(btn('‹ Все совпадения · '+hits.length,choose))
   if(!exact.length)out.append(el('small','Совпадение по части кода'))
   const panel=block('tracePanel',out)
   panel.append(el('small','КАРТОЧКА ТОВАРА'),el('h2',title(g)))
   const ids=labeledCodes(g.entries);panel.append(ids)
   const latest=g.entries.flatMap(r=>r[11]||[]).sort((a,b)=>b[0].localeCompare(a[0]))[0]
   if(latest)panel.append(el('p',plainStage(latest[1])+' · '+pretty(latest[0]),'lastTrace'))
   const facts=block('traceFacts',panel)
   function fact(label,fn){
    const v=[...new Set(g.entries.map(fn).filter(Boolean))]
    if(v.length){const a=block('traceFact',facts);a.append(el('small',label),el('b',v.join(' / ')))}
   }
   fact('Статус товара',r=>r[0]==='История'&&g.entries.length>1?'':plainStage(r[0]));fact('Ячейка',r=>r[2]);fact('Телефон клиента',tel)
   fact('Цена',r=>Number.isFinite(r[7])?r[7].toLocaleString('ru-RU')+' ₽':'')
   fact('Артикул WB',r=>r[12]);fact('Способ оплаты',payment);fact('Коробка',r=>r[8])
   fact('На складе',r=>r[0]==='На пункте'&&age(r)>=0&&age(r)!=null?age(r)+' дн.':'')
   const timeline=block('tracePanel traceHistory',out)
   const show=btn('Перейти к истории ↓',()=>timeline.scrollIntoView({block:'start'}),'primary traceShow')
   panel.insertBefore(show,ids)
   panel.onclick=e=>{if(!e.target.closest('button'))timeline.scrollIntoView({block:'start'})}
   timeline.append(el('h3','Движение товара'),el('small','Сверху — самые свежие события. Время указано по часам пункта выдачи.'))
   let events=new Map()
   for(const r of g.entries){
    const context=[statusNote(r),r[2]&&'Ячейка '+r[2],r[8]&&'Коробка '+r[8],r[6]!==title(g)&&r[6]].filter(Boolean).join(' · ')
    const add=(date,label,description='')=>events.set(JSON.stringify([date,label,description]),{date,label,description})
    if(r[11]?.length){
     for(const [date,label] of r[11])add(date,label,label.endsWith('обновление')&&label.startsWith(r[0])?context:'')
     if(!r[11].some(x=>x[1]===r[0]+' · обновление'))add('',r[0],context)
    }else if(r[0]==='На пункте'&&r[4]){add(r[4],'Приёмка');add('',r[0],context)}
    else add(r[4]||'',r[0],context)
   }
   const dated=[...events.values()].filter(e=>e.date).length
   show.textContent=dated?'История движения · '+dated+' ↓':'Посмотреть подробности ↓'
   if(!dated)timeline.append(el('p','Дата и время неизвестны.'))
   if(dated===1)timeline.append(el('p','Пока известна дата только одного события.'))
   let undated=false
   for(const e of [...events.values()].sort((a,b)=>b.date.localeCompare(a.date))){
    if(!e.date&&!undated){timeline.append(el('h4','Без даты'));undated=true}
    const line=block('traceEvent',timeline)
    if(e.date)line.append(el('small',pretty(e.date)))
    line.append(el('b',plainStage(e.label)))
    if(e.description)line.append(el('span',e.description))
   }
   if(data.traceVersion!==1)timeline.append(el('small','Дата может показывать, когда WB обновил сведения о товаре.'))
  }
  const picked=hits.find(g=>g.key===st.selected)
  if(picked||hits.length===1)detail(picked||hits[0]);else choose()
 }
 q.oninput=()=>{st.selected=null;st.value=q.value;clearTimeout(timer);timer=setTimeout(draw,120)}
 q.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();run()}}
 draw()
 if(data.codeVersion!==1||data.traceVersion===0){
  const help=block('tracePanel',root)
  help.append(el('b',data.traceVersion===0?'Из-за большого количества товаров видна только часть истории.':'Чтобы увидеть подписи к кодам, установите «Склад 13» на компьютере пункта.'))
  if(data.traceVersion!==0){const note=el('small'),b=btn('Скачать «Склад 13»',()=>downloadStock(b,note),'traceDownload');help.append(b,note)}
 }
}

function goods(){
 let arr=rows.filter(r=>tab===3||r[0]===(tab===1?'В пути':'Возвраты'))
 const q=input(tab===3?'Сканируй ШК или введи стикер':'ШК, товар, размер, коробка'),bar=block(),out=block('')
 bar.append(q)
 function draw(){
 const s=q.value.trim().toLowerCase()
 if(tab===3&&!s){out.textContent='Поиск по всем разделам последней сводки';return}
 let hit=arr.filter(r=>(tab===3?r[1]:r.slice(0,10).join(' ')).toLowerCase().includes(s))
 if(tab===3&&hit.some(r=>codes(r).includes(s)))hit=hit.filter(r=>codes(r).includes(s))
 pages(out,hit,item)}
 q.oninput=draw;q.onkeydown=e=>{if(e.key==='Enter'){draw();q.select()}};draw();q.focus()
}
function inventory(){
 const key=JSON.stringify(['ed-stock-v2',uid,point.org,point.point])
 let session=JSON.parse(localStorage.getItem(key)||'null')
 function save(){try{localStorage.setItem(key,JSON.stringify(session));dirty13()}catch{alert('Не хватает места для сохранения. Скачай отчёт перед закрытием.')}}
 if(!session){
  const lo=input('С ячейки','number'),hi=input('По ячейку','number')
  view.append(el('p','Зафиксируем товары на момент старта. Перед сменой устройства дождитесь подтверждения синхронизации. Оставь границы пустыми для проверки всего склада.'))
  block().append(lo,hi,btn('Начать проверку',()=>{
   let expected=stock.filter(r=>(!lo.value&&!hi.value)||(r[2]&&(!lo.value||+r[2]>=+lo.value)&&(!hi.value||+r[2]<=+hi.value))).map(r=>[codes(r),r[2]])
   if(!expected.length)return alert('В диапазоне нет товаров')
   session={expected,log:[],cell:'',date:new Date().toLocaleString('ru-RU')};save();paint()
  },'primary'));return
 }
 const cell=input('Фактическая ячейка','text'),scan=input('ШК и Enter','text')
 cell.value=session.cell
 view.append(el('p','Начало · '+session.date+' · Вводи фактическую ячейку перед сканированием товаров на полке.'))
 let line=block(),msg=el('b'),out=block('')
 const used=new Set(session.log.filter(x=>x[2]>=0).map(x=>x[2]))
 function add(){
  const s=scan.value.trim(),c=cell.value.trim();if(!c||!s){msg.textContent='Укажи ячейку и ШК';return}
  let idx=session.expected.findIndex(([a,k],i)=>!used.has(i)&&k===c&&a.includes(s))
  if(idx<0)idx=session.expected.findIndex(([a],i)=>!used.has(i)&&a.includes(s))
  if(idx<0&&session.log.some(([code,,i])=>code===s||(i>=0&&session.expected[i][0].includes(s)))){msg.textContent='Уже отсканирован';scan.select();return}
  let expected=session.expected[idx]?.[1]||''
  let result=idx<0?'Лишний в диапазоне':!expected?'Нет ячейки в WB':expected===c?'На месте':'Другая ячейка'
  if(idx>=0)used.add(idx)
  session.log.push([s,c,idx,expected,result]);session.cell=c;save();msg.textContent=result+(expected&&expected!==c?' · нужна '+expected:'');scan.value='';scan.focus();draw()
 }
 if(!session.done){
 line.append(cell,scan,btn('Учесть',add,'primary'),btn('Отменить скан',()=>{session.log.pop();save();paint()}),btn('Завершить',()=>{if(confirm('Завершить проверку?')){session.done=true;save();paint()}}),msg)
 scan.onkeydown=e=>{if(e.key==='Enter')add()};cell.onkeydown=e=>{if(e.key==='Enter')scan.focus()};(cell.value?scan:cell).focus()
 }else line.append(btn('Новая проверка',()=>{if(confirm('Заменить текущий отчёт? Сначала сохрани его.')){localStorage.removeItem(key);dirty13();paint()}}))
 function draw(){
  let report=session.log.map(([code,at,i,to,result])=>({code,at,to,result})).reverse()
  session.expected.forEach(([a,to],i)=>{if(!used.has(i))report.push({code:a.join(' / '),at:'',to,result:!a.length?'Нет ШК':session.done?'Не найден':'Не проверен'})})
  out.replaceChildren(el('h2','Проверено '+used.size+' из '+session.expected.length))
  const bar=block('tools',out),grid=block('',out)
  bar.append(btn('Скачать отчёт',()=>{const a=el('a');a.href=URL.createObjectURL(new Blob([JSON.stringify({point:target??point.point,start:session.date,report},null,2)],{type:'application/json'}));a.download='inventory-'+point.point+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}))
  const show=x=>pages(grid,x,r=>{let a=el('article');a.append(el('b',r.result),el('p',r.code),el('small','По базе '+(r.to||'—')+' · Факт '+(r.at||'—')));return a})
  bar.append(btn('Все',()=>show(report)))
  for(const name of new Set(report.map(x=>x.result))){let g=report.filter(r=>r.result===name);bar.append(btn(name+' '+g.length,()=>show(g)))}
  show(report)
 }
 draw()
}
function ops(){
 if(!data.days?.length){view.append(el('p','Нет операций с подтверждённым временем в локальной истории.'));return}
 let bar=block(),out=block(''),period='day',limit=30
 const draw=()=>{
  bar.replaceChildren()
  for(let [k,label] of [['day','Дни'],['week','Недели'],['month','Месяцы']])bar.append(btn(label,()=>{period=k;draw()},period===k?'on':''))
  for(let n of [7,30,90,0])bar.append(btn(n?n+' дн.':'Всё время',()=>{limit=n;draw()},limit===n?'on':''))
  out.replaceChildren()
  const dates=new Map(),types=['Приёмка','Выдача','Возврат'],totals=[0,0,0]
  let sum=0,priced=0
  let cutoff=new Date();cutoff.setHours(0,0,0,0);cutoff.setDate(cutoff.getDate()-limit+1)
  for(const [date,type,n,money,known] of data.days){
   const dt=new Date(date+'T00:00:00')
   if(limit&&dt<cutoff)continue
   let k=date
   if(period==='month')k=date.slice(0,7)
   if(period==='week'){let d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);k='с '+d.toISOString().slice(0,10)}
   if(!dates.has(k))dates.set(k,[0,0,0])
   let i=types.indexOf(type);dates.get(k)[i]+=n;totals[i]+=n
   if(i===1){sum+=money||0;priced+=known}
  }
  const metricsBox=block('metrics',out)
  const metric=(name,value)=>{let a=el('article');a.append(el('small',name),el('strong',value));metricsBox.append(a)}
  types.forEach((v,i)=>metric(v,totals[i]))
  if(tab===6){
   metric('Сумма известных цен выдачи',priced?sum.toLocaleString('ru-RU')+' ₽':'—')
   metric('Средняя цена выдачи',priced?Math.round(sum/priced).toLocaleString('ru-RU')+' ₽':'—')
   metric('Выдач с ценой',priced+' из '+totals[1])
   out.append(el('h2','Выдачи по периодам'))
   const chart=block('graph',out),caption=el('p','Нажми столбец для просмотра значений'),max=Math.max(1,...Array.from(dates.values(),v=>v[1]))
   for(let [k,v] of [...dates].reverse()){
    let info=k+' · выдано '+v[1],b=btn('',()=>caption.textContent=info)
    b.title=info;b.setAttribute('aria-label',info);b.style.height=Math.max(2,v[1]/max*96)+'%';chart.append(b)
   }
   out.append(caption)
  }
  out.append(el('p','Учтены операции с датой и ID товара или ШК из локального архива. Отсутствие записи не означает нулевой оборот. Цены показаны в единицах базы WB.'))
  for(let [k,v] of dates){let r=block('row',out);r.append(el('b',k),...types.map((t,i)=>el('span',t+' · '+v[i])))}
 }
 draw()
}
window.addEventListener('pagehide',()=>{watch++;list=[];field.value='';clear();select();connect.hidden=false;busy=false})
clear();select()
function parseList(text){
 const next=new Map()
 for(const line of text.trim().split(/\s+/)){
  const item=parse(line)
  if(next.has(item.point))throw Error('Повтор ID '+item.point)
  next.set(item.point,item)
 }
 return [...next.values()]
}
$('#many').onclick=()=>{
 const f=el('input');f.type='file';f.accept='.txt'
 f.onchange=async()=>{
  const file=f.files[0];if(!file)return
  try{
   if(file.size>500000)throw Error('Слишком большой файл')
   const incoming=parseList(await file.text())
   if(!confirm('Подключить '+incoming.length+' ПВЗ? Коды из файла заменят список в этой вкладке.'))return
   clear();list=incoming;busy=false;select();connect.hidden=true
   await load(list[0])
  }catch(e){state.textContent='Проверь список WB3. '+e.message}
 }
 f.click()
}

if(target!==null){
 $('#add').hidden=$('#many').hidden=true
 $('#forget').textContent=ref13?'Забыть код':'Отключить пункт'
 $('#connect small').textContent='Установите программу на компьютере с WB ПВЗ. Скопируйте код из её окна и вставьте выше. Введите код один раз. Он сохранится в защищённом хранилище аккаунта, и склад откроется на всех ваших устройствах.'
 $('#connect h2').textContent='Пункт не добавлен'
 $('#open').textContent='Подключить'
 field.placeholder='Вставьте код подключения'
 const guard=()=>{if(!permitted()){list=[];busy=false;clear();select();field.value='';connect.hidden=true;state.textContent=ref13?'Войдите на edpvz.ru под своим аккаунтом и снова откройте ссылку из приглашения.':'Войдите в Эд ПВЗ и повторно откройте пункт.'}}
 window.addEventListener('storage',guard)
 setInterval(guard,5000)
 if(ref13){
  document.body.classList.add('employee13')
  $('#connect h2').textContent='Склад сотрудника'
  $('#connect small').textContent='Войдите в Эд ПВЗ и вставьте личный код. Сохраните ссылку для входа на другом устройстве.'
  field.placeholder='Личный код ED13'
  setInterval(async()=>{const p=point;if(p?.guest)try{if((await access13('open',p.guest)).id===p.guest)return}catch{}else return
   if(point===p){list=[];busy=false;clear();select();connect.hidden=false;state.textContent='Доступ не подтверждён. Проверьте подключение.'}
  },30000)
 }
 if(!permitted())guard()
 else if(!ref13)restore14()
 else try{const saved=localStorage.getItem(binding);if(saved)employee13(saved)}catch{}
}

$('#download7').onclick=()=>downloadStock()
async function downloadStock(b=$('#download7'),note=$('#downloadNote')){

 if(b.disabled)return
 const label=b.textContent; b.disabled=true;note.hidden=true
 try{
  let complete=0;b.textContent='Подготовка…'
  const parts=await Promise.all(Array.from({length:7},async(_,i)=>{
   const r=await fetch('/apps/wb-stock/v13/'+i+'.bin',{credentials:'omit',signal:AbortSignal.timeout(120000)})
   if(!r.ok)throw Error()
   const data=await r.arrayBuffer()
   if(data.byteLength!==(i===6?365075:3000000))throw Error()
   b.textContent='Загрузка '+Math.floor(++complete*100/7)+'%'
   return data
  }))
  const file=new Blob(parts,{type:'application/octet-stream'})
  const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer())
  if(Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')!=='9e31b9ed1d3271f6b0406170b5b76b1259ff86400f918347da1b58039fb9a26f')throw Error()
  const a=document.createElement('a')
  a.href=URL.createObjectURL(file);a.download='EdPVZ-Stock-13.exe'
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
  note.textContent='Откройте EdPVZ-Stock-13.exe в загрузках на компьютере с WB ПВЗ.'
 }catch{note.textContent='Не удалось загрузить и проверить установщик. Повторите попытку.'}
 finally{b.disabled=false;b.textContent=label;note.hidden=false}
}

$('#get11').onclick=()=>downloadStock($('#get11'),$('#note11'))
setInterval(()=>{if(point&&tab===0&&shelfState?.day&&shelfState.day!==new Date().toLocaleDateString('sv-SE')&&!view.querySelector('dialog[open]'))paint()},30000)
