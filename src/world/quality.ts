import { create } from 'zustand'
import { useSettings, type GraphicsChoice } from './settings'
import { treeShade } from './realism'

/**
 * Graphics quality: Low, Medium or High. "Auto" looks at this PC's graphics
 * card, memory and processor once and picks; or you choose in Settings.
 *
 * What each level changes:
 *  - resolution ceiling, shadow sharpness, edge smoothing and glow quality
 *  - how detailed the trees are: roots and bark shape, number of branches
 *    and twigs, how many leaves are in each crown
 *  - how much the tree shaders do (moss, leaf light and shading)
 * The game's own speed-keeper still lowers the resolution a little if the
 * frame rate dips, whatever level you pick.
 */
export type Level = 'low' | 'medium' | 'high'

export interface Preset {
  label: string
  /** Most screen pixels per CSS pixel */
  dprMax: number
  /** Sun-shadow map size */
  shadow: number
  /** Edge smoothing samples (0 = off) */
  msaa: number
  /** Glow (bloom) resolution */
  bloomScale: number
  /** Leaves per crown, 1 = the original look */
  leaf: number
  /** Sides around a trunk */
  trunkSeg: number
  /** Branches on each tree (the first three always) */
  branches: number
  /** Thin twigs on the branches */
  twigs: boolean
  /** Segments along a branch and sides around it */
  branchSeg: [number, number]
  /** Tree shader extras: 0 none, 1 leaf shading, 2 moss and leaf light too */
  shade: 0 | 1 | 2
  /** Trees each side of a lean (0 = all upright) */
  lean: number
  hint: string
}

export const PRESETS: Record<Level, Preset> = {
  low: {
    label: 'Low', dprMax: 1, shadow: 1024, msaa: 0, bloomScale: 0.35, leaf: 0.6, trunkSeg: 8, branches: 3, twigs: false,
    branchSeg: [6, 5], shade: 0, lean: 0,
    hint: 'Lightest on the PC: simpler trees, softer shadows. For older laptops.',
  },
  medium: {
    label: 'Medium', dprMax: 1.25, shadow: 2048, msaa: 2, bloomScale: 0.5, leaf: 1, trunkSeg: 14, branches: 5, twigs: false,
    branchSeg: [8, 6], shade: 1, lean: 0.03,
    hint: 'A good balance: detailed trees with roots, more branches and fuller leaves.',
  },
  high: {
    label: 'High', dprMax: 1.75, shadow: 3072, msaa: 4, bloomScale: 0.65, leaf: 1.5, trunkSeg: 24, branches: 7, twigs: true,
    branchSeg: [12, 8], shade: 2, lean: 0.045,
    hint: 'The best look: gnarled trunks and roots, twigs, thick crowns, moss and sunlight through the leaves.',
  },
}

export interface GpuInfo { renderer: string; cores: number; memory: number; pixels: number }

/** What this PC has (read once). */
export function readGpu(): GpuInfo {
  let renderer = ''
  try {
    const c = document.createElement('canvas')
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null
    const ext = gl?.getExtension('WEBGL_debug_renderer_info')
    renderer = gl ? String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '') : ''
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  } catch { /* unknown */ }
  const nav = navigator as Navigator & { deviceMemory?: number }
  const dpr = window.devicePixelRatio || 1
  return {
    renderer,
    cores: nav.hardwareConcurrency || 4,
    memory: nav.deviceMemory || 8,
    pixels: Math.round(window.screen.width * dpr) * Math.round(window.screen.height * dpr),
  }
}

const rank: Level[] = ['low', 'medium', 'high']

/** Picks a level for this PC: the graphics card first, then memory, processor and screen size. */
export function pickLevel(g: GpuInfo): Level {
  const r = g.renderer
  let i: number
  if (/swiftshader|llvmpipe|software|basic render|microsoft basic|mesa offscreen/i.test(r)) i = 0
  else if (/RTX|GTX 1[6-9]\d\d|GTX 10[6-9]0|GTX 9[6-9]0|Titan|Quadro RTX|Radeon RX ?(5[6-9]\d|[6-9]\d\d\d)|RX ?(5[6-9]\d|[6-9]\d\d\d)|Apple M[1-9]|Arc ?[AB][3-9]\d\d/i.test(r)) i = 2
  else if (/Iris.*(Xe|Plus|Pro)|Radeon.*Graphics|Radeon\(TM\) Graphics|GTX 10[35]0|GTX 9[0-5]0|GTX 7|GT ?[1-7]\d\d|MX ?[1-5]\d\d|Vega|Arc/i.test(r)) i = 1
  else if (/Intel.*(UHD|HD Graphics|Iris)|Mali|Adreno|PowerVR|Radeon (R[2-5]|HD)|Microsoft|VMware|VirtualBox|Parallels/i.test(r)) i = 0
  else if (/NVIDIA|GeForce|AMD|Radeon/i.test(r)) i = 1
  else i = 1
  // A weak PC overall: one step down
  if (g.cores <= 4 || g.memory <= 4) i = Math.max(0, i - 1)
  // A very big screen is a lot more to draw: never above medium on 4K without a top card
  if (g.pixels > 6_000_000 && i > 1 && !/RTX ?(3[0-9]|4[0-9]|5[0-9])\d\d|RX ?(6[7-9]|7)\d\d/i.test(r)) i = 1
  return rank[i]
}

export const gpu = readGpu()
export const detected: Level = pickLevel(gpu)

interface GfxStore { level: Level; choice: GraphicsChoice }
const resolve = (c: GraphicsChoice): Level => (c === 'auto' ? detected : c)
export const useGfx = create<GfxStore>(() => {
  const c = useSettings.getState().graphics
  return { level: resolve(c), choice: c }
})
useSettings.subscribe((s) => {
  const cur = useGfx.getState()
  if (s.graphics !== cur.choice) useGfx.setState({ choice: s.graphics, level: resolve(s.graphics) })
})
treeShade.value = PRESETS[useGfx.getState().level].shade
useGfx.subscribe((g) => { treeShade.value = PRESETS[g.level].shade })
if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__rfGfx = { useGfx, gpu, detected }

/** The preset in force right now (for code outside React). */
export const presetNow = () => PRESETS[useGfx.getState().level]
