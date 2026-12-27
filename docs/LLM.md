# The LLM part

What Forge asks a model to do, and — more usefully — what it decided **not**
to ask. Most of this file is rejected options, because the expensive mistakes
here are the plausible ones, and every one below was argued for before it was
dropped.

The design was settled in conversation and written down because a conversation
does not survive a new session. The section at the end, **Built**, says how
much of it exists and what changed on the way — read that before assuming
anything here is still only a plan.

---

## What this is for

**Ads and product demos**, not sheet ⑦'s narration video. The user brings a
few images, maybe a short product clip, a piece of music and some product
info, and gets back a cut ad.

That target was chosen over "AI video generator" deliberately. **An ad is a
constrained format** — 15 to 30 seconds, with a known skeleton: hook, problem,
product, proof, call to action. Constrained formats can be automated. A film
cannot, which is why every "AI movie maker" is bad and why an ad tool is a
real product.

It also plays to what already exists here: beat sync, transitions, the
one-photo reel (which *is* product demonstration), captions, stickers.

---

## The rule: decide, don't generate

Every automation in this codebase is a rule that writes ordinary, visible,
editable clips — beat-sync reel, grid split, props on keywords. None is a
black box. The LLM belongs **inside that frame**, as a smarter rule, not as a
new content pipeline bolted alongside.

That is not only tidiness. Forge already *understands* the user's footage in
ways other editors do not: Whisper transcripts with word timings, beats and
drops, depth, shot boundaries. A model on top of that is not a generator, it
is an assistant that can read.

**The one exception is narration and copy, which is genuinely generation.**
That is the hard part, and §"Copy" below is about nothing else.

---

## The architecture

### Everything is a plan

The model emits a **validated JSON edit plan**. The app checks it whole, then
applies it in **one transaction**. Not a sequence of tool calls.

Four reasons, and the second is the one that settles it:

1. **Turn count.** A 30-second ad is ~40 operations. As tool calls that is 40
   round trips; on a local model, minutes. As a plan it is one generation.
2. **Undo is transactional here.** `begin`/`commit` already wrap a gesture
   into one undo entry. Forty tool calls are forty mutations, and a model that
   goes wrong at step 25 leaves a half-edited timeline and 25 undos to press.
   A plan is **one** undo. Tool calls fight an architecture that already
   exists.
3. **Validation timing.** A plan is rejected *before anything is touched*.
   Tools fail halfway.
4. **Testability.** A plan is data — snapshot it, diff it, assert "this brief
   produces this plan". A 40-call sequence is very hard to test, in a codebase
   that tests everything.

And plainly: small local models lose the thread on long tool chains. Betting
on tools is betting against the no-per-use-cost constraint.

### Scoped passes over a shared spine

Not one giant prompt. Each feature gets its own small pass that sees only its
own catalogue — **and every pass reads the same spine**, so they agree about
what the video is.

| pass | LLM? | reads | produces |
|---|---|---|---|
| 0 — facts | no | librosa, TransNetV2, Whisper, asset list | beats, drops, sections, shots, word timings |
| 1 — **the spine** | yes | facts + assets + brief | segments with roles (hook/problem/product/proof/CTA) and cut points |
| 2 — transitions | yes | spine + beats + transition catalogue | transitions on specific cuts |
| 3 — captions | yes | spine + transcript + cuts + fonts | lines and placement |
| 4 — stickers | yes | spine + transcript + cuts + caption placement + sticker index | choices and timings |
| 5 — grade | yes | spine + look catalogue | one coherent look |

**Why scoped:** it changes which model you need. A 2B can pick transitions
from a list of twenty given beat data; it cannot direct an ad. Narrow scope is
the difference between needing a 13B and a 2B — which is the difference
between "local, no per-use cost" being real and being a slogan.

**Why the spine:** without it the passes are individually correct and
collectively incoherent. A whip-cut at 0:12 under a caption spanning
0:11–0:14. A warm grade with a cold sticker. **Incoherence is exactly the
difference between "automated" and "directed"**, which is the whole product
claim. The passes are also not independent — captions depend on cuts,
stickers depend on cuts *and* captions — so this is a pipeline with an order,
not a fan-out.

**Why it is worth the schema work:** you can ship one pass at a time.
Transitions alone is useful on day one.

### Failure

Every pass output is validated against its schema **and** against the project:
does this clip id exist, is this frame in range, does this transition ship,
does it fit the clip. An invalid pass is **rejected and the others kept** —
the same rule `docs/SIDECAR.md` already states:

> A missing capability degrades one feature, never the process.

The caption pass failing should cost captions, not the ad.

(2026-12-03, later: a failed ask is now also a line of the app's log,
`userData/logs/main.log`, through main's channel wrapper or the page's
caught error, Ollama's error sentence (`src/main/director.ts:401`)
included; the log takes a model's answer quoted by a parse error out.
`docs/BETA.md` R11.)

---

## The user places the assets

**The model never decides ordering or placement.** The user drops images into
numbered slots.

This is not a compromise, it is the product. Placement is where a wrong
decision is most obvious and most irritating; it is what the user has the
strongest opinion about, since it is their product; and it is trivially fast
to express by dragging. It is also **how CapCut templates work**, which is a
pattern with millions of users behind it.

It reframes the feature as a **smart template** rather than an *AI director* —
more achievable, and more trustworthy, because nobody is disappointed when a
template does what it says.

Auto is offered as a default that can be overridden. Somebody with twenty
images does not want to place twenty.

---

## Models

One multimodal model, not two. An **E2B-class multimodal Gemma** takes text
and images natively: one download, one capability.

**Vision matters for the narrative, not just for placement.** A model given
`product_shot_01.jpg` writes generic copy. A model that sees *a serum bottle
on marble in soft morning light* can write copy about what is actually there.
That is the stronger argument for multimodal, and it is why the images go to
the model at all.

**Florence-2 (0.23B, MIT, ONNX, CPU) for caption placement and OCR** — a
second, tiny model for the two jobs a chat-shaped multimodal is weak at:
exact coordinates, and reading text. OCR is the underrated one: it reads the
product name straight off the label, which is often the single most useful
fact in the image.

They are not a ladder and Florence is not a fallback for Gemma — it cannot
generate. They are two jobs: **Gemma sees for meaning, Florence sees for
precision.** If Gemma is absent, narration degrades off or goes hosted;
Florence does not cover it.

**YOLOv8 was dropped.** Florence does detection and grounding too, so it was a
second model for a job already covered. Its 80 COCO classes would also have
called a serum `bottle` — useful for *where*, useless for *what*. Depth is
already in the sidecar and may answer "where is the subject" without either.

**Memory, honestly:** E2B is ~2–3GB resident and **Electron is 1–2GB before
anything loads**. 8GB works, 16GB is comfortable. Worth knowing before
promising it to an old machine.

---

## Local and hosted

The provider contract already exists for speech (`src/shared/voice/provider.ts`)
and this follows its shape exactly: `local`, `hosted`, `auto`.

