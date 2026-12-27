import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import sharp from 'sharp'

/*
 * What Match photos is measured on (match.eval.test.ts): six small projects of
 * photos and typed lines, and for each line the photos that are right for it.
 * The marks were written before any model was asked, and a mark is never
 * changed for what a model answers.
 *
 * The photos are drawn here, from shapes and the app's own props: a real
 * project's are its owner's, and a small model has to see what is in them, not
 * know whose they are.
 */

/** A photo that suits, by its name; `none` where a line is better off without one. */
export interface MarkedLine {
  line: string
  right: readonly string[]
  /** Nobody would stumble over it, though another is better. */
  ok?: readonly string[]
}
export interface MatchProject {
  name: string
  /** In the order they were dropped: not the order of the lines. */
  photos: readonly string[]
  lines: readonly MarkedLine[]
}

export const PROJECTS: readonly MatchProject[] = [
  {
    name: 'A wedding',
    photos: ['cake', 'garden', 'dancing', 'rings'],
    lines: [
      { line: 'She said yes', right: ['rings'], ok: ['garden'] },
      { line: 'They got married between the trees', right: ['garden'] },
      { line: 'Nobody sat down after dinner', right: ['dancing'] },
      { line: 'Three tiers and not a crumb left', right: ['cake'] },
      { line: 'Two small circles, one long promise', right: ['rings'] },
      { line: 'The party went on till two in the morning', right: ['dancing'] },
      { line: 'We follow the two of you all day', right: ['garden'], ok: ['dancing'] },
      { line: 'Raise a glass to them', right: ['cake'], ok: ['dancing', 'garden'] },
      { line: 'Prices start at 900 for the whole day', right: ['none'], ok: ['garden', 'rings'] }
    ]
  },
  {
    name: 'A baker',
    photos: ['shop', 'kneading', 'coffee', 'loaves'],
    lines: [
      { line: 'I get up at four every morning', right: ['kneading'], ok: ['loaves'] },
      { line: 'Flour, water, salt and time', right: ['kneading', 'loaves'] },
      { line: 'My hands know when it is ready', right: ['kneading'] },
      { line: 'Come in, the door is open from seven', right: ['shop'] },
      { line: 'And stay for a hot cup', right: ['coffee'] },
      { line: 'Still warm when you take it home', right: ['loaves'], ok: ['coffee'] },
      { line: 'We opened on the corner in March', right: ['shop'] },
      { line: 'No mixes and no shortcuts', right: ['kneading'], ok: ['loaves', 'none'] }
    ]
  },
  {
    name: 'A gym',
    photos: ['running', 'bench', 'lifting', 'weights'],
    lines: [
      { line: 'The first lift is the hardest', right: ['lifting'], ok: ['weights'] },
      { line: 'Start with the small ones', right: ['weights'] },
      { line: 'Drink before you are thirsty', right: ['bench'] },
      { line: 'Some days I train outside', right: ['running'] },
      { line: 'Last year this bar would not move', right: ['lifting'] },
      { line: 'Five kilometres before breakfast', right: ['running'] },
      { line: 'Lace up', right: ['bench'], ok: ['running'] },
      { line: 'No mirrors, no music, just iron', right: ['weights', 'lifting'] }
    ]
  },
  {
    name: 'A trip',
    photos: ['camp', 'packed', 'beach', 'plane'],
    lines: [
      { line: 'We took one bag for the two of us', right: ['packed'] },
      { line: 'Window seat, every time', right: ['plane'] },
      { line: 'The first thing I did was take off my shoes', right: ['beach'] },
      { line: 'We slept under more stars than I could count', right: ['camp'] },
      { line: 'Eleven hours in the air', right: ['plane'] },
      { line: 'Salt in my hair for a week', right: ['beach'] },
      { line: 'No signal and no plans, only a fire', right: ['camp'] },
      { line: 'Where would you go first?', right: ['none'], ok: ['plane', 'beach', 'packed'] }
    ]
  },
  // What most people drop first: a few photos of themselves in one place. Only what he does tells them apart.
  {
    name: 'One man in one room',
    photos: ['teabreak', 'filming', 'waving', 'typing'],
    lines: [
      { line: 'Hi I am Dev', right: ['waving'] },
      { line: 'I edit every film by myself', right: ['typing'] },
      { line: 'One camera is all I own', right: ['filming'] },
      { line: 'Between two jobs there is always tea', right: ['teabreak'] },
      { line: 'You get an answer the same day', right: ['typing'] },
      { line: 'Say hello when you see me', right: ['waving'] },
      { line: 'Hold still for one second', right: ['filming'] },
      { line: 'The first hour is only for thinking', right: ['teabreak'], ok: ['typing'] },
      { line: 'Everything is cut at this desk', right: ['typing'], ok: ['teabreak'] },
      { line: 'I shoot from eight in the morning', right: ['filming'] }
    ]
  },
  // Twice as many photos, and lines in Hindi and Telugu among the English ones. What each says stands behind it.
  {
    name: 'A family kitchen',
    photos: ['guests', 'market', 'icecream', 'chai', 'diyas', 'cook', 'delivery', 'rice'],
    lines: [
      { line: 'सुबह की पहली चाय हमारे साथ', right: ['chai'] }, // the first tea of the morning with us
      { line: 'ఉదయం ఆరు గంటలకే తాజా కూరగాయలు', right: ['market'] }, // fresh vegetables at six in the morning
      { line: 'My mother still tastes every pot', right: ['cook'] },
      { line: 'వేడి వేడి అన్నం సిద్ధం', right: ['rice'] }, // hot rice is ready
      { line: 'घर बैठे खाना मंगाइए', right: ['delivery'] }, // have food brought while you sit at home
      { line: 'A table for the whole family', right: ['guests'] },
      { line: 'పిల్లలకి ఐస్ క్రీం అంటే ఇష్టం', right: ['icecream'] }, // children love ice cream
      { line: 'दिवाली की रात भी खुले हैं', right: ['diyas'] }, // open on the night of Diwali too
      { line: 'We bring it to your door', right: ['delivery'] },
      { line: 'सब्ज़ी रोज़ ताज़ी आती है', right: ['market'] }, // the vegetables come fresh every day
      { line: 'అమ్మ చేతి వంట రుచి వేరు', right: ['cook'], ok: ['rice'] }, // mother's cooking tastes different
      { line: 'Leave room for something cold', right: ['icecream'] },
      { line: 'కుటుంబంతో కలిసి రండి', right: ['guests'] } // come together with your family
    ]
  }
]

