import { useInteract } from '../../world/interact'
import { cinematic } from '../../world/cinematic'
import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { useForestStore } from '../../store/useForestStore'
import type { BirdPhase } from '../../store/useForestStore'
import {
  getColliders, collidersNear, terrainHeight, SPAWN, WORLD_CENTER, WORLD_RADIUS, SEAT_XZ, SEAT_REACH, CAMPFIRE_XZ,
  floorHeight, inCabinPlot, SEATS, DOOR_BLOCKERS, ROCKER, CABIN, CABIN_INNER_FLOOR, CABIN_DOOR,
} from '../../world/layout'
import type { Seat, Collider } from '../../world/layout'
import { birdWorldPos, playerPos, playerLook, cabinDoor, rocker, animalBodies } from '../../world/shared'
import { useNight, night, BED, isIndoors } from '../../world/night'
import { currentHour, sleepUntil, clockRules } from '../../world/timeOfDay'
import { useDoor, DOOR_REACH } from '../../world/door'
import { nightSound } from './nightAudio'
import { playFootstep } from './footsteps'
import { useSettings } from '../../world/settings'
import { decorColliders, useCraft } from '../../world/crafting'
import { deepColliders } from '../../world/deepForest'
import { placeColliders } from './DeepPlaces'
import { pondPushOut, POND_XF } from '../../world/pondGround'

const _deep: { x: number; z: number; r: number }[] = []

/** Sitting up and getting off the day bed. */
const WAKE_SECONDS = 2.8
import {
  useSongTrees, playSongTree, MAX_SONG_TREES, SONG_TREE_REACH, SONG_TREE_RADIUS, treeGrowth,
} from '../../world/songTrees'

const PLANT_AHEAD = 2.4   // metres in front of the player

const EYE_HEIGHT    = 1.65
const WALK_SPEED    = 3.2
const RUN_SPEED     = 6.5
const MOUSE_SENS    = 0.0022
const PLAYER_RADIUS = 0.35

/** Bird is on the hand — player stands still and the mouse is freed for the UI. */
const NO_MOVE    = new Set<BirdPhase>(['on_hand', 'listening'])
/** Camera gently turns to follow the bird during these phases. */
const WATCH_BIRD = new Set<BirdPhase>(['flying_to_hand', 'flying_to_tree', 'perched', 'song_descending'])
/** The owl sits on the cabin roof listening to your request. */
const ROOF_LISTEN = new Set<BirdPhase>(['on_hand', 'listening'])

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
 * trees, the cabin and the campfire.
 */
/** Trunks near you this frame (a grid lookup, not all 700). */
const _nearPlayer: Collider[] = []

