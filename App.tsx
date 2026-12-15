import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { useForestStore } from '../../store/useForestStore'
import type { BirdPhase, Zone } from '../../store/useForestStore'
import {
  getColliders, terrainHeight, SPAWN, WORLD_CENTER, WORLD_RADIUS, SEAT_XZ, SEAT_REACH,
} from '../../world/layout'
import { birdWorldPos, playerPos } from '../../world/shared'
import { ZONES } from './ZoneMarkers'

const EYE_HEIGHT    = 1.65
const WALK_SPEED    = 3.2
const RUN_SPEED     = 6.5
const MOUSE_SENS    = 0.0022
const PLAYER_RADIUS = 0.35
const ZONE_RADIUS   = 1.4
const SEAT_EYE      = 1.08    // log top (~0.34 m) + seated eye height
const SEAT_PITCH    = -0.22   // looking slightly down into the fire

/** Bird is on the hand — player stands still and the mouse is freed for the UI. */
const NO_MOVE    = new Set<BirdPhase>(['on_hand', 'listening'])
/** Camera gently turns to follow the bird during these phases. */
const WATCH_BIRD = new Set<BirdPhase>(['flying_to_hand', 'flying_to_tree', 'perched', 'song_descending'])

function isTyping() {
  const a = document.activeElement
  return a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement
}

function wrapAngle(a: number) {
  return Math.atan2(Math.sin(a), Math.cos(a))
}

/**
 * First-person explorer: click to capture the mouse, WASD / arrows to walk,
 * Shift to run, Esc to free the mouse. Walks on the terrain, collides with
 * trees, and entering a zone ring switches the music.
 */
