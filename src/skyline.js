import * as T from 'three'

const {clamp,lerp}=T.MathUtils
const stone=0xf8f2e6, shadow=0x495858, oak=0xb88760, turf=0xb3c49a
const leaves=[0x679271,0x90ad79,0x779d80,0x9cb579,0xbac779,0x557f69]

// One static instance buffer per material. Only the house lights and camera change
// during the flight. No address, project name, map service or external texture.
function batch(scene,name,geometry,material,shadows=false){
  const parts=[]
  function add(x,y,z,w,h,d,color,angle=0){
    parts.push({x,y,z,w,h,d,color,angle})
  }
  function finish(){
    const mesh=new T.InstancedMesh(geometry,material,parts.length)
    mesh.name=name
    mesh.castShadow=mesh.receiveShadow=shadows
    const matrix=new T.Matrix4(),size=new T.Vector3(),tint=new T.Color()
    parts.forEach(({x,y,z,w,h,d,color,angle},i)=>{
      matrix.makeRotationX(angle).scale(size.set(w,h,d)).setPosition(x,y,z)
      mesh.setMatrixAt(i,matrix)
      mesh.setColorAt(i,tint.set(color))
    })
    mesh.instanceMatrix.needsUpdate=mesh.instanceColor.needsUpdate=true
    scene.add(mesh)
    parts.length=0
    return mesh
  }
  return {add,finish}
}

const noise=`
  float hash(vec2 p){
    vec3 q=fract(vec3(p.xyx)*vec3(0.1031,0.1030,0.0973));
    q+=dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
  }
`

function skyDome(night,horizon){
  const dome=new T.Mesh(new T.SphereGeometry(700,32,16),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,uniforms:{night,horizon},
    vertexShader:`
      varying vec3 ray;
      void main(){
        ray=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec3 ray;
      uniform float night;
      uniform vec3 horizon;
      ${noise}
      void main(){
        vec3 dir=normalize(ray);
        float t=smoothstep(-.01,.43,dir.y);
        vec3 sky=mix(horizon,mix(vec3(.29,.62,.78),vec3(.002,.009,.034),night),pow(t,.48));
        float sun=distance(dir,normalize(vec3(-.07,.255,-1.)));
        sky+=mix(vec3(.25,.13,.04),vec3(.024,.031,.05),night)*exp(-6.*sun);
        sky+=vec3(1.,.93,.78)*(1.-smoothstep(.023,.025,sun));
        vec2 grid=dir.xy*260.;
        float speck=step(.997,hash(floor(grid)))*(1.-smoothstep(.07,.33,length(fract(grid)-.5)));
        gl_FragColor=vec4(sky+night*speck*.4,1.);
        #include <colorspace_fragment>
      }`
  }))
  dome.name='sky'
  dome.renderOrder=-1
  return dome
}

