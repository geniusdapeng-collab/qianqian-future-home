import assert from 'node:assert/strict'
import test from 'node:test'
import { Box3, Group, Triangle, Vector3 } from 'three'
import { furnish } from '../src/furnish.js'
import { ceilingFixture } from '../src/ceiling.js'

const types = ['living', 'dining', 'kitchen', 'bedroom', 'kids', 'study', 'bath', 'entry', 'balcony']
const schemes = ['atelier', 'noir', 'ink']
const sizes = [[1.25, 1.25], [9, 1.25], [1.25, 9], [3.5, 5.2], [5.1, 4.3], [32, 32]]

for (const scheme of schemes) test(scheme + ' 九类软装适配小户型、长宽互换、普通与大空间，网格不穿墙', () => {
  for (const type of types) for (const [w, d] of sizes) {
    const group = new Group()
    const assembly = furnish(group, { type, w, d }, { scheme })
    group.updateMatrixWorld(true)
    const label = [type, w, d].join(' ')
    const tv = group.getObjectByName('tv')
    assert.equal(Boolean(tv), type === 'living', label)
    assert.equal(assembly.children.length, tv || type === 'dining' ? 3 : 2, label)
    if (type === 'dining') {
      const glass = assembly.getObjectByName('stemware')
      assert.equal(glass.material.transparent, true)
      assert.equal(glass.material.depthWrite, false)
      assert.ok(new Box3().setFromObject(assembly.getObjectByName('furniture')).containsBox(new Box3().setFromObject(glass)), label)
    }
    const furniture = group.getObjectByName('furniture')
    const { index, attributes } = furniture.geometry
    for (const attribute of Object.values(attributes)) {
      assert.ok(attribute.array.every(Number.isFinite), label)
      assert.equal(attribute.count, attributes.position.count, label)
    }
    assert.equal(index.count % 3, 0, label)
    assert.ok(index.array.every(i => i < attributes.position.count), label)
    const { min, max } = new Box3().setFromObject(furniture)
    assert.ok(min.y >= -.001 && max.y < 2.7, label)
    assert.ok(Math.min(w / 2 + min.x, w / 2 - max.x, d / 2 + min.z, d / 2 - max.z) >= .16, label)
    if (tv) {
      assert.ok(new Box3(min, max).containsBox(new Box3().setFromObject(tv)), label)
    }
    const shadow = group.getObjectByName('contact-shadow')
    assert.equal(shadow.material.depthWrite, false)
    const pixels = shadow.material.map.image.data
    assert.ok(pixels.some((v, i) => i % 4 === 3 && v > 0))
    assert.ok(pixels.some((v, i) => i % 4 === 3 && v === 0))
  }
})

test('狭长玄关横向和纵向均保留中线通道和两侧入口', () => {
  for (const [w, d] of [[9, 1.45], [1.45, 9]]) {
    const group = new Group()
    const assembly = furnish(group, { type: 'entry', w, d })
    group.updateMatrixWorld(true)
    const furniture = assembly.getObjectByName('furniture')
    const { position } = furniture.geometry.attributes
    const point = new Vector3()
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(furniture.matrixWorld)
      if (point.y <= .04) continue // low runner
      const [long, short] = w > d ? [point.x, point.z] : [point.z, point.x]
      assert.ok(Math.abs(long) < .8)
      assert.ok(Math.abs(short) > .16)
    }
  }
})

function checkDoorClearance(room, doors, scheme) {
  const assembly = furnish(new Group(), room, { scheme })
  assembly.updateMatrixWorld(true)
  const mesh = assembly.getObjectByName('furniture')
  const { index, attributes } = mesh.geometry
  const triangle = new Triangle()
  const corners = [triangle.a, triangle.b, triangle.c]
  for (let i = 0; i < index.count; i += 3) {
    corners.forEach((v, j) => {
      v.fromBufferAttribute(attributes.position, index.getX(i + j)).applyMatrix4(mesh.matrixWorld)
    })
    for (const door of doors) assert.ok(!door.intersectsTriangle(triangle), scheme + ' ' + room.type + ' ' + i)
  }
}

