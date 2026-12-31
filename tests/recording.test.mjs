import test from 'node:test'
import assert from 'node:assert/strict'
import {recordingType,recordShow} from '../src/recording.js'

// Deterministically drive the browser event order, including the interval
// between stop() and delivery of the last dataavailable event.
function setup(t,options={}){
  const frames=new Map(),timers=new Map(),draws=[],fills=[],errors=[],results=[],attempts=[]
  const track={stops:0,stop(){this.stops++}}
  const stream={getTracks:()=>[track]}
  const context={
    fillRect(...box){fills.push([this.fillStyle,...box])},
    drawImage(...args){draws.push(args)}
  }
  const buffer={
    getContext(kind,opts){
      assert.equal(kind,'2d')
      assert.equal(opts.alpha,false)
      return options.noContext?null:context
    },
    captureStream(fps){
      assert.equal(fps,30)
      if(options.denied)throw new DOMException('无法捕获画布','SecurityError')
      return stream
    }
  }
  const canvas={
    width:1280,height:720,
    captureStream(){assert.fail('不得直接捕获透明画布')},
    ownerDocument:{createElement(tag){assert.equal(tag,'canvas');return buffer}}
  }
  let recorder,id=0
  class Recorder {
    static isTypeSupported(type){return !options.formats||options.formats.includes(type)}
    constructor(input,config){
      assert.equal(input,stream)
      attempts.push(config.mimeType)
      this.state='inactive'
      this.type=config.mimeType
      recorder=this
    }
    start(ms){
      assert.ok(ms>0)
      if(options.failMP4&&this.type.startsWith('video/mp4'))throw new DOMException('拒绝编码','NotSupportedError')
      this.state='recording'
    }
    data(str){this.ondataavailable?.({data:new Blob([str],{type:this.type})})}
    stop(){this.state='inactive'}
  }
  const globals={
    MediaRecorder:Recorder,
    requestAnimationFrame:fn=>{frames.set(++id,fn);return id},
    cancelAnimationFrame:key=>frames.delete(key),
    setTimeout:(fn,ms)=>{timers.set(++id,{fn,ms});return id},
    clearTimeout:key=>timers.delete(key)
  }
  for(const [key,value] of Object.entries(globals)){
    const previous=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{configurable:true,writable:true,value})
    t.after(()=>{
      if(previous)Object.defineProperty(globalThis,key,previous)
      else delete globalThis[key]
    })
  }
  function timeout(ms){
    const [key,{fn}]=[...timers].find(([,timer])=>timer.ms===ms)
    timers.delete(key)
    fn()
  }
  function draw(at){
    const [key,fn]=[...frames][0]
    frames.delete(key)
    fn(at)
  }
  function start(getBackground){
    return recordShow(canvas,{getBackground,onReady:(file,ext)=>results.push({file,ext}),onError:error=>errors.push(error)})
  }
  function released(){
    assert.equal(track.stops,1)
    assert.equal(buffer.width,0)
    assert.equal(buffer.height,0)
    assert.equal(frames.size,0)
    assert.equal(timers.size,0)
    assert.equal(recorder.ondataavailable,null)
    assert.equal(recorder.onstop,null)
    assert.equal(recorder.onerror,null)
  }
  return {start,timeout,draw,released,canvas,buffer,attempts,draws,fills,errors,results,get recorder(){return recorder}}
}

test('优先录制本机尺寸 MP4，透明区域垫色，停止后收齐最后一段',async t=>{
  const f=setup(t)
  assert.match(recordingType(f.canvas),/^video\/mp4/)
  const handle=f.start()
  assert.deepEqual(f.fills[0],['#f2f2ed',0,0,1280,720])
  assert.deepEqual(f.draws[0],[f.canvas,0,0,1280,720])
  f.recorder.data('first')
  f.recorder.data('')
  handle.finish()
  handle.finish()
  f.timeout(67)
  assert.equal(f.results.length,0)
  f.recorder.data('last')
  f.recorder.onstop()
  handle.cancel()
  f.released()
  assert.equal(f.results.length,1)
  assert.equal(f.results[0].ext,'mp4')
  assert.match(f.results[0].file.type,/^video\/mp4/)
  assert.equal(await f.results[0].file.text(),'firstlast')
  assert.deepEqual(f.errors,[])
})

