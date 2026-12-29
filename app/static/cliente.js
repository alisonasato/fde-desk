'use strict';
const $=s=>document.querySelector(s);
const icon=(id,size=17)=>`<svg width="${size}" height="${size}" aria-hidden="true"><use href="/static/icons.svg#${id}"></use></svg>`;
const esc=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const apiBase='/v1/simulator', path='/conversations';
const form=$('#write'), field=$('#text'), log=$('#messages'), picker=$('#picker'), auth=$('#auth');
const drafts=new Map();
let session='',current,people=[],busy=false,stop,connected=false,reloading=false,queued=false;
const label=t=>t.customer_name||'Cliente da API';
const reference=t=>'#'+t.ticket_id.replace(/^ATD-/,'');
function avatar(t){
  const letters=label(t).split(/\s+/).slice(0,2).map(a=>a[0]).join('').toUpperCase();
  return t.portrait==null?`<span class="avatar">${esc(letters)}</span>`:
    `<span class="avatar pic face${t.portrait}" aria-hidden="true"></span>`;
}
document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));
document.querySelectorAll('[data-close]').forEach(el=>el.onclick=()=>el.closest('dialog').close());
function connection(ok){
  connected=ok;
  $('#connection').classList.toggle('live',ok);
  $('#connection span').textContent=ok?'Conectado':'Reconectando…';
}
function askAuth(){
  session='';connection(false);stop?.();
  if(!auth.open)auth.showModal();
}
async function api(route,body){
  const headers={'Content-Type':'application/json'};
  if(session)headers['X-App-Token']=session;
  const result=await fetch(apiBase+route,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined});
  if(result.status===401){askAuth();throw Error('Confira o token local.');}
  const data=await result.json();
  if(!result.ok)throw Error(typeof data.detail==='string'?data.detail:'Confira os dados da mensagem.');
  return data;
}
function error(message){
  const el=$('dialog[open] .failure')||$('#problem');
  el.hidden=!message;el.textContent=message;
}
function buttons(){
  $('#switch').disabled=busy||!people.length;
  $('#newChat').disabled=busy||!people.length;
  $('#sendMessage').disabled=busy||!field.value.trim()||!current||current.resolved;
  field.readOnly=busy;
  $('#smile').disabled=busy;
  $('#createForm button').disabled=busy;
}
async function act(fn){
  if(busy)return;
  busy=true;buttons();error('');
  try{await fn();}
  catch(e){
    error(e.message==='Failed to fetch'?'Sem conexão com o servidor local. Confira o Docker e tente novamente.':e.message);
  }finally{
    busy=false;buttons();
    if(queued)sync();
  }
}
function resize(){
  field.style.height='auto';field.style.height=field.scrollHeight+'px';
}
function remember(){
  drafts.set(current.ticket_id,field.value);
  resize();buttons();
}
function bottom(){
  log.scrollTop=log.scrollHeight;
  $('#latest').hidden=true;
}
const atEnd=()=>log.scrollHeight-log.clientHeight-log.scrollTop<54;
const sameDay=(a,b)=>new Date(a).toDateString()===new Date(b).toDateString();
const date=s=>sameDay(s,Date.now())?'Hoje':sameDay(s,Date.now()-86400000)?'Ontem':new Date(s).toLocaleDateString('pt-BR');
const time=s=>new Date(s).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
function render(next,own=false){
  const changed=next.ticket_id!==current?.ticket_id;
  const follow=changed||own||atEnd();
  const added=changed||current.messages.at(-1)?.id!==next.messages.at(-1)?.id;
  current=next;
  $('#portrait').innerHTML=avatar(next);
  $('#name').textContent=label(next);
  $('#number').textContent=reference(next);
  $('#number').title=next.ticket_id;
  const query='?conversa='+encodeURIComponent(next.ticket_id);
  $('#agent').href='/'+query;
  if(changed){
    history.replaceState(null,'','/cliente'+query);
    reportTicket(next.ticket_id);
    document.title=label(next)+' · Cliente · FDE Desk';
  }
  form.hidden=next.resolved;$('#resolved').hidden=!next.resolved;
  field.disabled=next.resolved;
  if(own)drafts.delete(next.ticket_id);
  if(changed||own)field.value=drafts.get(next.ticket_id)||'';
  resize();buttons();
  if(!added)return;
  let html='';
  next.messages.forEach((m,i)=>{
    const me=m.kind==='customer';
    if(!i||!sameDay(m.created_at,next.messages[i-1].created_at))html+=`<div class="divider">${date(m.created_at)}</div>`;
    html+=`<div class="post ${me?'me':''}" aria-label="${me?'Você':'Luiza'}">
      ${me?'':avatar({portrait:8})}
      <p>${esc(m.body)}</p>
      <time datetime="${esc(m.created_at)}">${time(m.created_at)}${me?icon('Check',15):''}</time>
    </div>`;
  });
  log.innerHTML=html;
  if(follow)bottom();else $('#latest').hidden=false;
}
async function load(id){
  const ticket=await api(path+'/'+encodeURIComponent(id));
  render(ticket);
  if(picker.open)picker.close();
}
async function sync(event={}){
  if(!current||auth.open)return;
  if(busy||reloading){queued=true;return;}
  reloading=true;queued=false;
  const before=current;
  try{
    if(!event.id||event.id===before.ticket_id){
      const next=await api(path+'/'+encodeURIComponent(before.ticket_id));
      if(!busy&&before===current)render(next);
      else queued=true;
    }
    if(picker.open){people=await api(path);showChoices();}
  }catch{/* Ao restabelecer a conexão buscamos o estado completo. */}
  finally{reloading=false;if(queued&&!busy)sync();}
}
async function start(){
  const settings=await api('/start',{});
  if(auth.open)auth.close();
  people=settings.conversations;
  const provider=settings.provider==='gemini'?'Gemini':'OpenAI';
  $('#privacy').textContent=settings.provider==='local'?'Simulação local. Use dados fictícios.':`Use dados fictícios. O ${provider} pode processar a conversa.`;
  $('#info').textContent=$('#privacy').textContent+(settings.provider==='local'?'':' O uso da API pode consumir créditos.');
  const requested=new URLSearchParams(location.search).get('conversa');
  const match=people.find(r=>r.ticket_id===requested);
  if(requested&&!match){
    error('Conversa não encontrada. Abra a tela pelo atendimento correto ou escolha outro cliente.');
    $('#name').textContent='Escolher cliente';
    form.hidden=true;
  }else await load((match||people.find(r=>!r.resolved)||people[0]).ticket_id);
  stop?.();
  stop=listenDesk({url:apiBase+'/live',token:()=>session,onUpdate:sync,onStatus:connection,onAuth:askAuth});
}
function showChoices(){
  const q=$('#search').value.trim().toLowerCase();
  const result=people.filter(r=>[label(r),r.ticket_id,r.company].join(' ').toLowerCase().includes(q));
  $('#choices').innerHTML=result.map(r=>`<button data-id="${esc(r.ticket_id)}" aria-pressed="${current?.ticket_id===r.ticket_id}">
    ${avatar(r)}<span>${esc(label(r))}<small>${esc([r.company,reference(r),r.resolved?'Encerrada':''].filter(Boolean).join(' · '))}</small></span>
    ${icon(current?.ticket_id===r.ticket_id?'Check':'ChevronRight')}
  </button>`).join('')||'<p>Nenhuma conversa encontrada.</p>';
}
$('#switch').onclick=()=>act(async()=>{
  people=await api(path);$('#search').value='';showChoices();picker.showModal();$('#search').focus();
});
$('#search').oninput=showChoices;
$('#choices').onclick=e=>{
  const button=e.target.closest('button[data-id]');
  if(button)act(()=>load(button.dataset.id));
};
$('#newChat').onclick=()=>{
  $('#createForm').reset();$('#createForm .failure').hidden=true;
  $('#createChat').showModal();
};
// A mesma tentativa usa o mesmo identificador em caso de perda de conexão.
function attempt(form,body,factory){
  const key=JSON.stringify(body);
  if(form._key!==key){form._key=key;form._id=factory();}
  return form._id;
}
$('#createForm').onsubmit=e=>{
  e.preventDefault();
  const el=e.currentTarget;
  act(async()=>{
    const data={customer_name:$('#contact').value.trim(),company:$('#company').value.trim(),message:$('#first').value.trim()};
    if(!data.customer_name||!data.message)throw Error('Preencha o nome e a primeira mensagem.');
    data.ticket_id=attempt(el,data,()=> 'SIM-'+crypto.randomUUID().replaceAll('-','').slice(0,12).toUpperCase());
    const next=await api(path,data);
    el._key=null;
    $('#createChat').close();
    render(next,true);field.focus();
  });
};
form.onsubmit=e=>{
  e.preventDefault();
  if(!current||current.resolved||!field.value.trim())return;
  act(async()=>{
    const body=field.value.trim(),id=current.ticket_id;
    const message_id=attempt(form,{id,body},()=>crypto.randomUUID());
    const next=await api(path+'/'+encodeURIComponent(id)+'/messages',{body,message_id});
    form._key=null;render(next,true);field.focus();
  });
};
field.oninput=remember;
field.onkeydown=e=>{
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){
    e.preventDefault();if(!$('#sendMessage').disabled)form.requestSubmit();
  }
};
$('#emoji').innerHTML=['👋','😊','🙏','👍','😅','✅','🙌','🤔'].map(emoji=>`<button>${emoji}</button>`).join('');
$('#emoji').onbeforetoggle=e=>{
  if(e.newState==='open'){
    const pos=$('#smile').getBoundingClientRect();
    Object.assign($('#emoji').style,{left:pos.left+'px',top:'auto',bottom:(innerHeight-pos.top+10)+'px'});
  }
};
$('#emoji').onclick=e=>{
  if(!e.target.closest('button'))return;
  const txt=e.target.textContent;
  if(field.value.length+txt.length<=2500)field.setRangeText(txt,field.selectionStart,field.selectionEnd,'end');
  $('#emoji').hidePopover();remember();field.focus();
};
$('#latest').onclick=bottom;
log.onscroll=()=>{if(atEnd())$('#latest').hidden=true;};
$('#login').onsubmit=e=>{
  e.preventDefault();session=$('#token').value;$('#token').value='';act(start);
};
auth.oncancel=e=>e.preventDefault();
window.addEventListener('resize',resize);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync();});
setInterval(()=>{if(!connected&&!document.hidden)sync();},2500);
setInterval(()=>{if(!document.hidden)sync();},15000);
followDemo(id=>{
  if(current?.ticket_id!==id)act(()=>load(id));
  return true;
},()=>{sync();bottom();});
act(start);
