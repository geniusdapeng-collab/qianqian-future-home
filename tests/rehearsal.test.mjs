import test from 'node:test'
import assert from 'node:assert/strict'
import {Group} from 'three'
import {makeDemo,makeVilla,guestCopy,scenes} from '../src/model.js'
import {totals,pointCode,pointNumbers} from '../src/pricing.js'
import {track} from '../src/journey.js'
import {rehearsal,timing,filmText,stamp} from '../src/rehearsal.js'

const quote={totals,pointCode,pointNumbers}
const views=p=>p.rooms.map(r=>({r,g:new Group()}))
const text=html=>html.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim()
const walkDisabled=/data-phase="walk"[^>]*disabled/

test('门店显示变动设备小计、示例和待核价，按原点号定位，未计入整单费用',()=>{
  const p=makeDemo()
  p.devices.find(d=>d.kind==='tv').pointNo=809
  p.pricing={service:'5555',parts:'6666',discount:'7777',items:{
    light:{price:'1234.56'},curtain:{price:0},tv:{price:''}
  }}
  p.custom=[{id:'reading',name:'夜读',hour:21,actions:[
    {id:'dliving_light',value:60},{id:'dliving_tv',value:1},{id:'dliving_light',value:15},
    {id:'dliving_ac',value:25},{id:'dbedroom_curtain',value:0},{id:'dbedroom_ac',value:24},
    {id:'dkitchen_light',value:80}
  ]}]
  const run=rehearsal(p,{from:'current',target:'reading',quote})
  assert.deepEqual(run.price,{cents:169456,examples:1,pending:1})
  const first=run.panel(0),second=run.panel(1)
  assert.match(first,/value="current" selected/)
  assert.match(first,/value="reading" selected/)
  assert.equal(first.match(/data-locate="dliving_light"/g).length,1)
  assert.match(first,/P809/)
  assert.match(first,/<details>.*保持.*dliving_ac/)
  assert.match(text(first),/80%.*→.*15%/)
  assert.match(text(first),/本间.*1,234\.56.*待核价.*全屋.*1,694\.56.*示例价/)
  assert.match(text(second),/本间.*460\.00.*示例价.*全屋.*1,694\.56.*待核价/)
  for(const panel of [first,second]){
    assert.match(text(panel),/辅材.*服务.*优惠.*不计入/)
    assert.doesNotMatch(text(panel),/5,555|6,666|7,777|应付|项目合计|方案总价/)
  }
  const steady=text(run.panel(2))
  assert.match(steady,/全屋变动设备.*1,694\.56/)
  assert.doesNotMatch(steady,/本间变动设备/)
  p.custom[0].actions=[{id:'dliving_tv',value:1}]
  const unknown=rehearsal(p,{target:'reading',quote})
  assert.match(text(unknown.panel(0)),/1 类待核价/)
  assert.doesNotMatch(unknown.panel(0),/¥\s*0\.00/)
  p.pricing.items.tv.price=0
  const free=rehearsal(p,{target:'reading',quote})
  assert.match(text(free.panel(0)),/¥\s*0\.00/)
  assert.doesNotMatch(text(free.panel(0)),/\d+ 类待核价/)
})

test('全屋点号不会因房间切换重排，同房多台筒灯可逐个定位',()=>{
  const p=makeDemo()
  const run=rehearsal(p,{from:'away',target:'home',quote})
  const numbers=pointNumbers(p.devices)
  const ids=[]
  for(const [i,leg] of run.legs.entries()){
    const html=run.panel(i)
    const buttons=[...html.matchAll(/<button data-locate="([^"]+)".*?<\/button>/g)]
    assert.equal(buttons.length,leg.step.items.length)
    for(const [button,id] of buttons){
      assert.equal(p.devices.find(d=>d.id===id).roomId,leg.room.id)
      assert.ok(button.includes('<em>'+pointCode(numbers.get(id))+'</em>'))
      ids.push(id)
    }
    if(leg.room.id==='living'){
      for(let n=1;n<=4;n++)assert.ok(html.includes('智能筒灯 '+n))
    }
  }
  assert.equal(ids.length,p.devices.length)
  assert.equal(new Set(ids).size,ids.length)
})

