import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { EMPTY_MENU_STATE, editSubmenu, textContextMenu, viewSubmenu, type MenuCommand } from '../src/main/menu'
import { isTextEntry } from '../src/shared/textEntry'

/*
 * Cut, Copy, Paste and Select All in a text box (2026-11-25).
 *
 * The owner could not paste a link into the URL box: the Edit menu sent every
 * Cmd+V to the timeline's clipboard, whatever had the keyboard, and there was
 * no right-click menu for text at all. These hold the three parts of the fix:
 * what counts as a text box, the Edit menu's two meanings, and the right-click
 * menu.
 */

/** A `send` that records what a click would send, so a role (which sends nothing) can be told from an item. */
function spy(): { send: (command: MenuCommand) => () => void; sent: MenuCommand[] } {
  const sent: MenuCommand[] = []
  return { send: (command) => () => void sent.push(command), sent }
}

type Item = { role?: string; label?: string; accelerator?: string; enabled?: boolean; click?: () => void; type?: string }

/** Every way an item could claim a key: its own accelerator, or a role's built-in one. */
const claims = (items: Item[], accelerator: string): Item[] => items.filter((i) => i.accelerator === accelerator)

describe('what counts as a text box', () => {
  it('counts the boxes text is typed into', () => {
    expect(isTextEntry({ tagName: 'INPUT', type: 'text' })).toBe(true)
    expect(isTextEntry({ tagName: 'INPUT', type: 'url' })).toBe(true)
    expect(isTextEntry({ tagName: 'INPUT', type: 'search' })).toBe(true)
    expect(isTextEntry({ tagName: 'INPUT', type: 'number' })).toBe(true)
    // An <input> with no type attribute is a text box: its `type` reads 'text', and a bare object's is absent.
    expect(isTextEntry({ tagName: 'INPUT' })).toBe(true)
    expect(isTextEntry({ tagName: 'input', type: 'TEXT' })).toBe(true)
    expect(isTextEntry({ tagName: 'TEXTAREA' })).toBe(true)
    expect(isTextEntry({ tagName: 'DIV', isContentEditable: true })).toBe(true)
    // Read-only still has text to copy and select.
    expect(isTextEntry({ tagName: 'INPUT', type: 'text', readOnly: true })).toBe(true)
  })

  it('does not count the inputs that take no text, so Copy on a focused slider still copies the clip', () => {
    for (const type of ['checkbox', 'radio', 'range', 'color', 'file', 'button', 'submit']) {
      expect(isTextEntry({ tagName: 'INPUT', type }), type).toBe(false)
    }
    expect(isTextEntry({ tagName: 'SELECT' })).toBe(false)
    expect(isTextEntry({ tagName: 'BUTTON' })).toBe(false)
    expect(isTextEntry({ tagName: 'DIV' })).toBe(false)
    expect(isTextEntry({ tagName: 'BODY' })).toBe(false)
  })

  it('does not count a disabled box, and takes anything without throwing', () => {
    expect(isTextEntry({ tagName: 'INPUT', type: 'text', disabled: true })).toBe(false)
    expect(isTextEntry({ tagName: 'TEXTAREA', disabled: true })).toBe(false)
    expect(isTextEntry(null)).toBe(false)
    expect(isTextEntry(undefined)).toBe(false)
    expect(isTextEntry('INPUT')).toBe(false)
    expect(isTextEntry({})).toBe(false)
  })
})

