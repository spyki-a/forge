import { describe, expect, it } from 'vitest'
import { captionsStep, newCardRecord, STEP_TEXT, type CardStepState } from '@shared/bestclips/cardClip'
import {
  applyCaptionsChange,
  CAPTION_SIZE_PERCENT,
  choiceEffect,
  customOverrides,
  fontSizeOfPercent,
  frozenChoice,
  ONE_LOOK,
  sizePercentOf,
  withCustom,
  type CardCaptions
} from '@shared/bestclips/captionChoice'
import { emptyProject, type CaptionSettings } from '@shared/timeline'

/*
 * Step 4 with Best clips' captions choice (the clip maker's lane 3, piece 3;
 * design 9): every (choice × may change or not × captions on or off × the
 * project's looks, placement and overrides before × a subject track or none)
 * case, each against the rule written out here on its own, never read back
 * from captionsStep. And One look against the change step 4 wrote at 880f9f9,
 * JSON for JSON.
 */

/** captionsStep as it was at 880f9f9, copied: what One look must still write. */
function stepAt880f9f9(
  mayChange: boolean,
  captions: { enabled: boolean; placement?: 'style' | 'smart' },
  smart: boolean
): { change: { enabled: true; placement?: 'smart' } | null; state: CardStepState; text: string } {
  if (!mayChange) {
    return captions.enabled
      ? { change: null, state: 'done', text: STEP_TEXT.captionsAlready }
      : { change: null, state: 'skipped', text: STEP_TEXT.captionsLeftOff }
  }
  const text = smart ? STEP_TEXT.captionsSmart : STEP_TEXT.captionsOn
  if (captions.enabled && (!smart || captions.placement === 'smart')) return { change: null, state: 'done', text }
  return { change: smart ? { enabled: true, placement: 'smart' } : { enabled: true }, state: 'done', text }
}

const base = emptyProject().captions

const CHOICES: Record<string, CardCaptions> = {
  one: ONE_LOOK,
  smart2: { choice: 'smart2', custom: {} },
  smart3: { choice: 'smart3', custom: {} },
  // Custom with nothing changed: One look's change.
  'custom-nothing': { choice: 'custom', custom: {} },
  // Smart 2 chosen with Custom values left from before: they are not Smart 2's.
  'smart2-with-custom-values': { choice: 'smart2', custom: { fontSize: 140, position: 'top' } },
  'custom-font-size': { choice: 'custom', custom: { fontFamily: 'Made Up Sans', fontSize: 130 } },
  'custom-place': { choice: 'custom', custom: { position: 'top' } },
  'custom-all': { choice: 'custom', custom: { fontFamily: 'Made Up Sans', fontSize: 108, position: 'center' } }
}

const BEFORE: CaptionSettings[] = []
for (const enabled of [false, true])
  for (const placement of [undefined, 'style', 'smart'] as const)
    for (const looks of [undefined, 'smart2', 'smart3'] as const)
      for (const overrides of [undefined, { fontSize: 99, primaryColor: '#00FF00' }, { fontFamily: 'Made Up Sans', fontSize: 130 }]) {
        const c: CaptionSettings = { ...base, enabled }
        if (placement) c.placement = placement
        if (looks) c.looks = looks
        if (overrides) c.overrides = overrides
        BEFORE.push(c)
      }

