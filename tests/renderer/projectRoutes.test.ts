import { describe, expect, it } from 'vitest'
import { emptyProject } from '@shared/timeline'
import type { LeaveAnswer } from '@shared/leaveWords'
import { discardedAutosave, makeProjectRoutes, saveOpenProject, type OpenedFile, type ProjectRouteDeps, type SaveDeps } from '../../src/renderer/src/projectRoutes'

/*
 * The question before the project in the window is replaced (the polish
 * audit's round 1, items 3 and 7): File > Open, Open Recent, Cmd/Ctrl+O, New
 * Project's Start and Recover, through projectRoutes.ts with every bridge
 * call and store read handed in as a fake that writes down what it was asked.
 */

const file = (name: string, path = `/projects/${name}.forge`): OpenedFile => ({
  path,
  project: { ...emptyProject(), name },
  decisions: [],
  savedAt: ''
})

interface World {
  dirty: boolean
  recording: boolean
  projectId: string | null
  answer: LeaveAnswer
  saves: boolean
  /** What each read of a file gives, in turn (the Open dialog's pick when no path). */
  reads: (OpenedFile | null)[]
  /** What Recover reads. */
  recovered?: OpenedFile
}

function world(over: Partial<World> = {}): { deps: ProjectRouteDeps; log: string[]; loaded: { name: string; unsaved: boolean }[]; w: World } {
  const w: World = { dirty: true, recording: false, projectId: 'p-1', answer: 'save', saves: true, reads: [file('Bride')], ...over }
  const log: string[] = []
  const loaded: { name: string; unsaved: boolean }[] = []
  const deps: ProjectRouteDeps = {
    current: () => ({ dirty: w.dirty, recording: w.recording, projectId: w.projectId }),
    stopRecording: async () => {
      log.push('stop')
      w.recording = false
      // The take lands in the project being left: it has changes now.
      w.dirty = true
    },
    askSave: async () => {
      log.push('ask')
      return w.answer
    },
    save: async () => {
      log.push('save')
      if (w.saves) w.dirty = false
      return w.saves
    },
    clearAutosave: async (id) => {
      log.push(`clear ${id}`)
    },
    openProject: async (path) => {
      log.push(`read ${path ?? 'dialog'}`)
      return w.reads.length > 1 ? w.reads.shift()! : w.reads[0]
    },
    recoverProject: async (f) => {
      log.push(`recover ${f}`)
      return w.recovered ?? file('Recovered', '/projects/recovered.forge')
    },
    load: (opened, opts) => {
      log.push(`load ${opened.project.name}`)
      loaded.push({ name: opened.project.name, unsaved: opts?.unsaved === true })
    },
    newProject: (choice) => {
      log.push(`new ${choice.name}`)
    },
    rememberRecent: (path) => {
      log.push(`recent ${path}`)
    },
    notify: (text) => {
      log.push(`note ${text}`)
    }
  }
  return { deps, log, loaded, w }
}

const CHOICE = { name: 'Untitled', aspect: '9:16' as const, fps: 30 }

