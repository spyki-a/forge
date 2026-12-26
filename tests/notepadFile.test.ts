import { mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NOT_A_CHANGE, PAD_AGAIN_LATER_MS, PAD_TRIES, PAD_WRITE_MS, createNotepad, firstWeekday, type Notepad, type PadDisk } from '../src/main/notepad'
import { NEW_REMINDER, PAD_BYTES_MAX, PAD_ITEMS_MAX, PAD_NOTE_MAX, PAD_REMINDER_MAX, type PadChange, type PadNote, type PadReminder } from '../src/shared/notepad'

/*
 * The Notepad's file (src/main/notepad.ts), in a folder of its own: what a
 * person typed is in it, or in memory with the person told, whatever the disk
 * answers. Each refusal is Node's own error, by its code, as Windows gives one
 * for a file a virus scanner holds.
 */

let dir = ''
let lines: string[] = []
const at = (name: string): string => join(dir, name)
const has = (): string[] => readdirSync(dir).sort()
const file = (name = 'notepad.json'): { saves: number; notes: PadNote[]; reminders: PadReminder[]; drafts: unknown[] } => JSON.parse(readFileSync(at(name), 'utf8'))
const refuse = (code: string): never => {
  // The words of a real one: they hold the path, and none of it may be said.
  throw Object.assign(new Error(`${code}: operation not permitted, '${at('notepad.json')}'`), { code })
}
const open = (disk: Partial<PadDisk> = {}): Notepad => createNotepad({ dir, log: (line) => lines.push(line), now: () => new Date(2026, 11, 25, 18, 5, 9), disk, firstDay: () => 7 })
const note = (id: string, text: string): PadChange => ({ list: 'notes', item: { id, text, changedAt: 1 } })
const reminder = (id: string, text: string, when = '2026-12-26T10:00'): PadChange => ({ list: 'reminders', item: { id, text, at: when, doneAt: null } })
const texts = (pad: Notepad): string[] => pad.read().pad.notes.map((n) => n.text)
/** What a file holds, as this app writes it. */
const written = (over: object = {}): string => JSON.stringify({ notepad: 1, saves: 4, notes: [{ id: 'a', text: 'kept words', changedAt: 1 }], reminders: [], drafts: [], ...over })

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'notepad-'))
  lines = []
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  rmSync(dir, { recursive: true, force: true })
})

describe('typing', () => {
  it('is in the file within a second, and answered once it is there', async () => {
    const pad = open()
    const answers: unknown[] = []
    void Promise.resolve(pad.put(note('a', 'ca'))).then((why) => answers.push(why))
    void Promise.resolve(pad.put(note('a', 'call'))).then((why) => answers.push(why))
    expect(texts(pad)).toEqual(['call'])
    await vi.advanceTimersByTimeAsync(PAD_WRITE_MS - 1)
    expect([has(), answers]).toEqual([[], []])
    await vi.advanceTimersByTimeAsync(1)
    expect(file().notes).toEqual([{ id: 'a', text: 'call', changedAt: 1 }])
    expect([has(), answers, file().saves]).toEqual([['notepad.json'], [null, null], 1])
  })

  it('goes on being written while the person never stops: the second is from the first letter, not the last', () => {
    const pad = open()
    for (let i = 1; i <= 6; i++) {
      void pad.put(note('a', 'x'.repeat(i)))
      vi.advanceTimersByTime(PAD_WRITE_MS / 4)
    }
    expect(file().notes[0].text.length).toBeGreaterThanOrEqual(4)
  })

  it('is on the disk at once when the app is about to go, and nothing is written when nothing is new', () => {
    const pad = open()
    void pad.put(reminder('r', 'the last word'))
    void pad.put({ list: 'drafts', item: { id: NEW_REMINDER, text: 'half a rem', day: '2026-12-26', time: '' } })
    pad.flush()
    expect(file().reminders[0].text).toBe('the last word')
    expect(file().drafts).toHaveLength(1)
    pad.flush()
    vi.advanceTimersByTime(PAD_WRITE_MS * 3)
    expect(file().saves).toBe(1)
  })

  it('comes back whole at the next start, with what is gone gone', () => {
    const pad = open()
    void pad.put(note('a', 'one'))
    void pad.put(note('b', 'two'))
    void pad.put(note('a', 'one, changed'))
    void pad.put({ list: 'notes', gone: 'b' })
    // An answered one that came back unanswered would pop up as missed at every start.
    const did: PadReminder = { id: 'r', text: 'back up the cards', at: '2026-12-25T10:00', doneAt: '2026-12-25T10:01' }
    void pad.put({ list: 'reminders', item: did })
    pad.flush()
    const next = open()
    expect(next.read()).toEqual({ pad: { notes: [{ id: 'a', text: 'one, changed', changedAt: 1 }], reminders: [did], drafts: [] }, problem: null, firstDay: 7 })
    expect(next.reminders()).toEqual([did])
  })

  it.runIf(process.platform !== 'win32')('is a file only this person’s account can read', () => {
    const pad = open()
    void pad.put(note('a', 'one'))
    pad.flush()
    expect(statSync(at('notepad.json')).mode & 0o777).toBe(0o600)
  })
})

