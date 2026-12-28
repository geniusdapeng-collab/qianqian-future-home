import './intake.css'
import { roomTypes, limit, rect, extent, checkLayout, floorArea, resizePlan, readBrief, colors, recognize, template,
  floorNames, levelsOf, combineLevels, assignTypes } from './recognition.js'
import { catalog, configure, naturalPalette } from './model.js'

const materials = {wood:'木饰面', accent:'点缀', fabric:'织物', rug:'地毯'}
const schemes = {
  '自然原木': naturalPalette,
  '奶油暖白': {wood:'#d3ac84',accent:'#c18461',fabric:'#f5e8d3',rug:'#dec8ae'},
  '烟灰胡桃': {wood:'#90604b',accent:'#48616c',fabric:'#c6beb2',rug:'#958c83'},
  '浅海微风': {wood:'#d2ac79',accent:'#578a9a',fabric:'#ebede8',rug:'#a9c1c5'}
}
const imageTypes = '.jpg,.jpeg,.png,.webp'
const textTypes = '.txt,.md,.docx,.pdf'
const escape = s => String(s ?? '').replace(/[<>&"']/g, c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'})[c])
const icon = path => '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg>'
const upload=icon('M12 16V3m-5 5 5-5 5 5M4 14v6h16v-6')
const close=icon('M6 6l12 12M18 6 6 18')
const maxChars=40000
const nextId = ()=>'s'+crypto.randomUUID().replaceAll('-','').slice(0,15)
const replaceIds = rooms=>rooms.map(r=>({...r,id:nextId()}))
const validImage = s => typeof s==='string' && /^data:image\/(?:jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/.test(s)
const validColor = s => /^#[\da-f]{6}$/i.test(s)
const validScheme = palette=>palette && Object.keys(materials).every(k=>validColor(palette[k]))
function checkFile(file) {
  if (!file.size || file.size > 12*1024*1024) throw Error('请选择非空且不超过 12 MB 的文件')
}

async function pdf(file,asPlan,pageNumber=1) {
  const {getDocument, GlobalWorkerOptions} = await import('pdfjs-dist/build/pdf.mjs')
  GlobalWorkerOptions.workerSrc = new URL('./pdf.worker.min.mjs',document.baseURI).href
  const task = getDocument({
    data: new Uint8Array(await file.arrayBuffer()), cMapUrl: new URL('./cmaps/', document.baseURI).href,
    cMapPacked:true, useWasm:false, useSystemFonts:true, maxImageSize:48000000
  })
  try {
    const doc=await task.promise
    if (asPlan) {
      if(!Number.isInteger(pageNumber) || pageNumber<1 || pageNumber>doc.numPages)
        throw Error('户型 PDF 共 '+doc.numPages+' 页，请填写有效页码后重新导入。')
      const page=await doc.getPage(pageNumber)
      const unscaled = page.getViewport({scale:1})
      const viewport=page.getViewport({scale: 1280 / Math.max(unscaled.width, unscaled.height)})
      const canvas=document.createElement('canvas')
      canvas.width=Math.max(1,Math.round(viewport.width))
      canvas.height=Math.max(1,Math.round(viewport.height))
      await page.render({canvas,viewport}).promise
      return canvas
    }
    if (doc.numPages>48) throw Error('报告请控制在 48 页内')
    let out=''
    for(let i=1;i<=doc.numPages;i++) {
      const page=await doc.getPage(i)
      const text=await page.getTextContent()
      out+=text.items.map(item=>(item.str || '')+(item.hasEOL?'\n':'')).join('')+'\n'
      page.cleanup()
      if(out.length>maxChars) throw Error('请提取报告要点，保留 4 万字以内')
    }
    return out
  } catch (error) {
    if (error.name === 'PasswordException') throw Error('请先解除 PDF 的密码保护')
    if (/^(报告请|请提取|户型 PDF)/.test(error.message)) throw error
    throw Error('无法读取 PDF，请检查文档或换成图片、纯文本')
  } finally {
    await task.destroy()
  }
}
async function report(file) {
  checkFile(file)
  let text
  if (/\.pdf$/i.test(file.name)) text=await pdf(file,false)
  else if (/\.docx$/i.test(file.name)) {
    const {unzipSync,strFromU8}=await import('fflate')
    const bytes=new Uint8Array(await file.arrayBuffer())
    const target='word/document.xml'
    let found=0
    try {
      const xml=unzipSync(bytes,{filter:f=>f.name===target && ++found===1 && f.originalSize<=6_000_000})[target]
      if (!xml || found!==1) throw Error('DOCX 正文无效或文件过大')
      const source=strFromU8(xml)
      if (/<!DOCTYPE/i.test(source)) throw Error('无法解析外部实体')
      const doc=new DOMParser().parseFromString(source,'application/xml')
      if (doc.querySelector('parsererror')) throw Error('文档结构损坏')
      text=[...doc.getElementsByTagNameNS('*','p')].map(p=>
        [...p.getElementsByTagNameNS('*','t')].map(t=>t.textContent).join('')).join('\n')
    } catch {
      throw Error('DOCX 正文读取失败，请检查文件、解除保护或另存为 TXT')
    }
  } else if (/\.(txt|md)$/i.test(file.name)) {
    const bytes=await file.arrayBuffer()
    try { text=new TextDecoder('utf-8',{fatal:true}).decode(bytes) }
    catch { text=new TextDecoder('gb18030',{fatal:true}).decode(bytes) }
    if(text.includes('\0')) throw Error('请使用 UTF-8 或 GB18030 编码的文本文件')
  } else throw Error('档案和报告支持 TXT、MD、DOCX、文字版 PDF')
  text=text.trim()
  if (!text) throw Error('没有读到文字，扫描件请先转成可复制的文本')
  if (text.length>maxChars) throw Error('请提取报告要点，保留 4 万字以内')
  return text
}
async function readImage(file,asPlan,pageNumber) {
  checkFile(file)
  let canvas
  if (asPlan && /\.pdf$/i.test(file.name)) canvas=await pdf(file,true,pageNumber)
  else {
    if (!/\.(jpe?g|webp|png)$/i.test(file.name)) throw Error('请使用 JPG、PNG 或 WebP 图片')
    let source
    try { source=await createImageBitmap(file) }
    catch { throw Error('图片无法解码，请检查文件或更换图片') }
    try {
      if (source.width*source.height>48000000) throw Error('请将图片缩小至 4800 万像素以内')
      canvas=document.createElement('canvas')
      const k=Math.min(1,(asPlan ? 1280 : 144)/Math.max(source.width,source.height))
      canvas.width=Math.max(1,Math.round(source.width*k))
      canvas.height=Math.max(1,Math.round(source.height*k))
      const ctx=canvas.getContext('2d')
      ctx.drawImage(source,0,0,canvas.width,canvas.height)
    } finally {source.close()}
  }
  const ctx=canvas.getContext('2d')
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height)
  ctx.globalCompositeOperation='destination-over'
  ctx.fillStyle='white'
  ctx.fillRect(0,0,canvas.width,canvas.height)
  let src=canvas.toDataURL('image/jpeg',.82)
  if(src.length>500000) src=canvas.toDataURL('image/jpeg',.46)
  if(!validImage(src) || src.length>750000) throw Error('图片细节过多，请先裁剪或压缩')
  return {pixels,src}
}

const button=(action,label,cls='')=>'<button type="button" data-do="'+action+'" class="'+cls+'">'+label+'</button>'
function fileButton(key,label,accept,multiple=false) {
  return button('pick-'+key, upload+label,'if-link')+'<input type="file" name="'+key+'" accept="'+accept+'" '+(multiple?'multiple':'')+' hidden>'
}
function page(p,isNew) {
  return `<form class="intake" autocomplete="off" aria-label="方案编辑器" role="dialog" aria-modal="true">
    <div class="if-header">
      <div>${button('back',icon('M20 12H4m7-7-7 7 7 7')+'返回')}
        <b>${isNew?'新建方案':'编辑方案'}</b></div>
      <div><small>仅在本机处理资料</small>
        <button class="if-primary" type="submit">生成 3D 方案 ${icon('M4 12h16m-7-7 7 7-7 7')}</button></div>
    </div>
    <div class="if-message" role="status" aria-live="polite" hidden></div>
    <div class="if-body">
      <div class="if-column">
        <section>
          <div class="if-title"><strong><i>01</i>客户档案</strong>${fileButton('profileFile','导入档案',textTypes)}</div>
          <label>方案名称<input name="title" value="${escape(p.title)}" maxlength="40" placeholder="如 云栖雅苑" required></label>
          <div class="if-pair">
            <label>客户称呼<input name="client" value="${escape(p.client)}" maxlength="30" placeholder="选填"></label>
            <label>预算（元）<input type="number" min="0" max="99999999" step="0.01" name="budget" placeholder="暂未确定" value="${escape(p.budget||'')}"></label>
          </div>
          <label>家庭与生活习惯<textarea rows="2" name="profile" maxlength="${maxChars}" placeholder="一家三口，女儿上小学，偶尔居家办公">${escape(p.profile)}</textarea></label>
          <div class="if-inline"><label for="if-needs">客户需求</label>${fileButton('needsFile','导入需求报告',textTypes)}</div>
          <textarea id="if-needs" name="needs" rows="3" maxlength="${maxChars}" placeholder="客厅想看电影，卧室要起夜灯，不装摄像头">${escape(p.needs)}</textarea>
          <small>支持 TXT、MD、DOCX 和文字版 PDF，单份 ≤ 12 MB。</small>
          <label>风格与设备偏好<textarea name="preferences" rows="2" maxlength="4000" placeholder="喜欢原木色和暖光，空调 25 度">${escape(p.preferences)}</textarea></label>
          <div class="if-clues"></div>
        </section>
        <section>
          <div class="if-title"><strong><i>02</i>软装配色</strong>${fileButton('references','添加参考图',imageTypes,true)}</div>
          <div class="if-palettes"></div>
          <small>最多 4 张参考图，点击色块可微调。自动搭配优先保留参考图或自选色，生成后可逐间调整软装。</small>
        </section>
      </div>
      <div class="if-column">
        <section>
          <div class="if-title"><strong><i>03</i>户型与房间</strong>${fileButton('floorFile','导入户型图',imageTypes+',.pdf')}</div>
          <div class="if-levels">
            <div class="if-floor-actions">
              <select name="floorId" aria-label="当前楼层"></select>
              ${button('addFloor','＋ 新增楼层')}${button('copyFloor','复制本层')}${button('removeFloor','移除本层')}
              ${button('restoreFloor','恢复移除')}
            </div>
            <div class="if-floor-details">
              <label>楼层名<input name="floorName" maxlength="12" required></label>
              <label>层高（米）<input type="number" name="floorHeight" min="2.4" max="6" step="any" required></label>
              <label>PDF 页码<input name="pdfPage" type="text" inputmode="numeric" maxlength="5" placeholder="1"></label>
              <small class="if-total"></small>
            </div>
          </div>
          <div class="if-scale">
            <label>本层面积（㎡）<input type="number" name="area" min="30" max="500" step="any" required value="${p.area}"></label>
            <label>居室数<select name="bedrooms">${[1,2,3,4].map(n=>'<option value="'+n+'" '+(n===p.bedrooms?'selected':'')+'>'+n+' 室</option>').join('')}</select></label>
            ${button('rebuild','按档案重排')}${button('fit','匹配面积')}
          </div>
          <small>由低到高逐层导入浅底深墙的 JPG、PNG、WebP 或 PDF。多页 PDF 请先填页码。每层 30 至 500 ㎡，最多 6 层。</small>
          <div class="if-canvas"><svg data-plan xmlns="http://www.w3.org/2000/svg" aria-label="户型校准图"></svg></div>
          <div class="if-tools">
            ${button('draw',icon('M4 4h16v16H4zM9 12h6m-3-3v6')+'画房间')}
            ${button('undo',icon('M3 10h11a5 5 0 1 1 0 10H8M3 10l5-5m-5 5 5 5')+'撤销')}
            ${button('clear','清空重画')}${button('base','隐藏底图')}
          </div>
          <small class="if-tip"></small>
          <div class="if-check" role="status"></div>
          <div class="if-room"></div>
          <div class="if-analysis"></div>
          ${isNew?'':'<small>保存后会更新推荐设备，保留同一房间的手动配置及门店价。重排户型、删房或改用途会重配受影响的点位与场景。</small>'}
        </section>
      </div>
    </div>
  </form>`
}

export function openIntake(container,project,{save,cancel,isNew=false}) {
  const p=structuredClone(project||{})
  p.id ||=nextId()
  p.title ??=''
  p.area=Number(p.area)||120
  p.bedrooms=Number(p.bedrooms)||3
  p.planSource ||=p.rooms?.length?'manual':'template'
  p.rooms ||=replaceIds(template(p.area,p.bedrooms,[p.profile,p.needs,p.preferences].join('。')))
  const levels=levelsOf(p)
  for(const level of levels) {
    if(!validImage(level.planBase?.src)) level.planBase=null
    level.history=[]
  }
  let at=0
  const removed=[]
  function useLevel(i) {
    at=i
    const {area,rooms,planSource,planBase,bedrooms}=levels[i]
    Object.assign(p,{area,rooms,planSource,planBase,bedrooms})
  }
  useLevel(0)
  p.refs=(p.refs || []).filter(r=>validImage(r?.src) && validScheme(r?.palette)).slice(0,4)
  if(!validScheme(p.palette)) p.palette=schemes['自然原木']
  p.style ||= '自然原木'
  let selected=p.rooms[0]?.id, drawing=false, showImage=true, active=null, busy=false
  const initialArea=p.area, initialBedrooms=p.bedrooms
  let autoSize=isNew && levels.length===1, autoBudget=isNew && !p.budget, autoStyle=isNew && !p.refs.length
  container.innerHTML=page(p,isNew)
  const form=container.querySelector('.intake')
  const find=s=>form.querySelector(s)
  const el=name=>form.elements.namedItem(name)
  const action=name=>find('[data-do="'+name+'"]')
  const plan=find('[data-plan]')
  const current=()=>p.rooms.find(r=>r.id===selected)
  const notes=()=>[el('profile').value,el('needs').value,el('preferences').value].join('。')
  const fields=()=>Object.fromEntries(['title','profile','client','preferences','needs'].map(k=>[k,el(k).value.trim()]))
  const announce=(message='',error=false)=>{
    const target=find('.if-message')
    target.hidden=!message
    target.classList.toggle('if-error',error)
    target.textContent=message
  }
  // Keep the editor and undo history local to one floor. Flatten only for pricing and saving.
  function capture() {
    const {area,rooms,planSource,planBase,bedrooms}=p
    Object.assign(levels[at],{area,rooms,planSource,planBase,bedrooms})
  }
  function wholeHouse() {
    capture()
    const result={...p,...fields(),...combineLevels(levels),budget:+el('budget').value}
    delete result.planBase
    return result
  }
  function floorInfo() {
    capture()
    const total=levels.reduce((sum,f)=>sum+f.area,0)
    find('.if-total').textContent='共 '+levels.length+' 层 · '+Number(total.toFixed(2))+' ㎡'
    el('floorId').innerHTML=levels.map((f,i)=>
      '<option value="'+escape(f.id)+'" '+(i===at?'selected':'')+'>'+escape(f.name || '未命名')+' · '+Number(f.area.toFixed(2))+' ㎡</option>').join('')
    action('removeFloor').disabled=levels.length===1
    action('addFloor').disabled=action('copyFloor').disabled=levels.length>=floorNames.length
    action('restoreFloor').hidden=!removed.length
    action('restoreFloor').disabled=levels.length>=floorNames.length
  }
  function switchFloor(index,initial=false) {
    if(!initial) autoSize=false
    useLevel(index)
    el('floorName').value=levels[at].name
    el('floorHeight').value=levels[at].height
    el('pdfPage').value=p.planBase?.pageNumber || ''
    el('area').value=p.area
    el('bedrooms').value=p.bedrooms
    selected=p.rooms[0]?.id
    drawing=!p.rooms.length
    showImage=true
    showClues(false)
    renderPlan()
  }
  function changeFloor(key) {
    capture()
    if(key==='removeFloor') {
      if(levels.length<=1) return
      removed.push({index:at,level:levels.splice(at,1)[0]})
      if(removed.length>6) removed.shift()
      switchFloor(Math.min(at,levels.length-1))
      announce('本层已从草稿移除，生成前可以点「恢复移除」。')
      return
    }
    if(levels.length>=floorNames.length) return
    if(key==='restoreFloor') {
      if(!removed.length) return
      const {index,level}=removed.pop()
      const pos=Math.min(index,levels.length)
      levels.splice(pos,0,level)
      switchFloor(pos)
      return
    }
    const name=floorNames.find((label,i)=>i>=levels.length && !levels.some(l=>l.name===label)) ||
      floorNames.find(label=>!levels.some(l=>l.name===label))
    const base=levels[at], copy=key==='copyFloor'
    const draft=copy?base:{area:base.area,bedrooms:base.bedrooms,height:base.height,planSource:'template',
      planBase:null,rooms:template(base.area,base.bedrooms,notes())}
    levels.push({...draft,name,id:nextId(),rooms:replaceIds(draft.rooms),history:[]})
    switchFloor(levels.length-1)
    announce(copy?'已复制本层户型，可独立调整。设备将按档案重新配置。':'已新增一层，可单独导入户型图或在模板上修改。')
  }
  function snapshot() {
    return {rooms: p.rooms.map(r=>({...r})), planSource:p.planSource, planBase:p.planBase,
      selected, area:p.area, bedrooms:p.bedrooms}
  }
  function remember(state=snapshot()) {
    const history=levels[at].history
    if(history.length>=24) history.shift()
    history.push(state)
  }
  function applyTemplate(fresh) {
    const rooms=template(+el('area').value,+el('bedrooms').value,notes())
    if(fresh) {
      remember()
      p.rooms=replaceIds(rooms)
      p.planBase=null
      p.planSource='template'
    } else {
      p.rooms=rooms.map((room,i)=>({...room,id:p.rooms[i]?.id || nextId()}))
    }
    p.area=+el('area').value
    p.bedrooms=+el('bedrooms').value
    if(!current()) selected=p.rooms[0]?.id
    drawing=false
  }
  function showClues(auto) {
    const text=notes(), summary=readBrief(text,levels)
    if(auto && autoBudget) el('budget').value=summary.budget || ''
    if(auto && autoSize) {
      el('area').value=summary.area || initialArea
      el('bedrooms').value=summary.bedrooms || initialBedrooms
      if(p.planSource==='image' && p.rooms.length) {
        if(p.area!==+el('area').value) Object.assign(p,resizePlan(p.rooms,p.planBase,+el('area').value))
        p.area=+el('area').value
        p.bedrooms=+el('bedrooms').value
        p.rooms=assignTypes(p.rooms,p.bedrooms,text)
      }
    }
    if(auto && levels.length===1 && p.planSource==='template' && el('area').validity.valid) applyTemplate(false)
    const numbers=[
      levels.length===1 && summary.area && summary.area!==+el('area').value && summary.area+' ㎡',
      levels.length===1 && summary.bedrooms && summary.bedrooms!==+el('bedrooms').value && summary.bedrooms+' 室',
      summary.budget && summary.budget!==+el('budget').value && '预算 '+summary.budget+' 元'
    ].filter(Boolean)
    find('.if-clues').innerHTML=summary.labels.map(({label,excluded})=>
      '<span class="'+(excluded?'if-no':'')+'">'+(excluded?'不选 · ':'')+label+'</span>').join('')+
      (numbers.length?button('adopt','采用文中数值 · '+numbers.join(' / ')):'')
    if(auto && autoStyle) {
      const scheme=/胡桃|深色|黑灰|深灰/.test(text)?'烟灰胡桃':/奶油|暖白|浅色/.test(text)?'奶油暖白':
        /浅海|海洋|蓝色|蓝灰/.test(text)?'浅海微风':'自然原木'
      if(scheme!==p.style) setStyle(scheme,schemes[scheme])
    }
  }
  function setStyle(name,palette) {
    p.style=name
    p.palette={...palette}
    drawStyles()
  }
  function drawStyles() {
    const swatches=colors=>Object.keys(materials).map(k=>'<i style="background:'+colors[k]+'"></i>').join('')
    find('.if-palettes').innerHTML=`
      <div class="if-options">${Object.entries(schemes).map(([name,colors])=>
        button('scheme-'+name,'<span>'+swatches(colors)+'</span>'+name,p.style===name?'if-chosen':'')).join('')}</div>
      <div class="if-gallery">${p.refs.map((r,i)=>
        '<div>'+button('ref-'+i,'<img alt="参考图 '+(i+1)+'" src="'+r.src+'"><span>'+swatches(r.palette)+'</span>',
          p.style==='参考图 '+(i+1)?'if-chosen':'')+
          '<button type="button" data-do="delete-'+i+'" aria-label="移除参考图 '+(i+1)+'">'+close+'</button></div>').join('')}</div>
      <div class="if-materials">${Object.entries(materials).map(([key,label])=>
        '<label><input type="color" name="'+key+'" value="'+p.palette[key]+'">'+label+'</label>').join('')}</div>`
    action('pick-references').disabled=p.refs.length>=4
  }
  function viewport() {
    const world=[...p.rooms]
    if(p.planBase) world.push(p.planBase)
    else world.push({x:0,z:0,w:Math.sqrt(p.area*1.28),d:Math.sqrt(p.area/1.28)})
    const bounds=world.map(extent)
    const [l,t,r,b]=[0,1,2,3].map(k=>(k<2?Math.min:Math.max)(...bounds.map(box=>box[k])))
    const gap=Math.max(r-l,b-t)*.1
    return [l-gap,t-gap,r-l+gap*2,b-t+gap*2]
  }
  function paint(view=viewport()) {
    plan.setAttribute('viewBox',view.join(' '))
    const unit=Math.max(view[2]/(plan.clientWidth||600),view[3]/(plan.clientHeight||390))
    const activeRoom=current()
    const ordered=p.rooms.filter(r=>r!==activeRoom)
    if(activeRoom) ordered.push(activeRoom)
    const base=p.planBase
    plan.innerHTML=(showImage && base?
      '<image width="'+base.w+'" height="'+base.d+'" x="'+(base.x-base.w/2)+'" y="'+(base.z-base.d/2)+'" href="'+base.src+'" opacity=".84"/>':'')+
      ordered.map(r=>{
        const chosen=r===activeRoom
        const [l,t,right,bottom]=extent(r), size=Math.min(13*unit,r.w*.32,r.d*.25)
        const max=Math.max(1,Math.floor(.89*r.w/size))
        const name=r.name.length>max?r.name.slice(0,Math.max(1,max-1))+'…':r.name
        const shade=chosen?'#afd669':'#e3e9dd'
        const label=r.w>5*size && r.d>3.4*size
        const corners=[[l,t],[right,t],[right,bottom],[l,bottom]]
        return `<g data-room="${escape(r.id)}">
          <rect x="${l}" y="${t}" width="${r.w}" height="${r.d}" fill="${shade}" fill-opacity="${showImage && base?.src ? (chosen ? .42 : .28) : .93}" vector-effect="non-scaling-stroke" stroke="${chosen?'#3c592d':'#88947f'}" stroke-width="${chosen?2:1.3}"/>
          <text x="${r.x}" y="${r.z+(label?-.16:.32)*size}" font-size="${size}">${escape(name)}</text>
          ${label?'<text x="'+r.x+'" y="'+(r.z+1.08*size)+'" font-size="'+size*.83+'">'+(r.d*r.w).toFixed(1)+' ㎡</text>':''}
          ${chosen && !drawing ? corners.map(([x,z],i)=>
            '<circle data-corner="'+i+'" cx="'+x+'" cy="'+z+'" r="'+(5*unit)+'" stroke="#345033" stroke-width="'+1.6*unit+'" fill="white"/>').join(''):''}
        </g>`
      }).join('')
  }
  function renderRoom() {
    const r=current()
    if(!r) {
      find('.if-room').textContent='请选择「画房间」，在图上拖出一个矩形。'
      return
    }
    find('.if-room').innerHTML=`
      <div class="if-inline">
        <select aria-label="选择房间" name="selected">${p.rooms.map((s,i)=>
          '<option value="'+escape(s.id)+'" '+(s===r?'selected':'')+'>'+String(i+1).padStart(2,'0')+' · '+escape(s.name)+'</option>').join('')}</select>
        ${button('remove','移除房间','if-link')}
      </div>
      <div class="if-row">
        <label>用途<select name="roomType">${Object.entries(roomTypes).map(([k,title])=>
          '<option value="'+k+'" '+(r.type===k?'selected':'')+'>'+title+'</option>').join('')}</select></label>
        <label>房间名<input name="roomName" maxlength="16" value="${escape(r.name)}" required></label>
        <label>宽（米）<input name="w" type="number" min="1" max="32" step="any" value="${r.w}" required></label>
        <label>深（米）<input name="d" type="number" min="1" max="32" step="any" value="${r.d}" required></label>
      </div>`
  }
  function updateCount() {
    const issue=checkLayout(p.rooms)
    const source={template:'按档案估算',manual:'手动校准',image:'图纸估算'}[p.planSource]||'当前户型'
    const count=find('.if-check')
    count.classList.toggle('if-error',!!issue)
    count.textContent=issue||source+'  ·  '+p.rooms.length+' 个空间  ·  合计 '+floorArea(p.rooms).toFixed(1)+' ㎡'
    const panel=find('.if-analysis')
    panel.innerHTML=''
    if(issue) return
    try {
      const devices=configure(wholeHouse(),project).devices
      const groups=[...new Set(devices.map(d=>catalog[d.kind].name))]
      const here=devices.filter(d=>p.rooms.some(r=>r.id===d.roomId)).length
      panel.innerHTML='<b>全屋预计配置 '+devices.length+' 台设备'+(levels.length>1?' · 本层 '+here+' 台':'')+'</b><div>'+groups.map(escape).join('、')+'</div>'
    } catch(error) {
      panel.textContent=error.message
    }
  }
  function renderPlan() {
    floorInfo()
    plan.classList.toggle('if-drawing',drawing)
    action('draw').classList.toggle('if-chosen',drawing)
    action('draw').disabled=p.rooms.length>=limit
    action('undo').disabled=!levels[at].history.length
    action('clear').disabled=!p.rooms.length
    action('fit').disabled=!p.rooms.length
    action('base').hidden=!p.planBase
    action('base').textContent=showImage?'隐藏底图':'显示底图'
    find('.if-tip').textContent=drawing?'在图上拖出房间，单边至少 1 米。再次点「画房间」可退出。':
      '拖动房间调整位置，拖动角点缩放。每层最多 12 间，按矩形估算。'
    paint()
    renderRoom()
    updateCount()
  }
  function toPoint(event) {
    const loc=new DOMPoint(event.clientX,event.clientY).matrixTransform(plan.getScreenCTM().inverse())
    return [loc.x,loc.y]
  }
  function snap(value,axis,span=0) {
    let offset=0, best=active.view[2]*.014
    for (const room of p.rooms) if(room.id!==selected) {
      const bounds=extent(room)
      for(const k of [axis,axis+2]) {
        for(const delta of [bounds[k]-value,bounds[k]-value-span]) {
          if(Math.abs(delta)<best) {offset=delta;best=Math.abs(delta)}
        }
      }
    }
    return value+offset
  }
  plan.onpointerdown=event=>{
    if(active || busy || event.button!==0 || !event.isPrimary) return
    const id=event.target.closest('[data-room]')?.dataset.room
    if(!drawing && !id) return
    const start=toPoint(event)
    active={id:event.pointerId, view:viewport(), start, prior:snapshot(), corner:event.target.dataset.corner}
    plan.setPointerCapture(event.pointerId)
    if(drawing) {
      const type=p.rooms.length?'bedroom':'living'
      selected=nextId()
      active.start=[snap(start[0],0),snap(start[1],1)]
      p.rooms.push({id:selected,name:roomTypes[type],type,...rect([...active.start,...active.start])})
    } else {
      selected=id
      active.box=extent(current())
      paint(active.view)
    }
  }
  plan.onpointermove=event=>{
    if(!active || active.id!==event.pointerId) return
    const [x,z]=toPoint(event), [ox,oz]=active.start
    if(Math.hypot(ox-x,oz-z)<.025 && !active.moved) return
    active.moved=true
    const r=current()
    if(drawing) Object.assign(r,rect([ox,oz,snap(x,0),snap(z,1)]))
    else {
      const [l,t,right,bottom]=active.box
      if(active.corner!=null) {
        const k=+active.corner
        Object.assign(r,rect([k===1||k===2?l:right,k>1?t:bottom,snap(x,0),snap(z,1)]))
      } else {
        const left=snap(l+x-ox,0,right-l), top=snap(t+z-oz,1,bottom-t)
        Object.assign(r,rect([left,top,left+right-l,top+bottom-t]))
      }
    }
    paint(active.view)
  }
  function restore({rooms,selected:id,planBase,planSource,area,bedrooms}) {
    Object.assign(p,{rooms,planBase,planSource,area,bedrooms})
    el('area').value=area
    el('bedrooms').value=bedrooms
    el('pdfPage').value=planBase?.pageNumber || ''
    selected=id
    drawing=false
    showImage=true
  }
  function finish(event,cancelled) {
    if(!active || active.id!==event.pointerId) return
    const r=current()
    if(cancelled || r.w<1 || r.d<1 || r.w>32 || r.d>32) {
      restore(active.prior)
      if(!cancelled) announce('房间单边需在 1 至 32 米之间，已还原。',true)
    } else if(active.moved) {
      remember(active.prior)
      p.planSource='manual'
      drawing=false
      autoSize=false
      announce()
    }
    active=null
    renderPlan()
  }
  plan.onpointerup=e=>finish(e,false)
  plan.onpointercancel=e=>finish(e,true)
  plan.onlostpointercapture=e=>finish(e,true)
  function updateDimensions(changed) {
    if(!el('area').validity.valid) return
    if(p.planSource==='template') applyTemplate(false)
    else {
      if((changed==='area'||changed==='adopt') && p.rooms.length && +el('area').value!==p.area) {
        const fitted=resizePlan(p.rooms,p.planBase,+el('area').value)
        remember()
        Object.assign(p,fitted)
      }
      p.area=+el('area').value
      p.bedrooms=+el('bedrooms').value
      if(p.planSource==='image') p.rooms=assignTypes(p.rooms,p.bedrooms,notes())
    }
    showClues(false)
    renderPlan()
  }
  async function load(field,files) {
    if(!files.length || busy) return
    busy=true
    find('.if-body').inert=true
    find('[type="submit"]').disabled=true
    announce('正在本机读取资料…')
    try {
      if(field==='floorFile') {
        const area=+el('area').value, bedrooms=+el('bedrooms').value
        const pageNumber=/\.pdf$/i.test(files[0].name)?Number(el('pdfPage').value.trim() || '1'):null
        const {pixels,src}=await readImage(files[0],true,pageNumber)
        const {rooms,count,image}=recognize(pixels,area,bedrooms,notes())
        remember()
        p.rooms=replaceIds(rooms)
        p.planBase={...image,src,pageNumber}
        el('pdfPage').value=pageNumber || ''
        p.planSource='image'
        p.area=area
        p.bedrooms=bedrooms
        showImage=true
        selected=p.rooms[0]?.id
        drawing=!rooms.length
        renderPlan()
        announce(count?(pageNumber?'第 '+pageNumber+' 页':'')+'检测到 '+count+' 个候选区域'+(count>limit?'，保留最大的 12 个':'')+'。房名按面积和家庭信息暂排，请和底图核对。':
          '没有识别到封闭房间。已保留底图，请拖出房间或撤销。',!count)
      } else if(field==='references') {
        if(p.refs.length+files.length>4) throw Error('最多可保留 4 张参考图')
        const refs=[]
        for(const file of files) {
          const {src,pixels}=await readImage(file,false)
          refs.push({src,palette:colors(pixels.data)})
        }
        const index=p.refs.length
        p.refs.push(...refs)
        autoStyle=false
        setStyle('参考图 '+(index+1),refs[0].palette)
        announce('已应用本次首张参考图的配色，点击其他图片可以替换。')
      } else {
        const text=await report(files[0])
        const target=el(field==='profileFile'?'profile':'needs')
        const content=[target.value,text].filter(Boolean).join('\n')
        if(content.length>maxChars) throw Error('合并后超过 4 万字，请精简后导入')
        target.value=content
        showClues(true)
        renderPlan()
        announce('已追加 '+text.length+' 字。请核对面积、预算和推荐设备。')
      }
    } catch(error) {
      announce(error.message || '文件读取失败，请重试',true)
    } finally {
      busy=false
      find('.if-body').inert=false
      find('[type="submit"]').disabled=false
    }
  }
  form.oninput=e=>{
    const key=e.target.name
    if(['profile','needs','preferences'].includes(key)) {
      showClues(true)
      renderPlan()
    }
    if(['area','bedrooms'].includes(key)) autoSize=false
    if(key==='floorName' || key==='floorHeight') {
      if(key==='floorName') levels[at].name=e.target.value.trim()
      else levels[at].height=+e.target.value
      floorInfo()
      updateCount()
    }
    if(key==='budget') {autoBudget=false;showClues(false)}
    if(Object.hasOwn(materials,key)) {
      autoStyle=false
      p.style='自选配色'
      p.palette={...p.palette,[key]:e.target.value}
      find('.if-palettes .if-chosen')?.classList.remove('if-chosen')
    }
  }
  form.onchange=e=>{
    const {name,value}=e.target
    if(e.target.type==='file') {
      const files=[...e.target.files]
      e.target.value=''
      void load(name,files)
    } else if(name==='floorId') {
      capture()
      switchFloor(levels.findIndex(f=>f.id===value))
      announce()
    } else if(name==='selected') {
      selected=value
      renderPlan()
    } else if(['area','bedrooms'].includes(name)) updateDimensions(name)
    else if(['roomName','roomType','w','d'].includes(name)) {
      const r=current()
      if(!r) return
      if(!e.target.checkValidity() || !value.trim()) {
        announce('请填写有效的房间名称和 1 至 32 米的边长。',true)
        renderRoom()
        return
      }
      remember()
      if(name==='roomName') r.name=value.trim()
      else if(name==='roomType') {
        if(Object.values(roomTypes).includes(r.name) || ['主卧','次卧','客卧','长辈房'].includes(r.name)) r.name=roomTypes[value]
        r.type=value
      } else {
        const [l,t]=extent(r)
        Object.assign(r,rect([l,t,l+(name==='w'?+value:r.w),t+(name==='d'?+value:r.d)]))
      }
      p.planSource='manual'
      autoSize=false
      announce()
      renderPlan()
    }
  }
  form.onclick=e=>{
    const key=e.target.closest('[data-do]')?.dataset.do
    if(!key || active) return
    if(key==='back') {cancel();return}
    if(busy) return
    announce()
    try {
      if(key.startsWith('pick-')) el(key.slice(5)).click()
      else if(['addFloor','copyFloor','removeFloor','restoreFloor'].includes(key)) changeFloor(key)
      else if(key==='adopt') {
        const brief=readBrief(notes())
        if(levels.length===1 && brief.area) el('area').value=brief.area
        if(levels.length===1 && brief.bedrooms) el('bedrooms').value=brief.bedrooms
        if(brief.budget) el('budget').value=brief.budget
        autoSize=autoBudget=false
        updateDimensions('adopt')
      } else if(key.startsWith('scheme-')) {
        autoStyle=false
        setStyle(key.slice(7),schemes[key.slice(7)])
      } else if(key.startsWith('ref-')) {
        const i=+key.slice(4)
        autoStyle=false
        setStyle('参考图 '+(i+1),p.refs[i].palette)
      } else if(key.startsWith('delete-')) {
        const i=+key.slice(7), selectedIndex=Number(p.style.match(/^参考图 (\d)$/)?.[1])-1
        p.refs.splice(i,1)
        if(i===selectedIndex) p.style='自选配色'
        if(i<selectedIndex) p.style='参考图 '+selectedIndex
        drawStyles()
      } else {
        if(key==='rebuild') {
          applyTemplate(true)
          autoSize=false
        }
        if(key==='fit') {
          const fit=resizePlan(p.rooms,p.planBase,+el('area').value)
          remember()
          Object.assign(p,fit,{area:+el('area').value})
        }
        if(key==='draw') drawing=!drawing
        if(key==='base') showImage=!showImage
        if(key==='undo' && levels[at].history.length) restore(levels[at].history.pop())
        if(key==='remove' || key==='clear') {
          remember()
          p.rooms=key==='clear'?[]:p.rooms.filter(r=>r.id!==selected)
          p.planSource='manual'
          selected=p.rooms[0]?.id
          drawing=!p.rooms.length
          autoSize=false
        }
        renderPlan()
      }
    } catch(error) {
      announce(error.message,true)
    }
  }
  form.onsubmit=async event=>{
    event.preventDefault()
    if(active || busy) return
    if(!el('title').value.trim()) {announce('请填写方案名称',true);el('title').focus();return}
    const issue=checkLayout(p.rooms)
    if(issue) {announce(issue,true);return}
    busy=true
    action('back').disabled=true
    find('.if-body').inert=true
    find('[type="submit"]').disabled=true
    announce('正在生成全屋方案…')
    try {
      if(+el('area').value!==p.area || +el('bedrooms').value!==p.bedrooms) updateDimensions('area')
      const draft=wholeHouse()
      configure({...draft},project)
      await save(structuredClone(draft))
    } catch(error) {
      announce(error.message || '方案保存失败，请重试',true)
    } finally {
      busy=false
      action('back').disabled=false
      find('.if-body').inert=false
      find('[type="submit"]').disabled=false
    }
  }
  form.onkeydown=e=>{
    if(e.key!=='Tab') return
    const items=[...form.querySelectorAll('button, input, select, textarea')].filter(item=>!item.disabled && !item.hidden && !item.closest('[inert]'))
    if(!items.length) return
    if(e.shiftKey && e.target===items[0]) {e.preventDefault();items.at(-1).focus()}
    else if(!e.shiftKey && e.target===items.at(-1)) {e.preventDefault();items[0].focus()}
  }
  drawStyles()
  switchFloor(0,true)
  action('back').focus({preventScroll:true})
}
