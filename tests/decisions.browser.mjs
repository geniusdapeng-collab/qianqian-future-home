import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {readFile,mkdir} from 'node:fs/promises'

const origin='http://127.0.0.1:'+Number(process.env.PORT||46128)
const shots=process.env.DECISION_SHOTS
if(shots)await mkdir(shots,{recursive:true})
const browser=await chromium.launch({channel:'chrome',headless:true})

async function check(width){
  const mobile=width<500
  const context=await browser.newContext({viewport:{width,height:mobile?844:940},isMobile:mobile,hasTouch:mobile,reducedMotion:'reduce'})
  const errors=[]
  context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)))
  context.on('request',r=>{
    const url=new URL(r.url())
    if(url.origin!==origin&&!['data:','blob:'].includes(url.protocol))errors.push(url.origin)
  })
  const page=await context.newPage()
  page.setDefaultTimeout(30000)
  const at=s=>page.locator(s)
  const click=s=>at(s).click()
  const fill=(s,v)=>at(s).fill(v)
  const pick=(s,v)=>at(s).selectOption(v)
  const text=s=>at(s).innerText()
  const ready=()=>at('[data-act=present]:enabled').waitFor()
  const film=()=>at('.film[data-phase]').waitFor()
  const exit=async()=>{await click('[data-film=close]');await at('.film').waitFor({state:'detached'})}
  const download=async selector=>{
    const [file]=await Promise.all([page.waitForEvent('download'),click(selector)])
    return readFile(await file.path(),'utf8')
  }
  const picture=async key=>{
    const wide=await page.evaluate(()=>[...document.querySelectorAll('.appbar,.decisions,.decision-page,.decisions-scroll,.film,.film-head,.film-side,.run-panel,.tuning')]
      .filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+1).map(e=>[e.className,e.scrollWidth,e.clientWidth]))
    assert.deepEqual(wide,[],key)
    if(shots)await page.screenshot({path:shots+'/'+width+'-'+key+'.jpg',quality:93})
  }
  const frame=()=>at('.film canvas').evaluate(async c=>{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
    const small=document.createElement('canvas')
    small.width=128;small.height=80
    const ctx=small.getContext('2d')
    ctx.drawImage(c,0,0,128,80)
    return [...ctx.getImageData(0,0,128,80).data]
  })
  const diff=(a,b)=>a.reduce((sum,v,i)=>sum+Math.abs(v-b[i]),0)/a.length
  try{
    await page.goto(origin)
    await ready()
    await picture('studio')
    await click('#decide')
    await at('[data-cmp=delta]').waitFor()
    assert.match(await text('[data-cmp=delta]'),/少.*1,290.00/)
    assert.equal(await at('[data-cmp=device]').inputValue(),'dliving_curtain')
    assert.equal(await at('[data-cmp-scene]').count(),6)
    await picture('compare')
    await click('[data-cmp=play-a]')
    await film()
    await click('button[data-phase=after]')
    const a=await frame()
    assert.match(await text('.run-heading'),/客厅/)
    assert.match(await text('.run-list'),/电动窗帘/)
    await picture('plan-a')
    await click('[data-film=alternate]')
    await at('.film[data-phase=after]').waitFor()
    assert.match(await text('.visit-caption'),/^B/)
    assert.equal(await text('.visit-caption small'),'回家 → 观影')
    assert.match(await text('.run-overlay'),/回家 → 观影/)
    assert.match(await text('.run-heading'),/客厅/)
    assert.doesNotMatch(await text('.run-list'),/电动窗帘/)
    const b=await frame()
    await picture('plan-b')
    await click('[data-film=alternate]')
    await at('.film[data-phase=after]').waitFor()
    assert.match(await text('.visit-caption'),/^A/)
    const back=await frame()
    console.log(width,'A/B mean channel distance',diff(a,b),'A/A',diff(a,back))
    assert.ok(diff(a,b)>.05&&diff(a,back)<.2)
    await exit()
    await click('[data-cmp=undo]')
    assert.match(await text('[data-cmp=delta]'),/同价/)
    await click('[data-tab=family]')
    await click('[data-family=suggest]')
    assert.equal(await at('[data-person]').count(),3)
    await fill('[data-pref=name]','家人隐私<&>')
    await fill('[data-pref=light]','101')
    assert.ok(await at('[data-family=save]').isDisabled())
    await fill('[data-pref=light]','37')
    await fill('[data-pref=wake]','06:43')
    await picture('family')
    await click('[data-family=single]')
    await film()
    await click('button[data-phase=after]')
    assert.match(await text('.run-list'),/37%/)
    assert.equal(await at('[data-tune]').count(),0)
    await exit()
    const count=await at('[data-moment]').count()
    assert.ok(count>=5)
    await click('[data-family=day]')
    await film()
    const picker='[data-moment-pick]'
    assert.equal(await at(picker+' option').count(),count)
    await click('[data-film=play]')
    await page.waitForFunction(()=>document.querySelector('[data-moment-pick]').selectedIndex===1)
    await pick(picker,String(count-1))
    assert.match(await text('.visit-caption'),/睡眠|晚安/)
    assert.match(await text('.visit-caption small'),/^上一时段 → /)
    assert.equal(await text('[data-film=record]'),'录制本段')
    await picture('day')
    await exit()
    await click('[data-family=save]')
    await at('[data-section=family][data-dirty=false]').waitFor()
    await click('[data-tab=commission]')
    await pick('[data-commission-scene]','cinema')
    assert.equal(await at('[data-commission-row]').count(),39)
    const first='[data-commission-row=P01] '
    await fill(first+'[data-actual]','56')
    await pick(first+'[data-result]','pass')
    await click('[data-commission-save]')
    assert.match(await text(first+'.cm-error'),/不同/)
    assert.ok(await at('[data-commission-csv]').isDisabled())
    await fill(first+'[data-actual]','6')
    await fill(first+'[data-note]','内部验收<&>')
    await click('[data-commission-protocol] summary')
    const template=JSON.parse(await download('[data-commission-template]'))
    assert.equal(template.points[0].point,'P01')
    const stamp=Date.now()-3000
    const receipt={format:'future-home/receipt-1',binding:template.binding,readAt:stamp,readings:[
      {point:'P01',kind:'light',value:6,reportedAt:stamp},
      {point:'P02',kind:'spot',value:15,reportedAt:stamp}]}
    const load=data=>at('[data-commission-import]').setInputFiles({name:'receipt.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))})
    await load({...receipt,binding:'wrong'})
    await at('[data-commission-message][data-error=true]').waitFor()
    assert.match(await text('[data-commission-message]'),/不匹配/)
    await load(receipt)
    await at('.cm-read[data-match=true]').waitFor()
    assert.equal(await at('.cm-read[data-match=false]').count(),1)
    assert.equal(await at('[data-commission-row=P02] [data-result]').inputValue(),'pending')
    await click('[data-commission-save]')
    await at('[data-commission-csv]:enabled').waitFor()
    assert.match(await text('[data-commission-progress]'),/通过 1/)
    await at('.decisions-scroll').evaluate(el=>el.scrollTop=0)
    await picture('commission')
    const csv=await download('[data-commission-csv]')
    assert.match(csv,/P01.*内部验收.*读数相符/)
    assert.match(csv,/P02.*读数有差异/)
    assert.equal(csv.trim().split('\n').length,40)
    await click('[data-return]')
    await ready()
    await page.reload()
    await ready()
    await click('#decide')
    await click('[data-tab=commission]')
    assert.equal(await at(first+'[data-result]').inputValue(),'pass')
    await click('[data-tab=family]')
    assert.equal(await at('[data-pref=name]').inputValue(),'家人隐私<&>')
    await click('[data-family=copy]')
    await at('.decisions').waitFor({state:'detached'})
    await ready()
    assert.match(await text('h1'),/家庭版/)
    await click('#decide')
    await click('[data-tab=commission]')
    await pick('[data-commission-scene]','cinema')
    assert.equal(await at(first+'[data-result]').inputValue(),'pending')
    await click('[data-return]')
    await click('[data-act=present]')
    await click('[data-film=try]')
    await pick('[data-run=from]','home')
    await pick('[data-run=target]','cinema')
    await click('[data-chapter=room1]')
    await click('[data-tune=open]')
    await pick('[data-tune=device]','dliving_light')
    const before=await frame()
    await fill('[data-adjust]','64')
    await at('[data-adjust]').press('ArrowRight')
    const updated=await frame()
    assert.ok(diff(before,updated)>.25,'灯光调节应改变三维画面')
    assert.equal(await at('[data-adjust]').inputValue(),'65')
    await picture('tuning')
    await click('[data-tune=replay]')
    await at('.film[data-playing=true]').waitFor()
    await at('.film[data-phase=after][data-playing=false]').waitFor()
    await fill('[data-tune=name]','观影柔光版')
    await click('[data-tune=save]')
    await at('.film').waitFor({state:'detached'})
    await ready()
    assert.match(await text('h1'),/观影柔光版/)
    await click('#share')
    const html=await download('#download')
    const data=JSON.parse(html.match(/<script id="data" type="application\/json">(.*?)<\/script>/s)[1])
    assert.doesNotMatch(JSON.stringify(data),/家人隐私|内部验收|commission|household|06:43|pricing|pointNo|reportedAt/)
    assert.ok(data.custom.some(x=>x.name.includes('晨起')))
    assert.equal(data.overrides.find(a=>a.id==='dliving_light'&&a.scene==='cinema').value,65)
    await click('#decide')
    await pick('[data-cmp=plan]','sample')
    assert.match(await text('[data-cmp=delta]'),/同价/)
    assert.match(await text('.cmp-box > .cmp-row:nth-of-type(2)'),/65%/)
    await click('[data-return]')
    await ready()
    assert.deepEqual(errors,[])
    console.log('PASS',width,'两案切换、移除复原、成员与时间线、回读、验收、重载、调节、另存、导出')
  }catch(error){
    if(shots)await page.screenshot({path:shots+'/'+width+'-failed.jpg'})
    console.error(errors,await at('body').innerText().then(s=>s.slice(-850)))
    throw error
  }finally{await context.close()}
}

// Use two real pages sharing the same database. A write from the stale
// page must not erase the first consultant's work or discard its own edits.
async function storage(denied){
  const width=denied?320:820
  const context=await browser.newContext({viewport:{width,height:denied?667:1024},reducedMotion:'reduce'})
  const errors=[]
  context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)))
  if(denied)await context.addInitScript(()=>{
    IDBFactory.prototype.open=()=>{throw new DOMException('存储权限被拒绝','SecurityError')}
  })
  async function open(){
    const page=await context.newPage()
    await page.goto(origin)
    await page.locator('[data-act=present]:enabled').waitFor()
    await page.click('#decide')
    await page.click('[data-tab=family]')
    return page
  }
  try{
    const page=await open()
    const other=denied?null:await open()
    const edit=async(p,name)=>{
      await p.click('[data-family=suggest]')
      await p.fill('[data-pref=name]',name)
      await p.click('[data-family=save]')
    }
    if(other){
      await edit(other,'已保存')
      await other.waitForSelector('[data-section=family][data-dirty=false]')
    }
    await edit(page,'未写入的草稿')
    await page.locator('.fam-status.fam-error').waitFor()
    assert.match(await page.innerText('.fam-status'),denied?/存储不可用/:/其他窗口/)
    assert.equal(await page.inputValue('[data-pref=name]'),'未写入的草稿')
    assert.equal(await page.locator('[data-family=save]').isEnabled(),true)
    await page.click('[data-tab=compare]')
    await page.click('[data-cmp=save]')
    assert.match(await page.innerText('[data-cmp=error]'),/另一个页面/)
    await page.click('[data-tab=family]')
    await page.click('[data-family=reset]')
    await page.click('[data-tab=compare]')
    if(denied){
      await page.click('[data-cmp=save]')
      await page.locator('[data-cmp=error]:visible').waitFor()
      assert.match(await page.innerText('[data-cmp=error]'),/存储不可用/)
    }else{
      const current=await open()
      assert.equal(await current.inputValue('[data-pref=name]'),'已保存')
      await current.click('[data-tab=compare]')
      await current.click('[data-cmp=save]')
      await current.locator('.decisions').waitFor({state:'detached'})
      assert.match(await current.innerText('h1'),/减 P06/)
      await current.click('#decide')
      await current.selectOption('[data-cmp=plan]','sample')
      assert.match(await current.innerText('[data-cmp=delta]'),/多.*1,290.00/)
    }
    assert.deepEqual(errors,[])
    console.log('PASS',width,denied?'拒绝存储、草稿保护与另存错误':'并发存储冲突、保留原件、试减另存与反向核价')
  }finally{await context.close()}
}

try{
  for(const width of [1440,375])await check(width)
  for(const denied of [true,false])await storage(denied)
}finally{await browser.close()}
