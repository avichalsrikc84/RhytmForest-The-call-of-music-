import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { getThings, ready, markUsed, groundY, nestScale, type Thing, type ThingType } from '../../world/forestThings'
import { addSpot } from '../../world/interact'
import { useCraft, type Material } from '../../world/crafting'
import { useSurvival } from '../../world/survival'
import { useSongTrees } from '../../world/songTrees'
import { useNarration } from '../../world/narration'
import { useMap } from '../../world/mapMarks'
import { PLACES } from '../../world/places'
import { playerPos } from '../../world/shared'
import { isFree } from '../../world/mode'
import { spatialSound } from './beastAudio'
import { playPickup } from './footsteps'
import { thingMats, thingShapes, headGeometry, shrubMaterial, setSignNames, SIGN_ROWS, bushVariants, bushLeafMat, NEST_OUT, NEST_UP } from './forestThingsLook'

/**
 * The things scattered through the forest (see world/forestThings.ts), drawn
 * with the game's real scanned models and textures, and what each one does
 * when you press E beside it. Each kind of part is one instanced draw for all
 * its copies.
 */
const say = (t: string) => useSongTrees.getState().showToast(t)
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)]
const SHRUB_URL = '/models/shrub_03/shrub_03.gltf'
const ROCK_URL = '/models/rock_moss_set_01/rock_moss_set_01.gltf'
/** Chimes that were just rung, and how hard (they swing, then settle). */
const swing = new Map<number, number>()
// ── What each thing does ─────────────────────────────────────────────────────
const LORE = [
  'Someone pressed a hand into this stone a long time ago. The moss has grown around the shape of their fingers.',
  'You put your ear to the stone. Far below, something is humming one long, slow note. Then it stops.',
  'The marks are tally lines, five at a time. The last group has only four.',
  'Moss grows on one side of every stone here. All of them lean toward the Mystic Tree.',
  'It\'s warm, as if the sun were still on it. It is the middle of the night.',
  'A name was carved here once, then scratched out. Underneath, in smaller letters: "waited".',
  'When you lean on it, you hear every bird in the forest go quiet at once. Then they start again.',
  'Cut into the stone, a drawing: a ring of animals around a fire, and one tall figure at the edge, not quite inside the circle.',
  'A single feather is wedged into a crack. It isn\'t any bird\'s you know.',
  'The stone is cold. Your breath fogs on it. Nobody has been this way in a long time, but the path round it is worn smooth.',
  'It smells of rain, though the sky is clear. Somewhere a long way off, thunder, and then nothing.',
  'Scratched at the bottom, almost buried: "Follow the lights. Don\'t look back."',
]
const SHRINE_LINES = [
  'You light the candle in the little shrine. The warmth of it on your hands is more than a candle should give.',
  'You light a candle. Inside the shrine someone has left a carved wooden deer, worn smooth by hands.',
  'The candle catches. For a moment you smell woodsmoke and cardamom, like someone\'s kitchen.',
  'You light the candle and say nothing. It feels like enough.',
]
const NEST_LINES = [
  'You part the leaves. Three tiny speckled eggs. You back away quietly.',
  'The nest is empty, lined with soft grey down. The chicks have flown.',
  'A tiny chick opens its beak at you, and peeps. You leave it be.',
  'Two blue eggs and a very worried parent glaring at you from the next branch.',
  'The nest is woven with a bit of red thread. Someone from the cabin\'s past dropped it.',
]
const DIG_LOOT: [Material, string, number][] = [
  ['stone', 'a smooth river stone', 22], ['herbs', 'a bundle of dried herbs, wrapped in cloth', 18], ['acorn', 'a handful of acorns', 14],
  ['pinecone', 'a big pinecone', 12], ['feather', 'a long grey feather', 12], ['berries', 'a tin of preserved berries', 9],
  ['antler', 'a shed antler, polished by years in the earth', 5], ['glowshroom', 'a glowing mushroom, still faintly warm', 4], ['wood', 'a stack of dry kindling', 4],
]
const PENTA = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2, 9 / 4]

function give(m: Material, n: number) { useCraft.getState().add(m, n) }