export default function PlayerController() {
  const camera = useThree((s) => s.camera)
  const gl     = useThree((s) => s.gl)

  const keys   = useRef<Record<string, boolean>>({})
  const yaw    = useRef(SPAWN.yaw)
  const pitch  = useRef(-0.05)
  const pos    = useRef(new THREE.Vector3(SPAWN.x, 0, SPAWN.z))
  const vel    = useRef(new THREE.Vector3())
  const wish   = useRef(new THREE.Vector3())
  const step   = useRef(0)
  const inZone = useRef<string | null>(null)
  const sitBlend = useRef(0)     // 0 = standing where you are, 1 = sitting on the log
  const settle   = useRef(0)     // seconds left of the turn-to-face-the-fire ease
  const near     = useRef(false)

  useEffect(() => {
    const canvas = gl.domElement
    camera.rotation.order = 'YXZ'

    const onClick = () => {
      if (document.pointerLockElement === canvas) return
      if (NO_MOVE.has(useForestStore.getState().birdPhase)) return
      try {
        // Chrome refuses a re-lock for ~1s after Esc; ignore that rejection.
        const r = canvas.requestPointerLock() as unknown as Promise<void> | undefined
        r?.catch?.(() => {})
      } catch { /* not supported */ }
    }
    const onMouse = (e: MouseEvent) => {
      if (document.pointerLockElement !== canvas) return
      yaw.current  -= e.movementX * MOUSE_SENS
      pitch.current = THREE.MathUtils.clamp(pitch.current - e.movementY * MOUSE_SENS, -1.35, 1.35)
    }
    const onDown = (e: KeyboardEvent) => {
      if (isTyping()) return
      keys.current[e.code] = true
      if (e.code !== 'KeyE' || e.repeat) return
      const s = useForestStore.getState()
      if (s.seated) {
        // Stand up just behind the log; the camera glides there from the seat
        pos.current.set(SEAT_XZ.x, 0, SEAT_XZ.z + 0.8)
        vel.current.set(0, 0, 0)
        s.setSeated(false)
      } else if (s.nearSeat && s.birdPhase === 'idle') {
        vel.current.set(0, 0, 0)
        settle.current = 1.6
        s.setSeated(true)
      }
    }
    const onUp   = (e: KeyboardEvent) => { keys.current[e.code] = false }
    const clear  = () => { keys.current = {} }

    canvas.addEventListener('click', onClick)
    document.addEventListener('mousemove', onMouse)
    window.addEventListener('keydown', onDown)
    window.addEventListener('keyup', onUp)
    window.addEventListener('blur', clear)
    return () => {
      canvas.removeEventListener('click', onClick)
      document.removeEventListener('mousemove', onMouse)
      window.removeEventListener('keydown', onDown)
      window.removeEventListener('keyup', onUp)
      window.removeEventListener('blur', clear)
    }
  }, [camera, gl])

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const { birdPhase, currentZone, setZone, seated, setNearSeat } = useForestStore.getState()
    const k = keys.current

    // ── Movement input, relative to where the player looks ──────────────────
    const fwd  = (k.KeyW || k.ArrowUp ? 1 : 0)    - (k.KeyS || k.ArrowDown ? 1 : 0)
    const side = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0)
    const canMove = !NO_MOVE.has(birdPhase) && !isTyping() && !seated

    const w = wish.current.set(0, 0, 0)
    if (canMove && (fwd || side)) {
      const sin = Math.sin(yaw.current)
      const cos = Math.cos(yaw.current)
      // forward = (-sin, 0, -cos), right = (cos, 0, -sin)
      w.set(side * cos - fwd * sin, 0, -side * sin - fwd * cos).normalize()
      w.multiplyScalar(k.ShiftLeft || k.ShiftRight ? RUN_SPEED : WALK_SPEED)
    }
    vel.current.lerp(w, 1 - Math.exp(-10 * dt))

    const p = pos.current
    p.addScaledVector(vel.current, dt)

    // ── Collisions: push out of tree trunks, campfire, mystic tree ──────────
    for (const c of getColliders()) {
      const dx = p.x - c.x
      const dz = p.z - c.z
      const min = c.r + PLAYER_RADIUS
      const d2 = dx * dx + dz * dz
      if (d2 < min * min && d2 > 1e-6) {
        const d = Math.sqrt(d2)
        p.x += (dx / d) * (min - d)
        p.z += (dz / d) * (min - d)
      }
    }

    // ── Soft world edge ─────────────────────────────────────────────────────
    const ex = p.x - WORLD_CENTER.x
    const ez = p.z - WORLD_CENTER.z
    const ed = Math.hypot(ex, ez)
    if (ed > WORLD_RADIUS) {
      p.x = WORLD_CENTER.x + (ex / ed) * WORLD_RADIUS
      p.z = WORLD_CENTER.z + (ez / ed) * WORLD_RADIUS
    }

    // ── Turn to watch the bird while it flies ───────────────────────────────
    if (WATCH_BIRD.has(birdPhase)) {
      const dx = birdWorldPos.x - camera.position.x
      const dy = birdWorldPos.y - camera.position.y
      const dz = birdWorldPos.z - camera.position.z
      const flat = Math.hypot(dx, dz)
      // On the final approach to the hand, stop chasing it with the camera.
      if (birdPhase !== 'flying_to_hand' || flat > 2.5) {
        const a = 1 - Math.exp(-3 * dt)
        yaw.current   += wrapAngle(Math.atan2(-dx, -dz) - yaw.current) * a
        pitch.current += (THREE.MathUtils.clamp(Math.atan2(dy, flat), -1.2, 1.2) - pitch.current) * a
      }
    }

    // ── Sitting: glide onto the log and ease the view toward the fire ───────
    sitBlend.current += ((seated ? 1 : 0) - sitBlend.current) * (1 - Math.exp(-3.5 * dt))
    const sb = THREE.MathUtils.smoothstep(sitBlend.current, 0, 1)
    if (settle.current > 0) {
      settle.current -= dt
      const a = 1 - Math.exp(-3 * dt)
      yaw.current   += wrapAngle(0 - yaw.current) * a
      pitch.current += (SEAT_PITCH - pitch.current) * a
    }

    // ── Camera at eye height with a subtle walking head-bob ─────────────────
    const speed  = Math.hypot(vel.current.x, vel.current.z)
    const bobAmt = Math.min(1, speed / WALK_SPEED)
    step.current += speed * dt * 1.9
    const ground = terrainHeight(p.x, p.z)
    p.y = ground

    const bobY = Math.sin(step.current * 2) * 0.03 * bobAmt * (1 - sb)
    const bobX = Math.cos(step.current) * 0.02 * bobAmt * (1 - sb)
    // Slow breathing sway while seated
    const breathe = Math.sin(performance.now() * 0.0011) * 0.006 * sb
    const cx = THREE.MathUtils.lerp(p.x, SEAT_XZ.x, sb)
    const cz = THREE.MathUtils.lerp(p.z, SEAT_XZ.z, sb)
    camera.position.set(
      cx + Math.cos(yaw.current) * bobX,
      ground + THREE.MathUtils.lerp(EYE_HEIGHT, SEAT_EYE, sb) + bobY + breathe,
      cz - Math.sin(yaw.current) * bobX,
    )
    camera.rotation.set(pitch.current, yaw.current, 0)
    playerPos.set(cx, ground, cz)

    // ── Close enough to sit? (store only updates when it changes) ───────────
    const isNear = !seated && Math.hypot(p.x - SEAT_XZ.x, p.z - SEAT_XZ.z) < SEAT_REACH
    if (isNear !== near.current) { near.current = isNear; setNearSeat(isNear) }

    // ── Walk into a glowing ring to switch that zone's music ────────────────
    let hit: string | null = null
    for (const z of ZONES) {
      if (Math.hypot(p.x - z.position[0], p.z - z.position[2]) < ZONE_RADIUS) { hit = z.id; break }
    }
    if (hit !== inZone.current) {
      inZone.current = hit
      if (hit && hit !== currentZone) setZone(hit as Zone)
    }
  })

  return null
}
