// Start an isolated loopback studio, then run each Chrome suite in its own
// process. The launcher never reuses a store or a logged-in browser profile.
import {once} from 'node:events'
import {createServer} from 'node:net'
import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {access} from 'node:fs/promises'
const cwd=fileURLToPath(new URL('../',import.meta.url))
const suites=['browser','intake.browser','indoor.browser','capacity.browser','decor.browser',
  'villa-decor.browser','snapshot.browser','tour-panel.browser','playback.browser',
  'engine.browser','engine.preview','engine.integration','lightbox.browser','presentation.browser','rehearsal.browser','decisions.browser']
await access(new URL('../dist/index.html',import.meta.url))
const listener=createServer()
listener.listen(0,'127.0.0.1')
await once(listener,'listening')
const port=listener.address().port
await new Promise((resolve,reject)=>listener.close(e=>e?reject(e):resolve()))
const env={...process.env,PORT:String(port)}
const server=spawn(process.execPath,['serve.mjs'],{cwd,env,stdio:['ignore','pipe','inherit']})
let active
function cancel(){
  if(active)active.kill()
  server.kill()
}
process.on('SIGINT',cancel)
process.on('SIGTERM',cancel)
try{
  const [line]=await once(server.stdout,'data',{signal:AbortSignal.timeout(8000)})
  if(!line.toString().includes('127.0.0.1:'+port))throw Error('本机服务启动失败')
  for(const name of suites){
    console.log('▶ '+name)
    active=spawn(process.execPath,['tests/'+name+'.mjs'],{cwd,env,stdio:'inherit',timeout:240000})
    const [code,signal]=await once(active,'exit')
    active=null
    if(code!==0)throw Error(name+' 未通过 · '+(signal||code))
  }
  console.log('PASS '+suites.length+' 个浏览器测试套件')
}finally{
  process.off('SIGINT',cancel)
  process.off('SIGTERM',cancel)
  cancel()
}