/** Design 9's rule, written out: the captions as step 4 must leave them, and the line it must say. */
function expected(c: CaptionSettings, name: string, choice: CardCaptions, may: boolean, smart: boolean): { after: CaptionSettings; text: string; state: CardStepState } {
  if (!may) return { after: c, text: c.enabled ? STEP_TEXT.captionsAlready : STEP_TEXT.captionsLeftOff, state: c.enabled ? 'done' : 'skipped' }
  const custom = choice.choice === 'custom' ? choice.custom : {}
  const changed = Object.keys(custom).length > 0
  if (choice.choice === 'one' || (choice.choice === 'custom' && !changed)) {
    // One look: on, kept off the faces when there is a subject track; nothing else touched.
    return { after: { ...c, enabled: true, ...(smart ? { placement: 'smart' as const } : {}) }, text: smart ? STEP_TEXT.captionsSmart : STEP_TEXT.captionsOn, state: 'done' }
  }
  if (choice.choice === 'smart2' || choice.choice === 'smart3') {
    const two = choice.choice === 'smart2'
    return {
      after: { ...c, enabled: true, looks: choice.choice, ...(smart ? { placement: 'smart' as const } : {}) },
      text: two ? (smart ? STEP_TEXT.captionsLooks2Smart : STEP_TEXT.captionsLooks2) : smart ? STEP_TEXT.captionsLooks3Smart : STEP_TEXT.captionsLooks3,
      state: 'done'
    }
  }
  // Custom: one look of the owner's own. The looks in turn go, only the changed values are written, a place chosen
  // keeps Smart placement off (and takes a project's back to the style's place).
  const placed = custom.position !== undefined
  const { looks: _gone, ...rest } = c
  const placement = placed ? (c.placement === 'smart' ? { placement: 'style' as const } : {}) : smart ? { placement: 'smart' as const } : {}
  void name
  return {
    after: { ...rest, enabled: true, overrides: { ...(c.overrides ?? {}), ...custom }, ...placement },
    text: smart && !placed ? STEP_TEXT.captionsCustomSmart : STEP_TEXT.captionsCustom,
    state: 'done'
  }
}

/** Two caption settings the same, a key holding undefined read as absent. */
const same = (a: CaptionSettings, b: CaptionSettings): boolean => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b))
const sorted = (v: unknown): unknown =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, sorted(x)]))
    : v

describe('step 4 with the captions choice: every case, against design 9’s rule', () => {
  it('writes exactly what the rule says, in one change, and no change when the captions are already so', () => {
    let cases = 0
    let changes = 0
    for (const [name, choice] of Object.entries(CHOICES))
      for (const may of [false, true])
        for (const smart of [false, true])
          for (const c of BEFORE) {
            const where = `${name} may=${may} smart=${smart} before=${JSON.stringify(c)}`
            const want = expected(c, name, choice, may, smart)
            const got = captionsStep(may, c, smart, choice)
            expect(got.text, where).toBe(want.text)
            expect(got.state, where).toBe(want.state)
            // Already as the choice wants: no change, so no undo step. Otherwise the one change makes it so.
            if (same(want.after, c)) expect(got.change, where).toBeNull()
            else {
              expect(got.change, where).not.toBeNull()
              expect(same(applyCaptionsChange(c, got.change!), want.after), where).toBe(true)
              changes++
            }
            cases++
          }
    expect(cases).toBe(Object.keys(CHOICES).length * 2 * 2 * BEFORE.length)
    expect(changes).toBeGreaterThan(100)
  })

  it('into an existing edit, whatever is chosen, the captions are left exactly as they are', () => {
    for (const choice of Object.values(CHOICES))
      for (const c of BEFORE) {
        expect(captionsStep(false, c, true, choice).change).toBeNull()
        expect(captionsStep(false, c, false, choice).change).toBeNull()
      }
  })

  it('One look (and Custom with nothing changed) writes, object for object and JSON for JSON, what step 4 wrote at 880f9f9', () => {
    for (const choice of [ONE_LOOK, CHOICES['custom-nothing'], undefined])
      for (const may of [false, true])
        for (const smart of [false, true])
          for (const c of BEFORE) {
            const where = `${choice?.choice ?? 'no choice'} may=${may} smart=${smart} ${JSON.stringify(c)}`
            const old = stepAt880f9f9(may, c, smart)
            const now = captionsStep(may, c, smart, choice)
            expect(now, where).toEqual(old)
            if (old.change) expect(JSON.stringify(applyCaptionsChange(c, now.change!)), where).toBe(JSON.stringify({ ...c, ...old.change }))
          }
  })

  it('names each new line: two or three looks, your own look, and kept off the faces only when a subject track keeps them off', () => {
    const off = { ...base, enabled: false }
    expect(captionsStep(true, off, false, CHOICES.smart2).text).toBe('on, 2 looks in turn.')
    expect(captionsStep(true, off, true, CHOICES.smart3).text).toBe('on, 3 looks in turn, kept off the faces.')
    expect(captionsStep(true, off, false, CHOICES['custom-font-size']).text).toBe('on, in your own look.')
    expect(captionsStep(true, off, true, CHOICES['custom-font-size']).text).toBe('on, in your own look, kept off the faces.')
    // A place chosen: never "kept off the faces", and Smart placement not switched on.
    const placed = captionsStep(true, off, true, CHOICES['custom-place'])
    expect(placed.text).toBe('on, in your own look.')
    expect(placed.change).toEqual({ enabled: true, overrides: { position: 'top' } })
  })
})

