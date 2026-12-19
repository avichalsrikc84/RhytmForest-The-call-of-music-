import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import {
  EffectComposer, RenderPass, EffectPass, BloomEffect, VignetteEffect, NoiseEffect,
  ToneMappingEffect, ToneMappingMode, BlendFunction,
} from 'postprocessing'
// The ground mist shared with the game (thick between the trunks, thinning with height)
import '../world/heightFog'
import { seededRNG } from '../utils/rng'
import { buildUnitTree } from './three/OuterForest'
import { useGfx, PRESETS } from '../world/quality'
import { REAL_PALETTE } from './three/Tree'
import { barkMaterial, leafMaterial, leafWind, fernScan, FERN_URL } from '../world/realism'
import styles from './SplashScreen.module.css'

/**
 * The start screen's world: a real 3D night forest, drawn live.
 *
 * It uses the game's own scanned bark, leaf and forest-floor textures and its
 * real photo of the moon. A winding path runs under towering trees toward a
 * cabin with lit windows and a crackling campfire; the camera drifts slowly
 * along it, and follows your mouse a little. Moonlight comes through the
 * mist as light shafts; fireflies drift between the trunks; the northern
 * lights shimmer behind the moon; a shooting star crosses now and then.
 *
 * It lives only while the start screen does (everything is freed when you
 * enter the forest), and draws at 30 frames a second so loading stays quick.
 */
interface Props { leaving: boolean; onFail: () => void }

/** Far from the game's world centre, so the ground mist (tuned to it) is at full strength here. */
const OX = 600, OZ = 600
const MOON_DIR = new THREE.Vector3(0.34, 0.5, -0.8).normalize()
const hAt = (x: number, z: number) =>
  0.7 * Math.sin(x * 0.045 + 1.3) * Math.cos(z * 0.04 + 0.4) + 0.4 * Math.sin(x * 0.11 + z * 0.07 + 2.0) + 0.14 * Math.sin(x * 0.31 + z * 0.27)

export default function SplashScene({ leaving, onFail }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const state = useRef({ leaving: false })
  state.current.leaving = leaving

  const failRef = useRef(onFail)
  failRef.current = onFail

  useEffect(() => {
    const holder = canvas.current
    const parent = holder?.parentElement
    if (!holder || !parent) return
    // A context that was lost can't be reused, so every build gets its own fresh canvas
    const el = document.createElement('canvas')
    el.className = holder.className
    parent.insertBefore(el, holder)
    holder.style.display = 'none'
    let stop = () => {}
    // Wait for the first paint, so the title is on screen before the scene is built
    const start = window.setTimeout(() => {
      try { stop = build(el, state.current) } catch (e) { console.warn('Start screen scene failed', e); failRef.current() }
    }, 60)
    return () => { clearTimeout(start); stop(); el.remove() }
  }, [])

  return <canvas ref={canvas} className={styles.scene} />
}

