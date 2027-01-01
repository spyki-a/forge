import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { CONTACT_COPIED, CONTACT_COPY_IT, CONTACT_NOT_COPIED } from '@shared/contact'
import { linkToOpen } from '@shared/windowGuard'
import { cardPage } from './cardPage'
import { fire, mountTree, wordsOf, type El, type Mounted } from './cardRunner'

/*
 * The contact card (components/settings/ContactCard.tsx): the address, Write
 * through the window guard, and Copy through main. Where it stands is
 * settingsWindow.test.tsx's; the guard's rule is tests/windowGuard.test.ts's,
 * and that main copies its own words tests/reportIpc.test.ts's.
 */

vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))

const { ContactCard } = await import('../../src/renderer/src/components/settings/ContactCard')

let page = cardPage()
let copyContact: (...args: unknown[]) => unknown
let logged: unknown[][]

beforeEach(() => {
  vi.useFakeTimers()
  page = cardPage()
  copyContact = vi.fn(async () => undefined)
  logged = []
  vi.spyOn(console, 'error').mockImplementation((...args) => void logged.push(args))
  vi.stubGlobal('window', { ...page.window, forge: { copyContact: (...args: unknown[]) => copyContact(...args) } })
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const one = (m: Mounted, attribute: string): El => {
  m.render()
  const found = m.all().filter((el) => attribute in el.props)
  expect(found, attribute).toHaveLength(1)
  return found[0]
}
const says = (m: Mounted): string => wordsOf(one(m, 'data-contact-copy'))
/** A press as the browser sends it: only when nothing on the window dropped it first. */
const tap = async (m: Mounted, attribute: string, detail = 1): Promise<void> => {
  if (page.press(detail)) fire(m, one(m, attribute), 'onClick', { detail })
  await vi.advanceTimersByTimeAsync(0)
}

describe('the contact card', () => {
  it('has the address as text that can be selected, and Write is a link the window guard opens', () => {
    const m = mountTree(createElement(ContactCard))
    const address = one(m, 'data-contact-address')
    expect([wordsOf(address), String(address.props.className).split(' ').includes('select-text')]).toEqual(['hello@3dit.meme', true])
    const write = one(m, 'data-contact-write')
    // Without a target it would be a navigation, which the guard refuses.
    expect([write.type, wordsOf(write), write.props.target]).toEqual(['a', 'Write', '_blank'])
    expect(linkToOpen(String(write.props.href))).toBe('mailto:hello@3dit.meme')
  })

  it('Copy asks main, handing it nothing, and says Copied for a moment', async () => {
    const m = mountTree(createElement(ContactCard))
    expect(says(m)).toBe(CONTACT_COPY_IT)
    await tap(m, 'data-contact-copy')
    expect(copyContact).toHaveBeenCalledTimes(1)
    expect(copyContact).toHaveBeenCalledWith()
    expect(says(m)).toBe(CONTACT_COPIED)
    await vi.advanceTimersByTimeAsync(1000)
    // Pressed again, the moment begins again.
    await tap(m, 'data-contact-copy')
    await vi.advanceTimersByTimeAsync(1500)
    expect(says(m)).toBe(CONTACT_COPIED)
    await vi.advanceTimersByTimeAsync(1000)
    expect(says(m)).toBe(CONTACT_COPY_IT)
  })

  it.each([
    ['main refuses', async () => Promise.reject(new Error('the clipboard is not there'))],
    ['the bridge did not load, and throws at once', () => { throw new Error('no bridge') }]
  ])('a copy that failed says so, with what to do, and never Copied: %s', async (_what, fails) => {
    copyContact = vi.fn(fails)
    const m = mountTree(createElement(ContactCard))
    await tap(m, 'data-contact-copy')
    expect([says(m), wordsOf(one(m, 'data-contact-failed'))]).toEqual([CONTACT_COPY_IT, CONTACT_NOT_COPIED])
    expect(logged).toHaveLength(1)
    // The next one that works takes the sentence away.
    copyContact = vi.fn(async () => undefined)
    await tap(m, 'data-contact-copy')
    m.render()
    expect([says(m), m.all().filter((el) => 'data-contact-failed' in el.props)]).toEqual([CONTACT_COPIED, []])
  })

  it('two presses in one double-click are one: one copy, and one letter', async () => {
    const m = mountTree(createElement(ContactCard))
    await tap(m, 'data-contact-copy')
    await tap(m, 'data-contact-copy', 2)
    expect(copyContact).toHaveBeenCalledTimes(1)
    page.press(1)
    await tap(m, 'data-contact-write')
    expect(page.press(2)).toBe(false)
  })
})
