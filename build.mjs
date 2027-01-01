import {build} from 'esbuild'
import {mkdir,writeFile,readFile,copyFile,cp} from 'node:fs/promises'
import {makeDemo,makeVilla} from './src/model.js'
import {customerHtml} from './src/pack.js'

const flags=process.argv.slice(2)
if(flags.some(flag=>flag!=='--voice-free'))throw Error('仅支持可选参数 --voice-free，请核对构建方式')
const voiceFree=flags.includes('--voice-free')
const root=voiceFree?'voice-free/':''
const dist=root+'dist',example=root+'example'
// Resolve before reading the recording, so subtitle builds also work without the MP3.
const captions={
  name:'captions',
  setup(bundle){
    bundle.onResolve({filter:/[/\\]narration\.mp3$/},()=>({path:'captions',namespace:'captions'}))
    bundle.onLoad({filter:/.*/,namespace:'captions'},()=>({contents:'export default null',loader:'js'}))
  }
}
const html='<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><title>千千智能家 · 我的未来家</title>'
const start='</head><body><div id="app"></div>'
const config={loader:{'.jpg':'dataurl','.mp3':'dataurl'},bundle:true,minify:true,target:'es2022',legalComments:'inline',charset:'utf8',logLevel:'warning'}
if(voiceFree){
  delete config.loader['.mp3']
  config.plugins=[captions]
}
await mkdir(dist,{recursive:true})
await mkdir(example,{recursive:true})
const guest=await build({...config,entryPoints:['src/guest.js'],format:'iife',write:false,outfile:'guest.js'})
const file=ext=>guest.outputFiles.find(f=>f.path.endsWith(ext)).text
const studioLicense=await readFile('LICENSE','utf8')
const attribution=await readFile('NOTICE.md','utf8')
const villa=makeVilla()
villa.decor={scheme:'noir',auto:'noir',rooms:{f2r0:'atelier',f3r1:'ink'}}
const permits=await Promise.all(['three','lucide','fflate','pdfjs-dist'].map(async pkg=>pkg+'\n'+await readFile('node_modules/'+pkg+'/LICENSE','utf8')))
permits.unshift(studioLicense,attribution)
const kit=html+'<style>'+file('.css')+'</style>'+start+'<!--CUSTOMER--><script>'+file('.js')+'</script><script type="text/plain" id="licenses">'+permits.slice(0,4).join('\n')+'</script></body></html>'
await build({...config,entryPoints:['src/main.js'],define:{__GUEST_TEMPLATE__:JSON.stringify(kit)},format:'esm',splitting:true,outdir:dist})
await Promise.all([
  writeFile(dist+'/index.html',html+'<link rel="stylesheet" href="./main.css">'+start+'<script type="module" src="./main.js"></script></body></html>'),
  writeFile(dist+'/licenses.txt',permits.join('\n')),
  copyFile('node_modules/pdfjs-dist/build/pdf.worker.min.mjs',dist+'/pdf.worker.min.mjs'),
  cp('node_modules/pdfjs-dist/cmaps',dist+'/cmaps',{recursive:true}),
  writeFile(example+'/云栖雅苑-互动演示.html',customerHtml(kit,makeDemo())),
  writeFile(example+'/松庭别墅-分室精修.html',customerHtml(kit,villa)),
  writeFile(example+'/松庭别墅-互动演示.html',customerHtml(kit,makeVilla()))
])
console.log(voiceFree?'已构建字幕版工作台和三份独立客户演示，位于 voice-free/。':'已构建门店工作台和三份独立客户演示。')
