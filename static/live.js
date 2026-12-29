const listenDesk = window.FDE.listen;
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
