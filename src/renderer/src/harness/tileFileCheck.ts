/**
 * Your own video as the URL tile's source, pressed through on the page as a
 * person does (the clip maker's lane 2, piece 2; designs 6 to 9):
 *
 *   await window.__forgeTileFileCheck()   → { ok, checked, failures, steps, ms }
 *
 * Against the harness bridge: its one-file picker (`pickMedia({ one: true })`,
 * a two-second recording known as the talk's 150 s: bridge.ts `talkFile`), its
 * stubbed AI helper (`harnessHelper`) and transcription (`harnessTranscribe`,
 * the harness talk's twelve made-up rows), and its director status (no model:
 * the talk's own signals pick the cards). Everything is PRESSED on screen and
 * read back from the store and the bridge:
 *
 *   1. Choose in the URL tile → the file imported and the source: its name in
 *      the box; no Download, no Get transcript, no kinds row; Transcribe with
 *      Whisper there; Best clips' row there.
 *   2. The page's own AI helper fails → Whisper greyed, the pointer to
 *      Settings under the row.
 *   3. The helper ready, the speech model not on disk → Whisper greyed, the
 *      speech model's sized press under the row (not pressed: nothing is
 *      fetched).
 *   4. The model on disk, the transcription held → Whisper pressed, the
 *      running line; Stop → no words, no failure line.
 *   5. Whisper again, let run → the project's transcript of the file, with the
 *      project's Listen for words as the prompt; the panel beside the picture
 *      opens by itself on twelve rows, the URL tile's Transcript toggle lit.
 *   6. Rows 3–6 by a click and a shift-click → the file's run (the link's
 *      record untouched).
 *   7. Clip it → ONE clip of the same file, cut to the run's stretch, at the
 *      end of its track, one undo step; nothing downloaded; "It is on the
 *      timeline." and Add another clip.
 *   8. Add another clip → the run cleared, nothing placed.
 *   9. Analyse → three cards beside the picture, each Clip it titled for your
 *      video.
 *  10. A card's Clip it on the 16:9 project that now has a clip, the size
 *      9:16 → the card asks; "Add it to this project" → the stretch placed
 *      from the file, no download, the card's Download step "not needed".
 *  11. Back to a link → the empty link box again, the file still in the project.
 *
 * All is well when it returns `ok: true`, `failures: []` and `checked: 40`
 * (each line of `steps` says what that step saw). The store and the bridge's
 * helper and transcription are put back afterwards. Run it in the FRONTED tab:
 * the picker records its video with requestAnimationFrame.
 */

import type { Transcript } from '@shared/transcript'
import { rowsOf, runFromRows, type WordRun } from '@shared/ingest/wordRun'
import { fileRunStretch } from '@shared/tileSource'
import { CLIP_IT_CARD_FILE_TITLE, STEP_TEXT } from '@shared/bestclips/cardClip'
import { useEditor } from '../store'
import { FILE_CLIPPED, WHISPER_BUTTON, WHISPER_RUNNING } from '../components/tools/LinkTranscript'
import { harnessHelper, harnessIngests, harnessTranscribe } from './bridge'

export interface TileFileReport {
  ok: boolean
  /** How many expectations were checked; 40 when every step ran. */
  checked: number
  failures: string[]
  /** What each step saw, in order. */
  steps: string[]
  ms: number
}

const editor = (): ReturnType<typeof useEditor.getState> => useEditor.getState()

async function frames(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await new Promise<void>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('tile file check: requestAnimationFrame did not fire in 3 s — bring the harness tab to the front')), 3000)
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
    if (performance.now() > stop) throw new Error(`tile file check: ${what} did not happen in ${ms / 1000} s`)
    await frames()
  }
}

/** The URL tile's panel in the Shelf. */
function tile(): Element {
  const found = document.querySelectorAll('[data-shelf-tool="url"] [data-shelf-panel]')
  if (found.length !== 1) throw new Error(`tile file check: expected the URL tile's panel, found ${found.length}`)
  return found[0]
}

