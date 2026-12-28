// Run against the existing localhost build. All edits live in fresh, isolated Chrome
// profiles. The two actual guest downloads are opened in a separate offline context.
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {chromium} from 'playwright'
import {catalog,guestCopy,makeVilla} from '../src/model.js'

const origin='http://127.0.0.1:'+Number(process.env.PORT||46128)
const villa=makeVilla()
const uniform={scheme:'atelier',auto:'noir',rooms:{}}
const refined={...uniform,rooms:{f2r0:'ink',f3r0:'noir'}}
const targets=[
  {floor:'f1',room:'f1r0',label:'一层 · 会客厅',scheme:'inherit',name:'云石暖白'},
  {floor:'f2',room:'f2r0',label:'二层 · 主卧',scheme:'ink',name:'单独 · 东方雅居'},
  {floor:'f3',room:'f3r0',label:'三层 · 影音室',scheme:'noir',name:'单独 · 意式胡桃'}
]
const act=(p,key)=>p.locator('[data-act="'+key+'"]').click()
const level=(p,id)=>p.locator('.floors [data-floor="'+id+'"]')
const room=(p,id)=>p.locator('.room-options select').selectOption(id)
const selected=(p,kind)=>p.locator('[data-'+kind+'][aria-pressed=true]').getAttribute('data-'+kind)
const delta=(a,b)=>a.reduce((s,c,i)=>s+Math.abs(c-b[i]),0)/a.length

