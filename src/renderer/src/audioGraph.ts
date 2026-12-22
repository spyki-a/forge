/**
 * The preview's mixer.
 *
 * Until this existed, every audio element played at `element.volume = clip.volume`
 * and nothing else: no envelope, no fades, no crossfade at an overlap, no
 * ducking under dialogue. So the one judgement people make while editing — *is
 * the music too loud under the voice* — could only be made by exporting, and
 * every level decision was taken against a mix that was not the mix.
 *
 * The shape is the ordinary one:
 *
 *     element → MediaElementAudioSourceNode → (voice) → clip gain → track gain
 *                                                                      ↓
 *                                    destination ← analyser ← master gain
 *
 * The voice is there only while a clip has one (voiceGraph.ts), and before the
 * level, as in the export.
 *
 * `element.volume` stays at 1 throughout. Every level is a `GainNode`, because
 * levels have to multiply — a clip's envelope times its fade times its track's
 * duck — and an element's own volume cannot participate in that.
 *
 * Two things a browser forces on this. A `MediaElementAudioSourceNode` can be
 * created only ONCE per element and permanently reroutes it, so the map of them
 * is the authority on what has been connected and an element that has been
 * through here can never go back to playing on its own. And an `AudioContext`
 * starts suspended until a gesture, so `resume()` is called on every play
 * rather than once at construction.
 */

import { DUCK, duckStep } from '@shared/render/duck'
import { voiceById, type VoiceEffect, type VoiceId } from '@shared/render/voice'
import { connectVoice, pitchBuffer } from './voiceGraph'

/**
 * How long a clip's voice stays wired after it was last asked for, in seconds.
 * Longer than the shifter's delay, so the end of a clip rings out: the next
 * half of a split starts up to that much late.
 */
const VOICE_REST = 0.5

/** A level meter's reading, for the transport's meters. */
export interface Levels {
  /** 0..1, the loudest sample in the last analysis window. */
  peak: number
  /** The ducker's current gain, 1 when nothing is being pushed down. */
  duck: number
  /**
   * Each track's own peak, measured AFTER its gain — so a muted or un-soloed
   * track reads silent, which is what its meter should say.
   */
  tracks: Record<string, number>
}

interface ClipNodes {
  /** The element `source` was made from: a clip that comes back has a new one. */
  element: HTMLMediaElement
  /** The track whose gain `gain` feeds now. */
  trackId: string
  source: MediaElementAudioSourceNode
  gain: GainNode
  /** No level written yet: the first one is set at once, not glided to. */
  fresh: boolean
  /** The voice wired between `source` and `gain`, if one is. */
  voice: { id: VoiceId; askedAt: number; stop: () => void } | null
}

export class PreviewMixer {
  private context: AudioContext | null = null
  private master: GainNode | null = null
  private analyser: AnalyserNode | null = null
  /** Reads the dialogue sum only, which is what the duck is keyed off. */
  private keyAnalyser: AnalyserNode | null = null
  private keyBus: GainNode | null = null
  private duckBus: GainNode | null = null

  private readonly clips = new Map<string, ClipNodes>()
  private readonly tracks = new Map<string, GainNode>()
  /** One analyser per track, tapped off its gain, for the track meters. */
  private readonly taps = new Map<string, AnalyserNode>()
  /** Clips with a voice wired now. */
  private readonly voiced = new Set<string>()
  /** The shifter's control lap, one per pitch, for this context. */
  private readonly laps = new Map<number, AudioBuffer>()

  private duckGain = 1
  private lastStep = 0
  // Explicitly over an ArrayBuffer: `getFloatTimeDomainData` will not take a
  // view onto a SharedArrayBuffer, which is what the bare type allows.
  private samples: Float32Array<ArrayBuffer> | null = null

  /**
   * Built on first use, not at construction.
   *
   * Creating an AudioContext before a gesture leaves it suspended and, in some
   * browsers, logs a warning on every load of an editor that may never play
   * anything.
   */
  private ensure(): AudioContext | null {
    if (this.context) return this.context
    const Ctor: typeof AudioContext | undefined =
      typeof window === 'undefined'
        ? undefined
        : window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext
    if (!Ctor) return null

    const context = new Ctor()
    const master = context.createGain()
    const analyser = context.createAnalyser()
    analyser.fftSize = 1024

    /*
     * The dialogue bus is a DEAD END that only the key analyser listens to.
     *
     * Dialogue reaches the speakers through its own track gain like everything
     * else; this is a second, silent copy purely so the ducker has something to
     * measure — the same split the render makes with `asplit=2[dia_out][dia_key]`.
     * Its gain is zero so nothing is heard twice.
     */
    const keyBus = context.createGain()
    keyBus.gain.value = 1
    const keyAnalyser = context.createAnalyser()
    keyAnalyser.fftSize = 1024
    keyBus.connect(keyAnalyser)

    // Music passes through here so the follower has one place to write.
    const duckBus = context.createGain()
    duckBus.gain.value = 1
    duckBus.connect(master)

    master.connect(analyser)
    analyser.connect(context.destination)

    this.context = context
    this.master = master
    this.analyser = analyser
    this.keyAnalyser = keyAnalyser
    this.keyBus = keyBus
    this.duckBus = duckBus
    this.samples = new Float32Array(analyser.fftSize)
    return context
  }

