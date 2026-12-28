import {
  AdditiveBlending, BoxGeometry, Color, CylinderGeometry, DataTexture, Group,
  LinearFilter, Matrix3, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  PlaneGeometry, SphereGeometry, Sprite, SpriteMaterial, TorusGeometry, Vector3
} from 'three'

const kinds = new Set(['light', 'spot', 'pendant', 'sensor', 'smoke'])
const pi = Math.PI
const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi))
const off = new Color('#8f908e')
const standby = new Color('#525651')
const active = new Color('#8af4ac')
const reflected = new WeakMap()

// A single radially fading falloff, shared by the source halo and the
// footprint. Each texture belongs to the current scene's disposal lifecycle.
let falloff
function glowMap() {
  const size = 96
  if (!falloff) {
    falloff = new Uint8Array(size * size * 4)
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const r = Math.hypot((x + .5) / size - .5, (y + .5) / size - .5) * 2
      const i = 4 * (y * size + x)
      falloff[i] = falloff[i + 1] = falloff[i + 2] = 255
      falloff[i + 3] = Math.round(255 * Math.max(0, 1 - r * r) ** 3)
    }
  }
  const map = new DataTexture(falloff, size, size)
  map.magFilter = map.minFilter = LinearFilter
  map.needsUpdate = true
  return map
}

// Clip the glow at all four walls. Rescaling a full centred texture here
// would shift the light away from manually positioned fixtures near an edge.
function footprint(room, x, z, rx, rz, map, colour) {
  const l = Math.max(x - rx, -room.w / 2)
  const r = Math.min(x + rx, room.w / 2)
  const near = Math.min(z + rz, room.d / 2)
  const far = Math.max(z - rz, -room.d / 2)
  const geo = new PlaneGeometry(r - l, near - far)
  const uv = geo.attributes.uv
  for (let i = 0; i < uv.count; i++) {
    const sx = l + (r - l) * uv.getX(i)
    const sz = near - (near - far) * uv.getY(i)
    uv.setXY(i, .5 + (sx - x) / (2 * rx), .5 - (sz - z) / (2 * rz))
  }
  const pool = new Mesh(geo, new MeshBasicMaterial({
    color: colour, map, transparent: true, blending: AdditiveBlending, depthWrite: false
  }))
  pool.name = 'light-pool'
  pool.rotation.x = -pi / 2
  pool.position.set((l + r) / 2, .039, (near + far) / 2)
  pool.raycast = () => undefined
  return pool
}

// Precompute diffuse response on nearby seats, desks and other textured
// faces. Multiple sources add contributions against a saved base colour;
// switching off restores it exactly. No per-device shader lights are needed.
function furnitureLight(group, x, z, h, rx, rz, warm) {
  const model = group.getObjectByName('furniture')
  const attrs = model?.geometry?.attributes
  if (!attrs?.position || !attrs.normal || !attrs.color) return null
  const { position, normal, color } = attrs
  if (!reflected.has(color)) {
    reflected.set(color, { base: color.array.slice(), sum: new Float64Array(color.count) })
  }
  const { base, sum } = reflected.get(color)
  model.updateWorldMatrix(true, false)
  const matrix = new Matrix4().copy(group.matrixWorld).invert().multiply(model.matrixWorld)
  const normals = new Matrix3().getNormalMatrix(matrix)
  const p = new Vector3(), n = new Vector3()
  const indices = [], weights = []
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i).applyMatrix4(matrix)
    if (p.y < .04 || p.y > h) continue
    const distance = ((p.x - x) / rx) ** 2 + ((p.z - z) / rz) ** 2
    if (distance >= 1) continue
    n.fromBufferAttribute(normal, i).applyMatrix3(normals)
    const cosine = n.x * (x - p.x) + n.y * (h - p.y) + n.z * (z - p.z)
    if (cosine <= 0) continue
    indices.push(i)
    weights.push((1 - distance) ** 2 * Math.min(1, cosine / Math.max(.1, h - p.y)))
  }
  let previous = 0
  return intensity => {
    const delta = intensity - previous
    if (delta === 0 || !indices.length) return
    previous = intensity
    for (let j = 0; j < indices.length; j++) {
      const i = indices[j], k = i * 3
      sum[i] += weights[j] * delta
      const strength = sum[i] > .00001 ? Math.min(.45, sum[i]) : 0
      color.array[k] = base[k] * (1 + strength * (warm ? 1 : .62))
      color.array[k + 1] = base[k + 1] * (1 + strength * .78)
      color.array[k + 2] = base[k + 2] * (1 + strength * (warm ? .43 : 1))
    }
    color.needsUpdate = true
  }
}

