import { create } from 'zustand'

/**
 * Meera's diary. She was the woodcutter's daughter, and she hid the pages of
 * her diary around the forest for whoever came to live in the cabin after her.
 *
 * Only the next page is ever out there. Each ends with a hint to where the
 * next one is. The first three can be found straight away; after that, a new
 * page appears each time you survive a night with the Chalawa (it's left at
 * the door, or somewhere the night before pointed to). Page 15 is the ritual,
 * and with it the last night begins. Page 16 is left after the Binding.
 */

export interface Page {
  id: number
  title: string
  text: string[]
  /** Where it lies (a free spot near here is used). */
  at: { x: number; z: number }
  /** Nights you must have survived before it appears. */
  after: number
  /** Shown in the journal while you look for it. */
  hint: string
}

/**
 * THE STORY (extended). 16 pages over 10 nights, three places to visit deep
 * in the forest, two choices that matter, and three endings:
 *
 *   The Binding — you chant at the tree until it answers. The Chalawa is
 *                 bound; the phoenix stays with you. (the default)
 *   Release     — you found the phoenix's secret (page 12) and the flute (page
 *                 14), and on the last night you PLAY the flute at the roots
 *                 instead of chanting. The Chalawa was once the woodcutter;
 *                 the music frees him, and the phoenix flies home.
 *   Taken       — you ANSWER its call on the last night (open the door when
 *                 it speaks in Meera's voice). It takes your place; you
 *                 become the next thing that knocks.
 */
export type EndingId = 'binding' | 'release' | 'taken' | 'escape'

