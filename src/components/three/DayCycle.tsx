import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Stars } from '@react-three/drei'
import * as THREE from 'three'
import type { BloomEffect } from 'postprocessing'
import { useForestStore } from '../../store/useForestStore'
import { currentHour, dayPhase, daylight, gameClock, tickClock } from '../../world/timeOfDay'
import { night, useNight } from '../../world/night'
import { weather } from '../../world/rhythm'
import { playerPos } from '../../world/shared'
import { useSettings } from '../../world/settings'
import { distanceCull } from './Performance'
import { sceneIsReady } from '../../world/preload'
import { useGfx, PRESETS } from '../../world/quality'
import { leafLight } from '../../world/realism'
import { moonNow, updateMoon, illumination } from '../../world/moon'

/** Sun-shadow sharpness for the graphics level (changed live in Settings: see the effect below) */
const SHADOW0 = PRESETS[useGfx.getState().level].shadow

// ── Keyframes ────────────────────────────────────────────────────────────────
const COLOR_KEYS = ['top', 'horizon', 'ground', 'sunColor', 'bg', 'fog', 'amb', 'hemiSky', 'hemiGround', 'main', 'rim'] as const
const NUM_KEYS = ['skyOpacity', 'sunGlow', 'fogNear', 'fogFar', 'ambI', 'hemiI', 'mainI', 'sunWeight', 'rimI', 'stars', 'fireflies', 'bloomI', 'bloomT', 'albedo'] as const
type ColorKey = typeof COLOR_KEYS[number]
type NumKey = typeof NUM_KEYS[number]
type Spec = Record<ColorKey, string> & Record<NumKey, number>
type State = Record<ColorKey, THREE.Color> & Record<NumKey, number>

/**
 * Night = the forest's original look, value for value. The sky dome is fully
 * transparent (skyOpacity 0) so the original plain night background shows.
 */
const NIGHT: Spec = {
  top: '#060f08', horizon: '#060f08', ground: '#060f08', skyOpacity: 0, sunGlow: 0, sunColor: '#000000',
  bg: '#060f08', fog: '#060f08', fogNear: 20, fogFar: 90,
  amb: '#2d5a3f', ambI: 0.12,
  hemiSky: '#1a3a20', hemiGround: '#0a0d08', hemiI: 0.25,
  main: '#c8dff0', mainI: 0.5, sunWeight: 0,      // main light = moonlight
  rim: '#3a6b40', rimI: 0.18,
  stars: 1, fireflies: 1, bloomI: 1.6, bloomT: 0.18, albedo: 0,
}

const DAWN: Spec = {
  top: '#2b3a66', horizon: '#e3956f', ground: '#2a2620', skyOpacity: 1, sunGlow: 1.0, sunColor: '#ffb27a',
  bg: '#2b3a66', fog: '#9a8a8c', fogNear: 70, fogFar: 175,          // clear air by day: only a faint far haze, no mist
  amb: '#6a5a70', ambI: 0.25,
  hemiSky: '#8a8ab0', hemiGround: '#1a1610', hemiI: 0.45,
  main: '#ffb27a', mainI: 0.9, sunWeight: 1,
  rim: '#7a5a80', rimI: 0.15,
  stars: 0.25, fireflies: 0.2, bloomI: 0.9, bloomT: 0.55, albedo: 0.45,
}

const MORNING: Spec = {
  top: '#4a82c6', horizon: '#cfe0e8', ground: '#3a3a30', skyOpacity: 1, sunGlow: 0.7, sunColor: '#ffe9c4',
  bg: '#4a82c6', fog: '#a9bfc0', fogNear: 72, fogFar: 180,
  amb: '#b9c8d4', ambI: 0.4,
  hemiSky: '#bcd6f0', hemiGround: '#2a2418', hemiI: 0.7,
  main: '#ffe9c4', mainI: 2.0, sunWeight: 1,
  rim: '#a8c4a8', rimI: 0.3,
  stars: 0, fireflies: 0, bloomI: 0.4, bloomT: 0.85, albedo: 1,
}

