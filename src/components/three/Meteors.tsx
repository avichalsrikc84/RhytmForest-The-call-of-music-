import { useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { daylight } from '../../world/timeOfDay'

/** A shooting star every so often on a clear night: one glowing streak, no lights. */
export default function Meteors() {
  const ref = useRef<THREE.Mesh>(null)
  const { camera } = useThree()
  const st = useRef({ next: 8, t: -1, pos: new THREE.Vector3(), dir: new THREE.Vector3() })
  const { geo, mat } = useMemo(() => {
    const g = new THREE.PlaneGeometry(1, 0.05, 8, 1)
    const p = g.attributes.position
    const c = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) {
      const k = Math.pow(p.getX(i) + 0.5, 3)         // 0 at the tail, 1 at the head
      c[i * 3] = k * 1.0; c[i * 3 + 1] = k * 0.95; c[i * 3 + 2] = k * 0.8
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3))
    const m = new THREE.MeshBasicMaterial({
      vertexColors: true, blending: THREE.AdditiveBlending, transparent: true,
      depthWrite: false, depthTest: false, fog: false, toneMapped: false, side: THREE.DoubleSide,
    })
    m.userData.rfNoLift = true
    return { geo: g, mat: m }
  }, [])
  const q = useMemo(() => new THREE.Quaternion(), [])
  const v = useMemo(() => new THREE.Vector3(), [])

  useFrame((_, dt) => {
    const m = ref.current
    if (!m) return
    const s = st.current
    const clear = daylight.fireflies > 0.6
    if (s.t < 0) {
      m.visible = false
      s.next -= dt
      if (s.next <= 0 && clear) {
        // Somewhere in front of you, fairly high up
        const look = camera.getWorldDirection(v)
        const yaw = Math.atan2(look.x, look.z) + (Math.random() - 0.5) * 1.6
        const el = 0.5 + Math.random() * 0.6
        s.pos.set(Math.sin(yaw) * Math.cos(el), Math.sin(el), Math.cos(yaw) * Math.cos(el)).multiplyScalar(170)
        const side = Math.random() < 0.5 ? -1 : 1
        s.dir.set(Math.cos(yaw) * side, -0.45, -Math.sin(yaw) * side).normalize()
        s.t = 0
        s.next = 14 + Math.random() * 22
      } else if (s.next <= 0) s.next = 5
      return
    }
    s.t += dt
    if (s.t > 0.9) { s.t = -1; m.visible = false; return }
    const speed = 130
    m.visible = true
    m.position.copy(camera.position).add(s.pos).addScaledVector(s.dir, speed * s.t)
    // Face the camera, then spin the streak so it points along its path
    m.quaternion.copy(camera.quaternion)
    q.copy(camera.quaternion).invert()
    v.copy(s.dir).applyQuaternion(q)
    m.rotateZ(Math.atan2(v.y, v.x))
    const fade = Math.sin(Math.min(1, s.t / 0.9) * Math.PI)
    m.scale.set(30, 1.6, 1)
    mat.opacity = fade
  })
  return <mesh ref={ref} geometry={geo} material={mat} visible={false} renderOrder={50} frustumCulled={false} />
}
