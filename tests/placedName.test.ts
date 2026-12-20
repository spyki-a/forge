import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '', isPackaged: false } }))

import { placedName, placeableName } from '../src/main/assets/place'

/*
 * Fine-tuning Round 8 item 5: main names a placed catalogue file as the
 * Library names it (its entry's name), and a file with no entry (a voice-over,
 * a still the editor rendered) by its file name, as before.
 */
describe("main's name for a placed file (placedName)", () => {
  it('is the catalogue entry’s name, and the file’s name only when there is no entry', () => {
    expect(placedName({ name: '\u{1F525}' }, 'stickers/1F525.svg')).toBe('\u{1F525}')
    expect(placedName({ name: 'fire' }, 'props/fire_3d.png')).toBe('fire')
    expect(placedName(undefined, '/x/voiceover_1.wav')).toBe('voiceover 1')
    expect(placedName(undefined, '/x/voiceover_1.wav')).toBe(placeableName('/x/voiceover_1.wav'))
  })
})
