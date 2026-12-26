import { describe, expect, it } from 'vitest'
import { digitsIn, readMessage, wantOf, type Want } from '@shared/phoneMessage'

/** What a phone's message is read as: whose it is, and what it asks for. */

const ID = 'dQw4w9WgXcQ'
const ID2 = 'bvz_zK5ZxpM'
const want = (text: string, links: string[] = []): Want => wantOf({ text, links })
const video = (ids: string | string[], question: string | null = null, more = false): Want => ({ is: 'videos', ids: [ids].flat(), more, question })

describe('the video a message names', () => {
  it.each<[string, Want]>([
    [`https://youtu.be/${ID}`, video(ID)],
    [`https://youtu.be/${ID}?si=AbC_d-1&t=83`, video(ID)],
    [`youtu.be/${ID}`, video(ID)],
    [`www.youtube.com/watch?v=${ID}`, video(ID)],
    [`https://m.youtube.com/watch?v=${ID}&t=1h2m3s`, video(ID)],
    [`https://www.youtube.com/watch?v=${ID}&list=PL123&index=4`, video(ID)],
    [`https://youtube.com/shorts/${ID}?feature=share`, video(ID)],
    [`https://www.youtube.com/live/${ID}?si=x`, video(ID)],
    [`https://music.youtube.com/watch?v=${ID}`, video(ID)],
    [`HTTPS://YOUTU.BE/${ID}`, video(ID)],
    // What YouTube's own Share writes beside it is no question, a title with a question mark in it aside.
    [`Check out this video (https://youtu.be/${ID}).`, video(ID)],
    [`Look at this:\nhttps://youtu.be/${ID}\nsent from my phone`, video(ID)],
    [`https://youtu.be/${ID} what does he say about money?`, video(ID, 'what does he say about money?')],
    [`https://youtu.be/${ID}\ntell me about the price`, video(ID, 'tell me about the price')],
    [`https://youtu.be/${ID}, https://youtu.be/${ID2}`, video([ID, ID2])],
    [`https://youtu.be/${ID} https://youtu.be/${ID}`, video(ID)],
    [`ఈ వీడియో చూడు https://youtu.be/${ID} దీనిలో ఏముంది?`, video(ID, 'ఈ వీడియో చూడు దీనిలో ఏముంది?')],
    [`https://user:pw@www.youtube.com/watch?v=${ID}`, video(ID)],
    [`-o /etc/passwd https://youtu.be/${ID}`, video(ID)],
    ['https://www.youtube.com/playlist?list=PL123', { is: 'list' }],
    ['https://www.youtube.com/@someone', { is: 'list' }],
    ['https://www.youtube.com/@someone/shorts', { is: 'list' }],
    ['https://www.instagram.com/reel/abc/', { is: 'elsewhere' }],
    ['instagram.com/reel/abc/', { is: 'elsewhere' }],
    ['http://192.168.1.1/admin', { is: 'elsewhere' }],
    ['http://localhost:11434', { is: 'elsewhere' }],
    ['file:///etc/passwd', { is: 'question' }],
    [`https://evil.example/watch?v=${ID}`, { is: 'elsewhere' }],
    [`https://www.youtube.com.evil.example/watch?v=${ID}`, { is: 'elsewhere' }],
    // YouTube's own, and no video in it.
    [`https://youtu.be/${ID.slice(0, 9)}`, { is: 'noVideo' }],
    ['https://www.youtube.com/watch?v=dQw4w9', { is: 'noVideo' }],
    ['https://youtube.com/clip/UgkxMadeUpClip', { is: 'noVideo' }],
    ['youtube.com/post/UgkxMadeUpPost', { is: 'noVideo' }],
    ['https://www.youtube.com/', { is: 'noVideo' }],
    [`https://www.youtube-nocookie.com/embed/${ID}`, { is: 'noVideo' }],
    ['https://notyoutube.com/clip/x', { is: 'elsewhere' }],
    ['what did he say about youtube.com?', { is: 'question' }],
    ['mail me at a@youtube.com/x', { is: 'question' }]
  ])('%s', (text, is) => {
    expect(want(text)).toEqual(is)
  })

  it('also one hidden behind words, as a forwarded message has them', () => {
    expect(want('the talk I told you about', [`https://youtu.be/${ID}`])).toEqual(video(ID))
    expect(want('a page', ['https://example.com/x'])).toEqual({ is: 'elsewhere' })
  })

  /* A question that is not heard here is lost without a word: the person gets the points and waits. */
  it.each([
    'anything about politics', 'something on trump', 'funniest part', 'any politics in this', 'please tell me what he says about the salt', 'tell me what he says about the salt',
    'or did they say anything about politics', 'in this what did they say about money', 'i want to know about the war', 'I would like to hear about his mother', 'and what does he say of his father',
    'give me 5 points about ai', 'have they spoken of the rent', 'क्या राजनीति की बात हुई'
  ])('a question beside it without a question mark: %s', (question) => {
    expect(want(`https://youtu.be/${ID} ${question}`)).toEqual(video(ID, question))
    expect(want(`${question}\nhttps://youtu.be/${ID}`)).toEqual(video(ID, question))
  })

  it.each([
    'Check out this video', 'Look at this: sent from my phone', 'have a look', 'have a watch when you can', 'give it a listen', 'Everything You Need To Know About Bread', 'Every Day Bread', 'Some People Never Sleep',
    'The Baker Of The Valley | Slow Mornings', 'more', 'the other points', 'this one', 'hi', 'watch this please', 'और देखो'
  ])('a title or a note beside it is no question: %s', (note) => {
    expect(want(`${note} https://youtu.be/${ID}`)).toEqual(video(ID))
  })

  it('three at most, and it says that there were more', () => {
    const four = ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc', 'ddddddddddd']
    expect(want(four.map((id) => `https://youtu.be/${id}`).join(' '))).toEqual(video(four.slice(0, 3), null, true))
  })

  it('only ever an id leaves: never an address, whatever stands in it', () => {
    for (const [text] of [[`https://youtu.be/${ID}?x=$(rm)`], [`https://www.youtube.com/watch?v=${ID}&redirect=http://127.0.0.1:1/`]]) {
      const got = want(text)
      expect(got).toEqual(video(ID))
    }
  })
})

