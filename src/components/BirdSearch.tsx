import React, { useState, useEffect, useRef } from 'react'
import { useForestStore } from '../store/useForestStore'
import { useVoiceSearch } from '../hooks/useVoiceSearch'
import styles from './BirdSearch.module.css'

const PHASE_MESSAGES: Record<string, string> = {
  idle:            '',
  flying_to_hand:  'A ring of golden light opens in the sky…',
  on_hand:         'The phoenix has landed. Speak your song to it',
  listening:       'Listening…',
  flying_to_tree:  'The phoenix carries your wish to the Ancient Tree…',
  perched:         'The Ancient Tree awakens…',
  song_descending: 'Music descends from the skies ✨',
}

export default function BirdSearch() {
  const birdPhase     = useForestStore((s) => s.birdPhase)
  const voiceQuery    = useForestStore((s) => s.voiceQuery)
  const voiceListening= useForestStore((s) => s.voiceListening)
  const voiceSupported= useForestStore((s) => s.voiceSupported)
  const lanternColor  = useForestStore((s) => s.lanternColor)

  const { summonBird, startListening, stopListening, submitTextSearch, dismissBird } = useVoiceSearch()

  const [textInput, setTextInput] = useState('')
  const [showTextFallback, setShowTextFallback] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const isActive  = birdPhase !== 'idle'
  const isOnHand  = birdPhase === 'on_hand'
  const isFlying  = birdPhase === 'flying_to_hand' || birdPhase === 'flying_to_tree'
  const isFinished= birdPhase === 'perched' || birdPhase === 'song_descending'

  // B calls the bird while exploring
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyB' || e.repeat) return
      const a = document.activeElement
      if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) return
      const s = useForestStore.getState()
      if (s.birdPhase === 'idle' && !s.seated) summonBird()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [summonBird])

  // Once the bird lands, free the mouse so the player can tap the mic or type
  useEffect(() => {
    if (isOnHand && document.pointerLockElement) document.exitPointerLock()
  }, [isOnHand])

  // Auto-show text fallback if no mic support when bird lands
  useEffect(() => {
    if (isOnHand && !voiceSupported) {
      setShowTextFallback(true)
      setTimeout(() => inputRef.current?.focus(), 300)
    }
  }, [isOnHand, voiceSupported])

  // Auto-dismiss after song starts playing
  useEffect(() => {
    if (birdPhase === 'perched') {
      const t = setTimeout(() => {}, 3000)
      return () => clearTimeout(t)
    }
  }, [birdPhase])

  const handleTextSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!textInput.trim()) return
    setShowTextFallback(false)
    submitTextSearch(textInput.trim())
    setTextInput('')
  }

  return (
    <>
      {/* ── Summon button — always visible when idle ── */}
      {!isActive && (
        <button className={styles.summonBtn} onClick={summonBird}
          style={{ '--accent': lanternColor } as React.CSSProperties}>
          <span className={styles.summonIcon}>
            <BirdIcon />
          </span>
          <span className={styles.summonLabel}>Call the Bird</span>
          <span className={styles.summonSub}>search any song · press B</span>
        </button>
      )}

      {/* ── Full overlay when bird is active ── */}
      {isActive && (
        <div className={`${styles.overlay} ${isFinished ? styles.overlayFading : ''}`}
          style={{ '--accent': lanternColor } as React.CSSProperties}>

          {/* Cinematic phase message */}
          <div className={`${styles.phaseMsg} ${isFlying ? styles.phaseFly : ''}`}>
            <div className={styles.phaseDots}>
              <span /><span /><span />
            </div>
            <p key={birdPhase}>{PHASE_MESSAGES[birdPhase]}</p>
          </div>

          {/* Voice query display — what was heard */}
          {voiceQuery && (
            <div className={styles.queryDisplay}>
              <span className={styles.queryQuote}>"</span>
              <span className={styles.queryText}>{voiceQuery}</span>
              <span className={styles.queryQuote}>"</span>
            </div>
          )}

          {/* On-hand controls */}
          {isOnHand && (
            <div className={styles.handControls}>
              {voiceSupported && !showTextFallback ? (
                <>
                  {!voiceListening ? (
                    <button className={styles.micBtn} onClick={startListening}
                      style={{ background: lanternColor }}>
                      <MicIcon />
                      <span>Speak your song</span>
                    </button>
                  ) : (
                    <button className={`${styles.micBtn} ${styles.micActive}`} onClick={stopListening}
                      style={{ background: '#ef4444' }}>
                      <MicIcon />
                      <span>Tap to send…</span>
                      <span className={styles.listeningRing} />
                      <span className={styles.listeningRing2} />
                    </button>
                  )}
                  <button className={styles.typeBtn}
                    onClick={() => { setShowTextFallback(true); setTimeout(() => inputRef.current?.focus(), 100) }}>
                    Type instead
                  </button>
                </>
              ) : (
                <form className={styles.textForm} onSubmit={handleTextSubmit}>
                  <div className={styles.textInputWrapper}>
                    <span className={styles.textInputIcon}>♪</span>
                    <input
                      ref={inputRef}
                      className={styles.textInput}
                      placeholder="Song name or artist…"
                      value={textInput}
                      onChange={(e) => setTextInput(e.target.value)}
                      autoFocus
                    />
                  </div>
                  <button type="submit" className={styles.sendBtn}
                    style={{ background: lanternColor }}
                    disabled={!textInput.trim()}>
                    Send with bird
                    <BirdIcon small />
                  </button>
                </form>
              )}
            </div>
          )}

          {/* Dismiss */}
          {!isFinished && (
            <button className={styles.dismissBtn} onClick={dismissBird}>
              × Release bird
            </button>
          )}

          {/* Song descending — golden sky shimmer */}
          {birdPhase === 'song_descending' && (
            <div className={styles.skyShimmer} style={{ '--accent': lanternColor } as React.CSSProperties}>
              {Array.from({ length: 24 }, (_, i) => (
                <span key={i} className={styles.skyNote}
                  style={{
                    left: `${Math.random() * 100}%`,
                    animationDelay: `${Math.random() * 1.5}s`,
                    animationDuration: `${1.5 + Math.random() * 1.5}s`,
                  }}>
                  {['♪', '♫', '♩', '♬'][i % 4]}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  )
}

function MicIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 14c1.66 0 2.99-1.34 2.99-3L15 5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.3-3c0 3-2.54 5.1-5.3 5.1S6.7 14 6.7 11H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c3.28-.48 6-3.3 6-6.72h-1.7z"/>
    </svg>
  )
}

function BirdIcon({ small }: { small?: boolean }) {
  const s = small ? 14 : 22
  return (
    <svg width={s} height={s} viewBox="0 0 32 32" fill="currentColor">
      <path d="M28 8c-2-3-6-4-9-2L4 14l8 2-4 6 6-2 2 6 4-8 6 1c3-1 5-4 4-7l-2-4z" opacity="0.9"/>
    </svg>
  )
}
