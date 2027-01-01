import {esc,icon} from './icons.js'
import {mountWorld} from './viewport.js'
import {present} from './presentation.js'
import {mountCompare} from './compare.js'
import {mountFamily} from './family.js'
import {mountCommission} from './commission.js'
import './compare.css'
import './family.css'
import './commission.css'
import './decisions.css'

const tabs=[
  ['compare','Copy','方案对比',mountCompare],
  ['family','Sunrise','家庭一天',mountFamily],
  ['commission','MapPinned','安装验收',mountCommission]
]

// Each branch owns its geometry, even when two layouts have identical room
// IDs. A removed luminaire must also disappear from the rendered ceiling.
function visit(host,settings,pricing,notify){
  const canvas=document.createElement('canvas')
  const p=settings.project
  const room=p.rooms.find(r=>r.id===settings.roomId)||p.rooms[0]
  const dock=document.createElement('div')
  dock.hidden=true
  host.append(dock)
  dock.append(canvas)
  let world
  try{
    world=mountWorld(canvas,p,{onError:notify,labels:()=>dock.hidden=true})
    present(world,p,{preview:settings,pricing,level:room.floor,selected:room.id,toast:notify,
      exit(swap){
        world.destroy()
        dock.remove()
        if(swap){
          const {project,label,alternate,from,target,startName}=settings
          visit(host,{...swap,from,target,startName,...alternate,alternate:{project,label}},pricing,notify)
        }
      }
    })
  }catch(error){
    world?.destroy()
    dock.remove()
    notify('无法打开试演 · '+error.message)
  }
}

export async function decisions(project,{from='home',target='cinema',pricing,list,commit,storeCopy,openCopy}){
  const dialog=document.createElement('dialog')
  dialog.className='decisions'
  dialog.setAttribute('aria-label','家庭方案')
  dialog.innerHTML='<header><div><small>门店工作台　/　家庭方案</small><h2>'+esc(project.title)+'</h2></div>'+
    '<div class="decision-tabs" role="group" aria-label="方案工具">'+tabs.map(([key,symbol,text])=>
      '<button data-tab="'+key+'" disabled>'+icon(symbol,17)+text+'</button>').join('')+'</div>'+
    '<button class="vt" data-return aria-label="退出家庭方案">'+icon('X',20)+'</button></header>'+
    '<div class="decisions-scroll"><div class="decision-msg" role="status">正在读取本机方案…</div></div>'
  const view=dialog.querySelector('.decisions-scroll')
  const msg=dialog.querySelector('.decision-msg')
  const buttons=[...dialog.querySelectorAll('[data-tab]')]
  const cleanup=[],panels=new Map()
  const notify=text=>{msg.hidden=false;msg.textContent=text;view.scrollTop=0}
  let writing=false
  const busy=()=>writing||!!view.querySelector('[data-busy=true]')
  const edited=()=>[...panels].filter(([,root])=>root.dataset.dirty==='true').map(([key])=>key)
  function warn(e){
    if(busy()||edited().length){e.preventDefault();e.returnValue=true}
  }
  window.addEventListener('beforeunload',warn)
  function close(saved=false){
    if(!saved&&(busy()||edited().length&&!confirm('家庭档案或验收单尚未保存。放弃修改并关闭？')))return
    window.removeEventListener('beforeunload',warn)
    dialog.close()
    dialog.remove()
    for(const dispose of cleanup)dispose()
  }
  dialog.querySelector('[data-return]').onclick=()=>close()
  dialog.oncancel=e=>{e.preventDefault();close()}
  document.body.append(dialog)
  dialog.showModal()

  async function save(action){
    if(writing)throw Error('另一项保存正在进行，请稍候')
    writing=true
    dialog.inert=true
    dialog.setAttribute('aria-busy','true')
    try{return await action()}
    finally{
      dialog.inert=false
      writing=false
      dialog.removeAttribute('aria-busy')
    }
  }
  async function saveCopy(source,title){
    const otherChanges=edited().some(key=>panels.get(key).hidden)
    if(otherChanges)throw Error('另一个页面还有未保存的修改，请先保存或撤销')
    const copy=await save(()=>storeCopy(source,title))
    close(true)
    openCopy(copy)
  }
  const play=settings=>{
    msg.hidden=true
    visit(dialog,settings,pricing,notify)
  }
  let plans
  try{
    plans=await list()
    msg.hidden=true
  }catch(error){
    plans=[project]
    notify('无法读取其他方案 · '+error.message+'。仍可试演当前方案。')
  }
  if(!dialog.open)return
  function show(key){
    if(busy())return
    for(const button of buttons)button.setAttribute('aria-pressed',String(button.dataset.tab===key))
    for(const [id,root] of panels)root.hidden=key!==id
    view.scrollTop=0
    if(panels.has(key))return
    const root=document.createElement('div')
    root.className='decision-page'
    root.dataset.section=key
    view.append(root)
    const mount=tabs.find(t=>t[0]===key)[3]
    try{
      const dispose=mount(root,{project,plans,play,saveCopy,from,target,state:{},
        save:next=>save(()=>commit(next,key==='family'?'household':'commission'))})
      if(typeof dispose==='function')cleanup.push(dispose)
      panels.set(key,root)
    }catch(error){
      root.remove()
      notify('打开失败 · '+error.message+'。可重新选择此页重试。')
    }
  }
  for(const b of buttons){
    b.disabled=false
    b.onclick=()=>show(b.dataset.tab)
  }
  show('compare')
}