function actFor(t: Thing) {
  const at = () => [t.x, groundY(t) + t.h + 0.5, t.z] as const
  switch (t.type) {
    case 'bush': {
      const n = 2 + (Math.random() < 0.4 ? 1 : 0)
      give('berries', n); markUsed(t); playPickup(); spatialSound('rustle', ...at(), { gain: 0.8 })
      say(`You pick ${n} berries. (They'll grow back by tomorrow.)`)
      break
    }
    case 'flowers': {
      give('herbs', 1); markUsed(t); playPickup(); spatialSound('rustle', ...at(), { gain: 0.5, rate: 1.4 })
      say(pick(['You pick a handful of wildflowers: they smell of honey and rain. (+1 herbs)', 'You gather some blue and yellow flowers for drying. (+1 herbs)', 'Bees drift off as you pick the flowers. (+1 herbs)']))
      break
    }
    case 'chime': {
      swing.set(t.id, 1)
      // A little tune: three notes of a pentatonic scale, one after another
      let i = Math.floor(Math.random() * 4)
      for (let k = 0; k < 3; k++) {
        const rate = PENTA[Math.min(PENTA.length - 1, Math.max(0, i))] * (0.8 + (t.n % 3) * 0.12)
        window.setTimeout(() => spatialSound('chime', ...at(), { gain: 0.9, rate }), k * 300)
        i += Math.floor(Math.random() * 3) - 1 + (k === 1 ? 1 : 0)
      }
      if (Math.random() < 0.25) say('The chimes ring out through the trees, and for a moment the whole forest seems to listen.')
      break
    }
    case 'drum': {
      const hits = Math.random() < 0.5 ? [0, 0.22, 0.44] : [0, 0.35, 0.5, 0.85]
      hits.forEach((d, k) => window.setTimeout(() => spatialSound('drum', ...at(), { gain: 1, rate: k % 2 ? 0.85 : 1.1 }), d * 1000))
      if (Math.random() < 0.25) say('The hollow log booms like a heartbeat. Somewhere, something answers.')
      break
    }
    case 'dig': {
      markUsed(t)
      let r = Math.random() * DIG_LOOT.reduce((s, l) => s + l[2], 0)
      const [m, text] = DIG_LOOT.find((l) => (r -= l[2]) <= 0) ?? DIG_LOOT[0]
      give(m, 1); playPickup(); spatialSound('rustle', ...at(), { gain: 0.9, rate: 0.7 })
      say(`You dig up ${text}.`)
      break
    }
    case 'hive': {
      markUsed(t); spatialSound('buzz', ...at(), { gain: 1.3 })
      // Smoke from the campfire would calm them; without it, they might sting you
      if (!isFree() && Math.random() < 0.35) {
        useSurvival.getState().hurt(4, 'stung by bees')
        say('Bees! You grab a comb of honey and run, stung twice on the hand. (+food, -4 health)')
      } else say('You ease a comb of honey out of the hollow while the bees murmur. It\'s the best thing you\'ve ever tasted.')
      useSurvival.getState().change({ food: 24, health: 5 })
      playPickup()
      break
    }
    case 'nest': {
      markUsed(t); spatialSound('rustle', ...at(), { gain: 0.5, rate: 1.7 })
      if (Math.random() < 0.3) { give('feather', 1); say('A soft feather floats down from the nest, and you catch it. (+1 feather)'); playPickup() }
      else say(pick(NEST_LINES))
      break
    }
    case 'sign': {
      const p = PLACES[t.n]
      const d = Math.round(Math.hypot(p.x - playerPos.x, p.z - playerPos.z))
      const dirs = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']
      const ang = Math.atan2(p.x - playerPos.x, -(p.z - playerPos.z))
      const dir = dirs[((Math.round((ang / (Math.PI * 2)) * 8) % 8) + 8) % 8]
      useMap.getState().setWaypoint({ x: p.x, z: p.z, label: p.name })
      useNarration.getState().tell({ title: p.name, tone: 'story', lines: [`The sign points ${dir}, about ${d} m. Cairns mark the way.`, 'You\'ve set it as a waypoint. It shows on your map.'] })
      break
    }
    case 'stone': {
      useNarration.getState().tell({ title: 'An old stone', tone: 'story', lines: [LORE[t.n % LORE.length]] })
      spatialSound('chime', ...at(), { gain: 0.35, rate: 0.5 })
      break
    }
    case 'well': {
      // Haul up the bucket: drink, and fill your flask
      spatialSound('creak', ...at(), { gain: 0.6, rate: 1.4 })
      window.setTimeout(() => spatialSound('splash', ...at(), { gain: 0.8 }), 900)
      const s = useSurvival.getState()
      s.change({ water: 45 }); s.setFlask(3)
      playPickup()
      say('You haul up the old bucket. The water is ice-cold and tastes of stone. You drink, and fill your flask.')
      break
    }
    case 'shrine': {
      markUsed(t)
      useSurvival.getState().change({ warmth: 18, health: 6 })
      spatialSound('chime', ...at(), { gain: 0.5, rate: 0.75 })
      say(pick(SHRINE_LINES))
      break
    }
    case 'woodpile': {
      markUsed(t); give('wood', 3); playPickup()
      spatialSound('thud', ...at(), { gain: 0.7 })
      say('You take an armful of split firewood. (+3 wood) Someone keeps this pile stocked. You never see who.')
      break
    }
    case 'mushlog': {
      markUsed(t); give('mushroom', 2); playPickup()
      spatialSound('rustle', ...at(), { gain: 0.5, rate: 0.9 })
      say('You pick a handful of the pale mushrooms off the mossy log. (+2 mushrooms) They\'ll grow back.')
      break
    }
  }
}

