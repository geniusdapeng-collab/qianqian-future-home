import {catalog,deviceStatus,scenes,validSetting} from './model.js'
import {csvText,levelOf,mountHeight,mountName,pointCode,pointNumbers} from './pricing.js'

const domains={light:'light',spot:'light',pendant:'light',strip:'light',night:'light',
  curtain:'cover',lock:'lock',tv:'switch',air:'switch'}
const results={pending:'待验',pass:'通过',fail:'异常'}
const timeLimit=300000
const status=(kind,value)=>deviceStatus({kind,value})
const stamp=time=>time?new Date(time).toLocaleString('zh-CN',{hour12:false}):''
const exact=(object,keys)=>object&&typeof object==='object'&&!Array.isArray(object)&&
  Object.keys(object).length===keys.length&&keys.every(k=>Object.hasOwn(object,k))
const esc=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;')
  .replaceAll('>','&gt;').replaceAll('"','&quot;')
const options=(list,current)=>list.map(([value,name])=>'<option value="'+esc(value)+'"'+
  (value===current?' selected':'')+'>'+esc(name)+'</option>').join('')
const issue=message=>{throw Error(message)}

export function checkRow(row){
  if(typeof row.actual!=='string'||typeof row.note!=='string'||row.note.length>160||
    typeof row.result!=='string'||!Object.hasOwn(results,row.result))return '记录格式无效'
  if(row.actual!==''&&(!/^\d{1,3}$/.test(row.actual)||!validSetting(row.kind,Number(row.actual)))){
    return catalog[row.kind].mode==='temperature'?'请填 16–30 的整数，关机填 0':'请按设备范围填写整数'
  }
  if(row.result==='pass'){
    if(row.actual==='')return '通过前请填写实测值'
    if(Number(row.actual)!==row.target)return '实测与目标不同，请标为异常或待验'
  }
  if(row.result==='fail'&&!row.note.trim())return '请写明异常现象'
  return ''
}

function validProtocol(kind,protocol){
  return domains[kind]&&exact(protocol,['value','readAt','reportedAt'])&&validSetting(kind,protocol.value)&&
    Number.isSafeInteger(protocol.readAt)&&Number.isSafeInteger(protocol.reportedAt)&&protocol.reportedAt>0&&
    protocol.readAt>=protocol.reportedAt&&protocol.readAt-protocol.reportedAt<=timeLimit&&protocol.readAt<=Date.now()
}

// The seal is local to the store. Include effective installation dimensions and
// the scene goal, but exclude transient simulation values, prices and revision.
function sheetFor(p,scene){
  const numbers=pointNumbers(p.devices)
  const rooms=new Map(p.rooms.map(r=>[r.id,r]))
  const targets=new Map(scene.actions.map(a=>[a.id,a.value]))
  const rows=[]
  const records=new Map()
  if(p.commission?.version===1&&Array.isArray(p.commission.records)){
    for(const record of p.commission.records)if(record?.scene===scene.id)records.set(record.id,record)
  }
  const seen=new Set()
  for(const d of p.devices){
    if(!targets.has(d.id))continue
    const {id,kind,u,v}=d
    const room=rooms.get(d.roomId)
    const target=targets.get(id)
    if(!id||seen.has(id)||!room||!validSetting(kind,target))issue('点位或场景动作无效，请先核对当前方案。')
    seen.add(id)
    const floor=levelOf(p,room)
    const spec=catalog[kind],item=p.pricing?.items?.[kind]
    const point=pointCode(numbers.get(id))
    const brand=item?.brand??spec.brand??'',model=item?.model??spec.model
    const h=mountHeight(floor,spec.mount,d.height)
    const seal=JSON.stringify([p.id,scene.id,scene.name,scene.hour,id,point,kind,brand,model,
      floor.id,floor.name,floor.height,room.id,room.name,room.type,room.x,room.z,room.w,room.d,
      spec.mount,u,v,h,target])
    const row={id,point,kind,name:spec.name,brand,model,floor:floor.name,room:room.name,
      mount:mountName(spec.mount),x:(u*room.w).toFixed(3),z:(v*room.d).toFixed(3),height:h.toFixed(3),
      seal,target,actual:'',note:'',result:'pending',testedAt:null,protocol:null}
    const saved=records.get(id)
    if(saved){
      row.stale=true
      if(saved.seal===seal){
        const {actual,note,result,testedAt,protocol}=saved
        if(!checkRow({...row,actual,note,result})&&(testedAt===null&&result==='pending'||
          Number.isSafeInteger(testedAt)&&testedAt>0&&testedAt<=Date.now())){
          Object.assign(row,{actual,note,result,testedAt,stale:false})
          if(validProtocol(kind,protocol))row.protocol={...protocol}
        }
      }
    }
    rows.push(row)
  }
  if(seen.size!==targets.size)issue('场景中存在已移除的点位，请先更新场景。')
  return {scene:scene.id,name:scene.name,rows}
}

