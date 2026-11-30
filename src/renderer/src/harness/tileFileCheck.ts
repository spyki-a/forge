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
 * Then a LINK through "Transcribe with Whisper" (piece 3), against the
 * bridge's stubbed `ingest:listen` (`harnessListen`: nothing is downloaded):
 *
 *  12. The no-caption link, Get transcript → "This video has no captions",
 *      the line pointing at Transcribe with Whisper, no Listen to it, and the
 *      button pressable (the helper ready, the model on disk since step 4).
 *  13. Held at the sound → "Downloading the sound…", Get transcript greyed;
 *      Stop → no words, no failure line, the sound removed.
 *  14. Failing at the words → the failure line.
 *  15. Held at the words → "Transcribing with Whisper…"; let go → the link's
 *      words, the speech model's (no track), the project's Listen for words as
 *      the prompt, the panel opening by itself on twelve rows.
 *  16. Rows 3–6, Clip download → one download job, of exactly the run's
 *      range, its words carried as the speech model's.
 *  17. Whisper again → the words replaced, the run cleared.
 *
 * All is well when it returns `ok: true`, `failures: []` and `checked: 60`
 * (each line of `steps` says what that step saw). The store and the bridge's
 * helper and transcription are put back afterwards. Run it in the FRONTED tab:
 * the picker records its video with requestAnimationFrame.
 */

import { MUSIC_OFF } from '@shared/bestclips/music'
import type { Transcript } from '@shared/transcript'
import { rowsOf, runFromRows, type WordRun } from '@shared/ingest/wordRun'
import { fileRunStretch } from '@shared/tileSource'
import { CLIP_IT_CARD_FILE_TITLE, STEP_TEXT } from '@shared/bestclips/cardClip'
import { useEditor } from '../store'
import { FILE_CLIPPED, LISTEN_FAILED, LISTEN_SOUND, LISTEN_WORDS, NO_CAPTIONS_WHISPER, WHISPER_BUTTON, WHISPER_RUNNING } from '../components/tools/LinkTranscript'
import { linkCacheKey, parseLink } from '@shared/ingest/url'
import { runRange } from '@shared/ingest/wordRun'
import { HARNESS_LINKS, harnessHelper, harnessIngests, harnessListen, harnessTranscribe } from './bridge'

