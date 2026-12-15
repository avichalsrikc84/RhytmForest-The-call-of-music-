import { useMemo } from 'react'
import * as THREE from 'three'
import type { Food } from '../../world/animals'

/**
 * Real-size food you can offer animals: apple (deer, elk, fox), carrot
 * (rabbits, hares), acorn (squirrels). Origin at the bottom, resting on y = 0.
 */

function paintedTexture(paint: (g: CanvasRenderingContext2D, S: number) => void, S = 256) {
  const c = document.createElement('canvas')
  c.width = c.height = S
  paint(c.getContext('2d')!, S)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = THREE.RepeatWrapping
  return t
}

let _cache: Record<Food, { geos: THREE.BufferGeometry[]; mats: THREE.Material[] }> | null = null

function build() {
  if (_cache) return _cache
  const noLift = (m: THREE.Material) => { m.userData.rfNoLift = true; return m }

  // ── Apple: 7.5 cm, red over yellow-green with fine streaks ────────────────
  const appleTex = paintedTexture((g, S) => {
    const grd = g.createLinearGradient(0, 0, 0, S)
    grd.addColorStop(0, '#6e1a12'); grd.addColorStop(0.45, '#b5281c'); grd.addColorStop(0.8, '#c8522a'); grd.addColorStop(1, '#c9b24a')
    g.fillStyle = grd; g.fillRect(0, 0, S, S)
    for (let i = 0; i < 260; i++) {
      const x = Math.random() * S
      g.strokeStyle = `rgba(${Math.random() < 0.6 ? '90,10,8' : '220,190,90'},${0.15 + Math.random() * 0.25})`
      g.lineWidth = 1 + Math.random() * 2
      g.beginPath(); g.moveTo(x, Math.random() * S * 0.3); g.lineTo(x + (Math.random() - 0.5) * 6, S * (0.5 + Math.random() * 0.5)); g.stroke()
    }
    for (let i = 0; i < 180; i++) {   // lenticels
      g.fillStyle = 'rgba(240,220,160,0.55)'
      g.fillRect(Math.random() * S, Math.random() * S, 1.5, 1.5)
    }
  })
  const appleProfile: THREE.Vector2[] = []
  for (let i = 0; i <= 24; i++) {
    const t = i / 24
    const a = t * Math.PI
    // Slightly wider at the shoulders, dimples at stem and base
    const r = Math.sin(a) * (1 + 0.12 * Math.sin(a * 0.9)) * 0.039
    const y = (1 - Math.cos(a)) * 0.5 * 0.072 - Math.sin(a * 2) * 0.004
    appleProfile.push(new THREE.Vector2(r, y))
  }
  appleProfile[0].x = 0.001; appleProfile[24].x = 0.001
  appleProfile[24].y -= 0.008   // stem well
  appleProfile[0].y += 0.004    // base dimple
  const apple = new THREE.LatheGeometry(appleProfile, 28)
  const stemCurve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0.063, 0), new THREE.Vector3(0.002, 0.075, 0), new THREE.Vector3(0.007, 0.083, 0))
  const stem = new THREE.TubeGeometry(stemCurve, 6, 0.0018, 6)
  const leafShape = new THREE.Shape()
  leafShape.moveTo(0, 0); leafShape.quadraticCurveTo(0.012, 0.008, 0.028, 0); leafShape.quadraticCurveTo(0.012, -0.008, 0, 0)
  const leaf = new THREE.ShapeGeometry(leafShape, 6).rotateX(-1.1).rotateY(0.6).translate(0.004, 0.077, 0)

  // ── Carrot: 16 cm, tapered with growth rings and leafy tops ───────────────
  const carrotTex = paintedTexture((g, S) => {
    g.fillStyle = '#d9661a'; g.fillRect(0, 0, S, S)
    for (let i = 0; i < 40; i++) {
      const y = Math.random() * S
      g.strokeStyle = `rgba(${Math.random() < 0.7 ? '150,60,10' : '240,150,70'},${0.25 + Math.random() * 0.3})`
      g.lineWidth = 1 + Math.random() * 2
      g.beginPath(); g.moveTo(0, y); g.lineTo(S * (0.15 + Math.random() * 0.3), y + (Math.random() - 0.5) * 3); g.stroke()
    }
  })
  const carrotProfile: THREE.Vector2[] = []
  for (let i = 0; i <= 20; i++) {
    const t = i / 20
    const r = 0.017 * Math.pow(1 - t, 0.85) * (1 + 0.04 * Math.sin(t * 40)) + 0.0008
    carrotProfile.push(new THREE.Vector2(r, -t * 0.16))
  }
  carrotProfile.unshift(new THREE.Vector2(0.001, 0.002))
  const carrot = new THREE.LatheGeometry(carrotProfile, 18)
  carrot.rotateZ(Math.PI / 2).translate(0.075, 0.017, 0)   // lying down, root end +X
  const tops: THREE.BufferGeometry[] = []
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2
    const c = new THREE.CylinderGeometry(0.0008, 0.0015, 0.07, 4)
    c.translate(0, 0.035, 0).rotateZ(Math.PI / 2 + 0.25 * Math.cos(a)).rotateX(0.35 * Math.sin(a)).translate(0.076, 0.017, 0)
    tops.push(c)
    const l = new THREE.ShapeGeometry(leafShape, 4).scale(1.1, 1.6, 1).rotateY(Math.PI / 2).rotateZ(Math.PI / 2 + 0.3 * Math.cos(a)).translate(0.11 + 0.01 * i, 0.017 + 0.004 * Math.sin(a), 0.004 * Math.cos(a))
    tops.push(l)
  }

  // ── Acorn: 2.5 cm nut with a scaly cap ────────────────────────────────────
  // Egg-shaped nut: round under the cap, narrowing to a point at the bottom
  const nutProfile: THREE.Vector2[] = []
  for (let i = 0; i <= 16; i++) {
    const t = i / 16                       // 0 = bottom tip, 1 = top
    const r = 0.0095 * Math.pow(Math.sin(t * Math.PI * 0.5), 0.7) * (1 - 0.15 * t * t)
    nutProfile.push(new THREE.Vector2(Math.max(0.0006, r), t * 0.022))
  }
  const nut = new THREE.LatheGeometry(nutProfile, 16)
  const cap = new THREE.SphereGeometry(0.011, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(1, 0.6, 1).translate(0, 0.021, 0)
  const capStem = new THREE.CylinderGeometry(0.0012, 0.0015, 0.006, 5).translate(0, 0.0295, 0)
  const capTex = paintedTexture((g, S) => {
    g.fillStyle = '#6b5233'; g.fillRect(0, 0, S, S)
    for (let y = 0; y < S; y += 10) for (let x = (y / 10) % 2 ? 5 : 0; x < S; x += 10) {
      g.fillStyle = `rgba(${Math.random() < 0.5 ? '60,44,26' : '150,120,80'},0.8)`
      g.beginPath(); g.ellipse(x, y, 4, 3, 0, 0, 7); g.fill()
    }
  })

  _cache = {
    apple: {
      geos: [apple, stem, leaf],
      mats: [
        noLift(new THREE.MeshStandardMaterial({ map: appleTex, roughness: 0.32, metalness: 0 })),
        noLift(new THREE.MeshStandardMaterial({ color: '#4a3220', roughness: 0.9 })),
        noLift(new THREE.MeshStandardMaterial({ color: '#3f7a2a', roughness: 0.6, side: THREE.DoubleSide })),
      ],
    },
    carrot: {
      geos: [carrot, ...tops],
      mats: [
        noLift(new THREE.MeshStandardMaterial({ map: carrotTex, roughness: 0.55 })),
        ...tops.map(() => noLift(new THREE.MeshStandardMaterial({ color: '#3d7a24', roughness: 0.7, side: THREE.DoubleSide }))),
      ],
    },
    acorn: {
      geos: [nut, cap, capStem],
      mats: [
        noLift(new THREE.MeshStandardMaterial({ color: '#9a6a32', roughness: 0.28, metalness: 0.02 })),
        noLift(new THREE.MeshStandardMaterial({ map: capTex, roughness: 0.95 })),
        noLift(new THREE.MeshStandardMaterial({ color: '#5a4228', roughness: 0.9 })),
      ],
    },
  }
  return _cache
}

/** Shrinks toward its own base as it gets eaten (`left` 1 → 0). */
export function FoodMesh({ kind, left = 1 }: { kind: Food; left?: number }) {
  const { geos, mats } = useMemo(() => build()[kind], [kind])
  const s = Math.max(0.001, left)
  return (
    <group scale={[s, Math.max(0.001, 0.4 + 0.6 * s), s]}>
      {geos.map((g, i) => <mesh key={i} geometry={g} material={mats[i]} castShadow />)}
    </group>
  )
}
