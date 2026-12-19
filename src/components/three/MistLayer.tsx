import { useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { seededRNG } from '../../utils/rng'
import { daylight } from '../../world/timeOfDay'
import { CAMPFIRE_XZ, WORLD_CENTER } from '../../world/layout'

/**
 * Mist creeping out of the dark forest.
 *
 * Soft upright banks of noisy fog are born deep among the trees, drift slowly
 * toward the clearing with a gentle curl, and thin out as they reach the
 * cabin and campfire. They always stand upright and turn to face you, and they
 * fade when you walk into one so they never read as flat cards. At night the
 * banks near the fire glow warm. One draw call; the motion runs on the CPU for
 * about 110 points.
 */

const COUNT = 110
const BORN_R = 52       // where banks appear (m from the clearing centre)
const FADE_R = 11       // where they've thinned away

// ── Tileable fbm smoke texture ───────────────────────────────────────────────
function smokeTexture() {
  const S = 256
  const c = document.createElement('canvas')
  c.width = c.height = S
  const g = c.getContext('2d')!
  const img = g.createImageData(S, S)
  const rng = seededRNG(4711)
  // Periodic value noise: lattice wraps, so the texture tiles seamlessly
  const octave = (cells: number) => {
    const grid = new Float32Array(cells * cells)
    for (let i = 0; i < grid.length; i++) grid[i] = rng()
    return (x: number, y: number) => {
      const fx = (x / S) * cells, fy = (y / S) * cells
      const x0 = Math.floor(fx), y0 = Math.floor(fy)
      const tx = fx - x0, ty = fy - y0
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty)
      const at = (i: number, j: number) => grid[((j % cells) + cells) % cells * cells + ((i % cells) + cells) % cells]
      const a = at(x0, y0), b = at(x0 + 1, y0), c2 = at(x0, y0 + 1), d = at(x0 + 1, y0 + 1)
      return (a + (b - a) * sx) * (1 - sy) + (c2 + (d - c2) * sx) * sy
    }
  }
  const octs = [4, 8, 16, 32, 64].map(octave)
  const w = [0.5, 0.26, 0.13, 0.07, 0.04]
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let v = 0
    for (let k = 0; k < octs.length; k++) v += octs[k](x, y) * w[k]
    // Billowy: push the contrast so there are clear wisps and gaps
    v = Math.min(1, Math.max(0, (v - 0.32) * 2.1))
    v = v * v * (3 - 2 * v)
    const i = (y * S + x) * 4
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255
    img.data[i + 3] = Math.round(v * 255)
  }
  g.putImageData(img, 0, 0)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.NoColorSpace
  return t
}

const VERT = /* glsl */ `
attribute vec3 aOffset;
attribute vec2 aSize;
attribute float aAlpha;
attribute float aSeed;
varying vec2 vUv;
varying float vAlpha;
varying float vSeed;
varying vec3 vWorld;
void main() {
  // Upright billboard: turns to face the camera around the vertical axis only
  vec3 right = vec3( viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0] );
  right.y = 0.0;
  right = normalize( right );
  vec3 world = aOffset + right * position.x * aSize.x + vec3( 0.0, 1.0, 0.0 ) * position.y * aSize.y;
  vUv = uv;
  vAlpha = aAlpha;
  vSeed = aSeed;
  vWorld = world;
  gl_Position = projectionMatrix * viewMatrix * vec4( world, 1.0 );
}
`

const FRAG = /* glsl */ `
uniform sampler2D uSmoke;
uniform float uTime;
uniform vec3 uColor;
uniform vec3 uFire;
uniform float uFireGlow;
varying vec2 vUv;
varying float vAlpha;
varying float vSeed;
varying vec3 vWorld;
void main() {
  // Two layers of smoke sliding past each other, so the bank keeps changing shape
  vec2 uv1 = vec2( vUv.x * 1.6 + vSeed * 7.0 + uTime * 0.012, vUv.y * 0.7 + vSeed * 3.0 );
  vec2 uv2 = vec2( vUv.x * 0.9 - vSeed * 5.0 - uTime * 0.008, vUv.y * 0.45 + uTime * 0.004 + vSeed );
  float s = texture2D( uSmoke, uv1 ).a * 0.65 + texture2D( uSmoke, uv2 ).a * 0.6;
  s = smoothstep( 0.18, 1.0, s );
  // Soft edges: wide fade at the sides, gentle at the top, melts into the ground
  float edge = smoothstep( 0.0, 0.32, vUv.x ) * ( 1.0 - smoothstep( 0.68, 1.0, vUv.x ) );
  float top = 1.0 - smoothstep( 0.45, 1.0, vUv.y );
  float ground = smoothstep( 0.0, 0.18, vWorld.y );
  float a = s * edge * top * ground * vAlpha;
  if ( a < 0.002 ) discard;
  // Warm firelight in the mist near the campfire
  float fd = length( vWorld.xz - uFire.xy );
  vec3 col = uColor + vec3( 1.0, 0.45, 0.15 ) * uFireGlow * exp( - fd / 4.5 ) * ( 1.0 - smoothstep( 0.3, 3.0, vWorld.y ) );
  gl_FragColor = vec4( col, a );
}
`

interface Bank {
  ang: number; r: number; speed: number; curl: number; phase: number
  y: number; w: number; h: number; alpha: number; seed: number
}

