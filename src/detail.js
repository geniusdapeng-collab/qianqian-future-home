import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { finishFor } from './decor.js'
import { clamp } from './model.js'

const { PI, cos, sin, abs, min, max, exp } = Math
const tau = 2 * PI, sides = [-1, 1]
const ivory = '#fcfaf4', charcoal = '#393432'
const shade = (color, scale) => '#' + new T.Color(color).multiplyScalar(scale).getHexString()
const polar = (v, power) => Math.sign(v) * abs(v) ** power

// The same deterministic, linear greyscale map tints the finish and supplies
// its relief. Only byte data is reusable; GPU objects belong to a single view.
const grains = new Map()
function pattern(kind) {
  const size = 256
  if (!grains.has(kind)) {
    let seed = 137
    const data = new Uint8ClampedArray(size * size * 4)
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const a = tau * x / size, b = tau * y / size
      const noise = (seed = seed * 16807 % 2147483647) / 2147483647 - .5
      let luma = 255, alpha = 255
      if (kind === 'oak') {
        const bend = b + .052 * sin(a + 2 * b) + .012 * sin(3 * a - b) + .018 * sin(5 * b)
        luma = 205 + 18 * cos(11 * bend) + 14 * sin(29 * bend + sin(2 * a)) + 10 * cos(95 * bend) + 28 * noise
      } else if (kind === 'linen') {
        luma = 228 + 45 * noise + 18 * cos(64 * a) * sin(64 * b) + 8 * sin(45 * b + sin(4 * a))
      } else if (kind === 'stone') {
        const seam = b + a + .27 * sin(a + 2 * b) + .113 * sin(4 * a - b) +
          .053 * sin(12 * a + 7 * b) + .022 * cos(31 * b - 19 * a) + .035 * noise
        luma = 231 + 14 * sin(seam * 3) + 7 * sin(seam * 22) + 18 * noise - 111 * abs(cos(2 * seam)) ** 149
      } else {
        const u = (x + .5) / size * 2 - 1, v = (y + .5) / size * 2 - 1
        alpha = 255 * max(0, 1 - u ** 4 - v ** 4) ** 4
      }
      const offset = (y * size + x) * 4
      data[offset] = data[offset + 1] = data[offset + 2] = luma
      data[offset + 3] = alpha
    }
    grains.set(kind, new Uint8Array(data.buffer))
  }
  const map = new T.DataTexture(grains.get(kind), size, size)
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.wrapS = map.wrapT = T.RepeatWrapping
  if (kind === 'linen') map.repeat.set(2, 2)
  map.needsUpdate = true
  return map
}

function surface(cols, rows, point, loop = false) {
  const positions = [], uvs = [], triangles = []
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const u = i / cols, v = j / rows
    const [x, y, z, s = u, t = v] = point(u, v, j)
    positions.push(x, y, z)
    uvs.push(s, t)
    if (i === cols || j === rows) continue
    const a = j * (cols + 1) + i, b = a + cols + 1
    triangles.push(a, a + 1, b, b, a + 1, b + 1)
  }
  const mesh = new T.BufferGeometry()
  mesh.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  mesh.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  mesh.setIndex(triangles)
  mesh.computeVertexNormals()
  if (loop) {
    const normals = mesh.attributes.normal
    const left = new T.Vector3(), right = new T.Vector3()
    for (let j = 0; j <= rows; j++) {
      const start = j * (cols + 1), end = start + cols
      const n = left.fromBufferAttribute(normals, start).add(right.fromBufferAttribute(normals, end)).normalize()
      for (const i of [start, end]) normals.setXYZ(i, n.x, n.y, n.z)
    }
  }
  return mesh
}

