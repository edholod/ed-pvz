// The session identifier stays inside the existing auth record. Token rotation
// within a session works, a new sign-in cannot decrypt the old snapshot.
const utf8=new TextEncoder();
export async function snapshotKey(user,storage=localStorage){
 const auth=JSON.parse(storage.getItem('edpvz-auth-v1')||'null');
 if(!auth?.access_token||auth.user?.id!==user)return null;
 const payload=auth.access_token.split('.')[1];
 if(!payload)throw Error('session_format');
 const token=payload.replace(/-/g,'+').replace(/_/g,'/');
 const claims=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(token),c=>c.charCodeAt(0))));
 if(claims.sub!==user||!(claims.exp>Date.now()/1000))return null;
 const binding=claims.session_id||auth.access_token;
 const bytes=await crypto.subtle.digest('SHA-256',utf8.encode(JSON.stringify(['disputes-v1',user,binding])));
 return crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt']);
}
export async function seal(key,data){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const body=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,utf8.encode(JSON.stringify(data)));
 return {iv,body};
}
export async function unseal(key,{iv,body}){
 const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv},key,body);
 return JSON.parse(new TextDecoder().decode(bytes));
}
function indexedRecord(user,value){
 return new Promise((resolve,reject)=>{
  const open=indexedDB.open('edpvz-private-disputes',1);
  open.onupgradeneeded=()=>open.result.createObjectStore('snapshots');
  open.onerror=()=>reject(open.error);
  open.onsuccess=()=>{
   const db=open.result,tx=db.transaction('snapshots',value?'readwrite':'readonly');
   const store=tx.objectStore('snapshots');
   const request=value?store.put(value,user):store.get(user);
   tx.oncomplete=()=>{db.close();resolve(request.result)};
   tx.onabort=()=>{db.close();reject(tx.error)};
  };
 });
}
// Some embedded browsers disable IndexedDB. Never store plaintext on fallback.
function encode(bytes){
 let text='';
 for(let i=0;i<bytes.length;i+=16384)text+=String.fromCharCode(...bytes.subarray(i,i+16384));
 return btoa(text);
}
async function record(user,value){
 const name='edpvz-snapshot-v1:'+JSON.stringify(user);
 if(value){
  try{
   await indexedRecord(user,value);
  }catch{
   const bytes=new Uint8Array(12+value.body.byteLength);
   bytes.set(value.iv);bytes.set(new Uint8Array(value.body),12);
   localStorage.setItem(name,encode(bytes));
   return;
  }
  try{localStorage.removeItem(name)}catch{}
  return;
 }
 const stored=localStorage.getItem(name);
 if(!stored)return indexedRecord(user);
 const bytes=Uint8Array.from(atob(stored),c=>c.charCodeAt(0));
 return {iv:bytes.slice(0,12),body:bytes.slice(12)};
}
export async function loadSnapshot(user,scope=user){
 const key=await snapshotKey(user);
 if(!key)return;
 const data=await record(scope===user?user:[user,scope]);
 if(data){const result=await unseal(key,data);if((result.scope??user)===scope)return result}
}
export async function saveSnapshot(user,data,scope=user){
 const key=await snapshotKey(user);
 if(!key)throw Error('session_unavailable');
 await record(scope===user?user:[user,scope],await seal(key,{...data,scope}));
}
