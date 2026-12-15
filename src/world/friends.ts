import { create } from 'zustand'
import { useCraft, GIFT_MATERIAL } from './crafting'

/**
 * Animal friendships. Every animal has a name and a story told in chapters:
 * one chapter opens at each trust level, read in the journal. Close friends
 * bring you gifts, and the closest ones warn you when the Challava is coming.
 */

export type Gift = 'feather' | 'pinecone' | 'river stone' | 'wild berries' | 'acorn' | 'shed antler' | 'glowing mushroom'

export interface Friend {
  id: string                  // `${file}-${index}`, the same as animal trust
  name: string
  species: string
  story: string[]             // chapter for trust 1, 2, 3, 4, 5
}

/** Names and stories, per species (index = which of that species it is). */
const BOOK: Record<string, { name: string; story: string[] }[]> = {
  deer: [
    { name: 'Willow', story: [
      'Willow came to the clearing alone. Her ears never stop moving.',
      'She waits at the edge of the trees until the first song starts, then steps out.',
      'Her mother was taken in a hard winter. She has been looking for somewhere safe ever since.',
      'She sleeps closer to the cabin now. When the music plays, she closes her eyes.',
      'Willow has chosen you. If anything walks in the forest at night, she will know first.',
    ] },
    { name: 'Fern', story: [
      'Fern is young and careless. He trips over his own legs when he runs.',
      'He loves songs with a fast beat, and he prances in circles around the fire.',
      'He followed his older sister here. She went back into the forest. He stayed.',
      'He brings you things he finds. Most of them are sticks.',
      'Fern thinks you are part of his herd now.',
    ] },
  ],
  elk: [
    { name: 'Old Thorn', story: [
      'Old Thorn is the oldest animal in the forest. Nobody has seen him run.',
      'He watches the cabin from the hill most nights. He was here before it was built.',
      'He knew the woodcutter who lived here. He still waits by the door some mornings.',
      'He lies down by your fire now, the way he once lay by his.',
      'Old Thorn remembers the Challava. He will stand between it and you.',
    ] },
  ],
  fox: [
    { name: 'Ember', story: [
      'Ember is clever and she knows it. She will steal food if you look away.',
      'She likes quiet songs best. She curls up and pretends to sleep, but she is listening.',
      'Her den is under the roots of the Mystic Tree. She is not afraid of the dark.',
      'She has started leaving you presents on the porch.',
      'Ember trusts almost no one. She trusts you.',
    ] },
    { name: 'Rusk', story: [
      'Rusk is shy. He sits just outside the firelight.',
      'He comes closer every time you play music, one step at a time.',
      'He lost part of his tail to something in the forest. He does not talk about it.',
      'He naps on the porch on warm afternoons.',
      'Rusk will warn you. He has seen it before.',
    ] },
  ],
  rabbit: [
    { name: 'Clover', story: [
      'Clover is always eating. Always.',
      'She drums her feet when a song she likes comes on.',
      'She has seventeen brothers and sisters. She is the bravest.',
      'She sits by your feet now, and lets you scratch her ears.',
      'Clover has decided you are safe. Rabbits do not decide that lightly.',
    ] },
  ],
  squirrel: [
    { name: 'Pip', story: [
      'Pip has hidden over four hundred acorns. He remembers maybe forty.',
      'He chatters along with songs, just slightly off the beat.',
      'He lives in the big tree behind the cabin.',
      'He brings you acorns. They are your acorns now.',
      'Pip would fight a bear for you. He would lose, but he would try.',
    ] },
  ],
}

