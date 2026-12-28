import {catalog,deviceStatus,presets} from './model.js'
import clips from '../assets/narration.json' with {type:'json'}

const priorities={
  home:['entry','living','dining','kitchen'],
  cinema:['entry','living','dining','bedroom'],
  morning:['bedroom','kids','dining','kitchen','living'],
  dinner:['kitchen','living','dining'],
  sleep:['living','entry','kids','bedroom'],
  path:['bedroom','entry','bath','kids'],
  away:['entry','living','dining','kitchen']
}
const endCue={morning:'morningHello',home:'finishHome',cinema:'cinemaEnd',dinner:'enjoy',sleep:'goodnight',away:'finishAway',path:'goodnight'}
const light=['light','spot','pendant']
export function story(p,s){
  const byId=new Map(p.devices.map(d=>[d.id,d]))
  const rooms=new Map(p.rooms.map(r=>[r.id,r]))
  const targets=new Map(s.actions.filter(a=>rooms.has(byId.get(a.id)?.roomId)).map(a=>[a.id,a.value]))
  if(!targets.size)return []
  const byRoom=new Map()
  for(const [id,value] of targets){
    const d=byId.get(id)
    if(!byRoom.has(d.roomId))byRoom.set(d.roomId,[])
    byRoom.get(d.roomId).push({id,value})
  }
  const builtIn=presets.some(v=>v.id===s.id)
  const mode=builtIn?s.id:s.id==='path'&&s.name==='夜间起身'?'path':'custom'
  const priority=priorities[mode]||[]
  const ranked=r=>priority.indexOf(r.type)<0?99:priority.indexOf(r.type)
  const route=[...byRoom.keys()].map(id=>rooms.get(id)).sort((a,b)=>ranked(a)-ranked(b))
  const actions=r=>byRoom.get(r.id)
  const kind=a=>byId.get(a.id).kind
  const positive=(list,keys)=>list.some(a=>keys.includes(kind(a))&&a.value>0)
  const off=(list,keys)=>list.some(a=>keys.includes(kind(a))&&a.value===0)
  const used=new Set()
  const steps=[]
  function step(label,list,keys,caption,location){
    const roomIds=location||[...new Set(list.map(a=>byId.get(a.id).roomId))]
    const key=keys.find(k=>k&&Object.hasOwn(clips,k)&&!used.has(k))
    const clip=clips[key]
    if(clip)used.add(key)
    const text=clip?.text||caption
    const seconds=Math.max(clip?.seconds||Math.min(5,2+text.length*.085),list.length?3.05:2.4)
    steps.push({label,actions:list,roomIds,text,seconds,clip,key})
  }
  const ids=route.map(r=>r.id)
  step(s.name+'场景',[],[mode],'一起看看「'+s.name+'」如何联动这 '+route.length+' 个空间。',ids)
  // Each device belongs to one and only one beat. Extra devices on large
  // projects share one final beat, with a breakdown by floor in the panel.
  const pending=new Set(ids)
  const lead=route.filter((r,i)=>ranked(r)<99&&route.findIndex(v=>v.type===r.type)===i)
  const primary=lead.length?lead:route.slice(0,3)
  if(mode==='cinema'){
    const screen=route.find(r=>positive(actions(r),['tv']))
    if(screen&&!primary.includes(screen))primary.push(screen)
  }
  if(['morning','sleep'].includes(mode)){
    const master=route.find(r=>r.type==='bedroom'&&r.name.includes('主卧'))
    if(master&&!primary.includes(master))primary.push(master)
  }
  function caption(list){
    const first=list[0]
    const d=byId.get(first.id)
    const more=list.length>1?'，另有 '+(list.length-1)+' 台设备同步响应':''
    return catalog[d.kind].name+' · '+deviceStatus({...d,value:first.value})+more+'。'
  }
  function cue(r,list){
    const lit=positive(list,light)
    const dark=off(list,light)&&!lit
    const low=lit&&list.filter(a=>light.includes(kind(a))).every(a=>a.value<=30)
    const shut=off(list,['curtain'])&&!positive(list,['curtain'])
    const open=list.some(a=>kind(a)==='curtain'&&a.value===100)
    const main=/主卧/.test(r.name)
    const living=r.type==='living'&&/客厅/.test(r.name)
    const offMedia=living&&off(list,['tv'])&&off(list,['speaker'])&&!positive(list,['tv','speaker'])
    const allOff=dark&&!positive(list,['strip','night'])
    return [
      r.type==='entry'&&/玄关/.test(r.name)&&lit&&!low&&'homeEntry',
      mode==='away'&&positive(list,['lock'])&&'awayLock',
      mode==='morning'&&living&&open&&'livingCurtain',
      living&&lit&&!low&&'homeLiving',
      r.type==='dining'&&positive(list,['pendant'])&&!low&&'homeDining',
      r.type==='kitchen'&&lit&&!low&&'kitchenLight',
      mode==='cinema'&&positive(list,['tv'])&&'cinemaTV',
      main&&shut&&'sleepCurtain',r.type==='kids'&&positive(list,['night'])&&'night',
      mode==='morning'&&r.type==='bedroom'&&lit&&!used.has('morningLight')&&'morningLight',
      positive(list,['night'])&&'sleepNight',
      offMedia&&allOff&&'awayLight',offMedia&&'tvOff',
      shut&&'curtainClose',open&&'curtainOpen',low&&'lightDim',
      dark&&off(list,['light'])&&'sleepLight',allOff&&'lightOff',dark&&'lampOff',
      lit&&!low&&'lightOn'
    ]
  }
  if(builtIn&&clips[mode+'Intro'])step('联动路线',[],[mode+'Intro'],'',ids)
  for(const r of primary){
    pending.delete(r.id)
    let list=actions(r)
    // Let the viewer see the room darken before the screen turns on.
    if(mode==='cinema'&&r.type==='living'&&positive(list,['tv'])){
      const before=list.filter(a=>['curtain',...light].includes(kind(a)))
      if(before.length){
        step('准备观影',before,['lightDim',...cue(r,before)].filter(k=>k!=='lightDim'||positive(before,light)),caption(before))
        list=list.filter(a=>!before.includes(a))
      }
    }
    step(r.name,list,cue(r,list),caption(list))
  }
  if(pending.size){
    const group=p.floors.flatMap(f=>route.filter(r=>pending.has(r.id)&&r.floor===f.id))
    const list=group.flatMap(actions)
    const across=new Set(group.map(r=>r.floor)).size>1
    const name=group.length===1?group[0].name:across?'跨层同步':'其余空间'
    const keys=group.length===1?cue(group[0],list):[]
    if(positive(list,['night']))keys.push('sleepNight')
    if(mode==='morning'&&positive(list,['curtain']))keys.push('curtainOpen')
    if(off(list,light)&&!positive(list,[...light,'strip','night']))keys.push('lightOff','lampOff')
    if(off(list,['light'])&&!positive(list,['light']))keys.push('sleepLight')
    if(positive(list,light)&&!off(list,light)&&mode!=='cinema')keys.push('lightOn')
    if(off(list,['curtain'])&&!positive(list,['curtain']))keys.push('curtainClose')
    if(list.some(a=>kind(a)==='curtain'&&a.value===100))keys.push('curtainOpen')
    step(name,list,keys,group.length===1?caption(list):group.length+' 个空间，共 '+list.length+' 台设备同步切换。')
  }
  const overview=[...new Set(steps.flatMap(s=>s.actions.map(a=>byId.get(a.id).roomId)))]
  step('联动完成',[],[mode!=='cinema'||positive(s.actions.filter(a=>targets.has(a.id)),['tv'])?endCue[mode]:null],
    '已演示 '+targets.size+' 台设备。退出讲解，试试自己调节。',overview)
  return steps
}
