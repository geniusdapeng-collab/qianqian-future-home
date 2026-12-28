// Core UI acceptance for an already-running local studio. No rebuild and no access to a personal profile.
// Coverage here follows the same project through 3D, point plans, quoting and offline export.
// File imports have their own test in tests/intake.browser.mjs.
import assert from 'node:assert/strict'
import {copyFile,mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {chromium} from 'playwright'
import {makeDemo,makeVilla,catalog} from '../src/model.js'

const port=Number(process.env.PORT || 46128)
const origin='http://127.0.0.1:'+port
const demo=makeDemo(),villa=makeVilla()
const baseCost=p=>p.devices.reduce((sum,d)=>sum+catalog[d.kind].price,0)
const onFloor=(p,floor,ceiling=false)=>p.devices.filter(d=>p.rooms.find(r=>r.id===d.roomId).floor===floor && (!ceiling || catalog[d.kind].mount==='ceiling'))

async function serverChecks(){
  const request=(path,method='GET')=>fetch(origin+path,{method,redirect:'error',signal:AbortSignal.timeout(8000)})
  const response=await request('/','HEAD')
  assert.equal(response.headers.get('x-future-home'),'studio','请先在本机启动工作台')
  for(const path of ['/src/main.js','/package.json','/tests/browser.mjs','/example/云栖雅苑-互动演示.html']){
    assert.equal((await request(path)).status,404,path)
  }
  assert.equal((await request('/','POST')).status,403)
  console.log('静态文件范围与 HTTP 方法限制通过')
}

const pageButton=(page,key)=>page.locator('[data-page="'+key+'"]')
const action=(page,key)=>page.locator('[data-act="'+key+'"]')
const device=(page,id)=>page.locator('[data-device="'+id+'"]')
const floorPicker=(page,key)=>page.locator('.floors [data-floor="'+key+'"]')
const outputButton=(page,key)=>page.locator('[data-do="'+key+'"]')
const selectRoom=(page,id)=>page.locator('.room-options select').selectOption(id)
const scene=(page,key)=>page.locator('[data-scene="'+key+'"]')

async function instantScenes(page){
  const guide=action(page,'guide')
  assert.equal(await guide.getAttribute('aria-pressed'),'true')
  await guide.click()
  assert.equal(await guide.getAttribute('aria-pressed'),'false')
}

async function rendered(page){
  await page.locator('.experience canvas').waitFor()
  await page.locator('.model .generating').waitFor({state:'detached'})
  const visible=await page.locator('.model canvas').evaluate(canvas=>{
    const sample=document.createElement('canvas')
    sample.width=64;sample.height=64
    const ctx=sample.getContext('2d')
    ctx.drawImage(canvas,0,0,64,64)
    const rgba=ctx.getImageData(0,0,64,64).data
    let opaque=0
    for(let i=3;i<rgba.length;i+=4)if(rgba[i]>100)opaque++
    return opaque
  })
  assert.ok(visible>80,'3D 视口没有有效像素')
}

async function layout(page){
  const overflow=await page.evaluate(()=>[...document.querySelectorAll('body,.appbar,.experience,.outputs,.out-wrap,.custom-editor')]
    .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className))
  assert.deepEqual(overflow,[])
}

async function download(page,control){
  const [file]=await Promise.all([page.waitForEvent('download'),control.click()])
  const path=await file.path()
  assert.ok(path)
  return {path,content:await readFile(path,'utf8'),name:file.suggestedFilename()}
}

function monitor(context,offline=false){
  const errors=[]
  context.setDefaultTimeout(40000)
  context.on('page',page=>{
    page.on('pageerror',e=>errors.push(e.message))
    page.on('response',r=>{if(r.status()>=400)errors.push([r.status(),r.url().slice(0,120)])})
    page.on('request',r=>{
      const url=new URL(r.url())
      if(['blob:','data:'].includes(url.protocol))return
      if(offline?url.protocol!=='file:':url.origin!==origin)errors.push(url.origin)
    })
  })
  return errors
}

