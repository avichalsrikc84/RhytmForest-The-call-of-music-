import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { usePhoto } from '../../world/photo'

/** Inside the scene: takes the picture right after a frame is drawn, then saves it as a file. */
export default function PhotoShot() {
  const { gl } = useThree()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return
      if (e.code === 'KeyU') usePhoto.getState().toggle()
      else if ((e.code === 'Enter' || e.code === 'Space') && usePhoto.getState().on) { e.preventDefault(); usePhoto.getState().take() }
      else if (e.code === 'Escape' && usePhoto.getState().on) usePhoto.getState().toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const done = useRef(usePhoto.getState().snap)
  useFrame(() => {
    const s = usePhoto.getState().snap
    if (s === done.current) return
    done.current = s
    try {
      const url = gl.domElement.toDataURL('image/jpeg', 0.92)
      const a = document.createElement('a')
      a.href = url
      a.download = `RhythmForest-${new Date().toISOString().replace(/[:.]/g, '-')}.jpg`
      document.body.appendChild(a); a.click(); a.remove()
      usePhoto.setState((p) => ({ shots: p.shots + 1 }))
    } catch (err) { console.warn('photo failed', err) }
  }, 10)
  return null
}