describe('a file that cannot be read', () => {
  it('is not an empty Notepad: it says so, takes nothing, writes nothing, and opens when it can', async () => {
    writeFileSync(at('notepad.json'), written())
    for (const code of ['EACCES', 'EPERM', 'EBUSY', 'EIO']) {
      let held = true
      lines = []
      const pad = open({ read: (path) => (held ? refuse(code) : readFileSync(path, 'utf8')) })
      expect(pad.read(), code).toEqual({ pad: { notes: [], reminders: [], drafts: [] }, problem: 'unread', firstDay: 7 })
      expect(pad.put(note('b', 'over it'))).toBe('unread')
      pad.flush()
      await vi.advanceTimersByTimeAsync(PAD_WRITE_MS * 5)
      expect(readFileSync(at('notepad.json'), 'utf8')).toBe(written())
      expect(has()).not.toContain('notepad.json.tmp')
      // Asked again and again, and said once.
      pad.read()
      expect(lines).toEqual([`the Notepad could not be opened (${code})`])
      held = false
      expect([texts(pad), pad.read().problem]).toEqual([['kept words'], null])
    }
  })

  it('nor when only its size could not be asked', () => {
    writeFileSync(at('notepad.json'), written())
    const pad = open({ stat: () => refuse('EPERM') })
    expect(pad.read().problem).toBe('unread')
  })

  it('is empty only where there is none, and no copy of the last start’s either: a first run says nothing and writes nothing', () => {
    expect(open().read()).toMatchObject({ pad: { notes: [] }, problem: null })
    expect([has(), lines]).toEqual([[], []])
  })
})

