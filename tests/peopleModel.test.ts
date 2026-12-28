import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createPeopleModel, peopleModelRequest } from '../src/main/peopleModel'
import { PEOPLE_MODEL_CHANNELS, PEOPLE_MODEL_LABEL, type PeopleModelProgress } from '../src/shared/peopleModel'
import { SIDECAR_METHODS, type ModelStatus } from '../src/shared/sidecar/protocol'

/*
 * The person finder's own press across the bridge (shared/peopleModel.ts,
 * main/peopleModel.ts), with a stand-in for the AI helper that keeps what it
 * was asked. The rules are docs/SECURITY.md §13's: the page chooses nothing but
 * the press, a download only on exactly true, one at a time, an X.
 */
const source = (path: string): string => readFileSync(join(__dirname, '..', path), 'utf8')
const STATUS: ModelStatus = { present: false, bytes: 249_537, label: PEOPLE_MODEL_LABEL, host: 'storage.googleapis.com' }

interface Asked { method: string; params: { download?: boolean }; options: { signal?: AbortSignal; timeoutMs?: number; onProgress?: (p: number | null, m?: string) => void } }
function main(): { asked: Asked[]; told: PeopleModelProgress[]; open: () => void; model: (payload?: unknown) => Promise<ModelStatus>; cancel: () => void } {
  const asked: Asked[] = []
  const told: PeopleModelProgress[] = []
  let open = (): void => undefined
  const gate = new Promise<void>((done) => (open = done))
  const people = createPeopleModel({
    onProgress: (update) => told.push(update),
    sidecar: () => ({
      request: (async (method: string, params: Asked['params'], options: Asked['options'] = {}) => {
        asked.push({ method, params, options })
        if (!params.download) return STATUS
        options.onProgress?.(null, 'downloading the person finder')
        options.onProgress?.(0.5)
        await Promise.race([gate, new Promise<never>((_, reject) => options.signal?.addEventListener('abort', () => reject(new Error('Cancelled'))))])
        return { ...STATUS, present: true }
      }) as never
    })
  })
  return { asked, told, open, model: async (payload) => people.model(payload), cancel: people.cancel }
}

describe('the person finder’s press', () => {
  it('is asked for by nothing, {} or {download}, and by nothing else', async () => {
    expect([undefined, null, {}, { download: false }, { download: true }].map((payload) => peopleModelRequest(payload).download)).toEqual([false, false, false, false, true])
    const { asked, model } = main()
    for (const bad of ['yes', 1, true, [], { download: 'true' }, { download: 1 }, { download: true, path: '/tmp/x' }, { url: 'https://example.com' }]) {
      await expect(model(bad), JSON.stringify(bad)).rejects.toThrow('Getting the person finder expects')
    }
    expect(asked).toEqual([])
  })

  it('a question is no download, and has a time to answer in', async () => {
    const { asked, model, told } = main()
    expect(await model()).toEqual(STATUS)
    expect(asked.map(({ method, params, options }) => [method, params, options.timeoutMs, options.signal])).toEqual([[SIDECAR_METHODS.peopleModel, {}, 30_000, undefined]])
    expect(told).toEqual([])
  })

  it('two presses are one fetch, its progress is told, and a press after it is another', async () => {
    const { asked, model, told, open } = main()
    const both = [model({ download: true }), model({ download: true })]
    expect(await model({})).toEqual(STATUS)
    open()
    expect((await Promise.all(both)).map((s) => s.present)).toEqual([true, true])
    expect(told).toEqual([{ progress: null, message: 'downloading the person finder' }, { progress: 0.5 }])
    await model({ download: true })
    expect(asked.map((a) => a.params)).toEqual([{ download: true }, {}, { download: true }])
  })

  it('its X ends it for both, and the next press begins anew', async () => {
    const { asked, model, cancel } = main()
    cancel()
    const both = [model({ download: true }), model({ download: true })].map((one) => expect(one).rejects.toThrow('Cancelled'))
    await Promise.resolve()
    cancel()
    await Promise.all(both)
    const next = expect(model({ download: true })).rejects.toThrow('Cancelled')
    await Promise.resolve()
    expect([asked.length, asked[1].options.signal!.aborted]).toEqual([2, false])
    cancel()
    await next
  })

  it('each channel has its handler, and the size and the name are the helper’s own', () => {
    const ipc = source('src/main/ipc.ts')
    expect([...ipc.matchAll(/ipcMain\.handle\(PEOPLE_MODEL_CHANNELS\.(\w+)/g)].map((m) => m[1])).toEqual(['model', 'cancel'])
    expect([...ipc.matchAll(/webContents\.send\(PEOPLE_MODEL_CHANNELS\.progress/g)]).toHaveLength(1)
    expect(Object.keys(PEOPLE_MODEL_CHANNELS)).toEqual(['model', 'progress', 'cancel'])
    const people = source('sidecar/forge_sidecar/capabilities/people.py')
    expect(/^MODEL_LABEL = "([^"]+)"$/m.exec(people)?.[1]).toBe(PEOPLE_MODEL_LABEL)
    expect(Number(/^MODEL_BYTES = ([\d_]+)$/m.exec(people)?.[1].replace(/_/g, ''))).toBe(STATUS.bytes)
  })
})
