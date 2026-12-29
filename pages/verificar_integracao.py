"""Teste opcional com Playwright. Use dados descartáveis."""
import shutil
import sys
from playwright.sync_api import sync_playwright


def validar(browser, url, width, pages):
    p = browser.new_page(viewport={"width": width, "height": 900})
    errors = []
    p.on("pageerror", lambda error: errors.append(str(error)))
    p.set_default_timeout(5500)
    p.goto(url + "?conversa=ATD-98412")
    if pages:
        p.locator("#central:enabled").wait_for()
        if width < 1100:
            p.click("button[data-side=agent]")
    desk = p.frame_locator("#agent") if pages else p
    incidentes = desk.frame_locator("#incidents")
    desk.locator('[data-action="incident"]').click()
    incidentes.locator("#descricao").wait_for()
    assert "504" in incidentes.locator("#descricao").input_value()
    incidentes.locator("#form button.primary").click()
    incidentes.locator("[data-acao=Escalonar]").wait_for()
    assert incidentes.locator("body").evaluate("el=>el.scrollWidth<=innerWidth+1")
    if len(sys.argv)>2 and width>1100 and pages:
        p.screenshot(path=sys.argv[2])
    for nome, acao in [("Lia","Escalonar"),("Rui","Solicitar"),("Bia","Aprovar"),("Rui","Simular"),("Rui","Resolver")]:
        incidentes.locator("#papel").select_option(nome)
        incidentes.locator("#nota").fill("Conferência simulada")
        incidentes.locator("[data-acao="+acao+"]").click()
    incidentes.locator("#rascunho").click()
    desk.locator("#reply").wait_for()
    assert desk.locator("#reply").input_value()=="Conferência simulada"
    assert "Resolvido" in desk.locator("#linkedCase").inner_text()
    if pages:
        p.click("#central")
        incidentes.locator("[data-aba=Auditoria]").click()
        assert "Conferência simulada" in incidentes.locator("#tela").inner_text()
        p.click("#central")
        p.reload()
        p.locator("#central:enabled").wait_for()
        p.click("#central")
        incidentes.locator(".ticket",has_text="Vértice").first.wait_for()
    assert not errors, errors
    print("OK",url,width)
    p.close()


if __name__=="__main__":
    with sync_playwright() as pw:
        navegador=pw.chromium.launch(executable_path=shutil.which("chromium"))
        for largura in [1366,390]:
            validar(navegador,sys.argv[1],largura,"--api" not in sys.argv)
        navegador.close()
