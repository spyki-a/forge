import { describe, it, expect, beforeEach } from 'vitest'
import { segmentIntoSentences, type Word } from '@shared/transcript'
import { emptyProject, type MediaAsset } from '@shared/timeline'
import { useEditor } from '../../src/renderer/src/store'

const words: Word[] = ['one', 'two', 'three.'].map((text, index) => ({ index, text, startMs: index * 300, endMs: index * 300 + 250, confidence: 0.8 }))

beforeEach(() => {
  useEditor.setState({
    project: { ...emptyProject(), transcripts: { v: { assetId: 'v', language: 'en', model: 'm', durationMs: 900, words, segments: segmentIntoSentences(words) } } },
    past: [],
    future: []
  })
})

describe('transcript editing in the store', () => {
  it('one correction is one history entry, and undo brings the word back', () => {
    useEditor.getState().editTranscriptWord('v', 1, 'too')
    expect(useEditor.getState().project.transcripts.v.words[1].text).toBe('too')
    expect(useEditor.getState().past).toHaveLength(1)
    useEditor.getState().undo()
    expect(useEditor.getState().project.transcripts.v.words[1].text).toBe('two')
  })

  it('a word put right on the Vocals of a split video is put right on the video too, as the one step', () => {
    useEditor.setState((s) => {
      const { v } = s.project.transcripts
      const vocals: MediaAsset = { id: 'sung', path: '/s.wav', name: 'v (vocals)', kind: 'audio', durationFrames: 27, width: null, height: null, fps: null, hasVideo: false, hasAudio: true, size: 1, half: { of: 'v', part: 'vocals', fromMs: 0 } }
      return { project: { ...s.project, assets: [vocals], transcripts: { v, sung: { ...v, assetId: 'sung' } } } }
    })
    useEditor.getState().editTranscriptWord('sung', 1, 'too')
    const words = (): string[] => ['v', 'sung'].map((id) => useEditor.getState().project.transcripts[id].words[1].text)
    expect(words()).toEqual(['too', 'too'])
    expect(useEditor.getState().past).toHaveLength(1)
    useEditor.getState().undo()
    expect(words()).toEqual(['two', 'two'])
  })

  it('a word left as it was makes no history', () => {
    useEditor.getState().editTranscriptWord('v', 1, 'two')
    expect(useEditor.getState().past).toHaveLength(0)
  })

  it('the vocabulary is kept, and cleared means gone', () => {
    useEditor.getState().setVocabulary('Priya, Arjun')
    expect(useEditor.getState().project.vocabulary).toBe('Priya, Arjun')
    useEditor.getState().setVocabulary('   ')
    expect('vocabulary' in useEditor.getState().project).toBe(false)
  })
})
