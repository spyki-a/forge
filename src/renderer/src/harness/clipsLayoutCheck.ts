/**
 * Best clips' two parts measured where they are now, on the page (the clip
 * maker's layout, piece 2): what jsdom cannot say about widths.
 *
 *   window.__forgeClipsLayout()   → { ok, left, tab, problems }
 *
 * It changes nothing: the session stands the state up (a link with words in
 * the URL tile, Analyse pressed, the panel open on Clips), sets the widths it
 * wants to look at — the left column at its 240 px floor, the panel at its
 * 280 px floor, then wide — and reads this back each time.
 *
 * - LEFT: the whole URL tile (`[data-url-tile]`: its rows, and Best clips'
 *   heading with the Clips toggle and its one row of choices ending in
 *   Analyse). Nothing in it reaches
 *   past the tile's right edge, and the Shelf's panel does not scroll
 *   sideways. Shown whenever the URL tile is open; the session puts a link in
 *   the box to see Best clips' parts in it.
 * - ROW (lane 2; lane 3 added Captions, lane 4 Music and Transitions): Best
 *   clips' row of choices in the URL tile — How many, Duration, Size,
 *   Captions, Music, Transitions, then Analyse — each
 *   chip's width and the line it sits on (`lines`, how many lines the row
 *   wraps to), whether Analyse is the last thing on the last line, and, with
 *   a chip's list unfolded, whether the list sits under the whole row (below
 *   every chip and Analyse), in the flow. A chip wider than the row, Analyse
 *   not last, an open list not under the row, the Captions chip missing or
 *   not after Size, the Music chip missing or not after Captions, or the
 *   Transitions chip missing or not after Music is a problem (membership and
 *   order of these, not the whole row: lane 5 may add chips before Analyse).
 *   The Music and Transitions chips are on / off chips, counted like any
 *   other by their `[data-fold-down]` box's button, whatever they read (and
 *   greyed, as Transitions is for a link).
 * - TAB: the fold-out's Clips tab. Nothing in it reaches past the tab's right
 *   edge, the tab does not scroll sideways, no card title is cut, and every
 *   card is at least 15rem (240 px) wide, or as wide as the tab when the tab
 *   is narrower; `perRow` says how many cards sit on the first row.
 *
 * WHEN ALL IS WELL: `ok: true`, `problems: []`; `row.analyseLast` true, and
 * `row.listUnder` true or null (no list open); at the 240 px column (the row
 * 216 px wide) `row.lines` 4 to 6 (RECKONED from the classes, 11 px text
 * and px-2 chips, NOT measured: How many alone on line 1, since How many and
 * Duration together come to the row's width; Duration and Size on line 2;
 * then Captions, about 120 to 130 px reading "Captions · One look" or
 * "· Smart 2", and "Music · Off", about 85 px, come to about 205 to 215 px
 * with the gap, so they may share line 3 or not, by the caption choice;
 * "Transitions · Off" (its longest reading) is about 115 to 120 px, so it
 * sits beside "Music · Off" or beside Analyse, about 60 px, but not beside a
 * song's name cut to 14 characters (`chipName`, about 140 to 150 px), and
 * Analyse may take a line alone, as with the spinner while it runs: the
 * session reads `row.chips`' lines at One look and at Smart 2, with Music
 * Off and with a song, and records what it measures). `lines` is not
 * asserted: membership and order are (Music after Captions, Transitions
 * after Music, Analyse last) and that no chip passes the column; at a 280 px panel `perRow` 1,
 * and at a panel of 520 px or more `perRow` 2 or more (when there are two or
 * more cards). A part that is not on screen is reported as null, and is a
 * problem only for the part the session asked to see (both, by default).
 */

export interface ClipsLayout {
  ok: boolean
  left: { width: number; sideways: boolean; past: string[] } | null
  row: { width: number; lines: number; chips: { name: string; width: number; line: number }[]; analyseLast: boolean; listUnder: boolean | null } | null
  tab: { width: number; sideways: boolean; past: string[]; cards: number[]; perRow: number; titlesCut: number } | null
  problems: string[]
}

/** 15rem, the grid's floor for a card (tools/BestClips.tsx). */
const CARD_MIN = 240

const round = (n: number): number => Math.round(n * 10) / 10

/** A short name for an element in a report: its tag, its data- attributes. */
function nameOf(el: Element): string {
  const data = [...el.attributes].filter((a) => a.name.startsWith('data-')).map((a) => `${a.name}${a.value ? `=${a.value}` : ''}`)
  const text = (el.textContent ?? '').trim().slice(0, 24)
  return `${el.tagName.toLowerCase()}${data.length ? `[${data.join(' ')}]` : ''}${text ? ` "${text}"` : ''}`
}

/** Every element inside `root` whose box reaches past `root`'s right edge (half a pixel of rounding allowed). */
function pastRight(root: Element): string[] {
  const edge = root.getBoundingClientRect().right + 0.5
  const out: string[] = []
  for (const el of root.querySelectorAll('*')) {
    const box = el.getBoundingClientRect()
    if (box.width > 0 && box.right > edge) out.push(`${nameOf(el)} by ${round(box.right - edge + 0.5)} px`)
  }
  return out
}

