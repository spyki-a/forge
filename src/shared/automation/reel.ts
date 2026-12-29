import type { Clip, CropRect, MediaAsset, Motion, MotionMove, Project } from '../timeline'
import { REEL_RULE, findFreeSlot, secondsToFrames } from '../timeline'
import { safeCrop, solveCrop, type Size } from '../render/crop'
import type { PieceOn } from './beatCuts'
import type { MusicAnalysis, PlannedCut, TransitionTier } from './cutPlan'
import { planCuts, transitionTierFor, type CutPlanOptions } from './cutPlan'
import { MAX_UPSCALE, MIN_CUT_SCALE_RATIO } from './framing'
import type { ReelMoment } from './reelMoments'

/**
 * Build a beat-synced reel from stills.
 *
 * The music owns all the timing: photos have no rhythm of their own, so every
 * cut point comes from the analysis. What the music does NOT own is the camera —
 * that is chosen here, from a repertoire wide enough that the reel does not
 * settle into a pattern. See docs/AUTOMATION.md §5.
 */

export { REEL_RULE }

export interface ReelShot {
  assetId: string
  startFrame: number
  durationFrames: number
  motion: Motion | null
  transitionTier: TransitionTier | null
  reason: string
}

export interface ReelOptions extends CutPlanOptions {
  /** Camera-move strength; 0 disables motion. */
  motionAmount?: number
  /**
   * Asset ids with a usable depth bake.
   *
   * Parallax is decided per shot, not per reel: a photo that would not separate
   * gets the ordinary flat move and the reel is still coherent. Passing the set
   * in keeps the decision here, where it is pure and testable, rather than in
   * the store where it would not be.
   */
  parallaxAssets?: ReadonlySet<string>
}

export const DEFAULT_MOTION_AMOUNT = 0.14

/**
 * Stills need far more transitions than footage does.
 *
 * The ~90% hard-cut finding comes from editing *footage*, where the subject's
 * own movement carries the cut. Two unrelated photographs have no such
 * continuity, so the same rate leaves a reel looking like a contact sheet. A
 * majority of cuts get a treatment here, and the treatments stay short.
 */
export const DEFAULT_REEL_TRANSITION_RATE = 0.55

/** Punctuation on the biggest moments; a whole reel of it would be unwatchable. */
const SHAKE_HZ = 11

/**
 * Move pools by energy.
 *
 * Quiet passages get slow drifts, peaks get pushes. Matching the camera to the
 * music is the difference between a reel that breathes and one that is merely
 * on time.
 */
const CALM: MotionMove[] = ['panRight', 'out', 'panLeft', 'outLeft', 'panUp', 'outRight']
const MID: MotionMove[] = ['in', 'panRight', 'inLeft', 'panDown', 'inRight', 'panLeft']
const PEAK: MotionMove[] = ['in', 'inRight', 'inUp', 'inLeft', 'inDown', 'out']

/**
 * Moves for a shot that has depth planes.
 *
 * A centred push is the WORST move to show parallax with. Its displacement is
 * radial, so the planes separate by a few percent spread evenly around the
 * frame and the result reads as a slightly odd zoom — which is exactly what the
 * first parallax build looked like.
 *
 * A lateral move is unmistakable: the foreground slides across the background.
 * At the capped amount a pan moves the near plane about 10% of frame width and
 * the back plane about 3%, so roughly 7% of open, obvious separation. So a
 * depth shot pans, and only drifts diagonally for variety — it never sits on a
 * dead-centre push.
 */
const PARALLAX: MotionMove[] = [
  'panRight',
  'panLeft',
  'panDown',
  'inLeft',
  'panUp',
  'inRight'
]

/** A move followed by its mirror reads as a bounce, so those pairs are skipped. */
const OPPOSITE: Partial<Record<MotionMove, MotionMove>> = {
  in: 'out',
  out: 'in',
  inLeft: 'inRight',
  inRight: 'inLeft',
  inUp: 'inDown',
  inDown: 'inUp',
  outLeft: 'outRight',
  outRight: 'outLeft',
  panLeft: 'panRight',
  panRight: 'panLeft',
  panUp: 'panDown',
  panDown: 'panUp'
}

