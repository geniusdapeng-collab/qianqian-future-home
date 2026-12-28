import {icon, logo} from './icons.js'
import './engine.css'

// The producer owns progress. The display clock, scan and camera never
// advance a stage, schedule a job or infer a completion time.
const steps = [
  ['Scan','校验户型','核对楼层与房间尺寸'],
  ['Box','生成空间','按户型构建三维空间'],
  ['Sofa','布置软装','为各个房间搭配家具与材质'],
  ['Waypoints','连接设备','将智能设备与场景关联'],
  ['Eye','准备预览','准备可交互的全屋方案']
]
const instances = new WeakMap()
const pause = '<svg aria-hidden="true" viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M7 4v12m6-12v12"/></svg>'
const pad = n => String(n).padStart(2,'0')
const clock = t => [t >= 3600 ? pad(Math.floor(t/3600)) : '', pad(Math.floor(t/60)%60), pad(t%60)].filter(Boolean).join(':')
const {min,max,sin,cos,PI,abs} = Math
const tau = 2*PI
const clamp = t => min(1,max(0,t))
const list = value => Array.isArray(value) ? value : []
const positive = v => Number.isFinite(v) && v > 0
const metres = a => Number(a.toFixed(1))

// Work on a small drawing-only copy. Never retain file data, interview
// answers or the project archive in an animation that may run for minutes.
function drawing(project) {
  const floors = new Map()
  const floor = (id, meta = {}) => {
    if (!floors.has(id)) floors.set(id,{
      id, name:String(meta.name || (floors.size+1)+'F'), rooms:[],
      height:positive(meta.height)?meta.height:2.8
    })
    return floors.get(id)
  }
  for (const f of list(project?.floors)) if (f?.id != null) floor(f.id,f)
  const first = floors.keys().next().value ?? 'f1'
  const lookup = new Map()
  let area = 0, rooms = 0
  for (const r of list(project?.rooms)) {
    if (!r || !positive(r.w) || !positive(r.d) || !Number.isFinite(r.x) || !Number.isFinite(r.z)) continue
    const room = {
      x:r.x, z:r.z, w:r.w, d:r.d, type:r.type, points:[],
      left:r.x-r.w/2, right:r.x+r.w/2, back:r.z-r.d/2, front:r.z+r.d/2
    }
    floor(r.floor ?? first).rooms.push(room)
    if (r.id != null) lookup.set(r.id,room)
    area += r.w*r.d
    rooms++
  }
  for (const d of list(project?.devices)) {
    const room = lookup.get(d?.roomId)
    if (!room || !Number.isFinite(d.u) || !Number.isFinite(d.v) || clamp(d.u)!==d.u || clamp(d.v)!==d.v) continue
    room.points.push([room.left+d.u*room.w,room.back+d.v*room.d])
  }
  return {
    title:String(project?.title || '我的未来家'), floors:[...floors.values()], rooms,
    area:positive(project?.area)?metres(project.area):rooms?metres(area):null,
    devices:Array.isArray(project?.devices)?project.devices.length:null
  }
}

function bounds(floors) {
  const rooms = floors.flatMap(f => f.rooms)
  if (!rooms.length) return null
  const l=min(...rooms.map(r=>r.left)), r=max(...rooms.map(r=>r.right))
  const n=min(...rooms.map(r=>r.back)), s=max(...rooms.map(r=>r.front))
  return {l,r,n,s,x:(l+r)/2,z:(n+s)/2,w:r-l,d:s-n}
}