describe('the Edit menu, with the keyboard in a text box', () => {
  it('gives Cut, Copy, Paste, Delete and Select All to the text, by role, and sends the timeline nothing', () => {
    const { send, sent } = spy()
    const items = editSubmenu({ ...EMPTY_MENU_STATE, textFocus: true, hasSelection: true }, send) as Item[]
    for (const role of ['cut', 'copy', 'paste', 'delete', 'selectAll']) {
      const mine = items.filter((i) => i.role === role)
      expect(mine, role).toHaveLength(1)
      // A role with a click of its own would send the timeline its command as well.
      expect(mine[0].click, role).toBeUndefined()
    }
    // No plain item is left holding one of the text's keys: it would take the key before the role.
    for (const key of ['CmdOrCtrl+X', 'CmdOrCtrl+C', 'CmdOrCtrl+V', 'CmdOrCtrl+A', 'Delete']) {
      expect(claims(items, key), key).toEqual([])
    }
    // Whatever is clicked, no clip is cut, copied, pasted, deleted or selected.
    for (const i of items) if (i.label !== 'Undo' && i.label !== 'Redo' && i.label !== 'Duplicate') i.click?.()
    expect(sent).toEqual([])
  })

  it('gives Undo and Redo to the text, by role, with no click: Cmd+Z takes back the typing, not a timeline edit', () => {
    // Round 3, item 7. They used to stay the project's here; the timeline's presses now give a box's focus up.
    const { send, sent } = spy()
    const items = editSubmenu({ ...EMPTY_MENU_STATE, textFocus: true, canUndo: true, canRedo: true }, send) as Item[]
    const undo = items.filter((i) => i.role === 'undo')
    const redo = items.filter((i) => i.role === 'redo')
    expect(undo).toHaveLength(1)
    expect(redo).toHaveLength(1)
    // Exactly the role: the undo role's own key, and redo's named, so Ctrl+Shift+Z redoes text on Windows too.
    expect(undo[0]).toEqual({ role: 'undo' })
    expect(redo[0]).toEqual({ role: 'redo', accelerator: 'CmdOrCtrl+Shift+Z' })
    // No plain item keeps the project's Undo or Redo key, and nothing sends the store either.
    expect(items.filter((i) => i.role === undefined && (i.accelerator === 'CmdOrCtrl+Z' || i.accelerator === 'CmdOrCtrl+Shift+Z'))).toEqual([])
    for (const i of items) if (i.label !== 'Duplicate') i.click?.()
    expect(sent).toEqual([])
  })

  it('keeps Duplicate’s click and takes away its key, so Cmd+D while typing duplicates no clip', () => {
    const { send, sent } = spy()
    const items = editSubmenu({ ...EMPTY_MENU_STATE, textFocus: true, hasSelection: true }, send) as Item[]
    const duplicate = items.filter((i) => i.label === 'Duplicate')
    expect(duplicate).toHaveLength(1)
    expect(duplicate[0].accelerator).toBeUndefined()
    expect(claims(items, 'CmdOrCtrl+D')).toEqual([])
    duplicate[0].click?.()
    expect(sent).toEqual(['duplicate'])
  })
})

describe('the Edit menu, with the keyboard on the timeline', () => {
  it('sends Cut, Copy, Paste, Delete and Select All to the store, and uses no text role', () => {
    const { send, sent } = spy()
    const items = editSubmenu({ ...EMPTY_MENU_STATE, hasSelection: true }, send) as Item[]
    expect(items.some((i) => i.role !== undefined)).toBe(false)
    const press = (key: string): void => {
      const mine = claims(items, key)
      expect(mine, key).toHaveLength(1)
      mine[0].click?.()
    }
    press('CmdOrCtrl+X')
    press('CmdOrCtrl+C')
    press('CmdOrCtrl+V')
    press('Delete')
    press('CmdOrCtrl+A')
    expect(sent).toEqual(['cut', 'copy', 'paste', 'delete', 'selectAll'])
  })

  it('sends Undo, Redo and Duplicate to the store, on their keys', () => {
    const { send, sent } = spy()
    const items = editSubmenu({ ...EMPTY_MENU_STATE, hasSelection: true, canUndo: true, canRedo: true }, send) as Item[]
    for (const key of ['CmdOrCtrl+Z', 'CmdOrCtrl+Shift+Z', 'CmdOrCtrl+D']) {
      const mine = claims(items, key)
      expect(mine, key).toHaveLength(1)
      expect(mine[0].enabled, key).toBe(true)
      mine[0].click?.()
    }
    expect(sent).toEqual(['undo', 'redo', 'duplicate'])
  })

  it('greys Cut, Copy and Delete with nothing selected, and never Paste or Select All', () => {
    const items = editSubmenu(EMPTY_MENU_STATE, spy().send) as Item[]
    expect(claims(items, 'CmdOrCtrl+X')[0].enabled).toBe(false)
    expect(claims(items, 'CmdOrCtrl+C')[0].enabled).toBe(false)
    expect(claims(items, 'Delete')[0].enabled).toBe(false)
    expect(claims(items, 'CmdOrCtrl+V')[0].enabled).toBeUndefined()
    expect(claims(items, 'CmdOrCtrl+A')[0].enabled).toBeUndefined()
  })
})

