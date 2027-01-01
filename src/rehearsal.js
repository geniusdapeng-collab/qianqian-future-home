import {clamp,presets,catalog} from './model.js'
import {esc,icon} from './icons.js'
import {scenario} from './scenario.js'
import {planWalk} from './device-route.js'
import {roomTypes} from './recognition.js'

const number=i=>String(i).padStart(2,'0')
const targetOf=step=>step.items.find(d=>d.changed&&d.kind==='tv')||step.items.find(d=>d.changed)||step.items[0]
const line=item=>item.name+'  '+(item.changed?item.fromText+'  →  '+item.toText:'保持'+item.toText)
const choice=(list,id)=>list.map(s=>'<option value="'+esc(s.id)+'"'+(id===s.id?' selected':'')+'>'+esc(s.name)+'</option>').join('')
const money=({cents,pending,examples})=>{
  if(pending&&!cents)return pending+' 类待核价'
  return '¥ '+(cents/100).toLocaleString('zh-CN',{minimumFractionDigits:2})+
    (examples?' · 含示例价':'')+(pending?' · 另有 '+pending+' 类待核价':'')
}

// A short cut uses actual changed rooms in the original scene order. Give
// an active screen the last shot in cinema, even in a multi-lounge home.
function highlights(steps,rooms,target){
  const moving=steps.filter(s=>s.changed)
  const type=s=>rooms.get(s.roomId).type
  const has=(s,kind)=>s.items.some(d=>d.kind===kind&&d.changed&&d.after>0)
  const first=kind=>moving.find(s=>type(s)===kind)
  let picks
  if(target==='cinema'){
    const tv=moving.find(s=>has(s,'tv'))||moving.find(s=>s.items.some(d=>d.kind==='tv'&&d.after))
    const destination=tv||first('living')
    const opening=first('entry')
    picks=[opening&&moving.indexOf(opening)<moving.indexOf(destination)?opening:null,destination]
  }else if(target==='home')picks=[first('entry'),first('living')]
  else if(target==='dinner')picks=[first('kitchen'),first('dining')]
  else if(target==='morning')picks=[first('bedroom'),first('dining'),first('kitchen')]
  else if(target==='sleep')picks=[first('living'),first('kids'),first('bedroom')]
  else if(target==='away')picks=[first('entry'),first('living')]
  else if(target==='path')picks=moving.filter(s=>has(s,'night')).slice(0,3)
  const selected=moving.filter(s=>picks?.includes(s))
  if(selected.length)return selected
  const busiest=[...moving].sort((a,b)=>b.changed-a.changed).slice(0,3)
  return moving.filter(s=>busiest.includes(s))
}

// Adjacent rooms are linked only if the actual floor geometry supports a
// walk. A separate cut is preferable to inventing a stair or a doorway.
export function rehearsal(p,options){
  const result=scenario(p,options)
  const floors=new Map(p.floors.map(({id,name,height})=>[id,{id,name,height}]))
  const rooms=new Map(p.rooms.map(({id,name,floor,type,x,z,w,d})=>[id,{id,name,floor,type,x,z,w,d}]))
  const focus=highlights(result.steps,rooms,options.target)
  const canShorten=focus.length>0&&focus.length<result.steps.length
  const short=canShorten&&!!options.short
  const shown=short?focus:result.steps
  const anchors=new Map()
  const multi=p.floors.length>1
  const legs=shown.map((step,i)=>{
    const room=rooms.get(step.roomId)
    const floor=floors.get(room.floor)
    const previous=i?rooms.get(shown[i-1].roomId):room
    const d=targetOf(step)
    anchors.set(room.id,{x:room.x+(d.u-.5)*room.w,z:room.z+(d.v-.5)*room.d})
    const leg={room,floor,step,previous,cut:'',label:(multi?floor.name+' · ':'')+room.name}
    let path
    leg.route=views=>{
      if(path)return path
      const skip={path:[],reached:[],missed:[]}
      if(previous.floor!==room.floor){
        leg.cut='跨层切换 · '+floor.name
        return skip
      }
      if(!step.changed)return skip
      const walk=planWalk(views,previous.id,[room.id],anchors)
      if(walk.path.length<2||!walk.reached.includes(room.id)){
        leg.cut='未找到通路，直接看室内'
        return skip
      }
      path=walk
      return path
    }
    return leg
  })
  const choices=[...presets,...(p.custom||[])]
  function select(){
    return '<div class="run-select">'+
      '<label>起始状态<select data-run="from">'+choice([{id:'current',name:'当前状态'},...choices],options.from)+'</select></label>'+
      icon('ArrowUpRight',16)+'<label>目标场景<select data-run="target">'+choice(choices,options.target)+'</select></label></div>'
  }
  function panel(index){
    const leg=legs[index]
    const notice=result.issues.map(s=>'<p class="run-notice">'+esc(s)+'</p>').join('')
    if(!leg)return select()+notice
    const {room,step,cut}=leg
    const summary='全屋参与 '+result.total+' 台 · 改变 '+result.changed+' 台'
    const scope=canShorten?'<div class="film-switch run-scope" role="group" aria-label="试演范围">'+
      '<button data-scope="all" aria-pressed="'+!short+'">逐间核对 · '+result.steps.length+' 间</button>'+
      '<button data-scope="short" aria-pressed="'+short+'">场景重点 · '+focus.length+' 间</button></div>':''
    const cost=step.price&&result.changed?
      '<div class="run-cost">'+(step.changed?'<b>本间变动设备</b><span>'+money(step.price)+'</span>':'')+
      '<b>全屋变动设备</b><span>'+money(result.price)+'</span>'+
      '<small>仅统计状态变化的设备，已含在方案内。待核价项、辅材、服务和整单优惠不计入。</small></div>':''
    const rows=step.items.map(item=>{
      const suffix=item.ordinal?' '+item.ordinal:''
      return '<button data-locate="'+esc(item.id)+'" aria-pressed="false" title="在房间里定位此设备">'+
        '<i>'+icon(catalog[item.kind].icon,17)+'</i><span><b>'+esc(item.name+suffix)+'</b>'+
        (item.point?'<em>'+esc(item.point)+'</em>':'')+
        '<small>'+(item.changed?esc(item.fromText)+' → <strong>'+esc(item.toText)+'</strong>':'保持'+esc(item.toText))+'</small></span>'+
        icon('LocateFixed',16)+'</button>'
    })
    const group=changed=>rows.filter((_,i)=>step.items[i].changed===changed).join('')
    const steady=step.items.length-step.changed
    return select()+scope+'<div class="run-summary">'+summary+'</div>'+
      '<div class="run-heading"><h2>'+esc(room.name)+'</h2><span>'+number(index+1)+' / '+number(legs.length)+'</span></div>'+
      '<div class="run-meta">'+(multi?esc(leg.floor.name)+' · ':'')+step.changed+' 台改变，'+steady+' 台保持'+
        (cut?'<br>'+esc(cut):'')+'</div>'+
      '<div class="film-switch">'+
        '<button data-phase="walk" '+(leg.seconds?'':'disabled')+'>跟随</button>'+
        '<button data-phase="before">联动前</button><button data-phase="after">联动后</button></div>'+
      '<div class="run-tip">点设备查看位置，再点一次返回室内</div>'+
      '<div class="run-list">'+group(true)+
        (steady&&step.changed?'<details><summary>保持原设定 · '+steady+' 台</summary>'+group(false)+'</details>':group(false))+
      '</div>'+cost+notice+'<p class="run-tip">仅模拟，退出后保留原设置。前后对比固定在目标场景的环境光下。</p>'
  }
  // Skipping a chapter must never delay another room's action or renumber
  // the quote. Always sample that room's position in the full timeline.
  const source=shown.map(step=>result.steps.indexOf(step))
  const at=(index,t)=>result.at(source[clamp(Math.trunc(index)||0,0,source.length-1)]??0,t)
  return {...result,legs,panel,at,short,from:options.from??'current',target:options.target}
}

