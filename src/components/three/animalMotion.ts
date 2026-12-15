import * as THREE from 'three'
import GAITS from '../../world/animalGaits.json'

/**
 * How the animals move: the clip each one plays for every act, blended the
 * way real animals change between them.
 *
 *  • Feet that stay on the ground. Every walk/trot/run clip's real ground
 *    speed was measured ahead of time (root motion, or how fast the feet move
 *    back while they're down: world/animalGaits.json). An animal moves at the
 *    speed its legs are carrying it, and the legs play at the speed it moves.
 *  • Gaits blend by speed (slow walk → walk → trot → run → sprint) with their
 *    cycles kept in step, so the legs never scramble mid-change.
 *  • Curving paths lean into the clips' own left/right turning versions.
 *  • Turning on the spot steps the feet round instead of spinning the body.
 *  • Standing still, it moves through its idle clips (breathing, looking
 *    about) instead of repeating one.
 *  • Sitting, lying down, rearing up on its hind legs: real transition clips
 *    (sit down, settle, get up) where the model has them.
 *  • Death, being hit, attacking: never used.
 */

type GaitJson = Record<string, { H: number; stand: string; clips: Record<string, { v: number; dur: number }> }>
const MEASURED = GAITS as unknown as GaitJson

export type Intent =
  | 'idle' | 'walk' | 'run' | 'eat' | 'fly' | 'howl'
  | 'lieDown' | 'lying' | 'getUp'
  | 'sitDown' | 'sitting' | 'sitUp'
  | 'rearUp' | 'rearing' | 'rearDown'
  | 'jump'
type PoseKey = Exclude<Intent, 'idle' | 'walk' | 'run'>
const ONCE: ReadonlySet<Intent> = new Set<Intent>(['lieDown', 'getUp', 'sitDown', 'sitUp', 'rearUp', 'rearDown', 'jump'])

/** Never used: dying, death poses, being hit, attacking, the wolf-eating clip… */
export const NEVER = /death|dead|die\b|hit_|pose$|attack|angry|canon|cannon|_wolf$|^take ?0/i
const tail = (n: string) => n.split('|').pop()!
const LOCO = /walk|trot|run|sprint|sneak|gallop|hop/i
const SIDE = /[a-z](L|R)$/       // "WalkL", "RunR" (case-sensitive)

/**
 * Some models (the elk) have "root motion": the walk clip slides the whole
 * skeleton forward, then snaps back when it loops. The game moves the
 * animals itself, so that slide is removed (spread evenly over the clip),
 * keeping the in-step bob.
 */
/** Clips that were measured to put the body under the ground: never played. */
const BROKEN: Record<string, string[]> = { doe: ['Walk'] }
const _inPlace = new WeakSet<THREE.AnimationClip>()
export function stripRootMotion(clip: THREE.AnimationClip) {
  if (_inPlace.has(clip)) return
  _inPlace.add(clip)
  for (const tr of clip.tracks) {
    if (!tr.name.endsWith('.position') || tr.getValueSize() !== 3) continue
    const t = tr.times, v = tr.values, n = t.length
    if (n < 2) continue
    const last = (n - 1) * 3
    const drift = [v[last] - v[0], v[last + 1] - v[1], v[last + 2] - v[2]]
    let span = 0
    for (let k = 0; k < 3; k++) {
      let mn = Infinity, mx = -Infinity
      for (let i = k; i < v.length; i += 3) { mn = Math.min(mn, v[i]); mx = Math.max(mx, v[i]) }
      span = Math.max(span, mx - mn)
    }
    const d = Math.hypot(drift[0], drift[1], drift[2])
    if (d < 1e-4 || d < span * 0.25) continue          // a normal looping bob
    const t0 = t[0], len = t[n - 1] - t0 || 1
    for (let i = 0; i < n; i++) {
      const f = (t[i] - t0) / len
      for (let k = 0; k < 3; k++) v[i * 3 + k] -= drift[k] * f
    }
  }
}

interface Gait {
  base: string
  /** Ground speed (m/s) at normal playback. */
  speed: number
  dur: number
  c: THREE.AnimationAction
  l?: THREE.AnimationAction
  r?: THREE.AnimationAction
}

const smooth = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t) }