// All dimensions are local metres, referenced to the furniture templates in
// furnish.js and the fixture in ceiling.js. Offsets are illustrative only.
function mesh(parent, geometry, material, x, y, z) {
  const obj = new T.Mesh(geometry, material)
  obj.position.set(x, y, z)
  obj.castShadow = obj.receiveShadow = true
  parent.add(obj)
  return obj
}
function box(parent, mat, x, y, z, w, h, d, radius = .012) {
  return mesh(parent, new RoundedBoxGeometry(w, h, d, radius > .025 ? 4 : 2, radius), mat, x, y, z)
}
function cylinder(parent, mat, x, y, z, r, h, bottom = r) {
  return mesh(parent, new T.CylinderGeometry(r, bottom, h, r > .1 ? 72 : 32), mat, x, y, z)
}
function cord(parent, mat, points, radius, closed = false) {
  const path = new T.CatmullRomCurve3(points.map(([x, y, z]) => new T.Vector3(x, y, z)), closed)
  return mesh(parent, new T.TubeGeometry(path, max(24, points.length * 2), radius, 8, closed), mat, 0, 0, 0)
}
function ring(parent, mat, x, y, z, r, tube) {
  const band = mesh(parent, new T.TorusGeometry(r, tube, 10, 72), mat, x, y, z)
  band.rotation.x = PI / 2
  return band
}
function turned(parent, mat, x, y, z, rx, rz, profile, power = 1) {
  const geometry = surface(96, profile.length - 1, (u, v, j) => {
    const [scale, h] = profile[j]
    const a = scale * polar(cos(u * tau), power), b = scale * polar(-sin(u * tau), power)
    return [rx * a, h, rz * b, .5 + .5 * a, .5 - .5 * b]
  }, true)
  return mesh(parent, geometry, mat, x, y, z)
}
function slab(parent, mat, w, d, y, h, power) {
  return turned(parent, mat, 0, y, 0, w / 2, d / 2, [
    [0, -h], [.965, -h], [.986, -.84 * h], [1, -.58 * h], [1, -.23 * h],
    [.996, -.06 * h], [.985, 0], [.951, 0], [0, 0]
  ], power)
}

// The two panels meet on one closed welt. The fabric pinches under the
// stitching and forms small folds that fade toward the centre of the pad.
function pad(parent, mat, welt, x, y, z, w, h, d, soft = false) {
  const group = new T.Group()
  group.position.set(x, y, z)
  parent.add(group)
  const phase = x * 3 + z * 7 + y
  function cloth(u, v, side) {
    const a = sin(PI * (u - .5)), b = sin(PI * (v - .5))
    const dx = 1 - a * a, dz = 1 - b * b
    const edge = soft ? .065 : .009
    const pleat = exp(-6 * dz) * (sin(18 * a + 6 * dz + phase) + .41 * cos(44 * a - dz * 9)) +
      exp(-6 * dx) * (cos(15 * b + 5 * dx - phase) + .34 * sin(39 * b + dx * 11))
    const tension = (dx * dz) ** (soft ? .435 : .193) * (1 + (soft ? .15 : .048) * pleat)
    const hem = (soft ? .055 : .018) * (a * cos(5 * b + phase) + b * sin(5 * a))
    return [w * .5 * a * (1 - edge * dz - .067 * b ** 14), h * (hem + side * .5 * tension),
      -d * .5 * b * (1 - edge * dx - .067 * a ** 14), .5 + a * .5, .5 + b * .5]
  }
  for (const sign of sides) {
    mesh(group, surface(38, 32, (u, v) => cloth(u, sign > 0 ? v : 1 - v, sign)), mat, 0, 0, 0)
  }
  const edge = []
  for (const corner of [t => [t, 0], t => [1, t], t => [1 - t, 1], t => [0, 1 - t]]) {
    for (let i = 0; i < 14; i++) edge.push(cloth(...corner(i / 14), 0))
  }
  cord(group, welt, edge, soft ? .0045 : .006, true)
  return group
}