async function oneRoom(page){
  await rendered(page)
  await layout(page)
  assert.match(await page.locator('.info-block').innerText(),/云栖雅苑/)
  const lamp=device(page,'dliving_light')
  const toggle=lamp.getByRole('switch')
  assert.equal(await toggle.getAttribute('aria-checked'),'true')
  await toggle.click()
  assert.equal(await toggle.getAttribute('aria-checked'),'false')
  await toggle.click()
  await lamp.locator('input').press('ArrowLeft')
  assert.equal(await lamp.locator('input').inputValue(),'79')
  await action(page,'top').click()
  assert.equal(await action(page,'top').getAttribute('aria-pressed'),'true')
  await action(page,'ceiling').click()
  assert.equal(await page.locator('[data-point]').count(),onFloor(demo,'f1',true).length)
  await page.locator('[data-point="dliving_light"]').click()
  assert.equal(await toggle.getAttribute('aria-checked'),'false')
  await action(page,'solo').click()
  assert.equal(await page.locator('[data-point]').count(),5)
  await action(page,'reset').click()
  await instantScenes(page)
  await scene(page,'cinema').click()
  assert.match(await lamp.innerText(),/亮度 6%/)
  assert.match(await device(page,'dliving_curtain').innerText(),/已合拢/)
  await selectRoom(page,'bedroom')
  assert.match(await device(page,'dbedroom_light').innerText(),/已关闭/)
  await scene(page,'home').click()
  await page.locator('#library').click()
  await page.locator('.projects button').filter({hasText:villa.title}).click()
  await rendered(page)
}

const targets=[['df1r0_light',33,'f1r0'],['df2r0_ac',24,'f2r0'],['df3r0_spot',17,'f3r0']]
const customName='跨层夜读 & 家'
async function verifyCustom(page){
  for(const [id,value,room] of targets){
    await selectRoom(page,room)
    assert.equal(await device(page,id).locator('input').inputValue(),String(value))
  }
}
async function villaScenes(page){
  await floorPicker(page,'all').click()
  await page.locator('.level-tags button').first().waitFor()
  assert.equal(await page.locator('.level-tags button').count(),3)
  await action(page,'ceiling').click()
  for(const f of villa.floors){
    await floorPicker(page,f.id).click()
    assert.match(await page.locator('.panel-heading').innerText(),new RegExp(f.height+' m'))
    assert.equal(await page.locator('[data-point]').count(),onFloor(villa,f.id,true).length)
  }
  await action(page,'iso').click()
  await action(page,'create').click()
  const form=page.locator('.custom-editor')
  await form.locator('input[name=title]').fill(customName)
  await form.locator('select[name=hour]').selectOption('21')
  const submit=form.getByRole('button',{name:'保存并体验'})
  await submit.click()
  assert.match(await page.locator('.inline-toast').innerText(),/至少勾选/)
  for(const [id,value] of targets){
    const box=form.locator('input[type=checkbox][value="'+id+'"]')
    await box.check()
    await box.locator('../..').locator('input[type=number]').fill(String(value))
  }
  await layout(page)
  await submit.click()
  await form.waitFor({state:'detached'})
  assert.match(await page.locator('.mode-feedback').textContent(),/3 层 3 个空间联动/)
  await verifyCustom(page)
  await instantScenes(page)
  await scene(page,'away').click()
  await page.getByTitle(customName,{exact:true}).click()
  await verifyCustom(page)
}

async function planning(page){
  await pageButton(page,'plan').click()
  await layout(page)
  const floor=page.locator('[data-pick=floor]')
  assert.equal(await floor.inputValue(),'f3')
  await page.locator('[data-layer=ceiling]').click()
  for(const f of villa.floors){
    await floor.selectOption(f.id)
    assert.equal(await page.locator('[data-pin]').count(),onFloor(villa,f.id,true).length)
    assert.equal(Number(await page.locator('[data-dim=height]').inputValue()),f.height)
  }
  await page.locator('[data-pick=kind]').selectOption('spot')
  await outputButton(page,'add').click()
  assert.equal(await page.locator('[data-pin]').count(),onFloor(villa,'f3',true).length+1)
  await outputButton(page,'remove').click()
  assert.equal(await page.locator('[data-pin]').count(),onFloor(villa,'f3',true).length)
  await outputButton(page,'undo').click()
  const svg=await download(page,outputButton(page,'svg'))
  assert.equal(await page.evaluate(text=>new DOMParser().parseFromString(text,'image/svg+xml').querySelectorAll('svg.out-map').length,svg.content),3)
  const ceiling=await download(page,outputButton(page,'csv'))
  assert.match(ceiling.content,/天花/)
  assert.doesNotMatch(ceiling.content,/"墙面"|"地面"|"台面"/)
  await pageButton(page,'list').click()
  await layout(page)
  const list=await download(page,outputButton(page,'csv'))
  assert.equal(list.content.match(/^"P\d+"/gm)?.length,villa.devices.length+1)
  await pageButton(page,'quote').click()
  await layout(page)
  const total=baseCost(villa)+catalog.spot.price
  assert.ok((await page.locator('.out-total strong').innerText()).includes(total.toLocaleString('zh-CN')))
  await page.locator('[data-key=service]').fill('150.23')
  await page.locator('[data-key=discount]').fill('99999999')
  assert.match(await page.locator('.out-total [role=alert]').innerText(),/优惠不能高于/)
  await page.locator('[data-key=discount]').fill('23.21')
  await page.locator('[data-key=store]').fill('离线访客禁止随附的门店名称')
  const quote=await download(page,outputButton(page,'csv'))
  assert.ok(quote.content.includes((total+127.02).toFixed(2)))
  for(const f of villa.floors)assert.ok(quote.content.includes(f.name))
  await page.locator('#library').click()
  await page.locator('#pop [data-close]').click()
  await page.reload()
  await rendered(page)
  assert.match(await page.locator('.info-block').innerText(),/松庭别墅/)
  await instantScenes(page)
  await page.getByTitle(customName,{exact:true}).click()
  await verifyCustom(page)
}

