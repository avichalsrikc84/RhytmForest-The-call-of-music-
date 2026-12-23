import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useSurvival, CLUES, type ClueId } from '../../world/survival'
import { useCraft, type Material } from '../../world/crafting'
import { addSpot, findSpot, useInteract, allSpots } from '../../world/interact'
import { threats, useThreat } from '../../world/threats'
import { useNarration } from '../../world/narration'
import { useNight, night, isIndoors } from '../../world/night'
import { gameClock, daylight } from '../../world/timeOfDay'
import { playerPos, cabinDoor } from '../../world/shared'
import { CAMPFIRE_XZ, terrainHeight, SEATS } from '../../world/layout'
import { PLACE } from '../../world/places'
import { pondSpots, pondReady, POND_BENCH, POND_WATER_Y, POND_CENTRE } from '../../world/pondGround'
import { useForestStore } from '../../store/useForestStore'
import { useSongTrees } from '../../world/songTrees'
import { startObjectives, planDay, difficulty, todaysPlan, taskDone, DAYS } from '../../world/objectives'
import { playPickup } from './footsteps'
import { cinematic } from '../../world/cinematic'
import { castRod } from './FishingRod'
import { isFree } from '../../world/mode'

/**
 * Keeping yourself alive, and the things you can do around the forest.
 *
 * Needs change with the forest's own clock: hunger and thirst grow through
 * the day (faster as the days go on), the cold bites outside at night, and a
 * fire warms you. Q eats (cooked by a fire, it does you more good), R drinks
 * from your flask. E does whatever the spot you're standing at offers.
 */
const say = (t: string) => useSongTrees.getState().showToast(t)
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)]
/** The cabin's hearth (where you stand to feed the fire). */
const HEARTH = { x: -6.85, z: 1.25 }
/** Outside the south window, where the shutters hang loose. */
const SHUTTERS = { x: -6, z: 5.75 }

const bagOf = (m: Material) => useCraft.getState().bag[m] ?? 0
function spend(cost: Partial<Record<Material, number>>) {
  const c = useCraft.getState()
  if (!c.canAfford(cost)) return false
  for (const [m, n] of Object.entries(cost) as [Material, number][]) c.add(m, -n)
  return true
}
function tellClue(id: ClueId, onDone?: () => void) {
  const c = CLUES[id]
  useNarration.getState().tell({ title: c.title, lines: c.text, tone: 'story', onDone })
}
const nearFire = () =>
  Math.hypot(playerPos.x - CAMPFIRE_XZ.x, playerPos.z - CAMPFIRE_XZ.z) < 3.6 ||
  (useSurvival.getState().fuel > 0 && Math.hypot(playerPos.x - HEARTH.x, playerPos.z - HEARTH.z) < 2.6)

/** Q: eat something from your bag (mushrooms first by a fire, where you can cook them). */
function eat() {
  const s = useSurvival.getState()
  if (s.food > 96) { say('You\'re not hungry.'); return }
  const fire = nearFire()
  const order: Material[] = fire ? ['mushroom', 'berries'] : ['berries', 'mushroom']
  const m = order.find((x) => bagOf(x) > 0)
  if (!m) { say('You have nothing to eat. Gather berries or mushrooms.'); return }
  useCraft.getState().add(m, -1)
  const gain = m === 'mushroom' ? (fire ? 28 : 9) : (fire ? 20 : 13)
  s.change({ food: gain, health: fire ? 3 : 0 })
  playPickup()
  say(fire ? `You cook ${m === 'mushroom' ? 'a mushroom' : 'some berries'} over the fire and eat. (+${gain} food)`
    : `You eat ${m === 'mushroom' ? 'a raw mushroom. It tastes of earth' : 'a handful of berries'}. (+${gain} food${m === 'mushroom' ? '; cooked would be better' : ''})`)
}
/** R: drink from your flask. */
function drink() {
  const s = useSurvival.getState()
  if (s.flask <= 0) { say('Your flask is empty. Fill it at Amma\'s pond.'); return }
  if (s.water > 97) { say('You\'re not thirsty.'); return }
  s.setFlask(s.flask - 1)
  s.change({ water: 35 })
  say(`You drink from your flask. (${s.flask - 1} sip${s.flask - 1 === 1 ? '' : 's'} left)`)
}

