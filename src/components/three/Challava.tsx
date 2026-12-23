import { playFirstNight, playChallava, cutscenePlaying } from '../../world/cutscene'
import { Suspense, useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { night, useNight, isIndoors, inMidnightWindow, isNightTime, nightKey, type NightPhase } from '../../world/night'
import { useSongTrees } from '../../world/songTrees'
import { CHALLAVA_URL } from '../../world/models'
import { ANIMAL_URLS } from '../../world/animals'
import { playerPos, cabinDoor } from '../../world/shared'
import { CABIN, CABIN_DOOR, CAMPFIRE_XZ, WORLD_CENTER, getColliders, collidersNear, floorHeight, type Collider } from '../../world/layout'
const _nearC: Collider[] = []
import { extendLoader, stripRootMotion } from './Animals'
import { warmObject } from './Performance'
import { nightSound } from './nightAudio'
import { mind, favouriteAnimal, type Lure } from './challavaMind'
import { useSettings } from '../../world/settings'
import { prepareFootsteps } from './footsteps'
import { useStory, isFinalNight, tricksForNight, nextPage, canRelease, type EndingId } from '../../world/story'
import { useCraft, WARDS, type Ward } from '../../world/crafting'
import { MYSTIC_TREE_XZ } from '../../world/layout'
import { gameClock } from '../../world/timeOfDay'
import { cinematic } from '../../world/cinematic'
import { isFree } from '../../world/mode'
import { useSurvival } from '../../world/survival'
import { difficulty } from '../../world/objectives'
import { useForestStore } from '../../store/useForestStore'
import { spatialSound, type Sfx } from './beastAudio'

/**
 * The Challava: a tall, thin thing that comes out of the forest after midnight.
 * Stay in the cabin and don't answer it. Step outside and the moon turns red;
 * it watches from the mist, vanishes, comes back closer, and then it runs.
 * Get back inside, or hold C to chant: it howls and flees deep into the forest.
 */

const EVENT_SECONDS = 6 * 60          // how long it tries before giving up (if you stay in)
const COOLDOWN_SECONDS = 40 * 60      // before it can come again in the same session
const HEIGHT = 2.6                    // metres, standing
const CHASE_MAX = 6.3                 // m/s (you run at 6.5)
const CATCH_DIST = 1.25
const CHANT_SECONDS = 3
/** The ritual at the Mystic Tree on the last night, and how near its roots you must stand. */
const RITUAL_SECONDS = 16
const ROOTS_R = 4.6
/** How long being eaten lasts before you wake on the day bed. */
const EAT_SECONDS = 6

type Mode = 'hidden' | 'stand' | 'walk' | 'knock' | 'run' | 'attack' | 'flee' | 'crouch' | 'leap'

/**
 * Where it waits when it chases you back inside: off the porch step, far
 * enough from the wall that its long arms never pass through the logs.
 */
const DOOR_STOP = { x: CABIN_DOOR.x + 3.1, z: CABIN_DOOR.z }
/** Where the disguise waits: by the campfire, facing the door. */
const FIRE_SPOT = { x: CAMPFIRE_XZ.x - 1.6, z: CAMPFIRE_XZ.z + 1.9 }
/** Your "friend" waiting just off the porch step, looking at the door. */
const STEP_SPOT = { x: CABIN_DOOR.x + 2.7, z: CABIN_DOOR.z - 0.9 }
/** Crouched on the ridge of the roof, facing the porch and the campfire. */
const ROOF_SPOT = { x: -3.3, y: 4.83, z: CABIN.z, yaw: Math.PI / 2 }   // front of the ridge, seen from the porch
/** How long the jump from the roof takes, and how far it can reach. */
const LEAP_TIME = 0.95
const LEAP_REACH = 1.7

/** Disguises it can take (none now). */
const DISGUISES: { file: string; label: string; height: number }[] = []   // (it no longer stands outside as an animal: a still animal by the fire looked like a bug)

// ── Shared state of the creature (read by the models) ───────────────────────
const C = {
  x: 30, z: -30, yaw: 0,
  /** Height of its feet when it's up on the roof or in the air (null = on the ground). */
  y: null as number | null,
  mode: 'hidden' as Mode,
  form: 'creature' as 'creature' | 'disguise',
  /** Which of your animals it's pretending to be. */
  dfile: '' as string,
  onRoof: false,
  vis: 0, visTarget: 0, fadeRate: 2,
  speed: 0,
  puff: 0, puffX: 0, puffZ: 0,       // a mist puff where it vanished / changed
}

// ── Director state ───────────────────────────────────────────────────────────
const D = {
  phase: 'none' as NightPhase,
  pt: 0,                // seconds in this phase
  endAt: 0,
  cooldownUntil: 0,
  lastNight: -99,       // the forest night it last came (once a night)
  lastLoaded: false,    // (read back from the save on the first frame)
  omenWind: false,      // the wind of the omen is blowing
  awakeSince: -1,
  lure: 'quiet' as Lure, lureT: 0, lureLen: 6, lastLure: '' as Lure | '',
  next: 0,              // next knock / whisper / scrape
  stalkN: 0, stalkMax: 3, stalkT: 0, stalkLen: 5,
  reveal: false,        // the disguise is about to turn
  revealT: 0,
  doorSeen: false,
  caughtT: 0,
  chant: 0,
  banishT: 0,
  calm: 0,
  handleT: 0,           // next time it tries the door handle
  msg: '', msgT: 0,     // a message that overrides the lure text for a moment
  // ── Its brain ──
  stage: 0,             // tricks tried tonight
  baited: 0,            // how much the current trick has drawn you in (0 = ignored)
  fakeUsed: false,      // the fake "it's gone" (once a night)
  fakeShown: false,
  prepared: false,      // sounds decoded ahead of time
  pvx: 0, pvz: 0, ppx: 0, ppz: 0,   // your walking velocity (for cutting you off)
  watched: 0,           // seconds you've been looking straight at it
  leapT: 0, leapFrom: { x: 0, y: 0, z: 0 }, leapTo: { x: 0, z: 0 },
  creak: 0,             // next creak on the roof
  manual: false,        // brought in with Ctrl+Shift+H (allowed even in relaxed mode)
  // ── The story ──
  nightNo: 1,           // which night this is (it learns a trick a night)
  final: false,         // the last night: go to the tree
  wards: [] as Ward[],  // protections laid out tonight
  ritual: 0,            // 0–1 progress of the ritual at the tree
  endingT: -1,          // the ending, playing
  warnedDoor: false,    // it found the door unbolted once: next time, it comes in
  dragFrom: { x: 0, z: 0 },
  endKind: 'binding' as EndingId,   // which ending is playing
  // ── The last night: it speaks with Meera's voice at the door ──
  meeraT: -1,           // seconds into it (−1 = not now)
  meeraDone: false,
  taken: false,         // you opened the door to it: this is the end
}
/** How long Meera's voice begs at the door. */
const MEERA_SECONDS = 24

const rnd = (a: number, b: number) => a + Math.random() * (b - a)
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const _fwd = new THREE.Vector3()

function setPhase(p: NightPhase) {
  D.phase = p
  D.pt = 0
  const s = useNight.getState()
  s.set({ phase: p })
}
const status = (text: string) => { if (useNight.getState().status !== text) useNight.getState().set({ status: text }) }

function vanish(rate = 3) {
  if (C.vis > 0.05) { C.puff = 1; C.puffX = C.x; C.puffZ = C.z }
  C.visTarget = 0; C.fadeRate = rate
}
/** Choose which animal to look like: the one you trust most, usually. */
function chooseDisguise() {
  const files = DISGUISES.map((d) => d.file)
  const fav = favouriteAnimal(files)
  C.dfile = fav && Math.random() < 0.75 ? fav : files[Math.floor(Math.random() * files.length)] ?? ''
  useNight.getState().set({ disguise: C.dfile || null })
}
function appear(x: number, z: number, form: 'creature' | 'disguise', mode: Mode, rate = 1.2) {
  C.x = x; C.z = z; C.y = null; C.onRoof = false; C.form = form; C.mode = mode
  C.yaw = Math.atan2(playerPos.x - x, playerPos.z - z)
  C.visTarget = 1; C.fadeRate = rate
  if (form === 'disguise' && !C.dfile) chooseDisguise()
}
/** Somewhere it can stand unseen: hidden, but its sounds come from here. */
function lurk(x: number, z: number, mode: Mode) {
  vanish(6)
  C.x = x; C.z = z; C.y = null; C.onRoof = false; C.mode = mode
}
/** Up on the ridge, crouched, watching the porch. */
function onRoof(visible: boolean) {
  C.x = ROOF_SPOT.x; C.z = ROOF_SPOT.z; C.y = ROOF_SPOT.y; C.yaw = ROOF_SPOT.yaw
  C.onRoof = true; C.form = 'creature'; C.mode = 'crouch'
  C.visTarget = visible ? 1 : 0; C.fadeRate = visible ? 1 : 6
  if (!visible) C.vis = 0
}

/** A point `dist` metres from you, in front (within the view) or behind. */
function aroundPlayer(camera: THREE.Camera, dist: number, behind: boolean) {
  camera.getWorldDirection(_fwd)
  let a = Math.atan2(_fwd.x, _fwd.z) + rnd(-0.75, 0.75) + (behind ? Math.PI : 0)
  for (let k = 0; k < 10; k++) {
    const x = playerPos.x + Math.sin(a) * dist, z = playerPos.z + Math.cos(a) * dist
    // Not inside the cabin, a trunk, or beyond the edge of the world
    const free = !nearCabin(x, z, 1.2) && !getColliders().some((c) => Math.hypot(x - c.x, z - c.z) < c.r + 0.6) &&
      Math.hypot(x - WORLD_CENTER.x, z - WORLD_CENTER.z) < 80
    if (free) return { x, z }
    a += 0.5
  }
  return { x: playerPos.x + Math.sin(a) * dist, z: playerPos.z + Math.cos(a) * dist }
}
const nearCabin = (x: number, z: number, pad: number) =>
  x > -8.0 - pad && x < -2.45 + pad && z > -0.6 - pad && z < 5.9 + pad

// ── Tricks while it hunts you outside ────────────────────────────────────────
// Between its appearances it plays with you: footsteps right behind you (then
// it's in front), an animal crying out off to one side (then it comes from
// the other), a shape running between the trees that's gone when you look,
// a branch snapping, a door creaking… or everything going quiet, as if it had
// left, until it's right behind you. It remembers which tricks made you turn
// and look, and uses those more.
type HuntTrick = 'steps' | 'mimic' | 'glimpse' | 'snap' | 'calm'
const TRICKS: HuntTrick[] = ['steps', 'mimic', 'glimpse', 'snap', 'calm']
const TRICK_KEY = 'rf.challava.tricks.v1'
const trickW: Record<HuntTrick, number> = (() => {
  const base = { steps: 1, mimic: 1, glimpse: 1, snap: 0.7, calm: 0.8 }
  try { return { ...base, ...JSON.parse(localStorage.getItem(TRICK_KEY) || '{}') } } catch { return base }
})()
const TR = { kind: null as HuntTrick | null, t: 0, len: 0, next: 5, x: 0, z: 0, looked: 0, last: '' as string }
/** Is the camera looking toward (x, z)? */
function lookingAt(camera: THREE.Camera, x: number, z: number, dot = 0.8) {
  camera.getWorldDirection(_fwd)
  const vx = x - camera.position.x, vz = z - camera.position.z
  return (_fwd.x * vx + _fwd.z * vz) / ((Math.hypot(vx, vz) || 1) * (Math.hypot(_fwd.x, _fwd.z) || 1)) > dot
}
/** Shows itself after a trick: in front of you, or behind, at `dist`. */
function trickAppear(x: number, z: number) {
  appear(x, z, 'creature', 'stand', 2.5)
  D.stalkT = 0; D.stalkLen = rnd(3, 5.5)
}
/** Runs the current trick (or starts one). True while a trick is playing (the usual stalking waits). */
function huntTrick(dt: number, camera: THREE.Camera): boolean {
  if (!TR.kind) {
    TR.next -= dt
    if (TR.next > 0 || C.vis > 0.02 || C.visTarget !== 0 || D.final || D.stalkN === 0) return false
    TR.next = rnd(9, 16) - difficulty() * 4
    // Weighted by what has worked on you before (never the same one twice running)
    const pool = TRICKS.filter((k) => k !== TR.last)
    let r = Math.random() * pool.reduce((s, k) => s + trickW[k], 0)
    const kind = pool.find((k) => (r -= trickW[k]) <= 0) ?? pool[0]
    TR.kind = kind; TR.last = kind; TR.t = 0; TR.looked = 0
    camera.getWorldDirection(_fwd)
    const face = Math.atan2(_fwd.x, _fwd.z)
    if (kind === 'steps') {
      // Right behind you, in the leaves
      TR.x = playerPos.x - Math.sin(face) * 3.2; TR.z = playerPos.z - Math.cos(face) * 3.2
      TR.len = 3.6
      spatialSound('steps', TR.x, 0.1, TR.z, { gain: 1.3, rate: 0.9 })
    } else if (kind === 'mimic') {
      // An animal you know, crying out off to one side
      const side = Math.random() < 0.5 ? -1 : 1
      TR.x = playerPos.x + Math.sin(face + side * 1.4) * 22; TR.z = playerPos.z + Math.cos(face + side * 1.4) * 22
      TR.len = 4.5
      const call: Sfx = (['owl', 'bark', 'squeal', 'howl'] as Sfx[])[Math.floor(Math.random() * 4)]
      spatialSound(call, TR.x, 1.5, TR.z, { gain: 1.2, rate: call === 'squeal' ? 1.6 : 1 })
      status('Something cries out in the trees… it sounded like one of your animals.')
    } else if (kind === 'glimpse') {
      // A shape running between the trunks, far off, crossing your view
      const p = aroundPlayer(camera, rnd(22, 28), false)
      TR.x = p.x; TR.z = p.z; TR.len = 2.6
      appear(p.x, p.z, 'creature', 'run', 3)
      C.yaw = face + (Math.random() < 0.5 ? Math.PI / 2 : -Math.PI / 2)
    } else if (kind === 'snap') {
      // A branch snapping close by; then the cabin door creaking, far away behind you
      const a = face + rnd(-2.5, 2.5)
      TR.x = playerPos.x + Math.sin(a) * 7; TR.z = playerPos.z + Math.cos(a) * 7
      TR.len = 3.5
      spatialSound('crack', TR.x, 0.4, TR.z, { gain: 1.3 })
    } else {
      // Everything goes quiet. The red drains from the sky. As if it had gone…
      TR.len = rnd(7, 11)
      status('It\'s gone quiet. The moon is pale again. Maybe it left…')
    }
    return true
  }
  TR.t += dt
  const k = TR.kind
  if ((k === 'steps' || k === 'mimic' || k === 'snap') && lookingAt(camera, TR.x, TR.z, 0.75)) TR.looked += dt
  if (k === 'steps' && TR.t > 1.8 && TR.t - dt <= 1.8) {
    // Closer…
    const ax = TR.x - playerPos.x, az = TR.z - playerPos.z, ad = Math.hypot(ax, az) || 1
    TR.x = playerPos.x + (ax / ad) * 1.6; TR.z = playerPos.z + (az / ad) * 1.6
    spatialSound('steps', TR.x, 0.1, TR.z, { gain: 1.5, rate: 1.05 })
  }
  if (k === 'snap' && TR.t > 1.3 && TR.t - dt <= 1.3) spatialSound('creak', CABIN_DOOR.x, 1.5, CABIN_DOOR.z, { gain: 0.9 })
  if (k === 'glimpse') {
    C.mode = 'run'
    C.x += Math.sin(C.yaw) * 5.5 * dt; C.z += Math.cos(C.yaw) * 5.5 * dt
    if (lookingAt(camera, C.x, C.z, 0.9)) TR.looked += dt
    if (TR.looked > 0.35 || TR.t > 2.2) vanish(5)
  }
  if (TR.t < TR.len) return true
  // ── The trick is over: it shows itself where you weren't looking ──
  const fooled = TR.looked > 0.3
  if (k === 'steps' || k === 'mimic') {
    // Opposite to where it drew your eyes
    const ax = playerPos.x - TR.x, az = playerPos.z - TR.z, ad = Math.hypot(ax, az) || 1
    const d = rnd(8, 11)
    trickAppear(playerPos.x + (ax / ad) * d, playerPos.z + (az / ad) * d)
  } else if (k === 'calm') {
    // Right behind you
    const p = aroundPlayer(camera, 3.8, true)
    appear(p.x, p.z, 'creature', 'stand', 6)
    nightSound.place('creature', p.x, 2, p.z)
    nightSound.play('scream', 'creature', { gain: 1.6, rate: 0.6 })
    setPhase('chase'); C.speed = 3.2
  }
  // It learns: what made you turn and look gets used more
  trickW[k] = THREE.MathUtils.clamp(trickW[k] * (k === 'calm' ? 1.05 : fooled ? 1.25 : 0.88), 0.3, 3)
  try { localStorage.setItem(TRICK_KEY, JSON.stringify(trickW)) } catch { /* full */ }
  TR.kind = null
  return false
}

function pickLure(): Lure {
  return mind.pick({
    last: D.lastLure, locked: cabinDoor.locked, canDisguise: DISGUISES.length > 0, fakeUsed: D.fakeUsed, stage: D.stage,
    // It learns one new trick each night (the last night, it uses everything)
    allowed: tricksForNight(D.final ? 9 : D.nightNo),
  })
}

/** Is this trick stopped by a protection you laid out tonight? */
function warded(l: Lure): Ward | null {
  if (l === 'knock' && D.wards.includes('iron')) return 'iron'
  if ((l === 'call' || l === 'owl') && D.wards.includes('sage')) return 'sage'
  return null
}
const WARD_TEXT: Record<Ward, string> = {
  iron: 'It reaches for the door… and hisses like water on hot coals. The iron holds.',
  sage: 'A voice starts to whisper… and chokes on the sage smoke. It fades away.',
  salt: 'Something tries the handle… then stops at the salt line. It backs away, breathing.',
  charm: '',
}

function startLure(l: Lure) {
  // How well did the last trick work? It remembers.
  if (D.stage > 0 && D.lastLure) { if (D.baited > 0) mind.baited(D.lastLure, D.baited); else mind.ignored(D.lastLure) }
  D.stage++
  D.baited = 0
  D.lure = l; D.lastLure = l; D.lureT = 0; D.next = rnd(0.5, 1.5); D.doorSeen = false; D.fakeShown = false
  D.lureLen = { knock: rnd(14, 22), call: rnd(12, 18), disguise: rnd(26, 36), scratch: rnd(10, 15), quiet: rnd(8, 14), roof: rnd(30, 45), owl: rnd(14, 20), fakeLeave: rnd(40, 55) }[l]
  vanish(4)
  C.y = null; C.onRoof = false
  // Your protections: it tries, fails, and has to think of something else
  const w = warded(l)
  if (w) {
    D.lure = 'quiet'; D.lureLen = rnd(6, 9)
    D.msg = WARD_TEXT[w]; D.msgT = 6
    nightSound.place('wall', CABIN_DOOR.x + 0.4, 1.4, CABIN_DOOR.z)
    nightSound.play('growl', 'wall', { gain: 1.1, rate: 1.4, dur: 1.4 })
    return
  }
  // Knocking: it's at the door, but you never see its body (it's pressed up against the wood)
  if (l === 'knock') lurk(CABIN_DOOR.x + 0.6, CABIN_DOOR.z, 'knock')
  if (l === 'disguise') {
    chooseDisguise()
    // Your friend, waiting just off the porch… or by the fire if it's being careful
    const spot = Math.random() < 0.6 ? STEP_SPOT : FIRE_SPOT
    appear(spot.x, spot.z, 'disguise', 'stand', 0.6)
    C.yaw = Math.atan2(CABIN_DOOR.x - spot.x, CABIN_DOOR.z - spot.z)
  }
  // Climbs up out of sight; you only hear it, then it sits on the ridge, waiting
  if (l === 'roof' || l === 'fakeLeave') { onRoof(false); D.creak = rnd(1, 2.5) }
  if (l === 'roof') {
    nightSound.place('wall', CABIN.x - CABIN.halfD - 0.4, 2.2, CABIN.z + rnd(-1.5, 1.5))
    nightSound.play('creak', 'wall', { gain: 1.4, rate: 0.42 })
  }
  if (l === 'fakeLeave') {
    // "Gives up": heavy steps walk away… then it quietly climbs back up
    D.fakeUsed = true
    nightSound.place('creature', CABIN.x + 14, 1.2, CABIN.z - 9)
    nightSound.play('growl', 'creature', { gain: 0.5, rate: 0.6, dur: 2.5 })
  }
}

/** What you notice from inside, for each trick. */
function lureText(l: Lure) {
  const d = DISGUISES.find((x) => x.file === C.dfile)
  const friend = d && favouriteAnimal([d.file]) ? `your friend the ${d.label}` : `a ${d?.label ?? 'deer'}`
  switch (l) {
    case 'knock': return 'Something is knocking at the door… don\'t open it.'
    case 'call': return 'A voice outside is whispering your name…'
    case 'disguise': return `${friend[0].toUpperCase()}${friend.slice(1)} is standing outside, staring at the door. It hasn't blinked.`
    case 'scratch': return 'Something is scraping along the walls…'
    case 'roof': return D.lureT < 6 ? 'Something heavy is climbing the back wall… now it\'s on the roof.' : 'The roof creaks… right above you.'
    case 'owl': return 'Your phoenix is singing from the roof… but your phoenix sleeps in the Mystic Tree.'
    case 'fakeLeave': return 'The knocking has stopped. Slow footsteps fade into the forest…'
    default: return 'It\'s quiet… too quiet. Stay inside.'
  }
}

/** The hour before it comes: the crickets stop, something far off screams, the wind gets up. */
function omenCues() {
  const a = Math.random() * Math.PI * 2
  spatialSound('howl', playerPos.x + Math.sin(a) * 90, 3, playerPos.z + Math.cos(a) * 90, { gain: 0.5, rate: 0.8 })
  window.setTimeout(() => spatialSound('crack', playerPos.x + Math.sin(a + 2) * 30, 1, playerPos.z + Math.cos(a + 2) * 30, { gain: 0.6 }), 4000)
  window.setTimeout(() => spatialSound('squeal', playerPos.x + Math.sin(a - 1.5) * 60, 1, playerPos.z + Math.cos(a - 1.5) * 60, { gain: 0.35, rate: 1.5 }), 9000)
  useSongTrees.getState().showToast('The crickets have stopped. Far off, something screams, and every animal in the forest is running.', true)
}
const LAST_KEY = 'rf.challava.last.v1'

export function startNight() {
  if (D.phase !== 'none' || !useNight.getState().awake || cinematic.active) return
  // Never by day, not even when asked for with Ctrl+Shift+H
  if (!isNightTime()) return
  // Bound for good at the end of the story (until you begin it again)
  if (useStory.getState().ended) return
  night.active = true
  D.endAt = performance.now() / 1000 + EVENT_SECONDS
  TR.kind = null; TR.next = 6
  // ── The music dies. Whatever you were playing stops mid-note, and you flinch ──
  const fs = useForestStore.getState()
  if (fs.isPlaying || fs.youtubeId) {
    fs.setIsPlaying(false)
    fs.setYoutubeId(null)
    cinematic.flinch = 1
    useSongTrees.getState().showToast('The music dies mid-note. The silence after it is very loud.', true)
  }
  D.stalkN = 0
  D.handleT = rnd(14, 22)
  D.msgT = 0
  D.stage = 0; D.baited = 0; D.lastLure = ''; D.fakeUsed = false; D.fakeShown = false
  C.y = null; C.onRoof = false; C.dfile = ''
  const before = mind.nights
  mind.newNight()
  setPhase('warning')
  nightSound.prepare()
  nightSound.play('thunder', 'flat', { gain: 0.9 })
  nightSound.play('scream', 'flat', { gain: 0.25, rate: 0.55 })
  // The very first night it comes: a cutscene of the clearing going silent
  if (before === 0) playFirstNight()
  // Which night is this, and is it the last one?
  D.nightNo = useStory.getState().survived + 1
  D.final = isFinalNight()
  D.ritual = 0; night.ritual = 0; night.release = 0; D.endingT = -1
  D.meeraT = -1; D.meeraDone = false; D.taken = false
  const flute = D.final && canRelease()
  useNight.getState().set({ canFlute: flute, fluting: false })
  // Lay out the protections you made by the fire
  D.wards = useCraft.getState().layWards()
  const laid = D.wards.length ? '\nYou lay out: ' + D.wards.map((w) => WARDS.find((x) => x.id === w)!.name.toLowerCase()).join(', ') + '.' : ''
  if (D.final) {
    useNight.getState().say(
      'The last night',
      'The moon is turning red. Tonight it ends.\nGo to the roots of the Mystic Tree and chant (hold C) until the tree answers. Don\'t stop, whatever it shows you.' +
      (flute ? '\nOr play Baba\'s flute there instead (hold F), and give it back its song.' : '') + laid,
      'danger')
    return
  }
  const remembers = before === 0 ? ''
    : mind.banished > mind.caught ? '\nIt has come before, and it remembers your chant. It will try something else.'
    : '\nIt has come before. It remembers what worked on you.'
  useNight.getState().say(
    `Challava is nearby · night ${D.nightNo}`,
    'Stay inside the cabin and bolt the door (L, by the door). Don\'t answer its call.\nIf it comes for you, run inside or hold C to chant.' + laid + remembers,
    'danger')
}

function endNight(safeText?: string) {
  night.active = false
  D.manual = false
  vanish(1)
  C.y = null; C.onRoof = false
  nightSound.hush()
  nightSound.chantStop(2)
  D.cooldownUntil = performance.now() / 1000 + COOLDOWN_SECONDS
  D.lastNight = nightKey()
  try { localStorage.setItem(LAST_KEY, String(D.lastNight)) } catch { /* full */ }
  TR.kind = null
  nightSound.fluteStop(2)
  setPhase('none')
  useNight.getState().set({ status: '', chanting: false, fluting: false, canFlute: false, chant: 0, disguise: null })
  night.ritual = 0
  night.release = 0
  night.eat = -1
  night.drag = -1
  D.warnedDoor = false
  D.meeraT = -1; D.taken = false
  if (safeText) {
    // You lived through it: the story moves on
    useStory.getState().surviveNight()
    const p = nextPage()
    useNight.getState().say('It\'s gone', safeText + (p ? '\nSomething has been left for you. ' + p.hint : ''), 'safe')
  }
}

function banish() {
  // The last night, an ordinary chant only drives it back for a moment
  if (D.final) {
    vanish(5)
    D.chant = 0
    useNight.getState().set({ chanting: false, chant: 0 })
    nightSound.chantStop(1)
    nightSound.play('howl', 'creature', { gain: 0.9, rate: 0.9, offset: 1, dur: 3 })
    D.msg = 'It reels back into the mist… but it\'s not gone. Only the tree can end this. Get to the roots!'
    D.msgT = 6
    setPhase('hunt'); D.stalkN = 0; D.stalkT = 0
    return
  }
  setPhase('banished')
  D.banishT = 0
  mind.noteBanished()
  C.y = null; C.onRoof = false
  useNight.getState().set({ chanting: false, chant: 1 })
  // Howls, then flees deep into the forest
  const hx = C.vis > 0.1 ? C.x : playerPos.x + 12, hz = C.vis > 0.1 ? C.z : playerPos.z - 12
  nightSound.place('creature', hx, 2.2, hz)
  nightSound.play('howl', 'creature', { gain: 1.2, rate: 0.72, offset: 1.5, dur: 7 })
  if (C.vis > 0.1) {
    C.mode = 'flee'; C.form = 'creature'; C.speed = 3
    const a = Math.atan2(C.x - playerPos.x, C.z - playerPos.z)
    C.yaw = a
  }
  status('The chant fills the night…')
}

/** It has you: it knocks you down, crouches over you, and eats. */
function catchPlayer() {
  setPhase('caught'); D.caughtT = 0; C.mode = 'attack'; C.y = null; C.onRoof = false
  mind.noteCaught()
  // It hurts you badly (you wake on the day bed, but weak)
  const sv = useSurvival.getState()
  sv.hurt(Math.min(30, Math.max(0, sv.health - 10)), 'caught by the Chalawa')
  D.ritual = 0
  // Right over you, facing you
  const a = Math.atan2(C.x - playerPos.x, C.z - playerPos.z)
  C.x = playerPos.x + Math.sin(a) * 1.05
  C.z = playerPos.z + Math.cos(a) * 1.05
  C.yaw = a + Math.PI
  C.form = 'creature'; C.vis = 1; C.visTarget = 1
  night.eat = 0; night.eatX = C.x; night.eatZ = C.z
  nightSound.play('scream', 'flat', { gain: 1.6, rate: 0.62 })
  nightSound.chantStop(0.2)
  nightSound.fluteStop(0.3)
  useNight.getState().set({ chanting: false, fluting: false, chant: 0 })
  document.exitPointerLock?.()
}

/**
 * The end of the story.
 *   binding: the tree answers your chant, and the Chalawa is torn into mist.
 *   release: it stops to listen to the flute, shrinks back into a man and walks away.
 */
function startEnding(kind: 'binding' | 'release') {
  setPhase('banished')
  D.endKind = kind
  D.endingT = 0
  D.banishT = 0
  useNight.getState().set({ chanting: false, fluting: false, chant: 1 })
  nightSound.chantStop(4)
  if (kind === 'binding') {
    nightSound.fluteStop(1)
    nightSound.place('creature', C.vis > 0.1 ? C.x : MYSTIC_TREE_XZ.x + 6, 2.2, C.vis > 0.1 ? C.z : MYSTIC_TREE_XZ.z)
    nightSound.play('scream', 'creature', { gain: 1.8, rate: 0.5 })
    nightSound.play('howl', 'creature', { gain: 1.4, rate: 0.6, offset: 1, dur: 8 })
    nightSound.play('thunder', 'flat', { gain: 1.2 })
    status('The tree answers…')
  } else {
    // The flute plays on a little while; it stands at the edge of the roots and listens
    const a = Math.atan2(playerPos.x - MYSTIC_TREE_XZ.x, playerPos.z - MYSTIC_TREE_XZ.z) + 0.6
    if (C.vis < 0.3) {
      C.x = MYSTIC_TREE_XZ.x + Math.sin(a) * (ROOTS_R + 2.4); C.z = MYSTIC_TREE_XZ.z + Math.cos(a) * (ROOTS_R + 2.4)
      C.form = 'creature'; C.y = null; C.onRoof = false
    }
    C.visTarget = 1; C.fadeRate = 1.5; C.mode = 'stand'; C.form = 'creature'
    nightSound.place('creature', C.x, 1.6, C.z)
    nightSound.play('growl', 'creature', { gain: 0.6, rate: 0.5, dur: 3 })
    status('It has stopped… it\'s listening.')
  }
}

/** Story over: clear the night and tell the ending. */
function endStory(kind: EndingId) {
  night.active = false
  night.ritual = 0
  night.release = 0
  night.eat = -1
  night.drag = -1
  nightSound.hush()
  nightSound.chantStop(1)
  nightSound.fluteStop(3)
  C.visTarget = 0; C.vis = 0; C.mode = 'hidden'; C.y = null; C.onRoof = false
  setPhase('none')
  D.endingT = -1; D.meeraT = -1; D.taken = false
  useNight.getState().set({ status: '', chanting: false, fluting: false, canFlute: false, chant: 0, disguise: null })
  useStory.getState().finish(kind)
}

/**
 * The door wasn't bolted. It bursts in, grabs you by the legs, and drags you
 * out across the floor and the porch, then feeds out in the dark.
 */
const DRAG_SECONDS = 4.2
const DRAG_TO = { x: CABIN_DOOR.x + 4.6, z: CABIN_DOOR.z + 0.4 }
function startDrag() {
  setPhase('drag')
  D.warnedDoor = false
  cabinDoor.want = true; cabinDoor.ajar = 0
  night.knock = 2.5
  D.dragFrom = { x: playerPos.x, z: playerPos.z }
  night.drag = 0
  // It's right there, at your feet
  C.form = 'creature'; C.vis = 1; C.visTarget = 1; C.mode = 'attack'
  C.x = playerPos.x + 0.9; C.z = playerPos.z
  C.yaw = Math.atan2(playerPos.x - C.x, playerPos.z - C.z)
  nightSound.play('knock', 'door', { gain: 2.2, rate: 0.55, offset: 0.2, dur: 0.7 })
  nightSound.play('scream', 'flat', { gain: 1.7, rate: 0.6 })
  nightSound.chantStop(0.2)
  nightSound.fluteStop(0.3)
  useNight.getState().set({ chanting: false, fluting: false, chant: 0 })
  document.exitPointerLock?.()
}

/** You stepped out while it was waiting on the roof above the door. */
function startPounce() {
  setPhase('pounce')
  onRoof(true)
  C.vis = Math.max(C.vis, 0.7); C.fadeRate = 8
  C.yaw = Math.atan2(playerPos.x - C.x, playerPos.z - C.z)
  D.leapT = -0.8                      // a moment to see it… and run
  nightSound.place('creature', C.x, (C.y ?? 0) + 1.5, C.z)
  nightSound.play('scream', 'creature', { gain: 1.6, rate: 0.58 })
}

// ── Steering for the creature ────────────────────────────────────────────────
function steerTo(tx: number, tz: number, speed: number, dt: number) {
  const dx = tx - C.x, dz = tz - C.z
  const d = Math.hypot(dx, dz)
  if (d < 1e-3) return 0
  const ax = dx / d, az = dz / d
  let sx = 0, sz = 0
  const look = 2.6
  for (const c of collidersNear(C.x, C.z, _nearC)) {
    const vx = c.x - C.x, vz = c.z - C.z
    if (Math.abs(vx) > look + c.r || Math.abs(vz) > look + c.r) continue
    const along = vx * ax + vz * az
    if (along <= 0 || along > look + c.r) continue
    const lat = -vx * az + vz * ax
    const clear = c.r + 0.55
    if (Math.abs(lat) >= clear) continue
    const w = ((clear - Math.abs(lat)) / clear) * (1 - along / (look + c.r)) * 2.2
    const side = lat >= 0 ? 1 : -1
    sx -= side * -az * w; sz -= side * ax * w
  }
  const want = Math.atan2(ax + sx, az + sz)
  C.yaw += wrap(want - C.yaw) * (1 - Math.exp(-7 * dt))
  const step = Math.min(d, speed * dt)
  C.x += Math.sin(C.yaw) * step
  C.z += Math.cos(C.yaw) * step
  // Never through a trunk or a wall, never into the cabin
  for (const c of collidersNear(C.x, C.z, _nearC)) {
    const ox = C.x - c.x, oz = C.z - c.z
    const min = c.r + 0.35
    const d2 = ox * ox + oz * oz
    if (d2 < min * min && d2 > 1e-6) { const k = Math.sqrt(d2); C.x += (ox / k) * (min - k); C.z += (oz / k) * (min - k) }
  }
  // (Far enough out that its long arms never reach through the logs)
  const X0 = CABIN.x - CABIN.halfD - 1.1, X1 = CABIN.x + CABIN.halfD + 1.3
  const Z0 = CABIN.z - CABIN.halfW - 1.1, Z1 = CABIN.z + CABIN.halfW + 1.1
  if (C.x > X0 && C.x < X1 && C.z > Z0 && C.z < Z1) {
    const pen = [C.x - X0, X1 - C.x, C.z - Z0, Z1 - C.z]
    const m = Math.min(...pen)
    if (m === pen[0]) C.x = X0; else if (m === pen[1]) C.x = X1; else if (m === pen[2]) C.z = Z0; else C.z = Z1
  }
  return d
}

// ── The director: runs the night, every frame ────────────────────────────────
function Director() {
  const camera = useThree((s) => s.camera)
  const gl = useThree((s) => s.gl)
  const scene0 = useThree((s) => s.scene)

  // Hold C to chant; Ctrl+Shift+H brings the Challava now (to try it out)
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.repeat) return
      const a = document.activeElement
      if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) return
      // (Works even in relaxed mode: you asked for it)
      if (e.code === 'KeyH' && e.ctrlKey && e.shiftKey) {
        e.preventDefault()
        if (!isNightTime()) { useSongTrees.getState().showToast('The Challava only walks at night. Come back after dark.'); return }
        startNight(); D.manual = true; return
      }
      if ((e.code !== 'KeyC' && e.code !== 'KeyF') || e.ctrlKey) return
      const p = D.phase
      const ns = useNight.getState()
      if (p === 'none' || p === 'caught' || p === 'banished' || p === 'leaving' || p === 'drag' || !ns.awake) return
      if (e.code === 'KeyF') {
        // Baba's flute: only the last night, only at the roots, only if you have it
        if (!ns.canFlute || ns.chanting) return
        if (Math.hypot(playerPos.x - MYSTIC_TREE_XZ.x, playerPos.z - MYSTIC_TREE_XZ.z) >= ROOTS_R) {
          D.msg = 'Play it at the roots of the Mystic Tree.'; D.msgT = 3
          return
        }
        ns.set({ fluting: true })
        nightSound.fluteStart()
        return
      }
      if (ns.fluting) return
      ns.set({ chanting: true })
      nightSound.chantStart()
    }
    const up = (e: KeyboardEvent) => {
      const s = useNight.getState()
      if (e.code === 'KeyF') {
        if (s.fluting && D.phase !== 'banished') { s.set({ fluting: false }); nightSound.fluteStop() }
        return
      }
      if (e.code !== 'KeyC') return
      if (s.chanting && D.phase !== 'banished') { s.set({ chanting: false, chant: 0 }); D.chant = 0; nightSound.chantStop() }
    }
    const blur = () => { up(new KeyboardEvent('keyup', { code: 'KeyC' })); up(new KeyboardEvent('keyup', { code: 'KeyF' })) }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__rfNight = { start: startNight, D, C, night, store: useNight, door: cabinDoor, gl, scene: scene0 }
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur) }
  }, [gl, scene0])

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    // (While a story cutscene plays it waits where it is, only fading into sight)
    if (cutscenePlaying()) { C.vis += (C.visTarget - C.vis) * (1 - Math.exp(-C.fadeRate * dt)); return }
    const now = performance.now() / 1000
    const ns = useNight.getState()
    const indoors = isIndoors(playerPos.x, playerPos.z)
    const dP = Math.hypot(C.x - playerPos.x, C.z - playerPos.z)
    D.pt += dt

    // Your velocity, so it can aim where you're going (teleports ignored)
    const ivx = (playerPos.x - D.ppx) / Math.max(dt, 1e-3), ivz = (playerPos.z - D.ppz) / Math.max(dt, 1e-3)
    D.ppx = playerPos.x; D.ppz = playerPos.z
    if (Math.hypot(ivx, ivz) < 9) {
      const kv = 1 - Math.exp(-6 * dt)
      D.pvx += (ivx - D.pvx) * kv; D.pvz += (ivz - D.pvz) * kv
    }

    // Is it time? After midnight, once you've been up a little while
    if (ns.awake) { if (D.awakeSince < 0) D.awakeSince = now } else D.awakeSince = -1
    // Get its sounds ready in a quiet moment, so nothing loads mid-scare
    // (Straight away, while "the forest is waking" still covers the screen)
    if (!D.prepared && nightSound.ready()) { nightSound.prepare(); prepareFootsteps(); D.prepared = true }
    // (Relaxed play in Settings: it never comes by itself, and leaves if it's here)
    const allowed = useSettings.getState().challava && !isFree()
    if (!allowed && D.phase !== 'none' && !D.manual) endNight()
    // Dawn: whatever it was doing, it's gone with the first light
    if (D.phase !== 'none' && D.phase !== 'caught' && !isNightTime()) endNight('Dawn breaks. The Challava has gone back into the dark.')
    // (Once a night, even if you reload: the night it last came is saved)
    if (!D.lastLoaded) { D.lastLoaded = true; try { const v = Number(localStorage.getItem(LAST_KEY)); if (isFinite(v) && localStorage.getItem(LAST_KEY) !== null) D.lastNight = v } catch { /* fresh */ } }
    if (allowed && D.phase === 'none' && ns.awake && now - D.awakeSince > 6 && D.lastNight !== nightKey() && inMidnightWindow() && !cinematic.active) startNight()
    // ── The omen: for the hour before it comes (on a night it will), the forest knows ──
    {
      const h = gameClock.hour
      const coming = allowed && D.phase === 'none' && D.lastNight !== nightKey() && !useStory.getState().ended && !cinematic.active && h >= 21.4 && h < 22.5
      const active = D.phase !== 'none' && D.phase !== 'banished' && D.phase !== 'leaving'
      const omenT = active ? 1 : coming ? Math.min(1, (h - 21.4) / 0.5) : 0
      if (coming && omenT > 0.2 && night.omen <= 0.2) omenCues()
      night.omen += (omenT - night.omen) * Math.min(1, dt * 0.6)
    }

    // ── Chanting ──
    // It grows harder to drive off night after night; the woodcutter's charm halves it
    const atRoots = Math.hypot(playerPos.x - MYSTIC_TREE_XZ.x, playerPos.z - MYSTIC_TREE_XZ.z) < ROOTS_R
    const chantSecs = (CHANT_SECONDS + Math.min(1.5, (D.nightNo - 1) * 0.25)) * (D.wards.includes('charm') ? 0.5 : 1)
    // (Walk away from the roots and the flute stops)
    if (ns.fluting && (!atRoots || D.phase === 'none')) { ns.set({ fluting: false }); nightSound.fluteStop() }
    if (D.final && atRoots && D.phase !== 'none' && D.phase !== 'banished' && D.phase !== 'caught' && D.phase !== 'drag') {
      // ── The ritual: chant at the roots until the tree answers, or play the flute ──
      const kind = ns.fluting ? 'release' : ns.chanting ? 'binding' : null
      if (kind && kind !== D.endKind) { D.endKind = kind; D.ritual = 0 }   // changed your mind: start again
      if (kind) {
        D.ritual = Math.min(1, D.ritual + dt / RITUAL_SECONDS * (D.wards.includes('charm') && kind === 'binding' ? 1.4 : 1))
        if (D.phase === 'lure' || D.phase === 'warning') { setPhase('hunt'); D.stalkN = 0; D.stalkT = 0 }
      } else D.ritual = Math.max(0, D.ritual - dt * 0.025)
      if (Math.abs(D.ritual - ns.chant) > 0.01) ns.set({ chant: D.ritual })
      if (D.ritual >= 1) startEnding(D.endKind === 'release' ? 'release' : 'binding')
    } else if (ns.chanting && (D.phase === 'hunt' || D.phase === 'chase' || D.phase === 'pounce')) {
      // (The chant drives it off when it's out there with you, not through the walls)
      D.chant = Math.min(1, D.chant + dt / chantSecs)
      if (Math.abs(D.chant - ns.chant) > 0.02) ns.set({ chant: D.chant })
      if (D.chant >= 1) banish()
    } else if (!ns.chanting) D.chant = 0
    night.ritual += (D.ritual - night.ritual) * (1 - Math.exp(-4 * dt))

    // ── Phases ──
    switch (D.phase) {
      case 'none': break

      case 'warning':
        status('Stay inside. Don\'t answer its call.')
        if (D.pt > 7) {
          if (indoors) { setPhase('lure'); startLure('quiet'); D.lureLen = 4 }
          else setPhase('hunt')
        }
        break

      case 'lure': {
        if (!ns.awake) { vanish(); break }                 // you're in bed: it waits
        if (!indoors) {
          // You stepped out. It worked. It remembers.
          mind.baited(D.lure, 1.2)
          mind.noteOutside()
          D.baited = 0
          if (C.onRoof) {
            // It was waiting right above the door
            startPounce()
            break
          }
          // A disguise turns on you; otherwise it hunts
          D.reveal = D.lure === 'disguise' && C.vis > 0.3
          D.revealT = 0
          if (!D.reveal) vanish(4)
          setPhase('hunt')
          D.stalkN = 0; D.stalkMax = Math.max(1, 2 + Math.floor(Math.random() * 2) - Math.round(difficulty())); D.stalkT = 0; D.stalkLen = rnd(3.5, 6)
          break
        }
        D.lureT += dt
        // ── The last night: it speaks with Meera's voice, right outside the door ──
        if (D.final && !D.meeraDone && D.meeraT < 0 && D.stage >= 2 && !cabinDoor.want && cabinDoor.open < 0.05) {
          D.meeraT = 0; D.meeraDone = true; D.next = 0.8
          D.lure = 'quiet'; D.lureT = 0; D.lureLen = MEERA_SECONDS + 6
          lurk(CABIN_DOOR.x + 0.6, CABIN_DOOR.z, 'knock')
        }
        if (D.meeraT >= 0) {
          D.meeraT += dt
          // You opened the door to it
          if (cabinDoor.want || cabinDoor.open > 0.25) {
            D.meeraT = -1; D.taken = true
            startDrag()
            break
          }
          D.next -= dt
          if (D.next <= 0) {
            // A girl's voice: soft knocks, and whispering close against the wood
            nightSound.place('wall', CABIN_DOOR.x + 0.35, 1.5, CABIN_DOOR.z + rnd(-0.3, 0.3))
            if (Math.random() < 0.35) { nightSound.play('knock', 'door', { gain: 0.55, rate: 1.25, offset: rnd(0, 2), dur: 0.9 }); night.knock = 0.5 }
            nightSound.play('whisper', 'wall', { gain: 2.3, rate: rnd(1.12, 1.25) })
            D.next = rnd(2.4, 3.8)
          }
          const t = D.meeraT
          status(t < 6 ? 'A voice at the door… it sounds like Meera.'
            : t < 12 ? '"Please… it\'s so cold out here. Let me in."'
            : t < 18 ? '"I found my way back. I\'m sorry I left you. Please open the door…"'
            : '"Why won\'t you open it? It\'s me…"   (Dadi\'s words: do not open the door.)')
          if (t > MEERA_SECONDS) {
            D.meeraT = -1
            D.msg = 'The voice stops in the middle of a word. Something heavy steps down off the porch.'; D.msgT = 5
            nightSound.play('growl', 'wall', { gain: 1.2, rate: 0.6, dur: 2 })
            startLure(pickLure())
          }
          break
        }
        // Drawn toward the door by the trick? (It notices, and learns.)
        const dDoor = Math.hypot(playerPos.x - CABIN_DOOR.x, playerPos.z - CABIN_DOOR.z)
        if (dDoor < 1.6) D.baited = Math.max(D.baited, 0.15)
        if (cabinDoor.open > 0.3) D.baited = Math.max(D.baited, 0.6)
        // When you come close to the door, it goes quiet… then knocks right in front of you
        if (D.lure === 'knock' && dDoor < 1.3 && D.next > 0.6 && Math.random() < dt * 0.6) D.next = 0.4
        // Every so often it tries the handle. Bolted: it rattles and holds.
        // Not bolted: the door creaks open a little by itself.
        D.handleT -= dt
        if (D.handleT <= 0 && !cabinDoor.want && cabinDoor.open < 0.05) {
          D.handleT = rnd(22, 38) * (useSurvival.getState().flags.shutters ? 1.4 : 1)   // (mended shutters keep it busier)
          nightSound.place('wall', CABIN_DOOR.x + 0.3, 1.0, CABIN_DOOR.z)
          if (D.wards.includes('salt')) {
            // It never even reaches the handle
            nightSound.play('growl', 'wall', { gain: 1, rate: 1.3, dur: 1.2 })
            D.msg = WARD_TEXT.salt
          } else if (cabinDoor.locked) {
            nightSound.play('knock', 'door', { gain: 1.1, rate: 1.35, offset: rnd(0, 2), dur: 0.9 })
            night.knock = 1.4
            D.msg = 'Something tries the handle… the bolt holds.'
          } else if (D.warnedDoor && !D.final) {
            // It warned you. The door is still unbolted… it comes in.
            startDrag()
            break
          } else {
            nightSound.play('creak', 'wall', { gain: 1.6, rate: 0.5 })
            cabinDoor.ajar = 0.2
            D.warnedDoor = true
            D.handleT = rnd(10, 14)          // it'll be back for the door, soon
            D.msg = 'The handle turned… the door creaked open! Close it (E) and BOLT it (L), now!'
          }
          D.msgT = 5
        }
        // Bolting it in time takes away its chance
        if (cabinDoor.locked) D.warnedDoor = false
        if (cabinDoor.ajar > 0 && !cabinDoor.want && D.msgT <= 0) { D.msg = 'The door is open a crack… close it (E) and bolt it (L)'; D.msgT = 0.5 }
        D.msgT -= dt
        // (After its fake "all clear", nothing gives it away… except the silence)
        const faking = D.lure === 'fakeLeave' && D.fakeShown
        status(D.msgT > 0 ? D.msg : faking ? '' : D.final ? lureText(D.lure) + '  Tonight it ends: go to the Mystic Tree.'
          : lureText(D.lure) + (cabinDoor.locked || D.lure === 'fakeLeave' ? '' : '  (Bolt the door: L)'))
        if (D.lure === 'knock') {
          // Opening the door: nothing's there… because it's gone straight up onto the roof
          if (cabinDoor.open > 0.2 && !D.doorSeen) {
            D.doorSeen = true; D.lure = 'quiet'; D.lureLen = D.lureT + rnd(10, 16)
            onRoof(false)
            nightSound.place('wall', CABIN_DOOR.x, 3.6, CABIN_DOOR.z)
            nightSound.play('creak', 'wall', { gain: 0.9, rate: 0.5 })
          }
          D.next -= dt
          if (D.next <= 0 && !D.doorSeen) {
            const loud = Math.random() < 0.25
            nightSound.play('knock', 'door', { gain: loud ? 1.5 : 1.0, rate: rnd(0.85, 1.05), offset: rnd(0, 2), dur: rnd(1.4, 2.6) })
            night.knock = loud ? 1.6 : 1
            D.next = rnd(2.8, 5.5)
          }
        } else if (D.lure === 'call') {
          D.next -= dt
          if (D.next <= 0) {
            const a = Math.random() * Math.PI * 2, r = rnd(5, 9)
            nightSound.place('creature', CABIN.x + Math.cos(a) * r, 1.6, CABIN.z + Math.sin(a) * r)
            nightSound.play('whisper', 'creature', { gain: 2.2, rate: rnd(0.78, 0.92) })
            D.next = rnd(3.2, 5.5)
          }
        } else if (D.lure === 'scratch') {
          D.next -= dt
          if (D.next <= 0) {
            // Along one of the walls, from the outside
            const side = Math.floor(Math.random() * 3)
            const wx = side === 0 ? CABIN.x - CABIN.halfD - 0.3 : CABIN.x + rnd(-1.4, 1.4)
            const wz = side === 1 ? CABIN.z - CABIN.halfW - 0.3 : side === 2 ? CABIN.z + CABIN.halfW + 0.3 : CABIN.z + rnd(-2, 2)
            nightSound.place('wall', wx, 1.1, wz)
            nightSound.play('creak', 'wall', { gain: 1.3, rate: rnd(0.45, 0.7) })
            if (Math.random() < 0.4) nightSound.play('knock', 'wall', { gain: 0.6, rate: 0.6, offset: rnd(0, 2), dur: 0.7 })
            D.next = rnd(1.4, 3)
          }
        } else if (D.lure === 'disguise') {
          // Stands far too still; slowly turns to follow you past the windows
          C.yaw += wrap(Math.atan2(playerPos.x - C.x, playerPos.z - C.z) - C.yaw) * (1 - Math.exp(-0.4 * dt))
          // Now and then it makes the animal's call… just slightly wrong
          D.next -= dt
          if (D.next <= 0) {
            nightSound.place('creature', C.x, 1.2, C.z)
            nightSound.play('whisper', 'creature', { gain: 1.6, rate: rnd(0.55, 0.65) })
            D.next = rnd(6, 10)
          }
        } else if (D.lure === 'roof' || (D.lure === 'quiet' && C.onRoof)) {
          // Slow, heavy creaks right over your head, moving toward the door
          D.creak -= dt
          if (D.creak <= 0) {
            nightSound.place('wall', THREE.MathUtils.lerp(CABIN.x - 1.2, CABIN_DOOR.x, Math.min(1, D.lureT / 20)), 4.3, CABIN.z + rnd(-0.6, 0.6))
            nightSound.play('creak', 'wall', { gain: 1.1, rate: rnd(0.32, 0.5) })
            D.creak = rnd(2.5, 6)
          }
        } else if (D.lure === 'owl') {
          // It copies your owl's call, from up on the roof, to make you come out and look
          D.next -= dt
          if (D.next <= 0) {
            nightSound.place('creature', ROOF_SPOT.x + 1.6, 5, CABIN.z + rnd(-1, 1))
            nightSound.play('owl', 'creature', { gain: 1.3, rate: rnd(0.86, 0.94), offset: rnd(0, 8), dur: rnd(2.2, 3.5) })
            D.next = rnd(4, 7)
          }
          if (!C.onRoof) onRoof(false)
        } else if (D.lure === 'fakeLeave') {
          // Pretends to give up… and later the "all clear" appears. But the
          // forest stays silent: no crickets, no owl. It's on the roof.
          if (!D.fakeShown && D.lureT > rnd(9, 13)) {
            D.fakeShown = true
            useNight.getState().say('It\'s gone', 'The Challava is gone. You can step outside safely.', 'safe')
          }
        }
        // Gave up? Only once you've stayed in for the whole night
        if (now > D.endAt) { setPhase('leaving'); vanish(1); break }
        if (D.lureT > D.lureLen) startLure(pickLure())
        break
      }

      case 'hunt': {
        D.msgT -= dt
        status(D.msgT > 0 ? D.msg : D.final
          ? (atRoots ? (ns.fluting ? 'Keep playing… somewhere in the mist, something is listening.' : ns.chanting ? 'Keep chanting… the tree is listening.'
            : ns.canFlute ? 'You\'re at the roots. Hold C to chant, or hold F to play Baba\'s flute.' : 'You\'re at the roots. Hold C and chant!')
            : 'The moon is red. Go to the roots of the Mystic Tree and chant.')
          : 'The moon is red. RUN back inside — or hold C to chant.')
        if (indoors) { vanish(5); setPhase('lure'); startLure('quiet'); D.lureLen = rnd(6, 10); break }
        if (D.reveal) {
          // The "animal" by the fire turns its head… and changes
          D.revealT += dt
          C.yaw += wrap(Math.atan2(playerPos.x - C.x, playerPos.z - C.z) - C.yaw) * (1 - Math.exp(-3 * dt))
          if (D.revealT > 1.6 && C.form === 'disguise') {
            C.puff = 1; C.puffX = C.x; C.puffZ = C.z
            C.form = 'creature'; C.mode = 'stand'
            nightSound.place('creature', C.x, 2, C.z)
            nightSound.play('scream', 'creature', { gain: 1.4, rate: 0.62 })
          }
          if (D.revealT > 2.6) { D.reveal = false; setPhase('chase'); C.speed = 2.5 }
          break
        }
        // Between appearances it plays tricks on you
        if (huntTrick(dt, camera)) break
        // Watches you from the mist; vanishes and comes back closer
        D.stalkT += dt
        if (C.vis < 0.02 && C.visTarget === 0 && D.pt > 0.8 && D.stalkT > 0.6) {
          const dist = D.stalkN === 0 ? rnd(16, 21) : rnd(8, 13)
          // (Beaten by the chant before, it comes from behind more often)
          const behind = D.stalkN > 0 && Math.random() < 0.3 + Math.min(3, mind.banished) * 0.15
          const p = aroundPlayer(camera, dist, behind)
          // Sometimes it comes back as something else
          const asAnimal = D.stalkN > 0 && DISGUISES.length > 0 && Math.random() < 0.3
          if (asAnimal) chooseDisguise()
          appear(p.x, p.z, asAnimal ? 'disguise' : 'creature', 'stand', D.stalkN === 0 ? 0.8 : 2.5)
          // The first time ever it shows itself: a cutscene, close on it
          if (D.stalkN === 0 && !asAnimal) playChallava(p.x, p.z, HEIGHT)
          if (D.stalkN > 0 && !asAnimal) { nightSound.place('creature', p.x, 2, p.z); nightSound.play('growl', 'creature', { gain: 1.4, rate: 0.5, dur: 3 }) }
          D.stalkT = 0; D.stalkLen = rnd(3.5, 6.5)
        }
        if (C.vis > 0.5) {
          // It only moves when you're not looking at it. Stare it down and it
          // melts away… to come back somewhere you aren't looking.
          camera.getWorldDirection(_fwd)
          const vx = C.x - camera.position.x, vz = C.z - camera.position.z
          const looking = (_fwd.x * vx + _fwd.z * vz) / ((Math.hypot(vx, vz) || 1) * (Math.hypot(_fwd.x, _fwd.z) || 1)) > 0.88
          if (looking) {
            D.watched += dt
            C.mode = 'stand'
            C.yaw += wrap(Math.atan2(playerPos.x - C.x, playerPos.z - C.z) - C.yaw) * (1 - Math.exp(-2 * dt))
            if (D.watched > 3.5 && C.visTarget === 1) { vanish(2.5); D.watched = 0; D.stalkT = 0 }
          } else {
            D.watched = 0
            C.mode = 'walk'
            steerTo(playerPos.x, playerPos.z, 2.4, dt)
            D.stalkT -= dt * 0.6            // it takes its time while you can't see it
          }
        }
        if (C.visTarget === 1 && D.stalkT > D.stalkLen) {
          D.stalkN++
          if (D.stalkN > D.stalkMax || dP < 7) {
            // Enough watching
            if (C.form === 'disguise') { C.puff = 1; C.puffX = C.x; C.puffZ = C.z; C.form = 'creature' }
            nightSound.place('creature', C.x, 2, C.z)
            nightSound.play('scream', 'creature', { gain: 1.5, rate: 0.6 })
            setPhase('chase'); C.speed = 2.5
          } else { vanish(3.5); D.stalkT = 0 }
        }
        if (C.visTarget === 1 && dP < 5.5) { setPhase('chase'); C.speed = 3; C.form = 'creature' }
        break
      }

      case 'chase': {
        status(D.msgT > 0 ? D.msg : D.final
          ? (atRoots ? (ns.fluting ? 'Keep playing. It can\'t cross the roots… it\'s slowing down.' : ns.chanting ? 'Keep chanting. It can\'t cross the roots while you chant!'
            : ns.canFlute ? 'CHANT (hold C) or PLAY the flute (hold F)!' : 'CHANT! Hold C!') : 'RUN to the Mystic Tree!')
          : 'RUN to the cabin — or hold C to chant!')
        D.msgT -= dt
        C.mode = 'run'; C.form = 'creature'; C.visTarget = 1; C.fadeRate = 4
        // The last night: while you chant at the roots it circles, but can't reach you
        if (D.final && atRoots && (ns.chanting || ns.fluting)) {
          const a = Math.atan2(C.x - MYSTIC_TREE_XZ.x, C.z - MYSTIC_TREE_XZ.z) + dt * 0.5
          steerTo(MYSTIC_TREE_XZ.x + Math.sin(a) * (ROOTS_R + 1.6), MYSTIC_TREE_XZ.z + Math.cos(a) * (ROOTS_R + 1.6), 4.5, dt)
          const r = Math.hypot(C.x - MYSTIC_TREE_XZ.x, C.z - MYSTIC_TREE_XZ.z)
          if (r < ROOTS_R + 1) {
            const k = (ROOTS_R + 1) / Math.max(r, 0.01)
            C.x = MYSTIC_TREE_XZ.x + (C.x - MYSTIC_TREE_XZ.x) * k; C.z = MYSTIC_TREE_XZ.z + (C.z - MYSTIC_TREE_XZ.z) * k
          }
          C.yaw = Math.atan2(playerPos.x - C.x, playerPos.z - C.z)
          // …and it shows you faces: it calls you, it whispers, it begs
          D.next -= dt
          if (D.next <= 0) {
            nightSound.place('creature', C.x, 1.6, C.z)
            nightSound.play(Math.random() < 0.5 ? 'whisper' : 'growl', 'creature', { gain: 1.6, rate: rnd(0.6, 0.9), dur: 2.5 })
            D.next = rnd(2.5, 4.5)
          }
          break
        }
        if (indoors) {
          // You made it in. It skids to a stop off the porch (never touching
          // the walls), melts into the mist, and slams the door from outside.
          C.speed *= Math.exp(-5 * dt)
          steerTo(DOOR_STOP.x, DOOR_STOP.z, C.speed, dt)
          if (D.pt > 0.4 && C.visTarget === 1) vanish(3)
          if (D.pt > 0.9 && !D.doorSeen) {
            D.doorSeen = true
            nightSound.play('knock', 'door', { gain: 1.8, rate: 0.7, offset: 0.3, dur: 1.8 })
            night.knock = 2
          }
          if (D.pt > 3) { D.doorSeen = false; setPhase('lure'); startLure('roof') }
          break
        }
        D.doorSeen = false
        // (Faster each day; never quite as fast as you can run)
        C.speed = Math.min(CHASE_MAX + difficulty() * 0.15, C.speed + dt * (1.4 + difficulty() * 0.5))
        // It runs to where you're going, and between you and the door
        let tx = playerPos.x + D.pvx * 0.6, tz = playerPos.z + D.pvz * 0.6
        const toDoor = Math.hypot(CABIN_DOOR.x - playerPos.x, CABIN_DOOR.z - playerPos.z)
        if (toDoor < 14 && dP > 3) { tx += (CABIN_DOOR.x + 1.5 - tx) * 0.25; tz += (CABIN_DOOR.z - tz) * 0.25 }
        // (The last night it doesn't care about the door: it wants you away from the tree)
        if (D.final) { tx = playerPos.x + D.pvx * 0.6; tz = playerPos.z + D.pvz * 0.6 }
        steerTo(tx, tz, C.speed, dt)
        if (dP < CATCH_DIST && ns.awake) catchPlayer()
        if (D.pt > 30) { vanish(2); setPhase('hunt'); D.stalkN = 0; D.stalkT = 0 }
        break
      }

      case 'pounce': {
        D.leapT += dt
        if (D.leapT < 0) {
          // Crouched on the ridge, turning to you… about to jump
          status('LOOK UP!')
          C.yaw += wrap(Math.atan2(playerPos.x - C.x, playerPos.z - C.z) - C.yaw) * (1 - Math.exp(-10 * dt))
          if (indoors) { setPhase('lure'); startLure('roof'); onRoof(true); break }   // back in just in time
          break
        }
        if (C.mode !== 'leap') {
          // Jump: aimed at where you'll be, never into the cabin
          C.mode = 'leap'
          D.leapFrom = { x: C.x, y: C.y ?? 0, z: C.z }
          let lx = playerPos.x + D.pvx * LEAP_TIME * 0.8, lz = playerPos.z + D.pvz * LEAP_TIME * 0.8
          if (isIndoors(lx, lz) || nearCabin(lx, lz, 0.6)) { lx = DOOR_STOP.x; lz = DOOR_STOP.z }
          D.leapTo = { x: lx, z: lz }
          nightSound.play('growl', 'creature', { gain: 1.6, rate: 0.75, dur: 1.2 })
        }
        status('RUN!')
        const s = Math.min(1, D.leapT / LEAP_TIME)
        C.x = THREE.MathUtils.lerp(D.leapFrom.x, D.leapTo.x, s)
        C.z = THREE.MathUtils.lerp(D.leapFrom.z, D.leapTo.z, s)
        C.y = THREE.MathUtils.lerp(D.leapFrom.y, 0, s * s) + 1.4 * 4 * s * (1 - s)
        C.yaw += wrap(Math.atan2(D.leapTo.x - D.leapFrom.x, D.leapTo.z - D.leapFrom.z) - C.yaw) * (1 - Math.exp(-12 * dt))
        nightSound.place('creature', C.x, C.y + 1.2, C.z)
        if (s >= 1) {
          // Landed
          C.y = null; C.onRoof = false
          nightSound.play('knock', 'creature', { gain: 1.6, rate: 0.45, offset: 0.2, dur: 0.5 })
          if (!indoors && Math.hypot(C.x - playerPos.x, C.z - playerPos.z) < LEAP_REACH && ns.awake) catchPlayer()
          else { setPhase('chase'); C.speed = 4.5 }
        }
        break
      }

      case 'drag': {
        // Pulled along by your legs: through the door, across the porch, out
        // into the dark. It walks backwards, hauling you, and you can't stop it.
        status('It has your legs! It\'s dragging you out!')
        night.drag = D.pt
        const s = THREE.MathUtils.smoothstep(D.pt, 0.35, DRAG_SECONDS)
        // A path through the doorway (out along the door's line), then off the porch
        const midX = CABIN_DOOR.x + 0.1, midZ = CABIN_DOOR.z
        const u = Math.min(1, s * 1.6), v = Math.max(0, (s - 0.62) / 0.38)
        const px = s < 0.62 ? THREE.MathUtils.lerp(D.dragFrom.x, midX, u) : THREE.MathUtils.lerp(midX, DRAG_TO.x, v)
        const pz = s < 0.62 ? THREE.MathUtils.lerp(D.dragFrom.z, midZ, u) : THREE.MathUtils.lerp(midZ, DRAG_TO.z, v)
        night.dragX = px; night.dragZ = pz
        // It's just ahead of you, holding your feet, walking backwards out the door
        const dirX = (s < 0.62 ? midX - D.dragFrom.x : DRAG_TO.x - midX) || 1
        const dirZ = s < 0.62 ? midZ - D.dragFrom.z : DRAG_TO.z - midZ
        const dl = Math.hypot(dirX, dirZ) || 1
        C.x = px + (dirX / dl) * 1.25; C.z = pz + (dirZ / dl) * 1.25
        C.yaw = Math.atan2(px - C.x, pz - C.z)
        C.mode = 'walk'
        night.dragYaw = Math.atan2(-(C.x - px), -(C.z - pz))
        // Scraping and thumping as you're pulled over the boards
        D.next -= dt
        if (D.next <= 0) { nightSound.play('creak', 'flat', { gain: 1.2, rate: rnd(0.6, 0.9), dur: 0.6 }); D.next = rnd(0.35, 0.6) }
        if (D.pt > DRAG_SECONDS + 0.3) {
          night.drag = -1
          catchPlayer()
        }
        break
      }

      case 'caught': {
        // It crouches over you and feeds: three bites, then the dark
        night.eat = D.pt
        C.yaw += wrap(Math.atan2(playerPos.x - C.x, playerPos.z - C.z) - C.yaw) * (1 - Math.exp(-8 * dt))
        C.mode = 'attack'
        status('')
        for (const bt of [0.75, 1.55, 2.3]) {
          if (D.pt - dt < bt && D.pt >= bt) {
            nightSound.play('knock', 'flat', { gain: 1.8, rate: 0.32, offset: 0.1, dur: 0.35 })   // a wet crunch
            nightSound.play('growl', 'flat', { gain: 1.5, rate: 0.55, dur: 1 })
          }
        }
        // Your heart slows… and stops
        nightSound.loop('heart', Math.max(0, 0.9 - D.pt * 0.32), Math.max(0.35, 1.4 - D.pt * 0.35))
        if (D.pt > EAT_SECONDS && ns.awake && D.taken) {
          // You let it in. There's no waking up from this one.
          night.respawn++
          useNight.getState().sleep('The story is over. You can begin Meera\'s story again from your journal (J).')
          endStory('taken')
          break
        }
        if (D.pt > EAT_SECONDS && ns.awake) {
          // Back in bed. It's still out there.
          night.eat = -1
          C.visTarget = 0; C.vis = 0; C.mode = 'hidden'
          night.respawn++
          useNight.getState().sleep('You wake up on the day bed, gasping, your hands at your throat. It was a dream… wasn\'t it? It\'s still out there.')
          setPhase('lure'); startLure('quiet'); D.lureLen = rnd(10, 14)
          D.endAt = Math.max(D.endAt, now + 90)
        }
        break
      }

      case 'banished':
        D.banishT += dt
        if (D.endingT >= 0 && D.endKind === 'release') {
          // ── Release: it listens, grows smaller, a man, and walks into the trees ──
          D.endingT += dt
          const t = D.endingT
          night.ritual = 1 + Math.min(0.5, t / 6)           // a softer glow than the Binding
          night.release = THREE.MathUtils.smoothstep(t, 1.5, 7.5)
          if (t < 6) {
            C.mode = 'stand'
            C.yaw += wrap(Math.atan2(playerPos.x - C.x, playerPos.z - C.z) - C.yaw) * (1 - Math.exp(-2 * dt))
          } else {
            // Turns away, and walks slowly off into the mist
            C.mode = 'walk'
            const ax = C.x - MYSTIC_TREE_XZ.x, az = C.z - MYSTIC_TREE_XZ.z
            const al = Math.hypot(ax, az) || 1
            steerTo(C.x + (ax / al) * 10, C.z + (az / al) * 10, 0.9, dt)
            if (t > 8.5) vanish(0.5)
          }
          status(t < 4 ? 'It has stopped… it\'s listening.' : t < 8 ? 'It\'s getting smaller… it looks almost like a man.' : '')
          if (t > 7) nightSound.fluteStop(4)
          if (t > 12) endStory('release')
          break
        }
        if (D.endingT >= 0) {
          // ── The Binding: the tree blazes gold, the Chalawa is pulled apart into mist ──
          D.endingT += dt
          night.ritual = 1 + Math.min(1, D.endingT / 2)     // the tree glows past full
          if (C.vis > 0.02) { C.puff = 1; C.puffX = C.x; C.puffZ = C.z }
          vanish(0.6)
          status(D.endingT < 3 ? 'The tree answers…' : '')
          if (D.endingT > 6) endStory('binding')
          break
        }
        if (C.mode === 'flee' && C.vis > 0.02) {
          C.speed = Math.min(8, C.speed + dt * 3)
          const ax = C.x + Math.sin(C.yaw) * 10, az = C.z + Math.cos(C.yaw) * 10
          steerTo(ax, az, C.speed, dt)
          nightSound.place('creature', C.x, 2, C.z)
          if (D.banishT > 3.5) vanish(1.2)
        } else vanish(2)
        if (D.banishT > 2.5) nightSound.chantStop(3)
        if (D.banishT > 6) endNight('The Challava howled and fled deep into the forest. It\'s safe to step outside now.')
        break

      case 'leaving':
        status('The knocking has stopped. Slow footsteps fade into the forest…')
        if (D.pt > 14) endNight('The Challava is gone. You can step outside safely.')
        break
    }

    // ── Look and sound follow the danger ──
    const p = D.phase
    const out = !indoors
    // (During its fake "all clear" the sky goes back to normal… only the silence remains)
    const fake = (p === 'lure' && D.lure === 'fakeLeave' && D.fakeShown) || (p === 'hunt' && TR.kind === 'calm')
    const redTarget = p === 'hunt' || p === 'chase' || p === 'caught' || p === 'pounce' || p === 'drag' ? 1
      : fake ? 0 : p === 'warning' || p === 'lure' ? (out ? 1 : 0.4) : 0
    const duck = fake ? 1 : p === 'none' ? 1 : p === 'leaving' || p === 'banished' ? 0.5 : 0.12
    if (ns.musicDuck !== duck) ns.set({ musicDuck: duck })
    night.red += (redTarget - night.red) * (1 - Math.exp(-(redTarget > night.red ? 0.9 : 0.25) * dt))
    // (Before it comes, the forest already goes quiet: the omen)
    const dreadTarget = p === 'none' ? night.omen * 0.75 : p === 'banished' || p === 'leaving' ? 0.4 : 1
    // How close it is (the edges of your sight darken and your heart pounds)
    const nearT = C.vis > 0.3 && (p === 'hunt' || p === 'chase') ? THREE.MathUtils.clamp(1 - dP / 22, 0, 1) : p === 'lure' && !indoors ? 0.5 : 0
    night.near += (nearT - night.near) * (1 - Math.exp(-2 * dt))
    // The omen: the wind rising, and nothing else
    if (p === 'none' && nightSound.ready()) {
      if (night.omen > 0.03) { nightSound.loop('wind', 0.1 + night.omen * 0.28); D.omenWind = true }
      else if (D.omenWind) { nightSound.loop('wind', 0); D.omenWind = false }
    }
    night.dread += (dreadTarget - night.dread) * (1 - Math.exp(-0.5 * dt))

    if (p !== 'none' && nightSound.ready()) {
      const hunted = p === 'hunt' || p === 'chase' || p === 'caught' || p === 'pounce' || p === 'drag'
      nightSound.loop('drone', p === 'banished' || p === 'leaving' || fake ? 0 : hunted ? 0.5 : 0.28)
      nightSound.loop('wind', p === 'banished' ? 0.05 : 0.3)
      const close = THREE.MathUtils.clamp(1 - dP / 25, 0, 1)
      nightSound.loop('heart', hunted && !fake ? 0.5 + close * 0.6 : 0, p === 'chase' ? 1.45 : 1 + close * 0.3)
      nightSound.place('creature', C.x, 2.1, C.z)
      nightSound.loop('growl', C.form === 'creature' && C.vis > 0.5 && hunted ? 0.5 + close * 0.8 : 0)
    }

    // ── Fade ──
    C.vis += (C.visTarget - C.vis) * (1 - Math.exp(-C.fadeRate * dt))
    if (C.visTarget === 0 && C.vis < 0.01) { C.vis = 0; if (p !== 'banished') C.mode = 'hidden' }
    C.puff = Math.max(0, C.puff - dt * 0.6)
  })

  return null
}

