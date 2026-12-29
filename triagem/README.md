# FDE Desk V3 • Caderno de laboratório

**Pergunta de estudo** — Como orientar um analista com base em um log, nas regras do cliente e no histórico de incidentes sem conceder ao copiloto autoridade para executar ações?

Este protótipo acompanha uma nota fiscal cujo envio terminou com HTTP 504. O integrador pode ter processado a nota antes do tempo limite. Repetir a operação sem procurar o recibo cria risco de duplicidade. Essa incerteza orienta o desenho de todo o exercício.

## 1. Comece em dois minutos

Abra **Laboratorio.html** em um navegador moderno. No pacote ZIP, extraia os arquivos antes de abrir. Se o navegador corporativo impedir arquivos locais, use o servidor da seção 6. Trabalhe apenas com exemplos fictícios.

1. Mantenha **Lia · N1** selecionada e abra **INC-142**. Leia o log e expanda o RB-04.
2. Anote qual evidência falta para recomendar um reenvio. Registre “Ainda não localizei o recibo” e escolha **Escalonar**.
3. Troque para **Rui · N2**. Localize o RB-08. Compare as fontes com as que Lia viu.
4. Continue na seção 3. A aba **Roteiro** mantém uma versão curta dentro da aplicação.

No modo offline, cada troca de perfil preserva o exercício na memória da aba. Recarregar reinicia o cenário. Antes disso, abra **Auditoria → Exportar JSON**. O arquivo exportado serve para análise e não restaura a simulação.

**Escopo** — A V3 é um experimento separado na pasta `triagem/`, criado sobre a V2 local `ee90420`. A fila de atendimento, o login e os dados da V2 continuam independentes. Não houve migração do PostgreSQL, importação de chamados reais ou publicação. O laboratório usa regras determinísticas, casos fictícios e aprovação humana. Não chama Gemini, OpenAI, ERP ou ferramentas de produção.

## 2. Quem pode fazer o quê

| Pessoa | Escopo | Decisões | Fontes técnicas restritas |
|---|---|---|---|
| Lia · N1 | Alfa | Criar e escalonar | Não |
| Rui · N2 | Alfa e Brisa | Criar, solicitar, simular após aprovação e resolver | Sim |
| Bia · Gestão | Alfa e Brisa | Aprovar ou recusar | Sim |
| Ivo · Auditoria | Alfa | Consultar e exportar | Não |

Todos visualizam e exportam eventos dentro do próprio escopo. A recusa de um pedido fora do escopo fica visível ao autor sem identificar o cliente solicitado. O auditor de Alfa não é um auditor global. O teste com Ivo mostra por que um relatório parcial não prova a ausência de outros eventos.

**Clientes simulados**

- Alfa usa ERP 8.4 em produção. A meta de primeira resposta é 30 minutos. Um reenvio exige aprovação.
- Brisa usa Portal 3.1 em homologação. A meta é 120 minutos. Os procedimentos de Alfa não se aplicam.

Os prazos são informações de contexto. O laboratório não mede o cumprimento do SLA. Não há perfil N3, administração de contas ou integração com diretório corporativo.

## 3. Experimento principal • INC-142

| Etapa | Participante e decisão | Registro sugerido | Resultado esperado |
|---|---|---|---|
| 1 | Lia escalona | Ainda não localizei o recibo | Escalonado |
| 2 | Rui solicita | Há timeout, mas falta consultar o recibo | Em aprovação |
| 3 | Bia recusa | Verifique se houve emissão antes de repetir | Recusado |
| 4 | Rui solicita novamente | Cenário fictício. Sem recibo e sem duplicidade na consulta simulada | Em aprovação |
| 5 | Bia aprova | Evidências do cenário conferidas. Autorizo uma simulação | Aprovado |
| 6 | Rui simula | Uma tentativa simulada, sem envio externo | Simulado |
| 7 | Rui resolve | Recibo fictício R-17 confirmado. Fila normalizada no exercício | Resolvido |
| 8 | Ivo exporta | Localize as decisões de Bia e compare os motivos | Relatório de Alfa |

A aprovação muda o estado do chamado. O passo **Simular** grava uma decisão. Nenhum deles consulta recibos ou realiza um reenvio. O sistema exige texto, mas não consegue verificar a veracidade da justificativa.

**Contraprova** — Se houver recibo, Bia deve recusar. Rui pode resolver o caso com o registro “Emissão já confirmada, reenvio dispensado”. O encerramento administrativo não exige simulação.

**Reutilização** — Crie outro chamado da Alfa com o modelo ERP. Expanda **INC-142 · Resolução local**. O texto vem do resumo registrado por Rui. Agora crie o mesmo chamado para Brisa como Rui. A solução de Alfa não deve aparecer. Uma correlação histórica ajuda na investigação, mas não confirma a causa atual.

## 4. Como a triagem chega a uma sugestão

