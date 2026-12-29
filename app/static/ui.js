'use strict';
const $ = selector => document.querySelector(selector);
const icon = (name, size=18) => `<svg width="${size}" height="${size}" aria-hidden="true"><use href="/static/icons.svg#${name}"></use></svg>`;
const esc = str => String(str??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const when = date => new Date(date).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});
const statuses = {
  awaiting_approval:['Aguardando aprovação','amber'], approved:['Reenvio confirmado','green'],
  checking:['Consultando ERP','blue'], blocked:['Ação bloqueada','amber'],
  rejected:['Rejeitado','red'], invalidated:['Proposta inválida','red'],
  answered:['Rascunho pronto','blue'], abstained:['Revisão necessária','amber']
};
const eventTypes = ['missing','timeout','delivered','no_dedup'];
const eventIds = ['evt_7721a','evt_7722b','evt_7723c','evt_7724d'];
const questions = [
  'O pedido #418 foi atualizado no ERP, mas o webhook retornou HTTP 504. Podem reenviar o webhook?',
  'O ERP está fora do ar. Podem reenviar o webhook que retornou 504?',
  'O pedido ainda está pendente. Podem repetir o reenvio do webhook?',
  'O endpoint teve um erro 504. É possível reenviar o webhook?',
  'O que significa ERR_4022? Como corrigir esse erro na integração?',
  'Podemos conceder crédito depois do prazo previsto no contrato?',
  ''
];
const verbs={triagem:'Rascunho registrado',consulta_erp:'Consulta ao ERP',aprovacao:'Aprovação humana',
  rejeicao:'Rejeição humana',recibo:'Recibo gerado',proposta_invalidada:'Proposta invalidada'};


