import test from 'node:test'
import assert from 'node:assert/strict'
import { totals, cents, pointRows, pointNumbers, quoteDocument, csvText, planSlice } from '../src/pricing.js'

const catalog = {
  light:{name:'射灯',model:'L-01',price:119.9},
  switch:{name:'开关',model:'S-01',price:69.99}
}
const make = () => ({
  title:'夜间照明',client:'胡先生',budget:500,profile:'保密档案',needs:'访谈资料',
  rooms:[{id:'a',name:'主卧',w:4,d:3.5},{id:'b',name:'书房',w:3,d:3}],
  devices:['a','b','a','a'].map((roomId,i) => ({
    id:'d'+i,roomId,kind:i===3 ? 'switch' : 'light',height:1.2,u:.25,v:.23
  })),
  custom:[{actions:[{id:'d0'},{id:'d1'}]},{actions:[{id:'d1'}]}],
  pricing:{parts:'8.01',service:'59.99',discount:'12.87'}
})
test('四台实物分属两间，联动反复引用不加量，报价按分核算', () => {
  const project = make()
  const copy = structuredClone(project)
  const s = totals(project,catalog)
  assert.equal(s.count,4)
  assert.deepEqual(s.lines.map(l => l.count),[3,1])
  assert.equal(s.lines[0].allocation,'主卧 × 2、书房 × 1')
  assert.equal(s.hardware,42969)
  assert.equal(s.totalCents,48482)
  assert.equal(s.total,484.82)
  assert.equal(s.balance,1518)
  assert.equal(s.examples,2)
  assert.deepEqual(copy,project)
})
test('门店单价 0 与缺价分开处理，缺价禁止把小计称为合计', () => {
  const p = make()
  p.pricing.items = {light:{price:'0'},switch:{price:''}}
  const s = totals(p,catalog)
  assert.equal(s.pending,1)
  assert.equal(s.examples,0)
  assert.equal(s.balance,null)
  assert.equal(s.hardware,0)
  const doc = quoteDocument(p,s,'2026-12-28')
  assert.equal(doc.lines[0][5],'0.00')
  assert.equal(doc.lines[1][5],'待核价')
  assert.equal(doc.costs.at(-1)[0],'已计价部分小计')
  assert.doesNotMatch(JSON.stringify(doc),/保密档案|访谈资料|预算/)
})
test('超预算不丢失小数；无预算不虚构差额', () => {
  const p = make()
  p.pricing.items = {light:{price:'200.01'}}
  assert.equal(totals(p,catalog).balance,-22515)
  p.budget=0
  assert.equal(totals(p,catalog).balance,null)
})
test('非法金额、优惠超额、空项目均不能出单', () => {
  for (const invalid of ['',null,undefined,'10.123','-1','0x10','1e3','NaN','100000000',Infinity]) {
    assert.equal(cents(invalid),null)
  }
  for (const [field,value] of [['service','-5'],['discount','500'],['parts','不详']]) {
    const p=make()
    p.pricing[field]=value
    const s=totals(p,catalog)
    assert.ok(s.errors.length)
    assert.equal(s.totalCents,null)
    assert.throws(()=>quoteDocument(p,s,'2026-12-28'))
  }
  const empty={rooms:[],devices:[]}
  assert.throws(()=>quoteDocument(empty,totals(empty,catalog),'2026-12-28'),/请先添加设备/)
})
test('最大规模二百台、最大单价仍可精确表示', () => {
  const p=make()
  p.pricing={items:{light:{price:'99999999.99'}}}
  p.rooms=Array.from({length:10},(_,i)=>({name:'空间'+i,id:'r'+i}))
  p.devices=Array.from({length:200},(_,i)=>({kind:'light',id:'d'+i,roomId:'r'+(i%10)}))
  const s=totals(p,catalog)
  assert.equal(s.totalCents,1999999999800)
  assert.equal(s.status,'门店录入价')
  assert.equal(s.lines[0].inRooms.get('r0'),20)
})
test('输入房间失联、设备重复、未知类型不可漏报', () => {
  for (const patch of [{roomId:'missing'},{id:'d1'},{kind:'__proto__'}]) {
    const p=make()
    Object.assign(p.devices[0],patch)
    const s=totals(p,catalog)
    assert.ok(s.errors.length)
    assert.throws(()=>quoteDocument(p,s,'2026-12-28'))
  }
})
test('点号保持唯一，坐标源于房间米制和设备比例', () => {
  const p=make()
  p.devices[0].pointNo=2
  p.devices[1].pointNo=2
  assert.deepEqual([...pointNumbers(p.devices).values()],[2,1,3,4])
  const rows=pointRows(p,totals(p,catalog))
  assert.deepEqual(rows[0],['P02','一层','主卧','射灯','','L-01','待核','1.000','0.805','1.200'])
  assert.equal(rows[1][7],'0.750')
})
test('跨层同名空间独立核量，过滤天花与墙面不重排全屋点号，设备高度跟随本层', () => {
  const p = make()
  p.floors=[{id:'f1',name:'底层',height:3.6},{id:'f2',name:'阁楼',height:2.9}]
  p.rooms.forEach((r,i)=>{r.floor=p.floors[i].id;r.name='休息区'})
  const specs={light:{...catalog.light,mount:'ceiling'},switch:{...catalog.switch,mount:'wall'}}
  const s=totals(p,specs)
  assert.equal(s.lines[0].allocation,'底层 · 休息区 × 2、阁楼 · 休息区 × 1')
  const upper=planSlice(p,specs,'f2','ceiling')
  const lower=planSlice(p,specs,'f1','other')
  assert.equal(upper.devices.length,1)
  assert.equal(lower.devices.length,1)
  assert.deepEqual(pointRows(upper,s)[0],['P02','阁楼','休息区','射灯','','L-01','天花','0.750','0.690','2.900'])
  assert.equal(pointRows(lower,s)[0][0],'P04')
  assert.equal(pointRows(lower,s)[0].at(-1),'1.200')
  assert.equal(planSlice(p,specs,'f2','other').devices.length,0)
  assert.equal(pointRows(p,s)[0].at(-1),'3.600')
  assert.equal(s.totalCents,48482)
})
test('表格保留中文、逗号、引号和换行，避免输入前缀成为公式', () => {
  const csv=csvText([['含"引号",换行\n继续','\u200b=1','@test','＋2','-1','  +1','\t9','原木']])
  assert.ok(csv.startsWith('\uFEFF"含""引号"",换行\n继续",'))
  for (const value of ['\u200b=1','@test','＋2','-1','  +1','\t9']) assert.ok(csv.includes('"\''+value+'"'))
  assert.ok(csv.endsWith('"原木"\r\n'))
})
