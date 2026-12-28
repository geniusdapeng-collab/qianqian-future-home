import {choiceFor, finishFor, themes} from './decor.js'
import {esc, icon} from './icons.js'
import woodMap from '../assets/american_walnut_veneer.jpg'
import stoneMap from '../assets/marble_tiles_02.jpg'
import './atelier.css'

const notes = {
  atelier: '浅橡木、奶白织物与香槟金',
  noir: '深胡桃木、烟灰石与古铜金',
  ink: '烟熏木、水墨灰石与黛青',
  source: '沿用原木色、布艺与地毯'
}
const title = key => key === 'source' ? '档案配色' : themes[key].name
const pressed = (el, on) => el.setAttribute('aria-pressed',String(on))
const swatches = {wood:'木饰面',stone:'石材',fabric:'布艺',accent:'点缀色',metal:'金属'}
function paint(el, finishes) {
  for (const key of Object.keys(swatches)) el.style.setProperty('--at-'+key, finishes[key])
}

// A single draft survives room and camera changes. Callbacks receive copies, never the editor's state.
export function atelier(aside,p,{current,select,preview,save,close,toast}) {
  const original = structuredClone(p.decor)
  let draft = structuredClone(original)
  let scope = 'all', comparing = false, cleared = null
  const editor = document.createElement('div')
  editor.className = 'at-editor'
  const find = selector => editor.querySelector(selector)
  const roomName = r => p.floors.length > 1 ? p.floors.find(f=>f.id===r.floor).name + ' · ' + r.name : r.name
  const choices = ['atelier','noir','ink','source']
  editor.innerHTML = `
    <header class="at-heading">
      <h2>软装搭配</h2>
      <div class="at-compare" role="group" aria-label="同一视角对比">
        <button type="button" data-compare="original" title="查看进入搭配前的效果">原版</button>
        <button type="button" data-compare="draft">当前搭配</button>
      </div>
    </header>
    <div class="at-scroll">
      <div class="at-board" role="img">
        <i class="at-veneer"></i><i class="at-marble"></i><i class="at-linen"></i>
        <i class="at-velvet"></i><i class="at-brass"></i>
      </div>
      <div class="at-room">
        <label>${icon('Sofa',16)}<span></span>${icon('ChevronDown',14)}
          <select data-at-room aria-label="软装预览房间">
            ${p.rooms.map(r=>`<option value="${esc(r.id)}">${esc(roomName(r))}</option>`).join('')}
          </select>
        </label>
        <span class="at-current" role="status"></span>
      </div>
      <div class="at-scope" role="group" aria-label="搭配范围">
        <button type="button" data-scope="all">${icon('Layers',15)}整个方案</button>
        <button type="button" data-scope="room">${icon('Focus',15)}仅此房间</button>
      </div>
      <div class="at-exceptions" hidden>
        <span></span><button type="button" data-at="clear"></button>
      </div>
      <div class="at-choices" role="group" aria-label="材质方案">
        ${['auto','inherit'].map(key=>`
          <button type="button" class="at-automatic" data-scheme="${key}">
            ${icon(key==='auto'?'Sparkles':'House',16)}
            <b>${key==='auto'?'自动搭配':'跟随全屋'}</b>
            <span></span><i>${icon('Check',13)}</i>
          </button>`).join('')}
        ${choices.map(key=>`
          <button type="button" class="at-option" data-scheme="${key}">
            <span class="at-chips" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
            <span class="at-label"><b>${title(key)}</b><small>${notes[key]}</small></span>
            <i>${icon('Check',13)}</i>
          </button>`).join('')}
      </div>
      <span class="at-note"></span>
    </div>
    <footer class="at-foot">
      <button type="button" class="fh-btn" data-at="close">取消</button>
      <button type="button" class="fh-btn primary" data-at="save">${icon('Check',16)}保存搭配</button>
    </footer>`
  aside.replaceChildren(editor)
  const dropdown = find('[data-at-room]')
  const board = find('.at-board')
  // Share the two local surface maps already used in the 3D viewport.
  find('.at-veneer').style.backgroundImage = `url("${woodMap}")`
  find('.at-marble').style.backgroundImage = `url("${stoneMap}")`
  for (const key of choices) {
    paint(find(`[data-scheme="${key}"]`),finishFor({...p,decor:{...original,scheme:key,rooms:{}}}))
  }

  function revealSelection() {
    const choices = find('.at-choices')
    if (choices.scrollWidth<=choices.clientWidth) return
    const track = choices.getBoundingClientRect()
    const active = find('[data-scheme][aria-pressed=true]').getBoundingClientRect()
    if (active.left<track.left) choices.scrollLeft += active.left-track.left-3
    if (active.right>track.right) choices.scrollLeft += active.right-track.right+3
  }

  function refresh() {
    const r = current()
    const room = scope === 'room'
    const view = {...p,decor:comparing ? original : draft}
    const selected = room ? draft.rooms[r.id] ?? 'inherit' : draft.scheme
    const count = Object.keys(draft.rooms).length
    const hasOverride = Object.hasOwn(draft.rooms,r.id)
    const active = title(choiceFor(view,r))
    const finishes = finishFor(view,r)
    paint(board,finishes)
    board.setAttribute('aria-label',active + '，' + Object.entries(swatches).map(([key,label])=>label+finishes[key]).join('，'))
    dropdown.value = r.id
    find('.at-room label span').textContent = roomName(r)
    find('.at-current').textContent = (comparing ? '原版 · ' : hasOverride ? '单独 · ' : '') + active
    find('.at-note').textContent = notes[choiceFor(view,r)]
    for (const b of editor.querySelectorAll('[data-scope]')) pressed(b,b.dataset.scope===scope)
    for (const b of editor.querySelectorAll('[data-compare]')) pressed(b,(b.dataset.compare==='original')===comparing)
    find('[data-scheme=auto]').hidden = room
    find('[data-scheme=inherit]').hidden = !room
    find('[data-scheme=auto] span').textContent = title(choiceFor({...p,decor:{...draft,scheme:'auto'}}))
    find('[data-scheme=inherit] span').textContent = title(choiceFor({...p,decor:draft}))
    for (const b of editor.querySelectorAll('[data-scheme]')) pressed(b,b.dataset.scheme===selected)
    find('.at-exceptions').hidden = room || (!count && !cleared)
    find('.at-exceptions span').textContent = count ? `${count} 间保留单独搭配` : '每间都跟随全屋'
    find('[data-at=clear]').textContent = cleared ? '撤销统一' : '统一全屋'
    find('[data-at=save]').disabled = comparing
    find('[data-at=save]').title = comparing ? '切回当前搭配后保存' : '保存当前搭配'
    // The host replaces the device panel after initialization. Only scroll the compact swatch strip.
    if (aside.hidden) requestAnimationFrame(revealSelection)
    else revealSelection()
  }

  function show(next,originalView=false,undo=null) {
    preview(structuredClone(originalView ? original : next))
    draft = next
    comparing = originalView
    cleared = undo
    refresh()
  }
  dropdown.onchange = () => {
    try {
      select(dropdown.value)
      refresh()
    } catch (error) {
      dropdown.value = current().id
      toast('切换房间失败 · ' + error.message)
    }
  }
  editor.onclick = e => {
    const button = e.target.closest('button')
    if (!button || button.disabled) return
    const {at,scheme,scope:target,compare} = button.dataset
    try {
      if (at==='close') return close()
      if (at==='save') return save(structuredClone(draft))
      if (target) {
        scope = target
        return refresh()
      }
      if (compare) {
        const before = compare==='original'
        if (before!==comparing) show(draft,before,cleared)
        return
      }
      const next = structuredClone(draft)
      if (at==='clear') {
        next.rooms = cleared || {}
        return show(next,false,cleared ? null : draft.rooms)
      }
      if (!scheme) return
      const id = current().id
      if (scope==='all') {
        next.scheme = scheme
        show(next,false,cleared)
        if (Object.hasOwn(draft.rooms,id)) toast('这个房间保留了单独搭配，可选「跟随全屋」')
      } else {
        if (scheme==='inherit') delete next.rooms[id]
        else next.rooms[id] = scheme
        show(next)
      }
    } catch (error) {
      toast('软装搭配未完成 · ' + error.message)
    }
  }
  refresh()
  return refresh
}