// Orthographic projection of the real room rectangles. The wall cut and
// expanded storey separation are for legibility, not installation heights.
function paint(ctx,width,height,levels,stage,time,still) {
  ctx.clearRect(0,0,width,height)
  const box = bounds(levels)
  if (!box || width<2 || height<2) return
  const small = width<550, count=levels.length
  const yaw=.596+.075*sin(time*.24), pitch=(count===1?.556:.417)+.024*sin(time*.173)
  const a=cos(yaw), b=sin(yaw), slope=sin(pitch), up=cos(pitch)
  const spread = 1.025+.043*sin(time*.572)
  const rises=[]
  let y=0
  for (const f of levels) {
    rises.push(y)
    y+=f.height*spread
  }
  const lift = rises.at(-1)+levels.at(-1).height*.73
  const scale = min(width*(small?.81:.788)/(a*box.w+b*box.d),
    height*(small?.766:.72)/(slope*(b*box.w+a*box.d)+up*lift))
  const cx=width*.492, cy=height*.478+scale*up*lift*.5
  const pos=(x,z,h=0) => [
    cx+scale*(a*(x-box.x)-b*(z-box.z)),
    cy+scale*(slope*(b*(x-box.x)+a*(z-box.z))-up*h)
  ]
  const edge = (x,z,w,d,h=0) => [pos(x,z,h),pos(x+w,z,h),pos(x+w,z+d,h),pos(x,z+d,h)]
  const mark = (path,stroke,weight=1,fill) => {
    ctx.beginPath()
    ctx.moveTo(...path[0])
    for(let k=1;k<path.length;k++)ctx.lineTo(...path[k])
    if (fill) {ctx.closePath();ctx.fillStyle=fill;ctx.fill()}
    if (stroke) {ctx.strokeStyle=stroke;ctx.lineWidth=weight;ctx.stroke()}
  }
  const line=(p,q,c,w=1)=>mark([p,q],c,w)
  function point([x,y],r,c) {
    ctx.beginPath()
    ctx.arc(x,y,r,0,tau)
    ctx.fillStyle=c
    ctx.fill()
  }
  function glow([x,y],r,c) {
    const grad=ctx.createRadialGradient(x,y,0,x,y,r)
    grad.addColorStop(0,c)
    grad.addColorStop(1,'#0000')
    ctx.fillStyle=grad
    ctx.fillRect(x-r,y-r,2*r,2*r)
  }
  function ribbon([x,y],[ex,ey],c,weight){
    const grad=ctx.createLinearGradient(x,y,ex,ey)
    grad.addColorStop(0,'#0000')
    grad.addColorStop(.5,c)
    grad.addColorStop(1,'#0000')
    line([x,y],[ex,ey],grad,weight)
  }
  ctx.lineJoin='round'
  ctx.lineCap='round'
  const unit=max(box.w,box.d)
  const radius=unit*.688
  // A faint, projected construction grid. Draw all rulings as one path.
  ctx.beginPath()
  for(let j=-20;j<=20;j++){
    const t=unit*j/14, range=1.5*unit
    ctx.moveTo(...pos(box.x+t,box.z-range,-.268))
    ctx.lineTo(...pos(box.x+t,box.z+range,-.268))
    ctx.moveTo(...pos(box.x-range,box.z+t,-.268))
    ctx.lineTo(...pos(box.x+range,box.z+t,-.268))
  }
  ctx.lineWidth=.66
  ctx.strokeStyle='#99e6bd19'
  ctx.stroke()
  for (let j=0;j<3;j++) {
    ctx.beginPath()
    const r=radius*scale*[1,1.038,1.25][j]
    ctx.ellipse(cx,cy,r,r*slope,0,0,tau)
    ctx.strokeStyle=j===0?'#9cdec354':'#9cdec325'
    ctx.lineWidth=1
    ctx.stroke()
  }
  for (let j=0;j<120;j++) {
    const theta=tau*j/120
    const u=cos(theta)*radius*scale,v=sin(theta)*radius*scale*slope
    const q=j%10===0?1.062:1.02
    line([cx+u,cy+v],[cx+u*q,cy+v*q],j%10===0?'#daba7fb3':'#9bceaa55',.9)
  }
  for(let j=0;j<3;j++){
    const t=j*tau/3+time*.21
    const r=radius*scale
    const p=[cx+cos(t)*r,cy+sin(t)*r*slope]
    glow(p,14,'#f4cd85df');point(p,1.9,'#ffe1a2')
  }
  // Deterministic microscopic dust. Its density never grows with elapsed time.
  for(let i=0;i<(small?43:96);i++) {
    const x=(i*.61803399%1)*width
    const y=height*(1-((i*.3813+time*(.014+.004*sin(i)))%1))
    ctx.globalAlpha=.16+.31*(1+sin(time*1.2+i*16.6))
    point([x,y],i%7===0?1.3:.69,i%4===0?'#ffdb88':'#b2f1c9')
  }
  ctx.globalAlpha=1
  // Light registration marks vertically connect the exploded floors.
  const base=edge(box.l,box.n,box.w,box.d,-.222)
  const roof=edge(box.l,box.n,box.w,box.d,lift)
  ctx.setLineDash([3,5])
  for(let k=0;k<4;k++)line(base[k],roof[k],'#bcfcd45e',.86)
  ctx.setLineDash([])
  function dimension(p,q,val,side) {
    const len=Math.hypot(p[0]-q[0],p[1]-q[1])
    if(len<68)return
    const theta=Math.atan2(q[1]-p[1],q[0]-p[0])
    ctx.save()
    ctx.translate(...p)
    ctx.rotate(theta)
    const d=(small?12:20)*side
    for(const x of [0,len]){
      line([x,d*.28],[x,d+side*5],'#b5d6bb70',.83)
      point([x,d],1.45,'#dcd9ab')
    }
    const label=val.toFixed(2)+' m'
    ctx.font=(small?10:11)+'px ui-monospace, monospace'
    ctx.textAlign='center'
    ctx.textBaseline='middle'
    ctx.fillStyle='#bedac6'
    const pad=ctx.measureText(label).width/2+7
    line([0,d],[len/2-pad,d],'#afd4b681',.8)
    line([len/2+pad,d],[len,d],'#afd4b681',.8)
    ctx.fillText(label,len/2,d)
    ctx.restore()
  }
  dimension(base[3],base[2],box.w,1)
  dimension(base[2],base[1],box.d,1)

  function symbol(r,floor) {
    // Simplified plan symbols are visual guides, separate from the final
    // model. Remain inside the actual room even on a long or narrow plan.
    if (min(r.w,r.d)*scale<28) return
    const pt=(u,v)=>pos(r.left+u*r.w,r.back+v*r.d,floor+.018)
    const stroke='#b3e8d58b', fill='#a6f4d119'
    const rect=(x,z,w,d)=>mark([pt(x,z),pt(x+w,z),pt(x+w,z+d),pt(x,z+d)],stroke,.86,fill)
    const oval=(x,z,w,d)=>mark(Array.from({length:21},(_,i)=>pt(x+cos(i*tau/20)*w,z+sin(i*tau/20)*d)),stroke,.87,fill)
    if (r.type==='living') {
      rect(.231,.091,.519,.085)
      rect(.175,.641,.62,.221)
      rect(.175,.389,.173,.252)
      for (const x of [.188,.385,.583]) rect(x,.67,.181,.13)
      oval(.543,.427,.119,.106)
      oval(.799,.407,.068,.088)
    } else if (r.type==='bedroom'||r.type==='kids') {
      rect(.241,.163,.518,.645)
      rect(.216,.153,.568,.051)
      for (const x of [.268,.521]) rect(x,.238,.202,.119)
      for (const x of [.11,.79]) rect(x,.191,.101,.11)
      line(pt(.246,.44),pt(.754,.44),stroke)
      rect(.267,.658,.466,.083)
    } else if (r.type==='dining') {
      rect(.244,.344,.512,.312)
      for(const x of [.333,.644])for(const z of [.27,.735])oval(x,z,.069,.054)
      for(const x of [.163,.838])oval(x,.5,.063,.057)
      oval(.5,.5,.055,.062)
    } else if (r.type==='study') {
      rect(.186,.201,.621,.249)
      rect(.428,.219,.15,.066)
      oval(.5,.567,.083,.093)
      rect(.161,.771,.625,.102)
    } else if (r.type==='bath') {
      oval(.312,.478,.162,.282)
      rect(.611,.132,.241,.2)
      oval(.721,.228,.069,.064)
      oval(.72,.718,.1,.089)
    } else if (r.type==='kitchen') {
      rect(.16,.143,.632,.133)
      rect(.16,.276,.192,.48)
      rect(.518,.55,.266,.181)
      for(const x of [.247,.346])oval(x,.208,.026,.025)
    } else if (r.type==='balcony') {
      for(const x of [.312,.516,.71])oval(x,.518,.071,.119)
    }
  }

  const sign=time*.93
  const scan=box.l+box.w*(.5+.486*sin(sign))
  const gain=still?.83:.58+.31*sin(time*1.68)
  for (const [index,level] of levels.entries()) {
    const z0=rises[index]
    const cut=level.height*(stage===0?.286:stage===1?.461:.584)
    const h=cut*(.96+.04*sin(time*1.18+index))
    const top=z0+h
    const ghost=z0+level.height*.758
    const rooms=level.rooms.slice().sort((u,v)=>b*(u.x-v.x)+a*(u.z-v.z))
    for(const r of rooms){
      const pl=edge(r.left,r.back,r.w,r.d,z0)
      const foot=edge(r.left,r.back,r.w,r.d,z0-.16)
      for (const k of [1,2])mark([pl[k],pl[k+1],foot[k+1],foot[k]],'#84dfbda6',.81,k===1?'#2f735f':'#256259')
      const shade=ctx.createLinearGradient(...pl[0],...pl[2])
      shade.addColorStop(0,'#123932eb')
      shade.addColorStop(1,index===count-1?'#1f5c4eee':'#143e39ed')
      mark(pl,'#c9f7d6b8',1.19,shade)
      if (stage>=2) symbol(r,z0)
      if (scan>=r.left && scan<=r.right) {
        const w=min(box.w*.129,r.w*.78)
        ctx.save()
        ctx.beginPath();ctx.moveTo(...pl[0])
        for(const p of pl.slice(1))ctx.lineTo(...p)
        ctx.closePath();ctx.clip()
        const start=pos(scan-w,r.back,z0),end=pos(scan+w,r.back,z0)
        const grad=ctx.createLinearGradient(...start,...end)
        grad.addColorStop(0,'#f8d28d00')
        grad.addColorStop(.5,'#efd5768f')
        grad.addColorStop(1,'#f8d28d00')
        mark(edge(scan-w,r.back,w*2,r.d,z0),null,0,grad)
        ctx.restore()
      }
      const wall=edge(r.left,r.back,r.w,r.d,top)
      // Rear glazing with engraved mullions and a lowered front rim.
      for (const k of [0,3]) {
        const q=(k+1)%4
        const tint=ctx.createLinearGradient(...wall[k],...pl[k])
        tint.addColorStop(0,'#a6f4d44f')
        tint.addColorStop(1,'#4ad3b134')
        mark([pl[k],pl[q],wall[q],wall[k]],'#c1ffe078',.91,tint)
        line(wall[k],wall[q],'#c8ffdf',small?1.08:1.43)
        const n=min(10,Math.floor((k===0?r.w:r.d)*scale/23))
        for(let j=1;j<n;j++){
          const t=j/n
          const x=k===0?r.left+t*r.w:r.left, z=k===0?r.back:r.back+t*r.d
          line(pos(x,z,z0),pos(x,z,top),'#bfe8d449',.77)
        }
      }
      const curb=edge(r.left,r.back,r.w,r.d,z0+h*.146)
      for(const k of [1,2]){
        mark([pl[k],pl[k+1],curb[k+1],curb[k]],'#c2f1ceac',.95,'#5eb39e66')
        line(curb[k],curb[k+1],'#c8f6c6',1.02)
      }
      const outline=edge(r.left,r.back,r.w,r.d,ghost)
      ctx.setLineDash([4,5])
      mark([...outline,outline[0]],'#96f8d356',.81)
      line(wall[0],outline[0],'#acfada54',.87)
      ctx.setLineDash([])
      for(const k of [0,1,3]) point(wall[k],small?1.25:1.65,'#e0ffe2')
      if(stage>=3 && r.points.length){
        const pts=r.points.map(([x,z])=>pos(x,z,z0+.055))
        const target=pts[0]
        for(const [j,p] of pts.entries()){
          if(j){
            line(target,p,'#e7d09870',.89)
            const wave=(time*.45+j*.583)%1
            point([p[0]+(target[0]-p[0])*wave,p[1]+(target[1]-p[1])*wave],1,'#fff5cd')
          }
          glow(p,small?6:10,'#ffb33c99')
          point(p,small?1.65:2.26,'#fbd380')
          point(p,small?.76:1.08,'#fffbe1')
        }
      }
    }
    if (count>1 && level.rooms.length) {
      const tag=bounds([level])
      const p=pos(tag.r,tag.n,z0+.162)
      const tx=min(width-(small?26:41),p[0]+(small?11:21))
      line(p,[tx,p[1]],'#aad2aeae',.83)
      point(p,1.65,'#eece8e')
      ctx.font='500 '+(small?10:12)+'px ui-monospace, monospace'
      ctx.fillStyle='#d8efd2'
      ctx.textBaseline='middle'
      ctx.fillText((index+1)+'F',tx+4,p[1])
    }
    // A thin light sheet intersects actual rooms; empty parts of an irregular
    // floor receive neither a scanning strip nor an invented floor surface.
    for (const r of rooms) if (scan>=r.left && scan<=r.right){
      const q=pos(scan,r.back,z0), p=pos(scan,r.front,z0)
      const u=pos(scan,r.back,ghost),v=pos(scan,r.front,ghost)
      const beam=ctx.createLinearGradient(...q,...u)
      beam.addColorStop(0,'#ffe4a766');beam.addColorStop(1,'#f4cb6720')
      mark([q,p,v,u],'#ffde9094',.9,beam)
      ctx.globalAlpha=gain
      for(const w of [10,5,2])line(q,p,w===2?'#fff4b7':'#fdd57933',w)
      line(u,v,'#ffdf96',1.21)
      for(let j=0;j<8;j++){
        const t=(j*.618+time*.162)%1
        const z=r.back+t*r.d
        const k=(j*.723+time*.361)%1
        const pt=pos(scan,z,z0+k*(ghost-z0))
        point(pt,1.09,'#fff7dc')
        ribbon(pos(scan,z,z0),pos(scan,z,ghost),'#f4c46780',.71)
      }
      ctx.globalAlpha=1
    }
  }
  const beamTop=pos(scan,box.z,lift+.56)
  const beamFoot=pos(scan,box.z,0)
  glow(beamFoot,min(132,scale*2.5),'#ffd08240')
  ribbon(beamFoot,[beamTop[0],0],'#fff5ba80',.92)
}

