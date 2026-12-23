import { useEffect, useMemo } from 'react'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { addSpot } from '../../world/interact'
import { useMyDiary } from '../../world/myDiary'
import { useForestStore } from '../../store/useForestStore'
import { gameClock } from '../../world/timeOfDay'
import { CABIN_INNER_FLOOR } from '../../world/layout'
/**
 * Your diary, a leather-bound book (Poly Haven, CC0) lying on the cabin's plank
 * table. Walk up to it, or sit at the table, and press E to write in it.
 */
const URL = '/models/props/diary_book.glb'
/** The table under the front window (Cabin.tsx TABLE) */
const TABLE = { x: -4.95, z: 1.5, top: CABIN_INNER_FLOOR + 0.76 }
const AT = { x: TABLE.x - 0.08, z: TABLE.z - 0.16, rotY: 1.35 }
export default function DiaryBook() {
  const { scene } = useGLTF(URL)
  const book = useMemo(() => {
    const g = scene.clone(true)
    // The scan stands upright (spine along y): lay it flat, cover up, resting on the table
    g.rotation.set(0, 0, Math.PI / 2)
    g.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(g)
    const c = box.getCenter(new THREE.Vector3())
    g.position.set(-c.x, -box.min.y, -c.z)
    g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true } })
    return g
  }, [scene])
  useEffect(() => addSpot({
    id: 'mydiary', x: AT.x, z: AT.z, r: 1.35,
    // (Right by the stool, E sits you down at the table instead, and the diary opens)
    label: () => {
      const f = useForestStore.getState()
      if (useMyDiary.getState().open || (f.nearSeat && f.seatId === 'stool')) return null
      return `Write in your diary (Day ${Math.max(1, gameClock.day)})`
    },
    act: () => useMyDiary.getState().setOpen(true),
  }), [])
  // Sitting down at the table opens the diary; Enter opens it again while you sit there
  useEffect(() => {
    const atTable = (s: { seated: boolean; seatId: string }) => s.seated && s.seatId === 'stool'
    const off = useForestStore.subscribe((s, p) => { if (atTable(s) && !atTable(p)) useMyDiary.getState().setOpen(true) })
    const onKey = (e: KeyboardEvent) => {
      const a = document.activeElement
      if (e.code !== 'Enter' || e.repeat || a instanceof HTMLTextAreaElement || a instanceof HTMLInputElement) return
      if (atTable(useForestStore.getState()) && !useMyDiary.getState().open) useMyDiary.getState().setOpen(true)
    }
    window.addEventListener('keydown', onKey)
    return () => { off(); window.removeEventListener('keydown', onKey) }
  }, [])
  return (
    <group position={[AT.x, TABLE.top, AT.z]} rotation={[0, AT.rotY, 0]}>
      <primitive object={book} />
    </group>
  )
}
useGLTF.preload(URL)
