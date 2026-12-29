// Motor puro compartilhado pelo laboratório e pelo servidor local.
export const clientes = {
  Alfa: {sistema:'ERP 8.4', ambiente:'Produção', sla:30, detalhe:'Faturamento centralizado. Reenvio exige aprovação.'},
  Brisa: {sistema:'Portal 3.1', ambiente:'Homologação', sla:120, detalhe:'Base de testes. Sem acesso à produção.'}
}
export const pessoas = {
  Lia:{papel:'N1',escopo:['Alfa']}, Rui:{papel:'N2',escopo:['Alfa','Brisa']},
  Bia:{papel:'Gestão',escopo:['Alfa','Brisa']}, Ivo:{papel:'Auditoria',escopo:['Alfa']}
}
// A conta de demonstração identifica a empresa, sem misturar os históricos.
const conta = t => t.origem ? t.empresa || t.origem : t.cliente
const suporte = 'Atendimento'
clientes[suporte]={sistema:'Suporte',ambiente:'Simulação',detalhe:'Confirme o impacto com o cliente antes de agir.'}
for(const pessoa of Object.values(pessoas))pessoa.escopo.push(suporte)
const base = [
  ['RB-31 v1','Runbook',suporte,'ERP','Todos','Confira o identificador e a confirmação do destino. Não repita uma entrega já confirmada.'],
  ['RB-32 v1','Runbook',suporte,'Acesso','Todos','Confirme horário, ambiente e expiração da sessão. Nunca peça uma senha.'],
  ['POL-12 v3','Política','*','*','Todos','Ação operacional exige gestão e solicitante distintos. Registre a justificativa.'],
  ['RB-04 v2','Runbook','Alfa','ERP','Todos','Verifique o status do integrador e o recibo fiscal. Se já houver recibo, não reenvie.'],
  ['INC-098 v1','Resolução','Alfa','ERP','Todos','Em caso semelhante a fila voltou após recuperação do integrador. Confirme a emissão antes de concluir.'],
  ['RB-08 v1','Runbook','Alfa','ERP','Técnico','Compare os identificadores de correlação na fila e no ERP. Interrompa se houver duplicidade.'],
  ['RB-21 v4','Runbook','Brisa','Acesso','Todos','Confira a validade da sessão de teste e o perfil no portal. Não solicite a senha.'],
  ['INC-091 v1','Resolução','Brisa','Acesso','Todos','A equipe renovou a sessão de homologação e confirmou o acesso.']
]
export const modelos = {
  ERP:'Faturamento paralisado. Notas sem transmissão.\nHTTP 504 Gateway Timeout',
  Acesso:'Portal não abre após o login.\nHTTP 401 Unauthorized',
  Livre:''
}
export function limpar(texto){
  return texto.replace(/(authorization|senha|password|token|api[_-]?key)\s*[:=]\s*[^\n]*/gi,'$1=[oculto]')
    .replace(/Bearer\s+\S+/gi,'Bearer [oculto]').replace(/[\w.+-]+@[\w.-]+/g,'[e-mail]').trim()
}
function analisar(t, papel, historico){
  const erp=/\b504\b|gateway timeout/i.test(t.texto)
  const acesso=/\b401\b|unauthorized/i.test(t.texto)
  const tema=erp!==acesso?(erp?'ERP':'Acesso'):'Revisão'
  const impacto=t.texto.split(/[.!?\n]/).some(frase=>
    !/\b(não|nunca|sem)\b/i.test(frase)&&/faturamento paralisado|produção indisponível para todos/i.test(frase))
  const critico=t.cliente!=='Brisa'&&impacto
  const tecnico=['N2','Gestão'].includes(papel)
  const fontes=base.filter(([, ,c,assunto,nivel])=>
    (c==='*'||c===t.cliente) && (nivel==='Todos'||tecnico) && (assunto==='*'||tema===assunto))
    .map(([id,tipo,,, ,texto])=>({id,tipo,texto}))
  const conhecido=fontes.some(f=>f.tipo==='Runbook')
  if(conhecido){
    const anterior=historico.find(r=>r.cliente===t.cliente&&conta(r)===conta(t)&&r.id!==t.id&&r.estado==='Resolvido'&&r.tema===tema)
    if(anterior)fontes.push({id:anterior.id,tipo:'Resolução local',texto:anterior.resumo})
  }
  return {tema,fontes,prioridade:critico?'P1':conhecido?'P2':'P3',
    motivo:critico?'Impacto amplo em produção':conhecido?'Sinal coberto por runbook':'Impacto a confirmar',
    hipotese:!conhecido?'Sem procedimento compatível. Confirme o horário, o sistema e a abrangência com o cliente.':
      erp?'Possível demora do integrador. Confirme se o destino já processou a operação.':'Sessão possivelmente inválida. Confirme ambiente e horário do último acesso.',
    equipe:!conhecido?'Triagem humana':erp?'Sustentação ERP':'Identidade e acesso',
    proposta:conhecido?(erp?(t.origem?'Conferir entrega no integrador':'Reprocessar uma nota sem recibo'):(t.origem?'Verificar sessão de acesso':'Renovar sessão de teste')):null}
}
const fluxo={
  Escalonar:['N1',['Aberto'],'Escalonado'],
  Solicitar:['N2',['Aberto','Escalonado','Recusado'],'Em aprovação'],
  Aprovar:['Gestão',['Em aprovação'],'Aprovado'],
  Recusar:['Gestão',['Em aprovação'],'Recusado'],
  Simular:['N2',['Aprovado'],'Simulado'],
  Resolver:['N2',['Aberto','Escalonado','Recusado','Simulado'],'Resolvido']
}
function permitidas(t,nome,analise){
  return Object.keys(fluxo).filter(a=>{
    const [papel,estados]=fluxo[a]
    if(pessoas[nome].papel!==papel||!estados.includes(t.estado))return false
    if(['Aprovar','Recusar'].includes(a)&&nome===t.solicitante)return false
    return a!=='Solicitar'||analise.proposta
  })
}
function registrar(db,nome,t,acao,nota,fontes=[]){
  db.eventos.unshift({numero:db.eventos.length+1,quando:new Date().toISOString(),nome,
    cliente:t?.cliente,id:t?.id,acao,nota,fontes})
}
export function executar(db,nome,pedido){
  const {papel,escopo}=pessoas[nome]
  const {acao,id,cliente}=pedido
  const t=db.tickets.find(r=>r.id===id)
  function negar(mensagem){
    const tentativa=acao==='Criar'||Object.hasOwn(fluxo,acao)?acao:'Desconhecida'
    registrar(db,nome,t&&escopo.includes(t.cliente)?t:null,'Negado',tentativa+' · '+mensagem)
    return {erro:mensagem}
  }
  const texto=limpar(String(pedido.texto||'').slice(0,4000))
  if(acao==='Criar'){
    if(!['N1','N2'].includes(papel)||!escopo.includes(cliente))return negar('Cliente ou perfil sem acesso.')
    if(!texto)return negar('Informe a descrição.')
    const novo={id:'INC-'+(142+db.tickets.length),cliente,texto,estado:'Aberto',inicio:new Date().toISOString()}
    if(cliente===suporte){
      if(!/^[a-zA-Z0-9_-]{3,60}$/.test(String(pedido.origem||'')))return negar('Selecione uma conversa.')
      novo.origem=String(pedido.origem)
      novo.empresa=limpar(String(pedido.empresa||'').slice(0,80))
      if(db.tickets.some(r=>r.origem===novo.origem&&r.estado!=='Resolvido'))return negar('Já existe incidente aberto para esta conversa.')
    }
    const a=analisar(novo,papel,db.tickets)
    novo.tema=a.tema
    db.tickets.unshift(novo)
    registrar(db,nome,novo,'Criar',[novo.origem||cliente,a.prioridade,a.motivo,'Regras v1'].join(' · '),a.fontes.map(f=>f.id))
    return {id:novo.id}
  }
  if(!t||!escopo.includes(t.cliente))return negar('Chamado indisponível.')
  const a=analisar(t,papel,db.tickets)
  if(!permitidas(t,nome,a).includes(acao))return negar('Ação incompatível com o perfil ou estado.')
  if(!texto)return negar('Registre o motivo da decisão.')
  if(acao==='Solicitar')t.solicitante=nome
  if(acao==='Resolver')t.resumo=texto
  t.estado=fluxo[acao][2]
  registrar(db,nome,t,acao,([ 'Solicitar','Simular'].includes(acao)?a.proposta+' · ':'')+texto,a.fontes.map(f=>f.id))
  return {id}
}
export function painel(db,nome){
  const {papel,escopo}=pessoas[nome]
  const tickets=db.tickets.filter(t=>escopo.includes(t.cliente)).map(t=>{
    const a=analisar(t,papel,db.tickets)
    return {...t,...a,contexto:clientes[t.cliente],acoes:permitidas(t,nome,a)}
  })
  const restritas=new Set(base.filter(f=>f[4]==='Técnico').map(f=>f[0]))
  const eventos=db.eventos.filter(e=>escopo.includes(e.cliente)||e.nome===nome)
    .map(e=>({...e,fontes:e.fontes.filter(id=>!restritas.has(id)||['N2','Gestão'].includes(papel))}))
  return {nome,papel,escopo,tickets,eventos}
}
export function iniciar(){
  const db={tickets:[],eventos:[]}
  for(const [cliente,texto] of [['Alfa',modelos.ERP],['Brisa',modelos.Acesso],['Alfa','Relatório com totais divergentes. Preciso conferir o fechamento.']])
    executar(db,'Rui',{acao:'Criar',cliente,texto})
  return db
}
