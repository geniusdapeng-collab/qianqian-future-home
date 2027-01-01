import {apply,catalog,deviceStatus,scenes,validSetting} from './model.js'
import {scenario} from './scenario.js'
import {pointNumbers,pointRows,pointCode,totals} from './pricing.js'
import {esc,icon} from './icons.js'

// A floor name or room name can change in a copy. Identity and geometry
// must still line up, including two identically named rooms on different floors.
export function sameLayout(a,b){
  if(!Array.isArray(a?.floors)||!a.floors.length||!Array.isArray(a.rooms)||!a.rooms.length||
    !Array.isArray(b?.floors)||!Array.isArray(b.rooms)||a.floors.some(f=>!f)||a.rooms.some(r=>!r)||
    a.floors.length!==b.floors.length||a.rooms.length!==b.rooms.length)return false
  const floors=new Set(a.floors.map(f=>f.id))
  if(floors.size!==a.floors.length||!a.floors.every((f,i)=>
    f.id&&f.id===b.floors[i]?.id&&Number.isFinite(f.height)&&f.height>0&&f.height===b.floors[i].height))return false
  const rooms=new Map(b.rooms.map(r=>[r?.id,r]))
  return rooms.size===a.rooms.length&&new Set(a.rooms.map(r=>r.id)).size===a.rooms.length&&a.rooms.every(r=>{
    const other=rooms.get(r.id)
    return r.id&&other&&floors.has(r.floor)&&r.floor===other.floor&&r.type===other.type&&
      r.w>0&&r.d>0&&['x','z','w','d'].every(k=>Number.isFinite(r[k])&&r[k]===other[k])
  })
}

// Freeze the original numbering before filtering. Reconfiguration must not
// recreate the last device of an excluded type on the next project edit.
export function withoutDevice(project,id){
  const p=structuredClone(project)
  const d=p.devices.find(item=>item.id===id)
  if(!d)throw Error('此点位已不存在，请重新选择设备。')
  const numbers=pointNumbers(p.devices)
  p.devices=p.devices.filter(item=>item.id!==id)
  for(const item of p.devices)item.pointNo=numbers.get(item.id)
  p.exclusions=[...new Set([...(p.exclusions||[]),d.roomId+':'+d.kind])]
  p.custom=(p.custom||[]).filter(s=>{
    const count=s.actions.length
    s.actions=s.actions.filter(a=>a.id!==id)
    return !count||s.actions.length
  })
  if(p.overrides)p.overrides=p.overrides.filter(a=>a.id!==id)
  p.scene=''
  return p
}

const keyOf=d=>JSON.stringify([d.roomId,d.kind,d.id])
const priceText=n=>n==null?'待核价':'¥'+(n/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})
const source=line=>line.unit==null?'待核价':line.example?'示例价':'门店价'
const transition=item=>item.changed?item.fromText+' → '+item.toText:'保持'+item.toText

function inspect(original,from){
  // Copy mutable start values only. Full independent snapshots are made at
  // the playback boundary, so large plan images aren't copied per scene.
  const p={...original,devices:original.devices.map(d=>({...d}))}
  const devices=new Map(p.devices.map(d=>[d.id,d]))
  const rooms=new Set(p.rooms.map(r=>r.id))
  if(devices.size!==p.devices.length||p.devices.some(d=>!d.id||!rooms.has(d.roomId)||!validSetting(d.kind,d.value)))
    throw Error('请先核对设备编号、房间归属和当前设置。')
  const choices=new Map()
  for(const scene of scenes(p)){
    if(!scene.id||scene.id==='current'||choices.has(scene.id))throw Error('场景编号重复或缺失，请先核对自定义场景。')
    const goals=new Map()
    for(const {id,value} of scene.actions){
      if(!devices.has(id)||!validSetting(devices.get(id).kind,value))
        throw Error('请核对「'+scene.name+'」的设备和目标值。')
      goals.set(id,value)
    }
    choices.set(scene.id,{...scene,goals})
  }
  if(choices.has(from))apply(p,choices.get(from))
  const sheet=totals(p,catalog)
  const lines=new Map(sheet.lines.map(l=>[l.kind,l]))
  const rows=pointRows(p,sheet)
  const points=new Map(p.devices.map((d,i)=>{
    const [number,floor,room,name,brand,model,mount,...position]=rows[i]
    const line=lines.get(d.kind)
    const label=[number,floor,room,name].join(' · ')
    const spec=[brand,model].filter(Boolean).join(' ')
    return [keyOf(d),{d,number,label,spec,location:[mount,...position].join(' / '),unit:line.unit,source:source(line)}]
  }))
  return {project:p,sheet,choices,points}
}