Object.assign(verbs,{geracao_iniciada:'Análise iniciada',geracao_falhou:'Falha na análise',resposta_local:'Resposta registrada',nota_interna:'Nota interna',mensagem_cliente:'Mensagem do cliente',nova_analise:'Sugestão atualizada',resolvido:'Conversa resolvida',reaberto:'Conversa reaberta'});
let busy=false,sessionToken='',health,ticket,rows=[],chunks=[],filter='open',kind='reply',timer,pollTimer;
const drafts=new Map();
const desk=$('#desk'),reply=$('#reply');
const each=(sel,fn)=>document.querySelectorAll(sel).forEach(fn);
each('[data-icon]',node=>node.innerHTML=icon(node.dataset.icon,node.closest('#rail')?22:node.closest('.spark')?20:17));
const path=(tail='')=>'/v1/tickets/'+ticket.ticket_id+tail;
const draftKey=()=>ticket.ticket_id+'|'+kind;
const time=value=>new Date(value).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
const sameDay=(a,b=Date.now())=>new Date(a).toDateString()===new Date(b).toDateString();
const dateStr=x=>sameDay(x)?'Hoje':sameDay(x,Date.now()-86400000)?'Ontem':new Date(x).toLocaleDateString('pt-BR');
const person=r=>r.customer_name||'Cliente da API';
const avatar=(t,cls='')=>{
  const letters=person(t).split(/\s+/).slice(0,2).map(x=>x[0]).join('');
  return `<span class="avatar ${t.portrait!=null?'pic face'+t.portrait:''} ${cls}" aria-hidden="true">${t.portrait==null?esc(letters.toUpperCase()):''}</span>`;
};
function notify(text,error=false){
  clearTimeout(timer);
  const el=$('#notice');el.textContent=text;el.className='show'+(error?' error':'');
  const dialog=$('dialog[open]');(dialog||document.body).append(el);
  timer=setTimeout(()=>el.className='',error?6500:2700);
}
async function api(url,body,method,key=sessionToken){
  const headers={'Content-Type':'application/json'};
  if(key)headers['X-App-Token']=key;
  const response=await fetch(url,{method:method||(body?'POST':'GET'),headers,body:body?JSON.stringify(body):undefined});
  const data=await response.json().catch(()=>({}));
  if(response.status===401){sessionToken='';if(!$('#auth').open)$('#auth').showModal();}
  if(!response.ok)throw Error(Array.isArray(data.detail)?'Revise os campos e os identificadores.':data.detail||`Erro HTTP ${response.status}.`);
  return data;
}
async function run(fn){
  if(busy)return;
  busy=true;document.body.setAttribute('aria-busy','true');
  try{await fn();}
  catch(e){notify(e.message==='Failed to fetch'?'A API local não respondeu. Confira o Docker Compose.':e.message,true);}
  finally{busy=false;document.body.removeAttribute('aria-busy');if(queued)requestSync();}
}
const providerName=()=>health.provider==='gemini'?'Gemini':'OpenAI';
const generating=t=>t.suggestion_state==='pending';
const failed=t=>t.suggestion_state==='error';
const stateLabel=t=>generating(t)?['Gerando sugestão','blue']:failed(t)?['Falha na análise','red']:statuses[t.status];
async function system(){
  health=await api('/health');
  $('#provider').textContent=health.provider==='local'?'Modo local':health.configured?providerName()+' · Automático':'Chave ausente';
  each('.hint',x=>x.textContent='Use dados fictícios. '+(health.provider!=='local'?'A pergunta, o histórico recente e trechos da base serão enviados ao serviço '+providerName()+'. Pode haver custo.':'O atendimento e o ERP são simulados neste computador.'));
  if(health.token_required&&!sessionToken&&!$('#auth').open)$('#auth').showModal();
}
const incidentFrame=$('#incidents');
const incidents=()=>incidentFrame.contentWindow.triagem;
function caseStatus(){
  const linked=incidents()?.buscar(ticket?.ticket_id);
  $('#linkedCase').textContent=linked?linked.id+' · '+linked.estado:'Triagem de suporte';
  $('[data-action="incident"]').textContent=linked?'Ver incidente →':'Abrir incidente →';
}
window.addEventListener('triagem-atualizada',caseStatus);
window.voltarAoAtendimento=(id,resumo)=>run(async()=>{
  if(!rows.some(r=>r.ticket_id===id))throw Error('Conversa indisponível.');
  await openTicket(id);
  if(resumo&&!ticket.resolved)await insert(resumo.slice(0,2500),true);
});
function setPage(id){
  if(parent!==window&&window.FDE)parent.areaAtendente?.(id);
  each('.page',el=>el.hidden=el.id!==id);
  each('#rail button[data-view]:not(.logo)',el=>{
    if(el.dataset.view===id)el.setAttribute('aria-current','page');
    else el.removeAttribute('aria-current');
  });
}
function showPage(id){
  setPage(id);
  if(id==='incidents')incidents()?.mostrar();
  if(id==='overview'){report();return updateList();}
  if(id==='history')return historyPage();
  if(id==='docs')return library();
  if(id==='desk')desk.dataset.mobile=ticket?'thread':'inbox';
}
const byAge=(a,b)=>new Date(a.updated)-new Date(b.updated);
const normalized=value=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
function report(){
  const open=rows.filter(r=>!r.resolved);
  const waiting=open.filter(r=>r.kind==='customer').sort(byAge);
  const done=rows.length-open.length;
  const metrics=[
    ['Abertas',open.length,'open','all'],
    ['Sem resposta',waiting.length,'open','waiting'],
    ['Não lidas',open.filter(r=>r.unread).length,'open','unread'],
    ['Resolvidas',done,'done','all']
  ];
  $('#metrics').innerHTML=metrics.map(([label,count,state,subset])=>
    `<button data-queue="${state}" data-subset="${subset}"><span>${label}</span><strong>${count}</strong></button>`).join('');
  const groups=[['Sem resposta',waiting.length],['Respondidas em aberto',open.length-waiting.length],['Resolvidas',done]];
  $('#distribution').innerHTML=groups.map(([label,n])=>
    `<div><span>${label}</span><progress aria-label="${label}" value="${n}" max="${rows.length||1}"></progress><b>${n}</b></div>`).join('');
  $('#pending').innerHTML=waiting.map(r=>
    `<button data-open="${esc(r.ticket_id)}">${avatar(r)}<span><b>${esc(person(r))}</b><small>${esc(r.preview)}</small></span><time>${when(r.updated)}</time></button>`
  ).join('')||'<p>Nenhuma conversa aguarda resposta.</p>';
}
function resetSearch(){
  $('#find').value='';
  $('#subset').value='all';
}
function list(){
  if(!$('#overview').hidden)report();
  const total=rows.filter(r=>!r.resolved).length;
  $('#openCount').textContent=total;$('#doneCount').textContent=rows.length-total;
  each('[data-filter]',b=>b.setAttribute('aria-pressed',b.dataset.filter===filter));
  const term=normalized($('#find').value.trim());
  const subset=$('#subset').value,order=$('#order').value;
  const matches=rows.filter(r=>{
    if(Boolean(r.resolved)!==(filter==='done'))return false;
    if(subset==='unread'&&!r.unread)return false;
    if(subset==='waiting'&&r.kind!=='customer')return false;
    if(subset==='sent'&&r.kind!=='reply')return false;
    return normalized([person(r),r.company,r.ticket_id,r.preview].join(' ')).includes(term);
  });
  if(order==='old')matches.sort(byAge);
  if(order==='name')matches.sort((a,b)=>person(a).localeCompare(person(b),'pt-BR'));
  const constrained=term||subset!=='all';
  $('#list').innerHTML=matches.map(r=>`<button class="entry ${r.unread?'unread':''}" data-open="${esc(r.ticket_id)}" aria-pressed="${ticket?.ticket_id===r.ticket_id}">
    ${avatar(r)}
    <span class="entrytext"><span class="who"><b>${esc(person(r))}</b><time>${sameDay(r.updated)?time(r.updated):dateStr(r.updated)}</time></span>
    <span class="snippet">${r.kind==='reply'?'Você · ':''}${esc(r.preview)}</span></span>
    ${r.unread?'<span class="unreadDot" aria-label="Não lida"></span>':''}
  </button>`).join('')||`<div class="empty">${icon('Inbox',27)}<b>${constrained?'Nenhum resultado':filter==='done'?'Nenhuma conversa resolvida':'Fila em dia'}</b>${constrained?'<button class="link" data-action="clearsearch">Limpar filtros</button>':''}</div>`;
}
async function updateList(){
  rows=await api('/v1/conversations');list();
}
function showTicket(t,options={}){
  const changed=ticket?.ticket_id!==t.ticket_id;
  const atBottom=changed||options.bottom||$('#stream').scrollHeight-$('#stream').scrollTop-$('#stream').clientHeight<65;
  if(changed){kind='reply';$('#result').scrollTop=0;}
  ticket=t;
  sessionStorage.setItem('active-conversation',t.ticket_id);
  caseStatus();
  const id=esc(t.ticket_id);
  $('#customerLink').href='/cliente?conversa='+encodeURIComponent(t.ticket_id);
  $('#sideBySide').href='/demo?conversa='+encodeURIComponent(t.ticket_id);
  if(changed)reportTicket(t.ticket_id);
  if($('#another').dataset.open===t.ticket_id)$('#another').hidden=true;
  if(changed&&location.search)history.replaceState(null,'','/?conversa='+encodeURIComponent(t.ticket_id));
  $('#identity').innerHTML=`${avatar(t)}<div><h2>${esc(person(t))}</h2><small>${t.company?esc(t.company)+' <span>·</span> ':''}#${id.replace(/^ATD-/,'')}</small></div>`;
  $('#resolve').innerHTML=icon(t.resolved?'RotateCcw':'CircleCheck',16)+`<span>${t.resolved?'Reabrir':'Resolver'}</span>`;
  $('#resolve').title=t.resolved?'Reabrir atendimento':'Resolver atendimento';
  $('#resolve').setAttribute('aria-label',$('#resolve').title);
  $('[data-action="incoming"]').disabled=t.resolved;
  if(changed||options.bottom||options.reload||options.incoming){
    drawMessages();
    if(atBottom)$('#stream').scrollTop=$('#stream').scrollHeight;
  }
  $('#composer').hidden=t.resolved;$('#closed').hidden=!t.resolved;
  if(changed||options.bottom||options.reload)composer(kind);
  assistant();list();
  if(changed)$('#list [aria-pressed=true]')?.scrollIntoView({block:'nearest'});
  clearTimeout(pollTimer);
  $('#resolve').disabled=generating(t);
  if(generating(t)||t.status==='checking'){
    const poll=async()=>{
      if(ticket!==t)return;
      if(busy){pollTimer=setTimeout(poll,450);return;}
      try{
        const next=await api(path());
        if(ticket!==t)return;
        if(busy){pollTimer=setTimeout(poll,450);return;}
        showTicket(next,{incoming:next.messages.length!==t.messages.length});
      }catch{if(ticket===t)pollTimer=setTimeout(poll,4000);}
    };
    pollTimer=setTimeout(poll,online?3000:750);
  }
}
// Os avisos chegam mesmo com a aba em segundo plano. Atualizações concorrentes
// viram uma única releitura, sem trocar a conversa nem tocar no rascunho.
let stopLive,online=false,syncing=false,queued=false,alertTimer,dirty=false;
function alertTicket(row){
  const button=$('#another');
  button.dataset.open=row.ticket_id;
  button.innerHTML=`${icon('MessageCircle',17)}<b>${esc(person(row))}</b><span>Abrir conversa</span>${icon('ArrowRight',16)}`;
  button.hidden=false;
  clearTimeout(alertTimer);
  alertTimer=setTimeout(()=>button.hidden=true,10000);
}
function requestSync(event={}){
  if(event.id===ticket?.ticket_id&&event.kind==='nota_interna')dirty=true;
  if(!ticket||!health||health.token_required&&!sessionToken)return;
  if(syncing||busy){queued=true;return;}
  syncInbox();
}
async function syncInbox(){
  syncing=true;queued=false;
  const before=ticket,force=dirty;
  dirty=false;
  try{
    const next=await api('/v1/conversations');
    if(busy||ticket!==before){queued=true;return;}
    const other=next.find(r=>r.unread&&r.ticket_id!==before.ticket_id&&
      r.last_message_id!==rows.find(old=>old.ticket_id===r.ticket_id)?.last_message_id);
    if(other)alertTicket(other);
    if(JSON.stringify(rows)!==JSON.stringify(next)){rows=next;list();}
    const r=next.find(row=>row.ticket_id===before.ticket_id);
    if(!r)return;
    const last=before.messages.filter(m=>m.kind!=='note').at(-1);
    const incoming=r.last_message_id!==(last?.id||null);
    const read=r.unread&&!document.hidden&&!desk.hidden&&$('#thread').offsetWidth>0&&!$('dialog[open]');
    if(!force&&!read&&!incoming&&r.suggestion_version===before.suggestion_version&&r.suggestion_state===before.suggestion_state&&r.status===before.status&&r.resolved===before.resolved)return;
    const current=await (read?api(path('/read'),{}):api(path()));
    if(busy||ticket!==before){queued=true;return;}
    if(read)r.unread=false;
    if(current.resolved!==before.resolved)filter=current.resolved?'done':'open';
    if(force||incoming||current.messages.length!==before.messages.length||current.suggestion_version!==before.suggestion_version||current.suggestion_state!==before.suggestion_state||current.status!==before.status||current.resolved!==before.resolved){
      showTicket(current,{incoming:force||incoming||current.messages.length!==before.messages.length});
    }else list();
  }catch{/* A reconexão também atualiza a fila. */}
  finally{syncing=false;if(queued&&!busy)requestSync();}
}
function watchInbox(){
  stopLive?.();
  stopLive=listenDesk({
    url:'/v1/live',token:()=>sessionToken,onUpdate:requestSync,
    onStatus:ok=>{online=ok;},
    onAuth:()=>{sessionToken='';online=false;if(!$('#auth').open)$('#auth').showModal();}
  });
}
async function openTicket(id,opts={}){
  const t=await api('/v1/tickets/'+id+'/read',{});
  const r=rows.find(row=>row.ticket_id===id);
  if(r)r.unread=false;
  filter=t.resolved?'done':'open';
  setPage('desk');desk.dataset.mobile='thread';
  showTicket(t,{reload:true,bottom:true,...opts});
}
function drawMessages(){
  let html='';
  const items=ticket.messages;
  items.forEach((m,i)=>{
    const prev=items[i-1],next=items[i+1],incoming=m.kind==='customer',note=m.kind==='note';
    const newDay=!prev||!sameDay(m.created_at,prev.created_at);
    const start=newDay||m.kind!==prev.kind||new Date(m.created_at)-new Date(prev.created_at)>180000;
    const end=!next||next.kind!==m.kind||!sameDay(m.created_at,next.created_at)||new Date(next.created_at)-new Date(m.created_at)>180000;
    if(newDay)html+=`<div class="divider"><span>${dateStr(m.created_at)}</span></div>`;
    if(note){
      html+=`<div class="internal"><div>${icon('LockKeyhole',14)} Nota interna · Só para a equipe <time>${time(m.created_at)}</time></div><p>${esc(m.body)}</p></div>`;return;
    }
    html+=`<div class="line ${incoming?'in':'out'} ${start?'first':''} ${end?'end':''}">
      ${start?avatar(incoming?ticket:{portrait:8}):'<span class="avatar placeholder"></span>'}
      <div class="message">
        ${start?`<div class="sender"><b>${incoming?esc(person(ticket).split(' ')[0]):'Você'}</b><time>${time(m.created_at)}</time>${incoming?'':icon('CheckCheck',15)}</div>`:''}
        <div class="bubble">${esc(m.body)}</div>
      </div>
    </div>`;
  });
  $('#stream').innerHTML=html;
}
function composer(type){
  kind=type;
  each('[data-kind]',b=>b.setAttribute('aria-pressed',b.dataset.kind===type));
  $('#composer').classList.toggle('writingNote',kind==='note');
  reply.value=drafts.get(draftKey())||'';
  reply.placeholder=kind==='reply'?'Escreva uma resposta…':'Escreva uma nota visível apenas para a equipe…';
  $('#send').innerHTML=kind==='reply'?'Enviar '+icon('SendHorizontal',16):'Salvar nota '+icon('LockKeyhole',15);
  autosize();
}
function autosize(){
  reply.style.height='auto';reply.style.height=Math.min(Math.max(56,reply.scrollHeight),140)+'px';
}
function remember(){
  drafts.set(draftKey(),reply.value);autosize();
}
async function insert(value,replace=false){
  const stored=drafts.get(ticket.ticket_id+'|reply');
  if(replace&&stored?.trim()&&stored!==value&&!await confirmChoice('Substituir o rascunho?','Sua resposta em edição será substituída pela sugestão.'))return;
  desk.dataset.mobile='thread';
  if(replace){composer('reply');reply.value=value;}
  else reply.setRangeText(value,reply.selectionStart,reply.selectionEnd,'end');
  remember();reply.focus();reply.setSelectionRange(reply.selectionEnd,reply.selectionEnd);
}
async function send(incoming=false){
  const field=incoming?$('#incoming'):reply;
  const body=field.value.trim();
  if(!body){field.focus();return;}
  if(body.length>2500)throw Error('Reduza a mensagem para até 2.500 caracteres.');
  const msgKind=incoming?'customer':kind;
  const key=ticket.ticket_id+'|'+msgKind+'|'+body;
  if(field._key!==key){field._key=key;field._uuid=crypto.randomUUID();}
  field.readOnly=true;
  let t;
  try{t=await api(path('/messages'),{message_id:field._uuid,kind:msgKind,body});}
  finally{field.readOnly=false;}
  field._key='';field.value='';
  if(incoming)$('#customer').close();else drafts.delete(draftKey());
  if(incoming)t=await api(path('/read'),{});
  await updateList();showTicket(t,{bottom:true});
  if(msgKind==='note')notify('Nota interna salva.');
}