export const PAGES: Page[] = [
  {
    id: 1, title: 'If you found the cabin', at: { x: -6.55, z: 2.15 }, after: 0,
    hint: 'Something is lying on the cabin floor, by the bookshelf.',
    text: [
      'If you are reading this, you found Baba\'s cabin. Please listen to me, because nobody listened to us.',
      'Do not trust the knock. Baba always knocked three times. The thing that comes at night knocks four.',
      'I hid the rest of my pages where only someone who stays would find them. The next one is under the log where Baba sat by the fire.',
    ],
  },
  {
    id: 2, title: 'The flute', at: { x: 0.9, z: 3.35 }, after: 0,
    hint: 'Under the log seat by the campfire.',
    text: [
      'Every night Baba played his flute by the fire. The animals came to listen: the deer, the foxes, even the old elk who never comes near anyone.',
      'Dadi said that is why we were safe. When the forest sings, the Chalawa stays away.',
      'Then, the winter Amma died, the flute stopped. Baba didn\'t play again. He just sat by the cold fire every night, looking at the trees.',
      'That was when the knocking started.',
      'Dadi always said the tree knows why. Look at its roots.',
    ],
  },
  {
    id: 3, title: 'Dadi\'s tree', at: { x: -12.2, z: -13.9 }, after: 0,
    hint: 'Among the roots of the Mystic Tree.',
    text: [
      'Dadi planted that tree the year the Chalawa first came to this valley. She said it cannot cross living roots that have heard music. I laughed at her. I don\'t laugh any more.',
      'The Chalawa wears faces. It wears voices. It learns what you love, and it uses it.',
      'It will come for you too. When it does: stay inside, bolt the door, and don\'t answer. If you live until it leaves, look by the door. I will tell you what I learned that night.',
    ],
  },
  {
    id: 4, title: 'Amma\'s voice', at: { x: -2.05, z: 3.65 }, after: 1,
    hint: 'By the porch step, left there at dawn.',
    text: [
      'Last night it wore Amma\'s voice. It sang her lullaby through the door, every word right. Amma has been gone four years.',
      'Dadi poured salt and crushed herbs across the doorway, the old way. It would not touch the line. It stood there till morning, breathing.',
      'Salt and herbs. Make them by the fire. Lay them every night it comes.',
      'Tomorrow I\'ll tell you about the deer.',
    ],
  },
  {
    id: 5, title: 'Eyes that drink the light', at: { x: -4.2, z: 6.55 }, after: 1,
    hint: 'Behind the cabin, by the woodpile.',
    text: [
      'It came as our deer, Willow\'s mother. The same white mark on her nose. She stood by the fire and stared at the door until the sky went grey.',
      'But her eyes did not shine in the lantern light. An animal\'s eyes always shine. Its eyes drink the light.',
      'If an animal you love stands too still and will not look away, it is not your friend.',
      'Baba says iron frightens it. He has been in the shed all day, hammering.',
    ],
  },
  {
    id: 6, title: 'Iron over the door', at: { x: -2.1, z: 1.3 }, after: 2,
    hint: 'At the corner of the porch.',
    text: [
      'Baba nailed his old axe-head above the door. When it knocked last night, we heard it hiss like water thrown on coals.',
      'So it went up on the roof instead. It walked up there all night, slow, right over our heads. It wanted us to look up. It wanted us to come out and look up.',
      'Never go out when the roof creaks.',
      'Baba didn\'t sleep. He just sat with Dadi\'s old book open, reading the same page.',
    ],
  },
  {
    id: 7, title: 'The red moon', at: { x: 11.5, z: -5.5 }, after: 3,
    hint: 'East of the campfire, out where the trees thin.',
    text: [
      'Baba says he will end it. Dadi\'s book says that under a red moon, someone who chants at the roots of her tree until the tree answers can bind it for good.',
      'He made me promise: whatever I hear, I stay inside. Whatever voice it uses. Even his.',
      'I asked him why he said "even his". He wouldn\'t look at me.',
    ],
  },
  {
    id: 8, title: 'Only his boots', at: { x: -17.5, z: 4.5 }, after: 4,
    hint: 'West, past the cabin, near the edge of the clearing.',
    text: [
      'He went to the tree when the moon turned red. I heard him chanting. Then I heard him stop.',
      'All night, it called me. It called my name, outside, in Baba\'s voice. It begged. It cried. It said it was hurt.',
      'I did not open the door.',
      'In the morning his boots were on the porch. Only his boots.',
      'I was wrong about one thing, and I will write it down when I am brave enough.',
    ],
  },
  {
    id: 9, title: 'The phoenix', at: { x: 6.5, z: 13.5 }, after: 5,
    hint: 'South, past where you first woke up, out among the ferns.',
    text: [
      'The morning after, a phoenix came out of a ring of golden light and sat on our roof. It would not leave. It let me hold it. A phoenix never lets anyone hold it.',
      'It brings me things. His flute reed. His tobacco tin. It looks at me the way Baba did when he thought I wasn\'t looking.',
      'Dadi says I\'m a silly girl. But when I sing, the phoenix closes its eyes and listens. And when I ask it for a song, it flies to the tree and brings one back.',
      'Baba didn\'t fail. He just did it alone. You must not be alone, and you must not be afraid.',
      'I\'m going to Amma\'s pond tomorrow, deep in the forest. Baba once said the Chalawa never goes near it. I want to know why.',
    ],
  },
  {
    id: 10, title: 'Amma\'s pond', at: { x: -74.0, z: -102.5 }, after: 6,   // beside the bench (POND_PAGE)
    hint: 'Far to the south-west, past the old trees, follow the cairns to a pond.',
    text: [
      'Amma used to bring me here, to her pond, when the cabin was too loud with Baba\'s hammering. She said the fish remember every song you sing to them.',
      'I came here after Baba was gone. I sang to the fish until it was dark. When I walked home, the Chalawa followed me the whole way — and did nothing. It just walked behind me, slow, at the edge of the trees.',
      'It didn\'t want to hurt me. I think it wanted to hear the song.',
      'Baba kept his workshop out in the west woods. Go there. Find what he was making.',
    ],
  },
  {
    id: 11, title: 'The workshop', at: { x: -116, z: 33 }, after: 7,
    hint: 'Far to the west, follow the cairns to the ruins of Baba\'s workshop.',
    text: [
      'His workshop. His axe is still in the stump; I couldn\'t pull it out.',
      'He was carving a new flute here, the winter he stopped playing. It isn\'t finished. On the bench he wrote, over and over: "the music kept it out. Or did the music keep it CALM?"',
      'Dadi\'s book doesn\'t say what the Chalawa was before it was the Chalawa. Dadi\'s stones might. They\'re far to the south, a circle in a clearing. She went there to speak to it, once.',
    ],
  },
  {
    id: 12, title: 'Dadi\'s circle', at: { x: 38, z: -146 }, after: 8,
    hint: 'Far to the south, follow the cairns to the ring of standing stones.',
    text: [
      'The stones are carved. Dadi\'s marks, and older ones under them.',
      'The old marks tell it plainly: the Chalawa is not born. It is made. When someone lost in grief walks into this forest at night and doesn\'t come home, the forest keeps them. It wears their hunger. It forgets their name.',
      'Every Chalawa was someone once.',
      'I know whose boots were on our porch. I know whose voice it uses best.',
      'I am going to the foxes\' den, in the east. Something has been leaving me things there. Something that remembers him.',
    ],
  },
  {
    id: 13, title: 'The den', at: { x: 92, z: 62 }, after: 8,
    hint: 'Far to the east, follow the cairns to the foxes\' den under the roots.',
    text: [
      'There was a fox in the den, and the fox had Baba\'s flute in its mouth. The finished one. It dropped it at my feet and backed away, and the phoenix came down from the trees and sat on the roots, watching.',
      'Baba finished it. Before the red moon. Before he went to the tree.',
      'He wasn\'t going to chant. He was going to play.',
      'I have it now. I will leave it for you by the fire, with Dadi\'s last words.',
    ],
  },
  {
    id: 14, title: 'The flute', at: { x: 1.6, z: 3.05 }, after: 9,
    hint: 'By the campfire, beside the seat log, wrapped in cloth.',
    text: [
      'Baba\'s flute, wrapped in Amma\'s shawl. It still smells of wood smoke.',
      'Dadi\'s ritual binds the Chalawa to the tree forever. It works. It is safe. It is what the book says.',
      'But if what the stones say is true, there is someone inside it. And the only thing that ever made it gentle was music.',
      'On the last night, at the roots, you can chant, and bind it. Or you can play this (hold F at the roots instead of C), and give it back its song. I don\'t know what will happen. I only know what Baba believed.',
    ],
  },
  {
    id: 15, title: 'Dadi\'s words', at: { x: -11.6, z: -18.6 }, after: 9,
    hint: 'At the roots of the Mystic Tree again, on the far side.',
    text: [
      'This is the ritual. Dadi\'s words, from her book.',
      'When the moon turns red, go to the roots of the tree. Stand within its roots and chant, and do not stop until the tree answers.',
      'It will come for you. It will wear every face you love. It will call you by your name, and by mine. It cannot cross the roots while you are chanting. If you stop, it eats.',
      'And whatever it says: do not open the door to it. Not even if it speaks with my voice.',
      'Tonight I am going. If you are reading this page, I didn\'t come back. Now it is you.',
      'When it comes again, it will be the last night. Go to the tree.',
    ],
  },
  {
    id: 16, title: 'The tree answered', at: { x: 0.4, z: 1.9 }, after: 99,
    hint: 'By the campfire, after the last night.',
    text: [
      'If you can read this, the tree answered you, and the Chalawa is gone from this valley.',
      'I hid this last page inside the tree\'s roots. Only the tree could give it to you.',
      'Look after the animals. Play music by the fire every night, like Baba did. And tell the phoenix thank you, from me.',
      'He can rest now.',
      'Meera',
    ],
  },
]