export class Motion {
  readonly gaits: Gait[] = []
  readonly sneaks: Gait[] = []
  readonly idles: THREE.AnimationAction[] = []
  readonly pose: Partial<Record<PoseKey, THREE.AnimationAction>> = {}
  private weights = new Map<THREE.AnimationAction, number>()
  private targets = new Map<THREE.AnimationAction, number>()
  private manual = new Set<THREE.AnimationAction>()     // gait clips: time set from the shared phase
  private phase = 0
  private intent: Intent = 'idle'
  private idleIdx = 0
  private idleT = 0
  private idleScale = 1
  private frozen: { a: THREE.AnimationAction; t: number } | null = null

  /**
   * @param file    the species (key into the measured gaits)
   * @param heightM its standing height in metres, as drawn
   * @param fallback walk/run speeds for clips that weren't measured
   * @param freeze  no standing clip: hold this frame of this clip instead
   */
  constructor(private mixer: THREE.AnimationMixer, clips: THREE.AnimationClip[], file: string, heightM: number,
    fallback: { walk: number; run: number }, freeze?: { clip: THREE.AnimationClip; time: number } | null) {
    for (const c of clips) stripRootMotion(c)
    const m = MEASURED[file]
    // (Measured: the doe's plain "Walk" clip drops the whole body 1.4 m below the
    //  ground. Its WalkL / WalkR versions are fine and stand in for it.)
    const usable = clips.filter((c) => !NEVER.test(tail(c.name)) && !(BROKEN[file] ?? []).includes(tail(c.name)))
    const find = (re: RegExp, from = usable) => from.find((c) => re.test(tail(c.name))) ?? null
    const act = (c: THREE.AnimationClip | null) => (c ? mixer.clipAction(c) : undefined)
    // ── Gaits: each base clip with its left/right turning versions ──
    const loco = usable.filter((c) => LOCO.test(tail(c.name)) && !/^trans/i.test(tail(c.name)))
    const baseOf = (n: string) => { const t = tail(n).replace(/^Loco_/i, ''); return SIDE.test(t) ? t.slice(0, -1) : t }
    const byBase = new Map<string, { c?: THREE.AnimationClip; l?: THREE.AnimationClip; r?: THREE.AnimationClip }>()
    for (const c of loco) {
      const t = tail(c.name).replace(/^Loco_/i, ''), b = baseOf(c.name)
      const e = byBase.get(b) ?? {}
      if (SIDE.test(t)) { if (t.endsWith('L')) e.l = c; else e.r = c } else e.c = c
      byBase.set(b, e)
    }
    for (const [base, e] of byBase) {
      const c = e.c ?? e.l ?? e.r!
      const measured = m?.clips[c.name]?.v
      const guess = /run|sprint|gallop/i.test(base) ? fallback.run : /trot/i.test(base) ? (fallback.walk + fallback.run) / 2 : /slow|sneak|graz/i.test(base) ? fallback.walk * 0.55 : fallback.walk
      const speed = measured && measured > 0.01 ? measured * heightM : guess
      const g: Gait = { base, speed, dur: c.duration, c: mixer.clipAction(c), l: act(e.l ?? null), r: act(e.r ?? null) }
      for (const a of [g.c, g.l, g.r]) if (a) this.manual.add(a)
      ;(/sneak/i.test(base) ? this.sneaks : this.gaits).push(g)
    }
    this.gaits.sort((a, b) => a.speed - b.speed)
    // ── Standing: every idle clip it has (breathing, looking around…) ──
    for (const c of usable) {
      const t = tail(c.name)
      if (LOCO.test(t) || /^trans|lying|sitting|standhind|eating|^food|graz|howl|fly|jump|turn/i.test(t)) continue
      if (/idle|breath|stand/i.test(t)) this.idles.push(mixer.clipAction(c))
    }
    // Prefer the plain breathing/idle first
    this.idles.sort((a, b) => Number(/breath/i.test(tail(b.getClip().name))) - Number(/breath/i.test(tail(a.getClip().name))))
    if (!this.idles.length && freeze) {
      // No standing clip (the wolf): a copy of its walk, held at its tallest frame
      const a = mixer.clipAction(freeze.clip.clone())
      this.frozen = { a, t: freeze.time }
      this.idles.push(a)
    }
    // ── Everything else, each with its proper transitions ──
    const all = clips
    const P = this.pose
    P.eat = act(find(/stand_?eat/i) ?? find(/^(?!.*walk).*(graz|eat|feed|drink)/i))
    P.howl = act(find(/howl/i))
    P.fly = act(find(/fly|flap|glide|soar/i))
    P.jump = act(find(/jumpstand|^jump/i))
    P.lieDown = act(find(/trans_stand_to_lying/i, all)); P.lying = act(find(/lying_(breathing|idle)/i)); P.getUp = act(find(/trans_lying_to_stand/i, all))
    P.sitDown = act(find(/trans_stand_to_sit+ing/i, all)); P.sitting = act(find(/^sitting_(breathing|idle)|sittingspec_breathing/i)); P.sitUp = act(find(/trans_sit+ing_to_stand/i, all))
    P.rearUp = act(find(/trans_stand_to_standhind/i, all)); P.rearing = act(find(/standhind_(breathing|idle)/i)); P.rearDown = act(find(/trans_standhind_to_stand/i, all))
    for (const k of ONCE) { const a = P[k as PoseKey]; if (a) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true } }
    if (P.howl) { P.howl.setLoop(THREE.LoopOnce, 1); P.howl.clampWhenFinished = true }
    if (!(P.lieDown && P.lying && P.getUp)) { P.lieDown = P.lying = P.getUp = undefined }
    if (!(P.sitDown && P.sitting && P.sitUp)) { P.sitDown = P.sitting = P.sitUp = undefined }
    if (!(P.rearUp && P.rearing && P.rearDown)) { P.rearUp = P.rearing = P.rearDown = undefined }
    this.idleT = 6 + Math.random() * 8
    this.idleIdx = Math.floor(Math.random() * Math.max(1, this.idles.length))
  }

  get canWalk() { return this.gaits.length > 0 }
  get canLie() { return !!this.pose.lieDown }
  get canSit() { return !!this.pose.sitDown }
  get canRear() { return !!this.pose.rearUp }
  get canJump() { return !!this.pose.jump }
  has(k: PoseKey) { return !!this.pose[k] }
  duration(k: PoseKey) { return this.pose[k]?.getClip().duration ?? 0 }
  /** The fastest its legs can honestly carry it. */
  get topSpeed() {
    const g = this.gaits
    if (!g.length) return 0
    return g[g.length - 1].speed * (g.length > 1 ? 1.1 : 1.6)
  }
  /**
   * The speed it naturally moves at for a pace: its own clip's speed, so
   * it walks at the speed of its walk and runs at the speed of its run.
   */
  pace(kind: 'slow' | 'walk' | 'trot' | 'run' | 'sprint'): number {
    const g = this.gaits
    if (!g.length) return 0
    const by = (re: RegExp) => g.find((x) => re.test(x.base))?.speed
    const walk = by(/^walk$|walk_?f$|walkfast|^walk(?!slow)/i) ?? g[0].speed
    switch (kind) {
      case 'slow': return by(/slow/i) ?? walk * 0.7
      case 'walk': return walk
      case 'trot': return by(/trot/i) ?? Math.min(this.topSpeed, walk * 1.35)
      case 'run': return by(/^run/i) ?? by(/sprint/i) ?? this.topSpeed
      case 'sprint': return by(/sprint/i) ?? by(/^run/i) ?? this.topSpeed
    }
  }
  /** A one-shot clip (sit down, get up…) has played to its end. */
  finished(k: PoseKey) {
    const a = this.pose[k]
    return !a || this.intent !== k || a.time >= a.getClip().duration - 0.03
  }

  /**
   * Every frame.
   * @param speed     how fast it's actually moving over the ground (m/s)
   * @param turnRate  how fast it's turning (rad/s, + = to its left)
   * @param pace      playback rate for standing / eating clips (calm songs slow it)
   * @param stealth   creeping up carefully: its sneak, if it has one
   */
  update(dt: number, intent: Intent, speed: number, turnRate: number, pace = 1, stealth = false) {
    // A missing pose falls back to standing (or moving, for jump)
    if (intent !== 'idle' && intent !== 'walk' && intent !== 'run' && !this.pose[intent as PoseKey]) intent = intent === 'jump' ? 'run' : 'idle'
    if (intent !== this.intent) {
      const a = this.pose[intent as PoseKey]
      if (a && (ONCE.has(intent) || intent === 'howl')) { a.reset(); a.timeScale = 1 }
      this.intent = intent
    }
    const T = this.targets
    T.clear()
    let slow = false                                   // poses ease in and out more gently
    if (intent === 'walk' || intent === 'run') {
      if (speed < 0.06 || !this.gaits.length) this.stand(dt, turnRate, pace, 1)
      else this.loco(dt, speed, turnRate, stealth)
    } else if (intent === 'idle') {
      this.stand(dt, turnRate, pace, 1)
    } else {
      const a = this.pose[intent as PoseKey]!
      T.set(a, 1)
      if (!ONCE.has(intent) && intent !== 'howl') a.timeScale += ((intent === 'eat' ? 0.9 + pace * 0.1 : pace) - a.timeScale) * 0.1
      slow = true
    }
    this.blend(dt, slow ? 0.3 : 0.17)
  }

  /** Standing: breathing and looking about, stepping round when it turns. */
  private stand(dt: number, turnRate: number, pace: number, weight: number) {
    const T = this.targets
    // Now and then a different idle clip
    this.idleT -= dt
    if (this.idleT <= 0 && this.idles.length > 1) {
      this.idleT = 9 + Math.random() * 10
      let n = this.idleIdx
      while (n === this.idleIdx) n = Math.floor(Math.random() * this.idles.length)
      this.idleIdx = n
    }
    const idle = this.idles[this.idleIdx] ?? null
    // Turning on the spot: small slow steps (its slow walk's turning version if it has one)
    const tr = Math.abs(turnRate)
    let step = 0
    const g = this.gaits[0]
    if (g && tr > 0.3) {
      step = Math.min(0.6, (tr - 0.3) / 1.2) * weight
      const side = turnRate > 0 ? g.l : g.r
      this.add(side ?? g.c, step)
      this.phase = (this.phase + dt * (0.55 + tr * 0.25) / g.dur) % 1
      for (const a of [g.c, g.l, g.r]) if (a) a.time = this.phase * g.dur
    }
    if (idle) {
      this.add(idle, weight - step)
      this.idleScale += (pace - this.idleScale) * 0.1
      if (this.frozen && idle === this.frozen.a) { idle.time = this.frozen.t; idle.timeScale = 0 }
      else idle.timeScale = this.idleScale
    }
  }

  /** Moving: blend the two gaits either side of its speed, legs in step. */
  private loco(dt: number, speed: number, turnRate: number, stealth: boolean) {
    const sneaking = stealth && this.sneaks.length > 0 && speed < this.sneaks[0].speed * 2.2
    const list = sneaking ? this.sneaks : this.gaits
    let i = 0
    while (i < list.length - 1 && list[i + 1].speed <= speed) i++
    const a = list[i], b = list[i + 1]
    const wB = b && speed > a.speed ? smooth((speed - a.speed) / (b.speed - a.speed)) : 0
    const wA = 1 - wB
    const sMix = a.speed * wA + (b ? b.speed * wB : 0)
    // Legs play at the speed it's covering ground (within reason: below a
    // crawl it blends toward standing instead of moonwalking in slow motion)
    const ratio = Math.min(1.9, Math.max(0.5, speed / Math.max(sMix, 0.05)))
    this.phase = (this.phase + dt * ratio * (wA / a.dur + (b ? wB / b.dur : 0))) % 1
    const crawl = list[0].speed * 0.35
    const moving = speed < crawl ? speed / crawl : 1
    if (moving < 1) this.stand(dt, turnRate, 1, 1 - moving)
    // Turning: the clips' own curving versions, more of them the tighter the turn
    // (Only a real turn uses them: tiny steering corrections at a run would
    //  otherwise flick the whole body between its left and right curves)
    const tr = Math.abs(turnRate) < 0.25 ? 0 : turnRate - Math.sign(turnRate) * 0.25
    const tn = Math.max(-1, Math.min(1, tr / 1.8))
    for (const [g, w] of [[a, wA], [b, wB]] as [Gait | undefined, number][]) {
      if (!g || w <= 0) continue
      const side = tn > 0 ? g.l : g.r
      const ws = side ? Math.abs(tn) : 0
      this.add(g.c, w * (1 - ws) * moving)
      if (side) this.add(side, w * ws * moving)
      for (const x of [g.c, g.l, g.r]) if (x) x.time = this.phase * g.dur
    }
  }

  private add(a: THREE.AnimationAction, w: number) {
    if (w > 0) this.targets.set(a, (this.targets.get(a) ?? 0) + w)
  }

  /** Ease every clip toward its target weight; weights always add up to 1. */
  private blend(dt: number, tau: number) {
    const k = 1 - Math.exp(-dt / tau)
    const W = this.weights
    for (const a of this.targets.keys()) if (!W.has(a)) {
      W.set(a, 0)
      a.enabled = true
      if (!a.isRunning()) a.play()
      if (this.manual.has(a)) a.timeScale = 0           // its time comes from the shared phase
    }
    let sum = 0
    for (const [a, w] of W) {
      const nw = w + ((this.targets.get(a) ?? 0) - w) * k
      W.set(a, nw)
      sum += nw
    }
    for (const [a, w] of W) {
      const n = sum > 1e-4 ? w / sum : 0
      if (!this.targets.has(a) && n < 0.003) { a.stop(); W.delete(a); continue }
      a.setEffectiveWeight(n)
    }
  }
}