The tiers get **different input**:

- **local** — extracted text: transcript, Florence captions, detected objects
- **hosted** — the frames themselves, since a frontier model can see them

**Sampling correction, because "just send the video" is wrong arithmetic.** A
30s clip at 1fps is 30 images at ~1,500 tokens each — **~45,000 tokens a
call**, and two minutes is ~180,000, past some context limits and genuinely
expensive. Sample **one frame per shot**, not per second: TransNetV2 gives the
boundaries, a 30s ad has maybe 15 shots, and 15 images is ~22k tokens.
Arguably better input than 30 near-duplicates.

Key handling is already solved: `redactKey`, never logged, never in an error
message, never leaves the main process.

---

## Copy — the one genuinely hard part

Narration is generation, not decision, so the rule above does not save us.
Four moves, cheapest first:

1. **Distil the books, do not train on them.** Use a frontier model once to
   compress the 30 directing/marketing books into a compact playbook — hook
   patterns, retention structures, CTA forms — of a few thousand tokens. That
   becomes the local model's **system prompt**, permanently. Knowledge
   transfer without training: days, not months.
2. **Templates, because ad copy is formulaic.** *"The [product] that
   [benefit] without [pain]."* Filling slots is far more reliable than free
   generation — the same trick as the asset slots.
3. **Hosted-only for narration**, if local copy is weak. One feature needing a
   key, exactly as the hosted voice already works.
4. **Fine-tune, only if 1–3 fail.** And then on **ad-copy pairs, not books**:
   brief → script, taglines, VSL scripts. 500–2,000 pairs at a narrow
   generation task is legitimate and well understood.

---

## Word-level timing is an input, and an underused one

Whisper already returns word timings, and a forced aligner would sharpen them.
For ads this is not just captions: it is **punch-word drops** — a sticker, a
cut or a text hit landing exactly on the stressed word rather than near it.
The transcript and the beat grid together are two clocks, and the passes
should be given both.

---

## Rejected, and why

**CPT on 30 books.** Thirty books is ~3–5M tokens; continued pretraining
normally uses billions. But scale is not even the real problem: **books about
directing teach a model to talk about directing.** The task is "given these
assets and this music, output a cut list with frame numbers" — a different
distribution. You would get a model that writes beautifully about pacing and
cannot produce a timeline. Distil them into a prompt instead.

**SFT from reconstructed EDLs.** Running TransNetV2 + librosa over 100–200 ads
to recover edit decisions is a genuinely clever idea and the corpus is worth
building. But it recovers **the output, not the input** — shot 1 was 0.8s, the
cut landed on beat 3 — and never what footage the editor had, what they
rejected, why, or the brief. So it cannot teach inputs → edit. It can only
teach what a well-cut ad's rhythm looks like.

**And if that is what you extract, you do not need a model for it.** Shot
lengths and cut-to-beat alignment rates are a **table**. Keep the corpus,
store it as a pacing prior, and let `cutPlan.ts` read it. A histogram is
deterministic, testable, instant and debuggable; a neural net reproducing
"cut every 1.2 beats with variance X" is none of those. 200 examples is also
far below the floor for SFT.

**RAG over the features.** Technically trivial — BGE runs on the ONNX runtime
already here — but aimed at the wrong corpus. A compact catalogue of every
feature and its parameters is ~3,000–10,000 tokens and **fits in the prompt**.
RAG is for corpora that are large, changing and not authored by you; this one
is none of those. It also introduces a failure nobody can see: if retrieval
misses a feature, the model produces a confident plan without it and **you
cannot tell whether it chose not to use that transition or never saw it.**

RAG *does* earn its place over **content** — the 636 stickers, embedded as
`title + category + transcribed punchline`. Large, growing, semantic match is
the point, and it cannot fit in a prompt. Note **BGE is English-centric and
the sticker titles are Telugu and Hindi**; `bge-m3` is multilingual but much
bigger.

**MCP.** Worth separating from tool calling: MCP is a *protocol for exposing
tools to external clients*. If the model lives inside Forge it buys overhead,
not capability. It earns its place only if Forge should be driveable from
outside — someone editing a reel by talking to Claude Desktop. Interesting,
but a different product.

---

## Open questions — to measure, not to assume

**Can a 2B write usable ad copy?** Asserted here, twice, that it cannot. That
was never measured, and asserting an engine's limits without running it is the
exact failure `CLAUDE.md` exists to prevent — the same shape as "`scale`
supports `eval=frame`" and "git is blocked on macOS". **Try it before
believing it.** A 15-second ad script is a few hundred tokens with a strong
system prompt and a template; that is not obviously beyond a small model.

**Is Gemma's spatial reasoning good enough?** Try it alone before adding
Florence. Only add Florence for a caption that must dodge a subject exactly,
or a product name to be read rather than guessed.

**Is depth enough for subject placement?** It is already in the sidecar. Check
before adding anything.

**How will any of this be evaluated?** The quiet killer. Ten test briefs,
render the automated cut against a hand cut, judge blind. **Until that exists,
no improvement downstream is measurable** — including whether a fine-tune ever
helped.

---

## Build order

1. **Slot-based asset placement.** No AI in it at all.
2. **The plan schema and its validator.** The primitive everything else needs.
3. **The spine pass.**
4. **One feature pass — transitions**, because the registry, the beat analysis
   and `setTransition` all exist. Only the schema, the validator and the
   prompt are new.
5. The eval.
6. Everything else, one pass at a time.

If step 4 works on a 2B with real footage, the architecture is proven and the
rest is repetition. If it does not, a week was spent finding out instead of
three months.

---

## Built: Divide it, 27 December 2026

`src/shared/posters/ask.ts`. The one thing a model is asked in Narration's first page: where a
long line falls into short thoughts, at the press, for 10 s at most. Its words are never used.
`readDivision` cuts the pieces out of the person's own line at the places the answer names, and
throws the answer away when it differs from the line by one letter; then the rule divides, and
no word is said. The big word is by rule: measured on Gemma, the model was no better
(`tests/output/_session-keep/words1/findings-from-their-photos.md`, not in the repository). No
eval of it is in `tests/eval` yet.

## Built: Match photos, 27 December 2026

`src/shared/posters/ask.ts`, `matchPhotos`. For each line, at the press, the model picks the photo
that shows it. It says a number; nothing it writes is used.

- **It never sees the photos and the lines together.** Each photo is looked at once by itself, as
  the Director looks (a list of what is in it, kept in the project), and is told of in a sentence
  with six words of what the moment is about (kept while the app runs). The question then holds
  words only: up to 40 a photo, under the whole script. With the photos themselves in it the model
  mixed up which was which: 22 lines of 75.
- A line it leaves without a photo is asked about once more without the script. Two lines running
  do not get the same photo while another suits.
- **A line with a design made for its words** (a number, an offer, "no … just …") is asked about
  last, and gives that design up only for a photo that is on no other poster.
- At most forty photos, 1024 pixels wide, a clear part laid on grey (a JPEG makes it black). One
  that cannot be opened is not asked about. Another model looks again itself.
