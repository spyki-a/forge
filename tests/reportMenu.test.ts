import { describe, expect, it, vi } from 'vitest'

/*
 * The Help menu with Report a Problem… (src/main/menu.ts): the item sends the
 * page its command and nothing else (main does not open a link or send
 * anything for it). Since the owner's answer of 2026-12-08 it is Help's ONE
 * report item: "Report an Issue" is gone, its link is inside the card
 * (ReportProblem.tsx), and no Help item makes main open a link. Membership,
 * not the whole list, so a later item (Set Up…) does not fail this.
 * Menu.buildFromTemplate is stood in by the template itself, so the items
 * are read as written.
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
    // Membership: the Help items this touches (a later item must not fail this), and ONE report item.
    expect(help.map((i) => i.label)).toEqual(expect.arrayContaining(['Keyboard Shortcuts', 'Show Logs', 'Report a Problem…']))
    expect(help.filter((i) => /report|issue/i.test(i.label ?? ''))).toHaveLength(1)
    expect(help.map((i) => i.label)).not.toContain('Report an Issue')
    help.find((i) => i.label === 'Report a Problem…')!.click!()
    expect(sent).toEqual([['menu:command', 'report']])
    // Every Help item pressed: main hands the system no link (the issues page is the card's, through the window guard).
    for (const item of help) item.click?.()
    expect(electron.opened).toEqual([])
  })

  it("the page opens the card on that command, as it opens the shortcuts card", async () => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const app = readFileSync(join(__dirname, '..', 'src', 'renderer', 'src', 'App.tsx'), 'utf8')
    expect([...app.matchAll(/case 'report': setReportOpen\(true\); break/g)]).toHaveLength(1)
    expect([...app.matchAll(/\{reportOpen && <ReportProblem onClose=\{\(\) => setReportOpen\(false\)\} \/>\}/g)]).toHaveLength(1)
  })
})
