import { describe, expect, it } from 'vitest'
import sharp from 'sharp'
import { factsOf } from '../src/shared/cutoutFacts'

/**
 * What a poster is told of a cut-out, on drawn mattes: a couple gives two
 * heads, a close selfie one, a full-length figure one small one, a thing none.
 * The rule was set on real mattes (the finder's own, 2026-12-26), which are
 * people's faces and stay out of the repository.
 */

/** A person, the head's middle at x, y and `r` half its height; to `to`, or full length. */
function person(x: number, y: number, r: number, look: { to?: number; full?: boolean; hair?: 'long' | 'bun' | 'veil' | 'curls' | 'turban' | 'strand' | 'strands'; arm?: boolean } = {}): string {
  const s = r / 100
  const foot = ((look.to ?? 1000) - y) / s
  const body = look.full
    ? 'M-42 120C-120 140 -170 160 -175 230L-165 560L-120 560L-115 620L-110 1250L-10 1250L0 720L10 1250L110 1250L115 620L120 560L165 560L175 230C170 160 120 140 42 120Z'
    : `M-42 120C-120 150 -200 160 -215 260L-230 ${foot}L230 ${foot}L215 260C200 160 120 150 42 120Z`
  return [
    `<g transform="translate(${x} ${y}) scale(${s})">`,
    '<ellipse rx="75" ry="100"/><rect x="-42" y="50" width="84" height="90"/>',
    `<path d="${body}"/>`,
    look.hair === 'long' ? '<path d="M-85 0C-90 -120 90 -120 85 0L105 230L-105 230Z"/>' : '',
    look.hair === 'veil' ? `<path d="M-70 -60C-60 -115 60 -115 70 -60L230 ${foot}L-230 ${foot}Z"/>` : '',
    look.hair === 'bun' ? '<circle cy="-120" r="38"/>' : '',
    look.hair === 'curls' ? '<ellipse cy="-10" rx="125" ry="115"/>' : '',
    look.hair === 'turban' ? '<ellipse cy="-75" rx="120" ry="70"/>' : '',
    look.hair === 'strand' ? '<path d="M-5 -90L-9 -140L-3 -140L6 -90Z"/>' : '',
    look.hair === 'strands' ? '<path d="M-24 -90L-14 -124L-7 -122L-10 -90ZM8 -90L10 -122L17 -124L24 -90Z"/>' : '',
    look.arm ? '<path d="M150 200L230 -60L270 -200L310 -190L280 -40L215 260Z"/>' : '',
    '</g>'
  ].join('')
}

/** The matte as the finder gives it: a square, whatever the picture's shape. */
async function facts(width: number, height: number, shapes: string, own = false): Promise<ReturnType<typeof factsOf>> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%"/><g fill="#fff" stroke="none">${shapes}</g></svg>`
  const matte = await sharp(Buffer.from(svg)).resize(1024, 1024, { fit: 'fill' }).extractChannel(0).raw().toBuffer()
  return factsOf(matte, 1024, 1024, width, height, own)
}

const sides = (f: { edges: Record<string, boolean> }): string => Object.entries(f.edges).filter(([, cut]) => cut).map(([side]) => side).join(' ')

