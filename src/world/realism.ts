import * as THREE from 'three'
import { seasonLook } from './seasons'

/**
 * Photo-scanned materials for the forest (Poly Haven, CC0):
 *  - bark_willow_02 for every trunk, branch, log and stump
 *  - shrub_03 leaf photos, painted into a "leaf spray" texture for the canopies
 *  - fern_02 scanned ferns (geometry helpers here, loaded with useGLTF)
 */

const loader = new THREE.TextureLoader()      // DefaultLoadingManager → splash progress
const imgLoader = new THREE.ImageLoader()

export const BARK_URLS = ['diff', 'nor', 'rough'].map((k) => `/textures/trees/bark_${k}.jpg`)
const LEAF_DIFF = '/models/shrub_03/textures/shrub_03_diff_1k.jpg'
const LEAF_ALPHA = '/models/shrub_03/textures/shrub_03_alpha_1k.jpg'
export const FERN_URL = '/models/fern_02/fern_02.gltf'
const FERN_ALPHA = '/models/fern_02/textures/fern_02_alpha_1k.jpg'

// ── Shader extras, by graphics level ─────────────────────────────────────────
/** 0 none · 1 leaf shading · 2 moss, ground shade and sunlight through the leaves (set from the graphics level) */
export const treeShade = { value: 2 }
/** Where the light comes from (sun by day, moon at night) and how strong it is: leaves glow when you look toward it */
export const leafLight = { dir: { value: new THREE.Vector3(0.3, 0.8, 0.5) }, k: { value: 0 } }
const NOISE_GLSL = `
float rfHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float rfNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(rfHash(i), rfHash(i + vec3(1,0,0)), f.x), mix(rfHash(i + vec3(0,1,0)), rfHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(rfHash(i + vec3(0,0,1)), rfHash(i + vec3(1,0,1)), f.x), mix(rfHash(i + vec3(0,1,1)), rfHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`
// ── Bark ─────────────────────────────────────────────────────────────────────
let _bark: { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture } | null = null
function barkMaps() {
  if (_bark) return _bark
  const [map, normalMap, roughnessMap] = BARK_URLS.map((u) => {
    const t = loader.load(u)
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.anisotropy = 8
    return t
  })
  map.colorSpace = THREE.SRGBColorSpace
  return (_bark = { map, normalMap, roughnessMap })
}