// ─────────────────────────────────────────────────────────────────────────────
function build(canvas: HTMLCanvasElement, S: { leaving: boolean }) {
  const own: { dispose: () => void }[] = []
  const track = <T extends { dispose: () => void }>(o: T) => { own.push(o); return o }
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false })
  renderer.setPixelRatio(dpr)
  renderer.setClearColor('#050a12')
  const scene = new THREE.Scene()
  scene.fog = new THREE.Fog('#34506e', 10, 92)
  const camera = new THREE.PerspectiveCamera(56, 1, 0.1, 700)
  const world = new THREE.Group()
  world.position.set(OX, 0, OZ)
  scene.add(world)
  const sky = new THREE.Group()           // follows the camera
  scene.add(sky)

  // ── Helpers ──
  const canvasTex = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h
    draw(c.getContext('2d')!)
    const t = track(new THREE.CanvasTexture(c))
    if (srgb) t.colorSpace = THREE.SRGBColorSpace
    return t
  }
  const loader = new THREE.TextureLoader()
  const tex = (url: string, srgb: boolean, rep: [number, number]) => {
    const t = track(loader.load(url))
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.repeat.set(rep[0], rep[1])
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
    if (srgb) t.colorSpace = THREE.SRGBColorSpace
    return t
  }
  const glow = canvasTex(128, 128, (g) => {
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64)
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,0.45)'); r.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = r; g.fillRect(0, 0, 128, 128)
  })
  const disc = (size: number, inner: number, outer: number) => canvasTex(size, size, (g) => {
    const r = g.createRadialGradient(size / 2, size / 2, inner * size, size / 2, size / 2, outer * size)
    r.addColorStop(0, '#fff'); r.addColorStop(1, '#000'); g.fillStyle = r; g.fillRect(0, 0, size, size)
  }, false)

  // (Filled in below, used every frame)
  let starMat!: THREE.ShaderMaterial, spillLight!: THREE.PointLight, fireLight!: THREE.PointLight, sparkMat!: THREE.ShaderMaterial

  // ── Lights: cold moonlight from above-behind, a dim blue sky fill ──
  const moonLight = new THREE.DirectionalLight('#a8c6f4', 4.2)
  moonLight.position.copy(MOON_DIR).multiplyScalar(80)
  world.add(moonLight, moonLight.target)
  world.add(new THREE.HemisphereLight('#5277a6', '#16241a', 2.1))

  // ── Sky: deep blue, a pale haze at the horizon, the moon's glow, and northern lights ──
  const skyMat = track(new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTime: { value: 0 }, uMoon: { value: MOON_DIR.clone() } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec3 vDir; uniform float uTime; uniform vec3 uMoon;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
      float fbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<4;i++){ s+=a*vnoise(p); p*=2.03; a*=0.5; } return s; }
      void main(){
        float h = clamp(vDir.y, 0.0, 1.0);
        vec3 horizon = vec3(0.028, 0.062, 0.105);
        vec3 mid = vec3(0.006, 0.016, 0.040);
        vec3 top = vec3(0.0015, 0.004, 0.014);
        vec3 col = mix(horizon, mid, smoothstep(0.0, 0.28, h));
        col = mix(col, top, smoothstep(0.22, 0.95, h));
        // The moon's glow
        float md = max(dot(vDir, uMoon), 0.0);
        col += vec3(0.20, 0.30, 0.46) * pow(md, 28.0) * 0.9 + vec3(0.05, 0.075, 0.12) * pow(md, 5.0) * 0.9;
        // Northern lights: two slow ribbons
        vec2 q = vDir.xz / (vDir.y + 0.42);
        float aur = 0.0;
        for (int k = 0; k < 2; k++) {
          float fk = float(k);
          float y = 0.30 + 0.10 * fk + 0.05 * sin(q.x * 2.4 + uTime * 0.11 + fk * 2.0);
          float band = smoothstep(0.17, 0.0, abs(vDir.y - y));
          float curtain = fbm(vec2(q.x * 3.2 + uTime * 0.04 * (1.0 + fk), fk * 7.0 + uTime * 0.05));
          aur += band * curtain * curtain * (1.3 - 0.4 * fk);
        }
        aur *= smoothstep(0.0, 0.2, vDir.y) * (1.0 - 0.7 * smoothstep(0.0, 0.5, md));
        col += mix(vec3(0.03, 0.55, 0.28), vec3(0.2, 0.25, 0.8), clamp(vDir.y * 1.8, 0.0, 1.0)) * aur * 0.34;
        col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;       // no banding
        gl_FragColor = vec4(col, 1.0);
      }`,
  }))
  const dome = new THREE.Mesh(track(new THREE.SphereGeometry(420, 48, 24)), skyMat)
  dome.frustumCulled = false; dome.renderOrder = -10
  sky.add(dome)

  // Stars, twinkling
  {
    const n = 2600, pos = new Float32Array(n * 3), seed = new Float32Array(n * 2), r = seededRNG(5)
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, y = Math.pow(r(), 0.7) * 0.97 + 0.03, rr = Math.sqrt(1 - y * y)
      pos.set([Math.cos(a) * rr * 400, y * 400, Math.sin(a) * rr * 400], i * 3)
      seed.set([r(), r()], i * 2)
    }
    const g = track(new THREE.BufferGeometry())
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 2))
    const m = track(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      uniforms: { uTime: { value: 0 }, uPx: { value: dpr } },
      vertexShader: `attribute vec2 aSeed; uniform float uTime; uniform float uPx; varying float vA; varying vec3 vC;
        void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*mv;
          float tw = 0.65 + 0.35*sin(uTime*(0.8+aSeed.x*2.2) + aSeed.y*40.0);
          vA = (0.25 + 0.75*pow(aSeed.x, 3.0)) * tw;
          vC = mix(vec3(0.75,0.85,1.0), vec3(1.0,0.92,0.8), aSeed.y);
          gl_PointSize = (1.0 + 2.4*pow(aSeed.x, 6.0)) * uPx; }`,
      fragmentShader: `varying float vA; varying vec3 vC; void main(){ float d = length(gl_PointCoord-0.5); float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(vC * 1.6, a*a*vA); }`,
    }))
    const stars = new THREE.Points(g, m); stars.frustumCulled = false; stars.renderOrder = -9
    sky.add(stars)
    starMat = m
  }

  // The moon: the same real photo the game uses
  const moonMap = track(new THREE.TextureLoader().load('/textures/sky/moon.jpg'))
  moonMap.colorSpace = THREE.SRGBColorSpace
  const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonMap, alphaMap: disc(256, 0.462, 0.47), color: new THREE.Color('#eef2f8').multiplyScalar(1.5), depthWrite: false, fog: false, transparent: true }))
  moon.scale.setScalar(40); moon.renderOrder = -8
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ alphaMap: disc(128, 0, 0.5), color: new THREE.Color('#9fb8dc'), opacity: 0.4, depthWrite: false, fog: false, transparent: true, blending: THREE.AdditiveBlending }))
  halo.scale.setScalar(230); halo.renderOrder = -9
  sky.add(halo, moon)
  own.push(moon.material, halo.material)

  // A shooting star, now and then
  const shoot = new THREE.Sprite(new THREE.SpriteMaterial({
    map: canvasTex(256, 16, (g) => {
      const l = g.createLinearGradient(0, 0, 256, 0)
      l.addColorStop(0, 'rgba(255,255,255,0)'); l.addColorStop(0.85, 'rgba(210,230,255,0.7)'); l.addColorStop(1, 'rgba(255,255,255,1)')
      g.fillStyle = l; g.beginPath(); g.moveTo(0, 8); g.lineTo(256, 2); g.lineTo(256, 14); g.closePath(); g.fill()
    }), transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, opacity: 0,
  }))
  shoot.scale.set(46, 3, 1); shoot.renderOrder = -7
  sky.add(shoot); own.push(shoot.material)

  // ── Ground: the game's real leaf-litter scan ──
  const G = 320
  const gGeo = track(new THREE.PlaneGeometry(G, G, 150, 150))
  gGeo.rotateX(-Math.PI / 2)
  {
    const p = gGeo.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < p.count; i++) p.setY(i, hAt(p.getX(i), p.getZ(i) - 40))
    gGeo.computeVertexNormals()
  }
  const gMat = track(new THREE.MeshStandardMaterial({
    map: tex('/textures/ground/forest_leaves_02_diff.jpg', true, [G / 3.2, G / 3.2]),
    normalMap: tex('/textures/ground/forest_leaves_02_nor.jpg', false, [G / 3.2, G / 3.2]),
    roughnessMap: tex('/textures/ground/forest_leaves_02_rough.jpg', false, [G / 3.2, G / 3.2]),
    color: '#8a9388', roughness: 1,
  }))
  const ground = new THREE.Mesh(gGeo, gMat); ground.position.z = -40
  world.add(ground)

  // ── The path to the cabin ──
  const pts = [[-1.5, 14], [-2.6, 2], [-1.2, -10], [2.4, -22], [3.4, -34], [1.0, -44], [-0.2, -52], [-0.6, -56.5]]
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, hAt(x, z), z)))
  const along = curve.getSpacedPoints(160)
  const distToPath = (x: number, z: number) => { let m = 1e9; for (const p of along) m = Math.min(m, Math.hypot(p.x - x, p.z - z)); return m }
  {
    const N = 120, W = 2.7, pos: number[] = [], uv: number[] = [], idx: number[] = []
    for (let i = 0; i <= N; i++) {
      const u = i / N, c = curve.getPointAt(u), t = curve.getTangentAt(u)
      const nx = -t.z, nz = t.x, l = Math.hypot(nx, nz) || 1
      for (const s of [-1, 1]) {
        const x = c.x + (nx / l) * s * W * (0.85 + 0.25 * Math.sin(i * 0.7)), z = c.z + (nz / l) * s * W
        pos.push(x, hAt(x, z) + 0.035, z); uv.push(s < 0 ? 0 : 1, u * 22)
      }
      if (i < N) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
    }
    const g = track(new THREE.BufferGeometry())
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx)
    g.computeVertexNormals()
    const soft = canvasTex(64, 4, (c) => {   // soft edges: the path fades into the leaf litter
      const l = c.createLinearGradient(0, 0, 64, 0)
      l.addColorStop(0, '#000'); l.addColorStop(0.25, '#fff'); l.addColorStop(0.75, '#fff'); l.addColorStop(1, '#000')
      c.fillStyle = l; c.fillRect(0, 0, 64, 4)
    }, false)
    const m = track(new THREE.MeshStandardMaterial({
      map: tex('/textures/ground/forest_ground_04_diff.jpg', true, [1, 1]),
      normalMap: tex('/textures/ground/forest_ground_04_nor.jpg', false, [1, 1]),
      roughnessMap: tex('/textures/ground/forest_ground_04_rough.jpg', false, [1, 1]),
      alphaMap: soft, transparent: true, depthWrite: false, color: '#a39a8c', roughness: 1, polygonOffset: true, polygonOffsetFactor: -2,
    }))
    ;[m.map!, m.normalMap!, m.roughnessMap!].forEach((t) => t.repeat.set(1, 1))
    world.add(new THREE.Mesh(g, m))
  }

  // ── Trees: the game's scanned bark and leaf cards, towering over the path ──
  const rng = seededRNG(2025)
  const cab = { x: -0.6, z: -61 }
  const FIRE = { x: 3.4, z: -54 }
  const spots: { x: number; z: number; s: number; v: number; r: number; b: number }[] = []
  for (let gx = -62; gx <= 62; gx += 4.6) {
    for (let gz = 24; gz >= -120; gz -= 4.6) {
      if (rng() > 0.84) continue
      const x = gx + (rng() - 0.5) * 3.8, z = gz + (rng() - 0.5) * 3.8
      if (distToPath(x, z) < 3.6) continue
      if (Math.hypot(x - cab.x, z - cab.z) < 11 || Math.hypot(x - FIRE.x, z - FIRE.z) < 5) continue
      if (z > 8 && Math.abs(x) < 2.5) continue
      spots.push({ x, z, s: 2.2 + rng() * 2.4, v: Math.floor(rng() * 3), r: rng() * 6.28, b: 0.72 + rng() * 0.4 })
    }
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color()
  const treeMats: THREE.Material[] = []
  for (let v = 0; v < 3; v++) {
    const mine = spots.filter((p) => p.v === v)
    if (!mine.length) continue
    const lv = useGfx.getState().level, geo = buildUnitTree(v, PRESETS[lv === 'high' ? 'medium' : lv]); own.push(geo.bark, geo.crown)
    const pal = REAL_PALETTE[v], bark = barkMaterial(pal.bark), leaf = leafMaterial(pal.leaf)
    treeMats.push(bark, leaf)                 // (shared with the game: not disposed here)
    const ib = new THREE.InstancedMesh(geo.bark, bark, mine.length), ic = new THREE.InstancedMesh(geo.crown, leaf, mine.length)
    mine.forEach((p, i) => {
      m4.compose(new THREE.Vector3(p.x, hAt(p.x, p.z) - 0.1, p.z), q.setFromAxisAngle(up, p.r), new THREE.Vector3(p.s, p.s * (0.95 + 0.2 * Math.sin(p.r)), p.s))
      ib.setMatrixAt(i, m4); ic.setMatrixAt(i, m4)
      ic.setColorAt(i, col.setScalar(p.b))
    })
    ib.instanceMatrix.needsUpdate = ic.instanceMatrix.needsUpdate = true
    ib.frustumCulled = ic.frustumCulled = false
    world.add(ib, ic)
  }

  // ── Ferns and boulders along the path (the game's real scans) ──
  const gltf = new GLTFLoader()
  gltf.load(FERN_URL, (g) => {
    const f = fernScan(g as never)
    const r = seededRNG(31), N = 170
    for (const geo of f.geos) {
      const im = new THREE.InstancedMesh(geo, f.mat, N)
      for (let i = 0; i < N; i++) {
        let x = 0, z = 0
        for (let k = 0; k < 8; k++) {
          const c = along[Math.floor(r() * along.length)], a = r() * 6.28, d = 2.4 + r() * 11
          x = c.x + Math.cos(a) * d; z = c.z + Math.sin(a) * d
          if (distToPath(x, z) > 2.2) break
        }
        const s = 0.9 + r() * 0.9
        im.setMatrixAt(i, m4.compose(new THREE.Vector3(x, hAt(x, z), z), q.setFromAxisAngle(up, r() * 6.28), new THREE.Vector3(s, s, s)))
      }
      im.frustumCulled = false
      world.add(im)
    }
  })
  for (const [id, n] of [['boulder_01', 5], ['rock_moss_set_01', 5]] as const) {
    gltf.load(`/models/${id}/${id}.gltf`, (g) => {
      const r = seededRNG(id.length * 13)
      for (let i = 0; i < n; i++) {
        let x = 0, z = 0
        for (let k = 0; k < 10; k++) {
          const c = along[Math.floor(r() * along.length * 0.8)], a = r() * 6.28, d = 3 + r() * 9
          x = c.x + Math.cos(a) * d; z = c.z + Math.sin(a) * d
          if (distToPath(x, z) > 2.8) break
        }
        const o = g.scene.clone(true)
        const s = id === 'boulder_01' ? 1.1 + r() * 1.3 : 0.9 + r() * 0.8
        o.position.set(x, hAt(x, z) - 0.12, z); o.rotation.y = r() * 6.28; o.scale.setScalar(s)
        o.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh) { (m.material as THREE.Material).userData.rfNoLift = true } })
        world.add(o)
      }
    })
  }

  // ── The cabin: lit windows, a warm doorway, smoke from the chimney ──
  const cabin = new THREE.Group()
  cabin.position.set(cab.x, hAt(cab.x, cab.z), cab.z)
  cabin.rotation.y = 0.06
  world.add(cabin)
  {
    const wood = new THREE.MeshStandardMaterial({
      map: tex('/textures/cabin/rough_wood_diff.jpg', true, [2.4, 1.1]), normalMap: tex('/textures/cabin/rough_wood_nor.jpg', false, [2.4, 1.1]),
      roughnessMap: tex('/textures/cabin/rough_wood_rough.jpg', false, [2.4, 1.1]), color: '#a89684',
    })
    const slate = new THREE.MeshStandardMaterial({
      map: tex('/textures/cabin/roof_slates_02_diff.jpg', true, [3, 1.6]), normalMap: tex('/textures/cabin/roof_slates_02_nor.jpg', false, [3, 1.6]),
      roughnessMap: tex('/textures/cabin/roof_slates_02_rough.jpg', false, [3, 1.6]), color: '#9aa0a8',
    })
    const stone = new THREE.MeshStandardMaterial({
      map: tex('/textures/cabin/rustic_stone_wall_diff.jpg', true, [1, 2.4]), normalMap: tex('/textures/cabin/rustic_stone_wall_nor.jpg', false, [1, 2.4]),
      roughnessMap: tex('/textures/cabin/rustic_stone_wall_rough.jpg', false, [1, 2.4]), color: '#9a9a96',
    })
    own.push(wood, slate, stone)
    const W = 7.2, D = 5.4, H = 3.1
    const walls = new THREE.Mesh(track(new THREE.BoxGeometry(W, H, D)), wood); walls.position.y = H / 2
    cabin.add(walls)
    // Gable roof: two slabs, and the triangular ends
    const slope = 3.2, ang = 0.54, run = D / 2 + 0.55
    for (const sgn of [-1, 1]) {
      const slab = new THREE.Mesh(track(new THREE.BoxGeometry(W + 1.0, 0.16, run / Math.cos(ang))), slate)
      slab.position.set(0, H + Math.tan(ang) * run * 0.5 - 0.02, sgn * run * 0.5)
      slab.rotation.x = sgn * ang
      cabin.add(slab)
    }
    const peak = Math.tan(ang) * D / 2
    const tri = new THREE.Shape(); tri.moveTo(-D / 2, 0); tri.lineTo(D / 2, 0); tri.lineTo(0, peak); tri.closePath()
    for (const sgn of [-1, 1]) {
      const end = new THREE.Mesh(track(new THREE.ShapeGeometry(tri)), wood)
      end.position.set(sgn * (W / 2 + 0.01), H, 0); end.rotation.y = sgn * Math.PI / 2
      cabin.add(end)
    }
    const chim = new THREE.Mesh(track(new THREE.BoxGeometry(0.8, 3.0, 0.8)), stone); chim.position.set(2.3, H + 1.4, -0.9)
    cabin.add(chim)
    // Windows and door
    const warm = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffb255').multiplyScalar(3.2), toneMapped: false, fog: false })
    const frame = new THREE.MeshStandardMaterial({ color: '#1d130b', roughness: 0.9 })
    own.push(warm, frame)
    for (const x of [-2.2, 2.2]) {
      const w = new THREE.Mesh(track(new THREE.PlaneGeometry(1.15, 1.0)), warm); w.position.set(x, 1.85, D / 2 + 0.02); cabin.add(w)
      for (const [fw, fh, fx, fy] of [[1.3, 0.1, 0, 0.55], [1.3, 0.1, 0, -0.55], [0.1, 1.2, 0.62, 0], [0.1, 1.2, -0.62, 0], [0.07, 1.0, 0, 0], [1.15, 0.07, 0, 0]] as const) {
        const b = new THREE.Mesh(track(new THREE.BoxGeometry(fw, fh, 0.08)), frame); b.position.set(x + fx, 1.85 + fy, D / 2 + 0.05); cabin.add(b)
      }
      const gl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: '#ff9a3a', opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, transparent: true }))
      gl.scale.setScalar(5.5); gl.position.set(x, 1.85, D / 2 + 0.6); cabin.add(gl); own.push(gl.material)
    }
    const door = new THREE.Mesh(track(new THREE.BoxGeometry(1.2, 2.15, 0.1)), frame); door.position.set(0, 1.08, D / 2 + 0.05); cabin.add(door)
    const lantern = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: '#ffc070', opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, transparent: true }))
    lantern.scale.setScalar(3.2); lantern.position.set(1.15, 2.35, D / 2 + 0.55); cabin.add(lantern); own.push(lantern.material)
    // Porch boards and step
    const porch = new THREE.Mesh(track(new THREE.BoxGeometry(W + 0.4, 0.22, 1.7)), wood); porch.position.set(0, 0.12, D / 2 + 0.85); cabin.add(porch)
    // Light spilling out of the windows and door onto the ground
    const spill = new THREE.PointLight('#ff9340', 16, 24, 1.6); spill.position.set(0, 1.9, D / 2 + 2.8)
    cabin.add(spill)
    spillLight = spill
  }

  // ── The campfire ──
  const fire = new THREE.Group()
  fire.position.set(FIRE.x, hAt(FIRE.x, FIRE.z), FIRE.z)
  world.add(fire)
  const flames: { s: THREE.Sprite; sx: number; sy: number; ph: number }[] = []
  {
    const flameTex = canvasTex(64, 128, (g) => {
      g.translate(32, 74); g.scale(1, 1.55)
      const r = g.createRadialGradient(0, 0, 0, 0, 0, 34)
      r.addColorStop(0, 'rgba(255,248,200,1)'); r.addColorStop(0.3, 'rgba(255,170,50,0.85)'); r.addColorStop(0.7, 'rgba(235,70,10,0.35)'); r.addColorStop(1, 'rgba(200,30,0,0)')
      g.fillStyle = r; g.fillRect(-32, -74, 64, 128)
    })
    const defs = [[1.1, 1.9, '#ff7a1c', 0], [0.85, 1.6, '#ffb040', 1.7], [0.55, 1.15, '#fff0a8', 3.1], [0.9, 1.5, '#ff6a14', 4.4]] as const
    for (const [sx, sy, c, ph] of defs) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, color: new THREE.Color(c).multiplyScalar(1.8), depthWrite: false, blending: THREE.AdditiveBlending, fog: false, transparent: true }))
      s.center.set(0.5, 0.18); s.position.y = 0.18; fire.add(s); flames.push({ s, sx, sy, ph }); own.push(s.material)
    }
    const logMat = barkMaterial('#4a3a2c')
    for (let i = 0; i < 4; i++) {
      const log = new THREE.Mesh(track(new THREE.CylinderGeometry(0.1, 0.12, 1.3, 8)), logMat)
      log.position.y = 0.15; log.rotation.set(Math.PI / 2 - 0.2, 0, i * 1.57 + 0.4); log.rotateOnWorldAxis(up, i * 1.57 + 0.4); fire.add(log)
    }
    const stoneMat = track(new THREE.MeshStandardMaterial({ map: tex('/textures/cabin/rustic_stone_wall_diff.jpg', true, [0.3, 0.3]), color: '#7d7d78', roughness: 1 }))
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * 6.28, st = new THREE.Mesh(track(new THREE.DodecahedronGeometry(0.2 + (i % 3) * 0.04, 0)), stoneMat)
      st.position.set(Math.cos(a) * 0.95, 0.1, Math.sin(a) * 0.95); st.scale.y = 0.65; st.rotation.y = i; fire.add(st)
    }
    const fl = new THREE.PointLight('#ff8226', 26, 30, 1.7); fl.position.y = 0.9; fire.add(fl)
    fireLight = fl
    // Sparks
    const n = 60, pos = new Float32Array(n * 3), sd = new Float32Array(n * 3), r = seededRNG(8)
    for (let i = 0; i < n; i++) sd.set([r(), r(), r()], i * 3)
    const g = track(new THREE.BufferGeometry())
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(sd, 3))
    const m = track(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      uniforms: { uTime: { value: 0 }, uPx: { value: dpr } },
      vertexShader: `attribute vec3 aSeed; uniform float uTime; uniform float uPx; varying float vA;
        void main(){ float t = fract(uTime*(0.12+aSeed.x*0.14) + aSeed.y); float a = aSeed.z*6.28;
          vec3 p = vec3(cos(a)*0.25*t + sin(uTime*1.7+aSeed.y*20.0)*0.25*t, 0.4 + t*(2.4+aSeed.x*2.0), sin(a)*0.25*t + cos(uTime*1.3+aSeed.x*20.0)*0.25*t);
          vec4 mv = modelViewMatrix*vec4(p,1.0); gl_Position = projectionMatrix*mv; vA = (1.0-t)*(1.0-t);
          gl_PointSize = (2.5 + aSeed.z*2.5) * uPx * (60.0/ max(8.0,-mv.z)) * 0.5; }`,
      fragmentShader: `varying float vA; void main(){ float d = length(gl_PointCoord-0.5); float a = smoothstep(0.5,0.0,d); gl_FragColor = vec4(vec3(1.0,0.55,0.15)*3.0, a*a*vA); }`,
    }))
    const sparks = new THREE.Points(g, m); sparks.frustumCulled = false; fire.add(sparks)
    sparkMat = m
  }
  const glowGround = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: '#ff7a24', opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, transparent: true }))
  glowGround.scale.setScalar(14); glowGround.position.y = 0.8; fire.add(glowGround); own.push(glowGround.material)

  // Chimney smoke
  const smokeTex = canvasTex(128, 128, (g) => {
    const r2 = seededRNG(3)
    for (let i = 0; i < 26; i++) {
      const x = 64 + (r2() - 0.5) * 60, y = 64 + (r2() - 0.5) * 60, rad = 14 + r2() * 26
      const gr = g.createRadialGradient(x, y, 0, x, y, rad)
      gr.addColorStop(0, 'rgba(255,255,255,0.28)'); gr.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128)
    }
  })
  const smoke: { s: THREE.Sprite; ph: number; sp: number }[] = []
  for (let i = 0; i < 16; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, color: '#8a96a4', depthWrite: false, transparent: true, opacity: 0, fog: true }))
    cabin.add(s); smoke.push({ s, ph: i / 16, sp: 0.07 + (i % 3) * 0.01 }); own.push(s.material)
  }

  // ── Light shafts: moonlight through the mist ──
  {
    const shaftTex = canvasTex(64, 256, (g) => {
      const v = g.createLinearGradient(0, 0, 0, 256)
      v.addColorStop(0, 'rgba(255,255,255,0)'); v.addColorStop(0.2, 'rgba(255,255,255,0.85)'); v.addColorStop(0.6, 'rgba(255,255,255,0.7)'); v.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = v; g.fillRect(0, 0, 64, 256)
      g.globalCompositeOperation = 'destination-in'
      const h = g.createLinearGradient(0, 0, 64, 0)
      h.addColorStop(0, 'rgba(255,255,255,0)'); h.addColorStop(0.5, 'rgba(255,255,255,1)'); h.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = h; g.fillRect(0, 0, 64, 256)
    }, false)
    const dir = MOON_DIR.clone()                      // towards the moon
    const toCam = new THREE.Vector3(0, 0.15, 1).normalize()
    const r = seededRNG(77)
    for (let i = 0; i < 11; i++) {
      const L = 46, w = 3 + r() * 7
      const m = track(new THREE.MeshBasicMaterial({ map: shaftTex, color: '#a9c6ff', transparent: true, opacity: 0.08 + r() * 0.08, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide }))
      const mesh = new THREE.Mesh(track(new THREE.PlaneGeometry(w, L)), m)
      const y = dir.clone(), z = toCam.clone().sub(y.clone().multiplyScalar(toCam.dot(y))).normalize(), x = new THREE.Vector3().crossVectors(y, z)
      mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z))
      const gx = -26 + r() * 52, gz = -4 - r() * 70
      mesh.position.set(gx, hAt(gx, gz), gz).addScaledVector(dir, L * 0.5 - 2)
      mesh.userData = { base: m.opacity, ph: r() * 6.28, sp: 0.2 + r() * 0.3 }
      mesh.renderOrder = 3
      world.add(mesh)
    }
  }

  // ── Mist drifting between the trunks ──
  const mist: { s: THREE.Sprite; vx: number; base: number; ph: number }[] = []
  {
    const r = seededRNG(14)
    for (let i = 0; i < 64; i++) {
      const m = new THREE.SpriteMaterial({ map: smokeTex, color: '#8fa7c2', depthWrite: false, transparent: true, opacity: 0.05 + r() * 0.07, fog: false })
      const s = new THREE.Sprite(m)
      const x = -38 + r() * 76, z = 14 - r() * 100
      s.position.set(x, hAt(x, z) + 0.6 + r() * 1.7, z); s.scale.setScalar(14 + r() * 20); s.material.rotation = r() * 6.28
      world.add(s); own.push(m); mist.push({ s, vx: (r() - 0.35) * 0.35, base: m.opacity, ph: r() * 6.28 })
    }
  }

  // ── Fireflies ──
  const flyMat = track(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uTime: { value: 0 }, uPx: { value: dpr } },
    vertexShader: `attribute vec4 aSeed; uniform float uTime; uniform float uPx; varying float vA; varying float vW;
      void main(){ float t = uTime*(0.25+aSeed.w*0.35);
        vec3 p = position + vec3(sin(t*1.1+aSeed.x*30.0)*1.3, sin(t*0.8+aSeed.y*30.0)*0.55, cos(t*0.9+aSeed.z*30.0)*1.3);
        vec4 mv = modelViewMatrix*vec4(p,1.0); gl_Position = projectionMatrix*mv;
        float fl = pow(0.5+0.5*sin(uTime*(1.3+aSeed.w*2.2)+aSeed.x*50.0), 2.5);
        vA = 0.1 + 0.9*fl; vW = aSeed.w;
        gl_PointSize = clamp((26.0 + aSeed.y*22.0) * uPx / max(1.0, -mv.z) * (0.4+0.6*fl), 1.0, 26.0*uPx); }`,
    fragmentShader: `varying float vA; varying float vW; void main(){ float d = length(gl_PointCoord-0.5); float a = exp(-d*d*26.0);
      vec3 c = mix(vec3(0.62,1.0,0.28), vec3(1.0,0.86,0.36), vW); gl_FragColor = vec4(c*3.2, a*vA); }`,
  }))
  {
    const n = 260, pos = new Float32Array(n * 3), sd = new Float32Array(n * 4), r = seededRNG(66)
    for (let i = 0; i < n; i++) {
      const c = along[Math.floor(r() * along.length)], a = r() * 6.28, d = r() * 20
      const x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d
      pos.set([x, hAt(x, z) + 0.4 + r() * 3.6, z], i * 3); sd.set([r(), r(), r(), r()], i * 4)
    }
    const g = track(new THREE.BufferGeometry())
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(sd, 4))
    const flies = new THREE.Points(g, flyMat); flies.frustumCulled = false
    world.add(flies)
  }

  // ── Post: glow, filmic tone, vignette, film grain ──
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 4 })
  composer.addPass(new RenderPass(scene, camera))
  const bloom = new BloomEffect({ intensity: 1.15, luminanceThreshold: 0.6, luminanceSmoothing: 0.3, mipmapBlur: true, radius: 0.78 })
  const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC })
  const vig = new VignetteEffect({ offset: 0.3, darkness: 0.7 })
  const grain = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: true })
  grain.blendMode.opacity.value = 0.2
  composer.addPass(new EffectPass(camera, bloom, tone, vig, grain))

  const resize = () => {
    const p = canvas.parentElement
    const w = Math.max(2, p?.clientWidth ?? window.innerWidth), h = Math.max(2, p?.clientHeight ?? window.innerHeight)
    renderer.setSize(w, h, false); composer.setSize(w, h)
    camera.aspect = w / h
    camera.fov = w / h < 1.2 ? 66 : 56
    camera.updateProjectionMatrix()
  }
  resize()
  const ro = new ResizeObserver(resize); if (canvas.parentElement) ro.observe(canvas.parentElement)

  // ── Mouse: the camera leans toward where you look ──
  const mouse = { x: 0, y: 0, sx: 0, sy: 0 }
  const onMove = (e: PointerEvent) => { mouse.x = (e.clientX / window.innerWidth - 0.5) * 2; mouse.y = (e.clientY / window.innerHeight - 0.5) * 2 }
  window.addEventListener('pointermove', onMove)

  // ── Frame ──
  const spill = spillLight
  const A = new THREE.Vector3(), B = new THREE.Vector3(), tgt = new THREE.Vector3()
  const t0 = performance.now()
  let dead = false
  let raf = 0, last = 0, push = 0, shootT = 5 + Math.random() * 6, started = false, fade = 0
  const frame = (now: number) => {
    if (dead) return
    raf = requestAnimationFrame(frame)
    if (document.hidden || now - last < 31) return          // 30 frames a second
    const dt = Math.min(0.1, (now - (last || now - 33)) / 1000); last = now
    const t = (now - t0) / 1000
    // Camera: a slow walk along the path and back, a little sway, and the mouse
    const lv = S.leaving ? 1 : 0
    push += (lv - push) * Math.min(1, dt * 2.2)
    mouse.sx += (mouse.x - mouse.sx) * Math.min(1, dt * 2.5); mouse.sy += (mouse.y - mouse.sy) * Math.min(1, dt * 2.5)
    const u = 0.055 + 0.075 * (0.5 + 0.5 * Math.sin(t * 0.045 - 1.57)) + push * 0.22
    curve.getPointAt(u, A); curve.getPointAt(Math.min(0.995, u + 0.2), B)
    const h = 1.62 + Math.sin(t * 0.9) * 0.012 + Math.sin(t * 1.9) * 0.004
    camera.position.set(OX + A.x + mouse.sx * 0.35, A.y + h - push * 0.1, OZ + A.z)
    tgt.set(OX + B.x, B.y + 3.2 + 0.1 * Math.sin(t * 0.13) - mouse.sy * 0.55, OZ + B.z)
    tgt.x += mouse.sx * 3.2
    camera.lookAt(tgt)
    camera.rotateZ(Math.sin(t * 0.21) * 0.006)
    camera.fov = (camera.aspect < 1.2 ? 66 : 56) - push * 9; camera.updateProjectionMatrix()
    // Sky follows the camera; the moon and its halo sit at a fixed direction
    sky.position.copy(camera.position)
    moon.position.copy(MOON_DIR).multiplyScalar(320); halo.position.copy(moon.position)
    skyMat.uniforms.uTime.value = t; starMat.uniforms.uTime.value = t
    flyMat.uniforms.uTime.value = t; sparkMat.uniforms.uTime.value = t
    leafWind.value += dt * 0.9
    // Shooting star
    shootT -= dt
    if (shootT < 0) {
      const k = -shootT / 0.9
      if (k > 1) { shootT = 8 + Math.random() * 12; shoot.material.opacity = 0; shoot.userData = {} }
      else {
        if (!shoot.userData.x0) shoot.userData = { x0: -60 + Math.random() * 120, y0: 150 + Math.random() * 90, dir: Math.random() < 0.5 ? -1 : 1 }
        const d = shoot.userData as { x0: number; y0: number; dir: number }
        shoot.position.set(MOON_DIR.x * 200 + d.x0 + d.dir * k * 160, d.y0 - k * 70, -260)
        shoot.material.rotation = Math.atan2(-70, d.dir * 160) + (d.dir < 0 ? Math.PI : 0)
        shoot.material.opacity = Math.sin(k * Math.PI)
      }
    }
    // Fire and windows breathe
    const fk = 1 + Math.sin(t * 13) * 0.07 + Math.sin(t * 7.3 + 1) * 0.09 + Math.sin(t * 21) * 0.04
    for (const f of flames) {
      const k = 1 + Math.sin(t * 9 + f.ph) * 0.1 + Math.sin(t * 17 + f.ph * 2) * 0.06
      f.s.scale.set(f.sx * (0.92 + 0.08 * Math.sin(t * 11 + f.ph)), f.sy * k, 1)
      f.s.position.x = Math.sin(t * 5 + f.ph) * 0.05
      f.s.material.rotation = Math.sin(t * 3.1 + f.ph) * 0.08
    }
    fireLight.intensity = 26 * fk; glowGround.material.opacity = 0.32 * fk
    spill.intensity = 16 * (0.94 + 0.06 * Math.sin(t * 2.3) + 0.03 * Math.sin(t * 6.1))
    // Smoke from the chimney, leaning with the breeze
    for (const s of smoke) {
      const k = (t * s.sp + s.ph) % 1
      s.s.position.set(2.3 + k * 3.2 + Math.sin(k * 6 + s.ph * 9) * 0.25, 5.7 + k * 7.5, -0.9 + Math.sin(k * 4 + s.ph * 5) * 0.4)
      s.s.scale.setScalar(1.0 + k * 4.2)
      s.s.material.opacity = Math.sin(Math.min(1, k * 1.15) * Math.PI) * 0.34
    }
    // Mist rolls slowly
    for (const m of mist) {
      m.s.position.x += m.vx * dt * 0.5
      if (m.s.position.x > 42) m.s.position.x = -42; else if (m.s.position.x < -42) m.s.position.x = 42
      m.s.material.opacity = m.base * (0.75 + 0.25 * Math.sin(t * 0.17 + m.ph))
    }
    for (const o of world.children) if (o.userData.sp) {
      const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial
      m.opacity = o.userData.base * (0.7 + 0.3 * Math.sin(t * o.userData.sp + o.userData.ph))
    }
    composer.render(dt)
    if (!started) { started = true }
    if (fade < 1) { fade = Math.min(1, fade + dt / 1.8); canvas.style.opacity = String(fade) }
  }
  // Compile every shader in the background first, so showing the scene never freezes the page
  canvas.style.opacity = '0'
  const go = () => { if (!dead) raf = requestAnimationFrame(frame) }
  const ready = (renderer as unknown as { compileAsync?: (s: THREE.Object3D, c: THREE.Camera) => Promise<void> }).compileAsync
  if (ready) ready.call(renderer, scene, camera).then(go, go); else go()

  return () => {
    dead = true
    cancelAnimationFrame(raf)
    window.removeEventListener('pointermove', onMove)
    ro.disconnect()
    composer.dispose()
    scene.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose() })
    for (const o of own) { try { o.dispose() } catch { /* already gone */ } }
    renderer.dispose()
    renderer.forceContextLoss()
  }
}
