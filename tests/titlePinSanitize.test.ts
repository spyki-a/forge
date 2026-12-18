import { describe, expect, it } from 'vitest'
import { deserializeProject, serializeProject, type ProjectFile } from '@shared/project'
import { richProject } from './fixtures/richProject'
import type { Project } from '@shared/timeline'

/*
 * Round 5 item 8, at the loader: a title's `pin` is a flag that is true or
 * absent (sanitize.ts `yes`), and a project without it, every project saved
 * before this round, comes back exactly as it went in.
 */

function fileOf(project: Project): ProjectFile {
  return JSON.parse(JSON.stringify(serializeProject(project, { appVersion: '0.1.0', now: new Date(0) })))
}

function withPin(pin: unknown): ProjectFile {
  const file = fileOf(richProject())
  const i = file.project.clips.findIndex((c) => c.title)
  ;(file.project.clips[i].title as Record<string, unknown>).pin = pin
  return file
}

const titleOf = (file: ProjectFile): Record<string, unknown> =>
  deserializeProject(file).project.clips.find((c) => c.title)!.title as unknown as Record<string, unknown>

describe('a title’s pin in a project file', () => {
  it('keeps pin: true', () => {
    expect(titleOf(withPin(true)).pin).toBe(true)
  })

  it('drops anything else, and keeps the rest of the title', () => {
    for (const bad of [false, 'true', 'yes', 'pin', 1, {}, null, ['x']]) {
      const title = titleOf(withPin(bad))
      expect('pin' in title, JSON.stringify(bad)).toBe(false)
      expect(title.template).toBe('titles/lower-third.svg')
    }
  })

  it('leaves a project without it as it was', () => {
    const file = fileOf(richProject())
    const i = file.project.clips.findIndex((c) => c.title)
    expect('pin' in file.project.clips[i].title!).toBe(false)
    expect(deserializeProject(file).project.clips[i]).toEqual(file.project.clips[i])
  })
})
