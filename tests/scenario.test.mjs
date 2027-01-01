import test from 'node:test'
import assert from 'node:assert/strict'
import {apply,catalog,deviceStatus,guestCopy,makeDemo,makeVilla,scenes} from '../src/model.js'
import {story} from '../src/story.js'
import {totals,pointNumbers,pointCode} from '../src/pricing.js'
import {scenario,daylightForHour} from '../src/scenario.js'

const quote={totals,pointNumbers,pointCode}
const blank={cents:0,pending:0,examples:0}
const values=p=>p.devices.map(d=>d.value)
const rows=plan=>plan.steps.flatMap(s=>s.items)

for(const p of [makeDemo(),makeVilla()]){
  test(p.title+' 的起点与目标逐对比对模型、讲解顺序、逐间进度和报价',()=>{
    const original=structuredClone(p)
    const numbers=pointNumbers(p.devices)
    const choices=scenes(p)
    for(const source of [null,...choices])for(const goal of choices){
      const plan=scenario(p,{from:source?.id,target:goal.id,quote})
      const state=structuredClone(p)
      if(source)apply(state,source)
      assert.equal(plan.name,goal.name)
      assert.equal(plan.fromName,source?.name??'当前状态')
      const order=story(p,goal).filter(b=>b.actions.length).flatMap(b=>b.roomIds)
      assert.deepEqual(plan.steps.map(s=>s.roomId),[...new Set(order)])
      const items=rows(plan)
      assert.equal(plan.total,goal.actions.length)
      assert.equal(items.length,plan.total)
      assert.deepEqual(new Set(items.map(i=>i.id)),new Set(goal.actions.map(a=>a.id)))
      const expected=structuredClone(state)
      apply(expected,goal)
      const changed=expected.devices.filter((d,i)=>d.value!==state.devices[i].value)
      assert.equal(plan.changed,changed.length)
      const bill=totals({...p,devices:changed},catalog)
      assert.deepEqual(plan.price,{cents:bill.hardware,pending:bill.pending,examples:bill.examples})
      assert.equal(plan.steps.reduce((n,s)=>n+s.price.cents,0),plan.price.cents)
      for(const [index,step] of plan.steps.entries()){
        assert.equal(step.changed,step.items.filter(i=>i.changed).length)
        assert.deepEqual(p.devices.map(plan.at(index,0).value),values(state))
        for(const item of step.items){
          const d=state.devices.find(d=>d.id===item.id)
          assert.equal(d.roomId,step.roomId)
          assert.equal(item.point,pointCode(numbers.get(d.id)))
          assert.equal(item.name,catalog[d.kind].name)
          assert.equal(item.before,d.value)
          assert.equal(item.fromText,deviceStatus(d))
          d.value=expected.devices.find(v=>v.id===item.id).value
          assert.equal(item.after,d.value)
          assert.equal(item.toText,deviceStatus(d))
          assert.equal(item.changed,item.before!==item.after)
        }
        assert.deepEqual(p.devices.map(plan.at(index,1).value),values(state))
      }
      assert.deepEqual(values(state),values(expected))
    }
    assert.deepEqual(p,original)
  })
}

test('观影单间先拉帘调暗再开电视，拖动、跳转及重播不依赖上一帧',()=>{
  const p=makeVilla()
  const plan=scenario(p,{target:'cinema',from:'morning',quote})
  const i=plan.steps.findIndex(s=>s.roomId==='f3r0')
  const sample=t=>['curtain','light','tv','speaker'].map(kind=>plan.at(i,t).value({id:'df3r0_'+kind}))
  assert.deepEqual(sample(1),[0,6,1,52])
  assert.deepEqual(sample(.5),[0,6,0,22])
  assert.deepEqual(sample(.25),[50,18,0,22])
  assert.deepEqual(sample(-1),[100,30,0,22])
  assert.deepEqual(sample(2),sample(1))
  assert.deepEqual(sample(.75),[0,6,1,37])
  const replay=sample(.25)
  for(let j=plan.steps.length-1;j>=0;j--){
    for(const t of [0,.3,.6,1]){
      const frame=plan.at(j,t)
      assert.equal(frame.daylight,.095)
      for(const d of p.devices){
        const v=frame.value(d)
        if(catalog[d.kind].mode==='switch')assert.ok(v===0||v===1)
        if(d.kind==='ac')assert.ok(v===0||v===24)
      }
    }
  }
  assert.deepEqual(sample(.25),replay)
  assert.deepEqual([8,12,17,18,21,23,10].map(daylightForHour),[1,.95,.89,.59,.095,.028,.75])
})

test('自定义起点与目标分别覆盖勾选项，未选设备沿用起点，旧动作和越界参数提示后跳过',()=>{
  const p=makeDemo()
  const [light,spot]=p.devices
  p.custom=[
    {id:'a',name:'阅读',hour:8,actions:[{id:light.id,value:10},{id:spot.id,value:5}]},
    {id:'b',name:'<关灯> & “A”',hour:23,actions:[
      {id:light.id,value:99},{id:'deleted',value:1},{id:light.id,value:0},
      {id:spot.id,value:101},{id:'dliving_ac',value:13},{id:'dliving_tv',value:2}
    ]}
  ]
  const plan=scenario(p,{from:'a',target:'b',quote})
  assert.equal(plan.name,p.custom[1].name)
  assert.equal(plan.total,1)
  assert.equal(plan.changed,1)
  assert.equal(plan.steps.length,1)
  assert.equal(plan.at(0,.5).value(light),5)
  assert.equal(plan.at(0,1).value(light),0)
  assert.equal(plan.at(0,1).value(spot),5)
  for(const text of ['失效','重复','范围'])assert.ok(plan.issues.some(s=>s.includes(text)))
  p.custom[0].actions[0].value=70
  p.devices[0].value=12
  assert.equal(plan.at(0,0).value(light),10)
})

