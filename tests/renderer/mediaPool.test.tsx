import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PLAIN_HELPER_STOPPED } from '@shared/errorText'
import { createElement, isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { PROP_SOUND_RULE, emptyProject, type Clip, type MediaAsset } from '@shared/timeline'
import { NEEDS_SPEECH_MODEL, SPEECH_MODEL_BUSY, SPEECH_MODEL_NOT_DOWNLOADED, STOP_SPEECH_MODEL, speechModelLabel, speechModelPin, type SpeechModelName, type SpeechModelStatus } from '@shared/asr/speechModel'
import { SIDECAR_METHODS, type HelloResult } from '@shared/sidecar/protocol'
import { MAKE_THEM_AGAIN } from '@shared/cutoutCalls'
import type { SidecarStatus } from '@shared/sidecar/status'

/*
 * The Media pool's Transcribe, greyed by its OWN method (docs/CLIPS.md §3a.4,
 * §3a.7): enabled only when the AI helper registered `asr.transcribe` AND the
 * speech model is on disk (§16.49 (a): a press must never fetch 464 MB
 * unnamed). Without the method its title says where the Install is; with the
 * method and no model, "needs the speech model", and the sized press stands
 * over the pool.
 *
 * Rendered to static markup over the REAL store's state (the store mocked to
 * a plain selector, as tests/renderer/ingestPanel.test.tsx does), and the
 * press, which has no hook but the store's, called as a function.
 */

vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const store = real.useEditor
  const useEditor = Object.assign((select: (s: unknown) => unknown) => select(store.getState()), {
    getState: store.getState,
    setState: store.setState,
    getInitialState: store.getInitialState,
    subscribe: store.subscribe
  })
  return { ...real, useEditor }
})

const { useEditor } = await import('../../src/renderer/src/store')
const { MediaPool, SpeechModelPress, Thumbnail, TRANSCRIBE_NEEDS_HELPER } = await import('../../src/renderer/src/components/MediaPool')
const { NO_PREVIEW, unplayableKey } = await import('../../src/renderer/src/previewPlayable')

const state = () => useEditor.getState()

const TALK: MediaAsset = {
  id: 'talk',
  path: '/media/talk.mp4',
  name: 'talk.mp4',
  kind: 'video',
  durationFrames: 300,
  width: 1920,
  height: 1080,
  fps: 30,
  hasVideo: true,
  hasAudio: true,
  size: 1024
}

const hello = (capabilities: string[]): HelloResult => ({
  protocolVersion: 1,
  python: '3.12.10',
  platform: 'Windows-AMD64',
  capabilities,
  degraded: {},
  executable: 'C:\\Python312\\python.exe',
  prefix: 'C:\\Python312',
  path: []
})
const env = { kind: 'env', python: 'C:\\Python312\\python.exe' } as const
const ready = (capabilities: string[]): SidecarStatus => ({ state: 'ready', hello: hello(capabilities), source: env })
const SPEECH: SpeechModelStatus = { present: false, bytes: 486_539_264, label: 'the speech model', host: 'huggingface.co', model: 'small' }
const statusOf = (model: SpeechModelName, present: boolean): SpeechModelStatus => ({ ...SPEECH, present, bytes: speechModelPin(model).bytes, model })

const forge = {
  // The mark waits for the probe to read the file (Round 6 item 1): a file that is there.
  probe: vi.fn(async (paths: string[]): Promise<{ assets: MediaAsset[]; failed: { path: string; error: string }[] }> => ({ assets: paths.map((path) => ({ ...TALK, path })), failed: [] })),
  speechModel: vi.fn(async (_request: { download?: boolean }) => ({ ...SPEECH, present: true })),
  cancelSpeechModel: vi.fn(async () => undefined),
  onSpeechModelProgress: vi.fn((_cb: unknown) => () => undefined)
}

function show(status: SidecarStatus | null, speechModel: SpeechModelStatus | null = null): void {
  useEditor.setState({ ...useEditor.getInitialState(), project: { ...emptyProject(), assets: [TALK] }, helperStatus: status, speechModel, speechChoice: speechModel?.model ?? null })
}

