import {catalog, clamp, deviceStatus, extent} from './model.js'
import {esc, icon} from './icons.js'
import './tour.css'

const glyphs = {
  pause:'<rect x="5" y="4" width="5" height="16" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4" width="5" height="16" rx="1" fill="currentColor" stroke="none"/>',
  resume:'<path d="M6 4 20 12 6 20Z" fill="currentColor"/>',
  previous:'<path d="M5 5v14M19 5 9 12l10 7Z" fill="currentColor"/>',
  next:'<path d="M19 5v14M5 5l10 7-10 7Z" fill="currentColor"/>',
  mute:'<path d="M3 9h4l5-4v14l-5-4H3zM16 9q3 3 0 6M19 6q6 6 0 12"/>',
  unmute:'<path d="M3 9h4l5-4v14l-5-4H3zM16 10l5 5m0-5-5 5"/>'
}
const labels = {pause:'暂停',resume:'继续',previous:'上一步',next:'下一步',mute:'静音',unmute:'取消静音',replay:'重播',exit:'退出讲解'}
const glyph = action => action==='replay' ? icon('RotateCcw',19) :
  `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${glyphs[action]}</svg>`
const number = n => String(n).padStart(2,'0')
const fraction = n => Number.isFinite(n) ? clamp(n,0,1) : 0
const assign = (el,text) => { if (el.textContent!==text) el.textContent = text }

// Keep the true footprint of each floor. For multi-level scenes stack the plans in floor order.
function miniature(levels, active, label) {
  if (!levels.length) return ''
  const multi = levels.length>1
  const layerH = multi ? Math.min(38,80/levels.length) : 80
  const gap = multi ? (80-layerH)/(levels.length-1) : 0
  const layers = levels.map(({rooms},i)=>{
    const b = extent(rooms)
    const sy = Math.min(layerH/b.d, 122/b.w)
    const sx = multi ? Math.min(94/b.w,sy*3) : sy
    const skew = multi ? -Math.min(26/b.d,sy*.78) : 0
    const x = (132-b.w*sx-b.d*skew)/2
    const y = 44-b.d*sy/2 + (levels.length-1-2*i)*gap/2
    const blocks = rooms.map(r=>{
      const on = active.has(r.id)
      return `<rect data-map-room="${esc(r.id)}" class="${on?'tr-lit':''}" x="${r.x-r.w/2-b.x1}" y="${r.z-r.d/2-b.z1}"
        width="${r.w}" height="${r.d}" vector-effect="non-scaling-stroke"/>`
    }).join('')
    const markers = multi ? '' : rooms.filter(r=>active.has(r.id)).map(r=>{
      const radius = Math.min(3.6,Math.min(r.w*sx,r.d*sy)*.21)
      return `<circle cx="${x+(r.x-b.x1)*sx}" cy="${y+(r.z-b.z1)*sy}" r="${radius}"/>`
    }).join('')
    return `<g transform="matrix(${sx},0,${skew},${sy},${x},${y})">${blocks}</g>${markers}`
  })
  return `<svg viewBox="0 0 132 88" role="img" aria-label="${esc(label)}" class="tr-map">${layers.join('')}</svg>`
}

