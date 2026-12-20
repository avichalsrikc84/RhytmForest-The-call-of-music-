import { useEffect, useMemo, useRef, useState } from 'react'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { ANIMAL_URLS } from '../../world/animals'
import { onSceneReady } from '../../world/preload'
import { extendLoader, SPECIES } from './Animals'
import { POND_URLS } from './PondLife'
import { fitModel, headBones } from './animalMotion'
import { Pond } from './PondLife'
import { Den, Workshop, Stones, Camp, Hollow, AltarThings } from './DeepPlaces'
import { Highway } from './Highway'

export const BENCH_URL = '/models/painted_wooden_bench/painted_wooden_bench.gltf'
/** Fixed lists, so the hooks below always run in the same order. */
const ANIMAL_LIST = [...new Set(Object.values(ANIMAL_URLS))]
const POND_LIST = [...POND_URLS, BENCH_URL]

/**
 * Everything that only shows up later (the animals that wander in, the
 * deep-forest wildlife, everything at the pond) is put in the scene once,
 * hidden under the ground, while "the forest is waking". The warm-up then
 * uploads all their textures and builds every shader they need (shadows
 * included), and each species is measured for its real size. The pond and
 * the other places are mounted for real for the warm-up, then put away. Nothing of
 * that is left to do while you play, so nothing stalls a frame.
 */
export default function Prewarm() {
  // (One file at a time, exactly as the game asks for them: asking for a list
  //  is cached separately, and would warm up copies the game never uses)
  const animals = ANIMAL_LIST.map((url) => useGLTF(url, false, false, extendLoader))   // eslint-disable-line react-hooks/rules-of-hooks
  const pond = POND_LIST.map((url) => useGLTF(url))                                    // eslint-disable-line react-hooks/rules-of-hooks
  const animalUrls = ANIMAL_LIST
  const warmTruck = useRef<THREE.Group | null>(null)
  const [done, setDone] = useState(false)
  useEffect(() => onSceneReady(() => setDone(true)), [])

  const group = useMemo(() => {
    const g = new THREE.Group()
    g.position.set(0, -60, 0)
    const add = (o: THREE.Object3D) => {
      o.traverse((m) => { if ((m as THREE.Mesh).isMesh) { m.frustumCulled = false; (m as THREE.Mesh).castShadow = true } })
      g.add(o)
    }
    for (const gl of animals) add(cloneSkinned(gl.scene))
    for (const gl of pond) add(gl.scene.clone(true))
    // Each species measured once (the slow part of an animal arriving)
    for (const s of SPECIES) {
      const url = ANIMAL_URLS[s.file]
      if (!url) continue
      const i = animalUrls.indexOf(url)
      const gl = animals[i]
      if (!gl) continue
      const model = cloneSkinned(gl.scene)
      const holder = new THREE.Group()
      holder.add(model)
      const { head, neck } = headBones(model)
      fitModel(`${url}|${s.size}|${s.sizeBy}`, model, holder, gl.animations, s.size, s.sizeBy, head ?? neck)
    }
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__rfPrewarm = g
    return g
  }, [animals, pond, animalUrls])

  if (done) return null
  return (
    <>
      <primitive object={group} />
      {/* The places deep in the forest, for real (their own materials and shaders),
          just for the warm-up: they're put back when you actually get there */}
      <Pond />
      <Den />
      <Workshop />
      <Stones />
      <Camp />
      <Hollow />
      <AltarThings force />
      {/* The road at the end, so the walk out never stalls when it appears */}
      <Highway truck={warmTruck} traffic />
    </>
  )
}