/** The endings, told when you reach them. */
export const ENDINGS: Record<EndingId, { title: string; text: string[] }> = {
  binding: {
    title: 'The Binding',
    text: [
      'The tree answered. Gold light poured out of its roots and the Chalawa came apart like mist in the sun, shrieking, pulled down into the earth.',
      'It is bound now, forever, under Dadi\'s tree. The nights will be quiet.',
      'The phoenix stays near your roof. Sometimes, when you play music by the fire, it closes its eyes and listens, the way Meera said.',
      'You will never know who it was. Maybe that is a mercy.',
    ],
  },
  release: {
    title: 'Release',
    text: [
      'You put Baba\'s flute to your lips at the roots, and you played. Not well. It didn\'t matter.',
      'The Chalawa stopped. It stood at the edge of the roots and listened, and its long hands came down, and slowly it was not so tall. Not so thin. A man stood in the mist, barefoot, with his head bowed.',
      'He looked at the cabin, and at the phoenix on its roof, and he smiled. Then he walked into the trees, and the mist went with him, and the red went out of the moon.',
      'In the morning the phoenix was back on your roof, glowing in the sun, quiet and calm. On the porch there was a feather, and Meera\'s shawl, folded. Somewhere deep in the forest, someone is playing a flute.',
    ],
  },
  taken: {
    title: 'Taken',
    text: [
      'It spoke in Meera\'s voice. It said it was cold, it said it was sorry, it said please. And you opened the door.',
      'It wasn\'t cold. It wasn\'t sorry.',
      'Now you walk at the edge of the trees, very slowly, and you watch the cabin. Someone new lives there. They play music by the fire.',
      'When the moon is red, you knock. Four times.',
    ],
  },
  escape: {
    title: 'The Road',
    text: [
      'The lights stopped where the moss gave way to gravel. One of them came close, close enough to see: a woman\'s face, smiling, and then only light.',
      'A truck went by with its headlights on, and the wind of it smelled of diesel and rain and the whole wide world.',
      'Pinned to the road sign was a page torn from a diary. "If you got here, you lasted six nights, like me. The lights were them: Amma, Baba and Dadi. They walked me out too. I\'m sorry I couldn\'t wait for you. Meera"',
      'Behind you, the forest was quiet. Somewhere deep in it a phoenix sang once, and the lights went back into the trees, to wait for the next one who lasts.',
      'You survived six days.',
    ],
  },
}

