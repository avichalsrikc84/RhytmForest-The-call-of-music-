import { useSurvival, hasKit } from './survival'
import { usePlaces, type PlaceId } from './places'
import { useStory } from './story'
import { useCraft, type Material } from './crafting'
import { gameClock } from './timeOfDay'

/**
 * Survive six days and escape the forest.
 *
 * Each day has its own tasks, and each one teaches you something new about
 * the forest and the Chalawa, and brings you closer to the way out. Tasks are
 * checked against what you've really done (wood gathered, places found,
 * things searched) and, once done, stay done. Anything you didn't finish
 * carries over to the next day.
 */
export interface Task {
  id: string
  text: string
  /** How many are needed (1 for a single thing). */
  goal: number
  /** How many done so far. */
  progress: () => number
  /** Where to go, for the map (optional). */
  at?: PlaceId | 'cabin' | 'tree'
  /** Shown under the task while it isn't done yet. */
  hint?: string
}
export interface DayPlan { day: number; title: string; intro: string[]; done: string; tasks: Task[] }

const S = () => useSurvival.getState()
const got = (...m: Material[]) => () => m.reduce((n, k) => n + (S().counts[`got:${k}`] ?? 0), 0)
const flag = (f: string) => () => (S().flags[f] ? 1 : 0)
const count = (c: string) => () => S().counts[c] ?? 0
const place = (p: PlaceId) => () => (usePlaces.getState().found.includes(p) ? 1 : 0)
const clue = (c: Parameters<ReturnType<typeof S>['addClue']>[0]) => () => (S().clues.includes(c) ? 1 : 0)
const kit = (...k: ReturnType<typeof S>['kit']) => () => k.filter((x) => S().kit.includes(x)).length

export const DAYS: DayPlan[] = [
  {
    day: 1, title: 'The cabin in the woods',
    intro: [
      'You woke on a stranger\'s day bed, in a cabin deep in a forest with no road.',
      'There is a diary on the floor, and the fire is cold. Something knocks here at night.',
      'Survive six days. Find the way out.',
    ],
    done: 'The cabin is ready for the night. Bolt the door, and whatever knocks, don\'t answer.',
    tasks: [
      { id: 'd1-page', text: 'Find the first page of Meera\'s diary', goal: 1, progress: () => (useStory.getState().found.length ? 1 : 0), at: 'cabin', hint: 'Look on the cabin floor, by the bookshelf.' },
      { id: 'd1-wood', text: 'Gather firewood', goal: 5, progress: got('wood'), hint: 'Take firewood from the woodpiles stacked out in the forest.' },
      { id: 'd1-food', text: 'Gather berries or mushrooms to eat', goal: 3, progress: got('berries', 'mushroom'), hint: 'Mushrooms grow at the foot of trees, in the shade.' },
      { id: 'd1-fire', text: 'Stock the cabin fireplace (3 wood)', goal: 1, progress: flag('fireStocked'), at: 'cabin', hint: 'Stand at the fireplace inside the cabin and press E.' },
      { id: 'd1-door', text: 'Before midnight, bolt the door from inside', goal: 1, progress: flag('bolted'), at: 'cabin', hint: 'Press L by the door, from the inside.' },
    ],
  },
  {
    day: 2, title: 'Amma\'s pond',
    intro: [
      'You lived through the night.',
      'Meera wrote that Amma had a pond deep in the forest, and that the Chalawa never went near it.',
      'You will need water. Follow the cairns south-west.',
    ],
    done: 'The pond gave you water, and a dead woman\'s secret: six nights. Someone counted.',
    tasks: [
      { id: 'd2-pond', text: 'Follow the cairns south-west to Amma\'s pond', goal: 1, progress: place('pond'), at: 'pond' },
      { id: 'd2-water', text: 'Fill your flask with pond water', goal: 1, progress: count('water:filled'), at: 'pond', hint: 'Walk down to the water\'s edge and press E.' },
      { id: 'd2-watch', text: 'Sit on the bench and watch the pond\'s wildlife', goal: 20, progress: count('pond:watch'), at: 'pond', hint: 'Sit quietly (E at the bench) for a little while.' },
      { id: 'd2-locket', text: 'Something glints in the shallows. Find out what', goal: 1, progress: clue('locket'), at: 'pond', hint: 'Look for a sparkle at the water\'s edge, across from the bench.' },
      { id: 'd2-herbs', text: 'Gather herbs (for wards against the Chalawa)', goal: 2, progress: got('herbs') },
    ],
  },
  {
    day: 3, title: 'Baba\'s workshop',
    intro: [
      'Amma\'s locket is heavy in your pocket. "It lets go of those who last six nights."',
      'Baba kept a workshop out in the west woods. Meera wrote that he was making something there.',
      'And the cabin\'s shutters are hanging off their hinges. Tonight it will try the windows.',
    ],
    done: 'The shutters are mended, and Baba\'s compass points at something that isn\'t north.',
    tasks: [
      { id: 'd3-shed', text: 'Find Baba\'s workshop in the west woods', goal: 1, progress: place('shed'), at: 'shed' },
      { id: 'd3-trunk', text: 'Search Baba\'s old trunk', goal: 1, progress: kit('compass'), at: 'shed', hint: 'It stands against the workshop\'s back wall.' },
      { id: 'd3-stone', text: 'Gather stones', goal: 3, progress: got('stone') },
      { id: 'd3-shutters', text: 'Mend the cabin\'s shutters (4 wood, 3 stones)', goal: 1, progress: flag('shutters'), at: 'cabin', hint: 'At the window on the back wall of the cabin, outside.' },
    ],
  },
  {
    day: 4, title: 'Dadi\'s circle',
    intro: [
      'The wolves were howling closer last night.',
      'Dadi\'s stones stand far to the south. She went there to listen to the forest, and the forest answered her.',
      'Bring something to leave on the altar: herbs, and a mushroom.',
    ],
    done: 'You know what the Chalawa is now, and what the forest asks of you. Two more nights.',
    tasks: [
      { id: 'd4-stones', text: 'Find Dadi\'s circle, far to the south', goal: 1, progress: place('stones'), at: 'stones' },
      { id: 'd4-offer', text: 'Leave an offering on the altar (1 herbs, 1 mushroom)', goal: 1, progress: flag('offered'), at: 'stones' },
      { id: 'd4-story', text: 'Listen to Dadi\'s story at the altar', goal: 1, progress: clue('dadi'), at: 'stones' },
      { id: 'd4-map', text: 'Take Dadi\'s map from the altar', goal: 1, progress: kit('map'), at: 'stones' },
    ],
  },
  {
    day: 5, title: 'The deep forest',
    intro: [
      'Dadi\'s map shows a path nobody walks, and a camp far to the north where a ranger once came looking for this family.',
      'He never came home either. Or did he?',
      'The deep forest belongs to the wolves and the bear. Go quickly, and be back before dark.',
    ],
    done: 'You have the ranger\'s rope and lantern, and his last words. Tomorrow is the sixth day.',
    tasks: [
      { id: 'd5-camp', text: 'Find the abandoned ranger camp, far to the north', goal: 1, progress: place('camp'), at: 'camp' },
      { id: 'd5-kit', text: 'Salvage the ranger\'s rope and storm lantern', goal: 2, progress: kit('rope', 'lantern'), at: 'camp' },
      { id: 'd5-log', text: 'Read the ranger\'s logbook', goal: 1, progress: clue('logbook'), at: 'camp' },
      { id: 'd5-hollow', text: 'Find the Hollow in the east, and read what\'s carved there', goal: 1, progress: clue('carvings'), at: 'hollow', hint: 'A bear lives near the Hollow. Keep your distance.' },
    ],
  },
  {
    day: 6, title: 'The way out',
    intro: [
      'The sixth day.',
      'Everything you have found says the same thing: if you have lasted this long, tonight the forest will let you go.',
      'Be ready by sunset. Then go to Dadi\'s tree, and watch the trees.',
    ],
    done: 'The lights are waiting.',
    tasks: [
      { id: 'd6-kit', text: 'Have everything for the journey: compass, map, rope, lantern', goal: 4, progress: () => S().kit.length },
      { id: 'd6-ready', text: 'Eat and drink before you go (food and water above 60%)', goal: 1, progress: flag('ready') },
      { id: 'd6-spirits', text: 'At sunset, go to the Mystic Tree and follow the lights', goal: 1, progress: flag('escaped'), at: 'tree', hint: 'The lights only come once you have everything, after 6 PM.' },
    ],
  },
]