function markup(preview) {
  return `
    <div class="eng-top">
      ${logo}<span class="eng-divider"></span><b class="eng-name"></b>
      <div class="eng-time"><span>${preview?'已预览':'已用时'}</span><time>00:00</time></div>
      <button class="eng-motion" type="button"></button>
      ${preview?'<button type="button" class="eng-close" title="退出预览" aria-label="退出预览">'+icon('X',18)+'</button>':''}
    </div>
    <div class="eng-layout">
      <div class="eng-scene">
        <div class="eng-plot" role="img">
          <canvas aria-hidden="true"></canvas><span class="eng-empty" hidden></span>
        </div>
        <div class="eng-caption"><i></i>户型蓝图<span class="eng-legend" hidden><i></i>设备点位</span></div>
        <div class="eng-floors" role="group" aria-label="选择蓝图楼层"></div>
      </div>
      <div class="eng-summary">
        <div class="eng-status"><i></i><span>${preview?'动效预览':'正在生成'}</span></div>
        <h1>智能空间生成引擎</h1>
        <div class="eng-stats">${[['area','面积','㎡'],['floors','楼层','层'],['rooms','空间','间'],['devices','设备','台']].map(([key,label,unit])=>
          `<div data-stat="${key}"><small>${label}</small><span><b>—</b><em>${unit}</em></span></div>`).join('')}</div>
        <ol class="eng-steps" aria-label="生成阶段">${steps.map(([glyph,label],i)=>
          `<li><span class="eng-node">${icon(glyph,18)}${icon('Check',16)}</span><span class="eng-step">${label}</span><small>${pad(i+1)}</small>
          ${preview?'<button type="button" data-view="'+i+'" aria-label="预览'+label+'"></button>':''}</li>`).join('')}</ol>
        <div class="eng-readout" role="status" aria-live="polite" aria-atomic="true">
          <div><b class="eng-detail"></b><span class="eng-count"></span></div>
          <div class="eng-track"><i></i></div>
        </div>
        <div class="eng-issue" hidden>
          <div role="alert"></div>
          <div class="eng-actions"><button type="button" data-engine="back">${icon('ArrowLeft',15)}返回编辑</button><button type="button" data-engine="retry">${icon('RotateCcw',15)}重试</button></div>
        </div>
      </div>
    </div>
    <div class="eng-bottom">
      <span class="eng-signal" aria-hidden="true">${Array.from({length:16},(_,i)=>`<i style="--i:${i}"></i>`).join('')}</span>
      <span class="eng-notice">${preview?'选择阶段预览动效 · 不会生成或保存方案':'生成期间请保持页面打开'}</span>
    </div>`
}

