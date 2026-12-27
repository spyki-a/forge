import type { AppPropFile } from './catalog'

/**
 * The sound each of the app's own props brings when it is placed
 * (edit/propSounds.ts), so that no two kinds of thing land with the same
 * whoosh. Real recordings, heard on their props one by one and approved by the
 * owner: the files are used as they are, and no other is chosen for a prop.
 * Where each comes from stands beside them, in SOURCES.txt.
 */

/** The folder under the app's own `assets/` that holds them, beside its props (APP_PROPS_FOLDER). Not one of KIND_DIRS either: the Library does not list them. */
export const APP_SOUNDS_FOLDER = 'app_sounds'

/** Each sound's length in seconds, `<name>.wav` being its file. THE LIST ONLY GROWS, for the reason APP_PROP_FILES gives. */
export const APP_SOUND_SECONDS = {
  applause: 1.415, arrow_hit: 0.272, baby_laugh: 0.65, bang_and_cheer: 1.105, book_close: 0.73, bubbles: 0.348,
  bumblebee: 1.2, buzzer: 0.445, car_horn: 0.685, cat: 0.462, chimes: 0.96, claps: 0.53, cloth: 0.38,
  coins: 0.785, counter_bell: 1.305, crunch: 0.365, dog: 0.59, explosion: 1.01, frying: 1.238, glasses: 0.788,
  hammer: 0.732, heartbeat: 0.813, horn: 0.775, kick: 0.208, knock: 0.725, lamp_switch: 0.578, leaves: 0.82,
  lock: 0.73, match: 0.68, metal_note: 0.95, motor: 0.675, mouse_click: 0.333, page_turn: 0.72, paper: 0.38,
  pencil: 1.223, phone_buzz: 1.17, plane: 1.7, rain: 1.7, scissors: 0.6, shutter: 0.287, siren: 1.015,
  spoon_in_mug: 0.91, spray: 0.47, switch: 0.372, swoosh: 0.65, thunder: 1.355, ticking: 1.08, typing: 0.885,
  water: 1.08, wood_clap: 0.5, wrapping_paper: 0.922, zip: 0.74
} as const

export type AppSound = keyof typeof APP_SOUND_SECONDS

type PropName = AppPropFile extends `${infer Name}.png` ? Name : never

/** In the order the Props drawer shows them. A new prop does not compile without its sound. */
export const PROP_SOUNDS: Readonly<Record<PropName, AppSound>> = {
  fire: 'match', rocket: 'swoosh', hundred: 'applause', lightning: 'thunder', bomb: 'explosion',
  trophy: 'applause', crown: 'chimes', star: 'chimes', medal: 'applause',
  heart: 'heartbeat', thumbs_up: 'claps', thumbs_down: 'buzzer', check: 'counter_bell', cross: 'buzzer',
  warning: 'siren', question: 'metal_note', exclamation: 'horn', eyes: 'bubbles', skull: 'thunder',
  arrow: 'arrow_hit', siren: 'siren',
  cash_stack: 'page_turn', money_bag: 'coins', coin: 'coins', bitcoin: 'coins', dollar_sign: 'coins',
  chart_up: 'pencil', chart_down: 'pencil', piggy_bank: 'coins', gem: 'chimes', shopping_cart: 'counter_bell',
  lightbulb: 'lamp_switch', brain: 'metal_note', target: 'arrow_hit', magnet: 'lock', key: 'lock',
  lock: 'lock', magnifying_glass: 'bubbles', gear: 'motor',
  robot: 'motor', ai_chip: 'motor', sparkles: 'chimes', neural_net: 'chimes', chat_bubble: 'bubbles',
  laptop: 'typing', code: 'typing', browser: 'mouse_click', cloud: 'bubbles', wifi: 'metal_note',
  battery: 'switch', cursor: 'mouse_click', globe: 'bubbles', link: 'mouse_click', email: 'page_turn',
  hashtag: 'typing', at_sign: 'typing', toggle: 'mouse_click', game_controller: 'mouse_click',
  headphones: 'metal_note', vr_headset: 'motor', database: 'typing', bug: 'bumblebee',
  phone: 'phone_buzz', camera: 'shutter', microphone: 'switch', megaphone: 'horn', bell: 'counter_bell',
  play: 'mouse_click', clock: 'ticking', calendar: 'page_turn', gift: 'wrapping_paper', badge: 'chimes',
  clapperboard: 'wood_clap', photo_prints: 'paper', film_roll: 'shutter', ring_light: 'lamp_switch',
  music_note: 'metal_note', scissors: 'scissors', pencil: 'pencil', ticket: 'paper',
  rings: 'coins', cake: 'applause', champagne: 'glasses', bouquet: 'leaves', balloons: 'bubbles',
  party_popper: 'bang_and_cheer',
  coffee_cup: 'spoon_in_mug', tea_glass: 'spoon_in_mug', bread: 'crunch', pizza: 'crunch', burger: 'crunch',
  rice_bowl: 'spoon_in_mug', dinner_plate: 'spoon_in_mug', ice_cream: 'spoon_in_mug', water_bottle: 'water',
  cooking_pot: 'frying',
  dress: 'cloth', tshirt: 'cloth', sneaker: 'kick', handbag: 'zip', lipstick: 'switch', perfume: 'spray',
  necklace: 'coins', sunglasses: 'switch',
  house: 'knock', bed: 'cloth', sofa: 'cloth', lamp: 'lamp_switch', storefront: 'counter_bell',
  shopping_bag: 'paper', package: 'wrapping_paper', price_tag: 'paper', hammer: 'hammer',
  sun: 'chimes', moon: 'chimes', rain_cloud: 'rain', umbrella: 'rain', snowflake: 'chimes', plant: 'leaves',
  tree: 'leaves', dog: 'dog', cat: 'cat',
  family: 'baby_laugh', waving_hand: 'claps', handshake: 'claps', baby_bottle: 'baby_laugh',
  teddy_bear: 'baby_laugh', diya: 'match', garland: 'leaves', book: 'book_close',
  airplane: 'plane', car: 'car_horn', suitcase: 'zip', map_pin: 'arrow_hit', dumbbell: 'book_close',
  football: 'kick', cricket_bat: 'wood_clap', stopwatch: 'ticking'
}

/** The sound of one of the app's own props. */
export const soundOfProp = (file: AppPropFile): AppSound => PROP_SOUNDS[file.slice(0, -'.png'.length) as PropName]

/**
 * Which of these sounds a path names, on this computer or another: the file's
 * name from the list above for one straight inside a folder called
 * APP_SOUNDS_FOLDER, undefined for any other. As appPropFile (catalog.ts), the
 * answer holds nothing a project file said.
 */
export function appSoundFile(path: string): `${AppSound}.wav` | undefined {
  const [folder, name] = path.split(/[\\/]/).slice(-2)
  const sound = (Object.keys(APP_SOUND_SECONDS) as AppSound[]).find((s) => `${s}.wav` === name)
  return folder === APP_SOUNDS_FOLDER && sound ? `${sound}.wav` : undefined
}