  /** Let the context run. Browsers keep it suspended until a gesture. */
  resume(): void {
    const context = this.ensure()
    if (context?.state === 'suspended') void context.resume().catch(() => undefined)
  }

  /**
   * Route one element through the graph, once.
   *
   * Asked again for a clip it knows, it answers for the element and the track
   * it is given. Another element means the clip's old one is gone (released
   * far from the playhead, or deleted and brought back by Undo), so its nodes
   * go and the new one is wired; saying true to it left it playing outside the
   * mix at full volume. Another track moves only what the clip's gain feeds:
   * nothing before the gain is touched.
   *
   * `kind` decides which bus it joins: music is ducked, dialogue is measured,
   * everything else goes straight to master. Returns false when the browser
   * refuses — a cross-origin element, most often — and the caller then leaves
   * `element.volume` doing the job it did before.
   */
  attach(clipId: string, element: HTMLMediaElement, trackId: string): boolean {
    const context = this.ensure()
    if (!context || !this.master) return false
    const known = this.clips.get(clipId)
    if (known && known.element === element) {
      if (known.trackId !== trackId) {
        known.gain.disconnect()
        known.gain.connect(this.trackGain(trackId))
        known.trackId = trackId
      }
      return true
    }
    if (known) this.forget(clipId)

    try {
      const source = context.createMediaElementSource(element)
      const gain = context.createGain()
      source.connect(gain)
      gain.connect(this.trackGain(trackId))
      // Volume lives in the graph now; leaving it on the element too would
      // apply every level twice.
      element.volume = 1
      this.clips.set(clipId, { element, trackId, source, gain, fresh: true, voice: null })
      return true
    } catch {
      return false
    }
  }

  private trackGain(trackId: string): GainNode {
    const existing = this.tracks.get(trackId)
    if (existing) return existing
    const context = this.ensure()!
    const gain = context.createGain()
    gain.connect(this.master!)
    /*
     * A meter tap per track, made with the track.
     *
     * A dead end, like the key bus: nothing downstream listens, so it costs
     * nothing audible. Chromium processes an AnalyserNode that has live inputs
     * whether or not its output goes anywhere, which is what makes a tap like
     * this possible at all.
     */
    const tap = context.createAnalyser()
    tap.fftSize = 1024
    gain.connect(tap)
    this.taps.set(trackId, tap)
    this.tracks.set(trackId, gain)
    return gain
  }

  /**
   * Where a track's sound goes, which is what makes ducking possible at all.
   *
   * Re-pointing rather than adding: a track that becomes music must stop
   * reaching master directly or it would be heard twice, once ducked and once
   * not.
   */
  routeTrack(trackId: string, role: 'music' | 'dialogue' | 'other'): void {
    if (!this.ensure()) return
    const gain = this.trackGain(trackId)
    gain.disconnect()
    /*
     * `disconnect()` takes the meter tap down with every other output, so it
     * goes back first. Forgetting this is a meter that works until the first
     * time a track is re-routed — which is every project load.
     */
    const tap = this.taps.get(trackId)
    if (tap) gain.connect(tap)
    if (role === 'music') gain.connect(this.duckBus!)
    else gain.connect(this.master!)
    // Dialogue additionally feeds the silent key bus, so the follower can hear
    // it without it being heard twice.
    if (role === 'dialogue') gain.connect(this.keyBus!)
  }

  setClipGain(clipId: string, value: number): void {
    const nodes = this.clips.get(clipId)
    if (!nodes) return
    const safe = Math.max(0, Math.min(4, value))
    /*
     * Ramped, not assigned.
     *
     * A gain written straight sixty times a second steps, and steps in a gain
     * are clicks — the very thing the fades exist to remove. A short ramp to
     * the next value is inaudible and makes the envelope continuous.
     *
     * Except the first: a gain is made at 1, so gliding from there gave a quiet
     * or a fading clip a short loud start each time its player was made.
     */
    const at = this.context!.currentTime
    if (nodes.fresh) {
      nodes.fresh = false
      nodes.gain.gain.setValueAtTime(safe, at)
      return
    }
    nodes.gain.gain.setTargetAtTime(safe, at, 0.01)
  }