// The facade shader draws whole window grids on each block. Distant windows
// stay part of a single draw call even in the widest city view.
function surface(night,fragment){
  return new T.ShaderMaterial({
    uniforms:{...T.UniformsUtils.clone(T.UniformsLib.fog),night},fog:true,
    vertexShader:`
      varying vec3 point,tint,face;
      varying vec2 grid,st;
      #include <fog_pars_vertex>
      void main(){
        vec4 world=instanceMatrix*vec4(position,1.);
        vec4 mvPosition=modelViewMatrix*world;
        point=world.xyz;
        tint=instanceColor;
        st=uv;
        face=normal;
        vec3 size=vec3(instanceMatrix[0].x,instanceMatrix[1].y,instanceMatrix[2].z);
        grid=uv*max(vec2(1.),round(vec2(abs(face.x)>.5?size.z:size.x,size.y)/vec2(2.55,3.1)));
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader:`
      varying vec3 point,tint,face;
      varying vec2 grid,st;
      uniform float night;
      #include <fog_pars_fragment>
      ${noise}
      void main(){
        ${fragment}
        gl_FragColor=vec4(color,1.);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`
  })
}

const facade=`
  vec2 cell=abs(fract(grid)-.5);
  float edge=max(cell.x-.39,cell.y-.28);
  float aa=clamp(fwidth(edge),.012,.26);
  float pane=(1.-smoothstep(-aa,aa,edge))*(1.-abs(face.y));
  float id=hash(floor(grid)+round(tint.rg*53.));
  float sun=.6+.4*max(0.,dot(face,vec3(-.56,.78,.43)));
  vec3 wall=tint*sun*mix(vec3(1.),vec3(.041,.102,.158),night);
  vec3 glass=mix(vec3(.16,.25,.28),vec3(.39,.52,.53),id)*sun;
  vec3 lit=mix(vec3(.006,.022,.047),vec3(1.,.55,.19)*(.45+.55*fract(id*27.)),step(.68,id));
  vec3 color=mix(wall,mix(glass,lit,night),pane);
`

const water=`
  vec3 view=normalize(cameraPosition-point);
  float wave=hash(floor(point.xz*vec2(.8,6.)));
  float stripe=point.x-view.x*(point.z-24.)/max(.24,abs(view.z))+wave*1.8;
  float nearBank=min(abs(point.z-24.),abs(point.z-61.));
  float light=pow(.5+.5*cos(stripe*.5236),16.)*wave*wave*exp(-nearBank*.14);
  float ripple=hash(floor(point.xz*vec2(.4,3.)+wave*.5));
  float sheen=pow(1.-abs(view.y),2.);
  vec3 day=mix(vec3(.085,.34,.37),vec3(.51,.77,.77),sheen+.17*ripple);
  vec3 dark=mix(vec3(.003,.023,.055),vec3(.016,.11,.16),sheen+.18*ripple);
  vec3 color=mix(day,dark,night)+mix(vec3(.14),vec3(.68,.29,.06),night)*light;
`

const glass=`
  float along=abs(face.x)>.5?point.z:point.x;
  float blind=sin(along*23.)*.5+.5;
  float curtains=smoothstep(.20,.29,abs(fract(along*.33)-.5));
  float frame=smoothstep(0.,.13,st.y)*smoothstep(0.,.16,1.-st.y);
  float shine=pow(1.-abs(dot(normalize(cameraPosition-point),face)),3.);
  vec3 color=tint*(.44+.41*st.y+.22*frame);
  color+=mix(vec3(.18,.14,.095),vec3(.035,.022,.012),night)*blind*curtains;
  color+=mix(vec3(.19,.31,.34),vec3(.018,.041,.06),night)*shine;
`

// A soft, camera-facing halo per lamp keeps the night pass independent
// of the number of lights and avoids an extra full-screen render target.
function haloMaterial(){
  return new T.ShaderMaterial({
    transparent:true,blending:T.AdditiveBlending,depthWrite:false,
    vertexShader:`
      varying vec2 st;
      void main(){
        st=uv-.5;
        vec4 v=modelViewMatrix*instanceMatrix[3];
        v.xy+=position.xy*instanceMatrix[0].x;
        v.z+=.18;
        gl_Position=projectionMatrix*v;
      }`,
    fragmentShader:`
      varying vec2 st;
      void main(){
        float power=pow(max(0.,1.-length(st)*2.),3.);
        gl_FragColor=vec4(1.,.48,.13,power*.68);
        #include <colorspace_fragment>
      }`
  })
}

function district({block,building,waterway,tree,random,beacon,light}){
  // Two promenades, a canal and low, arched pedestrian bridges.
  block(0,-2,-253,1100,4,554,0x999f9d)
  block(0,-2,336,1100,4,550,0x999f9d)
  waterway(0,-1.2,42.5,1100,.1,37,0xffffff)
  for(const z of [23,62]){
    block(0,.1,z,700,.24,2,stone)
    // Leave gaps at the bridge landings.
    for(let x=-340;x<340;x+=80)block(x,.52,z,73,.08,.14,shadow)
    for(let x=-168;x<=168;x+=3){
      if(Math.abs(x-20-80*Math.round((x-20)/80))<3.4)continue
      block(x,.36,z,.06,.45,.07,shadow)
      if(x%12===0)beacon(x,z,2.9)
    }
  }
  for(const x of [-140,-60,20,100,180]){
    block(x,.03,42.5,6.7,.28,41,0xb7bcb9)
    for(const side of [-1,1]){
      const rail=x+side*3.25
      block(rail,.57,42.5,.14,.83,41,stone)
      block(rail,.83,42.5,.17,.12,41,oak)
      light(rail,1,42.5,.16,.09,41,0xffd286)
      const arc=t=>.2+6.4*Math.sin(Math.PI*t)
      for(let k=0;k<24;k++){
        const y=arc(k/24),rise=arc((k+1)/24)-y
        block(rail,y+rise/2,24.5+(k+.5)*1.5,.32,.34,Math.hypot(1.5,rise)+.09,stone,-Math.atan2(rise,1.5))
        if(k>0){
          beacon(rail,24.5+k*1.5,y+.19,false)
        }
        if(k%2===0&&k>0){
          block(rail,y/2,24.5+k*1.5,.06,y,.06,shadow)
        }
      }
    }
  }
  // A low apron around the river leaves the approach to the house clear.
  for(let row=-9;row<=9;row++)for(let column=-9;column<=9;column++){
    const x=column*40,z=row*38+(row>0?47:0),radius=Math.hypot(x,z)
    if(radius>378)continue
    if(radius<180){
      block(x,.07,z,34,.18,32,0xd9d7ca)
      block(x,.15,z,31,.12,29,turf)
      for(let i=-2;i<=2;i++){
        block(x+i*6,.025,z+19,3,.02,.11,stone)
        block(x+20,.025,z+i*6,.11,.02,3,stone)
        if(radius>0){
          tree(x+i*6.4,z+13.6,3+random()*2)
          tree(x-14,z+i*6,3+random()*2)
        }
      }
      for(const i of [-1,1]){
        beacon(x+i*12,z-15,3.1)
        if(radius>0)tree(x+i*11,z-12,4.8)
      }
    }
    if(!radius)continue
    const park=radius<70&&column===0||random()<.11&&radius<160
    if(park){
      for(let i=0;i<16;i++)tree(x+random()*22-11,z+random()*20-10,3+random()*3)
      continue
    }
    const height=radius<75?2:radius<155?2+Math.floor(random()*3):4+Math.floor(15*random())
    const w=14+random()*9,d=10+random()*7,h=height*3.1
    const color=[0xebe5d7,0xd4d9d6,0xf9f5e9,0xa4b9bc][Math.floor(random()*4)]
    building(x,h/2+.2,z,w,h,d,color)
    block(x,h+.35,z,w+.68,.32,d+.68,stone)
    block(x+w*.15,h+.98,z,w*.38,1.35,d*.46,0xc9c8bc)
    if(radius<175){
      for(let i=1;i<height;i++)block(x,.2+i*3.1,z,w+.55,.19,d+.63,stone)
      block(x-w*.24,h*.5,z,w*.09,h+1,d+.8,0xcac4b9)
      if((row+column)%3!==0){
        building(x+w*.25,h*.37,z+d*.5,w*.45,h*.71,5,color)
        block(x+w*.25,h*.73,z+d*.5,w*.48,.34,5.4,stone)
      }
      for(let i=0;i<4;i++)block(x+6*i-8,.56,z-11,3.8,.78,1.2,leaves[1])
    }else if(height>12){
      const crown=2+random()*5
      block(x,h+crown/2,z,w*.83,crown,d*.85,color)
      block(x,h+crown,z,w*.87,.31,d*.89,stone)
    }
  }
}

// The pavilion follows the actual level order and heights, with glazed corners,
// recessed wood screens, planted balconies and a pergola on the roof.
function home({block,crown,tree,beacon,glazing,waterway},floors){
  block(0,.55,-14,30,.64,.44,leaves[0])
  block(-9.2,.55,14,11.6,.64,.44,leaves[0])
  block(7.3,.55,14,15.4,.64,.44,leaves[0])
  for(const side of [-1,1]){
    block(side*14.5,.66,0,.58,.9,28,leaves[2])
    for(let i=-2;i<=2;i++)tree(side*(11.7+(i%2)*1.2),i*5.3,3.6+Math.abs(i)*.43,true)
    tree(side*5.6,-10,4.8,true)
  }
  block(-1.9,.34,10.1,2.8,.27,9.65,0x9a8c7b)
  for(let i=0;i<11;i++)block(-1.9,.5,5.9+i*.9,2.5,.12,.78,stone)
  for(let i=0;i<4;i++){
    block(-8+i*1.23,.47,7.2,1.18,.56,.57,leaves[2])
    beacon(-3.5,6.5+i*2,.97)
    beacon(-.35,6.5+i*2,.97)
  }
  block(4.8,.34,9,8.8,.28,5.8,stone)
  waterway(4.8,.48,9,8.15,.03,5.2,0xffffff)
  for(let i=0;i<2;i++){
    const x=-6.25+i*1.5
    block(x,.51,10.25,1.19,.2,2.78,oak)
    block(x,.67,10.25,1.12,.16,2.72,stone)
    block(x,.86,9.19,1.12,.27,.54,0xceb290)
  }
  block(-5,.47,5.8,7,.35,2.3,oak)
  block(0,.37,0,15.1,.45,10.6,0xa9a391)
  const levels=[]
  let base=.58
  for(const {id,height} of floors){
    const middle=base+height/2
    levels.push({id,base,height})
    block(0,base+.14,0,15.5,.28,10.75,stone)
    block(0,base+.33,0,14.6,.15,10.14,shadow)
    block(0,middle,0,13.25,height,8.55,shadow)
    glazing(0,middle+.1,0,13.39,height-.64,8.69,0xffffff)
    for(const side of [-1,1]){
      for(let i=-5;i<=5;i++)block(1.3*i,middle,side*4.38,.075,height,.1,shadow)
      for(let i=-3;i<=3;i++)block(side*6.73,middle,1.38*i,.1,height,.067,shadow)
      block(side*7.18,middle,side*4.72,.36,height,.32,stone)
      block(side*6.93,middle,-1.9,.62,height,3.88,stone)
      block(side*3.8,middle,side*4.61,2.15,height,.69,stone)
      block(-side*4.8,middle,side*4.71,2.5,height,.42,0x76513e)
      for(let i=0;i<14;i++)block(side*(i*.18-6),middle,side*4.98,.083,height,.17,oak)
      block(.94*side,base+.62,side*5.11,2,.52,.43,0xb39a7e)
      for(let i=0;i<8;i++)crown(side*(.1+.24*i),base+.98,side*5.1,.4,.38+(i%3)*.1,.39,leaves[i%5])
      if(levels.length>1){
        block(0,base+1.23,side*5.14,14.45,.066,.063,shadow)
        block(side*7.17,base+1.23,0,.063,.066,10.3,shadow)
        for(let i=-4;i<=4;i++)block(i*1.7,base+.76,side*5.14,.045,.92,.045,shadow)
        for(let i=-3;i<=3;i++)block(side*7.17,base+.76,i*1.55,.045,.92,.045,shadow)
      }
    }
    if(levels.length===1){
      block(-1.9,middle,4.46,1.56,height,.21,oak)
      block(-1.5,middle,4.59,.055,height*.36,.08,stone)
    }
    base+=height
  }
  block(0,base-.09,0,15.95,.18,10.93,oak)
  block(0,base+.13,0,16.04,.28,11,stone)
  block(0,base+.28,0,14.89,.06,10.05,0xc2c1af)
  block(-2.85,base+.33,-.1,7,.1,9,0xb9916c)
  for(const i of [-1,1]){
    block(i*7.43,base+.47,0,.28,.49,10.5,stone)
    block(0,base+.47,i*5.11,15.1,.5,.28,stone)
    block(5.4,base+.56,i*2.1,2.8,.54,3.64,leaves[1])
    for(let j=0;j<7;j++)crown(5.7+.52*Math.cos(j),base+.92,i*(.75+.44*j),1.3,.68,1.25,leaves[j%5])
    block(-2.7+i*1.7,base+.79,-1.85,.86,.64,2.68,stone)
    block(-2.7+i*2.02,base+1.21,-1.85,.23,.73,2.68,stone)
    for(const j of [-1,1])block(-2.7+i*2.88,base+1.45,-1.85+j*1.84,.19,2.24,.19,oak)
  }
  for(let i=0;i<16;i++)block(-5.8+i*.41,base+2.56,-1.85,.21,.16,4.22,oak)
  block(-2.7,base+.82,-1.85,.99,.86,1.92,oak)
  return levels
}

export function makeSkyline(p){
  if(!Array.isArray(p?.floors)||!p.floors.length||p.floors.some(f=>!Number.isFinite(f?.height)||f.height<=1))
    throw Error('城区示意需要有效的楼层与层高')
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(48,1,.15,800)
  const night={value:0}
  scene.fog=new T.Fog(0xfff1de,55,380)
  const sky=skyDome(night,{value:scene.fog.color})
  const sun=new T.DirectionalLight(0xfff0cf,2.8)
  const ambient=new T.HemisphereLight(0xf1f8ff,0xffe7d6,1.8)
  sun.position.set(-58,88,46)
  sun.castShadow=true
  sun.shadow.mapSize.set(2048,2048)
  Object.assign(sun.shadow.camera,{top:66,right:66,bottom:-66,left:-66,near:1,far:225})
  Object.assign(sun.shadow,{normalBias:.04,bias:-.0002,radius:3,autoUpdate:false,needsUpdate:true})
  scene.add(sky,sun,ambient)
  const box=new T.BoxGeometry(),solid=new T.MeshLambertMaterial()
  const blocks=batch(scene,'landscape',box,solid,true)
  const plants=batch(scene,'trees',new T.IcosahedronGeometry(.5,1),solid,true)
  const towers=batch(scene,'neighborhood',box,surface(night,facade),true)
  const river=batch(scene,'river',box,surface(night,water))
  const lamps=batch(scene,'lamps',box,new T.MeshBasicMaterial())
  const halos=batch(scene,'halos',new T.PlaneGeometry(),haloMaterial())
  const panes=batch(scene,'windows',box,surface(night,glass))
  const block=blocks.add,crown=plants.add
  // Use the studio's material sampler with a local seed. Layer count can
  // vary the district without including any project or customer identifier.
  let seed=483+p.floors.length
  function random(){
    seed=seed*48271%2147483647
    return seed/2147483647
  }
  function tree(x,z,h,detail=false){
    block(x,h*.29,z,h*.049,h*.58,h*.049,0x82654c)
    const type=Math.floor(random()*leaves.length)
    crown(x,h*.7,z,.65*h,.8*h,.62*h,leaves[type],random()*.36)
    if(detail)for(let i=0;i<6;i++){
      const a=i*1.047
      crown(x+Math.sin(a)*h*.24,(.56+random()*.31)*h,z+Math.cos(a)*h*.23,
        .38*h,.45*h,.35*h,leaves[(i+type)%leaves.length],random()*.9)
    }
  }
  function beacon(x,z,y,post=true){
    if(post){
      block(x,y/2,z,.09,y,.09,shadow)
      block(x,y,z,.225,.23,.225,stone)
      block(x,y+.165,z,.32,.06,.32,shadow)
    }
    lamps.add(x,y,z,.28,.27,.28,0xffd68a)
    const size=post?Math.min(4.5,y*1.8):2.6
    halos.add(x,y,z,size,size,1,0xffffff)
  }
  const context={block,crown,tree,random,beacon,building:towers.add,waterway:river.add,glazing:panes.add,light:lamps.add}
  district(context)
  const levels=home(context,p.floors)
  blocks.finish()
  plants.finish()
  towers.finish()
  river.finish()
  const lights=lamps.finish(),glow=halos.finish(),windows=panes.finish()
  // A pair of luminous slab edges brackets the selected storey on all four sides.
  const trim=new T.MeshBasicMaterial()
  const edge=new T.Mesh(box,trim),top=new T.Mesh(box,trim)
  edge.name='sill'
  top.name='lintel'
  scene.add(edge,top)
  const roof=levels.at(-1).base+levels.at(-1).height
  function update({width,height,progress=0,night:dark=false,floor,yaw=0,pitch=0,zoom=1}){
    const t=clamp(progress,0,1),aspect=Math.max(1,width)/Math.max(1,height)
    const current=levels.find(f=>f.id===floor)??levels[0]
    if(night.value!==Number(dark)||current.base!==windows.userData.base){
      windows.userData.base=current.base
      night.value=Number(dark)
      scene.fog.color.set(dark?0x254763:0xede9df)
      sun.color.set(dark?0x92c7e5:0xfff1d7)
      ambient.color.set(dark?0x78b6d9:0xe4f2ff)
      ambient.groundColor.set(dark?0x577592:0xffdfc6)
      sun.intensity=dark?.55:2.83
      ambient.intensity=dark?.49:1.84
      glow.visible=lights.visible=dark
      trim.color.set(dark?0xffdd92:0xf39836)
      const passive=new T.Color(dark?0x395567:0x647e82)
      const active=new T.Color(dark?0xffc16c:0xffd28c)
      levels.forEach((level,i)=>windows.setColorAt(i,level===current?active:passive))
      windows.instanceColor.needsUpdate=true
      edge.scale.set(15.58,.16,10.82)
      edge.position.y=current.base+.17
      if(current===levels.at(-1))top.scale.set(16.1,.1,11.06)
      else top.scale.set(15.58,.1,10.82)
      top.position.y=current.base+current.height-.16
    }

    const narrow=clamp(1-aspect,0,.7)
    camera.aspect=aspect
    camera.fov=48+38*narrow
    const half=Math.tan(camera.fov*Math.PI/360)
    const near=Math.max(12.8/aspect,roof*.79+6.6)/half+3
    const far=126+68*narrow
    const distance=far*Math.pow(near/far,t)/clamp(zoom,.68,1.55)
    const azimuth=.635-.34*t+yaw
    const elevation=clamp(.263-.06*t+.092*Math.sin(Math.PI*t)+pitch,.14,.88)
    const target=lerp(roof*.42+1,roof*.34+(current.base+current.height/2)*.27,t)
    camera.position.set(Math.sin(azimuth)*Math.cos(elevation),Math.sin(elevation),Math.cos(azimuth)*Math.cos(elevation))
    camera.position.multiplyScalar(distance)
    camera.position.y+=target
    camera.lookAt(0,target,0)
    camera.updateProjectionMatrix()
    sky.position.copy(camera.position)
    scene.fog.near=distance*.72
    scene.fog.far=distance+lerp(296,209,t)
  }
  function dispose(){
    const resources=new Set()
    scene.traverse(obj=>{
      if(obj.geometry)resources.add(obj.geometry)
      if(obj.material)resources.add(obj.material)
      if(obj.isInstancedMesh)resources.add(obj)
      if(obj.shadow)resources.add(obj.shadow)
    })
    for(const item of resources)item.dispose()
    scene.clear()
  }
  return {scene,camera,update,dispose}
}
