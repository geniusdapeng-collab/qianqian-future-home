import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {makeDemo,makeVilla,scenes,guestCopy} from '../src/model.js'
import {story} from '../src/story.js'
import clips from '../assets/narration.json' with {type:'json'}

test('原声包与索引配套，分段连续且每句非空',async()=>{
  for(const [ext,hash] of Object.entries({
    mp3:'7b1d08ed8cfde4bc82e1663089480de43c71ec7c5354ea70bd734718fb52c2d0',
    json:'e790f32a0a173ab527354416c768a0499da470fb6fce909301ad6d29b9855afa'
  })){
    const bytes=await readFile(new URL('../assets/narration.'+ext,import.meta.url))
    assert.equal(createHash('sha256').update(bytes).digest('hex'),hash)
  }
  let end=0
  for(const clip of Object.values(clips)){
    assert.ok(clip.text.trim().length>0&&clip.seconds>0)
    assert.ok(Math.abs(end-clip.start)<.00001)
    end=clip.start+clip.seconds
  }
  assert.equal(end,157.192375)
})

for(const p of [makeDemo(),makeVilla()]){
  test(p.title+' 的各场景覆盖每一个目标且不重复，不改写原案，离线版步骤相同',()=>{
    const original=structuredClone(p)
    const guest=guestCopy(p)
    for(const s of scenes(p)){
      const steps=story(p,s)
      const actions=steps.flatMap(step=>step.actions)
      assert.equal(steps[0].key,s.id)
      assert.equal(steps.at(-1).label,'联动完成')
      assert.ok(steps.some(t=>t.actions.length&&t.clip),s.name)
      assert.equal(actions.length,s.actions.length)
      assert.deepEqual(new Map(actions.map(a=>[a.id,a.value])),new Map(s.actions.map(a=>[a.id,a.value])))
      assert.deepEqual(story(guest,scenes(guest).find(a=>a.id===s.id)),steps)
      for(const t of steps){
        assert.ok(t.seconds>0&&t.text)
        assert.ok(t.roomIds.length)
        for(const a of t.actions)assert.ok(t.roomIds.includes(p.devices.find(d=>d.id===a.id).roomId))
        if(t.clip){
          assert.ok(t.clip.seconds<=t.seconds)
          assert.equal(t.text,t.clip.text)
        }
      }
    }
    assert.deepEqual(p,original)
  })
}

test('没有对应设备时不播报电视或窗帘动作，零亮度不说灯亮了',()=>{
  const p=makeDemo()
  p.devices=p.devices.filter(d=>!['tv','speaker','curtain'].includes(d.kind))
  p.comfort.soft=false
  p.comfort.brightness=0
  const cinema=story(p,scenes(p).find(s=>s.id==='cinema'))
  assert.ok(!cinema.some(t=>['cinemaTV','cinemaEnd','sleepCurtain','curtainClose'].includes(t.key)))
  const home=story(p,scenes(p)[0])
  assert.ok(!home.some(t=>['homeEntry','homeLiving','homeDining','kitchenLight'].includes(t.key)))
})

test('三层影音室先关帘再亮屏，离家播报与门锁状态对应',()=>{
  const p=makeVilla()
  const steps=story(p,scenes(p).find(s=>s.id==='cinema'))
  const index=steps.findIndex(t=>t.key==='cinemaTV')
  assert.ok(index>0)
  assert.deepEqual(steps[index].roomIds,['f3r0'])
  assert.equal(steps[index-1].label,'准备观影')
  assert.ok(steps[index].actions.some(a=>a.id==='df3r0_tv'&&a.value===1))
  const lock=story(p,scenes(p).find(s=>s.id==='away')).find(t=>t.key==='awayLock')
  assert.ok(lock.actions.some(a=>a.id.endsWith('_lock')&&a.value===1))
})

test('自定义动作只影响选定设备，重复取最后，已删除或空场景不产生步骤',()=>{
  const p=makeVilla()
  const base={name:'跨楼层 <联动>',hour:21,id:'other'}
  const first={id:p.devices[0].id,value:0}
  const last={id:p.devices.at(-1).id,value:1}
  const missing={id:'deleted',value:0}
  const steps=story(p,{...base,actions:[{...first,value:60},last,first,missing]})
  assert.deepEqual(steps.flatMap(t=>t.actions),[first,last])
  assert.equal(steps[0].key,'custom')
  assert.equal(steps[0].roomIds.length,2)
  assert.deepEqual(story(p,{...base,actions:[]}),[])
  assert.deepEqual(story(p,{...base,actions:[missing]}),[])
})
