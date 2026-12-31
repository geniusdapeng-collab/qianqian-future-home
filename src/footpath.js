import {Matrix4,Vector3} from 'three'
import {extent} from './model.js'
import {partitions} from './partitions.js'

// Metres. A route is for a small figure in the cutaway, where doors are open.
const radius=.18
const {min,max,floor,abs}=Math

// Work from the room's local transform chain, never the exploded elevation.
// Reading position/rotation/scale also works before the first WebGL frame.
function furnitureMask({g,r},grid){
  const mesh=g.getObjectByName('furniture')
  if(!mesh)return
  const {left,top,pitch,width,height,blocked}=grid
  const matrix=new Matrix4(),local=new Matrix4()
  for(let node=mesh;node!==g;node=node.parent){
    matrix.premultiply(node.matrixAutoUpdate?local.compose(node.position,node.quaternion,node.scale):node.matrix)
  }
  const pos=mesh.geometry.getAttribute('position'),index=mesh.geometry.getIndex()
  const vertices=new Float64Array(pos.count*3),v=new Vector3()
  for(let i=0;i<pos.count;i++){
    v.fromBufferAttribute(pos,i).applyMatrix4(matrix)
    vertices[3*i]=(r.x+v.x-left)/pitch
    vertices[3*i+1]=(r.z+v.z-top)/pitch
    vertices[3*i+2]=v.y
  }
  const count=index?.count??pos.count
  for(let k=0;k<count;k+=3){
    const a=3*(index?index.getX(k):k),b=3*(index?index.getX(k+1):k+1),c=3*(index?index.getX(k+2):k+2)
    // Skip rugs, but project tall cabinet tops too: their bases may be flush
    // with the floor, leaving a false "room" inside a hollow mesh otherwise.
    if(max(vertices[a+2],vertices[b+2],vertices[c+2])<=.04)continue
    const x=vertices[a],z=vertices[a+1],u=vertices[b],w=vertices[b+1],s=vertices[c],t=vertices[c+1]
    const x0=max(0,floor(min(x,u,s))),x1=min(width-1,floor(max(x,u,s)))
    const z0=max(0,floor(min(z,w,t))),z1=min(height-1,floor(max(z,w,t)))
    // Test a square against the three edge half-planes. This includes the
    // interior of large table tops even when no vertices land in that cell.
    const sign=(u-x)*(t-z)>=(w-z)*(s-x)?1:-1
    const ax=(z-w)*sign,az=(u-x)*sign,bx=(w-t)*sign,bz=(s-u)*sign,cx=(t-z)*sign,cz=(x-s)*sign
    const da=ax*x+az*z-max(ax,0)-max(az,0)
    const db=bx*u+bz*w-max(bx,0)-max(bz,0)
    const dc=cx*s+cz*t-max(cx,0)-max(cz,0)
    for(let j=z0;j<=z1;j++)for(let i=x0;i<=x1;i++){
      const id=j*width+i
      if(!blocked[id]&&ax*i+az*j>=da&&bx*i+bz*j>=db&&cx*i+cz*j>=dc)blocked[id]=1
    }
  }
}

