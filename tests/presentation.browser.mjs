// Exercise the built studio and the self-contained customer file in isolated Chrome contexts.
// Compare actual WebGL frames so switching a label alone cannot satisfy a chapter test.
import assert from 'node:assert/strict'
import {chromium} from 'playwright'

const origin='http://127.0.0.1:'+Number(process.env.PORT||46128)
const demo=new URL('../example/松庭别墅-分室精修.html',import.meta.url).href
const chapters=['city','plan','walk','reveal','detail','light','quiet','night']
const action=(p,id)=>p.locator('[data-film="'+id+'"]')
const knob=(p,id)=>p.locator('[data-knob="'+id+'"]')
const entry=p=>p.locator('[data-act=present]')
const film=p=>p.locator('dialog.film')

async function frame(page,selector='.film-image canvas'){
  const rgba=await page.locator(selector).evaluate(async canvas=>{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
    const buffer=document.createElement('canvas')
    buffer.width=96
    buffer.height=64
    const ctx=buffer.getContext('2d')
    ctx.drawImage(canvas,0,0,buffer.width,buffer.height)
    return Array.from(ctx.getImageData(0,0,buffer.width,buffer.height).data)
  })
  let visible=0
  for(let i=3;i<rgba.length;i+=4)if(rgba[i]>100)visible++
  assert.ok(visible>50,'三维画布为空 · '+selector)
  return rgba
}

function difference(a,b,side='all'){
  let total=0,changed=0
  for(let i=0;i<a.length;i+=4){
    const x=i/4%96
    if(side==='left'&&x>=44||side==='right'&&x<52)continue
    total++
    if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])+Math.abs(a[i+3]-b[i+3])>30)changed++
  }
  return changed/total
}

function different(a,b,label,threshold=.01){
  const delta=difference(a,b)
  assert.ok(delta>threshold,label+' · 画布仅变化 '+(delta*100).toFixed(2)+'%')
}

async function jump(page,id){
  const button=page.locator('button[data-chapter="'+id+'"]')
  await button.click()
  await page.locator('.film[data-frame="'+id+'"][data-playing=false]').waitFor()
  assert.equal(await button.getAttribute('aria-current'),'step')
  assert.ok((await button.textContent()).includes(await page.locator('.film-side h2').textContent()))
  const overflow=await film(page).evaluate(root=>[root,...root.querySelectorAll('.film-head,.film-side,.film-transport,.film-footer')]
    .filter(e=>e.scrollWidth>e.clientWidth+2).map(e=>[e.className,e.scrollWidth,e.clientWidth]))
  assert.deepEqual(overflow,[],id+' 章布局溢出')
  return frame(page)
}

async function open(page){
  await entry(page).click()
  await page.locator('.film[open][data-frame=city]').waitFor()
  await page.locator('.film-wait').waitFor({state:'hidden'})
  assert.equal(await film(page).getAttribute('data-playing'),'false','减少动态效果时应停在首帧')
  assert.ok(await action(page,'prev').isDisabled())
  assert.deepEqual(await page.locator('button[data-chapter]').evaluateAll(els=>els.map(b=>b.dataset.chapter)),chapters)
  assert.equal(await page.locator('.model canvas').count(),0)
  assert.equal(await page.locator('.film-image canvas').count(),1)
}

async function transport(page){
  const time=knob(page,'time'),play=action(page,'play')
  await play.click()
  await page.waitForFunction(()=>document.querySelector('[data-knob=time]').valueAsNumber>10)
  await play.click()
  assert.equal(await film(page).getAttribute('data-playing'),'false')
  const t=await time.inputValue()
  const frozen=await frame(page)
  assert.equal(await time.inputValue(),t)
  assert.ok(difference(frozen,await frame(page))<.001,'暂停后仍在移动')
  await action(page,'next').click()
  await page.locator('.film[data-frame=plan]').waitFor()
  await page.keyboard.press('ArrowLeft')
  await page.locator('.film[data-frame=city]').waitFor()
}

async function walk(page,follow){
  const caption=page.locator('.film-caption')
  assert.match(await caption.textContent(),/玄关.*客厅.*餐厅/)
  assert.equal(await action(page,'follow').getAttribute('aria-pressed'),'true')
  await action(page,'eyes').click()
  const eyes=await frame(page)
  different(follow,eyes,'第一视角')
  assert.match(await page.locator('.film-badge').textContent(),/第一视角/)
  await knob(page,'time').press('Home')
  different(eyes,await frame(page),'入户起点')
  await action(page,'follow').click()
  await knob(page,'time').press('End')
  different(follow,await frame(page),'入户终点')
  assert.match(await page.locator('.film-badge').textContent(),/餐厅.*跟拍/)
}