function studio(scene, palette) {
  const maps = new Map(), paints = new Map(), moves = [], parts = []
  function texture(kind) {
    if (!maps.has(kind)) maps.set(kind, pattern(kind))
    return maps.get(kind)
  }
  function paint(color, kind = 'matte') {
    const key = kind + color
    if (paints.has(key)) return paints.get(key)
    const map = ['linen', 'stone', 'oak'].includes(kind) ? texture(kind) : null
    const mat = new T.MeshStandardMaterial({
      color, map, bumpMap: map, bumpScale: kind === 'linen' ? .003 : .0018,
      roughness: ({ linen: .93, metal: .32, oak: .54, stone: .38, glass: .21 })[kind] ?? .74,
      metalness: kind === 'metal' ? .68 : 0
    })
    paints.set(key, mat)
    return mat
  }
  function split(parent, x, y, z) {
    const node = new T.Group()
    parent.add(node)
    moves.push({ node, delta: new T.Vector3(x, y, z) })
    return node
  }
  const model = new T.Group()
  model.name = 'detail'
  scene.add(model)
  function part(label, color, x = 0, y = 0, z = 0) {
    const node = split(model, x, y, z)
    node.name = label
    parts.push({ label, color })
    return node
  }
  function shadow(x, z, w, d, strength = .22) {
    const mat = new T.MeshBasicMaterial({
      map: texture('shadow'), color: '#3b2b20', transparent: true, opacity: strength, depthWrite: false
    })
    const plane = new T.Mesh(new T.PlaneGeometry(w, d), mat)
    plane.name = 'contact-shadow'
    plane.rotation.x = -PI / 2
    plane.position.set(x, -.002, z)
    scene.add(plane)
  }
  const wood = paint(palette.wood, 'oak'), dark = paint(shade(palette.wood, .52), 'oak')
  const brass = paint(palette.metal, 'metal')
  return { model, parts, moves, split, part, shadow, paint, wood, dark, brass, palette }
}

function sofa({ palette, paint, wood, dark, brass, part, split, shadow }) {
  const { scheme, fabric, accent, rug } = palette
  const ink = scheme === 'ink', noir = scheme === 'noir'
  const linen = paint(fabric, 'linen'), trim = paint(shade(fabric, .6))
  const frame = part('木质底座', palette.wood)
  box(frame, dark, 0, .075, 0, 3.172, .15, .932, .039)
  box(frame, dark, -1, .075, .802, .898, .15, .691, .032)
  const apron = ink || noir ? wood : paint(shade(fabric, .72), 'linen')
  box(frame, apron, 0, .21, 0, 3.441, .211, 1.054, ink ? .026 : .084)
  box(frame, apron, -1, .21, .848, 1.035, .211, .815, ink ? .026 : .075)
  shadow(0, .01, 4.38, 1.77, .33)
  shadow(-1, .792, 1.59, 1.329, .29)

  const color = ink ? palette.wood : noir ? accent : shade(fabric, .76)
  const surround = part('环抱靠背', color, 0, .31, -.59)
  if (ink) {
    for (let k = -14; k <= 14; k++) box(surround, dark, k * .115, .477, -.492, .043, .39, .049)
    box(surround, wood, 0, .683, -.49, 3.411, .088, .11, .03)
    for (const sign of sides) {
      const x = 1.614 * sign
      box(surround, dark, x, .45, .327, .082, .3, .116)
      box(surround, brass, x, .544, .327, .09, .021, .123)
      box(surround, wood, x, .612, -.035, .175, .089, .992, .033)
    }
  } else {
    const shell = paint(color, 'linen')
    const rail = new T.CatmullRomCurve3([
      [-1.597, .352], [-1.602, .049], [-1.559, -.279], [-1.423, -.415], [-.888, -.476],
      [0, -.493], [.888, -.476], [1.423, -.415], [1.559, -.279], [1.602, .049], [1.597, .352]
    ].map(([x, z]) => new T.Vector3(x, 0, z)))
    const stations = []
    for (let i = 0; i <= 104; i++) {
      const t = i / 104, p = rail.getPointAt(t), dir = rail.getTangentAt(t)
      const end = min(1, i / 3, (104 - i) / 3)
      p.addScaledVector(dir, (i < 52 ? -.114 : .114) * cos(end * PI / 2))
      const h = .332 + .189 * clamp((.33 - p.z) / .77, 0, 1)
      stations.push({ p, dir, h, scale: sin(end * PI / 2) })
    }
    const shape = (u, v) => {
      const { p, dir, h, scale } = stations[Math.round(104 * u)]
      const r = .131 * polar(cos(tau * v), .71) * scale
      return [p.x + dir.z * r, .235 + h * (.5 - .5 * polar(sin(tau * v), .45) * scale),
        p.z - dir.x * r, 4 * u, v]
    }
    mesh(surround, surface(104, 32, shape), shell, 0, 0, 0)
    cord(surround, noir ? brass : trim, stations.map((s, i) => shape(i / 104, .75)), .006)
  }

  const seats = part('织物坐垫', fabric, 0, .415, .336)
  const back = part('软包背垫', fabric, 0, 1.032, -.254)
  for (const i of [-1, 0, 1]) {
    const seat = split(seats, .194 * i, 0, i === -1 ? .173 : 0)
    pad(seat, linen, trim, i, .422, i === -1 ? .429 : .078, 1.023, .258, i === -1 ? 1.646 : .936)
    const support = split(back, .148 * i, 0, 0)
    pad(support, linen, trim, .974 * i, .707, -.231 + abs(i) * .048, 1.009, .306, .562)
      .rotation.set(1.311 + i * .042, -.135 * i, i * .017, 'YXZ')
  }
  const scatter = part('靠枕', accent, 0, 1.904, .319)
  for (const [x, y, z, color, roll, small] of [
    [-1.165, .758, .102, accent, .154], [-.862, .717, .239, rug, -.122, true], [1.128, .748, .042, accent, -.195]
  ]) {
    const pillow = split(scatter, small ? .058 : Math.sign(x) * .209, small ? .197 : 0, small ? .119 : 0)
    pad(pillow, paint(color, 'linen'), paint(shade(color, .69)), x, y, z, .527, .227, small ? .385 : .502, true)
      .rotation.set(1.117, -x * .314, roll, 'YXZ')
  }
  return '转角组合沙发'
}