test('跨层同名空间只算变动设备，单价按分，示例及缺价按种类，点号保持全屋编号',()=>{
  const p=makeVilla()
  const rooms=p.rooms.filter(r=>r.type==='living')
  rooms.forEach(r=>r.name='会客厅')
  const lamps=p.devices.filter(d=>d.kind==='light'&&rooms.slice(0,2).some(r=>r.id===d.roomId))
  const first=rooms[0].id
  const id=kind=>p.devices.find(d=>d.roomId===first&&d.kind===kind).id
  lamps[1].pointNo=407
  p.pricing={parts:'500',service:'600',discount:'999999',items:{
    light:{price:'12.34'},speaker:{price:''},strip:{price:'0'}
  }}
  p.custom=[{name:'联动',id:'x',hour:21,actions:[
    {id:lamps[0].id,value:10},...lamps.map(d=>({id:d.id,value:0})),
    {id:id('speaker'),value:50},{id:id('strip'),value:20},{id:id('curtain'),value:10},{id:id('ac'),value:24}
  ]}]
  const plan=scenario(p,{target:'x',quote})
  assert.equal(plan.changed,5)
  assert.equal(plan.total,6)
  assert.deepEqual(plan.price,{cents:129000+2468,pending:1,examples:1})
  assert.deepEqual(plan.steps.map(s=>s.price),[{cents:130234,pending:1,examples:1},{cents:1234,pending:0,examples:0}])
  assert.equal(plan.steps[1].items[0].point,'P407')
  assert.match(plan.issues.join(''),/跨层.*三层/)
  p.pricing.items.light.price='-1'
  const invalid=scenario(p,{target:'x',quote})
  assert.deepEqual(invalid.price,{cents:129000,pending:2,examples:1})
  assert.match(invalid.issues.join(''),/单价/)
})

test('客户版即使收到报价工具和工作台档案也不取点号或报价，离线副本演示结果一致',()=>{
  const p=makeVilla()
  const copy=guestCopy(p)
  function forbidden(){throw Error('客户版不应读取门店字段')}
  Object.defineProperty(p,'pricing',{get:forbidden,enumerable:true})
  for(const d of p.devices)Object.defineProperty(d,'pointNo',{get:forbidden,enumerable:true})
  Object.defineProperty(p.custom[0],'price',{get:forbidden,enumerable:true})
  Object.defineProperty(p.custom[0].actions[0],'price',{get:forbidden,enumerable:true})
  for(const {id:target} of scenes(copy)){
    const plan=scenario(p,{target,guest:true,quote:new Proxy({},{get:forbidden})})
    const offline=scenario(copy,{target,guest:true})
    assert.equal(JSON.stringify(plan),JSON.stringify(offline))
    assert.ok(!('price' in plan))
    for(const step of plan.steps){
      assert.ok(!('price' in step))
      for(const item of step.items)assert.ok(!('point' in item))
    }
    assert.doesNotMatch(JSON.stringify(plan),/"(price|pricing|point|pointNo|cents|pending|examples|budget)"/)
    assert.deepEqual(p.devices.map(plan.at(1,.7).value),copy.devices.map(offline.at(1,.7).value))
  }
})

test('空场景或全失效无步骤，重复设备不重计，已是目标状态仍可查看设定',()=>{
  const p=makeDemo()
  p.custom=[{id:'gone',name:'旧场景',hour:21,actions:[{id:'gone',value:1}]},{id:'empty',name:'空场景',actions:[]}]
  for(const target of ['missing','gone','empty']){
    const plan=scenario(p,{target,quote})
    assert.deepEqual(plan.steps,[])
    assert.deepEqual(plan.price,blank)
    assert.ok(plan.issues.length)
    assert.deepEqual(p.devices.map(plan.at(NaN,Infinity).value),values(p))
  }
  p.devices.push({...p.devices[0]},{id:'x',roomId:'no-room',kind:'light',value:0},{id:'y',roomId:'living',kind:'__proto__',value:1})
  const plan=scenario(p,{target:'home',from:'removed',quote})
  assert.equal(plan.total,39)
  assert.equal(plan.changed,0)
  assert.deepEqual(plan.price,blank)
  for(const text of ['已是目标','起始','重复','失效'])assert.ok(plan.issues.some(s=>s.includes(text)))
  p.devices[0].roomId='removed'
  const valid=scenario(p,{target:'away',quote})
  assert.equal(rows(valid).find(i=>i.id===p.devices[1].id).point,'P02')
  p.devices=[]
  assert.deepEqual(scenario(p,{target:'morning',quote}).steps,[])
})

test('六层两百台、单间二十四台且首层为空时可跳过空层，最大金额不丢分',()=>{
  const p=makeVilla()
  p.floors=Array.from({length:6},(_,i)=>({id:'f'+i,name:'楼层'+i}))
  p.rooms=Array.from({length:9},(_,i)=>({id:'r'+i,name:'客厅',type:'living',floor:'f'+(1+i%5)}))
  p.devices=Array.from({length:200},(_,i)=>({id:'d'+i,kind:'light',value:75,roomId:'r'+Math.floor(i/24)}))
  p.pricing={items:{light:{price:'99999999.99'}}}
  const plan=scenario(p,{target:'away',quote})
  assert.equal(plan.steps.length,9)
  assert.equal(plan.steps[0].items.length,24)
  assert.equal(plan.changed,200)
  assert.deepEqual(plan.price,{cents:1999999999800,pending:0,examples:0})
  assert.match(plan.issues.join(''),/楼层0/)
  assert.ok(p.devices.every(d=>plan.at(999,1).value(d)===0))
})