async function reveal(page){
  const mode=label=>page.getByRole('button',{name:label,exact:true})
  await mode('材质').click()
  const colored=await frame(page)
  const {x,y,width,height}=await page.locator('.film-image canvas').boundingBox()
  await page.mouse.move(x+.35*width,y+.42*height)
  await page.mouse.down()
  await page.mouse.move(x+.56*width,y+.48*height,{steps:4})
  await page.mouse.up()
  const turned=await frame(page)
  different(colored,turned,'拖动画面环视')
  await page.mouse.wheel(0,-165)
  different(turned,await frame(page),'滚轮放大')
  await action(page,'reset').click()
  assert.ok(difference(colored,await frame(page))<.02,'恢复材质机位')
  await mode('白模').click()
  const white=await frame(page)
  different(colored,white,'同机位切换白模')
  await mode('对比').click()
  const split=knob(page,'split')
  await split.waitFor()
  const half=await frame(page)
  assert.equal(await split.inputValue(),'500')
  assert.ok(difference(white,half,'left')<.02,'左侧应为同机位的白模')
  assert.ok(difference(colored,half,'right')<.02,'右侧应为同机位的材质')
  different(white,half,'对比右侧材质')
  different(colored,half,'对比左侧白模')
  await page.mouse.move(x+.50*width,y+.5*height)
  await page.mouse.down()
  await page.mouse.move(x+.74*width,y+.5*height,{steps:4})
  await page.mouse.up()
  different(half,await frame(page),'拖动白模分界线')
  const position=Number(await split.inputValue())
  assert.ok(position>700&&position<780,'对比分界线未跟随指针 · '+position)
  await split.press('Home')
  assert.ok(difference(colored,await frame(page))<.02,'拖到最左端应恢复材质')
}

async function detail(page,expanded,guest){
  const caption=page.locator('.film-caption'),pick=page.locator('.film-controls select')
  assert.match(await caption.textContent(),/转角组合沙发/)
  await knob(page,'spread').press('Home')
  const sofa=await frame(page)
  different(expanded,sofa,'沙发合拢')
  await knob(page,'spread').press('End')
  assert.ok(difference(expanded,await frame(page))<.02,'恢复沙发拆解姿态')
  await pick.selectOption(guest?'f1r1':'dining')
  const pendant=await frame(page)
  assert.match(await caption.textContent(),/三联餐吊灯/)
  different(sofa,pendant,'餐厅吊灯')
  await pick.selectOption(guest?'f1r2':'bedroom')
  assert.match(await caption.textContent(),/双人床组合/)
  const bed=await frame(page)
  different(pendant,bed,'卧室床架')
  await action(page,'in').click()
  different(bed,await frame(page),'单品缩放')
  await action(page,'reset').click()
  assert.ok(difference(bed,await frame(page))<.02,'恢复单品机位')
}

async function light(page){
  let prior
  for(const label of ['日间','落日','家宴','深夜']){
    await page.getByRole('button',{name:label,exact:true}).click()
    const pixels=await frame(page)
    assert.ok((await page.locator('.film-badge').textContent()).includes(label))
    if(prior)different(prior,pixels,'灯光变化 · '+label)
    prior=pixels
  }
  await knob(page,'light').press('Home')
  different(prior,await frame(page),'光影滑杆')
}

async function levels(page){
  const floor=page.locator('.film-head select')
  assert.equal(await floor.locator('option').count(),3)
  const plan=await jump(page,'plan')
  await floor.selectOption('f2')
  different(plan,await frame(page),'切换二层分区')
  assert.match(await page.locator('.film-caption').textContent(),/楼厅.*家庭厅/)
  await floor.selectOption('f3')
  const third=await frame(page)
  different(plan,third,'切换三层分区')
  assert.deepEqual(await page.locator('.film-controls option').allTextContents(),['影音室','茶室','露台'])
  await page.locator('.film-controls select').selectOption('f3r1')
  await jump(page,'detail')
  assert.match(await page.locator('.film-caption').textContent(),/茶室.*嵌石茶桌/)
  assert.equal(await page.locator('.film-badge').textContent(),'东方雅居')
}

async function storeTools(page,mobile){
  await action(page,'photos').click()
  await page.locator('.fh-lightbox[open] [data-lb=open]').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.fh-lightbox').waitFor({state:'detached'})
  assert.ok(await film(page).isVisible(),'关闭照片不应退出放映')
  const record=action(page,'record')
  const dimensions=()=>page.locator('.film-image canvas').evaluate(c=>[c.width,c.height])
  const before=await dimensions()
  assert.ok(await record.isEnabled(),'Chrome 应可录制')
  if(mobile){
    // Only the test page denies a capture. Verify that the user retains a usable preview.
    await page.evaluate(()=>{
      const proto=HTMLCanvasElement.prototype
      const capture=proto.captureStream
      proto.captureStream=function(){
        proto.captureStream=capture
        throw new DOMException('测试拒绝捕获','SecurityError')
      }
    })
  }
  await record.click()
  if(mobile){
    await page.locator('.film-alert').filter({hasText:'录制未完成'}).waitFor()
    assert.match(await page.locator('.film-alert').textContent(),/测试拒绝捕获/)
  }else{
    await page.locator('.film.recording[data-frame=city]').waitFor()
    await page.waitForFunction(()=>document.querySelector('[data-knob=time]').valueAsNumber>5)
    assert.deepEqual(await dimensions(),[1920,1080])
    assert.ok(await action(page,'photos').isDisabled())
    assert.ok(await page.locator('.film-head select').isDisabled())
    await record.click()
    assert.match(await page.locator('.film-alert').textContent(),/录制已取消/)
  }
  assert.ok(await action(page,'photos').isEnabled())
  assert.deepEqual(await dimensions(),before)
  assert.ok(await page.locator('.film-head select').isEnabled())
  assert.equal(await film(page).getAttribute('data-playing'),'false')
  await jump(page,'plan')
}