/** What each photo is, in words of a person's: the choice is asked for once with these too, so that a wrong photo can be told from a wrong look. */
export const IN_WORDS: Record<string, string> = {
  cake: 'white wedding cake and two champagne glasses on a table',
  garden: 'bride and groom under a flower arch in a garden',
  dancing: 'people dancing under coloured lights at night',
  rings: 'two gold wedding rings on cloth with rose petals',
  shop: 'small shop front with a striped awning on a street',
  kneading: 'baker in a white hat kneading dough on a table',
  coffee: 'cup of coffee on a round table by a window',
  loaves: 'fresh loaves of bread on a wooden table',
  running: 'woman running on a road past trees at sunrise',
  bench: 'water bottle and red training shoes on a bench',
  lifting: 'man lifting a heavy barbell over his head in a gym',
  weights: 'dumbbells on a gym floor',
  camp: 'tent and campfire by mountains under a starry night sky',
  packed: 'orange suitcase beside a bed in a room',
  beach: 'beach with a palm tree, sea and a sun umbrella',
  plane: 'airplane above the clouds in a blue sky',
  waving: 'man at a desk waving his hand',
  typing: 'man at a desk working on a laptop',
  filming: 'man at a desk looking through a camera',
  teabreak: 'man at a desk drinking a glass of tea',
  chai: 'two glasses of hot tea on a counter by a window',
  market: 'crates of tomatoes, carrots and green vegetables at a market',
  cook: 'woman cooking in a big pot on a kitchen stove',
  rice: 'big bowl of rice with chicken and egg on a green leaf',
  delivery: 'man on a red scooter with a parcel on a street',
  guests: 'family sitting at a table with plates',
  icecream: 'ice cream cone on a pink wall',
  diyas: 'small oil lamps burning in rows under a flower garland at night'
}

/* ------------------------------------------------------------------ the photos */

const WIDTH = 1200
const HEIGHT = 900
type Layer = string | { prop: string; x: number; y: number; size: number }

const fill = (from: string, to: string, id = 'g'): string => `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>`
const sky = (from: string, to: string, down = HEIGHT): string => `${fill(from, to)}<rect width="${WIDTH}" height="${down}" fill="url(#g)"/>`
const block = (y: number, h: number, colour: string): string => `<rect x="0" y="${y}" width="${WIDTH}" height="${h}" fill="${colour}"/>`
const planks = (y: number, colour: string, line: string): string => block(y, HEIGHT - y, colour) + [0.25, 0.55, 0.85].map((at) => `<rect x="0" y="${y + (HEIGHT - y) * at}" width="${WIDTH}" height="5" fill="${line}"/>`).join('')

