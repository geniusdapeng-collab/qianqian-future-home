import * as T from 'three'
import {track} from './journey.js'

// A jointed, human-scale guide. The head and the follow camera turn towards
// a point ahead while the hips remain on the checked centre line.
export function walker(path){
  const route=track(path)
  const group=new T.Group()
  const body=new T.Group()
  group.add(body)
  const blue=new T.MeshStandardMaterial({color:'#2266e5',roughness:.65})
  const navy=new T.MeshStandardMaterial({color:'#17386e'})
  const porcelain=new T.MeshStandardMaterial({color:'#fff8ef'})
  const mark=new T.MeshBasicMaterial({color:'#2f76dd',transparent:true,opacity:.83})
  const node=(parent,x,y,z)=>{
    const g=new T.Group()
    g.position.set(x,y,z)
    parent.add(g)
    return g
  }
  function mesh(parent,shape,mat,x,y,z){
    const m=new T.Mesh(shape,mat)
    m.position.set(x,y,z)
    m.castShadow=mat!==mark
    parent.add(m)
    return m
  }
  function limb(parent,mat,r,length){
    mesh(parent,new T.CapsuleGeometry(r,length-2*r,5,12),mat,0,-length/2,0)
  }
  const hips=node(body,0,.855,0)
  const chest=node(hips,0,.21,0)
  mesh(chest,new T.CapsuleGeometry(.147,.31,8,18),blue,0,.062,0).scale.set(1.12,1,.82)
  mesh(chest,new T.SphereGeometry(.131,20,16),blue,0,.492,.02).scale.y=1.14
  mesh(chest,new T.CylinderGeometry(.07,.09,.16,14),blue,0,.34,.01)
  mesh(chest,new T.TorusGeometry(.087,.021,6,24),porcelain,0,.34,.008).rotation.x=Math.PI/2
  mesh(chest,new T.CapsuleGeometry(.035,.103,5,12),navy,0,.49,.127).rotation.z=Math.PI/2
  const legs=[-1,1].map(sign=>{
    const hip=node(hips,sign*.081,0,0)
    limb(hip,navy,.077,.452)
    const knee=node(hip,0,-.391,0)
    limb(knee,blue,.064,.432)
    mesh(knee,new T.CapsuleGeometry(.065,.113,6,12),navy,0,-.393,.036).rotation.x=Math.PI/2
    const shoulder=node(chest,sign*.185,.238,0)
    limb(shoulder,blue,.061,.344)
    const elbow=node(shoulder,0,-.284,0)
    limb(elbow,blue,.052,.29)
    mesh(elbow,new T.SphereGeometry(.053,12,10),porcelain,0,-.274,0)
    return {hip,knee,shoulder,elbow,sign}
  })
  const ring=mesh(body,new T.RingGeometry(.305,.343,48),mark,0,.057,0)
  ring.rotation.x=-Math.PI/2
  if(route.length){
    const count=Math.min(450,Math.ceil(route.length/.19))
    const dots=new T.InstancedMesh(new T.CircleGeometry(.041,10),mark,count)
    const matrix=new T.Matrix4().makeRotationX(-Math.PI/2)
    for(let i=0;i<count;i++){
      const point=route.at(route.length*i/count)
      dots.setMatrixAt(i,matrix.setPosition(point.x,.052,point.z))
    }
    group.add(dots)
  }
  function update(t){
    if(!route.length)return null
    const d=t*route.length
    const a=route.at(d-.37),b=route.at(d+.37),pos=route.at(d)
    const heading=Math.atan2(b.x-a.x,b.z-a.z)
    const phase=d*2*Math.PI/1.26
    const weight=Math.min(1,Math.max(0,d*5),Math.max(0,(route.length-d)*5))
    body.position.set(pos.x,.005,pos.z)
    body.rotation.y=heading
    hips.position.y=.854-.037*weight*Math.sin(phase)**2
    chest.rotation.set(.074*weight,Math.cos(phase)*.108*weight,Math.sin(phase)*.035*weight)
    for(const {hip,knee,shoulder,elbow,sign} of legs){
      const stride=Math.sin(phase)*sign*weight
      const lift=Math.max(0,sign*Math.cos(phase))*weight
      hip.rotation.x=-.415*stride-.32*lift
      knee.rotation.x=.063+.68*lift
      shoulder.rotation.x=.34*stride
      elbow.rotation.x=-.31-.13*stride
    }
    // Look through a bend before the body turns, then settle on the room.
    return {pos,heading,ahead:route.at(d+1.65),remaining:route.length-d}
  }
  function dispose(){
    const resources=new Set()
    group.traverse(o=>{
      if(o.isInstancedMesh)resources.add(o)
      if(o.geometry)resources.add(o.geometry)
      if(o.material)resources.add(o.material)
    })
    group.removeFromParent()
    for(const item of resources)item.dispose()
  }
  return {group,update,dispose,length:route.length}
}
