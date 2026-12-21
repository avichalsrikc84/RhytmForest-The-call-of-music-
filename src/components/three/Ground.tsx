import { Suspense, useMemo } from 'react'
import { useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useTexture } from '@react-three/drei'
import * as THREE from 'three'
import { seededRNG } from '../../utils/rng'
import { useForestStore } from '../../store/useForestStore'
import { WORLD_CENTER, CAMPFIRE_XZ, MYSTIC_TREE_XZ, inCabinPlot } from '../../world/layout'
import { seasonLook } from '../../world/seasons'
import { pondMask } from '../../world/pondGround'

const GROUND_SIZE = 400          // metres
const TILE_METRES = 3.2          // one texture repeat covers 3.2 m
const TEX = '/textures/ground/'

// ── Macro noise: large, soft, seamlessly-tiling variation ────────────────────
// R = which of the two scanned surfaces shows (leaf litter vs mossy soil),
// G = overall light/dark patches. Breaks up visible texture tiling.
let _macro: THREE.DataTexture | null = null
function getMacroNoise() {
  if (_macro) return _macro
  const N = 256
  const data = new Uint8Array(N * N * 4)
  const lattice = (seed: number, cells: number) => {
    const r = seededRNG(seed)
    return Array.from({ length: cells * cells }, () => r())
  }
  const octave = (grid: number[], cells: number, x: number, y: number) => {
    const fx = (x / N) * cells, fy = (y / N) * cells
    const x0 = Math.floor(fx), y0 = Math.floor(fy)
    const tx = fx - x0, ty = fy - y0
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty)
    const at = (i: number, j: number) => grid[((j % cells) * cells) + (i % cells)]
    const a = at(x0, y0), b = at(x0 + 1, y0), c = at(x0, y0 + 1), d = at(x0 + 1, y0 + 1)
    return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy
  }
  const chans = [11, 23].map((seed) => [4, 8, 16].map((cells, k) => ({ g: lattice(seed + k, cells), cells, w: 1 / (k + 1) })))
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 4
      chans.forEach((oct, c) => {
        let v = 0, wsum = 0
        for (const o of oct) { v += octave(o.g, o.cells, x, y) * o.w; wsum += o.w }
        data[i + c] = Math.round((v / wsum) * 255)
      })
      data[i + 2] = 0
      data[i + 3] = 255
    }
  }
  _macro = new THREE.DataTexture(data, N, N)
  _macro.wrapS = _macro.wrapT = THREE.RepeatWrapping
  _macro.magFilter = THREE.LinearFilter
  _macro.minFilter = THREE.LinearMipmapLinearFilter
  _macro.generateMipmaps = true
  _macro.needsUpdate = true
  return _macro
}