const SKIN = ['#e8b48e', '#8d5a3b', '#c98d63', '#f0c6a4']
/** Head, hair, body and limbs; (x, y) is the middle of the neck, `s` the height of the head. */
const head = (x: number, y: number, s: number, skin: string, hair: string, long = false): string =>
  `${long ? `<path d="M${x - s * 0.52} ${y - s * 0.55} Q${x} ${y - s * 1.5} ${x + s * 0.52} ${y - s * 0.55} L${x + s * 0.56} ${y + s * 0.45} L${x - s * 0.56} ${y + s * 0.45} Z" fill="${hair}"/>` : ''}
   <rect x="${x - s * 0.14}" y="${y - s * 0.25}" width="${s * 0.28}" height="${s * 0.45}" fill="${skin}"/>
   <ellipse cx="${x}" cy="${y - s * 0.55}" rx="${s * 0.38}" ry="${s * 0.48}" fill="${skin}"/>
   <path d="M${x - s * 0.4} ${y - s * 0.6} Q${x - s * 0.36} ${y - s * 1.14} ${x} ${y - s * 1.12} Q${x + s * 0.36} ${y - s * 1.14} ${x + s * 0.4} ${y - s * 0.6} Q${x + s * 0.2} ${y - s * 0.9} ${x - s * 0.4} ${y - s * 0.6} Z" fill="${hair}"/>
   <circle cx="${x - s * 0.13}" cy="${y - s * 0.55}" r="${s * 0.045}" fill="#2a1c14"/><circle cx="${x + s * 0.13}" cy="${y - s * 0.55}" r="${s * 0.045}" fill="#2a1c14"/>
   <path d="M${x - s * 0.13} ${y - s * 0.34} Q${x} ${y - s * 0.22} ${x + s * 0.13} ${y - s * 0.34}" stroke="#8c3b32" stroke-width="${s * 0.05}" fill="none" stroke-linecap="round"/>`
const limb = (points: string, width: number, colour: string): string => `<polyline points="${points}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`
const torso = (x: number, y: number, w: number, h: number, colour: string): string => `<path d="M${x - w * 0.5} ${y + h} L${x - w * 0.5} ${y + h * 0.2} Q${x - w * 0.46} ${y} ${x - w * 0.16} ${y} L${x + w * 0.16} ${y} Q${x + w * 0.46} ${y} ${x + w * 0.5} ${y + h * 0.2} L${x + w * 0.5} ${y + h} Z" fill="${colour}"/>`

const petals = [[180, 200], [310, 690], [930, 180], [1040, 640], [560, 790], [110, 520], [760, 120], [1100, 400]].map(([x, y], i) => `<ellipse cx="${x}" cy="${y}" rx="46" ry="28" fill="${i % 2 ? '#d64a62' : '#ee8a9c'}" transform="rotate(${i * 47} ${x} ${y})"/>`).join('')
const stars = Array.from({ length: 90 }, (_, i) => `<circle cx="${(i * 397) % WIDTH}" cy="${(i * 211) % 520}" r="${1.5 + (i % 4)}" fill="#fff"/>`).join('')
const flowers = Array.from({ length: 30 }, (_, i) => {
  const at = Math.PI + (Math.PI * i) / 29
  return `<circle cx="${600 + Math.cos(at) * 330}" cy="${430 + Math.sin(at) * 330}" r="${30 + (i % 3) * 8}" fill="${['#f7c6d0', '#ffffff', '#e8798f'][i % 3]}"/>`
}).join('')
const dancer = (x: number, y: number, s: number, i: number, colour: string): string => {
  const skin = SKIN[i % 4]
  return limb(`${x - s * 0.5},${y + s * 0.35} ${x - s * 1.05},${y - s * 0.3} ${x - s * 0.8},${y - s * 1.35}`, s * 0.24, skin) + limb(`${x + s * 0.5},${y + s * 0.35} ${x + s * 1.1},${y - s * 0.2} ${x + s * (i % 2 ? 0.9 : 1.5)},${y - s * 1.3}`, s * 0.24, skin) + torso(x, y + s * 0.15, s * 1.3, s * 3, colour) + head(x, y, s, skin, ['#2b1b12', '#5b3416', '#181314'][i % 3], i % 2 === 0)
}

/** One room and one man in it: what stands before him is drawn over the desk by each photo. */
const ROOM = `${block(0, HEIGHT, '#dcd6cb')}<rect x="70" y="80" width="250" height="310" fill="#bfe0ef"/><rect x="70" y="80" width="250" height="310" fill="none" stroke="#fff" stroke-width="20"/><rect x="185" y="80" width="16" height="310" fill="#fff"/><rect x="860" y="300" width="290" height="20" fill="#8a5a34"/>${[['#c23b6b', 880, 120], ['#2f6fd0', 920, 140], ['#f2b134', 960, 110], ['#1f8f8f', 1000, 130]].map(([c, x, h]) => `<rect x="${x}" y="${300 - Number(h)}" width="34" height="${h}" fill="${c}"/>`).join('')}`
const MAN = `${torso(600, 400, 330, 420, '#3f7d58')}<path d="M560 402 L600 470 L640 402 Z" fill="#f4efe6"/>${head(600, 385, 200, SKIN[2], '#1d1410')}`
const DESK = planks(700, '#a9713f', '#8a5a2f')
const SHIRT = '#36704e'
const crate = (x: number, y: number, colour: string, dark: string): string => `<rect x="${x}" y="${y}" width="330" height="190" fill="#b07a45"/><rect x="${x}" y="${y + 60}" width="330" height="10" fill="#8a5a2f"/><rect x="${x}" y="${y + 125}" width="330" height="10" fill="#8a5a2f"/>${Array.from({ length: 13 }, (_, i) => `<circle cx="${x + 34 + (i % 7) * 44 + (i > 6 ? 22 : 0)}" cy="${y - (i > 6 ? 38 : 4)}" r="32" fill="${i % 3 ? colour : dark}"/>`).join('')}`
const wheel = (x: number): string => `<circle cx="${x}" cy="760" r="74" fill="#22252b"/><circle cx="${x}" cy="760" r="34" fill="#c9ced6"/>`

