'use strict';
// SSE via fetch permite enviar X-App-Token sem expor credenciais na URL.
function listenDesk({url,token,onUpdate,onStatus=()=>{},onAuth}){
  let stopped=false,controller,timer,delay=800,watch;
  function connect(){
    if(stopped)return;
    controller=new AbortController();
    const signal=controller.signal;
    async function read(){
      const key=token();
      const response=await fetch(url,{headers:key?{'X-App-Token':key}:{},signal,cache:'no-store'});
      if(response.status===401){stop();onAuth();return;}
      if(!response.ok||!response.body)throw Error('Stream indisponível');
      const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer='';
      while(!stopped){
        watch=setTimeout(()=>controller.abort(),30000);
        const {done,value}=await reader.read();
        clearTimeout(watch);
        if(done)break;
        buffer+=value;
        const parts=buffer.split('\n\n');
        buffer=parts.pop();
        for(const frame of parts){
          if(!frame.startsWith('data: '))continue;
          delay=800;
          onStatus(true);
          onUpdate(JSON.parse(frame.slice(6)));
        }
      }
    }
    read().catch(()=>{}).finally(()=>{
      clearTimeout(watch);
      if(stopped)return;
      controller.abort();
      onStatus(false);
      timer=setTimeout(connect,delay);
      delay=Math.min(delay*2,8000);
    });
  }
  function stop(){
    stopped=true;
    clearTimeout(timer);clearTimeout(watch);controller?.abort();
    window.removeEventListener('pagehide',stop);
  }
  window.addEventListener('pagehide',stop);
  connect();
  return stop;
}
window.addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
const paired=window.parent!==window;
if(paired)document.documentElement.classList.add('paired');
function reportTicket(id){
  if(paired)window.parent.postMessage({selectedTicket:id},location.origin);
}
function followDemo(open,visible){
  if(!paired)return;
  let waiting,timer;
  function apply(){
    clearTimeout(timer);
    if(!waiting)return;
    if(document.querySelector('dialog[open]')||busy||!open(waiting)){
      timer=setTimeout(apply,350);
    }else waiting=null;
  }
  window.addEventListener('message',event=>{
    if(event.origin!==location.origin||event.source!==window.parent)return;
    const id=event.data?.openTicket;
    if(typeof id==='string'&&/^[\w-]{3,60}$/.test(id)){waiting=id;apply();}
    if(event.data?.visible)visible();
  });
}
