import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, DataTexture, Euler,
  Float32BufferAttribute, Group, LinearFilter, LinearMipmapLinearFilter, Matrix4,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, SphereGeometry,
  CatmullRomCurve3, MeshPhongMaterial, Quaternion, TubeGeometry, Vector3
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { themes } from './decor.js'

// All dimensions are in metres. Horizontal axes are x and z. The parent
// provides the floor, architecture, light sources and automation devices.
const layouts = {
  living: [5.8, 4.7], dining: [3.6, 3.9], kitchen: [3.6, 3.1],
  bedroom: [4.3, 4], kids: [3.7, 3.6], study: [3.4, 3.6],
  bath: [2.4, 2.7], entry: [2.4, 2.5], balcony: [3.6, 1.65]
}
const ivory = '#f7f4ec', coal = '#343333'
const cream = '#d9c9b6', clay = '#a57c62', leaves = ['#52604a', '#7c845c', '#3f5143', '#8d957a']
const tau = 2 * Math.PI
const sides = [-1, 1]
const white = 0, oak = 1, linen = 2, weave = 3
const tint = (c, s) => new Color(c).multiplyScalar(s)
const { sin, cos, abs, max, min, exp, PI } = Math
const axisY = new Vector3(0, 1, 0)
const signedPower = (t, n) => Math.sign(t) * abs(t) ** n

// A regular patch for textile folds, bent foliage and turned pieces. Positions
// and normals stay in model space. Optional shade carries local contact colour
// into the same vertex buffer as the material atlas.
function patch(cols, rows, sample, backFace = false) {
  const pos = [], uv = [], shade = [], indices = []
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const u = i / cols, v = j / rows
    const [x, y, z, tone = 1, s = u, t = v] = sample(u, v, i, j)
    pos.push(x, y, z)
    shade.push(tone)
    uv.push(s, t)
    if (i === cols || j === rows) continue
    const a = j * (cols + 1) + i, b = a + cols + 1
    indices.push(a, a + 1, b, b, a + 1, b + 1)
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3))
  geo.setAttribute('shade', new Float32BufferAttribute(shade, 1))
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  // Thin leaves and draped fabric need two faces without changing every
  // material in the room to DoubleSide.
  if (backFace) {
    const count = pos.length / 3
    const normals = geo.attributes.normal.array
    const n = Array.from(normals)
    for (let i = 0; i < normals.length; i++) n.push(-normals[i])
    for (let i = 0, end = indices.length; i < end; i += 3) {
      indices.push(count + indices[i + 2], count + indices[i + 1], count + indices[i])
    }
    geo.setAttribute('position', new Float32BufferAttribute(pos.concat(pos), 3))
    geo.setAttribute('normal', new Float32BufferAttribute(n, 3))
    geo.setAttribute('shade', new Float32BufferAttribute(shade.concat(shade), 1))
    geo.setAttribute('uv', new Float32BufferAttribute(uv.concat(uv), 2))
    geo.setIndex(indices)
  }
  return geo
}

// Sample a cross-section from the underside, over the rim and into the bowl.
// A power below one changes an ellipse into a soft-cornered rectangle.
function turned(a, b, profile, power = 1, segments = 40) {
  const geo = patch(segments, profile.length - 1, (u, v, i, j) => {
    const [radius, y, shade = 1] = profile[j]
    const angle = tau * u
    const x = signedPower(cos(angle), power) * radius
    const z = -signedPower(sin(angle), power) * radius
    return [a * x, y, b * z, shade, .5 + x / 2, .5 - z / 2]
  })
  const n = geo.attributes.normal
  for (let j = 0; j < profile.length; j++) {
    const start = j * (segments + 1), end = start + segments
    const smooth = new Vector3().fromBufferAttribute(n, start).add(new Vector3().fromBufferAttribute(n, end)).normalize()
    for (const i of [start, end]) n.setXYZ(i, smooth.x, smooth.y, smooth.z)
  }
  return geo
}

// Bake the pigment before transforming the part. A stone edge, a hand-painted
// landscape and the upholstery can share a material and a single draw call.
function pigment(geo, sample) {
  const { position, uv } = geo.attributes
  const pixels = new Float32Array(position.count * 3)
  for (let i = 0; i < position.count; i++) {
    const c = sample(uv.getX(i), uv.getY(i), position.getX(i), position.getY(i), position.getZ(i))
    pixels.set([c.r, c.g, c.b], i * 3)
  }
  geo.setAttribute('pigment', new Float32BufferAttribute(pixels, 3))
  return geo
}

// Four tiles in one atlas. No external media or network requests. The small
// inset on each UV rectangle keeps linear filtering away from neighbouring tiles.
const tile = 128
const atlasSize = tile * 2
let atlasBytes
function materialAtlas() {
  if (!atlasBytes) {
    atlasBytes = new Uint8Array(atlasSize * atlasSize * 4)
    let seed = 177
    const noise = () => ((seed = seed * 16807 % 2147483647) / 2147483647)
    for (let j = 0; j < tile; j++) {
      for (let i = 0; i < tile; i++) {
        const u = i / tile, v = j / tile
        const grain = Math.sin(9 * u + 3 * v) * .05 + .015 * Math.sin(15 * u + v * 8)
        const fleck = (noise() - .5) * 28
        const yarn = 228 + 11 * Math.sin(j * 2.6) + 9 * Math.sin(i * 2.6) + fleck
        const border = Math.min(u, v, 1 - u, 1 - v)
        const band = (border < .07 && border > .04) || (border < .11 && border > .1)
        const arc = Math.hypot(u - .76, v - .28)
        const stripe = (arc < .3 && arc > .15) || (u < .32 && v > .58)
        const values = [
          255,
          215 + 17 * Math.sin(v * 95 + grain * 38) + 9 * Math.sin(v * 29 + grain * 28) + fleck * .45,
          yarn, yarn * (band ? .49 : stripe ? .77 : 1)
        ]
        for (let k = 0; k < 4; k++) {
          const index = 4 * ((j + (k >> 1) * tile) * atlasSize + i + (k % 2) * tile)
          const level = Math.min(255, Math.round(values[k]))
          atlasBytes[index] = atlasBytes[index + 1] = atlasBytes[index + 2] = level
          atlasBytes[index + 3] = 255
        }
      }
    }
  }
  const map = new DataTexture(atlasBytes, atlasSize, atlasSize)
  map.magFilter = LinearFilter
  map.minFilter = LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.needsUpdate = true
  return map
}

// A small procedural night landscape. The same texture supplies a dim surface
// reflection when the display is off and a luminous picture in cinema mode.
function nightScene() {
  const w = 256, h = 144
  const pixels = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h
      const water = v < .34
      const ripple = water ? .025 * Math.sin(159 * v + u * 8) + .018 * Math.cos(372 * v) : 0
      const a = u + ripple, b = water ? .78 - v * 1.3 : v
      const radius = Math.hypot((a - .69) * w / h, b - .718)
      let brightness = .15 + .61 * (1 - b) + .28 * Math.exp(-5 * radius)
      if (radius < .125) brightness = 1
      if (b < .52 + .12 * Math.cos(12 * a) + .025 * Math.sin(67 * a)) brightness = .148
      if (b < .394 + .089 * Math.sin(18 * a) + .02 * Math.cos(43 * a)) brightness = .04
      if (water) brightness *= .53 + .23 * Math.sin(246 * v + 10 * a)
      const i = (y * w + x) * 4
      pixels[i] = Math.round(255 * brightness * brightness)
      pixels[i + 1] = Math.round(255 * brightness)
      pixels[i + 2] = Math.round(255 * brightness ** .8)
      pixels[i + 3] = 255
    }
  }
  const map = new DataTexture(pixels, w, h)
  map.magFilter = map.minFilter = LinearFilter
  map.needsUpdate = true
  return map
}

// Bake all static props into one indexed mesh per room. Unlike reparenting
// hundreds of meshes, this keeps rotation of a furnished floor responsive.
function batch() {
  const pos = [], normal = [], uv = [], rgb = [], indices = []
  let base = new Matrix4()
  const move = (x, y, z, yaw, pitch = 0, roll = 0) =>
    new Matrix4().makeRotationFromEuler(new Euler(pitch, yaw, roll, 'YXZ')).setPosition(x, y, z)
  function local(x, y, z, yaw, fn, pitch = 0, roll = 0) {
    const previous = base
    base = previous.clone().multiply(move(x, y, z, yaw, pitch, roll))
    try { fn() } finally { base = previous }
  }
  function part(geo, c, x, y, z, texture, yaw = 0, pitch = 0, roll = 0) {
    geo.applyMatrix4(base.clone().multiply(move(x, y, z, yaw, pitch, roll)))
    const color = new Color(c)
    const first = pos.length / 3
    const a = geo.attributes
    const offsetX = (texture % 2) * .5 + .012
    const offsetY = (texture >> 1) * .5 + .012
    for (let i = 0; i < a.position.count; i++) {
      const height = a.position.getY(i), ny = a.normal.getY(i)
      pos.push(a.position.getX(i), height, a.position.getZ(i))
      normal.push(a.normal.getX(i), ny, a.normal.getZ(i))
      uv.push(offsetX + a.uv.getX(i) * .476, offsetY + a.uv.getY(i) * .476)
      const factor = (1 - .22 * max(0, 1 - height * 4)) * (1 + min(0, ny) * .26) * (a.shade?.getX(i) ?? 1)
      if (a.pigment) {
        rgb.push(a.pigment.getX(i) * factor, a.pigment.getY(i) * factor, a.pigment.getZ(i) * factor)
      } else rgb.push(color.r * factor, color.g * factor, color.b * factor)
    }
    if (geo.index) {
      for (const i of geo.index.array) indices.push(first + i)
    } else {
      for (let i = 0; i < a.position.count; i++) indices.push(first + i)
    }
    geo.dispose()
  }
  function finish(material) {
    const model = new BufferGeometry()
    model.setIndex(indices)
    for (const [name, data, size] of [['position', pos, 3], ['normal', normal, 3], ['uv', uv, 2], ['color', rgb, 3]]) {
      model.setAttribute(name, new Float32BufferAttribute(data, size))
    }
    const mesh = new Mesh(model, material ?? new MeshStandardMaterial({
      vertexColors: true, map: materialAtlas(), roughness: .84
    }))
    mesh.name = 'furniture'
    mesh.castShadow = mesh.receiveShadow = true
    return mesh
  }
  return { local, part, finish }
}

// Bake footprints to one transparent layer. Each footprint is a rounded
// rectangle with its own penumbra, clipped at the interior edge of the room.
function contactLayer(w, d, footprints) {
  const size = 128
  const data = new Uint8Array(size * size * 4)
  for (const [x, z, width, depth, weight, blur] of footprints) {
    const u = (x / w + .5) * size, v = (.5 - z / d) * size
    const du = (width * .5 + blur) / w * size, dv = (depth * .5 + blur) / d * size
    for (let j = Math.max(0, Math.floor(v - dv)); j < Math.min(size, v + dv); j++) {
      for (let i = Math.max(0, Math.floor(u - du)); i < Math.min(size, u + du); i++) {
        const rx = Math.max(0, Math.abs(i + .5 - u) * w / size - width * .5)
        const rz = Math.max(0, Math.abs(j + .5 - v) * d / size - depth * .5)
        const a = Math.max(0, 1 - Math.hypot(rx, rz) / blur)
        const k = (j * size + i) * 4 + 3
        data[k] = Math.min(188, data[k] + (255 - data[k]) * weight * a * a * (3 - 2 * a))
      }
    }
  }
  const mask = new DataTexture(data, size, size)
  mask.magFilter = mask.minFilter = LinearFilter
  mask.needsUpdate = true
  const plane = new Mesh(new PlaneGeometry(w, d), new MeshBasicMaterial({
    map: mask, transparent: true, depthWrite: false, opacity: .85
  }))
  plane.rotation.x = -Math.PI / 2
  plane.position.y = .032
  plane.name = 'contact-shadow'
  plane.raycast = () => undefined
  return plane
}