function floorGrid(views){
  const rooms=views.map(v=>v.r),bounds=extent(rooms)
  // Bound memory on widely spaced manual plans, independent of the display.
  const pitch=max(.04,Math.sqrt(bounds.w*bounds.d/600000))
  const left=bounds.x1-2*pitch,top=bounds.z1-2*pitch
  const width=Math.ceil(bounds.w/pitch)+4,height=Math.ceil(bounds.d/pitch)+4
  const size=width*height,owner=new Uint8Array(size),blocked=new Uint8Array(size)
  const grid={left,top,pitch,width,height,blocked,owner,rooms}
  function paint(layer,n,x0,z0,x1,z1){
    const a=max(0,floor((x0-left)/pitch)),b=min(width,floor((x1-left)/pitch)+1)
    const u=max(0,floor((z0-top)/pitch)),v=min(height,floor((z1-top)/pitch)+1)
    for(let j=u;j<v;j++)layer.fill(n,j*width+a,j*width+b)
  }
  for(const [i,v] of views.entries()){
    const {x,z,w,d}=v.r
    paint(owner,i+1,x-w/2,z-d/2,x+w/2,z+d/2)
    for(const side of 'NSWE'){
      const ns='NS'.includes(side),sign='NW'.includes(side)?-1:1
      const edge=(ns?z:x)+sign*(ns?d:w)/2
      for(const {l,h,other,door,both,c,gap} of partitions(v.r,rooms,side)){
        const depth=other ? .09 : .16
        const inner=edge-sign*depth
        function wall(lo,hi){
          if(hi<=lo)return
          if(ns)paint(blocked,1,x+lo,min(edge,inner),x+hi,max(edge,inner))
          else paint(blocked,1,min(edge,inner),z+lo,max(edge,inner),z+hi)
        }
        if(!door)wall(l,h)
        else{
          const trim=both?0:.032
          const a=c-gap/2+trim,b=c+gap/2-trim
          wall(l,a);wall(b,h)
          // The renderer joins walls within a small registration tolerance.
          // Only the shared opening may span that seam.
          if(ns)paint(owner,i+1,x+a,edge-.055,x+b,edge+.055)
          else paint(owner,i+1,edge-.055,z+a,edge+.055,z+b)
        }
      }
    }
    furnitureMask(v,grid)
  }
  for(let i=0;i<size;i++)if(!owner[i])blocked[i]=1
  return grid
}

// Measure clearance between entire cells, so a centre-to-centre shortcut is
// safe anywhere in the cells it traverses. Cap at the preferred stopping space.
function clearance({width,height,blocked,pitch}){
  const cap=Math.ceil(.55/pitch)+1
  const horizontal=new Uint8Array(blocked.length),free=new Uint8Array(blocked.length)
  for(let row=0;row<blocked.length;row+=width){
    let n=cap
    for(let i=row;i<row+width;i++)horizontal[i]=n=blocked[i]?0:min(n+1,cap)
    n=cap
    for(let i=row+width-1;i>=row;i--){
      n=blocked[i]?0:min(n+1,cap)
      horizontal[i]=max(0,min(n,horizontal[i])-1)
    }
  }
  const limit=(radius/pitch)**2
  for(let i=0;i<blocked.length;i++){
    let d=horizontal[i]**2
    if(d<limit)continue
    const row=floor(i/width)
    for(let j=1;j<=cap&&(j-1)**2<d;j++){
      const dx=min(row>=j?horizontal[i-j*width]:0,row+j<height?horizontal[i+j*width]:0)
      d=min(d,dx*dx+(j-1)**2)
    }
    if(d>=limit)free[i]=Math.round(100*pitch*Math.sqrt(d))
  }
  return free
}

// Visit every crossed grid cell. A diagonal through a shared corner also
// requires both adjacent cells to be clear.
function visible(a,b,width,free){
  const dx=b%width-a%width,dz=floor(b/width)-floor(a/width)
  const sx=Math.sign(dx),sz=Math.sign(dz)*width
  const w=abs(dx),h=abs(dz)
  let error=h-w
  while(a!==b){
    if(error===0&&(!free[a+sx]||!free[a+sz]))return false
    const right=error<=0,down=error>=0
    if(right){a+=sx;error+=2*h}
    if(down){a+=sz;error-=2*w}
    if(!free[a])return false
  }
  return true
}

// Soften the corners left by straight-line pruning. Keep the exact stopping
// positions, and retain a tight turn if even the smaller arc clips a wall.
function soften(route,stops,grid,free){
  const {width,left,top,pitch}=grid
  const points=route.map(id=>({x:left+(id%width+.5)*pitch,z:top+(floor(id/width)+.5)*pitch}))
  const path=[points[0]]
  function clear(a,b){
    const x0=floor((min(a.x,b.x)-left)/pitch),x1=floor((max(a.x,b.x)-left)/pitch)
    const z0=floor((min(a.z,b.z)-top)/pitch),z1=floor((max(a.z,b.z)-top)/pitch)
    for(let z=z0;z<=z1;z++)for(let x=x0;x<=x1;x++)if(!free[z*width+x])return false
    return true
  }
  for(let i=1;i<points.length-1;i++){
    const a=points[i-1],b=points[i],c=points[i+1]
    const ab=Math.hypot(a.x-b.x,a.z-b.z),bc=Math.hypot(c.x-b.x,c.z-b.z)
    let cut=stops.has(route[i])?0:min(.32,.4*ab,.4*bc)
    let arc
    while(cut>.045){
      const trial=[]
      for(let j=0;j<=6;j++){
        const t=j/6,u=(1-t)**2*cut/ab,v=t*t*cut/bc
        trial.push({x:b.x+(a.x-b.x)*u+(c.x-b.x)*v,z:b.z+(a.z-b.z)*u+(c.z-b.z)*v})
      }
      if(trial.every((p,j)=>!j||clear(trial[j-1],p))){arc=trial;break}
      cut*=.5
    }
    if(arc)path.push(...arc)
    else path.push(b)
  }
  path.push(points.at(-1))
  return path
}