function pair(a,b){
  const rows=[]
  for(const key of new Set([...a.points.keys(),...b.points.keys()])){
    const left=a.points.get(key),right=b.points.get(key)
    const changes=[]
    if(!left)changes.push('新增')
    else if(!right)changes.push('移除')
    else {
      right.d.value=left.d.value
      if(left.label!==right.label||left.location!==right.location)changes.push('点位')
      if(left.spec!==right.spec)changes.push('型号或品牌')
      if(left.unit!==right.unit||left.source!==right.source)changes.push('单价或价源')
    }
    rows.push({a:left,b:right,changes})
  }
  return rows
}

// Compare assignments separately from movement. Dropping a sensor which
// already has its target value removes a reference but no state transition.
function sceneDiffs(a,b,rows){
  const list=[]
  for(const id of new Set([...a.choices.keys(),...b.choices.keys()])){
    const left=a.choices.get(id),right=b.choices.get(id)
    const diffs=[]
    for(const row of rows){
      const av=row.a&&left?.goals.get(row.a.d.id),bv=row.b&&right?.goals.get(row.b.d.id)
      if(av!==bv)diffs.push({row,av,bv})
    }
    const oneSide=left?right?'':'A':'B'
    const name=left&&right&&left.name!==right.name?left.name+' / '+right.name:(left||right).name
    const different=!!(oneSide||diffs.length||left.hour!==right.hour||left.name!==right.name)
    list.push({id,name,oneSide,diffs,different})
  }
  return list
}

export function comparePlans(project,peer,{from='current',target='cinema'}={}){
  if(!sameLayout(project,peer))throw Error('请使用楼层、层高和房间布局一致的方案副本。')
  const a=inspect(project,from),b=inspect(peer,from)
  if(from!=='current'&&!a.choices.has(from))throw Error('起点已失效，请重新选择。')
  const rows=pair(a,b)
  b.project.hour=a.project.hour
  // A shared snapshot can be a mixture of two scenes. Don't label it with
  // either archive's active scene or propagate it into a saved proposal.
  a.project.scene=b.project.scene=''
  const choices=sceneDiffs(a,b,rows)
  const selected=choices.find(s=>s.id===target)
  if(!selected)throw Error('目标场景已失效，请重新选择。')
  for(const side of [a,b]){
    side.run=scenario(side.project,{from:'current',target})
    const byId=new Map(side.run.steps.flatMap(step=>step.items.map(item=>[item.id,item])))
    for(const point of side.points.values())point.action=byId.get(point.d.id)
  }
  const invalid=!!(a.sheet.errors.length||b.sheet.errors.length)
  const pending=!!(a.sheet.pending||b.sheet.pending)
  const delta=invalid||pending?null:b.sheet.totalCents-a.sheet.totalCents
  return {a,b,from,target,choices,selected,rows,invalid,pending,delta}
}

function select(key,label,entries,current,disabled=false){
  return '<label>'+esc(label)+'<select data-cmp="'+key+'"'+(disabled?' disabled':'')+'>'+
    entries.map(([id,text])=>'<option value="'+esc(id)+'"'+(id===current?' selected':'')+'>'+esc(text)+'</option>').join('')+
    '</select></label>'
}

