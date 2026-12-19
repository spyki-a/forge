import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { ReactElement } from 'react'

/*
 * The Server boxes in Settings save when they are LEFT, never per keystroke
 * (security review B7).
 *
 * Before, each letter typed into the hosted server's address was saved, and
 * each save asked that half-typed address for its models with the saved key:
 * 'h', 'ht', 'api.example.co'. What reaches main is `onSave`, so the attack
 * is answered here: typing a whole address calls it NOTHING, and leaving the
 * box (blur, Enter, or the panel closing under it) calls it once with what
 * was typed. Main's half, that even a saved wrong address gets no key, is
 * tests/directorMain.test.ts.
 *
 * There is no DOM in this suite, so React's three hooks are stood in by a
 * small runtime that keeps state between "renders" (calls of the component),
 * and the input's own handlers are called as React would on each event.
 */

const hooks = vi.hoisted(() => ({
  states: [] as unknown[],
  refs: [] as { current: unknown }[],
  effects: [] as { fn: () => unknown; deps: unknown[] | undefined; key: number }[],
  cleanups: new Map<number, () => void>(),
  lastDeps: new Map<number, unknown[] | undefined>(),
  s: 0,
  r: 0,
  e: 0
}))

vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>()
  const useState = (init: unknown): [unknown, (v: unknown) => void] => {
    const i = hooks.s++
    if (!(i in hooks.states)) hooks.states[i] = init
    return [hooks.states[i], (v) => (hooks.states[i] = v)]
  }
  const useRef = (init: unknown): { current: unknown } => {
    const i = hooks.r++
    hooks.refs[i] ??= { current: init }
    return hooks.refs[i]
  }
  const useEffect = (fn: () => unknown, deps?: unknown[]): void => {
    hooks.effects.push({ fn, deps, key: hooks.e++ })
  }
  return { ...real, default: { ...real, useState, useRef, useEffect }, useState, useRef, useEffect }
})

vi.mock('../../src/renderer/src/store', () => ({ useEditor: () => undefined }))

const { AddressBox } = await import('../../src/renderer/src/components/SettingsPanel')

interface InputProps {
  value: string
  onChange: (e: { target: { value: string } }) => void
  onBlur: () => void
  onKeyDown: (e: { key: string }) => void
}

/** One render: the hooks in call order, then the effects whose deps changed, as React runs them. */
function render(props: { value: string; onSave: (a: string) => void }): InputProps {
  hooks.s = 0
  hooks.r = 0
  hooks.e = 0
  hooks.effects = []
  const element = AddressBox(props) as ReactElement<InputProps>
  for (const { fn, deps, key } of hooks.effects) {
    const before = hooks.lastDeps.get(key)
    const changed = !hooks.lastDeps.has(key) || deps === undefined || deps.some((d, i) => d !== before?.[i])
    if (!changed) continue
    hooks.cleanups.get(key)?.()
    const cleanup = fn()
    if (typeof cleanup === 'function') hooks.cleanups.set(key, cleanup as () => void)
    hooks.lastDeps.set(key, deps)
  }
  return element.props
}

const unmount = (): void => {
  for (const cleanup of hooks.cleanups.values()) cleanup()
  hooks.cleanups.clear()
}

/** Types `text` one letter at a time, rendering after each, as the person does. */
function type(saved: string, text: string, onSave: (a: string) => void): InputProps {
  let box = render({ value: saved, onSave })
  for (let i = 1; i <= text.length; i++) {
    box.onChange({ target: { value: text.slice(0, i) } })
    box = render({ value: saved, onSave })
    expect(box.value).toBe(text.slice(0, i))
  }
  return box
}

beforeEach(() => {
  hooks.states = []
  hooks.refs = []
  hooks.cleanups = new Map()
  hooks.lastDeps = new Map()
})

describe('a Server box', () => {
  it('saves nothing while an address is typed, letter by letter', () => {
    const onSave = vi.fn()
    type('https://api.example.com/v1', 'https://api.example.co', onSave)
    expect(onSave).not.toHaveBeenCalled()
  })

  it('saves the address once when the box is left', () => {
    const onSave = vi.fn()
    const box = type('', 'https://api.example.com/v1', onSave)
    box.onBlur()
    expect(onSave.mock.calls).toEqual([['https://api.example.com/v1']])
    // Leaving again with nothing changed saves nothing more.
    render({ value: 'https://api.example.com/v1', onSave }).onBlur()
    expect(onSave).toHaveBeenCalledTimes(1)
  })

  it('saves on Enter, and not on any other key', () => {
    const onSave = vi.fn()
    const box = type('', 'localhost:1234/v1', onSave)
    for (const key of ['a', 'Tab', 'Escape', 'Backspace']) box.onKeyDown({ key })
    expect(onSave).not.toHaveBeenCalled()
    box.onKeyDown({ key: 'Enter' })
    expect(onSave.mock.calls).toEqual([['localhost:1234/v1']])
  })

  it('saves what was typed when the panel closes under it, once', () => {
    const onSave = vi.fn()
    type('', 'https://api.example.com/v1', onSave)
    unmount()
    expect(onSave.mock.calls).toEqual([['https://api.example.com/v1']])
  })

  it('saves nothing when it closes untouched', () => {
    const onSave = vi.fn()
    render({ value: 'http://127.0.0.1:1234/v1', onSave })
    unmount()
    expect(onSave).not.toHaveBeenCalled()
  })

  it('shows a new address from the store while it is not being typed in', () => {
    const onSave = vi.fn()
    render({ value: 'http://127.0.0.1:1234/v1', onSave })
    render({ value: 'https://api.example.com/v1', onSave })
    expect(render({ value: 'https://api.example.com/v1', onSave }).value).toBe('https://api.example.com/v1')
    expect(onSave).not.toHaveBeenCalled()
  })

  it('is what both Server boxes in the panel are, and the typed Model box (fine-tuning Round 7, item 14)', () => {
    const panel = readFileSync(resolve(__dirname, '../../src/renderer/src/components/SettingsPanel.tsx'), 'utf8')
    expect([...panel.matchAll(/<AddressBox\b/g)]).toHaveLength(3)
    expect([...panel.matchAll(/baseUrl: e\.target\.value/g)]).toHaveLength(0)
    // The third is the model picker's free-text branch: a typed model is saved once, when left, never per letter.
    const picker = panel.slice(panel.indexOf('const modelPicker = ('), panel.indexOf('<select', panel.indexOf('const modelPicker = (')))
    expect([...picker.matchAll(/<AddressBox\b/g)]).toHaveLength(1)
    expect(picker).toContain('onSave={(model) => void setProvider({ [id]: { model } } as Parameters<typeof setProvider>[0])}')
    expect([...panel.matchAll(/model: e\.target\.value/g)]).toHaveLength(1) // the <select>'s, one change one choice
  })
})
