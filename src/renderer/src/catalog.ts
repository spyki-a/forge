import { create } from 'zustand'
import { caughtError } from '@shared/errorText'
import { faceRead } from './captionMeasure'
import type { AssetCatalog, FontMeta } from '@shared/assets/catalog'
import type { TransitionDef, TransitionFamily } from '@shared/transitions/registry'
import { TRANSITIONS } from '@shared/transitions/registry'
import { faceWeights, fontFamilies, SYSTEM_FONT_FAMILIES } from '@shared/assets/catalog'

// Re-exported so components have one import for catalog access.
export { fontFamilies, searchEntries } from '@shared/assets/catalog'

interface CatalogState {
  catalog: AssetCatalog | null
  root: string
  exists: boolean
  loading: boolean
  error: string | null
  /** Families whose @font-face has been registered with the document. */
  loadedFonts: Set<string>
  /** Families that failed, with the reason — shown on the card, not swallowed. */
  failedFonts: Map<string, string>
  /**
   * Moves each time a new catalogue forgets the failures (`load`), so a face
   * marked missing before the asset library landed is asked for again: the
   * font effects (App.tsx, Preview.tsx) list it, and the preview caches of a
   * text card and a graphic (textCanvas.ts, graphicCanvas.ts) carry it in
   * their signatures, so a picture drawn in the fallback face is drawn again.
   */
  fontsEpoch: number

  /** Built-ins plus every mask wipe found in the asset library. */
  transitions: TransitionDef[]
  /** Why the mask library is missing, when it is. Null while all is well. */
  transitionsError: string | null

  /**
   * The looks that ship with the app — .cube files the main process writes on
   * first use. Empty until `loadLooks()` lands, and empty if it failed.
   */
  looks: BuiltInLook[]
  /**
   * Whether main has answered for the looks, with some, with none or with a
   * failure. Before that an empty list is no news, and the Looks tile does not
   * say that the looks could not be made.
   */
  looksAnswered: boolean

  load: (force?: boolean) => Promise<void>
  ensureFont: (family: string) => Promise<boolean>
  loadTransitions: () => Promise<void>
  loadLooks: () => Promise<void>
}

export interface BuiltInLook {
  id: string
  name: string
  description: string
  file: string
}

/** Members of a family, so the picker can offer a handful rather than 400. */
export function transitionsByFamily(
  all: TransitionDef[]
): { family: TransitionFamily; members: TransitionDef[] }[] {
  const grouped = new Map<TransitionFamily, TransitionDef[]>()
  for (const transition of all) {
    const existing = grouped.get(transition.family)
    if (existing) existing.push(transition)
    else grouped.set(transition.family, [transition])
  }
  return [...grouped.entries()].map(([family, members]) => ({ family, members }))
}


/**
 * Whether the catalogue has settled this family: a system face, one whose
 * FontFace is registered and loaded, or one that failed (so its fallback is
 * what will be drawn for good).
 *
 * Readiness is asked here and not of `document.fonts.check`, which answers
 * true for a family no FontFace names. Measured in Chromium 152 (Chrome/152.0.7977.167),
 * 2026-10-29: `check('16px "Noto Sans Devanagari"')` and
 * `check('16px "Zzq Not A Font 123"')` both true, a FontFace added but not
 * loaded false. Before `ensureFont` registers a face, which it does only once
 * `face.load()` has resolved, nothing names it, so `check` said ready and the
 * preview cached the system's letters for Hindi (docs/CLIPS.md §6.20).
 */
export function faceSettled(
  family: string,
  state: Pick<CatalogState, 'loadedFonts' | 'failedFonts'> = useCatalog.getState()
): boolean {
  return SYSTEM_FONT_FAMILIES.has(family) || state.loadedFonts.has(family) || state.failedFonts.has(family)
}

/**
 * The catalogue's font families by name, or null while the catalogue is unread.
 *
 * The one list `captionRoute` is handed by its three callers (the export,
 * the preview's placement and the OUTPUT strip's note) and that
 * LibraryFontLine reads, so all of them take the same answer.
 */
export function catalogFamilies(catalog: AssetCatalog | null): string[] | null {
  return catalog ? fontFamilies(catalog).map((entry) => (entry.meta as FontMeta).family) : null
}

/**
 * A load asked for while one was running, run once when it ends.
 *
 * Dropped by the `loading` guard, the catalogue a pack install asks for
 * (packs.ts `rescanCatalog`) during the startup load, or during a Rescan,
 * never arrived, and the faces it brings stayed failed. As packs.ts's
 * `refreshAfter`: however many are asked meanwhile, one more load runs, and a
 * forced one if any of them was.
 */
let loadAfter: { force: boolean } | null = null

/** Registrations in flight, so a family is never fetched twice. */
const pending = new Map<string, Promise<boolean>>()

/**
 * The one looks request, shared by every caller.
 *
 * Asked for once, at startup, by the app shell (App.tsx) rather than by a
 * panel: the Inspector used to fetch them on mount, which was only "at
 * startup" because the Inspector was always on screen. StrictMode runs a
 * mount effect twice in development, so the guard is here and not in the
 * effect.
 */
