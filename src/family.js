import {adjustable,scenes,validSetting} from './model.js'
import {readBrief} from './recognition.js'
import {esc,icon} from './icons.js'

const limit=24
const roles={
  '爸爸':['07:00','23:00',80],
  '妈妈':['07:15','22:30',70],
  '长辈':['06:30','21:30',60],
  '孩子':['07:30','21:00',55],
  '家人':['07:30','22:30',75]
}
const lamps=['light','spot','pendant','strip']
const preference=kind=>lamps.includes(kind)?'light':kind
const bedroom=r=>r.type==='bedroom'||r.type==='kids'
const supported=d=>['light','curtain','ac','night'].includes(preference(d.kind))
const pad=n=>String(n).padStart(2,'0')
const minutes=s=>Number(s.slice(0,2))*60+Number(s.slice(3))
const time=t=>(t>=1440?'次日 ':'')+pad(Math.floor(t/60)%24)+':'+pad(t%60)
const validTime=t=>typeof t==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t)
// The renderer accepts six fixed skies. Keep the precise clock local.
function sky(t){
  const hour=t%1440/60
  return hour<5?23:hour<10?8:hour<15?12:hour<18?17:hour<20?18:hour<22?21:23
}
const roomFor=(p,m)=>p.rooms.find(r=>r.id===m.roomId&&r.type===m.roomType)
const roomTitle=(p,r)=>(p.floors.length>1?p.floors.find(f=>f.id===r.floor)?.name+' · ':'')+r.name

function needs(p){
  const text=[p.profile,p.needs,p.preferences].filter(Boolean).join('。')
  const tags=readBrief(text,p.floors).labels
  return label=>{
    const tag=tags.find(t=>t.label===label)
    return tag?!tag.excluded:undefined
  }
}

export function newMember(p,role,people=[]){
  if(people.length>=limit)throw Error('每户最多登记 '+limit+' 位成员')
  if(!Object.hasOwn(roles,role))throw Error('请选择家庭成员类型')
  const [wake,bed,curtain]=roles[role]
  const bedrooms=p.rooms.filter(bedroom)
  const adults=bedrooms.filter(r=>r.type==='bedroom')
  const vacant=r=>!people.some(m=>m.roomId===r.id)
  const preferred=role==='孩子'?bedrooms.find(r=>r.type==='kids'&&vacant(r)):
    role==='长辈'?adults.find(r=>/长辈|老人|父母/.test(r.name)):
    role==='家人'?bedrooms.find(vacant):adults.find(r=>r.name.includes('主卧'))||adults[0]
  const r=preferred||bedrooms.find(vacant)||bedrooms[0]
  let name=role,n=1
  while(people.some(m=>m.name.trim()===name))name=role+' '+(++n)
  const light=p.comfort.soft?35:Math.min(p.comfort.brightness,role==='长辈'?40:55)
  const night=(needs(p)('起夜')??(role==='长辈'))?16:0
  return {name,role,roomId:r?.id||'',roomType:r?.type||'',wake,bed,light,curtain,ac:p.comfort.temp,night}
}

// Suggestions are an explicit starting point. The archive and the schedule
// always use the people the consultant has actually added.
export function suggestedFamily(p){
  const wants=needs(p)
  const count=p.profile?.match(/([一两二三四五六七八九十]|\d{1,2})\s*(?:口|人(?:家庭|同住|入住|居住))/)?.[1]
  const size=Number(count)||(count==='两'?2:'零一二三四五六七八九十'.indexOf(count))
  const extra=[]
  if(wants('亲子'))extra.push('孩子')
  if(wants('长辈'))extra.push('长辈')
  const total=size>0&&size<=limit?size:extra.length+2
  const chosen=total>=extra.length+2&&extra.includes('孩子')?['爸爸','妈妈']:[]
  chosen.push(...extra.slice(0,total))
  while(chosen.length<total)chosen.push('家人')
  const people=[]
  for(const role of chosen)people.push(newMember(p,role,people))
  return people
}

