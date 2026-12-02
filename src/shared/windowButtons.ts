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
