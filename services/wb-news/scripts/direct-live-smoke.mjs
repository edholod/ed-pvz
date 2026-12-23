import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {readFile} from 'node:fs/promises';
import {endpoint} from '../../../apps/surveillance/direct-live.mjs';
for(const bad of ['http://cam.test/a/whep','https://user:p@cam.test/a/whep','https://cam.test/a/whep?secret=1','https://app.onrender.com/a/whep'])assert.throws(()=>endpoint(bad));
const browser=await chromium.launch({executablePath:process.env.CARDS_BROWSER_EXECUTABLE,args:['--no-sandbox','--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns']});
try {
 const page=await browser.newPage({viewport:{width:390,height:844}});
 page.setDefaultTimeout(6500);
 page.on('pageerror',err=>console.error(err.message));
 await page.route('**/*',async route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==='/assets/account.js')return route.fulfill({contentType:'text/javascript',body:`
   window.EdPVZAccount={user:{id:'fixture'},readTable:async()=>[],load:async()=>({payload:{cameras:[{id:'one',name:'Test',address:'rtsp://test/live'}]}}),save:async(_,v)=>window.saved=v};
  `});
  if(path==='/assets/surveillance-access.mjs')return route.fulfill({contentType:'text/javascript',body:'document.querySelector("main").hidden=false'});
  if(!/^\/apps\/surveillance\/[\w.-]+$/.test(path))return route.abort();
  return route.fulfill({body:await readFile(new URL('../../..'+path,import.meta.url)),contentType:path.endsWith('html')?'text/html':path.endsWith('css')?'text/css':'text/javascript'});
 });
 await page.goto('https://site.test/apps/surveillance/rtsp.html');
 await page.evaluate(simulateMedia=>{
  window.calls=[];
  // The isolated CI container has only loopback. Keep genuine SDP negotiation
  // but inject a canvas track on explicit request when no ICE path exists.
  if(simulateMedia){
   const Peer=window.RTCPeerConnection;
   window.RTCPeerConnection=class extends Peer{
    async setRemoteDescription(sdp){
     await super.setRemoteDescription(sdp);
     if(sdp.type==='answer')this.ontrack({track:sender.getSenders()[0].track});
    }
   };
  }
  window.fetch=async (url,options)=>{
   calls.push([url,options.method]);
   if(options.method==='DELETE'){sender.close();clearInterval(window.paint);return new Response(null,{status:204});}
   if(options.headers.Authorization!=='Basic '+btoa('viewer:dummy'))return new Response('',{status:401});
   window.sender=new RTCPeerConnection({iceServers:[]});
   const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
   window.paint=setInterval(()=>ctx.fillRect(0,0,100,100),60);
   sender.addTrack(canvas.captureStream(10).getVideoTracks()[0]);
   await sender.setRemoteDescription({type:'offer',sdp:options.body});
   await sender.setLocalDescription(await sender.createAnswer());
   if(sender.iceGatheringState!=='complete')await new Promise(r=>sender.onicegatheringstatechange=()=>{if(sender.iceGatheringState==='complete')r();});
   return new Response(sender.localDescription.sdp,{status:201,headers:{Location:url+'/session'}});
  };
 },process.env.SIMULATE_MEDIA==='1');
 const el=id=>page.locator('#rtsp-camera-'+id);
 await page.getByText('Прямой эфир',{exact:true}).click();
 await el('low').fill('https://cam.test/low/whep');
 await el('high').fill('https://cam.test/high/whep');
 await el('secret').fill('dummy');
 await el('bind').click();
 assert.equal(await page.evaluate(()=>JSON.stringify(saved).includes('dummy')),false);
 assert.deepEqual(await page.evaluate(()=>calls),[]);
 await el('preview').click();
 await page.waitForFunction(()=>document.querySelector('#rtsp-camera-screen').videoWidth>0);
 assert.equal(await el('secret').inputValue(),'');
 await page.locator('#archive-tab').click();
 await page.waitForFunction(()=>calls.length===2);
 assert.deepEqual(await page.evaluate(()=>calls),[['https://cam.test/low/whep','POST'],['https://cam.test/low/whep/session','DELETE']]);
 assert.equal(await el('screen').evaluate(v=>v.srcObject),null);
 await page.locator('#online-tab').click();
 await page.getByText('Прямой эфир',{exact:true}).click();
 assert.equal(await el('high').inputValue(),'https://cam.test/high/whep');
 await el('secret').fill('dummy');
 await el('full').click();
 await page.waitForFunction(()=>document.querySelector('#rtsp-camera-screen').videoWidth>0);
 await page.evaluate(()=>{EdPVZAccount.user=null;window.dispatchEvent(new Event('edpvz-auth-changed'));});
 await page.waitForFunction(()=>calls.length===4);
 assert.equal(await el('live').isVisible(),false);
 assert.equal(await el('high').inputValue(),'');
 assert.equal(await el('screen').evaluate(v=>v.srcObject),null);
 console.log(process.env.SIMULATE_MEDIA==='1'?'Simulated media':'WebRTC transport','PASS video, gateway validation, no autoplay, credential isolation and teardown');
}finally{await browser.close();}