// Public API. Accept zero-based stage events from the coordinator. Counts,
// when given, refer to work in the current stage only. A new mount supersedes
// a previous one on the same host without touching siblings in the workbench.
export function mountEngine(container,project,{onRetry,onBack,onClosePreview}={}) {
  if (!container?.append) throw new TypeError('生成引擎需要有效的挂载容器')
  instances.get(container)?.destroy()
  const root=document.createElement('section')
  root.className='fh-engine'
  root.tabIndex=-1
  root.setAttribute('role','dialog')
  root.setAttribute('aria-modal','true')
  root.setAttribute('aria-label','智能空间生成引擎')
  const preview=typeof onClosePreview==='function'
  root.innerHTML=markup(preview)
  const previous=document.activeElement
  container.append(root)
  const $=s=>root.querySelector(s)
  const button=key=>$('[data-engine="'+key+'"]')
  const canvas=$('canvas'),plot=$('.eng-plot'),floors=$('.eng-floors')
  const motion=$('.eng-motion'),track=$('.eng-track'),detail=$('.eng-detail')
  const context=canvas.getContext('2d')
  const start=performance.now()
  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  const controller=new AbortController()
  const listen=(target,name,fn)=>target.addEventListener(name,fn,{signal:controller.signal})
  const items=[...root.querySelectorAll('.eng-steps li')]
  let stage=0,data,chosen=null,last=-Infinity,tick=0,width=0,height=0
  let frame=null,timer=null,paused=reduced.matches,dead=false,failed=false,acting=false
  const active=()=>!dead&&!failed&&!document.hidden
  const moving=()=>active()&&!paused&&context&&data?.rooms>0&&width&&height
  const levels=()=>chosen===null?data.floors:data.floors.filter(f=>f.id===chosen)

  function draw() {
    if(!context || !width || !height || dead)return
    paint(context,width,height,levels(),stage,tick,paused)
  }
  function run(now) {
    frame=null
    if (!moving()) return
    if (now-last>=1000/30-1) {
      if(Number.isFinite(last))tick+=min(100,now-last)/1000
      last=now
      draw()
    }
    frame=requestAnimationFrame(run)
  }
  function animate() {
    if (frame!==null) cancelAnimationFrame(frame)
    frame=null
    last=-Infinity
    root.classList.toggle('eng-static',paused||failed||document.hidden)
    const label=paused?'播放动效':'暂停动效'
    motion.title=label
    motion.setAttribute('aria-label',label)
    motion.innerHTML=paused?icon('Play',16):pause
    motion.hidden=!context||failed||!data?.rooms
    draw()
    if (moving()) frame=requestAnimationFrame(run)
  }
  function resize() {
    const {clientWidth:w,clientHeight:h}=plot
    if (w===width&&h===height)return
    width=w;height=h
    if (context&&w&&h) {
      const ratio=min(2,max(1.5,devicePixelRatio || 1),Math.sqrt(3000000/(w*h)))
      canvas.width=Math.round(w*ratio)
      canvas.height=Math.round(h*ratio)
      context.setTransform(canvas.width/w,0,0,canvas.height/h,0,0)
    }
    animate()
  }
  function elapsed() {
    if(timer!==null)clearTimeout(timer)
    timer=null
    const ms=max(0,performance.now()-start)
    $('time').textContent=clock(Math.floor(ms/1000))
    if(active())timer=setTimeout(elapsed,1001-ms%1000)
  }
  function describeView() {
    const view=levels()
    const count=view.reduce((sum,f)=>sum+f.rooms.length,0)
    const label=chosen===null?'全屋':view[0]?.name
    plot.setAttribute('aria-label',label+'户型蓝图，'+view.length+' 层，'+count+' 个空间')
    const empty=$('.eng-empty')
    empty.hidden=!!context&&count>0
    empty.textContent=context?'等待户型数据':'此浏览器无法显示蓝图，可继续查看生成进度'
    for(const child of floors.children)child.setAttribute('aria-pressed',String((data.floors[Number(child.dataset.index)]?.id??null)===chosen))
    animate()
  }
  function setProject(p) {
    data=drawing(p)
    if (!data.floors.some(f=>f.id===chosen))chosen=null
    $('.eng-name').textContent=data.title
    $('.eng-name').title=data.title
    for (const key of ['area','floors','rooms','devices']) {
      const stat=$('[data-stat="'+key+'"]')
      const value=key==='floors'?data.floors.length:data[key]
      stat.querySelector('b').textContent=value??'—'
      stat.querySelector('em').hidden=value==null
    }
    floors.replaceChildren()
    floors.hidden=data.floors.length<2||!context
    if(!floors.hidden) for(let i=-1;i<data.floors.length;i++){
      const tab=document.createElement('button')
      tab.type='button'
      tab.dataset.index=String(i)
      tab.textContent=i<0?'整栋':(i+1)+'F'
      tab.title=i<0?'整栋':data.floors[i].name
      tab.setAttribute('aria-label',tab.title)
      floors.append(tab)
    }
    describeView()
  }
  function update(event={}) {
    if(dead||failed)return
    const next=event.stage??stage
    if (!Number.isInteger(next)||next<0||(!preview&&next<stage)||next>=steps.length)return
    stage=next
    root.dataset.stage=String(stage)
    if(event.project)setProject(event.project)
    for(const [i,item] of items.entries()){
      item.classList.toggle('eng-finished',i<stage)
      if(preview)item.querySelector('button').setAttribute('aria-pressed',String(i===stage))
      if(i===stage)item.setAttribute('aria-current','step')
      else item.removeAttribute('aria-current')
    }
    const {done,total}=event
    const known=Number.isSafeInteger(total)&&Number.isSafeInteger(done)&&total>0&&done>=0&&done<=total
    track.classList.toggle('eng-known',known)
    track.firstElementChild.style.width=known?(100*done/total)+'%':''
    $('.eng-count').textContent=known?done+' / '+total:''
    $('.eng-legend').hidden=!(stage>=3 && data.devices>0)
    detail.textContent=String(event.detail||steps[stage][2])
    draw()
  }
  function fail(error) {
    if(dead||failed)return
    failed=true
    elapsed()
    animate()
    root.classList.add('eng-failed')
    $('.eng-status span').textContent='生成中断'
    $('.eng-readout').hidden=true
    $('.eng-issue').hidden=false
    $('.eng-issue [role=alert]').textContent=String(error?.message||error||'未能生成方案，请重新检查项目资料。')
    $('.eng-notice').textContent='中断于「'+steps[stage][1]+'」'
    button('retry').hidden=typeof onRetry!=='function'
    button('back').hidden=typeof onBack!=='function'
    const target=$('.eng-actions button:not([hidden])')||root
    target.focus({preventScroll:true})
    target.scrollIntoView({block:'nearest'})
  }
  async function choose(action) {
    if(!failed||acting||dead)return
    const handler=action==='retry'?onRetry:onBack
    if(typeof handler!=='function')return
    acting=true
    root.focus({preventScroll:true})
    button('retry').disabled=button('back').disabled=true
    try {
      await handler()
    } catch(error) {
      if(dead)return
      $('.eng-issue [role=alert]').textContent=String(error?.message||error||'操作未完成')
      // No automatic resubmission after a callback error. The parent knows
      // whether a job exists and can explicitly mount a fresh attempt.
      button('back').disabled=false
      onRetry=null
      acting=false
    }
  }
  function destroy() {
    if(dead)return
    dead=true
    if(frame!==null)cancelAnimationFrame(frame)
    if(timer!==null)clearTimeout(timer)
    observer.disconnect()
    controller.abort()
    if(root.contains(document.activeElement)&&previous?.isConnected)previous.focus({preventScroll:true})
    root.remove()
    instances.delete(container)
  }
  listen(motion,'click',()=>{paused=!paused;animate()})
  listen(reduced,'change',e=>{paused=e.matches;animate()})
  listen(floors,'click',event=>{
    const tab=event.target.closest('button[data-index]')
    if(!tab)return
    chosen=data.floors[Number(tab.dataset.index)]?.id??null
    describeView()
  })
  listen(document,'visibilitychange',()=>{if(!failed)elapsed();animate()})
  listen(root,'click',event=>{
    if(preview){
      if(event.target.closest('.eng-close')){onClosePreview();return}
      const item=event.target.closest('[data-view]')
      if(item)update({stage:Number(item.dataset.view)})
    }
    const action=event.target.closest('[data-engine]')
    if(action)choose(action.dataset.engine)
  })
  listen(root,'keydown',event=>{
    if(event.key==='Escape'&&preview){event.preventDefault();onClosePreview();return}
    if(event.key==='Escape'&&failed){event.preventDefault();choose('back')}
    if(event.key!=='Tab')return
    const buttons=[...root.querySelectorAll('button')].filter(b=>!b.disabled&&!b.closest('[hidden]'))
    if(!buttons.length){event.preventDefault();root.focus();return}
    const idx=buttons.indexOf(document.activeElement)
    if(idx===-1||idx===(event.shiftKey?0:buttons.length-1)){
      event.preventDefault()
      buttons[event.shiftKey?buttons.length-1:0].focus()
    }
  })
  const observer=new ResizeObserver(resize)
  observer.observe(plot)
  setProject(project)
  resize()
  elapsed()
  update({stage:preview?3:0})
  root.focus({preventScroll:true})
  const api={update,fail,destroy}
  instances.set(container,api)
  return api
}
