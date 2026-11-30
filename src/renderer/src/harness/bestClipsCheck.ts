/**
 * Best clips, pressed through on the page (docs/CLIPS.md §7.7's cards half,
 * after M0's clipItCheck.ts). Since the clip maker's layout (piece 2) its
 * choices are in the URL tile and its cards in the fold-out panel's Clips
 * tab beside the picture: the check chooses the length in the tile's
 * "Duration" list, presses Analyse there, and reads and presses the cards in
 * the tab, which Analyse opens (each pressed case fails if it did not).
 *
 *   await window.__forgeBestClipsCheck()   → { ok, cases: [{ name, ok, saw }], ms }
 *
 * It never throws: a case that could not go on says so in its own `saw` and
 * fails. Run it in the FRONTED tab on a freshly loaded page (React's updates
 * are waited for with animation frames, which a background tab never runs).
 *
 * THE CARDS HALF. Every case of `BEST_CLIPS_STUB_CASES` (bestClipsStub.ts,
 * run A's rules 1 to 26 that a page can show): the case's made-up words put
 * in the URL tile as the link's transcript, its length PRESSED (unfolding the
 * length list and pressing the choice), Analyse PRESSED, and the cards read
 * off the screen — title, why,
 * range, word count, "Picked by …", note, and the notes under the cards. The
 * model is the harness's stub put in place of the bridge's
 * `directorStatus`/`directorComplete` (no model: the bridge's own status, as
 * the page has it), so what is under test is the app's own path: the store's
 * Analyse, `bestClipsAskOver`, `askStructured`, `bestClips`, the panel. Each
 * case also holds the screen to the store's result (`seenOf`), and the
 * throwing model's address and key to the WHOLE page's text and every notice.
 *
 * One case is not pressed: a model that never answers, against Analyse's own
 * three-minute deadline (BEST_CLIPS_TIMEOUT_MS). There `bestClips` is called
 * with a 300 ms timeout, its result written to the store as Analyse writes
 * it, the panel opened on Clips through the store, and the tab read (run A's note: the real deadline takes 3 minutes).
 *
 * THE CLIP IT HALF, on the bridge's twelve-row talk with no model, through
 * the bridge's recorded downloads (bridge.ts `harnessIngests`); a download
 * lands when the check collects it, through a `collectIngest` stood in for
 * main's that hands back an offline asset (the preview draws "Media offline"
 * and loads nothing):
 *   - the empty timeline: Clip it on a card → this project 9:16, one exact
 *     download of exactly the card's range, the card's lines;
 *   - landed without the AI helper: the crop centred, said; captions, off
 *     before, turned on; graphics run, its line counting what is there;
 *   - landed with the helper and the face finder (the bridge's reframe stub):
 *     followed, captions kept off the faces, graphics after; and §12.1's
 *     order watched both ways — graphics never running while a reframe
 *     analysis is pending, and no analysis appearing while graphics runs;
 *   - landed with the helper but no face finder on disk: the line names it
 *     and nothing fetches it (no progress, the stub's file still absent, no
 *     analysis asked); captions and graphics still run;
 *   - each landed case counts the undo steps PER STEP, read at the moment
 *     each line ends: the landing one, the follow one when it landed a
 *     track, captions exactly one (each landed case first turns the empty
 *     project's captions OFF, since a new project's are on already and step 4
 *     would otherwise change nothing to see), graphics none or one;
 *   - a timeline with a 16:9 edit: the question on the card, Not now, then
 *     "Add it to this project" (aspect and every existing crop unchanged);
 *   - unsaved work: "Start a new 9:16 project for this clip" saves first
 *     (the bridge's Save, answered), then a new 9:16 project and the
 *     download;
 *   - M0's Clip download from picked rows (captions off first): one undo step
 *     on landing and no step after it — no follow, captions still off, no
 *     graphics, no record;
 *   - the row's Size, PRESSED: 1:1 chosen in its list, Clip it on an empty
 *     16:9 timeline → this project 1:1, the card's shape line "this project
 *     set to 1:1."; a second card while the first downloads → no question
 *     (the project is already 1:1), "already 1:1.";
 *   - the row's How many, PRESSED, on the stub's nine-minute talk with the
 *     "good" stub model: 4 from the list → the request asks exactly 4
 *     (its schema's minItems), the store keeps 4, four model cards on
 *     screen; then Custom, "11" typed and Enter → refused in place with the
 *     range said, the count still 4 and the cards kept; "5" then Escape →
 *     thrown away (count 4, cards kept, list folded, keyboard on the chip);
 *     then Custom again, "7" and Enter (list folded, keyboard on the chip) →
 *     the list folds saying 7, the cards cleared, Analyse → 7 asked over a
 *     menu of `menuSize(7)` ids, seven cards.
 *
 *   - the row's Captions (the clip maker's lane 3), PRESSED, on the talk's
 *     three cards again (no model): Smart 2 from its list → Clip it on an
 *     empty project, landed → captions on with two looks in turn, the card's
 *     line "on, 2 looks in turn.", one undo step for step 4; Custom from the
 *     list (the list stays open, Font, Size and Place under it), "+" once and
 *     Top pressed → Clip it with the AI helper and the face finder (so a
 *     subject track exists) → the overrides hold that size and Top, Smart
 *     placement is NOT on, the line "on, in your own look."; Size 16:9 and
 *     Smart 3 pressed over a 16:9 edit with captions on → no question, and
 *     after the landing the project's captions are JSON for JSON what they
 *     were, the line "already on in this project, left as they are.".
 *
 *   - the row's Music (the clip maker's lane 4, piece 1), PRESSED: "Music ·
 *     Off" unlit; Choose a song… in its list (the bridge's file dialog hands
 *     its 20 s tone, "harness song.wav") → the list stays open, the chip lit
 *     and reading the name cut in the middle, the song lit in the list,
 *     nothing imported; Clip it on an empty project → the card's Music line
 *     "your song plays under the clip, softer while anyone speaks.", the song
 *     on a lane named Music marked to duck, from the card's clip's first frame
 *     to its end, at the music level, the project no longer, the music step
 *     ONE undo step; a second card into the same project → no question, "your
 *     song now runs under every clip, to the new end.", one lane, the song to
 *     the second clip's end, one undo step; then a file with no sound chosen
 *     → the refusal line under the list, the song kept; Off → "Music · Off",
 *     unlit, the line gone; the song pressed in the list → back on, lit.
 *
 * Every Clip it case waits for the LAST step (`AFTER`'s last: the
 * transitions, lane 4's piece 2) before it reads the card, and counts each
 * step's undo steps on its own (`undoSteps`): the music step none with Music
 * Off (every case before lane 4's), one when it lays the song; the
 * transitions step none (Off as the check leaves it, and a link's card
 * counts as Off).
 *
 * WHEN ALL IS WELL: `ok: true` and every case `ok: true` — 30 cards cases
 * and 15 Clip it and row cases, 45 in all (BEST_CLIPS_CHECK_CASES); the
 * cut-off case's `stubAsked` is 2 (the first answer and the retry with more
 * room). The store, the
 * bridge's switches, the Shelf and the fold-out panel are put back afterwards; the bridge's
 * record of the downloads asked stays.
 */

import { bestClips } from '@shared/bestclips/run'
import { menuSize } from '@shared/bestclips/prompt'
import { BEST_CLIPS_CUSTOM_RANGE, BEST_CLIPS_LENGTHS, bestClipsAskOver, initialBestClips } from '@shared/bestclips/session'
import { candidatesFor } from '@shared/bestclips/signals'
import {
  ADD_TO_PROJECT,
  cardGraphicsCount,
  cardKey,
  graphicsResultText,
  shapeLine,
  startNewProject,
  STEP_LABEL,
  STEP_TEXT,
  stepEnded,
  type CardStepName
} from '@shared/bestclips/cardClip'
import type { CompletionRequest } from '@shared/director/provider'
import type { IngestRequest } from '@shared/ingest/args'
import type { CollectedDownload } from '@shared/ingest/collect'
import type { LinkClip } from '@shared/ingest/linkClip'
import { runFromRows } from '@shared/ingest/wordRun'
import { clipEnd, projectDuration, type MediaAsset } from '@shared/timeline'
import { useEditor, type UrlSource } from '../store'
import { ONE_LOOK } from '@shared/bestclips/captionChoice'
import { chipName, MUSIC_LANE_NAME, MUSIC_LEVEL, MUSIC_OFF, musicClips } from '@shared/bestclips/music'
import { BEST_CLIPS_MUSIC_OFF, BEST_CLIPS_MUSIC_REFUSED } from '../components/tools/BestClips'
import { HARNESS_LINKS, harnessIngests, harnessReframe, harnessSong } from './bridge'
import {
  BEST_CLIPS_CHECK_CASES,
  BEST_CLIPS_STUB_CASES,
  caseFailures,
  CLIP_IT_CASE_NAMES,
  seenOf,
  stubComplete,
  stubCount,
  stubIds,
  stubTalk,
  STUB_READY,
  STUB_SECRET_KEY,
  STUB_SECRET_URL,
  type SeenCard,
  type SeenCards,
  type StubCalls,
  type StubCase
} from './bestClipsStub'

