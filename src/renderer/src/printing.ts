import type { Cutout, PictureBox, PrintLook } from '@shared/cutout'
import { CUT_NOT_HERE, MOST_PICTURES, NO_PRESS, PRINTING_FAILED, cellIn, isUncut, type CutoutProgress, type PrintedFile, type WholeBecause } from '@shared/cutoutCalls'
import { FILMS_UNASKED_SECONDS, canPrint, filmSeconds, filmsUnasked, nextLook, printedFrom, printsLeft, shownSize, standIns, withPhoto, withPrint, type PrintPatch } from '@shared/edit/print'
import { freshId } from '@shared/edit/recipes'
import { PLAIN_FILE_GONE, caughtError, unwrapError } from '@shared/errorText'
import { applyRelink } from '@shared/project/relink'
import type { Project } from '@shared/timeline'
import type { PersonFinderState } from './personFinder'

/**
 * Printed dots, the window's half: a press on a photo's panel becomes a print
 * from main (src/main/cutouts.ts) and lands on the clip as one undo step
 * (shared/edit/print.ts).
 *
 * One run a clip. A change made while it runs joins it: the photo is not cut a
 * second time for a new colour, and only the print that is up to date lands.
 * Nothing is changed before that, so a run that is stopped, fails, or whose
 * project was closed leaves the clip as it was.
 */
export interface PrintingState {
  /**
   * What is being done to a clip's picture, by clip, for the line on its
   * panel; and what it is to look like, which the panel shows already: a
   * colour box set back to the last print's colour under a hand that is
   * choosing would take the computer's own colour window back with it.
   * `slow`: it has gone on long enough for a line with a Stop. Most prints take
   * under half a second, and a line that came and went would move what is
   * under it at every press.
   */
  printing: Record<string, Omit<CutoutProgress, 'id'> & { look: PrintLook; cut: boolean; slow?: boolean }>
  /** Why a clip's photo was printed whole though its person or thing was asked for, by clip. */
  printedWhole: Record<string, WholeBecause>
  /**
   * What a clip's print was like when Photo was pressed, by clip: the two
   * buttons read as a switch, and Printed dots pressed again gives back the
   * dots, the colours and the tick the person had chosen.
   */
  printBefore: Record<string, Wanted & { of: string }>
  /**
   * The Trimmer's Photo and Printed dots (null: the photo again), and what the
   * dots are like. The print lands when it is made, as one undo step; a colour
   * box dragged is one step however many prints it takes.
   */
  setPrintedDots: (clipId: string, patch: PrintPatch | null) => Promise<void>
  /** Make them again: every print on the timeline that is not here or stands whole (print.ts `standIns`), the still ones as one undo step. */
  makeCutOutsAgain: () => Promise<void>
  /** The moving prints that are being made again, by asset, and which of them is made now; null while none is. */
  filmsAgain: { queue: readonly string[]; at: number } | null
  /**
   * The project's moving prints that are not on this computer, one after the
   * other, each landing by itself and with no undo step: it is the picture the
   * project has already. When a project opens (`asked` false) no more than
   * FILMS_UNASKED_SECONDS of them; at a press all, and those that stand whole.
   */
  makeFilmsAgain: (asked: boolean) => Promise<void>
  stopFilmsAgain: () => void
  /** The panel's Stop, or every run's when a project is closed: nothing of it lands, nothing is said. */
  stopPrinting: (clipId?: string) => void
}

/** A print as it was asked for. `cut` is the tick: a photo in which nothing was found is still asked to be cut out. */
interface Wanted {
  look: PrintLook
  cut: boolean
  /** The part of the picture that is printed. */
  box: PictureBox
}

interface Host extends PrintingState, Pick<PersonFinderState, 'personModel' | 'askPersonFinder'> {
  project: Project
  projectGeneration: number
  update: (recipe: (project: Project) => Project) => void
  notify: (message: string, kind?: 'info' | 'error') => void
}

interface Run extends Wanted {
  id: string
  /** What the clip showed at the press. */
  assetId: string
  /** Asks for another look, and not only for the same print again. */
  changes: boolean
  /** Counts the changes: a print of an earlier one does not land. */
  version: number
  /** The undo step its print belongs to: that of the hand on a colour box, or one of its own. */
  step: object
  /** Its last change was a colour, which may still be moving under the pointer. */
  rests: boolean
  done: Promise<void>
}

