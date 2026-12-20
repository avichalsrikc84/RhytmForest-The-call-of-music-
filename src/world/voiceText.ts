/**
 * How a line of game text is cut into sentences and named for its voice clip.
 * Shared by the game (src/world/voice.ts) and the clip generator
 * (rf-tests/voicegen.mjs), so both always agree on a sentence's key.
 * Plain TypeScript only (no enums or other non-erasable syntax): Node runs it directly.
 */

/** The two speakers: Meera reads her diary; the narrator says everything else. */
export type Speaker = 'narrator' | 'meera'

/** Text as it should be read aloud: plain quotes and dots, no symbols or emoji. */
export function speakable(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/[\u2013\u2014]/g, ', ')
    .replace(/\s*\u00B7\s*/g, ', ')
    .replace(/\s+\/\s+/g, ' or ')
    .replace(/\p{Extended_Pictographic}|\uFE0F|[\u2190-\u21FF\u2713\u2715\u00D7]/gu, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,]+|[\s,]+$/g, '')
}

/** Cuts text into sentences (each gets its own clip). */
export function sentences(text: string): string[] {
  const t = speakable(text)
  if (!t) return []
  return t
    .split(/(?<=[.!?]|\.\.\.)\s+(?=["'(]?[A-Z0-9])/)
    .map((s) => s.trim())
    .filter((s) => /[a-z]/i.test(s))
}

/** FNV-1a hash of a sentence: the clip's file name (without the speaker prefix). */
export function keyOf(sentence: string): string {
  const s = sentence.toLowerCase().replace(/\s+/g, ' ').trim().replace(/[\s.!?,:;]+$/, '')
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(36)
}

/** The clip file for a sentence by a speaker: public/voice/<speaker letter><key>.ogg */
export const clipName = (who: Speaker, sentence: string) => (who === 'meera' ? 'm' : 'n') + keyOf(sentence)
