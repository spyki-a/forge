import type { Talk, TalkLine } from '@shared/talk'

/**
 * A talk nobody gave: a baker and her host, made up for the phone's tests, one
 * line every twenty seconds. Its first two lines are its trailer: they are said
 * again, word for word, in the chapter about the fire.
 */
const SAID = [
  // Intro (0:00)
  'The night the oven burned I sat on the pavement and laughed, because the only thing left standing was the bell above the door.',
  'I rang that bell the next morning at six and forty people came with flour, milk and one very old mixer from a school.',
  'Welcome back everybody, today I am sitting with Nila, who bakes for a whole valley, and we are going to have a lovely time.',
  'Thank you, it smells very nice in here, which is the kindest thing a baker can say about a room full of microphones.',
  // How the bakery began (1:20)
  'My grandmother sold rice cakes from a bicycle, so I knew the valley before I knew how to read a map of it.',
  'I started with one table and a borrowed oven in 2009, and the first month we sold eleven loaves, nine of them to my uncle.',
  'People think a bakery is about bread. It is about getting up at three, every day, when nobody claps for you.',
  'We never lean on one big mill. We buy from six small ones, and two of them are run by widows who grew up with us.',
  // Will bread get cheaper? (4:00 is line 12)
  'Now let me ask what everybody at home is asking. Do you think bread prices are now going to fall for good?',
  'I would love to say yes. But the price of wheat is a weather report, and I have never met a weather report I could trust.',
  'If you buy in September and store it dry, you pay about a third less than the baker who buys every week.',
  'You know, people write to me, do you think the bakery is closing this year, and I would like you to answer them.',
  'It is not closing. We signed for the shop next door on Monday, and the wall between them comes down in spring.',
  'The ovens are bought with borrowed money, and most of them are owned by the bank. The power is rented. The flour comes on a truck from the coast. So what is really yours about this bakery',
  'The hands. A bank cannot take back what the hands know, and that is why I teach every person who works for me the whole trade.',
  // The fire of 2019 (5:00 is line 15)
  'In 2019 there was a fire, and I am told that you were very calm about it, which I find hard to believe.',
  'The night the oven burned I sat on the pavement and laughed, because the only thing left standing was the bell above the door.',
  'I rang that bell the next morning at six and forty people came with flour, milk and one very old mixer from a school.',
  'We opened again after nineteen days. The insurance paid in the third year, so please, do not wait for the insurance.',
  'The recipe and the tools come from Italy and Japan today. What are you doing to change that for the bakers here?',
  'We built a mixer with the college. It is louder than the Italian one and it costs a quarter of it.',
  // A word from our sponsor (7:00)
  'This talk is brought to you by Dry Shelf, the box that keeps your flour dry. Use the code VALLEY for ten percent off.',
  'Dry Shelf is the only box I would leave in a wet kitchen, and it ships in two days to any town with a post office.',
  // What she tells beginners (7:40)
  'And the fact that the big chain decided to start a price war, does it hurt you, or does it help you in the end?',
  'It helped. When everything costs the same, people ask who made it, and my name is on the door and on the bag.',
  'In my school you will not pay for the course, you pay with one winter of work, and most of them stay for three.',
  'What is certain is that your lease will end in March, do you ever lie awake because of it?',
  'I lie awake because of yeast. Buy a thermometer before you buy a mixer, that is the whole secret, twenty four degrees.',
  'If I had to start again I would keep a diary from the first day, with the weather in it and the price of wheat.',
  'Thank you for coming, Nila. If you liked this talk, press the button below and tell your aunt about it. Goodbye.'
]

export const LINE_S = 20

export const lines = (said: readonly string[] = SAID): TalkLine[] =>
  said.map((text, i) => ({ start: i * LINE_S, end: (i + 1) * LINE_S - 1, text }))

export function madeUpTalk(patch: Partial<Talk> = {}): Talk {
  const own = patch.lines ?? lines()
  return {
    v: 1,
    id: 'dQw4w9WgXcQ',
    title: 'The baker of the valley',
    channel: 'Slow Mornings',
    length: own.length * LINE_S,
    language: 'en-orig',
    lines: own,
    chapters: [
      { start: 0, end: 80, name: 'Intro' },
      { start: 80, end: 160, name: 'How the bakery began' },
      { start: 160, end: 300, name: 'Will bread get cheaper?' },
      { start: 300, end: 420, name: 'The fire of 2019' },
      { start: 420, end: 460, name: 'Dry Shelf' },
      { start: 460, end: 600, name: 'What she tells beginners' }
    ],
    replays: [],
    laughs: [],
    claps: [],
    readAt: 0,
    ...patch
  }
}

/** The line (from 0) that holds these words. */
export function lineWith(talk: Talk, words: string): number {
  const found = talk.lines.flatMap((line, i) => (line.text.includes(words) ? [i] : []))
  if (found.length === 0) throw new Error(`no line says: ${words}`)
  return found[found.length - 1]
}

/** Every word of a talk, for "was this really said?". */
export const said = (talk: Talk): string => talk.lines.map((line) => line.text).join(' ')
