import * as T from 'three'
import parquetURL from '../assets/herringbone_parquet.jpg'
import stoneURL from '../assets/marble_tiles_02.jpg'
import oakURL from '../assets/american_walnut_veneer.jpg'

import gardenURL from "../assets/garden_nook.jpg"

// The same four local source maps are packed into the offline edition.
const samples={}
export const finishesReady=Promise.all([parquetURL,stoneURL,oakURL,gardenURL].map(async(url,index)=>{
  const im=new Image()
  im.src=url
  try{
    await im.decode()
    samples[['parquet','stone','oak','garden'][index]]=im
  }catch(err){console.warn('材质加载失败，改用本地生成纹理',err.message)}
}))
function textileCanvas(n){
  const c=document.createElement('canvas')
  c.width=c.height=n
  return c
}
function weave(ctx,n){
  let seed=37
  const rand=()=>((seed=seed*48271%2147483647)/2147483647)
  for(let k=0;k<2;k++){
    const pixels=ctx.createImageData(n,n)
    const data=pixels.data
    for(let y=0;y<n;y++){
      const thread=rand()*9
      for(let x=0;x<n;x++){
        const nx=x/n,ny=y/n
        const grain=(rand()-.5)*(k?79:46)+thread
        const arc=Math.hypot(nx-.715,ny-.24)
        const stroke=(arc<.485&&arc>.34)||(nx<.55&&ny>.69)
        const inset=Math.min(nx,ny,1-nx,1-ny)
        const pattern=k?((stroke?-18:0)+(inset<.056?-23:0)+(inset>.066&&inset<.074?-35:0)+11*Math.sin(x*.011+y*.045)):0
        const v=225+grain+pattern+10*Math.sin(x*1.9)*Math.cos(y*1.75)+5*Math.sin(y*2.4)
        const idx=(x+y*n)*4
        data[idx]=data[idx+1]=data[idx+2]=v;data[idx+3]=255
      }
    }
    ctx.putImageData(pixels,k*n,0)
  }
}
let canvas
export function atlas(){
  if(!samples.oak)return null
  if(!canvas){
    const n=768
    canvas=textileCanvas(n*2)
    const c=canvas.getContext('2d')
    c.fillStyle='white';c.fillRect(0,n,n,n)
    c.save();c.translate(2*n,n);c.rotate(Math.PI/2)
    c.filter='grayscale(1) contrast(1.45) brightness(1.7)'
    c.drawImage(samples.oak,0,0,n,n)
    c.restore()
    weave(c,n)
  }
  const map=new T.CanvasTexture(canvas)
  map.anisotropy=8
  return map
}
export function inlay(c,r,w,h,wood,mineral){
  const stone=['kitchen','bath','balcony','entry','dining','living'].includes(r.type)
  const source=stone?samples.stone:samples.parquet
  if(!source)return
  c.save()
  const size=stone?4.8:4.35
  const tw=Math.ceil(w*size/r.w),th=Math.ceil(h*size/r.d)
  c.fillStyle=stone?'#ccc1b2':wood
  c.fillRect(0,0,w,h)
  c.filter=stone?'saturate(.39) contrast(1.28) brightness(1.08)':'saturate(.62) contrast(1.02) brightness(1.28)'
  for(let y=0;y<h;y+=th)for(let x=0;x<w;x+=tw)c.drawImage(source,x,y,tw,th)
  c.filter='none'
  c.globalAlpha=stone?.27:.34
  c.fillStyle=stone?(r.type==='bath'?'#74736e':mineral||'#e6ded0'):wood
  c.fillRect(0,0,w,h)
  c.restore()
}

