import { useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { useForestStore } from '../../store/useForestStore'
import { weather, weatherFor, type WeatherKind } from '../../world/rhythm'
import { daylight } from '../../world/timeOfDay'
import { night } from '../../world/night'
import { thunderClap } from './Ambience'
import { seasonLook, updateSeason } from '../../world/seasons'
import { useSettings } from '../../world/settings'

/**
 * Weather that follows the playing song:
 *   calm songs     → clouds and soft rain
 *   intense songs  → a storm: heavy rain, wind, lightning and distant thunder
 *   upbeat, happy  → clear, bright air with the mist lifted
 *   in between     → a light breeze
 * Nothing plays → the weather slowly clears. (The Challava's night overrides it.)
 */

const TARGETS: Record<WeatherKind, { cloud: number; rain: number; wind: number; clear: number }> = {
  none:   { cloud: 0,    rain: 0,    wind: 0,    clear: 0 },
  rain:   { cloud: 0.65, rain: 0.55, wind: 0.15, clear: 0 },
  storm:  { cloud: 0.95, rain: 1,    wind: 1,    clear: 0 },
  clear:  { cloud: 0,    rain: 0,    wind: 0,    clear: 1 },
  breeze: { cloud: 0.15, rain: 0,    wind: 0.35, clear: 0.3 },
}

const DROPS = 2400
const BOX = 28           // metres around you that the rain falls in
const HEIGHT = 14

function makeRain() {
  const pos = new Float32Array(DROPS * 2 * 3)      // positions come from the shader
  const seed = new Float32Array(DROPS * 2 * 3)
  const end = new Float32Array(DROPS * 2)
  for (let i = 0; i < DROPS; i++) {
    const s = [Math.random(), Math.random(), Math.random()]
    for (let k = 0; k < 2; k++) { seed.set(s, (i * 2 + k) * 3); end[i * 2 + k] = k }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3))
  g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1))
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5)
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: {
      uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uRain: { value: 0 },
      uWind: { value: 0 }, uColor: { value: new THREE.Color('#aebccc') },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      attribute float aEnd;
      uniform float uTime; uniform vec3 uCam; uniform float uWind; uniform float uRain;
      varying vec3 vW; varying float vA;
      void main() {
        // Drops are fixed in the world (they don't slide when you walk) and wrap around you
        float x = uCam.x + (fract(aSeed.x - uCam.x / ${BOX.toFixed(1)}) - 0.5) * ${BOX.toFixed(1)};
        float z = uCam.z + (fract(aSeed.z - uCam.z / ${BOX.toFixed(1)}) - 0.5) * ${BOX.toFixed(1)};
        float speed = 9.0 + aSeed.y * 3.0;
        float y = uCam.y - 4.0 + mod(aSeed.y * ${HEIGHT.toFixed(1)} - uTime * speed, ${HEIGHT.toFixed(1)});
        float len = 0.32 + uRain * 0.25;
        // The streak trails above the drop, slanted by the wind
        y += aEnd * len;
        x -= aEnd * len * uWind * 0.6;
        vW = vec3(x, y, z);
        // Only some drops fall in light rain
        vA = step(aSeed.x * 0.7 + aSeed.z * 0.3, uRain) * (1.0 - smoothstep(9.0, 14.0, length(vW.xz - uCam.xz)));
        gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uRain;
      varying vec3 vW; varying float vA;
      void main() {
        // No rain under the cabin's roof (porch included) or below the ground
        if (vW.x > -8.25 && vW.x < -2.45 && vW.z > -0.75 && vW.z < 6.15 && vW.y < 5.2) discard;
        if (vW.y < 0.0) discard;
        gl_FragColor = vec4(uColor, vA * (0.22 + uRain * 0.18));
      }`,
  })
  m.userData.rfNoLift = true
  return { g, m }
}

const FLAKES = 3000

/** Snowflakes: soft round points drifting down and sideways, wrapped around you. */
function makeSnow() {
  const seed = new Float32Array(FLAKES * 4)
  for (let i = 0; i < FLAKES * 4; i++) seed[i] = Math.random()
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FLAKES * 3), 3))
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4))
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5)
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uAmount: { value: 0 }, uWind: { value: 0 }, uBright: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime; uniform vec3 uCam; uniform float uAmount; uniform float uWind;
      varying vec3 vW; varying float vA;
      void main() {
        float t = uTime * (0.5 + aSeed.w * 0.5);
        float x = uCam.x + (fract(aSeed.x - uCam.x / 30.0 + sin(t * 0.7 + aSeed.y * 6.28) * 0.01 + uWind * uTime * 0.004) - 0.5) * 30.0;
        float z = uCam.z + (fract(aSeed.z - uCam.z / 30.0 + cos(t * 0.6 + aSeed.x * 6.28) * 0.01) - 0.5) * 30.0;
        float y = uCam.y - 3.0 + mod(aSeed.y * 12.0 - uTime * (0.8 + aSeed.w * 0.6), 12.0);
        vW = vec3(x, y, z);
        vA = step(aSeed.w, uAmount) * (1.0 - smoothstep(9.0, 15.0, length(vW.xz - uCam.xz)));
        vec4 mv = viewMatrix * vec4(vW, 1.0);
        gl_Position = projectionMatrix * mv;
        // ~1–2.5 cm flakes: a few pixels at a few metres, never big blobs up close
        gl_PointSize = clamp((0.6 + aSeed.x * 1.0) * 22.0 / max(0.5, -mv.z), 1.0, 6.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uBright;
      varying vec3 vW; varying float vA;
      void main() {
        if (vW.x > -8.25 && vW.x < -2.45 && vW.z > -0.75 && vW.z < 6.15 && vW.y < 5.2) discard;
        if (vW.y < 0.0) discard;
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        gl_FragColor = vec4(vec3(0.95, 0.97, 1.0) * uBright, vA * (1.0 - d * 2.0) * 0.8);
      }`,
  })
  m.userData.rfNoLift = true
  return { g, m }
}