export default function MistLayer() {
  const scene = useThree((s) => s.scene)
  const mesh = useRef<THREE.InstancedMesh>(null)

  const { geo, mat, banks, attrs, rng } = useMemo(() => {
    const rng = seededRNG(1313)
    const geo = new THREE.PlaneGeometry(1, 1)
    geo.translate(0, 0.5, 0)            // base at the bottom edge
    const offset = new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 3), 3)
    const size = new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 2), 2)
    const alpha = new THREE.InstancedBufferAttribute(new Float32Array(COUNT), 1)
    const seed = new THREE.InstancedBufferAttribute(new Float32Array(COUNT), 1)
    for (const a of [offset, size, alpha]) a.setUsage(THREE.DynamicDrawUsage)
    geo.setAttribute('aOffset', offset)
    geo.setAttribute('aSize', size)
    geo.setAttribute('aAlpha', alpha)
    geo.setAttribute('aSeed', seed)

    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uSmoke: { value: smokeTexture() },
        uTime: { value: 0 },
        uColor: { value: new THREE.Color('#7e9c90') },
        uFire: { value: new THREE.Vector2(CAMPFIRE_XZ.x, CAMPFIRE_XZ.z) },
        uFireGlow: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      fog: false,
    })
    mat.userData.rfNoLift = true

    const spawn = (b: Partial<Bank>, fresh: boolean): Bank => ({
      ang: rng() * Math.PI * 2,
      // Fresh banks start anywhere along the path; later ones are born deep in the forest
      r: fresh ? FADE_R + rng() * (BORN_R - FADE_R) : BORN_R + rng() * 6,
      speed: 0.22 + rng() * 0.28,
      curl: (rng() - 0.5) * 0.012,
      phase: rng() * 10,
      y: -0.15 + rng() * 0.5,
      w: 7 + rng() * 9,
      h: 2.0 + rng() * 2.6,
      alpha: 0.13 + rng() * 0.17,
      seed: rng(),
      ...b,
    })
    const banks = Array.from({ length: COUNT }, () => spawn({}, true))
    for (let i = 0; i < COUNT; i++) seed.setX(i, banks[i].seed)
    return { geo, mat, banks, attrs: { offset, size, alpha }, rng: { spawn } }
  }, [])

  const tmpCol = useMemo(() => new THREE.Color(), [])
  const centre = useMemo(() => ({ x: WORLD_CENTER.x, z: WORLD_CENTER.z }), [])

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const t = state.clock.elapsedTime
    const cam = state.camera.position
    const u = mat.uniforms
    u.uTime.value = t
    // Same colour family as the scene fog, a touch brighter (mist scatters light)
    if (scene.fog instanceof THREE.Fog) {
      tmpCol.copy(scene.fog.color).multiplyScalar(1.35)
      tmpCol.r += 0.015; tmpCol.g += 0.02; tmpCol.b += 0.022
      ;(u.uColor.value as THREE.Color).copy(tmpCol)
    }
    u.uFireGlow.value = 0.22 * daylight.fireflies
    // Mist banks only in the dark (none by day)
    const nightK = THREE.MathUtils.clamp((daylight.fireflies - 0.2) * 1.5, 0, 1)
    if (mesh.current) mesh.current.visible = nightK > 0.01

    // Away from the clearing, the mist's centre glides along with you
    const far = Math.hypot(cam.x - WORLD_CENTER.x, cam.z - WORLD_CENTER.z) > 45
    const tx = far ? cam.x : WORLD_CENTER.x, tz = far ? cam.z : WORLD_CENTER.z
    const kc = 1 - Math.exp(-0.6 * dt)
    centre.x += (tx - centre.x) * kc; centre.z += (tz - centre.z) * kc
    if (Math.hypot(tx - centre.x, tz - centre.z) > 60) { centre.x = tx; centre.z = tz }

    for (let i = 0; i < COUNT; i++) {
      const b = banks[i]
      // Creep inward, with a slow sideways curl
      b.r -= b.speed * dt
      b.ang += b.curl * dt + Math.sin(t * 0.05 + b.phase) * 0.0006
      if (b.r < FADE_R) banks[i] = rng.spawn({ seed: b.seed }, false)
      const bb = banks[i]
      // Around the clearing it creeps in toward the fire; out in the deep
      // forest it rolls around you instead, wherever you are
      const x = centre.x + Math.cos(bb.ang) * bb.r
      const z = centre.z + Math.sin(bb.ang) * bb.r
      attrs.offset.setXYZ(i, x, bb.y + Math.sin(t * 0.1 + bb.phase) * 0.12, z)
      // Banks swell a little as they roll forward
      const swell = 1 + Math.sin(t * 0.07 + bb.phase) * 0.12
      attrs.size.setXY(i, bb.w * swell, bb.h * swell)
      // Fade in deep in the forest, thin out near the clearing, and fade
      // when you're close enough to be inside it
      const born = THREE.MathUtils.smoothstep(BORN_R + 6 - bb.r, 0, 8)
      const thin = THREE.MathUtils.smoothstep(bb.r, FADE_R, FADE_R + 12)
      const dCam = Math.hypot(cam.x - x, cam.z - z)
      const near = THREE.MathUtils.smoothstep(dCam, 2.5, 9)
      attrs.alpha.setX(i, bb.alpha * born * thin * near * nightK)
    }
    attrs.offset.needsUpdate = true
    attrs.size.needsUpdate = true
    attrs.alpha.needsUpdate = true
  })

  return <instancedMesh ref={mesh} args={[geo, mat, COUNT]} frustumCulled={false} renderOrder={-1} />
}
