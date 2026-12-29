'use strict';
const $=s=>document.querySelector(s);
const agent=$('#agent'),customer=$('#customer'),scenarios=$('#scenarios');
const KEY='fde-desk:pages:v1', fallback='ATD-98411';
let selected,launched=false;
const options=[...scenarios.querySelectorAll('[data-id]')];
function select(id){
  selected=id;
  const query='?conversa='+encodeURIComponent(id);
  $('#clientTab').href='cliente.html'+query;
  $('#agentTab').href='atendente.html'+query;
  history.replaceState(null,'',id===fallback?'./':'./'+query);
  const picked=options.find(b=>b.dataset.id===id);
  $('#scenarioName').textContent=picked?.querySelector('span').firstChild.textContent||'Cenários';
  for(const b of options)b.setAttribute('aria-pressed',b===picked);
  return query;
}
function side(role){
  document.body.dataset.side=role;
  document.querySelectorAll('button[data-side]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.side===role));
  if(role==='agent')$('.new').hidden=true;
  document.getElementById(role).contentWindow.postMessage({visible:true},location.origin);
}
window.addEventListener('message',e=>{
  const id=e.data?.selectedTicket;
  if(e.origin!==location.origin||typeof id!=='string'||!/^[\w-]{3,60}$/.test(id))return;
  if(e.source!==agent.contentWindow&&e.source!==customer.contentWindow)return;
  const other=e.source===agent.contentWindow?customer:agent;
  const changed=id!==selected;
  const query=select(id);
  if(!launched){launched=true;agent.src='atendente.html'+query;}
  else if(changed)other.contentWindow.postMessage({openTicket:id},location.origin);
});
scenarios.addEventListener('beforetoggle',e=>{
  if(e.newState==='open'){
    const pos=$('#cases').getBoundingClientRect();
    scenarios.style.top=pos.bottom+6+'px';
    scenarios.style.left=Math.max(8,Math.min(pos.left,innerWidth-352))+'px';
  }
});
for(const b of options)b.onclick=()=>{
  scenarios.hidePopover();
  if(document.body.classList.contains('focused'))agent.contentWindow.navegar('desk');
  const id=b.dataset.id;
  select(id);
  for(const frame of [customer,agent])frame.contentWindow.postMessage({openTicket:id},location.origin);
  side('customer');
};
for(const b of document.querySelectorAll('button[data-side]'))b.onclick=()=>side(b.dataset.side);
$('#reset').onclick=()=>$('#confirm').showModal();
$('#confirm').onclose=()=>{
  if($('#confirm').returnValue!=='ok')return;
  localStorage.removeItem(KEY);
  localStorage.removeItem('fde-desk:incidentes:v1');
  sessionStorage.removeItem(KEY+':active-conversation');
  location.replace('./');
};
window.addEventListener('storage',e=>{
  if(e.key!==KEY)return;
  if(e.newValue===null){location.replace('./');return;}
  if(!e.oldValue||document.body.dataset.side!=='customer')return;
  const last=raw=>JSON.parse(raw).tickets.find(t=>t.ticket_id===selected)?.messages.at(-1);
  const m=last(e.newValue);
  if(m?.kind==='customer'&&m.id!==last(e.oldValue)?.id)$('.new').hidden=false;
});
try{
  localStorage.setItem(KEY+':probe','ok');localStorage.removeItem(KEY+':probe');
  const requested=new URLSearchParams(location.search).get('conversa');
  const known=options.some(b=>b.dataset.id===requested)||JSON.parse(localStorage.getItem(KEY)||'{}').tickets?.some(t=>t.ticket_id===requested);
  customer.src='cliente.html'+select(known?requested:fallback);
}catch{$('#unsupported').hidden=false;}

const central=$('#central');
window.areaAtendente=id=>{
  const focado=id==='incidents';
  document.body.classList.toggle('focused',focado);
  central.textContent=focado?'← Conversas':'Incidentes';
  central.setAttribute('aria-pressed',focado);
};
agent.addEventListener('load',()=>{
  central.disabled=!agent.contentWindow.navegar;
});
central.onclick=()=>{
  side('agent');
  agent.contentWindow.navegar(document.body.classList.contains('focused')?'desk':'incidents');
};