  /**
   * The clip's voice, asked for on every synced frame it is heard on.
   *
   * No voice makes no node: the chain stays source to gain. The same voice
   * again only says that it is still wanted (`restVoices`).
   */
  setClipVoice(clipId: string, voice: VoiceEffect | undefined): void {
    const nodes = this.clips.get(clipId)
    if (!nodes) return
    const preset = voiceById(voice?.id)
    if (!preset && !nodes.voice) return
    const context = this.context!
    if (preset && nodes.voice?.id === preset.id) {
      nodes.voice.askedAt = context.currentTime
      return
    }
    // `disconnect()` drops everything the source fed, so it is wired again below, in the same call.
    nodes.source.disconnect()
    nodes.voice?.stop()
    nodes.voice = null
    this.voiced.delete(clipId)
    if (!preset) {
      nodes.source.connect(nodes.gain)
      return
    }
    const stop = connectVoice(context, nodes.source, nodes.gain, preset, (pitch) => {
      const lap = this.laps.get(pitch) ?? pitchBuffer(context, pitch)
      this.laps.set(pitch, lap)
      return lap
    })
    nodes.voice = { id: preset.id, askedAt: context.currentTime, stop }
    this.voiced.add(clipId)
  }

  /**
   * Take down the voices nobody has asked for lately.
   *
   * A split copies the voice, so a long talk cut into hundreds of pieces would
   * otherwise keep a shifter running for every piece played so far.
   */
  restVoices(): void {
    if (!this.context) return
    for (const clipId of [...this.voiced]) {
      const voice = this.clips.get(clipId)?.voice
      if (voice && this.context.currentTime - voice.askedAt > VOICE_REST) {
        this.setClipVoice(clipId, undefined)
      }
    }
  }

  setTrackGain(trackId: string, value: number): void {
    if (!this.ensure()) return
    const gain = this.trackGain(trackId)
    gain.gain.setTargetAtTime(Math.max(0, Math.min(4, value)), this.context!.currentTime, 0.01)
  }

  /** Detach a clip whose element is gone: deleted, or released far from the playhead. */
  forget(clipId: string): void {
    const nodes = this.clips.get(clipId)
    if (!nodes) return
    try {
      nodes.voice?.stop()
      nodes.source.disconnect()
      nodes.gain.disconnect()
    } catch {
      // A context that has already closed throws here and there is nothing to
      // clean up, which is the outcome either way.
    }
    this.voiced.delete(clipId)
    this.clips.delete(clipId)
  }

  has(clipId: string): boolean {
    return this.clips.has(clipId)
  }

  /**
   * Advance the ducker and read the meters. Called once per drawn frame.
   *
   * The level is the loudest sample in the analyser's window rather than an
   * RMS: a compressor keyed off speech has to react to the attack of a word,
   * and an averaged level arrives after it.
   */
  step(nowMs: number): Levels {
    if (!this.context || !this.analyser || !this.keyAnalyser || !this.samples) {
      return { peak: 0, duck: 1, tracks: {} }
    }
    const elapsed = this.lastStep === 0 ? 16 : Math.max(0, Math.min(250, nowMs - this.lastStep))
    this.lastStep = nowMs

    const peakOf = (node: AnalyserNode): number => {
      node.getFloatTimeDomainData(this.samples!)
      let peak = 0
      for (const sample of this.samples!) {
        const magnitude = Math.abs(sample)
        if (magnitude > peak) peak = magnitude
      }
      return peak
    }

    this.duckGain = duckStep(this.duckGain, peakOf(this.keyAnalyser), elapsed, DUCK)
    this.duckBus?.gain.setTargetAtTime(this.duckGain, this.context.currentTime, 0.01)

    const tracks: Record<string, number> = {}
    for (const [trackId, tap] of this.taps) tracks[trackId] = peakOf(tap)

    return { peak: peakOf(this.analyser), duck: this.duckGain, tracks }
  }

  close(): void {
    for (const id of [...this.clips.keys()]) this.forget(id)
    this.tracks.clear()
    this.taps.clear()
    this.laps.clear()
    void this.context?.close().catch(() => undefined)
    this.context = null
  }
}