test('客户面板转义场景、房间、楼层与设备标识，保留控制入口，去除报价和点号',()=>{
  const p=makeVilla()
  p.pricing={store:'不公开门店',items:{light:{price:'96754.32'}}}
  p.devices[0].pointNo=9009
  p.devices[0].id='设备"><img src=x>'
  p.floors[0].name='家里<一层>'
  p.floors[1].name='未选<二层>'
  p.rooms[0].name='小屋 & <书房>'
  p.custom=[{id:'x"><svg>',name:'读书</option><script>',hour:23,actions:[{id:p.devices[0].id,value:0}]}]
  const options={from:'home',target:p.custom[0].id,guest:true}
  const offline=rehearsal(guestCopy(p),options)
  assert.equal(offline.changed,1)
  const html=offline.panel(0)
  assert.equal(rehearsal(p,{...options,quote}).panel(0),html)
  assert.match(html,/小屋 &amp; &lt;书房&gt;/)
  assert.match(html,/家里&lt;一层&gt;/)
  assert.match(html,/未选&lt;二层&gt;/)
  assert.match(html,/读书&lt;\/option&gt;&lt;script&gt;/)
  assert.match(html,/data-locate="设备&quot;&gt;&lt;img src=x&gt;"/)
  assert.doesNotMatch(html,/P9009|不公开门店|96,754|run-cost|示例价|待核价|¥|<script>|<img/)
})

test('无设备及已删除动作不生成假房间，空态保留两个场景选择器',()=>{
  const p=makeDemo()
  p.devices=[]
  p.custom=[{id:'old',name:'历史组合',hour:8,actions:[{id:'gone',value:1}]}]
  for(const {id:target} of scenes(p)){
    const run=rehearsal(p,{target,quote})
    assert.deepEqual(run.legs,[])
    const html=run.panel(0)
    assert.match(html,/data-run="from".*data-run="target"/)
    assert.match(text(html),/没有可演示的设备/)
    assert.doesNotMatch(html,/data-phase|data-locate|run-cost|¥/)
  }
})

test('同层有效路线才启用跟随，跨层、断路与无变化房间直接入室',()=>{
  const p=makeVilla()
  const original=structuredClone(p)
  const run=rehearsal(p,{from:'home',target:'cinema',quote})
  const all=views(p)
  const start=run.legs[0],next=run.legs[1]
  for(const [i,leg] of [start,next].entries()){
    const floor=all.filter(v=>v.r.floor===leg.floor.id)
    const route=leg.route(floor)
    assert.ok(route.reached.includes(leg.room.id))
    assert.ok(route.path.length>1)
    const clock=timing(leg,track(route.path).length)
    assert.ok(clock.before>0)
    assert.doesNotMatch(run.panel(i),walkDisabled)
    assert.deepEqual(leg.route(floor),route)
  }
  const i=run.legs.findIndex(leg=>leg.previous.floor!==leg.room.floor)
  const cross=run.legs[i]
  assert.deepEqual(cross.route(all).path,[])
  assert.equal(timing(cross,0).before,0)
  assert.match(text(run.panel(i)),/跨层切换/)
  assert.match(run.panel(i),walkDisabled)
  assert.ok(cross.label.includes(cross.floor.name))
  assert.deepEqual(p,original)
  const isolated=makeDemo()
  isolated.rooms.find(r=>r.id==='living').x=-40
  const blocked=rehearsal(isolated,{target:'cinema',quote})
  assert.deepEqual(blocked.legs[1].route(views(isolated)).path,[])
  timing(blocked.legs[1],0)
  assert.match(text(blocked.panel(1)),/未找到通路/)
  assert.match(blocked.panel(1),walkDisabled)
  const steady=rehearsal(p,{target:'home',quote})
  assert.deepEqual(steady.legs[0].route(all).path,[])
  const pause=timing(steady.legs[0],0)
  assert.equal(pause.sample(0).phase,'before')
  assert.equal(pause.sample(1).phase,'after')
  assert.match(steady.panel(0),walkDisabled)
  assert.doesNotMatch(steady.panel(0),/run-cost|¥/)
  assert.match(filmText(steady,0,pause.sample(1)).detail,/保持/)
})

