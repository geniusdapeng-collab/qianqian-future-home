// Verify room sensors, controls and changes of illumination in the finished WebGL canvas.
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
  for(const [width,height] of [[1440,900],[375,812]]){
    const p=await browser.newPage({viewport:{width,height},reducedMotion:'reduce',offline:true,hasTouch:width<500})
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
    p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('unexpected network request')})
    const button=key=>p.locator('[data-act="'+key+'"]')
    const scene=key=>p.locator('[data-scene="'+key+'"]').click()
    const canvas=p.locator('.model canvas')
    const waitFrame=()=>p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))))
    const sample=async()=>{
      await waitFrame()
      return canvas.evaluate(el=>{
        const c=document.createElement('canvas')
        const ctx=c.getContext('2d')
        c.width=96;c.height=64
        ctx.drawImage(el,0,0,c.width,c.height)
        const values=ctx.getImageData(0,0,c.width,c.height).data
        let sum=0,covered=0
        for(let i=0;i<values.length;i+=4){
          sum+=(values[i]*.21+values[i+1]*.72+values[i+2]*.07)
          if(values[i+3]>100)covered++
        }
        return {mean:sum/(c.width*c.height),alpha:covered/(c.width*c.height)}
      })
    }
    await p.goto(pathToFileURL(resolve('example/云栖雅苑-互动演示.html')).href)
    await p.locator('.tags [data-room=living]').waitFor()
    await button('indoor').click()
    const before=await sample()
    assert.ok(before.alpha>.97,'室内不应有大面积空洞')
    await button('lookUp').click()
    await waitFrame()
    const light=p.locator('[data-device="dliving_light"] [role=switch]')
    const box=await canvas.boundingBox()
    const clickLamp=()=>p.mouse.click(box.x+box.width/2,box.y+box.height/2)
    await clickLamp()
    assert.equal(await light.getAttribute('aria-checked'),'false','直接点击主灯关闭')
    await clickLamp()
    assert.equal(await light.getAttribute('aria-checked'),'true')
    await button('reset').click()
    const guide=button('guide')
    assert.equal(await guide.getAttribute('aria-pressed'),'true')
    await guide.click()
    assert.equal(await guide.getAttribute('aria-pressed'),'false')
    await scene('cinema')
    const after=await sample()
    assert.ok(after.mean<before.mean*.82,'观影灯光应明显减暗')
    await button('actions').click()
    const summary=await p.locator('.scene-details').innerText()
    for(const term of ['客厅','主卧','电视控制器 · 已开启','亮度 6%','已合拢'])assert.ok(summary.includes(term),term)
    await p.locator('dialog [data-close]').click()
    await scene('morning')
    for(const id of ['bedroom','dining','entry','kitchen','kids','study','bath']){
      await p.selectOption('.room-options select',id)
      const image=await sample()
      assert.ok(image.alpha>.96&&image.mean>25,JSON.stringify({id,image}))
    }
    await button('ceiling').click()
    await button('labels').click()
    assert.equal(await p.locator('.hotspots').isVisible(),false)
    await button('labels').click()
    assert.equal(await p.locator('.hotspots').isVisible(),true)
    await button('maximize').click()
    const controls=p.locator('.room-panel:not(.tour)')
    assert.equal(await controls.isVisible(),false)
    await p.keyboard.press('Escape')
    assert.equal(await controls.isVisible(),true)
    assert.deepEqual(errors,[])
    console.log(width,'离线八空间室内画面、抬头开关主灯、联动明细、天花标签、沉浸退出通过，平均亮度',before.mean.toFixed(1),'→',after.mean.toFixed(1))
    await p.close()
  }
}finally{await browser.close()}