function bed({ palette, paint, wood, dark, brass, part, shadow }, room) {
  const { scheme, fabric, accent } = palette
  const kid = room.type === 'kids', width = kid ? 1.26 : 1.944, edge = width / 2
  const linen = paint(fabric, 'linen'), trim = paint(shade(fabric, .7))
  const frame = part('木质床架', palette.wood)
  box(frame, dark, 0, .084, 0, width - .092, .168, 2.027, .041)
  box(frame, wood, 0, .237, 0, width + .124, .212, 2.239, .076)
  shadow(0, 0, width * 1.6, 3.167, .314)
  const color = scheme === 'noir' ? accent : scheme === 'ink' ? palette.wood : fabric
  const panel = part('床头靠板', color, -.043, .27, -.52)
  const h = kid ? 1.137 : 1.238
  box(panel, dark, 0, h / 2, -1.134, width + .159, h, .119, .044)
  if (scheme === 'ink') {
    box(panel, linen, 0, h * .612, -1.07, width, h * .669, .044)
    box(panel, wood, 0, h, -1.083, width + .225, .064, .151, .028)
    for (const sign of sides) box(panel, brass, sign * (edge - .04), h * .67, -1.044, .012, h * .593, .013)
    ring(panel, brass, 0, h * .689, -1.035, .264, .009).rotation.x = 0
  } else if (scheme === 'noir') {
    const count = kid ? 6 : 9, step = (width + .137) / count
    for (let i = 0; i < count; i++) {
      box(panel, paint(accent, 'linen'), (i - (count - 1) / 2) * step, h * .61, -1.045, step - .006, h * .796, .147, .067)
    }
  } else for (const sign of sides) {
    pad(panel, linen, trim, sign * edge * .512, .783, -1.016, edge + .041, .269, .909).rotation.x = 1.492
  }
  const mattress = part('包边床垫', ivory, 0, .43, .094)
  box(mattress, paint(ivory, 'linen'), 0, .471, .016, width, .28, 2.059, .081)
  for (const sign of sides) {
    const seam = Array.from({ length: 96 }, (_, i) => [
      edge * polar(cos(tau * i / 96), .168), .471 + .074 * sign, .016 + 1.03 * polar(sin(tau * i / 96), .168)
    ])
    cord(mattress, trim, seam, .005, true)
  }
  const pillows = part('双层枕组', fabric, 0, .966, -.196)
  for (const i of kid ? [0] : sides) {
    pad(pillows, paint(ivory, 'linen'), trim, .458 * i, .827, -.785, .967, .287, .563, true).rotation.x = 1.056
    pad(pillows, linen, trim, .43 * i, .74, -.541, .875, .266, .41, true).rotation.x = .719
  }
  const cover = part('被面与床旗', accent, 0, 1.045, .49)
  for (const scarf of [false, true]) {
    const color = scarf ? accent : fabric
    const cloth = paint(color, 'linen')
    cloth.side = T.DoubleSide
    function drape(u, v) {
      const t = u * 2 - 1
      const a = t * (edge + (scarf ? .415 : .31))
      const z = scarf ? .874 - .533 * v + .079 * t : 1.347 - 1.775 * v + .03 * sin(a * 4)
      const sx = max(0, abs(a) - edge + .018), sz = max(0, z - 1.037)
      const crease = .015 * cos(19 * a + 3 * z) * cos(6 * z + a) + .007 * sin(33 * a + 2 * cos(5 * z))
      const drop = max(sx, sz) + .213 * min(sx, sz)
      const fold = scarf ? .047 + .013 * sin(19 * v + t * 3) : .074 * exp(-(((v - .93) * 12) ** 2))
      const px = a - Math.sign(a) * (sx - (.097 + fold + .018 * cos(19 * z)) * (1 - exp(-sx * 11)))
      const py = .688 + fold + crease - drop + .066 * (1 - exp(-12 * drop))
      return [px, py, z - sz + (.118 + crease) * (1 - exp(-11 * sz))]
    }
    mesh(cover, surface(68, scarf ? 22 : 48, drape), cloth, 0, 0, 0)
    for (const i of [0, 1]) {
      cord(cover, paint(shade(color, .723)), Array.from({ length: 51 }, (_, k) => drape(k / 50, i)), .006)
      cord(cover, paint(shade(color, .723)), Array.from({ length: 36 }, (_, k) => drape(i, k / 35)), .006)
    }
  }
  return kid ? '单人床组合' : '双人床组合'
}