export interface BestClipsCheckCase {
  name: string
  ok: boolean
  saw: unknown
}

export interface BestClipsCheckReport {
  ok: boolean
  cases: BestClipsCheckCase[]
  ms: number
}

export { BEST_CLIPS_CHECK_CASES, CLIP_IT_CASE_NAMES }

const editor = (): ReturnType<typeof useEditor.getState> => useEditor.getState()
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

async function frames(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await new Promise<void>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('requestAnimationFrame did not fire in 3 s — bring the harness tab to the front')), 3000)
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    })
  } finally {
    clearTimeout(timer)
  }
}

async function until<T>(test: () => T | null | undefined | false, ms: number, what: string): Promise<T> {
  const stop = performance.now() + ms
  for (;;) {
    const value = test()
    if (value) return value
    if (performance.now() > stop) throw new Error(`${what} did not happen in ${ms / 1000} s`)
    await frames()
  }
}

function panel(): Element {
  const found = document.querySelectorAll('[data-shelf-tool="url"] [data-shelf-panel]')
  if (found.length !== 1) throw new Error(`expected the URL tile's panel, found ${found.length}`)
  return found[0]
}

const section = (): Element => {
  const s = panel().querySelector('[data-best-clips]')
  if (!s) throw new Error('no Best clips section in the URL tile')
  return s
}

/** The fold-out panel's Clips tab, where the cards are: open, or the check says so. */
const clipsTab = (): Element => {
  const found = document.querySelectorAll('[data-foldout-body="clips"] [data-best-clips-tab]')
  if (found.length !== 1) throw new Error(`expected the fold-out panel's Clips tab, found ${found.length} (the panel is ${editor().foldout.open ? `open on ${editor().foldout.tab}` : 'shut'})`)
  return found[0]
}

/** Choose a length as a person does: unfold "Duration", press the length. The list folds and its button says the choice, or the failure is said. */
async function pickLength(ms: number, failures: string[]): Promise<void> {
  const list = section().querySelector('[data-fold-down="best-length"]')
  if (!list) throw new Error('no length list in Best clips')
  if (list.getAttribute('data-open') !== 'true') {
    click(list.querySelector(':scope > button[aria-expanded]'), 'the length list')
    await frames()
  }
  click(section().querySelector(`button[data-best-length="${ms}"]`), `the ${ms / 60_000} min length`)
  await frames()
  const after = section().querySelector('[data-fold-down="best-length"]')
  const label = BEST_CLIPS_LENGTHS.find((l) => l.ms === ms)?.label ?? '?'
  if (after?.getAttribute('data-open') !== 'false') failures.push('the length list did not fold after a choice')
  if (!(after?.querySelector(':scope > button')?.textContent ?? '').includes(label)) failures.push(`the length list does not say ${label}`)
  if (editor().bestClips.targetMs !== ms) failures.push(`the length chosen is ${editor().bestClips.targetMs} ms, not ${ms}`)
}

/** A chip of Best clips' row by its list's id: its own box's direct-child button. */
function rowChip(id: string): { box: Element; chip: HTMLButtonElement } {
  const box = section().querySelector(`[data-best-row] [data-fold-down="${id}"]`)
  const chip = box?.querySelector(':scope > button[aria-expanded]')
  if (!box || !(chip instanceof HTMLButtonElement)) throw new Error(`no ${id} chip in Best clips' row`)
  return { box, chip }
}

/** Unfold a chip's list as a person does (a press on the chip), unless it is open already. */
async function unfold(id: string): Promise<void> {
  const { box, chip } = rowChip(id)
  if (box.getAttribute('data-open') !== 'true') {
    click(chip, `the ${id} chip`)
    await frames()
  }
}

/** Type into a box as a keyboard would reach React: the native value setter, then an input event; Enter as a key press. */
function typeInto(input: HTMLInputElement, value: string, enter: boolean): void {
  input.focus()
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  set?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  if (enter) input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
}

function click(el: Element | null, what: string): void {
  if (!(el instanceof HTMLElement)) throw new Error(`no ${what} on screen`)
  if (el instanceof HTMLButtonElement && el.disabled) throw new Error(`${what} is greyed`)
  el.click()
}

const text = (el: Element | null): string | null => (el ? (el.textContent ?? '') : null)

/** The cards and notes as the screen shows them, in the Clips tab. */
function readCards(): SeenCards {
  const s = clipsTab()
  const cards: SeenCard[] = [...s.querySelectorAll('li[data-best-card]')].map((li) => ({
    windowId: li.getAttribute('data-best-card') ?? '',
    title: text(li.querySelector('[data-card-title]')) ?? '',
    why: text(li.querySelector('[data-card-why]')) ?? '',
    by: li.getAttribute('data-scored-by') === 'model' ? 'model' : 'signals',
    byLabel: text(li.querySelector('[data-card-by]')) ?? '',
    note: text(li.querySelector('[data-card-note]')),
    range: text(li.querySelector('[data-card-range]')) ?? '',
    words: text(li.querySelector('[data-card-words]')) ?? ''
  }))
  return { cards, note: text(s.querySelector('[data-best-note]')), modelNote: text(s.querySelector('[data-best-model-note]')) }
}

const short = (seen: SeenCards): unknown => ({
  cards: seen.cards.map((c) => `${c.windowId} ${c.by}${c.note ? ' (noted)' : ''}: ${[...c.title].slice(0, 24).join('')}`),
  note: seen.note,
  modelNote: seen.modelNote
})

/** The bridge, as the check stands parts of it in. */
type Forge = Record<string, unknown>
const forge = (): Forge => window.forge as unknown as Forge

/* -------------------------------------------------------------- the cards */

async function cardCase(k: StubCase, base: UrlSource, original: Forge): Promise<BestClipsCheckCase> {
  const link = k.link()
  const calls: StubCalls = { n: 0 }
  const failures: string[] = []
  let seen: SeenCards | null = null
  try {
    const source: UrlSource = {
      ...base,
      transcript: link.transcript,
      meta: base.meta ? { ...base.meta, heatmap: link.heatmap, language: link.language || null } : null,
      status: 'ready',
      run: null,
      anchorRow: null,
      clipped: false
    }
    useEditor.setState({ urlSource: source, bestClips: initialBestClips() })
    Object.assign(forge(), {
      directorStatus: k.model === null ? original.directorStatus : async () => STUB_READY,
      directorComplete: k.model === null ? original.directorComplete : (request: CompletionRequest) => stubComplete(k.model as never, link, calls)(request)
    })
    await frames()
    await pickLength(link.targetMs, failures)

    if (k.model === 'never') {
      // Analyse's own deadline is three minutes: bestClips is called with 300 ms, and its result written as Analyse writes it.
      const asked = { linkKey: source.linkKey, targetMs: link.targetMs, picks: editor().bestClips.picks, transcript: link.transcript }
      const result = await bestClips(link.transcript, source.meta, link.targetMs, bestClipsAskOver(stubComplete('never', link, calls)), { timeoutMs: 300 })
      useEditor.setState((s) => ({ bestClips: { ...s.bestClips, last: { ...asked, result } } }))
      // Not pressed, so the panel is opened as the Clips toggle opens it.
      editor().openFoldout('clips')
    } else {
      const press = async (): Promise<void> => {
        editor().closeFoldout()
        await frames()
        click(panel().querySelector('button[data-best-analyse]'), 'Analyse')
        if (!editor().foldout.open || editor().foldout.tab !== 'clips') failures.push('Analyse did not open the panel on Clips')
        await until(() => editor().bestClips.running === null && editor().bestClips.last !== null, 8000, 'Analyse answering')
        await frames()
      }
      await press()
      if (k.twice) {
        const first = readCards().cards.map((c) => c.windowId)
        useEditor.setState((s) => ({ bestClips: { ...s.bestClips, last: null } }))
        await frames()
        await press()
        const again = readCards().cards.map((c) => c.windowId)
        if (JSON.stringify(first) !== JSON.stringify(again)) failures.push(`the second Analyse showed ${again.join(',')}, the first ${first.join(',')}`)
      }
    }
    await frames()
    seen = readCards()
    const result = editor().bestClips.last?.result ?? null
    if (!result) failures.push('the store kept no result')
    else {
      // The screen is the store's result, card for card.
      if (JSON.stringify(seenOf(result)) !== JSON.stringify(seen)) failures.push('the cards on screen are not the store’s result')
      failures.push(...caseFailures(k, seen, candidatesFor(link.transcript, link.targetMs, link.heatmap), link.transcript))
    }
    if (k.model === null && calls.n !== 0) failures.push(`with no model the stub was asked ${calls.n} times`)
    if (k.model !== null && calls.n === 0) failures.push('the model stub was never asked')
    // Cut off twice: the first answer, and askStructured's one retry with more room.
    if (k.model === 'cut-off' && calls.n !== 2) failures.push(`a cut-off answer was asked ${calls.n} times, not 2 (the retry with more room)`)
    if (k.model === 'throws') {
      // The whole document as markup (every text node and every attribute: tooltips, aria labels, data-*, hidden parts, <head>),
      // and every notice: a key in a title= would not be in innerText.
      const page = `${document.documentElement.outerHTML}\n${editor().notices.map((n) => n.text).join('\n')}`
      for (const secret of [STUB_SECRET_URL, '10.0.0.7', STUB_SECRET_KEY, 'sk-harness']) {
        if (page.includes(secret)) failures.push(`"${secret}" is on the page`)
      }
    }
  } catch (err) {
    failures.push(`stopped: ${err instanceof Error ? err.message : String(err)}`)
  }
  return { name: k.name, ok: failures.length === 0, saw: { ...(seen ? (short(seen) as object) : {}), stubAsked: calls.n, failures } }
}

