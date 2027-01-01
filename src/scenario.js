import {catalog,clamp,deviceStatus,scenes} from './model.js'
import {story} from './story.js'
import {ease} from './journey.js'

const daylightByHour=new Map([[8,1],[12,.95],[17,.89],[18,.59],[21,.095],[23,.028]])
export const daylightForHour=hour=>daylightByHour.get(Number(hour))??.75

function valid(kind,value){
  if(!Number.isInteger(value))return false
  const mode=catalog[kind].mode
  if(mode==='temperature')return value===0||value>=16&&value<=30
  if(mode==='switch')return value===0||value===1
  return value>=0&&value<=100
}

// Only pass scene inputs through. In particular, never spread the sales
// project into a guest preview or ask a guest device for its point number.
function inputs(p,issues){
  const floors=p.floors?.length?p.floors:[{id:'f1',name:'一层'}]
  const rooms=p.rooms.map(({id,name,type,floor})=>({id,name:name||id,type,floor:floor??floors[0].id}))
  const available=new Set(rooms.filter(r=>floors.some(f=>f.id===r.floor)).map(r=>r.id))
  const devices=new Map()
  for(const d of p.devices){
    if(!d?.id||!available.has(d.roomId)||!Object.hasOwn(catalog,d.kind)||!valid(d.kind,d.value)){
      issues.add('部分设备或所在空间已失效，已跳过。')
    }else if(devices.has(d.id)){
      issues.add('设备编号重复，仅保留第一台有效设备。')
    }else devices.set(d.id,d)
  }
  const controls=Array.from(devices.values(),({id,kind,roomId,value})=>({id,kind,roomId,value}))
  const project={floors,rooms,devices:controls,comfort:p.comfort||{temp:25,brightness:80},custom:p.custom||[]}
  return {project,devices}
}

// Match apply(): the last assignment for an ID wins, including an explicit
// zero. Validate it before asking story() to build the room order.
function assignments(scene,devices,issues){
  const values=new Map()
  for(const a of scene?.actions||[]){
    if(!devices.has(a?.id)){
      issues.add('场景中有已失效的设备，已跳过。')
      continue
    }
    if(values.has(a.id))issues.add('同一设备有重复动作，按最后一次设置演示。')
    values.set(a.id,a.value)
  }
  for(const [id,value] of values){
    if(valid(devices.get(id).kind,value))continue
    issues.add('部分动作超出设备可用范围，已跳过。')
    values.delete(id)
  }
  return values
}

// One quote for the changed devices in the entire home. The quote's own
// per-room quantities also give us subtotals without renumbering points.
function addPrices(result,p,devices,quote){
  // Reserve original point slots (even for stale rooms) without letting a
  // later duplicate replace the first usable device's number.
  const slots=new Map()
  for(const d of p.devices)if(d?.id&&!slots.has(d.id))slots.set(d.id,devices.get(d.id)??d)
  const numbers=quote.pointNumbers([...slots.values()])
  const changed=[]
  for(const step of result.steps){
    for(const item of step.items){
      item.point=quote.pointCode(numbers.get(item.id))
      if(item.changed)changed.push(devices.get(item.id))
    }
  }
  const pricing={items:p.pricing?.items}
  const {hardware,pending,examples,lines,errors}=quote.totals({rooms:p.rooms,floors:p.floors,devices:changed,pricing},catalog)
  result.price={cents:hardware,pending,examples}
  result.issues.push(...errors)
  for(const step of result.steps){
    const price={cents:0,pending:0,examples:0}
    for(const line of lines){
      const count=line.inRooms.get(step.roomId)
      if(!count)continue
      if(line.unit==null)price.pending++
      else {
        price.cents+=count*line.unit
        if(line.example)price.examples++
      }
    }
    step.price=price
  }
}

