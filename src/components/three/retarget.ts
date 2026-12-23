import * as THREE from 'three'
/**
 * Puts motion-captured moves made for one human skeleton onto another, even when
 * the two stand differently at rest (arms out in a T, or down in an A; turned or
 * scaled at the root). Each bone copies how much the source bone turned *in the
 * world* from its rest pose; that's then turned back into the target's own local
 * rotations, frame by frame (30 a second). Rotations only, and the hips' height.
 *
 * `source` is the moves' scene (its bones named like "mixamorigLeftArm");
 * `target` is the character, with bones named "LeftArm" (same names, no prefix).
 */
const FPS = 30
const strip = (n: string) => n.replace(/^mixamorig:?/, '')
export function retargetClip(source: THREE.Object3D, target: THREE.Object3D, clip: THREE.AnimationClip, restClip?: THREE.AnimationClip): THREE.AnimationClip {
  // Bones by name, the target's in parent-first order
  const src = new Map<string, THREE.Object3D>()
  source.traverse((o) => src.set(strip(o.name), o))
  const order: { name: string; bone: THREE.Object3D; from: THREE.Object3D }[] = []
  target.traverse((o) => { const s = src.get(o.name); if (s && o !== target) order.push({ name: o.name, bone: o, from: s }) })
  // Rest poses (in the world). The source's is its T-pose clip when given (the bones'
  // own default transforms are just whatever pose it was saved in)
  const saveSrc = [...src.values()].map((o) => o.quaternion.clone())
  const mixer = new THREE.AnimationMixer(source)
  if (restClip) { const ra = mixer.clipAction(restClip); ra.play(); mixer.setTime(0); ra.stop() }
  // Face the same way: if the source's left hip is on the other side from the target's, turn it round
  const spin0 = source.rotation.y
  const sideOf = (root: THREE.Object3D, hips: string, leg: string) => {
    root.updateMatrixWorld(true)
    const h = root.getObjectByName(hips), l = root.getObjectByName(leg)
    return h && l ? Math.sign(l.getWorldPosition(new THREE.Vector3()).x - h.getWorldPosition(new THREE.Vector3()).x) : 0
  }
  const sS = sideOf(source, 'mixamorigHips', 'mixamorigLeftUpLeg'), sT = sideOf(target, 'Hips', 'LeftUpLeg')
  if (sS && sT && sS !== sT) source.rotation.y += Math.PI
  source.updateMatrixWorld(true)
  const wq = (o: THREE.Object3D) => o.getWorldQuaternion(new THREE.Quaternion())
  const restS = new Map(order.map((b) => [b.name, wq(b.from)]))
  // The target's arms may rest angled down (an A-pose): for measuring, lift them straight out
  // sideways, like the source's T-pose, so both start from the same pose
  const saveT = order.map((b) => b.bone.quaternion.clone())
  target.updateMatrixWorld(true)
  for (const side of ['Left', 'Right']) {
    const arm = target.getObjectByName(`${side}Arm`), fore = target.getObjectByName(`${side}ForeArm`)
    const hand = target.getObjectByName(`${side}Hand`)
    for (const [bone, child] of [[arm, fore], [fore, hand]] as const) {
      if (!bone || !child || !bone.parent) continue
      target.updateMatrixWorld(true)
      const a = bone.getWorldPosition(new THREE.Vector3()), c = child.getWorldPosition(new THREE.Vector3())
      const cur = c.sub(a).normalize()
      const want = new THREE.Vector3(Math.sign(cur.x) || 1, 0, 0)
      const turn = new THREE.Quaternion().setFromUnitVectors(cur, want)
      const w = wq(bone).premultiply(turn)
      bone.quaternion.copy(wq(bone.parent).invert().multiply(w))
    }
  }
  target.updateMatrixWorld(true)
  const restT = new Map(order.map((b) => [b.name, wq(b.bone)]))
  const parentRestT = new Map(order.map((b) => [b.name, b.bone.parent ? wq(b.bone.parent) : new THREE.Quaternion()]))
  order.forEach((b, i) => b.bone.quaternion.copy(saveT[i]))
  target.updateMatrixWorld(true)
  // Play the source clip on its own skeleton, and read it back frame by frame
  const act = mixer.clipAction(clip)
  act.play()
  const frames = Math.max(2, Math.round(clip.duration * FPS) + 1)
  const times = new Float32Array(frames)
  const values = new Map(order.map((b) => [b.name, new Float32Array(frames * 4)]))
  const worldT = new Map<string, THREE.Quaternion>()
  const d = new THREE.Quaternion(), loc = new THREE.Quaternion()
  for (let f = 0; f < frames; f++) {
    const t = Math.min(clip.duration, f / FPS)
    times[f] = t
    mixer.setTime(t)
    source.updateMatrixWorld(true)
    worldT.clear()
    for (const b of order) {
      // How far this bone has turned in the world since rest, applied to the target's own rest
      d.copy(restS.get(b.name)!).invert().premultiply(wq(b.from))   // now * rest^-1
      const w = new THREE.Quaternion().copy(d).multiply(restT.get(b.name)!)
      worldT.set(b.name, w)
      // Back into the target bone's local space (its parent as moved this frame, or at rest)
      const p = b.bone.parent && worldT.has(b.bone.parent.name) ? worldT.get(b.bone.parent.name)! : parentRestT.get(b.name)!
      loc.copy(p).invert().multiply(w)
      loc.toArray(values.get(b.name)!, f * 4)
    }
  }
  act.stop(); mixer.uncacheRoot(source)
  source.rotation.y = spin0; source.updateMatrixWorld(true)
  ;[...src.values()].forEach((o, i) => o.quaternion.copy(saveSrc[i]))
  const tracks = order.map((b) => new THREE.QuaternionKeyframeTrack(`${b.name}.quaternion`, Array.from(times), Array.from(values.get(b.name)!)))
  return new THREE.AnimationClip(clip.name, clip.duration, tracks)
}