let looksRequest: Promise<void> | null = null

export const useCatalog = create<CatalogState>((set, get) => ({
  catalog: null,
  root: '',
  exists: false,
  loading: false,
  error: null,
  loadedFonts: new Set(),
  failedFonts: new Map(),
  fontsEpoch: 0,
  transitions: TRANSITIONS,
  transitionsError: null,
  looks: [],
  looksAnswered: false,

  loadLooks: () => {
    looksRequest ??= (async () => {
      try {
        set({ looks: await window.forge.builtInLooks(), looksAnswered: true })
      } catch (err) {
        // The grid is empty rather than gone, and the reason is in the console.
        set({ looks: [], looksAnswered: true })
        console.warn('Built-in looks failed to load', err)
      }
    })()
    return looksRequest
  },

  load: async (force = false) => {
    if (get().loading) {
      loadAfter = { force: force || (loadAfter?.force ?? false) }
      return
    }
    set({ loading: true, error: null })
    try {
      const { catalog, root, exists } = await window.forge.assetCatalog(force)
      /*
       * A new catalogue settles nothing the old one said (fine-tuning Round 5,
       * item 1): a face recorded "not in the catalog" before the asset library
       * landed would otherwise be answered false for good, so the preview and
       * the drawn export kept the fallback face until a restart. Every failure
       * is forgotten, a load error too (asked again, it is recorded again), and
       * the epoch moves so the font effects ask again and the preview caches
       * draw again. Registered faces stay registered.
       */
      set((s) => ({
        catalog,
        root,
        exists,
        loading: false,
        ...(s.failedFonts.size > 0 ? { failedFonts: new Map<string, string>(), fontsEpoch: s.fontsEpoch + 1 } : {})
      }))
    } catch (err) {
      set({
        loading: false,
        error: caughtError(err, 'library')
      })
    }
    if (loadAfter) {
      const again = loadAfter
      loadAfter = null
      await get().load(again.force)
    }
  },

  /**
   * Register a font with the document so it can be previewed and rendered.
   *
   * System families are already installed, so registering them would download
   * nothing and could shadow the real face — they resolve by name instead.
   */
  loadTransitions: async () => {
    try {
      const masks = await window.forge.transitionLibrary()
      // Built-ins first: they are the ones that work with no asset library.
      set({ transitions: [...TRANSITIONS, ...masks], transitionsError: null })
    } catch (err) {
      /*
       * Say so, rather than quietly showing eight.
       *
       * This used to swallow the error entirely, on the reasoning that the
       * built-ins are still a usable set. They are — but the difference between
       * 412 transitions and 8 is the difference between the feature working and
       * the feature being gone, and nothing on screen distinguished "you have no
       * asset library" from "the library failed to load". Reported as the
       * transitions having disappeared, which is exactly what it looks like.
       */
      set({ transitionsError: caughtError(err, 'transition library') })
    }
  },

  ensureFont: async (family: string) => {
    if (SYSTEM_FONT_FAMILIES.has(family)) return true
    if (get().loadedFonts.has(family)) return true
    if (get().failedFonts.has(family)) return false
    /*
     * No catalog YET is not "not in the catalog".
     *
     * Recorded as a failure, it became one for good: the Preview asks for the
     * caption font in its first effect, before the shell has even started the
     * catalog load (a child's effects run before its parent's), so the default
     * caption face was marked missing at every launch and the second ask, once
     * the catalog had landed, was answered from that mark. Measured, 2026-10-02.
     * A real catalog without the family still records it, below.
     */
    if (get().catalog === null) return false

    const existing = pending.get(family)
    if (existing) return existing

    /*
     * Answered here, before a promise goes into `pending`: inside it, this
     * return ran before `pending.set` and outside the `finally` that clears a
     * load, so the answered false stayed in the map for good, and an ask after
     * a new catalogue had forgotten the failure was handed that old false
     * (fine-tuning Round 5, item 1).
     */
    const entry = fontFamilies(get().catalog).find(
      (f) => (f.meta as FontMeta).family === family
    )
    if (!entry) {
      set((s) => ({ failedFonts: new Map(s.failedFonts).set(family, 'not in the catalog') }))
      return false
    }

    const promise = (async () => {
      try {
        // Bytes, not a URL: a URL source goes through a CORS fetch that the
        // custom protocol cannot satisfy cleanly. An ArrayBuffer source has no
        // network step at all.
        const data = await window.forge.assetFontData(entry.file)
        const face = new FontFace(family, data, faceWeights(family))
        await face.load()
        document.fonts.add(face)
        faceRead(family, data)
        set((s) => ({ loadedFonts: new Set(s.loadedFonts).add(family) }))
        return true
      } catch (err) {
        // A font that will not load must not break the picker — but it must not
        // be invisible either. A silent failure here looks exactly like "the
        // preview feature was never built", which cost us two rounds.
        set((s) => ({ failedFonts: new Map(s.failedFonts).set(family, caughtError(err, `font ${family}`)) }))
        return false
      } finally {
        pending.delete(family)
      }
    })()

    pending.set(family, promise)
    return promise
  },

}))
