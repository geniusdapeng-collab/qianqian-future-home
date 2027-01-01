import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Box3,BoxGeometry,Group,Matrix4,Mesh,Triangle,Vector3} from 'three'
import {makeDemo,makeVilla} from '../src/model.js'
import {finishFor} from '../src/decor.js'
import {furnish} from '../src/furnish.js'
import {planWalk} from '../src/device-route.js'

function view(r,p){
  const g=new Group()
  g.position.set(r.x,18,r.z)
  if(p)furnish(g,r,finishFor(p,r))
  return {g,r}
}
const distance=path=>path.reduce((d,v,i)=>i?d+Math.hypot(v.x-path[i-1].x,v.z-path[i-1].z):0,0)

// Independent of the routing grid. Rotate each real, indexed furniture face
// into each nearby segment's frame and intersect a 36 cm wide swept box.
function checkFurniture(views,path){
  const sections=path.slice(1).map((b,i)=>{
    const a=path[i],dx=b.x-a.x,dz=b.z-a.z
    const region=new Box3(new Vector3(Math.min(a.x,b.x)-.18,.04,Math.min(a.z,b.z)-.18),
      new Vector3(Math.max(a.x,b.x)+.18,1.75,Math.max(a.z,b.z)+.18))
    const rotation=new Matrix4().makeRotationY(Math.atan2(dz,dx))
    const matrix=rotation.multiply(new Matrix4().makeTranslation(-a.x,0,-a.z))
    const sweep=new Box3(new Vector3(0,.04,-.18),new Vector3(Math.hypot(dx,dz),1.75,.18))
    return {region,matrix,sweep}
  })
  const world=new Triangle(),local=new Triangle(),bounds=new Box3()
  const vertices=[world.a,world.b,world.c]
  for(const {r,g} of views){
    g.updateMatrixWorld(true)
    const mesh=g.getObjectByName('furniture')
    const placement=new Matrix4().makeTranslation(0,-g.position.y,0).multiply(mesh.matrixWorld)
    const {index,attributes}=mesh.geometry
    const room=mesh.geometry.boundingBox.clone().applyMatrix4(placement)
    const nearby=sections.filter(s=>s.region.intersectsBox(room))
    if(!nearby.length)continue
    for(let i=0;i<index.count;i+=3){
      for(let j=0;j<3;j++)vertices[j].fromBufferAttribute(attributes.position,index.getX(i+j)).applyMatrix4(placement)
      bounds.setFromPoints(vertices)
      for(const {region,matrix,sweep} of nearby){
        if(!region.intersectsBox(bounds))continue
        local.a.copy(world.a).applyMatrix4(matrix)
        local.b.copy(world.b).applyMatrix4(matrix)
        local.c.copy(world.c).applyMatrix4(matrix)
        assert.ok(!sweep.intersectsTriangle(local),r.name+' · 路线与家具相交，面序号 '+i/3)
      }
    }
  }
}

test('云栖雅苑从玄关到客厅再到餐厅，整栋抬升不影响路线',()=>{
  const p=makeDemo()
  const views=p.rooms.map(r=>view(r,p))
  const route=planWalk(views,'entry',['living','dining'])
  assert.deepEqual(route.reached,['entry','living','dining'])
  assert.deepEqual(route.missed,[])
  assert.ok(distance(route.path)>4)
  checkFurniture(views,route.path)
  for(const {g} of views){
    assert.equal(g.position.y,18)
    g.position.y=0
  }
  assert.deepEqual(planWalk(views,'entry',['living','dining']),route)
})

test('松庭别墅逐层可试走，跳过受阻停点',()=>{
  const p=makeVilla()
  for(const floor of p.floors){
    const views=p.rooms.filter(r=>r.floor===floor.id).map(r=>view(r,p))
    const start=views.find(v=>v.r.type==='entry')||views[0]
    const ids=views.map(v=>v.r.id)
    const route=planWalk(views,start.r.id,ids)
    assert.ok(distance(route.path)>2)
    assert.ok(route.reached.length>=2)
    assert.deepEqual([...route.reached,...route.missed].sort(),ids.sort())
    checkFurniture(views,route.path)
  }
})

