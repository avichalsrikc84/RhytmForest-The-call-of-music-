/**
 * A scripted camera (the escape at the end): while `active`, the player
 * controller hands the camera over and only copies where it is.
 * `flinch` (0–1) jolts your head when something startles you (the music
 * dying when the Challava comes); it fades by itself.
 */
export const cinematic = {
  active: false,
  x: 0, y: 1.7, z: 0,
  yaw: 0, pitch: 0, roll: 0,
  /** Height of the ground under the camera (for the player's position). */
  ground: 0,
  flinch: 0,
  /** A story cutscene (world/cutscene.ts): the camera is taken, but you stay where you are. */
  hold: false,
}