describe('Open and Open Recent: the file first, then the question', () => {
  it('a project with no changes is replaced with no question', async () => {
    const { deps, log } = world({ dirty: false })
    const opened = await makeProjectRoutes(deps).openFromFile('/projects/Bride.forge')
    expect(opened?.project.name).toBe('Bride')
    expect(log).toEqual(['read /projects/Bride.forge', 'load Bride', 'recent /projects/Bride.forge'])
  })

  it('a cancelled Open dialog asks nothing and deletes nothing', async () => {
    const { deps, log } = world({ reads: [null] })
    expect(await makeProjectRoutes(deps).openFromFile()).toBeNull()
    expect(log).toEqual(['read dialog'])
  })

  it('Cancel: nothing saved, nothing loaded, the autosave kept', async () => {
    const { deps, log } = world({ answer: 'cancel' })
    expect(await makeProjectRoutes(deps).openFromFile()).toBeNull()
    expect(log).toEqual(['read dialog', 'ask'])
  })

  it('Save, and the save is not made (a cancelled Save dialog, a failed write): nothing is loaded', async () => {
    const { deps, log, loaded } = world({ answer: 'save', saves: false })
    expect(await makeProjectRoutes(deps).openFromFile('/projects/Bride.forge')).toBeNull()
    expect(log).toEqual(['read /projects/Bride.forge', 'ask', 'save'])
    expect(loaded).toEqual([])
  })

  it('Save: the file is read again after the save, so the project that is open, saved, loads as saved', async () => {
    // The person edits Bride and picks Bride from Open Recent: the first read is from before the save.
    const { deps, log, loaded } = world({ answer: 'save', reads: [file('Bride before the save', '/projects/Bride.forge'), file('Bride as saved', '/projects/Bride.forge')] })
    const opened = await makeProjectRoutes(deps).openFromFile('/projects/Bride.forge')
    expect(opened?.project.name).toBe('Bride as saved')
    expect(loaded).toEqual([{ name: 'Bride as saved', unsaved: false }])
    expect(log).toEqual(['read /projects/Bride.forge', 'ask', 'save', 'read /projects/Bride.forge', 'load Bride as saved', 'recent /projects/Bride.forge'])
  })

  it("Don't Save: the autosave of the project being left goes, then the file loads", async () => {
    const { deps, log } = world({ answer: 'discard', projectId: 'p-7' })
    await makeProjectRoutes(deps).openFromFile('/projects/Bride.forge')
    expect(log).toEqual(['read /projects/Bride.forge', 'ask', 'clear p-7', 'load Bride', 'recent /projects/Bride.forge'])
  })

  it("Don't Save on a project with no id (a file from before ids) deletes nothing", async () => {
    const { deps, log } = world({ answer: 'discard', projectId: null })
    await makeProjectRoutes(deps).openFromFile('/projects/Bride.forge')
    expect(log.some((l) => l.startsWith('clear'))).toBe(false)
    expect(log).toContain('load Bride')
  })

  it('a take being recorded is stopped first, and the question then covers it', async () => {
    const { deps, log } = world({ dirty: false, recording: true, answer: 'cancel' })
    await makeProjectRoutes(deps).openFromFile('/projects/Bride.forge')
    expect(log).toEqual(['read /projects/Bride.forge', 'stop', 'ask'])
  })

  it('two presses for one Open (the menu’s accelerator and the page’s hotkey): one dialog, one question', async () => {
    const { deps, log } = world()
    const routes = makeProjectRoutes(deps)
    const [first, second] = await Promise.all([routes.openFromFile(), routes.openFromFile()])
    expect(first?.project.name).toBe('Bride')
    expect(second).toBeNull()
    expect(log.filter((l) => l === 'read dialog')).toHaveLength(1)
    expect(log.filter((l) => l.startsWith('read'))).toHaveLength(2) // the dialog, and the read again after Save
    expect(log.filter((l) => l === 'ask')).toHaveLength(1)
    // And free again once it is done.
    expect(await routes.openFromFile('/projects/Bride.forge')).not.toBeNull()
  })
})

describe('New Project’s Start', () => {
  it('Cancel keeps the card open (false) and makes nothing', async () => {
    const { deps, log } = world({ answer: 'cancel' })
    expect(await makeProjectRoutes(deps).startNew(CHOICE)).toBe(false)
    expect(log).toEqual(['ask'])
  })

  it('a Save not made keeps the card open', async () => {
    const { deps, log } = world({ answer: 'save', saves: false })
    expect(await makeProjectRoutes(deps).startNew(CHOICE)).toBe(false)
    expect(log).toEqual(['ask', 'save'])
  })

  it("Save, Don't Save and no changes each start the new project", async () => {
    for (const over of [{ answer: 'save' as const }, { answer: 'discard' as const }, { dirty: false }]) {
      const { deps, log } = world(over)
      expect(await makeProjectRoutes(deps).startNew(CHOICE), JSON.stringify(over)).toBe(true)
      expect(log.at(-1), JSON.stringify(over)).toBe('new Untitled')
    }
  })
})

