import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { markSceneReady, onSceneReady, preloadDone, warmGate } from '../../world/preload'
import { useGfx, PRESETS } from '../../world/quality'

/**
 * Draw distance. The fog hides everything beyond its far distance, but every
 * tree, rock and fern out there was still being drawn (hundreds of draw
 * calls a frame, and the same again for shadows' sake). This moves the view
 * frustum's far plane in to just past where the fog has covered everything,
 * so objects wholly beyond it are skipped. DayCycle sets `dist` from the fog
 * every frame; 0 = off (while loading, and when the fog is turned right down).
 * Only the player's perspective camera is touched (the sun's shadow camera is
 * orthographic).
 */
export const distanceCull = { dist: 0 }
if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__rfCull = distanceCull
{
  const orig = THREE.Frustum.prototype.setFromProjectionMatrix
  THREE.Frustum.prototype.setFromProjectionMatrix = function (this: THREE.Frustum, m: THREE.Matrix4, coordinateSystem: THREE.CoordinateSystem, reversedDepth?: boolean) {
    orig.call(this, m, coordinateSystem, reversedDepth)
    const d = distanceCull.dist
    if (d > 0 && !reversedDepth && coordinateSystem === THREE.WebGLCoordinateSystem && m.elements[11] === -1) {
      // planes[5] looks along the view (near), planes[4] is the far plane: bring it in to d metres
      const near = this.planes[5], far = this.planes[4]
      far.normal.copy(near.normal).negate()
      far.constant = d - 0.05 - near.constant
    }
    return this
  } as typeof orig
}

/** Target frame rate. Steady 30 is smoother to the eye than a rate that jumps between 40 and 60. */
export const TARGET_FPS = 30

/**
 * Renders at a steady 30 frames a second. The Canvas runs with
 * frameloop="never" and this drives it, so the GPU has time to spare every
 * frame instead of racing, and the pace stays even.
 */
export function FrameLimiter({ fps = TARGET_FPS }: { fps?: number }) {
  const advance = useThree((s) => s.advance)
  useEffect(() => {
    // Draw on every Nth screen refresh, with N fixed for the screen's rate
    // (60 Hz → every 2nd, 120 Hz → every 4th, 144 Hz → every 5th). A fixed
    // step keeps the gap between frames identical, so motion never judders.
    let raf = 0
    let prev = 0
    let count = 0
    let step = 2
    let frame = 0
    const gaps: number[] = []
    // While "the forest is waking", nothing is drawn: each frame drawn while
    // models were still arriving built their shaders on the spot and froze
    // the loading screen. Warm-up compiles them all in the background instead,
    // and drawing starts once it's done (or after a minute, whatever happens).
    // (Until then the scene is hidden by WarmUp, so these frames draw nothing
    //  and cost almost nothing; they let everything finish setting itself up.)
    // Before warm-up, a slow, steady 4 frames a second is plenty
    let ready = false
    const offReady = onSceneReady(() => { ready = true })
    const fallback = window.setTimeout(() => { ready = true }, 60000)
    let slowAt = 0
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      if (!ready) {
        if (now - slowAt < 250) return
        slowAt = now
        advance(now / 1000)
        return
      }
      if (prev) {
        const d = now - prev
        if (d > 3 && d < 40) { gaps.push(d); if (gaps.length > 120) gaps.shift() }
      }
      prev = now
      // Re-measure the refresh rate now and then (in case the window moves to another screen)
      if (gaps.length >= 30 && frame++ % 90 === 0) {
        const sorted = [...gaps].sort((a, b) => a - b)
        const refresh = sorted[sorted.length >> 1]
        step = Math.max(1, Math.round(1000 / fps / refresh))
      }
      if (++count < step) return
      count = 0
      // How long since the last frame we drew, against how long it should be
      if (lastDraw) scaler.sample(now - lastDraw, step * (gaps.length ? median(gaps) : 1000 / 60), now)
      lastDraw = now
      advance(now / 1000)
    }
    let lastDraw = 0
    raf = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(raf); offReady(); window.clearTimeout(fallback) }
  }, [advance, fps])
  // Resolution follows what the graphics card can keep up with
  const setDpr = useThree((s) => s.setDpr)
  useEffect(() => { scaler.apply = (scale) => setDpr(scaler.base * scale) }, [setDpr])
  // A new graphics level: a new resolution ceiling
  const level = useGfx((s) => s.level)
  useEffect(() => {
    scaler.base = Math.min(PRESETS[level].dprMax, Math.max(1, window.devicePixelRatio || 1))
    scaler.apply(scaler.scale)
  }, [level])
  return null
}
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1] }