const _barkMats = new Map<string, THREE.MeshStandardMaterial>()
/** Scanned bark. Geometry UVs must be in "bark units" (see remapBarkUV). */
export function barkMaterial(tint = '#948576') {
  let m = _barkMats.get(tint)
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      ...barkMaps(), color: tint, roughness: 1, metalness: 0,
      normalScale: new THREE.Vector2(1.3, 1.3),
    })
    m.userData.rfNoLift = true                 // real-world colour already
    // Moss on the shady side and the low trunk, darker where the trunk meets the ground
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uShade = treeShade
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vRfWorld;\nvarying vec3 vRfN;')
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
          vec3 rfnn = objectNormal;
          #ifdef USE_INSTANCING
            rfnn = mat3(instanceMatrix) * rfnn;
          #endif
          vRfN = normalize(mat3(modelMatrix) * rfnn);`)
        .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
          vec4 rfW4 = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            rfW4 = instanceMatrix * rfW4;
          #endif
          vRfWorld = (modelMatrix * rfW4).xyz;`)
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform float uShade;\nvarying vec3 vRfWorld;\nvarying vec3 vRfN;\n${NOISE_GLSL}`)
        .replace('#include <map_fragment>', `#include <map_fragment>
          if (uShade > 0.5) {
            float rfY = vRfWorld.y;
            diffuseColor.rgb *= mix(0.5, 1.0, smoothstep(0.0, 0.55, rfY));
            if (uShade > 1.5) {
              float n1 = rfNoise(vec3(vRfWorld.x * 1.7, vRfWorld.y * 0.9, vRfWorld.z * 1.7));
              float n2 = rfNoise(vRfWorld * 5.0);
              float side = dot(normalize(vRfN.xz + vec2(1e-4)), vec2(-0.6, -0.8)) * 0.5 + 0.5;
              float low = 1.0 - smoothstep(0.1, 2.2, rfY);
              float top = clamp(vRfN.y, 0.0, 1.0);
              float moss = clamp(side * 0.55 + low * 0.55 + top * 0.5 + (n1 - 0.5) * 0.9 + (n2 - 0.5) * 0.35 - 0.62, 0.0, 1.0);
              moss = smoothstep(0.0, 0.45, moss);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.27, 0.07) * mix(0.8, 1.3, n2), moss * 0.85);
            }
          }`)
    }
    m.customProgramCacheKey = () => 'rf-bark-moss'
    _barkMats.set(tint, m)
  }
  return m
}

/** One texture repeat covers about this many metres of bark. */
const BARK_TILE = 1.5

/**
 * Rewrites a geometry's UVs so the bark grain runs along the trunk / log and
 * the texture keeps its real size. `alongIsU` is true for TubeGeometry (u runs
 * along the tube), false for LatheGeometry (v runs up the trunk).
 */
export function remapBarkUV(g: THREE.BufferGeometry, alongIsU: boolean, length: number, radius: number) {
  const uv = g.attributes.uv as THREE.BufferAttribute | undefined
  if (!uv) return g
  const around = Math.max(1, Math.round((Math.PI * 2 * radius) / BARK_TILE))
  const along = Math.max(0.5, length / BARK_TILE)
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i), v = uv.getY(i)
    const a = alongIsU ? u : v, r = alongIsU ? v : u
    uv.setXY(i, r * around, a * along)
  }
  uv.needsUpdate = true
  return g
}

// ── Leaf spray (canopy cards) ────────────────────────────────────────────────
// Where each whole leaf sits in the shrub_03 photo (px in the 1024² atlas, stem at the bottom)
const LEAVES: [number, number, number, number][] = [
  [55, 40, 270, 302], [325, 125, 522, 357], [30, 318, 320, 664], [470, 388, 606, 592],
  [50, 688, 250, 922], [303, 640, 412, 787], [488, 618, 768, 962],
]

let _spray: THREE.CanvasTexture | null = null
function sprayTexture() {
  if (_spray) return _spray
  const S = 1024
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = S
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  _spray = tex

  Promise.all([LEAF_DIFF, LEAF_ALPHA].map((u) => new Promise<HTMLImageElement>((res, rej) => imgLoader.load(u, res, undefined, rej))))
    .then(([diff, alpha]) => {
      // Leaf photo + its mask → one RGBA atlas, graded toward deep summer green
      const atlas = document.createElement('canvas')
      atlas.width = atlas.height = 1024
      const a = atlas.getContext('2d', { willReadFrequently: true })!
      a.drawImage(alpha, 0, 0, 1024, 1024)
      const mask = a.getImageData(0, 0, 1024, 1024).data
      a.drawImage(diff, 0, 0, 1024, 1024)
      const img = a.getImageData(0, 0, 1024, 1024)
      const d = img.data
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g = d[i + 1], b = d[i + 2]
        d[i] = r * 0.52
        d[i + 1] = g * 0.74
        d[i + 2] = b * 0.42
        d[i + 3] = mask[i]
      }
      a.putImageData(img, 0, 0)

      const ctx = canvas.getContext('2d')!
      ctx.clearRect(0, 0, S, S)
      let seed = 7
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
      const leaf = (x: number, y: number, ang: number, h: number, shade: number) => {
        const [x0, y0, x1, y1] = LEAVES[Math.floor(rnd() * LEAVES.length)]
        const w = h * (x1 - x0) / (y1 - y0)
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(ang)
        if (rnd() < 0.5) ctx.scale(-1, 1)
        ctx.filter = `brightness(${shade.toFixed(2)}) hue-rotate(${Math.round((rnd() - 0.5) * 24)}deg) saturate(${(0.75 + rnd() * 0.35).toFixed(2)})`
        ctx.drawImage(atlas, x0, y0, x1 - x0, y1 - y0, -w / 2, -h, w, h)
        ctx.restore()
      }

      // Twigs radiating from the middle, leaves along them, back layers darker
      const C = S / 2
      const twigs = 7
      for (let layer = 0; layer < 2; layer++) {
        for (let t = 0; t < twigs; t++) {
          const dir = (t / twigs) * Math.PI * 2 + rnd() * 0.6 + layer * 0.45
          const len = 260 + rnd() * 170
          const ex = C + Math.sin(dir) * len, ey = C - Math.cos(dir) * len
          ctx.filter = 'none'
          ctx.strokeStyle = '#3b2c1e'
          ctx.lineCap = 'round'
          ctx.lineWidth = 5 - layer * 1.5
          ctx.beginPath(); ctx.moveTo(C, C); ctx.lineTo(ex, ey); ctx.stroke()
          const n = 6 + Math.floor(rnd() * 3)
          for (let i = 1; i <= n; i++) {
            const f = i / n
            const px = C + (ex - C) * f, py = C + (ey - C) * f
            const side = i % 2 ? 1 : -1
            const ang = dir + side * (0.55 + rnd() * 0.5) * (1 - f * 0.6)
            const h = (95 + rnd() * 80) * (1.05 - f * 0.3)
            leaf(px, py, ang, h, (layer ? 0.88 : 0.62) + rnd() * 0.22)
          }
          leaf(ex, ey, dir, 110 + rnd() * 50, (layer ? 0.95 : 0.7) + rnd() * 0.15)
        }
      }
      // A few leaves to fill the centre
      for (let i = 0; i < 14; i++) {
        const ang = rnd() * Math.PI * 2, r = rnd() * 120
        leaf(C + Math.sin(ang) * r, C - Math.cos(ang) * r, ang, 100 + rnd() * 60, 0.8 + rnd() * 0.25)
      }
      tex.needsUpdate = true
    })
    .catch((e) => console.warn('Leaf texture failed', e))
  return tex
}

/** Shared wind clock for the leaf flutter (advanced by <Tree/>). */
export const leafWind = { value: 0, last: 0 }

const _leafMats = new Map<string, THREE.MeshStandardMaterial>()
/** Alpha-tested leaf cards with soft "canopy" normals and a gentle flutter. */
export function leafMaterial(tint = '#ffffff') {
  let m = _leafMats.get(tint)
  if (m) return m
  m = new THREE.MeshStandardMaterial({
    map: sprayTexture(), color: tint, alphaTest: 0.45, side: THREE.DoubleSide,
    roughness: 0.78, metalness: 0, emissive: '#1d3412', emissiveIntensity: 0.12,
  })
  m.shadowSide = THREE.DoubleSide
  m.userData.rfNoLift = true
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = leafWind
    sh.uniforms.uShade = treeShade
    sh.uniforms.uSunDir = leafLight.dir
    sh.uniforms.uSunK = leafLight.k
    sh.uniforms.uSeasonLeaf = seasonLook.leaf
    sh.uniforms.uSnow = seasonLook.snow
    sh.uniforms.uBlossom = seasonLook.blossom
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWind;\nvarying vec3 vRfWorld;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float wph = position.x * 2.3 + position.z * 1.9 + position.y * 1.3;
        transformed.x += sin(uWind * 2.2 + wph) * 0.025;
        transformed.y += sin(uWind * 2.9 + wph * 1.7) * 0.018;
        transformed.z += cos(uWind * 1.8 + wph) * 0.025;`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 rfW4 = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          rfW4 = instanceMatrix * rfW4;
        #endif
        vRfWorld = (modelMatrix * rfW4).xyz;`)
    // Canopy normals point away from the crown on both sides of a card,
    // so the crown shades like a soft volume instead of flickering cards.
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uShade;\nuniform vec3 uSunDir;\nuniform float uSunK;\nuniform vec3 uSeasonLeaf;\nuniform float uSnow;\nuniform float uBlossom;\nvarying vec3 vRfWorld;')
      .replace('#include <normal_fragment_begin>',
        THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''))
      // Seasons: autumn reds and golds (varying leaf to leaf), pale spring
      // blossom, winter's bare grey with snow settled on the tops of the crowns
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          float rfN = fract(sin(dot(floor(vRfWorld * 2.7), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          vec3 rfTint = uSeasonLeaf * mix(0.85, 1.15, rfN);
          diffuseColor.rgb *= rfTint;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.82, 0.9), uBlossom * step(0.86, rfN) * 0.7);
          float rfTop = smoothstep(-0.1, 0.6, normalize(vNormal).y);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.95, 1.0), uSnow * rfTop * 0.65);
        }`)
      // Shading and light through the leaves (after the lighting normal is known)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (uShade > 0.5) {
          vec3 rfWN = inverseTransformDirection(normal, viewMatrix);
          // Leaves facing the sky are brighter, those facing the ground are in shade
          diffuseColor.rgb *= mix(0.76, 1.14, rfWN.y * 0.5 + 0.5);
        }
        if (uShade > 1.5) {
          vec3 rfV = normalize(vRfWorld - cameraPosition);
          float rfBack = pow(clamp(dot(rfV, uSunDir), 0.0, 1.0), 3.0);
          // Looking toward the sun: it glows green-gold through the leaves
          totalEmissiveRadiance += diffuseColor.rgb * vec3(0.9, 1.0, 0.45) * rfBack * uSunK * 1.4;
          float rfRim = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 2.0);
          totalEmissiveRadiance += diffuseColor.rgb * rfRim * 0.06 * uSunK;
        }`)
  }
  m.customProgramCacheKey = () => 'rf-leafcards-season2'
  _leafMats.set(tint, m)
  return m
}

/**
 * A leafy crown cluster made of alpha-tested cards (replaces the old blobs).
 * `density` < 1 for distant trees, which get fewer, bigger cards.
 */
export function buildLeafCluster(center: THREE.Vector3, radius: number, rng: () => number, density = 1) {
  const size = THREE.MathUtils.clamp(radius * 0.8, 0.55, 1.5) * (density < 1 ? 1.25 : 1)
  const count = Math.min(360, Math.max(10, Math.round(26 * (radius / size) ** 2 * density + 6)))
  const pos = new Float32Array(count * 12)
  const nor = new Float32Array(count * 12)
  const uv = new Float32Array(count * 8)
  const idx = new Uint32Array(count * 6)
  const n = new THREE.Vector3(), t = new THREE.Vector3(), b = new THREE.Vector3()
  const p = new THREE.Vector3(), c = new THREE.Vector3(), o = new THREE.Vector3()
  const rnd3 = () => new THREE.Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5)
  for (let k = 0; k < count; k++) {
    // Spread through the crown, denser toward the outside
    const dir = rnd3().normalize()
    const r = radius * (0.3 + 0.7 * Math.sqrt(rng()))
    p.set(dir.x * r, dir.y * r * 0.72, dir.z * r).add(center)
    n.copy(dir).add(rnd3().multiplyScalar(1.1)).normalize()
    t.set(0, 1, 0).cross(n)
    if (t.lengthSq() < 1e-4) t.set(1, 0, 0)
    t.normalize()
    b.crossVectors(n, t)
    const spin = rng() * Math.PI * 2
    const cs = Math.cos(spin), sn = Math.sin(spin)
    const s = size * (0.75 + rng() * 0.5) * 0.5
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
    corners.forEach(([cx, cy], j) => {
      const x = (cx * cs - cy * sn) * s, y = (cx * sn + cy * cs) * s
      c.copy(p).addScaledVector(t, x).addScaledVector(b, y)
      pos.set([c.x, c.y, c.z], (k * 4 + j) * 3)
      o.copy(c).sub(center)
      o.y /= 0.72
      o.normalize().multiplyScalar(0.75).addScaledVector(n, 0.25).normalize()
      nor.set([o.x, o.y, o.z], (k * 4 + j) * 3)
      uv.set([(cx + 1) / 2, (cy + 1) / 2], (k * 4 + j) * 2)
    })
    idx.set([k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3], k * 6)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  g.setIndex(new THREE.BufferAttribute(idx, 1))
  return g
}

// ── Scanned ferns ────────────────────────────────────────────────────────────
type Gltf = { scene: THREE.Object3D }
let _fern: { geos: THREE.BufferGeometry[]; mat: THREE.MeshStandardMaterial } | null = null
/** The four fern_02 plants, each centred on its own root, plus their material. */
export function fernScan(gltf: Gltf) {
  if (_fern) return _fern
  const geos: THREE.BufferGeometry[] = []
  let mat: THREE.MeshStandardMaterial | null = null
  gltf.scene.updateMatrixWorld(true)
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    const g = m.geometry.clone().applyMatrix4(m.matrixWorld)
    g.computeBoundingBox()
    const bb = g.boundingBox!
    g.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y - 0.02, -(bb.min.z + bb.max.z) / 2)
    geos.push(g)
    mat ??= (m.material as THREE.MeshStandardMaterial).clone()
  })
  const m = mat ?? new THREE.MeshStandardMaterial()
  // The JPG colour map has no alpha, so the cut-out comes from the separate mask
  const alpha = loader.load(FERN_ALPHA)
  alpha.flipY = false
  m.alphaMap = alpha
  m.alphaTest = 0.5
  m.transparent = false
  m.side = THREE.DoubleSide
  m.color.set('#c8d0b8')
  m.userData.rfNoLift = true
  return (_fern = { geos, mat: m })
}

/** Called from preloadAll so all of this is ready behind the splash screen. */
export function preloadRealism() {
  barkMaps()
  sprayTexture()
}