async function homeState(page){
  return page.locator('.experience').evaluate(root=>({
    room:root.querySelector('.room-options select').value,
    buttons:[...root.querySelectorAll('[aria-pressed=true]')].map(el=>({...el.dataset})),
    devices:[...root.querySelectorAll('.appliance')].map(row=>[row.dataset.device,row.innerText,row.querySelector('input')?.value]),
    price:root.querySelector('.cost-link')?.textContent
  }))
}

async function exercise(page,guest,mobile){
  await page.goto(guest?demo:origin)
  await page.locator('.model .generating').waitFor({state:'detached'})
  await page.locator('.appliance input').first().press('ArrowLeft')
  await page.locator('[data-act=top]').click()
  const before=await frame(page,'.model canvas')
  const state=await homeState(page)
  await open(page)
  const tools=page.locator('[data-film=photos],[data-film=record]')
  assert.equal(await tools.count(),guest?0:2)
  if(guest){
    assert.equal(await page.locator('.film-head strong').textContent(),'我的未来家')
    assert.equal(await page.locator('#library,#share,.cost-link,input[type=file]').count(),0)
    const data=JSON.parse(await page.locator('#data').textContent())
    for(const field of ['title','client','profile','preferences','needs','refs','pricing','budget','planBase'])assert.ok(!(field in data),field)
    assert.ok(data.floors.every(f=>!('planBase' in f)))
  }
  await transport(page)
  let previous
  for(const id of chapters){
    const pixels=await jump(page,id)
    if(previous)different(previous,pixels,'切换章节 · '+id)
    previous=pixels
    if(id==='walk')await walk(page,pixels)
    if(id==='reveal')await reveal(page)
    if(id==='detail')await detail(page,pixels,guest)
    if(id==='light')await light(page)
  }
  assert.ok(await action(page,'next').isDisabled())
  await knob(page,'time').press('End')
  assert.equal(await action(page,'play').getAttribute('aria-label'),'重播')
  await action(page,'play').click()
  await page.locator('.film[data-frame=city][data-playing=true]').waitFor()
  await action(page,'play').click()
  if(guest)await levels(page)
  else await storeTools(page,mobile)
  if(mobile)await action(page,'close').click()
  else await page.keyboard.press('Escape')
  await film(page).waitFor({state:'detached'})
  assert.ok(await entry(page).evaluate(b=>document.activeElement===b),'退出后焦点未还给原入口')
  assert.deepEqual(await homeState(page),state)
  const restored=await frame(page,'.model canvas')
  assert.ok(difference(before,restored)<.02,'放映退出后原视角发生变化')
  await open(page)
  await action(page,'close').click()
  await film(page).waitFor({state:'detached'})
  assert.equal(await page.locator('.model canvas').count(),1)
}

const browser=await chromium.launch({channel:'chrome',headless:true})
try{
  for(const width of [1280,375])for(const guest of [false,true]){
    const mobile=width<500
    const context=await browser.newContext({
      viewport:{width,height:mobile?812:840},hasTouch:mobile,isMobile:mobile,reducedMotion:'reduce',offline:guest
    })
    const errors=[],label=width+' · '+(guest?'离线别墅':'门店工作台')
    try{
      context.setDefaultTimeout(18000)
      context.on('request',req=>{
        const url=new URL(req.url())
        if(['blob:','data:'].includes(url.protocol))return
        if(guest?url.href!==demo:url.origin!==origin)errors.push('非预期请求 '+url.href.slice(0,160))
      })
      context.on('response',r=>{if(!r.ok())errors.push([r.status(),r.url().slice(0,160)])})
      const page=await context.newPage()
      page.on('pageerror',e=>errors.push(e.message))
      page.on('websocket',s=>errors.push('意外连接 '+s.url()))
      page.on('download',d=>errors.push('意外下载 '+d.suggestedFilename()))
      await exercise(page,guest,mobile)
      assert.deepEqual(errors,[],label)
      console.log('通过',label,'八章画面、镜头、材质、单品、灯光、退出复位与网络边界')
    }catch(error){
      console.error(label,errors)
      throw error
    }finally{await context.close()}
  }
}finally{await browser.close()}
