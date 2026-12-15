import * as THREE from 'three'

/**
 * World-space values shared between scene components every frame.
 * Plain mutable vectors — no React state, so updating them never re-renders.
 */

/** Where the bird's feet go on the player's raised palm. Written by PlayerHand. */
export const handAnchor = new THREE.Vector3(0, 1.4, 8)

/** Current bird position. Written by Bird, read by the camera auto-look. */
export const birdWorldPos = new THREE.Vector3(-14, 8.5, -16)

/** Player feet position. Written by PlayerController. */
export const playerPos = new THREE.Vector3(0, 0, 8.5)
/** Which way the player faces (camera yaw; forward is -sin, -cos). Written by PlayerController, read by the map. */
export const playerLook = { yaw: 0 }

/**
 * Cabin door.
 *  open   — 0 shut … 1 wide open (animated by Cabin, read by the player's collisions)
 *  want   — you opened it with E (it stays open until you press E again)
 *  locked — bolted from the inside with L
 *  ajar   — pushed slightly open from outside (the Challava trying the handle)
 */
export const cabinDoor = { open: 0, want: false, locked: false, ajar: 0 }

/** Rocking chair tilt in radians (forward positive). Written by PlayerController while seated in it. */
export const rocker = { angle: 0 }

/**
 * Animal bodies as capsules along their spine (centre x/z, facing fx/fz,
 * half length and half width). Written by Animals, read by the player's
 * collisions so you can't walk into an animal.
 */
export interface AnimalBody { x: number; z: number; fx: number; fz: number; halfLen: number; halfW: number }
export const animalBodies = new Map<string, AnimalBody>()