// Build once, sample in any order. Only continuous controls interpolate.
// Discrete settings must never pass through half-unlocked or 8 °C states.
function timeline(start,steps,daylight,cinema){
  const curves=new Map()
  const last=Math.max(0,steps.length-1)
  steps.forEach(({items},index)=>{
    // Keep both beats of the cinema guide inside one seekable room step.
    const opening=cinema&&items.some(i=>i.kind==='tv'&&i.changed&&i.after===1)
    for(const item of items){
      if(!item.changed)continue
      const {id,kind,before,after}=item
      const continuous=catalog[kind].mode==='percent'
      const late=opening&&['tv','speaker'].includes(kind)
      const early=opening&&['curtain','light','spot','pendant'].includes(kind)
      curves.set(id,{index,before,after,continuous,early,late})
    }
  })
  return (index,t)=>{
    const current=clamp(Math.trunc(index)||0,0,last)
    const progress=clamp(Number(t)||0,0,1)
    function value(d){
      const curve=curves.get(d.id)
      if(!curve)return start.get(d.id)??(Number.isFinite(d.value)?d.value:0)
      const {index,before,after,continuous,early,late}=curve
      if(index<current)return after
      if(index>current)return before
      const phase=early?2*progress:late?2*progress-1:progress
      return continuous?before+(after-before)*ease(phase):phase<.5?before:after
    }
    return {value,daylight}
  }
}

export function scenario(p,{target,from='current',guest=false,quote}){
  const issues=new Set()
  const {project,devices}=inputs(p,issues)
  const choices=scenes(project)
  const initial=from==='current'?null:choices.find(s=>s.id===from)
  const selected=choices.find(s=>s.id===target)
  const base=assignments(initial,devices,issues)
  if(from!=='current'&&!base.size)issues.add('起始场景不可用，已从当前状态开始。')
  const start=new Map(project.devices.map(d=>[d.id,base.get(d.id)??d.value]))
  const goals=assignments(selected,devices,issues)
  const actions=Array.from(goals,([id,value])=>({id,value}))
  const beats=actions.length?story(project,{id:selected.id,name:selected.name,actions}):[]
  const byRoom=new Map()
  let changed=0
  for(const beat of beats){
    for(const {id,value:after} of beat.actions){
      const {kind,roomId,u,v}=devices.get(id)
      if(!byRoom.has(roomId))byRoom.set(roomId,{roomId,items:[],changed:0})
      const step=byRoom.get(roomId)
      const before=start.get(id)
      const fromText=deviceStatus({kind,value:before}),toText=deviceStatus({kind,value:after})
      const peers=project.devices.filter(d=>d.roomId===roomId&&d.kind===kind)
      const ordinal=peers.length>1?peers.findIndex(d=>d.id===id)+1:null
      step.items.push({id,kind,u,v,ordinal,name:catalog[kind].name,before,after,fromText,toText,changed:before!==after})
      if(before!==after){step.changed++;changed++}
    }
  }
  const steps=[...byRoom.values()]
  if(!selected)issues.add('目标场景已失效，请重新选择。')
  else if(!steps.length)issues.add('此场景没有可演示的设备。')
  else if(!changed)issues.add('设备已是目标状态，无需调整。')
  if(steps.length){
    const levels=new Set(project.rooms.filter(r=>byRoom.has(r.id)).map(r=>r.floor))
    if(levels.size>1)issues.add('跨层联动，涉及 '+levels.size+' 个楼层。')
    const idle=project.floors.filter(f=>!levels.has(f.id))
    if(idle.length)issues.add(idle.map(f=>f.name).join('、')+'没有参与联动的设备。')
  }
  const daylight=daylightForHour(selected?.hour??p.hour)
  const result={name:selected?.name||'未选择场景',fromName:base.size?initial.name:'当前状态',
    steps,changed,total:goals.size,issues:[...issues],at:timeline(start,steps,daylight,target==='cinema')}
  if(!guest&&quote)addPrices(result,p,devices,quote)
  return result
}