```text
Texto e log → limpeza parcial → sinais do erro + cliente
                                    ↓
                     documentos por escopo e papel
                                    ↓
                     hipótese + fontes + prioridade
                                    ↓
 Pedido humano → validação de papel e estado → evento
                                    ↓
                    resolução → histórico do cliente
```

O motor em `motor.mjs` usa uma tabela de documentos e regras explícitas. A política POL-12 v3 vale para todos. O catálogo inclui procedimentos e resoluções com identificador e versão. A seleção limita o cliente e o nível de acesso antes de entregar as fontes ao usuário. A resolução local mais recente na ordem de criação dos chamados compatíveis é reaproveitada quando existe runbook aplicável.

| Entrada de teste | Cliente | Resultado esperado | O que explica a diferença |
|---|---|---|---|
| Faturamento paralisado + HTTP 504 | Alfa | P1, Sustentação ERP | Frase de impacto em produção e RB-04 |
| HTTP 504 | Alfa | P2, Sustentação ERP | Sem a frase de impacto |
| HTTP 504 | Brisa | P3, revisão | Falta runbook aplicável |
| HTTP 401 | Brisa | P2, Identidade e acesso | RB-21 |
| HTTP 401 e HTTP 504 | Alfa | P3, revisão | Sinais conflitantes |
| Relatório com totais divergentes | Alfa | P3, revisão | Sem sinal reconhecido |

**Regra reproduzível** — O tema ERP reconhece 504 ou “gateway timeout”. Acesso reconhece 401 ou “unauthorized”. Ambos ou nenhum levam à revisão. O termo “faturamento paralisado” na Alfa prevalece para P1 mesmo sem procedimento. Com runbook e sem essa condição, o resultado é P2. Os demais ficam em P3. A prioridade é uma sugestão didática.

**Teste de limite** — Digite “Não há faturamento paralisado”. A regra literal ainda dispara P1. Registre esse falso positivo. Antes de usar classificação automática, seria preciso reconhecer negação, medir impacto com usuários e comparar com avaliações humanas.

### Estados e restrições

- Aberto → Escalonado por N1. N2 também pode solicitar diretamente em Aberto.
- Aberto, Escalonado ou Recusado → Em aprovação por N2 com procedimento disponível.
- Em aprovação → Aprovado ou Recusado por uma pessoa de Gestão distinta do solicitante.
- Aprovado → Simulado por N2, uma vez. Um segundo pedido após a transição é negado.
- Aberto, Escalonado, Recusado ou Simulado → Resolvido por N2. Resolvido encerra o fluxo.

A tela oferece somente as ações elegíveis. O servidor recalcula a elegibilidade em cada pedido, inclusive quando a tela ficou desatualizada. O texto livre não define identidade, nível de acesso ou comando.

## 5. Como investigar a auditoria

Os registros aparecem do mais novo para o mais antigo. Para reconstruir a ordem, agrupe por `id` e ordene por `numero` crescente. O horário é UTC no JSON e local na interface. A numeração é global, portanto lacunas podem corresponder a outros clientes.

| Campo | Interpretação |
|---|---|
| numero, quando | Sequência e horário da gravação |
| nome, cliente, id | Ator, escopo e incidente quando autorizados |
| acao, nota | Decisão e justificativa ou motivo de recusa |
| fontes | Referências disponíveis no instante da decisão, filtradas para quem consulta |

**Exercício de auditoria** — Confira se cada Simular tem Aprovar anterior para o mesmo chamado e se a última solicitação precede essa aprovação. Compare o autor de Solicitar com o de Aprovar. Procure um evento Negado deixando em branco o motivo de uma decisão. Verifique que o estado não mudou. Compare os JSON de Rui e Ivo.

A presença de uma fonte não prova que o operador a leu. A trilha cobre decisões e negativas do motor. Leituras, exportações, falhas de autenticação e requisições malformadas não geram eventos de negócio. Não há assinatura, imutabilidade ou retenção garantida. Um operador com acesso ao arquivo local pode alterá-lo.

## 6. Versão com servidor local

Requisito recomendado para reproduzir o ambiente testado — Node.js 24. Não há dependências npm. Abra o terminal na pasta que contém `servidor.mjs`.

```sh
node servidor.mjs
```

1. Acesse **http://127.0.0.1:8310**. O servidor aceita apenas esse endereço local.
2. Use o código que o terminal gerou para uma pessoa. **Sair** limpa o acesso da página. Os códigos continuam válidos até encerrar o processo.
3. Troque de papel entrando com outro código. Em janelas simultâneas, selecione **Atualizar** antes de decidir.
4. O primeiro pedido de ação grava `triagem.local.json` na pasta de execução. Para repetir do início, pare com Ctrl+C, renomeie esse arquivo como cópia de estudo e inicie novamente. Não distribua dados ou códigos de acesso.