export default function Weather() {
  const camera = useThree((s) => s.camera)
  const rain = useMemo(makeRain, [])
  const snow = useMemo(makeSnow, [])
  const lines = useRef<THREE.LineSegments>(null)
  const flakes = useRef<THREE.Points>(null)
  const st = useRef({ nextBolt: 6, kind: 'none' as WeatherKind, seasonT: 0, baseSnow: seasonLook.snow.value, snowBoost: 0 })

  useFrame((state, rawDt) => {
    // (Development only: automated checks can speed the weather up)
    const dt = import.meta.env.DEV && (window as unknown as { __rfDt?: number }).__rfDt ? (window as unknown as { __rfDt: number }).__rfDt : Math.min(rawDt, 0.05)
    // The season follows the calendar (checked every half minute)
    const s0 = st.current
    s0.seasonT -= dt
    if (s0.seasonT <= 0) { s0.seasonT = 30; seasonLook.snow.value = s0.baseSnow; updateSeason() }
    const { isPlaying, currentTrack } = useForestStore.getState()
    // Weather you chose in Settings, or the music's (the Challava's red night takes over the sky either way)
    const mode = useSettings.getState().weather
    const red = night.active || night.red > 0.05
    const kind: WeatherKind = red ? 'none'
      : mode === 'sunny' ? 'clear' : mode === 'rain' ? 'rain' : mode === 'storm' ? 'storm' : mode === 'snow' ? 'rain'
      : !isPlaying || !currentTrack ? 'none'
      : weatherFor(currentTrack.energy ?? 0.5, currentTrack.valence ?? 0.5, `${currentTrack.name} ${currentTrack.artist}`)
    const chosen = mode !== 'auto' && !red
    const snowing = mode === 'snow' && !red
    st.current.kind = kind
    const T = TARGETS[kind]
    // Rolls in over ~20 s, clears over ~30 s
    // (A change you chose in Settings rolls in faster: about 5 s)
    const ease = (cur: number, to: number) => cur + (to - cur) * (1 - Math.exp(-(to > cur ? 0.05 : 0.035) * dt * (chosen ? 8 : 1.5)))
    weather.cloud = ease(weather.cloud, T.cloud)
    weather.rain = ease(weather.rain, T.rain)
    weather.wind = ease(weather.wind, T.wind)
    weather.clear = ease(weather.clear, T.clear)

    // Lightning in a storm, then thunder (later the further away it was)
    const s = st.current
    weather.flash *= Math.exp(-7 * dt)
    if (kind === 'storm' && weather.cloud > 0.7) {
      s.nextBolt -= dt
      if (s.nextBolt <= 0) {
        s.nextBolt = 9 + Math.random() * 16
        const near = Math.random()
        weather.flash = 0.6 + near * 0.6
        // A second flicker, like real lightning
        window.setTimeout(() => { weather.flash = Math.max(weather.flash, 0.5 + near * 0.4) }, 90 + Math.random() * 120)
        thunderClap(0.4 + (1 - near) * 2.8, 0.5 + near * 0.6)
      }
    } else s.nextBolt = Math.min(s.nextBolt, 6)

    // Winter: it snows (lightly always, harder in the song's "rain"), and rain turns to snow.
    // Snow chosen in Settings: it snows whatever the season, and settles on the ground over a minute.
    if (s0.seasonT === 30) s0.baseSnow = seasonLook.snow.value
    s0.snowBoost = Math.max(0, Math.min(1, s0.snowBoost + dt * (snowing ? 1 / 45 : -1 / 70)))
    seasonLook.snow.value = Math.max(s0.baseSnow, s0.snowBoost)
    const winter = snowing ? 1 : seasonLook.snow.value
    const P = flakes.current
    if (P) {
      const amount = snowing ? 0.35 + weather.rain * 0.65 : winter * (0.25 + weather.rain * 0.75)
      P.visible = amount > 0.01
      if (P.visible) {
        const u = snow.m.uniforms
        u.uTime.value = state.clock.elapsedTime
        u.uCam.value.copy(camera.position)
        u.uAmount.value = amount
        u.uWind.value = weather.wind
        u.uBright.value = 0.45 + (1 - daylight.fireflies) * 0.55 + weather.flash
      }
    }

    // Rain
    const L = lines.current
    if (L) {
      L.visible = weather.rain * (1 - winter) > 0.01
      if (L.visible) {
        const u = rain.m.uniforms
        u.uTime.value = state.clock.elapsedTime
        u.uCam.value.copy(camera.position)
        u.uRain.value = weather.rain * (1 - winter)
        u.uWind.value = weather.wind
        // Pale by day, dim by night, white in a lightning flash
        u.uColor.value.setRGB(0.68, 0.74, 0.8).multiplyScalar(0.45 + (1 - daylight.fireflies) * 0.55 + weather.flash * 1.2)
      }
    }
  })

  return (
    <>
      <lineSegments ref={lines} geometry={rain.g} material={rain.m} frustumCulled={false} renderOrder={2} visible={false} />
      <points ref={flakes} geometry={snow.g} material={snow.m} frustumCulled={false} renderOrder={2} visible={false} />
    </>
  )
}
