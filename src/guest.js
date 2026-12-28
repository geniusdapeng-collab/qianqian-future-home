import {finishesReady} from './surfaces.js'
import {experience} from './experience.js'
import {logo,icon} from './icons.js'

const p=JSON.parse(document.querySelector('#data').textContent)
const seed=structuredClone(p)
const host=document.querySelector('#app')
host.innerHTML=`<header style="display:flex;align-items:center;justify-content:space-between;padding:12px 20px;background:#fff">${logo}<button class="fh-btn">${icon('RotateCcw',16)}重置演示</button></header><main id="stage"></main><div id="toast" hidden role="status"></div>`
const toast=message=>{
  const el=document.querySelector('#toast')
  el.hidden=false;el.textContent=message
  setTimeout(()=>el.hidden=true,4000)
}
const load=()=>experience(document.querySelector('#stage'),p,{guest:true,changed:()=>host.dataset.mode='adjusted',toast})
finishesReady.then(()=>{
let destroy=load()
host.querySelector('header button').onclick=()=>{destroy();Object.assign(p,structuredClone(seed));destroy=load()}
}).catch(error=>toast('无法打开演示 · '+error.message))
