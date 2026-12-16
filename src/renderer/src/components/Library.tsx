import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Package, RefreshCw, Search } from 'lucide-react'
import type React from 'react'
import type { AssetKind, CatalogEntry, FontMeta, TitleMeta } from '@shared/assets/catalog'
import { isClipSticker, libraryIsEmpty, searchEntries, stickerCategoryLabel } from '@shared/assets/catalog'
import { assetPath } from '@shared/assetPath'
import { LIBRARY_GRAPHICS, TILE_FRAME, libraryDragPayload, librarySampleFace, searchLibraryGraphics, tileFit, type LibraryGraphic } from '@shared/graphics/library'
import { paintDrawList2d } from '@shared/graphics/paint'
import { graphicStyleOf, type GraphicStyle } from '@shared/graphics/style'
import {
  BUILT_IN_HEADING,
  BUILT_IN_TILE_TITLE,
  MORE_WITH_LIBRARY,
  applyBuiltInTransition,
  builtInDragPayload,
  searchBuiltInTransitions
} from '@shared/transitions/builtIn'
import type { TransitionDef } from '@shared/transitions/registry'
import { useCatalog } from '../catalog'
import { useEditor } from '../store'
import { assetUrl } from '../media'
import { setDragPayload } from '../dragPayload'
import { graphicMeasure } from '../graphicCanvas'
import { PackList } from './PackList'
import { usePacks } from '../packs'

const KINDS: { id: AssetKind; label: string }[] = [
  { id: 'font', label: 'Fonts' },
  { id: 'prop', label: 'Props' },
  { id: 'sticker', label: 'Stickers' },
  { id: 'transition', label: 'Transitions' },
  { id: 'title', label: 'Titles' },
  { id: 'sfx', label: 'SFX' }
]

/**
 * A drawer: a kind of file in the disk catalogue, or the graphics engine's
 * templates (try-out 1 piece 6, 2026-11-15), which are no file: no scanner,
 * no pack and no search of the catalogue reach them, so the widening is the
 * renderer's alone and `AssetKind` stays the catalogue's.
 */
export type LibraryDrawer = AssetKind | 'graphic'

/** The Graphics drawer's chip, after the catalogue's six (graphics/library.ts). */
export const GRAPHICS_DRAWER_LABEL = 'Graphics'

/** A Graphics tile's tooltip, after its name. */
export const GRAPHIC_TILE_TITLE = '— click to add at the playhead, or drag onto the timeline'

const DRAWERS: { id: LibraryDrawer; label: string }[] = [...KINDS, { id: 'graphic', label: GRAPHICS_DRAWER_LABEL }]

/** Rendered at once; more load as the grid is scrolled. */
const PAGE = 120

/**
 * The asset library: fonts, props, stickers, transitions, titles and sounds,
 * and the packs that bring more; and, last, the Graphics drawer, the graphics
 * engine's templates drawn in the project's look (graphics/library.ts), which
 * needs no catalogue and offers no pack.
 *
 * It opens on Stickers (the user, WINDOW.md §7.6): it used to open on Fonts,
 * the one drawer where nothing can be clicked or dragged, which as a Shelf
 * tile reads as broken. `initialKind` opens it on another drawer — the
 * Transitions tile opens it on Transitions (shelf/panels.tsx). Read once, on
 * mount: the chips own the drawer after that.
 */
