// Build only the isolated waiting screen and capture the explicit preview mode.
// Optional ENGINE_SHOTS and ENGINE_FRAMES point to separate evidence folders.
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {mkdir} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {build} from 'esbuild'

const directory=fileURLToPath(new URL('..',import.meta.url))
const scripts=await build({stdin:{contents:`
  import './src/experience.css'
  import {mountEngine} from './src/engine.js'
  import {makeVilla} from './src/model.js'
  const p=makeVilla()
  const engine=mountEngine(document.getElementById('preview'),p,{onClosePreview(){engine.destroy()}})
  window.snapshot=JSON.stringify(p)
  window.isUnchanged=()=>window.snapshot===JSON.stringify(p)
`,resolveDir:directory},bundle:true,write:false,outfile:resolve(directory,'engine-snapshot.js')})
const kit=ext=>scripts.outputFiles.find(f=>f.path.endsWith(ext)).text
const {ENGINE_SHOTS:out,ENGINE_FRAMES:frames}=process.env
for(const folder of [out,frames])if(folder)await mkdir(folder,{recursive:true})
const browser=await chromium.launch({channel:'chrome',headless:true})
try {
  for(const [key,width,height] of [['desktop',1440,900],['mobile',390,844],['compact',320,667]]){
    const page=await browser.newPage({viewport:{width,height},offline:true})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.clock.install({time:100000})
    await page.clock.pauseAt(101000)
    await page.setContent('<!DOCTYPE html><html lang="zh-CN"><div id="preview" style="position:fixed;inset:0"></div></html>')
    await page.addStyleTag({content:kit('.css')})
    await page.addScriptTag({content:kit('.js')})
    await page.clock.runFor(128)
    assert.equal(await page.locator('.eng-status').textContent(),'动效预览')
    assert.equal(await page.locator('.fh-engine').evaluate(el=>el.scrollHeight<=el.clientHeight+1),true)
    if(out)await page.screenshot({path:resolve(out,key+'.png')})
    if(frames&&key==='desktop'){
      for(let i=0;i<80;i++){
        await page.clock.runFor(84)
        await page.evaluate(ms=>document.getAnimations().forEach(a=>{a.pause();a.currentTime=ms}),i*84)
        await page.screenshot({path:resolve(frames,String(i).padStart(3,'0')+'.png')})
      }
    }
    for(const stage of [0,1,2,3,4,0]) {
      await page.locator('[data-view="'+stage+'"]').click()
      assert.equal(await page.locator('.eng-finished').count(),stage)
    }
    assert.equal(await page.evaluate(()=>isUnchanged()),true)
    if(width<390)await page.keyboard.press('Escape')
    else await page.locator('.eng-close').click()
    assert.equal(await page.locator('.fh-engine').count(),0)
    assert.deepEqual(errors,[])
    await page.close()
    console.log('PASS preview',width,height,'no project changes')
  }
} finally {await browser.close()}
