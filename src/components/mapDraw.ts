import { isFree } from '../world/mode'
import { PLACES, cairns, usePlaces, type PlaceId } from '../world/places'
import { getTreeLayout, getOuterTreeLayout, CABIN, CAMPFIRE_XZ, MYSTIC_TREE_XZ, WORLD_CENTER } from '../world/layout'
import { tileTrees, tileOf, INNER_R } from '../world/deepForest'
import { useStory, nextPage } from '../world/story'
import { useSongTrees } from '../world/songTrees'
import { useMap } from '../world/mapMarks'
import { playerPos, playerLook } from '../world/shared'

/**
 * Draws the forest map on a 2D canvas, for the round minimap and the big map.
 * North is −Z. On a north-up map, world +X is right and world +Z is down.
 */
export interface View {
  /** World point at the centre of the canvas. */
  cx: number; cz: number
  /** Pixels per metre. */
  scale: number
  /** Rotate the world by this (radians) so the way you face points up (minimap). 0 = north up. */
  rot: number
  /** Canvas size in CSS pixels. */
  w: number; h: number
  /** Round minimap: blips beyond this radius (px) stick to the rim. */
  rim?: number
  /** Draw names next to places. */
  labels: boolean
}

export const PLACE_ICON: Record<PlaceId, string> = { pond: '🐟', shed: '🪓', den: '🦊', stones: '🗿', camp: '⛺', hollow: '🌑' }
export const PLACE_COLOR: Record<PlaceId, string> = { pond: '#5fb8e8', shed: '#d9a066', den: '#f08a4b', stones: '#c8c3b4', camp: '#c9a35b', hollow: '#9b7fc9' }

const trailPts = cairns()
let _innerDots: { x: number; z: number; r: number }[] | null = null
function innerDots() {
  if (_innerDots) return _innerDots
  _innerDots = [...getTreeLayout(), ...getOuterTreeLayout()].map((t) => ({ x: t.x, z: t.z, r: 0.38 * t.scale }))
  return _innerDots
}

/** World → canvas pixels for a view. */
export function project(v: View, x: number, z: number) {
  const dx = (x - v.cx) * v.scale, dy = (z - v.cz) * v.scale
  const c = Math.cos(v.rot), s = Math.sin(v.rot)
  return { x: v.w / 2 + dx * c - dy * s, y: v.h / 2 + dx * s + dy * c }
}
/** Canvas pixels → world, for a north-up view (clicks on the big map). */
export function unproject(v: View, px: number, py: number) {
  return { x: v.cx + (px - v.w / 2) / v.scale, z: v.cz + (py - v.h / 2) / v.scale }
}

/** If a blip is outside the round rim, pull it onto the rim (GTA style). */
function clampRim(v: View, p: { x: number; y: number }) {
  if (!v.rim) return { ...p, out: false }
  const dx = p.x - v.w / 2, dy = p.y - v.h / 2
  const d = Math.hypot(dx, dy)
  if (d <= v.rim) return { ...p, out: false }
  return { x: v.w / 2 + (dx / d) * v.rim, y: v.h / 2 + (dy / d) * v.rim, out: true }
}

function blip(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, ring = 'rgba(0,0,0,0.75)') {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fillStyle = fill; ctx.fill()
  ctx.lineWidth = 1.5; ctx.strokeStyle = ring; ctx.stroke()
}
function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color = '#eef6ea') {
  ctx.font = '600 11px Inter, sans-serif'
  ctx.textAlign = 'center'; ctx.textBaseline = 'top'
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.strokeText(text, x, y)
  ctx.fillStyle = color; ctx.fillText(text, x, y)
}
function emoji(ctx: CanvasRenderingContext2D, e: string, x: number, y: number, size: number) {
  ctx.font = `${size}px "Segoe UI Emoji", "Apple Color Emoji", sans-serif`
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  ctx.fillText(e, x, y + 1)
}

