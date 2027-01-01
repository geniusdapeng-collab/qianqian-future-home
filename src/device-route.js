import {extent} from './model.js'
import {partitions} from './partitions.js'

// Metres. A walk is the centre line of a vertical cylinder. Build one floor
// mask per request so moved props, changed doors and floor lifts take effect.
const radius=.18, heel=.04, head=1.75
const wallDepth=.08, jamb=.032

function layout(views,start){
  const rooms=views.map(v=>v.r).filter(r=>r.floor===start.floor)
  const walls=[],bridges=[],connected=new Set([start])
  for(const r of connected)for(const side of 'NSWE'){
    const horizontal=side==='N'||side==='S'
    const edge=horizontal?r.z+(side==='N'?-.5:.5)*r.d:r.x+(side==='W'?-.5:.5)*r.w
    const offset=horizontal?r.x:r.z
    const strip=(a,b)=>horizontal
      ?[offset+a,edge-wallDepth,offset+b,edge+wallDepth]
      :[edge-wallDepth,offset+a,edge+wallDepth,offset+b]
    for(const s of partitions(r,rooms,side)){
      if(!s.door){
        walls.push(strip(s.l,s.h))
        continue
      }
      connected.add(s.other)
      const a=s.c-s.gap/2,b=s.c+s.gap/2
      bridges.push(strip(a,b))
      if(!s.both)walls.push(strip(s.l,a+jamb),strip(b-jamb,s.h))
    }
  }
  return {connected,walls,bridges}
}

function floorPlan({connected,walls,bridges}){
  const box=extent([...connected])
  // Bound storage for large plans. Padding keeps every searchable cell
  // surrounded by valid array neighbours even along the outside walls.
  const step=Math.max(.026,box.w/3000,box.d/3000,Math.sqrt(box.w*box.d/800000))
  const cols=Math.ceil(box.w/step)+20,rows=Math.ceil(box.d/step)+20
  const left=box.x1-10*step,top=box.z1-10*step
  const col=x=>(x-left)/step,row=z=>(z-top)/step
  const point=i=>({x:left+(i%cols+.5)*step,z:top+(Math.floor(i/cols)+.5)*step})
  const solid=new Uint8Array(rows*cols).fill(1)
  function paint(value,x1,z1,x2,z2){
    const from=Math.floor(col(x1)),to=Math.floor(col(x2))+1
    for(let j=Math.floor(row(z1));j<=Math.floor(row(z2));j++)solid.fill(value,j*cols+from,j*cols+to)
  }
  for(const r of connected)paint(0,r.x-r.w/2,r.z-r.d/2,r.x+r.w/2,r.z+r.d/2)
  for(const bridge of bridges)paint(0,...bridge)
  for(const wall of walls)paint(1,...wall)
  return {cols,rows,step,col,row,point,solid}
}

// Cover the projection of a triangle one horizontal strip at a time.
// In each strip the extreme x coordinates occur on its two boundaries
// or at a vertex. This also handles vertical faces projecting to a line.
function cover(grid,ax,az,bx,bz,cx,cz){
  const {solid,cols,rows}=grid
  const x1=Math.max(0,Math.floor(Math.min(ax,bx,cx))),x2=Math.min(cols-1,Math.floor(Math.max(ax,bx,cx)))
  const z1=Math.max(0,Math.floor(Math.min(az,bz,cz))),z2=Math.min(rows-1,Math.floor(Math.max(az,bz,cz)))
  if(x1>x2||z1>z2)return
  if(x1===x2||z1===z2){
    for(let z=z1;z<=z2;z++)solid.fill(1,z*cols+x1,z*cols+x2+1)
    return
  }
  if(az>bz){[az,bz]=[bz,az];[ax,bx]=[bx,ax]}
  if(bz>cz){[bz,cz]=[cz,bz];[bx,cx]=[cx,bx]}
  if(az>bz){[az,bz]=[bz,az];[ax,bx]=[bx,ax]}
  const slope=(cx-ax)/(cz-az)
  const before=bz===az?0:(bx-ax)/(bz-az),after=bz===cz?0:(cx-bx)/(cz-bz)
  for(let j=z1;j<=z2;j++){
    const lo=Math.max(j,az),hi=Math.min(j+1,cz)
    const a=ax+(lo-az)*slope,b=ax+(hi-az)*slope
    const u=bx+(lo-bz)*(lo<bz?before:after)
    const v=bx+(hi-bz)*(hi<bz?before:after)
    const k=lo<=bz&&bz<=hi?bx:u
    const low=Math.max(x1,Math.floor(Math.min(a,b,u,v,k)))
    const high=Math.min(x2,Math.floor(Math.max(a,b,u,v,k)))
    solid.fill(1,j*cols+low,j*cols+high+1)
  }
}

// A floor-to-ceiling cabinet can have both caps outside the walking height.
// Slice the body at waist level, pairing intersections on each scan line so
// that starting a walk inside such a closed solid is impossible.
function section(cuts,rows,ax,az,bx,bz){
  if(az>bz){[az,bz]=[bz,az];[ax,bx]=[bx,ax]}
  const first=Math.max(0,Math.ceil(az-.5)),last=Math.min(rows,Math.ceil(bz-.5))
  for(let j=first;j<last;j++){
    const x=ax+(bx-ax)*(j+.5-az)/(bz-az)
    const line=cuts[j]??=[]
    line.push(x)
  }
}