test('样板厨房的柜体和冰箱给北侧玄关门及西侧餐厅门让出空间', () => {
  const room = { type: 'kitchen', w: 3.4, d: 4.35 }
  const front = new Box3(new Vector3(.37, .05, -2.175), new Vector3(1.33, 2, -1.3))
  const side = new Box3(new Vector3(-1.7, .05, .608), new Vector3(-.826, 2, 1.567))
  for (const scheme of schemes) checkDoorClearance(room, [front, side], scheme)
})

test('别墅八人餐厅给北侧的厨房及客卫两樘门让出一米进深', () => {
  const room = { type: 'dining', w: 5, d: 5 }
  const west = new Box3(new Vector3(-2.235, .05, -2.5), new Vector3(-1.265, 2, -1.5))
  const east = new Box3(new Vector3(1.14, .05, -2.5), new Vector3(2.11, 2, -1.5))
  for (const scheme of schemes) checkDoorClearance(room, [west, east], scheme)
})

test('别墅餐厅按面积从六席升级到八席，杯具保持单次批量绘制', () => {
  for (const scheme of schemes) {
    const count = (w, d) => {
      const group = furnish(new Group(), { type: 'dining', w, d }, { scheme })
      const glass = group.children.filter(mesh => mesh.name === 'stemware')
      assert.equal(glass.length, 1)
      return glass[0].geometry.index.count
    }
    const six = count(3.9, 4.35), eight = count(5, 5)
    assert.ok(six > 0)
    assert.equal(six * 8, eight * 6)
    assert.equal(count(3.7, 8), six)
  }
})

test('三套风格分别改变客餐卧的实体形状，同套换色保留几何、位置和设备锚点', () => {
  const rooms = [{ type: 'living', w: 7, d: 5 }, { type: 'dining', w: 5, d: 5 }, { type: 'bedroom', w: 4.5, d: 5 }]
  const custom = { wood: '#cce1d2', fabric: '#ffe4de', accent: '#920750', stone: '#756932', rug: '#92796e', metal: '#dfc370' }
  for (const room of rooms) {
    const variants = []
    for (const scheme of schemes) {
      const a = furnish(new Group(), room, { scheme })
      const b = furnish(new Group(), room, { scheme, ...custom })
      const ga = a.getObjectByName('furniture').geometry, gb = b.getObjectByName('furniture').geometry
      assert.deepEqual(a.scale, b.scale)
      assert.deepEqual(a.rotation.toArray(), b.rotation.toArray())
      assert.deepEqual(a.getObjectByName('tv')?.position, b.getObjectByName('tv')?.position)
      assert.deepEqual(ga.index.array, gb.index.array)
      assert.deepEqual(ga.attributes.position.array, gb.attributes.position.array)
      assert.notDeepEqual(ga.attributes.color.array, gb.attributes.color.array)
      for (const other of variants) assert.notDeepEqual(ga.attributes.position.array, other)
      variants.push(ga.attributes.position.array)
    }
  }
})

test('别墅茶室与书房同类型但布置不同，露台两端增加躺椅且不穿墙', () => {
  const room = { type: 'study', w: 4, d: 5 }
  const terrace = { type: 'balcony', w: 10, d: 2 }
  const door = new Box3(new Vector3(-.985, .05, -1), new Vector3(-.015, 2, -.208))
  for (const scheme of schemes) {
    const layout = (name) => furnish(new Group(), { ...room, name }, { scheme }).getObjectByName('furniture').geometry.attributes.position
    assert.notDeepEqual(layout('茶室').array, layout('书房').array)
    checkDoorClearance(terrace, [door], scheme)
    const deck = furnish(new Group(), terrace, { scheme })
    deck.updateMatrixWorld(true)
    const { min, max } = new Box3().setFromObject(deck.getObjectByName('furniture'))
    assert.ok(min.x > -4.84 && min.x < -4.2 && max.x > 4.2 && max.x < 4.84)
    assert.ok(min.z > -.84 && max.z < .84)
  }
})

test('材质变化不改变家具位置，两户电视和材质状态互不影响', () => {
  const room = Object.freeze({ type: 'living', w: 5.9, d: 4.75 })
  const a = furnish(new Group(), room, { accent: '#995544' })
  const b = furnish(new Group(), room, { accent: '#778866' })
  const first = a.getObjectByName('furniture').geometry.attributes
  const second = b.getObjectByName('furniture').geometry.attributes
  assert.deepEqual(first.position.array, second.position.array)
  assert.notDeepEqual(first.color.array, second.color.array)
  const tv = a.getObjectByName('tv')
  tv.material.emissive.set('#42628c')
  assert.equal(b.getObjectByName('tv').material.emissive.getHex(), 0)
  assert.notEqual(a.getObjectByName('furniture').material, b.getObjectByName('furniture').material)
})

