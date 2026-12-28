// Isolated component checks. The clock and the speech engine are controlled by explicit snapshots here.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {makeVilla,guestCopy} from '../src/model.js'

const cwd = fileURLToPath(new URL('../',import.meta.url))
const {outputFiles} = await build({
  absWorkingDir:cwd,entryPoints:['src/tour.js'],write:false,bundle:true,
  format:'iife',globalName:'panel',outfile:'tour.js'
})
const content = ext=>outputFiles.find(f=>f.path.endsWith(ext)).text
const css = await readFile(new URL('../src/experience.css',import.meta.url),'utf8') + content('.css')
const project = makeVilla()
const device = (roomId,kind,value)=>{
  const device = project.devices.find(d=>d.roomId===roomId && d.kind===kind)
  assert.ok(device,roomId+' '+kind)
  return {id:device.id,value}
}
const scene = {name:'回家',intro:'从玄关到会客厅，让灯光、窗帘和空调依次迎接家人。'}
const entry = device('f1r3','light',42)
const lounge = [device('f1r0','light',76),device('f1r0','curtain',60),device('f1r0','ac',24),device('f1r0','strip',28)]
const upstairs = [device('f2r0','light',32),device('f3r0','curtain',0)]
const steps = [
  {label:'进门亮灯',roomIds:['f1r3'],seconds:5,actions:[entry],text:'进入玄关时，主灯柔和亮起。'},
  {label:'会客厅亮起来',roomIds:['f1r0'],seconds:10,actions:lounge,text:'窗帘打开到六成，主灯慢慢变亮。坐下时，空调已调到 24 °C。'},
  {label:'楼上同步准备',roomIds:['f2r0','f3r0'],seconds:6,actions:upstairs,text:'主卧留一盏暖灯，影音室的窗帘合拢。'},
  {label:'欢迎回家',roomIds:[],seconds:4,actions:[],text:'各层的设备已按回家场景完成演示。'}
]

