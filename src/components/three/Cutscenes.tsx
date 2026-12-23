import { useEffect } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { tickCutscene, setEyeSource, playOpening, playFirstNight } from '../../world/cutscene'
import { useNight } from '../../world/night'
import { useMode } from '../../world/mode'
import { gameClock } from '../../world/timeOfDay'
import { useStory } from '../../world/story'
/**
 * Drives the story cutscenes' camera (world/cutscene.ts), and starts the ones
 * that come from the story itself: the opening on the first morning.
 * (The phoenix and the Challava start theirs from Bird.tsx and Challava.tsx.)
 */
export default function Cutscenes() {
  const camera = useThree((s) => s.camera)
  useEffect(() => {
    setEyeSource(() => {
      const fwd = new THREE.Vector3()
      camera.getWorldDirection(fwd)
      const flat = new THREE.Vector3(fwd.x, 0, fwd.z)
      if (flat.lengthSq() < 1e-6) flat.set(0, 0, -1)
      flat.normalize()
      return { pos: camera.position.clone(), look: camera.position.clone().addScaledVector(fwd, 10), fwd: flat }
    })
    // The opening: the first time you get up in a new story
    const off = useNight.subscribe((s, p) => {
      if (s.awake && !p.awake && useMode.getState().mode === 'story' && gameClock.day === 1 && !useStory.getState().ended) {
        // (A moment for the camera to settle on your eyes first)
        window.setTimeout(() => playOpening(), 400)
      }
    })
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__rfCut = { playOpening, playFirstNight }
    return off
  }, [camera])
  useFrame((_, rawDt) => tickCutscene(Math.min(rawDt, 0.1), camera))
  return null
}