async function offlineGuest(page,browser,options){
  await page.locator('#share').click()
  const file=await download(page,page.locator('#download'))
  for(const text of [villa.client,villa.profile,villa.needs,villa.preferences,'离线访客禁止随附的门店名称'])assert.ok(!file.content.includes(text),'离线文件不应带出内部资料')
  const context=await browser.newContext({...options,offline:true})
  const errors=monitor(context,true)
  const folder=await mkdtemp(join(tmpdir(),'future-home-guest-'))
  try{
    const html=join(folder,'演示.html')
    await copyFile(file.path,html)
    const guest=await context.newPage()
    await guest.goto(pathToFileURL(html).href)
    await rendered(guest)
    const payload=JSON.parse(await guest.locator('#data').textContent())
    assert.equal(payload.devices.length,villa.devices.length+1)
    assert.deepEqual(Object.keys(payload).sort(),['decor','area','style','floors','rooms','palette','devices','custom','comfort','hour','scene'].sort())
    assert.equal(await guest.locator('#library,#edit,.cost-link,[data-act=create]').count(),0)
    await instantScenes(guest)
    await scene(guest,'away').click()
    await guest.getByTitle(customName,{exact:true}).click()
    await verifyCustom(guest)
    await guest.getByRole('button',{name:'重置演示'}).click()
    await rendered(guest)
    await layout(guest)
    assert.deepEqual(errors,[])
  }finally{await context.close();await rm(folder,{recursive:true,force:true})}
}

async function conflict(page,context){
  const other=await context.newPage()
  await other.goto(origin)
  await rendered(other)
  const service=p=>p.locator('[data-key=service]')
  for(const p of [page,other])await pageButton(p,'quote').click()
  await service(page).fill('111')
  await page.locator('#library').click()
  await page.locator('#pop [data-close]').click()
  await service(other).fill('222')
  await other.locator('#unsaved').waitFor()
  assert.match(await other.locator('#unsaved').innerText(),/其他窗口已修改/)
  await other.locator('#unsaved').click()
  await other.locator('#copy').click()
  await rendered(other)
  assert.match(await other.locator('h1').innerText(),/副本/)
  await pageButton(other,'quote').click()
  assert.equal(await service(other).inputValue(),'222')
  await other.locator('#library').click()
  await other.locator('.projects button').filter({hasText:'松庭别墅 · 样板间'}).click()
  await rendered(other)
  await pageButton(other,'quote').click()
  assert.equal(await service(other).inputValue(),'111')
  await other.close()
}

await serverChecks()
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
  for(const width of [1340,375]){
    const options={viewport:{width,height:885},reducedMotion:'reduce',hasTouch:width<500,isMobile:width<500}
    const context=await browser.newContext(options)
    const errors=monitor(context)
    try{
      const page=await context.newPage()
      await page.goto(origin)
      await oneRoom(page)
      console.log(width,'单房调节、天花热点与场景通过')
      await villaScenes(page)
      console.log(width,'三层设备与自定义联动通过')
      await planning(page)
      console.log(width,'点位编辑、清单、报价、SVG/CSV 与重载通过')
      await offlineGuest(page,browser,options)
      console.log(width,'访客离线与隐私验证通过')
      if(width>500)await conflict(page,context)
      assert.deepEqual(errors,[])
    }finally{await context.close()}
  }
}finally{await browser.close()}
console.log('核心演示验收通过，包含桌面端双页签冲突保护。')