/**
 * Choose the move for a shot.
 *
 * Deterministic in the shot index, so rebuilding a reel does not reshuffle every
 * move the user has already watched. The stride is coprime with the pool size,
 * which walks the whole pool without ever picking neighbours in order.
 */
export function chooseMove(
  index: number,
  energyTier: number,
  previous: MotionMove | null,
  hasDepth = false
): MotionMove {
  const pool = hasDepth ? PARALLAX : energyTier >= 3 ? PEAK : energyTier <= 1 ? CALM : MID
  const stride = 5
  for (let attempt = 0; attempt < pool.length; attempt++) {
    const move = pool[(index * stride + attempt) % pool.length]
    if (move === previous) continue
    if (previous && OPPOSITE[previous] === move) continue
    return move
  }
  return pool[index % pool.length]
}

/** The camera's move over one photo. `hit`: it comes in on the drop, or on a great hit. */
function photoMove(
  { index, tier, hit, previous, hasDepth }: { index: number; tier: number; hit: boolean; previous: MotionMove | null; hasDepth: boolean },
  amount: number
): Motion | null {
  if (!(amount > 0)) return null
  if (hit) {
    /*
     * The one place a held shot beats a moving one: let the music hit.
     *
     * With depth planes the subject is held and the scene takes the hit,
     * which reads as force applied to the world rather than a camera
     * wobble. Unlike parallax this cannot expose the baked fill — a subject
     * that does not move keeps covering exactly the same pixels.
     */
    return {
      kind: 'shake',
      amount: amount * (hasDepth ? 1.1 : 0.6),
      hz: SHAKE_HZ,
      ...(hasDepth ? { anchor: 'subject' as const } : {})
    }
  }
  // Peaks want more travel than a verse does.
  const scale = tier >= 3 ? 1.45 : tier <= 1 ? 0.8 : 1
  return {
    kind: hasDepth ? 'parallax' : 'kenburns',
    direction: chooseMove(index, tier, previous, hasDepth),
    // No reduction for depth: planeAmount already caps the spread at what
    // the baked fill band can cover, and scaling down on top of that was
    // what made the first parallax build look like an uneven Ken Burns.
    amount: amount * scale
  }
}

/**
 * Assign images to the shots a cut plan defines.
 *
 * Images cycle when there are fewer than shots, which is the common case — a
 * dozen photos over a 30-second track. Cycling beats stretching each one,
 * because a still held for eight seconds is dead air however it moves.
 */
export function planReel(
  images: MediaAsset[],
  analysis: MusicAnalysis,
  options: ReelOptions
): ReelShot[] {
  if (images.length === 0) return []

  const cuts = planCuts(analysis, {
    ...options,
    transitionRate: options.transitionRate ?? DEFAULT_REEL_TRANSITION_RATE,
    transitionsOn: options.transitionsOn ?? 'all'
  })
  if (cuts.length === 0) return []

  const fps = options.fps
  const amount = options.motionAmount ?? DEFAULT_MOTION_AMOUNT
  const shots: ReelShot[] = []
  let previous: MotionMove | null = null

  for (let i = 0; i < cuts.length; i++) {
    const cut: PlannedCut = cuts[i]
    /*
     * Length from the next cut's FRAME, not from the millisecond gap.
     *
     * The two disagree by a frame whenever the rounding goes different ways,
     * and a shot one frame too long overlaps the next one — which `findFreeSlot`
     * then resolves by nudging that shot a frame later, off the beat it was
     * planned for. Measuring between the frames the cuts actually landed on
     * makes the shots tile exactly, with no gap and nothing to resolve.
     */
    const endFrame =
      i + 1 < cuts.length
        ? cuts[i + 1].frame
        : secondsToFrames(analysis.durationMs / 1000, fps)
    const durationFrames = endFrame - cut.frame
    if (durationFrames < 2) continue

    const assetId = images[shots.length % images.length].id
    const hasDepth = options.parallaxAssets?.has(assetId) ?? false

    const motion = photoMove({ index: shots.length, tier: cut.energyTier, hit: cut.reason === 'drop', previous, hasDepth }, amount)
    // A shake goes nowhere: the shot after it follows the last move there was.
    if (motion && motion.kind !== 'shake') previous = motion.direction

    shots.push({
      assetId,
      startFrame: cut.frame,
      durationFrames,
      motion,
      transitionTier: cut.transitionTier,
      reason:
        (cut.reason === 'drop'
          ? 'on the drop'
          : cut.reason === 'section'
            ? 'section change'
            : cut.reason === 'buildup-end'
              ? 'end of the build'
              : cut.reason === 'lyric'
                ? // Naming the word is the whole value of cutting to it: the
                  // timeline can then be read back against the song.
                  `on “${cut.label ?? 'the word'}”`
                : cut.reason === 'opening'
                  ? 'before the first beat'
                  : 'on the beat') + (motion?.kind === 'parallax' ? ' · depth' : '')
    })
  }

  return shots
}