/** Flat forest floor: two photo-scanned PBR surfaces blended by macro noise. */
function ForestFloor() {
  const gl = useThree((s) => s.gl)
  const [diffA, norA, roughA, diffB, norB, roughB] = useTexture([
    TEX + 'forest_leaves_02_diff.jpg',
    TEX + 'forest_leaves_02_nor.jpg',
    TEX + 'forest_leaves_02_rough.jpg',
    TEX + 'forest_ground_04_diff.jpg',
    TEX + 'forest_ground_04_nor.jpg',
    TEX + 'forest_ground_04_rough.jpg',
  ])

  const material = useMemo(() => {
    const reps = GROUND_SIZE / TILE_METRES
    const aniso = Math.min(8, gl.capabilities.getMaxAnisotropy())
    for (const t of [diffA, norA, roughA, diffB, norB, roughB]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping
      t.repeat.set(reps, reps)
      t.anisotropy = aniso
      t.needsUpdate = true
    }
    diffA.colorSpace = diffB.colorSpace = THREE.SRGBColorSpace

    const mat = new THREE.MeshStandardMaterial({
      map: diffA,
      normalMap: norA,
      roughnessMap: roughA,
      color: '#a8b098',          // pulls the daylight scans toward the night palette
      roughness: 1,
      metalness: 0,
    })

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uMapB   = { value: diffB }
      shader.uniforms.uNormB  = { value: norB }
      shader.uniforms.uRoughB = { value: roughB }
      shader.uniforms.uMacro  = { value: getMacroNoise() }
      shader.uniforms.uSeasonGround = seasonLook.ground
      shader.uniforms.uSnow = seasonLook.snow
      // Amma's pond is a scan that sits lower than the forest floor: the floor
      // is cut away there (the mask is filled in once the scan has loaded)
      shader.uniforms.uPondMask = { get value() { return pondMask.tex } }
      shader.uniforms.uPondRect = { value: pondMask.rect }
      shader.uniforms.uPondXf = { value: pondMask.xf }
      shader.uniforms.uPondOn = pondMask.ready
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vRfGroundW;')
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
uniform sampler2D uPondMask;
uniform vec4 uPondRect;
uniform vec4 uPondXf;
uniform float uPondOn;
varying vec2 vRfGroundW;`)
        .replace('void main() {', `void main() {
	if ( uPondOn > 0.5 ) {
		vec2 d = vRfGroundW - uPondXf.xy;
		vec2 l = vec2( d.x * uPondXf.z - d.y * uPondXf.w, d.x * uPondXf.w + d.y * uPondXf.z );
		vec2 m = ( l - uPondRect.xy ) / uPondRect.zw;
		if ( m.x > 0.0 && m.y > 0.0 && m.x < 1.0 && m.y < 1.0 && texture2D( uPondMask, m ).r > 0.5 ) discard;
	}`)

      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
uniform sampler2D uMapB;
uniform sampler2D uNormB;
uniform sampler2D uRoughB;
uniform sampler2D uMacro;
uniform vec3 uSeasonGround;
uniform float uSnow;
// 0 = leaf litter, 1 = mossy soil; patches roughly 30–60 m across
float rfMask(vec2 uv) { return smoothstep(0.40, 0.62, texture2D(uMacro, uv * 0.027).r); }
// Gentle large-scale light/dark variation
float rfShade(vec2 uv) { return mix(0.78, 1.12, texture2D(uMacro, uv * 0.0173 + 0.37).g); }`)
        .replace('#include <map_fragment>', THREE.ShaderChunk.map_fragment.replace(
          'vec4 sampledDiffuseColor = texture2D( map, vMapUv );',
          `vec4 sampledDiffuseColor = mix( texture2D( map, vMapUv ), texture2D( uMapB, vMapUv ), rfMask( vMapUv ) );
	sampledDiffuseColor.rgb *= rfShade( vMapUv );
	// Seasons: warmer leaf litter in autumn; a patchy snow cover in winter
	sampledDiffuseColor.rgb *= uSeasonGround;
	{
		float rfDrift = smoothstep(0.25, 0.7, texture2D(uMacro, vMapUv * 0.061 + 0.13).b + uSnow * 0.55 - 0.3);
		sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, vec3(0.86, 0.9, 0.95), uSnow * rfDrift * 0.92);
	}`))
        .replace('#include <roughnessmap_fragment>', THREE.ShaderChunk.roughnessmap_fragment.replace(
          'vec4 texelRoughness = texture2D( roughnessMap, vRoughnessMapUv );',
          'vec4 texelRoughness = mix( texture2D( roughnessMap, vRoughnessMapUv ), texture2D( uRoughB, vRoughnessMapUv ), rfMask( vRoughnessMapUv ) );'))
        .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace(
          'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;',
          'vec3 mapN = mix( texture2D( normalMap, vNormalMapUv ).xyz, texture2D( uNormB, vNormalMapUv ).xyz, rfMask( vNormalMapUv ) ) * 2.0 - 1.0;'))
      // Texture by WORLD position (not the mesh's own UVs), so the ground can
      // follow you anywhere without its texture sliding: the forest floor never ends
      shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
  {
    vec4 rfWp = modelMatrix * vec4( position, 1.0 );
    vRfGroundW = rfWp.xz;
    vec2 rfUv = vec2( rfWp.x, -rfWp.z ) / ${TILE_METRES.toFixed(2)};
    vMapUv = rfUv;
    vNormalMapUv = rfUv;
    vRoughnessMapUv = rfUv;
  }`)
    }
    mat.customProgramCacheKey = () => 'rf-forest-floor-season-world-pond'
    return mat
  }, [gl, diffA, norA, roughA, diffB, norB, roughB])

  // Always centred under you
  const mesh = useRef<THREE.Mesh>(null)
  const camera = useThree((s) => s.camera)
  useFrame(() => { if (mesh.current) mesh.current.position.set(camera.position.x, 0, camera.position.z) })

  return (
    <mesh ref={mesh} rotation={[-Math.PI / 2, 0, 0]} receiveShadow material={material}>
      <planeGeometry args={[GROUND_SIZE, GROUND_SIZE]} />
    </mesh>
  )
}

// ── Scatter helpers ──────────────────────────────────────────────────────────
function blocked(x: number, z: number) {
  return (
    Math.hypot(x - CAMPFIRE_XZ.x, z - CAMPFIRE_XZ.z) < 1.3 ||
    Math.hypot(x - MYSTIC_TREE_XZ.x, z - MYSTIC_TREE_XZ.z) < 2.6
  )
}

/** Clustered points in a disc — ground cover gathers in patches, like real forests. */
function scatter(seed: number, clusters: number, perCluster: number, radius: number, spread: number) {
  const rng = seededRNG(seed)
  const pts: { x: number; z: number; r: () => number }[] = []
  for (let c = 0; c < clusters; c++) {
    const a = rng() * Math.PI * 2
    const d = radius * Math.sqrt(rng())
    const cx = WORLD_CENTER.x + Math.cos(a) * d
    const cz = WORLD_CENTER.z + Math.sin(a) * d
    for (let i = 0; i < perCluster; i++) {
      // Sum of two randoms → denser middle, soft edges
      const x = cx + (rng() + rng() - 1) * spread
      const z = cz + (rng() + rng() - 1) * spread
      if (!blocked(x, z)) pts.push({ x, z, r: rng })
    }
  }
  return pts
}

// ── Grass: ~26k blades, swayed on the GPU (no per-frame CPU work). No longer drawn. ──
export function GrassField() {
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uEnergy: { value: 0.3 } }), [])

  const { geo, mat, blades } = useMemo(() => {
    const H = 0.42
    const g = new THREE.PlaneGeometry(0.05, H, 1, 4)
    g.translate(0, H / 2, 0)
    const pos = g.attributes.position as THREE.BufferAttribute
    const colors = new Float32Array(pos.count * 3)
    const base = new THREE.Color('#0d1a0b'), tip = new THREE.Color('#5d7a34'), c = new THREE.Color()
    for (let i = 0; i < pos.count; i++) {
      const t = pos.getY(i) / H
      pos.setX(i, pos.getX(i) * (1 - t * 0.9))   // taper to a point
      pos.setZ(i, t * t * 0.09)                   // natural forward bend
      c.copy(base).lerp(tip, t)
      colors.set([c.r, c.g, c.b], i * 3)
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    g.computeVertexNormals()

    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide })
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uniforms.uTime
      shader.uniforms.uEnergy = uniforms.uEnergy
      shader.uniforms.uSeasonGrass = seasonLook.grass
      shader.uniforms.uSnow = seasonLook.snow
      // Seasons: fresh green in spring, straw in autumn, frosted and flattened in winter
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uSeasonGrass;\nuniform float uSnow;')
        .replace('#include <color_fragment>', `#include <color_fragment>
  diffuseColor.rgb *= uSeasonGrass;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.85, 0.9), uSnow * 0.55);`)
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uEnergy;\nuniform float uSnow;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
  float rfH = clamp(position.y / ${H.toFixed(2)}, 0.0, 1.0);
  vec2 rfP = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
  float rfW = sin(uTime * 1.7 + rfP.x * 0.35 + rfP.y * 0.27) * (0.05 + uEnergy * 0.09)
            + sin(uTime * 3.3 + rfP.x * 1.1 - rfP.y * 0.9) * 0.012;
  transformed.x += rfW * rfH * rfH;
  transformed.z += rfW * 0.6 * rfH * rfH;
  transformed.y *= 1.0 - uSnow * 0.45;   // pressed down under the snow`)
    }
    m.customProgramCacheKey = () => 'rf-grass-season'

    return { geo: g, mat: m, blades: scatter(7, 5200, 5, 80, 0.35) }
  }, [uniforms])

  useFrame((state) => {
    uniforms.uTime.value = state.clock.elapsedTime
    uniforms.uEnergy.value = useForestStore.getState().energy
  })

  const place = (mesh: THREE.InstancedMesh | null) => {
    if (!mesh) return
    const o = new THREE.Object3D()
    const col = new THREE.Color()
    blades.forEach((b, i) => {
      o.position.set(b.x, 0, b.z)
      o.rotation.set((b.r() - 0.5) * 0.25, b.r() * Math.PI * 2, (b.r() - 0.5) * 0.25)
      const s = 0.6 + b.r() * 0.8
      o.scale.set(0.8 + b.r() * 0.6, s, 1)
      // No grass through the cabin floor or porch (blades are hidden, not removed, so the rest stay identical)
      if (inCabinPlot(b.x, b.z)) o.scale.set(0, 0, 0)
      o.updateMatrix()
      mesh.setMatrixAt(i, o.matrix)
      col.setRGB(0.75 + b.r() * 0.4, 0.8 + b.r() * 0.35, 0.65 + b.r() * 0.3)
      mesh.setColorAt(i, col)
    })
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.computeBoundingSphere()
  }

  return <instancedMesh ref={place} args={[geo, mat, blades.length]} receiveShadow />
}

