import test from 'node:test'
import assert from 'node:assert/strict'
import {apply,catalog,configure,makeDemo,makeVilla,scenes} from '../src/model.js'
import {pointNumbers,totals} from '../src/pricing.js'
import {scenario} from '../src/scenario.js'
import {comparePlans,mountCompare,sameLayout,withoutDevice} from '../src/compare.js'

const curtain='dliving_curtain'
const light='dliving_light'
const peerOf=p=>({...structuredClone(p),id:'other',title:'另一方案'})
const read=(p,id)=>p.devices.find(d=>d.id===id)
const fullRun=p=>scenario(p,{from:'current',target:'cinema'})
const point=(result,id)=>result.rows.find(row=>row.a?.d.id===id)
const action=(id,value)=>({id,value})
const custom=(id,actions,name=id)=>({id,actions,name,hour:21,icon:'Sparkles'})

test('同户型允许房间和楼层改名、房间重排；楼层顺序、层高、几何、用途与稳定编号须一致',()=>{
  const p=makeVilla(),q=peerOf(p)
  q.rooms.reverse()
  q.rooms.forEach(r=>r.name='同名空间')
  q.floors[0].name='底楼'
  assert.equal(sameLayout(p,q),true)
  for(const edit of [
    b=>b.floors.reverse(),b=>b.floors[0].height+=.01,b=>b.floors[0].id='new',
    b=>b.rooms[0].id=b.rooms[1].id,b=>b.rooms[0].type='study',b=>b.rooms[0].floor='f1',
    b=>b.rooms.splice(0,1),b=>b.rooms[0]=null,b=>b.rooms[0].x=NaN,
    ...['x','z','w','d'].map(k=>b=>b.rooms[0][k]+=.001)
  ]){
    const b=structuredClone(q)
    edit(b)
    assert.equal(sameLayout(p,b),false,String(edit))
    assert.throws(()=>comparePlans(p,b),/房间布局/)
  }
  assert.equal(sameLayout(p,makeDemo()),false)
  assert.equal(sameLayout(null,p),false)
})

test('逐台试减单层、多层样板的设备，原件不变，剩余点号稳定且重配后不复生',()=>{
  for(const p of [makeDemo(),makeVilla()]){
    p.devices[2].pointNo=800
    p.devices[3].pointNo=800
    const original=structuredClone(p)
    const numbers=pointNumbers(p.devices)
    for(const d of p.devices){
      const q=withoutDevice(p,d.id)
      assert.equal(q.devices.length,p.devices.length-1)
      assert.equal(read(q,d.id),undefined)
      assert.ok(q.exclusions.includes(d.roomId+':'+d.kind))
      assert.ok(q.devices.every(item=>item.pointNo===numbers.get(item.id)))
      assert.ok(q.custom.every(s=>s.actions.length&&s.actions.every(a=>a.id!==d.id)))
      const r=comparePlans(p,q,{from:'home',target:'cinema'})
      assert.equal(r.delta,-catalog[d.kind].price*100)
      assert.equal(r.rows.filter(row=>row.changes.length).length,1)
      assert.deepEqual(point(r,d.id).changes,['移除'])
      assert.equal(r.a.run.total-r.b.run.total,1)
      assert.equal(r.a.run.changed-r.b.run.changed,Number(point(r,d.id).a.action.changed))
      const expected=scenes(p).filter(s=>s.actions.some(a=>a.id===d.id)).map(s=>s.id)
      assert.deepEqual(r.choices.filter(s=>s.different).map(s=>s.id),expected)
      assert.equal(read(configure(q,p),d.id),undefined)
    }
    assert.deepEqual(p,original)
    assert.throws(()=>withoutDevice(p,'missing'),/不存在/)
  }
})

test('移除只清理这台的预设覆盖与自定义动作，空场景只剩 A 可试演，成员与软装均独立',()=>{
  const p=makeDemo()
  p.custom=[custom('only',[action(curtain,10)]),custom('rest',[action(light,18),action(curtain,0)])]
  p.overrides=[{scene:'cinema',id:curtain,value:20},{scene:'cinema',id:light,value:30}]
  p.household=[{role:'爸爸',name:'姓名'}]
  const q=withoutDevice(p,curtain)
  assert.deepEqual(q.overrides,[p.overrides[1]])
  assert.deepEqual(q.custom,[custom('rest',[action(light,18)])])
  assert.equal(q.scene,'')
  q.household[0].name='另一个名字'
  q.decor.scheme='noir'
  assert.equal(p.household[0].name,'姓名')
  assert.equal(p.decor.scheme,'auto')
  const only=comparePlans(p,q,{target:'only'})
  assert.equal(only.selected.oneSide,'A')
  assert.deepEqual([only.a.run.total,only.b.run.total],[1,0])
  assert.equal(comparePlans(q,p,{target:'only'}).selected.oneSide,'B')
  const r=comparePlans(p,q,{target:'cinema'})
  assert.equal(point(r,curtain).a.action.after,20)
  assert.equal(point(r,light).b.action.after,30)
  assert.deepEqual(r.selected.diffs.map(d=>[d.av,d.bv]),[[20,undefined]])
})

