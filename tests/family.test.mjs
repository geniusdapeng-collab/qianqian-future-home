import test from 'node:test'
import assert from 'node:assert/strict'
import {newMember,suggestedFamily,familyDay,profileCopy,familyCopy,playDay,playMember} from '../src/family.js'
import {makeDemo,makeVilla,guestCopy,scenes,apply,adjustable,validSetting} from '../src/model.js'
import {scenario} from '../src/scenario.js'
import {customerHtml} from '../src/pack.js'

const scene=(p,id)=>scenes(p).find(s=>s.id===id)
const values=(p,id)=>Object.fromEntries(scene(p,id).actions.map(a=>[a.id,a.value]))
const player=({project,from,target})=>scenario(project,{from,target})
const names=(p,members)=>familyDay(p,members).moments.map(m=>m.name)

test('档案建议按入住人数、家庭需求、楼层和房间选择，可继续添加或单独调整',()=>{
  const p=makeDemo()
  const initial=structuredClone(p)
  const people=suggestedFamily(p)
  assert.deepEqual(people.map(m=>m.role),['爸爸','妈妈','孩子'])
  assert.deepEqual(people.map(m=>m.roomId),['bedroom','bedroom','kids'])
  assert.deepEqual(people.map(m=>m.ac),[25,25,25])
  assert.ok(people.every(m=>m.night>0))
  const second=newMember(p,'孩子',people)
  assert.equal(second.name,'孩子 2')
  assert.deepEqual(p,initial)
  const villa=makeVilla()
  const family=suggestedFamily(villa)
  assert.deepEqual(family.map(m=>m.roomId),['f2r0','f2r0','f2r1','f1r2'])
  assert.equal(family[3].ac,24)
  assert.equal(family[3].night,16)
  villa.needs='不要起夜灯'
  assert.equal(newMember(villa,'长辈').night,0)
  p.profile='一人居住，无孩子'
  assert.equal(suggestedFamily(p).length,1)
  assert.equal(suggestedFamily(p)[0].role,'家人')
})

test('单人预演只触达所在房间支持的设备，百分比为零和空调关闭都有效',()=>{
  const p=makeDemo()
  const initial=structuredClone(p)
  const m={...newMember(p,'孩子'),light:0,curtain:38,night:5,ac:0}
  const wake=playMember(p,m,'morning')
  assert.deepEqual(values(wake.project,wake.target),{dkids_light:0,dkids_curtain:38,dkids_ac:0,dkids_night:0})
  const bed=playMember(p,m,'sleep')
  assert.deepEqual(values(bed.project,bed.target),{dkids_light:0,dkids_curtain:0,dkids_ac:0,dkids_night:5})
  const night=playMember(p,m,'night')
  assert.deepEqual(values(night.project,night.target),{dkids_night:5})
  assert.equal(player(night).changed,1)
  for(const request of [wake,bed,night]){
    assert.equal(request.roomId,'kids')
    const trial=player(request)
    assert.deepEqual(trial.steps.map(s=>s.roomId),['kids'])
    for(const d of p.devices.filter(d=>d.roomId!=='kids'))assert.equal(trial.at(0,1).value(d),d.value)
  }
  assert.throws(()=>playMember(p,{...m,night:0},'night'),/起夜亮度/)
  assert.throws(()=>playMember(p,m,'home'),/请选择/)
  assert.deepEqual(p,initial)
})

test('同室晚起、早睡优先，保守采光，空调按同住设置处理，跨午夜列作次日',()=>{
  const p=makeDemo()
  const dad={...newMember(p,'爸爸'),wake:'06:05',bed:'01:15',light:75,curtain:100,ac:23,night:12}
  const mum={...newMember(p,'妈妈'),wake:'08:12',bed:'00:25',light:33,curtain:50,ac:26,night:0}
  const people=[dad,mum]
  const {moments,notes}=familyDay(p,people)
  assert.equal(moments[0].clock,'08:12')
  assert.equal(moments.at(-1).clock,'次日 00:25')
  assert.match(notes.join(''),/同室/)
  const copy=familyCopy(p,people)
  assert.deepEqual(values(copy,moments[0].target),{dbedroom_light:33,dbedroom_curtain:50,dbedroom_ac:25,dbedroom_night:0})
  assert.deepEqual(values(copy,moments.at(-1).target),{dbedroom_light:0,dbedroom_curtain:0,dbedroom_ac:25,dbedroom_night:0})
  assert.equal(values(familyCopy(p,[{...mum,ac:0},dad]),moments[0].target).dbedroom_ac,0)
  assert.throws(()=>familyDay(p,[{...mum,wake:'08:00',bed:'16:00'},{...dad,wake:'17:00'}]),/清醒时段/)
})