describe('a write the disk refuses', () => {
  /** Windows, while a scanner holds the old file: only a rename over it is refused. */
  const held = (over: { on: boolean }): Partial<PadDisk> => ({ rename: (from, to) => (over.on && to === at('notepad.json') ? refuse('EPERM') : renameSync(from, to)) })

  it('is tried again, the person told after a few, and told no more once it lands', async () => {
    writeFileSync(at('notepad.json'), written())
    const scanner = { on: true }
    const pad = open(held(scanner))
    const answers: unknown[] = []
    void Promise.resolve(pad.put(note('a', 'new words'))).then((why) => answers.push(why))
    await vi.advanceTimersByTimeAsync(PAD_WRITE_MS * PAD_TRIES - 1)
    expect([answers, pad.read().problem]).toEqual([[], null])
    await vi.advanceTimersByTimeAsync(1)
    expect([answers, pad.read().problem, texts(pad)]).toEqual([['disk'], 'disk', ['new words']])
    expect(file().notes[0].text).toBe('kept words')
    expect(lines).toEqual(['the Notepad could not be saved (EPERM)'])
    scanner.on = false
    await vi.advanceTimersByTimeAsync(PAD_AGAIN_LATER_MS)
    expect([file().notes[0].text, pad.read().problem]).toEqual(['new words', null])
  })

  it('at the quit is written in place, because there is no later', () => {
    writeFileSync(at('notepad.json'), written())
    const pad = open(held({ on: true }))
    void pad.put(note('a', 'the last words'))
    pad.flush()
    expect(file().notes[0].text).toBe('the last words')
    expect(has()).toEqual(['notepad.json', 'notepad.previous.json'])
  })

  /** A refused rename leaves the whole `.tmp` there, the scanner reads that one next, and then the person quits. */
  it.each(['EBUSY', 'EPERM', 'EACCES'])('and so when it is the new file that is held at the quit (%s)', (code) => {
    writeFileSync(at('notepad.json'), written())
    const pad = open({ write: (path, text) => (path === at('notepad.json.tmp') ? refuse(code) : writeFileSync(path, text)) })
    void pad.put(note('a', 'the last words'))
    vi.advanceTimersByTime(PAD_WRITE_MS)
    // While there is a later it waits for that: a write in place is not whole until it ends.
    expect(file().notes[0].text).toBe('kept words')
    pad.flush()
    expect([file().notes[0].text, texts(open())]).toEqual(['the last words', ['the last words']])
  })

  it.each(['ENOSPC', 'EDQUOT', 'EIO'])('never in place on a full disk or a failing one (%s), which would leave neither the old words nor the new', (code) => {
    writeFileSync(at('notepad.json'), written())
    const full = { on: false }
    const pad = open({
      write: (path, text) => {
        // As a full disk does: the file is opened, and so emptied, before the refusal.
        writeFileSync(path, full.on ? '' : text)
        if (full.on) refuse(code)
      }
    })
    pad.read()
    full.on = true
    void pad.put(note('a', 'no room for these'))
    pad.flush()
    expect(readFileSync(at('notepad.json'), 'utf8')).toBe(written())
  })

  it('that never got its rename is what the next start reads', () => {
    writeFileSync(at('notepad.json'), written())
    const pad = open(held({ on: true }))
    void pad.put(note('a', 'typed before the power went'))
    vi.advanceTimersByTime(PAD_WRITE_MS)
    // No quit: the process is gone. The file is the old one, and the whole new one is beside it.
    expect(file().notes[0].text).toBe('kept words')
    const next = open()
    expect([texts(next), next.read().problem]).toEqual([['typed before the power went'], null])
    expect([file().notes[0].text, has()]).toEqual(['typed before the power went', ['notepad.json', 'notepad.previous.json']])
  })

  it('but not an older or a torn one left there', () => {
    writeFileSync(at('notepad.json'), written({ saves: 9 }))
    for (const left of [written({ saves: 9, notes: [{ id: 'a', text: 'older', changedAt: 1 }] }), written({ saves: 12 }).slice(0, 40)]) {
      writeFileSync(at('notepad.json.tmp'), left)
      expect(texts(open())).toEqual(['kept words'])
    }
  })
})

