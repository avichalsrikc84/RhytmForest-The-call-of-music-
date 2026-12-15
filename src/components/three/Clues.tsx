import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useStory, nextPage } from '../../world/story'
import { useMode } from '../../world/mode'
import { playerPos } from '../../world/shared'
import { getColliders, floorHeight, terrainHeight } from '../../world/layout'
import { pondBlocked } from '../../world/pondGround'
import { useNight } from '../../world/night'
import { useForestStore } from '../../store/useForestStore'
import { playPickup } from './footsteps'

/**
 * The next page of Meera's diary, lying where the last page said it would be:
 * an old, folded, handwritten sheet with a faint warm glow so you can spot it
 * after dark. Walk over it to read it.
 */

const REACH = 0.9

/** Old paper with faded handwriting, drawn once. */
const paperTex = (() => {
  const c = document.createElement('canvas')
  c.width = 256; c.height = 340
  const x = c.getContext('2d')!
  const g = x.createLinearGradient(0, 0, 256, 340)
  g.addColorStop(0, '#e9dcb8'); g.addColorStop(0.6, '#d9c79c'); g.addColorStop(1, '#bfa877')
  x.fillStyle = g; x.fillRect(0, 0, 256, 340)
  // Stains and a darker edge
  for (let i = 0; i < 26; i++) {
    x.fillStyle = `rgba(110, 80, 40, ${0.03 + Math.random() * 0.05})`
    x.beginPath(); x.arc(Math.random() * 256, Math.random() * 340, 8 + Math.random() * 40, 0, Math.PI * 2); x.fill()
  }
  x.strokeStyle = 'rgba(90, 60, 30, 0.35)'; x.lineWidth = 6; x.strokeRect(3, 3, 250, 334)
  // Lines of handwriting
  x.strokeStyle = 'rgba(40, 28, 20, 0.75)'; x.lineWidth = 1.6
  for (let y = 34; y < 320; y += 19) {
    let px = 20
    x.beginPath(); x.moveTo(px, y)
    while (px < 236 - Math.random() * 40) {
      px += 2 + Math.random() * 3
      x.lineTo(px, y + Math.sin(px * 0.9) * 2.2 + (Math.random() - 0.5) * 2)
    }
    x.stroke()
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
})()

/** A folded sheet: two panels meeting at a slight angle, lying on the ground. */
const paperGeo = (() => {
  const w = 0.21, h = 0.28
  const g = new THREE.PlaneGeometry(w, h, 2, 1)
  const pos = g.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i)
    // Raise the middle a touch: the fold
    pos.setZ(i, (1 - Math.abs(px) / (w / 2)) * 0.018)
  }
  g.computeVertexNormals()
  g.rotateX(-Math.PI / 2)
  g.translate(0, 0.006, 0)
  return g
})()

const paperMat = new THREE.MeshStandardMaterial({ map: paperTex, roughness: 0.9, side: THREE.DoubleSide, emissive: '#3a2a10', emissiveIntensity: 0.25 })
paperMat.userData.rfNoLift = true

const glowTex = (() => {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const x = c.getContext('2d')!
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, 'rgba(255,226,160,0.9)'); g.addColorStop(0.4, 'rgba(255,200,110,0.3)'); g.addColorStop(1, 'rgba(255,190,100,0)')
  x.fillStyle = g; x.fillRect(0, 0, 64, 64)
  return new THREE.CanvasTexture(c)
})()

/** A clear spot near where the page should be (not inside a trunk or a wall). */
function spotNear(x: number, z: number) {
  const free = (px: number, pz: number) => !pondBlocked(px, pz) && !getColliders().some((c) => Math.hypot(px - c.x, pz - c.z) < c.r + 0.35)
  if (free(x, z)) return { x, z }
  for (let r = 0.4; r < 3; r += 0.4) {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r
      if (free(px, pz)) return { x: px, z: pz }
    }
  }
  return { x, z }
}

export default function Clues() {
  const found = useStory((s) => s.found)
  const survived = useStory((s) => s.survived)
  const ended = useStory((s) => s.ended)
  const free = useMode((s) => s.mode === 'free')
  const page = useMemo(() => (free ? null : nextPage()), [found, survived, ended, free])  // eslint-disable-line react-hooks/exhaustive-deps
  const at = useMemo(() => (page ? spotNear(page.at.x, page.at.z) : null), [page])
  const glow = useRef<THREE.Sprite>(null)
  const light = useRef<THREE.PointLight>(null)
  const holder = useRef<THREE.Group>(null)
  const glowMat = useMemo(() => {
    const m = new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.6 })
    m.userData.rfNoLift = true
    return m
  }, [])

  useFrame((state) => {
    if (!page || !at) { if (light.current) light.current.intensity = 0; return }
    // (The pond's ground is only known once its scan has loaded: settle onto it then)
    const gy = terrainHeight(at.x, at.z) + floorHeight(at.x, at.z)
    if (holder.current && Math.abs(holder.current.position.y - gy) > 0.01) {
      holder.current.position.y = gy
      if (light.current) light.current.position.y = gy + 0.35
    }
    const t = state.clock.elapsedTime
    glowMat.opacity = 0.35 + 0.25 * Math.sin(t * 1.8)
    if (glow.current) glow.current.scale.setScalar(0.55 + 0.08 * Math.sin(t * 2.3))
    if (light.current) light.current.intensity = 0.35 + 0.15 * Math.sin(t * 1.8)
    // Picked up when you walk over it (not from bed, not while sitting)
    if (!useNight.getState().awake || useForestStore.getState().seated) return
    if (Math.hypot(at.x - playerPos.x, at.z - playerPos.z) < REACH) {
      playPickup()
      document.exitPointerLock?.()
      useStory.getState().collect(page.id)
    }
  })

  // (Down the pond's bank it lies on the scanned ground)
  const y = at ? terrainHeight(at.x, at.z) + floorHeight(at.x, at.z) : -50
  return (
    <>
      {/* The light is always in the scene (just dimmed to nothing between pages):
          adding or removing a light makes every shader rebuild, which hitches */}
      <pointLight ref={light} color="#ffcf80" intensity={page ? 0.4 : 0} distance={2.4} decay={2}
        position={at ? [at.x, y + 0.35, at.z] : [0, -50, 0]} />
      {page && at && (
        <group ref={holder} position={[at.x, y, at.z]}>
          <mesh geometry={paperGeo} material={paperMat} rotation={[0, (page.id * 1.37) % 6.28, 0]} receiveShadow />
          <sprite ref={glow} material={glowMat} position={[0, 0.12, 0]} />
        </group>
      )}
    </>
  )
}