export function commissionSheet(project,sceneId){
  const scene=scenes(project).find(s=>s.id===sceneId)
  if(!scene)issue('场景已移除，请重新选择。')
  return sheetFor(project,scene)
}

function recordsFor({rows,scene}){
  return rows.filter(r=>r.protocol||r.actual!==''||r.note||r.result!=='pending')
    .map(({id,seal,actual,note,result,testedAt,protocol})=>({scene,id,seal,actual,note,result,testedAt,protocol}))
}

export function pruneCommission(project){
  if(project.commission?.version!==1)return project.commission
  const list=scenes(project)
  const scene=list.find(s=>s.id===project.commission.scene)?.id??list[0]?.id
  const prior=Array.isArray(project.commission.records)?project.commission.records:[]
  const used=new Set(prior.map(r=>r?.scene))
  const records=list.filter(s=>used.has(s.id)).flatMap(s=>recordsFor(sheetFor(project,s)))
  return {version:1,scene,records}
}

function validate(sheet){
  for(const row of sheet.rows){
    const error=checkRow(row)
    if(error)issue(row.point+' · '+error)
  }
}

export function withCommission(project,sheet){
  const current=commissionSheet(project,sheet.scene)
  if(!current.rows.length||current.rows.length!==sheet.rows.length||
    current.rows.some((row,i)=>row.seal!==sheet.rows[i].seal||row.target!==sheet.rows[i].target))
    issue('当前点位或目标已变更，请重新打开施工验收。')
  validate(sheet)
  const now=Date.now()
  current.rows.forEach((row,i)=>{
    const {actual,note,result,protocol}=sheet.rows[i]
    if(actual!==row.actual||note!==row.note||result!==row.result)
      row.testedAt=actual!==''||note||result!=='pending'?now:null
    if(protocol&&!validProtocol(row.kind,protocol))issue(row.point+' 协议读数无效。')
    Object.assign(row,{actual,note,result,protocol})
  })
  const records=(pruneCommission(project)?.records||[]).filter(r=>r.scene!==sheet.scene)
  return structuredClone({...project,commission:{version:1,scene:sheet.scene,records:records.concat(recordsFor(current))}})
}

const compare=row=>row.protocol?row.protocol.value===row.target?'读数相符':'读数有差异':''
export function commissionCsv(sheet){
  validate(sheet)
  return csvText([['场景','点号','楼层','房间','设备','品牌','型号','安装面','距左墙 (m)','距上墙 (m)','离地 (m)',
    '模拟目标','现场实测','人工结论','备注','人工记录时间','协议读数','与目标比较','设备上报时间','协议读取时间'],
    ...sheet.rows.map(r=>[sheet.name,r.point,r.floor,r.room,r.name,r.brand,r.model,r.mount,r.x,r.z,r.height,
      status(r.kind,r.target),r.actual===''?'':status(r.kind,Number(r.actual)),results[r.result],r.note,stamp(r.testedAt),
      r.protocol?status(r.kind,r.protocol.value):'',compare(r),stamp(r.protocol?.reportedAt),stamp(r.protocol?.readAt)])])
}

async function digest(data){
  if(!globalThis.crypto?.subtle)issue('请在本机工作台或 HTTPS 安全环境中使用协议回读。')
  const bytes=new TextEncoder().encode(JSON.stringify(data))
  const hash=await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')
}

