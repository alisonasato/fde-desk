"""Gera a versão estática do portfólio usando só a biblioteca padrão do Python."""
import ast
import json
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parent / "app"
UI = APP / "static"
sys.path.insert(0, str(HERE.parent))
from app.incidents import incident_view
REPO = "https://github.com/alisonasato/fde-desk"


def constant(module, key):
    """Lê só os dados fictícios versionados. Nenhuma conexão com o ambiente da API."""
    tree = ast.parse((APP / module).read_text(encoding="utf-8"))
    names = {n.targets[0].id: n.value for n in tree.body
             if isinstance(n, ast.Assign) and isinstance(n.targets[0], ast.Name)}

    class ResolveRule(ast.NodeTransformer):
        def visit_Name(self, node):
            return names["RETRY_RULE"] if node.id == "RETRY_RULE" else node

    return ast.literal_eval(ResolveRule().visit(names[key]))


def put(path, content):
    path.write_text(content.replace("\r\n", "\n"), encoding="utf-8", newline="\n")


def read(file):
    return (UI / file).read_text(encoding="utf-8").replace("/static/", "static/")


def between(text, start, end, replacement):
    return text[:text.index(start)] + replacement + "\n" + text[text.index(end, text.index(start)):]


def build(target):
    if target == HERE or target == APP or APP in target.parents or target == HERE.parent:
        raise ValueError("Escolha uma pasta de saída separada.")
    target.mkdir(parents=True, exist_ok=True)
    assets = target / "static"
    assets.mkdir(exist_ok=True)
    for name in ["people.png", "brand.svg", "icons.svg"]:
        shutil.copyfile(UI / name, assets / name)
    for name in ["index.html", "guide.css", "guide.js", "local.js"]:
        shutil.copyfile(HERE / name, (target if name.endswith(".html") else assets) / name)
    put(target / ".nojekyll", "")
    put(target / "incidentes.html", incident_view())
    seed = {"examples": constant("chat.py", "EXAMPLES"), "sources": constant("db.py", "SEED")}
    put(assets / "examples.js", "window.FDE_EXAMPLES=" + json.dumps(seed, ensure_ascii=False) + ";\n")
    for name in ["style.css", "cliente.css"]:
        put(assets / name, read(name).replace("url('static/", "url('./"))
    for src, dest in [("index.html", "atendente.html"), ("cliente.html", "cliente.html")]:
        html = read(src).replace('src="/incidentes"', 'src="incidentes.html"').replace('href="/cliente"', 'href="cliente.html"')
        html = html.replace('href="/"', 'href="atendente.html"').replace('href="/demo"', 'href="./"')
        html = html.replace('href="/docs"', 'href="' + REPO + '"').replace("Documentação da API", "Código no GitHub")
        html = html.replace('aria-label="API em nova aba"', 'aria-label="Código no GitHub"')
        html = html.replace('<script defer src="static/live.js">', '''<link rel="stylesheet" href="static/guide.css">
  <script defer src="static/examples.js"></script>
  <script defer src="static/local.js"></script>
  <script defer src="static/live.js">''')
        html = html.replace('<div class="input">', '<button id="sample" type="button" hidden></button><div class="input">')
        html = html.replace('A API vai revalidar', 'O simulador vai revalidar')
        put(target / dest, html)
    # Mantém os componentes do Docker e troca apenas a interface de transporte.
    live = read("live.js")
    put(assets / "live.js", "const listenDesk = window.FDE.listen;\n" + live[live.index("const paired="):])
    desk = between(read("ui.js"), "async function api(", "async function run(",
                   "const api = window.FDE.request;")
    desk = desk.replace("'/cliente?", "'cliente.html?").replace("'/demo?", "'./?")
    desk = desk.replace("'/?conversa=", "'atendente.html?conversa=")
    desk = desk.replace("const contextLabel=gemini&&", "const contextLabel=")
    desk = desk.replace("A API vai revalidar", "O simulador vai revalidar")
    desk = desk.replace("sessionStorage.", "window.FDE.session.")
    desk = between(desk, "function about(){", "function detail(){", """
function about(){
  info('FDE Desk · Demonstração', '<p>Esta versão simula o atendimento no navegador. Use dados fictícios. As duas telas compartilham a mesma simulação no seu navegador.</p><p>O copiloto combina termos do histórico com o manual e ordena as fontes por similaridade de cosseno e BM25. A versão Docker também oferece integração com Gemini e PostgreSQL.</p><a target="_blank" rel="noopener" href="REPOSITORY">Ver o projeto no GitHub</a>');
}
""".replace("REPOSITORY", REPO))
    put(assets / "ui.js", desk)
    client = between(read("cliente.js"), "async function api(", "function error(",
                     "const api=(route,body)=>window.FDE.request(apiBase+route, body);")
    client = client.replace("href='/'+query", "href='atendente.html'+query").replace("'/cliente'+query", "'cliente.html'+query")
    client = client.replace("if(requested&&!match){", "if(!people.length){")
    client = client.replace("  current=next;", "  current=next;\n  window.FDE.example(next);")
    client = client.replace("Simulação local. Use dados fictícios.", "Demonstração neste navegador. Use dados fictícios.")
    client = client.replace("'Conectado'", "'Simulação local'")
    put(assets / "cliente.js", client)
    for path in assets.glob("*.js"):
        if "fetch(" in path.read_text(encoding="utf-8"):
            raise ValueError(f"Chamada de rede inesperada em {path.name}")
    print(f"Demo pronta em {target}")


if __name__ == "__main__":
    build(Path(sys.argv[1]).resolve())
