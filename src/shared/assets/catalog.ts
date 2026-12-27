/**
 * The asset catalog.
 *
 * Assets are indexed by a build-time scan into a manifest, so the app never walks
 * the filesystem at startup. Entries store paths RELATIVE to an assets root, which
 * is resolved at runtime — that keeps "what assets exist" independent of "where
 * they are installed", and lets the same catalog serve dev and a packaged app.
 */

export type AssetKind = 'font' | 'sfx' | 'sticker' | 'prop' | 'title' | 'transition'

/**
 * Folder names accepted for each kind.
 *
 * Real asset libraries do not agree on naming — the same set has arrived as
 * `sfx` and `sfxx`, and as `stickers/color` and plain `color`. Matching a list
 * of aliases rather than one exact name means a library can be dropped in
 * without being reorganised first, and §summary reports what was actually
 * found so a miss is visible instead of silent.
 *
 * Here rather than in main's scan (main/assets/scan.ts reads it) because the
 * renderer asks the same question of a placed file (librarySticker.ts).
 */
export const KIND_DIRS: Record<string, string[]> = {
  font: ['fonts', 'font'],
  sfx: ['sfx', 'sfxx', 'sounds', 'audio'],
  sticker: ['stickers', 'color', 'emoji'],
  prop: ['props_3d', 'props3d', 'props'],
  title: ['titles', 'title'],
  transition: ['transitions', 'transition']
}

/** The folder under userData that holds the emoji and stickers main draws to PNG when they are placed (main/assets/place.ts). */
export const RASTER_FOLDER = 'raster'

/**
 * The folder under the app's own `assets/` that holds the props it ships
 * (APP_PROP_FILES). Deliberately NOT one of KIND_DIRS: the ordinary walk then
 * never lists it, whatever the root is, and the scan has one way to list
 * these files (main/assets/scan.ts).
 */
export const APP_PROPS_FOLDER = 'app_props'

/** Whether a font ships with the app or is expected to already exist on the OS. */
export type FontSource = 'bundled' | 'system'

export interface FontMeta {
  family: string
  source: FontSource
  /** Set when the filename itself declares a usage restriction. */
  restricted?: boolean
}

export interface SfxMeta {
  durationMs: number | null
}

/**
 * Stickers come in two shapes, and they have nothing in common but the drawer
 * they live in.
 *
 * An EMOJI is one SVG named by codepoint. A CLIP is a keyed video cut-out —
 * a colour `.mp4` beside a matte `.mp4`, recombined with `alphamerge` at render,
 * which is the same pairing `plan.ts` already uses for masks. H.264 4:2:0
 * cannot carry an alpha channel, so a single file was never an option; see
 * `docs/STICKERS.md`.
 */
export type StickerMeta = EmojiStickerMeta | ClipStickerMeta

export interface EmojiStickerMeta {
  form: 'emoji'
  /** Unicode codepoints the filename encodes, e.g. ["1F525"]. */
  codepoints: string[]
  /** The actual character, for search. */
  char: string
}

export interface ClipStickerMeta {
  form: 'clip'
  /** The matte, relative to the catalog root like `file` is. */
  matte: string
  /**
   * A cut-out still for the Library grid, relative like `file`.
   *
   * The grid draws every asset with an `<img>`, and a clip sticker is an mp4 —
   * so without this the whole drawer is blank tiles: the pack installs, the
   * catalog is right, and the user sees nothing. WebP because these are
   * photographic cut-outs, which is PNG's worst case: measured at 128px, 2.8 KB
   * against 25.6 KB.
   */
  thumb?: string
  /**
   * The pack's category, as the pack states it (`01_Telugu_Memes_and_…`).
   *
   * Kept raw rather than pre-formatted so the chip label and the tooltip are
   * both derived from one string — sheet ⑨ wants a category row, and somebody
   * with four packs installed otherwise has six hundred stickers in one
   * undifferentiated grid.
   */
  category?: string
  width: number
  height: number
  durationMs: number
  /**
   * Authored to repeat, so it fills the host clip rather than playing once.
   *
   * Decided when the pack is built, by comparing the first and last frame, so
   * the app never shows anybody a dialog about playback semantics. Stretching
   * is never offered: a 2s reaction across 30s plays at 1/15 speed, and with a
   * meme the timing is the joke.
   */
  loops: boolean
  /**
   * Muted by default when placed. 92% of the vault is at conversational
   * loudness or louder and for a talking meme the sound IS the joke, so it
   * ships — but six stickers all talking at once is not what anybody wanted.
   */
  hasAudio: boolean
}