Object.assign(BOOK, {
  doe: [
    { name: 'Hazel', story: [
      'Hazel leads the does. She is always the first to step out of the trees, and the first to leave.',
      'She stands between the young ones and anything that moves too fast. Including you, at first.',
      'She knew Willow\'s mother. They grazed the same meadow, the year the winter was hard.',
      'She lets the others come to the fire now, because she does.',
      'Hazel has decided the clearing is safe. The whole herd believes her.',
    ] },
    { name: 'Sorrel', story: [
      'Sorrel is curious about everything: the lantern, the woodpile, your boots.',
      'She sneezes when the campfire smoke turns her way, then comes straight back.',
      'She was born near Amma\'s pond. She still goes back there to drink.',
      'She follows the sound of the music from far away now.',
      'Sorrel would walk you home through the deep forest, if you ever got lost.',
    ] },
    { name: 'Bramble', story: [
      'Bramble is the smallest of the does, and the loudest.',
      'She stamps at songs she doesn\'t like. You will know which ones.',
      'Her ear is torn. She doesn\'t remember how. The others do.',
      'She has started napping in the sun by the porch.',
      'Bramble has adopted you. There is no arguing with her.',
    ] },
  ],
  boar: [
    { name: 'Tusker', story: [
      'Tusker is the head of a big, noisy family. He grunts at everything.',
      'He came for the acorns. He stayed because the music makes the little ones sleep.',
      'He digs up the whole clearing looking for truffles. He has never found one.',
      'He leans against your legs when he\'s happy. It\'s like being hugged by a barrel.',
      'Tusker has accepted you into the family. You are expected to share acorns.',
    ] },
    { name: 'Mud', story: [
      'Mud is always, always muddy. Nobody knows how.',
      'He wallows by the pond and comes back to the fire to dry off.',
      'He is afraid of the owl. He is afraid of moths. He is not afraid of bears.',
      'He brings you shiny things he has dug up.',
      'Mud thinks you are the best thing that ever happened to this forest.',
    ] },
    { name: 'Thistle', story: [
      'Thistle is young and fast and never stops.',
      'She runs circles around the campfire when the beat is quick.',
      'She found the foxes\' den once, and the foxes were not pleased.',
      'She falls asleep wherever she stops running.',
      'Thistle will always come when you call. Eventually.',
    ] },
  ],
  pheasant: [
    { name: 'Copper', story: [
      'Copper is very proud of his tail. Very proud.',
      'He struts up and down in front of the fire, in case anyone is looking.',
      'He is the loudest thing in the forest at sunrise.',
      'He has started following you about, a few steps behind, pretending he isn\'t.',
      'Copper has decided you may admire his tail whenever you like.',
    ] },
    { name: 'Dusk', story: [
      'Dusk is quiet, and brown, and very hard to see in the leaves.',
      'She only comes out when the songs are soft.',
      'She nests near Baba\'s workshop, in the ruins of the woodpile.',
      'She lets you sit close, now, without flying.',
      'Dusk trusts you. That is a rare thing for a bird on the ground.',
    ] },
  ],
  moose: [
    { name: 'Granite', story: [
      'Granite is enormous, and slow, and very, very calm.',
      'He came from the far north of the forest, past Dadi\'s stones.',
      'He stands in the pond for hours, chewing water weeds, perfectly still.',
      'He lowers his huge head so you can scratch between his eyes.',
      'Granite does not run from anything. He has decided you are under his care.',
    ] },
  ],
  bear: [
    { name: 'Old Bramblepaw', story: [
      'The bear came for the berries. Everyone else in the clearing went very quiet.',
      'But he only sat down by the fire, heavy and tired, and listened.',
      'Baba fed him honey once, years ago. He has never forgotten the cabin.',
      'He lies by your fire now, and the other animals sleep against his side.',
      'Old Bramblepaw is the gentlest thing in this forest, and the strongest. He is on your side.',
    ] },
  ],
  wolf: [
    { name: 'Ash', story: [
      'Ash only comes when it\'s dark. Grey fur, pale eyes, and very still.',
      'He howls with the music, low and long, and the forest goes quiet to listen.',
      'His pack hunts far out in the deep forest. They don\'t come near the Chalawa\'s paths.',
      'He sleeps with his back to the fire, facing the trees. Watching.',
      'Ash has made you part of his pack. Wolves do not do that twice.',
    ] },
    { name: 'Frost', story: [
      'Frost is Ash\'s sister. She is smaller, and quicker, and she misses nothing.',
      'She circles the clearing three times before she lies down.',
      'She can smell the Chalawa from a mile away. Watch her ears.',
      'She brings you feathers. Nobody knows where from.',
      'Frost trusts you. If she growls at the dark, go inside.',
    ] },
  ],
})

