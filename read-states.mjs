// Standalone, one-shot Home Assistant reader. No credentials or hosts in project files.
import {open,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'

const domains={light:'light',spot:'light',pendant:'light',strip:'light',night:'light',
  curtain:'cover',lock:'lock',tv:'switch',air:'switch'}
const ageLimit=300000
const byteLimit=128*1024
class Stop extends Error {}
function check(ok,message){
  if(!ok)throw new Stop(message)
}
function exact(object,keys){
  return object&&typeof object==='object'&&!Array.isArray(object)&&
    Object.keys(object).length===keys.length&&keys.every(k=>Object.hasOwn(object,k))
}

// Bind the list of editable slots to the studio's project and scene fingerprint.
// Validate the entire map before sending the first request. Blanks opt out.
function mappings(data){
  check(exact(data,['format','binding','layout','points'])&&data.format==='future-home/map-1'&&
    typeof data.binding==='string'&&/^[a-f0-9]{64}$/.test(data.binding)&&
    Array.isArray(data.points)&&data.points.length&&data.points.length<=200,'映射模板无效，请从施工验收重新导出。')
  const points=new Set(),entities=new Set(),selected=[]
  const slots=data.points.map(item=>{
    check(exact(item,['point','kind','domain','entity'])&&typeof item.point==='string'&&
      /^P(?:0[1-9]|[1-9]\d{1,3})$/.test(item.point)&&!points.has(item.point)&&
      typeof item.kind==='string'&&Object.hasOwn(domains,item.kind)&&domains[item.kind]===item.domain,
      '点号、设备类型或实体域无效，请使用原模板。')
    const {point,kind,domain,entity}=item
    points.add(point)
    if(entity!==''){
      check(typeof entity==='string'&&entity.length<=255&&/^[a-z]+\.[a-z0-9]+(?:_[a-z0-9]+)*$/.test(entity)&&
        entity.startsWith(domain+'.')&&!entities.has(entity),point+' 的实体标识无效、重复或不属于 '+domain+'。')
      entities.add(entity)
      selected.push(item)
    }
    return [point,kind,domain]
  })
  const digest=createHash('sha256').update(JSON.stringify([data.binding,slots])).digest('hex')
  check(data.layout===digest,'映射模板与导出配置不符，请只填写 entity。')
  check(selected.length,'请至少填入一个已核对的实体标识。')
  return selected
}

function reading({point,kind,domain,entity},data){
  check(data?.entity_id===entity,point+' 返回的实体不匹配。')
  const {state,attributes}=data
  const timestamp=data.last_reported??data.last_updated
  const reportedAt=Date.parse(timestamp)
  check(typeof timestamp==='string'&&/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(timestamp)&&
    reportedAt<=Date.now()&&reportedAt>=Date.now()-ageLimit,point+' 缺少近 5 分钟的有效上报，请检查时间或改用人工记录。')
  let value
  if(domain==='light'){
    if(state==='off')value=0
    const brightness=attributes?.brightness
    if(state==='on'&&Number.isInteger(brightness)&&brightness>=1&&brightness<=255)
      value=Math.max(1,Math.round(100*brightness/255))
  }else if(domain==='cover'){
    const n=attributes?.current_position
    if(Number.isInteger(n)&&(state==='closed'&&n===0||state==='open'&&n>0&&n<=100))value=n
  }else if(domain==='lock'&&['locked','unlocked'].includes(state))value=Number(state==='locked')
  else if(domain==='switch'&&['on','off'].includes(state))value=Number(state==='on')
  check(value!==undefined,point+' 状态不稳定、离线或读数不可换算，请核对设备。')
  return {point,kind,value,reportedAt}
}

async function readPoint(origin,token,item,remaining){
  const signal=AbortSignal.timeout(Math.min(5000,remaining))
  try{
    const response=await fetch(origin+'/api/states/'+item.entity,{
      method:'GET',redirect:'error',cache:'no-store',signal,
      headers:{Authorization:'Bearer '+token,Accept:'application/json'}
    })
    check(response.status===200&&!response.redirected,item.point+' 读取失败，HTTP '+response.status+'。请核对权限、实体和服务地址。')
    check(/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')||'')&&response.body,
      item.point+' 未返回 JSON 状态。')
    let size=0
    const chunks=[]
    for await(const chunk of response.body){
      size+=chunk.length
      check(size<=byteLimit,item.point+' 返回过大，请核对设备。')
      chunks.push(chunk)
    }
    const body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)))
    return reading(item,body)
  }catch(error){
    if(error instanceof Stop)throw error
    throw new Stop(item.point+(signal.aborted?' 读取超时。':' 无法读取有效状态，请检查 HTTPS 证书、重定向、网络与响应格式。'))
  }
}

async function load(file){
  const source=await open(file,'r')
  try{
    const info=await source.stat()
    check(info.isFile()&&info.size<=byteLimit,'请指定不超过 128 KiB 的映射文件。')
    return JSON.parse(await source.readFile('utf8'))
  }finally{
    await source.close()
  }
}

async function main(){
  const [input,output]=process.argv.slice(2)
  check(process.argv.length===4&&input&&output,'用法 node read-states.mjs mapping.json receipt.json')
  const {HA_URL,HA_TOKEN}=process.env
  delete process.env.HA_TOKEN
  check(HA_URL&&/^https:\/\/(?:[a-zA-Z0-9.-]+|\[[0-9a-fA-F:]+\])(?::\d{1,5})?\/?$/.test(HA_URL)&&
    process.env.NODE_TLS_REJECT_UNAUTHORIZED!=='0','请设置可信的 HTTPS 根地址 HA_URL，并启用 TLS 证书校验。')
  const {origin}=new URL(HA_URL)
  check(HA_TOKEN&&/^[A-Za-z0-9._~+/-]+=*$/.test(HA_TOKEN),'请通过当前子进程环境提供有效的 HA_TOKEN。')
  const data=await load(input)
  const selected=mappings(data)
  const readings=[]
  const deadline=Date.now()+60000
  for(const item of selected){
    const remaining=deadline-Date.now()
    check(remaining>0,'本批读取超时，请减少映射数量后重试。')
    readings.push(await readPoint(origin,HA_TOKEN,item,remaining))
  }
  const readAt=Date.now()
  check(readAt<=deadline&&readings.every(r=>readAt>=r.reportedAt&&readAt-r.reportedAt<=ageLimit),
    '本批读取超时或部分上报过期，请重新读取。')
  const receipt={format:'future-home/receipt-1',binding:data.binding,readAt,readings}
  await writeFile(output,JSON.stringify(receipt,null,2)+'\n',{flag:'wx',mode:0o600})
  console.log('已生成 '+readings.length+' 个点位的只读回执，请立即在原场景导入并人工核对。')
}

try{
  await main()
}catch(error){
  console.error(error instanceof Stop?error.message:error.code==='EEXIST'?'输出文件已存在，请换用新文件名。':
    '读取失败，请检查映射 JSON、环境设置和文件读写权限。')
  process.exitCode=1
}
