import React, { useEffect, useState } from 'react'
import { onSceneReady } from './world/preload'
import ForestScene from './components/ForestScene'
import HUD from './components/HUD'
import ZonePanel from './components/ZonePanel'
import SplashScreen from './components/SplashScreen'
import MusicPlayer from './components/MusicPlayer'
import BirdSearch from './components/BirdSearch'
import ControlsHint from './components/ControlsHint'
import SeatOverlay from './components/SeatOverlay'
import SongTreeOverlay from './components/SongTreeOverlay'
import AnimalOverlay from './components/AnimalOverlay'
import NightOverlay from './components/NightOverlay'
import { useNight } from './world/night'
import { useMode } from './world/mode'
import { restore, newGame, startAutosave } from './world/save'
import SettingsPanel from './components/SettingsPanel'
import StoryPage from './components/StoryPage'
import { MiniMap } from './components/ForestMap'
import Journal from './components/Journal'
import CraftPanel from './components/CraftPanel'
import PhotoHint from './components/PhotoHint'
import { usePhoto } from './world/photo'
import { useEscape } from './components/three/Escape'
import { ObjectivesPanel, InteractPrompt, Narration, ThreatWarning, HurtFlash, EscapeOverlay, ChalawaNear } from './components/SurvivalHUD'
import { startStreaks } from './world/streaks'
import { startVoice } from './world/voiceHooks'
import { startDiary } from './world/myDiary'
import MyDiary from './components/MyDiary'
import CutsceneOverlay from './components/CutsceneOverlay'
import { useCutscene } from './world/cutscene'
import Captions from './components/Captions'

import { useForestStore } from './store/useForestStore'
import { useMusicEngine } from './hooks/useMusicEngine'
import { useYouTubePlayer } from './hooks/useYouTubePlayer'
import { useVoiceSearch } from './hooks/useVoiceSearch'
import styles from './App.module.css'

function Forest() {
  useMusicEngine()    // zone → Spotify → YouTube
  useYouTubePlayer()  // hidden player + progress tick
  useVoiceSearch()    // voice search initialisation (mic detection)
  const seated = useForestStore((s) => s.seated)
  const awake = useNight((s) => s.awake)
  // (The walk out at the end is a film: no UI)
  const photo = usePhoto((s) => s.on)
  const escaping = useEscape((s) => s.stage === 'walk' || s.stage === 'road')
  const film = useCutscene((s) => !!s.playing)
  useEffect(() => { startAutosave(); startStreaks(); startVoice(); startDiary() }, [])
  // Dark veil until every shader is compiled, then a slow fade into the forest
  const [sceneReady, setSceneReady] = useState(false)
  const [veilGone, setVeilGone] = useState(false)
  useEffect(() => {
    const off = onSceneReady(() => setSceneReady(true))
    // Never leave you staring at the veil if warm-up hits a snag
    const t = setTimeout(() => setSceneReady(true), 60000)
    return () => { off(); clearTimeout(t) }
  }, [])
  useEffect(() => {
    if (!sceneReady) return
    const t = setTimeout(() => setVeilGone(true), 1600)
    return () => clearTimeout(t)
  }, [sceneReady])

  return (
    <>
      <ForestScene />
      <PhotoHint />
      {!veilGone && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 50, background: '#050b07',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: '#9fd8b0', fontFamily: "'Cinzel', serif", letterSpacing: '0.12em', fontSize: '0.95rem',
          opacity: sceneReady ? 0 : 1, transition: 'opacity 1.5s ease', pointerEvents: sceneReady ? 'none' : 'auto',
        }}>
          The forest is waking…
        </div>
      )}
      {/* Everything fades away while sitting by the fire, or lying on the day bed */}
      <div className={seated || !awake || escaping || photo || film ? styles.uiHidden : styles.ui}>
        <HUD />
        <ZonePanel />
      <MiniMap />
        <MusicPlayer />
        <BirdSearch />
        <ControlsHint />
        <ObjectivesPanel />
      </div>
      <InteractPrompt />
      <ThreatWarning />
      <HurtFlash />
      <ChalawaNear />
      <SeatOverlay />
      <SongTreeOverlay />
      <AnimalOverlay />
      <NightOverlay />
      <SettingsPanel />
      <Journal />
      <StoryPage />
      <CraftPanel />
      <Narration />
      <EscapeOverlay />
      <MyDiary />
      <CutsceneOverlay />
      <Captions />
    </>
  )
}

/** F11 takes the window in and out of full screen (it starts full screen). */
function useFullscreenKey() {
  // Full screen once the game has started (the window itself opens maximized:
  // opening it straight into full screen made the app close by itself)
  useEffect(() => {
    const t = window.setTimeout(async () => {
      try {
        const { getCurrentWindow } = await import('@tauri-apps/api/window')
        const w = getCurrentWindow()
        if (!(await w.isFullscreen())) await w.setFullscreen(true)
      } catch { /* in a browser: nothing to do */ }
    }, 1500)
    return () => clearTimeout(t)
  }, [])
  useEffect(() => {
    const onKey = async (e: KeyboardEvent) => {
      if (e.code !== 'F11') return
      e.preventDefault()
      try {
        const { getCurrentWindow } = await import('@tauri-apps/api/window')
        const w = getCurrentWindow()
        await w.setFullscreen(!(await w.isFullscreen()))
      } catch { /* in a browser (not the installed app): the browser's own F11 does it */ }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

export default function App() {
  useFullscreenKey()
  const [started, setStarted] = useState(false)

  return (
    <div className={styles.app}>
      {!started
        ? <SplashScreen onEnter={(mode) => {
            if (mode === 'continue') restore()
            else { useMode.getState().set(mode === 'free' ? 'free' : 'story'); newGame() }
            setStarted(true)
          }} />
        : <Forest />
      }
    </div>
  )
}
