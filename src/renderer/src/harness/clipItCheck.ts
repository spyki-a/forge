/**
 * Clip it from a link's transcript, and a timeline clip cut to its words,
 * clicked through in the running page (docs/CLIPS.md §3b.8: the URL tile's
 * half, then the Transcript tile's, §3b.6).
 *
 * Since the clip maker's layout (2026-11-27) the words are not in either
 * tile: the URL tile keeps Get transcript and its status lines, and the rows,
 * the chips, the run's line, Clip download and Add another clip are the
 * fold-out panel's Transcript tab beside the picture, which opens by itself
 * when Get transcript's words arrive; the Transcript tile is one line and a
 * toggle, and opening it opens the tab on the selected clip's transcript.
 * So every step below finds the link box, Get and Get transcript in the URL
 * tile, and the words in the panel — and checks the tile holds no row.
 *
 *   await window.__forgeClipItCheck()   → the report, or throws with every failure
 *
 * Against the bridge's stubs: the twelve-row talk with three chapters, a link
 * with no captions, and a download that only records its request and the argv
 * main would spawn (bridge.ts `harnessIngests`). Everything is pressed on the
 * screen — the panel is the thing under examination — and read back from the
 * store and the bridge:
 *
 *   1. Get transcript on the talk → twelve rows, in the panel, which opened
 *      on them by itself; none in the URL tile.
 *   2. Rows 3–6 by a click and a shift-click → the run is those rows' words,
 *      and the line under the rows says its range's length.
 *   2b. The arrow keys on the focused Start and End, across a row's edge each
 *      way → a word a press, the handle still focused after it moved rows, and
 *      the window's own arrows (the playhead) not reached.
 *   3. Cleared, then the Start and End handles dragged onto the same words → the
 *      same run, so the same range.
 *   3b. Rows 3–6, Start dragged into row 2's middle, then row 7 shift-clicked →
 *      the dragged start kept, not the clicked row's.
 *   4. The second chapter's chip → `runOfChapter`'s run.
 *   4b. With the words on screen, Get reads "Full download", is not the
 *      accent button, and Enter in the link box starts nothing — and both
 *      buttons' labels are measured: one line each, and their widths.
 *   5. Rows 3–6 again, Clip download → one job, exact, with exactly the run's
 *      range, its argv holding one `--download-sections` (counted with `filter`).
 *   6. Add another clip → the rows kept, the run cleared, no job started.
 *   7. Rows 8–9, Clip download → a second job, its argv holding one
 *      `--download-sections`, and that one is rows 8–9's, not the first's.
 *   8. The no-caption link → "This video has no captions" and the line
 *      pointing at Transcribe with Whisper; that button greyed (no AI helper)
 *      with its one "needs the AI helper" pointer titled "install it in
 *      Settings"; no "Listen to it" (piece 3 of the clip maker's lane 2
 *      built the press it stood for); and a chapter chip setting From and To,
 *      which are typed fields again.
 *   9. The Transcript tile, opened by its tile in the Shelf's strip: a clip of
 *      the same talk's words on the timeline at 2× (an offline asset — the
 *      panel reads only its transcript), selected → the panel opened on its
 *      words,
 *      twelve rows, each row's time where it is on the TIMELINE (half its
 *      source time); rows 3–6 by a click and a shift-click → the run, the
 *      playhead on the cut's first frame and the cut's length under the rows;
 *      Cut to these words → the clip's in-point and length exactly
 *      `clipToRange`'s, its start unmoved, every kept frame showing the source
 *      it showed before, one undo step more; one undo → the clip as it was.
 *      And measured, with the dock open, as the tab opens and with the run
 *      picked: Cut to these words is never drawn over Listen for. And the
 *      spot the user named (2026-11-27: "when i click on the current clip …
 *      its own custom setting is overlapping … like find graphics"): a clip
 *      selected, the dock open, the Transcript tile open, Find graphics
 *      pressed and its run ended — Find graphics and the Graphics section sit
 *      inside the panel, clear of the Trimmer dock.
 *
 * Run it in the FRONTED tab on a freshly loaded page: React's updates are
 * waited for with animation frames, which a background tab never runs. The
 * store and the Shelf are put back afterwards; the bridge's record of the two
 * jobs stays, and says what was asked.
 */

import type { Transcript } from '@shared/transcript'
import { formatMark, type Range } from '@shared/ingest/section'
import { rowOfWord, rowsOf, runFromRows, runOfChapter, runRange, type WordRun } from '@shared/ingest/wordRun'
import { clipSourceWindow, clipToRange, clipWords, cutFrames } from '@shared/edit/clipIt'
import { sourceFrameFor, timelineFrameAt, type Clip, type MediaAsset } from '@shared/timeline'
import { useEditor } from '../store'
import { NEEDS_THE_HELPER, POINTER_TITLE, THIS_PACK } from '../components/SettingsPanel'
import { rowStamp } from '../components/tools/TranscriptRows'
import { NO_CAPTIONS_WHISPER, WHISPER_BUTTON } from '../components/tools/LinkTranscript'
import { HARNESS_LINKS, harnessIngests, type HarnessIngest } from './bridge'

export interface ClipItJobSeen {
  range: Range | null
  exact: boolean
  /** How many `--download-sections` its argv holds. */
  sections: number
  /** The section's value, `*<start>-<end>` in seconds. */
  section: string | null
  /** The words it will land with: the run, and the range they shift by. */
  run: WordRun | null
}