// A single tile is cut down the centre and unfolded at the seam. Fine mineral
// bands cross the join symmetrically, even when the local JPEG fails to load.
export function slabFace(ctx,w,h,p){
  const dark=p.scheme==='noir',ink=p.scheme==='ink'
  let seed=ink?38:dark?71:56
  const rand=()=>((seed=seed*48271%2147483647)/2147483647)
  const cut=document.createElement('canvas')
  cut.width=w/2;cut.height=h
  const c=cut.getContext('2d')
  c.fillStyle=p.stone;c.fillRect(0,0,w/2,h)
  if(samples.stone){
    const side=samples.stone.width
    c.filter='grayscale(1) contrast(1.55)'
    c.globalAlpha=dark?.41:.55
    c.drawImage(samples.stone,side*.021,side*.053,side*.101,side*.178,0,0,w/2,h)
    c.filter='none'
    c.globalAlpha=1
  }
  // Subdivide the path at varying scales, then feather each side of the vein.
  function vein(x,y,x2,y2,depth){
    if(!depth){c.lineTo(x2,y2);return}
    const mx=(x+x2)/2,my=(y+y2)/2+(rand()-.5)*(x2-x)*.35
    vein(x,y,mx,my,depth-1);vein(mx,my,x2,y2,depth-1)
  }
  for(let i=0;i<10;i++){
    const from=rand()*h*1.12
    const to=from+h*(rand()*.35-.31)
    c.beginPath();c.moveTo(-2,from)
    vein(-2,from,w/2+3,to,7)
    c.strokeStyle=rand()<.27?p.metal:dark?'#f8e8d9':ink?'#233938':'#5a5249'
    for(const size of [23,7,2,.7]){
      c.lineWidth=size
      c.globalAlpha=(dark?.36:.23)*(.2+rand()*.8)/Math.sqrt(size)
      c.stroke()
    }
  }
  ctx.drawImage(cut,0,0)
  ctx.save();ctx.translate(w,0);ctx.scale(-1,1);ctx.drawImage(cut,0,0);ctx.restore()
  ctx.fillStyle='#4c3d302e';ctx.fillRect(w/2,0,1,h)
}
export function woodFace(c,w,h,wood){
  c.fillStyle=wood;c.fillRect(0,0,w,h)
  if(!samples.oak)return
  c.save()
  c.globalCompositeOperation='multiply'
  c.filter='grayscale(1) brightness(1.6) contrast(1.32)'
  c.globalAlpha=.8
  c.translate(w,0);c.rotate(Math.PI/2)
  c.drawImage(samples.oak,0,0,h,w)
  c.restore()
}

// One shared environment per renderer. Replacing the finishes of a room does
// not re-decode the panorama, nor create a separate GPU upload for every pane.
let panorama
export function gardenTexture(){
  if(!panorama){
    if(samples.garden)panorama=new T.Texture(samples.garden)
    else{
      const c=textileCanvas(16)
      const ctx=c.getContext('2d')
      const fade=ctx.createLinearGradient(0,0,0,16)
      fade.addColorStop(0,'#bcd3e0');fade.addColorStop(.5,'#e4ecd9');fade.addColorStop(1,'#526954')
      ctx.fillStyle=fade;ctx.fillRect(0,0,16,16)
      panorama=new T.CanvasTexture(c)
    }
    panorama.wrapS=T.RepeatWrapping
    panorama.colorSpace=T.SRGBColorSpace
    panorama.needsUpdate=true
  }
  return panorama
}

// Original layered landscape on linen. A fixed seed keeps the artwork stable
// for each material option when the adviser compares two views.
export function landscape(c,w,h,p){
  const ink=p.scheme==='ink',dark=p.scheme==='noir'
  const colors=ink?['#dbd9bd','#b7c5b9','#95aba5','#6f8a87','#386661','#243c43']:
    dark?['#ebd3b6','#c9ac92','#b46c4d','#814e40','#4d3536','#27282c']:
      ['#e6ddcc','#d3c8ad','#b0b2a0','#8f9b86','#737f71','#535a56']
  let seed=ink?2938:dark?701:621
  const rand=()=>((seed=seed*48271%2147483647)/2147483647)
  c.fillStyle=colors[0];c.fillRect(0,0,w,h)
  c.fillStyle=ink?'#b87041':dark?'#f6e7ce':'#b57346'
  c.beginPath();c.arc(w*(dark?.31:.69),h*.326,h*.124,0,Math.PI*2);c.fill()
  for(let k=1;k<colors.length;k++){
    const phase=rand()*6.28
    const curve=x=>h*(.27+.114*k+.091*Math.sin(phase+9*x/w)+.042*Math.cos(x*.04+phase))
    c.beginPath();c.moveTo(0,h)
    for(let x=0;x<=w;x++){
      const ripple=ink?5*Math.sin(x*.178)+2*Math.sin(x*.37):0
      c.lineTo(x,curve(x)+ripple+rand()*(ink?7:1.3))
    }
    c.lineTo(w,h);c.closePath()
    const wash=c.createLinearGradient(0,curve(w/2)-60,0,h)
    wash.addColorStop(0,colors[k]);wash.addColorStop(1,k===5?colors[4]:colors[0])
    c.fillStyle=wash;c.fill()
    if(k===3||k===5){
      c.lineWidth=1.6;c.strokeStyle='#eed1a4';c.stroke()
    }
  }
  const dots=c.getImageData(0,0,w,h)
  for(let i=0;i<dots.data.length;i+=4){
    const grain=24*(rand()-.5)+4*Math.sin(i*.77)
    for(let j=0;j<3;j++)dots.data[i+j]+=grain
  }
  c.putImageData(dots,0,0)
}
