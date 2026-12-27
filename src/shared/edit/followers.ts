import type { Clip, Project } from '../timeline'

/**
 * A sound that follows a clip on screen (`Clip.forGraphic`), the same way for a
 * graphic (graphics/apply.ts) and for a prop (propSounds.ts).
 */

/**
 * The sound moved `by` frames, as its clip was. One that would begin before
 * frame 0 starts there part-way into its file, so its peak still lands on its
 * frame, and null is one with nothing left after frame 0.
 */
export function shiftedSound(sound: Clip, by: number): Clip | null {
  const start = sound.start + by
  /*
   * A sound standing on frame 0 part-way into its file (cut there by an
   * earlier step of the same drag, or placed there by graphicSounds) gets
   * its head back when its clip moves later, up to the frames it was cut:
   * a drag left and back leaves the sound a fresh placement gives.
   */
  const back = by > 0 && sound.start === 0 && sound.inPoint > 0 ? Math.min(sound.inPoint, by) : 0
  if (back > 0) return { ...sound, start: start - back, inPoint: sound.inPoint - back, duration: sound.duration + back }
  if (start >= 0) return { ...sound, start }
  // Frames, so integers: the cut is exact, no rounding.
  const cut = -start
  return cut >= sound.duration ? null : { ...sound, start: 0, inPoint: sound.inPoint + cut, duration: sound.duration - cut }
}

/**
 * Of the assets the clips `gone` stood on, those the app brought
 * (`broughtBy`) that no clip of `project` uses: Clear's sweep (docs/CLIPS.md
 * §6.14), for the files a graphic's sounds stood on. A file you imported
 * carries no `broughtBy` and stays; a graphic's drawn asset carries none either.
 */
export function withoutUnusedBrought(project: Project, gone: readonly Clip[]): Project {
  if (gone.length === 0) return project
  const used = new Set(project.clips.map((c) => c.assetId))
  const stood = new Set(gone.map((c) => c.assetId))
  const assets = project.assets.filter((a) => !(stood.has(a.id) && a.broughtBy !== undefined && !used.has(a.id)))
  return assets.length === project.assets.length ? project : { ...project, assets }
}
