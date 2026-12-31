import { existsSync } from 'node:fs'
import { lstat, readdir, rm, stat } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { cpus, tmpdir, totalmem } from 'node:os'
import { basename, join, parse, posix, win32 } from 'node:path'
import type { Project } from '@shared/timeline'
import type { Job, JobStatus } from '@shared/types'
import { framesToSeconds } from '@shared/timeline'
import { withoutMissingSounds } from '@shared/edit/propSounds'
import { isLocalAbsolutePath } from '@shared/localPath'
import { buildRenderPlan, encodeSpecFor, type RenderRequest } from '@shared/render/plan'
import { exportBytes, exportParts, mayNeedParts, type Computer } from '@shared/render/parts'
import { commandLine, withGraphFile } from '@shared/render/graphFile'
import { CancelledError, runFfmpeg, type RunHandle } from '../ffmpeg/run'
import { tooLongToStart } from '@shared/errorText'
import { FFMPEG_PATH } from '../ffmpeg/paths'
import { analyseSteady } from './steady'
import { evenSounds, removeSounds, soundsToLookAt } from './evenSound'
import { analyseMix, hasMixToMeasure } from './mixLoudness'
import { PARTS_FOLDER, partsFolder, renderInParts } from './exportParts'
import { filmEnds, filmPixels } from './filmFacts'
import { writeGraph } from './graphScript'
import { copyLooks, filterFilesOf, filterNamesOf, looksToCopy } from './filterNames'
import { needsShortPath, windowsShortPath } from './shortPath'
import { clearPalettes, stillsOf } from './stillFacts'
import { renameWithRetry } from '../net/fetchFile'
import { writeLog } from '../log'
import type { ExecutionHandle } from '../queue'
import type { SteadyPlan } from '@shared/render/steady'
import type { TransitionDef } from '@shared/transitions/registry'
import type { EncodeSpec } from '@shared/render/encode'
import type { FrameRange } from '@shared/render/exportShape'

export interface RenderOptions {
  project: Project
  outputPath: string
  canvas?: { width: number; height: number }
  crf?: number
  preset?: string
  encode?: EncodeSpec
  range?: FrameRange
  /** The running ffmpeg's chroma-key distance scale (render/keyScale.ts). */
  keyScale?: number
  /** Where steady clips' motion analysis is kept between exports (render/steady.ts). */
  steadyDir?: string
  subtitlesPath?: string
  fontsDir?: string
  captionOverlay?: { listPath: string; y: number; height: number }
  resolveAsset?: (relativePath: string) => string
  extraTransitions?: TransitionDef[]
  /**
   * Where the render's filtergraph is written for `-filter_complex_script`:
   * the export's temporaries folder (userData/tmp, beside the captions' .ass).
   * The system's temp folder when not given.
   */
  tempDir?: string
  /** What the export runs on, which decides whether it is made in parts (shared/render/parts.ts). This computer when not given: a test gives another. */
  computer?: Computer
}

/**
 * Whether a finished export's temporaries go with it: when it is done or
 * cancelled, yes; when it failed, no.
 *
 * A failed export logs the command to run it again by hand, with its graph's
 * script where the graph was (below), and that graph names the captions'
 * `.ass` in its `ass=` filter (captions.ts). ipc.ts used to remove the `.ass`
 * on any finish, so the logged command failed on a file that was gone. Both
 * stay now, and `sweepTemporaries` removes them once they are old.
 */
export function releasesTemporaries(status: JobStatus): boolean {
  return status === 'done' || status === 'cancelled'
}

/**
 * What an export leaves in its temporaries folder: its graph's script, its
 * captions, the sounds it wrote out in one shape (evenSound.ts), and the
 * copies of looks it could not name where they were (filterNames.ts
 * `copyLooks`), with a copy's own temporary that a quit cut short.
 */
const TEMPORARY = /^(graph-[0-9a-f-]{36}\.txt|captions-[0-9a-f-]{36}\.ass|sound-[0-9a-f-]{36}\.wav|look-[0-9a-f]{32}\.[a-z0-9]{1,8}(\.[0-9a-f]{8}\.part)?)$/

/**
 * Remove the scripts and captions failed exports kept, and the looks' copies,
 * once they are older than `maxAgeMs`; returns the names removed. A look's
 * copy has its time set to now each time an export uses it, so one in use is
 * never this old.
 *
 * Only those names: the folder is shared (graphics/tier2.ts renders its
 * base pass there), and a file of another kind is not this sweep's to judge.
 * By age, so a launch while another instance is exporting cannot take a file
 * from under it.
 *
 * And a folder of parts that a quit left here (exportParts.ts), whole.
 */
