import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { APP_PROP_FILES, KIND_DIRS } from '@shared/assets/catalog'
import { APP_SOUNDS_FOLDER, APP_SOUND_SECONDS, PROP_SOUNDS, appSoundFile, soundOfProp, type AppSound } from '@shared/assets/propSounds'

/*
 * The sounds that ship with the app's own props: every prop has one, and each
 * file is what the clip made of it takes for granted (edit/propSounds.ts). The
 * files themselves were approved by ear; nothing here says how one sounds.
 */

const FOLDER = resolve(__dirname, '..', 'assets', APP_SOUNDS_FOLDER)
const names = Object.keys(APP_SOUND_SECONDS) as AppSound[]

/** A plain WAV read by hand: its format, and its samples. */
function read(name: string): { format: number; channels: number; rate: number; bits: number; samples: number[] } {
  const file = readFileSync(join(FOLDER, `${name}.wav`))
  expect([file.toString('latin1', 0, 4), file.toString('latin1', 8, 12)], name).toEqual(['RIFF', 'WAVE'])
  let format = 0, channels = 0, rate = 0, bits = 0
  const samples: number[] = []
  for (let at = 12; at + 8 <= file.length; ) {
    const [id, size] = [file.toString('latin1', at, at + 4), file.readUInt32LE(at + 4)]
    if (id === 'fmt ') [format, channels, rate, bits] = [file.readUInt16LE(at + 8), file.readUInt16LE(at + 10), file.readUInt32LE(at + 12), file.readUInt16LE(at + 22)]
    if (id === 'data') for (let i = at + 8; i + 1 < at + 8 + size; i += 2) samples.push(file.readInt16LE(i))
    at += 8 + size + (size % 2)
  }
  return { format, channels, rate, bits, samples }
}

describe('which sound a prop brings', () => {
  it('every prop the app ships has one, by its file', () => {
    expect(Object.keys(PROP_SOUNDS).sort()).toEqual(APP_PROP_FILES.map((file) => file.replace('.png', '')).sort())
    for (const file of APP_PROP_FILES) expect(names, file).toContain(soundOfProp(file))
    expect([soundOfProp('camera.png'), soundOfProp('coin.png'), soundOfProp('book.png'), soundOfProp('phone.png')]).toEqual(['shutter', 'coins', 'book_close', 'phone_buzz'])
  })

  it('and nothing ships that no prop plays', () => {
    expect([...new Set(Object.values(PROP_SOUNDS))].sort()).toEqual([...names].sort())
    // SOURCES.txt says where each comes from. The Finder's file and a coding session's folder are nobody's sound.
    const onDisk = readdirSync(FOLDER).filter((name) => !['.DS_Store', '.claude', 'SOURCES.txt'].includes(name))
    expect(onDisk.sort()).toEqual(names.map((name) => `${name}.wav`).sort())
  })

  it('its folder is one the Library does not walk', () => {
    expect(Object.values(KIND_DIRS).flat()).not.toContain(APP_SOUNDS_FOLDER)
  })
})

describe('the files', () => {
  it.each(names)('%s: 48 kHz mono, as long as the list says, heard from its first moment and silent at both ends', (name) => {
    const { format, channels, rate, bits, samples } = read(name)
    expect([format, channels, rate, bits]).toEqual([1, 1, 48000, 16])
    expect(samples.length / rate).toBeLessThanOrEqual(1.8)
    // To the thousandth it is written with, so that a clip of this length neither cuts it nor asks for more than there is.
    expect(Math.abs(samples.length / rate - APP_SOUND_SECONDS[name])).toBeLessThanOrEqual(0.0006)
    // A prop lands on its word: a sound that began later would be heard after it.
    expect(samples.findIndex((s) => Math.abs(s) > 327) / rate).toBeLessThanOrEqual(0.13)
    // No step to hear where it is opened and where it ends.
    expect([Math.abs(samples[0]) <= 1, Math.abs(samples.at(-1)!) <= 1]).toEqual([true, true])
  })
})

describe('where they come from', () => {
  const sources = readFileSync(join(FOLDER, 'SOURCES.txt'), 'utf8')
  const lines = sources.split('\n').filter((line) => /^\w+\.wav:/.test(line))

  it('one line a file, each a numbered recording but the one of 3dit’s own', () => {
    expect(sources).toContain('BigSoundBank.com by Joseph Sardin, CC0 1.0 (public domain)')
    expect(lines.map((line) => line.split(':')[0])).toEqual(names.map((name) => `${name}.wav`).sort())
    for (const line of lines.filter((l) => !l.startsWith('swoosh.wav'))) {
      expect(line).toMatch(/^\w+\.wav: https:\/\/bigsoundbank\.com\/s\d{4}\.html( and https:\/\/bigsoundbank\.com\/s\d{4}\.html)?$/)
    }
  })
})

describe('is a path one of them (appSoundFile)', () => {
  it('straight inside the folder, on either system; the answer is the list’s own string', () => {
    expect(appSoundFile('/Applications/3dit.app/Contents/Resources/assets/app_sounds/dog.wav')).toBe('dog.wav')
    expect(appSoundFile('C:\\3dit\\resources\\assets\\app_sounds\\dog.wav')).toBe('dog.wav')
  })

  it.each(['/Users/me/dog.wav', '/a/app_sounds/zebra.wav', '/a/app_sounds/DOG.WAV', '/a/app_sounds/sub/dog.wav', '/a/app_sounds/../secret/dog.wav', '/a/my_app_sounds/dog.wav', '/a/app_sounds/dog', 'dog.wav', ''])(
    'not %s', (path) => expect(appSoundFile(path)).toBeUndefined()
  )
})
