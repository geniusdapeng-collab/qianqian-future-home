import {atelier} from './atelier.js'
import {finishesReady} from './surfaces.js'
import {experience} from './experience.js'
import {icon,esc,logo} from './icons.js'
import {openIntake} from './intake.js'
import {checkLayout} from './recognition.js'
import {decorName} from './decor.js'
import {mountEngine} from './engine.js'
import {showOutput} from './outputs.js'
import {apply,scenes,catalog,naturalPalette,makeDemo,makeVilla,configure} from './model.js'
import {archive} from './archive.js'
import {totals,pointNumbers,pointCode} from './pricing.js'
import {customerHtml} from './pack.js'
import {openLightbox} from './lightbox.js'
import {decisions} from './decisions.js'
import {newVersion,tuning} from './tuning.js'
import {pruneCommission} from './commission.js'
import './main.css'

const root=document.querySelector('#app')
const pages={home:['Box','空间体验'],plan:['MapPin','安装点位'],list:['List','设备清单'],quote:['ReceiptText','项目报价']}
root.innerHTML=`<header class="appbar"><div class="brand-set">${logo}<span></span><button id="library" title="方案库">${icon('FolderOpen',17)}<span>方案库</span>${icon('ChevronDown',14)}</button></div>
  <nav>${Object.entries(pages).map(([id,[i,label]])=>`<button data-page="${id}">${icon(i,17)}${label}</button>`).join('')}<button id="decide">${icon('Waypoints',17)}家庭方案</button></nav>
  <div class="top-actions">
    <button id="new" class="fh-btn" title="新建方案">${icon('Plus',17)}<span>新建</span></button>
    <button id="edit" class="fh-btn" title="编辑方案">${icon('SquarePen',16)}<span>编辑方案</span></button>
    <button id="share" class="fh-btn primary" title="导出客户演示">${icon('Download',16)}<span>导出演示</span></button>
  </div></header>
  <main id="stage"><div class="generating">正在打开方案库…</div></main>
  <dialog class="fh-dialog" id="pop"></dialog>
  <div id="toast" role="status" hidden></div><button id="unsaved" hidden></button>`
const $=s=>document.querySelector(s)
const stage=$('#stage'),pop=$('#pop')
let project,db,destroy,page='home',timer,toastTimer,floor,dirty=false,serial=0,generating=false
const pending=new Set()
const pricing={totals,pointNumbers,pointCode}
function toast(message){
  let el=$('#toast')
  const dialog=document.querySelector('dialog[open]')
  if(dialog){
    if(!dialog.querySelector('.inline-toast'))dialog.insertAdjacentHTML('afterbegin','<div class="inline-toast" role="alert"></div>')
    el=dialog.querySelector('.inline-toast')
  }
  clearTimeout(toastTimer)
  el.hidden=false;el.textContent=message
  toastTimer=setTimeout(()=>el.hidden=true,4200)
}
function warning(message){
  $('#unsaved').hidden=!message
  $('#unsaved').textContent=message||''
}
function remember(id){
  try{localStorage.setItem('fh-selected',id)}catch{toast('浏览器阻止了记录最近方案')}
}
async function flush(){
  clearTimeout(timer)
  if(!dirty)return Promise.all(pending)
  if(!db){warning('临时体验 · 存储不可用，关闭后修改会丢失');return}
  const current=project,n=serial
  if(current.commission)current.commission=pruneCommission(current)
  const job=db.write(current)
  dirty=false
  pending.add(job)
  try{
    await job
    if(current===project&&n===serial)warning('')
  }catch(error){
    if(current===project){dirty=true;warning('未保存 · '+error.message)}
    throw error
  }finally{pending.delete(job)}
}
function changed(){
  dirty=true;serial++
  clearTimeout(timer)
  timer=setTimeout(()=>flush().catch(e=>toast(e.message)),210)
}
async function persist(next){
  if(!db)throw Error('存储不可用，请先允许此站点使用本机存储')
  const job=db.write(next)
  pending.add(job)
  try{await job;return next}finally{pending.delete(job)}
}
async function storeCopy(source,title){
  await flush()
  return persist(newVersion(source,title))
}
function openCopy(copy){
  activate(copy)
  toast('已另存并打开「'+copy.title+'」，原方案保留在方案库中')
}
function decide(start={}){
  const source=project
  decisions(source,{...start,pricing,storeCopy,openCopy,
    async list(){
      await flush()
      if(!db)return [source]
      const all=await db.all()
      return [source,...all.filter(item=>item.id!==source.id)]
    },
    async commit(next,key){
      if(source!==project||next.id!==source.id||dirty)throw Error('原方案已变化，请重新打开后再保存')
      const snapshot=structuredClone(source)
      snapshot[key]=structuredClone(next[key])
      await persist(snapshot)
      // Keep existing geometry and device references held by the active view.
      Object.assign(source,{[key]:snapshot[key],revision:snapshot.revision,updated:snapshot.updated})
    }
  }).catch(e=>toast('无法打开家庭方案 · '+e.message))
}
function home(target,p,level,callbacks){
  return experience(target,p,{atelier,photos:openLightbox,changed,toast,go,quote:()=>totals(p,catalog),
    pricing,editTrial:()=>tuning(p,{storeCopy,openCopy,decide}),floor:level,onFloor:id=>floor=id,...callbacks})
}
function go(next,prepared){
  destroy?.();destroy=null
  page=next
  for(const b of document.querySelectorAll('nav button'))b.setAttribute('aria-current',b.dataset.page===page?'page':'false')
  if(page==='home'){
    if(prepared){
      stage.replaceChildren(prepared.host.firstElementChild)
      destroy=prepared.destroy
    }else destroy=home(stage,project,floor)
  }else showOutput(stage,page,project,{catalog,changed,go,toast,floor})
}
function activate(p,prepared){
  // Only restyle the original, unmodified sample palette. Never change customer colours.
  const legacy={wood:'#bb895d',accent:'#6f8155',fabric:'#e7d8c3',rug:'#c9b79e'}
  if(p.id==='sample'&&p.demo&&p.style==='自然原木'&&Object.entries(legacy).every(([k,v])=>p.palette?.[k]===v)){
    p.palette={...naturalPalette}
  }
  project=p;floor=p.floors[0].id
  dirty=false
  if(db){warning('');remember(p.id)}
  go('home',prepared)
}
function overlay(p,actions){
  const host=document.createElement('div')
  host.className='engine-overlay'
  host.onkeydown=e=>e.stopPropagation()
  document.body.append(host)
  try{
    const engine=mountEngine(host,p,actions)
    root.inert=true
    return {...engine,close(){
      root.inert=false
      engine.destroy()
      host.remove()
    }}
  }catch(error){host.remove();throw error}
}
function previewEngine(){
  pop.close()
  try{
    const engine=overlay(project,{onClosePreview:()=>engine.close()})
  }catch(error){toast('无法打开引擎预览 · '+error.message)}
}

