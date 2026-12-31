import {icon,esc} from './icons.js'
import {clamp} from './model.js'
import {decorName} from './decor.js'
import {chapters,shot,times,region,zones} from './journey.js'
import {screeningRoom} from './screen.js'
import {recordShow,recordingType} from './recording.js'
import './presentation.css'

const num=n=>String(n).padStart(2,'0')
const pauseIcon='<svg width="18" height="18" fill="currentColor" viewBox="0 0 20 20" aria-hidden="true"><rect x="4" y="3" width="4" height="14" rx="1"/><rect x="12" y="3" width="4" height="14" rx="1"/></svg>'
const actions=(id,label,svg)=>'<button data-film="'+id+'" title="'+label+'" aria-label="'+label+'">'+icon(svg,17)+'</button>'
const options=items=>items.map(r=>'<option value="'+esc(r.id)+'">'+esc(r.name)+'</option>').join('')
const range=(name,title)=>'<input type="range" min="0" max="1000" value="0" data-knob="'+name+'" aria-label="'+title+'">'
const ticks=(key,words)=>words.map((w,i)=>'<button data-set="'+key+'" data-v="'+i/(words.length-1)+'">'+w+'</button>').join('')
const legend=items=>items.map(({color,label})=>'<span><i style="background:'+color+'"></i>'+esc(label)+'</span>').join('')
const pressed=(b,value)=>b.setAttribute('aria-pressed',String(value))
function markup(p,guest){
  return '<header class="film-head"><span>'+icon('Clapperboard',21)+'方案放映</span>'+
    '<strong>'+esc(guest?'我的未来家':p.title)+'</strong>'+
    '<select aria-label="放映楼层">'+options(p.floors)+'</select>'+
    (guest?'':'<button data-film="photos">'+icon('Copy',16)+'对比照片</button>'+
    '<button data-film="record" title="从头录制本层的 1080p 静音画面">'+icon('Download',16)+'录制全片</button>')+
    '<button data-film="close" aria-label="退出放映">'+icon('X',18)+'<span>退出</span></button></header>'+
    '<div class="film-view"><div class="film-image"></div>'+
    '<div class="film-cut" hidden><i>'+icon('ChevronsUpDown',21)+'</i>'+range('split','白模显示比例')+'</div>'+
    '<span class="film-badge"></span><div class="film-tools">'+actions('out','缩小','Minus')+
    actions('in','放大','Plus')+actions('reset','恢复机位','RotateCcw')+'</div>'+
    '<div class="film-wait" role="status">正在准备三维画面…</div></div>'+
    '<aside class="film-side"><div class="film-index"></div><h2></h2>'+
    '<div class="film-caption" aria-live="polite"></div>'+
    '<div class="film-controls"></div><div class="film-note"></div></aside>'+
    '<footer class="film-footer"><div class="film-transport">'+actions('restart','从头放映','RotateCcw')+
    actions('prev','上一章','ArrowLeft')+actions('play','播放','Play')+actions('next','下一章','ArrowUpRight')+
    range('time','本章进度')+'<output></output></div><div class="film-chapters" aria-label="放映章节">'+
    chapters.map(([id,name],i)=>'<button data-chapter="'+id+'"><span>'+num(i+1)+'</span>'+name+'</button>').join('')+
    '</div></footer><div role="alert" class="film-alert" hidden></div>'
}

