import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { scaler } from './three/Performance'

/**
 * Small FPS + GPU readout (top-centre). Press F3 to toggle.
 * Writes straight to a DOM node so it never triggers React re-renders.
 */
export default function FpsMeter() {
  const gl = useThree((s) => s.gl)
  const el = useRef<HTMLDivElement | null>(null)
  const frames = useRef(0)
  const last = useRef(performance.now())

  useEffect(() => {
    const ctx = gl.getContext()
    const dbg = ctx.getExtension('WEBGL_debug_renderer_info')
    const gpu = dbg ? String(ctx.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : 'unknown GPU'

    const div = document.createElement('div')
    div.style.cssText =
      'position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:999;' +
      'font:11px/1.4 monospace;color:#4ade80;background:rgba(0,0,0,.55);' +
      'padding:3px 10px;border-radius:6px;pointer-events:none;white-space:nowrap'
    div.dataset.gpu = gpu.replace(/^ANGLE \(|\)$/g, '')
    div.textContent = `-- fps · ${div.dataset.gpu}`
    document.body.appendChild(div)
    el.current = div

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F3') div.style.display = div.style.display === 'none' ? '' : 'none'
    }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey); div.remove() }
  }, [gl])

  useFrame(() => {
    frames.current++
    const now = performance.now()
    if (now - last.current >= 500 && el.current) {
      const fps = Math.round((frames.current * 1000) / (now - last.current))
      el.current.textContent = `${fps} fps · ${Math.round(scaler.scale * 100)}% resolution · ${el.current.dataset.gpu}`
      frames.current = 0
      last.current = now
    }
  })

  return null
}
