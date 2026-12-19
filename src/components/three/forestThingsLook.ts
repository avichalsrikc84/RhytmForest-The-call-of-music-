import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { barkMaterial, remapBarkUV, buildLeafCluster, leafMaterial } from '../../world/realism'
import { seededRNG } from '../../utils/rng'

/**
 * How the forest things look: built on the game's real scanned textures
 * (Poly Haven bark, weathered planks, forest floor) and models (the shrub and
 * mossy rock scans), plus hand-painted textures for what no scan exists of
 * (flower petals, a paper wasp hive, a bird's nest). Every shape is made once
 * and shared by all the copies of it.
 */
const tl = new THREE.TextureLoader()
const cache = new Map<string, THREE.Texture>()
function tex(url: string, srgb: boolean, repeat = 1) {
  const k = `${url}|${repeat}`
  let t = cache.get(k)
  if (!t) {
    t = tl.load(url)
    if (srgb) t.colorSpace = THREE.SRGBColorSpace
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.repeat.set(repeat, repeat)
    t.anisotropy = 4
    cache.set(k, t)
  }
  return t
}
const lift = <T extends THREE.Material>(m: T) => { m.userData.rfNoLift = true; return m }

// ── Materials ────────────────────────────────────────────────────────────────
let _mats: ReturnType<typeof makeMats> | null = null
export const thingMats = () => (_mats ??= makeMats())
function makeMats() {
  const P = '/textures/cabin/weathered_planks_'
  const W = '/textures/cabin/rustic_stone_wall_'
  const G = '/textures/ground/forest_ground_04_'
  return {
    bark: barkMaterial('#8f7f70'),
    darkBark: barkMaterial('#6a5c50'),
    planks: lift(new THREE.MeshStandardMaterial({ map: tex(P + 'diff.jpg', true), normalMap: tex(P + 'nor.jpg', false), roughnessMap: tex(P + 'rough.jpg', false), color: '#c9b49a', roughness: 1 })),
    soil: lift(new THREE.MeshStandardMaterial({ map: tex(G + 'diff.jpg', true, 0.6), normalMap: tex(G + 'nor.jpg', false, 0.6), roughnessMap: tex(G + 'rough.jpg', false, 0.6), color: '#9a8a7a', roughness: 1 })),
    endGrain: lift(new THREE.MeshStandardMaterial({ map: endGrainTexture(), roughness: 0.95 })),
    stoneWall: lift(new THREE.MeshStandardMaterial({ map: tex(W + 'diff.jpg', true), normalMap: tex(W + 'nor.jpg', false), roughnessMap: tex(W + 'rough.jpg', false), color: '#b9b2a6', roughness: 1 })),
    water: lift(new THREE.MeshStandardMaterial({ color: '#16242a', roughness: 0.08, metalness: 0.4 })),
    iron: lift(new THREE.MeshStandardMaterial({ color: '#3a3532', metalness: 0.7, roughness: 0.55 })),
    flame: lift(new THREE.MeshBasicMaterial({ color: '#ffb760', toneMapped: false })),
    wax: lift(new THREE.MeshStandardMaterial({ color: '#efe4c8', roughness: 0.6, emissive: '#ff9a3a', emissiveIntensity: 0.0 })),
    glowSprite: lift(new THREE.SpriteMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })),
    paleCap: lift(new THREE.MeshStandardMaterial({ color: '#d8c39a', roughness: 0.65 })),
    moss: lift(new THREE.MeshStandardMaterial({ color: '#4f6e2f', roughness: 1 })),
    hollow: lift(new THREE.MeshStandardMaterial({ color: '#1b130c', roughness: 1, side: THREE.BackSide })),
    brass: lift(new THREE.MeshStandardMaterial({ color: '#c9a24e', metalness: 0.85, roughness: 0.32 })),
    cord: lift(new THREE.MeshStandardMaterial({ color: '#d8cdb0', roughness: 0.9 })),
    cloth: lift(new THREE.MeshStandardMaterial({ color: '#a8322a', roughness: 0.85, side: THREE.DoubleSide })),
    berry: lift(new THREE.MeshStandardMaterial({ color: '#b0102e', roughness: 0.2, metalness: 0.05, emissive: '#4a0010', emissiveIntensity: 0.55 })),
    stem: lift(new THREE.MeshStandardMaterial({ color: '#3f6f2e', roughness: 0.85 })),
    petals: lift(new THREE.MeshStandardMaterial({ map: petalAtlas(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.7 })),
    hive: lift(new THREE.MeshStandardMaterial({ map: hiveTexture(), roughness: 0.95, bumpScale: 0.6 })),
    hiveHole: lift(new THREE.MeshStandardMaterial({ color: '#120d08', roughness: 1 })),
    twigs: lift(new THREE.MeshStandardMaterial({ map: twigTexture(), roughness: 1 })),
    lining: lift(new THREE.MeshStandardMaterial({ color: '#8c8250', roughness: 1, side: THREE.DoubleSide })),
    egg: lift(new THREE.MeshStandardMaterial({ color: '#a9d3d6', roughness: 0.35 })),
    speckled: lift(new THREE.MeshStandardMaterial({ map: speckleTexture(), roughness: 0.4 })),
    carving: lift(new THREE.MeshStandardMaterial({ map: signTextTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, roughness: 1 })),
  }
}

