# FDE Desk · Atendimento e triagem de incidentes

[**Abrir o protótipo**](https://alisonasato.github.io/fde-desk/) · [Começar pelo erro 504](https://alisonasato.github.io/fde-desk/?conversa=ATD-98412) · [Caderno de estudo](triagem/README.md)

Um cliente relata que o pedido não chegou à loja. O log mostra HTTP 504. Antes de repetir a operação, a equipe precisa descobrir se o destino já a processou. O FDE Desk reúne a conversa, o histórico da empresa, as orientações técnicas e as decisões de quem investiga o incidente.

![Incidente da Vértice Store vinculado à conversa ATD-98412, com decisão humana, hipótese e fontes](incidentes.png)

## Da conversa à resolução

1. Abra o [caso da Mariana](https://alisonasato.github.io/fde-desk/?conversa=ATD-98412). Em telas pequenas, selecione **Atendente**.
2. Clique em **Abrir incidente**. Revise as mensagens da cliente, acrescente um log fictício e escolha **Criar e analisar**. A empresa e o número da conversa acompanham o incidente. Notas internas e respostas da equipe ficam fora do texto importado.
3. Como **Lia · N1**, abra o runbook RB-31. Registre por que é necessário conferir a entrega e escolha **Escalonar**.
4. No seletor de perfis, escolha **Rui · N2** e solicite o procedimento. Como **Bia · Gestão**, aprove ou recuse com uma justificativa. Se houver recusa, Rui pode complementar a solicitação.
5. Após aprovação, volte para Rui, escolha **Simular** e registre a conclusão em **Resolver**. Nenhum comando chega a um ERP real.
6. Selecione **Revisar resposta na conversa**. Edite o rascunho para retirar detalhes internos antes de enviar. Resolver o incidente e encerrar a conversa são decisões independentes.
7. Em **Incidentes → Auditoria**, confira os autores, motivos e referências e exporte os eventos em JSON. **Reiniciar** apaga os dados da demonstração neste navegador.

O botão **Incidentes** também abre a fila sem criar um chamado. Use **Novo incidente** para começar com texto livre ou um modelo. O caso INC-142 permite estudar uma recusa seguida de nova solicitação. Veja o [roteiro completo e a matriz de permissões](triagem/README.md).

## O que está integrado

| Área | Comportamento |
|---|---|
| Atendimento | Chat, notas internas, respostas editáveis e sugestões com fontes |
| Operação | Filtros, pesquisa sem acentos, indicadores e conversas aguardando resposta |
| Triagem | Análise de logs por regras, prioridade sugerida P1 a P3 e revisão quando falta evidência |
| Conhecimento | Runbooks, política de aprovação e resoluções anteriores do mesmo contexto |
| Decisões | Perfis simulados, escalonamento, recusa, aprovação e histórico por incidente |

**Use apenas dados fictícios.** O seletor de perfis simula responsabilidades. As conversas convertidas pertencem ao escopo de atendimento compartilhado pelos quatro perfis. O nome da empresa separa os exemplos de histórico e não constitui uma credencial. O resumo pode conter informação interna. Revise-o antes de enviar.

### Onde os dados ficam

- **Demonstração pública** — Atendimento e incidentes ficam no armazenamento local do navegador. Nenhuma chave de IA é necessária. Use uma aba por vez para editar incidentes. A [geração do site](pages/README.md) reutiliza a interface do atendente e o motor de triagem.
- **Docker** — A API de atendimento usa PostgreSQL e pgvector, com Gemini ou OpenAI opcionais. A triagem integrada roda por regras na memória da página e reinicia ao recarregar. A sessão do atendente protege a API quando configurada. As permissões simuladas do painel de incidentes não substituem um controle corporativo de acesso.
- **Estudo técnico** — O [caderno](triagem/README.md) documenta o motor, suas limitações e o teste isolado de autorização no servidor Node. Esse servidor é opcional. O fluxo integrado funciona sem iniciá-lo.

### Evolução e próximos passos

A primeira versão trouxe o chat e a recuperação de documentos. A segunda acrescentou indicadores, filtros e sessões. A terceira integrou a fila de incidentes, a revisão humana e a auditoria à tela de atendimento. Os próximos passos são persistir os incidentes no PostgreSQL, associar permissões a identidades verificadas e validar a classificação com casos rotulados antes de conectá-la a um modelo generativo.

## Indicadores e fila


Na tela do atendente, selecione **Indicadores** na barra de navegação. Os cartões abrem a fila filtrada. **Sem resposta** inclui conversas abertas cuja última mensagem pública veio do cliente. **Não lidas** pode incluir parte dessas mesmas conversas. A lista de espera mostra primeiro a mensagem mais antiga. Os números refletem a fila atual, sem recorte por dia.

Em **Conversas**, combine a busca por nome, empresa, identificador ou última mensagem com um filtro e ordene por data ou nome. A busca ignora acentos.

### Acesso opcional no Docker

Defina `APP_TOKEN` no arquivo local `.env` com um valor aleatório longo e exclusivo e execute `docker compose up -d --build --wait`. Digite esse código na tela de entrada. Use **Sair** para revogar a sessão do atendente. A sessão fica em memória, expira após oito horas e precisa ser renovada ao recarregar a página. Reiniciar a API invalida as sessões.

Este modo usa um código compartilhado e um único processo da API. O simulador de cliente e os clientes de API continuam aceitando o código diretamente. Não há contas individuais ou perfis de permissão. Sem `APP_TOKEN`, o acesso local fica aberto. A demonstração estática sempre usa dados fictícios e dispensa login.

## Experimente no navegador

1. Na conversa do Rafael, selecione **Qual campo eu preciso corrigir?** e envie a mensagem.
2. Em **Atendente**, confira a sugestão e abra a seção 4.3 do manual. Clique em **Usar resposta**, edite e envie. Confira a mensagem na tela do cliente.
3. No menu de cenários, selecione **Reenvio de webhook**. Compare o resultado de aprovar com o caso **ERP indisponível**. Use **Reiniciar** para restaurar os exemplos.

O [site público](https://alisonasato.github.io/fde-desk/) funciona sem conta, instalação ou chave. A busca textual e as sugestões são locais. Os dados de teste ficam no armazenamento do navegador e são compartilhados entre as abas desse mesmo perfil. Use somente informações fictícias. Veja [como a versão pública é construída](pages/README.md).

## Versão completa com Docker

**Case 02 · Portfólio de Forward Deployed Engineering**

FastAPI · PostgreSQL 17 · pgvector · Gemini · Docker Compose

![Demonstração do FDE Desk com o cliente à esquerda, o atendimento ao centro e o copiloto à direita](demo.png)

### Executar localmente

Com Docker e Git instalados, execute os comandos abaixo. A demonstração começa em modo local sem credenciais. Para usar o Gemini, siga a [configuração do provedor](#2-sugestões-automáticas-com-gemini).

```sh
git clone https://github.com/alisonasato/fde-desk.git
cd fde-desk
docker compose up -d --build --wait
```

Abra a [demonstração lado a lado](http://127.0.0.1:8000/demo?conversa=ATD-98411) e escreva **“Qual campo eu preciso corrigir?”** na tela do Rafael. Confira a indicação de `order_id` e a seção 4.3 do manual no painel do atendente. Clique em **Usar resposta**, edite o rascunho e pressione **Enviar**. A mensagem aparecerá na tela do cliente.

Os links abaixo apontam para o serviço local depois que os contêineres estiverem prontos.

[**Cliente**](http://127.0.0.1:8000/cliente) · [**Atendente**](http://127.0.0.1:8000/) · [Swagger](http://127.0.0.1:8000/docs) · [Saúde do serviço](http://127.0.0.1:8000/health) · [Contrato OpenAPI](http://127.0.0.1:8000/openapi.json)

<details>
<summary>Ver a tela completa do atendente</summary>

![Fila de atendimento, conversa com Rafael e sugestão com a fonte](preview.png)

</details>

## 1. Usar o simulador de atendimento

Você pode usar Docker Desktop com contêineres Linux ou Docker Engine com o plugin Compose. Para iniciar a partir do ZIP, extraia o projeto e execute `docker compose up -d --build --wait` na pasta com o arquivo `compose.yaml`.

- **Duas janelas.** No cabeçalho da conversa, clique em **Tela do cliente**. A outra aba abre no mesmo chamado. Também é possível acessar `/cliente`, trocar de pessoa em **Enviando como** ou escolher **Nova conversa**. Use Enter para enviar e Shift + Enter para quebrar a linha. Uma conversa nova aparece na fila do atendente.
- **Uma janela.** No menu **⋯**, escolha **Ver cliente e atendente lado a lado** ou acesse `/demo`. A seleção do chamado acompanha as duas telas. Em janelas menores que 1.100 px, alterne entre as abas **Cliente** e **Atendente** no topo.
- **Privacidade.** A API do simulador filtra os campos da conversa. Apenas as falas do cliente e as respostas enviadas aparecem no chat público. As notas internas, os rascunhos, a auditoria e as fontes ficam no painel da equipe.

Abra o [painel](http://127.0.0.1:8000). A primeira abertura prepara seis conversas com nomes, fotos e situações fictícias. Elas começam com análises locais mesmo com o Gemini configurado. Abrir a fila não consome créditos. O selo **Local** identifica essa análise. O ícone de relógio exibe o histórico de chamados.

1. Na fila, abra **Mariana Costa**. Ela pediu o reenvio do webhook do pedido 418. No painel **Copiloto**, expanda **Manual de integração v3** para conferir a fonte.
2. Clique em **Usar resposta**. A sugestão passa para o editor. Revise o texto e clique em **Enviar** ou use **Ctrl + Enter**. A mensagem é salva no chat local. Nenhum contato externo recebe a mensagem.
3. Use **Nota interna** para registrar uma observação da equipe. Ela não aparece na prévia da fila e não entra na pergunta enviada ao modelo. Os textos em edição ficam separados por conversa e por tipo na memória da aba. Respostas e notas enviadas persistem no PostgreSQL.
4. Em **Diagnóstico**, aprove ou rejeite o reenvio. A sugestão muda de acordo com a decisão. O ERP simulado registra o recibo somente após a aprovação. Abra **Registro de operações** para conferir a sequência.
5. Clique em **⋯ → Simular mensagem do cliente** para continuar a conversa. A nova pergunta dispara outra análise com o histórico público da conversa e substitui a proposta anterior. Use **Resolver** ao concluir e **Resolvidas** para reabrir.
6. O botão **+** cria outro atendimento. Experimente **ERP indisponível**, **Destino sem deduplicação**, **Dúvida técnica · ERR_4022** e **Exceção financeira**. No celular, toque na faixa do copiloto acima do editor. Em telas intermediárias, o botão ao lado do nome abre a fila.

## 2. Sugestões automáticas com Gemini

Em uma instalação nova, use uma [chave da Gemini API](https://aistudio.google.com/docs/api-key) com acesso aos modelos e cota disponível. Se a API já estiver configurada, avance para o teste com Rafael. O arquivo `.env` local fica fora da imagem, do Git e do ZIP. Mantenha a credencial apenas no servidor.

```powershell
if (-not (Test-Path -LiteralPath .env)) { Copy-Item -LiteralPath .env.example -Destination .env }
notepad .env
```

Em Linux ou macOS, use `cp -n .env.example .env`. Preencha `GEMINI_API_KEY` e salve a configuração.

```dotenv
AI_PROVIDER=gemini
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.5-flash-lite
```

```powershell
docker compose up -d --build --wait
```

Atualize o [painel](http://127.0.0.1:8000) e procure **Gemini · Automático** no rodapé da fila. As análises antigas mantêm o nome de quem as gerou. Para atualizar uma delas sem incluir uma mensagem, use a seta circular em **Resposta sugerida**.

### Teste com Rafael Lima

1. Abra o atendimento de **Rafael Lima**. Ele já informou o código `ERR_4022`.
2. Abra **Tela do cliente**, escreva “Qual campo eu preciso corrigir?” e pressione Enter.
3. O painel mostra a análise em andamento e depois a sugestão. Confira se ela identifica `order_id`. Expanda a fonte para verificar o trecho `chk_110`.
4. Clique em **Usar resposta**. O texto fica disponível para edição. Apenas **Enviar** registra uma mensagem do atendente.

O comando opcional `docker compose exec -T api python -m app.verify_gemini` testa a integração real com uma conversa sintética. Ele indexa trechos vigentes pendentes, exige o campo e a fonte acima e imprime `Gemini OK` em caso de sucesso. Não cria atendimento nem registra resposta.

**Privacidade e custo.** O Gemini recebe a pergunta, até 12 mensagens anteriores do cliente e do atendente (6.000 caracteres no total) e até três trechos para a geração. A busca também envia texto para embeddings, incluindo as revisões vigentes ainda sem vetor. Use dados fictícios e documentos autorizados. Consultas, verificações e indexações externas podem consumir cota ou gerar cobrança. As notas internas ficam fora das duas etapas.

| Configuração | Efeito |
| --- | --- |
| `AI_PROVIDER=auto` | Padrão do pacote. Prefere a chave do Gemini, depois a da OpenAI. Sem ambas, usa o modo local |
| `AI_PROVIDER=gemini` | Exige `GEMINI_API_KEY`. O modelo de geração pode ser alterado em `GEMINI_MODEL` |
| `AI_PROVIDER=openai` | Opção com `OPENAI_API_KEY`, `OPENAI_MODEL=gpt-4.1-mini` e verificação `python -m app.verify_openai` no contêiner |
| `AI_PROVIDER=local` | Mantém toda a busca e a resposta no computador mesmo com chaves configuradas |
| `APP_TOKEN` | Opcional. O painel solicita o token local e a API requer o cabeçalho `X-App-Token` |
| `PORT` | Porta do host, por padrão 8000. O Compose só publica em 127.0.0.1 |

O endpoint `/health` mostra a configuração e o estado do banco. A chamada de verificação testa o acesso real ao provedor. Em caso de erro o serviço mantém o provedor selecionado. Com Gemini, a mensagem permanece no histórico e o painel oferece **Tentar novamente**.

## 3. Usar seus próprios documentos

Em **Base de conhecimento**, cadastre uma seção por vez com ID único, texto de 20 a 3.000 caracteres e vigência. Identificadores sugeridos incluem `pedidos_01` e `logistica_03`. A inclusão salva o trecho no PostgreSQL. Clique em **Indexar** ou faça uma nova pergunta para atualizar os vetores.

- Cada alteração real incrementa a revisão. A atualização de um ID existente preserva o histórico de citações dos tickets já processados.
- O início é inclusivo e o fim é exclusivo, conforme a data do PostgreSQL. Trechos inativos, vencidos ou futuros ficam fora da busca.
- Os quatro trechos iniciais estão protegidos contra edição pela API. Os nomes de arquivos PDF são referências de exemplo. Esta versão recebe **texto**, sem extração automática de PDFs.
- O Gemini usa `gemini-embedding-2` e a opção OpenAI usa `text-embedding-3-small`. Ambos geram vetores com 1.536 dimensões. O cache é separado por cliente, trecho, revisão e modelo. Trocar de provedor não mistura vetores.
- O mascaramento por padrões cobre exemplos de e-mail, CPF, CNPJ, telefone, cartão e alguns segredos. Números sem pontuação após rótulos como “pedido” ou “timestamp” são preservados, exceto CPF, CNPJ e cartões com dígitos válidos. Nomes, endereços e outros dados podem passar. Revise os textos antes de enviá-los. A opção `store=False` da Responses API não é uma garantia de retenção zero.

## 4. Exemplo de integração por PowerShell

Este exemplo cria um evento sintético e um novo ticket. A aprovação vem em um comando separado para permitir revisão.

```powershell
$base = 'http://127.0.0.1:8000/v1'
$headers = @{}
# Se configurou APP_TOKEN, acrescente seu token local ao cabeçalho X-App-Token.
$web = @{ Headers = $headers; ContentType = 'application/json; charset=utf-8' }
$evento = Invoke-RestMethod @web -Method Post -Uri "$base/sandbox/events" -Body '{"scenario":"missing"}'
$id = 'TCK-' + [guid]::NewGuid().ToString('N').Substring(0,8)
$dados = @{
    ticket_id = $id
    event_id = $evento.event_id
    message = 'O webhook retornou HTTP 504. Podem reenviar o webhook?'
} | ConvertTo-Json
$t = Invoke-RestMethod @web -Method Post -Uri "$base/tickets" -Body $dados
for ($i = 0; $i -lt 180 -and ($t.suggestion_state -eq 'pending' -or $t.status -eq 'checking'); $i++) {
    Start-Sleep -Milliseconds 500
    $t = Invoke-RestMethod -Headers $headers -Uri "$base/tickets/$id"
}
$t | ConvertTo-Json -Depth 8
```

Após revisar a resposta e as fontes, se desejar autorizar o reenvio simulado, execute o bloco abaixo. Para rejeitar, troque `approve` por `reject`.

```powershell
if ($t.status -eq 'awaiting_approval') {
    Invoke-RestMethod @web -Method Post -Uri "$base/tickets/$id/decision" -Body '{"decision":"approve"}'
}
```

Para incluir uma nova pergunta do cliente, use o ID do chamado e gere um `message_id` por mensagem. Ao repetir uma requisição que falhou na rede, preserve o ID e o conteúdo originais.

```powershell
$msg = @{
    message_id = [guid]::NewGuid().ToString('N')
    kind = 'customer'
    body = 'Também recebi o código ERR_4022. O que significa?'
} | ConvertTo-Json
$t = Invoke-RestMethod @web -Method Post -Uri "$base/tickets/$id/messages" -Body $msg
for ($i = 0; $i -lt 180 -and ($t.suggestion_state -eq 'pending' -or $t.status -eq 'checking'); $i++) {
    Start-Sleep -Milliseconds 500
    $t = Invoke-RestMethod -Headers $headers -Uri "$base/tickets/$id"
}
$t | Select-Object suggestion_state, context_size, suggested_reply, citations, diagnosis
```

Com Gemini, `suggestion_state` começa em `pending`. Consulte o chamado até `ready` ou `error`. A etapa operacional `checking` pode levar mais tempo. O servidor avisa o painel por Server-Sent Events (SSE). Em caso de perda da conexão, o navegador tenta reconectar e busca o estado salvo. Notas e respostas do atendente não iniciam uma geração.

| Rota | Função |
| --- | --- |
| `POST /v1/simulator/start` | Preparar os perfis fictícios e retornar a lista do simulador. Enviar `{}` |
| `GET /v1/simulator/conversations` · `GET /v1/simulator/conversations/{id}` | Listar perfis ou ler a conversa sem dados internos |
| `POST /v1/simulator/conversations` | Iniciar com `ticket_id` no formato `SIM-` seguido de 12 dígitos hexadecimais maiúsculos, `customer_name`, `message` e `company` opcional |
| `POST /v1/simulator/conversations/{id}/messages` | Receber `message_id` e `body` como fala do cliente |
| `GET /v1/live` · `GET /v1/simulator/live` | Fluxos SSE da equipe e do simulador |
| `GET /health` | Provedor selecionado, modelos, versão do pgvector e contagens |
| `GET /v1/chunks` · `PUT /v1/chunks/{id}` | Listar, inserir ou atualizar trechos |
| `POST /v1/index` | Indexar revisões pendentes. Enviar o objeto vazio `{}` |
| `POST /v1/sandbox/events` | Criar um evento em `missing`, `timeout`, `delivered` ou `no_dedup` |
| `POST /v1/tickets` | Criar ou recuperar ticket por ID. Reutilização com outros dados retorna 409 |
| `GET /v1/tickets` · `GET /v1/tickets/{id}` | Últimos 30 chamados ou registro individual com auditoria |
| `POST /v1/tickets/{id}/decision` | Aprovar ou rejeitar. A mesma decisão devolve o resultado salvo |
| `POST /v1/sandbox/inbox` · `GET /v1/conversations` | Instalar exemplos locais ausentes com `{}` ou listar a fila |
| `POST /v1/tickets/{id}/read` | Marcar como lido e buscar a conversa. Enviar `{}` |
| `POST /v1/tickets/{id}/messages` | Incluir mensagem com `message_id` único, `body` e `kind` igual a `reply`, `note` ou `customer` |
| `POST /v1/tickets/{id}/suggestion` | Reanalisar a pergunta com o provedor configurado. Enviar `{}` |
| `POST /v1/tickets/{id}/state` | Resolver ou reabrir usando `{"resolved": true}` ou `{"resolved": false}` |

## 5. Arquitetura e limites

```mermaid
flowchart TD
  A["Painel ou cliente HTTP"] --> B["FastAPI · validação e mascaramento"]
  B --> N["Mensagem do cliente salva e sugestão versionada"]
  N --> C{"Tema financeiro ou contratual?"}
  C -->|Sim| D["Abstenção e revisão"]
  C -->|Não| E["Histórico e fontes vigentes · pgvector e BM25"]
  E --> F["Gemini · resposta estruturada e validação dos IDs"]
  F -->|Sem suporte| D
  F -->|Dúvida| G["Rascunho com fontes"]
  F -->|Pedido de reenvio elegível| H["Consulta em segundo plano ao ERP simulado"]
  H -->|Incerto ou já entregue| I["Bloqueio documentado"]
  H -->|Ausência confirmada e deduplicação| J["Aprovação humana"]
  J -->|Aprovar| K["Reler evento e fontes com locks"]
  K --> L["Transação com recibo e auditoria ou invalidação"]
  J -->|Rejeitar| M["Rejeição registrada"]
```

- **Tempo real.** O PostgreSQL entrega um aviso via `LISTEN/NOTIFY` após confirmar a transação. O FastAPI transmite esse aviso por SSE e a tela recupera os dados atuais. A conversa persiste no PostgreSQL. Notificações podem se perder durante quedas, por isso cada reconexão atualiza os dados. O protótipo reserva uma conexão ao banco por tela aberta.
- **Recuperação.** A aplicação calcula a similaridade por cosseno no PostgreSQL e o BM25 em Python. O escore combina 60% de cosseno e 40% de BM25 normalizado. Para perguntas de continuação, a busca incorpora até quatro falas anteriores. Códigos `ERR_*` explícitos na nova pergunta precisam existir no trecho. O cálculo percorre as fontes elegíveis e atende uma base pequena. Pesos e limiares são heurísticos.
- **Geração.** O Gemini recebe a pergunta, o histórico público recente e até três trechos vigentes. O servidor valida os IDs das fontes e exige suporte declarado. Os campos de ação são calculados pelo backend. A validade de uma referência não comprova, sozinha, a exatidão de cada frase. A revisão humana continua necessária.
- **Concorrência.** Ao receber uma mensagem, a API salva a nova versão e limpa a sugestão anterior na mesma transação. O `BackgroundTasks` do FastAPI executa a chamada ao Gemini fora da transação. Somente a versão mais recente pode gravar uma sugestão. Se o processo reiniciar durante a chamada, o painel solicita uma nova tentativa manual para evitar repetir cobranças. Essa estratégia pressupõe uma instância da API, sem fila durável.
- **Ação.** O simulador registra o ticket antes da consulta em segundo plano. Chamados em `checking` são retomados na inicialização. A autorização requer a regra reservada, a confirmação de ausência e um destino com deduplicação. A aprovação bloqueia as linhas do ticket e do evento, revalida a versão e a vigência e grava um único recibo. Decisões incompatíveis retornam 409. Uma mudança detectada na aprovação resulta em `invalidated`.
- **Escopo.** ERP e recebedor de webhooks são tabelas de demonstração. Nenhum cliente real é contatado. O roteamento usa regras. O protótipo não tem autenticação individual, autorização por função, Redis ou entrega de mensagens ao CRM. Usa uma organização fixa no servidor e um operador local. As duas telas compartilham a mesma autorização local. O simulador serve para demonstrações com dados fictícios. Não exponha a aplicação à internet.
- **Dados locais.** O volume do PostgreSQL persiste após `docker compose down`. O usuário da aplicação não é superusuário. As senhas padrão são de desenvolvimento. Se escolher novas senhas no `.env`, faça isso antes de criar o volume. O arquivo de inicialização só roda em uma base nova.

## 6. Testes e operação

A integração contínua testa o motor com Node, executa a suíte Python com PostgreSQL e gera o site estático. Para reproduzir o teste de interface opcional, instale Playwright e Chromium em um ambiente Python de desenvolvimento e execute na raiz do repositório com dados descartáveis.

```sh
node triagem/teste.mjs
python -m pip install playwright
python -m playwright install chromium
python pages/build.py ../fde-preview
python -m http.server 8311 --bind 127.0.0.1 --directory ../fde-preview
```

Em outro terminal, execute `python pages/verificar_integracao.py http://127.0.0.1:8311/`. Para a API local com o banco de demonstração e sem APP_TOKEN, execute `python pages/verificar_integracao.py http://127.0.0.1:8000/ --api`. O teste percorre as larguras de 1366 e 390 pixels.

### Suíte da API

```powershell
docker compose exec -T -e AI_PROVIDER=local -e GEMINI_API_KEY= -e OPENAI_API_KEY= api python -m pytest -p no:cacheprovider -q
docker compose logs --tail 60 api
# Para encerrar depois da demonstração
docker compose down
```

Os testes usam clientes temporários no PostgreSQL, com limpeza ao final. Os testes substituem o transporte HTTP dos provedores por respostas sintéticas. Eles cobrem histórico, seleção de fontes, mensagens duplicadas, falha de cota, respostas fora de ordem, uso de embeddings e saída estruturada sem cobrança. Também verificam as rotas do simulador e a entrega de notificações após a confirmação da transação.

| Sintoma | Ação |
| --- | --- |
| Porta 8000 indisponível | Altere `PORT` no arquivo local e execute `docker compose up -d --wait` |
| O painel continua local | Confira `AI_PROVIDER`, o nome `.env`, a variável de ambiente do terminal e recrie o serviço `api` |
| Falha na análise ou HTTP 503 | Verifique credencial, cota, acesso ao modelo e conectividade. O histórico anterior continua disponível |
| Consulta sem fonte | Verifique vigência, vocabulário, termo exato, índice e se o tema é financeiro |
| Ticket já entregue ou ID em conflito | Use **+** para gerar identificadores independentes |
| Mudança no código | Execute `docker compose up -d --build --wait` para atualizar a imagem |

## Referências

A integração principal usa o [Gemini 3.5 Flash-Lite](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite), a [API generateContent](https://aistudio.google.com/api-reference/generate-content/generate-content) e as [orientações de embeddings do Gemini](https://aistudio.google.com/docs/embeddings).

A integração opcional segue o [guia inicial da OpenAI](https://developers.openai.com/api/docs/quickstart), o [guia de embeddings](https://developers.openai.com/api/docs/guides/embeddings), as [saídas estruturadas com Pydantic](https://developers.openai.com/api/docs/guides/structured-outputs) e a [documentação do modelo GPT-4.1 mini](https://developers.openai.com/api/docs/models/gpt-4.1-mini). Os ícones Lucide estão acompanhados da licença no arquivo `app/static/icons.svg`.