test('多人早餐、居家办公与观影按资料和在场设备编排，公区遵循原预设且不触达卧室或安防',()=>{
  const p=makeDemo()
  const family=suggestedFamily(p)
  const one=names(p,[family[0]])
  assert.ok(!one.includes('早餐')&&one.includes('晚餐'))
  const many=names(p,family)
  for(const key of ['早餐','离家','回家','客厅观影','家庭晚餐','睡眠'])assert.ok(many.includes(key))
  p.needs='在家办公。不要观影。'
  const work=names(p,family)
  assert.ok(work.includes('居家办公')&&!work.includes('离家')&&!work.includes('客厅观影'))
  p.needs='希望客厅观影。'
  p.overrides=[{scene:'cinema',id:'dliving_light',value:19}]
  const {custom,moments}=familyDay(p,family)
  for(const m of moments){
    const target=custom.find(s=>s.id===m.target)
    assert.ok(target.actions.length)
    for(const a of target.actions){
      const d=p.devices.find(d=>d.id===a.id)
      assert.ok(adjustable(d.kind)&&validSetting(d.kind,a.value))
      if(!['晨起','睡眠'].includes(m.name))assert.ok(!family.some(person=>person.roomId===d.roomId))
    }
  }
  const cinema=moments.find(m=>m.name==='客厅观影')
  assert.equal(values({...p,custom},cinema.target).dliving_light,19)
  p.devices=p.devices.filter(d=>d.kind!=='tv')
  assert.ok(!names(p,family).includes('客厅观影'))
  assert.ok(!names(p,[{...family[0],wake:'19:45',bed:'02:15'}]).includes('离家'))
})

for(const p of [makeDemo(),makeVilla()]){
  test(p.title+'逐段跳转和连续试演完全一致，后续场景尊重已入睡房间',()=>{
    const before=structuredClone(p)
    const family=suggestedFamily(p)
    const {project,from,target,sequence}=playDay(p,family)
    assert.equal(from,sequence[0].from)
    assert.equal(target,sequence[0].target)
    const cumulative=structuredClone(project)
    apply(cumulative,scene(project,from))
    const asleep=new Set()
    for(const [i,part] of sequence.entries()){
      const direct=playDay(p,family,i)
      assert.deepEqual({target:direct.target,from:direct.from,label:direct.label,roomId:direct.roomId},part)
      const trial=player(direct)
      assert.ok(trial.steps.length&&trial.total)
      assert.deepEqual(cumulative.devices.map(d=>d.value),p.devices.map(trial.at(0,0).value))
      const action=scene(project,part.target)
      for(const a of action.actions)assert.ok(!asleep.has(a.id))
      if(part.label.includes('睡眠'))action.actions.forEach(a=>asleep.add(a.id))
      apply(cumulative,action)
      assert.deepEqual(cumulative.devices.map(d=>d.value),p.devices.map(trial.at(999,1).value))
    }
    assert.deepEqual(p,before)
    assert.throws(()=>playDay(p,family,sequence.length),/时段/)
  })
}

