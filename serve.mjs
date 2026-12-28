import http from 'node:http'
import {readFile} from 'node:fs/promises'
import {extname} from 'node:path'
import {spawn} from 'node:child_process'
const port=Number(process.env.PORT||46128)
const origin='http://127.0.0.1:'+port
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.txt':'text/plain','.mjs':'text/javascript','.bcmap':'application/octet-stream'}
function open(){
  if(!process.argv.includes('--open'))return
  const browser=spawn('open',['-a','Google Chrome',origin],{stdio:'ignore'})
  browser.on('error',e=>console.warn('请打开 '+origin,e.message))
  browser.on('exit',code=>{if(code)console.warn('请打开 '+origin)})
}
const server=http.createServer(async(req,res)=>{
  if(req.headers.host!=='127.0.0.1:'+port||!['GET','HEAD'].includes(req.method)){res.writeHead(403);res.end();return}
  const path=req.url.split('?')[0]
  const name=path==='/'?'index.html':path.slice(1)
  const type=types[extname(name)]
  if(!type||name!=='pdf.worker.min.mjs'&&!/^(?:cmaps\/)?[A-Za-z0-9_-]+\.[a-z]+$/.test(name)){res.writeHead(404);res.end();return}
  try{
    const data=await readFile(new URL('./dist/'+name,import.meta.url))
    res.writeHead(200,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; worker-src 'self' blob:; font-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'",'X-Future-Home':'studio'})
    res.end(data)
  }catch(error){res.writeHead(error.code==='ENOENT'?404:500);res.end('Resource unavailable')}
})
server.on('error',async e=>{
  if(e.code==='EADDRINUSE'){
    try{
      const response=await fetch(origin,{signal:AbortSignal.timeout(2000),redirect:'error'})
      if(response.headers.get('x-future-home')==='studio'){open();return}
    }catch(error){console.warn(error.message)}
  }
  console.error('无法启动，端口可能已被占用。',e.message)
  process.exitCode=1
})
server.listen(port,'127.0.0.1',()=>{console.log('千千智能家已启动 '+origin);open()})
