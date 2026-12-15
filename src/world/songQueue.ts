/**
 * Backup plan when a YouTube video won't play: other uploads of the same song
 * (from the search), tried in order before showing any error.
 */
export const songQueue = {
  /** Other uploads of the song you asked for, best first. */
  fallbacks: [] as string[],
  /** Songs that failed in a row (stops endless skipping when offline). */
  failStreak: 0,
  /** Jump to this point once this song starts (picking up where you left off). */
  seekTo: null as { id: string; at: number } | null,
}

export function setFallbacks(ids: string[]) {
  songQueue.fallbacks = ids.slice(0, 5)
}