// ── Painted textures ─────────────────────────────────────────────────────────
function glowTexture() {
  return canvas(64, 64, (g) => {
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    grd.addColorStop(0, 'rgba(255,200,120,0.95)'); grd.addColorStop(0.3, 'rgba(255,150,60,0.35)'); grd.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = grd; g.fillRect(0, 0, 64, 64)
  })
}
function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h
  draw(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}
function endGrainTexture() {
  return canvas(256, 256, (g) => {
    g.fillStyle = '#a07a52'; g.fillRect(0, 0, 256, 256)
    for (let r = 120; r > 4; r -= 3 + Math.random() * 5) {
      g.strokeStyle = `rgba(${70 + Math.random() * 30},${45 + Math.random() * 20},${25},${0.35 + Math.random() * 0.3})`
      g.lineWidth = 1 + Math.random() * 2
      g.beginPath(); g.ellipse(128 + Math.random() * 3, 128 + Math.random() * 3, r, r * (0.94 + Math.random() * 0.08), Math.random(), 0, Math.PI * 2); g.stroke()
    }
    for (let k = 0; k < 6; k++) { g.strokeStyle = 'rgba(40,25,12,0.5)'; g.lineWidth = 1.5; const a = Math.random() * 6.28; g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + Math.cos(a) * 120, 128 + Math.sin(a) * 120); g.stroke() }
    // Bark ring round the edge
    g.strokeStyle = '#3d2c1e'; g.lineWidth = 16; g.beginPath(); g.arc(128, 128, 122, 0, Math.PI * 2); g.stroke()
  })
}
/** Four kinds of wildflower head side by side: daisy, bellflower, poppy, buttercup. */
function petalAtlas() {
  return canvas(512, 128, (g) => {
    g.clearRect(0, 0, 512, 128)
    const head = (cx: number, n: number, len: number, wid: number, c0: string, c1: string, centre: string, cr: number) => {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + 0.2
        g.save(); g.translate(cx, 64); g.rotate(a)
        const grd = g.createLinearGradient(0, 0, len, 0); grd.addColorStop(0, c0); grd.addColorStop(1, c1)
        g.fillStyle = grd
        g.beginPath(); g.ellipse(len * 0.55, 0, len * 0.5, wid, 0, 0, Math.PI * 2); g.fill()
        g.strokeStyle = 'rgba(0,0,0,0.12)'; g.lineWidth = 1; g.beginPath(); g.moveTo(len * 0.15, 0); g.lineTo(len * 0.9, 0); g.stroke()
        g.restore()
      }
      const cg = g.createRadialGradient(cx, 64, 0, cx, 64, cr); cg.addColorStop(0, centre); cg.addColorStop(1, 'rgba(90,60,10,1)')
      g.fillStyle = cg; g.beginPath(); g.arc(cx, 64, cr, 0, Math.PI * 2); g.fill()
      for (let k = 0; k < 30; k++) { const a = Math.random() * 6.28, r = Math.random() * cr * 0.85; g.fillStyle = 'rgba(255,240,160,0.6)'; g.fillRect(cx + Math.cos(a) * r, 64 + Math.sin(a) * r, 2, 2) }
    }
    head(64, 16, 54, 9, '#fffdf2', '#f3eedb', '#f2c230', 14)          // daisy
    head(192, 5, 52, 22, '#6a4bc9', '#a894ef', '#e9e1ff', 9)          // bellflower (purple star)
    head(320, 4, 50, 30, '#b8121a', '#f03a2c', '#1a1010', 12)         // poppy
    head(448, 5, 46, 22, '#f2b705', '#ffe25a', '#d6a400', 10)         // buttercup
  })
}
function hiveTexture() {
  return canvas(256, 256, (g) => {
    // Layered grey-beige paper, in wavy bands, as wasps build it
    for (let y = 0; y < 256; y += 4) {
      const v = 150 + Math.sin(y * 0.21) * 25 + Math.random() * 25
      g.fillStyle = `rgb(${v + 12},${v + 4},${v - 18})`
      g.beginPath(); g.moveTo(0, y)
      for (let x = 0; x <= 256; x += 16) g.lineTo(x, y + Math.sin(x * 0.05 + y * 0.3) * 3)
      g.lineTo(256, y + 6); g.lineTo(0, y + 6); g.fill()
    }
    for (let k = 0; k < 900; k++) { g.fillStyle = `rgba(60,50,35,${Math.random() * 0.15})`; g.fillRect(Math.random() * 256, Math.random() * 256, 2, 1) }
  })
}
function twigTexture() {
  return canvas(256, 256, (g) => {
    g.fillStyle = '#5a4630'; g.fillRect(0, 0, 256, 256)
    for (let k = 0; k < 420; k++) {
      const x = Math.random() * 256, y = Math.random() * 256, a = Math.random() * Math.PI, l = 14 + Math.random() * 40
      const v = 70 + Math.random() * 70
      g.strokeStyle = `rgb(${v + 30},${v + 10},${v - 20})`; g.lineWidth = 1 + Math.random() * 2.2
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke()
    }
  })
}
function speckleTexture() {
  return canvas(128, 128, (g) => {
    g.fillStyle = '#d9cfb8'; g.fillRect(0, 0, 128, 128)
    for (let k = 0; k < 160; k++) { g.fillStyle = `rgba(${90 + Math.random() * 40},${60},${40},${0.5 + Math.random() * 0.5})`; g.beginPath(); g.arc(Math.random() * 128, Math.random() * 128, 0.8 + Math.random() * 2.2, 0, 6.28); g.fill() }
  })
}
/** Burnt-in letters for the signposts (one row per place). */
export const SIGN_ROWS = 6
let _signNames: string[] = []
export function setSignNames(n: string[]) { _signNames = n }
function signTextTexture() {
  return canvas(512, 64 * SIGN_ROWS, (g) => {
    g.clearRect(0, 0, 512, 64 * SIGN_ROWS)
    _signNames.forEach((name, i) => {
      g.font = 'bold 38px Georgia, serif'
      g.textAlign = 'center'; g.textBaseline = 'middle'
      g.fillStyle = 'rgba(28,16,8,0.88)'
      g.fillText(name, 248, i * 64 + 34)
      g.fillStyle = 'rgba(255,220,170,0.12)'
      g.fillText(name, 249, i * 64 + 35)
    })
  })
}

