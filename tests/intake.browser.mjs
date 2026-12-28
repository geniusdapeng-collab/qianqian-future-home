// Run against the built local application and its actual static resource policy.
import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { zipSync, strToU8 } from 'fflate'

async function localServer() {
  const probe = createServer()
  probe.listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const port = probe.address().port
  await new Promise((resolve,reject)=>probe.close(error=>error ? reject(error) : resolve()))
  const child = spawn(process.execPath, [fileURLToPath(new URL('../serve.mjs',import.meta.url))], {
    env: { ...process.env, PORT:String(port) }, stdio: ['ignore','pipe','inherit']
  })
  const origin = 'http://127.0.0.1:'+port
  try {
    const signal=AbortSignal.timeout(8000)
    await once(child,'spawn',{signal})
    const [message] = await once(child.stdout,'data',{signal})
    assert.ok(message.toString().includes(origin))
    const worker = await fetch(origin+'/pdf.worker.min.mjs',{method:'HEAD',signal})
    assert.equal(worker.status,200,'PDF worker must be accessible')
    assert.equal(worker.headers.get('x-future-home'),'studio')
    return {origin,child}
  } catch (error) {
    child.kill()
    throw error
  }
}

async function documents(browser) {
  const page=await browser.newPage()
  try {
    await page.setContent('<meta charset=utf-8><h1>主卧不要窗帘。喜欢看电影。</h1>')
    const report=await page.pdf()
    await page.setContent(`<meta charset="utf-8">
      <style>@page{margin:0}body{margin:0;padding:100px}section{display:flex;border:8px solid #111;width:560px;height:420px}
      main{width:300px;border-right:8px solid #111}aside{flex:1}article{height:230px;border-bottom:8px solid #111}</style>
      <div style="break-after:page">封面</div><section><main></main><aside><article></article></aside></section>`)
    const duplex=await page.pdf()
    const docx=Buffer.from(zipSync({'word/document.xml':strToU8(
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>二楼不需要摄像头。</w:t></w:r></w:p></w:body></w:document>'
    )}))
    return { report, duplex, docx }
  } finally {await page.close()}
}

async function check(browser,origin,docs,width) {
  const page=await browser.newPage({viewport:{width,height:940}})
  const errors=[]
  page.setDefaultTimeout(30000)
  page.on('pageerror',error=>errors.push(error.message))
  page.on('request',request=>{
    const url=new URL(request.url())
    if(url.origin!==origin && !['data:','blob:'].includes(url.protocol)) errors.push(url.origin)
  })
  page.on('response',res=>{if(res.status()>=400) errors.push([res.status(),res.url().slice(0,120)])})
  const field=name=>page.locator('.intake [name="'+name+'"]')
  const click=key=>page.locator('.intake [data-do="'+key+'"]').click()
  async function importFile(name,file) {
    await field(name).setInputFiles(file)
    await page.waitForFunction(()=>!document.querySelector('.if-body').inert)
    return page.locator('.if-message').textContent()
  }
  const roomCount=()=>page.locator('.intake [data-room]').count()
  await page.goto(origin+'/')
  await page.locator('.experience').waitFor()
  await page.locator('#new').click()
  await field('title').fill('多楼层试验 <自由> &')
  await field('client').fill('测试家庭')
  for(const [key,file] of [['profileFile','01-客户档案.txt'],['needsFile','02-需求报告.txt'],
    ['floorFile','03-户型图.png'],['references','04-软装色卡.png']]) {
    await importFile(key,fileURLToPath(new URL('../example/试用资料/'+file,import.meta.url)))
  }
  assert.equal(await field('area').inputValue(),'123.2')
  assert.equal(await field('budget').inputValue(),'36000')
  assert.equal(await roomCount(),8)
  await importFile('needsFile',{name:'需求.pdf',buffer:docs.report,mimeType:'application/pdf'})
  assert.match(await field('needs').inputValue(),/主卧不要窗帘/)
  await importFile('needsFile',{name:'补充.docx',buffer:docs.docx,mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'})
  assert.match(await field('needs').inputValue(),/二楼不需要摄像头/)
  await importFile('needsFile',{name:'偏好.md',buffer:Buffer.from('喜欢原木色'),mimeType:'text/markdown'})
  assert.match(await field('needs').inputValue(),/喜欢原木色/)
  assert.match(await importFile('floorFile',{name:'坏图.png',buffer:Buffer.from('bad'),mimeType:'image/png'}),/无法解码/)
  assert.equal(await roomCount(),8)
  await click('addFloor')
  const plan={name:'duplex.pdf',buffer:docs.duplex,mimeType:'application/pdf'}
  await field('pdfPage').fill('3')
  assert.match(await importFile('floorFile',plan),/共 2 页/)
  await field('pdfPage').fill('2')
  assert.match(await importFile('floorFile',plan),/第 2 页检测到 3 个候选/)
  assert.equal(await roomCount(),3)
  await field('floorHeight').fill('3.2')
  await field('area').fill('87')
  await field('area').blur()
  await field('floorName').fill('二层套房')
  await click('copyFloor')
  assert.equal(await roomCount(),3)
  await click('clear')
  assert.equal(await roomCount(),0)
  await click('undo')
  assert.equal(await roomCount(),3)
  await click('removeFloor')
  await click('restoreFloor')
  assert.equal(await page.locator('.intake [name=floorId] option').count(),3)
  await click('removeFloor')
  await page.locator('.intake button[type=submit]').click()
  await page.locator('.intake').waitFor({state:'detached'})
  await page.reload()
  await page.locator('.experience').waitFor()
  await page.locator('#edit').click()
  assert.equal(await roomCount(),8)
  assert.equal(await field('title').inputValue(),'多楼层试验 <自由> &')
  assert.equal(await field('budget').inputValue(),'36000')
  assert.equal(await page.locator('.if-gallery img').count(),1)
  await field('floorId').selectOption({index:1})
  assert.equal(await roomCount(),3)
  assert.equal(await field('floorHeight').inputValue(),'3.2')
  assert.equal(await field('area').inputValue(),'87')
  assert.equal(await field('pdfPage').inputValue(),'2')
  assert.equal(await field('floorName').inputValue(),'二层套房')
  assert.match(await page.locator('.if-total').textContent(),/210\.2/)
  const clipped=await page.evaluate(()=>[...document.querySelectorAll('.intake,.if-body,.if-column,.intake section')]
    .filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.className))
  assert.deepEqual(clipped,[])
  assert.deepEqual(errors,[])
  await page.close()
  console.log('Chrome '+width+' × 940 · 导入、异常、复制、恢复、双层重载通过')
}

const {origin,child}=await localServer()
try {
  const browser=await chromium.launch({channel:'chrome',headless:true})
  try {
    const docs=await documents(browser)
    for(const width of [1330,375]) await check(browser,origin,docs,width)
  } finally {await browser.close()}
} finally {child.kill()}