export function measureClipsLayout(want: { left?: boolean; tab?: boolean } = {}): ClipsLayout {
  const problems: string[] = []
  const wantLeft = want.left ?? true
  const wantTab = want.tab ?? true

  let left: ClipsLayout['left'] = null
  const section = document.querySelector('[data-shelf-tool="url"] [data-shelf-panel] [data-url-tile]')
  if (section) {
    const shelf = section.closest('[data-shelf-panel]') as HTMLElement
    left = { width: round(section.getBoundingClientRect().width), sideways: shelf.scrollWidth > shelf.clientWidth + 1, past: pastRight(section) }
    if (left.sideways) problems.push(`the URL tile scrolls sideways (${shelf.scrollWidth} in ${shelf.clientWidth})`)
    for (const p of left.past) problems.push(`left: ${p}`)
  } else if (wantLeft) problems.push('no URL tile on screen (open the URL tile, with a link in the box)')

  let row: ClipsLayout['row'] = null
  const rowEl = section?.querySelector('[data-best-row]') ?? null
  if (rowEl) {
    const rowBox = rowEl.getBoundingClientRect()
    const chipEls = [...rowEl.querySelectorAll<HTMLElement>(':scope > [data-fold-down] > button[aria-expanded]')]
    const analyse = rowEl.querySelector<HTMLElement>(':scope > button[data-best-analyse]')
    const items = [...chipEls, ...(analyse ? [analyse] : [])].map((el) => ({ el, box: el.getBoundingClientRect() }))
    const tops: number[] = []
    for (const { box } of items) if (!tops.some((t) => Math.abs(t - box.top) < 2)) tops.push(box.top)
    tops.sort((a, b) => a - b)
    const lineOf = (top: number): number => tops.findIndex((t) => Math.abs(t - top) < 2) + 1
    const chips = items.map(({ el, box }) => ({
      name: el.hasAttribute('data-best-analyse') ? 'Analyse' : (el.closest('[data-fold-down]')?.getAttribute('data-fold-down') ?? '?'),
      width: round(box.width),
      line: lineOf(box.top)
    }))
    const last = items[items.length - 1]
    const analyseLast =
      analyse !== null &&
      last?.el === analyse &&
      lineOf(last.box.top) === tops.length &&
      items.every(({ box }) => lineOf(box.top) !== tops.length || box.right <= last.box.right + 0.5)
    const list = rowEl.querySelector('[data-fold-down] > [role="group"]')
    const bottom = Math.max(...items.map(({ box }) => box.bottom))
    const listUnder = list ? list.getBoundingClientRect().top >= bottom - 0.5 : null
    row = { width: round(rowBox.width), lines: tops.length, chips, analyseLast, listUnder }
    for (const c of chips) if (c.width > row.width + 0.5) problems.push(`row: the ${c.name} chip is ${c.width} px, wider than the row's ${row.width}`)
    const at = (name: string): number => chips.findIndex((c) => c.name === name)
    if (at('best-captions') < 0) problems.push('row: no Captions chip')
    else if (at('best-captions') < at('best-size')) problems.push('row: the Captions chip is not after Size')
    if (at('best-music') < 0) problems.push('row: no Music chip')
    else if (at('best-music') < at('best-captions')) problems.push('row: the Music chip is not after Captions')
    if (at('best-transitions') < 0) problems.push('row: no Transitions chip')
    else if (at('best-transitions') < at('best-music')) problems.push('row: the Transitions chip is not after Music')
    if (!analyseLast) problems.push('row: Analyse is not the last thing on the row’s last line')
    if (listUnder === false) problems.push('row: an unfolded list is not under the whole row')
  } else if (wantLeft && section) problems.push('no Best clips row in the URL tile (a link in the box shows it)')

  let tab: ClipsLayout['tab'] = null
  const body = document.querySelector<HTMLElement>('[data-foldout-body="clips"]')
  const inner = body?.querySelector('[data-best-clips-tab]') ?? null
  if (body && inner) {
    const width = inner.getBoundingClientRect().width
    const cards = [...inner.querySelectorAll('li[data-best-card]')].map((li) => li.getBoundingClientRect())
    const top = cards.length > 0 ? cards[0].top : 0
    const titles = [...inner.querySelectorAll<HTMLElement>('[data-card-title]')]
    tab = {
      width: round(width),
      sideways: body.scrollWidth > body.clientWidth + 1,
      past: pastRight(inner),
      cards: cards.map((box) => round(box.width)),
      perRow: cards.filter((box) => Math.abs(box.top - top) < 1).length,
      titlesCut: titles.filter((t) => t.scrollWidth > t.clientWidth + 1 || t.scrollHeight > t.clientHeight + 1).length
    }
    if (tab.sideways) problems.push(`the Clips tab scrolls sideways (${body.scrollWidth} in ${body.clientWidth})`)
    for (const p of tab.past) problems.push(`tab: ${p}`)
    if (tab.titlesCut > 0) problems.push(`${tab.titlesCut} card titles are cut`)
    for (const w of tab.cards) if (w + 0.5 < Math.min(CARD_MIN, width)) problems.push(`a card is ${w} px wide, under ${Math.min(CARD_MIN, round(width))}`)
  } else if (wantTab) problems.push('no Clips tab on screen (open the panel on Clips)')

  return { ok: problems.length === 0, left, row, tab, problems }
}

export function installClipsLayoutCheck(): void {
  ;(window as unknown as { __forgeClipsLayout: typeof measureClipsLayout }).__forgeClipsLayout = measureClipsLayout
}