/* ------------------------------------------------------------- Clip it */

/** A card's lines on screen, by step. */
function stepsOn(windowId: string): Partial<Record<CardStepName, { state: string; label: string; text: string }>> {
  const li = clipsTab().querySelector(`li[data-best-card="${windowId}"]`)
  const out: Partial<Record<CardStepName, { state: string; label: string; text: string }>> = {}
  for (const row of li?.querySelectorAll('li[data-card-step]') ?? []) {
    const spans = row.querySelectorAll('span')
    out[row.getAttribute('data-card-step') as CardStepName] = {
      state: row.getAttribute('data-step-state') ?? '',
      label: text(spans[0]) ?? '',
      text: text(spans[1]) ?? ''
    }
  }
  return out
}

/** One card's line: the label, the state and the words. */
function line(steps: ReturnType<typeof stepsOn>, name: CardStepName, state: string, words: string, failures: string[]): void {
  const got = steps[name]
  if (!got) return void failures.push(`no ${STEP_LABEL[name]} line on the card`)
  if (got.label !== STEP_LABEL[name]) failures.push(`the ${name} line is labelled "${got.label}"`)
  if (got.state !== state || got.text !== words) failures.push(`${STEP_LABEL[name]} reads ${got.state} "${got.text}", not ${state} "${words}"`)
}

/** Step 5's line as it must read: what the run left for the card's clip, counted off the project. */
function graphicsLine(jobId: string): string {
  const clip = editor().project.clips.find((c) => c.assetId === `harness-best-${jobId}`)
  if (!clip) return '(the clip is not on the timeline)'
  const { placed, waiting } = cardGraphicsCount(editor().project, clip.id)
  return graphicsResultText(placed, waiting)
}

/** The card's LAST step has ended on screen (the transitions, since lane 4's piece 2), so every step's line and undo step is in. */
const ended = (windowId: string): boolean => ['done', 'skipped', 'failed'].includes(stepsOn(windowId)[AFTER[AFTER.length - 1]]?.state ?? '')

function clipItButton(windowId: string): HTMLButtonElement | null {
  const foot = clipsTab().querySelector(`li[data-best-card="${windowId}"] [data-best-clip-it]`)
  return [...(foot?.querySelectorAll('button') ?? [])].find((b) => (b.textContent ?? '').trim() === 'Clip it') ?? null
}

/** A download handed back as main's collect would, for a recorded job: an offline 16:9 video as long as the range. */
function collectAs(original: Forge): (jobId: string, fps: number) => Promise<CollectedDownload> {
  return async (jobId, fps) => {
    const job = harnessIngests.find((j) => j.id === jobId)
    if (!job) return (original.collectIngest as (id: string, f: number) => Promise<CollectedDownload>)(jobId, fps)
    const range = job.request.range ?? { startMs: 0, endMs: 10_000 }
    const path = `harness://best-clips/${jobId}.mp4`
    const asset: MediaAsset = {
      id: `harness-best-${jobId}`,
      path,
      name: `harness best clip ${jobId}`,
      kind: 'video',
      durationFrames: Math.max(1, Math.round(((range.endMs - range.startMs) / 1000) * fps)),
      width: 1920,
      height: 1080,
      fps,
      hasVideo: true,
      hasAudio: true,
      size: 1,
      offline: true
    }
    return { path, asset, cached: false, approximateRange: false, requestedRange: range, stems: null, link: job.clip as LinkClip | null }
  }
}

/** A clip of an offline 16:9 video placed on the timeline, as somebody's edit. */
function placeEdit(): void {
  const fps = editor().project.settings.fps
  const asset: MediaAsset = {
    id: `harness-edit-${Date.now().toString(36)}`,
    path: 'harness://best-clips/edit.mp4',
    name: 'harness edit',
    kind: 'video',
    durationFrames: 10 * fps,
    width: 1920,
    height: 1080,
    fps,
    hasVideo: true,
    hasAudio: true,
    size: 1,
    offline: true
  }
  editor().update((p) => ({ ...p, assets: [...p.assets, asset] }))
  editor().addAssetToTimeline(asset.id)
}

const lastJob = (): { id: string; request: IngestRequest } | undefined => harnessIngests[harnessIngests.length - 1]

/** The steps in the order they run after the download: the clip maker's lane 4 added the music, after graphics, then the transitions. */
const AFTER: readonly CardStepName[] = ['reframe', 'captions', 'graphics', 'music', 'transitions']

/**
 * The undo stack's depth at the moment each of a card's steps ended, read on
 * every store change: so each step's own undo steps are counted, not a total
 * that a step writing two (or a step merged into another's) could hide in.
 */
function watchSteps(key: string): { at: Partial<Record<CardStepName, number>>; stop: () => void } {
  const at: Partial<Record<CardStepName, number>> = {}
  const read = (): void => {
    const s = editor()
    for (const step of s.bestClipsClipped[key]?.steps ?? []) {
      if (at[step.name] === undefined && stepEnded(step)) at[step.name] = s.past.length
    }
  }
  read()
  return { at, stop: useEditor.subscribe(read) }
}

/**
 * Each step's own undo steps: the landing exactly one; the follow one when it
 * landed a track and none when skipped; captions one exactly when the
 * project's captions changed; graphics none or one; the music none when Off
 * (the default) and one when it lays the song; the transitions none on every
 * case here (Off by default, and a link's cards count as Off: lane 4, piece
 * 2's file-card blend is tileFileCheck's step 10b). A step never takes the
 * clip back (`clipLeft`).
 */
function undoSteps(
  at: Partial<Record<CardStepName, number>>,
  depth: number,
  want: { reframe: 0 | 1; captions: 0 | 1; music?: 0 | 1; transitions?: 0 | 1 },
  failures: string[]
): Record<string, number | null> {
  const order: CardStepName[] = ['download', ...AFTER]
  const out: Record<string, number | null> = {}
  let before = depth
  for (const name of order) {
    const end = at[name]
    if (end === undefined) {
      failures.push(`the ${name} step never ended`)
      out[name] = null
      continue
    }
    out[name] = end - before
    before = end
  }
  if (out.download !== 1) failures.push(`the landing made ${out.download} undo steps, not 1`)
  if (out.reframe !== want.reframe) failures.push(`the follow made ${out.reframe} undo steps, not ${want.reframe}`)
  if (out.captions !== want.captions) failures.push(`captions made ${out.captions} undo steps, not ${want.captions}`)
  if (out.graphics !== null && out.graphics !== 0 && out.graphics !== 1) failures.push(`graphics made ${out.graphics} undo steps`)
  if (out.music !== (want.music ?? 0)) failures.push(`the music made ${out.music} undo steps, not ${want.music ?? 0}`)
  if (out.transitions !== (want.transitions ?? 0)) failures.push(`the transitions made ${out.transitions} undo steps, not ${want.transitions ?? 0}`)
  return out
}