// ── Static ground debris: fallen leaves, twigs, pebbles ──────────────────────
function Debris({
  geometry, material, points, configure,
}: {
  geometry: THREE.BufferGeometry
  material: THREE.Material
  points: { x: number; z: number; r: () => number }[]
  configure: (o: THREE.Object3D, c: THREE.Color, r: () => number) => void
}) {
  const place = (mesh: THREE.InstancedMesh | null) => {
    if (!mesh) return
    const o = new THREE.Object3D()
    const c = new THREE.Color()
    points.forEach((p, i) => {
      o.position.set(p.x, 0, p.z)
      o.rotation.set(0, 0, 0)
      o.scale.set(1, 1, 1)
      configure(o, c, p.r)
      o.updateMatrix()
      mesh.setMatrixAt(i, o.matrix)
      mesh.setColorAt(i, c)
    })
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.computeBoundingSphere()
  }
  return <instancedMesh ref={place} args={[geometry, material, points.length]} receiveShadow />
}

const LEAF_COLORS = ['#5a3a1c', '#6e4a22', '#7b5a2a', '#4a3a1a', '#5c5a2a', '#3a2a14', '#8a5a28'].map((h) => new THREE.Color(h))
const STONE_COLORS = ['#4a4640', '#3b3833', '#5a554c', '#463e34'].map((h) => new THREE.Color(h))