function validate(p,people){
  if(people.length>limit)throw Error('每户最多登记 '+limit+' 位成员')
  const names=new Set()
  for(const [i,m] of people.entries()){
    const who='第 '+(i+1)+' 位成员'
    if(!m||typeof m.name!=='string'||!m.name.trim()||m.name.length>16)throw Error(who+'的称呼应为 1 至 16 个字')
    if(names.has(m.name.trim()))throw Error(who+'的称呼重复，请换一个称呼')
    names.add(m.name.trim())
    if(!roomFor(p,m))throw Error(who+'的房间未选择或用途已更改，请重新指定')
    if(!validTime(m.wake)||!validTime(m.bed)||m.wake===m.bed)throw Error(who+'需要两个不同的有效起居时间')
    for(const key of ['light','curtain','ac','night']){
      if(!validSetting(key,m[key]))throw Error(who+'的亮度、开度应为 0–100%，空调为 0 或 16–30 °C')
    }
  }
}

function sharedSettings(group){
  const lowest=key=>Math.min(...group.map(m=>m[key]))
  const wake=Math.max(...group.map(m=>minutes(m.wake)))
  const bed=Math.min(...group.map(m=>minutes(m.bed)+(m.bed<m.wake?1440:0)))
  const ac=lowest('ac')===0?0:Math.round(group.reduce((n,m)=>n+m.ac,0)/group.length)
  return {wake,bed,light:lowest('light'),curtain:lowest('curtain'),night:lowest('night'),ac}
}

function roomActions(p,m,mode){
  const result=[]
  for(const d of p.devices){
    if(d.roomId!==m.roomId||!supported(d))continue
    const key=preference(d.kind)
    let value=m[key]
    if(mode==='morning'&&key==='night'||mode==='sleep'&&['light','curtain'].includes(key))value=0
    result.push({id:d.id,value})
  }
  return result
}

// Public scenes are resolved from the project's own presets, including
// edited values. Never recruit a sleeping space, a lock or a security device.
function communal(p,occupied,first,last,count){
  const wants=needs(p)
  const choices=scenes(p)
  const result=[]
  const used=new Set()
  const rooms=p.rooms.filter(r=>!occupied.has(r.id)&&!bedroom(r))
  const candidates=p.devices.filter(d=>adjustable(d.kind)&&rooms.some(r=>r.id===d.roomId))
  function add(t,mode,name,types,filter=()=>true){
    if(t<=first||t>=last)return
    const eligible=new Set(rooms.filter(r=>types.includes(r.type)).map(r=>r.id))
    const ids=new Set(candidates.filter(d=>eligible.has(d.roomId)&&filter(d)).map(d=>d.id))
    const scene=choices.find(s=>s.id===mode)
    const actions=scene.actions.filter(a=>ids.has(a.id))
    if(!actions.length)return
    actions.forEach(a=>used.add(a.id))
    result.push({t,mode,name,actions,icon:scene.icon})
  }
  const quiet=d=>d.kind!=='tv'&&d.kind!=='speaker'
  if(count>1&&first+30<720)add(first+30,'morning','早餐',['dining','kitchen'],quiet)
  if(first+60<17*60){
    if(wants('办公'))add(Math.max(540,first+60),'morning','居家办公',['study'],quiet)
    else add(Math.max(510,first+60),'away','离家',['entry','living','dining','kitchen'],quiet)
  }
  add(17*60,'home','回家',['entry','living'],quiet)
  add(18*60+30,'dinner',count>1?'家庭晚餐':'晚餐',['dining','kitchen'],quiet)
  if(wants('观影')){
    const screen=rooms.find(r=>r.type==='living'&&candidates.some(d=>d.roomId===r.id&&d.kind==='tv'))
    if(screen)add(20*60,'cinema','客厅观影',['living'],d=>d.roomId===screen.id)
  }
  if(used.size){
    const scene=choices.find(s=>s.id==='sleep')
    result.push({t:last,mode:'sleep',name:'公区晚安',actions:scene.actions.filter(a=>used.has(a.id)),icon:scene.icon})
  }
  return result
}