export function Library({ initialKind = 'sticker' }: { initialKind?: LibraryDrawer } = {}): ReactNode {
  const catalog = useCatalog((s) => s.catalog)
  const root = useCatalog((s) => s.root)
  const loading = useCatalog((s) => s.loading)
  const error = useCatalog((s) => s.error)
  const load = useCatalog((s) => s.load)
  const loadPacks = usePacks((s) => s.load)
  const ensureFont = useCatalog((s) => s.ensureFont)
  const loadedFonts = useCatalog((s) => s.loadedFonts)
  const failedFonts = useCatalog((s) => s.failedFonts)

  const audition = useEditor((s) => s.audition)
  const setAudition = useEditor((s) => s.setAudition)
  const placeLibraryGraphic = useEditor((s) => s.placeLibraryGraphic)
  const setTransition = useEditor((s) => s.setTransition)
  const notify = useEditor((s) => s.notify)
  const graphicsLook = useEditor((s) => s.project.graphics)
  const [kind, setKind] = useState<LibraryDrawer>(initialKind)
  const graphicsDrawer = kind === 'graphic'
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const [category, setCategory] = useState<string | null>(null)
  const [showPacks, setShowPacks] = useState(false)
  const [autoOpenedPacks, setAutoOpenedPacks] = useState(false)
  const scrollerRef = useRef<HTMLDivElement | null>(null)
  const sentinelRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!catalog && !loading) void load()
  }, [catalog, loading, load])

  /*
   * Leaving the Library ends the audition.
   *
   * A sound picked here opens the Trimmer dock (dock.ts) for as long as it is
   * being auditioned, and before step 8 nothing ever set it back: without
   * this, one click on an SFX would keep the dock open for the rest of the
   * session, under every tab. The dock's own X ends it too (TrimmerDock.tsx).
   */
  useEffect(() => () => setAudition(null), [setAudition])

  const empty = libraryIsEmpty(catalog)

  /*
   * An empty library IS the offer.
   *
   * A packaged build ships with no library: from CI its assets are only the
   * app's own two Noto faces (docs/CLIPS.md §6.20, D10), which every catalogue
   * lists, pack or none. So "empty" is empty of everything BUT those
   * (`libraryIsEmpty`) — counting them, no catalogue is ever empty and the
   * packs never open themselves. The first thing most people will ever see
   * here is "Nothing here." Putting the packs behind a button they would have
   * to find first makes that dead end look like the product.
   *
   * Opened once, then left alone — deriving it from `empty` instead meant the
   * list vanished the instant an install finished, taking the Remove button and
   * every other pack with it. The panel that just did something is not the
   * panel to make disappear; after this the toggle owns it.
   *
   * Set during render, React's pattern for state that follows a prop, rather
   * than in an effect: the same once-only latch, and the first render that has
   * an empty catalogue already shows the list
   * (tests/renderer/libraryPacksOpen.test.tsx renders it).
   */
  if (catalog && empty && !autoOpenedPacks) {
    setAutoOpenedPacks(true)
    setShowPacks(true)
  }

  // The library's own transitions, before the built-ins are counted in: none means the drawer says more come with it.
  const libraryTransitions = useMemo(() => (catalog?.entries ?? []).filter((entry) => entry.kind === 'transition').length, [catalog])

  const counts = useMemo(() => {
    const totals: Partial<Record<LibraryDrawer, number>> = { graphic: LIBRARY_GRAPHICS.length }
    for (const entry of catalog?.entries ?? []) {
      totals[entry.kind] = (totals[entry.kind] ?? 0) + 1
    }
    // The built-in transitions are tiles of this drawer too, library or none (shared/transitions/builtIn.ts).
    totals.transition = (totals.transition ?? 0) + searchBuiltInTransitions('').length
    return totals
  }, [catalog])

  const kindMatches = useMemo(
    () => (kind === 'graphic' ? [] : searchEntries(catalog, query, kind)),
    [catalog, query, kind]
  )
  // The built-in transitions, searched by name: they need no catalogue (transitions/builtIn.ts).
  const builtInMatches = useMemo(() => (kind === 'transition' ? searchBuiltInTransitions(query) : []), [kind, query])
  // The Graphics drawer's tiles, searched by name: they need no catalogue (graphics/library.ts).
  const graphicMatches = useMemo(() => (kind === 'graphic' ? searchLibraryGraphics(query) : []), [kind, query])
  // The project's look, overrides included, as OUTPUT's sample draws it: a tile redraws when it changes.
  const look = useMemo(() => graphicStyleOf({ graphics: graphicsLook }, {}), [graphicsLook])

  /*
   * Sheet ⑨'s "Categories: Telugu, Hindi, trending …etc".
   *
   * Only for stickers, and only once there is more than one — a row that always
   * reads "All · Telugu" is a control that has never had a decision to make.
   * Derived from what is INSTALLED rather than from the manifest, so it lists
   * what this person actually has rather than what they could have.
   */
  const categories = useMemo(() => {
    if (kind !== 'sticker') return []
    const seen = new Map<string, string>()
    for (const entry of catalog?.entries ?? []) {
      if (entry.kind !== 'sticker' || !isClipSticker(entry.meta)) continue
      const raw = entry.meta.category
      if (raw && !seen.has(raw)) seen.set(raw, stickerCategoryLabel(raw))
    }
    return [...seen].map(([raw, label]) => ({ raw, label })).sort((a, b) => a.label.localeCompare(b.label))
  }, [catalog, kind])

  const matches = useMemo(() => {
    if (!category) return kindMatches
    return kindMatches.filter(
      (entry) => isClipSticker(entry.meta) && entry.meta.category === category
    )
  }, [kindMatches, category])

  // A category chosen under Stickers means nothing under Fonts, and a filter
  // nobody can see is a panel that looks empty for no reason.
  useEffect(() => setCategory(null), [kind])

  useEffect(() => setLimit(PAGE), [kind, query, category])

  // Grow the page as the sentinel comes into view, rather than rendering 1,239
  // nodes up front.
  useEffect(() => {
    const sentinel = sentinelRef.current
    const scroller = scrollerRef.current
    if (!sentinel || !scroller) return
    const observer = new IntersectionObserver(
      (records) => {
        if (records.some((r) => r.isIntersecting)) {
          setLimit((current) => Math.min(current + PAGE, matches.length))
        }
      },
      { root: scroller, rootMargin: '200px' }
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [matches.length, kind, query])

  const visible = matches.slice(0, limit)

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-1.5 border-b border-ink-800 px-2 py-1.5">
        <Search size={12} className="shrink-0 text-ink-600" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search the library"
          className="min-w-0 flex-1 bg-transparent text-[11.5px] text-ink-200 outline-none placeholder:text-ink-600"
        />
        <span className="shrink-0 font-mono text-[10px] tabular-nums text-ink-600">
          {graphicsDrawer ? graphicMatches.length : matches.length + builtInMatches.length}
        </span>
        <button
          onClick={() => {
            /*
             * Opening the list with its button is a press, so it reads the
             * owner's release file (a refresh); the list that opens itself on
             * an empty library, above, asks nothing.
             */
            if (!showPacks) void loadPacks(true)
            setShowPacks(!showPacks)
          }}
          title="Asset packs — download more fonts, transitions and stickers"
          className={`shrink-0 rounded p-0.5 hover:bg-ink-800 hover:text-ink-200 ${
            showPacks ? 'text-accent-400' : 'text-ink-600'
          }`}
        >
          <Package size={11} />
        </button>
        <button
          onClick={() => void load(true)}
          title="Rescan the asset library"
          className="shrink-0 rounded p-0.5 text-ink-600 hover:bg-ink-800 hover:text-ink-200"
        >
          <RefreshCw size={11} className={loading ? 'animate-spin' : undefined} />
        </button>
      </div>

      <div className="flex flex-wrap gap-1 border-b border-ink-800 px-2 py-1.5">
        {DRAWERS.map((entry) => (
          <button
            key={entry.id}
            onClick={() => setKind(entry.id)}
            className={`rounded px-1.5 py-0.5 text-[10.5px] transition-colors ${
              kind === entry.id
                ? 'bg-ink-700 text-ink-200'
                : 'bg-ink-850 text-ink-400 hover:bg-ink-800'
            }`}
          >
            {entry.label}
            <span className="ml-1 text-ink-600">{counts[entry.id] ?? 0}</span>
          </button>
        ))}
      </div>

      {categories.length > 1 && (
        <div className="flex flex-wrap gap-1 border-b border-ink-800 px-2 py-1.5">
          <button
            onClick={() => setCategory(null)}
            className={`rounded px-1.5 py-0.5 text-[10.5px] transition-colors ${
              category === null
                ? 'bg-accent-500 font-medium text-ink-950'
                : 'bg-ink-850 text-ink-400 hover:bg-ink-800'
            }`}
          >
            All
          </button>
          {categories.map((entry) => (
            <button
              key={entry.raw}
              onClick={() => setCategory(entry.raw === category ? null : entry.raw)}
              title={entry.raw.replace(/^\d+[_-]/, '').replace(/[_-]+/g, ' ')}
              className={`rounded px-1.5 py-0.5 text-[10.5px] transition-colors ${
                category === entry.raw
                  ? 'bg-accent-500 font-medium text-ink-950'
                  : 'bg-ink-850 text-ink-400 hover:bg-ink-800'
              }`}
            >
              {entry.label}
            </button>
          ))}
        </div>
      )}

      <div ref={scrollerRef} className="flex-1 overflow-y-auto p-2">
        {/*
          The built-in transitions first, library or none: they need nothing
          installed. A click applies one to the selected clip, a drag onto a
          clip applies it there, as the library's own transitions do.
        */}
        {builtInMatches.length > 0 && (
          <div data-builtin-transitions className="mb-2">
            <div className="mb-1 px-0.5 text-[10px] uppercase tracking-wide text-ink-600">{BUILT_IN_HEADING}</div>
            <div className="grid grid-cols-2 gap-1">
              {builtInMatches.map((transition) => (
                <BuiltInTransitionTile
                  key={transition.id}
                  transition={transition}
                  onApply={(chosen) => {
                    const state = useEditor.getState()
                    applyBuiltInTransition(chosen, {
                      project: state.project,
                      selectedClipId: state.selectedClipId,
                      setTransition,
                      notify
                    })
                  }}
                />
              ))}
            </div>
          </div>
        )}
        {/* The Graphics drawer needs no catalogue: its tiles show while one loads, when it failed, and when there is none. */}
        {error && !graphicsDrawer && (
          <div className="px-2 py-4 text-center text-[11px] text-red-800">{error}</div>
        )}
        {!error && !catalog && !graphicsDrawer && (
          <div className="px-2 py-6 text-center text-[11px] text-ink-600">
            {loading ? 'Scanning the asset library…' : 'No library loaded'}
          </div>
        )}
        {/*
          The offer comes BEFORE the dead end.

          This used to render under "Nothing here", so on a short panel the
          packs were below the fold and the first — often only — thing anyone
          saw was the empty message. Reported from the Surface as "there was no
          download option, it was empty".
        */}
        {showPacks && !graphicsDrawer && (
          <div className={`-mx-2 ${empty ? '' : 'mb-2 border-b border-ink-800 pb-1'}`}>
            <PackList />
          </div>
        )}

        {/* No pack holds a graphic, so its drawer offers none: a search that empties it says only that. */}
        {graphicsDrawer && graphicMatches.length === 0 && (
          <div className="px-2 py-6 text-center text-[11px] leading-relaxed text-ink-600">Nothing here.</div>
        )}

        {graphicsDrawer && graphicMatches.length > 0 && (
          <div className="grid grid-cols-2 gap-1.5">
            {graphicMatches.map((entry) => (
              <GraphicTile key={entry.id} entry={entry} style={look} onPlace={(id) => placeLibraryGraphic(id)} />
            ))}
          </div>
        )}

        {/*
          On the Graphics drawer the packs come AFTER the tiles. No pack holds a
          graphic, so here the offer is not the way out of a dead end: above the
          tiles it pushed them below the fold of an installer's empty library,
          where the pack list opens itself (read on the harness page,
          2026-11-15). It stays reachable, under what the drawer is for.
        */}
        {showPacks && graphicsDrawer && (
          <div className="-mx-2 mt-2 border-t border-ink-800 pt-1">
            <PackList />
          </div>
        )}

        {catalog && !graphicsDrawer && matches.length === 0 && (kind !== 'transition' || libraryTransitions === 0 || builtInMatches.length === 0) && (
          <div className="px-2 py-6 text-center text-[11px] leading-relaxed text-ink-600">
            {/*
              On Transitions with the library holding none, the built-ins are
              above, so "Nothing here." would not be true: more come with the
              library, and the way to it follows.
            */}
            {kind === 'transition' && libraryTransitions === 0 ? MORE_WITH_LIBRARY : 'Nothing here.'}
            <br />
            {/*
              An empty DRAWER is not an empty library, and it needs its own way
              out. Somebody on Stickers with fonts installed gets this message
              and no grid — and the pack list only opens itself when the WHOLE
              library is empty, so for them the only way in was an icon nobody
              would think to press.
            */}
            {showPacks ? (
              <span className="text-ink-600">Looked in {root || 'the assets folder'}</span>
            ) : (
              <button
                onClick={() => {
                  setShowPacks(true)
                  void loadPacks(true)
                }}
                className="mt-1.5 rounded bg-ink-800 px-2 py-1 text-[10.5px] text-ink-300 hover:bg-ink-700 hover:text-ink-200"
              >
                Get {KINDS.find((k) => k.id === kind)?.label.toLowerCase() ?? 'assets'} →
              </button>
            )}
          </div>
        )}

        <div
          className={
            kind === 'font'
              ? 'grid grid-cols-2 gap-2'
              : kind === 'sfx'
                ? 'flex flex-col gap-1'
                : 'grid grid-cols-4 gap-1.5'
          }
        >
          {visible.map((entry) => (
            <Tile
              key={entry.id}
              entry={entry}
              root={root}
              absolutePath={assetPath(root, entry.file)}
              auditioning={audition?.name === entry.name}
              onAudition={setAudition}
              fontReady={loadedFonts.has((entry.meta as FontMeta).family)}
              fontError={failedFonts.get((entry.meta as FontMeta).family) ?? null}
              onNeedFont={ensureFont}
            />
          ))}
        </div>

        {limit < matches.length && (
          <div ref={sentinelRef} className="py-4 text-center text-[10px] text-ink-600">
            Loading more…
          </div>
        )}
      </div>
    </div>
  )
}

