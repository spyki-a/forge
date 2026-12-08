/**
 * The app's id, `appId` in electron-builder.yml (docs/BETA.md R7), held equal
 * to it by tests/appUserModelId.test.ts.
 *
 * On Windows it is also the Application User Model ID: electron-builder's
 * schema says the appId is "used … as Application User Model ID for Windows
 * (NSIS target only)", and its installer writes it onto the Start menu and
 * desktop shortcuts (app-builder-lib templates/nsis/include/installer.nsh,
 * `WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"`). The taskbar groups
 * windows by that id. If the running app never says it is that id, Windows
 * gives its windows one of its own, and an app started from a pinned
 * shortcut can show a second button beside the pin. So main says it, once,
 * before any window (src/main/index.ts, `app.setAppUserModelId`).
 */
export const APP_ID = 'meme.threedit.app'

/**
 * The id main hands `app.setAppUserModelId`, or null when it should not call
 * it: on Windows, in an installed build. Never on another system (the call is
 * Windows' alone: electron.d.ts marks it `@platform win32`). Never in
 * development either, where the process is Electron's own electron.exe and no
 * shortcut carries the id: claiming it there would group a development window
 * under an installed 3dit's pinned button on the same machine.
 */
export function appUserModelId(platform: string, packaged: boolean): string | null {
  return platform === 'win32' && packaged ? APP_ID : null
}
