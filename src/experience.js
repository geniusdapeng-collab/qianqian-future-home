import {decorFor,decorName} from './decor.js'
import {mountWorld} from './viewport.js'
import {catalog,clamp,scenes,deviceStatus,apply} from './model.js'
import {icon,esc} from './icons.js'
import './experience.css'
import {tour} from './tour.js'
import {story} from './story.js'
import {playback,hasNarration} from './playback.js'
import {routeLayer} from './route.js'
import './route.css'
import {present} from './presentation.js'

const tool=(a,i,t)=>`<button class="vt" data-act="${a}" title="${t}" aria-label="${t}">${icon(i,19)}</button>`
const pressed=(el,yes)=>el?.setAttribute('aria-pressed',yes?'true':'false')
const modeOf=d=>catalog[d.kind].mode
const nameOf=d=>catalog[d.kind].name
function controls(d,index){
  const mode=modeOf(d),lit=d.value>0
  const low=mode==='temperature'?16:0,high=low?30:100,value=d.value||low
  const fill=(value-low)/(high-low)*100
  const slider=mode==='switch'?'':`<div class="adjust">${icon(low?'Minus':d.kind==='curtain'?'Blinds':'Sun',low?14:13)}
    <input type="range" step="1" min="${low}" max="${high}" value="${value}" aria-label="${nameOf(d)}设置" style="--fill:${fill}%">
    ${icon(low?'Plus':d.kind==='curtain'?'Blinds':'Sun',low?16:18)}</div>`
  const suffix=index?' '+index:''
  return `<div data-device="${esc(d.id)}" class="appliance ${lit?'is-on':''}">
    <div class="appliance-main"><span class="symbol">${icon(catalog[d.kind].icon,21)}</span>
      <div class="spec"><b>${nameOf(d)}${suffix}</b><small>${deviceStatus(d)}</small></div>
      <button data-act="switch" role="switch" aria-checked="${lit}" aria-label="${nameOf(d)}${suffix}" class="switch"></button>
    </div>${slider}</div>`
}