function monitor(context,offline=false){
  const errors=[]
  context.setDefaultTimeout(50000)
  context.on('page',p=>p.on('pageerror',err=>errors.push(err.message)))
  context.on('request',req=>{
    const url=new URL(req.url())
    if(['data:','blob:'].includes(url.protocol))return
    if(offline?url.protocol!=='file:':url.origin!==origin)errors.push('非预期请求 '+url.origin)
  })
  context.on('response',r=>{if(r.status()>=400)errors.push([r.status(),r.url().slice(0,90)])})
  context.on('requestfailed',req=>errors.push([req.failure()?.errorText,req.url().slice(0,90)]))
  return errors
}
async function ready(p){
  await p.locator('.experience.is-villa canvas').waitFor()
  await p.locator('.model .generating').waitFor({state:'detached'})
}
async function layout(p){
  const clipped=await p.evaluate(()=>[...document.querySelectorAll('body,.experience,.exp-open,.at-editor,.at-scroll,.at-foot')]
    .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className||el.tagName))
  assert.deepEqual(clipped,[])
}
// Verify coverage against the WebGL canvas itself, excluding the floating floor labels.
async function sample(p){
  return p.locator('.model canvas').evaluate(async canvas=>{
    for(let i=0;i<3;i++)await new Promise(resolve=>requestAnimationFrame(resolve))
    const buf=document.createElement('canvas')
    buf.width=80
    buf.height=90
    const ctx=buf.getContext('2d')
    ctx.drawImage(canvas,0,0,80,90)
    const pix=ctx.getImageData(0,0,80,90).data
    const bands=[0,0,0],rgb=[]
    for(let i=0;i<pix.length;i+=4){
      rgb.push(pix[i],pix[i+1],pix[i+2])
      if(pix[i+3]>100)bands[Math.floor(i/(4*80*30))]++
    }
    return {bands,rgb}
  })
}
async function save(p){
  await p.locator('[data-at=save]').click()
  await p.locator('.at-editor').waitFor({state:'detached'})
  // The library waits for queued writes before displaying the persisted versions.
  await p.locator('#library').click()
  await p.locator('#pop [data-close]').click()
  assert.ok(await p.locator('#unsaved').isHidden())
}
async function exportGuest(p,file){
  await p.locator('#share').click()
  const [item]=await Promise.all([p.waitForEvent('download'),p.locator('#download').click()])
  assert.match(item.suggestedFilename(),/\.html$/)
  await item.saveAs(file)
  assert.equal(await item.failure(),null)
}
async function checkRoom(p,target,edit){
  const {floor,room:id,label,scheme,name}=target
  const pick=p.locator('[data-at-room]')
  await pick.selectOption({label})
  assert.equal(await pick.inputValue(),id)
  assert.equal(await level(p,floor).getAttribute('aria-pressed'),'true')
  assert.equal(await p.locator('.at-room label span').textContent(),label)
  if(edit&&scheme!=='inherit'){
    assert.equal(await selected(p,'scheme'),'inherit')
    await p.locator('[data-scheme="'+scheme+'"]').click()
  }
  assert.equal(await selected(p,'scheme'),scheme)
  assert.equal(await p.locator('.at-current').textContent(),name)
  assert.equal(await p.locator('.project-finish').textContent(),name.split(' · ').at(-1))
  await layout(p)
}
async function styleVilla(p,files){
  await p.goto(origin)
  await p.locator('.experience canvas').waitFor()
  await p.locator('.model .generating').waitFor({state:'detached'})
  await p.locator('#library').click()
  await p.locator('.projects button').filter({hasText:'松庭别墅'}).click()
  await ready(p)
  const price=await p.locator('.cost-link b').textContent()
  assert.equal(await p.locator('.project-finish').textContent(),'意式胡桃')
  await act(p,'indoor')
  await act(p,'atelier')
  assert.equal(await selected(p,'scheme'),'auto')
  await p.locator('[data-scheme=atelier]').click()
  assert.equal(await p.locator('.at-current').textContent(),'云石暖白')
  await save(p)
  await exportGuest(p,files.uniform)

  await act(p,'atelier')
  await p.locator('[data-scope=room]').click()
  for(const t of targets)await checkRoom(p,t,true)
  await p.locator('[data-scope=all]').click()
  assert.match(await p.locator('.at-exceptions span').textContent(),/2 间保留单独搭配/)
  await save(p)
  await p.reload()
  await ready(p)
  assert.match(await p.locator('h1').textContent(),/松庭别墅/)
  assert.equal(await p.locator('.cost-link b').textContent(),price)
  assert.equal(await p.locator('.project-finish').textContent(),'云石暖白')
  await act(p,'indoor')
  await act(p,'atelier')
  assert.equal(await selected(p,'scheme'),'atelier')
  await p.locator('[data-scope=room]').click()
  for(const t of targets)await checkRoom(p,t,false)
  await p.locator('[data-at=close]').click()
  await exportGuest(p,files.refined)
}
async function inspectGuest(p,path,decor){
  await p.goto(pathToFileURL(path).href)
  await ready(p)
  const payload=JSON.parse(await p.locator('#data').textContent())
  assert.deepEqual(payload,{...guestCopy(villa),decor},'楼层、房间、设备点位、联动场景和配色需保持一致')
  assert.equal(payload.devices.length,73)
  assert.equal(await p.locator('.project-finish').textContent(),'云石暖白')
  assert.equal(await p.locator('#library,#edit,.cost-link,[data-act=atelier]').count(),0)
  await act(p,'indoor')
  const views=[]
  for(const t of targets){
    await room(p,t.room)
    assert.equal(await level(p,t.floor).getAttribute('aria-pressed'),'true')
    const expected=decor.rooms[t.room]?t.name.split(' · ').at(-1):'云石暖白'
    assert.equal(await p.locator('.project-finish').textContent(),expected)
    const image=await sample(p)
    assert.ok(image.bands.every(v=>v>2150),t.label+' 画面有明显空洞')
    views.push(image.rgb)
  }
  return views
}
async function stack(p){
  await level(p,'all').click()
  await p.locator('.level-tags button').first().waitFor()
  const {bands}=await sample(p)
  assert.ok(bands.every(n=>n>120),'整栋视图上中下三个画面区域都应有房间 '+bands.join('/'))
  const tags=await p.locator('.level-tags button').evaluateAll(nodes=>nodes.map(node=>{
    const b=node.getBoundingClientRect()
    return {label:node.textContent,top:b.top,bottom:b.bottom,inside:b.left>=0&&b.right<=innerWidth&&b.top>=0&&b.bottom<=innerHeight}
  }))
  assert.deepEqual(tags.map(t=>t.label),villa.floors.map(f=>f.name+' · '+f.height+' m'))
  assert.ok(tags.every((t,i)=>t.inside&&(!i||t.bottom<tags[i-1].top)),'三层标注应同屏，三层在上、一层在下')
  await layout(p)
  await p.locator('.level-tags [data-floor=f2]').click()
  assert.equal(await level(p,'f2').getAttribute('aria-pressed'),'true')
  return bands
}
async function ceiling(p){
  await act(p,'ceiling')
  const counts=[]
  for(const {floor,room:id} of targets){
    const f=villa.floors.find(f=>f.id===floor)
    const rooms=new Set(villa.rooms.filter(r=>r.floor===floor).map(r=>r.id))
    const devices=villa.devices.filter(d=>rooms.has(d.roomId)&&catalog[d.kind].mount==='ceiling')
    await level(p,floor).click()
    assert.equal(await p.locator('.panel-heading b').textContent(),'天花设备 · '+f.height+' m')
    const pins=await p.locator('[data-point]').evaluateAll(nodes=>nodes.map(n=>n.dataset.point).sort())
    assert.deepEqual(pins,devices.map(d=>d.id).sort())
    counts.push(pins.length)
    const lamp=devices.find(d=>d.roomId===id&&d.kind==='light')
    const pin=p.locator('[data-point="'+lamp.id+'"]')
    await p.waitForFunction(key=>document.querySelector('[data-point="'+key+'"]')?.style.top!=='',lamp.id)
    await pin.click()
    assert.equal(await p.locator('.room-options select').inputValue(),id)
    const row=p.locator('[data-device="'+lamp.id+'"]')
    const toggle=row.getByRole('switch')
    assert.equal(await toggle.getAttribute('aria-checked'),'false')
    assert.equal(await pin.getAttribute('title'),'智能主灯 · 已关闭')
    await toggle.click()
    assert.equal(await row.locator('input').inputValue(),String(lamp.value))
    assert.equal(await pin.getAttribute('title'),'智能主灯 · 亮度 '+lamp.value+'%')
  }
  assert.deepEqual(counts,[13,8,8])
  const guide=p.locator('[data-act=guide]')
  assert.equal(await guide.getAttribute('aria-pressed'),'true')
  await guide.click()
  assert.equal(await guide.getAttribute('aria-pressed'),'false')
  await p.locator('[data-scene=path]').click()
  assert.match(await p.locator('.mode-feedback').textContent(),/3 层/)
  await p.getByRole('button',{name:'重置演示'}).click()
  await ready(p)
  assert.equal(await selected(p,'scene'),'home')
  return counts
}