/** The tile's Transcribe button: the one whose title is about transcribing. */
function transcribe(html: string): string {
  const all = [...html.matchAll(/<button[^>]*>/g)].map((m) => m[0])
  const found = all.filter((b) => /title="(?:Transcribe|Transcribed|needs the|the AI helper is starting)/.test(b))
  expect(found, 'one Transcribe button on the tile').toHaveLength(1)
  return found[0]
}

const render = (): string => renderToStaticMarkup(createElement(MediaPool))

beforeEach(() => {
  forge.speechModel.mockClear()
  vi.stubGlobal('window', { forge })
})
// A window stubbed by one case must not leak into the next.
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the sound of a prop', () => {
  const CAMERA: MediaAsset = { ...TALK, id: 'camera', path: '/app/app_props/camera.png', name: 'camera', kind: 'image', fps: null, hasAudio: false, library: true }
  const SHUTTER: MediaAsset = { ...TALK, id: 'shutter', path: '/app/app_sounds/shutter.wav', name: 'shutter', kind: 'audio', width: null, height: null, fps: null, hasVideo: false, library: true, broughtBy: PROP_SOUND_RULE }
  const pool = (assets: MediaAsset[]): string => {
    show(ready([SIDECAR_METHODS.transcribe]), { ...SPEECH })
    useEditor.setState({ project: { ...emptyProject(), assets } })
    return render()
  }

  it('is no tile of its own: photos and props alone ask for no speech model', () => {
    const html = pool([CAMERA, SHUTTER])
    expect(html).toContain('camera')
    expect(html).not.toContain('shutter')
    expect(html).not.toContain(speechModelLabel(SPEECH))
    // A talk beside it does, as ever.
    expect(pool([CAMERA, SHUTTER, TALK])).toContain(speechModelLabel(SPEECH))
  })

  it('and none to find when this copy of the app does not have it', () => {
    expect(pool([CAMERA, { ...SHUTTER, offline: true }])).toBe(pool([CAMERA]))
    expect(pool([CAMERA, { ...SHUTTER, offline: true, broughtBy: undefined }])).toContain('missing')
  })
})

describe('what was made for the posters', () => {
  const photo: MediaAsset = { ...TALK, id: 'photo', path: '/w/bride.jpg', name: 'bride.jpg', kind: 'image', fps: null, hasAudio: false }
  const prop: MediaAsset = { ...photo, id: 'prop', path: '/app/app_props/camera.png', name: 'camera', library: true }
  const print = (id: string, of: string): MediaAsset => ({ ...photo, id, path: `/cut/${id}.png`, name: `${id} (printed dots)`, library: true, cutout: { of } as MediaAsset['cutout'] })
  const words: MediaAsset = { ...photo, id: 'words', path: '/drawn/words.png', name: 'She said yes' }
  const clip = (id: string, assetId: string, more: Partial<Clip> = {}): Clip => ({
    id, assetId, trackId: 'v1', start: 0, duration: 60, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 },
    poster: { line: 'a', part: 'lead', design: 'x', of: 'y' } as Clip['poster'], ...more
  })
  const shown = (clips: Clip[], assets = [photo, prop, print('photo-print', 'photo'), print('prop-print', 'prop'), words]): string[] => {
    show(ready([SIDECAR_METHODS.transcribe]), { ...SPEECH })
    useEditor.setState({ project: { ...emptyProject(), assets, clips } })
    const html = render()
    return assets.flatMap((a) => (html.includes(`>${a.name}<`) ? [a.id] : []))
  }
  const built = [clip('1', 'words', { text: { content: 'She said yes' } as Clip['text'] }), clip('2', 'photo-print'), clip('3', 'prop-print')]

  it('is not between the person’s photos', () => {
    expect(shown(built)).toEqual(['photo'])
    // A poster may show the photo itself: it is theirs all the same.
    expect(shown([...built, clip('4', 'photo')])).toEqual(['photo'])
  })

  it('but there as soon as the person uses it for something of their own', () => {
    expect(shown([...built, clip('4', 'photo-print', { poster: undefined }), clip('5', 'prop', { poster: undefined })])).toEqual(['photo', 'prop', 'photo-print'])
    // What nothing shows any more leaves the project with its poster's clip (postersStore.test.ts), so none of it comes back here.
    expect(shown(built, [photo, { ...prop, folder: 'Mine' }, print('prop-print', 'prop'), words])).toEqual(['photo', 'prop'])
  })

  it('is among the missing files when it is not on this computer, though it has no tile', () => {
    // The photo of one print is there, so that one is made again; the other's prop is not, and Export refuses over its print.
    const away = [photo, { ...prop, offline: true as const }, { ...print('photo-print', 'photo'), offline: true as const }, { ...print('prop-print', 'prop'), offline: true as const }, words]
    expect(shown(built, away)).toEqual(['photo'])
    const html = render()
    expect(html).toMatch(/title="camera"[^>]*>1(<!-- -->)? ?(<!-- -->)?file(<!-- -->)* missing/)
    expect(html).toContain('Relink…')
    expect(html).toContain(MAKE_THEM_AGAIN)
  })

  it('and with nothing else in the project it says where the photos go', () => {
    show(ready([SIDECAR_METHODS.transcribe]), { ...SPEECH })
    useEditor.setState({ project: { ...emptyProject(), assets: [words], clips: [built[0]] } })
    expect(render()).toContain('Drop your photos and clips here')
  })
})