function selectObject(kit, p, room) {
  switch (room.type) {
    case 'living': return sofa(kit)
    case 'kids':
    case 'bedroom': return bed(kit, room)
    case 'entry':
    case 'bath':
    case 'kitchen': return cupboard(kit, room)
    case 'dining': {
      const light = p.devices?.find(d => d.kind === 'pendant' && d.roomId === room.id)
      return light ? pendant(kit, room, light, p.comfort?.warm !== false) : table(kit, room)
    }
    default: return table(kit, room)
  }
}

export function makeDetail(p, room) {
  if (!p || ![room?.w, room?.d].every(n => Number.isFinite(n) && n > 0)) {
    throw new TypeError('单品展示需要有效的房间尺寸')
  }
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, .01, 50)
  const kit = studio(scene, finishFor(p, room))
  const { model, moves, parts } = kit
  const title = selectObject(kit, p, room)
  const key = new T.DirectionalLight('#fff6e9', 1.951)
  key.position.set(-3, 5, 3.7)
  key.target.position.set(0, .71, 0)
  key.castShadow = true
  const radius = room.type === 'living' ? 3.4 : 2.37
  Object.assign(key.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, near: .1, far: 15 })
  key.shadow.mapSize.set(1024, 1024)
  key.shadow.normalBias = .006
  key.shadow.bias = -.00038
  key.shadow.radius = 4
  const rim = new T.DirectionalLight('#fcebdc', .723)
  rim.position.set(2, 3, -5)
  scene.add(key, key.target, rim, new T.HemisphereLight('#f8f9ff', '#d6c5bd', .863))
  scene.environmentIntensity = .23

  const whiteBody = new T.MeshStandardMaterial({ color: '#edece9', roughness: .84, side: T.DoubleSide })
  // Scope the depth pass to this object. Reusing the renderer's depth material
  // across rooms can cause a previously released surface map to be uploaded again.
  const depth = new T.MeshDepthMaterial()
  const objects = [], resources = new Set([whiteBody, depth])
  scene.traverse(o => {
    if (!o.isMesh) return
    resources.add(o.geometry)
    resources.add(o.material)
    if (o.material.map) resources.add(o.material.map)
    if (o.name === 'contact-shadow') return
    o.customDepthMaterial = depth
    o.geometry.computeBoundingBox()
    objects.push({ mesh: o, material: o.material })
  })
  const bounds = new T.Box3(), local = new T.Box3(), transform = new T.Matrix4()
  let disposed = false
  function update({ width = 1, height = 1, spread = 0, white = false, yaw = 0, pitch = 0, zoom = 1 } = {}) {
    if (disposed || ![width, height, spread, yaw, pitch, zoom].every(Number.isFinite) || width <= 0 || height <= 0) return
    for (const { node, delta } of moves) node.position.copy(delta).multiplyScalar(clamp(spread, 0, 1))
    model.updateMatrixWorld(true)
    const angle = yaw + (room.type === 'living' ? .477 : room.type === 'balcony' ? .221 : .548)
    const tilt = clamp(pitch + (kit.hanging ? .198 : .414), .035, 1.5)
    camera.position.set(sin(angle) * cos(tilt), sin(tilt), cos(angle) * cos(tilt)).multiplyScalar(14)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
    // Fit each transformed part in camera space. Ignore the transparent floor
    // shadows so portrait layouts can use the full width for actual objects.
    bounds.makeEmpty()
    for (const { mesh, material } of objects) {
      mesh.material = white ? whiteBody : material
      transform.multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld)
      bounds.union(local.copy(mesh.geometry.boundingBox).applyMatrix4(transform))
    }
    const aspect = width / height, { min, max } = bounds
    const size = Math.max((max.x - min.x) / aspect, max.y - min.y) * .588 / clamp(zoom, .4, 4)
    const x = (max.x + min.x) / 2, y = (max.y + min.y) / 2 - size * .039
    camera.left = x - size * aspect
    camera.right = x + size * aspect
    camera.top = y + size
    camera.bottom = y - size
    camera.updateProjectionMatrix()
  }
  function dispose() {
    if (disposed) return
    disposed = true
    key.shadow.dispose()
    for (const item of resources) item.dispose()
    scene.environment = null
    scene.clear()
  }
  update()
  return { scene, camera, title, parts, update, dispose }
}

