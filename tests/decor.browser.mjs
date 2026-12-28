// Against an already-running studio. Exercise its shipped UI and exported documents,
// without seeding browser storage, using a personal profile or rebuilding the app.
import assert from 'node:assert/strict'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {chromium} from 'playwright'

const origin='http://127.0.0.1:'+Number(process.env.PORT||46128)
const original={scheme:'auto',auto:'atelier',rooms:{}}
const saved={scheme:'noir',auto:'atelier',rooms:{bedroom:'ink'}}
const sceneName='试配暖光'
const store='测试门店 · 禁止随演示导出'
const act=(page,key)=>page.locator('[data-act="'+key+'"]')
const navigate=(page,key)=>page.locator('[data-page="'+key+'"]').click()
const at=(page,key)=>page.locator('[data-at="'+key+'"]')
const choose=(page,key)=>page.locator('[data-scheme="'+key+'"]').click()
const scope=(page,key)=>page.locator('[data-scope="'+key+'"]').click()
const previewRoom=(page,id)=>page.locator('[data-at-room]').selectOption(id)
const selectRoom=(page,id)=>page.locator('.room-options select').selectOption(id)
const sceneButton=page=>page.getByTitle(sceneName,{exact:true})
const title=page=>page.locator('.project-finish').textContent()

function monitor(context,offline=false){
  const errors=[]
  context.setDefaultTimeout(45000)
  context.on('page',page=>page.on('pageerror',error=>errors.push(error.message)))
  context.on('request',request=>{
    const url=new URL(request.url())
    if(['blob:','data:'].includes(url.protocol))return
    if(offline?url.protocol!=='file:':url.origin!==origin)errors.push('非预期请求 '+url.origin)
  })
  context.on('response',res=>{if(res.status()>=400)errors.push([res.status(),res.url().slice(0,100)])})
  context.on('requestfailed',req=>errors.push([req.url().slice(0,100),req.failure()?.errorText]))
  return errors
}
async function rendered(page){
  await page.locator('.experience canvas').waitFor()
  await page.locator('.model .generating').waitFor({state:'detached'})
}
async function layout(page){
  const problems=await page.evaluate(()=>{
    const nodes=document.querySelectorAll('body,.experience,.at-editor,.at-scroll,.at-heading,.at-choices,.at-foot,.at-scope,.at-exceptions')
    return [...nodes].filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className||el.tagName)
  })
  assert.deepEqual(problems,[],'软装面板不能横向溢出')
}
// Sample the rendered room independently of swatch labels. Wait for resize and WebGL frames.
async function frame(page){
  const result=await page.locator('.model canvas').evaluate(async canvas=>{
    for(let i=0;i<3;i++)await new Promise(resolve=>requestAnimationFrame(resolve))
    const sample=document.createElement('canvas')
    sample.width=64
    sample.height=48
    const ctx=sample.getContext('2d')
    ctx.drawImage(canvas,0,0,sample.width,sample.height)
    const data=ctx.getImageData(0,0,sample.width,sample.height).data
    const rgb=[]
    let opaque=0
    for(let i=0;i<data.length;i+=4){
      if(data[i+3]>100)opaque++
      rgb.push(data[i],data[i+1],data[i+2])
    }
    return {rgb,coverage:opaque/(sample.width*sample.height)}
  })
  assert.ok(result.coverage>.95,'室内画面有大面积透明区域')
  return result.rgb
}
const delta=(a,b)=>a.reduce((sum,value,i)=>sum+Math.abs(value-b[i]),0)/a.length

