import assert from 'node:assert/strict'
import test from 'node:test'
import { Box3, Texture, Vector3 } from 'three'
import { makeDetail } from '../src/detail.js'
import { finishFor } from '../src/decor.js'
import { guestCopy, makeDemo, makeVilla } from '../src/model.js'

const demo = makeDemo(), villa = makeVilla()
const rooms = [...demo.rooms, ...villa.rooms.slice(-2)]
const titles = ['转角组合沙发', '三联餐吊灯', '备餐地柜', '双人床组合', '单人床组合', '木质书桌',
  '台盆浴室柜', '玄关收纳柜', '嵌石茶桌', '三足圆边几']

function objects(view) {
  const meshes = []
  view.scene.getObjectByName('detail').traverse(o => { if (o.isMesh) meshes.push(o) })
  return meshes
}

function inFrame(view, room) {
  const point = new Vector3()
  for (const obj of objects(view)) {
    const { min, max } = obj.geometry.boundingBox
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
      point.set(x, y, z).applyMatrix4(obj.matrixWorld).project(view.camera)
      assert.ok(Math.abs(point.x) < 1 && Math.abs(point.y) < 1 && Math.abs(point.z) < 1, room)
    }
  }
}

for (const scheme of ['atelier', 'noir', 'ink']) test(scheme + ' 九种空间与茶室能单独拆装，在横竖画幅均完整入镜', () => {
  for (const [i, room] of rooms.entries()) {
    const p = { ...(i < demo.rooms.length ? demo : villa), decor: { scheme } }
    const original = JSON.stringify(p)
    const view = makeDetail(p, room)
    const group = view.scene.getObjectByName('detail')
    assert.equal(view.title, titles[i])
    assert.equal(view.scene.background, null)
    assert.ok(view.parts.length >= 3 && view.parts.length <= 5)
    assert.deepEqual(group.children.map(o => o.name), view.parts.map(o => o.label))
    for (const { color } of view.parts) assert.match(color, /^#[\da-f]{6}$/i)
    for (const obj of objects(view)) {
      const { attributes, index } = obj.geometry
      for (const attr of Object.values(attributes)) {
        assert.equal(attr.count, attributes.position.count)
        assert.ok(attr.array.every(Number.isFinite))
      }
      if (index) assert.ok(index.array.every(n => n < attributes.position.count))
    }
    const map = view.scene.getObjectByName('contact-shadow').material.map.image.data
    assert.ok(map.some((value, i) => i % 4 === 3 && value === 0))
    assert.ok(map.some((value, i) => i % 4 === 3 && value >= 200))
    const closed = new Box3().setFromObject(group)
    const originals = objects(view).map(o => o.material)
    view.update({ width: 1360, height: 640, spread: 0 })
    inFrame(view, room.name)
    view.update({ width: 375, height: 590, spread: .54, yaw: 1.271, pitch: .412 })
    inFrame(view, room.name)
    view.update({ width: 320, height: 460, spread: 1, yaw: -2.918, pitch: -.173, white: true })
    inFrame(view, room.name)
    assert.ok(new Box3().setFromObject(group).max.y > closed.max.y)
    assert.ok(group.children.filter(o => o.position.length() > 0).length >= view.parts.length - 1)
    const white = objects(view).map(o => o.material)
    assert.equal(new Set(white).size, 1)
    assert.equal(white[0].map, null)
    view.update({ spread: -.1 })
    for (const [i, obj] of objects(view).entries()) assert.equal(obj.material, originals[i])
    assert.deepEqual(new Box3().setFromObject(group), closed)
    view.dispose()
    assert.equal(JSON.stringify(p), original)
  }
})

test('餐吊灯仅使用同房间设备，餐桌回退随房间尺寸和主题变化', () => {
  const room = demo.rooms[1]
  const unrelated = demo.devices.map(d => ({ ...d, roomId: 'other' }))
  const side = (room, devices, scheme, expected) => {
    const view = makeDetail({ ...demo, devices, decor: { scheme } }, room)
    assert.equal(view.title, expected)
    const size = new Box3().setFromObject(view.scene.getObjectByName('detail')).getSize(new Vector3())
    view.dispose()
    return size
  }
  const large = { ...room, w: 5, d: 5 }
  const small = side(room, unrelated, 'atelier', '双柱餐桌')
  assert.ok(side(large, [], 'atelier', '双柱餐桌').x > small.x)
  const round = side(large, [], 'ink', '圆形餐桌')
  assert.equal(round.x, round.z)
  const low = [{ roomId: room.id, kind: 'pendant', height: 2.15 }]
  const lower = side({ ...room, w: 1.25 }, low, 'ink', '三联餐吊灯')
  const upper = side(large, demo.devices, 'noir', '三联餐吊灯')
  assert.ok(upper.x > lower.x && upper.y > lower.y)
})

test('客户副本保留单间配色，档案中相同的靠枕颜色不会改变几何', () => {
  const room = demo.rooms[0]
  const p = guestCopy(demo)
  p.decor = { scheme: 'noir', auto: 'ink', rooms: { [room.id]: 'source' } }
  p.palette.accent = '#026850'
  const a = makeDetail(p, room)
  p.palette.rug = p.palette.accent
  const b = makeDetail(p, room)
  assert.ok(b.parts.some(part => part.color === finishFor(p, room).accent))
  assert.ok(objects(b).some(obj => obj.material.color.getHexString() === '026850'))
  assert.deepEqual(objects(a).map(o => o.geometry.attributes.position.array), objects(b).map(o => o.geometry.attributes.position.array))
  a.dispose()
  b.dispose()
})

test('无效房间尺寸被拒绝，隐藏画布不破坏机位，缩放和拆解限制有效', () => {
  const room = rooms[5]
  for (const n of [undefined, 0, -1, Infinity, NaN, '3']) {
    assert.throws(() => makeDetail(demo, { ...room, w: n }), TypeError)
    assert.throws(() => makeDetail(demo, { ...room, d: n }), TypeError)
  }
  const view = makeDetail(demo, room)
  const projection = view.camera.projectionMatrix.clone()
  for (const patch of [{ width: 0 }, { height: 0 }, { spread: NaN }, { yaw: Infinity }, { zoom: -Infinity }]) {
    view.update(patch)
    assert.deepEqual(view.camera.projectionMatrix, projection)
  }
  view.update({ zoom: 2 })
  assert.equal(view.camera.projectionMatrix.elements[0], projection.elements[0] * 2)
  view.update({ spread: 1 })
  const opened = new Box3().setFromObject(view.scene)
  view.update({ spread: 99 })
  assert.deepEqual(new Box3().setFromObject(view.scene), opened)
  view.dispose()
})

test('白模状态也回收原始材质、贴图和几何体，重复释放不触及外部环境贴图', () => {
  const view = makeDetail(demo, rooms[0])
  const environment = new Texture()
  view.scene.environment = environment
  const disposed = new Map()
  function track(item) {
    if (!item || disposed.has(item)) return
    disposed.set(item, 0)
    item.addEventListener('dispose', () => disposed.set(item, disposed.get(item) + 1))
  }
  view.scene.traverse(o => {
    track(o.geometry)
    track(o.material)
    track(o.customDepthMaterial)
    track(o.material?.map)
  })
  view.update({ white: true })
  track(objects(view)[0].material)
  track(environment)
  view.dispose()
  view.update({ spread: 1 })
  view.dispose()
  assert.equal(view.scene.children.length, 0)
  for (const [item, count] of disposed) assert.equal(count, item === environment ? 0 : 1)
})
