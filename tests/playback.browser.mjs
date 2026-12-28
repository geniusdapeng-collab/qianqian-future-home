// Exercise the shipping studio and its single-file exports in isolated Chrome
// profiles. Observe real Web Audio calls and samples without changing the clock.
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {makeDemo,makeVilla,scenes} from '../src/model.js'
import {story} from '../src/story.js'

const origin='http://127.0.0.1:'+Number(process.env.PORT||46128)
const sample=makeDemo(),villa=makeVilla()
const browser=await chromium.launch({channel:'chrome',headless:true})
const errors=[]
async function visit(width,offline,noSound=false){
  const p=await browser.newPage({offline,viewport:{width,height:width<700?812:900},reducedMotion:'reduce'})
  p.setDefaultTimeout(20000)
  p.on('pageerror',e=>errors.push(e.message))
  p.on('request',r=>{
    if(/^https?:/.test(r.url())&&(offline||new URL(r.url()).origin!==origin))errors.push('外站请求')
  })
  await p.addInitScript(disabled=>{
    if(disabled){window.AudioContext=undefined;return}
    window.recordings=[]
    const start=AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start=function(...args){
      start.apply(this,args)
      const [_,offset,length]=args
      const pcm=this.buffer.getChannelData(0),rate=this.buffer.sampleRate
      let peak=0
      for(let i=Math.round(offset*rate);i<(offset+length)*rate&&i<pcm.length;i+=5)peak=Math.max(peak,Math.abs(pcm[i]))
      window.recordings.push({offset,length,peak})
      window.sound=this.context
    }
  },noSound)
  await p.goto(offline?new URL('../example/松庭别墅-分室精修.html',import.meta.url).href:origin)
  await p.locator('.tags button:visible').first().waitFor()
  return p
}
const button=(p,k)=>p.locator('[data-tour="'+k+'"]')
const click=(p,k)=>button(p,k).click()
const advance=p=>p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))))
const choose=(p,id)=>p.locator('[data-scene="'+id+'"]').click()
const voice=(p,name)=>p.locator('.tr-voice').filter({hasText:name}).waitFor({timeout:60000})
async function layout(p){
  const bad=await p.evaluate(()=>[...document.querySelectorAll('.experience,.tr-player,.tr-scroll,.tr-foot,.tr-head,.tr-intro,.tr-transport')]
    .filter(e=>e.scrollWidth>e.clientWidth+1||e.getBoundingClientRect().bottom>innerHeight+1).map(e=>e.className))
  assert.deepEqual(bad,[])
}
try{
  {
    const p=await visit(1380,false)
    const scene=scenes(sample).find(s=>s.id==='cinema')
    const steps=story(sample,scene)
    const lamp=p.locator('[data-device=dliving_light] input')
    const original=await lamp.inputValue()
    await choose(p,'cinema')
    await voice(p,'正在讲解')
    await p.waitForTimeout(420)
    await click(p,'pause')
    const status=await p.locator('.tr-progress').getAttribute('aria-valuenow')
    await p.waitForTimeout(520)
    assert.equal(await p.locator('.tr-progress').getAttribute('aria-valuenow'),status)
    await click(p,'resume')
    const resumed=await p.evaluate(()=>recordings.at(-1))
    assert.ok(resumed.offset>.1&&resumed.peak>.01)
    await click(p,'mute')
    await voice(p,'已静音')
    await click(p,'unmute')
    await click(p,'pause')
    await p.locator('.walk-bar button').nth(1).click()
    await advance(p)
    assert.ok(await p.locator('.walk-device').count()>0)
    assert.match(await p.locator('.tr-devices').innerText(),/已合拢/)
    const d=await p.locator('.walk-layer>svg>path').getAttribute('d')
    assert.match(d,/ Q /)
    const box=await p.locator('.model canvas').boundingBox()
    await p.mouse.move(box.x+200,box.y+210)
    await p.mouse.down()
    await p.mouse.move(box.x+280,box.y+240,{steps:5})
    await p.mouse.up()
    await advance(p)
    assert.notEqual(await p.locator('.walk-layer>svg>path').getAttribute('d'),d)
    await click(p,'next')
    await advance(p)
    assert.equal(await p.locator('.guiding.inside').count(),1)
    assert.match(await p.locator('.tr-devices').innerText(),/电视控制器/)
    await click(p,'previous')
    assert.equal(await p.locator('.guiding.inside').count(),0)
    await p.locator('[data-act=walk-view]').click()
    assert.equal(await p.locator('.guiding.inside').count(),1)
    await layout(p)
    await p.keyboard.press('Escape')
    assert.equal(await lamp.inputValue(),original)
    assert.equal(await p.evaluate(()=>sound.state),'closed')
    await choose(p,'cinema')
    await voice(p,'正在讲解')
    await p.locator('#share').click()
    assert.equal(await p.locator('.guiding').count(),0)
    await p.locator('#pop [data-close]').click()
    await p.evaluate(()=>window.recordings=[])
    await choose(p,'cinema')
    await voice(p,'讲解结束')
    const recorded=await p.evaluate(()=>recordings)
    const expected=steps.filter(t=>t.clip)
    assert.equal(recorded.length,expected.length)
    for(const [i,{offset,length,peak}] of recorded.entries()){
      assert.equal(offset,expected[i].clip.start)
      assert.equal(length,expected[i].clip.seconds)
      assert.ok(peak>.01)
    }
    assert.equal(await p.locator('.tr-count').innerText(),'已演示 39 / 39 台')
    assert.equal(await p.locator('[data-tour-device][data-status="已演示"]').count(),39)
    await click(p,'replay')
    assert.equal(await p.locator('.tr-index').innerText(),'第 1 / '+steps.length+' 步')
    await click(p,'exit')
    assert.equal(await lamp.inputValue(),'6')
    await p.waitForTimeout(500)
    await p.reload()
    await p.locator('.tags button:visible').first().waitFor()
    assert.equal(await lamp.inputValue(),'6')
    console.log('PASS 工作台实际播放，逐句起止与有声样本',recorded.length,'段，39 台设备，暂停、静音、旋转、室内、回退、取消、重播和重新打开')
    await p.close()
  }
  for(const noSound of [false,true]){
    const p=await visit(375,true,noSound)
    const steps=story(villa,villa.custom[0])
    await choose(p,'path')
    await voice(p,noSound?'语音不可用':'正在讲解')
    if(noSound)assert.ok(await button(p,'mute').isDisabled())
    await click(p,'pause')
    await p.locator('[data-tour-tab=steps]').click()
    await p.locator('[data-tour=jump][data-step="4"]').click()
    await advance(p)
    await layout(p)
    assert.ok(await p.locator('.guiding.stack').count())
    assert.ok(await p.locator('.walk-place').count()>=2)
    assert.match(await p.locator('.tr-place').innerText(),/二层/)
    await p.locator('[data-tour-tab=steps]').click()
    await p.locator('[data-tour=jump]').last().click()
    assert.equal(await p.locator('.tr-count').innerText(),'已演示 32 / 32 台')
    assert.equal(await p.locator('.tr-index').innerText(),'第 '+steps.length+' / '+steps.length+' 步')
    await click(p,'resume')
    await voice(p,'讲解结束')
    await click(p,'exit')
    assert.equal(await p.locator('[data-scene=path]').getAttribute('aria-pressed'),'true')
    await choose(p,'sleep')
    await p.locator('header>.fh-btn').click()
    assert.equal(await p.locator('.guiding').count(),0)
    if(!noSound)assert.equal(await p.evaluate(()=>sound.state),'closed')
    console.log('PASS 375px 离线三层别墅，跨层联动、32 台设备、重置清理、'+(noSound?'禁用音频降级':'原音解码播放'))
    await p.close()
  }
  assert.deepEqual(errors,[])
}finally{await browser.close()}