const REACH: Record<ThingType, number> = { bush: 1.9, flowers: 1.6, chime: 1.8, drum: 1.7, dig: 1.7, hive: 2.4, nest: 2.4, sign: 2.2, stone: 2.0, well: 1.9, shrine: 1.6, woodpile: 1.7, mushlog: 2.2 }
function labelFor(t: Thing): string | null {
  switch (t.type) {
    case 'bush': return ready(t) ? 'Pick berries' : null
    case 'flowers': return ready(t) ? 'Pick wildflowers' : null
    case 'chime': return 'Ring the wind chimes'
    case 'drum': return 'Drum on the hollow log'
    case 'dig': return ready(t) ? 'Dig the loose earth' : null
    case 'hive': return ready(t) ? 'Take honey from the hive' : null
    case 'nest': return ready(t) ? 'Peek into the nest' : null
    case 'sign': return 'Read the signpost'
    case 'stone': return 'Touch the old stone'
    case 'well': return 'Draw water from the well'
    case 'shrine': return ready(t) ? 'Light a candle at the shrine' : null
    case 'woodpile': return ready(t) ? 'Take firewood from the pile' : null
    case 'mushlog': return ready(t) ? 'Pick mushrooms from the mossy log' : null
  }
}

interface Inst { geo: THREE.BufferGeometry; mat: THREE.Material; mats: THREE.Matrix4[]; shadow?: boolean; key: string }
const _o = new THREE.Object3D()
const mtx = (x: number, y: number, z: number, ry: number, sx: number, sy = sx, sz = sx, rx = 0, rz = 0) => {
  _o.position.set(x, y, z); _o.rotation.set(rx, ry, rz, 'YXZ'); _o.scale.set(sx, sy, sz); _o.updateMatrix(); return _o.matrix.clone()
}
const HIDE = new THREE.Matrix4().makeScale(0, 0, 0)

