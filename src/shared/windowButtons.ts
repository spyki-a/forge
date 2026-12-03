/**
 * Room for the window's own buttons on a Mac.
 *
 * The main window is made with `titleBarStyle: 'hiddenInset'` on macOS
 * (src/main/index.ts), so there is no title bar: the system draws its close,
 * minimise and zoom buttons OVER the top left corner of the page. The header
 * is centred and has nothing there, but whatever else is drawn first in the
 * window has to leave that corner free, or the three buttons sit on its words:
 * the recovery bar did ("Forge has unsaved work…" began under them).
 *
 * The buttons end about 72 px from the window's left edge; 84 leaves a gap
 * after them. In full screen macOS takes the buttons away, and Windows keeps
 * its own title bar, so neither needs the room.
 */
export const WINDOW_BUTTONS_ROOM = 84

/** Pixels to keep free at the top left of the window, 0 where nothing is drawn there. */
export function windowButtonsRoom(platform: string, fullScreen: boolean): number {
  return /mac/i.test(platform) && !fullScreen ? WINDOW_BUTTONS_ROOM : 0
}

/**
 * Where the three buttons are drawn, in the page's pixels, for the overlap
 * check to keep clear (harness/overlapCheck.ts `OverlapState.windowButtons`):
 * they end about 72 px from the left edge (above), and with 'hiddenInset'
 * they sit in the top 32 px. Read off the window by eye, not measured by a
 * tool: the owner's look at the bars in the app is the check of it.
 */
export const WINDOW_BUTTONS_END = 72
export const WINDOW_BUTTONS_BOTTOM = 32

/** The buttons' box, or null where nothing is drawn there (the room's own rule). */
export function windowButtonsBox(platform: string, fullScreen: boolean): { left: number; top: number; right: number; bottom: number } | null {
  return windowButtonsRoom(platform, fullScreen) > 0 ? { left: 0, top: 0, right: WINDOW_BUTTONS_END, bottom: WINDOW_BUTTONS_BOTTOM } : null
}