/** The fold-out panel's open body, or null. */
const body = (tab: 'clips' | 'transcript'): Element | null => document.querySelector(`[data-foldout-body="${tab}"]`)

function buttonIn(root: Element | null, text: string): HTMLButtonElement | null {
  return root ? ([...root.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === text) ?? null) : null
}

function press(root: Element | null, text: string): void {
  const b = buttonIn(root, text)
  if (!b) throw new Error(`tile file check: no "${text}" button`)
  b.click()
}

const same = (a: WordRun | null | undefined, b: WordRun | null | undefined): boolean => Boolean(a && b && a.from === b.from && a.to === b.to)

export async function runTileFileCheck(): Promise<TileFileReport> {
  const started = performance.now()
  const failures: string[] = []
  const steps: string[] = []
  let checked = 0
  const expect = (ok: boolean, what: string): void => {
    checked++
    if (!ok) failures.push(what)
  }

  const before = editor()
  const kept = {
    project: before.project,
    projectPath: before.projectPath,
    past: before.past,
    future: before.future,
    dirty: before.dirty,
    aspect: before.aspect,
    urlSource: before.urlSource,
    tileFile: before.tileFile,
    ingest: before.ingest,
    shelfTool: before.shelfTool,
    helperStatus: before.helperStatus,
    speechModel: before.speechModel,
    speechModels: before.speechModels,
    speechChoice: before.speechChoice,
    foldout: before.foldout,
    bestClips: before.bestClips,
    bestClipsSize: before.bestClipsSize,
    bestClipsClipped: before.bestClipsClipped,
    bestClipsQuestion: before.bestClipsQuestion,
    selectedClipIds: before.selectedClipIds,
    selectedClipId: before.selectedClipId,
    playhead: before.playhead
  }
  const downloadsBefore = harnessIngests.length

  try {
    editor().newProject()
    editor().setShelfTool('url')
    editor().closeFoldout()
    harnessHelper.set('harness')
    editor().setHelperStatus(harnessHelper.status)
    harnessTranscribe.hold = false
    harnessTranscribe.fail = false
    await frames()

    /* 1. Choose */
    press(tile(), 'Choose')
    const id = await until(() => editor().tileFile?.assetId, 30_000, 'Choose making the file the source')
    await frames()
    const name = tile().querySelector('[data-source-name]')?.textContent ?? ''
    expect(name === 'talk recording.webm', `the box shows "${name}", not the file's name`)
    expect(editor().project.assets.some((a) => a.id === id), 'the chosen file is not in the project')
    expect(tile().querySelector('[data-get]') === null, 'Download is still drawn for a file')
    expect(buttonIn(tile(), 'Get transcript') === null, 'Get transcript is still drawn for a file')
    expect(tile().querySelector('[data-want]') === null, 'the kinds row is still drawn for a file')
    expect(buttonIn(tile(), WHISPER_BUTTON) !== null, 'no Transcribe with Whisper for the file')
    expect(tile().querySelector('[data-best-row] [data-best-analyse]') !== null, 'Best clips’ row with Analyse is not drawn for the file')
    steps.push(`1. Choose: "${name}" is the source`)

    /* 2. no AI helper */
    expect(buttonIn(tile(), WHISPER_BUTTON)?.disabled === true, 'Whisper is pressable with no AI helper')
    expect(tile().querySelector('[data-whisper-status] [data-helper-pointer]') !== null, 'no pointer to Settings under Whisper’s row')
    steps.push('2. no helper: greyed, the pointer')

    /* 3. the helper ready, the model not on disk */
    harnessHelper.speechOnDisk.small = false
    editor().setHelperStatus(harnessHelper.set('ready'))
    await editor().refreshSpeechModel()
    await frames()
    expect(buttonIn(tile(), WHISPER_BUTTON)?.disabled === true, 'Whisper is pressable with the speech model not on disk')
    expect(tile().querySelector('[data-whisper-status] [data-speech-press]') !== null, 'no sized press for the speech model under Whisper’s row')
    steps.push('3. no model: greyed, the sized press')

    /* 4. pressed and stopped */
    harnessHelper.speechOnDisk.small = true
    await editor().refreshSpeechModel()
    await frames()
    expect(buttonIn(tile(), WHISPER_BUTTON)?.disabled === false, 'Whisper is greyed with the helper ready and the model on disk')
    harnessTranscribe.hold = true
    press(tile(), WHISPER_BUTTON)
    await until(() => tile().querySelector('[data-whisper-running]'), 3000, 'the running line')
    expect((tile().querySelector('[data-whisper-running]')?.textContent ?? '').includes(WHISPER_RUNNING), 'the running line does not say Whisper is transcribing')
    tile().querySelector<HTMLButtonElement>('[data-whisper-stop]')?.click()
    await until(() => !editor().transcribing[id], 3000, 'Stop ending the transcription')
    await frames()
    harnessTranscribe.hold = false
    expect(!editor().project.transcripts[id], 'a stopped transcription left words')
    expect(tile().querySelector('[data-whisper-failed]') === null, 'Stop is said as a failure')
    steps.push('4. pressed, the running line, stopped')

    /* 5. transcribed: the words, and the panel opening on them */
    editor().setVocabulary('Zorvath')
    editor().closeFoldout()
    await frames()
    const asked = harnessTranscribe.asked.length
    press(tile(), WHISPER_BUTTON)
    const t: Transcript = await until(() => editor().project.transcripts[id], 5000, 'the words landing')
    const rows = await until(() => body('transcript')?.querySelectorAll('[data-row]').length, 3000, 'the panel opening on the file’s rows')
    const prompt = harnessTranscribe.asked[asked]?.initialPrompt ?? ''
    expect(rows === 12 && rows === rowsOf(t).length, `the panel shows ${rows} rows, not 12`)
    expect(prompt.includes('Zorvath'), `the project's Listen for words were not the prompt ("${prompt}")`)
    expect(tile().querySelector('[data-link-transcript-toggle][aria-pressed="true"]') !== null, 'the Transcript toggle is not lit while the panel shows the file’s words')
    expect(body('transcript')?.querySelector('[data-foldout-words="link"]') !== null, 'the tab is not on the URL tile’s words')
    steps.push(`5. transcribed: ${rows} rows beside the picture`)

    /* 6. rows 3–6 */
    const linkBefore = editor().urlSource
    const time = (i: number): HTMLElement | null => body('transcript')?.querySelector<HTMLElement>(`[data-row-time="${i}"]`) ?? null
    time(2)?.click()
    await frames()
    time(5)?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }))
    await frames()
    const expected = runFromRows(t, 2, 5)
    expect(same(editor().tileFile?.run, expected), `rows 3–6 picked ${JSON.stringify(editor().tileFile?.run)}, not ${JSON.stringify(expected)}`)
    expect(editor().urlSource === linkBefore, 'picking the file’s words changed the link’s record')
    steps.push('6. rows 3–6 picked')

    /* 7. Clip it */
    const stretch = fileRunStretch(t, expected)!
    const depth = editor().past.length
    press(body('transcript'), 'Clip it')
    await frames()
    const placed = editor().project.clips.filter((c) => c.assetId === id)
    const fps = editor().project.settings.fps
    expect(placed.length === 1, `Clip it placed ${placed.length} clips of the file`)
    expect(placed[0]?.inPoint === Math.round((stretch.startMs / 1000) * fps), `the clip starts at source frame ${placed[0]?.inPoint}`)
    expect(placed[0]?.duration === Math.round((stretch.endMs / 1000) * fps) - (placed[0]?.inPoint ?? 0), `the clip is ${placed[0]?.duration} frames long`)
    expect(placed[0]?.start === 0, `the clip landed at frame ${placed[0]?.start} of an empty track`)
    expect(editor().past.length === depth + 1, `Clip it added ${editor().past.length - depth} undo steps`)
    expect(harnessIngests.length === downloadsBefore, 'Clip it on the file asked for a download')
    expect((body('transcript')?.textContent ?? '').includes(FILE_CLIPPED), 'no "It is on the timeline." after Clip it')
    expect(buttonIn(body('transcript'), 'Add another clip') !== null, 'no Add another clip after Clip it')
    steps.push(`7. Clip it: frames ${placed[0]?.inPoint}+${placed[0]?.duration} of the file`)

    /* 8. Add another clip */
    press(body('transcript'), 'Add another clip')
    await frames()
    expect(editor().tileFile?.run === null, 'Add another clip left the run')
    expect(editor().project.clips.length === 1, 'Add another clip placed something')
    steps.push('8. Add another clip: the run cleared')

    /* 9. Analyse */
    press(tile(), 'Analyse')
    const cards = await until(() => body('clips')?.querySelectorAll('[data-best-card]').length, 10_000, 'the cards beside the picture')
    const titles = [...(body('clips')?.querySelectorAll('[data-best-clip-it] button') ?? [])].map((b) => b.getAttribute('title'))
    expect(cards === 3, `Analyse on the file showed ${cards} cards, not 3`)
    expect(titles.length === 3 && titles.every((x) => x === CLIP_IT_CARD_FILE_TITLE), `the cards' Clip it titles are ${JSON.stringify(titles)}`)
    steps.push(`9. Analyse: ${cards} cards`)

    /* 10. a card's Clip it: asked, then added */
    const firstCard = body('clips')?.querySelector('[data-best-card]')
    press(firstCard ?? null, 'Clip it')
    await until(() => body('clips')?.querySelector('[data-best-question]'), 3000, 'the card asking (16:9 project with a clip, 9:16 chosen)')
    body('clips')?.querySelector<HTMLButtonElement>('[data-best-choice="add"]')?.click()
    await until(() => editor().project.clips.filter((c) => c.assetId === id && !c.graphic).length === 2, 3000, 'the card’s stretch placed')
    await frames()
    const downloadStep = body('clips')?.querySelector('[data-card-step="download"]')?.textContent ?? ''
    expect(harnessIngests.length === downloadsBefore, 'a file card’s Clip it asked for a download')
    expect(downloadStep.includes(STEP_TEXT.notNeeded), `the card's Download step reads "${downloadStep}"`)
    expect(editor().aspect === '16:9', 'Add it to this project changed the project’s shape')
    steps.push('10. a card asked, added: placed from the file')

    /* 11. back to a link */
    tile().querySelector<HTMLButtonElement>('[data-source-back]')?.click()
    await frames()
    expect(editor().tileFile === null, 'the way back left the file as the source')
    expect(tile().querySelector('input[placeholder="Paste a video link"]') !== null, 'the link box is not back')
    expect(tile().querySelector('[data-choose]') !== null, 'Choose is not back beside Download')
    expect(editor().project.assets.some((a) => a.id === id), 'the way back took the file out of the project')
    steps.push('11. back to a link: the file stays')
  } catch (err) {
    failures.push(err instanceof Error ? err.message : String(err))
  } finally {
    harnessTranscribe.hold = false
    harnessTranscribe.fail = false
    harnessHelper.reset()
    useEditor.setState(kept)
    await frames().catch(() => undefined)
  }

  return { ok: failures.length === 0 && checked === 40, checked, failures, steps, ms: Math.round(performance.now() - started) }
}

export function installTileFileCheck(): void {
  ;(window as unknown as { __forgeTileFileCheck: typeof runTileFileCheck }).__forgeTileFileCheck = runTileFileCheck
}