// ── Shapes ───────────────────────────────────────────────────────────────────
/** Where a nest's cup sits on its limb: this far out from the trunk surface and this far up (metres, at scale 1) */
export const NEST_OUT = 0.95
export const NEST_UP = 0.12
const cyl = (rt: number, rb: number, h: number, seg = 10) => new THREE.CylinderGeometry(rt, rb, h, seg, 1).translate(0, h / 2, 0)
const strip = (g: THREE.BufferGeometry) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); return g.index ? g.toNonIndexed() : g }
const merge = (gs: THREE.BufferGeometry[]) => mergeGeometries(gs.map(strip), false)!

let _shapes: ReturnType<typeof makeShapes> | null = null
export const thingShapes = () => (_shapes ??= makeShapes())
function makeShapes() {
  // A hollow drum log: bark outside (lying along X), end grain at both ends, dark inside
  const L = 1.45, R = 0.36
  const log = remapBarkUV(new THREE.CylinderGeometry(R, R * 1.06, L, 18, 4, true).rotateZ(Math.PI / 2).translate(0, R, 0), false, L, R)
  const ring = new THREE.RingGeometry(R * 0.62, R, 18, 1)
  const ends = merge([ring.clone().rotateY(Math.PI / 2).translate(L / 2, R, 0), ring.clone().rotateY(-Math.PI / 2).translate(-L / 2, R, 0)])
  const inside = new THREE.CylinderGeometry(R * 0.62, R * 0.62, L, 14, 1, true).rotateZ(Math.PI / 2).translate(0, R, 0)
  const sticks = merge([cyl(0.017, 0.022, 0.55, 6).rotateZ(1.25).translate(0.18, R * 2 + 0.02, 0.14), cyl(0.017, 0.022, 0.55, 6).rotateZ(-1.15).translate(-0.12, R * 2 + 0.02, -0.12)])

  // Wind chimes: a bark post with an arm, tubes hang from cords (the tubes swing on their own)
  const chimePost = remapBarkUV(merge([cyl(0.06, 0.085, 2.4, 10), cyl(0.035, 0.04, 1.15, 8).rotateZ(-Math.PI / 2).translate(0, 2.25, 0)]), false, 2.4, 0.07)
  const tube = cyl(0.022, 0.022, 1, 12).translate(0, -1, 0)                    // hangs down from its top; scaled per tube
  const cordG = cyl(0.004, 0.004, 1, 3).translate(0, -1, 0)

  // Signpost: a bark post; the arrow board and carved name drawn per sign
  const signPost = remapBarkUV(cyl(0.07, 0.09, 2.05, 10), false, 2.05, 0.08)
  const board = merge([new THREE.BoxGeometry(0.06, 0.26, 1.2).translate(0, 1.65, 0.5), new THREE.CylinderGeometry(0.0, 0.2, 0.3, 4, 1).rotateX(Math.PI / 2).rotateZ(Math.PI / 4).scale(0.3, 1, 1).translate(0, 1.65, 1.25)])
  const label = new THREE.PlaneGeometry(1.1, 0.2).rotateY(Math.PI / 2)

  // Dig spot: a low mound of turned earth, a stick with a scrap of red cloth
  const mound = new THREE.SphereGeometry(0.55, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.32, 1)
  const pos = mound.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), z = pos.getZ(i); const n = Math.sin(x * 9) * Math.cos(z * 7) * 0.025 + Math.sin(x * 23 + z * 17) * 0.012; pos.setY(i, pos.getY(i) + n) }
  mound.computeVertexNormals()
  const digStick = remapBarkUV(cyl(0.016, 0.02, 0.75, 6).rotateZ(0.12).translate(0.2, 0.05, 0.05), false, 0.75, 0.02)
  const flag = new THREE.PlaneGeometry(0.18, 0.11, 3, 1).translate(0.11, 0, 0).translate(0.28, 0.72, 0.05)

  // Hive: a papery teardrop with an entrance hole underneath
  const hp: THREE.Vector2[] = []
  for (let i = 0; i <= 16; i++) { const t = i / 16; hp.push(new THREE.Vector2(Math.sin(Math.PI * t) * 0.26 * (0.55 + 0.45 * t), 0.62 * (1 - t) - 0.31)) }
  const hive = new THREE.LatheGeometry(hp, 18).translate(0, 0, 0.24)
  const hole = new THREE.CircleGeometry(0.06, 12).rotateX(Math.PI / 2).translate(0, -0.3, 0.24)

  // Nest, built like a real one: a woven cup of twigs with loose ends sticking out, lined with soft
  // grass, wedged in the fork at the end of a limb that grows out of the trunk. (Local +Z is out from
  // the trunk; the cup's middle is NEST_OUT out and NEST_UP up.)
  const nrng = seededRNG(31)
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
  const stick = (r0: number, r1: number, from: THREE.Vector3, to: THREE.Vector3, seg = 5) => {
    const d = to.clone().sub(from), len = d.length()
    const g = cyl(r1, r0, len, seg)
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()))
    return g.translate(from.x, from.y, from.z)
  }
  const NR = 0.15
  const cup: THREE.BufferGeometry[] = []
  // The woven wall: rings of short twigs laid round the cup, each ring a little wider than the last
  for (let ring = 0; ring < 5; ring++) {
    const y = ring * 0.032, r = NR * (0.55 + ring * 0.12), n = 15 + ring * 3
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + nrng() * 0.35, len = 0.1 + nrng() * 0.08
      const g = cyl(0.0045 + nrng() * 0.004, 0.0055 + nrng() * 0.004, len, 4).rotateZ(-Math.PI / 2).translate(-len / 2, 0, 0)
      g.rotateZ((nrng() - 0.5) * 0.5).rotateY(-a).translate(Math.sin(a) * r, y + (nrng() - 0.5) * 0.015, Math.cos(a) * r)
      cup.push(g)
    }
  }
  // A few loose twig ends poking out and up from the rim
  for (let i = 0; i < 16; i++) {
    const a = nrng() * Math.PI * 2, r0 = NR * (0.85 + nrng() * 0.2), len = 0.1 + nrng() * 0.14
    const from = V(Math.sin(a) * r0, 0.07 + nrng() * 0.06, Math.cos(a) * r0)
    const out = V(Math.sin(a), 0.2 + nrng() * 0.8, Math.cos(a)).normalize().multiplyScalar(len)
    cup.push(stick(0.0045, 0.0028, from, from.clone().add(out), 4))
  }
  const nest = merge(cup)
  // The solid underside of the cup, so no light shows through the weave
  const nestBase = new THREE.SphereGeometry(NR * 0.9, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1, 0.75, 1).translate(0, 0.09, 0)
  // Soft dry-grass lining inside
  const nestLining = new THREE.SphereGeometry(NR * 0.78, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1, 0.55, 1).translate(0, 0.115, 0)
  nest.translate(0, 0.0, 0); nestBase.translate(0, 0, 0)
  const nestShift = (g: THREE.BufferGeometry) => g.translate(0, NEST_UP, NEST_OUT)
  nestShift(nest); nestShift(nestBase); nestShift(nestLining)
  // The limb: grows out of the trunk, rising a little, with a fork under the nest
  const fork = remapBarkUV(merge([
    stick(0.07, 0.034, V(0, -0.1, -0.06), V(0, 0.02, NEST_OUT - 0.05), 8),
    stick(0.026, 0.016, V(0, 0.0, NEST_OUT - 0.4), V(0.2, 0.1, NEST_OUT + 0.02), 6),
    stick(0.026, 0.016, V(0, 0.0, NEST_OUT - 0.4), V(-0.2, 0.08, NEST_OUT + 0.0), 6),
    stick(0.02, 0.012, V(0, 0.0, NEST_OUT - 0.2), V(0.1, 0.07, NEST_OUT + 0.17), 5),
    stick(0.018, 0.01, V(0, 0.0, NEST_OUT - 0.55), V(-0.14, 0.2, NEST_OUT - 0.4), 5),
  ]), false, 1.0, 0.04)
  const egg = new THREE.SphereGeometry(0.035, 12, 8).scale(1, 1.3, 1)

  // A flower: stem and head (the atlas picks which kind)
  const head = new THREE.PlaneGeometry(0.12, 0.12).rotateX(-Math.PI / 2)
  const stem = cyl(0.005, 0.007, 1, 4)
  const berry = new THREE.SphereGeometry(0.036, 12, 9)
  // ── Stone well: a ring of stone, dark water inside, a little wooden roof and a hanging bucket ──
  const wellRing = new THREE.CylinderGeometry(0.72, 0.78, 0.85, 20, 1, true).translate(0, 0.425, 0)
  const wellIn = new THREE.CylinderGeometry(0.6, 0.6, 0.85, 20, 1, true).translate(0, 0.425, 0)
  const wellTop = new THREE.RingGeometry(0.6, 0.74, 20, 1).rotateX(-Math.PI / 2).translate(0, 0.85, 0)
  const wellWater = new THREE.CircleGeometry(0.6, 20).rotateX(-Math.PI / 2).translate(0, 0.3, 0)
  const wellFrame = remapBarkUV(merge([cyl(0.05, 0.06, 1.9, 8).translate(-0.7, 0, 0), cyl(0.05, 0.06, 1.9, 8).translate(0.7, 0, 0), cyl(0.04, 0.04, 1.5, 8).rotateZ(Math.PI / 2).translate(0.75, 1.6, 0)]), false, 1.9, 0.05)
  const wellRoof = merge([new THREE.BoxGeometry(1.8, 0.04, 0.75).rotateX(0.55).translate(0, 2.05, 0.3), new THREE.BoxGeometry(1.8, 0.04, 0.75).rotateX(-0.55).translate(0, 2.05, -0.3)])
  const bucket = merge([cyl(0.13, 0.11, 0.24, 12).translate(0, 0.95, 0), new THREE.TorusGeometry(0.13, 0.008, 4, 14, Math.PI).translate(0, 1.19, 0)])
  const rope = cyl(0.008, 0.008, 0.42, 4).translate(0, 1.19, 0)
  // ── Wayside shrine: a little roofed box on a post, a candle inside ──
  const shrinePost = remapBarkUV(cyl(0.06, 0.07, 1.15, 8), false, 1.15, 0.06)
  const shrineBox = merge([
    new THREE.BoxGeometry(0.46, 0.04, 0.34).translate(0, 1.15, 0),                          // floor
    new THREE.BoxGeometry(0.04, 0.42, 0.34).translate(-0.21, 1.36, 0), new THREE.BoxGeometry(0.04, 0.42, 0.34).translate(0.21, 1.36, 0),
    new THREE.BoxGeometry(0.46, 0.42, 0.03).translate(0, 1.36, -0.155),                       // back
    new THREE.BoxGeometry(0.56, 0.03, 0.46).rotateZ(0.42).translate(-0.13, 1.63, 0), new THREE.BoxGeometry(0.56, 0.03, 0.46).rotateZ(-0.42).translate(0.13, 1.63, 0),
  ])
  const candle = cyl(0.025, 0.025, 0.12, 10).translate(0, 1.17, 0.02)
  const candleFlame = new THREE.ConeGeometry(0.012, 0.04, 7).translate(0, 1.31, 0.02)
  // ── Woodpile: split logs stacked between two stakes ──
  const pileLogs: THREE.BufferGeometry[] = [], pileEnds: THREE.BufferGeometry[] = []
  for (let row = 0; row < 4; row++) for (let k = 0; k < 5 - row; k++) {
    const r = 0.09 + ((row * 7 + k * 3) % 4) * 0.008, x = -0.42 + k * 0.21 + row * 0.105, y = r + row * 0.17
    pileLogs.push(remapBarkUV(new THREE.CylinderGeometry(r, r, 1.0, 9, 1, true).rotateX(Math.PI / 2).translate(x, y, 0), false, 1.0, r))
    const disc = new THREE.CircleGeometry(r, 9)
    pileEnds.push(disc.clone().translate(x, y, 0.5), disc.clone().rotateY(Math.PI).translate(x, y, -0.5))
  }
  const woodLogs = merge(pileLogs), woodEnds = merge(pileEnds)
  const stakes = remapBarkUV(merge([cyl(0.03, 0.035, 0.85, 6).translate(-0.62, 0, 0), cyl(0.03, 0.035, 0.85, 6).translate(0.66, 0, 0)]), false, 0.85, 0.03)
  // ── Mushroom log: a long mossy log on its side, shelf fungus and little caps along it ──
  const LL = 2.6, LR = 0.3
  const mLog = remapBarkUV(new THREE.CylinderGeometry(LR * 0.85, LR, LL, 14, 3, false).rotateZ(Math.PI / 2).translate(0, LR * 0.9, 0), false, LL, LR)
  const mossCap = new THREE.SphereGeometry(LR * 1.02, 14, 6, 0, Math.PI * 2, 0, Math.PI / 3.2).scale(LL / (LR * 2.4), 1, 1).translate(0, LR * 0.62, 0)
  const shelf = new THREE.SphereGeometry(0.11, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.32, 1)
  const smallCap = merge([cyl(0.008, 0.01, 0.06, 5), new THREE.SphereGeometry(0.03, 9, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.06, 0)])
  return { wellRing, wellIn, wellTop, wellWater, wellFrame, wellRoof, bucket, rope, shrinePost, shrineBox, candle, candleFlame, woodLogs, woodEnds, stakes, mLog, mossCap, shelf, smallCap, LL, LR,
    log, ends, inside, sticks, chimePost, tube, cordG, signPost, board, label, mound, digStick, flag, hive, hole, nest, nestBase, nestLining, fork, egg, head, stem, berry }
}