const NOON: Spec = {
  top: '#3d76c4', horizon: '#b5d2e6', ground: '#3a3a30', skyOpacity: 1, sunGlow: 0.55, sunColor: '#fff6e6',
  bg: '#3d76c4', fog: '#a3bccb', fogNear: 75, fogFar: 185,
  amb: '#c4d2de', ambI: 0.45,
  hemiSky: '#c4dcf5', hemiGround: '#2e2a1c', hemiI: 0.8,
  main: '#fff6e6', mainI: 2.6, sunWeight: 1,
  rim: '#b0c8b0', rimI: 0.32,
  stars: 0, fireflies: 0, bloomI: 0.35, bloomT: 0.9, albedo: 1,
}

const AFTERNOON: Spec = {
  top: '#4a79bd', horizon: '#d4d6c8', ground: '#3a3428', skyOpacity: 1, sunGlow: 0.75, sunColor: '#ffe2b0',
  bg: '#4a79bd', fog: '#b3bcb0', fogNear: 74, fogFar: 182,
  amb: '#c8c4b8', ambI: 0.4,
  hemiSky: '#c8d4e8', hemiGround: '#2e2618', hemiI: 0.7,
  main: '#ffe2b0', mainI: 2.2, sunWeight: 1,
  rim: '#b8b890', rimI: 0.3,
  stars: 0, fireflies: 0, bloomI: 0.4, bloomT: 0.85, albedo: 1,
}

const SUNSET: Spec = {
  top: '#3a4677', horizon: '#f2913f', ground: '#2a2018', skyOpacity: 1, sunGlow: 1.3, sunColor: '#ff9a4a',
  bg: '#3a4677', fog: '#8a6a58', fogNear: 60, fogFar: 165,
  amb: '#8a6a6a', ambI: 0.3,
  hemiSky: '#c89a8a', hemiGround: '#20160e', hemiI: 0.55,
  main: '#ff9a4a', mainI: 1.5, sunWeight: 1,
  rim: '#8a5a70', rimI: 0.22,
  stars: 0.1, fireflies: 0.25, bloomI: 0.9, bloomT: 0.55, albedo: 0.7,
}

const TWILIGHT: Spec = {
  top: '#141c3c', horizon: '#5e3c5e', ground: '#140e10', skyOpacity: 1, sunGlow: 0.4, sunColor: '#a05a6a',
  bg: '#141c3c', fog: '#2a2030', fogNear: 18, fogFar: 85,
  amb: '#3a3a5a', ambI: 0.18,
  hemiSky: '#3a3a6a', hemiGround: '#0c0a0c', hemiI: 0.32,
  main: '#9a8ac0', mainI: 0.35, sunWeight: 0,      // the moon takes over
  rim: '#4a4a70', rimI: 0.15,
  stars: 0.7, fireflies: 0.8, bloomI: 1.3, bloomT: 0.25, albedo: 0.15,
}

/** Hours (local time) → look. Between keyframes the look blends smoothly. */
const KEYS: { h: number; spec: Spec }[] = [
  { h: 0,    spec: NIGHT },
  { h: 4.8,  spec: NIGHT },
  { h: 5.9,  spec: DAWN },
  { h: 7.5,  spec: MORNING },
  { h: 12.5, spec: NOON },
  { h: 16.3, spec: AFTERNOON },
  { h: 18.0, spec: SUNSET },
  { h: 19.3, spec: TWILIGHT },
  { h: 20.5, spec: NIGHT },
  { h: 24,   spec: NIGHT },
]

const COMPILED = KEYS.map(({ h, spec }) => {
  const s = {} as State
  for (const c of COLOR_KEYS) s[c] = new THREE.Color(spec[c])
  for (const n of NUM_KEYS) s[n] = spec[n]
  return { h, s }
})

function makeState(): State {
  const s = {} as State
  for (const c of COLOR_KEYS) s[c] = new THREE.Color()
  for (const n of NUM_KEYS) s[n] = 0
  return s
}

/** Blend the two keyframes around hour h into `out` (no allocations). */
function sample(h: number, out: State) {
  let i = 0
  while (i < COMPILED.length - 2 && h >= COMPILED[i + 1].h) i++
  const a = COMPILED[i], b = COMPILED[i + 1]
  const t = THREE.MathUtils.smoothstep(h, a.h, b.h)
  for (const c of COLOR_KEYS) out[c].copy(a.s[c]).lerp(b.s[c], t)
  for (const n of NUM_KEYS) out[n] = a.s[n] + (b.s[n] - a.s[n]) * t
}