describe('Transcribe in the Media pool', () => {
  it('is greyed for a ready helper without asr.transcribe, its title pointing at Settings', () => {
    show(ready([SIDECAR_METHODS.beats, SIDECAR_METHODS.faces]), { ...SPEECH, present: true })
    const button = transcribe(render())
    expect(button).toContain('disabled=""')
    expect(button).toContain(`title="${TRANSCRIBE_NEEDS_HELPER}"`)
  })

  it('is greyed for a bare interpreter, which is up and can do nothing', () => {
    show(ready([]), { ...SPEECH, present: true })
    expect(transcribe(render())).toContain('disabled=""')
  })

  it('is greyed "needs the speech model" with the method and no model, and the sized press stands over the pool', () => {
    show(ready([SIDECAR_METHODS.transcribe]), { ...SPEECH })
    const html = render()
    const button = transcribe(html)
    expect(button).toContain('disabled=""')
    expect(button).toContain(`title="${NEEDS_SPEECH_MODEL}"`)
    expect(html).toContain(`>${speechModelLabel(SPEECH)}</button>`)
  })

  it('is pressable once the helper can transcribe and the model is on disk, with no press over the pool', () => {
    show(ready([SIDECAR_METHODS.transcribe]), { ...SPEECH, present: true })
    const html = render()
    const button = transcribe(html)
    expect(button).not.toContain('disabled=""')
    expect(button).toContain('title="Transcribe"')
    expect(html).not.toContain('Get the speech model')
  })

  it('says the helper is starting before it has answered, and offers nothing to fetch', () => {
    show(null)
    const html = render()
    expect(transcribe(html)).toContain('title="the AI helper is starting"')
    expect(html).not.toContain('Get the speech model')
  })
})

