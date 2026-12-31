import {clamp,scenes} from './model.js'

export const chapters=[
  ['city','江畔抵达',6],['plan','空间分区',5],['walk','跟随入户',10],
  ['reveal','材质显影',6],['detail','单品拆解',7],['light','一日光影',9],
  ['quiet','静夜时分',6],['night','灯火归途',6]
]
export const zones=[
  {name:'会客',color:'#88b9ad',types:['living','dining','balcony']},
  {name:'休息',color:'#c1b5dc',types:['bedroom','kids','study']},
  {name:'家务',color:'#e5bc8f',types:['kitchen','bath']},
  {name:'通行',color:'#a8c9e6',types:['entry']}
]
export const region=r=>zones.find(z=>z.types.includes(r.type))||zones[3]

// Coordinates relative to the centre of the room. Stay opposite the kitchen
// refrigerator even when a small floor plan scales the cabinet run down.
export function indoorView(r){
  const along=r.type==='entry'&&r.w>r.d||r.type==='living'&&r.d>r.w*1.15
  const a=along?r.d:r.w,b=along?r.w:r.d
  const lateral=(r.type==='bedroom'||r.type==='kitchen'?-.234:r.type==='entry'?0:.246)*a
  const x=clamp(along?b*.384:lateral,.34-r.w/2,r.w/2-.34)
  const z=clamp(along?-lateral:b*.384,.34-r.d/2,r.d/2-.34)
  const tilt=r.type==='kitchen'?.25:r.type==='dining'?.028:.135
  return {x,z,h:clamp(Math.min(a,b)*.37,1.27,1.59),head:Math.PI+Math.atan2(x,z)-.15,tilt,along}
}

export function itinerary(rooms,selected){
  if(!rooms.length)throw Error('这层尚无空间，请先校准户型')
  const first=(...kinds)=>kinds.map(k=>rooms.find(r=>r.type===k)).find(Boolean)
  const living=first('living','dining','study')||rooms[0]
  const start=first('entry')||living
  const meal=first('dining','kitchen')||living
  const quiet=rooms.find(r=>r.type==='bedroom'&&r.name.includes('主卧'))||first('bedroom','kids','study')||living
  const focus=rooms.find(r=>r.id===selected)||living
  const stops=[...new Set([living,meal,focus])].filter(r=>r!==start)
  if(!stops.length&&rooms.length>1)stops.push(rooms.find(r=>r!==start))
  return {start,stops,focus,meal,quiet}
}

// Distances, and not the number of corner samples, set the walk speed.
export function track(points){
  const lengths=[0]
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i]
    lengths.push(lengths[i-1]+Math.hypot(a.x-b.x,a.z-b.z))
  }
  const length=lengths.at(-1)
  function at(distance){
    if(!length)return null
    distance=clamp(distance,0,length)
    let i=1
    while(i<lengths.length-1&&lengths[i]<distance)i++
    const a=points[i-1],b=points[i]
    const t=(distance-lengths[i-1])/(lengths[i]-lengths[i-1]||1)
    return {x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t}
  }
  return {length,at}
}

export const times=['日间','落日','家宴','深夜']
export function lighting(p){
  const preset=scenes(p).find(s=>s.id==='dinner')
  const dinner=new Map(preset.actions.map(a=>[a.id,a.value]))
  const lamps=['light','pendant','spot','strip','night']
  const curves=new Map()
  for(const d of p.devices){
    const v=dinner.get(d.id)||0
    const levels=d.kind==='curtain'?[100,94,78,12]:lamps.includes(d.kind)?
      [0,Math.min(v,30),v,d.kind==='night'?23:d.kind==='strip'?12:0]:[d.value,d.value,d.value,d.value]
    curves.set(d,levels)
  }
  return fraction=>{
    const t=clamp(fraction,0,1)*3,i=Math.min(Math.floor(t),2)
    const mix=series=>series[i]+(series[i+1]-series[i])*(t-i)
    return {daylight:mix([1,.57,.103,.033]),value:d=>mix(curves.get(d))}
  }
}

export function ease(t){
  t=clamp(t,0,1)
  return t*t*(3-2*t)
}
export function shot(id,t){
  const near=ease(t)
  const plan={progress:t,spread:0,white:0,light:0,near}
  if(id==='night')plan.near=1-near
  if(id==='plan'||id==='walk')plan.white=1
  if(id==='reveal')plan.white=1-ease((t-.16)/.68)
  if(id==='detail'){
    plan.spread=ease(t/.36)*(1-ease((t-.73)/.27))
    plan.white=Number(t<.36)
  }
  if(id==='light')plan.light=near
  if(id==='quiet')plan.light=.67+near*.33
  return plan
}