function button(key,text,image,disabled=false){
  return '<button type="button" class="fh-btn" data-cmp="'+key+'"'+(disabled?' disabled':'')+'>'+
    icon(image,15)+esc(text)+'</button>'
}

function summary(side,letter,title,canPlay){
  const {sheet,run}=side
  const amount=sheet.errors.length?'需修正':priceText(sheet.totalCents)
  return `<div class="cmp-offer">
    <div class="cmp-name"><span>${letter}</span><b>${esc(title)}</b></div>
    <strong>${amount}</strong>
    <small>${sheet.pending?'已计价小计 · ':''}${esc(sheet.status)}</small>
    <div class="cmp-stats">全屋 ${sheet.count} 台<br>${run.total?'参与 '+run.total+' 台 · 改变 '+run.changed+' 台':'本场景无可演示动作'}</div>
    ${button('play-'+letter.toLowerCase(),'试演 '+letter,'Play',!canPlay||!run.total)}
  </div>`
}

function billing({a,b,delta,pending,invalid}){
  const message=invalid?'报价需修正':pending?'总差额待核价':
    !delta?'两案同价':'B 比 A '+(delta>0?'多':'少')+' '+priceText(Math.abs(delta))
  const labels=[['hardware','已计价设备'],['service','安装调试'],['parts','辅材'],['discount','优惠扣减']]
  const warnings=[a,b].map(({sheet},i)=>{
    const unknown=sheet.lines.filter(l=>l.unit==null).map(l=>l.name)
    const issues=[...sheet.errors,...(unknown.length?['未计入 '+unknown.join('、')]:[])]
    return issues.length?'<p class="cmp-warning">'+(i?'B':'A')+' · '+esc(issues.join('。'))+'</p>':''
  }).join('')
  return `<div class="cmp-bill">
    <strong data-cmp="delta" role="status">${message}</strong>
    <small>${invalid||pending?'报价补齐后再比较总价。':a.sheet.examples||b.sheet.examples?'含示例价，仅供演示。':'按已录入的门店报价计算。'}</small>
    ${warnings}
    ${invalid?'':`<details><summary>查看费用构成</summary>
    <div class="cmp-fees"><b>项目</b><b>A</b><b>B</b>
      ${labels.map(([key,label])=>'<span>'+label+'</span><span>'+priceText(a.sheet[key])+'</span><span>'+priceText(b.sheet[key])+'</span>').join('')}
    </div></details>`}
  </div>`
}

function actionText(point,side,scene){
  if(!side.choices.has(scene))return '无此场景'
  return point.action?transition(point.action):'未参与，保持'+deviceStatus(point.d)
}

function pointDetails(point,side,scene,showSpec,moved){
  if(!point)return '<div class="cmp-absent">无此设备</div>'
  const price=point.unit==null?'待核价':priceText(point.unit)+' · '+point.source
  return `<div>
    ${showSpec?'<b>'+esc(point.label)+'</b><small>'+esc([point.spec,price].filter(Boolean).join(' · '))+'</small>':''}
    ${moved?'<small>'+esc(point.location)+'</small>':''}
    <span>${esc(actionText(point,side,scene))}</span>
  </div>`
}

