import test from 'node:test'
import assert from 'node:assert/strict'
import { template, checkLayout, floorArea, resizePlan, readBrief, colors, recognize, assignTypes, levelsOf, combineLevels } from '../src/recognition.js'
import { makeVilla, configure, guestCopy } from '../src/model.js'

function fixture(blank=false) {
  const width=500,height=420
  const data=new Uint8ClampedArray(4*width*height).fill(255)
  function strip(x0,y0,w,h,c=108) {
    for(let y=y0;y<y0+h;y++) for(let x=x0;x<x0+w;x++)
      data.fill(c,4*(x+y*width),4*(x+y*width)+3)
  }
  if(!blank) {
    strip(45,50,405,8)
    strip(45,330,405,8)
    for(const i of [45,280,442]) strip(i,50,8,288)
    strip(280,104,8,42,255)
    strip(280,200,170,8)
    strip(96,82,21,3)
  }
  return {width,height,data}
}

test('每个整数面积及居室数组合都不重叠，面积误差小于 0.01 ㎡',()=>{
  for(let area=30;area<=500;area++) for(let beds=1;beds<=4;beds++) {
    const rooms=template(area,beds,'父母与女儿，居家办公')
    assert.equal(checkLayout(rooms),'')
    assert.ok(Math.abs(floorArea(rooms)-area)<.01)
    assert.equal(rooms.filter(r=>['study','bedroom','kids'].includes(r.type)).length,beds)
  }
  assert.throws(()=>template(29,1))
  assert.throws(()=>template(501,1))
  assert.throws(()=>template(100,5))
})

test('识别含短门洞和标注的三室图，缩放保留图纸配准和房间编号',()=>{
  const {rooms,count,image}=recognize(fixture(),105,2,'有孩子')
  assert.equal(count,3)
  assert.equal(checkLayout(rooms),'')
  assert.deepEqual(rooms.map(r=>r.type),['living','bedroom','kids'])
  const scaled=resizePlan(rooms,image,177)
  assert.ok(Math.abs(floorArea(scaled.rooms)-177)<.01)
  assert.ok(Math.abs(rooms[0].x/image.w-scaled.rooms[0].x/scaled.planBase.w)<.00001)
  assert.deepEqual(rooms.map(r=>r.id),scaled.rooms.map(r=>r.id))
  assert.equal(assignTypes(rooms,2,'居家办公')[2].type,'study')
  assert.deepEqual(recognize(fixture(true),120).rooms,[])
  assert.throws(()=>recognize({width:1,height:1,data:[]},120))
  assert.throws(()=>resizePlan([],image,120))
})

test('保留名称中的特殊字符，拒绝重叠、重复编号、越界及不可用输入',()=>{
  const r={id:'r',name:'家<甲>&乙',type:'living',x:0,z:0,w:2,d:2}
  assert.equal(checkLayout([r]),'')
  assert.match(checkLayout([r,{...r,id:'q'}]),/重叠/)
  for(const bad of [{w:.5},{d:33},{x:NaN},{id:'constructor'},{name:' '},{type:'__proto__'}])
    assert.ok(checkLayout([{...r,...bad}]))
  assert.ok(checkLayout([r,r]))
  assert.ok(checkLayout([]))
  assert.ok(checkLayout(Array(13).fill(r)))
})

test('识别报告中的预算、面积、居室数、否定列表和修正信息',()=>{
  const text='面积 123.2㎡。三室。预算 3.6 万元。家有女儿，居家办公。不需要安装窗帘、空调。不希望配置摄像头。'
  const result=readBrief(text)
  assert.equal(result.area,123.2)
  assert.equal(result.bedrooms,3)
  assert.equal(result.budget,36000)
  assert.equal(readBrief('预算 39,800 元').budget,39800)
  for(const label of ['空调','摄像','窗帘']) assert.ok(result.labels.find(l=>l.label===label)?.excluded)
  assert.equal(readBrief('不要窗帘，改成需要窗帘').labels[0].excluded,false)
  assert.equal(readBrief('窗帘不要').labels[0].excluded,true)
  assert.deepEqual(template(120,3,text).slice(-2).map(r=>r.type),['kids','study'])
  assert.ok(!template(120,4,'无孩子，不在家办公').some(r=>['kids','study'].includes(r.type)))
})

test('图片配色可复现，区分暖色木材和绿色点缀，拒绝透明输入',()=>{
  const sample=[187,133,85,255,88,111,78,255,225,213,190,255,185,170,145,255]
  const palette=colors(sample)
  assert.deepEqual(colors([...sample,7,8,9,0]),palette)
  for(const key of ['wood','accent','fabric','rug']) assert.match(palette[key],/^#[0-9a-f]{6}$/)
  assert.ok(parseInt(palette.accent.slice(1,3),16)<parseInt(palette.accent.slice(3,5),16))
  assert.throws(()=>colors([1,2,3,0]))
})

test('单层兼容及六层上限，层高、面积、命名、跨层编号和空层约束',()=>{
  const first=levelsOf({rooms:template(80,2),area:80,bedrooms:2,planSource:'template'})[0]
  assert.equal(first.id,'f1')
  assert.ok(combineLevels([first]).rooms.every(r=>r.floor==='f1'))
  const levels=Array.from({length:6},(_,i)=>({...first,id:'f'+i,name:i+'层',height:i%2?2.4:6,
    rooms:first.rooms.map(r=>({...r,id:r.id+'x'+i}))}))
  const combined=combineLevels(levels)
  assert.equal(combined.area,480)
  assert.equal(combined.floors.length,6)
  assert.equal(combined.rooms.length,6*first.rooms.length)
  assert.equal(levelsOf(combined)[4].rooms.length,first.rooms.length)
  assert.throws(()=>combineLevels([...levels,first]))
  assert.throws(()=>combineLevels([]))
  for(const bad of [{name:' '},{name:'0层'},{height:1},{height:6.1},{height:NaN},{area:0},{rooms:[]},{rooms:levels[0].rooms}])
    assert.throws(()=>combineLevels([levels[0],{...levels[1],...bad}]))
})

test('三层别墅调整层高只更新目标楼层顶装设备，客户包不含底图或档案',()=>{
  const p=makeVilla(), levels=levelsOf(p)
  assert.equal(levels.length,3)
  levels[1].height=3.8
  levels[1].planBase={src:'private-plan'}
  const updated=configure({...p,...combineLevels(levels)},p)
  assert.equal(updated.area,286)
  const roomIds=new Set(levels[1].rooms.map(r=>r.id))
  const changed=updated.devices.filter(d=>d.height!==p.devices.find(old=>old.id===d.id).height)
  assert.ok(changed.length>0 && changed.every(d=>roomIds.has(d.roomId)&&d.height===3.8))
  const guest=guestCopy(updated)
  assert.ok(!JSON.stringify(guest).includes('private-plan'))
  assert.ok(!Object.hasOwn(guest,'profile'))
  assert.equal(guest.floors[1].height,3.8)
})
