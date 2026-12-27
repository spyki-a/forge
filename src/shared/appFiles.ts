import { formatBytes } from './assets/pack'

/**
 * Files 3dit made (Settings > Security, updates, logs): what the app keeps in
 * its own folder (userData), how big it is, and the one part Clear may take.
 * Main's half is src/main/appFiles.ts, the section
 * components/settings/FilesSection.tsx. Neither call takes anything from the
 * page.
 */
export const FILES_CHANNELS = {
  /** () → AppFilesSizes. Reads only. */
  measure: 'files:measure',
  /** () → ClearAnswer. */
  clear: 'files:clear'
} as const

/** The rows whose files a project points at: a size and no Clear. */
export const KEPT_ROWS = ['downloads', 'split', 'recordings', 'pictures'] as const
export type KeptRow = (typeof KEPT_ROWS)[number]

/**
 * Everything 3dit keeps in its folder, by its name there: the row it is counted
 * in, or `null` for one that is not shown. CLEAR TAKES FROM 'working' ONLY, and
 * of those folders only the names cacheSweep.ts knows.
 *
 * A folder or a file main or the AI helper begins to write needs its line here:
 * tests/appFiles.test.ts reads every place they do, and fails until it has one.
 */
export const APP_FILES: Readonly<Record<string, 'working' | KeptRow | null>> = {
  // No project points at the first two, and all three are made again (cacheSweep.ts): a printed picture when its project opens (main/openCards.ts).
  steady: 'working',
  moments: 'working',
  prints: 'working',
  // A project points at these. A download may be gone from its site, and a recording is the only one there is.
  downloads: 'downloads',
  stems: 'split',
  voiceover: 'recordings',
  titles: 'pictures',
  raster: 'pictures',
  converted: 'pictures',
  // The outlines of what was cut out of the person's pictures, each some seconds of the AI helper's work.
  cutouts: 'pictures',
  'helper-cache/parallax': 'pictures',
  // At these too (narration, the built-in looks), or they are minutes of work to make again (a link's words, a subject's track, the AI helper's own).
  voice: null,
  looks: null,
  url: null,
  subjects: null,
  'helper-cache/faces': null,
  'helper-cache/coreml': null,
  'helper-cache/numba': null,
  // The person's own. The Notepad as its last start found it is beside it, and a copy of a damaged one (main/notepad.ts).
  autosave: null,
  'settings.json': null,
  'notepad.json': null,
  'notepad.previous.json': null,
  // Each has a Remove of its own: the AI helper's page, the Library, and Disconnect on Telegram for `phone`
  // (the key, the messages waiting, the words of the videos it read), which must never go without the person's word.
  phone: null,
  models: null,
  python: null,
  'python-dev': null,
  assets: null,
  // The app's own: what an export leaves behind (main sweeps it), yt-dlp, the log, the list of the Library.
  tmp: null,
  'caption-bake': null,
  tools: null,
  logs: null,
  'asset-catalog.json': null
}

export interface KeptSize {
  bytes: number
  /** Where they are, for Show in Finder: null when there are none, and for the row that is several folders. */
  folder: string | null
}

export interface AppFilesSizes {
  /** `free` is what a Clear now would take: the rest was used too short a time ago. */
  working: { bytes: number; free: number }
  kept: Record<KeptRow, KeptSize>
}

/** `freed` is what went, measured, and `sizes` what is there after it. `busy`: nothing was touched. */
export type ClearAnswer = { kind: 'cleared'; freed: number; sizes: AppFilesSizes } | { kind: 'busy'; with: 'export' | 'preview' }

/* -------------------------------------------------------------- the words */

export const FILES_TITLE = 'Files 3dit made'
export const FILES_MEASURING = 'measuring…'
export const FILES_NOT_MEASURED = 'The sizes could not be read. Close this page and open it again.'
export const WORKING_FILES = 'Working files'
export const WORKING_WORDS = 'Made while you work, preview and export. 3dit makes them again when it needs them.'
export const CLEAR_FILES = 'Clear'
export const KEPT_NAMES: Record<KeptRow, string> = {
  downloads: 'Downloads from links',
  split: 'Split vocals and music',
  recordings: 'Voice recordings',
  pictures: 'Pictures for your projects'
}
export const KEPT_NONE = 'none yet'
export const KEPT_WORDS = 'Your projects use these, so 3dit never deletes them.'
export const CLEAR_THEM = 'Clear them'
export const KEEP_THEM = 'Keep them'
export const CLEARING = 'Clearing…'
export const CLEAR_NOTHING = 'Nothing to clear.'
export const CLEAR_ALL_IN_USE = '3dit is using all of them now. Clear them a little later.'
export const CLEAR_WAITS_EXPORT = 'An export is running. Clear when it ends.'
export const CLEAR_WAITS_PREVIEW = '3dit is making a preview. Try again in a moment.'
export const CLEAR_FAILED = 'The working files could not be cleared. Try again.'
export const HELPER_ON_ITS_PAGE = 'The AI helper and its models are removed on its own page.'

export function clearQuestion(free: number): string {
  return `Clear the working files? It frees about ${formatBytes(free)}. Your projects, videos, recordings, downloads and Notepad are not touched. Your next export, and opening a project with printed pictures, may take a little longer.`
}

/** "Cleared 1.1 GB. 40 MB is in use and stays." */
export function clearedLine(freed: number, left: number): string {
  const stays = left > 0 ? `${formatBytes(left)} is in use and stays.` : ''
  if (freed <= 0) return stays || CLEAR_NOTHING
  return `Cleared ${formatBytes(freed)}.${stays && ` ${stays}`}`
}
