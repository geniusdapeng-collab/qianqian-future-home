import {catalog,clamp,deviceStatus} from './model.js'
import {icon,esc} from './icons.js'

// Geometry comes from the active Three.js camera, including the exploded
// vertical offsets of the floors. The route is a sequence, not a wiring plan.
export function routeLayer(host,project,steps,jump){
  const rooms=new Map(project.rooms.map(r=>[r.id,r]))
  const devices=new Map(project.devices.map(d=>[d.id,d]))
  const level=id=>project.floors.find(f=>f.id===rooms.get(id).floor)
  const multi=project.floors.length>1
  const bar=host.querySelector('.walk-bar')
  const layer=host.querySelector('.walk-layer')
  const path=layer.querySelector('path')
  const labels=layer.querySelector('.walk-nodes')
  const links=steps.map((s,i)=>s.actions.length?
    '<button data-beat="'+i+'"><span>'+esc(s.label)+'</span></button>':'').join('')
  bar.innerHTML=links
  bar.onclick=e=>{
    const target=e.target.closest('button')
    if(target)jump(+target.dataset.beat)
  }
  let previous,active,route,index,signature=''
  function current(i){
    index=i
    const s=steps[i]
    active=s.roomIds
    previous=steps.slice(0,i).reverse().find(x=>x.actions.length&&!active.includes(x.roomIds[0]))?.roomIds[0]
    route=previous&&s.actions.length?[previous,...active]:active
    if(route.length>6){
      const chosen=new Set()
      route=route.filter(id=>{
        const f=level(id)
        if(chosen.has(f))return false
        chosen.add(f);return true
      })
      if(route.length===1)route=active.slice(0,5)
    }
    const buttons=[...bar.children]
    for(const b of buttons){
      const k=+b.dataset.beat
      b.classList.toggle('passed',k<i)
      if(k===i)b.setAttribute('aria-current','step')
      else b.removeAttribute('aria-current')
    }
    const focus=buttons.find(b=>+b.dataset.beat>=i)||buttons.at(-1)
    if(focus)bar.scrollLeft=focus.offsetLeft-(bar.clientWidth-focus.offsetWidth)/2
    signature=''
    return {route,pins:new Set(s.actions.map(a=>a.id))}
  }
  function projectLinks(anchors,points){
    const map=new Map(anchors.map(a=>[a.id,a.xy]))
    const visible=route.filter(id=>map.has(id))
    const w=layer.clientWidth,h=layer.clientHeight
    if(!w||!h)return
    const compact=w<565||h<350
    const pins=points.filter(a=>a.xy[0]>0&&a.xy[0]<w&&a.xy[1]>0&&a.xy[1]<h)
    const key=JSON.stringify([visible.map(id=>map.get(id)),pins,w,h])
    if(signature===key)return
    signature=key
    const taken=[]
    const coords=[]
    function locate([x,y],width,height,room){
      x=clamp(x,width/2+3,w-width/2-3)
      y=clamp(y,height/2+3,h-height/2-3)
      for(const off of [0,-1,1,-2,2,-3,3]){
        const cy=y+off*(height+5)
        if(cy<height/2||cy>h-height/2)continue
        if(taken.some(p=>Math.abs(x-p.x)<(p.width+width)/2+5&&Math.abs(cy-p.y)<(p.height+height)/2+3))continue
        taken.push({x,y:cy,width,height})
        if(room)coords.push([x,cy])
        return 'left:'+x+'px;top:'+cy+'px;max-width:'+width+'px'
      }
    }
    const nodes=[]
    for(const id of visible){
      const r=rooms.get(id)
      const name=(multi?level(id).name+' · ':'')+r.name
      const width=Math.min(compact?113:170,name.length*(compact?11:13)+40)
      const pos=locate(map.get(id),width,compact?25:32,true)
      if(!pos)continue
      nodes.push('<div class="walk-place '+(active.includes(id)?'live':'')+'" style="'+pos+'"><i></i><span>'+esc(name)+'</span></div>')
    }
    const order=['tv','light','curtain','ac','night','lock','camera','pendant','speaker','air','strip','sensor','panel','hub','smoke','leak','spot']
    const shown=new Set()
    for(const {id,xy} of pins.sort((a,b)=>order.indexOf(devices.get(a.id).kind)-order.indexOf(devices.get(b.id).kind))){
      if(shown.size>=(compact?3:5))break
      const d=devices.get(id)
      const target=steps[index].actions.find(a=>a.id===id)
      if(!d||!target)continue
      const item=catalog[d.kind]
      const key=active.length===1?d.kind:d.roomId
      if(shown.has(key))continue
      const mini=compact
      const pos=locate(xy,mini?26:112,mini?25:30,false)
      if(!pos)continue
      shown.add(key)
      const text=deviceStatus({...d,value:target.value})
      nodes.push('<div class="walk-device" data-pin="'+esc(id)+'" style="'+pos+'">'+icon(item.icon,mini?14:16)+(mini?'':'<span>'+esc(text)+'</span>')+'</div>')
    }
    let d=''
    for(const [i,[x,y]] of coords.entries()){
      if(i===0)d='M '+x+' '+y
      else{
        const [px,py]=coords[i-1]
        const lift=Math.min(compact?28:69,Math.hypot(px-x,py-y)*.33)
        d+=' Q '+((x+px)/2+Math.sign(y-py)*lift*.55)+' '+Math.max(2,(y+py)/2-lift)+' '+x+' '+y
      }
    }
    path.setAttribute('d',d)
    labels.innerHTML=nodes.join('')
  }
  return {current,projectLinks,destroy(){
    bar.onclick=null;bar.replaceChildren();labels.replaceChildren();path.removeAttribute('d')
  }}
}