// The engine owns playback and speech. The panel only describes the target actions and reports intent.
export function tour(aside,project,{scene,steps,control}) {
  const root = document.createElement('section')
  root.className = 'tr-player'
  root.setAttribute('aria-label','场景讲解')
  const find = s => root.querySelector(s)
  const rooms = new Map(project.rooms.map(r=>[r.id,r]))
  const devices = new Map(project.devices.map(d=>[d.id,d]))
  const levels = project.floors.map(f=>({...f,rooms:project.rooms.filter(r=>r.floor===f.id)})).filter(f=>f.rooms.length)
  const floorName = id => levels.find(f=>f.id===id)?.name || ''
  const groups = new Map()
  for (const d of project.devices) {
    const key = d.roomId+':'+d.kind
    if (!groups.has(key)) groups.set(key,[])
    groups.get(key).push(d.id)
  }
  const unique = new Map()
  let seconds = 0
  const parts = steps.map((step,i)=>{
    const actions = step.actions || []
    const ids = new Set((step.roomIds || []).filter(id=>rooms.has(id)))
    for (const a of actions) {
      const d = devices.get(a.id)
      if (d && rooms.has(d.roomId)) {
        ids.add(d.roomId)
        unique.set(a.id,a)
      }
    }
    const selected = [...ids].map(id=>rooms.get(id))
    const layers = levels.filter(f=>selected.some(r=>r.floor===f.id))
    const floors = layers.map(f=>f.name).join('、')
    const places = selected.map(r=>r.name).join('、')
    const roomLabel = selected.length>2 ? selected[0].name+' 等 '+selected.length+' 间' : places
    const label = step.label || roomLabel || (i===0?'全屋概览':'场景联动')
    const where = [floors,label===roomLabel ? '' : roomLabel].filter(Boolean).join(' · ') || '全屋'
    const start = seconds
    const duration = Number.isFinite(step.seconds) && step.seconds>0 ? step.seconds : 1
    seconds += duration
    return {label,where,places,ids,layers,actions,start,duration,text:step.text || ''}
  })
  const empty = !parts.length
  const plan = [...unique.values()]
  const state = {index:0,progress:0,paused:false,muted:false,ended:false,voice:'silent'}
  let last = -1, done = null, shown = [], lastTab = 'devices'
  const stepButton = (part,i) => `<button type="button" data-tour="jump" data-step="${i}">
    <span>${number(i+1)}</span><span><b>${esc(part.label)}</b><small>${esc(part.where)}</small></span>
    ${icon('ChevronRight',15)}</button>`
  root.innerHTML = `
    <header class="tr-head">
      <span>${icon('Waypoints',17)}场景讲解</span>
      <strong>${esc(scene.name)}</strong>
      <button type="button" data-tour="exit" title="退出讲解" aria-label="退出讲解">${icon('X',16)}退出</button>
    </header>
    <div class="tr-scroll">
      ${scene.intro ? `<p class="tr-intro">${esc(scene.intro)}</p>` : ''}
      <section class="tr-feature">
        <div class="tr-room">
          <div class="tr-state"><span class="tr-waves" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>
            <span class="tr-voice"></span></div>
          <h3 class="tr-label"></h3>
          <div class="tr-place"></div>
        </div>
        <div class="tr-plan"></div>
      </section>
      <p class="tr-caption" aria-live="polite" aria-atomic="true"></p>
      <div class="tr-tabs" role="group" aria-label="讲解详情">
        <button type="button" data-tour-tab="devices" aria-pressed="true"><span>本步设备</span><small></small></button>
        <button type="button" data-tour-tab="steps" aria-pressed="false">讲解顺序<small>${parts.length}</small></button>
      </div>
      <div class="tr-devices"></div>
      <div class="tr-steps" hidden>${parts.map(stepButton).join('')}</div>
    </div>
    <footer class="tr-foot">
      <div class="tr-summary"><span class="tr-index"></span><span class="tr-count"></span></div>
      <div class="tr-progress" role="progressbar" aria-label="讲解进度" aria-valuemin="0" aria-valuemax="100"><i></i></div>
      <div class="tr-transport" role="group" aria-label="播放控制">
        <button type="button" class="tr-restart"></button>
        <button type="button" class="tr-prev"></button>
        <button type="button" class="tr-play"></button>
        <button type="button" class="tr-next"></button>
        <button type="button" class="tr-mute"></button>
      </div>
      <span class="tr-error" role="alert" hidden></span>
    </footer>`
  aside.replaceChildren(root)
  const scroll = find('.tr-scroll')
  const deviceList = find('.tr-devices')
  const route = find('.tr-steps')
  const progress = find('.tr-progress')
  const previous = find('.tr-prev'), next = find('.tr-next'), play = find('.tr-play')
  const speaker = find('.tr-mute'), restart = find('.tr-restart')
  function button(el,action,disabled=false) {
    if (el.dataset.tour!==action) {
      el.dataset.tour = action
      el.title = labels[action]
      el.setAttribute('aria-label',labels[action])
      el.innerHTML = glyph(action)
    }
    if (el.disabled!==disabled) el.disabled = disabled
  }
  function entries(actions) {
    const byRoom = new Map()
    let skipped = 0
    for (const a of actions) {
      const d = devices.get(a.id)
      if (!d || !rooms.has(d.roomId) || !Object.hasOwn(catalog,d.kind)) { skipped++; continue }
      if (!byRoom.has(d.roomId)) byRoom.set(d.roomId,[])
      byRoom.get(d.roomId).push({d,value:a.value})
    }
    const sections = [...byRoom].map(([id,items])=>{
      const room = rooms.get(id)
      const heading = [floorName(room.floor),room.name].filter(Boolean).join(' · ')
      return (byRoom.size>1 ? `<h4>${esc(heading)}</h4>` : '') + items.map(({d,value})=>{
        const siblings = groups.get(id+':'+d.kind)
        const name = catalog[d.kind].name + (siblings.length>1 ? ' '+(siblings.indexOf(d.id)+1) : '')
        return `<div class="tr-action" data-tour-device="${esc(d.id)}">
          <span>${icon(catalog[d.kind].icon,17)}</span><b>${esc(name)}</b>
          <span class="tr-target">${esc(deviceStatus({...d,value}))}</span>
          <i>${icon('Check',11)}</i></div>`
      }).join('')
    })
    if (skipped) sections.push(`<p class="tr-hint">${skipped} 项设备资料不可用</p>`)
    deviceList.innerHTML = sections.join('') || '<p class="tr-hint">此处没有设备动作</p>'
    shown = [...deviceList.querySelectorAll('[data-tour-device]')]
  }
  function reveal() {
    const active = route.querySelector('[aria-current=step]')
    if (!active || route.hidden) return
    const bounds = scroll.getBoundingClientRect()
    const row = active.getBoundingClientRect()
    const top = bounds.top + find('.tr-tabs').offsetHeight
    if (row.top<top) scroll.scrollTop += row.top-top
    else if (row.bottom>bounds.bottom) scroll.scrollTop += row.bottom-bounds.bottom
  }
  function tab(key,fromButton=false) {
    lastTab = key
    route.hidden = key!=='steps'
    deviceList.hidden = !route.hidden
    for (const b of root.querySelectorAll('[data-tour-tab]')) b.setAttribute('aria-pressed',String(b.dataset.tourTab===key))
    if (key==='steps') reveal()
    else if (fromButton) {
      const visible = scroll.getBoundingClientRect().bottom-deviceList.getBoundingClientRect().top
      const target = Math.min(deviceList.offsetHeight,scroll.clientHeight-find('.tr-tabs').offsetHeight,130)
      if (visible<target) scroll.scrollTop += target-visible
    } else scroll.scrollTop = 0
  }
  function present(part) {
    const {index} = state
    find('.tr-plan').innerHTML = miniature(part.layers.length ? part.layers : levels,part.ids,part.where)
    find('.tr-label').textContent = part.label
    find('.tr-place').textContent = part.where
    find('.tr-place').title = part.places || part.where
    find('.tr-caption').textContent = part.text
    for (const [i,button] of [...route.children].entries()) {
      if (i===index) button.setAttribute('aria-current','step')
      else button.removeAttribute('aria-current')
    }
    const usePlan = !part.actions.length
    const list = usePlan ? plan : part.actions
    find('[data-tour-tab=devices] span').textContent = usePlan ? '场景设备' : '本步设备'
    find('[data-tour-tab=devices] small').textContent = list.length
    entries(list)
    if (lastTab==='devices') scroll.scrollTop = 0
    else reveal()
  }
  function mark() {
    for (const row of shown) {
      const status = done==null ? '目标' : done.has(row.dataset.tourDevice) ? '已演示' : '待演示'
      row.dataset.status = status
      row.lastElementChild.title = status
      row.lastElementChild.setAttribute('aria-label',status)
      row.lastElementChild.setAttribute('role','img')
    }
  }
  function update(change={}) {
    if (!root.parentElement) return
    if (change.index!==undefined && change.index!==state.index) state.progress = 0
    if ('index' in change || 'progress' in change) state.totalProgress = undefined
    Object.assign(state,change)
    state.index = empty ? 0 : clamp(Math.trunc(Number(state.index)||0),0,parts.length-1)
    const {index,paused,muted,ended,voice} = state
    const part = parts[index]
    let refresh = false
    if (part && last!==index) {
      last = index
      present(part)
      refresh = true
    }
    if ('executedIds' in change) {
      const ids = change.executedIds
      const current = ids ? new Set([...ids].filter(id=>unique.has(id))) : null
      if (current?.size!==done?.size || current && [...current].some(id=>!done.has(id))) {
        done = current
        refresh = true
      }
    }
    if (refresh) mark()
    const playing = !empty && !ended && !paused && !muted && voice==='speaking'
    const message = empty ? '暂无讲解' : ended ? '讲解结束' : paused ? '已暂停' : muted ? '已静音' :
      voice==='unavailable' ? '语音不可用 · 字幕' : voice==='loading' ? '准备播报' : playing ? '正在讲解' : '字幕讲解'
    root.classList.toggle('tr-speaking',playing)
    assign(find('.tr-voice'),message)
    const rate = empty ? 0 : ended ? 1 : Number.isFinite(state.totalProgress) ? fraction(state.totalProgress) :
      (part.start+part.duration*fraction(state.progress))/seconds
    const percent = Math.round(rate*100)
    progress.firstElementChild.style.transform = 'scaleX('+rate+')'
    if (progress.getAttribute('aria-valuenow')!==String(percent)) progress.setAttribute('aria-valuenow',String(percent))
    assign(find('.tr-index'),empty ? '暂无步骤' : `第 ${index+1} / ${parts.length} 步`)
    assign(find('.tr-count'),done ? `已演示 ${done.size} / ${plan.length} 台` : `${percent}%`)
    button(previous,'previous',empty || index===0)
    button(next,'next',index>=parts.length-1)
    button(play,ended ? 'replay' : paused ? 'resume' : 'pause',empty)
    button(speaker,muted ? 'unmute' : 'mute',empty || voice==='unavailable')
    if (ended) {
      restart.hidden = true
      restart.removeAttribute('data-tour')
    } else {
      restart.hidden = false
      button(restart,'replay',empty)
    }
  }
  const error = find('.tr-error')
  function failed(cause) {
    console.warn('场景播放控制失败',cause?.name || '未识别的异常')
    error.textContent = '未能切换播放状态，请重试'
    error.hidden = false
  }
  root.onclick = e => {
    const button = e.target.closest('button')
    if (!button || button.disabled) return
    error.hidden = true
    const {tour:action,tourTab,step} = button.dataset
    if (tourTab) return tab(tourTab,true)
    try {
      if (action==='jump') tab('devices')
      const result = action==='jump' ? control(action,Number(step)) : control(action)
      if (result?.catch) result.catch(failed)
    } catch (cause) { failed(cause) }
  }
  if (empty) {
    find('.tr-caption').textContent = '这个场景暂时没有可演示的步骤。'
    find('.tr-tabs').hidden = true
  }
  update()
  return update
}