function project(grid,mesh,ground){
  const {col,row,rows,cols,solid}=grid
  const {index,attributes:{position:p}}=mesh.geometry
  if(!p)return
  const x=new Float64Array(p.count),y=new Float64Array(p.count),z=new Float64Array(p.count)
  const m=mesh.matrixWorld.elements
  for(let i=0;i<p.count;i++){
    const a=p.getX(i),b=p.getY(i),c=p.getZ(i)
    x[i]=col(m[0]*a+m[4]*b+m[8]*c+m[12])
    y[i]=m[1]*a+m[5]*b+m[9]*c+(m[13]-ground)
    z[i]=row(m[2]*a+m[6]*b+m[10]*c+m[14])
  }
  const cuts=[],waist=.95
  const count=index?index.count:p.count
  for(let i=0;i+2<count;i+=3){
    let a=index?index.getX(i):i,b=index?index.getX(i+1):i+1,c=index?index.getX(i+2):i+2
    const bottom=Math.min(y[a],y[b],y[c]),upper=Math.max(y[a],y[b],y[c])
    if(upper<heel||bottom>head)continue
    cover(grid,x[a],z[a],x[b],z[b],x[c],z[c])
    if(bottom>=waist||upper<waist)continue
    // Move the lone vertex on its side of the slice to a.
    if((y[a]<waist)===(y[b]<waist))[a,c]=[c,a]
    else if((y[a]<waist)===(y[c]<waist))[a,b]=[b,a]
    const t=(waist-y[a])/(y[b]-y[a]),u=(waist-y[a])/(y[c]-y[a])
    section(cuts,rows,x[a]+t*(x[b]-x[a]),z[a]+t*(z[b]-z[a]),
      x[a]+u*(x[c]-x[a]),z[a]+u*(z[c]-z[a]))
  }
  for(let j=0;j<cuts.length;j++){
    const line=cuts[j]
    if(!line||line.length%2)continue
    line.sort((a,b)=>a-b)
    for(let k=0;k<line.length;k+=2){
      const left=Math.max(0,Math.floor(line[k])),right=Math.min(cols,Math.ceil(line[k+1]))
      if(right>left)solid.fill(1,j*cols+left,j*cols+right)
    }
  }
}

function obstacles(grid,views){
  for(const {g} of views){
    g.updateMatrixWorld(true)
    function visit(node,prop){
      const inside=prop||node.name==='furniture'||node.name==='furnishing'
      // These overlays move with the display height of the media wall.
      // Do not let a camera change open or close a physical passage.
      const overlay=node.name==='light-pool'||node.name==='light-wash'||node.name==='contact-shadow'
      if(inside&&node.isMesh&&!overlay)project(grid,node,g.matrixWorld.elements[13])
      for(const child of node.children)visit(child,inside)
    }
    visit(g,false)
  }
  // Inflate runs of occupied squares. Distances are between their closest
  // edges, so every point in a retained square has the required clearance.
  const {solid,step,cols,rows}=grid
  const labels=new Int32Array(solid.length)
  const r=radius/step,span=[]
  for(let j=0;j<=Math.floor(r)+1;j++)span.push(1+Math.floor(Math.sqrt(r*r-Math.max(0,j-1)**2)))
  for(let j=0;j<rows;j++)for(let i=0;i<cols;){
    if(!solid[j*cols+i]){i++;continue}
    const first=i
    while(i<cols&&solid[j*cols+i])i++
    for(let k=Math.max(0,j-span.length+1);k<=Math.min(rows-1,j+span.length-1);k++){
      const pad=span[Math.abs(k-j)]
      labels.fill(-1,k*cols+Math.max(0,first-pad),k*cols+Math.min(cols,i+pad))
    }
  }
  return labels
}

function bounds(grid,r,inset=0){
  const {row,col}=grid
  const dx=Math.max(0,r.w/2-inset),dz=Math.max(0,r.d/2-inset)
  return {x1:Math.ceil(col(r.x-dx)-.5),x2:Math.floor(col(r.x+dx)-.5),
    z1:Math.ceil(row(r.z-dz)-.5),z2:Math.floor(row(r.z+dz)-.5)}
}
function inside(i,b,cols){
  const x=i%cols,z=Math.floor(i/cols)
  return x>=b.x1&&x<=b.x2&&z>=b.z1&&z<=b.z2
}