export function furnish(group, room, palette = {}) {
  if (!group?.isObject3D || !Number.isFinite(room?.w) || !Number.isFinite(room?.d) || room.w <= 0 || room.d <= 0) {
    throw new TypeError('软装需要有效的房间尺寸和场景容器')
  }
  const noir = palette.scheme === 'noir', ink = palette.scheme === 'ink'
  const defaults = noir ? themes.noir : ink ? themes.ink : themes.atelier
  const { wood = defaults.wood, fabric = defaults.fabric, accent = defaults.accent, rug = defaults.rug,
    stone = defaults.stone, metal: brass = defaults.metal } = palette
  const walnut = tint(wood, noir ? .68 : .56)
  const kind = Object.hasOwn(layouts, room.type) ? room.type : 'study'
  const span = Math.max(room.w, room.d)
  const corridor = kind === 'entry' && span > Math.min(room.w, room.d) * 1.7
  const deck = kind === 'balcony' && span >= 7.86 && min(room.w, room.d) >= 1.58
  const [w, d] = corridor ? [Math.max(3, Math.min(12, span)), 1.6]
    : deck ? [min(span / 1.18, 8.14), 1.65] : layouts[kind]
  const generous = room.w * room.d >= ({ bedroom: 21, dining: 21, living: 31 }[kind] ?? 24)
    && min(room.w, room.d) >= 4.16
  const assembly = new Group()
  assembly.name = 'furnishing'
  const footprints = []
  const { part, local, finish } = batch()
  const shadow = (x, z, a, b, weight = .42, blur = .24) => footprints.push([x, z, a, b, weight, blur])
  const box = (x, y, z, a, h, b, c, r = 0, tex = white, ...rotation) => {
    const geo = r ? new RoundedBoxGeometry(a, h, b, r > .06 ? 3 : r > .023 ? 2 : 1, r) : new BoxGeometry(a, h, b)
    part(geo, c, x, y, z, tex, ...rotation)
  }
  const cyl = (x, y, z, r, h, c, base = r, ...rotation) =>
    part(new CylinderGeometry(r, base, h, r < .04 ? 8 : r < .16 ? 24 : 48), c, x, y, z, white, ...rotation)
  const oval = (x, y, z, a, h, b, c, ...rotation) =>
    part(new SphereGeometry(1, 18, 12).scale(a, h, b), c, x, y, z, white, ...rotation)
  function rod(p, q, r, c, tip = r) {
    const a = new Vector3(...p), b = new Vector3(...q)
    const dir = b.clone().sub(a)
    const geo = new CylinderGeometry(tip, r, dir.length(), r > .009 ? 10 : 5)
    geo.applyQuaternion(new Quaternion().setFromUnitVectors(axisY, dir.normalize()))
    const mid = a.lerp(b, .5)
    part(geo, c, mid.x, mid.y, mid.z, white)
  }
  function pipe(points, r, c, closed = false, steps = points.length * 2) {
    const path = new CatmullRomCurve3(points.map(p => new Vector3(...p)), closed)
    path.arcLengthDivisions = max(16, 2 * steps)
    part(new TubeGeometry(path, steps, r, r > .009 ? 8 : 4, closed), c, 0, 0, 0, white)
  }
  function pottery(x, y, z, a, h, c, shape) {
    const profile = shape.map(([r, t, shade = 1]) => [r, t * h, shade])
    part(turned(a, a, profile, 1, a < .08 ? 18 : 34), c, x, y, z, white)
  }
  function slab(x, y, z, a, b, thickness, power, colour = stone, yaw = 0) {
    const profile = [[.001, -thickness], [.89, -thickness], [.982, -.78 * thickness], [1, -.57 * thickness],
      [1, -.266 * thickness], [.992, -.068 * thickness], [.978, 0]]
    const rings = a > .58 ? 32 : 21
    for (let i = 1; i <= rings; i++) profile.push([max(.0001, .978 * (1 - i / rings)), 0])
    const top = turned(a, b, profile, power, a > .58 ? 96 : 64)
    const body = new Color(colour), seam = new Color(noir ? '#e9cc9e' : ink ? '#eff5db' : '#8f7659')
    const wash = new Color(), phase = 7 * x + 3 * z
    pigment(top, (u, v, px, py, pz) => {
      const stoneX = px * 1.32 + phase, stoneZ = pz + phase * .39
      const ripple = .046 * sin(14 * stoneX + 11 * stoneZ) + .015 * sin(44 * stoneX - 18 * stoneZ)
      const knot = stoneZ - .35 * stoneX + .19 * sin(4 * stoneX) + ripple
      const vein = 1 - abs(sin(knot * 8 + .42 * cos(9 * stoneX)))
      const stratum = sin(knot * 18) * .057 + cos(knot * 43 + 16 * ripple) * .04
      const grain = sin(157 * stoneX + 167 * stoneZ) * .027
      wash.copy(body).multiplyScalar(1 + grain + stratum + .063 * sin(knot * 4))
      return wash.lerp(seam, (noir ? .314 : .31) * vein ** 7 + (ink ? .16 : .044) * vein)
    })
    part(top, colour, x, y, z, white, yaw)
    const trim = turned(a, b, [[.975, -thickness * .94], [.988, -thickness * .835], [.993, -thickness * .71]], power, 64)
    part(trim, brass, x, y, z, white, yaw)
  }

  // A little stoneware service. Water, porcelain and the recessed interiors
  // are separate profiles, so the tea remains visible in the overhead view.
  function tea(x, y, z, size, yaw = 0) {
    local(x, y, z, yaw, () => {
      const tray = turned(.254 * size, .152 * size, [[.001, 0], [.946, 0], [1, .019], [.987, .028],
        [.942, .027], [.91, .012], [.001, .012]], .39, 36)
      part(tray, walnut, 0, 0, 0, oak)
      for (let i = -3; i <= 3; i++) {
        box(0, .014, .031 * i * size, .42 * size, .004, .003, tint(wood, .36))
      }
      const bowl = [[.001, 0], [.461, 0], [.636, .164], [.938, .776], [1, 1], [.933, .985], [.763, .681], [.001, .424]]
      for (const sign of sides) {
        const cx = .134 * size, cz = sign * .062 * size
        pottery(cx, .017, cz, .042 * size, .057 * size, ivory, bowl)
        cyl(cx, .017 + .042 * size, cz, .036 * size, .002, '#966128')
      }
      const glaze = ink ? accent : clay
      const potX = -.064 * size
      pottery(potX, .017, 0, .078 * size, .116 * size, glaze, [[.001, .003], [.62, .003],
        [.94, .17], [1, .369], [.939, .566], [.641, .805], [.63, .86], [.79, .889], [.52, .974], [.001, 1]])
      oval(potX, .017 + .122 * size, 0, .014 * size, .012 * size, .014 * size, brass)
      const profile = points => points.map(([u, v]) => [potX + u * size, .017 + v * size, 0])
      pipe(profile([[-.062, .041], [-.111, .033], [-.135, .068], [-.11, .098], [-.049, .091]]), .009 * size, glaze)
      pipe(profile([[.052, .036], [.084, .043], [.104, .086], [.136, .112]]), .015 * size, glaze)
    })
  }
  function mat(x, z, a, b, c = rug) {
    const area = a * b
    box(x, .012, z, a, .018, b, tint(c, .66), .006, linen)
    const large = area > 2
    const top = patch(large ? 48 : 14, large ? 32 : 12, (u, v) => {
      const border = min(u, v, 1 - u, 1 - v)
      const radius = Math.hypot((u - .13) * 1.28, v - .75)
      const wave = sin((u + v) * 35 + sin(17 * v)) * .0009
      const graphic = noir ? (border < .057 || abs(border - .087) < .011)
        : ink ? abs(sin(39 * (v + .057 * sin(10 * u + 2 * v) + .142 * u))) < .26
        : (abs(radius - .79) < .063 || abs(radius - .66) < .014)
      const shade = border < .015 ? .72 : large && graphic ? (noir ? .531 : .803) : .98 + .02 * sin(71 * u) * cos(63 * v)
      const uv = kind === 'bedroom' ? [1 - u, v] : kind === 'study' ? [v, u] : [u, v]
      return [(u - .5) * a, .025 + wave, (.5 - v) * b, shade, ...uv]
    })
    part(top, c, x, 0, z, large && !ink && !noir ? weave : linen)
    if (noir && large) for (const sign of sides) {
      for (const inset of [.048, .094]) {
        const l = a * (1 - inset * 2), d = b * (1 - inset * 2)
        box(x, .027, z + sign * d / 2, l, .002, .009, tint(brass, .81))
        box(x + sign * l / 2, .027, z, .009, .002, d, tint(brass, .81))
      }
    }
    if (large && kind !== 'entry') {
      const count = min(68, Math.floor(b * 25))
      for (const sign of sides) for (let i = 0; i < count; i++) {
        const edge = x + sign * a / 2
        const pz = z + ((i + .5) / count - .5) * b
        rod([edge, .015, pz], [edge + sign * (.027 + .009 * cos(7 * i)), .009, pz + sin(i) * .008], .006, tint(c, .91), .004)
      }
    }
    shadow(x, z, a - .03, b - .03, .07, .09)
  }

  // A pair of inflated cloth panels share a pinched, sewn edge. The fold
  // ridges die away from the edge, with independent phases for every cushion.
  function cushion(x, y, z, width, depth, height, c, yaw = 0, pitch = 0, roll = 0, firm = false) {
    const phase = x * 3 + y * 12 + z * 7
    const firmness = firm ? .228 : .448
    const panel = (u, v, face) => {
      const a = sin((u - .5) * PI), b = sin((v - .5) * PI)
      const dx = 1 - a * a, dz = 1 - b * b
      const squeeze = firm ? .01 : .047
      const rimX = 1 - .094 * abs(b) ** 12 - squeeze * dz
      const rimZ = 1 - .094 * abs(a) ** 12 - squeeze * dx
      const ridgeX = (sin(b * 13 + phase + dx * 2.2) + .33 * cos(34 * b - dx * 7)) * exp(-dx * 4)
      const ridgeZ = (cos(a * 18 - phase - dz * 4) + .36 * sin(33 * a + dz * 5)) * exp(-dz * 4)
      const flat = 1 - (firm ? .016 : .057) * cos(a * 4.52 + phase) * sin(b * 3.51 + phase)
      const tug = (ridgeX + ridgeZ) * (firm ? .033 : .137)
      const bulge = max(0, dx * dz) ** firmness * (flat + tug)
      const seam = height * .039 * (sin(a * 5 + phase) * b + cos(b * 4 + phase) * a)
      return [a * width * .5 * rimX, seam + face * height * .5 * bulge, -b * depth * .5 * rimZ,
        .83 + .17 * bulge + tug * .19, u, v]
    }
    local(x, y, z, yaw, () => {
      for (const face of sides) {
        const grid = face > 0 ? (firm ? 18 : 21) : 13
        const geo = patch(grid, grid, (u, v) => panel(u, face > 0 ? v : 1 - v, face))
        part(geo, c, 0, 0, 0, linen)
      }
      const hem = []
      for (const edge of [t => [t, 0], t => [1, t], t => [1 - t, 1], t => [0, 1 - t]]) {
        for (let k = 0; k < 11; k++) {
          const t = .5 - .5 * cos(k * PI / 11)
          hem.push(panel(...edge(t), 0).slice(0, 3))
        }
      }
      pipe(hem, firm ? .006 : .0045, tint(c, .69), true, 68)
    }, pitch, roll)
  }

  // Fabric follows a rounded mattress edge and then falls freely under gravity.
  // The foot and side drops are blended so the corners gather into a fold.
  function linenLayers(x, back, width, cover, kid) {
    const edge = width / 2
    const bias = kid ? .6 : -.8
    function drape(u, v, layer) {
      const scarf = layer === 2, fold = layer === 1
      const t = 2 * u - 1
      const raw = t * (edge + (scarf ? .427 + t * .069 : .292))
      const z = scarf ? 1.494 + .587 * v + t * .11 + .028 * sin(t * 3 + v * 7)
        : fold ? .692 + .256 * v + .047 * sin(3 * raw)
        : .696 + 1.76 * v + .05 * sin(3 * raw) * (1 - v)
      const sx = max(0, abs(raw) - edge + .021)
      const sz = max(0, z - 2.116)
      const drop = max(sx, sz) + .182 * min(sx, sz)
      const crease = .021 * sin(15 * raw + sin(z * 3) * 2 + bias) * sin(z * 4.8 + raw)
        + .009 * cos(29 * raw - z * 4.6) * sin(z * 7.1 + raw * 8)
        + .006 * sin(44 * raw + sin(z * 9))
      const foldHeight = fold ? .047 + .042 * sin(PI * v) : 0
      const cloth = scarf ? .062 + .016 * cos(21 * v + t) + .012 * sin(34 * v + t * 4) : 0
      const sideRipple = .021 * cos(22 * z + raw * 5) + .016 * sin(31 * z - raw)
      const bend = .114 + cloth + foldHeight + sideRipple
      const px = raw - Math.sign(raw) * (sx - bend * (1 - exp(-sx * 10)))
      const pz = z - sz + (.124 + crease + cloth) * (1 - exp(-sz * 10))
      const py = .676 + crease + cloth + foldHeight - drop + .059 * (1 - exp(-drop * 14))
        - .043 * abs(t) ** 3 + .015 * sin(7 * z + raw * 4)
      const hem = min(v, 1 - v)
      const shade = (1 + 1.6 * crease - min(.2, drop * .56)) * (scarf && hem < .053 ? .79 : 1)
      return [x + px, py, back + pz, shade, u, v]
    }
    for (let layer = 0; layer < 3; layer++) {
      const c = layer === 0 ? fabric : layer === 1 ? ivory : cover
      const surface = patch(50, [37, 9, 22][layer], (u, v) => drape(u, 1 - v, layer), true)
      part(surface, c, 0, 0, 0, linen)
      for (const v of [0, 1]) {
        const seam = Array.from({ length: 43 }, (_, j) => drape(j / 42, v, layer).slice(0, 3))
        pipe(seam, layer === 2 ? .007 : .008, tint(c, .85), false, 52)
      }
      for (const u of [0, 1]) {
        const seam = Array.from({ length: 19 }, (_, j) => drape(u, j / 18, layer).slice(0, 3))
        pipe(seam, .008, tint(c, .86), false, 24)
        if (layer !== 2) continue
        for (let i = 0; i < 21; i++) {
          const [px, py, pz] = drape(u, (i + .5) / 21, layer)
          rod([px, py, pz], [px + .008 * sin(i), py - .041 - .008 * cos(i), pz + .012], .004, tint(c, 1.08), .002)
        }
      }
    }
  }

  // Varied, deterministic silhouettes. Blades are bent and have raised veins,
  // so foliage remains legible when the room is seen from directly above.
  function plant(x, y, z, s, pot = ivory, species = 'reed') {
    if (!y) shadow(x, z, .277 * s, .277 * s, .48, .245 * s)
    const phase = (x + y * 1.37 + z * .71) * 8
    const rand = i => .5 + .5 * sin((i + 1.33) * 43.73 + phase)
    const root = .365
    const broad = species === 'monstera'
    const tree = species === 'olive'
    const branch = species === 'branch'
    const potColor = tree ? '#bab4a8' : pot
    local(x, y, z, 0, () => {
      const profile = tree || broad
        ? [[.001, .014], [.782, .014, .59], [.804, .033], [.984, .947], [1, .986], [.99, 1], [.912, 1], [.869, .899, .45]]
        : [[.001, .01], [.581, .01], [.776, .066], [.967, .24], [1, .48], [.92, .618], [.53, .84], [.474, .99], [.385, 1], [.331, .89]]
      const r = tree || broad ? .208 : .183
      pottery(0, 0, 0, r * s, .412 * s, potColor, profile)
      cyl(0, root * s, 0, r * s * (tree || broad ? .938 : .47), .013 * s, '#40372e')
      const scale = p => p.map(t => t * s)
      const twig = (a, b, size, c, end = size) => rod(scale(a), scale(b), size * s, c, end * s)
      const leaf = (start, theta, long, wide, rise, bend, c, split = false) => {
        const geo = patch(split ? 6 : 2, split ? 39 : 4, (u, v, col, row) => {
          const axis = u * 2 - 1
          const tilt = .16 * sin(6 * v + theta)
          // Cut narrow, staggered notches towards the base of each vein.
          // Keep the midrib continuous so the surface can fold along it.
          const phase = row + (axis > 0 ? 3 : 0) + Math.round(2 * sin(theta))
          const gap = split && v > .12 && v < .81 && phase % 8 === 0
          const fork = split && gap ? .42 + .23 * sin(theta + v * 11) : 1
          const taper = split ? (1.15 - v * .46) * (.97 + .035 * sin(31 * v + theta)) : 1
          const spread = sin(v * PI) ** (split ? .54 : .85) * wide * fork * taper
          const curve = v * long + (split ? (v - .29) * spread * abs(axis) * .437 : 0)
          const px = start[0] + cos(theta) * (spread * axis + tilt * curve) + sin(theta) * curve
          const pz = start[2] - sin(theta) * (spread * axis + tilt * curve) + cos(theta) * curve
          const curl = split ? .39 - .26 * abs(axis) + .35 * axis * sin(theta + 2 * v) : .32
          const py = start[1] + rise * v + sin(v * PI) * bend + abs(axis) * spread * curl
          return [px * s, py * s, pz * s, .71 + v * .25 + axis * .14 + (split && !axis ? .19 : 0)]
        }, true)
        part(geo, c, 0, 0, 0, white)
      }
      if (tree || branch) {
        const thick = tree ? .027 : .012
        const stems = tree ? 3 : 2
        for (let stem = 0; stem < stems; stem++) {
          const theta = phase + stem * 2.1
          const height = (tree ? 2.13 : 1.697) - .161 * stem
          let prev = [0, root, 0]
          for (let k = 0; k < 5; k++) {
            const reach = (.077 + .033 * stem) * (k + 1) / 3
            const tip = [sin(theta + .48 * cos(k * 2)) * reach, root + (height - root) * (k + 1) / 5,
              cos(theta + .344 * sin(k * 2)) * reach]
            twig(prev, tip, thick * (1 - k * .16), walnut, thick * (.84 - k * .16))
            prev = tip
            if (k === 0) continue
            for (let i = 0; i < 2; i++) {
              const n = k * 2 + stem * 17 + i, angle = phase + n * 2.398
              const len = (.32 + .115 * rand(n)) * (k === 4 ? .56 : 1)
              const apex = [tip[0] + len * sin(angle), tip[1] + .12 + .203 * rand(n + 4), tip[2] + len * cos(angle)]
              const mid = [(tip[0] + apex[0]) / 2, (tip[1] + apex[1]) / 2 - .039, (tip[2] + apex[2]) / 2]
              twig(tip, mid, .009, '#69533e', .005)
              twig(mid, apex, .005, '#63583c', .002)
              for (let l = 0; l < 6; l++) {
                const q = l / 6, origin = mid.map((p, j) => p + q * (apex[j] - p))
                const turn = angle + (l % 2 ? 1 : -1) * (1.57 - .211 * l)
                leaf(origin, turn, .108 + .061 * rand(n + l), tree ? .029 : .051, .016 + .09 * rand(3 * n + l),
                  .033, leaves[(n + l) % 4])
                if (tree && l % 2 === 0) {
                  const sprout = [origin[0] + sin(turn) * .119, origin[1] + .119, origin[2] + cos(turn) * .119]
                  twig(origin, sprout, .0035, '#61553c', .002)
                  leaf(sprout, turn + .652, .094, .027, .043, .024, leaves[(n + l + 1) % 4])
                  leaf(sprout, turn - .551, .106, .025, .062, .031, leaves[(n + l + 2) % 4])
                }
              }
            }
          }
        }
      } else if (broad) {
        for (let i = 0; i < 9; i++) {
          const theta = phase + i * 2.399
          const spread = .117 + .234 * (1 - i / 9)
          const tip = [sin(theta) * spread, .859 + .086 * i, cos(theta) * spread]
          const knee = [tip[0] * .26, (tip[1] + root) * .5, tip[2] * .26]
          twig([0, root, 0], knee, .013, leaves[2], .009)
          twig(knee, tip, .009, leaves[2], .006)
          leaf(tip, theta, .37 + .079 * rand(i), .158 + .059 * rand(i + 3), -.196 + i * .044, .106, leaves[i % 3], true)
        }
      } else {
        for (let i = 0; i < 11; i++) {
          const a = phase + i * 2.4
          const width = .107 + .308 * rand(i)
          const tip = [sin(a) * width, .986 + .321 * rand(i + 6), cos(a) * width]
          const head = [.104 * sin(a), .101 + rand(i + 4) * .271, .104 * cos(a)]
          const c = ['#cebba1', '#bb9c76', '#e0d0bc', '#b99f82'][i % 4]
          twig([0, root, 0], tip, .008, '#928167', .004)
          twig(tip, tip.map((p, j) => p + head[j]), .026, c, .009)
          for (let j = 0; j < 4; j++) {
            const start = tip.map((p, k) => p + head[k] * j * .17)
            leaf(start, a + j * 1.573, .053, .02, head[1] * .514, .024, tint(c, 1.05))
          }
        }
      }
    })
  }
  function books(x, y, z, count, standing = false) {
    const covers = [walnut, '#c7bbac', '#4a4945', accent, ivory, '#988373', '#595851']
    const start = Math.floor(abs(43 * x - 45 * z)) % covers.length
    for (let i = 0; i < count; i++) {
      const h = .19 + (i * 13 % 7) * .013
      const c = covers[(start + i) % covers.length]
      if (standing) {
        box(x + .052 * i, y + h / 2, z, .049, h, .165, c)
        box(x + .052 * i, y + h * .75, z + .084, .038, .009, .002, ivory)
      } else {
        const yaw = sin(x * 16 + i) * .23
        box(x, y + .018 + i * .036, z, .256, .03, .185, ivory, 0, white, yaw)
        box(x, y + .034 + i * .036, z, .263, .005, .194, c, 0, white, yaw)
        box(x + .094 * sin(yaw), y + .018 + i * .036, z + .094 * cos(yaw), .261, .034, .005, c, 0, white, yaw)
      }
    }
  }
  function art(x, y, z, width, yaw = 0) {
    local(x, y, z, yaw, () => {
      const h = width * (ink ? .826 : noir ? 1.24 : 1.102)
      box(0, h / 2, 0, width, h, .036, ink ? wood : coal, .006)
      box(0, h / 2, .019, width * .962, h * .974, .006, brass)
      box(0, h / 2, .023, width * .941, h * .947, .004, noir ? '#ac9985' : ivory)
      const offset = sin(x * 3 + z * 4)
      const field = patch(65, 54, (u, v) => {
        const brush = .97 + .049 * sin(716 * u + 315 * v) + .021 * sin(76 * u)
        return [(u - .5) * width * .846, (.068 + .864 * v) * h, .026, brush]
      })
      const colours = [ivory, brass, accent, walnut, cream, '#302c29', '#a85035', '#c4cabc', '#747d6a'].map(c => new Color(c))
      const brush = (u, v) => {
        const sun = Math.hypot(u - .597 - offset * .141, (v - .685) * h / width)
        if (ink) {
          const grain = .016 * sin(79 * u + offset) + .014 * sin(137 * u)
          const mist = .071 * sin(15 * u) + .062 * cos(5 * u + .7) + grain
          if (sun < .073) return colours[6]
          if (v < .15 + .102 * cos(8 * u) + .046 * sin(13 * u) + grain) return colours[2]
          if (v < .296 + .133 * cos(6 * u + 2.76) + .034 * sin(22 * u) + grain) return colours[8]
          if (v < .493 + mist + .114 * cos(11 * u)) return colours[7]
          return colours[0]
        }
        if (noir) {
          if (sun < .202) return colours[1]
          if (Math.hypot((u - .139) * 1.2, v - .286) < .409) return colours[6]
          if (u + v * .296 < .37 || (v < .39 && u > .61)) return colours[5]
          return v < .623 - u * .62 ? colours[3] : colours[4]
        }
        if (sun < .142) return colours[1]
        if (Math.hypot(u - .021, v - .13) < .441) return colours[2]
        if (Math.hypot(u - .666, 1.069 * v) < .503) return colours[4]
        return u < .518 && v > .383 ? colours[7] : colours[0]
      }
      const blended = new Color()
      pigment(field, (u, v) => {
        blended.setRGB(0, 0, 0)
        for (const i of sides) for (const j of sides) blended.add(brush(u + .004 * i, v + .005 * j))
        return blended.multiplyScalar(.25)
      })
      part(field, ivory, 0, 0, 0, linen)
      if (ink) {
        box(width * .345, .263 * h, .028, .047 * width, .097 * width, .002, '#954535')
      } else {
        for (let k = 0; k < 2; k++) {
          const wave = Array.from({ length: 22 }, (_, i) => {
            const t = i / 21, a = (k * .019 + .139) * cos(t * PI * 2 + offset)
            return [(a - .24 * t + .151) * width, (.109 + t * .731) * h, .028]
          })
          pipe(wave, width * .004, noir ? ivory : walnut)
        }
      }
    }, -.066)
  }

  // A loop of glazed clay on a stone plinth reads naturally from either
  // side of a cabinet, including when the room's front wall is cut away.
  function sculpture(x, y, z, yaw, c) {
    local(x, y, z, yaw, () => {
      box(0, .023, 0, .304, .046, .182, tint(walnut, .62), .011, oak)
      if (ink) {
        const disk = turned(.174, .174, [[.473, -.013], [.967, -.013], [1, -.007], [1, .007],
          [.968, .013], [.479, .013], [.445, .01], [.445, -.01], [.473, -.013]], 1, 70)
        part(disk, stone, 0, .236, 0, white, 0, PI / 2)
        for (const sign of sides) {
          cyl(.067 * sign, .083, 0, .008, .086, brass)
          cyl(.067 * sign, .112, 0, .015, .026, brass)
        }
        return
      }
      if (noir) {
        for (let k = 0; k < 2; k++) {
          const band = Array.from({ length: 44 }, (_, i) => {
            const a = i * tau / 44, b = a + PI * k
            return [.119 * cos(a), .223 + .155 * sin(a), .074 * cos(b)]
          })
          pipe(band, .022, k ? brass : '#453d38', true, 56)
        }
        oval(0, .215, 0, .052, .052, .052, brass)
        cyl(0, .122, 0, .009, .151, brass)
        return
      }
      const loop = patch(42, 16, (u, v) => {
        const a = u * tau, b = v * tau
        const radius = .053 - .023 * cos(a - .65) + .008 * sin(3 * a)
        const shape = .119 + .044 * cos(a - .23)
        const px = sin(a) * (shape + radius * cos(b)) + .028 * sin(2 * a + 1.13)
        const py = .25 - cos(a) * (.177 + radius * cos(b))
        const pz = radius * sin(b) + .023 * sin(3 * a - .6)
        return [px, py, pz, .875 + .125 * cos(b)]
      }, true)
      part(loop, c, 0, 0, 0, white)
    })
  }
  function chest(x, z, a, h, depth, yaw = 0, sink = false) {
    shadow(x, z, yaw ? depth : a, yaw ? a : depth)
    local(x, 0, z, yaw, () => {
      const fluted = ['living', 'dining', 'entry', 'bath'].includes(kind)
      const side = kind === 'bath' ? tint(wood, .81) : wood
      box(0, .068, 0, a - .147, .12, depth - .092, tint(coal, .56))
      const innerHeight = sink ? h - .18 : h
      box(0, (innerHeight + .11) / 2, 0, a, innerHeight - .13, depth, tint(side, .48), .017, oak)
      if (sink) {
        for (const sign of sides) {
          box(sign * (a / 2 - .011), h - .114, 0, .022, .217, depth, tint(side, .48), .004, oak)
          box(0, h - .114, sign * (depth / 2 - .014), a - .041, .217, .026, tint(side, .48), .004, oak)
        }
      } else {
        box(0, h - .014, 0, a + .014, .028, depth + .02, side, .009, oak)
      }
      const n = Math.ceil(a / .651)
      for (let i = 0; i < n; i++) {
        const left = (i + .5) * a / n - a / 2
        const colour = tint(side, .99 + sin(i * 1.37) * .042)
        const panel = a / n - .009
        box(left, (h + .09) / 2, depth / 2, panel, h - .163, .033, colour, .006, oak)
        if (ink && kind !== 'kitchen') {
          const hz = depth / 2 + .021
          const cy = (h + .09) / 2
          for (const sign of sides) {
            box(left, cy + sign * (h - .235) / 2, hz, panel - .056, .018, .013, walnut)
            box(left + sign * (panel - .071) / 2, cy, hz, .017, h - .232, .013, walnut)
          }
          const px = left + (i % 2 ? -1 : 1) * (panel / 2 - .102)
          cyl(px, cy, hz + .005, min(.048, (h - .242) / 3), .011, brass, undefined, 0, PI / 2)
          box(px, cy - .025, hz + .018, .016, .071, .013, walnut, .005)
        } else if (fluted && (i === 0 || i === n - 1)) {
          const ribs = Math.ceil(panel / .028)
          const face = patch(ribs * 3, 2, (u, v) => {
            const surface = .5 - .5 * cos(u * tau * ribs)
            return [(u - .5) * panel, (v - .5) * (h - .168), .003 + .009 * surface, .56 + .47 * surface]
          })
          part(face, colour, left, (h + .09) / 2, depth / 2 + .015, oak)
          if (noir) for (const sign of sides) {
            box(left + sign * (panel / 2 - .011), (h + .09) / 2, depth / 2 + .027, .009, h - .172, .01, brass)
          }
        } else {
          box(left, h - .074, depth / 2 + .024, min(.194, panel * .49), .013, .028, tint(brass, .7), .005)
        }
      }
    })
  }
  function chair(x, z, yaw, colour = fabric, lounge = false) {
    const a = lounge ? .426 : .268, b = lounge ? .405 : .249
    shadow(x, z, a * 1.56, b * 1.54, .325, .192)
    local(x, 0, z, yaw, () => {
      if (ink) {
        const y = lounge ? .317 : .421
        const height = lounge ? .802 : .879
        const plate = turned(a, b, [[.001, -.072], [.952, -.072], [1, -.043], [.998, -.012],
          [.969, 0], [.001, 0]], .374)
        part(plate, wood, 0, y, 0, oak)
        for (const i of sides) {
          for (const j of sides) {
            const foot = [i * a * .843, .015, j * b * .787]
            rod(foot, [i * a * .714, y, j * b * .721], .016, walnut, .027)
            cyl(foot[0], .021, foot[2], .017, .034, brass)
          }
          rod([i * a * .743, y - .026, -b * .647], [i * a * .749, height - .058, -b * .844], .019, wood, .024)
          rod([i * a * .793, y, b * .332], [i * a * .858, height - .205, b * .352], .017, wood)
          pipe([[i * a * .777, height - .046, -b * .834], [i * a * .951, height - .091, -b * .437],
            [i * a * .924, height - .191, b * .126], [i * a * .836, height - .202, b * .567]], .022, wood, false, 16)
          oval(i * a * .836, height - .202, b * .567, .023, .023, .023, wood)
        }
        pipe([[-a * .81, height - .053, -b * .797], [0, height, -b], [a * .81, height - .053, -b * .797]], .027, wood, false, 18)
        const panel = patch(20, 13, (u, v) => {
          const t = 2 * u - 1
          return [a * t * (.433 + .211 * v), y + .027 + v * (height - y - .049 - .038 * t * t),
            -b * (.817 + .178 * v - .159 * t * t), .88 + .094 * cos(46 * u) * sin(41 * v)]
        }, true)
        part(panel, tint(fabric, .684), 0, 0, 0, linen)
        const pad = turned(a * .884, b * .94, [[.001, .001], [.877, .001], [1, .034], [.962, .068],
          [.847, .081], [.001, .088]], .518, 32)
        part(pad, colour, 0, y, .016, linen)
        if (lounge) cushion(0, .56, -.175, .544, .388, .187, fabric, -.025, 1.08, .041)
        return
      }
      if (lounge) {
        cyl(0, .044, 0, .241, .053, coal, .253)
        cyl(0, .133, 0, .178, .166, tint(walnut, .59), .212)
      } else {
        if (noir) for (const sign of sides) {
          const a = sign * .177, b = sign * .144
          pipe([[b, .432, -.097], [a, .042, -.179], [a, .023, -.107], [a, .023, .116],
            [a, .046, .173], [b, .442, .084]], .014, brass, false, 21)
        }
        else for (const i of sides) for (const j of sides) {
          const p = [.191 * i, .014, j * .186], q = [.136 * i, .403, j * .147]
          rod(p, q, .013, tint(walnut, .64), .026)
          cyl(p[0], .019, p[2], .014, .034, brass)
        }
      }
      const y = lounge ? .177 : .365
      const base = turned(a, b, [[.001, 0], [.766, 0, .66], [.944, .021], [1, .062], [.998, .104], [.912, .129], [.001, .131]], .73)
      const tone = noir ? brass : lounge ? colour : tint(wood, .68)
      part(base, tone, 0, y, 0, lounge ? linen : oak)
      const profile = [[.76, 0], [.98, .04], [1.02, .25], [1.046, .89], [1.02, .98], [.927, 1], [.842, .966], [.806, .812], [.731, .25], [.71, 0]]
      const shape = (u, j) => {
        const [radius, t] = profile[j]
        const angle = (.5 - u) * (noir ? (lounge ? 4.513 : 3.756) : lounge ? 4.06 : 3.231)
        const h = (lounge ? .64 : .434) * (1 - (lounge ? .361 : .417) * abs(2 * u - 1) ** 1.98)
        const spread = radius * (.99 + .026 * t) + (noir ? .023 * cos(20 * PI * u) * sin(PI * t) : 0)
        return [a * sin(angle) * spread, y + .056 + t * h, -cos(angle) * b * spread - t * .048,
          .73 + .268 * t, u, t]
      }
      const shell = patch(40, profile.length - 1, (u, v, i, j) => shape(u, j), true)
      part(shell, tint(colour, .926), 0, 0, 0, linen)
      for (const end of [0, 1]) {
        const cap = patch(1, 4, (u, v, i, j) => shape(end, i ? 9 - j : j), true)
        part(cap, tint(colour, .88), 0, 0, 0, linen)
      }
      const rim = []
      for (let k = 0; k <= 18; k++) {
        const t = k / 9 - 1, angle = t * (noir ? (lounge ? 2.2565 : 1.878) : lounge ? 2.03 : 1.6155)
        const h = (lounge ? .64 : .434) * (1 - (lounge ? .361 : .417) * abs(t) ** 1.98)
        rim.push([a * sin(angle) * .947, y + .055 + h, -cos(angle) * b * .947 - .048])
      }
      pipe(rim, noir ? .007 : .004, noir ? brass : tint(colour, .67), false, 25)
      const seat = turned(a * .895, b * .931, [[.001, .054], [.851, .073], [.946, .094], [1, .131], [.955, .17], [.794, .202], [.001, .212]], .762)
      part(seat, colour, 0, y, b * .147, linen)
      if (lounge) {
        cushion(0, .525, -.138, .593, .439, .199, tint(colour, 1.12), -.057, 1.17, -.081)
        cushion(.057, .475, .007, .383, .212, .146, cream, .016, .904, -.119)
      }
    })
  }
  function sideTable(x, z, r, h, c, shiftX = 0) {
    shadow(x + shiftX, z, 1.12 * r, 1.12 * r, .26, r * .82)
    const top = turned(r, r * .936, [[.001, -.047], [.815, -.047], [.969, -.034], [.998, -.025], [1, -.008],
      [.986, -.002], [.961, 0], [.001, 0]], .95, 64)
    part(top, c, x, h, z, c === ivory ? white : oak, -.22)
    const ring = Array.from({ length: 24 }, (_, i) => {
      const angle = i / 24 * tau
      return [x + r * .716 * sin(angle), .043, z + r * .676 * cos(angle)]
    })
    pipe(ring, .012, coal, true, 48)
    for (let i = 0; i < 3; i++) {
      const angle = .211 + i * tau / 3
      const a = ring[(i * 8 + 1) % 24]
      const b = [x + r * .592 * sin(angle), h - .041, z + r * .568 * cos(angle)]
      rod(a, b, .012, coal, .014)
      cyl(a[0], .053, a[2], .014, .049, brass)
    }
  }
  function desk(x, z, length, kid = false) {
    shadow(x, z, length - .22, .45, .25)
    box(x, .756, z, length, .065, .704, wood, .026, oak)
    for (const i of sides) box(x + i * (length / 2 - .087), .36, z, .063, .72, .605, walnut, .01, oak)
    chair(x, z + .608, Math.PI, kid ? clay : accent)
    if (!kid) {
      box(x, .81, z - .12, .36, .027, .19, coal)
      box(x, .914, z - .16, .065, .25, .036, coal)
      box(x, 1.149, z - .157, .82, .453, .046, coal, .016)
      const landscape = patch(48, 34, (u, v) => {
        const distant = .481 + .11 * sin(7 * u) - .045 * sin(18 * u)
        const hill = .396 + .163 * cos(5 * u) + .036 * sin(13 * u) + .01 * sin(79 * u)
        const foreground = .216 + .079 * sin(11 * u)
        const sun = Math.hypot((u - .685) * 1.9, v - .646)
        const shade = v < foreground ? .13 : v < hill ? .26 : v < distant ? .41
          : sun < .132 ? 1.2 : 1 - .498 * v
        return [.781 * (u - .5), .412 * (v - .5), 0, shade]
      })
      part(landscape, '#a5c3c4', x, 1.149, z - .132, white)
      box(x + .049, .794, z + .114, .649, .008, .287, tint(accent, .78), .003, linen)
      box(x, .806, z + .14, .393, .016, .137, '#817f7d', .007)
      for (let row = 0; row < 5; row++) {
        for (let i = 0; i < 15; i++) {
          if (row === 4 && i > 4 && i < 10) continue
          const key = row === 4 && i === 4 ? 6 : 1
          box(x + (i + (key - 1) / 2 - 7) * .0256, .816, z + .09 + row * .025, key * .0256 - .002, .005, .023, ivory)
        }
      }
      oval(x + .295, .799, z + .144, .031, .024, .054, ivory, .119)
    } else {
      box(x, .798, z + .041, .38, .016, .281, ivory, 0, white, -.18)
      cyl(x + .278, .856, z - .175, .056, .138, accent)
      for (const i of sides) cyl(x + .025 * i + .278, .906, z - .175, .009, .204, clay, .009, 0, .24 * i)
    }
    books(x - length * .32, .79, z - .096, 3)
    if (kid) {
      box(x + length * .342, .828, z - .171, .073, .072, .075, tint(wood, 1.18), .01, oak, .13)
      cyl(x + length * .39, .823, z - .086, .035, .063, clay)
    } else plant(x + length * .35, .79, z - .096, .254, '#afab9e', 'branch')
  }

  function sofaBack() {
    const path = new CatmullRomCurve3([
      [-1.608, .749], [-1.622, 1.031], [-1.57, 1.364], [-1.433, 1.484],
      [-1.179, 1.526], [-.677, 1.557], [0, 1.571],
      [.677, 1.557], [1.179, 1.526], [1.433, 1.484], [1.57, 1.364],
      [1.622, 1.031], [1.608, .749]
    ].map(([x, z]) => new Vector3(x - .2, 0, z)))
    const section = [
      [-.123, .178], [-.098, .191], [-.032, .267], [.005, .451],
      [.004, .832], [-.004, .913], [-.03, .977], [-.067, .992],
      [-.127, 1], [-.189, .993], [-.228, .966], [-.246, .924],
      [-.257, .814], [-.262, .482], [-.257, .331], [-.242, .183],
      [-.212, .148], [-.161, .141], [-.123, .178]
    ]
    const rails = []
    for (let i = 0; i <= 68; i++) {
      const t = i / 68
      const p = path.getPointAt(t), tangent = path.getTangentAt(t)
      const end = min(1, i / 2.2, (68 - i) / 2.2)
      const slope = .352 + .178 * min(1, (p.z - .734) / .751)
      const sign = i < 34 ? -1 : 1
      p.addScaledVector(tangent, sign * .128 * cos(end * PI / 2))
      const rail = section.map(([radius, lift]) => {
        const r = (radius + .128) * sin(end * PI / 2) + lift * .022
        const rise = .492 + (lift - .492) * sin(end * PI / 2)
        return [p.x - tangent.z * r, .183 + rise * slope, p.z + tangent.x * r, .723 + .265 * rise]
      })
      rails.push(rail)
    }
    const shell = patch(68, section.length - 1, (u, v, i, j) => rails[i][j])
    part(shell, noir ? tint(accent, .848) : tint(fabric, .878), 0, 0, 0, noir ? white : linen)
    pipe(rails.map(row => row[7].slice(0, 3)), .005, noir ? brass : tint(fabric, .655), false, 92)
    if (noir) {
      pipe(rails.map(row => row[2].slice(0, 3)), .009, brass, false, 92)
      for (let k = 8; k < 66; k += 4) {
        pipe(rails[k].slice(2, 7).map(p => p.slice(0, 3)), .004, tint(accent, .48), false, 6)
      }
    }
  }

  function parlourTable(dx) {
    const size = generous ? 1.09 : 1
    if (ink) {
      shadow(dx - .047, -.187, 1.368 * size, .577 * size, .331)
      for (const sign of sides) {
        const x = -.047 + sign * .496 * size
        box(x, .19, -.187, .096, .318, .633, wood, .016, oak)
        box(x, .047, -.187, .111, .034, .648, walnut, .009, oak)
        box(x, .321, -.187, .103, .019, .651, brass, .004)
      }
      box(-.047, .355, -.187, 1.474 * size, .063, .761 * size, wood, .022, oak)
      slab(-.047, .4, -.187, .689 * size, .343 * size, .023, .242)
      tea(.049, .4, -.136, 1.12, -.104)
      plant(-.476, .401, -.257, .262, ivory, 'branch')
      return
    }
    if (noir) {
      shadow(dx - .162, -.186, 1.023 * size, .697 * size, .328)
      const plinth = turned(.442 * size, .313 * size, [[.001, .041], [.946, .041],
        [1, .056], [.979, .108], [.721, .276], [.741, .337], [.001, .338]], .562)
      part(plinth, walnut, -.162, 0, -.206, oak, -.087)
      const band = turned(.442 * size, .313 * size, [[1, .061], [.998, .082]], .562)
      part(band, brass, -.162, 0, -.206, white, -.087)
      slab(-.162, .389, -.206, .594 * size, .398 * size, .061, .471, stone, -.087)
      const second = turned(.267, .267, [[.001, 0], [.939, 0], [1, .024], [.414, .058],
        [.211, .172], [.351, .244], [.872, .279], [.876, .305], [.001, .305]])
      part(second, brass, .692, .03, -.047, white)
      slab(.692, .345, -.047, .324, .324, .035, 1, '#e9d9c5')
      shadow(dx + .692, -.047, .415, .415, .368)
      plant(-.388, .39, -.227, .31, '#a88e6e', 'branch')
      books(.021, .39, -.167, 2)
      pottery(.692, .345, -.047, .119, .056, coal, [[.001, .001], [.47, .01], [1, 1], [.938, 1], [.312, .212], [.001, .212]])
      return
    }
    shadow(dx - .125, -.243, .697 * size, .539 * size, .404)
    const column = patch(96, 5, (u, v) => {
      const a = tau * u, depth = .5 - .5 * cos(32 * a)
      const radius = (.24 + .065 * cos(PI * v) + .012 * depth) * size
      return [radius * cos(a), .031 + .292 * v, -radius * sin(a), .671 + .32 * depth]
    })
    part(column, wood, -.125, 0, -.243, oak)
    slab(-.125, .369, -.243, .532 * size, .461 * size, .056, .867, stone, -.271)
    sideTable(.62, -.031, .343, .286, walnut, dx)
    plant(-.263, .37, -.349, .303, '#a48667', 'branch')
    books(.069, .37, -.132, 2)
    pottery(.621, .286, -.032, .088, .061, ivory, [[.001, .014], [.36, .047], [1, 1], [.873, .983], [.171, .259], [.001, .251]])
  }

  function livingRoom() {
    mat(-.23, .072, generous ? 4.338 : 3.94, generous ? 3.216 : 2.96)
    chest(-.14, -1.886, 3.17, .429, .416)
    plant(-2.111, 0, -1.461, .87, '#a6a299', 'olive')
    plant(1.114, .43, -1.85, .322, '#746959', 'branch')
    books(-1.412, .43, -1.84, 3)
    box(-.14, .451, -1.86, .88, .038, .236, coal, .016)
    box(-.14, .537, -1.917, .113, .18, .067, coal)
    box(-.14, 1.066, -1.9, 1.906, 1.074, .069, '#181818', .024)
    const image = nightScene()
    const screen = new Mesh(new BoxGeometry(1.858, 1.027, .012),
      new MeshStandardMaterial({ color: '#091119', roughness: .32, map: image, emissiveMap: image, emissiveIntensity: 1.65 }))
    screen.name = 'tv'
    screen.position.set(-.14, 1.066, -1.86)
    assembly.add(screen)

    // Low sectional with a left chaise, a continuous curved back and arms.
    shadow(-.2, 1.16, 3.377, 1.018, .49)
    shadow(-1.222, .349, .988, .749, .419)
    const seat = tint(fabric, noir ? .837 : .944)
    const apron = ink ? wood : noir ? walnut : tint(fabric, .713)
    box(-.2, .102, 1.166, 3.184, .111, .896, tint(walnut, .48), .044)
    box(-.2, .213, 1.148, 3.441, .214, 1.042, apron, ink ? .032 : .098, ink ? oak : linen)
    box(-1.211, .192, .331, 1.038, .222, .821, apron, ink ? .032 : .091, ink ? oak : linen)
    if (ink) {
      box(-.2, .624, 1.654, 3.438, .067, .092, wood, .024, oak)
      box(-.2, .302, 1.65, 3.392, .051, .085, walnut, .019, oak)
      for (let i = -14; i <= 14; i++) {
        box(-.2 + i * .116, .447, 1.653, .041, .316, .032, wood, .009, oak)
      }
      for (const side of sides) {
        const x = -.2 + side * 1.638
        box(x, .571, 1.14, .149, .089, .984, wood, .026, oak)
        box(x, .43, .733, .101, .294, .117, wood, .011, oak)
        box(x, .512, .733, .102, .018, .118, brass)
      }
    } else {
      sofaBack()
    }
    for (let i = -1; i <= 1; i++) {
      const x = -.2 + i * 1.002
      const chaise = i < 0
      const z = chaise ? .653 : 1.016
      cushion(x, .394, z, 1.064, chaise ? 1.626 : .913, .28, seat, .004 * i, .003, .007 * i, true)
      cushion(x, .661, 1.347 - .092 * abs(i), 1.048, .498, .319, fabric,
        .164 * i, 1.808 + .039 * i, .029 * i, true)
    }
    for (const [x, y, z, c, yaw, pitch, roll] of [
      [-1.409, .76, 1.014, accent, -.494, 1.957, .151],
      [-1.094, .706, .827, ink ? tint(stone, .781) : noir ? walnut : '#af9981', .219, 2.039, -.193],
      [.996, .743, .958, tint(accent, .72), .495, 1.96, -.157]
    ]) cushion(x, y, z, .517, .524, .257, c, yaw, pitch, roll)
    cushion(.616, .668, .862, .534, .353, .213, cream, -.07, 1.944, .15)
    // A loose linen throw follows the chaise and drapes over its front edge.
    const throwSurface = (u, v) => {
      const a = u * 2 - 1
      const forward = .418 - .873 * v + .066 * a
      const drop = max(0, -.107 - forward)
      const wrinkle = .012 * sin(u * 34 - 2.6 * v) + .009 * cos(18 * u + 4.01 * v)
      const z = forward + drop - (.098 + wrinkle) * (1 - exp(-12 * drop))
      const x = -1.264 + a * .306 + .047 * v
      const bulge = (1 - ((x + 1.202) / .52) ** 2) * (1 - ((.653 - z) / .813) ** 2)
      const y = .424 + .14 * max(.104, bulge) ** .228 + wrinkle + .005 * sin(v * 8 + a)
        - drop * .83 + .019 * (1 - exp(-drop * 11))
      return [x, y, z, .92 + 2 * wrinkle]
    }
    part(patch(26, 24, throwSurface, true), ink ? tint(accent, 1.157) : noir ? tint(wood, .923) : tint(cream, .794), 0, 0, 0, linen)
    for (const u of [0, 1]) {
      pipe(Array.from({ length: 22 }, (_, i) => throwSurface(u, i / 21).slice(0, 3)), .005, tint(cream, .53))
    }
    for (let i = 0; i < 19; i++) {
      const [x, y, z] = throwSurface((i + .5) / 19, 1)
      rod([x, y, z], [x + .009 * sin(i), y - .044, z - .003], .005, cream, .002)
    }

    const dx = ink ? .273 : noir ? .25 : .155
    local(dx, 0, 0, 0, () => parlourTable(dx))
    if (generous) {
      const pedestal = turned(.264, .264, [[.001, .024], [.816, .024], [.96, .055], [1, .101], [.913, .332],
        [.969, .39], [.973, .429], [.001, .429]], ink ? .402 : 1)
      shadow(-2.179, .152, .421, .421)
      part(pedestal, noir ? wood : stone, -2.179, 0, .152, noir ? oak : white)
      cyl(-2.179, .432, .152, .229, .016, brass)
      books(-2.179, .442, .152, 2)
    }
    chair(1.81, -.62, -.994, noir || ink ? accent : '#9a7962', true)
    chest(2.368, 1.01, 1.426, .696, .392, -PI / 2)
    books(2.376, .697, 1.481, 3)
    sculpture(2.376, .696, 1.076, -.777, '#c7ad92')
    pottery(2.326, .696, .727, .111, .204, ivory, [[.001, .014], [.641, .02], [1, .389], [.873, .605], [.29, .887], [.245, 1], [.18, .99]])
    pottery(2.316, .696, .486, .097, .331, '#554d48', [[.001, .014], [.582, .02], [.965, .27], [1, .669], [.531, .937], [.524, 1], [.431, 1]])
  }

  function headboard(x, back, width, kid) {
    const edge = width / 2
    if (ink) {
      const cap = kid ? 1.198 : generous ? 1.396 : 1.311
      box(x, cap / 2 + .006, back, width + .167, cap, .104, walnut, .026, oak)
      const silk = patch(67, 37, (u, v) => {
        return [width * (u - .5), .418 + v * (cap - .473), .056, .92 + .053 * sin(u * 213)]
      })
      const layers = [fabric, tint(stone, 1.08), stone, tint(accent, 1.42), accent].map(c => new Color(c))
      pigment(silk, (u, v) => {
        const ridge = .074 * cos(19 * u) + .069 * sin(31 * u) + .021 * sin(113 * u)
        return v < .396 + ridge ? layers[4] : v < .523 - .15 * cos(10 * u) + .51 * ridge ? layers[3]
          : v < .615 + .09 * cos(9 * u) + .6 * ridge ? layers[2] : v < .692 + .087 * sin(8 * u) ? layers[1] : layers[0]
      })
      part(silk, ivory, x, 0, back, linen)
      cyl(x - .211 * width, cap - .207, back + .061, .068, .004, brass, undefined, 0, PI / 2)
      box(x, cap - .02, back + .034, width + .221, .046, .091, wood, .019, oak)
      for (const side of sides) {
        box(x + side * (edge + .014), cap / 2, back + .054, .041, cap, .029, wood, .009, oak)
        box(x + side * (edge - .009), cap - .446, back + .059, .009, .79, .013, brass)
      }
      return
    }
    if (noir) {
      const count = kid ? 6 : 9
      const h = kid ? 1.156 : generous ? 1.382 : 1.244
      const band = (width + .149) / count
      box(x, h / 2 + .011, back, width + .183, h, .099, walnut, .025, oak)
      for (let i = 0; i < count; i++) {
        const cx = x + (i - (count - 1) / 2) * band
        box(cx, h / 2 + .157, back + .067, band - .008, h - .283, .119, tint(accent, .617), .054, white)
      }
      for (const side of sides) {
        box(x + side * (edge + .076), h / 2 + .019, back + .128, .049, h, .198, wood, .023, oak, side * .14)
        box(x + side * (edge + .086), h / 2 + .068, back + .224, .021, h - .109, .015, brass, .006)
      }
      return
    }
    box(x, .561, back, width + .176, 1.115, .178, tint(cream, .602), .086, linen)
    for (const i of sides) {
      cushion(x + i * (edge * .51), .795, back + .084, edge + .08, .744, .206,
        tint(fabric, .811), 0, 1.464, .01 * i, true)
    }
  }

  function sleepingRoom(kid) {
    const x = kid ? -.76 : -.145
    const width = kid ? 1.26 : 1.944
    const back = kid ? -1.394 : -1.585
    const cover = kid && !noir && !ink ? '#91a4a1' : accent
    mat(x + .19, .4, kid ? 2.251 : 2.918, kid ? 1.774 : 1.973, kid ? '#d5c7b7' : rug)
    shadow(x, back + 1.1, width + .074, 2.21, .529)
    box(x, .088, back + 1.148, width - .092, .156, 2.027, tint(walnut, .65), .04, oak)
    box(x, .237, back + 1.123, width + .124, .212, 2.239, wood, .081, oak)
    headboard(x, back, width, kid)
    box(x, .433, back + 1.148, width, .279, 2.059, ivory, .118, linen)
    linenLayers(x, back, width, cover, kid)
    for (const i of kid ? [0] : sides) {
      cushion(x + i * .461, .791, back + .346, .956, .579, .288, ivory, -.042 * i, 1.133, .031 * i)
      cushion(x + i * .453, .703, back + .575, .889, .444, .249, fabric, .026 * i, .734 + .053 * i, -.021 * i)
    }
    if (kid) {
      desk(.873, -.991, 1.198, true)
      chest(1.348, .754, 1.104, .608, .396, -PI / 2)
      books(1.307, .608, .614, 3)
      // A single small textile companion keeps the children’s room distinct.
      for (const i of sides) oval(-.741 + .084 * i, .989, -.674, .049, .065, .04, '#97816d')
      oval(-.741, .757, -.619, .109, .121, .095, '#ac947f')
      for (const i of sides) oval(-.741 + .103 * i, .778, -.589, .046, .048, .079, '#a28770')
      oval(-.741, .882, -.666, .128, .135, .115, '#ac947f')
      for (const i of sides) oval(-.741 + .047 * i, .898, -.566, .012, .015, .012, coal)
      oval(-.741, .844, -.568, .059, .048, .04, ivory)
      oval(-.741, .861, -.53, .02, .014, .011, coal)
      const pouf = turned(.334, .317, [[0, .021], [.834, .022], [.976, .077], [1, .284], [.947, .352], [.743, .371], [.001, .379]], .871)
      part(pouf, '#ae8e77', .532, 0, .713, linen)
      shadow(.532, .713, .495, .463, .394, .183)
      return
    }
    cushion(x - .31, .805, back + .773, .639, .354, .219, tint(accent, .74), -.082, 1.198, .04)
    cushion(x + .301, .786, back + .761, .591, .32, .199, noir ? walnut : ink ? stone : '#b29e8e', .067, 1.154, -.024)
    for (const i of sides) {
      const px = x + 1.372 * i
      chest(px, back + .325, .567, .524, .482)
      if (i < 0) plant(px, .525, back + .326, .379, '#75675a', 'reed')
      else books(px, .525, back + .314, 3)
    }
    chest(1.666, .329, 1.793, .873, .476, -PI / 2)
    books(1.652, .874, .834, 3)
    sculpture(1.661, .873, .294, -.612, ivory)
    plant(1.599, .873, -.117, .264, '#837e73', 'branch')
    plant(-1.475, 0, 1.156, .638, '#d0c9be', 'monstera')
    const span = generous ? 1.538 : 1.337
    shadow(x, 1.122, span - .034, .386, .32)
    if (noir) {
      for (const i of sides) {
        const px = x + i * .401 * span
        box(px, .194, 1.122, .044, .331, .389, brass, .011)
        box(px, .218, 1.122, .047, .287, .344, walnut, .009, oak)
      }
      box(x, .339, 1.122, span, .041, .403, brass, .009)
      for (let j = -1; j <= 1; j++) {
        box(x + j * span / 3, .401, 1.122, span / 3 - .008, .118, .409, accent, .058, white)
      }
    } else {
      for (const i of sides) for (const j of sides) {
        rod([x + i * span * .407, .026, 1.122 + .146 * j], [x + span * .387 * i, .387, 1.122 + j * .147],
          ink ? .028 : .017, ink ? walnut : coal, ink ? .036 : .023)
      }
      box(x, .342, 1.122, span, .074, .415, tint(walnut, .67), .031, oak)
      cushion(x, .422, 1.122, span + .084, .462, .182, tint(cover, .976), 0, 0, 0, true)
      if (ink) for (const sign of sides) {
        cyl(x + sign * (span / 2 - .081), .538, 1.122, .08, .372, ivory, .08, 0, PI / 2)
        for (const j of sides) cyl(x + sign * (span / 2 - .081), .538, 1.122 + .146 * j, .081, .019, brass, .081, 0, PI / 2)
      }
    }
  }

  function diningRoom() {
    const seats = generous ? 8 : 6
    const reach = generous ? 1.184 : .952
    const depth = generous ? .561 : .497
    const radial = generous ? .887 : .789
    // In the large dining suite the two doors flank a short pier. Keep the
    // sideboard and its objects inside that pier, including projecting leaves.
    const z = generous ? -1.617 : -1.462
    chest(generous ? -.049 : .074, z, generous ? 1.832 : 2.193, .736, .431)
    art(generous ? .123 : .453, .736, z - .104, ink ? .797 : .661)
    plant(generous ? -.716 : -.701, .736, z + .021, .403, ink ? accent : '#877363', ink ? 'branch' : 'reed')
    books(generous ? -.388 : -.26, .736, z + .047, 2)
    if (generous) sculpture(.661, .736, z + .041, .058, stone)
    shadow(0, .184, reach * 1.662, ink ? 1.232 : .779, .208)
    if (ink) {
      const pedestal = turned(.487, .487, [[.001, .012], [.944, .012], [1, .03], [1, .067], [.876, .094],
        [.806, .103], [.713, .159], [.473, .38], [.482, .472], [.682, .684], [.991, .749], [.01, .76]])
      part(pedestal, wood, 0, 0, .184, oak)
      cyl(0, .081, .184, .461, .017, brass)
      cyl(0, .739, .184, radial + .012, .059, wood)
      slab(0, .786, .184, radial, radial, .036, 1)
      cyl(0, .793, .184, radial * .438, .015, brass)
      cyl(0, .808, .184, radial * .43, .024, wood)
      tea(0, .82, .184, 1.023, -.139)
    } else {
      for (const side of sides) {
        const x = reach * .494 * side
        if (noir) {
          const yaw = .48 * side
          const foot = turned(.099, .336, [[.001, .029], [.981, .029], [1, .065], [.729, .486], [.981, .761], [.001, .761]], .341)
          part(foot, walnut, x, 0, .184, oak, yaw)
          box(x, .037, .184, .213, .046, .692, brass, .017, white, yaw)
          box(x, .702, .184, .192, .031, .677, brass, .011, white, yaw)
          continue
        }
        const plinth = turned(.216, .264, [[.001, .012], [.983, .012], [1, .045], [.995, .062], [.813, .074], [.001, .074]], .816)
        part(plinth, coal, x, 0, .184, white)
        const flutes = patch(108, 4, (u, v) => {
          const angle = u * tau, rib = .5 + .5 * sin(angle * 36)
          const r = .171 + .026 * cos(PI * v) + .008 * rib
          return [r * cos(angle), .06 + v * .699, -1.17 * r * sin(angle), .562 + .438 * rib]
        })
        part(flutes, walnut, x, 0, .184, oak)
        shadow(x, .184, .341, .405, .324, .14)
      }
      slab(0, .786, .184, reach, depth, .056, noir ? .352 : .519)
    }
    const glass = batch()
    const place = (x, z, yaw) => {
      local(x, 0, z, yaw, () => {
        const cloth = turned(.176, .167, [[.001, .787], [.986, .787], [1, .791], [.966, .793], [.001, .793]], .66, 32)
        part(cloth, tint(noir ? brass : rug, .79), 0, 0, 0, linen)
        pottery(0, .794, 0, .128, .027, ivory, [[.001, 0], [.691, 0], [.99, .726], [1, .981], [.87, 1], [.691, .437], [.001, .367]])
        pottery(0, .804, 0, .086, .029, ink ? stone : noir ? coal : '#d6c8b5', [[.001, .01], [.467, 0], [1, .857], [.961, 1], [.694, .602], [.001, .508]])
        box(.019, .838, .001, .054, .012, .162, accent, .004, linen, .103)
        box(.019, .846, .001, .061, .005, .014, brass, .002, white, .103)
        for (const i of sides) box(-.147 + i * .009, .802, -.012, .005, .006, .211, noir ? brass : coal, .002)
      })
      const stride = ink ? .105 : .161
      const gx = x - .131 * cos(yaw) + stride * sin(yaw)
      const gz = z + .131 * sin(yaw) + stride * cos(yaw)
      const goblet = turned(.046, .046, [[.001, 0], [.717, .001], [.755, .005], [.236, .012], [.084, .019],
        [.084, .104], [.178, .117], [.612, .124], [.904, .147], [1, .166], [.963, .19], [.814, .222],
        [.774, .222], [.905, .19], [.944, .166], [.855, .148], [.624, .132], [.003, .121]], 1, 22)
      glass.part(goblet, '#fff8e9', gx, .789, gz, white)
      cyl(gx, .857, gz, .0027, .109, '#d0cbc2')
      const rim = Array.from({ length: 16 }, (_, i) => [gx + .037 * cos(tau * i / 16), 1.011, gz + .037 * sin(tau * i / 16)])
      pipe(rim, .0014, ivory, true, 20)
    }
    if (ink) {
      for (let i = 0; i < seats; i++) {
        const a = tau * i / seats
        chair((radial + .17) * sin(a), .184 + (radial + .17) * cos(a), PI + a, i % 2 ? accent : fabric)
        place((radial - .216) * sin(a), .184 + (radial - .216) * cos(a), PI + a)
      }
    } else for (const side of sides) {
      chair(side * (reach + .154), .184, -PI / 2 * side, accent)
      place(side * (reach - .233), .184, -PI / 2 * side)
      for (const x of generous ? [-.626, 0, .626] : [-.346, .346]) {
        const angle = side === 1 ? PI : 0
        chair(x, .184 + side * (depth + .178), angle, noir ? tint(wood, 1.244) : fabric)
        place(x, .184 + side * (depth - .22), angle)
      }
    }
    const stemware = glass.finish(new MeshPhongMaterial({
      color: '#e5eeed', shininess: 116, specular: '#ffffff', opacity: .315,
      transparent: true, depthWrite: false, vertexColors: true
    }))
    stemware.name = 'stemware'
    stemware.castShadow = false
    assembly.add(stemware)
    if (!ink) plant(-.014, .787, .184, .329, noir ? brass : '#a59781', 'branch')
  }

  function faucet(x, y, z, colour) {
    cyl(x, y + .022, z, .036, .044, colour)
    pipe([[x, y, z], [x, y + .237, z], [x, y + .307, z + .027], [x, y + .328, z + .088],
      [x, y + .309, z + .153], [x, y + .238, z + .182]], .014, colour, false, 21)
    cyl(x, y + .241, z + .182, .018, .052, colour)
    rod([x, y + .104, z], [x + .054, y + .104, z], .012, colour)
    rod([x + .054, y + .104, z], [x + .054, y + .178, z], .009, colour)
  }
  function bottle(x, y, z, s, c) {
    pottery(x, y, z, .043 * s, .135 * s, c, [[.001, .01], [.894, .026], [.999, .054], [.986, .84], [.79, .934], [.389, 1]])
    cyl(x, y + .145 * s, z, .018 * s, .033 * s, coal)
    box(x + .011 * s, y + .171 * s, z, .051 * s, .013 * s, .016 * s, coal, .002)
    box(x, y + .071 * s, z + .041 * s, .042 * s, .054 * s, .004, cream)
  }
  function kitchen() {
    const steel = '#9ba3a4'
    chest(-.268, -.994, 2.568, .864, .611, 0, true)
    // Connect the rectangular slab to the sink cut-out in one continuous
    // surface. Leave the under-sink cupboard open inside to receive the bowl.
    const worktop = patch(64, 4, (u, v, i, j) => {
      const angle = u * tau, a = cos(angle), b = -sin(angle)
      const extent = max(abs(a), abs(b))
      const [inset, level] = [[.008, .855], [0, .861], [0, .898], [.006, .906], [.012, .906]][j]
      if (j === 4) return [.564 + signedPower(a, .281) * .318, level, -.972 + signedPower(b, .281) * .17]
      return [-.268 + (1.297 - inset) * a / extent, level, -.994 + (.33 - inset) * b / extent]
    })
    part(worktop, stone, 0, 0, 0, white)
    chest(-1.24, -.053, 1.182, .864, .615, Math.PI / 2)
    box(-1.24, .88, -.053, .657, .053, 1.211, stone, .019)
    box(-.592, .916, -.984, .757, .026, .462, '#262726', .012)
    for (const side of sides) {
      const x = -.592 + side * .181
      cyl(x, .937, -1.01, .146, .016, '#4d4d49')
      cyl(x, .946, -1.01, .13, .011, '#262726')
      cyl(x, .957, -1.01, .071, .016, '#776959')
      cyl(x, .963, -1.01, .048, .012, '#343331')
      for (let j = 0; j < 4; j++) {
        const a = j * PI / 2
        box(x + .119 * sin(a), .969, -1.01 + .119 * cos(a), .016, .036, .091, coal, .005, white, a)
      }
      cyl(-.592 + side * .051, .947, -.817, .028, .035, steel)
      box(-.592 + side * .051, .966, -.831, .004, .002, .019, coal)
    }
    const basin = turned(.348, .196, [[1, .905], [1, .912], [.984, .916], [.917, .916], [.881, .912],
      [.856, .898, .72], [.797, .768, .64], [.747, .743, .56], [.658, .737, .76], [.001, .735, .63]], .281, 64)
    part(basin, steel, .564, 0, -.972, white)
    cyl(.564, .738, -.972, .045, .008, coal)
    cyl(.564, .742, -.972, .036, .007, steel)
    faucet(.564, .907, -1.217, steel)
    bottle(.018, .91, -1.131, 1.092, '#725c45')
    bottle(.086, .91, -1.032, .877, '#676a5b')
    plant(-1.389, .908, -1.162, .354, '#818473', 'branch')
    for (let i = 0; i < 2; i++) {
      const x = -1.419 + i * .172
      cyl(x, 1, -.894, .074, .184, ivory)
      cyl(x, 1.096, -.894, .075, .021, walnut)
      cyl(x, 1.114, -.894, .018, .019, brass)
    }
    local(-1.225, .907, -.199, -.217, () => {
      const board = turned(.179, .226, [[.001, 0], [.961, 0], [1, .006], [1, .029], [.972, .035], [.001, .035]], .326, 44)
      part(board, wood, 0, 0, 0, oak)
      box(0, .016, -.255, .078, .031, .152, wood, .016, oak)
      cyl(0, .033, -.295, .015, .003, walnut)
      for (let i = 0; i < 4; i++) {
        const x = -.036 + i * .027, z = -.044 + i * .029
        cyl(x, .042 + i * .007, z, .062, .012, '#d4842e')
        cyl(x, .049 + i * .007, z, .056, .003, '#f7d692')
        cyl(x, .051 + i * .007, z, .051, .003, '#efab36')
        for (let j = 0; j < 4; j++) box(x, .053 + i * .007, z, .102, .002, .003, '#f8e7ae', 0, white, j * PI / 4)
      }
    })
    pottery(-1.226, .908, .325, .174, .098, ivory,
      [[.001, 0], [.658, 0], [.943, .71], [1, 1], [.944, 1], [.89, .713], [.608, .151], [.001, .119]])
    for (let i = 0; i < 6; i++) {
      const p = i * tau / 5
      const x = -1.226 + (i < 5 ? sin(p) * .088 : 0), z = .325 + (i < 5 ? cos(p) * .088 : 0)
      const y = i < 5 ? 1.009 : 1.069
      oval(x, y, z, .052, .051, .051, i % 2 ? '#e99227' : '#ebaf44')
      rod([x, y + .044, z], [x + .005, y + .058, z + .007], .006, leaves[0], .003)
      if (i % 2) oval(x + .022, y + .056, z, .029, .006, .014, leaves[1], p, -.112, .107)
    }
    shadow(1.193, .668, .631, .758, .58)
    box(1.193, .046, .668, .631, .084, .762, coal, .016)
    box(1.193, .924, .668, .69, 1.738, .816, '#757a77', .033)
    box(.855, .925, .668, .037, 1.719, .791, '#373a37', .01)
    for (const sign of sides) {
      const z = .668 + sign * .203
      box(.802, 1.262, z, .099, 1.063, .392, '#a2a8a5', .018)
      box(.756, 1.278, .668 + .025 * sign, .012, .994, .028, '#494b49', .005)
      box(.744, 1.184, .668 + .049 * sign, .022, .698, .016, steel, .006)
    }
    box(.802, .384, .668, .099, .648, .802, '#a2a8a5', .018)
    box(.753, .676, .668, .012, .042, .739, '#494b49', .005)
    box(.751, 1.345, .869, .017, .272, .193, '#2d3130', .007)
    box(.741, 1.361, .869, .004, .183, .157, '#454d4d', .002)
    for (let k = 0; k < 3; k++) box(.74, 1.237, .827 + k * .042, .004, .006, .023, k ? '#707779' : ivory)
    mat(.041, -.204, 1.388, .565)
  }

  function bathroom() {
    const porcelain = '#f1f0ec'
    const nickel = noir || ink ? brass : '#8c8377'
    const bx = -.551, bz = -.152
    shadow(bx, bz, .559, 1.42, .468, .236)
    // Continuous ceramic lip, sloped interior and a recessed water surface.
    const shell = turned(.419, .89, [[.001, .013], [.719, .013, .59], [.78, .033, .76], [.84, .082],
      [.913, .213], [.983, .466], [1, .576], [.995, .589], [.978, .596], [.935, .597], [.899, .591],
      [.884, .576], [.851, .436, .851], [.787, .303, .77], [.672, .194, .66], [.51, .137, .65], [.001, .114, .59]], .752, 64)
    part(shell, porcelain, bx, 0, bz, white)
    const water = turned(.352, .748, [[.001, .368], [1, .368, .77], [.992, .384, .861], [.813, .384], [.001, .384]], .751, 56)
    part(water, '#a4b6b5', bx, 0, bz, white)
    pipe([[bx, .032, -1.1], [bx, .641, -1.1], [bx, .721, -1.073], [bx, .763, -.985],
      [bx, .751, -.911], [bx, .708, -.883]], .019, nickel, false, 24)
    cyl(bx, .693, -.883, .022, .042, nickel)
    cyl(bx, .031, -1.1, .062, .05, nickel)
    box(bx, .611, .281, .857, .032, .225, tint(wood, .909), .008, oak)
    if (noir) for (const sign of sides) {
      rod([bx + sign * .381, .62, .197], [bx + sign * .381, .62, .365], .015, brass)
    }
    for (const i of sides) {
      const px = bx - .131 + i * .073
      cyl(px, .679, .281, .053, .119, i === 1 ? ivory : cream)
      cyl(px, .74, .281, .034, .004, '#dbd0c0')
      cyl(px, .746, .281, .004, .015, coal)
    }
    for (let i = 0; i < 2; i++) {
      const x = bx + .094 + i * .113
      const roll = turned(.057, .057, [[.001, -.099], [.897, -.099], [1, -.086], [1, .086], [.895, .099], [.001, .099]], 1, 26)
      part(roll, i ? '#ccc2b3' : ivory, x, .684, .281, linen, 0, PI / 2)
      cyl(x, .684, .381, .015, .004, '#938777', .015, 0, PI / 2)
    }

    chest(.546, -.862, .893, .743, .479)
    slab(.546, .776, -.862, .458, .258, .043, ink ? .397 : .132)
    const vessel = turned(.268, .184, [[.002, .009], [.526, .004], [.724, .013], [.912, .061], [1, .126],
      [.988, .133], [.941, .133], [.841, .083, .864], [.658, .052, .801], [.359, .041, .776], [.001, .041, .721]], ink ? 1 : noir ? .344 : .754)
    part(vessel, porcelain, .481, .775, -.82, white)
    cyl(.481, .818, -.823, .028, .009, nickel)
    faucet(.485, .774, -1.053, nickel)
    bottle(.866, .778, -.952, 1.14, '#5f4e40')
    bottle(.866, .778, -.833, .837, '#868474')
    const body = turned(.327, .203, [[.001, .006], [.681, .006], [.727, .042], [.726, .189],
      [.938, .247], [.997, .329], [.986, .388], [.844, .399], [.001, .399]], .815)
    shadow(.623, .48, .467, .281, .459)
    part(body, porcelain, .623, 0, .48, white)
    const seat = turned(.312, .201, [[.001, .402], [.976, .402, .64], [1, .422], [.98, .457], [.887, .468], [.001, .469]], .801)
    part(seat, porcelain, .602, 0, .48, white)
    box(.922, .445, .48, .141, .109, .397, porcelain, .045)
    box(.912, .501, .48, .029, .004, .117, nickel, .002)
    mat(.091, .048, .447, .888, '#b6a99d')
  }

  function teaRoom() {
    mat(0, .003, 2.119, 1.976)
    chest(0, -1.365, 2.062, .705, .399)
    art(-.193, .705, -1.446, .846)
    sculpture(.689, .705, -1.341, .133, stone)
    plant(-.821, .705, -1.353, .362, ivory, 'reed')
    shadow(0, -.052, 1.347, .506)
    for (const side of sides) {
      box(side * .481, .341, -.052, .087, .636, .468, walnut, .018, oak)
      box(side * .481, .052, -.052, .123, .035, .514, brass, .011)
      for (const i of sides) chair(.357 * i, -.052 + side * .632, side > 0 ? PI : 0, i > 0 ? accent : fabric)
    }
    box(0, .661, -.052, 1.732, .094, .745, wood, .026, oak)
    slab(0, .719, -.052, .753, .298, .023, .301)
    tea(.032, .72, -.054, 1.297)
    plant(-.587, .72, -.073, .277, accent, 'branch')
    pottery(.597, .719, -.016, .085, .082, ivory, [[.01, 0], [.656, 0], [1, .59], [.949, .912], [.471, 1], [.011, 1]])
    cyl(.597, .808, -.016, .039, .021, brass)
    plant(-1.056, 0, 1.161, .638, '#9a9084', 'monstera')
  }
  function studyRoom() {
    if (/茶室|茶厅|茶房|品茗/.test(room.name || '')) return teaRoom()
    mat(.158, .306, 1.946, 1.907)
    desk(.239, -.873, 1.881)
    shadow(-1.252, -.36, .36, 1.897)
    local(-1.252, 0, -.36, Math.PI / 2, () => {
      box(0, .649, -.174, 1.932, 1.29, .067, tint(wood, .32), 0, oak)
      for (let i = 0; i < 4; i++) {
        const p = (i - 1.5) * .623
        box(p, .662, 0, .046, 1.311, .376, wood, 0, oak)
      }
      for (let j = 0; j < 4; j++) {
        box(0, .119 + j * .394, 0, 1.972, .046, .401, wood, .012, oak)
        if (j < 3) {
          for (let i = -1; i <= 1; i++) {
            const h = .144 + .394 * j
            if (i === 1 - j) books(i * .622, h, .04, 4)
            else books(i * .622 - .245, h, .054, 5 + (i + j + 1) % 5, true)
          }
        }
      }
    })
    plant(-1.058, 0, 1.023, .714, '#a99e8f', 'monstera')
    chair(.931, 1.015, -2.49, clay, true)
    sideTable(.148, 1.024, .271, .516, walnut)
    if (ink) tea(.148, .517, 1.024, .779, -.137)
    else books(.161, .517, 1.041, 2)
  }
  function entry() {
    if (corridor) {
      // Leave both end doors and the centre line clear. Place a shallow
      // console and key dish along the long wall, behind the runner.
      chest(0, -.479, 1.349, .733, .266)
      art(-.046, .733, -.548, .416)
      plant(.442, .733, -.438, .243, clay, 'branch')
      cyl(-.452, .756, -.438, .087, .045, brass, .052)
      mat(0, .097, w - 1.264, .653)
      return
    }
    mat(.05, 0, .739, 1.493)
    chest(-.743, -.105, 1.627, .912, .374, Math.PI / 2)
    art(-.841, .912, -.188, .528, Math.PI / 2)
    plant(-.715, .912, .478, .296, clay)
    shadow(.772, .32, .372, .923)
    box(.772, .191, .32, .356, .342, .873, wood, .02, oak)
    box(.772, .387, .32, .402, .132, .936, accent, .056, linen)
    plant(.692, 0, -.667, .543, ivory, 'monstera')
  }
  function balcony() {
    // The wide terrace is reached through the opening just left of centre.
    // A pair of recliners flanks the seats, leaving the entrance unobstructed.
    const centre = deck ? min(.789, w / 2 - 3.161) : 0
    const planter = deck ? .924 : 0, length = deck ? 1.646 : 2.964
    shadow(planter, -.473, length, .215)
    box(planter, .146, -.473, length, .291, .265, wood, .017, oak)
    box(planter, .298, -.473, length - .117, .023, .207, walnut)
    const collection = deck ? ['monstera', 'reed', 'olive'] : ['branch', 'monstera', 'reed', 'branch', 'olive']
    collection.forEach((species, index) => {
      const i = index - (collection.length - 1) / 2
      plant(planter + i * .524, .308, -.418, .347 + i * .021, i % 2 ? clay : ivory, species)
    })
    for (const side of sides) chair(centre + side * .772, .161, -side * 1.337, accent)
    sideTable(centre, .16, .326, .522, wood)
    if (ink) tea(centre, .523, .16, .84, .081)
    else books(centre + .028, .525, .146, 2)
    if (deck) for (const side of sides) {
      const x = side * (w / 2 - 1.176)
      shadow(x, .093, 1.699, .629)
      for (const i of sides) box(x + .606 * i, .123, .093, .141, .234, .58, walnut, .018, oak)
      box(x, .232, .093, 1.753, .067, .692, wood, .023, oak)
      for (let i = 0; i < 25; i++) box(x + (i - 12) * .069, .276, .093, .054, .026, .694, wood, .008, oak)
      cushion(x - side * .26, .339, .093, 1.294, .689, .184, fabric, 0, 0, 0, true)
      cushion(x + side * .622, .507, .093, .737, .684, .181, fabric, 0, 0, .723 * side, true)
      cushion(x + side * .477, .592, .093, .286, .497, .159, accent, 0, 0, .733 * side)
    }
  }

  switch (kind) {
    case 'living': livingRoom(); break
    case 'dining': diningRoom(); break
    case 'kitchen': kitchen(); break
    case 'bedroom': sleepingRoom(false); break
    case 'kids': sleepingRoom(true); break
    case 'study': studyRoom(); break
    case 'bath': bathroom(); break
    case 'entry': entry(); break
    case 'balcony': balcony(); break
  }

  // Long narrow plans benefit from rotating the arrangement. Cap enlargement
  // so that furniture does not scale to fill a double-sized reception room.
  const turn = w > d * 1.12 && room.d > room.w * 1.15
  // Bound the actual mesh (including angled chairs and plant leaves), leaving
  // space for walls, skirtings and glazing even on a very small plan.
  const furniture = finish()
  furniture.geometry.computeBoundingBox()
  const bounds = furniture.geometry.boundingBox
  function fit(available, template, axis) {
    const outside = Math.max(-bounds.min[axis], bounds.max[axis])
    const usable = available - Math.min(.41, available * .31)
    return Math.min(1.18, available / template, usable / (2 * outside))
  }
  const sx = fit(turn ? room.d : room.w, w, 'x')
  const sz = fit(turn ? room.w : room.d, d, 'z')
  assembly.rotation.y = turn ? Math.PI / 2 : 0
  // A portrait kitchen puts the L-shaped counter against the south/east
  // walls, away from the circulation route between the hall and dining area.
  const mirror = turn && kind === 'kitchen' ? -1 : 1
  assembly.scale.set(sx, Math.min(1.06, Math.max(.68, Math.sqrt(sx * sz))), sz * mirror)
  assembly.add(furniture, contactLayer(w, d, footprints))
  group.add(assembly)
  return assembly
}
