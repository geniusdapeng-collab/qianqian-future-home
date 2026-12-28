// Against the built studio. Every session has an isolated Chrome profile.
// Failure injections below affect this page only, never the production app.
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'

const origin='http://127.0.0.1:'+Number(process.env.PORT||46128)
const out=process.env.ENGINE_SHOTS
if(out)await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome',headless:true})
const errors=[]
const shot=async(page,name)=>{if(out)await page.screenshot({path:resolve(out,name+'.png')})}
async function open(width,height,denyStorage=false){
  const page=await browser.newPage({viewport:{width,height}})
  page.setDefaultTimeout(40000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',req=>{
    const url=new URL(req.url())
    if(url.origin!==origin&&!['blob:','data:'].includes(url.protocol))errors.push(url.origin)
  })
  if(denyStorage)await page.addInitScript(()=>{
    IDBFactory.prototype.open=()=>{throw new DOMException('Storage unavailable','SecurityError')}
  })
  const res=await page.goto(origin)
  assert.equal(res.headers()['x-future-home'],'studio')
  await page.locator('.experience canvas').waitFor()
  await page.locator('.model .generating').waitFor({state:'detached'})
  await page.evaluate(()=>{
    const find=s=>document.querySelector(s)
    window.trace={stages:[],puts:[],commits:[],faults:[]}
    window.original=find('#stage .experience')
    const monitor=new MutationObserver(()=>{
      const engine=find('.fh-engine')
      if(!engine||engine.querySelector('.eng-close'))return
      if(!find('#app').inert||!find('.intake button[type=submit]').disabled)trace.faults.push('editor active')
      const stage=Number(engine.dataset.stage)
      if(stage!==trace.stages.at(-1))trace.stages.push(stage)
    })
    monitor.observe(document.body,{subtree:true,childList:true,attributeFilter:['data-stage']})
    const getContext=HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext=function(type,...args){
      if(window.denyWebGL&&type==='webgl2'&&this.closest('.engine-candidate'))return null
      return getContext.call(this,type,...args)
    }
    // Register before the app installs its oncomplete promise resolver.
    const transact=IDBDatabase.prototype.transaction
    IDBDatabase.prototype.transaction=function(stores,mode,...args){
      const tx=transact.call(this,stores,mode,...args)
      if(stores==='plans'&&mode==='readwrite'&&find('.fh-engine')){
        const title=find('.eng-name').textContent
        tx.addEventListener('complete',()=>{
          if(!find('.fh-engine'))trace.faults.push('engine removed before commit')
          trace.commits.push(title)
        })
      }
      return tx
    }
    const put=IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put=function(plan,...args){
      if(this.name==='plans'&&find('.fh-engine')){
        const firstFrame=find('.engine-candidate canvas')&&!find('.engine-candidate .generating')
        if(!firstFrame)trace.faults.push('write before first frame')
        if(find('.eng-detail').textContent!=='正在保存到本机方案库')trace.faults.push('wrong save status')
        trace.puts.push(plan.title)
      }
      return put.call(this,plan,...args)
    }
    window.plans=(conflict=false)=>new Promise((resolve,reject)=>{
      const request=indexedDB.open('future-home-store',1)
      request.onerror=()=>reject(request.error)
      request.onsuccess=()=>{
        const db=request.result
        const tx=db.transaction('plans',conflict?'readwrite':'readonly')
        const store=tx.objectStore('plans')
        const listing=store.getAll()
        listing.onsuccess=()=>{
          if(!conflict)return
          const current=listing.result.find(p=>p.id===localStorage.getItem('fh-selected'))
          store.put({...current,title:'另一个窗口',revision:current.revision+1})
        }
        tx.oncomplete=()=>{
          db.close()
          resolve(listing.result.map(p=>[p.id,p.title,p.revision]))
        }
        tx.onabort=()=>{db.close();reject(tx.error)}
      }
    })
  })
  return page
}
async function preview(page,width){
  const before=await page.evaluate(()=>plans())
  await page.locator('#library').click()
  await page.locator('#preview-engine').waitFor()
  const clipped=await page.locator('#pop').evaluate(dialog=>
    [dialog,...dialog.querySelectorAll('button')].filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.id))
  assert.deepEqual(clipped,[])
  await shot(page,'library-'+width)
  await page.locator('#preview-engine').click()
  assert.equal(await page.locator('.eng-status').textContent(),'动效预览')
  assert.equal(await page.locator('#app').evaluate(el=>el.inert),true)
  await page.locator('[data-view="1"]').click()
  assert.equal(await page.locator('.fh-engine').getAttribute('data-stage'),'1')
  await shot(page,'integrated-preview-'+width)
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.engine-overlay').count(),0)
  assert.equal(await page.locator('#app').evaluate(el=>el.inert),false)
  assert.equal(await page.evaluate(()=>original.isConnected),true)
  assert.deepEqual(await page.evaluate(()=>plans()),before)
}
async function generate(page,width,withError){
  const title='初夏新居 <A & B>'
  await page.evaluate(()=>{
    trace.stages.length=0
    window.original=document.querySelector('#stage .outputs')
  })
  const before=await page.evaluate(()=>plans())
  await page.locator('#new').click()
  await page.locator('.intake input[name=title]').fill(title)
  await page.locator('.intake [data-do=copyFloor]').click()
  await page.evaluate(fail=>{
    window.denyWebGL=fail
    const form=document.querySelector('.intake')
    form.requestSubmit()
    form.requestSubmit()
  },withError)
  if(withError){
    await page.locator('.eng-failed').waitFor()
    assert.match(await page.locator('.eng-issue [role=alert]').textContent(),/WebGL 2.*图形加速/)
    assert.deepEqual(await page.evaluate(()=>plans()),before)
    assert.equal(await page.evaluate(()=>original.isConnected),true)
    assert.equal(await page.locator('.engine-candidate').count(),0)
    await shot(page,'webgl-error-'+width)
    await page.evaluate(()=>{
      window.denyWebGL=false
      const button=document.querySelector('[data-engine=retry]')
      button.click()
      button.click()
    })
  }
  await page.locator('.intake').waitFor({state:'detached'})
  assert.equal(await page.locator('.engine-candidate,.engine-overlay,.generating').count(),0)
  assert.equal(await page.locator('.experience').count(),1)
  assert.equal(await page.locator('.info-block h1').textContent(),title)
  assert.equal(await page.locator('.floors button').count(),3)
  assert.equal(await page.evaluate(()=>original.isConnected),false)
  const after=await page.evaluate(()=>plans())
  assert.equal(after.length,before.length+1)
  assert.equal(after.find(([,label])=>label===title)[2],1)
  const round=[0,1,2,3,4]
  assert.deepEqual(await page.evaluate(()=>trace),{
    stages:withError?[...round,...round]:round,puts:[title],commits:[title],faults:[]
  })
  await page.locator('.floors button').last().click()
  await page.locator('[data-page=quote]').click()
  await page.locator('[data-page=home]').click()
  await page.locator('.model .generating').waitFor({state:'detached'})
  await page.reload()
  await page.locator('.experience canvas').waitFor()
  assert.equal(await page.locator('.info-block h1').textContent(),title)
}
async function conflict(page,width){
  await page.locator('[data-page=list]').click()
  await page.locator('#edit').click()
  await page.locator('.intake input[name=title]').fill('我保留的草稿')
  await page.evaluate(()=>plans(true))
  await page.locator('.intake button[type=submit]').click()
  await page.locator('.eng-failed').waitFor()
  assert.match(await page.locator('.eng-issue [role=alert]').textContent(),/其他窗口/)
  assert.equal(await page.locator('.engine-candidate').count(),0)
  await shot(page,'conflict-'+width)
  await page.locator('[data-engine=back]').click()
  assert.equal(await page.locator('.intake input[name=title]').inputValue(),'我保留的草稿')
  assert.equal(await page.locator('.intake button[type=submit]').isEnabled(),true)
  assert.match(await page.locator('.if-message').textContent(),/其他窗口/)
  assert.ok(await page.locator('.if-body').evaluate(el=>!el.inert&&!el.closest('[inert]')))
  assert.ok((await page.evaluate(()=>plans())).some(([,title])=>title==='另一个窗口'))
  await page.locator('.intake [data-do=back]').click()
  assert.equal(await page.locator('.outputs').count(),1)
  assert.equal(await page.locator('.engine-overlay,.engine-candidate,.experience').count(),0)
  assert.deepEqual(await page.evaluate(()=>trace),{stages:[0,1,2,3,4],puts:[],commits:[],faults:[]})
}
try{
  for(const [width,height] of [[1440,900],[375,812]]){
    const page=await open(width,height)
    await preview(page,width)
    await conflict(page,width)
    await generate(page,width,width===1440)
    await page.close()
    console.log('PASS',width,height,'preview, concurrent edit rollback, submit guard, commit after 3D, reload'+(width===1440?', WebGL retry':''))
  }
  const page=await open(320,667,true)
  await page.locator('#new').click()
  await page.locator('.intake input[name=title]').fill('离线草稿')
  await page.locator('.intake button[type=submit]').click()
  await page.locator('.eng-failed').waitFor()
  assert.match(await page.locator('.eng-issue [role=alert]').textContent(),/存储不可用/)
  await shot(page,'denied-320')
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.intake input[name=title]').inputValue(),'离线草稿')
  assert.equal(await page.locator('.intake button[type=submit]').isEnabled(),true)
  assert.equal(await page.locator('.engine-overlay').count(),0)
  await page.close()
  assert.deepEqual(errors,[])
  console.log('PASS 320 667 denied storage, Escape, retained editable draft')
}finally{await browser.close()}