// ── State ────────────────────────────────────────────────────────────────────
const KEY = 'rf.story.v1'
/** Endings you've ever reached (kept across new games). */
const ENDINGS_KEY = 'rf.endings.v1'
/** The last page (read after the Binding). */
export const LAST_PAGE = 16
/** The ritual page: once found, the next night is the last. */
export const RITUAL_PAGE = 15
const isEnding = (e: unknown): e is EndingId => e === 'binding' || e === 'release' || e === 'taken' || e === 'escape'

interface Saved { found: number[]; survived: number; ended: boolean; ending: EndingId | null }

function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null') as Saved | null
    if (s && Array.isArray(s.found)) {
      return { found: s.found, survived: s.survived ?? 0, ended: !!s.ended, ending: isEnding(s.ending) ? s.ending : s.ended ? 'binding' : null }
    }
  } catch { /* fresh */ }
  return { found: [], survived: 0, ended: false, ending: null }
}
function loadEndings(): EndingId[] {
  try {
    const e = JSON.parse(localStorage.getItem(ENDINGS_KEY) || '[]') as unknown
    if (Array.isArray(e)) return [...new Set(e.filter(isEnding))]
  } catch { /* fresh */ }
  return []
}

interface StoryStore extends Saved {
  /** The page being read right now (big overlay). */
  reading: number | null
  /** The ending being told right now (big overlay; shown after its page, if any). */
  telling: EndingId | null
  /** Every ending you've ever reached. */
  endings: EndingId[]
  collect: (id: number) => void
  read: (id: number | null) => void
  tell: (e: EndingId | null) => void
  surviveNight: () => void
  finish: (e: EndingId) => void
  restart: () => void
}

export const useStory = create<StoryStore>((set, get) => {
  const persist = () => {
    const { found, survived, ended, ending, endings } = get()
    try {
      localStorage.setItem(KEY, JSON.stringify({ found, survived, ended, ending }))
      localStorage.setItem(ENDINGS_KEY, JSON.stringify(endings))
    } catch { /* full */ }
  }
  return {
    ...load(),
    endings: loadEndings(),
    reading: null,
    telling: null,
    collect: (id) => {
      if (get().found.includes(id)) return
      set({ found: [...get().found, id].sort((a, b) => a - b), reading: id })
      persist()
    },
    read: (reading) => set({ reading }),
    tell: (telling) => set({ telling }),
    surviveNight: () => { set({ survived: get().survived + 1 }); persist() },
    finish: (e) => {
      const s = get()
      if (s.ended) return
      const endings = s.endings.includes(e) ? s.endings : [...s.endings, e]
      // The Binding leaves Meera's last page; the other endings are told straight away
      if (e === 'binding') {
        const found = s.found.includes(LAST_PAGE) ? s.found : [...s.found, LAST_PAGE]
        set({ ended: true, ending: e, endings, found, reading: LAST_PAGE, telling: null })
      } else {
        set({ ended: true, ending: e, endings, reading: null, telling: e })
      }
      persist()
    },
    restart: () => {
      set({ found: [], survived: 0, ended: false, ending: null, reading: null, telling: null })
      persist()
      try { localStorage.removeItem('rf.challava.mind.v1') } catch { /* fine */ }
    },
  }
})

/** The page waiting to be found in the forest right now (or null). */
export function nextPage(s = useStory.getState()): Page | null {
  if (s.ended) return null
  for (const p of PAGES) {
    if (p.id === LAST_PAGE) return null
    if (s.found.includes(p.id)) continue
    return s.survived >= p.after ? p : null
  }
  return null
}

/** The last night: you've read the ritual, and the story isn't over yet. */
export function isFinalNight(s = useStory.getState()) {
  return !s.ended && s.found.includes(RITUAL_PAGE)
}

/** You can choose Release: you know the stones' secret and have Baba's flute. */
export function canRelease(s = useStory.getState()) {
  return s.found.includes(12) && s.found.includes(14)
}

/** What the Chalawa can do on the n-th night (it learns a new trick each night). */
export function tricksForNight(n: number) {
  const t = ['knock', 'call', 'scratch', 'quiet']
  if (n >= 2) t.push('disguise')
  if (n >= 3) t.push('roof')
  if (n >= 4) t.push('owl')
  if (n >= 5) t.push('fakeLeave')
  return t
}
