import { create } from 'zustand'
import type { SpotifyTrack } from '../services/spotify'
import type { SeatId } from '../world/layout'

export type Zone = 'deep_woods' | 'sunlit_clearing' | 'storm_ridge' | 'misty_river' | 'ancient_grove'
export type TimeOfDay = 'dawn' | 'day' | 'dusk' | 'night'
export type Weather   = 'clear' | 'misty' | 'stormy' | 'rain'

export type BirdPhase =
  | 'idle'           // bird sits on mystic tree
  | 'flying_to_hand' // bird swoops toward camera/player
  | 'on_hand'        // bird on hand, mic open, listening
  | 'listening'      // voice input active
  | 'flying_to_tree' // bird carries song back to tree
  | 'perched'        // bird lands on tree, music begins
  | 'song_descending'// golden notes fall from sky

interface ForestStore {
  // ── World state ─────────────────────────────────────────────────────────────
  currentZone:     Zone
  timeOfDay:       TimeOfDay
  weather:         Weather
  energy:          number
  mood:            string
  isEntering:      boolean
  lanternColor:    string
  firefliesActive: boolean

  // ── Music / player state ─────────────────────────────────────────────────────
  tracks:          SpotifyTrack[]
  currentTrack:    SpotifyTrack | null
  youtubeId:       string | null
  isLoadingTracks: boolean
  isPlaying:       boolean
  volume:          number
  playerReady:     boolean
  trackProgress:   number
  trackDuration:   number        // seconds, from the player (0 until known)
  trackError:      string | null

  // ── Bird / voice search state ─────────────────────────────────────────────
  birdPhase:       BirdPhase
  voiceQuery:      string        // what the user said / typed
  voiceListening:  boolean       // mic is open
  voiceSupported:  boolean       // browser supports speech recognition
  birdSongTitle:   string        // the song the bird carries

  // ── Campfire seat ──────────────────────────────────────────────────────────
  seated:          boolean       // player is sitting (log by the fire or the porch rocker)
  nearSeat:        boolean       // close enough to sit (shows the E prompt)
  seatId:          SeatId        // the seat that's near, or being sat in

  // ── Actions ──────────────────────────────────────────────────────────────────
  setZone:         (z: Zone) => void
  setTimeOfDay:    (t: TimeOfDay) => void
  setWeather:      (w: Weather) => void
  setEnergy:       (e: number) => void
  setMood:         (m: string) => void
  setEntering:     (v: boolean) => void
  setLanternColor: (c: string) => void
  setFireflies:    (v: boolean) => void

  setTracks:        (t: SpotifyTrack[]) => void
  setCurrentTrack:  (t: SpotifyTrack | null) => void
  setYoutubeId:     (id: string | null) => void
  setLoadingTracks: (v: boolean) => void
  setIsPlaying:     (v: boolean) => void
  setVolume:        (v: number) => void
  setPlayerReady:   (v: boolean) => void
  setTrackProgress: (v: number) => void
  setTrackDuration: (v: number) => void
  setTrackError:    (e: string | null) => void

  setBirdPhase:     (p: BirdPhase) => void
  setVoiceQuery:    (q: string) => void
  setVoiceListening:(v: boolean) => void
  setVoiceSupported:(v: boolean) => void
  setBirdSongTitle: (t: string) => void
  setSeated:        (v: boolean) => void
  setNearSeat:      (v: boolean) => void
  setSeatId:        (id: SeatId) => void
}

export const useForestStore = create<ForestStore>((set) => ({
  currentZone:     'deep_woods',
  timeOfDay:       'night',
  weather:         'misty',
  energy:          0.3,
  mood:            'calm',
  isEntering:      false,
  lanternColor:    '#4ade80',
  firefliesActive: true,

  tracks:          [],
  currentTrack:    null,
  youtubeId:       null,
  isLoadingTracks: false,
  isPlaying:       false,
  volume:          0.8,
  playerReady:     false,
  trackProgress:   0,
  trackDuration:   0,
  trackError:      null,

  birdPhase:       'idle',
  voiceQuery:      '',
  voiceListening:  false,
  voiceSupported:  false,
  birdSongTitle:   '',
  seated:          false,
  nearSeat:        false,
  seatId:          'log',

  setZone:         (currentZone)     => set({ currentZone, isEntering: true }),
  setTimeOfDay:    (timeOfDay)       => set({ timeOfDay }),
  setWeather:      (weather)         => set({ weather }),
  setEnergy:       (energy)          => set({ energy }),
  setMood:         (mood)            => set({ mood }),
  setEntering:     (isEntering)      => set({ isEntering }),
  setLanternColor: (lanternColor)    => set({ lanternColor }),
  setFireflies:    (firefliesActive) => set({ firefliesActive }),

  setTracks:        (tracks)          => set({ tracks }),
  setCurrentTrack:  (currentTrack)    => set({ currentTrack }),
  setYoutubeId:     (youtubeId)       => set({ youtubeId }),
  setLoadingTracks: (isLoadingTracks) => set({ isLoadingTracks }),
  setIsPlaying:     (isPlaying)       => set({ isPlaying }),
  setVolume:        (volume)          => set({ volume }),
  setPlayerReady:   (playerReady)     => set({ playerReady }),
  setTrackProgress: (trackProgress)   => set({ trackProgress }),
  setTrackDuration: (trackDuration)   => set({ trackDuration }),
  setTrackError:    (trackError)      => set({ trackError }),

  setBirdPhase:     (birdPhase)       => set({ birdPhase }),
  setVoiceQuery:    (voiceQuery)      => set({ voiceQuery }),
  setVoiceListening:(voiceListening)  => set({ voiceListening }),
  setVoiceSupported:(voiceSupported)  => set({ voiceSupported }),
  setBirdSongTitle: (birdSongTitle)   => set({ birdSongTitle }),
  setSeated:        (seated)          => set({ seated }),
  setNearSeat:      (nearSeat)        => set({ nearSeat }),
  setSeatId:        (seatId)          => set({ seatId }),
}))
