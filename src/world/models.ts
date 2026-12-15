/**
 * Models dropped into src/assets/player and src/assets/challava.
 * Missing files are fine: the app falls back (procedural hand / no event creature).
 */
const HANDS = import.meta.glob('../assets/player/*.{glb,gltf}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>
const CREATURE = import.meta.glob('../assets/challava/*.{glb,gltf}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>

export const HANDS_URL: string | null = Object.values(HANDS)[0] ?? null
export const CHALLAVA_URL: string | null = Object.values(CREATURE)[0] ?? null