export function planWalk(views,startId,stopIds=[]){
  const targets=[...new Set(stopIds)].filter(id=>id!==startId)
  const empty={path:[],reached:[],missed:targets}
  const start=views.find(v=>v.r.id===startId)
  if(!start)return empty
  const layer=views.filter(v=>v.r.floor===start.r.floor)
  const grid=floorGrid(layer)
  const {owner,width,pitch,left,top,rooms}=grid
  const free=clearance(grid)
  const roomNo=rooms.findIndex(r=>r.id===startId)+1
  const queue=new Int32Array(free.length),previous=new Int32Array(free.length)
  const steps=[1,-1,width,-width]
  function visit(from,to,onlyRoom){
    previous[from]=-1
    queue[0]=from
    let tail=1
    for(let head=0;head<tail;head++){
      const id=queue[head]
      if(id===to)break
      for(const offset of steps){
        const next=id+offset
        if(!free[next]||previous[next]||(onlyRoom&&owner[next]!==roomNo))continue
        previous[next]=id
        queue[tail++]=next
      }
    }
    return tail
  }
  const x=id=>left+(id%width+.5)*pitch
  const z=id=>top+(floor(id/width)+.5)*pitch
  // Furniture can split a nominal room in two. Start in the component that
  // can actually reach the most requested stops, then prefer more open space.
  let best,score=0
  for(let i=0;i<owner.length;i++){
    if(owner[i]!==roomNo||!free[i]||previous[i])continue
    const count=visit(i)
    if(count<2)continue
    const stops=new Map()
    for(let j=0;j<count;j++){
      const id=queue[j],r=rooms[owner[id]-1]
      const u=(x(id)-r.x)/r.w,v=(z(id)-r.z)/r.d
      if((.5-abs(u))*r.w<radius||(.5-abs(v))*r.d<radius)continue
      const cost=abs(abs(u)-.28)+abs(abs(v)-.29)+max(0,43-free[id])*.014-v*.12
      if(!stops.has(r.id)||stops.get(r.id).cost>cost)stops.set(r.id,{id,cost})
    }
    if(!stops.has(startId))continue
    const rank=count+targets.filter(id=>stops.has(id)).length*free.length
    if(rank>score){score=rank;best=stops}
  }
  if(!best)return empty
  const reached=[startId,...targets.filter(id=>best.has(id))]
  const missed=targets.filter(id=>!best.has(id))
  let here=best.get(startId).id
  const route=[here]
  function append(to){
    const reverse=[]
    for(let id=to;id!==here;id=previous[id])reverse.push(id)
    for(let k=reverse.length-1;k>=0;k--){
      if(visible(here,to,width,free))k=0
      else while(k>0&&visible(here,reverse[k-1],width,free))k--
      here=reverse[k]
      route.push(here)
    }
  }
  for(const id of reached.slice(1)){
    const to=best.get(id).id
    previous.fill(0)
    visit(here,to)
    if(!previous[to])return empty
    append(to)
  }
  if(route.length===1){
    previous.fill(0)
    const count=visit(here,undefined,true)
    let end=here,longest=.35
    for(let i=1;i<count;i++){
      const id=queue[i]
      const distance=Math.hypot(x(here)-x(id),z(here)-z(id))
      const rank=distance-max(0,44-free[id])*.012
      if(rank>longest){longest=rank;end=id}
    }
    if(end===here)return empty
    append(end)
  }
  const stops=new Set(reached.map(id=>best.get(id).id))
  return {path:soften(route,stops,grid,free),reached,missed}
}
