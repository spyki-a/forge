import { BIG_FACES, SMALL_FACE, measureWith } from '@shared/posters/letters'
import type { Box } from '@shared/posters/setWords'
import { bigOf } from '@shared/posters/inputs'
import { surelySaid } from '@shared/posters/gets'
import { faceOf, labelPlaces } from '@shared/posters/label'
import { LABELS } from '@shared/posters/layouts'
import { FIRST_LOOK } from '@shared/posters/looks'
import { fillPicks, offersFor, placeRow, type PosterSetting, type RowPoster } from '@shared/posters/pick'
import { placePoster, type KnownPicture, type PlacedPoster, type PrintWant } from '@shared/posters/place'
import type { BigWords, Gets, PosterLook, PosterPicture, TalkPick } from '@shared/posters/types'
import type { MediaAsset } from '@shared/timeline'
import { useCatalog } from '../catalog'
import type { PersonFinderState } from '../personFinder'
import { useEditor } from '../store'
import { NO_ROOM, pausesCut, type TalkAt, type TalkFile, type TalkLabel, type TalkPausesSeen, type TalkPlace, type TalkRow, type TalkState } from '../talk'
import { harnessCutouts } from './cutoutsStub'

/**
 * "My video" of the Narration tile in each of its states, with no video of
 * anybody, no AI helper and no file: a talk that was made up, somebody drawn
 * who says it, and the app's own designs, letters and dots over them. The
 * getters answer from here and the presses change it, so the page can be walked
 * as well as looked at; nothing is laid on the timeline.
 */

/** A baker of wedding cakes. What the line gets, its words, the big ones, a picture of the app's own, whether they are in the poster, the places of words that may be misheard, and whether it gets nothing for them alone. */
const TALK: readonly { gets: Gets; text: string; big?: string; prop?: string; me?: true; unsure?: number[]; held?: true }[] = [
  { gets: 'poster', text: 'Stop choosing your wedding cake from a photo', big: 'wedding cake', me: true },
  { gets: 'label', text: 'I have baked for weddings for nine years', big: 'nine years', prop: 'cake' },
  { gets: 'nothing', text: 'and most couples start in the wrong place' },
  { gets: 'label', text: 'They show me a picture on a phone', big: 'phone', prop: 'phone' },
  { gets: 'nothing', text: 'and then they ask what it costs' },
  { gets: 'nothing', text: 'So here is what I ask them instead' },
  { gets: 'poster', text: 'First, how many people are comming?', big: 'how many', me: true, unsure: [5] },
  { gets: 'label', text: 'A cake for sixty is not a cake for two hundred', big: 'sixty' },
  { gets: 'poster', text: 'Second, where will it stand?', big: 'where' },
  { gets: 'label', text: 'Outside in July the ganash melts', big: 'July', prop: 'sun', unsure: [4] },
  { gets: 'nothing', text: 'I have seen one slide off the tabel', unsure: [7], held: true },
  { gets: 'poster', text: 'Third, who is cutting it?', big: 'who', me: true },
  { gets: 'nothing', text: 'because somebody has to' },
  { gets: 'nothing', text: 'and it is never the couple' },
  { gets: 'nothing', text: 'Now, about the price' },
  { gets: 'poster', text: 'A good cake is about 6 euros a slice', big: '6 euros' },
  { gets: 'nothing', text: 'That sounds like a lot' },
  { gets: 'label', text: 'but it is two days of my work', big: 'two days', prop: 'clock' },
  { gets: 'nothing', text: 'and real butter is not cheap' },
  { gets: 'poster', text: 'But you do not need five leyers', big: 'five leyers', me: true, unsure: [6] },
  { gets: 'nothing', text: 'One real one and four of foam look the same' },
  { gets: 'poster', text: 'Taste it before you book', big: 'taste it', me: true },
  { gets: 'label', text: 'and ask what happens if it rains', big: 'rains', prop: 'umbrella' },
  { gets: 'poster', text: 'A good baker has an answer', big: 'answer' },
  { gets: 'nothing', text: 'That is all I wanted to say' },
  { gets: 'poster', text: 'Save this for the day you need it', big: 'save this', me: true }
]
const LINE_SECONDS = 3.6
const FILM = 'talk-film'

