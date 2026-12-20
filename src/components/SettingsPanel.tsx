import { useEffect } from 'react'
import { useSettings, type WeatherMode, type GraphicsChoice } from '../world/settings'
import { useGfx, PRESETS, detected, gpu } from '../world/quality'
import { useForestStore } from '../store/useForestStore'
import { useNight } from '../world/night'
import styles from './SettingsPanel.module.css'
import { fallNight } from '../world/timeOfDay'
import { weather } from '../world/rhythm'
import { thunderClap } from './three/Ambience'
import { useSongTrees } from '../world/songTrees'

const GRAPHICS: [GraphicsChoice, string][] = [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]
/** The graphics card's name, tidied for showing */
const gpuName = () => (gpu.renderer.match(/(NVIDIA GeForce|GeForce|AMD Radeon|Radeon|Intel\(R\)|Intel|Apple M\d|Quadro|Mali|Adreno)[^,(]*/i)?.[0] ?? 'this PC').replace(/\(R\)|\(TM\)/g, '').replace(/\s+/g, ' ').trim()
const WEATHERS: [WeatherMode, string][] = [['auto', 'Auto'], ['sunny', 'Sunny'], ['rain', 'Rain'], ['storm', 'Storm'], ['snow', 'Snow']]
const WEATHER_HINT: Record<WeatherMode, string> = {
  auto: 'Follows your music: rain for sad songs, storms for loud ones.',
  sunny: 'Clear skies and bright air, whatever plays.',
  rain: 'A steady rain over the forest.',
  storm: 'Heavy rain, wind, thunder and lightning.',
  snow: 'Snow falls and settles on the ground.',
}

/** Night mode switched on: a flash of lightning, thunder, and it's suddenly night. */
function nightfall() {
  if (!fallNight()) return
  weather.flash = 1.2
  window.setTimeout(() => { weather.flash = Math.max(weather.flash, 0.8) }, 140)
  thunderClap(0.35, 1)
  useSongTrees.getState().showToast('Night falls over the forest. (Night mode is on in Settings.)')
}

/** Settings: volumes, mouse sensitivity, footsteps, and relaxed play (no Challava). Opens with O. */
export default function SettingsPanel() {
  const s = useSettings()
  const volume = useForestStore((st) => st.volume)
  const setVolume = useForestStore((st) => st.setVolume)
  const seated = useForestStore((st) => st.seated)
  const awake = useNight((st) => st.awake)
  const level = useGfx((st) => st.level)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const a = document.activeElement
      if (a instanceof HTMLInputElement && a.type === 'text') return
      if (a instanceof HTMLTextAreaElement) return
      if (e.code === 'KeyO' && !e.repeat && !e.ctrlKey) {
        const open = !useSettings.getState().open
        useSettings.getState().setOpen(open)
        if (open) document.exitPointerLock?.()
      } else if (e.code === 'Escape' && useSettings.getState().open) {
        useSettings.getState().setOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const toggle = () => {
    s.setOpen(!s.open)
    if (!s.open) document.exitPointerLock?.()
  }

  return (
    <>
      {!seated && awake && (
        <button className={styles.gear} onClick={toggle} title="Settings (O)" aria-label="Settings">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path fill="currentColor" d="M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3.3h-4l-.4 2.6a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.4 7.4 0 0 0 1.7 1l.4 2.6h4l.4-2.6a7.4 7.4 0 0 0 1.7-1l2.5 1 2-3.5zM13 15.5A3.5 3.5 0 1 1 13 8.5a3.5 3.5 0 0 1 0 7z" />
          </svg>
          Settings
        </button>
      )}

      {s.open && (
        <div className={styles.backdrop} onClick={() => s.setOpen(false)}>
          <div className={styles.panel} onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Settings">
            <div className={styles.head}>
              <h2>Settings</h2>
              <button className={styles.close} onClick={() => s.setOpen(false)} aria-label="Close">×</button>
            </div>

            <Slider label="Music" value={volume} onChange={setVolume} />
            <Slider label="Forest sounds" hint="Birds, wind, crickets, campfire, footsteps" value={s.forestVolume} onChange={(v) => s.update({ forestVolume: v })} />
            <Slider label="Challava" hint="Knocks, whispers, the chase and the chant" value={s.nightVolume} onChange={(v) => s.update({ nightVolume: v })} />
            <Slider label="Voice-over" hint="Reads the story and what happens aloud. All the way left: off." value={s.voiceVolume}
              show={(v) => (v < 0.02 ? 'Off' : `${Math.round(v * 100)}%`)} onChange={(v) => s.update({ voiceVolume: v })} />
            <Toggle label="Captions" hint="Subtitles for the voice-over and for important sounds (knocks, growls, thunder)." value={s.captions} onChange={(v) => s.update({ captions: v })} />
            <Slider label="Mouse sensitivity" value={s.mouseSens} min={0.3} max={2.5} step={0.05} show={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => s.update({ mouseSens: v })} />

            <Toggle label="Footsteps" value={s.footsteps} onChange={(v) => s.update({ footsteps: v })} />
            <Toggle label="The Challava comes after midnight" value={s.challava}
              hint={s.challava ? 'Turn off for relaxed play. (At night, Ctrl+Shift+H still brings it if you ask.)' : 'Relaxed play: it won\'t come by itself.'}
              onChange={(v) => s.update({ challava: v })} />
            <Toggle label="Night mode" value={s.nightMode}
              hint={s.nightMode ? 'It stays night. Turn off and morning comes back in its own time.' : 'Night falls right now, and it stays night.'}
              onChange={(v) => { s.update({ nightMode: v }); if (v) nightfall() }} />
            <Slider label="Fog" hint="How thick the mist is between the trees. Left: clear air. Right: thick fog." value={s.fog} min={0} max={2} step={0.05}
              show={(v) => (v < 0.03 ? 'None' : `${Math.round(v * 100)}%`)} onChange={(v) => s.update({ fog: v })} />
            <div className={styles.row}>
              <span className={styles.label}>Graphics<small>{s.graphics === 'auto' ? `Auto chose ${PRESETS[detected].label} for ${gpuName()}. ${PRESETS[detected].hint}` : PRESETS[level].hint}</small></span>
              <div className={styles.chips} role="radiogroup" aria-label="Graphics quality">
                {GRAPHICS.map(([id, name]) => (
                  <button key={id} type="button" role="radio" aria-checked={s.graphics === id}
                    className={s.graphics === id ? styles.chipOn : ''} onClick={() => s.update({ graphics: id })}>{name}</button>
                ))}
              </div>
            </div>
            <div className={styles.row}>
              <span className={styles.label}>Weather<small>{WEATHER_HINT[s.weather]}</small></span>
              <div className={styles.chips} role="radiogroup" aria-label="Weather">
                {WEATHERS.map(([id, name]) => (
                  <button key={id} type="button" role="radio" aria-checked={s.weather === id}
                    className={s.weather === id ? styles.chipOn : ''} onClick={() => s.update({ weather: id })}>{name}</button>
                ))}
              </div>
            </div>

            <div className={styles.foot}>
              <button className={styles.reset} onClick={() => { s.reset(); setVolume(0.8) }}>Reset to defaults</button>
              <span>Saved automatically · press O to close</span>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

function Slider({ label, hint, value, onChange, min = 0, max = 1, step = 0.01, show }: {
  label: string; hint?: string; value: number; onChange: (v: number) => void
  min?: number; max?: number; step?: number; show?: (v: number) => string
}) {
  return (
    <label className={styles.row}>
      <span className={styles.label}>{label}{hint && <small>{hint}</small>}</span>
      <input type="range" min={min} max={max} step={step} value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))} />
      <span className={styles.val}>{show ? show(value) : `${Math.round(value * 100)}%`}</span>
    </label>
  )
}

function Toggle({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className={styles.row}>
      <span className={styles.label}>{label}{hint && <small>{hint}</small>}</span>
      <button type="button" role="switch" aria-checked={value}
        className={`${styles.switch} ${value ? styles.on : ''}`} onClick={() => onChange(!value)}>
        <span />
      </button>
    </label>
  )
}