test('拒绝无效尺寸和容器，错误不污染场景', () => {
  const group = new Group()
  for (const n of [undefined, null, 0, -1, Infinity, NaN, '3']) {
    for (const [w, d] of [[n, 2], [2, n]]) {
      assert.throws(() => furnish(group, { type: 'living', w, d }), TypeError)
    }
  }
  assert.throws(() => furnish(null, { w: 3, d: 3 }), TypeError)
  assert.equal(group.children.length, 0)
})

test('天花设备按点位、标高安装，切换天花、普通和聚焦视角，边角光斑不穿墙', () => {
  const room = { w: 4.5, d: 3.6 }
  for (const kind of ['light', 'spot', 'pendant', 'sensor', 'smoke']) {
    const group = new Group()
    const device = { id: 'fixture', kind, u: .91, v: .11, height: 3.35 }
    const update = ceilingFixture(group, room, device)
    const mount = group.getObjectByName('ceiling-' + kind)
    assert.equal(mount.userData.deviceId, device.id)
    assert.deepEqual(mount.position.toArray(), [room.w * (device.u - .5), device.height, room.d * (device.v - .5)])
    const state = { value: d => d.id === device.id ? 100 : 0, daylight: 0 }
    update(state)
    assert.equal(mount.visible, kind === 'pendant')
    update({ ...state, top: true })
    assert.equal(mount.visible, false)
    for (const flag of ['ceiling', 'focus', 'points']) {
      update({ ...state, [flag]: true })
      assert.equal(mount.visible, true)
    }
    group.traverse(child => assert.ok(!child.isPointLight))
    const pool = group.getObjectByName('light-pool')
    if (kind === 'sensor' || kind === 'smoke') {
      assert.equal(pool, undefined)
      const led = mount.children.find(c => c.material?.isMeshBasicMaterial)
      const onColour = led.material.color.getHex()
      update({ ...state, value: () => 0 })
      assert.notEqual(led.material.color.getHex(), onColour)
    } else {
      const bounds = new Box3().setFromObject(pool)
      assert.ok(bounds.max.x <= room.w / 2 + .0001 && bounds.min.x >= -room.w / 2 - .0001)
      assert.ok(bounds.max.z <= room.d / 2 + .0001 && bounds.min.z >= -room.d / 2 - .0001)
      const night = pool.material.opacity
      update({ ...state, daylight: 1 })
      assert.ok(pool.material.opacity < night && pool.material.opacity > 0)
      update({ ...state, value: () => 0 })
      assert.equal(pool.visible, false)
    }
  }
})

test('多盏灯渐变叠加后关灯，家具色值准确复原', () => {
  const room = { type: 'dining', w: 3.6, d: 3.9 }
  const group = new Group()
  group.position.set(15, 3, -20)
  group.userData.warm = false
  furnish(group, room)
  const rgb = group.getObjectByName('furniture').geometry.attributes.color.array
  const initial = rgb.slice()
  const lights = ['pendant', 'spot', 'light'].map(kind =>
    ceilingFixture(group, room, { id: kind, kind, u: .5, v: .5, height: 2.8 }))
  for (const brightness of [100, 67, 32, 5, 0]) {
    for (const light of lights) light({ value: () => brightness, daylight: .2 })
    if (brightness) assert.notDeepEqual(rgb, initial)
  }
  assert.deepEqual(rgb, initial)
})

test('天花设备输入错误时不写入无效对象', () => {
  const group = new Group()
  const device = { kind: 'light', u: .5, v: .5, height: 2.8 }
  for (const patch of [{ kind: 'leak' }, { height: NaN }, { height: 0 }, { u: 1.1 }, { v: -.5 }]) {
    assert.throws(() => ceilingFixture(group, { w: 3, d: 4 }, { ...device, ...patch }), TypeError)
  }
  assert.equal(group.children.length, 0)
})
