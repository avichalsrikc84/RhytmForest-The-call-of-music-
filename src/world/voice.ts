import { create } from 'zustand'
import { sentences, clipName, type Speaker } from './voiceText'
import { useSettings } from './settings'
/**
 * The voice-over. Every sentence of the game's text was recorded ahead of time
 * (Kokoro, a natural voice, by rf-tests/voicegen.mjs) into public/voice/.
 * A line is played a sentence at a time; a sentence with no recording (names,
 * numbers made up on the fly) is read by the computer's own voice instead.
 *
 * Priorities: 3 the story (pages, narration, endings), 2 warnings and the
 * Challava's night, 1 everyday messages. Something more important cuts in;
 * everyday messages wait their turn (only the newest two are kept).
 */
export type VoicePrio = 1 | 2 | 3
interface Line { parts: string[]; who: Speaker; prio: VoicePrio; caption: boolean; tag?: string }

/** What's on screen as captions: the sentence being spoken, and the last sound heard. */
interface CaptionStore {
  speech: { text: string; id: number } | null
  sound: { text: string; id: number } | null
  /** Someone is speaking: music and forest sounds dip under the voice, like in a film. */
  talking: boolean
}
export const useCaptions = create<CaptionStore>(() => ({ speech: null, sound: null, talking: false }))
/** How far music and forest sounds drop while the voice-over speaks. */
export const VOICE_DUCK = { music: 0.55, forest: 0.6 }

let clips: Set<string> | null = null
const clipsReady = fetch('/voice/index.json').then((r) => (r.ok ? r.json() : [])).then((l: string[]) => { clips = new Set(l) }).catch(() => { clips = new Set() })

let current: Line | null = null
let part = 0
const queue: Line[] = []
let audio: HTMLAudioElement | null = null
let utter: SpeechSynthesisUtterance | null = null
let seq = 0
let nextId = 1

const volume = () => useSettings.getState().voiceVolume
const captionsOn = () => useSettings.getState().captions

function stopSound() {
  seq++
  if (audio) { audio.onended = audio.onerror = null; audio.pause(); audio = null }
  if (utter) { utter.onend = utter.onerror = null; utter = null; try { speechSynthesis.cancel() } catch { /* none */ } }
}

/** The computer's own voice, for a sentence nobody recorded: an English one, if it has one. */
let sysVoice: SpeechSynthesisVoice | null | undefined
function systemVoice() {
  if (sysVoice !== undefined && sysVoice) return sysVoice
  try {
    const vs = speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en'))
    sysVoice = vs.find((v) => /aria|jenny|zira|natural/i.test(v.name)) ?? vs[0] ?? null
  } catch { sysVoice = null }
  return sysVoice
}

function playPart() {
  stopSound()
  const line = current
  if (!line) return
  if (part >= line.parts.length) { finish(); return }
  const text = line.parts[part]
  const id = nextId++
  if (line.caption && captionsOn()) useCaptions.setState({ speech: { text, id } })
  const my = seq
  const next = () => { if (my !== seq) return; part++; playPart() }
  const name = clips?.has(clipName(line.who, text)) ? clipName(line.who, text)
    : clips?.has(clipName(line.who === 'meera' ? 'narrator' : 'meera', text)) ? clipName(line.who === 'meera' ? 'narrator' : 'meera', text) : null
  if (name) {
    const a = new Audio(`/voice/${name}.ogg`)
    a.volume = Math.min(1, Math.max(0, volume()))
    a.onended = () => window.setTimeout(next, 180)
    a.onerror = next
    audio = a
    a.play().catch(next)
    return
  }
  // No recording: the system voice (or, without one, just the caption for a moment)
  try {
    const u = new SpeechSynthesisUtterance(text)
    const v = systemVoice()
    if (v) u.voice = v
    u.volume = Math.min(1, volume()); u.rate = 1.02
    u.onend = () => window.setTimeout(next, 150)
    u.onerror = next
    utter = u
    speechSynthesis.speak(u)
  } catch {
    window.setTimeout(next, 900 + text.length * 55)
  }
}

function finish() {
  current = null
  part = 0
  const id = useCaptions.getState().speech?.id
  window.setTimeout(() => { if (!current && useCaptions.getState().speech?.id === id) useCaptions.setState({ speech: null }) }, 900)
  const n = queue.shift()
  if (n) start(n)
  else useCaptions.setState({ talking: false })
}

function start(l: Line) {
  current = l
  part = 0
  if (!useCaptions.getState().talking) useCaptions.setState({ talking: true })
  if (clips) playPart()
  else void clipsReady.then(() => { if (current === l) playPart() })
}

/**
 * Says a line. `who`: Meera reads her diary, the narrator everything else.
 * `tag`: a name for this kind of line (stopVoice(tag) stops it, e.g. when its page closes).
 */
export function speak(text: string | string[], opt: { who?: Speaker; prio?: VoicePrio; caption?: boolean; tag?: string } = {}) {
  if (volume() < 0.02) return
  const parts = (Array.isArray(text) ? text : [text]).flatMap(sentences)
  if (!parts.length) return
  const l: Line = { parts, who: opt.who ?? 'narrator', prio: opt.prio ?? 1, caption: opt.caption ?? true, tag: opt.tag }
  if (!current) { start(l); return }
  if (l.prio > current.prio || l.prio === 3) {
    // Cuts in: what was playing is dropped (a story line is never worth repeating half-way)
    stopSound()
    for (let i = queue.length - 1; i >= 0; i--) if (queue[i].prio < l.prio) queue.splice(i, 1)
    start(l)
    return
  }
  if (current.prio === 3 && l.prio === 1) return // no chatter over the story
  queue.push(l)
  while (queue.filter((q) => q.prio === l.prio).length > 2) queue.splice(queue.findIndex((q) => q.prio === l.prio), 1)
}

/** Stops the voice: everything, or only lines with this tag. */
export function stopVoice(tag?: string) {
  if (tag) for (let i = queue.length - 1; i >= 0; i--) if (queue[i].tag === tag) queue.splice(i, 1)
  if (!current || (tag && current.tag !== tag)) return
  stopSound()
  current = null
  useCaptions.setState({ speech: null })
  const n = queue.shift()
  if (n) start(n)
  else useCaptions.setState({ talking: false })
}

/** For tests: what's playing now. */
export const voiceState = () => ({
  clips: clips?.size ?? -1, playing: current ? current.parts[part] ?? null : null, who: current?.who ?? null,
  recorded: !!audio, system: !!utter, queued: queue.length,
})

// ── Captions for sounds ─────────────────────────────────────────────────────
const lastSound = new Map<string, number>()
/** A caption for something you hear, e.g. "[Knocking at the door]". Same sound: at most every 5 s. */
export function soundCaption(text: string) {
  if (!text || !captionsOn()) return
  const now = performance.now()
  if (now - (lastSound.get(text) ?? -1e9) < 5000) return
  lastSound.set(text, now)
  const id = nextId++
  useCaptions.setState({ sound: { text, id } })
  window.setTimeout(() => { if (useCaptions.getState().sound?.id === id) useCaptions.setState({ sound: null }) }, 3200)
}

// Volume changes apply to the line being spoken
useSettings.subscribe((s, p) => {
  if (s.voiceVolume !== p.voiceVolume && audio) audio.volume = Math.min(1, Math.max(0, s.voiceVolume))
  if (s.voiceVolume < 0.02 && p.voiceVolume >= 0.02) { queue.length = 0; stopVoice() }
  if (!s.captions && p.captions) useCaptions.setState({ speech: null, sound: null })
})