// The original moonlight direction, kept exactly.
const MOON_POS = new THREE.Vector3(-12, 22, -8)

/**
 * The Challava's night: a low blood-red moon over the trees in front of the
 * porch, red moonlight, and thick red mist. Blended in by `night.red`.
 */
const BLOOD: Spec = {
  top: '#0c0303', horizon: '#1a0505', ground: '#060202', skyOpacity: 0, sunGlow: 0, sunColor: '#000000',
  bg: '#0d0303', fog: '#2c0707', fogNear: 5, fogFar: 46,
  amb: '#3a0b0b', ambI: 0.16,
  hemiSky: '#521010', hemiGround: '#080202', hemiI: 0.3,
  main: '#ff3524', mainI: 0.75, sunWeight: 0,
  rim: '#5a1010', rimI: 0.22,
  stars: 0.25, fireflies: 1, bloomI: 1.9, bloomT: 0.14, albedo: 0,
}
const BLOOD_S = (() => {
  const s = {} as State
  for (const c of COLOR_KEYS) s[c] = new THREE.Color(BLOOD[c])
  for (const n of NUM_KEYS) s[n] = BLOOD[n]
  return s
})()
/** Where you see the moon: normally high in the west, the blood moon low in the east. */
const MOON_DIR = MOON_POS.clone().normalize()
const BLOOD_DIR = new THREE.Vector3(0.86, 0.36, -0.36).normalize()
const MOON_DIST = 120
const MOON_PALE = new THREE.Color('#e9edf2').multiplyScalar(1.25)
const MOON_RED = new THREE.Color('#ff2a14').multiplyScalar(2.1)

/** The moon: a real lunar photo (NASA LRO) cut to a disc, with a soft halo. */
function useMoonMats() {
  return useMemo(() => {
    const disc = (size: number, inner: number, outer: number) => {
      const c = document.createElement('canvas')
      c.width = c.height = size
      const x = c.getContext('2d')!
      const g = x.createRadialGradient(size / 2, size / 2, inner * size, size / 2, size / 2, outer * size)
      g.addColorStop(0, '#fff'); g.addColorStop(1, '#000')
      x.fillStyle = g; x.fillRect(0, 0, size, size)
      return new THREE.CanvasTexture(c)
    }
    const map = new THREE.TextureLoader().load('/textures/sky/moon.jpg')
    map.colorSpace = THREE.SRGBColorSpace
    const moon = new THREE.MeshBasicMaterial({
      map, alphaMap: disc(256, 0.462, 0.47), transparent: true, depthWrite: false, fog: false, toneMapped: false,
      color: MOON_PALE.clone(),
    })
    const halo = new THREE.MeshBasicMaterial({
      alphaMap: disc(128, 0.0, 0.5), transparent: true, depthWrite: false, fog: false, toneMapped: false,
      blending: THREE.AdditiveBlending, color: new THREE.Color('#9fb4d0'), opacity: 0.25,
    })
    // Phase: shade the unlit part of the disc by lighting a sphere from a direction that
    // swings round with the moon's age (uPhase 0..1; the blood moon is always full).
    moon.userData.phase = { value: 0.5 }
    moon.onBeforeCompile = (sh) => {
      sh.uniforms.uPhase = moon.userData.phase
      sh.fragmentShader = sh.fragmentShader
        .replace('void main() {', 'uniform float uPhase;\nvoid main() {')
        .replace('#include <map_fragment>', `#include <map_fragment>
          {
            vec2 q = (vMapUv - 0.5) / 0.47;
            float z = sqrt(max(1.0 - dot(q, q), 0.0));
            float a = uPhase * 6.2831853;
            vec3 L = vec3(sin(a), 0.0, -cos(a));
            float lit = smoothstep(-0.04, 0.06, dot(vec3(q.x, q.y, z), L));
            diffuseColor.rgb *= mix(0.07, 1.0, lit);
          }`)
    }
    for (const m of [moon, halo]) m.userData.rfNoLift = true
    return { moon, halo }
  }, [])
}