test('跟随距离阈值、前后停留及动作时间均能正放和回退',()=>{
  for(const [length,seconds] of [[0,0],[.05,1.5],[5,4],[12,9.6],[12.01,0]]){
    const leg={step:{changed:1}}
    const clock=timing(leg,length)
    assert.equal(leg.seconds,seconds)
    if(length>12)assert.match(leg.cut,/路线较长/)
    assert.equal(clock.sample(0).phase,seconds?'walk':'before')
    assert.equal(clock.sample(clock.before).phase,'before')
    assert.equal(clock.sample(1).phase,'after')
    const frames=Array.from({length:101},(_,i)=>clock.sample(i/100))
    for(let i=100;i>=0;i--){
      const frame=frames[i]
      assert.deepEqual(clock.sample(i/100),frame)
      assert.ok(frame.t>=0&&frame.t<=1&&frame.position>=0&&frame.position<=1)
      if(frame.walking)assert.equal(frame.t,0)
      else assert.equal(frame.position,1)
      if(i)assert.ok(frame.t>=frames[i-1].t&&frame.position>=frames[i-1].position)
    }
    assert.ok(frames.some(f=>f.phase==='change'&&f.t>0&&f.t<1))
  }
})

test('录制只用通用房型、场景和设备状态，屏蔽自填名称、点位号及门店报价',()=>{
  const p=makeDemo()
  p.client=p.profile=p.title='保密客户'
  p.floors[0].name='保密楼层'
  p.rooms[0].name='保密房间'
  p.devices[0].pointNo=8108
  p.pricing={items:{light:{price:'31234.56'}}}
  p.custom=[{id:'secret',name:'保密场景',hour:21,actions:[{id:'dliving_light',value:11},{id:'dliving_tv',value:1}]}]
  for(const target of ['cinema','secret']){
    const run=rehearsal(p,{from:'home',target,quote})
    const index=run.legs.findIndex(l=>l.room.id==='living')
    const clock=timing(run.legs[index],5)
    const captions=[]
    for(const [progress,phase] of [[0,'跟随'],[clock.before,'联动前'],[.7,'调整中'],[1,'联动后']]){
      const {head,detail}=filmText(run,index,clock.sample(progress))
      assert.ok(head.includes(phase))
      assert.ok(head.includes('客厅'))
      assert.ok(head.includes(target==='cinema'?'观影':'自定义'))
      assert.doesNotMatch(head+detail,/保密|8108|31,234|¥|secret|dliving|undefined/)
      captions.push(detail)
    }
    assert.match(captions.join(' '),/智能主灯/)
    assert.match(captions.join(' '),/电视控制器/)
    assert.match(captions.join(' '),/已关闭.*已开启/)
  }
})

test('横竖画幅字幕两行都在画面底部范围内，绘制后归还画布状态',()=>{
  const run=rehearsal(makeDemo(),{target:'cinema',quote})
  const content=filmText(run,1,timing(run.legs[1],0).sample(1))
  for(const [w,h] of [[1920,1080],[1080,1920]]){
    let depth=0
    const lines=[],stops=[],fills=[]
    const ctx={
      save(){depth++},
      restore(){depth--},
      createLinearGradient(){return {addColorStop(offset){stops.push(offset)}}},
      fillRect(...box){fills.push(box)},
      fillText(...line){assert.equal(depth,1);lines.push(line)}
    }
    stamp(ctx,w,h,content)
    assert.equal(depth,0)
    assert.deepEqual(lines.map(l=>l[0]),[content.head,content.detail])
    assert.deepEqual(stops,[0,1])
    assert.equal(fills.length,1)
    assert.ok(lines[0][2]<lines[1][2])
    for(const [,x,y,width] of lines)assert.ok(x>0&&x+width<w&&width>0&&y>fills[0][1]&&y<h)
  }
})

