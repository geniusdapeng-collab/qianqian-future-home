import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {makeDemo,configure,apply,scenes} from '../src/model.js'
import {customerHtml} from '../src/pack.js'
import {combineLevels,floorNames,roomTypes} from '../src/recognition.js'
const levels=floorNames.map((name,i)=>({
  id:'f'+(i+1),name,area:192,height:i===5?6:i===0?2.4:3,bedrooms:4,planSource:'manual',
  rooms:['living','dining','bath','kitchen','entry','entry','kids','study','bedroom','bedroom','balcony','study'].map((type,j)=>({
    type,id:'r'+i+'x'+j,name:roomTypes[type]+(j+1),x:j%4*4-6,z:Math.floor(j/4)*4-4,w:4,d:4
  }))
}))
const project=configure({...makeDemo(),...combineLevels(levels),devices:[],needs:'全屋不要空调、窗帘、面板、夜灯。',profile:'',preferences:'暖光'})
for(let i=0;project.devices.length<200;i++){
  const r=project.rooms[i%project.rooms.length]
  project.devices.push({roomId:r.id,id:'extra'+i,kind:'spot',u:i<72?.23:.76,v:.28,manual:true,height:levels.find(f=>f.id===r.floor).height,value:80})
}
configure(project)
apply(project,scenes(project)[0])
assert.equal(project.devices.length,200)
assert.equal(project.rooms.length,72)
const template=(await readFile('example/云栖雅苑-互动演示.html','utf8')).replace(/<script id="data" type="application\/json">.*?<\/script>/s,'<!--CUSTOMER-->')
assert.ok(template.includes('<!--CUSTOMER-->'))
const dir=await mkdtemp(join(tmpdir(),'future-home-limit-'))
const b=await chromium.launch({channel:'chrome',headless:true})
try{
  const path=join(dir,'max.html')
  await writeFile(path,customerHtml(template,project))
  const p=await b.newPage({offline:true,viewport:{width:1360,height:880},reducedMotion:'reduce'})
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  const run=async(file,largest=false)=>{
    const start=performance.now()
    await p.goto(pathToFileURL(file).href,{timeout:60000})
    await p.locator('.tags button:visible').first().waitFor({timeout:60000})
    const ms=Math.round(performance.now()-start)
    if(largest){
      const render=()=>p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))))
      await p.locator('.floors [data-floor=all]').click()
      await p.locator('.level-tags button:visible').first().waitFor()
      await render()
      assert.equal(await p.locator('.level-tags button:visible').count(),6)
      await p.locator('.floors [data-floor=f6]').click()
      await p.locator('[data-act=ceiling]').click()
      await render()
      assert.match(await p.locator('.panel-heading').innerText(),/6 m/)
      const guide=p.locator('[data-act=guide]')
      assert.equal(await guide.getAttribute('aria-pressed'),'true')
      await guide.click()
      assert.equal(await guide.getAttribute('aria-pressed'),'false')
      await p.locator('[data-scene=sleep]').click()
      await render()
      assert.match(await p.locator('.mode-feedback').textContent(),/6 层 72 个空间联动/)
      await p.locator('[data-act=present]').click()
      await p.locator('.film[data-frame=city]').waitFor()
      assert.equal(await p.locator('.film-head select').inputValue(),'f6')
      for(const id of ['f6','f1','f4']){
        await p.locator('.film-head select').selectOption(id)
        await p.locator('[data-chapter=walk]').click()
        await p.locator('.film[data-frame=walk]').waitFor()
        assert.equal(await p.locator('.film-controls option').count(),12)
        await p.locator('[data-chapter=light]').click()
        await p.locator('.film[data-frame=light]').waitFor()
        assert.equal(await p.locator('.film-controls select').inputValue(),'r'+(Number(id.slice(1))-1)+'x1')
      }
      await p.locator('[data-film=close]').click()
      await render()
      assert.match(await p.locator('.panel-heading').innerText(),/6 m/)
    }
    return ms
  }
  for(const name of ['云栖雅苑','松庭别墅']){
    console.log(name,'本机离线首个房名可见',await run(join(process.cwd(),'example',name+'-互动演示.html')),'ms')
  }
  console.log('6层、72个空间、200台设备离线首个房名可见',await run(path,true),'ms，整栋、六层天花、睡眠场景和放映切层通过')
  assert.deepEqual(errors,[])
}finally{
  await b.close()
  await rm(dir,{recursive:true,force:true})
}