test('只对齐同房、同类、同 id 的设备；两案从 A 自定义零值起步，B 新设备采用 B 自己的起点',()=>{
  const p=makeDemo(),q=peerOf(p)
  const extra={...read(q,light),id:'extra',value:88,manual:true}
  q.devices.push(extra)
  read(q,curtain).value=9
  p.custom=[custom('start',[action(light,0)])]
  q.custom=[custom('start',[action(light,30),action(extra.id,7)])]
  q.overrides=[{scene:'cinema',id:light,value:0}]
  const before=structuredClone([p,q])
  const r=comparePlans(p,q,{from:'start',target:'cinema'})
  const lamp=point(r,light)
  assert.deepEqual([lamp.a.action.before,lamp.b.action.before],[0,0])
  assert.deepEqual([lamp.a.action.after,lamp.b.action.after],[6,0])
  assert.equal(lamp.a.action.changed,true)
  assert.equal(lamp.b.action.changed,false)
  assert.equal(read(r.b.project,extra.id).value,7)
  assert.equal(read(r.b.project,curtain).value,read(p,curtain).value)
  assert.equal(r.a.project.hour,r.b.project.hour)
  assert.deepEqual([p,q],before)
  q.custom=[]
  const fallback=comparePlans(p,q,{from:'start'})
  assert.equal(read(fallback.b.project,extra.id).value,88)
  assert.equal(read(fallback.b.project,light).value,0)
  read(q,light).roomId='bedroom'
  const moved=comparePlans(p,q)
  assert.deepEqual(point(moved,light).changes,['移除'])
  assert.deepEqual(moved.rows.find(row=>row.b?.d.id===light).changes,['新增'])
})

test('点位、价源、配置与目标各自比较，含安装、辅材与折扣，零价按分算，待核价不显示节省',()=>{
  const p=makeDemo(),q=peerOf(p)
  p.pricing={service:'60.50',parts:'9.40',discount:'10',items:{tv:{price:'0'}}}
  q.pricing={service:'50.01',parts:'3',discount:'8.88',items:{tv:{price:'10.09',brand:'门店',model:'T-X'}}}
  read(q,'dliving_tv').u=.17
  read(q,curtain).pointNo=995
  const r=comparePlans(p,q)
  assert.equal(r.delta,-568)
  assert.equal(r.delta,totals(q,catalog).totalCents-totals(p,catalog).totalCents)
  assert.deepEqual(point(r,'dliving_tv').changes,['点位','型号或品牌','单价或价源'])
  assert.deepEqual(point(r,curtain).changes,['点位'])
  assert.equal(r.selected.diffs.length,0)
  q.pricing.items.tv.price=''
  const unpriced=comparePlans(p,q)
  assert.equal(unpriced.pending,true)
  assert.equal(unpriced.delta,null)
  assert.equal(unpriced.invalid,false)
  for(const price of ['-1','5.001','错误']){
    q.pricing.items.tv.price=price
    const invalid=comparePlans(p,q)
    assert.equal(invalid.invalid,true)
    assert.equal(invalid.delta,null)
  }
  q.pricing={discount:totals(q,catalog).hardware/100+500}
  assert.ok(comparePlans(p,q).invalid)
})