export default function Survival() {
  const last = useRef(gameClock.elapsed)
  const tick = useRef(0)
  const scan = useRef(0)
  const warned = useRef<Record<string, number>>({})
  const intro = useRef(0)

  // ── Keys and spots ────────────────────────────────────────────────────────
  useEffect(() => {
    startObjectives()
    // Dev-only handle for automated checks (removed from production builds)
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__rfSV = { useSurvival, useCraft, gameClock, useInteract, useNarration, todaysPlan, threats, useThreat, terrainHeight, pondSpots, spots: () => [...allSpots()].map((s) => ({ id: s.id, x: s.x, z: s.z, label: s.label() })) }
    const typing = () => { const a = document.activeElement; return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') }
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || typing() || e.ctrlKey || !useNight.getState().awake || useNarration.getState().now) return
      if (e.code === 'KeyQ') eat()
      else if (e.code === 'KeyR') drink()
    }
    window.addEventListener('keydown', onKey)

    const offs = [
      // The cabin hearth: feed the fire
      addSpot({
        id: 'hearth', x: HEARTH.x, z: HEARTH.z, r: 1.5,
        label: () => {
          const f = useSurvival.getState().fuel
          const state = f <= 0 ? 'The fire is cold' : `The fire has ${Math.ceil(f)} hour${Math.ceil(f) === 1 ? '' : 's'} left`
          return bagOf('wood') >= 3 ? `${state}. Feed it (3 wood)` : `${state}. It needs 3 firewood (you have ${bagOf('wood')})`
        },
        act: () => {
          if (useSurvival.getState().fuel > 20) { say('The fire is roaring. It doesn\'t need more yet.'); return }
          if (!spend({ wood: 3 })) { say('You need 3 firewood. Woodpiles stand out in the forest: take firewood from them.'); return }
          useSurvival.getState().addFuel(10)
          useSurvival.getState().flag('fireStocked')
          playPickup()
          say('You stack the wood and blow on the embers. The fire catches, and the cabin fills with warm light.')
        },
      }),
      // The loose shutters on the south window
      addSpot({
        id: 'shutters', x: SHUTTERS.x, z: SHUTTERS.z, r: 1.9,
        label: () => (useSurvival.getState().flags.shutters ? null
          : `Mend the loose shutters (4 wood, 3 stones; you have ${bagOf('wood')} and ${bagOf('stone')})`),
        act: () => {
          if (!spend({ wood: 4, stone: 3 })) { say('You need 4 firewood and 3 stones to mend the shutters.'); return }
          useSurvival.getState().flag('shutters')
          playPickup()
          say('You wedge the shutters with stones and nail planks across them. It won\'t get in this way.')
        },
      }),
      // Baba's trunk at the workshop
      addSpot({
        id: 'trunk', x: PLACE.shed.x + 1.9, z: PLACE.shed.z - 0.4, r: 2,
        label: () => (useSurvival.getState().kit.includes('compass') ? null : 'Search Baba\'s old trunk'),
        act: () => {
          useSurvival.getState().give('compass')
          useSurvival.getState().addClue('compass')
          useCraft.getState().add('herbs', 1)
          playPickup()
          tellClue('compass')
          say('You found Baba\'s compass (and a bundle of dried herbs).')
        },
      }),
      // Dadi's altar: an offering, her story, her map
      addSpot({
        id: 'altar', x: PLACE.stones.x, z: PLACE.stones.z, r: 3,
        label: () => {
          const s = useSurvival.getState()
          if (!s.flags.offered) return bagOf('herbs') >= 1 && bagOf('mushroom') >= 1
            ? 'Leave an offering on the altar (1 herbs, 1 mushroom)'
            : `The altar wants an offering: 1 herbs and 1 mushroom (you have ${bagOf('herbs')} and ${bagOf('mushroom')})`
          if (!s.clues.includes('dadi')) return 'Kneel by the altar and listen'
          if (!s.kit.includes('map')) return 'Take Dadi\'s map from the altar'
          return null
        },
        act: () => {
          const s = useSurvival.getState()
          if (!s.flags.offered) {
            if (!spend({ herbs: 1, mushroom: 1 })) { say('You need 1 herbs and 1 mushroom to leave as an offering.'); return }
            s.flag('offered')
            say('You lay the herbs and the mushroom on the stone. Candles you didn\'t see before are burning. The stones are listening.')
          } else if (!s.clues.includes('dadi')) {
            tellClue('dadi', () => useSurvival.getState().addClue('dadi'))
          } else if (!s.kit.includes('map')) {
            s.give('map')
            playPickup()
            useNarration.getState().tell({
              title: 'Dadi\'s map', tone: 'story',
              lines: [
                'A map, drawn by hand on soft old paper: the cabin, the pond, the stones, the den, all of it.',
                'And one thing that isn\'t on any path: a dotted line from her tree, south, through the deep woods, to the edge of the paper. A word is written there, very small: ROAD.',
              ],
            })
          }
        },
      }),
      // The ranger camp: his supplies, and his logbook
      addSpot({
        id: 'campkit', x: PLACE.camp.x - 3.3, z: PLACE.camp.z + 1.3, r: 1.9,
        label: () => { const k = useSurvival.getState().kit; return k.includes('rope') && k.includes('lantern') ? null : 'Salvage the ranger\'s supplies' },
        act: () => {
          const s = useSurvival.getState()
          s.give('rope'); s.give('lantern')
          useCraft.getState().add('berries', 2)
          s.setFlask(3)
          playPickup()
          say('You take his rope and his storm lantern. There are dried berries in a tin, and his water can is still full: your flask is topped up.')
        },
      }),
      addSpot({
        id: 'logbook', x: PLACE.camp.x - 3.1, z: PLACE.camp.z + 0.1, r: 1.5,
        label: () => (useSurvival.getState().clues.includes('logbook') ? null : 'Read the ranger\'s logbook'),
        act: () => tellClue('logbook', () => useSurvival.getState().addClue('logbook')),
      }),
      // The Hollow: the carvings, and its rare glowing mushrooms
      addSpot({
        id: 'carvings', x: PLACE.hollow.x - 1.3, z: PLACE.hollow.z + 1.0, r: 2.2,
        label: () => (useSurvival.getState().clues.includes('carvings') ? null : 'Look at the marks on the dead tree'),
        act: () => tellClue('carvings', () => useSurvival.getState().addClue('carvings')),
      }),
      addSpot({
        id: 'glowcaps', x: PLACE.hollow.x + 1.3, z: PLACE.hollow.z + 1.5, r: 1.8,
        label: () => (useSurvival.getState().flags[`hollowCaps:${gameClock.day}`] ? null : 'Pick the glowing mushrooms'),
        act: () => {
          useSurvival.getState().flag(`hollowCaps:${gameClock.day}`)
          useCraft.getState().add('glowshroom', 2)
          playPickup()
          say('You pick two glowing mushrooms. They\'re cold, and they hum faintly in your hand. (They\'ll grow back.)')
        },
      }),
    ]
    return () => { window.removeEventListener('keydown', onKey); offs.forEach((o) => o()) }
  }, [])

  // ── The pond: water, and something in the shallows ────────────────────────
  const pond = useRef<{ water: { x: number; z: number } | null; glint: { x: number; z: number } | null }>({ water: null, glint: null })
  const glint = useRef<THREE.Sprite>(null)
  const fishing = useRef(false)
  const glintMat = useMemo(() => {
    const c = document.createElement('canvas'); c.width = c.height = 64
    const g = c.getContext('2d')!
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.15, 'rgba(255,248,220,0.9)'); grd.addColorStop(1, 'rgba(255,240,200,0)')
    g.fillStyle = grd; g.fillRect(0, 0, 64, 64)
    g.fillStyle = 'rgba(255,255,255,0.9)'; g.fillRect(31, 4, 2, 56); g.fillRect(4, 31, 56, 2)
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace
    const m = new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
    m.userData.rfNoLift = true
    return m
  }, [])
  useEffect(() => {
    let offs: (() => void)[] = []
    const setUp = () => {
      const bank = pondSpots('bank').filter((s) => s.shore < 0.9)
      if (!bank.length) return false
      // Water: the edge nearest the bench. The glint: the far side.
      let w = bank[0], wd = Infinity, gl = bank[0], gd = -Infinity
      for (const s of bank) {
        const d = Math.hypot(s.x - POND_BENCH.x, s.z - POND_BENCH.z)
        if (d < wd) { wd = d; w = s }
        if (d > gd && d < 30) { gd = d; gl = s }
      }
      pond.current = { water: w, glint: gl }
      // A second spot along the bank, to fish from
      const fishAt = bank.find((s) => Math.hypot(s.x - w.x, s.z - w.z) > 6 && Math.hypot(s.x - w.x, s.z - w.z) < 16 && Math.hypot(s.x - gl.x, s.z - gl.z) > 6) ?? bank[Math.floor(bank.length / 2)]
      offs = [
        addSpot({
          id: 'pondwater', x: w.x, z: w.z, r: 2.4,
          label: () => {
            const s = useSurvival.getState()
            return s.flask < 3 ? `Fill your flask (${s.flask}/3)` : s.water < 95 ? 'Drink from the pond' : null
          },
          act: () => {
            const s = useSurvival.getState()
            if (s.flask < 3) {
              s.setFlask(3); s.count('water:filled'); s.change({ water: 20 })
              say('You kneel at the edge, drink, and fill your flask. The water is cold and clear. (R to drink later)')
            } else { s.change({ water: 40 }); say('You drink deeply from the pond.') }
            playPickup()
          },
        }),
        addSpot({
          id: 'pondfish', x: fishAt.x, z: fishAt.z, r: 2.6,
          label: () => (fishing.current ? null : 'Cast a fishing line'),
          act: () => {
            if (fishing.current) return
            fishing.current = true
            // Cast out over the water, toward the middle of the pond
            const dx = POND_CENTRE.x - fishAt.x, dz = POND_CENTRE.z - fishAt.z, dl = Math.hypot(dx, dz) || 1
            const tx = fishAt.x + (dx / dl) * 6.5, tz = fishAt.z + (dz / dl) * 6.5
            const bite = Math.random() < 0.72
            const roll = Math.random()
            say('You bait the hook with a berry and cast out…')
            castRod(tx, tz, bite, () => {
              fishing.current = false
              if (bite) {
                const kind = roll < 0.55 ? 'a plump trout' : roll < 0.85 ? 'a silver carp' : 'a golden koi (you let it go, and it winks away into the weeds)'
                useSurvival.getState().count('fish')
                if (roll < 0.85) { useSurvival.getState().change({ food: 18 }); say(`You land ${kind}, and cook it by the water. (+food)`) }
                else say(`You land ${kind}.`)
                playPickup()
              } else say(pick(['The float dips… and the fish is gone, berry and all.', 'Nothing bites. A swan watches you with open disdain.', 'You reel in a boot. An old, very small boot.']))
            })
          },
        }),
        addSpot({
          id: 'locket', x: gl.x, z: gl.z, r: 2.2,
          label: () => (useSurvival.getState().clues.includes('locket') ? null : 'Reach into the shallows'),
          act: () => {
            playPickup()
            tellClue('locket', () => useSurvival.getState().addClue('locket'))
          },
        }),
      ]
      return true
    }
    let t = 0
    const tryIt = () => { if (pondReady() && setUp()) return; t = window.setTimeout(tryIt, 2000) }
    tryIt()
    return () => { clearTimeout(t); offs.forEach((o) => o()) }
  }, [])

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    const ns = useNight.getState()
    // The glint at the pond: a sparkle that catches the light, until you find what it is
    const g = glint.current, gp = pond.current.glint
    if (g) {
      const show = !!gp && !useSurvival.getState().clues.includes('locket') && Math.hypot(playerPos.x - (gp?.x ?? 0), playerPos.z - (gp?.z ?? 0)) < 70
      g.visible = show
      if (show && gp) {
        g.position.set(gp.x, POND_WATER_Y + 0.08, gp.z)
        const tw = Math.max(0, Math.sin(state.clock.elapsedTime * 2.3) * Math.sin(state.clock.elapsedTime * 3.7 + 1))
        g.scale.setScalar(0.25 + tw * 0.45)
        glintMat.opacity = 0.35 + tw * 0.65
      }
    }

    // ── What E would do here (a few times a second) ──
    scan.current -= dt
    if (scan.current <= 0) {
      scan.current = 0.2
      const seated = useForestStore.getState().seated
      let { spot, label } = ns.awake && !seated ? findSpot(playerPos.x, playerPos.z) : { spot: null, label: null }
      // A seat right beside you is what E does (its own prompt shows): no second prompt for something further off
      const f = useForestStore.getState()
      const seat = f.nearSeat ? SEATS.find((x) => x.id === f.seatId) : undefined
      if (spot && seat && Math.hypot(playerPos.x - seat.x, playerPos.z - seat.z) < Math.hypot(playerPos.x - spot.x, playerPos.z - spot.z)) { spot = null; label = null }
      const cur = useInteract.getState()
      if (cur.near !== spot || cur.label !== label) cur.set(spot, label)
    }

    // Free play: no needs, no tasks, no days to survive
    if (isFree()) { last.current = gameClock.elapsed; return }

    // ── Needs, a few times a second, by the forest's clock ──
    tick.current += dt
    if (tick.current < 0.25) return
    const step = tick.current
    tick.current = 0
    const s = useSurvival.getState()
    const nowH = gameClock.elapsed
    let dh = nowH - last.current
    last.current = nowH
    if (dh < 0 || dh > 30) dh = 0                        // a new game, or a load
    // Slept (or lay there a long time): hungry and thirsty, but rested
    if (dh > 1.5) {
      s.burnFuel(dh)
      s.change({ food: -dh * 1.6, water: -dh * 2, health: dh * 2.5, warmth: s.fuel > 0 ? 25 : -10 })
      return
    }
    // The day planner: a new day's intro when you're up and about
    const d = planDay()
    if (ns.awake && !cinematic.active && intro.current !== d && !useNarration.getState().now && !s.flags[`intro:${d}`]) {
      intro.current = d
      s.flag(`intro:${d}`)
      const plan = DAYS[d - 1]
      useNarration.getState().tell({ title: `Day ${d} of 6 · ${plan.title}`, lines: plan.intro, tone: 'day', kicker: 'Your tasks for today are in the corner (Tab to show or hide).' })
    }
    // A day's tasks all done: what you've learned
    const { today } = todaysPlan(true)
    if (today.tasks.every(taskDone) && s.flag(`daydone:${d}`)) useSongTrees.getState().showToast(`Day ${d}: all done. ${today.done}`, today.done)

    if (!ns.awake || dh <= 0) return
    const harder = 1 + difficulty() * 0.6
    const indoors = isIndoors(playerPos.x, playerPos.z)
    const dark = daylight.fireflies > 0.5
    const byCampfire = Math.hypot(playerPos.x - CAMPFIRE_XZ.x, playerPos.z - CAMPFIRE_XZ.z) < 4.5
    const byHearth = indoors && s.fuel > 0
    // Warmth: a fire warms you; the cabin keeps some of the cold out; the night outside bites
    let warm: number
    if (byCampfire || byHearth) warm = 28
    else if (indoors) warm = dark ? -2 : 2
    else warm = dark ? -11 * harder : (s.warmth < 70 ? 6 : 0)
    s.burnFuel(dh)
    const starving = s.food <= 0, parched = s.water <= 0, freezing = s.warmth < 12
    let health = 0
    if (starving) health -= 6
    if (parched) health -= 8
    if (freezing) health -= 6
    if (!starving && !parched && !freezing && s.food > 45 && s.water > 45 && s.warmth > 40) health += 3
    s.change({ food: -3.2 * harder * dh, water: -4.4 * harder * dh, warmth: warm * dh, health: health * dh })

    // Latch "bolted the door before midnight" and "ready for the journey"
    if ((gameClock.hour >= 19 || gameClock.hour < 4) && cabinDoor.locked && indoors) s.flag('bolted')
    if (gameClock.day >= 6 && s.food > 60 && s.water > 60) s.flag('ready')
    // Watching the pond from the bench
    const fs = useForestStore.getState()
    if (fs.seated && fs.seatId === 'pond') s.count('pond:watch', step)

    // A word when you're getting into trouble (not too often)
    const now = state.clock.elapsedTime
    const warn = (k: string, text: string) => { if ((warned.current[k] ?? -999) < now - 90) { warned.current[k] = now; say(text) } }
    if (s.food < 18) warn('food', s.food <= 0 ? 'You\'re starving. Eat something (Q) or you\'ll collapse.' : 'Your stomach aches. Eat something soon (Q).')
    if (s.water < 18) warn('water', s.water <= 0 ? 'You\'re parched and dizzy. Drink (R), or get to the pond.' : 'Your mouth is dry. Drink something soon (R).')
    if (s.warmth < 22) warn('warmth', 'You\'re shaking with cold. Get to a fire.')

    // ── Collapse: you wake up in the cabin, weak, with less than you carried ──
    if (s.health <= 0 && !night.active) {
      const bag = useCraft.getState().bag
      for (const m of ['wood', 'berries', 'mushroom', 'stone'] as Material[]) {
        const n = bag[m] ?? 0
        if (n > 0) useCraft.getState().add(m, -Math.ceil(n / 2))
      }
      useSurvival.setState({ health: 35, food: Math.max(s.food, 30), water: Math.max(s.water, 30), warmth: Math.max(s.warmth, 55), collapsed: true })
      s.change({})
      night.respawn++
      useNight.getState().sleep(`You collapsed${s.hurtBy ? ` (${s.hurtBy})` : ''}. Somehow you woke up back in the cabin, weak, and some of what you carried is gone.`)
    }
  })

  const boards = useMemo(() => { const m = new THREE.MeshStandardMaterial({ color: '#6b5236', roughness: 0.95 }); m.userData.rfNoLift = true; return m }, [])
  const mended = useSurvival((s) => !!s.flags.shutters)
  return (
    <>
      <sprite ref={glint} material={glintMat} visible={false} />
      {/* Planks nailed across the shutters, once you've mended them */}
      {mended && [[-6, 5.27, 0], [-5.5, 0.13, Math.PI]].map(([x, z, ry], i) => (
        <group key={i} position={[x, terrainHeight(x, z) + 1.8, z]} rotation={[0, ry, 0]}>
          <mesh material={boards} rotation={[0, 0, 0.6]} castShadow><boxGeometry args={[1.15, 0.12, 0.04]} /></mesh>
          <mesh material={boards} rotation={[0, 0, -0.6]} position={[0, 0, 0.02]} castShadow><boxGeometry args={[1.15, 0.12, 0.04]} /></mesh>
        </group>
      ))}
    </>
  )
}