// Anonymous names, IDs and coarse light settings can be kept in an offline
// customer copy. Member names and precise times are only used in the store panel.
function addScene(custom,name,hour,icon,actions,generated=false){
  let id='day-'+(custom.length+1),n=1,title=name
  while(custom.some(s=>s.id===id))id+='x'
  while(custom.some(s=>s.name===title))title=name+' '+(++n)
  const scene={id,name:title,hour,icon,actions:actions.map(({id,value})=>({id,value}))}
  if(generated)scene.familyDay=true
  custom.push(scene)
  return id
}

export function familyDay(p,people){
  validate(p,people)
  const groups=new Map()
  const events=[],notes=[]
  for(const m of people){
    if(!groups.has(m.roomId))groups.set(m.roomId,[])
    groups.get(m.roomId).push(m)
  }
  for(const [roomId,group] of groups){
    const title=roomTitle(p,roomFor(p,group[0]))
    const prefs={roomId,...sharedSettings(group)}
    const {wake,bed,light,curtain,night,ac}=prefs
    if(wake>=bed)throw Error(title+'的同住成员没有共同清醒时段，请核对房间或作息')
    const morning=roomActions(p,prefs,'morning')
    if(!morning.length){
      notes.push(title+'没有照明、窗帘、空调或夜灯，已跳过。')
      continue
    }
    if(group.length>1)notes.push(title+'按 '+time(wake)+' 起床、'+time(bed)+' 入睡。同室取较低亮度和开度，空调取均值，有人关闭则关闭。')
    const details=(mode)=>{
      const values=mode==='morning'?{light:light?'亮灯 '+light+'%':'熄灯',curtain:curtain?'开帘 '+curtain+'%':'合帘'}:
        {light:'熄灯',curtain:'合帘',night:night?'夜灯 '+night+'%':'关夜灯'}
      values.ac=ac?ac+' °C':'关空调'
      const keys=new Set(p.devices.filter(d=>d.roomId===roomId).map(d=>preference(d.kind)))
      return Object.entries(values).filter(([key])=>keys.has(key)).map(([,v])=>v).join(' · ')
    }
    events.push(
      {t:wake,roomId,mode:'morning',name:'晨起',icon:'Sunrise',actions:morning,detail:details('morning')},
      {t:bed,roomId,mode:'sleep',name:'睡眠',icon:'MoonStar',actions:roomActions(p,prefs,'sleep'),detail:details('sleep')}
    )
  }
  if(events.length){
    const first=Math.min(...events.map(e=>e.t)),last=Math.max(...events.map(e=>e.t))
    events.unshift(...communal(p,groups,first,last,people.length))
    events.sort((a,b)=>a.t-b.t)
  }
  const custom=(p.custom||[]).filter(s=>!s.familyDay)
  const moments=events.map(({name,t,mode,icon,actions,roomId,detail},index)=>{
    const target=addScene(custom,pad(index+1)+' · '+name,sky(t),icon,actions,true)
    const ids=new Set(actions.map(a=>a.id))
    const linked=new Set(p.devices.filter(d=>ids.has(d.id)).map(d=>d.roomId))
    const place=p.rooms.filter(r=>linked.has(r.id)).map(r=>roomTitle(p,r)).join('、')
    return {target,roomId:roomId||(linked.size===1?[...linked][0]:undefined),mode,place,detail,
      count:actions.length,icon,name,clock:time(t),label:time(t)+' '+name}
  })
  return {custom,moments,notes}
}

