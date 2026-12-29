'use strict';
const agent=document.getElementById('agent'), customer=document.getElementById('customer');
let selected,launched=false;
function select(id){
  selected=id;
  const query=id?'?conversa='+encodeURIComponent(id):'';
  document.getElementById('clientTab').href='/cliente'+query;
  document.getElementById('agentTab').href='/'+query;
  history.replaceState(null,'','/demo'+query);
  return query;
}
window.addEventListener('message',e=>{
  const id=e.data?.selectedTicket;
  if(e.origin!==location.origin||typeof id!=='string'||!/^[\w-]{3,60}$/.test(id))return;
  if(e.source!==agent.contentWindow&&e.source!==customer.contentWindow)return;
  const other=e.source===agent.contentWindow?customer:agent;
  const changed=id!==selected;
  const query=select(id);
  if(!launched){
    launched=true;agent.src='/'+query;
  }else if(changed)other.contentWindow.postMessage({openTicket:id},location.origin);
});
for(const button of document.querySelectorAll('button[data-side]')){
  button.onclick=()=>{
    document.body.dataset.side=button.dataset.side;
    document.querySelectorAll('button[data-side]').forEach(b=>b.setAttribute('aria-pressed',b===button));
    document.getElementById(button.dataset.side).contentWindow.postMessage({visible:true},location.origin);
  };
}
const initial=new URLSearchParams(location.search).get('conversa');
customer.src='/cliente'+select(initial);
