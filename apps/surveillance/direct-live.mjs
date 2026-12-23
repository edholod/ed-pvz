// The gateway must be reachable over LAN/VPN. No cloud media fallback.
export function endpoint(value) {
  const url = new URL(value.trim());
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
      /(^|\.)onrender\.com\.?$/i.test(url.hostname) ||
      !/^\/(?:[a-zA-Z0-9_-]+\/)+whep$/.test(url.pathname)) throw Error('address');
  return url.href;
}

export async function playDirect({address, user, password, video, signal, report}) {
  const target = endpoint(address);
  const bytes = new TextEncoder().encode(user+':'+password);
  const headers = {Authorization:'Basic '+btoa(String.fromCharCode(...bytes))};
  const options = {credentials:'omit', cache:'no-store', redirect:'error', referrerPolicy:'no-referrer'};
  const pc = new RTCPeerConnection({iceServers:[]});
  const controller = new AbortController();
  let session, stopped=false, reconnect;
  const timer = setTimeout(()=>fail('Нет видео. Проверь доступ к шлюзу, VPN и кодек H.264.'),25000);
  function close() {
    clearTimeout(timer);
    clearTimeout(reconnect);
    signal.removeEventListener('abort',close);
    if (!stopped) {
      stopped=true;
      controller.abort();
      pc.ontrack=pc.onconnectionstatechange=null;
      pc.close();
      video.srcObject?.getTracks().forEach(t=>t.stop());
      video.srcObject=null;
      video.hidden=true;
    }
    if(session) {
      const url=session;
      session=null;
      fetch(url,{...options,method:'DELETE',headers,keepalive:true}).catch(()=>{});
    }
  }
  function fail(message) {
    if(!stopped) report(message);
    close();
  }
  signal.addEventListener('abort',close,{once:true});
  if(signal.aborted) return close();
  try {
    pc.onconnectionstatechange=()=>{
      clearTimeout(reconnect);
      if(pc.connectionState==='failed') fail('Связь потеряна. Открой эфир заново.');
      if(pc.connectionState==='disconnected') reconnect=setTimeout(()=>fail('Связь потеряна.'),6000);
    };
    pc.ontrack=({track})=>{
      if(stopped || track.kind!=='video') return;
      track.onended=()=>fail('Поток остановлен.');
      video.srcObject=new MediaStream([track]);
      video.hidden=false;
      video.play().then(()=>{
        if(!stopped){clearTimeout(timer);report('Прямой эфир · WebRTC');}
      }).catch(()=>{if(!stopped) report('Нажми ▶ на видео для запуска.');});
    };
    pc.addTransceiver('video',{direction:'recvonly'});
    await pc.setLocalDescription(await pc.createOffer());
    if(pc.iceGatheringState!=='complete') await new Promise((resolve,reject)=>{
      pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete')resolve();};
      controller.signal.addEventListener('abort',()=>reject(Error('stop')),{once:true});
      if(stopped) reject(Error('stop'));
    });
    const res=await fetch(target,{...options,method:'POST',signal:controller.signal,
      headers:{...headers,'Content-Type':'application/sdp'},body:pc.localDescription.sdp});
    if(res.status===401||res.status===403) return fail('Шлюз отказал в доступе. Проверь логин и пароль просмотра.');
    if(res.status!==201) return fail('Шлюз вернул HTTP '+res.status+'. Проверь путь камеры.');
    const location=res.headers.get('Location');
    if(location){
      const url=new URL(location,target);
      if(url.origin===new URL(target).origin && url.pathname.startsWith(new URL(target).pathname+'/') &&
         !url.username&&!url.password) session=url.href;
    }
    if(stopped) return close();
    await pc.setRemoteDescription({type:'answer',sdp:await res.text()});
  } catch {
    fail('Не удалось подключиться. Проверь HTTPS, VPN, разрешение локальной сети и настройки шлюза.');
  }
}
