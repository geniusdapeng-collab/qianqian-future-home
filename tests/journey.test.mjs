import {test} from 'node:test'
import assert from 'node:assert/strict'
import {makeDemo,makeVilla,guestCopy,scenes} from '../src/model.js'
import {chapters,region,itinerary,track,lighting,shot} from '../src/journey.js'
import {walker} from '../src/walker.js'

test('放映从玄关开始，重点房间去重，不带入其他楼层',()=>{
  const p=makeDemo()
  const {start,stops,focus,meal,quiet}=itinerary(p.rooms,'bedroom')
  assert.equal(start.id,'entry')
  assert.deepEqual(stops.map(r=>r.id),['living','dining','bedroom'])
  assert.equal(quiet,focus)
  assert.equal(meal.id,'dining')
  assert.deepEqual(itinerary(p.rooms,'living').stops.map(r=>r.id),['living','dining'])
  const villa=guestCopy(makeVilla())
  const upper=itinerary(villa.rooms.filter(r=>r.floor==='f3'),'f1r1')
  assert.equal(upper.focus.name,'影音室')
  assert.equal(upper.start,upper.focus)
  assert.deepEqual(upper.stops.map(r=>r.name),['茶室'])
  assert.deepEqual(p.rooms.map(r=>region(r).name),['会客','会客','家务','休息','休息','休息','家务','通行'])
})

test('空层报错，单间与特殊名称不产生虚构停点',()=>{
  assert.throws(()=>itinerary([]),/尚无空间/)
  const room={type:'bedroom',name:'<主卧> & “A”',id:'x'}
  const plan=itinerary([room])
  for(const k of ['start','meal','quiet','focus'])assert.equal(plan[k],room)
  assert.deepEqual(plan.stops,[])
  assert.equal(track([]).at(1),null)
  assert.equal(track([{x:1,z:1},{x:1,z:1}]).at(0),null)
})

test('人物按米数匀速经过长短不等的路段，转弯前视线先行，终点不越界',()=>{
  const path=[{x:0,z:0},{x:1,z:0},{x:1,z:3}]
  const route=track(path)
  assert.equal(route.length,4)
  assert.deepEqual(route.at(-1),path[0])
  assert.deepEqual(route.at(2),{x:1,z:1})
  assert.deepEqual(route.at(10),path.at(-1))
  const figure=walker(path)
  try{
    const start=figure.update(0)
    assert.deepEqual(start.pos,path[0])
    assert.ok(start.ahead.z>0)
    assert.equal(start.heading,Math.PI/2)
    const end=figure.update(1)
    assert.deepEqual(end.pos,path.at(-1))
    assert.deepEqual(end.ahead,end.pos)
    assert.equal(end.remaining,0)
  }finally{figure.dispose()}
})

test('放映的昼夜光线与灯具按现有设备模拟，非灯控设备和原始数据不改动',()=>{
  for(const p of [makeDemo(),guestCopy(makeVilla())]){
    const before=structuredClone(p)
    const at=lighting(p),meal=scenes(p).find(s=>s.id==='dinner')
    assert.equal(at(-1).daylight,1)
    assert.equal(at(2).daylight,.033)
    for(const d of p.devices){
      const values=[0,1/3,2/3,1].map(t=>at(t).value(d))
      if(d.kind==='curtain')assert.deepEqual(values,[100,94,78,12])
      else if(['light','spot','strip','night','pendant'].includes(d.kind)){
        assert.equal(values[0],0)
        assert.equal(values[2],meal.actions.find(a=>a.id===d.id).value)
        assert.equal(values[3],d.kind==='night'?23:d.kind==='strip'?12:0)
      }else assert.ok(values.every(v=>v===d.value))
    }
    assert.deepEqual(p,before)
  }
})

test('八章可重复拖动，显影、拆装和日夜镜头可以到达两端',()=>{
  assert.equal(new Set(chapters.map(([k])=>k)).size,8)
  for(const [id] of chapters)for(let i=0;i<=100;i++){
    const frame=shot(id,i/100)
    assert.ok(Object.values(frame).every(v=>v>=0&&v<=1))
    assert.deepEqual(shot(id,i/100),frame)
  }
  assert.equal(shot('city',1).near,shot('night',0).near)
  assert.equal(shot('night',1).near,0)
  assert.equal(shot('plan',.5).white,1)
  assert.equal(shot('walk',.5).white,1)
  assert.equal(shot('reveal',0).white,1)
  assert.ok(Math.abs(shot('reveal',.5).white-.5)<1e-8)
  assert.equal(shot('reveal',1).white,0)
  assert.deepEqual([0,.5,1].map(t=>shot('detail',t).spread),[0,1,0])
  assert.equal(shot('light',0).light,0)
  assert.equal(shot('quiet',1).light,1)
})