// ── Fitting a model to its real size, once per species ──────────────────────
interface Fit { s: number; px: number; py: number; pz: number; rot: number; freezeAt: number; freezeName: string; heightM: number }
const FITS = new Map<string, Fit>()
export interface FitResult { freeze: { clip: THREE.AnimationClip; time: number } | null; heightM: number }

/**
 * Scales the model to its real-world size, feet on the ground and centred,
 * and turns it so its head points along +Z ("forward" for the movement
 * code). Measuring a skinned model is slow, so it's done once per species
 * (during the loading screen) and remembered.
 */
export function fitModel(key: string, model: THREE.Object3D, holder: THREE.Object3D, clips: THREE.AnimationClip[],
  size: number, sizeBy: 'height' | 'length', head: THREE.Object3D | null): FitResult {
  const usable = clips.filter((c) => !NEVER.test(tail(c.name)) && !/^trans/i.test(tail(c.name)))
  const standClip = [/stand_?breath/i, /idle/i, /breath/i, /stand/i].map((re) => usable.find((c) => re.test(tail(c.name)) && !LOCO.test(tail(c.name)) && !/lying|sitting|standhind/i.test(tail(c.name)))).find(Boolean) ?? null
  const walkClip = usable.find((c) => LOCO.test(tail(c.name))) ?? null
  const hit = FITS.get(key)
  if (hit) {
    model.scale.multiplyScalar(hit.s)
    model.position.set(hit.px, hit.py, hit.pz)
    holder.rotation.y = hit.rot
    const fc = hit.freezeName ? clips.find((c) => c.name === hit.freezeName) ?? null : null
    return { freeze: fc ? { clip: fc, time: hit.freezeAt } : null, heightM: hit.heightM }
  }
  const mixer = new THREE.AnimationMixer(model)
  const measure = () => {
    holder.updateMatrixWorld(true)
    model.traverse((o) => { const sm = o as THREE.SkinnedMesh; if (sm.isSkinnedMesh) sm.skeleton.update() })
    return new THREE.Box3().setFromObject(model, true)
  }
  let freezeAt = 0, freezeClip: THREE.AnimationClip | null = null
  const pose = standClip ?? walkClip
  if (pose) {
    const a = mixer.clipAction(pose)
    a.play()
    if (!standClip) {
      // No standing clip: the walk frame where it stands tallest (8 samples is plenty)
      let best = -1
      const v = new THREE.Vector3()
      for (let i = 0; i < 8; i++) {
        a.time = (pose.duration * i) / 8
        mixer.update(0)
        const h = measure().getSize(v).y
        if (h > best + 1e-6) { best = h; freezeAt = a.time }
      }
      a.time = freezeAt
      freezeClip = pose
    }
    mixer.update(standClip ? 0.001 : 0)
  }
  const ext = measure().getSize(new THREE.Vector3())
  const measured = sizeBy === 'height' ? ext.y : Math.max(ext.x, ext.z)
  const s = size / Math.max(1e-6, measured)
  model.scale.multiplyScalar(s)
  const box = measure()
  const c = box.getCenter(new THREE.Vector3())
  model.position.x -= c.x; model.position.z -= c.z; model.position.y -= box.min.y
  if (head) {
    holder.updateMatrixWorld(true)
    const hp = head.getWorldPosition(new THREE.Vector3())
    if (Math.hypot(hp.x, hp.z) > size * 0.08) holder.rotation.y = -Math.atan2(hp.x, hp.z)
  }
  const heightM = ext.y * s
  mixer.stopAllAction()
  mixer.uncacheRoot(model)
  FITS.set(key, { s, px: model.position.x, py: model.position.y, pz: model.position.z, rot: holder.rotation.y, freezeAt, freezeName: freezeClip?.name ?? '', heightM })
  return { freeze: freezeClip ? { clip: freezeClip, time: freezeAt } : null, heightM }
}

/** Finds the head (and neck) bones, for looking at things. */
export function headBones(model: THREE.Object3D) {
  let head: THREE.Bone | null = null, neck: THREE.Bone | null = null
  model.traverse((o) => {
    const b = o as THREE.Bone
    if (!b.isBone) return
    if (!head && /head/i.test(b.name) && !/end|top|nub|tip/i.test(b.name)) head = b
    if (!neck && /neck/i.test(b.name)) neck = b
  })
  return { head: head as THREE.Bone | null, neck: neck as THREE.Bone | null }
}