const room=(id,x=0,type='entry')=>view({id,x,z:0,w:4,d:4,type,floor:'ground'})
function block({g},w,h,d,x=0,z=0){
  const solid=new Mesh(new BoxGeometry(w,h,d))
  solid.position.set(x,h/2,z)
  solid.name='furniture'
  g.add(solid)
  return solid
}

test('不连通和其他楼层的目标不可达，单间在本房内试走',()=>{
  const other=room('b',4)
  other.r.floor='upper'
  const result=planWalk([room('a'),other,room('c',12)],'a',['b','c','missing'])
  assert.deepEqual(result.missed,['b','c','missing'])
  assert.deepEqual(result.reached,['a'])
  assert.ok(distance(result.path)>2)
  assert.ok(result.path.every(v=>Math.abs(v.x)<1.7&&Math.abs(v.z)<1.7))
})

test('空层、缺少起点和完全封堵都不虚构路线',()=>{
  const expected={path:[],reached:[],missed:['b']}
  assert.deepEqual(planWalk([],'a',['b']),expected)
  assert.deepEqual(planWalk([room('b')],'a',['b']),expected)
  const a=room('a')
  block(a,4,2.1,4)
  assert.deepEqual(planWalk([a,room('b',4)],'a',['b']),expected)
})

function sample(path,check){
  assert.ok(path.length>1)
  for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i]
    const n=Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)/.01)
    assert.ok(n>0)
    for(let j=0;j<=n;j++)check(a.x+(b.x-a.x)*j/n,a.z+(b.z-a.z)*j/n)
  }
}

test('镜像、旋转及缩放后的非索引柜体，平滑弯道保持人物净距',()=>{
  const middle=room('middle')
  const blockMesh=block(middle,1.5,1.1,.6)
  blockMesh.geometry=blockMesh.geometry.toNonIndexed()
  const parent=new Group()
  parent.scale.set(.5,1,-2)
  parent.position.z=.4
  blockMesh.rotation.y=Math.PI/2
  parent.add(blockMesh)
  middle.g.add(parent)
  const views=[room('a',-4),middle,room('b',4)]
  const route=planWalk(views,'a',['b'])
  assert.deepEqual(route.reached,['a','b'])
  let through=false
  sample(route.path,(x,z)=>{
    const dx=Math.max(Math.abs(x)-.15,0),dz=Math.max(Math.abs(z-.4)-1.5,0)
    assert.ok(Math.hypot(dx,dz)>=.18,'绕行时碰到柜体')
    if(Math.abs(x)<.01){assert.ok(z< -1.28);through=true}
  })
  assert.ok(through)
  parent.position.z=0
  parent.scale.z=-3
  assert.deepEqual(planWalk(views,'a',['b']).missed,['b'])
})

test('只穿过实际偏置门洞，窗、短共墙及中间有空隙的墙都不通',()=>{
  const a=room('a'),b=room('b',4,'study')
  const route=planWalk([a,b],'a',['b'])
  assert.deepEqual(route.reached,['a','b'])
  sample(route.path,(x,z)=>{
    if(Math.abs(x-2)<.08)assert.ok(Math.abs(z-1)<=.97/2-.032-.18)
  })
  b.r.z=3.2
  assert.deepEqual(planWalk([a,b],'a',['b']).missed,['b'])
  b.r.x=4.2
  b.r.z=0
  assert.deepEqual(planWalk([a,b],'a',['b']).missed,['b'])
})

test('十二间大户型保留目标顺序，忽略重复目标、起点、低地毯与失效编号',()=>{
  const views=Array.from({length:12},(_,i)=>room('r'+i,8*(i%4)-12))
  for(const [i,{r}] of views.entries()){
    r.w=8
    r.d=5
    r.z=5*Math.floor(i/4)-5
  }
  block(views[6],8,.02,5)
  const order=['r6','r11','r1','r3','r10','r9','r2','r8','r7','r4','r5']
  const result=planWalk(views,'r0',['r0',...order,'r6','x'])
  assert.deepEqual(result.reached,['r0',...order])
  assert.deepEqual(result.missed,['x'])
  assert.ok(distance(result.path)>100)
  assert.equal(result.path.length,12)
})