export async function commissionTemplate(sheet){
  const points=sheet.rows.filter(r=>domains[r.kind]).map(({point,kind})=>({point,kind,domain:domains[kind],entity:''}))
  if(!points.length)issue('此场景无支持协议回读的设备。')
  const binding=await digest(sheet.rows.map(r=>r.seal))
  const layout=await digest([binding,points.map(p=>[p.point,p.kind,p.domain])])
  return {format:'future-home/map-1',binding,layout,points}
}

// Import atomically. A readback is evidence only. It never fills in an
// installer's actual value, changes their verdict or applies the scene.
export async function importReceipt(sheet,receipt){
  const {binding,points}=await commissionTemplate(sheet)
  if(!exact(receipt,['format','binding','readAt','readings'])||receipt.format!=='future-home/receipt-1'||
    receipt.binding!==binding||!Array.isArray(receipt.readings)||!receipt.readings.length||
    receipt.readings.length>points.length)issue('回执与当前项目、场景或点位不匹配，请重新导出映射。')
  const {readAt}=receipt,now=Date.now()
  if(!Number.isSafeInteger(readAt)||readAt>now||now-readAt>timeLimit)issue('回执时间无效，请在读取后 5 分钟内导入。')
  if(sheet.rows.some(r=>r.protocol?.readAt>=readAt))issue('回执已导入或早于现有记录。')
  const readings=new Map()
  for(const item of receipt.readings){
    if(!exact(item,['point','kind','value','reportedAt']))issue('回执格式无效。')
    const {point,kind,value,reportedAt}=item
    const protocol={value,reportedAt,readAt}
    if(!points.some(p=>p.point===point&&p.kind===kind)||readings.has(point)||
      !validProtocol(kind,protocol)||now-reportedAt>timeLimit)issue('点位重复、类型不符或读数无效、过期。')
    const previous=sheet.rows.find(row=>row.point===point)?.protocol
    if(previous&&(reportedAt<previous.reportedAt||reportedAt===previous.reportedAt&&value!==previous.value))
      issue(point+' 的上报时间倒退或同一时间读数冲突，请重新核对。')
    readings.set(point,protocol)
  }
  const rows=sheet.rows.map(row=>({...row,protocol:readings.get(row.point)??row.protocol}))
  return {...sheet,rows}
}

function download(name,type,text){
  const link=document.createElement('a')
  const url=URL.createObjectURL(new Blob([text],{type}))
  link.href=url
  link.download=name
  try{link.click()}finally{setTimeout(()=>URL.revokeObjectURL(url),30000)}
}

function rowView(r){
  const {kind,point,actual,protocol}=r
  const mode=catalog[kind].mode
  const unit=mode==='temperature'?' °C':mode==='percent'?' %':''
  const actualField=mode==='switch'?
    '<select data-actual>'+options([['','未测'],['0',status(kind,0)],['1',status(kind,1)]],actual)+'</select>':
    '<input data-actual inputmode="numeric" placeholder="'+(mode==='temperature'?'0 或 16–30':'0–100')+'" value="'+esc(actual)+'">'
  const read=protocol?'<div class="cm-read" data-match="'+(protocol.value===r.target)+'">协议回读 · '+
    status(kind,protocol.value)+' · '+compare(r)+'<small>上报 '+stamp(protocol.reportedAt)+'　读取 '+stamp(protocol.readAt)+'</small></div>':''
  return '<article data-commission-row="'+point+'"><div class="cm-device"><strong>'+point+'</strong><div><b>'+
    esc(r.name)+'</b><small>'+esc(r.floor)+' · '+esc(r.room)+' · '+esc(r.model)+'</small></div></div>'+
    '<div class="cm-goal">模拟目标<b>'+status(kind,r.target)+'</b></div>'+
    '<label>现场实测'+unit+actualField+'</label><label>人工结论<select data-result>'+
    options(Object.entries(results),r.result)+'</select></label>'+
    '<label class="cm-note">备注<input data-note maxlength="160" placeholder="异常必填" value="'+esc(r.note)+'"></label>'+
    '<div class="cm-record">'+(r.testedAt?'人工记录 · '+stamp(r.testedAt):r.stale?'配置已变更，请重新核验':'')+'</div>'+read+
    '<div class="cm-error" role="alert"></div></article>'
}