export default function ForestThings() {
  const shrub = useGLTF(SHRUB_URL)
  const rock = useGLTF(ROCK_URL)
  const things = useMemo(() => getThings(), [])
  setSignNames(PLACES.slice(0, SIGN_ROWS).map((p) => p.name))
  const M = thingMats(), S = thingShapes()

  // The scanned shrub's four variants, and two of the mossy rocks, baked in place
  const scans = useMemo(() => {
    const bake = (scene: THREE.Object3D) => {
      scene.updateMatrixWorld(true)
      const out: { geo: THREE.BufferGeometry; mat: THREE.Material; name: string }[] = []
      scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) out.push({ geo: m.geometry.clone().applyMatrix4(m.matrixWorld), mat: m.material as THREE.Material, name: m.name }) })
      return out
    }
    const sh = bake(shrub.scene)
    const rk = bake(rock.scene)
    const rockMat = (rk[0].mat as THREE.MeshStandardMaterial).clone(); rockMat.userData.rfNoLift = true
    const tall = rk.find((r) => r.name.startsWith('medium')) ?? rk[0]
    const small = rk.find((r) => r.name === 'modelShape') ?? rk[1] ?? rk[0]
    return { shrubs: sh.map((s) => s.geo), shrubMat: shrubMaterial(sh[0].mat), tall: tall.geo, small: small.geo, rockMat }
  }, [shrub, rock])
  const heads = useMemo(() => [0, 1, 2, 3].map(headGeometry), [])
  const labels = useMemo(() => Array.from({ length: SIGN_ROWS }, (_, row) => {
    const g = S.label.clone()
    const uv = g.attributes.uv as THREE.BufferAttribute
    for (let i = 0; i < uv.count; i++) uv.setY(i, (SIGN_ROWS - 1 - row + uv.getY(i)) / SIGN_ROWS)
    uv.needsUpdate = true
    return g
  }), [S])

  const byType = useMemo(() => {
    const r = {} as Record<ThingType, Thing[]>
    for (const t of things) (r[t.type] ??= []).push(t)
    return r
  }, [things])
  const of = (k: ThingType) => byType[k] ?? []

  /** Every instanced part: where each copy goes (given whether its thing is ready). */
  const build = (): Inst[] => {
    const list: Inst[] = []
    const add = (key: string, geo: THREE.BufferGeometry, mat: THREE.Material, mats: THREE.Matrix4[], shadow = false) => list.push({ key, geo, mat, mats, shadow })
    // Bushes: a dense leafy body, with a few scanned sprigs round its foot and
    // bunches of berries sitting on the outside of the leaves
    const shrubM: THREE.Matrix4[][] = scans.shrubs.map(() => [])
    const BV = bushVariants()
    const bodyM: THREE.Matrix4[][] = BV.map(() => [])
    const berryM: THREE.Matrix4[] = []
    const _v = new THREE.Vector3()
    for (const t of of('bush')) {
      const y = groundY(t), v = t.id % BV.length
      const body = mtx(t.x, y, t.z, t.rot, t.s)
      bodyM[v].push(body)
      shrubM[t.id % scans.shrubs.length].push(mtx(t.x + Math.cos(t.rot) * 0.55, y, t.z - Math.sin(t.rot) * 0.55, t.rot + 1, 1.8 * t.s))
      shrubM[(t.id + 1) % scans.shrubs.length].push(mtx(t.x - Math.cos(t.rot) * 0.5, y, t.z + Math.sin(t.rot) * 0.5, t.rot + 2.5, 1.6 * t.s))
      for (const b of BV[v].berries) {
        _v.copy(b).applyMatrix4(body)
        berryM.push(ready(t) ? mtx(_v.x, _v.y, _v.z, 0, 0.85 + ((b.x * 97) % 0.3)) : HIDE)
      }
    }
    BV.forEach((b, i) => add(`bush${i}`, b.geo, bushLeafMat(), bodyM[i], true))
    // Wildflowers: a little leafy clump with stems and heads of one or two kinds
    const stemM: THREE.Matrix4[] = [], headM: THREE.Matrix4[][] = [[], [], [], []]
    for (const t of of('flowers')) {
      const y = groundY(t)
      shrubM[3 % scans.shrubs.length].push(mtx(t.x, y, t.z, t.rot, 1.4 * t.s, 0.9 * t.s, 1.4 * t.s))
      const kinds = [t.id % 4, (t.id + 1 + (t.id % 2)) % 4]
      for (let k = 0; k < 12; k++) {
        const a = t.rot + k * 2.399, r = (0.06 + (k % 5) * 0.07) * t.s, h = (0.24 + ((k * 5 + t.id) % 4) * 0.07) * t.s
        const x = t.x + Math.cos(a) * r, z = t.z + Math.sin(a) * r
        const on = ready(t)
        stemM.push(on ? mtx(x, y, z, 0, 1, h, 1, Math.sin(a) * 0.12, Math.cos(a) * 0.12) : HIDE)
        headM[kinds[k % 2]].push(on ? mtx(x + Math.cos(a) * 0.012, y + h, z + Math.sin(a) * 0.012, a, 0.8 + (k % 3) * 0.15, 1, 0.8 + (k % 3) * 0.15, -0.25, 0) : HIDE)
      }
    }
    scans.shrubs.forEach((g, i) => add(`shrub${i}`, g, scans.shrubMat, shrubM[i], true))
    add('berries', S.berry, M.berry, berryM)
    add('stems', S.stem, M.stem, stemM)
    heads.forEach((g, i) => add(`heads${i}`, g, M.petals, headM[i]))
    // Old stones: a tall mossy scan with a smaller one leaning on it
    add('stoneTall', scans.tall, scans.rockMat, of('stone').map((t) => mtx(t.x, groundY(t) - 0.1, t.z, t.rot, 0.62 * t.s, 0.95 * t.s, 0.5 * t.s)), true)
    add('stoneSmall', scans.small, scans.rockMat, of('stone').map((t) => mtx(t.x + Math.cos(t.rot) * 0.8, groundY(t) - 0.12, t.z - Math.sin(t.rot) * 0.8, t.rot + 1.3, 0.38 * t.s)), true)
    // Drum logs
    const drums = of('drum').map((t) => mtx(t.x, groundY(t), t.z, t.rot, t.s))
    add('drumLog', S.log, M.bark, drums, true)
    add('drumEnds', S.ends, M.endGrain, drums)
    add('drumIn', S.inside, M.hollow, drums)
    add('drumSticks', S.sticks, M.darkBark, drums)
    // Chime posts (the tubes are separate: they swing)
    add('chimePost', S.chimePost, M.bark, of('chime').map((t) => mtx(t.x, groundY(t), t.z, t.rot, 1)), true)
    // Signposts
    const signs = of('sign').map((t) => mtx(t.x, groundY(t), t.z, t.rot, 1))
    add('signPost', S.signPost, M.bark, signs, true)
    add('signBoard', S.board, M.planks, signs, true)
    // Dig spots
    add('mound', S.mound, M.soil, of('dig').map((t) => mtx(t.x, groundY(t) - 0.02, t.z, t.rot, t.s, ready(t) ? t.s : t.s * 0.35, t.s)))
    add('digStick', S.digStick, M.darkBark, of('dig').map((t) => (ready(t) ? mtx(t.x, groundY(t), t.z, t.rot, t.s) : HIDE)))
    add('flag', S.flag, M.cloth, of('dig').map((t) => (ready(t) ? mtx(t.x, groundY(t), t.z, t.rot, t.s) : HIDE)))
    // Hives and nests on the trunks
    const hives = of('hive').map((t) => mtx(t.x, groundY(t) + t.h, t.z, t.rot, ready(t) ? 1 : 0.75))
    add('hive', S.hive, M.hive, hives, true)
    add('hiveHole', S.hole, M.hiveHole, hives)
    const nests = of('nest').map((t) => mtx(t.x, groundY(t) + t.h, t.z, t.rot, nestScale(t)))
    add('nest', S.nest, M.twigs, nests, true)
    add('nestBase', S.nestBase, M.twigs, nests)
    add('nestLining', S.nestLining, M.lining, nests)
    add('fork', S.fork, M.darkBark, nests)
    const eggs: THREE.Matrix4[] = []
    for (const t of of('nest')) {
      const y = groundY(t) + t.h
      const ns = nestScale(t)
      for (let k = 0; k < 3; k++) {
        const a = t.rot + k * 2.1, ox = Math.sin(t.rot) * NEST_OUT * ns + Math.cos(a) * 0.05 * ns, oz = Math.cos(t.rot) * NEST_OUT * ns + Math.sin(a) * 0.05 * ns
        eggs.push(ready(t) ? mtx(t.x + ox, y + (NEST_UP + 0.075) * ns, t.z + oz, a, 1.05 * ns, 1.05 * ns, 1.05 * ns, 0.5) : HIDE)
      }
    }
    add('eggs', S.egg, M.speckled, eggs)
    // Wells
    const wells = of('well').map((t) => mtx(t.x, groundY(t), t.z, t.rot, 1))
    add('wellRing', S.wellRing, M.stoneWall, wells, true)
    add('wellIn', S.wellIn, M.hollow, wells)
    add('wellTop', S.wellTop, M.stoneWall, wells)
    add('wellWater', S.wellWater, M.water, wells)
    add('wellFrame', S.wellFrame, M.bark, wells, true)
    add('wellRoof', S.wellRoof, M.planks, wells, true)
    add('bucket', S.bucket, M.planks, wells)
    add('rope', S.rope, M.cord, wells)
    // Shrines (the flame only while it's lit)
    const shrines = of('shrine').map((t) => mtx(t.x, groundY(t), t.z, t.rot, 1))
    add('shrinePost', S.shrinePost, M.darkBark, shrines, true)
    add('shrineBox', S.shrineBox, M.planks, shrines, true)
    add('candle', S.candle, M.wax, shrines)
    add('candleFlame', S.candleFlame, M.flame, of('shrine').map((t) => (ready(t) ? HIDE : mtx(t.x, groundY(t), t.z, t.rot, 1))))
    // Woodpiles (shrink to a few logs when you've taken from them)
    const piles = of('woodpile').map((t) => mtx(t.x, groundY(t), t.z, t.rot, t.s, ready(t) ? t.s : t.s * 0.35, t.s))
    add('woodLogs', S.woodLogs, M.bark, piles, true)
    add('woodEnds', S.woodEnds, M.endGrain, piles)
    add('stakes', S.stakes, M.darkBark, of('woodpile').map((t) => mtx(t.x, groundY(t), t.z, t.rot, t.s)), true)
    // Mossy logs, with shelf fungus always, and little caps while they're ready
    const mlogs = of('mushlog').map((t) => mtx(t.x, groundY(t), t.z, t.rot, t.s))
    add('mLog', S.mLog, M.bark, mlogs, true)
    add('mossCap', S.mossCap, M.moss, mlogs)
    const shelfM: THREE.Matrix4[] = [], capM: THREE.Matrix4[] = []
    for (const t of of('mushlog')) {
      const y = groundY(t), cs = Math.cos(t.rot), sn = Math.sin(t.rot)
      for (let k = 0; k < 4; k++) {
        const along = (-0.9 + k * 0.6) * t.s, side = (k % 2 ? 1 : -1) * S.LR * 0.95 * t.s
        shelfM.push(mtx(t.x + along * cs + side * sn, y + (0.25 + (k % 2) * 0.12) * t.s, t.z - along * sn + side * cs, t.rot + (k % 2 ? 0 : Math.PI), t.s))
      }
      for (let k = 0; k < 9; k++) {
        const along = (-1.1 + k * 0.27) * t.s, side = ((k * 5) % 3 - 1) * 0.12 * t.s
        capM.push(ready(t) ? mtx(t.x + along * cs + side * sn, y + S.LR * 1.72 * t.s, t.z - along * sn + side * cs, k, 1 + (k % 3) * 0.25) : HIDE)
      }
    }
    add('shelf', S.shelf, M.paleCap, shelfM)
    add('smallCaps', S.smallCap, M.paleCap, capM)
    return list
  }

  const refs = useRef<Record<string, THREE.InstancedMesh | null>>({})
  const initial = useMemo(build, [scans])  // eslint-disable-line react-hooks/exhaustive-deps
  const apply = (list: Inst[]) => {
    for (const p of list) {
      const m = refs.current[p.key]
      if (!m) continue
      p.mats.forEach((x, i) => m.setMatrixAt(i, x))
      m.instanceMatrix.needsUpdate = true
      m.computeBoundingSphere()
    }
  }
  const sig = useRef('')
  const signature = () => things.map((t) => (ready(t) ? '1' : '0')).join('')

  // ── Chime tubes: five per chime, hanging from the arm, swinging when rung ──
  const chimes = of('chime')
  const tubes = useRef<THREE.InstancedMesh>(null)
  const cords = useRef<THREE.InstancedMesh>(null)
  const LEN = [0.55, 0.72, 0.46, 0.85, 0.63]
  const placeTubes = (time: number) => {
    const tm = tubes.current, cm = cords.current
    if (!tm || !cm) return
    let i = 0
    for (const t of chimes) {
      const y = groundY(t), sw = swing.get(t.id) ?? 0
      const ax = Math.cos(t.rot), az = -Math.sin(t.rot)          // the arm points along the post's local +X
      for (let k = 0; k < 5; k++) {
        const along = 0.25 + k * 0.17
        const px = t.x + ax * along, pz = t.z + az * along, top = y + 2.25
        const a = sw * 0.35 * Math.sin(time * (7 + k) + k * 1.7), b = sw * 0.2 * Math.cos(time * (5.5 + k * 0.7) + k)
        cm.setMatrixAt(i, mtx(px, top, pz, t.rot, 1, 0.16, 1, a, b))
        const dy = 0.16
        tm.setMatrixAt(i, mtx(px + Math.sin(b) * dy, top - dy * Math.cos(a), pz - Math.sin(a) * dy, t.rot, 1, LEN[k], 1, a, b))
        i++
      }
    }
    tm.instanceMatrix.needsUpdate = true; cm.instanceMatrix.needsUpdate = true
    tm.computeBoundingSphere(); cm.computeBoundingSphere()
  }

  useEffect(() => {
    apply(initial); placeTubes(0); sig.current = signature()
    const offs = things.map((t) => addSpot({ id: `ft:${t.id}`, x: t.x, z: t.z, r: REACH[t.type], label: () => labelFor(t), act: () => { actFor(t); apply(build()); sig.current = signature() } }))
    return () => offs.forEach((o) => o())
  }, [initial])  // eslint-disable-line react-hooks/exhaustive-deps

  const check = useRef(0)
  useFrame((state, dt) => {
    // Chimes swing and settle
    if (swing.size) {
      for (const [id, v] of swing) { const n = v * Math.exp(-0.55 * dt); if (n < 0.01) swing.delete(id); else swing.set(id, n) }
      placeTubes(state.clock.elapsedTime)
      if (!swing.size) placeTubes(0)
    }
    check.current -= dt
    if (check.current > 0) return
    check.current = 3
    // Things grow back as the days pass
    const s = signature()
    if (s !== sig.current) { sig.current = s; apply(build()) }
    // Bees hum when you're close to a hive
    for (const t of of('hive')) {
      if (ready(t) && Math.hypot(t.x - playerPos.x, t.z - playerPos.z) < 7 && Math.random() < 0.6) spatialSound('buzz', t.x, groundY(t) + t.h, t.z, { gain: 0.5 })
    }
  })

  return (
    <>
      {initial.map((p) => p.mats.length > 0 && (
        <instancedMesh key={p.key} ref={(r) => { refs.current[p.key] = r }} args={[p.geo, p.mat, p.mats.length]} castShadow={p.shadow} receiveShadow />
      ))}
      {chimes.length > 0 && <instancedMesh ref={tubes} args={[S.tube, M.brass, chimes.length * 5]} castShadow />}
      {chimes.length > 0 && <instancedMesh ref={cords} args={[S.cordG, M.cord, chimes.length * 5]} />}
      {/* The place names, burnt into both faces of each sign's board */}
      {of('sign').map((t) => (
        <group key={t.id} position={[t.x, groundY(t), t.z]} rotation={[0, t.rot, 0]}>
          <mesh geometry={labels[Math.min(SIGN_ROWS - 1, t.n)]} material={M.carving} position={[0.032, 1.65, 0.48]} />
          <mesh geometry={labels[Math.min(SIGN_ROWS - 1, t.n)]} material={M.carving} position={[-0.032, 1.65, 0.48]} rotation={[0, Math.PI, 0]} />
        </group>
      ))}
    </>
  )
}
useGLTF.preload(SHRUB_URL)
useGLTF.preload(ROCK_URL)