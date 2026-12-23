import React, { Suspense, useRef } from 'react'
// Ground mist in every material's fog — must load before the first render
import '../world/heightFog'
import { Canvas } from '@react-three/fiber'
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing'
import type { BloomEffect } from 'postprocessing'
import DayCycle from './three/DayCycle'
import ForestEnvironment from './three/ForestEnvironment'
import Fireflies from './three/Fireflies'
import FloatingMotes from './three/FloatingMotes'
import { ForestErrorBoundary } from './ForestErrorBoundary'
import FpsMeter from './FpsMeter'
import PlayerController from './three/PlayerController'
import PlayerHand from './three/PlayerHand'
import Bird from './three/Bird'
import SongTrees from './three/SongTrees'
import Creatures from './three/Creatures'
import Animals from './three/Animals'
import Ambience from './three/Ambience'
import Challava from './three/Challava'
import Weather from './three/Weather'
import Gatherables from './three/Gatherables'
import Clues from './three/Clues'
import DeepForest from './three/DeepForest'
import DeepPlaces from './three/DeepPlaces'
import Wildlife from './three/Wildlife'
import Predators from './three/Predators'
import ForestThings from './three/ForestThings'
import Instrument from './three/Instrument'
import FishingRod from './three/FishingRod'
import Homestead from './three/Homestead'
import Survival from './three/Survival'
import Escape from './three/Escape'
import Meteors from './three/Meteors'
import Fauna from './three/Fauna'
import Critters from './three/Critters'
import Undergrowth from './three/Undergrowth'
import DiaryBook from './three/DiaryBook'
import PlayerBody from './three/PlayerBody'
import Cutscenes from './three/Cutscenes'
import NestBirds from './three/NestBirds'
import Props from './three/Props'
import PhotoShot from './three/PhotoShot'
import Prewarm from './three/Prewarm'
import { FrameLimiter, WarmUp } from './three/Performance'
import { useGfx, PRESETS } from '../world/quality'
import styles from './ForestScene.module.css'

export default function ForestScene() {
  const bloomRef = useRef<BloomEffect>(null)
  const level = useGfx((s) => s.level)
  const q = PRESETS[level]
  return (
    <div className={styles.sceneWrapper}>
      <Canvas
        shadows                                      // full quality shadows kept
        camera={{ position: [0, 1.7, 8.5], fov: 62, near: 0.05, far: 400 }}
        gl={{
          // (Edges are smoothed once, by the effects pass below; a second, unused copy here cost speed)
          antialias: false,
          alpha: false,
          powerPreference: 'high-performance',
          stencil: false,
        }}
        dpr={[1, q.dprMax]}                               // (lowered automatically if a frame runs late: see FrameLimiter)
        frameloop="never"                            // FrameLimiter drives it at a steady 30 fps
        // Checking every shader for errors made the GPU finish compiling right away (a stall); only while developing
        onCreated={({ gl }) => { gl.debug.checkShaderErrors = import.meta.env.DEV }}
      >
        <FrameLimiter />
        <Suspense fallback={null}>
          {/* Mounts once everything below has loaded: compiles shaders before the forest shows */}
          <WarmUp />
          {/* Animals and the pond, hidden, so their shaders and textures are ready before you play */}
          <Prewarm />
          {/* Sky, sun/moon, fog, stars and lighting follow the computer's clock */}
          <DayCycle bloom={bloomRef} />

          <FpsMeter />
          {/* Order matters: camera moves first, then the hand follows it, then the bird reads the palm */}
          <PlayerController />
          {/* Story cutscenes: they take the camera for a moment */}
          <Cutscenes />
          <PlayerHand />
          <ForestErrorBoundary>
            {/* You: a whole character (T to see yourself from behind) */}
            <Suspense fallback={null}><PlayerBody /></Suspense>
            <ForestEnvironment />
            <Bird />
            <SongTrees />
            <Fireflies />
            <Creatures />
            <Animals />
            <FloatingMotes />
            {/* Real forest sound: birds, crickets, owl, wind, campfire */}
            <Ambience />
            {/* After midnight… */}
            <Challava />
            {/* Rain, storms and clear air that follow the song */}
            <Weather />
            {/* Firewood, stones, mushrooms, berries… to pick up */}
            <Gatherables />
            {/* The next page of Meera's diary */}
            <Clues />
            {/* The forest that never ends, and the places hidden in it */}
            <DeepForest />
            <DeepPlaces />
            {/* Boar, does, wolves, a moose, a bear… living out in the deep forest */}
            <Wildlife />
            {/* Wolves, the bear, boar and snakes: the forest's dangers */}
            <Predators />
            {/* Berry bushes, wildflowers, chimes, drums, buried things, honey, nests, signposts, old stones */}
            <ForestThings />
            {/* Baba's flute: V, then 1-8 */}
            <Instrument />
            {/* The fishing rod, in your hands at the pond */}
            <FishingRod />
            {/* Cooking at the campfire, and the garden by the cabin */}
            <Homestead />
            {/* Hunger, thirst, warmth, and the things to do around the forest */}
            <Survival />
            {/* The way out, on the sixth evening */}
            <Escape />
            {/* A shooting star now and then on clear nights */}
            <Meteors />
            {/* Bats at night */}
            <Fauna />
            {/* Squirrels and chipmunks on the trunks, turkeys, hedgehogs, badgers, frogs, turtles, dragonflies... */}
            <Suspense fallback={null}><Critters /></Suspense>
            {/* Real grass, bushes, moss, flowers, bark and roots on the forest floor */}
            <Suspense fallback={null}><Undergrowth /></Suspense>
            {/* Your diary on the cabin table */}
            <Suspense fallback={null}><DiaryBook /></Suspense>
            {/* Songbirds sitting in their nests in the trees */}
            <Suspense fallback={null}><NestBirds /></Suspense>
            {/* The wells (a bucket on a rope) and the bee hives (lid, honey, bees) */}
            <Suspense fallback={null}><Props /></Suspense>
            {/* Photo mode (U): saves a picture */}
            <PhotoShot />
          </ForestErrorBoundary>

          {/* DepthOfField removed — costs 40% GPU, visually imperceptible at this FOV.
              Everything else kept at full quality. */}
          {/* 4× edge smoothing: looks the same as 8× here, at much less cost */}
          <EffectComposer key={level} multisampling={q.msaa}>
            <Bloom
              ref={bloomRef}
              intensity={1.6}
              luminanceThreshold={0.18}
              luminanceSmoothing={0.9}
              mipmapBlur
              resolutionScale={q.bloomScale}
            />
            <Vignette eskil={false} offset={0.15} darkness={0.75} />
          </EffectComposer>
        </Suspense>
      </Canvas>

      <div className={styles.scanlines} />
      <div className={styles.bloomOverlay} />
    </div>
  )
}
