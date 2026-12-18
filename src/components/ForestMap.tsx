import { isFree } from '../world/mode'
import { routePoint, ROAD_AT } from '../world/escapeRoute'
import { useEffect, useRef, useState } from 'react'
import { drawMap, unproject, compass, distTo, PLACE_ICON, type View } from './mapDraw'
import { PLACES, usePlaces } from '../world/places'
import { useMap } from '../world/mapMarks'
import { useStory, nextPage } from '../world/story'
import { useNight } from '../world/night'
import { playerPos, playerLook } from '../world/shared'
import { CABIN, MYSTIC_TREE_XZ } from '../world/layout'
import styles from './ForestMap.module.css'

/** Sizes a canvas for the screen's pixel density and returns its 2D context. */
function fit(c: HTMLCanvasElement, w: number, h: number) {
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr)
  }
  const ctx = c.getContext('2d')!
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  return ctx
}
const fmt = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`)

// ── The round minimap in the corner (GTA style: turns with you) ─────────────
const MINI = 176
export function MiniMap() {
  const show = useMap((s) => s.mini)
  const toggle = useMap((s) => s.toggleMini)
  const phase = useNight((s) => s.phase)
  const awake = useNight((s) => s.awake)
  const canvas = useRef<HTMLCanvasElement>(null)
  const north = useRef<HTMLSpanElement>(null)
  const info = useRef<HTMLDivElement>(null)

  // N shows or hides it
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyN' || e.repeat || e.ctrlKey || e.altKey) return
      const a = document.activeElement
      if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) return
      toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggle])

  useEffect(() => {
    if (!show) return
    let raf = 0, last = 0, lastText = ''
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      if (now - last < 50) return            // 20 times a second is plenty
      last = now
      const c = canvas.current
      if (!c) return
      const v: View = { cx: playerPos.x, cz: playerPos.z, scale: 1.45, rot: playerLook.yaw, w: MINI, h: MINI, rim: MINI / 2 - 11, labels: false }
      drawMap(fit(c, MINI, MINI), v, now / 1000)
      // The N on the rim turns with the map
      if (north.current) {
        const r = MINI / 2 - 9, a = playerLook.yaw - Math.PI / 2
        north.current.style.transform = `translate(${MINI / 2 + Math.cos(a) * r}px, ${MINI / 2 + Math.sin(a) * r}px) translate(-50%, -50%)`
      }
      // Where you're headed: your waypoint, or else Meera's next page
      const wp = useMap.getState().waypoint
      const st = useStory.getState()
      const page = st.ended || isFree() ? null : nextPage(st)
      const goal = wp ? { x: wp.x, z: wp.z, name: wp.label } : page ? { x: page.at.x, z: page.at.z, name: `Meera's page ${page.id}` } : null
      let text = ''
      if (goal) {
        const d = distTo(goal.x, goal.z)
        text = d < 4 ? `${goal.name} · here` : `${goal.name} · ${fmt(d)} ${compass(goal.x, goal.z)}`
        if (wp && d < 4) useMap.getState().setWaypoint(null)    // arrived
      }
      if (text !== lastText && info.current) { info.current.textContent = text; info.current.style.display = text ? '' : 'none'; lastText = text }
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [show])

  if (!show || !awake || phase === 'caught' || phase === 'drag') return null
  return (
    <div className={styles.mini}>
      <div className={styles.miniRing}>
        <canvas ref={canvas} style={{ width: MINI, height: MINI }} />
        <span ref={north} className={styles.north}>N</span>
      </div>
      <div ref={info} className={styles.miniInfo} style={{ display: 'none' }} />
      <div className={styles.miniKey}>N hide map</div>
    </div>
  )
}

