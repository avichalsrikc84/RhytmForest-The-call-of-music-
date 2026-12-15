import React, { useEffect, useState } from 'react'
import { useForestStore } from '../store/useForestStore'
import styles from './ZonePanel.module.css'
import { BigMap } from './ForestMap'
import { useMap } from '../world/mapMarks'

const ZONES = [
  { id: 'deep_woods',      label: 'Deep Woods',      icon: '🌲', color: '#4ade80', genres: ['Ambient', 'Lo-fi', 'Classical'] },
  { id: 'sunlit_clearing', label: 'Sunlit Clearing',  icon: '☀️', color: '#fbbf24', genres: ['Pop', 'Indie', 'Feel-good'] },
  { id: 'storm_ridge',     label: 'Storm Ridge',      icon: '⚡', color: '#a78bfa', genres: ['Metal', 'Dark Electronic'] },
  { id: 'misty_river',     label: 'Misty River',      icon: '🌊', color: '#38bdf8', genres: ['Jazz', 'Soul', 'R&B'] },
  { id: 'ancient_grove',   label: 'Ancient Grove',    icon: '🍄', color: '#d97706', genres: ['Folk', 'Acoustic', 'World'] },
]

const ENERGY_STEPS = [
  { label: 'Still',    value: 0.1 },
  { label: 'Calm',     value: 0.3 },
  { label: 'Alive',    value: 0.6 },
  { label: 'Wild',     value: 0.9 },
]

export default function ZonePanel() {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<'map' | 'music'>('map')
  const mapW = Math.min(480, window.innerWidth - 100)
  const setBigOpen = useMap((s) => s.setBigOpen)
  useEffect(() => { setBigOpen(open && tab === 'map') }, [open, tab, setBigOpen])
  const currentZone = useForestStore((s) => s.currentZone)
  const energy = useForestStore((s) => s.energy)
  const setZone = useForestStore((s) => s.setZone)
  const setEnergy = useForestStore((s) => s.setEnergy)
  const setLanternColor = useForestStore((s) => s.setLanternColor)

  const activeZone = ZONES.find((z) => z.id === currentZone)!

  const handleZone = (id: string, color: string) => {
    setZone(id as any)
    setLanternColor(color)
  }

  return (
    <>
      {/* Toggle button — bottom left */}
      <button
        className={styles.toggleBtn}
        onClick={() => setOpen((v) => !v)}
        style={{ borderColor: activeZone.color, color: activeZone.color }}
      >
        <span className={styles.toggleIcon} style={{ background: activeZone.color }} />
        {open ? 'Close' : 'Forest Map'}
      </button>

      {/* Slide-in panel */}
      <div className={`${styles.panel} ${open ? styles.open : ''}`} style={tab === 'map' ? { width: mapW + 40 } : undefined}>
        <div className={styles.tabs}>
          <button className={tab === 'map' ? styles.tabOn : ''} onClick={() => setTab('map')}>🗺️ Map</button>
          <button className={tab === 'music' ? styles.tabOn : ''} onClick={() => setTab('music')}>🎵 Music zones</button>
        </div>
        {tab === 'map' && open && <BigMap width={mapW} />}
        {tab === 'music' && <>
        <div className={styles.panelHeader}>
          <span className={styles.panelTitle}>🗺️ Forest Zones</span>
          <span className={styles.panelSub}>Pick a mood to change the music</span>
        </div>

        <div className={styles.zoneGrid}>
          {ZONES.map((z) => (
            <button
              key={z.id}
              className={`${styles.zoneCard} ${currentZone === z.id ? styles.activeCard : ''}`}
              style={{ '--zone-color': z.color } as React.CSSProperties}
              onClick={() => handleZone(z.id, z.color)}
            >
              <span className={styles.cardIcon}>{z.icon}</span>
              <span className={styles.cardLabel}>{z.label}</span>
              <div className={styles.cardGenres}>
                {z.genres.map((g) => (
                  <span key={g} className={styles.genreTag}>{g}</span>
                ))}
              </div>
              {currentZone === z.id && (
                <div className={styles.activeGlow} style={{ background: z.color }} />
              )}
            </button>
          ))}
        </div>

        <div className={styles.divider} />

        {/* Energy control */}
        <div className={styles.energySection}>
          <span className={styles.sectionTitle}>⚡ Forest Energy</span>
          <div className={styles.energySteps}>
            {ENERGY_STEPS.map((s) => (
              <button
                key={s.label}
                className={`${styles.energyStep} ${Math.abs(energy - s.value) < 0.15 ? styles.activeStep : ''}`}
                onClick={() => setEnergy(s.value)}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <div className={styles.divider} />

        {/* Lantern color picker */}
        <div className={styles.lanternSection}>
          <span className={styles.sectionTitle}>🔦 Lantern Color</span>
          <div className={styles.colorPicker}>
            {['#4ade80', '#fbbf24', '#a78bfa', '#38bdf8', '#f87171', '#fb923c'].map((c) => (
              <button
                key={c}
                className={styles.colorDot}
                style={{ background: c, boxShadow: `0 0 8px ${c}88` }}
                onClick={() => setLanternColor(c)}
              />
            ))}
          </div>
        </div>
        </>}
      </div>
    </>
  )
}