async function clipItCases(original: Forge, talk: () => Promise<void>): Promise<BestClipsCheckCase[]> {
  const out: BestClipsCheckCase[] = []
  const run = async (name: string, body: (failures: string[]) => Promise<unknown>): Promise<void> => {
    const failures: string[] = []
    let saw: unknown = null
    try {
      saw = await body(failures)
    } catch (err) {
      failures.push(`stopped: ${err instanceof Error ? err.message : String(err)}`)
    }
    out.push({ name, ok: failures.length === 0, saw: { ...(typeof saw === 'object' && saw ? saw : {}), failures } })
  }
  const fresh = (): void => {
    editor().newProject({ name: 'Untitled', aspect: '16:9', fps: 30 })
  }
  Object.assign(forge(), { directorStatus: original.directorStatus, directorComplete: original.directorComplete, collectIngest: collectAs(original) })

  // The cards of the talk, no model: three, as the census's link-best-clips.
  fresh()
  await talk()
  const picked: string[] = []
  await pickLength(60_000, picked)
  if (picked.length > 0) throw new Error(picked.join('; '))
  click(panel().querySelector('button[data-best-analyse]'), 'Analyse')
  await until(() => editor().bestClips.running === null && (editor().bestClips.last?.result.cards.length ?? 0) === 3, 5000, 'three cards on the talk')
  await frames()
  const cards = editor().bestClips.last!.result.cards

  /* 1. the empty timeline */
  let firstJob = ''
  await run(CLIP_IT_CASE_NAMES[0], async (failures) => {
    fresh()
    editor().setReframeHelper('missing')
    await frames()
    const before = harnessIngests.length
    click(clipItButton(cards[0].windowId), 'card 1’s Clip it')
    await until(() => harnessIngests.length > before, 3000, 'the card’s download being asked')
    await frames()
    const job = lastJob()!
    firstJob = job.id
    const settings = editor().project.settings
    if (harnessIngests.length !== before + 1) failures.push(`${harnessIngests.length - before} downloads asked, not 1`)
    if (editor().bestClipsQuestion !== null || clipsTab().querySelector('[data-best-question]')) failures.push('the empty timeline was asked about')
    if (editor().aspect !== '9:16' || settings.height <= settings.width) failures.push(`the project is ${editor().aspect} ${settings.width}×${settings.height}, not 9:16`)
    if (job.request.exact !== true) failures.push('the download is not an exact cut')
    if (job.request.range?.startMs !== cards[0].startMs || job.request.range?.endMs !== cards[0].endMs) {
      failures.push(`the download asks ${JSON.stringify(job.request.range)}, not the card's ${cards[0].startMs}–${cards[0].endMs}`)
    }
    const steps = stepsOn(cards[0].windowId)
    line(steps, 'download', 'running', STEP_TEXT.downloading, failures)
    line(steps, 'shape', 'done', shapeLine('set', '9:16'), failures)
    return { aspect: editor().aspect, range: job.request.range, steps }
  })

  /* 2. landed without the AI helper */
  await run(CLIP_IT_CASE_NAMES[1], async (failures) => {
    if (!firstJob) throw new Error('the first card was never sent')
    const jobsBefore = harnessReframe.jobs.length
    // A new project's captions are on already: off first, so step 4 has something to do and its undo step can be seen.
    editor().setCaptionsEnabled(false)
    await frames()
    const depth = editor().past.length
    const watch = watchSteps(cardKey(editor().urlSource!.linkKey, cards[0]))
    try {
      await editor().collectIngest(firstJob)
      await until(() => ended(cards[0].windowId), 8000, 'the graphics line ending')
    } finally {
      watch.stop()
    }
    await frames()
    const steps = stepsOn(cards[0].windowId)
    line(steps, 'download', 'done', STEP_TEXT.landed, failures)
    line(steps, 'reframe', 'skipped', STEP_TEXT.reframeNoHelper, failures)
    line(steps, 'captions', 'done', STEP_TEXT.captionsOn, failures)
    line(steps, 'graphics', 'done', graphicsLine(firstJob), failures)
    if (!editor().project.captions.enabled) failures.push('captions are not on')
    if (harnessReframe.jobs.length !== jobsBefore) failures.push('a reframe analysis was asked without the AI helper')
    const clip = editor().project.clips.find((c) => c.assetId === `harness-best-${firstJob}`)
    if (!clip) failures.push('the clip is not on the timeline at the end')
    else if (clip.follow) failures.push('the clip follows a subject without the AI helper')
    const undo = undoSteps(watch.at, depth, { reframe: 0, captions: 1 }, failures)
    return { steps, undo }
  })

  /* 3. landed with the AI helper and the face finder */
  await run(CLIP_IT_CASE_NAMES[2], async (failures) => {
    fresh()
    editor().setReframeHelper('ready')
    editor().setReframeModel(null)
    harnessReframe.modelPresent = true
    await frames()
    const before = harnessIngests.length
    click(clipItButton(cards[1].windowId), 'card 2’s Clip it')
    await until(() => harnessIngests.length > before, 3000, 'the card’s download being asked')
    const job = lastJob()!
    const jobsBefore = harnessReframe.jobs.length
    // §12.1, both ways: graphics turning on while an analysis is pending, and an analysis appearing while graphics runs.
    const graphicsOverReframe: string[] = []
    const reframeOverGraphics: string[] = []
    const stop = useEditor.subscribe((s, prev) => {
      const pending = Object.keys(s.reframe.pending).length
      if (s.findingGraphics !== null && prev.findingGraphics === null && pending > 0) graphicsOverReframe.push(`graphics started with ${pending} analyses pending`)
      if (pending > Object.keys(prev.reframe.pending).length && s.findingGraphics !== null) reframeOverGraphics.push('an analysis started while graphics ran')
    })
    editor().setCaptionsEnabled(false)
    await frames()
    const depth = editor().past.length
    const watch = watchSteps(cardKey(editor().urlSource!.linkKey, cards[1]))
    try {
      await editor().collectIngest(job.id)
      await until(() => ended(cards[1].windowId), 10_000, 'the graphics line ending')
    } finally {
      stop()
      watch.stop()
    }
    await frames()
    const steps = stepsOn(cards[1].windowId)
    line(steps, 'download', 'done', STEP_TEXT.landed, failures)
    line(steps, 'reframe', 'done', STEP_TEXT.reframeDone, failures)
    line(steps, 'captions', 'done', STEP_TEXT.captionsSmart, failures)
    line(steps, 'graphics', 'done', graphicsLine(job.id), failures)
    const clip = editor().project.clips.find((c) => c.assetId === `harness-best-${job.id}`)
    if (!clip?.follow) failures.push('the clip does not follow the subject')
    if (harnessReframe.jobs.length !== jobsBefore + 1) failures.push(`${harnessReframe.jobs.length - jobsBefore} analyses asked, not 1`)
    if (editor().project.captions.placement !== 'smart') failures.push(`captions placement is ${editor().project.captions.placement}`)
    if (Object.keys(editor().reframe.pending).length !== 0) failures.push('an analysis is still pending at the end')
    failures.push(...graphicsOverReframe, ...reframeOverGraphics)
    // Off before: step 4 turns them on kept off the faces, one undo step.
    if (!editor().project.captions.enabled) failures.push('captions are not on')
    const undo = undoSteps(watch.at, depth, { reframe: 1, captions: 1 }, failures)
    return { steps, graphicsOverReframe, reframeOverGraphics, undo }
  })

  /* 3b. the helper there, the face finder not on disk */
  await run(CLIP_IT_CASE_NAMES[3], async (failures) => {
    fresh()
    editor().setReframeHelper('ready')
    editor().setReframeModel(null)
    harnessReframe.modelPresent = false
    await frames()
    const before = harnessIngests.length
    // Card 1's clip landed in case 2's project, not this one: it can be clipped again here.
    click(clipItButton(cards[0].windowId), 'card 1’s Clip it')
    await until(() => harnessIngests.length > before, 3000, 'the card’s download being asked')
    const job = lastJob()!
    const jobsBefore = harnessReframe.jobs.length
    // Nothing may fetch the face finder: no progress shown, no download asked of the stub.
    let fetching = false
    const stop = useEditor.subscribe((s) => {
      if (s.reframe.fetching !== null) fetching = true
    })
    editor().setCaptionsEnabled(false)
    await frames()
    const depth = editor().past.length
    const watch = watchSteps(cardKey(editor().urlSource!.linkKey, cards[0]))
    try {
      await editor().collectIngest(job.id)
      await until(() => ended(cards[0].windowId), 8000, 'the graphics line ending')
    } finally {
      stop()
      watch.stop()
    }
    await frames()
    const steps = stepsOn(cards[0].windowId)
    line(steps, 'download', 'done', STEP_TEXT.landed, failures)
    line(steps, 'reframe', 'skipped', STEP_TEXT.reframeNoModel, failures)
    line(steps, 'captions', 'done', STEP_TEXT.captionsOn, failures)
    line(steps, 'graphics', 'done', graphicsLine(job.id), failures)
    if (!editor().project.captions.enabled) failures.push('captions are not on')
    if (harnessReframe.modelPresent) failures.push('the face finder was fetched')
    if (fetching) failures.push('a fetch of the face finder was shown')
    if (harnessReframe.jobs.length !== jobsBefore) failures.push('an analysis was asked without the face finder')
    const undo = undoSteps(watch.at, depth, { reframe: 0, captions: 1 }, failures)
    return { steps, undo }
  })

  /* 4. a 16:9 edit: the question, Not now, Add */
  await run(CLIP_IT_CASE_NAMES[4], async (failures) => {
    fresh()
    placeEdit()
    editor().setReframeHelper('missing')
    await frames()
    const crops = editor().project.clips.map((c) => JSON.stringify(c.crop ?? null))
    const settings = { ...editor().project.settings }
    const before = harnessIngests.length
    click(clipItButton(cards[2].windowId), 'card 3’s Clip it')
    await frames()
    const question = clipsTab().querySelector(`li[data-best-card="${cards[2].windowId}"] [data-best-question]`)
    if (!question) throw new Error('no question on the card')
    const labels = [...question.querySelectorAll('button')].map((b) => (b.querySelector('span')?.textContent ?? b.textContent ?? '').trim())
    if (!labels.includes(startNewProject('9:16')) || !labels.includes(ADD_TO_PROJECT)) failures.push(`the question's answers read ${JSON.stringify(labels)}`)
    if (harnessIngests.length !== before) failures.push('asking sent a download')
    click(question.querySelector('button[data-best-choice="cancel"]'), 'Not now')
    await frames()
    if (editor().bestClipsQuestion !== null || harnessIngests.length !== before) failures.push('Not now did not close the question, or sent something')
    click(clipItButton(cards[2].windowId), 'card 3’s Clip it, again')
    await frames()
    click(clipsTab().querySelector(`li[data-best-card="${cards[2].windowId}"] button[data-best-choice="add"]`), 'Add it to this project')
    await until(() => harnessIngests.length > before, 3000, 'Add sending the download')
    await frames()
    const after = editor().project
    if (editor().aspect !== '16:9' || after.settings.width !== settings.width || after.settings.height !== settings.height) failures.push(`the aspect changed to ${editor().aspect}`)
    const cropsAfter = after.clips.map((c) => JSON.stringify(c.crop ?? null))
    if (JSON.stringify(crops) !== JSON.stringify(cropsAfter.slice(0, crops.length))) failures.push('an existing clip’s crop changed')
    line(stepsOn(cards[2].windowId), 'shape', 'done', STEP_TEXT.shapeKept, failures)
    return { labels, aspect: editor().aspect, downloads: harnessIngests.length - before }
  })

  /* 5. unsaved work: Start new saves first */
  await run(CLIP_IT_CASE_NAMES[5], async (failures) => {
    fresh()
    placeEdit()
    useEditor.setState({ dirty: true, projectPath: null })
    const saves: { clips: number }[] = []
    Object.assign(forge(), {
      saveProject: async (project: { clips: unknown[] }) => {
        saves.push({ clips: project.clips.length })
        return '/harness/best-clips-saved.forge'
      }
    })
    const oldId = editor().project.id
    await frames()
    const before = harnessIngests.length
    // Card 1's clip went into another project (case 1): it can be clipped again here.
    click(clipItButton(cards[0].windowId), 'card 1’s Clip it')
    await frames()
    click(clipsTab().querySelector(`li[data-best-card="${cards[0].windowId}"] button[data-best-choice="new"]`), 'Start a new 9:16 project for this clip')
    await until(() => harnessIngests.length > before, 3000, 'Start new sending the download')
    await frames()
    if (saves.length !== 1 || saves[0].clips !== 1) failures.push(`${saves.length} saves (${JSON.stringify(saves)}), not one of the edit`)
    if (editor().project.id === oldId) failures.push('no new project was started')
    const s = editor().project.settings
    if (editor().aspect !== '9:16' || s.height <= s.width) failures.push(`the new project is ${editor().aspect}`)
    if (editor().project.clips.length !== 0) failures.push(`the new project has ${editor().project.clips.length} clips before the download lands`)
    if (lastJob()?.request.range?.startMs !== cards[0].startMs) failures.push('the download is not card 1’s')
    line(stepsOn(cards[0].windowId), 'shape', 'done', shapeLine('new', '9:16'), failures)
    return { saves, aspect: editor().aspect }
  })

  /* 6. M0's rows route */
  await run(CLIP_IT_CASE_NAMES[6], async (failures) => {
    fresh()
    placeEdit()
    editor().setReframeHelper('ready')
    harnessReframe.modelPresent = true
    const records = Object.keys(editor().bestClipsClipped).length
    const graphicsBefore = editor().lastGraphics
    // Off first: a captions step chained by mistake onto M0's route would turn them on.
    editor().setCaptionsEnabled(false)
    const captions = JSON.stringify(editor().project.captions)
    const t = editor().urlSource?.transcript
    if (!t) throw new Error('the talk has no transcript')
    editor().setUrlRun(runFromRows(t, 2, 5))
    await frames()
    const before = harnessIngests.length
    const jobsBefore = harnessReframe.jobs.length
    // Clip download is in the fold-out's Transcript tab, under the link's words (piece 3), not in the URL tile.
    editor().openFoldout('transcript', 'link')
    const words = await until(
      () => document.querySelector('[data-foldout-body="transcript"] [data-transcript-rows]')?.closest('[data-foldout-body="transcript"]') ?? null,
      3000,
      'the link’s words in the Transcript tab'
    )
    click([...words.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === 'Clip download') ?? null, 'Clip download')
    await until(() => harnessIngests.length > before, 3000, 'Clip download asking')
    let graphicsRan = false
    const stop = useEditor.subscribe((s) => {
      if (s.findingGraphics !== null) graphicsRan = true
    })
    const depth = editor().past.length
    try {
      await editor().collectIngest(lastJob()!.id)
      await sleep(400)
    } finally {
      stop()
    }
    if (editor().past.length - depth !== 1) failures.push(`${editor().past.length - depth} undo steps on landing, not 1`)
    if (harnessReframe.jobs.length !== jobsBefore) failures.push('a reframe analysis was asked')
    if (graphicsRan || editor().lastGraphics !== graphicsBefore) failures.push('graphics ran')
    if (JSON.stringify(editor().project.captions) !== captions || editor().project.captions.enabled) failures.push('the captions changed')
    if (Object.keys(editor().bestClipsClipped).length !== records) failures.push('a card record was written')
    if (editor().aspect !== '16:9') failures.push(`the aspect is ${editor().aspect}`)
    return { undoSteps: editor().past.length - depth }
  })

  /* 7. the row's Size: 1:1 */
  await run(CLIP_IT_CASE_NAMES[7], async (failures) => {
    fresh()
    editor().setReframeHelper('missing')
    // Case 6 left the panel on its Transcript tab (Clip download is there); the cards are in the Clips tab.
    // Found on the page, 2026-11-29: this case stopped at "expected the fold-out panel's Clips tab, found 0".
    editor().openFoldout('clips')
    // And case 3 left card 3 with a download that never lands here (nothing collects it), so it has no Clip it:
    // this case starts from no records ("stopped: no card 3’s Clip it on screen", the same day).
    useEditor.setState({ bestClipsClipped: {} })
    await frames()
    await unfold('best-size')
    click(section().querySelector('button[data-best-size="1:1"]'), 'the 1:1 size')
    await frames()
    const { box, chip } = rowChip('best-size')
    if (box.getAttribute('data-open') !== 'false') failures.push('the size list did not fold after a choice')
    if (document.activeElement !== chip) failures.push('after a size choice the keyboard is not back on the Size chip')
    if (!(chip.textContent ?? '').includes('1:1')) failures.push(`the size chip reads "${chip.textContent}"`)
    if (editor().bestClipsSize !== '1:1') failures.push(`the size chosen is ${editor().bestClipsSize}`)
    const before = harnessIngests.length
    click(clipItButton(cards[1].windowId), 'card 2’s Clip it')
    await until(() => harnessIngests.length > before, 3000, 'the card’s download being asked')
    await frames()
    const s = editor().project.settings
    if (editor().aspect !== '1:1' || s.width !== s.height) failures.push(`the project is ${editor().aspect} ${s.width}×${s.height}, not 1:1`)
    if (editor().bestClipsQuestion !== null) failures.push('the empty timeline was asked about')
    line(stepsOn(cards[1].windowId), 'shape', 'done', shapeLine('set', '1:1'), failures)
    // A second card while the first still downloads into this 1:1 project: already the size's shape, so it joins unasked.
    click(clipItButton(cards[2].windowId), 'card 3’s Clip it')
    await until(() => harnessIngests.length > before + 1 || editor().bestClipsQuestion !== null, 3000, 'the second card going')
    await frames()
    if (editor().bestClipsQuestion !== null) failures.push('the second card asked, on a project already 1:1')
    if (harnessIngests.length !== before + 2) failures.push(`${harnessIngests.length - before} downloads asked, not 2`)
    line(stepsOn(cards[2].windowId), 'shape', 'done', shapeLine('already', '1:1'), failures)
    if (editor().aspect !== '1:1') failures.push(`the aspect changed to ${editor().aspect}`)
    return { aspect: editor().aspect, chip: chip.textContent, downloads: harnessIngests.length - before }
  })

  /* 8. the row's How many: 4 from the list, 11 refused, 7 typed */
  await run(CLIP_IT_CASE_NAMES[8], async (failures) => {
    fresh()
    const link = { transcript: stubTalk(), heatmap: null, language: 'en', targetMs: 60_000 }
    const asked: { count: number; ids: number }[] = []
    const good = stubComplete('good', link)
    Object.assign(forge(), {
      directorStatus: async () => STUB_READY,
      directorComplete: async (request: CompletionRequest) => {
        asked.push({ count: stubCount(request), ids: stubIds(request).length })
        return good(request)
      }
    })
    useEditor.setState((st) => ({
      urlSource: st.urlSource ? { ...st.urlSource, transcript: link.transcript, status: 'ready', run: null, anchorRow: null, clipped: false } : st.urlSource,
      bestClips: initialBestClips(),
      bestClipsPicksText: null
    }))
    await frames()
    const analyse = async (what: string): Promise<void> => {
      click(panel().querySelector('button[data-best-analyse]'), 'Analyse')
      await until(() => editor().bestClips.running === null && editor().bestClips.last !== null, 8000, what)
      await frames()
    }
    // 4, from the list (it holds 1 to 4 and Custom).
    await unfold('best-count')
    const listed = [...section().querySelectorAll('button[data-best-picks]')].map((b) => b.getAttribute('data-best-picks'))
    if (JSON.stringify(listed) !== JSON.stringify(['1', '2', '3', '4', 'custom'])) failures.push(`the count list holds ${JSON.stringify(listed)}`)
    click(section().querySelector('button[data-best-picks="4"]'), 'the count 4')
    await frames()
    if (editor().bestClips.picks !== 4) failures.push(`after pressing 4 the count is ${editor().bestClips.picks}`)
    if (rowChip('best-count').box.getAttribute('data-open') !== 'false') failures.push('the count list did not fold after a choice')
    if (!(rowChip('best-count').chip.textContent ?? '').includes('4')) failures.push(`the chip reads "${rowChip('best-count').chip.textContent}"`)
    const box = (): HTMLInputElement => {
      const input = section().querySelector('input[data-best-custom]')
      if (!(input instanceof HTMLInputElement)) throw new Error('no Custom box after pressing Custom')
      return input
    }
    await analyse('Analyse with 4')
    const four = readCards()
    if (asked[asked.length - 1]?.count !== 4) failures.push(`the request asked for ${asked[asked.length - 1]?.count} picks, not 4`)
    if (editor().bestClips.last?.picks !== 4) failures.push(`the store kept a result for ${editor().bestClips.last?.picks}`)
    if (four.cards.length !== 4 || four.cards.some((c) => c.by !== 'model')) failures.push(`4 asked: ${four.cards.length} cards, by ${four.cards.map((c) => c.by).join(',')}`)
    // 11, refused in place.
    await unfold('best-count')
    click(section().querySelector('button[data-best-picks="custom"]'), 'Custom')
    await frames()
    typeInto(box(), '11', true)
    await frames()
    const range = text(section().querySelector('[data-best-custom-range]'))
    if (range !== BEST_CLIPS_CUSTOM_RANGE) failures.push(`11 typed: the range line reads ${JSON.stringify(range)}`)
    if (box().getAttribute('aria-invalid') !== 'true') failures.push('11 typed: the box is not marked refused')
    if (editor().bestClips.picks !== 4 || editor().bestClips.last === null) failures.push('11 was taken, or the cards went')
    // 5 typed, then Escape: thrown away, as MarkField's Escape is; the count and the cards stay, the list folds.
    typeInto(box(), '5', false)
    box().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await frames()
    if (editor().bestClips.picks !== 4 || editor().bestClips.last === null) failures.push(`Escape took the typed 5 (count ${editor().bestClips.picks}) or the cards went`)
    if (rowChip('best-count').box.getAttribute('data-open') !== 'false') failures.push('Escape in the Custom box did not fold the list')
    if (document.activeElement !== rowChip('best-count').chip) failures.push('after Escape the keyboard is not back on the How many chip')
    // 7, typed.
    await unfold('best-count')
    click(section().querySelector('button[data-best-picks="custom"]'), 'Custom')
    await frames()
    typeInto(box(), '7', true)
    await frames()
    if (editor().bestClips.picks !== 7) failures.push(`after typing 7 the count is ${editor().bestClips.picks}`)
    if (rowChip('best-count').box.getAttribute('data-open') !== 'false') failures.push('the count list did not fold after 7 and Enter')
    if (document.activeElement !== rowChip('best-count').chip) failures.push('after 7 and Enter the keyboard is not back on the How many chip')
    if (editor().bestClips.last !== null || clipsTab().querySelector('li[data-best-card]')) failures.push('the 4 cards were not cleared when the count changed')
    await analyse('Analyse with 7')
    const seven = readCards()
    const last = asked[asked.length - 1]
    if (last?.count !== 7) failures.push(`the request asked for ${last?.count} picks, not 7`)
    if (last?.ids !== Math.min(menuSize(7), editor().bestClips.last?.result.candidates.candidates.length ?? -1)) failures.push(`the menu offered ${last?.ids} ids; menuSize(7) is ${menuSize(7)}`)
    if (seven.cards.length !== 7) failures.push(`7 asked: ${seven.cards.length} cards`)
    return { asked, four: four.cards.length, seven: seven.cards.length, range }
  })

  /*
   * The row's Captions (lane 3). Case 8 left the stub's talk and model in place: the talk's own three cards
   * again, no model, as at the start.
   */
  Object.assign(forge(), { directorStatus: original.directorStatus, directorComplete: original.directorComplete })
  fresh()
  useEditor.setState({ bestClipsPicksText: null, bestClipsClipped: {}, bestClipsCaptions: ONE_LOOK })
  await talk()
  const again: string[] = []
  await pickLength(60_000, again)
  if (again.length > 0) throw new Error(again.join('; '))
  click(panel().querySelector('button[data-best-analyse]'), 'Analyse')
  await until(() => editor().bestClips.running === null && (editor().bestClips.last?.result.cards.length ?? 0) === 3, 5000, 'three cards on the talk, again')
  await frames()
  const talkCards = editor().bestClips.last!.result.cards
  /** Choose a captions choice as a person does: unfold "Captions", press it. */
  const pickCaptions = async (value: string, failures: string[]): Promise<void> => {
    await unfold('best-captions')
    click(section().querySelector(`button[data-best-captions="${value}"]`), `the captions choice ${value}`)
    await frames()
    if (editor().bestClipsCaptions.choice !== value) failures.push(`the captions choice is ${editor().bestClipsCaptions.choice}, not ${value}`)
  }
  /** A card clipped and landed: its steps watched, the download collected, the graphics line waited for. */
  const clipAndLand = async (windowId: string, card: (typeof talkCards)[number]): Promise<{ at: Partial<Record<CardStepName, number>>; depth: number; jobId: string }> => {
    const before = harnessIngests.length
    click(clipItButton(windowId), 'the card’s Clip it')
    await until(() => harnessIngests.length > before || editor().bestClipsQuestion !== null, 3000, 'the card’s download being asked')
    if (editor().bestClipsQuestion !== null) throw new Error('the card asked a question')
    // The press itself sets the project's shape when the size differs (its own undo step, as cases 1 and 8 read
    // it), a moment after the download is asked: let it land before the depth is read, or it is counted as the
    // landing's. Found on the page, 2026-11-29: with case 8's 1:1 still chosen, cases 10 and 11 said "the landing
    // made 2 undo steps, not 1".
    await frames()
    const job = lastJob()!
    const depth = editor().past.length
    const watch = watchSteps(cardKey(editor().urlSource!.linkKey, card))
    try {
      await editor().collectIngest(job.id)
      await until(() => ended(windowId), 10_000, 'the graphics line ending')
    } finally {
      watch.stop()
    }
    await frames()
    return { at: watch.at, depth, jobId: job.id }
  }

  /* 9. Captions Smart 2 */
  await run(CLIP_IT_CASE_NAMES[9], async (failures) => {
    fresh()
    editor().setReframeHelper('missing')
    editor().openFoldout('clips')
    useEditor.setState({ bestClipsClipped: {} })
    // A new project's captions are on already: off first, so step 4's one update shows.
    editor().setCaptionsEnabled(false)
    await frames()
    await pickCaptions('smart2', failures)
    const { box, chip } = rowChip('best-captions')
    if (box.getAttribute('data-open') !== 'false') failures.push('the captions list did not fold after Smart 2')
    if (document.activeElement !== chip) failures.push('after Smart 2 the keyboard is not back on the Captions chip')
    if (!(chip.textContent ?? '').includes('Smart 2')) failures.push(`the captions chip reads "${chip.textContent}"`)
    const { at, depth } = await clipAndLand(talkCards[0].windowId, talkCards[0])
    const steps = stepsOn(talkCards[0].windowId)
    line(steps, 'captions', 'done', STEP_TEXT.captionsLooks2, failures)
    const captions = editor().project.captions
    if (!captions.enabled || captions.looks !== 'smart2') failures.push(`the captions read ${JSON.stringify(captions)}, not on with two looks in turn`)
    const undo = undoSteps(at, depth, { reframe: 0, captions: 1 }, failures)
    return { chip: chip.textContent, captions, steps, undo }
  })

  /* 10. Captions Custom: a larger size and Top */
  await run(CLIP_IT_CASE_NAMES[10], async (failures) => {
    fresh()
    editor().setReframeHelper('ready')
    editor().setReframeModel(null)
    harnessReframe.modelPresent = true
    editor().openFoldout('clips')
    useEditor.setState({ bestClipsClipped: {} })
    editor().setCaptionsEnabled(false)
    await frames()
    await pickCaptions('custom', failures)
    if (rowChip('best-captions').box.getAttribute('data-open') !== 'true') failures.push('Custom folded the captions list')
    const controls = section().querySelector('[data-best-captions-custom]')
    if (!controls) throw new Error('no Font, Size and Place under Custom')
    if (!controls.querySelector('select[data-best-captions-font]')) failures.push('no font list under Custom')
    const sizeBefore = (controls.querySelector('[data-best-captions-size]')?.textContent ?? '').trim()
    click(controls.querySelector('button[data-best-captions-larger]'), 'Custom’s Larger')
    await frames()
    click(section().querySelector('button[data-best-captions-place="top"]'), 'Custom’s Top')
    await frames()
    const sizeAfter = (section().querySelector('[data-best-captions-size]')?.textContent ?? '').trim()
    if (parseInt(sizeAfter, 10) !== parseInt(sizeBefore, 10) + 1) failures.push(`Larger took the size from ${sizeBefore} to ${sizeAfter}`)
    if (section().querySelector('button[data-best-captions-place="top"]')?.getAttribute('aria-pressed') !== 'true') failures.push('Top is not lit after pressing it')
    const chosen = { ...editor().bestClipsCaptions.custom }
    if (chosen.position !== 'top' || chosen.fontSize === undefined || chosen.fontFamily !== undefined) failures.push(`Custom keeps ${JSON.stringify(chosen)}`)
    const { at, depth } = await clipAndLand(talkCards[1].windowId, talkCards[1])
    const steps = stepsOn(talkCards[1].windowId)
    line(steps, 'reframe', 'done', STEP_TEXT.reframeDone, failures)
    line(steps, 'captions', 'done', STEP_TEXT.captionsCustom, failures)
    const captions = editor().project.captions
    const overrides = (captions.overrides ?? {}) as Record<string, unknown>
    if (overrides.fontSize !== chosen.fontSize || overrides.position !== 'top') failures.push(`the overrides read ${JSON.stringify(overrides)}`)
    if (captions.placement === 'smart') failures.push('Smart placement was switched on over a place chosen')
    if (!captions.enabled || captions.looks !== undefined) failures.push(`the captions read ${JSON.stringify(captions)}`)
    const undo = undoSteps(at, depth, { reframe: 1, captions: 1 }, failures)
    return { sizeBefore, sizeAfter, chosen, captions, steps, undo }
  })

  /* 11. Captions Smart 3 into an existing edit */
  await run(CLIP_IT_CASE_NAMES[11], async (failures) => {
    fresh()
    placeEdit()
    editor().setReframeHelper('missing')
    editor().openFoldout('clips')
    useEditor.setState({ bestClipsClipped: {} })
    editor().update((p) => ({ ...p, captions: { ...p.captions, enabled: true, placement: 'style', overrides: { fontSize: 99 } } }))
    await frames()
    await unfold('best-size')
    click(section().querySelector('button[data-best-size="16:9"]'), 'the 16:9 size')
    await frames()
    await pickCaptions('smart3', failures)
    const before = JSON.stringify(editor().project.captions)
    const { at, depth } = await clipAndLand(talkCards[2].windowId, talkCards[2])
    const steps = stepsOn(talkCards[2].windowId)
    line(steps, 'shape', 'done', shapeLine('already', '16:9'), failures)
    line(steps, 'captions', 'done', STEP_TEXT.captionsAlready, failures)
    const after = JSON.stringify(editor().project.captions)
    if (after !== before) failures.push(`the captions changed: ${before} → ${after}`)
    const undo = undoSteps(at, depth, { reframe: 0, captions: 0 }, failures)
    return { captions: editor().project.captions, steps, undo }
  })

  /* 12. Music: a song chosen as a person chooses it, laid under the card's clip at Clip it */
  let songPath = ''
  await run(CLIP_IT_CASE_NAMES[12], async (failures) => {
    fresh()
    editor().setReframeHelper('missing')
    editor().openFoldout('clips')
    useEditor.setState({ bestClipsClipped: {}, bestClipsSize: '9:16', bestClipsCaptions: ONE_LOOK, bestClipsMusic: MUSIC_OFF, bestClipsMusicRefused: false })
    harnessSong.seconds = 20
    harnessSong.unreadable = false
    await frames()
    const off = rowChip('best-music').chip
    if (off.getAttribute('data-lit') !== 'false') failures.push('"Music · Off" is lit')
    if (!(off.textContent ?? '').includes(BEST_CLIPS_MUSIC_OFF)) failures.push(`the Music chip reads "${off.textContent}" with nothing chosen`)
    await unfold('best-music')
    const given = harnessSong.chosen.length
    click(section().querySelector('button[data-best-music="choose"]'), 'Choose a song…')
    await until(() => editor().bestClipsMusic.song !== null, 3000, 'the song being chosen')
    await frames()
    if (harnessSong.chosen.length !== given + 1) failures.push(`the file dialog was asked ${harnessSong.chosen.length - given} times, not once`)
    songPath = harnessSong.chosen[harnessSong.chosen.length - 1] ?? ''
    const { box, chip } = rowChip('best-music')
    if (box.getAttribute('data-open') !== 'true') failures.push('Choose a song… folded the list')
    if (chip.getAttribute('data-lit') !== 'true') failures.push('the Music chip is not lit with a song chosen')
    if (!(chip.textContent ?? '').includes(chipName(harnessSong.name))) failures.push(`the Music chip reads "${chip.textContent}", not the song's name cut to "${chipName(harnessSong.name)}"`)
    if (!chip.title.includes(harnessSong.name)) failures.push('the song’s whole name is not in the chip’s tooltip')
    if (section().querySelector('button[data-best-music="song"]')?.getAttribute('aria-pressed') !== 'true') failures.push('the song is not lit in the list')
    if (editor().project.assets.some((a) => a.path === songPath)) failures.push('choosing the song imported it')
    const { at, depth, jobId } = await clipAndLand(talkCards[0].windowId, talkCards[0])
    const steps = stepsOn(talkCards[0].windowId)
    line(steps, 'music', 'done', STEP_TEXT.musicLaid, failures)
    const p = editor().project
    const card = p.clips.find((c) => c.assetId === `harness-best-${jobId}`)
    const music = musicClips(p)
    const lane = p.tracks.find((t) => t.id === music[0]?.trackId)
    if (!card) failures.push('the card’s clip is not on the timeline')
    if (music.length === 0) failures.push('no song on the timeline')
    if (!lane || lane.name !== MUSIC_LANE_NAME || lane.kind !== 'audio' || !lane.duck) failures.push(`the song’s lane is ${JSON.stringify(lane)}, not an audio track named ${MUSIC_LANE_NAME} marked to duck`)
    if (music.some((c) => c.volume !== MUSIC_LEVEL || c.trackId !== lane?.id)) failures.push('the song is not all on its lane at the music level')
    if (card && music.length > 0 && (music[0].start !== card.start || Math.max(...music.map(clipEnd)) !== clipEnd(card))) {
      failures.push(`the song runs ${music[0].start}–${Math.max(...music.map(clipEnd))}, not under the card’s clip ${card.start}–${clipEnd(card)}`)
    }
    if (card && projectDuration(p) !== clipEnd(card)) failures.push('the song made the project longer')
    if (p.assets.filter((a) => a.path === songPath).length !== 1) failures.push('the song is not in the project once')
    const undo = undoSteps(at, depth, { reframe: 0, captions: 0, music: 1 }, failures)
    return { chip: chip.textContent, steps, undo, music: music.map((c) => [c.start, c.duration, c.inPoint]) }
  })

  /* 13. a second card into the same project: the song laid again to the new end */
  await run(CLIP_IT_CASE_NAMES[13], async (failures) => {
    if (!songPath) throw new Error('case 12 chose no song')
    const lanes = editor().project.tracks.filter((t) => t.name === MUSIC_LANE_NAME).map((t) => t.id)
    const { at, depth, jobId } = await clipAndLand(talkCards[1].windowId, talkCards[1])
    const steps = stepsOn(talkCards[1].windowId)
    line(steps, 'shape', 'done', shapeLine('already', '9:16'), failures)
    line(steps, 'music', 'done', STEP_TEXT.musicAgain, failures)
    const p = editor().project
    const second = p.clips.find((c) => c.assetId === `harness-best-${jobId}`)
    const music = musicClips(p)
    const first = p.clips.filter((c) => c.trackId === second?.trackId).sort((a, b) => a.start - b.start)[0]
    if (!second) failures.push('the second card’s clip is not on the timeline')
    else if (music.length === 0 || Math.max(...music.map(clipEnd)) !== clipEnd(second) || music[0].start !== first.start) {
      failures.push(`the song runs ${music[0]?.start}–${Math.max(...music.map(clipEnd))}, not ${first?.start}–${clipEnd(second)}`)
    }
    const nowLanes = p.tracks.filter((t) => t.name === MUSIC_LANE_NAME).map((t) => t.id)
    if (nowLanes.length !== 1 || nowLanes[0] !== lanes[0] || music.some((c) => c.trackId !== lanes[0])) failures.push('the song moved to another lane, or a second lane was added')
    if (p.assets.filter((a) => a.path === songPath).length !== 1) failures.push('the song was imported twice')
    const undo = undoSteps(at, depth, { reframe: 0, captions: 0, music: 1 }, failures)
    return { steps, undo, music: music.map((c) => [c.start, c.duration, c.inPoint]) }
  })

  /* 14. a file with no sound refused, then Off and back */
  await run(CLIP_IT_CASE_NAMES[14], async (failures) => {
    const song = editor().bestClipsMusic.song
    if (!song) throw new Error('no song chosen to keep')
    harnessSong.unreadable = true
    await unfold('best-music')
    click(section().querySelector('button[data-best-music="choose"]'), 'Choose a song…')
    await until(() => editor().bestClipsMusicRefused, 3000, 'the file being refused')
    await frames()
    const refusal = section().querySelector('[data-best-music-refused]')
    if ((refusal?.textContent ?? '') !== BEST_CLIPS_MUSIC_REFUSED) failures.push(`the refusal reads "${refusal?.textContent ?? '(nothing)'}"`)
    if (editor().bestClipsMusic.song?.path !== song.path) failures.push('the refused file replaced the song')
    if (!(rowChip('best-music').chip.textContent ?? '').includes(chipName(song.name))) failures.push('the chip no longer names the song after the refusal')
    click(section().querySelector('button[data-best-music="off"]'), 'Off')
    await frames()
    const { box, chip } = rowChip('best-music')
    if (box.getAttribute('data-open') !== 'false') failures.push('Off did not fold the list')
    if (document.activeElement !== chip) failures.push('after Off the keyboard is not back on the Music chip')
    if (chip.getAttribute('data-lit') !== 'false' || !(chip.textContent ?? '').includes(BEST_CLIPS_MUSIC_OFF)) failures.push(`after Off the chip reads "${chip.textContent}", lit ${chip.getAttribute('data-lit')}`)
    if (section().querySelector('[data-best-music-refused]')) failures.push('the refusal line stayed after Off')
    await unfold('best-music')
    click(section().querySelector('button[data-best-music="song"]'), 'the song in the list')
    await frames()
    const back = rowChip('best-music').chip
    if (editor().bestClipsMusic.song?.path !== song.path || back.getAttribute('data-lit') !== 'true') failures.push('the song pressed in the list did not come back on, lit')
    return { chip: back.textContent }
  })
  return out
}