describe('Recover', () => {
  it('reads the autosave, asks, then loads it with changes (unsaved)', async () => {
    const { deps, log, loaded } = world({ answer: 'discard', projectId: 'p-1' })
    expect(await makeProjectRoutes(deps).recover('/autosave/p-2.forge.json')).toBe(true)
    expect(log).toEqual(['recover /autosave/p-2.forge.json', 'ask', 'clear p-1', 'load Recovered'])
    expect(loaded).toEqual([{ name: 'Recovered', unsaved: true }])
  })

  it('Cancel keeps the bar (false) and loads nothing', async () => {
    const { deps, loaded } = world({ answer: 'cancel' })
    expect(await makeProjectRoutes(deps).recover('/autosave/p-2.forge.json')).toBe(false)
    expect(loaded).toEqual([])
  })
})

describe('depth layers left on the other computer (round 1, item 13): one notice, after an Open only', () => {
  const ONE = 'Depth layers for 1 photo are not on this computer, so its depth move plays flat. Build the reel again with Depth parallax on to bake it here.'

  it('Open says it once, after the load', async () => {
    const { deps, log } = world({ dirty: false, reads: [{ ...file('Bride'), flatDepth: 1 }] })
    await makeProjectRoutes(deps).openFromFile('/projects/Bride.forge')
    expect(log).toEqual(['read /projects/Bride.forge', 'load Bride', 'recent /projects/Bride.forge', `note ${ONE}`])
  })

  it('after a Save it is said from the second read, once', async () => {
    const { deps, log } = world({ answer: 'save', reads: [file('Bride before'), { ...file('Bride as saved'), flatDepth: 3, behindLost: true }] })
    await makeProjectRoutes(deps).openFromFile('/projects/Bride.forge')
    const notes = log.filter((l) => l.startsWith('note '))
    expect(notes).toHaveLength(1)
    expect(notes[0]).toContain('Depth layers for 3 photos are not on this computer')
    expect(notes[0]).toContain('text put behind the subject is hidden by the photo')
    expect(log.indexOf(notes[0])).toBeGreaterThan(log.indexOf('load Bride as saved'))
  })

  it('nothing is said when no depth move turned flat, or when nothing was loaded', async () => {
    const plain = world({ dirty: false })
    await makeProjectRoutes(plain.deps).openFromFile('/projects/Bride.forge')
    expect(plain.log.some((l) => l.startsWith('note '))).toBe(false)
    const cancelled = world({ answer: 'cancel', reads: [{ ...file('Bride'), flatDepth: 2 }] })
    await makeProjectRoutes(cancelled.deps).openFromFile('/projects/Bride.forge')
    expect(cancelled.log.some((l) => l.startsWith('note '))).toBe(false)
  })

  it('Recover never says it', async () => {
    const { deps, log } = world({ dirty: false, recovered: { ...file('Recovered'), flatDepth: 2 } })
    expect(await makeProjectRoutes(deps).recover('/autosave/p-2.forge.json')).toBe(true)
    expect(log.some((l) => l.startsWith('note '))).toBe(false)
  })
})

describe('the recovery bar’s Discard', () => {
  it('deletes the offered autosave copy of another project', () => {
    expect(discardedAutosave('p-old', 'p-open')).toBe('p-old')
    expect(discardedAutosave('p-old', undefined)).toBe('p-old')
    expect(discardedAutosave('p-old', null)).toBe('p-old')
  })

  it('never deletes the copy of the project open in the window now: it is this session’s own crash copy', () => {
    expect(discardedAutosave('p-open', 'p-open')).toBeNull()
  })

  it('deletes nothing for an offer with no project id', () => {
    expect(discardedAutosave(null, 'p-open')).toBeNull()
    expect(discardedAutosave('', undefined)).toBeNull()
  })
})

/*
 * Save, Save As, the save before leaving and Best clips' save (fine-tuning
 * Round 10, 10.2): work that lands while the Save dialog is up or the file is
 * being written goes into the file too, by one more write with no dialog, and
 * whatever still is not in it stays marked unsaved with its autosave kept.
 */