/** What each step saw; a step a failure stopped short of stays null. */
export interface ClipItReport {
  rows: number | null
  picked: { run: WordRun | null; expected: WordRun; line: string; lineExpected: string } | null
  /** Each key press: the key, the handle, the run after it, and whether that handle still had the focus. */
  keys: { presses: { key: string; which: string; run: WordRun | null; focused: boolean }[]; playheadCalls: number } | null
  handles: { run: WordRun | null; range: Range | null; sameAsPicked: boolean } | null
  anchor: { dragged: WordRun | null; extended: WordRun | null; expected: WordRun | null } | null
  chapter: { title: string; run: WordRun | null; expected: WordRun | null } | null
  /** Get while the words are shown, and its label measured beside the link box; and Clip download's. */
  fullDownload: {
    label: string
    accent: boolean
    enterStarted: number
    /** The URL tile's column, the button, and the link box beside it — px. */
    column: number
    width: number
    box: number
    lines: number
    clip: { label: string; width: number; lines: number }
  } | null
  first: ClipItJobSeen | null
  another: { rows: number; run: WordRun | null; jobsStarted: number } | null
  second: ClipItJobSeen | null
  noCaptions: { notice: boolean; pointsAtWhisper: boolean; whisperDisabled: boolean; noListen: boolean; reason: string | null; fieldsEditable: boolean } | null
  /** The Transcript tile's half (§3b.6). */
  tile: {
    rows: number
    /** Row 3's time on screen, and what it should be at 2×. */
    stamp: string
    stampExpected: string
    run: WordRun | null
    expected: WordRun
    playhead: number
    line: string
    before: Edges
    after: Edges
    expectedAfter: Edges
    undoSteps: number
    undone: Edges
    /** Cut to these words against Listen for, as the tab opens and with a run picked. */
    layout: { idle: CutLayout; picked: CutLayout }
    /** Find graphics pressed with the dock open: where its section sits. */
    find: FindLayout
  } | null
  failures: string[]
  ms: number
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const editor = (): ReturnType<typeof useEditor.getState> => useEditor.getState()

async function frames(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await new Promise<void>((resolve, reject) => {
      timer = setTimeout(
        () => reject(new Error('clip-it check: requestAnimationFrame did not fire in 3 s — bring the harness tab to the front')),
        3000
      )
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    })
  } finally {
    clearTimeout(timer)
  }
}

/** Wait for `test` to hold, a frame at a time, up to `ms`. */
async function until<T>(test: () => T | null | undefined | false, ms: number, what: string): Promise<T> {
  const stop = performance.now() + ms
  for (;;) {
    const value = test()
    if (value) return value
    if (performance.now() > stop) throw new Error(`clip-it check: ${what} did not happen in ${ms / 1000} s`)
    await frames()
  }
}

/** The tile the steps are in: the URL tile for 1–8, the Transcript tile for 9. */
let tool: 'url' | 'transcript' = 'url'

/** That tile's panel in the Shelf: the link box, Get and Get transcript; the Transcript tile's line and toggle. */
function panel(): Element {
  const found = document.querySelectorAll(`[data-shelf-tool="${tool}"] [data-shelf-panel]`)
  if (found.length !== 1) throw new Error(`clip-it check: expected the ${tool} tile's panel, found ${found.length}`)
  return found[0]
}

/** The fold-out panel's Transcript tab, beside the picture: the words, whichever they are; null while it is not open on them. */
function tabBody(): Element | null {
  const found = document.querySelectorAll('[data-foldout-body="transcript"]')
  return found.length === 1 ? found[0] : null
}

/** A button by its words, in the tile or in the panel beside the picture. */
function button(text: string): HTMLButtonElement | null {
  const among = [panel(), tabBody()].filter((root): root is Element => root !== null)
  return among.flatMap((root) => [...root.querySelectorAll('button')]).find((b) => (b.textContent ?? '').trim() === text) ?? null
}

function press(text: string): HTMLButtonElement {
  const b = button(text)
  if (!b) throw new Error(`clip-it check: no "${text}" button in the ${tool} tile or the panel beside the picture`)
  b.click()
  return b
}

/** How many lines a button's label takes: the distinct tops of its TEXT's boxes (the icon beside it is not a line). */
function labelLines(b: Element | null): number {
  if (!b) return 0
  const tops = new Set<number>()
  const walker = document.createTreeWalker(b, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!(node.nodeValue ?? '').trim()) continue
    const range = document.createRange()
    range.selectNodeContents(node)
    for (const r of range.getClientRects()) if (r.width > 0 && r.height > 0) tops.add(Math.round(r.top))
  }
  return tops.size
}

const px = (el: Element | null): number => (el ? Math.round(el.getBoundingClientRect().width * 10) / 10 : 0)

const rowsBox = (): Element | null => tabBody()?.querySelector('[data-transcript-rows]') ?? null
const rowCount = (): number => rowsBox()?.querySelectorAll('[data-row]').length ?? 0

function rowTime(index: number): HTMLElement {
  const el = rowsBox()?.querySelector<HTMLElement>(`[data-row-time="${index}"]`)
  if (!el) throw new Error(`clip-it check: row ${index + 1} has no time to click`)
  return el
}

/** A click and a shift-click on two rows' times — 0-based. */
async function pickRows(a: number, b: number): Promise<void> {
  rowTime(a).click()
  await frames()
  rowTime(b).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }))
  await frames()
}

/** A handle dragged on the rows' box to `y`, as the pointer would. */
async function drag(which: 'start' | 'end', y: () => number): Promise<void> {
  const box = rowsBox()
  const handle = box?.querySelector<HTMLElement>(`[data-handle="${which}"]`)
  if (!box || !handle) throw new Error(`clip-it check: no ${which} handle on the rows`)
  const at = handle.getBoundingClientRect()
  const init = { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1 }
  handle.dispatchEvent(new PointerEvent('pointerdown', { ...init, clientX: at.left + 2, clientY: at.top + 2 }))
  await frames()
  box.dispatchEvent(new PointerEvent('pointermove', { ...init, clientX: at.left + 2, clientY: y() }))
  await frames()
  box.dispatchEvent(new PointerEvent('pointerup', { ...init, buttons: 0, clientX: at.left + 2, clientY: y() }))
  await frames()
}

