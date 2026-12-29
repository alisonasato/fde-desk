# Demonstração pública do FDE Desk

[Experimentar sem instalação](https://alisonasato.github.io/fde-desk/)

A página inicial abre as telas de cliente e atendente para a mesma conversa. O menu superior alterna entre seis situações fictícias. Uma mensagem do cliente atualiza a sugestão do atendente, que pode editar a resposta, consultar a fonte ou encaminhar o caso para revisão.

Em **Atendente**, use **Abrir incidente** para revisar o relato do cliente. A central compartilha o identificador da conversa e permite devolver a resolução como rascunho. A aba **Auditoria** exporta os eventos visíveis. **Reiniciar** limpa também a chave local `fde-desk:incidentes:v1`. Os perfis são simulados.

## O que roda no navegador

- O gerador reutiliza HTML, CSS, ícones, retratos e controles de `app/static`. Os exemplos e o manual saem das constantes públicas de `app/chat.py` e `app/db.py`. O gerador usa a árvore sintática do Python para ler os exemplos sem importar a aplicação.
- A busca local considera termos da pergunta e, em continuações, até quatro mensagens recentes. Combina similaridade por cosseno de vetores de contagens e BM25. A sugestão usa respostas predefinidas para as regras de exemplo ou um trecho recuperado da base. Temas financeiros e perguntas sem fonte exigem revisão.
- O ERP e os recibos são simulados. Ao aprovar, o navegador confere novamente o evento e a vigência da regra. A decisão operacional e o envio do texto são ações independentes.
- O armazenamento local sincroniza as abas no mesmo perfil do navegador. **Reiniciar** restaura a simulação nesse perfil. Não há contas de usuários ou isolamento de acesso entre os dois papéis no mesmo navegador. Use somente dados fictícios.
- Essa versão não chama o Gemini nem acessa o PostgreSQL. Para testar essas integrações ou a API FastAPI, use a [versão Docker](../README.md#versão-completa-com-docker).

## Gerar e conferir

Use Python 3.11 ou superior na raiz do projeto. Escolha uma pasta de saída exclusiva e vazia, fora do código-fonte.

```sh
python pages/build.py ../fde-desk-preview
python -m http.server 8080 --bind 127.0.0.1 --directory ../fde-desk-preview
```

Acesse [a prévia local](http://127.0.0.1:8080/). A página precisa de uma origem HTTP local ou HTTPS para sincronizar os documentos e usar as APIs do navegador.

## Publicar uma atualização

O GitHub Pages publica a raiz da branch `gh-pages`. O código-fonte fica na `main`. O processo é manual e a geração não requer chaves.

Para atualizar a versão publicada, prepare um checkout da branch de publicação, gere os arquivos ali e confira as alterações. Revise também se algum arquivo removido do gerador precisa sair da branch.

```sh
git worktree add ../fde-desk-site gh-pages
python pages/build.py ../fde-desk-site
git -C ../fde-desk-site status --short
git -C ../fde-desk-site add -- .nojekyll index.html cliente.html atendente.html static/
git -C ../fde-desk-site diff --cached --stat
git -C ../fde-desk-site commit -m "Atualiza a demonstração do FDE Desk"
git -C ../fde-desk-site push origin gh-pages
```

Se o checkout já existir, reutilize-o e pule o primeiro comando. Nunca copie a pasta inteira do projeto para a branch pública. O arquivo local `.env` deve permanecer fora da publicação.
