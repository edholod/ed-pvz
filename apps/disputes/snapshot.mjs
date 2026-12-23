// The session identifier stays inside the existing auth record. Token rotation
// within a session works, a new sign-in cannot decrypt the old snapshot.
const utf8=new TextEncoder();
export async function snapshotKey(user,storage=localStorage){
 const auth=JSON.parse(storage.getItem('edpvz-auth-v1')||'null');
 if(!auth?.access_token||auth.user?.id!==user)return null;
 const token=auth.access_token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
 const claims=JSON.parse(atob(token));
 if(!claims.session_id||claims.sub!==user||!(claims.exp>Date.now()/1000))return null;
 const bytes=await crypto.subtle.digest('SHA-256',utf8.encode(JSON.stringify(['disputes-v1',user,claims.session_id])));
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
function record(user,value){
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
