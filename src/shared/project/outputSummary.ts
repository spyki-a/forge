import type { Project } from '../timeline'
import { hearsOnlyProps } from '../render/audibility'

/**
 * The OUTPUT strip's one line, shown while it is collapsed: what the file will
 * be, so a closed strip still says it (docs/WINDOW.md §3.16) —
 * "30 fps · -14 LUFS · captions on".
 *
 * Here rather than in the component so tests/windowStrips.test.ts can hold it in
 * plain node. The loudness is written as the Loudness row writes it ("Every
 * export measured to -14 LUFS"), with the ASCII minus, so the summary and the
 * panel it summarises spell the number the same way.
 *
 * A film in which only props' sounds are heard is not put on a loudness
 * (render/audibility.ts `onlyPropsHeard`), so neither line says that it is.
 *
 * Each phrase is a whole literal — 'captions on', not `captions ${state}` — so
 * the census (tests/fixtures/ui-census.json) can find the words in the source.
 */
export function outputSummary(project: Pick<Project, 'settings' | 'captions' | 'clips' | 'tracks' | 'assets'>): string {
  const rate = `${project.settings.fps} fps`
  // `?? undefined` as the Loudness row reads it: an older file can carry null for off.
  const lufs = project.settings.loudness ?? undefined
  const loudness = lufs === undefined ? 'loudness off' : hearsOnlyProps(project) ? 'loudness as is' : `${lufs} LUFS`
  const captions = project.captions.enabled ? 'captions on' : 'captions off'
  return [rate, loudness, captions].join(' · ')
}

/**
 * Under the Loudness row: what its choice does to the file. Of a film of props
 * alone it says no more than that it is not lifted: the export plays a mono
 * file, as every one of their sounds is, 3 dB under the window's (docs/EFFECTS.md
 * §33), so "as loud as they play here" was not true.
 */
export function loudnessLine(project: Pick<Project, 'settings' | 'clips' | 'tracks' | 'assets'>): string {
  const lufs = project.settings.loudness ?? undefined
  if (lufs === undefined) return 'Two exports can land at noticeably different levels.'
  if (hearsOnlyProps(project)) return 'Only the sounds of props are heard in this video, so they are not made louder in the export.'
  return `Every export measured to ${lufs} LUFS, so one is as loud as the next.`
}
