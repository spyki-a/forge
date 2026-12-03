import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'

/*
 * Security review 2026-12-01, B2: the page had an "open any path" method
 * (window.forge.openPath, main's 'shell:open' calling shell.openPath on any
 * string) that nothing in the app called; a page that got into the window
 * could have opened a program with it. It is gone from the bridge the page
 * really gets (the preload, evaluated with electron stood in), from main's
 * channels, and from every file under src. "Show in Finder" (revealPath,
 * 'shell:reveal', which only selects a file) stays.
 */

const ipc = vi.hoisted(() => ({ exposed: null as Record<string, unknown> | null, invoked: [] as string[] }))

vi.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: (_name: string, api: Record<string, unknown>) => {
      ipc.exposed = api
    }
  },
  ipcRenderer: {
    invoke: (channel: string) => {
      ipc.invoked.push(channel)
      return Promise.resolve(undefined)
    },
    send: () => undefined,
    on: () => undefined,
    removeListener: () => undefined
  },
  webUtils: { getPathForFile: () => '' }
}))

const root = join(__dirname, '..', '..')

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sources(path)
    return /\.(ts|tsx)$/.test(name) ? [path] : []
  })
}

let api: Record<string, unknown>
beforeAll(async () => {
  await import('../../src/preload/index')
  if (!ipc.exposed) throw new Error('the preload exposed nothing')
  api = ipc.exposed
})

describe("the page's bridge", () => {
  it('has no way to open a path, and keeps Show in Finder', async () => {
    expect(Object.keys(api)).toEqual(expect.arrayContaining(['revealPath', 'probe']))
    expect('openPath' in api).toBe(false)
    await (api.revealPath as (p: string) => Promise<void>)('/x/Bride 5:30pm.mp4')
    expect(ipc.invoked).toEqual(['shell:reveal'])
  })

  it("is not offered it by any file under src (main's channel, the types, the stand-ins)", () => {
    const hits: string[] = []
    for (const file of sources(join(root, 'src'))) {
      const text = readFileSync(file, 'utf8')
      for (const m of text.matchAll(/openPath|'shell:open'|shell\.openPath/g)) hits.push(`${file.slice(root.length + 1)}: ${m[0]}`)
    }
    expect(hits).toEqual([])
  })
})