export function ceilingFixture(group, room, d) {
  if (!group?.isObject3D || !kinds.has(d?.kind) ||
      ![room?.w, room?.d, d.height].every(t => Number.isFinite(t) && t > 0) ||
      ![d.u, d.v].every(t => Number.isFinite(t) && t >= 0 && t <= 1)) {
    throw new TypeError('天花设备的类型、安装坐标或标高无效')
  }
  const { kind, height: h } = d
  const x = (d.u - .5) * room.w, z = (d.v - .5) * room.d
  const span = Math.min(room.w, room.d)
  const warm = group.userData.warm !== false
  const fixture = new Group()
  fixture.name = 'ceiling-' + kind
  fixture.userData.deviceId = d.id
  fixture.position.set(x, h, z)
  group.add(fixture)
  const white = new MeshStandardMaterial({ color: '#faf8f1', roughness: .56 })
  const gold = new MeshStandardMaterial({ color: '#c59957', roughness: .39, metalness: .26 })
  const metal = new MeshStandardMaterial({ color: '#363437', roughness: .43 })
  const emit = new MeshBasicMaterial({ color: off })
  const lit = new Color(warm ? '#fff0c0' : '#dbf4ff')
  const colour = warm ? '#ffb85e' : '#92d7fc'
  const add = (geo, mat, a, y, b) => {
    const item = new Mesh(geo, mat)
    item.position.set(a, y, b)
    fixture.add(item)
    return item
  }
  const cyl = (radius, y, height, mat, a = 0, b = 0, lower = radius) =>
    add(new CylinderGeometry(radius, lower, height, radius > .15 ? 48 : 24), mat, a, y, b)
  const ring = (radius, tube, y, mat, a = 0) => {
    const item = add(new TorusGeometry(radius, tube, 6, 40), mat, a, y, 0)
    item.rotation.x = pi / 2
    return item
  }

  if (kind === 'smoke' || kind === 'sensor') {
    const smoke = kind === 'smoke'
    const r = smoke ? .105 : .078
    cyl(r, -.018, .036, white)
    ring(r * .91, .006, -.038, metal)
    if (smoke) {
      cyl(.092, -.053, .024, metal)
      // Individual air slots around the chamber, built into one mesh.
      const slots = new CylinderGeometry(.097, .097, .026, 40, 1, true)
      const visible = []
      for (let i = 0; i < 40; i += 2) {
        for (let j = 0; j < 6; j++) visible.push(slots.index.getX(i * 6 + j))
      }
      slots.setIndex(visible)
      add(slots, white, 0, -.053, 0)
      cyl(.098, -.071, .014, white, 0, 0, .089)
      cyl(.045, -.081, .009, white)
      ring(.06, .004, .001, metal)
      cyl(.015, .002, .006, emit)
      cyl(.012, -.087, .006, emit)
    } else {
      cyl(.075, -.048, .037, white, 0, 0, .056)
      const lens = new MeshStandardMaterial({ color: '#c3d3d4', flatShading: true, roughness: .4 })
      add(new SphereGeometry(.055, 14, 8), lens, 0, -.068, 0)
      ring(.045, .005, 0, emit)
      ring(.053, .004, -.07, emit)
    }
    fixture.scale.y = Math.min(1, h / .14)
    return ({ value, focus, points, ceiling }) => {
      fixture.visible = !!(focus || points || ceiling)
      emit.color.copy(value(d) > .5 ? active : standby)
    }
  }

  const map = glowMap()
  const halos = []
  const haloMaterial = new SpriteMaterial({
    map, color: colour, transparent: true, blending: AdditiveBlending, depthWrite: false
  })
  function halo(a, y, size) {
    const sprite = new Sprite(haloMaterial)
    sprite.scale.set(size, size, 1)
    sprite.position.set(a, y, 0)
    sprite.raycast = () => undefined
    fixture.add(sprite)
    halos.push(sprite)
  }
  let rx, rz, strength, sourceHeight
  if (kind === 'light') {
    const radius = clamp(span * .095, .176, .424)
    if (room.type === 'living') {
      // Keep the television visible through the centre of this annular light
      // in the angled living-room view.
      ring(radius, .026, -.026, gold)
      ring(radius, .032, -.081, emit)
      ring(radius + .018, .008, -.053, metal)
    } else {
      cyl(radius * .82, -.03, .06, white)
      cyl(radius, -.078, .044, gold)
      cyl(radius * .97, -.121, .058, emit, 0, 0, radius * .935)
      ring(radius * .93, .012, -.056, emit)
      ring(radius * .865, .006, -.151, gold)
    }
    halo(0, -.106, radius * 4.6)
    rx = Math.min(h * 1.23, room.w * .81)
    rz = Math.min(h * 1.23, room.d * .81)
    sourceHeight = h - .15
    strength = .18
  } else if (kind === 'spot') {
    cyl(.087, -.015, .03, metal)
    cyl(.073, -.071, .095, metal)
    ring(.078, .008, -.025, gold)
    ring(.059, .009, -.121, gold)
    cyl(.053, -.124, .009, emit)
    cyl(.049, 0, .003, emit)
    halo(0, -.127, .49)
    rx = rz = Math.min(h * .425, span * .65)
    sourceHeight = h - .13
    strength = .235
  } else {
    const step = clamp(room.w * .131, .259, .492)
    const canopy = step * 2 + .116
    add(new BoxGeometry(canopy, .04, .096), metal, 0, -.02, 0)
    for (const i of [-1, 0, 1]) {
      const a = i * step
      const y = -clamp(h * .34, .48, .91) + Math.abs(i) * .146
      const r = Math.min(.14, step * .434)
      cyl(.008, (y + r) / 2, -y - r, metal, a)
      cyl(.037, y + r, .087, gold, a)
      add(new SphereGeometry(r, 24, 14), emit, a, y, 0)
      cyl(r * .4, y + .75 * r, .54 * r, gold, a, 0, r * .914)
      ring(r * .91, .009, y + .48 * r, metal, a)
      halo(a, y, r * 5.2)
    }
    rx = Math.min(2.12, room.w * .68)
    rz = Math.min(1.54, room.d * .54)
    sourceHeight = h - .82
    strength = .17
  }
  fixture.scale.y = Math.min(1, h / (kind === 'pendant' ? 1.15 : .17))
  const pool = footprint(room, x, z, rx, rz, map, colour)
  group.add(pool)
  const bounce = furnitureLight(group, x, z, sourceHeight, rx, rz, warm)
  return ({ value, focus, top, points, ceiling, daylight = 1 }) => {
    const level = clamp(value(d) / 100, 0, 1)
    const response = 1 - .63 * clamp(daylight, 0, 1)
    fixture.visible = !!(ceiling || focus || points || (kind === 'pendant' && !top))
    emit.color.copy(off).lerp(lit, Math.sqrt(level))
    haloMaterial.opacity = level * response * .42
    for (const halo of halos) halo.visible = level > 0
    pool.visible = level > 0
    pool.material.opacity = level * response * strength
    bounce?.(level * response * .34)
  }
}