export function mountCommission(root,{project,save}){
  const choices=scenes(project)
  const selected=choices.find(s=>s.id===project.commission?.scene)??choices.find(s=>s.id===project.scene)??choices[0]
  let sheet=sheetFor(project,selected)
  let disposed=false,busy=false,dirty=false
  const events=new AbortController()
  const find=selector=>root.querySelector(selector)
  root.innerHTML=`<section data-commission>
    <div class="cm-head">
      <label>验收场景<select data-commission-scene>${options(choices.map(s=>[s.id,s.name]),selected.id)}</select></label>
      <div><b data-commission-progress></b><progress aria-label="已核验进度"></progress></div>
      <button type="button" data-commission-csv>导出验收 CSV</button>
    </div>
    <p>请先在现场触发场景，按安装图点号逐台核对。实测值与目标一致后可选通过。异常时写明现象，未测设备可保留待验。</p>
    <details data-commission-protocol>
      <summary>Home Assistant · 只读回执</summary>
      <p>下载映射模板，核对点号后仅填写 entity。在授权电脑上按 COMMISSIONING.md 运行 read-states.mjs，5 分钟内导入回执。不会控制设备，也不会代填人工结论。</p>
      <div class="cm-tools">
        <button type="button" data-commission-template>下载映射模板</button>
        <button type="button" data-load>导入回执</button>
        <input data-commission-import type="file" hidden accept="application/json,.json" aria-label="选择回执">
        <span data-read-summary></span>
      </div>
    </details>
    <div class="cm-bar">
      <div class="cm-tools">
        <input type="search" data-search aria-label="查找点号、房间或设备" placeholder="点号、房间或设备">
        <select data-filter aria-label="筛选核验结果">
          <option value="all">所有点位</option><option value="pending">待验</option><option value="fail">异常</option>
          <option value="pass">通过</option><option value="diff">协议差异</option>
        </select>
        <button type="button" data-discard>撤销修改</button>
        <button type="button" data-commission-save>保存验收</button>
      </div>
      <div data-commission-message role="status"></div>
    </div>
    <div class="cm-list"></div><p class="cm-empty"></p>
  </section>`
  const scene=find('[data-commission-scene]'),file=find('[data-commission-import]')
  const search=find('[data-search]'),filter=find('[data-filter]'),list=find('.cm-list')
  const message=find('[data-commission-message]'),progress=find('progress')
  let nodes=[]
  function show(text,error=false){
    message.textContent=text
    message.dataset.error=String(error)
  }
  function controls(){
    root.dataset.dirty=String(dirty)
    root.dataset.busy=String(busy)
    root.setAttribute('aria-busy',String(busy))
    root.inert=busy
    scene.disabled=dirty||busy
    find('[data-discard]').disabled=!dirty||busy
    find('[data-commission-save]').disabled=!dirty||busy
    find('[data-commission-csv]').disabled=dirty||busy||!sheet.rows.length
  }
  function progressText(){
    const count=result=>sheet.rows.filter(r=>r.result===result&&!checkRow(r)).length
    const pass=count('pass'),fail=count('fail'),n=sheet.rows.length
    progress.max=n||1
    progress.value=pass+fail
    find('[data-commission-progress]').textContent='已核验 '+(pass+fail)+' / '+n+'　通过 '+pass+' · 异常 '+fail+' · 待验 '+(n-pass-fail)
  }
  function applyFilter(){
    const query=search.value.toLowerCase().trim(),key=filter.value
    let count=0
    nodes.forEach((node,i)=>{
      const r=sheet.rows[i]
      const match=key==='all'||key===r.result||key==='diff'&&r.protocol&&r.protocol.value!==r.target
      node.hidden=!match||![r.point,r.floor,r.room,r.name,r.brand,r.model].join(' ').toLowerCase().includes(query)
      if(!node.hidden)count++
    })
    find('.cm-empty').textContent=count?'':sheet.rows.length?'没有匹配的点位，请调整筛选条件。':'场景暂无点位，请先添加设备和动作。'
  }
  function mark(node,row){
    const error=checkRow(row)
    node.dataset.resultState=error?'invalid':row.result
    node.querySelector('.cm-error').textContent=error
    node.querySelector('[data-actual]').setAttribute('aria-invalid',String(!!error&&!error.includes('现象')))
    node.querySelector('[data-note]').setAttribute('aria-invalid',String(error.includes('现象')))
  }
  function render(){
    const supported=sheet.rows.filter(r=>domains[r.kind]).length
    const read=sheet.rows.filter(r=>r.protocol).length
    find('[data-read-summary]').textContent=supported?'已回读 '+read+' / '+supported+' 台可映射设备':'此场景仅支持人工核验'
    file.disabled=find('[data-load]').disabled=find('[data-commission-template]').disabled=!supported
    list.innerHTML=sheet.rows.map(rowView).join('')
    nodes=Array.from(list.children)
    nodes.forEach((node,i)=>mark(node,sheet.rows[i]))
    progressText()
    applyFilter()
    controls()
  }
  function reset(){
    try{sheet=commissionSheet(project,scene.value)}catch(error){
      scene.value=sheet.scene
      show(error.message,true)
      return
    }
    dirty=false
    filter.value='all'
    search.value=''
    show('')
    render()
  }
  async function run(label,action){
    if(disposed||busy)return
    busy=true
    controls()
    show(label)
    try{await action()}catch(error){
      if(!disposed)show(error.message||'操作失败，请重试。',true)
    }finally{
      busy=false
      if(!disposed)controls()
    }
  }
  function listen(element,type,callback){
    element.addEventListener(type,callback,{signal:events.signal})
  }
  listen(scene,'change',reset)
  listen(search,'input',applyFilter)
  listen(filter,'change',applyFilter)
  listen(list,'input',event=>{
    const node=event.target.closest('[data-commission-row]')
    if(!node||busy)return
    const row=sheet.rows[nodes.indexOf(node)]
    row.actual=node.querySelector('[data-actual]').value.trim()
    row.result=node.querySelector('[data-result]').value
    row.note=node.querySelector('[data-note]').value
    node.querySelector('.cm-record').textContent='尚未保存'
    mark(node,row)
    dirty=true
    controls()
    progressText()
    show('有未保存的记录，请先保存或撤销，再切换场景或导出。')
  })
  listen(find('[data-discard]'),'click',()=>{
    if(window.confirm('撤销本场景尚未保存的验收修改和回读结果？'))reset()
  })
  listen(find('[data-commission-save]'),'click',()=>{
    const invalid=sheet.rows.findIndex(r=>checkRow(r))
    if(invalid>=0){
      filter.value='all'
      search.value=''
      applyFilter()
      const row=sheet.rows[invalid]
      show(row.point+' · '+checkRow(row),true)
      nodes[invalid].querySelector('[aria-invalid=true]')?.focus()
      return
    }
    run('正在保存…',async()=>{
      await save(withCommission(project,sheet))
      if(disposed)return
      sheet=commissionSheet(project,scene.value)
      dirty=false
      render()
      show('本场景的验收记录已保存到本机。')
    })
  })
  listen(find('[data-commission-csv]'),'click',()=>run('正在导出…',()=>{
    download('安装验收.csv','text/csv;charset=utf-8',commissionCsv(sheet))
    show('已生成本场景所有点位的 CSV，含位置和备注，请妥善保管。')
  }))
  listen(find('[data-commission-template]'),'click',()=>run('正在生成模板…',async()=>{
    const template=await commissionTemplate(sheet)
    if(disposed)return
    download('mapping.json','application/json',JSON.stringify(template,null,2))
    show('已生成映射模板。仅填写已核对的实体，未映射的点位留空。')
  }))
  listen(find('[data-load]'),'click',()=>file.click())
  listen(file,'change',()=>{
    const [source]=file.files
    file.value=''
    if(!source)return
    run('正在核对回执…',async()=>{
      if(!source.size||source.size>128*1024)issue('请选择非空且不超过 128 KiB 的 JSON 回执。')
      let receipt
      try{receipt=JSON.parse(await source.text())}catch{issue('无法读取 JSON 回执，请核对文件。')}
      const next=await importReceipt(sheet,receipt)
      if(disposed)return
      sheet=next
      dirty=true
      render()
      show('已载入 '+receipt.readings.length+' 台协议读数，请人工复核后保存。未映射点位保留原记录。')
    })
  })
  render()
  return ()=>{disposed=true;events.abort()}
}