export async function sweepTemporaries(dir: string, maxAgeMs: number, now = Date.now()): Promise<string[]> {
  const names = await readdir(dir).catch(() => [] as string[])
  const removed: string[] = []
  for (const name of names) {
    const parts = PARTS_FOLDER.test(name)
    if (!parts && !TEMPORARY.test(name)) continue
    const file = join(dir, name)
    const info = await lstat(file).catch(() => null)
    if (!(parts ? info?.isDirectory() : info?.isFile()) || now - info!.mtimeMs < maxAgeMs) continue
    await rm(file, { recursive: parts, force: true }).catch(() => undefined)
    removed.push(name)
  }
  return removed
}

/**
 * The name an export writes while it runs: the chosen name with a token and
 * `.part` after it, in the same folder, so the finished file is moved over
 * the chosen one only when ffmpeg ended well (Round 2 item 3). Until then the
 * chosen file is never opened: ffmpeg's `-y`, a failure's and a cancel's
 * removal (ffmpeg/run.ts `discard`) all meet the temporary instead. The plan
 * names the container with `-f` (plan.ts), so the muxer never comes from this
 * name (measured for both containers and every encoder family).
 *
 * `null` too when the temporary's own name would pass 255 characters, which
 * no disk takes (a chosen name of 242 characters or more): that export also
 * goes straight to the chosen name, as today.
 *
 * `null` on Windows when the temporary would be longer than 259 characters:
 * the 2018 ffmpeg there cannot open a longer path, and an export that works
 * today must not stop working, so it goes straight to the chosen name as it
 * always did.
 */
export function partialOutputPath(
  outputPath: string,
  platform: NodeJS.Platform = process.platform,
  token: string = randomBytes(4).toString('hex')
): string | null {
  const part = `${outputPath}.${token}.part`
  // A name of its own longer than 255 characters no disk takes (measured: the Mac refuses it with ENAMETOOLONG).
  if ((platform === 'win32' ? win32 : posix).basename(part).length > 255) return null
  return platform === 'win32' && part.length > 259 ? null : part
}

/** The move's tries on win32: 5, waits of 50 to 400 ms, 750 ms in all, about one second with the tries. Not the downloads' nine seconds: a person is waiting on a finished export. */
const KEEP_ATTEMPTS = 5

/** The first of "Name (new).ext", "Name (new 2).ext", … that is not there (`stat`). */
export async function freeSibling(chosen: string, there: (path: string) => Promise<boolean> = exists): Promise<string> {
  const { dir, name, ext } = parse(chosen)
  for (let n = 1; n <= 99; n++) {
    const candidate = join(dir, `${name} (new${n === 1 ? '' : ` ${n}`})${ext}`)
    if (!(await there(candidate))) return candidate
  }
  throw new Error('Every name beside the export is taken')
}

function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    (err: NodeJS.ErrnoException) => err.code !== 'ENOENT'
  )
}

/**
 * Move a finished export into place; returns where it landed.
 *
 * Over the chosen name when it can be replaced (on win32 tried again for about
 * a second, for a scanner or a player holding it). When it cannot, beside it,
 * under the first free "Name (new).ext": the finished file is never thrown
 * away, and the old one is never touched. When even that fails, the move's
 * own error, the temporary left where it is.
 */
export async function keepRender(
  part: string,
  chosen: string,
  o: {
    platform?: NodeJS.Platform
    rename?: (from: string, to: string) => Promise<void>
    sleep?: (ms: number) => Promise<void>
    there?: (path: string) => Promise<boolean>
  } = {}
): Promise<string> {
  const move = (to: string, attempts: number | undefined): Promise<void> =>
    renameWithRetry(part, to, { platform: o.platform, attempts, rename: o.rename, sleep: o.sleep })
  try {
    await move(chosen, KEEP_ATTEMPTS)
    return chosen
  } catch {
    const sibling = await freeSibling(chosen, o.there)
    // When this move is refused too, it is the finished file that is held (a scanner reading it just after ffmpeg closed it): the downloads' longer wait (`RENAME_RETRY`, about nine seconds) before giving up.
    await move(sibling, undefined)
    return sibling
  }
}

/**
 * Where the render runs: the steady folder when a clip is steadied by vidstab,
 * whose transform the graph names by its bare file name (shared/render/steady.ts
 * `steadyFilter`), so no folder, and no letter the 2018 build's file open
 * might not take, reaches the filter. Every other path in the argv and the
 * graph is absolute (plan.ts `localInput`, the graph script, the output, the
 * captions), so the folder changes nothing else.
 */