/** Sun rises in the east (+X), arcs high to the south (+Z), sets in the west (−X). */
function sunPosition(h: number, out: THREE.Vector3) {
  const th = THREE.MathUtils.clamp((h - 6) / 12, 0.03, 0.97) * Math.PI
  return out.set(Math.cos(th), Math.sin(th) * 0.85 + 0.06, Math.sin(th) * 0.45).normalize().multiplyScalar(30)
}

// ── Daylight colour lift ─────────────────────────────────────────────────────
// The forest's colours were tuned for night, where glow and bloom carry them.
// In sunlight they'd read as near-black, so by day any material darker than
// real foliage/bark is lifted toward it. At night the lift is exactly 1.
const LIFT_TARGET = 0.07   // linear albedo of sunlit leaves/bark, close to the scanned forest floor
const LIFT_MAX    = 2000   // procedural bark is ~0.01% albedo, so the factor can be large

/** Sunlit bark: a muted grey-brown (sRGB #5a4c3e). */
const BARK_DAY = new THREE.Color('#5a4c3e')

type MapAvg = { r: number; g: number; b: number; L: number }
const mapAverage = new WeakMap<THREE.Texture, MapAvg | null>()

/** Average linear colour of a procedural (canvas) texture, measured once. */
function canvasMapAverage(tex: THREE.Texture): MapAvg | null {
  if (mapAverage.has(tex)) return mapAverage.get(tex)!
  let avg: MapAvg | null = null
  try {
    const N = 16
    const c = document.createElement('canvas')
    c.width = c.height = N
    const ctx = c.getContext('2d')!
    ctx.drawImage(tex.image as CanvasImageSource, 0, 0, N, N)
    const px = ctx.getImageData(0, 0, N, N).data
    const lin = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }
    let r = 0, g = 0, b = 0
    for (let i = 0; i < px.length; i += 4) { r += lin(px[i]); g += lin(px[i + 1]); b += lin(px[i + 2]) }
    const n = N * N
    r /= n; g /= n; b /= n
    avg = { r, g, b, L: 0.2126 * r + 0.7152 * g + 0.0722 * b }
  } catch { /* unreadable image: leave the material alone */ }
  mapAverage.set(tex, avg)
  return avg
}

function applyDayLift(mat: THREE.Material, amount: number) {
  if (!(mat instanceof THREE.MeshStandardMaterial)) return
  const ud = mat.userData
  if (ud.rfBase === undefined) {
    ud.rfBase = mat.color.clone()
    ud.rfDay = null
    // Photo-scanned textures (the forest floor) already have real-world colour,
    // and some things are meant to be dark (rfNoLift) — leave those alone.
    const canvasMap = mat.map instanceof THREE.CanvasTexture ? mat.map : null
    if (!ud.rfNoLift && (!mat.map || canvasMap)) {
      const avg = canvasMap ? canvasMapAverage(canvasMap) : null
      if (canvasMap && !avg) {
        // couldn't measure the texture — skip
      } else if (canvasMap?.userData?.rfBark && avg) {
        // Bark: choose a tint so (tint × texture) averages to sunlit grey-brown.
        // The bark texture itself is strongly red, so a plain brightness lift turns it rust-coloured.
        ud.rfDay = new THREE.Color(
          BARK_DAY.r / Math.max(avg.r, 1e-5),
          BARK_DAY.g / Math.max(avg.g, 1e-5),
          BARK_DAY.b / Math.max(avg.b, 1e-5),
        )
      } else {
        const c = mat.color
        const L = (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) * (avg ? avg.L : 1)
        if (L < LIFT_TARGET) {
          const f = Math.min(LIFT_MAX, LIFT_TARGET / Math.max(L, 1e-5))
          ud.rfDay = c.clone().multiplyScalar(f)
        }
      }
    }
  }
  if (!ud.rfDay) return
  if (ud.rfAmount === amount) return
  mat.color.copy(ud.rfBase).lerp(ud.rfDay, amount)
  ud.rfAmount = amount
}
// ── Sky dome ─────────────────────────────────────────────────────────────────
function makeSkyMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTop:      { value: new THREE.Color() },
      uHorizon:  { value: new THREE.Color() },
      uGround:   { value: new THREE.Color() },
      uSunColor: { value: new THREE.Color() },
      uSunDir:   { value: new THREE.Vector3(0, 1, 0) },
      uSunGlow:  { value: 0 },
      uOpacity:  { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop;
      uniform vec3 uHorizon;
      uniform vec3 uGround;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform float uSunGlow;
      uniform float uOpacity;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = h > 0.0
          ? mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.55))
          : mix(uHorizon, uGround, clamp(-h * 4.0, 0.0, 1.0));
        float s = max(dot(d, normalize(uSunDir)), 0.0);
        // Sun disc + soft halo + a warm band along the horizon on the sun's side
        float disc = smoothstep(0.9988, 0.9995, s) * 5.0;
        float halo = pow(s, 14.0) * 0.45 + pow(s, 3.0) * 0.12 * (1.0 - clamp(h * 3.0, 0.0, 1.0));
        col += uSunColor * (disc + halo) * uSunGlow;
        gl_FragColor = vec4(col, uOpacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    transparent: true,
    fog: false,
  })
}