async function historyPage(){
  const rows=await api('/v1/tickets');
  $('#tickets').innerHTML=rows.length?rows.map(row=>`<button data-open="${esc(row.ticket_id)}" class="historyrow">
    <code>${esc(row.ticket_id)}</code><span class="tag ${stateLabel(row)[1]}">${stateLabel(row)[0]}</span>
    <span>${esc(row.engine)}</span><small>${when(row.created_at)}</small>${icon('ChevronRight',16)}</button>`).join(''):
    '<p class="pad">Ainda não há chamados nesta base.</p>';
}
async function library(){
  await system();chunks=await api('/v1/chunks');
  $('#counts').textContent=`${health.indexed} de ${health.eligible} trechos vigentes indexados. A próxima triagem indexa automaticamente as pendências.`;
  $('#library').innerHTML=chunks.map((c,i)=>`<details class="chunk"><summary>
    <div><b>${esc(c.section)}</b><small>${esc(c.doc)} · ${esc(c.chunk_id)}</small></div>
    <span class="tag ${!c.eligible?'':c.indexed?'green':'amber'}">${!c.eligible?'Fora de vigência':c.indexed?'Indexado':'Pendente'}</span>${icon('ChevronRight',16)}
    </summary><p>${esc(c.content)}</p><div class="actions"><small>Revisão ${c.revision} · Desde ${esc(c.effective_date)}</small>
    ${['chk_024','chk_109','chk_110','chk_111'].includes(c.chunk_id)?'':`<button class="link" data-edit="${i}">Editar</button>`}</div></details>`).join('');
}
function edit(c={}){
  $('#chunk').value=c.chunk_id||'';$('#doc').value=c.doc||'';$('#section').value=c.section||'';
  $('#content').value=c.content||'';$('#active').checked=c.active??true;
  $('#start').value=c.effective_date||new Date().toISOString().slice(0,10);
  $('#end').value=c.expires_at||'';
}
async function save(){
  const fields={doc:$('#doc').value,section:$('#section').value,content:$('#content').value,
    active:$('#active').checked,effective_date:$('#start').value,expires_at:$('#end').value||null};
  const id=$('#chunk').value;
  if(chunks.some(c=>c.chunk_id===id)&&!await confirmChoice('Atualizar trecho?',`A nova revisão de ${id} substitui a anterior na base ativa.`))return;
  await api('/v1/chunks/'+id,fields,'PUT');
  edit();await library();notify('Trecho salvo.');
}
function confirmChoice(title,text){
  $('#dialog-title').textContent=title;$('#dialog-text').textContent=text;
  const dialog=$('#confirm');dialog.returnValue='';dialog.showModal();
  return new Promise(resolve=>{dialog.onclose=()=>resolve(dialog.returnValue==='ok');});
}