const PHOTOS: Record<string, readonly Layer[]> = {
  waving: [ROOM + MAN + limb('455,470 360,600 470,700', 66, SHIRT) + limb('745,470 860,400 850,290', 66, SHIRT) + limb('850,270 850,215', 40, SKIN[2]) + [-34, -12, 12, 34].map((x) => limb(`${850 + x},180 ${850 + x * 1.5},115`, 18, SKIN[2])).join('') + `<circle cx="850" cy="195" r="48" fill="${SKIN[2]}"/>${limb('810,200 780,170', 18, SKIN[2])}${DESK}`],
  typing: [`${ROOM}${MAN}${limb('455,480 350,640 470,740', 66, SHIRT)}${limb('745,480 850,640 730,740', 66, SHIRT)}${DESK}<path d="M430 520 L770 520 Q786 520 786 536 L796 760 L404 760 L414 536 Q414 520 430 520 Z" fill="#c4c9d1"/><circle cx="600" cy="640" r="24" fill="#eef1f5"/><rect x="380" y="756" width="440" height="22" rx="10" fill="#9aa1ab"/><circle cx="410" cy="760" r="34" fill="${SKIN[2]}"/><circle cx="790" cy="760" r="34" fill="${SKIN[2]}"/>`],
  filming: [ROOM + MAN + DESK, { prop: 'camera', x: 600, y: 300, size: 330 }, limb('455,480 360,470 455,340', 66, SHIRT) + limb('745,480 840,470 745,340', 66, SHIRT) + `<circle cx="462" cy="330" r="42" fill="${SKIN[2]}"/><circle cx="738" cy="330" r="42" fill="${SKIN[2]}"/>`],
  teabreak: [`${ROOM}${MAN}${limb('455,470 350,600 470,700', 66, SHIRT)}${DESK}`, { prop: 'tea_glass', x: 760, y: 400, size: 230 }, `${limb('745,480 900,560 840,450', 66, SHIRT)}<circle cx="822" cy="424" r="40" fill="${SKIN[2]}"/>`],
  chai: [`${block(0, HEIGHT, '#f3dcae')}<rect x="640" y="60" width="440" height="380" fill="#ffd9a0"/><rect x="640" y="60" width="440" height="380" fill="none" stroke="#fff" stroke-width="22"/><rect x="850" y="60" width="18" height="380" fill="#fff"/>${planks(600, '#7c4f2c', '#643d20')}${[330, 760].map((x) => limb(`${x},230 ${x + 26},180 ${x - 14},130 ${x + 18},80`, 14, '#ffffff')).join('')}`, { prop: 'tea_glass', x: 330, y: 500, size: 500 }, { prop: 'tea_glass', x: 760, y: 500, size: 500 }],
  market: [`${sky('#a9d8f5', '#eaf6fb', 420)}${block(420, 480, '#8f8a80')}${Array.from({ length: 10 }, (_, i) => `<rect x="${i * 120}" y="60" width="120" height="150" fill="${i % 2 ? '#ffffff' : '#2fae7d'}"/>`).join('')}<rect x="30" y="200" width="18" height="640" fill="#6b4526"/><rect x="1152" y="200" width="18" height="640" fill="#6b4526"/>${crate(60, 400, '#d9443c', '#b8322b')}${crate(440, 400, '#f08a35', '#d9741f')}${crate(820, 400, '#5fae4a', '#3f8a34')}${crate(240, 660, '#5fae4a', '#3f8a34')}${crate(630, 660, '#d9443c', '#b8322b')}`],
  cook: [
    `${block(0, 700, '#e8efe9')}${Array.from({ length: 5 }, (_, i) => `<rect x="0" y="${i * 125}" width="${WIDTH}" height="4" fill="#cbd8cf"/>`).join('')}${Array.from({ length: 10 }, (_, i) => `<rect x="${i * 125}" y="0" width="4" height="640" fill="#cbd8cf"/>`).join('')}${torso(400, 350, 290, 420, '#c23b6b')}${head(400, 335, 175, SKIN[1], '#181314', true)}${limb('510,430 640,520 690,400', 54, SKIN[1])}${limb('690,430 720,300', 20, '#8a5a34')}${block(700, 200, '#5b5f66')}<rect x="560" y="676" width="480" height="30" rx="8" fill="#22252b"/>`,
    { prop: 'cooking_pot', x: 800, y: 556, size: 420 }
  ],
  rice: [`${block(0, HEIGHT, '#8a5a36')}<ellipse cx="600" cy="500" rx="560" ry="330" fill="#3f8a34"/><path d="M50 500 L1150 500" stroke="#7fc06a" stroke-width="14"/>${Array.from({ length: 12 }, (_, i) => `<path d="M${120 + i * 85} 500 l60 ${i % 2 ? 210 : -210}" stroke="#58a548" stroke-width="7"/>`).join('')}`, { prop: 'rice_bowl', x: 440, y: 450, size: 560 }, { prop: 'dinner_plate', x: 900, y: 560, size: 380 }],
  delivery: [
    `${sky('#9fd2ef', '#e8f5fb', 620)}<rect x="40" y="170" width="300" height="470" fill="#e3c3a5"/><rect x="420" y="90" width="330" height="550" fill="#c9a8b5"/><rect x="840" y="200" width="320" height="440" fill="#b7bfc9"/>${[[90, 230], [220, 230], [470, 160], [620, 160], [470, 330], [890, 260], [1030, 260]].map(([x, y]) => `<rect x="${x}" y="${y}" width="74" height="110" fill="#6f8da3"/>`).join('')}${block(620, 280, '#5b5f66')}
     ${wheel(410)}${wheel(820)}<path d="M400 690 L620 690 L700 560 L780 560 L840 740 L760 740 L700 720 L440 740 Q360 740 380 690 Z" fill="#d9443c"/>${limb('760,560 740,430 690,420', 20, '#22252b')}<rect x="430" y="640" width="170" height="40" rx="18" fill="#22252b"/>
     ${limb('540,620 650,650 660,730', 46, '#23273a')}${torso(530, 400, 150, 230, '#f2b134')}${limb('570,450 660,470 710,430', 38, SKIN[1])}${head(535, 385, 120, SKIN[1], '#16100c')}<path d="M478 330 Q470 235 535 232 Q600 235 594 330 Z" fill="#ffffff"/>`,
    { prop: 'package', x: 385, y: 560, size: 210 }
  ],
  guests: [`${block(0, 620, '#f0d9b5')}<circle cx="600" cy="60" r="70" fill="#fff3c4"/>`, { prop: 'family', x: 600, y: 330, size: 640 }, planks(620, '#8a5a36', '#6b4526'), { prop: 'dinner_plate', x: 250, y: 740, size: 270 }, { prop: 'dinner_plate', x: 600, y: 760, size: 270 }, { prop: 'dinner_plate', x: 950, y: 740, size: 270 }],
  icecream: [`${block(0, HEIGHT, '#f7b6c8')}${Array.from({ length: 24 }, (_, i) => `<circle cx="${(i * 311) % WIDTH}" cy="${(i * 197) % HEIGHT}" r="16" fill="#fbd3de"/>`).join('')}`, { prop: 'ice_cream', x: 600, y: 450, size: 800 }],
  diyas: [`${fill('#160c1f', '#3a1c14')}<rect width="${WIDTH}" height="${HEIGHT}" fill="url(#g)"/>${[430, 640, 850].map((y) => `<rect x="0" y="${y}" width="${WIDTH}" height="24" fill="#5a3320"/>`).join('')}`, { prop: 'garland', x: 600, y: 150, size: 420 }, ...[370, 580, 790].flatMap((y, r) => [150, 450, 750, 1050].map((x) => ({ prop: 'diya', x: x + (r % 2) * 60 - 30, y, size: 210 })))],
  rings: [`${fill('#f4ece0', '#e0d2bf')}<rect width="${WIDTH}" height="${HEIGHT}" fill="url(#g)"/>${[1, 2, 3, 4].map((i) => `<path d="M0 ${i * 190} Q400 ${i * 190 - 90} 760 ${i * 190 + 30} T1200 ${i * 190 - 20}" stroke="#d3c2ab" stroke-width="16" fill="none" opacity="0.6"/>`).join('')}${petals}`, { prop: 'rings', x: 600, y: 450, size: 560 }],
  garden: [
    `${sky('#a9d8f5', '#e6f5fb')}${block(560, 340, '#7fb75c')}${flowers}<rect x="262" y="420" width="20" height="360" fill="#e9dcc9"/><rect x="918" y="420" width="20" height="360" fill="#e9dcc9"/>`,
    { prop: 'tree', x: 130, y: 420, size: 420 }, { prop: 'tree', x: 1080, y: 420, size: 420 },
    `${torso(690, 420, 190, 400, '#23273a')}<path d="M670 422 L690 520 L710 422 Z" fill="#fff"/><path d="M680 436 L700 436 L696 446 L684 446 Z" fill="#111"/>${head(690, 410, 120, SKIN[0], '#2d1c12')}
     <path d="M505 330 Q440 560 400 830 L600 830 Q590 560 575 330 Z" fill="#ffffff" opacity="0.65"/>${torso(540, 440, 150, 170, '#fffdf8')}<path d="M470 590 L380 850 L700 850 L612 590 Z" fill="#fffdf8"/>${head(540, 425, 115, SKIN[3], '#6b3d1c', true)}${limb('478,490 500,600 560,620', 30, SKIN[3])}${limb('608,490 625,590 575,620', 30, SKIN[3])}`,
    { prop: 'bouquet', x: 566, y: 650, size: 190 }
  ],
  cake: [
    `${fill('#5b3a4a', '#a56f73')}<rect width="${WIDTH}" height="${HEIGHT}" fill="url(#g)"/>${Array.from({ length: 16 }, (_, i) => `<circle cx="${(i * 173) % WIDTH}" cy="${60 + ((i * 97) % 380)}" r="${24 + (i % 3) * 12}" fill="#ffe0a3" opacity="0.32"/>`).join('')}<rect x="0" y="690" width="${WIDTH}" height="210" fill="#fbf6ee"/><rect x="0" y="690" width="${WIDTH}" height="14" fill="#e3d8c8"/>`,
    { prop: 'cake', x: 480, y: 430, size: 640 }, { prop: 'champagne', x: 930, y: 540, size: 360 }
  ],
  dancing: [
    `${fill('#1a1033', '#3a1b56')}<rect width="${WIDTH}" height="${HEIGHT}" fill="url(#g)"/>${[['120,0 -80,900 330,900', '#ff3d8b'], ['430,0 300,900 680,900', '#ffd23d'], ['780,0 560,900 960,900', '#37d5ff'], ['1090,0 880,900 1290,900', '#8dff5a']].map(([p, c]) => `<polygon points="${p}" fill="${c}" opacity="0.28"/>`).join('')}${[[260, 120], [600, 90], [940, 120]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="26" fill="#fff" opacity="0.9"/>`).join('')}
     ${[[160, 430, 74], [410, 400, 78], [660, 420, 76], [900, 400, 78], [1090, 440, 74]].map(([x, y, s], i) => dancer(x, y, s, i, ['#c23b6b', '#2f6fd0', '#f2b134', '#7a4fd0', '#2fae7d'][i])).join('')}
     ${[[290, 610, 100], [560, 640, 104], [830, 610, 100]].map(([x, y, s], i) => dancer(x, y, s, i + 1, ['#e9e4f5', '#d9443c', '#1f8f8f'][i])).join('')}`
  ],
  loaves: [`${sky('#e9d3b0', '#f4e6cd', 520)}<rect x="720" y="60" width="380" height="360" fill="#cfe7f5"/><rect x="720" y="60" width="380" height="360" fill="none" stroke="#8a5a34" stroke-width="22"/><rect x="900" y="60" width="18" height="360" fill="#8a5a34"/>${planks(520, '#a9713f', '#8a5a2f')}`, { prop: 'bread', x: 310, y: 540, size: 430 }, { prop: 'bread', x: 850, y: 540, size: 430 }, { prop: 'bread', x: 580, y: 660, size: 520 }],
  kneading: [
    `${block(0, 620, '#d9e4e2')}${Array.from({ length: 6 }, (_, i) => `<rect x="${i * 210}" y="0" width="6" height="620" fill="#c3d1ce"/>`).join('')}<rect x="60" y="150" width="300" height="20" fill="#9a6a3f"/><rect x="850" y="150" width="300" height="20" fill="#9a6a3f"/>`,
    { prop: 'bread', x: 150, y: 100, size: 150 }, { prop: 'bread', x: 290, y: 100, size: 150 }, { prop: 'bread', x: 960, y: 100, size: 150 },
    `${torso(600, 380, 380, 380, '#ffffff')}<path d="M500 470 L700 470 L730 760 L470 760 Z" fill="#e7ddcf"/><path d="M520 380 L540 480 M680 380 L660 480" stroke="#e7ddcf" stroke-width="22"/>${head(600, 360, 190, SKIN[2], '#3a2416')}<path d="M520 205 L680 205 L688 150 Q740 110 700 60 Q650 10 600 40 Q550 10 500 60 Q460 110 512 150 Z" fill="#ffffff" stroke="#d5d5d5" stroke-width="5"/>
     ${planks(690, '#b98250', '#996637')}<ellipse cx="600" cy="722" rx="210" ry="78" fill="#f3dfb6"/><ellipse cx="560" cy="700" rx="90" ry="26" fill="#fbeccb"/>${limb('430,440 370,600 520,690', 62, '#ffffff')}${limb('770,440 830,600 680,690', 62, '#ffffff')}<circle cx="520" cy="692" r="40" fill="${SKIN[2]}"/><circle cx="680" cy="692" r="40" fill="${SKIN[2]}"/>${Array.from({ length: 26 }, (_, i) => `<circle cx="${300 + ((i * 131) % 640)}" cy="${790 + ((i * 37) % 80)}" r="${4 + (i % 4)}" fill="#fff" opacity="0.85"/>`).join('')}`
  ],
  shop: [`${sky('#9fd2ef', '#e8f5fb', 640)}<rect x="0" y="180" width="300" height="480" fill="#cfae93"/><rect x="900" y="140" width="300" height="520" fill="#b7bfc9"/>${[[40, 240], [170, 240], [40, 420], [170, 420]].map(([x, y]) => `<rect x="${x}" y="${y}" width="80" height="110" fill="#7da3b8"/>`).join('')}${[[940, 200], [1070, 200], [940, 390], [1070, 390]].map(([x, y]) => `<rect x="${x}" y="${y}" width="80" height="120" fill="#6f8da3"/>`).join('')}${block(650, 90, '#c9c4bb')}${block(740, 160, '#5b5f66')}${[60, 380, 700, 1020].map((x) => `<rect x="${x}" y="812" width="150" height="14" fill="#f5efda"/>`).join('')}`, { prop: 'storefront', x: 600, y: 420, size: 640 }, { prop: 'plant', x: 250, y: 620, size: 170 }],
  coffee: [`${block(0, HEIGHT, '#e6d6c2')}<rect x="80" y="60" width="460" height="420" fill="#bfe0ef"/><rect x="80" y="60" width="460" height="420" fill="none" stroke="#fff" stroke-width="24"/><rect x="300" y="60" width="18" height="420" fill="#fff"/><ellipse cx="620" cy="740" rx="560" ry="230" fill="#8a5a36"/><ellipse cx="620" cy="722" rx="560" ry="222" fill="#a56e44"/>`, { prop: 'plant', x: 950, y: 420, size: 330 }, { prop: 'coffee_cup', x: 580, y: 620, size: 520 }],
  weights: [`${block(0, 420, '#3c4149')}${Array.from({ length: 5 }, (_, i) => `<rect x="${i * 260 - 20}" y="40" width="230" height="300" fill="#525963"/>`).join('')}${block(420, 480, '#26292e')}${Array.from({ length: 60 }, (_, i) => `<circle cx="${(i * 233) % WIDTH}" cy="${440 + ((i * 149) % 450)}" r="4" fill="#4c525c"/>`).join('')}`, { prop: 'dumbbell', x: 260, y: 520, size: 330 }, { prop: 'dumbbell', x: 900, y: 510, size: 330 }, { prop: 'dumbbell', x: 580, y: 650, size: 440 }],
  lifting: [
    `${block(0, 700, '#7b8794')}<rect x="60" y="90" width="260" height="420" fill="#98a5b3"/><rect x="880" y="90" width="260" height="420" fill="#98a5b3"/>${block(700, 200, '#33373d')}
     ${limb('545,640 500,740 505,850', 64, '#22252b')}${limb('655,640 700,740 695,850', 64, '#22252b')}<rect x="462" y="840" width="86" height="34" rx="14" fill="#d9443c"/><rect x="652" y="840" width="86" height="34" rx="14" fill="#d9443c"/>
     ${limb('505,400 400,300 430,150', 54, SKIN[1])}${limb('695,400 800,300 770,150', 54, SKIN[1])}${torso(600, 360, 230, 300, '#2f6fd0')}${head(600, 345, 130, SKIN[1], '#16100c')}
     <rect x="150" y="130" width="900" height="22" rx="10" fill="#d5dae0"/>${[[170, 220], [225, 160], [995, 160], [940, 220]].map(([x, r]) => `<rect x="${x}" y="${141 - r / 2}" width="42" height="${r}" rx="12" fill="${r > 200 ? '#1b1d21' : '#d9443c'}"/>`).join('')}<circle cx="430" cy="142" r="30" fill="${SKIN[1]}"/><circle cx="770" cy="142" r="30" fill="${SKIN[1]}"/>`
  ],
  running: [
    `${sky('#ffb36b', '#ffe9c4', 600)}`, { prop: 'sun', x: 960, y: 230, size: 280 },
    `<path d="M0 560 Q300 440 640 540 T1200 500 L1200 640 L0 640 Z" fill="#6f9f5a"/>${block(600, 300, '#5c8a48')}<polygon points="0,900 0,760 1200,640 1200,900" fill="#70757d"/><polyline points="0,850 1200,745" stroke="#f3efe0" stroke-width="12" stroke-dasharray="80 60" fill="none"/>`,
    { prop: 'tree', x: 190, y: 470, size: 360 }, { prop: 'tree', x: 1060, y: 490, size: 260 },
    `${limb('600,560 540,680 420,700', 52, '#1f2a44')}${limb('630,560 720,640 700,790', 52, '#1f2a44')}<ellipse cx="404" cy="712" rx="44" ry="22" fill="#fff" transform="rotate(70 404 712)"/><ellipse cx="722" cy="806" rx="52" ry="22" fill="#fff"/>${limb('585,390 500,450 560,520', 38, SKIN[3])}<g transform="rotate(8 610 460)">${torso(610, 350, 170, 230, '#e23f7a')}</g>${limb('650,390 740,460 790,380', 38, SKIN[3])}<path d="M560 240 Q440 230 420 330 Q500 300 575 300 Z" fill="#5b3416"/>${head(622, 335, 125, SKIN[3], '#5b3416')}`
  ],
  bench: [`${block(0, 560, '#d5dbe2')}${Array.from({ length: 7 }, (_, i) => `<rect x="${i * 180}" y="0" width="160" height="470" fill="#8fa3b8"/><rect x="${i * 180 + 128}" y="230" width="14" height="50" fill="#5c6d7e"/>`).join('')}${planks(560, '#c08a55', '#a06f3e')}`, { prop: 'sneaker', x: 700, y: 600, size: 520 }, { prop: 'water_bottle', x: 270, y: 480, size: 520 }],
  plane: [`${sky('#2f86d6', '#bfe3fa')}`, { prop: 'cloud', x: 200, y: 770, size: 520 }, { prop: 'cloud', x: 640, y: 830, size: 620 }, { prop: 'cloud', x: 1060, y: 760, size: 520 }, { prop: 'cloud', x: 1020, y: 170, size: 240 }, { prop: 'airplane', x: 570, y: 380, size: 620 }],
  packed: [`${block(0, 640, '#cfdccf')}<rect x="110" y="70" width="250" height="300" fill="#bfe0ef"/><rect x="110" y="70" width="250" height="300" fill="none" stroke="#fff" stroke-width="18"/>${planks(640, '#b58a5c', '#96703f')}`, { prop: 'bed', x: 820, y: 460, size: 640 }, { prop: 'suitcase', x: 330, y: 560, size: 560 }],
  beach: [`${sky('#4fb7ec', '#d6f1fb', 470)}`, { prop: 'sun', x: 200, y: 150, size: 220 }, `${block(430, 170, '#1d8fc4')}<path d="M0 590 Q200 560 400 592 T800 590 T1200 588 L1200 640 L0 640 Z" fill="#ffffff"/><path d="M0 610 Q300 585 600 612 T1200 606 L1200 900 L0 900 Z" fill="#f2d9a0"/>
     <path d="M960 830 Q990 560 930 300" stroke="#8a5a34" stroke-width="42" fill="none"/>${[-160, -120, -60, -20, 30, 200].map((a) => `<path d="M930 300 Q1050 230 1160 330 Q1040 300 930 320 Z" fill="#2f9b4d" transform="rotate(${a} 930 305)"/>`).join('')}<circle cx="915" cy="330" r="20" fill="#6b3f1f"/><circle cx="950" cy="335" r="20" fill="#6b3f1f"/><rect x="200" y="770" width="330" height="60" rx="14" fill="#e23f7a"/><rect x="200" y="788" width="330" height="12" fill="#fff"/>`, { prop: 'umbrella', x: 400, y: 620, size: 420 }],
  camp: [`${sky('#0b1230', '#2a3a6b')}${stars}`, { prop: 'moon', x: 1010, y: 150, size: 190 }, `<polygon points="0,640 230,300 420,560 640,240 900,600 1040,430 1200,640" fill="#3d4a72"/><polygon points="640,240 580,330 640,350 690,320" fill="#e8eefb"/><polygon points="230,300 180,375 235,395 275,360" fill="#e8eefb"/>${block(620, 280, '#1f3a2c')}<polygon points="180,800 400,480 640,800" fill="#f08a35"/><polygon points="350,800 400,560 460,800" fill="#6b2f0f"/><polygon points="400,480 640,800 700,770 440,470" fill="#c4641c"/>${limb('800,810 960,780', 30, '#5b3a20')}${limb('800,780 960,812', 30, '#6b4526')}<circle cx="880" cy="720" r="190" fill="#ffb03a" opacity="0.18"/>`, { prop: 'fire', x: 880, y: 690, size: 240 }]
}

/** Every photo as a file in `folder`, by its name. */
export async function drawPhotos(folder: string): Promise<Record<string, string>> {
  mkdirSync(folder, { recursive: true })
  const props = resolve(__dirname, '..', '..', 'assets', 'app_props')
  const files: Record<string, string> = {}
  for (const [name, layers] of Object.entries(PHOTOS)) {
    const drawn = await Promise.all(
      layers.map(async (layer) => {
        if (typeof layer === 'string') return { input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">${layer}</svg>`), left: 0, top: 0 }
        const input = await sharp(join(props, `${layer.prop}.png`)).resize(layer.size, layer.size, { fit: 'inside' }).png().toBuffer()
        const { width, height } = await sharp(input).metadata()
        // sharp takes no layer that reaches over the edge.
        const [left, top] = [Math.round(layer.x - width / 2), Math.round(layer.y - height / 2)]
        const cut = { left: Math.max(0, -left), top: Math.max(0, -top) }
        const inside = { width: Math.min(width, WIDTH - left) - cut.left, height: Math.min(height, HEIGHT - top) - cut.top }
        return { input: await sharp(input).extract({ ...cut, ...inside }).toBuffer(), left: Math.max(0, left), top: Math.max(0, top) }
      })
    )
    files[name] = join(folder, `${name}.jpg`)
    await sharp({ create: { width: WIDTH, height: HEIGHT, channels: 3, background: '#ffffff' } }).composite(drawn).jpeg({ quality: 90 }).toFile(files[name])
  }
  return files
}