describe('the page cancels the keys the menu also claims (Round 3, item 9)', () => {
  const app = readFileSync(resolve(__dirname, '../src/renderer/src/App.tsx'), 'utf8')

  /** Each page binding's text, from its key to the next binding (each key counted once). */
  function binding(key: string): string {
    const anchor = new RegExp(`\\n {6}${key.startsWith('$') ? `'${key.replace(/[$+/]/g, '\\$&')}'` : key}: `, 'g')
    const found = [...app.matchAll(anchor)]
    expect(found, key).toHaveLength(1)
    const start = found[0].index!
    const rest = app.slice(start + 1)
    const next = rest.search(/\n {6}(?:'[^']+'|[A-Za-z]+): |\n {4}\}/)
    return rest.slice(0, next)
  }

  it('every key of the Edit menu that the page also binds calls preventDefault there: copy, cut, paste and Delete too', () => {
    const items = editSubmenu({ ...EMPTY_MENU_STATE, hasSelection: true }, () => () => undefined) as { accelerator?: string }[]
    const keys = items
      .map((i) => i.accelerator)
      .filter((a): a is string => typeof a === 'string')
      .map((a) => a.replace(/^CmdOrCtrl\+/, '$mod+').replace(/\+([A-Z])$/, (_m, letter: string) => `+${letter.toLowerCase()}`))
    // Membership: the four this round cancelled, and the three that already were.
    for (const key of ['$mod+c', '$mod+x', '$mod+v', 'Delete', '$mod+z', '$mod+a', '$mod+d']) expect(keys).toContain(key)
    for (const key of keys) expect(binding(key), key).toContain('e.preventDefault()')
  })
})

describe('the View menu: Toggle Developer Tools in development only (Round 8, item 13)', () => {
  const devTools = (items: Item[]): Item[] => items.filter((i) => (i as { role?: string }).role === 'toggleDevTools')

  it('an installed app’s View menu has no developer tools; development keeps them, once', () => {
    expect(devTools(viewSubmenu(EMPTY_MENU_STATE, spy().send) as Item[])).toHaveLength(0)
    expect(devTools(viewSubmenu(EMPTY_MENU_STATE, spy().send, false) as Item[])).toHaveLength(0)
    expect(devTools(viewSubmenu(EMPTY_MENU_STATE, spy().send, true) as Item[])).toHaveLength(1)
    // Nothing else in the menu changes: full screen stays in both.
    for (const developer of [false, true]) {
      const items = viewSubmenu(EMPTY_MENU_STATE, spy().send, developer) as Item[]
      expect(items.filter((i) => (i as { role?: string }).role === 'togglefullscreen')).toHaveLength(1)
    }
  })
})

describe('the View menu: Zoom to Fit is a capital Z, so a text box takes its key', () => {
  it('with the keyboard in a text box, Zoom to Fit has no key, and its click still fits', () => {
    const { send, sent } = spy()
    const items = viewSubmenu({ ...EMPTY_MENU_STATE, textFocus: true }, send) as Item[]
    const fit = items.filter((i) => i.label === 'Zoom to Fit')
    expect(fit).toHaveLength(1)
    expect(fit[0].accelerator).toBeUndefined()
    expect(claims(items, 'Shift+Z')).toEqual([])
    fit[0].click?.()
    expect(sent).toEqual(['zoomFit'])
  })

  it('on the timeline, Zoom to Fit is Shift+Z, exactly', () => {
    const { send, sent } = spy()
    const items = viewSubmenu(EMPTY_MENU_STATE, send) as Item[]
    const fit = claims(items, 'Shift+Z')
    expect(fit).toHaveLength(1)
    expect(fit[0].label).toBe('Zoom to Fit')
    fit[0].click?.()
    expect(sent).toEqual(['zoomFit'])
    // Zoom In and Out keep their keys in both states.
    for (const textFocus of [false, true]) {
      const view = viewSubmenu({ ...EMPTY_MENU_STATE, textFocus }, spy().send) as Item[]
      expect(claims(view, 'CmdOrCtrl+=')).toHaveLength(1)
      expect(claims(view, 'CmdOrCtrl+-')).toHaveLength(1)
    }
  })

  it('buildMenu takes its View menu from viewSubmenu, with the developer items only when the app is not packaged', () => {
    const menu = readFileSync(resolve(__dirname, '../src/main/menu.ts'), 'utf8')
    // Round 8, item 13: the call gained its third argument, the app's own "not packaged".
    expect([...menu.matchAll(/viewSubmenu\(state, send, !app\.isPackaged\)/g)]).toHaveLength(1)
    expect([...menu.matchAll(/viewSubmenu\(/g)]).toHaveLength(2)
    expect(menu).toContain("{ label: 'View', submenu: viewSubmenu(state, send, !app.isPackaged) },")
    expect([...menu.matchAll(/label: 'Zoom to Fit'/g)]).toHaveLength(2)
  })
})

describe('the right-click menu for text', () => {
  const flags = { canCut: true, canCopy: true, canPaste: true, canSelectAll: true }

  it('offers Cut, Copy, Paste and Select All in a text box, each enabled as the box says', () => {
    const items = textContextMenu({ isEditable: true, selectionText: '', editFlags: { ...flags, canCut: false, canCopy: false } }) as Item[]
    const roles = items.filter((i) => i.role).map((i) => [i.role, i.enabled])
    expect(roles).toEqual([
      ['cut', false],
      ['copy', false],
      ['paste', true],
      ['selectAll', true]
    ])
  })

  it('offers Copy alone on selected text that is not in a box', () => {
    const items = textContextMenu({ isEditable: false, selectionText: 'a line of a note', editFlags: flags }) as Item[]
    expect(items.map((i) => i.role)).toEqual(['copy'])
  })

  it('shows nothing anywhere else, so the page’s own menus are the only ones there', () => {
    expect(textContextMenu({ isEditable: false, selectionText: '', editFlags: flags })).toBeNull()
    expect(textContextMenu({ isEditable: false, selectionText: '  \n ', editFlags: flags })).toBeNull()
  })
})