function rowBox(index: number): DOMRect {
  const el = rowsBox()?.querySelector(`[data-row="${index}"]`)
  if (!el) throw new Error(`clip-it check: no row ${index + 1}`)
  return el.getBoundingClientRect()
}

const same = (a: WordRun | null | undefined, b: WordRun | null | undefined): boolean =>
  Boolean(a && b && a.from === b.from && a.to === b.to)

function seen(job: HarnessIngest | undefined): ClipItJobSeen | null {
  if (!job) return null
  const at = job.args.indexOf('--download-sections')
  return {
    range: job.request.range ?? null,
    exact: job.request.exact === true,
    sections: job.args.filter((arg) => arg === '--download-sections').length,
    section: at >= 0 ? (job.args[at + 1] ?? null) : null,
    run: job.clip?.transcriptFrom.run ?? null
  }
}

const sectionOf = (range: Range): string => `*${(range.startMs / 1000).toFixed(3)}-${(range.endMs / 1000).toFixed(3)}`

export async function runClipItCheck(): Promise<ClipItReport> {
  const started = performance.now()
  const failures: string[] = []
  const expect = (ok: boolean, what: string): void => {
    if (!ok) failures.push(what)
  }
  const report: ClipItReport = {
    rows: null,
    picked: null,
    keys: null,
    handles: null,
    anchor: null,
    chapter: null,
    fullDownload: null,
    first: null,
    another: null,
    second: null,
    noCaptions: null,
    tile: null,
    failures,
    ms: 0
  }

  const before = editor()
  const kept = {
    urlSource: before.urlSource,
    ingest: before.ingest,
    pendingIngests: before.pendingIngests,
    shelfTool: before.shelfTool,
    helperStatus: before.helperStatus,
    // The Transcript tile's half adds an asset and a clip, and undoes: all put back.
    project: before.project,
    past: before.past,
    future: before.future,
    dirty: before.dirty,
    playhead: before.playhead,
    selectedClipIds: before.selectedClipIds,
    selectedClipId: before.selectedClipId,
    clipRun: before.clipRun,
    foldout: before.foldout,
    lastGraphics: before.lastGraphics
  }
  const jobsBefore = harnessIngests.length

  try {
    tool = 'url'
    editor().setShelfTool('url')
    // No AI helper: Transcribe with Whisper says it needs one (a pointer to Settings).
    editor().setHelperStatus({
      state: 'absent',
      offer: { supported: true, kind: 'install', bytes: THIS_PACK.bytes, bytesOnDisk: THIS_PACK.bytesOnDisk, hosts: THIS_PACK.hosts }
    })
    editor().setIngest({ url: HARNESS_LINKS.talk, useRange: false, busy: false })
    useEditor.setState({ urlSource: null, tileFile: null })
    // Shut, so step 1 sees the words arriving open it.
    editor().closeFoldout()
    await frames()

    /* 1. Get transcript → rows, beside the picture: the panel opens on them by itself */
    press('Get transcript')
    await until(() => editor().urlSource?.status === 'ready', 3000, 'Get transcript fetching the words')
    const opened = await until(
      () => rowCount() > 0 || (!editor().foldout.open && 'refused'),
      3000,
      'the panel beside the picture opening on the link’s words'
    )
    if (opened === 'refused') {
      throw new Error(
        `the page is too narrow to open the panel beside the picture (the picture row is ${Math.round(document.querySelector('[data-foldout]')?.closest('[data-group]')?.getBoundingClientRect().width ?? 0)} px; the panel needs 280 px beside 35 % of the picture): widen the window and run it again`
      )
    }
    const t: Transcript = editor().urlSource!.transcript!
    const rows = rowCount()
    report.rows = rows
    expect(rows === 12, `Get transcript showed ${rows} rows, not 12`)
    expect(rows === rowsOf(t).length, `${rows} rows on screen for ${rowsOf(t).length} in the transcript`)
    expect(
      editor().foldout.open && editor().foldout.tab === 'transcript' && document.querySelector('[data-foldout-words="link"]') !== null,
      `the panel is not open on the link’s words after Get transcript (${JSON.stringify(editor().foldout)})`
    )
    // The URL tile keeps the short things: no row, chip, run line or Clip download of the link's there.
    expect(panel().querySelector('[data-transcript-rows], [data-chapter]') === null, 'the URL tile still draws the link’s rows or chapter chips')
    expect(
      ![...panel().querySelectorAll('button')].some((b) => (b.textContent ?? '').trim() === 'Clip download'),
      'the URL tile still draws Clip download'
    )
    expect(panel().querySelector('[data-link-transcript-toggle][aria-pressed="true"]') !== null, 'the URL tile’s Transcript toggle is not there, pressed, while the panel shows the link’s words')

    /* 2. rows 3–6 by click and shift-click */
    await pickRows(2, 5)
    const expected = runFromRows(t, 2, 5)
    const pickedRun = editor().urlSource?.run ?? null
    const line = [...(tabBody()?.querySelectorAll('p') ?? [])].find((p) => (p.textContent ?? '').endsWith('selected'))?.textContent ?? ''
    const expectedRange = runRange(t, expected)
    const lineExpected = `${formatMark(expectedRange.endMs - expectedRange.startMs)} selected`
    report.picked = { run: pickedRun, expected, line: line.trim(), lineExpected }
    expect(same(pickedRun, expected), `rows 3–6 picked ${JSON.stringify(pickedRun)}, not ${JSON.stringify(expected)}`)
    expect(line.trim() === lineExpected, `the run's length line reads "${line.trim()}", not "${lineExpected}"`)

    /* 2b. the arrow keys on a focused handle, across a row's edge each way */
    {
      const rowsOfT = rowsOf(t)
      const presses: { key: string; which: string; run: WordRun | null; focused: boolean }[] = []
      // The window's arrows step the playhead (App.tsx's tinykeys): counted, not run, while the keys are pressed.
      let playheadCalls = 0
      const realPlayhead = editor().setPlayhead
      useEditor.setState({ setPlayhead: () => void playheadCalls++ })
      try {
        const press = async (which: 'start' | 'end', key: string): Promise<void> => {
          const target = document.activeElement
          if (!(target instanceof HTMLElement) || target.getAttribute('data-handle') !== which) {
            throw new Error(`the ${which} handle does not have the focus before ${key}`)
          }
          target.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true }))
          await frames()
          await frames()
          const now = document.activeElement
          presses.push({
            key,
            which,
            run: editor().urlSource?.run ?? null,
            focused: now instanceof HTMLElement && now.getAttribute('data-handle') === which
          })
        }
        // Start sits on row 3's first word (18): up into row 2's last, up again, then down twice back into row 3.
        rowsBox()?.querySelector<HTMLElement>('[data-handle="start"]')?.focus()
        await press('start', 'ArrowUp')
        await press('start', 'ArrowUp')
        await press('start', 'ArrowDown')
        await press('start', 'ArrowDown')
        // End sits on row 6's last word (53): right into row 7, then left back.
        rowsBox()?.querySelector<HTMLElement>('[data-handle="end"]')?.focus()
        await press('end', 'ArrowRight')
        await press('end', 'ArrowLeft')
      } catch (err) {
        failures.push(`keys: ${err instanceof Error ? err.message : String(err)}`)
      } finally {
        useEditor.setState({ setPlayhead: realPlayhead })
      }
      report.keys = { presses, playheadCalls }
      const want = [
        { from: expected.from - 1, to: expected.to },
        { from: expected.from - 2, to: expected.to },
        { from: expected.from - 1, to: expected.to },
        expected,
        { from: expected.from, to: expected.to + 1 },
        expected
      ]
      expect(presses.length === want.length, `${presses.length} of ${want.length} key presses were made`)
      presses.forEach((p, i) => {
        expect(same(p.run, want[i]), `${p.key} on ${p.which} gave ${JSON.stringify(p.run)}, not ${JSON.stringify(want[i])}`)
        expect(p.focused, `${p.key} on ${p.which} (to word ${p.which === 'start' ? want[i]?.from : want[i]?.to}) left the focus on ${document.activeElement?.tagName ?? 'nothing'}`)
      })
      // The presses that crossed a row's edge are the ones a lost focus would show at.
      expect(rowOfWord(rowsOfT, expected.from - 1) !== rowOfWord(rowsOfT, expected.from), 'the Start presses did not cross a row')
      expect(rowOfWord(rowsOfT, expected.to + 1) !== rowOfWord(rowsOfT, expected.to), 'the End presses did not cross a row')
      expect(playheadCalls === 0, `a handle's arrow keys also moved the playhead ${playheadCalls} times`)
    }

    /* 3. cleared, then the handles dragged onto the same words */
    editor().setUrlRun(null)
    await frames()
    await drag('start', () => rowBox(2).top + 1)
    await drag('end', () => rowBox(5).bottom - 1)
    const dragged = editor().urlSource?.run ?? null
    expect(same(dragged, expected), `the handles dragged to rows 3–6 picked ${JSON.stringify(dragged)}, not ${JSON.stringify(expected)}`)
    const draggedRange = dragged ? runRange(t, dragged) : null
    const pickedRange = runRange(t, expected)
    const sameRange = Boolean(draggedRange && draggedRange.startMs === pickedRange.startMs && draggedRange.endMs === pickedRange.endMs)
    report.handles = { run: dragged, range: draggedRange, sameAsPicked: sameRange }
    expect(sameRange, 'the handles’ range differs from the click’s')

    /* 3b. rows 3–6 clicked, Start dragged into row 2's middle, row 7 shift-clicked: the dragged start stays */
    await pickRows(2, 5)
    await drag('start', () => {
      const box = rowBox(1)
      return box.top + 0.5 * (box.bottom - box.top)
    })
    const anchorDragged = editor().urlSource?.run ?? null
    rowTime(6).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }))
    await frames()
    const anchorExtended = editor().urlSource?.run ?? null
    const anchorExpected = anchorDragged ? { from: anchorDragged.from, to: rowsOf(t)[6].words[1] } : null
    report.anchor = { dragged: anchorDragged, extended: anchorExtended, expected: anchorExpected }
    expect(
      Boolean(anchorDragged && rowOfWord(rowsOf(t), anchorDragged.from) === 1 && anchorDragged.from > rowsOf(t)[1].words[0]),
      `Start dragged into row 2's middle landed on ${JSON.stringify(anchorDragged)}`
    )
    expect(same(anchorExtended, anchorExpected), `row 7 shift-clicked after the drag gave ${JSON.stringify(anchorExtended)}, not ${JSON.stringify(anchorExpected)}`)

    /* 4. the second chapter's chip */
    const chapter = editor().urlSource?.meta?.chapters[1] ?? null
    const chip = tabBody()?.querySelector<HTMLElement>('[data-chapter="1"]') ?? null
    if (!chapter || !chip) failures.push('no second chapter chip')
    else {
      chip.click()
      await frames()
    }
    const chapterRun = editor().urlSource?.run ?? null
    const chapterExpected = chapter ? runOfChapter(t, chapter) : null
    report.chapter = { title: chapter?.title ?? '', run: chapterRun, expected: chapterExpected }
    expect(same(chapterRun, chapterExpected), `the chapter chip picked ${JSON.stringify(chapterRun)}, not ${JSON.stringify(chapterExpected)}`)

    /* 4b. with the words on screen, Get reads Full download, and Enter does not press it; both labels measured */
    {
      const get = panel().querySelector<HTMLButtonElement>('button[data-get]')
      const box = panel().querySelector<HTMLInputElement>('input[placeholder="Paste a video link"]')
      const before = harnessIngests.length
      box?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }))
      await frames()
      const clip = button('Clip download')
      const fullDownload = {
        label: (get?.textContent ?? '').trim(),
        accent: Boolean(get?.className.includes('bg-accent-500')),
        enterStarted: harnessIngests.length - before,
        column: px(panel()),
        width: px(get),
        box: px(box),
        lines: labelLines(get),
        clip: { label: (clip?.textContent ?? '').trim(), width: px(clip), lines: labelLines(clip) }
      }
      report.fullDownload = fullDownload
      expect(Boolean(box), 'no link box in the URL tile')
      expect(fullDownload.label === 'Full download', `Get reads "${fullDownload.label}" while the words are shown`)
      expect(!fullDownload.accent, 'Get is still the accent button while the words are shown')
      expect(fullDownload.enterStarted === 0, `Enter in the link box started ${fullDownload.enterStarted} downloads while the words are shown`)
      expect(fullDownload.lines === 1, `"Full download" takes ${fullDownload.lines} lines`)
      expect(fullDownload.clip.label === 'Clip download', `Clip it's button reads "${fullDownload.clip.label}"`)
      expect(fullDownload.clip.lines === 1, `"Clip download" takes ${fullDownload.clip.lines} lines`)
    }

    /* 5. rows 3–6, Clip download → one job with exactly that range */
    await pickRows(2, 5)
    press('Clip download')
    await until(() => harnessIngests.length > jobsBefore && editor().urlSource?.clipped, 3000, 'Clip it starting a job')
    const first = seen(harnessIngests[jobsBefore])
    report.first = first
    expect(harnessIngests.length === jobsBefore + 1, `Clip it started ${harnessIngests.length - jobsBefore} jobs, not 1`)
    expect(first?.exact === true, 'Clip it’s job is not an exact cut')
    expect(
      first?.range?.startMs === pickedRange.startMs && first?.range?.endMs === pickedRange.endMs,
      `Clip it asked for ${JSON.stringify(first?.range)}, not the run's ${JSON.stringify(pickedRange)}`
    )
    expect(first?.sections === 1, `Clip it's argv holds ${first?.sections} --download-sections, not 1`)
    expect(first?.section === sectionOf(pickedRange), `Clip it's section is ${first?.section}, not ${sectionOf(pickedRange)}`)
    expect(same(first?.run, expected), 'Clip it’s job does not carry the run’s words')

    /* 6. Add another clip → rows kept, run cleared, nothing started */
    press('Add another clip')
    await frames()
    const another = { rows: rowCount(), run: editor().urlSource?.run ?? null, jobsStarted: harnessIngests.length - jobsBefore - 1 }
    report.another = another
    expect(another.rows === rows, `Add another clip left ${another.rows} rows`)
    expect(another.run === null, 'Add another clip kept the run')
    expect(another.jobsStarted === 0, `Add another clip started ${another.jobsStarted} jobs`)
    expect(button('Clip download') !== null, 'Clip download is not offered again after Add another clip')

    /* 7. rows 8–9, Clip download → a second job, one section, its own */
    await pickRows(7, 8)
    const secondRange = runRange(t, runFromRows(t, 7, 8))
    press('Clip download')
    await until(() => harnessIngests.length > jobsBefore + 1, 3000, 'the second Clip it starting a job')
    const second = seen(harnessIngests[jobsBefore + 1])
    report.second = second
    expect(harnessIngests.length === jobsBefore + 2, `the second Clip it left ${harnessIngests.length - jobsBefore} jobs, not 2`)
    expect(second?.sections === 1, `the second job's argv holds ${second?.sections} --download-sections, not 1`)
    expect(second?.section === sectionOf(secondRange), `the second job's section is ${second?.section}, not rows 8–9's ${sectionOf(secondRange)}`)
    expect(second?.section !== first?.section, 'the second job asked for the first one’s section')

    /* 8. the no-caption link */
    editor().setIngest({ url: HARNESS_LINKS.noCaptions })
    await frames()
    press('Get transcript')
    await until(() => editor().urlSource?.status === 'none', 3000, 'the no-caption link reading as no captions')
    await frames()
    const texts = [...panel().querySelectorAll('p, span')].map((el) => (el.textContent ?? '').trim())
    const whisper = button(WHISPER_BUTTON)
    // The reason is a pointer to Settings now (00e431b), a button, not a span: one, with its words and its title.
    const pointers = [...panel().querySelectorAll<HTMLElement>('[data-helper-pointer]')]
    const pointer = pointers.length === 1 ? pointers[0] : null
    const reason = pointer && (pointer.textContent ?? '').trim() === NEEDS_THE_HELPER && pointer.title === POINTER_TITLE ? NEEDS_THE_HELPER : null
    panel().querySelector<HTMLElement>('[data-chapter="0"]')?.click()
    await frames()
    const from = panel().querySelector<HTMLInputElement>('input[aria-label^="From"]')
    const noCaptions = {
      notice: texts.includes('This video has no captions'),
      pointsAtWhisper: texts.includes(NO_CAPTIONS_WHISPER),
      whisperDisabled: whisper?.disabled === true,
      noListen: [...panel().querySelectorAll('button')].every((b) => (b.textContent ?? '').trim() !== 'Listen to it'),
      reason,
      fieldsEditable: Boolean(from && !from.readOnly && editor().ingest.useRange)
    }
    report.noCaptions = noCaptions
    expect(noCaptions.notice, 'the no-caption link does not say "This video has no captions"')
    expect(noCaptions.pointsAtWhisper, `the no-caption link does not say "${NO_CAPTIONS_WHISPER}"`)
    expect(noCaptions.whisperDisabled, 'Transcribe with Whisper is not greyed with no AI helper')
    expect(noCaptions.noListen, 'M0’s Listen to it is still drawn')
    expect(reason !== null, `Transcribe with Whisper does not point to Settings with "${NEEDS_THE_HELPER}" titled "${POINTER_TITLE}" (${pointers.length} pointers)`)
    expect(noCaptions.fieldsEditable, 'From and To are not typed fields for the no-caption link')
    expect(document.querySelector('[data-foldout-words="link"] [data-transcript-rows]') === null, 'the no-caption link shows rows beside the picture')
    expect(panel().querySelector('[data-transcript-rows]') === null, 'the no-caption link shows rows in the URL tile')

    /* 9. the Transcript tile: a clip of the talk's words at 2×, rows picked, Cut to these words, one undo */
    report.tile = await transcriptTile(t, expect)
  } catch (err) {
    // A step that could not go on: said after what had already failed, which is usually why.
    failures.push(`stopped: ${err instanceof Error ? err.message : String(err)}`)
  } finally {
    tool = 'url'
    useEditor.setState({
      urlSource: kept.urlSource,
      ingest: kept.ingest,
      pendingIngests: kept.pendingIngests,
      project: kept.project,
      past: kept.past,
      future: kept.future,
      dirty: kept.dirty,
      playhead: kept.playhead,
      selectedClipIds: kept.selectedClipIds,
      selectedClipId: kept.selectedClipId,
      clipRun: kept.clipRun,
      foldout: kept.foldout,
      lastGraphics: kept.lastGraphics
    })
    editor().setHelperStatus(kept.helperStatus)
    editor().setShelfTool(kept.shelfTool)
    await sleep(0)
  }

  report.ms = Math.round(performance.now() - started)
  if (failures.length > 0) {
    throw Object.assign(new Error(`clip-it check: ${failures.length} failed — ${failures.join('; ')}`), { report })
  }
  return report
}