export function drawMap(ctx: CanvasRenderingContext2D, v: View, time: number) {
  const { w, h } = v
  ctx.clearRect(0, 0, w, h)
  const found = usePlaces.getState().found

  // ── Ground: deep forest, old forest ring, the clearing ──
  ctx.fillStyle = '#0f2014'
  ctx.fillRect(0, 0, w, h)
  const c0 = project(v, WORLD_CENTER.x, WORLD_CENTER.z)
  ctx.beginPath(); ctx.arc(c0.x, c0.y, INNER_R * v.scale, 0, Math.PI * 2); ctx.fillStyle = '#16301c'; ctx.fill()
  ctx.beginPath(); ctx.arc(c0.x, c0.y, 26 * v.scale, 0, Math.PI * 2); ctx.fillStyle = '#2f5a30'; ctx.fill()
  // Clearings around the places
  for (const p of PLACES) {
    const q = project(v, p.x, p.z)
    ctx.beginPath(); ctx.arc(q.x, q.y, p.clear * v.scale, 0, Math.PI * 2); ctx.fillStyle = '#25462a'; ctx.fill()
  }

  // ── Trees (only those on screen) ──
  const half = Math.hypot(w, h) / 2 / v.scale + 4
  const tr = Math.max(0.8, 0.9 * v.scale)
  ctx.fillStyle = '#0a160d'
  const dot = (x: number, z: number, r: number) => {
    if (Math.abs(x - v.cx) > half || Math.abs(z - v.cz) > half) return
    const q = project(v, x, z)
    ctx.beginPath(); ctx.arc(q.x, q.y, Math.max(tr, r * v.scale * 1.6), 0, Math.PI * 2); ctx.fill()
  }
  if (v.scale > 0.35) {
    for (const t of innerDots()) dot(t.x, t.z, t.r)
    const t0 = tileOf(v.cx - half), t1 = tileOf(v.cx + half), u0 = tileOf(v.cz - half), u1 = tileOf(v.cz + half)
    if ((t1 - t0 + 1) * (u1 - u0 + 1) <= 64) {
      for (let i = t0; i <= t1; i++) for (let j = u0; j <= u1; j++) for (const t of tileTrees(i, j)) dot(t.x, t.z, 0.38 * t.scale)
    }
  }

  // ── Cairn trails: dotted paths to each place ──
  ctx.fillStyle = 'rgba(214, 205, 180, 0.85)'
  for (const c of trailPts) {
    const q = project(v, c.x, c.z)
    if (q.x < -5 || q.y < -5 || q.x > w + 5 || q.y > h + 5) continue
    ctx.beginPath(); ctx.arc(q.x, q.y, Math.max(1.6, 0.6 * v.scale), 0, Math.PI * 2); ctx.fill()
  }

  // ── Song trees you planted ──
  for (const s of useSongTrees.getState().trees) {
    const q = project(v, s.x, s.z)
    if (q.x < 0 || q.y < 0 || q.x > w || q.y > h) continue
    blip(ctx, q.x, q.y, 3.2, `hsl(${s.hue}, 80%, 62%)`)
  }

  // ── Home: the cabin, the campfire, the Mystic Tree ──
  {
    const a = project(v, CABIN.x - CABIN.halfD, CABIN.z - CABIN.halfW)
    const b = project(v, CABIN.x + CABIN.halfD, CABIN.z - CABIN.halfW)
    const c = project(v, CABIN.x + CABIN.halfD, CABIN.z + CABIN.halfW)
    const d = project(v, CABIN.x - CABIN.halfD, CABIN.z + CABIN.halfW)
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.closePath()
    ctx.fillStyle = '#8a5a34'; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = '#2a170a'; ctx.stroke()
  }
  const fire = project(v, CAMPFIRE_XZ.x, CAMPFIRE_XZ.z)
  blip(ctx, fire.x, fire.y, 3 + Math.sin(time * 6) * 0.6, '#ff9a3c')
  const tree = project(v, MYSTIC_TREE_XZ.x, MYSTIC_TREE_XZ.z)
  ctx.beginPath(); ctx.arc(tree.x, tree.y, Math.max(5, 3 * v.scale), 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(255, 210, 110, 0.25)'; ctx.fill()
  blip(ctx, tree.x, tree.y, 3.5, '#ffd36e')

  // ── The deep-forest places (pond drawn as water) ──
  for (const p of PLACES) {
    const q = project(v, p.x, p.z)
    if (p.id === 'pond') {
      ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(v.rot); ctx.scale(1, 0.75)
      ctx.beginPath(); ctx.arc(0, 0, 9.5 * v.scale, 0, Math.PI * 2)
      ctx.fillStyle = '#1f5a78'; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = '#7cc6e8'; ctx.stroke()
      ctx.restore()
    }
  }

  // ── Blips that stay on the rim when far away ──
  const homeBlip = clampRim(v, project(v, CABIN.x, CABIN.z))
  if (homeBlip.out) { blip(ctx, homeBlip.x, homeBlip.y, 6, '#8a5a34'); emoji(ctx, '🏠', homeBlip.x, homeBlip.y, 9) }
  else if (v.labels) label(ctx, 'Cabin', project(v, CABIN.x, CABIN.z).x, project(v, CABIN.x, CABIN.z + CABIN.halfW).y + 4)
  if (v.labels && !homeBlip.out) {
    label(ctx, 'Mystic Tree', tree.x, tree.y + 7, '#ffe6a6')
  }
  for (const p of PLACES) {
    const q = clampRim(v, project(v, p.x, p.z))
    const seen = found.includes(p.id)
    const r = v.rim ? 8 : 11
    blip(ctx, q.x, q.y, r, seen ? PLACE_COLOR[p.id] : 'rgba(40, 52, 42, 0.95)', seen ? 'rgba(0,0,0,0.8)' : PLACE_COLOR[p.id])
    emoji(ctx, PLACE_ICON[p.id], q.x, q.y, v.rim ? 10 : 13)
    if (v.labels && !q.out) label(ctx, seen ? p.name : p.name + ' (not visited)', q.x, q.y + r + 3, seen ? '#eef6ea' : '#a9b8a6')
  }

  // ── Meera's next page: the yellow objective ──
  const s = useStory.getState()
  const page = s.ended || isFree() ? null : nextPage(s)
  if (page) {
    const q = clampRim(v, project(v, page.at.x, page.at.z))
    const pulse = 1 + Math.sin(time * 4) * 0.15
    ctx.beginPath(); ctx.arc(q.x, q.y, 9 * pulse, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255, 220, 80, 0.25)'; ctx.fill()
    blip(ctx, q.x, q.y, 5.5, '#ffd84a')
    if (v.labels && !q.out) label(ctx, `Meera's page ${page.id}`, q.x, q.y + 9, '#ffe98a')
  }

  // ── Your waypoint ──
  const wp = useMap.getState().waypoint
  if (wp) {
    const q = clampRim(v, project(v, wp.x, wp.z))
    // A line from you to it on the minimap
    if (v.rim) {
      const me = project(v, playerPos.x, playerPos.z)
      ctx.setLineDash([4, 4]); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(200, 120, 255, 0.8)'
      ctx.beginPath(); ctx.moveTo(me.x, me.y); ctx.lineTo(q.x, q.y); ctx.stroke(); ctx.setLineDash([])
    }
    ctx.save(); ctx.translate(q.x, q.y)
    ctx.beginPath(); ctx.moveTo(0, 2); ctx.lineTo(-6, -8); ctx.arc(0, -9, 6, Math.PI, 0); ctx.lineTo(0, 2)
    ctx.fillStyle = '#c77dff'; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = '#2b0b40'; ctx.stroke()
    ctx.restore()
    if (v.labels && !q.out) label(ctx, wp.label, q.x, q.y + 5, '#e3c2ff')
  }

  // ── You: the arrow, pointing where you're looking ──
  const me = project(v, playerPos.x, playerPos.z)
  const heading = Math.atan2(-Math.sin(playerLook.yaw), -Math.cos(playerLook.yaw))   // world forward
  // Screen angle of forward: rotate the world direction (fx, fz) by the view
  const fx = Math.sin(heading), fz = Math.cos(heading)
  const sx = fx * Math.cos(v.rot) - fz * Math.sin(v.rot), sy = fx * Math.sin(v.rot) + fz * Math.cos(v.rot)
  const ang = Math.atan2(sy, sx) + Math.PI / 2
  ctx.save(); ctx.translate(me.x, me.y); ctx.rotate(ang)
  // View cone
  const cone = ctx.createRadialGradient(0, 0, 0, 0, 0, 34)
  cone.addColorStop(0, 'rgba(255,255,255,0.28)'); cone.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 34, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55); ctx.closePath()
  ctx.fillStyle = cone; ctx.fill()
  ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6.5, 7); ctx.lineTo(0, 3.5); ctx.lineTo(-6.5, 7); ctx.closePath()
  ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#0b1a10'; ctx.stroke()
  ctx.restore()
}

/** Compass direction from you to a point ("north-west", …). */
export function compass(x: number, z: number) {
  const a = Math.atan2(x - playerPos.x, -(z - playerPos.z))   // 0 = north, clockwise
  const names = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']
  return names[Math.round(((a + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4)) % 8]
}
export const distTo = (x: number, z: number) => Math.hypot(x - playerPos.x, z - playerPos.z)