// ── The creature itself ──────────────────────────────────────────────────────
function Creature({ url }: { url: string }) {
  const { scene, animations } = useGLTF(url)
  const gl = useThree((s) => s.gl)
  const camera = useThree((s) => s.camera)
  const scene3 = useThree((s) => s.scene)
  const root = useRef<THREE.Group>(null)

  const rig = useMemo(() => {
    // Its own copy: the cached model can only be in one place at a time, and
    // putting the shared one in directly left the creature invisible
    const model = cloneSkinned(scene) as THREE.Object3D
    const mats: THREE.Material[] = []
    model.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      m.castShadow = true
      m.frustumCulled = false
      const list = Array.isArray(m.material) ? m.material : [m.material]
      for (const mat of list) {
        mat.userData.rfNoLift = true
        // Its pale, dead skin catches what little light there is, so you can
        // make it out in the dark (otherwise it was nearly black at night)
        const sm = mat as THREE.MeshStandardMaterial
        if (sm.emissive && sm.emissive.getHex() === 0) {
          sm.emissive.set('#3a3430')
          sm.emissiveIntensity = 0.55
          if (sm.map) sm.emissiveMap = sm.map
        }
        // Always see-through-capable, so fading in and out never makes the
        // GPU rebuild its shader mid-game (that was a frame drop)
        mat.transparent = true
        mat.depthWrite = true
        mats.push(mat)
      }
    })
    for (const c of animations) stripRootMotion(c)
    const mixer = new THREE.AnimationMixer(model)
    const find = (re: RegExp) => animations.find((a) => re.test(a.name.split('|').pop()!)) ?? null
    const clips = {
      stand: find(/^idle$/i), run: find(/^run$/i), walk: find(/^walk$/i), attack: find(/^attack$/i),
      crouch: find(/^climb$/i) ?? find(/^idle$/i),
    }
    const actions: Record<string, THREE.AnimationAction> = {}
    for (const [k, c] of Object.entries(clips)) if (c) { const a = mixer.clipAction(c); a.play(); a.setEffectiveWeight(k === 'stand' ? 1 : 0); actions[k] = a }

    // Measure it standing, then scale to HEIGHT with its feet on the ground
    mixer.update(0.5)
    model.updateMatrixWorld(true)
    const box = new THREE.Box3()
    model.traverse((o) => {
      const s = o as THREE.SkinnedMesh
      if (!s.isSkinnedMesh) return
      s.computeBoundingBox()
      box.union(s.boundingBox!.clone().applyMatrix4(s.matrixWorld))
    })
    const h = Math.max(0.01, box.max.y - box.min.y)
    const scale = HEIGHT / h
    const holder = new THREE.Group()
    holder.add(model)
    model.scale.multiplyScalar(scale)
    model.position.y = -box.min.y * scale
    return { holder, mixer, actions, mats, weights: {} as Record<string, number> }
  }, [scene, animations])

  // Shaders ready before it ever shows
  useEffect(() => { warmObject(gl, rig.holder, camera, scene3) }, [gl, rig, camera, scene3])
  // Dev-only handle for automated checks
  useEffect(() => { if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__rfCreature = { holder: rig.holder, root, THREE } }, [rig])

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const g = root.current
    if (!g) return
    const show = C.vis > 0.01 && C.form === 'creature'
    g.visible = show
    g.matrixWorldAutoUpdate = show      // hidden: no per-frame bone work
    if (!show) return
    g.position.set(C.x, C.y ?? floorHeight(C.x, C.z), C.z)
    g.rotation.set(0, C.yaw, 0)
    // Feeding: it hunches right down over you, its face coming close, lunging with each bite
    if (night.eat >= 0) {
      const t = night.eat
      let lunge = 0
      for (const bt of [0.75, 1.55, 2.3]) { const d = t - bt + 0.25; if (d >= 0 && d < 0.5) lunge = Math.max(lunge, Math.sin((d / 0.5) * Math.PI)) }
      const hunch = THREE.MathUtils.smoothstep(t, 0.1, 0.6)
      g.rotation.order = 'YXZ'
      g.rotation.set(0.55 * hunch + lunge * 0.25, C.yaw, 0)
      g.position.y -= 0.35 * hunch + lunge * 0.15
      g.position.x += Math.sin(C.yaw) * lunge * 0.25      // toward you
      g.position.z += Math.cos(C.yaw) * lunge * 0.25
    }
    // Release: it grows smaller, closer to a man's height, and paler
    const rel = night.release
    g.scale.setScalar(1 - 0.33 * rel)
    // See-through while it melts into the mist
    for (const m of rig.mats) m.opacity = C.vis * (1 - 0.45 * rel)
    // Blend toward the clip for what it's doing
    const want = C.mode === 'run' || C.mode === 'flee' ? 'run' : C.mode === 'attack' || C.mode === 'leap' ? 'attack'
      : C.mode === 'walk' ? 'walk' : C.mode === 'crouch' ? 'crouch' : 'stand'
    const k = 1 - Math.exp(-6 * dt)
    for (const [name, a] of Object.entries(rig.actions)) {
      const w = (rig.weights[name] ?? (name === 'stand' ? 1 : 0))
      const nw = w + ((name === want ? 1 : 0) - w) * k
      rig.weights[name] = nw
      a.setEffectiveWeight(nw)
    }
    if (rig.actions.run) rig.actions.run.timeScale = THREE.MathUtils.clamp(C.speed / 4.5, 0.6, 1.5)
    if (rig.actions.stand) rig.actions.stand.timeScale = 0.7
    if (rig.actions.crouch) rig.actions.crouch.timeScale = 0.22      // slow, coiled, watching
    if (rig.actions.walk) rig.actions.walk.timeScale = 0.8
    rig.mixer.update(dt)
  })

  return <group ref={root} visible={false}><primitive object={rig.holder} /></group>
}

