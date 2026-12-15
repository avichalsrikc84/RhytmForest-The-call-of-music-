import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { create } from 'zustand'
import { addSpot } from '../../world/interact'
import { useCraft, type Material } from '../../world/crafting'
import { useSurvival } from '../../world/survival'
import { useSongTrees } from '../../world/songTrees'
import { CAMPFIRE_XZ, collidersNear, inCabinPlot, terrainHeight, type Collider } from '../../world/layout'
import { gameClock } from '../../world/timeOfDay'
import { spatialSound } from './beastAudio'
import { playPickup } from './footsteps'

/**
 * Living off the land, round the cabin:
 *
 *  Cooking: stand on the far side of the campfire and press E. It cooks the
 *  first meal you have everything for (each does more for you than eating
 *  things raw).
 *
 *  The garden: four beds beside the cabin. Plant berries, herbs or a
 *  mushroom (E), and half a day later (forest time) there's a crop of three
 *  to pick. Saved with the game.
 */
const say = (t: string) => useSongTrees.getState().showToast(t)
const bag = (m: Material) => useCraft.getState().bag[m] ?? 0
function spend(cost: Partial<Record<Material, number>>) {
  const c = useCraft.getState()
  if (!c.canAfford(cost)) return false
  for (const [m, n] of Object.entries(cost) as [Material, number][]) c.add(m, -n)
  return true
}
const NAME: Partial<Record<Material, string>> = { berries: 'berries', herbs: 'herbs', mushroom: 'mushroom', acorn: 'acorns', pinecone: 'pinecones' }
const costText = (c: Partial<Record<Material, number>>) => Object.entries(c).map(([m, n]) => `${n} ${NAME[m as Material] ?? m}`).join(', ')

// ── Cooking ─────────────────────────────────────────────────────────────────
interface Recipe { name: string; cost: Partial<Record<Material, number>>; food: number; water?: number; warmth?: number; health?: number; text: string }
const RECIPES: Recipe[] = [
  { name: 'mushroom stew', cost: { mushroom: 2, herbs: 1 }, food: 45, warmth: 20, health: 8, text: 'The stew bubbles in a tin over the coals. It smells like a whole autumn.' },
  { name: 'berry tart', cost: { berries: 3, acorn: 1 }, food: 32, health: 6, text: 'Crushed acorns and hot berries, baked on a flat stone. Sticky and wonderful.' },
  { name: 'herb tea', cost: { herbs: 2 }, food: 4, water: 22, warmth: 30, health: 10, text: 'You steep the herbs in boiling water. The warmth goes all the way down.' },
  { name: 'roast acorns', cost: { acorn: 3 }, food: 20, warmth: 5, text: 'The acorns crack open in the fire. Nutty, a little smoky.' },
  { name: 'pine nuts', cost: { pinecone: 2 }, food: 14, text: 'You shake the roasted cones until the little nuts fall out.' },
]
const COOK_AT = { x: CAMPFIRE_XZ.x, z: CAMPFIRE_XZ.z - 1.9 }

// ── The garden ──────────────────────────────────────────────────────────────
type Crop = 'berries' | 'herbs' | 'mushroom'
const CROPS: Crop[] = ['berries', 'herbs', 'mushroom']
const GROW_HOURS = 12
interface Bed { crop: Crop; at: number }
interface GardenStore { beds: (Bed | null)[]; set: (i: number, b: Bed | null) => void; reset: () => void }
const KEY = 'rf.garden.v1'
const load = (): (Bed | null)[] => { try { const a = JSON.parse(localStorage.getItem(KEY) || '[]'); if (Array.isArray(a)) return [0, 1, 2, 3].map((i) => a[i] ?? null) } catch { /* fresh */ } return [null, null, null, null] }
export const useGarden = create<GardenStore>((set, get) => ({
  beds: load(),
  set: (i, b) => { const beds = [...get().beds]; beds[i] = b; set({ beds }); try { localStorage.setItem(KEY, JSON.stringify(beds)) } catch { /* full */ } },
  reset: () => { set({ beds: [null, null, null, null] }); try { localStorage.removeItem(KEY) } catch { /* fine */ } },
}))
const now = () => gameClock.day * 24 + gameClock.hour
/** 0 planted … 1 ready (a new game, with its clock reset, counts as ready). */
const growth = (b: Bed) => { const d = now() - b.at; return d < 0 ? 1 : Math.min(1, d / GROW_HOURS) }