| Aspecto | HTML offline | Servidor local |
|---|---|---|
| Identidade | Seletor livre | Código aleatório por pessoa a cada início |
| Permissões | Simuladas dentro da página | Reavaliadas no processo Node |
| Dados | Todos os exemplos estão no arquivo | O cliente recebe a visão permitida |
| Persistência | Memória da aba | Arquivo JSON local, um processo |
| Finalidade | Explorar decisões | Estudar autorização e persistência |

**Contrato HTTP** — GET / entrega a interface. GET /painel devolve a visão do perfil. POST /acao recebe JSON. As duas rotas de dados usam Authorization com Bearer e o código do terminal. A identidade vem do código. A API rejeita credenciais desconhecidas com 401 e recusas do motor com 403.

```json
{"acao":"Criar","cliente":"Alfa","texto":"Faturamento paralisado. HTTP 504"}
```

```json
{"acao":"Escalonar","id":"INC-142","texto":"Preciso confirmar o recibo."}
```

Não exponha este servidor à internet. Quem lê o terminal pode assumir qualquer perfil. Os códigos não possuem expiração individual. O armazenamento é local e sem criptografia adicional. A limpeza cobre alguns padrões comuns de senha, token e e-mail. Textos livres, inclusive justificativas copiadas de fontes restritas, podem conter dados sensíveis. Use somente conteúdo inventado.

## 7. Diário de construção e evidências

| Passo | Decisão | Razão e consequência |
|---|---|---|
| 1 | Isolar a V3 na branch feat/triagem-v3 | Preserva a V2 e permite comparar as abordagens sem migração |
| 2 | Criar clientes e incidentes fictícios contrastantes | O mesmo erro passa por contextos e autorizações diferentes |
| 3 | Definir um único motor para os dois modos | Facilita repetir o raciocínio, com segurança dependente de onde o motor roda |
| 4 | Separar solicitação, aprovação e simulação | Permite estudar recusa, reenvio e segregação de funções |
| 5 | Filtrar também as referências de auditoria | Evita revelar o identificador do RB-08 aos perfis restritos |
| 6 | Testar regras e interface com dados descartáveis | Confere o fluxo sem afetar o estado do estudante |

**Mapa do código** — Comece por `motor.mjs` nas funções analisar, permitidas, executar e painel. Siga para `servidor.mjs` para ver como a identidade é estabelecida e o arquivo é gravado. Por fim, leia `interface.html` para acompanhar o pedido e a atualização visual. Faça mudanças nos fontes e gere o HTML novamente.

```sh
node teste.mjs
node servidor.mjs --offline
```

O segundo comando gera ou substitui Laboratorio.html. Para executar o teste de interface opcional, use Python 3 com Playwright e Chromium, mantendo a porta 8310 livre.

```sh
python -m pip install playwright
python -m playwright install chromium
python teste_navegador.py
```

**Resultados observados na V3**

- Sete testes do motor passaram. Cobrem visibilidade de fontes, escopo, identidade forjada no pedido, aprovação obrigatória, recusa seguida de nova solicitação, histórico, ambiguidade, limpeza parcial e justificativa.
- O Chromium completou dois percursos. A página estática foi servida por HTTP local com largura de 390 px. O servidor com autenticação foi testado a 1366 px. Ambos passaram por escalonamento, solicitação, aprovação, simulação, resolução, criação de novo incidente, recuperação do histórico e exportação restrita.
- O ambiente impediu a abertura direta por file://. A página autônoma foi validada por HTTP local. Os testes não certificam outros navegadores, disponibilidade, segurança de produção ou qualidade de diagnóstico. A suíte da V2 não foi reexecutada nesta etapa.

## 8. Ficha para repetir o estudo

Copie uma ficha por cenário e guarde o JSON com a mesma identificação. Não inclua credenciais.

| Pergunta | Registro do participante |
|---|---|
| Data, versão e modo | |
| Perfil, cliente, incidente | |
| Texto sintético usado | |
| Prioridade esperada e motivo | |
| Prioridade observada e fontes | |
| Qual evidência está faltando? | |
| Qual ação deveria ser proibida? | |
| O estado mudou como previsto? | |
| Eventos que sustentam a conclusão | |
| Divergência encontrada e próximo teste | |

**Critérios para a próxima etapa** — Comece com os seis casos da seção 4. Varie uma condição por vez. Registre acertos de prioridade, abstenções corretas e qualquer acesso indevido separadamente. Uma exposição de outro cliente deve bloquear a integração com dados reais.

Para avançar à arquitetura da V2, substitua os perfis de laboratório por identidades individuais, leve as transições para transações PostgreSQL e aplique isolamento por cliente também nas consultas. Valide versionamento e vigência dos documentos antes de habilitar busca semântica. Avalie a recuperação com casos rotulados e revise resoluções antes de reutilizá-las. Só depois conecte um modelo para redigir hipóteses com fontes. A autorização permanece no backend. Qualquer ação externa precisará de validação de pré-condições, controle de repetição, registro protegido e reconciliação do resultado.