export function profileCopy(p,people){
  validate(p,people)
  const next=structuredClone(p)
  next.household=people.map(({name,role,roomId,roomType,wake,bed,light,curtain,ac,night})=>
    ({name:name.trim(),role,roomId,roomType,wake,bed,light,curtain,ac,night}))
  return next
}

export function familyCopy(p,people,plan=familyDay(p,people)){
  if(!plan.moments.length)throw Error('请添加成员并为其房间配置可联动的设备')
  const next=profileCopy(p,people)
  next.custom=structuredClone(plan.custom)
  if(p.custom?.some(s=>s.familyDay&&s.id===p.scene))next.scene=''
  return next
}

export function playDay(p,people,index){
  const plan=familyDay(p,people)
  const project=familyCopy(p,people,plan)
  const targets=new Map(project.custom.map(s=>[s.id,s]))
  const values=new Map()
  function update(target){
    for(const {id,value} of targets.get(target).actions)values.set(id,value)
  }
  // Start in the previous night's state. Each chapter has its own start
  // snapshot so a direct seek yields exactly the same result as full play.
  for(const m of plan.moments)if(m.mode==='sleep')update(m.target)
  const sequence=plan.moments.map(({target,label,roomId})=>{
    const actions=Array.from(values,([id,value])=>({id,value}))
    const from=addScene(project.custom,'联动前',23,'MoonStar',actions)
    update(target)
    return {from,target,label,roomId}
  })
  if(index!==undefined){
    if(!sequence[index])throw Error('该时段已变更，请重新选择')
    return {project,...sequence[index],startName:index?'上一时段':'前夜'}
  }
  return {project,...sequence[0],label:'一家人的一天',sequence}
}

export function playMember(p,m,mode){
  validate(p,[m])
  if(!['morning','sleep','night'].includes(mode))throw Error('请选择晨起、睡眠或起夜')
  const project=structuredClone(p)
  const sleeping=roomActions(p,m,'sleep')
  const waking=roomActions(p,m,'morning')
  const lampIds=new Set(p.devices.filter(d=>d.kind==='night').map(d=>d.id))
  const atNight=mode==='night'
  const morning=mode==='morning'
  const start=morning?sleeping:atNight?sleeping.map(a=>lampIds.has(a.id)?{id:a.id,value:0}:a):waking
  const goal=morning?waking:atNight?sleeping.filter(a=>lampIds.has(a.id)&&a.value):sleeping
  if(!goal.length)throw Error(atNight?'请在有夜灯的房间设置起夜亮度':'这间房还没有可联动的设备')
  const label=morning?'个人晨起':atNight?'起夜照明':'个人睡眠'
  const from=addScene(project.custom,'联动前',morning||atNight?23:8,'Sparkles',start)
  const hour=atNight?23:sky(minutes(morning?m.wake:m.bed))
  const target=addScene(project.custom,label,hour,morning?'Sunrise':'MoonStar',goal)
  return {project,from,target,roomId:m.roomId,label,startName:morning?'睡眠':atNight?'夜灯关闭':'晨起'}
}