/** Where Cut to these words sits against Listen for, px: the button's bottom never below the block's top. */
export interface CutLayout {
  /** The panel's Transcript tab (its body, the scroll box), and its height and content height. */
  column: number
  height: number
  scrollHeight: number
  /** Whether the dock is on screen in the left column. */
  dock: boolean
  buttonBottom: number
  listenTop: number
  /** The tab's visible bottom, with its scroll at the top. */
  tileBottom: number
  clear: boolean
  /** The button on screen in the tile as it is, unscrolled — not below every row. */
  visible: boolean
}

/**
 * The review's geometry (2026-10-07): in the 240 px column with the dock open,
 * the rows' block was given 137.5 px of the 176 it needs, and the button was
 * drawn over Listen for — in the state the tile OPENS in, the hint three lines
 * long. `.click()` cannot see that; this measures it, now in the panel beside
 * the picture, whose height is the picture's.
 */
function cutLayout(): CutLayout {
  const cut = button('Cut to these words')
  // The tab's own scroll box: the fold-out's body.
  const box = tabBody()
  if (!box) throw new Error('clip-it check: the panel beside the picture is not open on the Transcript tab')
  const listen = box.querySelector('label[for="forge-vocabulary"]')?.parentElement ?? null
  box.scrollTop = 0
  const b = cut?.getBoundingClientRect()
  const l = listen?.getBoundingClientRect()
  const t = box.getBoundingClientRect()
  const round = (n: number | undefined): number => (n === undefined ? -1 : Math.round(n * 10) / 10)
  return {
    column: px(box),
    height: box.clientHeight,
    scrollHeight: box.scrollHeight,
    dock: document.querySelector('[data-dock]') !== null,
    buttonBottom: round(b?.bottom),
    listenTop: round(l?.top),
    tileBottom: round(t.top + box.clientHeight),
    clear: Boolean(b && l && b.height > 0 && b.bottom <= l.top + 0.5),
    visible: Boolean(b && b.height > 0 && b.bottom <= t.top + box.clientHeight + 0.5)
  }
}

