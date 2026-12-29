'use strict';
// Motor da demonstração pública. Não depende de servidor, credenciais ou serviços externos.
window.FDE=(()=>{
  const KEY='fde-desk:pages:v1';
  const {examples,sources}=window.FDE_EXAMPLES;
  const now=()=>new Date().toISOString();
  const fail=message=>{throw Error(message);};
  const identifier=id=>/^[\w-]{3,60}$/.test(id)||fail('Confira o identificador.');
  const normal=text=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const stop=new Set('as os de do da dos das um uma que se em com para no na por eu como ao meu minha este esse esta essa isso podem pode posso preciso favor qual foi mais tem me erro codigo http falha fazer pelo pela sobre voce voces tenho quero consigo gostaria onde consigo qual devo consigo como antes depois'.split(' '));
  const terms=text=>(normal(text).match(/[a-z0-9_]+/g)||[]).filter(t=>t.length>1&&!stop.has(t));
  // Mesmas regras de mascaramento de app/ai.py.
  const secret=/[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)(?:\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}|\d{3}\.?\d{3}\.?\d{3}-?\d{2})(?!\d)|(?<!\d)(?:\+?55\s*)?\(?\d{2}\)?[\s.-]*9?\d{4}[\s.-]?\d{4}(?!\d)|(?:AIza|sk-|Bearer\s+)[\w-]{15,}/gi;
  const label=/(?:\bpedido|\border(?:_id)?|\btimestamp|\bevento|\bprotocolo)[\s"':=#]*$/i;
  function checkDigits(n){
    const size=n.length;
    if((size!==11&&size!==14)||new Set(n).size===1)return false;
    return [size-2,size-1].every(end=>{
      let sum=0;
      for(let i=0;i<end;i++)sum+=n[i]*(size===11?end+1-i:(end-1-i)%8+2);
      return +n[end]===(sum%11<2?0:11-sum%11);
    });
  }
  const luhn=n=>[...n].reverse().reduce((sum,d,i)=>{const v=d*(i%2?2:1);return sum+(v>9?v-9:v);},0)%10===0;
  const clean=text=>String(text||'').trim()
    .replace(/(?<!\d)[3-6](?:[ -]?\d){12,18}(?!\d)/g,m=>luhn(m.replace(/\D/g,''))?'[DADO_REMOVIDO]':m)
    .replace(secret,(m,at,all)=>/^\d+$/.test(m)&&label.test(all.slice(0,at))&&!checkDigits(m)?m:'[DADO_REMOVIDO]');
  const uid=()=>crypto.randomUUID().replaceAll('-','').slice(0,12);
  const eligible=c=>c.active&&c.effective_date<=now().slice(0,10)&&(!c.expires_at||c.expires_at>now().slice(0,10));
  const money=/\b(credit|contrat|cobranc|financeir|descont|estorn|reembols|fatur|multa|refund|ressarci|sla\b)/;
  const financial=q=>money.test(q)||(/\b(pagament|praz)/.test(q)&&!/\b(webhooks?|err_\d+)\b/.test(q));
  const negatedRetry=/\b(?:nao|nunca|sem|evit\w*|cancel\w*)\s+(?:(?:quero|queremos|desejo|gostaria|preciso|precisa|precisamos|deve\w*|pode\w*|vamos|faca\w*|fazer|faz|e|para|que|se|o|a|de|um|mais|novo)\s+){0,4}(?:reenvi|reprocess|retentativ|retry)/;
  function counts(words){
    const map=new Map();
    words.forEach(w=>map.set(w,(map.get(w)||0)+1));
    return map;
  }
  // Cosseno de vetores de contagens e BM25 sobre os trechos vigentes.
  function rank(state,question,history){
    const q=normal(question);
    const explicit=/\b(err_\d+|[45]\d\d|webhooks?|idempoten\w*)\b/.test(q);
    const follow=/\b(isso|essa|esse|esses|nesse|essa|ele|ela|agora|depois|entao|qual campo|como corrijo|como corrigir|resolver|tentar|como faco|o que fazer|preencher|novamente|mesm[ao]|nes[st]a)\b/.test(q);
    const context=!explicit&&follow?history.slice(-4).map(m=>m.body.slice(-350)).join(' ').slice(-950):'';
    const text=q+' '+context;
    const query=counts(terms(text));
    const codes=q.match(/\berr_\d+\b/g)||[];
    const docs=state.chunks.filter(eligible).map(c=>{
      const words=terms(c.section+' '+c.content);
      return {c,v:counts(words),n:words.length};
    });
    const norm=v=>Math.hypot(...v.values())||1;
    const avg=docs.reduce((s,d)=>s+d.n,0)/docs.length||1;
    const results=[];
    for(const {c,v,n} of docs){
      if(codes.some(code=>!v.has(code)))continue;
      let dot=0,bm=0;
      for(const [word,amount] of query){
        const freq=v.get(word)||0;
        if(!freq)continue;
        dot+=freq*amount;
        const hits=docs.filter(d=>d.v.has(word)).length;
        const idf=Math.log(1+(docs.length-hits+.5)/(hits+.5));
        bm+=idf*freq*2.2/(freq+1.2*(.25+.75*n/avg));
      }
      const cos=dot/(norm(query)*norm(v));
      if(bm<.30)continue;
      const score=.6*cos+.4*bm/(1+bm);
      results.push({...c,cosine:+cos.toFixed(4),bm25:+bm.toFixed(4),score:+score.toFixed(4)});
    }
    return results.sort((a,b)=>b.score-a.score)[0];
  }
  function log(t,kind,actor='sistema',details={}){
    t.audit.push({id:t.audit.length+1,kind,actor,details,created_at:now()});
  }
  function delivery(t,event){
    const name=t.customer_name.split(' ')[0];
    const order=t.messages.filter(m=>m.kind==='customer').map(m=>m.body).join(' ').match(/pedido\s*#?(\d{1,8})/i);
    const ref=order?' do pedido #'+order[1]:'';
    t.receipt=event?.receipt||null;
    t.proposed_action=null;
    t.status='blocked';
    if(!event){
      t.diagnosis='Informe o evento em um novo atendimento para consultar o destino.';
      t.suggested_reply=`${name}, pode informar o identificador do evento para verificarmos a entrega?`;
    }else if(event.state==='delivered'){
      t.diagnosis='O destino já confirmou o evento. Não repetir o envio.';
      t.suggested_reply=`${name}, o destino já confirmou o recebimento do webhook${ref}. Pode atualizar a página e conferir?`;
    }else if(event.state==='missing'&&event.dedup){
      t.status='awaiting_approval';
      t.diagnosis='Ausência de entrega confirmada. O destino reconhece a chave original.';
      t.proposed_action={tool:'trigger_webhook_retry',requires_human_approval:true,
        params:{event_id:t.event_id,idempotency_key:'retry-'+t.ticket_id}};
      t.suggested_reply=`${name}, verifiquei que o webhook${ref} não chegou ao destino. O reenvio aguarda aprovação. Aviso assim que a entrega for confirmada.`;
    }else{
      t.diagnosis=event.state==='timeout'?'O ERP está indisponível. Entrega incerta.':'O destino não garante deduplicação.';
      t.suggested_reply=`${name}, precisamos verificar a integração antes de tentar novamente para evitar duplicidade.`;
    }
    log(t,'consulta_erp','erp_sandbox',{status:t.status});
  }
  function analyze(state,t){
    const all=t.messages.filter(m=>m.kind!=='note');
    const pos=all.findLastIndex(m=>m.kind==='customer');
    const history=all.slice(Math.max(0,pos-12),pos);
    const question=all[pos].body, q=normal(question);
    const name=t.customer_name.split(' ')[0];
    const source=financial(q)?null:rank(state,question,history);
    const code=source?.chunk_id;
    t.status=source?'answered':'abstained';
    t.intent=financial(q)?'revisao_financeira':'consulta_documental';
    t.citations=source?[source]:[];
    t.draft_response=source?.content||'Sem evidência suficiente para orientar. Encaminhe para revisão.';
    t.diagnosis=source?'Orientação baseada no manual vigente.':'Revisão humana necessária.';
    t.proposed_action=null;t.receipt=null;
    t.context_size=history.length;t.suggestion_version++;
    const retry=/\b(reenvi|retry|reprocess|retentativ|tentar de novo)/.test(q)&&!negatedRetry.test(q);
    if(code==='chk_109'&&retry){
      t.intent='reprocessamento_webhook';
      delivery(t,state.events.find(e=>e.id===t.event_id));
    }else if(code==='chk_110'){
      t.suggested_reply=/campo|onde|preench/.test(q)
        ?`${name}, confira o campo order_id no corpo do evento. Ele deve conter o identificador do pedido. Corrija esse dado na origem antes de publicar o evento novamente.`
        :`${name}, o erro ERR_4022 indica que faltou o identificador do pedido. Confira se o campo order_id está preenchido antes de publicar o evento novamente.`;
    }else if(code==='chk_111'){
      t.suggested_reply=`${name}, o erro 409 ocorre quando a mesma chave é usada com dados diferentes. Preserve a publicação original e compare as duas versões do pedido antes de prosseguir.`;
    }else if(code==='chk_109'){
      t.suggested_reply=`${name}, em caso de erro 504, primeiro precisamos verificar se o destino recebeu o evento. Um novo envio exige confirmação de que ele não chegou e proteção contra duplicidade.`;
    }else if(source){
      t.suggested_reply=source.content.slice(0,2300);
    }else{
      t.suggested_reply=financial(q)
        ?`${name}, preciso confirmar essa condição com a equipe financeira. Posso encaminhar a solicitação para análise?`
        :`${name}, preciso conferir essa informação com a equipe. Você pode detalhar o que aconteceu e informar a mensagem de erro, se houver?`;
    }
    log(t,t.suggestion_version===1?'triagem':'nova_analise','sistema',{chunks:t.citations.map(c=>c.chunk_id)});
  }
  function decide(state,t,decision){
    const approved=decision==='approve';
    if(t.status===(approved?'approved':'rejected'))return;
    if(!t.proposed_action||t.resolved)fail('Não há reenvio pendente.');
    const event=state.events.find(e=>e.id===t.event_id);
    const valid=event?.state==='missing'&&event.dedup&&t.citations.some(ref=>ref.chunk_id==='chk_109'&&
      state.chunks.some(c=>eligible(c)&&c.chunk_id===ref.chunk_id&&ref.revision===c.revision));
    t.proposed_action=null;
    if(!approved){
      t.status='rejected';t.diagnosis='A equipe rejeitou o reenvio.';
      t.suggested_reply='Não realizamos um novo envio. Vamos conferir a integração antes de prosseguir.';
      log(t,'rejeicao','analista_local');
    }else if(!valid){
      t.status='invalidated';t.diagnosis='Evento ou fonte alterada. Operação bloqueada.';
      t.suggested_reply='Precisamos conferir o estado do evento antes de tentar novamente.';
      log(t,'proposta_invalidada');
    }else{
      event.state='delivered';t.receipt=event.receipt='rcp_'+uid();
      t.status='approved';t.diagnosis='O destino simulado confirmou a entrega.';
      t.suggested_reply=`${t.customer_name.split(' ')[0]}, o webhook foi reenviado e o destino confirmou o recebimento. Pode verificar se a atualização já aparece para você?`;
      log(t,'aprovacao','analista_local');log(t,'recibo','erp_sandbox',{receipt:t.receipt});
    }
  }
  function addEvent(state,scenario,id='evt_'+uid()){
    state.events.push({id,state:scenario==='no_dedup'?'missing':scenario,dedup:scenario!=='no_dedup',
      receipt:scenario==='delivered'?'rcp_'+uid():null});
    return id;
  }
  function create(state,data,portrait=null,age=0,lines=null){
    identifier(data.ticket_id);
    const message=clean(data.message);
    const old=state.tickets.find(t=>t.ticket_id===data.ticket_id);
    if(old){
      if(old.message!==message||old.event_id!==(data.event_id||null))fail('ID já utilizado por outro chamado.');
      return old;
    }
    if(!message)fail('Informe uma mensagem.');
    if(data.event_id&&!state.events.some(e=>e.id===data.event_id))fail('Evento não cadastrado no simulador.');
    const t={ticket_id:data.ticket_id,customer_name:clean(data.customer_name)||'Cliente',company:clean(data.company),
      portrait,event_id:data.event_id||null,message,engine:'extrativo-local',suggestion_state:'ready',
      suggestion_version:0,resolved:false,unread:portrait===null||[1,2,3].includes(portrait),audit:[]};
    const chat=lines||[['customer',message]];
    t.messages=chat.map(([kind,body],i)=>({id:++state.seq,message_id:'init_'+i,kind,body,
      created_at:new Date(Date.now()-(age+chat.length-1-i)*60000).toISOString()}));
    t.created_at=t.messages[0].created_at;
    state.tickets.push(t);
    analyze(state,t);
    return t;
  }
  function initial(){
    const state={seq:0,tickets:[],events:[],chunks:sources.map(([chunk_id,doc,section,content,active])=>({
      chunk_id,doc,section,content,active,revision:1,indexed:active,effective_date:'2024-01-01',expires_at:null
    }))};
    ['missing','timeout','delivered','no_dedup'].forEach((v,i)=>addEvent(state,v,'evt_772'+(i+1)+'abcd'[i]));
    examples.forEach(([customer_name,company,scenario,age,lines],i)=>{
      const event_id=scenario?addEvent(state,scenario,'evt_chat_0'+(i+1)):null;
      const message=lines.filter(([kind])=>kind==='customer').map(([,body])=>body).join(' ');
      create(state,{ticket_id:'ATD-'+(98412-i),customer_name,company,message,event_id},i,age,lines);
    });
    return state;
  }
  const summary=({customer_name,company,portrait,ticket_id,resolved})=>({customer_name,company,portrait,ticket_id,resolved});
  const publicView=t=>({...summary(t),messages:t.messages.filter(m=>m.kind!=='note').map(({id,kind,body,created_at})=>({id,kind,body,created_at}))});
  function inbox(state){
    return state.tickets.map(t=>{
      const m=t.messages.findLast(m=>m.kind!=='note');
      return {...summary(t),kind:m.kind,preview:m.body,updated:m.created_at,unread:t.unread,
        last_message_id:m.id,status:t.status,suggestion_state:t.suggestion_state,suggestion_version:t.suggestion_version};
    }).sort((a,b)=>b.updated.localeCompare(a.updated));
  }
  function append(state,t,body){
    const text=clean(body.body);
    if(!text||text.length>2500)fail('Informe uma mensagem de até 2.500 caracteres.');
    const old=t.messages.find(m=>m.message_id===body.message_id);
    if(old){
      if(old.kind!==body.kind||old.body!==text)fail('Identificador de mensagem já usado.');
      return;
    }
    if(t.resolved)fail('O atendimento foi encerrado.');
    const kind=body.kind;
    t.messages.push({id:++state.seq,message_id:body.message_id,body:text,kind,created_at:now()});
    log(t,{customer:'mensagem_cliente',reply:'resposta_local',note:'nota_interna'}[kind],
      kind==='customer'?'cliente_simulado':'analista_local');
    if(kind==='customer'){t.unread=true;analyze(state,t);}
  }
  function route(state,url,body){
    const pub=url.startsWith('/v1/simulator/');
    const path=url.replace('/v1/simulator/conversations','/v1/tickets');
    const docs=state.chunks.map(c=>({...c,eligible:eligible(c)}));
    if(url==='/health')return {provider:'local',configured:true,model:'extrativo-local',eligible:docs.filter(c=>c.eligible).length,indexed:docs.filter(c=>c.eligible&&c.indexed).length};
    if(url==='/v1/chunks')return docs;
    if(url.startsWith('/v1/chunks/')){
      const chunk_id=url.split('/').pop();
      identifier(chunk_id);
      if(sources.some(r=>r[0]===chunk_id))fail('Trecho reservado.');
      if(body.expires_at&&body.expires_at<=body.effective_date)fail('A data final precisa ser posterior à inicial.');
      const old=state.chunks.find(c=>c.chunk_id===chunk_id);
      const c={chunk_id,...body,content:clean(body.content),indexed:false,revision:(old?.revision||0)+1};
      if(old)Object.assign(old,c);else state.chunks.push(c);
      return c;
    }
    if(url==='/v1/index'){
      const pending=state.chunks.filter(c=>eligible(c)&&!c.indexed);
      pending.forEach(c=>c.indexed=true);
      return {indexed_now:pending.length};
    }
    if(url==='/v1/sandbox/events')return {event_id:addEvent(state,body.scenario)};
    if(url==='/v1/conversations'||url==='/v1/sandbox/inbox')return inbox(state);
    if(url==='/v1/simulator/start')return {provider:'local',conversations:inbox(state).map(summary)};
    if(path==='/v1/tickets'){
      if(body){
        const t=create(state,body);
        return pub?publicView(t):t;
      }
      return pub?inbox(state).map(summary):state.tickets.slice().sort((a,b)=>b.created_at.localeCompare(a.created_at)).slice(0,30);
    }
    const [, , ,id,op]=path.split('/');
    const t=state.tickets.find(item=>item.ticket_id===id);
    if(!t)fail('Atendimento indisponível. Volte à demonstração.');
    if(op==='read')t.unread=false;
    if(op==='messages')append(state,t,pub?{...body,kind:'customer'}:body);
    if(op==='suggestion')analyze(state,t);
    if(op==='decision')decide(state,t,body.decision);
    if(op==='state'&&t.resolved!==body.resolved){
      if(t.proposed_action)fail('Decida sobre o reenvio antes de encerrar.');
      t.resolved=body.resolved;
      log(t,t.resolved?'resolvido':'reaberto','analista_local');
    }
    return pub?publicView(t):t;
  }
  function request(url,body){
    function process(){
      const old=localStorage.getItem(KEY);
      const state=old?JSON.parse(old):initial();
      const result=route(state,url,body);
      if(!old||body){
        const value=JSON.stringify(state);
        if(value!==old){
          try{localStorage.setItem(KEY,value);}
          catch{fail('O espaço local acabou. Reinicie a demonstração para liberar espaço.');}
        }
      }
      return result;
    }
    return navigator.locks?navigator.locks.request(KEY,process):Promise.resolve().then(process);
  }
  function listen({onUpdate,onStatus}){
    const changed=e=>{
      if(e.key!==KEY)return;
      if(!e.newValue){location.replace(location.pathname);return;}
      onUpdate({});
    };
    window.addEventListener('storage',changed);
    onStatus?.(true);
    onUpdate({});
    return ()=>window.removeEventListener('storage',changed);
  }
  function example(t){
    const button=document.getElementById('sample');
    const suggestions=[
      'O webhook pode ser reenviado com segurança?',
      'Qual campo eu preciso corrigir?',
      'Posso receber um reembolso?',
      'É seguro reenviar o webhook agora?',
      'Como evito o erro 409?',
      'Podem reenviar o webhook?'
    ];
    const text=t.portrait==null?'O que significa o erro ERR_4022?':suggestions[t.portrait];
    button.hidden=t.resolved||t.messages.some(m=>m.body===text);
    button.textContent=text;
    button.title='Inserir pergunta de exemplo';
    button.onclick=()=>{
      const field=document.getElementById('text');
      if(field.value.trim()&&!confirm('Substituir o texto em edição pela pergunta de exemplo?'))return;
      field.value=text;field.dispatchEvent(new Event('input'));field.focus();
    };
  }
  return {request,listen,example,session:{
    getItem:key=>sessionStorage.getItem(KEY+':'+key),
    setItem:(key,value)=>sessionStorage.setItem(KEY+':'+key,value)
  }};
})();
