import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { APP_NAME } from '@shared/appName'

/*
 * The app's name on the page comes from one place (src/shared/appName.ts),
 * and that place is the packaged app's own name: docs/BETA.md R7 renames the
 * app in electron-builder.yml, and a page that kept the old name would fail
 * here. The recovery bar and the update bar both say it from APP_NAME.
 */

const read = (...parts: string[]): string => readFileSync(join(__dirname, '..', ...parts), 'utf8')

describe('the app’s name on the page', () => {
  it('is the packaged app’s productName', () => {
    const names = [...read('electron-builder.yml').matchAll(/^productName:\s*(.+?)\s*$/gm)].map((m) => m[1].replace(/^['"]|['"]$/g, ''))
    expect(names).toHaveLength(1)
    expect(APP_NAME).toBe(names[0])
  })

  it('is what the recovery bar and the update bar say, never a name written a second time', () => {
    const app = read('src', 'renderer', 'src', 'App.tsx')
    expect([...app.matchAll(/\$\{APP_NAME\} has unsaved work from /g)]).toHaveLength(1)
    expect(app).not.toMatch(/Forge has unsaved/)
    const bar = read('src', 'renderer', 'src', 'components', 'UpdateBar.tsx')
    expect([...bar.matchAll(/\{APP_NAME\} <strong>\{found\.version\}<\/strong> \{UPDATE_IS_OUT\}/g)]).toHaveLength(1)
    const settings = read('src', 'renderer', 'src', 'components', 'SettingsPanel.tsx')
    expect([...settings.matchAll(/\{APP_NAME\} <strong>\{check\.found\.version\}<\/strong> \{UPDATE_IS_OUT\}/g)]).toHaveLength(1)
  })
})
