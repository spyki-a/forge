import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Check, Search, X } from 'lucide-react'
import { isAppFont, type AssetCatalog, type CatalogEntry, type FontMeta } from '@shared/assets/catalog'
import { FONTS_WITH_LIBRARY } from '@shared/captions/libraryFonts'
import { fontFamilies, useCatalog } from '../catalog'

/** A row of the picker: the catalogue's face, or the default one the catalogue does not list (`listed` false). */
export interface PickerRow {
  font: Pick<FontMeta, 'family'> & Partial<FontMeta>
  listed: boolean
  isDefault: boolean
}

/** The picker's rows: the default face first, from the catalogue when it lists it (so it is asked for like any row), else a plain row; then the rest. */
export function fontPickerRows(fonts: readonly CatalogEntry[], defaultFamily: string): PickerRow[] {
  const listed = fonts.map((f) => f.meta as FontMeta)
  const own = listed.find((f) => f.family === defaultFamily)
  return [
    { font: own ?? { family: defaultFamily }, listed: own !== undefined, isDefault: true },
    ...listed.filter((f) => f.family !== defaultFamily).map((font) => ({ font, listed: true, isDefault: false }))
  ]
}

/** The rows a search keeps, the default one included: matched like any other, by its family's name. */
export function filterFontRows(rows: readonly PickerRow[], query: string): readonly PickerRow[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return rows
  return rows.filter((row) => row.font.family.toLowerCase().includes(needle))
}

/** Whether the catalogue is read and holds no font but the app's own two: the picker then says where the rest come from. */
export function onlyAppFonts(catalog: AssetCatalog | null): boolean {
  return catalog !== null && !fontFamilies(catalog).some((entry) => !isAppFont(entry))
}

/**
 * Font picker over the whole library.
 *
 * Each row previews in its own face, which means loading a font file per visible
 * row — so only the rows actually on screen are registered, via an
 * IntersectionObserver. Registering all 88 up front stalls the UI for seconds.
 *
 * The first row is always the default face (`defaultFamily`: a caption
 * preset's own font, or a text card's first one), tagged "default", so it can
 * be picked back without Undo or Reset (fine-tuning Round 5, item 5). Drawn
 * from the catalogue's entry when it has one; otherwise a plain row that asks
 * for nothing, its specimen in the fallback face. When the catalogue is read
 * and holds no font but the app's own two (`isAppFont`), one line at the top
 * says where the rest come from. Not `libraryIsEmpty`: a sound or sticker pack
 * would make that false with no font in it.
 */
export function FontPicker({
  value,
  defaultFamily,
  onChange,
  onClose
}: {
  value: string
  /** The face the caller starts from, listed first and tagged "default". */
  defaultFamily: string
  onChange: (family: string) => void
  onClose: () => void
}): ReactNode {
  // Select the raw catalog and derive here: a selector returning a fresh array
  // every render loops forever.
  const catalog = useCatalog((s) => s.catalog)
  const ensureFont = useCatalog((s) => s.ensureFont)
  const loadedFonts = useCatalog((s) => s.loadedFonts)
  const failedFonts = useCatalog((s) => s.failedFonts)
  const fonts = useMemo(() => fontFamilies(catalog), [catalog])
  const rows = useMemo(() => fontPickerRows(fonts, defaultFamily), [fonts, defaultFamily])
  const noLibrary = onlyAppFonts(catalog)
  const [query, setQuery] = useState('')
  const listRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const filtered = useMemo(() => filterFontRows(rows, query), [rows, query])

  // Load only what is visible.
  useEffect(() => {
    const container = listRef.current
    if (!container) return
    const observer = new IntersectionObserver(
      (records) => {
        for (const record of records) {
          if (!record.isIntersecting) continue
          const family = (record.target as HTMLElement).dataset.family
          if (family) void ensureFont(family)
        }
      },
      { root: container, rootMargin: '120px' }
    )
    for (const row of container.querySelectorAll('[data-family]')) observer.observe(row)
    return () => observer.disconnect()
  }, [filtered, ensureFont])

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-1.5 border-b border-ink-800 px-2 py-1.5">
        <Search size={12} className="shrink-0 text-ink-600" />
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`Search ${rows.length} fonts`}
          className="min-w-0 flex-1 bg-transparent text-[11.5px] text-ink-200 outline-none placeholder:text-ink-600"
        />
        <span className="shrink-0 font-mono text-[10px] tabular-nums text-ink-600">
          {filtered.length}
        </span>
        <button onClick={onClose} className="shrink-0 rounded p-0.5 text-ink-600 hover:bg-ink-800 hover:text-ink-200">
          <X size={12} />
        </button>
      </div>

      <div ref={listRef} className="flex-1 overflow-y-auto">
        {noLibrary && (
          <p data-fonts-with-library="" className="border-b border-ink-850 px-3 py-2 text-[11px] leading-snug text-ink-500">
            {FONTS_WITH_LIBRARY}
          </p>
        )}
        {filtered.length === 0 && (
          <div className="px-3 py-6 text-center text-[11px] leading-relaxed text-ink-600">No match</div>
        )}
        {filtered.map(({ font, listed, isDefault }) => {
          const selected = font.family === value
          // A face that failed is drawn in its fallback, not left pulsing; a row the catalogue does not list asks for nothing.
          const ready = !listed || loadedFonts.has(font.family) || font.source === 'system' || failedFonts.has(font.family)
          return (
            <button
              key={font.family}
              data-family={listed ? font.family : undefined}
              data-font-default={isDefault ? '' : undefined}
              onClick={() => onChange(font.family)}
              className={`flex w-full items-center gap-3 border-b border-ink-850 px-3 py-2.5 text-left transition-colors ${
                selected ? 'bg-accent-500/15' : 'hover:bg-ink-850'
              }`}
            >
              {/* Specimen on white: a typeface is judged by its shapes, and dark
                  backgrounds flatten fine weights. */}
              <span className="flex h-10 w-14 shrink-0 items-center justify-center rounded border border-ink-700 bg-white">
                {ready ? (
                  <span
                    className="text-[22px] leading-none text-neutral-900"
                    style={{ fontFamily: `"${font.family}", sans-serif` }}
                  >
                    Ag
                  </span>
                ) : (
                  <span className="h-5 w-8 animate-pulse rounded bg-neutral-200" />
                )}
              </span>
              <span className="min-w-0 flex-1 truncate text-[12px] leading-tight text-ink-200">
                {font.family}
              </span>
              {font.restricted && (
                <span title="This font's filename declares a usage restriction" className="shrink-0 text-[9px] text-amber-800">
                  restricted
                </span>
              )}
              {font.source === 'system' && (
                <span title="Installed on this machine; not bundled" className="shrink-0 text-[9px] text-ink-600">
                  system
                </span>
              )}
              {isDefault && <span className="shrink-0 text-[9px] text-ink-600">default</span>}
              {selected && <Check size={12} className="shrink-0 text-accent-500" />}
            </button>
          )
        })}
      </div>
    </div>
  )
}