describe('the speech model’s press', () => {
  const hostsOf = (node: ReactNode): { type: string; props: Record<string, unknown> }[] => {
    if (!isValidElement(node)) return []
    const props = node.props as Record<string, unknown> & { children?: ReactNode }
    const own = typeof node.type === 'string' ? [{ type: node.type, props }] : []
    const kids = Array.isArray(props.children) ? props.children : [props.children]
    return [...own, ...kids.flatMap((k) => hostsOf(k as ReactNode))]
  }

  it('fetches with download: true, the progress on the button while it runs', async () => {
    show(ready([SIDECAR_METHODS.transcribe]), { ...SPEECH })
    let progress: (u: { progress: number | null }) => void = () => undefined
    forge.onSpeechModelProgress.mockImplementationOnce((cb: unknown) => {
      progress = cb as typeof progress
      return () => undefined
    })
    let land: (m: SpeechModelStatus) => void = () => undefined
    forge.speechModel.mockImplementationOnce(() => new Promise<SpeechModelStatus>((resolve) => (land = resolve)))
    const press = hostsOf(SpeechModelPress()).find((h) => h.type === 'button')
    const pending = (press!.props.onClick as () => Promise<void>)()
    expect(forge.speechModel.mock.calls.map((c) => c[0])).toEqual([{ download: true, model: 'small' }])
    progress({ progress: 0.42 })
    expect(renderToStaticMarkup(createElement(SpeechModelPress))).toContain('Getting the speech model… 42%')
    land({ ...SPEECH, present: true })
    await pending
    expect(state().speechModel?.present).toBe(true)
    expect(state().speechFetch).toBeNull()
    expect(renderToStaticMarkup(createElement(SpeechModelPress))).toBe('')
  })

  it('has an X while it fetches: pressed, main cancels, and the press ends with no notice and the model still not on disk', async () => {
    show(ready([SIDECAR_METHODS.transcribe]), { ...SPEECH })
    forge.cancelSpeechModel.mockClear()
    const xs = (): { type: string; props: Record<string, unknown> }[] => hostsOf(SpeechModelPress()).filter((h) => h.type === 'button' && h.props.title === STOP_SPEECH_MODEL)
    expect(xs(), 'no X before the press').toEqual([])
    let fail: (err: Error) => void = () => undefined
    forge.speechModel.mockImplementationOnce(() => new Promise<SpeechModelStatus>((_resolve, reject) => (fail = reject)))
    const pending = state().getSpeechModel()
    expect(xs()).toHaveLength(1)
    ;(xs()[0].props.onClick as () => void)()
    expect(forge.cancelSpeechModel).toHaveBeenCalledTimes(1)
    fail(new Error("Error invoking remote method 'asr:model': SidecarError: Cancelled"))
    await pending
    expect(state().speechFetch).toBeNull()
    expect(state().notices).toEqual([])
    expect(state().speechModel?.present).toBe(false)
    expect(xs(), 'no X once it has ended').toEqual([])
    // Any other failure is still told.
    forge.speechModel.mockImplementationOnce(async () => {
      throw new Error("Error invoking remote method 'asr:model': Error: The AI helper stopped (code 1)")
    })
    await state().getSpeechModel()
    // In plain words (R2 item 5): main's failure, never its exit code or Electron's wrapping.
    expect(state().notices.map((n) => n.text)).toEqual([PLAIN_HELPER_STOPPED])
  })

  it('is asked about again when a Transcribe finds the model gone, so the press comes back', async () => {
    show(ready([SIDECAR_METHODS.transcribe]), { ...SPEECH, present: true })
    vi.stubGlobal('window', {
      forge: {
        ...forge,
        transcribe: async () => {
          // The helper's own Unavailable, as main passes it through and Electron wraps it.
          throw new Error(`Error invoking remote method 'asr:transcribe': SidecarError: ${SPEECH_MODEL_NOT_DOWNLOADED}`)
        }
      }
    })
    await state().transcribeAsset(TALK.id)
    expect(state().speechModel).toBeNull()
    // A failure of another kind leaves what is known alone.
    useEditor.setState({ speechModel: { ...SPEECH, present: true } })
    vi.stubGlobal('window', { forge: { ...forge, transcribe: async () => { throw new Error('The AI helper stopped (code 1)') } } })
    await state().transcribeAsset(TALK.id)
    expect(state().speechModel?.present).toBe(true)
  })

  it('is not offered before main has said how big the model is', () => {
    show(ready([SIDECAR_METHODS.transcribe]), null)
    expect(renderToStaticMarkup(createElement(SpeechModelPress))).toBe('')
  })
})