/** Which day of the six it is (day 7 and on: still the sixth day's plan). */
export const planDay = () => Math.min(6, Math.max(1, gameClock.day))
/** How hard the forest is today: 0 on day 1, 1 on day 6. */
export const difficulty = () => Math.min(1, (planDay() - 1) / 5)

/** Done? (Pure: safe to call while drawing the screen.) */
export function isDone(t: Task) {
  return !!S().flags[`task:${t.id}`] || t.progress() >= t.goal
}
/** Done, and remembered as done from now on (so spending the wood later doesn't undo it). */
export function taskDone(t: Task) {
  const s = S()
  if (s.flags[`task:${t.id}`]) return true
  if (t.progress() >= t.goal) { s.flag(`task:${t.id}`); return true }
  return false
}

/** Today's tasks, and anything left over from earlier days. `latch`: remember what's done (the game loop does this). */
export function todaysPlan(latch = false) {
  const d = planDay()
  const today = DAYS[d - 1]
  const check = latch ? taskDone : isDone
  const leftover = DAYS.slice(0, d - 1).flatMap((p) => p.tasks.filter((t) => !check(t)).map((t) => ({ t, from: p.day })))
  return { today, leftover }
}

/** The escape can begin: you have everything, it's the sixth day (or later), and the sun is going down. */
export function escapeReady() {
  return gameClock.day >= 6 && hasKit() && gameClock.hour >= 18 && gameClock.hour < 21.5
}

// ── Counting what you gather (for "gather 5 firewood" and the like) ─────────
let watching = false
export function startObjectives() {
  if (watching) return
  watching = true
  useCraft.subscribe((s, prev) => {
    for (const k of Object.keys(s.bag) as Material[]) {
      const gain = (s.bag[k] ?? 0) - (prev.bag[k] ?? 0)
      if (gain > 0) useSurvival.getState().count(`got:${k}`, gain)
    }
  })
}