// ── Its disguise: one of your animals, but wrong ────────────────────────────
function Disguise({ file }: { file: string }) {
  const d = DISGUISES.find((x) => x.file === file)!
  const { scene, animations } = useGLTF(ANIMAL_URLS[file], false, false, extendLoader)
  const root = useRef<THREE.Group>(null)

  const rig = useMemo(() => {
    const model = cloneSkinned(scene) as THREE.Object3D
    const mats: THREE.Material[] = []
    model.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      m.castShadow = true
      m.frustumCulled = false
      const list = Array.isArray(m.material) ? m.material : [m.material]
      m.material = list.length > 1 ? list.map((x) => x.clone()) : list[0].clone()
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        mat.userData.rfNoLift = true
        mat.transparent = true          // fixed, so fading never rebuilds the shader
        mat.depthWrite = true
        // Darker, colder than the real thing
        const sm = mat as THREE.MeshStandardMaterial
        sm.color?.multiplyScalar(0.55)
        mats.push(mat)
      }
    })
    const mixer = new THREE.AnimationMixer(model)
    const idle = animations.find((a) => /idle|stand|breath/i.test(a.name) && !/trans|death|hit|lying/i.test(a.name)) ?? animations[0]
    if (idle) { const a = mixer.clipAction(idle); a.play(); a.timeScale = 0.12 }   // unnaturally still
    mixer.update(0.3)
    model.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(model)
    const h = Math.max(0.01, box.max.y - box.min.y)
    const s = d.height / h
    model.scale.multiplyScalar(s)
    model.position.y = -box.min.y * s
    return { model, mixer, mats }
  }, [scene, animations, d.height])

  // Shaders ready long before it's needed (no hitch when it first appears)
  const gl = useThree((s) => s.gl)
  const camera = useThree((s) => s.camera)
  const scene3 = useThree((s) => s.scene)
  useEffect(() => { warmObject(gl, rig.model, camera, scene3) }, [gl, rig, camera, scene3])

  useFrame((_, rawDt) => {
    const g = root.current
    if (!g) return
    const show = C.vis > 0.01 && C.form === 'disguise' && C.dfile === file
    g.visible = show
    g.matrixWorldAutoUpdate = show
    if (!show) return
    g.position.set(C.x, floorHeight(C.x, C.z), C.z)
    g.rotation.set(0, C.yaw, 0)
    for (const m of rig.mats) m.opacity = C.vis
    rig.mixer.update(Math.min(rawDt, 0.05))
  })

  return <group ref={root} visible={false}><primitive object={rig.model} /></group>
}

