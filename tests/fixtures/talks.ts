import { lines } from './madeUpTalk'

/*
 * Eight talks nobody gave, written the way people speak into a phone: with
 * "um", sentences broken off, a list, a number said twice, no marks at all.
 * The rule that picks the posters is read over them, line by line.
 */
export const TALKS: Readonly<Record<string, string>> = {
  photographer: [
    'Hey guys, so, um, I want to tell you about the worst day of my career. I shot a wedding in Goa, three hundred guests, beautiful light, everything was',
    'perfect. And then I got home and the card was dead. Eleven hundred photos, gone. I called the couple and I cried on the phone, honestly. So here is',
    "what I do now. First, I shoot on two cards at the same time. Second, I copy everything the same night, even if it's two in the morning. Third, I never",
    "delete anything until the album is printed. It costs me maybe forty dollars a month in drives. Forty dollars. That's nothing compared to losing a",
    "client's wedding. If you shoot weddings, please, buy a second card today. Thanks for watching, see you in the next one."
  ].join(' '),
  gym: [
    "Okay so everybody asks me how I lost eighteen kilos. And they want me to say it was some supplement. It wasn't. I didn't take a single supplement for",
    'the first six months. What I did was boring. I walked ten thousand steps every single day, rain or not. I ate a hundred and twenty grams of protein,',
    "and I stopped drinking my calories. That's it. Did I go to the gym? Yes, three times a week, forty five minutes, not two hours. People think more is",
    "better. More is not better. Better is better. And sleep, guys, sleep, if you sleep five hours you're just wasting your training. The truth is nobody",
    "wants to hear this because you can't sell it. Consistency beats intensity every time. So start with the walk, and do it for thirty days, and then tell",
    "me it doesn't work."
  ].join(' '),
  cook: [
    "So today we are making my grandmother's dal, and it's going to take about forty minutes, but most of that is just waiting. You need one cup of toor",
    "dal, wash it, wash it three times until the water is clear. People skip this. Don't skip this. Now the pressure cooker, three whistles, medium flame.",
    "While that's going we make the tadka. Two spoons of ghee, and I mean real ghee, not oil. Cumin first, let it crackle, then garlic, then the red",
    'chilli. The biggest mistake is burning the garlic. If the garlic goes brown, throw it away and start again, because the whole dal will taste bitter.',
    'Low heat, always low heat. Now the salt. I put the salt at the end, not at the beginning, because salt makes the dal hard. My grandmother told me that',
    "when I was nine. Pour the tadka on top, close the lid, and wait five minutes. Don't open it! That smell has to go into the dal. Serve it with rice, a",
    "little lemon, and that's it. If you make it, send me a photo, I love seeing your kitchens."
  ].join(' '),
  teacher: [
    "Right, let's talk about how to study, because most of my students do it wrong. I've been teaching for fourteen years and every year I see the same",
    'thing. They read the chapter, they read it again, they underline everything in yellow, and then they feel ready. And then they fail. Why? Because',
    "reading again feels like learning, but it isn't. Your brain just recognises the page. Recognising is not remembering. So what works? Close the book.",
    'Write down everything you remember on an empty page. It will feel terrible. Good. That feeling is the learning. There was a study, I think in two',
    'thousand and eight, where one group read a text four times and the other group read it once and tested themselves. A week later the second group',
    "remembered fifty percent more. Fifty percent, with less time. The second thing is spacing. Don't study physics for five hours on Sunday. Study it for",
    'one hour, five days. Same five hours. Completely different result. And the third thing, and this is the one nobody does, explain it to somebody. Your',
    "little brother, your mother, the dog, I don't care. If you can't explain it simply, you don't understand it yet. I had a student, Ravi, he failed",
    'maths twice, and he started teaching his cousin every evening. He got ninety one in the final exam. Ninety one! He was not smarter than before. He was',
    "just testing himself every day without knowing it. So this week, one chapter, close the book, write it down. Try it once. And if it doesn't work, come",
    'and shout at me, my office is always open.'
  ].join(' '),
  nonumbers: [
    'I used to be scared of silence. In every meeting I would fill it, I would talk and talk, because I thought silence meant I had failed. Then a client',
    'told me something I never forgot. She said, you sold me when you stopped talking. That changed everything for me. Now I ask a question and I wait. It',
    'feels strange at the beginning. People look at you. But then they tell you what they really want, not what they think you want to hear. Listening is',
    'not waiting for your turn. Listening is being ready to be wrong. My father was a quiet man and I always thought he had nothing to say. He was',
    "listening the whole time. If you want people to trust you, talk less. That's really all I wanted to share."
  ].join(' '),
  onesentence: [
    'so basically what happened was I had this client who wanted the photos the next morning and I said yes because I was new and I was afraid to say no',
    'and I sat there all night editing four hundred pictures with coffee and no food and when I sent them she said thank you so much and then she never',
    'paid me and I learned that day that you always take a deposit before you touch the camera and you write it down and both people sign it and if',
    'somebody is not ready to pay half before the shoot they are not going to pay you after the shoot either and that is the whole lesson'
  ].join(' '),
  hands: [
    "Quick tip for your reels. The first two seconds decide everything. If nothing moves in the first two seconds, they're gone. So don't start with hello.",
    "Don't start with your name. Start with the thing itself. Show the cake, show the result, show the before and after. Then tell them how. I posted the",
    'same video twice, once with an intro and once without. The one without got a hundred and forty thousand views. The other one? Nine hundred. Same',
    "video. So what's your first second going to be?"
  ].join(' '),
  baker: lines().map((l) => l.text).join(' ')
}
