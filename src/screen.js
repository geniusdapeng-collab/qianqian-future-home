import * as T from 'three'
import {clamp,extent} from './model.js'
import {indoorView,itinerary,lighting,region,zones,ease} from './journey.js'
import {planWalk} from './device-route.js'
import {makeSkyline} from './skyline.js'
import {makeDetail} from './detail.js'
import {walker} from './walker.js'

const {sin,cos,atan2}=Math
const lerp=T.MathUtils.lerp

// The active floor temporarily borrows room geometry. It has its own lighting
// and cameras. No second WebGL context or copy of the furniture is required.
export function screeningRoom(p,{renderer,contact,scene:home,roomViews}){
  const city=makeSkyline(p)
  const scene=new T.Scene()
  scene.environment=home.environment
  const sky=new T.HemisphereLight('#f0f4ff','#d8cabb',1.06)
  const key=new T.DirectionalLight('#fff4de',2)
  const fill=new T.DirectionalLight('#fff6ed',.38)
  const lamp=new T.PointLight(p.comfort.warm?'#ffba73':'#c9e5ff',0,5.8,1.6)
  fill.position.set(3,3,4)
  key.castShadow=true
  key.shadow.mapSize.set(1536,1536)
  Object.assign(key.shadow,{normalBias:.015,bias:-.00022,radius:5})
  scene.add(key,key.target,fill,sky,lamp)
  const plan=new T.OrthographicCamera(-1,1,1,-1,.05,1500)
  const eye=new T.PerspectiveCamera(68,1,.035,175)
  const material=color=>new T.MeshStandardMaterial({color,side:T.DoubleSide,roughness:.82})
  const porcelain=material('#edeae1'),clay=material('#e2ddd2'),glass=material('#b5c6ce')
  const paint=new Map(zones.map(z=>[z,material(z.color)]))
  const lightAt=lighting(p)
  let views=[],bounds,journey,route,guide,piece,detailId,level

  function releaseFloor(){
    guide?.dispose()
    guide=null
    for(const v of views)home.add(v.g)
    views=[]
  }
  function setFloor(floor,selected,leg){
    const next=roomViews.filter(v=>v.r.floor===floor)
    const rooms=next.map(v=>v.r)
    const trip=itinerary(rooms,selected)
    const walk=leg?leg.route(next):planWalk(next,trip.start.id,trip.stops.map(r=>r.id))
    const model=walker(walk.path)
    releaseFloor()
    views=next;journey=trip;route=walk;guide=model
    level=p.floors.find(f=>f.id===floor)
    bounds=extent(rooms)
    const reach=Math.hypot(bounds.w,bounds.d)*.56+2
    Object.assign(key.shadow.camera,{left:-reach,right:reach,bottom:-reach,top:reach,far:reach*4+60})
    key.shadow.camera.updateProjectionMatrix()
    key.target.position.set(bounds.x,0,bounds.z)
    for(const {g} of views){
      g.position.y=0
      scene.add(g)
    }
    scene.add(guide.group)
    return {rooms,journey,route,length:guide.length}
  }
  function detail(room){
    if(detailId!==room.id){
      const next=makeDetail(p,room)
      next.scene.environment=home.environment
      piece?.dispose()
      piece=next
      detailId=room.id
    }
    return piece
  }
  function asWhiteModel(camera,zoned){
    const changes=[]
    try{
      for(const v of views){
        if(!v.g.visible)continue
        const tile=zoned?paint.get(region(v.r)):clay
        v.g.traverseVisible(o=>{
          const m=o.material
          if(!m)return
          if(m.transparent||!m.colorWrite||o.isSprite){
            if(o.name!=='contact-shadow'){
              changes.push([o,'visible',true])
              o.visible=false
            }
            return
          }
          changes.push([o,'material',m])
          o.material=o.name==='floor'?tile:m.isShaderMaterial?glass:o.name==='furniture'?porcelain:clay
        })
      }
      contact.render(scene,camera)
    }finally{
      for(const [o,name,before] of changes)o[name]=before
    }
  }

  function draw({width,height,id,room,progress,white,near,spread,light,yaw,pitch,zoom,firstPerson,simulation,locate}){
    renderer.shadowMap.enabled=true
    if(id==='city'||id==='night'){
      city.update({width,height,progress:near,night:id==='night',floor:level.id,yaw,pitch,zoom})
      renderer.render(city.scene,city.camera)
      return
    }
    if(id==='detail'){
      const item=detail(room)
      item.update({width,height,spread,white:white===1,yaw,pitch,zoom})
      renderer.render(item.scene,item.camera)
      return
    }
    const aspect=width/height
    const walking=id==='walk'&&guide.length>0
    const indoors=walking?firstPerson:!locate&&!['plan','walk'].includes(id)
    const showZones=id==='plan'
    const pointer=walking?guide.update(progress):null
    guide.group.visible=walking&&!indoors
    const {daylight,value}=simulation||lightAt(light)
    const active=pointer?views.find(({r})=>Math.abs(r.x-pointer.pos.x)<=r.w/2&&Math.abs(r.z-pointer.pos.z)<=r.d/2)?.r||room:room
    const angle=(walking?.26:.16)+yaw+(showZones?.28*(1-near):0)
    const elevation=clamp((walking?.87:locate?1.06:1.22)+pitch,.37,1.57)
    const dx=sin(angle),dz=cos(angle)
    const box=locate?room:bounds
    const depth=Math.abs(dx)*box.w+Math.abs(dz)*box.d
    const horizontal=Math.abs(dz)*box.w+Math.abs(dx)*box.d
    const full=Math.max(horizontal/aspect,depth*sin(elevation)+(locate?level.height:2.65)*cos(elevation))*(locate?.63:.56)
    const span=(walking?Math.min(full,Math.max(3.27,2.65/aspect)):full)/zoom
    if(!indoors){
      // Keep the guide in the middle third near outer walls, using the
      // rest of the frame for the floor and the upcoming bend.
      let x=pointer?.pos.x??box.x,z=pointer?.pos.z??box.z
      const h=locate?level.height/2:.72
      if(pointer&&simulation){
        const reach=span*aspect
        const inward=(box.x-x)*dz-(box.z-z)*dx
        const ahead=(pointer.ahead.x-x)*dz-(pointer.ahead.z-z)*dx
        const pan=clamp(.27*inward+.32*ahead,-reach*.32,reach*.32)
        x+=pan*dz
        z-=pan*dx
      }
      plan.position.set(x+dx*cos(elevation)*500,h+sin(elevation)*500,z+dz*cos(elevation)*500)
      plan.lookAt(x,h,z)
      Object.assign(plan,{left:-span*aspect,right:span*aspect,top:span,bottom:-span})
      plan.updateProjectionMatrix()
    }else{
      const r=active
      const view=indoorView(r)
      const {x,z}=view
      const h=walking?1.53:view.h
      let head=view.head
      if(pointer){
        const {pos,ahead,remaining}=pointer
        const settle=ease(1-remaining/1.8)
        const dx=lerp(ahead.x,r.x,settle)-pos.x,dz=lerp(ahead.z,r.z,settle)-pos.z
        head=Math.hypot(dx,dz)>.05?atan2(dx,dz):pointer.heading
      }
      head+=yaw
      const tilt=clamp(pitch+(walking?.145:view.tilt),-1.25,1.25)
      eye.position.set(pointer?.pos.x??(r.x+x),h,pointer?.pos.z??(r.z+z))
      eye.lookAt(eye.position.x+sin(head)*cos(tilt),h-sin(tilt),eye.position.z+cos(head)*cos(tilt))
      eye.aspect=aspect
      eye.fov=clamp((aspect<1?79:r.type==='dining'||walking?74:65)/zoom,35,92)
      eye.updateProjectionMatrix()
    }

    const peak=Math.max(0,...p.devices.filter(d=>d.roomId===active.id&&['light','spot','pendant'].includes(d.kind)).map(value))
    lamp.position.set(active.x,Math.min(level.height-.41,active.type==='dining'?1.79:2.28),active.z)
    lamp.intensity=indoors?peak*.033:0
    const sunset=Math.max(0,1-Math.abs(light*3-1))
    const radius=Math.max(15,Math.hypot(bounds.w,bounds.d))
    key.position.set(bounds.x+radius*(-.52+light*1.4),radius*(.94-.68*light),bounds.z+radius*.47)
    key.color.set('#fff5df').lerp(new T.Color('#ffb166'),sunset*.94)
    key.intensity=white===1?1.83:1.52+.65*daylight
    sky.intensity=indoors?1.45:1.11
    scene.environmentIntensity=.16+.21*daylight
    for(const {g,r,refresh} of views){
      g.visible=locate?r.id===active.id:!(indoors&&!walking&&r.id!==active.id&&
        (Math.abs(r.x-active.x)>(r.w+active.w)/2+.08||Math.abs(r.z-active.z)>(r.d+active.d)/2+.08))
      if(g.visible)refresh({dx,dz,indoor:indoors,walking,top:false,focus:simulation&&r.id===active.id?active.id:'',
        selected:false,points:!!locate,ceiling:false,daylight,value})
    }
    const camera=indoors?eye:plan
    if(white<1)contact.render(scene,camera)
    if(white>0){
      try{
        if(white<1){
          renderer.setScissor(0,0,Math.round(width*white),height)
          renderer.setScissorTest(true)
        }
        asWhiteModel(camera,showZones)
      }finally{
        renderer.setScissorTest(false)
        renderer.setRenderTarget(null)
      }
    }
    const anchor=locate&&views.find(v=>v.r.id===active.id)?.anchors?.find(a=>a.d.id===locate)?.anchor
    return {active,pin:anchor?anchor.clone().project(camera):null}
  }
  function dispose(){
    releaseFloor()
    piece?.dispose()
    city.dispose()
    for(const m of [porcelain,clay,glass,...paint.values()])m.dispose()
    key.shadow.dispose()
    scene.environment=null
    scene.clear()
    renderer.setScissorTest(false)
    renderer.setRenderTarget(null)
  }
  return {setFloor,detail,draw,dispose}
}
