import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Package, RefreshCw, Search } from 'lucide-react'
import type React from 'react'
import type { AssetKind, CatalogEntry, FontMeta, TitleMeta } from '@shared/assets/catalog'
import { APP_PROP_FILES, fontFamilies, groupedProps, isClipSticker, libraryIsEmpty, searchEntries, stickerCategoryLabel } from '@shared/assets/catalog'
import { assetPath, samePath } from '@shared/assetPath'
import { PROPS_MISSING } from '@shared/automation/apply'
import { FONTS_WITH_LIBRARY } from '@shared/captions/libraryFonts'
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
import { Props3d } from './tools/Props3d'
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

/** The package button's tooltip (Round 8 item 2): the list it opens gets or removes the asset library. */
export const ASSET_PACKS_TITLE = 'Asset packs: get or remove the asset library'

/** The Props chip's tooltip, the only chip with one: its drawer also places props by itself (tools/Props3d.tsx). */
export const PROPS_CHIP_TITLE = 'Props, and placing them on the words you say'

/**
 * What an empty drawer says while nothing of its kind is installed (Round 8
 * item 7), in place of "Nothing here." and a folder's path: where its files
 * come from. The Get button under it says the same noun (`GET_NOUN`). The
 * props are the app's own, so an empty Props drawer is a copy of the app that
 * lost them: it says so, and has nothing to get.
 */
export const EMPTY_DRAWER_LINE: Record<AssetKind, string> = {
  font: FONTS_WITH_LIBRARY,
  prop: PROPS_MISSING,
  sticker: 'Emoji come with the asset library.',
  transition: MORE_WITH_LIBRARY,
  title: 'Titles come with the asset library.',
  sfx: 'Sounds come with the asset library.'
}

/** The noun of an empty drawer's "Get … →": the SFX drawer's files are sounds. */
const GET_NOUN: Record<Exclude<AssetKind, 'prop'>, string> = {
  font: 'fonts',
  sticker: 'stickers',
  transition: 'transitions',
  title: 'titles',
  sfx: 'sounds'
}

/** What a search that empties a drawer says (Round 8 item 7): the words searched and the drawer's own chip label. */
export function noMatchesLine(query: string, drawer: string): string {
  return `No matches for "${query}" in ${drawer}.`
}

/** An SFX row's tooltip, and the one it has while it plays (Round 8 item 6). */
export const SFX_PLAY_TITLE = 'Play and show in the trimmer'
export const SFX_STOP_TITLE = 'Stop'

/**
 * Whether the Library asks for the catalogue on its own (Round 8 item 18):
 * only while there is none, none is being read, and the last read did not
 * fail. After a failure the error stays on screen and Rescan asks again;
 * asking again by itself looped for as long as the Library was open, a line
 * in the log each time.
 */
export function scansOnItsOwn(s: { catalog: unknown; loading: boolean; error: string | null }): boolean {
  return !s.catalog && !s.loading && !s.error
}

/** Rendered at once; more load as the grid is scrolled. */
const PAGE = 120

/**
 * The first page of a drawer. The app's own props are never cut by it: they
 * passed 120 on 2026-12-26, and a page taken from the catalogue's order left
 * holes in the first groups, filled when the foot of the drawer was reached,
 * with everything under them moving down.
 */