/**
 * Keeps the frame rate steady by drawing at a slightly lower resolution when
 * the graphics card falls behind (frames arriving late), and going back up
 * once it has room again. One-off pauses (something loading) are ignored:
 * only a run of late frames counts. Changes are rare and never back and forth.
 */
export const scaler = {
  /** Screen pixels per CSS pixel at full quality. */
  base: Math.min(PRESETS[useGfx.getState().level].dprMax, Math.max(1, window.devicePixelRatio || 1)),
  /** Current fraction of full resolution. */
  scale: 1,
  // (82% and below look a little soft; 72% is only for holding a steady 30 when the card can't keep up)
  STEPS: [1, 0.9, 0.82, 0.72],
  level: 0,
  apply: (_scale: number) => {},
  late: 0, total: 0, windowAt: 0, calmFor: 0, changedAt: 0, blockRaiseUntil: 0, raisedAt: -1e9,
  sample(gap: number, target: number, now: number) {
    if (gap > target * 4) return                 // a one-off pause (loading something): not the GPU
    this.total++
    if (gap > target * 1.3) this.late++
    if (!this.windowAt) this.windowAt = now
    if (now - this.windowAt < 2000) return
    const lateShare = this.late / Math.max(1, this.total)
    this.late = 0; this.total = 0; this.windowAt = now
    if (now - this.changedAt < 3000) return      // let the last change settle first
    if (lateShare > 0.12 && this.level < this.STEPS.length - 1) {
      // Falling behind: a step down. If it only just went up, that was too much: stay down a while
      if (now - this.raisedAt < 15000) this.blockRaiseUntil = now + 90000
      this.set(this.level + 1, now)
      this.calmFor = 0
    } else if (lateShare < 0.02) {
      this.calmFor += 2000
      if (this.calmFor >= 12000 && this.level > 0 && now > this.blockRaiseUntil) {
        this.set(this.level - 1, now)
        this.raisedAt = now
        this.calmFor = 0
      }
    } else this.calmFor = 0
  },
  set(level: number, now: number) {
    this.level = level
    this.scale = this.STEPS[level]
    this.changedAt = now
    this.apply(this.scale)
  },
}

/**
 * Once everything has loaded: compile every shader and upload every texture
 * to the GPU before the forest appears, including things that are hidden at
 * first (the hand, the door, food). Otherwise each one stalls a frame the
 * first time it's seen.
 */