export function present(world,p,{level,selected,guest,photos,exit,toast}){
  const dialog=document.createElement('dialog')
  dialog.className='film'
  dialog.setAttribute('aria-label','方案放映')
  dialog.innerHTML=markup(p,guest)
  const find=s=>dialog.querySelector(s)
  const all=s=>[...dialog.querySelectorAll(s)]
  const button=id=>find('[data-film="'+id+'"]')
  const knob=id=>find('[data-knob="'+id+'"]')
  const chaptersUI=all('[data-chapter]')
  const controls=find('.film-controls'),floor=find('select'),time=knob('time')
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
  const controller=new AbortController()
  const listen=(element,type,fn,opts={})=>element.addEventListener(type,fn,{signal:controller.signal,...opts})
  const view={yaw:0,pitch:0,zoom:1}
  let canvas,holder,screen,repaint,restore,plan,room,closePhotos,recorder,starting=false,outputSize,resize
  let index=0,progress=0,previous,playing=!reduced,finished=false,closed=false,firstPerson=false
  let state={},timer,recording=false,canRecord=false,ready=false
  const id=()=>chapters[index][0]
  const duration=()=>id()==='walk'?clamp(Math.ceil(plan.length/1.05),6,36):chapters[index][2]
  const findRoom=id=>plan.rooms.find(r=>r.id===id)
  const nameKey=key=>plan.route[key].map(id=>findRoom(id).name).join(' → ')
  function message(text){
    const el=find('.film-alert')
    clearTimeout(timer);el.textContent=text;el.hidden=false
    timer=setTimeout(()=>el.hidden=true,4500)
  }
  function close(){
    if(closed)return
    closed=true
    clearTimeout(timer)
    controller.abort()
    recorder?.cancel()
    closePhotos?.()
    if(canvas)holder.prepend(canvas)
    if(dialog.open)dialog.close()
    dialog.remove()
    try{restore?.()}finally{exit()}
  }
  function fail(error){
    close()
    toast('无法继续放映 · '+error.message)
  }
  function refreshTransport(){
    const play=button('play')
    const label=finished?'重播':playing?'暂停':'播放'
    play.title=label
    play.setAttribute('aria-label',label)
    play.innerHTML=finished?icon('RotateCcw'):playing?pauseIcon:icon('Play')
    button('prev').disabled=index===0||recording
    button('next').disabled=index===chapters.length-1||recording
    dialog.dataset.playing=String(playing)
  }
  function pause(){
    playing=false
    previous=undefined
    refreshTransport()
  }
  function reset(){
    Object.assign(view,{zoom:1,yaw:0,pitch:0})
    repaint()
  }
  function display(){
    const [key,title]=chapters[index]
    const {rooms,route,journey,length}=plan
    dialog.dataset.chapter=key
    find('.film-index').textContent='第 '+num(index+1)+' 章　/　'+num(chapters.length)
    find('h2').textContent=title
    let caption='',tools='',note=''
    const choice='<label>查看空间<select aria-label="放映空间">'+options(rooms)+'</select></label>'
    const white='<div class="film-switch">'+ticks('white',['材质','白模'])+'</div>'
    const slider=(label,k)=>'<label>'+label+range(k,label)+'</label>'
    if(key==='city'||key==='night'){
      caption=key==='city'?'沿着江面越过拱桥，亮起的窗格标出本次参观的楼层。':'从刚刚走过的家出发，回到江岸的灯火里。'
      tools='<div class="film-stat"><b>'+p.floors.length+' 层</b><b>'+rooms.length+' 个空间</b></div>'+
        '<p>当前楼层　'+esc(floor.selectedOptions[0].textContent)+'</p>'
      note='街区与外立面为示意，楼层和层高取自方案。'
    }else if(key==='plan'||key==='walk'){
      const missed=nameKey('missed')
      caption=length?(route.reached.length===1?'仅在'+nameKey('reached')+'内试走':nameKey('reached')):'本层没有找到可走路线，请核对户型和家具间距。'
      if(key==='plan'){
        tools='<div class="film-key">'+legend(zones.filter(z=>rooms.some(r=>region(r)===z)).map(z=>({
          label:z.name+' '+rooms.filter(r=>region(r)===z).length,color:z.color})))+'</div>'
      }else if(length){
        tools='<div class="film-switch"><button data-film="follow">跟拍小人</button><button data-film="eyes">第一视角</button></div>'+white
      }
      tools+='<p>试走约 '+length.toFixed(1)+' 米 · '+route.reached.length+' 个停点</p>'+
        (missed?'<p class="film-caution">未找到通路，跳过 '+esc(missed)+'</p>':'')+
        '<label>重点空间<select aria-label="重点空间">'+options(rooms)+'</select></label>'
      note='可选一个重点空间加入路线，供第 4、5 章展示。按本层门洞和家具估算，换层后重新规划。'
    }else if(key==='detail'){
      const item=screen.detail(room)
      caption=room.name+' · '+item.title
      tools=choice+slider('拆解程度','spread')+white+'<div class="film-key">'+legend(item.parts)+'</div>'
      note='单品为搭配示意，结构与颜色请以实物为准。'
    }else if(key==='reveal'){
      caption='拖动分界线，看同一机位下的 '+decorName(p,room)+'。'
      tools=choice+'<div class="film-switch">'+ticks('white',['材质','对比','白模'])+'</div>'
      note='拖动画面环视，拉动中线对比。可随时暂停查看。'
    }else{
      caption=key==='quiet'?'灯光渐暗，让屋子安静下来。':'从日光到家宴，看看窗外的天色与室内的灯光。'
      tools=choice+slider('光影变化','light')+'<div class="film-switch">'+ticks('light',times)+'</div>'
      note='按方案现有灯具与窗帘进行模拟，退出后保留原设定。'
    }
    find('.film-side').scrollTop=0
    find('.film-caption').textContent=caption
    controls.innerHTML=tools
    find('.film-note').textContent=note
    const pick=controls.querySelector('select')
    if(pick)pick.value=(key==='walk'||key==='plan'?journey.focus:room).id
    chaptersUI.forEach((el,i)=>{
      if(i===index)el.setAttribute('aria-current','step')
      else el.removeAttribute('aria-current')
    })
    const strip=find('.film-chapters')
    strip.scrollLeft=chaptersUI[index].offsetLeft-(strip.clientWidth-chaptersUI[index].offsetWidth)/2
    refreshTransport()
  }
  function seek(t){
    progress=clamp(t,0,1)
    state=shot(id(),progress)
    finished=index===chapters.length-1&&progress===1
    repaint()
  }
  function chapter(next,t=0){
    index=next;previous=undefined;firstPerson=false
    const {journey}=plan
    room=id()==='quiet'?journey.quiet:id()==='light'?journey.meal:journey.focus
    reset();seek(t);display()
  }
  function setPlan(target){
    plan=screen.setFloor(floor.value,target)
    chapter(index,progress)
  }
  function sync(current){
    const key=id()
    const label=key==='city'||key==='night'?'江岸示意 · '+floor.selectedOptions[0].textContent:
      key==='plan'?'分区白模':key==='walk'?(plan.length?(current.name+' · '+(firstPerson?'第一视角':'跟拍')):'无法试走'):
      key==='detail'?decorName(p,room):key==='reveal'?'白模   /   '+decorName(p,room):room.name+' · '+times[Math.round(state.light*3)]
    const badge=find('.film-badge')
    if(badge.textContent!==label)badge.textContent=label
    const cut=find('.film-cut')
    cut.hidden=key!=='reveal'||state.white===0||state.white===1
    if(!cut.hidden){
      cut.style.setProperty('--cut',state.white*100+'%')
      knob('split').value=state.white*1000
    }
    for(const slider of controls.querySelectorAll('[data-knob]'))slider.value=state[slider.dataset.knob]*1000
    for(const b of controls.querySelectorAll('[data-set]'))pressed(b,Math.abs(state[b.dataset.set]-Number(b.dataset.v))<.005)
    if(button('eyes')){
      pressed(button('eyes'),firstPerson)
      pressed(button('follow'),!firstPerson)
    }
    time.value=progress*1000
    const text=num(Math.floor(progress*duration()))+' / '+num(Math.ceil(duration()))+' 秒'
    if(find('output').textContent!==text)find('output').textContent=text
    dialog.dataset.frame=key
  }
  function recordingUI(started){
    recording=started
    outputSize=started?(canvas.clientWidth>=canvas.clientHeight?{width:1920,height:1080}:{width:1080,height:1920}):null
    const record=button('record')
    record.innerHTML=started?'取消录制':icon('Download',16)+'录制全片'
    dialog.classList.toggle('recording',started)
    for(const item of all('.film-footer,.film-side,.film-view'))item.inert=started
    floor.disabled=started
    button('photos').disabled=started
    resize()
    refreshTransport()
  }
  function cancelRecording(){
    recorder?.cancel()
    recorder=null;starting=false
    recordingUI(false)
    pause()
  }
  function beginRecording(){
    recorder=recordShow(canvas,{
      getBackground:()=>'#f2f0ea',
      onReady(blob,extension){
        recorder=null
        recordingUI(false)
        try{
          const url=URL.createObjectURL(blob)
          const link=document.createElement('a')
          link.href=url;link.download='未来家-方案放映.'+extension
          setTimeout(()=>URL.revokeObjectURL(url),30000)
          link.click()
          message('已生成静音视频 · '+extension.toUpperCase())
        }catch(error){message('无法下载视频 · '+error.message)}
      },
      onError(error){cancelRecording();message('录制未完成 · '+error.message)}
    })
  }
  function render({width,height,now}){
    if(playing){
      const dt=previous===undefined?0:Math.min(180,now-previous)
      const t=progress+dt/1000/duration()
      if(t>=1&&index<chapters.length-1)chapter(index+1)
      else seek(t)
    }
    const output=screen.draw({width,height,id:id(),room,...state,...view,firstPerson})
    sync(output?.active||room)
    if(!ready){find('.film-wait').hidden=true;ready=true}
    if(starting){starting=false;beginRecording()}
    if(playing&&finished){
      pause()
      recorder?.finish()
    }
    if(playing){
      previous=now
      repaint()
    }
  }
  function play(){
    if(playing){pause();return}
    if(finished)chapter(0)
    playing=true;previous=undefined
    refreshTransport();repaint()
  }
  function jump(i){
    if(!chapters[i])return
    pause()
    chapter(i,({city:.83,plan:.6,walk:.46,reveal:.5,detail:.56,light:.52,quiet:.36,night:.77})[chapters[i][0]])
  }
  function run(fn){
    try{fn()}catch(error){fail(error)}
  }
  dialog.onclick=e=>{
    const b=e.target.closest('button')
    if(!b||b.disabled||closed)return
    const {film,chapter:target,set,v}=b.dataset
    run(()=>{
      if(film==='close')return close()
      if(film==='record'){
        if(recording){cancelRecording();message('录制已取消');return}
        if(canRecord){
          chapter(0)
          starting=true;playing=true
          recordingUI(true)
          message('正在录制 '+outputSize.width+' × '+outputSize.height+' 静音画面，请保持页面可见')
        }
        return
      }
      if(recording)return
      if(film==='play')return play()
      if(film==='restart'){pause();chapter(0);play();return}
      if(film==='next'||film==='prev')return jump(index+(film==='next'?1:-1))
      if(target)return jump(chapters.findIndex(([name])=>name===target))
      pause()
      if(film==='photos'){closePhotos=photos(document.body);return}
      if(film==='eyes'||film==='follow'){firstPerson=film==='eyes';reset()}
      if(film==='reset')reset()
      if(film==='in'||film==='out')zoom(film==='in'?1.14:1/1.14)
      if(set)state[set]=Number(v)
      repaint()
    })
  }
  dialog.oninput=e=>{
    const k=e.target.dataset.knob
    if(!k||recording)return
    pause()
    const t=+e.target.value/1000
    if(k==='time')seek(t)
    else state[k==='split'?'white':k]=t
    refreshTransport();repaint()
  }
  dialog.onchange=e=>{
    if(e.target.tagName!=='SELECT'||recording)return
    run(()=>{
      pause()
      if(e.target===floor){setPlan();return}
      if(['plan','walk'].includes(id())){setPlan(e.target.value);return}
      room=findRoom(e.target.value)
      reset();display()
      find('.film-controls select')?.focus({preventScroll:true})
    })
  }
  function zoom(factor){
    const site=id()==='city'||id()==='night'
    view.zoom=clamp(view.zoom*factor,site?.75:.65,site?1.35:2.1)
    repaint()
  }
  function gestures(){
    const pointers=new Map()
    const distance=()=>{const [a,b]=pointers.values();return Math.hypot(a.x-b.x,a.y-b.y)}
    listen(canvas,'pointerdown',e=>{
      if(recording||e.button!==0)return
      pause()
      canvas.setPointerCapture(e.pointerId)
      pointers.set(e.pointerId,{x:e.clientX,y:e.clientY})
    })
    listen(canvas,'pointermove',e=>{
      const pos=pointers.get(e.pointerId)
      if(!pos||recording)return
      const old=pointers.size===2?distance():0
      const dx=e.clientX-pos.x,dy=e.clientY-pos.y
      pos.x=e.clientX;pos.y=e.clientY
      if(old>1){zoom(distance()/old);return}
      const eye=['reveal','light','quiet'].includes(id())||firstPerson
      const limit=['city','night'].includes(id())?.2:eye?1.15:.8
      view.yaw-=dx*.006
      view.pitch=clamp(view.pitch+dy*(eye?-.004:.004),-limit,limit)
      repaint()
    })
    for(const key of ['pointerup','pointercancel','lostpointercapture'])listen(canvas,key,e=>pointers.delete(e.pointerId))
    listen(canvas,'wheel',e=>{e.preventDefault();if(!recording){pause();zoom(Math.exp(-e.deltaY*.0015))}},{passive:false})
  }
  dialog.oncancel=e=>{e.preventDefault();close()}
  dialog.onkeydown=e=>{
    e.stopPropagation()
    if(recording||['INPUT','SELECT'].includes(e.target.tagName))return
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault();run(()=>jump(index+(e.key==='ArrowLeft'?-1:1)))
    }
  }
  listen(document,'visibilitychange',()=>{
    if(!document.hidden)return
    if(recording){cancelRecording();message('页面已隐藏，已取消录制')}
    pause()
  })
  try{
    floor.value=level
    document.body.append(dialog)
    dialog.showModal()
    restore=world.screen(ctx=>{
      canvas=ctx.canvas;holder=canvas.parentElement;repaint=ctx.repaint;resize=ctx.resize
      screen=screeningRoom(p,ctx)
      find('.film-image').append(canvas)
      return {render,fail,dispose:screen.dispose,get recording(){return outputSize}}
    })
    if(!guest){
      canRecord=!!recordingType(canvas)
      button('record').disabled=!canRecord
      if(!canRecord)button('record').title='此浏览器不支持录制，请使用桌面 Chrome'
    }
    gestures()
    setPlan(selected)
    button('play').focus({preventScroll:true})
    return close
  }catch(error){fail(error)}
}
