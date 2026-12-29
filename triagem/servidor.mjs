import {createServer} from 'node:http'
import {randomBytes} from 'node:crypto'
import {readFileSync,writeFileSync,renameSync,existsSync} from 'node:fs'
import {executar,iniciar,painel,pessoas} from './motor.mjs'
const ler=nome=>readFileSync(new URL(nome,import.meta.url),'utf8')
const html=ler('interface.html')
if(process.argv.includes('--offline')){
  const motor=ler('motor.mjs').replaceAll('export ','')
  writeFileSync('Laboratorio.html',html.replace('// MOTOR',()=>motor).replace('const local=false','const local=true'))
}else{
  const arquivo='triagem.local.json'
  let banco=existsSync(arquivo)?JSON.parse(readFileSync(arquivo,'utf8')):iniciar()
  const chaves=new Map()
  const host='127.0.0.1:8310'
  const server=createServer(async(req,res)=>{
    function responder(codigo,valor){
      res.writeHead(codigo,{'Content-Type':'application/json','Cache-Control':'no-store'})
      res.end(JSON.stringify(valor))
    }
    if(req.headers.host!==host||req.headers.origin&&req.headers.origin!=='http://'+host)return responder(403,{})
    if(req.method==='GET'&&req.url==='/'){
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','X-Frame-Options':'DENY'})
      return res.end(html)
    }
    const nome=chaves.get(req.headers.authorization)
    if(!nome)return responder(401,{erro:'Código de sessão inválido.'})
    if(req.method==='GET'&&req.url==='/painel')return responder(200,painel(banco,nome))
    if(req.method!=='POST'||req.url!=='/acao'||req.headers['content-type']!=='application/json')return responder(400,{})
    try{
      let body=''
      req.setEncoding('utf8')
      for await(const parte of req){
        body+=parte
        if(body.length>25000)return responder(413,{erro:'Entrada grande demais.'})
      }
      const copia=structuredClone(banco)
      const resultado=executar(copia,nome,JSON.parse(body))
      writeFileSync(arquivo+'.tmp',JSON.stringify(copia,null,2),{mode:0o600})
      renameSync(arquivo+'.tmp',arquivo)
      banco=copia
      responder(resultado.erro?403:200,resultado)
    }catch{responder(400,{erro:'Falha ao ler ou salvar o pedido.'})}
  })
  server.listen(8310,'127.0.0.1',()=>{
    console.log('http://'+host)
    for(const [nome,{papel}] of Object.entries(pessoas)){
      const chave=randomBytes(18).toString('hex')
      chaves.set('Bearer '+chave,nome)
      console.log(nome,papel,chave)
    }
  })
}
