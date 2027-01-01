import {adjustable,apply,catalog,deviceStatus,presets,scenes,sceneOverrides,validSetting} from './model.js'
import {esc,icon} from './icons.js'

// Simulations borrow the project's geometry. Keep edits in small command
// lists until the consultant explicitly asks to create an independent plan.
export function settingsDraft(project){
  const baseline=new Map(scenes(project).map(s=>[s.id,new Map(s.actions.map(a=>[a.id,a.value]))]))
  const kinds=new Map(project.devices.map(d=>[d.id,d.kind]))
  const draft={...project,overrides:sceneOverrides(project),custom:structuredClone(project.custom)}
  const changes=new Map()
  function set(scene,id,value){
    const kind=kinds.get(id)
    if(!baseline.get(scene)?.has(id)||!adjustable(kind))throw Error('这台设备不支持在本场景调节')
    if(!validSetting(kind,value))throw Error('请核对设备的调节范围')
    const original=baseline.get(scene).get(id)
    const key=JSON.stringify([scene,id])
    if(value===original)changes.delete(key)
    else changes.set(key,{scene,id,value})
    if(presets.some(s=>s.id===scene)){
      draft.overrides=draft.overrides.filter(a=>a.id!==id||a.scene!==scene)
      if(value!==original)draft.overrides.push({scene,id,value})
      else{
        const old=sceneOverrides(project).find(a=>a.scene===scene&&a.id===id)
        if(old)draft.overrides.push(old)
      }
    }else{
      const custom=draft.custom.find(s=>s.id===scene)
      if(project.custom.find(s=>s.id===scene).familyDay&&![...changes.values()].some(a=>a.scene===scene))
        custom.familyDay=true
      else delete custom.familyDay
      custom.actions=custom.actions.map(a=>a.id===id?{...a,value}:a)
    }
  }
  function version(target){
    if(!changes.size)throw Error('请先调整目标设定')
    const next=structuredClone(draft)
    const goal=scenes(next).find(s=>s.id===target)
    if(!goal)throw Error('场景已失效，请重新选择')
    apply(next,goal)
    return next
  }
  return {draft,set,version,baseline,get count(){return changes.size}}
}

export function newVersion(source,title){
  const name=String(title??'').trim()
  if(!name||name.length>40)throw Error('请填写 1 至 40 个字的方案名称')
  const copy=structuredClone(source)
  delete copy.commission
  delete copy.updated
  return {...copy,id:crypto.randomUUID(),title:name,revision:0,demo:false}
}

export function tuning(project,{storeCopy,openCopy,decide}){
  const session=settingsDraft(project)
  let active=false,chosen,writing=false,name=project.title.slice(0,29)+' · 调整版'
  const baseline=(scene,id)=>session.baseline.get(scene).get(id)
  function mount(panel,{trial,index,pause,rebuild,replay,close,message,preview}){
    const leg=trial.legs[index]
    const items=leg?.step.items.filter(d=>adjustable(d.kind))||[]
    const {target,from}=trial
    const box=document.createElement('div')
    box.className='tuning'
    // Consume panel clicks here, including keyboard activation, before the
    // transport handles them. Do not change the camera while choosing a lamp.
    box.onclick=e=>e.stopPropagation()
    const anchor=panel.querySelector('.run-tip')
    if(!active||!items.length){
      const dirty=session.count
      box.innerHTML='<button data-tune="open" '+(items.length?'':'disabled')+'>'+icon('SlidersHorizontal',15)+
        (items.length?'现场调节'+(dirty?' · '+dirty:''):'本间无可调设备')+'</button>'+
        '<button data-tune="compare">'+icon('Copy',15)+'方案对比</button>'
      box.querySelector('[data-tune=open]').onclick=()=>{
        pause()
        active=true
        rebuild('after')
      }
      box.querySelector('[data-tune=compare]').onclick=()=>{
        if(!close())return
        decide({from,target})
      }
      if(anchor)anchor.before(box)
      else panel.append(box)
      return
    }
    const item=items.find(d=>d.id===chosen)||items[0]
    chosen=item.id
    const {mode}=catalog[item.kind]
    const describe=value=>deviceStatus({kind:item.kind,value})
    const old=baseline(target,chosen)
    const input=mode==='percent'?'<input data-adjust type="range" min="0" max="100" value="'+item.after+'" aria-label="目标百分比">':
      '<select data-adjust aria-label="目标状态">'+(mode==='switch'?[0,1]:[0,...Array.from({length:15},(_,i)=>16+i)]).map(n=>
        '<option value="'+n+'" '+(item.after===n?'selected':'')+'>'+esc(describe(n))+'</option>').join('')+'</select>'
    box.classList.add('open')
    box.innerHTML='<div class="tune-title"><b>'+esc(leg.room.name)+' · '+esc(trial.name)+'</b><button data-tune="back">看明细</button></div>'+
      '<select data-tune="device" aria-label="选择调节设备">'+items.map(d=>'<option value="'+esc(d.id)+'" '+(d===item?'selected':'')+'>'+
        esc((d.point||'')+'　'+d.name+(d.ordinal?' '+d.ordinal:''))+'</option>').join('')+'</select>'+
      '<div class="tune-values"><span>原方案 '+esc(describe(old))+'</span><strong>'+esc(item.toText)+'</strong></div>'+input+
      '<div class="tune-row"><button data-tune="reset">恢复这台</button><button data-tune="replay">'+icon('Play',14)+'重播本间</button></div>'+
      '<label>新版本名称<input data-tune="name" maxlength="40" value="'+esc(name)+'"></label>'+
      '<button data-tune="save"></button><div class="tune-status" role="status"></div>'
    const el=k=>box.querySelector('[data-tune="'+k+'"]')
    const save=el('save')
    const control=box.querySelector('[data-adjust]')
    const status=box.querySelector('.tune-status')
    function refresh(){
      const value=Number(control.value)
      box.querySelector('strong').textContent=describe(value)
      el('reset').disabled=old===value
      save.disabled=!session.count
      save.textContent=session.count?'另存并打开 · '+session.count+' 项修改':'调节后可另存为新方案'
    }
    refresh()
    el('name').oninput=e=>{name=e.target.value}
    el('device').onchange=e=>{chosen=e.target.value;rebuild('after')}
    el('back').onclick=()=>{active=false;rebuild('after')}
    el('reset').onclick=()=>{session.set(target,chosen,old);rebuild('after')}
    el('replay').onclick=()=>replay()
    control.oninput=()=>{
      try{
        session.set(target,chosen,Number(control.value))
        refresh()
        preview(chosen)
      }catch(error){message(error.message)}
    }
    control.onchange=()=>rebuild('after',true)
    save.onclick=async()=>{
      if(writing)return
      const film=panel.closest('dialog')
      try{
        writing=true
        film.inert=true
        save.textContent='正在另存…'
        const next=await storeCopy(session.version(target),name)
        writing=false
        close(true)
        openCopy(next)
      }catch(error){
        status.textContent='未保存 · '+error.message
        refresh()
      }finally{writing=false;film.inert=false}
    }
    panel.replaceChildren(box)
  }
  return {mount,project:session.draft,get dirty(){return session.count>0},allowClose:()=>!writing&&(!session.count||confirm('现场调节还没有另存。放弃这次调整并退出？'))}
}
