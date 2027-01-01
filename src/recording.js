const mp4=['video/mp4;codecs=avc1','video/mp4']
const webm=['video/webm;codecs=vp8','video/webm']
const durationLimit=120000, byteLimit=180*1024*1024, fps=30

function supported(canvas){
  if(typeof canvas?.captureStream!=='function'||typeof globalThis.MediaRecorder?.isTypeSupported!=='function')return []
  // Chrome's AVC encoder can crop an odd last row or column. Use the lossless
  // frame size on those canvases when a WebM encoder is available.
  const formats=canvas.width%2||canvas.height%2?[...webm,...mp4]:[...mp4,...webm]
  return formats.filter(type=>MediaRecorder.isTypeSupported(type))
}

export function recordingType(canvas){
  return supported(canvas)[0]||''
}

// Only pixels from the shared WebGL surface enter the stream. A separate opaque
// canvas supplies the background, even when the viewer uses a transparent canvas.
export function recordShow(canvas,{onReady,onError,getBackground,caption}){
  const chunks=[]
  let output,ctx,stream,recorder,format
  let frame,timer,flush,bytes=0,last=-Infinity,state='recording'

  function paint(){
    const {width:w,height:h}=output
    if(!canvas.width||!canvas.height)throw Error('三维画布不可用，请重新录制')
    ctx.fillStyle='#f2f2ed'
    ctx.fillRect(0,0,w,h)
    const background=getBackground?.()
    if(background){
      ctx.fillStyle=background
      ctx.fillRect(0,0,w,h)
    }
    // Keep the initial pixel dimensions through a resize or device rotation.
    const scale=Math.min(w/canvas.width,h/canvas.height)
    const width=canvas.width*scale,height=canvas.height*scale
    ctx.drawImage(canvas,(w-width)/2,(h-height)/2,width,height)
    caption?.(ctx,w,h)
  }
  function tick(now){
    if(state!=='recording')return
    try{
      if(now-last>=1000/fps-1){
        paint()
        last=now
      }
      frame=requestAnimationFrame(tick)
    }catch(error){fail(error)}
  }
  function close(){
    state='closed'
    if(frame!=null)cancelAnimationFrame(frame)
    clearTimeout(timer)
    clearTimeout(flush)
    chunks.length=0
    if(recorder){
      recorder.ondataavailable=recorder.onstop=recorder.onerror=null
      if(recorder.state!=='inactive'){
        try{recorder.stop()}
        catch(error){console.warn('浏览器无法停止录制，正在关闭视频轨道',error)}
      }
    }
    if(stream)for(const track of stream.getTracks())track.stop()
    if(output)output.width=output.height=0
    output=ctx=stream=recorder=null
  }
  function cancel(){
    if(state!=='closed')close()
  }
  function fail(error){
    if(state==='closed')return
    close()
    onError(error)
  }
  function collect({data}){
    if(state==='closed'||!data?.size)return
    bytes+=data.size
    if(bytes>byteLimit)return fail(Error('录制文件超过 180 MiB，已停止录制'))
    chunks.push(data)
  }
  function deliver(){
    if(state==='closed')return
    if(state!=='finishing')return fail(Error('录制意外中断，请重试'))
    if(!bytes)return fail(Error('浏览器未生成视频，请重新录制'))
    let blob
    try{blob=new Blob(chunks,{type:chunks[0].type||format})}
    catch(error){return fail(error)}
    close()
    onReady(blob,blob.type.startsWith('video/mp4')?'mp4':'webm')
  }
  function finish(){
    if(state!=='recording')return
    state='finishing'
    cancelAnimationFrame(frame)
    clearTimeout(timer)
    try{
      paint()
      // Give the canvas stream one last capture interval. The final chunk
      // arrives before "stop", so retain it until then, including on slow devices.
      timer=setTimeout(()=>fail(Error('视频保存超时，请重试')),8000)
      flush=setTimeout(()=>{
        if(state!=='finishing')return
        try{recorder.stop()}
        catch(error){fail(error)}
      },Math.ceil(2000/fps))
    }catch(error){fail(error)}
  }

  try{
    const formats=supported(canvas)
    if(!formats.length)throw Error('当前浏览器不支持本地录制')
    const {width,height}=canvas
    if(!width||!height)throw Error('三维画布尚未就绪')
    output=canvas.ownerDocument.createElement('canvas')
    output.width=width
    output.height=height
    ctx=output.getContext('2d',{alpha:false})
    if(!ctx)throw Error('浏览器无法创建录制画布')
    paint()
    stream=output.captureStream(fps)
    const videoBitsPerSecond=Math.min(10000000,Math.max(2500000,width*height*5))
    for(const mimeType of formats){
      try{
        recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond})
        recorder.start(1000)
        format=mimeType
        break
      }catch(error){
        if(error.name!=='NotSupportedError')throw error
        recorder=null
      }
    }
    if(!recorder)throw Error('浏览器无法启动 MP4 或 WebM 编码器')
    recorder.ondataavailable=collect
    recorder.onstop=deliver
    recorder.onerror=event=>fail(event.error||Error('视频编码失败，请重试'))
    timer=setTimeout(()=>fail(Error('录制已超过 120 秒，请重新录制')),durationLimit)
    frame=requestAnimationFrame(tick)
  }catch(error){
    // Let the caller store its handle before receiving a startup failure.
    state='failed'
    queueMicrotask(()=>fail(error))
  }
  return {finish,cancel}
}