// Allow a short hold on either side of the change. Long paths are cut to
// the destination instead of racing the walker through the building.
export function timing(leg,length){
  if(length>12)leg.cut='路线较长，直接看室内'
  const walk=length>0&&length<=12?clamp(length/1.25,1.5,9.6):0
  const duration=walk+(leg.step.changed?5.2:2.2)
  leg.seconds=walk
  return {duration,before:walk/duration,sample(progress){
    const time=duration*progress
    const walking=time<walk-1e-6
    const t=leg.step.changed?clamp((time-walk-.9)/2.9,0,1):Number(progress>=.5)
    return {walking,position:walking?time/walk:1,t,phase:walking?'walk':t===0?'before':t===1?'after':'change'}
  }}
}

// Video text is generated from the built-in vocabulary only. Never draw
// project, room or custom scene names, archive data, point IDs or prices.
export function filmText(run,index,frame){
  const {room,step}=run.legs[index]
  const sceneName=id=>id==='current'?'当前状态':presets.find(s=>s.id===id)?.name||'自定义'
  const roomName=Object.hasOwn(roomTypes,room.type)?roomTypes[room.type]:'室内'
  const head='联动模拟   /   '+sceneName(run.from)+' → '+sceneName(run.target)+
    (run.short?' · 重点':'')+'    '+number(index+1)+' / '+number(run.legs.length)
  const changed=step.items.filter(d=>d.changed)
  const primary=targetOf(step)
  const secondary=changed.find(d=>d!==primary&&['light','ac','curtain','night'].includes(d.kind))
  const detail=frame.walking?'前往'+roomName+'  ·  '+step.changed+' 台设备将调整':
    !step.changed?roomName+'  ·  '+step.items.length+' 台设备保持原设定':
    line(secondary&&frame.t<.5?secondary:primary)
  const phase={before:'联动前',change:'调整中',after:'联动后',walk:'跟随'}[frame.phase]
  return {head:head+'    '+roomName+' · '+phase,detail}
}

export function stamp(ctx,w,h,text){
  const size=Math.min(w,h)
  const x=size*.055,y=h-size*.071
  ctx.save()
  const fade=ctx.createLinearGradient(0,h-size*.28,0,h)
  fade.addColorStop(0,'rgba(12,26,22,0)')
  fade.addColorStop(1,'rgba(12,26,22,.87)')
  ctx.fillStyle=fade
  ctx.fillRect(0,h-size*.28,w,size*.28)
  ctx.font='500 '+size*.026+'px sans-serif'
  ctx.fillStyle='#def7b8'
  ctx.fillText(text.head,x,y-size*.067,w-2*x)
  ctx.font='600 '+size*.041+'px sans-serif'
  ctx.fillStyle='#ffffff'
  ctx.fillText(text.detail,x,y,w-2*x)
  ctx.restore()
}
