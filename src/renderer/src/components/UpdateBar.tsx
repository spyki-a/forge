import type { ReactNode } from 'react'
import { APP_NAME } from '@shared/appName'
import { windowButtonsRoom } from '@shared/windowButtons'
import { UPDATE_DOWNLOAD, UPDATE_IS_OUT, UPDATE_LATER, downloadPageFor, type UpdateFound } from '@shared/update'
import { useEditor } from '../store'

/**
 * The update bar (docs/BETA.md, the owner's decision of 2026-12-01, item 7):
 * "3dit 0.1.0-beta.2 is out." with Download and Later, one slim bar in the
 * window's top area, laid out as the recovery bar is (App.tsx): the same room
 * kept for the Mac's window buttons (shared/windowButtons.ts), the same
 * height, and drawn under it when both show.
 *
 * Download opens the download page on the owner's website in the browser,
 * through the page's window.open, which main's window guard hands the system
 * for an https address only (shared/windowGuard.ts). The address is held to
 * DOWNLOAD_PAGE_PREFIX again at the press (`downloadPageFor`): the found
 * version's page when it is the owner's, else the fixed DOWNLOAD_PAGE, so a
 * newer version always has its Download. The app downloads nothing and
 * installs nothing.
 *
 * Later hides the bar, and main keeps the version it offered, so the bar
 * comes back only for a still newer one.
 */

const PLATFORM = typeof navigator === 'undefined' ? '' : navigator.platform

/** Open the download page in the browser: only one under DOWNLOAD_PAGE_PREFIX, and only through window.open. Returns the address opened. */
export function openDownloadPage(page: unknown): string {
  const address = downloadPageFor(page)
  window.open(address, '_blank', 'noopener,noreferrer')
  return address
}

/** The bar as drawn from what it is given: no state, so a test renders it. */
export function UpdateBarView({
  found,
  room,
  onDownload,
  onLater
}: {
  found: UpdateFound
  /** Pixels kept free at the left for the Mac's window buttons (windowButtonsRoom). */
  room: number
  onDownload: () => void
  onLater: () => void
}): ReactNode {
  return (
    <div
      data-update-bar=""
      // On a Mac the window's own close, minimise and zoom buttons are drawn over this corner (the recovery bar's rule).
      style={{ paddingLeft: Math.max(16, room) }}
      className="flex items-center gap-3 border-b border-accent-500/40 bg-accent-500/10 px-4 py-2 text-[12px]"
    >
      <span className="min-w-0 truncate text-ink-200">
        {APP_NAME} <strong>{found.version}</strong> {UPDATE_IS_OUT}
      </span>
      <button
        data-update-download=""
        onClick={onDownload}
        className="shrink-0 rounded bg-accent-500 px-2 py-1 font-medium text-ink-950 hover:bg-accent-400"
      >
        {UPDATE_DOWNLOAD}
      </button>
      <button
        data-update-later=""
        onClick={onLater}
        className="shrink-0 rounded px-2 py-1 text-ink-400 hover:bg-ink-800 hover:text-ink-200"
      >
        {UPDATE_LATER}
      </button>
    </div>
  )
}

/** Mounted once by App; draws nothing while there is no newer version (store `updateOffer`). */
export function UpdateBar({ fullScreen }: { fullScreen: boolean }): ReactNode {
  const found = useEditor((s) => s.updateOffer)
  const later = useEditor((s) => s.updateLater)
  if (!found) return null
  return (
    <UpdateBarView
      found={found}
      room={windowButtonsRoom(PLATFORM, fullScreen)}
      onDownload={() => void openDownloadPage(found.page)}
      onLater={() => void later()}
    />
  )
}
