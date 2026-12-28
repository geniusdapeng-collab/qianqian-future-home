import * as T from 'three'
import {inlay,slabFace,woodFace,gardenTexture,landscape} from './surfaces.js'
import {ceilingFixture} from './ceiling.js'
import {catalog,exterior,extent,clamp} from './model.js'

const pi=Math.PI
const white='#f9f4e9', coal='#38403c', taupe='#ac917a'
function mesh(g,geo,mat,x,y,z){
  const obj=new T.Mesh(geo,mat)
  obj.position.set(x,y,z)
  obj.receiveShadow=true
  g.add(obj)
  return obj
}
function box(g,x,y,z,w,h,d,color,casts=false){
  const obj=mesh(g,new T.BoxGeometry(w,h,d),color.isMaterial?color:new T.MeshStandardMaterial({color}),x,y,z)
  obj.castShadow=casts
  return obj
}
function plane(g,x,y,z,w,d,mat){
  const o=mesh(g,new T.PlaneGeometry(w,d),mat,x,y,z)
  o.rotation.x=-pi/2
  return o
}
function texture(w,h,draw){
  const c=document.createElement('canvas')
  c.width=w;c.height=h
  const ctx=c.getContext('2d')
  if(!ctx)throw Error('浏览器无法生成材质')
  draw(ctx,w,h)
  const map=new T.CanvasTexture(c)
  map.colorSpace=T.SRGBColorSpace
  map.anisotropy=4
  return map
}
function floorMap(r,{wood,stone}){
  const tile=['kitchen','bath','balcony','entry'].includes(r.type)
  const dark=r.type==='bath'
  const side=Math.max(r.w,r.d),pixels=Math.min(155,1200/side)
  return texture(Math.ceil(r.w*pixels),Math.ceil(r.d*pixels),(c,w,h)=>{
    let seed=282
    const rand=()=>((seed=seed*16807%2147483647)/2147483647)
    const dy=Math.max(5,pixels*(tile?.62:.18)), dx=tile?dy:dy*7
    c.fillStyle=tile?dark?'#aea9a0':'#ded5c7':wood
    c.fillRect(0,0,w,h)
    if(!tile){c.fillStyle='#ffefdb60';c.fillRect(0,0,w,h)}
    for(let y=0;y<h;y+=dy){
      for(let x=tile?0:-rand()*dx;x<w;x+=dx){
        c.fillStyle=rand()>.33?'#fff6dd':'#7a5432'
        c.globalAlpha=rand()*(tile?.08:.15)
        c.fillRect(x,y,dx,dy)
        c.strokeStyle='#5e4936';c.globalAlpha=tile?.23:.16;c.lineWidth=tile?1.25:.85
        c.strokeRect(x,y,dx,dy)
        if(!tile)for(let i=0;i<28;i++){
          c.globalAlpha=.025+rand()*.06
          const line=y+rand()*dy, from=x+rand()*.6*dx
          c.beginPath();c.moveTo(from,line)
          c.quadraticCurveTo(from+.2*dx,line+rand()*4-2,from+rand()*dx*.4,line)
          c.stroke()
        }
      }
    }
    c.globalAlpha=1
    inlay(c,r,w,h,wood,stone)
    for(const [x,y] of [[1,0],[-1,0],[0,1],[0,-1]]){
      const u=x<0?w:0,v=y<0?h:0
      const gr=c.createLinearGradient(u,v,u+x*.38*pixels,v+y*.38*pixels)
      gr.addColorStop(0,'#29190896');gr.addColorStop(.5,'#29190821');gr.addColorStop(1,'#29190800')
      c.fillStyle=gr;c.fillRect(0,0,w,h)
    }
  })
}
function radial(inner,outer){
  return texture(128,128,c=>{
    const g=c.createRadialGradient(64,64,1,64,64,64)
    g.addColorStop(0,inner);g.addColorStop(1,outer);c.fillStyle=g;c.fillRect(0,0,128,128)
  })
}
// Find common spans so the two rooms have aligned wall openings.
function partitions(r,rooms,side){
  const a=extent([r]), ns='NS'.includes(side)
  const len=ns?r.w:r.d, mid=ns?r.x:r.z, links=[]
  for(const other of rooms){
    if(other===r)continue
    const b=extent([other])
    if(Math.abs(({N:a.z1-b.z2,S:a.z2-b.z1,W:a.x1-b.x2,E:a.x2-b.x1})[side])>.055)continue
    const l=(ns?Math.max(a.x1,b.x1):Math.max(a.z1,b.z1))-mid
    const h=(ns?Math.min(a.x2,b.x2):Math.min(a.z2,b.z2))-mid
    if(h-l>.05)links.push({l,h,other})
  }
  const far=exterior(r,rooms)
  const spans=[]
  let end=-len/2
  for(const link of links.sort((a,b)=>a.l-b.l)){
    if(end<link.l-.01)spans.push({l:end,h:link.l})
    spans.push(link)
    end=link.h
  }
  if(end<len/2-.01)spans.push({l:end,h:len/2})
  return spans.map(s=>{
    const pair=[r.type,s.other?.type],publics=['entry','living','dining']
    const both=pair.every(k=>publics.includes(k))
    const bed=pair.includes('bedroom')&&(r.type==='bedroom'?r:s.other)
    const hasHall=bed&&rooms.some(o=>o.type==='entry'&&
      Math.abs(o.x-bed.x)<(o.w+bed.w)/2+.01&&Math.abs(o.z-bed.z)<(o.d+bed.d)/2+.01)
    const door=s.other&&!(pair.includes('living')&&hasHall)&&s.h-s.l>.92&&
      (pair.some(k=>publics.includes(k))||!rooms.some(o=>publics.includes(o.type)))
    const window=!s.other&&far.includes(side)&&r.type!=='entry'&&s.h-s.l>1.18
    return {...s,door,window,both}
  })
}
// The indoor camera casts each ray at a common spherical panorama. The
// cutaway uses the same garden cropped to the pane for a legible elevation.
function glazing(width,height,updaters,r){
  const panorama=gardenTexture()
  const glass=new T.ShaderMaterial({
    uniforms:{
      garden:{value:panorama},day:{value:1},inside:{value:0},
      aspect:{value:width/height},phase:{value:Math.sin(r.x*91+r.z*43)*.27}
    },
    side:T.DoubleSide,
    vertexShader:`varying vec2 coord;
      varying vec3 ray;
      void main(){
        vec4 point=modelMatrix*vec4(position,1.);
        ray=point.xyz-cameraPosition;
        coord=uv;
        gl_Position=projectionMatrix*viewMatrix*point;
      }`,
    fragmentShader:`varying vec2 coord;
      varying vec3 ray;
      uniform sampler2D garden;
      uniform float day,inside,aspect,phase;
      void main(){
        vec3 v=normalize(ray);
        vec2 angle=vec2(.313+atan(-v.z,-v.x)*.159155,.54+asin(clamp(v.y,-1.,1.))*.245);
        vec2 view=vec2(.42+phase,.55)+(coord-.5)*vec2(.112*aspect,.19);
        vec2 pos=mix(view,angle,inside);
        vec3 leaf=texture2D(garden,pos,1.9).rgb;
        float luminance=dot(leaf,vec3(.2126,.7152,.0722));
        leaf=mix(vec3(luminance),leaf,.68);
        float haze=.10+.11*coord.y;
        vec3 sky=leaf*1.07+haze*vec3(1.,1.,.89);
        vec3 dusk=vec3(.009,.019,.054)+vec3(.04,.06,.08)*luminance;
        gl_FragColor=vec4(mix(dusk,sky,pow(day,1.45)),1.);
        #include <colorspace_fragment>
      }`
  })
  updaters.push(({daylight,indoor})=>{
    glass.uniforms.day.value=daylight
    glass.uniforms.inside.value=indoor?1:0
  })
  return glass
}
function fold(parent,dir,width,height,z,blind,updaters,palette){
  for(const lining of [true,false]){
    const count=Math.max(6,Math.ceil(width/(lining?.25:.31)))
    const geo=new T.PlaneGeometry(1,1,count*10,10)
    const pos=geo.attributes.position
    const colors=[]
    for(let i=0;i<pos.count;i++){
      const u=pos.getX(i)+.5,v=pos.getY(i)+.5
      const t=pi*2*count*u+.17*Math.sin(8*u+1.4*v)+.28*(1-v)*Math.sin(u*17)
      const wave=Math.cos(t)+.12*Math.sin(t*2)
      pos.setXYZ(i,-dir*u*width*(1+.035*(1-v)),.027+(height-.06)*v+.01*(1-v)*Math.sin(t),wave*(lining?.021:.041))
      const shade=(.81+.16*wave)*(v>.964||v<.04?.79:1)
      colors.push(shade,shade,shade)
    }
    geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    geo.computeVertexNormals()
    const fabric=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,
      color:lining?'#fffef6':palette.drape,roughness:.95,transparent:lining,opacity:lining?.36:1,depthWrite:!lining})
    const panel=mesh(parent,geo,fabric,0,0,z*(lining?.76:1))
    panel.castShadow=!lining
    updaters.push(({value})=>{panel.scale.x=1-value(blind)*(lining?.0045:.0088)})
  }
}
function mediaWall(group,dev,updaters,p,height,warm){
  const parent=group.getObjectByName('tv')?.parent
  if(!parent)return
  const ink=p.scheme==='ink',noir=p.scheme==='noir'
  const back=new T.Group()
  parent.add(back)
  back.position.set(-.14,0,-2.15)
  // Construct the elevation at full height. Its low profile in the overall
  // plan keeps the room behind the TV visible without stretching the screen.
  const h=Math.min(3.27,(height-.105)/parent.scale.y)
  const timber=texture(384,512,(c,w,h)=>woodFace(c,w,h,p.wood))
  const veneer=new T.MeshStandardMaterial({map:timber,bumpMap:timber,bumpScale:.003,roughness:.54})
  const brass=new T.MeshStandardMaterial({color:p.metal,roughness:.32,metalness:.57})
  const edge=new T.MeshBasicMaterial()
  const dark=new T.Color(p.wood).multiplyScalar(.23)
  const slab=texture(768,768,(c,w,h)=>slabFace(c,w,h,p))
  const stone=new T.MeshStandardMaterial({map:slab,color:noir?'#928a83':'#fffaf3',roughness:.37,bumpMap:slab,bumpScale:.004})
  const add=(x,y,z,w,height,d,material)=>box(back,x,y,z,w,height,d,material,true)
  const half=ink?1.147:noir?1.085:1.246
  const full=1.72
  const panelHeight=h-(ink?.19:noir?.09:.04)
  add(0,h/2,0,2*full,h,.055,dark)
  add(0,h/2,.082,2*half,panelHeight,.083,stone)
  add(0,(h+panelHeight)/2,.092,2*half,.012,.037,brass)
  const lightWash=new T.MeshBasicMaterial({map:radial(warm?'#ffad53':'#91e0ff','#ffffff00'),transparent:true,depthWrite:false,blending:T.AdditiveBlending})
  const line=(x,y,z,width,height)=>{
    const plane=mesh(back,new T.PlaneGeometry(width,height),lightWash,x,y,z)
    plane.raycast=()=>undefined
  }
  for(const sign of [-1,1]){
    const side=full-half,mid=sign*(half+side*.5)
    add(sign*(half+.012),h/2,.085,.018,panelHeight,.03,edge)
    add(sign*(half+.029),h/2,.064,.012,h,.046,brass)
    line(sign*(half+.008),h*.54,.13,.265,h*1.7)
    if(ink){
      // Silk screen, inset wood lattice and a pair of warm lanterns.
      add(mid,h/2,.042,side-.083,h-.095,.022,p.fabric)
      for(const x of [-1,0,1])add(mid+side*x*.405,h/2,.073,.023,h,.049,veneer)
      for(let i=1;i<=7;i++)add(mid,i*h/8,.07,side-.08,i%2?.018:.029,.032,veneer)
      const y=h*.566
      mesh(back,new T.CylinderGeometry(.071,.071,.426,28),edge,mid,y,.147)
      for(const k of [-1,1])mesh(back,new T.CylinderGeometry(.072,.072,.03,28),brass,mid,y+k*.216,.147)
      line(mid,y,.231,.41,.93)
    }else if(noir&&sign===1){
      // A bronze-framed niche with lit shelves, ceramics and books.
      add(mid,h/2,.035,side-.09,h,.012,veneer)
      for(const k of [-1,1])add(mid+k*(side/2-.046),h/2,.114,.038,h,.176,veneer)
      for(let j=0;j<4;j++){
        const y=.47+(h-.53)*j/4
        add(mid,y,.106,side-.074,.035,.175,brass)
        const top=.47+(h-.53)*(j+1)/4
        add(mid,top-.033,.134,side-.12,.01,.02,edge)
        line(mid,top-.12,.048,side-.04,.63)
        if(j===0)continue
        if(j===2){
          for(let k=0;k<3;k++)add(mid+k*.012,y+.042+k*.048,.127,.301-k*.021,.044,.118,[p.fabric,p.wood,p.stone][k])
        }else{
          const shape=[[.001,0],[.069,0],[.092,.09],[.079,.152],[.03,.211],[.029,.257],[.022,.257],[.02,.23]]
          const porcelain=new T.MeshStandardMaterial({color:j===1?p.fabric:p.accent,roughness:.27})
          mesh(back,new T.LatheGeometry(shape.map(([x,y])=>new T.Vector2(x,y)),36),porcelain,mid,y+.018,.135)
        }
      }
    }else{
      const ribs=noir?13:6
      for(let j=0;j<ribs;j++){
        const step=(side-.048)/ribs
        add(sign*(half+.042+(j+.5)*step),h/2,.062,step*(noir?.67:.9),h,.079,veneer)
      }
    }
  }
  if(ink){
    const circle=mesh(back,new T.TorusGeometry(.916,.009,8,100),brass,0,h*.51,.135)
    circle.scale.y=Math.min(1.14,h*.45)
  }
  line(0,h-.077,.133,3.46,.41)
  const strips=dev.filter(d=>d.kind==='strip')
  const ledPool=new T.MeshBasicMaterial({map:radial(warm?'#ffac52':'#b4eeff','#ffae5a00'),transparent:true,depthWrite:false,blending:T.AdditiveBlending})
  plane(back,0,.045,.25,3.62,1.07,ledPool)
  const gold=new T.Color(warm?'#ffdda0':'#e4faff')
  updaters.push(({value,daylight,indoor,top})=>{
    back.scale.y=indoor?1:Math.min(1,(top?1.74:1.94)/h)
    const t=Math.max(0,...strips.map(value))/100
    edge.color.copy(dark).lerp(gold,Math.sqrt(t)).multiplyScalar(1.35)
    ledPool.opacity=t*(1-daylight*.7)
    lightWash.opacity=Math.sqrt(t)*(.76-daylight*.47)
  })
}
// Trim and the inward-facing ceiling only appear when the viewer is inside.
function interiorFinish(g,r,h,dev,updaters,warm){
  const inside=new T.Group()
  g.add(inside)
  const plaster=new T.MeshStandardMaterial({color:'#ebe7df',roughness:.87,side:T.DoubleSide})
  const trim=new T.MeshStandardMaterial({color:'#c5bcb0',roughness:.8})
  plane(inside,0,h,0,r.w,r.d,plaster)
  const channels=new T.MeshBasicMaterial()
  const inset=Math.min(.23,r.w*.09,r.d*.09)
  const steel='#393126'
  const lamps=dev.filter(d=>['light','pendant','spot','strip'].includes(d.kind))
  for(const sign of [-1,1]){
    const u=sign*(r.w-inset)*.5,v=sign*(r.d-inset)*.5
    box(inside,u,h-.038,0,inset,.074,r.d,trim)
    box(inside,0,h-.038,v,r.w-2*inset,.074,inset,trim)
    box(inside,u-sign*.52*inset,h-.02,0,.02,.03,r.d-2*inset,channels)
    box(inside,0,h-.02,v-sign*.52*inset,r.w-2*inset,.03,.02,channels)
  }
  const cold=new T.Color(steel),lit=new T.Color(warm?'#ffdea3':'#e7fcff')
  updaters.push(view=>{
    inside.visible=view.indoor
    channels.color.copy(cold).lerp(lit,Math.sqrt(Math.max(0,...lamps.map(view.value))/100))
  })
}
function doorway(part,c,gap,offset,sgn,tall,depth,updaters,wood){
  const door=new T.Group()
  part.add(door)
  const w=gap-.026,h=tall*.77
  door.position.set(c,0,offset)
  const veneer=texture(192,384,(c,w,h)=>woodFace(c,w,h,wood))
  const paint=new T.MeshStandardMaterial({map:veneer,roughness:.68})
  const brass=new T.MeshStandardMaterial({color:'#bea072',roughness:.32,metalness:.61})
  box(door,0,(h+tall)/2,0,gap,tall-h,depth,'#e0dbd3')
  box(door,0,h/2,0,gap,h,.048,'#4b4137')
  box(door,0,h/2,-sgn*.023,w-.012,h-.027,.026,paint)
  box(door,0,h/2,-sgn*.041,w*.961,h*.976,.012,paint)
  box(door,w*.336,h*.46,-sgn*.058,.037,.132,.039,brass)
  box(door,w*.269,h*.469,-sgn*.097,.14,.022,.02,brass)
  updaters.push(view=>{door.visible=view.indoor})
}
function framedArt(wall,width,mid,depth,sgn,height,p,updaters){
  const g=new T.Group()
  wall.add(g)
  const w=Math.min(1.78,width*.64),h=Math.min(w*.54,.815)
  g.position.set(mid,Math.min(height-.25-h/2,1.82),-sgn*(depth+.025))
  if(sgn===1)g.rotation.y=pi
  const frame=new T.MeshStandardMaterial({color:p.metal,metalness:.55,roughness:.29})
  box(g,0,0,0,w,h,.043,frame,true)
  box(g,0,0,.022,w-.027,h-.027,.012,'#322b26',true)
  box(g,0,0,.028,w-.048,h-.048,.006,p.fabric,true)
  const art=texture(640,324,(c,w,h)=>landscape(c,w,h,p))
  const paper=new T.MeshStandardMaterial({map:art,roughness:.89})
  mesh(g,new T.PlaneGeometry(w-.15,h-.15),paper,0,0,.032)
  updaters.push(view=>{g.visible=view.indoor})
}
function shell(g,r,rooms,devices,updaters,height,palette){
  const {wood,wall:paint,metal}=palette
  const joint=new T.Color(paint).multiplyScalar(.91)
  const blinds=devices.filter(d=>d.kind==='curtain')
  let hung=false
  const curtainSide=blind=>['N','S','W','E'][[blind.v,1-blind.v,blind.u,1-blind.u].indexOf(Math.min(blind.u,1-blind.u,blind.v,1-blind.v))]
  for(const side of 'NSWE'){
    const ns='NS'.includes(side),sgn='NW'.includes(side)?-1:1
    const wall=new T.Group()
    g.add(wall)
    wall.position.set(ns?0:sgn*r.w/2,0,ns?sgn*r.d/2:0)
    if(!ns){wall.rotation.y=-pi/2;wall.scale.z=-1}
    const spanPieces=partitions(r,rooms,side)
    for(const {l,h,other,door,window,both} of spanPieces){
      const linked=!!other
      const part=new T.Group()
      wall.add(part)
      const mid=(l+h)/2, width=h-l, depth=linked?.08:.16, offset=-sgn*depth/2
      const tall=linked?1.39:2.29
      const bar=(x,y,z,w,height,d,color,casts)=>box(part,x,y,z,w,height,d,color,casts)
      function chunk(lo,hi){
        const w=hi-lo
        if(w<.006)return
        const x=(lo+hi)/2
        bar(x,tall/2,offset,w,tall,depth,linked?joint:paint,true)
        if(!hung&&side==='E'&&['bedroom','study'].includes(r.type)&&w>1.76){
          framedArt(wall,w,x,depth,sgn,height,palette,updaters)
          hung=true
        }
        bar(x,tall+.012,offset,w,.024,depth+.01,'#847767')
        bar(x,.057,-sgn*depth,w,.085,.025,wood)
      }
      if(door||window){
        const gap=window?Math.min(4,width*.73):both?width:Math.min(.97,width-.18)
        const c=door&&!both&&width>2.85?mid+.25*width:mid
        const a=c-gap/2,b=c+gap/2
        chunk(l,a);chunk(b,h)
        if(window){
          const bottom=r.type==='bath'?1.42:.32,ht=tall-bottom
          bar(c,bottom/2,offset,gap,bottom,depth,white)
          bar(c,bottom-.02,offset,gap+.07,.07,depth+.08,taupe)
          for(const y of [bottom,tall])bar(c,y,offset,gap,.06,.085,coal)
          const n=Math.max(2,Math.ceil(gap/1.1))
          for(let i=0;i<=n;i++)bar(a+i*gap/n,bottom+ht/2,offset,.05,ht,.075,coal)
          const glass=glazing(gap,ht,updaters,r)
          mesh(part,new T.PlaneGeometry(gap,ht),glass,c,bottom+ht/2,offset)
          const blind=blinds.find(d=>side===curtainSide(d))
          if(blind){
            bar(c,tall-.019,-sgn*(depth+.072),gap+.14,.044,.16,metal)
            for(const dir of [-1,1]){
              const panel=new T.Group();part.add(panel)
              panel.userData.deviceId=blind.id
              panel.position.set(c+dir*gap/2,0,0)
              fold(panel,dir,gap*.501,tall,-sgn*(depth+.108),blind,updaters,palette)
            }
          }
        }else if(!both)doorway(part,c,gap,offset,sgn,tall,depth,updaters,wood)
        if(!window&&!both){
          for(const x of [a,b])bar(x,tall/2,offset,.064,tall+.05,depth+.02,'#956e4d')
          bar(c,.009,offset,gap,.02,depth+.02,taupe)
        }
      }else chunk(l,h)
      updaters.push(({dx,dz,focus,top,indoor})=>{
        const face=(ns?dz:dx)*sgn
        const cut=clamp((face+.03)*5,0,1)
        part.scale.y=indoor?(height+.005)/tall:top?.11:linked?(focus?(1-.8*cut)*1.55:.79):(1-.83*cut)
      })
    }
  }
}