// ── Mist puff where it vanishes or changes shape ────────────────────────────
function MistPuff() {
  const N = 14
  const group = useRef<THREE.Group>(null)
  const { tex, seeds } = useMemo(() => {
    const c = document.createElement('canvas')
    c.width = c.height = 64
    const x = c.getContext('2d')!
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32)
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.5, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)')
    x.fillStyle = g; x.fillRect(0, 0, 64, 64)
    const tex = new THREE.CanvasTexture(c)
    return { tex, seeds: Array.from({ length: N }, () => ({ a: Math.random() * Math.PI * 2, r: Math.random(), y: Math.random(), s: 0.6 + Math.random() })) }
  }, [])
  const mats = useMemo(() => seeds.map(() => {
    const m = new THREE.SpriteMaterial({ map: tex, color: '#7a5a5a', transparent: true, depthWrite: false, opacity: 0 })
    m.userData.rfNoLift = true
    return m
  }), [seeds, tex])

  useFrame(() => {
    const g = group.current
    if (!g) return
    g.visible = C.puff > 0.01
    if (!g.visible) return
    const age = 1 - C.puff
    g.children.forEach((s, i) => {
      const k = seeds[i]
      const spread = 0.3 + age * 1.8 * k.r + 0.2
      s.position.set(C.puffX + Math.cos(k.a) * spread, 0.3 + k.y * 2.2 + age * 0.6, C.puffZ + Math.sin(k.a) * spread)
      s.scale.setScalar((0.8 + age * 1.6) * k.s)
      mats[i].opacity = C.puff * 0.5
      mats[i].color.setRGB(0.45 + night.red * 0.15, 0.36, 0.36)
    })
  })

  return (
    <group ref={group} visible={false}>
      {mats.map((m, i) => <sprite key={i} material={m} />)}
    </group>
  )
}

export default function Challava() {
  // Every disguise is built once, at the start, and kept hidden until needed
  return (
    <>
      <Director />
      <MistPuff />
      {CHALLAVA_URL && <Suspense fallback={null}><Creature url={CHALLAVA_URL} /></Suspense>}
      {DISGUISES.map((d) => (
        <Suspense key={d.file} fallback={null}><Disguise file={d.file} /></Suspense>
      ))}
    </>
  )
}