describe('the change itself', () => {
  it('clears the looks in turn with null, writes them with a value, and merges the overrides over the project’s own', () => {
    const c: CaptionSettings = { ...base, looks: 'smart3', overrides: { fontSize: 99, primaryColor: '#00FF00' } }
    const cleared = applyCaptionsChange(c, { enabled: true, looks: null, overrides: { fontSize: 120 } })
    expect('looks' in cleared).toBe(false)
    expect(cleared.overrides).toEqual({ fontSize: 120, primaryColor: '#00FF00' })
    expect(applyCaptionsChange({ ...base, enabled: false }, { enabled: true, looks: 'smart2' })).toEqual({ ...base, enabled: true, looks: 'smart2' })
    // The project's own object is never changed.
    expect(c).toEqual({ ...base, looks: 'smart3', overrides: { fontSize: 99, primaryColor: '#00FF00' } })
  })
})

describe('Custom’s values', () => {
  it('keeps only what was changed, in the OUTPUT strip’s size range and step, and drops what is not one of the allowed values', () => {
    expect(withCustom({}, {})).toEqual({})
    expect(withCustom({}, { fontFamily: '  Made Up Sans ' })).toEqual({ fontFamily: 'Made Up Sans' })
    expect(withCustom({}, { fontFamily: '   ' })).toEqual({})
    // The caption file's Style line writes the family raw: what a look file refuses never reaches the overrides.
    for (const bad of ['Comic, Sans', 'A{x}', 'B\\N', 'C;D', 'E"F']) {
      expect(withCustom({}, { fontFamily: bad }), bad).toEqual({})
      expect(customOverrides({ fontFamily: bad }), bad).toEqual({})
    }
    expect(withCustom({}, { fontFamily: 'Bebas Neue' })).toEqual({ fontFamily: 'Bebas Neue' })
    // Sizes snap to a whole per cent of the frame, inside 2 to 30 per cent.
    expect(CAPTION_SIZE_PERCENT).toEqual({ min: 2, max: 30, step: 1 })
    expect(withCustom({}, { fontSize: 2000 })).toEqual({ fontSize: fontSizeOfPercent(30) })
    expect(withCustom({}, { fontSize: 1 })).toEqual({ fontSize: fontSizeOfPercent(2) })
    expect(withCustom({}, { fontSize: 130 }).fontSize).toBe(fontSizeOfPercent(sizePercentOf(130)))
    expect(withCustom({}, { fontSize: Number.NaN })).toEqual({})
    expect(withCustom({}, { position: 'left' as never })).toEqual({})
    expect(withCustom({ position: 'top', fontSize: 108 }, { position: null })).toEqual({ fontSize: 108 })
    expect(customOverrides({ fontFamily: 'X', fontSize: 5000, position: 'bottom' })).toEqual({ fontFamily: 'X', fontSize: fontSizeOfPercent(30), position: 'bottom' })
  })

  it('Custom with nothing changed is One look; Smart 2 never carries Custom’s values', () => {
    expect(choiceEffect({ choice: 'custom', custom: {} })).toEqual({ kind: 'one' })
    expect(choiceEffect({ choice: 'smart2', custom: { fontSize: 140 } })).toEqual({ kind: 'looks', looks: 'smart2' })
    expect(choiceEffect({ choice: 'custom', custom: { position: 'top' } })).toEqual({ kind: 'custom', overrides: { position: 'top' } })
  })

  it('a card’s record keeps a copy of the choice as it was made, One look when none was given', () => {
    const live: CardCaptions = { choice: 'custom', custom: { fontSize: 120 } }
    const record = newCardRecord('k', 'lk', { windowId: 'w', startMs: 0, endMs: 1000 }, { reframe: false, shape: 'set', captionChoice: live })
    live.custom.fontSize = 200
    expect(record.captionChoice).toEqual({ choice: 'custom', custom: { fontSize: 120 } })
    expect(newCardRecord('k', 'lk', { windowId: 'w', startMs: 0, endMs: 1000 }, { reframe: false, shape: 'set' }).captionChoice).toEqual(ONE_LOOK)
    expect(frozenChoice({ choice: 'smart9' as never, custom: {} })).toEqual(ONE_LOOK)
  })
})