const SPECIAL: Record<string, { name: string; story: string[] }> = {
  'deer-7': { name: 'the Spirit Deer', story: [
    'It came because you kept the music playing, day after day.',
    'Where it walks, the grass stands up again.',
    'The old stories say it guides lost things home.',
    'It rests by your fire, and the fire burns blue.',
    'The Spirit Deer has blessed this clearing.',
  ] },
  'fox-7': { name: 'the Silver Fox', story: [
    'It shines in moonlight, and it is never seen in the day.',
    'It knows every path in the forest, even the ones that are not there.',
    'The woodcutter wrote about it once. He called it a good sign.',
    'It sleeps on your porch on clear nights.',
    'The Silver Fox will lead you, if you ever get lost.',
  ] },
  'elk-7': { name: 'the Golden Elk', story: [
    'Seven days of music called it out of the deepest forest.',
    'Its antlers catch the light like the Mystic Tree.',
    'The Challava will not come near it.',
    'It stands guard while you sleep.',
    'The Golden Elk is the forest\'s answer to your music.',
  ] },
}

export function friendOf(id: string, species: string): Friend {
  const sp = SPECIAL[id]
  if (sp) return { id, species, ...sp }
  const list = BOOK[species] ?? [{ name: species[0].toUpperCase() + species.slice(1), story: ['', '', '', '', ''] }]
  const index = Number(id.split('-')[1] ?? 0) || 0
  return { id, species, ...list[index % list.length] }
}

/** Chapters you've unlocked: one per whole trust level. */
export function chaptersFor(trust: number) {
  return Math.max(0, Math.min(5, Math.floor(trust)))
}

// ── Gifts ────────────────────────────────────────────────────────────────────
const GIFT_KEY = 'rf.gifts.v1'
const GIFTS: Record<string, Gift[]> = {
  deer: ['wild berries', 'pinecone', 'shed antler'],
  elk: ['shed antler', 'river stone'],
  fox: ['feather', 'river stone', 'glowing mushroom'],
  rabbit: ['wild berries', 'pinecone'],
  squirrel: ['acorn', 'pinecone'],
  doe: ['wild berries', 'pinecone'],
  boar: ['acorn', 'river stone', 'glowing mushroom'],
  pheasant: ['feather', 'wild berries'],
  moose: ['shed antler', 'river stone'],
  bear: ['wild berries', 'river stone'],
  wolf: ['feather', 'shed antler'],
}

interface GiftStore {
  /** Everything you've been given, with who gave it. */
  items: { gift: Gift; from: string; at: number }[]
  add: (gift: Gift, from: string) => void
}

function loadGifts() {
  try { return (JSON.parse(localStorage.getItem(GIFT_KEY) || '[]') as GiftStore['items']).slice(-200) } catch { return [] }
}

export const useGifts = create<GiftStore>((set, get) => ({
  items: loadGifts(),
  add: (gift, from) => {
    const items = [...get().items, { gift, from, at: Date.now() }].slice(-200)
    set({ items })
    // …and into your bag, to craft with
    const m = GIFT_MATERIAL[gift]
    if (m) useCraft.getState().add(m)
    try { localStorage.setItem(GIFT_KEY, JSON.stringify(items)) } catch { /* full */ }
  },
}))

/** Something this kind of animal might bring you. */
export function giftFor(species: string): Gift {
  const list = GIFTS[species] ?? ['pinecone']
  return list[Math.floor(Math.random() * list.length)]
}