function GroundDebris() {
  const parts = useMemo(() => {
    // Leaf: pointed oval lying flat
    const leafShape = new THREE.Shape()
    leafShape.moveTo(0, -0.5)
    leafShape.quadraticCurveTo(0.3, -0.1, 0, 0.5)
    leafShape.quadraticCurveTo(-0.3, -0.1, 0, -0.5)
    const leafGeo = new THREE.ShapeGeometry(leafShape, 4)
    leafGeo.rotateX(-Math.PI / 2)

    const twigGeo = new THREE.CylinderGeometry(0.5, 0.35, 1, 5)
    const pebbleGeo = new THREE.DodecahedronGeometry(1, 0)

    return {
      leafGeo, twigGeo, pebbleGeo,
      leafMat:   new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide }),
      twigMat:   new THREE.MeshStandardMaterial({ roughness: 0.95 }),
      pebbleMat: new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }),
      leaves:  scatter(88, 900, 26, 70, 1.4),
      twigs:   scatter(91, 900, 3, 70, 1.2),
      pebbles: scatter(93, 600, 7, 70, 0.6),
    }
  }, [])

  return (
    <>
      <Debris
        geometry={parts.leafGeo} material={parts.leafMat} points={parts.leaves}
        configure={(o, c, r) => {
          o.position.y = 0.006 + r() * 0.008
          o.rotation.set((r() - 0.5) * 0.3, r() * Math.PI * 2, (r() - 0.5) * 0.3)
          o.scale.setScalar(0.05 + r() * 0.06)
          c.copy(LEAF_COLORS[Math.floor(r() * LEAF_COLORS.length)]).multiplyScalar(0.7 + r() * 0.4)
        }}
      />
      <Debris
        geometry={parts.twigGeo} material={parts.twigMat} points={parts.twigs}
        configure={(o, c, r) => {
          const radius = 0.008 + r() * 0.012
          o.position.y = radius
          o.rotation.set(0, r() * Math.PI * 2, Math.PI / 2)
          o.scale.set(radius * 2, 0.15 + r() * 0.55, radius * 2)
          c.setRGB(0.23 + r() * 0.06, 0.16 + r() * 0.04, 0.08 + r() * 0.03)
        }}
      />
      <Debris
        geometry={parts.pebbleGeo} material={parts.pebbleMat} points={parts.pebbles}
        configure={(o, c, r) => {
          const s = 0.025 + r() * 0.055
          o.scale.set(s, s * (0.5 + r() * 0.2), s * (0.8 + r() * 0.4))
          o.position.y = o.scale.y * 0.3          // partly sunk into the soil
          o.rotation.set(r() * 0.4, r() * Math.PI * 2, r() * 0.4)
          c.copy(STONE_COLORS[Math.floor(r() * STONE_COLORS.length)]).multiplyScalar(0.8 + r() * 0.35)
        }}
      />
    </>
  )
}

export default function Ground() {
  return (
    <group>
      {/* Rest of the forest renders right away; plain soil shows until the scans load */}
      <Suspense
        fallback={
          <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
            <planeGeometry args={[GROUND_SIZE, GROUND_SIZE]} />
            <meshStandardMaterial color="#1b1a12" roughness={1} />
          </mesh>
        }
      >
        <ForestFloor />
      </Suspense>
      {/* (The old painted grass blades gave way to real scanned grass: see Undergrowth.tsx) */}
      <GroundDebris />
    </group>
  )
}