- **Measured on Gemma 4 E2B, with the app's own code** (`tests/eval/match.eval.test.ts`, run by
  hand; three sets of made-up projects, every mark written before the model was asked): lines with
  a photo that suits them, and in the order the photos were added:

  | set | lines | Match photos | the order |
  |---|---|---|---|
  | 1 | 56 | 33 | 14 |
  | 2 | 42 | 23 | 10 |
  | 3 | 45 | 20 | 10 |

  Still about three lines in ten have a photo that does not suit them (42 of 143), which is why it is a press and
  not done by itself, and why what the person picked is never touched. Two runs differ by a line or
  two. About 4 s a photo the first time, and under a second a line.
- Tried and not better: a reason before the number, always choosing one, the sentence without the
  list, the number without the big word.

## Built: the phone's asks, 25/26 December 2026

What the model is asked about a video whose link came from the phone (Settings >
Telegram; `d2b07aa`; the development app only, in no release). `docs/SECURITY.md`
§29 has what guards it.

**The rule here**: the model points at lines by their numbers, and code copies
the words and the times. An answer to a question never shows the model's own
sentence: it is asked for, because the model finds the lines better when it writes
the answer first, and it only helps to choose among them. A key point, and each
part of a subject, may carry one sentence of the model's, which code checks
(`against`, `src/shared/talkText.ts`).

**The six asks** are in `src/shared/talkPrompts.ts`; `src/main/phone/reader.ts`
sends them.

| ask | over | the answer | room for it |
|---|---|---|---|
| `askWhole`, a question | the whole talk | JSON `{ answer, lines }` | 300 tokens |
| `askAgain`, the second look: the same question, thinking first | the whole talk | plain lines | 2,800 |
| `askPoint`, one key point | a piece of about two minutes, cut inside its chapter (until 2026-12-26 a chapter, or five minutes) | KIND, POINT, LINES | 200 |
| `askSort`, which points are sent at first (2026-12-26) | the points' own sentences, five times, each in another order | numbers, the best first | 300 |
| `askWish`, what a message wants (2026-12-26) | the message alone | one word of six | 12 |
| `askSubject`, "did they talk about X" | one equal part | HOLDS (MUCH, LITTLE, NOTHING), SAY, LINES | 160 |

**Their words are measured and pinned** (`tests/talkAsk.test.ts`, "what the model
is told, to the letter"). A changed word is tried on the real model first, with
the eval below, and then changed in the test.

Why it is so. Each was tried on Gemma 4 E2B on 25 December:

- **The whole talk stands first and never changes between questions**, so the
  server need not read it again: 6 s for the first question of a 41-minute talk,
  then about 1 s each; 30 s and then 1.4 s for one of 132 minutes (39,015 tokens).
  A search for lines first, and then "do these lines answer it, yes or no", found
  8 of 31. The whole talk at once found 30 of 33.
- **A second look only when the first found nothing**: 7 to 27 s. It found the one
  answer every other way had missed, and invented none in 9 tries.
- **Points one part at a time.** Asked for all at once they came from the first
  minutes only.
- **A subject part by part, with the trailer's lines.** One ask over the whole talk
  gave one place and missed the others. A podcast's trailer (its opening lines,
  said again later) is left out of the points, but shown here: one passage was
  named by the trailer's line alone. What is named there is sent from where it is
  really said.
- **Code sorts a message first, by whole patterns** (`src/shared/talkAsk.ts`), and is
  sure of what it takes. Until 2026-12-26 it did so alone, because the model, asked
  without examples, called ordinary questions a wish for the main points. What code
  leaves as a question now goes to `askWish`: see "What a message wants" below.
- **The model never checks its own sentence.** Asked to, it threw away 9 true
  answers. Do not build one.

**The room.** LM Studio says how much the loaded model has (`/api/v0/models`,
`loaded_context_length`). Ollama is asked for what the ask needs: 8,192 doubled
until it fits, at most 32,768 and never over the model's own (`/api/show`). Anything
unknown counts as 8,192, a model LM Studio has not loaded yet among it. A talk that
does not fit is asked in pieces with the same words, three lines shared between two
pieces, and a piece the server cut or refused is halved. "I did not find this in
the video." is said only when every piece was read. The second look is left out when
it would take more than four pieces.

**Who answers** is chosen once for a job and held (`holdAi`, `src/main/director.ts`).
On Auto it is only an AI on this computer. Unlike the window's asks it saves no
setting: the one model of a server is used and not written down as chosen. **The
window's asks go first**: the phone's wait until none of those is out and for a
second after the last, and neither is cut for the other. The window's asks are to
the byte what they were (`tests/directorHeld.test.ts`).

**Measured with the app's own code**, 26 December (Gemma 4 E2B in LM Studio, room
131,072; an English interview of 41 minutes and an English lesson of 20, both with
chapters, and a Hindi comedy show of 57 without):

- An answer that is in the talk: 32 of 32 in the right place. One that is not: 8 of
  10 rightly not found; the other two sent real words about something like it.
- The second look found one answer the first had missed (27 s), and took 17 to 27 s
  where there was nothing to find, once 44 s.
- Key points: 9 for the interview (18 s), 13 for the lesson (21 s), 11 for the show
  (20 s). 2, 3 and 4 of them lost the model's sentence. On the show, with no
  chapters and much teasing, they are weak; the most replayed parts and the laughs
  are the useful half there, and no model has a part in those.
- A subject: 12 to 16 s.
- Every quote was in the captions word for word.

**A model LM Studio loaded by itself read the whole talk again for each question**:
7 to 8 s each on the 41-minute talk, not 1. It had loaded the model at the first ask
(`parallel: 4` and a time to live in its `/api/v1/models`). The trial's own script
was as slow that day, with and without a JSON shape and a seed, so it is not the
app's request. That the way of loading is the cause is a guess, not tested.

**Two long talks**, the same night, LM Studio having loaded the model by itself (so
every question read the whole talk again):

| | 132 minutes, to the end | 76 minutes, stopped after 11 questions |
|---|---|---|
| key points | 12 in 35 s, 7 without the model's sentence | 12 in 24 s, 3 without |
| an answer that is there | 8 of 10 in the right place | 10 of 10 |
| one that is not | 6 of 6 rightly not found | the one asked was given real words about something else |
| a question | about 30 s, 74 s with the second look | 14 s |

