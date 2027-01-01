import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,readFileSync,writeFileSync,existsSync,statSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {makeDemo,makeVilla,guestCopy} from '../src/model.js'
import {pointCode,pointNumbers} from '../src/pricing.js'
import {checkRow,commissionSheet,commissionCsv,commissionTemplate,importReceipt,pruneCommission,withCommission} from '../src/commission.js'

test('按安装图点号核验预设和跨层自定义动作，保留独立项目副本及其他场景记录',()=>{
  const p=makeVilla()
  p.devices[0].pointNo=305
  p.household={unknown:'保留'}
  const before=structuredClone(p)
  const sheet=commissionSheet(p,'home')
  assert.equal(sheet.rows[0].point,'P305')
  const numbers=pointNumbers(p.devices)
  for(const row of sheet.rows)assert.equal(row.point,pointCode(numbers.get(row.id)))
  Object.assign(sheet.rows[0],{actual:String(sheet.rows[0].target),result:'pass',note:'内部备注'})
  const next=withCommission(p,sheet)
  assert.deepEqual(before,p)
  assert.notEqual(next.household,p.household)
  assert.equal(next.household.unknown,'保留')
  assert.equal(commissionSheet(next,'home').rows[0].result,'pass')
  assert.equal(commissionSheet(next,'cinema').rows[0].result,'pending')
  const custom=commissionSheet(next,'path')
  assert.equal(custom.rows.length,p.custom[0].actions.length)
  assert.ok(custom.rows.some(r=>r.target===0))
  Object.assign(custom.rows[0],{result:'fail',note:'无法开启'})
  const saved=withCommission(next,custom)
  assert.equal(saved.commission.records.length,2)
  assert.equal(commissionSheet(saved,'path').rows[0].result,'fail')
  assert.equal(commissionSheet(saved,'home').rows[0].note,'内部备注')
  assert.doesNotMatch(JSON.stringify(guestCopy(saved)),/commission|内部备注|无法开启/)
})

test('点位、目标、型号、楼层、用途、项目变更后不能复用旧结论，价格和试演状态无关',()=>{
  const p=makeDemo(),sheet=commissionSheet(p,'home')
  Object.assign(sheet.rows[0],{actual:String(sheet.rows[0].target),result:'pass'})
  const old=withCommission(p,sheet)
  for(const change of [
    q=>q.devices[0].u+=.001,q=>q.devices[0].pointNo=888,q=>q.floors[0].height+=.1,
    q=>q.rooms[0].type='study',q=>q.rooms[0].x++,q=>q.id='clone',
    q=>q.pricing={items:{light:{model:'new'}}},
    q=>q.overrides=[{id:q.devices[0].id,scene:'home',value:0}]
  ]){
    const q=structuredClone(old)
    change(q)
    const updated=commissionSheet(q,'home').rows[0]
    assert.equal(updated.result,'pending')
    assert.ok(updated.stale)
    assert.equal(pruneCommission(q).records.length,0)
    assert.throws(()=>withCommission(q,sheet),/变更/)
  }
  old.devices[0].value=0
  old.pricing={items:{light:{price:'1'}}}
  assert.equal(pruneCommission(old).records.length,1)
  old.devices.shift()
  assert.equal(pruneCommission(old).records.length,0)
})

test('零、温度、百分比、开关和异常备注校验。空场景、最大设备数与失效动作',()=>{
  for(const [kind,actual,ok] of [['light','0',true],['ac','0',true],['ac','15',false],['ac','16',true],['ac','30',true],
    ['ac','31',false],['night','100',true],['night','101',false],['tv','2',false],['tv','1',true],
    ['tv','0',true],['light','1e2',false],['light','-1',false],['light','8.2',false]]){
    assert.equal(!checkRow({kind,actual,note:'',target:Number(actual),result:'pass'}),ok)
  }
  const p=makeDemo(),s=commissionSheet(p,'home')
  Object.assign(s.rows[0],{result:'pass'})
  assert.throws(()=>withCommission(p,s),/实测/)
  s.rows[0].actual='0'
  assert.throws(()=>commissionCsv(s),/不同/)
  Object.assign(s.rows[0],{result:'fail',note:'  '})
  assert.throws(()=>withCommission(p,s),/现象/)
  p.devices=[]
  assert.equal(commissionSheet(p,'home').rows.length,0)
  assert.throws(()=>commissionSheet(p,'deleted'),/移除/)
  const q=makeVilla()
  q.devices=Array.from({length:200},(_,i)=>({...q.devices[0],id:'d'+i,roomId:q.rooms[i%q.rooms.length].id}))
  assert.equal(commissionSheet(q,'cinema').rows[199].point,'P200')
  assert.throws(()=>commissionSheet(q,'path'),/移除/)
})