const option=(key,text,value)=>'<option value="'+esc(key)+'"'+(key===value?' selected':'')+'>'+esc(text)+'</option>'
const disabled=condition=>condition?' disabled':''
const preferences=[
  ['light','晨起亮度','Lightbulb'],
  ['curtain','晨起开帘','Blinds'],
  ['ac','空调温度','AirVent'],
  ['night','起夜亮度','LampWallDown']
]
function fields(p,m){
  const room=roomFor(p,m)
  const local=new Set(p.devices.filter(d=>room&&d.roomId===room.id).map(d=>preference(d.kind)))
  const rooms=p.rooms.map(r=>option(r.id,roomTitle(p,r),room?.id)).join('')
  return `<div class="fam-fields">
    <label>称呼<input data-pref="name" maxlength="16" required value="${esc(m.name)}" autocomplete="off"></label>
    <label>所在房间<select data-pref="roomId" required>${option('','请选择房间',room?.id||'')}${rooms}</select></label>
    <label>起床时间<input data-pref="wake" type="time" required value="${esc(m.wake)}"></label>
    <label>睡眠时间<input data-pref="bed" type="time" required value="${esc(m.bed)}"></label>
    ${preferences.map(([key,text,symbol])=>`<label>
      <span>${icon(symbol,15)}${text}</span>
      <span class="fam-unit"><input data-pref="${key}" type="number" step="1" required min="0" max="${key==='ac'?30:100}" value="${esc(m[key])}" ${disabled(!local.has(key)&&validSetting(key,m[key]))}>
      <i>${key==='ac'?'°C':'%'}</i></span>
      ${local.has(key)?'':'<small>本房未配</small>'}</label>`).join('')}
    </div>
    <p>填 0 表示关闭，空调开启时可设 16–30 °C。入睡时熄灯、合帘，按起夜亮度留灯。</p>`
}

function timeline(moments){
  return moments.map(({clock,name,icon:symbol,place,count,detail},i)=>
    `<button type="button" data-moment="${i}" title="单独试演此时段">
       <span class="fam-clock">${clock}</span><span class="fam-tick">${icon(symbol,16)}</span>
       <span><b>${name}</b> · ${esc(place)}<small>${esc(detail||count+' 台设备联动')}</small></span>
       ${icon('Play',15)}
     </button>`).join('')
}