function placeOf(text: string, big: string | undefined): BigWords | undefined {
  if (!big) return undefined
  const plain = (words: string): string[] => words.toLowerCase().replace(/[^a-z0-9 ]/g, '').split(' ')
  const [words, want] = [plain(text), plain(big)]
  const from = words.findIndex((_, i) => want.every((word, k) => words[i + k] === word))
  return from < 0 ? undefined : { from, count: want.length as BigWords['count'] }
}

/* ------------------------------------------------------- somebody who talks */

/** The size a frame of theirs is drawn at: the video's own shape. */
function sizeOf({ width, height }: { width: number; height: number }): { width: number; height: number } {
  const k = 540 / Math.min(width, height)
  return { width: Math.round((width * k) / 2) * 2, height: Math.round((height * k) / 2) * 2 }
}
/** Half a head's height, where the stand-in for the finder looks for one (cutoutsStub.ts `person`). */
const headOf = (width: number, height: number): number => 0.2 * Math.min(width, height)
/** Of the picture, for where a label may stand. */
const HEAD = (width: number, height: number): { x: number; y: number; width: number; height: number } => {
  const r = headOf(width, height)
  return { x: 0.5 - (0.78 * r) / width, y: 0.38 - r / height, width: (1.56 * r) / width, height: (2 * r) / height }
}

/** They speak: `at` in seconds moves the mouth, the brows and the eyes. */
function drawTalker(ctx: CanvasRenderingContext2D, width: number, height: number, at: number): void {
  const r = headOf(width, height)
  const [cx, cy] = [width / 2, 0.38 * height]
  const wall = ctx.createLinearGradient(0, 0, 0, height)
  wall.addColorStop(0, '#dfe3e2')
  wall.addColorStop(1, '#b4bcbd')
  ctx.fillStyle = wall
  ctx.fillRect(0, 0, width, height)
  // A window with a sill, and a plant.
  ctx.fillStyle = '#f4f7f6'
  ctx.fillRect(width * 0.7, height * 0.1, width * 0.22, height * 0.3)
  ctx.fillStyle = '#a3abac'
  ctx.fillRect(width * 0.68, height * 0.4, width * 0.26, height * 0.012)
  ctx.fillStyle = '#6f8a6b'
  for (const [x, y] of [[0.13, 0.34], [0.09, 0.38], [0.17, 0.39]]) {
    ctx.beginPath()
    ctx.ellipse(width * x, height * y, r * 0.26, r * 0.5, (x - 0.13) * 9, 0, 7)
    ctx.fill()
  }
  // Shoulders in a denim shirt, the apron over it.
  ctx.fillStyle = '#4f6b8c'
  ctx.beginPath()
  ctx.ellipse(cx, cy + 3.4 * r, 2.1 * r, 2.2 * r, 0, 0, 7)
  ctx.rect(cx - 2.1 * r, cy + 3.4 * r, 4.2 * r, height)
  ctx.fill()
  ctx.fillStyle = '#e9e2d3'
  ctx.beginPath()
  ctx.roundRect(cx - 0.95 * r, cy + 2.15 * r, 1.9 * r, height, r * 0.16)
  ctx.fill()
  ctx.fillStyle = '#b8876a'
  ctx.fillRect(cx - 0.36 * r, cy + 0.6 * r, 0.72 * r, 0.9 * r)
  ctx.fillStyle = '#cd9c7e'
  ctx.beginPath()
  ctx.ellipse(cx, cy, 0.72 * r, 0.94 * r, 0, 0, 7)
  ctx.fill()
  ctx.fillStyle = '#33261f'
  ctx.beginPath()
  ctx.ellipse(cx, cy - 0.28 * r, 0.78 * r, 0.72 * r, 0, Math.PI, 0)
  ctx.bezierCurveTo(cx + 0.7 * r, cy + 0.3 * r, cx + 0.62 * r, cy - 0.5 * r, cx - 0.1 * r, cy - 0.52 * r)
  ctx.bezierCurveTo(cx - 0.6 * r, cy - 0.5 * r, cx - 0.62 * r, cy + 0.3 * r, cx - 0.78 * r, cy - 0.28 * r)
  ctx.fill()
  const brow = Math.sin(at * 2.1) * 0.03
  ctx.strokeStyle = '#33261f'
  ctx.lineWidth = r * 0.055
  ctx.lineCap = 'round'
  for (const side of [-1, 1]) {
    ctx.beginPath()
    ctx.moveTo(cx + side * 0.16 * r, cy - (0.17 + brow) * r)
    ctx.quadraticCurveTo(cx + side * 0.29 * r, cy - (0.25 + brow) * r, cx + side * 0.42 * r, cy - (0.16 + brow) * r)
    ctx.stroke()
    ctx.fillStyle = '#2a1f1a'
    ctx.beginPath()
    ctx.ellipse(cx + side * 0.29 * r, cy - 0.02 * r, 0.058 * r, 0.075 * r, 0, 0, 7)
    ctx.fill()
  }
  const open = 0.03 + 0.1 * Math.abs(Math.sin(at * 9.3) * Math.cos(at * 3.7))
  ctx.fillStyle = '#7b3a33'
  ctx.beginPath()
  ctx.ellipse(cx, cy + 0.47 * r, 0.2 * r, open * r, 0, 0, 7)
  ctx.fill()
}

