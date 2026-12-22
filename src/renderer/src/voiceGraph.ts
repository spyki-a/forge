/**
 * A clip's voice effect, live: the nodes between its source and its level.
 *
 * The presets are the export's own (render/voice.ts). Phone call and Radio are
 * the same two filters as the file's; the four pitch voices are a quicker
 * shifter than ffmpeg's, right in pitch and length and a little rougher.
 *
 * It takes a BaseAudioContext, so an OfflineAudioContext can render a voice
 * and have it measured without a sound card.
 */

import { BAND_Q_DB, pitchShiftLoop, type VoicePreset } from '@shared/render/voice'

/** The delay a tap has room for, in seconds. More than any preset asks for. */
export const DELAY_ROOM = 0.05

/** One lap of the shifter's controls at this context's own rate. */
export function pitchBuffer(context: BaseAudioContext, pitch: number): AudioBuffer {
  const loop = pitchShiftLoop(pitch, context.sampleRate)
  const buffer = context.createBuffer(loop.channels.length, loop.length, context.sampleRate)
  loop.channels.forEach((channel, i) => buffer.copyToChannel(channel, i))
  return buffer
}

/**
 * Wire `preset` between `input` and `output`.
 *
 * `bufferFor` answers with `pitchBuffer` for a pitch, so a caller with many
 * clips can keep one per pitch. What comes back takes the voice down: it stops
 * the control source, which otherwise runs for ever, and disconnects every
 * node made here. The caller disconnects `input`, which was not made here.
 */
export function connectVoice(
  context: BaseAudioContext,
  input: AudioNode,
  output: AudioNode,
  preset: VoicePreset,
  bufferFor: (pitch: number) => AudioBuffer
): () => void {
  if (preset.band) {
    const filter = (type: 'highpass' | 'lowpass', frequency: number): BiquadFilterNode => {
      const node = context.createBiquadFilter()
      node.type = type
      node.frequency.value = frequency
      node.Q.value = BAND_Q_DB
      return node
    }
    const high = filter('highpass', preset.band.low)
    const low = filter('lowpass', preset.band.high)
    input.connect(high)
    high.connect(low)
    low.connect(output)
    return () => {
      high.disconnect()
      low.disconnect()
    }
  }

  // The pitch voices. One looping source drives both taps, so they cannot drift apart.
  const control = context.createBufferSource()
  control.buffer = bufferFor(preset.pitch)
  control.loop = true
  const split = context.createChannelSplitter(4)
  control.connect(split)
  const made: AudioNode[] = [control, split]
  for (const tap of [0, 1]) {
    const delay = context.createDelay(DELAY_ROOM)
    const gain = context.createGain()
    // A param's own value is ADDED to what drives it.
    delay.delayTime.value = 0
    gain.gain.value = 0
    split.connect(delay.delayTime, tap * 2)
    split.connect(gain.gain, tap * 2 + 1)
    input.connect(delay)
    delay.connect(gain)
    gain.connect(output)
    made.push(delay, gain)
  }
  control.start()
  return () => {
    control.stop()
    for (const node of made) node.disconnect()
  }
}