export function renderCwd(steady: Record<string, SteadyPlan> | undefined, steadyDir: string | undefined): string | undefined {
  if (!steadyDir || !steady) return undefined
  return Object.values(steady).some((plan) => plan.kind === 'vidstab') ? steadyDir : undefined
}

/**
 * The working folder when the graph names a file relative to one
 * (filterNames.ts): the steady folder when Steady needs it (`renderCwd`),
 * else the temporaries folder. `undefined` when nothing needs one, as before.
 */
export function workingFolder(renderCwdFolder: string | undefined, named: boolean, tempDir: string): string | undefined {
  return renderCwdFolder ?? (named ? tempDir : undefined)
}

const gigabytes = (bytes: number): string => `${(bytes / 1e9).toFixed(1)} GB`

/** Two export names that are one file: by case too on Windows and the Mac, whose disks ignore it. */
function sameFile(a: string, b: string, platform: NodeJS.Platform): boolean {
  if (platform === 'win32') return a.replace(/\//g, '\\').toLowerCase() === b.replace(/\//g, '\\').toLowerCase()
  if (platform === 'darwin') return a.toLowerCase() === b.toLowerCase()
  return a === b
}

/**
 * Whether an export that is queued or running already writes this name.
 * render:start refuses it (PLAIN_EXPORT_NAME_IN_USE): the export writes a
 * temporary and moves it into place at its end, so the save dialog cannot
 * see the name as taken, and the second move would replace the first export
 * unasked.
 */
export function outputInUse(outputPath: string, jobs: readonly Job[], platform: NodeJS.Platform = process.platform): boolean {
  return jobs.some(
    (job) => job.presetId === 'render' && (job.status === 'queued' || job.status === 'running') && sameFile(job.output, outputPath, platform)
  )
}

/**
 * Turns a timeline into a running ffmpeg render with progress and cancellation.
 *
 * This is the whole reason the job queue was worth keeping from the converter
 * era: an NLE's export is a queued ffmpeg job with progress and cancel.
 */
export function startRender(
  options: RenderOptions,
  onProgress: (progress: number, speed: string | null) => void
): ExecutionHandle {
  const project = withoutMissingSounds(options.project, (path) => isLocalAbsolutePath(path) && existsSync(path))
  if (project !== options.project) console.warn(`[forge] exported without ${options.project.clips.length - project.clips.length} of the props' sounds: this copy of the app does not have them`)
  options = { ...options, project }
  const fps = options.project.settings.fps
  // What ffmpeg writes: the temporary, moved over the chosen name at the end (`partialOutputPath`).
  const part = partialOutputPath(options.outputPath)
  const target = part ?? options.outputPath
  // One cancel for every part of the job: the analysis, the render, and the moment between the render's end and the move.
  let cancelled = false
  /** Where the films' pictures end, once they were asked. */
  let ends: RenderRequest['filmEnds']
  const temp = options.tempDir ?? tmpdir()
  const shape = process.platform === 'win32' ? win32 : posix
  // The files the graph's filters open by name (filterNames.ts): the looks and the caption file.
  const filterFiles = filterFilesOf(options.project, options.subtitlesPath)
  // The looks that need a copy before they can be named from the folder the render runs in.
  const toCopy = (steady: RenderRequest['steady']): string[] => looksToCopy(filterFiles, renderCwd(steady, options.steadyDir) ?? temp, shape)
  const run = (
    request: RenderRequest,
    progress: typeof onProgress,
    copies: Readonly<Record<string, string>> = {},
    fontsDir: string | undefined = request.fontsDir,
    clearPalette?: RenderRequest['clearPalette'],
    mixGain?: RenderRequest['mixGain'],
    // A half or a part of it is a file of its own (exportParts.ts).
    to: string = target
  ): RunHandle => {
    /*
     * Where the render runs, and the names its filters open files by: the
     * steady folder when Steady needs it, else the temporaries folder when a
     * file needs a name relative to one, else nowhere in particular, as
     * always. The map is made here, never taken from the request: whatever a
     * caller's options carry under that name is replaced. The same goes for
     * `clearPalette`: only what main read of the stills reaches the plan
     * (stillFacts.ts), and for `mixGain`: only what main measured
     * (mixLoudness.ts); and for `filmEnds` (filmFacts.ts).
     */
    const steadyFolder = renderCwd(request.steady, options.steadyDir)
    const names = filterNamesOf(filterFiles, steadyFolder ?? temp, shape, copies)
    const named = Object.keys(names).length > 0
    const cwd = workingFolder(steadyFolder, named, temp)
    request = { ...request, fontsDir, filterNames: named ? names : undefined, clearPalette, mixGain, filmEnds: ends }
    const plan = buildRenderPlan({ ...request, outputPath: to })
    // The plan keeps `-filter_complex <graph>`; the spawn takes the file instead.
    const script = writeGraph(plan.args, temp)
    const args = withGraphFile(plan.args, script)
    const handle = runFfmpeg({
      args,
      complete: true,
      durationMs: Math.round(framesToSeconds(plan.durationFrames, fps) * 1000),
      outputPath: to,
      cwd,
      onProgress: progress
    })
    const removeScript = (): Promise<void> => rm(script, { force: true }).catch(() => undefined)
    return {
      cancel: handle.cancel,
      promise: handle.promise.then(removeScript, async (err: unknown) => {
        /*
         * A failure keeps its script and says how to run it again: the command,
         * pasteable, with the script's path where the graph used to be, and
         * the folder it ran from when its graph names files relative to one
         * (the app's own folder, as the script's is; named by its role too,
         * because the log's cleaner takes the path out). ipc.ts keeps its
         * captions too (`releasesTemporaries`), and a look's copy stays until
         * the launch sweep. A cancel is not a failure, and leaves nothing
         * behind. A command line the system would not start is not worth its
         * 32,000 characters in the log.
         */
        if (err instanceof CancelledError) await removeScript()
        else console.error(`[forge] export failed — its graph is in ${script}; ${cwd ? `run it from ${steadyFolder ? 'the steady folder' : 'the temporaries folder'} (${cwd}); ` : ''}${tooLongToStart(err) ? 'its command line is longer than this system starts' : `the command:\n${commandLine(FFMPEG_PATH, args, process.platform)}`}`)
        throw err
      })
    }
  }

  /*
   * ffmpeg ended well: the temporary goes over the chosen name. A cancel that
   * came after ffmpeg ended and before this still wins: the temporary goes,
   * and the chosen file is as it was.
   */
  const finish = async (): Promise<void | { output: string }> => {
    if (part === null) return
    if (cancelled) {
      await rm(part, { force: true }).catch(() => undefined)
      throw new CancelledError()
    }
    const output = await keepRender(part, options.outputPath)
    return output === options.outputPath ? undefined : { output }
  }

  const steadying = options.steadyDir !== undefined && options.project.clips.some((c) => c.steady)
  // libass's fonts folder, asked for its short path first on Windows when its own path has letters the 2018 build cannot open (shortPath.ts).
  const shortening = options.subtitlesPath !== undefined && needsShortPath(options.fontsDir)
  // The pictures whose headers are read before the plan is made (stillFacts.ts).
  const stills = stillsOf(options.project)
  // The sounds that may change part way, looked through before anything is made of them (evenSound.ts).
  const sounds = soundsToLookAt(options.project)
  // The finished mix is heard before it is written, so that one gain puts it on the project's loudness (mixLoudness.ts).
  const measuring = hasMixToMeasure(options as RenderRequest)
  // More clips than this computer can hold open at once are made in parts, if the films turn out as large as they may be (shared/render/parts.ts).
  const computer = options.computer ?? { memory: totalmem(), cores: cpus().length, platform: process.platform }
  const large = mayNeedParts(options as RenderRequest, computer)

  /*
   * A steady clip needs its motion analysed before the render can use it, so
   * the job runs in two parts: the analysis (the first quarter of the bar) and
   * the render (the rest). The loudness of the mix is measured between them
   * (mixLoudness.ts), for a twentieth of the bar: measured on a one-minute
   * 1080x1920 film it took 1 to 6 % of the export, and a larger share has the
   * time left read low all through it. Before all of it a sound that changes
   * part way is written out in one shape (evenSound.ts), and the rest is made
   * with the copy, which goes when the export ends, however it does: it can be
   * a gigabyte, and a full disk is one way to fail. A look that must be copied
   * first (filterNames.ts `copyLooks`) is copied before the render; then
   * the fonts folder's short path is asked for (shortPath.ts), and last the
   * stills' headers are read (stillFacts.ts). One cancel stops whichever is
   * running; one that lands during the copy, the question or the reading
   * starts no ffmpeg, so the chosen file is untouched and no temporary is
   * made. The reading is not waited for either: a picture on a drive that has
   * stopped answering would hold the job, and the queue behind it. Where the
   * films' pictures end is asked for in the same way, and the films' own
   * pixels when the export may be too large for one go, and then it is made in
   * parts (exportParts.ts).
   */
  const ANALYSIS_SHARE = steadying ? 0.25 : 0
  const RENDER_FROM = ANALYSIS_SHARE + (measuring ? 0.05 : 0)
  let current: { cancel: () => void } | null = null
  let made: string[] = []
  // What asks the films is let go of with the job, or an ffprobe on a drive that does not answer stays when the app is quit.
  const asking = new AbortController()
  const read = <T>(reading: Promise<T>): Promise<T> =>
    new Promise((resolve, reject) => {
      current = {
        cancel: () => {
          asking.abort()
          reject(new CancelledError())
        }
      }
      reading.then(resolve, reject)
    })
  const work = async (): Promise<void | { output: string }> => {
    let steady: RenderRequest['steady']
    if (sounds.length > 0) {
      const evening = evenSounds(options.project, temp)
      current = evening
      const even = await evening.promise
      made = even.made
      options = { ...options, project: even.project }
      if (cancelled) throw new CancelledError()
    }
    ends = await read(filmEnds(options.project, options.range, asking.signal, undefined, large))
    if (cancelled) throw new CancelledError()
    if (steadying) {
      const analysis = analyseSteady(options.project, options.steadyDir!, (f) => onProgress(f * ANALYSIS_SHARE, null), ends)
      current = analysis
      steady = await analysis.promise
      if (cancelled) throw new CancelledError()
    }
    let mixGain: RenderRequest['mixGain']
    if (measuring) {
      const listening = analyseMix(options as RenderRequest, temp, (f) => onProgress(ANALYSIS_SHARE + f * (RENDER_FROM - ANALYSIS_SHARE), null))
      current = listening
      mixGain = await listening.promise
      if (cancelled) throw new CancelledError()
    }
    const looks = toCopy(steady)
    const copies = looks.length > 0 ? await copyLooks(looks, temp) : {}
    if (cancelled) throw new CancelledError()
    let fontsDir = options.fontsDir
    if (shortening) {
      const short = await windowsShortPath(options.fontsDir!)
      if (cancelled) throw new CancelledError()
      if (short !== null) fontsDir = short
      // No path in the line: the folder is the person's own (their account's name is in it). "May": letters the system's code page has still open by the full path.
      else console.warn('[forge] the fonts folder has no plain short name on this disk; burned-in captions may use a fallback face')
    }
    const clearPalette = await read(clearPalettes(stills, undefined, () => cancelled))
    if (cancelled) throw new CancelledError()
    const progress: typeof onProgress = (p, speed) => onProgress(RENDER_FROM + p * (1 - RENDER_FROM), speed)
    const pixels = large ? await read(filmPixels(options.project, asking.signal)) : {}
    if (cancelled) throw new CancelledError()
    const known = { ...options, filmEnds: ends } as RenderRequest
    const parts = large ? exportParts(known, computer, pixels) : null
    if (parts !== null) {
      // Two numbers of the computer's and one of the edit's: nothing of the project's own words.
      writeLog('info', 'export', `made in ${parts.length} part${parts.length === 1 ? '' : 's'}: about ${gigabytes(exportBytes(known, computer, pixels))} of memory in one go, and the computer has ${gigabytes(computer.memory)}`)
      const request = { ...options, steady } as RenderRequest
      const canvas = options.canvas ?? options.project.settings
      const inParts = renderInParts({
        parts,
        fps,
        spec: encodeSpecFor(request),
        pixels: canvas.width * canvas.height,
        target,
        folder: partsFolder(part, temp),
        run: ({ only, range }, to, told) => run({ ...request, only, ...(range ? { range } : {}) }, told, copies, fontsDir, clearPalette, mixGain, to),
        onProgress: progress
      })
      current = inParts
      await inParts.promise
      return finish()
    }
    const render = run({ ...options, steady } as RenderRequest, progress, copies, fontsDir, clearPalette, mixGain)
    current = render
    await render.promise
    return finish()
  }
  const promise = work().finally(() => removeSounds(made))
  return {
    promise,
    cancel: () => {
      cancelled = true
      current?.cancel()
    }
  }
}

/** A short human label for the queue UI. */
export function describeRender(options: RenderOptions): string {
  const canvas = options.canvas ?? {
    width: options.project.settings.width,
    height: options.project.settings.height
  }
  return `${basename(options.outputPath)} · ${canvas.width}×${canvas.height}`
}