describe('Transcribe on the CHOSEN speech model (since 2026-11-20, a choice of three)', () => {
  /** Main as the store sees it: the settings file's choice, and each model on disk as `onDisk` says. */
  function mainWith(onDisk: Partial<Record<SpeechModelName, boolean>>, transcribe?: (request: unknown) => Promise<unknown>): { chosen: () => SpeechModelName } {
    let chosen: SpeechModelName = 'small'
    vi.stubGlobal('window', {
      forge: {
        ...forge,
        setSetting: async (_key: string, value: unknown) => {
          chosen = value as SpeechModelName
          return {}
        },
        speechModel: vi.fn(async (request: { download?: boolean; model?: SpeechModelName }) => statusOf(request.model ?? chosen, onDisk[request.model ?? chosen] === true)),
        transcribe: transcribe ?? (async () => ({ segments: [] }))
      }
    })
    return { chosen: () => chosen }
  }
  const speechCalls = (): unknown[] => (window.forge.speechModel as unknown as { mock: { calls: unknown[][] } }).mock.calls.map((c) => c[0])

  it('with Medium chosen and not here, Transcribe is greyed though Small is here, and the press over the pool is Medium’s', async () => {
    show(ready([SIDECAR_METHODS.transcribe]), statusOf('small', true))
    // Small known as Settings knows it, after asking all three.
    useEditor.setState({ speechModels: { small: statusOf('small', true) } })
    mainWith({ small: true })
    expect(transcribe(render())).not.toContain('disabled=""')
    await state().chooseSpeechModel('medium')
    const html = render()
    expect(transcribe(html)).toContain('disabled=""')
    expect(transcribe(html)).toContain(`title="${NEEDS_SPEECH_MODEL}"`)
    expect(html).toContain(`>${speechModelLabel({ bytes: 1_530_571_735 })}</button>`)
    expect(html).not.toContain(speechModelLabel({ bytes: 486_212_372 }))
    // Its press fetches Medium.
    const press = SpeechModelPress() as ReactNode
    const button = (function find(node: ReactNode): { props: Record<string, unknown> } | undefined {
      if (!isValidElement(node)) return undefined
      const props = node.props as Record<string, unknown> & { children?: ReactNode }
      if (node.type === 'button') return { props }
      const kids = Array.isArray(props.children) ? props.children : [props.children]
      for (const k of kids) {
        const hit = find(k as ReactNode)
        if (hit) return hit
      }
      return undefined
    })(press)
    await (button!.props.onClick as () => Promise<void>)()
    expect(speechCalls().filter((r) => (r as { download?: boolean }).download)).toEqual([{ download: true, model: 'medium' }])
    // Large chosen: its 2.9 GB.
    await state().chooseSpeechModel('large-v3')
    expect(render()).toContain(`>${speechModelLabel({ bytes: 3_090_835_702 })}</button>`)
  })

  it('choosing a model that is here makes Transcribe pressable at once, and choosing downloads nothing', async () => {
    show(ready([SIDECAR_METHODS.transcribe]), statusOf('small', false))
    mainWith({ medium: true })
    await state().chooseSpeechModel('medium')
    expect(transcribe(render())).not.toContain('disabled=""')
    expect(speechCalls()).toEqual([{ model: 'medium' }])
  })

  it('transcribing a clip again (the tile’s "Transcribed — click to redo") is gated on the chosen model and sends no model: main sends the chosen one', async () => {
    const asked: unknown[] = []
    show(ready([SIDECAR_METHODS.transcribe]), statusOf('small', true))
    useEditor.setState({ project: { ...state().project, transcripts: { [TALK.id]: { language: 'en', model: 'faster-whisper-small', segments: [] } as never } } })
    mainWith({ small: true, 'large-v3': true }, async (request) => {
      asked.push(request)
      return { language: 'en', model: 'faster-whisper-large-v3', segments: [] }
    })
    await state().chooseSpeechModel('medium')
    const redo = (): string => {
      const all = [...render().matchAll(/<button[^>]*>/g)].map((m) => m[0]).filter((b) => /title="(?:Transcribed — click to redo|needs the speech model)"/.test(b))
      expect(all).toHaveLength(1)
      return all[0]
    }
    expect(redo()).toContain(`title="${NEEDS_SPEECH_MODEL}"`)
    expect(redo()).toContain('disabled=""')
    await state().chooseSpeechModel('large-v3')
    expect(redo()).toContain('title="Transcribed — click to redo"')
    expect(redo()).not.toContain('disabled=""')
    await state().transcribeAsset(TALK.id)
    expect(asked).toHaveLength(1)
    expect(Object.keys(asked[0] as object)).not.toContain('model')
  })

  it('while another model is fetched from Settings, the pool’s press for the chosen one waits, saying why, with no X', () => {
    show(ready([SIDECAR_METHODS.transcribe]), statusOf('medium', false))
    useEditor.setState({ speechFetch: { progress: 0.42, model: 'large-v3' } })
    const html = renderToStaticMarkup(createElement(SpeechModelPress))
    expect(html).toContain(`>${speechModelLabel({ bytes: 1_530_571_735 })}</button>`)
    expect(html).toContain(`title="${SPEECH_MODEL_BUSY}"`)
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Get the speech model/)
    expect(html).not.toContain(STOP_SPEECH_MODEL)
    expect(html).not.toContain('Getting the speech model')
    // The chosen one here: nothing over the pool, whatever is fetched in Settings.
    show(ready([SIDECAR_METHODS.transcribe]), statusOf('small', true))
    useEditor.setState({ speechFetch: { progress: 0.42, model: 'large-v3' } })
    expect(renderToStaticMarkup(createElement(SpeechModelPress))).toBe('')
    // The fetch IS the chosen one's: its progress and X, as before.
    show(ready([SIDECAR_METHODS.transcribe]), statusOf('large-v3', false))
    useEditor.setState({ speechFetch: { progress: 0.42, model: 'large-v3' } })
    const mine = renderToStaticMarkup(createElement(SpeechModelPress))
    expect(mine).toContain('Getting the speech model… 42%')
    expect(mine).toContain(STOP_SPEECH_MODEL)
  })

  it('a chosen model whose status is not known yet never takes another model’s fetch as its own', () => {
    // Medium just chosen, its ask not answered (or failed): Large fetched from Settings is not the pool's.
    show(ready([SIDECAR_METHODS.transcribe]), null)
    useEditor.setState({ speechChoice: 'medium', speechFetch: { progress: 0.42, model: 'large-v3' } })
    const other = renderToStaticMarkup(createElement(SpeechModelPress))
    expect(other).not.toContain('Getting the speech model')
    expect(other).not.toContain(STOP_SPEECH_MODEL)
    // Medium's own fetch, its status not yet known: its progress and X.
    useEditor.setState({ speechFetch: { progress: 0.42, model: 'medium' } })
    const own = renderToStaticMarkup(createElement(SpeechModelPress))
    expect(own).toContain('Getting the speech model… 42%')
    expect(own).toContain(STOP_SPEECH_MODEL)
  })

  it('a Transcribe that finds the chosen model gone forgets that model’s status only', async () => {
    show(ready([SIDECAR_METHODS.transcribe]), statusOf('medium', true))
    useEditor.setState({ speechModels: { small: statusOf('small', true), medium: statusOf('medium', true) } })
    mainWith({}, async () => {
      throw new Error(`Error invoking remote method 'asr:transcribe': SidecarError: ${SPEECH_MODEL_NOT_DOWNLOADED}`)
    })
    await state().transcribeAsset(TALK.id)
    expect(state().speechModel).toBeNull()
    expect(state().speechModels.medium).toBeUndefined()
    expect(state().speechModels.small?.present).toBe(true)
    expect(state().speechChoice).toBe('medium')
  })
})

