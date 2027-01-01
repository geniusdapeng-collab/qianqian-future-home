import test from 'node:test'
import assert from 'node:assert/strict'
import {cp,mkdtemp,readFile,readdir,rm,symlink,writeFile} from 'node:fs/promises'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {runInNewContext} from 'node:vm'

const project=fileURLToPath(new URL('../',import.meta.url))
const execute=promisify(execFile)
const build=(cwd,...flags)=>execute(process.execPath,['build.mjs',...flags],{cwd,timeout:90000})
const demo='example/云栖雅苑-互动演示.html'
async function workspace(t){
  const dir=await mkdtemp(join(tmpdir(),'future-home-subtitles-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  await symlink(join(project,'node_modules'),join(dir,'node_modules'),'junction')
  for(const file of ['build.mjs','package.json','LICENSE','NOTICE.md','src','assets']){
    await cp(join(project,file),join(dir,file),{recursive:true,filter:path=>!path.endsWith('.mp3')})
  }
  return dir
}

test('缺少录音时字幕版仍可独立构建，三份离线页、工作台与导出模板都不带音频',async t=>{
  const dir=await workspace(t)
  const silent=join(dir,'voice-free')
  const read=(file,base=dir)=>readFile(join(base,file),'utf8')
  const audio=await readFile(join(project,'assets/narration.mp3'))
  const encoded=audio.toString('base64')
  const notice=await read('NOTICE.md')
  await assert.rejects(build(dir,'--voice-fre'),/--voice-free/)
  await assert.rejects(read('dist/main.js'),{code:'ENOENT'})
  await build(dir,'--voice-free')
  await assert.rejects(read('dist/main.js'),{code:'ENOENT'})
  await assert.rejects(read(demo),{code:'ENOENT'})
  const pages=await readdir(join(silent,'example'))
  assert.equal(pages.length,3)
  for(const page of pages){
    const html=await read('example/'+page,silent)
    assert.ok(html.includes(notice)&&html.includes('字幕讲解')&&html.includes('欢迎回家'))
    assert.ok(html.includes('three.js authors')&&html.includes('Lucide Icons and Contributors'))
  }
  assert.ok((await read('dist/licenses.txt',silent)).includes(notice))
  assert.ok((await read('dist/cmaps/LICENSE',silent)).includes('Adobe'))
  for(const file of await readdir(silent,{recursive:true,withFileTypes:true})){
    if(!file.isFile())continue
    assert.doesNotMatch(file.name,/\.(mp3|ogg|wav|m4a)$/i)
    const content=await readFile(join(file.parentPath,file.name))
    assert.ok(!content.includes('data:audio/')&&!content.includes(audio)&&!content.includes(encoded),file.name)
  }
  const main=await read('dist/main.js',silent)
  assert.ok(main.includes('字幕讲解')&&main.includes('<!--CUSTOMER-->'))
  await writeFile(join(dir,'assets/narration.mp3'),audio)
  await Promise.all([build(dir),build(dir,'--voice-free')])
  assert.ok((await read('dist/main.js')).includes(encoded))
  assert.ok((await read(demo)).includes(encoded))
  assert.ok(main===await read('dist/main.js',silent),'并行构建改变了字幕版')
})

test('字幕版使用场景切点，支持暂停、跳转、完成和退出，无需创建音频上下文',async t=>{
  const dir=await workspace(t)
  // Exercise the real guest build and expose only the playback interface in this fixture.
  await writeFile(join(dir,'src/guest.js'),[
    "import './main.css'",
    "import {hasNarration,playback} from './playback.js'",
    'globalThis.player={hasNarration,playback}'
  ].join('\n'))
  await build(dir,'--voice-free')
  const html=await readFile(join(dir,'voice-free',demo),'utf8')
  const js=html.match(/<script>(.*?)<\/script>/s)?.[1]
  assert.ok(js)
  let time=0,serial=0,contexts=0,finished=0,exited=0
  const frames=new Map(),shown=[],state=[],warnings=[]
  const document=new EventTarget()
  const runtime={
    AudioContext:class {constructor(){contexts++;throw Error('不允许启用音频')}},
    requestAnimationFrame(fn){frames.set(++serial,fn);return serial},
    cancelAnimationFrame(id){frames.delete(id)},
    clearTimeout,document,performance:{now:()=>time},console:{warn:(...e)=>warnings.push(e)}
  }
  runInNewContext(js,runtime,{timeout:3000})
  assert.equal(runtime.player.hasNarration,false)
  const steps=[{seconds:2,clip:{start:0,seconds:2}},{seconds:1}]
  const {control,destroy}=runtime.player.playback(steps,{
    show:i=>shown.push(i),update:view=>state.push(view),finish:()=>finished++,exit:()=>exited++
  })
  function tick(delta){
    time+=delta
    assert.equal(frames.size,1)
    const [[id,callback]]=frames
    frames.delete(id)
    callback(time)
  }
  assert.equal(state.at(-1).voice,'silent')
  tick(500)
  assert.equal(state.at(-1).progress,.25)
  control('mute')
  assert.equal(state.at(-1).muted,false)
  document.hidden=true
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(state.at(-1).paused,true)
  assert.equal(frames.size,0)
  time+=8000
  document.hidden=false
  control('resume')
  tick(500)
  assert.equal(state.at(-1).progress,.5)
  control('jump',99)
  tick(1000)
  assert.deepEqual(shown,[0,1])
  tick(1000)
  assert.equal(state.at(-1).ended,true)
  assert.equal(finished,1)
  control('replay')
  control('jump',1)
  assert.deepEqual(shown,[0,1,0,1])
  control('exit')
  destroy()
  control('resume')
  assert.equal(exited,1)
  assert.equal(frames.size,0)
  assert.deepEqual(warnings,[])
  assert.equal(contexts,0)
})