// Label only components accessible from a possible start. A divider can
// split even the starting room. Choose the side serving the most stops.
function stations(grid,labels,rooms,targets,queue){
  const {cols,col,row,step}=grid
  const directions=[1,-1,cols,-cols]
  const areas=[null]
  function flood(seed){
    const key=areas.length
    let n=1
    labels[seed]=key
    queue[0]=seed
    for(let i=0;i<n;i++)for(const d of directions){
      const next=queue[i]+d
      if(labels[next]===0){
        labels[next]=key
        queue[n++]=next
      }
    }
    areas.push({size:n,stops:new Map()})
    return key
  }
  for(const r of rooms){
    const target=targets.get(r.id)
    const device=Number.isFinite(target?.x)&&Number.isFinite(target?.z)
    const goal=device?target:r
    const gx=col(goal.x)-.5,gz=row(goal.z)-.5
    // A threshold does not count as a stop until the body is in the room.
    if(Math.min(r.w,r.d)<radius*2)continue
    const {x1,x2,z1,z2}=bounds(grid,r,radius)
    for(let z=z1;z<=z2;z++)for(let x=x1;x<=x2;x++){
      const i=z*cols+x
      if(labels[i]===0&&r===rooms[0])flood(i)
      const area=areas[labels[i]]
      if(!area)continue
      const edge=radius+Math.min(x-x1,x2-x,z-z1,z2-z)*step
      const dist=Math.sqrt((x-gx)**2+(z-gz)**2)*step
      // Leave space to see a device and prefer standing clear of the door.
      const cost=(device?Math.abs(dist-.4):dist)+2*Math.max(0,.33-edge)
      const best=area.stops.get(r.id)
      if(!best||cost<best.cost)area.stops.set(r.id,{i,cost})
    }
  }
  const startId=rooms[0].id
  const preference=area=>targets.has(startId)?area.stops.get(startId).cost:0
  return areas.slice(1).sort((a,b)=>b.stops.size-a.stops.size||
    preference(a)-preference(b)||b.size-a.size)[0]?.stops
}

// Trace every cell touched by the centre line, including both neighbours
// when it goes exactly through a corner. A diagonal cannot cut a cabinet.
function clear(a,b,cols,labels){
  const dx=b%cols-a%cols,dz=Math.floor(b/cols)-Math.floor(a/cols)
  const sx=Math.sign(dx),sz=Math.sign(dz)*cols
  let across=Math.abs(dz),down=Math.abs(dx)
  while(a!==b){
    if(across===down){
      if(labels[a+sx]<0||labels[a+sz]<0)return false
      a+=sx+sz
      across+=2*Math.abs(dz)
      down+=2*Math.abs(dx)
    }else if(across<down){
      a+=sx
      across+=2*Math.abs(dz)
    }else{
      a+=sz
      down+=2*Math.abs(dx)
    }
    if(labels[a]<0)return false
  }
  return true
}

function journey(grid,labels,queue,stops,start){
  const {cols,point}=grid
  const previous=new Int32Array(labels.length),path=[]
  const directions=[1,-1,cols,-cols]
  function leg(from,to){
    if(to!=null&&clear(from,to,cols,labels)){
      path.push(to)
      return
    }
    // For a single room, start at the far end of its usable floor and
    // finish by the device. Keep this exploration inside that room.
    const room=to==null?bounds(grid,start,radius):null
    previous.fill(-1)
    previous[from]=from
    queue[0]=from
    let n=1
    for(let h=0;h<n&&(room||previous[to]===-1);h++){
      const here=queue[h]
      for(const d of directions){
        const i=here+d
        if(labels[i]<0||previous[i]!==-1)continue
        if(room&&!inside(i,room,cols))continue
        previous[i]=here
        queue[n++]=i
      }
    }
    if(room){
      const inner=bounds(grid,start,.36)
      to=queue[n-1]
      for(let k=n-1;k>0;k--)if(inside(queue[k],inner,cols)){
        to=queue[k]
        break
      }
    }
    const chain=[to]
    while(chain.at(-1)!==from)chain.push(previous[chain.at(-1)])
    if(room)chain.reverse()
    else path.pop()
    // Greedily remove waypoints only after a complete visibility test.
    for(let i=chain.length-1;i>=0;){
      path.push(chain[i])
      if(i===0)break
      let j=0
      while(j<i-1&&!clear(chain[i],chain[j],cols,labels))j++
      i=j
    }
  }
  const nodes=[...stops.values()].map(s=>s.i)
  if(nodes.length===1)leg(nodes[0])
  else{
    path.push(nodes[0])
    for(let i=1;i<nodes.length;i++)leg(nodes[i-1],nodes[i])
  }
  return path.map(point)
}

export function planWalk(views,startId,stopIds=[],targets=new Map()){
  const order=[...new Set(stopIds)].filter(id=>id!==startId)
  const start=views.find(v=>v.r.id===startId)?.r
  const empty={path:[],reached:[],missed:order}
  if(!start)return empty
  const plan=layout(views,start),grid=floorPlan(plan)
  const labels=obstacles(grid,views.filter(v=>v.r.floor===start.floor))
  const byId=new Map([...plan.connected].map(r=>[r.id,r]))
  const rooms=[start,...order.map(id=>byId.get(id)).filter(Boolean)]
  const queue=new Int32Array(labels.length)
  const stops=stations(grid,labels,rooms,targets,queue)
  if(!stops)return empty
  const path=journey(grid,labels,queue,stops,start)
  return {path,reached:[...stops.keys()],missed:order.filter(id=>!stops.has(id))}
}
