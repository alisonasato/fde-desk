from playwright.sync_api import sync_playwright
import subprocess,pathlib,tempfile,shutil
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from functools import partial
root=pathlib.Path.cwd()
with tempfile.TemporaryDirectory() as tmp, tempfile.TemporaryDirectory() as tempdb, sync_playwright() as pw:
 shutil.copy(root/'Laboratorio.html',tmp)
 static=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=tmp))
 Thread(target=static.serve_forever,daemon=True).start()
 srv=subprocess.Popen(['node',root/'servidor.mjs'],cwd=tempdb,stdout=subprocess.PIPE,text=True)
 try:
  url=srv.stdout.readline().strip()
  keys={}
  for i in range(4):
   n,_,k=srv.stdout.readline().split()
   keys[n]=k
  b=pw.chromium.launch(executable_path=shutil.which('chromium'))
  for live in [False,True]:
   p=b.new_page(viewport={'width':1366 if live else 390,'height':840})
   p.set_default_timeout(3000)
   p.on('pageerror',lambda e:print(e))
   p.goto(url if live else f'http://127.0.0.1:{static.server_port}/Laboratorio.html')
   def login(n):
    if live:
     if p.locator('#sair').count():p.click('#sair')
     p.fill('#codigo',keys[n])
     p.click('#acesso button')
    else:p.select_option('#papel',n)
    p.wait_for_selector('.selected')
   login('Lia')
   assert p.evaluate('document.body.scrollWidth<=innerWidth')
   assert 'RB-08' not in p.content().split('<main>')[1].split('</main>')[0]
   for n,a in [('Lia','Escalonar'),('Rui','Solicitar'),('Bia','Aprovar'),('Rui','Simular'),('Rui','Resolver')]:
    login(n)
    p.fill('#nota','Validado em laboratório')
    p.click('[data-acao="'+a+'"]')
    p.wait_for_selector('[data-acao="'+a+'"]',state='detached')
   p.click('#novo')
   p.select_option('#modelo','ERP')
   p.click('#form button.primary')
   p.wait_for_selector('summary:has-text("Resolução local")')
   login('Ivo')
   p.click('[data-aba=Auditoria]')
   with p.expect_download() as download:p.click('#baixar')
   assert 'Brisa' not in download.value.path().read_text()
   print('PASS',live)
   p.close()
 finally:srv.terminate();srv.wait();static.shutdown();static.server_close()
