import React, { useEffect, useRef, useState } from 'react'
import { useForestStore } from '../store/useForestStore'
import styles from './HUD.module.css'
import { useStreak, DAY_GOAL_MIN, RARES } from '../world/streaks'
import { seasonNow, SEASON_NAMES } from '../world/seasons'
import { gameClock, clockText } from '../world/timeOfDay'

const ZONE_LABELS: Record<string, string> = {
  deep_woods: 'Deep Woods',
  sunlit_clearing: 'Sunlit Clearing',
  storm_ridge: 'Storm Ridge',
  misty_river: 'Misty River',
  ancient_grove: 'Ancient Grove',
}

const ZONE_COLORS: Record<string, string> = {
  deep_woods: '#4ade80',
  sunlit_clearing: '#fbbf24',
  storm_ridge: '#a78bfa',
  misty_river: '#38bdf8',
  ancient_grove: '#d97706',
}

const ZONE_MOODS: Record<string, string> = {
  deep_woods: 'Ambient · Lo-fi · Classical',
  sunlit_clearing: 'Pop · Indie · Feel-good',
  storm_ridge: 'Metal · Dark Electronic',
  misty_river: 'Jazz · Soul · R&B',
  ancient_grove: 'Folk · Acoustic · World',
}

/** "3-day streak · 6 / 10 min today", under the zone name. */
function StreakLine() {
  // The forest's clock: redraw every few seconds (a game minute is under a second)
  const [, tick] = useState(0)
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 2500); return () => clearInterval(id) }, [])
  const today = useStreak((s) => s.today)
  const streak = useStreak((s) => s.streak)
  const unlocked = useStreak((s) => s.unlocked)
  const min = Math.min(DAY_GOAL_MIN, Math.floor(today / 60))
  const done = min >= DAY_GOAL_MIN
  const next = RARES.find((r) => !unlocked.includes(r.id))
  return (
    <div className={styles.zoneMood} style={{ marginTop: 3, opacity: 0.9 }}
      title={next ? `${next.days} days in a row: a ${next.label} visits` : 'All rare animals unlocked'}>
      <b style={{ color: '#d8f0de', fontWeight: 600 }}>Day {gameClock.day} · {clockText()}</b> · {SEASON_NAMES[seasonNow.season]} · {streak > 0 ? `${streak}-day streak` : 'Listening streak'} · {done ? 'today done' : `${min} / ${DAY_GOAL_MIN} min today`}
    </div>
  )
}

export default function HUD() {
  const zone = useForestStore((s) => s.currentZone)
  const energy = useForestStore((s) => s.energy)
  const lanternColor = useForestStore((s) => s.lanternColor)
  const isEntering = useForestStore((s) => s.isEntering)
  const setEntering = useForestStore((s) => s.setEntering)
  const prevZone = useRef(zone)

  useEffect(() => {
    if (isEntering) {
      const t = setTimeout(() => setEntering(false), 1200)
      return () => clearTimeout(t)
    }
  }, [isEntering, setEntering])

  const color = ZONE_COLORS[zone] || '#4ade80'

  return (
    <>
      {/* Top-left: Zone indicator */}
      <div className={`${styles.zoneIndicator} ${isEntering ? styles.flash : ''}`}>
        <div className={styles.zoneOrb} style={{ background: color, boxShadow: `0 0 16px ${color}99` }} />
        <div>
          <div className={styles.zoneLabel} style={{ color }}>
            {ZONE_LABELS[zone]}
          </div>
          <div className={styles.zoneMood}>{ZONE_MOODS[zone]}</div>
          <StreakLine />
        </div>
      </div>

      {/* Top-right: Lantern */}
      <div className={styles.lantern}>
        <svg width="36" height="48" viewBox="0 0 36 48">
          <defs>
            <radialGradient id="lg" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={lanternColor} stopOpacity="0.95" />
              <stop offset="100%" stopColor={lanternColor} stopOpacity="0.1" />
            </radialGradient>
          </defs>
          {/* Chain */}
          <line x1="18" y1="0" x2="18" y2="8" stroke="rgba(232,245,233,0.4)" strokeWidth="1.5" />
          {/* Frame */}
          <rect x="8" y="8" width="20" height="28" rx="4" fill="none" stroke="rgba(232,245,233,0.5)" strokeWidth="1.5" />
          {/* Glow fill */}
          <rect x="10" y="10" width="16" height="24" rx="3" fill="url(#lg)" />
          {/* Bottom cap */}
          <rect x="10" y="36" width="16" height="6" rx="2" fill="rgba(232,245,233,0.3)" />
          {/* Top cap */}
          <rect x="10" y="6" width="16" height="6" rx="2" fill="rgba(232,245,233,0.3)" />
        </svg>
        <div
          className={styles.lanternGlow}
          style={{ background: `radial-gradient(circle, ${lanternColor}44 0%, transparent 70%)` }}
        />
      </div>

      {/* Bottom center: Energy bar */}
      <div className={styles.energyBar}>
        <span className={styles.energyLabel}>Forest Energy</span>
        <div className={styles.barTrack}>
          <div
            className={styles.barFill}
            style={{
              width: `${energy * 100}%`,
              background: `linear-gradient(to right, #4ade80, ${color})`,
              boxShadow: `0 0 10px ${color}88`,
            }}
          />
        </div>
      </div>

      {/* Zone transition flash */}
      {isEntering && (
        <div
          className={styles.transitionFlash}
          style={{ borderColor: color, boxShadow: `inset 0 0 60px ${color}22` }}
        />
      )}
    </>
  )
}