export default function PlayerController() {
  const camera = useThree((s) => s.camera)
  const gl     = useThree((s) => s.gl)

  const keys   = useRef<Record<string, boolean>>({})
  // You start on the day bed in the cabin (see the wake-up below)
  const yaw    = useRef(BED.stand.yaw)
  const pitch  = useRef(BED.stand.pitch)
  const pos    = useRef(new THREE.Vector3(BED.stand.x, 0, BED.stand.z))
  const vel    = useRef(new THREE.Vector3())
  const wish   = useRef(new THREE.Vector3())
  const step   = useRef(0)
  const sitBlend = useRef(0)     // 0 = standing where you are, 1 = sitting on the log
  const settle   = useRef(0)     // seconds left of the turn-to-face-the-fire ease
  const near     = useRef(false)
  const floorY   = useRef(CABIN_INNER_FLOOR)   // eased standing height (porch, step, cabin floor)
  const seatRef  = useRef<Seat>(SEATS[0])   // seat being used (kept while standing up, for the glide)
  const rockT    = useRef(0)     // rocking-chair motion clock
  const wakeP    = useRef(0)     // 0 lying on the day bed → 1 standing beside it
  const lastStep = useRef(0)     // which footstep was last played
  const wokeAt   = useRef(0)     // when you last got up (no falling straight back asleep)
  const respawnN = useRef(night.respawn)

  useEffect(() => {
    const canvas = gl.domElement
    camera.rotation.order = 'YXZ'
    // Dev-only handle for automated visual checks (removed from production builds)
    if (import.meta.env.DEV) {
      const w = window as unknown as Record<string, unknown>
      w.__rfPlayer = { pos: pos.current, yaw, pitch }
      w.__rfStore = useForestStore
    }

    const onClick = () => {
      if (document.pointerLockElement === canvas) return
      if (!useNight.getState().awake) return          // still on the day bed
      if (NO_MOVE.has(useForestStore.getState().birdPhase)) return
      try {
        // Chrome refuses a re-lock for ~1s after Esc; ignore that rejection.
        const r = canvas.requestPointerLock() as unknown as Promise<void> | undefined
        r?.catch?.(() => {})
      } catch { /* not supported */ }
    }
    const onMouse = (e: MouseEvent) => {
      if (document.pointerLockElement !== canvas) return
      if (cinematic.active) return            // (a scene is playing: you'll be looking where you were)
      const sens = MOUSE_SENS * useSettings.getState().mouseSens
      yaw.current  -= e.movementX * sens
      pitch.current = THREE.MathUtils.clamp(pitch.current - e.movementY * sens, -1.35, 1.35)
    }
    const onDown = (e: KeyboardEvent) => {
      if (isTyping() || cinematic.active) return
      keys.current[e.code] = true
      if (e.repeat) return
      // On the day bed: E or Space gets you up, nothing else does anything
      if (!useNight.getState().awake) {
        if (e.code === 'KeyE' || e.code === 'Space' || e.code === 'Enter') useNight.getState().wakeUp()
        return
      }
      if (e.code === 'KeyL') { toggleLock(); return }
      if (e.code === 'KeyP') { tryPlant(); return }
      if (e.code === 'KeyX') { tryUproot(); return }
      if (e.code !== 'KeyE') return
      const s = useForestStore.getState()
      const trees = useSongTrees.getState()
      // By the cabin door: E opens or closes it
      if (!s.seated && useDoor.getState().near && s.birdPhase === 'idle') { toggleDoor(); return }
      // By the day bed: sleep until evening, or through the night
      if (!s.seated && useDoor.getState().bed && s.birdPhase === 'idle') { goToSleep(); return }
      // Something to do here (fill your flask, feed the fire, search a trunk…)
      // (Checked again right now: you must still be in reach, and it must still be usable)
      const spot = useInteract.getState().near
      // (A seat right beside you wins over something further off: the stool by the hearth, say)
      const seatHere = s.nearSeat ? SEATS.find((x) => x.id === s.seatId) : undefined
      const seatCloser = !!seatHere && !!spot &&
        Math.hypot(playerPos.x - seatHere.x, playerPos.z - seatHere.z) < Math.hypot(playerPos.x - spot.x, playerPos.z - spot.z)
      if (!s.seated && spot && !seatCloser && s.birdPhase === 'idle' && Math.hypot(playerPos.x - spot.x, playerPos.z - spot.z) <= spot.r + 0.3 && spot.label()) {
        spot.act()
        useInteract.getState().set(null, null)
        return
      }
      if (!s.seated && !s.nearSeat && trees.nearId && s.birdPhase === 'idle') {
        const t = trees.trees.find((x) => x.id === trees.nearId)
        if (t) { playSongTree(t); trees.showToast(`Playing "${t.name}"`) }
        return
      }
      if (s.seated) {
        // Stand up beside the seat; the camera glides there from it
        const seat = seatRef.current
        pos.current.set(seat.stand.x, 0, seat.stand.z)
        vel.current.set(0, 0, 0)
        s.setSeated(false)
      } else if (s.nearSeat && s.birdPhase === 'idle') {
        seatRef.current = SEATS.find((x) => x.id === s.seatId) ?? SEATS[0]
        vel.current.set(0, 0, 0)
        settle.current = 1.6
        s.setSeated(true)
      }
    }
    /** E by the day bed: sleep until 8 PM (by day) or 7 AM (at night). */
    const goToSleep = () => {
      const say = useSongTrees.getState().showToast
      if (performance.now() - wokeAt.current < 4000) return
      if (night.active) { say('You can\'t sleep. Not with that thing out there.'); return }
      const h = currentHour()
      const evening = h >= 5 && h < 19.5
      // (Night mode: you sleep until the next night)
      const always = clockRules.alwaysNight
      sleepUntil(always ? 21.2 : evening ? 20 : 7)
      night.respawn++
      useNight.getState().sleep(always ? 'You slept the whole day away. It\'s night again. (Night mode is on in Settings.)'
        : evening ? 'You slept until evening. The light outside is fading…'
        : 'You slept through the night. Morning light is coming through the window.')
    }

    /** E by the door: open it, or close it if it's open (or pushed ajar). */
    const toggleDoor = () => {
      const say = useSongTrees.getState().showToast
      if (cabinDoor.locked) { say('The door is bolted. Press L to unbolt it.'); return }
      if (cabinDoor.want || cabinDoor.ajar > 0) { cabinDoor.want = false; cabinDoor.ajar = 0 }
      else cabinDoor.want = true
    }
    /** L by the door, from inside: slide the bolt (it closes the door first). */
    const toggleLock = () => {
      const say = useSongTrees.getState().showToast
      const d = useDoor.getState()
      if (!d.near || useForestStore.getState().seated) return
      if (!d.inside) { say('The bolt is on the inside of the door.'); return }
      cabinDoor.locked = !cabinDoor.locked
      if (cabinDoor.locked) { cabinDoor.want = false; cabinDoor.ajar = 0 }
      // A heavy iron bolt sliding home
      if (nightSound.ready()) nightSound.play('knock', 'door', { gain: 0.7, rate: cabinDoor.locked ? 0.55 : 0.75, offset: 0.05, dur: 0.3 })
      say(cabinDoor.locked ? 'Door bolted. Nothing gets in.' : 'Door unbolted')
    }

    /** Plant the song that's playing as a tree just in front of the player. */
    const tryPlant = () => {
      const s = useForestStore.getState()
      const st = useSongTrees.getState()
      if (s.seated || s.birdPhase !== 'idle') return
      const track = s.currentTrack
      if (!track) { st.showToast('Play a song first, then press P to plant it'); return }
      if (st.trees.length >= MAX_SONG_TREES) { st.showToast(`Your forest is full (${MAX_SONG_TREES} song trees). Press X by one to remove it.`); return }
      if (st.trees.some((t) => t.videoId === track.id)) { st.showToast(`"${track.name}" already has a tree`); return }

      const x = pos.current.x - Math.sin(yaw.current) * PLANT_AHEAD
      const z = pos.current.z - Math.cos(yaw.current) * PLANT_AHEAD
      const blocked =
        Math.hypot(x - WORLD_CENTER.x, z - WORLD_CENTER.z) > WORLD_RADIUS - 1 ||
        Math.hypot(x - SEAT_XZ.x, z - SEAT_XZ.z) < 1.4 ||
        Math.hypot(x - CAMPFIRE_XZ.x, z - CAMPFIRE_XZ.z) < 1.8 ||
        inCabinPlot(x, z, 0.6) ||
        getColliders().some((c) => Math.hypot(x - c.x, z - c.z) < c.r + 0.5) ||
        st.trees.some((t) => Math.hypot(x - t.x, z - t.z) < 1.5)
      if (blocked) { st.showToast('Not enough room here. Step into open ground and try again.'); return }

      st.plant({ x, z, videoId: track.id, name: track.name, artist: track.artist, thumb: track.albumArt })
      st.showToast(`Planted "${track.name}"`)
    }

    /** Remove the song tree the player is standing next to. */
    const tryUproot = () => {
      const st = useSongTrees.getState()
      if (useForestStore.getState().seated || !st.nearId) return
      const t = st.trees.find((x) => x.id === st.nearId)
      st.uproot(st.nearId)
      if (t) st.showToast(`Removed "${t.name}"`)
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
    const { birdPhase, seated, setNearSeat } = useForestStore.getState()
    const k = keys.current
    const ns = useNight.getState()

    // ── A scripted camera (the escape): it moves you; you only look ─────────
    // (A story cutscene moves the camera itself; you just stand still)
    if (cinematic.active && cinematic.hold) { vel.current.set(0, 0, 0); return }
    if (cinematic.active) {
      camera.position.set(cinematic.x, cinematic.y, cinematic.z)
      camera.rotation.set(cinematic.pitch, cinematic.yaw, cinematic.roll)
      pos.current.set(cinematic.x, 0, cinematic.z)
      vel.current.set(0, 0, 0)
      yaw.current = cinematic.yaw; pitch.current = cinematic.pitch
      playerPos.set(cinematic.x, cinematic.ground, cinematic.z)
      playerLook.yaw = cinematic.yaw
      return
    }

    // ── Back to the day bed (caught by the Challava) ────────────────────────
    if (night.respawn !== respawnN.current) {
      respawnN.current = night.respawn
      wakeP.current = 0
      vel.current.set(0, 0, 0)
      if (seated) useForestStore.getState().setSeated(false)
    }

    // ── Lying on the day bed, or sitting up and getting out of it ───────────
    if (!ns.awake) {
      if (ns.waking) wakeP.current = Math.min(1, wakeP.current + dt / WAKE_SECONDS)
      const w = wakeP.current
      const a = THREE.MathUtils.smoothstep(w, 0, 0.5)     // lie → sit up
      const b = THREE.MathUtils.smoothstep(w, 0.5, 1)     // sit → stand
      const L = BED.lie, S = BED.sit, T = BED.stand
      const x = THREE.MathUtils.lerp(THREE.MathUtils.lerp(L.x, S.x, a), T.x, b)
      const z = THREE.MathUtils.lerp(THREE.MathUtils.lerp(L.z, S.z, a), T.z, b)
      const eye = THREE.MathUtils.lerp(THREE.MathUtils.lerp(L.eye, S.eye, a), CABIN_INNER_FLOOR + EYE_HEIGHT, b)
      const lyaw = L.yaw + wrapAngle(S.yaw - L.yaw) * a
      const vyaw = lyaw + wrapAngle(T.yaw - lyaw) * b
      const vpitch = THREE.MathUtils.lerp(THREE.MathUtils.lerp(L.pitch, S.pitch, a), T.pitch, b)
      // Slow breathing while you lie there
      const breathe = Math.sin(performance.now() * 0.0009) * 0.01 * (1 - w)
      camera.position.set(x, eye + breathe, z)
      camera.rotation.set(vpitch, vyaw, 0)
      playerPos.set(x, CABIN_INNER_FLOOR, z)
      playerLook.yaw = vyaw
      if (w >= 1) {
        // On your feet: hand over to normal walking from here
        pos.current.set(T.x, 0, T.z)
        yaw.current = T.yaw
        pitch.current = T.pitch
        floorY.current = CABIN_INNER_FLOOR
        wokeAt.current = performance.now()
        ns.finishWake()
      }
      return
    }

    // ── Movement input, relative to where the player looks ──────────────────
    const fwd  = (k.KeyW || k.ArrowUp ? 1 : 0)    - (k.KeyS || k.ArrowDown ? 1 : 0)
    const side = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0)
    // (No walking while chanting or while the Challava has you)
    const canMove = !NO_MOVE.has(birdPhase) && !isTyping() && !seated && !ns.chanting && !ns.fluting && ns.phase !== 'caught' && ns.phase !== 'drag'
    // Being dragged by the legs: it pulls you along, wherever it goes
    if (night.drag >= 0) {
      pos.current.x += (night.dragX - pos.current.x) * (1 - Math.exp(-10 * dt))
      pos.current.z += (night.dragZ - pos.current.z) * (1 - Math.exp(-10 * dt))
      vel.current.set(0, 0, 0)
    }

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
    const pushOut = (c: Collider) => {
      const dx = p.x - c.x
      const dz = p.z - c.z
      const min = c.r + (c.pr ?? PLAYER_RADIUS)
      const d2 = dx * dx + dz * dz
      if (d2 < min * min && d2 > 1e-6) {
        const d = Math.sqrt(d2)
        p.x += (dx / d) * (min - d)
        p.z += (dz / d) * (min - d)
      }
    }
    // The cabin doorway is solid until the door has swung mostly open
    // (Being dragged out, nothing stops you: it pulls you through the doorway)
    const dragged = night.drag >= 0
    if (!dragged && cabinDoor.open < 0.55) for (const c of DOOR_BLOCKERS) pushOut(c)
    if (!dragged) for (const c of collidersNear(p.x, p.z, _nearPlayer)) if (!c.ao) pushOut(c)
    // Furniture you've put in the cabin is solid too
    for (const c of decorColliders()) pushOut({ ...c, pr: 0.18 })
    // Animals are solid: stopped at their body (a capsule from nose to tail)
    for (const b of animalBodies.values()) {
      const vx = p.x - b.x, vz = p.z - b.z
      const s = THREE.MathUtils.clamp(vx * b.fx + vz * b.fz, -b.halfLen, b.halfLen)
      const dx = p.x - (b.x + b.fx * s), dz = p.z - (b.z + b.fz * s)
      const min = b.halfW + 0.42
      const d2 = dx * dx + dz * dz
      if (d2 < min * min && d2 > 1e-8) {
        const d = Math.sqrt(d2)
        p.x += (dx / d) * (min - d)
        p.z += (dz / d) * (min - d)
      }
    }

    // Planted song trees are solid too
    const songTrees = useSongTrees.getState().trees
    for (const c of songTrees) {
      const dx = p.x - c.x
      const dz = p.z - c.z
      const min = SONG_TREE_RADIUS * treeGrowth(c) + PLAYER_RADIUS
      const d2 = dx * dx + dz * dz
      if (d2 < min * min && d2 > 1e-6) {
        const d = Math.sqrt(d2)
        p.x += (dx / d) * (min - d)
        p.z += (dz / d) * (min - d)
      }
    }

    // ── The forest never ends: no edge, and its trunks (and the deep-forest
    //    places' rocks and logs) are solid wherever you walk ────────────────
    if (Math.hypot(p.x - WORLD_CENTER.x, p.z - WORLD_CENTER.z) > WORLD_RADIUS - 8) {
      for (const c of deepColliders(p.x, p.z, _deep)) pushOut(c)
    }
    for (const c of placeColliders()) if (Math.abs(c.x - p.x) < 4 && Math.abs(c.z - p.z) < 4) pushOut(c)
    // The pond: you can walk down the bank, but not into the water or up a rock
    // face. You slide smoothly along their edge, like along a wall.
    if (!dragged && Math.abs(p.x - POND_XF.x) < 30 && Math.abs(p.z - POND_XF.z) < 30) {
      const q = pondPushOut(p.x, p.z, PLAYER_RADIUS)
      p.x = q.x; p.z = q.z
    }

    // ── Turn to watch the bird while it flies, and while it sits on the roof
    //    listening (not from inside the cabin: you'd only see the ceiling) ──
    if (WATCH_BIRD.has(birdPhase) || (ROOF_LISTEN.has(birdPhase) && !isIndoors(p.x, p.z))) {
      const dx = birdWorldPos.x - camera.position.x
      const dy = birdWorldPos.y - camera.position.y
      const dz = birdWorldPos.z - camera.position.z
      const flat = Math.hypot(dx, dz)
      // (Not when it's right overhead)
      if (flat > 2.5) {
        const a = 1 - Math.exp(-3 * dt)
        yaw.current   += wrapAngle(Math.atan2(-dx, -dz) - yaw.current) * a
        // While it listens, aim a little below it so it sits above the request panel
        const lift = ROOF_LISTEN.has(birdPhase) ? 0.34 : 0
        pitch.current += (THREE.MathUtils.clamp(Math.atan2(dy, flat) - lift, -1.2, 1.2) - pitch.current) * a
      }
    }

    // ── Sitting: glide onto the log and ease the view toward the fire ───────
    sitBlend.current += ((seated ? 1 : 0) - sitBlend.current) * (1 - Math.exp(-3.5 * dt))
    const sb = THREE.MathUtils.smoothstep(sitBlend.current, 0, 1)
    if (settle.current > 0) {
      settle.current -= dt
      const a = 1 - Math.exp(-3 * dt)
      yaw.current   += wrapAngle(seatRef.current.yaw - yaw.current) * a
      pitch.current += (seatRef.current.pitch - pitch.current) * a
    }

    // Rocking chair: a slow, easy rock while you sit in it (a touch livelier with the music)
    const seat = seatRef.current
    const inRocker = seat.id === 'rocker' ? sb : 0
    rockT.current += dt * (1.25 + useForestStore.getState().energy * 0.35)
    rocker.angle = Math.sin(rockT.current) * (0.055 + useForestStore.getState().energy * 0.02) * inRocker

    // ── Camera at eye height with a subtle walking head-bob ─────────────────
    const speed  = Math.hypot(vel.current.x, vel.current.z)
    const bobAmt = Math.min(1, speed / WALK_SPEED)
    step.current += speed * dt * 1.9
    // Step up onto the porch smoothly instead of popping
    const floorTarget = terrainHeight(p.x, p.z) + floorHeight(p.x, p.z)
    floorY.current += (floorTarget - floorY.current) * (1 - Math.exp(-14 * dt))
    const ground = floorY.current
    p.y = ground

    // A footstep each time the head-bob bottoms out (that's when the foot lands)
    const stepIdx = Math.floor((step.current * 2 - Math.PI * 1.5) / (Math.PI * 2))
    if (stepIdx !== lastStep.current) {
      lastStep.current = stepIdx
      if (speed > 0.6 && sb < 0.05 && useSettings.getState().footsteps) {
        playFootstep(floorHeight(p.x, p.z) > 0.1 ? 'wood' : 'leaves', speed > WALK_SPEED + 0.5)
      }
    }
    const bobY = Math.sin(step.current * 2) * 0.03 * bobAmt * (1 - sb)
    const bobX = Math.cos(step.current) * 0.02 * bobAmt * (1 - sb)
    // Slow breathing sway while seated
    const breathe = Math.sin(performance.now() * 0.0011) * 0.006 * sb
    // The rocker tilts about its runners, carrying the head forward and back
    const rockFwd = Math.sin(rocker.angle) * (seat.eye - CABIN.porch.top)
    const fx = Math.sin(ROCKER.rotY), fz = Math.cos(ROCKER.rotY)
    const cx = THREE.MathUtils.lerp(p.x, seat.x, sb) + fx * rockFwd
    const cz = THREE.MathUtils.lerp(p.z, seat.z, sb) + fz * rockFwd
    camera.position.set(
      cx + Math.cos(yaw.current) * bobX,
      THREE.MathUtils.lerp(ground + EYE_HEIGHT, seat.eye, sb) + bobY + breathe,
      cz - Math.sin(yaw.current) * bobX,
    )
    camera.rotation.set(pitch.current - rocker.angle * 0.8, yaw.current, 0)
    // Startled (the music dying, something hitting you): a quick jolt of the head
    if (cinematic.flinch > 0.001) {
      const f = cinematic.flinch
      const tt = performance.now() * 0.001
      camera.rotation.x += Math.sin(tt * 37) * 0.05 * f - 0.06 * f
      camera.rotation.z += Math.sin(tt * 29 + 1) * 0.04 * f
      camera.position.y -= 0.05 * f
      cinematic.flinch *= Math.exp(-3.2 * dt)
    }

    // ── Dragged out by the legs: on your back, pulled feet-first, bumping ──
    if (night.drag >= 0) {
      const t = night.drag
      const fall = THREE.MathUtils.smoothstep(t, 0, 0.35)
      camera.position.y = THREE.MathUtils.lerp(camera.position.y, ground + 0.28, fall)
      // You look along your body at it, hauling you by the ankles
      yaw.current += wrapAngle(night.dragYaw - yaw.current) * (1 - Math.exp(-8 * dt))
      pitch.current += (0.35 - pitch.current) * (1 - Math.exp(-6 * dt))
      const bump = Math.abs(Math.sin(t * 9)) * 0.05 + (Math.random() - 0.5) * 0.02
      camera.position.y += bump
      camera.rotation.set(pitch.current + Math.sin(t * 7) * 0.05, yaw.current, Math.sin(t * 3.3) * 0.18 * fall)
    }

    // ── Caught by the Chalawa: knocked flat, looking up at it as it feeds ────
    if (night.eat >= 0) {
      const t = night.eat
      const fall = THREE.MathUtils.smoothstep(t, 0, 0.45)
      // Down onto your back, a little to the side
      camera.position.y = THREE.MathUtils.lerp(camera.position.y, ground + 0.32, fall)
      // Turn to it, and look up at its face over you
      const want = Math.atan2(-(night.eatX - p.x), -(night.eatZ - p.z))
      yaw.current += wrapAngle(want - yaw.current) * (1 - Math.exp(-10 * dt))
      pitch.current += (0.95 - pitch.current) * (1 - Math.exp(-7 * dt))
      // Each bite jolts you; between them you shake
      let jolt = 0
      for (const bt of [0.75, 1.55, 2.3]) { const d = t - bt; if (d >= 0 && d < 0.35) jolt = Math.max(jolt, (1 - d / 0.35)) }
      const shake = (0.012 + jolt * 0.09) * (t < 3.2 ? 1 : 0)
      camera.position.x += (Math.random() - 0.5) * shake
      camera.position.y += (Math.random() - 0.5) * shake
      camera.rotation.set(pitch.current + (Math.random() - 0.5) * jolt * 0.12, yaw.current, 0.42 * fall + (Math.random() - 0.5) * jolt * 0.2)
    }
    playerPos.set(cx, ground, cz)
    playerLook.yaw = camera.rotation.y

    // ── Close enough to sit? Pick the nearest seat in reach ─────────────────
    let nearSeatId: Seat['id'] | null = null
    if (!seated) {
      let bestD = Infinity
      for (const st of SEATS) {
        if (st.needs && !Object.values(useCraft.getState().placed).includes(st.needs)) continue
        const d = Math.hypot(p.x - st.x, p.z - st.z)
        if (d < st.reach && d < bestD) { bestD = d; nearSeatId = st.id }
      }
    }
    // ── By the cabin door? (The door wins over a seat if it's closer) ───────
    const dDoor = Math.hypot(p.x - CABIN_DOOR.x, p.z - CABIN_DOOR.z)
    let doorNear = !seated && dDoor < DOOR_REACH
    if (doorNear && nearSeatId) {
      const st = SEATS.find((x) => x.id === nearSeatId)!
      if (Math.hypot(p.x - st.x, p.z - st.z) < dDoor) doorNear = false
      else nearSeatId = null
    }
    const du = useDoor.getState()
    const inside = p.x < CABIN_DOOR.x
    const doorOpen = cabinDoor.want || cabinDoor.ajar > 0
    const bedNear = !seated && !doorNear && Math.hypot(p.x - BED.stand.x, p.z - BED.stand.z) < 1.1
    if (du.near !== doorNear || du.bed !== bedNear || du.inside !== inside || du.open !== doorOpen || du.locked !== cabinDoor.locked) {
      du.set({ near: doorNear, bed: bedNear, inside, open: doorOpen, locked: cabinDoor.locked })
    }

    const isNear = nearSeatId !== null
    if (nearSeatId && nearSeatId !== useForestStore.getState().seatId) useForestStore.getState().setSeatId(nearSeatId)
    if (isNear !== near.current) { near.current = isNear; setNearSeat(isNear) }

    // ── Standing next to a song tree? ───────────────────────────────────────
    let nearest: string | null = null
    let best = SONG_TREE_REACH
    if (!seated) {
      for (const t of songTrees) {
        const d = Math.hypot(p.x - t.x, p.z - t.z)
        if (d < best) { best = d; nearest = t.id }
      }
    }
    if (nearest !== useSongTrees.getState().nearId) useSongTrees.getState().setNearId(nearest)
  })

  return null
}
