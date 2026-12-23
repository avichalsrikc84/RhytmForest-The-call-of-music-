import React, { useEffect, useRef, useState } from 'react'
import { preloadAll, onPreload } from '../world/preload'
import { savedGame } from '../world/save'
import { useMode } from '../world/mode'
import SplashScene from './SplashScene'
import styles from './SplashScreen.module.css'

interface Props {
  /** A new game (Day 1), or continue the saved one. */
  onEnter: (mode: 'new' | 'continue' | 'free') => void
}

/** A word whose letters arrive one after another, out of the dark. */
function Letters({ text, from }: { text: string; from: number }) {
  return <>{text.split('').map((c, i) => <span key={i} className={styles.letter} style={{ animationDelay: `${from + i * 0.09}s` }}>{c}</span>)}</>
}

const CREDITS: [string, string[]][] = [
  ['Amma\'s pond, its animals and plants (Sketchfab, CC BY)', [
    '"La Mare aux Sangliers" by norgeotloic', '"Koi Fish" by 7plus', '"Lake Lily Med" and "Pond Weed" by Valery.Li',
    'Bear and doe by WildMesh_3D',
  ]],
  ['Swans, geese and the forest\'s wild animals (CC BY-NC, not for sale)', [
    'Trumpeter Swan and Black Swan by NHM Wien (Natural History Museum Vienna)',
    'Goose, wolf, boar and pheasant by WildMesh_3D',
  ]],
  ['Characters', [
    'Hands by 1Matzh', '"Country Road Creature Rig" by NO DONT EAT ME CASEOH (Ferris wheel)',
  ]],
  ['Everything else', [
    'Furniture, rocks, ferns, bark, ground, cabin and road textures, grass, bushes and wild flowers: Poly Haven (CC0)',
  'Voice-over: Chatterbox by Resemble AI (MIT), Meera\'s voice from a Kokoro-82M sample (Apache 2.0)',
  'Your character: Ready Player Me avatar and Mixamo motion capture (three.js examples)',
    'Vehicles, the well, the bee hive, the bees and the road props: free CC0 models from mint.gg',
    'The moon: a NASA Lunar Reconnaissance Orbiter photograph',
    'Forest sounds: recordings from Wikimedia Commons and others (credits in the app\'s audio folder)',
  ]],
]

