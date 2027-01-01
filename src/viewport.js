import * as T from 'three'
import {catalog,clamp,extent} from './model.js'
import {indoorView} from './journey.js'
import {daylightForHour} from './scenario.js'
import {finishFor} from './decor.js'
import {shade} from './shade.js'
import {atlas,gardenTexture} from './surfaces.js'
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js'
import {furnish} from './furnish.js'
import {buildRoom} from './architecture.js'

const pi=Math.PI
const base={yaw:.34,pitch:.76,zoom:1}
export function mountWorld(canvas,p,{select,labels,onError,onPerspective,control}){
  const scene=new T.Scene()
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true,powerPreference:'high-performance',preserveDrawingBuffer:true})
  const contact=shade(renderer)
  const roomEnv=new RoomEnvironment()
  const pmrem=new T.PMREMGenerator(renderer)
  const env=pmrem.fromScene(roomEnv,.04)
  scene.environment=env.texture
  scene.environmentIntensity=.38
  pmrem.dispose();roomEnv.dispose()
  const lens=new T.PerspectiveCamera(58,1,.035,175)
  const cam=new T.OrthographicCamera(-1,1,1,-1,.01,1500)
  const sunlight=new T.DirectionalLight('#fff0db',2.13)
  const sky=new T.HemisphereLight('#e4ecfa','#cab9a9',1.26)
  const fill=new T.DirectionalLight('#fff5eb',.49)
  fill.position.set(2,4,4)
  const layout=extent(p.rooms)
  sunlight.position.set(layout.x-9,12,layout.z+4)
  sunlight.target.position.set(layout.x,0,layout.z)
  scene.add(sunlight,sky,fill,sunlight.target)
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFShadowMap
  sunlight.castShadow=true
  const radius=Math.hypot(layout.w,layout.d)*.55+1
  Object.assign(sunlight.shadow.camera,{top:radius,right:radius,left:-radius,bottom:-radius,near:.1,far:80})
  sunlight.shadow.mapSize.set(2048,2048)
  sunlight.shadow.normalBias=.018
  sunlight.shadow.bias=-.00025
  sunlight.shadow.radius=6
  // A fixed light budget avoids rebuilding all shaders for every device.
  const spill=new T.PointLight('#94ccff',0,4.3,1.5)
  const bounce=new T.PointLight(p.comfort.warm?'#ffbb76':'#bceaff',0,4.8,1.65)
  const cove=new T.PointLight(p.comfort.warm?'#ffaa51':'#92caff',0,2.7,1.25)
  scene.add(spill,bounce,cove)
  const materialAtlas=atlas()
  const roomViews=p.rooms.map(r=>{
    const palette=finishFor(p,r)
    const v=buildRoom({...p,palette,atlas:materialAtlas},r,furnish)
    scene.add(v.g)
    const [u,z,y]=({bedroom:[.31,.14,.75],kids:[.17,.19,.65],study:[-.14,.18,.56],bath:[.04,.14,.44],entry:[-.04,0,.77]})[r.type]||[0,.37,.25]
    return {...v,r,palette,anchor:new T.Vector3(r.x+r.w*u,y,r.z+r.d*z)}
  })

  let focus='',selected='',points=false,dead=false,frame=0,lost=false,previous=0
  let width=1,height=1,top=false,ceiling=false,stack=false,level=p.floors[0].id
  let indoor=false,preview=null,screening=null
  const view={...base}
  const values=new Map(p.devices.map(d=>[d,d.value]))
  const lightFor=()=>daylightForHour(preview?.hour??p.hour)
  let daylight=lightFor()
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
  function repaint(){
    if(!frame&&!dead&&!lost)frame=requestAnimationFrame(now=>{
      try{render(now)}
      catch(error){
        cancelAnimationFrame(frame)
        frame=0
        if(screening)screening.fail(error)
        else onError('3D 绘制失败 · '+error.message)
      }
    })
  }
  function resize(){
    width=canvas.clientWidth;height=canvas.clientHeight
    if(!width||!height)return
    if(screening?.recording){
      // Render at the delivery resolution, independent of the current
      // viewport or later device rotations. CSS only fits the live preview.
      width=screening.recording.width
      height=screening.recording.height
      renderer.setDrawingBufferSize(width,height,1)
    }else if(screening){
      // Render directly into an even-sized frame for AVC. Keep CSS sizing
      // independent of the pixel dimensions used by the split view.
      const ratio=Math.min(1.5,Math.sqrt(1800000/(width*height)))
      const even=n=>Math.max(2,2*Math.floor(n*ratio/2))
      width=even(width);height=even(height)
      renderer.setDrawingBufferSize(width,height,1)
    }else{
      renderer.setPixelRatio(Math.min(2,Math.max(1.72,devicePixelRatio),Math.sqrt(4000000/(width*height))))
      renderer.setSize(width,height,false)
    }
    repaint()
  }
  const tmp=new T.Vector3()
  function xy(anchor,lift=0){
    tmp.copy(anchor)
    tmp.y+=lift
    tmp.project(cam)
    return [(tmp.x+1)*width/2,(1-tmp.y)*height/2]
  }
  function render(now){
    frame=0
    if(dead||lost||width<=0||height<=0)return
    if(screening)return screening.render({width,height,now})
    const dt=Math.min(60,now-previous||16)
    previous=now
    const approach=(a,b,duration)=>{
      if(reduced||Math.abs(a-b)<.003)return b
      repaint()
      return T.MathUtils.lerp(a,b,1-Math.exp(-dt/duration))
    }
    if(preview?.orbit&&!preview.paused&&!reduced&&!pointers.size){
      view.yaw+=dt*.000022
      repaint()
    }
    daylight=approach(daylight,lightFor(),155)
    for(const d of p.devices)values.set(d,approach(values.get(d),preview?.values.get(d.id)??d.value,d.kind==='curtain'?225:100))
    const dx=Math.sin(view.yaw), dz=Math.cos(view.yaw)
    const cs=Math.cos(view.pitch),sn=Math.sin(view.pitch)
    const active=roomViews.filter(v=>stack||(focus?v.r.id===focus:v.r.floor===level))
    const bounds=extent(active.map(v=>v.r))
    const levelHeight=p.floors.find(f=>f.id===level).height
    const depth=Math.abs(dx)*bounds.w+Math.abs(dz)*bounds.d
    // Exploded spacing is for readability only. Individual fixture heights are in local metres.
    const step=stack?Math.tan(view.pitch)*depth+3.5:0
    const spread=step*(p.floors.length-1)
    const yMax=(ceiling||points||focus)?levelHeight+.22:2.2
    const target=tmp.set(bounds.x,(stack?spread/2:0)+(yMax>2.2?levelHeight*.48:.55),bounds.z)
    cam.position.set(dx*cs,sn,dz*cs).multiplyScalar(500).add(target)
    cam.lookAt(target)
    const aspect=width/height
    const horiz=Math.abs(dz)*bounds.w+Math.abs(dx)*bounds.d
    const vert=sn*depth+(top?0:(yMax+spread+.3)*cs)
    const span=Math.max(horiz/aspect,vert)*.54/view.zoom
    cam.left=-span*aspect;cam.right=-cam.left;cam.top=span;cam.bottom=-span
    cam.updateProjectionMatrix()
    spill.intensity=bounce.intensity=cove.intensity=0
    if(indoor){
      // The opening shot is composed from a corner of the selected room.
      // Dragging changes viewing direction without walking through a wall.
      const r=active[0].r
      const {along,x,z,h:eyeH}=indoorView(r)
      const angle=Math.atan2(x,z)+view.yaw
      lens.position.set(r.x+x,eyeH,r.z+z)
      lens.lookAt(lens.position.x-Math.sin(angle)*cs,eyeH-sn,lens.position.z-Math.cos(angle)*cs)
      lens.aspect=aspect
      lens.fov=clamp((aspect<1.32?72:r.type==='dining'?72:r.type==='living'?64:58)/view.zoom,33,91)
      lens.updateProjectionMatrix()
      const states=p.devices.filter(d=>d.roomId===r.id)
      const peak=kinds=>Math.max(0,...states.filter(d=>kinds.includes(d.kind)).map(d=>values.get(d)))
      const screen=active[0].g.getObjectByName('tv')
      if(screen){
        active[0].g.position.y=0
        screen.getWorldPosition(spill.position)
        spill.position.y=1.15
        spill.position.z+=along?0:.53
        spill.position.x+=along?.53:0
        spill.intensity=peak(['tv'])*4.2
      }
      const activeLamp=states.find(d=>['light','pendant','spot'].includes(d.kind))
      bounce.position.set(r.x,Math.min(levelHeight-.42,activeLamp?.kind==='pendant'?1.81:2.34),r.z)
      bounce.intensity=peak(['light','pendant','spot'])*.024
      const strip=states.find(d=>d.kind==='strip'||d.kind==='night')
      if(strip){
        cove.position.set(r.x+(strip.u-.5)*r.w,.47,r.z+(strip.v-.5)*r.d)
        cove.intensity=values.get(strip)*.051*(1-daylight*.8)
      }
    }
    renderer.shadowMap.enabled=!stack
    sky.intensity=indoor?1.49:1.26
    scene.environmentIntensity=.12+.26*daylight
    for(const v of roomViews){
      v.g.visible=indoor?v.r.floor===level:active.includes(v)
      if(!v.g.visible)continue
      v.g.position.y=step*p.floors.findIndex(f=>f.id===v.r.floor)
      v.refresh({dx,dz,daylight,indoor,focus,points,top,ceiling,selected:v.r.id===selected,value:d=>values.get(d)})
    }
    contact.render(scene,indoor?lens:cam)
    const pins=active.flatMap(v=>v.anchors.filter(a=>preview?preview.pins.has(a.d.id):
      ceiling?catalog[a.d.kind].mount==='ceiling':points&&v.r.id===selected)
      .map(({anchor,d})=>({id:d.id,xy:xy(anchor,v.g.position.y-(preview?Math.max(0,anchor.y-.65):0))})))
    labels(active.map(({r,anchor,g})=>({id:r.id,xy:xy(anchor,g.position.y)})),
      pins,daylight,
      stack?p.floors.map((f,i)=>({id:f.id,xy:xy(new T.Vector3(bounds.x-dz*height*span/width*.95,i*step,bounds.z+dx*height*span/width*.95))})):[])
  }
  function snapshot(){
    // Re-render the same camera to a larger drawing buffer. Browser UI, labels
    // and the archive are never painted onto the WebGL canvas.
    return new Promise((resolve,reject)=>{
      if(dead||lost||!width||!height)throw Error('画面暂不可用，请恢复视图后重试')
      const ratio=renderer.getPixelRatio()
      const exportRatio=Math.min(2560/Math.max(width,height),Math.sqrt(4096000/(width*height)))
      cancelAnimationFrame(frame)
      try{
        renderer.setDrawingBufferSize(width,height,exportRatio)
        render(performance.now())
        if(renderer.getContext().isContextLost())throw Error('图形设备中断，请重试')
        canvas.toBlob(blob=>{
          if(blob?.size)resolve(blob)
          else reject(Error('浏览器未生成 PNG 文件'))
        },'image/png')
      }finally{
        renderer.setDrawingBufferSize(width,height,ratio)
        repaint()
      }
    })
  }
  function release(node,keepAtlas){
    const resources=new Set()
    node.traverse(o=>{
      if(o.geometry)resources.add(o.geometry)
      const m=o.material
      if(m){
        resources.add(m)
        for(const texture of [m.map,m.bumpMap,m.emissiveMap]){
          if(texture&&(!keepAtlas||texture!==materialAtlas))resources.add(texture)
        }
      }
    })
    for(const item of resources)item.dispose()
  }
  function restyle(decor){
    // Build replacements first. A material error must leave the previous scheme usable.
    const changes=[]
    try{
      const next={...p,decor}
      for(const v of roomViews){
        const palette=finishFor(next,v.r)
        if(Object.keys(palette).every(k=>v.palette[k]===palette[k]))continue
        changes.push([v,buildRoom({...next,palette,atlas:materialAtlas},v.r,furnish),palette])
      }
    }catch(error){
      for(const [,fresh] of changes)release(fresh.g,true)
      throw error
    }
    for(const [v,fresh,palette] of changes){
      scene.remove(v.g)
      release(v.g,true)
      Object.assign(v,fresh,{palette})
      scene.add(fresh.g)
    }
    if(changes.length)repaint()
  }
  const pointers=new Map()
  let start,spacing
  const controller=new AbortController()
  const listen=(type,fn,options={})=>canvas.addEventListener(type,fn,{signal:controller.signal,...options})
  const distance=()=>{const [a,b]=pointers.values();return Math.hypot(a.x-b.x,a.y-b.y)}
  function zoom(factor){view.zoom=clamp(view.zoom*factor,.52,3.8);repaint()}
  listen('wheel',e=>{if(screening)return;e.preventDefault();zoom(Math.exp(-e.deltaY*.0014))},{passive:false})
  listen('pointerdown',e=>{
    if(screening||e.button!==0)return
    if(preview)preview.orbit=false
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY})
    if(pointers.size===1)start={x:e.clientX,y:e.clientY}
    if(pointers.size===2){spacing=distance();start=null}
  })
  listen('pointermove',e=>{
    const a=pointers.get(e.pointerId)
    if(!a)return
    const dx=e.clientX-a.x,dy=e.clientY-a.y
    a.x=e.clientX;a.y=e.clientY
    if(pointers.size===2){
      const n=distance()
      if(spacing>1)zoom(n/spacing)
      spacing=n
    }else if(pointers.size===1){
      if(start&&Math.hypot(a.x-start.x,a.y-start.y)<4)return
      start=null
      if(top){top=false;onPerspective(false)}
      view.yaw+=dx*(indoor?.005:-.008)
      view.pitch=indoor?clamp(view.pitch-dy*.005,-1.48,1.39):clamp(view.pitch+dy*.006,.26,stack?.79:pi/2-.001)
      repaint()
    }
  })
  function up(e){
    if(!pointers.delete(e.pointerId))return
    if(!preview&&start&&e.type==='pointerup'){
      const box=canvas.getBoundingClientRect(),ray=new T.Raycaster()
      ray.setFromCamera({x:2*(e.clientX-box.x)/width-1,y:1-2*(e.clientY-box.y)/height},indoor?lens:cam)
      const hit=ray.intersectObjects(roomViews.filter(v=>v.g.visible).map(v=>v.g),true).find(item=>{
        for(let node=item.object;node;node=node.parent)if(!node.visible)return false
        return !item.object.isSprite
      })
      if(hit){
        let owner=hit.object
        let id
        while(owner.parent!==scene&&owner.parent){
          if(owner.userData.deviceId)id=owner.userData.deviceId
          owner=owner.parent
        }
        if(indoor){
          if(id)control?.(id)
          start=null
          return
        }
        const r=roomViews.find(v=>v.g===owner)
        if(r)select(r.r.id)
      }
    }
    start=null
  }
  for(const event of ['pointerup','pointercancel','lostpointercapture'])listen(event,up)
  listen('webglcontextlost',e=>{e.preventDefault();lost=true;screening?.fail(Error('显卡连接中断'));onError('显卡连接中断，等待浏览器恢复')})
  listen('webglcontextrestored',()=>{lost=false;repaint()})
  const observer=new ResizeObserver(resize)
  observer.observe(canvas)
  resize()
  function reset(overhead=false){
    top=overhead
    const room=indoor&&p.rooms.find(r=>r.id===selected)
    Object.assign(view,room?{yaw:-.15,pitch:indoorView(room).tilt,zoom:1}:top?{yaw:0,pitch:pi/2-.0001,zoom:1}:stack?{yaw:.35,pitch:.37,zoom:1}:ceiling?{yaw:.17,pitch:1.08,zoom:1}:base)
    onPerspective(top)
    repaint()
  }
  return {
    // The modal temporarily borrows this context. Keep the studio camera,
    // device values and selection untouched, including on an aborted show.
    screen(create){
      if(dead||lost||screening||preview)throw Error('请先恢复三维视图')
      pointers.clear()
      screening=create({canvas,renderer,contact,scene,roomViews,repaint,resize})
      function restore(){
        const active=screening
        screening=null
        try{active?.dispose()}finally{resize()}
      }
      try{resize()}catch(error){restore();throw error}
      return restore
    },
    refresh(id,solo,showPoints,mode={}){
      preview=mode.preview||null
      if(stack!==!!mode.stack||ceiling!==!!mode.ceiling||indoor!==!!mode.indoor||(indoor&&id!==selected)){
        indoor=!!mode.indoor
        stack=!!mode.stack;ceiling=!!mode.ceiling
        reset()
      }
      if(level!==mode.level){level=mode.level||p.floors[0].id;view.zoom=1}
      selected=id;points=showPoints
      const next=solo?id:''
      if(next!==focus){view.zoom=1;focus=next}
      repaint()
    },
    pauseMotion(paused){
      if(!preview||preview.paused===paused)return
      preview.paused=paused
      if(!paused)repaint()
    },
    zoom,reset,restyle,snapshot,
    lookUp(){
      if(!indoor)return
      const r=p.rooms.find(r=>r.id===selected)
      const dx=lens.position.x-r.x,dz=lens.position.z-r.z
      const height=p.floors.find(f=>f.id===level).height
      const here=p.devices.filter(d=>d.roomId===selected)
      const item=here.find(d=>d.kind==='light'||d.kind==='pendant')||here.find(d=>catalog[d.kind].mount==='ceiling')
      const x=dx-((item?.u??.5)-.5)*r.w,z=dz-((item?.v??.5)-.5)*r.d
      const drop=item?.kind==='pendant'?Math.min(height*.34,.91):.083
      const pitch=-Math.atan2(height-drop-lens.position.y,Math.hypot(x,z))
      Object.assign(view,{yaw:Math.atan2(x,z)-Math.atan2(dx,dz),pitch:clamp(pitch,-1.56,.9),zoom:1})
      repaint()
    },
    destroy(){
      dead=true
      cancelAnimationFrame(frame)
      controller.abort();observer.disconnect()
      release(scene,false)
      sunlight.shadow.dispose()
      env.dispose();contact.dispose();gardenTexture().dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    }
  }
}