let warmedOnce = false
export function WarmUp() {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const camera = useThree((s) => s.camera)

  useEffect(() => {
    // Only the first time (a model loading later can briefly remount this)
    if (warmedOnce) return
    let cancelled = false
    // Nothing is drawn until warm-up is done: a frame that draws a model whose
    // shader isn't built yet freezes until it's built.
    scene.visible = false
    // Wait until every file has arrived and the scene has stopped growing (the
    // animals, the decor and the places load a little after the rest), so
    // nothing is left to build on the spot once the forest appears.
    // (Lights count too: a shader is built for exactly the number of lights there are)
    const meshCount = () => { let n = 0; scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) n++; if ((o as THREE.Light).isLight) n += 1000 }); return n }
    const t0 = performance.now()
    let last = -1, still = 0
    const poll = window.setInterval(() => {
      const n = meshCount()
      if (import.meta.env.DEV && Math.round((performance.now() - t0) / 400) % 10 === 0) console.info(`warmup: waiting ${((performance.now() - t0) / 1000).toFixed(0)}s objects=${n} preload=${preloadDone()} cabin=${warmGate.cabin} still=${still}`)
      if (n === last && preloadDone() && warmGate.cabin) still += 400; else { still = 0; last = n }
      if (still < 3000 && performance.now() - t0 < 60000) return
      window.clearInterval(poll)
      if (import.meta.env.DEV) console.info(`warmup: starting after ${((performance.now() - t0) / 1000).toFixed(0)}s`)
      void warm()
    }, 400)
    const warm = async () => {
      {
        const textures = new Set<THREE.Texture>()
        scene.traverse((o) => {
          const mats = (o as THREE.Mesh).material
          for (const m of Array.isArray(mats) ? mats : mats ? [mats] : []) {
            for (const v of Object.values(m as unknown as Record<string, unknown>)) {
              if (v instanceof THREE.Texture) textures.add(v)
            }
          }
        })
        for (const t of textures) gl.initTexture(t)
        splitSharedMaterials(scene)
        trimShadows(scene)
        try {
          // 1. Every shader, in the background (the GPU driver compiles them in parallel)
          const pending = asInGame(gl, scene, () => gl.compileAsync(scene, camera))
          await pending
          if (cancelled) return
          // 2. One hidden draw with everything shown: compiles the shadow-map
          //    shaders too (compiling alone never makes those)
          //    (nothing skipped for being off-screen, so far-away things get theirs too)
          asInGame(gl, scene, () => {
            const culled: THREE.Object3D[] = []
            scene.traverse((o) => { if (o.frustumCulled) { culled.push(o); o.frustumCulled = false } })
            try {
              gl.shadowMap.needsUpdate = true
              gl.render(scene, camera)
            } finally {
              for (const o of culled) o.frustumCulled = true
            }
          })
        } catch {
          // compiling up front is an optimisation only
        }
        scene.visible = true
        warmedOnce = true
        if (import.meta.env.DEV) console.info(`warmup: done after ${((performance.now() - t0) / 1000).toFixed(0)}s (cancelled=${cancelled})`)
        if (!cancelled) markSceneReady()
      }
    }
    return () => { cancelled = true; window.clearInterval(poll); scene.visible = true }
  }, [gl, scene, camera])

  return null
}

/**
 * Small things (mushrooms, ferns, pebbles, twigs) cast shadows too small to
 * see, but each one is another draw call in the shadow pass. They don't cast.
 */
function trimShadows(scene: THREE.Object3D) {
  scene.updateMatrixWorld(true)
  const s = new THREE.Vector3(), sph = new THREE.Sphere()
  let n = 0
  scene.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh || !m.castShadow || (m as THREE.InstancedMesh).isInstancedMesh || (m as THREE.SkinnedMesh).isSkinnedMesh) return
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere()
    sph.copy(m.geometry.boundingSphere!).applyMatrix4(m.matrixWorld)
    if (sph.radius < 0.3) { m.castShadow = false; n++ }
  })
  void s
  if (import.meta.env.DEV) console.info('shadow casters trimmed:', n)
}

/**
 * A material drawn by both instanced objects (the outer forest, the deep
 * forest, the fern beds) and ordinary ones (the trees in the clearing) needs
 * a different shader for each, and three.js swaps between them every time it
 * moves from one to the other, redoing all its shader bookkeeping each time.
 * With hundreds of such swaps a frame that was the biggest CPU cost in the
 * game. So the instanced (and skinned) users get their own copy: the same
 * textures, the same colour and shader tweaks, just never swapped.
 */
