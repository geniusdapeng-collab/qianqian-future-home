import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {makeSkyline} from '../src/skyline.js'

const desktop={width:1152,height:670}
const mobile={width:375,height:812}
const villa=[{id:'甲/3',height:3.3},{id:'乙"<中>',height:3},{id:'丙',height:2.9}]
const view=(city,name)=>city.scene.getObjectByName(name)

test('城区示意只读取楼层，按实际顺序、层高校准光带和亮窗',()=>{
  const project=new Proxy({floors:villa},{
    get(obj,key){
      assert.equal(key,'floors','城区不能读取客户信息或定位信息')
      return obj[key]
    }
  })
  const city=makeSkyline(project)
  try{
    const panes=view(city,'windows')
    assert.equal(panes.count,villa.length)
    let base
    for(const [index,{id,height}] of villa.entries()){
      city.update({...desktop,floor:id,progress:1})
      const sill=view(city,'sill').position.y,lintel=view(city,'lintel').position.y
      if(!index)base=sill
      assert.ok(Math.abs(sill-base)<1e-6)
      assert.ok(sill<lintel&&lintel<base+height)
      for(let i=0;i<villa.length;i++){
        const color=new T.Color()
        panes.getColorAt(i,color)
        assert.equal(color.r>color.b,i===index)
      }
      base+=height
    }
    city.update({...desktop,floor:'removed'})
    const fallback=new T.Color()
    panes.getColorAt(0,fallback)
    assert.ok(fallback.r>fallback.b)
  }finally{city.dispose()}
})

test('单层至六层，手机及桌面全程容纳住宅，夜景回程复用原镜头',()=>{
  for(let count=1;count<=6;count++){
    const floors=count===3?villa:Array.from({length:count},(_,i)=>({id:i,height:3.5}))
    const city=makeSkyline({floors})
    try{
      assert.equal(view(city,'windows').count,floors.length)
      const {camera}=city
      const roof=floors.reduce((sum,f)=>sum+f.height,0)+3.2
      for(const frame of [desktop,mobile,{width:320,height:740},{width:1536,height:680}]){
        for(const {id:floor} of floors){
          const positions=[]
          let previous=Infinity
          for(let i=0;i<=20;i++){
            city.update({...frame,progress:i/20,floor})
            camera.updateMatrixWorld()
            positions.push(camera.position.clone())
            const distance=Math.hypot(camera.position.x,camera.position.z)
            assert.ok(distance<previous)
            previous=distance
            for(const x of [-8,8])for(const y of [0,roof])for(const z of [-5.5,5.5]){
              const point=new T.Vector3(x,y,z).project(camera)
              assert.ok(Math.max(Math.abs(point.x),Math.abs(point.y),Math.abs(point.z))<1)
            }
          }
          for(let i=20;i>=0;i--){
            city.update({...frame,progress:i/20,night:true,floor})
            assert.deepEqual(camera.position,positions[i])
          }
        }
      }
    }finally{city.dispose()}
  }
})

test('夜灯、天色、选层可逆切换，旋转和缩放不重建场景',()=>{
  const city=makeSkyline({floors:villa})
  try{
    city.update({...desktop,progress:.5})
    const before=city.camera.position.clone()
    const objects=city.scene.children.slice()
    const fog=city.scene.fog.color.clone()
    const river=view(city,'river')
    assert.equal(view(city,'lamps').visible,false)
    assert.ok(river.count>=1)
    city.update({...desktop,progress:.5,night:true,floor:villa[2].id,yaw:.5,pitch:.12,zoom:1.25})
    assert.notDeepEqual(city.camera.position,before)
    assert.equal(view(city,'lamps').visible,true)
    assert.equal(view(city,'halos').visible,true)
    assert.equal(river.material.uniforms.night.value,1)
    assert.notDeepEqual(city.scene.fog.color,fog)
    city.update({...desktop,progress:.5})
    assert.deepEqual(city.camera.position,before)
    assert.deepEqual(city.scene.fog.color,fog)
    assert.equal(river.material.uniforms.night.value,0)
    assert.equal(view(city,'halos').visible,false)
    assert.equal(city.scene.children.length,objects.length)
    objects.forEach((obj,i)=>assert.equal(obj,city.scene.children[i]))
  }finally{city.dispose()}
})

test('无效层高和空楼层能明确报错，零尺寸和进度越界仍有有效投影',()=>{
  for(const floors of [null,[],[null],[{id:'f1',height:0}],[{id:'f1',height:NaN}]]){
    assert.throws(()=>makeSkyline({floors}),/楼层与层高/)
  }
  const city=makeSkyline({floors:villa})
  try{
    for(const progress of [-2,3]){
      city.update({width:0,height:0,progress,zoom:0})
      assert.ok(city.camera.projectionMatrix.elements.every(Number.isFinite))
      const position=city.camera.position.clone()
      city.update({width:1,height:1,progress:progress<0?0:1,zoom:0})
      assert.deepEqual(city.camera.position,position)
    }
  }finally{city.dispose()}
})

test('反复关闭城区，只释放一次共享网格、实例缓冲、材质和阴影',()=>{
  const city=makeSkyline({floors:villa})
  const items=new Set()
  city.scene.traverse(node=>{
    if(node.geometry)items.add(node.geometry)
    if(node.material)items.add(node.material)
    if(node.isInstancedMesh)items.add(node)
    if(node.shadow)items.add(node.shadow)
  })
  assert.ok(items.size>0)
  const calls=new Map()
  for(const resource of items){
    const release=resource.dispose.bind(resource)
    resource.dispose=()=>{
      calls.set(resource,(calls.get(resource)||0)+1)
      release()
    }
  }
  city.dispose()
  city.dispose()
  assert.equal(city.scene.children.length,0)
  for(const item of items)assert.equal(calls.get(item),1)
})