test('浏览器拒绝 MP4 时改录 WebM，画布旋转后保留宽高比和底色',t=>{
  const f=setup(t,{failMP4:true})
  const handle=f.start(()=>'#22384b')
  assert.match(f.attempts.at(-1),/^video\/webm/)
  f.canvas.width=360
  f.canvas.height=720
  f.draw(50)
  f.draw(60)
  assert.deepEqual(f.draws[1],[f.canvas,460,0,360,720])
  assert.equal(f.draws.length,2)
  assert.deepEqual(f.fills.at(-1),['#22384b',0,0,1280,720])
  f.recorder.data('frame')
  handle.finish()
  f.timeout(67)
  f.recorder.onstop()
  f.released()
  assert.equal(f.results[0].ext,'webm')
})

test('奇数像素优先保留边缘，浏览器只能输出 MP4 时仍可使用',t=>{
  const options={}
  const f=setup(t,options)
  f.canvas.width=807
  assert.match(recordingType(f.canvas),/^video\/webm/)
  options.formats=['video/mp4']
  assert.equal(recordingType(f.canvas),'video/mp4')
  options.formats=[]
  assert.equal(recordingType(f.canvas),'')
  assert.equal(recordingType(null),'')
})

for(const phase of ['正在录制','等待末帧','等待封装']){
  test(phase+'时取消，忽略后续事件、重复结束及下载',t=>{
    const f=setup(t)
    const handle=f.start()
    f.recorder.data('private')
    const later=f.recorder.onstop
    if(phase!=='正在录制')handle.finish()
    if(phase==='等待封装')f.timeout(67)
    handle.cancel()
    handle.cancel()
    handle.finish()
    later()
    f.released()
    assert.deepEqual(f.results,[])
    assert.deepEqual(f.errors,[])
  })
}

for(const [name,options,expected] of [
  ['拒绝捕获',{denied:true},/无法捕获/],['缺少画布',{noContext:true},/创建录制画布/],
  ['缺少编码器',{formats:[]},/不支持/],['空尺寸',{empty:true},/尚未就绪/]
]){
  test(name+'时异步报告启动错误',async t=>{
    const f=setup(t,options)
    if(options.empty)f.canvas.width=0
    const handle=f.start()
    handle.finish()
    assert.deepEqual(f.errors,[])
    await Promise.resolve()
    handle.cancel()
    assert.equal(f.errors.length,1)
    assert.match(f.errors[0].message,expected)
    assert.deepEqual(f.results,[])
  })
}

for(const [name,trigger,expected] of [
  ['编码器失败',f=>f.recorder.onerror({error:Error('编码器异常')}),/编码器异常/],
  ['中断',f=>f.recorder.onstop(),/中断/],
  ['空文件',(f,h)=>{h.finish();f.timeout(67);f.recorder.onstop()},/未生成视频/],
  ['时限',f=>f.timeout(120000),/120 秒/],
  ['大小超限',f=>f.recorder.ondataavailable({data:{size:180*1024*1024+1}}),/180 MiB/],
  ['保存超时',(f,h)=>{h.finish();f.timeout(67);f.timeout(8000)},/保存超时/],
  ['画布失效',f=>{f.canvas.height=0;f.draw(100)},/画布不可用/]
]){
  test(name+'时关闭轨道并丢弃不完整录像',t=>{
    const f=setup(t)
    const handle=f.start()
    trigger(f,handle)
    handle.cancel()
    f.released()
    assert.equal(f.errors.length,1)
    assert.match(f.errors[0].message,expected)
    assert.deepEqual(f.results,[])
  })
}