describe('the heads of a cut-out', () => {
  it('finds one head in a picture of one person, where it is', async () => {
    const { heads } = await facts(1000, 1000, person(500, 350, 110))
    expect(heads).toHaveLength(1)
    const [head] = heads
    expect(head.x).toBeCloseTo(0.5, 2)
    expect(head.top).toBeCloseTo(0.24, 2)
    expect(head.foot).toBeCloseTo(0.48, 1)
    expect(head.width).toBeCloseTo(0.165, 2)
  })

  it('finds both heads of a couple, left to right, standing apart, side by side and cheek to cheek', async () => {
    const couples = {
      apart: person(450, 380, 110) + person(1150, 420, 105),
      'shoulder to shoulder': person(580, 380, 110) + person(880, 430, 105),
      'cheek to cheek': person(650, 400, 130) + person(825, 440, 125),
      'one under a veil': person(600, 380, 110) + person(860, 430, 105, { hair: 'veil' }),
      'cut by the top': person(520, 130, 200) + person(980, 160, 190),
      'one with big curls': person(500, 380, 110, { hair: 'curls' }) + person(980, 430, 105),
      'both with big curls': person(500, 380, 110, { hair: 'curls' }) + person(980, 430, 105, { hair: 'curls' }),
      'a turban and a veil': person(500, 400, 110, { hair: 'turban' }) + person(980, 430, 105, { hair: 'veil' })
    }
    for (const [how, drawn] of Object.entries(couples)) {
      const { heads } = await facts(1500, 1000, drawn)
      expect(heads, how).toHaveLength(2)
      expect(heads[0].x, how).toBeLessThan(heads[1].x)
    }
    expect((await facts(1000, 1500, person(380, 240, 72, { full: true }) + person(640, 280, 68, { full: true }))).heads).toHaveLength(2)
    expect((await facts(1600, 1000, person(450, 380, 100) + person(780, 340, 100) + person(1120, 400, 95))).heads).toHaveLength(3)
  })

  it('finds a child at the shoulder, and takes no rucksack, fist or bouquet for one', async () => {
    const beside = {
      'against the shoulder': person(600, 330, 130) + person(800, 520, 95),
      'with curls': person(600, 330, 130) + person(815, 520, 90, { hair: 'curls' })
    }
    for (const [how, drawn] of Object.entries(beside)) expect((await facts(1500, 1000, drawn)).heads, how).toHaveLength(2)
    const alone = {
      rucksack: '<rect x="860" y="500" width="150" height="260" rx="60"/>',
      'a fist at the shoulder': '<circle cx="900" cy="540" r="60"/>',
      bouquet: '<circle cx="910" cy="640" r="110"/>'
    }
    for (const [what, drawn] of Object.entries(alone)) expect((await facts(1500, 1000, person(700, 380, 130) + drawn)).heads, what).toHaveLength(1)
  })

  it('finds one large head in a close selfie, and one small one on a full-length figure', async () => {
    const close = await facts(1000, 1500, person(480, 620, 430, { to: 1500 }))
    expect(close.heads).toHaveLength(1)
    expect(close.heads[0].width).toBeGreaterThan(0.6)
    const full = await facts(1000, 1500, person(500, 200, 75, { full: true }))
    expect(full.heads).toHaveLength(1)
    expect(full.heads[0].width).toBeLessThan(0.13)
    expect((await facts(1000, 1000, '<ellipse cx="500" cy="560" rx="380" ry="520"/>')).heads).toHaveLength(1)
  })

  it('is not led astray by long hair, a bun, hair that stands up or a raised arm', async () => {
    const long = await facts(1000, 1000, person(500, 350, 130, { hair: 'long' }))
    expect(long.heads).toHaveLength(1)
    // No neck to see: half again as high as it is wide at most, and never down to the waist.
    expect(long.heads[0].foot).toBeLessThan(0.55)
    const bun = await facts(1000, 1000, person(500, 350, 110, { hair: 'bun' }))
    expect(bun.heads).toHaveLength(1)
    expect(bun.heads[0].width).toBeGreaterThan(0.15)
    // One curl that stood up from a real head of hair was taken for the head, and two for two people's: the head was gone.
    for (const hair of ['strand', 'strands'] as const) {
      const { heads } = await facts(1000, 1000, person(500, 350, 110, { hair }))
      expect(heads, hair).toHaveLength(1)
      expect(heads[0].width, hair).toBeCloseTo(0.165, 2)
    }
    expect((await facts(1000, 1000, person(500, 420, 110, { arm: true }))).heads).toHaveLength(1)
  })

  it('finds none on a thing', async () => {
    const things = {
      mug: '<rect x="250" y="300" width="400" height="450" rx="30"/><path d="M640 380h100a90 90 0 010 240h-100v-50h100a40 40 0 000-140h-100z"/>',
      bottle: '<path d="M450 100h100v180c0 60 90 80 90 170v500h-280v-500c0-90 90-110 90-170z"/>',
      perfume: '<rect x="420" y="150" width="160" height="150" rx="20"/><rect x="460" y="290" width="80" height="60"/><rect x="280" y="340" width="440" height="520" rx="40"/>',
      cake: '<rect x="380" y="200" width="240" height="180"/><rect x="280" y="380" width="440" height="200"/><rect x="180" y="580" width="640" height="240"/>',
      watch: '<rect x="400" y="50" width="200" height="900" rx="30"/><circle cx="500" cy="500" r="220"/>',
      bulb: '<circle cx="500" cy="400" r="260"/><rect x="370" y="600" width="260" height="250"/>',
      heart: '<path d="M500 850C100 550 150 200 350 200c90 0 150 70 150 130 0-60 60-130 150-130 200 0 250 350-150 650z"/>',
      lamp: '<path d="M380 200h240l100 300h-440z"/><rect x="480" y="500" width="40" height="400"/><ellipse cx="500" cy="900" rx="160" ry="40"/>',
      mountain: '<path d="M0 1000L330 300L460 500L660 200L1000 1000z"/>',
      tree: '<ellipse cx="500" cy="330" rx="280" ry="260"/><rect x="425" y="560" width="150" height="300"/><path d="M50 1000C150 820 850 820 950 1000Z"/>',
      'pin on a map': '<path d="M500 800C330 600 270 500 270 370a230 230 0 01460 0c0 130-60 230-230 430z"/><path d="M100 950L250 740H750L900 950Z"/>'
    }
    for (const [thing, drawn] of Object.entries(things)) expect((await facts(1000, 1000, drawn)).heads, thing).toEqual([])
  })
})

