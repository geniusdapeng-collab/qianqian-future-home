import narration from '../assets/narration.mp3'

export const hasNarration=Boolean(narration)

// One source per cue. Starting the next shot only after the current one
// finishes prevents a slow GPU or a skipped frame from swallowing a line.
export function playback(steps,{show,update,finish,exit}){
  let context,buffer,node,gain,frame,timeout,clock,base=0,offset=0
  let loading=hasNarration,paused=false,muted=false,ended=false,closed=false,index=0
  let voice=hasNarration?'loading':'silent'
  function paint(){
    update({index,paused,muted,ended,voice,progress:ended?1:offset/steps[index].seconds})
  }
  function stop(){
    cancelAnimationFrame(frame)
    if(node){node.stop();node.disconnect();node=null}
    clock=null
  }
  function release(){
    stop()
    if(context&&context.state!=='closed')context.close().catch(e=>console.warn('音频清理失败',e.name))
    context=buffer=gain=null
  }
  function fallback(e){
    console.warn('旁白暂不可用，保留字幕',e.name)
    release()
    voice='unavailable'
  }
  function tick(){
    if(!clock||closed||paused)return
    offset=clock()-base
    const duration=steps[index].seconds
    if(offset>=duration){
      if(index<steps.length-1)return seek(index+1)
      stop()
      ended=true
      finish()
      paint()
      return
    }
    paint()
    frame=requestAnimationFrame(tick)
  }
  function play(){
    stop()
    if(paused||ended||closed||loading){paint();return}
    const step=steps[index]
    if(buffer&&step.clip){
      try{
        if(context.state!=='running')throw Error('音频设备未就绪')
        const {start,seconds}=step.clip
        if(seconds>offset){
          node=context.createBufferSource()
          node.buffer=buffer
          node.connect(gain)
          node.start(0,start+offset,seconds-offset)
        }
        voice='speaking'
        clock=()=>context.currentTime
      }catch(e){fallback(e)}
    }else if(buffer)voice='silent'
    if(!clock)clock=()=>performance.now()/1000
    base=clock()-offset
    paint()
    frame=requestAnimationFrame(tick)
  }
  function seek(i){
    stop()
    ended=false
    index=i;offset=0
    show(i)
    play()
  }
  function destroy(){
    if(closed)return
    closed=true
    clearTimeout(timeout)
    document.removeEventListener('visibilitychange',visibility)
    release()
  }
  function control(action,i){
    if(closed)return
    switch(action){
      case 'pause':
        if(clock)offset=Math.min(steps[index].seconds,clock()-base)
        paused=true;stop();paint();break
      case 'resume':paused=false;play();break
      case 'mute':case 'unmute':
        if(!hasNarration)break
        muted=action==='mute'
        if(gain)gain.gain.value=muted?0:1
        paint();break
      case 'previous':case 'next':case 'jump':
        if(action!=='jump')i=index+(action==='previous'?-1:1)
        if(Number.isInteger(i)&&steps[i])seek(i)
        break
      case 'replay':paused=false;seek(0);break
      case 'exit':destroy();exit();break
    }
  }
  function visibility(){if(document.hidden&&!ended&&!paused)control('pause')}
  async function prepare(){
    try{
      context=new AudioContext()
      const ready=context.resume()
      const encoded=narration.slice(narration.indexOf(',')+1)
      const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))
      const [decoded]=await Promise.race([
        Promise.all([context.decodeAudioData(bytes.buffer),ready]),
        new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('语音准备超时')),5000)})
      ])
      if(closed)return
      if(steps.some(s=>s.clip&&s.clip.start+s.clip.seconds>decoded.duration+.04))throw Error('音轨不完整')
      gain=context.createGain()
      gain.gain.value=muted?0:1
      gain.connect(context.destination)
      buffer=decoded
      context.onstatechange=()=>{
        if(!closed&&context&&context.state!=='running'&&!paused&&!ended){
          fallback(Error('音频设备中断'))
          play()
        }
      }
    }catch(e){
      if(closed)return
      fallback(e)
    }finally{clearTimeout(timeout)}
    loading=false
    play()
  }
  document.addEventListener('visibilitychange',visibility)
  seek(0)
  if(hasNarration)prepare()
  return {control,destroy}
}
