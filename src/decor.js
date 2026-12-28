// The editable archive palette stays separate from the finishes used for rendering.
export const themes=Object.freeze({
  atelier:Object.freeze({
    name:'云石暖白',scheme:'atelier',wood:'#b78e69',accent:'#758367',fabric:'#f1e9dc',rug:'#d7c8b4',
    stone:'#e5e0d5',metal:'#bc9866',wall:'#f5f0e7',drape:'#d9ccbb'
  }),
  noir:Object.freeze({
    name:'意式胡桃',scheme:'noir',wood:'#704731',accent:'#ae6041',fabric:'#e4d7c6',rug:'#b5a392',
    stone:'#77736f',metal:'#aa794e',wall:'#e9dfd3',drape:'#8a796e'
  }),
  ink:Object.freeze({
    name:'东方雅居',scheme:'ink',wood:'#77604b',accent:'#355d5a',fabric:'#e8e1cf',rug:'#bebdaf',
    stone:'#a4aba5',metal:'#93815c',wall:'#edece1',drape:'#b5beb1'
  })
})

const isTheme=key=>typeof key==='string'&&Object.hasOwn(themes,key)
const isChoice=key=>key==='source'||isTheme(key)
const isColor=value=>typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value)
const archiveKeys=['wood','accent','fabric','rug']

// Explicit style names outrank incidental material words. A later correction wins.
const names=/(东方雅居|东方|中式|水墨|禅意|宋式|宋韵|侘寂|墨色)|(意式胡桃|意式|意大利|米兰)|(云石暖白|法式|奶油|北欧|轻法)/g
const materials=/(黛青|青瓷|青竹)|(胡桃|深色|烟灰|黑灰|深灰|深木|黑金)|(浅木|原木|暖白(?!光)|象牙白|浅色|白橡|米白)/g
function infer(p){
  const text=[p.style,p.profile,p.needs,p.preferences].filter(Boolean).join('。')
  const scores=new Map()
  for(const clause of text.split(/[。！？，,；;\n]|但是|改为|改用|换成|改成/)){
    const named=clause.search(names)!==-1
    for(const match of clause.matchAll(named?names:materials)){
      const key=match[1]?'ink':match[2]?'noir':'atelier'
      const before=clause.slice(0,match.index)
      const after=clause.slice(match.index+match[0].length)
      const negative=/(?:不|拒绝|避免|排除|取消|去掉|无需|避开).{0,8}$/.test(before)||
        /^(?:风格|风|色|木)?\s*(?:不要|不选|不考虑|不喜欢)/.test(after)
      const score=negative?-1:named?2:Math.max(1,scores.get(key)||0)
      scores.delete(key)
      scores.set(key,score)
    }
  }
  let result=Object.keys(themes).find(key=>scores.get(key)!==-1)||'atelier'
  for(const [key,score] of scores)if(score>0&&score>=(scores.get(result)||0))result=key
  return result
}

// A stored theme lets an offline copy reproduce the recommendation without the brief.
function automatic(p){
  return isTheme(p.decor?.auto)?p.decor.auto:infer(p)
}
function override(p,r){
  const rooms=p.decor?.rooms
  if(!r||!rooms||!Object.hasOwn(rooms,r.id))return
  const key=rooms[r.id]
  if(isChoice(key))return key
}
export function decorFor(p,stable,refresh=false){
  const scheme=isChoice(p.decor?.scheme)?p.decor.scheme:'auto'
  const rooms={}
  for(const r of p.rooms||[]){
    if(stable&&!stable.has(r.id))continue
    const key=override(p,r)
    if(key&&typeof r.id==='string'&&!(r.id in Object.prototype))rooms[r.id]=key
  }
  const auto=refresh?infer(p):automatic(p)
  return {scheme,auto,rooms}
}
export function choiceFor(p,r){
  const explicit=override(p,r)||p.decor?.scheme
  if(isChoice(explicit))return explicit
  if(/^(?:参考图|自选配色|浅海微风)/.test(p.style)||(!p.style&&p.palette))return 'source'
  return automatic(p)
}
export function finishFor(p,r){
  const choice=choiceFor(p,r)
  const {name,...palette}=themes[choice==='source'?automatic(p):choice]
  if(choice==='source'){
    for(const k of archiveKeys)if(isColor(p.palette?.[k]))palette[k]=p.palette[k]
  }
  return palette
}
export function decorName(p,r){
  const choice=choiceFor(p,r)
  return choice==='source'?'档案配色':themes[choice].name
}