test('CSV 含目标、位置、实测和结论，转义公式与引号，拒绝附带客户档案',()=>{
  const p=makeDemo(),s=commissionSheet(p,'home')
  Object.assign(s.rows[0],{actual:'0',result:'fail',note:' =SUM(1,2),"差异"'})
  const csv=commissionCsv(s)
  assert.match(csv,/^\uFEFF"场景"/)
  assert.match(csv,/"P01".*"亮度 80%","已关闭","异常","' =SUM\(1,2\),""差异"""/)
  assert.ok(!csv.includes(p.client)&&!csv.includes(p.needs))
})

async function fixture(){
  const p=makeDemo(),sheet=commissionSheet(p,'home'),map=await commissionTemplate(sheet)
  assert.ok(!JSON.stringify(map).includes(p.client))
  const find=kind=>map.points.find(r=>r.kind===kind)
  for(const kind of ['light','curtain','tv','lock']){
    const item=find(kind)
    item.entity=item.domain+'.test_'+kind
  }
  return {p,sheet,map}
}

// Run the actual standalone CLI in a clean child. Replace fetch before import,
// so even malformed configurations cannot reach the network.
function run(map,mode='ok',env={}){
  const dir=mkdtempSync(join(tmpdir(),'future-states-'))
  const input=join(dir,'map.json'),output=join(dir,'result.json')
  const stub=`
    const mode=${JSON.stringify(mode)}
    const token=process.env.HA_TOKEN
    const calls=[]
    process.on('exit',()=>console.log(JSON.stringify(calls)))
    if(mode==='timeout')AbortSignal.timeout=()=>AbortSignal.abort()
    globalThis.fetch=async(url,opts)=>{
      calls.push(url)
      if(opts.method!=='GET'||opts.redirect!=='error'||opts.headers.Authorization!=='Bearer '+token||opts.body)
        throw Error('unexpected options')
      opts.signal.throwIfAborted()
      const entity_id=url.split('/').at(-1)
      const kind=entity_id.split('_').at(-1)
      const state={light:'on',curtain:'open',lock:'locked',tv:'off'}[kind]
      const data={entity_id,state,attributes:{brightness:204,current_position:67,private:'do-not-log'},
        last_reported:new Date(Date.now()-1000).toISOString()}
      if(mode==='unknown')data.state='unavailable'
      if(mode==='wrong')data.entity_id='light.other'
      if(mode==='bad')data.attributes.brightness='255'
      if(mode==='old')data.last_reported='2020-01-01T00:00:00Z'
      if(mode==='future')data.last_reported='2099-12-30T12:00:00Z'
      if(mode==='failure')throw Error(token)
      if(mode==='huge')data.padding=' '.repeat(131072)
      if(mode==='broken')return new Response('{',{headers:{'Content-Type':'application/json'}})
      if(mode==='mixed'&&kind==='tv')return new Response('forbidden',{status:403})
      const code=Number(mode)
      return Response.json(data,{status:code||200})
    }
    await import(${JSON.stringify(new URL('../read-states.mjs',import.meta.url).href)})
  `
  try{
    writeFileSync(input,JSON.stringify(map))
    if(mode==='exists')writeFileSync(output,'{}')
    const run=spawnSync(process.execPath,['--input-type=module','-e',stub,'reader',input,output],{
      env:{HA_TOKEN:'test-credential',HA_URL:'https://ha.invalid:8123/',...env},timeout:10000,encoding:'utf8'
    })
    assert.ifError(run.error)
    const body=existsSync(output)?readFileSync(output,'utf8'):''
    assert.doesNotMatch(run.stdout+run.stderr+body,/do-not-log|test-credential/)
    if(body&&mode!=='exists'&&process.platform!=='win32')assert.equal(statSync(output).mode&0o777,0o600)
    const calls=JSON.parse(run.stdout.trim().split('\n').at(-1))
    return {status:run.status,body,calls,error:run.stderr}
  }finally{rmSync(dir,{recursive:true,force:true})}
}

