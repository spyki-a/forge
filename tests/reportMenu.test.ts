import { describe, expect, it, vi } from 'vitest'

/*
 * The Help menu with Report a Problem… (src/main/menu.ts): the item sends the
 * page its command and nothing else (main does not open a link or send
 * anything for it); Show Logs and Report an Issue are still there, the last
 * still opening only the fixed issues address. Menu.buildFromTemplate is
 * stood in by the template itself, so the items are read as written.
 */

const electron = vi.hoisted(() => ({ opened: [] as string[] }))

vi.mock('electron', () => ({
  app: { getName: () => 'Forge' },
  Menu: { buildFromTemplate: (template: unknown) => template, setApplicationMenu: () => undefined },
  shell: {
    openExternal: async (url: string) => void electron.opened.push(url),
    showItemInFolder: () => undefined
  }
}))

type Item = { label?: string; click?: () => void; submenu?: Item[]; role?: string; type?: string }

describe('Help', () => {
  it('has Report a Problem…, which sends the page its command and opens nothing', async () => {
    const { buildMenu, EMPTY_MENU_STATE } = await import('../src/main/menu')
    const sent: unknown[] = []
    const window = { webContents: { send: (...args: unknown[]) => void sent.push(args) } }
    const template = buildMenu(window as never, EMPTY_MENU_STATE) as unknown as Item[]
    const help = template.find((item) => item.label === 'Help')!.submenu!
    // Membership: the three of the Help menu this touches (a later item must not fail this), Report a Problem… once.
    expect(help.map((i) => i.label)).toEqual(expect.arrayContaining(['Show Logs', 'Report a Problem…', 'Report an Issue']))
    expect(help.filter((i) => i.label === 'Report a Problem…')).toHaveLength(1)
    help.find((i) => i.label === 'Report a Problem…')!.click!()
    expect(sent).toEqual([['menu:command', 'report']])
    expect(electron.opened).toEqual([])
    // The issues page is still one press away, at its fixed address.
    help.find((i) => i.label === 'Report an Issue')!.click!()
    expect(electron.opened).toEqual(['https://github.com/spyki-a/forge/issues'])
  })

  it("the page opens the card on that command, as it opens the shortcuts card", async () => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const app = readFileSync(join(__dirname, '..', 'src', 'renderer', 'src', 'App.tsx'), 'utf8')
    expect([...app.matchAll(/case 'report': setReportOpen\(true\); break/g)]).toHaveLength(1)
    expect([...app.matchAll(/\{reportOpen && <ReportProblem onClose=\{\(\) => setReportOpen\(false\)\} \/>\}/g)]).toHaveLength(1)
  })
})