const firstPageOf = (kind: LibraryDrawer): number => (kind === 'prop' ? APP_PROP_FILES.length + PAGE : PAGE)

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
  const packsLoaded = usePacks((s) => s.loaded)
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
  const [limit, setLimit] = useState(() => firstPageOf(kind))
  const [category, setCategory] = useState<string | null>(null)
  const [showPacks, setShowPacks] = useState(false)
  const [autoOpenedPacks, setAutoOpenedPacks] = useState(false)
  // The one sound playing, and the file it plays (Round 8 item 6). Not a false: the first useState(false) is showPacks.
  const player = useRef<HTMLAudioElement | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)
  const scrollerRef = useRef<HTMLDivElement | null>(null)
  const sentinelRef = useRef<HTMLDivElement | null>(null)
  // The pack list under the pictures, and whether a press opened it and it is still to be brought into view.
  const packsRef = useRef<HTMLDivElement | null>(null)
  const bringPacks = useRef(false)
  // Whether that list is on screen now, as its observer below last said.
  const packsSeen = useRef(false)

  useEffect(() => {
    if (scansOnItsOwn({ catalog, loading, error })) void load()
  }, [catalog, loading, error, load])

  /*
   * Leaving the Library ends the audition.
   *
   * A sound picked here opens the Trimmer dock (dock.ts) for as long as it is
   * being auditioned, and before step 8 nothing ever set it back: without
   * this, one click on an SFX would keep the dock open for the rest of the
   * session, under every tab. The dock's own X ends it too (TrimmerDock.tsx).
   */
  useEffect(
    () => () => {
      player.current?.pause()
      player.current = null
      setAudition(null)
    },
    [setAudition]
  )

  /*
   * One sound at a time (fine-tuning Round 8 item 6).
   *
   * Every click on a sound used to start a new player that nothing kept, so
   * two clicks played two sounds over each other and nothing could stop
   * one. Now the Library holds one player: a click on another sound replaces
   * the playing one, a click on the playing row stops it, and switching
   * drawer, leaving the Library and the audition ending (the dock's X) stop
   * it. The Trimmer dock's own play is its own control.
   */
  const stopSound = (): void => {
    player.current?.pause()
    player.current = null
    setPlaying(null)
  }
  const playSound = (entry: CatalogEntry): void => {
    if (playing === entry.file && player.current) {
      stopSound()
      return
    }
    stopSound()
    // Auditioning loads it into the waveform below, where it can be heard
    // and trimmed before it is placed.
    setAudition({ path: assetPath(root, entry.file), name: entry.name })
    const audio = new Audio(assetUrl(root, entry.file))
    const done = (): void => {
      if (player.current !== audio) return
      player.current = null
      setPlaying(null)
    }
    audio.addEventListener('ended', done)
    player.current = audio
    setPlaying(entry.file)
    void audio.play().catch(done)
  }
  useEffect(() => {
    if (audition) return
    player.current?.pause()
    player.current = null
    setPlaying(null)
  }, [audition])

  const empty = libraryIsEmpty(catalog)

  /*
   * An empty library IS the offer.
   *
   * A packaged build ships with no library: from CI its assets are only the
   * app's own two Noto faces (docs/CLIPS.md §6.20, D10) and its own props,
   * which every catalogue lists, pack or none. So "empty" is empty of
   * everything BUT those (`libraryIsEmpty`): counting them, no catalogue is
   * ever empty and the packs never open themselves. The first thing most
   * people see here is the Stickers drawer with nothing in it. Putting the
   * packs behind a button they would have to find first makes that dead end
   * look like the product.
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

  /*
   * One font tile per family (Round 8 item 14): the catalogue holds a file
   * per weight, and the drawer drew Kanit and Poppins twice. The tile is the
   * family's first entry, the one the pickers list and ensureFont loads
   * (`fontFamilies`); the catalogue keeps every file.
   */
  const fontTiles = useMemo(() => new Set(fontFamilies(catalog).map((entry) => entry.id)), [catalog])

  const counts = useMemo(() => {
    const totals: Partial<Record<LibraryDrawer, number>> = { graphic: LIBRARY_GRAPHICS.length }
    for (const entry of catalog?.entries ?? []) {
      if (entry.kind === 'font' && !fontTiles.has(entry.id)) continue
      totals[entry.kind] = (totals[entry.kind] ?? 0) + 1
    }
    // The built-in transitions are tiles of this drawer too, library or none (shared/transitions/builtIn.ts).
    totals.transition = (totals.transition ?? 0) + searchBuiltInTransitions('').length
    return totals
  }, [catalog, fontTiles])

  const kindMatches = useMemo(() => {
    if (kind === 'graphic') return []
    const found = searchEntries(catalog, query, kind)
    // In the order the groups are drawn, the app's own first, so that a page is cut from the foot of the drawer.
    if (kind === 'prop' && query.trim() === '') return groupedProps(found).flatMap((group) => group.entries)
    return kind === 'font' ? found.filter((entry) => fontTiles.has(entry.id)) : found
  }, [catalog, query, kind, fontTiles])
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

  useEffect(() => setLimit(firstPageOf(kind)), [kind, query, category])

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

  // The Props and Graphics drawers have pictures of the app's own, library or none, so the packs come under them.
  const packsUnder = graphicsDrawer || kind === 'prop'

  /*
   * Opened with its button, a list under the pictures is brought into view:
   * under the app's own props it is far below the fold, and the press seemed to do
   * nothing. The button is outside the scroller, so nothing moves under the
   * pointer. Again once its rows are read, since until then it is a heading.
   * A list that opens itself scrolls nothing. The second scroll is only for
   * a person who waited: the rows can take ten seconds, so the pointer coming
   * into the pictures, or a drawer's chip pressed, drops it.
   */
  useEffect(() => {
    if (!bringPacks.current) return
    packsRef.current?.scrollIntoView({ block: 'nearest' })
    if (packsLoaded || !showPacks) bringPacks.current = false
  }, [showPacks, packsLoaded])

  /*
   * Whether the list under the pictures is in view, so that its button shows
   * it before it ever hides it: it opens itself on an empty library, far
   * below the fold, and the first press shut it unseen. A sliver at the foot
   * does not count: 24 px of it must show, which is its heading. Not 40: the
   * list is about 37 to 41 px tall while its rows are still being read
   * (measured on the harness page), and at the foot of the drawer that left
   * it "not in view" in full view, so its button would not shut it. Not in
   * view until the observer says so.
   */
  useEffect(() => {
    const list = packsRef.current
    const scroller = scrollerRef.current
    if (!showPacks || !packsUnder || !list || !scroller) return
    const observer = new IntersectionObserver(
      (records) => {
        packsSeen.current = records[records.length - 1]?.isIntersecting ?? false
      },
      { root: scroller, rootMargin: '0px 0px -24px 0px' }
    )
    observer.observe(list)
    return () => {
      observer.disconnect()
      packsSeen.current = false
    }
  }, [showPacks, packsUnder, kind])

  // The words searched, as the no-matches line shows them (Round 8 item 7).
  const searched = query.trim()
  const drawerLabel = DRAWERS.find((d) => d.id === kind)?.label ?? ''
  // On Transitions the built-ins are tiles too: a search that matched one of them did not empty the drawer.
  const emptiedBySearch = searched !== '' && matches.length === 0 && builtInMatches.length === 0

  /*
   * One handler for every transition tile (Round 8 item 14), built-in or the
   * library's own: a click applies it to the selected clip, or says to select
   * one first, as the built-ins always did; a library wipe only took a drag.
   */
  const applyChosen = (chosen: Pick<TransitionDef, 'id' | 'label'>): void => {
    const state = useEditor.getState()
    applyBuiltInTransition(chosen, {
      project: state.project,
      selectedClipId: state.selectedClipId,
      setTransition,
      notify
    })
  }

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
          onClick={(e) => {
            // The first click of a burst alone: the second half of a double-click would shut what the first brought.
            if (e.detail > 1) return
            /*
             * Opening the list with its button is a press, so it reads the
             * owner's release file (a refresh); the list that opens itself on
             * an empty library, above, asks nothing. So does the press that
             * brings an open list into view: to the person it is the opening.
             */
            if (showPacks && packsUnder && !packsSeen.current) {
              void loadPacks(true)
              packsRef.current?.scrollIntoView({ block: 'nearest' })
              bringPacks.current = !packsLoaded
              return
            }
            if (!showPacks) void loadPacks(true)
            bringPacks.current = !showPacks && packsUnder
            setShowPacks(!showPacks)
          }}
          title={ASSET_PACKS_TITLE}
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
            onClick={() => {
              if (entry.id !== kind) stopSound()
              bringPacks.current = false
              setKind(entry.id)
            }}
            title={entry.id === 'prop' ? PROPS_CHIP_TITLE : undefined}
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

      <div ref={scrollerRef} onPointerEnter={() => { bringPacks.current = false }} className="flex-1 overflow-y-auto p-2">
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
                <BuiltInTransitionTile key={transition.id} transition={transition} onApply={applyChosen} />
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
        {showPacks && !packsUnder && (
          <div className={`-mx-2 ${empty ? '' : 'mb-2 border-b border-ink-800 pb-1'}`}>
            <PackList />
          </div>
        )}

        {/* No pack holds a graphic, so its drawer offers none: a search that empties it says only that. */}
        {graphicsDrawer && graphicMatches.length === 0 && (
          <div className="break-words px-2 py-6 text-center text-[11px] leading-relaxed text-ink-600">
            {noMatchesLine(searched, GRAPHICS_DRAWER_LABEL)}
          </div>
        )}

        {graphicsDrawer && graphicMatches.length > 0 && (
          <div className="grid grid-cols-2 gap-1.5">
            {graphicMatches.map((entry) => (
              <GraphicTile key={entry.id} entry={entry} style={look} onPlace={(id) => placeLibraryGraphic(id)} />
            ))}
          </div>
        )}

        {/*
          A search that empties the drawer says so, with the words searched and
          nothing under it (Round 8 item 7): it used to say "Nothing here." and
          offer a download, or show a folder's path.
        */}
        {catalog && !graphicsDrawer && emptiedBySearch && (
          <div className="break-words px-2 py-6 text-center text-[11px] leading-relaxed text-ink-600">
            {noMatchesLine(searched, drawerLabel)}
          </div>
        )}

        {catalog && !graphicsDrawer && !emptiedBySearch && matches.length === 0 && (kind === 'transition' ? libraryTransitions === 0 : searched === '') && (
          <div className="px-2 py-6 text-center text-[11px] leading-relaxed text-ink-600">
            {/*
              Where the drawer's files come from. On Transitions with the
              library holding none, the built-ins are above, so "nothing here"
              would not be true: more come with the library.
            */}
            {EMPTY_DRAWER_LINE[kind]}
            {/*
              An empty DRAWER is not an empty library, and it needs its own way
              out. Somebody on Stickers with fonts installed gets this message
              and no grid — and the pack list only opens itself when the WHOLE
              library is empty, so for them the only way in was an icon nobody
              would think to press. While the list is open, it is the way.
            */}
            {!showPacks && kind !== 'prop' && (
              <>
                <br />
                <button
                  onClick={() => {
                    setShowPacks(true)
                    void loadPacks(true)
                  }}
                  className="mt-1.5 rounded bg-ink-800 px-2 py-1 text-[10.5px] text-ink-300 hover:bg-ink-700 hover:text-ink-200"
                >
                  Get {GET_NOUN[kind]} →
                </button>
              </>
            )}
          </div>
        )}

        {/*
          The Props drawer also places props on spoken words (UI round 1; it was
          a tile of its own). Over the pictures, and drawn with none too: an old
          project's props are cleared from here.
          Not while words are searched, which is for finding a picture. The
          block brings its own padding and rules, so it takes the scroller's
          sides back, as the pack list does.
        */}
        {kind === 'prop' && searched === '' && (
          <div data-place-props="" className="-mx-2 mb-2">
            <Props3d />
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
          {/*
            The app's props under their headings while nothing is searched, in
            the one grid: a heading is a row across it, so a picture stays the
            same tile when a search takes the headings away.
          */}
          {(kind === 'prop' && searched === '' ? groupedProps(visible) : [{ label: undefined, entries: visible }]).flatMap(({ label, entries }) => [
            label !== undefined && (
              <div
                key={`group:${label}`}
                data-props-group=""
                className="col-span-full mt-1.5 px-0.5 text-[10px] uppercase tracking-wide text-ink-600 first:mt-0"
              >
                {label}
              </div>
            ),
            ...entries.map((entry) => (
              <Tile
                key={entry.id}
                entry={entry}
                root={root}
                auditioning={audition !== null && samePath(audition.path, assetPath(root, entry.file))}
                playing={playing === entry.file}
                onPlay={() => playSound(entry)}
                onApplyTransition={applyChosen}
                fontReady={loadedFonts.has((entry.meta as FontMeta).family)}
                fontError={failedFonts.get((entry.meta as FontMeta).family) ?? null}
                onNeedFont={ensureFont}
              />
            ))
          ])}
        </div>

        {limit < matches.length && (
          <div ref={sentinelRef} className="py-4 text-center text-[10px] text-ink-600">
            Loading more…
          </div>
        )}

        {/*
          On the Graphics and Props drawers the packs come AFTER the tiles. The
          pictures there are the app's own, so the offer is not the way out of a
          dead end: above them it pushed them below the fold of an installer's
          empty library, where the pack list opens itself (read on the harness
          page, 2026-11-15). It stays reachable, under what the drawer is for,
          and opening or filling moves nothing that is above it.
        */}
        {showPacks && packsUnder && (
          <div ref={packsRef} data-packs-under="" className="-mx-2 mt-2 border-t border-ink-800 pt-1">
            <PackList />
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
  auditioning,
  playing,
  onPlay,
  onApplyTransition
}: {
  entry: CatalogEntry
  root: string
  fontReady: boolean
  fontError: string | null
  onNeedFont: (family: string) => Promise<boolean>
  auditioning: boolean
  /** This sound is the one the Library is playing. */
  playing: boolean
  /** A sound row pressed: the Library plays it, or stops it when it is the one playing. */
  onPlay: () => void
  /** A transition tile pressed: the Library applies it to the selected clip. */
  onApplyTransition: (transition: Pick<TransitionDef, 'id' | 'label'>) => void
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
    return (
      <button
        ref={ref as unknown as React.RefObject<HTMLButtonElement>}
        {...dragProps}
        data-library-sfx={entry.id}
        onClick={onPlay}
        title={playing ? SFX_STOP_TITLE : SFX_PLAY_TITLE}
        className={`flex w-full items-center gap-2 rounded-md border px-2.5 py-2 text-left transition-colors ${
          auditioning
            ? 'border-accent-500 bg-accent-500/15'
            : 'border-ink-700 bg-ink-850 hover:border-ink-600 hover:bg-ink-800'
        }`}
      >
        <span className="shrink-0 text-[10px] text-accent-400">{playing ? '■' : '▶'}</span>
        <span className="min-w-0 flex-1 truncate text-[11.5px] text-ink-200">{entry.name}</span>
      </button>
    )
  }

  const title = entry.kind === 'title' ? (entry.meta as TitleMeta) : null

  return (
    <div
      ref={ref}
      {...dragProps}
      {...(entry.kind === 'transition'
        ? { 'data-library-transition': entry.id, onClick: () => onApplyTransition({ id: entry.id, label: entry.name }) }
        : {})}
      title={
        entry.kind === 'transition'
          ? `${entry.name}${BUILT_IN_TILE_TITLE}`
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
      title={`${transition.label}${BUILT_IN_TILE_TITLE}`}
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