/**
 * Sky, sun/moon, ambient light, fog, stars and bloom — all following the
 * computer's clock. Replaces the fixed night lighting that used to live in
 * ForestScene; at night it sets exactly those original values.
 */
export default function DayCycle({ bloom }: { bloom: React.RefObject<BloomEffect | null> }) {
  const scene  = useThree((s) => s.scene)
  const camera = useThree((s) => s.camera)
  const gl     = useThree((s) => s.gl)
  const shadowTick = useRef(0)

  const sky   = useRef<THREE.Mesh>(null)
  const amb   = useRef<THREE.AmbientLight>(null)
  const hemi  = useRef<THREE.HemisphereLight>(null)
  const main  = useRef<THREE.DirectionalLight>(null)
  const rim   = useRef<THREE.DirectionalLight>(null)
  const stars = useRef<THREE.Points>(null)
  const phase = useRef<string>('')
  const lastLift = useRef(0)

  const skyMat   = useMemo(() => makeSkyMaterial(), [])
  const starFade = useMemo(() => ({ value: 1 }), [])
  const tmp      = useMemo(() => ({
    s: makeState(), sun: new THREE.Vector3(), moon: new THREE.Vector3(), moonLight: new THREE.Vector3(),
    redHalo: new THREE.Color('#ff3018'),
    grey: new THREE.Color(), flash: new THREE.Color('#dfe8ff'),
  }), [])
  const moon     = useRef<THREE.Mesh>(null)
  const halo     = useRef<THREE.Mesh>(null)
  const moonMats = useMoonMats()
  // Sharper or softer sun shadows when the graphics level changes
  const level = useGfx((s) => s.level)
  useEffect(() => {
    const l = main.current
    if (!l) return
    const n = PRESETS[level].shadow
    if (l.shadow.mapSize.x !== n) { l.shadow.mapSize.set(n, n); l.shadow.map?.dispose(); l.shadow.map = null }
  }, [level])

  // Let the stars fade out by day (drei's star shader has no opacity control).
  useEffect(() => {
    const m = stars.current?.material as THREE.ShaderMaterial | undefined
    if (!m) return
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uDayFade = starFade
      shader.fragmentShader = shader.fragmentShader
        .replace('uniform float fade;', 'uniform float fade;\nuniform float uDayFade;')
        .replace('gl_FragColor = vec4(vColor, opacity);', 'gl_FragColor = vec4(vColor, opacity * uDayFade);')
    }
    m.customProgramCacheKey = () => 'rf-stars-dayfade'
    m.needsUpdate = true
  }, [starFade])

  useFrame((_, rawDt) => {
    // The forest's own clock runs only while you're up and about
    gameClock.running = useNight.getState().awake
    tickClock(Math.min(rawDt, 0.1))
    const h = currentHour()
    const s = tmp.s
    sample(h, s)
    // The song's weather: clouds dim and grey the light and pull the fog in;
    // clear air lifts it; lightning lights up the whole forest for an instant
    const cl = weather.cloud
    if (cl > 0.001) {
      for (const k of ['top', 'horizon', 'fog', 'bg'] as const) {
        const c = s[k], g = (c.r + c.g + c.b) / 3 * 0.82
        c.lerp(tmp.grey.setRGB(g, g, g * 1.04), cl * (k === 'fog' ? 0.55 : 0.75))
      }
      s.fogNear *= 1 - 0.45 * cl
      s.fogFar *= 1 - 0.35 * cl
      s.mainI *= 1 - 0.55 * cl
      s.sunGlow *= 1 - 0.9 * cl
      s.stars *= 1 - cl
      s.hemiI *= 1 - 0.2 * cl
    }
    const clr = weather.clear
    if (clr > 0.001) {
      s.fogNear *= 1 + 0.25 * clr
      s.fogFar *= 1 + 0.3 * clr
      s.mainI *= 1 + 0.12 * clr
    }
    const fl = weather.flash
    if (fl > 0.01) {
      s.amb.lerp(tmp.flash, Math.min(1, fl))
      s.ambI += fl * 1.5
      s.hemiI += fl * 0.7
    }
    // The Challava's red night over whatever the clock says
    const red = night.red
    if (red > 0.001) {
      for (const c of COLOR_KEYS) s[c].lerp(BLOOD_S[c], red)
      for (const n of NUM_KEYS) s[n] += (BLOOD_S[n] - s[n]) * red
    }

    if (scene.background instanceof THREE.Color) scene.background.copy(s.bg)
    if (scene.fog instanceof THREE.Fog) {
      scene.fog.color.copy(s.fog)
      // Your fog setting: more fog brings both the depth fog and the ground mist closer (0 pushes them out of sight)
      const k = Math.max(0.02, useSettings.getState().fog)
      scene.fog.near = Math.min(s.fogNear / k, 1500)
      scene.fog.far = Math.min(s.fogFar / k, 6000)
      // Nothing past the fog's far distance can be seen: don't draw it (off if that's beyond the far plane)
      distanceCull.dist = scene.fog.far + 8 < 380 && sceneIsReady() ? scene.fog.far + 8 : 0
    }

    sunPosition(h, tmp.sun)
    // Moon in the sky (night, or the blood moon)
    tmp.moon.copy(MOON_DIR).lerp(BLOOD_DIR, red).normalize()
    const moonShow = Math.max(s.stars * (1 - s.skyOpacity * 0.7), red)
    if (moon.current && halo.current) {
      moon.current.visible = halo.current.visible = moonShow > 0.02
      const size = THREE.MathUtils.lerp(5.4, 7.6, red)
      moon.current.position.copy(camera.position).addScaledVector(tmp.moon, MOON_DIST)
      moon.current.lookAt(camera.position)
      moon.current.scale.setScalar(size)
      halo.current.position.copy(camera.position).addScaledVector(tmp.moon, MOON_DIST + 1)
      halo.current.lookAt(camera.position)
      halo.current.scale.setScalar(size * (3.2 + red * 1.5))
      moonMats.moon.color.copy(MOON_PALE).lerp(MOON_RED, red)
      moonMats.moon.opacity = moonShow
      moonMats.halo.color.set('#9fb4d0').lerp(tmp.redHalo, red)
      // Today's real phase (the blood moon is always full)
      updateMoon()
      moonMats.moon.userData.phase.value = THREE.MathUtils.lerp(moonNow.phase, 0.5, red)
      const lit = THREE.MathUtils.lerp(illumination(moonNow.phase), 1, red)
      moonMats.halo.opacity = moonShow * (0.22 + red * 0.3) * (0.35 + 0.65 * lit)
    }

    if (main.current) {
      main.current.position.copy(MOON_POS).lerp(tmp.sun, s.sunWeight)
      // Red moonlight comes from where the blood moon hangs
      if (red > 0.001) main.current.position.lerp(tmp.moonLight.copy(BLOOD_DIR).multiplyScalar(30), red)
      // The shadows follow you (re-centred in 8 m steps, so their edges never crawl),
      // so the pond and the deep forest have them too, and none are drawn where you aren't
      const sx = Math.round(playerPos.x / 8) * 8, sz = Math.round(playerPos.z / 8) * 8
      main.current.position.x += sx; main.current.position.z += sz
      let moved = false
      if (main.current.target.position.x !== sx || main.current.target.position.z !== sz) {
        main.current.target.position.set(sx, 0, sz)
        main.current.target.updateMatrixWorld()
        moved = true
      }
      // The shadow map is redrawn every other frame (15 times a second): a shadow lagging a
      // thirtieth of a second behind something walking is invisible, and it halves the cost.
      // (Straight away when the sun's box moves, so nothing flickers.)
      gl.shadowMap.autoUpdate = false
      shadowTick.current++
      if (moved || shadowTick.current % 2 === 0) gl.shadowMap.needsUpdate = true
      main.current.color.copy(s.main)
      main.current.intensity = s.mainI
      // Leaves glow when you look toward the light (sun by day, moon at night)
      leafLight.dir.value.copy(main.current.position).sub(main.current.target.position).normalize()
      leafLight.k.value = Math.min(1, s.mainI) * (0.4 + 0.6 * s.sunWeight) * (1 - red * 0.8)
    }
    if (amb.current)  { amb.current.color.copy(s.amb); amb.current.intensity = s.ambI }
    if (rim.current)  { rim.current.color.copy(s.rim); rim.current.intensity = s.rimI }
    if (hemi.current) {
      hemi.current.color.copy(s.hemiSky)
      hemi.current.groundColor.copy(s.hemiGround)
      hemi.current.intensity = s.hemiI
    }

    if (sky.current) {
      sky.current.visible = s.skyOpacity > 0.002
      sky.current.position.copy(camera.position)
      const u = skyMat.uniforms
      u.uTop.value.copy(s.top)
      u.uHorizon.value.copy(s.horizon)
      u.uGround.value.copy(s.ground)
      u.uSunColor.value.copy(s.sunColor)
      u.uSunDir.value.copy(tmp.sun)
      u.uSunGlow.value = s.sunGlow
      u.uOpacity.value = s.skyOpacity
    }

    starFade.value = s.stars
    if (stars.current) stars.current.visible = s.stars > 0.01

    const b = bloom.current
    if (b) {
      b.intensity = s.bloomI
      b.luminanceMaterial.threshold = s.bloomT
    }

    daylight.fireflies = s.fireflies

    // Twice a second is plenty — the light changes over minutes, and the scan
    // also picks up anything new, like freshly planted song trees.
    const now = performance.now()
    if (now - lastLift.current > 500) {
      lastLift.current = now
      const a = s.albedo
      scene.traverse((o) => {
        const m = (o as THREE.Mesh).material
        if (!m) return
        if (Array.isArray(m)) m.forEach((x) => applyDayLift(x, a))
        else applyDayLift(m, a)
      })
    }

    const p = dayPhase(h)
    if (p !== phase.current) {
      phase.current = p
      useForestStore.getState().setTimeOfDay(p)
    }
  })

  return (
    <>
      <color attach="background" args={['#060f08']} />
      <fog attach="fog" args={['#060f08', 20, 90]} />

      {/* The moon, in front of the stars */}
      <mesh ref={halo} material={moonMats.halo} renderOrder={-1} frustumCulled={false} visible={false}>
        <planeGeometry args={[1, 1]} />
      </mesh>
      <mesh ref={moon} material={moonMats.moon} renderOrder={-1} frustumCulled={false} visible={false}>
        <planeGeometry args={[1, 1]} />
      </mesh>

      {/* Drawn first among transparent things, so stars and mist sit in front of it */}
      <mesh ref={sky} material={skyMat} renderOrder={-1} frustumCulled={false} visible={false}>
        <sphereGeometry args={[300, 48, 24]} />
      </mesh>

      <ambientLight ref={amb} intensity={0.12} color="#2d5a3f" />
      <directionalLight
        ref={main}
        position={[-12, 22, -8]}
        intensity={0.5}
        color="#c8dff0"
        castShadow
        shadow-mapSize={[SHADOW0, SHADOW0]}
        shadow-camera-near={0.5}
        shadow-camera-far={80}
        shadow-camera-left={-30}
        shadow-camera-right={30}
        shadow-camera-top={30}
        shadow-camera-bottom={-30}
      />
      <directionalLight ref={rim} position={[14, 10, 12]} intensity={0.18} color="#3a6b40" />
      <hemisphereLight ref={hemi} args={['#1a3a20', '#0a0d08', 0.25]} />

      <Stars ref={stars} radius={140} depth={80} count={4000} factor={4} saturation={0.2} fade speed={0.3} />
    </>
  )
}
