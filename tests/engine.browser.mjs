import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
import {chromium} from 'playwright'

// Isolated in-memory component build. The real workspace and production
// assets are never overwritten by these checks.
const directory=fileURLToPath(new URL('..',import.meta.url))
const bundle=await build({
  stdin:{contents:`
    import './src/experience.css'
    import {mountEngine} from './src/engine.js'
    import {makeDemo,makeVilla} from './src/model.js'
    const host=document.getElementById('engine')
    const events=[]
    Object.assign(window,{host,makeDemo,makeVilla,events,mountEngine})
    window.boot=(villa=true)=>{
      const p=villa?makeVilla():makeDemo()
      window.plan=p
      window.engine=mountEngine(host,p,{onRetry:()=>events.push('retry'),onBack:()=>events.push('back')})
    }
    window.change=(stage,more={})=>window.engine.update({stage,...more})
    window.capture=()=>document.querySelector('#engine canvas').toDataURL()
  `,resolveDir:directory},
  bundle:true,write:false,outfile:resolve(directory,'engine-local.js')
})
const source=ext=>bundle.outputFiles.find(f=>f.path.endsWith(ext)).text
const browser=await chromium.launch({channel:'chrome',headless:true})
const errors=[], requests=[]
const out=process.env.ENGINE_SHOTS
if(out)await mkdir(out,{recursive:true})
async function session(width,height,reduced=false) {
  const page=await browser.newPage({viewport:{width,height},reducedMotion:reduced?'reduce':'no-preference',offline:true})
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>requests.push(r.url()))
  await page.clock.install()
  await page.setContent(`<!doctype html><html lang="zh-CN"><body><div id="app"><button id="original">编辑方案</button>
    <div id="engine" style="position:fixed;inset:0"></div></div></body></html>`)
  await page.addStyleTag({content:source('.css')})
  await page.addScriptTag({content:source('.js')})
  await page.evaluate(()=>document.querySelector('#original').focus())
  return page
}
const shot=async(page,file)=>{if(out)await page.screenshot({path:resolve(out,file+'.png')})}
const fits=async page=>{
  const report=await page.locator('.fh-engine').evaluate(e=>{
    const issues=[]
    if (e.scrollWidth>e.clientWidth+1)issues.push('horizontal scroll')
    if (e.clientHeight>=660&&e.scrollHeight>e.clientHeight+1)issues.push('vertical scroll')
    for(const el of e.querySelectorAll('button, .eng-step, .eng-summary h1, .eng-stats em, .eng-stats b')){
      if(!el.offsetWidth)continue
      const rect=el.getBoundingClientRect()
      if(rect.left<-.5||rect.right>innerWidth+.5||el.scrollWidth>el.offsetWidth+2)issues.push(el.textContent+' overflow')
    }
    return issues
  })
  assert.deepEqual(report,[])
}
try{
  for (const [w,h] of [[1440,920],[1024,768],[820,1180],[390,844],[320,667]]) {
    const page=await session(w,h)
    await page.evaluate(()=>boot())
    await page.clock.runFor(70)
    await fits(page)
    await shot(page,'engine-'+w+'-start')
    assert.equal(await page.locator('[aria-current=step]').count(),1)
    assert.equal(await page.locator('.eng-floors button').count(),4)
    assert.deepEqual(await page.locator('.eng-stats b').allTextContents(),await page.evaluate(()=>[plan.area,plan.floors.length,plan.rooms.length,plan.devices.length].map(String)))
    const start=await page.evaluate(()=>capture())
    await page.clock.runFor(200)
    assert.notEqual(start,await page.evaluate(()=>capture()),'the blueprint remains animated')
    await page.evaluate(()=>{change(1);change(2);change(3,{detail:'正在连接客厅的设备',done:13,total:73})})
    assert.equal(await page.locator('.eng-finished').count(),3)
    assert.equal(await page.locator('.eng-count').textContent(),'13 / 73')
    assert.equal(await page.locator('.eng-track').evaluate(el=>el.classList.contains('eng-known')),true)
    await shot(page,'engine-'+w+'-linked')
    await page.locator('.eng-floors button').nth(2).click()
    assert.match(await page.locator('.eng-plot').getAttribute('aria-label'),/二层/)
    await shot(page,'engine-'+w+'-floor')
    await page.getByRole('button',{name:'暂停动效'}).click()
    const paused=await page.evaluate(()=>capture())
    const seconds=async()=>(await page.locator('time').textContent()).split(':').reduce((v,n)=>v*60+Number(n),0)
    const beforeJump=await seconds()
    await page.clock.fastForward('23:07')
    await page.evaluate(()=>engine.update({stage:1,detail:'过期回执'}))
    assert.equal(paused,await page.evaluate(()=>capture()))
    const jump=await seconds()-beforeJump
    assert.ok(jump>=1387&&jump<=1389)
    assert.equal(await page.locator('.eng-detail').textContent(),'正在连接客厅的设备')
    await page.getByRole('button',{name:'播放动效'}).click()
    await page.clock.runFor(90)
    assert.notEqual(paused,await page.evaluate(()=>capture()))
    await page.evaluate(()=>change(4,{done:19,total:0}))
    assert.equal(await page.locator('.eng-count').textContent(),'')
    assert.equal(await page.locator('.eng-known').count(),0)
    await page.evaluate(()=>engine.fail(new Error('本地存储空间不足，请返回检查后重试。')))
    const failure=await page.locator('time').textContent()
    await page.clock.fastForward(16000)
    assert.equal(await page.locator('time').textContent(),failure)
    await fits(page)
    await shot(page,'engine-'+w+'-failure')
    await page.evaluate(()=>{
      for(const key of ['retry','retry','back'])document.querySelector('[data-engine="'+key+'"]').click()
    })
    assert.deepEqual(await page.evaluate(()=>events),['retry'])
    await page.evaluate(()=>{engine.destroy();engine.destroy()})
    assert.equal(await page.locator('.fh-engine').count(),0)
    assert.equal(await page.evaluate(()=>document.activeElement.id),'original')
    await page.evaluate(()=>{boot(false);change(2)})
    assert.equal(await page.locator('.eng-floors').isVisible(),false)
    await shot(page,'engine-'+w+'-flat')
    await page.evaluate(()=>engine.fail(new Error('测试返回')))
    await page.keyboard.press('Escape')
    assert.deepEqual(await page.evaluate(()=>events),['retry','back'])
    await page.close()
    console.log('PASS',w,h,'offline, progress, 23m clock jump, pause/play, floor controls, retry and return')
  }
  {
    const page=await session(1270,870,true)
    await page.evaluate(()=>{
      boot()
      const first=window.engine
      boot(false)
      first.fail('expired')
      first.update({stage:4})
      const p={...plan,title:'<img src=x onerror=alert(1)>'+('长名称'.repeat(42)),devices:undefined}
      change(1,{project:p,detail:'<script>bad script</script>',done:99,total:32})
    })
    assert.equal(await page.locator('.fh-engine').count(),1)
    assert.equal(await page.locator('#engine img, #engine script').count(),0)
    assert.equal(await page.locator('.eng-count').textContent(),'')
    assert.equal(await page.locator('[data-stat=devices] b').textContent(),'—')
    assert.equal(await page.locator('.eng-static').count(),1)
    const image=await page.evaluate(()=>capture())
    await page.clock.fastForward('20:00')
    assert.equal(image,await page.evaluate(()=>capture()))
    await page.evaluate(()=>change(2,{project:{...plan,devices:[]}}))
    assert.equal(await page.locator('[data-stat=devices] b').textContent(),'0')
    await page.evaluate(()=>change(2,{project:{rooms:[],floors:[]}}))
    assert.ok(await page.locator('.eng-empty').isVisible())
    await page.evaluate(()=>{
      engine.destroy()
      HTMLCanvasElement.prototype.getContext=()=>null
      window.engine=mountEngine(host,plan,{onRetry:async()=>{throw Error('重试失败')},onBack:()=>events.push('returned')})
      engine.fail('测试')
    })
    assert.match(await page.locator('.eng-empty').textContent(),/浏览器/)
    await page.locator('[data-engine=retry]').click()
    assert.equal(await page.locator('[role=alert]').textContent(),'重试失败')
    await page.locator('[data-engine=back]').click()
    assert.deepEqual(await page.evaluate(()=>events),['returned'])
    await page.close()
    console.log('PASS reduced motion, empty/invalid progress, unsafe labels, remount, fallback and rejected callback')
  }
  assert.deepEqual(errors,[])
  assert.deepEqual(requests,[])
}finally{await browser.close()}