test('重点路线回到活动所在的房间，客厅与跨层影音室的报价和逐帧设置与全屋相符',()=>{
  for(const p of [makeDemo(),makeVilla()]){
    const full=rehearsal(p,{from:'home',target:'cinema',quote})
    const cut=rehearsal(p,{from:'home',target:'cinema',quote,short:true})
    assert.ok(cut.short)
    assert.deepEqual(cut.legs.map(s=>s.room.name),['玄关',p.floors.length===1?'客厅':'影音室'])
    assert.match(cut.panel(0),/场景重点 · 2 间/)
    assert.equal(cut.total,full.total)
    assert.equal(cut.changed,full.changed)
    assert.deepEqual(cut.price,full.price)
    const last=full.legs.findIndex(l=>l.room.id===cut.legs.at(-1).room.id)
    for(const t of [0,.2,.5,.8,1]){
      assert.deepEqual(p.devices.map(cut.at(1,t).value),p.devices.map(full.at(last,t).value))
    }
    const frame=timing(cut.legs[1],0).sample(1)
    assert.match(filmText(cut,1,frame).head,/回家 → 观影 · 重点/)
    assert.match(filmText(cut,1,frame).detail,/电视控制器/)
    if(p.floors.length>1){
      const night=rehearsal(p,{from:'sleep',target:'path',guest:true,short:true})
      assert.deepEqual(night.legs.map(l=>l.room.name),['长辈房','玄关','客卫'])
      assert.ok(night.legs.every(l=>l.step.changed&&l.room.floor==='f1'))
      assert.doesNotMatch(night.panel(0),/run-cost|示例价|P\d+/)
    }
  }
})

test('逐个场景检查重点房间有真实动作，没有调整的房间不生成调整中字幕',()=>{
  for(const p of [makeDemo(),makeVilla()]){
    for(const source of [null,...scenes(p)])for(const goal of scenes(p)){
      const options={from:source?.id,target:goal.id,guest:true}
      const full=rehearsal(p,options)
      const cut=rehearsal(p,{...options,short:true})
      assert.equal(cut.total,full.total)
      assert.ok(cut.legs.length>0)
      if(full.changed){
        assert.ok(cut.legs.length<=3)
        assert.ok(cut.legs.every(l=>l.step.changed))
      }else assert.equal(cut.short,false)
      for(const [i,leg] of full.legs.entries()){
        if(leg.step.changed)continue
        const clock=timing(leg,0)
        for(const t of [.1,.49,.5,.55,.9]){
          const detail=filmText(full,i,clock.sample(t))
          assert.doesNotMatch(detail.head,/调整中/)
          assert.match(detail.detail,/保持原设定/)
        }
      }
    }
  }
})

test('设备重复或缺失时点号和位置都取首个有效条目，试演剔除原始图纸字段',()=>{
  const p=makeDemo()
  const first=p.devices[0]
  first.pointNo=10
  p.floors[0].planBase=p.rooms[0].privateNote='原始图纸'
  p.devices.push(null,{...first,u:.95,v:.95,pointNo:253})
  const run=rehearsal(p,{from:'home',target:'cinema',quote})
  const item=run.steps.flatMap(s=>s.items).find(d=>d.id===first.id)
  assert.deepEqual([item.u,item.v,item.point,item.ordinal],[first.u,first.v,'P10',null])
  assert.match(run.panel(1),/P10/)
  assert.doesNotMatch(run.panel(1),/P253/)
  assert.doesNotMatch(JSON.stringify(rehearsal(p,{target:'home',guest:true,quote})),/原始图纸|planSource|pointNo|pricing/)
})