describe('a damaged file', () => {
  const copies = (): string[] => has().filter((name) => name.startsWith('notepad.damaged-'))

  it('is copied before anything replaces it, and the last start’s copy is what there is', () => {
    writeFileSync(at('notepad.json'), written())
    open().read()
    for (const torn of [written().slice(0, 60), '', '[]', '{"notes":"a"}', 'null', '\0'.repeat(200)]) {
      writeFileSync(at('notepad.json'), torn)
      const pad = open()
      expect([texts(pad), pad.read().problem], torn).toEqual([['kept words'], 'recovered'])
      expect(copies()).toEqual(['notepad.damaged-20261225180509.json'])
      expect(readFileSync(at(copies()[0]), 'utf8')).toBe(torn)
      expect(file().notes[0].text).toBe('kept words')
      rmSync(at(copies()[0]))
      // Whole again, so the next start has nothing to say.
      expect(open().read().problem).toBeNull()
    }
    // No character Windows refuses in a name.
    expect('notepad.damaged-20261225180509.json').not.toMatch(/[<>:"|?*]/)
  })

  it('that cannot be copied is left as it is, and nothing is written', () => {
    writeFileSync(at('notepad.json'), 'torn')
    const pad = open({ copy: () => refuse('ENOSPC') })
    expect(pad.read().problem).toBe('unread')
    expect(pad.put(note('a', 'x'))).toBe('unread')
    expect(readFileSync(at('notepad.json'), 'utf8')).toBe('torn')
  })

  it('waits for the last start’s copy when that is held, rather than taking it for none', () => {
    writeFileSync(at('notepad.json'), 'torn')
    writeFileSync(at('notepad.previous.json'), written())
    let held = true
    const pad = open({ read: (path) => (held && path === at('notepad.previous.json') ? refuse('EBUSY') : readFileSync(path, 'utf8')) })
    expect(pad.read().problem).toBe('unread')
    held = false
    expect([texts(pad), pad.read().problem]).toEqual([['kept words'], 'recovered'])
  })

  it('is a folder, or far too large to be one of ours: copied or left, never read', () => {
    mkdirSync(at('notepad.json'))
    expect(open().read().problem).toBe('unread')
    rmSync(at('notepad.json'), { recursive: true })
    writeFileSync(at('notepad.json'), 'x'.repeat(2 * PAD_BYTES_MAX + 1))
    const read = vi.fn(() => '')
    expect(open({ read }).read().problem).toBe('recovered')
    expect(read).not.toHaveBeenCalled()
    expect(copies()).toHaveLength(1)
  })

  it('loses the bad item alone, and the words of none', () => {
    const bad = {
      notes: [{ id: 'a', text: 'good', changedAt: 1 }, 7, { id: 'a', text: 'same id', changedAt: 2 }, { id: '../x', text: 'bad id', changedAt: 3 }, { id: 'c', text: 'no time' }, { id: 'd', text: 5 }],
      reminders: [
        { id: 'r', text: 'good one', at: '2026-12-26T10:00', doneAt: null },
        { id: 's', text: 'bad time', at: '2026-13-41T99:00', doneAt: null },
        { id: 't', text: 'bad done', at: '2026-12-26T10:00', doneAt: 'yes' }
      ],
      drafts: [{ id: 'nobody', text: 'half of one that is gone', day: '', time: '' }]
    }
    writeFileSync(at('notepad.json'), written(bad))
    const { pad, problem } = open().read()
    expect(problem).toBe('recovered')
    expect(pad.notes.map((n) => n.text).sort()).toEqual(['bad id', 'bad time', 'good', 'half of one that is gone', 'no time', 'same id'])
    expect(new Set(pad.notes.map((n) => n.id)).size).toBe(6)
    expect(pad.reminders.map((r) => [r.text, r.doneAt])).toEqual([['good one', null], ['bad done', null]])
    expect(copies()).toHaveLength(1)
  })

  it('of a later version is read for what this one knows, and kept', () => {
    writeFileSync(at('notepad.json'), written({ notepad: 2, colours: ['red'] }))
    expect([texts(open()), copies().length]).toEqual([['kept words'], 1])
  })
})

describe('the copy of the last start', () => {
  it('is the Notepad as this start found it, and an empty one never replaces it', () => {
    writeFileSync(at('notepad.json'), written())
    const pad = open()
    pad.read()
    void pad.put({ list: 'notes', gone: 'a' })
    pad.flush()
    expect([file().notes, file('notepad.previous.json').notes[0].text]).toEqual([[], 'kept words'])
    open().read()
    expect(file('notepad.previous.json').notes[0].text).toBe('kept words')
  })
})

/*
 * A virus scanner's quarantine, a cleaning tool or a bad restore takes one of
 * the two files and leaves the other. It opened empty and said nothing, and the
 * start after the next note put that one note over the last good copy.
 */
describe('a file that has gone, with the copy of the last start still there', () => {
  beforeEach(() => writeFileSync(at('notepad.previous.json'), written()))

  it('is that copy: it says so, is written at once, and has nothing to say at the next start', () => {
    const pad = open()
    expect([texts(pad), pad.read().problem]).toEqual([['kept words'], 'recovered'])
    // No damaged copy: there was nothing to copy.
    expect([has(), file().notes[0].text]).toEqual([['notepad.json', 'notepad.previous.json'], 'kept words'])
    expect(lines).toEqual(['the Notepad’s file was missing: the copy of the last start was read'])
    void pad.put(note('b', 'milk'))
    pad.flush()
    const next = open()
    expect([texts(next), next.read().problem]).toEqual([['kept words', 'milk'], null])
    expect(file('notepad.previous.json').notes.map((n) => n.text)).toEqual(['kept words', 'milk'])
  })

  it('waits for it while it is held, rather than starting empty', () => {
    let held = true
    const pad = open({ read: (path) => (held ? refuse('EBUSY') : readFileSync(path, 'utf8')) })
    expect([pad.read().problem, pad.put(note('b', 'milk')), has()]).toEqual(['unread', 'unread', ['notepad.previous.json']])
    held = false
    expect([texts(pad), pad.read().problem]).toEqual([['kept words'], 'recovered'])
  })

  it('and not before a newer whole write that never got its name', () => {
    writeFileSync(at('notepad.json.tmp'), written({ saves: 9, notes: [{ id: 'a', text: 'newer', changedAt: 1 }] }))
    const pad = open()
    expect([texts(pad), pad.read().problem, file().notes[0].text]).toEqual([['newer'], null, 'newer'])
  })

  it('a copy that is itself torn is an empty Notepad, as before', () => {
    writeFileSync(at('notepad.previous.json'), 'torn')
    expect(open().read()).toMatchObject({ pad: { notes: [] }, problem: null })
  })
})

describe('the limits', () => {
  it('refuse one change and keep the rest; less is always taken', async () => {
    const long = 'x'.repeat(PAD_NOTE_MAX + 50)
    writeFileSync(at('notepad.json'), written({ notes: [{ id: 'a', text: long, changedAt: 1 }] }))
    const pad = open()
    // A note longer than the limit, already there: nothing of it is cut, and it may shrink.
    expect(texts(pad)[0]).toHaveLength(long.length)
    expect(pad.put(note('a', `${long}!`))).toBe('long')
    expect(pad.put(note('a', long.slice(1)))).toBeInstanceOf(Promise)
    expect(pad.put(note('b', long))).toBe('long')
    expect(pad.put(reminder('r', 'x'.repeat(PAD_REMINDER_MAX + 1)))).toBe('long')
    expect(texts(pad)).toHaveLength(1)
  })

  it('of how many, and of how much, with room again after a delete', () => {
    const pad = open()
    for (let i = 0; i < PAD_ITEMS_MAX; i++) void pad.put(note(`n${i}`, 'a'))
    expect(pad.put(note('more', 'a'))).toBe('full')
    expect(pad.put(note('n1', 'changed'))).toBeInstanceOf(Promise)
    void pad.put({ list: 'notes', gone: 'n0' })
    expect(pad.put(note('more', 'a'))).toBeInstanceOf(Promise)

    rmSync(dir, { recursive: true })
    mkdirSync(dir)
    const big = open()
    // Counted in bytes as they are written: a Telugu letter is three.
    const words = 'అ'.repeat(PAD_NOTE_MAX)
    const taken = Array.from({ length: 20 }, (_, i) => big.put(note(`n${i}`, words))).filter((why) => why !== 'full').length
    big.flush()
    expect(statSync(at('notepad.json')).size).toBeLessThanOrEqual(PAD_BYTES_MAX + 2000)
    expect(taken).toBe(13)
    // What is in the file already counts, or it would grow by as much at every start, and past twice this it is called damaged.
    const next = open()
    expect(next.put(note('n19', words))).toBe('full')
    void next.put({ list: 'notes', gone: 'n0' })
    expect(next.put(note('n19', words))).toBeInstanceOf(Promise)
    void big.put({ list: 'notes', gone: 'n0' })
    expect(big.put(note('n19', words))).toBeInstanceOf(Promise)
  })
})

describe('what is said', () => {
  it('a thing that is no change is refused in one fixed sentence, and changes nothing', () => {
    const pad = open()
    const bad: unknown[] = [
      null,
      'secret words',
      { list: 'settings', item: { id: 'a', text: 'secret words', changedAt: 1 } },
      { list: '__proto__', gone: 'a' },
      { list: 'notes', gone: '../../x' },
      { list: 'notes', item: { id: 'a', text: 'secret words' } },
      { list: 'reminders', item: { id: 'a', text: 'secret words', at: 'tomorrow', doneAt: null } },
      { list: 'drafts', item: { id: 'new', text: 'secret words', day: '2026-02-30', time: '' } }
    ]
    for (const raw of bad) expect(() => pad.put(raw), JSON.stringify(raw)).toThrow(new Error(NOT_A_CHANGE))
    expect(pad.read().pad.notes).toEqual([])
  })

  it('no line holds a word or a path, however it fails', () => {
    writeFileSync(at('notepad.json'), '{"notes":[{"text":"secret words"')
    const pad = open({ rename: () => refuse('EPERM') })
    void pad.put(note('a', 'secret words'))
    pad.flush()
    vi.advanceTimersByTime(60_000)
    expect(lines.length).toBeGreaterThan(0)
    for (const line of lines) {
      expect(line).toMatch(/^the Notepad(?:’s file was damaged: a copy of it was kept| could not be saved \([A-Z]+\))$/)
    }
  })

  it('an error with no code of the system’s is unknown, not its words', () => {
    open({
      stat: () => {
        throw Object.assign(new Error('secret words'), { code: 'secret words' })
      }
    }).read()
    expect(lines).toEqual(['the Notepad could not be opened (unknown)'])
  })
})

it('the week begins where the computer’s region begins it, and on Monday where it says nothing', () => {
  expect(['en-GB', 'en-US', 'en-IN', 'ar-EG', 'not a place!', ''].map(firstWeekday)).toEqual([1, 7, 7, 6, 1, 1])
})