function differences(report){
  const {a,b,selected,rows,target}=report
  const goals=new Set(selected.diffs.map(diff=>diff.row))
  const changes=rows.filter(r=>r.changes.length||goals.has(r))
  const unchanged=rows.filter(r=>!r.changes.length&&!goals.has(r)&&r.a.action)
  const line=row=>{
    const moved=row.changes.includes('点位')
    const different=row.changes.length>0
    const flags=[...row.changes]
    if(goals.has(row)&&row.a&&row.b)flags.push('联动目标')
    return `<div class="cmp-row">
      <div>${different?'':esc(row.a.label)}${flags.length?'<b>'+esc(flags.join(' · '))+'</b>':''}</div>
      ${pointDetails(row.a,a,target,different,moved)}${pointDetails(row.b,b,target,different,moved)}
    </div>`
  }
  const tab='<div class="cmp-row cmp-labels"><b>点位 / 差异</b><b>A</b><b>B</b></div>'
  return `<div class="cmp-box">
    <h3>${icon('MapPin',17)} 设备与动作 · ${changes.length} 处差异</h3>
    ${changes.some(r=>r.changes.includes('点位'))?'<p>位置依次为安装面、距左墙、距上墙、离地高度，单位为米。</p>':''}
    ${changes.length?tab+changes.map(line).join(''):'<p>设备配置和本场景的联动目标相同。</p>'}
    ${unchanged.length?'<details><summary>相同的联动设定 · '+unchanged.length+' 台</summary>'+tab+unchanged.map(line).join('')+'</details>':''}
  </div>`
}

function impacts({a,b,choices,target},removed){
  const affected=choices.filter(s=>s.different)
  const point=removed&&a.points.get(keyOf(removed))
  const moving=point&&affected.filter(s=>a.choices.get(s.id).goals.get(removed.id)!==point.d.value)
  const text=choice=>{
    const left=a.choices.get(choice.id),right=b.choices.get(choice.id)
    if(removed){
      const value=left.goals.get(removed.id)
      const to=deviceStatus({...removed,value})
      const movement=value!==point.d.value?deviceStatus(point.d)+' → '+to:'保持'+to+'，无状态变化'
      return movement+(right?'':' · 移除后场景为空')
    }
    const extra=choice.oneSide?'仅 '+choice.oneSide+' 有此场景':
      left.hour!==right.hour?'环境光 '+left.hour+' 时 / '+right.hour+' 时':left.name!==right.name?'名称不同':''
    return [choice.diffs.length+' 个目标不同',extra].filter(Boolean).join(' · ')
  }
  return `<div class="cmp-box">
    <h3>${icon('Waypoints',17)} ${point?'移除影响':'场景差异'} · ${affected.length} 个场景</h3>
    ${point?'<p>'+esc(point.label)+' 在 A 中有 '+moving.length+' 个场景会改变状态。B 移除该设备，其他设备的目标保持不变。</p>':''}
    <div class="cmp-impacts">${affected.map(choice=>`<button type="button" data-cmp-scene="${esc(choice.id)}" aria-pressed="${choice.id===target}">
      <b>${esc(choice.name)}</b><span>${esc(text(choice))}</span>${icon('ChevronRight',14)}
    </button>`).join('')||'<p>两案的场景设置相同。</p>'}</div>
  </div>`
}

function resultView(report,removed,title,play,saveCopy,state){
  const {a,b,rows,selected}=report
  const added=rows.filter(row=>!row.a).length
  const extra=added?'B 新增的 '+added+' 台按 B 的'+(b.choices.has(report.from)?'对应起点':'当前状态')+'。':''
  const oneSide=selected.oneSide?'仅 '+selected.oneSide+' 有此场景。':''
  const save=removed?`<div class="cmp-save">
    <label>独立方案名称<input data-cmp="title" type="text" maxlength="40" required value="${esc(state.title)}"></label>
    ${button('save','另存为独立方案','Copy',!saveCopy)}
  </div>${!saveCopy?'<p class="cmp-warning">本机存储不可用，暂时只能试演。</p>':''}`:''
  const lost=removed&&report.choices.filter(s=>s.oneSide==='A').map(s=>s.name)
  return `<p class="cmp-note">共有设备统一从 A 的设定起步。${extra}${oneSide}仅模拟场景设置，不触发真实设备，也不推断传感器或网关依赖。</p>
    <div class="cmp-body">
      <div>
        <div class="cmp-offers">
          ${summary(a,'A',a.project.title,play)}
          ${summary(b,'B',title,play)}
        </div>
        ${billing(report)}
        ${lost?.length?'<p class="cmp-warning">另存时将移除已无动作的自定义场景「'+esc(lost.join('」「'))+'」。</p>':''}
        ${save}
        <div role="alert" data-cmp="error" hidden></div>
      </div>
      ${impacts(report,removed)}
    </div>
    ${differences(report)}`
}