export function isClipSticker(meta: unknown): meta is ClipStickerMeta {
  return !!meta && (meta as ClipStickerMeta).form === 'clip'
}

/**
 * A category name short enough to be a chip.
 *
 * Sheet ⑨ draws "Categories: Telugu, Hindi, trending …etc" as a row above the
 * grid, and the panel it lives in is about 280px wide. The packs are named for
 * a filesystem — `01_Telugu_Memes_and_Punchlines` — and printing those in full
 * gives ten chips that wrap to five rows and stop being a row at all.
 *
 * So: drop the sort-order prefix and any trailing year, take the first two
 * words, and never end on a conjunction — `Tech_and_Business_Titans` would
 * otherwise read "Tech and". The full name still goes in the tooltip, and into
 * `tags` so search finds the words this drops.
 */
export function stickerCategoryLabel(raw: string): string {
  const words = raw
    .replace(/^\d+[_-]/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+\d{4}(\s+\d{4})?\s*$/, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (words.length === 0) return ''
  const short = words.slice(0, 2)
  if (short.length > 1 && /^(and|&|of|the|with)$/i.test(short[1])) short.pop()
  return short.join(' ')
}

export interface TitleMeta {
  width: number
  height: number
  /** How many <text> nodes can be substituted. */
  textSlots: number
}

export interface TransitionMeta {
  /** Luma masks drive a wipe; 'builtin' entries need no file at all. */
  maskType: 'svg' | 'image'
  group: string
}

export interface CatalogEntry {
  id: string
  kind: AssetKind
  name: string
  /**
   * Path relative to the catalog root, or an absolute one for a file of the
   * app's own that is not under it: its props, and its faces.
   */
  file: string
  tags: string[]
  meta: FontMeta | SfxMeta | StickerMeta | TitleMeta | TransitionMeta | Record<string, never>
}

export interface AssetCatalog {
  version: number
  generatedAt: string
  /** Absolute path the scan ran against, recorded for provenance only. */
  scannedFrom: string
  /**
   * The folder the app's own props were listed from, or undefined when it
   * could not be named. They are listed by absolute path, so a kept catalogue
   * is thrown away once the app is somewhere else (`loadCatalog`).
   */
  appFilesFrom?: string
  entries: CatalogEntry[]
}

/**
 * 2: stickers gained a `form` discriminator and video clips.
 * 3: the app's own Noto Sans Devanagari and Noto Sans Telugu are listed from
 *    `fontsDir()` when the root does not hold them (docs/CLIPS.md §6.20), as
 *    absolute paths. A version-2 cache for the same pack root would keep a
 *    catalogue without them, and every Hindi or Telugu face would be "not in
 *    the catalog" until something forced a rescan.
 * 4: the app's own props (APP_PROP_FILES) are listed from its folder, as
 *    absolute paths, and hide a pack's picture of the same name. A version-3
 *    cache for the same root has none of them.
 * 5: sixty more of the app's own props, and words moved between the old and
 *    the new. An entry keeps the words it was listed with, so a version-4
 *    cache would hide the sixty and still bring the globe on "travel".
 * 6: Anton and Bricolage Grotesque are the app's own, listed as in 3.
 *
 * `loadCatalog` throws away a cache whose version does not match, which is the
 * point of bumping it — a catalog written before clips existed has emoji
 * entries with no `form`, and nothing downstream should have to guess.
 */
export const CATALOG_VERSION = 6

/**
 * Fonts that ship with macOS and/or Windows. These are referenced by family name
 * rather than bundled: the file is already on the machine, so shipping it adds
 * megabytes and redistributes someone else's font for no benefit.
 */
export const SYSTEM_FONT_FAMILIES = new Set([
  'Arial',
  'Arial Black',
  'Comic Sans MS',
  'Copperplate',
  'Courier New',
  'Futura',
  'Georgia',
  'Impact',
  'Tahoma',
  'Trebuchet MS',
  'Verdana'
])

/** Filenames that declare their own restriction. */
const RESTRICTED_MARKERS = [/personal[_\s-]?use/i, /\bdemo\b/i, /\btrial\b/i]

export function isRestrictedFontFile(filename: string): boolean {
  return RESTRICTED_MARKERS.some((re) => re.test(filename))
}

/**
 * Derive a display family from a font filename.
 * "BebasNeue-Regular.ttf" -> "Bebas Neue", "Arial Bold.ttf" -> "Arial"
 */
export function fontFamilyFromFilename(filename: string): string {
  const stem = filename.replace(/\.(ttf|otf|ttc|woff2?)$/i, '')
  const withoutStyle = stem
    .replace(/[-_](Regular|Bold|Black|Italic|ExtraBold|SemiBold|Light|Medium|Thin|BoldItalic)$/i, '')
    .replace(/_?PERSONAL_USE_ONLY/i, '')
    .replace(/\s+(Bold|Black|Regular|Italic|Bold Italic)$/i, '')
    .trim()

  // CamelCase to spaced words, leaving already-spaced names alone.
  return withoutStyle.includes(' ')
    ? withoutStyle
    : withoutStyle.replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim()
}

export function fontSourceFor(family: string): FontSource {
  return SYSTEM_FONT_FAMILIES.has(family) ? 'system' : 'bundled'
}

/** "1F1E6-1F1E8.svg" -> ["1F1E6", "1F1E8"] */
export function codepointsFromStickerFile(filename: string): string[] {
  const stem = filename.replace(/\.svg$/i, '')
  return stem.split(/[-_]/).filter((part) => /^[0-9A-Fa-f]{2,6}$/.test(part))
}

export function charFromCodepoints(codepoints: string[]): string {
  try {
    return String.fromCodePoint(...codepoints.map((c) => Number.parseInt(c, 16)))
  } catch {
    return ''
  }
}

/* -------------------------------------------------------------- querying */

export function entriesOfKind(catalog: AssetCatalog, kind: AssetKind): CatalogEntry[] {
  return catalog.entries.filter((e) => e.kind === kind)
}

/** Case-insensitive match across name and tags. */
export function searchCatalog(
  catalog: AssetCatalog,
  query: string,
  kind?: AssetKind
): CatalogEntry[] {
  const needle = query.trim().toLowerCase()
  const pool = kind ? entriesOfKind(catalog, kind) : catalog.entries
  if (needle === '') return pool
  return pool.filter(
    (e) =>
      e.name.toLowerCase().includes(needle) ||
      e.tags.some((t) => t.toLowerCase().includes(needle))
  )
}

export function findEntry(catalog: AssetCatalog, id: string): CatalogEntry | null {
  return catalog.entries.find((e) => e.id === id) ?? null
}

/**
 * One entry per font family — the catalog holds a file per weight.
 *
 * Deliberately a plain function rather than a store selector: a selector that
 * builds a fresh array every render makes zustand see a change every time, and
 * the component re-renders until React tears the tree down.
 */
export function fontFamilies(catalog: AssetCatalog | null): CatalogEntry[] {
  if (!catalog) return []
  const seen = new Set<string>()
  return entriesOfKind(catalog, 'font').filter((entry) => {
    const family = (entry.meta as FontMeta).family
    if (seen.has(family)) return false
    seen.add(family)
    return true
  })
}

export function searchEntries(
  catalog: AssetCatalog | null,
  query: string,
  kind?: AssetKind
): CatalogEntry[] {
  return catalog ? searchCatalog(catalog, query, kind) : []
}

/**
 * The faces the app ships in its own `assets/fonts`, committed with their OFL
 * texts: Noto Sans Devanagari and Noto Sans Telugu, so Hindi and Telugu draw
 * in the same letters on every machine (docs/CLIPS.md §6.20, D10), and Anton
 * and Bricolage Grotesque, the letters of the posters, so that one made with
 * nothing downloaded is the poster it was meant to be. The scan lists them
 * from `fontsDir()` when the catalogue's own root does not hold them
 * (main/assets/scan.ts).
 *
 * Here rather than beside `fontsDir()` because the renderer reads it too
 * (`libraryIsEmpty`), and main's module imports electron.
 */
export const APP_FONT_FILES = [
  'NotoSansDevanagari-Regular.ttf',
  'NotoSansTelugu-Regular.ttf',
  'Anton-Regular.ttf',
  'BricolageGrotesque-Bold.ttf'
] as const

/**
 * The weights a face is registered with, for `new FontFace`; undefined for all
 * but one, which are registered as weight 400 and thickened by the browser
 * when a card asks for 600 or more.
 *
 * Bricolage Grotesque's file holds every weight from 200 to 800 and calls
 * itself an extra bold, so registered like the others it is drawn at 400
 * whatever is asked and never thickened: 700 and 400 were the same ink
 * (Chromium 149, 2026-12-26), where the posters the owner approved are its 700.
 * Named from 400 and not from 200, so no card already made gets thinner: one
 * that asks for less than 400 was drawn at 400 and still is.
 */
export function faceWeights(family: string): { weight: string } | undefined {
  return family === 'Bricolage Grotesque' ? { weight: '400 800' } : undefined
}

/**
 * Whether an entry is one of the app's own faces rather than the library's:
 * a font whose file's basename is in `APP_FONT_FILES`. The file is relative
 * when the scan found it under the root and absolute when it came from the
 * app's folder, with either separator, so the name is taken by splitting on
 * both — the renderer has no `node:path`.
 */
export function isAppFont(entry: CatalogEntry): boolean {
  if (entry.kind !== 'font') return false
  const name = entry.file.split(/[\\/]/).pop() ?? ''
  return (APP_FONT_FILES as readonly string[]).includes(name)
}

/**
 * The props the app ships in its own `assets/app_props`, made for it and
 * committed, so the Props drawer and Place props work with nothing
 * downloaded.
 *
 * THE LIST ONLY GROWS. A name that has shipped is never removed or renamed: a
 * project holds the picture by its absolute path, and one that is gone is
 * offline in every project that used it. tests/packaging.test.ts holds this
 * list, the files git tracks and the files on disk to be the same names.
 */
export const APP_PROP_FILES = [
  'ai_chip.png', 'airplane.png', 'arrow.png', 'at_sign.png', 'baby_bottle.png', 'badge.png',
  'balloons.png', 'battery.png', 'bed.png', 'bell.png', 'bitcoin.png', 'bomb.png', 'book.png',
  'bouquet.png', 'brain.png', 'bread.png', 'browser.png', 'bug.png', 'burger.png', 'cake.png',
  'calendar.png', 'camera.png', 'car.png', 'cash_stack.png', 'cat.png', 'champagne.png', 'chart_down.png',
  'chart_up.png', 'chat_bubble.png', 'check.png', 'clapperboard.png', 'clock.png', 'cloud.png',
  'code.png', 'coffee_cup.png', 'coin.png', 'cooking_pot.png', 'cricket_bat.png', 'cross.png',
  'crown.png', 'cursor.png', 'database.png', 'dinner_plate.png', 'diya.png', 'dog.png', 'dollar_sign.png',
  'dress.png', 'dumbbell.png', 'email.png', 'exclamation.png', 'eyes.png', 'family.png', 'film_roll.png',
  'fire.png', 'football.png', 'game_controller.png', 'garland.png', 'gear.png', 'gem.png', 'gift.png',
  'globe.png', 'hammer.png', 'handbag.png', 'handshake.png', 'hashtag.png', 'headphones.png', 'heart.png',
  'house.png', 'hundred.png', 'ice_cream.png', 'key.png', 'lamp.png', 'laptop.png', 'lightbulb.png',
  'lightning.png', 'link.png', 'lipstick.png', 'lock.png', 'magnet.png', 'magnifying_glass.png',
  'map_pin.png', 'medal.png', 'megaphone.png', 'microphone.png', 'money_bag.png', 'moon.png',
  'music_note.png', 'necklace.png', 'neural_net.png', 'package.png', 'party_popper.png', 'pencil.png',
  'perfume.png', 'phone.png', 'photo_prints.png', 'piggy_bank.png', 'pizza.png', 'plant.png', 'play.png',
  'price_tag.png', 'question.png', 'rain_cloud.png', 'rice_bowl.png', 'ring_light.png', 'rings.png',
  'robot.png', 'rocket.png', 'scissors.png', 'shopping_bag.png', 'shopping_cart.png', 'siren.png',
  'skull.png', 'sneaker.png', 'snowflake.png', 'sofa.png', 'sparkles.png', 'star.png', 'stopwatch.png',
  'storefront.png', 'suitcase.png', 'sun.png', 'sunglasses.png', 'target.png', 'tea_glass.png',
  'teddy_bear.png', 'thumbs_down.png', 'thumbs_up.png', 'ticket.png', 'toggle.png', 'tree.png',
  'trophy.png', 'tshirt.png', 'umbrella.png', 'vr_headset.png', 'warning.png', 'water_bottle.png',
  'waving_hand.png', 'wifi.png'
] as const

/** The name of one of the app's own props. */
export type AppPropFile = (typeof APP_PROP_FILES)[number]

/**
 * The groups the Props drawer shows them in, in its order, each with its
 * pictures in theirs. Every name of APP_PROP_FILES is in exactly one
 * (tests/appProps.test.ts), so a picture added there needs a group here.
 */
export const APP_PROP_GROUPS: readonly { label: string; files: readonly AppPropFile[] }[] = [
  {
    label: 'Hype',
    files: [
      'fire.png', 'rocket.png', 'hundred.png', 'lightning.png', 'bomb.png', 'trophy.png',
      'crown.png', 'star.png', 'medal.png'
    ]
  },
  {
    label: 'Reactions',
    files: [
      'heart.png', 'thumbs_up.png', 'thumbs_down.png', 'check.png', 'cross.png', 'warning.png',
      'question.png', 'exclamation.png', 'eyes.png', 'skull.png', 'arrow.png', 'siren.png'
    ]
  },
  {
    label: 'Money',
    files: [
      'cash_stack.png', 'money_bag.png', 'coin.png', 'bitcoin.png', 'dollar_sign.png',
      'chart_up.png', 'chart_down.png', 'piggy_bank.png', 'gem.png', 'shopping_cart.png'
    ]
  },
  {
    label: 'Ideas',
    files: [
      'lightbulb.png', 'brain.png', 'target.png', 'magnet.png', 'key.png', 'lock.png',
      'magnifying_glass.png', 'gear.png'
    ]
  },
  {
    label: 'Tech',
    files: [
      'robot.png', 'ai_chip.png', 'sparkles.png', 'neural_net.png', 'chat_bubble.png', 'laptop.png',
      'code.png', 'browser.png', 'cloud.png', 'wifi.png', 'battery.png', 'cursor.png', 'globe.png',
      'link.png', 'email.png', 'hashtag.png', 'at_sign.png', 'toggle.png', 'game_controller.png',
      'headphones.png', 'vr_headset.png', 'database.png', 'bug.png'
    ]
  },
  {
    label: 'Creator',
    files: [
      'phone.png', 'camera.png', 'microphone.png', 'megaphone.png', 'bell.png', 'play.png',
      'clock.png', 'calendar.png', 'gift.png', 'badge.png',
      'clapperboard.png', 'photo_prints.png', 'film_roll.png', 'ring_light.png', 'music_note.png',
      'scissors.png', 'pencil.png', 'ticket.png'
    ]
  },
  {
    label: 'Celebrations',
    files: [
      'rings.png', 'cake.png', 'champagne.png', 'bouquet.png', 'balloons.png', 'party_popper.png'
    ]
  },
  {
    label: 'Food',
    files: [
      'coffee_cup.png', 'tea_glass.png', 'bread.png', 'pizza.png', 'burger.png', 'rice_bowl.png',
      'dinner_plate.png', 'ice_cream.png', 'water_bottle.png', 'cooking_pot.png'
    ]
  },
  {
    label: 'Style',
    files: [
      'dress.png', 'tshirt.png', 'sneaker.png', 'handbag.png', 'lipstick.png', 'perfume.png',
      'necklace.png', 'sunglasses.png'
    ]
  },
  {
    label: 'Home and shop',
    files: [
      'house.png', 'bed.png', 'sofa.png', 'lamp.png', 'storefront.png', 'shopping_bag.png',
      'package.png', 'price_tag.png', 'hammer.png'
    ]
  },
  {
    label: 'Nature',
    files: [
      'sun.png', 'moon.png', 'rain_cloud.png', 'umbrella.png', 'snowflake.png', 'plant.png',
      'tree.png', 'dog.png', 'cat.png'
    ]
  },
  {
    label: 'Life',
    files: [
      'family.png', 'waving_hand.png', 'handshake.png', 'baby_bottle.png', 'teddy_bear.png',
      'diya.png', 'garland.png', 'book.png'
    ]
  },
  {
    label: 'Travel and sport',
    files: [
      'airplane.png', 'car.png', 'suitcase.png', 'map_pin.png', 'dumbbell.png', 'football.png',
      'cricket_bat.png', 'stopwatch.png'
    ]
  }
]

/** The name of a file that sits straight inside APP_PROPS_FOLDER, or undefined. Split on both separators, as isAppFont does. */
function nameInAppProps(file: string): string | undefined {
  const parts = file.split(/[\\/]/)
  return parts.length > 1 && parts[parts.length - 2] === APP_PROPS_FOLDER ? parts[parts.length - 1] : undefined
}

/** Whether an entry is one of the props the app ships rather than the library's or the person's: a prop straight inside APP_PROPS_FOLDER. */
export function isAppProp(entry: CatalogEntry): boolean {
  return entry.kind === 'prop' && nameInAppProps(entry.file) !== undefined
}

/** The label of the group one of the app's own props is shown in, asked by its file; undefined for any other file. */
export function appPropGroup(file: string): string | undefined {
  const name = nameInAppProps(file)
  if (name === undefined) return undefined
  return APP_PROP_GROUPS.find((group) => (group.files as readonly string[]).includes(name))?.label
}

/** The heading over the props that are not the app's own: the library pack's, or a person's. */
export const OTHER_PROPS_LABEL = 'More'

/**
 * The Props drawer's pictures under their headings: the app's own in
 * APP_PROP_GROUPS's order, a group with none listed left out, and every other
 * prop last. With none of the app's own there is one part and no heading.
 */
export function groupedProps(props: readonly CatalogEntry[]): { label?: string; entries: CatalogEntry[] }[] {
  const own = new Map<string, CatalogEntry>()
  const others: CatalogEntry[] = []
  for (const entry of props) {
    const name = appPropGroup(entry.file) === undefined ? undefined : nameInAppProps(entry.file)
    if (name === undefined || own.has(name)) others.push(entry)
    else own.set(name, entry)
  }
  if (own.size === 0) return [{ entries: others }]
  return [
    ...APP_PROP_GROUPS.map(({ label, files }) => ({ label, entries: files.flatMap((file) => own.get(file) ?? []) })),
    { label: OTHER_PROPS_LABEL, entries: others }
  ].filter((group) => group.entries.length > 0)
}

/**
 * Which of the app's own props a path names, on this computer or another: the
 * entry of APP_PROP_FILES for a file straight inside a folder called
 * APP_PROPS_FOLDER, undefined for any other. The answer is the list's own
 * string, so a path made from it holds nothing a project file said.
 */
export function appPropFile(path: string): AppPropFile | undefined {
  const name = nameInAppProps(path)
  return APP_PROP_FILES.find((file) => file === name)
}

/**
 * Whether the library holds nothing the person installed — the Library's
 * "empty library IS the offer" (components/Library.tsx).
 *
 * Not `entries.length === 0`: every catalogue lists the app's own faces
 * (since D10) and its own props, pack or none, so a fresh install from CI
 * would never read as empty and the pack list would never open itself.
 */
export function libraryIsEmpty(catalog: AssetCatalog | null): boolean {
  return !(catalog?.entries ?? []).some((entry) => !isAppFont(entry) && !isAppProp(entry))
}

/**
 * ffmpeg's xfade transitions need no asset files. They are the baseline set the
 * app always has, with the luma-mask library layered on top of them.
 */
export const BUILTIN_TRANSITIONS = [
  'fade', 'fadeblack', 'fadewhite', 'dissolve',
  'wipeleft', 'wiperight', 'wipeup', 'wipedown',
  'slideleft', 'slideright', 'slideup', 'slidedown',
  'circleopen', 'circleclose', 'radial', 'smoothleft', 'smoothright',
  'pixelize', 'hlslice', 'vuslice', 'zoomin'
] as const