function splitSharedMaterials(scene: THREE.Object3D) {
  type Kind = 'plain' | 'inst' | 'skin' | 'batch'
  const kindOf = (o: THREE.Object3D): Kind =>
    (o as THREE.InstancedMesh).isInstancedMesh ? 'inst' : (o as THREE.SkinnedMesh).isSkinnedMesh ? 'skin'
      : (o as unknown as { isBatchedMesh?: boolean }).isBatchedMesh ? 'batch' : 'plain'
  const users = new Map<THREE.Material, Map<Kind, THREE.Mesh[]>>()
  scene.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh || !m.material) return
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      let byKind = users.get(mat)
      if (!byKind) users.set(mat, (byKind = new Map()))
      const k = kindOf(m)
      byKind.set(k, [...(byKind.get(k) ?? []), m])
    }
  })
  for (const [mat, byKind] of users) {
    if (byKind.size < 2) continue
    // The original stays with the ordinary meshes (or whichever kind there's most of)
    const keep = byKind.has('plain') ? 'plain' : [...byKind.entries()].sort((a, b) => b[1].length - a[1].length)[0][0]
    for (const [k, meshes] of byKind) {
      if (k === keep) continue
      const copy = twin(mat)
      for (const m of meshes) {
        if (Array.isArray(m.material)) m.material = m.material.map((x) => (x === mat ? copy : x))
        else m.material = copy
      }
    }
  }
}
/** A copy that shares everything the game changes while playing. */
function twin(mat: THREE.Material) {
  const c = mat.clone()
  c.onBeforeCompile = mat.onBeforeCompile
  c.customProgramCacheKey = mat.customProgramCacheKey
  c.userData = mat.userData
  const a = mat as unknown as Record<string, unknown>, b = c as unknown as Record<string, unknown>
  for (const k of ['color', 'emissive', 'normalScale', 'uniforms']) if (a[k] && typeof a[k] === 'object') b[k] = a[k]
  return c
}

/**
 * The bloom effect draws the forest into an off-screen texture, and three.js
 * builds different shaders for that than for drawing straight to the screen.
 * Compiling must happen the same way, or every shader is built a second time
 * once the game starts (the stutter right after loading).
 */
let _rt: THREE.WebGLRenderTarget | null = null
function gameTarget() {
  return (_rt ??= new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, depthBuffer: true }))
}
/**
 * Runs `fn` with things that start hidden (the hand, the door's glow, the
 * food…) shown, so their shaders are built too, but with exactly the lights
 * the game really has: a light that's hidden, or inside something hidden,
 * stays off (one light more or less changes every shader).
 */
function asInGame<T>(gl: THREE.WebGLRenderer, scene: THREE.Object3D, fn: () => T): T {
  // (The scene itself is hidden while loading; show it just for this)
  const sceneWas = scene.visible
  scene.visible = true
  const lit = new Set<THREE.Object3D>()
  scene.traverseVisible((o) => { if ((o as THREE.Light).isLight) lit.add(o) })
  const shown: THREE.Object3D[] = []
  const dimmed: THREE.Object3D[] = []
  scene.traverse((o) => {
    if ((o as THREE.Light).isLight) return
    if (!o.visible) { shown.push(o); o.visible = true }
  })
  scene.traverse((o) => {
    if ((o as THREE.Light).isLight && o.visible && !lit.has(o)) { dimmed.push(o); o.visible = false }
  })
  const prev = gl.getRenderTarget()
  gl.setRenderTarget(gameTarget())
  try {
    return fn()
  } finally {
    gl.setRenderTarget(prev)
    for (const o of shown) o.visible = false
    for (const o of dimmed) o.visible = true
    scene.visible = sceneWas
  }
}

/**
 * Compile one object's shaders and upload its textures in the background,
 * for things added later (visiting animals). Resolves when it's safe to show.
 */
export async function warmObject(gl: THREE.WebGLRenderer, obj: THREE.Object3D, camera: THREE.Camera, scene: THREE.Scene) {
  obj.traverse((o) => {
    const mats = (o as THREE.Mesh).material
    for (const m of Array.isArray(mats) ? mats : mats ? [mats] : []) {
      for (const v of Object.values(m as unknown as Record<string, unknown>)) {
        if (v instanceof THREE.Texture) gl.initTexture(v)
      }
    }
  })
  try {
    // (The same way the game draws, or it compiles again the first time it's seen)
    // (The lights are counted from the scene, which is hidden while loading)
    const prev = gl.getRenderTarget()
    const sceneWas = scene.visible
    scene.visible = true
    gl.setRenderTarget(gameTarget())
    let pending: Promise<unknown>
    try { pending = gl.compileAsync(obj, camera, scene) } finally { gl.setRenderTarget(prev); scene.visible = sceneWas }
    await pending
  } catch { /* optional */ }
}
