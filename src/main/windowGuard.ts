import {
  isAllowedNavigation,
  linkToOpen,
  permissionAllowed,
  permissionCheckAllowed,
  type AppPages
} from '@shared/windowGuard'

/*
 * The window guard, wired (security review 2026-12-01, B1 and B2): the rules
 * are src/shared/windowGuard.ts; this only hangs them on Electron's events.
 *
 * Typed by the little each function touches, not by Electron's classes, so a
 * test hands in a plain emitter and fires the real events at the real handlers
 * (tests/windowGuardMain.test.ts).
 */

/** A navigation event as Electron 44 hands it: the address and the means to refuse it (electron.d.ts, WebContentsWillNavigateEventParams). */
interface NavigationEvent {
  url: string
  preventDefault: () => void
}

/** The part of a webContents the guard touches. */
export interface GuardedContents {
  on(event: 'will-navigate' | 'will-frame-navigate' | 'will-redirect', listener: (event: NavigationEvent) => void): unknown
  setWindowOpenHandler(handler: (details: { url: string }) => { action: 'deny' }): void
}

/** The part of the app the guard touches. */
export interface GuardedApp {
  on(event: 'web-contents-created', listener: (event: unknown, contents: GuardedContents) => void): unknown
}

/** The part of a session the guard touches. */
export interface GuardedSession {
  setPermissionRequestHandler(
    handler: (
      contents: unknown,
      permission: string,
      callback: (granted: boolean) => void,
      details: { requestingUrl?: string; mediaTypes?: string[] }
    ) => void
  ): void
  setPermissionCheckHandler(
    handler: (
      contents: unknown,
      permission: string,
      requestingOrigin: string,
      details: { requestingUrl?: string; mediaType?: string }
    ) => boolean
  ): void
}

/**
 * One webContents: no navigation away from the app's own pages (the main
 * frame's, a frame's, a redirect's), and a page's request to open a link
 * becomes the system browser for an https link, the mail program for 3dit's own
 * address, and nothing for anything else.
 * The window itself never opens.
 */
export function guardWebContents(
  contents: GuardedContents,
  pages: AppPages,
  openExternal: (url: string) => Promise<void>
): void {
  const refuseUnlessOurs = (event: NavigationEvent): void => {
    if (!isAllowedNavigation(event.url, pages)) {
      event.preventDefault()
      console.error('[forge] a navigation away from the editor was refused')
    }
  }
  contents.on('will-navigate', refuseUnlessOurs)
  contents.on('will-frame-navigate', refuseUnlessOurs)
  contents.on('will-redirect', refuseUnlessOurs)
  contents.setWindowOpenHandler(({ url }) => {
    const link = linkToOpen(url)
    if (link !== null) void openExternal(link).catch(() => undefined)
    return { action: 'deny' }
  })
}

/**
 * Every webContents the app makes, the editor's and the hidden graphics
 * window's and any later one: registered before the first window exists
 * (Electron fires web-contents-created for each, electron.d.ts App events).
 */
export function guardEveryWindow(
  app: GuardedApp,
  pages: AppPages,
  openExternal: (url: string) => Promise<void>
): void {
  app.on('web-contents-created', (_event, contents) => guardWebContents(contents, pages, openExternal))
}

/** The microphone for a voice-over, from the editor's own page; every other web permission refused. */
export function guardPermissions(session: GuardedSession, pages: AppPages): void {
  session.setPermissionRequestHandler((_contents, permission, callback, details) => {
    callback(permissionAllowed(permission, details?.requestingUrl, details?.mediaTypes, pages))
  })
  session.setPermissionCheckHandler((_contents, permission, _origin, details) =>
    permissionCheckAllowed(permission, details?.requestingUrl, details?.mediaType, pages)
  )
}
