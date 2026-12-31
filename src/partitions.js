import {extent,exterior} from './model.js'

// Find common spans so the two rooms have aligned wall openings.
export function partitions(r,rooms,side){
  const a=extent([r]), ns='NS'.includes(side)
  const len=ns?r.w:r.d, mid=ns?r.x:r.z, links=[]
  for(const other of rooms){
    if(other===r)continue
    const b=extent([other])
    if(Math.abs(({N:a.z1-b.z2,S:a.z2-b.z1,W:a.x1-b.x2,E:a.x2-b.x1})[side])>.055)continue
    const l=(ns?Math.max(a.x1,b.x1):Math.max(a.z1,b.z1))-mid
    const h=(ns?Math.min(a.x2,b.x2):Math.min(a.z2,b.z2))-mid
    if(h-l>.05)links.push({l,h,other})
  }
  const far=exterior(r,rooms)
  const spans=[]
  let end=-len/2
  for(const link of links.sort((a,b)=>a.l-b.l)){
    if(end<link.l-.01)spans.push({l:end,h:link.l})
    spans.push(link)
    end=link.h
  }
  if(end<len/2-.01)spans.push({l:end,h:len/2})
  return spans.map(s=>{
    const pair=[r.type,s.other?.type],publics=['entry','living','dining']
    const both=pair.every(k=>publics.includes(k))
    const bed=pair.includes('bedroom')&&(r.type==='bedroom'?r:s.other)
    const hasHall=bed&&rooms.some(o=>o.type==='entry'&&
      Math.abs(o.x-bed.x)<(o.w+bed.w)/2+.01&&Math.abs(o.z-bed.z)<(o.d+bed.d)/2+.01)
    const door=s.other&&!(pair.includes('living')&&hasHall)&&s.h-s.l>.92&&
      (pair.some(k=>publics.includes(k))||!rooms.some(o=>publics.includes(o.type)))
    const window=!s.other&&far.includes(side)&&r.type!=='entry'&&s.h-s.l>1.18
    const width=s.h-s.l,center=(s.l+s.h)/2
    const gap=window?Math.min(4,width*.73):both?width:Math.min(.97,width-.18)
    const c=door&&!both&&width>2.85?center+.25*width:center
    return {...s,door,window,both,c,gap}
  })
}
