import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

/*
 * What the phone may reach, read from its own files, and how main holds it. A
 * link from a phone is somebody at a distance: nothing here may touch the open
 * project, the settings, a window or a program.
 */

const root = join(__dirname, '..')
const read = (path: string): string => readFileSync(join(root, path), 'utf8')
const code = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
/** The reader's files have tests of their own; what they reach is a video's words and an AI. */
const PHONE = ['awake.ts', 'desk.ts', 'door.ts', 'index.ts', 'store.ts', 'talks.ts', 'telegram.ts']
const index = read('src/main/index.ts')

describe('what the phone reaches', () => {
  it('its own files, the shared words, the lock, one reading of an answer, and nothing else of the app', () => {
    const allowed = [/^\.\/(?:awake|desk|door|store|talks|telegram)$/, /^@shared\/(?:phone|phoneMessage|phoneWords|talk|telegramKey)$/, /^node:(?:crypto|fs|os|path)$/]
    const more: Record<string, string[]> = {
      'index.ts': ['../sidecar/install', '../sidecar/lock'],
      'telegram.ts': ['../net/chromiumFetch', '../report']
    }
    expect(readdirSync(join(root, 'src/main/phone'))).toEqual(expect.arrayContaining(PHONE))
    let seen = 0
    for (const file of PHONE) {
      const from = [...code(read(`src/main/phone/${file}`)).matchAll(/\b(?:from|import|require)\s*\(?\s*'([^']+)'/g)].map((m) => m[1])
      seen += from.length
      expect(from.filter((f) => !allowed.some((a) => a.test(f)) && !more[file]?.includes(f)), file).toEqual([])
    }
    expect(seen).toBeGreaterThan(25)
  })

  it('writes no line of its own: fixed words go to the one log function main hands in', () => {
    for (const file of PHONE) expect(code(read(`src/main/phone/${file}`)), file).not.toMatch(/\bconsole\.|\bwriteLog\b|\bprocess\.std/)
  })

  it('the key stands in one address, made in one place', () => {
    const sites = [...PHONE.map((f) => `src/main/phone/${f}`), 'src/shared/phoneWords.ts', 'src/shared/phoneMessage.ts', 'src/main/index.ts'].flatMap((path) => [...code(read(path)).matchAll(/api\.telegram\.org/g)].map(() => path))
    expect(sites).toEqual(['src/main/phone/telegram.ts'])
  })
})

describe('how main holds it', () => {
  it('closed in an installed app, started once, and let go of at a quit and when Windows shuts down', () => {
    const made = index.slice(index.indexOf('phone = createPhone({'), index.indexOf('\n})\n', index.indexOf('phone = createPhone({')))
    expect(made).toContain("dir: join(app.getPath('userData'), 'phone')")
    expect(made).toContain('open: !app.isPackaged')
    // Its videos are read by the one yt-dlp every link has: with one of its own, "once a run" would be twice.
    expect(made).toMatch(/\breader: createReader\(\{ linkTool \}\),\s*asksIn,\s*bestParts,/)
    expect(index).toMatch(/import \{[^}]*\blinkTool\b[^}]*\} from '\.\/ipc'/)
    // On Windows the switch is not offered: nobody has seen it hold there.
    expect(made).toMatch(/power:\s*process\.platform === 'darwin'\s*\? \{[^}]*powerSaveBlocker\.start\('prevent-app-suspension'\)[^}]*\}\s*: null/)
    expect([...index.matchAll(/createPhone\(/g)]).toHaveLength(1)

    const starts = [...index.matchAll(/phone\?\.start\(\)/g)]
    expect(starts).toHaveLength(1)
    // Not before the app is ready: there is no way out to the network, and no power to ask.
    expect(starts[0].index!).toBeGreaterThan(index.indexOf('app.whenReady().then('))
    for (const line of ["powerMonitor.on('suspend', () => phone?.sleep())", "powerMonitor.on('resume', () => phone?.wake())", "window.on('session-end', () => phone?.stop())"]) expect(index.split(line), line).toHaveLength(2)

    // After the question whether to leave was answered: a quit that is held must not end it.
    const quit = index.slice(index.indexOf("app.on('before-quit'"))
    expect(quit.indexOf('phone?.stop()')).toBeGreaterThan(quit.indexOf('if (!leaving.onBeforeQuit())'))
  })

  it('a closed window is nobody to tell, and no reason to stop', () => {
    expect(index).toContain('changed: (status) => mainWindow?.webContents.send(PHONE_CHANGED, status)')
  })
})
