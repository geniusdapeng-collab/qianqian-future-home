import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {mkdir} from 'node:fs/promises'

const origin='http://127.0.0.1:'+Number(process.env.PORT||46128)
const shots=process.env.REHEARSAL_SHOTS
if(shots)await mkdir(shots,{recursive:true})
const demo=new URL('../'+(process.env.VOICE_FREE?'voice-free/':'')+'example/松庭别墅-分室精修.html',import.meta.url).href
const film='.film[open]'
const button=id=>'[data-film="'+id+'"]'
const chapter=i=>'[data-chapter="room'+i+'"]'
async function pixels(page){
  return page.locator('.film canvas').evaluate(async canvas=>{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
    const copy=document.createElement('canvas')
    copy.width=100;copy.height=64
    const ctx=copy.getContext('2d')
    ctx.drawImage(canvas,0,0,100,64)
    return Array.from(ctx.getImageData(0,0,100,64).data)
  })
}
const changed=(a,b)=>a.reduce((n,x,i)=>n+Number(Math.abs(b[i]-x)>8),0)/a.length

async function exercise(page,width,guest){
  page.setDefaultTimeout(16000)
  const name=width+(guest?'-villa':'-studio')
  const select=(field,value)=>page.selectOption('[data-run="'+field+'"]',value)
  const text=s=>page.locator(s).textContent()
  const click=s=>page.locator(s).click()
  const pick=async phase=>{
    await click('button[data-phase="'+phase+'"]')
    await page.waitForSelector(film+'[data-phase="'+phase+'"]')
    return pixels(page)
  }
  async function shot(key){
    const overflow=await page.locator(film).evaluate(d=>[d,...d.querySelectorAll('.film-head,.film-side,.film-footer,.run-panel,.run-select,.film-transport')]
      .filter(o=>o.scrollWidth>o.clientWidth+1).map(o=>[o.className,o.clientWidth,o.scrollWidth]))
    assert.deepEqual(overflow,[],name+' '+key)
    if(shots)await page.screenshot({path:shots+'/'+name+'-'+key+'.jpg',quality:91})
  }
  await page.goto(guest?demo:origin)
  await page.waitForSelector('[data-act=present]:enabled')
  if(process.env.VOICE_FREE){
    assert.equal(await text('[data-act=guide]'),'字幕讲解')
    await click('[data-scene=home]')
    await page.waitForSelector('.tr-player')
    assert.equal(await text('.tr-voice'),'字幕讲解')
    assert.ok(await page.locator('.tr-mute').isHidden())
    await click('[data-tour=exit]')
  }
  const input=page.locator('.appliance input').first()
  await input.press('ArrowLeft')
  const before=await input.inputValue()
  const room=await page.locator('.room-options select').inputValue()
  await click('[data-act=present]')
  await page.waitForSelector(film+'[data-frame=city]')
  await shot('city')
  await click('[data-chapter=reveal]')
  await click(button('try'))
  await page.waitForSelector(film+'[data-frame=room0][data-playing=false]')
  assert.match(await text('.run-summary'),guest?/73 台.*39 台/:/39 台.*18 台/)
  await shot('entry')
  if(!guest){
    assert.match(await text('.run-cost'),/680.00.*12,522.00/)
    assert.equal(await text(button('record')),'录制联动')
    const start=await pick('walk')
    await click(button('play'))
    await page.waitForFunction(()=>+document.querySelector('[data-knob=time]').value>80)
    await click(button('play'))
    assert.ok(changed(start,await pixels(page))>.01)
  }else{
    assert.equal(await page.locator('.run-cost,.run-list em,[data-film=record],[data-film=photos]').count(),0)
    assert.doesNotMatch(await text('.run-panel'),/¥|示例价|待核价|P\d+/)
  }
  await select('from','home')
  assert.match(await text('.run-summary'),/改变 0 台/)
  assert.equal(await page.locator('.run-cost').count(),0)
  assert.ok(await page.locator('button[data-phase=walk]').isDisabled())
  const steady=await pick('before')
  assert.ok(changed(steady,await pick('after'))<.001,'不应凭空产生设备变化')
  await select('target','cinema')
  await click(chapter(guest?4:1))
  await page.waitForSelector(film+'[data-phase=after]')
  assert.match(await text('.run-heading'),guest?/影音室/:/客厅/)
  assert.match(await text('.run-list'),/亮度 80%.*亮度 6%/)
  if(guest){
    assert.match(await text('.run-meta'),/跨层/)
    assert.ok(await page.locator('button[data-phase=walk]').isDisabled())
    assert.equal(await page.locator('.run-cost,.run-list em').count(),0)
  }else{
    assert.match(await text('.run-cost'),/4,272.00.*13,182.00/)
    assert.match(await text('.run-list'),/P09.*已关闭.*已开启/)
    assert.ok(await page.locator('button[data-phase=walk]').isEnabled())
  }
  const roomTime=await text('.film-transport output')
  const bright=await pick('before')
  await shot('before')
  const dark=await pick('after')
  const delta=changed(bright,dark)
  assert.ok(delta>.1,'观影前后 WebGL 未充分变化 '+delta)
  await shot('after')
  assert.ok(changed(bright,await pick('before'))<.003,'回看同一机位未还原')
  await pick('after')
  const locate=page.locator('[data-locate]').first()
  await locate.click()
  await page.waitForSelector('.run-pin:visible')
  const top=await pixels(page)
  assert.ok(changed(dark,top)>.1)
  await shot('locate')
  const mark=await page.locator('.run-pin').boundingBox()
  await page.locator('[data-locate]').nth(1).click()
  await pixels(page)
  assert.notDeepEqual(mark,await page.locator('.run-pin').boundingBox())
  await page.locator('[data-locate]').nth(1).click()
  assert.ok(changed(dark,await pixels(page))<.003)
  await click('[data-scope=short]')
  assert.equal(await page.locator('.film-chapters button').count(),2)
  // Render the end of the entrance before planning the next leg, as in
  // uninterrupted playback. A light projected on the floor is not a cabinet.
  if(!guest)await pick('after')
  await click(chapter(1))
  await page.waitForSelector(film+'[data-frame=room1][data-phase=after]')
  assert.match(await text('.run-heading'),guest?/影音室/:/客厅/)
  if(!guest){
    assert.ok(await page.locator('button[data-phase=walk]').isEnabled(),await text('.run-meta'))
    assert.equal(await text('.film-transport output'),roomTime)
  }
  assert.ok(changed(dark,await pixels(page))<.003)
  await shot('highlights')
  await click('[data-scope=all]')
  assert.equal(await page.locator('.film-chapters button').count(),guest?15:8)
  if(guest){
    await select('from','sleep')
    await select('target','path')
    assert.match(await text('.run-summary'),/32 台.*6 台/)
    assert.match(await text('.run-list'),/16%.*20%/)
    await click('[data-scope=short]')
    assert.equal(await page.locator('.film-chapters button').count(),3)
    assert.match(await text('.film-chapters'),/长辈房.*玄关.*客卫/)
    await shot('night')
  }else{
    await select('from','current')
    await click(chapter(1))
    assert.match(await text('.run-list'),/亮度 79%.*亮度 6%/)
    await click(button('record'))
    await page.waitForSelector(film+'.recording')
    assert.ok(await page.locator(button('tour')).isDisabled())
    await click(button('record'))
    assert.match(await text('.film-alert'),/取消/)
    assert.ok(await page.locator(button('tour')).isEnabled())
  }
  await click(button('tour'))
  await page.waitForSelector(film+'[data-frame=reveal]')
  assert.equal(await page.locator('.film-chapters button').count(),8)
  await page.keyboard.press('Escape')
  await page.locator(film).waitFor({state:'detached'})
  assert.equal(await input.inputValue(),before)
  assert.equal(await page.locator('.room-options select').inputValue(),room)
  assert.equal(await page.locator('.model canvas').count(),1)
  console.log('PASS',name,'观影前后通道变化比例',delta.toFixed(3),'回看、定位、换场、隐私及退出复位')
}
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
  for(const width of [1440,375])for(const guest of [false,true]){
    const mobile=width<500
    const page=await browser.newPage({viewport:{width,height:mobile?812:900},hasTouch:mobile,isMobile:mobile,offline:guest,reducedMotion:'reduce'})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.on('download',d=>errors.push('意外下载 '+d.suggestedFilename()))
    page.on('websocket',()=>errors.push('意外连接'))
    page.on('request',r=>{
      const url=new URL(r.url())
      if(!['blob:','data:'].includes(url.protocol)&&(guest?url.href!==demo:url.origin!==origin))errors.push(url.href.slice(0,120))
    })
    try{
      await exercise(page,width,guest)
      assert.deepEqual(errors,[])
    }catch(error){
      console.error(errors)
      if(shots)await page.screenshot({path:shots+'/error.jpg'})
      throw error
    }finally{await page.close()}
  }
}finally{await browser.close()}