function pendant(kit, room, light, warm) {
  const { palette, brass, paint, part, split, shadow } = kit
  kit.hanging = true
  const step = clamp(room.w * .131, .259, .492)
  const height = clamp((light.height || 2.8) * .34, .48, .91)
  const radius = min(.14, step * .434)
  const metal = paint(charcoal, 'metal')
  const cap = part('吸顶座', charcoal, 0, .456, 0)
  box(cap, metal, 0, height + .182, 0, 2 * step + .116, .04, .096)
  box(cap, brass, 0, height + .162, 0, 2 * step + .092, .008, .079, .003)
  const cords = part('悬线', charcoal, 0, .346, 0)
  const sockets = part('金属灯座', palette.metal, 0, .228, 0)
  const tone = warm ? '#ffd796' : '#d6e9ff'
  const bulb = part('光源', tone, 0, .147, 0)
  const glass = part('乳白灯罩', ivory)
  const shadeMat = paint(ivory, 'glass'), source = paint(tone, 'glass')
  source.emissive.copy(source.color).multiplyScalar(.431)
  for (const i of [-1, 0, 1]) {
    const x = i * step, y = .2 + abs(i) * .146, contact = y + radius + .064
    cylinder(cap, metal, x, height + .145, 0, .016, .03)
    cylinder(cords, metal, x, (height + .145 + contact) / 2, 0, .006, height + .145 - contact)
    cylinder(sockets, brass, x, y + radius + .036, 0, .034, .077)
    cylinder(sockets, metal, x, y + radius + .07, 0, .021, .016)
    const trim = radius * .922
    cylinder(sockets, brass, x, y + radius * .729, 0, radius * .354, radius * .589, trim)
    ring(sockets, metal, x, y + radius * .452, 0, trim, .008)
    for (let k = 0; k < 3; k++) ring(sockets, brass, x, y + radius + .014 * k + .017, 0, .034, .002)
    const emitter = split(bulb, 0, 0, .082)
    cylinder(emitter, metal, x, y + radius * .42, 0, .033, .037)
    mesh(emitter, new T.SphereGeometry(radius * .335, 32, 24), source, x, y + .012, 0)
    const globe = split(glass, .065 * i, 0, .194)
    const profile = []
    for (let j = 0; j <= 42; j++) {
      const a = -PI / 2 + (PI / 2 + .485) * j / 42
      profile.push([cos(a), radius * sin(a)])
    }
    turned(globe, shadeMat, x, y, 0, radius, radius,
      profile.concat(profile.slice().reverse().map(([r, h]) => [r * .944, h * .944])))
    ring(globe, brass, x, y + radius * .46, 0, radius * .866, .005)
    shadow(x, 0, .49, .47, i ? .092 : .142)
  }
  return '三联餐吊灯'
}