function Tile({
  entry,
  root,
  fontReady,
  fontError,
  onNeedFont,
  onAudition,
  auditioning,
  absolutePath
}: {
  entry: CatalogEntry
  root: string
  fontReady: boolean
  fontError: string | null
  onNeedFont: (family: string) => Promise<boolean>
  onAudition: (audition: { path: string; name: string }) => void
  auditioning: boolean
  absolutePath: string
}): ReactNode {
  const ref = useRef<HTMLDivElement | null>(null)
  const [seen, setSeen] = useState(false)

  // Only fetch a preview once the tile is actually on screen.
  useEffect(() => {
    const element = ref.current
    if (!element || seen) return
    const observer = new IntersectionObserver(
      (records) => {
        if (records.some((r) => r.isIntersecting)) {
          setSeen(true)
          if (entry.kind === 'font') void onNeedFont((entry.meta as FontMeta).family)
        }
      },
      { rootMargin: '150px' }
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [entry, onNeedFont, seen])

  /*
   * A clip sticker is an mp4, and the grid draws with an `<img>`.
   *
   * So it shows the cut-out still the pack ships instead. Without it every
   * sticker tile is blank — the pack installs, the catalog is right, and the
   * drawer looks empty, which is this project's favourite kind of bug.
   */
  const clip = entry.kind === 'sticker' && isClipSticker(entry.meta) ? entry.meta : null
  const preview = clip?.thumb ?? entry.file
  const url = seen ? assetUrl(root, preview) : ''

  const dragProps = {
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      setDragPayload(e, {
        kind: entry.kind,
        file: entry.file,
        name: entry.name,
        ...(entry.kind === 'transition' ? { transitionId: entry.id } : {})
      })
    }
  }

  if (entry.kind === 'font') {
    const meta = entry.meta as FontMeta
    return (
      <div
        ref={ref}
        title={meta.family}
        className="flex h-28 flex-col overflow-hidden rounded-lg border border-ink-700 bg-white shadow-sm transition-colors hover:border-accent-500"
      >
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden px-2">
          {fontReady ? (
            <span
              className="truncate text-[30px] leading-none text-neutral-900"
              style={{ fontFamily: `"${meta.family}", sans-serif` }}
            >
              Ag
            </span>
          ) : fontError ? (
            <span
              title={fontError}
              className="px-1 text-center text-[9px] leading-tight text-red-500"
            >
              cannot load
            </span>
          ) : (
            <span className="h-7 w-20 animate-pulse rounded bg-neutral-200" />
          )}
        </div>

        {/* The specimen shows the shapes; this line says which font they are. */}
        <div className="flex shrink-0 items-center gap-1 border-t border-neutral-200 px-2 py-1">
          <span className="min-w-0 flex-1 truncate text-[10px] text-neutral-700">
            {meta.family}
          </span>
          {meta.restricted && <span className="shrink-0 text-[8.5px] text-amber-600">restricted</span>}
          {meta.source === 'system' && (
            <span className="shrink-0 text-[8.5px] text-neutral-400">system</span>
          )}
        </div>
      </div>
    )
  }

  if (entry.kind === 'sfx') {
    const url = assetUrl(root, entry.file)
    return (
      <button
        ref={ref as unknown as React.RefObject<HTMLButtonElement>}
        {...dragProps}
        onClick={() => {
          // Auditioning loads it into the waveform below, where it can be heard
          // and trimmed before it is placed.
          onAudition({ path: absolutePath, name: entry.name })
          const audio = new Audio(url)
          void audio.play().catch(() => undefined)
        }}
        title="Play and show in the trimmer"
        className={`flex w-full items-center gap-2 rounded-md border px-2.5 py-2 text-left transition-colors ${
          auditioning
            ? 'border-accent-500 bg-accent-500/15'
            : 'border-ink-700 bg-ink-850 hover:border-ink-600 hover:bg-ink-800'
        }`}
      >
        <span className="shrink-0 text-[10px] text-accent-400">▶</span>
        <span className="min-w-0 flex-1 truncate text-[11.5px] text-ink-200">{entry.name}</span>
      </button>
    )
  }

  const title = entry.kind === 'title' ? (entry.meta as TitleMeta) : null

  return (
    <div
      ref={ref}
      {...dragProps}
      title={
        entry.kind === 'transition'
          ? `${entry.name} — drag onto a clip to apply it`
          : `${entry.name} — drag onto the timeline${title ? ` · ${title.textSlots} text slot${title.textSlots === 1 ? '' : 's'}` : ''}`
      }
      className="group flex cursor-grab flex-col gap-1 overflow-hidden rounded-md border border-ink-700 bg-white p-1 shadow-sm transition-colors hover:border-accent-500 active:cursor-grabbing"
    >
      <div className="flex aspect-square items-center justify-center overflow-hidden rounded-sm bg-white">
        {url ? (
          <img
            src={url}
            alt={entry.name}
            loading="lazy"
            className="max-h-full max-w-full object-contain"
          />
        ) : (
          <div className="size-full animate-pulse rounded-sm bg-neutral-200" />
        )}
      </div>
      {/*
        An emoji tile IS its name — the character fills it, and a caption under
        it would just repeat the picture. A meme sticker's title is the only way
        to tell two reaction faces apart.
      */}
      {(entry.kind !== 'sticker' || clip) && (
        <span className="w-full truncate px-0.5 text-center text-[9px] leading-tight text-neutral-600">
          {entry.name}
        </span>
      )}
    </div>
  )
}

/**
 * A built-in transition's tile: its name, a button. A click hands it to
 * `onApply` (the Library applies it to the selected clip); a drag carries it
 * as a library transition is carried, onto a clip. No hook of its own, so a
 * test can call it as a function and press it.
 */
export function BuiltInTransitionTile({
  transition,
  onApply
}: {
  transition: TransitionDef
  onApply: (transition: TransitionDef) => void
}): ReactNode {
  return (
    <button
      type="button"
      draggable
      data-builtin-transition={transition.id}
      onDragStart={(e: React.DragEvent) => setDragPayload(e, builtInDragPayload(transition))}
      onClick={() => onApply(transition)}
      title={`${transition.label} ${BUILT_IN_TILE_TITLE}`}
      className="cursor-grab rounded bg-ink-800 px-2 py-1.5 text-left text-[11px] leading-tight text-ink-300 transition-colors hover:bg-ink-700 hover:text-ink-200 active:cursor-grabbing"
    >
      {transition.label}
    </button>
  )
}

/**
 * A tile of the Graphics drawer (try-out 1 piece 6): the template drawn by
 * the engine in the project's look, its name under it. A click places it at
 * the playhead on the top video track, as the Shelf's one-click tools place
 * theirs, and the dock opens on it; a drag places it where it is dropped
 * (the timeline's video tracks, or the picture). No hook of its own, so a
 * test can call it as a function and press it; the face is `GraphicFace`'s.
 */
export function GraphicTile({
  entry,
  style,
  onPlace
}: {
  entry: LibraryGraphic
  style: GraphicStyle
  onPlace: (templateId: string) => void
}): ReactNode {
  return (
    <button
      type="button"
      draggable
      data-library-graphic={entry.id}
      onDragStart={(e: React.DragEvent) => setDragPayload(e, libraryDragPayload(entry))}
      onClick={() => onPlace(entry.id)}
      title={`${entry.name} ${GRAPHIC_TILE_TITLE}`}
      className="group flex cursor-grab flex-col gap-1 overflow-hidden rounded-md border border-ink-700 bg-ink-850 p-1 text-left shadow-sm transition-colors hover:border-accent-500 active:cursor-grabbing"
    >
      <GraphicFace entry={entry} style={style} />
      <span className="w-full truncate px-0.5 text-center text-[10px] leading-tight text-ink-300">{entry.name}</span>
    </button>
  )
}

/**
 * A tile's face: `librarySampleFace` (the entry's placeholder words at its
 * settled frame, the engine's own draw list, laid out at `TILE_FRAME`)
 * painted by `paintDrawList2d` and shown scaled into the tile (`tileFit`),
 * redrawn when the look changes (its preset, accent or text style:
 * all in `style`) or a face loads, as OUTPUT's sample is (OutputStrip.tsx
 * `GraphicSample`).
 */
function GraphicFace({ entry, style }: { entry: LibraryGraphic; style: GraphicStyle }): ReactNode {
  const ref = useRef<HTMLCanvasElement | null>(null)
  const ensureFont = useCatalog((s) => s.ensureFont)
  const loadedFonts = useCatalog((s) => s.loadedFonts)
  const key = JSON.stringify(style)

  useEffect(() => {
    void ensureFont(style.font)
  }, [style.font, ensureFont])

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const w = Math.round(canvas.clientWidth * dpr)
    const h = Math.round(canvas.clientHeight * dpr)
    if (w < 8 || h < 8) return
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, w, h)
    try {
      // Laid out and painted at a real frame's size, then shown scaled down: the templates do not lay out at a tile's
      // few pixels (shared/graphics/library.ts `TILE_FRAME`).
      const face = librarySampleFace(entry, JSON.parse(key) as GraphicStyle, graphicMeasure())
      if (!face.bounds) return
      const frame = document.createElement('canvas')
      frame.width = TILE_FRAME.width
      frame.height = TILE_FRAME.height
      const paint = frame.getContext('2d')
      if (!paint) return
      paintDrawList2d(paint, face.list)
      const at = tileFit(face.bounds, { width: w, height: h })
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(frame, face.bounds.x, face.bounds.y, face.bounds.width, face.bounds.height, at.x, at.y, at.width, at.height)
    } catch {
      // A face that cannot draw must not take the drawer down.
    }
  }, [entry, key, loadedFonts])

  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-sm bg-stage">
      <canvas ref={ref} className="pointer-events-none absolute inset-0 size-full" />
    </div>
  )
}