/*
 * Round 1, item 6: the offline bar's second line, only when some of the
 * missing files are voice-overs or downloads the app made in its own folder
 * (on the other computer, which Relink cannot reach).
 */
describe('the offline bar: what was made on the other computer', () => {
  const missing = (id: string, path: string): MediaAsset => ({ ...TALK, id, path, offline: true })
  const withAssets = (assets: MediaAsset[]): void => {
    useEditor.setState({ ...useEditor.getInitialState(), project: { ...emptyProject(), assets }, helperStatus: null })
  }
  const line = (html: string): string | null => /data-pool-made-elsewhere="[^"]*"[^>]*>([^<]*)</.exec(html)?.[1] ?? null

  it('counts the voice-overs and downloads among the missing files, in the plural', () => {
    withAssets([
      missing('v', 'C:\\Users\\Ravi Kumar\\AppData\\Roaming\\3dit\\voiceover\\take.wav'),
      missing('d', '/Users/Ravi Kumar/Library/Application Support/3dit/downloads/x.mp4'),
      missing('m', '/Users/Ravi Kumar/Movies/ceremony.mp4')
    ])
    const html = render()
    expect(html).toContain('3 files missing')
    expect(line(html)?.replace(/&gt;/g, '>')).toBe(
      '2 of them are voice-overs or downloads, which 3dit keeps in its own folder. To bring them from another computer, copy the voiceover and downloads folders from there (Help > Show Logs opens the folder next to them), then press Relink and pick the folder you copied them into.'
    )
  })

  it('one, in the singular', () => {
    withAssets([missing('v', '/Users/Ravi Kumar/Library/Application Support/3dit/voiceover/take.wav')])
    expect(line(render())?.replace(/&gt;/g, '>')).toBe(
      '1 of them is a voice-over or download, which 3dit keeps in its own folder. To bring it from another computer, copy the voiceover and downloads folders from there (Help > Show Logs opens the folder next to them), then press Relink and pick the folder you copied them into.'
    )
  })

  it('the halves of a split sound are counted apart, since nobody has to copy them: pressing Split makes them again', () => {
    const stems = '/Users/Ravi Kumar/Library/Application Support/3dit/stems/'
    withAssets([
      { ...TALK, id: 'song' },
      missing('v', '/Users/Ravi Kumar/Library/Application Support/3dit/voiceover/take.wav'),
      { ...missing('h1', `${stems}1111111111111111.vocals.wav`), half: { of: 'song', part: 'vocals', fromMs: 0 } },
      { ...missing('h2', `${stems}1111111111111111.music.wav`), half: { of: 'song', part: 'music', fromMs: 0 } }
    ])
    const words = line(render())!
    expect(words).toMatch(/^1 of them is a voice-over or download/)
    expect(words).toMatch(/2 of them are the Vocals and Music of a sound that was split\. .*press Split vocals and music\.$/)
  })

  it('but not once their sound has left the project: no menu has Split on them then', () => {
    const stems = '/Users/Ravi Kumar/Library/Application Support/3dit/stems/'
    withAssets((['vocals', 'music'] as const).map((part) => ({ ...missing(part, `${stems}1111111111111111.${part}.wav`), half: { of: 'song', part, fromMs: 0 } })))
    const words = line(render())!
    expect(words).toMatch(/^2 of them are the Vocals and Music of a sound that is no longer in this project/)
    expect(words).not.toContain('press Split')
  })

  it('no line when none of the missing files was made in the app’s folder', () => {
    withAssets([missing('m', '/Users/Ravi Kumar/Movies/voiceover/ceremony.mp4')])
    const html = render()
    expect(html).toContain('1 file missing')
    expect(html).not.toContain('data-pool-made-elsewhere')
  })
})

