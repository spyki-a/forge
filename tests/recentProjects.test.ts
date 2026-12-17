import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { RECENT_MAX, addRecent, cleanRecent, missingRecent } from '@shared/recentProjects'

/*
 * File > Open Recent (the polish audit's round 1, item 11): the list was held
 * in memory only, so every launch started with "Nothing yet". It is kept in
 * the settings now (tests/settingsStore.test.ts), local paths only, and the
 * projects that are gone leave it after the window shows, without a check of
 * the disk on main's thread before it.
 */

describe('cleanRecent', () => {
  it('keeps only local absolute paths from a list, each once, at most ten', () => {
    for (const raw of ['x', {}, null, undefined, 3]) expect(cleanRecent(raw)).toEqual([])
    expect(cleanRecent([1, null, {}])).toEqual([])
    const kept = cleanRecent([
      '\\\\host\\s\\a.forge',
      '//host/s/a.forge',
      'file:/a.forge',
      'relative/a.forge',
      'C:\\Users\\a\\p.forge',
      '/Users/a/p.forge',
      '/Users/a/p.forge'
    ])
    expect(kept).toEqual(['C:\\Users\\a\\p.forge', '/Users/a/p.forge'])
    const many = Array.from({ length: 12 }, (_, i) => `/Users/a/${i}.forge`)
    expect(cleanRecent(many)).toEqual(many.slice(0, RECENT_MAX))
    expect(RECENT_MAX).toBe(10)
  })
})

describe('addRecent', () => {
  it('puts the project first, once, and keeps ten', () => {
    const list = Array.from({ length: 10 }, (_, i) => `/Users/a/${i}.forge`)
    expect(addRecent(list, '/Users/a/5.forge')).toEqual(['/Users/a/5.forge', ...list.filter((p) => p !== '/Users/a/5.forge')])
    const added = addRecent(list, '/Users/a/new.forge')
    expect(added).toHaveLength(10)
    expect(added[0]).toBe('/Users/a/new.forge')
    expect(added).not.toContain('/Users/a/9.forge')
  })

  it('leaves the list as it was (the same list) for a share, an address or anything else', () => {
    const list = ['/Users/a/p.forge']
    for (const path of ['\\\\host\\s\\a.forge', '//host/s/a.forge', 'https://x/a.forge', '', 7, null]) {
      expect(addRecent(list, path), String(path)).toBe(list)
    }
  })
})

describe('missingRecent', () => {
  it('names the entries whose file is gone; a check that fails counts as gone', async () => {
    const missing = await missingRecent(['/a.forge', '/b.forge', '/c.forge'], async (path) => {
      if (path === '/c.forge') throw new Error('EIO')
      return path === '/a.forge'
    })
    expect([...missing].sort()).toEqual(['/b.forge', '/c.forge'])
  })

  it('checks the entries one at a time: no two checks ever overlap', async () => {
    const list = Array.from({ length: 10 }, (_, i) => `/p${i}.forge`)
    let open = 0
    let most = 0
    const checked: string[] = []
    const missing = await missingRecent(list, async (path) => {
      open++
      most = Math.max(most, open)
      checked.push(path)
      await new Promise((r) => setTimeout(r, 1))
      open--
      return path !== '/p3.forge'
    })
    expect(most).toBe(1)
    expect(checked).toEqual(list)
    expect([...missing]).toEqual(['/p3.forge'])
  })
})

describe('main keeps it this way', () => {
  const index = readFileSync(resolve(__dirname, '../src/main/index.ts'), 'utf8')

  it('loads the list from the settings with no check of the disk, and checks it once the window shows, without blocking', () => {
    expect([...index.matchAll(/recentProjects = cleanRecent\(getSettings\(\)\.recentProjects\)/g)]).toHaveLength(1)
    expect([...index.matchAll(/mainWindow\?\.once\('ready-to-show', \(\) => void dropMissingRecent\(\)\)/g)]).toHaveLength(1)
    expect(index).not.toMatch(/existsSync|statSync|accessSync/)
  })

  it('takes what the page reports through addRecent, and writes it through the settings module', () => {
    const at = index.indexOf("ipcMain.on('menu:recent'")
    expect([...index.matchAll(/ipcMain\.on\('menu:recent'/g)]).toHaveLength(1)
    const handler = index.slice(at, index.indexOf('\n  })', at))
    expect(handler).toContain('addRecent(recentProjects, path)')
    expect(handler).toContain('setSettings({ recentProjects: [...next] })')
    expect(index).not.toMatch(/settings\.json/)
  })

  it('never puts the list in a log line', () => {
    for (const m of index.matchAll(/(?:console\.(?:error|warn|log)|writeLog)\(([^\n]*)/g)) {
      expect(m[1], m[0]).not.toMatch(/recent/i)
    }
  })
})