test('预设、自定义以及当前状态的每种起点与目标都和实际试演一致，含显式关灯和不参与动作',()=>{
  const p=makeVilla(),q=peerOf(p)
  const id=p.devices.find(d=>d.kind==='light').id
  q.overrides=[{scene:'cinema',id,value:0}]
  q.custom[0].actions=q.custom[0].actions.filter(a=>a.id!==id)
  q.devices.forEach(d=>d.value=0)
  const original=structuredClone([p,q])
  for(const from of ['current',...scenes(p).map(s=>s.id)]){
    const base=structuredClone(p)
    if(from!=='current')apply(base,scenes(base).find(s=>s.id===from))
    for(const {id:target} of scenes(p)){
      const report=comparePlans(p,q,{from,target})
      for(const side of [report.a,report.b]){
        assert.deepEqual(side.project.devices.map(d=>d.value),base.devices.map(d=>d.value))
        const expected=structuredClone(side.project)
        apply(expected,scenes(expected).find(s=>s.id===target))
        assert.deepEqual(side.project.devices.map(side.run.at(999,1).value),expected.devices.map(d=>d.value))
        assert.equal(side.run.changed,expected.devices.filter((d,i)=>d.value!==base.devices[i].value).length)
      }
    }
  }
  const path=comparePlans(p,q,{target:'path'})
  assert.deepEqual(path.selected.diffs.map(d=>[d.av,d.bv]),[[0,undefined]])
  assert.deepEqual([p,q],original)
})

test('空户型设备、最后一台、二百台、坏数据和越界动作可控处理',()=>{
  const p=makeDemo()
  p.devices=p.devices.slice(0,1)
  const empty=withoutDevice(p,p.devices[0].id)
  assert.equal(comparePlans(p,empty).b.run.total,0)
  assert.equal(comparePlans(empty,empty).delta,0)
  for(const edit of [
    q=>q.devices.push({...q.devices[0]}),q=>q.devices[0].kind='__proto__',q=>q.devices[0].value=-1,
    q=>q.custom=[custom('missing',[action('gone',0)])],
    q=>q.custom=[custom('bad',[action(light,101)])],
    q=>q.custom=[custom('cinema',[action(light,32)])]
  ]){
    const q=peerOf(p)
    edit(q)
    assert.throws(()=>comparePlans(p,q),/核对/)
  }
  assert.throws(()=>comparePlans(p,p,{target:'missing'}),/目标/)
  assert.throws(()=>comparePlans(p,p,{from:'missing'}),/起点/)
  const big=makeVilla()
  big.custom=[]
  big.devices=Array.from({length:200},(_,i)=>({...p.devices[0],id:'l'+i,roomId:big.rooms[Math.floor(i/24)].id}))
  big.pricing={items:{light:{price:'99999999.99'}}}
  const r=comparePlans(big,withoutDevice(big,'l99'))
  assert.equal(r.delta,-9999999999)
  assert.equal(r.a.sheet.totalCents,1999999999800)
  assert.equal(r.b.run.total,199)
  assert.equal(point(r,'l199').b.number,'P200')
})

// Exercise the real mounted event handlers without a renderer or IndexedDB.
// Browser integration separately checks the native controls and 3D output.
function mount(options){
  const controls=new Map()
  const root={
    querySelector(selector){
      if(!controls.has(selector))controls.set(selector,{
        focus(){this.focused=true},
        scrollIntoView(){this.scrolled=true},
        setAttribute(k,v){this[k]=v},
        removeAttribute(k){delete this[k]}
      })
      return controls.get(selector)
    },
    querySelectorAll(){return [...controls.values()].filter(c=>!c.disabled)}
  }
  const state=options.state||{}
  mountCompare(root,{...options,state})
  const field=key=>root.querySelector('[data-cmp="'+key+'"]')
  const click=(cmp,cmpScene)=>root.onclick({target:{closest:()=>({dataset:{cmp,cmpScene}})}})
  const change=(cmp,value)=>root.onchange({target:{dataset:{cmp},value}})
  const input=value=>{
    const target=Object.assign(field('title'),{dataset:{cmp:'title'},value})
    root.oninput({target})
  }
  return {root,state,field,click,change,input}
}