export interface TileFileReport {
  ok: boolean
  /** How many expectations were checked; 60 when every step ran. */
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
    linkListen: before.linkListen,
    linkListenFailed: before.linkListenFailed,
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
    bestClipsCaptions: before.bestClipsCaptions,
    bestClipsMusic: before.bestClipsMusic,
    bestClipsMusicRefused: before.bestClipsMusicRefused,
    bestClipsClipped: before.bestClipsClipped,
    bestClipsQuestion: before.bestClipsQuestion,
    selectedClipIds: before.selectedClipIds,
    selectedClipId: before.selectedClipId,
    playhead: before.playhead
  }
  const downloadsBefore = harnessIngests.length

  try {
    editor().newProject()
    // Music Off (the clip maker's lane 4): a song another check left chosen would lay itself under step 10's card.
    useEditor.setState({ bestClipsMusic: MUSIC_OFF, bestClipsMusicRefused: false })
    editor().setShelfTool('url')
    editor().closeFoldout()
    harnessHelper.set('harness')
    editor().setHelperStatus(harnessHelper.status)
    harnessTranscribe.hold = false
    harnessTranscribe.fail = false
    harnessListen.hold = false
    harnessListen.fail = false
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

    /* 12. a link with no captions: the line pointing at Whisper, the button pressable */
    const noCaptions = parseLink(HARNESS_LINKS.noCaptions)!
    editor().setIngest({ url: noCaptions.url })
    await frames()
    press(tile(), 'Get transcript')
    await until(() => editor().urlSource?.status === 'none', 3000, 'the no-caption link reading as no captions')
    await frames()
    const tileText = tile().textContent ?? ''
    expect(tileText.includes(NO_CAPTIONS_WHISPER), 'the no-caption link does not point at Transcribe with Whisper')
    expect(buttonIn(tile(), 'Listen to it') === null, 'M0’s Listen to it is still drawn')
    expect(buttonIn(tile(), WHISPER_BUTTON)?.disabled === false, 'Transcribe with Whisper is greyed for the link with the helper ready and the model on disk')
    steps.push('12. no captions: pointing at Whisper, pressable')

    /* 13. held at the sound, then stopped */
    const removedBefore = harnessListen.removed
    harnessListen.hold = true
    harnessListen.holdAt = 'sound'
    press(tile(), WHISPER_BUTTON)
    await until(() => tile().querySelector('[data-listen-running="sound"]'), 3000, 'the sound line')
    expect((tile().querySelector('[data-listen-running]')?.textContent ?? '').includes(LISTEN_SOUND), 'the running line does not say the sound is downloading')
    expect(buttonIn(tile(), 'Get transcript')?.disabled === true, 'Get transcript is pressable while Whisper makes the link’s words')
    tile().querySelector<HTMLButtonElement>('[data-listen-stop]')?.click()
    await until(() => editor().linkListen === null, 3000, 'Stop ending the press')
    await frames()
    harnessListen.hold = false
    expect(editor().urlSource?.transcript === null, 'a stopped press left words')
    expect(tile().querySelector('[data-listen-failed]') === null, 'Stop is said as a failure')
    expect(harnessListen.removed === removedBefore + 1, `the stopped press's sound was removed ${harnessListen.removed - removedBefore} times, not once`)
    steps.push('13. the sound, stopped: nothing kept')

    /* 14. failing at the words */
    harnessListen.fail = true
    press(tile(), WHISPER_BUTTON)
    await until(() => editor().linkListenFailed, 5000, 'the press failing')
    await frames()
    expect((tile().querySelector('[data-listen-failed]')?.textContent ?? '').includes(LISTEN_FAILED), 'no failure line after the press failed')
    steps.push('14. failed: the failure line')

    /* 15. held at the words, then the words */
    editor().closeFoldout()
    const listenAsked = harnessListen.asked.length
    harnessListen.hold = true
    harnessListen.holdAt = 'words'
    press(tile(), WHISPER_BUTTON)
    await until(() => tile().querySelector('[data-listen-running="words"]'), 5000, 'the words line')
    expect((tile().querySelector('[data-listen-running]')?.textContent ?? '').includes(LISTEN_WORDS), 'the running line does not say Whisper is transcribing')
    expect(tile().querySelector('[data-listen-failed]') === null, 'the old failure line stays while a new press runs')
    harnessListen.hold = false
    const heard: Transcript = await until(() => (editor().urlSource?.bySpeechModel ? editor().urlSource?.transcript : null), 5000, 'the heard words landing')
    const heardRows = await until(() => body('transcript')?.querySelectorAll('[data-row]').length, 3000, 'the panel opening on the link’s heard rows')
    const listened = harnessListen.asked[listenAsked]
    expect(heardRows === 12 && heardRows === rowsOf(heard).length, `the panel shows ${heardRows} rows of the heard words, not 12`)
    expect(listened?.url === noCaptions.url && (listened?.initialPrompt ?? '').includes('Zorvath'), `the press asked ${JSON.stringify(listened)}, not the link with the project's Listen for words`)
    expect(editor().urlSource?.linkKey === linkCacheKey(noCaptions) && editor().urlSource?.tracks.length === 0, 'the heard words are not the link’s, with no caption track')
    expect(!heard.model.startsWith('youtube-'), `the heard words are marked as a site's track (${heard.model})`)
    steps.push(`15. the words: ${heardRows} rows beside the picture`)

    /* 16. Clip download on the heard words */
    const jobs = harnessIngests.length
    const htime = (i: number): HTMLElement | null => body('transcript')?.querySelector<HTMLElement>(`[data-row-time="${i}"]`) ?? null
    htime(2)?.click()
    await frames()
    htime(5)?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }))
    await frames()
    const heardRun = runFromRows(heard, 2, 5)
    expect(same(editor().urlSource?.run, heardRun), `rows 3–6 of the heard words picked ${JSON.stringify(editor().urlSource?.run)}`)
    press(body('transcript'), 'Clip download')
    await until(() => harnessIngests.length > jobs, 3000, 'Clip download starting a job')
    const job = harnessIngests[jobs]
    const range = runRange(heard, heardRun)
    expect(harnessIngests.length === jobs + 1, `Clip download started ${harnessIngests.length - jobs} jobs`)
    expect(job?.request.range?.startMs === range.startMs && job?.request.range?.endMs === range.endMs, `the job's range is ${JSON.stringify(job?.request.range)}, not the run's`)
    expect(job?.clip?.transcriptFrom.bySpeechModel === true && job.clip.transcriptFrom.keys.length === 0, 'the job does not carry its words as the speech model’s')
    steps.push('16. Clip download: one job of the run, the speech model’s words')

    /* 17. a second press replaces the words */
    editor().addAnotherClip()
    editor().setUrlRun(heardRun)
    press(tile(), WHISPER_BUTTON)
    await until(() => editor().urlSource?.transcript !== heard && editor().linkListen === null && editor().urlSource?.bySpeechModel, 5000, 'the second press landing')
    expect(editor().urlSource?.run === null, 'the second press left the run over the old words')
    steps.push('17. again: the words replaced, the run cleared')
  } catch (err) {
    failures.push(err instanceof Error ? err.message : String(err))
  } finally {
    harnessTranscribe.hold = false
    harnessTranscribe.fail = false
    harnessListen.hold = false
    harnessListen.fail = false
    harnessHelper.reset()
    useEditor.setState(kept)
    await frames().catch(() => undefined)
  }

  return { ok: failures.length === 0 && checked === 60, checked, failures, steps, ms: Math.round(performance.now() - started) }
}

export function installTileFileCheck(): void {
  ;(window as unknown as { __forgeTileFileCheck: typeof runTileFileCheck }).__forgeTileFileCheck = runTileFileCheck
}