/*
 * A big drop or Upload says it is working (POLISH.md Round 6 item 5): one
 * line under the Upload button, OUTSIDE it, while the store's `importing`
 * count is above nought. The button's own words stay "Upload"
 * (tests/oneClickWiring.test.ts holds its shape).
 */
describe('the line under Upload while files are imported', () => {
  const importingAt = (n: number): string => {
    useEditor.setState({ ...useEditor.getInitialState(), project: emptyProject(), importing: n })
    return render()
  }
  /** The Upload button, whole: its opening tag to its closing one. */
  const uploadButton = (html: string): string => {
    const found = [...html.matchAll(/<button[^>]*>(?:(?!<\/button>).)*<\/button>/g)].map((m) => m[0]).filter((b) => />Upload<\/span>/.test(b))
    expect(found, 'one Upload button').toHaveLength(1)
    return found[0]
  }

  it('says "Importing 1 file…" and "Importing 300 files…", outside the button, whose words stay "Upload"', () => {
    for (const [n, words] of [[1, 'Importing 1 file…'], [300, 'Importing 300 files…']] as const) {
      const html = importingAt(n)
      expect([...html.matchAll(new RegExp(`>${words}<`, 'g'))], words).toHaveLength(1)
      const button = uploadButton(html)
      expect(button).not.toContain('Importing')
      expect(button.replace(/<[^>]+>/g, '')).toBe('Upload')
      // The line comes after the button, not inside it.
      expect(html.indexOf(words)).toBeGreaterThan(html.indexOf(button) + button.length - 1)
    }
  })

  it('says nothing when no import runs', () => {
    const html = importingAt(0)
    expect(html).not.toContain('Importing')
    expect(html).not.toContain('data-pool-importing')
    expect(uploadButton(html).replace(/<[^>]+>/g, '')).toBe('Upload')
  })
})

/*
 * The tile's caption button only where there is sound to transcribe
 * (fine-tuning Round 6, item 12; shared/timeline.ts `hasSound`), or where the
 * file has words already: a link's, landed on a file whatever its sound.
 */