/** Four clear spots beside the cabin's west wall. */
function bedSpots() {
  const near: Collider[] = []
  const out: { x: number; z: number }[] = []
  for (const x0 of [-10.2, -11.2, -12.4]) {
    for (const z of [0.6, 2.2, 3.8, 5.4]) {
      if (out.length >= 4) break
      const ok = !inCabinPlot(x0, z, 0.9) && collidersNear(x0, z, near).every((c) => Math.hypot(x0 - c.x, z - c.z) > c.r + 1.1) &&
        out.every((o) => Math.hypot(o.x - x0, o.z - z) > 1.5)
      if (ok) out.push({ x: x0, z })
    }
    if (out.length >= 4) break
  }
  while (out.length < 4) out.push({ x: -10.5 - out.length * 1.6, z: -2 })
  return out
}

const CROP_COLOR: Record<Crop, string> = { berries: '#b3173a', herbs: '#8fd36a', mushroom: '#c8a272' }

export default function Homestead() {
  const spots = useMemo(bedSpots, [])
  const beds = useGarden((s) => s.beds)
  const plants = useRef<(THREE.Group | null)[]>([])
  const mats = useMemo(() => {
    const mk = (p: THREE.MeshStandardMaterialParameters) => { const m = new THREE.MeshStandardMaterial(p); m.userData.rfNoLift = true; return m }
    return {
      soil: mk({ color: '#3b2a1c', roughness: 1 }),
      edge: mk({ color: '#5a4126', roughness: 0.95 }),
      leaf: mk({ color: '#3f8a35', roughness: 0.8 }),
      crop: Object.fromEntries(CROPS.map((c) => [c, mk({ color: CROP_COLOR[c], roughness: 0.5 })])) as unknown as Record<Crop, THREE.Material>,
    }
  }, [])
  const geo = useMemo(() => ({ leaf: new THREE.IcosahedronGeometry(0.09, 0), fruit: new THREE.IcosahedronGeometry(0.05, 1), cap: new THREE.SphereGeometry(0.08, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2) }), [])

  useEffect(() => {
    const offs = [
      addSpot({
        id: 'cook', x: COOK_AT.x, z: COOK_AT.z, r: 1.4,
        label: () => {
          const r = RECIPES.find((x) => useCraft.getState().canAfford(x.cost))
          return r ? `Cook ${r.name} (${costText(r.cost)})` : 'Cook at the fire (e.g. mushroom stew: 2 mushroom, 1 herbs)'
        },
        act: () => {
          const r = RECIPES.find((x) => useCraft.getState().canAfford(x.cost))
          if (!r) { say(`Nothing to cook yet. Try: ${RECIPES.slice(0, 3).map((x) => `${x.name} (${costText(x.cost)})`).join(' · ')}`); return }
          spend(r.cost)
          useSurvival.getState().change({ food: r.food, water: r.water ?? 0, warmth: r.warmth ?? 0, health: r.health ?? 0 })
          spatialSound('rustle', COOK_AT.x, 0.6, COOK_AT.z, { gain: 0.6, rate: 0.6 })
          playPickup()
          say(`${r.text} (You eat the ${r.name}.)`)
        },
      }),
      ...spots.map((p, i) => addSpot({
        id: `bed${i}`, x: p.x, z: p.z, r: 1.3,
        label: () => {
          const b = useGarden.getState().beds[i]
          if (!b) {
            const c = CROPS.find((k) => bag(k) > 0)
            return c ? `Plant ${NAME[c]} in the garden bed (1 ${NAME[c]})` : 'An empty garden bed (plant berries, herbs or a mushroom)'
          }
          const g = growth(b)
          return g >= 1 ? `Harvest the ${NAME[b.crop]}` : `${NAME[b.crop]} growing… ${Math.floor(g * 100)}%`
        },
        act: () => {
          const st = useGarden.getState(), b = st.beds[i]
          if (!b) {
            const c = CROPS.find((k) => bag(k) > 0)
            if (!c) { say('You need something to plant: berries, herbs or a mushroom.'); return }
            useCraft.getState().add(c, -1)
            st.set(i, { crop: c, at: now() })
            spatialSound('rustle', p.x, 0.2, p.z, { gain: 0.6, rate: 0.7 })
            say(`You plant the ${NAME[c]} and water them. Come back in half a day.`)
          } else if (growth(b) >= 1) {
            useCraft.getState().add(b.crop, 3)
            st.set(i, null)
            playPickup()
            say(`You harvest 3 ${NAME[b.crop]} from the garden.`)
          } else say(`Not ready yet. The ${NAME[b.crop]} are ${Math.floor(growth(b) * 100)}% grown.`)
        },
      })),
    ]
    return () => offs.forEach((o) => o())
  }, [spots])

  // Plants grow visibly (checked once a second)
  const t = useRef(0)
  useFrame((_, dt) => {
    t.current -= dt
    if (t.current > 0) return
    t.current = 1
    beds.forEach((b, i) => {
      const g = plants.current[i]
      if (!g) return
      const k = b ? growth(b) : 0
      g.visible = !!b
      g.scale.setScalar(0.25 + 0.75 * k)
      const fruit = g.getObjectByName('fruit')
      if (fruit) fruit.visible = k >= 1
    })
  })

  return (
    <>
      {spots.map((p, i) => {
        const y = terrainHeight(p.x, p.z)
        const b = beds[i]
        return (
          <group key={i} position={[p.x, y, p.z]}>
            {/* A raised bed: dark soil inside a little log edge */}
            <mesh material={mats.soil} position={[0, 0.06, 0]} receiveShadow><boxGeometry args={[1.1, 0.12, 1.1]} /></mesh>
            {[[0, 0.58], [0, -0.58], [0.58, 0], [-0.58, 0]].map(([x, z], k) => (
              <mesh key={k} material={mats.edge} position={[x, 0.09, z]} rotation={[0, k > 1 ? Math.PI / 2 : 0, Math.PI / 2]} castShadow>
                <cylinderGeometry args={[0.07, 0.07, 1.26, 6]} />
              </mesh>
            ))}
            <group ref={(r) => { plants.current[i] = r }} visible={!!b} position={[0, 0.12, 0]}>
              {[[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25], [0, 0]].map(([x, z], k) => (
                <group key={k} position={[x, 0, z]}>
                  <mesh material={mats.leaf} position={[0, 0.12, 0]} scale={[1.2, 1.6, 1.2]} castShadow geometry={geo.leaf} />
                  <mesh material={mats.leaf} position={[0.07, 0.07, 0.03]} geometry={geo.leaf} />
                </group>
              ))}
              <group name="fruit" visible={false}>
                {b && [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25], [0, 0]].map(([x, z], k) => (
                  b.crop === 'mushroom'
                    ? <mesh key={k} material={mats.crop.mushroom} position={[x + 0.08, 0.06, z]} geometry={geo.cap} />
                    : <mesh key={k} material={mats.crop[b.crop]} position={[x + 0.06, 0.2, z + 0.05]} geometry={geo.fruit} />
                ))}
              </group>
            </group>
          </group>
        )
      })}
    </>
  )
}