describe('what a message without one asks for', () => {
  it.each<[Want['is'], string[]]>([
    [
      'stop',
      ['stop', 'Stop', '/stop', 'STOP!', 'stop it', ' stop please. ', 'stop reading', 'please stop', 'stop pls', 'Ok, stop', 'stop stop', 'cancel', '/cancel', 'cancel that', 'stop the video', 'can you stop please', 'stop, stop!!']
    ],
    ['hello', ['/start', '/help', '/start abc', '/what is this', '/next video', '/', 'help', 'Help!', 'start', 'who are you?', 'what can you do', 'how does this work?']],
    ['clip', ['send me the third one as a clip', 'clip the part about flour', 'please make a reel of that', 'can you cut a short from the start?', 'give me the clip']],
    // About a clip, or about this short: a question for all that.
    // "Short" is a thing only where nothing comes after it that is.
    ['clip', ['make a short', 'send me a short from the start', 'cut a short of the part about flour please', 'make 3 shorts from this', 'make a short video of the storm']],
    [
      'question',
      [
        'give me a short summary', 'make it short', 'can you give a short answer: what did he say about salt?', 'send me a short summary please', 'give the short version', 'give me short notes', 'make a short summary', 'give me the points in short'
      ]
    ],
    ['question', ['why did he stop?', 'when did they cancel the show?', 'cancel culture, what did he say on it?', 'stop the war, did he say that?', 'how does this work with yeast?', 'who are you in the story?', 'what can you do with old bread?', 'start of the war']],
    ['question', ['give me the main points of this short', 'what clip does he show?', 'get me the points from the clip', 'when does he stop smoking?', 'stop loss, what did he say on it?', 'did he say anything about reels?']],
    ['chat', ['thanks', 'Thank you so much!', 'ok', '👍', 'hello', 'नमस्ते', 'ధన్యవాదాలు', 'ok thanks 🙏', '…', '?']],
    [
      'chat',
      ['thanks bro', 'thank you bro', 'thanku', 'tq', 'ok bro', 'good job', 'nice one', 'superb', 'haha', 'hahaha 😂', 'lol', 'hmm', 'thanks sir', 'ok man', 'thank you dear', 'cool buddy', 'are you there?', 'is it done?', 'well done!']
    ],
    ['noWords', ['', '   ']],
    [
      'question',
      [
        // The owner's own three, word for word.
        'for the smallest one python tutorial what are the important points to rememeber  from this link?',
        'from the comedy link which part is most funny one ?',
        'what are the final take aways ? or did they anything out politics?',
        'more', 'More please!', 'send the rest', 'the other points', '/more', 'keep going', 'what else?', '/next',
        'yeast',
        'yes or no, does he like it?',
        'उसने पैसे के बारे में क्या कहा?'
      ]
    ]
  ])('%s', (is, texts) => {
    for (const text of texts) expect(want(text).is, text).toBe(is)
  })
})