async function run(browser,width,height,guest) {
  const context = await browser.newContext({offline:true,viewport:{width,height},isMobile:width<500,hasTouch:width<500,reducedMotion:'reduce'})
  try {
    const page = await context.newPage()
    const errors = []
    page.on('pageerror',error=>errors.push(error.message))
    page.on('request',req=>errors.push(req.url().slice(0,80)))
    page.setDefaultTimeout(5000)
    const q = s=>page.locator(s)
    const button = action=>q('[data-tour="'+action+'"]')
    const update = change=>page.evaluate(patch=>window.paint(patch),change)
    const shot = async label=>{
      const data = await q('.tour').screenshot({type:'jpeg',quality:94})
      assert.ok(data.length>1000,label)
      if (process.env.TOUR_SCREENSHOTS==='1') console.log('shot:',data.toString('base64'))
    }
    const checkLayout = async ()=>{
      const bad = await page.evaluate(()=>[...document.querySelectorAll('.tr-player,.tr-scroll,.tr-foot,.tr-head,.tr-steps,.tr-feature,.tr-devices,.tr-action,.tr-transport')]
        .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className))
      assert.deepEqual(bad,[])
      const controls = await q('.tr-foot').boundingBox()
      assert.ok(controls.y+controls.height<=height+1)
    }
    const setup = async (sceneData=scene,parts=steps)=>{
      await page.evaluate(({scene,steps,project})=>{
        window.events = []
        window.paint = window.panel.tour(document.querySelector('.tour'),project,{scene,steps,
          control:(action,index)=>{
            if (window.fail) throw new Error('测试错误状态')
            window.events.push([action,index??null])
          }
        })
      },{scene:sceneData,steps:parts,project:guest ? guestCopy(project) : project})
    }
    await page.setContent(`<meta name="viewport" content="width=device-width, initial-scale=1">
      <div id="app"><header style="height:${guest?62:width<=740?96:70}px"></header>
        <main id="stage"><div class="experience is-villa${guest?' guest':''}">
          <section class="exp-open"></section><aside class="room-panel tour"></aside>
        </div></main>
      </div>`)
    await page.addStyleTag({content:css})
    await page.addScriptTag({content:content('.js')})
    await setup()
    await update({voice:'loading',executedIds:[]})
    assert.equal(await button('previous').isDisabled(),true)
    assert.match(await q('.tr-voice').innerText(),/准备/)
    await button('next').click()
    await update({index:1,progress:.5,voice:'speaking',executedIds:[entry.id,lounge[0].id,lounge[1].id]})
    assert.equal(await q('.tr-progress').getAttribute('aria-valuenow'),'40')
    assert.equal(await q('.tr-caption').innerText(),steps[1].text)
    assert.equal(await q('.tr-map .tr-lit').getAttribute('data-map-room'),'f1r0')
    assert.match(await q('.tr-place').innerText(),/一层 · 会客厅/)
    assert.equal(await q('.tr-action').count(),4)
    assert.equal(await q('.tr-action[data-status="已演示"]').count(),2)
    assert.match(await q('.tr-devices').innerText(),/24 °C/)
    assert.match(await q('.tr-devices').innerText(),/开合 60%/)
    assert.doesNotMatch(await q('.tour').innerText(),/陈先生|68,000|39,957/)
    await checkLayout()
    await shot('当前讲解')
    await q('[data-tour-tab="devices"]').click()
    const firstAction = await q('.tr-action').first().boundingBox()
    const footer = await q('.tr-foot').boundingBox()
    assert.ok(firstAction.y+firstAction.height<=footer.y+1)
    await button('pause').click()
    await update({paused:true})
    assert.match(await q('.tr-voice').innerText(),/暂停/)
    await button('resume').click()
    await update({paused:false})
    await button('mute').click()
    await update({muted:true})
    assert.match(await q('.tr-voice').innerText(),/静音/)
    await button('unmute').click()
    await update({muted:false,voice:'unavailable'})
    assert.equal(await button('mute').isDisabled(),true)
    assert.equal(await q('.tr-caption').innerText(),steps[1].text)
    await button('previous').click()
    await q('[data-tour-tab="steps"]').click()
    assert.equal(await q('[aria-current=step]').getAttribute('data-step'),'1')
    await q('[data-tour=jump][data-step="2"]').click()
    await update({index:2,progress:.2,voice:'speaking'})
    assert.equal(await q('.tr-map .tr-lit').count(),2)
    assert.match(await q('.tr-devices').innerText(),/二层 · 主卧/)
    assert.match(await q('.tr-devices').innerText(),/三层 · 影音室/)
    assert.equal(await q('.tr-action[data-status="已演示"]').count(),0)
    await update({executedIds:upstairs.map(a=>a.id),totalProgress:.82})
    assert.equal(await q('.tr-action[data-status="已演示"]').count(),2)
    assert.equal(await q('.tr-progress').getAttribute('aria-valuenow'),'82')
    await update({index:3,ended:true,executedIds:[entry,...lounge,...upstairs].map(a=>a.id)})
    assert.equal(await q('.tr-progress').getAttribute('aria-valuenow'),'100')
    assert.equal(await button('next').isDisabled(),true)
    assert.equal(await q('.tr-action[data-status="已演示"]').count(),7)
    await button('replay').click()
    await update({index:0,ended:false,executedIds:[],progress:0})
    await button('exit').click()
    assert.deepEqual(await page.evaluate(()=>window.events),[
      ['next',null],['pause',null],['resume',null],['mute',null],['unmute',null],
      ['previous',null],['jump',2],['replay',null],['exit',null]
    ])
    // A whole-villa overview has no actions of its own. It still needs the complete, deduplicated plan.
    const batch = project.devices.map(({id,value})=>({id,value}))
    const roomIds = project.rooms.map(r=>r.id)
    await setup(scene,[{text:'整栋导览'}, {roomIds,actions:batch,text:'逐层联动'}, {text:'总结'}])
    const ids = batch.map(a=>a.id)
    await update({executedIds:[ids[0],ids[0],'unknown'],progress:-1})
    assert.equal(await q('.tr-action').count(),ids.length)
    assert.equal(await q('.tr-action[data-status="已演示"]').count(),1)
    assert.equal(await q('.tr-progress').getAttribute('aria-valuenow'),'0')
    await update({index:1,progress:1,executedIds:ids})
    assert.equal(await q('.tr-map .tr-lit').count(),roomIds.length)
    await q('[data-tour-tab=devices]').click()
    await q('.tr-action').last().scrollIntoViewIfNeeded()
    await update({index:2,ended:true})
    assert.equal(await q('.tr-action[data-status="已演示"]').count(),ids.length)
    assert.equal(await q('.tr-scroll').evaluate(el=>el.scrollTop),0)
    await checkLayout()
    const userText = '"<&> <img src=not-a-url> '.repeat(16)
    await setup({name:userText,intro:userText},[{label:userText,text:userText,actions:[{id:'unknown',value:0}]}])
    assert.equal(await q('.tr-caption').textContent(),userText)
    assert.equal(await q('.tour img').count(),0)
    assert.match(await q('.tr-devices').textContent(),/资料不可用/)
    await checkLayout()
    await page.evaluate(()=>window.fail=true)
    await button('pause').click()
    assert.equal(await q('.tr-error').isVisible(),true)
    await setup({name:'空场景'},[])
    assert.equal(await button('pause').isDisabled(),true)
    assert.equal(await button('exit').isEnabled(),true)
    assert.deepEqual(errors,[])
    console.log(width+' × '+height,(guest?'访客':'工作台'),'讲解进度、跨层设备、各项控制、静音与无语音、空场景和异常输入通过')
  } finally {
    await context.close()
  }
}

const browser = await chromium.launch({channel:'chrome',headless:true})
try {
  for (const dimensions of [[1440,900,false],[790,730,true],[375,812,false],[375,812,true],[320,640,false]]) {
    await run(browser,...dimensions)
  }
} finally {
  await browser.close()
}