/* ------------------------------------------------------------------ run */

export async function runBestClipsCheck(): Promise<BestClipsCheckReport> {
  const started = performance.now()
  const cases: BestClipsCheckCase[] = []
  const s = editor()
  const kept = {
    urlSource: s.urlSource,
    ingest: s.ingest,
    pendingIngests: s.pendingIngests,
    bestClips: s.bestClips,
    bestClipsSize: s.bestClipsSize,
    bestClipsCaptions: s.bestClipsCaptions,
    bestClipsMusic: s.bestClipsMusic,
    bestClipsMusicRefused: s.bestClipsMusicRefused,
    bestClipsTransitions: s.bestClipsTransitions,
    bestClipsPicksText: s.bestClipsPicksText,
    bestClipsQuestion: s.bestClipsQuestion,
    bestClipsClipped: s.bestClipsClipped,
    project: s.project,
    past: s.past,
    future: s.future,
    dirty: s.dirty,
    projectPath: s.projectPath,
    aspect: s.aspect,
    playhead: s.playhead,
    selectedClipIds: s.selectedClipIds,
    selectedClipId: s.selectedClipId,
    lastGraphics: s.lastGraphics,
    shelfTool: s.shelfTool,
    foldout: s.foldout,
    foldDownOpen: s.foldDownOpen,
    reframeHelper: s.reframe.helper,
    reframeModel: s.reframe.model,
    modelPresent: harnessReframe.modelPresent
  }
  const original: Forge = { ...forge() }
  const restoreForge = (): void => {
    Object.assign(forge(), {
      directorStatus: original.directorStatus,
      directorComplete: original.directorComplete,
      collectIngest: original.collectIngest,
      saveProject: original.saveProject
    })
  }

  try {
    editor().setShelfTool('url')
    // The cards are in the fold-out panel: a page too narrow to open it beside the picture would fail every
    // pressed case alike, so it is said once, with the width, and the check stops.
    editor().openFoldout('clips')
    await frames()
    await frames()
    if (!editor().foldout.open) {
      throw new Error(
        `the page is too narrow to open the panel beside the picture (the picture row is ${Math.round(document.querySelector('[data-foldout]')?.closest('[data-group]')?.getBoundingClientRect().width ?? 0)} px; the panel needs 280 px beside 35 % of the picture): widen the window and run it again`
      )
    }
    editor().closeFoldout()
    editor().setIngest({ url: HARNESS_LINKS.talk, useRange: false, busy: false })
    useEditor.setState({ urlSource: null, tileFile: null, bestClips: initialBestClips(), bestClipsSize: '9:16', bestClipsCaptions: ONE_LOOK, bestClipsMusic: MUSIC_OFF, bestClipsMusicRefused: false, bestClipsTransitions: false, bestClipsPicksText: null, bestClipsQuestion: null, bestClipsClipped: {} })
    const talk = async (): Promise<void> => {
      useEditor.setState({ urlSource: null, bestClips: initialBestClips() })
      await editor().getTranscript()
      await until(() => editor().urlSource?.status === 'ready', 3000, 'Get transcript on the talk')
      await frames()
    }
    await talk()
    const base = editor().urlSource!
    for (const k of BEST_CLIPS_STUB_CASES) cases.push(await cardCase(k, base, original))
    restoreForge()
    cases.push(...(await clipItCases(original, talk)))
  } catch (err) {
    cases.push({ name: 'the check itself', ok: false, saw: { failures: [`stopped: ${err instanceof Error ? err.message : String(err)}`] } })
  } finally {
    restoreForge()
    harnessReframe.modelPresent = kept.modelPresent
    useEditor.setState({
      urlSource: kept.urlSource,
      ingest: kept.ingest,
      pendingIngests: kept.pendingIngests,
      bestClips: kept.bestClips,
      bestClipsSize: kept.bestClipsSize,
      bestClipsCaptions: kept.bestClipsCaptions,
      bestClipsMusic: kept.bestClipsMusic,
      bestClipsMusicRefused: kept.bestClipsMusicRefused,
      bestClipsTransitions: kept.bestClipsTransitions,
      bestClipsPicksText: kept.bestClipsPicksText,
      bestClipsQuestion: kept.bestClipsQuestion,
      bestClipsClipped: kept.bestClipsClipped,
      project: kept.project,
      past: kept.past,
      future: kept.future,
      dirty: kept.dirty,
      projectPath: kept.projectPath,
      aspect: kept.aspect,
      playhead: kept.playhead,
      selectedClipIds: kept.selectedClipIds,
      selectedClipId: kept.selectedClipId,
      lastGraphics: kept.lastGraphics,
      foldout: kept.foldout,
      foldDownOpen: kept.foldDownOpen
    })
    editor().setReframeHelper(kept.reframeHelper)
    editor().setReframeModel(kept.reframeModel)
    editor().setShelfTool(kept.shelfTool)
    await sleep(0)
  }
  const expected = BEST_CLIPS_CHECK_CASES
  if (cases.length !== expected) cases.push({ name: `the number of cases: ${expected}`, ok: false, saw: { ran: cases.length } })
  return { ok: cases.every((c) => c.ok), cases, ms: Math.round(performance.now() - started) }
}

export function installBestClipsCheck(): void {
  ;(window as unknown as { __forgeBestClipsCheck: typeof runBestClipsCheck }).__forgeBestClipsCheck = runBestClipsCheck
}
