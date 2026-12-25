/**
 * A press that is for the menu and must start nothing: any button but the
 * first, and on a Mac the first one with Ctrl held, which macOS itself turns
 * into a right-click. On Windows Ctrl with the first button takes one more
 * clip into the selection, so there it is a press like any other.
 *
 * Asked first by whatever a clip on the timeline does with a press. Before,
 * a right-click that wobbled moved the clip, or added a volume point, on the
 * way to the menu.
 */
export function isMenuPress(
  event: { button: number; ctrlKey: boolean },
  platform = typeof navigator === 'undefined' ? '' : navigator.platform
): boolean {
  return event.button !== 0 || (event.ctrlKey && platform.toLowerCase().includes('mac'))
}
