import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-expect-error -- js-yaml ships no types; packaging.test.ts reads the config the same way
import { load } from 'js-yaml'
import { APP_ID, appUserModelId } from '@shared/appId'

/*
 * One taskbar button on Windows (docs/BETA.md R8). electron-builder's NSIS
 * installer stamps the app id on the shortcuts it makes as their Application
 * User Model ID; the running app must claim the same id, before any window,
 * or a start from a pinned shortcut can show a second button. Electron's
 * call is `app.setAppUserModelId(id)` (electron.d.ts, `@platform win32`).
 */

const ROOT = join(__dirname, '..')
const read = (...parts: string[]): string => readFileSync(join(ROOT, ...parts), 'utf8')

describe('the Application User Model ID', () => {
  it('is electron-builder.yml’s appId', () => {
    const config = load(read('electron-builder.yml')) as { appId?: string }
    expect(APP_ID).toBe(config.appId)
    expect(APP_ID).toBe('meme.threedit.app')
  })

  it('is the id electron-builder’s installer puts on the shortcuts (its own template, read in node_modules)', () => {
    // NsisTarget.js defines APP_ID from appInfo.id (the config's appId) ...
    expect(read('node_modules', 'app-builder-lib', 'out', 'targets', 'nsis', 'NsisTarget.js')).toContain('APP_ID: appInfo.id,')
    // ... and the installer stamps it on both shortcuts.
    const nsh = read('node_modules', 'app-builder-lib', 'templates', 'nsis', 'include', 'installer.nsh')
    expect(nsh).toContain('WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"')
    expect(nsh).toContain('WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"')
    // And Electron has the call main makes, Windows' alone.
    const dts = read('node_modules', 'electron', 'electron.d.ts')
    expect(dts).toMatch(/Changes the Application User Model ID to `id`\.\s*\*\s*\*\s*@platform win32\s*\*\/\s*setAppUserModelId\(id: string\): void;/)
  })

  it('is claimed only by an installed build on Windows', () => {
    expect(appUserModelId('win32', true)).toBe(APP_ID)
    expect(appUserModelId('win32', false)).toBeNull()
    expect(appUserModelId('darwin', true)).toBeNull()
    expect(appUserModelId('darwin', false)).toBeNull()
    expect(appUserModelId('linux', true)).toBeNull()
  })

  it('is set by main once, from that rule, before any window and before the app is ready', () => {
    const index = read('src', 'main', 'index.ts')
    const calls = [...index.matchAll(/app\.setAppUserModelId\(/g)]
    expect(calls).toHaveLength(1)
    expect(index).toContain('const modelId = appUserModelId(process.platform, app.isPackaged)\nif (modelId) app.setAppUserModelId(modelId)')
    const set = calls[0].index!
    // Every window main makes, and the ready handler that makes the editor's: each anchor counted first.
    const windows = [...index.matchAll(/new BrowserWindow\(/g)]
    expect(windows).toHaveLength(1)
    const ready = [...index.matchAll(/app\.whenReady\(\)/g)]
    expect(ready).toHaveLength(1)
    expect(set).toBeLessThan(windows[0].index!)
    expect(set).toBeLessThan(ready[0].index!)
    // At the top level of the module, not inside a function that might run late.
    const line = index.slice(index.lastIndexOf('\n', set) + 1, set)
    expect(line).toBe('if (modelId) ')
  })

  it('is set nowhere else in main', () => {
    const files: string[] = []
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name)
        if (statSync(full).isDirectory()) walk(full)
        else if (/\.tsx?$/.test(name)) files.push(full)
      }
    }
    walk(join(ROOT, 'src'))
    const setters = files.filter((f) => /setAppUserModelId\(/.test(readFileSync(f, 'utf8')))
    expect(setters.map((f) => f.slice(ROOT.length + 1).split('\\').join('/'))).toEqual(['src/main/index.ts'])
  })
})