export function mountFamily(root,{project:p,save,saveCopy,play,state={}}){
  root.dataset.dirty='false'
  if(!p.rooms?.length){
    root.innerHTML='<p role="status">还没有房间，请先完成户型设置。</p>'
    return
  }
  const choices=scenes(p).filter(s=>s.actions.some(a=>p.devices.some(d=>d.id===a.id&&validSetting(d.kind,a.value))))
  const draft=()=>structuredClone(Array.isArray(p.household)?p.household:[]).map(m=>
    m&&typeof m.name==='string'?m:{...newMember(p,'家人'),name:''})
  state.people??=draft()
  state.selected??=0
  state.mode??='original'
  if(!choices.some(s=>s.id===state.scene))state.scene=(choices.find(s=>s.id==='morning')||choices[0])?.id
  state.title??=p.title.replace(/ · 家庭版$/, '').slice(0,30)+' · 家庭版'
  const host=document.createElement('div')
  host.className='fam'
  root.replaceChildren(host)
  const find=selector=>host.querySelector(selector)
  const button=key=>find('[data-family="'+key+'"]')
  const selected=()=>state.people[state.selected]
  const dirty=()=>JSON.stringify(p.household||[])!==JSON.stringify(state.people)
  let busy=false

  function message(text,error=false){
    const box=find('.fam-status')
    box.textContent=text
    box.classList.toggle('fam-error',error)
    if(error)box.focus()
  }

  function refresh(){
    const people=state.people
    const person=selected()
    let plan,issue,invalid
    try{validate(p,people)}catch(e){invalid=e.message}
    if(invalid)issue=invalid
    else try{plan=familyDay(p,people)}catch(e){issue=e.message}
    const moments=plan?.moments||[]
    const room=person&&roomFor(p,person)
    const changed=dirty()
    root.dataset.dirty=String(changed)
    const local=room?p.devices.filter(d=>d.roomId===room.id&&supported(d)):[]
    const personal=state.mode!=='original'
    const canPlay=personal?room&&local.length&&!invalid:choices.length
    const missingNight=state.mode==='night'&&(!local.some(d=>d.kind==='night')||!person?.night)
    const formError=find('.fam-form-error')
    formError.textContent=invalid||''
    formError.hidden=!invalid
    const saved=button('save')
    saved.disabled=!!invalid||!changed
    button('reset').disabled=!changed
    button('day').disabled=!moments.length
    button('copy').disabled=!moments.length||!state.title.trim()
    button('single').disabled=!canPlay||missingNight
    find('[data-family-scene]').hidden=personal
    find('.fam-preview p').textContent=!personal?choices.length?'从当前设备状态试演原方案场景。':'还没有可试演的设备。':
      missingNight?'需要本房有夜灯，且起夜亮度高于 0%。':
      room&&local.length?'只试演'+roomTitle(p,room)+'的个人设置。同室合用效果请看一天。':'请指定有可用设备的房间。'
    find('.fam-counter').textContent=people.length+' 人入住 · '+moments.length+' 个时段'
    find('.fam-dirty').textContent=changed?'档案有修改，尚未保存':people.length?'与本机档案一致':'仅保存到本机'
    find('.fam-note').innerHTML=issue?'<p class="fam-error" role="alert">'+esc(issue)+'</p>':
      plan.notes.map(s=>'<p>'+esc(s)+'</p>').join('')
    find('.fam-track').innerHTML=timeline(moments)||'<div class="fam-empty">'+icon('Sunrise',30)+
      '<strong>'+(people.length?'暂时无法编排':'从晨起到睡眠')+'</strong><p>'+
      (people.length?'请核对家庭档案和房间设备。':'添加成员后，按作息安排晨起和睡眠。用餐、办公、观影会结合需求和已有设备穿插在一天中。')+'</p></div>'
  }

  function render(){
    const people=state.people
    const m=selected()
    if(!m)state.mode='original'
    const suggested=!m?suggestedFamily(p):[]
    const modes=[['original','原方案场景'],['morning','个人晨起'],['sleep','个人睡眠'],['night','起夜照明']]
    host.innerHTML=`<fieldset class="fam-layout" aria-label="家庭档案和一日故事">
      <div class="fam-column">
        <section class="fam-card">
          <div class="fam-heading"><h3>家庭成员</h3><span class="fam-dirty"></span></div>
          <div class="fam-add" role="group" aria-label="添加成员">${Object.keys(roles).map(role=>
            `<button data-add="${role}" aria-label="添加${role}"${disabled(people.length>=limit)}>${icon('Plus',13)}${role}</button>`).join('')}</div>
          ${people.length>=limit?'<p>已达到每户 24 位成员的上限。</p>':''}
          ${!m?`<div class="fam-suggest">
            <b>也可以从 ${suggested.length} 人示例开始</b>
            <p>${esc(suggested.map(m=>m.name).join('、'))}。可逐人修改房间、作息和偏好。</p>
            <button data-family="suggest">${icon('Sparkles',15)}采用建议并调整</button>
          </div>`:`
          <div class="fam-tabs" role="group" aria-label="选择成员">${people.map((member,i)=>
            `<button data-person="${i}" aria-pressed="${state.selected===i}">${esc(member.name||'未命名')}</button>`).join('')}</div>
          ${fields(p,m)}
          <div class="fam-remove"><button data-family="remove">${icon('Trash2',14)}移除此成员</button></div>`}
          <p class="fam-form-error fam-error" role="alert" hidden></p>
          <div class="fam-actions">
            <button data-family="reset">${icon('RotateCcw',14)}撤销更改</button>
            <button data-family="save" class="fam-primary">${icon('Check',16)}保存家庭档案</button>
          </div>
          <p>档案保留在本机。保存档案不改动方案中的设备和场景。</p>
        </section>
        <section class="fam-card fam-preview">
          <h3>单场试演</h3>
          <div class="fam-actions">
            <select data-family-mode aria-label="试演方式">${modes.slice(0,m?4:1).map(([key,text])=>option(key,text,state.mode)).join('')}</select>
            <select data-family-scene aria-label="原方案场景"${disabled(!choices.length)}>${choices.map(s=>option(s.id,s.name,state.scene)).join('')||'<option>暂无场景</option>'}</select>
            <button data-family="single">${icon('Play',15)}试演</button>
          </div>
          <p></p>
        </section>
      </div>
      <section class="fam-card fam-day">
        <div class="fam-heading">
          <div><h3>一家人的一天</h3><small class="fam-counter"></small></div>
          <button data-family="day" class="fam-primary">${icon('Play',16)}试演一天</button>
        </div>
        <div class="fam-note"></div>
        <div class="fam-track"></div>
        <div class="fam-export">
          <label>独立方案名称<input data-family-title maxlength="40" required value="${esc(state.title)}"></label>
          <button data-family="copy">${icon('Copy',15)}另存并打开</button>
        </div>
        <p>另存会把时段加为独立场景，保留原有预设。打开新方案再导出，客户能试用这些场景，成员称呼和具体作息留在本机。</p>
      </section>
    </fieldset>
    <div class="fam-status" role="status" tabindex="-1"></div>`
    for(const b of host.querySelectorAll('button'))b.type='button'
    refresh()
  }

  host.oninput=e=>{
    if(busy)return
    const input=e.target
    const key=input.dataset.pref
    const m=selected()
    message('')
    if(key&&m){
      m[key]=input.type==='number'?input.valueAsNumber:input.value
      if(key==='roomId'){
        m.roomType=p.rooms.find(r=>r.id===m.roomId)?.type||''
        render()
        find('[data-pref=roomId]').focus({preventScroll:true})
        return
      }
      if(key==='name')find('[data-person="'+state.selected+'"]').textContent=m.name||'未命名'
    }else if(input.hasAttribute('data-family-mode'))state.mode=input.value
    else if(input.hasAttribute('data-family-scene'))state.scene=input.value
    else if(input.hasAttribute('data-family-title')){
      state.title=input.value
      input.setCustomValidity(state.title.trim()?'':'请填写新方案名称')
    }
    refresh()
  }

  async function persist(copy){
    const next=copy?familyCopy(p,state.people):profileCopy(p,state.people)
    const action=button(copy?'copy':'save')
    busy=true
    action.textContent=copy?'正在另存…':'正在保存…'
    find('fieldset').disabled=true
    host.setAttribute('aria-busy','true')
    try{
      if(copy)await saveCopy(next,state.title.trim())
      else{
        await save(next)
        state.people=draft()
      }
    }finally{
      busy=false
      host.removeAttribute('aria-busy')
      if(host.parentNode===root)render()
    }
    if(host.parentNode===root)message(copy?'已另存独立方案':'家庭档案已保存到本机')
  }

  host.onclick=async e=>{
    const b=e.target.closest('button')
    if(busy||!b||b.disabled)return
    e.preventDefault()
    const {family,add,person,moment}=b.dataset
    const people=state.people
    message('')
    try{
      if(moment!==undefined)return play(playDay(p,people,+moment))
      if(person!==undefined)state.selected=+person
      else if(add){
        people.push(newMember(p,add,people))
        state.selected=people.length-1
        state.mode='morning'
      }else if(family==='suggest'){
        state.people=suggestedFamily(p)
        state.selected=0
        state.mode='morning'
      }else if(family==='remove'){
        people.splice(state.selected,1)
        state.selected=Math.max(0,Math.min(state.selected,people.length-1))
      }else if(family==='reset'){
        state.people=draft()
        state.selected=0
      }else if(family==='single'){
        if(state.mode!=='original')return play(playMember(p,selected(),state.mode))
        const target=choices.find(s=>s.id===state.scene)
        if(!target)throw Error('请选择可试演的场景')
        return play({project:structuredClone(p),from:'current',target:target.id,label:target.name})
      }else if(family==='day')return play(playDay(p,people))
      else if(family==='save'||family==='copy'){
        await persist(family==='copy')
        return
      }
      render()
    }catch(error){
      message(error.message||'操作未完成，请重试',true)
    }
  }
  render()
}
