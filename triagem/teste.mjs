import test from 'node:test'
import assert from 'node:assert/strict'
import {iniciar,executar,painel,modelos} from './motor.mjs'
const caso=(db,nome,id='INC-142')=>painel(db,nome).tickets.find(t=>t.id===id)
const agir=(db,nome,acao,id='INC-142',texto='Evidência simulada')=>executar(db,nome,{acao,id,texto})

test('N1 e auditor não recebem dados da Brisa ou runbook restrito',()=>{
  const db=iniciar()
  for(const nome of ['Lia','Ivo']){
    assert.doesNotMatch(JSON.stringify(painel(db,nome)),/Brisa|RB-08|INC-143/)
  }
  assert.match(JSON.stringify(caso(db,'Rui')),/RB-08/)
})
test('nega ação fora do escopo sem confirmar existência',()=>{
  const db=iniciar()
  assert.deepEqual(agir(db,'Lia','Escalonar','INC-143'),agir(db,'Lia','Escalonar','INC-999'))
  assert.equal(db.eventos[0].acao,'Negado')
  assert.equal(caso(db,'Rui','INC-143').estado,'Aberto')
})
test('cliente e papel forjados não concedem acesso',()=>{
  const db=iniciar()
  assert.ok(executar(db,'Lia',{acao:'Criar',cliente:'Brisa',nome:'Rui',texto:'401'}).erro)
  assert.ok(agir(db,'Ivo','Resolver').erro)
})
test('não executa sem aprovação nem aprova o próprio pedido',()=>{
  const db=iniciar()
  agir(db,'Rui','Solicitar')
  assert.ok(agir(db,'Rui','Simular').erro)
  assert.ok(agir(db,'Rui','Aprovar').erro)
  assert.equal(caso(db,'Rui').estado,'Em aprovação')
})
test('recusa, reenvio, simulação única e resolução reutilizada',()=>{
  const db=iniciar()
  for(const [nome,acao] of [['Lia','Escalonar'],['Rui','Solicitar'],['Bia','Recusar'],['Rui','Solicitar'],['Bia','Aprovar'],['Rui','Simular']]){
    assert.equal(agir(db,nome,acao).id,'INC-142')
  }
  assert.ok(agir(db,'Rui','Simular').erro)
  agir(db,'Rui','Resolver')
  const {id}=executar(db,'Lia',{acao:'Criar',cliente:'Alfa',texto:modelos.ERP})
  assert.ok(caso(db,'Lia',id).fontes.some(f=>f.id==='INC-142'))
  assert.equal(caso(db,'Rui').estado,'Resolvido')
})
test('evidência ambígua não libera procedimento',()=>{
  const db=iniciar()
  const {id}=executar(db,'Lia',{acao:'Criar',cliente:'Alfa',texto:'504 e 401'})
  assert.equal(caso(db,'Rui',id).proposta,null)
  assert.ok(agir(db,'Rui','Solicitar',id).erro)
})
test('remove credenciais comuns e exige justificativa',()=>{
  const db=iniciar()
  executar(db,'Lia',{acao:'Criar',cliente:'Alfa',texto:'token=exemplo-123\nteste@empresa.org'})
  assert.doesNotMatch(JSON.stringify(db),/exemplo-123|teste@empresa/)
  assert.ok(agir(db,'Lia','Escalonar','INC-142','  ').erro)
})

test('reconhece indisponibilidade ampla sem elevar negação explícita',()=>{
  const db=iniciar()
  for(const [texto,prioridade] of [['Não há faturamento paralisado','P3'],['Produção indisponível para todos os usuários','P1']]){
    const {id}=executar(db,'Lia',{acao:'Criar',cliente:'Alfa',texto})
    assert.equal(caso(db,'Lia',id).prioridade,prioridade)
  }
})
test('uma conversa tem um único incidente ativo e histórico separado por empresa',()=>{
  const db=iniciar()
  const criar=(origem,empresa)=>executar(db,'Lia',{acao:'Criar',cliente:'Atendimento',texto:'504',origem,empresa})
  const {id}=criar('ATD-1','Orla')
  assert.ok(criar('ATD-1','Orla').erro)
  agir(db,'Rui','Resolver',id)
  const outro=criar('ATD-2','Vértice')
  assert.ok(!caso(db,'Lia',outro.id).fontes.some(f=>f.id===id))
  assert.equal(caso(db,'Lia',id).origem,'ATD-1')
})
