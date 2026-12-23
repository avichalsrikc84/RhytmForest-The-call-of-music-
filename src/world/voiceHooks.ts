import { speak, stopVoice, soundCaption, voiceState } from './voice'
import { useSongTrees } from './songTrees'
import { useNight } from './night'
import { useNarration } from './narration'
import { useStory, PAGES, ENDINGS } from './story'
import { useThreat } from './threats'
/**
 * The narrator reads the story, not everything: Meera's diary pages (in her
 * own voice), the day intros and the stories told on screen, the endings, the
 * Challava's night, danger warnings, and a few moments that matter (a new
 * place found, a day's work done, a new friend). Everyday messages (picking
 * things up, hints) stay silent.
 */
let started = false
export function startVoice() {
  if (started) return
  started = true

  // Only the messages marked to be read aloud
  useSongTrees.subscribe((s, p) => {
    const t = s.toast
    if (t && t !== p.toast && t.spoken) speak(t.spoken === true ? t.text : t.spoken, { prio: 1 })
  })

  // The Challava's night: what's happening, what to do
  useNight.subscribe((s, p) => {
    if (s.status && s.status !== p.status) speak(s.status, { prio: 2, tag: 'night' })
  })

  // Danger: said once when it starts, and again if it gets worse
  let threatKey = ''
  useThreat.subscribe((s) => {
    const w = s.warning
    const key = w ? `${w.kind}:${w.level}` : ''
    if (key === threatKey) return
    const worse = !!w && (!threatKey || threatKey.split(':')[0] !== w.kind || Number(threatKey.split(':')[1]) < w.level)
    threatKey = key
    if (w && worse) speak(w.title, { prio: 2, tag: 'threat' })
  })

  // A story told a line at a time: each line read as it appears (the title with the first)
  useNarration.subscribe((s, p) => {
    if (!s.now) { if (p.now) stopVoice('story'); return }
    if (s.now === p.now && s.line === p.line) return
    const line = s.now.lines[s.line] ?? ''
    const withTitle = s.line === 0 && s.now.tone !== 'day'
    speak(withTitle ? [s.now.title, line] : line, { prio: 3, caption: false, tag: 'story' })
  })

  // Meera's pages, in her voice; the endings, by the narrator
  useStory.subscribe((s, p) => {
    if (s.telling && s.telling !== p.telling) {
      const e = ENDINGS[s.telling]
      speak([e.title, ...e.text], { prio: 3, caption: false, tag: 'story' })
    } else if (s.reading != null && s.reading !== p.reading) {
      const page = PAGES.find((x) => x.id === s.reading)
      if (page) speak([page.title, ...page.text], { who: 'meera', prio: 3, caption: false, tag: 'story' })
    } else if (s.reading == null && s.telling == null && (p.reading != null || p.telling != null)) {
      stopVoice('story')
    }
  })

  // Dev only: lets tests drive the voice-over
  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__rfVoice = {
      toast: (t: string) => useSongTrees.getState().showToast(t, true),
      sound: (t: string) => soundCaption(t),
      page: (id: number) => useStory.getState().read(id),
      state: () => voiceState(),
    }
  }
}