async function download(page,control){
  const [item]=await Promise.all([page.waitForEvent('download'),control.click()])
  const file=await item.path()
  assert.ok(file,await item.failure()||'没有下载文件')
  return {item,text:await readFile(file,'utf8')}
}
async function customer(page){
  await page.locator('#share').click()
  const {item,text}=await download(page,page.locator('#download'))
  assert.match(item.suggestedFilename(),/\.html$/)
  assert.ok(!text.includes(store),'访客文件不能携带门店信息')
  const embedded=text.match(/<script id="data" type="application\/json">(.+?)<\/script>/s)
  assert.ok(embedded,'没有找到内嵌客户数据')
  const data=JSON.parse(embedded[1])
  for(const key of ['profile','needs','pricing','budget','refs','client'])assert.ok(!Object.hasOwn(data,key))
  return {item,data}
}

// Deliberately use non-default values so resetting a plan cannot pass a before/after check.
async function documents(page,setup=false){
  const csv=async()=>(await download(page,page.locator('[data-do=csv]'))).text
  await navigate(page,'plan')
  if(setup){
    await page.locator('[data-pick=pin]').selectOption('dliving_light')
    const x=page.locator('[data-dim=u]')
    await x.fill('2.48')
    await x.blur()
  }
  const points=await csv()
  assert.match(points,/"2\.480"/)
  assert.equal(points.match(/^"P\d+"/gm)?.length,39)
  await navigate(page,'list')
  const devices=await csv()
  await navigate(page,'quote')
  if(setup){
    await page.locator('[data-key=price][data-kind=light]').fill('812.34')
    await page.locator('[data-key=service]').fill('147.80')
    await page.locator('[data-key=store]').fill(store)
  }
  // Only the calendar date may change when the test runs across local midnight.
  const quote=(await csv()).replace(/"日期","\d{4}-\d{2}-\d{2}"/,'"日期",""')
  for(const needle of [store,'812.34','147.80'])assert.ok(quote.includes(needle),needle)
  await navigate(page,'home')
  await rendered(page)
  const cost=await page.locator('.cost-link b').textContent()
  assert.match(cost,/¥/)
  return {points,devices,quote,cost}
}
async function prepareScene(page){
  await act(page,'create').click()
  const form=page.locator('.custom-editor')
  await form.locator('input[name=title]').fill(sceneName)
  await form.locator('select[name=hour]').selectOption('17')
  for(const [id,level] of [['dliving_light','67'],['dbedroom_light','37']]){
    const check=form.locator('input[type=checkbox][value="'+id+'"]')
    await check.check()
    await check.locator('../..').locator('input[type=number]').fill(level)
  }
  await form.getByRole('button',{name:'保存并体验'}).click()
  await form.waitFor({state:'detached'})
  await checkScene(page)
}
async function checkScene(page){
  assert.equal(await sceneButton(page).getAttribute('aria-pressed'),'true','当前自定义场景应保持选中')
  for(const [id,level] of [['bedroom','37'],['living','67']]){
    await selectRoom(page,id)
    assert.equal(await page.locator('[data-device="d'+id+'_light"] input').inputValue(),level)
  }
}
async function editor(page){
  await act(page,'atelier').click()
  await page.locator('.at-editor').waitFor()
  assert.equal(await page.locator('.appbar').evaluate(el=>el.inert),true)
  assert.equal(await act(page,'indoor').getAttribute('aria-pressed'),'true')
  await layout(page)
}
async function state(page,scheme,label){
  assert.equal(await page.locator('[data-scheme][aria-pressed=true]').getAttribute('data-scheme'),scheme)
  assert.equal(await page.locator('.at-current').textContent(),label)
  const board=await page.locator('.at-board').getAttribute('aria-label')
  assert.ok(board.startsWith(label.split(' · ').at(-1)+'，'))
  assert.equal(board.match(/#[\da-f]{6}/gi)?.length,5)
}
async function closeEditor(page,key){
  await at(page,key).click()
  await page.locator('.at-editor').waitFor({state:'detached'})
  assert.equal(await page.locator('.appbar').evaluate(el=>el.inert),false)
}

async function previewAndSave(page,before){
  await act(page,'indoor').click()
  await editor(page)
  await state(page,'auto','云石暖白')
  assert.equal(await at(page,'clear').isVisible(),false)
  await choose(page,'source')
  await state(page,'source','档案配色')
  await scope(page,'room')
  await choose(page,'ink')
  await state(page,'ink','单独 · 东方雅居')
  await closeEditor(page,'close')
  assert.deepEqual((await customer(page)).data,before,'取消后全屋和单间草稿均不应写入方案')

  await editor(page)
  await state(page,'auto','云石暖白')
  await act(page,'plus').click()
  const initial=await frame(page)
  await choose(page,'noir')
  await state(page,'noir','意式胡桃')
  const draft=await frame(page)
  const diff=delta(initial,draft)
  assert.ok(diff>2,'全屋换材质后室内画面未明显变化，平均通道差 '+diff)
  await page.locator('[data-compare=original]').click()
  await state(page,'noir','原版 · 云石暖白')
  assert.equal(await at(page,'save').isDisabled(),true)
  assert.ok(delta(initial,await frame(page))<diff*.45,'原版对比未还原进入编辑器前的材质或相机改变')
  await page.locator('[data-compare=draft]').click()
  assert.equal(await at(page,'save').isEnabled(),true)
  assert.ok(delta(draft,await frame(page))<diff*.45,'切回当前搭配后画面不一致')
  await previewRoom(page,'bedroom')
  await scope(page,'room')
  await state(page,'inherit','意式胡桃')
  const inherited=await frame(page)
  await choose(page,'ink')
  await state(page,'ink','单独 · 东方雅居')
  const roomDiff=delta(inherited,await frame(page))
  assert.ok(roomDiff>1,'仅此房间应改变主卧材质')
  await previewRoom(page,'living')
  await state(page,'inherit','意式胡桃')
  await choose(page,'source')
  await choose(page,'inherit')
  await state(page,'inherit','意式胡桃')
  await previewRoom(page,'bedroom')
  await scope(page,'all')
  await state(page,'noir','单独 · 东方雅居')
  assert.match(await page.locator('.at-exceptions').innerText(),/1 间保留单独搭配/)
  await layout(page)
  await at(page,'clear').click()
  await state(page,'noir','意式胡桃')
  assert.equal(await at(page,'clear').textContent(),'撤销统一')
  await at(page,'clear').click()
  await state(page,'noir','单独 · 东方雅居')
  await closeEditor(page,'save')
  await checkScene(page)
  console.log('原版对比、取消、跟随全屋、清除与撤销通过，客厅/主卧平均通道差',diff.toFixed(2),roomDiff.toFixed(2))
}

async function reopen(page,before,baseline){
  // The library flushes pending writes before showing the saved versions.
  await page.locator('#library').click()
  await page.locator('#pop [data-close]').click()
  await page.reload()
  await rendered(page)
  assert.equal(await title(page),'意式胡桃')
  await checkScene(page)
  await act(page,'indoor').click()
  await editor(page)
  await state(page,'noir','意式胡桃')
  await previewRoom(page,'bedroom')
  await scope(page,'room')
  await state(page,'ink','单独 · 东方雅居')
  await choose(page,'atelier')
  await page.keyboard.press('Escape')
  await page.locator('.at-editor').waitFor({state:'detached'})
  await checkScene(page)
  const after=await customer(page)
  assert.deepEqual(after.data,{...before,decor:saved},'精修不应改变原始色卡、设备或场景数据')
  assert.deepEqual(await documents(page),baseline,'点位、清单与门店价应逐项保留')
  return after
}

// A separate copy with the same global scheme isolates the single room change in the
// exported renderer. Comparing only against the automatic theme would miss lost overrides.
async function uniformCopy(page,after){
  await page.locator('#library').click()
  await page.locator('#copy').click()
  await page.locator('h1').filter({hasText:'副本'}).waitFor()
  await rendered(page)
  await act(page,'indoor').click()
  await editor(page)
  await at(page,'clear').click()
  await closeEditor(page,'save')
  const uniform=await customer(page)
  assert.deepEqual(uniform.data,{...after.data,decor:{...saved,rooms:{}}})
  await page.locator('#library').click()
  await page.locator('.projects button').filter({hasText:/云栖雅苑 · 样板间/}).click()
  await rendered(page)
  assert.deepEqual((await customer(page)).data,after.data,'清除副本的局部搭配不能改动原方案')
  return uniform
}

async function offline(browser,options,before,uniform,after){
  const context=await browser.newContext({...options,offline:true})
  const errors=monitor(context,true)
  const dir=await mkdtemp(join(tmpdir(),'future-home-decor-'))
  try{
    const page=await context.newPage()
    const shots=[]
    for(const [label,exported] of [['云石暖白',before],['意式胡桃',uniform],['意式胡桃',after]]){
      const file=join(dir,shots.length+'-'+label+'.html')
      await exported.item.saveAs(file)
      await page.goto(pathToFileURL(file).href)
      await rendered(page)
      const payload=JSON.parse(await page.locator('#data').textContent())
      assert.deepEqual(payload,exported.data)
      assert.equal(await title(page),label)
      assert.equal(await page.locator('[data-act=atelier],.at-editor,.cost-link,#library,#edit').count(),0)
      await checkScene(page)
      await act(page,'indoor').click()
      const living=await frame(page)
      await selectRoom(page,'bedroom')
      shots.push({living,bedroom:await frame(page)})
      await layout(page)
    }
    assert.ok(delta(shots[0].living,shots[1].living)>1,'全屋换色未改变离线客厅画面')
    const roomDiff=delta(shots[1].bedroom,shots[2].bedroom)
    assert.ok(roomDiff>1,'离线演示没有渲染主卧单独搭配')
    assert.ok(delta(shots[1].living,shots[2].living)<roomDiff*.45,'主卧精修意外改变离线客厅')
    const guide=act(page,'guide')
    assert.equal(await guide.getAttribute('aria-pressed'),'true')
    await guide.click()
    assert.equal(await guide.getAttribute('aria-pressed'),'false')
    await page.locator('[data-scene=away]').click()
    await sceneButton(page).click()
    await checkScene(page)
    await page.getByRole('button',{name:'重置演示'}).click()
    await rendered(page)
    assert.equal(await title(page),'意式胡桃')
    await checkScene(page)
    assert.deepEqual(errors,[])
  }finally{
    await context.close()
    await rm(dir,{recursive:true,force:true})
  }
}

const response=await fetch(origin+'/',{method:'HEAD',redirect:'error',signal:AbortSignal.timeout(8000)})
assert.equal(response.headers.get('x-future-home'),'studio','请先启动本地门店工作台')
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
  for(const [width,height] of [[1440,900],[375,812]]){
    const options={viewport:{width,height},reducedMotion:'reduce',hasTouch:width<500,isMobile:width<500}
    const context=await browser.newContext(options)
    const errors=monitor(context)
    try{
      const page=await context.newPage()
      await page.goto(origin)
      await rendered(page)
      assert.match(await page.locator('h1').textContent(),/云栖雅苑/)
      assert.equal(await title(page),'云石暖白')
      const baseline=await documents(page,true)
      await prepareScene(page)
      const before=await customer(page)
      assert.deepEqual(before.data.decor,original)
      assert.equal(before.data.devices.length,39)
      await previewAndSave(page,before.data)
      const after=await reopen(page,before.data,baseline)
      const uniform=await uniformCopy(page,after)
      await offline(browser,options,before,uniform,after)
      assert.deepEqual(errors,[])
      console.log('Chrome '+width+' × '+height+' · 保存重开、39 台设备、点位、场景、报价与客户离线演示通过')
    }finally{await context.close()}
  }
}finally{await browser.close()}