/**
 * Berry bushes: dense, rounded, built from the same scanned leaf sprays as the
 * trees (so they sway in the same wind), three lumps of leaves each. Berries
 * sit in clusters on the outside of the leaves.
 */
let _bushes: { geo: THREE.BufferGeometry; berries: THREE.Vector3[] }[] | null = null
/** Deep green, like a bramble or elder bush in the shade (the trees' leaf sprays, darker). */
export const bushLeafMat = () => leafMaterial('#4f6b38')
export function bushVariants() {
  if (_bushes) return _bushes
  _bushes = [0, 1, 2].map((v) => {
    const rng = seededRNG(4200 + v * 17)
    const lumps = [
      { c: new THREE.Vector3(0, 0.52, 0), r: 0.62 },
      { c: new THREE.Vector3(0.42 + rng() * 0.1, 0.4, 0.15), r: 0.46 },
      { c: new THREE.Vector3(-0.38, 0.38, -0.2 + rng() * 0.15), r: 0.44 },
      { c: new THREE.Vector3(0.05, 0.3, -0.42), r: 0.36 },
    ]
    const geo = mergeGeometries(lumps.map((l) => buildLeafCluster(l.c, l.r, rng, 1.6)), false)!
    const berries: THREE.Vector3[] = []
    for (let k = 0; k < 12; k++) {
      // A little bunch of 3, on the outside of a lump, facing out and a little up
      const l = lumps[k % lumps.length]
      const dir = new THREE.Vector3(rng() - 0.5, 0.15 + rng() * 0.55, rng() - 0.5).normalize()
      const at = l.c.clone().addScaledVector(dir, l.r * 0.92)
      at.y = Math.max(0.16, at.y)
      for (let j = 0; j < 3; j++) berries.push(at.clone().add(new THREE.Vector3((rng() - 0.5) * 0.06, (rng() - 0.5) * 0.06, (rng() - 0.5) * 0.06)))
    }
    return { geo, berries }
  })
  return _bushes
}

/** Turns the head plane's UVs to show one of the 4 flowers in the atlas. */
export function headGeometry(kind: number) {
  const g = thingShapes().head.clone()
  const uv = g.attributes.uv as THREE.BufferAttribute
  for (let i = 0; i < uv.count; i++) uv.setX(i, (kind + uv.getX(i)) / 4)
  uv.needsUpdate = true
  return g
}

/** The scanned shrub's leaves (needs its alpha mask, which the gltf leaves out). */
let _shrubMat: THREE.MeshStandardMaterial | null = null
export function shrubMaterial(src: THREE.Material) {
  if (_shrubMat) return _shrubMat
  const m = (src as THREE.MeshStandardMaterial).clone()
  const a = tl.load('/models/shrub_03/textures/shrub_03_alpha_1k.jpg')
  a.flipY = false
  m.alphaMap = a; m.alphaTest = 0.5; m.transparent = false; m.side = THREE.DoubleSide
  m.color.set('#e8f2dc')
  m.userData.rfNoLift = true
  m.shadowSide = THREE.DoubleSide
  _shrubMat = m
  return m
}
