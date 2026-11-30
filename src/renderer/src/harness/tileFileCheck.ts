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
 *      from the file, no download, the card's Download step "not needed",
 *      its Transitions step "skipped: Transitions is off." (lane 4, piece 2).
 *  10b. Transitions pressed On in the row (live, lit, reading On for your
 *      video) → a second card, asked, added → its Transitions step "blends
 *      into the clip before it.", its clip coming in with the dissolve
 *      (`cardTransitionFrames`), the first card's clip playing on under it,
 *      the second's start and the project's length unchanged, the captions
 *      at the blend the incoming clip's; one undo takes the blend alone off,
 *      a redo puts it back.
 *  10c. Music: "Choose a song…" pressed in the row (the bridge's song), a
 *      third card, added → the beats asked ONCE, for the whole song (the
 *      bridge's steady 120 BPM, its AI helper ready since step 3); the card
 *      blended into the second; its Music step "…slid so its beat falls on
 *      your blends:"; the song slid by at most a bar, and no slide within a bar
 *      puts the two blends nearer the beat (each read off the clips laid)
 *      (lane 4, piece 3).
 *  11. Back to a link → the empty link box again, the file still in the project.
 *
 * Then a LINK through "Transcribe with Whisper" (piece 3), against the
 * bridge's stubbed `ingest:listen` (`harnessListen`: nothing is downloaded):
 *
 *  12. The no-caption link, Get transcript → "This video has no captions",
 *      the line pointing at Transcribe with Whisper, no Listen to it, and the
 *      button pressable (the helper ready, the model on disk since step 4);
 *      the Transitions chip greyed, reading Off though On is set, its
 *      tooltip the reason.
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
 * All is well when it returns `ok: true`, `failures: []` and `checked: 77`
 * (`CHECKED`), with 19 lines in `steps` (each says what that step saw). The store and the bridge's
 * helper and transcription are put back afterwards. Run it in the FRONTED tab:
 * the picker records its video with requestAnimationFrame.
 */

import { layMusic, MUSIC_OFF, musicClips } from '@shared/bestclips/music'
import type { Transcript } from '@shared/transcript'
import { rowsOf, runFromRows, type WordRun } from '@shared/ingest/wordRun'
import { fileRunStretch } from '@shared/tileSource'
import { CLIP_IT_CARD_FILE_TITLE, STEP_TEXT, stepEnded } from '@shared/bestclips/cardClip'
import { CARD_TRANSITION_ID, cardTransitionFrames, laneJoins } from '@shared/bestclips/transitions'
import { captionSourceClip } from '@shared/captions/timeline'
import { clipEnd, projectDuration, type Project } from '@shared/timeline'
import { BEST_CLIPS_TRANSITIONS_LINK_TITLE, BEST_CLIPS_TRANSITIONS_OFF, BEST_CLIPS_TRANSITIONS_ON } from '../components/tools/BestClips'
import { useEditor } from '../store'
import { FILE_CLIPPED, LISTEN_FAILED, LISTEN_SOUND, LISTEN_WORDS, NO_CAPTIONS_WHISPER, WHISPER_BUTTON, WHISPER_RUNNING } from '../components/tools/LinkTranscript'
import { linkCacheKey, parseLink } from '@shared/ingest/url'
import { runRange } from '@shared/ingest/wordRun'
import { HARNESS_LINKS, harnessHelper, harnessIngests, harnessListen, harnessTranscribe } from './bridge'

/** The expectations when every step runs: 60 until the clip maker's lane 4, piece 2 added 12 (step 10's line, 10b's nine, 12's two); piece 3 added 10c's five. */
export const CHECKED = 77

export interface TileFileReport {
  ok: boolean
  /** How many expectations were checked; `CHECKED` when every step ran. */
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
    bestClipsTransitions: before.bestClipsTransitions,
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
    useEditor.setState({ bestClipsMusic: MUSIC_OFF, bestClipsMusicRefused: false, bestClipsTransitions: false })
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
    // Transitions Off as the check starts (the clip maker's lane 4, piece 2): the card says so.
    const firstKey = firstCard?.getAttribute('data-best-card') ?? ''
    const firstRecord = Object.values(editor().bestClipsClipped).find((r) => r.windowId === firstKey)
    await until(() => stepEnded(firstRecord && editor().bestClipsClipped[firstRecord.key]?.steps.find((x) => x.name === 'transitions')), 5000, 'the first card’s Transitions step to end')
    const firstLine = body('clips')?.querySelector('[data-card-step="transitions"]')?.textContent ?? ''
    expect(firstLine.includes(STEP_TEXT.transitionsOff), `the first card's Transitions step reads "${firstLine}"`)
    steps.push('10. a card asked, added: placed from the file')

    /* 10b. Transitions On, a second card: blended into the first card's clip, nothing moved (lane 4, piece 2) */
    const chip = (): HTMLButtonElement | null => tile().querySelector<HTMLButtonElement>('[data-best-transitions-chip]')
    expect(chip()?.disabled === false && chip()?.getAttribute('data-lit') === 'false' && (chip()?.textContent ?? '').includes(BEST_CLIPS_TRANSITIONS_OFF), `the Transitions chip for your video reads "${chip()?.textContent}", greyed ${chip()?.disabled}, lit ${chip()?.getAttribute('data-lit')}`)
    chip()?.click()
    await frames()
    tile().querySelector<HTMLButtonElement>('button[data-best-transitions="on"]')?.click()
    await frames()
    expect(editor().bestClipsTransitions && chip()?.getAttribute('data-lit') === 'true' && (chip()?.textContent ?? '').includes(BEST_CLIPS_TRANSITIONS_ON), `On pressed: the chip reads "${chip()?.textContent}", lit ${chip()?.getAttribute('data-lit')}`)
    const secondCard = body('clips')?.querySelectorAll('[data-best-card]')[1] ?? null
    const secondKey = secondCard?.getAttribute('data-best-card') ?? ''
    press(secondCard, 'Clip it')
    // The project is still 16:9 with 9:16 chosen: the card asks again, or (an answer kept) goes straight on.
    await until(() => body('clips')?.querySelector('[data-best-question]') || Object.values(editor().bestClipsClipped).some((r) => r.windowId === secondKey), 3000, 'the second card asking or going on')
    body('clips')?.querySelector<HTMLButtonElement>('[data-best-question] [data-best-choice="add"]')?.click()
    const second = await until(() => Object.values(editor().bestClipsClipped).find((r) => r.windowId === secondKey && stepEnded(r.steps.find((x) => x.name === 'transitions'))), 5000, 'the second card’s Transitions step to end')
    await frames()
    const p = editor().project
    const outgoing = p.clips.find((c) => c.id === firstRecord?.clipId)
    const incoming = p.clips.find((c) => c.id === second.clipId)
    const blend = cardTransitionFrames(p.settings.fps)
    const secondLine = secondCard?.querySelector('[data-card-step="transitions"]')?.textContent ?? ''
    expect(secondLine.includes(STEP_TEXT.transitionsJoined), `the second card's Transitions step reads "${secondLine}"`)
    expect(incoming?.transitionIn?.id === CARD_TRANSITION_ID && incoming.transitionIn.durationFrames === blend, `the second card's clip came in with ${JSON.stringify(incoming?.transitionIn)}`)
    // Anchored: the first card's clip plays on under the blend; the second keeps its start; the project is no longer.
    expect(!!outgoing && !!incoming && clipEnd(outgoing) === incoming.start + blend && projectDuration(p) === clipEnd(incoming), `the clips are ${outgoing?.start}+${outgoing?.duration} and ${incoming?.start}+${incoming?.duration}, the project ${projectDuration(p)}`)
    // The captions over the blend are the incoming clip's (captions/timeline.ts captionEnds), as the preview asks.
    expect(!!incoming && captionSourceClip(p, incoming.start)?.id === incoming.id, `the captions at the blend come from ${captionSourceClip(p, incoming?.start ?? 0)?.id}, not the incoming clip`)
    // One undo step of its own: one undo takes the blend off and leaves the clip; a redo puts it back.
    editor().undo()
    const undone = editor().project.clips.find((c) => c.id === second.clipId)
    expect(!!undone && !undone.transitionIn, 'one undo did not take the blend off, or took the clip with it')
    // The undo is the clips as they were before the blend: so NOTHING MOVED is a fact here. The incoming clip sat
    // where it sits now (a ripple would have pulled it earlier by the blend), and the outgoing clip was the blend
    // shorter (a ripple leaves its length and moves the next clip instead).
    const undoneOutgoing = editor().project.clips.find((c) => c.id === firstRecord?.clipId)
    expect(
      !!undone && !!incoming && !!outgoing && !!undoneOutgoing && undone.start === incoming.start && undone.inPoint === incoming.inPoint && undoneOutgoing.start === outgoing.start && undoneOutgoing.duration === outgoing.duration - blend,
      `before the blend the clips were ${undoneOutgoing?.start}+${undoneOutgoing?.duration} and ${undone?.start}; after it ${outgoing?.start}+${outgoing?.duration} and ${incoming?.start}: something moved`
    )
    editor().redo()
    expect(editor().project.clips.find((c) => c.id === second.clipId)?.transitionIn?.id === CARD_TRANSITION_ID, 'the redo did not put the blend back')
    steps.push(`10b. Transitions On, a second card: blended over ${blend} frames, nothing moved`)

    /* 10c. a song chosen as a person chooses it, a third card: the song laid, slid so its beat falls on the blends (lane 4, piece 3) */
    const musicChip = (): HTMLButtonElement | null => tile().querySelector<HTMLButtonElement>('[data-best-music-chip]')
    musicChip()?.click()
    await frames()
    tile().querySelector<HTMLButtonElement>('button[data-best-music="choose"]')?.click()
    await until(() => editor().bestClipsMusic.song !== null, 3000, 'the song being chosen')
    const beatsAsked: { path: string; range?: { startMs?: number; endMs?: number } }[] = []
    const realBeats = window.forge.analyseBeats
    window.forge.analyseBeats = (path, range) => {
      beatsAsked.push({ path, range })
      return realBeats(path, range)
    }
    let thirdLine = ''
    try {
      const thirdCard = body('clips')?.querySelectorAll('[data-best-card]')[2] ?? null
      const thirdKey = thirdCard?.getAttribute('data-best-card') ?? ''
      press(thirdCard, 'Clip it')
      await until(() => body('clips')?.querySelector('[data-best-question]') || Object.values(editor().bestClipsClipped).some((r) => r.windowId === thirdKey), 3000, 'the third card asking or going on')
      body('clips')?.querySelector<HTMLButtonElement>('[data-best-question] [data-best-choice="add"]')?.click()
      const third = await until(() => Object.values(editor().bestClipsClipped).find((r) => r.windowId === thirdKey && stepEnded(r.steps.find((x) => x.name === 'transitions'))), 10_000, 'the third card’s steps to end')
      await frames()
      thirdLine = body('clips')?.querySelectorAll('[data-best-card]')[2]?.querySelector('[data-card-step="music"]')?.textContent ?? ''
      const q = editor().project
      const song = musicClips(q)
      const songAssetHere = q.assets.find((a) => a.id === song[0]?.assetId)
      expect(beatsAsked.length === 1 && beatsAsked[0].path === editor().bestClipsMusic.song?.path && beatsAsked[0].range?.startMs === 0, `the beats were asked ${JSON.stringify(beatsAsked)}, not once for the whole song`)
      expect(third.steps.find((x) => x.name === 'transitions')?.text === STEP_TEXT.transitionsJoined, 'the third card did not blend into the second')
      expect(thirdLine.includes(STEP_TEXT.musicBeatLaid), `the third card's Music step reads "${thirdLine}", not that the song was slid onto the blends`)
      // The blends of this lane, and where in the song each one plays (read off the clips laid, not the fit).
      const joins = laneJoins(q, Object.values(editor().bestClipsClipped).map((r) => r.clipId ?? ''))
      const fpsHere = q.settings.fps
      const songMs = (on: Project, j: number): number => {
        const playing = [...musicClips(on)].reverse().find((c) => c.start <= j && j < clipEnd(c))
        return playing ? ((playing.inPoint + j - playing.start) * 1000) / fpsHere : NaN
      }
      // The bridge's beats are a steady 120 BPM: one every 500 ms, a bar every 2 s.
      const off = (ms: number): number => Math.abs(ms - Math.round(ms / 500) * 500)
      const total = (on: Project): number => joins.reduce((sum, j) => sum + off(songMs(on, j)), 0)
      const slide = song[0]?.inPoint ?? -1
      expect(joins.length === 2 && slide >= 0 && slide <= Math.round(2 * fpsHere), `${joins.length} blends, the song slid ${slide} frames (at most a bar, ${Math.round(2 * fpsHere)})`)
      let better = -1
      if (songAssetHere) {
        const placedHere = Object.values(editor().bestClipsClipped).map((r) => r.clipId ?? '')
        for (let s2 = 0; s2 <= Math.round(2 * fpsHere) && better < 0; s2++) {
          if (total(layMusic(q, { asset: songAssetHere, placed: placedHere, slide: s2 }).project) + 1000 / fpsHere < total(q)) better = s2
        }
      }
      expect(songAssetHere !== undefined && better < 0, `a slide of ${better} frames puts the blends nearer the beat than the ${slide} laid`)
    } finally {
      window.forge.analyseBeats = realBeats
    }
    steps.push(`10c. a song and a third card: "${thirdLine}"`)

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
    // A link's Transitions chip: greyed, reading Off though On is set, the reason in its tooltip.
    const linkChip = tile().querySelector<HTMLButtonElement>('[data-best-transitions-chip]')
    expect(linkChip?.disabled === true && (linkChip.textContent ?? '').includes(BEST_CLIPS_TRANSITIONS_OFF) && linkChip.getAttribute('data-lit') === 'false', `a link's Transitions chip reads "${linkChip?.textContent}", greyed ${linkChip?.disabled}`)
    expect(linkChip?.title === BEST_CLIPS_TRANSITIONS_LINK_TITLE, `a link's Transitions chip says "${linkChip?.title}"`)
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

  return { ok: failures.length === 0 && checked === CHECKED, checked, failures, steps, ms: Math.round(performance.now() - started) }
}

export function installTileFileCheck(): void {
  ;(window as unknown as { __forgeTileFileCheck: typeof runTileFileCheck }).__forgeTileFileCheck = runTileFileCheck
}
