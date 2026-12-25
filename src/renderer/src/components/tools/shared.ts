import type { Clip, MediaAsset, Project } from '@shared/timeline'
import { songClip } from '@shared/edit/song'
import { useEditor } from '../../store'

/**
 * What the Shelf's automation tools share (docs/WINDOW.md §3.10–3.14, §6 Step 10).
 *
 * They were one panel, Automation.tsx, which worked these out once for every
 * section; each tool is a panel of its own now, so the ones several need are
 * here rather than copied into each.
 */

/**
 * The music clip on the timeline, and its asset.
 *
 * The music clip on the timeline is the range the reel is built from, so a
 * panel shows that clip rather than keeping a second idea of "the music": the
 * one rule the builds in store.ts apply too (shared/edit/song.ts).
 */
export function musicOf(project: Project): { musicClip: Clip | undefined; musicAsset: MediaAsset | null } {
  const musicClip = songClip(project)
  const musicAsset = musicClip
    ? project.assets.find((a) => a.id === musicClip.assetId) ?? null
    : null
  return { musicClip, musicAsset }
}

/** `musicOf` the open project. Subscribes to the project, never to a derived object. */
export function useMusicClip(): { musicClip: Clip | undefined; musicAsset: MediaAsset | null } {
  return musicOf(useEditor((s) => s.project))
}

/**
 * What the AI helper is baking right now, if anything.
 *
 * A long bake with no message on screen is indistinguishable from a hung app —
 * which is exactly how it read. The first bake under way speaks for all of
 * them, as it did in the Automation panel.
 */
export function bakeStatusOf(baking: Record<string, { progress: number | null; message?: string }>): {
  bakeMessage: string | null
  bakeProgress: number | null
} {
  const first = Object.values(baking)[0]
  return { bakeMessage: first?.message ?? null, bakeProgress: first?.progress ?? null }
}

/** `bakeStatusOf` the store's bakes. */
export function useBakeStatus(): { bakeMessage: string | null; bakeProgress: number | null } {
  return bakeStatusOf(useEditor((s) => s.baking))
}

/** The later presses of a burst are dropped before anything on the page hears them; its next first press, or a key, ends it. */
function dropLaterPress(e: MouseEvent): void {
  if (e.detail > 1) {
    e.preventDefault()
    e.stopPropagation()
    return
  }
  for (const type of ['mousedown', 'click'] as const) window.removeEventListener(type, dropLaterPress, true)
}

/**
 * Called on the first click of a burst (detail 1): the rest of that burst does
 * nothing, wherever it lands (UI round 1, decisions U21 and U22).
 *
 * A row that takes no second click guards only itself. A press that removes the
 * selected clip also closes the Trimmer dock, the panel grows, and a panel
 * scrolled down slides: the second click of a double-click then fell outside
 * the row, on a slider or on a pack's Get, which starts a download. The
 * mousedown is dropped too, because a slider moves on that and not on the click.
 * On the window and not in an effect: the panel may be gone by the second click.
 */
export function onePress(): void {
  for (const type of ['mousedown', 'click'] as const) window.addEventListener(type, dropLaterPress, true)
}

/**
 * An onClick for a press that moves what is under the pointer (a card opened or
 * shut, a page changed): `onePress` on its first click, or the second lands on
 * what came up there, where it can start a download or turn a switch off.
 */
export const once =
  (run: () => void) =>
  (e: Pick<MouseEvent, 'detail'>): void => {
    if (e.detail === 1) onePress()
    run()
  }
