import { rm } from 'node:fs/promises'
import { framesToSeconds } from '@shared/timeline'
import { buildRenderPlan, type RenderRequest } from '@shared/render/plan'
import { withGraphFile } from '@shared/render/graphFile'
import {
  gainGivenBack,
  gainToTarget,
  gainUnsquashed,
  isLoudnessTarget,
  limiterMayMiss,
  mixReader,
  type MixReading
} from '@shared/render/loudness'
import { CancelledError, runFfmpeg, type RunHandle } from '../ffmpeg/run'
import { writeGraph } from './graphScript'

/**
 * How loud an export's mix is, asked before the export (shared/render/loudness.ts):
 * the one gain that puts it on the project's loudness.
 */

/** ffmpeg ended well and did not say how loud the one mix is (`mixReader`). */
class NoReading extends Error {}

/**
 * What is listened to: the export itself. But a part of a film in which only
 * props' sounds are heard (audibility.ts `onlyPropsHeard`) is as loud as it is
 * in the whole film, whose voice or song the sounds were given their level for,
 * so that is what is heard then.
 */
function listenedTo(request: RenderRequest): RenderRequest {
  return request.range && buildRenderPlan({ ...request, mixGain: null }).onlyProps ? { ...request, range: undefined } : request
}

/**
 * Whether there is anything to ask: the project has a loudness and something
 * in the export is heard. An edit that cannot be planned throws here, at once,
 * and not after its sound was listened to.
 */
export function hasMixToMeasure(request: RenderRequest): boolean {
  return isLoudnessTarget(request.project.settings.loudness) && buildRenderPlan({ ...listenedTo(request), mixGain: null }).measure !== null
}

/**
 * Hear the finished mix, and once more with the gain and the limiter on it
 * when the limiter could leave it more than half a unit short. Measured on the
 * Mac, a one-hour film: 18 s and 46 s for one clip, 65 s and 94 s for sixty
 * (the mix itself is most of that, and the export pays for it again). Props'
 * sounds alone need no second hearing: their gain leaves the limiter nothing.
 *
 * Resolves with the gain, null for a mix with nothing to measure, or undefined
 * when it could not be measured, and then `loudnorm`'s single pass does it as
 * it always did: an export is never lost to this. The second run failing is
 * the same: it is the first to use the limiter, and the export would fail on
 * it too. A cancel stops whichever is running.
 */
export function analyseMix(
  request: RenderRequest,
  tempDir: string,
  onProgress: (fraction: number) => void
): { promise: Promise<number | null | undefined>; cancel: () => void } {
  const { fps, loudness } = request.project.settings
  request = listenedTo(request)
  let cancelled = false
  let running: RunHandle | null = null

  const hear = async (mixGain: number | null, progress: (fraction: number) => void): Promise<MixReading> => {
    const plan = buildRenderPlan({ ...request, mixGain })
    const script = writeGraph(plan.measure!, tempDir)
    const reader = mixReader()
    running = runFfmpeg({
      args: withGraphFile(plan.measure!, script),
      complete: true,
      durationMs: Math.round(framesToSeconds(plan.durationFrames, fps) * 1000),
      outputPath: null,
      onProgress: progress,
      onStderrLine: reader.line
    })
    try {
      await running.promise
    } finally {
      running = null
      await rm(script, { force: true }).catch(() => undefined)
    }
    if (cancelled) throw new CancelledError()
    const reading = reader.reading()
    if (reading === null) throw new NoReading()
    return reading
  }

  const promise = (async (): Promise<number | null | undefined> => {
    try {
      const mix = await hear(null, (f) => onProgress(f / 2))
      if (buildRenderPlan({ ...request, mixGain: null }).onlyProps) return gainUnsquashed(loudness!, mix)
      const gain = gainToTarget(loudness!, mix)
      if (gain === null || !limiterMayMiss(mix, gain)) return gain
      return gainGivenBack(loudness!, mix, gain, await hear(gain, (f) => onProgress((1 + f) / 2)))
    } catch (err) {
      if (cancelled || err instanceof CancelledError) throw new CancelledError()
      // Which of the two, and not the error: ffmpeg's lines name the files it read.
      console.warn(`[forge] the loudness of an export could not be measured first (${err instanceof NoReading ? 'no one reading came out' : 'the run failed'}); it is set in a single pass`)
      return undefined
    }
  })()

  return {
    promise,
    cancel: () => {
      cancelled = true
      running?.cancel()
    }
  }
}