function initialDevice(project,from,target){
  const run=scenario(project,{from,target})
  const moving=run.steps.flatMap(step=>step.items.filter(item=>item.changed))
  const preferred={cinema:'curtain',sleep:'night',path:'night',morning:'curtain',dinner:'pendant'}[target]
  return (moving.find(item=>item.kind===preferred)||moving[0]||run.steps[0]?.items[0]||project.devices[0])?.id||''
}

function playbackOptions(report,key,label,altLabel,roomId){
  const side=report[key],other=report[key==='a'?'b':'a']
  if(!side.run.total)throw Error('此场景没有可演示的动作。')
  const alternate=other.run.total?{project:structuredClone(other.project),label:altLabel}:undefined
  const startName=report.a.choices.get(report.from)?.name||'当前状态'
  return {project:structuredClone(side.project),from:'current',startName,target:report.target,roomId,alternate,label}
}

// The parent owns the player, archive and dialog. Keep only selection IDs
// (and a draft title) across the round trip through the 3D renderer.
export function mountCompare(root,{project,plans=[],play,saveCopy,from='current',target='cinema',state={}}){
  const find=key=>root.querySelector('[data-cmp="'+key+'"]')
  const peers=plans.filter(p=>p?.id&&p.id!==project.id&&sameLayout(project,p))
  const planOptions=[['','临时移除一台设备'],...peers.map((p,i)=>[p.id,(i+1)+'. '+p.title+' · '+p.devices?.length+' 台'])]
  const showError=message=>'<div class="cmp-warning" role="alert">'+esc(message)+'</div>'
  let report,removed,copy,busy=false
  let sources,devices
  try{
    if(!sameLayout(project,project))throw Error('请先补齐楼层和房间信息。')
    const current=inspect(project,'current')
    sources=[['current','当前状态'],...Array.from(current.choices,([id,s])=>[id,s.name])]
    devices=Array.from(current.points.values(),({d,label})=>[d.id,label])
    if(!devices.length&&!peers.length)throw Error('本方案还没有设备，请先添加安装点位或选择有设备的同户型副本。')
    if(!planOptions.some(([id])=>id===state.plan))state.plan=devices.length?'':peers[0].id
    if(!sources.some(([id])=>id===(state.from??from)))state.from='current'
    state.from??=from
    state.target??=target
    state.device??=initialDevice(project,state.from,state.target)
  }catch(error){
    root.innerHTML=showError(error.message)
    return
  }

  function draw(focus){
    const peer=peers.find(p=>p.id===state.plan)
    const head=select('plan','B · 对比方案'+(peers.length?'（同户型 '+peers.length+'）':''),planOptions,state.plan)+
      (peer?'':select('device','从 A 临时移除',[['','保留所有设备'],...devices],state.device,!devices.length))
    try{
      if(state.plan&&!peer)throw Error('方案已移除或户型已变更，请重新选择。')
      removed=peer?null:project.devices.find(d=>d.id===state.device)
      copy=peer||(removed?withoutDevice(project,removed.id):project)
      if(state.target==='current'||(!sources.some(([id])=>id===state.target)&&!copy.custom?.some(s=>s.id===state.target)))state.target='cinema'
      report=comparePlans(project,copy,state)
      const choices=report.choices.map(s=>[s.id,s.name+(s.oneSide?' · 仅 '+s.oneSide:'')])
      const pickers=select('from','起点 · 以 A 为准',sources,state.from)+select('target','目标场景',choices,state.target)
      const title=peer?peer.title:removed?'试减'+catalog[removed.kind].name:'与 A 相同'
      if(removed&&state.title==null){
        const point=pointCode(pointNumbers(project.devices).get(removed.id))
        state.title=String(project.title||'方案').slice(0,24)+' · 减 '+point+' '+catalog[removed.kind].name
      }
      root.innerHTML=`<div class="cmp-compare">
        <div class="cmp-pickers">${head}${pickers}
          ${peer?'':button('undo','取消移除','RotateCcw',!removed)}
        </div>
        ${!peers.length?'<p class="cmp-note">方案库暂无同户型副本，可先试减一台设备。A 保持原样。</p>':''}
        ${resultView(report,removed,title,play,saveCopy,state)}
      </div>`
      if(focus==='scene')root.querySelector('[data-cmp-scene][aria-pressed=true]')?.focus({preventScroll:true})
      else if(focus)find(focus)?.focus({preventScroll:true})
    }catch(error){
      report=null
      root.innerHTML='<div class="cmp-compare"><div class="cmp-pickers">'+head+'</div>'+showError(error.message)+'</div>'
    }
  }

  function notify(message){
    const box=find('error')
    if(!box)return
    box.hidden=!message
    box.textContent=message
    box.className='cmp-warning'
    if(message)box.scrollIntoView({block:'nearest'})
  }

  async function save(){
    const field=find('title'),submit=find('save')
    const title=field.value.trim()
    if(!title||title.length>40){
      field.setAttribute('aria-invalid','true')
      field.focus()
      notify('请输入 1 至 40 个字的方案名称。')
      return
    }
    busy=true
    notify('')
    const controls=[...root.querySelectorAll('.cmp-compare :enabled')]
    for(const control of controls)control.disabled=true
    submit.setAttribute('aria-busy','true')
    submit.textContent='正在保存…'
    try{
      // Use the latest archive values (the family tab can save a profile
      // while this page is hidden), never a normalized preview snapshot.
      await saveCopy(withoutDevice(project,removed.id),title)
    }catch(error){
      if(find('save')===submit)notify('未能另存 · '+(error.message||'请检查本机存储后重试。'))
    }finally{
      busy=false
      for(const control of controls)control.disabled=false
      submit.removeAttribute('aria-busy')
      submit.innerHTML=icon('Copy',15)+'另存为独立方案'
    }
  }

  root.oninput=({target:field})=>{
    if(field.dataset.cmp!=='title'||busy)return
    state.title=field.value
    field.removeAttribute('aria-invalid')
    notify('')
  }
  root.onchange=({target:field})=>{
    const key=field.dataset.cmp
    if(busy||!['plan','device','from','target'].includes(key))return
    if(key==='device')delete state.title
    state[key]=field.value
    draw(key)
  }
  root.onclick=event=>{
    const control=event.target.closest('button')
    if(busy||!control||control.disabled||!report)return
    const {cmp:key,cmpScene}=control.dataset
    if(cmpScene){
      state.target=cmpScene
      draw('scene')
    }else if(key==='undo'){
      state.device=''
      delete state.title
      draw('device')
    }else if(key==='save'&&removed&&saveCopy)return save()
    else if((key==='play-a'||key==='play-b')&&play){
      const isA=key==='play-a'
      const start=report.from==='current'?'':' · 从'+report.a.choices.get(report.from).name+'开始'
      const a='A · 当前方案'+start
      const b='B · '+(removed?'试减'+catalog[removed.kind].name:state.plan?String(copy.title).slice(0,14):'与 A 相同')+start
      const diff=report.selected.diffs[0]?.row
      const roomId=removed?.roomId??(diff?.a||diff?.b)?.d.roomId
      try{
        play(playbackOptions(report,isA?'a':'b',isA?a:b,isA?b:a,roomId))
      }catch(error){notify('无法打开试演 · '+error.message)}
    }
  }
  draw()
}