/**
 * Where Find graphics and its section sit, px, with a clip selected, the
 * Trimmer dock open in the left column and the Transcript tile open: inside
 * the panel beside the picture, across its width, and nowhere over the dock.
 */
export interface FindLayout {
  /** The panel's body and the dock, left/top/right/bottom. */
  body: [number, number, number, number]
  dock: [number, number, number, number] | null
  /** The Find graphics button and the Graphics section. */
  button: [number, number, number, number]
  section: [number, number, number, number]
  /** Inside the body's left and right edges. */
  inside: boolean
  /** Not over the dock, either of them. */
  clearOfDock: boolean
}

const rect = (el: Element | null): [number, number, number, number] | null => {
  if (!el) return null
  const r = el.getBoundingClientRect()
  const n = (v: number): number => Math.round(v * 10) / 10
  return [n(r.left), n(r.top), n(r.right), n(r.bottom)]
}
const overlaps = (a: [number, number, number, number], b: [number, number, number, number]): boolean =>
  a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]

function findLayout(): FindLayout {
  const body = rect(tabBody())
  const button = rect(document.querySelector('[data-foldout-body="transcript"] [data-find-graphics]'))
  const section = rect(document.querySelector('[data-foldout-body="transcript"] [data-transcript-graphics]'))
  if (!body || !button || !section) throw new Error('clip-it check: no Find graphics in the panel beside the picture')
  const dock = rect(document.querySelector('[data-dock]'))
  const within = (r: [number, number, number, number]): boolean => r[0] >= body[0] - 0.5 && r[2] <= body[2] + 0.5
  return {
    body,
    dock,
    button,
    section,
    inside: within(button) && within(section),
    clearOfDock: dock === null || (!overlaps(button, dock) && !overlaps(section, dock))
  }
}

