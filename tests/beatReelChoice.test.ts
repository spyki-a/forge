import { describe, expect, it } from 'vitest'
import { emptyProject, type Project } from '@shared/timeline'
import { sanitizedProject } from '@shared/project/sanitize'
import { videoCutsCancelRequest, videoCutsRequest } from '@shared/videoCuts'

const opened = (beatReel: unknown): Project => sanitizedProject(JSON.parse(JSON.stringify({ ...emptyProject(), beatReel })) as Project)

describe('what was chosen for a reel, in a project that came from a file', () => {
  it('is kept as it is where it is right, with what a newer build put beside it', () => {
    for (const choice of [{ on: ['a', 'b'], off: ['c'], pressed: ['b'], pace: 'fast', whole: true }, { on: [] }, { pace: 'calm', later: 4 }]) {
      expect(opened(choice).beatReel).toEqual(choice)
    }
  })

  it('is not there in a project that has none', () => {
    expect('beatReel' in sanitizedProject(emptyProject())).toBe(false)
  })

  it.each<[string, unknown]>([
    ['a number for a file', { on: ['a', 4] }],
    ['a word for the files', { off: 'a' }],
    ['a number for what was pressed', { pressed: [4] }],
    ['a pace there is not', { pace: 'furious' }],
    ['a switch that says off', { whole: false }],
    ['a list', ['a']],
    ['nothing at all', null]
  ])('drops %s', (_name, choice) => {
    expect('beatReel' in opened(choice)).toBe(false)
  })

  it('drops the wrong part alone', () => {
    expect(opened({ on: ['a'], pace: 7 }).beatReel).toEqual({ on: ['a'] })
  })
})

describe('what main is asked for a video', () => {
  const right = { id: 'one', path: '/films/one.mp4', durationMs: 9000, fps: 29.97 }

  it('is taken where all of it is right', () => {
    // A path of this computer's shape on either system.
    const path = process.platform === 'win32' ? 'C:\\films\\one.mp4' : right.path
    expect(videoCutsRequest({ ...right, path, more: 1 })).toEqual({ ...right, path })
    expect(videoCutsCancelRequest({ id: 'one' })).toBe('one')
  })

  it('is refused otherwise, and no refusal names the file', () => {
    const wrong = [null, {}, { ...right, id: '' }, { ...right, path: 7 }, { ...right, path: 'https://films/one.mp4' }, { ...right, path: '\\\\server\\one.mp4' }, { ...right, durationMs: 0 }, { ...right, fps: Number.NaN }]
    for (const payload of wrong) {
      let said = ''
      try { videoCutsRequest(payload) } catch (error) { said = String(error) }
      expect(said).not.toBe('')
      expect(said).not.toContain('one.mp4')
    }
    expect(() => videoCutsCancelRequest({})).toThrow()
  })
})
