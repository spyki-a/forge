# Effects — grading, keyframes, mattes, adjustment layers

What the renderer can and cannot do, and how each was established. Everything
here was measured against the bundled binary rather than inferred from
documentation, because several of these filters advertise a capability they do
not have.

---

## 1. What ffmpeg can actually animate

The single most expensive thing to rediscover. Each row was tested by rendering
frames and reading the pixels back.

| Property | Filter | Works? | Notes |
|---|---|---|---|
| Position | `overlay` `x`/`y` | **Yes** | Expressions in `t`. The motion path has always used this. |
| Rotation | `rotate=a='…'` | **Yes** | Expression in `t`. |
| Opacity | `geq` on the alpha plane | **Yes** | The only filter here that exposes time to a per-pixel expression. Expensive. |
| Zoom | `zoompan` `z` | **Yes** | Counts output frames in `on`, not seconds. |
| **Size** | `scale` with `eval=frame` | **NO** | Re-evaluates and does **not** follow its expression. Asked for 192px→495px, got a constant 138px. |
| **Crop w/h** | `crop` | **NO** | Resolves `w`/`h` once at configuration. Same trap. |
| **Volume** | `volume` with `eval=frame` | **Yes** | Genuinely follows its expression, unlike `scale` above. Measured on a 4s tone with `if(lt(t,2),1,0.25)`: second half came back **12.0 dB** down, which is 0.25× to within rounding. This is what the drawn volume envelope compiles to. |

`eval=frame` is therefore **not** a property of the build — it is a property of
each filter. `scale` accepts it and ignores it; `volume` accepts it and honours
it. Neither can be inferred from the other, so each one has to be measured.

The envelope's `t` is **clip-relative**, because `adelay` sits after `volume` in
the audio chain: at that point the stream starts at zero whatever the clip's
position on the timeline. A test whose clip started at frame 0 could not tell
that apart from timeline time and passed against a deliberately wrong time
base — the test now starts a clip a second in.

So animated *size* does not exist. A punch-in is expressed as a zoom into the
picture, which is what it wants to be anyway — and the UI says "Zoom", not
"Size", so it does not promise something that cannot export.

### Two traps inside the working ones

**`geq` calls time `T`, not `t`.** With a lowercase `t` the parser reports
`Unknown function in 't,2.0000)...` — it reads `t(` as a call to an undefined
function, and the entire graph refuses to build.

**Everything before `setpts` sees clip-relative time.** `rotate`, `geq` and
`zoompan` all run earlier in the chain than `setpts=PTS-STARTPTS+offset`, so
their frames still carry source timestamps starting at zero. Writing a curve
against the clip's *timeline* position works perfectly for the first clip on a
timeline and freezes every clip after it. Only a clip that starts late catches
this, so there is a test for exactly that.

---

## 2. Grading

`ColorAdjust` existed on every clip from the first commit and was read by
nothing — no `eq`, no preview filter. It is now real.

The three sliders were chosen to **be** ffmpeg's `eq` parameters, so there is no
conversion to get wrong: brightness is an offset around 0, contrast and
saturation are multipliers around 1. The neutral state is therefore also the
identity, and an ungraded clip costs no filter at all.

### LUTs

`.cube` is what every grading tool exports and what ffmpeg reads directly.

**`lut3d` has no mix or intensity option** — checked against the binary, not
assumed. Anything short of full strength needs the graded and ungraded pictures
blended, and a blend takes two inputs, which makes it a sub-graph rather than
another link in a chain.

Alpha is held at full through that blend (`c3_opacity=1`). Without it a
half-strength look would also make a sticker half-transparent. Measured on a
40%-alpha source, the alpha comes out `0x66` either way.

**`blend`'s opacity weights its FIRST input** — measured: red first, blue
second, `all_mode=normal` at 0.8 gives `rgb(202, 0, 47)`, at 0.2
`rgb(49, 0, 202)`. The first input is the ungraded copy (it has to be: a
`blend` disabled by `enable` passes its first input through, which is how an
adjustment layer stops outside its span), so its opacity is `1 − intensity`.
Until 24 Sept 2026 it was `intensity`, and every partial look exported
inverted — 0.8 came out at 0.2, and the preview, which mixes the right way
round, disagreed with every export. **Every render check used 0.5**, the one
value at which a mix and its inverse are the same picture. Found by the
`spine@2` render check, whose recipe look is 0.75. Test partial strengths at
an asymmetric value.

Seven looks ship generated rather than licensed — lift/gamma/gain, an S-curve,
split-toning — written out as ordinary `.cube` files. There is therefore one
kind of LUT in the product: a file with a path. A look the user loads goes down
the identical path, and nothing has to know which is which.

### The preview has to run the same maths

Canvas 2D cannot do a 3D LUT, and its `filter` property cannot express `eq` —
CSS `brightness` is a multiplier where ffmpeg's is an offset. Approximating with
CSS filters would put a different picture on screen from the one that exports,
which is worse than showing nothing. So the preview runs the actual formulas on
the GPU: RGB→YUV, `eq`, YUV→RGB, then a 3D LUT texture.

**CORS is not optional for this.** WebGL refuses a texture from an element that
was not fetched with CORS approval. `forge-media://` needed `corsEnabled: true`
in `registerSchemesAsPrivileged` *and* `crossOrigin` on the elements — with only
the second, every image failed to load at all and the preview went black while
the audio kept playing. The elements now fall back to a plain load if the CORS
one ever fails: a preview that cannot show a grade is a small problem, a black
preview is not.

Changed 2026-12-03 (docs/SECURITY.md §7): the media address no longer answers
`Access-Control-Allow-Origin: *`; it names back the asking page's `Origin`
when that is one of the app's pages (`file://` or `null` for the built pages,
the dev server's origin when not packaged) and sends no allow header when no
`Origin` came; it serves only media kinds, fonts, `.svg` and `.cube`. A
`crossOrigin` picture from a `file:` page still loads and reads back into a
canvas, measured in Electron (§65).

---

## 3. Mattes — text as a window

The trailer look: block letters with footage moving inside them.

`alphamerge`, the same filter the mask transitions use, with the shape coming
from a clip on the timeline rather than a file in the library — so the word can
be retyped and the fill follows it.

A clip marked `matteOnly` is never composited; it becomes a greyscale mask at
the size of the clip whose `matte` points at it (§72; until 2026-12-25 at
canvas size, which failed the export of anything smaller). The shape stays an ordinary
clip: visible, selectable, editable.

**The trap:** the overlay chain hands its output along and the *last* composited
clip must produce `[vmix]`. Skipping a matte shape means "last" is no longer the
last index, and getting that wrong silently drops every clip after the skip.
There is a test for a timeline whose final clip is a shape.

---

## 4. Adjustment layers

Resolve's shape, and the elegant part is that one object carries two meanings on
two axes: **track position decides which layers are included, horizontal
duration decides when.**

It falls out of the compositing order almost for free. At the point an
adjustment layer is reached, `current` already holds every lower track
composited together — so the layer is simply a filter on that stream, gated with
`enable='between(t,start,end)'`. Both `eq` and `lut3d` support the timeline
`enable` option; a disabled `blend` passes its first input through untouched,
which is the ungraded copy.

The layer is backed by a transparent card so it is an ordinary clip — draggable,
trimmable, selectable — rather than a special case the timeline has to know
about.

In the preview they are flushed **in track order, interleaved with the layers**,
not applied to the finished frame. Grading at the end would wrongly catch a title
sitting above the adjustment layer, which is exactly where titles usually sit.

---

## 5. Text rasterisation moved to the renderer

Text used to be an SVG through sharp, which uses librsvg, which resolves fonts
through fontconfig.

**It has one face and ignores the family entirely.** `font-family="Anton"`,
`"sans-serif"` and a deliberately bogus name produced byte-identical output —
the same ink count to the pixel — at every setting of `FONTCONFIG_FILE` and
`FONTCONFIG_PATH`. Choosing a font could never have worked through that path.

So text is drawn in the renderer, where the catalogue's fonts are already loaded
as `FontFace` objects built from bytes, and only the finished pixels go to the
main process to be written. Placement lives in one shared `layoutText` used by
the baked PNG, the SVG and the on-picture editing box, so the box you drag cannot
sit somewhere the export does not.

---

## 6. Generated artwork and the canvas size

Text, colour cards and titles are authored **at** the canvas size. Auto-reframing
them is therefore always wrong: solving a crop for a PNG that is still the old
aspect takes a sub-rectangle of the words, cutting them off and shoving them out
of frame.

They are excluded from auto-reframe and re-baked at the new size when the aspect
changes.

---

## 7. Masks — a shape, and a verb

The research question was "what belongs in a Photoshop-style toolbox?", and the
answer both Resolve and CapCut give is: not a paint toolbox. Resolve calls it a
**Power Window**, CapCut calls it a **Mask**, and neither lets you push pixels
around frame by frame. What people actually want is to *confine* something —
blur this face, darken that corner, warm only the sky — for the length of a shot.

So a mask here is a region plus a verb, never a brush stroke:

| Mode | What it does |
| --- | --- |
| `reveal` | show the clip only inside the shape |
| `blur` | blur inside the shape — invert it and the background goes soft |
| `grade` | the clip's own colour applies only inside the shape |

Shapes are `rectangle`, `ellipse` and `linear` (a half-plane, for a horizon),
each with position, size, rotation, feather and invert.

### The shape is sized off the stream, not the canvas

`maskExpression` writes every length against geq's own `W` and `H` rather than
baking in a pixel count. Two separate reasons, both measured:

1. **Subsampling.** geq runs once per plane and a subsampled format's chroma
   planes are half size, so an expression in absolute pixels draws a half-scale
   shape in the corner of those planes. A centred circle came back as a
   washed-out smear — the luma said "inside" where the chroma said "outside".
2. **Picture-in-picture.** By the time the mask is applied the clip has been
   fitted to its **box**, which equals the canvas only when the clip fills the
   frame. A canvas-sized mask is wrong for every PiP. Sizing off the stream makes
   the mask a property of the clip, so it travels with a PiP that is moved.

The shape stream itself is a `split` of the clip's own stream rather than a
generated `color` source, so it is always exactly the size of the thing it masks.

### Three routes were measured; two are wrong

Confining an effect to a region means combining two pictures by a per-pixel mask.

- **`overlay` straight onto the original — WRONG.** With a half-transparent
  source, the region under the overlay came back **fully opaque**. A sticker with
  a blurred patch would have grown a solid rectangle nobody asked for.
- **`maskedmerge` — WRONG on subsampled input.** It merges plane by plane, so a
  grey mask becomes neutral chroma (128) and blends the colour 50/50 everywhere:
  red over blue came back magenta.
- **Strip the alpha, merge opaque copies, put the alpha back — EXACT.** Both
  sides of a feathered edge matched to the byte.

That last one is what ships:

```
[in]split[keep][work]
[keep]format=yuva420p,alphaextract[alpha]
[work]format=yuv420p,split[plain][affect]
[affect]<gblur | eq,curves | lut3d>[done]
[done][shape]alphamerge[cut]
[plain]format=yuva420p[base]
[base][cut]overlay=0:0:format=auto,format=yuv420p[merged]
[merged][alpha]alphamerge[out]
```

### One alphamerge, never two

`alphamerge` **replaces** alpha rather than multiplying into it, so a second one
silently discards the first. A matted clip that was also revealed by a luma wipe
lost its matte, despite a comment promising the two "multiply". Every shape —
the matte clip's luma, a reveal mask, a wipe — is now multiplied into one stencil
and applied once.

For the same reason, opacity and a transition's fade move **after** the mask on a
masked clip: they write alpha, and the shape landing on top would erase them.

### Preview and export agree

Canvas blurs alpha along with colour, so a text card grew a soft halo out past
its own edges while ffmpeg — which blurs the colour planes and restores the
clip's own alpha — would not have. Caught in the harness at a large radius. The
preview now multiplies the blurred copy back by the source's alpha. For opaque
media, which is what this tool is for, both are a plain blur.

---

## 8. Live text, and what an always-on draw loop was hiding

Typing used to cost a full-canvas PNG encode, an IPC transfer, a disk write and a
re-decode on every pause, and **adding** a text clip additionally spawned
`ffprobe` to ask the finished file how big it was — a question whose answer was
already known, because a text card is exactly the size of the canvas.

Text, colour cards and titles are now drawn **live** in the preview from their
spec, through the same shared `layoutText`. The PNGs are written once, on the way
to an export, where they are the only place they have ever been needed.

*(2026-12-24: true of text only. A colour card and a title are shown in the
preview from the PNG main draws, not live: `LIVE_DRAWN_FIELDS` in
`src/shared/edit/recipes.ts` has neither. So the size of that PNG matters to
the preview too, §70.)*

The preview draw loop also called `draw()` on **every** animation frame
regardless of whether anything had changed — sixty full composites a second, for
ever, while the app sat on a still frame. It now repaints only when the picture
could have changed, or while playing.

That loop was covering for missing wiring, and removing it exposed three things
that had never been connected:

- an `<img>` or `<video>` finishing its decode — React does not re-render for it
- `seeked` on a paused video — scrubbing changes the picture with no state change
- a font arriving after first paint, now that text is drawn live

All three now mark the canvas dirty. `repaint()` sets that flag **itself** rather
than relying on a re-render: `draw` is memoised over the project, the playhead
and the view settings, and none of those move when a LUT finishes loading.

---

## 9. Speed — slow motion and fast motion

The biggest single gap for short-form. A held beat in slow motion and a whip
through the boring part are the two edits that most reliably separate a reel
that plays from one that gets scrolled past.

The model is the one every editor uses: **the source range stays put and the
clip's length changes.** Half speed makes a two-second clip four seconds long
and shows exactly the same footage.

```
source frames consumed = duration × speed
timeline frames occupied = duration
```

That is why changing speed rewrites `duration` rather than `inPoint`, and why
the input is trimmed with `-t duration × speed` — asking for the full timeline
length would both waste a decode and run past the end of the shot.

### Speed is a self-contained prefix

`setpts=PTS/S,fps=N`, at the very front of the clip's chain.

`setpts` re-times without changing the frame count, so on its own a slowed clip
is the same frames spread thinner — a stream claiming 30fps while delivering 7.
The `fps` filter immediately after restores the count, and **everything
downstream then sees a perfectly ordinary clip of exactly `duration` frames**.
*(2026-10-16: on the 2018 Windows build a slowed clip lost its last source
frame here, because that `setpts` passes its EOF on un-retimed and `fps`
drops the frame it holds; a slowing retime now starts with
`tpad=stop_mode=clone:stop=1`, `RETIME_TAIL`, §59.)*
That matters: motion, rotation, opacity keyframes and the transitions all read
clip-relative time, and any of them seeing a half-rate stream would have drifted.

At speed 1 nothing is emitted at all, so every existing project produces a
byte-identical graph.

### atempo has a floor, measured

`[0.5 - 100]`. A tempo of 0.4 is refused outright — *"Value 0.400000 for
parameter 'tempo' out of range"* — so quarter speed is **two halvings chained**,
not one filter. `atempoChain` keeps every link inside the range and multiplies
back to the speed asked for, which is a property the tests check across the
whole range rather than at a few points.

Tempo runs **before** `adelay`: the stretch belongs to the clip, the delay places
the stretched result on the timeline. The other order would scale the offset too
and slide every slowed clip out of sync.

### Smooth slow motion costs 41×

`minterpolate` invents the in-between frames instead of repeating them. Measured
at 1080x1920, eight seconds of output:

| | time |
| --- | --- |
| plain `setpts` | **0.67s** |
| `minterpolate` | **27.46s** |

*(Since 2027-01-01 by `mc_mode=obmc`; `aobmc` reads outside its memory, §92.)*

So it is opt-in, never the default, and only offered below 1× — speeding up
discards frames and has nothing to interpolate.

### A photograph has no rate

Stills are excluded everywhere: no filter, no panel. "Speeding up" a still is
just a trim wearing a different name, and offering it would be a lie about what
it does.

### The ripple

Changing speed pushes whatever follows on the same track, so a clip that doubles
in length does not grow straight through its neighbour. Clips on other tracks,
and clips that start *before* this one ends — a deliberate overlap — are left
alone. The rule is a pure function in `render/speed.ts` rather than in the
store, so it is tested rather than looked at.

One known limit: durations are whole frames, so round-tripping through several
extreme speeds can shed a frame or two to rounding and to the clamp against the
available footage. Measured at three frames lost over four consecutive extreme
changes.

### What the harness could not see, and now can

The browser harness could only ever produce **images**, so half the editor was
invisible to it — playback rate, seeking, drift, trimming, and now speed. It
records a real canvas to a webm with `MediaRecorder` instead.

The first version of that recorder drew `seconds × fps` frames one per animation
frame, which on a 60Hz display recorded 180 frames in three seconds and produced
a three-second file the harness then announced as six. It now paces on the wall
clock and **measures the result back off the file**, because a harness that
misreports a duration sends you hunting a trimming bug that does not exist.

It immediately earned its keep: at quarter speed the 2× button was dead, because
the panel greyed out fast presets when it judged there was "not enough footage
left". That was simply wrong — speeding up never runs out of anything, it just
makes the clip shorter — and it left no way out of slow motion but the reset.

---

## 10. Text styles — the trending caption looks

The packs people buy are **not fonts**. Look closely at any of them and the same
small vocabulary is doing all the work:

- a gradient or **metallic** fill
- a coloured **outer glow**
- an **outline**
- a soft **shadow**
- and, over and over, a **second line treated completely differently** — heavy
  metallic caps with a light script underneath

"SUGAR" in metal with "Daddy" in green script is two paints and two faces, not
one exotic typeface.

### Style and font are two axes, on purpose

A style is a **recipe**; a font is a **face**. Keeping them independent is what
turns two dozen recipes across fifty faces into **twelve hundred looks** instead
of twelve hundred presets nobody could name or maintain.

No style names a font family it cannot guarantee is installed — a test enforces
that — so a style varies weight, slant, size and tracking, and the letters stay
whichever ones the user picked.

### How twenty-four styles are shown without drowning anyone

Not as a catalogue of somebody else's words. Every tile is **your** text in
**your** font, drawn by `drawTextOnto` — the very function that draws the real
thing and bakes the export. Change the font and all two dozen tiles change with
it. A tile that merely resembled the style would be worse than no tile: it would
be a promise the export does not keep.

### Why the first version showed "very few"

All twenty-four went into a short scrolling box **inside the inspector, which
already scrolls**. About five were visible and nothing indicated there were
nineteen more — reported, accurately, as *"why do I see very few?"*. A nested
scrollbar is close to invisible, and a library you cannot see the shape of may
as well not exist.

Now the inspector keeps six tiles for reaching a favourite quickly (always
including whichever one is currently on, or picking from the gallery and then
finding it nowhere in the panel is disorienting), and **Browse all 24** opens a
proper gallery: blurred backdrop, searchable, a three-column grid at a size
where the looks can be judged — and a **large hero preview over the actual
frame** that follows the pointer as it moves across the grid.

The hero matters more than it sounds. A thumbnail answers "what is this style";
it cannot answer "does this look right on MY shot", which is the only question
being asked. If the frame cannot be copied the card stays dark rather than
inventing a backdrop, since a fake background would flatter some styles and
sabotage others.

### Paint order is the whole trick

Glow, then shadow, then outline, then fill — each as its **own pass**. Canvas
applies a shadow to everything drawn in that pass, so setting a shadow and
stroking in one go grows a smeared copy of the outline, which is precisely what
makes a hand-rolled version of these looks read as cheap.

The glow is **several blurred passes, not one**: a single canvas shadow at a
large radius spreads its energy too thin to read as a glow. Redrawing the
blurred shape accumulates it, the way a compositor builds one.

A gradient is built around **that line's** measured box — its width and its cap
height — or a two-line style ramps across the wrong distance and the second line
comes out a flat slab of the end colour.

### Nothing leaves the frame

Long text **wraps** at the title-safe margin; it does not shrink away. The first
version scaled the whole block down until it fitted, which made a long headline
into a small headline — and worse, the on-picture editing box is HTML and wraps
by itself, so the editor showed something different from the render. Two answers
to one question is the bug, whichever is prettier.

Shrinking survives only as the fallback for a **single unbreakable word**, since
there is nowhere for that word to go and clipping it would hide what was written.
Measured on a 640x360 canvas with a safe box of 32..608:

| | ink | lines |
| --- | --- | --- |
| long text, no style | 41..599 | 2, wrapped |
| long text, styled | 38..600 | 2, wrapped |
| one 34-letter word | 31..608 | 1, shrunk to fit |
| short text | 259..382 | 1, centred |

### Subtitles got the same boundary

Two separate faults, found while adding it:

- The caption **preview** centred the line and applied **no horizontal margin at
  all**, so a long subtitle ran straight off both edges.
- The **export** declared a 6% margin and then set `WrapStyle: 2`, which tells
  libass *not to wrap* — so the margin it had just been given was ignored.

Both now use one shared `CAPTION_MARGIN`, the preview packs words into lines
that fit it, and the export asks libass for smart wrapping (`WrapStyle: 0`).

### What captions cannot inherit

Gradients, metallic fills and glows are **not expressible in `.ass`**, which is
how captions are burned in. Auto-captions can have the colour, weight, outline
and shadow parts of a style, and nothing more, until caption rendering moves onto
the same canvas path the text clips use.

## 11. Animated text — the frames that move, and only those

A trending caption is a still frame of something moving: words arriving one at a
time, a line springing up on the beat. A static style cannot imitate it, however
well drawn.

### The model

An animation is a very small pure function — `src/shared/render/textAnimation.ts`:

```
(progress, index, count) -> { dx, dy, scale, alpha }
```

Offsets are fractions of the font size, so an animation is independent of the
size, the face and the style. That is deliberate: **nine animations multiply the
library rather than adding to it**. Any animation works with any of the 42 styles
on any font.

`scope` says what a piece is — a `word`, a `char`, or the whole `block`.
`stagger` says how far apart consecutive pieces start, as a fraction of the
duration, which is the dial that turns one animation into a family of them.

### Why it stays cheap: bake the movement, hold the rest

The naive approach bakes a PNG per frame of the clip: **ninety files for a
three-second caption**, and ninety full-canvas encodes behind a feature the user
expects to be instant.

Only the frames that *move* are written. `animationFrames` decides how many, and
the last one is held for the rest of the clip by `tpad`. Measured in the app:

| animation | pieces | clip | frames baked |
| --- | --- | --- | --- |
| Pop | 3 words | 90 | **16** |
| Typewriter | 3 words | 90 | **4** |

Two facts make that safe, and both are tested rather than assumed:

- **Every animation settles exactly on `STILL`** by its last baked frame — for
  every piece, at every count. An animation that did not would be frozen
  mid-flight for the whole caption, and no test of the curves would have noticed.
- **`tpad=stop_mode=clone` preserves alpha.** Measured against the bundled
  binary: four frames at 30fps with `stop_duration=2`, trimmed, gave exactly 60
  frames of 2.000s with rgba `7f` still `7f`. Text is nothing but alpha, so a
  filter that flattened it would have been useless here.

### The export path

The baked frames land in `<clipId>.seq/%05d.png` and reach the render plan on the
asset as `frames: { pattern, count }`. `path` still points at the settled still,
so anything wanting one picture of the clip — a thumbnail, an older project —
finds one.

```
-start_number 0 -framerate <fps> -i <clipId>.seq/%05d.png
...
tpad=stop_mode=clone:stop_duration=<clip>,trim=duration=<clip>,setpts=PTS-STARTPTS
```

`-start_number 0` because the frames count from zero and **image2 looks for 1 by
default**. This build happens to find them anyway; a build that did not would
silently drop the first frame of every animation — the one that matters most.

The hold runs **before everything else** in the chain. Speed, motion, the fit,
rotation, opacity keyframes and every transition read clip-relative time and
assume a stream of exactly `duration` frames; a short one would have drifted them
all.

A matte shape gets the hold too. Footage seen through animated words is a shape
that is itself a sequence, and a shape that ran out part-way would leave the
footage with **no alpha at all** for the rest of the clip.

### Turning it off has to clean up

A clip whose animation is switched back to None must have its folder deleted and
`frames` dropped from the asset, or the export keeps replaying a move the editor
no longer shows. Verified in the harness: `frames` cleared, sequence gone.

### What the preview does

The same canvas painter, with a clock of `playhead - clip.start`. The cache
signature includes the frame **only while the movement lasts** — after that it
collapses to `settled` and the canvas is never redrawn again, so holding a still
caption costs nothing.

Measured in the harness, Pop on a 90-frame clip: lit pixels 0 → 196 → 381 → 615
over frames 0..8, then frames 20 and 45 hash **identically** — settled, exactly as
`tpad` will hold it.

## 12. Captions join the library

The 42 styles and 9 animations were reachable from a text clip and from nowhere
else. Captions — the most-seen type in a short video, and the thing the trending
reference packs are actually made of — could have none of them.

### Why: there were two painters

Captions were drawn twice, by two different pieces of code:

| | drew captions | drew text clips |
| --- | --- | --- |
| preview | `captionPreview.ts`, its own layout and wrapping | `drawTextOnto` |
| export | libass, from a generated `.ass` | `drawTextOnto` |

Every look would therefore have had to be built twice — so in practice it was
built once, for text clips, and captions went without. That is the whole
explanation, and it is not a caption problem; it is a **second painter** problem.

So there is now one painter and one description of a caption:

```
captionSpec(style, words, activeIndex) -> TextSpec     shared/captions/line.ts
drawTextOnto(ctx, spec, w, h, clock?)                  shared/render/textPaint.ts
```

The preview calls both. The export calls both. Neither knows anything else about
captions, which is the only arrangement under which they cannot drift apart.
`textPaint.ts` moved out of the renderer into `shared` for exactly this reason —
it is pure canvas work with no store and no window, and it now has three callers
in two processes.

### The one thing a text clip never needed

`TextSpec.highlight` — the word being spoken:

```ts
highlight?: { word: number; color?: string; scale?: number }
```

Deliberately not a style. The index changes every few frames, and it rides ON TOP
of whatever style the line already has: a chrome caption keeps its chrome, and
only the active word turns colour and grows. Measured in the app on a chrome
caption — 761 pixels of highlight yellow against 749 of chrome white, in the same
line.

It is resolved after wrapping, like the existing word accents, because which ROW
a word is in is not known until the rows exist. For a character-scope animation
the word index is expanded to every letter of that word, or a highlight on word
two lands on the second letter of word one.

### Which path an export takes

ASS is genuinely cheaper — libass runs inside the normal encode and costs nothing
extra — so it stays the answer for anything it can express. `captionNeedsCanvas`
decides, and it is a property of *these* captions rather than of the feature:

```ts
style.animated || style.textStyleId !== undefined || style.animationId !== undefined
```

Choosing a look or an animation moves captions to the Chromium frame server,
which is a second pass and slower. The panel now says so — it previously warned
only for the two presets marked `animated`.

### The tier-2 caption layer

One layer per **line**, not per word. The previous build emitted a layer per word
and placed each one by assuming a word is 2.2 font sizes wide — untrue of any real
font, so every caption was slightly mis-spaced in a way no style work could fix.
A line is one layer carrying a `TextSpec`, and the page measures it properly.

What genuinely varies per word survives as `wordFrames`: the frame each word
becomes the spoken one. The page resolves the active word per frame and hands the
painter a spec with `highlight` filled in.

Fonts reach that window as base64 data URLs inside the spec. It has no preload and
no store, so it cannot ask the app for a face the way the editor does; bytes in
the spec also avoid a fetch and a protocol handler. A face that will not load
falls back rather than failing the render — a caption in the wrong font is
recoverable, a black export is not.

### Verified in the browser, both paths

The graphics page was driven directly with a real spec, at 640x360:

| frame | ink | highlight |
| --- | --- | --- |
| 0 | 0 | — |
| 2 | 1218 | — |
| 6 | 4198 | 1088 (word 1) |
| 12 | 4778 | 979 — the pop overshoot |
| 20 | 4665 | 406 (word 2, a shorter word) |
| 45 | 4665 | 990 (word 3) |

The line arrives, overshoots, settles, and the highlight walks along it — and the
finished frame is centred to within **1 pixel** of the canvas centre, inside the
caption margin, in the lower third. The preview, measured the same way, shows the
same curve.

## 13. Styled captions stopped costing a second render

Captions that libass cannot burn in have to be drawn. The first version drew them
the expensive way, and it showed.

### What it used to do

1. Render the **whole video** to a temporary file — a full encode.
2. For every frame: `executeJavaScript` into an offscreen Chromium window, wait a
   **double `requestAnimationFrame`**, then `capturePage()` and `toBitmap()`.
3. **Decode that video again** and re-encode it with the frames overlaid.

Two encodes, one decode, and a browser screenshot per frame. The double rAF alone
is ~33ms, so a sixty-second video spent a minute waiting before any pixels were
compressed.

### What replaced it

Captions are painted on a canvas now, so none of that is needed. They are baked
in the renderer — where the fonts already live — and handed to the **existing
single-pass graph** as one more input:

```
-f concat -safe 0 -i captions.txt
[N:v]fps=FPS,format=rgba[cap];[vmix][cap]overlay=0:<band>:shortest=1[vcap]
```

Two observations do the work:

**A caption is mostly still.** Between one word lighting up and the next, every
frame is the same picture. The concat demuxer's `duration` holds one file for as
long as it is on screen, so 598 frames of a 60-word timeline bake **61 pictures**
— one per word, plus one blank that every gap reuses.

**A caption occupies a band.** Everything above it never changes, and compositing
is the single biggest cost in the render.

### Measured, at 1080×1920

Overlay cost, per ten seconds of video:

| | render |
| --- | --- |
| no captions at all | 1.75s |
| **band overlay, single pass** | **2.61s** |
| full-frame overlay, single pass | 5.15s |
| the old second pass *alone* | 4.44s |

And the band pays twice, because a PNG of it is cheaper to encode too: **13.8ms
full-frame against 3.8ms**.

The band is measured rather than guessed. The settled line is painted once and
its ink found — only a real paint knows how many rows the text wrapped into and
how far a glow spreads — then grown by exactly how far *this* animation throws a
word. `animationBounds` samples the curve rather than reading its endpoints,
because every good arrival overshoots past both. Checked against every baked
picture of a per-letter bounce: ink 892–1506, band 858–1628, nothing clipped.

### The bake, pipelined

Drawing a picture costs 0.13ms; turning it into a PNG costs 16ms, off-thread. So
awaiting each one leaves the encoder idle while the next is drawn. Four canvases
in flight:

| | 60 pictures |
| --- | --- |
| one at a time | 1000ms |
| two at a time | 502ms |
| **four at a time** | **264ms** |
| eight at a time | 250ms |

WebP was measured and rejected: 21ms lossless (and four times the bytes) or 91ms
lossy, against 16ms for PNG. Narrowing the band horizontally was measured and
rejected too — 16.2ms against 16.5ms, because the cost is the gradient's entropy,
not the pixel count.

### End to end, on twenty seconds of 1080×1920

| captions | old path | now |
| --- | --- | --- |
| a styled look | ~32s | **~6s** |
| plus a word-by-word pop | ~32s | **~8s** |
| plus a per-letter bounce | ~32s | **~9s** |

### A note on measuring

The pipelining appeared to do nothing on first measurement — 8584ms before and
after. It was a **stale module**: a dynamic `import()` of a path already imported
returns the cached copy, so the new code was never running. Cache-busting the
import showed the real figures above. A harness that reports confidently and
wrongly is worse than no harness, which is the third time that lesson has come up
in this codebase.

### What this leaves behind

`startTier2Render`, the frame server and the graphics page still exist and still
work — they are where a future graphics layer that genuinely needs a DOM would
go. Nothing routes to them: `needsFrameServer` returns false, and captions decide
between libass and the bake with `captionsNeedBaking`. The "check graphics
engine" button was removed from the captions panel, since it probed a subsystem
the feature beside it had stopped using.

## 14. Split screen and picture in picture

Two layouts that the transform could always express and that nobody could reach,
because there was no button for them.

### Neither one needed anything new in the renderer

A clip's transform already says how wide its box is (`scale`), how tall
(`scaleY`), where it sits (`x`, `y`, in half-canvas units) and whether it fills
that box or letterboxes inside it (`fit`). Those four went in for the film strip.
A split screen is the same idea with the panels stacked instead of side by side,
so `render/layout.ts` is arithmetic and nothing else — the clips carry the
numbers, and the preview and the export both already knew what to do with them.

The offset is the only part worth writing down. A box of 1/N the frame sits
centred by default and has to move to `slot/N` of the way down; in half-canvas
units that difference is:

```
(2·slot + 1)/N − 1
```

−0.5 and +0.5 for a two-way split, and ±2/3 with a zero in the middle for a
three-way — so a three-panel layout costs nothing extra. `cover` is not optional:
without it a landscape shot in a half-height panel becomes a thin band floating
in black, which is the exact failure the film strip hit.

A picture in picture is the same arithmetic with a gap from the edge. One
conversion matters: `scaleY` is measured against the HEIGHT, so 0.3 of the width
and 0.3 of the height are the same number and very different boxes in a 9:16
frame. A square inset has to convert through the aspect or it comes out tall.

### Rounded corners, which did need something new

Rounded corners are most of what separates an inset that looks placed from one
that looks pasted on, and the mask had only hard rectangles and ellipses. The
rectangle now takes an optional `radius` and switches to the standard rounded-box
distance:

```
clip(((r) - hypot(max(|x| − (rx − r), 0), max(|y| − (ry − r), 0))) / feather, 0, 1)
```

Pull the radius in from both half-extents, measure how far outside that inner box
the point sits on each axis, take the length of the pair. Near a flat edge one
term is zero and the sides stay straight; only at a corner do both contribute,
and there the result is the arc.

That depends on **`max` being available inside `geq`**, which is documented
nowhere obvious. Measured against the bundled binary before the code was written:
it is. The radius is a fraction of the SHORTER half-extent, so corners stay
circular instead of stretching into ovals on a box that is not square.

Because a mask is sized against the clip's own stream rather than the canvas — a
decision made back when masks first met PiP — the frame travels with the inset
when the inset is moved, which is what anyone would expect of it.

### Verified in the app, not just in tests

The circle and the rounded rectangle were both checked by differencing the
preview against the unmasked version, which isolates exactly what the mask cut:

| | pixels changed vs a square box | geometry predicts |
| --- | --- | --- |
| radius 0.35 | 130 | ~123 |
| circle | 999 | ~1005 |

The circle's cut region came back with a square bounding box, corners removed and
edge midpoints untouched — an inscribed circle, and not something a rounded
rectangle could be mistaken for.

One measurement error is worth recording, because it nearly sent me after a bug
that did not exist: the first attempt tested "is the corner cut?" against the
bounding box of the cut pixels themselves, which is circular — if little is cut,
the box shrinks to fit whatever was, and the corner test passes trivially. The
fix was to difference against a known-square render instead.

### What is deliberately not here

No split-screen *mode*. Both layouts write a box into an ordinary clip and stop,
so the escape hatch is to drag the clip, resize it, or press **Full frame** —
there is no state to leave and nothing hidden. Sheet 16's drop targets and
sheet 17's stock-image API are still open.

## 15. Four bugs from one editing session

A user playing with music and text animations hit an export crash and three
things that behaved unlike an editor. All four turned out to be separate.

### The crash

```
Invalid too big or non positive size for width '3210' or height '1808'
```

`crop` is the one filter whose arguments are checked against the real stream,
and it **refuses rather than clamps**. Two things were wrong:

**The arithmetic.** Crop dimensions were rounded to the NEAREST even number, and
rounding an odd number to the nearest even one rounds it UP — so a 3209-wide
source was asked for 3210 pixels. Both numbers in the error are exactly
`even()` of an odd dimension. Swept over every realistic source size crossed
with the three aspect ratios: **7566 of 15113 pairs — half — produced a crop
reaching outside the frame.**

**The belief.** Rounding down fixes the arithmetic but not the several ways the
app's idea of a source's size can be wrong: the probe reads `width`/`height`
from ffprobe and never looks at `side_data_list`, so a phone video's rotation is
dropped; a parallax clip arrives as a plane composite that has already been
scaled; a file re-exported at a different resolution under the same path keeps
the dimensions the project recorded.

So the crop is emitted as **expressions**, evaluated against what actually
arrives:

```
crop=w='min(1080,in_w)':h='min(606,in_h)':x='max(0,min(420,in_w-out_w))':y='…'
```

Measured: asking for 3210x1808 of a 1280x720 stream yields 1280x720 instead of
killing the export, and it survives inside a `filter_complex` with filters either
side — which is where the commas in those expressions could have gone wrong and
do not.

One correction worth recording: the first version of `safeCrop` pinned the
corner and took whatever width was left, which turned a 400x400 crop at x=1800
into a **120x80 sliver** — a different shape from the one the user framed. The
size is their choice; only the position may move.

### Overlays stacked sideways

> "when i try to add two layers like text on text or try to add image in the
> timeline, its add on the side of it of the same track, but the actual layers
> work different, its on top of each other be it any N layers"

`findFreeSlot` slides a colliding clip LATER until it fits. That is right for a
cut — two clips on one track are a sequence, which is what a track is — and
wrong for anything meant to sit ON something. `stackedSlot` climbs instead: the
asked-for track, then each track above it, then a new one. **The time never
moves**, because the moment is the whole point of the gesture.

Applied to text cards, stickers, props, titles, colour cards, adjustment layers
and sounds. Not to cuts, and not to dragging an existing clip.

It also generalised for free: sounds stack the same way, which is what sheet ⑤
meant by "adding music on top of each other".

One prerequisite fell out of it — `addTrack` built ids from a bare millisecond
timestamp, fine while the only way to make a track was clicking `+ Video`, and
a collision waiting to happen now that overlays add them in a loop.

### Captions vanishing from the preview but not the file

The preview took the **topmost** layer at the playhead as the caption source;
the export built from the **bottom** video track. So putting a text card over the
picture made captions disappear on screen while they still burned into the
export — a caption missing only where you can see it. Both sides now ask one
shared `captionSourceClip`.

Known limit, unchanged: a transcript belonging to a clip on an upper track is
still never read.

### Three things called Text

> "there are 3 slots we gave in our pipeline just for the captions… two options
> one for captions and one for the text cards they both same"

Five producers, not three — text cards, captions, title templates, library fonts,
and the transcript. The confusion was earned:

- The left-panel tab labelled **Text** was the **transcript**. Renamed.
- Captions and text cards genuinely share a painter, a style library and an
  animation library — `captionSpec` returns a `TextSpec`. They *are* the same
  thing rendered; what differs is where the words come from. Both panels now say
  so in one line.
- The caption panel exposed 6 of 16 style fields and could not be moved at all,
  while a text card had 10 and dragged anywhere — which is why text cards looked
  like the better captions. Position, margin and the base colour are now
  reachable; all three were already honoured end to end and simply had no
  control.
- Two "Size" sliders: points against a 1080 reference in one panel, per cent in
  the other. Both are per cent now, through the same shared component.
- `CaptionStyle.animated` predated the animation library and nothing read it, so
  the Kinetic preset advertised per-word motion with a badge and rendered
  perfectly still.
- "None" in either picker wrote `undefined` under the override key rather than
  removing it, leaving Reset permanently lit.
- Picking a caption preset wiped the chosen style and animation; picking a text
  preset kept them. They agree now — a preset resets the typography and keeps
  the look, which is the separation the style library is built on.

## 16. The rest of the sweep

The remaining findings from the same investigation, each verified against the
code before being acted on.

### Captions were timed against a timeline that did not exist

Both caption builders walked a cursor of accumulated durations —
`timelineCursorMs += clipDurationMs` — and never read `clip.start`. Those are the
same number only while every clip is packed against its neighbour from zero.
Leave a gap, or drag one clip later, and every caption after it drifts by the
size of the gap.

A test had encoded the bug and passed: it set `start: 30`, described the setup
correctly as "lands at 1s of timeline", and then asserted the cue began at
`0:00:00.00`.

Measured after the fix, on a clip sitting at frame 60 of a 30fps timeline: the
export's first cue is `0:00:02.00` and the preview shows captions across exactly
that span. Before, the export said zero while the preview said two seconds.

### Captions ignored a transcribed clip that had moved

`captionTrack` was "the lowest visible video track", full stop. That was a safe
assumption until overlays started stacking — which is now what happens whenever
two things are added at the same moment. A clip that had been transcribed and
then moved up a track produced no captions at all.

It now prefers the lowest track that actually HAS something transcribed on it,
falling back to the lowest. Two tracks captioning at once would be two people
talking over each other, so it still picks exactly one.

### Opening a project forgot which shape it was

`aspect` is a slice of its own, initialised to 16:9, and `loadProject` never
touched it — while every reframe decision reads `ASPECTS[aspect]` rather than
`project.settings`. So a saved 9:16 project reopened into a fresh session looked
correct, and the next clip dropped onto it was cropped to a horizontal rectangle
inside a vertical frame, with nothing on screen to explain why.

`aspectOf` matches on the ratio rather than exact pixels, so a project saved at
another resolution of the same shape still opens as that shape. The table moved
to `shared/render/aspect.ts` on the way, which is where it belonged: it is a
property of the project, not of the window looking at it.

### Generated cards kept stale dimensions

`rebakeGenerated` redraws text, colour and title PNGs at the current canvas size
after an aspect change, and updated only `path`. The asset kept whatever
dimensions it was created with — so the file was 1080x1920 while the project
still believed 1920x1080, and everything that measures against an asset's size
(the crop solver, the camera move's pre-scale) worked from the wrong number for
the rest of the session.

### Props landed on top of each other

`applyPropRule` consulted nothing at all — no `findFreeSlot`, no `overlapsOn`.
Every prop went onto the single overlay track at the frame its keyword hit, so
two keywords close together put two clips in the same place and only the later
one was ever visible. They stack now, threading a working project through the
fold so each prop sees the ones already placed.

### The crop handles showed numbers the export disagreed with

`CropOverlay` clamped in floating point and rounded afterwards, so a rectangle
dragged to the very edge could round back out past it. It runs its result
through the same `safeCrop` the render plan uses, so what the overlay draws is
what gets cut.

### Still open

Three findings were left deliberately:

- **The font library is inert.** Every other asset kind spreads drag handlers
  onto its tile; the font branch returns early with none, so the specimens
  cannot be dragged or clicked.
- **Nothing converts between the transcript and a text card.** Clicking a
  transcript line only moves the playhead; the spoken words still have to be
  retyped by hand.
- **Dragging a clip over an occupied region teleports it** past the blocker
  rather than stopping against it, because `moveClip` walks `findFreeSlot` on
  every pointer move.

---

## 17. The grid split — one photograph, cut into pieces

Sheet ① of the notebook, and the one sheet I had read backwards. I had assumed
it meant several photographs laid out in a grid; it says the opposite. One
picture, diced into 2, 3, 4, 5 … N pieces, each piece arriving on its own beat
until the photograph is whole.

That is a much better effect than the one I had imagined, and a cheaper one.

### Where it lives

`shared/render/grid.ts` is the geometry and `shared/automation/grid.ts` is the
timing. Between them they produce ordinary clips — a crop, a box, sometimes a
mask — and the renderer needed nothing new at all.

### Why crops and not masks

A piece could just as easily be the whole photograph with a rectangle masked out
of it. The pieces would then register perfectly with no arithmetic: every stream
is the full canvas, so a shape at 25% across means the same thing in all twenty.

It would also be twenty full-frame `geq` passes on every frame of the render.
`geq` is a per-pixel expression evaluated once per plane; a 4×5 grid at 1080x1920
would evaluate it about forty million times a frame. Cropping first means each
piece is a twentieth of the canvas, so the twenty shapes between them cost one
canvas — and a plain square piece needs no shape at all and emits no filter.

### Cutting on every beat, which everything else avoids

`cutPlan.ts` opens by saying never to cut on every beat, and this rule ignores
it. Both are right, because they are about different things.

The rule against beat-for-beat cutting is about SHOTS. A new shot every beat at
128 BPM is 128 shots a minute; nothing is on screen long enough to be read. A
grid piece is not a shot — the frame does not change, it fills in. There is
nothing to re-read, so the pulse is felt rather than chased. Twenty pieces at
128 BPM is nine seconds of a picture arriving in time with the music.

So this rule reads the beats directly rather than going through the planner.

### A count becomes a rectangle

The sheet asks for "2, 3, 4, 5, 6 … N", so a number has to become rows and
columns. Only a factor pair will do — one picture is being divided and every
piece must be used, so 5 cannot be a 2×3 with a hole in it. Among the factor
pairs, the one whose CELLS come out squarest wins, which is why the canvas
aspect is an input: in a 9:16 frame two pieces stack, in 16:9 the same two sit
side by side. Both are drawn on the sheet and neither needed to be an option.

Primes give strips. Five horizontal bands across a tall frame is a real effect,
and a five-piece grid is not a thing.

### Waves

"Some options on Grid: square, Circle, …… if possible Waves."

Possible, and it took three goes to get right.

**It has to be displacement, not width modulation.** Widening a piece by `sin`
moves its two edges in opposite directions, so the piece next door — widening by
the same amount at the same height — either overlaps it or leaves a gap. Sliding
both edges the same way instead makes one piece's right edge and its neighbour's
left edge literally the same curve.

**Each edge needs its own amplitude.** An `abs` about the centre can only
describe two edges that move together, which is right in the middle of a grid
and wrong at its border, where the outer edge has to stay straight — a wave
there carves notches out of the frame and shows the black behind it.

**The piece has to be cropped wider than its slot.** A cell can only draw inside
its own stream, so an edge that bulges outward has nowhere to land: the picture
stops at the box and every crest is shaved flat. The stream is widened by the
wave's reach and the crop widened to match. Without this the effect half-works,
which is worse than not working — the troughs interlock and the crests gap.

**And the phase comes from the canvas, not from the row.** Dividing the cycle
count by the number of rows is correct only while every stream is the same size,
and they are not: a piece in the middle of the grid is widened on both sides
while one at the border is widened on one. Counting in rows put a slightly
different frequency on the middle row — invisible inside a piece, and a visible
jog in the seam every time it crossed a row boundary.

Measured before any of it was written: `sin` and `PI` are both available to
`geq`, and a probe at 0.4W ± a 0.1W wave of two cycles put its edges at 40/360,
80/400 and 0/320 on the rows where the sine reads 0, +1 and −1. Predicted to the
pixel.

### Two bugs found on the way

**A turned clip was losing its corners.** `rotate` keeps the input's dimensions
unless told otherwise, and the diagonal of a rectangle is longer than its side —
so a square turned by any angle at all lost four triangles, 29% of its area at
45°. The preview never had this problem, because a canvas rotation carries the
whole rectangle with it, so the two had always disagreed about what a turned
clip looks like. `rotate` now grows its output to `rotw`/`roth` and the overlay
starts half the growth earlier to leave the picture where it was. This is not a
grid fix — every rotated prop and sticker in the app was being clipped.

Keyframed rotation has to be sized for its widest angle rather than its first,
because `rotate` fixes its output size when the graph is configured and never
revisits it: an expression there is evaluated once and quietly describes the
wrong frame for the rest of the clip.

**A 1.6px black line down the middle of the frame.** `clipBox` rounds a clip's
box to an even number of pixels and its position to a whole one. Working in
exact fractions and letting it round afterwards put the box up to a pixel from
where the shape inside it had been measured — which does not matter for a
sticker and matters a great deal here, where the shape's edge IS the join. The
rounding now happens once, in the grid, and everything downstream is told about
it. Pieces grow rather than shrink where the division is not exact, so
neighbours overlap by a pixel instead of parting by one.

### A test that lied about the answer

The first "is the cut wavy?" test looked for the colour boundary in the finished
grid and reported a dead straight line. The cut was fine. A wavy piece is
cropped WIDER than its slot — that headroom is the whole point — so each piece
carries a strip of its neighbour's content under the mask, and the detector was
finding the photograph's own edge sitting exactly where the picture put it.

Rendering ONE piece against the empty canvas makes the last lit pixel in a row
unambiguously the cut. Eight integration tests now render real frames: the
quadrants land where they came from, the seam holds, twenty pieces fill the
frame, the wave interlocks and genuinely moves, circles leave the corners empty,
and a turned clip keeps its corners and stays centred.

The canvas preview was checked against the same numbers rather than by eye: its
cut comes back at 89..125px where ffmpeg's comes back at 89..127. Preview and
export agree.

---

## 18. Speed ramps are one filter, not a stack of clips

Measured before building anything, because the answer decides the design.

Every editor I know of implements a speed ramp by cutting the clip into segments
and giving each one a constant rate — five or six steps, smoothed by eye. That
would have worked here and it would have been ugly: five clips on the timeline
where the user put one, and five places for a rounding error to show.

It is not necessary. `setpts` takes an expression in `T`, and a ramp is just a
time remap: if the rate goes from `s0` to `s1` linearly over `D` seconds of
source, the output time is the integral of `1/speed`, which comes out as

    output(T) = D/(s1 - s0) · ln( speed(T) / s0 )

`log` is available to `setpts`. Probed on 2s of 30fps source ramping 1× → 0.25×:

  - **Duration:** predicted 3.697s, ffmpeg returned **3.70s**.
  - **The mapping, frame by frame.** A source whose every frame is a flat grey of
    `N*4` makes "which frame is this?" readable as a number. At output 1s, 2s
    and 3s the ramp showed luma 100, 168 and 217 — source frames 25, 42 and 54,
    against a prediction of 25, 43 and 54. A constant stretch over the same
    duration would have shown 16, 32 and 49.

So the ramp is genuinely accelerating, one filter, one pass, no extra clips.

**Built 2026-09-26** as `Clip.ramp: { from, to }` (render/speed.ts). The
filter is `setpts='(D/(to−from))*log((from+(to−from)*(T−STARTT)/D)/from)/TB',fps=30`,
with D the footage the ramp plays (`duration × rampRate`, the log-mean of the
two ends). The render check (tests/integration/ramp.int.test.ts) reproduces
these numbers from the app's own plan: a 1× → 0.25× clip of 110 frames read
source frames **25, 42 and 54** at 1, 2 and 3 s, and the preview's
`sourceFrameAt` seeks to the same three. Two things the build had to add:
every decode window is sized by `sourceFramesFor`, so the ramp is a branch
there (a ramp decoding its OUTPUT length as source runs past T = D, where the
log goes negative); and a ramped clip's own sound is left out — `atempo`
cannot follow a curve.

---

## 19. What the adversarial pass found in §17

Sixteen confirmed defects in the grid split and the rotation change, from five
reviewers and twelve verifiers, every finding reproduced against the bundled
binary before it was accepted. One was dismissed as unreachable dead code.

Most of them were mine, and three are worth writing down properly.

### The shipped default did not work at all

`Landing: Pop in` is the default, and a pop-in attaches zoom keyframes. That
fires `zoomKeyframeFilter`, which sized zoompan from the WHOLE photograph — but
it runs after the crop has already cut the stream down to one cell. zoompan is
handed a fixed output size and stretches whatever arrives to fill it, so each
piece was squashed into the file's aspect and then centre-cropped by `cover`:
about 40% of itself at nearly two and a half times the right size, on every
frame, not merely during the animation.

Every one of my integration tests built with `'cut'`, which emits no zoom at
all. The one arrival the app ships as its default was the one nothing rendered.

The fix is one variable: size it from the post-crop stream. The same hole exists
in `motionFilter`, which already had an `overrideSize` parameter for parallax
planes and now gets the crop too.

### A test that passed against the bug

Rebuilding the pop-in test was a second lesson. The first version compared a
'pop' render against a 'cut' render pixel by pixel — and passed with the bug
deliberately put back. The fixture is four flat colours, and a squashed,
centre-cropped rectangle of solid red is still solid red.

The test now uses a striped picture and counts stripe edges, where a wrong
magnification is not a matter of opinion. Reintroducing the bug gives 4 stripes
where there should be 8, which is what a regression test is for.

### Growing the rotation broke every shape in the renderer

§17's rotation fix grew the frame so a turned clip keeps its corners. Every
stencil in this renderer is sized against the clip's BOX — a mask's `geq` reads
the stream's own `W` and `H`, a luma wipe is scaled to the box, a track matte is
canvas-sized and cropped to it — and `alphamerge` refuses two streams of
different sizes. So the growth broke masks, wipes and mattes on any rotated
clip, and where it did not fail outright it drew the shape at the wrong size in
the wrong place.

Two reviewers arrived at the same one-line answer independently: rotate AFTER
the shape is applied, not before. The stream still ends up grown and still lands
in the same place; only the moment it grows changes. It also gets the picture
right — the shape now turns with the photograph, which is what the preview's
canvas rotation always did.

The same growth displaced the `zoom-in` transition, which was written in canvas
pixels. It is now written against `iw`/`ih`, which fixes a second, older bug:
a picture-in-picture zoomed on used to be blown up to full frame.

### The grid was not on the beat

`arrivalFrames` subtracted the first beat so the grid would "start at zero". The
caller then adds the music clip's position — which the analysis is already
measured from. Every piece slid earlier by however far the first downbeat sits
into the track. The spacing stayed perfect and the grid looked completely fine;
it simply landed on nothing. On a song with a 900ms intro, every piece was 27
frames early.

`planCuts` has always emitted window-absolute times. This now does too.

### The rest

- **Dragging a piece threw it past the whole grid.** `moveClip` resolves a drag
  with `findFreeSlot`, which walks forward past everything it collides with.
  Grid pieces all overlap and all end on the same frame, so one frame's nudge in
  either direction sent a piece to the end of the assembly, where it played
  alone over black. `moveClip` now asks whether a clip is already stacked where
  it sits — if it is, it is a layer, not a link in a queue, and the asked-for
  position is honoured. The filmstrip had the same hazard and gets the same fix.
- **The grid and the reel fought over one lane.** Both anchored at the music,
  both on the first unlocked video track, and the reel's `findFreeSlot` walked
  past the entire grid — displacing every shot several seconds late, off the
  music it had just been cut to. The grid takes the topmost lane now, and
  neither Build button is live while the other rule is running.
- **A project swap mid-analysis wrote orphaned clips.** Analysing goes to the
  sidecar and takes seconds; opening another project in that window left twenty
  clips stamped with an asset the new project has never heard of. Saving is
  silent when the file already has a path, and re-opening a project whose clips
  name a missing asset throws rather than offering to relink — so this was a
  quiet way to lose a file. The photograph and the lane are re-checked after the
  await.
- **"All at once" was not.** It asked for N arrivals and then collapsed them,
  which put every piece on one frame but stretched the grid's length over N
  beats of nothing happening.
- **A dark hairline along every seam.** `maskExpression` runs its softness
  INWARD from the edge it is given, so two cells meeting at a join are both
  transparent along it, and `over` of two zeros is a zero. Half a feather of
  bias is not enough either — `over` of two half-covered edges comes to three
  quarters, a grey line rather than a black one. Each cell's shape is now grown
  by a full feather with the feather fraction shrunk to match, so coverage is 1
  at the cell's own edge and falls to 0 inside the neighbour's solid area. The
  cells that do not tile — a plain square, a circle — are deliberately left
  alone.
- **Odd crops lost a pixel.** The export runs every rectangle through
  `safeCrop`, which rounds a dimension DOWN to even. An odd crop therefore lost
  a source pixel the box still expected, and `cover` amplified the difference by
  the cell's aspect — a grid of narrow strips came out as a staircase, each
  strip at a slightly different magnification. Crops are now grown outward to
  whole even rectangles, the same "grow, never shrink" rule the boxes use.

---

## 20. What the reference reel measures at

A screen recording of a CapCut template by `cpttmplate`, sent as "this is what I
was imagining". 19.76s, 1180x2556, 59.94fps, with the template's music on it.
Everything below is measured off that file rather than described.

### The track

112.3 BPM. Autocorrelating the onset envelope gives periods at 1.057s, 0.534s
and 0.267s — a bar, a beat and an eighth. A sixteenth is 134ms, which at 30fps
is exactly four frames.

### Two phases, one primitive

**0 to 7.6s — the assembly.** One photograph diced into a **4x4 grid**, pieces
arriving in scattered order until the picture is whole. This is sheet ① exactly,
and it is the thing already built.

**7.6 to 19.8s — strips.** Continuous footage with vertical strips, horizontal
bands and diagonal wedges of a BRIGHTENED treatment flashing in and out. Not
shot cuts: the underlying footage runs on, and what changes is which strips are
showing the alternate grade. Sampling that section every 133ms — one sixteenth —
shows the strips moving one notch per frame sampled.

Both phases are the same primitive with different settings: a masked cell landing
on a beat. What differs is whether the cell accumulates or is momentary, whether
it is a grid cell or a full-height strip, and whether it shows the photograph or
a treated copy of it.

### How tightly it is actually synced

56 visual changes detected in the preview area, against 55 onsets in the audio.
After removing a constant +70ms screen-recording lag:

| grid | within one video frame (33ms) | median error |
|---|---|---|
| quarter note (534ms) | 23% | 114 ms |
| eighth note (267ms) | 45% | 42 ms |
| **sixteenth note (134ms)** | **73%** | **20 ms** |

20ms is one frame at 60fps. The remaining 27% are mostly camera movement inside
a shot rather than a change, plus a stretch where the recording caught an
Instagram advert scrolling past.

Brightness flashes were measured separately: 10 of them, **9 on the sixteenth
grid**, and they arrive in bursts — three on consecutive sixteenths, then a gap.
A triple-flash stutter, not an even pulse.

### Cut density

| | changes | rate |
|---|---|---|
| assembly, 0-7.6s | 14 | 1.8/s |
| strips, 7.6-19.8s | 42 | 3.5/s |

Gaps between changes, in sixteenths: during the assembly mostly **2** (an eighth)
with some 3s and 4s; during the strips mostly **1** (a sixteenth) then 2.

So it roughly doubles in rate once the picture is whole, and it never holds
still for longer than half a bar.

### What this proved wrong

**The cadence control could not express it.** `beatsPerCell` ran from 1 to 8
BEATS. The reference lands pieces on EIGHTHS, so the fastest setting the app had
was half the speed of the thing it was modelled on. Beats are now subdivided as
well as skipped — 0.25, 0.5, 1, 2 and 4 beats — and the default is twice a beat.

Subdivisions are interpolated between the detected beats rather than derived
from the tempo, so they follow the performance: a bar that drags takes its
eighths with it, where a rigid tempo grid would come loose exactly where the
music is most expressive.

**"Never cut on every beat" needed splitting in two.** The finding in
`cutPlan.ts` is about SHOTS and it stands — a new shot every beat is frantic.
But this template changes something four times a beat and does not read as
frantic at all, because what changes is a treatment over continuous footage, not
the shot. Those are different rules and the codebase was applying one of them to
both.

### Still not built

The strips phase. Momentary cells rather than accumulating ones, full-height
strips and diagonal wedges as cell shapes, a brightened duplicate as the cell's
content, and flash bursts on consecutive sixteenths. All of it sits on the grid
machinery that exists; none of it is reachable from the panel today.

---

## 21. Strips — the reference's second half

Built from the measurements in §20 rather than from an impression of them.

`shared/render/strips.ts` is the geometry and `shared/automation/strips.ts` is
the timing, and the first is deliberately thin: a strip IS a grid cell —
`gridCells` with one row, or one column — so columns and bands cost nothing new.
Everything that makes the two effects look different is a setting.

| | the grid | the strips |
|---|---|---|
| lifetime | accumulates | one subdivision, then gone |
| content | the photograph | a brightened copy of the shot |
| cadence | eighths | sixteenths |
| lands on | its own layer, alone | a layer above footage that keeps running |

### Why this may fire four times a beat

`cutPlan.ts` spends its whole preamble arguing against cutting even once a beat,
and this rule ignores that four times over. They do not conflict. The finding
there is about SHOTS — a new shot every beat is frantic because nothing is on
screen long enough to read. Nothing here changes the shot. The footage runs on
underneath and what changes is which slices of it are wearing a different grade,
so there is nothing to re-read and the rate is felt as rhythm.

Two different rules; the codebase had been applying one of them to both.

### The diagonal

Columns and bands are crops and boxes. A band at an angle is not a rectangle of
the source, so it is the whole frame with a turned rectangle masked out of it —
a per-pixel expression, affordable only because a flash is four frames long.

The part worth writing down is how a band moves sideways. `maskExpression`
rotates about the shape's centre, so sliding a band across the frame means
moving that centre along the band's own PERPENDICULAR: for a band at angle t, an
offset of p pixels is `(-p·sin t, p·cos t)`. Offsetting x alone slides the band
along its own length, which looks like nothing happening at all.

The rectangle is also made far longer than the frame, so its ends are never in
shot at any angle — a band whose end wanders into view reads as a floating box
rather than a sweep.

Four rendered tests cover it: the band comes back at the angle it was asked for
(checked at 30° and 62°, so the measurement tracks the parameter rather than
agreeing with one number), one of five bands covers between a tenth and a third
of the frame, five together leave less than 2.5% of it dark, and two
neighbouring bands overlap on under 8% of what they cover.

### What it does not do

The flashes take the shot's own asset, so what lights up is a treated copy of
the same picture — the effect depends on the viewer recognising it. They are
silent, they sit on the track above, and deleting every one of them leaves the
shot exactly as it was.

---

## 22. Cutting to the lyric

Beats are the metre. They are not where the expression is. A singer pushes
ahead of the beat or lays back behind it, and that displacement IS the
performance — so an edit placed on the beat during a vocal line reads as
mechanical, and the same edit placed on the sung syllable reads as though
someone was listening. This is the second source.

### Pulling the song apart, with the ffmpeg we already ship

`src/main/stems.ts`. Mid/side, and the two halves are not equally good, which
is worth saying rather than calling both of them "separation":

| | what it is | measured |
|---|---|---|
| **instrumental** | the side signal, L−R | centred tone **−29 dB**, panned tones untouched |
| **voice** | mid, high-passed at 200, low-passed at 8k, levelled | voice kept at full level, bass **−13 dB**, hard-panned content only **−3 dB** |

So the instrumental is a real cancellation — that is sheet ⑥'s "instrumental
only", done, with no new dependency. The voice is an EMPHASIS and the result
says so in a `quality` field, because speech recognition needs the words
legible rather than the stem pristine, and calling it "the vocals" would be a
lie the rest of the code would then believe. *(2026-12-22: from 0.1.0-beta.2 the
file in Upload is named "(vocals, quick split)", and the other half
"(instrumental, quick split)"; the `quality` field is unchanged.)*

Both halves come out of ONE ffmpeg invocation. Decoding a five-minute song twice
to write two files from the same input is the kind of waste that only shows up
later as "why is this slow".

A mono source has no side signal at all, so the chain forces stereo first —
otherwise a mono song comes back with a silent "instrumental" and no error. That
case has its own test.

**Demucs** is the real separation and lives in the sidecar as
`capabilities/stems.py`, optional because it brings torch — several hundred
megabytes for one feature. It is not in `requirements.txt`; there is a
`requirements-stems.txt` for people who want it. Absent, the sidecar reports the
capability degraded and the app falls back without being asked.

### Where the punch is

`shared/automation/lyrics.ts`. The granularity ladder, and where it stops:

| level | source | status |
|---|---|---|
| beat, bar, drop | librosa | built |
| **word** | Whisper word timestamps, on the voice track | built |
| **syllable** | the word's own spelling and span | built |
| phoneme | a forced aligner | **deliberately not** |

Phonemes are left out on the numbers rather than on effort. At 30fps one frame
is 33ms and phonemes sit 50–80ms apart, so the entire range of the thing is one
or two frames. It earns its keep for lip-sync. It does not pay for itself in a
music edit, where syllables are already finer than the eye resolves.

What DOES pay is which sound a word opens on. A plosive — p, b, t, d, k, g —
begins with the vocal tract sealed and then releases it, so it has a genuine
transient in it, the same shape as a drum hit. A word opening on a vowel has no
edge to cut on at all. That difference is worth more than any amount of extra
timing precision and it costs a lookup table, read off the spelling — which
sounds like a compromise and mostly is not, since the first sound of the written
word and of the sung one are the same sound.

### The hybrid, which is the whole point

Not a choice between beats and lyrics. `planCuts` now takes a third source:

- **structural moments first** — a drop is a bigger event than a word.
- **then lyrics**, at their own times.
- **then the grid** fills what is left.

Order is the entire mechanism. `push` refuses anything within 120ms of a cut
already placed, so whichever source goes first owns the moment. A lyric inserted
after the grid would lose to a grid cut two frames away and be silently replaced
by the mechanical version of itself — which is precisely the thing cutting to
the lyric exists to avoid.

The snap window is **16ms**, half a frame, and deliberately tiny. A vocal 30ms
off the beat is a performance and is left alone; one 8ms off is the same moment
and may as well be tidied. `offGridShare` reports how much of the vocal survived
un-quantised — if it comes back near zero the window is too wide and the edit has
been quantised into the thing it was supposed to be an alternative to.

**A lyric cut never gets a transition**, even when the caller asks for
transitions on everything. The reason to put an edit on a plosive is the
hardness of it; dissolving through that moment spends it.

---

## 23. The chain, end to end — and two bugs it exposed

"Cut to the words" in the reel panel. One toggle, four steps:

    split the song   ->  voice + instrumental (mid/side, §22)
    read the vocal   ->  words with their own timings
    weigh the words  ->  a plosive is an attack, a vowel is not
    plan             ->  a third source beside the grid and the structure

Nothing about it is required. A track with no words, a model that is not
installed, a transcription that comes back empty — each of those means the reel
is built on beats alone, which is what it did before any of this existed. The
toast says so and the build carries on.

Every shot is labelled with what it landed on, so the timeline reads back
against the song:

    section change
    on "Break"
    on "tonight"
    on "dance"
    on the drop
    on "gone"
    on the beat
    on the beat

"away", "and" and "over" are missing from that list, and should be: all three
open on a vowel and have no edge to cut on.

### The reel had been drifting off the beat all along

Driving the chain in the harness showed the lyric cuts landing near the words
rather than on them — and then showed something worse. The planner was exact;
the timeline was not:

| planned frame | 0 | 61 | 121 | 180 | 240 | 301 | 360 | 420 |
|---|---|---|---|---|---|---|---|---|
| **landed on** | 0 | 61 | 121 | 181 | 234 | 295 | 347 | 400 |

Cumulative, and worse the further in it went. `addTransition` closes the
timeline up around the overlap — the incoming clip slides back to meet the
outgoing one and **everything after it follows**. That is correct for a
hand-cut edit, where a transition consumes time and the rest closes up behind
it. For anything cut to music it is silently destructive: every start was
computed against a beat, and each transition drags all the later ones off it.

Note the two clips at 295 and 400 that have no transition of their own. They
were displaced by somebody else's.

At the default rate — a majority of cuts carrying a treatment, seven frames each
— a thirty-shot reel finishes close to **four seconds adrift** of the track it
was cut to. Nothing reported it, because every individual transition was doing
exactly what it said.

`anchorTransition` takes the overlap out of the OUTGOING clip's tail instead:
the previous clip plays a few frames longer and the incoming one stays where the
music put it. The renderer sees no difference — the incoming clip's first N
frames overlap the outgoing one either way — so the transition simply begins on
the beat rather than finishing near it. `addTransition` keeps its rippling for
the timeline UI, where it belongs. *(2026-12-18: from 0.1.0-beta.2, built and not
released, a transition put on by hand anchors too when the clip before can
play longer (`handTransition`, `src/shared/edit/recipes.ts`, marked
`transitionIn.anchored`). It ripples through `addTransition` when it
cannot, or when the clip already carries an unmarked transition.)*

### And a frame of slop underneath that

With the ripple gone, one frame of drift remained from the fourth shot on.
Shot lengths were measured from the millisecond gap between cuts while their
positions came from frames, and the two round independently — so a shot could
come out a frame too long, overlap the next, and send `findFreeSlot` off to
nudge that one a frame later. Measuring between the cuts' own FRAMES makes the
shots tile exactly, with nothing to resolve.

Both rules had it. Both are fixed, and the reel tiles exactly at 117 BPM, which
is a tempo whose beat divides into nothing.

### Where it lands now

| shot | error |
|---|---|
| on "Break" | −7 ms |
| on "tonight" | +3 ms |
| on "dance" | −15 ms |
| on "gone" | +8 ms |

Every one inside half a frame, which at 30fps is the floor. There is nothing
left to take out.

(2026-11-30: the clip maker's dissolve between two cards' clips is anchored
too, and was seen reaching past the outgoing clip's out point: §64.)

---

## 24. Speech, as a provider rather than an engine

Sheet ⑦ wants a narration video, and the voice is the part of it with a real
choice behind it: a model on this machine, or somebody's API. That choice is not
ours to make — a photographer on a plane wants the local one, someone who wants
a particular hosted voice wants theirs, and either should be able to change
their mind without the rest of the app noticing.

So speech is a PROVIDER. `shared/voice/provider.ts` is the contract and all the
decisions; it has no network, no filesystem and no ONNX in it, so what happens
is testable without any of them installed.

### Two behind one door

| | where | cost | key |
|---|---|---|---|
| **kokoro** | sidecar, ONNX Runtime | none per use | none |
| **hosted** | any OpenAI-shaped `/v1/audio/speech` | theirs | theirs |

Kokoro-82M was picked for the local slot on two grounds: it synthesises faster
than real time on a laptop CPU, and it has an ONNX build — so it runs on the
runtime the depth model already brought. Every other TTS worth using wants
torch. This costs a model file rather than a stack.

The hosted shape is worth singling out because **it is not only OpenAI's**.
Kokoro-FastAPI serves the same model over the same endpoint, so "ours or theirs"
is not even a fork in the road: the same voice can arrive either way and the
setting is really about where the compute happens. Point `baseUrl` at
`http://localhost:8880/v1` and the hosted provider is a local one.

Both return a wav on disk, so everything upstream imports an ordinary asset and
never learns which answered.

### The rules that matter

**`auto` prefers local.** Not because it is better — it is a small model and a
hosted voice may well beat it — but because a default that quietly starts
spending someone's credits is a bad default however good it sounds.

**An explicit choice is never substituted.** Someone who picked a specific
hosted voice and silently got the local model has been handed a different
performance without being told, which is worse than an error because it renders.
`auto` is the only setting allowed to fall back.

**When neither works, both reasons are reported.** "Kokoro is not installed" on
its own sends someone off to install a model when they had meant to use their
own API and simply had not pasted the key in yet.

**The key never leaves the main process, and never reaches a message.** A 4xx
body is worth showing — it is where "that model does not exist" and "you are out
of quota" live — so the body is shown with the key taken out of it, rather than
swallowed whole to be safe. `redactKey` is pure and tested for it.

**Speech is cached on what changes the audio**, which includes the provider that
actually ran but not the provider that was *chosen* — so switching from `auto`
to `kokoro` does not invalidate a cache that was already Kokoro's.

**Long text is split on sentences.** Every engine degrades on long input, and
hosted ones tend to return an error rather than a shorter take. Sentence
boundaries are where a voice would draw breath anyway, so the joins land where
the ear expects a pause.

### A note on what nearly shipped

Two source files ended up with a literal NUL byte in them — the separator
`speechKey` joins on, written by a script as a raw byte rather than an escape.
It compiled, it passed, and it was invisible in review. Both are escapes now,
and a sweep confirms nothing else in `src/` or `tests/` carries one.

---

## 25. The two ffmpegs

The first CI run on Windows found three problems in a row, and only the third
was interesting. The first two were packaging: a stray file named
`sidecar/:memory:.ses`, whose colon is illegal on Windows and made `git
checkout` fail outright with exit 128 — the code never ran at all — and a bare
`assets` line in `.gitignore`, which matches at every level and had silently
swallowed three real source files.

The third is a standing constraint and belongs here.

### `@ffmpeg-installer` ships a different ffmpeg per platform

| platform | package | `ffmpeg` field | what it actually is |
|---|---|---|---|
| macOS arm64 | 4.1.5 | `92718-g092cb17983` | reports itself as **4.4** |
| win32-x64 | 4.1.0 | `20181217-f22fcd4` | **master, 17 Dec 2018** |

That is not a guess about Windows: every render there died with

    [Parsed_anullsrc] Option 'd' not found

and `anullsrc` gained its duration option in ffmpeg **4.2**. So the floor is
below that.

**But "4.1" is the wrong way to think about it, and thinking that way costs
time.** The Windows binary is not the 4.1 *release* — the package's own `ffmpeg`
field says `20181217-f22fcd4`, a static nightly of ffmpeg **master** taken a
week after the 4.1 branch point. So the floor is a DATE: whatever had been
merged to master by **2018-12-17**.

`tpad` is the proof that the distinction matters. It first appears in the 4.2
release, so "added in 4.2" says it cannot be used here — and `holdFilter` has
emitted it since the beginning. It was merged on **30 October 2018**, before the
snapshot, so it is in the Windows build, and Windows CI renders with it happily.
An audit that judged by release number alone would have sent us rewriting code
that works.

The three that genuinely bite all landed in master *after* that December date,
which is why they are absent even though they are "only" 4.2 features. The rule
to apply: **an option is safe if it was MERGED before 2018-12-17**, whatever
release first carried it — and the release number is only a first approximation
of that.

The immediate fix was small — the option was never needed, because the output
already carries `-t`, which is what actually bounds the stream. Measured both
ways on the same graph: 4.00s with it and 4.00s without.

`adelay`'s `all` option went the same way, and that one had a trap in it.
Dropping `all=1` and leaving `adelay=500` would have been *worse than the error
it replaced*: a bare delay applies to the FIRST CHANNEL ONLY, so every clip with
a timeline offset would have played its left channel late and its right on time
— a desync that renders happily and sounds wrong. Measured on a stereo tone:

| form | left | right |
|---|---|---|
| `adelay=500:all=1` | delayed | delayed |
| `adelay=500\|500` | delayed | delayed |
| `adelay=500` | delayed | **still playing at −24dB** |

So the delay is repeated once per channel, eight times — enough for 5.1, and
harmless on stereo where the extras are ignored.

**The standing rule it leaves behind: anything reached for in a filter graph has
to exist in the OLDEST bundled build, not the newest.** Developing on 4.4 and
shipping 4.1 means a filter added in between works perfectly for months and then
fails for every Windows user, with an error nobody on the team can reproduce.

### Two escaping bugs that could only happen there

A path inside a filtergraph crosses TWO parsers, and they want different amounts
of escaping. Measured by creating a real file at a path containing each
character and seeing which form actually opened it:

| character | backslashes |
|---|---|
| `,` `[` `]` `;` | 1 — graph-level separators |
| `:` `=` | 2 — the graph parser eats one on the way past |
| `'` | 3 — a quote at both levels |
| space | 0 |

One backslash on a colon — the form every example shows, and the form this
codebase used — silently drops everything before it. On macOS nothing precedes
the first colon. On Windows it is the drive letter, so `C:/Users/…/captions.ass`
reached ffmpeg as `/Users/…/captions.ass` and every export touching a subtitle
file, a LUT or a look failed.

The concat demuxer has its own, different rule: backslash is an escape character
there, inside quotes as much as out, so `file 'C:\Users\…'` names a file with a
tab in it. Forward slashes throughout, and `'\''` for a literal quote.

An existing test asserted the broken escaping and had passed for months. That is
the third test in this project found encoding the bug it was meant to guard.

### `amix`'s `normalize`, and why the standard workaround is wrong

The third one, and the first that could not be fixed by deleting the option.

`amix` divides by its input count unless told otherwise: two clips and each is
halved, three and each is a third. `normalize=0` switches that off, and arrived
in **4.2**. It only appeared once a project had two audio streams, which is why
one test failed — *concatenates two trimmed clips* — while every single-clip
render passed.

Every forum gives the same pre-4.2 workaround: `dropout_transition=0` plus a
compensating `volume`. **It is wrong.** Measured, mixing a 3s tone with a 1s one
and reading the mean level in each second:

| form | 0–1s | 1–2s | 2–3s |
|---|---|---|---|
| `normalize=0` | −21.1 | −24.1 | −24.1 dB |
| `dropout_transition=0`, `volume=2` | −21.1 | **−18.1** | **−18.1** dB |
| neither | −27.1 | −28.8 | −25.8 dB |

The long tone alone measures −24.1 dB, so the middle row is **6 dB hotter than
its own source**. The moment the short input ends, amix renormalises to one
active stream — and the compensating `volume` then doubles something already
correct. The bottom row is worse still, and *ramps*, because the 2s dropout
transition is audible as a swell.

The fix is to remove the premise: pad every input to the full timeline first, so
nothing ever drops out, the divisor stays at N for the whole render, and
multiplying by N undoes it exactly.

    [dia]apad,atrim=end=3.000000[aoutp0];
    [oth]apad,atrim=end=3.000000[aoutp1];
    [aoutp0][aoutp1]amix=inputs=2:duration=longest:dropout_transition=0,volume=2[aout]

Summed against the `normalize=0` output with one inverted, the residual is
**−91.0 dB** — the 16-bit quantisation floor. The same samples. `apad`, `atrim`
and `volume` all predate 4.0 by years, so there is no version branch to keep in
step.

And, for the fourth time in this project, an existing test asserted the broken
form — `toContain('amix=inputs=2:duration=longest:normalize=0[aout]')`. It did
not merely miss the bug; it required it. It now asserts that both streams reach
the output and neither is halved, which is the behaviour, not the spelling.

### What makes this class catchable now

macOS allows a colon in a filename. So
`tests/integration/filterPath.int.test.ts` reproduces the drive-letter case
locally: it writes a real LUT at a path containing each awkward character and
checks ffmpeg opens it. Reverting the fix fails 5 of its 7 cases on a Mac.

Windows does *not* allow a colon, which is the joke at the centre of that file:
the two cases that build a directory named `x:y` cannot run on the one platform
that cannot avoid colons. They are skipped there and lose nothing, because every
path on a Windows runner is already `C:\…`. A `runIf` test asserts that drive
letter is present rather than assuming it.

The version floor used to have no local check — there is only one ffmpeg on this
machine. `tests/oldestFfmpeg.test.ts` is the substitute: it builds the graphs for
four project shapes and fails if any of them contains an option newer than 4.1,
naming the version and the pre-4.2 alternative. It is a blocklist, so it cannot
catch something nobody has thought of, but all three bugs above are in it and it
runs in 200ms on a Mac rather than four minutes on a Windows runner. It is
verified by mutation: putting `normalize=0` back fails three of its cases.

If ffmpeg is ever unified across platforms, delete that file rather than
maintaining it — the whole class goes with it.

### The same filter, a different answer: `chromakey`

The blocklist catches a filter or option that is MISSING on the old build. It
cannot catch one that is present on both and computes something different —
and `chromakey` does. The 2018 snapshot measures a key's distance as
`sqrt(du² + dv²) / 255`; the newer build divides by a further √2. At the same
Similarity the Windows export kept pixels the Mac export keyed out. Nothing
failed to run; five of CI's render checks failed on the numbers, and the √2
predicts every one of them exactly (#00b140 over pure green: the newer
formula 53, √2 gives 234, Windows gave 234).

A version check would have to know when the formula changed; a measurement
does not. The app keys one patch on the binary it has and reads the alpha
back (`keyScaleFromProbe`, `main/render/keyScale.ts`), then scales Similarity
and Soften — both distances — so either build keys what the model, and the
preview's shader, say. The render tests take the same probe
(`integration/output.ts keyScale()`).

The lesson is the one CI keeps teaching: a filter that EXISTS on both builds
has not been shown to AGREE on both. Anything the preview has to match
(`chromakey`, `eq`, `colorchannelmixer`, `despill`) needs its render check to
run on the Windows runner, not only on this Mac — and the runner's results
need reading. These went red for a day before anyone looked.

### 26. What a full platform audit found afterwards

Five independent lenses over the codebase, each finding adversarially refuted by
a second reader. **Four of eight claims survived.** The four that died are worth
as much as the four that lived, because each was plausible:

- **`tpad` is 4.2, so it breaks Windows** — refuted by the build-date fact
  above. The most expensive wrong answer available.
- **`minterpolate`'s `scd_threshold` defaults to 5.0 on the Windows build and
  10.0 on 4.4, so slow motion judders there** — the version facts were correct
  and the failure still did not reproduce. Rendering the real chain at both
  thresholds gave *byte-identical* output for a whip pan, mandelbrot pans at
  three speeds, testsrc2, per-frame noise, and a static-then-whip-pan at seven
  speeds. The 5–10 band means an average luma change of 13–26 levels, which
  ordinary motion never reaches.
- **The sidecar's `python3` fallback breaks on Windows** — `service.ts` already
  branches on win32, and nothing shipping reaches the fallback.
- **The `.venv/bin/python` test gate skips the sidecar suites on Windows** —
  true, but nothing creates that venv on *any* platform, so both runners skip
  identically.

What survived was smaller and duller than any of them, which is usually how it
goes:

| where | what |
|---|---|
| `maskTags.ts`, `stems.ts` | missing `windowsHide` — every other spawn in `src/main` has it. 412 console windows on a cold transition library |
| `maskTags.ts` | seven `.svg` masks have no decoder; the failure was never cached, so they re-spawned ffmpeg **every launch, on both platforms** |
| `Library.tsx`, `media.ts` | the renderer has no `node:path` and joined with a literal `/`, so a renderer-built path never string-equalled a `path.join` one on Windows and the audition dedup silently did nothing |

The last one is the interesting shape: both spellings *open the same file*, so
nothing broke — only the comparisons between them. `src/shared/assetPath.ts` now
does that join, and its test asserts agreement with `path.win32.join` rather
than asserting a literal, so the two sides of the IPC cannot drift apart.

One lens — every regex that parses ffmpeg's stderr, where CRLF was the obvious
suspect — read 46 files and found **nothing**. Worth recording, so nobody pays
for that search twice.

---

## 26. Audio fades — `afade`, and which curve is old enough

Fades were the last obvious hole in the audio path: no `afade` anywhere, and
the only way to soften an entry was to place four points on the drawn volume
envelope by hand.

**`afade` itself is not the risk.** The filter is from 2013, comfortably older
than the 2018-12-17 Windows snapshot (§25), and `t` / `st` / `d` are all
original options. What needed checking was the **curve**.

`-h filter=afade` lists nineteen of them in one flat list, and nothing about
`losi` announces that it is years newer than `tri`. But the list is an
**append-only enum**, so the index is the age ordering:

```
nofade -1   tri 0   qsin 1   esin 2   hsin 3   log 4   ipar 5   qua 6
cub 7   squ 8   cbr 9   par 10   exp 11   iqsin 12   ihsin 13
dese 14   desi 15   losi 16   sinc 17   isinc 18
```

`tri` and `qsin` are 0 and 1 — the filter's first commit. Everything with a
high index is a later addition, and the four at the top of the list
(`losi`, `nofade`, `sinc`, `isinc`) are now in `tests/oldestFfmpeg.test.ts`'s
blocklist. That is an argument from the binary's own output rather than from a
release note, which is the distinction §25 was written about.

**Which curve, measured.** A 4s 440Hz tone faded out over its last two
seconds, sampled in quarter-second windows against a flat control at −21.1 dB:

| curve | 10% in | 50% in | 85% in |
|---|---|---|---|
| `tri` | −1.9 dB | −7.8 dB | −17.6 dB |
| `qsin` | −0.4 dB | −4.6 dB | −13.7 dB |

Linear amplitude drops away early and then crawls, which is why a `tri`
fade-out on music sounds like someone pulling the plug halfway through. `qsin`
holds the level and then goes. It is the default here.

The full `qsin` fade-out shape, on a 6s tone fading over its last two, is
worth having written down so nobody has to re-measure to pick a test
threshold:

```
control −21.1   4.5s −22.5   5.0s −25.7   5.4s −30.2   5.7s −38.5   5.85s −44.5
```

**Where it goes in the chain, and why that is the whole correctness.**

```
aformat → aresample → atempo → volume → afade → adelay
```

*After* `volume` so a fade **multiplies** whatever the envelope drew rather
than replacing it — they are separate controls and both apply, as in any DAW.
*Before* `adelay` because `afade` is handed an absolute time, and until the
delay runs the clip's stream still begins at zero however far along the
timeline the clip sits. A fade written after the delay would need every time
offset by the clip's position, and getting that wrong pushes a fade-out's
start past the end of the stream, where **it silently does nothing**. That is
the same units trap the volume envelope hit, from the same cause.

**`afade=t=out` is told where the fade BEGINS**, not where it ends. A two
second fade on a six second clip is `st=4:d=2`. The mirror-image bug renders a
clip already silent for its last four seconds, which reads as the fade length
being ignored rather than as an off-by-a-start-time.

**Overlapping fades are made to meet, not rejected.** Trim a clip down under
fades that were already set and the two walk through each other; `afade=out`
would then start before `afade=in` finished and the clip would go quiet in the
middle and stay there. `clipFades` reduces both in proportion until they sum
to the clip exactly.

Six mutations checked, including both halves of the chain order. The
integration test measures decibels out of a rendered file rather than
asserting the filter string — §1 is the reason — and it runs on Windows CI,
which is what finally settles `qsin` on the 2018 build.

---

## 27. Crossfades — overlap IS the crossfade, and `acrossfade` is not needed

Two findings, and the second one deleted most of the work the first implied.

**Overlapping clips were 3 dB hot.** `anchorTransition` genuinely overlaps its
two clips — that overlap *is* the video dissolve — so for the length of every
dissolve both soundtracks played at once, at full. Rendered through the real
plan with 440Hz against 1170Hz and measured inside one file:

```
before overlap  -24.1     in overlap  -21.1     after  -24.1      jump +3.0 dB
```

Exactly what two uncorrelated signals summing gives, because that is what it
was. Nothing wrote a fade because nothing knew to.

*(The −24.1 against a raw file's −21.1 is not a second bug. It is the mono →
stereo upmix in `aformat=channel_layouts=stereo`, which is power-preserving
and therefore −3 dB per channel. The `mixFilters` pad-and-scale formula was
checked in isolation and is unity: A alone, A mixed with silence, and
`normalize=0` all measure −21.1.)*

**`acrossfade` is unnecessary.** An equal-power crossfade is just an overlap
with `afade=out` on one side and `afade=in` on the other — and `qsin` against
`qsin` sums flat. Measured over a two-second overlap:

| | 2.0s | 4.2s | 5.0s | 5.8s | 7.0s |
|---|---|---|---|---|---|
| source, no fade | −21.1 | −21.1 | −21.1 | −21.1 | — |
| overlap + `qsin`/`qsin` | −21.1 | −21.1 | −21.1 | −21.1 | −21.1 |
| **`acrossfade=c1=qsin:c2=qsin`** | −21.1 | −21.1 | −21.1 | −21.1 | −21.1 |
| overlap + `tri`/`tri` | −21.1 | −22.7 | **−23.9** | −21.5 | −21.1 |

The overlap-plus-fades row and ffmpeg's own `acrossfade` row are the same
numbers. So `acrossfade` buys nothing — and it would cost a great deal: it is
a **two-input filter that consumes both streams and emits one**, which would
force the audio graph from "delay each clip and mix them all" into "build a
concatenation chain per track". Every clip in this project is an independent
padded input into one `amix` (§25), and that structure is load-bearing for the
2018 Windows build.

The `tri` row is why the curve matters here rather than being taste: a linear
crossfade has a **2.8 dB hole** in the middle of every join.

**So the rule is: overlap on a track means crossfade**, derived at render in
`fadesWithNeighbours` rather than stored. It is true of every overlap however
it arose — a dropped transition, the crossfade action, a reel the automation
built — without any of them having to remember. An explicit fade always wins,
tested with `fadeIn: 0` specifically, since "no fade here despite the overlap"
is a real answer and the falsy one.

Neighbours are read **per track**. Two tracks overlapping is the whole point
of having two; treating that as an edit point would duck the music every time
a sound effect landed on it.

(2026-11-30: the clip maker repeats a short song as overlapping clips on
one track, crossfaded by this rule, and its music is ducked under talk:
§64.)

---

## 28. Loudness — `loudnorm`, and the two things it does behind your back

Without normalisation, how loud an export comes out is whatever the source
happened to be. Every platform measures the same way now — integrated LUFS,
ITU BS.1770 — so the fix is to hit a number instead of eyeballing a meter.

`loudnorm` merged in **3.1 (June 2016)**, comfortably inside the 2018-12-17
floor (§25). It is on the Windows build and the integration test runs there.

> **Since 2026-12-25 (`c7e22f5`) an export does not use the single pass any
> more, unless the mix cannot be measured: it hears the finished mix first and
> lays one gain on it. "If drawn-envelope material ever sounds squashed" came
> true: §74 has the numbers. The two traps below still hold for the fallback.

**Single pass is enough here.** Measured on this build, three sources spanning
twenty-six decibels, normalised in one pass and re-measured:

| source | before | after |
|---|---|---|
| quiet sine | −41.75 LUFS | **−14.04** |
| loud sine | −15.75 LUFS | **−14.04** |
| pink noise | −20.72 LUFS | **−14.01** |

Within 0.04 LU of target. The two-pass form — measure, then apply one static
gain with `linear=true` — is more transparent on dynamic material, but it
needs an analysis run over the whole timeline before the render can start, and
0.04 LU is far inside both what anyone can hear and what the platforms
re-normalise away. Two-pass is the refinement to reach for if drawn-envelope
material ever sounds squashed, not before.

Pink noise also came back at a true peak of **exactly −1.00 dBFS**, the `TP`
target, so the ceiling is honoured rather than approximated.

### The two traps

**It emits 192 kHz.** Every time, whatever went in. Nothing about the sound
reveals it — the file is simply four times the samples, disagreeing with
`settings.sampleRate` everywhere else in the app that reads it, and four times
the work for the AAC encoder. The rate has to be pinned back explicitly.

**A bare `aresample` after it fails.** Not a warning — the render dies:

```
[Parsed_aresample_1] Cannot select channel layout for the link between
                     filters Parsed_aresample_1 and format_out_0_0
Error reinitializing filters!
```

Nothing downstream can work out what came out of `loudnorm`, so the layout has
to be stated in the same breath. The fix is one filter:

```
loudnorm=I=-14:TP=-1:LRA=11,
aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo
```

*(A related failure cost ten minutes and is worth recording so nobody repeats
it: `loudnorm` on a MONO input, with or without a resample, fails with
"Failed to inject frame into filter network: Invalid argument". It looked at
first like short clips failing — a 0.8s file died — but a 0.8s STEREO file is
fine and an 8s mono one is not. Length was never the variable. Every clip is
forced to stereo before the mix here, so it cannot arise in this graph, and
the explicit `channel_layouts=stereo` makes sure of it.)*

### Where it goes, and where it must not

Last, on the finished mix. Normalising a clip before the music joins it would
target a number that stops being true the moment anything else is added.

**Never on the silence branch.** A project with no audio takes the `anullsrc`
path, and `loudnorm` measures silence at **−inf LUFS** — asking it for a
finite target is a request to amplify nothing by an unbounded amount.

### On by default, for new projects only

`DEFAULT_SETTINGS` carries −14 and a missing `loudness` means off. That
asymmetry is deliberate: two exports landing at different levels is the thing
being fixed, so the default has to be on — but switching it on for a project
someone has already finished would change how it sounds with nothing on screen
to say why.

The change broke six existing tests in `render.test.ts`, all of which assert
the MIXER's output label. They now build their fixture with normalisation off,
because each is about whether two streams reach the mixer or a muted clip is
dropped before it — not about what is appended afterwards.

## 29. The export's shape — codecs, bitrates, and a stretch nobody saw

B2 (docs/FIX.md). Everything here was measured on the bundled macOS binary;
the Windows one cannot be measured from a Mac, so the app probes itself there.

### Listed is not working

`h264_videotoolbox` is in `ffmpeg -encoders` on the bundled macOS build and
then fails to open a compression session (`-12908`), even with `-allow_sw 1` —
at least inside the development sandbox, which may be the cause and may not.
So nothing is offered on the strength of the list: `main/render/encoders.ts`
encodes ten real frames with each listed candidate, using `encoderArgs` itself
— the arguments the export will run — and offers only what succeeded. Cached
for the process.

`libx264`, `libx265` and `prores_ks` all encode with the arguments in
`render/encode.ts`, bitrate mode included. ProRes lands as `apch`
`yuv422p10le` in QuickTime. The container is named with `-f`, never left to the
extension: an MP4 cannot hold ProRes, and a name typed as `.mp4` before
switching codec must not be what decides.

### AAC at 320k writes less than at 256k

ffmpeg's native AAC encoder, on stereo white noise (the hardest thing to
compress, so a target is actually spent):

| asked | written |
|---|---|
| 192k | 195 kb/s |
| 256k | 260 kb/s |
| 320k | **248 kb/s** |

Pink noise at 320k: 244. So 320 is not offered — a setting labelled higher that
comes out lower is worse than no setting — and a stored 320 maps to 256
(`audioKbpsFor`). A sine at any setting writes ~74 kb/s, which is why a pure
tone cannot test this.

### A bitrate test needs a picture that costs something

A clean `testsrc2` at 320×240 needs about 0.6 Mbps even at CRF 14, so a 2 Mbps
cap never binds and a "bitrate is respected" test passes for the wrong reason.
Moving noise at 720p (`testsrc2` + `noise=alls=40:allf=t`) spends whatever it
is given.

### The camera move stretched tall photos

`kenBurnsFilter` runs its move at a working size capped for speed — and the cap
was `min(2560, w)` × `min(1440, h)`, each side on its own. That assumes a
landscape picture. A 3024×4032 phone photo in a 1080×1920 reel wants a working
height of ~1738 (canvas fit × zoom headroom); the height was cut to 1440 and the
width was not, so the photo went into `zoompan` at 1304×1440 — 0.906 instead of
0.75, **21 % too wide** — and came out stretched. Every Ken Burns on a tall
photo in a vertical reel, which is the wedding reel. The preview never went
through this path, so it looked right on screen.

Measured with a white square on black (`integration/motionAspect.int.test.ts`):
20.6 % out of square at 9:16, 137 % at 4K, and the landscape control fine. The
cap was never what bounded the cost anyway — `factor` already limits the working
picture to the canvas plus the headroom the deepest zoom needs — so it is gone,
and one factor scales both sides.

### White balance is `colorchannelmixer`, and it keeps alpha

B3. `colortemperature` merged in 2021 and is on the floor blocklist, so white
balance is per-channel gains on `colorchannelmixer` (2013). Measured on the
bundled binary, a `0x808080` grey at 50 % alpha in `yuva420p` through
`rr=1.208:gg=0.966:bb=0.725`: out comes `98 7a 5b 7f` — 152, 122, 91, alpha
kept. The grey decodes as 126 on the way in, and 126 × the gains is 152.2,
121.7, 91.4: the gains are applied exactly. `-filters` lists it `TSC`, so it
takes `enable` — an adjustment layer needs that — and `eq` is `T.C`.

### A mask used to throw away the clip's own alpha

Found while planning B3's chroma key, which has the same shape of problem.
Every alpha shape — sticker matte, clip matte, reveal mask, luma wipe — was
multiplied into one stencil and put on with `alphamerge`, which REPLACES alpha.
The clip's own transparency was never one of the shapes. Measured: a 4:3 blue
clip fitted into 16:9 over a red track, reveal mask covering the frame — the
fit's see-through side bars came out 0,0,0 where they should have shown the
red; without the mask they did. A half-transparent PNG went opaque the same
way. The clip's own alpha (`split`, `alphaextract`) is now the first shape and
everything multiplies into it (`integration/maskOwnAlpha.int.test.ts`).

### Chroma key — ffmpeg's arithmetic, written down so the preview can copy it

B3. `chromakey` (2015) and `despill` (2017), both older than the Windows
build. `render/chromaKey.ts` holds the model; the preview's shader and the
export's filters both take their numbers from it. Measured on the bundled
binary with patches of known colour (`integration/chromaKey.int.test.ts`):

- **A pixel's chroma is the stream's own U and V** — for a picture that
  arrived as RGB, swscale's BT.601 limited range: pure green is (54, 34).
- **The KEY colour is converted differently**: the full-range JPEG formula in
  10-bit fixed point (`RGB_TO_U`/`RGB_TO_V`, colorspace.h), so pure green keys
  at (44, 21). Copy the pixel formula for the key and every key is off.
  A consequence: a key picked off the screen itself sits about 0.03 of
  `similarity` from that screen, not 0. The default 0.12 covers it.
- **Distance** is `sqrt((du² + dv²) / (255² · 2))`, averaged over the 3×3
  neighbourhood; **alpha** is `clip((d − similarity) / blend, 0, 1) · 255`,
  TRUNCATED — or a hard cut at `similarity` when blend is 0. The model
  predicts every one of 18 patches × 5 keys within 4 levels.
- **`chromakey` REPLACES alpha**, like `alphamerge`. So the export keys a
  copy, keeps only its alpha, and multiplies it into the clip's own —
  straight after the fit, before the grade (a key measured on graded greens
  moves). It was first built as one of the late stencil shapes; a keyed clip
  that was then turned failed the whole export, because `finish` (the turn)
  runs before those shapes when there is no mask, and the box-sized key met a
  grown picture.
- **Despill**: `spill = max(g − (r·mix + b·(1−mix)), 0)`, and `green=−amount`
  takes that much out (200 → 90 at full, 145 at half); alpha kept.

**Preview parity, measured in the harness** (patch PNG over a black track,
alpha read back as displayed ÷ source): across 6 keys × 18 patches, soft
edges included, the WebGL shader is within 6/255 of the model; despill on
kept patches is exact. The shader's chroma coefficients are interpolated from
`PIXEL_U`/`PIXEL_V` rather than typed out a second time. Footage encoded
BT.709 keys on its own chroma in ffmpeg while the browser hands the shader
RGB, so on such a file the soft edge can sit a few percent differently — the
export is the one to trust.

The pick reads the preview canvas while it draws the clip RAW (no key, no
grade, no mask, nothing over it, full opacity) and averages a 7×7 square.

### `eq` drops the alpha plane — every graded clip lost its transparency

Found while testing the key. `eq` takes no pixel format with alpha, so ffmpeg
auto-inserts a conversion in front of it. Measured, a fully transparent pixel
through `format=yuva420p,eq=brightness=0.1,format=yuva420p`: alpha 0 in, 255
out. The same pixel through `colorchannelmixer`, `curves`, `lut3d`, `hue`,
`lutyuv` and `despill`: alpha 0 — only `eq` drops it. So brightness, contrast
or saturation on any clip with see-through parts made them solid: the bars a
fit leaves round a 4:3 picture came out black over the track below, a PNG
sticker became its rectangle. The preview never did this, so it looked right
on screen. `eq` is now wrapped — `split`, `alphaextract` before, `alphamerge`
after — so its colour is byte-for-byte what it was and only the alpha
changes. Cost, measured at 1080×1920: 0.59 s → 0.77 s for six seconds through
`eq` + encode alone, about 0.03 s per second of graded footage, paid only by
clips whose sliders are set (`integration/gradeAlpha.int.test.ts`).

### A keyframed opacity wrote over the alpha

`geq … a='<expression>'` REPLACED the clip's alpha with the opacity, so a
keyframed fade on a letterboxed clip had black bars for its whole length
(measured: 5,0,0 where the red track should show). Now
`a='alpha(X,Y)*(<expression>)/255'`. geq's `alpha()` is from 2013. *(2026-12-18: from 0.1.0-beta.2,
built and not released, an Opacity slider below 100% is multiplied in,
`a='alpha(X,Y)*(<s>*(<expression>))/255'` (`opacityFilter`,
`src/shared/render/plan.ts`), as the preview draws it; at 100% the text is
as above. Rendered on the Mac's bundled ffmpeg in
`tests/integration/opacityMute.int.test.ts`, and on Windows' 2018 build
by CI's run for `f6a44ed` (run 50326476434, green on both runners).)*
*(2026-12-22: from 0.1.0-beta.2, a single Opacity key is a fixed value in the
export, through `colorchannelmixer` and never `geq`: §69.)*

### A Grade layer with a look could not export

An adjustment layer's grade runs on the composited tracks below it. But the
clip chain also built its look on the layer's own never-drawn picture and left
it unconnected — `Filter lut3d has an unconnected output`, whole graph
refused, at any intensity. The graph test only ever read the string. Neither
the look nor the new `eq` wrap is built on an adjustment layer's own picture
now, and `integration/adjustment.int.test.ts` renders one.

### A moving mask — curves of `T` in `geq`, worked out once per row

B3. A mask's centre and size are keyframe tracks; the export writes each as a
`keyframeExpression` of `T` into the mask's `geq`. Measured on the bundled
binary:

- **`T` is the clip's own seconds** where the mask is drawn — on the clip's
  chain, before `setpts` moves it to its place — 0, 0.1, 0.2… at 10 fps, as
  the opacity keyframes already rely on.
- **`st(n, e)` / `ld(n)` work inside a quoted `filter_complex` argument, and so
  does `;`**: `st(0,32);if(lt(X,ld(0)),200,0)` is 200 to x=31, 0 from x=32.
  (A first probe looked wrong: `od` collapses repeated lines into `*`. Read
  with `od -v`.)
- **geq has no per-frame stage**, so a curve written in at every use is
  evaluated a dozen times per pixel. geq walks each row from x=0 and the
  variables persist between pixels, so the curves are stored at `X` = 0 and
  read back. 3 s at 1080×1920, four tracks of six keys:

  | | time |
  |---|---|
  | still mask | 11.4 s |
  | curves at every pixel | 26.8 s |
  | curves once per row | 13.4 s |

  The per-row picture is byte-identical to the per-pixel one over 180 frames.
- The still number is itself the finding: **a `geq` mask runs about 3.7×
  slower than real time at 1080×1920.** Not changed yet (FIX.md B3).

Rendered (`integration/maskKeyframes.int.test.ts`): a window keyed from a
quarter to three quarters across lands within a pixel of prediction on every
frame. A pixel-reading trap on the way: `-ss` returns the first frame AT OR
AFTER the time, so the middle of a clip's last frame is past it and reads as
the track below — sample a quarter-frame before the frame instead.

### RGB filters lose two levels on the packed route — run them planar

Every RGB-only filter the export uses — `colorchannelmixer` (white balance, and
the static opacity control), `curves`, `lut3d`, `despill` — is handed a
yuva420p stream, and ffmpeg converts for it. It picks PACKED `rgba`, and the
yuva420p ↔ rgba route loses levels. A mid grey from lavfi, read back as rgb24,
on the macOS build:

| route | grey |
|---|---|
| no filter | 126 |
| mixer 1,1,1, curves identity, lut3d identity, despill, opacity 0.5 — auto (rgba) | 124 |
| the same, each after an explicit `format=gbrap` and before `format=yuva420p` | 126 |

The warm balance on the auto route came out 150,120,89 against gains of
152.2,121.8,91.3; on gbrap 153,122,91. On the Windows build the auto route was
3–4 levels low in every channel of every balance (CI #79); a one-off probe on
the runner (CI #80) had a unity mixer turn 128 into 125 on the auto route, and
the warm balance land at 154,122,92 on gbrap against 154.6,123.7,92.7 — and,
unlike the Mac, an EXPLICIT `format=rgba` was exact there too, so it is the
format ffmpeg negotiates for itself that loses the levels. The keyframed
opacity's `geq` already runs planar and was exact. The preview loses nothing,
so the file was quietly darker than the screen, and white balance's own
5-level tolerance was too loose to notice two. `inRgb` in plan.ts wraps each
run of RGB filters in `format=gbrap … format=yuva420p` (`gbrp`/`yuv420p` on the
composite an adjustment layer grades), and `integration/rgbRoute.int.test.ts`
holds invisible settings to 1 level.

### Steady — vidstab on both builds, measured against deshake

B3. A 720×420 noise texture with a white marker, cropped to 640×360 at an
offset driven by a few low and high frequency sines — a hand-held wobble with a
known size — and the marker's centre found in every frame (`integration/steady`):

| | spread across | spread down | time, 4 s at 720p |
|---|---|---|---|
| as shot | 7.6 px | 6.0 px | — |
| `deshake` (defaults) | 4.1 | 4.1 | 1.5 s |
| `deshake` rx/ry 32 | worse: 7.3 / 13.3 on a grid texture | | |
| `vidstab` default | 1.4 | 2.4 | 0.8 s (+ analysis) |
| `vidstab` smoothing 30 | 0.5 | 0.6 | 0.7 s (+ analysis) |

A periodic texture (a grid) fools deshake's block matching — test on noise.
The 2018 Windows build lists `vidstabdetect` and `vidstabtransform` and runs
both (CI #83). The analysis must see the frames the render decodes, so it runs
with the plan's own input (`openFilm` since §77), and vidstabtransform goes
first in the chain, before `setpts`. `deshake` drops the alpha plane like `eq`
does (0 in, 255 out) — harmless where it sits, on decoded footage before any
padding exists.

**The transform by its bare name (2026-12-17, Round 2 item 2.4).** The
export's `vidstabtransform` names its transform file by the bare file name
(`steadyFilter`, `src/shared/render/steady.ts`; the name is a hash, still
escaped), and the render runs with the steady folder as its working
directory (`renderCwd`, `src/main/render/renderJob.ts`), as the detect step
already did. So no folder, no drive-letter colon and none of the person's
letters reach the filter. Every other path in the argv and the graph is
absolute, so the working folder changes nothing else. Measured on the Mac's
build by the builders: the bare name opens from the steady folder and is
refused from any other. `tests/integration/steady.int.test.ts` now runs two
Steady exports through the export job itself, and
`tests/integration/nonLatinPath.int.test.ts` runs the analysis and the
transform by their bare names from a folder named in Cyrillic and Greek
letters; both green on the 2018 Windows build (run 50039346493). The
Steady test, like the table above, asserts the marker's spread, never an
md5; the non-Latin test asserts that ffmpeg opens the files without an
error. The same test
NOTES the full-path readings on Windows; the one that reached the run's
annotations says a look (`lut3d`) by its full path under such a folder
fails there ("No such file or directory"). That is not fixed: only Steady
was moved off the full path, and `ass=` and the fonts folder are not known
yet. *(2026-12-17, later: fixed in `8583167` and `5be5313`; see "The fix,
built" below.)*

**A folder with non-Latin letters, measured in full (2026-12-17, later;
`tests/integration/nonLatinExport.int.test.ts`, `1579a11`, run 50044481872,
the 2018 Windows build).** Everything an export touches was put under a
folder named in Cyrillic and Greek letters (the media, the output, the
graph script, the caption file, the fonts, the look, the caption pictures,
the Steady cache), as it is for a Windows account whose name has such
letters, and seven exports were run through the export job:

| export | Windows 2018 build | Mac build |
|---|---|---|
| plain, a photo, drawn captions (the concat list), Steady | work | work |
| a look (`lut3d=file=<full path>`) | fails: "No such file or directory" | works |
| captions by libass (`ass=filename=<full path>`), with or without `fontsdir` | fail: "Invalid argument" | work |

So ffmpeg's own inputs, output, `-filter_complex_script` and the concat
list take such a path on that build; a file a FILTER opens by name does
not. The same filters by hand, named relative to a working folder under
the same tree (`../tmp/captions.ass`, `../looks/v1/look.cube`, the process
started with that `cwd`): **both open**. That is the fix to build, the one
Steady already has: only for a path with a letter outside ASCII, name the
file for the filter relative to the export's working folder (a look kept
outside the app's folder would be copied in first). `fontsdir` is
different: by its full path AND by a relative name libass chose ArialMT
there, not the Noto face that was in the folder (on a plain path the
suite's own reading chooses it), so a relative name does not help the
fonts folder. Not measured: a Windows short (8.3) path for it. NOT BUILT
yet. The readings came out as one warning annotation (`ciWarning`,
`tests/integration/helperDiag.ts`): a step keeps ten notices and the
suite's own readings use them, which is how three of the four notes of
`76db1bc` (printed by a second helper, `ciNote`) were lost. *(2026-12-17,
later: `ciNote` is gone with `8583167`, its test with it. The readings go
out through `ciWarning`, one line a file: 'nonLatinExport: the readings',
'nonLatinPath: the readings by full path' and 'queue:
export-held-file-rename'. So a green Windows job carries three warning
annotations that are readings, not problems.)*

**The fix, built (2026-12-17, later; `8583167` for the look and the caption
file, `5be5313` for the fonts folder; built for 0.1.0-beta.2, not
released).** Only a path with a character outside printable ASCII (0x20 to
0x7E) is touched, on every system; a path of printable ASCII goes into the
graph byte for byte as before. Such a path, for `ass=filename=` and for
each `lut3d=file=` (a clip's look and an adjustment layer's), is named
relative to the export's working folder, with forward slashes, when that
name is printable ASCII (`filterNameFate`, `filterNamesOf`,
`src/main/render/filterNames.ts`). The working folder is the steady folder
when Steady (vidstab) is in the export, else the temporaries folder
(`userData/tmp`), and is set only when a name or Steady needs one
(`workingFolder`, `src/main/render/renderJob.ts`). A look with no such
name (the person's own look kept under another folder with such letters,
or on another drive) is copied first into the temporaries folder as
`look-<32 hex>.<its own extension, else .cube>`, the hex from a SHA-256 of
the look's path, size and modified time, so an unchanged look reuses its
copy (`copyLooks`, `lookCopyName`); at most 64 MiB (`LOOK_COPY_MAX`), a
larger file goes by its own path as before. The job makes the map itself
(`RenderRequest.filterNames`), and the plan reads it at three sites
(`filterName`, `src/shared/render/plan.ts`): the two looks' after
`localInput`, and the caption file, which is main's own
(`src/main/captions.ts`).

Windows CI, run 50069442597 at `8583167` (the Windows job green; the same
run's Mac job was never given a runner by GitHub), the same table after
the fix:

| export | Windows 2018 build |
|---|---|
| plain, a photo, drawn captions, Steady | works |
| a look, and a look kept outside the app's folder | works |
| captions by libass, with and without the fonts folder | works (501 light pixels in the caption's band at 0.2 s, 0 at 1.2 s) |
| Steady with a look and libass captions | works |

Steady with a look read mean red 0.9 against 117.1 without (the test's
look zeroes red). By hand, still: `ass=` by full path "Invalid argument",
relative "opened"; `lut3d` by full path "No such file or directory",
relative "opened"; `fontsdir` by full path and relative, libass chose
ArialMT. So after `8583167` such captions were burned in, in a fallback
face, where the export failed before.

**The fonts folder's short path, measured in the same run.** For the fonts
folder in the test's tree on D: (the runner's workspace), cmd.exe answered
the LONG path with its letters as '?': short names are off on that drive.
For a copy under such a folder in the system's temp folder on C: it
answered `C:\Users\RUNNER~1\AppData\Local\Temp\FORGE-~1\A6C1~1\fonts`, all
ASCII, and libass given that as `fontsdir` chose
NotoSansDevanagari-Regular, the face in the folder. So an answer can be
printable ASCII and still wrong ('?' stands for each letter the code page
lacks).

**The fonts step, built (`5be5313`).** Only on Windows, only when libass
burns the captions and the fonts folder's path has a character outside
printable ASCII (`needsShortPath`, `src/main/render/shortPath.ts`); `plan.ts`
is not changed. The question: cmd.exe by its absolute path
(`%SystemRoot%\System32\cmd.exe`, else `%windir%`, else `C:\Windows`; a
bare name would be looked for in the working folder first), arguments `/d
/s /c "for %I in (.) do @echo %~sI"`, the working folder set to the fonts
folder (never in the command), hidden, a 5 second timeout, read as latin1
(`windowsShortPath`). The answer, its last non-empty line, is used only
when (1) it is printable ASCII, (2) it has no '?', (3) it is a local
absolute path (`win32.isAbsolute` and `isLocalAbsolutePath`, so a share is
refused before any stat), and (4) it stats as the very same folder (both
directories, the same `dev`, the same non-zero `ino`, read as bigint):
cmd.exe given a working folder it refuses runs in the Windows folder
instead. The job asks in its async part, after Steady's analysis and a
look's copy (`startRender`); a cancel during the question starts no
ffmpeg. With no usable answer the export goes on as before and main logs
one line, with no path: `[forge] the fonts folder has no plain short name
on this disk; burned-in captions may use a fallback face`. "May", because
letters the system's own code page has still open by the full path.

The final reading, CI run 50082322695 at `5be5313` (green on both runners,
every step): three exports that differ only in the fonts folder, P a plain
path holding the face, N a folder under such letters inside the system's
temp folder holding the same face, E an empty folder. "P against E 2829
differing pixels in the band, N against P 0; the test's probe of N: ascii;
the app said nothing; asserted". So on the 2018 Windows build the export
drew exactly what it draws from a plain folder, the app's own lookup found
the short path (it logged nothing), and the assertion ran.

The edges: a disk that keeps no short names (Windows turns them on for the
system drive by default; a profile moved to another drive, or a machine
where an administrator turned them off, has none) still gives the
fallback face, and the log says so; the wait for cmd.exe is at most 5
seconds, and a cancel in that moment is answered when it ends; a look
over 64 MiB is not copied. Not run on a real Windows account with such a
name, nor on the installed app.

**A test that fails by chance (2026-12-17).** The same run's Mac job failed
on `tests/integration/soundDesign.int.test.ts:163`: true peak -0.499373
against the test's line of -0.5. Its riser is `anoisesrc` with no `seed`,
which is a new random noise on every run. Measured on the Mac's build:
three plain runs gave -0.9, -1.5 and -1.0; seeds 1 to 12 gave -0.8 to -1.2,
except seed 9 at -0.4, which fails. So about one run in twelve fails, on
either runner, whatever the commit. The fix is a fixed seed (seed 8 gave
-1.2 here; the same seed twice gives the same number), not built yet.
`loudness.int` has the same line and three decibels of room (seeds 1 to
12: -3.4 to -4.8), so it is not at risk. *(2026-12-17, later: built in
`bbe8109`, tests only: the riser is now
`anoisesrc=d=2:c=pink:r=48000:a=0.5:seed=8`. CI run 50057225465, green on
both runners.)*

---

## 30. Every clip on its own frames — `setpts` truncates, and six decimals is not a frame

Found on 2026-09-26 while building the freeze, and older than anything in this
file that places a clip: **a clip whose start was not an exact decimal landed
a frame out in every export.** Measured on a numbered source (each frame a
flat grey of N×4, lossless), one clip at a time, at 30 fps:

| start | seconds | written | what the export showed on the start frame |
|---|---|---|---|
| 5 | 0.1666667 | 0.166667 | **black** — the start rounded UP past the frame's own time |
| 10 | 0.3333333 | 0.333333 | **source frame 1**, the whole clip a frame early |
| 20 | 0.6666667 | 0.666667 | **black** |
| 25 | 0.8333333 | 0.833333 | **source frame 1** |
| 30 | 1.0 | 1.000000 | frame 0 — right, and only because it is exact |

Two faults, one on each side of the rounding:

- **The drawing window.** Each clip is overlaid with `enable='between(t,S,E)'`,
  S and E written to six places. 20 frames is 0.6666667 s; written 0.666667
  it is a hair LATER than frame 20's own time, so frame 20 is outside its
  clip's window and nothing is drawn there.
- **The placement.** `setpts=PTS-STARTPTS+S/TB` puts the clip in time, and
  setpts converts the result to a timestamp by TRUNCATION (`D2TS`). 10 frames is
  0.333333 s, which is 9.99999 ticks — truncated to 9: the clip starts a frame
  early, and the window then hides that frame, so its first visible frame is
  the clip's second.

The fix, in `render/plan.ts`: the window opens and closes **half a frame**
before the clip's first frame and its end — far past any rounding, short of
the next frame — and the placement is `floor(S/TB+0.5)`, the nearest tick
(`floor` is as old as ffmpeg's expression evaluator). Checked by
`tests/integration/placement.int.test.ts` — back-to-back clips at 0, 5, 11,
20 and 25, every output frame against the source frame it must show, and a
60 fps clip at frame 20 of a 30 fps edit — and both faults, put back, fail it.

Why no render check saw it in two years of them: they sample the MIDDLE of a
shot, where a frame's shift is invisible, and most tests start clips at 0 or
on whole seconds. A check of an edit has to read the frames AT its cuts.

## 31. AVIF and HEIC — neither bundled ffmpeg opens them; sharp does

Found on 2026-09-26, the first time real product photos went through the
Director: four listing images saved from a shop page were AVIF, and every one
failed to import. `IMAGE_EXT` had listed `avif` and `heic` from the start, so
the open dialog offered them and `ffprobe` then refused — the macOS 4.4 build
with `moov atom not found` (it reads the ISOBMFF box and has no AV1-in-HEIF
demuxer), and the Windows build is from December 2018, before either format
had a decoder anywhere. `tests/integration/importAvif.int.test.ts` probes an
AVIF with ffmpeg alone each run and writes the refusal to its note, so the day
a build reads them is the day the note says so.

sharp 0.35.4's libvips (8.18.6, libheif 1.23.2) decodes AVIF on every platform
sharp ships prebuilt. HEIC needs an HEVC decoder sharp does not ship; sharp's
own words for one are "bad seek" and "unable to write to target", so the
import says instead that HEIC needs a decoder this build lacks. (2026-12-03:
the app ships sharp 0.35.6 since `cbf64db`; AVIF and HEIC were not read
again on it; `docs/SECURITY.md` §12.) *(2026-12-18: from 0.1.0-beta.2 a
Mac converts a HEIC through sips instead, and Windows says "HEIC photos
cannot be opened on Windows. Save them as JPEG first."; see the end of
this section. sharp 0.35.6 still cannot decode one.)* So
`src/main/imports.ts` converts a still of either kind to a PNG under
`userData/converted/` on import — keyed by the file's size and mtime like the
other caches, with the colon replaced because Windows forbids it in a name,
and the original's name cut to 48 characters because a 241-character name
made a 258-character one that could not be opened for writing (Windows'
MAX_PATH is 260). The copy is written under a name of its own and moved into
place whole, and a cached copy that will not open is made again — a quit
mid-write once left a fragment `ffprobe` accepted at 640×640.

**The asset stands for the file, and reads the copy.** `path` is the PNG;
`source` is the AVIF. Everything that moves a project follows `source`
(`relink.ts` `fileOf`): the relative path is to the AVIF, a folder relink
matches the AVIF's name and size, "already imported" compares the AVIF, and
on open (`locateAsset`) the AVIF is found wherever it now is and the copy
remade if the cache lost it. A relink to an AVIF converts it before answering.
`rotate()` with no argument bakes the EXIF orientation in, which a phone's
HEIC nearly always carries and ffmpeg would never see. Nothing prunes the
cache yet: every converted still, and every earlier version of a re-saved
source, stays (a 6000×6000 AVIF of noise became a 103 MB PNG).

**GIF, a still of its first picture (2026-12-17, Round 2 item 2.1 of
`docs/POLISH.md`).** Upload offered `.gif` and every export with one failed:
a still is held with `-loop 1`, and the gif demuxer has no such option
(`-loop 1 -t 2 -i x.gif` on the Mac's build: "Option loop not found.", exit
1). Measured on the Mac's build by the builders and reviewers: `-f image2
-c:v gif -loop 1 -framerate 30 -t 2` gives 60 identical frames of the FIRST
picture, for an animated GIF and a one-picture one, because image2 hands
the decoder the whole file. Without `-pattern_type none` a GIF under a
folder named `100% wed` is refused ("Could find no file with path ..."):
image2 reads a path as a numbered pattern; png, jpeg and webp stills are
probed to their `*_pipe` demuxers and never meet it. So `gif` is now one of
`CONVERT_EXT`, and an import becomes a PNG of its first picture as AVIF and
HEIC do; a `.gif` already in a project goes through `stillInputArgs`
(`src/shared/render/plan.ts`): `-f image2 -pattern_type none -c:v gif`, then
the still's own options, with `-framerate` added when the site gives none
(image2's default is 25), at a still on the timeline and at a transition's
mask. Every other still gets exactly the arguments it had. Never the
animation: no `ignore_loop`, no `stream_loop`. `-f image2`, an input
`-c:v` and image2's `-loop` all predate the 2018-12-17 floor, and Windows CI
ran it on that build (run 50039346493, green): `tests/integration/importGif.int.test.ts`
imports a GIF as a PNG and exports a `.gif` already in a project, named
`Sale 50%d.gif` in a folder `100% wedding [final]`, as its first picture for
the clip's whole length. The fallback (trim and tpad) was not needed and is
not built. Unit: `tests/stillInput.test.ts`.

**An iPhone HEIC through sips (2026-12-18, Round 6 item 6.2 of
`docs/POLISH.md`; built for 0.1.0-beta.2, not released).** Measured by the
session from the owner's Terminal on the development Mac (the agent sandbox
cannot run a sips write: exit 13), with sharp 0.35.6 and vips 8.18.8
(`tests/output/_session-keep/round6-verify/sips-probe.txt`). A 60×30 JPEG,
red down its left edge and blue at the top right, tagged with orientation
1, 6, 8 and 3 in turn, was made into a HEIC by sips. sharp reads each
HEIC's header (`heif`, `hevc`) and cannot decode it ("unable to write to
target"), still so on 0.35.6. `sips -s format png <heic> --out <png>`
writes the STORED pixels (60×30 every time) and carries the orientation
into the PNG (sharp reads orientation 1, 6, 8 and 3 from them), and
sharp's `rotate()` then gives exactly the upright picture of the JPEG for
all four (60×30, 30×60, 30×60, 60×30, the corners where the upright JPEG
has them). 105 to 108 ms each. The system's own 6016×6016 HEIC took 2,238
ms and left a 57,665,186-byte PNG in between. So on a Mac,
`src/main/imports.ts` hands a HEIC sharp cannot read to `/usr/bin/sips`,
then the same `sharp().rotate().png()` as every still, under the same cache
key; elsewhere it says "HEIC photos cannot be opened on Windows. Save them
as JPEG first.". `tests/integration/importHeic.int.test.ts` runs the real
conversion and fails, never skips, on CI's Mac when sips cannot write; on
CI's macos-15 the same test's copy came out 30×60, red on top, blue at
the foot, in 133 ms. A real iPhone photo (portrait, landscape,
HDR, a Live Photo's still) was not tried: the test's picture is synthetic.

## 32. A blur over the whole picture needs no shape — `geq` is ten times the blur

The Director's backdrop (a square photo in a 9:16 ad, shown whole over a
blurred copy of itself) is the editor's "Blurred background" drop: a blur
mask whose rectangle covers the whole frame. The mask route draws the shape
with `geq` over every pixel of every frame, then splits, merges and overlays.
Measured 2026-09-26 on a 540×960 still, 90 frames, the bundled macOS build:

| chain | time |
|---|---|
| the mask route — `geq` shape, split, `gblur`, alphamerge, overlay | 3.86 s |
| `gblur` alone on the opaque planes, alpha off and back on | 0.36 s |
| `geq` alone | 0.03 s (it is the shape-and-merge chain per frame, not geq by itself) |

CI #98 timed out on four of them on the 2018 Windows build. So `plan.ts`
takes a blur mask whose shape `isWholeFrameShape` (an upright, hard-edged,
uninverted rectangle reaching every edge, not animated) without the shape:
alpha out, `gblur` on the colour, alpha back — the same picture, and a
picture that does not fill its box keeps its see-through bars exactly as the
shaped route keeps them. A feathered, turned, inverted or smaller shape goes
the old way. `tests/integration/mask.int.test.ts` checks both, and the
backdrop render check asserts the graph has no `geq`.

## 33. Sound design — what the audio side measured (2026-09-26)

Three facts the C3 render check ran into, each of which changed a number:

- **`sine` generates at an eighth of full scale.** `sine=frequency=220`
  followed by `volume=0.1` measured −38 dBFS peak, not −20: the source's own
  output is −18 dB. A test bed meant to sit at −20 dBFS wants `volume=0.8`.
- **A clip's gain is clamped to +6 dB in the render** (`audibility.ts`
  `MAX_GAIN`, the fader's ceiling — `clampGain` in `plan.ts`). A level
  written on a clip above it is silently not heard: the sound design's
  levels normalise each file by its measured peak and cap at the same
  constant, so the library's quietest swell (−16.9 dB) lands 3 dB shy of
  its table level rather than asking for a gain the file would never get.
- **AAC overshoots a limited peak.** Through `loudnorm` at TP −1 the mix's
  decoded sample peak read −0.8 to −1.2 dBFS across runs: the encoder's own
  reconstruction, a few tenths of a dB. A check of "under the ceiling" on
  the encoded file draws its line half a dB above the ceiling.

And the measurement the sounds are placed by: every library file's loudest
10 ms window, found by decoding to floats with the bundled ffmpeg
(`scripts/measure-sfx.mjs`). The peaks agree with the librosa measurement of
2026-09-23 to within 10 ms; the levels, which that measurement did not
record, span 17 dB across the library (−2.5 to −19.9 dB), which is why the
table carries `peakDb` and the placement normalises by it.

Two more from the C3 review, both measured:

- **The stereo bus plays a mono file 3 dB down.** `aformat=…:channel_layouts=
  stereo` — the front of every audio chain in `plan.ts` — upmixes at 0.707:
  a −20 dBFS mono tone reads −23.0 in each channel. So a level measured on a
  mono downmix (`-ac 1`) is 3 dB hotter than the render will ever play a mono
  file, and every .wav in the library is mono. The measurement now goes
  through the render's own front of chain and reads both channels, so the
  table is the bus, not the file.
- **`volumedetect` cannot see clipping.** It takes only s16, so ffmpeg clamps
  a float decode first: a mix at +6 dBFS read `max_volume: 0.0 dB`. `astats`
  reads floats — `Peak level dB: 6.02` on the same file — and is what a check
  of "nothing clips" has to use (`tests/integration/output.ts` `peakLevelDb`).

## 34. Moments — three.js frames over a cut (2026-09-27)

The four moments (docs/PLAN.md §7) draw with three.js into the same rail the
card ring uses: numbered PNGs with alpha, `-start_number 0`, held by `tpad`,
overlaid with `format=yuva420p`. Nothing new reaches ffmpeg; what was
measured is the drawing, and one thing about measuring renders.

**Exact at both ends.** The harness check (`window.__forgeMomentCheck`,
`src/renderer/src/harness/momentCheck.ts`) draws each kind over two
synthetic pictures at 270×480 and compares pixels. Every bridge's first
frame equals the outgoing picture and its last the incoming one with a mean
difference of **0.000/255** — not "within 2/255": the textures are sampled
raw (`NoColorSpace`, `flipY` off, the picture's own rectangle from
`textureWindow`) and the shaders' blur, offset and glow are exactly zero at
t = 0 and t = 1. A depth push's first frame equals the photo (0.000), and
its last MOVING frame equals its final held frame (`movingFrames`), which is
what stops the shot popping back when the push ends.

| kind | moving frames (30 fps) | frames differ, first/mid/last (mean /255) | draw, 1080×1920 | PNG encode per 1080×1920 frame |
|---|---|---|---|---|
| zoom-punch | 12 | 19 / 77 / 79 | ~130 fps (the first, cold call) | 21 ms |
| whip-blur | 12 | 61 / 65 / 79 | ~460 fps | 20 ms |
| light-burn | 17 | 86 / 34 / 79 | ~520 fps | 60 ms |
| depth-push | 60 of the shot | 2.3 / 2.4 / 4.5 | ~690 fps | 20 ms |

The drawing includes composing each shot's picture onto a frame-sized 2D
canvas per frame and uploading it (a shot that does not move composes once);
the first call also compiles the shader. So a bake
is the PNG encode, not the drawing: a 12-frame zoom punch at 1080×1920 is a
quarter of a second, a two-second depth push about 1.4 s, and the light burn
three times the others because grain does not compress. These are the
synthetic pictures' figures (gradients with a square); a photograph's frames
are bigger PNGs and encode slower — the serum ad's punch frames were 0.45 to
2.25 MB each. The ring's bake is the same shape and the same cost per frame;
a bridge writes 12–17 frames against a three-second ring's 90, a depth push
60. Not yet measured on the Surface.

On the real serum ad (`tests/output/eval/real-serum-e2b-moments2`), whose
two shots both carry a Ken Burns push-in, the rendered frame before the zoom
punch and its first frame differ by **1.1/255** mean, its last frame and the
frame after by **2.0/255** — H.264's own noise — against 124/255 across the
cut itself and 11/255 between the moment's first two frames. So the moment's
picture follows the shots' moves to the frame, through the export.

The pictures the shaders sample are composed per frame on a 2D canvas from
the full-size photograph (`momentCanvas.ts` `Composed`), so there is no
texture cap to starve a 4K export; the photograph is decoded once with
`createImageBitmap(..., { imageOrientation: 'none', colorSpaceConversion:
'none' })`, as the bundled ffmpeg reads it — a `<img>` decode would turn an
EXIF-tagged phone JPEG upright and convert a Display P3 one to sRGB, and the
moment's ends would then differ from the shots beneath them in the export.

**`-ss` hands back the frame AT OR AFTER the seek point.** The render check
(`tests/integration/moment.int.test.ts`) samples one frame per timeline
frame, and every sample landed one frame late when asked for the MIDDLE of a
frame (`(f + 0.5) / fps`): accurate seek drops frames before the point and
returns the first at or past it, which is frame `f + 1`. Ask for a hair
before the frame's own timestamp (`(f − 0.25) / fps`) and it is frame `f`.
`pixelAt` in the other render checks samples the middle of a clip, where a
frame either way is the same picture, so it never showed.

## 35. A parallax shot's crop is in the photograph's pixels, its planes are not (2026-09-27)

Found by the C4 review and measured in `tests/integration/parallaxCrop.int.test.ts`
(`tests/output/parallaxCrop/`): a 1200×900 photo baked to 600×450 planes,
cropped to the photo's middle 600×900 for a frame half that size.

- **The crop was handed to the plane composite unscaled.** `clip.crop` is
  stored in the photograph's pixels (`solveCrop`, the on-picture handles);
  the planes are the bake's working size. `crop=w='min(600,in_w)'…` on a
  600-wide composite took the whole bake slid to x = 0, and the export showed
  the shot letterboxed at the photo's own shape — red at the left edge, green
  at the right, black above — while the preview, which scales the crop into
  plane space before it draws the planes, filled the frame. The crop is now
  scaled into the bake's pixels (`crop.ts` `scaleCrop`) and applied to EACH
  PLANE before its move, as a flat clip is cropped before its move; the frame
  reads blue to every edge.
- **Each plane's move pre-scaled to a working size of its own.** `motionFilter`
  chooses its working size from the canvas and the move's headroom, and the
  headroom was that plane's own share of the amount: a back plane at 0.032
  came out 324 wide and the front plane at 0.096 came out 346, and
  `overlay=0:0` stacked them as they were — the subject drawn 7 % too big and
  off its ground. Every plane's size is now chosen for the clip's full amount
  (`sizeAmount`), so they stack aligned; the white subject at the bake's
  centre lands within a pixel of the frame's centre (measured 76.0, 113.0
  against 75, 112.5).

Neither showed in `tests/integration/parallax.int.test.ts`, whose bake is the
photo's own size and whose canvas is nearly the bake's. The moments engine
(`render/moment.ts` `shotPicture`) composes a parallax shot the preview's way
— the crop in photo pixels, each plane's rectangle in 0..1 of itself — and now
agrees with the export.

## 36. The footage pre-pass — a moment's frames are the render's frames (2026-09-27)

A bridge over footage composes the shot's own frames (docs/PLAN.md §7.2), so
what the pre-pass pulls has to be what the render plays under the moment.
Measured in `tests/integration/momentFrames.int.test.ts` (`tests/output/
momentFrames/`) against the render itself: a 64×36 clip whose frame N is
luma 8·N, encoded lossless (`-qp 0`), so every frame names itself, a step of
9.3 levels apart; the pull and the render agree within 5 levels or the check
fails, and a frame off is 9.

- **Through the clip's own retime, the frames match.** At speed 1 from an
  in-point of 10, the window 5–10 pulled levels 121, 130, 140, 149, 158, 168
  — the source's frames 15–20 — and each equals the render's frame at the
  same clip frame (the largest difference seen was 3). At half speed the
  render's `setpts`+`fps` pair repeats each source frame twice, and so do the
  pulled frames; at 1.5× it drops every third, and so does the pull (121,
  130, 149, 158, 177). Through a ramp from 1× to 0.4× the pulled frames
  30–33 read 205, 214, 214, 224 and match the render — ONLY once the request
  carries the clip's whole length: the ramp's `setpts` curve runs across the
  clip, and a curve built over the window alone was four source frames off
  (measured, then fixed).
- **Every case decodes from the in-point; a seek to the window lands off
  the render's phase.** The first pull seeked straight to the window's place
  in the file (`inPoint + first × speed`). At half speed with an odd first
  frame (in-point 20, first 39: 20 + 39 × 0.5 = 39.5) the seek returned
  source frame 40 where the render's `fps` filter, counting from the
  in-point, was still repeating frame 39 — the moment's first frame was one
  source frame ahead of the shot beneath it, measured on the footage demo
  (4.7/255 against the plain render's frame 39, 1.2 against its frame 40).
  The check's half-speed case had let it through because its first frame
  was even and its per-frame step, three levels, sat inside a seven-level
  tolerance; it now starts on an odd frame. And at speed 1 the seek skipped
  the render's `fps` step altogether, so 24p and 60p footage in a 30 fps
  project — the ordinary wedding case — pulled the file's own consecutive
  frames: 60p played at half speed under the moment, 24p ran ahead, and a
  24p window of nine frames came back short and the moment was dropped
  (found by the review, measured). Every case but a hold now decodes from
  the in-point through the render's own retime — `fps=<project>` at speed 1
  — and trims the window out; the check pulls 24p and 60p sources against
  the render.
- **Smooth slow-motion looks ahead, and the 2018 build does not flush.**
  `minterpolate` emits a frame only once it holds the two after it, so a
  window with one frame of slack came back five of six at both ends of a
  clip and the moment was dropped. Every pull is now given the render's
  whole input window (`sourceFramesFor`, exactly what `openFilm` reads, §77),
  and smooth slow-motion eight source frames more: on CI the Windows
  build's `minterpolate` closed its stream without flushing — a window on a
  smooth clip's last six frames came back **three**, and a `tpad` placed
  after it padded nothing (the macOS build flushes and holds). With the
  lookahead the interpolator emits the whole window on either build; past
  the clip's end those frames continue the motion where the macOS render
  holds its last, a difference over the last three frames of a smooth clip
  only, which the check compares for presence alone. The render on that
  build is short by those frames too — a smooth clip's tail is a
  pre-existing Windows difference, not the pull's.
- **A seek lands on the frame, not before it.** `-ss` at the in-point's
  time with the bundled build decodes from the keyframe and drops what comes
  before the point (accurate seek), so `-ss 0.4` on a 30 fps file returns
  frame 12, not 9. The first draft of the check said otherwise and was
  wrong: it compared RGB with luma.
- **The file's luma is limited-range.** `geq=lum='8*N'` writes Y; the RGB
  the render and the pull both show is `1.164 × (Y − 16)`: Y 96 (frame 12)
  is level 93, Y 120 (frame 15) is level 121, and frames 0 and 1 are black.
  A test that expects the luma it wrote will find a value a fifth lower.
- **The cap is measured on the frame that arrives.** The probe records a
  phone clip's coded size and ffmpeg decodes it turned, so a cap sized from
  the probe squeezed a portrait clip into a landscape box at half its
  resolution (a 64×36 clip tagged `rotate=90` pulled 20×36). The cap is an
  expression on `iw`/`ih` now.
- **Not followed: a steadied clip.** Its frames are the stabiliser's
  (vidstab's transforms, deshake), which the pull does not run; a bridge
  over a steadied clip is not drawn, and the export leaves it out.

The pull itself is one ffmpeg run per shot per moment — twelve to seventeen
PNGs, a fraction of a second on the Mac for 1080-tall crops — kept under a
name that changes with the file, its window, its retime, its crop and the
pull's own version, so the preview, the bake and the next export read the
same frames, and a folder an older pull left is never reused. Two callers
asking for the same frames at once (the store's bake and the preview, right
after Direct) share one pull; a pull that fails takes its temporary folder
with it; the cache is kept under 2 GB, oldest first.

Through the GPU, on footage: a whip blur between two moving test pictures
(`testsrc2` at half speed from frame 20, `testsrc` at speed 1) drawn by the
harness from pulled frames and overlaid by the render, against the same
project rendered without the moment — the frame before the moment 0.5/255,
the moment's first frame 1.1, its last 1.2, the frame after 0.3; the cut
frame itself 138. The moment's picture is the footage's, to the frame.

## 37. MediaPipe face detection on a real Mac — it runs, and the full-range model detects where the short-range one does not (2026-10-05)

> **Since 2026-12-25 (`4bc8d0a`) nothing in the app runs mediapipe.** Its
> library reports to Google (`docs/SECURITY.md` §27), so the same downloaded
> model runs on onnxruntime (`docs/SIDECAR.md`, Faces). What follows is the
> measurement of the library, kept because its numbers are what the new code
> was held to.

Measured by the user on their own Mac with the planning measurer's venv
`/tmp/claude-501/mpvenv` (CPython 3.14.6 by its `pyvenv.cfg`; mediapipe
0.10.35 installed `--no-deps`, per the planning journal; the output itself
prints neither version) on an Apple M1 Pro (the renderer line), with three
empty stub files first on `PYTHONPATH` (`cv2/__init__.py`,
`matplotlib/__init__.py`, `matplotlib/pyplot.py`; the venv holds no real
cv2, opencv or matplotlib) and the measurer's script
`/tmp/claude-501/facetest.py`: 80 frames of
`references/recordings/capcut-grid-template.mp4` at 8–16 s, decoded by the
bundled ffmpeg at 10 fps, scaled from 1180×2556 to 360×778, rgb24, through
the Tasks `FaceDetector` in VIDEO mode on the CPU delegate,
`min_detection_confidence` 0.5, timestamps i × 100 ms. "Frames with a
detection" counts frames with at least one detection at that threshold; the
boxes are each frame's first detection, and the script prints every ninth
(7 of the 57 for full range).

| model | frames with a detection | ms a frame | the printed boxes (analysed frame, px) |
|---|---|---|---|
| `blaze_face_short_range.tflite` (229,746 B) | 1 of 80 | 1.7 | one, 94×94 at score 0.63, on the face |
| `blaze_face_full_range.tflite` (1,083,786 B) | 57 of 80 | 5.0 | 7 printed of 57: six on the face, 40–50 px square, scores 0.66–0.88; one, at 8.0 s (38×38, 0.58), on a bridge pillar, while that frame's real face (~15 px) is missed |

Where the printed boxes sit was checked by re-decoding the same window with
the same ffmpeg arguments (frames byte-identical to the script's input) and
drawing the boxes on the frames.

- **It ran on a Mac with Metal.** The dev sandbox on this same M1 Pro, where
  `MTLCreateSystemDefaultDevice()` returns NULL, had aborted the whole
  process with SIGABRT, exit 134, even on the CPU delegate
  (`gl_context_nsgl.cc failed to create pixel format`, then a C++ `Check
  failed: service_`). With Metal visible the log reads `GL version: 2.1 (2.1
  Metal - 90.5), renderer: Apple M1 Pro` and `Created TensorFlow Lite
  XNNPACK delegate for CPU`, and both models ran to the end. So the macOS
  wheel needs a GL/Metal context even for CPU inference, and, by the sandbox
  result, a process that cannot get one dies rather than raising an
  exception (no VM or CI runner was run): run it in a child process
  (`docs/CLIPS.md` §4.3). A Python parent sees that death as returncode −6;
  a shell prints 134 (measured here with `os.abort()`).
- **The Tasks `FaceDetector` accepts the full-range model.** MediaPipe's
  Face Detector page lists it beside the short-range one (read 2026-10-05);
  the plan's earlier "short range only" was the planner's reading, not the
  page. On this footage the short-range model detects on 1 frame of 80 and
  the full-range one on 57. Those are frames with a detection at score
  ≥ 0.5, **neither recall nor precision**: at least one printed box is not
  a face, and nobody has marked the footage, so how many of the 23 misses
  hold a face is unknown.
- **5 ms a frame, at 360×778 only.** BlazeFace's input is a fixed square, so
  the cost should depend little on the analysed size beyond the copy and the
  resize, but only one size was run; the plan's 640 px edge is unmeasured
  (run the script at w=640 and w=1080). At 5 ms, a 10-minute clip at 5 fps
  (3,000 frames) is about 15 s of detection on this Mac; decoding the same
  ten minutes of 1080p30 is about 20–30 s by `docs/CLIPS.md` §4.2's synthetic
  decode measurement (1.97 s a minute), not timed in this run.
- **The stubs are enough for detection, not only for the import**: the
  planning measurement had shown `import mediapipe` passing with the empty
  stubs; this run shows detection working the same way, so the ~65 MB of
  `opencv-contrib-python` and matplotlib need not be installed, and no real
  `cv2` lands in the venv. The stubs must include `matplotlib/pyplot.py`:
  `drawing_utils.py:20-21` imports both `cv2` and `matplotlib.pyplot`. pip
  rejects `--no-deps` inside a requirements file (pip 26.1.2), so the
  install is two pip runs (`docs/CLIPS.md` §4.3).
- **The decode is the cost on phone footage.** Measured in the sandbox with
  the bundled ffmpeg on the user's face fixture
  (`references/recordings/face-fixture-2026-10-05.mov`, 26.6 s of 3840×2160
  HEVC at 30 fps): `-vf fps=1,scale=640:360 -f rawvideo` took **7.94 s**,
  about 3.3× realtime, because `fps=` decodes every source frame whatever
  it keeps. A 10-minute 4K HEVC clip is then about 3 minutes of decode on
  this Mac before any detection, against ~15 s of detection at 5 fps; the
  1080p30 H.264 number above (1.97 s a minute) is six times lighter. The
  analysis budget in `docs/CLIPS.md` §4.10 is written for 1080p; 4K phone
  clips need the decode measured on the Surface before that bar is trusted
  there. Not measured: whether `-skip_frame nokey` or a lower `-threads`
  setting changes it, or hardware decode (`videotoolbox`), which the
  sandbox cannot reach.
- **Unmeasured still:** the Surface (no Metal; the Windows wheel on its own
  CPU path), mediapipe 1.0.1 (the test ran 0.10.35), and recall and false
  boxes against hand marks on footage with known faces. The worker's import
  and start-up time is measured since (0.14–0.23 s, §54), and so is the
  sandbox's −6 at `create_from_options` through the worker.

## 38. The stacked two-up — two half crops stacked are the one crop, bit for bit (2026-10-05)

Measured on the Mac's bundled ffmpeg (4.4, darwin-arm64) for
`docs/CLIPS.md` §4.7, by the plan's review and again by its fixer. The
source: `testsrc2=s=1920x1080:r=30`, 60 frames, stored as yuv420p FFV1.
Outputs compared frame by frame with `-f framemd5` over **rawvideo**
(`-c:v rawvideo`).

| graph | against | result |
|---|---|---|
| `split=2[a][b];[a]crop=608:540:656:0[t];[b]crop=608:540:656:540[u];[t][u]vstack` | `crop=608:1080:656:0` | all 60 frames identical |
| the same graph with each crop's `x` and `y` held as `if(lt(t,0.983333),<single>,<two-up>)` (frame 30's half-frame boundary at 30 fps, `docs/CLIPS.md` §3.2) | the single crop, and a static two-up at the second positions | frames 0–29 equal the single crop, 30–59 the static two-up; the first differing frame is 30 |
| the keyed graph inside `-vf` (one input, one output, labels inside) | the same graph in `-filter_complex` | all 60 frames identical |

- **So one graph serves both layouts**: every single shot of a two-up clip
  keys the top half at (x, 0) and the bottom at (x, 540), which reassembles
  the one crop exactly, and a cut switches layouts on its frame with the
  same held keys. The two crops' sizes are literal, so the stack's output
  size is fixed.
- **Compare over rawvideo, not FFV1 packets.** Hashed as FFV1 output
  instead, frames 30–35 of the keyed run differ from the static two-up's,
  though the decoded pictures are the same: FFV1 carries its coding state
  across its default 12-frame GOP, so the frames after the switch inside
  the GOP that began with single-crop frames (24–35) encode differently.
  The review found they match with `-g 1` as well.
- **Windows 2018 build: dated, not run.** `crop`, `split` and `vstack` all
  merged long before 2018-12-17 (crop 2010s, split about 2011, vstack
  2015, as known, not re-read in the 2018 source). `docs/CLIPS.md` §4.9's
  two-up rows run it in CI with step 1.
- **Measured since, in `buildRenderPlan`'s own chain (§55): not as above.**
  There the chain's trailing `fps=` drops the clip's LAST frame after
  `vstack` (59 of 60 at 30 and 29.97 fps, the black canvas showing through),
  and the stack equals the one crop only as `vstack,tpad=stop_mode=clone:stop=1`
  — then 60 of 60, bit for bit, at 30, 29.97 and 60 fps.

## 39. adelay in samples — the split click, measured and fixed (2026-10-05)

Measured on the Mac's bundled ffmpeg (4.4, darwin-arm64) for
`docs/CLIPS.md` §3.3, through the real `buildRenderPlan`, by
`tests/integration/audioSplit.int.test.ts` (artefacts, graphs and the numbers
as JSON in `tests/output/audio-split/`). The source: a 440 Hz tone, 5 s,
`-f lavfi -i sine=frequency=440:duration=5:sample_rate=48000 -af volume=4
-c:a pcm_s16le` (half scale, peak 0.49988), as an audio clip on A1 under a
grey picture, project 48 kHz, loudness off. Split with the editor's own
`splitClip`; rendered with the plan's own arguments (AAC in mp4); decoded
with `-map 0:a:0 -f f32le -c:a pcm_f32le pipe:1`. Two measurements per
channel at each cut: the largest second difference |x[n+1] − 2x[n] + x[n−1]|
within ±50 ms (±2400 samples), and the shift (searched over ±40 samples)
that best lines up the 10–60 ms after the cut with the same tone rendered
unsplit.

The first version of the check cut at frames 47 and 95, at 30 and 29.97 fps:

| fps | cut, frame (sample) | `adelay` in whole ms (before) | `adelay=<n>S` (after) | unsplit |
|---|---|---|---|---|
| 30 | 47 (75200) | **0.172**, shift +16 (`1567` ms = 75216) | 0.00128, shift 0 | 0.00128 |
| 30 | 95 (152000) | 0.00128, shift +16 | 0.00129, shift 0 | 0.00129 |
| 29.97 | 47 (75275.2 → 75275) | **0.028**, shift −11 (`1568` ms = 75264, overlapping the left half) | 0.00128, shift 0 | 0.00128 |
| 29.97 | 95 (152152) | **0.179**, shift +8 (`3170` ms = 152160, 19 samples after the middle half ends) | 0.00129, shift 0 | 0.00129 |

Both channels gave the same numbers in every row. After the fix the split
render differs from the unsplit one by at most 1.65 × 10⁻⁵ anywhere in the
file (about −96 dBFS), at both rates: the three-input `amix` and its
`volume=3` against the single-source path, through the same AAC encoder.

The review found that those cuts could not tell `Math.round` from
`Math.floor` (.2 and .0 both round down), and that the 29.97 row passed by
luck (below). The check now cuts at 30 fps only, at frames 47, 62 and 73,
each chosen for a different wrong delay. Same method, both channels equal
in every cell:

| cut, frame (sample) | why this frame | fixed: round | whole ms | `Math.floor` | `Math.ceil` |
|---|---|---|---|---|---|
| 47 (75200) | 1566.667 ms | 0.00128, 0 | **0.172**, +16 | 0.00128, 0 | 0.00128, 0 |
| 62 (99200) | 99200.00000000001 in float | 0.00130, 0 | 0.00129, +16 | 0.00130, 0 | **0.322**, +1 |
| 73 (116800) | 116799.99999999999 in float | 0.00129, 0 | **0.165**, −16 | **0.319**, −1 | **0.314**, 0 |

Each cell is the spike and the shift; unsplit is 0.00128, 0.00130 and
0.00129. Whole ms is `1567`/`2067`/`2433` ms: 47 and 62 both 16 late (a
gap at 47, meeting at 62), 73 on 2433 = 16 early, so the 62–73 half
overlaps the last by 32. Under ceil the 62–73 half starts one late and
overlaps the last by one, hence 0.314 at 73 with that half's shift 0.

- **Why 30 fps clicked only at 47 in the first check.** Frame 95 is
  3166.667 ms, also rounded up by 0.333 ms, so the middle and last halves
  were both 16 samples late and met each other exactly; only the cut after
  the unmoved first half had a gap. At 29.97 the two roundings go opposite
  ways and both cuts click.
- **The fix**: `adelay=${n}S|…` (eight entries, as before) with
  `n = Math.round(start / fps × sampleRate)` at `project.settings.sampleRate`
  (`src/shared/render/plan.ts`, the audio chain). The chain resamples to that
  rate before the delay (`aresample` second in the chain; the voice effect's
  pitch shift ends on its own `aresample`).
- **Exact only while a frame is a whole number of samples.** Then the delay,
  the input's `-ss` and its `-t` (both `toFixed(6)` seconds) all fall on
  whole samples, and the halves meet. Every rate in `FRAME_RATES` is, at
  48 kHz: 2000, 1920, 1600, 960, 800 samples a frame, and `sampleRate` is
  always the default 48000 (`timeline.ts`, the only place it is set).
  `tests/render.test.ts` fails if either stops being true. A clip moved off
  its own position (start 4, inPoint 0, split at 11) at 30 fps measured
  exact: 0.00126 against 0.00126 unsplit, shift 0.
- **Rounded, not floored or ceiled — and at offered rates.** `start / fps ×
  rate` is floating point and lands a hair either side of the whole sample
  at 25, 30, 50 and 60 fps: counted over frames 0–9,999, 745/678/745/678
  come out just under (floor would put them a sample early) and 750/684/750/
  684 just over (ceil, a sample late); 24 fps has none. The second table
  is that measurement: floor clicks at 73, ceil at 62, round at neither.
  Where ffmpeg starts `-ss` was not read; that the nearest sample matches it
  is what that table shows, at whole-sample frames.
- **Not exact at a frame that is not a whole number of samples** (known,
  measured, unreachable today). The delay, `-ss` and `-t` are each rounded
  separately, and at some cuts disagree by one:
  - 29.97 fps (1601.6 samples), the tone split at **47 and 96** with this
    fix in: a one-sample hole at 153753, spike **0.210** against 0.00129,
    shift 0 after the cut. The middle half's `-t 1.634967` is 78478.4 →
    78478 samples, but `round(153753.6) − round(75275.2)` is 78479. At 47
    and 95, and at 48 and 96, the roundings agree and the split equals the
    unsplit tone — which is how the first check's 29.97 row passed.
  - 29.97, a clip at start 4, inPoint 0, split at 11: **0.365** against
    0.00127, shift +1 (`round(17617.6)` = 17618, but the left half's `-t`
    gives 11211 samples after 6406).
  - 24 fps at 44.1 kHz (1837.5 samples), a 44.1 kHz tone split at 47
    (86362.5): `Math.round` gives 86363, but `-ss 1.958333` is 86362.485,
    and the right half came out one late, as if started at 86362: **0.438**
    against 0.0015, shift +1.

  None is reachable from the UI: the picker offers only `FRAME_RATES`, and
  nothing sets a rate other than 48 kHz. But `isFrameRate` exists and
  nothing calls it, so a hand-edited or imported project with fps 29.97
  loads, and clicks at some cuts. The second and
  third were the review's, and re-ran here through the plan to the same
  three figures; the first is new. If such rates are ever wanted, every clip's
  sound has to span exactly R(start) to R(start + duration), with R the one
  rounding — the delay from R(start), the length from the difference, the
  source start anchored on the input's own rounded `-ss` — not three
  roundings that usually agree. Render-check it with a moved clip.
- **44.1 kHz, measured (Mac only).** A 48 kHz tone in a 44.1 kHz project at
  30 fps (1470 samples a frame), split at 47, 62 and 69: spikes 0.00188,
  0.00191, 0.00151 against 0.00150 unsplit, shift 0 at every cut, at most
  8.5 × 10⁻⁴ from the unsplit render anywhere (each half is resampled on
  its own). No click; under the check's bar. The review measured the same
  at 47/95 (0.00187, 0.00193) and a sub-sample residual after a 29.97 cut.
- **The click is the size of the step**, so the absolute 0.01 bar depends
  on the level. At lavfi's own 1/8 amplitude the 30 fps frame-47 click
  measured 0.0429 against 0.00032 unsplit, and the 29.97 frame-47 overlap
  only **0.0070, under the bar**, though 22× the unsplit tone. Hence the
  half-scale fixture, and the check also holds each split under twice the
  unsplit value plus 0.001. The plan's 0.149 against 0.0012 came from a
  fixture it did not record; the unsplit values agree, and this click is
  about 15% larger.
- **And on the tone's phase at the cut.** The floor-sensitive cut was first
  frame 69 (110399.99999999999). 2.3 s is exactly 1012 cycles of 440 Hz, so
  the tone crosses zero there and a step at the cut is a step of almost
  nothing: floor's one-sample overlap measured only **0.0106**, a hair over
  the bar, and whole ms's 16-sample overlap 0.016 — though the shift test
  caught floor plainly (−1). At frame 73 (1070.67 cycles, the tone at
  −0.87 of its peak) the same floor error is 0.319. Cuts belong away from
  the tone's zero crossings; the shift test does not depend on it.
- **Mutations** (each run, each restored byte-identical against a saved
  copy, every anchor counted to one match). On the first check: whole ms
  back, all four rows fail as above; a moved clip one sample late, spike
  0.323 and shift 1 (a single zero sample steps down and back up on adjacent
  samples, so its second difference is about twice the waveform's value
  there, where the edge of a longer gap gives it once); only the first
  entry in samples and the other seven in ms, channel 1 fails with 0.172
  and shift 16 — so adelay takes a mixed list, and the right channel reads
  its own entry. Every clip one sample late, the one at zero included,
  passes, correctly: the unsplit render moves with it and nothing is split.
  On the current check: whole ms, floor and ceil each fail both tests, with
  the numbers in the table. On the unit tests (`tests/render.test.ts`,
  `tests/oldestFfmpeg.test.ts`): floor fails at start 73 (`116799S`), ceil
  at 62 (`99201S`), a literal `48000` for the project rate at 44.1 kHz
  (`75200S` for `69090S`), lowercase `s` in every shape that delays, 29.97
  added to `FRAME_RATES` and a 44.1 kHz default both fail the whole-samples
  test, and audio-track clips alone left in ms fail only in the new shape
  with two clips off zero.
- **The 2018 build: dated, not run.** Read from GitHub for this section:
  - The `S` suffix is `b5314333de`, 2016-08-11, "avfilter/af_adelay: make
    it possible to delay channels by exact number of samples". The plan
    (`docs/CLIPS.md` §3.3) cited `7748f395de`, committed 2018-11-11; that is
    "avfilter/vf_select: use common scene sad functions", which touches only
    `configure` and `f_select.c`. Reading `af_adelay.c` in its tree was
    valid; the commit named is not adelay's.
  - At the Windows build's own commit, `f22fcd4483` (committed 2018-12-17
    06:41 UTC), each entry is read by
    `ret = av_sscanf(arg, "%d%c", &d->delay, &type);` and is samples when
    `ret == 2 && type == 'S'` (`av_sscanf` is `0c7fb6e4a0`, 2018-11-18;
    the plan's quote said `sscanf`). Otherwise
    `av_sscanf(arg, "%f", &delay); d->delay = delay * inlink->sample_rate /
    1000.0;`. The floor holds by more than two years.
  - **Lowercase `s` (seconds) is after the floor**: `35a8179149`,
    2019-01-01. On the 2018 build `2s` scans as 2 and `'s'`, fails the
    `'S'` test, falls to `%f`, and is **2 ms**, with no error. The
    case-sensitive `/^\d+S$/` over every delay in
    `tests/oldestFfmpeg.test.ts` is the guard.
  - Why samples rather than fractional ms, derived, not measured: `delay`
    is a `float`, and `delay * inlink->sample_rate` is a float product
    before the `/ 1000.0`. A float near an hour's 3,600,000.333 ms has a
    0.25 ms step, so it is up to 0.125 ms off, about 6 samples at 48 kHz;
    the product (1.728 × 10¹¹, step 16384) adds up to about 8 more after
    the division, and the truncation to `int` up to one.
  - **The ceiling.** `ChanDelay.delay` is an `int` read with `%d`, so `n`
    past 2³¹ − 1 (about 12.4 h at 48 kHz, 13.5 h at 44.1 kHz) overflows.
    Measured on the Mac's 4.4 build, whose source (`n4.4`) is still `int`
    and `%d` there — the review's "int64 on 4.4" is not what it does —
    with a 440 Hz tone and `-t 0.05`: `2147483647S` is silence, as it
    should be; `2147483648S` and `3000000000S` fail the graph with "Delay
    must be non negative number"; `4294967396S` (2³² + 100) wraps, with no
    error, to a 100-sample delay (first non-zero sample at 101). The 2018
    source is the same `int` and `%d`; not run there.
  - **An hour-long delay costs no memory there.** Equal delays on every
    channel become `s->padding` (int64), each `d->delay -= padding` leaves
    0, no `av_malloc_array` buffer is made, and the silence goes out in
    2048-sample frames. Read at `f22fcd4`, not run.
- **The 2018 build, measured in CI**: the push of this fix (`9a85d9f`) ran
  the render check on Windows, run 37410645171, green — the `S` form is
  read and every cut measures equal to unsplit there too.
- **Unmeasured**: a clip with speed or a voice effect before its delay (the
  order was read, not rendered here); and a delay an hour long, rendered
  (n = 172,800,000 at 48 kHz, inside `%d`).

## 40. A link's captions — yt-dlp's metadata, json3, and what segments an unpunctuated track (2026-10-05)

Measured for `docs/CLIPS.md` §3b.1 (§7.1, §7.2; §15 rows 13 and 15) with
**yt-dlp 2026.08.19** — the copy on the development Mac's PATH, which is what
`ensureYtDlp` finds there (`FORGE_YTDLP` unset, no managed copy) — against
public YouTube videos, **named by id only**. The caption tracks were read in
a temp folder for these numbers and nothing else: no caption text is written
in this file, the code, the tests or the fixtures (the tests build their
json3 from made-up words). The sandbox could not write yt-dlp's cache
(`~/.cache/yt-dlp`), so `XDG_CACHE_HOME` pointed at a temp folder; every run
also warned that no JS challenge solver (deno) and no impersonation target
was installed, and none of that stopped a metadata or caption fetch. The
parser numbers come from running `src/shared/ingest/captions.ts` itself over
the tracks (bundled with esbuild), and the runner numbers from
`src/main/ingest/meta.ts` against the real binary. In review (2026-10-06) the
twelve videos' tracks were fetched again with the same yt-dlp and the json3,
punctuation and merge figures below recounted by a script that prints numbers
only; where a figure was corrected, the recount is what stands.

**The metadata subset** (`buildMetaArgs`; §15 row 15), on eight videos:
`dQw4w9WgXcQ`, `bMXY4uRuKH4`, `NCe4xZxczz4`, `KNF_Azd5SWs`, `5MuIMqhT8DM`,
`RcGyVTAoXEU`, `JqwfZdW4WvI`, `4XOms-HzmMY`.

- `channel`, `uploader` and `webpage_url` **printed on all eight**;
  `webpage_url` is the canonical `watch?v=` URL.
- **A field the video lacks is omitted from the dict, not printed null**: no
  `chapters` key on 3 of 8, no `heatmap` key on 4 of 8 (100 buckets where
  present). `parseMeta` makes them `[]` and `null`.
- `language`: `en` on five, `en-US`, `te`, `hi`. The `en-US` video's ASR
  track was keyed `en-orig`, so the primary subtag is the key.
- 1.46–1.75 s a video through `runMeta` (the very first command-line run,
  with a cold cache, 6.9 s).
- `--ignore-no-formats-error` (so the metadata comes back when no format can
  be downloaded) printed byte-identical output with and without it on
  `RcGyVTAoXEU` (one sha256).

**Captions only** (`buildCaptionArgs`, exactly as built):

- Under `--skip-download`, `after_video` prints the `requested_subtitles` dict
  **with each entry's `filepath`** (an absolute path, as `-P` gave it).
  Files: `<key>.captions.<lang>.json3`.
- **No track in the requested languages: `@forgesubs@NA`**, exit 0, nothing
  written (`xq,xq-orig` on `dQw4w9WgXcQ`).
- A second fetch **re-downloads and overwrites** (both mtimes moved) and
  prints the paths again: yt-dlp keeps no stale copy for us.
- **Which track is which.** With an uploader track, `<l>` is the uploader's
  (named "English", its URL without `kind=asr`) and `<l>-orig` the ASR
  ("English (Original)", `kind=asr`). With none, `<l>` and `<l>-orig` came
  back **byte-identical** — on all ten videos without one (three Hindi, three
  Telugu, four English; compared byte for byte in the recount). So the key
  cannot say which is which, and `json3Kind` reads the contents.
- Through `runCaptions`: 1.3–3.5 s a video; a cancel 1.5 s in rejected with
  `CancelledError` and left the folder empty.

**json3, as the parser depends on it** (six ASR tracks: `bMXY4uRuKH4`,
`NCe4xZxczz4`, `KNF_Azd5SWs`, `5MuIMqhT8DM`, `JqwfZdW4WvI`, `RcGyVTAoXEU`):

- A window event first (whole-video `dDurationMs`, no segs); word events
  `{tStartMs, dDurationMs, wWinId, segs}`, one word a seg, the first seg
  WITHOUT `tOffsetMs`, `acAsrConf` 0 on every word; `aAppend` events whose
  only seg is "\n" (some with no `dDurationMs`). Every word event had a
  `dDurationMs`. An uploader track is one seg per event.
- **Word starts never went backwards**: 0 of 5,720 word events (and 0 on the
  other six tracks recounted).
- **Roll-up**: consecutive word events overlapping (one ends after the next
  begins; an event holding only a bracket tag left out) 738 of 742,
  1,200/1,219, 819/821, 431/450, 2,091/2,122, 350/360. An event's end is a
  display end.
- Gaps of 700 ms or more between consecutive word events — where the
  event-gap rule breaks — 1, 11, 0, 9, 9 and 3 a track. (`NCe4xZxczz4` has 12
  if an event holding only a bracket tag counts as one; an earlier draft of
  this section gave that 12.)
- Bracket segs (`[Music]` and the like): 0–7 a track. The Hindi danda was
  never a seg of its own (0); the parser still glues a lone one to the word
  before.

**Punctuation** (raw tokens; share ending in `. ! ? … ।`):

| id | lang | tokens | sentence-final |
|---|---|---|---|
| `bMXY4uRuKH4` | en | 5,342 | 0 |
| `NCe4xZxczz4` | en | 9,027 | 4 |
| `4XOms-HzmMY` | en | 1,579 | 0 |
| `Bipu2DyN4oo` | en | 1,626 | 1 |
| `RcGyVTAoXEU` | en | 1,999 (ASR) / 2,012 (uploader) | 2 / 140 |
| `5MuIMqhT8DM` | en | 2,651 (ASR) / 2,641 (uploader) | 178 (6.7%) / 143 |
| `KNF_Azd5SWs` | te | 4,029 | 69 (67 `.`, 2 `?`) |
| `EaWN5iFtPfc` | te | 2,208 | 25 |
| `4AFWIYQ84-Q` | te | 1,787 | 65 |
| `JqwfZdW4WvI` | hi | 13,872 | 1,056 (909 `।`, 147 `?`) |
| `hxbm_arTxjY` | hi | 12,416 | 646 (595 `।`) |
| `dObA5P5jv4s` | hi | 11,852 | 600 (566 `।`) |

Every row reproduced exactly in the recount. English ASR on these uploads is
unpunctuated but for one; Telugu nearly so;
**Hindi ends its sentences with the danda and never with `.`** — hence `।`
and `॥` in `SENTENCE_END`.

**The three-track measurement** (§7.2, §15 row 13). Three unpunctuated
tracks — `bMXY4uRuKH4` (en), `NCe4xZxczz4` (en), `KNF_Azd5SWs` (te) — and
one punctuated, `5MuIMqhT8DM` (en); with `JqwfZdW4WvI` (hi, the danda) and
`RcGyVTAoXEU` (en, unpunctuated, with an uploader track). Segments are
count, then words p50/p95/max, then ms p50/p95/max.

| track | words | ends at the next start, pause + punct | the same + event gaps + cap | 80 ms estimate, pause + punct | parser (+ event gaps + cap) |
|---|---|---|---|---|---|
| `bMXY4uRuKH4` en | 5,342 | **1** · 5,342 · 1,872,960 ms | 258 · 21/21/21 · 7,200/10,081/12,199 | 195 · 18/79/247 · 5,639/27,200/80,641 | 362 · 15/29/30 · 4,279/9,400/11,920 |
| `NCe4xZxczz4` en | 9,020 | 5 · 195/4,744/4,744 | 497 · 17/26/27 · 5,680/9,480/14,800 | 245 · 15/153/272 · 4,960/42,560/80,880 | 684 · 12/29/30 · 3,320/8,520/12,520 |
| `KNF_Azd5SWs` te | 4,029 | 70 · 34/161/382 | 208 · 20/29/30 · 8,801/13,679/14,479 | 390 · 7/33/64 · 2,721/12,080/23,840 | 428 · 8/25/30 · 2,880/9,199/13,120 |
| `5MuIMqhT8DM` en, punct. | 2,651 | 177 · 14/33/58 | 188 | 207 · 11/29/46 · 3,720/10,400/20,480 | 217 · 11/26/30 · 4,160/8,999/12,240 |
| `JqwfZdW4WvI` hi | 13,872 | 1,057 · 8/33/350 | 1,245 | 1,800 · 6/21/79 · 1,600/6,001/25,600 | 1,853 · 6/20/30 · 1,600/5,761/11,279 |
| `RcGyVTAoXEU` en | 1,995 | 3 · 600/962/962 | 87 | 130 · 11/41/95 · 3,999/13,361/28,159 | 154 · 12/27/30 · 3,999/9,039/12,559 |

- **Without the estimate an unpunctuated track can be one segment for the
  whole talk**: `bMXY4uRuKH4` was (5,342 words, 31 minutes) — the failure
  §7.2 predicted, measured. The other three unpunctuated tracks came to 5
  (`NCe4…`), 3 (`RcGy…`) and 70 (`KNF_…`), still segments of hundreds or
  thousands of words. The cap alone then cuts at arbitrary even points.
- With the estimate, before the cap, segments still ran over 15 s (over 30
  words): `bMXY…` 34 (59), `NCe4…` 64 (87), `RcGy…` 5 (11), the Telugu
  `KNF_…` 11 (22) — up to 272 words and 81 s: **the cap is needed too**.
  After it, none over 30 words or 15 s (the parser's longest on the six:
  30 words, 13.1 s).
- **The event-gap rule added no break the pause rule had not already made**,
  on all six tracks at every estimate from 40 to 160 ms. Derived: every word
  ends by its event's end and the next event's first word starts at that
  event's start, so the word gap across two events is never smaller than the
  event gap. Its use is as the backstop: with ends at the next start it is
  the only break between events (`NCe4xZxczz4` 5 → 16 segments, `RcGy…` 3 →
  6, the Hindi 1,057 → 1,063). Kept. With the parser's ends it is the only
  break in one case: a word that starts past its event's end (a `tOffsetMs`
  beyond `dDurationMs`, never seen in a measured track), whose end clamps to
  its start. A test builds exactly that (below).
- **The danda's share**: the Hindi track with the cap gives 1,853 segments
  (p50 6 words) with `।` and 1,313 (p50 8) with it stripped.
- Start-to-start between consecutive words (all), p50/p90/p95/p99 ms:
  en 240/761/1,000/1,201, 240/681/960/1,199, 241/880/1,280/2,240,
  280/880/1,241/2,320; te 399/880/1,120/1,600; hi 319/720/1,040/1,919.
  Gaps of 2 s or more: 11, 35, 33, 44; 16; 124.
- The gap the parser sees (next start − estimated end) at 80 ms, p50/p95/max:
  en 0/641/8,839, 0/559/10,080, 0/800/9,521, 0/760/4,399; te 160/880/3,280;
  hi 81/879/12,161.

**`GRAPHEME_MS`: 80 confirmed, not changed.** Start to start inside one
event, per grapheme of the earlier word, p25/p50/p75 ms:

| | tracks | per grapheme | graphemes a word, p50 |
|---|---|---|---|
| en | `bMXY…`, `NCe4…`, `RcGy…`, `5MuI…` | 50/70/107, 43/64/100, 53/67/80, 53/70/96 | 4 |
| hi | `JqwfZ…`, `hxbm_…`, `dObA5…` | 81/134/200, 107/159/187, 120/160/200 | 2 |
| te | `KNF_…`, `EaWN…`, `4AFW…` | 120/160/200, 80/120/160, 107/140/187 | 2 |

Pauses of 700 ms or more found, by the estimate:

| ms a grapheme | 40 | 60 | 80 | 100 | 120 | 160 |
|---|---|---|---|---|---|---|
| `bMXY4uRuKH4` en | 398 | 325 | 194 | 173 | 136 | 68 |
| `NCe4xZxczz4` en | 482 | 367 | 240 | 215 | 161 | 96 |
| `5MuIMqhT8DM` en | 203 | 166 | 144 | 135 | 130 | 126 |
| `RcGyVTAoXEU` en | 182 | 149 | 129 | 107 | 101 | 96 |
| `KNF_Azd5SWs` te | 428 | 369 | 331 | 276 | 231 | 188 |
| `JqwfZdW4WvI` hi | 1,121 | 1,000 | 952 | 833 | 773 | 687 |

80 sits at English's p55–p75 per grapheme, so a fluent word's estimate mostly
reaches the next word's start (gap p50 0), and on the English tracks the
count flattens between 80 and 100 and climbs fast below 60. **A Hindi or
Telugu grapheme is about a syllable and runs about twice as long** (p50
120–160 on six tracks): at 80 those tracks find 39–76% more pauses than at
160 (`JqwfZ…` 952 against 687, `KNF_…` 331 against 188; `hxbm_…` 469/316,
`dObA5…` 459/290, `EaWN…` 124/79, `4AFW…` 124/78), and make 8–26% more
segments (parser segments at 80/120/160: `KNF_…` 428/
364/340, `EaWN…` 193/174/169, `4AFW…` 185/160/151, `JqwfZ…` 1,853/1,738/
1,685, `hxbm_…` 1,148/1,080/1,061, `dObA5…` 1,143/1,079/1,056; English
362/353/343, 684/656/634, 154/141/137, 217/213/211). Nobody listened, so
which of those extra pauses are real is not known; a per-script value is
left open rather than guessed.

**Which track wins (§16.12): `-orig` timing, the uploader's text.**

- `5MuIMqhT8DM`: **the uploader's lines sit about 12.0 s before the same
  words in the ASR**, for the whole video — ASR start minus line start,
  p10/p50/p90 11,849/11,971/12,026 ms over the 269 of 327 lines whose first
  three words occur exactly once, in a row, in the ASR (the candidates
  `alignCues` takes) — while 2,572 of the uploader's 2,636 words (97.6%,
  normalised, as a multiset) are the ASR's. Matched line by line on the
  uploader's clock, 231 of its 2,641 tokens (8.7%) found their ASR word. With
  each line moved by the median offset of the unique-trigram matches within
  8 lines (`alignCues`), **2,479 (93.9%)**. Five of those 2,641 tokens are
  punctuation alone; since the merge glues them to the word before (below),
  the same 2,479 are of 2,636 words: 94.0%.
- `RcGyVTAoXEU`: offsets −137/12/200 ms (215 of 284 lines); 1,872 of 2,012
  (93.0%) matched before the alignment, 1,862 (92.5%) after it; with the
  review's merge, 1,864 of 2,012 (92.6%), two of them kept ASR words.
- Merged segments: 211 (p50 11, max 30 words) and 185 (p50 10, max 28). The
  uploader track alone, spread over its lines: 171 and 151.
- **Speech the uploader did not caption** (review, 2026-10-06). The merge
  emitted only the uploader's words, so ASR words outside every line — an
  intro, an outro, a section left out — vanished with nothing to say so. Now
  an ASR word that starts 700 ms or more outside every aligned line is kept,
  with its ASR text and times, as a stretch of its own. On `5MuI…` that is
  none (first and last merged starts equal the ASR's); on `RcGy…` two words —
  a two-word phrase the ASR has twice, 4 s apart, whose first occurrence the
  uploader's line matched — 2,010 uploader words plus 2 kept, one segment
  more. A partially captioned video is unmeasured.
- **A lone punctuation token in a line** (a danda set off by a space) is
  glued to the word before it in the merge, as `parseJson3` already did for a
  lone track: unglued it normalised to nothing, never matched, and marked the
  whole merge approximate. Five such tokens on `5MuI…`, two on `RcGy…`; no
  Hindi video measured had an uploader track.
- **Overlapping lines.** A lone uploader track's line is now spread no
  further than the next line's start, so two lines on screen together cannot
  interleave word by word. Consecutive lines overlapping: 0 of 326 and 0 of
  283, so on the two measured tracks the parse is unchanged (word for word,
  start for start).
- An uploader track with no ASR beside it has only its own clock, and on one
  video in two that clock was 12 s off. Nothing can tell; how often it
  happens is unmeasured.

**The cleanup** (`removePartials`, the regex at `download.ts` before this),
run in node against `<stem>.<lang>.json3` for eight languages: it deleted
`fr`, `fi` and `fa` (their language starts with `f`, which the format-id
group read as `f137`) and LEFT `en`, `en-orig`, `pt-BR`, `hi` and `te`.
CLIPS.md §7.1 had measured the same with `.fi.vtt` and `.fa.vtt`. Fixed with
a caption case for every language, and the format-id group barred from
ending on a caption extension.

**Mutations** (each run with the file-based exit check, each restored
byte-identical against a saved copy, every anchor counted to one match;
14 changed files hashed before and after: identical). `tests/ingestCaptions.test.ts`:
confidence 0 in the parser (the "null, never 0" case fails) and in the merge
(the merge and the end-to-end cases); word ends at the next start (the 1 s
pauses inside one event, the end rules, the spread line); the cap not asked
for (the 80 words); the cap ignored by `segmentIntoSentences` (the 80 words,
the middle split); `।` out of `SENTENCE_END` (both danda cases); the run
filter widened to the range (both run cases); the cap on by default (the
Director's 100 words, both `capSegments` cases); `capSegments` writing back
(the frozen-input case); equal gaps split at the front; ends ignoring the
next start (the roll-up case); bracket tags kept; the clock alignment
removed (the 12 s merge); `-orig` not preferred. **The event-gap rule removed
on its own survived every test at first, as derived above** (removed together
with ends at the next start, "breaks between events" failed). Review added
the fixture where it is the only break — a word starting past its event's
end — and the rule's removal now fails it, both in `captions.ts` and in
`segmentIntoSentences`.
`tests/ingestArgs.test.ts` and the integration tests: `after_move` for
`after_video`; a regex key accepted; the metadata run not simulating;
`channel` dropped; the link key the bare id (the case-only pair collides);
the old cleanup regex (fails at `en`; `fr` passes, by accident, as
measured); the caption case removed (fails at `fr`: the format-id group can
no longer take it); the language's hyphenated part removed (fails at
`en-orig`); a cancel without cleanup; a second fetch not waiting for the
first (the supersede case's order check — the first version of that test,
asserting only on the files left, passed with this mutation and was
tightened).

Review's mutations (2026-10-06; same procedure, 26 in all, every one failing
its own case, all five source files hashed identical afterwards): the
event-gap rule removed (in the parser, and `breakAfter` ignored by
`segmentIntoSentences`); the merge's lone-punctuation glue removed; uncovered
ASR words assigned to the nearest line as before, or kept but not emitted;
each of the merge's three breaks removed (the uploader's line gap, a line
against an uncaptioned stretch, the ASR's own segment ends inside one); the
merge's `approximate` never set; `shiftTranscript` dropping `approximate`;
the no-line merge returning the ASR un-keyed; a lone track's line spread past
the next line; equal gaps split at the front (now asserted as bars: every
piece 10–30 words, every word once — a correct balanced split passes); the
merge's confidence 0 and the clock alignment removed, again; `channel`
dropped from the subset (the template is now asserted by shape and
membership, and `view_count` added to it correctly passes); the caption
fetch's staging folder kept on success, not removed on a cancel or a failure,
stale ones not swept or live ones swept; no time bound, or a timeout reported
as a cancel; `abortAll` a no-op; a second ask not waiting; the old
`removePartials` regex (the `ingestDownload` case still fails at `en`); and
the whole of `meta.ts` as it was before review, against the new reload-cache
case — a failed or cancelled fetch deleted the cached tracks.

**Unmeasured**:

- YouTube's ASR word timing against faster-whisper (§15 row 13's first half):
  no Whisper here.
- Whether the estimated pauses are real pauses; a per-script grapheme time.
- Track keys for a `zh-Hans` or `pt-BR` video (only `en`, `en-US`, `hi` and
  `te` were measured); a video whose `language` is null (none of the eight).
- A caption `.part` on disk (the cleanup handles one; none was seen).
- The Windows yt-dlp with these flags. CI runs the fake.
- yt-dlp's fallback to another subtitle format when a site has no json3 (read
  from its source, not run): whatever it writes lands in the run's staging
  folder and goes with it, so nothing unreadable is kept either way.
- The time bounds (60 s for the metadata, 120 s for the captions) are wide
  margins over the measured 1.5–3.5 s runs; no real stall was observed.
- A partially captioned video, for the merge's kept stretches.
- The heatmap on low-view videos: 4 of 8 had none, view counts not recorded.

## 41. The exact cut — does its first frame equal the source's? (2026-10-06)

Measured for `docs/CLIPS.md` §16.13 (§7.1, §15 row 14; M0's exit, §3b.9)
on the development Mac with **yt-dlp 2026.08.19** (pip, Python 3.14.6 — the
copy on PATH, which `ensureYtDlp` finds here: `FORGE_YTDLP` unset, no managed
copy) and **our bundled ffmpeg** (`@ffmpeg-installer/darwin-arm64` 4.1.5,
build `92718-g092cb17983`, reporting 4.4; yt-dlp's `-v` calls it
`ffmpeg 4.4 (setts)`), against public YouTube videos, **named by id only**;
nothing downloaded is kept or committed. Every yt-dlp command line came from
the app's own builder — `buildYtDlpArgs` and `outputStem`, bundled with
esbuild into a driver — for the request Clip it sends, `{kind: 'video',
quality: '1080p', range, exact}`. `XDG_CACHE_HOME` pointed at a temp folder
(the sandbox cannot write yt-dlp's cache). **The 2018 Windows build was not
run here**; the test ran it in CI the next day (below: green, run
37571739663).

**The formats measured**, as the app's selector picks them. The runs did not
log them (only `dQw4w9WgXcQ`'s `-v` run printed `137+140`), so they were
re-read on 2026-10-07 with the same builder's argv plus `--simulate --print
%(format_id)s…`: `dQw4w9WgXcQ` **137+140** (avc1.640028, 1080p25),
`aqz-KE-bpKQ` **299+140** (avc1.64002A, 1080p60), `JGwWNGJdvx8` **137+140**
(1080p; YouTube lists 24 fps, the file is 23.976), `RcGyVTAoXEU`
**248-sr+140** (VP9 1080p25 — YouTube's `-sr` "super resolution" stream),
`NCe4xZxczz4` **136+140** (avc1.4D401F, 720p; listed 30, the file 29.97);
140 is the mp4a.40.2 AAC. **yt-dlp ran without a JavaScript challenge
solver**: every `dQw4w9WgXcQ` run (13 of them, and again on 2026-10-07)
warned `Signature solving failed` and `n challenge solving failed: Some
formats may be missing` (yt-dlp's EJS wiki); the other four videos' runs
wrote nothing to stderr. So a re-measurement — another yt-dlp, a solver
installed, another day — can land on other formats: compare the itags first.

**The command lines.** yt-dlp's, as its own `-v` printed it (that one run
appended `-v`; its file was byte-identical to the plain run's, one sha256):
`--ignore-config <url> --no-playlist --playlist-items 1 --encoding utf-8
--ffmpeg-location <bundled ffmpeg> --newline --progress --progress-template …
--progress-delta 0.2 --print @forgetitle@%(title)s --print
after_move:@forgefile@%(filepath)s --no-simulate -P <dir> -o <stem>.%(ext)s
-f bv*[vcodec!*=av01]+ba/b[vcodec!*=av01] --retries 5 --socket-timeout 30
-S res:1080,vcodec:h264,acodec:m4a --merge-output-format mp4
--download-sections *60.000-66.000 --force-keyframes-at-cuts`. The ffmpeg it
ran, URLs and headers elided:

- exact: `<bundled ffmpeg> -y -loglevel quiet -headers … -ss 60 -t 6 -i
  <video> -headers … -ss 60 -t 6 -i <audio> -map 0:0 -map 1:0 -f mp4
  file:<stem>.mp4.part`;
- fast (`*50.000-76.000`): the same with `-ss 50 -t 26`, and **`-c copy`**.

So an exact cut is an input seek (`-ss` before `-i`, ffmpeg's accurate seek)
and a **re-encode of the whole section with ffmpeg's defaults** — there is no
`-c` at all: libx264 (core 161, crf 23, preset medium, keyint 250) and the
native AAC encoder (~130 kb/s). Not a re-encode "around the marks". The 6 s
exact cut of `dQw4w9WgXcQ` was 2.89 MB (3.72 Mb/s against the source
stream's 3.04); its padded fast cut 10.7 MB.

`-loglevel quiet`, because the app's argv `--print`s and `--print` implies
`--quiet`: **a failed cut reports only `ffmpeg exited with code 1`**, ffmpeg's
own reason never reaching the job's error (seen once in this work, below).

**How it was read.** The reference is each video's full download through the
same builder with no range (a `-c copy` merge, both streams `start_time
0.000`), decoded from 0 s with no seek. Reference and cut were decoded alike
by the bundled ffmpeg: video to 160×90 grey (`scale=…:flags=area`),
`-vsync passthrough`, each frame labelled with `showinfo`'s pts — edit lists
honoured, as the app's renders read a file; audio to mono f32 at its own
44.1 kHz. A cut's frame is matched by Pearson correlation over the 14,400
pixels against every reference frame from 6 s before the start to 12 s after
it, and then the cut's first second, frame for frame, against every
alignment. A cut's sound: 400 ms from file t = 0 (and for a fast cut from
t = 10 s) against every lag of the reference within ±1.5 s, by FFT; the second
peak given is the best more than 2 ms from the first.

**The exact cut** (`--force-keyframes-at-cuts`). None of these starts is a
keyframe (the nearest: 57.04 and 61.88 s on `dQw4w9WgXcQ`, 59.10, 60.47 and
62.20 s on `aqz-KE-bpKQ`), and only 60.000 is a whole second.

| video | fps, codec | asked (s) | first frame is source (s) | at file t (s) | corr; the runner-up's | first second aligned; one frame off | sound at file 0 is source (corr; 2nd peak) |
|---|---|---|---|---|---|---|---|
| `dQw4w9WgXcQ` | 25, H.264 | 60.000 | **60.000** | 0.000 | 0.999988; 0.989312 | 0.999972; 0.9787 | **60.00000** (0.9886; 0.34) |
| `dQw4w9WgXcQ` | 25 | 61.400 | **61.400** | 0.000 | 0.999948; 0.991610 | 0.999931; 0.9556 | **61.40000** (0.9935; 0.38) |
| `dQw4w9WgXcQ` | 25 | 61.370 | 61.400 | 0.040 (belongs at 0.030) | 0.999948; 0.991610 | 0.999931; 0.9556 | **61.37000** (0.9958; 0.38) |
| `dQw4w9WgXcQ` | 25 | 61.390 | 61.400 | 0.000 (belongs at 0.010) | 0.999948; 0.991610 | 0.999931; 0.9556 | **61.39000** (0.9965; 0.38) |
| `aqz-KE-bpKQ` | 60, H.264 | 60.000 | **60.000** | 0.000 | 0.999965; 0.995602 | 0.999952; 0.9776 | **60.00000** (0.9995; 0.86) |
| `aqz-KE-bpKQ` | 60 | 61.370 | 61.3833 | 0.0160 (belongs at 0.0133) | 0.999907; 0.994185 | 0.999905; 0.9883 | **61.37000** (0.9987; 0.55) |
| `JGwWNGJdvx8` | 23.976, H.264 | 61.370 | 61.3947 | 0.041 (belongs at 0.0247) | 0.999992; 0.956609 (61.6449, six frames on: both neighbours scored lower) | 0.999950; 0.7801 | **61.37000** (0.9983; 0.61) |
| `RcGyVTAoXEU` | 25, **VP9** | 60.000 | **60.000** | 0.000 | 0.999957; 0.999414 | 0.999947; 0.9992 | **60.00000** (0.9991; 0.47) |
| `NCe4xZxczz4` | 29.97, H.264 720p | 61.370 | not pinned: a still slide, every frame within ±0.5 s at corr 1.000 | 0.033 | — | — | **61.37000** (0.9999; 0.50) |

- **A start on the source's frame grid: the exact cut's first frame IS the
  source's frame at that instant** — on three videos (`dQw4w9WgXcQ` at 60.0
  and 61.4 s, `aqz-KE-bpKQ`, `RcGyVTAoXEU`; 25 and 60 fps, H.264 and VP9) —
  and unambiguously: 0.99995–0.99999 against 0.9893–0.9994 for the runner-up,
  a neighbouring frame on all four cuts (the one before on `dQw4w9WgXcQ` at
  60.0 and on `RcGyVTAoXEU`, the one after on the other two), the first
  second aligned at 0.99993–0.99997 against 0.9556–0.9992 one frame off. The
  re-encode costs 0.00001–0.00005 of correlation; one frame off costs
  0.0006–0.011. The fourth video, `JGwWNGJdvx8` (23.976 fps), was cut only
  between frames (next bullet).
- **A start between frames: the first frame is the next source frame** (the
  first at or after the start — the accurate seek drops what is before it).
  The encoder rounds its time to the nearer tick of a frame clock that starts
  at the requested instant, and **the muxer writes that offset as an EMPTY
  EDIT in the movie's 1 ms timescale**, rounded down: 10 ms late at 61.37 s
  and 10 ms early at 61.39 s (25 fps: a 40 ms tick, so an edit of 40 ms or
  none), 2.7 ms late at 60 fps (0.0160156 s — an edit of 16 ms, not 1/60),
  16.3 ms late at 23.976 fps (0.041, not 0.0417) — always inside half a frame
  of where it belongs against the sound, **but only through the edit list**.
  Dumped (`elst`, by box) on the fixture's 12.41 s exact cut (the test,
  below): video `[33 ms empty; 2000 ms from media time 1024/15360]`, audio
  `[2000 ms from media time 1024/48000]` — first frame 0.0330078 s, the 33 ms
  edit, not 1/30.
- **Every exact cut carries small edit lists**, on the grid too: the video's
  media time is x264's two-frame composition delay (1024/15360 at 30 fps,
  512/15360 at 60, on the fixture's cuts), the audio's the AAC encoder's
  1024-sample priming. A reader that ignores edit lists — the Mac ffmpeg with
  `-ignore_editlist 1`, on the fixture's 12.4 and 12.41 s exact cuts — shows
  the first frame at 0.0667 s on both (the delay, and the empty edit lost)
  and the sound 1024 samples late (1024 more samples decoded, the content
  shifted by exactly 1024: 21.3 ms at 48 kHz). So picture and sound depend
  on the reader honouring `elst` at the scale of milliseconds, not seconds.
- **The sound starts at the requested instant, to the sample**, on all nine:
  0.00 ms at 44.1 kHz (22.7 µs a sample); the AAC encoder's priming is hidden
  by the edit list ffmpeg writes. So on the frame grid sound and picture begin
  at the same instant; between frames the picture is off by the rounding above
  and by nothing else — as read by a demuxer that honours both edit lists.
- A VP9 source comes out H.264 (it is re-encoded); the fast cut keeps VP9 in
  mp4.

**The fast cut** (`PAD_MS` either side, `-c copy`):

| video | asked (s) | first packet (pre-roll) | first frame SHOWN is source (s) | file t = 10.000 s is source (s) | sound at file 0; at 10 s |
|---|---|---|---|---|---|
| `dQw4w9WgXcQ` 25 fps | 60 | −1.200 s (key 48.80) | **50.000** | **60.000** (corr 1.000000; the first second 1.000000 against 0.9787) | 50.00000; **60.00000** |
| `dQw4w9WgXcQ` | 61.4 | −0.280 s (51.12) | **51.400** | **61.400** | 51.40000; **61.40000** |
| `dQw4w9WgXcQ` | 61.39 | −0.280 s | 51.400, at 0 (10 ms early) | 61.400 | 51.39000; **61.39000** |
| `dQw4w9WgXcQ` | 61.37 | −0.280 s | 51.400, at 0 (30 ms early) | 61.400 | 51.37000; **61.37000** |
| `aqz-KE-bpKQ` 60 fps | 60 | −1.933 s (48.0667) | **50.000** | **60.000** | 50.00000; **60.00000** |
| `RcGyVTAoXEU` 25 fps VP9 | 60 | −3.960 s | **50.000** | **60.000** | 50.00000; **60.00000** |
| `JGwWNGJdvx8` 23.976 fps | 61.37 | −2.461 s | 51.3847, at 0 (14.7 ms early) | 61.3947, at 10.010 | 51.37000; **61.37000** |
| `NCe4xZxczz4` 29.97 fps | 61.37 | −3.337 s | (a still) | (a still) | 51.37000; **61.37000** |

- **The `PAD_MS` head holds on four videos** (23.976, 25 and 60 fps; H.264
  and VP9): the requested start is at file t = 10.000 s, frame for frame
  (corr 1.000000) on the three cut on the frame grid (`dQw4w9WgXcQ`,
  `aqz-KE-bpKQ`, `RcGyVTAoXEU`), and within a frame on the fourth
  (`JGwWNGJdvx8`, cut only at 61.37 s: its next frame, 61.3947, at 10.010 s);
  sample for sample on all four — what `offsetIntoDownload` assumes, and
  what §7.1 had measured on one.
- The file carries the GOP before the padded start — 0.28 to 3.96 s of it
  here — as packets before t = 0 that only the **edit list** hides; ffmpeg
  honours it (these are ffmpeg's decodes). The first frame shown is the first
  at or after the padded start, put at t = 0: **up to a frame early** against
  the sound when the start falls between frames (30 ms of 40 at 61.37 s on a
  25 fps source), never late.
- The frames are the source's own bits (corr 1.000000). The sound at t = 0
  decodes a little differently from the source (corr 0.955–0.9998: AAC
  packets copied from mid-stream) and is the source's from the next packet on
  (1.000000 at 10 s).

**Without `--force-keyframes-at-cuts`** — the exact argv with that one flag
filtered out, so `*60.000-66.000` unpadded and `-c copy` — on `dQw4w9WgXcQ`:
60–66 s, first packet −2.96 s (the keyframe at 57.04), **first frame shown
60.000** (corr 1.000000), sound 60.00000 (corr 1.0), 3.50 MB in 7.2 s against
the re-encode's 2.89 MB in 7.5 s; 61.37 s, first packet −4.36 s, first frame
shown 61.400 at t = 0 (30 ms early), sound 61.37000. **So on our Mac ffmpeg
the flag is not what makes the first frame right — the edit list does that
for a copy too.** What it buys: a file whose first packet is a keyframe at
t = 0, with no SECONDS of pre-roll (3–4 s otherwise, which any player that
ignores edit lists shows); and a start between frames placed within half a
frame, not up to a whole one early. What it does NOT buy is a file free of
edit lists: the exact cut still carries small ones (above — the two-frame
composition delay, the 1024-sample priming, and between frames an empty edit
in whole milliseconds), so how the 2018 demuxer and Chromium treat `elst`
still matters, at the scale of milliseconds rather than seconds. What it
costs: one generation at crf 23. The test pins the first two, and reads the
second through the bundled ffmpeg — on Windows, the 2018 demuxer's reading
of that empty edit.

**Time**, one run each, network-bound (this Mac and connection; not a
benchmark): an exact 6 s cut 4.9–31.8 s (1080p25 7.5–9.6 s over six runs;
1080p60 30.3 and 4.9 s; 1080p23.976 31.8 s; 720p29.97 16.3 s), a padded fast
one 14.9–21.8 s.

**A link to a plain video file cannot be downloaded with the app's argv**
(found building the test; not changed here). yt-dlp's generic extractor gives
a direct link one format with **no vcodec** — measured on a `file://` URL with
`--enable-file-urls`, which takes the same Content-Type branch as http — and
the app's `-f bv*[vcodec!*=av01]+ba/b[vcodec!*=av01]` drops a format whose
vcodec is unknown: `Requested format is not available`. With
`[vcodec!*=?av01]` (the `?` lets an unknown through) the same link selects its
format. An html5 page whose `<source>` names its codecs is no better: yt-dlp
overwrites the parsed vcodec with None (`_parse_html5_media_entries`,
`f.update(formats[0])`), measured as the same error. `format.ts` keeps AV1 out
on purpose (the 2018 build cannot decode it, and an unknown codec could be
AV1), so whether to let an unknown through is a decision, not a fix. The test
therefore hands yt-dlp a format table.

**The test**, `tests/integration/exactCut.int.test.ts` (CLIPS.md §7.7), into
`tests/output/exact-cut/`:

- The fixture is made in the test: 384×64, twelve bars of 32 px, bar b white
  when bit b of the frame's index is set, lossless (libx264 `-qp 0`), 30 s at
  30 and at 60 fps, keyframes every 2 s and nowhere else (`-keyint_min`,
  `-sc_threshold 0`: without them x264 put keyframes at frames 48, 96, 128 …
  at 30 fps and 64, 128, 192 … at 60, measured by the mutations below); and
  an AAC m4a, a 2 kHz-a-second chirp
  restarting every second from a base of 200–600 Hz that names the second
  (five-second cycle), found in the source by FFT correlation within ±2.45 s.
- The download is `downloadMedia` — the app's argv, `--ffmpeg-location` the
  bundled binary — with `--load-info-json` in front: a video-only and an
  audio-only format, as YouTube's extractor gives them, so FFmpegFD runs the
  same two-input `-ss … -i … -ss … -i …` (the link in the argv is ignored with
  a warning). Two legs: the streams as `file:<path>` URLs (a bare path is
  refused: yt-dlp asks urllib for its cookies, "unknown url type"; a
  `file://` URL reaches ffmpeg %-encoded, and on a path with a space — this
  checkout's — failed `ffmpeg exited with code 1`), and the same streams over
  node:http on 127.0.0.1, port 0, with Range.
- Each leg: exact 12.4 s → the first frame is 372 and the first 60 run on
  from it, the sound at file 0 is source 12.4 s within 1 ms, the first video
  packet is at t ≥ 0 and a keyframe; fast 12.4 s → the first frame is
  372 − `offsetIntoDownload`·fps, the clip's in-point by
  `trimToRequestedRange` shows 372, the sound there is 12.4 s; exact 12.41 s →
  373, within half a frame of its place, the sound 12.41 s; exact at 60 fps →
  744. And the fixture itself, both sources: every frame reads back its
  index, and the keyframes are every two seconds (60 frames at 30 fps, 120 at
  60) — the cut checks pass whether or not 12.4 s is a keyframe, so only this
  check sees it.
- **Which binary reads what.** The bundled ffmpeg — the 2018 build on
  Windows — makes the fixture and every cut, and reads back the frame
  indices, the 12.41 s cut's first-frame time (`showinfo`'s pts_time with
  `-copyts`: the demuxer's own reading of the empty edit) and the sound (so
  the audio's priming edit too: ignored, it would be 21.3 ms late against a
  1 ms tolerance). Only the first video packet (t ≥ 0, a keyframe) goes
  through `@ffprobe-installer`'s ffprobe, which is another build everywhere —
  n4.4.1 on this Mac (package 5.0.1), package 5.1.0 on win32-x64 — so in CI
  that one check is a newer demuxer's reading, not the 2018 one's. The
  README names both binaries by their `-version` line. (Until 2026-10-07 the
  first-frame time was ffprobe's too; on the Mac the two agree, 0.0330078
  and 0.033008.)
- **On the Mac** (file leg; the http leg skipped, listen EPERM): exact 12.4 →
  372 … 431, sound 12.40000 s (corr 0.9915), first packet 0 s, a keyframe;
  fast (`*2.400-24.400`) → first frame 72, first packet −0.4 s, in-point 300
  → 372, sound at 10 s 12.40000 (corr 1.0000); exact 12.41 → 373 at file
  0.0330078 s, the 33 ms empty edit (belongs at 0.0233: 9.7 ms late, as on
  YouTube), sound 12.41000; 60 fps → 744, sound 12.40000.
- **How it decides.** yt-dlp is `ensureYtDlp()` with a temp userData
  (FORGE_YTDLP, a managed copy, PATH, or fetched from GitHub against its
  published checksums); the http leg needs the port. Without either, the leg
  is skipped and says why on stderr — **except under CI (`CI` set), where it
  fails with the reason**: this file is the 2018 build's only measurement
  under a section cut. The setup hook allows 600 s, above `ensureYtDlp`'s
  worst case (about 420 s: three 15 s `--version` checks while locating,
  then 60 s for the checksums, 300 s for the binary and 15 s to run it), so a
  slow fetch reaches `need()`'s reason rather than a bare "Hook timed out".
- **Mutations**, in a copy of the tree (`section.ts` restored and `cmp`
  identical after each; each anchor counted to one match): the exact section
  a second late (`stamp(start + 1000)`) — all three exact cases fail, on the
  index (402, 403, 804) and on the sound (13.4 s); the fast section a second
  late — the fast case (102, in-point 402, sound 13.4 s);
  `--force-keyframes-at-cuts` dropped — the first packet at −0.4 s fails, and
  12.41 s lands at file 0 s, 23.3 ms early, past half a frame (the first frame
  is still 372: the edit list, as on YouTube); `offsetIntoDownload` a second
  short — in-point 270 shows 342, sound 11.4 s; scene-cut keyframes let back
  into the fixture — the keyframe check. **Re-run 2026-10-07**, after the
  first-frame time moved to the bundled ffmpeg and the fixture check to both
  sources (same copy-of-the-tree method, every anchor one match, restored
  and `cmp`-identical): the exact section a second late — 402, 403, 804,
  sound 13.4 and 13.41 s; the flag dropped — first packet −0.4 s, and
  `showinfo` puts 12.41 s's first frame at 0 s, 23.3 ms from its place
  against a limit of 17.7; scene-cut keyframes in the 30 fps source alone —
  its check fails (0, 48, 96, 128 …), the other five pass; in the 60 fps
  source alone — its check fails (0, 64, 128, 192 …), the other five pass.
  **The first version of the sound
  check used a chirp the same every second, and it PASSED "a second late"**:
  it found 12.4 s in 13.4 s's identical second. The base frequency now names
  the second.
- **A second suite run on the same checkout breaks the first**: its
  `outputDir` empties `tests/output/exact-cut/`, media included, under a run
  in progress, which then fails with `ffmpeg exited with code 1` (`-loglevel
  quiet`, above). Seen once, with another session's suite in the same minute;
  rerun alone, it passed.

**Unmeasured**:

- **The 2018 Windows build — now measured, 2026-10-07.** CI run
  37571739663 on `d458cb0` ran `exactCut.int.test.ts` on the 2018 build
  (`win32-x64` 4.1.0, `20181217-f22fcd4`), both legs, since under CI it
  fails rather than skips: green. The exact and the fast cut hold there as
  they do on the Mac, and so does §16.13 on Windows. (Listed here because it
  was unmeasured when the section was written; it is the first 2018-build
  run of a yt-dlp section cut.)
- The http leg: the sandbox will not bind a port. Its transport (ffmpeg
  reading over Range) is what YouTube's cuts did above, over https.
- **Whether that leg's ffmpeg sends a Range past byte 0 at all.** The
  fixture's seeks are short — `video30.mp4` is 46,801 bytes with its 12 s
  keyframe at byte 21,731 (within the file's first 32 KB), `video60.mp4`
  89,893 at 41,170, `audio.m4a` 271,910 with 12.39 s at 115,293 — and whether
  ffmpeg's http reader crosses a short gap by reading on or by a new ranged
  request is its short-seek threshold, which could not be measured here. So
  the README records the count of ranged requests and nothing asserts it: a
  server that ignored Range could still pass the leg. CI's first run says
  which; assert it only once that number is known on each platform.
- The Windows yt-dlp (whichever release `ensureYtDlp` fetches in CI) and the
  `file:D:/…` form of the file leg.
- The app's preview — Chromium's `<video>` — on a fast cut's edit list and
  pre-roll, or on an exact cut's small ones (the composition delay, the
  priming, an empty edit).
- A real player that ignores edit lists, on the exact cut. Measured only as
  ffmpeg's `-ignore_editlist 1` on the fixture (above: the first frame at
  0.0667 s, the sound 1024 samples late).
- A VFR source; streams that start at different times in the source; HLS or
  segmented DASH formats (all five videos were plain https streams).
- The exact cut's time at 4K and over long ranges.
- The 29.97 fps talk's picture (a still slide at the start).

## 42. The caption bake's timing — a 40 ms grid, and an export cut at the last caption (2026-10-07)

Found by `tests/integration/clipIt.int.test.ts` (CLIPS.md §3b.8), on the
development Mac with the bundled ffmpeg (4.1.5 package, reporting 4.4). The
test exports a Clip it clip through both caption routes and reads every frame:
the picture names its own source frame, and the bake's pictures are stand-ins
that spell which word is lit, so each caption change is located to the frame.
The bake's plan, list and overlay are the app's (`buildGraphicsSpec` →
`planCaptionBake` → `concatList`, main's `writeCaptionFrame` /
`writeCaptionList`, `captionOverlay` in `buildRenderPlan`); only the canvas
painter is stood in for.

**The bake's pictures start on a 40 ms grid, not on frames.** The concat
input's stream is the first PNG's, read by image2 at its default 25 fps: `25
fps, 25 tbr, 25 tbn` (`-f concat -safe 0 -i captions.txt`, the exact cut's
list). So every picture's start is rounded to the nearest 1/25 s, whatever
`duration` the list gives it; the list's six-decimal durations (`0.033333`)
sum a little short, so a start that falls half-way lands early. `showinfo` on
that list: the starts 0, 0.0333, 0.0667, 0.1 … 0.5 s arrive at ticks 0, 1, 2,
2, 3, 4, 5, 6, 7, 7, 8, 9, 10, 11, 12, 12 (0.5 s → 0.48), 2.3 s → 2.28. After
the overlay's `fps=30`, two of ten words lit a frame EARLY on both cuts — w32
at export frame 14 for 15, w35 at 68 for 69 — the other eight on their frame;
libass, timed by the frame's own pts, put all ten on their frame. Derived, not
measured: a start moves at most 20 ms, so at most one frame early or late at
30 or 60 fps and none at 24 or 25. And an animated look's one-frame pictures
(the kinetic preset's pop) share ticks — three pairs in the first sixteen
above — so one of each pair never reaches the export: the arrival animation
plays resampled to 25 pictures a second. Not fixed here; the test allows the
one frame it is told to allow.

**The bake ends the export at its last caption.** `bakeCaptions` plans the
pictures up to `buildGraphicsSpec`'s `durationFrames` — the last caption
line's end, not the edit's — and the overlay is `shortest=1`, which ends the
OUTPUT when the caption input ends (plan.ts's comment says a short bake can
"neither extend the video nor truncate it"; it truncates it). A 30-frame clip
whose one caption covers frames 0–7 exported 8 frames through the bake (seven
planned, plus the list's repeated last entry); the same plan with
`eof_action=pass` in place of `shortest=1` exported 30. A Clip it run ends on
its last word, so it shows only when a run under a second is stretched to
`MIN_RANGE_MS` — but any edit whose talking stops before its picture does
loses the rest with a styled caption look. The render check's one-word leg
reads libass only until this is fixed (an `it.todo` marks it).

**Unmeasured**: the 2018 Windows build on either (image2's 25 fps default
and the overlay's `shortest` both predate it, so the same is expected; the
test's exact and fast bake legs run there in CI).

## 43. The caption bake covers the edit — §42's truncation, fixed and measured (2026-10-07)

The fix for the second half of §42, chosen by measuring both candidates on the
render. Development Mac, the bundled ffmpeg (4.1.5 package, reporting 4.4).
The render check is `tests/integration/captionBakeLength.int.test.ts`. It uses
the app's path around one stand-in (`buildGraphicsSpec` → `planBakeOf`, the
step `bakeCaptions` takes, which plans `spec.durationFrames` → `concatList`,
main's `writeCaptionFrame` / `writeCaptionList`, `captionOverlay` through
`buildRenderPlan`). Its fixture is a 30-frame clip of flat grey (320×240,
30 fps) captioned in "kinetic", with one word at 0–250 ms, so the caption
covers timeline frames 0–7. The pictures are stand-ins: the band is
transparent except for a white block. Each export is decoded whole
(`-vsync 0`) and read at the block: white means the caption, grey the
picture, black the base canvas where the clip went missing.

**Today's code, reproduced.** The plain case exported **10 of 30** frames,
with the block on frames 0–9: the caption's 8 planned frames, plus the 2 frames
the list's repeated last entry holds. That entry keeps its picture for one
1/25 s tick of its own (`showinfo`: an entry listed at 0.266667 s starts at
0.28 s, and `fps=30` emits two frames from it), which lands on 1 or 2 output
frames at 30 fps depending on where the tick falls. Measured, one caption
`[0, N)` baked over N frames (the old length) under the 30-frame clip, through
the render: N = 5 → 6 frames, 6 → 7, 7 → 8, **8 → 10**, 9 → 10, 10 → 11,
11 → 12. The same single run plus its repeat, through `fps=30` alone with no
overlay: 6, 7, 8, 10, 11, 11, 12 (N = 9 differs, 11 against 10). So §42's 8 of
30 fits a caption of seven planned frames plus one, and this check's 10 of 30
is eight plus two. That §42's clip had seven is derived from this table, not
re-run (its check is another file's). A marked
range of 4–20 exported **6 of 16**. A range of 10–30, which starts after the
last caption, made ffmpeg **exit 0** and write a 0.67 s file that is **audio
only, with no video stream at all**. A range of 2–6 is unaffected, because it
ends inside the caption.

**The two options, each measured on the render** (frames exported / export
frames showing the caption; the plan's `durationFrames` in brackets):

| case | today | (a) bake to the edit's end | (b) `eof_action=pass` |
| --- | --- | --- | --- |
| caption 0–7, clip 30 [30] | 10 / 0–9 | **30 / 0–7** | 30 / 0–9 |
| a 60-frame bake over the 30 [30] | 30 / 0–7 | 30 / 0–7 | 30 / 0–7 |
| range 2–6, ends before the caption does [4] | 4 / 0–3 | 4 / 0–3 | 4 / 0–3 |
| range 4–20, ends after it [16] | 6 / 0–5 | **16 / 0–3** | 16 / 0–5 |
| range 10–30, starts after it [20] | no video stream | **20 / none** | 20 / none |
| no captions [30] | 30 | 30 | 30 |
| 24 fps, caption 0–5, clip 24 [24] | 7 / 0–6 | **24 / 0–5** | 24 / 0–6 |
| 25 fps, caption 0–5, clip 25 [25] | 7 / 0–6 | **25 / 0–5** | 25 / 0–6 |

Option (b) puts `eof_action=pass` in place of `shortest=1` (one match,
asserted before the swap) and leaves the plan as it is.

- **Both give the plan's length in every case.** Only (a) also gives the
  caption's own frames. Under (b) the repeated last entry's tick shows on
  frames that should be bare: the caption stays up **2 frames past its end at
  30 fps and 1 frame at 24 or 25 fps**. Under `shortest=1` that tail had been
  the last frames of a truncated export. Under `eof_action=pass` it falls on
  the picture. Under (a) the closing run is the blank (or a run that reaches
  the edit's end), so the tail falls after the video, where `shortest=1`
  drops it.
- **A longer bake does not extend the video under `shortest=1` or
  `eof_action=pass`**, and `-t` is not what holds it there. With the output
  `-t` raised to 10 s, a 60-frame bake over the 30-frame video still gave 30
  frames with either. That is those two settings, not the overlay in general:
  with NEITHER (the default, `eof_action=repeat`) the same render gave **61 of
  30** frames under `-t 10`, the caption still on 0–7, because the overlay ran
  on to the bake's end. With the plan's own `-t` (1 s) it gave 30, so without
  `shortest=1` only the output `-t` would hold the length. Keep `shortest=1`.
  (Removing `-t` entirely is not a test. A project with no audio has an
  endless `anullsrc`, and the render never stops.)
- **(a) is the smaller change and leaves the graph as it was.** It is one
  expression: `buildGraphicsSpec`'s `durationFrames` is now
  `max(projectDuration(project), every line's end)` instead of the last
  line's end. `bakeCaptions` passes `spec.durationFrames` as before. Nothing
  more is drawn, because the frames after the last line are the blank, which
  is always picture 0. The list gains one run.

**Chosen: (a)**, in `buildGraphicsSpec` rather than in `bakeCaptions`, for
three reasons. A render check can run it, while `bakeCaptions` needs a DOM
canvas. The tier-2 compositor (not routed, kept for a future DOM layer)
composites `durationFrames` frames with `shortest=1` too, so it had the same
truncation and gets the same fix. Measured: `compositeGraphics` with
`durationFrames` 8 over a 1 s, 30-frame grey video wrote **8** frames, and
with 30 it wrote 30. And `tests/tier2.test.ts` had a test,
"runs to the last word, not the whole timeline", that pinned the bug; it now
asserts the edit's end, including a music outro on an audio track. It is the
fifth test found in this project asserting the behaviour it should have
caught.

**The step from spec to plan is shared, so the check runs the app's.** As
first written, the check copied `bakeCaptions`' call,
`planCaptionBake(layers, fps, spec.durationFrames)`, into its own `bake()`.
`bakeCaptions` is the one routed caller and no test runs it (it needs a DOM
canvas, and `stripsRender.test` mocks it to null). So a review mutant that
planned to the last line's end in `bakeCaptions` itself passed every test.
The step is now `planBakeOf(spec)` in `src/shared/captions/bake.ts`: the
caption lines, and their plan over `spec.durationFrames` at `spec.fps`.
`bakeCaptions` and the check both call it. `tests/captionBake.test.ts` tests
it, and also reads `captionBake.ts` to check that its one `planBakeOf` call
takes the `spec` as built and that it calls `planCaptionBake` nowhere.
`clipIt.int` still has its own copy (another agent's file at the time; it can
adopt `planBakeOf`).

**A marked range.** `ExportStrip` bakes the whole `exported` project, and
`buildRenderPlan` runs its graph from 0 to `range.end` on the edit's own clock
and trims the front last. The bake is planned to `projectDuration` (the
`fullFrames` the plan starts from, and never less than `range.end`), so it
always reaches the graph's end, and its frames are the graph's frames. That is
measured, not only argued: range 4–20 shows the caption on export frames 0–3,
which are timeline 4–7. A bake sized to the EXPORT (`range.end -
range.start`) would be right only when no range is marked. Run as a mutant in
the check, it exported 3 of 4, 13 of 16 and 12 of 20.

**An edit that ends off a tick.** Every 30 fps case above ends on a 1/25 s
tick (30 frames is 1.000 s), and so does captionOverlay.int (40 frames at
10 fps is 4.0 s). The check has one case that does not: the same word over a
61-frame clip at 60 fps, 1.0167 s, the caption on frames 0–14. `showinfo` on
its list: the repeated last entry starts at **1.00 s**, rounded DOWN from the
durations' sum. So the bake reaches the video's last frame only because that
entry holds its own 40 ms tick. On this build the export was **61 of 61**
frames, with the block on 0–13. The blank's start of 0.25 s landed on the
0.24 s tick, one frame early, which is inside the check's slack. Under the old
length the case exported 17 of 61.

**Mutations**, each run to a file and restored byte-identical (`cmp`). They
were re-run after `planBakeOf` and the off-tick case went in:
- The old length back in `buildGraphicsSpec`: 5 failures (10 of 30, 6 of 16,
  0 of 20, 17 of 61, and the unit test's 99 for 120).
- `planBakeOf` planning to the last line's end: 6 failures (10 of 30, 6 of 16,
  0 of 20, 17 of 61, the longer bake's 8 not more than 30, and the unit test's
  60 for 120).
- `bakeCaptions` planning for itself with `planCaptionBake(layers, fps,
  <last line's end>)` (the review's mutant), or calling
  `planBakeOf({ ...spec, durationFrames: <last line's end> })`: the source
  check failed on each, and the render checks passed, as expected for a
  function no test runs.
- The bake sized to the export rather than the edit, at the check's `bake()`
  call: there is no range in the bake's own code to mutate. All three range
  cases failed (3 of 4, 13 of 16, 12 of 20), and the un-ranged cases passed.
- Option (b) in place of (a), i.e. the old length plus `eof_action=pass`: the
  lengths passed. The caption showed after its end on timeline frame 9 in the
  plain case and in range 4–20, and on frame 16 at 60 fps.

**Windows (dated, not run).** No new filter or option. The graph is the one
Windows CI already runs (captionOverlay.int: a 40-frame bake over 40 frames),
and `shortest` predates the 2018-12-17 floor. Under (a) the caption input
never ends before the video does. Its repeated last entry starts within 20 ms
of the edit's end, rounded to the nearest 1/25 s, and holds a 40 ms tick, so
on this build it ends at least 20 ms after the video. The EOF that ends the
overlay is therefore the main input's. Three things are dated, not run: what
the 2018 build does at the caption input's own EOF (a short bake under
`shortest=1`, or `eof_action=pass`, which merged in 2016); whether it rounds
and holds that last entry the same way; and whether its `fps` filter flushes
the same frames at EOF. The render check runs in Windows CI on the next push,
including the off-tick 60 fps case, so CI measures the case that depends on
that last tick and not only the tick-aligned ones.

**Still open: §42's 40 ms grid.** Thirty one-frame pictures alternating at
30 fps came out as 31 frames, with frames 2, 8, 14, 20 and 26 wrong: two
entries share a tick and one is dropped, one in six. This fix does not touch
the grid. The check allows one frame at each edge of the caption for it. On
this build the 30 fps caption landed exactly, and the 60 fps one ended one
frame early.

## 44. The caption bake's 40 ms grid — the list on its own clock, scaled in the overlay (2026-10-07)

The fix for the first half of §42, chosen by measuring every candidate on the
render. Development Mac, the bundled ffmpeg (4.1.5 package, reporting 4.4).
The render check is `tests/integration/captionBakeTiming.int.test.ts`. It uses
the app's path around two stand-ins (`buildGraphicsSpec` → `planBakeOf` →
`concatList`, main's `writeCaptionFrame` / `writeCaptionList`,
`captionOverlay` through `buildRenderPlan`). The first stand-in is the spec's
lines: the one real "kinetic" line `buildGraphicsSpec` builds, copied onto the
frames each fixture needs. The second is the painting: each picture is a
band-sized PNG whose white blocks spell its line's number in eight bits, so
every frame of the export says which picture it shows. There are two fixtures.
**one-frame** is a kinetic line per frame for one second, to the edit's last
frame, so bit 0 alternates on every frame. **held** is two seconds of still
lines (the copy without its animation) held 1–7 frames, some abutting and some
with blank gaps, then 7 blank frames. What each frame should show is worked
out from the lines, not from the plan under test. Each export is decoded whole
(`-vsync passthrough`).

**Today's code, reproduced** (frames showing another frame's picture; every
export had the plan's length):

| fixture | 24 | 25 | 29.97 | 30 | 50 | 60 |
| --- | --- | --- | --- | --- | --- | --- |
| one-frame | 0 of 24 | 0 of 25 | 5 of 30 | **5 of 30** | 25 of 50 | 35 of 60 |
| held | 0 of 55 | 0 of 57 | 6 of 67 | 6 of 67 | 27 of 107 | 34 of 127 |

At 30 fps the one-frame wrong frames are 2, 8, 14, 20 and 26, each showing the
NEXT frame's picture, and that frame's own picture never appears. That is
§42's "one in six". At 29.97 it is 3, 9, 15, 21 and 27, each showing the
PREVIOUS frame's picture. At 50 every other picture never appears, and at 60
35 of 60 are wrong. (§42 counted 31 frames for thirty such pictures; through
the render after §43, every export here has the plan's length.) Ten-second
held edits, run through the scratch harness below, gave 0 of 247 wrong at 24
fps, 15 of 307 at 29.97 and 167 of 607 at 60.

**Why, read in the source.** `libavformat/concatdec.c` at the Windows build's
commit (f22fcd4, 2018-12-17) has three relevant lines, and 4.4 has the same
three. Every file is opened with no options:
`avformat_open_input(&cat->avf, file->url, NULL, NULL)`. The stream's time
base is copied from the first file (`copy_stream_props`). Each entry's start
is rescaled into the CURRENT file's time base with `av_rescale_q`, which rounds
to the nearest tick (`delta = av_rescale_q(start_time - file_inpoint,
AV_TIME_BASE_Q, <file's time base>)`). A PNG is read by image2's pipe
demuxer, whose `framerate` defaults to "25" (img2dec.c at f22fcd4). So every
start is rounded to 1/25 s, and nothing the list or the command line says can
reach the PNG reader on the 2018 build. The per-file `option` directive that
could reach it is 0210c8fee2 (2021-08-22), after both builds.

**The candidates, each on both fixtures at every rate** (frames wrong, and
the export's length where it was short). They were measured with a scratch
harness that runs the same path and fixtures, with each candidate patched onto
the argv `buildRenderPlan` built or onto the list. Its "today" row agrees with
the committed check frame for frame, and so does its row for the app's own
fixed path, which is all zeros. 50 fps joined the check afterwards (the table
above).

| candidate | one-frame 24 / 25 / 29.97 / 30 / 60 | held 24 / 25 / 29.97 / 30 / 60 |
| --- | --- | --- |
| today: list in project seconds, `fps=` | 0 / 0 / 5 / 5 / 35 | 0 / 0 / 6 / 6 / 34 |
| (a) `-framerate <fps>` before `-f concat` | ffmpeg exits: "Option framerate not found." | same |
| (a) `-r <fps>` before `-f concat` | 0 / 0 / 0 / 0 / 0 | **26 of 55 / 26 of 57 / 31 of 67 / 31 of 67 / 56 of 127 frames**, 52 / 54 / 64 / 64 / 122 wrong |
| (b) `settb=1/<fps>` before `fps` | 0 / 0 / 5 / 5 / 35 | 0 / 0 / 6 / 6 / 34 |
| (b) `settb=AVTB,setpts=PTS-STARTPTS` before `fps` | 0 / 0 / 5 / 5 / 35 | 0 / 0 / 6 / 6 / 34 |
| (c) `duration 1/30` | concat exits: "Line 2: invalid duration '1/30'" | same |
| (c) nine decimals, `0.033333333` | 0 / 0 / 5 / 5 / 35 | 0 / 0 / 6 / 6 / 34 |
| (d) list on the 1/25 s clock, `-itsscale 25/<fps>` | 11 / 0 / 15 / 15 / 45 | 11 / 0 / 15 / 15 / 49 |
| (d) list on the 1/25 s clock, `setpts=PTS*25/<fps>` | 11 / 0 / 15 / 15 / 45 | 11 / 0 / 15 / 15 / 49 |
| **(d) list on the 1/25 s clock, `settb=AVTB,setpts=PTS*25/<fps>`** | **0 / 0 / 0 / 0 / 0** | **0 / 0 / 0 / 0 / 0** |
| (d) list on the 1/25 s clock, `fps=25,settb=AVTB,setpts=N/(<fps>*TB)` | 0 / 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 / 0 |

- **(a) `-framerate` is fatal.** ffmpeg hands it only to a demuxer with its own
  `framerate` option, and concat has none.
- **(a) `-r` makes every decoded picture ONE frame**, stamped at the next
  1/fps whatever its duration. That is right only when every run is one frame.
  A held caption collapses to one frame, and `shortest=1` then cuts the export
  short (26 of 55 frames).
- **(b) cannot undo the rounding.** By the time any filter sees the pictures,
  two entries already share a tick, and nothing downstream can tell them
  apart.
- **(c) the list cannot say it.** `duration` is `av_parse_time` (concatdec.c
  line 422 at f22fcd4), which takes no fractions. More decimals change
  nothing, because the rounding is to 1/25 s, not to the microsecond.
- **(d) the bake's own clock.** The list gives each FRAME of the bake one 1/25 s
  tick: `duration` is `run.frames / 25`, a multiple of 0.04 that six decimals
  write exactly. So frame N of the bake starts at tick N with nothing to
  round. `showinfo` on a 60-frame list read entries at pts 0, 1, 2 … 60
  (1/25 time base, the 61st the repeated last entry). The overlay scales that
  clock to the project's: `setpts=PTS*25/<fps>` puts frame N at N/fps. It needs
  `settb=AVTB` first. Without it `setpts` computes in 1/25 s units and
  truncates (`D2TS` is an `(int64_t)` cast), which is the "15 of 30" row above.
  `-itsscale` truncates the same way, in ffmpeg.c. After the chain the
  60-frame list gave 61 frames at 30 fps, the 61st (the repeat) at 2.000 s.

**Chosen: (d) with `settb=AVTB,setpts=PTS*25/<fps>`**, the smaller of the two
exact chains. The `N/(fps*TB)` one also needs an `fps=25` first. The change is
one constant (`CONCAT_RATE = 25` in `src/shared/captions/bake.ts`) read by both
sides. `concatList(plan, fileFor)` writes `run.frames / CONCAT_RATE` and no
longer takes a rate, because the list is the same at every rate. The overlay's
chain in `buildRenderPlan` is now
`[N:v]settb=AVTB,setpts=PTS*25/<fps>,fps=<fps>,format=rgba[cap]`. The renderer
paints exactly what it painted before, so the preview, which draws from the
same spec, is untouched. The libass route is untouched.

**Measured after the fix:** the check above at 24, 25, 29.97, 30, 50 and 60
fps, both fixtures: **every frame its own picture, every export the plan's
length**. Ten-second held edits at 24, 29.97 and 60 fps: 0 of 247, 0 of 307,
0 of 607. `clipIt.int`'s bake legs went from w32 and w35 a frame early to
**+0 for all ten words on both the exact and the fast cut**, and the one-word
leg is +0 too. So the bake is now held to its word's own frame there. libass,
which measured +0 as well, keeps its one frame, because its reading is a glyph
threshold. `captionBakeLength.int` keeps every length (30 of 30, 30, 4, 16, 20,
61 of 61, 30). Its 60 fps caption now ends on its frame, with the block on 0–14
(it was 0–13), and its one frame of slack at each edge is gone. That slack
hid a whole-frame shift: with every picture one frame late (mutant below),
the old slack passed 8 of 8 tests.

**The tail.** The repeated last entry now starts at tick T, the edit's end on
the bake's clock, and holds its own one tick. On this build (the Mac's) the
overlay turns that tick into one frame, so the tail lands exactly one frame
past the video's last frame at every rate: measured at 24, 25, 29.97, 30, 50
and 60 fps, at pts T/fps each time. It no longer depends on where a 40 ms tick
happens to fall (§43's off-tick case, 61 frames at 60 fps, used to reach the
end only by that 40 ms). On the 2018 build the tail can be no frames or
several. That is read in the source, not run; see the floor paragraph below.
Either way it falls past the edit, and `shortest=1` drops it, as before.

**The 2018 floor.** Everything in the chain merged long before 2018-12-17, and
all of it is in the f22fcd4 source:
- `settb` is 214c0d420b, 2010-10-11, with `AVTB` in that first commit.
- `setpts` is a532bb390f, 2010-11-02, with `PTS`, `N` and `TB` in it.
- `fps` is 54c5dd89e3, 2012-05-18.
- The list uses only `file` and `duration`, from the keywords concatdec.c
  parses at f22fcd4: duration, exact_stream_id, ffconcat, file,
  file_packet_metadata, inpoint, outpoint and stream.

One behaviour differs between the builds, read in the source and not run:
- **`setpts` and `settb` became `activate` filters after the floor**:
  2a546fb7d5 (2019-10-02) and 7df808ea84 (2019-10-23). On the 2018 build both
  are `filter_frame` filters. The end-of-stream time on their output is
  `guess_status_pts`: the input link's last timestamp, rescaled by time base
  only. So on Windows `setpts` passes the END on unscaled, at (T+1)/25 s rather
  than (T+1)/fps. At 24 fps that is before the last picture once T > 24. The
  4.4 build runs the EOF time through the expression too.
- **Why that cannot move a frame of the edit.** `vf_fps.c` at f22fcd4 reads the
  input's status only while it holds fewer than two frames
  (`if (s->frames_count < 2) { ... ff_inlink_acknowledge_status ... }`). It
  holds the last run and the repeat until it has written the last run out to
  the repeat's time, T. So frames 0 to T−1 are written before the EOF time is
  seen. That time decides only how many copies of the repeat follow, past the
  edit. `fps` converts it to output frames with its default rounding, to the
  nearest (`update_eof_pts`, `round=near`, `eof_action=round`), and writes
  copies while its next frame is before it. That gives round((T+1)·fps/25) − T
  copies, or none when that is not positive. So the count is none at 24 fps
  once T ≥ 12 (and one copy below that; the EOF is before the repeat's own
  start only once T > 24, but the rounding drops the copy sooner). It is one
  at 25 fps, as on this build, and more than one at 30 and 60 (about T/5 + 1
  and 1.4T + 2). The overlay never reads that time
  anyway: `framesync_inject_status` (framesync.c at f22fcd4) replaces it with
  the last frame's time plus one tick.
- **Emulated here.** The caption stream was cut to exactly the edit's frames
  (`trim=end_frame=T` after `fps`), which is what the 2018 build's `fps` emits
  at 24 fps once T ≥ 12 (every edit here is longer). Result: 0 wrong frames and the plan's length at every rate, on
  both fixtures, and on the ten-second edits.

**Dated, not run:** the 2018 build itself. `captionBakeTiming.int`
(including 24 fps, where that EOF arrives earliest), the tightened
`captionBakeLength.int` (with its off-tick 60 fps case) and `clipIt.int`'s bake
at +0 all run in Windows CI on the next push.
`tests/oldestFfmpeg.test.ts` has the bake as a shape. At its one site it
asserts the filters and their order, with the expressions left out: a `settb=`
step, then exactly one `setpts=` step, then `fps=30`. It also asserts the
overlay's `shortest=1`, and that nothing comes before `-f concat`. Its first
version pinned `settb=AVTB,setpts=PTS*25/30`. That form would have rejected the
other exact chain in the table, and it failed a harmless one-microsecond
mutant (below). Whether a chain puts each picture on its frame is left to
`captionBakeTiming.int`, which caught every real mutant on its own.

**Mutations**, each run to a file and restored byte-identical (`cmp`, all ten
changed files). Every run below used the ten-case timing check from before 50
fps joined it, except the fix-reverted re-run, the first with all twelve
cases. The counts are of that check, and the shape test is as first written,
with its expressions pinned. Its relaxed form was mutation-checked afterwards
(after this list).
- **The fix reverted** (bake.ts and plan.ts as HEAD, the tests' calls back to
  the old signature): 11 failures, run before 50 fps joined the check. They
  are the six 29.97/30/60 timing cases (30 fps: frames 2, 8, 14, 20, 26), the
  off-tick 60 fps edge (frame 14 grey), `clipIt.int` exact and fast (w32 at 14
  for 15, w35 at 68 for 69, now outside the bake's 0), the list unit test (25
  ticks for a 30-frame run) and the shape's order check. Re-run on the timing
  check once 50 fps was in it: 8 failures, the two 50 fps cases among them.
- **`settb=AVTB` removed**: 15 failures, including 24 fps (11 of 24 wrong) and
  captionBakeLength's 30 fps cases (frame 7 grey, and 60 of 61 frames at 60).
- **The scale removed** (list on ticks, chain back to `fps=` only): 15
  failures, with every caption held past its end.
- **`CONCAT_RATE` 30** (both sides move together): 15 failures. The list unit
  test fails, because it checks against the demuxer's 25 rather than the
  constant. So do all ten timing cases of the time, 24 and 25 fps included.
- **The list in seconds at 30 fps** under the new chain (scaled twice): 19
  failures, with exports cut short (26 of 30, 107 of 127).
- **Every picture one frame late** (`+1/(fps*TB)` on the setpts): 17
  failures. A first try, `(PTS+1)`, moved each picture by one MICROSECOND
  after `settb=AVTB`. It passed every render check, as it should. Only the
  shape's order check failed, in its pinned form. That is why the check was
  relaxed.

**The relaxed shape check, mutation-checked** (`oldestFfmpeg.test.ts` alone,
each run to a file, then restored byte-identical with `cmp`):
- These fail it, and each is a real bug:
  - the fix reverted, which leaves no `setpts`;
  - `settb=AVTB` removed;
  - the scale removed (`fps=` only);
  - `setpts` before `settb`, failed on order. On the render this is
    `captionBakeTiming.int`'s 10 of 13 failing, at every rate but 25, where
    the scale is 1;
  - the scale applied twice, as a second `setpts=PTS*25/<fps>`. This one
    fails `captionBakeTiming.int` too, 10 of 13. The "once" would also reject
    a harmless no-op `setpts=PTS` added beside the scale. That is the one
    place the check is stricter than the render.
- These pass it:
  - the other exact chain, `fps=25,settb=AVTB,setpts=N/(<fps>*TB)`.
    `captionBakeTiming.int` passes it too, 13 of 13, so the committed check
    agrees with the harness's row above;
  - the one-microsecond `(PTS+1)*25/<fps>`;
  - `CONCAT_RATE` 30. The shape check no longer catches this one, but the
    list unit test still does (1 of 21 failing). So did all ten timing
    cases, in the `CONCAT_RATE` 30 run in the list above.

**Still open:** CLIPS.md (§3b, near line 1111) still describes the bake's
w32 and w35 as −1. That is another agent's file, so it is left for them.

## 45. A held key lands on its own frame — the half-frame boundary (2026-10-07)

Measured for `docs/CLIPS.md` §3.2 on the development Mac's bundled ffmpeg
(the 4.1.5 package, reporting 4.4), through the real `buildRenderPlan`. The
render check is the new block in `tests/integration/keyframes.int.test.ts`
(artefacts and every frame's mean in `tests/output/held-keys/`): a white
64×48 still over the black canvas, opacity keyed `[{0, 0, hold}, {K, 1}]`,
12 frames, decoded whole (`-vsync passthrough`, grey).

**Today's code, reproduced.** Each boundary was `lt(t, (frame/fps).toFixed(4))`.
The first lit frame of each export:

| fps | key 4 | key 5 | key 8 |
|---|---|---|---|
| 24 | **5** | 5 | 8 |
| 25 | 4 | 5 | 8 |
| 30 | 4 | **6** | **9** |

The rounding is UP that makes a key late, so which frames it hits depends on
the rate, counted over frames 1 to fps: at 30 fps every frame ≡ 2 (mod 3)
(5/30 = 0.16666… written 0.1667), at 24 and 60 fps every frame ≡ 1 (mod 3)
(4/24 is the same 0.16666…), at 25 and 50 none. The plan named only the
30 fps family; the 24 fps row at frame 4 is new, and is in the check.

**The fix.** A picture's segment ends half a frame before its key,
`lt(t, (start + (frame − 0.5)/fps).toFixed(6))`, in `keyframeExpression`
(`src/shared/render/keyframes.ts`), the opening boundary included. Frame
f − 1 is half a frame under it and frame f half a frame over, at any rate.
After it, all nine rows light on their key, and the frame before stays at 0
(mean 0.0 before, 253.0 at the key, at every rate).

- **The eased control.** The same check renders a linear 0 → 0.5 → 1 rise
  over frames 0–8 and a smooth fall to 0 at 11, at 30 fps, and holds every
  frame to `valueAt` within 0.05. Means before the fix: 0, 24, 50, 76, 100,
  126, 168, 210, **252**, 187, 65, 0; after: the same but **253** at frame 8.
  Frame 8 is the key on a frame ≡ 2 (mod 3): the old boundary (0.2667) still
  put it in the 5 → 8 segment, whose start is written 0.1667, so p was
  0.99967 and alpha 254.96 rather than 255. Every other frame is unchanged,
  as the plan said: where a segment does not hold, both sides give the key's
  own value at the key.
- **Still in four places: a segment's start and span.** Inside a segment, `p`
  divides by `span.toFixed(4)` from `t0.toFixed(4)`. At 60 fps the frame
  at a key at 8 (start 0.1333 for 0.13333…) evaluates 0.99933 for 1, a
  fifth of one alpha level. Left; `tests/keyframes.test.ts` holds the
  preview and the expression to 0.005 at every frame and says why.
- **The sound keeps the key's own instant.** The volume envelope compiles
  through the same function, but `volume`'s `t` runs between video frames:
  it evaluates once per audio frame, at that frame's start. Measured with a
  scratch render through the plan (a 440 Hz tone at half scale under a grey
  still, the envelope held 0 → 1, first decoded sample over 0.05), at 24, 25,
  30 and 60 fps with keys at 4, 5, 8 and 20: every step lands on a multiple
  of 2048 samples, the first at or after the key, 2.0 to 37.3 ms after it
  (30 fps key 4: key at sample 6400, sound at 8192). On the half frame,
  three of the sixteen came in BEFORE their key: 30 fps keys 4 and 8 at
  −5.33 and −10.67 ms, 60 fps key 8 at −5.33 ms. So `ExpressionOptions`
  gained `boundary: 'frame' | 'instant'`; the envelope passes `'instant'`,
  which writes exactly the old `time(frame).toFixed(4)`, and its sixteen
  measurements came back identical to today's, expressions included.
  That scratch measurement was deleted, and review found the choice guarded
  only by a unit test reading the expression: dropping `'instant'` passed
  every rendered volume check (audioSurface, split, audioFade,
  volumeEnvelope). So `tests/integration/volumeEnvelope.int.test.ts` now
  renders it — a tone on a1, held 0 → 1 at 30 fps keys 4 and 8, decoded as
  48 kHz mono, the first sample over a quarter of peak at or after the key
  and under 2048 samples past it: key 4 at sample 8192 for 6400
  (+37.33 ms), key 8 at 14336 for 12800 (+32.00 ms). The loudest sample
  before the step is 7% of peak (AAC's pre-echo). The 2048 is the wav
  demuxer's packet, 4096 bytes of 16-bit mono: `MAX_SIZE` in
  `libavformat/wavdec.c` at f22fcd4 (:622, :700), the `max_size` option's
  default at n4.4 — read at both, run on the Mac; Windows CI runs the check.
- **The text pins.** `tests/keyframes.test.ts` asserted
  `toContain('2.0000)')` for "the last segment ends at t=2"; that anchor also
  matched the last key's VALUE, `,2.0000)`, and still passed with the fix in.
  It is now a step check: for a held key on every frame from 1 to 2 × fps at
  24, 25, 30, 50 and 60 fps, the frame before evaluates the old value and the
  frame at it the new, with `t` formed as ffmpeg forms it (`n × (1/fps)`).
  "Agrees with valueAt" sampled every third frame from 0 — at 30 fps exactly
  the frames ≡ 0 (mod 3), never the late ones; it now takes every frame at
  24, 25, 30 and 60 fps, with keys at 4, 5 and 8 among them.
  `tests/maskKeyframes.test.ts` pinned `if(lt(T,0.0000)`; it now asserts `T`
  is the variable, and the clip's own time is left to
  `maskKeyframes.int`'s rendered "runs on the clip's own time".
- **Mutations** (each run to a file, restored byte-identical with `cmp`, each
  anchor counted to one match):
  - the boundary back to `(frame/fps).toFixed(4)`: 7 failures — the render
    check's 30 fps key 5 (first lit **6**), key 8 (**9**) and 24 fps key 4
    (**5**); the step check (24 fps, frame 1), "agrees with valueAt" (24 fps
    frame 4), the instant test's picture half, and the plan test's opacity;
  - the envelope's `boundary: 'instant'` dropped: the plan test fails (the
    envelope a quarter frame before its key reads 1, not 0), and so do both
    held-volume renders in `volumeEnvelope.int` — key 4 in at 6144
    (−5.33 ms), key 8 at 12288 (−10.67 ms), before their keys.
- **The 2018 build.** Nothing new is emitted: `lt`, `if` and decimal
  constants, the same eval as before. The render check runs in Windows CI on
  the next push.

## 46. Zoom keys on footage — zoompan meets one frame per frame, at the project rate (2026-10-07)

Measured for `docs/CLIPS.md` §3.4 on the development Mac's bundled ffmpeg
(4.1.5 package, reporting 4.4), through the real `buildRenderPlan`. The render
check is `tests/integration/zoomVideo.int.test.ts` (artefacts, frames 0 / mid
/ last of each export as PNGs and a README in `tests/output/zoom-video/`).
Fixtures: 320×180, each frame's own index drawn as ten 16 px bars across the
middle half (`geq` on `N`), grey round them. **60 fps for 3 s** and **29.97
fps (30000/1001) for 20 s**, each H.264 with a 440 Hz AAC track, and a
moment's drawn frames (numbered PNGs from 0, 30 fps, 2 s, `MediaAsset.frames`).
A 30 fps project, the clip from 0 for the whole source, zoom keyed
1 → 1.5 linearly over the clip. Each export is held to the same clip exported
WITHOUT keys: frame count, the streams' start and duration (@ffprobe-installer's
ffprobe), the source index each frame shows (read through the zoom), and
frames 0 / mid / last against the unzoomed frame put through zoompan's own
window (below).

**Today's code, reproduced** (`d=${clip.duration}`): every export had the
plan's length and the unzoomed clip's stream times, and every one showed
source frame **0** from its first frame to its last — 60 fps frame 1 showed 0
for 2, 29.97 frame 1 showed 0 for 1, and the moment's frames froze the same
way (it is the same filter, and the Keys tab offers Zoom on any clip with an
asset). Frames mid / last against the unzoomed: 127.5 / 127.5 mean levels
(60 fps), 127.4 / 127.5 (29.97), in the check's first version (a centred
window; the modelled one is below).

**What zoompan does, read at the Windows build's commit** (`f22fcd4483`,
`libavfilter/vf_zoompan.c`, fetched from GitHub; the plan's line numbers
agree): the output time base is `av_inv_q(s->framerate)` (:133); each frame
it writes is stamped `pts = s->frame_count` and the count incremented
(:158, :225–226), whatever the input's time; `on` is
`outlink->frame_count_in` (:170, :278); `d` is evaluated once per input
frame into `nb_frames` (:300), the frames written from it; and at the end
`ff_outlink_set_status(outlink, status, pts)` (:310) forwards the input's EOF
pts in the INPUT's time base. The chain alone on the fixtures (`-vf`, no
plan), frames and seconds out:

| chain | 60 fps, 3 s (180 frames) | 29.97 fps, 20 s (600 frames, 20.02 s) |
|---|---|---|
| `zoompan=…:d=1:…:fps=30` | 180 over 6.000 s — **half speed** | 600 over 20.000 s |
| `fps=30,zoompan=…` | 90 over 3.000 s | 601 over 20.033 s |
| `zoompan=…,fps=30` (the plan's trailing `fps=`) | **46,080 over 1,536 s** | **600,600 over 20,020 s** |
| `fps=30,zoompan=…,fps=30` | 90 over 3.000 s | 601 over 20.033 s |

The third row is the EOF pts: 3 s in the mp4's 1/15360 time base is 46,080,
read as 1/30 s, and the trailing `fps=` fills to it (the plan's 30,720 over
1,024 s is the same 512× for a 2 s source). In the export none of these
lengths survives: the clip's stream is gated by the overlay
(`enable=between(t,…)`, `eof_action=pass`) and the canvas decides the length,
so frame counts and stream times match the unzoomed export under every form
below. What the forms change is WHICH source frame is on screen.

**The fix.** For an input that brings its own frames (`asset.kind ===
'video'`, or `asset.frames`), `zoomKeyframeFilter` emits
`fps=${fps},zoompan=…:d=1:…:fps=${fps}`; a photograph keeps `d=<length>`
(`src/shared/render/plan.ts`, the new `moving` argument at the one call site).
After it, all three exports: every frame shows the unzoomed export's source
frame (60 fps: 2k at frame k; 29.97: k, then k − 1 from frame 500, where
`fps=` repeats 499), the plan's length, video and audio from 0 for 3 / 20 s
as unzoomed, and frames 0 / mid / last against the unzoomed through zoompan's
window: 0.01 / 0.49 / 0.40 (60 fps), 0.07 / 0.55 / 0.27 (29.97), 0.05 / 0.27
/ 0.30 (moment), in mean levels; one bar of another index is 22 at 1× and 33
at 1.5×, so the check's bar is 3.

- **zoompan's window is not the centred one.** `w = in->width * (1.0 /
  zoom)` truncates, x is clipped and truncated, then `x &= ~((1 <<
  log2_chroma_w) - 1)` (:176, :183, the same for y at :189) rounds it DOWN to
  the chroma grid. On yuv420p footage at 1.5× that is x = 52 for a centred
  53.3, and the bars landed 2–3 px right of a centred model (first check's
  last frame: 18.3 levels off; edges at 42 … 283 for a predicted 40 … 280).
  Modelled, it is 0.40. The moment's PNGs arrive as RGB, and zoompan's format
  list (the same at f22fcd4 and n4.4) has planar RGB with no grid: there the
  centred x fitted (0.30, against 7.87 with the grid). Which format a build
  negotiates is not read, so the check takes whichever grid fits and the
  README says which.
- **A freeze frame** (`Clip.hold`) with zoom keys on the 60 fps fixture,
  scratch render through the plan: 60 frames, the first bar edge moving
  80 → 48 over 50 frames as the zoom predicts. The hold's `tpad` runs at the
  source rate; the leading `fps=` brings it to 30.
- **Mutations** (each run to a file, restored byte-identical with `cmp`,
  each anchor counted to one):
  - `d` back to the clip's length for footage: 4 failures — all three
    exports frozen on source frame 0 from frame 1, and the floor test's
    `d=1`;
  - the leading `fps=` dropped (`d=1` alone): 3 failures — 60 fps frame 1
    shows 1 for 2 (**half speed**), 29.97 frame **500** shows 500 for 499
    (ahead of its sound from there), and the floor test's order; the
    moment's 30 fps frames PASS, which is why a same-rate fixture is never
    the only one;
  - the predicate back to `asset.kind === 'video'`: the moment fails alone
    (frozen, 0 for 1).
- **The floor.** `tests/oldestFfmpeg.test.ts` has the shape ("zoom keys on a
  video clip, at speed 1") in `SHAPES`, scanned by the blocklist, and asserts
  at its one zoompan an `fps=30` before it and `d=1` on it — membership and
  order, not the expression. zoompan merged in 2013 and fps in 2012; the
  restamping above is the f22fcd4 source. **Dated, not run:** the render check
  runs in Windows CI on the next push, and is the 2018 measurement.
- **Not covered.** A clip at another speed already had `setpts,fps=` in front
  of the zoom; the leading `fps=` is then a second one at the same rate.
  `motionFilter`'s camera moves still use `d=<length>`, and are offered on
  photographs only (`canMoveCamera`).

## 47. The graph goes in a file — `-filter_complex_script`, and the limit a timeline of cuts meets today (2026-10-07)

For `docs/CLIPS.md` §3.7. Development Mac, the bundled ffmpeg (4.1.5 package,
reporting 4.4); the 2018 build read in its source and left to Windows CI.

**The limit.** Windows' `CreateProcess` takes a command line of at most
32,767 characters, and `buildRenderPlan` put the whole filtergraph in one
argument. Lengths through the real plan, a 1080×1920 30 fps export of one
talk (`C:\Users\someone\Videos\Podcast episode 41 (full).mp4`), counted as
Windows would build the line (each argument plus a space, quotes round any
with a space, the installed `ffmpeg.exe` path first;
`tests/fixtures/longGraph.ts`). Each piece is 75 frames; how far apart the
pieces start in the source changes the `-ss` digits on the inputs, so the
lines depend on it a little (the graph does not):

| pieces of the talk on V1 | source frames apart | graph | command line today | with the graph in a file |
|---|---|---|---|---|
| 54 | 750 | 27,450 | 32,453 | 5,066 |
| **55** | 750 | 27,962 | **33,052** | 5,153 |
| 72 | 750 | 36,666 | 43,235 | 6,632 |
| 360 | 150 | 188,930 | 220,378 | 31,511 |
| **380** | 142 | 199,530 | 232,703 | **33,236** |

The first three are the unit test's spacing (`tests/graphFile.test.ts`, 25 s
apart); 360 and 380 are spread evenly over the 30-minute talk (54,000 ÷
pieces, rounded down), since 750 apart would run past its end. At 750, 360
pieces are 220,555 / 31,688 and 380 are 232,895 / 33,428; spread evenly,
the first count past the limit is 375 (32,805). Re-measured in review.

Each piece is an input and a chain: about 512 characters of graph and 87 of
inputs (`-ss … -t … -i <path>`) at this path. So **an export of 55 pieces
of one talk cannot start on Windows today** — not only the plan's followed
clip: any timeline of cuts, as transcript cutting and Clip it make. On the
Mac (ARG_MAX about a megabyte) every row runs. **Measured in Windows CI the
same day** (run 37668502747): the 72-cut command line was refused with
`spawn ENAMETOOLONG`, errno -4064, thrown by `spawn` itself before any
promise exists — which is why the first version of the check, catching only
a rejection, went red there — while the script route rendered. With the graph in a file the
ceiling moves to about 370 pieces at this path length, where the inputs
alone reach the limit; one input per asset rather than per clip would lift
that, and is not built.

**The plan's 360-cut followed clip cannot render at all, on either build** —
measured in §48. Its graph would be long, but it is refused by ffmpeg's
expression parser long before its length matters, so the render check here
is a timeline of cuts, the graph that reaches the limit today.

**The option.** `-filter_complex_script <file>` is ffmpeg 2.0 (2013,
Changelog). At the Windows build's commit `f22fcd4483`
(`fftools/ffmpeg_opt.c`, fetched from GitHub): the option table has it
(:3478), and `opt_filter_complex_script` (:3109) reads the file whole with
`read_file` (:1569: `avio_open`, a NUL appended) into the same `graph_desc`
that `opt_filter_complex` fills from its argument (`av_strdup`), with the
same `input_stream_potentially_available = 1`. So the graph is parsed exactly
as the argument was. The path is an option value opened by `avio_open`,
whose protocol lookup treats a drive letter as a file path, not text inside
the graph, so neither the drive-letter colon nor the escaping table applies.
Measured on the Mac: a script under a folder named `Jürgen's tmp; [x]=y`
(non-ASCII, a quote and every graph metacharacter) renders; a trailing
newline in the script renders; a missing script fails before any input
opens, "Error opening file …". The newer spelling of the same thing,
`-/filter_complex <file>`, is 7.0 (2024) and is never emitted.

**The fix.** `src/shared/render/graphFile.ts`: `withGraphFile(args, file)`
swaps the one `-filter_complex <graph>` pair for `-filter_complex_script
<file>`, counted with `filter` (it throws on none or two), keeping every
other argument in order; `filterGraphOf(args)` returns the graph;
`commandLine(binary, args, platform)` quotes an argv for pasting.
`buildRenderPlan` is unchanged and still emits `-filter_complex`, so the test
files that read it need nothing: at HEAD 19 files under `tests/` name
`-filter_complex` (the plan said 22; counted, not assumed), 14 of them in the
exact `args.indexOf('-filter_complex')` form, and the two this change edits
(`maskKeyframes.test.ts` for §45, `oldestFfmpeg.test.ts` for §46 and here)
are not edited at the read. `src/main/render/renderJob.ts` writes
the graph (UTF-8, `graph-<uuid>.txt`, synchronously, because the queue needs
its handle at once) to `RenderOptions.tempDir` — `userData/tmp`, beside the
captions' `.ass`, set in `ipc.ts`; the system temp folder otherwise — and
spawns the swapped argv. A finished or cancelled export removes the script.
**A failed one keeps it** and logs the pasteable command, with the script's
path where the graph was (`console.error`, `[forge] export failed — its
graph is in …`); before this nothing reported the command at all, though
`run.ts` says the argv is complete so that it can be pasted.

- **A failed export keeps its captions too.** Review found the kept command
  could not run as logged: for an export with libass captions the graph
  names `captions-<uuid>.ass` in `subtitles=`, and the queue listener in
  `ipc.ts` removed that file on every finish, failed included. It now asks
  `releasesTemporaries(status)` (`renderJob.ts`): done or cancelled, the
  `.ass` goes; failed, it stays beside the script. And what failed exports
  keep no longer piles up: `registerIpc` starts `sweepTemporaries` on
  `userData/tmp` at launch, which removes `graph-<uuid>.txt` and
  `captions-<uuid>.ass` older than a week and nothing else (the folder is
  shared with `graphics/tier2.ts`'s base pass). The baked-caption route's
  concat list lives in `caption-bake/` and is replaced by the next bake;
  that is unchanged. *(2026-12-17: no longer. Each export has its own folder,
  `caption-bake/<export id>/`, its pictures and its list, removed when the
  export ends in any way, at the next export for one stopped while it was
  prepared, and at launch after a week (`src/main/render/exportPrep.ts`,
  `captionBakeDir` in `src/main/captions.ts`); render:start takes only the
  list main wrote for that id. A failed export still keeps its script and
  its `.ass` for a week, no longer its caption pictures. Tested in
  `tests/exportPrep.test.ts`, also on Windows CI, and in the seven caption
  render checks.)* Tested in `tests/graphFile.test.ts`; the one line in
  `ipc.ts` that calls the predicate is not (nothing here drives
  `registerIpc`).

**Measured after it.** `tests/integration/longGraph.int.test.ts` (into
`tests/output/long-graph/`): a 30 s source whose frames carry their index as
ten bars, cut into 72 pieces of 3 frames, 12 source frames apart, with AAC.
The plan's graph is **35,107** characters and its line **41,894** here. Run
through `startRender` itself (the export job, its temporaries in the check's
folder): 216 frames, every one the source frame its piece should show, and no
script left behind. The same plan spawned with the graph on the line: on the
Mac it renders, and **all 216 decoded frames are identical** to the script
route's (the md5 of each frame's luma plane, decoded to grey — not the
files); on Windows the check asserts it is refused (the Windows run is the
measurement; the error it records is not known here). Rendered in 2.2 s.

- **Today's code against the new checks.** With `renderJob.ts` as at HEAD:
  the export-job unit tests fail (the graph on the command line, no script
  kept on failure). `longGraph.int` as first written PASSED on the Mac — its
  "no script left behind" is empty whether a script was removed or never
  written. Review added a read of the folder the moment `startRender` hands
  back the job (the script is written synchronously, before the spawn):
  exactly one `graph-<uuid>.txt`, holding the plan's graph. Against HEAD's
  `renderJob.ts` that now fails on the Mac ("expected [] to have a length
  of 1"). It still cannot see the spawn itself — the swap skipped, or the
  spawn handed `plan.args`, both still write the file and render here — so
  that half remains Windows CI's to measure.
- **Mutations** (each run to a file, restored byte-identical with `cmp`, each
  anchor counted to one):
  - the swap skipped (`withGraphFile` returns the argv): 5 unit failures —
    the pair test, the 72-cut test (43,235 not under 30,000), all three
    export-job tests — and the floor test's spawned-argv scan;
  - the spawn given `plan.args` (the file still written): the three export-job
    tests;
  - the script removed on failure too: "keeps the script when the export
    fails";
  - the count replaced by `indexOf`: "refuses an argv with no graph, or with
    two";
  - the option spelled `-/filter_complex`: the floor test, at its count of
    `-filter_complex_script` (0), one line BEFORE its "no `-/` option"
    check — so that check had never failed on its own. Review ran it alone:
    the script pair kept and a `-/filter_complex` added beside it fails the
    floor test at exactly that line ("-/option is ffmpeg 7.0: expected
    [ '-/filter_complex' ] to deeply equal []"), 1 failure;
  - `releasesTemporaries` true for `failed`: its test fails; the sweep
    without its age check, or without its name check: the sweep test fails
    (four removed for two).
  `longGraph.int` passes the first two on the Mac (the file is still
  written), and under them it fails on Windows, which is why it runs there.
- **The floor.** `tests/oldestFfmpeg.test.ts` now spawns every shape through
  `withGraphFile`: one `-filter_complex_script`, no `-filter_complex`, no
  `-/` option, and the script's text is the graph the blocklist scanned.
  **Dated, not run:** the 2018 build reading the script, which
  `longGraph.int` measures in Windows CI on the next push.
- **The refusal in words (2026-12-17, Round 2 item 2.5).** Still no length
  is checked beforehand, and one input per media file is still not built
  (Round 9 of `docs/POLISH.md`; *2026-12-21: Round 9 did not take it on*). When the system refuses to start the line
  (Windows' ENAMETOOLONG, POSIX's E2BIG, on the error or its cause), the
  export reads "This edit has too many pieces for Windows to export in one
  go. Export it in parts, using Mark in and Mark out." (`exportFailure`,
  `tooLongToStart`, `src/shared/errorText.ts`), and the failure's log line
  says its command line is longer than this system starts instead of
  carrying the command. The spawn error's cause keeps only `{ code }`:
  Node's error carries `spawnargs`, the whole argv. Unit-tested in
  `tests/exportFailure.test.ts`; `longGraph.int` still asserts the refusal's
  code on Windows. A real edit of about 400 cuts was not run there.
- **The output is a temporary (2026-12-17, Round 2 item 2.3).** ffmpeg no
  longer writes the chosen file: it writes `<chosen name>.<8 hex>.part`
  beside it (`partialOutputPath`, `renderJob.ts`), and the file is moved
  over the chosen name only when ffmpeg ended well (`keepRender`; on
  Windows, when the chosen file is held, kept as "Name (new).ext"). So `-y`,
  and `run.ts`'s `discard` on a cancel or a failure, meet only the
  temporary. The odd extension is safe because the plan always names the
  muxer with `-f`: measured by the builders, the `.part` name writes a valid
  file for libx264, libx265 and prores_ks in mp4 and mov, faststart
  included. No temporary for a file name of 242 characters or more (its own
  name would pass 255), nor on Windows for a path past 259 characters (the
  2018 build's limit): those write straight to the chosen name, as before.
  Tested in `tests/renderJobKeep.test.ts` and `tests/integration/queue.int.test.ts`
  (a cancel and a failure over an existing file leave it byte for byte; on
  Windows a file held open by a hidden PowerShell process is not replaced
  and the export lands as `Final (new).mp4`), green on both runners.

## 48. A keyed track of about 93 keys is refused — ffmpeg's expression parser stops at 100 levels (2026-10-07)

Found by §47's first render check, which put the plan's 360-cut followed clip
(360 held keys and 180 eased, as zoom keys on one clip) through the script
route: ffmpeg refused the graph, "Missing ')' or too many args in 'if(lt(…'",
"Failed to configure output pad on Parsed_zoompan". The same on the command
line.

**Why, read at both builds** (`libavutil/eval.c`, f22fcd4 and n4.4, fetched
from GitHub): `av_expr_parse` starts the parser with `p.stack_index=100`
(:700 at f22fcd4, :706 at n4.4), and `parse_expr` refuses when it reaches 0
(`//protect against stack overflows`, :614–616). `keyframeExpression`
compiles a track as nested `if(lt(t,…),segment,if(…))`, so every key is one
more level; and since `parse_primary` ignores what the nested `parse_expr`
returns for any function's second and third arguments (:410, :414), the
refusal surfaces as "Missing ')'". Same code at both, so the same on Windows
(read, not run).

**Measured through the plan**, a 64×36 still, keys one frame apart,
alternating values, bisected:

| track | held keys | eased (`smooth`) keys |
|---|---|---|
| zoom | renders with 97, refused at 98 | 92 / 93 |
| rotation | 98 / 99 | 93 / 94 |
| opacity | 97 / 98 | 92 / 93 |

So **today an export fails outright when one keyed track has more than about
92 keys**, and the plan's followed crop (`CLIPS.md` §4.6–4.7: a crop
`keyframeExpression` of 180 keys for ten minutes, 540 for a 30-minute talk)
cannot render on either build in that shape, whatever its length.

**A shape that parses, measured (not built):** a flat sum of steps.
`parse_subexpr` reads `+` and `-` in a loop, not by recursion, so depth does
not grow with terms. A zoom of 540 held cuts written as
`1+(0.50000)*gte(on,2)+(-0.25000)*gte(on,4)+…` (12,205 characters, through
`-filter_complex_script`, on the Mac) rendered 1080 frames with the edge of a
still at 40 / 21 / 30 px exactly where zoom 1 / 1.5 / 1.25 put it, frame 0
to 1079. An eased segment is the same kind of term, `Δ × shape(clamp((t −
t₀)/span, 0, 1))`, which is 0 before its segment and Δ after it; not run.
This is the reframe's prerequisite, and a fix for today's >92-key tracks.

## 49. Portrait phone media — the decoder turns a clip by its matrix, never a JPEG by its EXIF (2026-10-08)

For `docs/CLIPS.md` §3.1 (`BETA.md` R5). Development Mac, the bundled ffmpeg
(4.1.5 package, reporting 4.4) and `@ffprobe-installer`'s ffprobe (n4.4.1,
package 5.0.1); the 2018 Windows build read in its source at `f22fcd4483`
(fetched from GitHub) and left to Windows CI, whose ffprobe is another build
again (package 5.1.0, `20230213-2296078`).

**A clip with a display matrix.** A 640×360 H.264 clip remuxed with
`-c copy -metadata:s:v:0 rotate=90` probes `width=640, height=360`, its
`side_data_list` a Display Matrix with `rotation: 90`, its tag `rotate: 270`.
The bundled ffmpeg decodes it **360×640**: `scale=320:-2` came out 320×568,
and the decoded frame is the coded one through `transpose=cclock` exactly
(mean |difference| 0.0 on grey; 132.5 against `transpose=clock`). A 3840×2160
clip remuxed with `rotate=270` decodes 2160×3840. So the decoder turns the
picture, and the asset — which carried the coded size — disagreed with every
frame a render, a moment's pre-pass or a detector is handed.

- **Only the matrix turns it.** At `f22fcd4`, `get_rotation`
  (`fftools/cmdutils.c:2175-2192`) reads the stream's `AV_PKT_DATA_DISPLAYMATRIX`
  and nothing else, negates `av_display_rotation_get`, folds it into
  [0, 360); `configure_input_video_filter` (`fftools/ffmpeg_filter.c:801-819`)
  inserts `transpose=clock` within a degree of 90, `hflip,vflip` at 180,
  `transpose=cclock` at 270, and `rotate` (size unchanged) for any other
  angle — on every filtergraph input, so the export's `-filter_complex` inputs
  too. The `rotate` tag is the demuxer's copy of the matrix (`mov.c:4522`); a
  file with the tag and no matrix is not turned. So the probe reads the matrix
  only (`displayRotation`, `src/shared/media.ts`; the helper's
  `media.display_rotation` is the same arithmetic). The tag is *written* by the
  2018 muxer the same way (`movenc.c:2849-2863`, behind
  `FF_API_OLD_ROTATE_API`), so the check's fixtures are the same files there.
- **The round trip is not symmetric**: writing `rotate=90` reads back as a
  270° clockwise turn (side data 90, tag 270). Hence `rotation ∈ {90, 270}` in
  the tests, never one number: what matters is the swap, and the direction is
  checked on pixels.

**A JPEG with an EXIF orientation.** sharp wrote the same 640×360 picture as
JPEGs tagged 1, 3, 6 and 8. ffprobe prints no side data and 640×360 for every
one, and ffmpeg decodes every one 640×360 **unturned** — the 4.4 build ignores
EXIF orientation entirely. At `f22fcd4`, `mjpegdec.c:1928-1952` decodes the
EXIF block into the frame's metadata dictionary (`:2729`) and nothing turns a
frame by its metadata, so the 2018 build ignores it too (read, not run). The
preview's `<img>` honours it, so a portrait phone photo showed upright and
exported on its side. sharp's `rotate()` (no argument) turns it.

- **The copy is a JPEG.** A synthetic 12-megapixel photograph (4032×3024,
  noise over a fractal, 2.1 MB tagged 6): turned to PNG, **27,995,665 bytes
  in 635 ms**; to JPEG quality 95, 4:2:0, 2,525,905 bytes in 122 ms at
  41.3 dB from the PNG; to JPEG quality 95, **4:4:4, 3,521,680 bytes in
  193 ms at 47.2 dB**. ffmpeg's own decode of the untouched original, turned
  with `transpose=clock`, is 40.0 dB from sharp's — the two decoders already
  differ by more than the re-encode loses. A wedding set of 200 portrait
  photos is about 5.6 GB of PNG and 0.7 GB of JPEG. So a JPEG's turned copy is
  a 4:4:4 quality-95 JPEG; anything else tagged (a PNG with `eXIf`) becomes a
  PNG, as AVIF does (§31). Reading the tag is the header alone: 1.0 ms.
- **`-ss` before a JPEG decodes nothing.** Found writing the check: `-ss 0`,
  `-ss 0.000`, `-ss 0.001` and `-ss 0.02` before `-i photo.jpg` (the image2
  demuxer) each give "Output file is empty, nothing was encoded"; a PNG
  (`png_pipe`) gave its frame at 0, 0.000 and 0.001 and nothing at 0.02.
  The render never seeks a still (`-loop 1 -t`, `plan.ts:851`, `:879`;
  *(2026-12-17: a `.gif` still is read with `-f image2 -pattern_type none
  -c:v gif` before those options, `stillInputArgs`, §31; still never seeked)*);
  the helper's `media.decode_rgb` now never seeks when `at_ms` is 0 or
  absent, which a face pass over a photograph would otherwise have met.

**The fix.** `probeFile` (`src/main/ffmpeg/probe.ts`) takes `uprightSize`: the
sides swapped for 90 and 270, `MediaInfo.rotation` the clockwise turn, and
`MediaAsset.rotation` recorded when it is not 0 (a record of the file; nothing
in the render applies it, because ffmpeg turns the frames itself). The
import (`src/main/imports.ts`) turns any still whose EXIF orientation is 2–8
into the converted cache — `needsReadableCopy`, used by `readableStill` and
`relinkable` — so `path` is the upright copy and `source` the photo, as for
AVIF. The render's fit was never wrong (`force_original_aspect_ratio` reads
the frame that arrives); what read the coded size was the reframe:
`solveCrop`, which every dropped clip and every Director shot gets, cut a
202×360 "9:16" out of a picture it thought was landscape, from a frame that
was already 9:16.

**Measured after it** (`tests/integration/rotation.int.test.ts`, into
`tests/output/rotation/`): the probe's size equals the decoded frame's for
the untagged clip (640×360, no `rotation` on the asset), the 90° remux
(360×640) and the 4K clip tagged 270 (2160×3840); JPEGs tagged 3, 6 and 8
import as copies 640×360, 360×640 and 360×640 whose pixels are the source
through `hflip,vflip`, `transpose=clock` and `transpose=cclock` (0.19–0.20
mean levels), and the one tagged 1 is read where it is. A 540×960 export of
each portrait asset, reframed as a dropped clip is, against the upright
picture scaled to the frame:

| asset | before: crop, mean \|difference\| | after |
|---|---|---|
| the 90° clip | 202×360 at x 219, **83.73** | no crop, 0.39 |
| the 4K clip tagged 270 | 1214×2160 at x 1313, **80.27** | no crop, 0.30 |
| the EXIF-6 photo | 202×360 at x 219, **99.38** | no crop, 0.48 |

Before, the clip exported as a 202×360 band of its own upright frame blown
up to fill (the crop filter's expressions clamp it inside the 360×640 that
arrives), and the photo as a slice of itself on its side.

- **Mutations** (each run to a file, restored byte-identical with `cmp`,
  each anchor counted to one): the probe ignores the matrix (`width:
  video?.width`) — 4 failures: both probe tests ("expected { width: 640,
  height: 360 } to deeply equal { width: 360, height: 640 }") and both clip
  exports; the import ignores EXIF (`needsReadableCopy` is
  `needsConversion` alone) — 3 failures, the import, the relink and the
  photo's export; the relink alone ignores it (`relinkable` back to
  `needsConversion(file)`) — 1 failure, the relink case, which also has
  `locateAsset` remake a lost copy turned;
  `tests/integration/importAvif.int.test.ts` passes under all three. In
  `tests/mediaRotation.test.ts`: the tag read as a turn, a half turn
  swapping the sides, and the angle not negated each fail it.
- **Not measured.** The preview's `<video>` in Electron: Electron exits with
  SIGTRAP in the development sandbox, so `videoWidth` and `drawImage` of a
  rotated clip were not read here. The preview draws the element into the
  asset's size (`Preview.tsx:1356`), so a Chromium that turns the frame —
  which the plan and `BETA.md` R5 take as given — now gets the box it fills;
  R12's smoke test is where to look. Assets imported before this change keep
  their coded size until re-imported; a relink of such a tagged photo would
  now hand ffmpeg the turned copy under the old size (not handled).
  **Dated, not run:** the 2018 build's autorotate on the export's inputs and
  its muxer's `rotate` tag, which `rotation.int` measures in Windows CI.

## 50. The helper's decodes, and the floor beyond the render plan (2026-10-08)

For `docs/CLIPS.md` §3.5 and §3.6. Development Mac, the bundled ffmpeg (4.4),
through `sidecar/forge_sidecar/media.py` itself, on the helper's venv
(CPython 3.14.6).

**Streaming frames.** A 20 s 640×360 30 fps clip decoded whole through
`capture_output` (what `_decode_rgb` did with whatever it was handed) is
**414,720,000 bytes** in memory, 0.38 s. `media.iter_frames` reads one
frame of exactly w×h×3 bytes at a time from a `Popen` pipe, checks the
request's cancellation before each, and kills ffmpeg in `finally`: 50 frames
then stop, **0.089 s**, the process killed and reaped (non-zero return code).
At `fps=5`, 480×270, 20 s of 1080p: 100 frames in 0.26 s. ffmpeg's errors go
to a temporary file, not a pipe nobody reads. `media.decode_rgb` with `-ss`
before `-i` on a 1080p clip whose keyframes are 250 frames apart: 48–67 ms a
seek at 1, 7, 15 and 19 s. Moving `depth.py` and `vision.py` onto the module
changed nothing they return: for sixteen stills (the vision check's thirteen,
two JPEGs and a PNG) the size, two decodes' bytes and every measure were
byte-identical before and after (`cmp` of the captured JSON).

**`scdet` on the floor.** The Mac build has it (`scdet=threshold=10` on a red
→ blue cut: `lavfi.scd.score: 15.625`); it merged 2020-05-14 and first
shipped in 4.3 (its Changelog, read at `n4.3`), so it is on `TOO_NEW`. And `graphOf` scans only `buildRenderPlan`, so
`tests/oldestFfmpeg.test.ts` gains `ANALYSIS_SHAPES`: the chroma-key probe,
the nine encoder probes, five shapes of a moment's footage pre-pass (crop,
half speed, `minterpolate`, a ramp, a freeze), a steady clip's
`vidstabdetect` pass as main runs it, a voice-over's conversion, the
Converter's presets, and the helper's `media.frame_args` and
`media.decode_args` — asked of the helper's own interpreter, so the Python
half's ffmpeg is scanned by the same blocklist. Mutations: `scdet` in the
chroma-key probe's filter, and in the helper's frame stream — each fails its
shape. `sceneArgs` (§4.2) is an `it.todo` until `shots.ts` exists.

## 51. M0's exit on the user's ten links — what the app's own path met (2026-10-13)

For `docs/CLIPS.md` §3b.9, its first bullet: the user's ten links (ids
`O35KGzkS4VA`, `eK71EN3P78U`, `lqOH-zxtCDE`, `3pG8Hgq3Z8M`, `bvz_zK5ZxpM`,
`j4aoo1qbGoE`, `xON4Vot8j8g`, `zEqLXGE_re4`, `F7Lg2yHtqRA`, `jze_5hvaVV8`)
through `tests/integration/m0Exit.int.test.ts`, and by hand with the app's
own argv. yt-dlp 2026.08.19 with deno on PATH; the bundled ffmpeg (4.4);
`XDG_CACHE_HOME` in a temp folder; every request through the sandbox's
proxy. Ids only: no caption text, title or word of these videos is written
here.

**A dubbed video's `<l>` is a translation of a dub, and it can fail the
whole fetch.** With the app's caption argv (`--write-subs --write-auto-subs
--sub-langs en,en-orig`), on `O35KGzkS4VA` and `3pG8Hgq3Z8M`, yt-dlp exited
1 with `ERROR: Unable to download video subtitles for 'en': HTTP Error 429:
Too Many Requests` — in every full run of the exit check (four) and by hand
on 2026-10-13 — and wrote NOTHING: it writes the keys in `--sub-langs`
order and stops at the first that fails, so `en-orig` was never fetched and
Get transcript said `failed`. `requested_subtitles`' URLs say why it is
those two: their `en` is `lang=de-DE&tlang=en` and `lang=uk&tlang=en` — an
automatic translation of a dub's ASR (the `asr` translations of every audio
track share the key; yt-dlp takes the last), while `en-orig` is `lang=en`.
On the other six caption links both keys are `lang=<l>` with no `tlang`.
`lqOH-zxtCDE`'s `hi` was `lang=bn&tlang=hi` in one earlier run and `lang=hi`
on 2026-10-13: which candidate the key resolves to varies between requests.
So §40's "`<l>` comes back a byte copy of `<l>-orig`" holds only on a video
with no dubs. Two changes (`buildCaptionArgs`, `parseRequestedSubtitles`):

- `--ignore-errors`: the same two links then exit **0**, `en-orig` written
  (1,188,877 and 411,587 bytes), a `WARNING:` in place of the `ERROR:`, and
  `en` in the dict with no `filepath`. A failed extraction still exits 1
  with its `ERROR:` line (an unreachable link, with and without the flag);
  an unavailable YouTube id exits 0 with `NA` either way, because of
  `--ignore-no-formats-error`, as before. The flag's flip side, found in
  review: with every key refused the run also exits 0 and writes nothing,
  which `runCaptions` read as a video with no captions. Now a run that read
  no track while the dict lists one of the video's own without a `filepath`
  (`unwrittenSubtitles`) fails with the warning's reason; a refused
  translation alone still means no captions (both on the fake).
- an entry whose URL carries `tlang` is left out even when it downloaded: a
  translation's words are never the words spoken. Without this, a translated
  `<l>` that `json3Kind` read as `lines` would be merged as the uploader's
  text (§16.12) over the ASR's timing.

**About one sectioned download in ten fails at once, and passes when run
again.** Across four full runs of the exit check, 6 of about 58 sectioned
downloads failed with a bare `ffmpeg exited with code 1` (1 exact, 5 fast);
a verifier's run, 1 of 11; and on 2026-10-13 by hand, the app's fast-cut
argv on `bvz_zK5ZxpM` eight times: 7 passed in 18–23 s, the eighth failed in
**1 s**. Every failure passed on another run. Why it was bare: `--print`
makes yt-dlp quiet, and FFmpegFD then runs ffmpeg at `-loglevel quiet`.
With `--downloader-args 'ffmpeg:-loglevel error'` the failed run said
`<the stream's googlevideo URL>: Server returned 403 Forbidden (access
denied)` before the ERROR line — a stream URL refused, which yt-dlp's
`--retries` does not cover (it is FFmpegFD's request, not yt-dlp's). The
same section with and without the downloader args is **byte-identical**
(`cmp`; a fast cut of 3,608,792 bytes and an exact one of 654,133), and
the framemd5 of both pairs equal. So: a section always carries those
downloader args; `humanError` gives "ffmpeg exited with code N" the line
before it, its URLs cut out; and `downloadMedia` runs a sectioned download
that failed that way again (a fresh run fetches fresh stream URLs), and any
other failure not at all. One more run was the first fix, and the ten-link
exit run then had 2 of its 36 cuts refused on BOTH runs (`eK71EN3P78U` and
`3pG8Hgq3Z8M`, each a fast cut, each saying `Server returned 403
Forbidden`). The rate moves with the hour: the same `eK71EN3P78U` fast cut
by hand, ten times in a row, was refused on runs 1, 4, 7 and 10 (each in
1–2 s; each passed when run again at once, in 16 s), and seven runs later
not once. Every format came from the same player client (the stream URLs'
`c=VISIONOS`), so it is not one client's URLs failing. A cut now gets
`CUT_TRIES` = 3 runs. All of it through the sandbox's proxy: whether the
proxy adds to the rate is not known.

*(2026-12-21, fine-tuning Round 9, `eac881c`, for 0.1.0-beta.2, not
released: a section's downloader args are now `ffmpeg:-loglevel error
-progress pipe:1 -nostats`. yt-dlp's ffmpeg inherits its stdout, so ffmpeg's
progress blocks arrive on the pipe the app already reads, and the row's bar
moves (`docs/POLISH.md`, item 9.3). Seen on the Mac by the round's builder,
with no network. The bundled ffmpeg alone with those flags, a 30 s stretch:
an exact cut gave `out_time_us` 0, 4736871, 10611519, 16466732, 22476916 and
29976961, a stream copy 0 and then 29992472, exit 0 and nothing on stderr
both times. Through the repo's stand-in yt-dlp, a 26 s exact cut reported 0,
0.2038, 0.4603, 0.7082, 0.99, then 1; a fast cut whose padding ran past the
end of the file reported 0, 0.0000017, 0.7889, then 1. Through the real yt-dlp
2026.08.19 on local files, 0, 0.99, 1 (0.981 for the 60 fps cut), with first
frames and sound still exact. On Windows, CI run 50969703063's reading
("cutProgress: the reading") says "1 between 0 and 1" for each of
`exactCut.int`'s eight cuts, four from a file and four over http. The session
then took the two progress flags out on the Mac for one run (restored
after): the same test reported 0, 1 and failed on "a figure between", so that
one figure is ffmpeg's own block. The limit: those cuts are 1 and 2 seconds
long and give one figure each. A long cut's bar on Windows has not been seen
by anybody.)*

**Hindi and Telugu captions were burnt unshaped.** `plan.ts` burnt the
.ass with `subtitles=filename=…`. In ffmpeg 4.1's `vf_subtitles.c` (read at
`n4.1`) the `shaping` option belongs to the `ass` filter alone (`-1` auto,
`simple`, `complex`), and the shared init calls `ass_set_shaper(renderer,
shaping)` whenever it is not -1 — so under `subtitles`, whose context never
sets it, the field is 0 and libass runs its **simple** shaper. Measured on
the six exit-check exports (`eK71EN3P78U`, `lqOH-zxtCDE`, `bvz_zK5ZxpM`,
`j4aoo1qbGoE`, `xON4Vot8j8g`, `jze_5hvaVV8`), the framemd5 of `subtitles=`
equals `ass=…:shaping=simple` on every one, Latin included; `ass` with no
`shaping` equals `shaping=complex`. On a self-authored line of letter
clusters (Devanagari क्ष त्र ज्ञ श्र कि, Telugu క్ష త్ర శ్రీ కి స్త), simple
draws each conjunct as its consonants with a visible virama and the i-matra
after its consonant; complex joins them and puts the i-matra first —
through CoreText's fallback (no Indic font is bundled). A verifier counted
a conjunct in 32.4 % of the Telugu track's words, a conjunct (16.5 %) or the
pre-base i-matra (12.9 %) in the Hindi one's, and a conjunct in 4 of the 20
words in `eK71EN3P78U`'s first clip — the exit check's wider rule (any
virama or pre-base vowel sign, below) counts 12 of those 20. The plan
now burns with `ass=filename=…:fontsdir=…:shaping=complex`: same escaping
(a path with `' , [ ] = ; :` and a space opened through both filters, the
same frames as before). English moves a little too, as HarfBuzz kerns:
over `bvz_zK5ZxpM`'s 110 export frames at 1280×720, 50,409 pixels differ
by more than 40 levels between the two shapers (about 460 a frame, against
3,000–6,000 a caption), 98,985 over `xON4Vot8j8g`'s 117. `ass` and its option are in `n4.1`, older than the
2018-12-17 Windows build; whether that build's libass has HarfBuzz is not
measured here — without it `ass_set_shaper` does nothing and the captions
come out as before. (Measured since, on 2026-10-27 on the Surface: it
does not shape Hindi or Telugu, §61; the route for them is `CLIPS.md`
§16.66.) `tests/integration/captions.int.test.ts` renders the
app's plan and the plan with its caption step swapped for `ass` at each
level: the app's frames equal complex's, bit for bit (all 120), and on the
Mac complex differs from simple on all 54 Devanagari and all 54 Telugu
frames; the test prints that count on every platform, so Windows CI says
whether it shapes.

**A link with no caption track at all asked for a language first.** On
`zEqLXGE_re4` and `F7Lg2yHtqRA` (a concert, a vlog with nobody talking) the
metadata has no `language`, so Get transcript showed "Choose the language",
and only after a pick "This video has no captions" — while there was
nothing to find in any language. The metadata run now also prints
`%(subtitles&1|0)s%(automatic_captions&1|0)s` (yt-dlp prints `&`'s
replacement for a non-empty field and `|`'s default for an empty one):
measured `00` on both of those, `01` on `eK71EN3P78U` (ASR only), `11` on
`jze_5hvaVV8` (an uploader track too), in the same 1.4–1.8 s run. `00`
makes the store go straight to "no captions", with the From and To fields
and Listen to it, and no language offered. *(2026-12-26: a private or missing
video prints `00` too, and is told apart first, §78.)*

**The last full run** (2026-10-13, 693 s, all 42 tests green). Eight
caption links: Get transcript 4.6–7.7 s each; `O35KGzkS4VA` and
`3pG8Hgq3Z8M` now keep `en-orig` alone (their `en` was `de-DE→en` and
`uk→en` again). 18 exact clips — the run at 40 % (2877 s on
`lqOH-zxtCDE`), a second through Add another clip on `O35KGzkS4VA` and
`eK71EN3P78U`, and a run with no pause on either side on every link — and
their 18 fast cuts: 34 downloads in one yt-dlp run, 2 in two (a refused
cut, landed on its retry). Every clip's sound starts at 0 and lasts the
range to the millisecond; the placed clip is the range +0 to +2 frames;
each collected word's start and end are the run's less the range's start.
The original audio, read off the file: the original track's own section
against the clip's first 500 ms, correlation 0.9836–0.9999 at 0 ms lag;
a dub's section 0.0903–0.2996. The exact clip's first frame, against where
its own first frame's time puts it in the padded fast cut: −31 to +10 ms
(one source frame is 33.4–41.7 ms; `eK71EN3P78U`'s first run ambiguous at
an 8.4 % margin); its first 500 ms of sound at 0.00 ms every time. The
exports, through `startRender` at 1920×1080: 9 to 40 Dialogues, one per
word of the run(s), and every onset read off the picture on the exact
frame libass's truncated clock says it should first draw that Dialogue —
none a frame off, none left over (held frames moved at most 223 of the
caption's pixels; onsets at least 3,113). Shaping-sensitive words (a
virama or a pre-base vowel sign): 12, 6 and 4 in `eK71EN3P78U`'s three
runs, 0 and 6 in `lqOH-zxtCDE`'s two. The level either side of the cuts,
for the ear: `eK71EN3P78U`'s second run −2.3 dB in the 40 ms before its
head and its three tails −6 to −18 dB; `O35KGzkS4VA`'s first run −8 dB on
both sides of its head; the rest, cut by cut, in each link's README.

**The ten links, read again** with `yt-dlp -J` on 2026-10-13 (the same
yt-dlp, no app code), beside what the last full run kept. "ASR `-orig`" is
the automatic tracks that transcribe an audio track rather than translate
one; the count in brackets is every automatic key, translations included.

| # | id | length | `language` | uploader tracks | ASR `-orig` (automatic keys) | audio languages | chapters | the app kept | words / rows | Get transcript (ms) |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `O35KGzkS4VA` | 63:22 | `en-US` | — | `en-orig` + 1 dub's (159) | 8 | 14 | `en-orig` asr | 10,408 / 1,226 | 5,497 |
| 2 | `eK71EN3P78U` | 87:13 | `te` | — | `te-orig` (157) | 1 | 24 | `te`, `te-orig` asr | 11,012 / 1,162 | 4,608 |
| 3 | `lqOH-zxtCDE` | 53:05 | `hi` | — | `hi-orig` + 2 dubs' (159) | 3 | 22 | `hi`, `hi-orig` asr | 8,924 / 1,000 | 5,320 |
| 4 | `3pG8Hgq3Z8M` | 24:53 | `en-US` | — | `en-orig` + 19 dubs' (181) | 20 | 0 | `en-orig` asr | 4,705 / 440 | 7,697 |
| 5 | `bvz_zK5ZxpM` | 5:47 | `en-US` | — | `en-orig` (157) | 9 | 6 | `en`, `en-orig` asr | 1,407 / 99 | 4,797 |
| 6 | `j4aoo1qbGoE` | 10:14 | `en-US` | — | `en-orig` (157) | 21 | 9 | `en`, `en-orig` asr | 1,783 / 158 | 6,427 |
| 7 | `xON4Vot8j8g` | 30:59 | `en-US` | — | `en-orig` (157) | 13 | 0 | `en`, `en-orig` asr | 4,979 / 988 | 5,354 |
| 8 | `zEqLXGE_re4` | 5:04 | none | — | none (0) | 1 | 0 | — | — | 3,167 |
| 9 | `F7Lg2yHtqRA` | 11:01 | none | — | none (0) | 1 | 0 | — | — | 2,844 |
| 10 | `jze_5hvaVV8` | 6:58 | `en` | `en-US` | `en-orig` (158) | 1 | 0 | `en`, `en-orig` asr | 744 / 133 | 4,565 |

Three things in it the app depends on:

- **A dubbed audio track can carry its own ASR, keyed by its language.**
  `3pG8Hgq3Z8M` has 20 audio languages and 20 `-orig` keys; its
  `hi-orig`, `ta-orig`, `ml-orig`, `pa-orig` and the rest are each
  `lang=<the dub's>` with no `tlang` — a dub's words, timed to a sound the
  download does not carry (it carries the original, below). Not every dub
  has one: `O35KGzkS4VA` has 8 audio languages and 2 `-orig` keys,
  `bvz_zK5ZxpM` 9 and 1, `j4aoo1qbGoE` 21 and 1. The app asks `<l>-orig`
  for the language the details name, the original's; a dub's is reachable
  only through a language picked by hand, which the tile offers only when
  the details name none or the asked one found nothing.
- **`<l>` is a list of candidates, and yt-dlp takes the last.** Today
  `O35KGzkS4VA`'s `en` lists the native ASR and then `de-DE→en`;
  `3pG8Hgq3Z8M`'s lists 19 dubs' translations with the native one fourth,
  ending on `uk→en`; `lqOH-zxtCDE`'s `hi` lists `bn→hi`, `en→hi` and then
  the native `hi`. What the last run's `requested_subtitles` resolved —
  `de-DE→en`, `uk→en`, `hi` — is the last of each, so the order YouTube
  lists them decides it, and the order moves (`lqOH-zxtCDE`'s `hi` was
  `bn→hi` in an earlier run). The `tlang` rule above keeps a translation
  out whatever the order.
- **Three English ASR tracks are `variant=gemini`** (`3pG8Hgq3Z8M`'s
  `en-orig`, `j4aoo1qbGoE`'s `en` and `en-orig`), the rest plain or
  `timing-optimized`. Parsed by the same code; nothing in their readings
  below sets them apart.

**The runs**, by a rule, not by hand (`tests/fixtures/m0Exit.ts`): the
first row, as the URL tile shows rows, starting at or after 40 % of the
video, extended by the next rows while the run is under 8 words, cut to 20
from its first word — on `lqOH-zxtCDE`,
whose link carried `&t=2877s`, at 2877 s instead. A second run at 70 %,
through Add another clip, on `O35KGzkS4VA` (the user's choice for it) and
`eK71EN3P78U`. And on every caption link a mid-row run near 55 % whose first
word starts where the word before it ends and whose last ends where the next
starts: no pause either side, where a neighbour's sound would show. Each
through the real store — Get transcript, `setUrlRun`, `clipItFromLink`
(exact, the default), `collectIngest`, `addAnotherClip` — behind main's own
handlers and the real yt-dlp; then exported through `startRender` at the
export strip's default 1920×1080, the "pop" style through libass. The same
range's padded fast cut, through the app's fast path, is the reference.

**How it was read.** The picture: the exact clip's first frame at 160×90
grey against each frame of the fast cut within ±500 ms of where the head
(10 s) plus the exact file's own first-frame time puts it, by mean absolute
difference; the margin is the best's lead over the runner-up, and under
20 % the match is called ambiguous (a still talking head). The sound: the
exact clip's first 500 ms at 16 kHz against the fast cut's within ±1 s of the
head, by FFT correlation; the level either side of each cut is the RMS of
the 40 ms before and after the head and the tail, on the fast cut. The audio
track, off the file: the picked format's own section fetched by format id,
and a dub's beside it, each correlated with the clip's first 500 ms. The
exports: each captioned frame against a captionless export of the same
edit; a pixel is the caption's when it differs by more than 40 levels; an
onset is a captioned frame after a blank one, or one where the caption's own
pixels in the captioned picture move by 15 % of a captioned frame's median
ink (and at least 300); onsets matched to the run's words one to one.

**The 18 clips** — the last full run's files in `tests/output/m0-exit/`
(the words are in its READMEs, none here). Pause before and after: the gap
from the word before the run and to the word after it, in the transcript.
Clip − range: the placed clip's frames past the range's, at the project's
30 fps.

| clip | words | range (ms) | pause before / after (ms) | exact cut, ms (yt-dlp runs) | file: frames @ fps | clip − range | audio picked (audio languages) | sound vs the picked format's / a dub's section (corr) | video |
|---|---|---|---|---|---|---|---|---|---|
| `O35KGzkS4VA` first | 20 | 6,320 | 0 / 80 | 6,854 (1) | 152 @ 23.98 | +0 | `140-7` en-US, pref 10 (8) | 0.9935 / 0.1346 (de-DE) | `137` 1080p |
| `O35KGzkS4VA` second | 9 | 2,240 | 0 / 0 | 5,896 (1) | 54 @ 23.98 | +2 | `140-7` en-US, pref 10 (8) | 0.9998 | `137` 1080p |
| `O35KGzkS4VA` mid | 8 | 4,240 | 0 / 0 | 5,474 (1) | 102 @ 23.98 | +2 | `140-7` en-US, pref 10 (8) | 0.9984 | `137` 1080p |
| `eK71EN3P78U` first | 20 | 5,999 | 760 / 161 | 6,966 (1) | 150 @ 25 | +0 | `140` te, pref −1 (1) | — | `137` 1080p |
| `eK71EN3P78U` second | 20 | 9,240 | 760 / 80 | 10,513 (1) | 231 @ 25 | +0 | `140` te, pref −1 (1) | — | `137` 1080p |
| `eK71EN3P78U` mid | 10 | 4,240 | 0 / 0 | 8,364 (1) | 106 @ 25 | +0 | `140` te, pref −1 (1) | — | `137` 1080p |
| `lqOH-zxtCDE` first | 9 | 4,560 | 561 / 1,359 | 7,248 (1) | 114 @ 25 | +0 | `140-2` hi, pref 10 (3) | 0.9999 / 0.2942 (en-US) | `137` 1080p |
| `lqOH-zxtCDE` mid | 16 | 5,120 | 0 / 0 | 6,926 (1) | 128 @ 25 | +0 | `140-2` hi, pref 10 (3) | 0.9990 | `137` 1080p |
| `3pG8Hgq3Z8M` first | 13 | 6,160 | 1,080 / 0 | 7,892 (1) | 148 @ 23.98 | +1 | `140-19` en-US, pref 10 (20) | 0.9998 / 0.2484 (ar) | `137` 1080p |
| `3pG8Hgq3Z8M` mid | 8 | 4,320 | 0 / 0 | 6,329 (1) | 104 @ 23.98 | +1 | `140-19` en-US, pref 10 (20) | 0.9966 | `137` 1080p |
| `bvz_zK5ZxpM` first | 19 | 3,640 | 160 / 720 | 6,140 (1) | 88 @ 23.98 | +1 | `140-8` en-US, pref 10 (9) | 0.9995 / 0.1405 (es-US) | `137` 1080p |
| `bvz_zK5ZxpM` mid | 8 | 2,360 | 0 / 0 | 5,482 (1) | 57 @ 23.98 | +2 | `140-8` en-US, pref 10 (9) | 0.9917 | `137` 1080p |
| `j4aoo1qbGoE` first | 20 | 6,359 | 760 / 41 | 8,563 (1) | 153 @ 23.98 | +2 | `140-20` en-US, pref 10 (21) | 0.9998 / 0.2996 (ar) | `137` 1080p |
| `j4aoo1qbGoE` mid | 8 | 2,200 | 0 / 0 | 4,181 (1) | 53 @ 23.98 | +0 | `140-20` en-US, pref 10 (21) | 0.9836 | `137` 1080p |
| `xON4Vot8j8g` first | 12 | 3,840 | 1,160 / 640 | 7,034 (1) | 116 @ 29.97 | +2 | `140-12` en-US, pref 10 (13) | 0.9994 / 0.0903 (de-DE) | `137` 1080p |
| `xON4Vot8j8g` mid | 8 | 2,640 | 0 / 0 | 7,099 (1) | 80 @ 29.97 | +1 | `140-12` en-US, pref 10 (13) | 0.9990 | `137` 1080p |
| `jze_5hvaVV8` first | 8 | 3,120 | 6,000 / 1,600 | 7,508 (1) | 94 @ 30 | +0 | `140` en, pref −1 (1) | — | `298` 720p |
| `jze_5hvaVV8` mid | 8 | 1,601 | 0 / 0 | 6,966 (1) | 49 @ 30 | +1 | `140` en, pref −1 (1) | — | `298` 720p |

On every clip the sound stream starts at 0 and lasts the range to the
millisecond, and the collected words are exactly the run's, each word's
start and end the run's less the range's start. `jze_5hvaVV8` lists nothing
above 720p; the selector took its 720p H.264 (`298`, avc1, 30 fps). A `140`
at preference −1 is on a video with one audio language, so there is no dub
to tell it from.

**The exact cut against the fast one** — §41's question again, now with a
run's word times as the cut points and the same range's padded fast cut as
the reference. "Picture" is how far the exact clip's first frame shows its
source ahead of (+) or behind (−) its own sound.

| clip | picture, ms (margin) | exact file's first video pts (ms) | sound lag, ms (corr) | dB before \| after the head | dB before \| after the tail | fast cut, ms (yt-dlp runs) |
|---|---|---|---|---|---|---|
| `O35KGzkS4VA` first | +10 (85.0 %) | 0 | 0 (0.9935) | −8.2 \| −8.0 | −14.7 \| −14.2 | 18,372 (1) |
| `O35KGzkS4VA` second | −31 (44.0 %) | 41 | 0 (0.9998) | −21.4 \| −17.5 | −18.8 \| −12.2 | 18,755 (1) |
| `O35KGzkS4VA` mid | −31 (89.9 %) | 41 | 0 (0.9984) | −12.4 \| −15.5 | −10.5 \| −18.5 | 15,443 (1) |
| `eK71EN3P78U` first | 0 (8.4 %, ambiguous) | 0 | 0 (1.0000) | −53.3 \| −53.1 | −14.1 \| −17.6 | 16,152 (1) |
| `eK71EN3P78U` second | 0 (95.7 %) | 0 | 0 (0.9991) | −2.3 \| −7.7 | −11.6 \| −11.2 | 22,835 (1) |
| `eK71EN3P78U` mid | 0 (82.6 %) | 0 | 0 (0.9992) | −14.0 \| −9.3 | −6.2 \| −7.4 | 19,150 (1) |
| `lqOH-zxtCDE` first | 0 (85.7 %) | 0 | 0 (0.9999) | −55.1 \| −37.5 | −35.1 \| −37.2 | 12,660 (1) |
| `lqOH-zxtCDE` mid | 0 (64.1 %) | 0 | 0 (0.9990) | −29.4 \| −38.9 | −43.5 \| −28.1 | 18,131 (1) |
| `3pG8Hgq3Z8M` first | −31 (74.8 %) | 41 | 0 (0.9998) | −68.9 \| −74.2 | −20.9 \| −39.0 | 19,629 (1) |
| `3pG8Hgq3Z8M` mid | −31 (76.1 %) | 41 | 0 (0.9966) | −19.0 \| −19.2 | −16.3 \| −16.3 | 19,829 (2) |
| `bvz_zK5ZxpM` first | +10 (58.4 %) | 0 | 0 (0.9995) | −36.1 \| −27.4 | −51.1 \| −52.2 | 18,265 (2) |
| `bvz_zK5ZxpM` mid | −31 (93.3 %) | 41 | 0 (0.9917) | −20.7 \| −18.7 | −32.6 \| −39.0 | 17,708 (1) |
| `j4aoo1qbGoE` first | −31 (95.5 %) | 41 | 0 (0.9998) | −31.0 \| −33.4 | −19.9 \| −24.4 | 18,813 (1) |
| `j4aoo1qbGoE` mid | +10 (85.3 %) | 0 | 0 (0.9836) | −19.2 \| −11.3 | −16.1 \| −15.5 | 16,578 (1) |
| `xON4Vot8j8g` first | −23 (89.7 %) | 33 | 0 (0.9994) | −33.9 \| −34.2 | −23.0 \| −24.9 | 18,787 (1) |
| `xON4Vot8j8g` mid | −23.4 (96.5 %) | 0 | 0 (0.9990) | −14.7 \| −18.3 | −12.4 \| −25.6 | 15,164 (1) |
| `jze_5hvaVV8` first | 0 (95.1 %) | 0 | 0 (0.9986) | −35.3 \| −38.7 | −44.6 \| −42.2 | 18,423 (1) |
| `jze_5hvaVV8` mid | 0 (93.0 %) | 0 | 0 (0.9948) | −45.4 \| −50.9 | −52.5 \| −46.1 | 21,048 (1) |

So on the 25 and 30 fps sources the exact clip's first frame is the
source's frame at the head; on the 23.976 and 29.97 fps sources its picture
runs from 10 ms ahead to 31 ms behind its sound, inside one source frame
(41.7 and 33.4 ms) — wider than the half frame (2.7–16.3 ms) §41 measured
for starts between frames against a full download, read here against the
padded fast cut at 160×90. The sound is at 0 every time. The two refused
fast cuts landed on their second run (`3pG8Hgq3Z8M` mid, `bvz_zK5ZxpM`
first).

**The exports** (1920×1080 through `startRender`; "both clips" is the
project after Add another clip):

| export | frames | Dialogues / run words | Dialogue start, at most ms before its word | onsets on libass's frame / words, extra | blank frames' most ink | captioned frames' least ink | held frames' most change | onsets' least change | the mask XOR's held most | shaping-sensitive words |
|---|---|---|---|---|---|---|---|---|---|---|
| `O35KGzkS4VA` first | 190 | 20 / 20 | 9 | 20 / 20, 0 | 0 | 3,120 | 72 | 3,117 | 973 | 0 |
| `O35KGzkS4VA` both clips | 259 | 29 / 29 | 9 | 29 / 29, 0 | 0 | 3,121 | 72 | 3,113 | 973 | 0 |
| `eK71EN3P78U` first | 180 | 20 / 20 | 9 | 20 / 20, 0 | 1 | 11,955 | 27 | 8,112 | 908 | 12 |
| `eK71EN3P78U` both clips | 457 | 40 / 40 | 9 | 40 / 40, 0 | 3 | 5,183 | 137 | 5,202 | 3,200 | 18 |
| `lqOH-zxtCDE` first | 137 | 9 / 9 | 9 | 9 / 9, 0 | 0 | 8,521 | 223 | 7,494 | 1,176 | 0 |
| `3pG8Hgq3Z8M` first | 186 | 13 / 13 | 0 | 13 / 13, 0 | 1 | 4,586 | 82 | 6,433 | 2,208 | 0 |
| `bvz_zK5ZxpM` first | 110 | 19 / 19 | 9 | 19 / 19, 0 | — (none blank) | 1,233 | 68 | 5,550 | 4,281 | 0 |
| `j4aoo1qbGoE` first | 193 | 20 / 20 | 9 | 20 / 20, 0 | 0 | 5,151 | 221 | 5,002 | 1,522 | 0 |
| `xON4Vot8j8g` first | 117 | 12 / 12 | 9 | 12 / 12, 0 | 0 | 6,825 | 20 | 7,835 | 629 | 0 |
| `jze_5hvaVV8` first | 94 | 8 / 8 | 9 | 8 / 8, 0 | 0 | 6,347 | 37 | 11,584 | 1,021 | 0 |

The last column but one is why onsets are read off the caption's own
pixels: the mask XOR of a held line over a shot change moved 4,281 pixels
on `bvz_zK5ZxpM`, against its least onset of 5,550 there and 3,113
elsewhere, and an earlier run measured the two overlapping (1,953 held,
1,554 at an onset). libass is handed `(long long)(pts × (1/fps) × 1000)`,
so a Dialogue starting exactly on a frame boundary is drawn a frame later
(13,800 ms is frame 414 at 30 fps, handed as 13,799, first drawn on 415),
and `toAssTime` floors starts to the centisecond, 0–9 ms early. Both stay
inside a frame; the check predicts each onset on that clock, and every one
landed on it.

**Glyphs.** Latin is Anton, the "pop" style's bundled font. Anton has no
Devanagari and no Telugu; of the 88 fonts in `assets/fonts` (the folder
`fontsdir` hands libass), Poppins Black and ExtraBold (94 of the Devanagari
block's 128 code points) and Teko Bold (93) carry Devanagari, and none
carries Telugu (read from each file's `cmap`, 2026-10-13). On the Mac,
libass falls back through CoreText: a verifier's `-loglevel verbose` run
logged `Glyph 0x915 not found` → Kohinoor Devanagari, `0xC2A` → Kohinoor
Telugu. The last run's onset frames, burnt with `shaping=complex`, have no
boxes; the Telugu one draws its cluster with the consonant's subscript form,
not a loose virama, and the Devanagari one its nukta and candra forms. No
native reader has looked. By the check's rule (a word holding a virama or a
pre-base vowel sign; a word-final virama counts too, so it is an upper
bound), 4,853 of `eK71EN3P78U`'s 11,012 words and 2,336 of `lqOH-zxtCDE`'s
8,924 need complex shaping.

**The no-caption links.** `zEqLXGE_re4` (5:04) and `F7Lg2yHtqRA` (11:01):
no `language`, no uploader or automatic key at all, one audio language. Through
the store, `getTranscript()` goes to `none` at once without fetching
captions (the track flags `00`), and `getTranscript('en')` asks `en` and
`en-orig` and gets no track: `none` again. The URL tile rendered from that
state shows "This video has no captions", Listen to it greyed with "needs
the AI helper", and "Just a part of it" with the From and To fields behind
it; no language is offered. No media was fetched from either.

**The audio track.** The selector (`-f 'bv*[vcodec!*=av01]+ba/b[vcodec!*=av01]'
-S 'res:1080,vcodec:h264,acodec:m4a'`, `src/shared/ingest/format.ts`) took
the original on all six links that carry dubs: the format whose
`format_note` says "original (default)", `language_preference` 10, in the
video's own language — `140-7`, `140-2`, `140-19`, `140-8`, `140-20` and
`140-12`, among 3 to 21 audio languages. Read off the file as well as off
yt-dlp's choice: the clip's sound correlates 0.9836–0.9999 at 0 ms with that
format's own section and 0.0903–0.2996 with a dub's. The file's language
tag says nothing: `eng` on the Telugu `eK71EN3P78U` and on `xON4Vot8j8g`,
`und` on the rest and on every export.

**An uploader's regional track** (`jze_5hvaVV8`). The app asks `<l>` and
`<l>-orig` from the primary subtag (`captionKeys`), so an uploader track
keyed `en-US` on a video whose `language` is `en` is never fetched. Fetched
apart through main's `runCaptions` in the last run: 47 words and 1 sentence
end, against the ASR's 744 and 114; merged as §16.12 merges them it would be
732 words, approximate, 130 rows instead of 133. A regional pattern in the
one fetch is not safe: beside `--write-auto-subs`, `pt-[A-Z]{2}` on
`3pG8Hgq3Z8M` requests `pt-PT`, which is `lang=uk&tlang=pt-PT` (a
translation of a dub), and `pt-BR`, which is `lang=pt-BR` (the Portuguese
dub's own ASR) — measured 2026-10-12 and again 2026-10-13 with
`requested_subtitles` under `--simulate`. An uploader-only fetch
(`--write-subs` without `--write-auto-subs`) reaches neither, measured
2026-10-13: `--sub-langs 'en-[A-Za-z]+'` wrote `en-US` on `jze_5hvaVV8` in 1.7 s, and the same shape
wrote nothing on `3pG8Hgq3Z8M` (`pt-`, `de-`, `en-`), `O35KGzkS4VA`,
`lqOH-zxtCDE` (`hi-`), `eK71EN3P78U` (`te-`) or `bvz_zK5ZxpM`, each in
1.7–2.5 s. **`--sub-langs` splits on commas**, so `'en-[A-Za-z]{2,4}'` is
two patterns, `en-[A-Za-z]{2` and `4}`, and found nothing on
`jze_5hvaVV8`; `{2}` and `+` found `en-US`. The metadata's first track flag
says before any fetch whether one could find anything: `11` on
`jze_5hvaVV8`, `01` on `eK71EN3P78U`, and `-J` lists no uploader track on
the other eight. Whether to add it is `CLIPS.md` §16.32.

**Smaller, recorded.** Loudness on these 3–6 s clips (a verifier's ebur128
on an earlier run's exports): `jze_5hvaVV8` −41.0 LUFS downloaded, −14.5
exported (a 26.5 dB lift); `eK71EN3P78U` −15.7 → −13.1 — 0.5–0.9 LU off the
−14 target, where `loudness.ts` says single-pass loudnorm lands within
0.04 LU; gating on short clips, not changed. And an exact clip's video
stream can end up to a source frame past the range while its sound ends on
it, so an export's last 0–2 frames can be silent (`j4aoo1qbGoE`: 6.362 s of
sound under 6.433 s of picture, in that earlier run).

**Not measured here.** Windows: the exit check runs on the Mac only and
skips under CI; CI's ingest tests run the fake yt-dlp, and `exactCut.int`
the real one against a localhost server, never YouTube — so the real-link
path, the refused-cut rate and the selector's pick are Mac numbers, through
the sandbox's proxy. Whether the 2018 Windows ffmpeg's libass has HarfBuzz,
and which font it falls back to for Devanagari and Telugu without CoreText,
waits on the next push's `captions.int` line and on a font decision
(`BETA.md` R14). (The first half was answered, as far as captions go,
on 2026-10-27 on the Surface, by `graphic.int`: it does not shape them,
whether for want of HarfBuzz or with shaping off, as the user put it;
§61, `CLIPS.md` §16.66. The face it reached there was not named.) The
job queue and its IPC are not on the check's path (it calls main's
handlers and `startRender` directly), nor is any card's bake
(the projects have none). And what only the ear can say — that the
words heard are the run's, whole at both ends — is listed link by link in
`CLIPS.md` §3b.9.

## 52. The scene pass's shape, a window, stderr in pieces, and where crop's x lands (2026-10-13)

For `docs/CLIPS.md` §4.2 (1b: `src/shared/reframe/shots.ts`,
`src/main/ffmpeg/shots.ts`) and the followed crop §4.6–4.7 will key. The
builder found the first two; the review re-measured them and added the
rest; each was run again for this section unless a number is credited to
one of them. Development Mac, the bundled
ffmpeg (4.1.5 package, reporting 4.4); the 2018 build read in its source at
`f22fcd4`. The fixture is `tests/integration/shots.int.test.ts`'s
`five-cuts.mp4` (five colours, two seconds each, lossless 640×360 at 30 fps,
cuts at 2/4/6/8 s); the long clip is 60 s of 1080p30 `testsrc2` with its hue
turned every 10 s (five cuts, H.264 `veryfast`).

**`-progress` reports the OUTPUT's time, so a pass that drops frames
starves it.** With `select` on the output path, as §4.2's planned shape had
it, `out_time` stops at the last frame picked: **4.033 s of 10 s** on the
fixture at T 0.5 (cuts at 2 and 4 s picked), **50.03 s of 60 s** on the long
clip at T 0.3; the builder's 60 s clip cut only at 40 s gave no report at
all for its first 40 s. A progress bar sits there, and a cancel waiting on a report
never fires. The fix is `split`: one branch scored and printed into
`nullsink`, the other on to `-f null`, whose time is the progress — 10.000 s
and 60.000 s. **Same cost**: the long clip in 2.86 / 2.86 / 3.03 s split,
3.04 / 2.86 / 3.06 s on the output path, the same five cuts. Any analysis
that prints only its hits (a detector, `thumbnail`) and wants progress needs
the same split.

**An output's `-t` trims after the graph; an input's trims before it.**
`-ss 3 -i five-cuts.mp4 -t 4` at T 0.1 printed `pts_time` 1, 3 **and 5** —
source 8 s, a second past the window — because the scored branch ends in its
sink and never meets the output's trim. With `-ss 3 -t 4 -i`, only 1 and 3
(source 4 and 6 s). At `f22fcd4`, `configure_input_video_filter` inserts a
`trim` on the input from its `recording_time` (`ffmpeg_filter.c:846`), and
the output's is inserted after the graph (`:529`, `:658`). So a window over a
graph with a sink puts `-t` before `-i`.

**A window rests on input seeking, which MPEG-TS breaks.** An MPEG-TS copy of
the fixture (its start 1.400 s, as the muxer wrote it): `-ss 3 -t 4 -i
five.ts` decoded 60 frames, `pts_time` 5 to 6.967, all one grey, and printed
no cut; the whole file printed all four. MP4 is exact. Not measured on a
camera's AVCHD `.MTS`. `findShots` therefore says a clip's shots come from
the whole-file pass, sliced, never from a window. **The window's own
head-skip and 500 ms merge also drop real cuts at its edges.** Through
`findShots` on the fixture at T 0.3 (the critic's re-run): [1867, 3867]
lists the cut at **2000.008** ms in `cuts` (133 ms in, frame 4, so not
head-skipped; the seek's rounding moves it 8 µs) and returns the one shot
[1867, 3867], the 133 ms shot before it merged away; [1900, 3900] lists it at
2000 (frame 3 of the window, head-skipped) and returns [1900, 3900]; [0, 2034]
lists it and returns [0, 2034], the 34 ms tail merged. The whole file keeps
it: [0, 2000], [2000, 4000], [4000, 6000], [6000, 10000].

**stderr arrives in pieces that are not lines.** Through a pipe, read with
Node's `spawn` as `runFfmpeg` reads it, the scene pass over the long clip
with every frame printed (T 0.001) came in 356–359 chunks, of which **3, 1
and 0** in three runs ended mid-line — each at `[Parsed_metadata_4 @ 0x…] `,
av_log's prefix written before its message; on the fixture, 1 of 8, in the
banner. A parser fed per chunk would see a frame line without its time.
Hence `lineSplitter` in `run.ts`: `\n`, `\r\n` and a lone `\r` each end a
line, a `\r` that ends a chunk waits for the next, and `end()` at `close`
hands over a last line with no ending. Through a pipe, `Last message
repeated N times` ends in `\n` (a damaged H.264 stream's
`non-existing PPS 0 referenced`), and the stats line `frame= … speed=…`
ends in a lone `\r` (without `-nostats`; every analysis passes it).

**The scores do not depend on the SIMD path.** With `-cpuflags 0` the
fixture decodes through `scale=320:-2,format=rgb24` to 252,0,0 / 0,0,253 /
98 / 138 / 118 — as with NEON — and its four cuts score 1.000, 1.000, 0.400,
0.200 either way. The 2018 build's x86 paths are CI's: the committed score
table runs there.

**crop's x is `lrint(x) & ~1` on 4:2:0.** At `f22fcd4`, `vf_crop.c`
evaluates x for every frame, rounds it with `lrint` (`normalize_double`,
:130), and without `exact` clears the low bit by the chroma subsampling
(:280). Measured on a yuv420p ramp whose column c carries luma c − 300,
cropping 16 px: x **405 → column 404**, 404.5 → 404, 404.6 → 404, 405.5 →
406, 406.5 → 406, 404.16 → 404, 425.92 → 426, 435.84 → 436, 333 → 332; with
`exact=1`, 405 → 405 and 333 → 333. `Math.round(x) & ~1` gives every one
(round-half-up and lrint's half-to-even differ only on a half, and the mask
erases the difference); `Math.round(x / 2) * 2`, nearest even, gives 406
for 405. So a preview of an eased frame takes `Math.round(x) & ~1`. The crop
path's own positions are even already, where the two agree.

**The flat sum at the reframe's scale.** §48's shape, run: one crop x of 299
held steps `Δ*gte(t,(f−0.5)/fps)` and 299 smoothstep pans
`40*(p)*(p)*(3-2*(p))`, p = `min(1,max(0,(t-t0)/span))` — 599 terms, 45,184
characters — through `-filter_complex_script` over 3,000 frames of a 640×360
`testsrc2` at 30 fps. **Every frame** is framemd5-identical to a static crop
at `Math.round(x) & ~1` of the same sum evaluated in JS at `n/30`: twelve
distinct x, 1,196 frames on a fractional x mid-pan, the cut frames and the
frames before them among them (the review had sampled eleven the same way).
0.61 s against 0.33 s for a static crop. Not run on the 2018 build, whose
`eval.c` reads `+` in the same loop (§48).

## 53. The shot finder on the bundled builds — the five-cut fixture's scores, the line shapes, and the runner's log level (2026-10-13)

For `docs/CLIPS.md` §4.2 (1b), as built at `128765d` with the review's
fixes. This section holds the numbers a run on another build is compared
against. §52 holds the shape's two corrections, the window and where crop's
x lands; this one holds what the built pass prints and scores. Development
Mac, the bundled ffmpeg (4.1.5 package, reporting 4.4); each number re-run
for this section on 2026-10-13 unless it is credited. **The 2018 build is not run here**: the
score table below is asserted in Windows CI, and was green there in run
38408749271 on `d8e3259` (2026-10-13), so both builds score the four cuts
within 0.01 of the table. Every clip is
a lavfi source made on the spot; no third-party media.

**The fixture.** Five `color` sources, `0xFF0000`, `0x0000FF`, `0x646464`,
`0x8C8C8C` and `0x787878`, two seconds each at 640×360 and 30 fps, joined
with `concat` and encoded lossless (`libx264 -qp 0`, yuv420p): 10,778 bytes.
`shots.int.test.ts` makes it; only its table is committed
(`tests/fixtures/reframe/scene-scores.json`). Five sources make **four**
cuts, at frames 60, 120, 180 and 240. The clip is H.264 4:2:0, as a phone's
footage is, and not an RGB `ffv1`: an RGB-stored clip scores the same with
or without `format=rgb24` (the builder's measurement), so it could not catch
that format being dropped.

**The argv the runner spawns** (`SHOTS_GLOBALS`, then `sceneArgs`, then
`runFfmpeg`'s appended progress flags):

```
ffmpeg -nostdin -loglevel info -hide_banner -nostats -i five.mp4 -an
       -vf "scale=320:-2,format=rgb24,split[scored];[scored]select='gt(scene,0.1)',metadata=print,nullsink"
       -f null - -progress pipe:1 -nostats
```

**What it writes to stderr.** At T 0.1 it writes 34 lines. First comes the
24-line banner (`Input #0`, `Stream mapping`, `Output #0, null`). Then come
two lines per picked frame, verbatim:

```
[Parsed_metadata_4 @ 0x15713abb0] frame:0    pts:30720   pts_time:2
[Parsed_metadata_4 @ 0x15713abb0] lavfi.scene_score=1.000000
[Parsed_metadata_4 @ 0x15713abb0] frame:1    pts:61440   pts_time:4
[Parsed_metadata_4 @ 0x15713abb0] lavfi.scene_score=1.000000
[Parsed_metadata_4 @ 0x15713abb0] frame:2    pts:92160   pts_time:6
[Parsed_metadata_4 @ 0x15713abb0] lavfi.scene_score=0.400000
[Parsed_metadata_4 @ 0x15713abb0] frame:3    pts:122880  pts_time:8
[Parsed_metadata_4 @ 0x15713abb0] lavfi.scene_score=0.200000
```

Last come two closing lines. One is the final report, which `-nostats` does
not suppress (`frame=  300 fps=0.0 q=-0.0 Lsize=N/A time=00:00:10.00
bitrate=N/A speed=65.4x`); the other is `video:157kB audio:0kB …`. Every
line, the report's too, ended in `\n`. What the shape says:

- **Both lines carry the filter instance's prefix**, `Parsed_metadata_4`,
  the fifth filter of the graph (scale, format, split, select, metadata).
  Without `format=rgb24` it is `_3`. `sceneLogReader` pairs a score with
  its time by that prefix, not by adjacency.
- **`frame:` counts the picked frames** (0, 1, 2, 3), not the source's, so
  the time comes from `pts_time`. `pts:` is in the stream's time base,
  1/15360 here (30720 = 2 s). Its `%-7s` pads but never truncates, so a long
  timestamp prints `pts:18993151 pts_time:1236.53` with one space between
  them. `parseSceneLog` reads that line as 1,236,530 ms (checked with a
  one-off case; there is no committed test for it).
- **`pts_time` is six significant digits** (`%.6g`). Measured by shifting
  the timestamps inside the graph (`setpts=PTS+1234.5333/TB` before the
  split): the cut at 2 s printed **1236.53**, and with 12345.5333 it printed
  **12347.5**. So from 1,000 s it is printed to 10 ms, an error of at most
  5 ms, which is half a frame at 100 fps. From 10,000 s it is printed to
  100 ms, an error of up to 50 ms, more than half a frame at any common
  rate. The integer `pts:` is exact throughout.
- **At 29.97 fps** (red for 61 frames, blue for 46, green for 60, at
  30000/1001), the cuts on frames 61 and 107 print `pts:61061
  pts_time:2.03537` and `pts:107107  pts_time:3.57023` (time base 1/30000).
  `round(ms × 30000/1001 / 1000)` gives 61 and 107.
- **After a seek, `pts_time` counts from the seek.** `-ss 3.5` before `-i`
  printed 0.5, 2.5 and 4.5 (source 4, 6 and 8 s) over 195 frames. `-ss 3 -t
  4`, both before `-i`, printed 1 and 3 over 120 frames. With the `-t` after
  `-i` it printed 1, 3 **and 5**. The output still counted 120 frames, but
  at 36.8× against 62.2×, because the scored branch kept reading (§52).

**The scores.** The fixture at T 0.1, through the built pass and through the
same graph without `format=rgb24`. The last column is each source's pixel
through `scale=320:-2,format=rgb24`, the frame `select` scored
(`shots.int.test.ts`' note):

| cut | frame | rgb24, built | without `format=rgb24` (the Mac's Y path) | decoded rgb24 |
|---|---|---|---|---|
| red → blue | 60 | **1.000000** | 0.400000 | 252,0,0 → 0,0,253 |
| blue → grey 100 | 120 | **1.000000** | 0.610000 | 0,0,253 → 98,98,98 |
| grey 100 → grey 140 | 180 | **0.400000** | 0.340000 | 98 → 138 |
| grey 140 → grey 120 | 240 | **0.200000** | 0.170000 | 138 → 118 |

- **The grey cuts are |ΔA|/100 of the DECODED levels** (40 and 20) on
  rgb24. The H.264 round trip moved 100/140/120 to 98/138/118 and kept the
  steps.
- **The first column is the committed table**, held within 0.01.
- **The second column is the Mac's alone.** The 2018 build's `select`
  accepts only RGB24/BGR24 for scene detection (`f_select.c` at `f22fcd4`,
  read, not run), so it scores rgb24 with or without the format, while the
  Mac without it scores Y. Before the format was forced, one T meant two
  thresholds: at T 0.5 the red→blue cut is found on rgb24 and missed on Y.
- **Through `findShots`**: T 0.3 (today's default) finds frames 60, 120 and
  180; T 0.5 finds 60 and 120; T 0.1 finds all four at the table's scores.
  These come from the integration note, three runs today.

**Time.** The built argv, timed by wall clock from the shell, three runs
each:

| clip | runs | realtime |
|---|---|---|
| the fixture, 10 s at 640×360 | 0.25 / 0.18 / 0.18 s (the first cold) | ~55× |
| 60 s of 1080p30, `testsrc2` with its hue turned 72° every 10 s, H.264 `veryfast` (39.7 MB) | 3.64 / 3.48 / 3.52 s | ~17× |
| 20 s of flat grey 4K, `ultrafast` (84 kB, the cancel's clip) | 2.58 / 2.52 / 2.54 s | ~8× |

- **The long clip's five cuts** scored 0.970533 / 0.656766 / 0.831839 /
  0.693913 / 0.982717 at 10/20/30/40/50 s, and nothing else scored over 0.3.
- **Other runs were faster.** The builder's 60 s clip (`testsrc2`, then
  `mandelbrot` from 40 s) ran in 2.80–2.85 s, and §52's hue clip in
  2.86–3.06 s. Today's machine was slower or busier.
- **The order of cost holds** at about 3–3.6 s a minute of 1080p. So the
  shots pass over a 10-minute 1080p clip is about 30–36 s of `CLIPS.md`
  §4.10's 90 s
  analysis budget (extrapolated, not run).
- **The 4K clip's time is all scaling**: a tiny file that takes seconds.

**The log level, re-confirmed on the built shape.** The same argv at
`-loglevel error` exits 0 and writes **zero** lines of stderr: no cut and
no error, nothing to say anything went wrong. `metadata=print` logs at INFO
(`CLIPS.md` §4.2's table, 2026-10-05; `f_metadata.c:174` at `f22fcd4`). `runFfmpeg`'s
own globals are `-hide_banner -nostdin -loglevel error -y` (`run.ts:130`),
so the shot finder passes `complete: true` with its own `-nostdin -loglevel
info`. With `error` put back in `SHOTS_GLOBALS`, **five** integration tests
fail, each with zero cuts: the T 0.3 frames, the default threshold, red→blue
at 0.5, the table and the window (the critic's re-run; the builder's and the
review's runs failed four, before the default-threshold case was added).

**Progress and the cancel.**

- **Progress reaches the end.** On the fixture, `-progress` sent two
  reports, `out_time` 0.033333 and then 10.000000, followed by
  `progress=end`. Every frame reaches the output, so the bar reaches the end
  (§52 has what `select` on the output path did).
- **The cancel lands at the first report.** The cancel test runs
  `findShots` over the 20 s 4K clip and aborts at the first report mid-run,
  **0.002** of the clip. `killProcess` SIGKILLs ffmpeg on POSIX, and
  `findShots` rejects with `CancelledError` only at the child's `close`.
- **It settled after 39 / 39 / 36 ms** in three runs today (the builder's
  runs: 34–80 ms; the review's: 37 ms). The child is gone
  (`process.kill(pid, 0)` throws) and its exit code is not 0.
- **Why the test asserts the exit code.** A cancel that only set its flag
  still rejected, but only after ffmpeg had read the whole clip: 2.3 s and
  8.0 s in two measured runs.
- **A signal that is already aborted spawns nothing.**

**Not measured here.**

- **The 2018 build, by hand.** The table, the `split` graph inside `-vf`,
  and the cancel through `taskkill /f /t` (exit code 1) ran in Windows CI
  on the push: run 38408749271 on `d8e3259` (2026-10-13) was green, so all
  three hold on the 2018 build; the per-row scores there are not printed
  anywhere readable without a sign-in, only held within 0.01.
- **How an off row would show.** A row off the table fails `scores every cut
  as the committed table says` with every off row named, as dropping
  `format=rgb24` showed (`red to blue: 0.4, the table 1`, …). The run's
  annotations show that without a sign-in. The integration note with the
  decoded pixels is written on the runner but not uploaded.
- **Real footage with hand-marked cuts, and so T and the minimum shot**, are
  1a's (`CLIPS.md` §4.1).

## 54. The face finder's child process and the salient box — the install, the stubs, the abort without Metal, and the costs (2026-10-13)

For `docs/CLIPS.md` §4.3 (1c: `b8a54cb`, `8052585`, `1d30f84`) and §4.4 (1d: `8a587e7`),
and the fix phase after their review (`ad4942b` … `7cb25c4`). Development
Mac (M1 Pro, 17.2 GB, 8 CPUs), inside the dev sandbox, which has **no Metal
device** (§37). The helper's venv `sidecar/.venv`: CPython 3.14.6,
onnxruntime 1.30.0, numpy 2.5.3, scipy 1.18.1, huggingface_hub 1.31.0, and
mediapipe 0.10.35 since this slice. CI's stand-in is a bare Homebrew 3.12.13
venv made `--without-pip`. `ps` and `pgrep` are blocked in the sandbox, so
process trees and resident sets were read through libproc
(`proc_listchildpids`, `proc_pidinfo` with `PROC_PIDTASKINFO`) or psutil.
Each number names who measured it: the builders, the 1c, 1d and helper-rules
verifiers, or the fix phase. **The detection itself needs Metal, so it is
the user's run** (`FORGE_FACES_REAL=1 npx vitest run
tests/integration/faces.int.test.ts`, which writes to
`tests/output/faces/real/README.txt`), **run 2026-10-13 15:13 on the user's
M1 Pro from the app's Terminal tab**, outside the sandbox, with the model
seeded from `sidecar/.venv-faces/models/`:

| clip | samples | with a face | time | note |
|---|---|---|---|---|
| the face fixture, 3840×2160 HEVC, 26.6 s, 5 fps, 640 edge, minScore 0.5 | 133 | **101** (76 %) | 37.8 s | 1.4× realtime; the 4K decode is the cost (the stand-in detector took 10.8–14.7 s on the same decode); track 10,046 B |
| the same, ten seconds at 640×360, plain | 50 | 26 in both copies | — | the bar for the pair |
| the phone-shaped copy of that (transposed, re-encoded, `rotate=90`) | 50 | 26 in both copies | — | the first faces within **0.0306** of the plain copy's on an edge; overlap (IoU) at least **0.875** |

The worker there started and imported mediapipe in 0.687 s (0.81 s wall;
the sandbox's 0.07–0.13 s import was a warm cache). The pair's first bar,
edges within 0.02, **failed** at 0.0306: BlazeFace's box on two lossy
encodes of one picture moves by about 3 % of the frame, which is the
detector's own jitter, while a box in the wrong frame (the coded sides, or
the clip not turned) lands elsewhere entirely; the test now holds the
overlap to at least 0.5 instead (`overlap()`, its mutation below). The
detector's own RSS is still not recorded by that run.

**The install** (the 1c builder; pip 26.2.1 into `sidecar/.venv`):

| run | time | installed | wheel |
|---|---|---|---|
| `pip install -r requirements-faces.txt` | 0.74 s | absl-py 2.5.0; sounddevice 0.5.6 (flatbuffers, certifi, cffi and pycparser already there) | 137,410 B; 1,009,647 B (universal2) |
| `pip install --no-deps -r requirements-faces-nodeps.txt` | 1.28 s | mediapipe 0.10.35 | 17,782,605 B Mac arm64 (win_amd64: 10,905,503 B); **54.5 MB on disk** |

- In the sandbox pip needed `--use-deprecated=legacy-certs` (the macOS trust
  store unreachable, OSStatus −26276): the sandbox's, not the install's.
- `pip check` afterwards names only `opencv-contrib-python` and
  `matplotlib` as missing (the helper-rules verifier): the stub route, as
  intended.

**The stubs.**

- `import mediapipe` with no stubs: `ModuleNotFoundError: No module named
  'cv2'` at `drawing_utils.py:20`. The worker then exits **69** with `error
  import ModuleNotFoundError: No module named 'cv2'`, which the helper
  answers as "the face detector could not start: …". With
  `forge_sidecar/stubs` first on the worker's `PYTHONPATH`, 0.10.35 imports.
- The helper never loads them: `python -X importtime -m forge_sidecar`
  across `system.hello`, a `vision.faces` call (the worker died −6) and
  `vision.facesModel` printed 601 import lines, none of them `mediapipe`,
  `cv2`, `matplotlib` or `forge_sidecar.workers` (the 1c verifier). Started
  as main starts it (`runpy.run_module('forge_sidecar')`, `sidecarEnv`'s
  environment, cwd `sidecar/`), its `sys.path` holds no stub entry (the
  helper-rules verifier; a test since `10e28a0`, which fails with the stubs
  put in either `sidecarEnv` or `__main__.main`, where the earlier
  `python -c` check passed both).

**The worker's start, and the abort without Metal.**

- Start and `import mediapipe`: **0.14–0.23 s wall, the import 0.07–0.13 s**
  (the 1c builder: three runs, and 226 ms in `faces.int`'s import test).
  The import mode alone (`{"mode":"import"}`): `ready 0.10.35 0.126` in
  0.19 s, 49.7 MB peak RSS (the helper-rules verifier).
- With the real model it dies at `create_from_options`, returncode **−6**,
  0.3–1.3 s in (the builder) — 0.23 s and 92.2 MB at the abort in the
  helper-rules verifier's run. Its log: `gl_context_nsgl.cc failed to create
  pixel format`, then `graph_service.h:139] Check failed: service_ Service
  is unavailable.`, with `DrishtiMetalHelper` in the stack. The same death
  §37 measured in-process, now in a child.
- Through the helper: −32001 "the face detector stopped (code -6): F0000 …
  graph_service.h:139] Check failed: service_ Service is unavailable." in
  **0.598 s** (the 1c verifier; 191 ms in `faces.int`). Children seen during
  the call: ffprobe (the upright check) and the worker, **no ffmpeg** — the
  abort comes before `iter_frames`. Afterwards: no children, the helper
  alive, `system.ping` answered, the faces cache empty.
- **A −6 that was not the detector.** The worker's stdin watcher, a daemon
  thread blocked in `sys.stdin.buffer.read`, held the BufferedReader's lock,
  and the interpreter's shutdown aborted (`Fatal Python error:
  _enter_buffered_busy`), −6, after a pass that had written its whole track
  and printed `done` — on 3.14.6 and on the bare 3.12 alike (the 1c
  builder). The watcher reads the raw descriptor now.
- **Windows: unmeasured.** `os.abort()` there is expected as 3 or
  `0xC0000409` (3221226505); both abort tests accept either on win32
  (`7e95fc0`) until the Surface names it — CI's bare 3.12 has no venv, so
  the abort tests skip there (run 38453960372 on `d7244ce`, green).

**Stopping it** (the 1c verifier's driver on the real helper, the stand-in
detector `colour:80`, a 20 s 640×360 clip):

| what | the worker and its ffmpeg | the `.part` | the helper |
|---|---|---|---|
| a cancel, after the first mid-pass progress (0.1, at 1.54 s) | tree helper → worker → ffmpeg; −32800 at 0.222 s, both pids gone by then | removed | answers `ping` |
| the helper SIGKILLed mid-pass | ffmpeg gone in 0.090 s, the worker in 0.103 s | **left for good** before `ad4942b`; with the worker removing its own (the verifier's trial of that fix), gone in 0.072 / 0.14 s and an empty cache, and `faces.int` holds it since | — |
| `client.stop()` as it was: stdin closed | still alive at 1.5 s (`serve_forever` drains in-flight work for up to 300 s), then SIGKILL: ffmpeg 0.050 s, worker 0.073 s | left | killed |
| `client.stop()` since `114e63c`: a cancel per request in flight, then stdin closed | gone | none | **exits by itself, code 0, 302 ms after the stop** (the fix phase, `faces.int`) |

A worker that ignores the cancel is killed after `STOP_GRACE_S` 3 s. The
stand-in workers in the unit tests exit 99 after 15 s (`09cd96a`), so a
helper that never stops them fails by name: the file ran in 30.4 s under
that mutation instead of hanging.

**Source ms through a window** (the 1c verifier, the stand-in on a clip
cut at 2000 ms): startMs 1000 / endMs 3000 gave ms 1000 … 2800; 1900–2900
gave 1900, then 2100 … 2700; the whole file 0 … 3800. Every sample's scene
matched its ms. A test since `2e88dba`.

**Which frame a sample is: `fps=5` showed one 66.7 ms past its label;
`fps=5:round=up` shows the one on screen at it** (slice B's verifiers, then
the fix phase, 2026-10-14, on the bundled 4.4). A 2 s 30 fps clip whose
frame n is grey 16 + 3n (`geq=lum='16+3*N'`, libx264 `-qp 0`), read at
`fps=5` through `media.frame_args`' own chain:

| filter | source frames, whole file | from a 500 ms seek |
|---|---|---|
| `fps=5` (rounds to nearest) | 2, 8, 14 … 56 (6k + 2) | 17, 23, 29, 35, 41 |
| `fps=5:round=up` | 0, 6, 12 … 54 (6k) | 15, 21, 27, 33, 39 |

`fps=` puts an input frame at t on slot round(t·5) and gives slot k the
last frame put there or before; rounding up, that is the last frame with
t ≤ k/5 — the one on screen at the label `start_ms + k·200`. Rounding to
nearest, a sample labelled within 100 ms before a cut carried the next
shot's face, and the reframe assigns samples to shots by their ms
(`reduce.ts`). `round` and its `up` are in `vf_fps.c`'s option table at
`f22fcd4` (:81, :85; read). The helper's face track is **version 2** since
(`faces.TRACK_VERSION`, the worker's copy, protocol.ts
`FACES_TRACK_VERSION`): the helper's cache key changes with it, and main's
subject track records it (`facesVersion`), so a track reduced from
version 1 is analysed again rather than handed back from
`userData/subjects`. Tests: `test_media.py` (on CI's bare interpreter and
the 2018 build too), the floor scan, and reframeJob.int's stand-in pass,
every sample its label's own frame (offset 0; it was +2).

**The face pass on 4K HEVC** (the user's face fixture, 26.6 s of
3840×2160 HEVC at 30 fps; the stand-in detector, so this is decode and
plumbing):

| run | samples | wall |
|---|---|---|
| through the helper and the worker, 5 fps, edge 640 | 133 | 14.68 s (the 1c verifier); 10.84 s (the helper-rules verifier) |
| the same at 2 fps | 53 | 13.84 s |
| `media.iter_frames` alone, 5 fps | — | 13.43 s |
| the bundled ffmpeg alone, the same arguments, the same session | — | 8.3–14.4 s (a noisy machine) |

- **Decode-bound**: 5 fps → 2 fps saved 6 %, and the stand-in's detection
  was 0.41 s of the 14.68 s. §4.10's "drop to 3 fps" does not rescue a 4K
  budget; `-skip_frame nokey` and hardware decode are unmeasured.
- 15 progress messages for 133 frames ("finding faces": 0, every 10
  frames capped at 0.99, then 1). The track: 3,359 B for 133 samples
  (the 1c verifier); 3,139 B for 20 samples of two faces each (the builder).
- RSS during that pass: the helper 102.5 MB, the worker 45.0 MB, its
  ffmpeg **455.0 MB**, the tree 597.9 MB (the helper-rules verifier). The
  helper at `system.hello`: about 97 MB.

**The gates** (the face finder's with `storage.googleapis.com` reachable:
curl fetched the model without `allowed_domains`):

- `vision.faces` with an empty models folder: −32001 "the face finder is
  not downloaded yet (1,083,786 bytes from storage.googleapis.com);
  vision.facesModel with download: true fetches it" in 0.352 s, ffprobe
  included; no child, nothing written. With every proxy variable at
  127.0.0.1:9, 0.376 s (the 1c verifier).
- `vision.facesModel` with `{}`, `{download: false}` and `{download:
  'true'}`: `present: false` in under 1 ms, nothing written. The press with
  dead proxies: −32603 `<urlopen error [Errno 1] Operation not permitted>` in
  0.35 s, `files/` empty.
- `vision.salient` without its model: −32001 "the subject finder is not
  downloaded yet (115 MB from huggingface.co)"; both gated tests in 478 ms
  (the 1d verifier). With the gate removed the helper spent 23.3 s on the
  Hub and answered −32603 "An error happened while trying to locate the
  file on the Hub".
- `register_all`: 0.32 s on the venv, every method a capability; 0.07 s on
  the bare 3.12, both rows degraded (the 1d verifier). The reasons (the
  helper-rules verifier): on the bare 3.12, "faces unavailable: mediapipe
  is not installed (pip install -r sidecar/requirements-faces.txt, then …)"
  and "salient unavailable: subject finder dependencies are not installed:
  No module named 'numpy'"; on the system `python3` 3.14.6, which has numpy
  but not onnxruntime, salient's names `onnxruntime`.

**The face finder's file.** sha256
`3698b18f063835bc609069ef052228fbe86d9c9a6dc8dcb7c7c2d69aed2b181b`,
1,083,786 B: the `.venv-faces` seed, and both
`…/blaze_face_full_range/float16/1/` and `…/float16/latest/` on 2026-10-13
(curl; the same md5). The versioned URL is pinned. One fetch through
`vision.facesModel` with certifi's bundle: 0.13 s, three progress messages
(the 1c builder).

**Downloads.**

- **The python.org 3.14 on the dev Mac verifies nothing by default.** Its
  `etc/openssl` is empty until its "Install Certificates" step runs, so
  `urlopen`'s default context failed the face finder's fetch with
  `CERTIFICATE_VERIFY_FAILED` (0.10 s, fix phase; the 1c builder first).
  `media.fetch_url` now adds certifi's bundle to the default context
  (`3544833`). Hugging Face's downloads were never affected:
  huggingface_hub has its own client.
- **A body cut short reads as whole to `http.client`.** `read(amt)` returns
  `b''` at an early end instead of raising (CPython's choice, for
  compatibility). Through the dev sandbox's proxy, `fetch_url`'s loop got
  1,063,248–1,073,176 of 1,083,786 B on 5 of 5 fetches (fix phase) and 4 of
  5 before (the 1c verifier, 979,176–1,063,248), silently; read sizes of
  16 KiB, 64 KiB and 1 MiB were each cut short 3 times in 4; a whole
  `r.read()` raised `IncompleteRead` 3 of 5 (871,384 / 1,013,130 /
  1,064,434 B) and curl got the whole file 3 of 3 (the verifier). The pin
  refused every short body, but called it a sha256 mismatch; it now says
  "cut short (N of M bytes); try again" (`8991694`). The proxy is the
  sandbox's: how often this happens on a user's network is unmeasured.
- **Hugging Face's bytes are on `*.hf.co`.** By headers only, as the client
  fetches (Xet off): the subject finder's resolve URL on `huggingface.co`
  answers 307 to the renamed repo `onnx-community/BiRefNet_lite-ONNX` (the
  pinned commit still served, 114,538,221 B), and that answers 302 to
  `us.aws.cdn.hf.co/xet-bridge-us/…`. `storage.googleapis.com` serves the
  face finder itself (200, 1,083,786 B). `docs/SIDECAR.md` has what this
  means for restricted networks and for `depth.MATTE_REPO`.
- **The subject finder's fetch on the real Hub** (the 1d builder, Xet off):
  the first progress 5.79 s after the press; one message per 10 MiB chunk
  (huggingface_hub 1.31's `DOWNLOAD_CHUNK_SIZE`), so a cancel landed at 9 %,
  6.3 s in, leaving only `.locks/…lock` and `CACHEDIR.TAG` — no blob, no
  snapshot, `present` still false. The second press fetched all
  114,538,221 B in 2.4 s in 12 messages, sha256 `d39b897c…`, the blob's
  own name.

**The salient box, per item** (BiRefNet_lite fp16 on the CPU provider; the
ONNX input fixed at `[1,3,1024,1024]`, one output `[1,1,1024,1024]`):

| step | time |
|---|---|
| the decode at 1024², 640×360 H.264 | 30–74 ms (the 1d builder) |
| the decode, the 4K HEVC face fixture | 247–550 ms a seek (the 1d builder) |
| the session's build, once | 1.8–2.5 s (the builder); 1.95–1.97 s (the 1d verifier) |
| **the matte** | **7.9–9.3 s** in calls, 5.2–9.0 s standalone, 4 and 8 threads alike (the builder); 5.9–8.4 s warm (the 1d verifier); 8.80 and 8.87 s a call (the fix phase) |
| the cut, the clean and the box | 35–49 ms; 284 ms the first time (the scipy import) |
| six items, the build included | 34.2 s (the builder); 37.3 s, progress at 10.4 / 19.9 / 28.7 / 37.2 s (the 1d verifier) |
| two items of the turned clip, the build included | 16.1 s; 17.2 s |
| one good item and four failing ones, the build included | 8.1 s (the 1d verifier) |
| `salient.int.test.ts`, 9 tests | 69 s; 75.3 s |

Where the boxes land (synthetic clips made in the test; the builder, and
the 1d verifier by hand):

| case | answered | drawn, or found by hand |
|---|---|---|
| a disc of radius 60, centre y 150, x = 120 + 160 px a second, on 640×360 | x 0.2197 / 0.4697 / 0.7197, y 0.252, width 0.1865–0.1875, height 0.332, coverage 0.0492 | x 0.21875 / 0.46875 / 0.71875, y 0.25, width 0.1875, height 0.3333; π·60² of the frame 0.0491 |
| a flat grey frame | coverage 0, box null | — |
| the `rotate=90` remux (probes as turned 270°), sent as 360×640, at 500 ms | {0.252, 0.5928, 0.333, 0.1875}, coverage 0.0492 | drawn upright {0.25, 0.59375, 0.3333, 0.1875}; from the decoder's own 360×640 frame, luma > 128, {0.25, 0.5922, 0.3361, 0.1891} |
| the same clip sent as 640×360 | that item: "is 360×640 upright (turned 270°), but 640×360 was sent"; the rest answered | — |
| one still (1280×720) through salient and through `depth.layers`' `subjectBox` | {0.2588, 0.293, 0.2646, 0.4707} | {0.2594, 0.2931, 0.2641, 0.4708}: within 0.0006 |
| the 4K face fixture | on the person, coverage 0.17–0.58 over 4 frames; at 5000 ms {0.0391, 0.2061, 0.4561, 0.792}, 0.1785 (the helper-rules verifier) | — |

**The subject finder's memory — over the floor machine's budget.** The
helper's resident set while `vision.salient` ran one item through depth's
session, the model from the app's store:

| run | ORT CPU arena | peak a matte (MB) | after the call (MB) |
|---|---|---|---|
| the 1d verifier, three mattes | on (default) | 8,638 / 9,325 / 6,846 | 8,638 / 6,845 / 6,222 |
| the 1d verifier | off | 6,573–9,707 | 1,146–1,397 |
| the helper-rules verifier, the 640×360 disc, two runs | on | 8,044.6 / 8,699.4 | 8,699.4 1.5 s after the answer |
| the helper-rules verifier, the 4K face fixture at 5000 ms | on | 8,648.1 | 8,638.7 1.5 s after the answer |
| the fix phase, two calls on a 640×360 clip | on | 7,701 / 8,578 | 7,095 / 4,958; 4,931 1.5 s later |

- **Peaks of 6.6–9.7 GB**, 7.7–8.7 GB for a session's first matte,
  whatever the arena; the arena decides only what stays. `ru_maxrss`
  8,703 MB (arena on) and 9,812 MB (off), the 1d verifier. The session
  alone, after its build: 396–421 MB; the helper after import: 56 MB.
- Dropping `matte:fp16` from `depth._sessions` under
  `depth._session_lock` took the helper to **294 MB** (the 1d verifier,
  from 8,643) and **155 MB** (the fix phase, from 4,931).
- The decoder beside it: ffmpeg 24.0–30.8 MB on the disc, 389.7 MB on one
  4K HEVC frame; ffprobe 0.3–10.8 MB (the helper-rules verifier).
- On the 8 GB Surface, with Electron at 1–2 GB, one no-face shot would page.
  The gate is a decision in `CLIPS.md` §12.1; nothing calls `vision.salient`
  in a job yet (that is 1f).
- The session is depth's, shared with parallax bakes (one build of
  `model_fp16.onnx` across two salient calls, a bake and two more calls,
  counted by wrapping `InferenceSession`; the 1d verifier). Its lock covers
  the build, not `session.run`, so a bake during an analysis is two of
  these at once.

## 55. The followed crop — the flat sum inside the plan's chain, fps= against the half-frame keys on 29.97/60/VFR, and the two-up stack in the graph (2026-10-13)

For `docs/CLIPS.md` §4.7 (1f's render half: `src/shared/reframe/expression.ts`
and `keys.ts`; `render/plan.ts`, `crop.ts`, `momentFrames.ts`) and its render
check §4.9 (`tests/integration/reframe.int.test.ts`). §4.7 left three
questions open, and the slice's measure phase answered them before the build:
whether a flat sum of a podcast's keys is frame-exact inside
`buildRenderPlan`'s own chain (§52 ran it on a bare crop); whether the
half-frame keys (§45) agree with `fps=`'s rounding on 29.97, 60 and VFR
sources at speed 1 (§4.7 had measured 30 fps alone); and whether §38's
two-up stack is still bit-identical inside the chain. Then come what the
build, its two verifiers and the fix phase found on top, each credited, and
the render check as built. Development Mac, the bundled ffmpeg (4.1.5
package, reporting 4.4) and `@ffprobe-installer`'s ffprobe; the 2018 build
read in its source at `f22fcd4`, not run. The measure phase's scripts and
their outputs are in the session's scratchpad (`m55/`), not committed; the
render check is committed and writes `tests/output/reframe/README.txt`.
Every picture is synthetic.

**The measure phase's media** (`gen.mjs`: raw yuv420p written by node, luma
16/235, chroma flat 128):

```
node gen.mjs <out.mp4> <frames> <rate> <cutsCsv|-> [vf]
  → ffmpeg -f rawvideo -pix_fmt yuv420p -s 1920x1080 -r <rate> -i pipe:0
           -f lavfi -i sine=frequency=440:sample_rate=48000 [-vf <vf> -vsync vfr]
           -map 0:v -map 1:a -shortest -c:v libx264 -preset ultrafast -qp 0
           -pix_fmt yuv420p -g 30 -c:a aac -b:a 128k <out.mp4>
```

| rows | what they carry |
|---|---|
| 0–111 | each source column's 16 px band: its index in a 7-bit Gray code, one bit per 16-row block row |
| 128–287 | each column's 2 px unit: its index in a 10-bit Gray code, the same way |
| 320–703 | the frame's own index (its order in the stream), in a 12-bit Gray code, in 32-row bands across the full width |
| 704–1079 | the shot's identity grey, 40 / 100 / 160 / 220 by shot, mod 4 |

| file | frames | rate | cuts |
|---|---|---|---|
| `src30.mp4` | 3,000 | 30 | 150, at 20s + 10 |
| `p2-30` | 1,100 | 30 | 44, at 13 + 25i |
| `p2-2997` | 1,100 | 30000/1001 | the same 44, at fractions 0.013–0.988 of a 30 fps slot |
| `p2-2997t` | 1,100 | 30000/1001 | 43: 488 and 513 replaced by **500**, whose t·30 is exactly 500.5 |
| `p2-60` | 1,200 | 60 | 39, at 30i + 15 + (i mod 2): 20 of them odd, so exact ties at 30 |
| `p2-60t` | 1,200 | 60 | 45, at 11 + 26i: all odd, residues 1/3/5 mod 6 |
| `p2-vfr` | 1,100 | `-r 120`, vf `setpts=4*N+round(1.2*sin(1.7*N))` | the 44; no frame on a half slot |
| `p2-vfrt` | 1,100 | `-r 120`, vf `setpts=4*N+if(N\,floor(1.5+1.49*sin(1.7*N))\,0)` | the 44, **17** of them exactly on a half output frame; 801 of 1,099 output frames distinct |

The VFR files have a time base of 1/15360. The two-up sources are
`ffmpeg -f lavfi -i testsrc2=s=1920x1080:r=<30|60|30000/1001>:d=2.2 -f lavfi
-i sine=frequency=440:sample_rate=48000:duration=2.2 -c:v libx264 -preset
ultrafast -qp 0 -pix_fmt yuv420p -c:a aac -shortest p3-src<r>.mp4`. The
probes are `ffprobe -v error -select_streams v:0 -show_entries
frame=best_effort_timestamp -of csv=p=0 <f>` and `… stream=time_base`. The
first probe prints an empty line after frame 0, a blank from the filter, so
its count is checked against `-count_frames`' `nb_read_frames`. *(That
blank is the Mac's ffprobe; the win32 package prints frame 0 as `0,`,
§59, so per-frame reads use `-of json`.)* **The first
frame must be at pts 0**: otherwise the mp4's edit list, written in ms,
shifts every pts by −5/15360.

**How a crop's x is read.** Each script is bundled and run as
`node_modules/.bin/esbuild <x>.ts --bundle --platform=node --format=esm
--alias:@shared=./src/shared --outfile=<x>.mjs && node <x>.mjs > <x>.txt
2>&1`. The graph is `filterGraphOf(buildRenderPlan(…).args)`. A tap splits
off right after the clip's crop,
`<crop>,split=2[cm0][tp0];[tp0]crop=64:576:0:128[tapout];[cm0]scale=…`, and
is mapped `-map [tapout] -c:v rawvideo -f rawvideo p1-tap.raw` beside the
plan's own output, through `withGraphFile` (`-filter_complex_script`). The
tap stays in the crop's own yuv420p. Its columns 0 and 1 carry the 2 px code
of the crop's first column, which is the exact x. The lossy export is decoded
with `ffmpeg -i out.mp4 -map 0:v:0 -vsync passthrough -f rawvideo -pix_fmt
gray pipe:1` and read at block centres.

**1. The flat sum is frame-exact inside the plan's chain** (the measure
phase, `part1`). The test is one clip of `src30.mp4`, `buildRenderPlan` at
1080×1920 and 30 fps, crop {656 → 240, 0, 608, 1080}. The clip crop's text
occurs once in the graph (counted). Its `min(240,in_w-out_w)` was replaced by
a flat sum, and nothing else changed. At speed 1 there is no retime, so the
crop is the chain's first filter:

```
[0:v]crop=w='min(608,in_w)':h='min(1080,in_h)':x='max(0,min(<sum>,in_w-out_w))':y='max(0,min(0,in_h-out_h))',
     scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,setsar=1,format=yuva420p,
     setpts=PTS-STARTPTS+floor(0.000000/TB+0.5)[v0]
```

The sum has 300 terms and a base:

- 150 held steps `Δ*gte(t,((f−0.5)/30).toFixed(6))`, one on each cut frame f;
- 150 smoothstep pans `Δ*(p)*(p)*(3-2*(p))`, p = `min(1,max(0,(t-t0)/span))`,
  each running from cut + 4 to cut + 14.

Its x is 22,086 characters and the graph is 22,708 bytes. It was read back
three ways:

- **(a) The tap.** On **3,000 of 3,000** frames, x equals `Math.round(x) & ~1`
  of the same sum evaluated in JS at t = n·512/15360. 1,346 of those frames
  sit on a fractional x, and there are 476 distinct x. The frame index equals
  n on all 3,000.
- **(b) The plan's own lossy output** (H.264 CRF 20 medium; the cover scale
  ×1920/1080 makes the 608 columns 1,081 before the fit's crop):
  - the source index equals n on 3,000 of 3,000 frames;
  - the 2 px code read at output column 2 equals the model on 3,000 of 3,000,
    so a lossy export does not blur the 2 px bits at block centres;
  - the 16 px band fit is within ±1 px on every frame. Its parity cannot be
    resolved from the bands, and ±8 is §4.9's bar;
  - the identity grey is on its own shot on every frame. The levels 40, 100,
    160 and 220 read 30, 100, 170 and 240 after the gray decode's range
    expansion.
- **(c) The tap does not perturb the picture.** The same plan with no tap
  decodes framemd5-identical on 3,000 of 3,000 frames.

At cut − 1, the cut and cut + 1, for 20 cuts (3, 10, …, 136), the tap, the
output's fit and the model agree on all 60 frames. Examples: @70 916 | 704 |
704; @210 640 | 286 | 286; @1050 640 | 1058 | 1058; @2730 640 | 962 | 962.
The pans, raw → read, came out the same from the tap and from the output:

| shot | frames | move | x on each frame |
|---|---|---|---|
| 11 | 214–224 | 286 by −134 | 286, 282.25→282, 272.06→272, 257.06→256, 238.83→238, 219.00→218, 199.17→198, 180.94→180, 165.94→166, 155.75→156, 152 |
| 76 | 1514–1524 | 856 by +84 | 856, 858.35→858, 864.74→864, 874.14→874, 885.57→886, 898.00→898, 910.43→910, 921.86→922, 931.26→930, 937.65→938, 940 |
| 141 | 2814–2824 | 606 by −214 | 606, 600.01→600, 583.74→584, 559.78→560, 530.67→530, 499.00→498, 467.33→466, 438.22→438, 414.26→414, 397.99→398, 392 |

Where `lrint(x)` is odd, the crop cuts at `lrint − 1` (219.00 → 218), which
is §52's `lrint(x) & ~1`. The cost over 3,000 frames, two runs each
(`part1b`):

| crop x | graph file | render | frame-exact |
|---|---|---|---|
| static | 571 B | 15.4 / 14.0 s | — |
| 298 terms (x 21,930 characters) | 22,498 B | 14.9 / 14.8 s | 3,000 / 3,000 |
| 1,198 terms (88,147) | 88,715 B | 16.1 / 16.5 s | 3,000 / 3,000 |
| 2,998 terms (220,580) | 221,148 B | 17.9 / 18.1 s | 3,000 / 3,000 |

**crop snaps x to even only on a subsampled format** (`part1g`). The first
tap ended in `format=gray`. `split`, `crop` and the other common-format
filters share one format list, so the crop itself became gray. x then landed
on `lrint(x)` with no snap on 3,000 of 3,000 frames, and 671 of them were
odd. In the plan, the fit's `scale` breaks the list and the crop keeps the
decoder's yuv420p. So a test that reads a crop must not force a format on
it. y snaps the same way on 4:2:0. A 4:4:4 or RGB source has no snap
(`vf_crop.c`'s hsub; not run on one).

**keyframeExpression cannot be a crop's x** (`nested.ts`). Its nested
`if(lt(t,…))` was placed as the x inside `max(0,min(…,in_w-out_w))` in the
plan's graph, on a 300-frame clip with keys 3 frames apart alternating
300/900, `keyframeExpression(keys, {durationFrames: 300, fps: 30,
startSeconds: 0, fallback: 656, precision: 0})`, bisected over 60–120 keys:

- held keys render at 96 (2,212 characters) and are refused at 97 (2,235);
- smooth keys render at 91 (12,582) and are refused at 92 (12,721).

The error is `[Parsed_crop_2] [Eval] Missing ')' or too many args in
'if(lt(t,9.483333),300,if(…'`. That is one key fewer than §48's opacity
track (97/98 and 92/93), because of the wrapper.

**The built code, re-measured** (the second verifier, on the measure's
`src30.mp4` with its tap; the keys from `followKeys`, the graphs from
`buildRenderPlan`, with the followed clock ahead of the crop):

- 150 held steps: the tap's x equals `cropAt(project, clip, src, n).crop.x` on
  3,000 of 3,000 frames, and the index is n on 3,000 in both the tap and the
  lossy export.
- 49 terms (24 held, 25 pans, 428 distinct x): 3,000 of 3,000 on both.
- `flatSumExpression` at 2,998 terms (x 208,851 characters, graph file
  209,382 B, no `if(`): the tap's x equals `exportPixel(flatSumAt)` on
  3,000 of 3,000 frames, 2,997 of them on a fractional x, in 16.0 s.

**Flat in parentheses is not flat on the stack** (the second verifier, then
the fix phase). The parser's guard of 100 levels never sees a flat sum, but
the tree it builds for `a+b+c…` is a left-nested chain as long as the sum
(`eval.c`'s parse_subexpr loop, :586–598, the same at `f22fcd4`).
Evaluating, verifying and freeing that tree each recurse to its length
(`eval_expr` :303–304, `verify_expr` :640–675, `av_expr_free`). Measured
under `ulimit -s` on the Mac build:

- **The verifier**: SIGSEGV (exit 139) past 7,156–7,210 terms at a 1 MB
  stack, and past 58,125–58,183 at the default 8 MB, about 144 B a term on
  arm64.
- **The fix phase**: at 1 MB, 7,000 flat terms render and 7,300 die; at 8 MB,
  60,000 die. Written as `base+(t1…t1000)+(t1001…)+…`, 60,000 render at
  1 MB.
- **In the plan's chain with the tap**: 9,595 terms in ten groups at a 1 MB
  stack, exact on 3,000 of 3,000 frames (1,594 on a fractional x), where the
  same sum written flat died. At 8 MB both are exact, 20.4 s grouped against
  20.2 s flat.

Hence `FLAT_GROUP`, 1,000 terms. A sum of that length or shorter is
byte-identical to the measured flat shape, and `flatSumAt` adds each group
first, as the tree does. A Windows main thread's stack is 1 MB (MSVC's
default) or 2 MB (MinGW's); the 2018 exe's reserve has not been read.

**2. At speed 1 the crop needs `fps=` ahead of it** (the measure phase,
`part2.mjs <src>`; the plan's §3.4 remedy). With no retime, the crop runs on
each SOURCE frame's own time, pts × tb, and every plain row matched that
source-time model on every frame. The chain's `fps=` then shows on output
slot n the last source frame whose `round_near(t·30)` ≤ n. It rounds
NEAR_INF, `vf_fps.c:81` at `f22fcd4`. So a held step is frame-exact only if
its boundary falls between the frames that `fps=` shows. Each source was
rendered at 1920×1080 → 1080×1920 with a flat sum of held steps plus a
7-frame pan per shot, and the index and the 2 px code were read on every
output frame. There were two chains: **plain** (the plan as it was) and
**`fps=30,` immediately before the crop**. There were three rules for a
cut's key:

- **floor**: `timelineFrameAt` as built, on the shot finder's ms
  (`pts_time` printed `%.6g`, through `msOf`);
- **round**: `Math.round(ms·30/1000)`;
- **exact**: `fps=`'s own slot, `floor((2·pts·30 + den)/(2·den))`, from the
  integer pts.

Cuts are given as on / early / late, plain | `fps=` first; a single number
means every cut was on. "Off the grid" counts the frames whose export x
differs from the grid model (the keys' value at n), under the exact rule:

| source | cuts (ties) | floor | round | exact | off the grid, plain → `fps=` first |
|---|---|---|---|---|---|
| 30 | 44 (0) | 29/15/0 \| 29/15/0 | 44 \| 44 | 44 \| 44 | 0 → 0 |
| 29.97 | 44 (0) | 24/20/0 \| 24/20/0 | 44 \| 44 | 44 \| 44 | 215 (209 mid-pan), up to 12 px → **0** |
| 29.97t | 43 (1) | 24/19/0 \| 23/20/0 | 43 \| 42/1/0 | 43 \| 43 | 205 (199 mid-pan), up to 12 px → **0** |
| 29.97t, in-point 7 | 43 (1) | 24/19/0 \| 23/20/0 | 43 \| 42/1/0 | 43 \| 43 | 205 → **0** |
| 60 | 39 (20) | 19/20/0 \| 19/20/0 | 39 \| 39 | 39 \| 39 | 0 → 0 |
| 60t | 45 (45) | 0/45/0 \| 0/45/0 | 30/15/0 \| 30/15/0 | 45 \| 45 | 0 → 0 |
| VFR | 44 (0) | 23/21/0 \| 23/21/0 | 44 \| 44 | 44 \| 44 | 176 (all mid-pan), up to 8 px → **0** |
| VFRt | 44 (17) | 35/9/0 \| 21/23/0 | 41/2/1 \| 38/6/0 | **43/0/1** \| 44 | 175 (149 mid-pan) → **0** |
| VFRt, in-point 7 | 44 (17) | 35/9/0 \| 21/23/0 | 42/0/2 \| 38/6/0 | **42/0/2** \| 44 | 176 (149 mid-pan) → **0** |

- **The plain chain's late cut on VFRt** is k588, at t·30 = 588.5. Its
  boundary written to 6 dp is 19.616667, which is above the frame's own
  time, so that frame shows the old crop. At in-point 7 the late cuts are
  k163 (at 156.5) and k688 (at 681.5), both boundaries rounding up.
  - The pattern: a half-frame boundary written to 6 dp rounds ABOVE a frame
    time when (2m+1) mod 6 = 1.
- **The round rule misses exact ties.**
  - 29.97t with `fps=` first misses k500: slot 501, key 500.
  - 60t misses 15 of 45. k11, for example, prints 0.183333, giving key 5
    where the slot is 6.
- **Time over about 1,100 frames.**
  - At 30, 29.97 and VFR, the two chains are within ±2 % of each other
    (5.17–5.32 s).
  - At 60, `fps=` first is faster: 3.9–4.2 s plain against 3.2–3.3 s.

**A static crop is unchanged by `fps=` first** (`static.mjs`: the plan as it
was against `fps=30,` before its crop, each `-map [vout] -map [aout] -c:v
rawvideo -c:a pcm_s16le -f framemd5`):

| source | video frames identical | audio packets identical | time, plain / `fps=` first |
|---|---|---|---|
| 30 | 1,098 / 1,098 | 1,716 / 1,716 | 9.6 / 9.7 s |
| 29.97 | 1,100 / 1,100 | 1,719 / 1,719 | 9.6 / 9.7 s |
| 60 | 599 / 599 | 936 / 936 | 6.3 / **5.4** s |
| VFR | 1,099 / 1,099 | 1,718 / 1,718 | 9.7 / 9.6 s |
| VFRt | 1,099 / 1,099 | 1,718 / 1,718 | 9.6 / 9.6 s |

**At other speeds** (`part2s.mjs <src> <2|0.5>`). The retime already puts
`setpts=PTS/s,fps=30` ahead of the crop, so only the plain chain was run.
The rules here are floor; tl-exact, which is `timelineFrameAt` on the exact
ms; and exact, `floor((2·trunc(pts/s)·30 + den)/(2·den))`:

| source | ×2 floor | ×2 tl-exact | ×2 exact | ×0.5 floor | ×0.5 tl-exact | ×0.5 exact |
|---|---|---|---|---|---|---|
| 30 | 36/8/0 | 44 | 44 | 0/44/0, by 1 | 0/44/0, by 1 | 44 |
| 29.97t | 43 | 43 | 43 | 0/43/0, by 1 | 0/43/0, by 1 | 43 |
| 60t | void | void | void | 0/45/0, by 2 | 0/45/0, by 2 | 45 |
| VFRt | 41/3/0 | 44 | 44 | 0/44/0, by 1–3 | 0/44/0, by 1–3 | 44 |

- **60t at 2× is void.** Its shots of 6.5 output frames are shorter than the
  pans, so every rule reads 1/22/22.
- **0.5×: `timelineFrameAt` is early on every cut, even on exact ms.** The
  export shows source floor(n/2), while `sourceFrameAt` rounds n·0.5 half up.
- **`setpts` truncates.** `ffmpeg -t 0.2 -i p2-2997.mp4 -vf
  setpts=PTS/2,showinfo -f null -` prints pts 0, 500, 1001 and 1501: 1001/2 →
  500 and 3003/2 → 1501 (`setpts.c:144`'s D2TS at `f22fcd4`).
- **Ramps were not measured** in this phase (below, from the verifier).

**The shot finder's print.** `ffmpeg -i p2-2997t.mp4 -vf
"select='eq(n\,500)+eq(n\,499)+eq(n\,13)',metadata=mode=add:key=k:value=v,metadata=print"
-an -f null -` prints:

| frame | printed | what it means |
|---|---|---|
| 499 | `pts:499499 pts_time:16.65` | true 16.649967 s, slot 499; Math.round of the printed ms gives 500 |
| 500 | `pts:500500 pts_time:16.6833` | slot 501; Math.round gives 500 |
| 13 | `pts:13013 pts_time:0.433767` | — |

On the 60 fps fixture, frame 11 prints `pts:2816 pts_time:0.183333`: slot 6,
and Math.round gives 5. The integer `pts:` is exact; `pts_time` is not.

**Where the printed pts count from: the file's first timestamp, not the
container's zero** (measured 2026-10-13 on the Mac's 4.4, for slice B's fix
phase; the comments in `shared/reframe/shots.ts`, `types.ts` and
`main/ffmpeg/shots.ts` had said "the container's start"). A 4 s 640×360
clip, red then blue, cut at 2 s (libx264 `-qp 0`, 30 fps), copied two ways
and run through the scene pass's filter
(`-vf "scale=w=320:h=-2,format=rgb24,select='gt(scene,0.3)',metadata=print"`):

| file | `start_time` (ffprobe) | the cut frame (index 60) in the container | printed |
|---|---|---|---|
| the mp4, 1/15360 | 0 | 30720 = 2.000000 s | `pts:30720 pts_time:2` |
| `-c copy` to MPEG-TS, 1/90000 | 1.400000 | 306000 = 3.400000 s | `pts:180000 pts_time:2` |
| the mp4 `-c copy -output_ts_offset 600` | 600.000000 | 9246720 = 602.000000 s | `pts:30720 pts_time:2` |

The verifier's own MPEG-TS copy started at 1.466667 and printed the same
`pts:180000`. Without `-copyts` ffmpeg subtracts the input's `start_time`
before the filters, which is the clock the export's input `-ss` counts on —
so `Shot.startPts` handed to `exportFrameAt` is right as it is on a `.ts`
or `.MTS` file, and nothing downstream may subtract `start_time` a second
time. This answers, for the whole-file pass, part of CLIPS §13's "a camera's
`.MTS` is unmeasured" (a window's seek on MPEG-TS is still §52's problem).

**The arithmetic** (`arith.mjs`, re-run for this section, exit 0). Every
frame of a 30-minute file is taken as a cut. The table counts how often the
key from the finder's ms (`%.6g`, then µs) misses `fps=`'s exact slot on a
30 fps project. Bands are [0, 10), [10, 100), [100, 1000) and [1000, 1800) s:

| source | frames per band | `Math.round(ms·30/1000)` wrong | floor wrong | snapped with the asset's 2-dp rate, wrong |
|---|---|---|---|---|
| 23.976 | 239 / 2,158 / 21,579 / 19,180 | 0 / 2 / 171 / 1,591 | 120 / 1,080 / 10,702 / 8,651 | 0 / 0 / **20,961** / **19,180** |
| 24 | 239 / 2,160 / 21,600 / 19,200 | 20 / 180 / 1,800 / 1,600 (1 in 12) | 140 / 1,260 / 12,600 / 11,200 | 0 |
| 25 | 249 / 2,250 / 22,500 / 20,000 | 0 | 100 / 900 / 9,000 / 8,000 | 0 |
| 29.97 | 299 / 2,698 / 26,973 / 23,976 | 0 / 2 / 222 / 1,999 | 0 / 1,498 / 13,348 / 10,795 | 0 |
| 30 | 299 / 2,700 / 27,000 / 24,000 | 0 | 100 / 900 / 9,000 / 8,000 | 0 |
| 59.94 | 599 / 5,395 / 53,946 / 47,952 | 0 / 4 / 443 / 3,985 | 300 / 2,695 / 26,713 / 21,595 | 0 |
| 60 | 599 / 5,400 / 54,000 / 48,000 | 100 / 900 / 9,000 / 8,000 (1 in 6) | 400 / 3,600 / 36,000 / 32,000 | 0 |

Builder K's `TIE_SLACK` in `keys.ts` takes a printed time that is within its
own print precision of a tie as the tie. It was checked by arithmetic only,
at in-point 0: 24, 25, 30 and 60 fps projects at 1×, 2× and 0.5×; sources at
23.976–60 fps; and an iPhone-style VFR on 1/600. The share of frames keyed
wrong, against plain `Math.floor(x + 0.5)`:

| file length | with the slack | plain rounding |
|---|---|---|
| under 10 s | 0 % | 1.39 % |
| 10–100 s | 0.068 % | 1.43 % |
| 100–1000 s | 0.73 % | 1.86 % |
| past 1000 s | the same as plain rounding | — |

**The built rule, checked against ffmpeg** (the first verifier). Every
source frame of the barcode sources was taken as a cut, run through the
plan's own `-ss`/`-t` seek and `retimeFilter`, and compared with
`exportFrameAt`.

- **The exact-pts path was off on 0 frames in every row:**
  - 29.97 at 2× and in-point 7: 997 cuts;
  - 29.97 at 0.5×: 299 cuts;
  - 29.97t, 60, 60t, VFR and VFRt at 1× and in-point 7: about 1,000 cuts
    each;
  - 30, 60t and VFRt at 2×.
- **The printed-ms path was off on 0 or 1 cut a row.** The misses are the
  near-ties: 29.97 frame 499, and k999 at 2×.
  - k999 by hand: the print 33.3333 s puts its position at 496.4995 and the
    slack adds 0.00306 frames, giving 497. The export shows 496.
- **Without the slack, plain rounding of the printed ms was off on:**
  - 166 of 998 cuts at 60 → 30;
  - 166 or 167 of 998 at 2× on 30;
  - 130 of 998 on VFRt.

  The slack brought all of these to 0, at the cost of k999.

**The verdict per rate** (the measure phase's; the next part says what the
build changed):

| rate | `fps=` ahead of the crop at speed 1 | the cut's key |
|---|---|---|
| 30 | changes nothing measurable: a static crop is bit-identical (video and audio), the times are equal, and the cuts are 44 of 44 under round or exact in both chains. Kept for one shape | exact (round agrees) |
| 29.97, and NTSC rates generally | **required**. Without it, pans drift up to 12 px off the frame grid on 209 of 1,100 frames, and the plain chain's per-source clock disagrees with the moments' pull, which already ran `fps=` ahead of its crop | exact: round is early on the tie (k500) with `fps=` first |
| 60 | both chains are frame-exact on the exact slot. 14–18 % faster with it (599 frames: 3.9 → 3.2 s; static 6.3 → 5.4 s) | exact: round is early on 15 of 45 odd cuts, floor on 45 of 45 |
| VFR | **required**. With half-stamped frames, the plain chain is late on 1 cut of 44 (2 with an in-point), because a 6-dp boundary rounds above the frame's time. Pans drift up to 8 px. With `fps=` first and the exact slot: 44 of 44 on every VFR row | exact |
| speed ≠ 1 | the retime already ends in `fps=` | `floor((2·trunc(pts_rel/s)·fps + den)/(2·den))`; `timelineFrameAt` is early on every cut at 0.5× (1 frame; 2 at 60 fps) |

**3. What the build changed, each measured.**

**`fps=` starts at the slot the first frame rounds to; `start_time=0`
starts it at 0** (the second verifier, then the fix phase). At `f22fcd4`,
`fps=` sets its first output pts from its first frame (`vf_fps.c:220–222`).
So after a seek that lands more than half a slot before the first frame,
the output starts at slot 1. That happens on:

- VFR at in-point 1 (t·30 = 0.5);
- 24 fps footage at three in-points of five;
- 25 fps footage at three of six;
- 29.97 footage at in-points 500–1000 and from 1501.

The clip's `setpts=PTS-STARTPTS` then made clip frame k slot k + 1, with its
crop running at t = (k+1)/30, while every model of the clip read frame k at
k/30. `cropAt` was off the export on 26 of 150 frames, by 960 px on each cut
frame (VFR at in-point 1, and 29.97 at in-point 600; the control, VFR at
in-point 6, was off on 0). The export itself stayed self-consistent: its
keys and its picture were both on t.

`fps=30:start_time=0` (`vf_fps.c:80`, with its offsets set in config_props
at :159–172) outputs slot 0 from the first frame, which makes clip frame k
slot k. So the clock is `fps=${fps}:start_time=0`, ahead of every followed
crop at every speed. At speed 1 it stands in for `fps=`; at other speeds it
comes after the retime's own `fps=`. reframe.int's rows at VFR in-point 1,
at 1× and at 0.5×, are within 1 px of the model on every frame. With
`start_time` dropped they read "frame 29: 1136, model 176".

With this clock ahead of the crop, `n` counts slots from 0 and n/fps is t,
so keying on `n` renders the same.

**The seek is rounded into the time base too** (the first verifier). ffmpeg
holds `-ss` in µs and rescales it into the stream's time base, rounding to
nearest. At a 25 fps project on a 1/15360 file, an in-point is 614.4 ticks a
frame. At two in-points of five it rounds up, and an exact tie (a 30 or 60
fps source's frame k ≡ 3 mod 6) then goes DOWN a slot, where the printed
path's slack sends it up.

- **Counted against ffmpeg, the printed path:**
  - in-points 72 and 22: 159 of 958 cuts a frame late;
  - in-point 31, whose seek rounds down: 0;
  - 2× at in-point 28: 80 of 958;
  - a 60 fps source at in-point 72: 85 of 1,024.
  - A random-clip property test agreed: 48 of 3,386 cuts on 30 fps sources
    were wrong, every one at a 25 fps project.
- **Re-measured by the fix phase:** after `-ss 2.88` (in-point 72),
  `fps=25:start_time=0` first shows source frame 231 (pts 118272) on slot
  120. The exact path says 120 and the printed path says 121.

24, 30 and 60 fps projects seek exactly on 1/15360, 1/30000, 1/600 and
1/90000 files. The exact path rounds the seek as ffmpeg does, so 1b's
`Shot.startPts` with the track's time base is **required** for 25 and 50 fps
projects.

**A ramp's `T-STARTT` counts from the first frame kept, not the in-point**
(the first verifier, then the fix phase). `rampVideoFilter` measures source
time from STARTT, which is up to a source frame past the seek when the seek
falls between frames. The test took every source frame as a cut, through
the followed chain's head:

| source, in-point 7 | ramp | cuts off the in-point's clock |
|---|---|---|
| VFR | 1 → 0.5 | 721 of 721 |
| VFR | 0.5 → 2 | 869 of 972 |
| VFR | 2 → 1 | 846 of 1,008 |
| VFR | 0.25 → 4 | 662 of 1,012 |
| 29.97 | the four ramps | 5–10 of about 1,000 |

The VFR misses were by up to 5 frames.

By hand, 29.97 with a ramp of 1 → 0.5 at in-point 7, duration 1000, k43:

- the first kept frame is k7, 7 ticks past the seek;
- from the in-point, T = 1.201433 s gives 36.5009 frames, slot 37;
- ffmpeg's T − STARTT = 1.201200 gives 36.4937, slot 36, which is what was
  measured.

Written with `T`, which is seek-relative after `-ss`, every row was 0 off,
on 30 and 60 fps sources too and at in-point 0. A followed clip's ramp is
written that way (`followedRetime`); an unfollowed one keeps speed.ts' own
form.

**The pull's command line.** The moments' pull put the whole clip's sums in
its `-vf`, which `execFile` spawns with no graph file. For a 20-minute clip
with a cut every 4 s and a pan in each shot, that was 46,001 characters (the
second verifier counted 45,989, and 37,062 for a 10-minute two-up). Windows
refuses anything past 32,767 (§47). `windowSum` keeps only the terms that
change a pulled frame. The `-vf` is then under 2,000 characters at any
length, the quoted argv under 4,000, and every pulled frame's value is the
whole sum's to the last bit.

**4. The two-up stack in the graph loses the clip's last frame** (the
measure phase, `part3.mjs`). The plan's own crop was replaced by
`split=2[r0a][r0b];[r0a]crop=w='min(608,in_w)':h='min(540,in_h)':x=…:y=…[r0t];[r0b]crop=…[r0u];[r0t][r0u]vstack`.
The plan's own `scale…increase,crop=1080:1920,fps=30,setsar=1,format=yuva420p,setpts`
and overlay followed it. Each run rendered 60 frames at 1080×1920 from the
testsrc2 sources at 30, 29.97 and 60 fps with `-map [vout] -map [aout] -t
2.000000 -c:v rawvideo -c:a pcm_s16le -f framemd5`, compared over dts, pts,
duration, size and hash.

There were four variants:

- the single crop, 608×1080 at 656;
- the halves at (656, 0) and (656, 540);
- a static two-up, top (400, 100) and bottom (1000, 300);
- keyed: each half's x and y held by `gte(t,0.983333)` steps, from the
  halves of the single crop to the static two-up at frame 30.

Each variant was run plain, with an `ass` caption (`subtitlesPath`,
shaping=complex, one Dialogue over 0–2 s), with the baked band
(`captionOverlay`: an ffconcat of a 1080×200 RGBA PNG at y 1500), and with
`fps=30,` first. The keyed chain:

```
[0:v]split=2[r0a][r0b];
[r0a]crop=w='min(608,in_w)':h='min(540,in_h)':x='max(0,min(656-256*gte(t,0.983333),in_w-out_w))':y='max(0,min(0+100*gte(t,0.983333),in_h-out_h))'[r0t];
[r0b]crop=w='min(608,in_w)':h='min(540,in_h)':x='max(0,min(656+344*gte(t,0.983333),in_w-out_w))':y='max(0,min(540-240*gte(t,0.983333),in_h-out_h))'[r0u];
[r0t][r0u]vstack[,tpad=stop_mode=clone:stop=1],scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,setsar=1,format=yuva420p,setpts=…[v0]
```

| source | runs | the halves equal the single crop, as §4.7 specified it | with `,tpad=stop_mode=clone:stop=1` |
|---|---|---|---|
| 30 | plain, +ass, +baked band, +`fps=` first | **59 / 60** (frame 59 differs) | 60 / 60 |
| 29.97 | the same four | **59 / 60** | 60 / 60 |
| 60 | plain, +ass, +baked band | 60 / 60 | 60 / 60 |
| 60 | +`fps=` first | **59 / 60** | 60 / 60 |

- **The keys and the control held in every row**, with the tail and without:
  - keyed frames 0–29 equal the single crop, 30/30;
  - keyed frames 30–59 equal the static two-up, 30/30;
  - the static two-up equals the single crop on 0 of 60 frames (the control).
- **Without the tail, frame 59 is the bare black canvas.** Its md5 is
  `9b2c4088acb2c896d5d79adbe4b893ac`, the same as `ffmpeg -f lavfi -i
  color=c=black:s=1080x1920:r=30:d=0.034,format=yuv420p -frames:v 1 -c:v
  rawvideo -f framemd5 -`. The clip vanishes on its last frame.
- **Isolated** (`ffmpeg -ss 0 -t 2.000000 -i p3-src30.mp4 -filter_complex
  "[0:v]<g>,showinfo[o]" -map "[o]" -f null -`):

  | g | frames | last pts |
  |---|---|---|
  | `split=2[a][b];[a]crop=608:540:656:0[t];[b]crop=608:540:656:540[u];[t][u]vstack,fps=30` | 59 | 1.93333 |
  | the same without `fps=30` | 60 | — |
  | `crop=608:1080:656:0,fps=30` | 60 | 1.96667 |
  | the stack with `,tpad=stop_mode=clone:stop=1` before `fps=30` | 60 | — |

- **The mechanism** (measured on the Mac; read at `f22fcd4`, where the code
  is the same): vstack's framesync signals EOF with AV_NOPTS_VALUE
  (`framesync.c:98`). `fps=` then drops the frame it was holding, because
  that status pts is not past its next (`vf_fps.c:239–240`). After the crop,
  the fit and the two caption paths make no difference; the trailing `fps=`
  does.
- **The pull** (`prepass.mjs`: `momentFrameArgs`' `-vf` with the crop moved
  after its `fps=30`):

  ```
  fps=30,split=2[r0a][r0b];[r0a]crop=…[r0t];[r0b]crop=…[r0u];[r0t][r0u]vstack,
  tpad=stop_mode=clone:stop_duration=0.333333,trim=start_frame=25:end_frame=35,setpts=PTS-STARTPTS,
  scale=w='trunc(iw*min(1,2160/max(iw,ih))/2)*2':h='trunc(ih*min(1,2160/max(iw,ih))/2)*2':flags=bicubic,format=rgba
  ```

  A 10-frame window from frame 25, across the switch, read 10 of 10 at 30,
  29.97 and 60: the halves equal the single crop, and the keyed frames equal
  the single crop before 30 and the two-up from 30. A 5-frame window from
  frame 55, with the clip's last frame, read 5 of 5. The pull's own tpad
  keeps the last frame.
- **Cost** (`cost2up.mjs`, 3,000 frames to H.264): the single crop 13.0 /
  13.6 s, the two-up with the tpad 13.7 / 14.0 s (+3–6 %).
- **Formats.** A yuv420p10le source (`ffmpeg -f lavfi -i
  testsrc2=s=1920x1080:r=30:d=0.5 -pix_fmt yuv420p10le -c:v ffv1 src10.mkv`)
  stays yuv420p10le through split, crop, vstack and tpad (`showinfo`). At
  `f22fcd4`, tpad's formats come from `ff_draw_supported_pixel_formats`,
  whose `ff_draw_init` accepts depths 8–16 (`drawutils.c:198`, read).
- **Builder R's new finding:** the render check's VFR source keeps the
  two-up's last frame even without the tpad; 30, 29.97 and 60 lose it. So
  the tpad stays.
- **The built code, re-measured** (the second verifier: `followKeys` and
  `buildRenderPlan` on the testsrc2 sources, with a four-shot track whose
  shot 4 is two-up):
  - before the two-up cut, the frames are bit-identical to the same clip
    with no two-up: 40/40, 40/40 and 41/41;
  - the last frame is a picture;
  - with `vstack,tpad=…,` replaced by `vstack,` in the graph, the last frame
    is the black canvas at all three rates, and 59 of 60 frames equal the
    built output;
  - a freeze on a two-up frame (`hold`, so static halves, the clock and the
    split) renders 30 frames, one picture, none black.

**5. The render check, as built** (`tests/integration/reframe.int.test.ts`
→ `tests/output/reframe/`: 34 tests, 83 s on the Mac when re-run at
`0fbf9cc` for this section, all passed).

The media (`tests/fixtures/reframe/media.ts`):

- 1920×1080 frames written raw by node, stored with `-c:v libx264 -preset
  ultrafast -qp 0 -pix_fmt yuv420p -g 30`, with a 440 Hz tone as AAC in MP4.
- The column code (16 px bands, 7-bit Gray, one bit per 16-row block row)
  runs in strips of 112 rows every 270 rows.
- The row code is the same, turned, in strips of 112 columns every 256
  columns, so a 608×540 half reads its own x and y.
- Luma codes are 48/200 on a 124 field, so no pixel clips through the pull's
  RGBA.
- Each shot has its own chroma (U, V): 112/112, 144/112, 112/144 and
  144/144.
- The VFR source is `-r 120 -vf setpts='4*N+if(N,floor(1.5+1.49*sin(1.7*N)),0)'
  -vsync vfr`.

The track is hand-built (`track.ts`):

- shot 1: one face at x 0.25;
- shot 2: one face at x 0.75;
- shot 3: a face drifting 0.3 → 0.6, a pan of 948 ms;
- shot 4: one face at x 0.5, or for the two-up, faces at x 0.2 (y 0.35) and
  x 0.8 (y 0.55).

The clip sits at timeline frame 15 with in-point 6, 210 frames, in a 30 fps
project. The path is `followKeys` → `buildRenderPlan` → `withGraphFile` →
the bundled ffmpeg. Every frame is decoded in order and read: x and y are
fitted to the codes, and the shot comes from the chroma. The tolerance is
±2 px on the Mac and ±8 elsewhere.

| source | frames, time base | cuts (source frames) | 9:16 and 1:1 cut frames (clip) | 2× cut frames | worst \|read − model\|: 9:16 / 1:1 / 2× / two-up |
|---|---|---|---|---|---|
| 30 | 225, 1/15360 | 29, 61, 165 | 23, 55, 159 | 12, 28, 80 | 1 / 0 / 1 / 1 px |
| 29.97 | 225, 1/30000 | 30, 60, 165 | 24, 54, 159 | 12, 27, 80 | 1 / 0 / 1 / 1 |
| 60 | 450, 1/15360 | 61, 120, 331 (61 and 331 are exact ties at 30; `fps=` rounds them up) | 25, 54, 160 | 12, 27, 80 | 1 / 0 / 1 / 1 |
| VFR | 225, 1/15360 | 30, 62, 169 (30 and the frame after it on half slots after the seek) | 25, 56, 163 | 12, 28, 82 | 1 / 0 / 1 / 1 |

- **The ties are asserted from the probed pts**, not only stated in
  comments. A test checks them in integers, with a non-tie control (30 fps
  cut 29).
- **Every cut on every source:** cut − 1 shows the old shot's chroma at the
  old crop, and the cut frame shows the new shot's at the new crop:
  - 9:16: 176 | 1136, 1136 | 272, 848 | 656;
  - 1:1: 0 | 840, 840 | 36, 612 | 420.
- **The pans.**
  - At 9:16 on 30 fps, 272 → 848 over clip frames 114–143, as read: 272,
    274, 281, 290, 305, 321, 341, 362, 387, 413, 440, 469, 498, 528, 560,
    590, 621, 650, 680, 708, 734, 759, 780, 798, 816, 831, 840, 846, 848.
  - At 1:1, 36 → 612: 36, 40, 56, 78, 108, 144, 184, 230, 276, 324, 372,
    418, 462, 502, 538, 568, 592, 606, 612, the same on all four sources.
  - At 2×, the pan is checked frame by frame too (`checkPan` since the fix
    phase).
- **The two-up at its cut, all four sources:** the top half reads (81, 162)
  on the left face and the bottom half (1232, 378) on the right face, against
  the path's (80, 162) and (1232, 378), both in shot 4's chroma.
  - On cut − 1 the single crop holds: (848, 0) and (848, 540).
  - Shot 2 inside the two-up clip against the same frames of a clip with no
    two-up: **0.000** levels on frames 30–49. The bar is exactly 0 on the
    Mac and ≤ 1 elsewhere.
  - The last frame (209) has mean luma 115.5 / 130.0 and is shot 4: kept.
- **The sound:** 360,448 samples. The worst second difference is 0.0053, at
  sample 24,000, the clip's start; the unreframed export's own is the same
  0.0053. The A/V start is 0.00 ms in both.
- **The moments across a cut**, pulled through main's `extractMomentFrames`
  on every source: the pulled x equals the rendered x within 1 px, and the
  shot is the same on 10 of 10 frames a row. The mean difference from the
  render's frame beneath:
  - 9:16: 0.38 levels before the cut, 0.62–0.63 after;
  - the two-up's one stacked pull: 0.59–0.60 before, 0.52–0.53 after.
- **The fix phase's rows:**
  - **VFR at in-point 1**, where the first frame is half a slot past the seek
    so `fps=` alone starts on slot 1. At 1×: cuts on clip frames 30, 61 and
    168. At 0.5×: 59, 122 and 336. Within 1 px on 210 and 420 frames.
  - **A ramp, VFR at in-point 1, 1 → 0.5.** The first kept frame is 256 ticks
    past the seek. The cuts read on clip frames 31, 66 and 215, which is the
    `T` clock; `T−STARTT` would put them on 30, 65 and 214. Within 1 px over
    291 frames, with a moment across a cut.
  - **Many cuts:** 113 shots of 2 frames give 109 held keys, and the graph
    is 2,768 characters through its file: 109 jumps read, 0 frames off.
  - **A grouped sum:** 1,103 terms in 2 groups (x 23,377 characters), 210
    frames, worst 1 px.
- **An independent re-read** (the first verifier, by a different method: SAD
  template matching against its own re-synthesis of the source luma, the
  median chroma, and its own frame model from the probed pts):
  - 0 shot mismatches on 3,000 clip frames;
  - 0 px from the grid model on every frame, pans and both halves' x and y
    included;
  - every export x even;
  - template residual ≤ 1.50 levels;
  - all 80 pulled PNGs the same shot and position as the render's frame
    beneath.
  - The README's odd readings (81, 273, 849, 1137, 657) are the test
    reader's ±1, not the crop's.
- **The mutations that changed the picture, and what the check read**
  (builder R and the fix phase):

  | mutation | what the check read |
  |---|---|
  | §3.2's boundary reverted | 30 fps clip frame 23 shows shot 2 at the old x 176 |
  | the keys compiled from the clip's start | 128 frames off |
  | keyed on `n`, with `fps=` first also removed | the 60 fps keys at half time, 183 frames off |
  | the pull's crop left after its trim | 176 pulled against 1136 rendered |
  | the bottom crop given the top's keys | the bottom half reads the left face's (81, 162) |
  | `keyframeExpression` in place of the sum | the 110-key export refused, "Missing ')' or too many args" |
  | the stack dropped | about 200 frames off |
  | `fps=` ahead of the crop removed | VFR's half-stamped cut shows the old crop; pans up to 30 px off |
  | the tpad removed | frame 209 black (luma 16.0) at 30, 29.97 and 60 |
  | `start_time` dropped | "frame 29: read x 1136, model 176" |
  | a ramp on STARTT | "frame 30: shot 2 shown at x 177, its path is 1136" |
  | a group missing its last term | the grouped row fails |

**6. The floor.** Read at `f22fcd4`, not run:

| what | where |
|---|---|
| `max`, `min`, `gte` | `eval.c` :440, :441, :443, evaluated at :309, :310, :313 |
| `crop`, `fps`, `setpts`, `split`, `tpad`, `trim`, `vstack` | `allfilters.c` :176, :223, :336, :351, :372, :376, :391 |
| `split` / `vstack` | `split.c:123`; `vf_stack.c:368` |
| `fps`'s `start_time` / `round` (NEAR_INF) | `vf_fps.c:80` (offsets :159–172) / `:81` |
| `tpad`'s `stop` / `clone` / `stop_mode` | `vf_tpad.c` :54 / :57 / :58 |
| crop's per-frame x and y, `lrint`, the clamp, the low bit cleared | `vf_crop.c` :130, :263–281 |
| framesync's EOF with no pts; `fps=`'s drop on status | `framesync.c:98`; `vf_fps.c:239–240` |
| `setpts`' truncating D2TS | `setpts.c:144` |
| `-filter_complex_script`, which every render's graph goes through (§47) | `fftools/ffmpeg_opt.c` :3109, :3478 |

The 2018 code was diffed against n4.4, which the Mac reports. tpad is the
same apart from `av_cold`, and fps differs by one `*again = 1` scheduling
line. framesync's EOF is the same; its time base differs only for inputs
whose time bases differ (both halves here are on one). crop's per-frame
evaluation, clamp and snap are the same.

`sgn` first ships in 4.3 (absent from `eval.c` at `f22fcd4` and n4.2), and
the Mac's build accepts it. `randomi` first ships in 7.0, and the Mac's
build refuses it. Both are on the floor scan's blocklist. Nothing else in
`eval.c`'s function table is newer than `f22fcd4` (names diffed against
n7.1). xstack and `clip()` are both present at `f22fcd4`.

**Dated, not run, on the 2018 build: everything above.** Windows CI's
reframe.int is the run. It covers the four sources at 9:16, 1:1, 2× and the
two-up; the flat sum's `gte`, `min` and `max` in a crop's x on the 2018
parser; `fps=…:start_time=0` and its slots on media written by the 2018
muxer; speed 2's truncating `setpts`; the two-up's tpad keeping the last
frame; the slot-1 rows; a followed ramp; 110 held keys and a 1,103-term
grouped sum through the graph file; and the pulls' labelled split/vstack
inside `-vf`. It does not reach sums past about 1,100 terms (2,998 flat and
9,595 grouped are the Mac's alone), the stack depth, the pull's length on a
real long clip, smooth slow motion or 10-bit sources.

## 56. The subject analysis as a job, and the followed crop on a playing element (2026-10-13/14)

For `docs/CLIPS.md` §4.7's slice B (the job, `src/main/reframe/analyse.ts`;
the preview's frame rule, `src/shared/reframe/playback.ts`) and §4.9's
harness check (`src/renderer/src/harness/reframeCheck.ts`). Development Mac,
inside the sandbox, which has no Metal device (§37, §54): the helper's worker
ran its stand-in detector (`FORGE_FACES_WORKER_FAKE=colour`, which boxes
saturated colours), so everything here is the real shot finder, the real
helper, its worker and its ffmpeg, and not the face finder's own cost. That
is the user's run (CLIPS §4.10). Each number names who measured it: the job's
builder, the three verifiers, the fix phase, or the recorder re-running both
checks at `d8baa57` on 2026-10-14. No new filter shape: the face pass's
`fps=5:round=up` is §54's, the pts' origin §55's.

**The real detector, on the user's Mac** (2026-10-14, 06:42 and 06:46,
from the app's Terminal tab, outside the sandbox, `FORGE_REFRAME_REAL=<file>
npx vitest run tests/integration/reframeJob.int.test.ts`; the helper on
`sidecar/.venv` with mediapipe 0.10.35, the face finder seeded from
`sidecar/.venv-faces/models/`; the job's own stage clock):

| clip | probe | shots | faces | reduce | total | shots found | samples (2/s) | with a face | two | track |
|---|---|---|---|---|---|---|---|---|---|---|
| `j4aoo1qbGoE` from the ten-link set, downloaded whole: 1920×1080 H.264, 23.98 fps, 613.8 s, time base 1/24000 | 0.02 s | 23.19 s | 20.48 s | 0.01 s | **43.71 s** | 162 | 1,228 | 893 | 153 | 114,160 B |
| the face fixture: 3840×2160 HEVC, 30 fps, 26.6 s, time base 1/600 | 0.01 s | 8.86 s | 9.29 s | 0.00 s | **18.16 s** | 1 | 54 | 40 | 0 | 4,380 B |

So a 10-minute 1080p clip is analysed in 44 s on the M1 Pro, 14× realtime,
against CLIPS §4.10's 90 s bar; 4K HEVC runs at about 0.7× realtime, the
scene pass and the face pass each decoding the whole file once (the 4K
decode is the cost, as §37 and §54 measured: here 8.9 s for the scene pass's
320-wide rgb24 scan and 9.3 s for the face pass's 640-wide stream at 5 fps,
of 26.6 s of footage). Not measured: the helper's peak RSS in these runs,
and the Surface.

**The job on a synthetic clip** (`tests/integration/reframeJob.int.test.ts`,
which writes `tests/output/reframe-job/README.txt`). The clip is made in the
test: 6 s of 640×360 at 30 fps (mp4, 1/15360), lossless 4:4:4 (libx264
`-pix_fmt yuv444p -qp 0`, each square through `overlay=…:format=yuv444`, so
the colours stay saturated), three shots cut at 2 and 4 s on their
backgrounds, a 64 px red square moving through each and a 96 px blue one
beside it in the third. The job's own timing (`jobs.timing`):

| run | probe | gate | shots | faces | reduce and write | total |
|---|---|---|---|---|---|---|
| the builder, 2026-10-13 | 8 ms | 1 ms | 181 ms | 178 ms | 2 ms | 370 ms |
| the fix phase, 2026-10-14 (a busy machine) | 13 ms | 1 ms | 459 ms | 982 ms | 12 ms | 1,469 ms |
| the recorder, `d8baa57` | 8 ms | 1 ms | 177 ms | 175 ms | 1 ms | 361 ms |
| the critic, `f73416e` | 7 ms | 0 ms | 180 ms | 173 ms | 1 ms | 362 ms |

- On 6 s of 640×360 the scene pass and the face pass cost about the same, and
  the probe, the gate, the reduction and the write are noise. Nothing here
  says what a 10-minute 1080p file costs: the scene pass was 2.86–3.06 s for
  60 s of 1080p (§52), and the face pass on 4K HEVC is decode-bound (§54).
- The track: 3 shots at pts 0, 30720 and 61440 on 1/15360 (each ffprobe's
  `best_effort_timestamp` for its frame); 12 samples at 0, 400, 1000, 1400 …
  5400 ms, each box one source frame's within 1 px, each the frame on screen
  at its label (offset 0; +2 frames before `round=up`, §54); 1,776 B at
  `11670-<mtime>-v1.json` (1,755 B in the builder's run, before the fix phase).
- **From disk**: the same file again answers `cached: true` in 8 ms (27 ms in
  the fix phase's run, 9 ms in the critic's), with no scene pass and no worker. A track on disk cut
  at another threshold or another shortest shot, or reduced from another
  face-track version or one with no version, is analysed again, with exactly
  one scene pass.
- **The gate first**: without the face finder on disk the job fails
  `model-missing` with no scene pass, no worker and nothing fetched (a dead
  proxy set, the models folder still empty after); with no helper — an
  interpreter that is not there, or a bare venv where `vision.faces` is
  degraded — `no-helper` before any scene pass.
- **The methods asked** (a stand-in helper client recording them): a whole
  job asks `vision.facesModel` and `vision.faces` and nothing else — no
  salient, no ground (§16.35).
- **Progress** stays inside each stage's range, never goes back, and never
  reads 1 while running. The stages seen are "finding the shots", then
  "finding faces": the queue drops a report within 150 ms of the last, and
  the reduction's 1–12 ms never shows.

**Cancelling it:**

| where | who | the bar at the press | cancelled after | what was left |
|---|---|---|---|---|
| mid-faces, the real helper | the builder; the fix phase; the recorder; the critic | 0.228 | 27 ms; 28 ms; 26 ms; 26 ms | the worker and its ffmpeg gone (`process.kill(pid, 0)`; `ps` is blocked here), nothing written, no part file in the helper's cache, `ping` answered; a job queued behind it cancelled without running |
| mid-shots, 120 s of 720p, a stand-in client | the job's verifier | 0.021 | 5 ms | the scene pass's ffmpeg ended by SIGKILL; collect answers `failed`/`cancelled` |
| mid-shots, a 20 s 4K clip, a stand-in client | the fix phase (two runs); the recorder; the critic | 0.033, 0.014; 0.033; 0.033 | 27 ms, 26 ms; 26 ms; 26 ms | the scene pass's ffmpeg exited non-zero |

Without the abort signal handed to `findShots` the job read cancelled only
when the scene pass ended on its own: 3,086 ms on the verifier's 120 s clip,
1,758 ms in the fix phase's test against its 1 s bar. Without it on the faces
request, 3.97 s against that test's 1 s bar (the builder's mutation). Both are
pinned.

**The followed crop on a playing element** (§4.9's harness check, the harness
page on :5199, a fronted Chromium tab, 1510×1017 at dpr 1). The video is one
the check records in the page with MediaRecorder: 6 s of 640×360 at 30 fps,
webm, 16 px columns 9° of hue apart, so a crop that moved sideways reads as
moved. Each frame the element presents is read through
`requestVideoFrameCallback` once the preview has painted: its `mediaTime`
through `exportFrameAt` is the element's clip frame, the store's playhead is
the other, and near each cut the Output is compared with the source frame
drawn through each frame's crop (mean |difference| over RGB, 0..255). The
preview re-seeks an element more than 0.18 s from the playhead
(`Preview.tsx` `DRIFT_TOLERANCE`).

| run | as it plays: frames, drift (playhead − element) | nudged ±3 frames through the cuts: frames, drift | near-cut frames whose two crops differ | drawn at the element's frame |
|---|---|---|---|---|
| the builder, 2026-10-13 | 177, 0 on every frame | 174, −3..+5 | 7 | 7 (0.79–1.01 against 73.8–107.0) |
| the UI verifier, three runs | 176–177; 0..+1 (mean 0.51), −1..0, 0..0 | 175–177, −3..+5 | 1 as it played (element 119, playhead 120); 6 and 4 nudged | all (0.81 against 74.7; 0.79–0.92 against 74.2–107.0) |
| the fix phase, after `e0472d9` | 0..+1 | −3..+6 | — | all |
| the recorder, `d8baa57` | 177, 0 on every frame | 177, −3..+5 (mean −0.56) | 4 | 4 (0.65–0.68 against 74.4–107.0) |
| the critic, `f73416e` (1482×870) | 175, 0..+1 (mean 0.78) | 175, −3..+5 (mean 1.47) | 2 as it played, 8 nudged | all (0.34–0.40 against 74.0–106.9) |

- In the harness the element and the playhead keep step to within a frame,
  so playing alone the two rules almost never disagree; the nudge is what
  makes them. A fixed +0.1 s nudge was lost (a play can start with the
  element already 4 frames ahead), so the check sets a target drift instead.
- Where they disagree, the picture is the element's frame and so must the
  crop be: reading it from the playhead would put the new shot's crop on the
  old shot's last frames, or the reverse, for as many frames as the drift.
  Under a real decoder's load the drift may be larger (up to the 0.18 s
  re-seek); the rule does not depend on its size.
- **Scrub on, a clip with no sound**: stopping playback left the element
  playing to the end of its file behind the stopped playhead (`stillPlaying`
  true on every pass before `e0472d9`; one compare failed by 3.4/255 until the
  check paused the element itself). Only a sounding element got the scrub
  burst that pauses it; `scrub.ts` `leftToScrubBurst` now leaves only those
  to it, and `stillPlaying` is false on both passes.
- **Paused at 0.5×, not measured on screen** (arithmetic, pinned in
  `tests/reframePlayback.test.ts`): the cut's key is on clip frame 58 (2 ×
  source 29); paused at 57 the crop is the old shot's (x 176) while
  `sourceFrameFor` seeks the element to source 29, the new shot's first. One
  frame per cut shows the new picture through the old crop. Open (CLIPS
  §4.7's slice B Left).

**An export at another canvas** (the store's builder, on `buildRenderPlan`'s
text). A 16:9 project with a followed 1920×1080 clip, exported at 1080×1920:
before `followCanvas`, `crop=w='min(1920,in_w)'…` (the 16:9 project has
nothing to follow) and then `scale…decrease,pad`, letterboxed; after,
`fps=30:start_time=0,crop=w='min(608,in_w)'…` with the 9:16 keys
(`+960*gte(t,0.750000)`), the text the 9:16 project's own chain has; at
720×1280 the same crop. No new shape: §55's, at the export's canvas.

## 57. The AI helper's pack — the pinned archives read (row 26), the lock and its completeness check, one helper process, and the protocol's encoding under -E (row 38) (2026-10-14)

For `docs/CLIPS.md` §3a.1 and §3a.2, Step P's slice A (`f39a47a` …
`4dae71d`, not pushed). Development Mac (M1 Pro, macOS 26.5.2), inside the
dev sandbox: no Metal (§37, §54), and the macOS trust store unreachable
from pip (OSStatus −26276). No filter shape is added: nothing
here reaches a render. Each number names who measured it: the sources'
builder (row 26 and the lock), the helper's builder (row 38, the client,
the worker), three verifiers (the pins and the lock; the order and the one
process; the slice against the plan), the fix phase, or the recorder (the
test counts at `4dae71d`). The plan's own numbers, from PyPI's JSON, byte
ranges and its reviewers, are in CLIPS §3a.1; this section is what a
download, a run or a test measured.

### Row 26: the pinned interpreter archives, read

**The download** (the sources' builder; both re-hashed by a verifier):

    curl -L --fail -sS -o row26/<mac|win>.tar.gz \
      -w '%{url_effective} %{http_code} %{num_redirects} %{size_download} %{time_total}' \
      https://github.com/astral-sh/python-build-standalone/releases/download/20261001/<asset, + as %2B>

| archive | answered | bytes | time | `shasum -a 256` |
|---|---|---|---|---|
| Mac, `…aarch64-apple-darwin-install_only_stripped.tar.gz` | 200 after one redirect to `release-assets.githubusercontent.com/github-production-release-asset/162334160/f66ebd77-…` | 26,680,498 | 1.12 s (23.7 MB/s) | `69e48cd7f54261df5b6abbd374f69fe6e496fa781d271592aeef49cd5ffbea6c`, the pin |
| Windows, `…x86_64-pc-windows-msvc-install_only_stripped.tar.gz` | 200 after one redirect to `…/162334160/e346795a-…` | 23,227,899 | 1.18 s (19.7 MB/s) | `b7ff8b700995379e425b39abce9b087d84a45aa265ea465c0069c2747ea5b2ea`, the pin |

- `objects.githubusercontent.com` was never contacted.
- `xattr -l` on both: `com.apple.provenance` only, no `com.apple.quarantine`
  (a curl download; a browser's is row 31's).
- GitHub's release API, read by a verifier through `pack_lock.py`'s own
  `check_github()`: `20261001`, published 2026-10-01T22:37:31Z, both assets
  equal to the pins by size, `digest` and `browser_download_url`.

**The tar streams.** `python3 -I census.py <archive>` walks the gunzipped
stream's 512-byte headers itself and cross-checks with `tarfile` (the
builder; a verifier's own walk gave every number again):

| | Mac | Windows |
|---|---|---|
| tar stream (= the gzip trailer's ISIZE) | 69,373,952 B | 63,301,120 B |
| the plan's reading, the `20261013` build | 69,430,272 B (this build 56,320 B less) | 63,299,584 B (this build 1,536 B more) |
| members | 1,698: 1,689 regular files, 9 symlinks | 2,190, all regular files |
| sum of the members' sizes | 68,060,050 B | 61,643,159 B |
| names over 100 characters | 9, all through the ustar prefix field: eight `pip-26.2.1.dist-info` licence files and `pip/_vendor/urllib3/contrib/emscripten/emscripten_fetch_worker.js` | 6, all through the prefix field: pip `.pyc` |
| longest member | 106: `python/lib/python3.14/site-packages/pip-26.2.1.dist-info/licenses/src/pip/_vendor/cachecontrol/LICENSE.txt` | 105: `python/Lib/site-packages/pip/_internal/resolution/resolvelib/__pycache__/found_candidates.cpython-314.pyc` |
| longest directory | 97 | 86 |
| modes | 1,670 × 0664, 19 × 0775 | 2,176 × 0666, 14 × 0777 |

- Both are POSIX ustar (`ustar\0` `00`) ending in two zero blocks, with **no
  PAX** `x` or `g` record, **no GNU** `L` or `K` record, **no hard link**
  and **no directory entry**.
- Owner 0:0 (root); every member's mtime 1704067200 (2024-01-01T00:00:00Z).
- No name illegal on Windows, no two names differing only by case, no
  duplicate.
- The Mac's 9 symlinks are all relative and resolve inside `python/`, each
  target in the archive: `bin/python` and `bin/python3` → `python3.14`,
  `bin/idle3` → `idle3.14`, `bin/pydoc3` → `pydoc3.14`, `bin/python3-config`
  → `python3.14-config`, `lib/pkgconfig/python3.pc` → `python-3.14.pc`,
  `lib/pkgconfig/python3-embed.pc` → `python-3.14-embed.pc`, and
  `share/man/man1/python.1` and `python3.1` → `python3.14.1`.

**The Mac's tree, unpacked** (`tar -xzf` into a scratch folder; every run
from `$TMPDIR`):

- `python/bin/python3.14` is a regular file, 18,952,864 B, mode 0775;
  `python3` and `python` are relative links to it. `python/lib/libpython3.14.dylib`
  (18,952,736 B) is there and the executable does not link it.
- `python3.14 -I -c …`: `sys.version` `'3.14.8 (main, Oct 1 2026,
  20:50:07) [Clang 22.1.3 ]'`; `sys.executable` and `sys.prefix` the tree;
  `sys.path` `lib/python314.zip` (absent on disk), `lib/python3.14`,
  `lib/python3.14/lib-dynload`, `lib/python3.14/site-packages`; flags
  isolated 1, ignore_environment 1, no_user_site 1, dont_write_bytecode 0,
  safe_path True. With `-E -s -B`: `''` first, then the same four, and
  safe_path False. Through the `python3` link, `sys.executable` is
  `…/bin/python3` with the same prefix.
- `python3.14 -I -m pip --version`: "pip 26.2.1 from
  …/python/lib/python3.14/site-packages/pip (python 3.14)". `python/bin`
  also holds `pip`, `pip3` and `pip3.14`, 234 B `/bin/sh` trampolines that
  exec the `python3.14` beside them (pip's RECORD, 886 lines, lists
  `../../../bin/pip` at 208 B), and `idle3.14`, `pydoc3.14`,
  `python3.14-config`. `find … -name 'EXTERNALLY-MANAGED*'`: nothing.
- `python3.14 -I -B -c "import ssl; …"`: OpenSSL 3.5.9 29 Sep 2026;
  `get_default_verify_paths()` names cafile `/private/etc/ssl/cert.pem`
  (333,483 B on this Mac) and capath `/private/etc/ssl/certs`;
  `create_default_context()` loads 128 CA certificates. `_ssl`, `_hashlib`,
  `_sqlite3` and zlib are **built into the executable** (101 built-in
  modules); `lib-dynload` holds only `_dbm` and `_tkinter`. `import _ssl,
  sqlite3, zlib, lzma, bz2, ctypes, _decimal, _ctypes, hashlib` works:
  sqlite 3.53.1, zlib 1.2.12 (the system's), tk 9.0.
- `codesign -dv --verbose=2` on `python3.14` and on the dylib:
  `Identifier=-`, `flags=0x20002(adhoc,linker-signed)`, `Signature=adhoc`,
  TeamIdentifier not set; `codesign --verify --strict`: "valid on disk",
  "satisfies its Designated Requirement". `xattr -l`: `com.apple.provenance`
  only.
- `otool -L python3.14`: CoreFoundation, SystemConfiguration and
  `/usr/lib`'s `libSystem.B`, `libz.1` (1.2.12), `libedit.3`,
  `libncurses.5.4` and `libpanel.5.4`, so only `/System` and `/usr/lib`;
  `otool -l`: `LC_RPATH @executable_path/../lib`, minos 11.0.
- `du -sk` of a copy nothing was run in: 70,320 KiB (apparent 67,017); 1,689
  files, 9 symlinks, 160 directories.
- CPython's licence is `python/lib/python3.14/LICENSE.txt`, 13,804 B. There
  is no `python/LICENSE.txt`, no `PYTHON.json` and no `licenses/` folder.

**The Windows tree** (unpacked on the Mac and read as data with a PE reader,
`pe.py`; never run):

| beside `python/python.exe` | bytes | what |
|---|---|---|
| `python.exe` | 91,648 | x64, console subsystem, FileVersion 3.14.8150.1013, unsigned |
| `pythonw.exe` | 90,112 | GUI subsystem |
| `python314.dll` | 6,592,512 | unsigned |
| `python3.dll` | 59,392 | |
| `vcruntime140.dll` | 124,544 | 14.44.35211.0, Authenticode-signed (20,608 B) |
| `vcruntime140_1.dll` | 49,792 | 14.44.35211.0, Authenticode-signed (20,608 B) |
| `LICENSE.txt` | 23,601 | CPython's licence |

| in `python/DLLs/` | bytes | FileVersion |
|---|---|---|
| `_ssl.pyd` | 178,688 | — |
| `_sqlite3.pyd` | 120,320 | — |
| `libcrypto-3-x64.dll` | 7,856,640 | 3.5.9.0 |
| `libssl-3-x64.dll` | 1,571,840 | 3.5.9.0 |
| `sqlite3.dll` | 1,607,680 | 3.53.1.0 |
| `zlib1.dll` | 102,912 | 1.3.2.0 |
| `libffi-8.dll` | 28,160 | — |
| `libtommath.dll` | 81,408 | — |
| `tcl90.dll` | 3,369,299 | 9.0.2.4, which is Tcl 9.0.4 final |
| `tcl9tk90.dll` | 2,138,360 | — |

- `DLLs/` holds 34 `.pyd`, the `_test*` modules among them. `python/tcl`
  holds `dde1.4`, `registry1.3` and `tk9.0`; `Lib/venv` is there, with
  `venvlauncher.exe` and `venvwlauncher.exe`.
- **No `._pth` and no `.pth` anywhere**, so nothing restricts `sys.path`.
- `Scripts/` holds only a 0 B `.empty`: no `pip.exe`, though pip's RECORD
  still lists `pip.exe`, `pip3.exe` and `pip3.14.exe` at 108,393 B each.
  pip 26.2.1; no `EXTERNALLY-MANAGED`.
- **The C runtime.** No `msvcp140`, `vcomp` or `concrt` DLL is in the tree,
  and none of its 58 PE files imports one: 46 import `VCRUNTIME140`, 1
  imports `VCRUNTIME140_1`, and the rest of the C runtime comes through
  `api-ms-win-crt-*`, the Universal CRT that ships with Windows.
- **Signatures.** Only the two `vcruntime` DLLs carry one; `python.exe`,
  `python314.dll` and every other PE file are unsigned (row 32's question).
- `du -sk` on APFS: 65,044 KiB (apparent 60,876); 2,190 files, 227
  directories.

**The `.pyc`: none usable on either platform.** Counted from each archive's
own member list (`pyc_count.py`) and their headers read (`pyc_headers.py`).
The builder's first runs with `-I` and no `-B` wrote 236 `.pyc` into its
working copy, so no count comes from a tree that was run.

| | Mac | Windows |
|---|---|---|
| the standard library's `.py` | 655 | 655 |
| its `.pyc` shipped | 3 (`encodings/__init__`, `aliases`, `utf_8`) in 1 `__pycache__` | 168 in 26 `__pycache__` |
| pip's `.py` / `.pyc` shipped | 404 / 0 | 404 / 404 in 52 `__pycache__` |
| the source mtime each `.pyc` records | 1790887887 (2026-10-01T20:51:27Z) | 1790790909 (2026-09-30T17:55:09Z) for the 168, 1790888533 (2026-10-01T21:02:13Z) for pip's |
| the member's own mtime | 1704067200 | 1704067200 |

Every one is timestamp-based, and so every one is stale once unpacked:
`python3.14 -E -s -B -v -c pass` prints "bytecode is stale" for each of the
Mac's three. Under `-B` that means the whole standard library is compiled
in memory at every start.

**Compiling once** (each on a fresh copy):

| | Mac | Windows (its tree, compiled on the Mac) |
|---|---|---|
| command | `python3.14 -I -m compileall -q -j 1 python/lib/python3.14` | the pinned `python3.14 -I -B -m compileall -q -j 1 -d 'C:\Users\abcdefghij\AppData\Roaming\Forge\python\1\python\Lib' <copy>/python/Lib` |
| time | 2.22 s real, 1.47 s user; exit 0 | 2.03 s real, 1.48 s user, 0.36 s sys |
| `.pyc` it leaves | 1,059 (655 + 404) in 104 `__pycache__`, 19,043,394 B | 1,059, 18,891,318 B |
| the stale ones it replaced | 3, 22,152 B | 572, 10,219,185 B |
| the tree, apparent bytes | 68,060,050 → **87,081,292 B** | 61,643,159 → **70,315,292 B** |
| `du -sk`, files, longest path / directory | 70,320 → 91,028 KiB; 2,745 files; 116 / 97 | — |

- `-j 0` failed in the sandbox with `PermissionError` on
  `os.sysconf("SC_SEM_NSEMS_MAX")`: it needs multiprocessing's semaphores.
  Outside the sandbox it is unmeasured.
- A `.pyc` is CPython-version-specific, not platform-specific; `-d` gives
  Windows' copies a Windows-length `co_filename`, the one thing that
  differs.
- **What it buys**, `/usr/bin/time -p python3.14 -E -s -B -c "import json,
  asyncio, ssl, subprocess, concurrent.futures, logging, urllib.request,
  email.parser, http.client, hashlib, sqlite3, ctypes, importlib.metadata,
  tempfile, zipfile, shutil, argparse, dataclasses, typing"`, seven runs
  each: **0.67 s first, then 0.34–0.37 s** on the tree as unpacked; **0.07 s
  every run** once compiled. `-c pass` is 0.01–0.02 s either way.
- `--invalidation-mode unchecked-hash` would free the `.pyc` from the
  unpacked mtimes: an option, unmeasured.

**What the manifest's `bytesOnDisk` carries before CI** (the fix phase,
`4dae71d`, regenerated with the dev venv's python; the locks,
`resolved.json` and `history.json` byte-identical, so still pack 1):

| | Mac | Windows |
|---|---|---|
| the interpreter as it will sit on disk (above) | 87,081,292 B | 70,315,292 B |
| the first generation added instead | 69,430,272 B (the `20261013` tar, no compile) | 63,299,584 B (likewise) |
| `bytesOnDisk` was | 657,373,331 B | 721,471,263 B |
| `bytesOnDisk` now | **675,024,351 B** | **728,486,971 B** |
| `formatBytes` (binary GiB) | "0.6 GB" | "0.7 GB" |

CI's install (CLIPS §3a.8 row 28) replaces both. For the packages the Mac's
figure is the dev venv's; the builder's own count of it today was
587,943,059 B in 10,728 files, longest path 161, longest directory 107.

**Electron's two version numbers.** A throwaway main script under Electron
44.3.0 on this Mac (`sw_vers` 25F84): `process.getSystemVersion()` `'26.5.2'`,
`os.release()` `'25.5.0'`, `app.runningUnderARM64Translation` `false`; under
`ELECTRON_RUN_AS_NODE`, `process.getSystemVersion` is `undefined`. So a
caller passing the Darwin number would read macOS 13 (Darwin 22) as 22 ≥
14, and `packPlatform` refuses a major of 17 to 25 as unreadable. Whether
macOS 26 reports `16.0` to a binary built against an older SDK is
unmeasured, which is why 16 is left alone.

**What row 26 settles:**

1. **The standard library is compiled once at install, on both
   platforms** (CLIPS §3a.3's stage 2), with `-j 1`.
2. **`EXTERNALLY-MANAGED` is absent from both**: pip needs no
   `--break-system-packages`, and nothing is removed at install.
3. **The interpreter's names are the manifest's `python` fields**,
   `python/bin/python3.14` and `python/python.exe`; `pack_lock.py` did not
   change.
4. **The tar reader:** nothing in either archive is a type it refuses
   (regular files, and relative symlinks inside the root), so `tar` 7.5.x is
   not needed as a fallback. It must read the **ustar prefix**, which
   carries every long name (no PAX record exists to carry one), **create
   parent folders itself** (no directory entries), and keep the mode's
   executable bit.
5. **The interpreter needs no Visual C++ redistributable on Windows**: the
   question of CLIPS §16.45 and row 30 is the wheels' alone.
6. **The path budget:** the interpreter's own longest (106 / 97 on the Mac,
   116 once compiled; 105 / 86 on Windows) sits well under the
   site-packages paths the manifest already budgets (161 / 107 and 150 / 96).

**Open, the Surface's half:** `sys.winver`, and `sys.path` with a planted
HKCU `SOFTWARE\Python\PythonCore\<winver>\PythonPath` subkey, with and
without `-E`.

### The lock and its completeness check

**The generator** (`sidecar/.venv/bin/python -I scripts/pack_lock.py`,
reaching only pypi.org and files.pythonhosted.org for metadata; exit 0):

| target | lines | wheel bytes | with the interpreter | the button | the lock's sha256 |
|---|---|---|---|---|---|
| darwin-arm64 | 47 | 151,510,094 | 178,190,592 | "170 MB" | `9932ef367815154f64b4ac4a23a00d0b5f676933727db07f87f74e1bf8ce12d7` |
| win32-x64 | 48 | 191,876,652 | 215,104,551 | "205 MB" | `6ec443867588fb032a51a52db199506013b4b79c92d2455ba0540b42b61c931f` |

- It printed every requirement met on both targets but mediapipe's two
  (allowlisted), and win32-x64 beyond darwin-arm64 as colorama only.
- The locks are ASCII and LF only (a verifier: no non-printable byte), and
  `git show HEAD:<lock> | shasum -a 256` gives the same two hashes. Their
  first generation carried "§" in the header and hashed `008c3ac4…` /
  `1575ca29…`; pip reads a requirements file without a BOM in the Windows
  code page, so the script now refuses a non-ASCII lock.

**Independently** (a verifier, against the committed files):

- **pip's own pick.** `sidecar/.venv/bin/python -I -m pip install --dry-run
  --ignore-installed --no-deps --only-binary=:all: --platform
  <macosx_14_0_arm64 | win_amd64> --python-version 3.14 --implementation cp
  --abi cp314 --report …`, with
  `--use-deprecated=legacy-certs --cert <certifi>` (truststore fails in the
  sandbox, OSStatus −26276): exit 0 for both. For all 47 and 48 wheels the
  pick has the manifest's filename, URL and sha256; PyPI's JSON for all 48
  distributions gives the same sha256, size and URL, none yanked;
  `resolved.json`'s file entries are identical; every host is
  files.pythonhosted.org; no `cp314t` anywhere.

  | sampled | picked | over |
  |---|---|---|
  | onnxruntime, Mac | `cp314-cp314-macosx_14_0_arm64`, 21,545,313 B | nothing: the release has no universal2 or x86_64 Mac wheel |
  | av, Mac | `cp311-abi3-macosx_14_0_arm64`, 18,217,603 B | its `cp314t` twin |
  | scipy, Mac | `macosx_14_0_arm64`, 20,466,839 B | `macosx_12_0_arm64`, 28,725,221 B |
  | scipy, Windows | `cp314-cp314-win_amd64`, 37,362,755 B | `cp314t`, 37,416,961 B |
  | hf-xet, both | `cp38-abi3`, 3,876,287 / 4,033,128 B | `cp314t` |
  | colorama, Windows | `py2.py3-none-any`, 25,335 B | — |

- **The pinned interpreter's own pip** (the untouched tree, `-I -B`;
  `platform.mac_ver()` 26.5.2, sysconfig `macosx-11.0-arm64`, 1,412
  `sys_tags`) accepts the tags of all 47 Mac wheels and rejects
  `cp314t-cp314t-macosx_14_0_arm64`.
- **Completeness from the wheels' own METADATA.** The 67 picked wheels'
  PEP 658 METADATA, fetched with curl and evaluated with a marker
  environment of the verifier's own (`platform_release` and
  `platform_version` filled in): 0 unmet on darwin-arm64 (47 lines) and on
  win32-x64 (48) beyond mediapipe's `matplotlib` and `opencv-contrib-python`;
  tqdm requires colorama on win32 and nothing on darwin; the dependency
  names per target equal `resolved.json`'s `targets[t].requires` for all 95
  entries. A scratch Windows lock without colorama, numpy or
  typing-extensions fails, naming it; so does the script's own
  `completeness()`, fed the real METADATA: `tqdm -> colorama ("colorama;
  platform_system == "Windows"") is not in the win32-x64 lock`; and numpy
  pinned to 1.0.0 fails on librosa's and numba's specifiers.
- **Reproducible.** The script copied into a scratch tree with its inputs
  and re-run (pack_lock.py has no `--out`): `diff -r` against a copy taken
  before the run reports them identical.
- **pip's parse of the locks.** `pip install --dry-run --require-hashes
  --no-deps --no-index --only-binary=:all: --ignore-installed -r <lock>` from
  an empty folder exits 1 on both with "No matching distribution found for
  absl-py==2.5.0", no parse error. A syntax error appended at the end is
  reported first ("Invalid requirement", "no such option: --bogus"), so pip
  reads the whole file before it resolves; but a `--hash=sha256:XYZ`, or an
  unhashed line, appended is not reported before resolution. So the run
  proves the syntax only; the hash form is held by the manifest test's
  count of every `--hash=`.

**The check CI runs** (`tests/packLock.test.ts`, from `af61545`): over
`resolved.json`, each evaluated requirement's specifier is read from the
distribution's raw `requiresDist`, the one line naming it without an extra
marker; all 143 in pack 1 have exactly one. The locked version must satisfy
it by a PEP 440 subset (`==`, `!=`, `<`, `<=`, `>`, `>=`, `~=`, `==N.*`,
a/b/rc, `.post`, `.dev`, with a `.devN` before its pre-releases, which
llvmlite's `>=0.49.0dev0` needs). A scratch copy with numpy at 1.0.0 in both
the lock and `resolved.json` fails on both targets with "librosa ->
numpy>=2.1.0, but the lock has numpy==1.0.0", the script's own wording.

### One helper process

**Before** (CLIPS §3a, a reviewer, with `client.ts` and a fake helper that
answers hello after 1.5 s): `start()`, then `start()` 300 ms later, answered
from two pids, 7087 and 7099.

**After** (a verifier's scratch tests against the built `client.ts` and
`tests/fixtures/fake-helper.mjs`, `ps -p` after each, deleted after):

| case | what happened |
|---|---|
| 5 `start()` and 3 `request()` calls during a 400 ms hello | exactly 1 spawn |
| SIGKILL of the helper during its hello | both waiters rejected "stopped" within 3 s; the restarts spawned one at a time; no pid alive after `stop()` |
| a hello timeout with `maxRestarts: 2` | 3 spawns, at most 1 alive at any 20 ms sample, all dead after |
| `stop()` during a hello that never answers, the helper ignoring stdin's end | `start()` and `request()` rejected "shutting down"; `stop()` and `idle()` resolved; the pid gone |
| `stop()` during a hello, the helper honouring stdin's end | resolved in under 1.4 s |
| a request after `gaveUp` | one new helper spawned |

- **A missing interpreter** (Node 24.18.1, the shell's; Electron 44.3.0
  carries 24.20.0): `spawn` emits `'error'` (ENOENT) and then `'close'` (−2,
  null), and **no `'exit'`**. So the client reads a child's end from
  `'close'` too: with `'exit'` alone, `stop()` on a child that never
  started hung past its test's timeout.
- **The Windows stop** is measured here only through a stand-in `taskkill`
  that kills the pid and exits 300 ms later: `stop()` and a timed-out start
  resolve only after it has exited (three mutations each fail "taskkill had
  exited when stop() resolved"); a `taskkill` that cannot start costs a
  SIGKILL, and the stop ends well inside the grace plus 1.5 s; with that
  error path not resolving, the stop was held 11.5 s, to
  `TREE_KILL_WAIT_MS` (10 s) after the grace. The real `taskkill /f /t` and
  a worker's death under it: CI's Windows job and the Surface.
- The sandbox prints "ERROR: failed to copy trust settings of system
  certificate-25291" for each Node child it spawns: noise, not a failure.

**The order and the launch** (the same verifier, 12 scratch cases against
CLIPS §16.42 (b), deleted after). Development FORGE_PYTHON → venv → dev
pack → `python` on win32 / `python3` on darwin; packaged pack → FORGE_PYTHON
→ absent, an empty FORGE_PYTHON read as absent; damaged (unparseable,
`null`, `{}`, the interpreter gone) beats FORGE_PYTHON when packaged and not
the venv in development; an unsupported platform skips the pack, damaged
included; a receipt for another platform, lock or interpreter falls through
even with its interpreter gone. The pack's argv is exactly `['-E', '-s',
'-u', '-B', '-m', 'forge_sidecar']` in both modes and no rung has `-I`; on
win32 `PythonPath`, `pythonhome`, `Hf_Token`, `HF_ENDPOINT`, `PYTHONPATH`,
`Forge_Models_Dir` and `hf_hub_disable_xet` are all gone and the app's four
keys are present, one spelling each. **The development rungs' environment
is byte-identical to the old `sidecarEnv`** (`git show 0875608:src/main/sidecar/client.ts`,
lines 39-53) by `JSON.stringify`, key order included, on win32 and darwin.

**`sidecar.int` on two interpreters** (a verifier): 18 of 18 on the venv;
18 of 18 with `FORGE_PYTHON` a bare 3.14 venv made by `/opt/homebrew/bin/python3
-m venv --without-pip` (numpy will not import), which starts as `-m
forge_sidecar` with `plainHelperEnv`, the PATH rung's shape. CI sets no
`FORGE_PYTHON` and makes no venv, so its Windows job resolves to `python -m
forge_sidecar`.

**The pack's launch by hand, on the venv** (a verifier): `printf
'<hello>\n<ping>\n' | env -u PYTHONPATH -u PYTHONIOENCODING -u
PYTHONUNBUFFERED LC_ALL=<C | en_IE.ISO8859-1> .venv/bin/python -E -s -u -B
-m forge_sidecar` from `sidecar/`: exit 0 in both locales; hello carries
`executable`, `prefix` and a `path` of 5 entries, `sidecar/` first; the
ping's echo of "Bräutigam ಕನ್ನಡ.mp4" came back as its own UTF-8 bytes,
`4272c3a4…e0b2a12e6d7034`, in both.

### Row 38: the protocol's encoding under `-E`

**The probe** (the helper's builder, the venv's CPython 3.14.6):

    ROW38_MODE=<decode|encode> LC_ALL=<locale> LANG= node row38.mjs sidecar/.venv/bin/python "<label>" <flags…>

It spawns `python <flags> -c <probe>` with cwd `sidecar/` and every `PYTHON*`
variable removed. The probe registers an `atexit` hook that reports
`sys.stdin`, `sys.stdout` and `sys.stderr`'s `.encoding` and `.errors` and
`sys.flags.utf8_mode`, then runs `runpy.run_module("forge_sidecar",
run_name="__main__")`; the driver sends `system.hello`, then `system.ping`
echoing "Bräutigam 5:30pm ಕನ್ನಡ.mp4". **Two modes, because a plain echo is
blind under Latin-1**: every byte maps both ways, so it round-trips even
when both directions are wrong. `decode` sends raw UTF-8 and forces the
replies to `ensure_ascii`, so what Python read shows; `encode` sends a
pure-ASCII request with `\u` escapes, so only what Python wrote is tested.
A "—" is a value the run did not record.

| launch | locale | stdin, stdout | stderr | `utf8_mode` | read (decode) | written (encode) |
|---|---|---|---|---|---|---|
| `-E -s -u -B` | `C` | utf-8 / surrogateescape | — | 1 | right | right |
| `-E -s -u -B` | `en_IE.ISO8859-1` | **iso8859-1 / strict** | iso8859-1 / backslashreplace | 0 | **`'Br\xc3\xa4utigam 5:30pm \xe0\xb2\x95\xe0\xb2\xa8\xe0\xb3\x8d\xe0\xb2\xa8\xe0\xb2\xa1.mp4'`** | **an error reply: "'latin-1' codec can't encode characters in position 59-63: ordinal not in range(256)"** |
| `-X utf8 -E -s -u -B` | `C`, `en_IE.ISO8859-1`, `en_US.UTF-8` | utf-8 / surrogateescape | — | 1 | right | right |
| today's dev launch: no flags, `PYTHONIOENCODING=utf-8` | — | utf-8 / strict | utf-8 / backslashreplace | — | right | right |
| `-E -s -u -B` with `__main__.utf8_stdio()` (`2700e2c`) | `C`, `en_IE.ISO8859-1`, `en_US.UTF-8` | utf-8 / strict | utf-8 / backslashreplace | — | right | right |

Where right, the reply's bytes for the path are its own UTF-8:
`4272c3a475746967616d20353a3330706d20e0b295e0b2a8e0b38de0b2a8e0b2a12e6d7034`.

- **`LC_ALL=C` cannot show the fault**: Python turns UTF-8 mode on by
  itself in the C locale. The fault needs a real 8-bit locale.
- **Decided: the reconfigure.** `utf8_stdio()` runs first in `main()` and
  gives exactly what `PYTHONIOENCODING=utf-8` gave, strict on the protocol's
  two streams and `backslashreplace` on the log, as the same code on every
  rung. `-X utf8` round-trips too, but gives stdin and stdout
  `surrogateescape`, changes every `open()`'s default encoding, and would be
  a flag on one rung only.
- The face worker sets its own stdout and stderr the same way
  (`mp_faces._utf8_stdio`); its spec arrives as bytes on fd 0, written by
  the helper as `json.dumps(…).encode('utf-8')` with `ensure_ascii`, so pure
  ASCII, and the helper decodes the worker's lines as UTF-8 with `replace`.
  `test_faces.py`'s "error input" line naming 'ಕನ್ನಡ Bräutigam' reaches the
  helper as UTF-8 under Latin-1.
- **Open: Windows.** A pipe there takes the ANSI code page (cp1252 on most
  machines, read in CPython's behaviour, not measured here). `sidecar.int`'s
  two row-38 tests set no locale on win32, so CI's Windows job runs them on
  that code page first; then the Surface.

### The face worker through its bootstrap

`<sys.executable> -E -s -B -c <bootstrap>`, the bootstrap putting
`forge_sidecar/stubs` first and the package's folder second on `sys.path`
and running `forge_sidecar.workers.mp_faces` with `runpy` (from
`tests/output/faces/README.txt`, faces.int's import test):

| worker | result |
|---|---|
| through the bootstrap, the stubs first | `ready 0.10.35 0.076`, 143 ms wall (§54's start was 0.14–0.23 s) |
| the stubs taken off the bootstrap's path | exit 69, `error import ModuleNotFoundError: No module named 'cv2'` |
| the real detector, in the sandbox | −6 after a clean import (no Metal, §54) |
| a stop mid-pass | the helper exited by itself 281 ms later, no worker left |

`-E` on the worker keeps a planted `PYTHONPATH` holding a `cv2` of its own
off the worker's path (`test_faces.py`, 42 tests, `OK` on the venv under
`unittest`; three mutations of the bootstrap each fail it). With the
shell's `FORGE_FACES_WORKER_FAKE=colour`, faces.int read 2 failed and 11
passed before `c232b4a` (the import test's half predates slice A: at
`0875608` it failed the same way); now 13 passed and 2 skipped either way.

### The suites at `4dae71d`

Run by the recorder to a file, exit 0: `helperPython` 23, `helperLaunch`
16, `helperPackManifest` 45, `packLock` 11, `sidecarClient` 12,
`sidecarService` 28, `sidecarFolders` 5, `reframeContract` 13 and
`sidecar.int` 18: 171 passed in nine files. Typecheck green on both
configs before every commit of the slice.

### Still unmeasured, and whose

- **The Surface:** row 26's `sys.winver` and the planted HKCU `PythonPath`
  with and without `-E`; row 38 on Windows pipes; row 29's cold hello from
  the pack after an install and after a reboot, which sets the pack's hello
  ceiling (`PACK_HELLO_TIMEOUT_MS` is a 90 s placeholder, against 30 s on
  the development rungs); the real tree kill, and SmartScreen or Defender
  on the unsigned `python.exe` (row 32).
- **CI's install** (row 28): `bytesOnDisk`, the longest path and directory
  per platform, which replace the pre-CI numbers above.
- **Outside the sandbox:** `compileall -j 0`; whether macOS 26 reports
  `16.0` to a binary built against an older SDK.
- **Not tried:** `compileall --invalidation-mode unchecked-hash`.

## 58. The AI helper's install job — the real install on the dev Mac (row 27), range support on both hosts (row 33), pip's output and the dist-info clock (row 34), depth's download without hf-xet (row 35), and the offline and proxy paths (§3a.5) (2026-10-14)

For `docs/CLIPS.md` §3a.3 and §3a.5, Step P's slice B (`0453abb` …
`08984ee`, nineteen commits, not pushed, so CI has not run them).
Development Mac (M1 Pro, macOS 26.5.2), inside the dev sandbox: no Metal,
no port to bind, the network through a filtering proxy. No filter shape is
added: P runs pip and the helper, never ffmpeg. Each number names who
measured it: the fetcher's builder (the census, the unpack, the compile),
the self-test's builder (the groups, the model, mediapipe's load), the
job's builder (the lock, the bar's property test), the integrator (the
real install and rows 27, 33, 34 and 35, the offline runs), three
verifiers, the fix phase, or the recorder (the test counts at `08984ee`).

### The real install (row 27, the Mac's half)

**The command** (the integrator), the app's own job
(`createHelperPackJobs`) on `installDeps.ts`' real workers, the real
`HELPER_PACK` and the real hosts, into `mkdtemp(tmpdir)/Forge
Bräutigam/userData`:

    FORGE_PACK_REAL=1 NODE_USE_ENV_PROXY=1 FORGE_PACK_KEEP=1 \
      FORGE_PACK_DOWNLOADS=$TMPDIR/forge-pack-downloads \
      npx vitest run tests/integration/helperPack.int.test.ts

The test writes `tests/output/helper-pack/README.txt` and overwrites it on
every run; the first run's figures were copied from it before a seeded run
replaced it. `FORGE_PACK_DOWNLOADS` keeps the verified files, or seeds them
as hard links, so a rerun fetches only what is missing.

| stage | first run, every file fetched (exit 0, 10 passed) | the fix phase's run, 45 of 48 seeded (exit 0, 11 passed) |
|---|---|---|
| Checking | 2 ms | 4 ms |
| Downloading | 6,032 ms: 178,190,592 B, **28.17 MiB/s** through the sandbox's proxy; the interpreter through github.com's 302 to release-assets | 1,306 ms: 3 files, 26,698,907 B (the README's "130.12 MiB/s" divides all 178,190,592 B by that time; ignore it) |
| Unpacking | 2,760 ms: unpack 467 ms (1,689 files, 68,060,050 B, longest 106 / 97), stdlib compile 2,293 ms | 2,679 ms: unpack 470 ms, compile 2,209 ms |
| Installing the libraries | 11,396 ms | 11,353 ms |
| Checking the AI helper | 36,992 ms | 36,582 ms |
| **the job** | **57,183 ms** | **51,927 ms** |

Two seeded reruns between them (the integrator): pip 11,044 and 11,115 ms;
the check 39,075 and 35,749 ms.

**The check is cold.** The test starts the new pack once before
`checkPack`, to time its first hello on its own; the stage total is the
app's, whose own check would meet that cold start.

| | first run | fix phase | reruns |
|---|---|---|---|
| the first hello | 11,348 ms | 11,848 ms | 14,446 and 12,213 ms |
| asr | 209 | 209 | — |
| beats | 21,096 | 20,230 | 20,295 and 19,045 |
| onnx | 108 | 105 | — |
| vision | 285 | 281 | — |
| sklearn | 1,768 | 1,768 | — |
| faces | 1,460 | 1,455 | — |

Every group exited 0 in every run; the faces group passes without Metal.

- **Warm**, on the kept pack (`node scratchpad/measure/hello.mjs <pack
  python> sidecar <userData>`, three times): hello 271, 274 and 277 ms.
  `… selftest`: 2,310 ms, asr 208, beats 900, onnx 108, vision 248, sklearn
  660, faces 183. A verifier, through `helperLaunch`'s pack rung and
  `SidecarClient`: hello 275 ms, `python` 3.14.8, executable, prefix and all
  5 `sys.path` entries inside the version folder or `sidecar/`; the
  self-test 2,282 ms (asr 213, beats 899, onnx 108, vision 247, sklearn
  631, faces 179).
- **Why the first start is cold.** `cp -R` of a freshly installed pack,
  then `<copy python> -E -s -B -X importtime -m forge_sidecar </dev/null`
  under `/usr/bin/time -p`: **14.09 s real, 1.06 s user, 0.18 s sys**; av's
  import is 10.78 s of it (`av._core` 3.31 s self, about 150–200 ms per
  Cython module). The second run: 0.91 s real. So the cold start is wall
  time on the first load of each new native file, not CPU. What that wait
  is spent on is not established.
- **The ceilings.** The pack's hello ceiling (`PACK_HELLO_TIMEOUT_MS`,
  90 s) has about 6× margin on this Mac; the self-test's 60 s per group
  about 3× over a cold beats group. The Surface, with Defender, is row
  29's and row 30's.

**The receipt and the disk** (the first run):

| | |
|---|---|
| `bytesOnDisk`, apparent (lstat sizes over the version folder) | **675,763,387 B**; the manifest's PRE-CI figure is 675,024,351 B (+0.11 %) |
| `du -sk` of the version folder | 706,039,808 B |
| longest relative path / longest directory | 161 / 107, the manifest's pre-CI figures exactly |
| files, folders | 13,525, 1,446 |
| the walk and the receipt | about 0.37 s (progress at 49,187 → 49,559 ms in the third run) |
| peak use | the downloads (178,190,592 B; `du` 174,984 KiB) plus the pack, about 884 MB, under `spaceNeeded`'s 938,536,438 B = ceil((178,190,592 + 675,024,351) × 1.1) |

**Free space.** `statfsSync(userData)`: `bavail` = `bfree` = 6,883,127 ×
4,096 = 28,193,288,192 B on the first run. On a seeded run 6,011,035 ×
4,096 = 24,621,199,360 B, and `df -k`'s Avail, read right after, was
24,621,199,360 B, equal to the byte; the fix phase's run, 6,170,097 ×
4,096 = 25,272,717,312 B, equal to `df` again. So `bavail × bsize` is
`df`'s figure on APFS. (`bavail` and `bfree` are equal here; `bfree` also
counts blocks only root may write, so the job reads `bavail`.)

**pip check** inside the pack (exit 1): "mediapipe 0.10.35 requires
matplotlib, which is not installed." and "… opencv-contrib-python, which is
not installed.", the allowlist's two and nothing else.

**numba's cache.** `find <pack> -name '*.nbi' -o -name '*.nbc'`: **none**
after the job's own self-test. After `beats.int` ran through the pack: **38
files, 1,190,255 B**, in `librosa/__pycache__` (18), `librosa/core` (6) and
`librosa/util` (14). So numba writes into an installed pack on its first
real use, and the tree drifts from the receipt's `bytesOnDisk`; the
self-test's one `librosa.stft` writes nothing. (On the dev venv the beats
group alone took 1,010 ms and left the 38 cache files already there at
38: that venv had them from earlier helper use.)

**The bar.** The placeholders (70 / 5 / 20 / 5) held the bar at 95 % for 37
of the first install's 57 s. `863f4f6` makes it 45 / 5 / 15 / 35, from this
install at the plan's 4.2 MB/s example line (a 40 s download of about
92 s), and the check now reports its progress: `CHECK_HELLO_SHARE` (0.35)
after the hello and the ping, then each group's start, mapped onto 0–0.9 of
stage 4. On a seeded run stage 4 went 65 % at the check's start, 76.0 %
after the hello, then 79.4, 82.9, 86.3, 89.7, 93.1 and 96.5 % group by
group, and 98.25 % at the receipt. The longest stands left are about 12 s
at 65 % (the cold hello) and about 19 s at 79 % (beats).

**Through the pack** (the integrator, with `FORGE_HELPER_PACK=<the kept
version folder>`), each exit 0: `sidecar.int` 20; `sidecarMedia.int` 1,
its `unittest.txt` naming the pack's `python3.14` and reading "Ran 132 tests
in 15.462s OK" with no skip allowed; `vision.int` 7; `beats.int` 13;
`faces.int` 13 and 2 skipped; `reframeJob.int` 13 and 1 skipped (the same
opt-in skips as on the venv). `FORGE_HELPER_PACK=/nowhere npx vitest run
tests/integration/vision.int.test.ts` exits 1, the suite failing with its
reason rather than skipping.

**The pack mutations** (the integrator), each a whole install from the
seeded downloads through `FORGE_PACK_MUTATION`, each exit 1:

| mutation | failed | what the receipt or the test said |
|---|---|---|
| without librosa (a scratch lock and manifest) | 3 | problems: "audio.beats is not available: beats unavailable: librosa is not installed: No module named 'librosa'"; the expects check; the beats group exit 1, ModuleNotFoundError |
| without mediapipe | 3 | `vision.faces` and `vision.facesModel` degraded ("mediapipe is not installed …"); the faces group exit 69 |
| without idna (for the `pip check` assertion, which none of the plan's three reached) | 3 | `pip check`: "requests 2.34.2 requires idna, which …"; depth and salient degraded |
| `-s` dropped, `HOME` and `APPDATA` with a planted user site | 2 | problems: "The AI helper's Python path reaches outside its folder: /tmp/claude-501/forge-pack-mcTfEM/home/.local/lib/python3.14/site-packages"; the test's own `path.relative` check |

The first mediapipe run also failed the `pip check` test, because "No
broken requirements found." did not match: that assertion broke when the
pack was right, and became membership plus the exit code before the commit.

### `--no-compile` (row 27)

The integrator, with `scratchpad/measure/pipcompare.sh compiled ''` and
`… nocompile '--no-compile'`: each a fresh `tar -xzf` of the pinned
archive, `python -I -m compileall -q -j 1 lib/python3.14`, then pip with
`runPip`'s exact argv (plus the flag).

| | pip | site-packages `du` | `.pyc` in site-packages | version folder `du` |
|---|---|---|---|---|
| compiled | 11.41 s | 611,488 KiB | 4,762 | 689,336 KiB |
| `--no-compile` | 2.14 s | 504,724 KiB | 404 (pip's own, from the stdlib compile) | 582,572 KiB |

- `--no-compile` saves 106,764 KiB (109.3 MB) and 9.3 s, once.
- The first hello (`hello.mjs` four times each): 13,660 against 13,634 ms,
  both cold.
- Every later start: **549–551 ms with `--no-compile` against 261–266 ms
  compiled**, +0.29 s. Under `-B` nothing is ever written, so every helper
  start, self-test child and face worker pays it.

**Decided: pip compiles.** 109 MB is not worth 0.29 s on every start.

### Range requests (row 33)

The integrator:

    curl -sI -L -r 0-1023 <the interpreter's URL>
    curl -sI -r 0-1023 <cffi's wheel URL>

| host | answered |
|---|---|
| github.com | 302 to release-assets |
| release-assets.githubusercontent.com | `HTTP/2 206`, `accept-ranges: bytes`, `content-range: bytes 0-1023/26680498` |
| files.pythonhosted.org | `HTTP/2 206`, `content-range: bytes 0-1023/184962` |

- GETs of `-r 26000000-26000999` (the interpreter) and `-r 1000-1999` (the
  wheel) both returned 206 with 1,000 B, byte-equal (`cmp`) to the
  verified files.
- github.com's redirect is signed with `se=` 40 minutes after it is issued
  (`Date` 17:22:15 GMT, `se=18:02:17Z`), so a byte-range resume after that
  must ask github.com again.

**What it settles:** resume inside a file can be built on both hosts. P
keeps file-level resume (the largest file is 42,986,588 B); the Surface's
download says whether more is worth it.

### pip 26.2.1 over the lock, and the dist-info clock (row 34)

The integrator captured the job's pip to `$TMPDIR/forge-pip-compiled.stdout`:
**50 lines on stdout, nothing on stderr**.

- `Looking in links: <downloads>`
- 47 lines `Processing <downloads>/absl_py-2.5.0-py3-none-any.whl (from -r
  <lock> (line 4))`, all within 0.25 s (4,305 → 4,565 ms in the fix
  phase's run)
- `Installing collected packages: mediapipe, flatbuffers, urllib3, …, av,
  anyio, absl-py`
- `Successfully installed absl-py-2.5.0 anyio-4.15.1 av-18.1.0 …`

The dist-info folders appear one package at a time, in that order. The
count at each 500 ms tick of the job's own poll:

| run | ms: folders |
|---|---|
| the integrator's | 9296:0 9796:4 10298:11 10799:11 11300:11 11800:11 12302:11 12803:12 13304:12 13804:12 14306:15 14806:20 15307:21 15808:21 16309:21 16810:22 17310:22 17812:22 18313:23 18812:28 19313:32 19813:45 20191:47 |
| the fix phase's | 4492:0 4993:3 5494:11 5995:11 6496:11 6998:11 7499:11 8000:12 8501:12 9002:12 9503:16 10005:20 10506:21 11008:21 11509:21 12010:22 12511:22 13012:22 13513:23 14014:28 14515:32 15016:45 15345:47 |

`runPip` reported 0 until "Installing collected packages" (9,269 ms in the
integrator's run), and the last 47 came at the exit, after "Successfully
installed" (20,132 ms). **What it settles:** the bar's dist-info count
works; it moves in about 12 steps over 11 s, its longest stand about 2.5 s
at 11 of 47 in both runs. pip's lines carry no progress worth showing, so
the speed column keeps its count.

### Depth's download without hf-xet (row 35, depth's half)

The integrator: `cp -R <installed pack> $TMPDIR/forge-hfxet/1`, then `<copy
python> -E -s -m pip uninstall -y hf-xet` (`find_spec('hf_xet')` then
None), then

    node scratchpad/measure/hello.mjs <copy python> sidecar $TMPDIR/forge-hfxet \
      request '{"method":"depth.layers","params":{"path":".../photo.jpg", …,"layers":3,"subject":false}}'

on a 640×480 `testsrc2` photo, with `HF_HUB_DISABLE_XET=1` as the app sets
it and `huggingface.co`, `*.hf.co`, `cdn-lfs.hf.co`, `cdn-lfs-us-1.hf.co`
and `cdn-lfs.huggingface.co` allowed (`subject: false`, so only the depth
model is fetched, not BiRefNet's).

- It passed: the model blob is 27,258,801 B; the "downloading the depth
  model" messages ran from 18,581 to 19,367 ms (about 0.8 s); the request
  took 9,891 ms in all and returned 3 layers.
- Hello on the copy: 12,489 ms, cold again (a `cp -R` is new files).

**What it settles:** hf-xet is not needed for depth. asr's half waits for
the speech model's press; until it passes, hf-xet stays in the lock.

### Offline and proxies (§3a.5)

The integrator, with a temporary test (deleted, never committed) running
the job on the real workers, Node's fetch and a retry of `{attempts: 2,
firstDelayMs: 100, budgetMs: 5000, …}`:

| run | environment | result |
|---|---|---|
| A | `NODE_USE_ENV_PROXY` unset, the direct path refused by the sandbox | failed after 204 ms: "cpython-3.14.8+…tar.gz could not be downloaded: github.com could not be reached: fetch failed (getaddrinfo ENOTFOUND github.com) — gave up after 2 tries over 0s. If this machine cannot reach github.com and files.pythonhosted.org, point FORGE_PYTHON at a Python with the helper's requirements."; the retry line "the connection to github.com failed (ENOTFOUND), trying again in 1s (2 of 2)" |
| B | `HTTPS_PROXY=http://127.0.0.1:9`, no `NODE_USE_ENV_PROXY` | identical to A: Node's fetch ignores `HTTPS_PROXY` (CLIPS §8.2 confirmed) |
| C | `NODE_USE_ENV_PROXY=1` with that proxy | failed after 103 ms, no retry: "github.com could not be reached: fetch failed (connect EPERM 127.0.0.1:9 - Local (0.0.0.0:0))" |

- In the sandbox a dead proxy gives `EPERM`, not `ECONNREFUSED`. In C the
  proxy appears only as the address inside the raw cause; the sentence
  blames github.com.
- The real install needed `NODE_USE_ENV_PROXY=1` here: `node probefetch.mjs`
  gave `ENOTFOUND` without it and 200 with it. The app does not set it, so
  **Install fails behind a proxy** until row 19.
- `secs()` rounds a sub-second wait up, so a 100 ms test wait reads "trying
  again in 1s". Cosmetic: real waits are 8 s and more.

**What the hosts send** (the fix phase, before refusing `text/html`): `curl
-sI -L -r 0-15 <the interpreter's URL>`, `curl -sI -r 0-15 <absl_py's wheel
URL>`, and the wheel again with `-H 'Accept-Encoding: gzip, deflate, br'`.
github.com's 302 is `text/html` (a hop, never read as the file);
release-assets answers 206 `application/octet-stream`;
files.pythonhosted.org answers `application/octet-stream` with no
`Content-Encoding` even when gzip is asked for (`content-length` 137410
for absl_py). So refusing `text/html` before the body refuses nothing real.

**Node's manual redirect** (a verifier): Node 24.18.1's fetch with
`redirect: 'manual'` against the interpreter's URL (`NODE_USE_ENV_PROXY=1`,
github.com allowed) gave status 302, type `basic`, and `Location` on
release-assets.githubusercontent.com. undici returns the real response for
`'manual'`, not an opaque redirect ("Not compliant on purpose",
`node_modules/undici/lib/web/fetch/index.js:1190-1196`, read by the
fetcher's builder). That is what following redirects by hand, to name each
hop's host, relies on. Electron's `net.fetch` with `'manual'` is unmeasured
(row 19).

**The log line on success** (the fix phase's real run): "cpython-3.14.8+20261001-aarch64-apple-darwin-install_only_stripped.tar.gz
came from release-assets.githubusercontent.com: 26680498 B, its sha256
verified"; decorator (10,365 B) and lazy_loader (8,044 B) from
files.pythonhosted.org.

### The unpacker on the real archives

**The census** (the fetcher's builder, a stdlib Node walker, `node
census.mjs row26/<mac|win>.tar.gz`): all 1,698 Mac and 2,190 Windows headers
carry POSIX magic `ustar\0` `00`; no duplicate names, none `safeMemberPath`
refuses; names joined through the prefix 9 and 6. The Mac: 1,689 files,
68,060,050 B, longest 106, folder 97, modes 1,670 × 0664 and 19 × 0775, tar
69,373,952 B; Windows: 2,190 files, 61,643,159 B, longest 105, folder 86,
2,176 × 0666 and 14 × 0777, tar 63,301,120 B. These agree with §57.

**`unpackTarGz`**, `npx vitest run tests/unpack.test.ts --reporter=verbose
--silent=false` (the builder, twice):

| | Mac | Windows (unpacked on the Mac as data, never run) |
|---|---|---|
| result | 1,689 files, 68,060,050 B, 9 links, 160 folders, longest 106 / 97 | 2,190 files, 61,643,159 B, longest 105 / 86 |
| time | 503 ms, then 423 ms | 438 ms |
| against tar's tree | 1,858 paths equal: types, sizes, link targets and the 19 x bits | equal path for path and size for size |
| after the fix phase (`-t real`) | 421 ms | 467 ms |

- The interpreter it wrote answers `-I -c "import sys, ssl;
  print(sys.version)"` with "3.14.8 (main, Oct 1 2026, 20:50:07) [Clang
  22.1.3 ]", which answers slice A's open question of whether the tree runs
  when the app writes it. A verifier diffed its own `find`/`stat` listing
  of the unpack against tar's (1,859 lines with the root, `diff` exit 0)
  and ran `import ssl, sqlite3` from it; and Windows' 2,190 size-and-name
  lines against `tar -tzvf`'s, `diff` exit 0.
- **The compile on that tree** (`-I -m compileall -q -j 1`): 1,811 ms, then
  1,726 ms, 1,059 `.pyc`, **18,965,516 B**, 77,878 B less than §57's
  19,043,394 B (`find row26/mac-compiled/python -name '*.pyc' | xargs stat
  -f %z`). The `.pyc` carry their source's absolute path (`co_filename`):
  §57's tree sat under a 114-character root (`echo -n "$PWD/mac-compiled" |
  wc -c`), this one under 40, about **1,052 B per character of root**. So a
  user's `bytesOnDisk` moves by about 100 KB per 100 characters of their
  userData path.

**An unpack outside the root** (a verifier, then the fix phase, `4b9073d`).
An archive of three members, `X -> .`, `x/y/L -> ../..` and
`x/y/l/evil.txt`, was accepted by `TarStream` and `unpackTarGz`, and on
this Mac `readdir('<tmp>/root/python')` returned `['1', 'evil.txt']`: the
file landed in the version folder's parent. `L` is inside on paper (two
levels up from `x/y`), but APFS (and NTFS) fold case, so `x/y/l` went
through it, and the check "no member at or under an earlier link" compared
names exactly. The case that needs the fold is a link one level shallower
than its name (`a/X -> ../c`, then `a/x/y/L -> ../../../other`), which a
rule against links to an ancestor alone does not stop. Three layers now:
names folded (NFC, then case) when judging "under a link"; no link to its
own folder or above; and `realpath` of each folder's deepest existing part
checked inside the root before it is made. The archive's sha256 pin had
limited it to a bad manifest.

**Renames on Windows**: `graceful-fs` 4.2.11
(`node_modules/graceful-fs/polyfills.js:90-123`) retries `EACCES`, `EPERM`
and `EBUSY` on win32 for up to 60 s, its backoff growing 10 ms at a time to
100 ms, and only while the destination stats `ENOENT`; its comment names
antivirus holding files for up to a minute. `renameWithRetry` takes 10
tries, 50 ms doubling to a 2 s cap, 9.15 s in all, and does not copy the
`ENOENT` rule, since the receipt's rename may replace a file. Unmeasured on
the Surface (row 27).

### The self-test

**`identity.onnx`** (the self-test's builder): 80 B, sha256
`5ec65a9b7e916737db9913eed0db9909cc08c833526715129d88e42cc14e4104`, IR 7,
opset 13, producer "forge", one Identity node, `x` float [1, 1] → `y` float
[1, 1]. Written by a stdlib protobuf encoder (`sidecar/.venv/bin/python -I
make_identity_onnx.py <out>`): the onnx package could not be fetched, pip's
TLS failing through the sandbox's proxy (`SSLCertVerificationError('OSStatus
-26276')`, as in §57). onnxruntime 1.30.0 (CPU) reports `x` [1, 1]
`tensor(float)` and `y` [1, 1], and returns [[0.5]] for [[0.5]]; a
verifier's [[0.25]] came back [[0.25]].

**mediapipe's library** (mediapipe 0.10.35 on the dev venv, no Metal; the
bootstrap's path, the three imports, then the load, `.venv/bin/python -E
-s -B -c …` from `sidecar/`): after the imports (0.119 s)
`mediapipe_c_bindings._shared_lib` is None; `load_raw_library()` then took
**0.068 s** and returned `CDLL '…/mediapipe/tasks/c/libmediapipe.dylib'`.
With the load in the worker's `_mediapipe()`, `faces.int`'s ready line reads
"ready 0.10.35 0.106", 177 ms wall (slice A: 143 ms, a 0.076 s import).

**The groups on the dev venv** (CPython 3.14.6; `PYTHONPATH=sidecar
sidecar/.venv/bin/python -B -c "from forge_sidecar import selftest;
selftest.selftest()"`, ms, every group exit 0):

| run | asr | beats | onnx | vision | sklearn | faces | total |
|---|---|---|---|---|---|---|---|
| 1 | 245 | 1,242 | 107 | 317 | 748 | 181 | 2.84 s |
| 2 | 248 | 942 | 104 | 312 | 730 | 182 | 2.52 s |
| 3 | 251 | 949 | 102 | 311 | 716 | 172 | 2.50 s |

A verifier, driving the real helper by hand (`.venv/bin/python -E -s -u -B
-m forge_sidecar`, hello then `system.selftest`): Python 3.14.6, 12
capabilities, six progress lines "checking <g> · i of 6" and a final 1.0
with no words; asr 292, beats 980, onnx 108, vision 315, sklearn 733, faces
179 ms; the keys exactly `SELFTEST_GROUPS`' in order. With
`subprocess.Popen` wrapped and each plain source ending in a pid print and
`sys.exit(7)`: 6 calls, 6 distinct pids, each a child of the helper, and
each plain group answered exit 7 with its own line.

**What each group's child has loaded** (each group's own command with a
probe appended):

| group | `sklearn` in `sys.modules` | soxr | numba's `_typeconv` | modules |
|---|---|---|---|---|
| asr | no | no | no | 398 |
| beats | no | yes | yes | 1,318 |
| onnx | no | no | no | 189 |
| vision | no | no | no | 556 |
| sklearn | yes | no | no | 1,116 |
| faces (the worker's `_mediapipe()`) | no | — | — | 340, in 0.102 s |

So no group but sklearn's imports scikit-learn, whose Windows wheel
preloads its `msvcp140.dll` on import, and beats' `stft` is what loads soxr
and `_typeconv` (CLIPS §3a.3's reason for it).

- `-m site` under `-E -s -B` puts the absolute cwd first on `sys.path`;
  `-c` puts `''`. The base interpreter's `python314.zip` is on `sys.path`
  and not on disk, so the check resolves a missing path through its longest
  existing ancestor.

### Races the tests and the verifiers found

- **The lock, in one tick** (the job's builder, mutation J26): the
  in-process registry was set only after `createExclusive` resolved, so a
  sweep started in the same tick as a job made its own create, read the
  job's lock as a stale one with its own pid, and took it over. The key is
  now reserved before the first await.
- **Repair's idle and stop** (a verifier, the real service's
  `helperControl`, a real job and the fake helper as `FORGE_PYTHON`, a
  caller looping `await getSidecar().request('fake.wait', {ms: 150})` three
  times during a Repair): `["ok0", "err1: The AI helper is shutting down",
  "err2: The AI helper is being repaired"]`, on 4 runs of 4. A sequential
  caller's next request went out between `whenIdle`'s resolution and the
  hold, and the stop cut it off. Fixed in `bcfc515` by looping
  idle → in-use → `busy()` with the hold and the stop in the same tick.
- **A window starting from the pack during Repair's download** (the same
  verifier): with the download gated and `in-use/200 = {pack: 1}` written
  for a live pid, the job ended Done with `["hold", "stop", "unlink
  receipt:1", "rm:1"]`. The in-use records are now read again after the
  download.
- **A guard that certified nothing**: deleting `sweepPlan`'s `if
  (v.receipt === 'unparseable') continue` passed every committed test (64
  passed and 1 failed in the verifier's run, the failure its own scratch
  case), because every fixture put the torn receipt above the current number,
  where the older-number rule cannot reach it. Both test files now put one
  below.

### Test times

The job's property test (bar never down, over 12 seeds) took 23,443 ms
with chunks down to 1 byte (about 100,000 `appendFileSync` and
`setImmediate` calls an install) and 225 ms with a 200-byte floor; the file
now runs in about 0.85 s. `tests/sidecar/test_selftest.py` runs 25 in
11.4 s, `pipStage` about 2.3 s, `packCheck` about 3.2 s; `sidecar.int`'s
self-test case about 3.0 s on the venv. The sandbox's temp folder had
26.3 GB free (`statfsSync`); `helperIpc`'s test runs the real `statfs`
against the real `HELPER_PACK`, so it needs about 0.9 GB free.

### The suites at `08984ee`

Run by the recorder to a file (`--reporter=json`), exit 0: `fetchFile` 20,
`tarStream` 20, `unpack` 20 (the real-archive cases ran), `pathBudget` 7,
`pipStage` 12, `packCheck` 18, `helperPackJob` 40, `helperLock` 12,
`installStages` 18, `sidecarService` 36, `helperIpc` 4, `installDeps` 5,
`renderer/helperJobRow` 3, `helperPython` 28, `ytdlpBinary` 19,
`sidecar.int` 20, `sidecarMedia.int` 1 ("Ran 132 tests", OK) and
`helperPack.int` 11 skipped (no `FORGE_PACK_REAL`): 283 passed, 11
skipped, 18 files. `PYTHONPATH=sidecar sidecar/.venv/bin/python -m
unittest discover -s tests/sidecar -p test_selftest.py`: "Ran 25 tests in
11.367s", OK. The sandbox prints "ERROR: failed to copy trust settings of
system certificate-25291" for every Node child, onnxruntime 1.30 warns
"Failed to persist telemetry device ID", and CFNetwork warns about
`~/Library/Caches/python3.14/Cache.db` during the depth download: noise,
not the pack.

### What this settles

1. **The bar is 45 / 5 / 15 / 35**, and the check moves it.
2. **pip compiles** (`--no-compile` costs 0.29 s at every start for
   109 MB).
3. **The dist-info count is the bar's measure for pip** (row 34).
4. **File-level resume stays**; range resume is possible on both hosts
   (row 33).
5. **hf-xet is not needed for depth** (row 35's first half).
6. **`bavail × bsize` is `df`'s Avail** on APFS.
7. **The manifest's pre-CI Mac figures hold** within 0.11 % for bytes and
   exactly for the paths, until CI's install replaces them.
8. **The 90 s hello and 60 s group ceilings hold on the Mac** with about 6×
   and 3× margin.
9. **Install fails behind a proxy on Node's fetch**: row 19 is needed
   before testers on proxies.

### Still unmeasured, and whose

- **The Surface:** row 27 (Defender's share, the rename retries against
  9.15 s, the stage weights), row 29 (the cold hello after an install and
  after a reboot), row 30 (the faces group's ctypes line on a machine
  without the runtime; its wording is from CPython's `callproc.c`), row 32
  (`taskkill /f /t` on pip and the compile, Mark of the Web, SmartScreen),
  the 8.3-name `realpath`, and the receipt's walk there (13,525 files and
  about 0.37 s with the receipt on the Mac).
- **CI:** row 28 (`bytesOnDisk` and the paths on both platforms), row 37,
  and every test of this slice on Windows (nothing is pushed). *(This
  slice's tests first ran on Windows on 2026-10-16, red on four test
  shapes; §59.)*
- **Row 19:** `net.fetch`, its `'manual'` redirect, and a proxy's own
  sentence. *(Electron's half probed 2026-10-16, §59: `net.fetch` cannot
  carry the hand-followed redirects, so the pack's fetch is `net.request`.)*
- **Row 35's other half:** asr's download without hf-xet. *(Passed
  2026-10-16, §59; hf-xet left the lock as pack 2.)*
- **Not established:** what the first load of a new native file waits on.
- **A decision, not a measurement:** numba's cache in the installed pack
  (`NUMBA_CACHE_DIR`, or the drift accepted). *(Decided as
  `NUMBA_CACHE_DIR`, CLIPS §16.52, and measured, §59.)*

## 59. The AI helper's last slice — the speech model's pin and its download without hf-xet (row 35), Electron's fetcher probed (row 19), numba's cache moved (§16.52), hf-xet out of the lock, the harness and census, and the first Windows CI run after slices A and B (row 37; the pack's own CI steps first run on the push after this one) (2026-10-16)

For `docs/CLIPS.md` §3a.4–§3a.7 and §3a.8 rows 19, 35 and 37, Step P's
slice C: thirty-one code commits after `c7a2a86`, `aa377f9` … `1a043c9`,
then the record's own (`69f8758`, `6d456a2` and this correction), pushed
together on 2026-10-16. `c7a2a86`, which carries slices A and B, was
pushed the same day, and its Windows CI run is the last part of this
section. Development Mac (M1 Pro, macOS 26.5.2), inside the dev sandbox: no
Metal, no port to bind, the network through a filtering proxy that lets a
command reach only the hosts it names. The one exception is row 19's probe,
run as an Electron main-process script in the user's own Terminal, outside
the sandbox. Each number names who measured it: the speech-model lane (the
pin, row 35's asr half, pack 2), the packaging and CI lane (row 19, the URL
probe, the PE listing, the installs in clean copies), the main-process lane
(numba's cache, libuv's codes), the window lane and the harness lane (the
row on screen, the harness check, the census), the CI reader, three
verifiers, the fix phase, or the recorder (the suites at `1a043c9`).

### The speech model's pin

The speech-model lane, with `huggingface.co` allowed:

    curl https://huggingface.co/api/models/Systran/faster-whisper-small?blobs=true

`sha` **`536b0662742c02347bc0e980a01041f333bce120`**, `lastModified`
2023-11-23T10:57:09Z. The same commit, with the same sizes, was already in
the app's `userData/models` on the dev Mac, where Transcribe had fetched it
at `main`. Every file:

| file | bytes | fetched by the press |
|---|---|---|
| `.gitattributes` | 1,477 | no |
| `README.md` | 1,998 | no |
| `config.json` | 2,370 (blob `e5047537…`) | yes |
| `model.bin` | 483,546,902 (LFS sha256 `3e305921506d8872816023e4c273e75d2419fb89b24da97b4fe7bce14170d671`) | yes |
| `tokenizer.json` | 2,203,239 (blob `7818adb6…`) | yes |
| `vocabulary.txt` | 459,861 (blob `c9074644…`) | yes |

- **What the load needs is 486,212,372 B**, the four files WhisperModel
  reads. `formatBytes` writes it "464 MB", the plan's figure, so the press
  reads "Get the speech model · 464 MB". The helper's own progress
  messages use `media._megabytes`, which is decimal (486 MB), so the window
  shows the fraction and its own label, never the message's size.
- faster-whisper 1.2.1's `allow_patterns` also list
  `preprocessor_config.json`; this repository has none.
- The resolve URLs (`curl -D -` with a `0-0` range): `config.json` answers
  307 to `/api/resolve-cache/…` on `huggingface.co` itself; `model.bin`
  answers 302 to `us.aws.cdn.hf.co/xet-bridge-us/…` with `X-Linked-Size:
  483546902`. So the speech model needs `*.hf.co` as BiRefNet does
  (`SIDECAR.md`).
- A verifier fetched the API again: the same sha and the same four sizes,
  summing to `asr.py`'s `MODEL_FILES` exactly.

### Row 35, asr's half: the download without hf-xet

The speech-model lane, on a copy of the installed pack 1:

1. `cp -Rp <pack 1> $TMPDIR/forge-hfxet-asr/1` (689,492 KiB by `du`) took
   7.5 s.
2. `<copy>/python/bin/python3.14 -E -s -m pip uninstall -y hf-xet` printed
   "Successfully uninstalled hf-xet-1.6.0" (`hf_xet` was 7,672 KiB and its
   dist-info 316 KiB by `du`); `find_spec('hf_xet')` then returned None.
3. `node scratchpad/measure/requests.mjs <copy python> sidecar <userData>
   '<requests JSON>'`, a driver new for this (from `hello.mjs`) that sends
   several requests to one helper. It starts the pack rung's `-E -s -u -B
   -m forge_sidecar` from `sidecar/`, with `PYTHON*` and `HF_*` dropped,
   `FORGE_MODELS_DIR` and `FORGE_CACHE_DIR` under a temp userData,
   `HF_HUB_DISABLE_XET=1` and `HF_HUB_DISABLE_TELEMETRY=1`. Allowed:
   `huggingface.co`, `*.hf.co`, `cdn-lfs.hf.co`, `cdn-lfs-us-1.hf.co` and
   `cdn-lfs.huggingface.co`.

The hello took 12,970 ms, cold (a copy is new files, §58), and listed
`asr.model` and `asr.transcribe`. Then, in one session:

| request | answer | time |
|---|---|---|
| `asr.model {}` | present false, bytes 486,212,372, label "the speech model", host `huggingface.co` | 1 ms |
| `asr.transcribe` | −32001 "The speech model is not downloaded yet" | 0 ms |
| `asr.model {download: true}` | present true, after 54 progress notifications | 14,681 ms |
| `asr.model {}` | present true | 2 ms |
| `asr.transcribe` on the speech file | 22 words, language `en` at probability 1, `durationMs` 7297 | 2,127 ms |

- **The download**: "downloading the speech model (under 1 MB, first run
  only)" at 13,172 ms, "(2.2 MB, …)" at 13,326 ms, and "(484 MB, …)" from
  14,013 to 27,648 ms. So `model.bin` took about 13.6 s (about
  33.8 MiB/s), and the whole 486,212,372 B 14.68 s (about 31.6 MiB/s),
  from `huggingface.co` and `us.aws.cdn.hf.co`. No sandbox violation was
  reported; stderr held only huggingface_hub's "You are sending
  unauthenticated requests to the HF Hub".
- **The transcription**: "loading small", then "analysing audio" 740 ms
  later; the words "And so, my fellow Americans, ask not what your country
  can do for you, ask what you can do for your country."
- **On disk**: four blobs, 486,212,372 B (486,212,563 B with
  `CACHEDIR.TAG`), 483,892 KiB by `du`; the snapshot folder holds 4
  symlinks.
- **A fresh session with NO host allowed**: hello 319 ms, `asr.model`
  present true, the transcription 1,555 ms and the same 22 words. So a
  session's first load asks no host (`local_files_only=True` on the
  snapshot's path).
- **The fixture**: `espeak-ng -v en-us -s 150 -w speech.wav "<the
  sentence>"`, 7.297 s at 22,050 Hz mono, converted to 16 kHz FLAC by the
  bundled ffmpeg for `asr.int` (`$TMPDIR/asr-check/jfk.flac`).
  `tests/fixtures` has no `jfk.flac`, and macOS `say` writes empty 4,096 B
  files in the sandbox.
- The copy is deleted.

**A verifier on pack 2, by hand** (its own `python3.14`, `-E -s -u -B -m
forge_sidecar`, `HF_HUB_DISABLE_XET=1`, no host allowed): on an empty
models folder `asr.model {}` gave present false and 486,212,372 B,
`asr.transcribe` −32001 in 0 ms, and `{download: false}` and `{download:
'true'}` fetched nothing and made no models folder. With the lane's seeded
models: hello 275 ms, present true, `jfk.flac` transcribed in 2,439 ms to
the same 22 words, and `model: 'tiny'` refused.

**What it settles:** neither of the pack's Hugging Face downloads needs
hf-xet (depth's passed on 2026-10-14, §58), so it leaves the lock.

### hf-xet out of the lock: pack 2

**Its share**, measured the two ways the PRE-CI figures were (the
speech-model lane):
- the Mac: hf-xet's 9 RECORD files in the dev venv, `stat()`ed,
  **8,152,766 B**. The 47 distributions still summed to 587,943,059 B in
  10,728 files that day; the 46 sum to 579,790,293 B in 10,719;
- Windows: `curl -r -65536` of `hf_xet-1.6.0-cp38-abi3-win_amd64.whl`
  (4,033,128 B) and its central directory parsed: 7 entries,
  **9,805,289 B** uncompressed (`hf_xet.pyd` 9,499,136 B), of which `.py`
  107 B. `pack_lock.py` takes the index bytes out, and the `.py` bytes out
  of the sum it scales by the dev venv's `.pyc` ratio (105,047,119 /
  79,995,354), so about 140 B more.

**The bump** (`sidecar/.venv/bin/python -I scripts/pack_lock.py --bump
--check-github`, with `pypi.org`, `files.pythonhosted.org` and
`api.github.com` allowed). The completeness check passed on both targets
(46 and 47 lock lines; allowlisted: huggingface-hub → hf-xet and mediapipe's
two; colorama still Windows' only extra), and both interpreter pins matched
GitHub's release `20261001` (26,680,498 B, `69e48cd7…`; 23,227,899 B,
`b7ff8b70…`).

| | darwin-arm64 | win32-x64 |
|---|---|---|
| wheels | 46, 147,633,807 B | 47, 187,843,524 B |
| with the interpreter (the button) | 174,314,305 B, **"166 MB"** | 211,071,423 B, **"201 MB"** |
| lock sha256 | `ed220aedbf65b240650da4c7904f8ef955ff9a2c6f8d6f008a08ce1280a2abb2` | `ecbbec7b85fbcf89f866e34140510e1e60e52db903c6f4aae62db9d03d07e3ec` |
| lock file | 49 lines (3 of header) | 50 |
| `bytesOnDisk`, PRE-CI | 666,871,585 B | 718,681,542 B |
| what `formatBytes` writes for it | **"636 MB"** | **"685 MB"** |

Pack 1's hashes (`9932ef36…`, `6ec44386…`) stay in `history.json`.
`resolved.json` gains `"excluded": ["hf-xet"]`; `expects` gains `asr.model`,
so the row counts 9 features.

- **`formatBytes` writes GB only from 1 GiB**, so neither platform's pack
  reads in GB on screen: 666,871,585 B is "636 MB", not the "0.6 GB" the
  lane's note gave. (§3a.1's slice-A note said pack 1's 675,024,351 B
  would print "0.6 GB"; it prints "644 MB". Corrected there.)
- **The guards.** Before `--bump` the run exited 1, "the lock or
  interpreter of ['darwin-arm64', 'win32-x64'] changed under pack 1; run
  again with --bump to make it pack 2", and the five generated files'
  sha256 were unchanged. A second `--bump` exited 1, "--bump, but nothing
  changed since pack 2". A rerun without `--bump` reproduced every file
  byte for byte. In a scratch copy with the allowlist entry deleted, the
  run exited 1: "darwin-arm64 needs hf-xet (huggingface-hub: "hf-xet<2.0.0,
  >=1.5.2; platform_machine == …"), which EXCLUDE leaves out of the pack".
- A verifier, in a clean copy with `sidecar/.venv` linked: HEAD's history
  and no `--bump` exited 0 and reproduced all five files; pack 1's
  `history.json` (from `1a5051c^`) and no `--bump` exited 1 with the
  sentence above, the other four files unchanged.

### Pack 2 installed on the Mac (rows 27 and 28 again)

**The speech-model lane's install** into a fresh userData under "Forge
Bräutigam" (`FORGE_PACK_REAL=1 NODE_USE_ENV_PROXY=1 FORGE_PACK_KEEP=1 npx
vitest run tests/integration/helperPack.int.test.ts`, with `github.com`,
`release-assets.githubusercontent.com`, `objects.githubusercontent.com` and
`files.pythonhosted.org` allowed), and **the packaging lane's four** in
clean copies, into `$TMPDIR/laneC-pack é/userData`:

| | speech-model lane | packaging lane (a), fresh | (c), stale receipt | (d), with `2664a63`'s fetchFile |
|---|---|---|---|---|
| the job | **58,312 ms** | **52,997 ms** | 54,000 ms | 50,460 ms |
| Checking | 4 ms | 1 ms | | |
| Downloading | 5,366 ms, 174,314,305 B at 30.98 MiB/s, 47 of 47 files | 6,317 ms at 26.32 MiB/s | 5,284 ms (31.46 MiB/s) | 5,101 ms (32.59 MiB/s) |
| Unpacking | 3,498 ms (unpack 948, compile 2,550) | 2,668 ms (unpack 482: 1,689 files, 68,060,050 B, longest 106 / 97; compile 2,186) | | |
| Installing the libraries | 12,893 ms | 11,504 ms | | |
| Checking the AI helper | 36,549 ms | 32,505 ms | | |
| the first hello | 11,357 ms | 11,089 ms | 11,060 ms | |
| asr / beats / onnx / vision / sklearn / faces | 252 / 20,314 / 108 / 288 / 2,045 / 1,406 | 211 / 17,414 / 108 / 284 / 1,770 / 937 | beats 19,779 | |

Every group exited 0. (c) is the receipt's `lockSha256` zeroed, which the
test removes and installs fresh; (d) ran in vitest, where `packFetch`
keeps Node's fetch, so it proves the changed `fetchFile.ts`, not
Chromium's stack. Both (c) and (d) passed 11 of 11; (a) passed 10 of 11,
the progress case failing on the check's new per-group texts (`a1aaf0e`),
which would have failed CI's first push and was fixed in `446f99b`.

**The receipt and the disk:**

| | speech-model lane | packaging lane (a) |
|---|---|---|
| `bytesOnDisk`, apparent | 667,609,685 B (+0.11 % on the PRE-CI 666,871,585) | 667,495,529 B |
| `du` | 697,860,096 B | 697,757,696 B (`du -sk`) |
| longest path / directory | 161 / 107 | 161 / 107 |
| files, folders | 13,515, 1,441 | 13,515, 1,441 |
| `spaceNeeded` | 925,304,480 B | 925,304,480 B |

Pack 1's first install was 675,763,387 B in 13,525 files and 1,446 folders
(§58): pack 2 is 8.2 MB, 10 files and 5 folders less, hf-xet's share. On
the packaging lane's run `statfs` `bavail × bsize` equalled `df`'s Avail
again (23,880,040,448 B). 46 dist-infos; `asr.model` among hello's
capabilities.

**pip check** in pack 2 exits 1 with exactly three lines:
"huggingface-hub 1.31.0 requires hf-xet, which is not installed.",
"mediapipe 0.10.35 requires matplotlib, which is not installed." and
"mediapipe 0.10.35 requires opencv-contrib-python, which is not
installed." `venv.ts` `pipCheckProblems` allows the first only while the
lock pins no `hf_xet` wheel.

**The cached mode** (`helperPack.int` with `FORGE_PACK_USERDATA` over a pack
this build accepts, which runs the job's Check again and every assertion):
the packaging lane's run took 2,907 ms (hello 294 ms; asr 211, beats 873,
onnx 108, vision 247, sklearn 630, faces 179 ms; the helper's calls
`['restart']`), 11 of 11 in 4.2 s. A verifier on its own copy of pack 2
under `$TMPDIR/verC2-cached é/userData`: 11 of 11, 0 of 47 files fetched,
the check 36.2 s (a copy is cold). The fix phase's, after `3e90349`: Check
again 2,982 ms, 12 of 12.

**Through the pack** (the packaging lane, `FORGE_HELPER_PACK=<that
userData>`): `packPipCheck.int` 1 of 1; `sidecarMedia.int` 1 of 1, "Ran 148
tests in 15.5 s" on `…/python/2/python/bin/python3.14`, 0 skipped. With
`FORGE_HELPER_PACK="$TMPDIR/no pack here"` both fail, "names no AI helper
pack that runs here". The speech-model lane: `asr.int` and `sidecar.int`
from inside pack 2 with no host allowed, 28 passed. The scratch userData
(0.9 GB) and the clean copies are deleted; pack 2's kept folder is
`$TMPDIR/forge-pack-RdsNTS/Forge Bräutigam/userData/python/2`, and pack 1's
is gone.

### numba's cache, moved (§16.52)

**The main-process lane**, on the kept pack 1
(`$TMPDIR/forge-pack-mhKz4Q/Forge Bräutigam/userData/python/1`):

1. `find <pack> \( -name '*.nbi' -o -name '*.nbc' \)`: 38 files,
   1,190,255 B (`stat -f %z` summed), in `librosa/__pycache__` (18),
   `librosa/core` (6) and `librosa/util` (14), as §58 found them.
2. Those files alone deleted (`find …/site-packages/librosa \( -name '*.nbi'
   -o -name '*.nbc' \) -delete`): 0 left.
3. `FORGE_HELPER_PACK=<userData> npx vitest run
   tests/integration/beatsNumbaMeasure.tmp.int.test.ts`, a temporary copy
   of `beats.int` whose one change passed `cacheDir` and `modelsDir` under
   that userData (deleted afterwards): exit 0, 13 passed, 10.24 s.
4. **After: 0 cache files in the pack; 38 in
   `<userData>/helper-cache/numba`, 1,190,271 B**, in three folders
   (`librosa_83e5b18f…`, `core_18491b81…`, `util_03d837dd…`). 16 B more than
   in the pack: the index files carry the source's path.
5. `beats.int` as committed: 13 passed, and **38 files, 1,190,239 B, in the
   pack again**. Its launch (`venv.ts` `launchFor`) passed `cacheDir: ''`,
   so `NUMBA_CACHE_DIR` was never set.

A verifier reproduced step 5 on its own copy of pack 2 (38 files,
1,186,879 B; 0 before, and `helperPack.int`'s cached mode wrote none), and
saw that CI's step 4 would then save the drifted pack into its cache. **The
fix phase** (`3e90349`): `venv.ts` `packCacheDir` gives `packLaunch`
`<userData>/helper-cache` beside `python/<n>` (or a folder in the OS temp
dir). On pack 2: `beats.int` 13 of 13, 0 files in the pack, 38 in
`helper-cache`. With the old `''` put back: 38 files, 1,190,223 B, in the
pack, and the cached `helperPack.int` failed exactly its new case ("no
.nbi or .nbc in the version folder"), 11 of 12; restored, 12 of 12.

The four byte counts (1,190,255, 1,190,239, 1,190,223, 1,186,879) are 38
files each time; the main-process lane reads the differences as the index
files carrying their source's path, which moves with the userData path's
length (not measured further).

### Row 19: Electron's fetcher, probed

**The packaging lane**, `npx electron scripts/probe-netfetch.mjs
<out.json>`, run twice in the user's Terminal on the dev Mac (its tabs
closed afterwards): Electron 44.3.0, Chrome 152.0.7977.78, Node 24.20.0,
darwin-arm64, `net.isOnline()` true, no proxy variables, and
`session.resolveProxy` "DIRECT" for `github.com`,
`release-assets.githubusercontent.com` and `files.pythonhosted.org`. The
probe's raw output went to the session's scratchpad (`netfetch.json`,
`netfetch2.json`), which does not outlive the session, so the table below
is the record; the raw files held GitHub's signed redirect URL, expired at
16:37Z.

| call | what came back |
|---|---|
| `net.fetch(<interpreter URL>, {redirect: 'manual'})` | **rejects**: `Error` "Redirect was cancelled" (399 and 306 ms). No 302, no `Location`, not an opaque redirect |
| `net.fetch(…, {redirect: 'follow'})`, `Range: bytes=0-1023` | 206, type `default`, **`response.url` "" (empty)**, `redirected` false; `content-range` "bytes 0-1023/26680498", `content-length` 1024, `application/octet-stream`, no `content-encoding`, `server` Windows-Azure-Blob/1.0; 1,024 B read |
| the same, no range | 200, `content-length` 26680498; the first 4 MiB in 88 chunks of 1 to 80 KiB, the first at 0 ms, the last at 144 ms |
| the smallest wheel (lazy_loader, 8,044 B), `'manual'` | 200 directly (no redirect), 2 chunks, sha256 the pin's, `binary/octet-stream` |
| `net.request({redirect: 'manual'})` | emits `'redirect'` (302, GET, the release-assets URL, 15 header names, `location` among them) at 34 ms; the abort is clean |
| `net.request` to that hop | `Range: 0-1023`: 206, `bytes 0-1023/26680498`, 1 chunk of 1,024 B; unranged: 200, 4 MiB in 83 chunks; `followRedirect()` by hand: 206 `bytes 0-15/26680498` |
| a session's `webRequest` around `session.fetch` | `onBeforeRedirect` fires (`github.com` → release-assets, 302), `onCompleted` on release-assets (206) |

**Errors**, every one a plain `Error` whose message is the code, with no
`code` property and no `cause`, the same through `net.fetch` and
`net.request`:

| | |
|---|---|
| a name that does not resolve | `net::ERR_NAME_NOT_RESOLVED` (109 ms) |
| port 9 | `net::ERR_UNSAFE_PORT`: Chromium blocks the port, so it says nothing about a refused connection |
| closed port 59999 | `net::ERR_CONNECTION_REFUSED` |
| dead proxies `http://127.0.0.1:9` and `:59998` | `net::ERR_PROXY_CONNECTION_FAILED` (`resolveProxy` "PROXY 127.0.0.1:9") |
| a proxy whose name does not resolve (`forge-probe-proxy.invalid:3128`) | `net::ERR_PROXY_CONNECTION_FAILED` (183 ms) |
| a cancel before the answer | `DOMException` AbortError "This operation was aborted" (code 20) |
| a cancel in the body | AbortError, code `ABORT_ERR`, cause `ERR_STREAM_PREMATURE_CLOSE` |

**What it settles:** `net.fetch` cannot carry the hand-followed redirects
that name each host (`'manual'` rejects; `'follow'` leaves the URL empty),
so the app's pack fetch is `src/main/net/chromiumFetch.ts` over
`net.request` in its `'manual'` mode, which hands the 3xx back with its
`Location` as undici does (§58), every request `cache: 'no-store'`.
`installDeps.ts` `packFetch()` picks it inside a ready Electron; vitest and
CI keep Node's fetch. `fetchFile.ts` reads Chromium's `net::ERR_` network
codes as network failures (retried; not a certificate, a cancel, an unsafe
port or a policy block), and a failing proxy is now a `ProxyError` that
names it: "the proxy 127.0.0.1:59998 (this computer's proxy settings)
could not be reached: net::ERR_PROXY_CONNECTION_FAILED" on Chromium (the
address from `session.resolveProxy`), and "the proxy 127.0.0.1:9
(HTTPS_PROXY) could not be reached: fetch failed (connect EPERM 127.0.0.1:9
…)" on Node under `NODE_USE_ENV_PROXY=1` (`NO_PROXY` honoured). The retry
line names the proxy too. Without `NODE_USE_ENV_PROXY` Node's failure stays
the host's (§58's runs A and B).

**Not measured:** a real system proxy (none was available), one Hugging
Face press and one `fetch_url` press behind it (row 19's widened half),
and the app itself running Install on `chromiumFetch` (the sandbox cannot
start Electron). The clean Mac (§3a.9) is that Install's first run.

### The URL probe and the native-import listing

**The URL probe** (the packaging lane, `NODE_USE_ENV_PROXY=1 node
scripts/probe-pack-urls.mjs`, with `github.com`,
`release-assets.githubusercontent.com`, `objects.githubusercontent.com` and
`files.pythonhosted.org` allowed): on pack 1's manifest, 69 URLs for 97
pinned files, every one answering, in 0.6 s; on pack 2's, **67 URLs for 95
files**, every one answering, in 0.6 s. Every answer was 206 with a
`Content-Range` total equal to the pin; both interpreters landed on
`release-assets.githubusercontent.com` (26,680,498 and 23,227,899 B) and
every wheel on `files.pythonhosted.org`. The manifest is read through Node
24.18.1's own type stripping (`tsx` is not in `node_modules`), which prints
`MODULE_TYPELESS_PACKAGE_JSON` to stderr, cosmetic. A verifier: exit 0, 67
URLs in 0.8 s.

**The PE listing** (the packaging lane, `python3 -I scripts/pe-imports.py
<scratchpad>/row26/win`, the Windows interpreter's tree as row 26 unpacked
it): 48 `.pyd`/`.dll` files, 45 entries. `VCRUNTIME140.dll` resolves in
`python.exe`'s folder for 42 and beside the file for 2; `VCRUNTIME140_1.dll`
in `python.exe`'s folder for 1; none is "not in the pack", none unreadable.
Every import, unfiltered (`--raw`): system DLLs and `api-ms-win-crt-*`,
plus `python314.dll`, `libcrypto-3-x64`, `libssl-3-x64`, `libffi-8`,
`sqlite3`, `tcl90`, `tcl9tk90`, `libtommath` and `zlib1`. This agrees with
§57. That list is the committed bootstrap
(`tests/fixtures/pack-native-imports-win32.json`, `"recorded": false`), with
which the CI step lists and compares nothing; the full pack's list comes
from CI's first Windows run with the pack.

### libuv's codes for a refused spawn (the Group Policy sentence)

The main-process lane: `ELECTRON_RUN_AS_NODE=1
node_modules/electron/dist/Electron.app/Contents/MacOS/Electron -p
process.versions` gives Electron 44.3.0, Node 24.20.0, **uv 1.52.1**.
libuv's `src/win/error.c` at `v1.52.1`
(`raw.githubusercontent.com/libuv/libuv`):

| Windows error | libuv | Node's `code` |
|---|---|---|
| `ERROR_ACCESS_DENIED` | `UV_EPERM` | `EPERM` |
| `ERROR_ELEVATION_REQUIRED` | `UV_EACCES` | `EACCES` |
| `ERROR_BAD_EXE_FORMAT` | `UV_EFTYPE` | `EFTYPE` |
| `ERROR_ACCESS_DISABLED_BY_POLICY` (1260) | no case: `default: return UV_UNKNOWN` | **`UNKNOWN`**, errno −4094 |

So a Group Policy block (uv #6584's os error 1260) reaches Node as
`UNKNOWN`, and `client.ts` `startFailure` matches `EACCES`, `EPERM`,
`UNKNOWN` and errno 1260 for a spawn of the pack rung on win32. On this Mac
(Node 24.18.1, uv 1.52.1) a spawn of a missing file gives `{code: 'ENOENT',
errno: -2, syscall: 'spawn <file>'}` and of a 0644 file `{code: 'EACCES',
errno: -13}`. Other unmapped `CreateProcess` failures (WDAC's 4551,
`ERROR_VIRUS_INFECTED` 225) would also arrive as `UNKNOWN` and read as the
policy sentence: unmeasured, the Surface or a managed machine's.

### The row on screen, the harness check and the census

**The harness check** (`window.__forgeHelperPackCheck()`, the harness lane,
the preview on :5199 with the pane shown and the tab fronted; the page
1100×785 px): it passed in 5.27–5.30 s, then 5,654 and 5,758 ms after the
fix phase. What each step read on screen (the Mac, pack 2, the stub at
150 ms a step for the first install and 40 ms after):

| step | on screen |
|---|---|
| absent | the store absent and the reframe's helper missing; the offer 174,314,305 B, equal to `THIS_PACK.bytes` and `packBytes(manifest)` |
| the pointer | Follow the subject disabled, one pointer "needs the AI helper" titled "install it in Settings"; its press asked Settings for the row (`settingsFocus` [null, "helper", null]), the row's top at 484.1 px in a scroll box of 79–768 |
| Not installed | grey, "Install the AI helper · 166 MB", and under it "Uses about 636 MB on disk. Downloads from github.com (and the host it redirects to, today release-assets.githubusercontent.com) and files.pythonhosted.org. Its own Python; any Python on this machine is left alone." |
| installing | EXPORT "Installing the AI helper", running, "downloading · 26 of 166 MB · 56.7 MB/s" (the stub's clock, not a network); the row "Installing · downloading · 26 of 166 MB · 56.7 MB/s", no presses, "Its bar and its X are in EXPORT." |
| the X | 3 files verified, `bytesLeft` 147,364,318 B: "Install the AI helper · 141 MB left"; EXPORT cancelled |
| the second press | 61 speed texts by a MutationObserver, folded in order: checking space, downloading (from "26 of 166 MB", what the X kept), unpacking Python, installing libraries (0 … 46 of 46), "checking the AI helper · starting (the first start is slow)", "checking the AI helper", then "· asr", "· beats", "· onnx", "· vision", "· sklearn", "· faces"; then green "Running · Python 3.14.8 · pack 2 · 636 MB" with [Repair · 166 MB] [Remove], the gear's dot green, and "Follow the subject · gets the face finder, 1.1 MB, first time" pressable |
| Repair beside the running pack | EXPORT "Repairing the AI helper"; the row "Repairing · downloading · 0 of 166 MB", Repair and Remove disabled with the title "Repairing the AI helper — its bar and its X are in EXPORT"; Follow still pressable. After the fix phase it waits for 2 files, and after the X reads "Repair · 141 MB" (147,496,397 B left of 174,314,305) |
| the speech model | Transcribe greyed "needs the speech model"; the bar "Transcribe needs the speech model" with "Get the speech model · 464 MB" (486,212,372 B); after the press Transcribe live, Settings "Speech model · 464 MB · on this machine", the bridge given `{download: true}` |
| a failed beats group | grey "Running · 8 of 9 helper features · beats needs Microsoft's Visual C++ runtime", [Check again] [Repair · 166 MB] [Remove], the whole sentence under them with https://aka.ms/vs/17/release/vc_redist.x64.exe as a link; Check again turned the row green |
| Remove | "Remove the AI helper? It frees about 636 MB." with the box "also remove the downloaded models" off ("· 464 MB" beside it since `dca719c`); "Remove it" sent `{models: false}`; back to "Not installed" with "Install the AI helper · 166 MB", the speech model kept |
| damaged | red "Not running · Python is missing from the AI helper's folder (removed by antivirus?)", [Repair · 166 MB] [Remove], the hosts sentence |
| update | grey "Needs an update", [Update the AI helper · 166 MB], "The AI helper on this computer is from an older version of the app, and is not used until it is updated." and the hosts sentence |
| policy | red "Not running · Windows' policy on this computer blocks programs in your user folder; ask whoever manages it, or point FORGE_PYTHON at an allowed Python", [Repair · 166 MB] [Remove] (the hosts sentence under them since `0537c12`) |
| unsupported | grey "Not available on this computer · The AI helper needs macOS 14 or later", no button |

- **The check's mutations** (the harness lane, each anchor counted at one
  match, each file restored and compared): M1–M11 and M3b each failed it.
  M3b (Settings opened without the focus ask) **survived** the first
  version: in a 785 px window the row is in view whether or not anything
  scrolled, so the check now watches the store's focus go [null, "helper",
  null]. A verifier re-ran M2 and M6 and dropped the hosts sentence; each
  failed it. The fix phase's two (Repair back on the whole bytes: "offers
  ["Repair · 166 MB","Remove"], not ["Repair · 141 MB","Remove"]"; the
  models' size never drawn) failed it too.
- **The page's own status** stays `{state: 'failed', error: 'harness: no
  sidecar'}` with no source, which reads "Not running · harness: no
  sidecar" with no presses: the census's settings rows and the reframe and
  clip-it checks are written against it. The check moves the stub to
  absent itself and resets it.
- **What the checks need**: the Browser pane SHOWN as well as the tab
  fronted (hidden, `requestAnimationFrame` stops and every check throws
  "the harness tab is in the background"), and a viewport about 785 px
  tall: `__forgeClipItCheck()` failed in an 800×388 pane with "Cut to these
  words (bottom 305) is below the tile's visible bottom (213.2)" and
  passed at 1100×785.
- **The console** gains repeating triplets of `forge-media://local/`
  errors (a CORS block, `ERR_FAILED`, `ERR_UNKNOWN_URL_SCHEME`) from the
  offline video asset the check places, as the clip-it check's does: a
  verifier saw 60 error entries after one check and a drive through the
  stub's states, not the two per run the harness lane counted.

**The window lane's first reading** (before pack 2 was in its tree, with a
status set by hand to pack 1's 178,190,592 B, `bytesLeft` 125,829,120 and
`bytesOnDisk` 675,763,387): "Install the AI helper · 120 MB left" and
"Uses about 644 MB on disk"; `openSettingsAt('helper')` put the row's top
at 484 px in a 768 px viewport. "Remove it" against the harness bridge got
its refusal shown in red without Electron's "Error invoking remote method
'<channel>': Error: " prefix, the confirm left open. That prefix's shape was
taken from `electron.d.ts:8997`, not measured.

**A verifier's own row cases** (a scratch test, deleted): 20 states with
odd byte counts (123,456,789, 765,432,109, 55,555,555), so no hand-written
size could pass, 20 of 20; and the stub driven through absent, ready,
ready-short, update, damaged, unsupported, policy and the harness's own,
the gear's dot matching the row's in each.

**The census** (`await __forgeCensus()`, the fronted tab):

| when | rows | checked | skipped | missing | time |
|---|---|---|---|---|---|
| `83373de` plus the bridge's two speech stubs | 827 | 819 | 8 | 1: "The AI helper (Python) is not running" [upload/video-clip] | 50.1 s |
| `e3221d3` (the harness lane) | 860 | 852 | 8 | 0 | 55.5 s |
| `1a043c9` (the fix phase) | **883** | **875** | 8 | 0 | 54.7 s |

The harness lane's 20-needs subset with `trace`: 84 checked, 14.0 s, every
new row's count less its base equal to the row's count ("left" counts 2
under helper-partial: the Install's "· N MB left" and the hosts line's "is
left alone"; "Check again" 2 under helper-short). Labels with a number use
the existing `part` kind. The fix phase's 15 new or changed needs plus
`video-clip`: 49 checked, 0 missing.

### The first Windows CI run of slices A and B (row 37, its first half)

**The CI reader**, without signing in (`curl` on `api.github.com`; about 14
of the 60 unauthenticated requests an hour):

- `…/actions/runs?head_sha=c7a2a86525310850fbbe10fc9aa8342921516434`: one
  run, **38919769393**,
  https://github.com/spyki-a/forge/actions/runs/38919769393, push on main,
  completed, **failure**, 14:55:52Z to 15:05:05Z, 9 min 13 s. The
  **short** sha gives `total_count` 0: the full 40 characters are needed.
- The job `windows-latest` (117036361563) failed: checkout, setup-node,
  setup-python, `npm ci` (24 s), `npm run typecheck` (20 s) and the yt-dlp
  cache green; **`npm test` red after 7 min 55 s** (14:57:04 to 15:04:59);
  `npm run build` skipped. The installer job (117040671611) was skipped
  with no steps, since it needs the test job. No macOS job: at `c7a2a86`
  the push matrix was Windows alone.
- **Annotations** (`…/check-runs/<job id>/annotations`): 7, every one of
  level failure, the six tests and the exit, under GitHub's 10 a step, so
  the list is whole. **The job's log answers 403** ("Must have admin rights
  to Repository."), so the suite's own totals cannot be read anonymously.
- The last green run was `d7244ce` (38453960372, 2026-10-13); `c7a2a86` is
  the first red one since `242c6d71a6` (2026-10-07). **All six failing
  tests are new since `d7244ce`**: each was running on Windows for the
  first time.

| test | CI's words | cause | fix |
|---|---|---|---|
| `reframe.int` "a followed ramp … VFR at in-point 1, ramp 1 → 0.5" | "frames off the crop they should have: … frame 289: unreadable …, mean luma 16.0", frame 290 the same | **a product bug**, below: the 2018 `setpts`' EOF | `16af45d` |
| `reframe.int` "the followed clock starts at slot 0 … VFR at in-point 1 at half speed" | frames 418 and 419, mean luma 16.0 | the same | `16af45d` |
| `shots.int` "carries each cut's exact pts …" | "every frame of the clip: expected 299 to be 300" | test-only: the win32 ffprobe's csv, below | `b046c08` |
| `shots.int` "counts those pts from the file's first timestamp … MPEG-TS" | the same, at line 187 | the same | `b046c08` |
| `unpack.test` "writes every member with its folders made …" | "The AI helper's archive holds a symbolic link (python/bin/python3 -> python3.14), which is not made on Windows" | test-only: the case unpacked the Mac's archive, link included, on a win32 host, where `unpackTarGz` refuses a link by design | `cbce56a`: one archive per platform, the win32 half run on the Mac too |
| `pipStage.test` "a cancel whose kill did not take still settles …" | `EPERM … syscall: 'rm'` in `afterEach`, after its assertions passed | test-only: on Windows `process.kill(pid, 0)` reads an exit code that `TerminateProcess` sets before the process lets go of its cwd, and a live cwd cannot be removed there | `cec5ac1`: each fake pip ended through its `'exit'`, `afterEach` failing on a pip left running, `rm` retried 10 × 100 ms |

**A slowed clip lost its last frame on the 2018 build.** `speedVideoFilter`
is `setpts=PTS/<speed>,fps=<fps>` (since `e536186`, 2026-09-16) and the ramp
also ends in `fps=`. `setpts.c` at `f22fcd4` has no `activate` callback (0
matches; 3 at `n4.4.1`, which arrived in `2a546fb7d5`, 2019-10-02, "Also
properly handle EOF timestamps. Fixes #6833"). So the 2018 build forwards
the EOF through `avfilter.c`'s default (`guess_status_pts`) with the pts it
came in with: the source's time, not the re-timed one. `vf_fps.c` (the
same at both builds) drops its last buffered frame once `status_pts <=
next_pts`, and on a slowed clip that EOF comes early, so the last source
frame's slots, about 1/speed of them, showed the canvas: 2 black frames at
0.5×. `plan.ts:1917` had recorded the same EOF for the caption overlay.
`speed.int`'s 0.35 s length tolerance let it through. **The fix**
(`16af45d`, `RETIME_TAIL`): `tpad=stop_mode=clone:stop=1` ahead of a retime
that slows (an average rate under 1) and ends in `fps=`, on the source's
clock, so its clone of the last frame sits at the EOF's own pts and
`setpts` re-times it as a frame; the last real frame then fills every slot
on both builds. Speed-ups and smooth slow motion (`minterpolate`, no `fps=`)
are unchanged. Emulated on the Mac with `setpts='if(isnan(POS),PTS,
<retime>)'`, which passes the EOF on un-retimed as the 2018 build does:
without the clone the canvas fell on clip frames [418, 419] and [289, 290],
CI's own; with it, `framemd5` equals the plain render, and the clone in the
plain render equals it too. `reframe.int` 36 of 36 on the Mac; the
mutation `stop=0` gave [418, 419] and [289, 290] again (the fix phase).
The next Windows run is the proof on the 2018 build itself.

**The two ffprobes write a frame with side data differently in csv.**
x264 puts an SEI on frame 0, which ffprobe nests as a `side_data_list`.
With `-show_entries frame=best_effort_timestamp -of csv=p=0`, `n4.4.1` (the
Mac's `@ffprobe-installer/darwin-arm64` 5.0.1) ends the frame's line and
prints a blank one (`0`, ``, `512`), as §55 noted; the win32 package
(`@ffprobe-installer/win32-x64` 5.1.0, a 2023-02-13 master build,
`2296078`) writes the item separator before the nested section, so the
line is **`0,`**. `compact_print_section_header` in `fftools/ffprobe.c`,
read at `n4.4.1` (`printf("\n")`) and `n6.0` (`writer_w8(wctx,
compact->item_sep)`). The test's `/^\d+$/` filter dropped frame 0 there:
299 of 300. ffmpeg was never short a frame, and no app code parses
ffprobe's csv (`probe.ts`, `media.py` and `facetest.py` read JSON). `b046c08`
reads JSON (`framePts`), failing by index on a frame without the field.
**Anything read per frame or per packet through `csv=p=0` has the same
exposure on Windows**; the other csv reads in the suite (exactCut's
`packet=pts_time,flags`, m0Exit, `speed.int`'s `format=duration`, shots'
`stream=start_time`) passed on this run.

**Not yet run in CI:** the pack's own steps (`446f99b`: `macos-14` in the
push matrix, the URL probe, the install or its cached Check again, the
suites from the pack, `pip check`, the PE listing). They are in the
unpushed commits, so the next push is their first run, on both runners.
Row 37's minutes on a cache miss, the cache's size and what the capability
suites find on Windows are its to read; `ci.yml`'s header gives the minutes
as an estimate (Windows about 9–14 and macOS about 6–10 a push).

### The suites at `1a043c9`

Run by the recorder to a file (`--reporter=json`), exit 0: 62 files, 817
tests, **812 passed and 5 skipped** (`asr.int`'s 3 transcription cases
without the seeded model, `helperPack.int` and `packPipCheck.int` without
their variables). Among them: `helperRow` 32, `helperCan` 7,
`reframeContract` 16, `settingsPanel` 15, `renderer/settingsPanel` 19,
`renderer/mediaPool` 9, `renderer/transcriptPanel` 16,
`renderer/fallbackBridge` 3, `renderer/ingestPanel` 23,
`renderer/reframePanel` 26, `renderer/helperJobRow` 4, `uiCensus` 9,
`packCheck` 20, `helperPackJob` 45, `helperLock` 15, `sidecarService` 40,
`sidecarClient` 19, `helperLaunch` 20, `helperPython` 28, `packLock` 14,
`helperPackManifest` 47, `packaging` 17, `probePackUrls` 14, `peImports` 6,
`fetchFile` 35, `installDeps` 5, `helperPackCi` 13, `speechModelIpc` 12,
`unpack` 21, `pipStage` 12, `sidecar.int` 20 and `asr.int` 5. `npm run
typecheck` exit 0. `PYTHONPATH=sidecar sidecar/.venv/bin/python -m unittest
discover -s tests/sidecar -p test_asr.py`: "Ran 16 tests", OK. The
speech-model lane's whole Python discovery: 148 ran, OK, 24 skipped on the
venv (no `FORGE_TEST_FFMPEG`) and 34 on a bare 3.12 (those and 10 for
numpy). The fix phase's last run over 49 files: 665 passed.

### What this settles

1. **The speech model is pinned** (`536b066…`, 486,212,372 B, "464 MB") and
   loads by path with no host.
2. **hf-xet leaves the lock**: pack 2, "166 MB" and "201 MB", 9 features.
3. **The pack's sizes on screen are MB**: 636 MB and 685 MB, until CI's
   install (row 28) replaces the PRE-CI figures.
4. **The pack's fetch inside the app is `net.request`**, not `net.fetch`.
5. **numba's cache lives in `helper-cache/numba`**, in the app and in CI's
   pack runs.
6. **A Group Policy block reaches Node as `UNKNOWN`**, by libuv's source.
7. **A slowed clip on the 2018 build needs `RETIME_TAIL`**, and **per-frame
   reads use ffprobe's JSON**.

### Still unmeasured, and whose

- **CI's first run of the pack** (row 28 on both platforms, row 37's
  minutes and cache, the capability suites on Windows, the PE list's first
  recording, `actions/cache` on a path with a space and an `é` on Windows).
  The next push.
- **Row 19's widened half**: a real system proxy, a Hugging Face press and
  a `fetch_url` press behind it; the app's first Install on `chromiumFetch`
  (the clean Mac).
- **The Surface**: rows 26's half, 27, 29, 30, 32 and 36; a real SRP or
  AppLocker block's code; the NSIS uninstaller's `isUpdated` guard (an
  update, then an uninstall); `makensis` has never compiled
  `build/installer.nsh`.
- **The 2018 build's run of `RETIME_TAIL`** and of the three Windows test
  fixes: the next Windows CI run.

### The `macos-14` runner retired (2026-11-11)

Added 2026-11-11, here because this section put macOS back on the push
for the pack (`446f99b`). The push of `51e2f23` (run 43013571098,
2026-11-11 11:38Z) went green on `windows-latest` (job 130498938975,
12.8 min) and had its `macos-14` job (130498939314) **cancelled at
11:38:10Z, one second after 11:38:09Z, no runner, no step run**, the
run's conclusion `cancelled`, with the annotation:

    The configuration 'macos-14-arm64-us-default' is not supported

Nothing in the repo caused it. GitHub's changelog of 2026-10-01
(github.blog/changelog/2026-10-01-github-actions-macos-14-runner-image-retirement)
retired the macOS 14 image on 2026-11-02 (labels `macos-14`,
`macos-14-large`, `macos-14-xlarge`; brownouts on eight October days;
`macos-15` and `macos-latest`, which is `macos-26`, the arm64
replacements). The last run that got a `macos-14` machine was
41693366322 on `683a6f0`, 2026-11-03. The annotation names a
configuration, not the retirement, so the reason is found only in the
changelog. `e06e1c3` moved the matrix to `[windows-latest, macos-15]`;
run 43016087950 passed on both (`macos-15` job 130507399573, 11.1 min,
`npm test` 12:02:22Z to 12:10:16Z; `windows-latest` 130507399980, 12.0
min), no annotation. So nothing the suite had measured on macOS 14 (the
libass Indic reference in §61, the caption free-space rows against
macOS 14's fallback faces in §60) read differently enough on macOS 15 to
fail a case; that the figures are the same is not known (the job logs
need a sign-in). **The pack's macOS 14 floor (§16.48 (b)) now runs on no
CI machine**: only a real macOS 14 machine can check it.

## 60. Captions in the free third — the subject on the output frame, the chooser, per-event \an and MarginV on both routes (2026-10-16)

For `docs/CLIPS.md` §5 (step 2, caption free space): ten commits,
`11a07c2` … `a0837ea`, made on 2026-10-16 among other agents' (CLIPS §5's
note lists them). Development Mac, inside the dev sandbox (no Metal), the
bundled ffmpeg (the 4.1.5 darwin-arm64 package, reporting 4.4); nothing
here was run on the Windows 2018 build. Each number names who measured it:
lane A (the pure half, `frameMap.ts` and `freeSpace.ts`), lane B (the three
routes, the toggle, `captions.int`'s case), lane C (the render check,
`captionsFree.int`), the two verifiers, the fix phase, or the recorder. The
lanes' probe scripts (`probePlacement.ts`, `probe_libass_size.py`, the
mutation drivers) lived in the session's scratchpad and are not kept: the
tables here are the record. The render check is committed and writes
`tests/output/captions-free/README.txt`. §5.3 (Florence-2's OCR) is not
built, so nothing of it is measured.

### The subject on the output frame (`frameMap.ts`)

Worked by hand by lane A and pinned in `tests/frameMap.test.ts`:

- **A plain crop**, 960×1080 at x 480 of a 1920×1080 file, on a 1080×1920
  canvas. Contain: scale 1.125, the picture 1080×1215, letterboxed from y
  352.5; the source box (600, 100, 120×120) lands at x 0.125, y 465/1920,
  w 0.125, h 135/1920. Cover: scale 16/9, the picture from x −313.3; a box
  at source x 500–600, inside the crop, is cut away (null) under cover and
  shown under contain.
- **A followed crop**, 608×1080: within 1 % of 9:16 (off by 0.0008, under
  `NEAR_SHAPE`), so it fills, cover at 1.7778. A face centred in its shot
  lands centred at x 0.5 (to 2 dp) at clip frames 40 and 150, and the other
  shot's face is null on each. At project frame start + 94 the later shot's
  face is null; at start + 95, the cut, it is shown.
- **The two-up**, faces at x 384 and 1536 on frame 150: the top half's face
  centres at y 0.2 and the bottom half's at y 0.7 (`path.ts` `twoUpFaceY`,
  0.4 of each 540 px half), both at x 0.5.
- **The mouth case**, an identity mapping (a 1080×1920 file on a 1080×1920
  canvas): a face at y 0.5, 1/6 tall, ends exactly at 2/3, its lower-third
  overlap under 1e-9; extended by half its height it ends at 0.75 and
  covers 0.05 of the lower third.
- **The clock**: `exportFrameAt(sourceMsAt(k)) === k` for every k in 0..119
  at in-point 7, at speeds 1, 2 and 0.5 and on the ramps 1→0.5, 0.25→4 and
  4→0.25.

A verifier, on fixtures of its own (a scratch test, deleted):

- A followed 1920×1080 clip on a 1080×1920 canvas, cut at 3 s: `cropAt`
  gave {x 56, w 608, h 1080} at clip frame 40 and {x 1156, …} at 140;
  `sourceToFrame` matched the hand-worked cover arithmetic to 5 dp, and the
  other shot's face was null on each frame.
- A two-up with faces at x 150 and 1650: halves {0, 264, 608×540} and
  {1312, 264, 608×540}; each face at its hand-worked place in the stack,
  the top one ending at y ≤ 0.5 and the bottom one starting at y ≥ 0.5.
- 16:9, contain, a 540×960 crop at (690, 60): the box (744, 156, 108×192)
  maps to x 717/1920, y 108/1080, w 121.5/1920, h 216/1080. Cover, a
  1600×902 crop (0.22 % off 16:9): a box at the crop's corner maps to {0, 0,
  240/1920, 118.8/1080}, cut at the box. A box outside the crop is null
  under both.

### The chooser (`freeSpace.ts`)

Lane A's numbers, pinned in `tests/freeSpace.test.ts`:

- **Overlap.** One box 0.5 wide over y 0.5–0.8 covers 0.25 of the middle
  third and 0.2 of the bottom. Two boxes, (0.1, 0.7, 0.4×0.2) and (0.3,
  0.8, 0.4×0.15): their union is 0.12 of the frame, 0.36 of the lower
  third, where a sum gives 0.42. A box hanging off the frame, clipped: 0.06.
- **The rules, end to end.** A lower-third overlap of 0.04 keeps the
  bottom; 0.06 moves it to the middle. Hysteresis: bottom 0.06 against top
  0.04 (middle 0.056) stays at the bottom; against top 0.02 (middle 0.076)
  it moves to the top.
- **One choice per shot.** Ten samples over 5 s, the face's extended box
  over 0.2025 of the lower third, one sample raised into the middle (0.2025
  of it): [{30, 180, middle}], the same with the gesture and without. With
  the maximum in place of the percentile it flips to the top.
- **A cut** at 3000 ms (clip frame 90, project frame 120): [{30, 120,
  middle}, {120, 210, bottom}]; a line on frames 100–140 takes the middle.
- **A followed clip**, cut at 3166.67 ms, in-point 15: the keys put the cut
  on clip frame 80, and the spans are [{30, 110, top}, {110, 180, bottom}],
  equal to `keys.shots`.

A verifier's own: the limit is strict (0.05 stays, 0.0501 moves) and the
margin inclusive (0.1 against 0.2 moves, 0.1001 stays); a line spanning a
cut takes its start shot ([30, 120, middle], [120, 210, bottom];
`thirdAt(110)` is middle); a clip with no track gives [{30, 210, bottom}].

**Short shots.** The same verifier: Pop at the bottom, a calm face in the
upper third, and one sample, at 1000 ms, leaning into the lower third (its
extended box over 0.45 of it). `captionThirds` gave the first shot:

| shot | samples | third |
|---|---|---|
| 2 s | 4 | middle |
| 3 s | 6 | middle |
| 4 s | 8 | middle |
| 4.5 s | 9 | middle |
| 5 s | 10 | bottom |

By nearest rank, ceil(0.9n) is n for every n from 1 to 9: the 90th
percentile of fewer than ten samples is the highest, so one gesture moved
the caption in every shot under 5 s, and lane A's stability case sat at
exactly ten samples, the smallest count at which the rule held. The fix
phase (`0d7dd0b`): from `MIN_SAMPLES_TO_DISCOUNT` = 3 samples the index is
min(ceil(0.9n), n − 1) − 1, zero-based, so one sample cannot decide a shot
of 3 to 9 samples and two can; with one or two the higher stands. Its test,
a lean over 0.2025 of the lower third in shots of 1.5, 2, 3, 4 and 4.5 s:
one lean stays at the bottom, two move it to the middle. On the unfixed
code it failed, "3 samples, one raised: expected 0.2 to be 0".

**Cost** (lane B; node on the Mac, a temporary vitest probe): a 10-minute
1920×1080 clip on a 1080×1920 canvas, 1,200 samples of two faces each, 60
shots. The thirds took 4.1–9.3 ms unfollowed and 58–70 ms followed; 2,572
lookups, 0.2–1.0 ms. `Preview.tsx` recomputes the thirds on each edit while
Smart placement is on; otherwise `smartPlacement` returns before any work.

### Per-event `\an` and MarginV on the bundled libass

Lane B's probe: `buildAss` output for "Forge burns captions." at 0–1800 ms,
burned with

    ffmpeg -f lavfi -i color=c=black:s=<W>x<H>:r=10:d=1 \
      -vf ass=filename=<ass>:fontsdir=assets/fonts \
      -ss 0.5 -frames:v 1 -f rawvideo -pix_fmt gray pipe:1

A text row is a row with any pixel above 128; the first event is the one
shown. Pop's 220 reference px are MarginV 73 at 640×360 and 130 at 360×640.

| style | moved to | rows at 640×360 | rows at 360×640 |
|---|---|---|---|
| Pop (bottom) | — | 264–280 | 469–498 |
| Pop | top: `{\an8}`, MarginV 73 / 130 | 83–99 | 148–177 |
| Pop | middle: `{\an5}`, MarginV 0 | 174–189 | 309–338 |
| Pop | bottom, its own: no tag, MarginV 0 | 264–280 | 469–498 |
| Pop at the top | — | 83–99 | 148–177 |
| Pop at the top | middle: `{\an5}` | 174–189 | 309–338 |
| Pop at the top | bottom: `{\an2}`, MarginV 73 / 130 | 264–280 | 469–498 |
| Bold centre (marginV 0) | — | 171–190 | 303–338 |
| Bold centre | top: `{\an8}`, MarginV 73 / 130 | 87–106 | 154–189 |
| Bold centre | bottom: `{\an2}`, MarginV 73 / 130 | 254–274 | 453–488 |
| Bold centre | bottom, the MarginV field forced to 0 | 327–347 | 583–618 |
| Bold centre | bottom, the `{\an2}` tag removed | 171–190 | 303–338 |

- A Pop line moved to the top renders on exactly the rows of Pop placed at
  the top, and Pop at the top moved down on exactly Pop's own bottom rows.
- `\an5` centres on PlayResY / 2 and ignores MarginV.
- An event MarginV of 0 means "the style's", which for a centred style is
  0: without the field, Bold centre moved down sits 13 px from the bottom
  at 360 tall. Hence `CENTRE_MOVED_MARGIN_V` (CLIPS §5's note).
- The tag alone moves the line; MarginV alone does not.

**Through `buildRenderPlan`** (lane B; committed as `captions.int`'s "puts
Smart placement's lines in their third on the bundled libass"): a flat
#202830 file, 360×640, 6 s at 30 fps, captioned on a 360×640 canvas with a
cut at 3 s, frames taken with `-ss`. The recorder's run at `a0837ea`
printed the same rows:

| case | face top, shot 1 → 2 | smart | placement absent |
|---|---|---|---|
| Pop, lines at 1.0, 3.25 (over the cut) and 4.0 s | y 0.7 → 0.1 | 309–338, 309–338, 470–498: middle, middle, bottom | 469–498, 470–498, 470–498 |
| Bold centre, lines at 1.0 and 4.0 s | y 0.4 → 0.75 | 444–488, 295–338: bottom, middle | 295–338, 295–338 |

The moved Bold centre line ends 151 rows above the edge, within 10 rows of
where Pop's own bottom line ends (498).

**The canvas route's offsets** (`captionSpec` with a third; margin =
marginV / 1080): top, offsetY = margin − `TITLE_SAFE`; middle, 0; bottom,
`TITLE_SAFE` − margin. For Pop that is ±(0.2037 − 0.05), the top value
exactly the bottom's negation.

**Placement absent changes nothing.** Lane B loaded the HEAD `ass.ts` and
`line.ts` (`git show HEAD:`) beside the new ones and compared `buildAss`
with no `thirdAt` and `captionSpec` with no placement: every preset, Pop at
the top and Clean at 2 words a line, on 1080×1920, 1920×1080 and 640×360,
with no offset, `offsetMs` 800, a `rangeMs`, and a negative offset with a
range: 90 of 90 byte-identical. A verifier then dumped 360 outputs
(`buildTimelineCaptions`, `buildGraphicsSpec`, `planBakeOf`, `buildAss`
with offset and range, `captionSpec`) with placement absent, `'style'` and
`'bogus'`, Pop, Pop at the top, Pop with gradient-sunset and Clean,
followed and not, on the same three canvases, over a fixture whose subject
track Smart placement would act on, at `0436d83` (before step 2) and at
`04b25ab`: two 901,292-byte JSON files, `cmp` identical, none null.

### The frame libass first draws a cue on

The fix phase, through `buildRenderPlan`'s `ass=` burn: a black 640×360
timeline at 24, 25, 30 and 60 fps, one filled box per cue
(`{\p1\pos(x,100)}`), every cue ending at 5.50 s; every frame decoded in
order (`-vsync passthrough -f rawvideo -pix_fmt gray`), and the first frame
whose box centre is above 128 taken. **80 cues, each first drawn on
ceil(T × fps / 1000)**, where T is the cue's start as written, whole
centiseconds (`floor(round(ms) / 10) × 10`), and on no other frame. A cue
exactly on a frame's time shows on that frame (3.00 s and 4.00 s at every
rate). As {timeline ms: first frame}:

| fps | cues |
|---|---|
| 30 | 2950:89, 2960:89, 2966:89, 2967:89, 2970:90, 2980:90, 2990:90, 3000:90, 3010:91, 3030:91, 3033:91, 3034:91, 3040:92, 3060:92, 3066:92, 3067:92, 3070:93, 3330:100, 3333:100, 3334:100, 3340:101, 4000:120, 4010:121 |
| 24 | 2950:71, 2960:72, 2970:72, 2980:72, 2990:72, 3000:72, 3010:73, 3020:73, 3030:73, 3040:73, 3050:74, 3060:74, 3330:80, 3340:81, 3350:81, 4000:96, 4010:97, 4160:100, 4170:101 |
| 25 | 2950:74, 2960:74, 2970:75, 2980:75, 2990:75, 3000:75, 3010:76, 3020:76, 3030:76, 3040:76, 3050:77, 3060:77, 3330:84, 3340:84, 3350:84, 4000:100, 4010:101, 4160:104, 4170:105 |
| 60 | 2950:177, 2960:178, 2970:179, 2980:179, 2990:180, 3000:180, 3010:181, 3020:182, 3030:182, 3040:183, 3050:183, 3060:184, 3330:200, 3340:201, 3350:201, 4000:240, 4010:241, 4160:250, 4170:251 |

The table is pinned as `LIBASS_FIRST_FRAME` in
`tests/captionPlacement.test.ts`. The canvas bake shows the same line from
round(ms × fps / 1000), so a line starting between half a frame and a frame
before a cut is first drawn after the cut on libass and before it on the
bake. Rendered (`captions.int`, "places a line libass first draws on a
cut's frame by the shot it is drawn in"): 360×640 at 30 fps, a cut at 3 s,
shot 1's face top at y 0.7 (its third the middle), shot 2's at y 0.40
(extended to 0.58, inside the middle third, so Pop stays at the bottom);
"Late start." at 2975 ms, written as cue 0:00:02.97. With `libassLineFrame`
it is on screen on frames 90–107, rows 470–498 to frame 98 and 469–498
after (the recorder's run), the lower third, off the face's rows 256–371.
Asked at the rounded frame, as first built: rows 309–338 on every one of
its 18 frames, on the face. Not measured on the 2018 build: the case renders
it there on the next push, where the line must first show on frame 90.

### The render check (`captionsFree.int`)

The source (lane C, committed):

    ffmpeg -hide_banner -loglevel error -y -filter_complex \
      "color=c=0x203040:s=1280x720:r=30:d=3,drawbox=x=384:y=500:w=192:h=140:color=white:t=fill[s0];
       color=c=0x402818:s=1280x720:r=30:d=3,drawbox=x=704:y=64:w=192:h=156:color=white:t=fill[s1];
       [s0][s1]concat=n=2:v=1:a=0[v]" \
      -map [v] -c:v libx264 -qp 0 -preset ultrafast -pix_fmt yuv420p faces.mp4

(one line in the test). The cut is at source frame 90, 3.000 s. The
subject track is written by hand at `SUBJECT_TRACK_VERSION`: shots [0,
3000) and [3000, 6000) ms, 12 samples every 500 ms, each holding its shot's
box as shares of the frame to 4 dp. Each box edge is at least 2 % of the
output frame clear of a third's boundary at both aspects.

- **The clip** sits at timeline frame 12, in-point 6, 174 frames: shot 1 is
  timeline 12–96, shot 2 96–186. 9:16 at 360×640 follows its subject
  (`follow`, the track in `Project.subjects`, the stored crop `followKeys`
  gives): a 404×720 crop, its x stepping 278 → 598 at t = 2.783333 s
  (clip frame 84). 16:9 at 640×360 has a static crop, 1152×648 at (64, 36).
- **The lines**: seven, of two words or one, 200 ms a word, starting at
  300, 1100, 1900, 2760, 3060, 4000 and 4800 ms; timeline frames 15–27,
  39–51, 63–75, 89–95, 98–110, 126–138 and 150–162. The fourth and fifth
  sit 1 to 7 frames either side of the cut; no time falls on half a frame;
  none spans the cut. Pop with yellow words and highlight, at its own
  bottom and moved to the top (`overrides.position: 'top'`).
- **The routes**: libass through main's `prepareCaptions` (with
  `FORGE_FONTS_DIR` at `assets/fonts` and `FORGE_TEST_USERDATA` a folder
  per case), the export given `subtitlesPath`; the canvas bake with
  `textStyleId: 'gradient-sunset'` (so `captionNeedsCanvas` holds) through
  `buildGraphicsSpec`, `planBakeOf`, stand-in pictures, main's
  `writeCaptionFrame` and `writeCaptionList`, and `captionOverlay`. Each
  case asserts the route the app picks.
- **The reading**: every frame decoded in order, `-vsync passthrough -f
  rawvideo -pix_fmt yuv420p`, so frame n is timeline frame n (186 a
  render), each pixel with its chroma sample. Yellow is Y > 150 and U < 80
  (the yellow reads Y 210–219, U 16); white is Y > 200 with U and V within
  18 of 128. A caption row has at least 3 yellow pixels; a box row at least
  20 white ones, read from the bare render of the same aspect, since a
  caption over the box hides some of its rows. A line is judged on its
  frames less one at each end, its third by the centre of its rows.
  Chroma subsampling marks the white box row just above an overlapping
  yellow block as yellow (450 against the block's 451): only the controls
  overlap.

**The box**, from the bare renders, within 2 px of `sourceToFrame` of the
unextended face on frames from + 2, the middle and to − 2 of each shot:
9:16 shot 1 rows 446–569, shot 2 57–195; 16:9 shot 1 258–334, shot 2 16–101.

**The rows**, with Anton (lane C, then the recorder's run at `a0837ea`, the
same):

| route | aspect | top | middle | bottom |
|---|---|---|---|---|
| libass | 9:16 (360×640) | 148–177 | 309–337 | 470–498 |
| libass | 16:9 (640×360) | 84–99 | 174–189 | 264–279 |
| canvas stand-in | 9:16 | 130–188 | 291–349 | 451–509 |
| canvas stand-in | 16:9 | 73–105 | 163–195 | 254–286 |

The hand-derived thirds (`EXPECTED`, which `captionThirds` must also
give): Pop at the bottom takes the middle in shot 1 (the bottom third's
overlap 0.42 at 9:16 and 0.14 at 16:9, the middle and the top both 0, the
tie to the nearer) and its own bottom in shot 2; Pop at the top keeps the
top in shot 1 and takes the bottom in shot 2 (the top third's overlap 0.35
and 0.15, the bottom 0). Every smart render read so, on every line.

**The nearest any caption row came to the box**, in rows, and in brackets
the canvas cases with the block raised by the real paint's overhang (below):

| aspect | route | Pop at the bottom | Pop at the top |
|---|---|---|---|
| 9:16 | libass | 108 | 268 |
| 9:16 | canvas | 96 (96) | 255 (238) |
| 16:9 | libass | 68 | 158 |
| 16:9 | canvas | 62 (62) | 152 (142) |

No smart render put a caption row on the box on any frame. The eight
controls (placement absent) sit in the style's own third and on the box on
42 frames (Pop at the bottom, lines 1–4) or 36 (at the top, lines 5–7).
Each render and its decode took 0.3–0.8 s; the file ran in 10–12 s for
lane C and in 9.3 s in the recorder's run, 19 of 19.

**Against CLIPS §5.4's table** (640×360, PlayResY 360, a style with MarginV
20, measured by the plan: bottom 306–332, `\an8` 26–52, `\an5` 167–191,
per-event MarginV 90 236–262): `\an5` centres on PlayResY / 2 = 180 in
both, the plan's rows on 179 and Pop's on 181.5. Under `\an8` the plan's
first row is 6 below its MarginV of 20, Pop's 11 below its 73. At the
bottom both end 8 rows above MarginV from the edge (332 = 360 − 20 − 8;
279 = 360 − 73 − 8).

### The stand-in against the real painter, and the band

The canvas route's glyphs are stood in: each line is the opaque yellow
block `layoutText` gives it, since `drawTextOnto` needs a DOM canvas and
the check runs in node. Lane C measured the real paint in the harness:
`drawTextOnto` on a canvas, Anton from `assets/fonts`, word 0 lit as the
band's measure paints it, ink where alpha > 4, the same specs:

| canvas | paint | top | middle | bottom |
|---|---|---|---|---|
| 360×640 (fontPx 50) | plain Pop | 115–177 | 276–338 | 436–498 |
| 360×640 | gradient-sunset | 114–183 | 275–344 | 435–504 |
| 360×640 | the blocks | 130–188 | 291–349 | 451–509 |
| 640×360 (fontPx 28) | plain Pop | 65–99 | 155–189 | 246–280 |
| 640×360 | gradient-sunset | 64–102 | 154–192 | 245–283 |
| 640×360 | the blocks | 73–105 | 163–195 | 254–286 |

So the real ink begins 15–16 rows (8–9 at 28 px), about 0.32 of the font
size, above the block's top, and ends 3–11 rows inside its bottom. The test
does not re-run this. Lane C dropped a canvas-only "real-paint clearance"
assertion it had written: with 142 or more rows of headroom in this
fixture it could fail only at an absurd overhang, so the figure is
reported (the brackets above) instead of asserted.

**The band.** As first built, the check carried its own copy of
`measureBand`'s arithmetic; the fix phase (`a0837ea`) moved it to
`captions/bake.ts` `captionBand`, which the renderer calls with the ink it
paints and the check with its blocks. The bands are the copy's: 9:16 Pop at
the bottom, smart, y 290 h 220; at the top, smart, y 130 h 380; 16:9 y 162
h 126 and y 72 h 216; the controls y 450 h 60, y 130 h 60, y 254 h 34 and
y 72 h 34. The harness's real `bakeCaptions` (360×640, Pop with
gradient-sunset, lines at 0.3 s and 3.06 s, a cut at 3 s): smart with Pop
at the top, y 122 h 224; at the bottom, y 284 h 222; the style's own, h 62
(y 122 at the top, y 444 at the bottom). A smart band spans every third
its lines use, where §13 measured a band overlay at 2.61 s and a full
frame at 5.15 s per 10 s at 1080×1920 (1.75 s with no captions); a
1080×1920 export with Smart placement on is unmeasured.

### No Anton on CI

`/assets` is gitignored, so neither runner has the bundled fonts and
libass draws a fallback face. In run 38986994729 lane B's three-word Pop
line, 470–498 of 640 here, ran to rows 409–498 on both windows-latest and
macos-14, across the 426.7 boundary, and the case read it as "across" where
it expected "bottom": an unmoved line, Pop at its own bottom (`0c08569`
reads a line's third by the centre of its rows since). 90 rows is a
height `captionsFree.int`'s header reads as the line wrapped into two.
Lane C's rehearsal here, the fonts folder emptied, this Mac's fallback
face: 19 of 19 passed; at 9:16 bottom 462–498/499, middle 302–338, top
141–177, the face 36–37 rows tall against Anton's 29; at 16:9 260–280,
170–189, 79–99. Hence two-word lines in the render check. The runners'
fallback faces, and how they wrap, stay unmeasured until a run of
`captionsFree.int` is read: its one notice, "captionsFree: caption rows",
carries every case's rows.

### libass draws Anton at about 0.57× the canvas painter's size

Lane C, bare glyphs ("WE GO UP" in Anton, no outline, shadow or highlight):

| | libass | the canvas (`drawTextOnto`) |
|---|---|---|
| Fontsize / fontPx 50 at 360×640 | 25 rows (311–335) × 100 px | 44 rows (288–331) × 174 px |
| Fontsize / fontPx 28 at 640×360 | 14 rows × 56 px | 25 rows × 98 px |

0.57 on both axes. ASS's Fontsize is not the canvas's em size, so for the
same Pop style a plain-style export, which libass burns, draws its
captions at about half the height the preview shows. Unrelated to Smart
placement and not fixed here: `ass.ts` would scale Fontsize by the font's
own ratio, or the canvas match libass. A step of its own. *(2026-12-18:
done in fine-tuning Round 5, `5af282f`, built for 0.1.0-beta.2, not
released. Since then main scales the Style's Fontsize by a factor read
from the face's own file, (OS/2 usWinAscent + usWinDescent) / unitsPerEm
(`libassSizeFactor`, `src/shared/captions/fontMetrics.ts`): Anton 1.7334,
Bebas Neue 1.300, Paytone One 1.630, Noto Sans Devanagari 1.906, each
within 0.4 px of the em-sized height on the Mac's bundled libass. A
family with no file in libass's fonts folder keeps factor 1. §67.)*

### The mutations

Every anchor was counted at one match before it was changed, and every
file restored byte for byte and checked (one verifier worked in a clean
`git archive` copy instead).

- **Lane A** (`freeSpace.test`, `frameMap.test`): no hysteresis, 1 failed
  ("rule 2's hysteresis"); no downward extension, 4; the percentile as
  `Math.max`, 2; the union as a sum, 1 ("two boxes that overlap count their
  union, once": 0.42 for 0.36); the two-up's halves as one crop, 1 (the
  right face null, the left at y 0.37 for 0.2); the nearest sample across
  the cut, 1 (frame 86 took shot 1's sample at 3000 ms); the canvas
  ignored, 1; always contain, 1; the project frame read as the clip frame,
  1.
- **Lane B, the routes** (`captionLine`, `captions`, `captionPlacement`,
  `project`): the override ignored in `line.ts`, 4; the tag dropped, 4;
  MarginV left 0, 1; `placement` ignored by `buildAss` (`const ask =
  undefined`), 5, and after the agreement test was split per route only
  the libass test and "all ask at the same frame" fail, the canvas and
  preview tests passing; the canvas route ignoring the lookup, the canvas
  test alone; the libass lookup on the wrong clock, the libass test and the
  same-frame test; a line asked by its last word, 2; absent read as smart,
  2; a centred style keeping marginV 0, 2; a bad value kept on load, 1;
  the preview's draw losing the lookup from its dependencies, 1; the canvas
  route asking at the line's last frame, the canvas test.
- **Lane B, the render** (`captions.int`): the tag dropped, failed (every
  Pop line at the bottom rows); `buildAss` ignoring placement, failed.
  MarginV left 0 **passed at first**: Pop moves to `\an5`, where MarginV is
  ignored. The Bold centre case was added for it, and it fails ("the moved
  centred line is clear of the edge: expected 21 to be greater than 100").
- **Lane B, the toggle and the census**: the pointer as plain text, 2; the
  switch enabled with no helper, 3; the no-track tooltip lost, 1; the store
  writing `'style'` always, 2; starting read as missing, 2; a greyed switch
  that cannot be turned off, 1; "Smart placement" renamed, "reframe a clip
  first" renamed, and a recipe removed, each failing `uiCensus`.
- **Lane C** (`captionsFree.int`, twice, the same results): `buildAss`
  ignoring placement, exactly the four libass smart cases (9:16 Pop at the
  bottom: rows 470–498 inside the box's 446–569 from frame 15, on 42
  frames; at the top, 148–177 inside 57–195 from frame 98; at 16:9, 264–279
  inside 258–334 and 84–99 inside 16–101), the canvas cases and the
  controls passing; the canvas route's third dropped, exactly the four
  canvas smart cases (9:16 rows 450–509 inside 446–569 from frame 15);
  main not passing the lookup, the four libass cases (which `captions.int`
  cannot see: it calls `buildTimelineCaptions` itself); the libass lookup
  on `round(ms × fps / 1000)`, the four libass cases (line 1 asked at frame
  9, before the clip, so at the style's third, on the box; line 5, two
  frames after the cut, at shot 1's); absent read as smart, all eight
  controls ("L1 at the style's bottom: … L1 309-337 [middle]").
- **A verifier**: lane A's first three again (1, 4, 2); the tag dropped, 4;
  MarginV 0, 1; the switch enabled with no helper, 3; `buildAss` ignoring
  placement and the canvas route's third, each exactly its own route's four
  smart cases. **The other verifier**, in a clean `git archive` copy: no
  hysteresis 1, no extension 3, `buildAss` ignoring placement 4 failed and
  15 passed.
- **The fix phase**: plain nearest rank put back; the discount from two
  samples; the end-to-end half alone; libass asking at the rounded frame
  (both unit cases and the `captions.int` render); round for ceil; the
  centiseconds dropped; the preview ignoring the route; the preview always
  'canvas'; `assTimeMs` rounding the centiseconds; `toAssTime` rounding on
  its own; the faces-only gate (2); the band from the first line only (the
  four canvas smart cases, shot 2's lines missing, the controls passing).
  Each failed.

**Two invalid passes, both caught.** Lane A and the fix phase each first
ran their mutations with the test files in one zsh variable, `$T`: zsh does
not split an unquoted variable, so vitest got one filter, found no test
files and exited 1 on every mutation, which reads as a kill. Both caught it
(no summary line) and re-ran with the paths as separate arguments; the
results above are from those runs. And one of lane C's runs overlapped a
parallel run of the same file, which cleared `tests/output/captions-free`
and the bake's folder mid-render: two false failures. Each case now has its
own userData folder; the output folder is still shared, so the file must
not run beside itself.

### The suites at `a0837ea`

Run by the recorder to a file (`--reporter=json`), exit 0: 11 files, 190
tests, all passed. `frameMap` 14, `freeSpace` 14, `captionPlacement` 21,
`captionLine` 33, `captions` 27, `captionBake` 21, `project` 18, `uiCensus`
9, `renderer/smartPlacement` 6, `captions.int` 8 and `captionsFree.int`
19. Lane B's census run in the harness: 288 rows, none missing. The whole
suite and CI are the orchestrator's.

### What this settles

1. **A face on the output frame is the export's own arithmetic**: the
   crop through `cropAt` (both halves of a two-up), the fit through
   `fitFor`, the sample from the shot the export shows.
2. **One choice per shot holds in short shots too**: from three samples
   one gesture never decides a shot.
3. **Per-event `\an` and MarginV move a libass line to each third** on the
   bundled build, with the field written so a centred style moved to an
   edge keeps off it.
4. **libass first draws a cue on the frame its centisecond time rounds UP
   to**, so each route asks about a line at its own first frame.
5. **With placement absent every caption output is byte for byte as
   before.**

### Still unmeasured, and whose

- **Windows CI, read since**: `captionsFree.int`'s first run, the push of
  `fb65a18` (run 38988978219), passed 19 of 19 on both runners with Anton
  absent. The Windows notice's rows, the 2018 build drawing a MOVED line
  through per-event `\an` and MarginV for the first time: 9:16 libass Pop
  at the bottom 300–337 (shot 1, moved to the middle) then 461–498 (shot 2);
  Pop at the top 140–177 then 461–498; 16:9 libass 169–189 then 260–280;
  the canvas cases 291–349 / 451–509 and 163–195 / 254–286; the box rows
  446–569 and 57–195 (9:16), 258–334 and 16–101 (16:9); every control on
  the style's rows. macOS 14's fallback face read 302–338 / 462–498 and
  170–189 / 260–280. Still to read: the late-line case and the shared band
  (the push after `d0f92d0`).
- **The ten clips** (CLIPS §5's exit): zero sampled caption lines on a
  face. No reader exists for it yet. The user's.
- **A 1080×1920 export with Smart placement on**: the band across thirds,
  and the preview's recompute on a long followed clip while editing.
- **Burned-in text** (§5.3): after 1g.

## 61. Graphics: the forks measured (phase 0 of step 3, then phase 1's first) — M4 on both builds, the libass Indic reference on both runners, and M1, M2, M3, M5, M6 and M22 in the harness browser and in the development app on the Mac (2026-10-21/22), and on the Surface the libass run and the development app (2026-10-27); in node, phase 1's M9 (2026-10-27) and the stroke's flattening (2026-10-28); and D10's three readings, the Noto fonts' provenance, the Mac's libass against the fontsdir, and `document.fonts.check` (2026-10-29); and under painter A, Chrome 152's canvas (negative radii, a 0-side canvas, `globalAlpha`) and, in node, the draw list's mixed faces and bounds and the frames' edges (2026-10-30/31); and lane C's worker encoder and measureText in the pane's Chrome 152 (2026-11-01) and, in node, the box route under crop, mask, matte and transitions (2026-11-02); and lane D's three, geq's w − 2 clamp on the box route, a stroke's chroma through `yuva420p` (M19 in part) and `flattenPath` against `SVGPathElement` (M8 in part) (2026-11-03); and phase 2's lanes T3-first and T1, in node and on the harness census (2026-11-06 to 11); and lane T2a's validator against the false graphics its critics wrote, in node (2026-11-11); and lane T3's beats, placement, budget and graphic sounds against their critics' inputs, in node and on the harness census (2026-11-11); and lane T2b's menu, settle, store actions and two panels against their critics' inputs, in node and on the harness census (2026-11-11); and lane T4's baseline, eval and harness options against their critics' inputs in node, the templates and Indic checks on the harness page, and `graphic.int`'s phase-2 render on both CI runners (2026-11-14); and try-out 1, the owner's first real recording through Find graphics with no model, and its six pieces, in node and on the harness page (2026-11-15); and phase 3, the three.js compositor and 2.5D, its options on the harness page on the Mac (M7's two routes, the focus blur, the 2.5D counter and ring, the screen card and its edge sweep, M12's three readbacks, preview = export and M13's twice-bakes), and the census's console error traced (2026-11-18 to 20)

For `docs/CLIPS.md` §6.15 (step 3's phase 0, "Measure before relying"):
pieces 0.1–0.3 were built on the evening of 2026-10-21 in seven commits,
all on origin/main since, and CI run 39715478059 on `1bfdc4d` (2026-10-22,
03:11–03:24 UTC; the times, here and below, and the artifacts' sizes are
from the runs' and the artifacts' API records, read 2026-10-22) is green
on both runners: macos-14 job 119616429509, windows-latest job
119616429690. Piece 0.4, the user's runs, began on 2026-10-22 with the
six console calls in the development app on the Mac (below); the eye
check, the Surface's runs and M21 have not. (Since: the Mac's eye check
passed on 2026-10-22, item 5 of "What this settles"; the Surface's
`graphic.int` ran on 2026-10-27, "The Surface's run" below; and its six
console calls and its eye check on कि the same day, "The development app on
the Surface" below, items 6–13. Only M21 has not, besides the conjuncts'
eye there ("Still unmeasured").) The seven, from
`git log 8dd86ab..1bfdc4d`:

- `011f80f` — M4's case in `tests/oldestFfmpeg.test.ts` (piece 0.1),
  pushed alone first so both runners answered while the rest was written
  (run 39708062276).
- `9756338` — `tests/integration/graphic.int.test.ts` begins with the
  libass reference M22's eye check compares against (piece 0.3).
- `71c0b76` — `src/renderer/src/encodePool.ts`, `encodeFrames`:
  `captionBake.ts`'s `toBlob` pool written once, so M1 and M2 time the
  code that ships (piece 0.2).
- `1e3b485` — the measuring half of `window.__forgeGraphicCheck(options)`
  (`harness/graphicCheck.ts`, `graphicEncodeWorker.ts`,
  `graphicMeasure.ts`), installed in the harness (piece 0.2).
- `fca8194` — `asr.int`'s gated M21 case, its classification in
  `tests/integration/asrHindi.ts` (piece 0.3).
- `1d339ce` — the same check in `npm run dev`'s renderer behind
  `import.meta.env.DEV`, and in no production bundle (piece 0.2).
- `1bfdc4d` — the fix phase: four readings the two verifiers found the
  check getting wrong, and smaller ones (below).

Each number names who measured it: CI (the run and the job, read from its
annotations without signing in), the M4 lane, the reference lane, the
harness lane, verifier 1 (the code against the plan, in the sandbox),
verifier 2 (every option run live on the harness page at `1d339ce`), the
fix phase (`1bfdc4d`), or **the harness run**: the main session's run of
every phase-0 option on the harness page at `1bfdc4d` on 2026-10-22,
written to `tests/output/graphic/harness-browser/2026-10-22-mac-claude-pane.md`
(gitignored). That file does not survive: `graphic.int`'s `beforeAll`
empties `tests/output/graphic/` through `outputDir('graphic')`
(`tests/integration/output.ts`, which removes every entry in the folder),
so the next `npm test`, or the `graphic.int` run that CLIPS §6.15 gives
the user first on the Mac, deletes it (and has: read 2026-10-22, the
folder holds only `indic-libass/`). The tables here are the only lasting
record of the harness run. **The app run** is the user's: the same six
calls in `npm run dev`'s DevTools console on the development Mac,
2026-10-22, pasted into the chat and saved as
`tests/output/phase0-runs/mac-electron-2026-10-22.txt` (gitignored, so on
the development Mac only; no `outputDir` call in the tests names that
folder, so `npm test` leaves it). **The Surface's app run** is the
user's too: the same six calls in `npm run dev`'s console on the Surface,
2026-10-27, saved as
`tests/output/phase0-runs/surface-electron-2026-10-27.txt` beside the
Mac's.

**The decisions are the Surface's.** It is the floor machine: §6.15's
outcome rows are read on the Surface's numbers (M2, M3 and M22 on both
machines'). Its runs came on 2026-10-27: `graphic.int`'s libass
reference, which sets no constant, and the six console calls, which set
every constant phase 0 owns (items 6–13 of "What this settles"; the values
are CLIPS §6.15's "as measured" note's). Where the Mac's subsections say
what a row "would make of" a number, they mean on the Mac alone, written
before the Surface's run; the Surface's subsection says what it makes of
it.

### M4: `tmix`, `overlay`'s `alpha` and `perspective` on both builds

Once per name, in `tests/oldestFfmpeg.test.ts`, with the bundled binary
(`FFMPEG`, `tests/integration/output.ts`):

    "$FFMPEG" -hide_banner -h filter=<name>      # tmix, overlay, perspective, nosuchfilter

Presence is read from the help text, never the exit code: every probe,
the control's included, exits 0 on both builds. The one notice,
"oldestFfmpeg: M4 probes", as run 39715478059 printed it:

| | macos-14 (job 119616429509) | windows-latest (job 119616429690) |
|---|---|---|
| version line | `ffmpeg version 4.4 Copyright (c) 2000-2021 the FFmpeg developers` | `ffmpeg version N-92722-gf22fcd4483 Copyright (c) 2000-2018 the FFmpeg developers` |
| `tmix` | present (exit 0; first line "Filter tmix") | the same |
| `overlay` | present (exit 0; first line "Filter overlay") | the same |
| `overlay`'s `alpha` | 1 alpha option line; values `straight`, `premultiplied` | the same |
| `perspective` | present (exit 0; first line "Filter perspective") | the same |
| control `nosuchfilter` | ABSENT (exit 0; first line "Unknown filter 'nosuchfilter'.") | the same |

The first run, 39708062276 on `011f80f` (2026-10-22, 01:51–02:03 UTC; the
M4 case alone), printed the same five lines word for word on
windows-latest (job 119592656855) and macos-14 (job 119592657258). The M4
lane measured the Mac's 4.4 in the sandbox on 2026-10-21 (`011f80f`'s
message), and verifier 1 printed the notice there with
`GITHUB_ACTIONS=true`: the same answers. (Without that variable `ciNotice`
still prints, to the console, `tests/integration/helperDiag.ts`.)

**What §6.15's outcome row makes of it**: each filter is found on both
builds, so nothing is struck, and §13 lists all three "probed, not
emitted": `tmix` stays a later option for motion blur,
`alpha=premultiplied` for a raw RGBA path if M1–M2 ever fall short (M11),
`perspective` for the screen card's ffmpeg alternative. None is emitted in
step 3. "Present" means the build registers the filter and its help lists
the option; that each runs in a graph on the 2018 build is not measured,
and is the `SHAPES` and `TOO_NEW` entry's to show on the day one is used.

### The libass Indic reference (M22's eye check)

    npx vitest run tests/integration/graphic.int.test.ts

writes it into `tests/output/graphic/indic-libass/`, with the reference
lane's choices where CLIPS §6.11 is silent: a hand-written `clusters.ass`,
one Dialogue per §51 cluster, burnt over a flat #202830 band, 1080×360 at
30 fps, in the default caption style's face, Anton, at 149 (Pop's size on
a 1080×1920 export), white, no outline or shadow, Bold 0, `\an5`. Anton
has neither script, so every cluster is drawn by whatever fallback libass
reaches. Each cluster shows for 400 ms from 100 + 500k ms, with 3 blank
frames after it. It is burnt through `buildRenderPlan`'s own caption step,
`ass=filename=…:fontsdir=…:shaping=complex`, and again with only
`:shaping=complex[vsub]` swapped for `simple` (that anchor and the burn
each counted at one match first). Every frame is decoded in order
(`-vsync passthrough`, gray); a run of inked frames (luma above 128 on at
least 200 pixels) is an event on screen, and its middle frame, taken at
(f − 0.25)/fps, is that level's picture of the cluster: one 5×2 contact
sheet per level, `complex.png` and `simple.png`, Devanagari on the first
row. The difference is §51's: the mean absolute RGB difference over the
whole frame, and the pixels where a channel moves more than 40 levels;
the notice says DIFFER when that count is above 0, since the mean alone
can be H.264's noise at the export's CRF 20. One notice, "graphic.int:
libass Indic reference (M22)", not ten: GitHub keeps ten notices a step,
and ten from this file would push out the others, M4's among them.

| # | cluster | dev Mac, mean (the reference lane) | macos-14: mean, px past 40 | windows-latest: mean, px past 40 |
|---|---|---|---|---|
| 00 | क्ष | 1.944 | 1.944, 3,876 — DIFFER | 0.000, 0 — same |
| 01 | त्र | 1.292 | 1.292, 2,555 — DIFFER | 0.000, 0 — same |
| 02 | ज्ञ | 1.881 | 1.881, 3,677 — DIFFER | 0.000, 0 — same |
| 03 | श्र | 1.555 | 1.555, 3,100 — DIFFER | 0.000, 0 — same |
| 04 | कि | 1.627 | 1.627, 3,258 — DIFFER | 0.000, 0 — same |
| 05 | క్ష | 2.600 | 2.600, 5,137 — DIFFER | 0.000, 0 — same |
| 06 | త్ర | 3.042 | 3.042, 6,013 — DIFFER | 0.000, 0 — same |
| 07 | శ్రీ | 2.871 | 2.871, 5,682 — DIFFER | 0.000, 0 — same |
| 08 | కి | 0.524 | 0.524, 1,040 — DIFFER | 0.000, 0 — same |
| 09 | స్త | 3.021 | 3.021, 5,970 — DIFFER | 0.000, 0 — same |

Both runners' notices begin "<platform>, fonts dir absent, face named
Anton at 149; events on screen: complex 10, simple 10 of 10", the platform
darwin-arm64 on macos-14 and win32-x64 on windows-latest (run
39715478059).

**On the Mac, all ten differ.** The macos-14 runner, with no
`assets/fonts` (`/assets` is gitignored, §60), gave the dev Mac's ten
means to the thousandth, where the dev Mac's run had the folder present
(verifier 1: "fonts dir present"), Poppins and Teko among its files
carrying Devanagari (§51): the equal means say that, with or without the
folder, libass reached the same faces for these clusters there. Verifier
1's range of pixels past 40 on the dev Mac, 1,040–6,011, against the
runner's 1,040–6,013: at least one cluster differs, by 2 px at the top of
the range, which the verifier's summary does not name.

**On Windows, all ten are the same, to 0.000 and 0 px**, and every event
is on screen at both levels, so the 2018 build's libass inked every
cluster: the risk the reference lane named, no ink at all and a failing
count, did not happen. Two readings, which the notice cannot tell apart,
since it sets the two levels against each other and never against a
picture of the letters. They are not exclusive: both can hold at once.

1. **The 2018 build's libass does no complex shaping** (no HarfBuzz):
   `ass_set_shaper` then does nothing (§51), and both levels draw what the
   simple shaper draws.
2. **The face it fell back to on the runner cannot be shaped**: either it
   has no glyphs for either script, so both levels draw the same
   missing-glyph boxes and there is nothing to join, or it has the glyphs
   but no Indic layout tables, so a shaper runs and changes nothing. Either
   explains the equal frames by itself, with HarfBuzz or without it.

What tells them apart:

- **The Windows sheets themselves.** Boxes show that the face had no
  glyphs: that explains the equal frames by itself and leaves HarfBuzz
  unanswered, since a build without it draws the same boxes. Only letters
  can separate the readings. Wherever the build draws letters, DIFFER
  means it shapes; the same, in a face with Indic layout tables, means it
  has no HarfBuzz (reading 1); the same in a face without them is reading
  2 again, HarfBuzz still open. The runner read the same, so letters on
  its sheets would leave only the last two. **They are not in CI's
  artifact.** The run's
  `test-output-Windows` (1,109,931 B; the artifacts are named by
  `runner.os`) carries only `helper-pack/`, `helper-diag/`, `faces/`,
  `reframe-job/`, `vision/` and `sidecar-media/`
  (`.github/workflows/ci.yml:248-260`, read 2026-10-22), so
  `tests/output/graphic/` has never been uploaded. Reading the sheets from
  CI needs that folder added to the upload, a CI change not made here, and
  then the user's signed-in download.
- **The Surface's own run**, the same build. Which face libass reaches
  there is not measured, and neither is Nirmala UI's presence: the
  README `graphic.int` writes says whether `assets/fonts` was present (its
  line "drawn by whatever fallback libass reaches here: …, fonts dir
  present" or "absent"), and if it was, Poppins and Teko in it carry
  Devanagari (§51) and may be what libass reaches first; the `indic`
  call's summary lists the candidate faces installed on the machine. The
  rule is the runner's: letters and DIFFER, the build's libass shapes, and
  the runner's 0.000 was its face (reading 2 alone); letters and the same,
  in a face with Indic layout tables, it does not (reading 1). Boxes there
  show only that this libass reaches no Indic face on the Surface, and
  leave HarfBuzz to a face in its `fontsdir`.
- **§6.20's fonts commit**: with Noto Sans Devanagari and Noto Sans Telugu
  in `assets/fonts`, the folder libass is handed, there are faces made for
  the two scripts where libass is told to look. If it falls back to them on
  the runner (expected, not measured), CI's next notice reads the same as
  reading 1 and DIFFER as a build that shapes, without signing in.
- An inference, not measured: a box per code point would make क्ष, त्र,
  ज्ञ and श्र, three code points each, equal frames, so a notice line
  setting the clusters against each other would tell boxes from letters on
  CI with no download. It would not by itself tell reading 1 from reading
  2: letters still need the rule above.

**What each would mean.** Under reading 1, whatever reading 2 also says,
every Hindi or Telugu caption the libass route burns on Windows comes out
unshaped (consonants with a visible virama, the i-matra after its
consonant) whatever font is present: §6.20's Noto faces would give both
platforms the same letters but could not join them there, and the canvas
bake, which shapes through Chromium's own HarfBuzz, would be the only
route that draws these scripts right on Windows — a decision for the user
before any Indic caption export is called correct there. Under reading 2
alone, the runner says nothing about a user's machine: a Windows machine
with an Indic face libass can reach may shape correctly, in whatever face
it finds, and §6.20's fonts are what make both platforms draw the same
letters and make CI's notice the HarfBuzz answer §51 has waited for.
Either way §6.20's fonts are needed, and neither reading touches M22's
verdict on the canvas painter, which is not libass.

**The Surface's run, 2026-10-27.** The user ran `graphic.int` on the
Surface, with the bundled 2018-12-17 win32-x64 build that windows-latest
runs, and reported it in the chat (saved as
`tests/output/phase0-runs/surface-2026-10-27-libass.txt`, gitignored, so
on the development Mac only): all ten clusters "same (mean 0.000)"
between complex and simple; `complex.png` and `simple.png`
byte-identical; letters, not boxes ("a system Devanagari/Telugu face
found"); and "unshaped even at shaping=complex", by the user's three
signs: "visible viramas on every conjunct, कि's i-matra after the
consonant, Telugu second consonants at full size beside the virama
mark". Letters and the same is the rule's reading 1 when the face that
drew them has Indic layout tables, and for the Telugu row that is all
but certain: no file in the font library carries Telugu (`BETA.md` R14:
of the 88 in the development Mac's `assets/fonts`, only Poppins and Teko
carry Devanagari, none Telugu; `/assets` is not in git, so the Surface's
copy is taken to be the same library), so whether the folder was there
or not, the Telugu clusters were drawn by a face installed on Windows,
and every Telugu face Windows ships carries OpenType Indic layout
tables, which is how Windows shapes the script itself (known, not
measured here). The one gap is a Telugu face another program installed
system-wide; the Surface's `indic` call, whose summary lists the
candidate faces installed there, will show which it has, though not
which one libass picked. The Telugu row alone settles it, whatever drew
the Devanagari row: **the 2018 Windows build's libass does not shape
Hindi or Telugu.** The user's own caveat is "no HarfBuzz (or shaping
off)", a libass built without HarfBuzz or with shaping off in that
build; the run cannot tell the two apart, and they come to the same
thing: on that build `ass=…:shaping=complex` draws what
`shaping=simple` draws, and §51's `ass_set_shaper` does nothing. Not
reported, so not recorded here: which face drew the letters, the
README's per-cluster lines, and its "fonts dir present" or "absent" line.
Reading 2 may hold on the runner as well (the two are not exclusive); it
no longer changes what follows.

What follows is reading 1's half of "What each would mean", now measured
rather than conditional: every Hindi or Telugu caption the libass route
burns on Windows comes out unshaped whatever font is present; §6.20's
Noto faces would give both platforms the same letters but cannot join
them there; and the canvas bake, which shapes through Chromium's own
HarfBuzz, is the only route that draws these scripts right on Windows
(on the Surface itself that rests on M22 there, not yet run; the Mac's
passed on 2026-10-22) (it passed there the same day: "M22 on the Surface"
below, and `CLIPS.md` §6.15's final note).
Which route Hindi and Telugu captions take is the
user's decision, opened as `CLIPS.md` §16.66 (recommended: the canvas
bake for every caption track whose words hold Devanagari or Telugu, on
both platforms); until it is answered no commit changes the caption
route, and §6.20's libass half waits on it. (Answered the same day:
(a), as recommended; §6.20 is to build the route, not built yet, and
drops its libass half, the `\fn` tags.) M22's verdict on the canvas
painter is untouched, since it is not libass. The Surface's six console
calls, its eye check and M21 have not run. (The six calls and the eye
check ran the same day, and M22 passed there: "The development app on
the Surface" below, and `CLIPS.md` §6.15's final note; M21 has still not
run.)

### M1, M2, M3, M5, M6 and M22 in the harness browser (the fallback)

**Where.** The harness (`npm run harness`, port 5199) opened in the Claude
desktop app's browser pane on the development Mac, HEAD `1bfdc4d`,
2026-10-22 (the harness run). User agent:

    Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Claude/3.1623.0 Chrome/152.0.7977.167 Safari/537.36

**Conditions.** The pane was visible and unthrottled for every run: each
timing's conditions before and after read animation frames 16.7 ms apart
and the page visible, `throttled: false`, and a 2×2 canvas's `toBlob` at
p50 16.3–16.7 ms, which is the renderer's frame cadence, not an encode.
These are §6.15's fallback: the harness "serves the renderer as an
ordinary web page", so its numbers belong to Chrome 152, not Electron 44.
M3 and M22 are not even that: CLIPS §6.11 has them run in the development
app only, because they depend on Electron 44's ICU and HarfBuzz, so their
figures here preview what the development app should show. On the Mac
every figure in this subsection that the app run also reports is
superseded by the app run's ("The development app on the Mac", below);
the rest, the ones that subsection's "Where" lists, stand as the Mac's
only record of them. All stay as the fallback's record, and the app
run's tables are read against them.

#### M1 — the PNG encode of the synthetic graphic

    await window.__forgeGraphicCheck({ encode: { frames: 120, region: ['canvas', 'box'], pool: [1, 2, 4] } })

The synthetic graphic, placed by the harness lane where §6.15 is silent: a
transparent 1080×1920 canvas, a 900×420 panel (#100e0b at 0.85) at (90,
1100) on frame 0, two lines through `drawTextOnto` at size 0.03, a 6 px
#2563eb stroke drawing on along its foot, the whole rising 2 px a frame.
The box is the panel's union over the run, padded 4 px and snapped to even
pixels: 908×666 at (86, 858) over 120 frames, 604,728 px, 29 % of the
frame, where §6.15 expected about a fifth (the rise adds 238 rows). The
write is a recorder (bytes and time), not `writeTitleFrame`: these are draw
plus encode, without IPC or disk. `ms/frame` is the span of `depth`
consecutive writes over `depth`, at every frame (the fix phase's reading,
below); `encode` is each frame's own `toBlob`, call to blob.

| region | pool | ms/frame p50 | p95 | wall ms/frame | encode p50 | encode p95 | bytes p50 |
|---|---|---|---|---|---|---|---|
| canvas 1080×1920 | 1 | 16.70 | 17.70 | 16.61 | 16.4 | 17.4 | 82,721 |
| canvas | 2 | 8.35 | 8.80 | 8.37 | 12.8 | 14.8 | 82,721 |
| canvas | 4 | 7.85 | 11.15 | 7.53 | 17.6 | 39.6 | 82,721 |
| box 908×666 | 1 | 16.60 | 17.60 | 16.59 | 16.3 | 17.3 | 48,485 |
| box | 2 | 8.30 | 8.50 | 8.33 | 14.4 | 15.2 | 48,485 |
| box | 4 | 4.15 | 4.30 | 4.19 | 14.7 | 15.6 | 48,485 |

Box against canvas, frame 0 (the canvas cropped to the box): mean
0.000011, max 17, 1 of 604,728 pixels differ. The draw callback, 0.1 ms
at p50. No ink outside the box.

**Reading.** At pool 1 both regions read 16.6–16.7 ms, the frame cadence:
in this browser a main-thread `toBlob` resolves on the next animation
frame (the 2×2 canvas takes as long), so pools 1 and 2 measure the cadence
over the depth (16.7 / 2 = 8.35) for both regions alike. Only at pool 4 do
they part: the canvas, 7.85, has fallen behind the cadence (its encodes
take 17.6 ms at p50 and 39.6 at p95, more than a frame), while the box,
4.15, is still a quarter of it (4 × 4.15 = 16.6). So the box's 47 % lead
at pool 4 measures the canvas's encodes outlasting the cadence while the
box's did not, not the two encodes against each other, and pools 1 and 2
say nothing about the regions. A run whose 2×2 `toBlob` is well under a
frame would show the encodes themselves; each result's conditions line
says which kind of run it was. The box's
frames are 41 % smaller (48,485 against 82,721 B at p50; about 5.8 MB
against 9.9 MB for the 120).

**What the row would make of it.** Its bar, "the box's p50 encode is at
least 20 % under the canvas's", reads two ways here, as M5's does (below).
Against the rate, the `ms/frame` p50, the box is 47 % under the canvas at
pool 4 (4.15 against 7.85), and the row would make `GRAPHIC_BAKE_REGION`
`'box'`; at pools 1 and 2 it is 0.6 % under. Against each frame's own
encode, the `encode` p50, the box is 0.6 % under at pool 1 (16.3 against
16.4), 12.5 % slower at pool 2 (14.4 against 12.8) and 16.5 % under at
pool 4 (14.7 against 17.6): it never clears 20 %, and the row would make
`'canvas'`. Both figures sit on the frame cadence (above), so neither
decides here; the Surface's, read beside its 2×2 floor, do.
`GRAPHIC_POOL_DEPTH` would be 4, the fastest rate for both regions. By the
rate, a 300-frame whole hold would take about 1.2 s at box and pool 4,
2.4 s at canvas and pool 4, before IPC and disk, under the 10 s bar; a
60 s clip's 270 moving frames about 1.1 s and 2.1 s, so M1–M2 would not
"fall short" and M11 would not run.

Beside §34: its moments encoded a 1080×1920 PNG in about 20 ms (21, 20
and 20 ms, 60 for the light burn's grain; its harness check, 2026-09-27),
where M1's canvas encode reads 16.4 ms at pool 1 and 17.6 at pool 4 here.
The pictures differ (§34's synthetic gradients fill the frame; M1's canvas
is transparent but for one panel), and §34 names neither its browser nor
its frame cadence, so the two agree in size and say no more.

#### M2 — workers against the pool

    await window.__forgeGraphicCheck({ encode: { frames: 120, workers: [1, 2, 4] } })

| route | depth | ms/frame p50 | p95 | wall ms/frame | the workers' encode p50 |
|---|---|---|---|---|---|
| pool (the baseline) | 4 | 7.675 | 11.525 | 7.70 | — |
| workers | 1 | 7.80 | 9.20 | 8.27 | 7.5 |
| workers | 2 | 4.00 | 4.45 | 4.05 | 7.7 |
| workers | 4 | 2.175 | 2.475 | 2.27 | 8.5 |

The workers' PNGs are byte-identical to the pool's at frames 0 and 119.
`csp: null`: the harness page has no Content-Security-Policy, so this run
cannot say whether the app's (`src/renderer/index.html:7-8`, `script-src
'self'`, no `worker-src`) admits the module worker; only `npm run dev`'s
renderer can. The last column is the harness run's "worker encode"; the
file does not say whether it is the worker's own `convertToBlob`
(`workerEncodeMs`) or the round trip from `postMessage` (`encodeMs`), and
either is under the pool's 16.4 at depth 1.

**Reading.** Two workers beat the four-deep pool by 48 % at p50, four by
72 %; one is 1.6 % slower. Two readings: the workers encode faster in
parallel, or they escape the main thread's frame cadence. Four workers at
2.175 ms a frame are under what any four-deep main-thread pool can reach
in this browser (16.7 / 4 = 4.2), and one worker's encode reads 7.5 ms at
p50 where the pool's `toBlob` at depth 1 takes 16.4: so at least
part of the lead is the cadence. In a renderer whose `toBlob` is not paced
by its frames the pool would close some of the gap; the development app's
and the Surface's conditions lines (their 2×2 floors) tell which.

**What the row would make of it**: workers taken (48 % against the 20 %
bar), if both machines agree and the development app's CSP admits the
worker.

#### M3 — Intl.Segmenter and per-cluster painting

    await window.__forgeGraphicCheck({ segments: true })

Locale en-US; font `bold 120px sans-serif`.

| word | clusters |
|---|---|
| स्कूल | 2 [स्कू \| ल] |
| क्षत्रिय | 3 [क्ष \| त्रि \| य] |
| स्त्री | 1 |
| తెలుగు | 3 [తె \| లు \| గు] |
| క్ష, స్త్ర | 1 each |
| each §51 cluster | 1 |

Every per-cluster cumulative paint equals the whole word: mean 0.000, max
0 over the word's box, on all 15 rows (the six words and §51's ten
clusters, క్ష counted once). स्कूल is two clusters, as the rule's example
says.

**What the row would make of it**, from the development app on both
machines: Devanagari and Telugu enter `CLUSTER_SCRIPTS`. This browser's ICU
is not Electron 44's, so this is a preview of that run, not the run.

#### M5 — blur cost

    await window.__forgeGraphicCheck({ blur: { words: 10, px: 8 } })

60 frames (the default) at 1080×1920, each drawn and encoded by `toBlob`,
plain and blurred in turn on the same canvas, never read back:

| | p50 | p95 |
|---|---|---|
| blurred, draw to blob | 21.2 ms | 24.1 ms |
| plain, draw to blob | 12.2 ms | 21.9 ms |
| `blur(8px)` added, frame by frame | 7.6 ms | 11.8 ms |

The draw commands took 0.1 ms either way.

**These sit on the cadence.** The check's own note says so: "Both totals
sit on toBlob's scheduling (conditions.toBlob2x2), so a filter cheaper
than the slack under the frame cadence can read as nothing added." This
run's 2×2 floor was 16.3–16.7 ms, so the 7.6 ms added at p50 and 11.8 at
p95 were measured on a 16.7 ms `toBlob` cadence. An inference, not
measured: the blurred p50 (21.2) and the plain p50 (12.2) sum to 33.4 ms,
two frames of 16.7 exactly, so a plain-and-blurred pair may take two
frames whatever the filter costs, and "added" may be where the blur's
rasterising lands against a frame boundary rather than the filter's own
cost. The Surface's and the development app's 2×2 floors tell how much is
the filter: a floor well under a frame shows the encodes themselves.
Verifier 2's probe at `1d339ce`, before the fix, on a canvas read only by
`toBlob`, added about 8 ms (blurred about 14–20 ms, p50 about 15.5,
against plain about 7). It is consistent with this run, not independent of
it: its own sequential `toBlob` took 16.5–16.7 ms at 1080×1920, the same
cadence.

**The slowest blurred frame**, 513.7 ms. The result gives only its max
(`blurMs` carries n, p50, p95, mean and max); that it was the first timed
frame is the harness run's own observation ("The first blurred frame cost
513.7 ms (filter warm-up; max)"), not in the result. Three blurred warm-up
frames ran before the timed ones (the warm-up loop in `checkBlur`), which
makes the filter's warm-up the weaker reading of it; what it was is not
measured. One frame in 60 does not reach the p95 (nearest rank, the 57th),
so the table is untouched by it.

**Reading of the bar.** §6.15: blur-rise is offered when "a ten-word
blur-rise frame's p95 draw is no more than M1's p50 encode on the Surface,
so blur at most doubles a frame's bake". The fix phase made the added time
at p95 the figure it reads, 11.8 ms here. M1 has two p50s, and the bar
reads differently against each. Against a frame's own encode (14.7 box,
17.6 canvas at pool 4; 16.3 and 16.4 at pool 1) it passes at every depth.
Against the bake's rate per frame (4.15 and 7.85 at pool 4; 8.30 and 8.35
at pool 2; 16.6 and 16.7 at pool 1) it passes at pool 1 and fails at pools
2 and 4. The row's own clause, "at most doubles a frame's bake", reads as
the rate. What settles it is a
blurred bake through `encodeFrames` at the chosen depth against a plain
one: the draw commands take 0.1 ms, so the blur's cost lands where the
canvas is rasterised for its encode, and whether that overlaps across a
pool or runs one frame after another is not measured. The check does not
run that bake; until it does, both readings go beside the Surface's
numbers.

#### M6 — three.js parity, its Indic and colour parts

    await window.__forgeGraphicCheck({ parity: true })

The rig, the harness lane's with §6.16's texture settings: the §51
clusters painted by `drawTextOnto`, uploaded as a `CanvasTexture`
(`NoColorSpace`, `flipY` false, `premultiplyAlpha` false, no mipmaps,
linear filters) under the moments' identity quad at 1:1 on the shared
renderer at 1080×1920, read back by `drawImage`; colour as four
`MeshBasicMaterial` squares (#2563eb, #f6f2ea, #100e0b, #808080) and the
accent at 50 % over the page and over nothing, against canvas 2D.

| colour management | Indic, frame | Indic, ink | colour, largest difference |
|---|---|---|---|
| on (three's defaults: enabled, `SRGBColorSpace` output) | mean 0.000, max 0 over 2,073,600 px | 0.000 over 121,768 px | 1: the accent at 50 % over the page, canvas 141,170,235 against three 142,171,235; the four hexes and the accent over nothing 0 |
| off (disabled, `LinearSRGBColorSpace` output) | 0.000 | — | 0 |

**What the row would make of it**: both settings pass (Indic at 0.000,
colour within 2/255), so phase 3 would not be flagged, unless the
development app on the Mac or the Surface says otherwise. The row takes
"that setting" when one passes; with both passing it does not choose, and
off is the exact one (0 against 1). The 1 px line is phase 3's.

#### M22 — Indic shaping in the canvas painter

    await window.__forgeGraphicCheck({ indic: true })

On a 1080×480 canvas at size 0.25 (120 px), left-aligned, weight 700,
tracking 0: the harness lane's "keyword card's size", since no graphic
style exists in phase 0. Installed candidates (a Latin probe drawn in each
differs from the same probe in a family that does not exist): Kohinoor
Devanagari, Devanagari Sangam MN, Devanagari MT, ITF Devanagari, Shree
Devanagari 714, Kohinoor Telugu, Telugu Sangam MN, Telugu MN, Arial
Unicode MS. Not installed: Noto Sans Devanagari, Noto Sans Telugu, Nirmala
UI, Mangal, Aparajita, Kokila, Utsaah, Gautami, Vani, Lohit Devanagari,
Lohit Telugu. The missing-glyph box is 86.66 px wide; U+25CC, the dotted
circle, 120 px.

| cluster | whole, px | its letters without marks, px | narrower | whole against per-code-point, mean over the ink | i-matra first | drawn by |
|---|---|---|---|---|---|---|
| क्ष | 94.1 | 167.6 | yes | 70.5 | — | Kohinoor Devanagari |
| त्र | 71.5 | 123.7 | yes | 55.6 | — | Kohinoor Devanagari |
| ज्ञ | 88.6 | 183.5 | yes | 66.0 | — | Kohinoor Devanagari |
| श्र | 88.2 | 145.9 | yes | 58.9 | — | Kohinoor Devanagari |
| कि | 130.7 | 95.8 (not a conjunct) | n/a | 71.8 | yes, the consonant 35 px in | Kohinoor Devanagari |
| క్ష | 66.4 | 162.1 | yes | 67.2 | — | Kohinoor Telugu |
| త్ర | 97.8 | 175.0 | yes | 55.1 | — | Kohinoor Telugu |
| శ్రీ | 68.4 | 145.6 | yes | 61.1 | — | Kohinoor Telugu |
| కి | 66.4 | 66.4 (not a conjunct) | n/a | 59.0 | — | Kohinoor Telugu |
| స్త | 96.2 | 194.0 | yes | 57.1 | — | Kohinoor Telugu |

**Reading.** Every conjunct is narrower than its letters, every whole frame
differs from its per-code-point frame, कि's consonant sits 35 px into the
whole drawing (`1bfdc4d`'s message: "about 35 px shaped, 0 unshaped"),
none is as wide as a missing glyph, and each cluster is drawn pixel for
pixel by the Mac's Kohinoor face for its script (mean 0.000). Of these,
"differs" cannot show shaping alone: the per-code-point drawing carries
HarfBuzz's dotted circle on each lone mark, so it differs from any whole
drawing, shaped or not. Narrower (against the letters without their
marks), कि's shift, the face that drew it and the eye are the readings that
can. Verifier 2's eye on the enlarged sheet at `1d339ce`: the whole-drawn
row shaped (the i-matra first, the conjuncts joined), the split row
showing dotted circles.

**What the row would make of it**: the numeric halves of "shaped on both"
pass in this browser with the Mac's own faces. The verdict is the eye
check against `complex.png` and `simple.png` and the Electron runs on the
Mac and the Surface. The Kohinoor faces are the Mac's own, so the Surface
will draw in whichever Indic face it has (an expectation: its `indic` call
lists the candidates installed there, Nirmala UI and Mangal among those it
looks for) until §6.20's Noto faces are in, which CLIPS §6.15 lands before
phase 1's Indic check in any case.

### The development app on the Mac (Electron 44.3.0, Chrome 152.0.7977.78), 2026-10-22

**Where.** The app run (above): the user's six calls, in order, in the
DevTools console of `npm run dev` on the development Mac, 2026-10-22,
pasted into the chat and saved as
`tests/output/phase0-runs/mac-electron-2026-10-22.txt`. This is the place
CLIPS §6.15 names for M1, M2, M5 and M6, and the only one §6.11 allows M3
and M22, so on the Mac it is the measurement and the harness run was its
preview. The file carries each call's summary lines and nothing else: the
result's notes and its other fields are not in it, so the workers' PNGs
against the pool's, the draw callback's time, the slowest blurred frame,
M3's locale and font, M6's pixel counts and the RGB values of its one
differing square, M22's missing-glyph width and the faces not installed,
all of which the harness run's tables give, have no app-run record. The
file names no commit; its lines carry what `1bfdc4d` added (each frame's
own encode, the letters' width, the consonant's shift) and nothing has
changed the check since (`70f94cd` is docs only), so the check is
`1bfdc4d`'s. User agent:

    Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) forge/1.0.0 Chrome/152.0.7977.78 Electron/44.3.0 Safari/537.36

Chrome 152 as in the pane, another build of it (`.78` here, `.167`
there).

**Conditions.** M1, M2 and M5 each read animation frames 16.6–16.7 ms
apart before and after, the page visible and not focused (the calls were
typed into DevTools, which `npm run dev` opens as a window of its own,
`src/main/index.ts:217-218`), and none is THROTTLED (a throttled call's
conditions line reads "<label> THROTTLED:", as "M1 THROTTLED: M1
conditions: …", `reportConditions` in `graphicCheck.ts`). The 2×2
`toBlob` floor read p50 16.40, 16.50 and 16.60 ms (p95 17.70, 18.40 and
17.80), the frame cadence, as the pane's
16.3–16.7 did: **Electron's main-thread `toBlob` also resolves on the next
animation frame**, so on the Mac the app's timings sit on the cadence as
the pane's did, and only a floor well under a frame shows the encodes
themselves. The page's CSP, recorded by M1 and M2 alike, is
`src/renderer/index.html:7-8`'s meta word for word:

    default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: forge-media:; media-src 'self' forge-media:; font-src 'self' data: forge-media:; connect-src 'self' forge-media:

**How the text came out.** The user: Cmd+C does not copy inside the app's
window, and DevTools' `copy()` did not reach the system clipboard, so the
text was saved through the console's Save as…. The app's Edit menu has a
Copy of its own, CmdOrCtrl+C sending `copy` to the store and enabled only
with a selection, not `role: 'copy'` (`src/main/menu.ts:156-175`, read
2026-10-22); whether that is why either failed is not measured. A beta
item, not phase 0's.

#### M1 in the development app

    await window.__forgeGraphicCheck({ encode: { frames: 120, region: ['canvas', 'box'], pool: [1, 2, 4] } })

The harness run's synthetic graphic and box (908×666), and the same box
against the canvas at frame 0: mean 0.000011, max 17, 1 of 604,728 pixels
differ. The size column is the summary's: each run's mean bytes over
1024, printed "KB" (`kb(run.bytes.mean)` in `graphicCheck.ts`), where the
harness table has the p50 in bytes.

| region | pool | ms/frame p50 | p95 | wall ms/frame | encode p50 | encode p95 | KB a frame, mean |
|---|---|---|---|---|---|---|---|
| canvas 1080×1920 | 1 | 16.70 | 17.00 | 16.70 | 16.40 | 16.80 | 81.1 |
| canvas | 2 | 8.30 | 8.85 | 8.47 | 12.90 | 14.30 | 81.1 |
| canvas | 4 | 7.60 | 11.45 | 7.77 | 24.90 | 40.80 | 81.1 |
| box 908×666 | 1 | 16.70 | 17.50 | 16.65 | 16.40 | 17.10 | 47.3 |
| box | 2 | 8.30 | 8.75 | 8.35 | 14.60 | 15.70 | 47.3 |
| box | 4 | 4.15 | 4.45 | 4.28 | 14.70 | 16.00 | 47.3 |

**Against the pane.** Every ms/frame p50 within 0.25 ms of the harness
run's (the canvas at pool 4 the furthest, 7.60 against 7.85), every wall
figure within 0.25, and every encode p50 within 0.2 ms but one: **the
canvas's own encode at pool 4, 24.90 ms against 17.6**, 7.3 ms more,
where its p95 is close (40.80 against 39.6). M2's baseline, the same
four-deep canvas pool in the next call, read 24.90 and 41.10, so the
figure held across both calls of the app run; why it moved from the
pane's is not measured. The box's 47.3 KB mean holds the pane's p50 of
48,485 B (47.3 KB); the canvas's 81.1 KB mean is above the pane's p50 of
82,721 B (80.8 KB), a mean against a median. The box's frames are 42 %
smaller by the mean.

**What the row would make of it on this machine.** Its bar: "the box's p50
encode is at least 20 % under the canvas's". By each frame's own encode,
the row's own words, the box is 41 % under at pool 4 (14.70 against
24.90), equal at pool 1 (16.40 both) and 13.2 % slower at pool 2 (14.60
against 12.90). By the rate, it is 45 % under at pool 4 (4.15 against
7.60) and equal at pools 1 and 2 (16.70, 8.30). So at pool 4 both
readings clear 20 % on the Mac, where in the pane only the rate did
(47 %, against 16.5 % by the encode), and at pools 1 and 2 neither does.
On the Mac's numbers alone the row would make `GRAPHIC_BAKE_REGION`
`'box'`, and `GRAPHIC_POOL_DEPTH` 4, the fastest rate for both regions.
The lead is still read on the cadence: with the floor at 16.40, the
canvas's encodes at pool 4 take about a frame and a half at p50 and the
box's under one, which is the pane's reading (the canvas's encodes
outlasting the cadence while the box's do not) by a wider margin; whether
the canvas's 24.90 is its encoder's work with four in flight or frames
waited on cannot be told apart while the floor is a frame. By the rate, a
300-frame whole hold would take about 1.2 s at box and pool 4 and 2.3 s
at canvas and pool 4, a 60 s clip's 270 moving frames about 1.1 s and
2.1 s, before IPC and disk, under the 10 s bar: on the Mac's figures
M1–M2 would not "fall short". The Surface decides.

#### M2 in the development app

    await window.__forgeGraphicCheck({ encode: { frames: 120, workers: [1, 2, 4] } })

| route | depth | ms/frame p50 | p95 | wall ms/frame | encode p50 / p95 | in the worker p50 / p95 |
|---|---|---|---|---|---|---|
| pool (the baseline) | 4 | 7.77 | 11.52 | 7.76 | 24.90 / 41.10 | — |
| workers | 1 | 8.00 | 8.60 | 8.09 | 7.90 / 8.60 | 7.70 / 8.30 |
| workers | 2 | 4.10 | 4.50 | 4.25 | 8.10 / 9.30 | 7.90 / 8.70 |
| workers | 4 | 2.27 | 2.67 | 2.37 | 9.00 / 11.40 | 8.80 / 10.50 |

For the pool, "encode" is each `toBlob`, call to blob; for the workers,
`postMessage` to the reply (`encodeMs`), with the worker's own
`convertToBlob` beside it (`workerEncodeMs`). 81.1 KB a frame on every
route.

**The module worker ran under the app's CSP.** Workers 1, 2 and 4 all
report figures, and no line reads "not run". The policy above has no
`worker-src` and no `child-src`, so by CSP's fallback (the
specification's, not measured here) a worker answers to `script-src
'self'`, and the check's worker file is same-origin. **So §6.15's M2
question is answered for this machine**, in `npm run dev`'s renderer,
which `src/main/index.ts:226-227` loads from electron-vite's dev server.
A packaged app loads `index.html` from disk (`:229`, `loadFile`), another
origin under the same meta, and a worker there is not measured (the
check is in no production bundle, `1d339ce`); nor is a `blob:` worker,
which the row's inference says the policy refuses.

**Against the pane.** Every ms/frame p50 at most 0.2 ms from the harness
run's (7.77 against 7.675, 8.00 against 7.80, 4.10 against 4.00, 2.27
against 2.175). The pane's one "worker encode" column (7.5, 7.7, 8.5)
sits under both of the app's at every depth, nearer the worker's own
(7.70, 7.90, 8.80) than the round trip (7.90, 8.10, 9.00); which it was
is still not known. The pane's byte-identical frames 0 and 119 have no
app-run line (above).

**What the row would make of it on this machine.** Two workers beat the
four-deep pool by 47 % at p50 (4.10 against 7.77), four by 71 % (2.27);
one is 3.0 % slower (8.00). Two and four clear the 20 % bar on the Mac,
and the CSP admits them. As in the pane, part of the lead is the
cadence: the pool's own `toBlob` at depth 4 takes 24.90 ms at p50, a
worker's `convertToBlob` 7.70–8.80, and four workers at 2.27 ms a frame
are under what a four-deep main-thread pool can reach on a 16.7 ms
cadence (16.7 / 4 = 4.2). Workers are taken only on both machines; the
Surface decides.

#### M3 in the development app

    await window.__forgeGraphicCheck({ segments: true })

| word | clusters |
|---|---|
| स्कूल | 2 [स्कू \| ल] |
| क्षत्रिय | 3 [क्ष \| त्रि \| य] |
| स्त्री | 1 |
| తెలుగు | 3 [తె \| లు \| గు] |
| క్ష, స్త్ర | 1 each |
| each §51 cluster | 1 |

Every per-cluster cumulative paint equals the whole word, mean 0.000 and
max 0, on all 15 rows, here in Electron 44's own ICU and painter.

**Against the pane.** The same counts and the same 0.000 on every row:
the preview held.

**What the row would make of it on this machine.** Both scripts meet it on the
Mac: स्कूल is two clusters, as the rule says, and every word's
per-cluster paint equals the word. The row asks it of both machines, so
Devanagari and Telugu enter `CLUSTER_SCRIPTS` only if the Surface agrees;
until then it stays empty. The Surface decides.

#### M5 in the development app

    await window.__forgeGraphicCheck({ blur: { words: 10, px: 8 } })

| | p50 | p95 |
|---|---|---|
| blurred, draw to blob | 20.30 ms | 24.20 ms |
| plain, draw to blob | 13.00 ms | 14.40 ms |
| `blur(8px)` added, frame by frame | 7.10 ms | 12.20 ms |

On the cadence again: this call's 2×2 floor read 16.60 ms at p50.

**Against the pane.** Added 7.10 against 7.6 at p50 and 12.20 against
11.8 at p95; blurred 20.30 against 21.2 and 24.20 against 24.1; plain
13.00 against 12.2 at p50, and 14.40 against 21.9 at p95, the one figure
far from the pane's. The two p50s again sum to about two frames (33.30 ms
against the pane's 33.4), so the inference recorded there, that a
plain-and-blurred pair may take two frames whatever the filter costs,
stands as it was, unmeasured.

**What the row would make of it on this machine.** The same two readings as
the pane's. Against each frame's own encode (M1's p50s: 16.40 at pool 1
for both; 12.90 canvas and 14.60 box at pool 2; 24.90 and 14.70 at pool
4) the added p95, 12.20, passes at every depth, by 0.70 ms at the
tightest, the canvas at pool 2. Against the rate (16.70 at pool 1; 8.30
at pool 2; 7.60 and 4.15 at pool 4) it passes at pool 1 only. The blurred
bake through `encodeFrames` that would say which is meant has not run.
The Surface decides.

#### M6 in the development app

    await window.__forgeGraphicCheck({ parity: true })

| colour management | Indic, frame | Indic, ink | colour, largest difference |
|---|---|---|---|
| on | mean 0.000, max 0 | 0.000 | 1 level: the accent at 50 % over the page; the accent, page, ink and mid grey squares (#2563eb, #f6f2ea, #100e0b, #808080) and the accent at 50 % over nothing 0 |
| off | mean 0.000, max 0 | 0.000 | 0 on all six |

**Against the pane.** The same on every figure the file carries; the
pane's off row has no ink figure, and the app's reads 0.000.

**What the row would make of it on this machine.** Both settings pass (Indic
at 0.000, colour within 2/255), so the Mac does not flag phase 3; off is
the exact one, 0 against 1. The 1 px line is phase 3's. The Surface
decides.

#### M22 in the development app

    await window.__forgeGraphicCheck({ indic: true })

Installed candidates, the same nine as the pane's: Kohinoor Devanagari,
Devanagari Sangam MN, Devanagari MT, ITF Devanagari, Shree Devanagari
714, Kohinoor Telugu, Telugu Sangam MN, Telugu MN, Arial Unicode MS. A
dotted circle is 120.0 px.

| cluster | whole, px | its letters without marks, px | narrower | code points alone, px (marks on a dotted circle) | whole against per-code-point, mean over the ink | i-matra first | drawn by |
|---|---|---|---|---|---|---|---|
| क्ष | 94.1 | 167.6 | yes | 246.8 (1) | 70.513 | — | Kohinoor Devanagari |
| त्र | 71.5 | 123.7 | yes | 202.9 (1) | 55.621 | — | Kohinoor Devanagari |
| ज्ञ | 88.6 | 183.5 | yes | 262.7 (1) | 66.026 | — | Kohinoor Devanagari |
| श्र | 88.2 | 145.9 | yes | 225.1 (1) | 58.914 | — | Kohinoor Devanagari |
| कि | 130.7 | — (not a conjunct) | n/a | 209.9 (1) | 71.768 | yes, the consonant 35 px right of where it is drawn alone | Kohinoor Devanagari |
| క్ష | 66.4 | 162.1 | yes | 241.3 (1) | 67.183 | — | Kohinoor Telugu |
| త్ర | 97.8 | 175.0 | yes | 254.2 (1) | 55.093 | — | Kohinoor Telugu |
| శ్రీ | 68.4 | 145.6 | yes | 304.0 (2) | 61.053 | — | Kohinoor Telugu |
| కి | 66.4 | — (not a conjunct) | n/a | 145.6 (1) | 59.031 | — | Kohinoor Telugu |
| స్త | 96.2 | 194.0 | yes | 273.2 (1) | 57.080 | — | Kohinoor Telugu |

**Against the pane.** Every figure the same: each width drawn whole, each
conjunct's letters' width, each "narrower", each mean over the ink (to
the pane's one decimal), कि's 35 px and the face for every cluster; the code points'
sums are verifier 2's at `1d339ce` to the tenth, and the dotted circle is
the pane's 120 px. Electron 44.3.0 and the pane's Chrome give these
clusters the same numbers in the Mac's Kohinoor faces.

**What the row would make of it on this machine.** The numeric halves of
"shaped on both" pass in the development app on the Mac: every conjunct
narrower than its letters (8 of 8), every whole frame unlike its
per-code-point frame (10 of 10), कि's consonant 35 px into the whole
drawing, each cluster drawn by an installed face of its own script. The
rest is the eye: this run's contact sheet set beside `complex.png` and
`simple.png`. **The user judged it on 2026-10-22: yes**, the whole-drawn
row has the same shapes as `complex.png`, the conjuncts joined and कि's
i-matra on the left of its consonant. So M22's Mac half passes whole,
numeric and eye; then the Surface, in whichever Indic face it has (an
expectation, as above). The Surface decides.

### The development app on the Surface (Electron 44.3.0, Chrome 152.0.7977.78, Windows NT 10.0), 2026-10-27

**Where.** The user's six calls, in order in one block, in the DevTools
console of `npm run dev` on the Surface, the user's Windows machine and
the floor machine, 2026-10-27, at HEAD `8642f52` with the check at
`1bfdc4d`'s code (no commit since has touched `graphicCheck.ts`,
`graphicMeasure.ts`, `graphicEncodeWorker.ts` or `encodePool.ts`: `git
log`, read 2026-10-27). The text was saved from `console.log` of the
results, `copy()` returning undefined there as it did on the Mac, as
`tests/output/phase0-runs/surface-electron-2026-10-27.txt` (gitignored, so
on the development Mac only). Like the Mac's file it carries each call's
summary lines and nothing else: no notes, no frames, no PNG comparisons.
This is the run CLIPS §6.15's outcome rows are read on. User agent:

    Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) forge/1.0.0 Chrome/152.0.7977.78 Electron/44.3.0 Safari/537.36

The Mac's Electron and Chrome builds exactly, on Windows.

**Conditions.** M1, M2 and M5 each read animation frames 16.60–16.70 ms
apart before and after, the page visible and not focused, none
THROTTLED. The 2×2 `toBlob` floor read p50 16.60, 16.10 and 16.30 ms (p95
31.10, 17.50 and 17.20): the frame cadence again, so **Electron's
main-thread `toBlob` waits on the next animation frame on Windows as on
the Mac**. M1's floor p95 of 31.10 ms is the one wide figure; its frames
read 16.60 and 16.70 ms apart, so it is not THROTTLED by the check's
rule. The Surface's encodes outlast the 16.7 ms cadence at every region
and depth but the box at pool 1 (15.60 ms; below), where the Mac's did only
on the canvas at pool 4 (24.90), so its figures show the encodes themselves
where the Mac's mostly could not. The
page's CSP, recorded by M1 and M2, is the Mac's string word for word,
`src/renderer/index.html:7-8`'s meta (quoted under the Mac's run). The
console also printed Chrome's hint that repeated `getImageData` readbacks
are faster with `willReadFrequently`, raised by `checkParity`'s readbacks
through the check's `pixels` helper
(`src/renderer/src/harness/graphicCheck.ts:421`), which leaves that
attribute off on purpose so its canvases are the kind a bake uses
(`:408-410`): a nit for the harness, not a bar.

#### M1 on the Surface

    await window.__forgeGraphicCheck({ encode: { frames: 120, region: ['canvas', 'box'], pool: [1, 2, 4] } })

The synthetic graphic and its box (908×666) as on the Mac. The box against
the canvas at frame 0: mean 0.000002, max 1, 2 of 604,728 pixels differ
(the Mac: 0.000011, max 17, 1 pixel), so the two routes' frames are still
not bit-identical on Windows, by one level. The size column is the
summary's mean, as the Mac's.

| region | pool | ms/frame p50 | p95 | wall ms/frame | encode p50 | encode p95 | KB a frame, mean | the Mac's ms/frame p50; encode p50 |
|---|---|---|---|---|---|---|---|---|
| canvas 1080×1920 | 1 | 29.00 | 37.30 | 26.73 | 27.80 | 35.80 | 82.8 | 16.70; 16.40 |
| canvas | 2 | 18.80 | 33.40 | 20.55 | 30.30 | 59.00 | 82.8 | 8.30; 12.90 |
| canvas | 4 | 20.77 | 29.90 | 21.52 | 64.60 | 115.40 | 82.8 | 7.60; 24.90 |
| box 908×666 | 1 | 16.70 | 18.80 | 16.79 | 15.60 | 17.70 | 49.1 | 16.70; 16.40 |
| box | 2 | 11.50 | 17.05 | 12.33 | 18.10 | 27.80 | 49.1 | 8.30; 14.60 |
| box | 4 | 11.22 | 16.65 | 11.18 | 32.70 | 59.10 | 49.1 | 4.15; 14.70 |

**Against the Mac.** At pool 1 the box reads the cadence on both machines
(16.70), and the canvas does not on the Surface: 29.00 ms a frame, 1.7
times the Mac's 16.70, its own encode 27.80, about a frame and two thirds.
At pool 4 both regions are 2.7 times the Mac's rate (the canvas 20.77
against 7.60, the box 11.22 against 4.15). The encodes grow with the depth
on the Surface, the box's 15.60, 18.10, 32.70 and the canvas's 27.80,
30.30, 64.60 (2.1 and 2.3 times from pool 1 to 4), where the Mac's box held
14.60–16.40: four encodes in flight contending on the floor machine is the
reading, not measured. On the canvas, pool 4 is slower than pool 2 (20.77
against 18.80 ms a frame, 10.5 %; by the wall 21.52 against 20.55), the
one region where a deeper pool lost. The box's frames are 40.7 % smaller
(49.1 against 82.8 KB; the Mac's 47.3 and 81.1).

**What the row makes of it.** Its bar: "`GRAPHIC_BAKE_REGION` is `'box'`
when the box's p50 encode is at least 20 % under the canvas's on the
Surface". By each frame's own encode, the row's own words, the box is
43.9 % under at pool 1 (15.60 against 27.80), 40.3 % at pool 2 (18.10
against 30.30) and 49.4 % at pool 4 (32.70 against 64.60). By the rate, it
is 42.4 % (16.70 against 29.00), 38.8 % (11.50 against 18.80) and 46.0 %
(11.22 against 20.77). Both readings clear 20 % at every depth, where on
the Mac they cleared it at pool 4 only: here the canvas's encode outlasts
the cadence at every depth and the box's does not at pool 1. **So
`GRAPHIC_BAKE_REGION` is `'box'`.** "`GRAPHIC_POOL_DEPTH` is the depth
fastest on the Surface": at the box, pool 4, 11.22 ms a frame at p50
against 11.50 at pool 2 and 16.70 at pool 1 (by the wall 11.18, 12.33,
16.79). **So `GRAPHIC_POOL_DEPTH` is 4**, by a small margin over pool 2:
2.4 % at p50 (11.22 against 11.50), 2.3 % at p95 (16.65 against 17.05),
9.3 % by the wall (11.18 against 12.33), each run's p95 above the other's
p50. The canvas's pool 4, slower than its pool 2, is recorded, not a
decision: the region is the box, and the canvas's bakes (the store's own,
CLIPS §6.3) go through the workers M2 takes (below). That rests on the
worker route: CLIPS §6.3 names no fallback from it, and if a packaged app's
page refused the worker (not measured, M2 below), the canvas's bakes would
run the pool at 4, the slower depth there on the Surface, and the depth
would be read again for the canvas.

**The whole hold.** "A whole-hold bake ... is allowed once per clip only if
300 frames bake in under 10 s on the Surface at the chosen region and
depth": at the box and pool 4, 300 × 11.22 ms = 3.37 s (by the wall 3.35);
through four workers, measured on the canvas, 300 × 4.80 = 1.44 s. Every
route measured is under 10 s, the slowest the canvas at pool 1, 300 ×
29.00 = 8.70 s. So a whole-hold motion is allowed once per clip. A 60 s
clip's three graphics, 90–270 moving frames, take 1.01–3.03 s at the box
and pool 4 and 0.43–1.30 s on four workers, under the row's 10 s: M1–M2
do not "fall short", and M11 is not run. These are encode rates on CLIPS
§6.15's synthetic frames (one 900×420 panel at 0.85, two lines through
`drawTextOnto`, a 6 px stroke, rising 2 px a frame), drawn in 0.1 ms on
the Mac's harness run, with a recorder for a writer: a template's own
draw cost and `writeTitleFrame`'s IPC and disk come on top, and are phase
1's render check's to measure.

#### M2 on the Surface

    await window.__forgeGraphicCheck({ encode: { frames: 120, workers: [1, 2, 4] } })

| route | depth | ms/frame p50 | p95 | wall ms/frame | encode p50 / p95 | in the worker p50 / p95 | the Mac's ms/frame p50 |
|---|---|---|---|---|---|---|---|
| pool (the baseline) | 4 | 23.35 | 32.07 | 22.50 | 70.70 / 113.90 | — | 7.77 |
| workers | 1 | 20.40 | 29.60 | 20.90 | 19.50 / 29.20 | 19.20 / 28.90 | 8.00 |
| workers | 2 | 7.65 | 13.50 | 8.60 | 15.10 / 26.50 | 14.90 / 26.10 | 4.10 |
| workers | 4 | 4.80 | 6.02 | 5.28 | 19.00 / 25.60 | 18.60 / 24.20 | 2.27 |

82.8 KB a frame on every route. "Encode" as on the Mac: the pool's
`toBlob`, call to blob; the workers' `postMessage` to the reply, with the
worker's own `convertToBlob` beside it.

**The module worker ran under the app's CSP on Windows too**: workers 1, 2
and 4 all report figures, none "not run". So §6.15's M2 question is
answered for `npm run dev` on both machines; a packaged app's page, loaded
from disk (`src/main/index.ts:229`, `loadFile`), is still not measured,
nor a `blob:` worker.

**The baseline, twice.** M2's four-deep pool on the canvas is the same
route as M1's canvas at pool 4 in the call before, and read 23.35 ms a
frame against 20.77 (12.4 % more) and an encode of 70.70 against 64.60;
the Mac's two read 7.77 and 7.60. Against M1's figure instead of M2's, two
and four workers would be 63.2 % and 76.9 % under: the reading below does
not turn on which.

**What the row makes of it.** "Workers are taken only if their p50 beats
the four-deep `toBlob` pool by 20 % or more on both machines". On the
Surface two workers are 67.2 % under the pool (7.65 against 23.35 ms) and
four 79.4 % (4.80 against 23.35); one is 12.6 % under (20.40), not enough
alone. On the Mac, two 47.2 % (4.10 against 7.77) and four 70.8 % (2.27);
one 3.0 % slower (8.00). **So workers are taken**: `encodeFrames` gains its
worker back-end in phase 1 (CLIPS §6.3), and the same-origin module worker
moves from `src/renderer/src/harness/graphicEncodeWorker.ts` beside
`encodePool.ts`, as the row says. Four workers are the fastest on both
machines (4.80 against 7.65 and 20.40 here). The lead is more than the
cadence on the Surface: each worker's own encode reads 14.90–19.20 ms at
p50 where the pool's `toBlob`, four in flight on the main thread, reads
70.70, so the workers escape both the frame cadence and that contention
(a reading). Workers ran on the canvas only; the box through workers is
not measured.

#### M3 on the Surface

    await window.__forgeGraphicCheck({ segments: true })

| word | clusters |
|---|---|
| स्कूल | 2 [स्कू \| ल] |
| क्षत्रिय | 3 [क्ष \| त्रि \| य] |
| स्त्री | 1 |
| తెలుగు | 3 [తె \| లు \| గు] |
| క్ష, స్త్ర | 1 each |
| each §51 cluster | 1 |

Every per-cluster cumulative paint equals the whole word, mean 0.000 and
max 0, on all 15 rows: the Mac's counts and figures exactly.

**What the row makes of it.** "A script enters `CLUSTER_SCRIPTS` only if,
on both machines, the cumulative per-cluster paint's last frame equals the
whole word's ... for every word listed, and the count shows the current
rule (स्कूल two clusters, not three)". Both machines meet it for both
scripts. **So `CLUSTER_SCRIPTS` is `['Devanagari', 'Telugu']`.** Per word
stays the default (D8, CLIPS §16.61); a cluster unit asked of Hindi or
Telugu text comes back in graphemes, never code points.

#### M5 on the Surface

    await window.__forgeGraphicCheck({ blur: { words: 10, px: 8 } })

| | p50 | p95 | the Mac's p50 / p95 |
|---|---|---|---|
| blurred, draw to blob | 55.50 ms | 63.10 ms | 20.30 / 24.20 |
| plain, draw to blob | 26.60 ms | 32.70 ms | 13.00 / 14.40 |
| `blur(8px)` added, frame by frame | 28.60 ms | 38.60 ms | 7.10 / 12.20 |

This call's 2×2 floor read 16.30 ms at p50. The plain frame alone is past
a frame here (26.60), so the added time is not slack under the cadence,
as the Mac's may have been (a reading). The filter adds 4.0 times the
Mac's at p50 and 3.2 times at p95, and the blurred frame takes 2.09 times
the plain one at p50 (55.50 against 26.60).

**What the row makes of it.** "`blur-rise` is offered when a ten-word
blur-rise frame's p95 draw is no more than M1's p50 encode on the
Surface, so blur at most doubles a frame's bake". The added p95 is 38.60
ms. M1's p50 encode at the chosen region and depth, the box at pool 4, is
32.70: it fails by 5.90 ms. It fails against every box depth's encode
(15.60, 18.10), against the workers' (19.00, 18.60 in the worker), and
against every rate; it passes only against the canvas's encode at pool 4,
64.60, the region set aside. So the Mac's two readings of the bar (each
frame's own encode, or the rate) agree on the Surface, and both fail; the
blur more than doubles the plain frame, which is what the row's "at most
doubles" guards. **So `blur-rise` is not offered**: `resolveGraphicStyle`
maps it to `rise` (CLIPS §6.5). The blurred bake through `encodeFrames`
that would have told the two readings apart is not needed.

#### M6 on the Surface

    await window.__forgeGraphicCheck({ parity: true })

| colour management | Indic, frame | Indic, ink | colour, largest difference | the Mac |
|---|---|---|---|---|
| on | mean 0.000, max 0 | 0.000 | 1 level: the accent at 50 % over the page; the accent, page, ink and mid grey squares and the accent at 50 % over nothing 0 | Indic max 0; colour 1, the same square |
| off | mean 0.000, max 1 | 0.000 | 1 level: the same six, the same one square | Indic max 0; colour 0 on all six |

**What the row makes of it.** "Indic through a texture at 0.000 and colour
within 2/255 under one colour setting: that setting is phase 3's." Both
settings pass on both machines. The row does not choose between two that
pass; the tie is broken in CLIPS §6.15's "as measured" note: **colour
management on** (three's defaults, `ColorManagement.enabled` with
`SRGBColorSpace` output), the one setting under which Indic through the
texture is exact, max 0, on both machines (off reads max 1 here), with
colour within 1 level on both. Both are recorded. Phase 3 is not flagged.
The 1 px line, and M6 whole, are phase 3's.

#### M22 on the Surface

    await window.__forgeGraphicCheck({ indic: true })

Installed candidates: Nirmala UI alone, of the twenty the check names
(`FONT_CANDIDATES`, `graphicCheck.ts:371-392`: the Noto pair, the Mac's
eight, Nirmala UI, Mangal, Aparajita, Kokila, Utsaah, Gautami, Vani,
Arial Unicode MS and the two Lohit faces). "Installed" is the check's
rule: a Latin probe drawn in the face differs from the same probe in a
family that does not exist (`graphicCheck.ts:1410-1415`), so a face with
no Latin letters would read absent. A dotted circle is 71.3 px (the Mac's
120.0).

| cluster | whole, px | its letters without marks, px | narrower | code points alone, px (marks on a dotted circle) | whole against per-code-point, mean over the ink | i-matra first | drawn by | the Mac's whole, px |
|---|---|---|---|---|---|---|---|---|
| क्ष | 97.5 | 187.6 | yes | 258.9 (1) | 64.468 | — | Nirmala UI | 94.1 |
| त्र | 75.0 | 142.3 | yes | 213.6 (1) | 50.817 | — | Nirmala UI | 71.5 |
| ज्ञ | 86.3 | 200.4 | yes | 271.7 (1) | 67.669 | — | Nirmala UI | 88.6 |
| श्र | 84.0 | 165.6 | yes | 237.0 (1) | 64.226 | — | Nirmala UI | 88.2 |
| कि | 145.6 | — (not a conjunct) | n/a | 216.9 (1) | 65.778 | yes, the consonant 37 px right of where it is drawn alone | Nirmala UI | 130.7 |
| క్ష | 77.5 | 196.2 | yes | 267.5 (1) | 56.107 | — | Nirmala UI | 66.4 |
| త్ర | 154.7 | 213.5 | yes | 284.8 (1) | 87.767 | — | Nirmala UI | 97.8 |
| శ్రీ | 124.9 | 176.3 | yes | 318.9 (2) | 78.503 | — | Nirmala UI | 68.4 |
| కి | 79.4 | — (not a conjunct) | n/a | 148.8 (1) | 61.993 | — | Nirmala UI | 66.4 |
| స్త | 109.5 | 228.5 | yes | 299.8 (1) | 73.902 | — | Nirmala UI | 96.2 |

**Reading.** Every conjunct is narrower than its letters (8 of 8, drawn
whole at 39.5–72.5 % of their width), every whole frame differs from its
per-code-point frame (10 of 10, means 50.817–87.767 over the ink), कि's
consonant sits 37 px into the whole drawing (the Mac's 35), and each
cluster is drawn pixel for pixel by Nirmala UI, one face for both scripts.
That Nirmala UI ships with Windows is known, not measured here. This also
answers what the libass run above left to this call: of the Telugu faces
the check names, it finds Nirmala UI alone installed on the Surface, by
its Latin-probe rule (Gautami and Vani read absent by it); a face outside
the list is not seen by it, and which face libass picked is still not
known.

**The eye.** Asked in the chat on 2026-10-27 whether, on the
whole-drawn row, कि's i-matra sits on the left of its consonant (a pass)
or on the right (a fail), and whether the conjuncts are one joined shape
or two letters with a slanted stroke under the first, the user answered
"yes for the first one": कि's i-matra on the left. The conjuncts were not
separately described by eye on the Surface; their joining there rests on
the numeric half above.

**What the row makes of it.** "**Shaped on both** (every cluster's frames
differ, every conjunct narrower, the eye agrees with the libass complex
sheet)", the eye's bar turned round on the Surface, whose own
`complex.png` is unshaped (the libass run above), so the shapes to match
are the Mac's (CLIPS §6.15's "Your runs"): the Surface's numeric halves
pass, its eye passed कि, and the Mac's half passed whole on 2026-10-22. **So the canvas painter shapes
Hindi and Telugu on both machines**: "text has to be canvas 2D" holds and
phase 1 starts; §6.20's fonts still land before phase 1's Indic check
(CLIPS §16.63), so both machines draw Noto rather than Kohinoor and
Nirmala UI. No font cause was found, so the fonts stay in phase 1 (CLIPS
§6.19). It also settles what the libass run left resting on this call:
the canvas bake, the route CLIPS §16.66 (a) chose for Hindi and Telugu
captions, shapes on the Surface.

### What the verifiers found in the measuring code, and what the fix phase changed

The numbers above are read through these changes. Verifier 1 read the
code against the plan in the sandbox; verifier 2 ran every option live on
the harness page at `1d339ce`, in the same pane and browser as the harness
run, with in-page probes wherever a number looked wrong.

**Per frame, not the gap between writes.** As first built, M1's and M2's
"ms per frame at p50 and p95" was the gap between consecutive in-order
writes. A pool deeper than one writes the frames whose encodes finished
together back to back, so the p50 read the main thread's cost and the p95
about a whole encode. Verifier 1's simulation, 30 ms parallel encodes and
2 ms of main thread over 120 frames:

| depth | ms/frame (wall) | gap p50 | gap p95 | windowed p50 |
|---|---|---|---|---|
| 1 | 33.29 | 33.30 | — | 33.30 |
| 2 | 16.65 | 2.40 | 31.45 | 16.67 |
| 4 | 8.31 | 2.06 | 27.16 | 8.32 |

Live (verifier 2, 24 frames): the canvas at pool 4, 7.61 ms a frame by the
wall with gaps of 3.10 at p50 and 19.20 at p95; at pool 2, 8.49 with 3.10
and 14.60. The fix: `perFrameMs(writtenAt, depth)` in `graphicMeasure.ts`,
at every frame the span of `depth` consecutive writes over `depth` (for
workers, over the worker count), is `msPerFrame`; the wall figure is
`wallMsPerFrame`; the raw gaps stay as `gapMs`. Each pool run gains
`encodeMs`, each frame's `toBlob` from its call to its blob, timed on the
pool's own canvases through `encodeFrames`' seam `setPoolCanvases`, put
back after every run (`encodeFrames` itself unchanged); a worker run gains
`encodeMs` (`postMessage` to the reply) and `workerEncodeMs`, the worker's
own `convertToBlob`, which it already posted and the check had thrown
away.

**The pool follows the frame cadence.** Verifier 2: the same check in the
same page gave 16.33 ms a frame at pool 1 (gaps 16.70 and 17.60), and once
the pane was throttled to about one animation frame a second, 882.06
(gaps 1,006.90 and 1,015.00), with pool 4 at 377.19. M2 throttled: the
pool 627.40 ms a frame against one worker's 9.08, which would have made
workers look about 70 times faster. Its probe: a sequential `toBlob` took
16.6 ms at p50 on a 2×2 canvas and 16.5–16.7 on 1080×1920, with or
without a draw between calls or `blob.arrayBuffer()`, the animation frames
16.7 ms apart; throttled, the 2×2 took 1,000.4. The fix: each timing result
carries its conditions (the visibility, the focus and the median
animation-frame gap, before and after, and a 2×2 canvas's `toBlob` as the
scheduling's floor), and a run whose page was not visible, or whose frames
came more than 25 ms apart (the fix phase's line, a proposal), says
THROTTLED in its summary and its notes. The file's header asks for the
window visible and untouched.

**M5 timed a CPU canvas.** As first built, M5 read one pixel back every
frame to force rasterisation; after two readbacks Chrome moves a canvas to
the CPU, where verifier 2 measured blur at 140.10 ms a frame p50 and
146.20 p95 (plain 0.40 and 0.50), against about 8 ms added on a canvas
read only by `toBlob`. The fix: each frame drawn and encoded by `toBlob`,
plain and blurred in turn after three warm-up pairs, the timed canvas never
read back; `addedMs` (blurred minus plain, frame by frame) is what the bar
reads at p95; the ink check and the shown frame decode the last PNG on a
canvas of their own. The built harness bundle holds no one-pixel
`getImageData`.

**कि's i-matra, by where the consonant sits.** As first built,
`matraFirst` compared the whole drawing's left edge with the lone
consonant's; a shaped pre-base i-matra starts at the pen just as the
consonant alone does, so a correctly shaped कि read "not first", 96
against 96 both ways (verifier 2), and could not tell shaped from
unshaped. The fix: `preBaseLead` finds the consonant inside the whole
drawing by the horizontal shift of least summed alpha difference over the
consonant's ink (`bestShift`), and calls the matra first past 2 px
(`PRE_BASE_LEAD_PX`, a proposal); the row records the shift.

**The dotted circle.** A lone mark measured alone carries HarfBuzz's
dotted circle, about 79 px for a virama at 120 px, so the sum of the code
points' widths made any conjunct "narrower", shaped or not. Verifier 2's
sums at `1d339ce`: क्ष 246.8, त्र 202.9, ज्ञ 262.7, श्र 225.1, कि 209.9,
క్ష 241.3, త్ర 254.2, శ్రీ 304.0, కి 145.6, స్త 273.2 px, against
widths of 66.4–130.7 drawn whole; क्ष's letters without the virama are
167.6. The fix: `narrower` is measured against the letters without their
marks (`baseWidth`), for a conjunct only, null otherwise; the old sum stays
beside it with the mark count and `dottedCircleWidth`. `differs` keeps the
plan's per-code-point frame, because the plan's mutation (an `Array.from`
split in the painter) needs that frame; its caveat is in the row's type
and the note. Not adopted: a split frame carried on a no-break space,
since a pre-base matra reorders before it. (2026-11-14, `4450e3d`: the
reading is now per conjunct, `describeConjuncts`, and శ్రీ's figure is its
conjunct's without the vowel sign; this section's T4 subsection, "Phase
2, lane T4".)

**The CSP.** The harness page has none, so its M2 cannot answer the app's
worker question. The result now records the page's CSP meta (null there),
and the note says only `npm run dev`'s renderer answers it.

**Smaller.** Kept frames carry their run's label (a workers-only call
shows "M2 canvas baseline pool 4" and adds the workers' own last frame);
the box-against-canvas line prints its differing pixels, 1 by 17 levels
(verifier 2 and the harness run alike), so the box's frame 0 and the
canvas's, cropped to the box, are not bit-identical in the browser, and
phase 1's `framemd5`-equal bar between the two routes may not hold for a
graphic drawn by the real painter (verifier 2's nit, as the fix phase
recorded it: "may not hold"); `graphic.int`'s fake `Bakers.graphic` fills
flat grey with no anti-aliased text (CLIPS §6.11), so its bar is untested
by this; a click on a contact-sheet figure opens it at its natural size;
and `tests/renderer/graphicCheckDevOnly.test.ts` holds the
development-only install (exactly one `if (import.meta.env.DEV) {` block,
every `harness/` specifier in `main.tsx` a dynamic `import(` inside it).

Verifier 1 also found every name, option key, result field, notice title,
environment variable and file the plan sets out present as written;
`encodeFrames` with §6.3's signature and `captionBake.ts` untouched; no
`docs/`, `src/main` or `node:path` change; and the production bundle free
of the check. Its item outside the code, to push and read `graphic.int`
on windows-latest, is the reading above.

### The mutations

What each record says of its anchors and restores: the M4 lane counted
its anchor at one match (`grep -cF`) and restored the file byte for byte
(`cmp`); the reference lane says the same of three of its four (not of the
range widened to the danda); the fix phase counted each of its five
anchors at one match and restored each file byte for byte from a copy.
The harness lane's record says neither for its eighteen vitest mutations
(P1–P9, G1–G8 and G7b; its build guard was restored with `cmp`), and
verifier 1 found every file restored clean. Verifier 1 re-ran the lanes'
23 mutations and the build guard, and each failed as quoted. The fix
phase's five came after verifier 1 and were run once, by the fixer.

- **M4** (`oldestFfmpeg`): presence read from the exit code
  (`present: r.status === 0`): "the control "nosuchfilter" read as present
  … expected true to be false".
- **The pool** (`encodePool.test`, fakes whose later frames encode
  first): writes not waiting on the one before, "expected [ 3, 2, 1, +0,
  7, 6, 5, 4, 9 ] to deeply equal [ +0, 1, 2, … 9 ]"; the reclaim dropped,
  "drawn on a canvas still encoding"; the clear dropped, "drawn over the
  previous frame"; each encode awaited before the next draw, "expected 1 to
  be 4" (in flight); the check before a write dropped, "[ +0, 1, 2, 3, 4 ]
  … [ +0, 1, 2 ]"; the last check dropped, "expected 'seq/2' to be null";
  the depth unclamped, "a length of 2 but got 8"; the job's catch dropped,
  an unhandled rejection (vitest exit 1 with the four tests passing); a
  write past a failed frame, "promise resolved "null" instead of
  rejecting".
- **The arithmetic** (`graphicMeasure.test`): three channels, not four,
  "expected +0 to be 1"; the box ignored, "expected 16 to be 4"; the ink
  box exclusive (width 3 for 4); the percentile unsorted, "expected 11 to
  be 10"; sorting the caller's array, "expected 1 to be 20"; the alpha
  threshold ignored; the synthetic box from frame 0 alone, "2 frames,
  frame 1: expected false to be true"; its top row dropped; an odd top
  edge that still contains the panel, "{"x":86,"y":1095,"width":908,
  "height":429}: expected false to be true".
- **The reference** (`graphic.int`): cluster 3's Dialogue dropped,
  "complex: runs of frames showing an event … expected 9 to be 10"; the
  simple sheet tiled from complex's frames, "expected { mean:
  1.944008916323731, … } to deeply equal { mean: +0, pixels: +0 }". On a
  runner where the levels are equal, as windows-latest is, that second
  assertion holds trivially.
- **M21's forms** (`asrHindi.test`): the Devanagari range dropped, "२५:
  expected null to be 'devanagari-digits'"; the range widened to the
  danda, ""।": expected 'devanagari-digits' to be null".
- **The DEV install**: `DEV || true` and `npm run build`:
  `out/renderer/assets` gained `graphicCheck-*.js` (holding
  `__forgeGraphicCheck`) and `graphicEncodeWorker-*.js` (holding
  `convertToBlob`); as written, no file in `out/` holds either.
- **The fix phase**: `perFrameMs` with a window of 1, "depth 2: windowed
  p50 against 15 ms a frame: expected +0 to be close to 15"; the window
  not divided by its depth, "window 0: expected 30 to be close to 7.5";
  the edge comparison put back in `preBaseLead`, "expected { shift: 6,
  error: +0, first: false } to deeply equal { …, first: true }"; a static
  import of `harness/graphicCheck` in `main.tsx`, "'./harness/graphicCheck'
  at offset 295 is outside the DEV block (854-953)"; the guard widened to
  `DEV || true`, "one DEV guard, exactly as written: expected [] to have a
  length of 1 but got +0".

### The suites at `1bfdc4d`

The fix phase, output to a file and `$?` checked: `npm test` exit 0, 307
files passed and 5 skipped (312), 4,194 tests passed and 63 skipped
(4,257), 233.51 s; `npm run typecheck` exit 0. Verifier 1 at `1d339ce`:
306 and 5 (311), 4,189 and 63 (4,252), 217.63 s. CI run 39715478059:
success on both runners. A race and a flake, both met while building and
neither a fault in this code: the integration suites share
`tests/output/<name>`, so two lanes' full runs in one tree failed each
other (reframe.int's media deleted mid-run; spine2Render.int,
evalPipeline.int, salient.int, sidecarClient.test and sidecarMedia.int
besides), green once run alone after 90 s waits; and
`tests/sidecarClient.test.ts:314` ("idle() waits for the work in flight…",
a 350 ms sleep) failed once in the M4 lane's first full run, before the
parallel lanes began, and passed alone and on the rerun.

### M9 in node, 2026-10-27

Phase 1's first measurement, from lane A's motion module (`CLIPS.md`
§6.13 and its Built note): `f38f971` (2026-10-27), then `862cf1b` and
`ae6167c` (2026-10-28), pushed with the rest of lane A in one push
ending at `716d6a7` (2026-10-28 02:20 America/New_York), whose CI run
40643529526 passed on both runners (`macos-14` in 10.9 min,
`windows-latest` in 9.9 min, 2026-10-28 UTC; every annotation a notice).
The figures are
`f38f971`'s, printed by the test as one stderr line and read again by
this record's re-run at `716d6a7` (`npx vitest run
tests/graphicMotion.test.ts`, 28 cases passed, vitest exit 0, darwin,
node v24.18.1), which gave every figure in the table to the digit; the
RK4 figures and the semi-implicit readings at ω = 5, 6 and 8 are
critics', named below, each read again by the re-run for this record's
correction (node v24.18.1, `motion.ts` bundled by esbuild at `e186690`,
whose code is `716d6a7`'s).

The case (`tests/graphicMotion.test.ts:257-307`) compares
`spring(t, p, from, to, v0)`'s closed form, on each frame over 3 s,
against semi-implicit Euler with 1,000 substeps a frame
(`largestDifference`, `:502-517`), as a fraction of the travel:

| fps | ω = 4, the largest over ζ = 1 (0 to 1 at rest), ζ = 0.5 (0 to 1, v0 = 1) and ζ = 2 (20 to 120, v0 = −50); bar 1e-4 | ω = 10, ζ = 0.5, 0 to 1 at rest; not held to 1e-4 | 1,000 substeps against 2,000 at ω = 10 |
|---|---|---|---|
| 24 | 5.19e-5 | 1.69e-4 | 2.0001 |
| 25 | 4.98e-5 | 1.61e-4 | 2.0001 |
| 30 | 4.14e-5 | 1.36e-4 | 2.0001 |
| 60 | 2.07e-5 | 6.79e-5 | 2.0000 |

The difference at ω = 10 is the reference's, not the closed form's: the
reference is first order, its error in proportion to ω·dt, and doubling
its substeps halves it (the test asserts the ratio between 1.9 and 2.1).
A critic's independent RK4 integration (200 substeps a frame) put the
closed form within 1.2e-13 of it at ω = 10, ζ = 0.5, 24 fps (1.21e-13
when repeated, from rest over 3 s); and read the semi-implicit reference
at 24 fps from rest, ζ = 0.5, at 8.46e-5 (ω = 5), 1.01e-4 (ω = 6) and
1.69e-4 (ω = 10), and ζ = 1 at 1.02e-4 (ω = 8). Over ζ from 0.2 to 3 and
ω from 10 to 30 at the four rates, from rest, the largest RK4 difference
is 2.24e-11, at ζ = 0.2, ω = 30, 24 fps (1.88e-11 there at 25 fps), the
same over 1, 2 and 3 s: a critic of this record's reading, and the
re-run's at steps of 0.1 in ζ and 1 rad/s in ω. So
the M9 row's "a larger difference means the closed form is wrong, not
the tolerance" holds only up to about ω = 5 at 24 fps with that
reference; `CLIPS.md` §6.15's row was corrected, and the bar is asserted
at ω = 4. The closed form's cost: 47-55 ns a call (`f38f971`'s runs on the
Mac); a timing, so each run reads its own (47.1 and 49.0 ns in this
record's two re-runs).

What the case catches (`f38f971`'s mutations): the under-damped sine
term's sign flipped ("under at 24 fps: expected 0.2728488599645891 to be
less than 0.0001"), ζ = 1 through the under-damped formula (NaN), and the
over-damped c1 taken from the wrong root ("over at 24 fps: expected
0.755231685510147 to be less than 0.0001"). The under-damped case's v0 is
1 because at v0 = 2 the sine term's weight, v0 + ζω(from − to), is zero,
and the sign mutation then passed the bar and failed only the halving.

### The stroke's flattening, 2026-10-28

From lane A's stroke primitive (`CLIPS.md` §6.3, "The stroke primitive",
and its Built note): `69d2d6e`, then `2074f08`, both 2026-10-28, in the
same push. `flattenPath` halves each cubic by de Casteljau until both
control points lie within the tolerance of the chord. At
`STROKE_TOLERANCE` = 0.25 frame px (proposal; M8 sets it), a four-cubic
circle (κ = 4/3 (√2 − 1)) centred at (540, 960), its flattened length
against 2πr, from the test's first "graphicStroke:" line (re-run at
`716d6a7`: `npx vitest run tests/graphicStroke.test.ts`, 20 cases passed,
vitest exit 0, node v24.18.1) and, where marked, a critic's run:

| r | flattened length against 2πr | pieces |
|---|---|---|
| 20 | −0.1468 % | 32 |
| 30 | −0.1468 % | 32 |
| 38 (a critic's) | −0.1139 % | 40 |
| 39 (a critic's) | −0.0831 % | 48 |
| 40 | −0.0541 % | 56 |
| 45 (a critic's), 50, 100 | −0.0262 % | 64 |
| 200, 400, 540 | +0.0040 % | 128 |

The +0.0040 % at 128 pieces is the Bézier circle itself, a little longer
than 2πr. The quadratic `M100 800 Q540 100 980 800` reads −0.0044 %
against its closed form over 62 pieces. The test's second line samples
two cubics at 10,001 values of t each: `M100 1500 C300 900 700 1300 900
600` lies at most 0.178 px from its polyline over 55 pieces, and `M0 0
C540 0 540 960 1080 960` 0.176 px over 56, both within the 0.25.

The error steps with the piece count, so §6.3's 0.05 % holds from about
r = 41 at 0.25 px and not below; the test asserts it from r = 50 up and
prints r = 20, 30 and 40 (`tests/graphicStroke.test.ts:166-187`). M8's
bar, 0.1 %, holds from about r = 39 on these figures (they are against
2πr; M8 reads `getTotalLength()`). A four-cubic circle path under r = 40
is where our flattening is furthest from the curve (−0.1468 % at r = 20
and 30); whether M8's paths include one is open, the user's (a critic's
proposal, left to the plan's owner by `2074f08`; `CLIPS.md` §6.3's
Built note): on these figures one at r = 20 or 30 reads outside M8's
0.1 % at 0.25 px, so including it would move `STROKE_TOLERANCE` finer.
What the case caught: `STROKE_TOLERANCE` 0.5
("r = 50: expected 0.0014682246459258863 to be less than or equal to
0.0005"), the flatness test at twice the tolerance (the same, and the
cubics' "0.36872718668771864 to be less than or equal to 0.25"), and
`push` without its duplicate check ("r = 20, point 33: expected
125.47920359313349 to be greater than 125.47920359313349"), each of which
passed `69d2d6e`'s 17 cases and fails `2074f08`'s 20.

### The Noto fonts, 2026-10-29

For `CLIPS.md` §6.20's D10 half (its second Built note), committed by
`6bc8b07` (2026-10-29) and pushed 2026-10-30 in the push ending at
`ae3e48f`. Fetched 2026-10-29 by the orchestrator, through the sandbox
proxy, from the Noto project's own GitHub releases; nothing was fetched by
the commit, which read the four sha256 again (`shasum -a 256`) and found
them equal. The **hinted** build was taken (each zip also holds `full/`
and `unhinted/`): it is the build Tor Browser bundles, and the Telugu file
is byte for byte the plan's 235,176 B reference read off this Mac on
2026-10-21; the Devanagari reference there, 244,284 B, was v2.006, and
v2.007's hinted Regular is 243,520 B. Both files say "Copyright 2022 The
Noto Project Authors" in their name tables and are TrueType with 17
tables each. Neither OFL text holds a CR, so `.gitattributes`'
`text=auto eol=lf` leaves their bytes as fetched; `*.ttf` is binary there.

| file in `assets/fonts/` | release, asset (size, sha256) | the file taken (size, sha256) |
|---|---|---|
| `NotoSansDevanagari-Regular.ttf` | notofonts/devanagari `NotoSansDevanagari-v2.007`, `NotoSansDevanagari-v2.007.zip` (18,449,254 B, `820c7da45b1e63562cb41c0a8cac5d9a4202312043a3a040ed1325857ef469b1`) | `NotoSansDevanagari/hinted/ttf/NotoSansDevanagari-Regular.ttf` (243,520 B, `4e3c66638958c3e2ab5d37f47a8deb89fffeb7be9985c665a519bbc7ba762313`) |
| `OFL-NotoSansDevanagari.txt` | the same zip's root `OFL.txt` | 4,386 B, `a216f6f8d85c7228093e0ee5e258d9d377e6671f68acb4db1930b29583d0f331` |
| `NotoSansTelugu-Regular.ttf` | notofonts/telugu `NotoSansTelugu-v2.005`, `NotoSansTelugu-v2.005.zip` (34,749,676 B, `3553e00ca341dc06f4a143c604dd93a1342553169b5a06dc8b0ff50ab6eba0a2`) | `NotoSansTelugu/hinted/ttf/NotoSansTelugu-Regular.ttf` (235,176 B, `b274780b69d1d23fe84b55e809a152cb2ac5306d33864b1f87622f6971871aae`) |
| `OFL-NotoSansTelugu.txt` | the same zip's root `OFL.txt` | 4,382 B, `481c72a8f1b4f645a7e6b10326be41b2da2c15cb470ff48a07fab773eed00102` |

`.gitignore:41-47` lets exactly these four through (`/assets/*`,
`!/assets/fonts/`, `/assets/fonts/*` and four negations): at `ae3e48f`
`git ls-files -s assets` lists the four at mode 100644 and nothing else,
and `git check-ignore -v assets/fonts/Anton-Regular.ttf` answers
`.gitignore:43:/assets/fonts/*`, so the library's 88 other fonts stay
untracked. Checked before the commit, since git cannot track a path
beyond a symbolic link: the Surface's checkout (the user, 2026-10-29,
PowerShell `cmd /c dir /a`) had no `assets` entry at all, neither `<DIR>`
nor `<SYMLINKD>` nor `<JUNCTION>`, `core.symlinks` false, its catalogue
scanning the packs under `userData`; this Mac's `assets` is a real
directory (82M by `du -sh`). The catalogue lists the two faces from
`fontsDir()`'s folder wherever it scans (`CATALOG_VERSION` 3), and on a
CI runner `assets/` holds these four files and nothing else, so a CI-built
installer now ships `assets/fonts` where it shipped no `assets` folder,
and CI's library warning tests `assets/sfxx` instead of a non-empty
`assets/` (`.github/workflows/ci.yml:386-393`).
*(2026-12-24: `CATALOG_VERSION` is 4, and `assets/` also holds the app's own
78 props in git, `16eaaf8`; `docs/ASSETS.md`.)*

### libass and the fontsdir on the Mac, 2026-10-29

The plan's reading was that committing the faces into libass's `fontsdir`
would have CI's libass, and the Mac's, draw Hindi and Telugu in them, a
face for each script on both machines. **Measured otherwise on the Mac**
(`6bc8b07`'s probe, then `ae3e48f`'s frames, both 2026-10-29, the bundled
darwin-arm64 ffmpeg):

- **The frames.** `tests/integration/captions.int.test.ts`'s Indic case
  (its `.ass` in Anton at 149, `fontsdir=assets/fonts`, `shaping=complex`
  against `simple` and the app's plan) run twice with a temporary line
  dumping its three framemd5 lists, once as committed and once with
  `NotoSansDevanagari-Regular.ttf` and `NotoSansTelugu-Regular.ttf` moved
  out of `assets/fonts` (md5 `53ef84da2e0f1a7b49fffe7485395722` and
  `59d7cc5d87dc3d84824818bbe79417a8` before and after the move back, `git
  status` clean under `assets`, the test file restored and `cmp` equal):
  **0 of 54 Devanagari and 0 of 54 Telugu frames change**, in the complex,
  the simple and the app's renders alike, and none of the other twelve;
  complex against simple differs on 54 and 54 both times. `graphic.int`'s
  `complex.png`, `simple.png` and README from the run after the files
  went in are byte-identical (`cmp`) to the 2026-10-28 run's from before.
- **Why.** At `-loglevel debug` on a two-line `.ass` in Anton,
  `ass=…:fontsdir=assets/fonts:shaping=complex`, libass logs "Loading font
  file 'assets/fonts/NotoSansDevanagari-Regular.ttf'" and the Telugu one,
  then "Using font provider coretext", then "fontselect: (Anton, 400, 0)
  -> /System/Library/Fonts/Kohinoor.ttc, -1, KohinoorDevanagari-Regular"
  and "-> /System/Library/Fonts/KohinoorTelugu.ttc, -1,
  KohinoorTelugu-Regular". libass loads the fontsdir's files, but the
  fallback for a letter the named face lacks is the CoreText provider's,
  which never offers the fontsdir's memory fonts. It also logs "Error
  opening memory font 'OFL-NotoSansTelugu.txt'" and the Devanagari one,
  harmless: libass tries every file in the folder.
- **The fontsdir does serve a face a style names.** One Dialogue "क्ष కి"
  at 149 on 1080×360, styled "Noto Sans Devanagari", "Noto Sans Telugu"
  or "Anton", each with `fontsdir=assets/fonts` and with an empty folder:
  without the fontsdir the Noto-named frame equals the Anton-named one (0
  px past 40 levels; neither face is installed on this Mac); with it the
  Devanagari-named frame differs from the no-fontsdir one in 4,721 px and
  from the Telugu-named one in 4,743 (ink above 128: 2,832 px against
  3,586 for the system fallback).
  Changed 2026-12-03 (section 66): it serves a face only under a name the
  file itself holds (its family, a TrueType full name, a CFF PostScript
  name), not under the catalogue's name unless the file holds that too;
  14 of the library's 83 families are not found by theirs.

So the §51 clusters the Mac shapes, here and on macos-14, are shaped in
Kohinoor, and `captions.int:212` and its darwin message (`:280`) now say
so. The Indic case publishes its reading through `ciNotice` (`:274`,
"captions.int: Hindi and Telugu on libass": the platform, SAME or DIFFER
with the frame counts, which Noto faces the fontsdir holds); on this Mac
with `GITHUB_ACTIONS=1` it reads "darwin: complex and simple DIFFER (on 54
Devanagari and 54 Telugu frames of 54 each); in the fontsdir:
NotoSansDevanagari-Regular.ttf, NotoSansTelugu-Regular.ttf", and with the
files moved out "… in the fontsdir: no Noto face". **Not measured: which
face the Windows build falls back to**, and whether its fallback reaches
the fontsdir at all; the notice says SAME or DIFFER, not which face, and
the Surface's reading is the user's. It decides nothing for the captions:
under `CLIPS.md` §16.66 (a) a Hindi or Telugu track is the canvas bake's
on both platforms (`captionRoute`, `f77fd29`), and libass meets one only
as a failed or empty bake's fallback. What it does change is the plan's
account of CI: committing the faces made CI's libass able to draw a face a
style names, not its Indic fallback.

### `document.fonts.check`, 2026-10-29

For the preview's readiness check in `src/renderer/src/textCanvas.ts`
(`CLIPS.md` §6.20, "The canvas route"; `8932535`, then `00b42b4` after a
critic measured this): what `document.fonts.check` answers for a family
no `FontFace` names. `8932535` left it unmeasured (Electron cannot start
in the sandbox) and reasoned that the check "counted the Noto faces
exactly as it already counted the clip's face". Measured by the critic
and again for `00b42b4`, in the Browser pane's Chromium 152 (UA
Chrome/152.0.7977.167, Claude/4.29.0) on https://example.com:

| call | answer |
|---|---|
| `document.fonts.check('16px "Noto Sans Devanagari"')`, nothing registered | `true` |
| `document.fonts.check('16px "Zzq Not A Font 123"')` | `true` |
| a `FontFace` added to `document.fonts` and not loaded (`document.fonts.size` 1) | `false` |

`check` is true for any family no `FontFace` names, and `ensureFont`
registers a face only after `face.load()` resolves
(`src/renderer/src/catalog.ts:192-195`), so before a Noto face lands
nothing names it, `check` said ready, `8932535`'s `waiting` was empty and
the preview canvas was cached with the system's letters; the text-clip
effect's later repaint met the same signature and got the stale canvas
back. The same was true of Anton before `8932535`. So readiness is the
catalogue's: `faceSettled(family)` (`catalog.ts:72-76`; true when
`SYSTEM_FONT_FAMILIES`, `loadedFonts` or `failedFonts` has it) decides,
and `textCanvas.ts:125`'s `waiting` is every face of `facesFor` not
settled, each warmed and the canvas left uncached; `check` adds nothing
over it (true for every unnamed family, true for a loaded registered one),
so it is not asked. `tests/renderer/indicFontSites.test.ts`'s stand-in
document answers `check` true for every family, as Chromium does, and
readiness is set through `loadedFonts` and `failedFonts`. **Electron's
own Chromium is unmeasured**: the Browser pane's is Chromium 152 of the
same major as Electron 44's (`.167` against the app's `.78`, item 5), but
a reading in the development app on the Mac, outside the sandbox, is the
user's.

### Canvas 2D under the painter, 2026-10-31

For `CLIPS.md` §6.3's lane B (§6.19) and its three Built notes:
`4b68c45` (the draw list, 2026-10-30), `a82cd43` and `d822c56` (painter
A, 2026-10-30/31), `4196d43` and `0c8911f` (the frames and the targets,
2026-10-31), pushed as `0c8911f`. Two kinds of reading. What Chromium's
canvas does was measured by `d822c56`'s fixer in the Browser pane's
Chrome 152, as script on https://example.com since the sandbox cannot
bind a port (`paint.ts:209-218`'s comment dates the probe 2026-10-30, the
date its brief carried; git dates the commit 2026-10-31). What the draw
list and the frames compute was measured in node v24.18.1 on the Mac by
the tests themselves, from the commits' messages.

**Chrome 152's canvas**, each read before the guard it led to was written:

| call | what happens | the guard (`src/shared/graphics/paint.ts`) |
|---|---|---|
| `ellipse(50, 50, -10, -5, …)`, and `arc` with r = −10 | throws `IndexSizeError` ("The major-axis radius provided (-10) is negative"); a radius of 0 does not throw | a circle or ring in a box of negative size draws nothing, `:230`, `:236`, rather than failing the whole frame's paint |
| `roundRect` with a negative radius | throws `RangeError`; a negative width or height draws mirrored, no throw; `rect` takes a negative extent | `Math.max(0, radius)` at `:227`, whose reason was unstated before |
| `drawImage` of a canvas with any 0 side | throws `InvalidStateError` | `paintDim` inks nothing on a list without a size, `:358` (its default layer would be a 0×0 canvas); a 0×0 bitmap is skipped, `:294` |
| `globalAlpha *= 0.5` inside `save`/`restore` | composes with the alpha in force, and `restore` brings the outer value back (this row's reading is in the fixer's report to the orchestrator; `d822c56`'s message lists only the three rows above) | the painter multiplies into `globalAlpha` (`:365`, `:373`), and `render/textPaint.ts`'s three inner sites do too (`:454`, `:592`, `:640`), so an item's opacity reaches the style's box bar: before, a one-word item at 0.5 in `highlight-bar` filled its bar at 1 and its glyphs at 0.5 |

Not probed in a browser: that `shadowBlur`, `shadowOffsetX` and
`shadowOffsetY` are not affected by the current transformation matrix.
The bounds take the HTML specification's word for it (`items.ts`,
`textStyle.ts:689-698`), and the figure below is the bounds function's
own, in node.

**In node (v24.18.1, the Mac)**, from the tests:

- `Intl.Segmenter` at `'grapheme'`, the counts the units case prints:
  स्कूल 2 clusters (5 code points), में 1 (3), क्षत्रिय 3 (8), बच्चे 2 (5),
  తెలుగు 3 (6), భాష 2 (3), మధురం 3 (5); M3's counts for स्कूल, क्षत्रिय and
  తెలుగు (item 10 above) hold. 'क्‍ष' with a ZWJ is one cluster of 4 code
  points; 'क्‌ष' with a ZWNJ is two ('क्‌', 'ष'), which is how the glyphs
  render (the virama shown), so D8's "never below a cluster" holds under
  it; 'క్ష' three code points one cluster; 'స్త్రీ' six one; a ZWJ family
  emoji one.
- **A line of mixed faces**, under a per-face measure (Montserrat 0.7 em
  a grapheme, the Noto faces 0.5) over 'Price दाम ధర' at 100 px: placed by
  prefix widths in the line's Indic face, 'Price' ended at 350 in
  Montserrat while 'दाम' started at the Noto width of 'Price ', 300, a
  50 px overlap (a critic read 20 at 40 px, the same defect; node's fake
  measure, the same width in any font, could not show it); placed by the
  running sum of each word in its own face, 'दाम' starts at 400 and the
  line ends at 650 (`items.ts:316`, `:328`; `4b68c45`).
- **The shadow's space.** A 200×50 shape with blur 10, dy 4 at scale 0.5:
  the old `itemBounds` put its bottom at 148 (the shadow-widened rect
  scaled with the item); with the device-space reach added after the
  transform it is 137.5 + 15 + 4 = 156.5 (`4b68c45`). hero's reach at 42
  px, base face only: `device.left` = 1.5 × 0.16 × 42, the base being
  0.42 of the size under `softShadow(0.5)`; a critic's 0.24 × 100 forgot
  the base's own `sizeScale`.
- **The frames** (`frame.ts`): `Math.ceil(0 − 1e-6)` is −0, hence
  `beatFrame`'s `max(0, …)`; 1.5 × 30 − 1e-6 = 44.999999, ceil 45, so a
  beat at 1.0 s at 30 fps gives 46 moving frames; round(0.3 × 24) = 7,
  round(0.3 × 25) = 8, round(0.3 × 60) = 18 frames of exit; 30 + 1 + 180
  = 211 for the glowing screen card at 30 fps. Before `0c8911f`:
  `beatFrame(1, Infinity)` was `Infinity`, and `graphicExitKeys(NaN, 30)`
  gave two keys at frame NaN with ease `'smooth'` (`Math.max(0, NaN)` is
  NaN; JSON prints them null). The open allowance window (`CLIPS.md`
  §6.3's beat-frame bullet, the user's): a beat 2e-6 of a frame after
  frame 31 names 32 at 24, 25, 30 and 60 fps while `progress` already
  reads 1 on 31, all four; printed by the test, pinned by nothing, no
  allowance changed.
- **The targets** (`targets.ts`), before `0c8911f`: a footage clip on a
  hidden track, and one whose `trackId` the project does not carry, each
  gave the subject {108, 192, 216×384} on the `spec.subject` route while
  the export draws no such clip; now null. A 1920×1080 project holding
  the 1080×1920 file, drawn at 1080×1920: a 0.1/0.2 box maps to x 108 on
  both routes through `size`, and would land at x 403 through the
  project's own canvas; the union route there reads {108, 192, 216, 576}.
- **The eligible styles** (`GRAPHIC_TEXT_STYLES`, 23, node 24): exactly
  `highlight-bar` and `subtitle-block` carry a `box`, on the base face,
  and none carries a `split` (`glitch` and `glitch-red` re-case). Before
  the `finally` in `paintItem`, a rect then a stroke whose `d` holds an
  arc left 3 saves and 1 restore on the context.

### The worker encoder and measureText, 2026-11-01

For `CLIPS.md` §6.3's lane C, its first piece: `b610c91` (`graphicCanvas.ts`,
`encodeFrames`' worker back-end, `textSpecFont`) and `1ea9a96` (its
critics' must-fixes); the `graphicCanvas.ts` Built note. Measured by
`b610c91`'s builder on 2026-11-01 in the Browser pane's Chrome 152
(Claude/4.4212.0, Chrome/152.0.7977.167) on the harness page (`npm run
harness`), at `b610c91`, not re-run after `1ea9a96`; Electron cannot
start in the sandbox, so none of it is the app's.

- **`encodeFrames` through the shipped worker route**: 60 frames of a
  1080×1920 synthetic (a panel, 72 px text, a stroke), depth 4, a recorder
  for `write`: 265.7 ms the first run, the four module workers started
  inside it; 206.8 ms the second; the `toBlob` pool asked for by name
  (`encoder: 'pool'`) 523.8 ms. All 60 PNGs byte-equal between the two
  routes, M2's reading again, now through `encodeFrames` itself. The
  worker was served as `/src/graphicEncodeWorker.ts?worker_file&type=module`
  from its new place beside `encodePool.ts`, with no console warning.
  Frame 30's PNG decoded with `premultiplyAlpha: 'none'` reads the stroke
  pixel at (250, 1060) as 38, 99, 233, 255 (#2663e9) and a clear pixel
  0, 0, 0, 0. The first run's extra 58.9 ms is attributed to the
  workers' start by difference, not timed on its own (a first run also
  carries the JIT's and the first encode's warm-up).
- **M1 still runs on the pool**: `encode: { frames: 30, pool: [4], region:
  ['box'] }` → 5.45 ms a frame at p50, 8.20 at p95, 43.1 KB a frame at
  908×486, route `'pool'`, the harness asking for the pool by name so the
  figure keeps its meaning.
- **`measureText` counts `letterSpacing`**: 'Hello' in `700 60px
  sans-serif` measures 146.69 at 0 px and 176.69 at 6 px, +30 = 5 × 6, the
  trailing gap counted. Measure and paint both set it, so they agree; the
  test's fake adds the spacing once a grapheme to match (`1ea9a96`).
- **`graphicMeasure`**: 'Hello' in clean at 60 px, width 146.69, ascent
  43.18, descent 1.11; in hero, 25 px (`textSpecFont`: `"500 25px
  "Montserrat", …"`), width 56.97.
- **Measure and paint agree on the page**: a text item boxed by
  `graphicMeasure` and painted through `graphicFrameCanvases`, its box
  {100, 800, 332.26×71}, has its ink at 93..439 × 798..864, inside
  `itemBounds` {85.6, 785.6, 361.06×103.4} (clean's shadow reach,
  14.4/18): no shrink.
- **The held frame is cached**: `graphicPreviewCanvas` at frames 60 and 70
  of a 90-frame clip with a beat at 0.5 s returns one canvas, its stamp
  (then the key) ending `'|settled'`; since `1ea9a96` the stamp is a
  paint count and the key the entry's signature, so the reading cannot
  be repeated as written.
- **In the test's fake, before `1ea9a96`** (node, a held face landing at
  0.9 em a grapheme for the fallback's 0.55): the bake's box was {84, 782,
  790×110} against 894 wide once the face had landed, and every fill pass
  drew at `700 37px` for 60; the order is fixed, the figures are the
  fake's, not a browser's.

Read for this record at `8acf930` (2026-11-02, the Mac): `npm run build`
exits 0 and emits the worker as its own chunk,
`out/renderer/assets/graphicEncodeWorker-xUUPYCk3.js` (1,056 bytes),
constructed in the main bundle as `new Worker(new URL(…
"graphicEncodeWorker-xUUPYCk3.js" …, import.meta.url), { type: "module"
})`. At `b610c91` nothing in the app imported `graphicCanvas.ts`, so the
build had emitted none (a critic's reading); the store's import since
`a273729` brings it in. Whether the packaged app's `file://` page starts
it is not read here.

### The box route under crop, mask, matte and transitions, 2026-11-02

For `CLIPS.md` §6.3's lane C, its second piece: `a273729` (`identityPlaced`
and the plan's read of `frames.box`) and `fa4ddc3` (its critics'
must-fixes); the box route's Built note. Measured in node on the Mac
through `buildRenderPlan` (a throwaway vitest file under `tests/`, there
being no `tsx` in the repo, deleted after each run), on a 1080×1920
project whose graphic's asset carries an 840×300 box at 120, 1400.

| the clip | on the box route | on the canvas route, or the preview |
|---|---|---|
| at the identity (`a273729`) | `scale=840:300…pad=840:300`, overlay `x='120'`, `y='1400'` | `scale=1080:1920` at `x='0'`, `y='0'` |
| turned 10° (`a273729`) | refused: `clipBox`'s placement less the turn's growth (a negative offset), no 840×300 scale | — |
| `defaultMask('reveal')` | `geq=lum='(clip((1-hypot(…(X-0.5*W)…)/(0.25*W)…` against the stream's W and H, the 840×300 box | the preview draws the stencil against the clip's canvas-sized destination (read from the code, not probed) |
| `crop {0, 0, 540, 1920}` | `crop=w='min(540,in_w)'` on the 840×300 stream, still overlaid at 120, 1400 | the crop is of the canvas-sized picture (read from the code; the canvas route's filter not probed) |
| a luma wipe (an `extraTransitions` entry with a mask) | its pattern `format=gray,scale=840:300` | `scale=1080:1920`; the preview wipes against the destination (`Preview.tsx:1826-1829` at `fa4ddc3`) |
| `zoom-in` | `scale=trunc(iw*1.15/2)*2:-2,crop=iw/1.15:ih/1.15` on the 840×300 stream: a punch-in about the box's centre | about the canvas's centre (inferred; the canvas route's filter not probed) |
| `slide-left` | overlay `(120)+(if(lt(t-0.33,0.47), 1080*(…`, the travel the canvas's | the same |
| `dissolve` | `fade=t=in…alpha=1` | the same |
| a hand-made `box: {0, 0, 0, 0}` | `scale=0:0:force_original_aspect_ratio=decrease`, which fails the render | — |

Probed filter text on both routes: the identity row and the luma wipe;
on the box route alone: the mask, the crop and the punch-in, the turn
and the 0×0 box (`slide-left` and `dissolve` were read on both, as
`fa4ddc3`'s message gives them).

So `identityPlaced` (`src/shared/render/plan.ts:505`) refuses a crop, any
mask that masks something (a full-frame mask, a blur of 0, emits nothing
and stays allowed), a track matte, and any `transitionIn`, the slide and
the dissolve with the rest since one pure predicate needs no transition
lookup; and the plan reads `frames.box` only when it is at least 2×2
(`:1287-1291`). Nothing new reaches ffmpeg: an integer overlay, a
same-size scale and pad, `tpad`. Read as filter text, not a rendered
frame; the rendered box case is `graphic.int`'s, lane D's.

### geq's w − 2 clamp and the box route's extra edge, 2026-11-03

For `CLIPS.md` §6.11's lane D, its third piece: `f8d74ee` found it,
`683a6f0` fixed it (the render check's Built note; §6.3's "The box",
corrected). Measured on the Mac's bundled 4.4 build (`92718-g092cb17983`)
through `graphic.int`'s phase-1 case, a red 9:16 shot with a graphic on
V2 whose place box has every edge on an odd pixel, exported at 9:16
360×640 and 16:9 640×360 by the box route and by the canvas route.

- **The cause, in the source.** The plan's exit fade on a graphic is
  `geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*(…)/255'`
  (`src/shared/render/plan.ts:724`). geq's `getpix` samples bilinearly
  with x clamped to w − 2 and y to h − 2: `libavfilter/vf_geq.c` at
  `f22fcd4`, the Windows build's 2018-12-17 master (fetched from
  raw.githubusercontent.com, 376 lines), reads `xi = x = av_clipf(x, 0, w
  - 2); yi = y = av_clipf(y, 0, h - 2);` at `:91-92` on every call, and
  its option table (`:58-72`) has the expressions only, no
  `interpolation`. The Mac's 4.4 build has `interpolation`/`i`
  (`-h filter=geq`: nearest or bilinear, bilinear the default).
- **The probe** (`f8d74ee`, the Mac): an 8×6 RGBA gradient through an
  identity geq comes out with alpha column 7 equal to column 6 (181, 181)
  and row 5 equal to row 4 on every row, R likewise, and the same with
  `format=yuva420p` before it; so the stream's last column is a copy of
  the one before it and its last row of the row above, in all four
  channels. With `:interpolation=nearest` the last column and row are
  kept (211, 216).
- **What it did to a graphic.** On the canvas route the stream's last
  column is the frame's, where nothing is drawn. On the box route it is
  the box's, and `graphicBox`, snapping outward from an odd ink edge,
  left one transparent column and row there, which the copy filled with
  ink: the box route drew the graphic 1 px wider at the right and 1 px
  taller at the bottom than the canvas route and the preview. Before the
  fix: the grey's right and bottom edges at +1 px on the box route on
  every frame read, 0 px on the canvas route; the plan's own frames
  before the encoder apart in 39,893 samples over 59 frames at 9:16 and
  36,066 over 59 at 16:9 (Y, U and V), every one in the box's last column
  (x 251 / 447) or last row (y 353 / 199), frame 74 (opacity 0) equal;
  the exports' `framemd5` apart on 60 of 105 frames at 9:16 and 105 of
  105 at 16:9 (one changed column moves x264's choices on other frames:
  frame 14, before the clip, differs). By the same clamp, read from the
  source and not rendered (neither of the next two sentences was run):
  where the ink's edge is already even, the copied column is the ink's own neighbour: invisible on a flat
  fill, a pixel on an anti-aliased edge. Every keyed-opacity clip has the
  same copy at the frame's edge, where it does not show.
- **The fix** (`683a6f0`): `graphicBox` widens the box by `GEQ_EDGE_PX` =
  2 transparent columns on the right and rows at the bottom after the
  even snap, clamped to the frame (`src/shared/graphics/drawList.ts:89-90`,
  `:158-159`, the reason in its comment, `:92-128`). The columns and rows geq copies
  are then transparent; where the frame's edge clamps the box first, the
  canvas route's stream ends there too, so both copy the same pixels
  (reasoned from geq's clamp and checked as geometry by
  `graphicDrawList`'s new case, 1000,1850 → 80×70, not rendered:
  `graphic.int`'s spec touches no frame edge); the left and top need
  nothing (geq never clamps below 0). After it, for `graphic.int`'s
  spec: the two routes' plan frames equal on every frame at both shapes, the
  exports `framemd5`-equal, every edge at 0 px on both routes, the boxes
  70,192 184×164 and 126,108 324×94 (were 182×162 and 322×92).
- **`interpolation=nearest` is not the fix** (`683a6f0`, the Mac, a
  critic's claim run there): with the pad removed and `:interpolation=nearest`
  appended to `plan.ts:724`, Y is equal but U and V are still apart in
  19,774 samples over 59 frames at 9:16, and the exports' `framemd5` apart
  on 60 of 105 (the critic's run of `f8d74ee` read 11,817 samples at
  16:9 and `framemd5` apart on 90 of 105 there); and the 2018 build does not have the option. `TOO_NEW`
  refuses it (`tests/oldestFfmpeg.test.ts:133`, `/\bgeq=[^;[]*?:(interpolation|i)=/`,
  "after 2018-12-17 (not in vf_geq.c at f22fcd4)").

The Windows build's half is read from its source, not run: CI's
windows-latest runner is the one place `graphic.int`'s (box) case runs on
it, unread until `CLIPS.md` §6.11's render-check Built note carries its CI
line.

### Stroke chroma through yuva420p, 2026-11-03

M19 (`CLIPS.md` §6.15, row 57) in part: `0954b3d` and `2bb706d`, §6.11's
lane-D harness Built note. The page half in the Browser pane's Chrome
152.0.7977.167 on the harness page, not Electron 44; the node half on the
Mac (darwin-arm64, the bundled 4.4 build) through `graphic.int`'s gated
case, `FORGE_GRAPHIC_FRAMES=<folder> npx vitest run
tests/integration/graphic.int.test.ts`, which runs `buildRenderPlan`'s own
graph (the sequence's `format=yuva420p`, the exit's geq, `overlay` at
`format=yuv420`, `format=yuv420p`) to raw yuv420p over a lossless flat
clip of two colours (#202830 and #f2efe7), against the same PNG over the
same frame at 4:4:4 (`format=yuva444p`, `overlay` at `format=yuv444`), and
reads U and V along each line's centre line.

- **The page half.** `{ strokes: { widths: [1, 2, 3] } }` bakes a
  horizontal and a diagonal (slope 191/320) per width, butt-capped,
  #2563eb, through `bakeGraphicSequence` on the canvas route: 16 PNGs of
  16 moving frames, all byte-equal, wall 66.6 ms, drawn under scale 0.5
  (the painter floors a width at 2 px, so each stroke is laid out twice
  as long and wide and scaled about its origin); read back from the PNG,
  horizontals 1.000, 2.000, 3.000 px, diagonals 0.983, 1.963, 3.000; the
  painter's alpha against a native `lineWidth` max 1, 1, 0, coverage
  equal to two decimals (1213.80, 2425.85, 3639.15).
- **Through the plan's chain**, the centre line's U and V against the
  4:4:4 reference, the largest over the four lines of each width:

  | width | the bake's own PNG (`2bb706d`) | PNGs made in node (`0954b3d`) | within 8 |
  |---|---|---|---|
  | 1 px | U 63, V 35 | U 63, V 35 | no |
  | 2 px | U 54, V 30 | U 54, V 30 | no |
  | 3 px | U 34, V 19 | U 29, V 18 | no |

  Away from the lines U and V agree within 0 on both colours (498,692
  samples each), the ink's Y within 0 of the reference's (`2bb706d`'s
  check, bar 2), and the reference's U and V on every crisp pixel within
  0 of the PNG converted alone to yuv444p (bar 1). Per line on the dark
  base (node PNGs): 1 px horizontal U 58, V 32; 2 px U 34, V 20; 3 px U
  24, V 14; diagonals U max 49, 49, 27. The node PNGs are librsvg's
  render of the same lines (horizontals identical to the bake's,
  diagonals apart in anti-aliasing by alpha max 43, 27, 22).
- **The cause, measured.** The bake's PNG decoded by ffmpeg: all
  2,065,202 transparent pixels are RGB (0, 0, 0), the partial-alpha ones
  the stroke's colour (37, 99, 235 ±1). `format=yuva420p` averages each
  2×2 block's chroma, the transparent pixels' black with the stroke's.
  **The bleed probe** (node PNGs, not committed): every pixel's colour set
  to the stroke's, alpha kept, gives the 2 and 3 px horizontals U 0, V 0
  on both colours; 1 px reads U 32 (half its pair is background, which no
  1 px line escapes); the diagonals U max 36-41 at 1-2 px and 17-20 at 3
  px (means 3.8-16), from the pairs their edges straddle.
- **The geq round trip** (node PNGs, not committed): the plan's graph
  with the exit's keys removed reads 58/51/22 against 63/54/29 on the
  black-bleed PNGs, and nothing changes on the bled ones; so the exit's
  RGB round trip, a second chroma subsample, adds up to 7 levels.

So M19's bar as written (the centre line within 8) is met by no width
from 1 to 3 px on this chain. `STROKE_MIN_PX` is unchanged at 2; whether
the answer is a width, the stroke's colour bled into the transparent
pixels before the encode, or a different bar is the plan owner's. The
2018 Windows build's figures, its swscale included, are unmeasured.
(Measured 2026-11-07 on the Surface, "Phase 1's exit in the development
app" below: within one level of the Mac's, the same zeros. The user's
decision of 2026-11-03 slides M19 to a pre-beta half-day piece, the
colour bled in the bake's encode path; `STROKE_MIN_PX` stays 2.)

### flattenPath against SVGPathElement, 2026-11-03

M8 (`CLIPS.md` §6.15, row 46): `0954b3d`, with `2bb706d`'s two readings;
§6.11's lane-D harness Built note. `{ pathLength: true }` on the harness
page in the Browser pane's Chrome 152.0.7977.167 (macOS, not Electron
44): per path, an off-DOM `SVGPathElement`'s `getTotalLength()` and
`getPointAtLength()` at the 65 fractions k/64 (k = 0..64, `M8_SAMPLES`)
of its own length against `flattenPath` and `strokeAt`'s tip at the same
fractions of ours, per
tolerance; bar `M8_BAR`, 0.1 % on the length and 0.5 px on every point.
23 paths: four-cubic circles at r = 20, 30, 38, 39, 40, 45, 50, 100,
200, 400 and 540, a line, `tests/graphicStroke.test.ts`'s S-curve, cubic,
quadratic and mixed path, the primitives' stroke and the arrow paths of
the head tests. The worst over the 23 per tolerance:

| tolerance | length (worst, path) | point (worst, path) | bar |
|---|---|---|---|
| 1 | −0.6437 % (circle r=30) | 0.740 px (circle r=40) | fails |
| 0.5 | −0.3885 % (circle r=20) | 0.370 px (circle r=20) | fails |
| 0.25 | −0.1615 % (circle r=30) | 0.184 px (circle r=38) | fails |
| 0.125 | −0.0688 % (circle r=20) | 0.092 px (circle r=20) | passes |
| 0.0625 | −0.0409 % (circle r=30) | 0.041 px (S-curve) | passes |

At `STROKE_TOLERANCE` 0.25 the length fails at r = 20 (−0.1614 %, 32
pieces), 30 (−0.1615 %) and 38 (−0.1282 %), and passes at 39 (−0.0973 %,
48 pieces), 40 (−0.0683 %) and from 50 up (−0.0404 % to −0.0101 %);
points stay under 0.19 px everywhere. **Both readings** (`2bb706d`,
`M8_OPEN_BELOW` = 40 marking the circles under r = 40 as `CLIPS.md` §6.3's
open question): every path (23), the coarsest passing 0.125 and 0.25
failing; without the open circles (19), the coarsest passing 0.25 (worst
−0.0683 % at r = 40, 0.183 px) and 0.5 failing (−0.1610 %, r = 40).
Chrome's own `getTotalLength()` reads +0.014 % over 2πr on every circle
(+0.0146 % at r = 20, +0.0141 % at 540), where the Bézier circle itself
is +0.0040 % (node, "The stroke's flattening" above), so about −0.010 %
of each figure is the browser's. The line, the arrows and the corner
paths agree exactly (0.0000 %, 0.000 px). Time over the 23 paths at
0.25: ours 0.6 ms (the mean of 20 runs), the browser's 57.3 ms (once,
from `createElementNS`), the page's clock grain 0.1 ms. At 0.125 the
pieces grow: 56 at r = 20 (32 at 0.25), 64 at r = 30 to 50, 256 at 540
(128), the mixed path 203 (136). `STROKE_TOLERANCE` is unchanged; which
reading M8 takes is the plan owner's, and the run in the development app
(Electron 44's Chromium) is the user's. (Run 2026-11-06/07 on the Mac
and the Surface: the same lengths and verdicts, "Phase 1's exit in the
development app" below. The user's decision of 2026-11-03: M8 slides as
a doc decision, M8 over r ≥ 40 or 0.125 later; `STROKE_TOLERANCE` stays
0.25.)

### Phase 1's exit in the development app, 2026-11-06/07

`CLIPS.md` §6.12's phase-1 bar, run by the user in `npm run dev`
(Electron 44.3.0, Chrome 152.0.7977.78, the renderer on localhost:5173),
`rN = await window.__forgeGraphicCheck({...})` typed in DevTools: the
Mac on 2026-11-06 (stamped 2026-11-07T01:40-01:50Z), the Surface on
2026-11-07T03:23-03:27Z. The Mac's bakes are under
`/Users/spyker/Library/Application Support/forge/titles/`, the Surface's
under `C:\Users\rokza\AppData\Roaming\forge\titles\`, zipped to the Mac
for the cross-machine reads, which the Mac's bundled 4.4 ffmpeg decoded
to rgba. Every option passes or is recorded on both (`pathLength`'s
0.25 fails over all paths and M19 finds no width within the bar; M8 and
M19 slide by the user's decisions of 2026-11-03); the figures are `CLIPS.md` §6.15's
phase-1 notes. What the runs taught:

- **The same draw list through the same Electron and Chrome build
  rasterises differently on the two platforms, at the edges only.**
  `primitives`' box route, sequence a, the Surface's PNGs against the
  Mac's, premultiplied (the largest of R, G, B times alpha, and alpha):

  | case | differing px | mean over the box | mean over the ink | largest gap | alpha mass Surface/Mac |
  |---|---|---|---|---|---|
  | stroke 822×422 | 0.36 % | 0.084 | 4.05 | 122 | 1.0040 |
  | text-latin 738×330 | 15.7 % | 2.007 | 5.19 | 212 | 1.0427 |
  | text-indic 722×224/226 | 20.2 % | 2.030 | 4.51 | 105 | 1.0418 |
  | dim-hard 1080×1920 | 11.1 % (10,577,324 of 10,584,049 by 1-4 levels) | 0.112 | 0.135 | 46 | 1.0013 |
  | dim-feather 1080×1920 | 19.0 % (18,140,331 of 18,140,445 by 1-4) | 0.219 | 0.246 | 5 | 1.0018 |
  | group 826×534 | 6.2 % | 0.459 | 1.01 | 154 | 1.0000 |

  The stroke's differing pixels are a 1 px rim along both edges (58,037
  of 58,214 at an edge, 177 opaque on both); text-latin's at frame 45
  are its 81,364 edge px by 8.25 mean against its 21,470 opaque-on-both
  px by 0.068. Fills, interiors and the opacity ramp agree within one or
  two levels; nothing moved or dropped, and only text-indic's box
  differs, by 2 px of Noto metrics (722×224 at 180,768 on the Mac,
  722×226 at 180,766 on the Surface, the two rows holding no ink).
  `strokes` reads the same from the other side: the width read back from
  the PNG at slope 0.597 is 0.855, 1.808 and 2.923 px on the Mac and
  0.980, 1.963 and 2.994 on the Surface for 1, 2 and 3 px, and exactly
  1.000, 2.000 and 3.000 at slope 0 on both. The Surface covers a slanted
  anti-aliased edge more heavily; the geometry is the same. Within each
  machine the bake matches its preview within the bar: max 0 on every
  line on the Surface, the Mac with three small box-route residues
  (stroke p = 1 max 235 over 2 px, text-indic p = 0.5 max 26, group max
  9). M13's golden tolerance is this table: edges, not
  geometry.
- **dim-hard's opacity ramp quantises differently on two frames.**
  Frames 13 and 16 differ over the whole frame by one level (alpha 66
  and 67, 81 and 82); every other ramp frame is equal (5/5, 10/10,
  77/77, 153/153 at the end). dim-feather has the same two frames one
  level apart. The platforms quantise `globalAlpha` differently on some
  frames.
- **The two bundled ffmpegs decode these PNGs identically.** The user's
  `.frames` file, the Surface's 2018 build's `-f framemd5` of its own
  dim-hard-a PNGs, equals the Mac's 4.4 build's `framemd5` of the same
  zipped PNGs on 46 of 46 frames; only the `#software: Lavf…` header
  line differs. So `framemd5` lines compare straight across the builds
  once the header is dropped. (Within each machine the two bakes were
  equal in all six cases: the Mac's by `framemd5`, 46 of 46; the
  Surface's by the user's own SHA-256 run per sequence.)
- **`indic`'s site lines read "cannot tell" unless `indic` runs first
  after a reload.** `primitives` loads the Noto faces, so a site then
  finds its face loaded before it ran. The Mac's first run (01:47:14Z,
  after `primitives`) read "cannot tell" on both sites; after a reload,
  run first (01:50:33Z), both SEEN. The Surface ran it first (03:23:19Z):
  both SEEN.
- **The system faces that resolve M22 before Noto loads.** The Mac:
  Kohinoor Devanagari and Kohinoor Telugu, a dotted circle 120.0 px
  (installed candidates: Kohinoor Devanagari, Devanagari Sangam MN,
  Devanagari MT, ITF Devanagari, Shree Devanagari 714, Kohinoor Telugu,
  Telugu Sangam MN, Telugu MN, Arial Unicode MS). The Surface: Nirmala UI,
  the only installed candidate, a dotted circle 71.3 px. With Noto loaded
  both machines draw every cluster through `paintDrawList2d` equal to
  `drawTextOnto` (max 0) at the same widths (क्ष 86.0 against 161.5 px).
- **Electron's console has no `copy()`** (a harmless ReferenceError);
  `console.log(r.summary.join('\n'))` is the text route. The window has
  to stay visible: hidden, the check reads THROTTLED.
- **M19 on the 2018 build.** Over the development app's strokes PNGs:
  1 px U 63 V 35, 2 px U 54 V 30, 3 px U 34 V 19 on the Surface's
  win32-x64 ffmpeg; the Mac's 4.4 build over its own app PNGs 64/36,
  54/31, 34/19. Background, ink Y and reference 0 on both. The fringe is
  `format=yuva420p`'s chroma averaging over alpha-0 neighbours whose RGB
  is (0, 0, 0); the older build's swscale adds nothing.
- **M8 in Electron 44.** Both machines print the pane's lengths and
  verdicts exactly (above); only the timings differ, ours 0.005-0.05 ms
  a path on the Mac and 0.005-0.16 on the Surface, the browser's
  1.6-6.3 ms and 0.1-11.9.
- **The bake through the app's own writer** (IPC and disk, the
  primitives' hand-built lists, not a template): paint mean 1.06-1.69 ms
  at 1080×1920 on the Mac, 2.53-7.86 on the Surface (the group's 7.86,
  p95 16.40, the slowest of either); bake per frame on the box route
  1.51-4.30 ms and 3.97-8.90, on the canvas route 3.12-6.72 and
  7.15-8.81. Paint is 2-5× slower on the Surface, bakes 2-3×.
- **`recordingWrites` in the app.** Which way the PNGs came, the wrapper
  on `window.forge` or the files through `mediaUrl`, was not noted;
  either way the check read every PNG on both machines (the two box
  bakes 46 of 46 byte-equal, both routes against the preview; a reading
  of those figures, not a line of the runs).

### What this settles

1. **Both bundled builds have `tmix`, `overlay`'s `alpha=premultiplied`
   and `perspective`**: nothing is struck from §13's later options.
2. **The Mac's libass shapes the §51 clusters**, on the dev Mac and the
   macos-14 runner alike, with or without `assets/fonts` — in Kohinoor,
   through CoreText, not in the fontsdir's Noto faces even now that they
   are there (measured 2026-10-29, "libass and the fontsdir on the Mac"
   below, item 17).
3. **The 2018 build's libass does not shape Hindi or Telugu**: settled on
   2026-10-27 on the Surface, reading 1 (above). It inks every cluster,
   the same at both shaping levels on windows-latest (0.000, no pixel
   past 40) and on the Surface ("same (mean 0.000)", the two sheets
   byte-identical), where the sheets show letters, visibly unshaped at
   `shaping=complex`. So every Hindi or Telugu caption libass burns on
   Windows comes out unshaped whatever the font; the route for them is
   to be the canvas bake on both platforms, the user's answer (a) of
   2026-10-27 (`CLIPS.md` §16.66), planned in its §6.20 and not built:
   until it lands, a plain-style Hindi or Telugu track still goes to
   libass. (Built 2026-10-29, `f77fd29` and `ae3e48f`: `captionRoute`,
   `src/shared/graphics/fromTimeline.ts:79`, sends a track whose words
   hold a shaped script to the bake on both platforms, the whole track;
   libass draws it only as a failed or empty bake's fallback, with a
   notice on Windows that it comes out unshaped. Item 16.)
4. **The measuring code reads what it says**: per frame, with its
   conditions, on the canvas that ships, and with the shaping readings
   that can tell shaped from unshaped. In the pane's Chrome 152 (.167),
   M3, M6 and M22's numeric halves pass; M2's two and four workers clear
   20 % (the CSP unanswered); M1's region bar passes against the rate at
   pool 4 and fails against each frame's own encode at every depth, and
   M5's blur-rise bar passes against each frame's own encode and fails
   against the rate at pools 2 and 4. None of it decides anything, and on
   the Mac item 5 supersedes it.
5. **The development app on the Mac gives the pane's figures within a
   millisecond, but for M1's canvas encode at pool 4 and M5's plain p95,
   and answers the CSP** (the app run: Electron 44.3.0, Chrome
   152.0.7977.78, 2026-10-22). The same-origin module
   worker runs under the app's CSP in `npm run dev`; M3 passes for both
   scripts and M22's numeric halves pass, in Electron 44's own ICU and
   HarfBuzz, with the Mac's Kohinoor faces; M6's phase-0 parts pass under
   both colour settings; M2's two and four workers clear 20 % (47 % and
   71 %); the canvas's own encode at pool 4 reads 24.90 ms against the
   pane's 17.6, so M1's box clears the region's bar at pool 4 by both
   readings (41 % by each frame's own encode, 45 % by the rate) and by
   neither at pools 1 and 2; M5's blur-rise bar passes against each
   frame's own encode and fails against the rate at pools 2 and 4 (its
   plain p95 also moved, 14.40 ms against 21.9, a figure no bar reads).
   Electron's main-thread `toBlob` waits on the frame cadence as the
   pane's did (a 2×2 floor of 16.40–16.60 ms at p50). The Mac's half of
   the console measurements is in, and M22's eye check on the Mac passed
   (the user, 2026-10-22: the app's whole-drawn row has `complex.png`'s
   shapes); nothing is decided without the Surface.
6. **The development app on the Surface answers what phase 0 waited on
   it for** (Electron 44.3.0, Chrome 152.0.7977.78, Windows NT 10.0,
   2026-10-27; "The development app on the Surface" above). Its `toBlob`
   waits on the frame cadence as the Mac's does (a 2×2 floor of
   16.10–16.60 ms at p50), its encodes outlast that cadence at every
   region and depth but the box at pool 1, where the Mac's did only on the
   canvas at pool 4, and its CSP, the Mac's word for word, admits the
   same-origin module worker. With items 7–13 every constant phase 0
   owns has its value (CLIPS §6.15's "as measured" note); none is in
   code yet.
7. **`GRAPHIC_BAKE_REGION` = `'box'`.** On the Surface the box's own
   encode is 43.9 %, 40.3 % and 49.4 % under the canvas's at pools 1, 2
   and 4 (15.60 against 27.80 ms, 18.10 against 30.30, 32.70 against
   64.60), and 42.4 %, 38.8 % and 46.0 % by the rate (16.70 against
   29.00, 11.50 against 18.80, 11.22 against 20.77): past the row's 20 %
   at every depth by both readings.
8. **`GRAPHIC_POOL_DEPTH` = 4, and the whole hold is allowed.** At the box
   the Surface's fastest depth: 11.22 ms a frame at p50, against 11.50 at
   pool 2 (2.4 %; 9.3 % by the wall, 11.18 against 12.33) and 16.70 at
   pool 1. 300 frames at the box and pool 4 take 3.37 s (300 × 11.22 ms),
   through four workers 1.44 s (300 × 4.80), under the row's 10 s, so a
   whole-hold motion is allowed once per clip; a 60 s clip's 90–270
   moving frames take 1.01–3.03 s and 0.43–1.30 s, so M1–M2 do not fall
   short and M11 is not run. On the synthetic frames, before a template's
   own draw and the writer's IPC and disk.
9. **Workers are taken.** Two and four workers 67.2 % and 79.4 % under the
   four-deep pool on the Surface (7.65 and 4.80 against 23.35 ms), 47.2 %
   and 70.8 % on the Mac (4.10 and 2.27 against 7.77): past the 20 % bar
   on both machines. `encodeFrames` gains its worker back-end in phase 1,
   four workers the fastest on both, the worker file moved beside
   `encodePool.ts`.
10. **`CLUSTER_SCRIPTS` = `['Devanagari', 'Telugu']`.** Every per-cluster
    paint equals its word (mean 0.000, max 0 on all 15 rows) and स्कूल is
    two clusters, on both machines.
11. **`blur-rise` is not offered.** `blur(8px)` adds 38.60 ms a frame at
    p95 on the Surface, more than M1's p50 encode at the box and pool 4
    (32.70) and every other figure the bar could read but the canvas's
    pool-4 encode (64.60), the region set aside; `resolveGraphicStyle`
    maps it to `rise`.
12. **Phase 3 takes colour management on.** Both settings pass on both
    machines (Indic at mean 0.000, colour within 1 level); on is the one
    under which Indic through the texture is exact, max 0, on both (the
    Surface's off reads max 1). Phase 3 is not flagged.
13. **The canvas painter shapes Hindi and Telugu on both machines.** On
    the Surface every conjunct is narrower than its letters (8 of 8),
    every whole frame unlike its per-code-point frame (10 of 10), कि's
    consonant 37 px in, every cluster drawn by Nirmala UI, the only
    candidate installed; the user's eye there passed कि's i-matra on the
    left ("yes for the first one"), the conjuncts not separately
    described; the Mac's half passed whole on 2026-10-22. "Text has to be
    canvas 2D" holds, and the canvas bake `CLIPS.md` §16.66 (a) chose for
    Hindi and Telugu captions shapes on the Surface.
14. **M9 passes, at ω = 4, and the reference limits it above** (phase 1,
    node, 2026-10-27; "M9 in node" above). The closed-form spring is
    within 1e-4 of the travel of semi-implicit Euler on every frame at
    24, 25, 30 and 60 fps (largest 5.19e-5, at 24); at ω = 10 the
    reference's own first-order error is over the bar (1.69e-4 at 24 fps)
    and halves with twice the substeps, while an RK4 integration agrees
    with the closed form within 2.24e-11 across ζ from 0.2 to 3 and ω
    from 10 to 30 (its largest, at ζ = 0.2, ω = 30, 24 fps). The closed
    form costs 47-55 ns a call.
15. **Our flattening meets §6.3's 0.05 % from about r = 41 at 0.25 px**
    (phase 1, node, 2026-10-28; "The stroke's flattening" above), not on
    a small circle: −0.1468 % at r = 20 and 30. This is against 2πr, in
    node; it sets nothing. `STROKE_TOLERANCE` stays 0.25, a proposal,
    until M8.
16. **A Hindi or Telugu caption track is the canvas bake's on both
    platforms** (`CLIPS.md` §16.66 (a), built 2026-10-29, `f77fd29` and
    `ae3e48f`): `captionRoute(project)` routes the whole track to the bake
    when its words hold a shaped script or the style needs a canvas, and
    libass draws such a track only as a failed or empty bake's fallback,
    saying on Windows for Hindi or Telugu that it comes out unshaped. The
    `\fn` tags were never built. The same letters on both machines come
    from the bake's chain, which names Noto Sans Devanagari and Noto Sans
    Telugu after the clip's face (`8932535`), with the two faces committed
    under `assets/fonts` and listed by every catalogue (`6bc8b07`).
    Changed 2026-12-03 (section 66): `captionRoute` also sends to the bake a
    track with looks in turn (2026-11-29) and a one-look track in a face
    libass cannot find by its name (`face`, the 14 families).
17. **The Mac's libass does not draw the fontsdir's Noto faces as its
    fallback** ("libass and the fontsdir on the Mac" above): 0 of 108
    Indic frames change with the two files removed, the fallback is
    CoreText's Kohinoor, and the fontsdir serves only a face a style
    names. The plan's "a face for each on both machines" through the
    fontsdir does not hold on the Mac; on Windows the fallback face is
    unmeasured. Nothing the captions do depends on it (item 16).
18. **`document.fonts.check` is true for any family no `FontFace` names**
    (Chromium 152, above), so a preview's readiness has to be the
    catalogue's (`faceSettled`, `00b42b4`), not the check's. Electron's
    own Chromium is unmeasured.
19. **Painter A's guards are measured, not assumed** ("Canvas 2D under
    the painter" above, Chrome 152, 2026-10-31): a negative radius throws
    in `ellipse`, `arc` and `roundRect`, a canvas with a 0 side throws in
    `drawImage`, and `globalAlpha *=` composes under `save`/`restore`. So
    a shape item of negative size, a sizeless list, a 0×0 bitmap or a
    kind that throws no longer fails the frame, and an item's opacity
    reaches every pass `drawTextOnto` makes (`d822c56`).
20. **The draw list places a mixed-face line per word and keeps a
    shadow in the frame's space** (node, 2026-10-30; `4b68c45`): the 50
    px overlap at 100 px is gone, and a scaled or turned item's shadow
    reach is added after its transform (156.5, not 148). The CTM rule for
    shadows is the specification's, not a browser reading (above).
21. **The frames and the targets refuse their edges** (node, 2026-10-31;
    `4196d43`, `0c8911f`): no −0 or Infinity from `beatFrame`, no NaN
    keys from `graphicExitKeys`, and no subject from a clip the export
    would not draw. The allowance window is measured and left to the
    user.
22. **The bake's encode is the workers', and the measure is the paint's
    font** (Chrome 152, the pane, 2026-11-01; "The worker encoder and
    measureText" above; `b610c91`, `1ea9a96`): `encodeFrames` through
    four module workers wrote 60 1080×1920 frames in 206.8 ms (the second
    run; 265.7 the first, which started them) against the pool's 523.8, byte-equal, so M2's choice holds through the code that
    ships, and a refused worker falls back to the pool once a session;
    `measureText` counts `letterSpacing`, so `graphicMeasure`, setting the
    font and spacing `textSpecFont` gives the painter, boxes text that
    paints inside its bounds with no shrink. In the browser pane, not
    the app.
23. **The box route is for a clip at the identity and nothing sized by
    its stream** (node, 2026-11-02; "The box route under crop, mask,
    matte and transitions" above; `a273729`, `fa4ddc3`): a mask, a crop,
    a luma wipe's pattern and a punch-in all read the stream's size,
    which on the box route is the box, so `identityPlaced` refuses them,
    the matte and every transition with them; a box under 2×2 is never
    read. A slide and a dissolve would have come out the same.
24. **The box route draws what the canvas route draws, frame for frame,
    on the Mac's build, for `graphic.int`'s spec at 9:16 and 16:9**
    (a box the frame's edge clamps: reasoned, checked as geometry in
    node, not rendered) (2026-11-03; "geq's w − 2 clamp and the box
    route's extra edge" above; `683a6f0`): the exit geq's clamp to w − 2
    and h − 2 copied the stream's last column and row, so a box ending
    one pixel past the ink drew the graphic a pixel wider and taller;
    `graphicBox` keeps two transparent columns and rows on the far sides,
    and the two routes' exports are `framemd5`-equal at 9:16 and 16:9.
    geq's `interpolation=nearest` is not a fix (U and V still apart) and
    is not on the 2018 build. The Windows build's run is CI's.
25. **No stroke of 1 to 3 px keeps its centre line within M19's 8
    levels through the plan's chain** (2026-11-03, the Mac's build;
    "Stroke chroma through yuva420p" above): 1 px U 63, 2 px 54, 3 px 34
    on the bake's own PNG. The transparent pixels' black chroma averaged
    in by `format=yuva420p` is most of it (bled, on PNGs made in node,
    the 2 and 3 px horizontals read 0), the exit geq's round trip up to 7 levels more.
    Nothing is decided: `STROKE_MIN_PX` stays 2.
26. **`flattenPath` meets M8 at 0.25 px everywhere but on the four-cubic
    circles under r = 40** (`M8_OPEN_BELOW`; 0.25 fails at r = 20, 30
    and 38; 2026-11-03, Chrome 152 in the pane;
    "flattenPath against SVGPathElement" above): with them the coarsest
    tolerance within the bar is 0.125, without them 0.25. Which reading
    M8 takes is the plan owner's; `STROKE_TOLERANCE` stays 0.25.
27. **Phase 1 exits** (2026-11-06/07, the development app on both
    machines; "Phase 1's exit in the development app" above): every run
    `CLIPS.md` §6.12 names passes or is recorded; M8 and M19 slide by the
    user's decisions of 2026-11-03, `STROKE_TOLERANCE` 0.25 and
    `STROKE_MIN_PX` 2 unchanged.
28. **The Mac and the Surface draw one list alike but for anti-aliased
    edges**, and their bundled ffmpegs decode the PNGs identically: a
    cross-machine golden compares by an edge tolerance (mean over the box
    up to 2.030, largest premultiplied gap up to 212), not by hash, and
    `framemd5` lines compare across the builds without their header.

### Still unmeasured, and whose

- **The conjuncts by eye on the Surface**: the user's verdict there,
  2026-10-27, was on कि alone; that the conjuncts look joined there rests
  on M22's numeric half (8 of 8 narrower). The user's, if wanted.
  (Seen 2026-11-07: the user's eye on the development app's `indic`
  sheet on the Surface, joined clusters above, broken per code point
  below, the Telugu caption shaped.)
- **A worker outside `npm run dev`** (M2): the dev server's page is
  answered on both machines; the packaged app's page, loaded from disk
  (`src/main/index.ts:229`), and a `blob:` worker are not measured, nor the
  box region through workers (M2 ran the canvas only). Since `b610c91`
  (2026-11-01) the worker is the shipped file beside `encodePool.ts`,
  reached through `encodeFrames`: measured in the pane's Chrome 152
  only (item 22). Not measured: **the app's CSP against the moved file**
  in `npm run dev` on either machine (the harness location's was
  admitted there in phase 0; the policy and the origin are the same, the
  path is not); **the packaged app's `file://` page** starting the
  production chunk `npm run build` emits (read 2026-11-02 above); and
  **the box through workers** in the app. A refusal on any of them costs
  the gain, not the bake (the pool takes over, one console warning,
  `encodePool.ts:209`). The user's.
- **The workers' start cost on its own** (`CLIPS.md` §6.3's
  `graphicCanvas.ts` Built note, "Open"): four module workers are
  started and terminated per bake; the first run's extra 58.9 ms (item
  22) is a difference of two runs, not a timing. Whether a session pool
  is worth keeping is lane D's to time on the harness page. (Lane D,
  2026-11-02/03, did not time the start on its own: its bakes' figures are
  per frame and per 46-frame bake, `CLIPS.md` §6.11's lane-D harness
  Built note. Nor did it read whether M2's worker run should take
  `encodeFrames`' worker route, the other question lane C's record left
  it; both are the plan owner's to schedule, outside phase 1's bar.)
- **The Windows side of lane C**: none of item 22 was read on the Surface
  or in Electron on Windows; CI runs lane C's suites on both runners,
  which use a fake canvas and stand-in encoders, not a worker. The
  user's, with M2's own call again if wanted.
- **The Windows sheets**: not uploaded by CI (above).
- **Why four-deep encodes take so much longer than one**: on the Surface
  the canvas's own encode is 27.80 ms at pool 1 and 64.60 at pool 4 (70.70
  in M2's call), the box's 15.60 and 32.70, and the canvas at pool 4 is
  slower than at pool 2 (20.77 against 18.80 ms a frame); on the Mac the
  canvas's pool-4 encode moved from 17.6 ms in the pane to 24.90 in the
  app. Encodes in flight contending is the reading; not measured. It
  decides nothing now: the region is the box, and the bake's encode the
  workers', unless a packaged app's page refuses the worker (the bullet
  above), when the canvas's bakes would run the pool at 4, its slower
  depth on the Surface.
- **M21**: the user's Hindi clips and the models folder; and the user's
  look over the number words in `tests/integration/asrHindi.ts`, written
  from knowledge, not checked against the model's output.
- **The bake through the app's own writer, with a real template**: no
  phase-0 figure includes `writeTitleFrame`'s IPC and disk or a template's
  own draw; phase 1's render check's. (Still so after lane D, 2026-11-03:
  the harness bridge's writes are a recorder, so the primitives' per-frame
  bake figures, box route p50 0.65-1.13 ms and canvas route 2.05-2.70 ms,
  are the draw and the encode only; the app's are the user's, in the
  development app's console.) (Read 2026-11-06/07 through the app's
  writer, the primitives' lists rather than a template: "Phase 1's exit
  in the development app" above. A real template's bake is phase 2's.)
- **M8**: the user's, on the Mac in the development app
  (`__forgeGraphicCheck({ pathLength: true })`): our `total` against an
  `SVGPathElement`'s `getTotalLength()`, which sets `STROKE_TOLERANCE`.
  **Open, the user's** (a critic's proposal): whether its paths include
  a four-cubic circle path under r = 40, where item 15 finds our
  flattening furthest from the curve (−0.1468 % at r = 20 and 30,
  against 2πr); one at r = 20 or 30 would, on these figures, move
  `STROKE_TOLERANCE` below 0.25. (Measured 2026-11-03 in the pane's
  Chrome 152, item 26 and "flattenPath against SVGPathElement" above:
  with those circles the coarsest tolerance within the bar is 0.125,
  without them 0.25; both readings print. Electron 44's Chromium, and
  the choice, are still the user's.) (Read 2026-11-06/07 in Electron 44
  on both machines, the same figures; the user's decision of 2026-11-03
  slides M8 as a doc decision. Closed for phase 1.)
- ~~**The Windows side of lane D**~~: measured. The (box) case's
  equality on the 2018 build, CI run 41693366322 (2026-11-03); M19 on
  the 2018 build, 1 px U 63, 2 px 54, 3 px 34, and M8, `primitives` and
  `indic` in the development app on the Surface, 2026-11-07 ("Phase 1's
  exit in the development app" above).
- ~~**Whether Electron's `contextBridge` lets the harness wrap
  `window.forge`**~~: moot for the check. In the development app on
  both machines (2026-11-06/07) it read every PNG, the two box bakes 46
  of 46 byte-equal; which of the two ways it took was not noted ("Phase
  1's exit in the development app" above).
- **The Windows build's libass fallback face**, and whether its fallback
  reaches the fontsdir's Noto at all (item 17): the Surface's, the user's;
  CI's `captions.int` notice says SAME or DIFFER there, not which face.
- **Electron's own `document.fonts.check`** (item 18): the Browser pane's
  Chromium 152 is measured, the app's is not; a reading in `npm run dev`'s
  console on the Mac is the user's.
- **D10's render check in the development app, on both builds**: a Hindi
  and a Telugu caption track through the bake (the canvas half of
  `captions.int`'s Indic check, which needs a DOM), and M0's exit run on
  its two Indic links (`FORGE_M0_EXIT=1 FORGE_M0_REUSE=1
  FORGE_M0_LINKS=eK71EN3P78U,lqOH-zxtCDE`; a sandbox attempt met YouTube's
  403 on every clip download), then once more with `captionRoute`'s script
  test put back to confirm both links fail: the user's. The harness's
  Indic frames through a text clip and a caption (`CLIPS.md` §6.11's
  `indic` option) are lane D's. (Built 2026-11-02, `6592a38` and
  `69c2340`: on the harness page, with the two Noto faces given to its
  catalogue by hand, both sites read SEEN; with its own empty catalogue,
  "cannot tell". The development app's run is the user's.) (Read
  2026-11-06/07: both sites SEEN in the development app on both machines.
  The caption track's export through the bake and M0's exit on the two
  Indic links stay the user's.)
- **Canvas's shadow against the CTM, in a browser** ("Canvas 2D under
  the painter" above): the bounds take the HTML specification's word
  that `shadowBlur` and the offsets are not transformed; no probe was
  run. Lane D's render check (alpha 0 outside the box) reads it on the
  real paint. (Read 2026-11-02 in the pane's Chrome 152, `6592a38` and
  `69c2340`: the primitives' `group` case draws a word in clean's text
  style, which carries a shadow, inside a group scaled 0.8-1.2 and turned
  to −12°, and alpha outside `graphicBox` is 0 on the preview and the
  canvas route's PNGs. That is consistent with the bounds' rule, not a
  probe of the CTM itself; the app's Chromium is the user's.) (Read
  2026-11-06/07 in the development app, Electron 44.3.0, on both
  machines: the group case's alpha outside `graphicBox` 0 on both
  routes; still consistent with the rule, not a probe of the CTM.)
- **The Indic render check through `paintDrawList2d`** (`CLIPS.md`
  §6.12's phase-1 bar): painter A is built (`a82cd43`, `d822c56`) and
  draws every text item through `drawTextOnto`; the check needs lane D's
  harness half, then the development app on both machines. The user's.
  (Lane D's half is built, `6592a38` and `69c2340`, 2026-11-02: in the
  pane's Chrome 152 all ten §51 clusters through `paintDrawList2d` equal
  `drawTextOnto` (max 0) and differ from the per-code-point drawing (mean
  34.8-46.9 in the system's faces, 32.8-47.6 in the Noto faces), every
  conjunct narrower, कि's i-matra first; the per-code-point painter
  mutation, run once in the pane, makes all ten NOT EQUAL. The
  development app on both machines, the eye check of the sheet it hands
  back, and the mutation on the Mac in the app are still the user's.)
  (Read 2026-11-06/07 in the development app on both machines, both
  sites SEEN and the sheet shaped by the user's eye; only the mutation in
  the app on the Mac, optional, is left.)
- **The allowance window** (item 21): measured, printed by
  `tests/graphicFrame.test.ts`, decided by no one yet. The user's.
- **M7–M20, by phase**: M8 (above), M13 and M19 in phase 1 (M9 measured,
  item 14; M8 and M19 measured in part 2026-11-03, the pane's Chrome 152
  and the Mac's ffmpeg, items 26 and 25, their app runs and decisions the
  user's; M13's two bakes per case, `framemd5` over the patterns the
  check prints and the Mac against the Surface, the user's: on the
  harness page each case's two box-route bakes were 46 of 46 PNGs
  byte-equal, which is not M13's run; all of it read 2026-11-06/07 in
  the development app, "Phase 1's exit in the development app" above,
  M8 and M19 sliding by the user's decisions of 2026-11-03); M10 and
  M14–M18 in
  phase 2; M7 first, then M6 whole, M12, M20 and M13 again in phase 3; M11
  is not run, since M1–M2 did not fall short (item 8). H1–H13 are §62's.

### Phase 2, lanes T3-first and T1, 2026-11-06 to 11

`CLIPS.md` §6.2's and §6.5's phase-2 Built notes. Read from the
eighteen commits (`41a3db0` … `51e2f23`), the build workflow's journal
(builders', critics' and fixers' reports) and the session's own reads on
the Mac. Every drawing figure is vitest under phase 1's fake measure (a
width per UTF-16 unit); **no render check has run on a phase-2 drawing**
(T4's). Only what cost time or would not be guessed:

- **`out-back` overshoots a count before its beat.** §6.2 words the
  counter as `p = progress(t, 0, beat, style.motion.ease)`; under
  `energetic`'s `out-back`, p passes 1 inside the lead, so a count,
  a ring's sweep, a bar's width or a draw-on would show more than its
  value before the beat. `layout.ts`'s `drawOnEase` gives those `expo-out`
  where the style says `out-back` (the entrance keeps `out-back`). The
  guard, added by `9e7a89e`, with `drawOnEase` removed: "bars-en bar-0
  frame 9: expected 277.61 to be less than or equal to 264".
- **Under `expo-out` over the 0.5 s lead, a short value arrives early by
  rounding.** ₹500 reads "₹500" from frame 12 of a beat at frame 15 at
  30 fps (`4e6004e`); ₹500, ౩౦౦ and the rings' 40 and 75 reach their whole
  value up to three frames before the beat at 24, 25, 30 and 60 fps
  (`f64a879`). Only a long value, counter-en's 10,00,000, shows its
  arrival frame from the string alone. So the tests assert the value from
  the beat on and ≤ it before, and arrival on the beat frame is pinned on
  10,00,000 only. Whether short counts should be held back is M14's and
  the user's.
- **A large count reads "12", not "0", at frame 0.** Seen by piece 4's
  builder on OUTPUT's sample (10,00,000, beat 0.5 s): "clean: expected [
  '12', 'views' ] …" when the sample was drawn at frame 0.
  `inBetween(value, 0)` is "0"; the fraction is not 0. `progress` reads
  (t − start + 1e-6) / seconds (`PROGRESS_ALLOWANCE_S`, `motion.ts`), so
  at t = 0 over a 0.5 s lead x = 2e-6. `expo-out` is the cubic Bézier
  (0.16, 1, 0.3, 1), whose slope at 0 is 3 / (3 × 0.16) = 6.25, so the
  eased fraction is about 1.25e-5, a hair under once the t² terms are
  counted; times 1,000,000 that is just under 12.5, which `inBetween`'s
  `Math.round` makes 12, the string seen. (Not 6.93 ×: that is the slope
  of 1 − 2^(−10x), which `motion.ts` does not use.) The entrance has the
  item at near-zero opacity on that frame, so nothing shows; left as it
  is. **A test must not assert "0" at frame 0 of a large count.**
- **A layout checked against the module's own `contentRect` certifies a
  broken one.** `f64a879`'s "inside the content rect" case imported
  `contentRect` from `layout.ts`: piece 2's tests critic put back no side
  inset, no bottom inset, `WRAP_MAX` 1 and a centred lower third, and all
  41 cases stayed green (as did a reversed and a removed keyword stagger,
  and a dim over `DURATIONS.entrance`). `9e7a89e` pinned the rects by
  number (x 0.05 W, width 0.9 W, the thirds' edges 0.05 H in; `wrapWidth`
  = min(rect, 0.8 W)), and each mutation then fails ("top x at 1080x1920:
  expected +0 to be close to 54").
- **steps-en (six rows) does not fit a 16:9 bottom third even at
  `FIT_MIN` 0.6** under the table's sizes: `drawListAt` returns [] and
  `graphicFits` is false, so it is dropped with "too long to fit its
  place". Recorded, then unpinned by `85b59e3` (a pin would fail when the
  sizes are rightly revised); the sizes are proposals.
- **`itemBounds` is the bake's conservative reach, not the ink.** A tree
  edge's arrowhead bound runs 2 px past a 16:9 third while its ink is
  inside; `712246e` checks text and shapes by their box and strokes by
  `strokeShape`'s ink. Assert containment on the ink.
- **A riding head's "not begun" needs a tolerance.** A frame a hair past
  a stroke's start reads a head growth of 1e-5, because a beat less the
  stroke's duration is a float; `85b59e3` reads "not begun" as < 1e-4 and
  gives the window edges 1e-6 s.
- **The Telugu grapheme count depends on ICU.** "పెళ్లికి ముందు" is 6
  graphemes under Node 24's ICU 78 (Unicode 15.1's GB9c makes the
  conjunct "ళ్లి" one cluster) and 7 under an older ICU; the pin skips below
  ICU 74 (`528986c`). Both CI runners use setup-node 24; whether the case
  ran or skipped there is not known, since the job logs need admin rights.
  The two labels `graphicHolds` pins, 'जगह देख लें' (8) and 'మేకప్' (3),
  hold no conjunct and need no skip.
- **An anchor matched twice, again.** `85b59e3`'s fixer counted every
  mutation anchor with `matchAll` before using it: `if (tree) {` matched
  2 sites in `templates/steps.ts`, so it was re-anchored
  on `if (tree) {\n    const marker`. CLAUDE.md's anchor rule, caught
  before it bit.
- **The harness census, 2026-11-11** (`window.__forgeCensus()` in the
  Browser pane's harness at localhost:5199, Chrome 152). Piece 4's counts
  were reasoned from the code; one was wrong by one: OUTPUT's "None" is 2
  on screen (the Graphics picker's and the captions' Animation None,
  `TextAnimationPicker.tsx:133`, which had no row in OUTPUT before), and
  the census said "ambiguous — 2 on screen here, 0 of them in an empty
  project; the row accounts for 1". `51e2f23` set count 2: 891 checked, 0
  missing, 8 skipped. The census needs a tall window: at 1441 × 640 it
  threw "census: the Curve tray was asked for curves and shows rail in 28
  px"; it ran at 1324 × 882. It takes about 55 s (57,152 ms, then 55,132),
  longer than one javascript call in the pane allows (45 s), so it is
  started into `window.__r` and polled.
- **The `macos-14` runner's retirement** of 2026-11-02, met on this lane's
  push, is §59's last subsection.

### Phase 2, lane T2a, 2026-11-11

`CLIPS.md` §6.7's Built note. Read from the nine commits (`a29e8fa` …
`3b887d0`), the build workflow's journal (four builders, eight critics,
four fixers) and the session's reads on the Mac. Every figure is vitest in
node; each "kept" below was probed by a builder or a critic on the commit
named, through `bind`, `checkGraphicData` or `settleGraphics` from
`bac73ac` on, and through `claimTokensOf` and `numbersIn` alone on
`a29e8fa`, where `bind` did not exist yet ("read", and would bind once a
label did); each is pinned dropped since. Only what cost time or would
not be guessed:

- **Trimming edges so a spoken word compares also trims what the model
  wrote.** Rule 2 trims characters outside letters, marks and numbers;
  `claimToken` did it on both sides, so on the SPEC side a value '>40',
  '40+', '~40', '±40' or '#1', a label 'clients?' or '↑ clients', a callout
  '-bride', a keyword '¬easy' or 'easy!' and a quote 'keep it simple?'
  over 'honestly, keep it simple.' all bound as the clean word, and the
  painter draws the field verbatim. `3b887d0`'s message lists 23 such
  graphics kept at `e027bd3`. The property test could not see it: its
  independent matcher shared `claimToken`, so its `valueOf` read '>40' as
  40 too, the same hole on both sides. Fixed by `marksOf`, which reads a
  spec field's marks from the raw text (and the matcher now does the
  same). **Normalising for comparison and checking what is drawn are two
  jobs; a shared normaliser hides the second.**
- **A leading decimal point is punctuation to an edge trim.** '.5%' read
  5% and '$.50' read $50, in `claims.ts` and in `numbers.ts`' `numberOf`
  alike (`a29e8fa` for `claims.ts`; `numberOf`'s half was T1's,
  `cb394b5`, and the piece 1 critic found both); a ring '5%' would have
  grounded on half a percent.
  The minus had been carved out of the trim for exactly this reason, and
  the point had not. `1469cc5`: both parsers read no number.
- **"The safe direction" in a comment was false twice.** `a29e8fa`
  listed 'minus' as a word and a digit run before 'hundred' as "not
  covered (the safe direction, dropped later by the binding)". Measured:
  'minus 40 percent' and 'negative 5%' read +40% and +5%, '–40%' (an en
  dash, which the trim did not know as a minus) +40%, '5 hundred' 5,
  '₹40 lakh crore' ₹4,000,000, '40 हज़ार' 40: each a value read, positive
  or at the wrong magnitude, that would bind once a label did (probed
  through `numbersIn`; the en dash, 'lakh crore' and 'हज़ार' were never
  claimed safe). Then `bac73ac`'s `numbersIn` comment said years in
  pairs and fractions were not parsed, and "nineteen ninety nine" bound
  as 99 and as 19, and "two and a half million views" bound counter 2
  'million views' (fixed in `0c88a89`). **Probe a "dropped" claim; a
  parser that reads part of a span returns a wrong number, not none.**
- **A comma inside a number-word run.** `claimTokens` stripped
  punctuation, so 'we had forty, two of them came back' read 42 and
  'forty. Two' 42. `numbersIn(tokens)` as the plan signs it cannot see a
  boundary; `1469cc5` emits a `CLAUSE_BREAK` token where the mark stood,
  which also gave rule 7 its clause edge. 'Rs.' is the one exception.
- **The plan's own swap is dropped by the window, not the order rule.**
  §6.7 names [Instagram 70%, referrals 30%] over "Last year 30% of our
  clients came from Instagram and 70% from referrals" as what only the
  order rule drops; 'referrals' is 12 words from '30%', so `BIND_WINDOW`
  drops it first (`bac73ac`). The order rule's case had to be said
  tighter, 8 tokens.
- **The written rules let a false chart through on a repeated word.**
  'Instagram gave us 30%, referrals 70%, and Instagram keeps growing.'
  with bars [Instagram 70%, referrals 30%] bound the label to the second
  'Instagram', after 70%, so spoken order held; '40 clients and 12 staff'
  gave counter 12 'clients'; '10% of staff quit and 90% of interns
  stayed' gave ring 90% 'of staff quit'. Each passes every rule as
  worded. `0c88a89` added the exchange check (bind again with two pairs'
  values exchanged; if that binds too, drop) and the stray-number rule (a
  label as near or nearer to an unbound number of its sentence as to its
  value drops); the stray rule's measured cost: three true graphics
  dropped, among them "It's true that 90% of startups fail in 5 years." +
  ring 90% (the 5). `0c88a89`'s message counts two more with them, which
  the range and ratio reading drops, not the stray rule.
- **A list's rows were never ordered.** Rule 6 orders a field's own
  tokens and the pairs, and says nothing of a list's rows, so 'first
  charge batteries, then pack bag.' kept steps [pack bag, charge
  batteries], drawn 1 and 2, through three pieces and four critics, and
  the matcher had the same blind spot. Found by piece 4's plan critic;
  `itemsDisordered` (`3b887d0`).
- **One comma defeats rule 7's clause.** "It is not true, 90% of startups
  fail." kept the ring of the review's own case, since the clause starts
  after the comma; ASR writes such commas. `f4b283b` judges the clause
  directly before as well. **Its cost, measured: 'No, we have 40
  clients.' now drops a true counter**, and 'Not last year, but now we
  have 40 clients.' too (two clauses back still binds).
- **NEGATORS' "n't" never matches a token.** `claimToken` keeps "don't"
  and "don’t" whole, so an exact match on "n't" finds nothing;
  `isNegator` matches the ending, both apostrophes, and ASR's apostrophe-
  less forms needed an explicit list ('dont', 'cant'; a pattern on 'nt'
  takes 'client' and 'want').
- **A matcher check no generator reaches is dead.** In the property
  test, the independent matcher's window check (deleted: 18 of 18 green,
  the full suite green) and its keyword one-clause check survived their
  mutations, because no generated talk put a label past the window or a
  keyword across a comma; production's window could be raised to 1000
  with the file green, caught only by `claims.test`. `3b887d0` added a
  hand case and a "label past the window" generator (360 cases), and both
  mutations then fail. **And "drop the order rule" is caught only by the
  floors**: with it gone, the exchange check finds every TRUE bars binding
  swapped too and drops it ("en bars: 0 of 60 kept"); the swap generator
  sees a false chart only with the exchange check also gone. "Skip
  grounded fields" is the same, behind `checkGraphicData`'s "holds no
  word" net. The case "every kept graphic grounds by the matcher" failed
  under no mutation at all: the true talks carry no distractors.
- **A Devanagari NFC case that compared a string with itself.** The
  literal 'क़ल' in `a29e8fa`'s case was already U+0915 U+093C U+0932, so
  `normalize('NFD')` returned it unchanged; with NFC removed from
  `claimToken`, only the Latin 'Café' case failed. `1469cc5` writes the
  composed form in escapes (U+0958, a composition exclusion, which NFC
  changes) and adds a Telugu case whose NFD differs ('నలభై', U+0C46
  U+0C56). Likewise the mixed-grouping rule had no test reaching it: all
  three "bad grouping" inputs were refused by the earlier length check.
- **Mutation uniqueness cannot always be had.** §6.11 asks each mutation
  be killed by a case no other rule catches; "strip `\p{M}`" and "no NFC"
  fail only cases that the "`normaliseToken` swap" also fails, since that
  swap replaces the whole function each of them changes one line of.
  Recorded, not worked round.
- **Whole-object snapshots of a bind result**, flagged by two test critics
  before they bit: `{ ok, at, matched }` and whole `GraphicCandidate`s
  pinned with `toEqual` would fail the moment a field is rightly added
  (phase 4's anchor). Made `toMatchObject` plus a length or
  `not.toHaveProperty`, and the relaxed versions mutation-checked.
- **Concurrent agents in one working tree contaminate mutation runs.**
  Piece 4's plan critic saw `claims.ts` and `validateGraphics.ts` change
  mtime under it while another agent mutated and restored them, and one
  probe came back kept once and dropped on every rerun; other critics
  found scratch test files appearing and vanishing (a full run once
  exited 1 on "Cannot find module" for one). Its results were taken from
  a `git archive` copy; the fixers ran each mutation alone and `cmp`-
  checked the files after every batch.

### Phase 2, lane T3, 2026-11-11

`CLIPS.md` §6.8's, §6.9's, §6.6's real-body and §6.14's Built notes. Read
from the fourteen commits (`c27b9a4` … `8db943a`), the build workflow's
journal (`wf_bd4e915e-7cc`: six builders, twelve critics, six fixers) and
the session's reads on the Mac. Every figure is vitest in node, each input
probed by a critic on the commit named and pinned since; nothing here was
heard or exported (no caller in the app). Only what cost time or would not
be guessed:

- **The validator keeps a bars graphic's rows in ITEM order, not spoken
  order.** `claims.ts`' `bind` holds only steps' rows to item order, and
  `beatWordsOf` returns bars' beat words in item order. `c27b9a4` spread
  arriving beats "in the order given", so bars whose first item was said
  second (words at 1.0 s and 3.0 s, indices [1, 0]) got beats [3, 3.16]
  where [3, 1] was due: the second bar landed 2.16 s after its own word.
  `4699660` spreads in time order and writes each value back to its
  element's place. **"The later moved" means later in time; the order of a
  list is not the order of speech.**
- **A word the cut lands inside is shown by the captions and was dropped by
  the beats.** `c27b9a4` tested `startMs` ≥ the caption window's start, so
  a word at 900-1300 ms on a clip whose in-point is 1000 ms gave NaN and
  the graphic dropped; `firstShownWord` counts it shown (`endMs` after the
  start) and both caption routes draw it from `clip.start`. A lower third
  on any clip trimmed mid-word would silently have had no first word.
  Since `4699660` it beats on the clip's first frame.
- **On its beat's frame is not on libass's frame.** An element arrives on
  `beatFrame(beat)` (the ceiling); libass truncates a cue to centiseconds
  and the canvas bake rounds, so a word at 2505 ms at 60 fps arrives on
  151 while both caption routes show it from 150. Equal only for words on
  a whole centisecond; `c27b9a4`'s message claimed equality, and a row now
  pins the one-frame difference.
- **A recorded mutation that cannot have been the one named.** `c27b9a4`
  listed "the duration rounded up fails 11 cases"; every duration in the
  file was a whole number of frames, so `Math.ceil` changed nothing and a
  critic got 28 of 28 passing under it, and under floor too: the rounding
  rule was unguarded. And "a gap of exactly 160 ms is left alone" (1.30,
  1.46) could not fail for its allowance, since moving 1.46 to 1.3 + 0.16
  gives 1.46 again; rebuilt on 1.85/2.01, whose difference is
  0.1599999999999997.
- **An absent field and a null field are two answers.** §6.9 step 4 says a
  counter over a Ken Burns motion "draws its dim without a hole", and
  `subjectAtOnset` returned no subject; but `GraphicSpec.subject` had no
  `null`, an absent subject is lane C's cue for the caption track's union,
  and `targets.ts` drew a hole at { x: 378, y: 768, width: 324 } through
  the zoom the rule exists to avoid. The test checked `subjectAtOnset`'s
  return, never what was drawn. `518a62f`: `subject: null` means "looked
  and took none".
- **The largest face is chosen after the crop, not before.** Picking the
  largest raw face and then asking whether it is on screen dropped the
  callout of the ordinary two-person 16:9 interview reframed to 9:16
  whenever the larger face was the one cut away (`bigOff` 0.15 × 0.3
  outside a 608-wide crop, `smallOn` in it). `subjectBoxesAt`'s
  `facesOnFrame` filters first; `518a62f` does the same.
- **Placement was built, tested in `place.ts`, and never observed from
  `applyGraphics`.** At `0f3f7a4` every apply fixture had captions off and
  no subject track, so `placeGraphic` always returned the template's first
  third, which is the placeholder the spec carries before step 6. Deleting
  `place` from the landed spec or setting `subject: null` each left
  `graphicApply`, `graphicSound` and `graphicPlace` green (83 of 83), and
  swapping the canvas's width and height also survived. `3d070ab` added
  captions that move a graphic off its first third, a callout landing with
  its subject, and a 1920×1080 file letterboxed into a 1080×1920 frame.
  **A step that returns the default on every fixture is not observed.**
- **The cap is per footage clip, so one rule's run and its own Clear can
  silence another rule's graphic.** With the cap over every graphic on the
  footage clip, a Clip-it run of energetic steps over a Direct keyword took
  the keyword's three sound slots, and Clear graphics then took the steps
  and their sounds: keyword sounds 0, 3 before (measured). Direct's Clear
  does the mirror. Neither Clear is wrong by its own words ("each Clear
  removes exactly its own graphics' sounds"). `resoundAfterClear`
  (`3d070ab`) re-places the footage clips a Clear touched.
- **Placing one graphic's sounds cannot keep a cap over all of them.**
  `5c52691` counted the cap over every graphic on the footage clip but
  placed and removed only the called graphic's sounds, so a Direct keyword
  at frame 900 sounded first, then Clip-it keywords at 300, 600 and 700
  each placed and merged, left 4 sounds where placing all afresh gives 3
  ("find again 4, switch afresh 3"), and calling it twice on one graphic
  stacked a second set. `21d316d` makes the footage clip the unit: every
  graphic's sounds on it re-placed, the old ones returned in `removed`.
- **A float tie decides a whoosh's frame under a linear ease.** Every
  interior frame of a linear move changes `progress` by the same amount,
  and rounding makes one of them "largest": `fastestFrame` gave frame 12
  for a move over local frames 3-16 (the earliest equal step is 4), and 23
  for other starts. A `motion.ease` override of `linear` is all it takes.
  `21d316d` compares within 1e-9.
- **The plan names `removeClip`; the Delete key is `deleteSelection`.**
  Wiring the follow-on edits into the remove and move actions §6.14 names
  (`removeClip`, `moveClip`, `moveSelectionTo`) would have left a graphic
  deleted from the timeline, cut, or nudged with the arrows with its sounds
  where they were. `e8f2a1f` routes `deleteSelection`,
  `cutSelection` and `nudgeSelection` too.
- **Three follow-on holes found only by the piece's critics** (`69e677c`):
  a marquee Delete of a graphic AND its own sound filtered the sound out of
  the followers (it was already in the ids), so the early return skipped
  the sweep and the file it brought stayed in the pool with no clip, which
  neither Clear can take later; the timeline's drag calls
  `moveSelectionTo` on every pointer move, so a graphic dragged to frame 0
  and back trimmed its whoosh's head at 0 and never gave it back (27/0/8
  became 30/3/5, where a fresh placement gives 27/0/8); and `setGraphic`
  with no library returned `removed: []`, leaving the old tick on frame 78
  with the beat moved to 90.
- **A held zoom key is a step, and a rebased key names a time off screen.**
  `render/keyframes.ts`' `eased` returns 0 for `'hold'`, so the segment
  after a hold key is flat and the zoom jumps on the next key's frame.
  `1a14bd4` read every span between keys of different value as a punch,
  backwards for a hold: keys {0: 1 hold, 1500: 1.2} dropped a counter at
  frames 300-360 "over a zoom punch at 0.0 s" and kept one on frame 1500,
  over the jump. A head trim rebases keys to negative frames
  (`rebaseAnimation`), so a move named from its first key said 9.0 s when
  it is seen from 10.0 s, or −2.0 s. `ac79a1e`: a hold punches only on
  the next key's frame, and a move is cut to the frames its footage clip
  is on screen.
- **Onsets 6 s apart are not 6 s apart in a double.** For 191 of the start
  frames 0-2999 at 30 fps, s/30 + 0.5 and (s + 180)/30 + 0.5 differ by
  less than 6 (frames 51 and 231 among them); the budget's 1e-6 s
  allowance was unexercised (its removal survived) until `ac79a1e`'s case.
- **Equivalent mutants recorded as second guards.** `clearGraphics`'
  `forGraphic` clause, its "Graphic sounds" name check and its
  `!t.director` check each survive removal, because every graphic sound
  carries its graphic's rule and a clips-rule sound sits only on a
  "Graphic sounds" lane; `placeGraphic` or `subjectAtOnset` given the
  project before the run survives while placement ignores other graphics.
  Kept as written, unguarded, not worked round.
- **A guard over the source tree caught innocent code.**
  `graphicGuards`' "nor does any other file under src/" fails on a hand-
  spelled self-drawn list; `budget.ts`'s `!c.graphic || c.graphic.data…`
  matched its `c.graphic || c.graphic` pattern and failed `1a14bd4`'s
  first full run. The line reads through `const spec = c.graphic`; the
  guard is unchanged, and may catch other innocent code later.
- **A shared temporary path is not private.** A fixer backed its mutation
  files up into `$TMPDIR/orig`, which turned out to belong to another
  session, so `targets.ts` stood mutated for a moment; it was restored
  from the copy and every mutation re-run against a dedicated path. As
  T2a found, parallel critics in one tree also leave scratch test files:
  one critic's full run went red only on the other's
  `tests/planholes-critic.test.ts`.

### Phase 2, lane T2b, 2026-11-11

`CLIPS.md` §6.6's T2b Built note, with dated notes in §6.7, §6.9 and
§6.14. Read from the twelve commits (`226cdb0` … `71db0a7`), the build
workflow's journal (`wf_4812e7bc-b11`: five builders, ten critics, five
fixers) and the session's reads on the Mac. Every figure is vitest in
node, each input probed by a critic on the commit named and pinned since,
except the census, read on screen; **no real model was asked**: every ask
is injected. Only what cost time or would not be guessed:

- **Rule 10 spaced a number that was never on screen.** `settleGraphics`
  applies §6.7's spacing "so the eval counts what the app would place",
  but `0f28dfa` spaced and counted proposals too, while `applyGraphics`
  sets proposals aside BEFORE its budget. Measured: a YouTube talk 'We
  signed 40 clients this year.' then 'Keep it simple always today.', a
  counter on the 40 and a keyword on "simple": the counter settled as a
  proposal, and the keyword was dropped "within 6 s of the one before".
  On every YouTube clip every number is a proposal, so true keywords,
  quotes and steps near a number vanished, and pressing Drop on the
  number left nothing. `db4b46d`: a proposal is neither spaced nor
  spacing; Keep places it through the budget. (Since 2026-11-15, try-out
  1, `d3daf1e`, settle spaces nothing at all; the try-out subsection
  below.)
- **A run that asked nothing named a model.** `pairSettled([])` gave
  `baseline: false`, so `decisionForGraphics` wrote the caller's model
  into a record of a run with no windows (a critic's scratch test); the
  eval could not tell an empty run from a model's. `db4b46d` made
  `baseline` `parts.every(...)` (true for none). Then piece 3's critic
  found the store still WROTE such a record, in two scratch inputs:
  Direct over a shot whose every word was moved 100 s past it asked
  nothing and appended a `{ id: 'baseline', runtime: 'none' }` graphics
  record; Find pressed again on a clip whose transcript had been removed
  asked nothing, yet wiped the clip's two Clip-it graphics and appended
  the same record with "Graphics: 0 placed". `f52e11f`: `holdsSpeech`
  first; nothing asked, cleared or recorded (its tests add the 100 s
  shift to Find as well).
- **A retimed clip's note dropped a graphic twice.** `graphicDropsOf`
  expands the one retimed note to every graphic of the run on that clip;
  a graphic already dropped for its own reason (a wrong asset) came back
  a second time for the retime: three drops for two graphics (measured).
  `db4b46d` skips a graphic with its own drop, in either order of the two
  notes. The clip filter of that loop was right but unguarded: removing
  it left 283 of 283 green until a second, un-retimed clip was added.
- **A drop read off the wrong index passed because two graphics drew the
  same thing.** `dropsOf` reads the graphic's index off the problem's path;
  `const i = 0` left 283 of 283 green, since the kept and the dropped
  graphic were both counter "40". Fixed in the test (the dropped one is a
  ring "70%"), not the code.
- **A Speaker with spaces drew two names.** `setSpeaker` stored ' Ana ' as
  typed, the lower third drew ' Ana ', and `settleGraphics` drew the quote
  'Ana' (it trims); a later `setSpeaker('Bea')` renamed the lower third and
  left the quote on 'Ana', unrebaked, since it compared against the
  untrimmed name. `f52e11f`: stored, compared and drawn trimmed.
- **A rate change moved a graphic nobody reframed.** `7a35dfd` put §6.9's
  `place.auto` recompute in `rebakeGenerated`'s graphic arm, where the
  plan put it; `setFrameRate` calls `rebakeGenerated` too, so
  `setFrameRate(25)` turned an auto `'top'` over a talk shot with no
  captions and no subject into `'middle'`. `f52e11f` moved it into
  `setAspect`'s own update (and kept the reframe's in `rebakeFollowed`).
  **A shared rebake arm runs for every caller of the rebake.**
- **A fixture moved to keep a test green hid the path under test.**
  `7a35dfd` moved `graphicStore.test`'s `rebakeFollowed` fixture into the
  middle third so the new recompute moved nothing there, which left the
  reframe's recompute observed by no case: forcing its `moved` false left
  72 tests green across four files until `f52e11f` added a reframe case.
- **The state's notes were written in place.** Direct's `lastDirection.problems`
  WAS the `notes` array the graphics pass then pushed into, so the
  pass's own `set(…problems: [...notes])` could be deleted with every
  test green (`toContain` saw the in-place push). `f52e11f`: the spine's
  record takes a copy.
- **The census stub's first word was a label.** The Transcript tile draws
  every transcript word as its own text node, and the census matches whole
  text nodes, so the stub sentence "Keep it simple today." made a second
  "Keep" beside the button: rendering the panel over the harness run
  counted 2 where the fixture, reasoned from the code, said 1 (critic,
  `renderToStaticMarkup`). `64adaed`: "Make it simple today.", and a case
  counts every row's label over the whole rendered tile per source. Read
  on screen at `d33d5b4`: 907 checked, 0 missing.
- **The Hindi danda was read as a drawn mark.** `claims.ts`' `WORD_TRAIL`
  lacked '।' and '॥', which `BREAK_CHARS` and `SENTENCE_END` hold: a whole
  Hindi sentence quoted verbatim returned "'…जोड़े।' draws '।', which the
  transcript cannot ground", so the validator dropped a true Hindi quote
  and the dock warned. The same check on a whole Telugu sentence passed.
  `d33d5b4`; its case fails without the fix and with only '।' added.
- **`approximate` is a YouTube word, and 'und' is "root".** `226cdb0`
  read `approximate` first for every transcript (`{ model: 'faster-whisper
  small', approximate: true }` gave `'youtube-lines'`); `44024d9` reads it
  only inside a `youtube-` model, as §6.6 words it. And
  `Intl.DisplayNames('en')` names 'und', `parseJson3`'s default language,
  "root" on this machine's ICU, so the prompt's last line read "Write all
  copy in root, in its own script."; 'auto' gave "auto", and '' gave
  English. `44024d9`: no language named for those three.
- **The OpenAI retry was the same request with more room.**
  `openaiRequestBody` never sends `think`, so on LM Studio, every eval's
  configuration, `askStructured`'s "retry with thinking on" changed only
  `maxTokens`. `c4a4395` appends "Answer with the JSON object only." on a
  first result whose provider is `'openai'`; `think: true` still rides
  along, unsent.
- **A shortened graphic draws a number never said.** A counter `{ value
  '40' }` with a beat at 3.5 s and 4 s long, typed down to 2 s in the
  dock's Seconds, draws '39' on frames 50-59 through `drawListAt` (the
  count never reaches its beat); steps or bars cut below a later beat
  lose rows and those rows' sounds. Clamped only to the template's bounds
  at `becf32e`; `d33d5b4` warns under Seconds (never blocks) below
  `graphicSeconds`, §6.2's reading hold.
- **The shape swap was proved equal before it was made.**
  `graphicsSchema(menu, { constrained: false })` with its descriptions
  stripped deep-equals the old hand-written `graphicsAnswerShape()` for
  menus offering `['callout']`, the six, and none (a scratch test, not
  kept); `graphicsValidator` and `claims.test` ran 243 before and 243
  after, the sorted case lists identical. Possible only because the
  answer object carries every field for every menu.
- **Survivors that looked like coverage.** A proposal's Drop wired to
  Keep (which would PLACE the unchecked number) left 94 of 94 green until
  `64adaed` pressed it; the busy guard's removal failed only by a 120 s
  timeout until the second press was raced (56 ms); Direct's rebake of
  its landed graphics could be removed with the suite green, since the
  bake was mocked as `async () => null` with no recorder. Each is pinned
  now.

### Phase 2, lane T4, 2026-11-14

`CLIPS.md` §6.10's T4 Built note, with dated notes in §6.6-§6.9, §6.11,
§6.12 and §6.14. Read from the ten commits (`c594dda` … `73c6f69`) and
`4450e3d`, the two build journals (`wf_04f9108a-9cf`: five builders, ten
critics, five fixers; `wf_ff59b393-4fe`: the Indic rule's builder, two
critics, fixer) and the session's reads on the Mac and on the harness page
(Chrome 156 in the Browser pane, the harness's empty font catalogue). The
node figures are vitest, each input a critic's or a builder's on the commit
named; **no real model was asked**. Only what cost time or would not be
guessed:

- **Phase 1's "narrower" reading, taken to a phrase, failed 10 of 18
  fixtures with the drawing right.** `fba3632`'s `readIndicItem` reused
  phase 1's one-cluster reading (any virama a conjunct; the whole string's
  advance against its non-mark code points') over a template's whole
  text item. On the page, `{ indic: true, templates: [the eight] }`: 55
  rows, 41 PASS and 14 FAIL; by fixture 8 PASS and 10 FAIL, every failing
  row on "NOT narrower" alone, while on all 55 the painter equalled
  `drawTextOnto` (max 0) and the whole drawing differed from the per code
  point one (means 43-65 over the ink). A phrase's spacing vowel signs
  carry advance, so it is rightly wider than its bare letters, and a
  word-final virama (three Telugu fixture words) is no conjunct. Measured
  per conjunct in the same page (a plain canvas, 48 px, the fallback): 22
  of the 55 items hold one, and in all 22 every conjunct is narrower (37.2
  against 74.7; 49.6 against 60.4; 24.7 against 43.4; 42.9 against 50.6;
  …). `4450e3d` reads each conjunct alone (`conjunctsOf`): 55 of 55 rows
  and 18 of 18 fixtures PASS; phase 1's ten clusters read as before, and
  శ్రీ now measures its conjunct without the vowel sign, 68.4 against
  145.6, as phase 0's whole-cluster line does. The builder had expected
  18 PASS without running a browser. **A reading proved on single
  clusters is not a reading of text.**
- **The bake is not always pixel-equal to the preview at a soft edge, and
  which case shows it moves.** `{ templates: [the eight] }`, two runs: every
  case inside `TEMPLATES_BAR`'s mean of 1 level over the ink (largest mean
  0.162), but maxima above 0. Stable: steps-te and steps-connected-te on
  the box route only, max 19 and 20, then 17 and 19 (means 0.10 and 0.16),
  the canvas route 0; probed alone (steps-te frame 15), 10,320 differing
  pixels, all in x 239-559, y 194-263 (the Telugu title's row), the
  largest alpha gap 11 and premultiplied gap 11, 5,606 of them at alpha ≤
  32: the class of phase 1's Mac box-route residue (text-indic p = 0.5
  max 26, above). Moving: run 1 had bars-en max 60 on both routes (mean
  0.098; 6,345 and 15,300 pixels at frames 15 and 102), and a fresh bake
  of bars-en frame 15 probed alone read 0 differing pixels on both
  routes; run 2 had bars-en 0, quote-hi 18 on both routes (mean 0.028)
  and steps-connected-en 64 on the box route (mean 0.000); counter-hi 1
  and callout-hi 2 on the box route in both. Not explained further; a
  maximum bar would fail at random here.
- **The tick's onset holds in the AAC, pre-echo and all, on both builds.**
  `graphic.int`'s stand-in tick (a 20 ms 1 kHz tone, peak at its onset)
  read twice, in the plan's own `[aout]` before the encoder and in the
  exported AAC, the onset the first sample past 0.1 of the read's own peak
  after 0.1 s below it. On the Mac at `4f2b025`: 1.00002 s and 7.00002 s,
  0.021 ms (one sample) late, in both reads; in the 10 ms before each
  onset `loudnorm` rings up to 0.0017 of the peak in the plan's audio and
  the AAC's pre-echo reaches 0.0095, a tenth of the threshold. The 2018
  Windows build's AAC was the one reading not seen before the push: run
  43573261749 is green on `windows-latest`. A threshold relative to the
  read's own peak is what makes the reading blind to `GRAPHIC_SOUND_DB`
  and `loudnorm`'s gain; levels are M18's.
- **The plan's two placement cases could not kill the plan's own
  placement mutation.** "Placement ignoring the caption's third"
  (`excluded = new Set()` in `placeGraphic`) passes both §6.11 cases,
  the face in the middle with the captions at the bottom and no track,
  because in each the third it would choose is free of the captions
  anyway. `4f2b025` added the face in the middle with the captions at
  the TOP (expected: bottom), the only case that fails under it (3
  cases). Likewise both footage clips had their in-point at their start,
  so a `graphicBeats` that dropped the in-point offset passed
  `graphic.int`; `73c6f69` moved clip b's in-point to 165.
- **A number said over several words slipped past Keep when only one of
  its words was unsure.** `proposalOf` read the one word `bind` records
  for a number claim, its value token. A critic's input: 'We raised 1.2
  million dollars for the charity.' with 'million' at confidence 0.3,
  found with no model, landed counter `$1200000` with no proposal; 'Only
  40 % of couples came back.' with '%' at 0.3 landed ring 40%. `49df60f`
  reads every word of the number's span (`numberWordsAt`), T2a's file
  fixed in T4 because §6.12's bar forbids the hole. The property case had
  marked only tokens with a digit as unsure.
- **`credentialsIn` read words, and a wedding says "bearer".** `477918a`
  matched `/\bbearer\s+…{12,}/` and `"headers"\s*:` over the file's text,
  and the eval asserts it on `requests.json` and `results-graphics.json`,
  both holding the transcript: `credentialsIn` of 'The ring bearer
  responsibilities were clear.' returned `['a bearer token']`, which would
  fail STEP=prepare on an ordinary wedding fixture, and an answer's
  `headers: 'x'` string gave 'a headers field'. `a3327d9` parses the JSON
  and flags fields; a bearer token only as a whole string value of 16 or
  more token characters with a digit.
- **The baseline's flat list came back a tree, and the fix had to be in
  `tree.ts`.** On nested-en-1 ("First, the plan, which has two parts: …
  Second, the shoot itself. Third, the edit.") `c594dda` gave plan, shoot
  itself, edit with parents [-1,0,0]: `treeParents`' rule 2 read "two
  parts" after the plan and nested the next two items, which the speaker
  had counted off as "Second" and "Third". Making the baseline's parents
  flat changed nothing, because `validateBaseline` throws a steps
  graphic's parents away and recomputes them with `treeParents`; a model
  answer listing the same three items got the same false tree. `530c3b6`:
  a count whose next items include one opened by an ordinal (within 3
  tokens) nests nothing. Since then the baseline matches none of the
  three English nested fixtures, as found: nested-en-1 and 2 give three
  flat items each, their children said inside a parent's sentence where
  no ordinal opens them, and nested-en-3 none, its sentences opening with
  "The".
- **The baseline route did not check a value's drawn length.**
  `c594dda`'s counter for 'We raised 1.2 million dollars for the charity.'
  was '1.2 million dollars', 19 characters: `validateBaseline` kept it and
  it landed, while the same graphic as a model answer was dropped, "is 19
  characters, at most 16 are drawn". `530c3b6` falls back to rule 4's
  digits, '$1200000', and to no graphic past that. A sign said apart, '40
  %', was dropped as "not one number" until the same commit joined it.
- **Assertions that would have failed when the owner's files land, and a
  count that could not fail.** `477918a`'s reader case pinned the repo's
  folder as holding no `eval-*.json`, `0b2c763` marked every eval
  transcript a true talk (§6.10 puts traps in it) and floored every
  transcript fixture at one baseline candidate (the baseline gives a
  Hindi or Telugu nested talk none: a scratch one built from
  `specs.json`'s steps-hi printed 0): each red on the day the owner adds
  a file, fixed in `a3327d9` and `49df60f`. And `graphicBudget`'s "cases ≥
  files" could not fail under its own mutation, since `specs.json` alone
  gives 20 cases against 4 files; `49df60f` counts per kind ("transcript
  cases: expected 0 to be greater than or equal to 6").
- **The bar constant's anchor matched twice.** `TEMPLATES_BAR` and
  `PRIMITIVES_BAR` hold the same text, so a mutation anchored on `{
  bakeMeanLevels: 1, heldMean: 0, outsideAlpha: 0 } as const` matched
  both; a critic re-anchored on `export const TEMPLATES_BAR = {` before
  running it. And two tests certified bugs: `fba3632`'s save line printed
  `copy(r.look.key)`, a field `LookResult` does not have (its keys are
  `keys`), and a test asserted that text; `67fb97c` builds the line from
  `BLIND_KEY_FIELD`, held to the result types by a typed guard. And
  `c594dda`'s `baselineGraphics.test` pinned nested-en-1's false tree
  (parents [-1,0,0], 'shoot itself' and 'edit' drawn as the plan's two
  parts) as expected; `530c3b6` fixed it in `tree.ts` and re-pinned it
  flat.

### Try-out 1, 2026-11-15

`CLIPS.md` §6.12's "Try-out 1, 2026-11-15", with dated notes in §6.6,
§6.7, §6.9 and §6.10, and `SIDECAR.md`'s ASR. The owner's recording
(77.93 s, English) through Find graphics with no model; read by the
session from the project's autosave and a scratch run, then the fifteen
commits `dd60e4d` … `81db7ca`, the two build journals (`wf_9abb2c69-452`,
`wf_3067a2e8-88f`) and the session's reads on the harness page. Only what
cost time or would not be guessed:

- **faster-whisper splits a grouped number and a percent sign into words
  of their own.** small, int8, on the owner's English: "$2" + ",500.",
  "$1" + ",200", "$10" + ",000,", "40" + "%", "18" + "%". The validator's
  reader closes a number at the comma, so "$2" ",500." read as $2 and a
  bare 500: the baseline's counter would have drawn "$2 · cost", and the
  captions drew "$2 ,500." and "40 %". The join (`joinSplitNumbers`, in
  main before the segments) takes a tail only when the joined word reads
  as ONE number to that same reader, so "2019" ",000" and "$2," "500"
  stay apart; 175 words became 165. Saved transcripts keep the split.
- **A window's spacing cannot see what will hold room when the graphics
  land.** Settle spaced each 24-sentence window alone, "the earlier one
  stays": the ring at 10.04 s lost to the keyword "watching" at 5.4 s and
  the counter at 21.3 s to "calendar" at 18.0 s; at landing the budget,
  which sees the lower third, dropped "watching" for it. The ring had lost
  its room to a graphic that never landed. A window cannot see the lower
  third, the placed graphics, the other windows, cards or zoom punches,
  so no rule inside settle could have been right; `d3daf1e` leaves room
  to the budget alone, a keyword yielding to any other template.
- **The templates do not lay out at a tile's few pixels.** The Library's
  tile faces were first laid out at the tile's own size, 95 by 53 px on
  the harness page: the Bars face drew NO item and every other face set
  its lines on top of each other, because the templates lay out for a
  video frame. The one test of the face asked at 320 by 180, a size no
  tile used, and passed. `81db7ca` lays every face out at 1280 by 720 and
  scales the inked part into the tile; on the page all seven ink.
- **A store rule and the tile read "listed" two ways.** Pressing **Add
  graphic from these words** on a refused sentence lists its row; Add
  places it; Undo takes the clip away and the tile shows the row again,
  since it lists a row whose added clip is gone. The store's "already
  listed" check read `addedAs === undefined` alone, so a second press on
  the same sentence listed a SECOND row for the same refusal. Seen on the
  harness page, not in the suite; `c29a5dd` reads it the tile's way.
- **The census found a second control under one title.** The full census
  at `c29a5dd` reported the row "Transcribe this clip first — graphics
  are found in its words" ambiguous, 2 on screen where it counted 1: the
  new button is greyed with Find's title on a clip with no transcript.
  `8b1f2a8` sets the row's count to 2; read again, missing [], 912
  checked, 8 skipped.

### Phase 3, 2026-11-18 to 20

`CLIPS.md` §6.16's six piece notes and §6.11's phase-3 notes. The
fourteen commits `31e83b2` … `2236a00`, the three build runs' reports
and the session's own reads. **What was NOT read**: nothing below was
read in the development app (Electron) and nothing on the Surface; M20
(`{ screenCard: '<path>' }`, a real 1080p recording, the development app
only) was run by no one; M13's framemd5 over real title frames is the
development app's and was not read. **Every figure below was read by the
session on the harness page** (`http://localhost:5199/harness.html`, the
Browser pane's Chrome, WebGL on), **on the Mac**, at a 540×960 frame
unless it says 1080×1920. So no reading here meets phase 3's exit
(§6.12), and M7's route is not chosen. The suite around them, on the Mac,
each written to a file with its exit code read first: at `b2d19f4`
typecheck 0, 358 files and 5733 tests passed, build 0; at `a74576d` 360
files passed and 5 skipped, 5815 tests passed and 66 skipped; at
`61365a4` and at `2236a00` 361 files passed and 5 skipped (366), 5865
tests passed and 66 skipped (5931). CI green on `windows-latest` and
`macos-15` at `b2d19f4`, at `a74576d` (run 44473422718) and at `2236a00`
(run 44727055616, jobs 136257020490 and 136257020772, no annotation).

- **`await window.__forgeGraphicCheck({ compositor: true })`**, the
  harness page, the Mac, 2026-11-18 at `b2d19f4`, read again unchanged on
  2026-11-19 and 20: PASS. Every route against painter A mean 0.000, max
  0; the edges max 2, edge pixels 94470 and 1788, and 89883 and 1059, on
  a fresh page (one long session once read 94412 for the first: the bars
  pass both ways; not reproduced, cause unknown). `info.memory`
  geometries / textures back to 0 / 0 after `dispose()`. With WebGL
  pretended missing: `createCompositor` null, notes `["drawn flat: 3D
  needs WebGL, which did not start on this computer"]`, the frame against
  the flat twin mean 0.000 max 0, the preview marked drawn flat: true.
- **`await window.__forgeGraphicCheck({ glow: ['unreal', 'quad'] })`**
  (M7), the harness page, the Mac, read 2026-11-20:
  - route `unreal`: alpha at the frame's corners max 0 over 1024 px; alpha
    beyond the reach (24 px; information only on this route) max 27 over
    468476 px; the glow outside the shape max 86 over 19584 px; by
    distance (0, 24] 86, (24, 48] 27, (48, 96] 16, (96, ∞] 7; over a
    half-opaque panel 0 of 518400 px with colour above alpha; the base
    against painter A mean 0.000 max 0; 2.90 ms a frame (median of 30);
    memory 0 / 0 → 0 / 0; PASS.
  - route `quad`: corners max 0 over 1024 px; alpha beyond the reach (24
    px) max 0 over 468476 px; the glow outside the shape max 121 over
    16252 px; by distance (0, 24] 121 and 0 beyond; panel 0 of 518400;
    base mean 0.000 max 0; 2.60 ms a frame (median of 30); memory 0 / 0 →
    0 / 0; PASS.
  - quad against its CPU reference (`glowReference`, at most 3 levels):
    strength 1, alpha 0 colour 0, the glow outside the shape 121
    (reference 121); strength 2, 217 (reference 217); PASS.
  - The same call on 2026-11-18 read 4.3 ms (quad) and 3.1 ms (unreal):
    the ms figures move from run to run; both dates' are recorded, neither
    is the truth.
  - "M7 on this machine: unreal and quad pass." §6.16's rule takes
    `unreal` only if it passes on BOTH machines, else `quad`; the Surface
    is not read, so `GLOW_ROUTE` stays `'quad'` and both routes stay in
    the tree until M7 is read there, then the loser is removed.
- **`await window.__forgeGraphicCheck({ focus: true })`**, the harness
  page, the Mac, at `b2d19f4`, 2026-11-18 (read again unchanged 2026-11-19
  and 20): radius 0 against painter A mean 0.000 max
  0; radius 10 px over the stripes ({x 138, y 368, width 246, height
  224}) max 145 mean 25.497; the frame's border alpha at least 255; PASS.
  By the session's eye at 3× zoom the 13-tap blur shows steps, a look item
  for the owner.
- **The census at `b2d19f4`** (`await window.__forgeCensus()`, the
  harness page, the Mac): missing [], 924 checked, 9 skipped.
- **`await window.__forgeGraphicCheck({ depth: true })`**, the harness
  page, the Mac, 2026-11-19 at `a74576d`: "depth verdict: PASS" over 12
  cases. The plain variants (counter-en and ring-en under `clean` ×
  tilt, parallax, dolly, focus): settled against the flat twin max 0; 31
  moving frames; 11 off flat for tilt, parallax and dolly and 15 for
  focus; the last camera exactly {tilt 0, yaw 0, dolly 0, focusPx 0}. The
  heroes (counter-en and ring-en under neon and under energetic): the
  base against the flat twin mean 0.000 max 0 (the glow left out); glow
  radius 10.8 px; beyond its 11 px reach from the glowing item's ink,
  alpha added 0, colour off by 1 (over 473582, 484029, 510110 and 510110
  pixels, as read 2026-11-20). 0.1 to 0.6 ms a frame through
  `paintDrawList3d` (CPU submission only).
- **How the depth option came to read the glow that way** (the session's
  `a74576d`, a finding that cost time). At `cf5aed2` the option FAILED on
  screen under energetic, "no pixel beyond the glow's reach was read": it
  measured the reach from ALL of the flat twin's ink, and energetic's dim
  fills the frame, so nothing lay beyond it. Read from the glowing item's
  own ink it failed again, "the glow adds 1 beyond its 11 px reach": every
  differing pixel sat on base ink, alpha identical, colour off by 1, up
  to 167 px from the item, where no 11 px glow reaches: rounding between
  the with-glow and without-glow passes, which leave the compositor by
  different routes, not the glow. So `glowBeyondReach` (`depthMeasure.ts`)
  reads alpha (bar 0, M7's) and colour (`DEPTH_BAR.outsideColourMax` =
  `COMPOSITOR_BAR.colourMax` = 2, route two's own) apart, and fails when
  no pixel beyond the reach was read. `tests/renderer/depthMeasure.test.ts`,
  9 tests; eight mutations, all killed.
- **`await window.__forgeGraphicCheck({ screenCard: true })`**, the
  harness page, the Mac, 2026-11-19 at `a74576d`: "screen card verdict:
  PASS" over 4 cases (Tilt in and Pull back, under `clean` and
  `energetic`): `L` 30, 46 moving frames, 30 off flat; the camera at `L`
  all 0 and none after; frame 0's card opacity 0.0000 (Tilt in) and
  1.0000 (Pull back); the landing against a plain `drawImage` mean 0.000
  max 0 over 159728 pixels; at `L + 1` alpha inside the hole 0; the dim
  outside 89 under `clean` and 128 under `energetic`; frame 3 against `L`
  max 226; Pull back drawn flat: frame 0 is 1.363 × the box, its ink 0.0
  px off the centre of a box 240 px low. compositor, glow and focus
  PASS with the figures above. The census: missing [], 942 checked, 10
  skipped.
- **The session's eye on the sheets**, 2026-11-19 (no rating; the look is
  the owner's): the moves are subtle and fast; focus shows the label soft
  then sharp; the hero's halo sits on the counter's value and the ring's
  arc; Tilt in fades in tilted and lands flat with the hole at `L + 1`;
  Pull back starts at 1.35× and shrinks onto the box.
- **`await window.__forgeGraphicCheck({ screenCard: true })` with the
  edge sweep**, the harness page, the Mac, 2026-11-20 at `61365a4`, then
  `2236a00`: "screen card verdict: PASS" and "edge sweep verdict: PASS
  over 1 glowing style". The four cases as above, except under
  energetic: 211 moving frames (was 46), and the hole and the dim read on
  the held frame 210 (alpha inside the hole 0, outside 128..128), because
  on `L + 1` the sweep's glow reaches into the hole by design; ms a frame
  through `paintDrawList3d` 0.1 (three cases) and 0.9 (Tilt in under
  energetic, the first glowing case) over the first 46 frames. "edge
  sweep under energetic: drawn on frames 31..209 of 211 moving (L 30, N
  180); frame 40 carries 2 strokes; the frame after the loop against the
  held card max 0 (dim, bezel), the loop's last against it max 255; @40
  glow radius 10.8 px, beyond its 11 px reach from the sweep's ink alpha
  added 0 and colour off by 0 over 514454 pixels, with against without
  max 255, the glow left out against painter A max 0 mean 0.0000, alpha
  inside the hole 66 (no bar); @120 … over 515676 pixels … max 0 mean
  0.0000, alpha inside the hole 57 (no bar); 0.1 ms a frame through
  paintDrawList3d over the sweep's 179 frames". The sheet, frames 31, 40,
  53, 75, 98, 120, 143, 165, 188, 209, 210, by the session's eye: a short
  highlight, split across the top-left corner on 31 and 40, running
  clockwise, at the bottom-right corner on 120, gone on 210; under
  energetic it is WHITE (255, 255, 255: the style's accent as painted); at
  a third of the size the glow's halo is barely visible; no seam was seen
  at the corner. The look is the owner's to rate.
- **The hero's landing**, a line of `{ depth: true }` beside its verdict,
  the harness page, the Mac, 2026-11-20. As piece 6 built it (`61365a4`),
  frame 10 (route three) against frame 11 (route two), "the glow's own
  change": counter-en under neon mean 10.342 over 34647 pixels, max 255;
  counter-en under energetic 10.949 over 24585, max 157; ring-en under
  neon 0.495 over 6369, max 255; ring-en under energetic 0.667 over 6379,
  max 71. Against the proposed `HERO_LANDING_BAR` (mean ≤ 0.5, max ≤ 16)
  all four read OVER, with NO pop on screen: a counter's digits and a
  ring's arc still change between the two frames, so neighbouring frames
  differ by design, and the first reading misleads. The session's
  `2236a00` draws the last moving frame twice, as it is (route three) and
  with its camera taken off (route two), and holds the bar against that
  pair (`HeroLandingReading.same`): counter-en under neon, camera tilt
  0.00029574805690568695°, mean 0.000 over 34575 pixels, max 0, within;
  ring-en under neon, the same camera, 0.000 over 6348, max 0, within;
  counter-en under energetic, camera tilt −0.08559196216977583° (the
  style's ease overshoots), mean 0.321 over 24485 pixels, max 20, OVER
  (by max); ring-en under energetic, the same camera, mean 0.432 over 6359
  pixels (6355 by route three, 6354 by route two), max 16, within. The
  line stays out of the depth verdict; the bar is a proposal.
- **`await window.__forgeGraphicCheck({ readback: ['drawImage',
  'readPixels', 'readRenderTargetPixelsAsync'], frames: 120 })`** (M12),
  the harness page, the Mac, 2026-11-20, counter-en as the hero under
  neon at 1080×1920: `drawImage` to pixels p50 19.40, p95 21.70 ms, to
  PNG p50 30.30, p95 33.10 ms; `readPixels` to pixels p50 29.20, p95
  34.00, to PNG p50 39.90, p95 46.30; `readRenderTargetPixelsAsync` to
  pixels p50 34.20, p95 38.70, to PNG p50 45.10, p95 49.70. Each: its PNG
  against its frame alpha off by 0, colour by 1, over 157792 pixels,
  114789 of them at a partial alpha: keeps straight alpha: yes. "readback
  verdict: fastest at p50 that keeps straight alpha drawImage; by the
  rule (drawImage unless another is at least twice as fast) drawImage".
  The bake is unchanged; the Surface is not read.
- **`await window.__forgeGraphicCheck({ bake3d: true })`** (preview =
  export, M13's twice-bakes, disposal), the harness page, the Mac,
  2026-11-20, under a minute: "bake3d verdict: PASS over 13 cases". Every
  case baked = moving (31 for the counter and ring cases, 46 for the card
  under `clean`, 211 under `energetic`); the Preview against the export,
  and the harness's frames against it, mean 0.000 max 0 at EVERY frame
  read (@8, @15, @23, @30 for the counter and ring; @2, @8, @15, @30,
  @31, @45 for the card under `clean`; @2, @8, @15, @30, @31, @40, @120,
  @209, @210 under `energetic`); each "drawn in 2.5D (the Preview held a
  compositor on every frame that asks for one, the bake recorded no WebGL
  note)". Baked twice byte-equal: counter-en hero under neon 31 of 31
  PNGs; the screen card Tilt in under `clean` 46 of 46; under `energetic`
  211 of 211. "bake3d memory: … 0/0 → 0/0" for the three M13 cases and
  the whole option. On the harness page the "files" are the harness
  bridge's, not real title frames: M13's framemd5 over real files is the
  development app's, not read.
- **The census at `2236a00`**: missing [], 942 checked, 10 skipped, 59840
  ms. compositor, glow and focus PASS with the figures above.
- **The census's console error, traced 2026-11-20**, settled only on
  screen. After a census on the
  harness page the console showed `Access to image at
  'forge-media://local/' … blocked by CORS policy`, `net::ERR_FAILED` and
  `ERR_UNKNOWN_URL_SCHEME`, not seen at `b2d19f4`; the builders and
  critics of run C could not settle it by reading. The session overrode
  `HTMLImageElement.prototype.src` (and `setAttribute`) before
  `__forgeCensus()`: the only `forge-media:` image asked for in the whole
  census is
  `forge-media://local/?p=harness%3A%2F%2Fgraphic-<id>.seq%2F00000.png`,
  set twice, from `Preview.tsx`'s image loader for a graphic clip's baked
  asset (`crossOrigin` `'anonymous'` the first time): the harness
  bridge's stand-in path for a baked sequence (`harness://…`) wrapped by
  `mediaUrl`. Chrome's message drops the `?p=` query, so it READS as an
  empty path. It appears since the census gained a baked graphic recipe.
  Harness-only: in the app the path is a real file and `forge-media` is a
  registered scheme. No app fix was made and none is owed. The leads the
  agents listed, `Preview.tsx`'s `planeFor` and `threeShared.ts`'s
  `textureFor` with an empty path, were NOT what fired.

## 63. Reading luma as gray stretches the limited range, and so does a PNG between (2026-11-25)

For `docs/CLIPS.md` §7.7 (step 4's render check,
`tests/integration/bestClipsCard.int.test.ts`, piece 5, `131cefe`).
Measured by piece 5's builder on the development Mac's bundled ffmpeg (the
4.1.5 darwin-arm64 package, reporting 4.4), while building the check;
written here from its report and the test's own comments.

- **`-pix_fmt gray` on a yuv420p file stretches Y's 16..235 to 0..255.**
  The check's source draws a ramp in Y with `geq` (`lum=16+(X-160)*219/320`
  between columns 160 and 480, `cb=128:cr=128`), encoded lossless
  (`libx264 -qp 0`, yuv420p), and every reading decodes to raw `gray`. Y
  43, 70, 125 and 180, at columns 200, 240, 320 and 400, read **31, 63,
  127 and 191**: (Y − 16) × 255 / 219, the limited range taken as video
  range and expanded. So a level read as gray is not the Y that was
  written: the check turns a reading back into a column with
  `columnOf(gray) = 160 + gray × 320 / 255`, the stretch undone, and the
  centred crop's left edge, middle and right edge then read within its 4
  columns (the builder's worst left edge: 2.2).
- **A PNG between stretches the levels the same way.** Measured by the
  builder: a ramp drawn to a PNG and fed in read **30 for the 43 expected**
  at column 200, the levels carried to full range by the round trip.
  So the check draws the ramp in Y by `geq` on every frame, as it draws the
  frame-index bars, with no PNG.
- **The Windows build**: not measured by hand. CI's windows-latest job
  passed at `d6000ed` (run 45658046940) with this check in its suite, on
  the 2018 ffmpeg; its readings are in the job's log, which needs a sign-in
  and was not read. That is all that is known of it there.

## 64. Music under talk and a dissolve between two clips of talk: what the clip maker measured (2026-11-30)

For `docs/CLIPS.md` §10a, lane 4 (`1625770..42fd5a4`). The song Clip it
lays is ordinary audio clips on a track marked to duck, at one level
(`MUSIC_LEVEL` 0.35), faded in (0.3 s) and out (the Director's 0.6 s),
repeated as overlapping clips; its dissolve is `anchorTransition`'s overlap
(§23); nothing new reaches ffmpeg (`CLIPS.md` §13).

**Real sound, read by the session on the development Mac** (a one-off test
kept outside the repo, its outputs not kept): the owner's own 38-second
Telugu voiceover as the talk, two cards butt joined, the lane's own
functions called in the store's order, the real render plan, the song
alone got as the render with the song minus the render without it. Not
the app, not a press of Clip it, not the Surface.
- **The level against the voice**, the song at 0.35 under it: a voice at
  −18.6 LUFS with a loud master at −11.7 LUFS left the song 6.4 dB below
  the voice; a voice at −14 LUFS with that song, 13.5 dB below; a voice at
  −14 LUFS with a real song at −14.6 LUFS, 18.5 dB below. So one constant
  does not hold one distance: a quiet voice over a loud master is the
  close case.
- **The ducker's release in a short pause**: in a 0.38 s pause between
  phrases the song came back up about 6 dB (`DUCK`'s 400 ms release,
  `render/duck.ts`). After the
  voice stopped the song sat 8 to 12 dB above where it was under it.
- **The fade**: the last tenth of a second read −33 dB and below.
- **A repeat is ordinary overlapping clips**: a 7 s song under 16.4 s at
  30 fps laid as three pieces, [0+210] [180+210] [360+132] frames, each
  crossing the one before by 30 frames; no looping filter (`aloop`,
  `-stream_loop`), the join's fades derived from the overlap (§27).
- **The anchored dissolve reaches past the outgoing clip's out point**:
  the frames showed the first clip's tail, source frames 309 to 318,
  blending into the second clip's first frames; nothing after the join
  moved.
- **The helper's beats**: the song's position at the blend's middle as
  computed was its position as rendered. With the real AI helper (librosa,
  the development venv) on a real 18.5 s song (90.8 BPM by an earlier
  independent reading) the helper said 92.3 BPM; the fit slid the song 48
  frames and put the blend's middle 15 ms from the helper's beat; reading
  the song took 2.3 s (warm). On the session's synthetic song (a kick on
  the beat, a hat between) the helper put all 68 beats on the off-beat,
  300 ms from every kick, so the blend landed on the hat; given the true
  kicks the fit lands 16.7 ms from a downbeat. The sync is as right as the
  helper's beat reading.

**What the lane's checks hold** (in the suite CI runs on both runners; at
`42fd5a4` only Windows ran them, green, run 46477643676; the macOS job was
cancelled by GitHub before it started, so there is no macOS CI reading;
they passed in the suite on the development Mac; 2026-12-03: they have a
green macOS CI run at `330d5f0`, run 46782960830):
- `tests/integration/clipMusic.int.test.ts` renders a made-up card (a 150
  Hz tone for 4 s, then silence) under a 4 s "song" of white noise above 2
  kHz laid by `layMusic`. The duck and the join read through two 1500 Hz
  highpasses: the song more than 4 dB lower while the tone runs than after
  it; every 0.4 s from 4.6 s to the fade within 1.5 dB of the steady level,
  and the join within 1 dB of either side (no gap, no doubling). The fade
  and the silence after the card read on the whole mix: the last tenth more
  than 12 dB under the steady level, and below −60 dB under the clip after
  the card. A first version read a narrow band of pink noise under 500 Hz,
  whose windows "wandered by a decibel and a half" (the test's comment; its
  builder's report says 1.8 dB) and failed a join check under load; the
  wide band reads within a tenth of a decibel.
- `tests/integration/clipTransitions.int.test.ts` renders a red-then-blue
  file's two stretches joined by `joinCard`: the export as long as before
  the blend, the incoming clip's start unchanged, the centre pixel red at
  frame 55, a blend at 65, blue at 75 (its builder's reading on the Mac:
  252,0,0; 125,0,125; 0,0,253). Then captions over a blend on both
  routes, libass through main's `prepareCaptions` and the bake (its
  painting stood in, the outgoing clip's lines red, the incoming one's
  green): each clip's own line outside the overlap (frames 15 and 75);
  nothing in the overlap before the incoming clip speaks (frame 63);
  then the incoming line alone (frame 68, libass one line's height, under
  1.4 times frame 75's rows). Its builder's readings on the Mac: libass
  frame 15 3372 bright pixels, rows 704-746; frame 63 0; frame 68 3417,
  rows 703-746; with the rule taken out, frame 68 read 6714 over two
  stacked lines.
- `tests/renderer/captionOverlap.test.ts` (no render) holds `captionEnds`
  on every route: libass events, bake layers, the preview's clip at every
  frame and Smart placement's thirds; only the caption track counts; with
  no overlap every route is unchanged.

## 65. The media address's requests, and a project's value in a filter: what the security fixes measured (2026-12-03)

For `docs/SECURITY.md` §7 and §4 (B6 at `7226131`, `c7b3a49`; B3 at
`0b86823`, `df32ea7`).

**The media address in real Electron**, read by the session with a probe of
its own on the development Mac (not the app): a one-off script kept outside
the repo (`tests/output/_session-keep/security-fixes/probe/`) registers
`forge-media` with the app's privileges, puts the real handler
(`src/main/mediaProtocol.ts`) and the real window guards, bundled by esbuild
as they stood at `9d51c68`, on a hidden window, and loads a page of its own
(not the editor) in the built app's shape (a `file:` page) and the
development app's (an `http://localhost` page). Every file it asked for it
made in a temp folder: a PNG, an MP4, a WAV, a `.cube` and a made-up
`settings.json`. Run on **Electron 44.3.0** (Chrome 152.0.7977.78) and again
on **44.12.1** (Chrome 152.0.7977.169); the results were the same on both,
and in both shapes except where said.
- **What loads**: a plain picture; a picture with `crossOrigin
  'anonymous'`, which a canvas reads back (what the GPU grade needs, §2),
  also when the same address was first loaded plain; a video with
  `crossOrigin 'anonymous'`, read back; a plain video and a plain sound.
  `fetch()` of the `.cube`: 200 and its text. `fetch()` of the PNG: a
  bitmap.
- **What is refused**: the made-up `settings.json`, 403 to `fetch()`, and
  as a picture it fails to load.
- **What the requests carry**: a `crossOrigin` picture carries an `Origin`
  header, `file://` from the `file:` page (never `null`) and the page's own
  `http://localhost:<port>` from the development shape; the answer names it
  back. **No request carried a `Referer` header.** Electron's
  `request.referrer` was `''` from the `file:` page and the page's address
  from the http page. Plain pictures, video and sound (with or without
  `crossOrigin`) and `fetch()` carried **no `Origin`**, and `fetch()`'s answer
  was readable with no allow header in it.
- **So**: the origin and referrer rule binds a request that names where it
  comes from; `fetch()` names nothing, so it binds no `fetch()`. What held
  the settings file back was the kind rule.
- **Not run**: the editor's own page, a packaged build, Windows, a real file
  dropped from Finder.

**A project's value in a filter**, `tests/integration/filterInjection.int.test.ts`,
three cases on a 2 s, 160×90 blue clip with a 440 Hz tone made by the bundled
ffmpeg. The hostile project's clip turn is
`0,metadata=mode=add:key=x:value=1,metadata=mode=print:file=<startup>,rotate=0`
and its sample rate `48000,ametadata=mode=print:file=<shell>`, the two files
named inside the test's own temp folder (a `.bat` and a `zshrc` stand-in).
- **The control**: the same two filters written straight into a command for
  the bundled ffmpeg (`-vf metadata=…`, `-af ametadata=…`, `-f null`) DO
  write both files. It exists so that "never written" below can fail: without
  it, the two files' absence could hold only because a build cannot write
  them (the review ran the injection on the Mac's build only). A critic of
  piece 2 found the oracle unproved and measured on the Mac that with the
  plan's two belts reverted and the loader bypassed, both files appeared.
- **Opened as a file**: written to disk, read back through
  `deserializeProject`: no `metadata=` in the arguments `buildRenderPlan`
  gives; the real export (`startRender`) then writes an output over 1000
  bytes with an audio and a video stream, and neither file is written.
- **Handed to the export without the loader** (as a page could hand
  `render:start` a project): the same, by the plan's own lock
  (`filterNumber`), and `aresample=48000` in the arguments.
- **Where it ran**: the development Mac's bundled ffmpeg, in the session's
  full suite at `9d51c68` (exit 0). CI: green on both runners at `17d677c`
  (run 47182165265); at `9d51c68` the Windows job failed only in two tests of
  another file. CI's annotations cannot tell a skipped test from a passed
  one, so the control case on the 2018 Windows build is known only to have
  not failed there.


## 66. What libass finds a face by, the library's 14 families it cannot find, and the canvas route for them (2026-12-03)

For `docs/CLIPS.md` §16.131 (`259e62b`, `5be7cb4`). Measured by the
caption faces' builder and its two critics, each figure that agent's
reading, on the development Mac with the bundled ffmpeg (the 4.1.5
darwin-arm64 package, reporting 4.4), 2026-12-03. Nothing here was run on
the 2018 Windows build, and no export was looked at by eye.

**The rule** (the builder: libass's own `fontselect` log over all 83 of
the library's families, then name by name in an `.ass` Style line). libass
finds a face in its fonts folder only by a name the font file holds,
compared without regard to case, never by the file's own name:
- the face's family name (name id 1) from the Windows records, in any
  language ("ALFA SLAB ONE" found Alfa Slab One); a face with no Windows
  family record by FreeType's family name from its Mac record (`Futura.ttc`
  and `Copperplate.ttc` were found so);
- a TrueType face's full name (name id 4), in any language: "Impact Label
  SWL Reversed", "Arial Black Normal" and the Catalan "Arial Negreta" were
  found;
- a CFF face's PostScript name: "DunkerPERSONALUSE-Regular" and
  "Snasm-LightItalic" were found.

Never by a TrueType face's PostScript name ("Anton-Regular",
"Kanit-Black" gave Helvetica), a CFF face's full name ("Dunker PERSONAL
USE Regular", "Snasm Light Italic" gave Helvetica) or the typographic
family, name id 16 ("Montserrat", the Montserrat file's id 16, gave
Helvetica). A name it does not find is drawn in another face,
`/System/Library/Fonts/Helvetica.ttc` on the Mac, with nothing said.
**The folder is not walked** (the first critic): with `Anton-Regular.ttf`
in a subfolder of the fontsdir and `BebasNeue-Regular.ttf` at its top,
`fontselect: (Anton, 400, 0) -> /System/Library/Fonts/Helvetica.ttc`, and
Bebas Neue its own file.

**The 14 families** (`LIBASS_UNFOUND_FAMILIES`,
`src/shared/captions/libassFaces.ts`), 14 of the library's 83 (13 in the
reading of 2026-11-29): `Bricolage Grotesque`, `Dunker`, `ERFNeot`, `First
Encounter`, `Fredoka`, `Kanit`, `League Spartan`, `Montserrat`, `Mooligat
Demo`, `Poppins`, `Rubik`, `Snasm Lt`, `Snasm Lt It`, `Teko`. Why, by the
first critic's own reader over the 90 font files (83 families, the same
14): six variable fonts whose id 1 is the default instance and whose plain
family is only in id 16 (Montserrat "Montserrat Thin", Teko "Teko Light",
Rubik "Rubik Light", Fredoka "Fredoka Light", League Spartan "League
Spartan Thin", Bricolage Grotesque "Bricolage Grotesque 96pt ExtraBold");
static faces whose id 1 carries the weight (Kanit's two files, Poppins's
two, ERFNeot "ERF Neot Black"); CFF faces named otherwise inside (Dunker
and First Encounter "… PERSONAL USE", Mooligat Demo "Mooligat", Snasm Lt
and Snasm Lt It "Snasm Light"). Found on the Mac only by a rule other than
id 1: Impact Label SWL Reversed (its full name), Copperplate and Futura
(the Mac record).

**What the app does with it.** `captionRoute` (`graphics/fromTimeline.ts`)
gains `face`, `libassMissesFamily(style.fontFamily)` (case ignored), and
sends a one-look track in one of the 14 to the canvas bake, whole, as it
does a track with looks; the OUTPUT strip's drawn note adds "Burned in,
these captions would come out in another font.". A face it has never
heard of (an installed pack's) stays on libass, as before. A failed or
empty bake of such a track still burns libass's file, in Helvetica, as
any canvas track's fallback does. The `.ass` file is byte for byte what
it was.

**How the table is kept true.** It is written out; the app parses no font
file. `tests/fontNames.ts` (a test helper, no dependency): `fontFaceNames`
reads an sfnt or collection's name table; `libassFindsByName` is the rule
above; `libraryFamilies(root)` lists the families the way the catalogue
does (`src/main/assets/scan.ts`: the `fonts` and `font` folders, every
subfolder, every `FONT_EXT` with `.woff` and `.woff2`, names starting
with a dot skipped) and gives faces only to an sfnt file directly in
`<root>/fonts`, so a family libass cannot reach (a subfolder, the `font`
alias, a web font) has no face and must be in the table (`5be7cb4`; the
first version read only the top of `assets/fonts`, `.ttf`, `.otf` and
`.ttc`). `tests/libassFaces.test.ts`: the rule on made-up font bytes and
`libraryFamilies` on a made-up library in a temp folder, which run
everywhere; then, where the library is present (your Mac; CI and a
checkout without the library hold only the two Noto faces), both
directions: every family libass misses is in the table, and none in the
table is one libass finds; every table family has a file; any case; and
the routes (Clean to the canvas for its face alone, Pop and Bold centre
on libass, Kinetic on the canvas for its animation, every table family
to the canvas and every found family to libass, a pack's family on
libass). A family with two files counts as found when either names it
(none in the library today has one of each).

**The render check**, `tests/integration/libassFaces.int.test.ts`, into
`tests/output/libass-faces/` (its `README.txt`): (1) one `.ass` with a
Style line for every family whose file is here, burned at `-loglevel
verbose`; libass's first `fontselect` line for each must agree with the
rule and the table (the builder, on the Mac: 83 families, 14 not found,
all 83 agreeing; on CI the two Noto faces only, and a libass that logs no
`fontselect` line is recorded, not judged). (2) The Clean preset, one
look, on a dark grey 540×960 shot, 4 s at 30 fps, nine made-up words:
`captionRoute` must answer canvas with `face`, `captionsNeedBaking` true;
the export takes the path the route picks (the bake, its painting stood
in as in `captionLooks.int`, through `captionOverlay`, no `ass` or
`subtitles` filter in the plan), and the frames in the middle of the lines
must be lit only inside the caption's block, from within 2 rows of its
top. (3) The control: Pop (Anton) stays on libass, burned from main's
`prepareCaptions`, its rows lit. The rows the agents read on the Mac: the
canvas block 753-818 (the builder: 65 rows lit, 753-817); Clean on
libass, Helvetica, lit 782-816, which the fixer's mutation (the route's
`|| face` and the routing asserts both taken out) failed as "expected 782
to be less than or equal to 755"; Pop on libass 37 rows, 710-746.

**Cost and size** (the second critic, a scratch copy of the int test,
since deleted). A 60 s Clean one-look track at 1080×1920 on a flat grey
source: the canvas route's ffmpeg pass (the concat of pictures and the
overlay) 24.2 s against 5.9 s burned by libass, plus 2.6 s to write the
bake's 180 pictures with the painting stood in (Chromium's own painting
not measured); Pop the same, 23.5 s against 5.8 s; so about 4× the ffmpeg
time on light footage (the second critic expects less on real footage;
not measured). File sizes are not
comparable (the stood-in painting is a solid block: 224 KB against 556
KB). At 540×960 libass's Helvetica drew Clean's "go up on" across 35 rows
(782-816) at ASS size 55; the canvas draws Montserrat ExtraBold at the
painter's 55 px, a 38-row span by ffmpeg's `drawtext`: about 9 % taller
and about 13 px higher than the old export, matching the preview. Teko on
a Pop track: Helvetica 48 rows on libass, Teko about 47 on the canvas. A
family libass finds keeps its own gap between preview and export (Anton
37 rows on libass against 65 at the painter's size, §60's 0.57×): not
this change. *(2026-12-18: closed by the size factor of §67; after it,
`libassFaces.int` reads Pop at 64 rows, 671-734.)* The OUTPUT note's sentence for every drawn track, "These
captions are drawn rather than burned in. They are painted once before the
export and composited in the same pass, so it costs a little more than
burning them in — not a second render." (`OutputStrip.tsx`), now also
shows for Clean, against the critic's 4× for that track: reword or keep is
your choice (the piece-4 fixer declined to change on-screen words); not
done (2026-12-03, later: the choice is `docs/CLIPS.md` §16.151).
*(2026-12-18: from 0.1.0-beta.2 the second sentence reads "The export
takes longer than with burned-in captions.", the session's choice,
`docs/POLISH.md` Round 5, 5.12. And from 0.1.0-beta.2 Clean goes to the
canvas for its face only when the catalogue has Montserrat, so without
the library it is burned in, in a fallback face.)*

**Not measured.** The 2018 Windows libass's rule: no CI runner holds the
library; on the Surface, `tests/integration/libassFaces.int.test.ts` with
the library copied into `assets/fonts`, watching Futura, Copperplate and
Impact Label SWL Reversed. An installed build: libass's folder is
`resources/assets/fonts` (`src/main/fontsDir.ts`), where a CI-built
installer has only the two Noto faces, so there the families libass finds
in development (Pop's Anton, Bold centre's Bebas Neue, Paytone One) may
burn in a fallback face too (`docs/PACKAGING.md`, 2026-12-03, later;
2026-12-03, later: `docs/CLIPS.md` §16.152, folded into `docs/BETA.md` R6
by the session). *(Changed 2026-12-08: an installed library pack's
fonts folder, `<userData>/assets/library/fonts`, is now the one libass is
handed (`src/main/libassFonts.ts`, `docs/BETA.md` R6), so this applies only
to a machine with no pack; measured on CI at `81aab0a`, the Windows
reading CI's: pack against app folder 0 pixels, pack against an empty
folder 19036 (ArialMT) on `windows-latest`, 0 and 17258 (Helvetica) on
`macos-15`; not on an installed build.)* An
export looked at by eye; the cost on real footage. Open: a committed
fixture of each family's name records would extend the table's check to
CI and the Surface; the piece-4 fixer declined it (a data file whose
upkeep needs its own design), and the whole review puts it after the
beta.

## 67. The burned-in size and the rows: a factor from the face's own file, and each line's rows decided once (2026-12-18)

For fine-tuning Round 5 (`docs/POLISH.md`, items 5.3 and 5.8, and the row
jump in its record), `5af282f`, built for 0.1.0-beta.2, not released.
Measured by the round's builders, reviewers and fixers on the development
Mac with the bundled ffmpeg (the 4.1.5 darwin-arm64 package, reporting
4.4), each figure that agent's reading, except where CI is named. Nothing
here was looked at by eye in an export from the app.

**The win-metrics rule.** libass sizes a face so that its OS/2
usWinAscent + usWinDescent equals the Style's Fontsize; the canvas draws
the Fontsize as the em. So the factor is (win sum) / unitsPerEm (hhea when
the win sum is 0; held to 0.25 to 4; 1 when the file cannot be read):
`libassSizeFactor`, `src/shared/captions/fontMetrics.ts`. Main's
`prepareCaptions` (`src/main/captions.ts`, `libassFontFaces`) reads it for
each family libass finds in its fonts folder, from the file whose weight is
nearest the style's, and `buildAss` multiplies only the Style's Fontsize;
outline, shadow and margins are frame pixels on both routes and do not
change.

| face | win sum / unitsPerEm | factor | canvas em | libass at Fontsize 200 | libass at 200 x factor |
|---|---|---|---|---|---|
| Anton ('H') | 3550 / 2048 (hhea 3083) | 1.7334 | 171.9 rows | 99 rows | 172 (Fontsize 347) |
| Bebas Neue ('H') | 1300 / 1000 (hhea 1200) | 1.300 | 140.0 | 108 | 140 (Fontsize 260) |
| Paytone One ('H') | 1630 / 1000 (hhea 1396) | 1.630 | 137.6 | 84 | 138 (Fontsize 326) |
| Noto Sans Devanagari ('1') | 1906 / 1000 (hhea 1304) | 1.906 | 142.8 | 74 | 143 (Fontsize 381) |

800x800, outline 0, shadow 0, `-vf ass=<file>:fontsdir=<repo>/assets/fonts`,
ink rows read on a grey frame. Within 0.4 px for all four, so the rule was
shipped. Noto Sans Telugu reads 1478 / 1000 = 1.478. Over every library
file the factor runs 1.011 to 2.574, and no file has a win sum of 0. Of the
families with several files, Arial does not agree (Arial Black.ttf 1.4102,
weight 900; Arial Bold.ttf 1.1172, weight 700); libass's `fontselect`
draws "Arial" from Arial Bold.ttf at either weight, and the nearest-weight
rule picks the same file. A family with no file at the top of the fonts
folder, one libass does not find by name (§66), and the fallback face keep
factor 1. Without the library, Clean is burned in by the fallback face:
Helvetica Bold on the Mac, its 'H' 34 rows against a 39.4-row cap height
at the painter's 55 px (0.863).

**The bottom row moves.** At 1080x1920 with Pop (MarginV 391), a
bottom-placed line's lowest ink row moves up against the old burn by 21 px
(Anton), 15 (Bebas Neue), 22 (Paytone One) and 39 (Noto Sans Devanagari).
libass sits the line box's win descent above MarginV, and that grows with
the Fontsize. Against the canvas's own baseline (H - marginV - 0.36 x px)
the bottom row goes from 25 px below to 3.6 below for Anton, 17 below to
1.6 below for Bebas Neue, 18 below to 4 above for Paytone One, and 9 below
to 30 above for Noto Sans Devanagari, whose win descent (0.558 em) is far
larger than the canvas's 0.36. The margins were not retuned. That Noto
face is burned in only when the drawn route fails.

**The row jump, and why `\q2` is needed.** At the true size a line near
the wrap width changed rows as its words lit, because libass lays the lit
word out at its pop (`\fscx118\fscy118`): Anton "WE ARE DANCING" at
1080x1920, Fontsize 259, outline 12, shadow 5, MarginL/R 65, unwrapped ink
936 px against a 950 px wrap width, burned 1, 2, 2 rows per event; the
Noto digits "11 22 333333" at 540x960 burned 1, 1, 2. The fix: `buildAss`
decides each line's rows once with the canvas's own greedy rule (`wrapRows`,
`src/shared/render/textLayout.ts`, which the canvas now calls too) on the
unpopped words at the painter's size, and writes every event of the line
as `{\q2}` with `\N` between the rows. After: 1, 1, 1 for both. With `\N`
but without `\q2` libass re-wraps the popped row and the jump comes back
(the Noto digits, 1, 1, 2), so `\q2` is required, not only `\N`. Before
and after for the others: "LETS GO DANCING" and "THE FIRST DANCE" 2, 2, 2
to 1, 1, 1; "WE GO DANCING" and "OUR FIRST KISS" 1, 1, 1 both times; a
six-word Anton line 4, 4, 5, 5, 4, 4 to 4 on every event; Bebas "CELEBRATE
THE MOMENT" and Paytone "WE ARE DANCING" 2, 2, 2 both times. A two-row
Noto line, "1111 2222 333333" at 540x960, burns 2, 2, 2 rows, its first
row's ink 349 px against the decided row's advance of 350.1 plus the
outline.

**The advance sums against libass's ink.** The words are measured by
`advanceReader` (`fontMetrics.ts`): a plain sum of hmtx advances through
the Unicode cmap (formats 4 and 12, in HarfBuzz's order of subtables) over
unitsPerEm, from the same file as the factor. No kerning, no GPOS, no
ligatures. A character with no glyph, a mark, a letter of a shaped script,
or a word holding a backslash gives no measure, and that line is written as
before. Computed against libass's ink at outline 0, one unlit row: Anton
"WE ARE DANCING" 912.8 against 914; "LETS GO DANCING" 933.7 against 931;
"THE FIRST DANCE" 908.3 against 912; "WE GO DANCING" 852.8 against 853;
"OUR FIRST KISS" 817.4 against 816; Noto "11 22 333333" 452.3 against 438
(the digits' side bearings). Part of the few pixels is rounding: the
Style's Fontsize is rounded after the factor, so libass's em is a little
larger than the size the rows are decided at (Anton at 1080x1920, 149.42
against 149), about 0.15 to 0.3 percent of a row.

**The kerning band.** The rows are decided on the unkerned sum. The bundled
libass does not kern without "Kerning: yes" in the header, so the burn
agrees with itself, but the preview's canvas kerns. A reviewer read the
difference as up to about 2 percent of the wrap width for Bebas Neue (about
13 to 19 px at 1080x1920; "PARTY TOWEL WATER" is 951.2 unkerned against
about 932 kerned) and a few pixels for Anton. So a line in that band can
burn one more row than the preview shows; the rows never change while the
words light. Old libass's support for "Kerning: yes" is not checked. The
real canvas's `measureText` was not compared with the advance sums.

**An over-wide word.** The canvas shrinks the whole block to fit; the
burned line does the same with `\fscx`/`\fscy` on every word, but libass
does not shrink the outline with `\fscx` ("CONGRATULATIONSSS", 1139.5 px
unpopped, at fit 83 burns 970 px wide unlit). Lit, a word wider than about
800 px at 1080x1920 (950 / 1.18) runs past the frame on both routes (older
than this round).

**sharp's resize `position` for titles** (item 5.8, `src/main/titles.ts`).
sharp 0.35.6 on the Mac, fit `contain`, transparent, synthetic 1920x1080
bands: `position: 'top'` and `'bottom'` move the contain box to the frame's
edge, and the template's own margin stays. A band at rows 18-78 lands at
666-700 with no position, 10-44 with top and 1322-1356 with bottom at
1080x1920; at 1080x1080, 246-280, 10-44 and 482-516. A band at 954-1014
lands at 1848-1882 with bottom at 1080x1920. At 1920x1080 every position
gives byte-identical pictures, and `centre` is byte-identical to no
position at every size. The edge itself is read from the template's
unfilled picture by thirds (`titleEdge`, `src/shared/render/titleEdge.ts`):
over the 50 local templates, ten are top and nine are bottom
(`tests/titlesPin.test.ts`; the list is in `docs/POLISH.md`'s record).
Windows' sharp was not measured for this.

**Windows' 2018 libass is measured only by CI.**
`tests/integration/libassSize.int.test.ts` burns the committed Noto digits
on both runners and prints its readings as notices ("libass size: the
readings", "libass size: the wrap") before it asserts. In CI's run
50367301389 for `5af282f`, the Windows runner burned Noto Sans
Devanagari's digit at Fontsize 142 (factor 1.9060) as rows 669-722, 54 rows
against an em-sized 53.5, the same rows as on the macOS runner; without
the factor it was 28 rows. The near-wrap line burned 1, 1, 1 rows and the
two-row line 2, 2, 2 on both runners, so that build honours `\q2` with
`\N`. Clean without the library fell back to Arial Bold on Windows (about
0.91 of the preview's cap height) and Helvetica Bold on the Mac (about
0.86). The Anton case was skipped on both runners (no library there): no
library face has been burned on Windows.

**Tests**: `tests/libassFontSize.test.ts`, `tests/fontAdvance.test.ts`,
`tests/captionWrapRows.test.ts` on made-up or local faces, and
`tests/titlesPin.test.ts` on the local and made-up title templates; `tests/integration/libassSize.int.test.ts` burns them.

**Not measured.** A library face on Windows; a CFF (`OTTO`) or collection
library face's advances or size against a burn; a two-row burned line's
9 to 17 px move as the lit word changes row, against the canvas; a still
Kinetic or looks in turn near the wrap width; Bold centre's vertical
centring against the canvas's.

## 68. The voices in the preview: two filters and a two-tap shifter (2026-12-21)

For fine-tuning Round 9 (`docs/POLISH.md`, item 9.2), `eac881c`, built for
0.1.0-beta.2, not released. Until this round a clip's voice was heard only
in the export. The readings below are the session's own, from the browser's
own nodes in the test page, unless a line says otherwise. Nobody has
listened to any voice.

**How the export makes them** (`voiceFilters`, `src/shared/render/voice.ts`,
unchanged by this round). The pitch voices are `asetrate` at the project's
rate times the pitch (Chipmunk 1.55, Bright 1.18, Deep 0.84, Monster 0.66),
`atempo` at one over the pitch to put the length back, then `aresample` to
the project's rate. Phone call is `highpass=f=400` and `lowpass=f=3400`;
Radio is `highpass=f=200` and `lowpass=f=6000`. A new test pins the export's
text for no voice and for all six.

**How the preview makes them** (`connectVoice`,
`src/renderer/src/voiceGraph.ts`, wired by `setClipVoice` in
`src/renderer/src/audioGraph.ts` between a clip's source and its level).

- **The two bands**: two `BiquadFilterNode`s, highpass then lowpass, with
  the preset's own corners. ffmpeg's `highpass` and `lowpass` default to a q
  of 0.707, but Web Audio reads Q for those two types in DECIBELS. So the
  one constant is `BAND_Q_DB` = 20 x log10(0.707), about -3.01. Handing over
  0.707 as it stands, or leaving the node's default of 1, lifts each corner
  by about 4 dB, and is easy to miss.
- **The four pitches** (`pitchShiftLoop`, `voice.ts`): two delay taps, half a
  lap apart. A delay that shrinks steadily raises the pitch and one that
  grows lowers it, with the length kept. Each tap travels 30 ms, then the
  other takes over in a 10 ms crossfade at equal power (the two gains'
  squares sum to 1), and a tap's delay jumps back only while that tap is
  silent. One looping four-channel buffer drives both delays and both gains,
  made at the sound card's own rate. The longest delay is 35.5 ms
  (Chipmunk), 31.8 (Bright), 31.6 (Deep) and 33.4 (Monster). No worklet, no
  dependency, nothing rendered through ffmpeg first.

**The pitch, read.** An `OfflineAudioContext` (mono, 3 s), a sine in, the
second second read. The pitch is the strongest frequency by a Hann-windowed
DFT from 0.9 to 1.1 of the wanted value, in steps of 0.5 Hz. The level is
the RMS against the same tone with no voice; the windows are the lowest and
highest RMS over 25 ms. At 48000:

| voice | tone (Hz) | read (Hz) | wanted (Hz) | off | level | 25 ms windows | highest sample |
|---|---|---|---|---|---|---|---|
| Chipmunk | 440 | 678.3 | 682.0 | -0.5% | +0.2 dB | 0 to +0.4 dB | 1.146 |
| Bright | 440 | 517.8 | 519.2 | -0.3% | 0 dB | 0 to +0.4 dB | 1.143 |
| Deep | 440 | 370.6 | 369.6 | +0.3% | 0 dB | -0.1 to +0.3 dB | 1.144 |
| Monster | 440 | 292.9 | 290.4 | +0.9% | +0.1 dB | -0.1 to +0.4 dB | 1.146 |
| Chipmunk | 1000 | 1550 | 1550 | 0% | +0.5 dB | 0 to +1.0 dB | 1.414 |
| Bright | 1000 | 1180 | 1180 | 0% | +0.2 dB | 0 to +1.0 dB | 1.412 |
| Deep | 1000 | 840 | 840 | 0% | +0.1 dB | 0 to +1.0 dB | 1.413 |
| Monster | 1000 | 660 | 660 | 0% | +0.3 dB | 0 to +1.0 dB | 1.413 |

At 44100 the eight pitches are the same to the last digit shown, the levels
within 0.1 dB. The limit was 3%; the worst is 0.9%. A tone far below 300 Hz
reads worse, because the blind joins break a steady low tone up: in the plan
critic's simulation, not in the browser, 120 Hz read 193.3 for 186.0 and
74.7 for 79.2.

**The bands, read.** Level against no voice, in dB, at 48000:

| Hz | 100 | 200 | 400 | 1000 | 3400 | 6000 | 10000 |
|---|---|---|---|---|---|---|---|
| Phone call (400 to 3400) | -24.1 | -12.3 | -3.0 | -0.1 | -3.0 | -10.9 | -21.2 |
| Radio (200 to 6000) | -12.3 | -3.0 | -0.3 | 0.0 | -0.4 | -3.0 | -11.1 |

The bundled Mac ffmpeg's own filters, read by the round's agents: Phone call
-24.10 at 100, -3.01 at 400, -0.14 at 1000, -3.01 at 3400 and -21.25 at
10000; Radio -12.31 at 100, -3.01 at 200, -0.01 at 1000, -3.01 at 6000 and
about -11.06 at 10000. So the preview's two bands match the export's by the
numbers.

**What stays different from the export**, for the four pitch voices only.
`atempo` lines each splice up with the waveform and this shifter does not,
so held notes and music have a rougher, slightly shaky edge. The sound comes
up to about 35 ms late. Where the two taps meet in phase (the steady 1000 Hz
tone) the join rises to 1.41 times the input for the 10 ms of the
crossfade, about +3 dB, so on a loud steady tone the preview can clip for
that moment. With no audio graph (the fallback) a voice is not heard in the
preview at all.

**Not measured.** Anybody's ears, on any voice. Real speech or music. The
voices on Windows, and the 2018 build's default width for the two filters. A
voiced clip at another speed (it rests on the browser keeping the pitch at
another playback rate). The processor cost of several voiced clips at once.

**Tests**: `tests/previewVoice.test.ts` (the shifter's numbers, the corners,
the export's text, the menu's words) and `tests/renderer/previewMixer.test.ts`
(the wiring, on a stand-in sound context).

## 69. One key is a value in the export too (2026-12-22)

For fine-tuning Round 10 (`docs/POLISH.md`, item 10.20), `0d60f11`, built
for 0.1.0-beta.2, not released. A single Rotate, Opacity or Zoom key was
applied by the preview and ignored by the export, because `hasKeys` needs
two keys. The readings below are the round's builder's, on the development
Mac's bundled ffmpeg.

**What the export writes for one key** (`loneKey`,
`src/shared/render/keyframes.ts`, read in four places of
`src/shared/render/plan.ts`; `hasKeys` is unchanged). The key's value is
held for the whole clip, wherever the key stands.

| key | what it does | the filter |
|---|---|---|
| Rotate | REPLACES the slider's angle, and the frame grows for it | `rotate` with a fixed angle |
| Opacity | MULTIPLIES the slider, the key held to 0 to 1 | `colorchannelmixer=aa=`, never `geq` |
| Zoom | a fixed zoom; a key of 1 is no zoom | `zoompan` |

Only filters that the slider or many keys already use are in the graph, so
nothing new meets the 2018 Windows build.

**Rendered through `buildRenderPlan`**
(`tests/integration/keyframes.int.test.ts`,
`tests/output/lone-keys/README.txt`), the mean grey-level difference:

| | Rotate | Opacity | Zoom |
|---|---|---|---|
| before the fix, one key against no key | 0.00 | 0.00 | 0.00 |
| after, one key against no key | 73.41 | 63.86 | 67.57 |
| after, one key against the same value set the old way | 0.00 | 0.00 | 0.00 |

One pixel of each, with no key and then with one key:

| | Rotate | Opacity | Zoom |
|---|---|---|---|
| before the fix | 0, 0 | 253, 253 | 253, 253 |
| after | 0, 253 | 253, 127 | 253, 0 |

On footage, one zoom key of 1.5 at frame 40
(`tests/integration/zoomVideo.int.test.ts`): 90 frames, none showing another
source frame, and frames 0, 40 and last against the unzoomed picture scaled
read 0.00, 0.29 and 0.34.

**An old project with such a key can export differently from before**: as it
looked on screen all along. A callout over a clip with one zoom key other
than 1 is now dropped with the note it already had, as with two keys
(`zoomsUnder`, `src/shared/graphics/place.ts`).

**Windows**: these render checks ran on the 2018 ffmpeg in CI's run for
`0d60f11` (run 51096072231) and passed. A clip with all three lone keys is
also among the projects that `tests/oldestFfmpeg.test.ts` builds. Nobody has
tried one by hand on Windows.

## 70. Mixed colour cards, the size of a card's picture, and the props the app ships (2026-12-23/24)

For UI Round 1, built for 0.1.0-beta.2, not released: mixed shades in Build 2
(`34a8318`), looks as cards in Build 3 (`bcbf566`), the props in Build 5
(`16eaaf8`). The readings are the round's builders', on the development Mac's
bundled ffmpeg and the repository's sharp, unless a line says otherwise.

**A mixed card is one SVG gradient, drawn to a PNG before ffmpeg.**
`SolidSpec.gradient` is `{ to, via?, angle }`; the card's own `color` is the
first colour, and a flat card has no such field. `buildSolidSvg`
(`src/shared/render/text.ts`) writes a `linearGradient` with a stop at 0, one
at 0.5 when there is a middle colour, and one at 1. `renderSolid`
(`src/main/titles.ts`) has sharp draw it. ffmpeg is given an ordinary still, so
a mix adds no filter and nothing for the 2018 Windows build to lack.

**The angle is one on a square.** 0 runs left to right, 90 top to bottom, 45
from the top left corner to the bottom right. The gradient lives on the unit
square and is stretched with the card, so the same colours sit in the same
corners at every shape, and on a wide or tall card 45 is not 45 degrees. The
text styles' line (`gradientVector`) stops short of the corners on a diagonal;
`gradientEnds` (`src/shared/render/cardColour.ts`) widens it by |cos| + |sin|
so that it meets them.

**Exported** through the editor's own bakers
(`tests/integration/gradientCard.int.test.ts`,
`tests/output/gradient-card/README.txt`), red to blue at 45:

| canvas | top left | centre | bottom right | top right | bottom left |
|---|---|---|---|---|---|
| 320x180 | 247,0,4 | 124,0,127 | 4,0,249 | 124,0,127 | 126,0,125 |
| 180x320 | 250,0,5 | 124,0,127 | 3,0,249 | 126,0,126 | 124,0,127 |

Red, green and blue at 90, half clear over a white card, 320x180: top
249,129,125, middle 125,251,126, bottom 123,129,252, and both ends of the
middle row equal its middle. The export's baker names a card's fields one by
one, so a gradient left out there would be right on screen and flat in the
file; this test uses the real baker for that reason. It is in the suite that
CI ran for `34a8318` (run 51410426885), green on Windows and the Mac.

**An SVG with a size in pixels is drawn at density 72, not 96.** `renderSolid`
asked sharp for 96, and every colour card's file was a third too large:

| asked for | at 96 | lowest edge alpha at 96 | at 72 |
|---|---|---|---|
| 1920x1080 | 2560x1440 | 255 | exact, 255 |
| 720x1280 | 960x1707 | 213 | exact, 255 |
| 1280x720 | 1707x960 | 213 | exact, 255 |

On a flat card nobody could see it. On a mixed one the preview, which cuts its
source in the size the project recorded, showed the top left three quarters
and never the last colour, while the export was right. `renderSolid` now draws
at 72, and `DRAWING_VERSION` (`src/main/openCards.ts`) is 2, so a card kept at
the old size is drawn again at the next open. The guard is
`tests/cardPicture.test.ts`; the export test cannot see a wrong size.

**A look's card against its export**
(`tests/integration/lookCard.int.test.ts`, `tests/output/look-card/README.txt`):
the most any patch's mean colour is out, of 255. With no look layer the export
is out by 2.08. With one: Noir 5.00, Golden Hour 5.08, Teal & Orange 4.35,
where the nearest other look's card is out by 40.04, 21.25 and 12.00. So a card
in the Looks tile shows what its layer exports, to about 5 levels.

**A 256-colour PNG with transparency goes through the plan as it is.** The
app's own props are such files (768 square, 8-bit palette, `docs/ASSETS.md`).
One of them, `fire.png`, placed as Place props places it (0.4 of the frame,
upper right) over flat blue 32,64,192 at 1080x1920, through the real plan's
existing scale, pad and overlay (`tests/integration/appPropRender.int.test.ts`,
`tests/output/app-props/README.txt`):

| where | wanted | read |
|---|---|---|
| a solid spot of the fire | 255,255,91 | 253,254,90 |
| a clear part of the picture | the blue | 30,62,190 |
| above the picture, inside its box | the blue | 30,62,190 |
| the far corner | the blue | 30,62,190 |

The same numbers from a folder named in Cyrillic and Greek letters. The
session also saw a prop with clean edges in a real export from the built app.
All of these numbers are the Mac's. On the 2018 Windows build the same
tests ran in CI's Windows job and passed, twice (run 51478176680, both
attempts, 2026-12-24): `appPropRender.int`, `appProps.int`, `lookCard.int`
and `gradientCard.int`, none of which is skipped there. CI says pass or
fail, not the numbers, so the Windows readings themselves are not recorded
here.

**Not measured.** Stripes in the slow dark mixes (Night blue, Dark stage) on a
phone. A mixed card or a prop by hand on Windows, or in the installed app.

## 71. A palette PNG loses its clear part in front of zoompan and tpad (2026-12-24)

Found by the owner, in an export from the development app: the app's own prop
"lock" with Shake on it (0.41, 17 Hz, decay 0.46) came out with an opaque
grey-blue square behind it, rgb(76,105,113), the size of the picture's box.
The preview showed none. Fixed for 0.1.0-beta.2 (`4e8de35`), not released.

**What a palette PNG is.** A PNG can be saved with a palette: up to 256
colours, some of them clear (the `tRNS` chunk). ffmpeg decodes it as `pal8`.
All of the app's own props (78 then, 138 now) are saved that way, which keeps them at about
5 MB, and so are many logos: the tools that shrink a PNG (TinyPNG, pngquant,
PNG-8 in "Save for Web") write them.

**What ffmpeg does with it.** A filter that does not take `pal8` makes ffmpeg
convert in front of it by itself, and ffmpeg chooses the format. For a
palette picture it does not count the alpha. The bundled Mac build's own
words, with `-v verbose`, in front of zoompan:

    picking gbrp out of 17 ref:pal8 alpha:0      lock.png
    picking gbrap out of 17 ref:rgba alpha:1     the same picture saved as RGBA

`gbrp` has no alpha plane, so every clear pixel comes out as the colour
stored under it, which nobody chose: in lock.png it is 4c6971. In front of
tpad the choice is `rgb24`, with the same result. An RGBA picture keeps its
alpha in both places, which is why a sticker never showed this.

**Where the app meets it.** Measured through the real planner, the palette
picture against its RGBA twin, over a blue that reads 28,61,189, every setting
a still can carry, one at a time (`tests/integration/palettePng.int.test.ts`
holds each row):

| on the clip | clear corner, palette | clear corner, RGBA twin |
|---|---|---|
| nothing | 28,61,189 | 28,61,189 |
| Shake (the owner's) | 75,104,112 | 28,61,189 |
| each of the twelve camera moves | 75,104,112 | 28,61,189 |
| a depth move with no bake (it falls back to the camera move) | 75,104,112 | 28,61,189 |
| zoom keyframes, one key or more | 75,104,112 | 28,61,189 |
| a hold (tpad) | 75,104,112 | 28,61,189 |
| crop, rotation, opacity, brightness, contrast, saturation, temperature, tint, curves, a look, a mask, a chroma key, position keyframes, a transition in, a Look layer above | 28,61,189 | 28,61,189 |

So two filters lose it, zoompan and tpad, and both stand BEFORE the chain's
`format=yuva420p`. Everything after that line was always right. (On a bare
command line `eq`, `rotate`, `hue` and `gblur` lose it too; in the app they
run on a picture that is already yuva420p.) At 2160x3840 in ProRes 422 HQ,
the owner's export, the corner read 77,105,113. The app itself cannot put a
hold on a still today (`freezeFrame` takes video only); a project file can.

**The fix, in two parts.**

- `keepClearParts` (`src/shared/render/plan.ts`) puts `format=rgba` at the
  head of a still's chain, ahead of the hold, the crop, the move's own
  pre-scale and zoompan, when the chain holds a move or a hold. An explicit
  conversion from pal8 to rgba keeps the palette's alpha. Baked depth planes
  are left alone: each plane's chain starts with its own `format=yuva420p`.
- Which stills: `src/main/render/stillFacts.ts` reads each still's header
  before the plan is built (the PNG signature, the colour type at byte 25,
  and for a palette a walk over the chunks as far as the first IDAT, looking
  for tRNS), and `renderJob.ts` puts the answers on the request as
  `clearPalette`, by asset id. Yes: convert, whatever the file is called.
  No: the command is, character for character, what it was before the fix.
  No answer (the file could not be read, or a plan built without the
  reading): a name ending in .png decides.

**Why the file is read, and not only its name.** Two numbers and one fact.
`format=rgba` at the head of EVERY PNG's chain cost 12 % on a 4000x3000
opaque PNG with no move. In front of the moving filters only, going by the
name, an opaque 4000x3000 colour PNG with Shake still took 30 % longer
(8,446 ms to 10,966 ms for 300 frames at 1080x1920, null output), and a
1920x1080 grey one 7 to 8 times as long (1,016 ms to 8,453 ms): the alpha
plane goes through zoompan and the scale after it. And ffmpeg reads a file by
its content: a palette PNG saved as logo.jpg, .webp or .tif is decoded as the
PNG it is, and a rule that goes by the name left it with its square. With the
header read, both opaque pictures take what they took (8,452 ms and 1,017
ms), and the wrongly named ones are right (.jpg, .jpeg, .webp, .tif, .bmp,
no extension: clear corner 28,61,189 with Shake, a camera move, zoom
keyframes and a hold).

**What a palette picture with a move costs now.** lock.png with Shake: 4,358
ms against 3,334 ms with the fix taken out, about 3.4 ms a frame. That is the
price of its alpha plane, which an RGBA sticker has always paid.

**The reading.** 26 bytes, then 9 a chunk; never the file. 300 stills: about
12 ms, and about 150 ms from a cold disk. A palette whose chunks cannot be
followed (cut short, a length past the end, more than 64 chunks before the
data) is taken as one with clear entries, the safe side: converting an opaque
picture costs time and nothing else. The security side is
`docs/SECURITY.md` §26 (e).

**Kinds that were tried and are right** (the second review's, on the Mac):
1, 2, 4 and 8-bit palettes with a clear entry; half-clear entries (they mix
with the colour behind as the RGBA twin does); an interlaced palette PNG; a
palette with no tRNS (not converted, stays opaque); grey and RGB PNGs with a
tRNS key colour, 16-bit RGBA, grey with alpha (none converted, all right:
ffmpeg decodes these to formats whose alpha it does count). A lossless WebP
and a GIF still keep their clear part without help.

**In the real app.** The built main process in real Electron on the Mac, a
project with four locks at scale 0.4 over a blue video, exported as H.264 at
1080x1920 and as ProRes 422 HQ at 2160x3840
(`tests/output/_session-keep/palette-png/probe/`, the session's, not in the
repository). Before the fix, with Shake and with a camera move, 0 of 4 corners
of the lock's box were the blue behind (they read 75,104,112, and 77,105,113
in ProRes), and 4 of 4 with nothing on the clip. After it, 4 of 4 for each,
and for the same picture saved as named-wrong.jpg with Shake.

**Not from this fix, found on the way, and left** (each was the same before
it; the list with what to do is in `docs/POLISH.md`, "Found after Round 10"):
a 1-bit grey PNG with a tRNS key colour comes out opaque, move or no move
(this ffmpeg does not read that key); an animated PNG of three frames fails
the export ("Option loop not found."); a PNG cut off after 60 bytes makes the
export run on until it is cancelled; the frame pull for moments and screen
cards (`src/shared/render/momentFrames.ts`) loses a palette picture's clear
part too, behind tpad and scale, but only video reaches it today.

**All of these numbers are the Mac's.** On Windows' 2018 build the same
tests ran in CI's Windows job and passed at the first attempt (run
51519127626 for `4e8de35`, 2026-12-24): all 73 rows of `palettePng.int`,
none of which is skipped there, the wrongly named files (.jpg, .webp, .tif)
among them. That was the 2018 build's first run of them. CI says pass or
fail, not the numbers, so the Windows readings themselves are not recorded
here. Nobody has tried a prop with Shake by hand on Windows, or in the
installed app.

## 72. A shape has the size and the clock of the clip it cuts, and a turn comes last (2026-12-25)

"Fill with the picture below" (§3) failed the WHOLE export unless the filled
picture covered the frame, stood upright, was in one piece and was still
there. Met on 2026-12-24 while measuring §71, as one case; measured on
2026-12-25 through the real planner and the Mac's ffmpeg, as this many. Fixed
for 0.1.0-beta.2 (`0aa1b47`), not released.

| what a person had done | before |
|---|---|
| nothing: the picture fills the frame, moved or not | exported |
| made the filled clip smaller, larger, or half as tall | failed: the blend's inputs differ in size (128x96 against 320x240) |
| turned it, at any size | failed: 398x368 against 320x240 |
| split it in two after filling, or copied it | failed: `Invalid stream specifier: mt2`, one label read twice |
| split the word in two | failed: `Filter fps has an unconnected output` |
| deleted the filled clip, hid its track, or exported a range without it | failed, the same way |
| filled a clip that is itself a shape, or a Look layer | failed, the same way |
| **no fill at all**: turned a clip sticker, or gave a turned clip a wipe | failed: 198x184 against 160x120 |
| **no fill at all**: a clip sticker with Zoom in, at most sizes | failed: 538x958 against 540x960 |

**Three causes, in one stretch of `plan.ts`.**

- Every shape was built once, ahead of the clips, at the canvas's size. Now
  it is built where a clip is cut by it, at that clip's box, once for each
  clip, straight from the input. An input can be read by any number of
  chains; a label can be read by one, and must be read by one.
- The turn grew the frame before the shape met it. §17's rule, "rotate after
  the shape", had been carried out for masks only. Now it holds for all four
  shapes: a mask, a wipe, a sticker's cut-out and a fill.
- The punch-in (`scale=trunc(iw*1.15/2)*2:-2,crop=iw/1.15:ih/1.15`) rounds to
  a size a pixel or two off the box. In front of a shape it is now followed
  by a `scale` back to the box.

**Whose size.** The shape sits on the clip's box and shrinks with a small
clip, which is what the window already showed. (Holding the word still on the
canvas while the picture shrinks under it would be another feature.) In the
window it was drawn over the picture FITTED into the box, so it was right
only where the picture had the box's shape: a wide photo in a tall frame
squashed the word into the photo's band on screen, and the file had it whole.
Seven placements, read at 54x96 points, window against export: 66 to 680
points differed before, 0 to 8 after, all of them along turned edges.

**Whose clock.** A shape and the clip it cuts need not start together, and a
split shot's right half never does. The export played every shape from its
own first frame. `shapeClock` now enters a moving one where the timeline is:
part-way when it began earlier, waiting on its first frame when it begins
later, holding its last past its end.

**What it reads.** A still shape is one frame (`trim=end_frame=1`; `blend`
repeats it). Without that, each piece of a split shot read the whole shape
while it waited: a ten-second shot at 1080x1920 in ten pieces passed 6 GB
(the review's run, stopped there). With it, 1.7 GB and 1.9 s, against 1.4 GB
and 2.5 s for the same ten pieces with no fill. A drawn word is read to its
last drawn frame and no further: a clip 3,450 frames into one took 24.8 s and
takes 8.3 s, the same picture (the review's numbers).

**What did not change.** 459 combinations of seventeen settings, on a photo,
a clip sticker and a filled clip, command against command: 388 are the same
filters as before, and the 71 that differ are the turned and the resized
ones, which failed. (Counted before the last two changes above, which touch
filled clips and punched-in ones only.)

**In the real app.** The built main process in real Electron on the Mac, one
project: a small turned photo and a small split one filled into shapes, a
wide photo filled into a typed word, and a shape whose photo is gone. The
app before the fix: "The video engine could not finish this export", H.264
and ProRes. After: H.264 at 1080x1920, ProRes 422 HQ at 2160x3840, and the
Export button itself, each right inside and outside every shape and the same
as the window. (`tests/output/_session-keep/matte-fix/`, not in the
repository.)

**Found by the reviews and left**, each the same before this fix: the list is
in `docs/POLISH.md`, "Found after Round 10".

**Windows.** `tpad` with `start_mode=clone` and `trim` with `start_frame` and
`end_frame` were read in the 2018 build's own source (f22fcd4). The
export tests ran there in CI and passed: run 51777003124 for `0aa1b47` on
Windows (its Mac job never got a machine from GitHub), and run 51779517007
for `28e8e97`, which holds both this and §73, on Windows and `macos-15`, both
on 2026-12-25. Nobody has tried a filled word by hand on Windows, or in the
installed app.

## 73. A word used as a shape is its letters: read by alpha, drawn without its shadow (2026-12-25)

A picture filled into a word (§3, §72) came out of the export through the
word's BRIGHTNESS, and stood in the window through its alpha. So the window
showed the picture whole in any word, and the file showed, by the word's
colour: white 100 %, yellow 88 %, orange 67 %, red 29 %, blue 11 %, black
none of it (`format=gray` over each colour, measured). Fixed for
0.1.0-beta.2 (`28e8e97`), not released.

**Alpha alone would have made white worse.** Every word has a soft shadow
unless it is turned off, and a shadow is ink. Read by alpha, the picture shows
in it: a haze round each letter, which the window had shown all along. Three
of the styles go further: a box behind the word is ink too, and read by alpha it
is a filled rectangle with no word in it; the Hollow style paints its shadow
as a whole black letter, so its empty letters came out full. By brightness a
shadow was nothing, which is why a white word had looked right in the file.

**So two changes, on both sides.**

- A shape the app draws itself (`drawsItself`: a word, a title, a graphic, a
  clipping) is read with `format=yuva420p,alphaextract`. A letter's edge is
  half clear and lets half the picture through; by brightness it was all or
  nothing, so the letters came out a little heavy and hard-edged.
- A word that is a shape is painted as its letters alone (`drawTextOnto`'s
  `asShape`): fill, outline, depth and rule, without shadow, glow, box or
  colour ghosts. The window and the export's bakes pass it on, still and
  moving; the word gets everything back when it stops being a shape.

**A file is still read by its brightness**, because a photo or a black and
white picture has no other shape. A see-through picture or a prop as a shape
therefore still differs between the window and the file
(`docs/POLISH.md`, "Found after Round 10", item 4).

**Checked** with five words over one photo (white, black, red, a glowing
style, a boxed style) in the real app: the Export button's file against the
window's own picture, at 270x480 points, 0 of 129,600 far apart. 18 planted
faults, all caught. CI: run 51779517007, green on
Windows and `macos-15`.

## 74. The export hears its mix first: one gain, then a limiter (2026-12-25)

A part of a song pulled down by 12 dB (the volume drag, `9bfbe0d`) came out of
the export 6.4 to 10.4 dB down, and the music after it up to 1.1 dB louder. The
cause was §28's single pass of `loudnorm`: it rides its own gain as it goes, and
turns back up what the person turned down. With loudness off the file was exact,
and the preview always was. Fixed for 0.1.0-beta.2 (`c7e22f5`), not released.

**What an export does now** (`src/main/render/mixLoudness.ts`,
`src/shared/render/loudness.ts`): one run of ffmpeg with the plan's own sound
graph and no picture (`RenderPlan.measure`) reads the mix's loudness and its
highest true peak; ONE gain goes on the whole mix; a limiter holds the peaks
that gain pushes past the ceiling. When the limiter could take more than half a
unit, the mix is heard once more with both on, and what it took is given back.

The owner's song, 15 s of it lowered, exported at -14 LUFS:

| asked | single pass: the part | after it | one gain: the part | after it |
|---|---|---|---|---|
| -6 dB | -4.9 to -5.9 | +0.4 to +1.1 | -5.9 to -6.1 | -0.1 to +0.1 |
| -12 dB | -6.4 to -10.4 | +0.2 to +1.1 | -11.9 to -12.1 | -0.1 to +0.1 |
| -20 dB | -15.1 to -17.0 | -0.4 to -0.1 | -19.9 to -20.1 | -0.1 to +0.1 |

In the real app, a pull of 9.86 dB on an M4A is 9.86 dB in the file, and the
file reads -14.0 LUFS.

**Where the target is met.** Speech, music and tones: within 0.3 LU. A drum
loop whose hits are at the top already lands on -14.8 (-15.0 before), sparse
drums on -16.5 (-17.8 before): the limiter holds each hit where it is. Very
quiet talk (-44 LUFS) with one loud hit lands on -27.6, which the single pass
brought to -14.5; a third hearing would be needed. Where the limiter works, two
stretches come a little closer: two speakers 10.4 dB apart are 9.5 apart in the
file (7.0 with the single pass).

**What was measured on the way**

- **The meter is `ebur128`, not `loudnorm`'s own report.** That one hears the
  last three seconds twice: two loud seconds and four at -12 dB read -18.2 LUFS
  and are -16.7. It also took 105 s for an hour of sound where `ebur128` took
  16. It prints a summary when its graph closes, and ffmpeg builds a
  `-filter_complex` graph twice: the first summary is of nothing
  (`I: -70.0 LUFS`).
- **`alimiter` turns its output up by what it holds down** unless
  `level=disabled` (1.7 dB here), comes out one sample less than its attack
  late, and loses that much of the end: the chain pads and trims for it.
- **It has to run at 192 kHz.** At 48 kHz it sees the samples and not the wave
  between them: a drum loop held at -1 had a true peak of +1.2 dBFS.
- **AAC puts back up to 0.7 dB**, so the limiter holds at -1.7 for a ceiling
  of -1.
- **`asetpts=PTS-STARTPTS` after the limiter put a film whose sound starts late
  out of sync**: it takes off the sound's own start as well as the limiter's
  5 ms. Only the 5 ms come off.
- **A file whose sound changes part way** (mono to stereo, another rate: joined
  MP3s) makes ffmpeg build the graph again, and each graph prints a summary of
  its own piece. With sound in two of them there is no one reading, and that
  export goes through the single pass, with one line in the log.
- **Time**, a one-hour film on the Mac: 18 s for one clip and 65 s for sixty,
  and 46 and 94 s for the second hearing when it is needed. The limiter costs
  80 s an hour less than `loudnorm` did. On a one-minute 1080x1920 film the
  hearing is 1 to 6 % of the export.

**What a person hears change:** a film that is quiet in one place and loud in
another stays so. The single pass evened it out by itself.

`tests/integration/loudness.int.test.ts` holds it through the real job, on
Windows' 2018 build too (CI run 51856871172, green on both).

## 75. Where a sound file is opened: never at 0, and a little early anywhere else (2026-12-25)

Two older faults, both in 0.1.0-beta.1, found because `split.int.test.ts` went
red on Windows by 0.6 dB. Fixed for 0.1.0-beta.2 (`9fdd9d4`, `a8e29bc`), not
released.

**A cut started with silence.** An input opened with `-ss` inside a compressed
sound file starts its decoder with no packet to lean on:

| file | after a cut |
|---|---|
| MP3 | the first 25 to 40 ms silent (74 ms wrong at 64 kbit/s, 106 at 32) |
| AAC | the first 12 to 26 ms faded in |
| WAV, FLAC | right |
| a video's own AAC sound | right, but for a cut on a key frame: 12 ms soft (§77 mended it) |

The preview had none of it. So a sound track's clip is opened 0.2 s before its
in-point and that is taken off again by the clock (`soundRunUp`, `trimOpened`
in `plan.ts`): `atrim=start=0.2,asetpts=PTS-9600` after `aresample`. With 0.1 s
a 32 kbit/s MP3 was still wrong for 15 ms. 0.05 s is not a whole number of
samples at 22,050 Hz and put a clip a sample off.

**`-ss 0` is not the same as no `-ss`.** A seek to 0 lands on an AAC's second
packet and loses the silent one the encoder put in front (1,024 samples):

| the file played from its start | Mac (4.4) | Windows (2018-12-17) |
|---|---|---|
| M4A, `-ss 0` | its first 10 ms muted | its first 21 to 23 ms gone, and ALL of it that much early |
| M4A, no `-ss` | right | right |
| MP4 with B-frames, either way | right | right |
| MP4 with no B-frames, `-ss 0` | its first 10 ms muted | not measured |

ffmpeg seeks a little further back when a video has B-frames, which is why the
usual test video never showed it and a phone's does. So a clip that starts at
its file's start is opened with no `-ss` (`openedAt`); the pictures are the same
to the byte. And then **`-t` counts from the stream's first frame**, not from
the file's start: a sound that begins 0.5 s into its film ran 0.5 s past its
clip, so the chain ends it by the clock (`atrim=end=`).

**Reading it back.** Raw samples carry no clock: a sound that starts at 0.5 s,
read as raw samples, looks as if it started at 0. Two tests missed a planted
fault for that. And an AAC encoder's noise substitution makes two files of the
same sound 28 dB apart: compare what the mix hands to the encoder
(`tests/integration/cutSound.int.test.ts`, `-aac_pns 0`).

The Windows column was read off GitHub's machine: a test that measured, and
failed there on purpose, because a failure's message is what can be read of a
run without signing in (`f85a63b`, out again with the fix).

## 76. A volume line's text, and how often it is read (2026-12-25)

From the volume drag (`9bfbe0d`), measured on the Mac.

- **ffmpeg refuses an expression with about 100 `if`s inside each other**, and
  the export with it: the 24th lowered part on one clip, about 92 points. Above
  64 points the line is compiled as a halved tree (`keyframeExpression`); up to
  64 the text is the one it was. §48's limit is on another expression.
- **`volume` with `eval=frame` reads its line once per audio frame**, and a
  frame is as long as the file's packets: 21 ms from a WAV or an AAC file, 96 ms
  from a FLAC. A 0.2 s edge came out in jumps of up to 1.9 and 7.2 dB. The sound
  of a clip with a line is cut into frames of 256 samples first
  (`asetnsamples=n=256:p=0`): the largest jump is 0.7 dB.

## 77. A sound is laid out on its file's own clock before anything counts it (2026-12-25)

Older faults, in 0.1.0-beta.1 too. Fixed for 0.1.0-beta.2, not released. A
phone, a browser or a screen recorder often starts the sound a moment after the
picture, and `atempo`, `adelay` and `amix` count samples and never look at the
times on them; the whole mix takes its clock from its first input alone.

Measured in the real app, a flash and a beep once a second, in samples at
48 kHz from flash to beep (+ is late), read off the exported MP4:

| the edit | before | now |
|---|---|---|
| sound 0.5 s late, first cut | 0 | 0 |
| the same film, every later cut | +22,880 (0.48 s) | 0 |
| the same film after another film | -22,970 | 0 |
| a browser recording that changes size | 5 flashes of 10 | 10 of 10 |
| joined MP3s (mono, then stereo), a WAV later | the WAV silent | whole |
| five lost pieces of 50 ms, by the packets' times | 0 | 0 |
| the same, for a player that counts samples | -12,000 by the end | 0 |

What each chain begins with now, and why each word is there:

- **`aresample=48000:async=1:min_hard_comp=0.03:first_pts=0`.** `first_pts`
  writes the silence before the first sample, `async=1` the holes.
  `min_hard_comp` is 0.1 s by itself: smaller holes were closed up, and a film
  with five of 50 ms came out 0.1 s ahead of its picture, which the export
  before this work had right. **Look at the app's own MP4 when judging a
  hole**: PCM in a MOV cannot hold one, so "before" looks wrong there as well.
- **`asetpts=N` on every input of a mix.** A clip with nothing in its stretch,
  first in the mix, put every other sound 1,024 samples late.

**A film is opened 0.1 s before its cut, by one function, `openFilm`** (it took
`videoInputArgs`' place): the export, Steady's analysis, a moment's frames and
the reframe check. From a cut on the key frame itself an AAC's first 12 ms were
soft, an MP3's first 40 gone. The picture's chain gives the clock back
(`setpts`, the cut and the opening rounded to ticks EACH BY ITSELF, or one
export in 25 had another frame) and ends the clip (`trim`). Three things that
bite:

- **An input's `-t` counts from the first frame there was**, not from the seek.
  In a film of few frames (a slideshow, a still screen) it ended before the
  next one, the clip's last frames were black, and a slowed clip with no frame
  at all ended the export. So no `-t` when it is opened early.
- **A film coded with open groups** (x265's default) loses the frames just
  ahead of a key frame when it is opened there. Steady analysed from the cut
  while the export read from earlier, and the shake came out worse than as
  shot. Everything that reads a clip's frames opens it with `openFilm`.
- **`.ts`, `.mpg` and `.mpeg` have no index**: a seek lands on the NEXT key
  frame, so those are opened at the cut as before.

**ffmpeg builds the whole graph anew when an input changes shape**, and every
clip's sound with it. For the picture `-reinit_filter:v 0` stops that, with a
leading `scale` that brings later frames to the first one's size (without it a
crop or Steady read past the frame's edge, and smooth slow motion ended the
export). `.webm` and `.mkv` only: it costs 20 characters a cut of Windows'
32,767. For sound there is no such option ("Changing audio frame properties on
the fly is not supported"), so main reads an MP3's or an AAC's frame heads and,
if they change, writes the file out once as a WAV (`src/main/render/evenSound.ts`);
an hour of MP3 is looked through in about 20 ms.

**On the 2018 Windows build**, read in its own source at `f22fcd4`:
`-reinit_filter` is there and obeyed (`fftools/ffmpeg.c:2148`), a bare `scale`
keeps its first size, and `min_hard_comp`, `first_pts`, `rf64` and `asetpts`'s
`N` are all there. **And run there**: `lateSound.int.test.ts` is green on
GitHub's Windows machine (run 51881457484). It was red twice first, for the
test's own ways: with libvpx's VP8 in its setup it ran out of time there
(why was not looked into; Motion JPEG does as well), and a
concat list finds the films beside it by `/` alone, so a list named with `\`
finds none. An error of `execFile`'s names no file of ours, and GitHub's notes
leave such a one out: the tests' shared `run` (`tests/integration/output.ts`)
gives it the caller's place.

Left as it was: a picture that changes size in any other kind of film, a sound
that changes part way inside a film, a hole under 0.03 s, and the last frame of
a clip that runs past its film, which that build may hold 0.1 s longer.

## 78. What yt-dlp says of a video YouTube refuses, and what it gives besides words (2026-12-25/26)

Real videos on the development Mac, for the phone (`d2b07aa`;
`src/main/phone/video.ts`). §40 and §51 have the command lines.

- **A private or missing video exits 0.** `--ignore-no-formats-error` turns
  YouTube's refusal into a `WARNING:` line, and the details come back with no
  `duration`, no `live_status` and tracks `00`, which the app took for a video with
  no captions. So a YouTube video with neither a length nor a `live_status` was
  refused, and the reason is in the warning (`runMeta`, `refusalWarning`). An
  age-limited one has its details, tracks `00` and `availability: needs_auth`.
- **`<Untitled Chapter 1>` is yt-dlp's own name.** It gives one to every chapter
  without a title, and puts a chapter at 0:00 when the first one starts later (read
  in 2026.08.19's `YoutubeDL.py`; not seen in the videos measured). The phone takes
  it for no name.
- **Laughter and applause are tags in the caption track** (`[laughter]`, `[हंसी]`,
  `[प्रशंसा]`), each with its own time. The app's parser drops everything in
  brackets, so they are read from the track itself (`marksIn`,
  `src/shared/talkText.ts`). A comedy show of 57 minutes had 136 laughs. The Telugu
  words `marksIn` looks for were in no track read.
- **The replay graph (`heatmap`)** is 100 parts of equal length, each 0 to 1, or not
  there at all. The opening may stand high only because everybody who opens the
  video plays it, so `bestParts` (`src/shared/talkAsk.ts`) leaves out the first 30 s.
  Of the three graphs read the first part was 0.79, 0.11 and 0.32, and the highest
  came later in all three.

## 79. A shadow under a clip, or a glow round it (2026-12-26)

`Clip.shadow = { kind, color, opacity, blur, y }`, `src/shared/render/shadow.ts`;
the file in `plan.ts`, the screen in `src/renderer/src/shadowPreview.ts`.

What is laid under the clip is `strength x curve(blur(A)) x F x share`. `A` is
the clip's own shape (its clear parts, mask, turn), `F` what fades it, `share`
what gives way to the next clip in a transition. A shadow's curve is `a`, a
glow's `1 - (1 - a)^2`.

- **A clip that can be seen through has its shape taken out of its own cast**,
  `x (1 - A^4)`. Without that a dissolve between two windows with a glow turned the
  picture from 135,156,151 to 110,142,177 half way. With `A` once and not to the
  fourth, a soft edge had a thin line of 32 levels; to the fourth, about 2.
- **`gblur` with one step is not a gaussian** (16 levels off). With `steps=6` it is,
  5 % narrower than asked: the sigma is multiplied by 1.054. On all planes
  (`planes=8` is alpha alone) a coloured glow is dark at its rim, because the clear
  margin's black is blurred in: so blur the alpha, then lay the colour with `lutyuv`.
- **Blur a small copy.** A full-size `gblur` of six steps cost 17 ms a frame for one
  window at 1080x1920; at 1/2 to 1/16 and enlarged, 2.5 ms, within 5 of 255 levels.
- **`blend=c3_mode=multiply`** keeps the first picture's colour and multiplies only
  the alpha: one filter for what took split, alphaextract, blend and alphamerge.
- **A negative offset in `pad` centres the picture, without a word.** So the margin is
  at least as large as the distance down.
- **ffmpeg refuses a picture of 16256x16256 or more, and the whole export with it.** A
  clip whose shape and margin come near that casts nothing.
- **A moving clip's shadow** stood 2 px off now and then: `overlay` rounds each place
  by itself. The clip's own place is rounded first (`st`, `ld`, `trunc`) and the
  shadow measured from it. Not on a path of 80 points or more: ffmpeg's expressions
  end near 100 levels deep.
- **Cost**, on a busy Mac, so rough: 1 to 4 ms a frame for one window at 1080x1920,
  about 100 ms for a clip twice a 4K frame while it fades. Memory grows more: that
  clip 936 to 2,184 MB; a whole 4K frame 413 to 772 MB.
- **Screen against file**: within about 10 of 255 at the settings a press gives. Under
  Softness 20 the far edge can stand a pixel higher on screen; white at 90 % on black
  is up to 14 off.
- A clip without one is exported by the same text as before: 900 random projects.

**A canvas's `shadowBlur` is twice the sigma**, and neither it nor the offset follows
the canvas's transform. It also multiplies a shadow's opacity by the fill's: Glow on
words uses the square root. All glows are painted before any letter: row by row, the
next row's glow tinted a Highlight bar above it by up to 39 levels.

**A canvas lays a neutral mark ('!', '.', a comma, an emoji) at the other end of a
right-to-left row**, and Persian digits (not Arabic ones) that begin a row at its left.
Such a row cut into runs of colour comes apart, by up to 1,271 pixels, so it keeps one
colour. A row of letters, vowel signs, the Arabic question mark, semicolon and digits
can be cut: 0 pixels.

**Fade, Slide and Zoom out moved a line as one piece with one paint**, so a style's one
different word lost its look in the file: 2,114 to 66,088 pixels, now 0 (`cc77a4a`).
Captions in Highlight bar, Subtitle block or Underlined with one of the three now have
a piece for each word, as the same caption has without a move.

## 80. Masks on screen and in the file (2026-12-26)

The two were drawn by two rules, and nothing compared them pixel by pixel.
`tests/renderer/maskOnScreen.test.ts` does now, twelve shapes in a wide and a tall
frame, against ffmpeg: 1.5 to 5.5 of 255 levels apart at the worst, 27 on a few pixels
where a waving side meets a straight one.

Mended on screen only (`075ddf7`, `e485f0c`, `b9b0ca2`): a mask and a wipe were measured
on the picture and not on the clip's window; a photo with a Depth move ignored its turn,
window and mask; and a soft edge was a blur of the shape, half of it outside, so a window
ended in a hard line at half strength where the file fades to nothing.

**A ramp can be drawn exactly by filling the shape many times**, each time smaller, with
`globalCompositeOperation = 'lighter'` and an alpha of 15, 5 or 3 of 255: 17, 51 or 85
fills that add up to exactly solid. 85 fills of 620x1100 took 1.0 ms in the app on the Mac.
A mask that stands still is drawn once and kept.

Mended in the file (`46eec18`, `fcda749`), so **an edit made before can export
differently**, and then as the screen always showed it:

- **A feather wider than the corners** (Layout's are 12 %) left the whole window
  see-through: at 40 %, 30 % of its strength. The rounded-box distance goes no deeper than
  the corner's radius; past it the nearer side is measured: no dearer for an upright
  window, about 40 % for a turned one (176 and 264 ms a frame at 1080x1920, against 185).
- **The corners' radius was a share of the wrong side**: the smaller of the two shares, and
  always of the height. In a 9:16 clip the corners were 1.8 times as big as on screen
  (77 px where 48 is right, at 400x711). `maskExpression` is told the stream's size now.

**A `geq` may not keep a number for a pixel.** The first form of that formula held its two
halves in `st`/`ld`, and on Windows the window came out as noise, up to 255 levels off,
while the Mac's was right (CI run 52021494121). The 2018 build works a `geq` out in several
threads over ONE expression, so with one set of variables (`libavfilter/vf_geq.c` at
f22fcd4, `AVExpr *e[4]`); 4.4 has one for each thread (`e[NB_PLANES][MAX_NB_THREADS]`).
What every row stores the same is safe, so a moving mask's curves are (§ "A moving mask").
Written out now, byte for byte the same picture over 264 shapes, and
`tests/oldestFfmpeg.test.ts` ("no pixel of a geq keeps a number for itself") refuses the
other form on the Mac.

Not touched, and worth a look: **a mask that stands still is worked out by `geq` anew for
every frame of the export**, about 200 ms a frame for a rounded one at 1080x1920 on a busy
Mac.

## 81. Rings in a glow, and the grain that hides them (2026-12-26)

A glow over the whole frame runs through a few dozen steps of light, and the file showed
them as rings. Rings left, in levels of light, Cb and Cr, Blue glow at 1080x1920, crf 20:

| | light | Cb | Cr |
|---|---|---|---|
| no grain | 0.30 | 0.21 | 0.28 |
| grain, one pixel | 0.04 | 0.14 | 0.17 |
| grain, squares of 2 by 2 | 0.03 | 0.05 | 0.06 |

- **The grain is added before the rounding and in squares of two pixels**: yuv420p keeps
  the colour planes at half size and averages single pixels away. Two levels at most.
- It stops at black, at white and at the colour around, or its end is a ring itself.
- crf 23, 26 and 30 strip it step by step; at 30 a trace is back.
- Painted in turns of 4 ms on main's thread (`src/shared/render/cardPixels.ts`,
  `src/main/titles.ts`), one card at a time, up to 9 megapixels; past that the plain SVG.
  The PNG is 1.0 to 1.9 MB at 1080x1920.
- The harness draws glows without grain: rings there are the harness's.

## 82. A photo in printed dots, and cutting the person out of it (2026-12-27)

`Clip.cutout`, `src/shared/render/dots.ts`, `src/main/cutouts.ts`, `src/shared/cutoutFacts.ts`;
the finder is the Depth tile's (`sidecar/forge_sidecar/capabilities/salient.py`), 109 MB,
downloaded by the person's press. Without it the whole photo is printed.

- **The printed picture is RGBA, never a palette** (§71), and the paper's colour is kept
  under the clear part, so no dark rim comes when it is enlarged: never darker than 247
  at 40, 70 and 130 %, turned, and with a slow zoom.
- **The approved threshold is a curve.** Flat greys of .15, .3, .5, .7 and .85 get an ink
  share of .095, .225, .5, .775 and .905. The test holds that curve within 2 %.
- Dots of `fine .009`, `medium .0118`, `large .015` of the canvas's shorter side, where the
  picture is SHOWN: so a print made for a small window is made again for a large one.
- A print takes 0.17 to 0.45 s at 1080x1458, 0.22 to 0.48 MB. A cut takes 8 to 15 s on a
  busy Mac, and the same photo again 10 ms (the outline is kept).
- **The finder takes about 8 GB for some ten seconds.** It took 13.7 GB from the second cut
  on; `enable_mem_pattern` off and one cut at a time hold it at 8.2. It is dropped after 30 s
  of rest.
- **On a Mac, dropping it gave the memory back once only**: from the second time on macOS
  keeps large freed blocks (8,225 MB still held after the second rest). `MallocLargeCache=0`
  in the helper's environment (`APP_SWITCHES`, `src/shared/sidecar/helperPython.ts`) ends it:
  78 to 79 MB after each of four rests. Apple does not document it, so a test in the real
  helper guards it. It costs an stft over two minutes of sound 30 ms (113 to 143). Measured
  with the development Python, not yet with the installed pack.
- **A head is found by its neck**: at most .88 of the head's width, and below the smaller of
  .4 of it and .22 of its height. A flat limit of .22 took a thick tree, a map's pin and a
  robot's antenna for people. A child at a parent's shoulder counts as a second head
  (`besideThem`, .4); at .25 a rucksack does too. Not found: a wide-brimmed hat, a head tilted
  40 degrees, hair twice the face's width; the picture is then framed as a thing.
- Opening a project makes again the prints that a clip shows (at most 200): 12 of them in 6.4 s
  on a busy Mac, with a line at the window's foot and its Stop from the first second.
- Fair hair with light clothes can print as one grey field. Seen on a drawn figure only.

Older, not mended: **a turned picture has a thin dark line at its straight foot in the file**
(`rotationFilter`; 183 on cream).

## 83. A colour card's shape, the gap between a text's lines, and two faces (2026-12-27)

`SolidSpec.shape`, `src/shared/render/cardShape.ts`: circle, bar, star, brush, dots.

- **The export draws the shape's own box at the size it is shown**, with 4 clear pixels round
  it (a turned one has a dark line without them), up to 9,000,000 pixels. Four seconds at
  1080x1920 on a busy Mac: the ground alone 1.82 s; with a star 5.41 s, where a canvas-sized
  picture enlarged took 6.16 s and came out soft; with a large circle 2.59 s, where a mask
  took 13.77.
- **It keeps the canvas-sized picture** where the clip has a crop, a move, zoom keys, a filled
  box, a box of another shape than the canvas, or a blur mask, and where the card is another
  clip's shape: ffmpeg fits a small picture into the box and so enlarges it, and a blur takes
  in the black past the 4 clear pixels.
- Window against file, twelve cases: the area .9978 to 1.0039, the place within 1 px, the mean
  difference 1.0 to 2.3 of 255. ffmpeg lays a picture on an even pixel, so a file can stand
  1 px from the window, 2 when turned.
- The card's own colour is kept under its clear part. The dots' step is a share of the
  shorter side AT SCALE 1: `shapeInto` divides it.
- `TextSpec.leading`, .6 to 2 times the letter's size, 1.18 when absent. 3,345 drawings of a
  card without one are the same picture as before.
- **A card's picture is told apart by its `version`**, and a card whose file had none kept its
  first redraw in the window for good, since NaN + 1 is NaN, while the export was right
  (`42d74f9`). Found by a hand-made project in the real app.

**`new FontFace` without a weight registers a file of several weights as 400.** The browser then
thickens most faces at 600 and up, but not Bricolage Grotesque, whose file calls itself an
extra bold: it was drawn thin at every weight. `faceWeights` (`src/shared/assets/catalog.ts`)
names a face's range, from 400, and every `new FontFace` passes it (a test counts the calls).
Words in that face that ask for bold are really bold now, and 5 to 7 % wider. Montserrat,
Oswald, Playfair Display, Rubik, Cinzel, League Spartan, Syne, Teko, Fredoka and Unbounded are
still thickened and not in their own bold.

**The same face has an optical size axis**: its letters are up to 11 % wider at 12 px than at
96 px and more. Measure words at the size they are drawn at on a 1080 frame
(`src/shared/posters/letters.ts`), and leave the wrap width room.

## 84. Posters: words, a printed picture and shapes as ordinary clips (2026-12-27)

`src/shared/posters/`. `layouts.ts` is the one table of the twenty designs: a new design is a
row there, and no code names one. A poster is only clips (`Clip.poster` says which line they
belong to), so every part can be changed by hand afterwards.

- **A slide's first frame stands exactly one frame's width outside**, so whatever reaches past
  the frame's edge, a turned block for one, is already seen on it; and parts that hide each
  other's edges slide for the same number of frames.
- **Each still is decoded with as many threads as the computer has**: ten posters take 5.4 GB to
  export, and 2.2 GB with `-threads 1` before each `-i`, the same file, 9 % slower. Not built.
- **A design that covers the middle of its picture** (`hidesMiddle`, the strip) is not put by itself
  over just any prop: under it a tick is a plain disc and a heart is no heart. `KNOWN_BY_ITS_ENDS`
  (`pictures.ts`) are the 43 of 138 it may cover, chosen from exported posters: judged from small
  drawings the heart had passed. A new prop is judged the same way, as a poster at its real size.
- `saved.ts` checks what a project file says of a poster; `inputs.ts` holds what one was made
  from; `refaced.ts` sets its words in other letters. A poster made again stays below what the
  person laid over the old one.

## 85. A sound on every prop, and where a poster stands whole (2026-12-27)

`assets/app_sounds/`: 52 real recordings (BigSoundBank, CC0, `SOURCES.txt`) and the Library's
own swoosh, mono 48 kHz, at most 1.8 s, each starting within .13 s. `src/shared/edit/propSounds.ts`.

**One level for every project cannot work.** The export lifts the finished mix as one, so under
a voice recorded at -39 LUFS a fixed level stood up to 22 dB OVER the voice. The level is set
once, from the voice the sound lands over, read from the peaks the timeline draws
(`propSoundLevel.ts`). Real exports, all 52 under each voice, dB under it for the loudest, the
middle and the quietest sound:

| what is heard with them | loudest | middle | quietest | of 52 within 6 to 12 dB |
|---|---|---|---|---|
| a talk at -39 LUFS | 8.0 | 9.4 | 16.1 | 45 |
| a talk at -19 to -44 LUFS | 6.7 | 8.2 | 14.8 | 48 |
| a mastered song, -12 and -14 | 9.1 | 10.6 | 17.3 | 38 |

- 0 samples late at 24, 30 and 60 fps, and no click at either end (a step of .0004 at most).
- A reading trap: a mono file laid into stereo plays 3 dB down, and ffmpeg's float downmix is
  3 dB over the 16-bit one the waveform reads.
- A sound whose file this copy of the app does not have is left out of the export
  (`withoutMissingSounds`): ffmpeg stops at the first file it cannot open.
- The sounds' tracks do not count among the twelve (`trackCount`), or a few props on one word
  left no track for the next picture; and they have a number of their own, two, or posters that
  fill the twelve left the props silent. A third is made only for a sound that is moved.
- **A film in which only props are heard is made louder, but never squashed** (`onlyPropsHeard`,
  `gainUnsquashed`). They are short and far apart, so the loudness itself is reached only by
  flattening them: of six posters the dog came out at -7 LUFS and the camera at -10 in their loudest
  tenth of a second, held down by the limiter by 8 dB and more. Not lifted at all, a spoon in a cup
  was 11 dB under the film the owner had liked. One gain that stops where the limiter would begin
  puts all six at -16 to -17, each lifted by the same 7.8 dB. When the voice goes, a level the app gave for it goes too
  (`unlevelPropSounds`): one set for a talk at -36 LUFS was 18 dB too quiet alone. The level the
  app gave is written on the sound (`Clip.propSoundLevel`), and while its fader stands there nobody
  has touched it: worked out from the project before the edit it was known for one edit only, and a
  talk and a song deleted one after the other left the sounds 21 dB too low.

**A word that comes in by itself is not on the picture at its clip's first frame.** Who wants to
show a poster whole asks `standsWhole` (`src/shared/posters/lay.ts`), not for its start.

## 86. Posters on a song and on a voice (2026-12-27)

Measured on two sounds of the owner's, a song recorded off a phone and 25 s of speech, in films
the app itself exported.

- **A drop is heard before the beat it is given on.** The helper puts a drop on the nearest beat it
  tracked, and in a soft song those wander (gaps of 534 to 650 ms): 7407 ms, where the bass comes
  in at 7140. A cut a quarter of a second late is seen. `drops[].hitMs` is the moment the sound
  itself jumps, and the posters are cut there: at 5.70 s of the film, on the jump. `ms` is as it
  was, for Beat sync and the Director read it: the same lateness is theirs still, for the build of
  beat sync with videos.
- **A recording of a reel ends with the reel's beginning**: after 13.49 s and 160 ms of nothing it
  is what stood at 1.83 s (likeness .98). `stopsMs` beside the beats says where a song is over: at
  such a place, or where only silence follows.
- **Where a song is played again** is chosen by the sound (`sidecar/forge_sidecar/again.py`): whole
  bars apart, never back to a quiet opening, the likest pair; then moved by up to 80 ms to where the
  hits lie on one another, for a bar line is up to 57 ms beside them, but only where that place is
  clearly liker: in soft music all of them are alike, and it went 54 ms off by chance. On 33
  made-up songs with a known tempo the join is 1 ms off in the middle (13 with the bar lines
  alone); two of about five seconds stay 40 and 52 ms off. It is left before a fade begins. A rest
  inside a song is not its end (looked for in the last fifth). The two times cross for .1 s
  at equal power, as an overlap on one track does anyway; with no beat known the whole is played
  from its first sound to its last and they cross for a second. In the exported film the second
  time was 0.0 ms off, likeness .994, with no dip.
- **A song under a voice**: the loud part of that song was 5.4 dB over the voice (-11.7 dB for
  -17.1). The track of a song somebody has called one is marked to step back, and one at full volume is laid at .35, as
  Best clips has its music.
- **The big word is laid .15 s before its beat**: its zoom looks whole that much later.

## 87. A video as a printed picture, and posters over a talk (2026-12-28)

Measured on a talk of 95 s off a phone (720 x 1280, 30 a second) and a 4K clip, with both ffmpegs'
rules in mind (`tests/oldestFfmpeg.test.ts`); the prints have run on Windows only in CI.

**The person.** Google's selfie segmenter, 249,537 bytes, read by our own reader
(`sidecar/forge_sidecar/workers/tflite_onnx.py`, five more steps) and run on onnxruntime: 256 by 256
in, 256 by 256 out, 4 ms a frame, 123 MB for the helper at the most. Main decodes, so the frames
that are cut are the very frames that are printed. Each mask is one part the frame before, two its
own, one the frame after, and never over a jump: the outline trembles half as much.

**The print** (`src/shared/render/dotsFilm.ts`, `src/main/render/dotsFilm.ts`): the still's rule
(§82) as one filter graph.
- What decides black and white is taken once for the whole stretch, from every fifth frame, or the
  picture breathes. The dots' screen stands still and is drawn once.
- Every blur is made on a copy so much smaller that it is a pixel or two there: a fifteenth of the
  time, and no eye tells.
- Both sides even: an odd one ends the print ("mergeplanes: SAR 811:810").
- The colours are written in the file (BT.601, as a card's picture gets): a player takes a large film
  for BT.709, and the paper of the print is not the paper of the card beside it. In the export the
  red of both is 228,38,30.
- 90 frames at 1088 wide: .8 s for the small frames of 4K, .5 to .9 s for the person, 6.2 s for the
  dots and the writing. One film is printed at a time, whoever asks. Nine posters and three labels
  of the talk: 37 to 45 s for the first Build, .2 to .4 s for one with the prints there.
- A key frame twice a second, for the window seeks.

**`tmix` begins a frame later in the Windows build** (read in the source at f22fcd4 against n4.4: it
keeps its third frame to itself, and gives its first mix with the fourth). A run held by one frame
at each end came out one short and one ahead: the face a picture before its outline, two after the
next cut. One more is held in front now, and the mix of the held ones is told by its clock (`trim`
at three quarters of a frame), which is the first of its three frames' in both builds. The Mac's
test takes the first mix away and wants the same frames; it asks first whether this ffmpeg does so
by itself (three frames are one mix, or none), or it takes two away there. CI on Windows found it,
and nothing here could have.

**The outline stands in a file of its own, and is joined to its picture before anything else**
(`plan.ts`). Joined last, scaled to the clip's box, it was the whole outline over a part of the
picture as soon as a clip was cropped, moved or longer than its file. Two rules came with it:
`deshake` drops an alpha channel, so the film is steadied first and the outline merged after; and
`alphamerge` ends with the shorter of the two, so the last frame is held behind it (`tpad`).

**A film with no index of its key frames (`.ts`, `.mpg`)** begins at the next key frame when it is
opened at a place, and where none comes any more ffmpeg crashes. A print opens it 12 s early (x264's
usual 250 pictures are 10.4 s at 24 a second). Of 66 places in `.ts` files 53 were wrong by up to 11
frames, now none; `.mpg` is still 2 or 3 frames off at about half the places, by the file's own
clock. An ordinary `.ts` clip outside the posters still begins at its next key frame.

**A printed film behind its end** is opened on its last frame and held there: opened behind it, ffmpeg
makes no film at all. In the app it counts as having no end (`maxDurationAtSpeed`), so a poster can
be pulled longer, and the next Build prints the rest. Whoever shows a frame of one asks `frameInFile`.

**A key of a film**: its size and three pieces of 4 MB. All of a wedding's 40 GB would be minutes.

**The lips go with the voice.** After a cut in the talk a moving print is shown in up to four pieces,
each where its frames are said now, and a piece that has to wait does so at its start. Where the face
would stand still for more than .35 s, Build prints it anew. No piece is shorter than three frames.

**Times over a talk.** A poster stands 1.5 s at the least and 4.5 at the most; its big word is seen
for a second. A label comes with the first word of its line, its small words at once and the big one
when it is said: coming .8 s before the big word, it left up to two seconds that nothing on the
screen said, for captions rest for the whole of a line that a poster or a label shows. They rest from
the last frame before a word begins: an export draws a word that begins inside a frame from that
frame on.

**What runs at every frame that plays, or at every step of a drag, is kept by its clips.** Captions
worked out anew at each frame cost 50 ms on a talk of 25 minutes in 300 pieces; now .06. A step of a
drag there went from 104 ms to 19. `tests/talkSpeed.test.ts` counts the work, not the time. A talk of
an hour and a half in 300 pieces is still 32 to 65 ms a step.

**Captions under a face.** The finder's box ends below the chin that is seen: its foot is at .67 to .80
of the frame where the chin is at .60 to .70. On 192 half-seconds of the talk no caption touches the box
above .85, .87 or .90 of its height (33 did at .85 before, 89 at .90). To clear the whole box they would stand 3.5%
lower, where a phone lays its own buttons.

**One row, whoever draws it.** libass counts the spoken word at its larger size in its own wrap, so a
card that just fits breaks into two all the same. Every line of a talk is written with `\q2` and no
`\N`; the widths are measured before (`captionMeasure.ts` in the window, the font's own table in
main), and a card that does not fit gives its words to the next one. No card is there for less than
.4 s.

**Words that were put right have no times.** Of a line typed with more words or fewer than were heard,
those that were heard too keep their time, and the ones between share what lies between, the longer
word the more of it, never over a rest (`src/shared/captions/typed.ts`).

**Grouping a transcript's words is not free**: 1.8 s for 5,332 words in 200 pieces, because it was
done again for each piece, three times a press. `groupsOf` keeps it by transcript: 80 to 100 ms once.

**An outline is laid before the letters, whoever asks for it.** A text style without one of its own
had the clip's outline painted after the fill. Captions bring one a sixth of a letter's height by
themselves, half of it over the letter: in 31 of the 42 styles they were black bars (since
2026-09-16, found by an export with a drawn style). `tests/textPaintColours.test.ts` asks it of
every style.

## 88. The long pauses of a talk, told by its sound (2026-12-28)

For the press in My video (`src/shared/levels.ts`, `src/shared/posters/pauses.ts`,
`src/main/levels.ts`). Measured on a talk of 95.7 s off a phone and on made-up ones.

**The words' times do not show the pauses.** The transcriber lets a word last until the next one
begins: by the words the talk has 10 pauses of .7 s and more, by its sound 23. So the sound is read,
a level each hundredth of a second, and a word's time only holds a cut back. The waveform's peaks
are too coarse (at most 4000 for a whole file). 96 s of sound are read in a quarter of a second.

**On the file's own clock**, `aresample=16000:async=1:min_hard_comp=0.03:first_pts=0`, as the export
lays it: a sound that starts late would have its pauses early. And `highpass=f=120`: a room's hum was
as loud as the end of a word.

**Quiet is told by the room and not by the voice.** At first it was 21 dB under the voice, and a sound
of up to a second 10 dB under it counted as a breath. A second person further from the microphone is
made of just such sounds, and the transcript has none of that one's words to hold a cut back:

| seconds of speech cut away | before | now |
|---|---|---|
| a second person 14 / 18 / 22 dB under the first | .13 / 8.27 / 19.15 | 0 / 0 / 0 |
| a whisper 12 / 17 / 21 dB under | 2.18 / 6.09 / 13.82 | 0 / 0 / 0 |
| short remarks 10 / 13 / 16 / 20 dB under | .91 / 2.65 / 4.86 / 5.97 | 0 / 0 / .67 / .84 |

Now it is what lies within 8 dB of the room (nearer in a loud one, and with less than 9 dB between
voice and room nothing is guessed), and a click of .06 s. It finds fewer: 17 in that talk and not 22.
A pause that stays costs nothing.

**What is left**: .15 s after a word, .35 s after one that ends a sentence, .2 s before the next. The
rest after a thought was shorter than a stumble inside one when both got the same. The difference is
all behind the word: before the next one a poster stood in it and hid that word from the captions.
Under .3 s nothing is cut.

**A word with a pause in it** has its middle in what was cut, and was in no piece at all. It is read in
the piece with the most of it; in the last one with enough of it 96 of 2880 came up to .8 s late. This
holds only where the press cut (`Project.talk.pauses`): at a cut by hand such a word is a word that
was cut, and a project where nobody pressed reads as it did.

**Two recordings of one moment** rise and fall together: .77 and more alike for a recorder or a camera
further off, .13 and less for a song, other people, or the same person at another time; a song that
was in the room while the talk was filmed .6 (`sameMoment`: .7 is asked, .85 under 8 s). They are cut
with the talk. Left alone, a recorder's sound was 10.8 to 13.9 s behind the lips at the end of that
talk; now 0.

**A clip begins its frames at the cut**: `fps=N:start_time=0` for every ordinary video clip in an export
(`plan.ts`), as a followed crop had it. A phone leaves pictures out in the dark; a clip cut where one is
missing began with the next one, and all of it was seen up to .1 s before it was heard. Films with a
steady rate come out as they did.

**A tick at a cut in a quiet room.** Every room has a hum under 120 Hz, and where a stretch is left out it
jumps from one place of its wave to another: steps of .01 to .03 in a film made 27 dB louder. Above 1 kHz
that was up to 9.6 dB over the loudest of the room within .15 s, at two of 15 cuts plainly. A made-up room
of hiss alone does not show it, nor does the level of 5 ms with the hum in it. So in the file the sound
goes down and comes up again there in 5 ms each (`jumpFadeFilters`), at every cut that leaves a stretch
of one recording out, by hand too; not at a split, not where a song begins again, and not where a fade
is.

**Known limit: the length of Windows' command line.** Each piece is an input of its own. By reckoning, a
talk of ten minutes with 30 posters goes from 20,061 to 28,786 characters with the press, one of
fifteen minutes from 20,137 to 32,510; Windows takes 32,767 and the export then says that there are too
many pieces.

## 89. Where a song's beats are, and where a picture changes on them (2026-12-29)

`sidecar/forge_sidecar/beat.py` reads them, `capabilities/beats.py` answers with them, and
`src/shared/automation/cutPlan.ts` and `beatCuts.ts` cut on them. Measured on seven real songs (two trailers and
a third with drums, a film score, a theme with singing, and two parts of one electronic track whose speed is
known exactly) and on several hundred made-up ones, whose truth is known.

**What was wrong.** `librosa.beat.beat_track` works in steps of 23 ms and in a table of speeds: 117.45 and
129.2 beats a minute are its steps, not the songs'. A song at 120 was read as 117.45, its beats up to 77 ms
late; the known track at 175 was read as 172.27 in one part and as 117.45, two thirds of the truth, in the
other. "Beat 1" was chosen by the lowest band and in one trailer was the weakest of the four.

**One measure for all of it.** How much louder each of 24 bands is in the 23 ms after a moment than in the
23 ms before it, a look every 5 ms. The two halves mirror each other, so a steady sound gives nothing and the
largest value lies ON the moment a sound begins, not half a window beside it. From that: a speed for each
moment, the beats, whether they are a double, a half or three halves of the true ones, the fewest even
stretches they make, and what begins a bar (of four or of three).

| | before | now |
|---|---|---|
| the known track, first part: 340 beats | 172.27 bpm | 175.0, all within .7 ms, 85 of 85 bars |
| the same, second part: 228 beats | 117.45 bpm | 175.0, all within 1.6 ms, 57 of 57 bars |
| made-up songs in four, speed right | 51 of 96 | 76 of 96 (the rest mostly half or double, which still cut well) |
| made-up 3-3-2 rhythms, speed right | 8 of 40 | 31 of 40, none at three halves |
| photos of Beat sync within 34 ms of a beat, five songs | 56, 13, 64, 87, 38 % | 94, 96, 100, 100, 100 % |
| memory for a song of four minutes | 973 to 1,021 MB | 763 to 770 MB |
| time for it on a busy Mac | 3.4 to 3.8 s | 5.2 to 6.0 s |

**A song without a beat says so.** `sure` is how clearly the beat is heard; under .35 there is none
(`beatIs: 'none'`), and a film score is cut on what comes in. Of 128 made-up songs without a beat two came
over it, the most .48. A high `sure` is no promise that the beat is right: a rhythm in 3-3-2 was read at
three halves of its speed and very sure, until that was asked for by itself.

**Hits.** Where something big comes in, with how strong it is, whether it is sharp and how long it was quiet
before. 84 of 84 blows in made-up trailers, the middle error 1 ms, and none in the silence before a blow:
there were 72 of those at first, the 23 ms after a moment already holding the start of the next one.

**The file's own clock.** A sound that begins late in its file was read as if it began at 0, and every beat
came 128 ms early. The decode uses the words the export uses (`aresample=…:async=1:min_hard_comp=0.03:first_pts=0`)
and never seeks to 0.

**A cut is on the frame its sound falls in**, so the picture is there first by less than a frame. In two films
of 45 s, read back frame by frame, 57 of 57 changes were 0 to 29 ms before the beat or at most 5 ms after it.

**Changed with it, in photo reels.** The first photo stands from the song's first frame (the screen was black
for up to 7.5 s until the first beat). A long opening without a beat changes its picture on what is heard. A
drop is cut where its sound comes in, not a beat beside it. Two cuts within .6 s of a drop are one. In a song
in three a photo stands about as long as in any other. A song played faster or slower is cut at that speed.

**The pieces for videos** (`planPieces`): every place a picture could change on has a price, by its place in
the bar and by what is heard there; every length has one, by how far it is from what so loud a part asks for;
the cheapest way from the first frame to the last is the plan. Calm, Normal and Fast are lengths in seconds,
so a pace is the same film at 70 beats a minute and at 174.

**Not read well**: clicks alone, 11 to 20 ms early; a part of a few seconds of a slow song in six; a sound
under two seconds has no beats at all. Tests: `tests/integration/beats.int.test.ts` makes its own songs
(`madeSongs.ts`) and skips itself where `sidecar/.venv` is not there: in a clone link it, and count 40.

## 90. A reel of videos: what its pieces ask of the export and of the preview (2026-12-29)

`src/shared/automation/reelMoments.ts` puts the files into the song's pieces, `reel.ts` makes the clips,
`src/shared/render/parts.ts` and `src/main/render/exportParts.ts` export an edit that is too large for one go,
`src/renderer/src/playersInStep.ts` keeps the players with the clock. Measured on an M1 Pro with 16 GB and the
bundled ffmpeg, on made-up films whose every frame carries its number.

**Every clip of an edit is open from the first frame to the last.** ffmpeg opens all inputs at the start and
its decoders hold pictures of each to the end, whatever is on screen:

| one piece in a tall 1080x1920 export | memory |
|---|---|
| 1080p, H.264 | 95 MB |
| 4K, H.264 / HEVC | 281 / 313 MB |
| a photo of 12 million pixels, JPEG / PNG | 65 to 72 / 830 to 1,030 MB |
| the run and the encoder: x264 / x265 / ProRes | 649 / 534 / 143 MB (at 4K 2,339 / 1,790 / 468) |

A film of ten bits a colour (a phone's HDR) takes twice that, and more cores take more: a decoder holds two
pictures for each of its threads and five. So a reel of 30 pieces of 4K asked for about 10 GB, and of 60 for 19.

**In parts.** Past a third of the computer's memory in all and a sixth for the clips, or 200 open files, or
30,000 characters of a Windows command line, the export is made as a row of marked ranges with the picture
only, the sound once and whole, and all of it joined without another encode. One go against parts, every frame
the right one: 40 pieces of 1080p 4,477 MB against 1,565, ten of 4K 3,753 against 1,555, and the same work for
the processor (75 s against 74). What it took to make the file the same:

- `concat` takes a part to be as long as its file says, rounded up to a thousandth: at eight parts the last
  picture was 3.6 ms late. Each part's `duration` stands in the list, counted from the edit's start.
- The list and the parts are bare names in the folder ffmpeg runs in: by a whole path `concat` looks for the
  parts where the path's last `/` is, which a path of Windows' has none of.
- `-auto_convert 0` for libx264, or its headers stand in front of every key frame as well. Not for a
  computer's own encoder, which is not known to write the same ones for each part.
- The Mac's own encoders (VideoToolbox, H.264 and HEVC) join as well as libx264 does. They write some pictures a
  tick of 1/15360 s beside their time, in one go too, so a test that compares times to the tick is red there.
- Join and AAC in one step put the picture 21 ms late. The sound is a file of its own first.
- A part that begins inside a clip draws it from the clip's own first frame, as every marked range does. Of a
  clip that only plays the front is left out in whole seconds, and the input is told so by `-itsoffset`, not
  by `setpts`: that one, in the 2018 build, leaves the end of the stream where it was, and `fps` then drops the
  last one or two pictures.
- A `.ts` or `.mpg` film used from its first frame begins for ffmpeg where the first stream begins that is read,
  so a half that reads the sound alone had it up to .4 s early. `-itsoffset 0.000001` in front of it, in a half
  only, keeps the file's own beginning.
- A part ends where a clip begins or ends, at the cheapest such place, so not inside a dissolve where a plain cut
  is near. Where one has to, it is right all the same: `tests/integration/partBorders.int.test.ts` lays parts
  over one go for every kind of clip. **A new kind of clip or effect goes in there.**

**A film's sound is often longer than its picture**, and `durationFrames` is the longest of the two. The last
moment of a short clip then showed one to eight black frames right before the cut, in the file only: the
window holds the last picture. Main now says where a video's picture ends (`videoCuts:find`), and no piece goes
past it.

**`adelay` in samples counts at the rate the link has.** One song at another speed, alone in an export, goes
straight into the limiter at 192 kHz; ffmpeg put the resampler in front of the delay, and a song due at 3 s was
heard at .75. The project's rate is said once more behind the delay, for clips with a changed speed only. An
older fault, met here.

**A wide film in a tall frame** keeps the middle third. Where the same moment comes again it is framed another
way: closer, or, where that would be soft, a fifth of the frame aside. Half a frame aside, as it was first,
cut whoever stands in the middle in two.

**The preview was black after cuts**, in every edit of many videos: older than this work too. A player was put
right by a jump whenever it was more than .18 s from the clock; a jump has no picture until it is over, and in
a big film it takes longer than .18 s, so the player was behind again before it arrived. And a kept player
stood at the end of its piece when the edit was played again. 40 pieces of 1.5 s, frames of the window with
nothing on the canvas:

| | before, first / second play of 3,599 | now |
|---|---|---|
| 1080p | 264 / 1,719 | 0 / 0 |
| 4K H.264 | 226 / 297 | 0 / 0 |
| 4K HEVC | not measured | 0 / 0 |
| 4K, .8 s a piece (1,919 frames) | not measured | 0 / 0 |

A player on its way is left alone, is sent to where the clock will be when it arrives, and makes up for up to a
second by its speed while it is silent; the canvas keeps the picture before it for up to a second; the next
players go back to the start of their piece before their cut. That is for a player that is late while the clock
runs on. Where the clock itself was moved (a click, a loop that begins again, Play after a while: more than .1 s
beside its own way) the player jumps with it, however near it is: made slower instead, a talk went on from where
it was for three seconds. So the preview's clock is read AFTER the drawing: read before one that took a third of a
second, it looked like a clock somebody had moved, and a talk jumped back and said things twice. The canvas waits only for a film it would be black without (`filmsSeen`,
`players.ts`): waiting for the top one, it stood still for a small sticker and for a film behind a photo. Opening films earlier (six of them, five seconds)
made it worse. An open film of 4K counts as four of the 48 places kept, so forty pieces hold 12 open: .7 to
.9 GB for the whole app; with the Beat sync tile open beside it and forty 4K videos in that 1.3 GB, and once
42 pictures of the window black in the first play. **Still so: 4K comes at about twelve pictures a second here.** Only smaller copies
for playing would change that.
An ordinary clip whose sound outlasts its picture exported up to eight black frames before the next clip, where the
reel's own pieces and the Moment bar stop at the picture's end: §91.

## 91. A clip that runs on behind its film's last picture, and a film's sound opened by itself (2026-12-29)

`openFilm`, `goOn`, `openLate`, `holdsLast` and `filmSounds` in `src/shared/render/plan.ts`; `probeFilmEnd` in
`src/main/ffmpeg/probe.ts`, asked for every film an export draws by `src/main/render/filmFacts.ts`. Its test is
`tests/integration/filmEnd.int.test.ts`.

**What was wrong, for as long as there has been an export.** A file is as long as its longest stream. In a phone's
clip that is often the sound, by a few frames; in a recording of a still screen the last picture comes seconds
before the end. The window goes on with the last picture. The export went black, from the last picture to the cut;
a clip cut behind it altogether had no picture, and slowed or held it ended the whole export:
`tpad=stop_mode=clone` on a stream with no picture at all ends ffmpeg itself (SIGSEGV, exit 139).

**What it is now.** Main asks where each film's last picture begins. A clip that needs more than there is, is
opened at that picture at the latest, and the picture is repeated IN FRONT of all that is made of it, so a speed, a
dissolve, a key and a move run on. Held over the finished frame instead (`overlay`'s own `eof_action=repeat`, the
first version) a fade, a dissolve and every key stood still.

- `-ss` drops the pictures that began before the cut, so a cut inside a still ending gives NONE. `-noaccurate_seek`
  lets everything from the key frame on through, and the `trim` takes off what lies before.
- In a film of open groups of pictures the decoder keeps back the last few when it is opened near the end: of a film
  of 15 pictures a second, opened a tenth of a second before its last, none came. So it is the last one that COMES
  that is repeated, which may be one to four before the last there is. Which one that is depends on where the film is
  opened, so a part that begins late (`openLate`) opens it no later than a whole export does, or the still picture
  changed at the border.
- `tpad` repeats at the stream's own rate. A browser's recording says a thousand a second (`r_frame_rate`
  1000/1, `avg` 0/0): 15 s of one took 101 s to draw, and 9.5 s with the repeated ones thinned to one in 15 ms.
- And it counts them on the stream's own clock: at 30 a second an MKV's thousandths put each 33 ms behind the last and
  not 33.3, so after two minutes a fade stopped half way. A tenth more is asked for than is needed.
- A film with no index (`.ts`, `.mpg`): a seek lands on the NEXT key frame, and behind the last there is none. It is
  opened on a key frame at least 0.2 s before its last picture; that is read from its packets, by the time they are
  DECODED at.
- ffprobe marks a packet that is never shown with `D` in its flags: a phone's trim leaves the pictures in the file
  and only changes its edit list. An old AVI's packets have a `dts` and no `pts`, and one of a few bytes stands for
  each picture its recorder dropped.
- The files are asked before the export starts. One on a drive that does not answer is let go of after 15 s, and at once
  at Stop and at quit (an `AbortSignal`): an ffprobe left behind stays when the app is gone.
- `overlay` still holds the last frame of these clips, of every re-timed one and of every AVI's, for a frame that is
  lost at the end of a stream. Forty of 1080x1920: 4.8 GB, 5.1 reckoned (`parts.ts` counts three pictures more for each).

**A film's sound is an input of its own, for every film clip that is heard.** One input that gives the picture and the
sound makes ffmpeg read on in every file for the mix, and hold the pictures it decoded on the way. Cut-up talk with its
sound, 1080x1920, memory in MB:

| | one input | two | the same, muted | reckoned |
|---|---|---|---|---|
| 8 clips of 2 s | 3,285 | 1,448 | 1,321 | 1,402 |
| 8 clips of 8 s | 3,823 | 1,452 | | |
| 20 clips of 2 s | 5,737 | 2,475 | 2,282 | 2,543 |

In the same time. It costs one more open file and one more name on the command line for each, which `parts.ts` counts.
A film with no index gets its own beginning on both (`ownBeginning`), or the two drift apart: for ffmpeg it begins where
the first stream begins that is read.

**Clocks that tick once a picture** (an AVI, some MOVs), in a project faster than the film:

- a freeze is made by `loop`, counted in frames of the project and on a clock of its own (`settb=AVTB`). On the
  film's, a long one from an MKV ended one to three frames early, and a short one from an AVI one or two;
- `settb=AVTB` on a film that plays is NOT safe: of a film of 60 in a project of 30 it showed 167 of 526 other
  pictures, unevenly.

**A photo was read 25 times a second**, and in a project of 60 the last of those was over before the clip was: at one
length in four the photo's last frame was black. It is read for one picture more. `-framerate` cures it too, and a
photo of 24 million pixels took 5.9 s where it took 2.5.

**A ramp of a slide show** (one picture a second) may have one picture in the whole clip; the ramp's clock ends
where it begins, `fps` hands on nothing, and a two-up of it ended the export. Two more are repeated behind its
`setpts`, only where the film's end is known: where it is not, nothing is repeated at all, or `tpad` with nothing to
repeat ends the export.

**A film used as a shape** begins with `fps=…:start_time=0`, as the clip it cuts does, or its first frame was empty.

**`rotate` with `fillcolor=none` clears nothing.** What stands beside the turned picture is what the
memory held before, and on a clip turned by keys that was the clip itself, a few frames ago: 7,263 points of it in 39
frames where it was not, none with `black@0` (its alpha is nought, so nothing black is seen).

**A cut in the middle of a still stretch.** A recorder of a screen writes no picture while nothing on it moves. `-ss`
drops the picture that is on at the cut, because it began before it, so the clip began with the one that comes NEXT,
seconds early; the window shows the right one. Main asks ffprobe what is on at every cut of a film
(`-read_intervals` takes many places in one call: 200 cuts of ten minutes in 0.1 s), and where nothing new comes for more
than 0.05 s the film is opened before the picture that is on, and that one is put on the cut (`fromStill`).

- ffprobe stops reading at the first packet past the place's end, and packets come in the order they are DECODED: of a
  stretch longer than was asked for, the last picture before it is not among them. So a cut whose next picture was not
  met is asked for again, further: 1 s, 10, 100, the whole film.
- **An MP4 or MOV is searched by when its pictures are DECODED.** With pictures that lean on later ones (x264's own
  defaults) the key frame BEHIND a still stretch is decoded at the time of the picture two before it, so a seek into the
  stretch lands behind it: one cut in seven of those in a pause, in screens encoded again by x264. So a time is sure only
  when one place read has a picture before it and one behind it; otherwise it is asked for from earlier, and the film is
  opened in front of that key frame's own time (`Still.open`). The same for a part of an export that begins inside a clip.
- ffprobe says nothing of where one place's packets end and the next one's begin. Asked for from the last to the first,
  each begins with a key frame no later than the one before did, which tells them apart.
- `minterpolate` makes no picture at all out of a single one: a smoothed clip that lies wholly in a stretch was black. It
  is given that picture at the project's rate.
- Of a long film with one key frame every place is read from the front, and past 32 MB of answers `execFile` fails: then
  it is asked once, over all of them.
- **A film trimmed without being coded again, as a phone does it, still holds what comes behind its end.** Its edit list
  says how long it is shown, and ffprobe marks the rest `D`. A key frame there can be decoded before the last picture that
  is shown (10.0 s, and one of 11.0 s decoded at 9.33): a seek to 9.9 lands on it, no picture comes, and `tpad` with nothing
  to repeat ends the export. `FilmEnd.open` is in front of it. Found by CI on Windows, on this section's first push.
- **The 2018 build writes such films itself.** It reckons the length of an MP4's pictures by when they are DECODED, so with
  pictures that lean on later ones the last one after a pause is behind its own edit list and is never shown. A test that
  makes a film with a pause in it writes it with `written` (`filmEnd.int.test.ts`), which gives the picture back. To have
  it on the Mac: write the list's length, 12 bytes behind `elst`, as the last decode time less the first, and one picture.
- An ordinary film of 24 a second or more has no such stretch, and is opened as it always was. Films with no index are too.

**Left.** A film whose length no part of the file says is read front to back once before the
export. A moment or a print made from behind a film's end, or cut in a still stretch. Smooth slow-motion with fewer than three pictures left has
nothing to blend. The sound of an export in parts is made in one go, with every heard clip open.


## 92. Smooth slow motion read outside its own memory (2027-01-01)

CI's Windows ffmpeg ended twice in one run with 0xC0000005, in two tests of smooth slow motion that had always passed, and
not once in the next run. The cause is in `minterpolate` and in both builds the app ships (read in the source at n4.1 and
n4.4; mended since in ffmpeg's own master): `mc_mode=aobmc` weighs a block by its eight neighbours, and where a side of the
picture is no multiple of 16 its loop goes one past the last column or row. What it reads there is another block's, or
whatever lies behind the list. **1080 is no multiple of 16**, so this was nearly every film.

| the filter under Guard Malloc, 4.4 on the Mac | pictures that failed |
| --- | --- |
| `aobmc` with and without `vsbmc` | every size with a side not in sixteens: 64x36, 130x98, 606x1080, 1080x1920, 1920x1080 … |
| the same, 96x64, 128x128, 256x144, 1280x720 | none |
| `obmc:vsbmc=1`, `obmc`, `me_mode=bidir`, `blend` | none of 17; the first also at six full sizes, watched at both ends |

So it is `mc_mode=obmc:vsbmc=1`. Against real footage (every second frame taken out, made again, and laid over the real
one; three films, 540x960 to 1080x1920) its SSIM is the same or higher in the fourth place, and it is a little faster.

**Not shown:** the crash itself, a second time. CI's Windows made the old way 84 times in a row on each of two machines (six
sizes; AMD EPYC 9V74 and 7763) and none ended; the two that did were both `aobmc` on a picture with a side not in sixteens. So the stray read is
shown and gone, and that it was what ended those two is the likeliest reading, not a measurement.

**How to look for such a fault on the Mac.** `DYLD_INSERT_LIBRARIES=/usr/lib/libgmalloc.dylib` before the bundled ffmpeg: every
piece of memory ends at a page nobody may read, and a run that strays ends there with SIGBUS instead of by luck.
`MALLOC_PROTECT_BEFORE=1` watches the front instead. It costs little at these sizes. `tests/integration/smoothCrash.int.test.ts`
holds the filter that way on the Mac, with the old one beside it, which has to fail at one size at least (six of six on one Mac, five on CI's); on Windows it is only made.
The same day every ffmpeg of `tests/integration` ran under it, 5,611 of them: only the old one, which that test makes on purpose,
strayed. (Watched at the back only; what the Windows build alone does in other filters is not seen from here.)