**How many points** (2026-12-26, `a8c6091`; the owner: "how can we chage that part to get
max output from one video ?"). One for about every five minutes gave 5 for a dense talk of
28 minutes, the owner's first video from the phone, and passed over its best tips. Now one
for every two minutes. Then five ballots of the same model (`askSort`), each over the list
in another order: a point more than half of them name is sent, three at least and twenty at
most, and the rest come on "more". A video of five points or fewer is not sorted.

Two readers (Opus, blind to each other, the words alone) marked five of the talks: 38
places are essential. The app's own code on Gemma 4 E2B:

| | sent | the readers would send | must or good | essential ones found |
|---|---|---|---|---|
| talk of 28 min | 14 (5 before) | 14 | 12 | 4 of 7 |
| interview of 41 | 13 | 11 | 8 | 4 of 9 |
| lesson of 20 | 10 | 10 | 6 | 4 of 5 |
| comedy show of 57 | 5 | 9 or 10 | 3 | 1 of 5 |
| talk of 76 | 18 | 20 | 9 | 5 of 12 |

So there are far more good points and hardly more of the essential ones (18 of 38; 16 with
the old way): the misses are the small model's judgement, many of them two to five lines
away. It takes 24 to 57 s, the ballots 4 to 9 of them. Tried and worse: every point it can
find (nearly all of the 38, among 48 to 133), a mark from 1 to 5, a line on its worth in the
point's own ask, thinking first, and YouTube's replay graph.

**In an interview the host's question shares most words with the model's sentence**, so it
was quoted in place of the answer. When the words picked ask something, `pointFrom`
(`src/shared/talkText.ts`) moves to the next lines the model named that share at least half
as much, and two words in one sentence. Interview: 5 of 11 worth sending became 8 of 13.

Told to spell names as the title does, the model still wrote the captions' "Quad" for
"Claude"; the owner's word is to leave the captions' spelling as it is.

**What a message wants** (2026-12-26; the owner asked why keywords decide it when "the other
side is llm it has reasoning right ?", and was right). The patterns knew 7 of 36 ways to ask
for the points. `askWish` shows the model the message alone, six words and twenty examples.
Its messages were written by agents who had seen neither the patterns nor the trials:

| | patterns alone | with the model |
|---|---|---|
| 80 messages of all six kinds, kept aside | 38 | 64 |
| 100 questions and wishes for the points, kept aside | not run | 98 |

It is weak at "every place where X comes up" (5 of 10), at "more" in odd words (4 of 8) and
at remarks (4 of 8): those bring the points again, or an answer, and nothing false. **Only
the questions of real talks showed that short plain ones ("What is a boolean?") were called
a wish for the points**, 8 of 42; three more examples and one rule in code
(`asksOneThing`: opens like a question and never says "this", "it" or "the video") left none.
A wording that said so in the ask's own rule lost 7 of 35 wishes: measure both sides.
It costs 0.2 to 0.3 s a question, and the server keeps the talk it holds. A model that says
nothing for 30 s (`limitMs`) is not asked it again in that job, and the message is a question.

**Silly messages, for later** (the owner: guardrails "for the future not now"). Of 15 asked as
questions about a talk, 7 were rightly not found, among them every trick; 7 got real words that do not
answer (a sum, "are you a real person", a time past the end, a false claim about what he
said); one failed after 59 s. Asking this model whether a message is about the video at all
does not work: most nonsense was "yes". The guards will have to be code.

**Not run**: a hosted server, Ollama, Telugu on a real model.

The eval, from a terminal outside any sandbox (what the folder holds is in the
file's head; the talks and the questions stay out of the repository):

    FORGE_TALKS=<folder of talks> FORGE_TALK_SERVER=http://127.0.0.1:1234/v1 \
      FORGE_TALK_ASKS="<id>=<questions.txt>" npx vitest run tests/eval/talk.eval.test.ts

`FORGE_TALK_ONLY=points` with `FORGE_TALK_MARKS=<marks.json>` scores the points against
readers' marks, and `FORGE_TALK_WANTS=<messages.json>` sorts messages.

---

## Built — no call to action of its own, 9 December 2026

An empty **Call to action** in the Director's brief now means none (the
owner's "ill go with your recommendation", 2026-12-09, item 2 of
`docs/PRODUCT.md` §7; `de76b36`, then the critics' `bc39f2f`; the session's
design and its agents'; `docs/BETA.md`'s top block of that date and R3's
"Changed 2026-12-09"). Until then an empty box was filled with "Shop now",
and a wedding ad ended on it.

- **Removed**: `DEFAULT_CTA` (`'Shop now'`, `run.ts`), used only through
  `briefFor`. The spine@1 files, which the app does not call, were left
  alone.
- **The brief keeps it empty**: `briefFor` (`src/shared/director/run.ts`)
  trims every field, fills an empty benefit (with the product) and language
  (`DEFAULT_LANGUAGE`) as before, and leaves `cta` `''`. A typed one is used
  as typed, trimmed.
- **The prompt**: `spine2Prompt` (`prompt2.ts`) already wrote `call to
  action: …` only when the brief has one, so an empty box sends no such
  line and the model is not asked for one. Nothing says "none".
- **The guard** (`validateSpine2`, `validate2.ts`, its `brief` option now
  `{ product: string; cta?: string }`): when the brief's `cta` is a string
  that is empty or blank, every shot whose `role` is `cta` loses its
  `headline` and `punch_word`, with no note (the empty box asked for exactly
  this). Only that role: the shot itself and its time stay. It runs after
  the name rule and before "No line twice", for the model's plan and for
  the standard cut, since `settle2` passes the brief to both. A caller
  with no `cta` (the render checks, older tests) and a typed one are not
  touched. `compose.ts`'s R3 replacement of a call to action too long for
  its card needs a non-empty `cta`, so with the box empty it never fires.
- **The keep flag** (`bc39f2f`): with the box empty, `composeAd` gives the
  `cta`-role shot `keep: true` (`ShotIntent.keep`, `rhythm.ts`), and
  `dropCandidate` counts it as a shot with a headline when the music cannot
  hold every shot, so the ad still ends on the picture it was planned to
  end on, and its timing equals the same brief's with a call to action
  typed.
- **The end card** is the product alone (`apply2.ts` `endCardText`: the
  product, then the call to action on a second line only when there is
  one). The Director cannot direct without a product, so no card is ever
  empty.
- **The note when the song is too short for an end card**: `rhythm.ts`'s
  `NO_END_CARD_NOTE`, "the song is too short for an end card — the last shot
  carries the call to action", is shown by `composeAd` as
  `NO_END_CARD_NO_CTA_NOTE`, "the song is too short for an end card — the
  ad ends on its last shot", when the box is empty; a typed call to action,
  or a caller with none, keeps the old words.
- **On screen**: the box's placeholder reads "Leave empty for none"
  (`Director.tsx`); it read "Shop now", the only place the app itself
  showed those words. The guard adds no sentence.
- **Tests**: `tests/directorNoCta.test.ts`: the brief ("the brief keeps it
  empty; a typed one is kept exactly"); the prompt ("the prompt asks for
  none when the brief has none, …"); the guard, with `'  '`, a typed one and
  a caller with no `cta` ("the app’s own check drops a call-to-action line
  the model wrote anyway, and keeps the rest"); every one of the five
  recipes at 4, 6, 16 and 30 s with the model's plan and the standard cut
  (no call-to-action words on any card, no `cta` shot with a line, an end
  card that is the product alone, no note mentioning a call to action, the
  timing equal to the typed brief's); the short-song note; and "a typed
  call to action is laid out as before: …", which fails if `keep` is given
  whatever the brief says. Mutation-checked by the builder and the fixer.
  Every existing Director test with "Shop now" typed passes unchanged.
- **The limit**: the guard reads the `cta` role only. A call to action the
  model writes on a shot of another role ("Order today" on an offer shot)
  can still reach the timeline with the box empty; the app cannot tell such
  a line from any other. **Declined**: a prompt line "call to action: none"
  for an empty box, which would add an instruction to every such prompt;
  it is the owner's choice. No ad has been made by a real model with the
  box empty: the tests use recorded and built plans.

---

## Built — the hosted key and its address, 3 December 2026

What changed in how the OpenAI-shaped server's key is kept and sent
(security review B7, `7256977`, `1a8943e`; `docs/SECURITY.md` §8 has the
whole record, the tests and what was not run).

- **Saved beside the key**: `OpenAiConfig.keyOrigin`, the scheme, host and
  port of the address the key was saved with (`keyOriginOf`,
  `src/shared/director/keyBinding.ts`). Written by main alone:
  `setDirectorSettings` binds it only on a patch that carries `apiKey`, to the
  address the key lands beside (`''` when the key is cleared, or when the box
  holds no address); any other patch keeps the old binding, and a
  `keyOrigin` in a patch is never read. It never crosses the bridge.
- **When the key is sent**: `keyRule` sends it only when there is a key, the
  Server box's address has the bound origin, that origin is `https:` or
  plain `http:` to this computer (`THIS_COMPUTER`: `localhost`, `127.0.0.1`,
  `::1`), and the URL asked is on that origin. A path change keeps it; another
  host, port or scheme does not, and the key stays saved and unsent until the
  address is back. Every keyed request goes through `askServer`
  (`src/main/director.ts`): `redirect: 'manual'`, a redirect within the
  key's own origin followed with the key up to `MOST_HOPS` = 5, a redirect
  anywhere else (or one with no address) refused with `KEY_NOT_SENT_ON`
  before anything goes there, the prompt and pictures included.
- **The scheme**: `withAddressScheme` gives an address typed with no scheme
  `https://` unless it names this computer (`localhost`, `127.0.0.1`, `::1`,
  `0.0.0.0`), which keeps `http://` for LM Studio and llama-server;
  `openaiBase` uses it (it was `http://` for every address).
- **The migration**: a settings file with a key and no `keyOrigin` binds the
  key once to the address saved beside it (`director()`,
  `src/main/store.ts`); a `keyOrigin` already there, `''` included, is never
  re-bound. So a key saved while the box pointed at LM Studio is now bound to
  LM Studio and must be entered once more beside the hosted address.
- **The three sentences**, on the Settings row: `KEY_FOR_ANOTHER_ADDRESS`
  "Your key was saved for another server address. Enter it again for this
  one."; `KEY_NEEDS_HTTPS` "Your key is sent only to an address that starts
  with https, or to a server on this computer. Change the address to use
  it."; `KEY_NOT_SENT_ON` "The server tried to send the request on to
  another address. Your key goes only to the address it was saved for, so it
  was not sent." (also a completion's error). A cleared box says "Add the
  endpoint and your key in the Director settings", as before.
  *(2026-12-19: from 0.1.0-beta.2 it says "Add the address and your key in
  Settings > Model servers.", and every model-server sentence that named
  "the Director settings" names "Settings > Model servers" (Round 7 of
  `docs/POLISH.md`, `4577b36`, not released).)*
- **"Configured" now means** (`openaiConfigured`,
  `src/shared/director/provider.ts`): an address, and either the address is
  this computer (`isLoopback`) or `keyRule` sends the key there. An address
  elsewhere whose key does not apply is not asked at all, not even without
  the key.
- **The Server boxes** save when left, on Enter or when Settings closes, never
  per keystroke (`AddressBox`), so no half-typed address is asked.
- **A loss, found by the session by reading**: a model server on ANOTHER
  computer of the home network over plain http worked before with any key
  typed (a made-up one would do). Now it cannot be used: with no key it is not
  configured (as before), and with one the key is never sent over plain http
  except to this computer, so the address is not asked and the row says
  `KEY_NEEDS_HTTPS`. Neither of your machines runs that way. Whether a server
  with no key on a private home-network address should count as set up is
  your choice; it is not built.
- **Not changed**: the hosted voice key (no box, no channel that changes its
  address, no status request; its redirect and binding are after the beta),
  and the local servers, which carry no key.

---

## Built — the model ask, 30 November 2026

What every ask now sends and does (`85ebbfd`, `2b663d9`; docs/CLIPS.md
§10a, "The model ask", has the whole record). It came from the Surface:
LM Studio's `google/gemma-4-e2b` thinks by default there, and a Best clips
answer spent 1019 of its 1200 tokens reasoning and stopped with finish
"length", its JSON cut off; `askStructured` gave a cut-off answer no retry,
and the cards fell back to the talk's own signals.

| what | where | now |
|---|---|---|
| no reasoning asked | `openaiRequestBody` (`shared/director/provider.ts`) | the OpenAI-shaped body carries `reasoning_effort: "none"` (`NO_REASONING_EFFORT`) unless thinking is asked for (`think: true`, the not-JSON retry) or `options.reasoningEffort` is `false`; Ollama's body is unchanged |
| a server that refuses the field | `completeOpenAi` (`src/main/director.ts`) | a body carrying it answered 400 or 422 is asked once more without it; if that is answered, the chat URL and model are remembered in the main process for the app run (never the key, never on disk) and later asks leave it out; a body without the field, or any other status, is never asked again |
| an empty answer cut off | `ollamaAnswer`, `openaiAnswer` | no text with `done_reason` / `finish_reason` `"length"` is a cut-off answer (`truncated`), not "The model returned an empty answer" thrown |
| the retry with more room | `askStructured` (`ask.ts`) | an answer cut off that does not parse is asked once more with `maxTokens` + `THINKING_EXTRA_TOKENS` (800), thinking off, the prompt untouched, the note "the first answer ran out of room — asked again with more room"; none without a `maxTokens`; still one retry in all |
| the reason kept | `answerOf`, every caller | Best clips: fallback `'no-room'`, "The model ran out of room before it finished its answer, so these are picked from the talk's own signals."; the spine: "The model's plan ran out of room before it finished" (`PLAN_OUT_OF_ROOM`); the graphics pass: "The model's graphics ran out of room before it finished" (`GRAPHICS_OUT_OF_ROOM`); Direct's button "asking again with more room" during the retry |

So "thinking on" on the OpenAI shape, which reached the server before only
as more room and the JSON-only line, now also drops `reasoning_effort`. **Read with a real model**
only before the fix: on the Mac (LM Studio, 127.0.0.1:1235, the same model)
the copy does not think and accepts the field (HTTP 200, valid JSON). The
fix itself was not run against a real model by the session; on the Surface
the user said "the before run was landed too", which the session reads as
Analyse on that talk now giving the model's own picks (their word, no
figure).
Open: the not-JSON retry still lets a thinking model think; one refusal
remembers the endpoint for the whole run; the look pass has no
out-of-room words; what a hosted endpoint answers to the field is
unmeasured.

---

## Built — `bestclips@1`, 23 November 2026

Best clips in the URL tile (docs/CLIPS.md §7.4; step 4, piece 2, `a1085a0`,
`6d46ee7`, `cf35644`, pushed with the step as `d6000ed` on 25 November): the
stretches of a link's talk most worth posting on their own. **One
comparative call** over at most 24 candidates the signals chose (each an id
and about 80 tokens of its sentences, best first, no time, length or score);
a 2B compares well and rates on an absolute scale badly, so it is never asked
to score a window. The model picks ids and writes a title and a why for
each; it never gives a time, a length or a range: every card's start, end
and word count come from the window its id names.

| file | what |
|---|---|
| `src/shared/bestclips/schema.ts` | `bestClipsSchema(ids, { constrained })`, flat, `{ reasoning, picks: [{ id, title, why }] }`, `reasoning` first; constrained for the decoder (`id` an enum, decode limits of three code points a kept grapheme, exactly `min(3, candidates)` picks), unconstrained for the validator's shape check |
| `src/shared/bestclips/prompt.ts` | one constant system prompt (sentence-case titles from the candidate's own words, an English why opening "This" or "It", no time or number or name the candidate does not say); the CANDIDATES table, the pick line and the language line last; `maxTokensForBestClips` 200 + 250 a pick (950 for three); 3,353 tokens in all at 3.0 characters a token |
| `src/shared/bestclips/validate.ts` | `validateBestClips`: rejects only an answer of the wrong shape (extra fields included); then drops an off-menu id, a repeat, an overlap of more than half and a pick beyond the count, one pick at a time; a title or why that is empty or says a number, quantity word or name the window does not falls back (the title to the window's first sentence, the why to the signals' line) |
| `src/shared/bestclips/run.ts` | `bestClips`, shared by Analyse and the eval: no model, a failed or slow ask, or an unusable answer gives the signals' three with a fixed line that never carries an error's text; fewer usable picks are filled from the signals; the cards in time order |

The title is shown on the card only, never drawn into a frame. The store's
Analyse (`analyseBestClips`) asks only when `chooseProvider` finds a model
(or when the status cannot be read: it asks anyway, and a failed ask reads
"The model did not answer, so these are picked from the talk's own
signals."), through the same `window.forge.directorComplete` route as the
spine, with one three-minute deadline for the whole press; one Analyse at a
time. There
is no `DecisionRecord` for it: the cards are session state.

**No real model has answered it.** The eval block (`FORGE_EVAL_BESTCLIPS`,
`tests/eval/bestClipsEval.ts`) was prepared and relayed on 23 and 25
November, and every request came back status 500 in milliseconds, LM Studio
not running. So the parse and fallback rates, the prompt tokens, the answer
room, Indic token density (33 tokens spare at one character a token) and
the 180 s timeout are all unmeasured. The detail, every choice and every
open item: CLIPS §7.4's and §7.5's Built notes.

**Later, 25 November 2026: answered.** On Gemma 4 E2B in Bionic (LM Studio
under a new name, by the user's word; its server on `127.0.0.1:1235`, not
1234), through the harness relay: the eval's three made-up fixtures all
parsed on the first ask, no prose, no fallback, `finish_reason: stop`;
English 2.94 and 3.08 characters a token (so `CHARS_PER_TOKEN` 3.0
undercounted one of them by 22 tokens, 2 %, and prompt.ts's "never
undercounts English" is not true as measured), made-up Georgian 1.76;
204 to 256 output tokens of 950; 5.3 to 7.1 s an answer against 180 s.
The ten-links recorder ran once against YouTube on two English links the
session picked (not the ten, nothing rated): 1,578 and 1,731 prompt
tokens, 185 and 205 out, 4.5 and 4.9 s, parsed first time, no fallback.
Devanagari and Telugu are still unmeasured. CLIPS §7.7's note "Read on a
real model, 2026-11-25" has the tables and the cards.

---

## Built — `graphics@1`, 11 November 2026

The third pass: which moments of a talk a simple graphic would help, and
the words copied into a template the app drew (docs/CLIPS.md §6.6; lane
T2b, `226cdb0` … `71db0a7`). The model picks a sentence and a template and
copies words; it never picks a look, a motion, a sound, a place, a beat, a
connector, a speaker or a lower third. Everything after the copy is the
app's: the validator, the beats, placement, the budget, the sounds.

| file | what |
|---|---|
| `src/shared/director/run.ts` | `graphicsMenuFor` (the clip's shown sentences, capped at 30 words or 15 s, in windows of 24; the templates offered, `callout` only with a subject track; where the words came from); `settleGraphics`, one call per window, the code the app runs and the eval (T4) is to call (2026-11-14, T4: `runGraphicsPass` here is now the loop Find, Direct and the eval run, with the baseline of `src/shared/director/baselineGraphics.ts`); `pairSettled` joins a run's windows; `decisionForGraphics` |
| `src/shared/director/promptGraphics.ts` | one constant playbook; the user prompt is the SENTENCES table, the offered TEMPLATES, and the language line last (the spine's measured line for Telugu and Hindi) |
| `src/shared/director/schemaGraphics.ts` | `graphicsSchema(menu, { constrained })`, flat, `reasoning` first, at most four graphics; constrained for the decoder (the menu's ids as enums, decoded lengths), unconstrained for the validator's shape check; 1817–1943 chars constrained, 1559 not; `maxTokensForGraphics` 850 |
| `src/shared/director/ask.ts` | the retry's fix: on the OpenAI shape, where `think` is never sent, the retry adds "Answer with the JSON object only." |
| `src/shared/director/validateGraphics.ts`, `claims.ts` | the validator it settles through (§6.7, lane T2a): rejects only a cut-off answer or the wrong shape, then keeps, repairs or drops one graphic at a time |
| `src/renderer/src/store.ts` | `findGraphics` (the Transcript tile; its button is in the fold-out panel's Transcript tab beside the picture since 2026-11-27, `docs/CLIPS.md` §10a) and Direct's graphics pass, after the spine, the look and the bakes, through the same `window.forge.directorComplete` route as the spine |

**A rejected window costs only that window**, never the clip. **A number
heard from a YouTube track or an unsure Whisper word is a proposal**, placed
only when the user presses Keep. **The record** is one `graphics@1`
`DecisionRecord` per Find or Direct run; its model is `{ id, runtime }`, or
`{ id: 'baseline', runtime: 'none' }` when no model's answer was used in any
window, and nothing else of the model
object reaches it (no key, header or address).

**Not built**: the baseline (`baselineGraphics`, §6.10) is a seam in
`settleGraphics` that nothing fills yet, so a rejected window settles to no
graphics while the other windows' land, and with no model, or every window
rejected, only the app's lower third lands; the eval block, which reads the
pass, is lane T4's. **No real model has been asked by a test**: every ask
in the suite is injected. Whether LM Studio's strict `json_schema` takes
this schema's `minItems: 0` is the eval's first run (CLIPS §15 row 10);
`maxTokensForGraphics`' 850 is the plan's starting figure, which T4's eval
recalibrates (CLIPS §6.6). The detail, every choice and every
open item: CLIPS §6.6's T2b Built note, §6.7, §6.12.

**14 November 2026, lane T4: the baseline and the eval are built**
(`c594dda` … `73c6f69`, CLIPS §6.10's T4 Built note). `baselineGraphics`
(`src/shared/director/baselineGraphics.ts`) fills the seam: a ring for a
percentage, a counter for a currency amount, steps for two or more
sentences opening with an ordinal, a keyword on an English sentence of at
most eight words, one graphic a sentence, validated as a model's are. Find
and Direct run every window through `runGraphicsPass` (`run.ts`, the loop
with the ask taken as an argument), so with no model, or for a window
whose answer is rejected, the baseline's graphics land, the lower third
with them when the asset has a Speaker; the record still names `{ id:
'baseline', runtime: 'none' }` only when no window's answer was used. The
eval block (`FORGE_EVAL_GRAPHICS`, `tests/eval/graphicsEval.ts`, the
report's "## Graphics runs", `eval:rate`'s blind template fit) runs the
same loop over saved answers, the model against the baseline. **It has
never run on a model or on your fixtures**: no `eval-*.json` exists, so
row 10, the token cap and every figure of the bar wait on its first run.
**Still no real model has been asked by a test.**

**15 November 2026, try-out 1** (the owner's first real recording through
Find graphics with no model; `dd60e4d` … `81db7ca`, CLIPS §6.12's
"Try-out 1, 2026-11-15"). What changed for the pass: the validator drops
an English number said as a what-if ("'$10,000' is said as a what-if in
s18"), for a model's graphic and the baseline's alike (CLIPS §6.7's
try-out note); the baseline keyword is tightened, a sentence mark, at
least three words, no courtesy phrase, not all fillers, each a proposal
(§6.10's); and rule 10 is no longer applied in `settleGraphics`: the
budget alone decides room, a keyword yielding to any other template, so
the record's `op.graphics` now lists every graphic the validator passed,
and the eval lands each run as Find does and counts only what lands
(§6.7's, `187de3e`). The prompt, the schema and the ask are unchanged.
Still no real model has been asked.

**25 November 2026, step 6's three 3D templates** (`8786882` …
`03937b4`, CLIPS §9's three Built notes). Three more templates are on the
pass's menu, `timeline`, `before-after` and `versus`, each offered only
for a window whose sentences hold what it needs
(`src/shared/director/menuGraphics.ts` `stepSixOffered`, called from
`graphicsMenuFor`: two years said as dates; two numbers in one unit with,
except in Hindi and Telugu, an English cue word in a sentence that holds
one of them), and
listed in the prompt's TEMPLATES only then. **No schema key was added**:
they fill the existing `items` (a timeline row's `value` is its year; the
two sides are two items in drawn order), because every key is required
and each would cost every answer's tokens under `maxTokensForGraphics`'
850. The validator's new rules, by name (CLIPS §6.7's note of that date):
`TemplateDef.pairsInOrder` (drawn order), `TIMELINE_YEARS` and `notAYear`,
`saidAsYear` with `YEAR_LEADS_EN` and the plural rule (`notSaidAsAYear`),
years in date order, one unit across the two sides, `SIDE_ROWS` and
`sideRowsNote`, and, for every template, the range-or-ratio note
(`claims.ts` `numberSpansHeld`). The baseline makes none of the three;
the eval asks three code-built English talks for them
(`tests/eval/stepSixFixtures.ts`). Worst menu 4,875 tokens at 3.0
characters a token, 5,675 with the thinking retry, of `num_ctx` 8,192 (the
agents' figures). **No real model has been asked for one of the three.**

---

## Built — `spine@2`, 24–25 September 2026

`direct()` and the eval now run `spine@2` (docs/PLAN.md §5.2–5.6). C0
measured `spine@1` failing where it asked a small model to TIME the ad — every
rejection was the model running out of cuts — so the model no longer times
anything. It chooses a **recipe**, a **hero** among the gate's candidates, one
text style and animation for the ad, and per shot a role, a weight (quick /
normal / hold), a camera move, a speed and a headline. The rhythm engine
(`rhythm.ts`) decides every frame on every beat of the song.

| file | what |
|---|---|
| `src/shared/director/schema2.ts` | the flat plan; the enums are the UNION of the offered recipes' lists (one decode, built before the model answers) |
| `src/shared/director/prompt2.ts` | one constant playbook (a server caches it); the music as a sentence, the recipes with their roles, the heroes, the slots — no cut table |
| `src/shared/director/validate2.ts` | repairs what `spine@1` rejected: order, a choice from another recipe's list, a hero that is not a candidate, a speed on a still, a ramp on a clip that speaks; still rejects a cut-off answer or the wrong shape |
| `src/shared/director/baseline2.ts` | the standard cut, as a directed ad: the tone's recipe (or the pinned one), the gate's best hero |
| `src/shared/director/compose.ts` | the plan handed to the rhythm engine; headline room checked in graphemes after timing |
| `src/shared/director/apply2.ts` | the ad as clips: shots, transitions on the engine's boundaries, the black and end card on V1, the recipe's look as one adjustment layer below the cards, the cards, the music trimmed and ducked |
| `src/shared/director/run.ts` | `gridsFor`, `menu2For` (how many shots the music holds is asked of the engine itself), `settle2` — the answer to the ad, the SAME code for the app and the eval |

Changed 2026-12-01 (BETA.md R1 / R3): `run.ts` `beatsFor` asks for the beats
and never throws, so a song with no readable beats is cut at the recipe's own
tempo with a note; `validate2.ts` and `compose.ts` carry the copy rules (the
name as typed, no line twice, the brief's call to action on a card too short
for the model's).

Changed 2026-12-09: an empty Call to action is no call to action;
`DEFAULT_CTA` is gone and `validate2.ts` clears the `cta` role's line when
the brief has none ("Built — no call to action of its own", above).

**The recipe is the user's too**: the panel's Recipe picker pins one (Auto
lets the model choose among them all; without a model the tone decides —
`recipeForTone`), and a pinned recipe is the only one the prompt offers and
the one the standard cut uses. The panel says which recipe directed the ad and
which picture it was built around.

Changed 2026-12-01 (BETA.md R2 item 4): without a model the brief's words
decide first (a wedding, a product, fashion), then the tone, except an urgent
tone, which is always Energy; `recipeForTone` is still the function.

Changed 2026-12-19 (Round 7 of `docs/POLISH.md`, `4577b36`, built for
0.1.0-beta.2, not released): "weds" is a wedding word, and on Auto the
panel's line under Recipe names what the standard cut would use, from
`run.ts` `fallbackRecipe`, the function Direct uses. With more than twelve
pictures and no model, the standard cut takes twelve spread evenly over the
set, the first and the last always in (`baseline2.ts` `spreadSlots`); it
took the first twelve before. With no model chosen for a row and exactly
one chat model listed, main saves that model and the row is ready (before,
the model was never picked for you); with two or more, the person still
chooses. Direct has a Stop: every wait ends at once and nothing is placed,
while a request already sent runs to its own end in main. The validator no
longer quotes the model's own text for a picture it invented, and the
notes name a picture by its file's name, not its code.

**The drawn pictures** — cards, the black and the end card's colour card, and
the look layer's own transparent square — are drawn after the one update,
history-less, as `spine@1`'s cards always were. A look library that will not
list leaves the ad ungraded, with a note, rather than failing the run.

**The eval's prepared files cannot hold the menu** — a recipe carries its
pacing as a function, which JSON drops — so they hold what the menu is built
FROM (the beat analysis, the gated slots, a pinned recipe) and `menuOf`
rebuilds it with `menu2For`. Its renders now carry the black, the end card's
ground and the recipe's grade; only the headline cards (drawn by the renderer)
are missing, as before.

`spine@1` decisions already in a project still load, as history; its code
(`schema.ts`, `validate.ts`, `apply.ts`'s `applySpine`) stays for them and for
the C0 numbers in docs/EVAL.md.

---

## Built — 21–22 September 2026

The spine pass, end to end, with **no model run against it yet**. That last
clause is the important one: everything below is tested against fixtures and
a fake server, and clicked through in the harness with the baseline plan. The
first live measurement is still ahead, and it is the one that matters.

### Where it lives

| file | what |
|---|---|
| `src/shared/director/menu.ts` | slots, cut candidates, transition families — the MENU the model picks from |
| `src/shared/director/schema.ts` | the plan's JSON schema; `spineSchema(menu)` puts the menu's ids in as enums |
| `src/shared/director/conforms.ts` | a checker for the flat subset of JSON Schema; refuses drift outside it |
| `src/shared/director/validate.ts` | the semantic rows: repair where unambiguous, reject where not; emits a LAYOUT |
| `src/shared/director/baseline.ts` | the standard cut — always validates; the fallback and the harness's provider |
| `src/shared/director/prompt.ts` | the playbook (system) and the menu as tables (user); `maxTokensFor` |
| `src/shared/director/apply.ts` | plan → ordinary clips, in one project; `clearDirector` undoes exactly its own work |
| `src/shared/director/provider.ts` | the contract, as voice: `ollama` and `openai` (LM Studio, llama-server, hosted) |
| `src/main/director.ts` | the two HTTP clients, status, image encoding |
| `src/renderer/src/store.ts` `direct()` | the runner; `fillAssetPath` for history-less bakes |
| `src/renderer/src/components/Director.tsx` | the panel the Shelf's Director tile opens; the model servers are in `SettingsPanel.tsx` |

### What changed from the design above, and why

The transitions pass was **folded into the spine**: each segment carries an
`enter` family (`cut` or one that is installed) and the app picks the member.
One call instead of two — on CPU each call is seconds of prefill — and a
ten-item enum instead of twenty-five ids to invent. The N-pass runner shape
survives for captions and stickers, which genuinely need the spine first.

Seven fields per segment: `slot`, `role`, `ends_at`, `enter`, `headline`,
`punch_word`, `why`. `punch_word` is the word copied verbatim, not an index —
models are bad at counting and good at copying — and it lands on
`TextSpec.highlight` with a colour AND a scale, because with neither the
accent is invisible. `why` goes on the clip as its reason (DIRECTOR.md §3
step 5). `role` gained `offer`.

The design was reviewed adversarially before implementation — 24 agents, 18
findings confirmed — and the ones that would have shipped as bugs:

- **The music trim was a one-way edit.** Shortening the user's music clip to
  the ad, with `clearGenerated` unable to see it, meant every later run built
  its menu from the shorter clip: the ad could only ever shrink. `Clip.
  directorTrim` records the original; `clearDirector` restores it; the runner
  clears BEFORE building the menu.
- **N background bakes were N undo entries.** Five cards, six presses of
  Undo, five doing nothing visible. `fillAssetPath` never touches history;
  `addTextClip` and `rebakePaper` use it too.
- **Orphaned card assets became slots.** `clearGenerated` removes clips, not
  assets; a baked card with no clip has a real path and passed every filter.
  Slots now exclude `size === 0` — the mark every self-drawn asset carries —
  and `clearDirector` removes the cards' assets with them.
- **`cut_end` came from the decode window**, which buildReel already knew can
  come back seconds short of the clip. It now comes from the timeline length
  and the length asked for, and the ad is never longer than asked.
- **Re-sort was never safe.** `ends_at` is positional; sorting segments by
  slot hands every span to a different picture. Out of order rejects.
- **A flat 450-token cap could not hold twelve segments.** ~95 tokens each;
  the budget grows with the menu.

### The rows (validate.ts)

Reject: truncated answer · wrong shape · slots out of order · `ends_at` unknown,
on the start, or not after the previous · a segment under 0.4 s · nothing
left. Repair with a note: unknown or duplicate slot dropped · video capped at
its footage AND the next segment enters with a cut · first segment, or an
uninstalled family, becomes a cut · more than 60% of cuts with a transition
loses the quietest · a headline longer than reading speed allows (16 chars/s,
never under a 1.2 s card's worth) is dropped · a punch word that is not a whole
word of its headline is cleared.

### Two things to measure first, tonight or whenever a model is at hand

**`think: false` with `format` drops the schema on Ollama** for Gemma 4 and
Qwen 3.5 — an open bug (ollama/ollama #15260, #14645). The runner asks once
with thinking off and, if prose comes back, once more with it on. Which mode
works on which version is unknown until tried. LM Studio's OpenAI shape is
the other route and does not have this bug; it may have others.

Changed 2026-12-08 (`ad69322`, `bad6c77`; `docs/BETA.md` R10): on Auto,
`chooseProvider` asks a ready OpenAI-shaped server on this computer (LM
Studio, the only route measured here, `docs/EVAL.md`) before a ready Ollama,
"No model available." lists LM Studio's reason first, and the Director's
"who answers" line follows `chooseProvider` itself; local before hosted is
unchanged and an explicit choice still wins. Three consequences, by design:
with nothing ready and a hosted address set, the hosted row's reason leads
instead of Ollama's install hint; an LM Studio on another computer (not
loopback, so `hosted`) still ranks after a ready Ollama; someone running
both servers gets LM Studio on Auto. Ollama has still not been run against
a real model here.

**Can a 2–4B write the copy?** The open question above, still open.

### Not built

The planner that DRESSES the spine — text styles and animations, SFX on the
punch word, a look, grid split / strips / ring as per-segment treatments,
stickers (which need the semantic index) — is the next pass, and it is where
the library the app already has becomes the product. Slot placement is pool
order; a reorder UI is still to come. Images are plumbed to both clients and
not yet sent.
