const $=s=>document.querySelector(s)
$('#download7').onclick=()=>downloadStock()
async function downloadStock(b=$('#download7'),note=$('#downloadNote')){

 if(b.disabled)return
 const label=b.textContent; b.disabled=true;note.hidden=true
 try{
  let complete=0;b.textContent='Подготовка…'
  const parts=await Promise.all(Array.from({length:7},async(_,i)=>{
   const r=await fetch('/apps/wb-stock/v11/'+i+'.bin',{credentials:'omit',signal:AbortSignal.timeout(120000)})
   if(!r.ok)throw Error()
   const data=await r.arrayBuffer()
   if(data.byteLength!==(i===6?363912:3000000))throw Error()
   b.textContent='Загрузка '+Math.floor(++complete*100/7)+'%'
   return data
  }))
  const file=new Blob(parts,{type:'application/octet-stream'})
  const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer())
  if(Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')!=='12261484562a5f0b071d68f62d0c03e9593800e9e158dff028a9004dde2a22ee')throw Error()
  const a=document.createElement('a')
  a.href=URL.createObjectURL(file);a.download='EdPVZ-Stock-11.exe'
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
  note.textContent='Откройте EdPVZ-Stock-11.exe в загрузках на компьютере с WB ПВЗ.'
 }catch{note.textContent='Не удалось загрузить и проверить установщик. Повторите попытку.'}
 finally{b.disabled=false;b.textContent=label;note.hidden=false}
}