test('无副本可试减、反查传感器保持状态、撤销、切换同户型并返回同一选择，渲染转义用户字段',()=>{
  const p=makeDemo(),q=peerOf(p)
  p.title='<script>alert("x")</script>'
  q.title='可比 & 副本'
  p.rooms[0].name='房间"><img>'
  p.custom=[custom('n<1',[action(light,5)],'半夜<读书>')]
  const original=structuredClone(p)
  const {root,state,click,change}=mount({project:p,plans:[p,q,makeVilla()]})
  assert.equal(state.device,curtain)
  assert.match(root.innerHTML,/可比 &amp; 副本/)
  assert.doesNotMatch(root.innerHTML,/松庭别墅|<script>|<img>|<读书>/)
  assert.match(root.innerHTML,/B 比 A 少 ¥1,290\.00/)
  change('device',p.devices.find(d=>d.kind==='sensor').id)
  assert.match(root.innerHTML,/保持监测中，无状态变化/)
  assert.match(root.innerHTML,/不触发真实设备/)
  click('undo')
  assert.equal(state.device,'')
  assert.match(root.innerHTML,/两案同价/)
  assert.doesNotMatch(root.innerHTML,/data-cmp="save"/)
  change('plan',q.id)
  assert.doesNotMatch(root.innerHTML,/data-cmp="device"/)
  click(null,'n<1')
  assert.equal(state.target,'n<1')
  const next=mount({project:p,plans:[p,q],state})
  assert.match(next.root.innerHTML,/value="other" selected/)
  assert.match(next.root.innerHTML,/value="n&lt;1" selected/)
  change('plan','')
  change('device',light)
  assert.match(root.innerHTML,/移除后场景为空/)
  assert.match(root.innerHTML,/data-cmp="save" disabled/)
  assert.deepEqual(p,original)
})

test('A、B 交替试演传独立完整副本，目标为空不传替代；播放器异常可恢复',()=>{
  const p=makeDemo()
  p.custom=[custom('only',[action(curtain,100)])]
  const original=structuredClone(p)
  const played=[]
  const {click,change,field}=mount({project:p,from:'morning',play:params=>{
    if(played.length===3)throw Error('暂停演示')
    played.push(params)
  }})
  click('play-b')
  const b=played[0]
  assert.equal(b.from,'current')
  assert.equal(b.target,'cinema')
  assert.equal(b.roomId,'living')
  assert.match(b.label,/^B/)
  assert.match(b.alternate.label,/^A/)
  assert.equal(read(b.project,curtain),undefined)
  assert.equal(read(b.alternate.project,curtain).value,100)
  assert.equal(read(b.project,light).value,read(b.alternate.project,light).value)
  assert.equal(fullRun(b.project).changed+1,fullRun(b.alternate.project).changed)
  b.alternate.project.floors[0].height=10
  b.project.rooms.length=0
  click('play-a')
  assert.equal(played[1].project.floors[0].height,p.floors[0].height)
  assert.equal(played[1].alternate.project.rooms.length,p.rooms.length)
  change('target','only')
  click('play-a')
  assert.equal(played[2].alternate,undefined)
  click('play-a')
  assert.match(field('error').textContent,/暂停演示/)
  assert.deepEqual(p,original)
})

test('拒绝空标题、重复点击只写一次、存储权限失败保留草稿，可重试；保存使用最新家庭档案和原始设备值',async()=>{
  const p=makeDemo()
  const saved=[]
  let fail
  const {click,field,input,state}=mount({project:p,from:'away',saveCopy:async(copy,title)=>{
    saved.push({copy,title})
    if(saved.length===1)await new Promise((resolve,reject)=>{fail=reject})
  }})
  input('  ')
  await click('save')
  assert.equal(saved.length,0)
  assert.equal(field('title')['aria-invalid'],'true')
  input('  观影 & 简版  ')
  const pending=click('save')
  await click('save')
  assert.equal(saved.length,1)
  assert.equal(field('save')['aria-busy'],'true')
  fail(Error('无写入权限'))
  await pending
  assert.equal(field('save').disabled,false)
  assert.match(field('error').textContent,/无写入权限/)
  assert.equal(state.title.trim(),'观影 & 简版')
  p.household=[{name:'家人'}]
  await click('save')
  const {copy,title}=saved[1]
  assert.equal(title,'观影 & 简版')
  assert.deepEqual(copy.household,p.household)
  assert.equal(read(copy,light).value,read(p,light).value)
  assert.equal(read(copy,curtain),undefined)
  assert.ok(read(p,curtain))
})

test('待核价与非法优惠不给出节省结论，空设备与异常档案给出提示',()=>{
  const p=makeDemo()
  p.pricing={items:{curtain:{price:''}}}
  const {root}=mount({project:p})
  assert.match(root.innerHTML,/总差额待核价/)
  assert.doesNotMatch(root.innerHTML,/B 比 A 少/)
  p.pricing={discount:'999999'}
  assert.match(mount({project:p}).root.innerHTML,/整单优惠不能高于/)
  p.devices=[]
  assert.match(mount({project:p}).root.innerHTML,/还没有设备/)
  p.floors=[]
  assert.match(mount({project:p}).root.innerHTML,/补齐楼层/)
})