const drawing = (width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return [canvas, canvas.getContext('2d')!]
}

/** Each shape once for as long as the page is open: a recording takes as long as it is. */
const films = new Map<string, Promise<string>>()
/** A second of them, by the page's own clock. The asset says it is the whole talk: past its end a video stays on its last picture. */
const filmOf = (width: number, height: number): Promise<string> => {
  const key = `${width}x${height}`
  const had = films.get(key)
  if (had) return had
  const made = (async () => {
    const [canvas, ctx] = drawing(width, height)
    drawTalker(ctx, width, height, 0)
    const type = ['video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t))
    const recorder = new MediaRecorder(canvas.captureStream(30), type ? { mimeType: type } : undefined)
    const chunks: BlobPart[] = []
    recorder.ondataavailable = (e) => chunks.push(e.data)
    const done = new Promise((resolve) => (recorder.onstop = resolve))
    recorder.start()
    for (let at = 0; at < 30; at++) {
      drawTalker(ctx, width, height, at / 30)
      await new Promise((resolve) => requestAnimationFrame(resolve))
    }
    recorder.stop()
    await done
    return URL.createObjectURL(new Blob(chunks, { type: 'video/webm' }))
  })()
  films.set(key, made)
  return made
}
const stills = new Map<string, string>()
/** Them while a line is said, of six that are not alike. */
async function stillOf(width: number, height: number, line: number): Promise<string> {
  const key = `${width}x${height}x${line % 6}`
  const had = stills.get(key)
  if (had) return had
  const [canvas, ctx] = drawing(width, height)
  drawTalker(ctx, width, height, (line % 6) * 0.37)
  const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/png'))
  const url = URL.createObjectURL(blob)
  stills.set(key, url)
  // Cut out before, or the stand-in would ask for a finder this page has not.
  harnessCutouts.mattes.add(url)
  return url
}

/** A video of theirs in the project, `seconds` long as it says. */
export async function talkFilm(id: string, name: string, seconds: number, canvas: { width: number; height: number }): Promise<MediaAsset> {
  const { width, height } = sizeOf(canvas)
  const { fps } = useEditor.getState().project.settings
  const path = await filmOf(width, height)
  // What is found in a photo is found in it too, before the videos have a finder of their own.
  harnessCutouts.mattes.add(path)
  return { id, name, path, kind: 'video', width, height, fps: 30, durationFrames: Math.round(seconds * fps), hasVideo: true, hasAudio: true, size: 1000 }
}

/* ---------------------------------------------------------------- the talk */

export interface TalkFace {
  at: TalkAt
  /** How often the talk is said, for a long one. Unset with 'ready': once. */
  times?: number
  files?: { name: string; seconds: number; on?: boolean }[]
  /** Filmed upright, in the wide project of the page. */
  upright?: true
  stands?: true
  /** What the page has besides, by the names of the store. */
  more?: Partial<Pick<TalkState, 'talkShare' | 'talkFinding' | 'talkWork'> & Pick<PersonFinderState, 'personModel' | 'personFetch' | 'personFailed'>>
  quiet?: true
  nobody?: true
  pauses?: TalkPausesSeen
  problem?: string
  said?: string
}

/** The person finder, here and not here. */
export const FINDER = { here: { present: true, bytes: 249_537 }, not: { present: false, bytes: 249_537 } } as const

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

/**
 * Puts the page into a state, once the app's own catalogue is there. What comes
 * back brings the store's own ways back, and waits for the rows' pictures.
 */
export async function setTalk({ at, times = 1, files = [{ name: 'IMG_4127.MOV', seconds: 0 }], upright, stands, more = {}, quiet, nobody, pauses = { at: 'none' }, problem, said }: TalkFace): Promise<{ ready: () => Promise<void>; undo: () => void }> {
  const { getState, setState } = useEditor
  const before = getState()
  const { settings } = before.project
  const { fps } = settings
  const canvas = { width: settings.width, height: settings.height }
  const frame = sizeOf(settings)
  const seconds = TALK.length * times * LINE_SECONDS + 2
  const own = await Promise.all(files.map((file, i) => talkFilm(i === 0 ? FILM : `${FILM}-${i}`, file.name, file.seconds || seconds, upright ? { width: settings.height, height: settings.width } : settings)))
  if (at !== 'no-video') {
    getState().update((p) => ({ ...p, assets: [...p.assets, ...own] }))
    if (at !== 'pick') getState().addAssetToTimeline(FILM)
    if (at === 'missing') getState().update((p) => ({ ...p, assets: p.assets.map((a) => (a.id === FILM ? { ...a, offline: true } : a)) }))
    // Laid, it is selected, and the Trimmer dock would take half of the column.
    getState().select(null)
  }

  let look: PosterLook = FIRST_LOOK
  let state = at
  const ask = document.createElement('canvas').getContext('2d')!
  await Promise.all([BIG_FACES.capitals.font, SMALL_FACE.font].map((font) => useCatalog.getState().ensureFont(font)))
  const measure = measureWith(ask)
  const facts = new Map<string, KnownPicture['facts'] | 'gone'>()
  const prints = new Map<string, string>()
  const pathOf = (picture: PosterPicture, line: number): string | null =>
    'prop' in picture ? before.posterPicturePath(picture) : picture.asset.startsWith(FILM) ? (stills.get(`${frame.width}x${frame.height}x${line % 6}`) ?? null) : before.posterPicturePath(picture)
  const setting = (line: number): PosterSetting => ({
    look, canvas, measure, photos: [],
    known: (picture) => {
      const path = pathOf(picture, line)
      const got = path ? facts.get(path) : 'gone'
      return got === undefined ? null : got === 'gone' ? 'gone' : { picture, facts: got, clear: 'prop' in picture }
    }
  })
  await Promise.all(Array.from({ length: 6 }, (_, i) => stillOf(frame.width, frame.height, i)))
  /** What the pictures are, for those that are not known yet. */
  const find = async (all: readonly { pick: TalkPick; line: number }[]): Promise<void> => {
    const paths = [...new Set(all.flatMap(({ pick, line }) => (pick.pictures ?? []).flatMap((p) => pathOf(p, line) ?? [])))].filter((path) => !facts.has(path))
    if (paths.length === 0) return
    for (const one of await window.forge.findCutouts({ id: 'talk-states', for: 'talk-states', pictures: paths })) facts.set(one.path, 'facts' in one ? one.facts : 'gone')
  }

  let rows: TalkRow[] = []
  if (at === 'ready') {
    rows = Array.from({ length: times }, () => TALK).flat().map(({ gets, text, big, prop, me, unsure = [], held }, i): TalkRow => {
      const from = 0.6 + i * LINE_SECONDS
      // As the rule has it, 30 posters is the most; the rest of a long talk is bare.
      const has = i < TALK.length || (i % 11 === 0 && gets !== 'nothing') ? gets : 'nothing'
      const pictures: PosterPicture[] | undefined = me ? [{ asset: FILM, from }] : prop ? [{ prop }] : gets === 'poster' ? undefined : []
      const placed = placeOf(text, big)
      return {
        pick: { id: `talk-${i}`, said: { asset: FILM, from: from * 1000, to: (from + 3) * 1000 }, gets: has, ...(placed ? { big: placed } : {}), ...(pictures ? { pictures } : {}), ...(held && has === 'nothing' ? { held } : {}) },
        text, shows: surelySaid(text, new Set(unsure)) ?? text, gets: has, from: Math.round(from * fps), to: Math.round((from + 3) * fps), asset: FILM, at: from + 1, unsure
      }
    })
    await find(rows.map(({ pick }, line) => ({ pick, line })))
    fill()
  }
  /** The designs of the lines that have none. */
  function fill(): void {
    const posters = rows.flatMap((row, i) => (row.gets === 'poster' ? [i] : []))
    const got = fillPicks(posters.map((i) => rows[i].shows), posters.map((i) => rows[i].pick), setting(0)) as TalkPick[]
    const next = new Map(posters.map((i, k) => [i, got[k]]))
    rows = rows.map((row, i) => (next.has(i) && next.get(i) !== row.pick ? { ...row, pick: next.get(i)! } : row))
  }

  /** Each answer once for as long as the line and the look are the same: the page asks in a selector. */
  const kept = new Map<string, { of: unknown[]; is: unknown }>()
  let known = 0
  function keep<T>(name: string, id: string, make: (row: TalkRow, line: number) => T): T {
    const line = rows.findIndex((r) => r.pick.id === id)
    const of = [rows[line], look, known]
    const had = kept.get(`${name}:${id}`)
    if (had && had.of.every((v, i) => v === of[i])) return had.is as T
    const is = make(rows[line], line)
    kept.set(`${name}:${id}`, { of, is })
    return is
  }
  const unit = HEAD(frame.width, frame.height)
  const seen = faceOf(unit)
  const face: Box = { x: seen.x * canvas.width, y: seen.y * canvas.height, w: seen.width * canvas.width, h: seen.height * canvas.height }
  const labelAt = (row: TalkRow, line: number, design: string): PlacedPoster | null => {
    const big = bigOf(row.shows, row.pick)
    const pictures = (row.pick.pictures ?? []).flatMap((p) => ('prop' in p ? [setting(line).known(p)] : [])).filter((p): p is KnownPicture => p !== null && p !== 'gone')
    const got = big ? placePoster({ line: row.shows, big, design, pictures, look, canvas, measure }) : null
    return got?.ok ? got.poster : null
  }
  const freeOf = (id: string): string[] => keep('free', id, (row, line) => labelPlaces((design) => labelAt(row, line, design)?.parts ?? null, [face], canvas.height).map((p) => p.design))
  const talkLabel = (id: string): TalkLabel =>
    keep('label', id, (row, line) => {
      const design = row.pick.design && freeOf(id).includes(row.pick.design) ? row.pick.design : freeOf(id)[0]
      const placed = design ? labelAt(row, line, design) : null
      return placed ? { ok: true, design, parts: placed.parts.filter((p) => !p.prop || !touches(p.box, face)) } : { ok: false, why: NO_ROOM }
    })
  const talkPoster = (id: string): RowPoster => keep('poster', id, (row, line) => placeRow(row.shows, row.pick, setting(line)))
  const talkIn = (id: string, design: string): RowPoster => keep(`in:${design}`, id, (row, line) => placeRow(row.shows, row.pick, setting(line), design))

  /** The small prints of what is on the page, and of the designs of the row that is open. */
  const wants = (): { want: PrintWant; line: number }[] => {
    const open = getState().talkOpen
    return rows.flatMap((row, line) => {
      if (row.gets !== 'poster') return []
      const all = [talkPoster(row.pick.id), ...(row.pick.id === open ? getState().talkOffers(open).filter((o) => o.ok).map((o) => talkIn(open, o.design)) : [])]
      return all.flatMap((got) => (got.ok ? got.poster.prints.filter((want) => !prints.has(want.key)).map((want) => ({ want, line })) : []))
    })
  }
  let working: Promise<void> | null = null
  async function work(): Promise<void> {
    await find(rows.map(({ pick }, line) => ({ pick, line })))
    known++
    for (let all = wants(); all.length > 0 && !undone; all = wants()) {
      const some = [...new Map(all.map((one) => [one.want.key, one])).values()].slice(0, 6)
      const asks = some.map(({ want, line }) => {
        const k = Math.min(1, 360 / want.side)
        return { picture: pathOf(want.picture, line)!, cut: want.cut, box: want.box, look: want.look, shown: want.shown * k, side: want.side * k }
      })
      const made = await window.forge.printCutouts({ id: 'talk-states', for: 'talk-states', prints: asks })
      some.forEach(({ want }, i) => prints.set(want.key, 'path' in made[i] ? (made[i] as { path: string }).path : ''))
      if (!undone) news()
    }
    if (!undone) news()
  }
  const soon = (): void => {
    working = (working ?? Promise.resolve()).then(work).catch(() => undefined)
  }
  let undone = false
  const news = (): void => setState((s) => ({ talkNews: s.talkNews + 1 }))
  const change = (id: string, patch: (row: TalkRow) => TalkRow): void => {
    rows = rows.map((row) => (row.pick.id === id ? patch(row) : row))
    note = null
    fill()
    news()
    soon()
  }
  const picked = (id: string, patch: Partial<TalkPick>, drop: (keyof TalkPick)[] = []): void =>
    change(id, (row) => {
      const pick = { ...row.pick, ...patch }
      for (const key of drop) delete pick[key]
      return { ...row, pick }
    })

  let shown: TalkFile[] = own.map((a, i): TalkFile => ({ asset: a.id, name: a.name, path: a.path, seconds: files[i].seconds || seconds, on: files[i].on ?? true }))
  let off = quiet === true
  let laid = stands === true
  let paused = pauses
  let note = said ?? null
  let plan: { of: unknown[]; is: ReturnType<TalkState['talkPlan']> } | null = null
  let doubts: { rows: readonly TalkRow[]; all: boolean; lines: string[] } | null = null
  const count = (gets: Gets): number => rows.filter((r) => r.gets === gets).length
  const to = (next: TalkAt): void => {
    state = next
    news()
  }
  const mine: Partial<TalkState & PersonFinderState> = {
    talkShare: null, talkFinding: null, talkWork: null, talkOpen: null, talkNews: before.talkNews + 1, personModel: FINDER.here, personFetch: null, personFailed: false, ...more,
    talkAt: () => state,
    talkFiles: () => shown,
    talkLines: () => rows,
    talkLook: () => look,
    talkPlan: () => {
      const of = [rows, laid]
      if (!plan || plan.of.some((v, i) => v !== of[i])) plan = { of, is: { posters: count('poster'), labels: count('label'), problem: problem ?? null, notes: [], stands: laid } }
      return plan.is
    },
    talkSaid: () => note,
    talkQuiet: () => off,
    talkNobody: () => nobody === true,
    talkHere: () => rows.find((r) => getState().playhead >= r.from && getState().playhead < r.to)?.pick.id ?? null,
    talkDoubted: () => {
      const all = getState().project.captions.enabled
      if (doubts?.rows !== rows || doubts.all !== all) doubts = { rows, all, lines: rows.flatMap((r) => (r.unsure.length > 0 && (all || r.gets !== 'nothing' || r.pick.held) ? [r.pick.id] : [])) }
      return doubts.lines
    },
    talkPoster, talkLabel, talkIn,
    talkPlaces: (id) => keep('places', id, (row, line) => LABELS.flatMap(({ id: label, name }): TalkPlace[] => (labelAt(row, line, `${label}.0`) ? [{ design: `${label}.0`, name, free: freeOf(id).includes(`${label}.0`) }] : []))),
    talkOffers: (id) => keep('offers', id, (row, line) => offersFor(row.shows, row.pick, setting(line))),
    talkStill: (id) => stills.get(`${frame.width}x${frame.height}x${rows.findIndex((r) => r.pick.id === id) % 6}`) ?? null,
    talkStanding: () => null,
    talkPauses: () => paused,
    cutPauses: () => {
      if (paused.at === 'found') note = pausesCut(paused.count, paused.seconds, 0)
      paused = { at: 'none' }
      news()
    },
    refreshTalk: () => undefined,
    addTalkVideo: async () => to('unheard'),
    useTalkFile: () => to('unheard'),
    setTalkFile: (asset, on) => {
      shown = shown.map((file) => (file.asset === asset ? { ...file, on } : file))
      news()
    },
    turnTalkSoundOn: () => {
      off = false
      news()
    },
    stopHearing: () => to(rows.length > 0 ? 'ready' : 'unheard'),
    setGets: (id, gets) => change(id, (row) => ({ ...row, gets, shows: row.text, pick: { ...row.pick, gets, getsOwn: true, held: undefined, design: undefined } })),
    setTalkWords: (id, words) => change(id, (row) => ({ ...row, text: words, shows: words, unsure: [], pick: { ...row.pick, words, held: undefined, big: undefined } })),
    setTalkBig: (id, big) => picked(id, { big }),
    setTalkPictures: (id, pictures) => picked(id, { pictures }, rows.find((r) => r.pick.id === id)?.gets === 'poster' ? ['design'] : []),
    setTalkDesign: (id, design) => (design === null ? picked(id, {}, ['design']) : picked(id, { design })),
    setTalkLook: (patch) => {
      look = { ...look, ...patch }
      news()
      soon()
    },
    openTalkRow: (line) => {
      setState({ talkOpen: line })
      soon()
    },
    goToTalkLine: (id) => getState().setPlayhead(rows.find((r) => r.pick.id === id)?.from ?? 0),
    buildTalk: async () => {
      const all = count('poster')
      for (let i = 0; i < all && (i === 0 || getState().talkWork); i++) {
        setState({ talkWork: { line: `Printing moving picture ${i + 1} of ${all}`, at: i, of: all } })
        await wait(400)
      }
      if (!getState().talkWork) return
      laid = true
      note = `${all} posters and ${count('label')} labels placed over your video, as ordinary clips.`
      setState({ talkWork: null })
      news()
    },
    cancelTalk: () => setState({ talkWork: null }),
    clearTalk: () => {
      laid = false
      note = null
      news()
    },
    posterPrint: (want: PrintWant) => prints.get(want.key) || before.posterPrint(want)
  } as Partial<TalkState & PersonFinderState>
  const were = Object.fromEntries(Object.keys(mine).map((key) => [key, before[key as keyof typeof before]]))
  setState(mine)
  soon()
  return {
    ready: async () => {
      for (let was: unknown = null; was !== working; ) {
        was = working
        await working
      }
    },
    undo: () => {
      undone = true
      setState(were)
    }
  }
}

const touches = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