describe('the edges and the box of a cut-out', () => {
  it('says which sides of the picture cut the subject', async () => {
    expect(sides(await facts(1000, 1000, person(500, 350, 110)))).toBe('foot')
    expect(sides(await facts(1000, 1500, person(500, 200, 75, { full: true })))).toBe('')
    const hung = await facts(1500, 1000, person(700, 230, 260))
    expect(sides(hung)).toBe('top foot')
    expect(hung.topSpan?.[0]).toBeGreaterThan(0.3)
    expect(hung.topSpan?.[1]).toBeLessThan(0.65)
    expect(sides(await facts(1000, 1000, '<rect x="600" y="300" width="400" height="300"/>'))).toBe('right')
    expect(sides(await facts(1000, 1000, '<rect y="300" width="500" height="300"/>'))).toBe('left')
  })

  it('takes a round thing that only touches a side for a whole one', async () => {
    const round = await facts(1000, 1000, '<circle cx="500" cy="500" r="500"/>', true)
    expect(sides(round)).toBe('')
    expect(round.topSpan).toBeUndefined()
  })

  it('leaves specks out of the box, and answers in shares of the picture', async () => {
    const { box, width, height } = await facts(2000, 1000, '<rect x="400" y="300" width="600" height="400"/><rect x="1900" y="20" width="30" height="30"/>')
    expect([width, height]).toEqual([2000, 1000])
    expect(box.x).toBeCloseTo(0.2, 2)
    expect(box.y).toBeCloseTo(0.3, 2)
    expect(box.width).toBeCloseTo(0.3, 2)
    expect(box.height).toBeCloseTo(0.4, 2)
  })

  it('calls next to nothing, and next to everything, no subject: but not where the clear parts are the picture’s own', async () => {
    const whole = { found: false, box: { x: 0, y: 0, width: 1, height: 1 }, heads: [] }
    const speck = '<rect x="500" y="500" width="80" height="80"/>'
    const nearlyAll = '<rect x="10" y="10" width="980" height="980"/>'
    expect(await facts(1000, 1000, speck)).toMatchObject(whole)
    expect(await facts(1000, 1000, nearlyAll)).toMatchObject(whole)
    expect((await facts(1000, 1000, speck, true)).found).toBe(true)
    expect((await facts(1000, 1000, nearlyAll, true)).found).toBe(true)
    expect(await facts(1000, 1000, '', true)).toMatchObject(whole)
  })

  it('answers soon for a halftone picture, whose own clear parts are a thousand holes', () => {
    const matte = new Uint8Array(1024 * 1024)
    for (let y = 0, i = 0; y < 1024; y++) for (let x = 0; x < 1024; x++, i++) matte[i] = (x >> 1) & 1 ? 255 : 0
    const started = performance.now()
    factsOf(matte, 1024, 1024, 1000, 1000, true)
    // 0.07 s here; 2.4 s when each row made its pieces anew, with main's thread held.
    expect(performance.now() - started).toBeLessThan(1000)
  })
})