describe('the six digits', () => {
  it('are a message that is nothing else, a space in the middle allowed', () => {
    for (const text of ['482913', '482 913', ' 482913 ', '482913\n']) expect(digitsIn(text), text).toBe('482913')
    for (const text of ['48291', '4829131', 'my code is 482913', '482913 482914', '482-913', '４８２９１３', '', '4 8 2 9 1 3', Array(585).fill('482913').join(' ')]) expect(digitsIn(text), text.slice(0, 30)).toBeNull()
  })
})

describe('whose message it is', () => {
  const from = { id: 501, is_bot: false, first_name: 'Priya', last_name: 'R' }
  const chat = { id: 501, type: 'private', first_name: 'Priya' }
  const good = { message_id: 7, from, chat, date: 1, text: 'hello' }

  it('a person’s in their own chat', () => {
    expect(readMessage({ update_id: 1, message: good })).toEqual({ chat: 501, name: 'Priya R', message: { id: 7, text: 'hello', links: [], replyTo: null } })
  })

  it('never one of a group, a channel, a bot, a business or a guest, though its chat has the same number', () => {
    const others = {
      'a group': { ...good, chat: { ...chat, type: 'group' } },
      'a group’s own number': { ...good, chat: { id: -501, type: 'supergroup' } },
      'a bot': { ...good, from: { ...from, is_bot: true } },
      'somebody else': { ...good, from: { ...from, id: 9 } },
      'a business chat': { ...good, business_connection_id: 'x' },
      'a guest': { ...good, guest_query_id: 'x' },
      'nobody': { ...good, from: undefined }
    }
    for (const [who, message] of Object.entries(others)) expect(readMessage({ update_id: 1, message }), who).toBeNull()
    for (const update of [{ edited_message: good }, { business_message: good }, { channel_post: good }, { callback_query: { message: good } }]) expect(readMessage({ update_id: 1, ...update })).toBeNull()
  })

  it('is read as a stranger’s: anything at all may stand in it', () => {
    for (const update of [null, undefined, 7, 'x', [], {}, { message: null }, { message: [] }, { message: { ...good, message_id: 'x' } }, { message: { ...good, message_id: -1 } }, { message: { ...good, chat: null } }, { message: { ...good, chat: { ...chat, id: '501' } } }, { message: { ...good, chat: { ...chat, id: 1e300 } } }]) expect(readMessage(update)).toBeNull()
    expect(readMessage({ message: { ...good, text: 5, entities: 'x', caption_entities: [null, 5, { type: 'text_link' }], reply_to_message: 'x', from: { ...from, first_name: {}, last_name: 3 } } })).toEqual({ chat: 501, name: '', message: { id: 7, text: '', links: [], replyTo: null } })
  })

  it('the words of a photo, a link behind words, and the message it answers', () => {
    const photo = (caption: string): string | undefined => readMessage({ message: { ...good, text: undefined, photo: [{}], caption } })?.message.text
    expect(photo(`what is this https://youtu.be/${ID}`)).toBe(`what is this https://youtu.be/${ID}`)
    // Nobody here sees the photo, so words about it are not asked of a video.
    expect(photo('what is this')).toBe('')
    const got = readMessage({
      message: { ...good, text: undefined, photo: [{}], caption: 'look', caption_entities: [{ type: 'text_link', offset: 0, length: 4, url: `https://youtu.be/${ID}` }, { type: 'bold', offset: 0, length: 4 }], reply_to_message: { message_id: 3 } }
    })
    expect(got?.message).toEqual({ id: 7, text: 'look', links: [`https://youtu.be/${ID}`], replyTo: 3 })
  })

  it('what Telegram writes into the chat by itself is no message; a voice message is one, with no words', () => {
    for (const field of ['pinned_message', 'message_auto_delete_timer_changed', 'chat_background_set', 'write_access_allowed']) expect(readMessage({ message: { ...good, text: undefined, [field]: {} } }), field).toBeNull()
    for (const field of ['voice', 'photo', 'sticker', 'a_kind_of_next_year']) expect(readMessage({ message: { ...good, text: undefined, [field]: {} } })?.message.text, field).toBe('')
  })
})