describe('saveOpenProject', () => {
  interface Desk {
    deps: SaveDeps
    log: string[]
    /** What each write was handed: the project's name, the path and whether the dialog was asked for. */
    writes: [string, string | null, boolean][]
    state: { project: ReturnType<typeof emptyProject>; projectPath: string | null; dirty: boolean; generation: number }
    /** What happens while a write (counted from 1) waits. */
    during: (n: number) => void
    answer: string | null
  }
  function desk(over: Partial<Pick<Desk, 'during' | 'answer'>> = {}): Desk {
    const d: Desk = {
      log: [],
      writes: [],
      state: { project: emptyProject('one'), projectPath: null, dirty: true, generation: 1 },
      during: () => undefined,
      answer: '/p/one.forge',
      ...over,
      deps: {
        current: () => ({ ...d.state, decisions: [] }),
        saveProject: async (project, path, _decisions, forceDialog) => {
          d.writes.push([project.name, path, forceDialog])
          d.during(d.writes.length)
          return d.answer
        },
        // As the store's: clean only when the project written is still the one open.
        markSaved: (path, saved) => {
          d.log.push(`marked ${saved.name}`)
          d.state = { ...d.state, projectPath: path, dirty: d.state.project !== saved }
        },
        rememberRecent: (path) => {
          d.log.push(`recent ${path}`)
        },
        clearAutosave: async () => {
          d.log.push('autosave cleared')
        }
      }
    }
    return d
  }
  const land = (d: Desk, name: string): void => {
    d.state = { ...d.state, project: { ...d.state.project, name }, dirty: true }
  }

  it('an ordinary save is one write, one recent file and the autosave gone', async () => {
    const d = desk()
    expect(await saveOpenProject(d.deps)).toBe('saved')
    expect(d.writes).toEqual([['one', null, false]])
    expect(d.log).toEqual(['recent /p/one.forge', 'marked one', 'autosave cleared'])
  })

  it('Save As asks its dialog once; work that landed under it is written to the chosen file with no second dialog', async () => {
    const d = desk({ during: (n) => n === 1 && land(d, 'one, transcribed') })
    expect(await saveOpenProject(d.deps, true)).toBe('saved')
    expect(d.writes).toEqual([['one', null, true], ['one, transcribed', '/p/one.forge', false]])
    expect(d.state.dirty).toBe(false)
    expect(d.log).toEqual(['recent /p/one.forge', 'marked one', 'marked one, transcribed', 'autosave cleared'])
  })

  it('work landing in both writes: never a third, the project keeps its changes and its autosave', async () => {
    const d = desk({ during: (n) => land(d, `landing ${n}`) })
    expect(await saveOpenProject(d.deps)).toBe('changed')
    expect(d.writes).toHaveLength(2)
    expect(d.state).toMatchObject({ dirty: true, projectPath: '/p/one.forge' })
    expect(d.log).not.toContain('autosave cleared')
  })

  it('a cancelled dialog marks, remembers and clears nothing', async () => {
    const d = desk({ answer: null, during: (n) => n === 1 && land(d, 'landed') })
    expect(await saveOpenProject(d.deps)).toBe('cancelled')
    expect(d.writes).toHaveLength(1)
    expect(d.log).toEqual([])
    expect(d.state).toMatchObject({ dirty: true, projectPath: null })
  })

  it('a project opened during the write is never named after the first one’s file, nor written over it; one with changes is not called saved', async () => {
    for (const dirty of [false, true]) {
      const d = desk({ during: () => (d.state = { project: emptyProject('two'), projectPath: '/p/two.forge', dirty, generation: 2 }) })
      expect(await saveOpenProject(d.deps), String(dirty)).toBe(dirty ? 'changed' : 'saved')
      expect(d.writes).toHaveLength(1)
      expect(d.state.projectPath).toBe('/p/two.forge')
      expect(d.log).toEqual(['recent /p/one.forge'])
    }
  })

  it('a write that fails is the caller’s to say, and marks nothing', async () => {
    const d = desk({
      during: () => {
        throw new Error('the disk is full')
      }
    })
    await expect(saveOpenProject(d.deps)).rejects.toThrow('the disk is full')
    expect(d.log).toEqual([])
    expect(d.state.dirty).toBe(true)
  })
})