test('映射模板 → 真实 CLI 与模拟 REST → 界面导入、保存、CSV，协议不能覆盖人工结论',async()=>{
  const {p,sheet,map}=await fixture()
  const result=run(map)
  assert.equal(result.status,0,result.error)
  assert.deepEqual(result.calls,map.points.filter(m=>m.entity).map(m=>'https://ha.invalid:8123/api/states/'+m.entity))
  assert.doesNotMatch(result.body,/test_light|ha\.invalid|entity_id|attributes/)
  const receipt=JSON.parse(result.body)
  const imported=await importReceipt(sheet,receipt)
  assert.equal(imported.rows.find(r=>r.kind==='light').protocol.value,80)
  assert.equal(imported.rows.find(r=>r.kind==='curtain').protocol.value,67)
  assert.equal(imported.rows.find(r=>r.kind==='lock').protocol.value,1)
  assert.equal(imported.rows.find(r=>r.kind==='tv').protocol.value,0)
  assert.ok(imported.rows.every(r=>r.result==='pending'&&r.actual===''))
  assert.ok(sheet.rows.every(r=>!r.protocol))
  const saved=withCommission(p,imported)
  const read=commissionSheet(saved,'home')
  assert.match(commissionCsv(read),/读数相符/)
  assert.match(commissionCsv(read),/读数有差异/)
  await assert.rejects(importReceipt(read,receipt),/已导入/)
  const delayed=structuredClone(receipt)
  delayed.readAt=Date.now()
  delayed.readings[0].reportedAt-=1000
  await assert.rejects(importReceipt(read,delayed),/倒退/)
  await assert.rejects(importReceipt(commissionSheet(p,'cinema'),receipt),/不匹配/)
  for(const alter of [r=>r.readAt+=60000,r=>r.readAt-=300001,r=>r.readings[0].reportedAt-=300001,
    r=>r.readings[0].value=999,r=>r.readings.push(r.readings[0]),r=>r.readings[0].kind='tv',
    r=>r.readings[0].point='P9999',r=>r.readings[0].token='private',r=>r.binding='other']){
    const copy=structuredClone(receipt)
    alter(copy)
    await assert.rejects(importReceipt(sheet,copy))
  }
})

test('凭据、根地址、TLS、配置及重复映射在联网前拒绝',async()=>{
  const {map}=await fixture()
  for(const env of [{HA_TOKEN:''},{HA_URL:'http://localhost:8123'},{HA_URL:'https://me@ha.invalid'},
    {HA_URL:'https://ha.invalid/path'},{NODE_TLS_REJECT_UNAUTHORIZED:'0'}]){
    const result=run(map,'ok',env)
    assert.equal(result.status,1)
    assert.equal(result.calls.length,0)
  }
  for(const alter of [m=>m.points[1].entity=m.points[0].entity,m=>m.points[1].point='P99',
    m=>m.points.at(-1).entity='../states',m=>m.points[0].entity='lock.test',m=>m.access_token='private',
    m=>m.points.forEach(item=>item.entity='')]){
    const copy=structuredClone(map)
    alter(copy)
    const result=run(copy)
    assert.equal(result.status,1)
    assert.equal(result.calls.length,0)
  }
})

test('重定向、认证、异常响应、部分失败、超时、时钟和过期状态均拒绝，输出不覆盖',async()=>{
  const {map}=await fixture()
  for(const mode of ['302','401','404','500','unknown','mixed','timeout','wrong','bad','old','future','failure','huge','broken','exists']){
    const result=run(map,mode)
    assert.equal(result.status,1,mode)
    assert.equal(result.body,mode==='exists'?'{}':'',mode)
    if(mode==='timeout')assert.match(result.error,/超时/)
    if(mode==='mixed')assert.ok(result.calls.length>1)
  }
})
