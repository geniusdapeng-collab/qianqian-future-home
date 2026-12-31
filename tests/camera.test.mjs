import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Group,Raycaster,Scene,Vector2,Vector3} from 'three'
import {makeDemo,makeVilla,guestCopy,configure} from '../src/model.js'
import {roomTypes,template} from '../src/recognition.js'
import {finishFor} from '../src/decor.js'
import {furnish} from '../src/furnish.js'
import {indoorView,shot} from '../src/journey.js'
import {screeningRoom} from '../src/screen.js'

test('室内机位在最短、最长和转向房间内避开外墙与褶帘，朝向房间内部',()=>{
  for(const type of Object.keys(roomTypes)){
    for(const w of [1,1.5,3.6,32])for(const d of [1,1.5,3.6,32]){
      const {x,z,h,head,tilt}=indoorView({type,w,d})
      const label=type+' '+w+' × '+d
      // Outer wall, curtain offset and maximum fold depth together occupy 31 cm.
      assert.ok(w/2-Math.abs(x)>.31&&d/2-Math.abs(z)>.31,label)
      assert.ok(h>1&&h<2&&Math.abs(tilt)<Math.PI/2,label)
      assert.ok(x*Math.sin(head)+z*Math.cos(head)<0,label)
    }
  }
})

// Inspect the perspective camera sent to the contact pass, before any GPU work.
// Raycast the real furniture, including rotations, mirrored kitchens and the TV.
function checkViews(p,rooms){
  const scene=new Scene()
  const roomViews=rooms.map(r=>{
    const g=new Group()
    g.position.set(r.x,0,r.z)
    furnish(g,r,finishFor(p,r))
    scene.add(g)
    return {r,g,refresh:()=>g.updateMatrixWorld(true)}
  })
  let camera
  const contact={render(s,eye){
    assert.notEqual(s,scene)
    camera=eye
    camera.updateMatrixWorld(true)
  }}
  const renderer={
    shadowMap:{},
    setScissorTest(enabled){assert.equal(enabled,false)},
    setRenderTarget(target){assert.equal(target,null)}
  }
  const screen=screeningRoom(p,{scene,roomViews,renderer,contact})
  const ray=new Raycaster()
  const point=new Vector2()
  try{
    for(const floor of new Set(rooms.map(r=>r.floor))){
      screen.setFloor(floor)
      for(const {g,r} of roomViews.filter(v=>v.r.floor===floor)){
        const label=r.name+' '+r.w+' × '+r.d
        const {x,z,h}=indoorView(r)
        for(const [width,height] of [[1280,720],[375,432]]){
          camera=null
          screen.draw({width,height,room:r,id:'light',...shot('light',.5),yaw:0,pitch:0,zoom:1})
          assert.ok(camera?.isPerspectiveCamera,label)
          assert.equal(camera.aspect,width/height)
          assert.ok(camera.position.distanceTo(new Vector3(r.x+x,h,r.z+z))<1e-6,label)
          for(const u of [-.45,0,.45])for(const v of [-.45,0,.45]){
            ray.setFromCamera(point.set(u,v),camera)
            const hit=ray.intersectObject(g)[0]
            assert.ok(!hit||hit.distance>.30,label+' · 家具挡住了镜头，距离 '+hit?.distance+' 米')
          }
        }
      }
    }
  }finally{screen.dispose()}
  for(const {g} of roomViews)assert.equal(g.parent,scene)
}

test('两套样板的室内主视野在横竖画幅均无贴脸遮挡，放映后归还原场景',()=>{
  for(const p of [makeDemo(),guestCopy(makeVilla())])checkViews(p,p.rooms)
})

test('无餐厅的紧凑户型和默认三室厨房都能避开冰箱',()=>{
  for(const [area,bedrooms] of [[30,1],[60,3],[120,3]]){
    const p=configure({area,bedrooms,rooms:template(area,bedrooms)})
    const kitchen=p.rooms.find(r=>r.type==='kitchen')
    assert.ok(kitchen)
    checkViews(p,[kitchen])
  }
})