function assistant(){
  const t=ticket;
  const local=t.engine==='extrativo-local',gemini=t.engine.startsWith('gemini-');
  $('.ai').textContent=local?'Local':gemini?'Gemini':'OpenAI';
  $('.ai').title=t.engine==='extrativo-local'?'Análise local, sem uso de créditos':t.engine;
  $('#peek').hidden=t.resolved;
  $('#peek').innerHTML=icon('Sparkles',17)+'<span><b>Copiloto</b>'+esc(generating(t)?'Gerando sugestão…':failed(t)?t.diagnosis:t.suggested_reply)+'</span>'+icon('ChevronRight',15);
  if(generating(t)||failed(t)){
    const waiting=generating(t);
    $('#result').innerHTML=`<div class="suggest">
      <div class="shead"><span class="${waiting?'spin':''}">${icon(waiting?'RefreshCw':'Sparkles',17)}</span>
      <h3>${waiting?'Gerando sugestão…':'Não foi possível gerar'}</h3></div>
      <p>${waiting?'Consultando o histórico da conversa e a base de conhecimento.':esc(t.diagnosis)}</p>
      ${waiting||t.resolved?'':'<button class="btn primary" data-action="refresh">Tentar novamente</button>'}</div>`;
    return;
  }
  const contextLabel=gemini&&t.citations.length&&t.status!=='approved'&&t.status!=='rejected'&&t.context_size?
    `<div class="contextLabel">${icon('History',14)}${t.context_size} ${t.context_size===1?'mensagem anterior considerada':'mensagens anteriores consideradas'}</div>`:'';
  const pending=!!t.proposed_action;
  const canRefresh=!t.resolved&&['blocked','abstained','answered','awaiting_approval'].includes(t.status);
  const status=statuses[t.status][0];
  const sources=t.citations.map(c=>`<details class="source">
    <summary>${icon('FileText',18)}<span>${esc(c.doc==='manual-integracao-v3.pdf'?'Manual de integração v3':c.doc)}<small>${esc(c.section)}</small></span>${icon('ChevronRight',15)}</summary>
    <div>${esc(c.content)}<small>${esc(c.doc)} · ${esc(c.chunk_id)}</small><small>Cosseno ${c.cosine} · BM25 ${c.bm25} · Score ${c.score}</small></div>
  </details>`).join('');
  $('#result').innerHTML=`
    <div class="suggest">
      <div class="shead">${icon('Sparkles',17)}<h3>Resposta sugerida</h3><span class="space"></span>
        ${canRefresh?`<button data-action="refresh" class="bare" title="Gerar nova sugestão" aria-label="Gerar nova sugestão">${icon('RefreshCw',16)}</button>`:''}
      </div>
      ${contextLabel}<p>${esc(t.suggested_reply)}</p>
      <div class="suggestActions">${!t.resolved?`<button class="btn primary" data-action="use">${icon('CornerDownLeft',16)}Usar resposta</button>`:''}
        <button class="btn copy" title="Copiar resposta" aria-label="Copiar resposta" data-action="copy">${icon('Copy',16)}${t.resolved?'Copiar':''}</button>
      </div>
    </div>
    <section class="refs"><h3>${icon('BookOpen',17)}${t.citations.length>1?'Fontes consultadas':'Fonte consultada'}</h3>
      ${sources||'<p>Não encontrei uma regra vigente que sustente a resposta. Revise o caso com a equipe.</p>'}
    </section>
    ${t.event_id&&t.intent==='reprocessamento_webhook'?`<section class="oper">
      <h3>${icon('Activity',17)}Diagnóstico</h3>
      <div class="facts">
        <div><span>Evento</span><code>${esc(t.event_id)}</code></div>
        <div><span>Entrega</span><b class="flag ${pending?'amber':t.receipt?'green':''}">${pending?'Não entregue':t.receipt?'Confirmada':t.status==='checking'?'Consultando':'Em revisão'}</b></div>
        ${t.receipt?`<div><span>Recibo</span><code>${esc(t.receipt)}</code></div>`:''}
      </div>
      ${pending?`<div class="actionbox">
        <div class="actTitle">${icon('Webhook',19)}<b>Reenviar webhook</b></div>
        <p>O destino evita duplicidades. O reenvio depende da sua aprovação.</p>
        <div class="decisions"><button class="btn" data-decision="reject">Rejeitar</button>
        <button class="btn okay" data-decision="approve">${icon('Check',15)}Aprovar</button></div>
      </div>`:`<p class="opinfo"><b>${status}</b> ${esc(t.diagnosis)}</p>`}
    </section>`:''}
    <div class="extras">
      <button class="drawer" data-action="audit">${icon('History',17)}Registro de operações${icon('ChevronRight',16)}</button>
      <button class="drawer" data-action="detail">${icon('Ticket',17)}Detalhes do chamado${icon('ChevronRight',16)}</button>
    </div>`;
}
function info(title,html){
  $('#inspect h2').textContent=title;$('#details').innerHTML=html;
  $('#inspect').showModal();
}
function about(){
  info('FDE Desk',`<p>Ambiente local de atendimento. Nenhuma mensagem sai para um cliente real. A consulta ao ERP e os reenvios são simulados.</p>
    <div class="facts"><div><span>Operadora</span><b>Luiza · Suporte</b></div><div><span>Motor</span><b>${esc(health.model)}</b></div>
    <div><span>pgvector</span><code>${esc(health.pgvector)}</code></div><div><span>Trechos indexados</span><b>${health.indexed} de ${health.eligible}</b></div></div>
    <p>Use o botão Tela do cliente para conversar em outra janela ou simule uma mensagem no menu de mais opções. Cada mensagem do cliente gera uma análise com até 12 mensagens anteriores e os trechos vigentes. Notas internas ficam de fora. Só você envia a resposta.</p>
    <p>Os seis exemplos iniciais usam o motor local. Com um provedor externo ativo, gerar sugestões, enviar dúvidas simuladas e indexar trechos pode consumir créditos.</p>
    <a href="/docs" target="_blank" rel="noopener">Documentação da API ↗</a>`);
}
function detail(){
  info('Detalhes do chamado',`<div class="facts">${[['ID',ticket.ticket_id],['Cliente',person(ticket)],['Empresa',ticket.company||'—'],['Evento',ticket.event_id||'—'],['Situação',ticket.resolved?'Resolvido':stateLabel(ticket)[0]],['Motor de análise',ticket.engine]].map(([k,v])=>`<div><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div>
    <h3>Orientação técnica</h3><p>${esc(ticket.draft_response||ticket.diagnosis)}</p>
    <details><summary>Resposta JSON ${icon('ChevronRight',16)}</summary><pre>${esc(JSON.stringify(ticket,null,2))}</pre></details>`);
}
function audit(){
  info('Registro de operações',ticket.audit.map(a=>`<div class="rowlog"><div><b>${esc(verbs[a.kind]||a.kind)}</b><small>${esc(a.actor)}</small></div><small>${when(a.created_at)}</small></div>`).join(''));
}
function prepare(){
  const i=$('#example').selectedIndex;
  $('#ticket').value='TCK-'+crypto.randomUUID().slice(0,8).toUpperCase();
  $('#event').value='';$('#event').placeholder=i<4?'Criar no simulador':'Sem evento';
  $('#message').value=questions[i];
}
async function createTicket(){
  const i=$('#example').selectedIndex;
  if(i<4&&!$('#event').value.trim())$('#event').value=(await api('/v1/sandbox/events',{scenario:eventTypes[i]})).event_id;
  const payload={ticket_id:$('#ticket').value.trim(),message:$('#message').value.trim(),
    customer_name:$('#contact').value.trim(),company:$('#business').value.trim(),event_id:$('#event').value.trim()||null};
  const t=await api('/v1/tickets',payload);
  $('#create').close();$('#find').value='';filter=t.resolved?'done':'open';setPage('desk');
  desk.dataset.mobile='thread';await updateList();showTicket(t,{bottom:true});await system();
}
async function resolve(){
  if(!ticket.resolved&&['checking','awaiting_approval'].includes(ticket.status)){
    desk.dataset.mobile='copilot';desk.classList.remove('hiddenAI');
    $('.actionbox')?.scrollIntoView({block:'nearest'});notify('Conclua a análise e decida sobre o reenvio antes de resolver.');return;
  }
  const t=await api(path('/state'),{resolved:!ticket.resolved});
  filter=t.resolved?'done':'open';$('#find').value='';
  await updateList();showTicket(t,{reload:true});
  notify(t.resolved?'Atendimento resolvido.':'Atendimento reaberto.');
}
async function choose(action){
  const ok=action==='approve';
  if(!await confirmChoice(ok?'Aprovar reenvio?':'Rejeitar reenvio?',ok?
    `A API vai revalidar a entrega do evento ${ticket.event_id} antes de reenviar ao destino simulado. A resposta ao cliente continua sob sua revisão.`:
    'O evento ficará sem reenvio. Você poderá continuar a conversa.'))return;
  const old=ticket.suggested_reply;
  const t=await api(path('/decision'),{decision:action});
  if(drafts.get(t.ticket_id+'|reply')===old){
    drafts.set(t.ticket_id+'|reply',t.suggested_reply);
    if(kind==='reply')composer(kind);
  }
  showTicket(t);
  notify(statuses[t.status][0]+'. Revise a sugestão atualizada.');
}
async function refresh(){
  if(health.provider!=='local'&&!await confirmChoice('Gerar nova sugestão?','A consulta ao serviço '+providerName()+' pode consumir créditos.'))return;
  const el=$('[data-action="refresh"]');
  el.classList.add('spin');
  try{showTicket(await api(path('/suggestion'),{}));if(!generating(ticket))notify('Sugestão recalculada com as fontes vigentes.');}
  finally{el.classList.remove('spin');}
}
async function index(){
  if(health.provider!=='local'&&!await confirmChoice('Indexar com '+providerName()+'?','Enviar trechos pendentes para a API pode consumir créditos.'))return;
  const data=await api('/v1/index',{});await library();notify(`${data.indexed_now} trecho(s) indexado(s).`);
}


const actions={
  refreshReport:updateList,
  incident(){
    if(!ticket||!incidents())throw Error('Aguarde a central de incidentes carregar.');
    const texto=ticket.messages.filter(m=>m.kind==='customer').map(m=>m.body).join('\n').slice(-4000);
    setPage('incidents');
    incidents().abrir({origem:ticket.ticket_id,empresa:ticket.company,texto});
  },
  async logout(){
    await api('/v1/session/logout',{});
    stopLive?.();
    sessionStorage.removeItem('active-conversation');
    location.replace('/');
  },
  async copy(){await navigator.clipboard.writeText(ticket.suggested_reply);notify('Resposta copiada.');},
  async reload(){await updateList();if(ticket)showTicket(await api(path()),{reload:true});await system();notify('Conversas atualizadas.');},
  new(){ $('#request').reset();prepare();$('#create').showModal();},
  incoming(){ $('#simulate').reset();$('#customer').showModal();},
  use(){return insert(ticket.suggested_reply,true);},
  hide(){desk.classList.add('hiddenAI');desk.dataset.mobile='thread';},
  copilot(){desk.classList.remove('hiddenAI');desk.dataset.mobile=matchMedia('(max-width:740px)').matches?'copilot':'thread';},
  inbox(){desk.dataset.mobile='inbox';$('#find').focus();},
  clearsearch(){resetSearch();list();},
  clear(){edit();},
  history:historyPage,refresh,resolve,index,about,detail,audit
};
const snippets=['Olá! Como posso ajudar?','Vou conferir essa informação. Só um momento, por favor.','Pode me passar o número do pedido?','Posso ajudar em mais alguma coisa?'];
$('#emoji').innerHTML=['👋','😊','🙏','👍','✅','💙','🙌','🙂'].map(v=>`<button data-text="${v}">${v}</button>`).join('');
$('#shortcuts').innerHTML=snippets.map(s=>`<button data-text="${s}">${s}</button>`).join('');
each('.menu',pop=>{
  pop.addEventListener('beforetoggle',e=>{
    if(e.newState==='open'){
      const box=$(`[popovertarget="${pop.id}"]`).getBoundingClientRect();
      const up=pop.id!=='more';
      pop.style.top=up?'auto':box.bottom+6+'px';pop.style.bottom=up?window.innerHeight-box.top+6+'px':'auto';
      pop.style.left=up?Math.max(10,Math.min(box.left,window.innerWidth-320))+'px':'auto';
      pop.style.right=up?'auto':Math.max(10,window.innerWidth-box.right)+'px';
    }
  });
});
document.addEventListener('click',event=>{
  const b=event.target.closest('button');if(!b)return;
  if(b.hasAttribute('data-close')){b.closest('dialog').close();return;}
  if(b.closest('dialog'))return;
  b.closest('[popover]')?.hidePopover();
  const d=b.dataset;
  if(d.view)run(()=>showPage(d.view));
  if(d.action)run(actions[d.action]);
  if(d.decision)run(()=>choose(d.decision));
  if(d.open)run(()=>openTicket(d.open));
  if(d.queue){
    resetSearch();
    filter=d.queue;
    $('#subset').value=d.subset;
    setPage('desk');
    desk.dataset.mobile='inbox';
    list();
  }
  if(d.filter){filter=d.filter;$('#subset').value='all';list();}
  if(d.edit){edit(chunks[+d.edit]);$('#chunk').focus();}
  if(d.kind){composer(d.kind);reply.focus();}
  if(d.text)run(()=>insert(d.text));
});
function bind(form,action){
  $(form).onsubmit=e=>{e.preventDefault();run(action);};
}
bind('#request',createTicket);bind('#composer',()=>send());bind('#simulate',()=>send(true));bind('#manual',save);
$('#subset').onchange=$('#order').onchange=list;
$('#auth').oncancel=e=>e.preventDefault();
bind('#login',async()=>{
  const key=$('#token').value;
  $('#token').value='';
  $('#loginError').textContent='';
  try{
    const data=await api('/v1/session',{},'POST',key);
    sessionToken=data.session;
  }catch(error){
    $('#loginError').textContent=error.message;
    $('#token').focus();
    return;
  }
  $('#auth').close();
  await start();
});
$('#find').oninput=list;
$('#example').onchange=prepare;
reply.oninput=remember;
reply.onkeydown=e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();$('#composer').requestSubmit();}};
window.addEventListener('resize',()=>{if(ticket)autosize();each(':popover-open',el=>el.hidePopover());});
matchMedia('(max-width:740px)').addEventListener('change',()=>{desk.dataset.mobile='thread';});
async function start(){
  await system();if($('#auth').open)return;
  $('#logout').hidden=!health.token_required;
  rows=await api('/v1/sandbox/inbox',{});
  const requested=new URLSearchParams(location.search).get('conversa');
  const current=rows.find(x=>x.ticket_id===requested)||rows.find(x=>x.ticket_id===sessionStorage.getItem('active-conversation'))||rows.find(r=>!r.resolved)||rows[0];
  if(current)await openTicket(current.ticket_id);
  await system();watchInbox();
  if(location.hash==='#incidentes')showPage('incidents');
}
followDemo(id=>{
  if(!ticket)return false;
  if(ticket.ticket_id!==id)run(async()=>{await updateList();await openTicket(id);});
  return true;
},()=>{requestSync();$('#stream').scrollTop=$('#stream').scrollHeight;});
edit();run(start);
setInterval(()=>{if(!document.hidden)requestSync();},15000);
setInterval(()=>{if(!online&&!document.hidden)requestSync();},2500);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)requestSync();});
window.navegar=id=>run(()=>showPage(id));