// ── The big map (in the Forest Map panel) ───────────────────────────────────
const ZOOMS = [0.6, 1, 1.6, 2.6, 4.2]
export function BigMap({ width }: { width: number }) {
  const height = Math.max(240, Math.min(420, window.innerHeight - 380))
  const canvas = useRef<HTMLCanvasElement>(null)
  const [zoom, setZoom] = useState(1)
  const view = useRef({ cx: playerPos.x, cz: playerPos.z, follow: true })
  const drag = useRef<{ x: number; y: number; cx: number; cz: number; moved: boolean } | null>(null)
  const found = usePlaces((s) => s.found)
  const waypoint = useMap((s) => s.waypoint)
  const setWaypoint = useMap((s) => s.setWaypoint)
  const [, tick] = useState(0)

  const current = (): View => ({ cx: view.current.cx, cz: view.current.cz, scale: ZOOMS[zoom], rot: 0, w: width, h: height, labels: true })

  useEffect(() => {
    let raf = 0, last = 0
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      if (now - last < 40) return
      last = now
      if (view.current.follow) { view.current.cx = playerPos.x; view.current.cz = playerPos.z }
      const c = canvas.current
      if (c) drawMap(fit(c, width, height), current(), now / 1000)
    }
    raf = requestAnimationFrame(loop)
    // Distances in the list stay fresh
    const iv = window.setInterval(() => tick((n) => n + 1), 1000)
    return () => { cancelAnimationFrame(raf); window.clearInterval(iv) }
  })  // eslint-disable-line react-hooks/exhaustive-deps

  const onDown = (e: React.PointerEvent) => {
    drag.current = { x: e.clientX, y: e.clientY, cx: view.current.cx, cz: view.current.cz, moved: false }
    ;(e.target as Element).setPointerCapture(e.pointerId)
  }
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x, dy = e.clientY - d.y
    if (Math.hypot(dx, dy) > 4) d.moved = true
    if (!d.moved) return
    view.current.follow = false
    view.current.cx = d.cx - dx / ZOOMS[zoom]
    view.current.cz = d.cz - dy / ZOOMS[zoom]
  }
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current
    drag.current = null
    if (!d || d.moved) return
    // A click: set a waypoint there (or clear it if you clicked on it)
    const r = (e.target as HTMLCanvasElement).getBoundingClientRect()
    const p = unproject(current(), e.clientX - r.left, e.clientY - r.top)
    if (waypoint && Math.hypot(p.x - waypoint.x, p.z - waypoint.z) * ZOOMS[zoom] < 14) { setWaypoint(null); return }
    // Snapped to a place if you clicked close to one
    const near = PLACES.find((pl) => Math.hypot(p.x - pl.x, p.z - pl.z) * ZOOMS[zoom] < 16)
    setWaypoint(near ? { x: near.x, z: near.z, label: near.name } : { x: p.x, z: p.z, label: 'Waypoint' })
  }
  const onWheel = (e: React.WheelEvent) => setZoom((z) => Math.max(0, Math.min(ZOOMS.length - 1, z + (e.deltaY < 0 ? 1 : -1))))

  const st = useStory.getState()
  const page = st.ended || isFree() ? null : nextPage(st)
  const rows = [
    { key: 'cabin', icon: '🏠', name: 'Your cabin', x: CABIN.x, z: CABIN.z, note: '' },
    { key: 'tree', icon: '🌳', name: 'The Mystic Tree', x: MYSTIC_TREE_XZ.x, z: MYSTIC_TREE_XZ.z, note: '' },
    ...PLACES.map((p) => ({ key: p.id, icon: PLACE_ICON[p.id], name: p.name, x: p.x, z: p.z, note: found.includes(p.id) ? '' : 'not visited' })),
    ...(page ? [{ key: 'page', icon: '📜', name: `Meera's page ${page.id}`, x: page.at.x, z: page.at.z, note: '' }] : []),
    // (Free play: the road at the forest's edge is somewhere you can walk to)
    ...(isFree() ? [{ key: 'road', icon: '🛣️', name: 'The highway', x: routePoint(ROAD_AT - 6).x, z: routePoint(ROAD_AT - 6).z, note: 'far to the south' }] : []),
  ]

  return (
    <div className={styles.big}>
      <div className={styles.bigWrap} style={{ width, height }}>
        <canvas ref={canvas} style={{ width, height }} className={styles.bigCanvas}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onWheel={onWheel} />
        <div className={styles.zoom}>
          <button onClick={() => setZoom((z) => Math.min(ZOOMS.length - 1, z + 1))} aria-label="Zoom in">+</button>
          <button onClick={() => setZoom((z) => Math.max(0, z - 1))} aria-label="Zoom out">−</button>
          <button onClick={() => { view.current.follow = true }} title="Centre on me">◎</button>
        </div>
        <span className={styles.bigNorth}>N ↑</span>
        <span className={styles.hint}>Drag to look around · scroll to zoom · click to set a waypoint</span>
      </div>
      <ul className={styles.places}>
        {rows.map((r) => {
          const on = !!waypoint && Math.abs(waypoint.x - r.x) < 0.1 && Math.abs(waypoint.z - r.z) < 0.1
          return (
            <li key={r.key} className={on ? styles.on : ''}
              onClick={() => { setWaypoint(on ? null : { x: r.x, z: r.z, label: r.name }); view.current.follow = false; view.current.cx = r.x; view.current.cz = r.z }}>
              <span className={styles.icon}>{r.icon}</span>
              <span className={styles.name}>{r.name}{r.note && <em> · {r.note}</em>}</span>
              <span className={styles.dist}>{fmt(distTo(r.x, r.z))} {compass(r.x, r.z)}</span>
            </li>
          )
        })}
      </ul>
      <p className={styles.legend}>
        <span><i className={styles.lgMe} /> you</span>
        <span><i className={styles.lgTrail} /> cairn trail</span>
        <span><i className={styles.lgPage} /> next diary page</span>
        <span><i className={styles.lgWp} /> waypoint</span>
        <span><i className={styles.lgSong} /> song tree</span>
      </p>
    </div>
  )
}