test('保存档案只带独立成员副本，另存不覆盖原档、不重复生成、不泄漏准确作息和私人称呼',()=>{
  const p=makeVilla()
  const before=structuredClone(p)
  const people=suggestedFamily(p)
  people[0].name='  <小星 & "Q">  '
  people[0].wake='07:48'
  const archive=profileCopy(p,people)
  const {household,...same}=archive
  assert.equal(household[0].name,'<小星 & "Q">')
  assert.deepEqual(same,before)
  household[0].name='修改副本'
  assert.notEqual(people[0].name,'修改副本')
  const copy=familyCopy(p,people)
  assert.deepEqual(copy.devices,p.devices)
  assert.deepEqual(copy.custom[0],p.custom[0])
  const again=familyCopy(copy,people)
  assert.deepEqual(again,copy)
  assert.doesNotMatch(JSON.stringify(copy.custom),/小星|07:48|联动前/)
  const guest=guestCopy(copy)
  const html=customerHtml('<!--CUSTOMER-->',copy)
  assert.doesNotMatch(html,/小星|07:48|household|familyDay|roomType|联动前/)
  assert.deepEqual(guest.custom.length,copy.custom.length)
  for(const s of guest.custom)assert.deepEqual(values(guest,s.id),values(copy,s.id))
  copy.devices[0].value=0
  copy.custom[0].actions[0].value=99
  copy.household[0].name='改动'
  assert.deepEqual(p,before)
})

test('空档、设备缺失、房间改用途和异常字段可安全退出，不伪造设备',()=>{
  const p=makeDemo()
  const m=newMember(p,'爸爸')
  assert.deepEqual(familyDay(p,[]).moments,[])
  assert.deepEqual(profileCopy(p,[]).household,[])
  for(const bad of [{name:'  '},{wake:'7:00'},{bed:'24:00'},{bed:m.wake},{light:101},{night:-1},{curtain:0.5},{ac:15},{ac:31},{roomId:'gone'},{roomType:'study'}]){
    assert.throws(()=>familyDay(p,[{...m,...bad}]),/第 1 位/)
  }
  assert.throws(()=>profileCopy(p,[m,{...m,name:' 爸爸 '}]),/重复/)
  assert.throws(()=>newMember(p,'__proto__'),/成员类型/)
  p.devices=p.devices.filter(d=>d.roomId!==m.roomId)
  assert.deepEqual(familyDay(p,[m]).moments,[])
  assert.throws(()=>playMember(p,m,'morning'),/没有/)
  assert.throws(()=>familyCopy(p,[m]),/配置/)
  p.devices=[]
  assert.throws(()=>playDay(p,[m]),/配置/)
})

test('最大成员数、200 台设备、重复场景名、同名房间和同一分钟的时段保持独立',()=>{
  const p=makeVilla()
  const people=[]
  for(let i=0;i<24;i++)people.push(newMember(p,'家人',people))
  assert.equal(new Set(people.map(m=>m.name)).size,24)
  assert.throws(()=>newMember(p,'家人',people),/24/)
  assert.throws(()=>familyDay(p,[...people,people[0]]),/24/)
  p.rooms.forEach(r=>{r.name='同名'})
  p.custom.push({...p.custom[0],id:'day-3',name:'01 · 晨起'})
  p.devices=Array.from({length:200},(_,i)=>({id:'d'+i,roomId:p.rooms[i%p.rooms.length].id,kind:'light',value:18}))
  const plan=familyDay(p,people)
  const copy=familyCopy(p,people)
  assert.equal(new Set(copy.custom.map(s=>s.id)).size,copy.custom.length)
  assert.equal(new Set(copy.custom.map(s=>s.name)).size,copy.custom.length)
  const wake=plan.moments.filter(m=>m.name==='晨起')
  assert.equal(wake.length,3)
  assert.equal(new Set(wake.map(m=>m.roomId)).size,3)
  assert.ok(wake.every(m=>m.clock==='07:30'))
  assert.ok(wake.some(m=>m.place.startsWith('一层'))&&wake.some(m=>m.place.startsWith('二层')))
})

test('非典型作息匹配已有环境光档位，准确时刻仅在门店时段中可见',()=>{
  const p=makeDemo()
  const m={...newMember(p,'家人'),wake:'13:17',bed:'02:28'}
  const request=playDay(p,[m])
  assert.equal(request.label,'一家人的一天')
  assert.equal(request.sequence[0].label,'13:17 晨起')
  assert.equal(request.sequence.at(-1).label,'次日 02:28 睡眠')
  assert.equal(scene(request.project,request.target).hour,12)
  assert.equal(scene(request.project,request.sequence.at(-1).target).hour,23)
  const single=playMember(p,m,'morning')
  assert.equal(scene(single.project,single.target).hour,12)
  const copy=familyCopy(p,[m])
  assert.doesNotMatch(JSON.stringify(guestCopy(copy)),/13:17|02:28|次日/)
})