// Yield between real tasks so that the UI can paint. Fast local builds have
// no minimum duration. Waiting for the renderer and storage is event-driven.
const nextPaint=()=>new Promise(resolve=>requestAnimationFrame(resolve))
async function prepare(draft,original,engine){
  await nextPaint()
  if(!db)throw Error('本机存储不可用，暂时无法保存。请允许此站点使用本机存储。')
  for(const f of draft.floors){
    const issue=checkLayout(draft.rooms.filter(r=>r.floor===f.id))
    if(issue)throw Error(f.name+' · '+issue)
  }
  engine.update({stage:1,detail:'正在构建 '+draft.floors.length+' 层、'+draft.rooms.length+' 个空间'})
  await nextPaint()
  const p=configure(structuredClone(draft),original)
  if(p.commission)p.commission=pruneCommission(p)
  const styles=new Set(p.rooms.map(r=>decorName(p,r)))
  engine.update({stage:2,project:p,detail:'搭配家具与材质 · '+[...styles].join('、')})
  await finishesReady
  await nextPaint()
  engine.update({stage:3,detail:'正在将 '+p.devices.length+' 台设备与场景关联'})
  await nextPaint()
  apply(p,scenes(p)[0])
  engine.update({stage:4,detail:'正在绘制首幅三维画面'})
  await nextPaint()

  // Keep the old view alive until a first frame AND a committed transaction
  // exist. Neither a renderer failure nor a conflicting edit can replace it.
  const host=document.createElement('div')
  host.className='engine-candidate'
  stage.append(host)
  let dispose
  try{
    await new Promise((resolve,reject)=>{
      let ready=false
      dispose=home(host,p,p.floors[0].id,{
        onReady(){ready=true;resolve()},
        onFailure(error){
          reject(/WebGL/i.test(error.message)
            ?Error('无法启动 3D 视图，请在支持 WebGL 2 的浏览器中开启图形加速。',{cause:error})
            :error)
        },
        // The engine already displays errors that prevent the first frame.
        toast(message){if(ready)toast(message)}
      })
    })
    engine.update({stage:4,detail:'正在保存到本机方案库'})
    await db.write(p)
    return {p,host,destroy:dispose}
  }catch(error){
    try{dispose?.()}finally{host.remove()}
    throw error
  }
}
async function generate(draft,original){
  if(generating)throw Error('已有方案正在生成')
  generating=true
  try{
    for(;;){
      let decide
      const choice=new Promise(resolve=>{decide=resolve})
      const engine=overlay({...draft,devices:undefined},{onRetry:()=>decide(true),onBack:()=>decide(false)})
      try{
        return await prepare(draft,original,engine)
      }catch(error){
        engine.fail(error)
        if(!await choice)throw error
      }finally{engine.close()}
    }
  }finally{generating=false}
}
async function edit(isNew){
  if(!isNew)await flush()
  const original=isNew?{id:crypto.randomUUID()}:structuredClone(project)
  const host=document.createElement('div')
  root.append(host)
  openIntake(host,original,{isNew,cancel:()=>host.remove(),save:async draft=>{
    const prepared=await generate(draft,original)
    const {p}=prepared
    host.remove()
    activate(p,prepared)
    toast('已生成 '+p.floors.length+' 层 · '+p.rooms.length+' 个空间 · '+p.devices.length+' 台设备')
  }})
}
function modal(title,html){
  pop.innerHTML=`<div class="fh-heading"><h2>${title}</h2><button data-close class="vt" aria-label="关闭">${icon('X')}</button></div>${html}`
  pop.querySelector('[data-close]').onclick=()=>pop.close()
  pop.showModal()
}
async function library(){
  let problem=''
  try{await flush()}catch(e){problem=e.message}
  const all=db?await db.all():[makeDemo(),makeVilla()]
  modal('方案库',`<p>${esc(problem||'方案保存在此浏览器中。可先复制一份，再和客户比较不同配置。')}</p>
    <div class="projects">${all.map((p,i)=>`<button data-open="${i}" aria-pressed="${p.id===project.id}">
      <span>${icon(p.floors.length>1?'Layers':'House',21)}</span>
      <div><b>${esc(p.title)}${p.demo?' · 样板间':''}</b><small>${p.floors.length} 层　${+p.area.toFixed(1)} ㎡　${p.devices.length} 台设备</small></div>${icon(p.id===project.id?'Check':'ChevronRight')}</button>`).join('')}</div>
    <div class="fh-foot library-actions"><button class="fh-btn" id="preview-engine">${icon('Scan',16)}预览生成引擎</button><button class="fh-btn" id="copy">${icon('Copy',16)}另存当前副本</button><button class="fh-btn primary" id="new-plan">${icon('Plus',16)}新建方案</button></div>`)
  $('#preview-engine').onclick=previewEngine
  for(const b of pop.querySelectorAll('[data-open]'))b.onclick=()=>{
    if(problem&&!confirm('当前改动尚未保存，切换将放弃这些改动。继续？'))return
    pop.close();activate(all[+b.dataset.open])
  }
  $('#copy').onclick=async()=>{
    if(!db){toast('浏览器存储不可用');return}
    const copy=newVersion(project,project.title.slice(0,34)+' · 副本')
    try{await db.write(copy);pop.close();activate(copy);toast('已另存为独立方案')}catch(e){toast(e.message)}
  }
  $('#new-plan').onclick=()=>{pop.close();edit(true).catch(e=>toast(e.message))}
}
function share(){
  modal('导出客户演示',`<p>生成一份可以离线打开的交互式网页，保留当前的设备状态、软装配色、楼层、房间和场景名称。客户可在浏览器里自行试用。</p>
    <p>客户称呼、档案、需求原文、参考图、原始户型图和报价均不随演示导出。请先检查楼层、房间和自定义场景名称。放映时临时导入的对比照片不会导出。</p>
    <div class="fh-foot"><button class="fh-btn primary" id="download">${icon('Download',17)}下载离线网页</button></div>`)
  $('#download').onclick=()=>{
    try{
      const html=customerHtml(__GUEST_TEMPLATE__,project)
      const a=document.createElement('a')
      a.href=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}))
      a.download='我的未来家-互动演示.html'
      a.click()
      setTimeout(()=>URL.revokeObjectURL(a.href),30000)
      pop.close();toast('已生成客户演示文件')
    }catch(e){toast('导出未完成 · '+e.message)}
  }
}
async function start(){
  await finishesReady
  try{
    db=await archive()
    const all=await db.all()
    for(const example of [makeDemo(),makeVilla()]){
      if(!all.some(p=>p.id===example.id)){await db.write(example);all.push(example)}
    }
    const id=localStorage.getItem('fh-selected')
    project=all.find(p=>p.id===id)||all.find(p=>p.id==='sample')
  }catch(e){
    db=null
    warning('临时体验 · 请允许浏览器存储，关闭后修改会丢失')
    project=makeDemo()
    console.warn(e.message)
  }
  activate(project)
  $('nav').onclick=e=>{const btn=e.target.closest('button[data-page]');if(btn&&btn.dataset.page!==page)go(btn.dataset.page)}
  $('#library').onclick=()=>library().catch(e=>toast(e.message))
  $('#decide').onclick=()=>decide()
  $('#new').onclick=()=>edit(true).catch(e=>toast(e.message))
  $('#edit').onclick=()=>edit(false).catch(e=>toast(e.message))
  $('#share').onclick=share
  $('#unsaved').onclick=()=>library().catch(e=>toast(e.message))
  document.addEventListener('visibilitychange',()=>{if(document.hidden)flush().catch(e=>warning('未保存 · '+e.message))})
  window.addEventListener('beforeunload',e=>{
    if(!dirty&&!pending.size&&!generating)return
    if(dirty&&db)flush().catch(err=>warning(err.message))
    e.preventDefault();e.returnValue=true
  })
}
start().catch(e=>{stage.textContent='无法打开方案 · '+e.message;console.error(e)})
