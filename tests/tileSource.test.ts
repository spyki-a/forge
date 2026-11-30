import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { canBeTileSource, CHOOSE_NO_SOUND, CHOOSE_NOT_A_PICTURE, fileOfSourceKey, fileRunStretch, fileSourceKey, tileSourceRefusal } from '@shared/tileSource'
import { linkCacheKey, parseLink } from '@shared/ingest/url'
import { kindForExt } from '@shared/media'

/*
 * The URL tile's own-video source, the pure part (shared/tileSource.ts; the
 * clip maker's lane 2, piece 2), and the file picker's ONE-file mode in main.
 */

describe('the source key', () => {
  it('names a file of the project, and is never a link’s key', () => {
    expect(fileOfSourceKey(fileSourceKey('a-123'))).toBe('a-123')
    for (const url of ['https://www.youtube.com/watch?v=MadeUpTalk2', 'https://example.com/file:a-1', 'https://vimeo.com/12345']) {
      const link = parseLink(url)
      if (!link) continue
      expect(fileOfSourceKey(linkCacheKey(link)), url).toBeNull()
    }
  })
})

describe('what can be the source', () => {
  it('a video with sound or a sound; never a picture, nor a video with no sound, each refused in its own words', () => {
    expect(canBeTileSource({ kind: 'video', hasAudio: true })).toBe(true)
    expect(canBeTileSource({ kind: 'audio', hasAudio: true })).toBe(true)
    expect(tileSourceRefusal({ kind: 'image', hasAudio: false })).toBe(CHOOSE_NOT_A_PICTURE)
    expect(tileSourceRefusal({ kind: 'video', hasAudio: false })).toBe(CHOOSE_NO_SOUND)
    expect(canBeTileSource({ kind: 'image', hasAudio: false })).toBe(false)
  })
})

describe('a run as a stretch of the file', () => {
  const words = [0, 1, 2, 3].map((i) => ({ index: i, text: `w${i}`, startMs: 1000 + i * 500, endMs: 1400 + i * 500, confidence: null }))
  it('is the first word’s start to the last word’s end, nothing added', () => {
    expect(fileRunStretch({ words }, { from: 1, to: 2 })).toEqual({ startMs: 1500, endMs: 2400 })
    expect(fileRunStretch({ words }, { from: 0, to: 0 })).toEqual({ startMs: 1000, endMs: 1400 })
  })
  it('is null for a run outside the words or backwards', () => {
    expect(fileRunStretch({ words }, { from: 2, to: 9 })).toBeNull()
    expect(fileRunStretch({ words }, { from: 3, to: 1 })).toBeNull()
  })
})

describe('main’s file picker', () => {
  const ipc = readFileSync(resolve(__dirname, '../src/main/ipc.ts'), 'utf8')
  it('has one pickMedia handler, and its ONE mode picks a single file (no multiSelections) and returns at most one path', () => {
    const handlers = [...ipc.matchAll(/ipcMain\.handle\('dialog:pickMedia'/g)]
    expect(handlers).toHaveLength(1)
    const start = handlers[0].index!
    const body = ipc.slice(start, ipc.indexOf('\n  })\n', start))
    expect(body).toMatch(/properties: one \? \['openFile'\] : \['openFile', 'multiSelections'\]/)
    expect(body).toContain('return one ? result.filePaths.slice(0, 1) : result.filePaths')
    expect(body).toContain('[...VIDEO_EXT, ...AUDIO_EXT]')
  })

  it('its SOUND mode (Best clips’ Music) lists sound files only, with no All files', () => {
    const start = ipc.indexOf("ipcMain.handle('dialog:pickMedia'")
    const body = ipc.slice(start, ipc.indexOf('\n  })\n', start))
    // Sound mode is a one-file mode, and its filters are exactly one list: the sound extensions.
    expect(body).toMatch(/const sound = one && \(options as \{ sound\?: unknown \}\)\.sound === true/)
    const filters = body.slice(body.indexOf('filters: sound'))
    const soundBranch = filters.slice(filters.indexOf('?') + 1, filters.indexOf(': one'))
    expect(soundBranch.replace(/\s+/g, ' ').trim()).toBe("[{ name: 'Sound', extensions: [...AUDIO_EXT] }]")
    expect(soundBranch).not.toContain("'*'")
  })
})

describe('sound files by extension', () => {
  it('an .aif is a sound file, as .aiff is (the Music dialog lists sound files only, so a missing extension cannot be chosen)', () => {
    expect(kindForExt('aif')).toBe('audio')
    expect(kindForExt('aiff')).toBe('audio')
  })
})