describe('the tile’s caption button and sound', () => {
  const SILENT: MediaAsset = { ...TALK, id: 'silent', path: '/media/screen.mov', name: 'screen.mov', hasAudio: false }
  const PHOTO: MediaAsset = { ...TALK, id: 'photo', path: '/media/p.jpg', name: 'p.jpg', kind: 'image', fps: null, hasAudio: false }
  const MUSIC: MediaAsset = { ...TALK, id: 'song', path: '/media/song.mp3', name: 'song.mp3', kind: 'audio', hasVideo: false, width: null, height: null }
  const WORDS = { assetId: 'silent', language: 'en', model: 'test', durationMs: 1, words: [], segments: [] }
  /** The caption buttons drawn for one file: the buttons whose title is about transcribing. */
  const captionButtons = (asset: MediaAsset, transcribed = false): string[] => {
    useEditor.setState({
      ...useEditor.getInitialState(),
      project: { ...emptyProject(), assets: [asset], transcripts: transcribed ? { [asset.id]: { ...WORDS, assetId: asset.id } } : {} },
      helperStatus: ready([SIDECAR_METHODS.transcribe]),
      speechModel: { ...SPEECH, present: true },
      speechChoice: 'small'
    })
    return [...render().matchAll(/<button[^>]*>/g)].map((m) => m[0]).filter((b) => /title="(?:Transcribe|Transcribed)/.test(b))
  }

  it('is drawn for a video with sound and for music', () => {
    expect(captionButtons(TALK)).toHaveLength(1)
    expect(captionButtons(MUSIC)).toHaveLength(1)
  })

  it('is not drawn for a photo or a silent video', () => {
    expect(captionButtons(PHOTO)).toHaveLength(0)
    // MUTATION (the button back on `asset.kind !== 'image'` alone): fails here.
    expect(captionButtons(SILENT)).toHaveLength(0)
  })

  it('is drawn for a silent video that has a transcript, as "Transcribed"', () => {
    const found = captionButtons(SILENT, true)
    // MUTATION (hasSound alone, the transcript not read): fails here.
    expect(found).toHaveLength(1)
    expect(found[0]).toContain('title="Transcribed — click to redo"')
  })
})

/*
 * A video this computer's preview cannot show (fine-tuning Round 6, item 1):
 * the pool's thumbnail says "No preview" (the Offline badge's shape, not red)
 * once the store has it marked; Offline still wins; a playing file has
 * neither. The thumbnail's <video> reads the same two signals the preview
 * does, and its one load is the plain one.
 */
describe('the thumbnail of a video the preview cannot show', () => {
  const thumb = (asset: MediaAsset): string => renderToStaticMarkup(createElement(Thumbnail, { asset }))
  beforeEach(() => {
    useEditor.setState({ ...useEditor.getInitialState(), project: { ...emptyProject(), assets: [TALK] } })
  })

  it('a file that plays: its picture, no badge', () => {
    const html = thumb(TALK)
    expect(html).toContain('<video')
    expect(html).toContain('data-forge-plain="1"')
    expect(html).not.toContain(NO_PREVIEW)
    expect(html).not.toContain('Offline')
  })

  it('a marked file: the Film icon and "No preview", no <video>', async () => {
    await state().markUnplayable(TALK)
    const html = thumb(TALK)
    expect([...html.matchAll(new RegExp(`>${NO_PREVIEW}<`, 'g'))]).toHaveLength(1)
    expect(html).not.toContain('<video')
    expect(html).not.toContain('red')
  })

  it('Offline wins over a mark', () => {
    useEditor.setState({ unplayable: { [unplayableKey(TALK)]: true } })
    const html = thumb({ ...TALK, offline: true })
    expect(html).toContain('Offline')
    expect(html).not.toContain(NO_PREVIEW)
  })

  it('the mark carries the path: the same file relinked elsewhere is not marked', async () => {
    await state().markUnplayable(TALK)
    // MUTATION (unplayableKey by the asset's id alone): fails here.
    expect(thumb({ ...TALK, path: '/media/moved/talk.mp4' })).not.toContain(NO_PREVIEW)
  })

  it('its own <video> marks the file on a refused load or a picture-less one, and never on an abort', async () => {
    const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0))
    const video = (): Record<string, unknown> => {
      const found: Record<string, unknown>[] = []
      const walk = (node: ReactNode): void => {
        if (!isValidElement(node)) return
        const props = node.props as Record<string, unknown> & { children?: ReactNode }
        if (node.type === 'video') found.push(props)
        ;([] as ReactNode[]).concat(props.children ?? []).forEach(walk)
      }
      walk(Thumbnail({ asset: TALK }))
      expect(found).toHaveLength(1)
      return found[0]
    }
    const event = (error: number | null, videoWidth: number) => ({ currentTarget: { dataset: { forgePlain: '1' }, error: error === null ? null : { code: error }, videoWidth } })
    ;(video().onError as (e: unknown) => void)(event(1, 0))
    await settle()
    expect(state().unplayable).toEqual({})
    ;(video().onLoadedMetadata as (e: unknown) => void)(event(null, 1920))
    await settle()
    expect(state().unplayable).toEqual({})
    ;(video().onError as (e: unknown) => void)(event(4, 0))
    await settle()
    expect(state().unplayable).toEqual({ [unplayableKey(TALK)]: true })
    useEditor.setState({ unplayable: {}, unplayableAsked: {} })
    ;(video().onLoadedMetadata as (e: unknown) => void)(event(null, 0))
    await settle()
    expect(state().unplayable).toEqual({ [unplayableKey(TALK)]: true })
  })

  it('a file that went missing in the session (the probe answers a failure) is never "No preview"', async () => {
    forge.probe.mockImplementationOnce(async (paths: string[]) => ({ assets: [], failed: paths.map((path) => ({ path, error: 'gone' })) }))
    const props = (Thumbnail({ asset: TALK }) as { props: Record<string, unknown> }).props
    ;(props.onError as (e: unknown) => void)({ currentTarget: { dataset: { forgePlain: '1' }, error: { code: 4 }, videoWidth: 0 } })
    await new Promise((r) => setTimeout(r, 0))
    expect(state().unplayable).toEqual({})
    expect(thumb(TALK)).not.toContain(NO_PREVIEW)
    expect(thumb(TALK)).toContain('<video')
  })
})