function table({ palette, wood, dark, brass, part, split, paint, shadow }, room) {
  const { stone, accent, metal } = palette
  const tea = /茶室|茶厅|茶房|品茗/.test(room.name || '')
  const dining = room.type === 'dining'
  const large = room.w * room.d >= 21 && min(room.w, room.d) >= 4.16
  const stoneMat = paint(stone, 'stone')
  if (room.type === 'balcony') {
    const foot = part('环形底座', charcoal)
    const legs = part('三脚支架', metal, 0, .134, 0)
    const top = part('圆木台面', palette.wood, 0, .347, 0)
    const black = paint(charcoal, 'metal')
    ring(foot, black, 0, .016, 0, .231, .013)
    for (let i = 0; i < 3; i++) {
      const a = i * tau / 3, x = sin(a), z = cos(a)
      const leg = split(legs, x * .054, 0, z * .054)
      cord(leg, black, [[x * .231, .018, z * .231], [x * .196, .463, z * .196]], .013)
      for (const j of [0, 1]) {
        const r = j ? .196 : .231
        cylinder(leg, brass, x * r, j ? .459 : .044, z * r, .022, .056)
      }
    }
    slab(top, wood, .652, .614, .522, .047, .957)
    shadow(0, 0, .817, .817)
    return '三足圆边几'
  }
  const round = dining && palette.scheme === 'ink'
  const w = round ? large ? 1.774 : 1.578 : dining ? large ? 2.368 : 1.904 : tea ? 1.732 : 1.881
  const d = round ? w : dining ? large ? 1.122 : .994 : tea ? .745 : .704
  const topY = dining ? .786 : tea ? .719 : .789
  const base = part('脚座', metal)
  const legs = part(round ? '中央支柱' : '桌脚', palette.wood, 0, .197, 0)
  const board = part(dining ? '石纹桌板' : '木质桌板', dining ? stone : palette.wood, 0, .544, 0)
  if (round) {
    cylinder(base, dark, 0, .048, 0, .482, .096)
    ring(base, brass, 0, .062, 0, .482, .013)
    turned(legs, wood, 0, 0, 0, .487, .487, [
      [0, .087], [.84, .087], [.793, .114], [.654, .19], [.508, .328], [.451, .416],
      [.49, .473], [.69, .666], [.942, .702], [.942, .718], [0, .718]
    ])
    slab(board, wood, w + .024, d + .024, .753, .044, 1)
    const tray = part('木质转盘', palette.wood, 0, .788, 0)
    cylinder(tray, brass, 0, .793, 0, w * .219, .016)
    slab(tray, wood, w * .431, w * .431, .824, .024, 1)
    shadow(0, 0, 1.45, 1.45)
  } else for (const i of sides) {
    const x = (dining ? w * .247 : tea ? .481 : w / 2 - .087) * i
    const pillar = split(legs, .087 * i, 0, 0)
    if (dining && palette.scheme !== 'noir') {
      cylinder(base, dark, x, .027, 0, .223, .054)
      ring(base, brass, x, .044, 0, .221, .007)
      mesh(pillar, surface(216, 22, (u, v) => {
        const angle = tau * u
        const r = .179 + .024 * cos(PI * v) + .0065 * sin(36 * angle)
        return [r * cos(angle), .053 + .679 * v, -r * sin(angle) * 1.154, v, 2 * u]
      }, true), wood, x, 0, 0)
      for (const side of sides) cylinder(pillar, dark, x, side > 0 ? .719 : .064, 0, side > 0 ? .18 : .214, .024)
      shadow(x, 0, .783, .874)
    } else {
      const angle = dining ? i * .48 : 0
      const width = dining ? .196 : tea ? .087 : .063
      const depth = d - (dining ? .313 : tea ? .277 : .099)
      box(base, brass, x, .027, 0, width + .024, .054, depth + .037).rotation.y = angle
      const top = dining ? .73 : tea ? .62 : .725
      box(pillar, dark, x, (top + .047) / 2, 0, width, top - .047, depth, .016).rotation.y = angle
      box(pillar, brass, x, top - .034, 0, width + .008, .014, depth + .008).rotation.y = angle
      shadow(x, 0, width * 2.8 + .174, depth * 1.52)
    }
  }
  if (dining) {
    slab(board, stoneMat, w, d, topY, round ? .036 : .056, round ? 1 : palette.scheme === 'noir' ? .352 : .519)
    return round ? '圆形餐桌' : '双柱餐桌'
  }
  box(board, wood, 0, tea ? .662 : .756, 0, w, tea ? .094 : .065, d, .026)
  if (tea) {
    const inlay = part('嵌石茶盘', stone, 0, .835, 0)
    slab(inlay, stoneMat, 1.506, .596, topY, .023, .3)
    return '嵌石茶桌'
  }
  const mat = part('织物桌垫', accent, 0, .789, .087)
  box(mat, paint(accent, 'linen'), .049, .797, .114, .649, .016, .287, .007)
  for (const i of sides) box(mat, brass, .049 + i * .298, .806, .114, .006, .003, .263, .001)
  return '木质书桌'
}