export function experience(container,p,{guest=false,atelier,photos,changed,toast,quote,pricing,go,floor,onFloor,onReady,onFailure,editTrial}){
  const guideName=hasNarration?'语音讲解':'字幕讲解'
  const root=document.createElement('div')
  root.className='experience'+(guest?' guest':'')
  container.replaceChildren(root)
  p.decor=decorFor(p)
  let stopFilm,refreshAtelier,shownDecor=p.decor,guide,narrate=true,ready=false
  const multi=p.floors.length>1
  let level=floor||p.floors[0].id,ceiling=false,stack=false
  const first=id=>(p.rooms.find(r=>r.floor===id&&r.type==='living')||p.rooms.find(r=>r.floor===id)).id
  const onLevel=id=>p.floors.find(f=>f.id===id)
  let selected=first(level)
  const roomLabel=r=>(multi?onLevel(r.floor).name+' · ':'')+r.name
  const roof=d=>catalog[d.kind].mount==='ceiling'
  const visibleDevices=()=>ceiling?p.devices.filter(d=>roof(d)&&p.rooms.some(r=>r.id===d.roomId&&r.floor===level&&(!solo||r.id===selected))):points?here():[]
  let indoor=false,solo=false,points=false,hide=false,immersive=false,world
  const find=s=>root.querySelector(s)
  const current=()=>p.rooms.find(r=>r.id===selected)
  const here=()=>p.devices.filter(d=>d.roomId===selected&&(!ceiling||roof(d)))
  const receipt=guest?null:quote()
  const floorSpace=p.rooms.reduce((n,r)=>n+r.w*r.d,0)
  const amount=receipt?.errors.length?'需修正':receipt?'¥ '+receipt.total.toLocaleString('zh-CN',{maximumFractionDigits:2}):''
  root.innerHTML=`<section class="exp-open">
    <div class="info-block"><h1>${guest?'我的未来家':esc(p.title)}${p.demo?'<em>样板间</em>':''}</h1>
    <div class="project-meta">${+floorSpace.toFixed(1)} ㎡<i></i>${p.rooms.length} 个空间<i></i><span class="project-finish">${esc(decorName(p))}</span></div></div>
    ${multi?`<div class="floors"><button data-floor="all">${icon('Layers',15)}整栋</button>${p.floors.map(f=>`<button data-floor="${f.id}">${esc(f.name)}</button>`).join('')}</div>`:''}
    <div class="viewbar"><div class="modes">
      <button data-act="iso" aria-pressed="true">${icon('Box',16)} 3D</button>
      <button data-act="top" aria-pressed="false">${icon('Layers',16)} 俯视</button>
      <button data-act="indoor" aria-pressed="false">${icon('Sofa',16)} 室内</button>
      <button data-act="ceiling" aria-pressed="false">${icon('LampCeiling',16)} 天花</button>
    </div>${tool('maximize','Maximize2','沉浸演示')}</div>
    <div class="model"><canvas aria-label="交互式三维户型，拖动旋转，滚轮或双指缩放"></canvas>
      <div class="tags"></div><div class="level-tags"></div><div class="hotspots"></div>
      <div class="walk-layer" aria-hidden="true"><svg width="100%" height="100%"><path/></svg><div class="walk-nodes"></div></div>
      <div class="generating">正在布置房间…</div></div>
    <button data-act="walk-view" hidden></button>
    <div class="walk-bar" role="group" aria-label="联动路线"></div>
    <div class="viewtools">${tool('lookUp','LampCeiling','抬头看灯，点击灯具可试控')}${tool('points','MapPin','显示本房设备位置')}${tool('labels','Eye','隐藏空间标签')}${guest?'':tool('snapshot','Camera','保存效果图')}<div class="slice"></div>${tool('plus','Plus','放大')}${tool('minus','Minus','缩小')}${tool('reset','RotateCcw','还原视角')}</div>
    <div class="tips">${icon('Hand',14)} 拖动旋转<span>·</span>滚动缩放<span>·</span>点击房间控制设备</div>
    <div class="mode-feedback" role="status" hidden></div>
    <div class="scene-tray"><button data-act="guide" aria-pressed="true" title="已开启场景讲解，点击改为直接切换">${icon('Play',15)}<span>${guideName}</span></button><div class="scene-list"></div></div>
  </section>
  <aside class="room-panel">
    <div class="panel-top"><div class="panel-heading"><b>空间控制</b>${guest?'':'<button data-act="atelier" title="软装搭配">'+icon('Sparkles',15)+'软装搭配</button>'}<button data-act="present" disabled title="按本层户型放映模拟方案">${icon('Play',14)}方案放映</button></div>
      <div class="room-options">
        <label>${icon('Sofa',20)}<span></span>${icon('ChevronDown',16)}
          <select aria-label="切换空间">${p.rooms.map(r=>`<option value="${r.id}">${esc(roomLabel(r))}</option>`).join('')}</select>
        </label><button data-act="solo" title="仅查看当前房间">${icon('Focus',17)}<span>聚焦</span></button>
      </div>
      <div class="overview"></div>
    </div>
    <div class="appliances"></div>
    ${guest?'':`<button data-act="quote" class="cost-link"><span>方案${receipt.pending?'小计':'总价'}<small>${esc(receipt.status)}</small></span><b>${amount}</b>${icon('ChevronRight',16)}</button>`}
  </aside><aside class="room-panel tour" hidden></aside>${guest?'':'<aside class="room-panel atelier" hidden></aside>'}`
  const tabs=find('.tags'),markers=find('.hotspots'),tips=find('.tips'),tipText=tips.innerHTML
  tabs.innerHTML=p.rooms.map(r=>`<button data-room="${r.id}" title="${esc(r.name)}"><i></i>${esc(r.name)}</button>`).join('')
  const tagFor=new Map([...tabs.children].map(t=>[t.dataset.room,t]))
  const levels=find('.level-tags')
  levels.innerHTML=p.floors.map(f=>`<button data-floor="${f.id}">${esc(f.name)} · ${f.height} m</button>`).join('')
  levels.hidden=true
  root.classList.toggle('is-villa',multi)
  const remember=new Map()
  let noticeTimer
  function announce(message){
    const el=find('.mode-feedback')
    el.hidden=false;el.textContent=message
    clearTimeout(noticeTimer)
    noticeTimer=setTimeout(()=>{el.hidden=true},3700)
  }
  function renderScenes(){
    const wrap=find('.scene-list')
    const left=wrap.scrollLeft
    wrap.innerHTML=scenes(p).map(s=>`<button data-scene="${esc(s.id)}" aria-pressed="${p.scene===s.id}" title="${esc(s.name)}">${icon(s.icon,22)}<span>${esc(s.name)}</span></button>`).join('')+
      (guest?'':'<button data-act="create" title="创建或编辑自定义场景">'+icon('Plus',20)+'<span>自定义</span></button>')
    wrap.scrollLeft=left
  }
  function finishLabel(){
    find('.project-finish').textContent=decorName({...p,decor:shownDecor},indoor||solo?current():undefined)
  }
  function summary(){
    finishLabel()
    const list=here()
    find('.overview').innerHTML='<span>'+list.length+' 台设备</span>'+(p.scene?'<button data-act="actions">联动明细 '+icon('ChevronRight',12)+'</button>':'')+'<span>'+list.filter(d=>d.value>0).length+' 台运行中</span>'
    for(const [id,b] of tagFor){
      pressed(b,id===selected)
      b.classList.toggle('lit',p.devices.some(d=>d.roomId===id&&['light','strip','night','spot','pendant'].includes(d.kind)&&d.value>0))
    }
    for(const b of root.querySelectorAll('[data-scene]'))pressed(b,b.dataset.scene===p.scene)
    for(const b of markers.children){
      const d=p.devices.find(d=>d.id===b.dataset.point)
      if(d){b.title=nameOf(d)+' · '+deviceStatus(d);b.classList.toggle('lit',d.value>0)}
    }
    root.classList.toggle('ceiling',ceiling)
    root.classList.toggle('stack',stack)
    root.classList.toggle('inside',indoor)
    pressed(find('[data-act="indoor"]'),indoor)
    tips.innerHTML=indoor?icon('Hand',14)+' 拖动画面环视，向下拖动抬头看灯':tipText
    markers.hidden=hide

    pressed(find('[data-act="ceiling"]'),ceiling)
    pressed(find('[data-act="points"]'),points)
    for(const b of root.querySelectorAll('.floors button'))pressed(b,b.dataset.floor===(stack?'all':level))
    world?.refresh(selected,solo||indoor,points,{stack,ceiling,level,indoor})
  }
  function renderRoom(reset=false){
    refreshAtelier?.()
    find('select').value=selected
    find('.room-options label span').textContent=roomLabel(current())
    find('.panel-heading b').textContent=ceiling?'天花设备 · '+onLevel(level).height+' m':'空间控制'
    find('[data-act="solo"] span').textContent=indoor?'全屋':solo?'返回':'聚焦'
    pressed(find('[data-act="solo"]'),solo||indoor)
    const list=here().sort((a,b)=>Number(a.kind==='spot')-Number(b.kind==='spot')),wrap=find('.appliances')
    const y=wrap.scrollTop
    const seen={}
    wrap.innerHTML=list.map(d=>{
      const multiple=list.filter(a=>a.kind===d.kind).length>1
      seen[d.kind]=(seen[d.kind]||0)+1
      return controls(d,multiple?seen[d.kind]:0)
    }).join('')||'<div class="no-device">这个房间还没有设备。'+(guest?'':'<button data-act="addPoint">去添加点位</button>')+'</div>'
    wrap.scrollTop=reset?0:y
    markers.innerHTML=visibleDevices().map(d=>`<button data-point="${d.id}" aria-label="${nameOf(d)}">${icon(catalog[d.kind].icon,17)}</button>`).join('')
    summary()
  }
  function select(id){
    selected=id
    level=current().floor
    stack=false
    onFloor?.(level)
    renderRoom(true)
  }
  function labels(rooms,places,daylight,locations){
    root.classList.toggle('dim',daylight<.41)
    find('.generating')?.remove()
    root.style.setProperty('--night',String(Math.max(0,(.82-daylight)*1.24)))
    if(!ready){ready=true;find('[data-act=present]').disabled=false;onReady?.()}
    if(guide){
      if(!indoor)guide.routeLayer.projectLinks(rooms,places)
      return
    }
    const w=markers.clientWidth,h=markers.clientHeight
    const boxes=[]
    function position(el,[x,y],offset){
      const left=el.offsetWidth/2,top=el.offsetHeight/2
      el.style.visibility='visible'
      x=clamp(x,left+3,w-left-3);y=clamp(y,top+3,h-top-3)
      if(boxes.some(b=>Math.abs(x-b.x)<left+b.l+4&&Math.abs(y-b.y)<top+b.t+3)){
        const offsets=[-32,32,-64,64,96,-96]
        const dy=offsets.find(n=>y+n>top&&y+n<h-top&&!boxes.some(b=>Math.abs(x-b.x)<left+b.l+3&&Math.abs(y+n-b.y)<top+b.t+3))
        if(!dy&&!offset)el.style.visibility='hidden'
        else y+=dy||0
      }
      el.style.left=x+'px';el.style.top=y+'px'
      boxes.push({x,y,l:left,t:top})
    }
    tabs.hidden=hide||solo||stack||ceiling||indoor||immersive
    levels.hidden=!stack
    if(stack)for(const place of locations){
      const b=levels.querySelector('[data-floor="'+place.id+'"]')
      b.style.top=place.xy[1]+'px'
    }
    if(!tabs.hidden){
      for(const t of tabs.children)t.style.visibility='hidden'
      for(const {id,xy:[x,y]} of rooms){
        if((points&&id===selected)||x<0||y<0||x>w||y>h)continue
        position(tagFor.get(id),[x,y],false)
      }
    }
    if(!hide&&(points||ceiling))for(const {id,xy} of places){
      const b=markers.querySelector('[data-point="'+id+'"]')
      if(b)position(b,xy,true)
    }
  }
  function onPerspective(top){
    pressed(find('[data-act="top"]'),top);pressed(find('[data-act="iso"]'),!top&&!ceiling&&!stack&&!indoor)
  }
  function actionsDialog(s){
    const dialog=document.createElement('dialog')
    dialog.className='fh-dialog'
    root.append(dialog)
    const actions=new Map(s.actions.map(a=>[a.id,a.value]))
    const groups=p.rooms.map(r=>{
      const lines=p.devices.filter(d=>d.roomId===r.id&&actions.has(d.id))
      if(!lines.length)return ''
      const merged=new Map()
      for(const d of lines){
        const text=nameOf(d)+' · '+deviceStatus({...d,value:actions.get(d.id)})
        merged.set(text,1+(merged.get(text)||0))
      }
      return '<div><b>'+esc(roomLabel(r))+'</b><p>'+[...merged].map(([text,n])=>esc(text)+(n>1?' × '+n:'')).join('　')+'</p></div>'
    })
    dialog.innerHTML='<div class="fh-heading"><h2>'+esc(s.name)+' · 联动明细</h2><button class="vt" data-close aria-label="关闭">'+icon('X')+'</button></div><div class="scene-details">'+groups.join('')+'</div>'
    dialog.querySelector('button').onclick=()=>dialog.close()
    dialog.onclose=()=>dialog.remove()
    dialog.showModal()
  }
  function startGuide(s){
    if(!world||refreshAtelier)return setScene(s)
    const steps=story(p,s)
    if(!steps.length){toast('此场景没有可用设备');return}
    const old={level,selected,indoor,solo,points,ceiling,hide,stack,immersive}
    if(immersive)maximize()
    const panel=find('.tour'),standard=find('.room-panel')
    const button=find('[data-act=walk-view]')
    const last=steps.length-1
    const total=steps[last].roomIds.length
    const count=steps.reduce((n,item)=>n+item.actions.length,0)
    const intro='模拟联动 · '+total+' 个空间 · '+count+' 台设备。可点选路线跳转。'
    const baseline=new Map(p.devices.map(d=>[d.id,d.value]))
    let player,committed=false,closeup=null
    const route=routeLayer(root,p,steps,i=>player.control('jump',i))
    function exit(){
      document.removeEventListener('click',outside,true)
      route.destroy()
      guide=null
      panel.hidden=true;panel.replaceChildren();standard.hidden=false
      root.classList.remove('guiding','walk-paused')
      ;({level,selected,indoor,solo,points,ceiling,hide,stack}=old)
      renderRoom()
      if(old.immersive)maximize()
      root.scrollTop=0
      find('[data-act=guide]').focus({preventScroll:true})
      if(committed)announce(s.name+' · 已应用 '+count+' 台设备的场景设置')
    }
    function outside(e){if(!root.contains(e.target))player.control('exit')}
    function display(){
      const {step,route}=guide
      const id=step.roomIds[0]
      selected=id;level=current().floor
      indoor=(closeup??(step.key==='cinemaTV'))&&step.roomIds.length===1
      stack=!indoor&&new Set(route.map(r=>p.rooms.find(x=>x.id===r).floor)).size>1
      button.hidden=step.roomIds.length!==1
      button.innerHTML=icon(indoor?'Waypoints':'Sofa',15)+(indoor?'查看联动':'进入室内')
      root.classList.toggle('inside',indoor)
      root.classList.toggle('stack',stack)
      finishLabel()
      world.refresh(id,indoor,false,{stack,indoor,level,preview:guide.preview})
    }
    const update=tour(panel,p,{scene:{...s,intro},steps,control:(action,i)=>player.control(action,i)})
    if(!hasNarration)panel.querySelector('.tr-mute').hidden=true
    guide={routeLayer:route,exit:()=>player.control('exit'),destroy:()=>{
      document.removeEventListener('click',outside,true)
      player.destroy()
      route.destroy()
    }}
    standard.hidden=true;panel.hidden=false
    root.classList.add('guiding')
    root.scrollTop=0
    hide=ceiling=solo=points=false
    find('.mode-feedback').hidden=true
    button.onclick=()=>{closeup=!indoor;display()}
    player=playback(steps,{
      show(i){
        const step=steps[i]
        const values=new Map(baseline)
        const executedIds=[]
        for(const item of steps.slice(0,i+1)){
          for(const {id,value} of item.actions){values.set(id,value);executedIds.push(id)}
        }
        const {route:ids,pins}=route.current(i)
        guide.step=step;guide.route=ids
        guide.preview={values,hour:i===0?p.hour:s.hour,pins,orbit:i===0&&step.roomIds.length>1}
        update({index:i,executedIds})
        display()
        if(i===0)world.reset()
      },
      update(state){
        update(state)
        world.pauseMotion(state.paused||state.ended)
        root.classList.toggle('walk-paused',state.paused||state.ended)
      },
      finish(){
        if(committed)return
        committed=true
        apply(p,s)
        changed()
      },exit
    })
    document.addEventListener('click',outside,true)
    find('.tr-play').focus({preventScroll:true})
  }
  function setScene(s){
    if(!s?.actions.length){toast('此场景没有可用设备');return}
    const targets=new Set(s.actions.map(a=>a.id))
    const rooms=new Set(p.devices.filter(d=>targets.has(d.id)).map(d=>d.roomId))
    const count=s.actions.filter(a=>p.devices.find(d=>d.id===a.id)?.value!==a.value).length
    apply(p,s)
    const affected=new Set(p.rooms.filter(r=>rooms.has(r.id)).map(r=>r.floor))
    if(solo&&rooms.size>1)solo=false
    if(!stack&&!affected.has(level))select([...rooms][0])
    if((solo||indoor)&&!rooms.has(selected))select([...rooms][0])
    renderRoom()
    let summary=s.name+' · '+(multi?affected.size+' 层 ':'')+rooms.size+' 个空间联动'
    if(!count)summary+='，已是目标状态'
    else summary+='，'+count+' 台设备已调整'
    announce(summary)
    changed()
  }
  function editScenes(){
    const dialog=document.createElement('dialog')
    dialog.className='fh-dialog'
    root.append(dialog)
    dialog.onclose=()=>dialog.remove()
    function content(initial){
      const s=p.custom.find(a=>a.id===initial),targets=new Map(s?.actions.map(a=>[a.id,a.value]))
      dialog.innerHTML=`<form class="custom-editor"><div class="fh-heading"><h2>自定义联动</h2><button type="button" class="vt" data-close aria-label="关闭">${icon('X')}</button></div>
        <select aria-label="编辑已有场景" name="existing"><option value="">＋ 新建场景</option>${p.custom.map(a=>`<option value="${a.id}" ${a.id===initial?'selected':''}>${esc(a.name)}</option>`).join('')}</select>
        <div class="fh-pair"><input aria-label="场景名称" placeholder="场景名称，如 夜间阅读" required maxlength="12" name="title" value="${esc(s?.name)}">
        <select name="hour" aria-label="环境光">${[[8,'晨光'],[12,'日间'],[17,'午后'],[18,'傍晚'],[21,'夜间'],[23,'深夜']].map(([hour,title])=>`<option value="${hour}" ${hour===(s?.hour??p.hour)?'selected':''}>${title}</option>`).join('')}</select></div>
        <p>勾选参与联动的设备，设置执行后的状态。未勾选的设备保持原状。</p>
        <div class="custom-actions">${p.rooms.map(r=>{
          const list=p.devices.filter(d=>d.roomId===r.id)
          if(!list.length)return ''
          return '<b>'+esc(roomLabel(r))+'</b>'+list.map((d,i)=>{
            const val=targets.get(d.id)??d.value
            const opts=modeOf(d)==='switch'?[[0,d.kind==='lock'?'解锁':'关闭'],[1,d.kind==='lock'?'上锁':'开启']]:null
            const temp=modeOf(d)==='temperature'
            return `<div><label><input type="checkbox" value="${d.id}" ${targets.has(d.id)?'checked':''}>${i+1}. ${nameOf(d)}</label>
              ${opts?`<select aria-label="${nameOf(d)}状态">${opts.map(([n,v])=>`<option value="${n}" ${val===n?'selected':''}>${v}</option>`).join('')}</select>`:`<span><input aria-label="${nameOf(d)}参数" type="number" required min="0" max="${temp?30:100}" value="${val}"> ${temp?'°C':'%'}</span>`}</div>`
          }).join('')
        }).join('')}</div>
        <div class="fh-foot">${s?'<button type="button" class="fh-btn" data-remove>删除场景</button>':''}<button class="fh-btn primary">保存并体验</button></div></form>`
      const form=dialog.querySelector('form')
      form.elements.existing.onchange=e=>content(e.target.value)
      form.querySelector('[data-close]').onclick=()=>dialog.close()
      const rm=form.querySelector('[data-remove]')
      if(rm)rm.onclick=()=>{
        if(!confirm('删除此联动场景？'))return
        p.custom=p.custom.filter(a=>a.id!==initial)
        if(p.scene===initial)p.scene=''
        dialog.close();renderScenes();changed()
      }
      form.onsubmit=e=>{
        e.preventDefault()
        const name=form.elements.title.value.trim(),actions=[]
        if(!name||scenes(p).some(a=>a.id!==initial&&a.name===name)){toast('请填写不重复的场景名称');return}
        for(const check of form.querySelectorAll('input:checked')){
          const d=p.devices.find(d=>d.id===check.value)
          const value=Number(check.closest('div').querySelector('select,input[type="number"]').value)
          if(d.kind==='ac'&&value!==0&&value<16){toast('空调请设为 16 至 30 度，填 0 关闭');return}
          actions.push({id:d.id,value})
        }
        if(!actions.length){toast('请至少勾选一台设备');return}
        const next={id:s?.id||crypto.randomUUID(),name,icon:'Sparkles',hour:+form.elements.hour.value,actions}
        if(s)p.custom[p.custom.indexOf(s)]=next
        else p.custom.push(next)
        dialog.close();renderScenes();setScene(next)
        find('[data-scene="'+next.id+'"]').scrollIntoView({block:'nearest',inline:'nearest'})
      }
    }
    content('');dialog.showModal()
  }
  function manual(d,val){
    d.value=val
    p.scene=''
    find('.mode-feedback').hidden=true
    changed()
  }
  root.addEventListener('input',e=>{
    if(!e.target.matches('.adjust input'))return
    const row=e.target.closest('[data-device]')
    const d=p.devices.find(x=>x.id===row.dataset.device)
    manual(d,+e.target.value)
    row.classList.toggle('is-on',!!d.value)
    row.querySelector('[role="switch"]').setAttribute('aria-checked',String(!!d.value))
    row.querySelector('small').textContent=deviceStatus(d)
    e.target.style.setProperty('--fill',(d.value-e.target.min)/(e.target.max-e.target.min)*100+'%')
    summary()
  })
  find('select').onchange=e=>select(e.target.value)
  function toggleDevice(id,byPoint=true){
    const d=p.devices.find(d=>d.id===id)
    if(!d)return
    if(d.value>0)remember.set(d.id,d.value)
    if(byPoint&&d.roomId!==selected)select(d.roomId)
    manual(d,d.value?0:(remember.get(d.id)||catalog[d.kind].value||(modeOf(d)==='percent'?45:1)))
    renderRoom()
    if(byPoint)announce(nameOf(d)+' · '+deviceStatus(d))
  }
  function openAtelier(){
    if(!atelier||refreshAtelier||!world)return
    const panel=find('.atelier'),standard=find('.room-panel'),bar=document.querySelector('.appbar')
    const preview=decor=>{
      world.restyle(decor)
      shownDecor=decor
      finishLabel()
    }
    function exit(decor){
      preview(decor||p.decor)
      if(decor){
        p.decor=decorFor({...p,decor})
        changed()
        toast('已应用软装搭配，设备与报价保持不变')
      }
      refreshAtelier=null
      if(bar)bar.inert=false
      standard.hidden=false;panel.hidden=true
      panel.replaceChildren()
      root.classList.remove('styling')
      root.scrollTop=0
      summary()
    }
    try{
      refreshAtelier=atelier(panel,p,{current,select,preview,save:exit,close:()=>exit(),toast})
      if(bar)bar.inert=true
      standard.hidden=true;panel.hidden=false
      root.classList.add('styling')
      root.scrollTop=0
      if(points||ceiling){points=false;ceiling=false;renderRoom()}
    }catch(error){toast('无法打开软装搭配 · '+error.message)}
  }
  function setEye(){
    const b=find('[data-act="labels"]')
    b.innerHTML=icon(hide?'EyeOff':'Eye')
    b.title=hide?'显示空间和点位标签':'隐藏空间和点位标签'
    b.setAttribute('aria-label',b.title)
  }
  async function saveImage(button){
    if(!world||button.disabled)return
    button.disabled=true
    button.setAttribute('aria-busy','true')
    try{
      const shot=await world.snapshot()
      const link=document.createElement('a')
      const url=URL.createObjectURL(shot)
      link.href=url
      link.download='未来家-'+(indoor?'室内':stack?'整栋':ceiling?'天花':'空间')+'-'+Date.now()+'.png'
      try{link.click()}finally{setTimeout(()=>URL.revokeObjectURL(url),30000)}
      toast('已生成效果图 · PNG')
    }catch(error){
      toast('无法保存效果图 · '+error.message)
    }finally{
      button.disabled=false
      button.removeAttribute('aria-busy')
    }
  }
  function maximize(){
    immersive=!immersive
    root.classList.toggle('immersive',immersive)
    summary()
    const b=find('[data-act="maximize"]')
    b.innerHTML=icon(immersive?'Minimize2':'Maximize2')
    b.title=immersive?'退出沉浸演示':'沉浸演示'
    b.setAttribute('aria-label',b.title)
  }
  function keydown(e){
    if(stopFilm||e.key!=='Escape'||root.querySelector('dialog[open]'))return
    if(guide)guide.exit()
    else if(immersive)maximize()
    else if(refreshAtelier)find('[data-at=close]').click()
  }
  window.addEventListener('keydown',keydown)
  root.addEventListener('click',e=>{
    const b=e.target.closest('button')
    if(!b||guide)return
    const {act,scene,room,point,floor}=b.dataset
    if(floor){
      if(floor==='all'){
        indoor=false;solo=false;ceiling=false;points=false;stack=true;renderRoom()
      }else{
        solo=false;select(first(floor))
      }
      return
    }
    if(room)return select(room)
    if(scene)return (narrate?startGuide:setScene)(scenes(p).find(s=>s.id===scene))
    if(point||act==='switch')return toggleDevice(point||b.closest('[data-device]').dataset.device,!!point)
    switch(act){
      case 'present':
        if(!world||refreshAtelier||stopFilm)return
        stopFilm=present(world,p,{guest,photos,level,selected,toast,pricing:guest?undefined:pricing,editTrial,exit(){
          stopFilm=null
          b.focus({preventScroll:true})
        }})
        break
      case 'guide':
        narrate=!narrate
        pressed(b,narrate)
        b.innerHTML=icon(narrate?'Play':'Waypoints',15)+'<span>'+(narrate?guideName:'直接切换')+'</span>'
        b.title=narrate?'已开启场景讲解，点击改为直接切换':'点击开启场景讲解'
        announce(narrate?'点选场景，播放'+guideName:'点选场景，直接切换设备状态')
        break
      case 'snapshot':saveImage(b);break
      case 'atelier':openAtelier();break
      case 'actions':{
        const s=scenes(p).find(s=>s.id===p.scene)
        if(s)actionsDialog(s)
        break
      }
      case 'lookUp':world?.lookUp();announce('点击灯具，可开关这盏灯');break
      case 'create':editScenes();break
      case 'indoor':
        indoor=!indoor;solo=false;ceiling=false;stack=false;points=false;renderRoom(true)
        if(indoor)announce('拖动环视 · 向下拖动可抬头看灯')
        break
      case 'iso':case 'top':indoor=false;ceiling=false;stack=false;renderRoom();world?.reset(act==='top');break
      case 'ceiling':
        indoor=false;hide=false;setEye();stack=false;ceiling=!ceiling;points=false;renderRoom(true)
        if(ceiling)announce('天花标高 '+onLevel(level).height+' m · 点击顶面图标试控')
        break
      case 'reset':if(indoor){world?.reset();break}indoor=false;solo=false;hide=false;setEye();ceiling=false;stack=false;points=false;renderRoom();world?.reset();break
      case 'plus':case 'minus':world?.zoom(act==='plus'?1.18:1/1.18);break
      case 'points':indoor=false;hide=false;setEye();ceiling=false;stack=false;points=!points;pressed(b,points);renderRoom();break
      case 'labels':hide=!hide;setEye();summary();break
      case 'solo':stack=false;solo=indoor?false:!solo;indoor=false;renderRoom();break
      case 'maximize':maximize();break
      case 'quote':go('quote');break
      case 'addPoint':go('plan');break
    }
  })
  renderScenes();renderRoom()
  try{
    world=mountWorld(find('canvas'),p,{select,labels,onError:message=>{
      if(!ready)onFailure?.(Error(message))
      toast(message)
    },onPerspective,control:toggleDevice})
    summary()
  }catch(error){
    onFailure?.(error)
    console.error(error)
    find('.generating').textContent='无法打开 3D 视图，请使用支持 WebGL 2 的浏览器并开启图形加速。'
    toast(error.message)
  }
  return ()=>{
    stopFilm?.()
    guide?.destroy()
    clearTimeout(noticeTimer);window.removeEventListener('keydown',keydown)
    if(refreshAtelier)document.querySelector('.appbar')?.removeAttribute('inert')
    world?.destroy()
  }
}
