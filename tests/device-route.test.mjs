import {test} from 'node:test'
import assert from 'node:assert/strict'
import {BoxGeometry,Group,Mesh,PlaneGeometry} from 'three'
import {makeDemo,makeVilla} from '../src/model.js'
import {finishFor} from '../src/decor.js'
import {furnish} from '../src/furnish.js'
import {planWalk} from '../src/device-route.js'

function room(id,x=0,z=0){
  const g=new Group()
  g.position.set(x,9,z)
  return {r:{id,type:'entry',floor:'one',x,z,w:4,d:4},g}
}
function cabinet(v,x,z,w,d,height=2.1,yaw=0){
  const mesh=new Mesh(new BoxGeometry(w,height,d))
  mesh.name='furniture'
  mesh.position.set(x,height/2,z)
  mesh.rotation.y=yaw
  v.g.add(mesh)
  return mesh
}
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)

test('按世界坐标靠近各台设备，首站单间步行终点衔接跨房起点',()=>{
  const views=[room('hall',21,-8),room('sitting',25,-8),room('dining',29,-8)]
  const targets=new Map([
    ['hall',{x:19.1,z:-6.6}],['sitting',{x:25.5,z:-9.9}],['dining',{x:30.9,z:-6.5}]
  ])
  const single=planWalk(views,'hall',[],targets)
  const order=Object.freeze(['hall','sitting','dining','sitting'])
  const tour=planWalk(views,'hall',order,targets)
  assert.deepEqual(tour.reached,['hall','sitting','dining'])
  assert.deepEqual(tour.path[0],single.path.at(-1))
  assert.equal(tour.path.length,3)
  assert.ok(single.path.length>=2)
  for(const [i,id] of tour.reached.entries()){
    assert.ok(distance(tour.path[i],targets.get(id))<.45)
  }
  assert.deepEqual(planWalk(views,'hall',order,targets),tour)
  const moved=new Map(targets)
  moved.set('sitting',{x:25.5,z:-6.1})
  const updated=planWalk(views,'hall',order,moved)
  assert.ok(distance(updated.path[1],tour.path[1])>2.8)
})

test('设备落在斜放的落地柜中心，选最近安全停点，整段与柜角保持净距',()=>{
  const a=room('a',-4),b=room('b'),yaw=.63
  cabinet(b,0,0,1.8,.96,2.1,yaw)
  const goal={x:0,z:0}
  const {path,reached}=planWalk([a,b],'a',['b'],new Map([['b',goal]]))
  assert.deepEqual(reached,['a','b'])
  assert.ok(distance(path.at(-1),goal)<.8)
  for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i],n=Math.ceil(distance(a,b)/.005)
    for(let j=0;j<=n;j++){
      const x=a.x+(b.x-a.x)*j/n,z=a.z+(b.z-a.z)*j/n
      const u=x*Math.cos(yaw)-z*Math.sin(yaw),v=x*Math.sin(yaw)+z*Math.cos(yaw)
      assert.ok(Math.hypot(Math.max(0,Math.abs(u)-.9),Math.max(0,Math.abs(v)-.48))>=.18)
    }
  }
})

test('单间选有设备的一侧，跨房会优先选择能到达后续房间的一侧',()=>{
  const a=room('a'),b=room('b',4),views=[a,b]
  cabinet(a,-.5,0,.1,4)
  const targets=new Map([['a',{x:-1.25,z:0}],['b',{x:5,z:0}]])
  const single=planWalk(views,'a',[],targets)
  assert.ok(single.path.length>1)
  assert.ok(single.path.every(p=>p.x<-.73))
  assert.ok(distance(single.path.at(-1),targets.get('a'))<.45)
  const tour=planWalk(views,'a',['b'],targets)
  assert.deepEqual(tour.reached,['a','b'])
  assert.ok(tour.path.every(p=>p.x>-.27))
  assert.ok(distance(tour.path.at(-1),targets.get('b'))<.45)
})

test('过道从吊柜下穿过，柜体放低后绕行，无法整个人进入的门槛不算抵达',()=>{
  const a=room('a'),b=room('b',4),c=room('c',0,4),d=room('d',4,4)
  const shelf=cabinet(b,-1.67,0,.1,4,.1)
  const views=[a,b,c,d]
  shelf.position.y=1.86
  assert.equal(planWalk(views,'a',['b']).path.length,2)
  shelf.position.y=1
  const diverted=planWalk(views,'a',['b'])
  assert.deepEqual(diverted.reached,['a','b'])
  assert.ok(diverted.path.some(p=>p.z>2.18))
  const blocked=planWalk([a,b],'a',['b'])
  assert.deepEqual(blocked.missed,['b'])
  assert.deepEqual(blocked.reached,['a'])
  assert.ok(blocked.path.every(p=>p.x<2))
})

test('非法设备坐标回退到房内停点，忽略其他楼层和未知目标',()=>{
  const a=room('a'),b=room('b',4),c=room('c',-4)
  c.r.floor='two'
  cabinet(c,4,0,4,4)
  const views=[a,b,c],order=['b','c','ghost']
  const invalid=new Map([['b',{x:NaN,z:Infinity}],['ghost',{x:0,z:0}]])
  assert.deepEqual(planWalk(views,'a',order,invalid),planWalk(views,'a',order))
  assert.deepEqual(planWalk(views,'a',order,invalid).missed,['c','ghost'])
})

test('室内视角抬高灯光投影不占用通路，透明实体柜仍然挡路',()=>{
  const a=room('hall'),b=room('living',4)
  const media=new Group()
  media.name='furnishing'
  b.g.add(media)
  const pool=new Mesh(new PlaneGeometry(.8,4))
  pool.name='light-pool'
  pool.position.set(-1.5,.045,0)
  pool.rotation.x=-Math.PI/2
  media.add(pool)
  const route=()=>planWalk([a,b],'hall',['living'])
  media.scale.y=.65
  const expected=route()
  assert.deepEqual(expected.reached,['hall','living'])
  media.scale.y=1
  assert.deepEqual(route(),expected)
  const glass=cabinet(b,-1.67,0,.1,4)
  glass.material.transparent=true
  glass.material.opacity=.25
  assert.deepEqual(route().missed,['living'])
})

test('两个样板户型逐间走到真实设备附近，起终点不越界',()=>{
  for(const p of [makeDemo(),makeVilla()])for(const floor of p.floors){
    const views=p.rooms.filter(r=>r.floor===floor.id).map(r=>{
      const g=new Group()
      g.position.set(r.x,15,r.z)
      furnish(g,r,finishFor(p,r))
      return {r,g}
    })
    for(const {r} of views){
      const devices=p.devices.filter(d=>d.roomId===r.id)
      const d=devices.find(d=>['lock','tv','ac','camera','panel'].includes(d.kind))||devices[0]
      const goal={x:r.x+(d.u-.5)*r.w,z:r.z+(d.v-.5)*r.d}
      const {path,reached}=planWalk(views,r.id,[],new Map([[r.id,goal]]))
      assert.deepEqual(reached,[r.id])
      assert.ok(path.length>=2,r.name)
      for(const point of path){
        assert.ok(Math.abs(point.x-r.x)<=r.w/2-.18&&Math.abs(point.z-r.z)<=r.d/2-.18,r.name)
      }
      assert.ok(distance(path.at(-1),goal)<1,r.name+' · '+d.kind)
    }
  }
})