function cupboard({ palette, wood, dark, brass, paint, part, split, shadow }, room) {
  const bath = room.type === 'bath', kitchen = room.type === 'kitchen'
  const narrow = max(room.w, room.d) > min(room.w, room.d) * 1.7
  const [w, h, d] = bath ? [.893, .743, .479] : kitchen ? [1.182, .864, .615] :
    narrow ? [1.349, .733, .266] : [1.627, .912, .374]
  const base = part('内收底座', charcoal)
  box(base, paint(charcoal), 0, .06, 0, w - .147, .12, d - .092)
  shadow(0, 0, w * 1.53, d * 1.86, .29)
  const frame = part('柜体', palette.wood, 0, .154, 0)
  const inside = h - .17
  for (const i of sides) box(frame, wood, (w / 2 - .014) * i, .12 + inside / 2, 0, .028, inside, d, .007)
  box(frame, dark, 0, .12 + inside / 2, -.5 * d + .012, w - .054, inside, .024, .006)
  for (const y of [.132, .12 + inside / 2, h - .064]) box(frame, wood, 0, y, 0, w - .052, .027, d - .018, .005)
  const doors = part('柜门与拉手', palette.metal, 0, .114, .462)
  const count = Math.ceil(w / .651)
  for (let i = 0; i < count; i++) {
    const panelWidth = w / count - .008
    const left = (i - (count - 1) / 2) * w / count, front = d / 2
    const door = split(doors, left * .231, 0, 0)
    const y = .119 + inside / 2
    box(door, wood, left, y, front, panelWidth, inside - .006, .033, .007)
    if (!kitchen && palette.scheme !== 'ink' && (i === 0 || i === count - 1)) {
      const ribs = Math.ceil(panelWidth / .028)
      mesh(door, surface(ribs * 6, 2, (u, v) => [
        (u - .5) * (panelWidth - .014), (v - .5) * (inside - .026), .02 - .005 * cos(u * ribs * tau), v, u
      ]), wood, left, y, front)
    }
    const x = left - Math.sign(left) * (panelWidth / 2 - .073)
    for (const sign of sides) cylinder(door, brass, x, y + .067 * sign, front + .038, .011, .037).rotation.x = PI / 2
    box(door, brass, x, y, front + .057, .017, .163, .017, .008)
  }
  const top = part(bath || kitchen ? '石纹台面' : '木质台面', bath || kitchen ? palette.stone : palette.wood, 0, .5, 0)
  const cap = h + (bath ? .033 : kitchen ? .042 : 0)
  box(top, bath || kitchen ? paint(palette.stone, 'stone') : wood, 0, (cap + h - .05) / 2, 0, w + .028, cap - h + .05, d + .04, .017)
  if (bath) {
    const basin = part('陶瓷台盆', ivory, 0, .837, 0)
    turned(basin, paint(ivory, 'glass'), -.051, cap, .042, .268, .184, [
      [0, 0], [.58, 0], [.755, .02], [.931, .064], [1, .126], [.983, .139],
      [.942, .14], [.881, .099], [.757, .068], [.613, .047], [0, .038]
    ], palette.scheme === 'noir' ? .344 : .754)
    cylinder(basin, brass, -.051, cap + .04, .042, .026, .006)
    return '台盆浴室柜'
  }
  return kitchen ? '备餐地柜' : '玄关收纳柜'
}
