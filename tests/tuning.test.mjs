import {test} from 'node:test'
import assert from 'node:assert/strict'
import {apply,configure,guestCopy,makeDemo,makeVilla,sceneOverrides,scenes} from '../src/model.js'
import {customerHtml} from '../src/pack.js'
import {settingsDraft,newVersion} from '../src/tuning.js'
import {scenario} from '../src/scenario.js'
import {totals} from '../src/pricing.js'
import {catalog} from '../src/model.js'

const goal=(p,scene,id)=>scenes(p).find(s=>s.id===scene).actions.find(a=>a.id===id)?.value
const lamp='dliving_light'

test('现场修改只改变指定场景，重播、另存、客户网页及下一场起点使用同一设定',()=>{
  const p=makeDemo()
  const snapshot=structuredClone(p)
  const edit=settingsDraft(p)
  edit.set('cinema',lamp,36)
  edit.set('cinema','dliving_ac',22)
  edit.set('cinema','dliving_curtain',64)
  edit.set('cinema','dliving_spot',0)
  assert.equal(edit.count,4)
  const copy=newVersion(edit.version('cinema'),'  客厅调整版  ')
  assert.equal(copy.title,'客厅调整版')
  assert.equal(copy.revision,0)
  assert.notEqual(copy.id,p.id)
  assert.deepEqual(p,snapshot)
  const quote=project=>totals(project,catalog).totalCents
  assert.equal(quote(copy),quote(p))
  for(const next of [copy,guestCopy(copy),configure(structuredClone(copy),copy)]){
    assert.equal(goal(next,'home',lamp),80)
    const dest=scenario(next,{from:'home',target:'cinema'})
    const first=scenario(next,{from:'cinema',target:'morning'})
    for(const {id,value} of next.overrides){
      assert.equal(dest.at(999,1).value({id}),value)
      assert.equal(first.at(0,0).value({id}),value)
      assert.equal(next.devices.find(d=>d.id===id).value,value)
    }
  }
})

test('原先已调过的副本可以逐项恢复，包括零值和只操作一台设备的自定义场景',()=>{
  const p=makeVilla()
  const night=p.devices.find(d=>d.kind==='night')
  p.overrides=[{scene:'sleep',id:night.id,value:0}]
  p.custom[0].familyDay=true
  const a=settingsDraft(p)
  a.set('sleep',night.id,66)
  a.set('path',night.id,11)
  assert.equal(a.count,2)
  a.set('sleep',night.id,0)
  assert.equal(a.count,1)
  const v=a.version('path')
  assert.equal(goal(v,'sleep',night.id),0)
  assert.equal(goal(v,'path',night.id),11)
  assert.equal(v.custom[0].familyDay,undefined)
  assert.ok(p.custom[0].familyDay)
  apply(v,scenes(v)[0])
  assert.equal(goal(p,'path',night.id),20)
  a.set('path',night.id,20)
  assert.equal(a.count,0)
  assert.equal(a.draft.custom[0].familyDay,true)
  assert.throws(()=>a.version('path'),/先调整/)
})

test('错误、无权限设备、房间重建和非法调节不会生成幽灵动作',()=>{
  const p=makeDemo()
  const a=settingsDraft(p)
  for(const args of [['home',lamp,101],['home',lamp,12.5],['home','dliving_ac',15],['home','dliving_ac',31],
    ['home','dliving_tv',2],['home','dentry_lock',0],['bad',lamp,30],['home','',30]]){
    assert.throws(()=>a.set(...args))
  }
  assert.equal(a.count,0)
  a.set('home','dliving_ac',0)
  a.set('home',lamp,100)
  a.set('cinema','dliving_ac',16)
  a.set('sleep','dliving_ac',30)
  const draft=a.version('home')
  draft.rooms.find(r=>r.id==='living').type='study'
  configure(draft,p)
  assert.deepEqual(draft.overrides,[])
  for(const name of ['  ','字'.repeat(41)])assert.throws(()=>newVersion(p,name))
})

test('版本与客户隐私隔离，过滤失效设置、非数值、重复、标记与注入文本',()=>{
  const p=makeDemo()
  const privateTag='家人私密内容'
  p.commission={records:[{note:privateTag}]}
  p.household=[{name:privateTag}]
  p.updated=10
  p.overrides=[null,{scene:'home',id:lamp,value:0,note:privateTag},
    {scene:'home',id:lamp,value:17,note:privateTag},{scene:'home',id:lamp,value:'99'},
    {scene:'home',id:'missing',value:1},{scene:privateTag,id:lamp,value:99},
    {scene:'away',id:'dentry_lock',value:0}]
  assert.deepEqual(sceneOverrides(p),[{scene:'home',id:lamp,value:17}])
  const html=customerHtml('<!--CUSTOMER-->',p)
  assert.doesNotMatch(html,/家人私密内容|household|commission|readings|pricing|pointNo/)
  const copy=newVersion(p,'<家庭版>')
  assert.equal(copy.commission,undefined)
  assert.equal(copy.updated,undefined)
  copy.household[0].name='别名'
  assert.equal(p.household[0].name,privateTag)
  assert.equal(p.commission.records[0].note,privateTag)
})