function hardware(group,r,dev,updaters,temperature){
  const anchors=[]
  const lightColor=temperature?'#ffca78':'#bee6ff'
  const tv=group.getObjectByName('tv')
  if(tv){
    tv.material.roughness=.83
    tv.material.emissiveIntensity=1.24
    tv.userData.deviceId=dev.find(d=>d.kind==='tv')?.id
  }
  const ledMat=()=>new T.MeshBasicMaterial({color:'#a5e685'})
  for(const d of dev){
    const x=(d.u-.5)*r.w,z=(d.v-.5)*r.d
    const y=clamp(d.height,.02,6)
    const anchor=new T.Vector3(r.x+x,y,r.z+z)
    anchors.push({anchor,d})
    if(catalog[d.kind].mount==='ceiling'){
      const updateFixture=ceilingFixture(group,r,d)
      if(d.kind==='light'&&r.type==='living'){
        // The empty centre of an annular lamp is part of its touch target.
        const disk=new T.Mesh(new T.CircleGeometry(clamp(Math.min(r.w,r.d)*.095,.176,.424),32),
          new T.MeshBasicMaterial({colorWrite:false,depthWrite:false,side:T.DoubleSide}))
        disk.rotation.x=pi/2
        disk.position.y=-.081
        group.children.find(o=>o.userData.deviceId===d.id).add(disk)
      }
      updaters.push(view=>updateFixture({...view,focus:view.indoor}))
      continue
    }
    const mount=new T.Group()
    mount.userData.deviceId=d.id
    group.add(mount)
    mount.position.set(x,Math.min(1.42,y),z)
    const side=Math.min(d.u,1-d.u)<Math.min(d.v,1-d.v)
    mount.rotation.y=side?(d.u<.5?pi/2:-pi/2):d.v<.5?0:pi
    const indicator=ledMat()
    if(d.kind==='strip'||d.kind==='night'){
      const w=d.kind==='strip'?(side?r.d:r.w)*.53:.21
      box(mount,0,0,0,w,.021,.026,indicator)
      const halo=new T.MeshBasicMaterial({color:lightColor,transparent:true,depthWrite:false,map:radial('#ffffff','#ffffff00'),blending:T.AdditiveBlending})
      plane(group,x,.048,z,side?1.18:w*1.4,side?w*1.4:1.18,halo)
      if(d.kind==='strip'){
        const wash=new T.MeshBasicMaterial({map:radial('#ffb15a','#ffb15a00'),transparent:true,depthWrite:false,blending:T.AdditiveBlending,side:T.DoubleSide})
        mesh(mount,new T.PlaneGeometry(1.6*w,1.35),wash,0,.17,.028)
        updaters.push(({value,daylight})=>{wash.opacity=value(d)*.008*(1-daylight*.77)})
      }
      updaters.push(({value})=>{halo.opacity=value(d)/100;indicator.color.set(value(d)>0?lightColor:coal)})
    }else{
      if(d.kind==='ac'){
        box(mount,0,0,0,.85,.245,.19,white,true)
        box(mount,0,-.077,.099,.736,.053,.02,coal)
        box(mount,.31,.02,.101,.09,.035,.018,indicator)
        const stream=new T.Group();mount.add(stream)
        const mat=new T.MeshBasicMaterial({color:'#79d3ed',transparent:true,opacity:.6})
        for(const t of [-.21,0,.21]){
          const curve=new T.CatmullRomCurve3([new T.Vector3(t,-.1,.1),new T.Vector3(t,-.24,.45),new T.Vector3(t,-.32,.69),new T.Vector3(t,-.24,.85)])
          mesh(stream,new T.TubeGeometry(curve,10,.011,5,false),mat,0,0,0)
        }
        updaters.push(({value,focus,points})=>{stream.visible=(focus||points)&&value(d)>1})
      }else if(d.kind==='curtain'){
        box(mount,0,0,0,.22,.12,.08,taupe)
        box(mount,0,0,.05,.11,.03,.012,indicator)
      }else if(d.kind==='speaker'||d.kind==='air'){
        mount.position.y=.22
        mesh(mount,new T.CylinderGeometry(.15,.16,.44,24),new T.MeshStandardMaterial({color:d.kind==='speaker'?coal:white}),0,0,0)
        mesh(mount,new T.CylinderGeometry(.138,.138,.025,24),indicator,0,.225,0)
      }else if(['smoke','sensor','leak'].includes(d.kind)){
        mesh(mount,new T.CylinderGeometry(.099,.097,.065,20),new T.MeshStandardMaterial({color:white}),0,0,0)
        mesh(mount,new T.CylinderGeometry(.041,.041,.012,16),indicator,0,.04,0)
      }else{
        const h=d.kind==='lock'?.32:.18
        box(mount,0,0,0,.16,h,.078,coal)
        box(mount,0,h*.24,.041,.085,.034,.01,indicator)
        if(d.kind==='camera')mesh(mount,new T.SphereGeometry(.06),new T.MeshStandardMaterial({color:coal}),0,0,.06)
        if(d.kind==='tv'&&tv)updaters.push(({value})=>{tv.material.emissive.set('#ffffff').multiplyScalar(value(d))})
      }
      updaters.push(({value,points})=>{
        indicator.color.set(value(d)>.2?'#9ce98a':'#7c7a72')
        mount.visible=points||['speaker','air'].includes(d.kind)
        if(points)mount.position.y=y
        else mount.position.y=['speaker','air'].includes(d.kind)?.22:Math.min(1.42,y)
      })
    }
  }
  return anchors
}
export function buildRoom(project,r,furnish){
  const g=new T.Group(),updaters=[],dev=project.devices.filter(d=>d.roomId===r.id)
  g.position.set(r.x,0,r.z)
  box(g,0,-.19,0,r.w,.35,r.d,'#635b4f',true)
  box(g,0,-.09,0,r.w+.003,.16,r.d+.003,'#d3cbbd')
  const floor=new T.MeshStandardMaterial({map:floorMap(r,project.palette),roughness:.49})
  plane(g,0,0,0,r.w,r.d,floor)
  furnish(g,r,project.palette)
  const furniture=g.getObjectByName('furniture')
  if(project.atlas&&furniture){
    furniture.material.map.dispose()
    furniture.material.map=project.atlas
    furniture.material.bumpMap=project.atlas
    furniture.material.bumpScale=.007
    furniture.material.roughness=.64
  }
  g.userData.warm=project.comfort.warm
  const height=project.floors.find(f=>f.id===r.floor).height
  mediaWall(g,dev,updaters,project.palette,height,g.userData.warm)
  shell(g,r,project.rooms.filter(o=>o.floor===r.floor),dev,updaters,height,project.palette)
  interiorFinish(g,r,height,dev,updaters,g.userData.warm)
  const lid=plane(g,0,height+.004,0,r.w-.02,r.d-.02,new T.MeshBasicMaterial({color:'#b9dcca',transparent:true,opacity:.16,depthWrite:false,side:T.DoubleSide}))
  lid.raycast=()=>undefined
  const marks=new T.Group()
  g.add(marks)
  const corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,z])=>new T.Vector3(x*r.w/2,height,z*r.d/2))
  const line=new T.LineLoop(new T.BufferGeometry().setFromPoints(corners),new T.LineBasicMaterial({color:'#6b9280',transparent:true,opacity:.87}))
  marks.add(line)
  const posts=corners.flatMap(a=>[a,new T.Vector3(a.x,0,a.z)])
  const guided=new T.LineSegments(new T.BufferGeometry().setFromPoints(posts),new T.LineDashedMaterial({color:'#5e8571',dashSize:.09,gapSize:.06}))
  guided.computeLineDistances()
  marks.add(guided)
  updaters.push(view=>{marks.visible=lid.visible=view.ceiling})
  const anchors=hardware(g,r,dev,updaters,project.comfort.warm)
  const paints=[]
  g.traverse(o=>{
    const m=o.material
    if(m?.isMeshStandardMaterial)paints.push([m,m.color.clone()])
  })
  const tone=new T.Color()
  const max=(kind,val,fallback=0)=>Math.max(fallback,...dev.filter(d=>d.kind===kind).map(val))
  const tint=new T.Color(project.comfort.warm?'#ffdcaa':'#dbf4ff')
  function refresh(view){
    for(const update of updaters)update(view)
    const lux=(max('light',view.value)+max('pendant',view.value)+max('spot',view.value)*.48+max('strip',view.value)*.43+max('night',view.value)*.74)/100
    const open=dev.some(d=>d.kind==='curtain')?max('curtain',view.value)/100:1
    const shade=view.daylight*(.25+.42*open)
    tone.set('#577abb').multiplyScalar(.21+.34*shade).addScalar(shade)
    tone.add(tint.clone().multiplyScalar(lux*(.78-.46*view.daylight)))
    if(view.indoor)tone.multiplyScalar(.91)
    else if(view.selected)tone.multiplyScalar(1.06)
    for(const [m,c] of paints)m.color.copy(c).multiply(tone)
  }
  return {g,refresh,anchors}
}