const res=await fetch(origin+'/',{method:'HEAD',redirect:'error',signal:AbortSignal.timeout(8000)})
assert.equal(res.headers.get('x-future-home'),'studio','本地工作台不可用')
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
  for(const [width,height] of [[1440,900],[375,812]]){
    const options={viewport:{width,height},isMobile:width<500,hasTouch:width<500,reducedMotion:'reduce'}
    const dir=await mkdtemp(join(tmpdir(),'future-home-villa-decor-'))
    const files={uniform:join(dir,'全屋.html'),refined:join(dir,'跨层.html')}
    try{
      const studio=await browser.newContext(options)
      try{
        const errors=monitor(studio)
        await styleVilla(await studio.newPage(),files)
        assert.deepEqual(errors,[])
      }finally{await studio.close()}
      const guest=await browser.newContext({...options,offline:true})
      try{
        const errors=monitor(guest,true)
        const p=await guest.newPage()
        const before=await inspectGuest(p,files.uniform,uniform)
        const after=await inspectGuest(p,files.refined,refined)
        const changes=before.map((rgb,i)=>delta(rgb,after[i]))
        assert.ok(changes[1]>1&&changes[2]>1&&changes[0]<Math.min(changes[1],changes[2])*.4,
          '主卧和影音室应分别改变，首层会客厅保持不变 '+changes.join('/'))
        const bands=await stack(p)
        const counts=await ceiling(p)
        assert.deepEqual(errors,[])
        console.log('Chrome '+width+' × '+height+' · 松庭别墅跨层保存、重载与离线通过。三房间平均通道差',
          changes.map(v=>v.toFixed(2)).join('/'),'整栋上中下可见像素',bands.join('/'),'逐层天花点位',counts.join('/'))
      }finally{await guest.close()}
    }finally{await rm(dir,{recursive:true,force:true})}
  }
}finally{await browser.close()}