/** A colour box sends every colour it passes: this long without one, and the last is printed. */
const REST_MS = 160
const SLOW_MS = 800

export function createPrinting(store: {
  get: () => Host
  set: (patch: Partial<PrintingState>) => void
  inOneStep: (key: object, write: () => void) => void
  /** The key the change is being made under (oneStep.ts `writeInStep`), or null. */
  stepNow: () => object | null
  /** Now, or after a drag that is held. */
  whenFree: () => Promise<void>
  /** Writes the project with no undo step. `changed`: it is to be saved. */
  land: (write: (project: Project) => Project, changed: boolean) => void
}): PrintingState {
  const { get, set } = store
  const runs = new Map<string, Run>()

  const without = <T>(table: Record<string, T>, clipId: string): Record<string, T> => {
    const { [clipId]: _gone, ...rest } = table
    return rest
  }

  async function print(clipId: string, run: Run): Promise<void> {
    const generation = get().projectGeneration
    const mine = (): boolean => runs.get(clipId) === run && get().projectGeneration === generation
    const slowAt = Date.now() + SLOW_MS
    const show = (now: Omit<CutoutProgress, 'id'>): void => set({ printing: { ...get().printing, [clipId]: { ...now, look: run.look, cut: run.cut, slow: Date.now() >= slowAt } } })
    const stopListening = window.forge.onCutoutProgress(({ id, ...now }) => {
      if (id === run.id && mine()) show(now)
    })
    show({ stage: run.cut ? 'find' : 'print', at: 1, of: 1 })
    const slow = setTimeout(() => {
      if (mine()) show(get().printing[clipId])
    }, SLOW_MS)
    try {
      for (;;) {
        const { version } = run
        const changed = (): boolean => run.version !== version
        if (run.rests) {
          await new Promise((rested) => setTimeout(rested, REST_MS))
          if (!mine()) return
          if (changed()) continue
        }
        const { project } = get()
        const clip = project.clips.find((c) => c.id === clipId)
        const asset = project.assets.find((a) => a.id === run.assetId)
        const photo = asset && printedFrom(project, asset)
        if (!clip || clip.assetId !== run.assetId || !asset || !photo) return

        let cut: Cutout['cut'] = 'whole'
        let because: WholeBecause | null = null
        if (run.cut) {
          const [found] = await window.forge.findCutouts({ id: run.id, for: clipId, pictures: [photo.path] })
          if (!mine()) return
          if (changed()) continue
          if ('gone' in found) {
            get().notify(PLAIN_FILE_GONE)
            return
          }
          cut = found.cut
          because = found.cut === 'whole' ? found.because : null
          // It is cut out already, and only a colour or a dot was changed: left as it is, never put back to the whole photo. One that is not here at all is better whole than missing.
          if (because !== null && because !== 'none' && asset.cutout && asset.cutout.cut !== 'whole' && !asset.offline) {
            set({ printedWhole: { ...get().printedWhole, [clipId]: because } })
            // Make them again has asked for no change that could be lost, and is answered where it was pressed.
            if (run.changes) get().notify(CUT_NOT_HERE, 'info')
            return
          }
        }
        const { look, box } = run
        // How large that part will stand: a print is that part already, the photo is all of it.
        const part = asset.cutout ? asset : { ...asset, width: box.width * (asset.width ?? 0), height: box.height * (asset.height ?? 0) }
        const [made] = await window.forge.printCutouts({ id: run.id, for: clipId, prints: [{ picture: photo.path, cut, box, look, ...shownSize(project, clip, part) }] })
        if (!mine()) return
        if ('missing' in made) {
          get().notify(made.missing === 'picture' ? PLAIN_FILE_GONE : PRINTING_FAILED)
          return
        }
        await store.whenFree()
        if (!mine()) return
        if (changed()) continue
        // Split meanwhile, its right halves came of this clip (store.ts splitAt names them after it), and are printed with it.
        const all = get().project.clips.filter((c) => c.id === clipId || c.id.startsWith(`${clipId}-b-`)).map((c) => c.id)
        store.inOneStep(run.step, () => get().update((p) => all.reduce((q, id) => withPrint(q, id, run.assetId, made, { of: photo.id, cut, box, look }), p)))
        for (const id of all) set({ printedWhole: because === null ? without(get().printedWhole, id) : { ...get().printedWhole, [id]: because } })
        return
      }
    } catch (err) {
      if (mine()) get().notify(caughtError(err, 'print dots'))
    } finally {
      stopListening()
      clearTimeout(slow)
      if (runs.get(clipId) === run) end(clipId)
    }
  }

  function end(clipId: string): void {
    runs.delete(clipId)
    set({ printing: without(get().printing, clipId) })
  }

  function stopPrinting(clipId?: string): void {
    for (const [about, { id }] of [...runs]) {
      if (clipId !== undefined && about !== clipId) continue
      end(about)
      void window.forge.cancelCutouts({ id }).catch(() => undefined)
    }
    if (clipId === undefined) stopFilmsAgain()
  }

  interface Films {
    id: string
    /** Assets, in turn. */
    queue: string[]
    asked: boolean
    done: Promise<void>
  }
  let films: Films | null = null
  /** Of the project that is open: how much more is made unasked, and what was made, for an Undo to a moment before it finds the old record again. */
  let ofProject = { generation: -1, unasked: FILMS_UNASKED_SECONDS, made: new Map<string, PrintedFile>() }

  function makeFilmsAgain(asked: boolean): Promise<void> {
    const { project, projectGeneration: generation } = get()
    if (ofProject.generation !== generation) ofProject = { generation, unasked: FILMS_UNASKED_SECONDS, made: new Map() }
    const back = Object.fromEntries(project.assets.flatMap((a) => (a.offline && ofProject.made.has(a.id) ? [[a.id, { ...ofProject.made.get(a.id)!, print: true as const }]] : [])))
    if (Object.keys(back).length > 0) store.land((p) => applyRelink(p, back), false)

    const now = get().project
    const shown = new Set(standIns(now).map((c) => c.assetId))
    const wanted = (asked ? now.assets.filter((a) => a.cutout?.film && shown.has(a.id)) : filmsUnasked(now, ofProject.unasked)).map((a) => a.id)
    if (films) {
      if (asked) films.queue.push(...wanted.filter((id) => !films!.queue.includes(id)).slice(0, MOST_PICTURES - films.queue.length))
      set({ filmsAgain: { queue: [...films.queue], at: get().filmsAgain?.at ?? 1 } })
      return films.done
    }
    if (wanted.length === 0) return Promise.resolve()
    // The foot of the window shows this id's progress and its Stop (Notices.tsx).
    const run: Films = { id: `${NO_PRESS}${freshId('films')}`, queue: wanted.slice(0, MOST_PICTURES), asked, done: Promise.resolve() }
    films = run
    set({ filmsAgain: { queue: [...run.queue], at: 1 } })
    run.done = filmsInTurn(run)
    return run.done
  }

  async function filmsInTurn(run: Films): Promise<void> {
    let failed: string | null = null
    for (let at = 0; at < run.queue.length; at++) {
      const { project } = get()
      const asset = project.assets.find((a) => a.id === run.queue[at])
      const film = asset && printedFrom(project, asset)
      if (!asset?.cutout?.film || !film || film.offline) continue
      const { cut, box, look, film: frames } = asset.cutout
      const { width, height } = { width: asset.width ?? 0, height: asset.height ?? 0 }
      if (!run.asked) ofProject.unasked -= filmSeconds(frames)
      set({ filmsAgain: { queue: [...run.queue], at: at + 1 } })
      try {
        const [made] = await window.forge.printCutouts({
          id: run.id,
          for: 'films-again',
          prints: [{ picture: film.path, film: frames, cut, box, look, shown: width, side: Math.min(project.settings.width, project.settings.height), as: { width, height, cell: cellIn(asset.path) } }],
          row: { at: at + 1, of: run.queue.length }
        })
        if (films === run) await store.whenFree()
        if (films !== run) return
        if ('missing' in made) continue
        ofProject.made.set(asset.id, made)
        if (made.path !== asset.path || asset.offline) store.land((p) => applyRelink(p, { [asset.id]: { ...made, print: true } }), run.asked)
      } catch (err) {
        if (films !== run) return
        if (/cancel/i.test(unwrapError(err))) {
          ofProject.unasked = 0
          break
        }
        failed = caughtError(err, 'moving prints')
      }
    }
    films = null
    set({ filmsAgain: null })
    // Its line at the foot goes (main/cutouts.ts `cancel`).
    void window.forge.cancelCutouts({ id: run.id }).catch(() => undefined)
    const { project } = get()
    const mine = (asset: string): boolean => run.queue.includes(asset)
    // Upload says of those that stand whole why they do, and has the press.
    const left = failed ?? (run.asked ? null : printsLeft(project, mine))
    if (left) get().notify(left)
    const whole = standIns(project).filter((c) => mine(c.assetId) && isUncut(project.assets.find((a) => a.id === c.assetId)?.path ?? ''))
    if (whole.length === 0) return
    await get().askPersonFinder()
    const { personModel, printedWhole } = get()
    const because: WholeBecause = !personModel ? 'helper' : personModel.present ? 'failed' : 'finder'
    set({ printedWhole: { ...printedWhole, ...Object.fromEntries(whole.map((c) => [c.id, because])) } })
  }

  function stopFilmsAgain(): void {
    if (!films) return
    const { id } = films
    films = null
    ofProject.unasked = 0
    set({ filmsAgain: null })
    void window.forge.cancelCutouts({ id }).catch(() => undefined)
  }

  async function makeCutOutsAgain(): Promise<void> {
    const all: Promise<void>[] = []
    store.inOneStep({}, () => standIns(get().project).forEach((clip) => all.push(setPrintedDots(clip.id, {}))))
    // A moving one is no picture its clip's panel could print.
    await Promise.all([...all, makeFilmsAgain(true)])
  }

  async function setPrintedDots(clipId: string, patch: PrintPatch | null): Promise<void> {
    const { project, update, printedWhole, printBefore } = get()
    const clip = project.clips.find((c) => c.id === clipId)
    const asset = project.assets.find((a) => a.id === clip?.assetId) ?? null
    const was = asset?.cutout
    if (patch === null) {
      if (was) {
        const { look, cut, box } = runs.get(clipId) ?? { ...was, cut: was.cut !== 'whole' || clipId in printedWhole }
        set({ printBefore: { ...printBefore, [clipId]: { of: was.of, look, cut, box } } })
      }
      stopPrinting(clipId)
      set({ printedWhole: without(printedWhole, clipId) })
      update((p) => withPhoto(p, clipId))
      return
    }
    if (!clip || !asset || !canPrint(clip, asset) || !printedFrom(project, asset)) return
    const { cut, ...look } = patch
    const rests = look.ink !== undefined || look.paper !== undefined || look.ground !== undefined
    const step = store.stepNow() ?? {}
    const running = runs.get(clipId)
    if (running && running.assetId === asset.id) {
      if (Object.keys(patch).length === 0) return running.done
      Object.assign(running, { look: { ...running.look, ...look }, cut: cut ?? running.cut, step, rests, changes: true, version: running.version + 1 })
      const { printing } = get()
      set({ printing: { ...printing, [clipId]: { ...printing[clipId], look: running.look, cut: running.cut } } })
      return running.done
    }
    const before = printBefore[clipId]?.of === asset.id ? printBefore[clipId] : null
    const run: Run = {
      id: freshId('dots'),
      assetId: asset.id,
      look: { ...(was?.look ?? before?.look ?? nextLook(project)), ...look },
      cut: cut ?? (was ? was.cut !== 'whole' : (before?.cut ?? true)),
      box: was?.box ?? before?.box ?? { x: 0, y: 0, width: 1, height: 1 },
      changes: Object.keys(patch).length > 0,
      version: 0,
      step,
      rests,
      done: Promise.resolve()
    }
    runs.set(clipId, run)
    run.done = print(clipId, run)
    return run.done
  }

  return {
    printing: {},
    printedWhole: {},
    printBefore: {},
    stopPrinting,
    makeCutOutsAgain,
    filmsAgain: null,
    makeFilmsAgain,
    stopFilmsAgain,
    setPrintedDots
  }
}