type Edges = { start: number; inPoint: number; duration: number }
const edges = (c: Clip): Edges => ({ start: c.start, inPoint: c.inPoint, duration: c.duration })
const sameEdges = (a: Edges | null | undefined, b: Edges | null | undefined): boolean =>
  Boolean(a && b && a.start === b.start && a.inPoint === b.inPoint && a.duration === b.duration)

/**
 * Step 9 (§3b.6): the talk's words on a clip of the timeline, at 2×, cut to
 * rows 3–6 from the Transcript tile. The asset is made here and marked
 * offline — the preview draws "Media offline" and loads nothing — because the
 * tile reads only the clip and its transcript; the transcript is the bridge's
 * own stub, given the asset's id.
 */
async function transcriptTile(talk: Transcript, expect: (ok: boolean, what: string) => void): Promise<ClipItReport['tile']> {
  const fps = editor().project.settings.fps
  const asset: MediaAsset = {
    id: `harness-talk-${Date.now().toString(36)}`,
    path: 'harness://clip-it/talk.webm',
    name: 'harness talk',
    kind: 'video',
    durationFrames: 150 * fps,
    width: 1280,
    height: 720,
    fps,
    hasVideo: true,
    hasAudio: true,
    size: 1,
    offline: true
  }
  editor().update((p) => ({
    ...p,
    assets: [...p.assets, asset],
    transcripts: { ...p.transcripts, [asset.id]: { ...talk, assetId: asset.id } }
  }))
  const placed = new Set(editor().project.clips.map((c) => c.id))
  editor().addAssetToTimeline(asset.id)
  const V = editor().project.clips.find((c) => !placed.has(c.id))?.id
  if (!V) throw new Error('the talk did not land on the timeline')
  editor().setClipSpeed(V, 2)
  editor().select(V)
  // The panel shut first, so opening the tile is what opens it.
  editor().closeFoldout()
  await frames()
  tool = 'transcript'
  // The tile pressed in the Shelf's strip, as a person would: it opens the tile AND the panel on the clip's words.
  const tileButton = document.querySelector<HTMLElement>('[data-shelf-strip] [data-shelf-tile="transcript"]')
  if (!tileButton) throw new Error('no Transcript tile in the Shelf’s strip')
  tileButton.click()
  await until(
    () =>
      document.querySelectorAll('[data-shelf-tool="transcript"] [data-shelf-panel]').length === 1 &&
      document.querySelector('[data-foldout-words="clip"]') !== null &&
      rowCount() > 0,
    3000,
    'the Transcript tile open and the panel beside the picture showing the clip’s rows'
  )
  // The tile itself is one line and a toggle, pressed: no row of the clip's in the left column.
  expect(panel().querySelector('[data-transcript-rows]') === null, 'the Transcript tile still draws the clip’s rows in the left column')
  expect(panel().querySelector('[data-clip-transcript-toggle][aria-pressed="true"]') !== null, 'the Transcript tile’s toggle is not pressed while the panel shows the clip’s words')

  const clip = (): Clip => {
    const found = editor().project.clips.find((c) => c.id === V)
    if (!found) throw new Error('the talk’s clip is gone')
    return found
  }
  const before = clip()
  const transcript = editor().project.transcripts[asset.id]
  const words = transcript ? clipWords(transcript, clipSourceWindow(before, fps)) : null
  if (!words) throw new Error('the talk’s clip plays none of its words')
  const w = words.transcript
  const rows = rowCount()
  expect(rows === 12 && rows === rowsOf(w).length, `the Transcript tile shows ${rows} rows, not 12`)

  // Row 3's time is where it is on the TIMELINE: at 2× its words come at half their source time.
  const row3 = rowsOf(w)[2]
  const stampExpected = rowStamp((before.start * 1000) / fps + row3.startMs / 2)
  const stamp = (rowTime(2).textContent ?? '').trim()
  expect(stamp === stampExpected, `row 3 shows ${stamp}, not its time on the timeline at 2×, ${stampExpected} (its source time is ${rowStamp(row3.startMs)})`)
  const mapped = rowStamp(((timelineFrameAt(before, row3.startMs, fps) ?? -1) / fps) * 1000)
  expect(mapped === stampExpected, `timelineFrameAt puts row 3 at ${mapped}, not ${stampExpected}`)

  // The tile as it opens, nothing picked (the hint at its longest): the cut never drawn over Listen for.
  const idle = cutLayout()
  expect(idle.dock, 'the dock is not open in the left column, so the layout was not measured with it')
  expect(idle.clear, `with nothing picked, Cut to these words (bottom ${idle.buttonBottom}) is drawn over Listen for (top ${idle.listenTop}) in the ${idle.column} px column`)
  // …and on screen without scrolling: the rows scroll, not the tile (a rows' basis of 0 % made the block every row tall — measured).
  expect(idle.visible, `with nothing picked, Cut to these words (bottom ${idle.buttonBottom}) is below the tab's visible bottom (${idle.tileBottom})`)

  await pickRows(2, 5)
  const picked = cutLayout()
  expect(picked.clear, `with a run picked, Cut to these words (bottom ${picked.buttonBottom}) is drawn over Listen for (top ${picked.listenTop}) in the ${picked.column} px column`)
  expect(picked.visible, `with a run picked, Cut to these words (bottom ${picked.buttonBottom}) is below the tab's visible bottom (${picked.tileBottom})`)
  const expected = runFromRows(w, 2, 5)
  const pick = editor().clipRun
  const run = pick && pick.clipId === V && pick.words === w ? pick.run : null
  expect(same(run, expected), `rows 3–6 in the clip’s transcript picked ${JSON.stringify(run)}, not ${JSON.stringify(expected)}`)
  const startMs = w.words[expected.from].startMs
  const endMs = w.words[expected.to].endMs
  const cut = cutFrames(before, startMs, endMs, fps)
  const playhead = editor().playhead
  expect(cut !== null && playhead === cut.from, `the playhead is on ${playhead}, not the cut's first frame ${cut?.from}`)
  const line = ([...(tabBody()?.querySelectorAll('p') ?? [])].find((p) => (p.textContent ?? '').endsWith('selected'))?.textContent ?? '').trim()
  const lineExpected = cut ? `${formatMark(((cut.to - cut.from) / fps) * 1000)} selected` : '?'
  expect(line === lineExpected, `the cut's length line reads "${line}", not "${lineExpected}"`)

  const predicted = clipToRange(editor().project, V, startMs, endMs).project.clips.find((c) => c.id === V) ?? null
  const steps = editor().past.length
  press('Cut to these words')
  await frames()
  const after = clip()
  const undoSteps = editor().past.length - steps
  expect(
    sameEdges(edges(after), predicted ? edges(predicted) : null),
    `the cut clip is ${JSON.stringify(edges(after))}, not clipToRange's ${JSON.stringify(predicted ? edges(predicted) : null)}`
  )
  expect(after.start === before.start, `the cut moved the clip from ${before.start} to ${after.start}`)
  expect(after.speed === 2, `the cut clip plays at ${after.speed}, not 2×`)
  // Every kept frame shows the footage it showed before the cut.
  const shift = (cut?.from ?? before.start) - before.start
  const moved: number[] = []
  for (let f = after.start; f < after.start + after.duration; f++) {
    if (sourceFrameFor(after, f) !== sourceFrameFor(before, f + shift)) moved.push(f)
  }
  expect(moved.length === 0, `${moved.length} kept frames show other footage than before the cut, first ${moved[0]}`)
  // The words whole: it opens on the first word's frame (or the one before, at 2×) and ends on the last's.
  const startFrame = Math.floor((startMs * fps) / 1000)
  const endFrame = Math.ceil((endMs * fps) / 1000)
  const firstShown = sourceFrameFor(after, after.start)
  const lastShown = sourceFrameFor(after, after.start + after.duration - 1)
  expect(firstShown <= startFrame && firstShown > startFrame - 2, `the cut opens on source frame ${firstShown}, not the first word's ${startFrame}`)
  expect(lastShown < endFrame && lastShown >= endFrame - 2, `the cut ends on source frame ${lastShown}, not the last word's (before ${endFrame})`)
  expect(undoSteps === 1, `Cut to these words added ${undoSteps} undo steps, not 1`)

  editor().undo()
  await frames()
  const undone = clip()
  expect(sameEdges(edges(undone), edges(before)), `one undo left ${JSON.stringify(edges(undone))}, not ${JSON.stringify(edges(before))}`)

  // The user's spot: Find graphics pressed, the dock open, the tile open — and the run let end.
  const findButton = document.querySelector<HTMLElement>('[data-foldout-body="transcript"] [data-find-graphics]')
  if (!findButton) throw new Error('no Find graphics in the panel beside the picture')
  // Seen to start (or to leave a result) before its end is waited for: an end read on the first frame,
  // before findGraphics set findingGraphics, would measure a section that never ran.
  const graphicsBefore = editor().lastGraphics
  let started = false
  const stopWatch = useEditor.subscribe((s) => {
    if (s.findingGraphics !== null) started = true
  })
  let ran = false
  try {
    findButton.click()
    await until(() => started || editor().lastGraphics !== graphicsBefore, 3000, 'Find graphics starting')
    await until(() => editor().findingGraphics === null, 10_000, 'Find graphics ending')
    ran = started
  } finally {
    stopWatch()
  }
  await frames()
  // ran: the run was seen going; listed: it left a result (lastGraphics changed). Both true when all is well.
  const find = { ...findLayout(), ran, listed: editor().lastGraphics !== graphicsBefore }
  expect(ran, 'Find graphics was never seen running, so its section was measured without a run')
  expect(find.dock !== null, 'the dock is not open in the left column, so Find graphics was not measured beside it')
  expect(find.inside, `Find graphics or its section runs past the panel beside the picture: body ${JSON.stringify(find.body)}, button ${JSON.stringify(find.button)}, section ${JSON.stringify(find.section)}`)
  expect(find.clearOfDock, `Find graphics or its section is drawn over the Trimmer dock: dock ${JSON.stringify(find.dock)}, button ${JSON.stringify(find.button)}, section ${JSON.stringify(find.section)}`)

  return {
    rows,
    stamp,
    stampExpected,
    run,
    expected,
    playhead,
    line,
    before: edges(before),
    after: edges(after),
    expectedAfter: predicted ? edges(predicted) : { start: -1, inPoint: -1, duration: -1 },
    undoSteps,
    undone: edges(undone),
    layout: { idle, picked },
    find
  }
}

export function installClipItCheck(): void {
  ;(window as unknown as { __forgeClipItCheck: typeof runClipItCheck }).__forgeClipItCheck = runClipItCheck
}
