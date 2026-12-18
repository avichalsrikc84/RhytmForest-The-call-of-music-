import { useEffect, useState } from 'react'
import { usePhoto } from '../world/photo'

/** Photo mode hint and a white flash when you take a picture. */
export default function PhotoHint() {
  const on = usePhoto((s) => s.on)
  const shots = usePhoto((s) => s.shots)
  const [flash, setFlash] = useState(false)
  useEffect(() => {
    if (!shots) return
    setFlash(true)
    const t = setTimeout(() => setFlash(false), 220)
    return () => clearTimeout(t)
  }, [shots])
  return (
    <>
      {flash && <div style={{ position: 'fixed', inset: 0, background: '#fff', opacity: 0.7, zIndex: 90, pointerEvents: 'none' }} />}
      {on && (
        <div style={{ position: 'fixed', bottom: 18, left: '50%', transform: 'translateX(-50%)', zIndex: 80, padding: '8px 16px', borderRadius: 10, background: 'rgba(0,0,0,0.45)', color: '#d8f5df', font: '14px Cinzel, serif', letterSpacing: 1, pointerEvents: 'none', opacity: 0.8 }}>
          Photo mode · Enter: take picture ({shots} saved) · U or Esc: leave
        </div>
      )}
    </>
  )
}