export default function SplashScreen({ onEnter }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [visible, setVisible] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [sceneFailed, setSceneFailed] = useState(false)
  const [credits, setCredits] = useState(false)
  // Download every model and texture now, so the forest runs smoothly once you're in
  const [loaded, setLoaded] = useState(0)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    preloadAll()
    // (Only when the shown percentage changes: every file used to redraw the screen)
    return onPreload((p, done) => { setLoaded(Math.floor(p * 100) / 100); setReady(done) })
  }, [])
  useEffect(() => { const t = setTimeout(() => setVisible(true), 100); return () => clearTimeout(t) }, [])

  // The old drifting fireflies: only if the 3D scene can't run on this computer
  useEffect(() => {
    if (!sceneFailed) return
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')!
    let raf: number
    const resize = () => { canvas.width = window.innerWidth; canvas.height = window.innerHeight }
    resize()
    window.addEventListener('resize', resize)
    const particles = Array.from({ length: 120 }, () => ({
      x: Math.random() * canvas.width, y: Math.random() * canvas.height, r: Math.random() * 2 + 0.5,
      vx: (Math.random() - 0.5) * 0.4, vy: (Math.random() - 0.5) * 0.4 - 0.1,
      alpha: Math.random(), dalpha: (Math.random() - 0.5) * 0.015, hue: 100 + Math.random() * 60,
    }))
    const HUES = 8, SPRITE = 64
    const sprites = Array.from({ length: HUES }, (_, i) => {
      const c = document.createElement('canvas'); c.width = c.height = SPRITE
      const g = c.getContext('2d')!
      const hue = 100 + (i / (HUES - 1)) * 60
      const grd = g.createRadialGradient(SPRITE / 2, SPRITE / 2, 0, SPRITE / 2, SPRITE / 2, SPRITE / 2)
      grd.addColorStop(0, `hsla(${hue}, 90%, 70%, 1)`); grd.addColorStop(1, `hsla(${hue}, 90%, 70%, 0)`)
      g.fillStyle = grd; g.fillRect(0, 0, SPRITE, SPRITE)
      return c
    })
    let last = 0
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw)
      if (now - last < 1000 / 30 - 2) return
      const steps = last ? Math.min(4, (now - last) / (1000 / 60)) : 1
      last = now
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      for (const p of particles) {
        p.x += p.vx * steps; p.y += p.vy * steps; p.alpha += p.dalpha * steps
        if (p.alpha <= 0) { p.alpha = 0; p.dalpha = Math.abs(p.dalpha) }
        if (p.alpha >= 1) { p.alpha = 1; p.dalpha = -Math.abs(p.dalpha) }
        if (p.x < 0) p.x = canvas.width
        if (p.x > canvas.width) p.x = 0
        if (p.y < 0) p.y = canvas.height
        if (p.y > canvas.height) p.y = 0
        const s = p.r * 12
        ctx.globalAlpha = p.alpha
        ctx.drawImage(sprites[Math.round(((p.hue - 100) / 60) * (HUES - 1))], p.x - s / 2, p.y - s / 2, s, s)
      }
      ctx.globalAlpha = 1
    }
    raf = requestAnimationFrame(draw)
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize) }
  }, [sceneFailed])

  const handleEnter = (mode: 'new' | 'continue' | 'free' = 'new') => {
    if (!ready || leaving) return
    setLeaving(true)
    setTimeout(() => onEnter(mode), 900)
  }
  // Enter starts the game; Escape closes the credits
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCredits(false)
      else if (e.key === 'Enter' && !credits && ready && !leaving && !(e.target instanceof HTMLButtonElement)) handleEnter('new')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  const saved = savedGame()
  const pct = Math.round(loaded * 100)

  return (
    <div className={`${styles.splash} ${visible ? styles.visible : ''} ${leaving ? styles.leaving : ''}`}>
      {!sceneFailed && <SplashScene leaving={leaving} onFail={() => setSceneFailed(true)} />}
      {sceneFailed && (
        <>
          <canvas ref={canvasRef} className={styles.canvas} />
          <div className={styles.treeLine3} />
          <div className={styles.treeLine2} />
          <div className={styles.treeLine1} />
          <div className={styles.groundMist} />
        </>
      )}
      {/* A soft darkening behind the words, so they read against the bright moon and mist */}
      <div className={styles.shade} />

      <div className={styles.content}>
        <div className={styles.emblem}>
          <svg viewBox="0 0 80 80" width="64" height="64">
            <defs>
              <radialGradient id="eg" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#7dffb0" stopOpacity="0.95" />
                <stop offset="100%" stopColor="#166534" stopOpacity="0.35" />
              </radialGradient>
            </defs>
            <polygon points="40,8 58,38 22,38" fill="url(#eg)" />
            <polygon points="40,22 62,54 18,54" fill="url(#eg)" opacity="0.8" />
            <rect x="36" y="54" width="8" height="16" fill="#7dffb0" opacity="0.7" />
            <circle cx="56" cy="28" r="4" fill="#ffd36e" opacity="0.95" />
            <line x1="60" y1="28" x2="60" y2="14" stroke="#ffd36e" strokeWidth="2" opacity="0.95" />
            <line x1="60" y1="14" x2="68" y2="17" stroke="#ffd36e" strokeWidth="2" opacity="0.95" />
          </svg>
        </div>

        <h1 className={styles.title} aria-label="RhythmForest">
          <span className={styles.rhythm} aria-hidden="true"><Letters text="Rhythm" from={0.7} /></span>
          <span className={styles.forest} aria-hidden="true"><Letters text="Forest" from={1.45} /></span>
        </h1>

        <p className={styles.tagline}>Where every song grows a world</p>

        <div className={styles.divider}>
          <span />
          <svg width="14" height="14" viewBox="0 0 12 12"><path d="M6 0 L7.4 4.6 L12 6 L7.4 7.4 L6 12 L4.6 7.4 L0 6 L4.6 4.6 Z" fill="#9dffc0" /></svg>
          <span />
        </div>

        <button
          className={`${styles.enterBtn} ${ready ? styles.enterReady : ''}`}
          onClick={() => handleEnter('new')}
          title="Story mode: a new game, starting on Day 1"
          disabled={!ready}
        >
          <span className={styles.btnText}>
            {ready ? 'Enter the Forest' : `Gathering the forest… ${pct}%`}
          </span>
          <svg className={styles.btnArrow} width="20" height="20" viewBox="0 0 20 20" fill="none">
            <path d="M4 10h12M11 5l5 5-5 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        {!ready && (
          <div className={styles.progress} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <i style={{ width: `${Math.max(3, pct)}%` }} />
          </div>
        )}

        {ready && (
          <button className={styles.freeBtn} onClick={() => handleEnter('free')} title="No missions, no danger: just the forest">
            <span>Free Play</span>
            <small>no missions · no danger · just explore</small>
          </button>
        )}
        <p className={styles.hint}>{ready ? 'Story mode: survive six days · or press Enter' : 'Discover music through an enchanted living forest'}</p>
        {ready && saved && (
          <button className={styles.continueBtn} onClick={() => handleEnter('continue')}>
            or continue {useMode.getState().mode === 'free' ? 'free play' : ''} · Day {saved.day}{saved.pages ? ` · ${saved.pages} diary page${saved.pages === 1 ? '' : 's'}` : ''}
          </button>
        )}
      </div>

      <button className={styles.creditsBtn} onClick={() => setCredits(true)}>Credits</button>
      {credits && (
        <div className={styles.creditsBack} onClick={() => setCredits(false)}>
          <div className={styles.creditsCard} onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Credits">
            <h2>Credits</h2>
            <div className={styles.creditsBody}>
              {CREDITS.map(([head, lines]) => (
                <section key={head}>
                  <h3>{head}</h3>
                  {lines.map((l) => <p key={l}>{l}</p>)}
                </section>
              ))}
            </div>
            <button onClick={() => setCredits(false)}>Close</button>
          </div>
        </div>
      )}
    </div>
  )
}