/**
 * The photos a reel will use, distinct and in first-use order (POLISH.md Round 7, item 8).
 *
 * Which photo a shot takes depends only on the cuts, never on depth (the
 * parallax set changes a shot's move, not its picture), so this is known
 * before any bake: the store bakes depth for these alone, not for every photo
 * in Upload. Pass the options planReel will get, lyrics included, since the
 * words change the cuts.
 */
export function reelPhotos(images: MediaAsset[], analysis: MusicAnalysis, options: ReelOptions): string[] {
  const used: string[] = []
  for (const shot of planReel(images, analysis, { ...options, parallaxAssets: undefined })) {
    if (!used.includes(shot.assetId)) used.push(shot.assetId)
  }
  return used
}

export function reelClips(project: Project, shots: ReelShot[], trackId: string): Clip[] {
  let placed: Project = { ...project, clips: [...project.clips] }

  return shots.map((shot, index) => {
    const start = findFreeSlot(placed, trackId, shot.startFrame, shot.durationFrames)
    const clip: Clip = {
      id: `reel-${index}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      assetId: shot.assetId,
      trackId,
      start,
      duration: shot.durationFrames,
      inPoint: 0,
      volume: 1,
      transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
      color: { brightness: 0, contrast: 1, saturation: 1 },
      generatedBy: { rule: REEL_RULE, reason: shot.reason },
      ...(shot.motion ? { motion: shot.motion } : {})
    }
    // Later shots must see earlier ones, or they all collapse onto one slot.
    placed = { ...placed, clips: [...placed.clips, clip] }
    return clip
  })
}

/* ------------------------------------------------- a reel with videos in it */

/** Why a piece begins where it does, as its clip says it. The tile finds the piece on the biggest hit by the first. */
export const ON_THE_BIGGEST_HIT = 'on the biggest hit'
const REASONS: Record<PieceOn, string> = {
  biggest: ON_THE_BIGGEST_HIT,
  great: 'on a big hit',
  hit: 'on a hit',
  bar: 'on beat 1',
  beat: 'on the beat',
  attack: 'on an attack',
  start: 'the song begins',
  even: 'between'
}
/** A song's strongest hit that is weaker than this by itself is not called the biggest: a ballad has none. */
const CLEAR_HIT = 0.45

/**
 * How far a picture is moved aside where it cannot come closer, in shares of
 * its crop. Whoever is filmed stands in the middle as a rule: half the crop
 * aside cut them in two. Less than the least is not seen as another picture.
 */
const ASIDE_MOST = 0.2
const ASIDE_LEAST = 0.15

/**
 * The part of a video that is shown: all of it, or what fills the frame, from
 * the middle. One that would look like the picture before it, or that was shown
 * already, comes closer, so that the cut can be seen. Where that would make it
 * soft it is moved a little to one side, into what the frame leaves out, and
 * then to the other (`turn`).
 */
export function pieceCrop(asset: Pick<MediaAsset, 'width' | 'height'>, canvas: Size, { whole, reframed, turn = 0 }: { whole: boolean; reframed: boolean; turn?: number }): CropRect | undefined {
  const source = { width: asset.width ?? 0, height: asset.height ?? 0 }
  const plain = whole ? undefined : solveCrop(asset, canvas)
  if (!reframed || source.width <= 0 || source.height <= 0) return plain
  const from = plain ?? { x: 0, y: 0, ...source }
  const blown = (whole ? Math.min : Math.max)(canvas.width / from.width, canvas.height / from.height)
  const inside = (crop: CropRect): CropRect | undefined => safeCrop(crop, source) ?? undefined
  if (blown * MIN_CUT_SCALE_RATIO > MAX_UPSCALE) {
    const side = (all: number, own: number): number => {
      const by = Math.min((all - own) / 2, own * ASIDE_MOST)
      return by < own * ASIDE_LEAST ? 0 : turn % 2 === 0 ? -by : by
    }
    const [x, y] = [side(source.width, from.width), side(source.height, from.height)]
    if (x !== 0 || y !== 0) return inside({ ...from, x: from.x + x, y: from.y + y })
  }
  const [width, height] = [from.width / MIN_CUT_SCALE_RATIO, from.height / MIN_CUT_SCALE_RATIO]
  return inside({ x: from.x + (from.width - width) / 2, y: from.y + (from.height - height) / 2, width, height })
}

/** How loud a song is under a piece, in the four steps a photo's move goes by. */
const tierOf = (loud: number): number => (loud < 0.25 ? 0 : loud < 0.5 ? 1 : loud < 0.75 ? 2 : 3)

const isGreat = ({ on }: ReelMoment): boolean => on === 'biggest' || on === 'great'

export interface VideoReelOptions {
  /** The song clip's first frame on the timeline. */
  offset: number
  /** The whole picture, with black beside it. */
  whole: boolean
  motionAmount: number
  transitionRate: number
}

/** The clips of a reel with videos in it, on a track with nothing under the song, and which of them a transition leads into. */
export function videoReelClips(project: Project, moments: readonly ReelMoment[], trackId: string, o: VideoReelOptions): { clips: Clip[]; tiers: (TransitionTier | null)[] } {
  const assets = new Map(project.assets.map((asset) => [asset.id, asset]))
  const canvas = { width: project.settings.width, height: project.settings.height }
  const isStill = (m: ReelMoment | undefined): boolean => m !== undefined && assets.get(m.assetId)?.kind === 'image'
  const stamp = Date.now().toString(36)
  let previous: MotionMove | null = null
  let [photos, turns] = [0, 0]

  const clips = moments.map((m, index): Clip => {
    const asset = assets.get(m.assetId)!
    const still = isStill(m)
    const motion = still ? photoMove({ index: photos++, tier: tierOf(m.loud), hit: isGreat(m), previous, hasDepth: false }, o.motionAmount) : null
    if (motion && motion.kind !== 'shake') previous = motion.direction
    const crop = pieceCrop(asset, canvas, { whole: o.whole, reframed: m.reframed, turn: m.reframed ? turns++ : 0 })
    return {
      id: `reel-${index}-${stamp}-${Math.random().toString(36).slice(2, 6)}`,
      assetId: m.assetId,
      trackId,
      start: o.offset + m.from,
      duration: m.frames,
      inPoint: m.inPoint,
      volume: 1,
      // Only the song is heard. The flag and not the volume: Mute in the Trimmer brings one piece back as loud as it was.
      ...(still ? {} : { muted: true }),
      // The crop is in whole even pixels: `cover` leaves no black line where it is one short.
      transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, ...(o.whole ? {} : { fit: 'cover' as const }) },
      color: { brightness: 0, contrast: 1, saturation: 1 },
      generatedBy: { rule: REEL_RULE, reason: m.on === 'biggest' && (m.strength ?? 0) < CLEAR_HIT ? REASONS.great : REASONS[m.on] },
      ...(crop ? { crop } : {}),
      ...(motion ? { motion } : {})
    }
  })

  // Between two photos as many transitions as ever, evenly. A cut into a video or out of one is plain: it has no picture to spare behind its end.
  const between = moments.flatMap((m, i) => (i > 0 && isStill(m) && isStill(moments[i - 1]) ? [i] : []))
  const count = o.transitionRate > 0 && between.length > 0 ? Math.max(1, Math.round(between.length * o.transitionRate)) : 0
  const led = new Set(Array.from({ length: count }, (_, k) => between[Math.floor((k * between.length) / count)]))
  return { clips, tiers: moments.map((m, i) => (led.has(i) ? transitionTierFor(isGreat(m) ? 'drop' : 'grid', tierOf(m.loud)) : null)) }
}
